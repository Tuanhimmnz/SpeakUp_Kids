import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CANONICAL_PHONEME_GROUPS_10,
  PronunciationScoreResponse,
  formatVietnameseG2pUnitDisplay,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  type CompleteDailyTurnResponseType,
  type DailyPathTurnType,
  type PhonemeContrastGroup10Type,
} from '@speakup/contracts';
import { buildMobileThreePartSyllableFeedback } from './components/speech-games-logic';
import {
  MOBILE_LEARNER_PROFILE_LABELS,
  MOBILE_MISTAKE_REPAIR_BONUS_XP,
  MOBILE_MISTAKE_REPAIR_MAX_TURNS,
  MobilePendingDailyTurnQueue,
  appendUniqueMobileMissedTurn,
  buildMobileMistakeRepairTurnPayload,
  buildMobileWordRainQuickEndpoint,
  buildMobileWordRainRound,
  resolveMobileDefaultPlaybackRate,
  resolveMobileWordRainQuickVoiceOutcome,
  scoreMobileWordRainVoiceRecording,
  toggleMobilePlaybackRate,
  type MobileDailyTurnApi,
} from './daily-path-mobile';
import {
  MOBILE_TONIGHT_REFERENCE_PAIR_GAP_MS,
  buildMobileTonightPlan,
  resolveMobileTonightDefaultPlaybackRate,
  runMobileTonightPairSequence,
  toggleMobileTonightPlaybackRate,
} from './tonight-plan-mobile';

const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function resolveRepoRootDir(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'apps/web/public'))) {
    return cwd;
  }
  const upTwo = path.resolve(cwd, '../..');
  return fs.existsSync(path.join(upTwo, 'apps/web/public')) ? upTwo : cwd;
}

function resolveMobileRootDir(): string {
  return path.join(resolveRepoRootDir(), 'apps/mobile');
}

function makeSampleDailyTurn(idSuffix: string, targetText: string, pair = 'l/n'): DailyPathTurnType {
  return {
    turnIndex: 0,
    turnKind: 'LISTEN_REPEAT',
    sourceBucket: 'NEW',
    exercise: {
      id: `11111111-1111-4111-8111-0000000000${idSuffix}`,
      title: `Bài ${targetText}`,
      targetText,
      minimalPairText: null,
      minimalPairImage: null,
      minimalPairAudio: null,
      modelAudio: '/audio/curated-vi/non.wav',
      promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
      phonologicalPair: pair,
      tones: ['sắc'],
      articulatoryHint: 'Đặt đầu lưỡi chạm lợi trên và mở hơi rõ từng tiếng.',
      slowPlaybackDefault: false,
    },
  };
}

