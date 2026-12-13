import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  analyzeVietnameseSyllable,
  analyzeVietnameseText,
  analyzeVietnameseUtteranceAlignment,
  deriveCodaMinimalFoil,
} from '@speakup/contracts';
import { buildDeterministicWav16kMono } from '../src/content-media.js';
import { configureHttpSurface } from '../src/http-surface.js';
import {
  MIN_USABLE_ALIGN_LOGPROB,
  callSpeechWithOptionalContrast,
  computeFocusedContrastMetrics,
  deriveAnyFastPartialContrastFoil,
  derivePhonologicalMinimalFoil10Group,
  fuseHybridLnVerdict,
  inspectObservedFocusFeature,
  isRegionalDialectSyllableVariant,
  resolveContrastGroupMargins,
} from '../src/ln-contrast-fusion.js';
import { Platform } from '../src/platform.js';

@Controller()
class V42VoiceLabProbeController {
  @Get('health-probe')
  ok() {
    return { ok: true };
  }
}

@Module({ controllers: [V42VoiceLabProbeController] })
class V42VoiceLabProbeModule {}

const BASE_PROVENANCE = {
  provider: 'local-faster-whisper',
  model: 'phowhisper-small',
  revision: '0123456789abcdef0123456789abcdef01234567',
  engine: 'faster-whisper-ct2',
  preprocessingVersion: 'vi-vad-v2',
  language: 'vi',
  promptUsed: false,
} as const;

test('V42.1: computeFocusedContrastMetrics eliminates multi-word carrier dilution (2-6 words) while keeping 1-word, missing-wordLogProbs, and noise guardrails intact', () => {
  // 1) 6-word phrase ("bố ơi nụ hoa nở rồi" vs "bố ơi lụ hoa nở rồi"):
  // 5 identical carrier words at -0.40 dilute rawMeanMargin to +0.14 (< 0.28 UNSURE),
  // while contrasting syllable "nụ" (-0.32) vs "lụ" (-1.16) has +0.84 focus margin!
  const sixWordTarget = computeFocusedContrastMetrics({
    targetText: 'bố ơi nụ hoa nở rồi',
    foilText: 'bố ơi lụ hoa nở rồi',
    targetMeanLogProb: -0.3867,
    foilMeanLogProb: -0.5267,
    targetWordLogProbs: [-0.4, -0.4, -0.32, -0.4, -0.4, -0.4],
    foilWordLogProbs: [-0.4, -0.4, -1.16, -0.4, -0.4, -0.4],
  });
  assert.equal(sixWordTarget.usedFocusedMargin, true);
  assert.deepEqual(sixWordTarget.diffIndices, [2]);
  assert.equal(sixWordTarget.rawMeanMargin, 0.14);
  assert.equal(sixWordTarget.focusWordMargin, 0.84);
  // 0.75 * 0.84 + 0.25 * 0.14 = 0.63 + 0.035 = 0.665
  assert.equal(sixWordTarget.effectiveMargin, 0.665);

  // Fuse directly via fuseHybridLnVerdict -> turns diluted +0.14 UNSURE into crisp TARGET_HEARD (3 stars)!
  const sixWordFusedTarget = fuseHybridLnVerdict({
    targetText: 'bố ơi nụ hoa nở rồi',
    acceptedAnswers: ['bố ơi nụ hoa nở rồi'],
    explicitFoilText: 'bố ơi lụ hoa nở rồi',
    rawTranscript: 'bố ơi nụ hoa nở rồi',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -0.3867,
    foilLogProb: -0.5267,
    contrastMargin: 0.14,
    targetWordLogProbs: [-0.4, -0.4, -0.32, -0.4, -0.4, -0.4],
    foilWordLogProbs: [-0.4, -0.4, -1.16, -0.4, -0.4, -0.4],
  });
  assert.equal(sixWordFusedTarget.focusVerdict, 'TARGET_HEARD');
  assert.equal(sixWordFusedTarget.outcome, 'BULLSEYE');
  assert.equal(sixWordFusedTarget.starsDelta, 3);
  assert.equal(sixWordFusedTarget.contrastMargin, 0.665);

  // 2) 3-word minimal pair ("bác nông dân" vs "bác lông dân") where LM autocorrected mispronounced "lông" -> "nông":
  // Raw mean margin = -0.18 (> -0.22 foilMargin, would have escaped FOIL_HEARD into UNSURE),
  // Focused syllable margin = -0.54 -> effectiveMargin = 0.75 * (-0.54) + 0.25 * (-0.18) = -0.45 <= -0.22 -> FOIL_HEARD!
  const threeWordMispronounced = fuseHybridLnVerdict({
    targetText: 'bác nông dân',
    acceptedAnswers: ['bác nông dân'],
    explicitFoilText: 'bác lông dân',
    rawTranscript: 'bác nông dân',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -0.58,
    foilLogProb: -0.4,
    contrastMargin: -0.18,
    targetWordLogProbs: [-0.4, -0.94, -0.4],
    foilWordLogProbs: [-0.4, -0.4, -0.4],
  });
  assert.equal(threeWordMispronounced.focusVerdict, 'FOIL_HEARD');
  assert.equal(threeWordMispronounced.errorDirection, 'N_TO_L');
  assert.equal(threeWordMispronounced.starsDelta, 0);
  assert.equal(threeWordMispronounced.outcome, 'EFFORT_RETRY');
  assert.equal(threeWordMispronounced.contrastMargin, -0.45);

  // 3) 2-word tr/ch minimal pair ("cây tre" vs "cây che"):
  // Raw mean margin = +0.18 (< 0.24 tr/ch targetMargin), focused margin on "tre" vs "che" = +0.36 -> effective = 0.315 >= 0.24!
  const twoWordTrCh = fuseHybridLnVerdict({
    targetText: 'cây tre',
    acceptedAnswers: ['cây tre'],
    explicitFoilText: 'cây che',
    rawTranscript: 'cây tre',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -0.41,
    foilLogProb: -0.59,
    contrastMargin: 0.18,
    targetWordLogProbs: [-0.4, -0.42],
    foilWordLogProbs: [-0.4, -0.78],
  });
  assert.equal(twoWordTrCh.focusVerdict, 'TARGET_HEARD');
  assert.equal(twoWordTrCh.outcome, 'BULLSEYE');
  assert.equal(twoWordTrCh.starsDelta, 2);
  assert.equal(twoWordTrCh.contrastMargin, 0.315);

  // 4) Backwards-compatibility on 1-word pairs ("no" / "lo") and omitted wordLogProbs
  const singleWord = computeFocusedContrastMetrics({
    targetText: 'no',
    foilText: 'lo',
    targetMeanLogProb: -0.42,
    foilMeanLogProb: -0.63,
    targetWordLogProbs: [-0.42],
    foilWordLogProbs: [-0.63],
  });
  assert.equal(singleWord.usedFocusedMargin, false);
  assert.equal(singleWord.effectiveMargin, 0.21);

  const missingWordProbs = computeFocusedContrastMetrics({
    targetText: 'nửa quả cam',
    foilText: 'lửa quả cam',
    targetMeanLogProb: -0.5,
    foilMeanLogProb: -0.71,
    targetWordLogProbs: null,
    foilWordLogProbs: null,
  });
  assert.equal(missingWordProbs.usedFocusedMargin, false);
  assert.equal(missingWordProbs.effectiveMargin, 0.21);

  // 5) Silence / noise usability guardrail: both meanLogProbs < MIN_USABLE_ALIGN_LOGPROB (-8.0)
  const unusableNoise = fuseHybridLnVerdict({
    targetText: 'cây tre',
    acceptedAnswers: ['cây tre'],
    explicitFoilText: 'cây che',
    rawTranscript: 'cây tre',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: MIN_USABLE_ALIGN_LOGPROB - 1.2,
    foilLogProb: MIN_USABLE_ALIGN_LOGPROB - 2.0,
    contrastMargin: 0.8,
    targetWordLogProbs: [-9.5, -8.9],
    foilWordLogProbs: [-9.5, -10.5],
  });
  assert.equal(unusableNoise.focusVerdict, 'UNSURE');
  assert.equal(unusableNoise.starsDelta, 0);
});

