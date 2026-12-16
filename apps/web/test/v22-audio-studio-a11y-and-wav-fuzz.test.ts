import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

(globalThis as { React?: typeof React }).React = React;

import {
  DailyPathResponse,
  VoiceSampleListResponse,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  extractExactNfcRhyme,
  isGenuinePhonologicalMinimalPair,
} from '../app/_ui/landing-showcase';
import { NonLaVoiceLab, type VoiceLabTranscribeResult } from '../app/_ui/non-la-voice-lab';
import { NonLaRunnerArcade } from '../app/components/speech-games/nonla-runner-arcade';
import { DailyLessonPlayer } from '../app/hoc/daily-lesson-player';
import {
  buildFallbackDailyPath,
  buildSyntheticPronunciationScore,
} from '../app/hoc/hoc-preview-data';
import { GuardianTonightCard } from '../app/phu-huynh/guardian-tonight-card';
import {
  CANONICAL_TONIGHT_PHONEME_GROUPS,
  buildGuardianTonightPlan,
} from '../app/phu-huynh/guardian-tonight-plan';
import { resolveStudioPairReferenceAudio } from '../app/quan-tri/thu-mau/studio-reference-audio';
import {
  VoiceSampleStudio,
  validateStudioSpeakerSlug,
} from '../app/quan-tri/thu-mau/voice-sample-studio';
import {
  inspectRiffWav16kHeader,
  synthesize16kMonoWavBytes,
} from '../app/quan-tri/thu-mau/wav-16k-recorder';
import {
  analyzeStudioWav16kQuality,
  verifyStudioSampleWithOnnx,
} from '../app/quan-tri/thu-mau/wav-quality-precheck';
import { NORTHERN_WORD_PAIRS_100 } from '../app/quan-tri/thu-mau/word-pairs-catalog';

const REPO_ROOT = process.cwd();
const APP_DIR = path.resolve(REPO_ROOT, 'apps', 'web', 'app');
const PUBLIC_DIR = path.resolve(REPO_ROOT, 'apps', 'web', 'public');

function buildCustomRiffWavBytes(params: {
  chunksBeforeFmt?: ReadonlyArray<{ id: string; payload: Uint8Array }>;
  fmtSize?: 16 | 18 | 40;
  audioFormat?: number;
  channels?: number;
  sampleRate?: number;
  byteRate?: number;
  blockAlign?: number;
  bitsPerSample?: number;
  duplicateFmt?: boolean;
  fmtAfterData?: boolean;
  pcmBytes?: Uint8Array;
  declaredDataSizeOverride?: number;
  riffSizeOverride?: number;
}): Uint8Array {
  const sampleRate = params.sampleRate ?? 16000;
  const channels = params.channels ?? 1;
  const bitsPerSample = params.bitsPerSample ?? 16;
  const blockAlign = params.blockAlign ?? 2;
  const byteRate = params.byteRate ?? 32000;
  const audioFormat = params.audioFormat ?? 1;
  const fmtSize = params.fmtSize ?? 16;

  let pcmBytes = params.pcmBytes;
  if (!pcmBytes) {
    const clean = synthesize16kMonoWavBytes({ durationSeconds: 0.55, amplitude: 0.35 });
    pcmBytes = clean.slice(44);
  }

  const fmtPayload = new Uint8Array(fmtSize);
  const fmtView = new DataView(fmtPayload.buffer);
  fmtView.setUint16(0, audioFormat, true);
  fmtView.setUint16(2, channels, true);
  fmtView.setUint32(4, sampleRate, true);
  fmtView.setUint32(8, byteRate, true);
  fmtView.setUint16(12, blockAlign, true);
  fmtView.setUint16(14, bitsPerSample, true);

  const subchunks: Array<{ id: string; payload: Uint8Array; declaredSize?: number }> = [];
  for (const pre of params.chunksBeforeFmt ?? []) {
    subchunks.push({ id: pre.id, payload: pre.payload });
  }
  if (!params.fmtAfterData) {
    subchunks.push({ id: 'fmt ', payload: fmtPayload });
  }
  if (params.duplicateFmt) {
    subchunks.push({ id: 'fmt ', payload: fmtPayload });
  }
  subchunks.push({
    id: 'data',
    payload: pcmBytes,
    declaredSize: params.declaredDataSizeOverride,
  });
  if (params.fmtAfterData) {
    subchunks.push({ id: 'fmt ', payload: fmtPayload });
  }

  let bodyBytes = 4; // 'WAVE'
  for (const ch of subchunks) {
    const sz = ch.payload.byteLength;
    bodyBytes += 8 + sz + (sz & 1);
  }

  const out = new Uint8Array(8 + bodyBytes);
  const view = new DataView(out.buffer);
  const writeTag = (off: number, tag: string) => {
    for (let i = 0; i < 4; i += 1) {
      out[off + i] = tag.charCodeAt(i);
    }
  };
  writeTag(0, 'RIFF');
  view.setUint32(4, params.riffSizeOverride ?? bodyBytes, true);
  writeTag(8, 'WAVE');

  let cursor = 12;
  for (const ch of subchunks) {
    writeTag(cursor, ch.id);
    view.setUint32(cursor + 4, ch.declaredSize ?? ch.payload.byteLength, true);
    out.set(ch.payload, cursor + 8);
    cursor += 8 + ch.payload.byteLength + (ch.payload.byteLength & 1);
  }
  return out;
}

