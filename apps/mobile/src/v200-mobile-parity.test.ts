import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CANONICAL_PHONEME_GROUPS_10,
  CompleteDailyTurnInput,
  Exercise,
  PronunciationScoreResponse,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import type { z } from 'zod';
import {
  buildMobileSpeechGameDailyTurnPayload,
  buildMobileThreePartSyllableFeedback,
  mapMobileGameOutcomeToDailyTurn,
} from './components/speech-games-logic';
import {
  MOBILE_DAILY_GOAL_MINUTES_OPTIONS,
  MOBILE_LEARNER_PROFILE_LABELS,
  buildMobileChildProfileUpdatePayload,
  buildMobileDailyTurnPayload,
  buildMobileLessonTurnIdempotencyKey,
  buildMobileWordRainRound,
  buildMobileWordRainTapTurnPayload,
  formatMobileLessonCompletionBanner,
  formatMobileLessonIntroBanner,
  formatMobileLessonTurnCountTabLabel,
  formatMobileStreakAndGoalSummary,
  toggleMobileFocusPhonemePair,
} from './daily-path-mobile';
import {
  DEFAULT_PAIR_CUES,
  MOBILE_PHONOLOGICAL_PAIR_CHIPS,
  buildFilteredMobileDeck,
  resolveMobileArticulatoryCue,
  sortMobileExercisesFeaturedV39,
} from './practice';

type ExerciseItem = z.infer<typeof Exercise>;

const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function resolveMobileRootDir(): string {
  const fromRepoRoot = path.resolve(process.cwd(), 'apps/mobile');
  return fs.existsSync(fromRepoRoot) ? fromRepoRoot : process.cwd();
}

