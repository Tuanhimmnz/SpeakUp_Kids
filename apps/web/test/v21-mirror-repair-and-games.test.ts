import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DailyPathResponse,
  GamePairFocus,
  createGameTurnMachine,
  reduceGameTurn,
  scanChildSurfaceTextForForbiddenTerms,
  scanGameUiText,
  scanTextForForbiddenUiTerms,
  type GameTargetItem,
} from '@speakup/contracts';
import {
  createGameRunNonce,
  mapGameOutcomeToDailyVerdict,
  submitGameDailyTurn,
} from '../app/_ui/game-daily-turn-bridge';
import {
  parseActiveChildProfiles,
  pickPreferredChildProfile,
  resolvePrimaryGamePairFocus,
} from '../app/_ui/use-active-child-profile';
import {
  LOCAL_MIRROR_PRIVACY_NOTE,
  LOCAL_MIRROR_VIDEO_CONSTRAINTS,
  stopMediaStreamTracks,
} from '../app/_ui/use-local-mouth-mirror';
import {
  ADULT_DEEP_PAIR_FOCUS_OPTIONS,
  CHILD_COMPACT_PAIR_FOCUS_OPTIONS,
  GAME_PAIR_FOCUS_OPTIONS,
  SpeechGamesHub,
  resolveHubPromptPlaybackRate,
} from '../app/components/speech-games/hub';
import {
  LN_RUNNER_CURATED_PHRASES,
  NonLaRunnerArcade,
  RUNNER_FOCUS_GROUP_OPTIONS,
  canRunnerAccessMicrophone,
  deriveRunnerMinimalFoil,
  getRunnerCuratedDeck,
  resolveRunnerFocusGroup,
  resolveRunnerSamplePlaybackRate,
  resolveValidatedRunnerThumbnail,
  scoreRunnerSpeechChunk,
} from '../app/components/speech-games/nonla-runner-arcade';
import {
  SpeechGameStage,
  buildChildThreePartRetryHints,
  describeParentContrastLabelVi,
  describeParentPitchLabelVi,
} from '../app/components/speech-games/stage';
import { AdultGameSummaryPanel } from '../app/components/speech-games/summary';
import {
  WordRainCanvas,
  createSyntheticMono16kWavBlob,
} from '../app/components/word-rain';
import { ArticulationMirrorPanel } from '../app/hoc/articulation-mirror-panel';
import { DailyLessonPlayer } from '../app/hoc/daily-lesson-player';
import { HocDailyQuests } from '../app/hoc/hoc-daily-quests';
import {
  appendUniqueMissedTurn,
  buildFallbackDailyPath,
  buildSyntheticPronunciationScore,
} from '../app/hoc/hoc-preview-data';
import {
  ETHNIC_TWO_PART_TONE_SPLITS,
  resolveArticulationContrastGuide,
} from '../app/hoc/initial-mouth-guides';
import { LessonCelebrationCard } from '../app/hoc/lesson-celebration-card';
import { MistakeRepairMiniRound } from '../app/hoc/mistake-repair-round';
import { SyllableColorFeedback } from '../app/hoc/syllable-color-feedback';
import MuaChuPage from '../app/mua-chu/page';
import { NonLaJumpScreen } from '../app/non-la-jump/page';

(globalThis as Record<string, unknown>).React = React;

const APP_DIR = path.resolve(process.cwd(), 'apps', 'web', 'app');
const EMOJI_RX = /[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function assertCleanChildHtml(html: string, label: string): void {
  assert.equal(EMOJI_RX.test(html), false, `${label}: 0 Unicode emojis`);
  const plain = stripHtmlTags(html);
  assert.equal(plain.includes('%'), false, `${label}: 0 percent signs`);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(plain), [], `${label}: child guardrails`);
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), [], `${label}: UI guardrails`);
}