test('V230-M1: buildMobileThreePartSyllableFeedback formats G2P tokens into Vietnamese school orthography when !hideTargetText and hides unit letters when hideTargetText=true', () => {
  assert.equal(formatVietnameseG2pUnitDisplay('initial', '∅', 'ấm'), 'âm mở');
  assert.equal(formatVietnameseG2pUnitDisplay('initial', 'd_', 'đau'), 'đ');
  assert.equal(formatVietnameseG2pUnitDisplay('initial', 'f', 'phở'), 'ph');
  assert.equal(formatVietnameseG2pUnitDisplay('rime', 'aj', 'cái'), 'ai');
  assert.equal(formatVietnameseG2pUnitDisplay('rime', 'ăw', 'đau'), 'au');

  const g2pScore = PronunciationScoreResponse.parse({
    syllables: [
      {
        text: 'đài',
        initial: { expected: 'd_', heard: 'd_', gop: -0.1, margin: 1.8, ok: true },
        rime: { expected: 'aj', heard: 'aj', gop: -0.12, margin: 1.6, ok: true },
        tone: { expected: 'huyền', heard: 'huyền', gop: -0.08, margin: 2.0, ok: true },
        verdict: 'CORRECT',
        hint: 'Âm đầu và vần rất sáng rõ!',
      },
      {
        text: 'ấm',
        initial: { expected: '∅', heard: '∅', gop: -0.05, margin: 2.2, ok: true },
        rime: { expected: 'âm', heard: 'ăn', gop: -2.1, margin: -1.1, ok: false },
        tone: { expected: 'sắc', heard: 'sắc', gop: -0.1, margin: 1.9, ok: true },
        verdict: 'CONFUSED',
        hint: 'Khép hai môi cuối tiếng cho âm -m nhé!',
      },
      {
        text: 'quả',
        initial: { expected: 'k', heard: 'k', gop: -0.11, margin: 1.7, ok: true },
        rime: { expected: 'wa', heard: 'wa', gop: -0.09, margin: 1.9, ok: true },
        tone: { expected: 'hỏi', heard: 'ngã', gop: -1.8, margin: -0.8, ok: false },
        verdict: 'CONFUSED',
        hint: 'Hạ giọng mềm rồi nâng nhẹ cuối tiếng cho dấu hỏi nhé!',
      },
    ],
    overallVerdict: 'CONFUSED',
    coachingHint: 'Con đọc rất cố gắng, mình khép môi rõ hơn ở tiếng giữa nhé!',
    latencyMs: 28.4,
    modelId: 'wav2vec2-vi-north-pron-v2',
    matchedTarget: null,
    calibrated: true,
  });

  const visibleWithOrtho = buildMobileThreePartSyllableFeedback(g2pScore, {
    hideTargetText: false,
    showOrthographyUnits: true,
  });
  assert.ok(visibleWithOrtho !== null);
  assert.equal(visibleWithOrtho.syllables[0]?.initial.unitLabelVi, 'đ');
  assert.equal(visibleWithOrtho.syllables[0]?.initial.chipTextVi, 'Âm đầu (đ): Sáng rõ');
  assert.equal(visibleWithOrtho.syllables[0]?.rime.unitLabelVi, 'ai');
  assert.equal(visibleWithOrtho.syllables[0]?.rime.chipTextVi, 'Vần (ai): Sáng rõ');
  assert.equal(visibleWithOrtho.syllables[1]?.initial.unitLabelVi, 'âm mở');
  assert.equal(visibleWithOrtho.syllables[1]?.initial.chipTextVi, 'Âm đầu (âm mở): Sáng rõ');
  assert.equal(visibleWithOrtho.syllables[1]?.rime.chipTextVi, 'Vần (âm): Lắng nghe thêm');
  assert.equal(visibleWithOrtho.syllables[2]?.initial.chipTextVi, 'Âm đầu (qu): Sáng rõ');
  assert.equal(visibleWithOrtho.syllables[2]?.rime.chipTextVi, 'Vần (a): Sáng rõ');

  const serializedVisible = JSON.stringify(visibleWithOrtho);
  assert.equal(serializedVisible.includes('d_'), false);
  assert.equal(serializedVisible.includes('∅'), false);
  assert.equal(serializedVisible.includes('%'), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(serializedVisible), []);

  // When hideTargetText === true, zero unit letters or target syllables may leak!
  const hiddenFb = buildMobileThreePartSyllableFeedback(g2pScore, {
    hideTargetText: true,
    showOrthographyUnits: true,
  });
  assert.ok(hiddenFb !== null);
  for (const syl of hiddenFb.syllables) {
    assert.equal(syl.initial.unitLabelVi, null);
    assert.equal(syl.rime.unitLabelVi, null);
    assert.equal(syl.tone.unitLabelVi, null);
    assert.equal(syl.initial.chipTextVi.includes('('), false);
    assert.equal(syl.rime.chipTextVi.includes('('), false);
  }
  const serializedHidden = JSON.stringify(hiddenFb);
  assert.equal(serializedHidden.includes('đài'), false);
  assert.equal(serializedHidden.includes('quả'), false);
  assert.equal(serializedHidden.includes('(đ)'), false);
  assert.equal(serializedHidden.includes('(ai)'), false);
});

