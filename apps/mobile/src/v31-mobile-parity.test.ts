import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  AttemptResponse,
  CURRICULUM_STAGES,
  Exercise,
  GameSessionCreateInput,
  GameSummaryResponse,
  createGameTurnMachine,
  reduceGameTurn,
  scanChildSurfaceTextForForbiddenTerms,
  scanGameUiText,
  scanTextForForbiddenUiTerms,
  type GameTargetItem,
} from '@speakup/contracts';
import type { z } from 'zod';
import {
  MOBILE_GAME_V31_TITLES,
  buildMobileGameSessionSavePayload,
  createMobileGameSessionKey,
  formatMobileAdultGameSummaryLines,
  formatMobileGameSyllableStatus,
  formatMobileVoiceAiOutcomeCheer,
} from './components/speech-games-logic';
import { hasMobileMessage } from './messages';
import {
  MOBILE_STAGE_CHIPS,
  MOBILE_SYLLABLE_STATUS_LABELS,
  buildFilteredMobileDeck,
  buildMobilePracticeAlignmentView,
  isMobileAdminOrStudioRole,
  resolveMobileArticulatoryCue,
  resolveMobileChildStageBadge,
  resolveMobileExerciseStageMeta,
} from './practice';

type ExerciseItem = z.infer<typeof Exercise>;
type AttemptResult = z.infer<typeof AttemptResponse>;