test('V200-M1 (P0-M1): buildMobileThreePartSyllableFeedback emits 0%, 0 numeric GOP/scores, masks Tiếng 1..N when hideTargetText=true, and speech-games-ui gates pointsOutOf10 & transcript behind adultUnlocked', () => {
  assert.equal(buildMobileThreePartSyllableFeedback(null, { hideTargetText: false }), null);
  assert.equal(
    buildMobileThreePartSyllableFeedback(
      { syllables: [], coachingHint: '' },
      { hideTargetText: false },
    ),
    null,
  );

  const sampleScore = PronunciationScoreResponse.parse({
    syllables: [
      {
        text: 'nón',
        initial: { expected: 'n', heard: 'l', gop: -2.45, margin: -1.6, ok: false },
        rime: { expected: 'on', heard: 'on', gop: -0.14, margin: 2.1, ok: true },
        tone: { expected: 'sắc', heard: 'sắc', gop: -0.09, margin: 2.3, ok: true },
        verdict: 'CONFUSED',
        hint: 'Đặt đầu lưỡi chạm lợi trên và ngân nhẹ qua mũi nhé!',
      },
      {
        text: 'lá',
        initial: { expected: 'l', heard: 'l', gop: -0.12, margin: 2.0, ok: true },
        rime: { expected: 'a', heard: 'a', gop: -0.1, margin: 2.4, ok: true },
        tone: { expected: 'sắc', heard: 'ngã', gop: -1.85, margin: -0.7, ok: false },
        verdict: 'CONFUSED',
        hint: 'Nâng gọn giọng lên cho dấu sắc nhé!',
      },
    ],
    overallVerdict: 'CONFUSED',
    coachingHint: 'Con đọc rất cố gắng, mình nghe lại mẫu nhé!',
    latencyMs: 37.5,
    modelId: 'wav2vec2-vi-north-pron-v2',
    matchedTarget: null,
    calibrated: true,
  });

  // 1. Visible target text mode (7-8 or non-picture card)
  const visibleFb = buildMobileThreePartSyllableFeedback(sampleScore, { hideTargetText: false });
  assert.ok(visibleFb !== null);
  assert.equal(visibleFb.syllables.length, 2);
  assert.equal(visibleFb.syllables[0]?.syllableLabel, 'nón');
  assert.equal(visibleFb.syllables[0]?.initial.chipTextVi, 'Âm đầu: Lắng nghe thêm');
  assert.equal(visibleFb.syllables[0]?.rime.chipTextVi, 'Vần: Sáng rõ');
  assert.equal(visibleFb.syllables[0]?.tone.chipTextVi, 'Thanh: Sáng rõ');
  assert.equal(visibleFb.syllables[1]?.syllableLabel, 'lá');
  assert.equal(visibleFb.syllables[1]?.tone.chipTextVi, 'Thanh: Lắng nghe thêm');

  const serializedVisible = JSON.stringify(visibleFb);
  assert.equal(serializedVisible.includes('%'), false, '3-part feedback must contain 0 %');
  assert.equal(
    /-?\d+\.\d+/.test(serializedVisible),
    false,
    '3-part feedback must never leak float GOP or margin values',
  );
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(serializedVisible), []);

  // 2. Masked target text mode (hideTargetText === true -> Tiếng 1..N, zero answer leak!)
  const maskedFb = buildMobileThreePartSyllableFeedback(sampleScore, { hideTargetText: true });
  assert.ok(maskedFb !== null);
  assert.equal(maskedFb.syllables[0]?.syllableLabel, 'Tiếng 1');
  assert.equal(maskedFb.syllables[1]?.syllableLabel, 'Tiếng 2');
  const serializedMasked = JSON.stringify(maskedFb);
  assert.equal(serializedMasked.includes('nón'), false);
  assert.equal(serializedMasked.includes('lá'), false);
  assert.equal(serializedMasked.includes('%'), false);

  // 3. Static guardrail check on speech-games-ui.tsx
  const mobileRoot = resolveMobileRootDir();
  const gamesUiSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/speech-games-ui.tsx'),
    'utf8',
  );
  assert.equal(gamesUiSrc.includes('void adultUnlocked'), false);
  assert.equal(gamesUiSrc.includes('adultUnlocked={adultUnlocked}'), true);
  assert.equal(gamesUiSrc.includes('testID="mobile.game.pronunciation3Part"'), true);
  assert.match(
    gamesUiSrc,
    /Boolean\(adultUnlocked\)\s*&&\s*\(\s*<>[\s\S]*?pointsOutOf10\}\/10[\s\S]*?Giọng bé vừa thu:/,
    'pointsOutOf10/10 and Giọng bé vừa thu: must be strictly gated inside Boolean(adultUnlocked)',
  );
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(gamesUiSrc), []);
  assert.deepEqual(scanTextForForbiddenUiTerms(gamesUiSrc), []);
});

