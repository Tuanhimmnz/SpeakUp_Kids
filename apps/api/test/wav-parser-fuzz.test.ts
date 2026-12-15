import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  analyzeVietnameseSyllable,
  analyzeVietnameseText,
  canonicalizeVietnameseSyllableOrthography,
  canonicalizeVietnameseTextOrthography,
} from '@speakup/contracts';
import {
  buildDeterministicWav16kMono,
  isStructurallyValidWav,
  sniffMediaMime,
  validateExerciseMedia,
} from '../src/content-media.js';
import {
  buildDailyLessonTurns,
  buildSkillTreeUnits,
  type CatalogExerciseCandidate,
} from '../src/daily-path.js';
import { ApiError } from '../src/errors.js';
import { configureHttpSurface } from '../src/http-surface.js';
import {
  callSpeechWithOptionalContrast,
  computeFocusedContrastMetrics,
  deriveAnyFastPartialContrastFoil,
  derivePhonologicalMinimalFoil10Group,
  evaluateFastPartialAlignment,
  inspectObservedFocusFeature,
} from '../src/ln-contrast-fusion.js';
import { Platform } from '../src/platform.js';
import {
  applyVietnameseToneToTonelessRime,
  mapCalibratedPronunciationToGameVoiceTurn,
  proxyPronunciationQuick,
  tryCallCalibratedPronunciationQuick,
  tryInspectWavDurationSeconds,
  validateVoiceSampleWav16kMono,
} from '../src/voice-samples.js';
import { parseAndVerifyWavBuffer } from '../../../scripts/audit-content.ts';

@Controller()
class WavFuzzProbeController {
  @Get('probe')
  probe() {
    return { ok: true };
  }
}

@Module({ controllers: [WavFuzzProbeController] })
class WavFuzzProbeModule {}

function buildChunk(id: string, body: Buffer): Buffer {
  const pad = body.length & 1;
  const out = Buffer.alloc(8 + body.length + pad);
  out.write(id, 0, 4, 'ascii');
  out.writeUInt32LE(body.length, 4);
  body.copy(out, 8);
  return out;
}

function buildFmtBody(params: {
  fmtSize?: number;
  audioFormat?: number;
  channels?: number;
  sampleRate?: number;
  byteRate?: number;
  blockAlign?: number;
  bitsPerSample?: number;
}): Buffer {
  const fmtSize = params.fmtSize ?? 16;
  const audioFormat = params.audioFormat ?? 1;
  const channels = params.channels ?? 1;
  const sampleRate = params.sampleRate ?? 16_000;
  const bitsPerSample = params.bitsPerSample ?? 16;
  const blockAlign = params.blockAlign ?? channels * (bitsPerSample / 8);
  const byteRate = params.byteRate ?? sampleRate * blockAlign;
  const buf = Buffer.alloc(fmtSize);
  buf.writeUInt16LE(audioFormat, 0);
  buf.writeUInt16LE(channels, 2);
  buf.writeUInt32LE(sampleRate >>> 0, 4);
  buf.writeUInt32LE(byteRate >>> 0, 8);
  buf.writeUInt16LE(blockAlign, 12);
  buf.writeUInt16LE(bitsPerSample, 14);
  return buf;
}

function buildSpeechPcm16Mono(durationMs = 550, sampleRate = 16_000): Buffer {
  const frames = Math.floor((sampleRate * durationMs) / 1000);
  const pcm = Buffer.alloc(frames * 2);
  const leadFrames = Math.floor(sampleRate * 0.08);
  const trailStart = frames - Math.floor(sampleRate * 0.08);
  for (let i = 0; i < frames; i += 1) {
    const active = i >= leadFrames && i < trailStart;
    const val = active ? Math.round(Math.sin((2 * Math.PI * 280 * i) / sampleRate) * 11_000) : 0;
    pcm.writeInt16LE(val, i * 2);
  }
  return pcm;
}

function assembleRiffWave(chunks: readonly Buffer[], riffSizeOverride?: number): Buffer {
  const payloadLen = 4 + chunks.reduce((acc, c) => acc + c.length, 0);
  const out = Buffer.alloc(8 + payloadLen);
  out.write('RIFF', 0, 4, 'ascii');
  out.writeUInt32LE((riffSizeOverride ?? payloadLen) >>> 0, 4);
  out.write('WAVE', 8, 4, 'ascii');
  let offset = 12;
  for (const c of chunks) {
    c.copy(out, offset);
    offset += c.length;
  }
  return out;
}