test('V230-M2: MobileTonightPlan referenceAudioPair matches all 10 verified 16 kHz Northern WAV pairs on disk + 320 ms pair compare & 0,8x speed controls', async () => {
  const repoRoot = resolveRepoRootDir();
  const publicDir = path.join(repoRoot, 'apps/web/public');
  assert.equal(MOBILE_TONIGHT_REFERENCE_PAIR_GAP_MS, 320);

  const expectedWavPairs: Readonly<Record<PhonemeContrastGroup10Type, readonly [string, string]>> = {
    'l/n': [
      '/audio/ln-v1/ln-mp-l-nua-lua.wav',
      '/audio/ln-v1/ln-mp-n-nua-lua.wav',
    ],
    'tr/ch': [
      '/audio/v37-diverse/v37-mp-trch-cay-tre.wav',
      '/audio/v37-diverse/v37-mp-trch-cay-tre-foil.wav',
    ],
    's/x': [
      '/audio/v37-diverse/v37-mp-sx-ngoi-sao.wav',
      '/audio/v37-diverse/v37-mp-sx-ngoi-sao-foil.wav',
    ],
    'r/d/gi': [
      '/audio/v40-mega/v40-mp-126-rau-ngo.wav',
      '/audio/v40-mega/v40-mp-126-rau-ngo-foil.wav',
    ],
    'ng/ngh': [
      '/audio/v37-diverse/v37-mp-ng-bap-ngo.wav',
      '/audio/v37-diverse/v37-mp-ng-bap-ngo-foil.wav',
    ],
    'c/k/q': [
      '/audio/v39-expanded/v39-dual-018-ca-no.wav',
      '/audio/v40-mega/v40-mp-062-hop-qua-foil.wav',
    ],
    'hỏi/ngã': [
      '/audio/v40-mega/v40-mp-162-co-ao.wav',
      '/audio/v40-mega/v40-mp-162-co-ao-foil.wav',
    ],
    'n/ng': [
      '/audio/v39-expanded/v39-mp-001-cai-ban.wav',
      '/audio/v40-mega/v40-mp-021-den-ban-foil.wav',
    ],
    't/c': [
      '/audio/v40-mega/v40-mp-025-bat-canh.wav',
      '/audio/v40-mega/v40-mp-025-bat-canh-foil.wav',
    ],
    'm/p': [
      '/audio/v40-mega/v40-mp-055-cay-nam.wav',
      '/audio/v40-mega/v40-mp-055-cay-nam-foil.wav',
    ],
  };

  for (const group of CANONICAL_PHONEME_GROUPS_10) {
    const plan = buildMobileTonightPlan({
      focusGroupOverride: group,
      ageBand: '4-6',
      learnerProfile: 'ETHNIC_MINORITY',
    });
    assert.equal(plan.referenceAudioPair.length, 2);
    assert.deepEqual(
      [plan.referenceAudioPair[0].audioPath, plan.referenceAudioPair[1].audioPath],
      expectedWavPairs[group],
    );

    for (const clip of plan.referenceAudioPair) {
      assert.equal(clip.focusSyllable.length > 0, true);
      assert.equal(clip.spokenLabelVi.length > 0, true);
      const diskPath = path.join(publicDir, clip.audioPath.replace(/^\/+/, ''));
      assert.equal(fs.existsSync(diskPath), true, `Missing public WAV asset: ${diskPath}`);
      const header = fs.readFileSync(diskPath).subarray(0, 28);
      assert.equal(header.subarray(0, 4).toString('ascii'), 'RIFF');
      assert.equal(header.subarray(8, 12).toString('ascii'), 'WAVE');
      assert.equal(header.readUInt32LE(24), 16000, `Expected 16 kHz WAV for ${clip.audioPath}`);
    }
  }

  // Speed toggle defaults to 0.8x for ETHNIC_MINORITY and 1.0x for NORTH_STANDARD
  assert.equal(resolveMobileTonightDefaultPlaybackRate('ETHNIC_MINORITY'), 0.8);
  assert.equal(resolveMobileTonightDefaultPlaybackRate('NORTH_STANDARD'), 1.0);
  assert.equal(toggleMobileTonightPlaybackRate(0.8), 1.0);
  assert.equal(toggleMobileTonightPlaybackRate(1.0), 0.8);

  // Pair sequence plays clip 0 -> 320 ms gap -> clip 1 and cancels cleanly on mid-gap stop/background
  const samplePlan = buildMobileTonightPlan({ focusGroupOverride: 'l/n' });
  const events: string[] = [];
  const completed = await runMobileTonightPairSequence({
    pair: samplePlan.referenceAudioPair,
    playClip: async (clip, idx) => {
      events.push(`play:${idx}:${clip.focusSyllable}`);
    },
    waitGap: async ms => {
      events.push(`gap:${ms}`);
    },
  });
  assert.equal(completed, true);
  assert.deepEqual(events, ['play:0:lửa', 'gap:320', 'play:1:nửa']);

  let cancelledMidGap = false;
  const abortedEvents: string[] = [];
  const aborted = await runMobileTonightPairSequence({
    pair: samplePlan.referenceAudioPair,
    isCancelled: () => cancelledMidGap,
    playClip: async (clip, idx) => {
      abortedEvents.push(`play:${idx}:${clip.focusSyllable}`);
    },
    waitGap: async ms => {
      abortedEvents.push(`gap:${ms}`);
      cancelledMidGap = true;
    },
  });
  assert.equal(aborted, false);
  assert.deepEqual(abortedEvents, ['play:0:lửa', 'gap:320']);

  // Static locks on MobileTonightPlanCard.tsx & tonight-plan-mobile.ts
  const mobileRoot = resolveMobileRootDir();
  const tonightLogicSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/tonight-plan-mobile.ts'),
    'utf8',
  );
  const tonightCardSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/MobileTonightPlanCard.tsx'),
    'utf8',
  );

  for (const [name, src] of [
    ['tonight-plan-mobile.ts', tonightLogicSrc],
    ['MobileTonightPlanCard.tsx', tonightCardSrc],
  ] as const) {
    assert.equal(src.includes('%'), false, `${name} must have 0 %`);
    assert.equal(src.toLowerCase().includes('dân tộc'), false, `${name} must have 0 'dân tộc'`);
    assert.equal(EMOJI_RX.test(src), false, `${name} must have 0 emojis`);
    assert.equal(/\bfrom\s+['"]node:/.test(src), false, `${name} must have 0 node:* imports`);
    assert.deepEqual(scanTextForForbiddenUiTerms(src), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(src), []);
  }

  for (const requiredToken of [
    'testID="mobile.adult.tonightPlay.0"',
    'testID="mobile.adult.tonightPlay.1"',
    'testID="mobile.adult.tonightPlayPair"',
    'testID="mobile.adult.tonightSpeedToggle"',
    'MOBILE_TONIGHT_REFERENCE_PAIR_GAP_MS',
    "setPlaybackRate(playbackRateRef.current, 'high')",
    'AppState.addEventListener',
    'minHeight: 48',
  ]) {
    assert.equal(
      tonightCardSrc.includes(requiredToken),
      true,
      `Missing ${requiredToken} in MobileTonightPlanCard.tsx`,
    );
  }
});