test('V200-M2 (P1-M2): daily-path-mobile.ts is pure (0 react-native, 0 node:*, 0 %, 0 emojis), builds valid daily-turn & WordRain rounds, and App.tsx preserves all VNLaw locks', () => {
  const mobileRoot = resolveMobileRootDir();
  const dailyPathMobileSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/daily-path-mobile.ts'),
    'utf8',
  );
  const dailyPathPanelSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/MobileDailyPathPanel.tsx'),
    'utf8',
  );
  const appSrc = fs.readFileSync(path.join(mobileRoot, 'App.tsx'), 'utf8');

  // 1. Strict purity & guardrail checks on daily-path-mobile.ts
  assert.equal(
    /['"]react-native['"]/.test(dailyPathMobileSrc),
    false,
    'daily-path-mobile.ts must have 0 react-native imports',
  );
  assert.equal(
    /\bfrom\s+['"]node:/.test(dailyPathMobileSrc),
    false,
    'daily-path-mobile.ts must have 0 node:* imports',
  );
  assert.equal(dailyPathMobileSrc.includes('%'), false, 'daily-path-mobile.ts must have 0 %');
  assert.equal(EMOJI_RX.test(dailyPathMobileSrc), false, 'daily-path-mobile.ts must have 0 emojis');
  assert.deepEqual(scanTextForForbiddenUiTerms(dailyPathMobileSrc), []);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(dailyPathMobileSrc), []);

  // Guardrails on MobileDailyPathPanel.tsx
  assert.equal(/\bfrom\s+['"]node:/.test(dailyPathPanelSrc), false);
  assert.equal(EMOJI_RX.test(dailyPathPanelSrc), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(dailyPathPanelSrc), []);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(dailyPathPanelSrc), []);

  // 2. MOBILE_LEARNER_PROFILE_LABELS & formatMobileStreakAndGoalSummary
  assert.equal(MOBILE_LEARNER_PROFILE_LABELS.NORTH_STANDARD, 'Chuẩn Tiếng Việt miền Bắc');
  assert.equal(
    MOBILE_LEARNER_PROFILE_LABELS.ETHNIC_MINORITY,
    'Tăng cường Tiếng Việt (dân tộc thiểu số)',
  );

  const summary = formatMobileStreakAndGoalSummary({
    learnerProfile: 'ETHNIC_MINORITY',
    dailyGoalMinutes: 5,
    todayMinutes: 6,
    todayXp: 45,
    goalMet: true,
    streakDays: 4,
    streakFreezes: 1,
    freezeUsedRecently: true,
    dueReviewCount: 3,
  });
  assert.equal(summary.goalMet, true);
  assert.equal(summary.headlineVi.includes('Chuỗi 4 ngày đồng hành'), true);
  assert.equal(summary.freezeBadgeVi.includes('Đã bảo vệ chuỗi ngày'), true);
  assert.equal(JSON.stringify(summary).includes('%'), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(JSON.stringify(summary)), []);

  // 3. buildMobileDailyTurnPayload supports DAILY_LESSON, WORD_RAIN, SPEECH_GAME, NON_LA_JUMP
  for (const source of ['DAILY_LESSON', 'WORD_RAIN', 'SPEECH_GAME', 'NON_LA_JUMP'] as const) {
    const payload = buildMobileDailyTurnPayload({
      ...(source === 'DAILY_LESSON'
        ? { exerciseId: '11111111-1111-4111-8111-000000000001' }
        : { word: 'nón lá' }),
      verdict: 'CORRECT',
      source,
      idempotencyKey: `mob-k-${source}`,
    });
    assert.equal(payload.source, source);
    assert.ok(CompleteDailyTurnInput.safeParse(payload).success);
  }

  // 4. buildMobileWordRainRound rotates target lane across 0..2 with distinct foils
  for (let roundIdx = 0; roundIdx < 6; roundIdx += 1) {
    const round = buildMobileWordRainRound({
      learnerProfile: roundIdx >= 3 ? 'ETHNIC_MINORITY' : 'NORTH_STANDARD',
      roundIndex: roundIdx,
    });
    assert.equal(round.cards.length, 3);
    assert.equal(round.cards.filter(c => c.isTarget).length, 1);
    assert.equal(round.cards[roundIdx % 3]?.isTarget, true);
    assert.notEqual(
      round.targetWord.toLocaleLowerCase('vi-VN'),
      round.primaryFoilWord.toLocaleLowerCase('vi-VN'),
    );
  }

  // 5. Adult Profile Editor helpers + App.tsx wiring + VNLaw Substring Locks
  assert.equal(MOBILE_DAILY_GOAL_MINUTES_OPTIONS.length, 4);
  const nextPairs = toggleMobileFocusPhonemePair(['l/n', 's/x'], 'n/ng', 4);
  assert.deepEqual(nextPairs, ['l/n', 's/x', 'n/ng']);
  const profilePayload = buildMobileChildProfileUpdatePayload({
    learnerProfile: 'ETHNIC_MINORITY',
    dailyGoalMinutes: 10,
    focusPhonemePairs: nextPairs,
  });
  assert.equal(profilePayload.learnerProfile, 'ETHNIC_MINORITY');
  assert.equal(profilePayload.dailyGoalMinutes, 10);
  assert.deepEqual(profilePayload.focusPhonemePairs, ['l/n', 's/x', 'n/ng']);

  assert.equal(appSrc.includes('testID="tab-daily-path"'), true);
  assert.equal(appSrc.includes('Lộ trình hôm nay'), true);
  assert.equal(appSrc.includes('/profile'), true);
  assert.equal(appSrc.includes('MobileDailyPathPanel'), true);

  // CRITICAL VNLaw Substring Locks in apps/mobile/App.tsx
  for (const lockedSubstring of [
    'const [consentConfirmed, setConsentConfirmed] = useState(false)',
    'testID="guardian-consent-checkbox"',
    '!consentConfirmed',
    'testID="mobile-child-assent-card"',
    "'/assent', 'PUT'",
  ]) {
    assert.equal(
      appSrc.includes(lockedSubstring),
      true,
      `VNLaw substring lock missing in App.tsx: ${lockedSubstring}`,
    );
  }
  assert.equal(EMOJI_RX.test(appSrc), false);
});