test('W2.2-B Orthography 1: misplaced onset tones (qúy, qủy, qủa, gía), gì vs gi, xoài/khuỷu triphthongs, and carrier/candidate orthography equivalence', async () => {
  // 1. Misplaced onset tones in derivePhonologicalMinimalFoil10Group NEVER drop their tone to ngang ("ty", "ta", "ra")
  const quyFoil = derivePhonologicalMinimalFoil10Group('qúy', null);
  assert.equal(quyFoil, 'tuý');
  assert.equal(analyzeVietnameseSyllable(quyFoil!).tone, 'sắc');

  const quyHoiFoil = derivePhonologicalMinimalFoil10Group('qủy', null);
  assert.equal(quyHoiFoil, 'quỹ');
  assert.equal(analyzeVietnameseSyllable(quyHoiFoil!).tone, 'ngã');

  const quaHoiFoil = derivePhonologicalMinimalFoil10Group('qủa', null);
  assert.equal(quaHoiFoil, 'quã');
  assert.equal(analyzeVietnameseSyllable(quaHoiFoil!).tone, 'ngã');

  const quaSacFoil = derivePhonologicalMinimalFoil10Group('qúa', null);
  assert.equal(quaSacFoil, 'tá');
  assert.equal(analyzeVietnameseSyllable(quaSacFoil!).tone, 'sắc');

  const giaSacFoil = derivePhonologicalMinimalFoil10Group('gía', null);
  assert.equal(giaSacFoil, 'rá');
  assert.equal(analyzeVietnameseSyllable(giaSacFoil!).tone, 'sắc');

  // Leading classifier with misplaced tone still prioritizes content word
  assert.equal(derivePhonologicalMinimalFoil10Group('quả quýt', null), 'quả tuýt');
  assert.equal(derivePhonologicalMinimalFoil10Group('qủa quýt', null), 'qủa tuýt');

  // Preserve "gì" (huyền) vs "gi" (ngang) distinction
  assert.notEqual(
    canonicalizeVietnameseSyllableOrthography('gì'),
    canonicalizeVietnameseSyllableOrthography('gi'),
  );
  assert.equal(derivePhonologicalMinimalFoil10Group('gì', null), 'rì');
  assert.equal(derivePhonologicalMinimalFoil10Group('gi', null), 'ri');
  assert.equal(deriveAnyFastPartialContrastFoil('gía', null), 'rá');

  // 2. applyVietnameseToneToTonelessRime triphthongs & modified vowels
  assert.equal(`x${applyVietnameseToneToTonelessRime('oai', 'huyền')}`, 'xoài');
  assert.equal(`kh${applyVietnameseToneToTonelessRime('uyu', 'hỏi')}`, 'khuỷu');
  assert.equal(`ng${applyVietnameseToneToTonelessRime('oeo', 'huyền')}`, 'ngoèo');
  assert.equal(`kh${applyVietnameseToneToTonelessRime('uya', 'hỏi')}`, 'khuỷa');
  assert.equal(`x${applyVietnameseToneToTonelessRime('oay', 'sắc')}`, 'xoáy');
  assert.equal(`ng${applyVietnameseToneToTonelessRime('oao', 'huyền')}`, 'ngoào');
  assert.equal(`kh${applyVietnameseToneToTonelessRime('oe', 'hỏi')}`, 'khỏe');
  assert.equal(`th${applyVietnameseToneToTonelessRime('uy', 'sắc')}`, 'thúy');
  assert.equal(`h${applyVietnameseToneToTonelessRime('oa', 'huyền')}`, 'hòa');
  assert.equal(`t${applyVietnameseToneToTonelessRime('oan', 'sắc')}`, 'toán');
  assert.equal(`l${applyVietnameseToneToTonelessRime('ươc', 'nặng')}`, 'lược');
  assert.equal(analyzeVietnameseText('xoài khuỷu ngoèo khuỷa khỏe thúy hòa').valid, true);

  // 3. Carrier words differing only in òa/oà ("bé hoà làm" vs "bé hòa nàm")
  const focused = computeFocusedContrastMetrics({
    targetText: 'bé hoà làm',
    foilText: 'bé hòa nàm',
    targetMeanLogProb: -0.4,
    foilMeanLogProb: -0.6,
    targetWordLogProbs: [-0.35, -0.45, -0.3],
    foilWordLogProbs: [-0.35, -0.45, -1.1],
  });
  assert.equal(focused.usedFocusedMargin, true);
  assert.deepEqual(focused.diffIndices, [2]);
  assert.equal(focused.focusWordMargin, 0.8);

  const partialEval = evaluateFastPartialAlignment({
    targetText: 'bé hoà làm',
    foilText: 'bé hòa nàm',
    speechDetected: true,
    targetLogProb: -1.8,
    foilLogProb: -2.1,
    contrastMargin: 0.3,
    targetWordLogProbs: [-0.32, -0.38, -5.2],
    foilWordLogProbs: [-0.32, -0.38, -5.8],
  });
  assert.equal(partialEval.prefixSpokenCount, 2);
  assert.equal(partialEval.partialTranscript, 'bé hoà');

  assert.deepEqual(
    inspectObservedFocusFeature({
      group: 'l/n',
      targetText: 'bé hoà làm',
      foilText: 'bé hòa nàm',
      rawTranscript: 'bé hòa làm',
    }),
    { focusMatchesTarget: true, focusMatchesFoil: false },
  );
  assert.deepEqual(
    inspectObservedFocusFeature({
      group: 'l/n',
      targetText: 'bé hoà làm',
      foilText: 'bé hòa nàm',
      rawTranscript: 'hòa',
    }),
    { focusMatchesTarget: false, focusMatchesFoil: false },
  );

  // 4. Bogus self-contrast pair ("hoà bình" vs "hòa bình") never hits /v1/contrast-scores
  let contrastCalls = 0;
  let transcribeCalls = 0;
  const mockSpeech = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', ch => chunks.push(ch as Buffer));
    req.on('end', () => {
      const bodyText = Buffer.concat(chunks).toString('utf8');
      if (req.url?.startsWith('/pronunciation/quick')) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 'NOT_FOUND' }));
        return;
      }
      if (req.url?.startsWith('/v1/contrast-scores')) {
        contrastCalls += 1;
        const m = /name="candidates"\r\n\r\n(\[[^\r\n]+\])/.exec(bodyText);
        const parsedCands = m ? (JSON.parse(m[1]!) as string[]) : ['hòa bình', 'hòa bìn'];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            schemaVersion: 1,
            transcript: 'hòa bình',
            recognitionConfidence: null,
            confidenceKind: null,
            calibrated: false,
            candidates: parsedCands.map(text => ({
              text,
              meanLogProb: text.includes('bình') ? -0.2 : -1.8,
              minTokenProb: text.includes('bình') ? 0.85 : 0.15,
              tokenCount: 2,
            })),
            quality: {
              durationSeconds: 0.8,
              rms: 0.09,
              clippingRatio: 0,
              speechDetected: true,
              code: 'OK',
            },
            provenance: {
              provider: 'local',
              model: 'phowhisper-small',
              revision: 'v1',
              engine: 'ctranslate2',
              preprocessingVersion: 'v1',
              language: 'vi',
              promptUsed: false,
            },
            latencyMs: 42,
            rawSignals: {},
          }),
        );
        return;
      }
      if (req.url?.startsWith('/v1/transcriptions')) {
        transcribeCalls += 1;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          schemaVersion: 1,
          transcript: 'hòa bình',
          recognitionConfidence: 0.92,
          confidenceKind: 'whisper_avg_logprob_exp',
          quality: {
            durationSeconds: 0.8,
            rms: 0.09,
            clippingRatio: 0,
            speechDetected: true,
            code: 'OK',
          },
          provenance: {
            provider: 'local',
            model: 'phowhisper-small',
            revision: 'v1',
            engine: 'ctranslate2',
            preprocessingVersion: 'v1',
            language: 'vi',
            promptUsed: false,
          },
          latencyMs: 42,
          rawSignals: {},
        }),
      );
    });
  });
  await new Promise<void>(r => mockSpeech.listen(0, '127.0.0.1', r));
  const speechBase = `http://127.0.0.1:${(mockSpeech.address() as AddressInfo).port}`;
  const validWav = buildDeterministicWav16kMono(550, 320);

  try {
    const selfPairRes = await callSpeechWithOptionalContrast({
      speechBase,
      audioBytes: validWav,
      mimeType: 'audio/wav',
      fileName: 'self.wav',
      correlationId: randomUUID(),
      timeoutMs: 3000,
      targetCandidate: 'hoà bình',
      foilCandidate: 'hòa bình',
    });
    assert.equal(selfPairRes.status, 200);
    assert.equal(contrastCalls, 0);
    assert.equal(transcribeCalls, 1);

    // proxyPronunciationQuick matches candidate "hoà bình" when transcript is "hòa bình"
    const quickRes = await proxyPronunciationQuick({
      speechBase,
      audioBytes: validWav,
      mimeType: 'audio/wav',
      candidates: ['hoà bình'],
      targetText: 'hoà bình',
      learnerProfile: 'NORTH_STANDARD',
      ageBand: '7-8',
      correlationId: randomUUID(),
      timeoutMs: 3000,
    });
    assert.equal(quickRes.overallVerdict, 'CORRECT');
    assert.equal(quickRes.matchedTarget, 'hoà bình');
    assert.equal(quickRes.matchedIndex, 0);
  } finally {
    await new Promise<void>(r => mockSpeech.close(() => r()));
  }

  // 5. mapCalibratedPronunciationToGameVoiceTurn cleanComparable matches "hoà bình" <-> "hòa bình"
  const mappedTurn = mapCalibratedPronunciationToGameVoiceTurn({
    pronScore: {
      syllables: [
        {
          text: 'hòa',
          verdict: 'CORRECT',
          initial: { expected: 'h', heard: 'h', gop: 0.96, margin: 1.5, ok: true },
          rime: { expected: 'oa', heard: 'oa', gop: 0.96, margin: 1.5, ok: true },
          tone: { expected: 'huyền', heard: 'huyền', gop: 0.95, margin: 1.4, ok: true },
          hint: 'Tốt!',
        },
        {
          text: 'bình',
          verdict: 'CORRECT',
          initial: { expected: 'b', heard: 'b', gop: 0.96, margin: 1.5, ok: true },
          rime: { expected: 'inh', heard: 'inh', gop: 0.96, margin: 1.5, ok: true },
          tone: { expected: 'huyền', heard: 'huyền', gop: 0.95, margin: 1.4, ok: true },
          hint: 'Tốt!',
        },
      ],
      overallVerdict: 'CORRECT',
      coachingHint: 'Tuyệt vời!',
      latencyMs: 35,
      modelId: 'wav2vec2-vi-north-pron-v2',
      matchedTarget: 'hòa bình',
      targetText: 'hòa bình',
      learnerProfile: 'NORTH_STANDARD',
      calibrated: true,
    },
    targetText: 'hoà bình',
    acceptedAnswers: ['hoà bình'],
    candidateFoil: null,
    derivedLnFoil: null,
    ageBand: '7-8',
    dialectMode: 'STANDARD_SCHOOL',
    isFastPartial: false,
  });
  assert.equal(mappedTurn.focusVerdict, 'TARGET_HEARD');
  assert.equal(mappedTurn.outcome, 'BULLSEYE');
});