test('V22-01: /phu-huynh Tonight Plan 10 Northern 16 kHz reference WAV pairs physically exist and GuardianTonightCard SSR renders 1-tap audio controls with 0 % and 0 "dân tộc"', () => {
  assert.equal(CANONICAL_TONIGHT_PHONEME_GROUPS.length, 10);

  for (const group of CANONICAL_TONIGHT_PHONEME_GROUPS) {
    for (const learnerProfile of ['NORTH_STANDARD', 'ETHNIC_MINORITY'] as const) {
      const plan = buildGuardianTonightPlan({
        focusGroupOverride: group,
        ageBand: '4-6',
        learnerProfile,
      });
      assert.equal(plan.referenceAudioPair.length, 2);

      for (const clip of plan.referenceAudioPair) {
        assert.equal(clip.audioPath.startsWith('/audio/'), true);
        assert.equal(clip.audioPath.endsWith('.wav'), true);
        assert.equal(clip.audioPath.endsWith('-south.wav'), false);
        const absWav = path.join(PUBLIC_DIR, clip.audioPath);
        assert.equal(fs.existsSync(absWav), true, `Missing Tonight WAV on disk: ${clip.audioPath}`);
        const wavHeader = inspectRiffWav16kHeader(fs.readFileSync(absWav));
        assert.equal(wavHeader.valid, true, `Expected 16 kHz Northern WAV for ${clip.audioPath}`);
        assert.equal(wavHeader.sampleRate, 16000);
        assert.equal(wavHeader.channels, 1);
        assert.equal(wavHeader.bitsPerSample, 16);
      }

      const cardHtml = renderToStaticMarkup(React.createElement(GuardianTonightCard, { plan }));
      assert.equal(cardHtml.includes('data-testid="phu-huynh.tonight-play.0"'), true);
      assert.equal(cardHtml.includes('data-testid="phu-huynh.tonight-play.1"'), true);
      assert.equal(cardHtml.includes('data-testid="phu-huynh.tonight-play-pair"'), true);
      assert.equal(cardHtml.includes('data-testid="phu-huynh.tonight-speed-toggle"'), true);
      assert.equal(cardHtml.includes(`Nghe mẫu: ${plan.referenceAudioPair[0].spokenLabelVi}`), true);
      assert.equal(cardHtml.includes(`Nghe mẫu: ${plan.referenceAudioPair[1].spokenLabelVi}`), true);
      assert.equal(cardHtml.includes('Nghe đối chiếu cặp từ'), true);

      if (learnerProfile === 'ETHNIC_MINORITY') {
        assert.match(
          cardHtml,
          /aria-pressed="true"[^>]*data-testid="phu-huynh\.tonight-speed-toggle"/,
        );
        assert.equal(cardHtml.includes('Chậm 0,8×'), true);
      } else {
        assert.match(
          cardHtml,
          /aria-pressed="false"[^>]*data-testid="phu-huynh\.tonight-speed-toggle"/,
        );
        assert.equal(cardHtml.includes('Chuẩn 1,0×'), true);
      }

      assert.equal(cardHtml.includes('%'), false);
      assert.equal(cardHtml.toLowerCase().includes('dân tộc'), false);
      assert.deepEqual(scanTextForForbiddenUiTerms(cardHtml.replace(/<[^>]+>/g, ' ')), []);
    }
  }
});