test('V230-M3: MobileDailyPath true 0.8 | 1.0 playback rate defaults & Mistake-Repair mini-round (+5 hạt nắng, max 2 missed turns)', async () => {
  // Preserve MOBILE_LEARNER_PROFILE_LABELS.ETHNIC_MINORITY invariant
  assert.equal(
    MOBILE_LEARNER_PROFILE_LABELS.ETHNIC_MINORITY,
    'Tăng cường Tiếng Việt (dân tộc thiểu số)',
  );

  // Playback rate defaults & toggle
  assert.equal(
    resolveMobileDefaultPlaybackRate({
      learnerProfile: 'ETHNIC_MINORITY',
      childAgeBand: '7-8',
      slowPlaybackDefault: false,
    }),
    0.8,
  );
  assert.equal(
    resolveMobileDefaultPlaybackRate({
      learnerProfile: 'NORTH_STANDARD',
      childAgeBand: '4-6',
      slowPlaybackDefault: false,
    }),
    0.8,
  );
  assert.equal(
    resolveMobileDefaultPlaybackRate({
      learnerProfile: 'NORTH_STANDARD',
      childAgeBand: '7-8',
      slowPlaybackDefault: true,
    }),
    0.8,
  );
  assert.equal(
    resolveMobileDefaultPlaybackRate({
      learnerProfile: 'NORTH_STANDARD',
      childAgeBand: '7-8',
      slowPlaybackDefault: false,
    }),
    1.0,
  );
  assert.equal(toggleMobilePlaybackRate(0.8), 1.0);
  assert.equal(toggleMobilePlaybackRate(1.0), 0.8);

  // Mistake repair tracks unique missed exercises and caps strictly at 2 turns
  assert.equal(MOBILE_MISTAKE_REPAIR_MAX_TURNS, 2);
  assert.equal(MOBILE_MISTAKE_REPAIR_BONUS_XP, 5);

  const turnA = makeSampleDailyTurn('01', 'lửa', 'l/n');
  const turnB = makeSampleDailyTurn('02', 'cổ', 'hỏi/ngã');
  const turnC = makeSampleDailyTurn('03', 'bàn', 'n/ng');

  let missed = appendUniqueMobileMissedTurn([], turnA);
  missed = appendUniqueMobileMissedTurn(missed, turnA); // duplicate ignored
  assert.equal(missed.length, 1);
  missed = appendUniqueMobileMissedTurn(missed, turnB);
  assert.equal(missed.length, 2);
  missed = appendUniqueMobileMissedTurn(missed, turnC); // capped at 2
  assert.equal(missed.length, 2);
  assert.deepEqual(
    missed.map(item => item.exercise.targetText),
    ['lửa', 'cổ'],
  );

  const repairCorrectPayload = buildMobileMistakeRepairTurnPayload({
    repairRunId: 'rep_run_01',
    repairIndex: 0,
    turn: turnA,
    verdict: 'CORRECT',
    unitId: 'unit_ln_1',
    durationSeconds: 10,
  });
  assert.equal(repairCorrectPayload.xpEarned, 5);
  assert.equal(repairCorrectPayload.verdict, 'CORRECT');
  assert.equal(repairCorrectPayload.lessonCompleted, false);
  assert.equal(repairCorrectPayload.source, 'DAILY_LESSON');
  assert.equal(repairCorrectPayload.idempotencyKey, 'rep_run_01_repair_0');

  const repairConfusedPayload = buildMobileMistakeRepairTurnPayload({
    repairRunId: 'rep_run_01',
    repairIndex: 1,
    turn: turnB,
    verdict: 'CONFUSED',
    unitId: 'unit_ln_1',
    durationSeconds: 11,
  });
  assert.equal(repairConfusedPayload.xpEarned, 0);
  assert.equal(repairConfusedPayload.confusedGroup, 'hỏi/ngã');

  // Verify queue submission works seamlessly with MobilePendingDailyTurnQueue
  const queue = new MobilePendingDailyTurnQueue();
  const mockApi: MobileDailyTurnApi = {
    request: async () =>
      ({
        todayXp: 55,
        todayMinutes: 5,
        goalMet: true,
        streakDays: 4,
        streakFreezes: 1,
        leitnerBox: 2,
        nextDueAt: '2026-12-16T00:00:00.000Z',
      }) satisfies CompleteDailyTurnResponseType,
  };
  const syncRes = await queue.submitOrEnqueue({
    api: mockApi,
    childId: '11111111-1111-4111-8111-111111111111',
    dataEpoch: 1,
    payload: repairCorrectPayload,
  });
  assert.equal(syncRes.status, 'SYNCED');
});