test('W2.2-B Orthography 2: daily-path partnerByNormText, storyBranches choiceWord, and completeDailyTurn Leitner SRS match tàu hoả <-> tàu hỏa', async () => {
  assert.equal(
    canonicalizeVietnameseTextOrthography('tàu hoả'),
    canonicalizeVietnameseTextOrthography('tàu hỏa'),
  );

  // 1. daily-path partnerByNormText resolves "tàu hỏa" audio/image when minimalPairText is "tàu hoả"
  const exPrimary: CatalogExerciseCandidate = {
    id: '00000000-0000-4000-8000-000000000201',
    title: 'Tàu hóa',
    targetText: 'tàu hóa',
    acceptedAnswers: ['tàu hóa'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    phonologicalPair: 'hỏi/ngã',
    minimalPairText: 'tàu hoả',
    minimalPairAudio: null,
    minimalPairImage: null,
    modelAudio: '/audio/curated-vi/tau-hoa.wav',
    promptImage: '/illustrations/items/tau-hoa.svg',
  };
  const exPartner: CatalogExerciseCandidate = {
    id: '00000000-0000-4000-8000-000000000202',
    title: 'Tàu hỏa',
    targetText: 'tàu hỏa',
    acceptedAnswers: ['tàu hỏa'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    phonologicalPair: 'hỏi/ngã',
    minimalPairText: 'tàu hóa',
    minimalPairAudio: null,
    minimalPairImage: null,
    modelAudio: '/audio/curated-vi/tau-hoa-partner.wav',
    promptImage: '/illustrations/items/tau-hoa-partner.svg',
  };

  const { activeSpec } = buildSkillTreeUnits({
    learnerProfile: 'NORTH_STANDARD',
    catalog: [exPrimary, exPartner],
    reviewItems: [],
  });
  const turns = buildDailyLessonTurns({
    childId: randomUUID(),
    dayStr: '2026-10-15',
    ageBand: '4-6',
    learnerProfile: 'NORTH_STANDARD',
    activeSpec,
    catalog: [exPrimary, exPartner],
    reviewItems: [],
    mostConfusedGroup: null,
    hasAsset: () => true,
  });
  const primaryTurn = turns.find(t => t.exercise.id === exPrimary.id);
  assert.ok(primaryTurn);
  assert.equal(primaryTurn.exercise.minimalPairAudio, '/audio/curated-vi/tau-hoa-partner.wav');
  assert.equal(primaryTurn.exercise.minimalPairImage, '/illustrations/items/tau-hoa-partner.svg');

  // 2. Platform.evaluateGameVoiceTurn storyBranches lookup & Platform.completeDailyTurn SRS lookup on "tàu hoả" vs "tàu hỏa"
  const parentId = randomUUID();
  const childId = randomUUID();
  const storyExId = randomUUID();
  const gameExId = '00000000-0000-4000-8000-000000000299';
  let upsertedExerciseId: string | null = null;

  const mockSpeech = createServer((req, res) => {
    if (req.url?.startsWith('/pronunciation/') || req.url?.startsWith('/v1/contrast-scores')) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 'NOT_FOUND' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        schemaVersion: 1,
        transcript: 'đi tàu hỏa',
        recognitionConfidence: 0.95,
        confidenceKind: 'whisper_avg_logprob_exp',
        quality: {
          durationSeconds: 0.8,
          rms: 0.08,
          clippingRatio: 0,
          speechDetected: true,
          code: 'OK',
        },
        provenance: {
          provider: 'local',
          model: 'phowhisper-small',
          revision: 'v1',
          engine: 'ctranslate2',
          preprocessingVersion: 'v1',
          language: 'vi',
          promptUsed: false,
        },
        latencyMs: 30,
        rawSignals: {},
      }),
    );
  });
  await new Promise<void>(r => mockSpeech.listen(0, '127.0.0.1', r));
  const prevSpeechUrl = process.env.SPEECH_URL;
  process.env.SPEECH_URL = `http://127.0.0.1:${(mockSpeech.address() as AddressInfo).port}`;

  try {
    const childRow = {
      id: childId,
      guardianId: parentId,
      nickname: 'Bé Chích',
      ageBand: '4-6',
      dialectMode: 'STANDARD_SCHOOL',
      learnerProfile: 'NORTH_STANDARD',
      dailyGoalMinutes: 5,
      consentActive: true,
      dataEpoch: 1,
      deletedAt: null,
      streakDays: 1,
      streakFreezes: 1,
      lastStreakDate: null,
    };
    const fakeTx = {
      $queryRaw: async () => [{ id: childId }],
      user: {
        findUnique: async () => ({ id: parentId, role: 'PARENT', status: 'ACTIVE', tokenVersion: 0 }),
      },
      childProfile: {
        findUnique: async () => ({ ...childRow }),
        update: async ({ data }: { data: Record<string, unknown> }) => ({ ...childRow, ...data }),
      },
      specialistAssignment: { findFirst: async () => null },
      exercise: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === storyExId
            ? {
                id: storyExId,
                title: 'Chuyến đi',
                targetText: 'đi xe đạp',
                acceptedAnswers: ['đi xe đạp'],
                contentUnit: 'PHRASE',
                interactionMode: 'CHOICE_SPEAK',
                version: 1,
                maxAttempts: 3,
                modelAudio: '/audio/curated-vi/la.wav',
                promptImage: '/cat.svg',
                storyBranches: [
                  {
                    id: 'b1',
                    label: 'Tàu hỏa',
                    targetText: 'đi tàu hỏa',
                    outcomeText: 'Tàu chạy xình xịch!',
                  },
                  {
                    id: 'b2',
                    label: 'Xe đạp',
                    targetText: 'đi xe đạp',
                    outcomeText: 'Đạp xe vui quá!',
                  },
                ],
              }
            : where.id === gameExId
              ? {
                  id: gameExId,
                  title: 'Tàu hỏa',
                  targetText: 'tàu hỏa',
                }
              : null,
        findFirst: async () => null,
        findMany: async () => [
          {
            id: gameExId,
            title: 'Tàu hỏa',
            targetText: 'tàu hỏa',
          },
        ],
      },
      dailyProgress: {
        findMany: async () => [],
        create: async ({ data }: { data: Record<string, unknown> }) => ({
          id: randomUUID(),
          ...data,
        }),
        update: async ({ data }: { data: Record<string, unknown> }) => ({
          id: randomUUID(),
          ...data,
        }),
      },
      reviewItem: {
        findUnique: async () => null,
        create: async ({ data }: { data: { exerciseId: string } }) => {
          upsertedExerciseId = data.exerciseId;
          return {
            id: randomUUID(),
            ...data,
            box: 2,
            easeFactor: 2.5,
            dueAt: new Date(),
            lastReviewedAt: new Date(),
            correctStreak: 1,
            lapseCount: 0,
          };
        },
      },
      auditEvent: { findFirst: async () => null, create: async () => ({ id: randomUUID() }) },
    };

    const pf = Object.create(Platform.prototype) as Platform;
    Object.assign(pf, {
      jwtSecret: 'test-orthography-platform-secret-32-chars!!',
      activeGameVoiceTurns: 0,
      db: {
        ...fakeTx,
        $transaction: async <T>(fn: (tx: typeof fakeTx) => Promise<T>) => fn(fakeTx),
      },
    });

    const branchTurn = await pf.evaluateGameVoiceTurn(
      childId,
      parentId,
      buildDeterministicWav16kMono(600, 340),
      'audio/wav',
      { exerciseId: storyExId, targetText: 'đi tàu hoả', game: 'G3' },
    );
    assert.equal(branchTurn.syllables.map(s => s.targetSyllable).join(' '), 'đi tàu hỏa');
    assert.equal(branchTurn.outcome, 'BULLSEYE');

    await pf.completeDailyTurn(childId, parentId, {
      source: 'WORD_RAIN',
      targetText: 'tàu hoả',
      verdict: 'CORRECT',
      xpEarned: 10,
    });
    assert.equal(upsertedExerciseId, gameExId, 'Leitner SRS ReviewItem must resolve tàu hoả -> tàu hỏa');
  } finally {
    if (prevSpeechUrl === undefined) delete process.env.SPEECH_URL;
    else process.env.SPEECH_URL = prevSpeechUrl;
    await new Promise<void>(r => mockSpeech.close(() => r()));
  }
});