test('V42.2: inspectObservedFocusFeature & fuseHybridLnVerdict recover partial carrier drift (omitted leading classifier) without relaxing P0 foil rejection', () => {
  // Child omits leading classifier "cái" on "cái nồi" vs "cái lồi"
  assert.deepEqual(
    inspectObservedFocusFeature({
      group: 'l/n',
      targetText: 'cái nồi',
      foilText: 'cái lồi',
      rawTranscript: 'nồi',
    }),
    { focusMatchesTarget: true, focusMatchesFoil: false },
  );

  assert.deepEqual(
    inspectObservedFocusFeature({
      group: 'l/n',
      targetText: 'cái nồi',
      foilText: 'cái lồi',
      rawTranscript: 'lồi',
    }),
    { focusMatchesTarget: false, focusMatchesFoil: true },
  );

  // Speaking only the carrier word ("cái") must match neither target nor foil focus
  assert.deepEqual(
    inspectObservedFocusFeature({
      group: 'l/n',
      targetText: 'cái nồi',
      foilText: 'cái lồi',
      rawTranscript: 'cái',
    }),
    { focusMatchesTarget: false, focusMatchesFoil: false },
  );

  // Carrier word "cải" (also hỏi tone) must NOT spoof dropped focus word "củ" on "củ cải" vs "cũ cải"
  assert.deepEqual(
    inspectObservedFocusFeature({
      group: 'hỏi/ngã',
      targetText: 'củ cải',
      foilText: 'cũ cải',
      rawTranscript: 'cải',
    }),
    { focusMatchesTarget: false, focusMatchesFoil: false },
  );

  // Non-L/N carrier drift: target "bầu trời" vs foil "bầu chời", child says "trời" (ageBand '7-8' -> alignment EFFORT_RETRY)
  assert.deepEqual(
    inspectObservedFocusFeature({
      group: 'tr/ch',
      targetText: 'bầu trời',
      foilText: 'bầu chời',
      rawTranscript: 'trời',
    }),
    { focusMatchesTarget: true, focusMatchesFoil: false },
  );

  const driftRescuedTrCh = fuseHybridLnVerdict({
    targetText: 'bầu trời',
    acceptedAnswers: ['bầu trời'],
    explicitFoilText: 'bầu chời',
    rawTranscript: 'trời',
    speechDetected: true,
    ageBand: '7-8',
    targetLogProb: -1.65,
    foilLogProb: -2.35,
    contrastMargin: 0.7,
    targetWordLogProbs: [-3.0, -0.3],
    foilWordLogProbs: [-3.0, -1.7],
  });
  assert.equal(driftRescuedTrCh.focusVerdict, 'TARGET_HEARD');
  assert.equal(driftRescuedTrCh.outcome, 'CLOSE_HIT');
  assert.equal(driftRescuedTrCh.starsDelta, 1);

  const driftRejectedTrChFoil = fuseHybridLnVerdict({
    targetText: 'bầu trời',
    acceptedAnswers: ['bầu trời'],
    explicitFoilText: 'bầu chời',
    rawTranscript: 'chời',
    speechDetected: true,
    ageBand: '7-8',
    targetLogProb: -2.35,
    foilLogProb: -1.65,
    contrastMargin: -0.7,
    targetWordLogProbs: [-3.0, -1.7],
    foilWordLogProbs: [-3.0, -0.3],
  });
  assert.equal(driftRejectedTrChFoil.focusVerdict, 'FOIL_HEARD');
  assert.equal(driftRejectedTrChFoil.outcome, 'EFFORT_RETRY');
  assert.equal(driftRejectedTrChFoil.starsDelta, 0);

  // L/N classifier omission ("cái nồi" -> "nồi" vs "lồi")
  const lnClassifierOmittedTarget = fuseHybridLnVerdict({
    targetText: 'cái nồi',
    acceptedAnswers: ['cái nồi'],
    explicitFoilText: 'cái lồi',
    rawTranscript: 'nồi',
    speechDetected: true,
    ageBand: '7-8',
    targetLogProb: -1.5,
    foilLogProb: -2.1,
    contrastMargin: 0.6,
    targetWordLogProbs: [-2.7, -0.3],
    foilWordLogProbs: [-2.7, -1.5],
  });
  assert.equal(lnClassifierOmittedTarget.focusVerdict, 'TARGET_HEARD');
  assert.equal(lnClassifierOmittedTarget.outcome, 'CLOSE_HIT');
  assert.equal(lnClassifierOmittedTarget.starsDelta, 1);

  const lnClassifierOmittedFoil = fuseHybridLnVerdict({
    targetText: 'cái nồi',
    acceptedAnswers: ['cái nồi'],
    explicitFoilText: 'cái lồi',
    rawTranscript: 'lồi',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -2.1,
    foilLogProb: -1.5,
    contrastMargin: -0.6,
    targetWordLogProbs: [-2.7, -1.5],
    foilWordLogProbs: [-2.7, -0.3],
  });
  assert.equal(lnClassifierOmittedFoil.focusVerdict, 'FOIL_HEARD');
  assert.equal(lnClassifierOmittedFoil.errorDirection, 'N_TO_L');
  assert.equal(lnClassifierOmittedFoil.outcome, 'EFFORT_RETRY');
  assert.equal(lnClassifierOmittedFoil.starsDelta, 0);
});