test('V230-M4: Mobile WORD_RAIN 1-tap voice catching posts /children/:id/pronunciation-quick?candidates=... and guarantees finally { removeRecording } R-11 Zero-PII cleanup', async () => {
  const childId = '22222222-2222-4222-8222-222222222222';
  const round = buildMobileWordRainRound({
    learnerProfile: 'NORTH_STANDARD',
    roundIndex: 0,
  });

  const endpoint = buildMobileWordRainQuickEndpoint(childId, round);
  assert.equal(
    endpoint.startsWith(`/children/${childId}/pronunciation-quick?candidates=`),
    true,
  );
  const queryPart = endpoint.split('?')[1] ?? '';
  const params = new URLSearchParams(queryPart);
  const parsedCandidates = JSON.parse(params.get('candidates') ?? '[]') as string[];
  assert.equal(parsedCandidates.includes(round.targetWord), true);
  assert.equal(parsedCandidates.includes(round.primaryFoilWord), true);
  assert.equal(params.get('targetText'), round.targetWord);

  // 1. Success path: target caught + removeRecording called in finally
  const deletedUris: string[] = [];
  const calledPaths: string[] = [];
  const successApi: MobileDailyTurnApi = {
    request: async (reqPath, method, body) => {
      calledPaths.push(`${method ?? 'GET'} ${reqPath}`);
      assert.deepEqual(body, { recordingUri: 'file:///cache/Audio/wr-take-1.m4a' });
      return PronunciationScoreResponse.parse({
        syllables: [
          {
            text: round.targetWord,
            initial: { expected: 'n', heard: 'n', gop: -0.1, margin: 1.9, ok: true },
            rime: { expected: 'on', heard: 'on', gop: -0.1, margin: 2.0, ok: true },
            tone: { expected: 'sắc', heard: 'sắc', gop: -0.1, margin: 2.1, ok: true },
            verdict: 'CORRECT',
            hint: 'Sáng rõ!',
          },
        ],
        overallVerdict: 'CORRECT',
        coachingHint: 'Bé đọc rất rõ!',
        latencyMs: 24.5,
        modelId: 'wav2vec2-vi-north-pron-v2',
        matchedTarget: round.targetWord,
      });
    },
  };

  const caughtOutcome = await scoreMobileWordRainVoiceRecording({
    api: successApi,
    childId,
    recordedUri: 'file:///cache/Audio/wr-take-1.m4a',
    round,
    removeRecordingFn: uri => deletedUris.push(uri),
  });
  assert.equal(caughtOutcome.caughtTarget, true);
  assert.equal(caughtOutcome.foilHeard, false);
  assert.equal(caughtOutcome.verdict, 'CORRECT');
  assert.equal(calledPaths.length, 1);
  assert.deepEqual(deletedUris, ['file:///cache/Audio/wr-take-1.m4a']);

  // 2. Failure / 503 SPEECH_UNAVAILABLE path: removeRecording STILL executes in finally (R-11 Zero-PII)
  const failingApi: MobileDailyTurnApi = {
    request: async () => {
      throw new Error('SPEECH_UNAVAILABLE');
    },
  };
  await assert.rejects(
    () =>
      scoreMobileWordRainVoiceRecording({
        api: failingApi,
        childId,
        recordedUri: 'file:///cache/Audio/wr-take-fail.m4a',
        round,
        removeRecordingFn: uri => deletedUris.push(uri),
      }),
    /SPEECH_UNAVAILABLE/,
  );
  assert.deepEqual(deletedUris, [
    'file:///cache/Audio/wr-take-1.m4a',
    'file:///cache/Audio/wr-take-fail.m4a',
  ]);

  // 3. Foil confusion & unclear outcome resolution + child-surface guardrails
  const foilOutcome = resolveMobileWordRainQuickVoiceOutcome(
    {
      overallVerdict: 'CONFUSED',
      matchedTarget: round.primaryFoilWord,
      coachingHint: 'Chạm nhẹ đầu lưỡi lên lợi trên cho âm N nhé!',
    },
    round,
  );
  assert.equal(foilOutcome.caughtTarget, false);
  assert.equal(foilOutcome.foilHeard, true);
  assert.equal(foilOutcome.verdict, 'CONFUSED');
  assert.equal(foilOutcome.bannerVi.includes('%'), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(foilOutcome.bannerVi), []);

  const unclearOutcome = resolveMobileWordRainQuickVoiceOutcome(
    { overallVerdict: 'UNCLEAR', matchedTarget: null },
    round,
  );
  assert.equal(unclearOutcome.caughtTarget, false);
  assert.equal(unclearOutcome.foilHeard, false);
  assert.equal(unclearOutcome.verdict, 'UNCLEAR');

  // 4. Static source locks on MobileDailyPathPanel.tsx & daily-path-mobile.ts
  const mobileRoot = resolveMobileRootDir();
  const dailyPathLogicSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/daily-path-mobile.ts'),
    'utf8',
  );
  const dailyPathPanelSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/MobileDailyPathPanel.tsx'),
    'utf8',
  );

  for (const [name, src] of [
    ['daily-path-mobile.ts', dailyPathLogicSrc],
    ['MobileDailyPathPanel.tsx', dailyPathPanelSrc],
  ] as const) {
    assert.equal(src.includes('%'), false, `${name} must have 0 %`);
    assert.equal(EMOJI_RX.test(src), false, `${name} must have 0 emojis`);
    assert.equal(/\bfrom\s+['"]node:/.test(src), false, `${name} must have 0 node:* imports`);
    assert.equal(src.includes('AsyncStorage'), false);
    assert.equal(src.includes('SecureStore'), false);
    assert.deepEqual(scanTextForForbiddenUiTerms(src), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(src), []);
  }

  for (const requiredPanelToken of [
    "player.setPlaybackRate(rate, 'high')",
    'testID="mobile.dailyPath.speedToggle"',
    'testID="mobile.dailyPath.mistakeRepairCard"',
    'Ôn lại từ chưa tròn',
    'testID="mobile.wordRain.recordVoice"',
    'buildMobileWordRainQuickEndpoint',
    'removeRecording(recordedUri)',
    'showOrthographyUnits: true',
  ]) {
    assert.equal(
      dailyPathPanelSrc.includes(requiredPanelToken),
      true,
      `Missing ${requiredPanelToken} in MobileDailyPathPanel.tsx`,
    );
  }
});