test('V22-02: /quan-tri/thu-mau reference audio mapping, unrecorded filter default SSR (100 options intact), line caps, and 0 % invariants across phu-huynh/*, hoc/*, and quan-tri/thu-mau/*', () => {
  assert.equal(validateStudioSpeakerSlug('nguoidoc_09').valid, true);

  let mappedCount = 0;
  let carrierCompoundCount = 0;
  let nullCount = 0;
  for (const pair of NORTHERN_WORD_PAIRS_100) {
    const ref = resolveStudioPairReferenceAudio(pair);
    if (!ref) {
      nullCount += 1;
      continue;
    }
    mappedCount += 1;
    if (ref.isCarrierCompound) carrierCompoundCount += 1;
    assert.equal(ref.audioPath.startsWith('/audio/'), true);
    assert.equal(ref.audioPath.endsWith('.wav'), true);
    assert.equal(ref.audioPath.endsWith('-south.wav'), false);
    assert.equal(
      fs.existsSync(path.join(PUBLIC_DIR, ref.audioPath)),
      true,
      `Missing studio reference WAV for ${pair.id}: ${ref.audioPath}`,
    );
  }
  assert.ok(mappedCount >= 85, `Expected >= 85 mapped Northern WAVs, got ${mappedCount}`);
  assert.ok(carrierCompoundCount >= 20, 'Expected 2-syllable compound carrier WAV coverage');
  assert.ok(nullCount >= 1, 'Expected unrecorded-reference pairs to return null cleanly');

  const studioHtml = renderToStaticMarkup(
    React.createElement(VoiceSampleStudio, {
      initialToken: 'admin-token',
      initialUser: { userId: '99999999-9999-4999-8999-999999999999', role: 'ADMIN' },
      initialSampleList: VoiceSampleListResponse.parse({
        totalCount: 1,
        uploadedAudioCount: 1,
        speakerCount: 1,
        bySpeaker: { nguoidoc_01: 1 },
        byPairGroup: { 'l/n': 1 },
        byKind: { dung: 1 },
        items: [
          {
            id: '44444444-4444-4444-8444-444444444401',
            speakerId: 'nguoidoc_01',
            word: 'nón',
            pairGroup: 'l/n',
            kind: 'dung',
            hasAudio: true,
            objectKey: '.local/voice-samples/nguoidoc_01/s1.wav',
            byteSize: 19244,
            durationSeconds: 0.6,
            consentAt: '2026-10-29T08:00:00.000Z',
            recordedById: '99999999-9999-4999-8999-999999999999',
            createdAt: '2026-10-29T08:00:00.000Z',
          },
        ],
      }),
      autoFetch: false,
    }),
  );

  assert.equal(studioHtml.includes('data-testid="thu-mau.filter-unrecorded"'), true);
  assert.match(
    studioHtml,
    /aria-pressed="false"[^>]*data-testid="thu-mau\.filter-unrecorded"/,
  );
  assert.equal(studioHtml.includes('Chỉ hiện cặp chưa thu (99)'), true);
  assert.equal((studioHtml.match(/<option value="wp-\d{3}"/g) ?? []).length, 100);
  assert.equal(studioHtml.includes('data-testid="thu-mau.play-reference-btn"'), true);
  assert.equal(studioHtml.includes('Nghe mẫu chuẩn Bắc'), true);
  assert.equal(studioHtml.includes('%'), false);

  for (const relDir of ['phu-huynh', 'hoc', path.join('quan-tri', 'thu-mau')]) {
    const dir = path.join(APP_DIR, relDir);
    for (const fileName of fs.readdirSync(dir)) {
      const raw = fs.readFileSync(path.join(dir, fileName), 'utf8');
      const lines = raw.split(/\r?\n/).length;
      assert.ok(lines < 360, `Expected ${relDir}/${fileName} < 360 lines, got ${lines}`);
      assert.equal(raw.includes('%'), false, `Expected 0 '%' characters in ${relDir}/${fileName}`);
      if (fileName === 'use-lesson-audio.ts') {
        assert.ok(lines < 200, `Expected use-lesson-audio.ts < 200 lines, got ${lines}`);
      }
      if (fileName === 'use-lesson-shortcuts.ts') {
        assert.ok(lines < 70, `Expected use-lesson-shortcuts.ts < 70 lines, got ${lines}`);
      }
      if (fileName === 'studio-reference-audio.ts') {
        assert.ok(lines < 320, `Expected studio-reference-audio.ts < 320 lines, got ${lines}`);
      }
      if (fileName === 'voice-sample-studio.tsx') {
        assert.ok(lines < 330, `Expected voice-sample-studio.tsx < 330 lines, got ${lines}`);
      }
    }
  }
});