const STAGE_DECK_FIXTURES: ExerciseItem[] = [
  {
    id: '31111111-1111-4111-8111-111111111101',
    title: 'Khởi động âm L',
    targetText: 'la',
    acceptedAnswers: ['la'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: null,
    curriculumStage: 'STAGE_1_ARTICULATION',
    phonologicalPair: 'l/n',
  },
  {
    id: '31111111-1111-4111-8111-111111111102',
    title: 'Nón lá đối lập',
    targetText: 'nón lá',
    acceptedAnswers: ['nón lá'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/non-la.wav',
    promptImage: '/illustrations/items/non-la.png',
    minimalPairText: 'nón lá / lón ná',
    phonologicalPair: 'l/n',
  },
  {
    id: '31111111-1111-4111-8111-111111111103',
    title: 'Trường học thân yêu',
    targetText: 'trường học',
    acceptedAnswers: ['trường học'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    version: 1,
    maxAttempts: 3,
    modelAudio: null,
    promptImage: '/illustrations/items/truong-hoc.png',
    phonologicalPair: 'tr/ch',
  },
  {
    id: '31111111-1111-4111-8111-111111111104',
    title: 'Bé ngắm sao sáng',
    targetText: 'bé ngắm sao sáng',
    acceptedAnswers: ['bé ngắm sao sáng'],
    contentUnit: 'PHRASE',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/sao-sang.wav',
    promptImage: null,
    phonologicalPair: 's/x',
  },
  {
    id: '31111111-1111-4111-8111-111111111105',
    title: 'Lời chào lễ phép',
    targetText: 'con chào ông bà ạ',
    acceptedAnswers: ['con chào ông bà ạ', 'cháu chào ông bà ạ'],
    contentUnit: 'SENTENCE',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/chao-ong-ba.wav',
    promptImage: null,
    dialoguePrompt: 'Khi gặp ông bà buổi sáng, con sẽ nói thế nào nhỉ?',
    articulatoryCue: {
      title: 'Khẩu hình câu chào lễ phép',
      tonguePlacement: 'Đặt lưỡi mềm mại khi bật tiếng chào',
      lipShape: 'Môi mỉm cười tươi tắn, mở tròn nguyên âm',
      airflowGuide: 'Giữ luồng hơi ấm đều đến tiếng ạ cuối câu',
    },
  },
];

function makeCompletedAttempt(transcript: string | null, feedbackCode: 'TARGET_MATCHED' | 'NEEDS_REVIEW' = 'NEEDS_REVIEW'): AttemptResult {
  return {
    attemptId: '41111111-1111-4111-8111-111111111199',
    sessionId: '51111111-1111-4111-8111-111111111199',
    jobStatus: 'COMPLETED',
    errorCode: null,
    feedbackCode,
    evaluation: {
      ruleVersion: 'transcript-exact-v1',
      calibrated: false,
      transcript: transcript ?? '',
      normalizedTranscript: transcript ?? '',
      recognitionConfidence: 0.9,
      feedbackCode,
      eligible: true,
    },
    speech: {
      schemaVersion: 1,
      transcript,
      recognitionConfidence: 0.9,
      confidenceKind: 'avg_logprob',
      quality: {
        durationSeconds: 1.8,
        rms: 0.09,
        clippingRatio: 0,
        speechDetected: Boolean(transcript),
        code: 'OK',
      },
      provenance: {
        provider: 'faster-whisper',
        model: 'PhoWhisper-small',
        revision: 'v31',
        engine: 'faster-whisper/1.1.0',
        preprocessingVersion: 'vad-v2',
        language: 'vi',
        promptUsed: false,
      },
      latencyMs: 110,
      rawSignals: {},
    },
    createdAt: '2026-11-27T00:00:00.000Z',
    completedAt: '2026-11-27T00:00:02.000Z',
  };
}

test('MOB-01: VOICE_AI_LIVE & G3 Story Quest preserve aiExactCount/aiCloseCount/aiRetryCount/curriculumStage and render G3 + VOICE_AI_LIVE adult summary with 0% & 0 forbidden terms', () => {
  assert.equal(MOBILE_GAME_V31_TITLES.G1, 'Phi Đội Nón Lá 4D');
  assert.equal(MOBILE_GAME_V31_TITLES.G2, 'Vườn Pha Lê 6 Thanh Điệu');
  assert.equal(MOBILE_GAME_V31_TITLES.G3, 'Truyện Kể Tương Tác 4D');

  const g3Targets: GameTargetItem[] = Array.from({ length: 5 }, (_, idx) => ({
    exerciseId: `33333333-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
    targetText: `con chào ông bà ${idx + 1}`,
    contentUnit: 'SENTENCE',
    topic: 'chào hỏi và lễ phép',
    modelAudio: `/audio/curated-vi/story-${idx + 1}.wav`,
    promptImage: null,
    source: 'PLAN',
    curriculumStage: 'STAGE_5_DIALOGUE_STORY',
    dialoguePrompt: 'Con chào ông bà thế nào?',
    modelAudioDurationMs: 1800,
  }));

  let g3State = createGameTurnMachine({
    gameType: 'G3',
    mode: 'VOICE_AI_LIVE',
    targets: g3Targets,
    nowMs: 1000,
  });
  assert.equal(g3State.mode, 'VOICE_AI_LIVE');
  assert.equal(g3State.gameType, 'G3');

  // Target 0: BULLSEYE (+3 stars)
  g3State = reduceGameTurn(g3State, { type: 'PROMPT_AUDIO_ENDED', nowMs: 2800 });
  g3State = reduceGameTurn(g3State, {
    type: 'VOICE_AI_RESULT',
    outcome: 'BULLSEYE',
    transcript: 'con chào ông bà 1',
    articulatoryTip: 'Tuyệt vời! Nhịp hơi sáng rõ!',
    starsDelta: 3,
    nowMs: 4500,
  });
  assert.equal(g3State.aiExactCount, 1);
  assert.equal(g3State.starsEarned, 3);
  assert.equal(g3State.currentTargetIndex, 1);

  // Target 1: CLOSE_HIT then EFFORT_RETRY
  g3State = reduceGameTurn(g3State, { type: 'PROMPT_AUDIO_ENDED', nowMs: 6500 });
  g3State = reduceGameTurn(g3State, {
    type: 'VOICE_AI_RESULT',
    outcome: 'CLOSE_HIT',
    transcript: 'con chào ông',
    articulatoryTip: 'Đọc nối thêm hai tiếng cuối câu nhé!',
    starsDelta: 1,
    nowMs: 8200,
  });
  assert.equal(g3State.aiCloseCount, 1);
  assert.equal(g3State.tryIndex, 2);

  g3State = reduceGameTurn(g3State, {
    type: 'VOICE_AI_RESULT',
    outcome: 'EFFORT_RETRY',
    transcript: null,
    articulatoryTip: 'Mình nói vang hơn nhé!',
    starsDelta: 0,
    nowMs: 10000,
  });
  assert.equal(g3State.aiRetryCount, 1);

  const sessionKey = createMobileGameSessionKey();
  const payload = buildMobileGameSessionSavePayload(sessionKey, g3State, 'ALL');
  assert.equal(payload.gameType, 'G3');
  assert.equal(payload.mode, 'VOICE_AI_LIVE');
  assert.equal(payload.aiExactCount, 1);
  assert.equal(payload.aiCloseCount, 1);
  assert.equal(payload.aiRetryCount, 1);
  assert.equal(payload.curriculumStage, 'STAGE_5_DIALOGUE_STORY');
  assert.doesNotThrow(() => GameSessionCreateInput.parse(payload));

  const explicitStagePayload = buildMobileGameSessionSavePayload(
    sessionKey,
    g3State,
    'STAGE_4_PHRASE_CARRIER',
  );
  assert.equal(explicitStagePayload.curriculumStage, 'STAGE_4_PHRASE_CARRIER');

  for (const outcome of ['BULLSEYE', 'CLOSE_HIT', 'EFFORT_RETRY', 'NO_SPEECH'] as const) {
    for (const game of ['G1', 'G2', 'G3'] as const) {
      const cheer = formatMobileVoiceAiOutcomeCheer(outcome, game);
      assert.equal(cheer.includes('%'), false);
      assert.equal(scanGameUiText(cheer).safe, true);
      assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(cheer), []);
    }
  }

  for (const status of ['EXACT', 'TONE_SHIFT', 'INITIAL_SHIFT', 'RHYME_NEAR', 'MISSED'] as const) {
    const hint = formatMobileGameSyllableStatus(status);
    assert.equal(hint.includes('%'), false);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(hint), []);
  }

  const parsedSummary = GameSummaryResponse.parse({
    childId: '61111111-1111-4111-8111-111111111101',
    dataEpoch: 0,
    windowDays: 7,
    totalSessions: 6,
    completedSessions: 5,
    totalDurationSec: 420,
    totalTargetsSeen: 30,
    totalTargetsCompleted: 27,
    totalStarsEarned: 44,
    byGame: {
      G1: { sessions: 2, targetsCompleted: 10, starsEarned: 16 },
      G2: { sessions: 2, targetsCompleted: 9, starsEarned: 14 },
      G3: { sessions: 2, targetsCompleted: 8, starsEarned: 14 },
    },
    byMode: {
      VOICE_AI_LIVE: { sessions: 4, aiExactCount: 15, aiCloseCount: 6, aiRetryCount: 2 },
      ADULT_CONFIRM: { sessions: 1, adultExactCount: 4, adultCloseCount: 1, adultRetryCount: 0 },
      SOLO_EFFORT: { sessions: 1, soloVoiceTriggers: 5 },
    },
    disclaimer: 'Số liệu trò chơi khích lệ sư phạm tại nhà.',
  });

  const summaryLines = formatMobileAdultGameSummaryLines(parsedSummary);
  const allSummaryText = [...summaryLines.byGameLines, ...summaryLines.byModeLines].join(' | ');
  assert.equal(allSummaryText.includes('Truyện Kể Tương Tác 4D (G3): 2 phiên · 8 thử thách · 14 sao'), true);
  assert.equal(
    allSummaryText.includes('AI Giọng nói Thật (4 phiên): Trúng đích 15 · Gần trúng 6 · Thử lại 2'),
    true,
  );
  assert.equal(allSummaryText.includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(allSummaryText), []);

  const mobileRoot = path.resolve(process.cwd(), 'apps/mobile');
  const gamesUiSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/speech-games-ui.tsx'),
    'utf8',
  );
  assert.equal(gamesUiSrc.includes("useState<GameModeValue>('VOICE_AI_LIVE')"), true);
  assert.equal(gamesUiSrc.includes('mobile.game.card.G3'), true);
  assert.equal(gamesUiSrc.includes('mobile.game.stageFilterBar'), true);
  assert.equal(gamesUiSrc.includes('/game-voice-turn?exerciseId='), true);
  assert.equal(gamesUiSrc.includes('safeDeleteLocalMeteringFile(recordedUri)'), true);
  assert.equal(gamesUiSrc.includes("kind: 'START'"), false, 'Zero ParentGatePrompt blocking game start');
});

test('MOB-02: 5-stage curriculum deck filtering, child stage/focus badges, Admin/Studio overview parity, and zero demo sandbox quick-login', () => {
  assert.equal(MOBILE_STAGE_CHIPS.length, 6);
  assert.deepEqual(
    MOBILE_STAGE_CHIPS.map(c => c.id),
    ['ALL', ...CURRICULUM_STAGES],
  );

  assert.equal(
    buildFilteredMobileDeck(STAGE_DECK_FIXTURES, 'ALL', 'ALL', null, 'ALL', 'ALL').length,
    5,
  );
  assert.deepEqual(
    buildFilteredMobileDeck(STAGE_DECK_FIXTURES, 'ALL', 'ALL', null, 'ALL', 'STAGE_1_ARTICULATION').map(
      x => x.targetText,
    ),
    ['la'],
  );
  assert.deepEqual(
    buildFilteredMobileDeck(STAGE_DECK_FIXTURES, 'ALL', 'ALL', null, 'ALL', 'STAGE_2_SYLLABLE_TONE').map(
      x => x.targetText,
    ),
    ['nón lá'],
  );
  assert.deepEqual(
    buildFilteredMobileDeck(STAGE_DECK_FIXTURES, 'ALL', 'ALL', null, 'ALL', 'STAGE_3_WORD_POSITION').map(
      x => x.targetText,
    ),
    ['trường học'],
  );
  assert.deepEqual(
    buildFilteredMobileDeck(STAGE_DECK_FIXTURES, 'ALL', 'ALL', null, 'ALL', 'STAGE_4_PHRASE_CARRIER').map(
      x => x.targetText,
    ),
    ['bé ngắm sao sáng'],
  );
  assert.deepEqual(
    buildFilteredMobileDeck(STAGE_DECK_FIXTURES, 'ALL', 'ALL', null, 'ALL', 'STAGE_5_DIALOGUE_STORY').map(
      x => x.targetText,
    ),
    ['con chào ông bà ạ'],
  );

  assert.equal(
    resolveMobileChildStageBadge('STAGE_2_SYLLABLE_TONE'),
    'Bậc 2 · Đánh vần & 6 Thanh',
  );
  assert.equal(resolveMobileChildStageBadge(null), null);
  assert.equal(resolveMobileChildStageBadge('UNKNOWN_STAGE'), null);

  assert.equal(isMobileAdminOrStudioRole('ADMIN'), true);
  assert.equal(isMobileAdminOrStudioRole('CONTENT_EDITOR'), true);
  assert.equal(isMobileAdminOrStudioRole('PARENT'), false);
  assert.equal(isMobileAdminOrStudioRole('SPECIALIST'), false);

  assert.equal(hasMobileMessage('DEMO_MODE_DISABLED'), false);
  assert.equal(hasMobileMessage('DEMO_ACCOUNT_PROTECTED'), false);

  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'apps/mobile/App.tsx'), 'utf8');
  assert.equal(appSrc.includes("request('/auth/demo-login'"), false);
  assert.equal(appSrc.includes("request('/auth/demo-sandbox-login'"), false);
  assert.equal(appSrc.includes('mobile-demo-sandbox-card'), false);
  assert.equal(appSrc.includes("request('/admin/overview')"), true);
  assert.equal(appSrc.includes('mobile-admin-overview-card'), true);
  assert.equal(appSrc.includes('stage-chip-${chip.id}'), true);
  assert.equal(appSrc.includes('mobile-child-stage-badge'), true);
  assert.equal(appSrc.includes('mobile-child-focus-pairs'), true);
});

test('MOB-03: PracticePanel articulatory 3-step cues and per-syllable alignment chips cover EXACT, TONE_SHIFT, INITIAL_SHIFT, RHYME_NEAR, and MISSED safely', () => {
  // Stage metadata resolution
  assert.equal(
    resolveMobileExerciseStageMeta(STAGE_DECK_FIXTURES[1]!).shortLabel,
    'Bậc 2 · Đánh vần & 6 Thanh',
  );
  assert.equal(
    resolveMobileExerciseStageMeta(STAGE_DECK_FIXTURES[4]!).shortLabel,
    'Bậc 5 · Hội thoại & Truyện kể',
  );

  // Strict PICTURE_NAMING protection: articulatory cue returns null so answer is never leaked
  assert.equal(resolveMobileArticulatoryCue(STAGE_DECK_FIXTURES[2]!), null);

  // Default articulatory cue fallback by phonological pair
  const lnCue = resolveMobileArticulatoryCue(STAGE_DECK_FIXTURES[1]!);
  assert.ok(lnCue !== null);
  assert.equal(lnCue.pairKey, 'l/n');
  assert.ok(lnCue.tonguePlacement.length > 0);
  assert.ok(lnCue.lipShape.length > 0);
  assert.ok(lnCue.airflowGuide.length > 0);

  // Custom exercise articulatoryCue override
  const customCue = resolveMobileArticulatoryCue(STAGE_DECK_FIXTURES[4]!);
  assert.ok(customCue !== null);
  assert.equal(customCue.title, 'Khẩu hình câu chào lễ phép');
  assert.equal(customCue.tonguePlacement, 'Đặt lưỡi mềm mại khi bật tiếng chào');

  // Per-syllable alignment across all 5 statuses:
  // Target: "con chào ông bà ạ" (5 syllables)
  // Observed: "con trào ổng ba" ->
  //   0: "con" vs "con" -> EXACT
  //   1: "chào" vs "trào" -> INITIAL_SHIFT (ch vs tr, rhyme ao, tone huyền)
  //   2: "ông" vs "ổng" -> TONE_SHIFT (ngang vs hỏi)
  //   3: "bà" vs "ba" -> TONE_SHIFT, or let's test RHYME_NEAR ("bàn") and MISSED (missing 5th syllable "ạ")!
  const multiStatusView = buildMobilePracticeAlignmentView({
    exercise: STAGE_DECK_FIXTURES[4]!,
    attempt: makeCompletedAttempt('con trào ổng bàn'),
    childAgeBand: '7-8',
  });
  assert.ok(multiStatusView !== null);
  assert.equal(multiStatusView.chips.length, 5);
  assert.equal(multiStatusView.chips[0]?.status, 'EXACT');
  assert.equal(multiStatusView.chips[1]?.status, 'INITIAL_SHIFT');
  assert.equal(multiStatusView.chips[2]?.status, 'TONE_SHIFT');
  assert.equal(multiStatusView.chips[3]?.status, 'RHYME_NEAR');
  assert.equal(multiStatusView.chips[4]?.status, 'MISSED');

  for (const chip of multiStatusView.chips) {
    assert.equal(chip.statusLabel, MOBILE_SYLLABLE_STATUS_LABELS[chip.status]);
    assert.equal(chip.statusLabel.includes('%'), false);
    assert.deepEqual(scanTextForForbiddenUiTerms(chip.statusLabel), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(chip.statusLabel), []);
  }
  assert.equal(multiStatusView.articulatoryTip.includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(multiStatusView.articulatoryTip), []);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(multiStatusView.articulatoryTip), []);

  // Unfinished PICTURE_NAMING never leaks target syllables
  assert.equal(
    buildMobilePracticeAlignmentView({
      exercise: STAGE_DECK_FIXTURES[2]!,
      attempt: {
        ...makeCompletedAttempt(null),
        jobStatus: 'REJECTED',
      },
    }),
    null,
  );

  // Verify PracticePanel.tsx keeps mobile-syllable-alignment gated inside parentGradeOpen && mobile-ai-grade-card
  const panelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/mobile/src/PracticePanel.tsx'),
    'utf8',
  );
  assert.equal(panelSrc.includes('testID="practice-stage-badge"'), true);
  assert.equal(panelSrc.includes('testID="practice-dialogue-bubble"'), true);
  assert.equal(panelSrc.includes('testID="practice-minimal-pair-pill"'), true);
  assert.equal(panelSrc.includes('testID="practice-articulatory-card"'), true);
  assert.equal(panelSrc.includes('testID="practice-articulatory-toggle"'), true);
  const gradeCardIdx = panelSrc.indexOf('testID="mobile-ai-grade-card"');
  const sylAlignIdx = panelSrc.indexOf('testID="mobile-syllable-alignment"');
  const tipIdx = panelSrc.indexOf('testID="mobile-ai-articulatory-tip"');
  assert.ok(gradeCardIdx > 0 && sylAlignIdx > gradeCardIdx && tipIdx > sylAlignIdx);
  assert.equal(panelSrc.includes('safeDeleteLocalTempAudio'), true);
});