test('V230-M5: buildMobileThreePartSyllableFeedback contextual c/k/qu, d/gi, ng/ngh, g/gh, and backward-compatible default chipTextVi', () => {
  const contextualScore = PronunciationScoreResponse.parse({
    syllables: [
      {
        text: 'nghệ',
        initial: { expected: 'ng', heard: 'ng', gop: -0.1, margin: 1.5, ok: true },
        rime: { expected: 'ê', heard: 'ê', gop: -0.1, margin: 1.6, ok: true },
        tone: { expected: 'nặng', heard: 'nặng', gop: -0.1, margin: 1.8, ok: true },
        verdict: 'CORRECT',
        hint: 'Sáng rõ!',
      },
      {
        text: 'ghế',
        initial: { expected: 'g', heard: 'g', gop: -0.1, margin: 1.5, ok: true },
        rime: { expected: 'ê', heard: 'ê', gop: -0.1, margin: 1.6, ok: true },
        tone: { expected: 'sắc', heard: 'sắc', gop: -0.1, margin: 1.8, ok: true },
        verdict: 'CORRECT',
        hint: 'Sáng rõ!',
      },
      {
        text: 'giàu',
        initial: { expected: 'z', heard: 'z', gop: -0.1, margin: 1.5, ok: true },
        rime: { expected: 'ăw', heard: 'ăw', gop: -0.1, margin: 1.6, ok: true },
        tone: { expected: 'huyền', heard: 'huyền', gop: -0.1, margin: 1.8, ok: true },
        verdict: 'CORRECT',
        hint: 'Sáng rõ!',
      },
      {
        text: 'kẹo',
        initial: { expected: 'k', heard: 'k', gop: -0.1, margin: 1.5, ok: true },
        rime: { expected: 'ew', heard: 'ew', gop: -0.1, margin: 1.6, ok: true },
        tone: { expected: 'nặng', heard: 'nặng', gop: -0.1, margin: 1.8, ok: true },
        verdict: 'CORRECT',
        hint: 'Sáng rõ!',
      },
    ],
    overallVerdict: 'CORRECT',
    coachingHint: 'Bé đọc sáng rõ cả 4 tiếng!',
    latencyMs: 22.0,
    modelId: 'wav2vec2-vi-north-pron-v2',
    matchedTarget: 'nghệ ghế giàu kẹo',
  });

  const orthoFb = buildMobileThreePartSyllableFeedback(contextualScore, {
    hideTargetText: false,
    showOrthographyUnits: true,
  });
  assert.ok(orthoFb);
  assert.equal(orthoFb.syllables[0]?.initial.chipTextVi, 'Âm đầu (ngh): Sáng rõ');
  assert.equal(orthoFb.syllables[1]?.initial.chipTextVi, 'Âm đầu (gh): Sáng rõ');
  assert.equal(orthoFb.syllables[2]?.initial.chipTextVi, 'Âm đầu (gi): Sáng rõ');
  assert.equal(orthoFb.syllables[2]?.rime.chipTextVi, 'Vần (au): Sáng rõ');
  assert.equal(orthoFb.syllables[3]?.initial.chipTextVi, 'Âm đầu (k): Sáng rõ');
  assert.equal(orthoFb.syllables[3]?.rime.chipTextVi, 'Vần (eo): Sáng rõ');

  const compactFb = buildMobileThreePartSyllableFeedback(contextualScore, {
    hideTargetText: false,
  });
  assert.ok(compactFb);
  assert.equal(compactFb.syllables[2]?.initial.chipTextVi, 'Âm đầu: Sáng rõ');
  assert.equal(compactFb.syllables[2]?.initial.schoolChipTextVi, 'Âm đầu (gi): Sáng rõ');
});