test('V21-01: Compact /hoc declutter, max-2 unique missedTurns tracking, First-Try Mastery badge, and Mistake-Repair mini-round (0,8x default, +5 XP, lessonCompleted=false)', () => {
  const northPath = DailyPathResponse.parse(buildFallbackDailyPath('NORTH_STANDARD'));

  // 1. Compact HocDailyQuests: sleek single-line mission chips with 0 verbose <p>, focus badge, /mua-chu & /non-la-jump
  const questsHtml = renderToStaticMarkup(
    React.createElement(HocDailyQuests, {
      dailyPath: northPath,
      onStartLesson: () => {},
    }),
  );
  assert.equal(/<p[\s>]/i.test(questsHtml), false, 'HocDailyQuests must contain 0 verbose <p> tags');
  assert.equal(questsHtml.includes('data-testid="hoc.daily-quests"'), true);
  assert.equal(questsHtml.includes('data-testid="hoc.quest.card.word-rain"'), true);
  assert.equal(questsHtml.includes('data-testid="hoc.quest.word-rain"'), true);
  assert.equal(questsHtml.includes('data-testid="hoc.quest.nonla-jump"'), true);
  assert.equal(questsHtml.includes('href="/non-la-jump"'), true);
  assert.equal(questsHtml.includes('data-testid="hoc.quest.focus-badge"'), true);
  assertCleanChildHtml(questsHtml, 'HocDailyQuests compact');

  // 2. appendUniqueMissedTurn deduplicates by exerciseId / targetText and caps at max 2 unique exercises
  const t0 = northPath.todayLesson.turns[0]!;
  const t1SameExercise = northPath.todayLesson.turns[1]!;
  const t2 = northPath.todayLesson.turns[2]!;
  const t4 = northPath.todayLesson.turns[4]!;
  let missed = appendUniqueMissedTurn([], t0, 2);
  assert.equal(missed.length, 1);
  missed = appendUniqueMissedTurn(missed, t1SameExercise, 2);
  assert.equal(missed.length, 1, 'Duplicate exercise must not be added twice');
  missed = appendUniqueMissedTurn(missed, t2, 2);
  assert.equal(missed.length, 2);
  missed = appendUniqueMissedTurn(missed, t4, 2);
  assert.equal(missed.length, 2, 'missedTurns must cap strictly at 2 unique exercises');

  // 3. LessonCelebrationCard: 0 missedTurns -> First-Try Mastery badge
  const masteryHtml = renderToStaticMarkup(
    React.createElement(LessonCelebrationCard, {
      dailyPath: northPath,
      totalTurns: 8,
      correctTurns: 8,
      earnedXp: 120,
      liveStreakDays: 4,
      missedTurns: [],
      onExitToMap: () => {},
    }),
  );
  assert.equal(masteryHtml.includes('data-testid="hoc.lesson.celebration"'), true);
  assert.equal(masteryHtml.includes('data-testid="hoc.celebration.first-try-mastery"'), true);
  assert.equal(
    masteryHtml.includes('Tròn vành rõ chữ ngay lượt đầu · Bé đọc vững cả bài!'),
    true,
  );
  assert.equal(masteryHtml.includes('data-testid="hoc.celebration.mistake-repair-card"'), false);
  assertCleanChildHtml(masteryHtml, 'LessonCelebrationCard First-Try Mastery');

  // 4. LessonCelebrationCard: missedTurns > 0 -> opt-in Mistake-Repair invite card
  const repairInviteHtml = renderToStaticMarkup(
    React.createElement(LessonCelebrationCard, {
      dailyPath: northPath,
      totalTurns: 8,
      correctTurns: 6,
      earnedXp: 110,
      liveStreakDays: 4,
      missedTurns: missed,
      onExitToMap: () => {},
    }),
  );
  assert.equal(repairInviteHtml.includes('data-testid="hoc.lesson.celebration"'), true);
  assert.equal(repairInviteHtml.includes('data-testid="hoc.celebration.mistake-repair-card"'), true);
  assert.equal(repairInviteHtml.includes('data-testid="hoc.celebration.start-repair-btn"'), true);
  assert.equal(repairInviteHtml.includes('Ôn nhanh từ chưa tròn (+5 sao thưởng)'), true);
  assertCleanChildHtml(repairInviteHtml, 'LessonCelebrationCard Repair Invite');

  // 4b. R5 P1-4 & P2-11: Skipped/unclear words never grant First-Try Mastery badge & Celebration shows actual +0 XP when nothing earned
  const zeroXpSkippedHtml = renderToStaticMarkup(
    React.createElement(LessonCelebrationCard, {
      dailyPath: northPath,
      totalTurns: 8,
      correctTurns: 0,
      earnedXp: 0,
      liveStreakDays: 1,
      missedTurns: [],
      onExitToMap: () => {},
    }),
  );
  assert.equal(
    zeroXpSkippedHtml.includes('+0 sao thưởng'),
    true,
    'Celebration must display actual +0 sao thưởng',
  );
  assert.equal(
    zeroXpSkippedHtml.includes('+15 sao thưởng'),
    false,
    'Celebration must not inflate +0 sao thưởng to +15 sao thưởng',
  );
  assert.equal(
    zeroXpSkippedHtml.includes('data-testid="hoc.celebration.first-try-mastery"'),
    false,
    'Skipped/unclear turns (correctTurns < totalTurns) must never grant First-Try Mastery badge',
  );

  // 5. MistakeRepairMiniRound renders hoc.repair.stage, 0,8x slow playback, a11y complete & skip buttons
  const repairStageHtml = renderToStaticMarkup(
    React.createElement(MistakeRepairMiniRound, {
      dailyPath: northPath,
      missedTurns: missed,
      onRepairEarnedXp: () => {},
      onRepairCompleted: () => {},
      onSkipRepair: () => {},
    }),
  );
  assert.equal(repairStageHtml.includes('data-testid="hoc.repair.stage"'), true);
  assert.equal(repairStageHtml.includes('data-testid="hoc.repair.play-slow-btn"'), true);
  assert.equal(repairStageHtml.includes('Nghe mẫu chậm 0,8×'), true);
  assert.equal(repairStageHtml.includes('data-testid="hoc.repair.a11y-complete-btn"'), true);
  assert.equal(repairStageHtml.includes('data-testid="hoc.repair.skip-btn"'), true);
  assertCleanChildHtml(repairStageHtml, 'MistakeRepairMiniRound');

  const repairSrc = fs.readFileSync(path.join(APP_DIR, 'hoc', 'mistake-repair-round.tsx'), 'utf8');
  const celebrationSrc = fs.readFileSync(
    path.join(APP_DIR, 'hoc', 'lesson-celebration-card.tsx'),
    'utf8',
  );
  assert.equal(repairSrc.includes("verdict === 'CORRECT' ? 5 : 0"), true);
  assert.equal(repairSrc.includes("let resolvedVerdict: PronunciationVerdictType = 'UNCLEAR'"), true);
  assert.equal(repairSrc.includes('if (busyRef.current) return;'), true);
  assert.equal(repairSrc.includes('lessonCompleted: false'), true);
  assert.equal(repairSrc.includes('playbackRate: 0.8'), true);
  assert.equal(repairSrc.includes('resolveApiBaseUrl'), true);
  assert.equal(celebrationSrc.includes('resolveApiBaseUrl'), true);
  assert.equal(celebrationSrc.includes('localhost:4000'), false);
});