test('V42.3: derivePhonologicalMinimalFoil10Group covers all 10 Vietnamese contrast groups, returns null when none apply, and powers single-pass 2AFC in Games & Voice Lab', async () => {
  const expected10Cases: ReadonlyArray<{
    target: string;
    expectedFoil: string;
    expectedGroup: string;
  }> = [
    { target: 'nón lá', expectedFoil: 'lón lá', expectedGroup: 'l/n' },
    { target: 'cây tre', expectedFoil: 'cây che', expectedGroup: 'tr/ch' },
    { target: 'hoa sen', expectedFoil: 'hoa xen', expectedGroup: 's/x' },
    { target: 'con rùa', expectedFoil: 'con dùa', expectedGroup: 'r/d/gi' },
    { target: 'củ cải', expectedFoil: 'củ cãi', expectedGroup: 'hỏi/ngã' },
    { target: 'cái bàn', expectedFoil: 'cái bàng', expectedGroup: 'n/ng' },
    { target: 'đôi mắt', expectedFoil: 'đôi mắc', expectedGroup: 't/c' },
    { target: 'ngọn tháp', expectedFoil: 'ngọn thám', expectedGroup: 'm/p' },
    { target: 'ngà voi', expectedFoil: 'nhà voi', expectedGroup: 'ng/ngh' },
    { target: 'cái kẹo', expectedFoil: 'cái tẹo', expectedGroup: 'c/k/q' },
  ];

  for (const c of expected10Cases) {
    const foil = derivePhonologicalMinimalFoil10Group(c.target, null);
    assert.equal(foil, c.expectedFoil, `Target "${c.target}" should derive "${c.expectedFoil}"`);
    assert.equal(analyzeVietnameseText(foil!).valid, true);
    const groupInfo = resolveContrastGroupMargins(c.target, foil);
    assert.equal(groupInfo.group, c.expectedGroup);
  }

  // Returns null when no phonological contrast group among the 10 applies (without generic ba/má fallback)
  for (const plainPhrase of ['hoa mơ', 'ba mẹ', 'bé đi bộ', 'bé yêu mẹ']) {
    assert.equal(
      derivePhonologicalMinimalFoil10Group(plainPhrase, null),
      null,
      `Expected null 10-group foil for "${plainPhrase}"`,
    );
    // While fast-partial still derives a generic prefix-alignment foil
    assert.notEqual(deriveAnyFastPartialContrastFoil(plainPhrase, null), null);
  }

  // Spin up a mock single-pass /v1/contrast-scores server returning wordLogProbs on full (non-partial) requests
  let contrastCallCount = 0;
  let transcriptionFallbackCount = 0;
  let lastCandidatesReceived: string[] = [];
  let simulatedMode: 'TARGET_CLEAR' | 'FOIL_AUTOCORRECTED' = 'TARGET_CLEAR';
  let currentExpectedTarget = 'cây tre';

  const mockSpeechServer = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', chunk => chunks.push(chunk as Buffer));
    req.on('end', () => {
      if (req.url?.startsWith('/v1/contrast-scores')) {
        contrastCallCount += 1;
        const bodyText = Buffer.concat(chunks).toString('utf8');
        const match = /name="candidates"\r\n\r\n(\[[^\r\n]+\])/.exec(bodyText);
        const parsedCandidates = match ? (JSON.parse(match[1]!) as string[]) : [];
        lastCandidatesReceived = parsedCandidates;

        const otherByIdx = (idx: number) => parsedCandidates[idx === 0 ? 1 : 0] ?? '';
        const candidatesPayload = parsedCandidates.map((cand, cIdx) => {
          const isTarget =
            cand.normalize('NFC').toLocaleLowerCase('vi-VN') ===
            currentExpectedTarget.normalize('NFC').toLocaleLowerCase('vi-VN');
          const words = cand.trim().split(/\s+/);
          const otherWords = otherByIdx(cIdx).trim().split(/\s+/);
          if (simulatedMode === 'TARGET_CLEAR') {
            // Carrier words identical (-0.40), contrasting focus word strong for target (-0.30 vs -1.10)
            const wordLps = words.map((w, idx) =>
              otherWords[idx] !== undefined && w !== otherWords[idx]
                ? isTarget
                  ? -0.3
                  : -1.1
                : -0.4,
            );
            const meanLp = Number(
              (wordLps.reduce((a, b) => a + b, 0) / wordLps.length).toFixed(4),
            );
            return {
              text: cand,
              meanLogProb: meanLp,
              minTokenProb: isTarget ? 0.68 : 0.25,
              tokenCount: words.length * 2,
              wordLogProbs: wordLps,
            };
          }
          // FOIL_AUTOCORRECTED: free-decode says currentExpectedTarget, but acoustics favor foil on the contrasting syllable!
          const wordLps = words.map((w, idx) =>
            otherWords[idx] !== undefined && w !== otherWords[idx]
              ? isTarget
                ? -1.1
                : -0.3
              : -0.4,
          );
          const meanLp = Number(
            (wordLps.reduce((a, b) => a + b, 0) / wordLps.length).toFixed(4),
          );
          return {
            text: cand,
            meanLogProb: meanLp,
            minTokenProb: isTarget ? 0.25 : 0.68,
            tokenCount: words.length * 2,
            wordLogProbs: wordLps,
          };
        });

        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            schemaVersion: 1,
            transcript: currentExpectedTarget,
            recognitionConfidence: null,
            confidenceKind: null,
            calibrated: false,
            quality: {
              durationSeconds: 1.2,
              rms: 0.08,
              clippingRatio: 0,
              speechDetected: true,
              code: 'OK',
            },
            provenance: BASE_PROVENANCE,
            asrOutcome: 'TRANSCRIBED',
            latencyMs: 95,
            rawSignals: { decodePasses: 1 },
            candidates: candidatesPayload,
          }),
        );
        return;
      }

      if (req.url?.startsWith('/pronunciation/')) {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ code: 'NOT_FOUND', message: 'NOT_FOUND' }));
        return;
      }

      transcriptionFallbackCount += 1;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          schemaVersion: 1,
          transcript: currentExpectedTarget,
          recognitionConfidence: null,
          confidenceKind: null,
          quality: {
            durationSeconds: 1.2,
            rms: 0.08,
            clippingRatio: 0,
            speechDetected: true,
            code: 'OK',
          },
          provenance: BASE_PROVENANCE,
          asrOutcome: 'TRANSCRIBED',
          latencyMs: 95,
          rawSignals: {},
        }),
      );
    });
  });

  await new Promise<void>(resolveListen =>
    mockSpeechServer.listen(0, '127.0.0.1', () => resolveListen()),
  );
  const speechPort = (mockSpeechServer.address() as AddressInfo).port;
  const prevSpeechUrl = process.env.SPEECH_URL;
  process.env.SPEECH_URL = `http://127.0.0.1:${speechPort}`;

  const app = await NestFactory.create(V42VoiceLabProbeModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  const apiPort = (app.getHttpServer().address() as AddressInfo).port;
  const wavBuf = buildDeterministicWav16kMono(600, 320);

  try {
    // A) callSpeechWithOptionalContrast computes focused effectiveMargin directly from wordLogProbs
    currentExpectedTarget = 'bố ơi cây tre';
    simulatedMode = 'TARGET_CLEAR';
    const directCall = await callSpeechWithOptionalContrast({
      speechBase: process.env.SPEECH_URL,
      audioBytes: wavBuf,
      mimeType: 'audio/wav',
      fileName: 'probe.wav',
      correlationId: randomUUID(),
      timeoutMs: 5000,
      targetCandidate: 'bố ơi cây tre',
      foilCandidate: 'bố ơi cây che',
      fastPartial: false,
    });
    assert.equal(directCall.status, 200);
    // Raw mean margin across 4 words is (-0.375) - (-0.575) = +0.20 (< 0.24 tr/ch threshold),
    // Focused margin is 0.75 * 0.80 + 0.25 * 0.20 = +0.65 (>= 0.24)!
    assert.equal(directCall.result?.contrastMargin, 0.65);

    // B) /voice-lab/transcribe without X-Contrast-Text auto-derives 10-group foil in 1 single-pass /v1/contrast-scores call
    for (const customWord of ['cây tre', 'hoa sen', 'củ cải', 'cái bàn', 'đôi mắt', 'nồi cơm']) {
      const beforeContrastCalls = contrastCallCount;
      currentExpectedTarget = customWord;
      simulatedMode = 'FOIL_AUTOCORRECTED';
      const vlRes = await fetch(`http://127.0.0.1:${apiPort}/voice-lab/transcribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'audio/wav',
          'X-Adult-Voice-Consent': 'confirmed',
          'X-Target-Text': encodeURIComponent(customWord),
        },
        body: new Uint8Array(wavBuf),
      });
      assert.equal(vlRes.status, 200);
      const vlBody = (await vlRes.json()) as {
        contrastText: string | null;
        focusVerdict: string | null;
        matchedSide: string;
        contrastMargin: number | null;
        evaluation: {
          contrastText: string | null;
          contrastMatched: boolean;
        };
      };
      assert.equal(
        contrastCallCount,
        beforeContrastCalls + 1,
        `Voice Lab must hit /v1/contrast-scores for "${customWord}"`,
      );
      assert.equal(transcriptionFallbackCount, 0);
      assert.equal(lastCandidatesReceived.length, 2);
      assert.ok(vlBody.contrastText, `Expected auto-derived contrastText for "${customWord}"`);
      assert.equal(
        vlBody.evaluation.contrastText,
        vlBody.contrastText,
        `Nested evaluation.contrastText must match top-level auto-derived contrastText for "${customWord}"`,
      );
      assert.equal(vlBody.evaluation.contrastMatched, true);
      assert.equal(
        vlBody.focusVerdict,
        'FOIL_HEARD',
        `Voice Lab 2AFC should catch autocorrected foil on "${customWord}"`,
      );
      assert.equal(vlBody.matchedSide, 'CONTRAST');
    }

    // C) evaluateGameVoiceTurn (isFastPartial=false, minimalPairText=null) on non-L/N exercise ("bố ơi cây tre")
    const parentId = randomUUID();
    const childId = randomUUID();
    const exerciseId = randomUUID();
    const mockTx = {
      $queryRaw: async () => [{ id: childId }],
      user: {
        findUnique: async () => ({ id: parentId, role: 'PARENT', status: 'ACTIVE' }),
      },
      childProfile: {
        findUnique: async () => ({
          id: childId,
          guardianId: parentId,
          nickname: 'Bé Tre Xanh',
          ageBand: '4-6',
          dialectMode: 'STANDARD_SCHOOL',
          consentActive: true,
          assentGrantedAt: null,
          dataEpoch: 1,
          deletedAt: null,
        }),
      },
      specialistAssignment: { findFirst: async () => null },
      exercise: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === exerciseId
            ? {
                id: exerciseId,
                slug: 'v42-bo-oi-cay-tre',
                title: 'Bố ơi cây tre',
                targetText: 'bố ơi cây tre',
                acceptedAnswers: ['bố ơi cây tre'],
                contentUnit: 'PHRASE',
                interactionMode: 'LISTEN_REPEAT',
                version: 1,
                maxAttempts: 3,
                modelAudio: '/audio/human-sample-fixture.wav',
                promptImage: '/cat.svg',
                minimalPairText: null,
                storyBranches: null,
              }
            : null,
      },
    };

    const fakePlatform = Object.create(Platform.prototype) as Platform;
    Object.assign(fakePlatform, {
      jwtSecret: 'v42-focused-syllable-test-secret-32-chars!!',
      activeGameVoiceTurns: 0,
      db: {
        ...mockTx,
        $transaction: async <T>(fn: (transaction: typeof mockTx) => Promise<T>) => fn(mockTx),
      },
    });

    currentExpectedTarget = 'bố ơi cây tre';
    simulatedMode = 'TARGET_CLEAR';
    const gameTargetTurn = await fakePlatform.evaluateGameVoiceTurn(
      childId,
      parentId,
      wavBuf,
      'audio/wav',
      { exerciseId, game: 'G1' },
    );
    assert.equal(gameTargetTurn.foilText, 'bố ơi cây che');
    assert.equal(gameTargetTurn.focusVerdict, 'TARGET_HEARD');
    assert.equal(gameTargetTurn.outcome, 'BULLSEYE');
    assert.equal(gameTargetTurn.starsDelta, 3);
    assert.equal(gameTargetTurn.contrastMargin, 0.65);

    simulatedMode = 'FOIL_AUTOCORRECTED';
    const gameFoilTurn = await fakePlatform.evaluateGameVoiceTurn(
      childId,
      parentId,
      wavBuf,
      'audio/wav',
      { exerciseId, game: 'G1' },
    );
    assert.equal(gameFoilTurn.foilText, 'bố ơi cây che');
    assert.equal(gameFoilTurn.focusVerdict, 'FOIL_HEARD');
    assert.equal(gameFoilTurn.outcome, 'EFFORT_RETRY');
    assert.equal(gameFoilTurn.starsDelta, 0);
    assert.equal(gameFoilTurn.contrastMargin, -0.65);
  } finally {
    await app.close();
    if (prevSpeechUrl === undefined) {
      delete process.env.SPEECH_URL;
    } else {
      process.env.SPEECH_URL = prevSpeechUrl;
    }
    await new Promise<void>(resolveClose => mockSpeechServer.close(() => resolveClose()));
  }
});

test('V42.4 (P0 Safety Invariant): L/N FOIL_HEARD awards 0 stars across STANDARD_SCHOOL, NORTH_HOME, CENTRAL_HOME, and SOUTH_HOME', () => {
  for (const mode of ['STANDARD_SCHOOL', 'NORTH_HOME', 'CENTRAL_HOME', 'SOUTH_HOME'] as const) {
    // Multi-word carrier-diluted LM autocorrect caught via focused wordLogProbs
    const multiWordLnFoil = fuseHybridLnVerdict({
      targetText: 'bố ơi nụ hoa nở rồi',
      acceptedAnswers: ['bố ơi nụ hoa nở rồi'],
      explicitFoilText: 'bố ơi lụ hoa nở rồi',
      rawTranscript: 'bố ơi nụ hoa nở rồi',
      speechDetected: true,
      ageBand: '4-6',
      targetLogProb: -0.5267,
      foilLogProb: -0.3867,
      contrastMargin: -0.14,
      targetWordLogProbs: [-0.4, -0.4, -1.16, -0.4, -0.4, -0.4],
      foilWordLogProbs: [-0.4, -0.4, -0.32, -0.4, -0.4, -0.4],
      dialectMode: mode,
    });
    assert.equal(multiWordLnFoil.focusVerdict, 'FOIL_HEARD', `L/N must stay strict in ${mode}`);
    assert.equal(multiWordLnFoil.errorDirection, 'N_TO_L');
    assert.equal(multiWordLnFoil.outcome, 'EFFORT_RETRY');
    assert.equal(multiWordLnFoil.starsDelta, 0);

    // Classifier-omitted L/N foil ("cái nồi" -> "lồi")
    const classifierDroppedLnFoil = fuseHybridLnVerdict({
      targetText: 'cái nồi',
      acceptedAnswers: ['cái nồi'],
      explicitFoilText: 'cái lồi',
      rawTranscript: 'lồi',
      speechDetected: true,
      ageBand: '4-6',
      targetLogProb: -2.2,
      foilLogProb: -1.4,
      contrastMargin: -0.8,
      targetWordLogProbs: [-2.8, -1.6],
      foilWordLogProbs: [-2.8, -0.2],
      dialectMode: mode,
    });
    assert.equal(classifierDroppedLnFoil.focusVerdict, 'FOIL_HEARD');
    assert.equal(classifierDroppedLnFoil.errorDirection, 'N_TO_L');
    assert.equal(classifierDroppedLnFoil.outcome, 'EFFORT_RETRY');
    assert.equal(classifierDroppedLnFoil.starsDelta, 0);
  }
});

test('V42.5 (BA Council SLP/PM Round-1 Fixes): classifier-first 10-group foils, gi+iê & qu- glide, -nh/-ch codas, canonical orthography, regional rhyme lock, classifier-drop drag rescue, and subtle-pair false-praise guards', () => {
  // 1) Phonology & Leading-Classifier Foil Precision ([P1-1])
  assert.equal(analyzeVietnameseSyllable('giếng').rhyme, 'iêng');
  assert.equal(analyzeVietnameseSyllable('giết').rhyme, 'iêt');
  assert.equal(analyzeVietnameseSyllable('giễu').rhyme, 'iêu');
  assert.equal(analyzeVietnameseSyllable('giêng').rhyme, 'iêng');
  assert.equal(analyzeVietnameseSyllable('giê').rhyme, 'ê');
  assert.equal(analyzeVietnameseSyllable('giềnh').rhyme, 'ênh');

  const slpFoilCases: ReadonlyArray<{ target: string; expectedFoil: string; group: string }> = [
    { target: 'quả mít', expectedFoil: 'quả míc', group: 't/c' },
    { target: 'chiếc kèn', expectedFoil: 'chiếc tèn', group: 'c/k/q' },
    { target: 'trái cam', expectedFoil: 'trái tam', group: 'c/k/q' },
    { target: 'cái giếng', expectedFoil: 'cái riếng', group: 'r/d/gi' },
    { target: 'quả quýt', expectedFoil: 'quả tuýt', group: 'c/k/q' },
    { target: 'quê hương', expectedFoil: 'tuê hương', group: 'c/k/q' },
  ];
  for (const c of slpFoilCases) {
    const derived = derivePhonologicalMinimalFoil10Group(c.target, null);
    assert.equal(derived, c.expectedFoil, `Expected "${c.target}" -> "${c.expectedFoil}"`);
    assert.equal(analyzeVietnameseText(derived!).valid, true);
    assert.equal(resolveContrastGroupMargins(c.target, derived).group, c.group);
    assert.equal(resolveContrastGroupMargins(c.target, null).group, c.group);
  }

  // Palatalized velar coda swaps (-ch <-> -t, -nh <-> -n)
  assert.deepEqual(deriveCodaMinimalFoil('quyển sách'), {
    foilText: 'quyển sát',
    codaPair: 't/c',
    focusIndex: 1,
  });
  assert.deepEqual(deriveCodaMinimalFoil('cặp kính'), {
    foilText: 'cặp kín',
    codaPair: 'n/ng',
    focusIndex: 1,
  });
  assert.equal(resolveContrastGroupMargins('quyển sách', 'quyển sát').group, 't/c');
  assert.equal(resolveContrastGroupMargins('cặp kính', 'cặp kín').group, 'n/ng');

  // 2) Canonical Orthographic Equivalence ("hoà" === "hòa", "thuỷ" === "thủy", "kì" === "kỳ", "kĩ" === "kỹ")
  for (const [target, obs] of [
    ['hoà bình', 'hòa bình'],
    ['thuỷ thủ', 'thủy thủ'],
    ['kì diệu', 'kỳ diệu'],
    ['kĩ năng', 'kỹ năng'],
  ] as const) {
    const aligned = analyzeVietnameseUtteranceAlignment(target, obs, '7-8', [target]);
    assert.equal(aligned.overallOutcome, 'BULLSEYE');
    const fusedOrtho = fuseHybridLnVerdict({
      targetText: target,
      acceptedAnswers: [target],
      explicitFoilText: null,
      rawTranscript: obs,
      speechDetected: true,
      ageBand: '7-8',
      targetLogProb: null,
      foilLogProb: null,
      contrastMargin: null,
    });
    assert.equal(fusedOrtho.focusVerdict, 'TARGET_HEARD');
    assert.equal(fusedOrtho.outcome, 'BULLSEYE');
  }

  // 3) [P0-3] Regional Home Softening Rhyme+Tone Lock ("bầu trời" vs "bầu chó" MUST NOT be softened in NORTH_HOME!)
  assert.equal(isRegionalDialectSyllableVariant('trời', 'chó', 'tr/ch'), false);
  assert.equal(isRegionalDialectSyllableVariant('trời', 'chời', 'tr/ch'), true);
  assert.equal(isRegionalDialectSyllableVariant('nón', 'lón', 'l/n'), false);

  for (const mode of ['NORTH_HOME', 'CENTRAL_HOME', 'SOUTH_HOME'] as const) {
    const unrelatedBauCho = fuseHybridLnVerdict({
      targetText: 'bầu trời',
      acceptedAnswers: ['bầu trời'],
      explicitFoilText: 'bầu chời',
      rawTranscript: 'bầu chó',
      speechDetected: true,
      ageBand: '4-6',
      targetLogProb: -1.8,
      foilLogProb: -1.1,
      contrastMargin: -0.7,
      targetWordLogProbs: [-0.3, -3.3],
      foilWordLogProbs: [-0.3, -1.9],
      dialectMode: mode,
    });
    assert.notEqual(
      unrelatedBauCho.focusVerdict,
      'TARGET_HEARD',
      `"bầu chó" must NEVER be softened as TARGET_HEARD for "bầu trời" in ${mode}`,
    );
    assert.equal(unrelatedBauCho.starsDelta, 0);
  }

  // 4) [P0-1] Hard Foil Precedence & CLOSE_HIT Foil-Blindness Guard
  // (a) Free-decode explicitly heard foil phoneme ("bầu chơi" for "bầu trời") while LM prior inflates focus margin
  const hardFoilBauChoi = fuseHybridLnVerdict({
    targetText: 'bầu trời',
    acceptedAnswers: ['bầu trời'],
    explicitFoilText: 'bầu chời',
    rawTranscript: 'bầu chơi',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -0.58,
    foilLogProb: -2.37,
    contrastMargin: 1.79,
    targetWordLogProbs: [-1.41, -0.04],
    foilWordLogProbs: [-1.41, -3.33],
  });
  assert.equal(hardFoilBauChoi.focusVerdict, 'FOIL_HEARD');
  assert.equal(hardFoilBauChoi.starsDelta, 0);

  // (b) CLOSE_HIT on carrier word ("quyển sex" for "quyển sách" vs "quyển xách") without focus target match
  const closeHitWithoutFocusMatch = fuseHybridLnVerdict({
    targetText: 'quyển sách',
    acceptedAnswers: ['quyển sách'],
    explicitFoilText: 'quyển xách',
    rawTranscript: 'quyển sex',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -1.14,
    foilLogProb: -1.91,
    contrastMargin: 0.77,
    targetWordLogProbs: [-0.54, -1.75],
    foilWordLogProbs: [-0.54, -3.28],
  });
  assert.equal(closeHitWithoutFocusMatch.focusVerdict, 'UNSURE');
  assert.equal(closeHitWithoutFocusMatch.starsDelta, 0);

  // (c) Subtle-pair BPE lexical-prior LM-autocorrect guard ("quyển sách" vs rare BPE "quyển xách", weak target focus acoustics)
  const subtleBpeBlocked = fuseHybridLnVerdict({
    targetText: 'quyển sách',
    acceptedAnswers: ['quyển sách'],
    explicitFoilText: 'quyển xách',
    rawTranscript: 'quyển sách',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -0.74,
    foilLogProb: -2.08,
    contrastMargin: 1.34,
    targetWordLogProbs: [-0.57, -0.91],
    foilWordLogProbs: [-0.57, -3.59],
  });
  assert.equal(subtleBpeBlocked.focusVerdict, 'UNSURE');
  assert.equal(subtleBpeBlocked.requiresAdultConfirm, true);
  assert.equal(subtleBpeBlocked.starsDelta, 0);

  // Also blocks via targetMinTokenProb < 0.52 when focusTargetLp < -0.28 and focusFoilLp < -3.2
  const subtleMinTokenProbBlocked = fuseHybridLnVerdict({
    targetText: 'cái bàn',
    acceptedAnswers: ['cái bàn'],
    explicitFoilText: 'cái bàng',
    rawTranscript: 'cái bàn',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -1.89,
    foilLogProb: -4.51,
    contrastMargin: 2.62,
    targetWordLogProbs: [-3.5, -0.29],
    foilWordLogProbs: [-3.5, -4.22],
    targetMinTokenProb: 0.31,
  });
  assert.equal(subtleMinTokenProbBlocked.focusVerdict, 'UNSURE');
  assert.equal(subtleMinTokenProbBlocked.starsDelta, 0);

  // 5) [P0-2] Classifier-Drop Recall Rescue ("bắp ngô" -> "ngô" / "ngồ" despite leading-classifier logprob drag)
  assert.deepEqual(
    inspectObservedFocusFeature({
      group: 'ng/ngh',
      targetText: 'bắp ngô',
      foilText: 'bắp nhô',
      rawTranscript: 'ngô',
    }),
    { focusMatchesTarget: true, focusMatchesFoil: false },
  );
  assert.deepEqual(
    inspectObservedFocusFeature({
      group: 'ng/ngh',
      targetText: 'bắp ngô',
      foilText: 'bắp nhô',
      rawTranscript: 'ngồ',
    }),
    { focusMatchesTarget: true, focusMatchesFoil: false },
  );

  const rescuedBapNgo = fuseHybridLnVerdict({
    targetText: 'bắp ngô',
    acceptedAnswers: ['bắp ngô'],
    explicitFoilText: 'bắp nhô',
    rawTranscript: 'ngô',
    speechDetected: true,
    ageBand: '7-8',
    targetLogProb: -4.1,
    foilLogProb: -5.2,
    contrastMargin: 1.1,
    targetWordLogProbs: [-8.1, -0.1],
    foilWordLogProbs: [-8.1, -2.3],
  });
  assert.equal(rescuedBapNgo.focusVerdict, 'TARGET_HEARD');
  assert.equal(rescuedBapNgo.outcome, 'CLOSE_HIT');
  assert.equal(rescuedBapNgo.starsDelta, 1);
});