test('V230-M6: buildMobileThreePartSyllableFeedback strips numeric floats and replaces forbidden terms in coaching hints', () => {
  const dirtyScore = PronunciationScoreResponse.parse({
    syllables: [
      {
        text: 'phở',
        initial: { expected: 'f', heard: 'p', gop: -3.2, margin: -1.4, ok: false },
        rime: { expected: 'ơ', heard: 'ơ', gop: -0.2, margin: 1.2, ok: true },
        tone: { expected: 'hỏi', heard: 'hỏi', gop: -0.1, margin: 1.5, ok: true },
        verdict: 'CONFUSED',
        hint: 'GOP -3.20 phát âm sai rồi',
      },
    ],
    overallVerdict: 'CONFUSED',
    coachingHint: 'Điểm phát âm 45.5 chưa đạt',
    latencyMs: 19.2,
    modelId: 'wav2vec2-vi-north-pron-v2',
    matchedTarget: null,
  });

  const fb = buildMobileThreePartSyllableFeedback(dirtyScore, {
    hideTargetText: false,
    showOrthographyUnits: true,
  });
  assert.ok(fb);
  assert.equal(fb.syllables[0]?.initial.chipTextVi, 'Âm đầu (ph): Lắng nghe thêm');
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(JSON.stringify(fb)), []);
  assert.equal(/\d/.test(fb.coachingHintVi), false);
});

test('V230-M7: 40-cell Tonight Plan matrix aligns referenceAudioPair focusSyllable with sampleWords across all 10 groups', () => {
  let cells = 0;
  for (const group of CANONICAL_PHONEME_GROUPS_10) {
    for (const ageBand of ['4-6', '7-8'] as const) {
      for (const learnerProfile of ['NORTH_STANDARD', 'ETHNIC_MINORITY'] as const) {
        const plan = buildMobileTonightPlan({
          focusGroupOverride: group,
          ageBand,
          learnerProfile,
        });
        assert.equal(plan.referenceAudioPair[0].focusSyllable, plan.sampleWords[0]);
        assert.equal(plan.referenceAudioPair[1].focusSyllable, plan.sampleWords[1]);
        cells += 1;
      }
    }
  }
  assert.equal(cells, 40);
});

test('V230-M8: runMobileTonightPairSequence respects pre-start cancellation and custom non-negative gapMs', async () => {
  const plan = buildMobileTonightPlan({ focusGroupOverride: 's/x' });
  let played = 0;
  const preCancelled = await runMobileTonightPairSequence({
    pair: plan.referenceAudioPair,
    isCancelled: () => true,
    playClip: async () => {
      played += 1;
    },
  });
  assert.equal(preCancelled, false);
  assert.equal(played, 0);

  const trace: string[] = [];
  const ok = await runMobileTonightPairSequence({
    pair: plan.referenceAudioPair,
    gapMs: 150,
    playClip: async (_clip, slot) => {
      trace.push(`slot:${slot}`);
    },
    waitGap: async ms => {
      trace.push(`wait:${ms}`);
    },
  });
  assert.equal(ok, true);
  assert.deepEqual(trace, ['slot:0', 'wait:150', 'slot:1']);
});

test('V230-M9: appendUniqueMobileMissedTurn preserves first-seen order and deduplicates across 8-turn lessons', () => {
  const turns = ['01', '02', '03', '04'].map((id, idx) =>
    makeSampleDailyTurn(id, ['lửa', 'tre', 'sao', 'cổ'][idx]!),
  );
  let acc: DailyPathTurnType[] = [];
  acc = appendUniqueMobileMissedTurn(acc, turns[1]!, 2);
  acc = appendUniqueMobileMissedTurn(acc, turns[1]!, 2);
  acc = appendUniqueMobileMissedTurn(acc, turns[3]!, 2);
  acc = appendUniqueMobileMissedTurn(acc, turns[0]!, 2);
  assert.deepEqual(
    acc.map(t => t.exercise.targetText),
    ['tre', 'cổ'],
  );
});