test('W2.2-B WAV Fuzz 1: 0..43 byte stubs, JUNK + odd LIST + 18-byte fmt, 0xFFFFFFFF, byteRate/blockAlign spoofing, duplicate chunks, odd dataSize, and 1 MiB trailing garbage', async () => {
  // 1. Every buffer length 0..43 rejects cleanly with 422 (zero RangeError)
  for (let len = 0; len < 44; len += 1) {
    const stub = Buffer.alloc(len);
    if (len >= 4) stub.write('RIFF', 0, Math.min(4, len), 'ascii');
    if (len >= 12) stub.write('WAVE', 8, Math.min(4, len - 8), 'ascii');

    assert.throws(
      () => validateVoiceSampleWav16kMono(stub),
      (err: unknown) => err instanceof ApiError && err.status === 422,
      `Expected 422 ApiError for ${len}-byte buffer`,
    );
    assert.equal(tryInspectWavDurationSeconds(stub), null);
    assert.equal(sniffMediaMime(stub), null);
    assert.equal(isStructurallyValidWav(stub), false);
    assert.equal(parseAndVerifyWavBuffer(stub).valid, false);
  }

  // 2. Valid multi-chunk WAV: JUNK (even) + odd LIST (13 bytes + 1 pad byte) + 18-byte fmt + PCM16 data + small trailing chunk with loud 0x7FFF bytes (must NOT over-read past dataSize!)
  const cleanPcm = buildSpeechPcm16Mono(600, 16_000);
  const junkChunk = buildChunk('JUNK', Buffer.alloc(12, 0));
  const oddListChunk = buildChunk('LIST', Buffer.from('INFOICRD2026!', 'ascii')); // 13 bytes -> +1 pad byte
  const fmt18Chunk = buildChunk('fmt ', buildFmtBody({ fmtSize: 18 }));
  const dataChunk = buildChunk('data', cleanPcm);
  const loudTrailingMeta = Buffer.alloc(32, 0xff);
  for (let i = 0; i < 16; i += 1) loudTrailingMeta.writeInt16LE(32767, i * 2);
  const postDataMetaChunk = buildChunk('LIST', loudTrailingMeta);

  const validMultiChunkWav = assembleRiffWave([
    junkChunk,
    oddListChunk,
    fmt18Chunk,
    dataChunk,
    postDataMetaChunk,
  ]);

  const verified = validateVoiceSampleWav16kMono(validMultiChunkWav);
  assert.equal(verified.sampleRate, 16_000);
  assert.equal(verified.channels, 1);
  assert.equal(verified.bitsPerSample, 16);
  assert.equal(verified.durationSeconds, 0.6);
  assert.equal(verified.qc.clippingRatio, 0, 'Must never over-read trailing bytes past dataSize');
  assert.equal(tryInspectWavDurationSeconds(validMultiChunkWav), 0.6);
  assert.equal(sniffMediaMime(validMultiChunkWav), 'audio/wav');
  assert.equal(parseAndVerifyWavBuffer(validMultiChunkWav).valid, true);

  // 3. Structural invariant violations
  const malformedCases: Array<{ name: string; buf: Buffer }> = [
    {
      name: 'riffSize = 0xFFFFFFFF',
      buf: assembleRiffWave([buildChunk('fmt ', buildFmtBody({})), dataChunk], 0xffffffff),
    },
    {
      name: 'fmt chunkSize = 0xFFFFFFFF',
      buf: (() => {
        const b = Buffer.from(buildDeterministicWav16kMono(500, 320));
        b.writeUInt32LE(0xffffffff, 16);
        return b;
      })(),
    },
    {
      name: 'data chunkSize = 0xFFFFFFFF',
      buf: (() => {
        const b = Buffer.from(buildDeterministicWav16kMono(500, 320));
        b.writeUInt32LE(0xffffffff, 40);
        return b;
      })(),
    },
    {
      name: 'byteRate = 0 spoofing',
      buf: assembleRiffWave([buildChunk('fmt ', buildFmtBody({ byteRate: 0 })), dataChunk]),
    },
    {
      name: 'byteRate = 0xFFFFFFFF spoofing',
      buf: assembleRiffWave([buildChunk('fmt ', buildFmtBody({ byteRate: 0xffffffff })), dataChunk]),
    },
    {
      name: 'blockAlign = 0',
      buf: assembleRiffWave([buildChunk('fmt ', buildFmtBody({ blockAlign: 0 })), dataChunk]),
    },
    {
      name: 'blockAlign = 4 mismatch on mono 16-bit',
      buf: assembleRiffWave([buildChunk('fmt ', buildFmtBody({ blockAlign: 4 })), dataChunk]),
    },
    {
      name: 'fmtSize = 20 invalid',
      buf: assembleRiffWave([buildChunk('fmt ', buildFmtBody({ fmtSize: 20 })), dataChunk]),
    },
    {
      name: 'duplicate fmt chunk',
      buf: assembleRiffWave([
        buildChunk('fmt ', buildFmtBody({})),
        buildChunk('fmt ', buildFmtBody({})),
        dataChunk,
      ]),
    },
    {
      name: 'duplicate data chunk',
      buf: assembleRiffWave([buildChunk('fmt ', buildFmtBody({})), dataChunk, dataChunk]),
    },
    {
      name: 'data before fmt chunk',
      buf: assembleRiffWave([dataChunk, buildChunk('fmt ', buildFmtBody({}))]),
    },
    {
      name: 'odd dataSize (16001 bytes)',
      buf: assembleRiffWave([
        buildChunk('fmt ', buildFmtBody({})),
        buildChunk('data', Buffer.alloc(16_001, 1)),
      ]),
    },
    {
      name: 'empty dataSize (0 bytes)',
      buf: assembleRiffWave([
        buildChunk('fmt ', buildFmtBody({})),
        buildChunk('data', Buffer.alloc(0)),
      ]),
    },
    {
      name: 'trailing 1 MiB garbage outside riffEnd',
      buf: Buffer.concat([buildDeterministicWav16kMono(500, 320), Buffer.alloc(1024 * 1024, 0x41)]),
    },
    {
      name: 'trailing 1 MiB JUNK chunk inside riffEnd after data',
      buf: assembleRiffWave([
        buildChunk('fmt ', buildFmtBody({})),
        dataChunk,
        buildChunk('JUNK', Buffer.alloc(1024 * 1024, 0x42)),
      ]),
    },
  ];

  for (const tc of malformedCases) {
    assert.throws(
      () => validateVoiceSampleWav16kMono(tc.buf),
      (err: unknown) => err instanceof ApiError && err.status === 422,
      `validateVoiceSampleWav16kMono must reject: ${tc.name}`,
    );
    assert.equal(
      tryInspectWavDurationSeconds(tc.buf),
      null,
      `tryInspectWavDurationSeconds must return null: ${tc.name}`,
    );
    assert.equal(
      sniffMediaMime(tc.buf),
      null,
      `sniffMediaMime must return null: ${tc.name}`,
    );
    assert.equal(
      parseAndVerifyWavBuffer(tc.buf).valid,
      false,
      `parseAndVerifyWavBuffer must reject: ${tc.name}`,
    );
  }

  // 4. Deterministic PRNG mutation fuzzing (250 corrupted WAV buffers -> 0 RangeError/TypeError)
  let seed = 0x20261215;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  const baseValid = buildDeterministicWav16kMono(300, 360);
  for (let iter = 0; iter < 250; iter += 1) {
    const len = nextRand() % 180;
    const mutated = Buffer.alloc(len);
    baseValid.copy(mutated, 0, 0, Math.min(len, baseValid.length));
    const edits = 1 + (nextRand() % 6);
    for (let e = 0; e < edits && len > 0; e += 1) {
      mutated[nextRand() % len] = nextRand() & 0xff;
    }
    try {
      validateVoiceSampleWav16kMono(mutated);
    } catch (err) {
      assert.ok(
        err instanceof ApiError,
        `Iteration ${iter} threw non-ApiError: ${String(err)}`,
      );
    }
    const dur = tryInspectWavDurationSeconds(mutated);
    assert.ok(dur === null || (typeof dur === 'number' && Number.isFinite(dur) && dur > 0));
    const mime = sniffMediaMime(mutated);
    assert.ok(mime === null || typeof mime === 'string');
    const audited = parseAndVerifyWavBuffer(mutated);
    assert.equal(typeof audited.valid, 'boolean');
  }
});