test('V200-M3 (P1-M3): All 10 phoneme groups in MOBILE_PHONOLOGICAL_PAIR_CHIPS & DEFAULT_PAIR_CUES and /illustrations/v40-mega/ Tier-0 ranking in sortMobileExercisesFeaturedV39', () => {
  assert.equal(MOBILE_PHONOLOGICAL_PAIR_CHIPS.length, 11);
  assert.deepEqual(
    MOBILE_PHONOLOGICAL_PAIR_CHIPS.map(c => c.id),
    ['ALL', ...CANONICAL_PHONEME_GROUPS_10],
  );

  for (const grp of CANONICAL_PHONEME_GROUPS_10) {
    const cue = DEFAULT_PAIR_CUES[grp];
    assert.ok(cue, `Missing DEFAULT_PAIR_CUES entry for ${grp}`);
    assert.equal(cue.pairKey, grp);
    const cueText = `${cue.title} ${cue.tonguePlacement} ${cue.lipShape} ${cue.airflowGuide} ${cue.parentCoachTip}`;
    assert.equal(cueText.includes('%'), false);
    assert.equal(EMOJI_RX.test(cueText), false);
    assert.deepEqual(scanTextForForbiddenUiTerms(cueText), []);
  }

  const codaPool: ExerciseItem[] = [
    {
      id: '40000000-1111-4111-8111-000000000001',
      title: 'Câu khung đảo chung',
      targetText: 'bé đi chơi công viên',
      acceptedAnswers: ['bé đi chơi công viên'],
      contentUnit: 'SENTENCE',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/curated-vi/cong-vien.wav',
      promptImage: '/assets/4d/island-stage4-phrases-4d.png',
      curriculumStage: 'STAGE_4_PHRASE_CARRIER',
    },
    {
      id: '40000000-1111-4111-8111-000000000002',
      title: 'Cái bàn gỗ',
      targetText: 'cái bàn',
      acceptedAnswers: ['cái bàn'],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/curated-vi/cai-ban.wav',
      promptImage: '/illustrations/v40-mega/v40-cai-ban.svg',
      phonologicalPair: 'n/ng',
      minimalPairText: 'cái bàng',
    },
    {
      id: '40000000-1111-4111-8111-000000000003',
      title: 'Hạt thóc vàng',
      targetText: 'thóc',
      acceptedAnswers: ['thóc'],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/curated-vi/thoc.wav',
      promptImage: '/illustrations/v40-mega/v40-hat-thoc.svg',
      phonologicalPair: 't/c',
      minimalPairText: 'thót',
    },
    {
      id: '40000000-1111-4111-8111-000000000004',
      title: 'Cái hộp nhỏ',
      targetText: 'hộp',
      acceptedAnswers: ['hộp'],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/curated-vi/hop.wav',
      promptImage: '/illustrations/v40-mega/v40-cai-hop.svg',
      phonologicalPair: 'm/p',
      minimalPairText: 'hộm',
    },
  ];

  // /illustrations/v40-mega/ items must rank in Tier 0 ahead of generic island-stage placeholders,
  // while preserving original /illustrations/v40-mega/ promptImage paths!
  const sorted = sortMobileExercisesFeaturedV39(codaPool, 'featured');
  assert.equal(sorted.at(-1)?.id, codaPool[0]!.id);
  assert.equal(
    sorted.find(e => e.id === codaPool[1]!.id)?.promptImage,
    '/illustrations/v40-mega/v40-cai-ban.svg',
  );

  // Filtering across the 3 coda groups
  assert.equal(
    buildFilteredMobileDeck(codaPool, 'ALL', 'ALL', null, 'n/ng').some(
      e => e.targetText === 'cái bàn',
    ),
    true,
  );
  assert.equal(
    buildFilteredMobileDeck(codaPool, 'ALL', 'ALL', null, 't/c').some(e => e.targetText === 'thóc'),
    true,
  );
  assert.equal(
    buildFilteredMobileDeck(codaPool, 'ALL', 'ALL', null, 'm/p').some(e => e.targetText === 'hộp'),
    true,
  );

  // resolveMobileArticulatoryCue returns coda cue for LISTEN_REPEAT and null for PICTURE_NAMING
  const mpCue = resolveMobileArticulatoryCue(codaPool[3]!);
  assert.equal(mpCue?.pairKey, 'm/p');
  assert.equal(
    resolveMobileArticulatoryCue({ ...codaPool[3]!, interactionMode: 'PICTURE_NAMING' }),
    null,
  );
});