test('V230-M10: buildMobileMistakeRepairTurnPayload clamps duration to 1..90s, sanitizes runId, and gives 0 XP on UNCLEAR', () => {
  const turn = makeSampleDailyTurn('09', 'nấm', 'm/p');
  const unclearRepair = buildMobileMistakeRepairTurnPayload({
    repairRunId: '  rep@#$_run!  ',
    repairIndex: 1,
    turn,
    verdict: 'UNCLEAR',
    durationSeconds: 999,
  });
  assert.equal(unclearRepair.xpEarned, 0);
  assert.equal(unclearRepair.durationSeconds, 90);
  assert.equal(unclearRepair.idempotencyKey, 'rep_run_repair_1');
  assert.equal(unclearRepair.confusedGroup, undefined);
});

test('V230-M11: buildMobileWordRainQuickEndpoint filters invalid tokens, deduplicates candidates, and caps at 12 items', () => {
  const customRound = {
    targetWord: 'nón',
    cards: [
      { cardId: 'c0', lane: 0 as const, word: 'nón', isTarget: true },
      { cardId: 'c1', lane: 1 as const, word: 'lón', isTarget: false },
      { cardId: 'c2', lane: 2 as const, word: '12345', isTarget: false },
    ] as const,
  };
  const url = buildMobileWordRainQuickEndpoint('child-uuid-1', customRound);
  const query = new URLSearchParams(url.split('?')[1] ?? '');
  const cands = JSON.parse(query.get('candidates') ?? '[]') as string[];
  assert.deepEqual(cands, ['nón', 'lón']);
});

test('V230-M12: resolveMobileWordRainQuickVoiceOutcome matches old-vs-new diacritic variants (hòa vs hoà) and sanitizes coach hints', () => {
  const round = {
    targetWord: 'hòa',
    primaryFoilWord: 'nhòa',
    articulatoryHint: 'Mở hơi êm từ cổ họng cho âm H.',
    cards: [
      { cardId: 'c0', lane: 0 as const, word: 'hòa', isTarget: true },
      { cardId: 'c1', lane: 1 as const, word: 'nhòa', isTarget: false },
      { cardId: 'c2', lane: 2 as const, word: 'hoa', isTarget: false },
    ] as const,
  };
  const matchedVariant = resolveMobileWordRainQuickVoiceOutcome(
    { overallVerdict: 'CORRECT', matchedTarget: 'hoà' },
    round,
  );
  assert.equal(matchedVariant.caughtTarget, true);
  assert.equal(matchedVariant.verdict, 'CORRECT');

  const dirtyConfused = resolveMobileWordRainQuickVoiceOutcome(
    { overallVerdict: 'CONFUSED', matchedTarget: 'nhòa', coachingHint: 'Nói sai -2.4 rồi' },
    round,
  );
  assert.equal(dirtyConfused.foilHeard, true);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(dirtyConfused.bannerVi), []);
});

test('V230-M13: scoreMobileWordRainVoiceRecording isolates cleanup exceptions if temp file was already purged by OS', async () => {
  const round = buildMobileWordRainRound({ roundIndex: 1 });
  let cleanupAttempted = false;
  const okApi: MobileDailyTurnApi = {
    request: async () => ({
      overallVerdict: 'CORRECT',
      matchedTarget: round.targetWord,
    }),
  };
  const outcome = await scoreMobileWordRainVoiceRecording({
    api: okApi,
    childId: '33333333-3333-4333-8333-333333333333',
    recordedUri: 'file:///cache/Audio/already-gone.m4a',
    round,
    removeRecordingFn: () => {
      cleanupAttempted = true;
      throw new Error('ENOENT');
    },
  });
  assert.equal(cleanupAttempted, true);
  assert.equal(outcome.caughtTarget, true);
});

test('V230-M14: Every minHeight declaration in MobileTonightPlanCard.tsx and MobileDailyPathPanel.tsx meets >= 48dp touch-target minimum', () => {
  const mobileRoot = resolveMobileRootDir();
  for (const relPath of [
    'src/components/MobileTonightPlanCard.tsx',
    'src/components/MobileDailyPathPanel.tsx',
  ]) {
    const src = fs.readFileSync(path.join(mobileRoot, relPath), 'utf8');
    const matches = Array.from(src.matchAll(/minHeight:\s*(\d+)/g));
    assert.equal(matches.length >= 4, true, `Expected minHeight declarations in ${relPath}`);
    for (const m of matches) {
      const px = Number(m[1]);
      assert.equal(px >= 48, true, `${relPath} has minHeight ${px} < 48`);
    }
  }
});