test('V22-03: RIFF WAV 16 kHz subchunk parser & Auto-QC pass JUNK + odd LIST + 18-byte fmt while rejecting truncated/spoofed/malformed WAVs', async () => {
  // 1. Valid 16 kHz WAV with JUNK + odd-sized padded LIST + 18-byte WAVEFORMATEX fmt chunk
  const junkChunk = { id: 'JUNK', payload: new Uint8Array(12) };
  const oddListPayload = new Uint8Array([
    0x49, 0x4e, 0x46, 0x4f, 0x49, 0x53, 0x46, 0x54, 0x05, 0x00, 0x00, 0x00, 0x74, 0x65, 0x73,
    0x74, 0x00,
  ]); // 17 bytes (odd -> 1 pad byte)
  const validExtendedWav = buildCustomRiffWavBytes({
    chunksBeforeFmt: [junkChunk, { id: 'LIST', payload: oddListPayload }],
    fmtSize: 18,
  });
  const extHeader = inspectRiffWav16kHeader(validExtendedWav);
  assert.equal(extHeader.valid, true);
  assert.equal(extHeader.sampleRate, 16000);
  assert.equal(extHeader.channels, 1);
  assert.equal(extHeader.bitsPerSample, 16);
  assert.ok(extHeader.dataOffset > 44, `Expected dataOffset > 44, got ${extHeader.dataOffset}`);

  const extQc = analyzeStudioWav16kQuality(validExtendedWav);
  assert.equal(extQc.ok, true);
  assert.equal(extQc.code, 'PASS');

  // 2. Reject all 0..43-byte truncated buffers
  for (let len = 0; len <= 43; len += 1) {
    const truncated = validExtendedWav.slice(0, len);
    assert.equal(inspectRiffWav16kHeader(truncated).valid, false, `Length ${len} must be rejected`);
    assert.equal(analyzeStudioWav16kQuality(truncated).code, 'INVALID_WAV');
  }

  // 3. Reject blockAlign = 0, byteRate spoofing, duplicate fmt, fmt after data, and odd dataSize
  const zeroBlockAlign = buildCustomRiffWavBytes({ blockAlign: 0 });
  assert.equal(inspectRiffWav16kHeader(zeroBlockAlign).valid, false);
  assert.equal(analyzeStudioWav16kQuality(zeroBlockAlign).code, 'INVALID_WAV');

  const spoofedByteRate = buildCustomRiffWavBytes({ byteRate: 64000 });
  assert.equal(inspectRiffWav16kHeader(spoofedByteRate).valid, false);
  assert.equal(analyzeStudioWav16kQuality(spoofedByteRate).code, 'INVALID_WAV');

  const duplicateFmt = buildCustomRiffWavBytes({ duplicateFmt: true });
  assert.equal(inspectRiffWav16kHeader(duplicateFmt).valid, false);

  const fmtAfterData = buildCustomRiffWavBytes({ fmtAfterData: true });
  assert.equal(inspectRiffWav16kHeader(fmtAfterData).valid, false);

  const oddDataWav = buildCustomRiffWavBytes({ pcmBytes: new Uint8Array(3201) });
  assert.equal(inspectRiffWav16kHeader(oddDataWav).valid, false);
  assert.equal(analyzeStudioWav16kQuality(oddDataWav).code, 'INVALID_WAV');

  const truncatedDataClaim = buildCustomRiffWavBytes({ declaredDataSizeOverride: 999999 });
  assert.equal(inspectRiffWav16kHeader(truncatedDataClaim).valid, false);

  // 3b. Round-7 P2-1 parity with server validateVoiceSampleWav16kMono:
  // reject >64 trailing bytes after riffEnd, reject >64 KiB non-audio metadata, and allow odd final subchunk at riffEnd
  const cleanBase = synthesize16kMonoWavBytes({ durationSeconds: 0.5, amplitude: 0.3 });
  const trailing65 = new Uint8Array(cleanBase.byteLength + 65);
  trailing65.set(cleanBase, 0);
  assert.equal(inspectRiffWav16kHeader(trailing65).valid, false);
  const trailing64 = new Uint8Array(cleanBase.byteLength + 64);
  trailing64.set(cleanBase, 0);
  assert.equal(inspectRiffWav16kHeader(trailing64).valid, true);

  const oversizedMetadataWav = buildCustomRiffWavBytes({
    chunksBeforeFmt: [{ id: 'JUNK', payload: new Uint8Array(66_000) }],
  });
  assert.equal(inspectRiffWav16kHeader(oversizedMetadataWav).valid, false);

  // Append an odd-sized 5-byte trailing LIST subchunk whose payload ends right at riffEnd (no pad byte)
  const oddTrailingSubchunkLen = 8 + 5;
  const oddFinalWav = new Uint8Array(cleanBase.byteLength + oddTrailingSubchunkLen);
  oddFinalWav.set(cleanBase, 0);
  const oddFinalView = new DataView(oddFinalWav.buffer);
  const origRiffSize = oddFinalView.getUint32(4, true);
  oddFinalView.setUint32(4, origRiffSize + oddTrailingSubchunkLen, true);
  const tailOff = cleanBase.byteLength;
  oddFinalWav.set([0x4c, 0x49, 0x53, 0x54], tailOff); // 'LIST'
  oddFinalView.setUint32(tailOff + 4, 5, true);
  oddFinalWav.set([0x49, 0x4e, 0x46, 0x4f, 0x00], tailOff + 8);
  assert.equal(inspectRiffWav16kHeader(oddFinalWav).valid, true);

  // 4. verifyStudioSampleWithOnnx canonicalizes Vietnamese diacritics ('hoà' <-> 'hòa')
  let sentTargetHeader = '';
  const onnxMatch = await verifyStudioSampleWithOnnx({
    apiBaseUrl: 'http://localhost:4000/v1',
    wavBlob: new Blob([validExtendedWav.buffer as ArrayBuffer], { type: 'audio/wav' }),
    targetText: 'hoà bình',
    contrastText: 'hoà mình',
    fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      sentTargetHeader = decodeURIComponent(hdrs['X-Target-Text'] ?? '');
      return new Response(JSON.stringify({ normalizedTranscript: 'hòa bình' }), { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(sentTargetHeader, 'hòa bình');
  assert.equal(onnxMatch.matchedTarget, true);
});

test('V22-04: Vietnamese rhyme & orthography canonicalization, 4-6 pre-reader ageBand, aria-live regions, keyboard shortcuts & SSR-safe next/dynamic splits', () => {
  // 1. landing-showcase.tsx giềnh/giếch rhyme & hoà/hòa minimal pair carrier check
  assert.equal(extractExactNfcRhyme('giềnh'), 'ênh');
  assert.equal(extractExactNfcRhyme('giếch'), 'êch');
  assert.equal(extractExactNfcRhyme('giếng'), 'iêng');
  assert.equal(isGenuinePhonologicalMinimalPair('bé hoà làm', 'bé hòa nàm', 'l/n'), true);
  assert.equal(isGenuinePhonologicalMinimalPair('giềnh', 'dềnh', 'r/d/gi'), true);

  // 2. Pre-reader 4-6 vs 7-8 ageBand & aria-live regions across /hoc, /non-la-jump, and /voice-lab
  const northPath = DailyPathResponse.parse(buildFallbackDailyPath('NORTH_STANDARD'));
  const readWordTurnPath = {
    ...northPath,
    todayLesson: {
      ...northPath.todayLesson,
      turns: [{ ...northPath.todayLesson.turns[0]!, turnIndex: 0, turnKind: 'READ_WORD' as const }],
    },
  };
  const preReaderHocHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: readWordTurnPath,
      apiUrl: 'http://localhost:4000/v1',
      ageBand: '4-6',
      initialScorePreview: buildSyntheticPronunciationScore('nón lá', 'CONFUSED', 'NORTH_STANDARD'),
      onExitToMap: () => {},
    }),
  );
  assert.equal(preReaderHocHtml.includes('data-age-band="4-6"'), true);
  assert.equal(preReaderHocHtml.includes('Nghe mẫu và nói theo'), true);
  assert.match(
    preReaderHocHtml,
    /class="hoc-speed-btn hoc-speed-active"[^>]*aria-pressed="true"[^>]*data-testid="hoc\.speed\.slow"/,
  );
  assert.match(
    preReaderHocHtml,
    /class="hoc-feedback-heading"[^>]*role="status"[^>]*aria-live="polite"/,
  );

  const reader78HocHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: readWordTurnPath,
      apiUrl: 'http://localhost:4000/v1',
      ageBand: '7-8',
      onExitToMap: () => {},
    }),
  );
  assert.equal(reader78HocHtml.includes('data-age-band="7-8"'), true);
  assert.equal(reader78HocHtml.includes('Đọc to rõ chữ'), true);
  assert.match(
    reader78HocHtml,
    /class="hoc-speed-btn hoc-speed-active"[^>]*aria-pressed="true"[^>]*data-testid="hoc\.speed\.normal"/,
  );

  const runner46Html = renderToStaticMarkup(
    React.createElement(NonLaRunnerArcade, { ageBand: '4-6', reducedMotion: true }),
  );
  const runner78Html = renderToStaticMarkup(
    React.createElement(NonLaRunnerArcade, { ageBand: '7-8', reducedMotion: true }),
  );
  assert.equal(runner46Html.includes('data-pace="warm"'), true);
  assert.equal(runner46Html.includes('Nhịp Ấm Áp · 0.82×'), true);
  assert.match(runner46Html, /<small role="status" aria-live="polite">/);
  assert.equal(runner78Html.includes('data-pace="adventure"'), true);
  assert.equal(runner78Html.includes('Nhịp Phiêu Lưu · 1.00×'), true);

  const labResult: VoiceLabTranscribeResult = {
    rawTranscript: 'no',
    normalizedTranscript: 'no',
    speechDetected: true,
    durationSeconds: 0.9,
    rms: 0.12,
    latencyMs: 95,
    modelName: 'sherpa-onnx',
    calibrated: false,
    targetText: 'no',
    contrastText: 'lo',
    matchedSide: 'PRIMARY',
  };
  const voiceLabHtml = renderToStaticMarkup(
    React.createElement(NonLaVoiceLab, { initialResult: labResult }),
  );
  assert.match(
    voiceLabHtml,
    /tabindex="0"[^>]*aria-selected="true"[^>]*class="voicelab-group-pill active"[^>]*data-testid="voicelab\.group-tab\.l\/n"/,
  );
  assert.match(
    voiceLabHtml,
    /tabindex="-1"[^>]*aria-selected="false"[^>]*class="voicelab-group-pill"[^>]*data-testid="voicelab\.group-tab\.tr\/ch"/,
  );
  assert.match(
    voiceLabHtml,
    /class="voice-lab-result-panel"[^>]*role="status"[^>]*aria-live="polite"[^>]*data-testid="voice-lab\.result"/,
  );

  // 3. Verify SSR-safe next/dynamic splits & home line caps
  for (const [relPath, expectedToken] of [
    ['page.tsx', "import('./_home/authenticated-home-body')"],
    ['page.tsx', "import('./_home/child-secondary-tabs')"],
    [path.join('_home', 'child-secondary-tabs.tsx'), "import('../components/speech-games')"],
    [path.join('_home', 'authenticated-home-body.tsx'), "import('./child-catalog-deck-section')"],
    [path.join('hoc', 'page.tsx'), "import('./daily-lesson-player')"],
    [path.join('_ui', 'non-la-voice-lab.tsx'), "import('./mouth-gym-warmup')"],
  ] as const) {
    const src = fs.readFileSync(path.join(APP_DIR, relPath), 'utf8');
    assert.equal(src.includes("from 'next/dynamic'"), true, `Expected next/dynamic in ${relPath}`);
    assert.equal(src.includes(expectedToken), true, `Expected ${expectedToken} in ${relPath}`);
  }

  const homePageSrc = fs.readFileSync(path.join(APP_DIR, 'page.tsx'), 'utf8');
  assert.equal(
    homePageSrc.includes('{(Boolean(token) || parentGateOpen) && <ChildSecondaryTabs'),
    true,
    'Expected Guest landing / to skip hydrating ChildSecondaryTabs when !token && !parentGateOpen',
  );
  assert.ok(homePageSrc.split(/\r?\n/).length < 400);

  const guestLandingLines = fs
    .readFileSync(path.join(APP_DIR, '_home', 'guest-landing-sections.tsx'), 'utf8')
    .split(/\r?\n/).length;
  assert.ok(guestLandingLines < 350, `Expected guest-landing-sections.tsx < 350 lines, got ${guestLandingLines}`);
});