test('V200-M4 (R5 Red-Team Mobile Fixes): P1-3 WordRain real duration & 0-XP/no-false-CONFUSED foil taps, P2-1 SpeechGame web parity mapping & stable idempotency, P2-2 ${runId}_${turnIndex} & dynamic turn count banner, and P2-3 immediate ASR verdict persistence', () => {
  const mobileRoot = resolveMobileRootDir();
  const dailyPathPanelSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/MobileDailyPathPanel.tsx'),
    'utf8',
  );
  const gamesUiSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/speech-games-ui.tsx'),
    'utf8',
  );

  // 1. P1-3: Word Rain tap payload sends real elapsed seconds, 0 XP on foil taps, and NEVER posts CONFUSED without foilHeard
  const wrHit = buildMobileWordRainTapTurnPayload({
    runId: 'wr_abc123',
    roundIndex: 4,
    targetExerciseId: '11111111-1111-4111-8111-000000000001',
    targetWord: 'nón',
    phonemeGroup: 'l/n',
    isTarget: true,
    elapsedSeconds: 4.3,
  });
  assert.equal(wrHit.verdict, 'CORRECT');
  assert.equal(wrHit.xpEarned, 10);
  assert.equal(wrHit.durationSeconds, 4);
  assert.equal(wrHit.lessonCompleted, false);
  assert.equal(wrHit.idempotencyKey, 'wr_abc123_wr_4');

  const wrSilentFoilTap = buildMobileWordRainTapTurnPayload({
    runId: 'wr_abc123',
    roundIndex: 5,
    targetExerciseId: '11111111-1111-4111-8111-000000000001',
    targetWord: 'nón',
    phonemeGroup: 'l/n',
    isTarget: false,
    foilHeard: false,
    elapsedSeconds: 2.7,
  });
  assert.equal(
    wrSilentFoilTap.verdict,
    'UNCLEAR',
    'Mere wrong tap without foilHeard signal must NOT post CONFUSED',
  );
  assert.equal(wrSilentFoilTap.xpEarned, 0, 'Foil tap must give 0 XP');
  assert.equal(wrSilentFoilTap.durationSeconds, 3);
  assert.equal(wrSilentFoilTap.confusedGroup, undefined);

  const wrFoilHeard = buildMobileWordRainTapTurnPayload({
    runId: 'wr_abc123',
    roundIndex: 6,
    targetWord: 'nón',
    phonemeGroup: 'l/n',
    isTarget: false,
    foilHeard: true,
    elapsedSeconds: 6.1,
  });
  assert.equal(wrFoilHeard.verdict, 'CONFUSED');
  assert.equal(wrFoilHeard.confusedGroup, 'l/n');
  assert.equal(wrFoilHeard.xpEarned, 0);
  assert.equal(wrFoilHeard.durationSeconds, 6);

  // 2. P2-1: Mobile SPEECH_GAME shares exact web mapping & stable idempotency key
  assert.deepEqual(mapMobileGameOutcomeToDailyTurn('BULLSEYE', null), {
    verdict: 'CORRECT',
    xpEarned: 10,
  });
  assert.deepEqual(mapMobileGameOutcomeToDailyTurn('CLOSE_HIT', 'UNSURE'), {
    verdict: 'CORRECT',
    xpEarned: 10,
  });
  assert.deepEqual(mapMobileGameOutcomeToDailyTurn('EFFORT_RETRY', 'FOIL_HEARD'), {
    verdict: 'CONFUSED',
    xpEarned: 5,
  });
  assert.deepEqual(mapMobileGameOutcomeToDailyTurn('EFFORT_RETRY', 'UNSURE'), {
    verdict: 'UNCLEAR',
    xpEarned: 0,
  });
  assert.deepEqual(mapMobileGameOutcomeToDailyTurn('NO_SPEECH', null), {
    verdict: 'UNCLEAR',
    xpEarned: 0,
  });

  const sgTurn = buildMobileSpeechGameDailyTurnPayload({
    sessionKey: 'sess_99',
    targetIndex: 2,
    tryIndex: 1,
    exerciseId: '11111111-1111-4111-8111-000000000001',
    targetText: 'lúa',
    outcome: 'CLOSE_HIT',
    focusVerdict: null,
    durationSeconds: 5.4,
  });
  assert.equal(sgTurn.source, 'SPEECH_GAME');
  assert.equal(sgTurn.verdict, 'CORRECT');
  assert.equal(sgTurn.xpEarned, 10);
  assert.equal(sgTurn.durationSeconds, 5);
  assert.equal(sgTurn.lessonCompleted, false);
  assert.equal(sgTurn.idempotencyKey, 'sg_sess_99_t2_r1');
  assert.equal(gamesUiSrc.includes('buildMobileSpeechGameDailyTurnPayload'), true);

  // 3. P2-2: ${runId}_${turnIndex} idempotency key & zero hardcoded "8 lượt" in MobileDailyPathPanel.tsx
  assert.equal(buildMobileLessonTurnIdempotencyKey('run_xyz', 0), 'run_xyz_0');
  assert.equal(buildMobileLessonTurnIdempotencyKey('run_xyz', 7), 'run_xyz_7');
  assert.equal(formatMobileLessonTurnCountTabLabel(0), 'Bài học hôm nay');
  assert.equal(formatMobileLessonTurnCountTabLabel(6), 'Bài học 6 lượt');
  assert.equal(
    formatMobileLessonIntroBanner(5).includes('5 lượt'),
    true,
  );
  assert.equal(
    formatMobileLessonCompletionBanner(6).includes('6 lượt'),
    true,
  );
  assert.equal(
    dailyPathPanelSrc.includes('8 lượt'),
    false,
    'MobileDailyPathPanel.tsx must not hardcode "8 lượt"',
  );
  assert.equal(dailyPathPanelSrc.includes('buildMobileLessonTurnIdempotencyKey'), true);

  // 4. P2-3: MobileDailyPathPanel persists ASR mappedVerdict when available
  assert.equal(
    dailyPathPanelSrc.includes('persistLessonTurn(mappedVerdict, { advanceOnSuccess: false })'),
    true,
    'ASR voice turn must persist mappedVerdict directly',
  );
  assert.equal(
    dailyPathPanelSrc.includes('const effectiveVerdict = asrVerdict ?? verdict'),
    true,
    'Manual submit must never overwrite an existing ASR verdict',
  );
  assert.equal(dailyPathPanelSrc.includes('testID="mobile.dailyPath.nextAfterAsr"'), true);
});