test('V21-02: Local On-Device Camera Mouth Mirror (RAM-only, 0 canvas/upload/storage), Interactive Sagittal Contrast SVG, and 2-Part Ethnic Tone Split Guide', () => {
  // 1. Strict privacy & hardware cleanup audit on use-local-mouth-mirror.ts and articulation-mirror-panel.tsx
  const mirrorHookSrc = fs.readFileSync(
    path.join(APP_DIR, '_ui', 'use-local-mouth-mirror.ts'),
    'utf8',
  );
  const mirrorPanelSrc = fs.readFileSync(
    path.join(APP_DIR, 'hoc', 'articulation-mirror-panel.tsx'),
    'utf8',
  );
  const hocCss = fs.readFileSync(path.join(APP_DIR, 'hoc', 'hoc.css'), 'utf8');

  for (const [label, src] of [
    ['use-local-mouth-mirror.ts', mirrorHookSrc],
    ['articulation-mirror-panel.tsx', mirrorPanelSrc],
  ] as const) {
    assert.equal(/<canvas\b|createElement\(\s*['"]canvas['"]/i.test(src), false, `${label}: 0 canvas`);
    assert.equal(/\b(?:toBlob|toDataURL)\b/.test(src), false, `${label}: 0 frame extraction`);
    assert.equal(/\bfetch\s*\(|XMLHttpRequest|sendBeacon/.test(src), false, `${label}: 0 network upload`);
    assert.equal(
      /\b(?:localStorage|sessionStorage|indexedDB)\b|document\.cookie/.test(src),
      false,
      `${label}: 0 browser storage`,
    );
  }
  assert.equal(mirrorHookSrc.includes('cameraEpochRef'), true);
  assert.equal(mirrorHookSrc.includes('visibilitychange'), true);
  assert.equal(mirrorHookSrc.includes('pagehide'), true);
  assert.deepEqual(LOCAL_MIRROR_VIDEO_CONSTRAINTS, {
    video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
    audio: false,
  });
  assert.equal(
    LOCAL_MIRROR_PRIVACY_NOTE,
    'Gương khẩu hình tại máy — không lưu ảnh, không gửi hình đi đâu',
  );
  assert.match(hocCss, /\.hoc-mirror-video\s*\{[^}]*transform:\s*scaleX\(-1\)/);

  let stoppedTracks = 0;
  stopMediaStreamTracks({
    getTracks: () => [
      { stop: () => { stoppedTracks += 1; } },
      { stop: () => { stoppedTracks += 1; } },
    ],
  } as unknown as MediaStream);
  assert.equal(stoppedTracks, 2);

  // 2. R5 P1-6 & P2-8: Pedagogical hỏi down-then-up formula + split oral/nasal codas + palatal ch + lateral l
  assert.equal(
    ETHNIC_TWO_PART_TONE_SPLITS.hỏi.formulaVi,
    'Thanh hỏi: hạ giọng trầm xuống rồi vuốt nhẹ lên (Cả → Cà… a↑)',
  );
  assert.equal(ETHNIC_TWO_PART_TONE_SPLITS.hỏi.formulaVi.includes('Huyền + Nặng'), false);
  assert.equal(ETHNIC_TWO_PART_TONE_SPLITS.hỏi.exampleVi.includes('Cả → Cà… a↑'), true);
  assert.equal(
    ETHNIC_TWO_PART_TONE_SPLITS.ngã.formulaVi.includes(
      'Nặng + Sắc, nghỉ nhẹ ở giữa rồi vút cao (Sữa → Sựa-á)',
    ),
    true,
  );
  assert.equal(ETHNIC_TWO_PART_TONE_SPLITS.ngã.exampleVi.includes('Sữa → Sựa-á'), true);

  const lnGuide = resolveArticulationContrastGuide({ phonologicalPair: 'l/n', targetText: 'nón lá' });
  assert.equal(lnGuide.targetPosture.id, 'N_NASAL');
  assert.equal(lnGuide.contrastPosture.id, 'L_TIP');
  assert.equal(lnGuide.contrastPosture.title.includes('hai bên lưỡi'), true);
  assert.equal(lnGuide.contrastPosture.title.includes('hai bên má'), false);

  const sxGuide = resolveArticulationContrastGuide({ phonologicalPair: 's/x', targetText: 'ngôi sao' });
  assert.equal(sxGuide.targetPosture.id, 'S_RETRO');
  assert.equal(sxGuide.contrastPosture.id, 'X_DENTAL');

  const trchGuide = resolveArticulationContrastGuide({ phonologicalPair: 'tr/ch', targetText: 'tre xanh' });
  assert.equal(trchGuide.targetPosture.id, 'TR_CURL');
  assert.equal(trchGuide.contrastPosture.id, 'CH_FLAT');
  assert.equal(trchGuide.contrastPosture.title.includes('vòm miệng trên'), true);
  assert.equal(trchGuide.contrastPosture.title.includes('lợi trước'), false);

  const mGuide = resolveArticulationContrastGuide({ phonologicalPair: 'm/p', targetText: 'cơm' });
  assert.equal(mGuide.targetPosture.id, 'CODA_M_NASAL');
  assert.equal(mGuide.targetPosture.velumOpen, true, '-m coda is nasal (velum open)');

  const pGuide = resolveArticulationContrastGuide({ phonologicalPair: 'm/p', targetText: 'búp sen' });
  assert.equal(pGuide.targetPosture.id, 'CODA_P_ORAL');
  assert.equal(pGuide.targetPosture.velumOpen, false, '-p coda is oral (velum closed)');

  const ngGuide = resolveArticulationContrastGuide({ phonologicalPair: 'n/ng', targetText: 'làng' });
  assert.equal(ngGuide.targetPosture.id, 'CODA_NG_NASAL');
  assert.equal(ngGuide.targetPosture.velumOpen, true, '-ng coda is nasal (velum open)');

  const cGuide = resolveArticulationContrastGuide({ phonologicalPair: 't/c', targetText: 'bác' });
  assert.equal(cGuide.targetPosture.id, 'CODA_C_ORAL');
  assert.equal(cGuide.targetPosture.velumOpen, false, '-c coda is oral (velum closed)');

  const tGuide = resolveArticulationContrastGuide({ phonologicalPair: 't/c', targetText: 'bát' });
  assert.equal(tGuide.targetPosture.id, 'CODA_T_ORAL');
  assert.equal(tGuide.targetPosture.velumOpen, false, '-t coda is oral (velum closed)');

  const toneGuide = resolveArticulationContrastGuide({
    phonologicalPair: 'hỏi/ngã',
    targetText: 'sữa',
    includeEthnicToneSplits: true,
  });
  assert.equal(toneGuide.targetPosture.id, 'TONE_NGA');
  assert.equal(toneGuide.contrastPosture.id, 'TONE_HOI');
  assert.equal(toneGuide.toneSplits.length, 2);

  const panelHtml = renderToStaticMarkup(
    React.createElement(ArticulationMirrorPanel, {
      phonologicalPair: 'hỏi/ngã',
      targetText: 'hộp sữa',
      learnerProfile: 'ETHNIC_MINORITY',
    }),
  );
  assert.equal(panelHtml.includes('data-testid="hoc.mirror.panel"'), true);
  assert.equal(panelHtml.includes('data-testid="hoc.articulation.contrast-toggle"'), true);
  assert.equal(panelHtml.includes('data-testid="hoc.articulation.tone-split"'), true);
  assert.equal(panelHtml.includes('Cả → Cà… a↑'), true);
  assert.equal(panelHtml.includes('Sữa → Sựa-á'), true);
  assert.equal(panelHtml.includes('data-testid="hoc.mirror.toggle-btn"'), true);
  assert.equal(panelHtml.includes('data-testid="hoc.mirror.privacy-note"'), true);
  assert.equal(panelHtml.includes(LOCAL_MIRROR_PRIVACY_NOTE), true);
  assertCleanChildHtml(panelHtml, 'ArticulationMirrorPanel');

  // 3. Auto-shown in SyllableColorFeedback when overallVerdict !== 'CORRECT' for BOTH profiles, hidden on CORRECT
  for (const profile of ['NORTH_STANDARD', 'ETHNIC_MINORITY'] as const) {
    const confusedScore = buildSyntheticPronunciationScore('nón lá', 'CONFUSED', profile);
    const confusedHtml = renderToStaticMarkup(
      React.createElement(SyllableColorFeedback, {
        syllables: confusedScore.syllables,
        learnerProfile: profile,
        overallVerdict: confusedScore.overallVerdict,
        phonologicalPair: 'l/n',
      }),
    );
    assert.equal(
      confusedHtml.includes('data-testid="hoc.mirror.panel"'),
      true,
      `Expected auto-mounted hoc.mirror.panel on CONFUSED for ${profile}`,
    );
    assertCleanChildHtml(confusedHtml, `SyllableColorFeedback CONFUSED ${profile}`);

    const correctScore = buildSyntheticPronunciationScore('nón lá', 'CORRECT', profile);
    const correctHtml = renderToStaticMarkup(
      React.createElement(SyllableColorFeedback, {
        syllables: correctScore.syllables,
        learnerProfile: profile,
        overallVerdict: correctScore.overallVerdict,
        phonologicalPair: 'l/n',
      }),
    );
    assert.equal(
      correctHtml.includes('data-testid="hoc.mirror.panel"'),
      false,
      `Expected hoc.mirror.panel hidden on CORRECT for ${profile}`,
    );
  }

  // 4. Optional closed <details data-testid="hoc.speak.mirror-disclosure"> in SpeakingTurnStage
  const northPath = DailyPathResponse.parse(buildFallbackDailyPath('NORTH_STANDARD'));
  const speakOnlyPath = {
    ...northPath,
    todayLesson: {
      ...northPath.todayLesson,
      turns: [{ ...northPath.todayLesson.turns[1]!, turnIndex: 0, turnKind: 'LISTEN_REPEAT' as const }],
    },
  };
  const speakPlayerHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: speakOnlyPath,
      apiUrl: 'http://localhost:4000/v1',
      onExitToMap: () => {},
    }),
  );
  const mirrorDetailsTag = speakPlayerHtml.match(
    /<details[^>]*data-testid="hoc\.speak\.mirror-disclosure"[^>]*>/,
  )?.[0];
  assert.ok(mirrorDetailsTag, 'Expected hoc.speak.mirror-disclosure details in SpeakingTurnStage');
  assert.equal(/\bopen\b/.test(mirrorDetailsTag), false, 'Mirror disclosure must be closed by default');
  assertCleanChildHtml(speakPlayerHtml, 'SpeakingTurnStage with mirror disclosure');
});

test('V21-03: [P0-G4] /non-la-jump consent isolation, /pronunciation-quick + NON_LA_JUMP daily-turn bridge, 5 focus decks, 0,8x ethnic playback, and mobile touch buttons', async () => {
  const childConsented = {
    id: '11111111-1111-4111-8111-111111111111',
    nickname: 'Bé Minh',
    ageBand: '4-6' as const,
    consentActive: true,
    learnerProfile: 'NORTH_STANDARD' as const,
    focusPhonemePairs: ['s/x'],
    currentStage: null,
  };
  const childUnconsented = {
    id: '22222222-2222-4222-8222-222222222222',
    nickname: 'Bé Hoa',
    ageBand: '7-8' as const,
    consentActive: false,
    learnerProfile: 'ETHNIC_MINORITY' as const,
    focusPhonemePairs: ['n/ng'],
    currentStage: null,
  };

  // 1. NonLaJumpScreen renders child selector & consent-required banner when consentActive === false
  const unconsentedPageHtml = renderToStaticMarkup(
    React.createElement(NonLaJumpScreen, {
      initialChildren: [childUnconsented, childConsented],
      initialSelectedChildId: childUnconsented.id,
      initialToken: 'parent-jwt-token',
      autoFetch: false,
    }),
  );
  assert.equal(unconsentedPageHtml.includes('data-testid="non-la-jump.child-select"'), true);
  assert.equal(unconsentedPageHtml.includes('data-testid="non-la-jump.consent-banner"'), true);
  assert.equal(unconsentedPageHtml.includes('data-testid="nonla-runner.touch-jump"'), true);
  assert.equal(unconsentedPageHtml.includes('data-testid="nonla-runner.touch-duck"'), true);
  assert.equal(unconsentedPageHtml.includes('data-focus-group="FINAL_CODA"'), true);
  assertCleanChildHtml(unconsentedPageHtml, 'NonLaJumpScreen unconsented ethnic child');

  // 2. [P0-G4] & R5 P1-9 Security: authenticated without consent/childId OR guest without explicit adult tap NEVER opens mic and NEVER calls /voice-lab/transcribe
  assert.equal(
    canRunnerAccessMicrophone({ authToken: 'parent-jwt', childId: childUnconsented.id, consentActive: false }),
    false,
  );
  assert.equal(
    canRunnerAccessMicrophone({ authToken: 'parent-jwt', childId: '', consentActive: true }),
    false,
  );
  assert.equal(
    canRunnerAccessMicrophone({ authToken: 'parent-jwt', childId: childConsented.id, consentActive: true }),
    true,
  );
  assert.equal(
    canRunnerAccessMicrophone({ authToken: '', childId: '', consentActive: undefined }),
    false,
    'Guest mode must stay in touch mode until adult explicitly confirms microphone consent',
  );
  assert.equal(
    canRunnerAccessMicrophone({
      authToken: '',
      childId: '',
      consentActive: undefined,
      guestAdultMicConfirmed: true,
    }),
    true,
  );

  const wavBlob = createSyntheticMono16kWavBlob(240, 220);
  let networkCalls = 0;
  const blockedNoConsent = await scoreRunnerSpeechChunk({
    apiUrl: 'http://localhost:4000/v1',
    authToken: 'parent-jwt',
    childId: childUnconsented.id,
    consentActive: false,
    wavBlob,
    isFinal: true,
    requiredPhrase: 'Bản làng',
    foilPhrase: 'Bảng làng',
    fetchImpl: (async () => {
      networkCalls += 1;
      throw new Error('MUST_NOT_FETCH_WHEN_UNCONSENTED');
    }) as typeof fetch,
  });
  assert.equal(blockedNoConsent.blocked, true);
  assert.equal(networkCalls, 0, 'Unconsented authenticated session must make 0 network calls');

  const blockedGuestUntapped = await scoreRunnerSpeechChunk({
    apiUrl: 'http://localhost:4000/v1',
    authToken: '',
    childId: '',
    wavBlob,
    isFinal: true,
    requiredPhrase: 'Ngọn lửa',
    foilPhrase: 'Ngọn nửa',
    fetchImpl: (async () => {
      networkCalls += 1;
      throw new Error('MUST_NOT_SEND_ADULT_VOICE_CONSENT_WITHOUT_TAP');
    }) as typeof fetch,
  });
  assert.equal(blockedGuestUntapped.blocked, true);
  assert.equal(networkCalls, 0, 'Guest without explicit adult tap must make 0 network calls');

  const blockedNoChild = await scoreRunnerSpeechChunk({
    apiUrl: 'http://localhost:4000/v1',
    authToken: 'parent-jwt',
    childId: '',
    consentActive: true,
    wavBlob,
    isFinal: true,
    requiredPhrase: 'Nón lá',
    foilPhrase: 'Lón lá',
    fetchImpl: (async () => {
      networkCalls += 1;
      throw new Error('MUST_NOT_FETCH_WITHOUT_CHILD_ID');
    }) as typeof fetch,
  });
  assert.equal(blockedNoChild.blocked, true);
  assert.equal(networkCalls, 0, 'Authenticated session without childId must make 0 network calls');

  // 3. Consented child session scores final chunks via POST /children/:id/pronunciation-quick WITHOUT X-Adult-Voice-Consent
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  const consentedScore = await scoreRunnerSpeechChunk({
    apiUrl: 'http://localhost:4000/v1',
    authToken: 'parent-jwt',
    childId: childConsented.id,
    consentActive: true,
    wavBlob,
    isFinal: true,
    requiredPhrase: 'Ngôi sao',
    foilPhrase: 'Ngôi xao',
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(
        JSON.stringify({ verdict: 'CORRECT', matchedWord: 'Ngôi sao', rawTranscript: 'ngôi sao' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch,
  });
  assert.equal(
    capturedUrl.includes(`/children/${childConsented.id}/pronunciation-quick?candidates=`),
    true,
  );
  assert.equal(capturedUrl.includes('/voice-lab/transcribe'), false);
  assert.equal(capturedHeaders.Authorization, 'Bearer parent-jwt');
  assert.equal('X-Adult-Voice-Consent' in capturedHeaders, false);
  assert.equal(consentedScore.focusVerdict, 'TARGET_HEARD');

  // 4. R5 P0-1: Per-mount run nonces & Game Daily-Turn Bridge posts source: 'NON_LA_JUMP' & 'SPEECH_GAME'
  const nonceA = createGameRunNonce('run');
  const nonceB = createGameRunNonce('run');
  assert.notEqual(nonceA, nonceB, 'Per-mount run nonces must be unique across sessions');
  const runnerSrc = fs.readFileSync(
    path.join(APP_DIR, 'components', 'speech-games', 'nonla-runner-arcade.tsx'),
    'utf8',
  );
  assert.equal(
    runnerSrc.includes('idempotencyKey: `nlj_${runNonceRef.current}_${chal.id}`'),
    true,
    'NON_LA_JUMP idempotencyKey must include per-mount runNonceRef so later sessions earn XP',
  );

  let turnFetchCount = 0;
  let lastTurnBody: Record<string, unknown> | null = null;
  const blockedTurn = await submitGameDailyTurn({
    apiUrl: 'http://localhost:4000/v1',
    token: 'parent-jwt',
    childId: childUnconsented.id,
    consentActive: false,
    source: 'NON_LA_JUMP',
    verdict: 'CORRECT',
    targetText: 'Bản làng',
    fetchImpl: (async () => {
      turnFetchCount += 1;
      return new Response('{}', { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(blockedTurn, null);
  assert.equal(turnFetchCount, 0);

  const savedRunnerTurn = await submitGameDailyTurn({
    apiUrl: 'http://localhost:4000/v1',
    token: 'parent-jwt',
    childId: childConsented.id,
    consentActive: true,
    source: 'NON_LA_JUMP',
    verdict: 'CORRECT',
    targetText: 'Ngôi sao',
    phonemeGroup: 'S_X',
    xpEarned: 10,
    fetchImpl: (async (_u: RequestInfo | URL, init?: RequestInit) => {
      turnFetchCount += 1;
      lastTurnBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          todayXp: 40,
          todayMinutes: 3,
          goalMet: false,
          streakDays: 4,
          streakFreezes: 1,
          leitnerBox: 2,
          nextDueAt: '2026-12-16T08:00:00.000Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch,
  });
  assert.equal(turnFetchCount, 1);
  assert.equal(savedRunnerTurn?.todayXp, 40);
  assert.equal(lastTurnBody?.['source'], 'NON_LA_JUMP');
  assert.equal(lastTurnBody?.['lessonCompleted'], false);

  // 5. R5 P1-7: 5 Focus-Group TRUE single-sound minimal-pair wave decks, validated thumbnails, Hỏi / Ngã label, & 0,8x ethnic playback
  assert.ok(LN_RUNNER_CURATED_PHRASES.length >= 28);
  assert.equal(RUNNER_FOCUS_GROUP_OPTIONS.length, 5);
  const toneGroupMeta = RUNNER_FOCUS_GROUP_OPTIONS.find(o => o.id === 'TONE');
  assert.equal(toneGroupMeta?.label, 'Thanh Hỏi / Ngã');
  assert.equal(toneGroupMeta?.label.includes('6 Thanh điệu'), false);

  const bannedPhrases = ['Lòng lợn nóng nực', 'Nổi nóng', 'Nóng lòng luôn', 'Nồi nước lèo'];
  for (const groupId of ['L_N', 'S_X', 'TR_CH', 'FINAL_CODA', 'TONE'] as const) {
    const deck = getRunnerCuratedDeck(groupId);
    assert.ok(deck.length >= 7, `Expected >= 7 curated entries for ${groupId}`);
    for (const entry of deck) {
      for (const banned of bannedPhrases) {
        assert.equal(entry.text.includes(banned), false, `Banned phrase "${banned}" in ${groupId}`);
      }
      const foil = deriveRunnerMinimalFoil(entry.text, groupId, entry.contrastPhrase);
      assert.equal(foil.includes('Đối âm'), false, `Fallback "Đối âm" leaked for "${entry.text}"`);
      const targetWords = entry.text.trim().toLocaleLowerCase('vi-VN').split(/\s+/);
      const foilWords = foil.trim().toLocaleLowerCase('vi-VN').split(/\s+/);
      assert.equal(
        targetWords.length,
        foilWords.length,
        `Minimal pair word count mismatch: "${entry.text}" vs "${foil}"`,
      );
      const diffWordCount = targetWords.filter((w, idx) => w !== foilWords[idx]).length;
      assert.equal(
        diffWordCount,
        1,
        `Expected single-sound minimal pair (1 differing syllable), got ${diffWordCount} for "${entry.text}" -> "${foil}"`,
      );
    }
  }
  assert.equal(deriveRunnerMinimalFoil('Thử thách', 'L_N', null).includes('Đối âm'), false);

  // Validate thumbnail matching & mismatched generic placeholder rejection
  assert.equal(resolveValidatedRunnerThumbnail('Hộp sữa', '/illustrations/items/bong-hoa.svg').includes('bong-hoa'), false);
  assert.equal(resolveValidatedRunnerThumbnail('Cái bàn', '/illustrations/items/bong-hoa.svg'), '/illustrations/items/cai-ban.svg');
  assert.equal(resolveValidatedRunnerThumbnail('Nước lạnh', '/illustrations/items/bong-hoa.svg').includes('bong-hoa'), false);
  assert.equal(resolveValidatedRunnerThumbnail('Chim non', '/illustrations/items/mat-troi.svg'), '/illustrations/items/chim-non.svg');
  assert.equal(resolveValidatedRunnerThumbnail('Lông vũ', '/illustrations/items/bong-hoa.svg'), '');

  assert.equal(
    resolveRunnerFocusGroup({ learnerProfile: 'ETHNIC_MINORITY', focusPhonemePairs: [] }),
    'TONE',
  );
  assert.equal(
    resolveRunnerFocusGroup({ learnerProfile: 'NORTH_STANDARD', focusPhonemePairs: ['tr/ch'] }),
    'TR_CH',
  );
  assert.equal(resolveRunnerSamplePlaybackRate('ETHNIC_MINORITY'), 0.8);
  assert.equal(resolveRunnerSamplePlaybackRate('NORTH_STANDARD'), 1.0);
});

test('V21-04: G1-G5 SpeechGamesHub/Stage/Summary jargon cleanup, compact 6-chip child filter + deep groups, 0.8x ethnic playback fix, 3-part retry hint strip, and /mua-chu polish', () => {
  // 1. Active child profile parser & focus pair resolver
  const parsedProfiles = parseActiveChildProfiles([
    {
      id: '11111111-1111-4111-8111-111111111111',
      nickname: 'Bé Bản',
      ageBand: '4-6',
      consentActive: true,
      learnerProfile: 'ETHNIC_MINORITY',
      focusPhonemePairs: ['n/ng'],
    },
  ]);
  const activeProfile = pickPreferredChildProfile(parsedProfiles);
  assert.equal(activeProfile?.learnerProfile, 'ETHNIC_MINORITY');
  assert.equal(resolvePrimaryGamePairFocus(activeProfile), 'n/ng');
  assert.equal(
    resolvePrimaryGamePairFocus({ learnerProfile: 'ETHNIC_MINORITY', focusPhonemePairs: [] }),
    'tone',
  );
  assert.equal(mapGameOutcomeToDailyVerdict('BULLSEYE', 'TARGET_HEARD'), 'CORRECT');
  assert.equal(mapGameOutcomeToDailyVerdict('CLOSE_HIT', 'FOIL_HEARD'), 'CONFUSED');

  // 2. R5 P2-10/12: Compact 6-chip child filter (Tất cả, L / N, S / X, TR / CH, Âm cuối, Hỏi / Ngã), deep adult groups, & 0.8x ethnic playback
  assert.deepEqual(
    CHILD_COMPACT_PAIR_FOCUS_OPTIONS.map(o => o.value),
    ['ALL', 'l/n', 's/x', 'tr/ch', 'final_coda', 'hỏi/ngã'],
  );
  assert.ok(ADULT_DEEP_PAIR_FOCUS_OPTIONS.length >= 7);
  const optionValues = new Set(GAME_PAIR_FOCUS_OPTIONS.map(o => o.value));
  for (const pairVal of GamePairFocus.options) {
    assert.equal(optionValues.has(pairVal), true, `Missing GamePairFocus option "${pairVal}" in hub.tsx`);
  }
  assert.equal(
    GAME_PAIR_FOCUS_OPTIONS.some(o => o.label === '6 Thanh điệu'),
    false,
    'Tone pair label must say Hỏi / Ngã instead of 6 Thanh điệu',
  );
  assert.equal(
    resolveHubPromptPlaybackRate({
      learnerProfile: 'ETHNIC_MINORITY',
      mode: 'VOICE_AI_LIVE',
      currentTargetIndex: 3,
    }),
    0.8,
  );
  assert.ok(
    resolveHubPromptPlaybackRate({
      learnerProfile: 'NORTH_STANDARD',
      mode: 'VOICE_AI_LIVE',
      currentTargetIndex: 3,
    }) <= 1.0,
  );

  const hubHtml = renderToStaticMarkup(
    React.createElement(SpeechGamesHub, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'tok-v21',
      childId: '11111111-1111-4111-8111-111111111111',
      childNickname: 'Bé Mây',
      learnerProfile: 'ETHNIC_MINORITY',
      initialPairFocus: 'final_coda',
    }),
  );
  assert.equal(hubHtml.includes('data-testid="game-child-pair-chips"'), true);
  assert.equal(hubHtml.includes('data-testid="game-adult-deep-pairs"'), true);
  assert.equal(hubHtml.includes('MƯA CHỮ RƠI · ĐỌC ĐÚNG NỞ SAO'), true);
  assert.equal(/60fps/i.test(hubHtml), false, 'SpeechGamesHub must contain 0 60fps jargon');
  assert.equal(/onnx/i.test(hubHtml), false, 'SpeechGamesHub must contain 0 ONNX jargon');
  assertCleanChildHtml(hubHtml, 'SpeechGamesHub v21');

  // 3. AdultGameSummaryPanel source & markup free of (G1)/(G2)/(G3) enum codes
  const summarySrc = fs.readFileSync(
    path.join(APP_DIR, 'components', 'speech-games', 'summary.tsx'),
    'utf8',
  );
  assert.equal(/\(G[123]\)/.test(summarySrc), false, 'summary.tsx must contain 0 (G1)/(G2)/(G3) enum codes');
  const summaryHtml = renderToStaticMarkup(
    React.createElement(AdultGameSummaryPanel, {
      apiUrl: 'http://localhost:4000/v1',
      token: '',
      childId: '',
    }),
  );
  assert.equal(/\(G[123]\)/.test(summaryHtml), false);

  // 4. SpeechGameStage: plain Vietnamese pitch & contrast labels (0 Hz, 0 raw decimals) + 3-part retry hint strip
  assert.equal(/\bHz\b/i.test(describeParentPitchLabelVi(340)), false);
  assert.equal(/\d/.test(describeParentContrastLabelVi(-0.42)), false);

  const gameTargets: GameTargetItem[] = Array.from({ length: 5 }, (_, idx) => ({
    exerciseId: `40000000-0000-4000-8000-00000000021${idx}`,
    targetText: 'nón lá',
    contentUnit: 'PHRASE',
    topic: 'thiên nhiên',
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: '/illustrations/items/chiec-la.svg',
    source: 'PLAN',
  }));
  const stageMachine = reduceGameTurn(
    createGameTurnMachine({
      gameType: 'G1',
      mode: 'VOICE_AI_LIVE',
      targets: gameTargets,
      nowMs: 0,
    }),
    { type: 'PROMPT_AUDIO_ENDED', nowMs: 1000 },
  );
  const retryVoiceResp = {
    outcome: 'EFFORT_RETRY' as const,
    rawTranscript: 'lón lá',
    sanitizedTranscript: 'lón lá',
    matchedSyllableCount: 1,
    closeSyllableCount: 1,
    totalSyllableCount: 2,
    starsDelta: 0,
    pointsOutOf10: 6,
    detectedConfusionPair: 'l/n',
    focusVerdict: 'FOIL_HEARD' as const,
    evidence: 'ASR_CONTRAST' as const,
    errorDirection: 'N_TO_L' as const,
    childPrompt: 'Mình nghe chậm rồi thử lại nhé!',
    foilText: 'lón lá',
    contrastMargin: -0.64,
    targetLogProb: -1.1,
    foilLogProb: -0.46,
    requiresAdultConfirm: false,
    articulatoryTip: 'Ngân êm qua mũi nnn ở tiếng đầu.',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    syllables: [
      { index: 0, targetSyllable: 'nón', observedSyllable: 'lón', status: 'INITIAL_SHIFT' as const },
      { index: 1, targetSyllable: 'lá', observedSyllable: 'lá', status: 'EXACT' as const },
    ],
    latencyMs: 210,
    modelName: 'phowhisper-base-vi-short-v2',
  };
  const hints = buildChildThreePartRetryHints(retryVoiceResp);
  assert.equal(hints.initialOk, false);
  assert.equal(hints.rimeOk, true);
  assert.equal(hints.toneOk, true);

  const stageHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G1',
      machineState: stageMachine,
      reducedMotion: true,
      childAgeBand: '7-8',
      sessionSaved: false,
      undoRemainingMs: 0,
      detectorEvent: 'IDLE',
      currentDbLevel: -26,
      voiceTelemetry: {
        rms: 0.05,
        dbLevel: -26,
        normalizedEnergy: 0.6,
        pitchHz: 332,
        jawOpenness: 0.5,
        lipSpread: 0.4,
        phase: 'CAPTURING_VOICE',
        isSpeaking: true,
        speechDurationMs: 360,
      },
      lastVoiceResult: {
        targetExerciseId: gameTargets[0]!.exerciseId,
        targetText: gameTargets[0]!.targetText,
        response: retryVoiceResp,
      },
      onTogglePause: () => {},
      onEarlyExit: () => {},
      onPlayAgain: () => {},
      onBackToHub: () => {},
      onAdultDecision: () => {},
      onUndo: () => {},
      onReplayPrompt: () => {},
    }),
  );
  assert.equal(stageHtml.includes('data-testid="sg-three-part-hint-strip"'), true);
  assert.equal(stageHtml.includes('Âm đầu:'), true);
  assert.equal(stageHtml.includes('Vần:'), true);
  assert.equal(stageHtml.includes('Thanh:'), true);
  assert.equal(/\b332\s*Hz\b/i.test(stageHtml), false, 'Stage must not expose raw Hz');
  assert.equal(stageHtml.includes('-0.64'), false, 'Stage must not expose raw contrastMargin decimal');
  assertCleanChildHtml(stageHtml, 'SpeechGameStage retry v21');
  assert.equal(scanGameUiText(stripHtmlTags(stageHtml)).safe, true);

  // 5. /mua-chu polish: AppHeader surface="mua-chu" active state & concise 1-sentence guest banner
  const muaChuPageSrc = fs.readFileSync(path.join(APP_DIR, 'mua-chu', 'page.tsx'), 'utf8');
  assert.equal(muaChuPageSrc.includes('surface="mua-chu"'), true);
  const muaChuHtml = renderToStaticMarkup(React.createElement(MuaChuPage));
  assertCleanChildHtml(muaChuHtml, 'MuaChuPage v21');

  const wrGuestHtml = renderToStaticMarkup(React.createElement(WordRainCanvas, { ageBand: '4-6' }));
  assert.equal(wrGuestHtml.includes('data-testid="word-rain.guest-login-banner"'), true);
  assert.equal(
    wrGuestHtml.includes(
      'Chế độ xem thử: Chạm thẻ để nghe mẫu Bắc Bộ hoặc đăng nhập để chấm giọng qua micro.',
    ),
    true,
  );
  assertCleanChildHtml(wrGuestHtml, 'WordRainCanvas concise guest banner');

  // 6. NonLaRunnerArcade renders all 5 focus-group pills & explicit guest adult mic confirmation gate cleanly
  const runnerHtml = renderToStaticMarkup(
    React.createElement(NonLaRunnerArcade, {
      apiUrl: 'http://localhost:4000/v1',
      learnerProfile: 'ETHNIC_MINORITY',
    }),
  );
  for (const gid of ['L_N', 'S_X', 'TR_CH', 'FINAL_CODA', 'TONE']) {
    assert.equal(runnerHtml.includes(`data-testid="nonla-runner.focus-${gid}"`), true);
  }
  assert.equal(runnerHtml.includes('data-testid="nonla-runner.guest-mic-consent"'), true);
  assert.equal(
    runnerHtml.includes('Tôi là người lớn và đồng ý cho bé dùng micro'),
    true,
  );
  assertCleanChildHtml(runnerHtml, 'NonLaRunnerArcade 5 focus groups');
});