test('W2.2-B WAV Fuzz 2: spoofed byteRate/RIFF stubs cannot bypass maxDurSec in proxyPronunciationQuick, tryCallCalibratedPronunciationQuick, /voice-lab/transcribe, or validateExerciseMedia', async () => {
  let upstreamHits = 0;
  const mockSpeech = createServer((_req, res) => {
    upstreamHits += 1;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise<void>(r => mockSpeech.listen(0, '127.0.0.1', r));
  const speechBase = `http://127.0.0.1:${(mockSpeech.address() as AddressInfo).port}`;
  const prevSpeechUrl = process.env.SPEECH_URL;
  process.env.SPEECH_URL = speechBase;

  const app = await NestFactory.create(WavFuzzProbeModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  const apiPort = (app.getHttpServer().address() as AddressInfo).port;

  const scratchDir = resolve(`.local/tmp-wav-fuzz-media-${randomUUID()}`);
  mkdirSync(scratchDir, { recursive: true });

  try {
    const spoofedPayloads = [
      Buffer.from('RIFF0000WAVE', 'ascii'),
      assembleRiffWave([
        buildChunk('fmt ', buildFmtBody({ byteRate: 0 })),
        buildChunk('data', buildSpeechPcm16Mono(3000)),
      ]),
      assembleRiffWave([
        buildChunk('fmt ', buildFmtBody({ byteRate: 0xffffffff })),
        buildChunk('data', buildSpeechPcm16Mono(3000)),
      ]),
    ];

    for (const badAudio of spoofedPayloads) {
      await assert.rejects(
        () =>
          proxyPronunciationQuick({
            speechBase,
            audioBytes: badAudio,
            mimeType: 'audio/wav',
            candidates: ['nón', 'lón'],
            learnerProfile: 'NORTH_STANDARD',
            ageBand: '4-6',
            correlationId: randomUUID(),
            timeoutMs: 2000,
            maxDurationSeconds: 1.5,
          }),
        (err: unknown) =>
          err instanceof ApiError && err.code === 'INVALID_AUDIO' && err.status === 422,
      );

      const probeRes = await tryCallCalibratedPronunciationQuick({
        speechBase,
        audioBytes: badAudio,
        mimeType: 'audio/wav',
        candidates: ['nón', 'lón'],
        learnerProfile: 'NORTH_STANDARD',
        correlationId: randomUUID(),
        timeoutMs: 2000,
        maxDurationSeconds: 1.5,
      });
      assert.equal(probeRes.kind, 'INVALID_AUDIO');

      const vlRes = await fetch(`http://127.0.0.1:${apiPort}/voice-lab/transcribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'audio/wav',
          'X-Adult-Voice-Consent': 'confirmed',
          'X-Target-Text': encodeURIComponent('nón'),
        },
        body: new Uint8Array(badAudio),
      });
      assert.equal(vlRes.status, 422);
      const vlJson = (await vlRes.json()) as { code: string };
      assert.equal(vlJson.code, 'INVALID_AUDIO');
    }

    assert.equal(upstreamHits, 0, 'Spoofed RIFF/WAV payloads must be blocked before hitting Python');

    // validateExerciseMedia rejects 12-byte RIFF....WAVE stub on disk with 415 UNSUPPORTED_MEDIA
    writeFileSync(resolve(scratchDir, 'stub.wav'), Buffer.from('RIFF\x04\x00\x00\x00WAVE', 'binary'));
    await assert.rejects(
      () => validateExerciseMedia('LISTEN_REPEAT', '/stub.wav', null, scratchDir),
      (err: unknown) => err instanceof ApiError && err.code === 'UNSUPPORTED_MEDIA' && err.status === 415,
    );
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
    await app.close();
    if (prevSpeechUrl === undefined) delete process.env.SPEECH_URL;
    else process.env.SPEECH_URL = prevSpeechUrl;
    await new Promise<void>(r => mockSpeech.close(() => r()));
  }
});
