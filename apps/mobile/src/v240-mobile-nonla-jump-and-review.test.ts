import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CompleteDailyTurnInput,
  PronunciationScoreResponse,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  type CompleteDailyTurnResponseType,
  type DailyPathTurnType,
} from '@speakup/contracts';
import {
  MobilePendingDailyTurnQueue,
  buildMobileNonLaJumpQuickEndpoint,
  buildMobileNonLaJumpRound,
  buildMobileNonLaJumpTurnPayload,
  resolveMobileNonLaJumpQuickVoiceOutcome,
  scoreMobileNonLaJumpVoiceRecording,
  type MobileDailyTurnApi,
} from './daily-path-mobile';
import {
  applyMobileUnclearPlayerPlaybackRate,
  buildMobileAttemptAudioStreamSource,
  buildMobileUnclearReviewPutPayload,
  extractMobileGuardianUnclearAttempts,
  resolveMobileUnclearDefaultPlaybackRate,
  toggleMobileUnclearPlaybackRate,
  type MobileUnclearAttemptHistoryEntry,
} from './practice';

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

function makeSampleDailyTurn(
  idSuffix: string,
  targetText: string,
  minimalPairText: string | null = null,
  pair = 'l/n',
): DailyPathTurnType {
  return {
    turnIndex: 0,
    turnKind: 'LISTEN_REPEAT',
    sourceBucket: 'NEW',
    exercise: {
      id: `22222222-2222-4222-8222-0000000000${idSuffix}`,
      title: `Bài ${targetText}`,
      targetText,
      minimalPairText,
      minimalPairImage: null,
      minimalPairAudio: null,
      modelAudio: '/audio/curriculum-v30/v30-s2-l-n-non-la.wav',
      promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
      phonologicalPair: pair,
      tones: ['sắc'],
      articulatoryHint: 'Đặt đầu lưỡi chạm lợi trên và mở hơi rõ từng tiếng.',
      slowPlaybackDefault: false,
    },
  };
}

test('V240-M1: buildMobileNonLaJumpRound rotates 4 village obstacles, aligns JUMP/DUCK phrases, and verifies all fallback .wav assets exist under apps/web/public', () => {
  const publicDir = path.join(resolveRepoRootDir(), 'apps/web/public');
  const expectedObstacles = [
    { variant: 'coc_tre', action: 'JUMP' },
    { variant: 'day_den_long', action: 'DUCK' },
    { variant: 'ganh_hang_rong', action: 'JUMP' },
    { variant: 'cong_lang', action: 'DUCK' },
  ] as const;

  for (let idx = 0; idx < 6; idx += 1) {
    const round = buildMobileNonLaJumpRound({
      learnerProfile: 'NORTH_STANDARD',
      roundIndex: idx,
    });
    const spec = expectedObstacles[idx % expectedObstacles.length]!;
    assert.equal(round.roundIndex, idx);
    assert.equal(round.obstacleVariant, spec.variant);
    assert.equal(round.requiredAction, spec.action);
    assert.notEqual(round.requiredPhrase, round.foilPhrase);

    if (round.requiredAction === 'JUMP') {
      assert.equal(round.jumpPhrase, round.requiredPhrase);
      assert.equal(round.duckPhrase, round.foilPhrase);
    } else {
      assert.equal(round.duckPhrase, round.requiredPhrase);
      assert.equal(round.jumpPhrase, round.foilPhrase);
    }

    assert.ok(round.modelAudio, `Round ${idx} should expose a verified modelAudio path`);
    const diskAudioPath = path.join(publicDir, round.modelAudio!.replace(/^\/+/, ''));
    assert.equal(
      fs.existsSync(diskAudioPath),
      true,
      `Missing public .wav for Non La Jump seed ${idx}: ${round.modelAudio}`,
    );
    const stat = fs.statSync(diskAudioPath);
    assert.ok(stat.size > 1024, `Audio file too small: ${round.modelAudio}`);

    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(round.obstacleLabelVi), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(round.actionVerbVi), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(round.articulatoryHint), []);
  }

  const ethnicRound0 = buildMobileNonLaJumpRound({
    learnerProfile: 'ETHNIC_MINORITY',
    roundIndex: 0,
  });
  assert.equal(ethnicRound0.slowPlaybackDefault, true);
});

test('V240-M2: buildMobileNonLaJumpRound derives rounds from dailyPath.todayLesson.turns and honors ETHNIC_MINORITY slow default', () => {
  const turns: DailyPathTurnType[] = [
    makeSampleDailyTurn('01', 'quả na', 'quả la', 'l/n'),
    makeSampleDailyTurn('02', 'cây tre', null, 'tr/ch'),
  ];

  const round0 = buildMobileNonLaJumpRound({
    turns,
    learnerProfile: 'ETHNIC_MINORITY',
    roundIndex: 0,
  });
  assert.equal(round0.targetExerciseId, '22222222-2222-4222-8222-000000000001');
  assert.equal(round0.requiredPhrase, 'quả na');
  assert.equal(round0.foilPhrase, 'quả la');
  assert.equal(round0.requiredAction, 'JUMP');
  assert.equal(round0.jumpPhrase, 'quả na');
  assert.equal(round0.duckPhrase, 'quả la');
  assert.equal(round0.slowPlaybackDefault, true);

  const round1 = buildMobileNonLaJumpRound({
    turns,
    learnerProfile: 'NORTH_STANDARD',
    roundIndex: 1,
  });
  assert.equal(round1.targetExerciseId, '22222222-2222-4222-8222-000000000002');
  assert.equal(round1.requiredPhrase, 'cây tre');
  assert.equal(round1.foilPhrase, 'quả na');
  assert.equal(round1.requiredAction, 'DUCK');
  assert.equal(round1.duckPhrase, 'cây tre');
  assert.equal(round1.jumpPhrase, 'quả na');
});

test('V240-M3: buildMobileNonLaJumpTurnPayload validates against CompleteDailyTurnInput with source=NON_LA_JUMP and distinguishes CORRECT vs UNCLEAR vs CONFUSED', () => {
  const clearPayload = CompleteDailyTurnInput.parse(
    buildMobileNonLaJumpTurnPayload({
      runId: 'nlj_session_01',
      roundIndex: 3,
      targetExerciseId: '22222222-2222-4222-8222-000000000001',
      requiredPhrase: 'nón lá',
      phonemeGroup: 'l/n',
      clearedObstacle: true,
      elapsedSeconds: 4.2,
    }),
  );
  assert.equal(clearPayload.source, 'NON_LA_JUMP');
  assert.equal(clearPayload.verdict, 'CORRECT');
  assert.equal(clearPayload.xpEarned, 10);
  assert.equal(clearPayload.lessonCompleted, false);
  assert.equal(clearPayload.idempotencyKey, 'nlj_session_01_nlj_3');
  assert.equal(clearPayload.confusedGroup, undefined);

  const silentWrongTap = CompleteDailyTurnInput.parse(
    buildMobileNonLaJumpTurnPayload({
      runId: 'nlj_session_01',
      roundIndex: 4,
      requiredPhrase: 'nón lá',
      phonemeGroup: 'l/n',
      clearedObstacle: false,
      foilHeard: false,
      elapsedSeconds: 2,
    }),
  );
  assert.equal(silentWrongTap.source, 'NON_LA_JUMP');
  assert.equal(silentWrongTap.verdict, 'UNCLEAR');
  assert.equal(silentWrongTap.xpEarned, 0);
  assert.equal(silentWrongTap.confusedGroup, undefined);

  const voiceConfused = CompleteDailyTurnInput.parse(
    buildMobileNonLaJumpTurnPayload({
      runId: 'nlj_session_01',
      roundIndex: 5,
      requiredPhrase: 'nón lá',
      phonemeGroup: 'l/n',
      clearedObstacle: false,
      foilHeard: true,
      elapsedSeconds: 3,
    }),
  );
  assert.equal(voiceConfused.source, 'NON_LA_JUMP');
  assert.equal(voiceConfused.verdict, 'CONFUSED');
  assert.equal(voiceConfused.xpEarned, 0);
  assert.equal(voiceConfused.confusedGroup, 'l/n');
});

test('V240-M4: MobilePendingDailyTurnQueue queues source=NON_LA_JUMP turns offline and flushes with stable idempotencyKey and dataEpoch isolation', async () => {
  let nowMs = 50_000;
  const queue = new MobilePendingDailyTurnQueue();
  const sentBodies: unknown[] = [];
  let offline = true;

  const mockResponse: CompleteDailyTurnResponseType = {
    goalMet: false,
    todayMinutes: 2,
    todayXp: 50,
    streakDays: 4,
    streakFreezes: 1,
    leitnerBox: 2,
    nextDueAt: '2026-12-16T00:00:00.000Z',
  };

  const api: MobileDailyTurnApi = {
    async request(_path, _method, body) {
      if (offline) {
        throw new Error('NETWORK_UNAVAILABLE');
      }
      sentBodies.push(body);
      return mockResponse;
    },
  };

  const payload = buildMobileNonLaJumpTurnPayload({
    runId: 'nlj_offline_1',
    roundIndex: 0,
    requiredPhrase: 'nón lá',
    phonemeGroup: 'l/n',
    clearedObstacle: true,
    elapsedSeconds: 3,
  });

  const queued = await queue.submitOrEnqueue({
    api,
    childId: 'child-nlj-1',
    dataEpoch: 2,
    payload,
    nowMs,
  });
  assert.equal(queued.status, 'QUEUED');
  assert.equal(queue.getPendingCount('child-nlj-1', 2), 1);

  offline = false;
  nowMs += 3000;
  const flushResult = await queue.flush({
    api,
    childId: 'child-nlj-1',
    dataEpoch: 2,
    force: true,
    nowMs,
  });
  assert.equal(flushResult.syncedCount, 1);
  assert.equal(flushResult.remainingCount, 0);
  assert.equal(queue.getPendingCount('child-nlj-1', 2), 0);
  assert.equal(sentBodies.length, 1);
  const body = sentBodies[0] as Record<string, unknown>;
  assert.equal(body.source, 'NON_LA_JUMP');
  assert.equal(body.idempotencyKey, 'nlj_offline_1_nlj_0');
});

test('V240-M5: buildMobileNonLaJumpQuickEndpoint encodes requiredPhrase and foilPhrase candidates for POST /children/:id/pronunciation-quick', () => {
  const round = buildMobileNonLaJumpRound({
    learnerProfile: 'NORTH_STANDARD',
    roundIndex: 0,
  });
  const endpoint = buildMobileNonLaJumpQuickEndpoint('child-uuid-42', round);
  assert.ok(endpoint.startsWith('/children/child-uuid-42/pronunciation-quick?candidates='));
  const query = new URLSearchParams(endpoint.split('?')[1] ?? '');
  const candidates = JSON.parse(query.get('candidates') ?? '[]') as string[];
  assert.deepEqual(candidates, [round.requiredPhrase, round.foilPhrase]);
  assert.equal(query.get('targetText'), round.requiredPhrase);
});

test('V240-M6: resolveMobileNonLaJumpQuickVoiceOutcome classifies CORRECT, CONFUSED (sanitizing forbidden hints), UNCLEAR, and old/new orthography equivalence', () => {
  const round = {
    requiredPhrase: 'hòa bình',
    foilPhrase: 'hoa bình',
    actionVerbVi: 'Nhảy vượt cọc tre',
    obstacleLabelVi: 'Cọc tre bờ ruộng',
    articulatoryHint: 'Hạ giọng trầm nhẹ cho dấu huyền ở tiếng hòa.',
  };

  const correct = resolveMobileNonLaJumpQuickVoiceOutcome(
    PronunciationScoreResponse.parse({
      syllables: [],
      overallVerdict: 'CORRECT',
      coachingHint: 'Giọng đọc sáng rõ!',
      latencyMs: 75,
      modelId: 'wav2vec2-vi-north-pron-v2',
      matchedTarget: 'hoà bình',
      calibrated: true,
    }),
    round,
  );
  assert.equal(correct.verdict, 'CORRECT');
  assert.equal(correct.clearedObstacle, true);
  assert.equal(correct.foilHeard, false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(correct.bannerVi), []);

  const confusedWithForbiddenRawHint = resolveMobileNonLaJumpQuickVoiceOutcome(
    {
      overallVerdict: 'CONFUSED',
      matchedTarget: 'hoa bình',
      coachingHint: 'Bé đọc sai giọng chuẩn rồi!',
    },
    round,
  );
  assert.equal(confusedWithForbiddenRawHint.verdict, 'CONFUSED');
  assert.equal(confusedWithForbiddenRawHint.clearedObstacle, false);
  assert.equal(confusedWithForbiddenRawHint.foilHeard, true);
  assert.deepEqual(
    scanChildSurfaceTextForForbiddenTerms(confusedWithForbiddenRawHint.bannerVi),
    [],
  );

  const unclear = resolveMobileNonLaJumpQuickVoiceOutcome(
    {
      overallVerdict: 'UNCLEAR',
      matchedTarget: null,
      coachingHint: null,
    },
    round,
  );
  assert.equal(unclear.verdict, 'UNCLEAR');
  assert.equal(unclear.clearedObstacle, false);
  assert.equal(unclear.foilHeard, false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(unclear.bannerVi), []);
});

test('V240-M7: scoreMobileNonLaJumpVoiceRecording posts recordingUri and ALWAYS removes temp recording in finally on both 200 OK and 503 error (R-11 Zero-PII)', async () => {
  const round = buildMobileNonLaJumpRound({ roundIndex: 0 });
  const removedUris: string[] = [];

  const okApi: MobileDailyTurnApi = {
    async request(endpoint, method, body) {
      assert.equal(method, 'POST');
      assert.ok(endpoint.includes('/pronunciation-quick?candidates='));
      assert.deepEqual(body, { recordingUri: 'file:///cache/nonla-ok.m4a' });
      return {
        overallVerdict: 'CORRECT',
        matchedTarget: round.requiredPhrase,
        coachingHint: null,
      };
    },
  };

  const okResult = await scoreMobileNonLaJumpVoiceRecording({
    api: okApi,
    childId: 'child-r11',
    recordedUri: 'file:///cache/nonla-ok.m4a',
    round,
    removeRecordingFn: uri => removedUris.push(uri),
  });
  assert.equal(okResult.verdict, 'CORRECT');
  assert.equal(okResult.clearedObstacle, true);
  assert.deepEqual(removedUris, ['file:///cache/nonla-ok.m4a']);

  const failingApi: MobileDailyTurnApi = {
    async request() {
      throw new Error('SPEECH_UNAVAILABLE');
    },
  };

  await assert.rejects(
    () =>
      scoreMobileNonLaJumpVoiceRecording({
        api: failingApi,
        childId: 'child-r11',
        recordedUri: 'file:///cache/nonla-503.m4a',
        round,
        removeRecordingFn: uri => removedUris.push(uri),
      }),
    /SPEECH_UNAVAILABLE/,
  );
  assert.deepEqual(removedUris, [
    'file:///cache/nonla-ok.m4a',
    'file:///cache/nonla-503.m4a',
  ]);
});

test('V240-M8: extractMobileGuardianUnclearAttempts filters COMPLETED NEEDS_REVIEW items and excludes resolved or non-review items', () => {
  const history: MobileUnclearAttemptHistoryEntry[] = [
    {
      attemptId: 'att-unclear-1',
      sessionId: 'sess-1',
      exerciseTitle: 'Nón lá',
      targetText: 'nón lá',
      hasAudio: true,
      createdAt: '2026-12-15T10:00:00.000Z',
      jobStatus: 'COMPLETED',
      automaticFeedback: 'NEEDS_REVIEW',
      effectiveDecision: 'NEEDS_REVIEW',
      effectiveRevision: 0,
    },
    {
      attemptId: 'att-unclear-fallback',
      sessionId: 'sess-2',
      exerciseTitle: 'Cây tre',
      hasAudio: true,
      createdAt: '2026-12-15T10:05:00.000Z',
      jobStatus: 'COMPLETED',
      automaticFeedback: 'NEEDS_REVIEW',
      effectiveDecision: null,
      effectiveRevision: 0,
    },
    {
      attemptId: 'att-matched',
      sessionId: 'sess-3',
      exerciseTitle: 'Ngôi sao',
      createdAt: '2026-12-15T10:06:00.000Z',
      jobStatus: 'COMPLETED',
      automaticFeedback: 'NEEDS_REVIEW',
      effectiveDecision: 'TARGET_MATCHED',
      effectiveRevision: 1,
    },
    {
      attemptId: 'att-pending-job',
      sessionId: 'sess-4',
      exerciseTitle: 'Làng xóm',
      createdAt: '2026-12-15T10:07:00.000Z',
      jobStatus: 'PROCESSING',
      automaticFeedback: 'NEEDS_REVIEW',
      effectiveDecision: 'NEEDS_REVIEW',
      effectiveRevision: 0,
    },
  ];

  const initial = extractMobileGuardianUnclearAttempts(history);
  assert.deepEqual(
    initial.map(item => item.attemptId),
    ['att-unclear-1', 'att-unclear-fallback'],
  );

  const afterResolve = extractMobileGuardianUnclearAttempts(
    history,
    new Set(['att-unclear-1']),
  );
  assert.deepEqual(
    afterResolve.map(item => item.attemptId),
    ['att-unclear-fallback'],
  );
  assert.deepEqual(extractMobileGuardianUnclearAttempts(null), []);
});

test('V240-M9: Guardian unclear-attempt slow-listening rate helpers default 0.8x for ETHNIC_MINORITY, toggle 0.8<->1.0, and call setPlaybackRate(rate, "high") safely', () => {
  assert.equal(resolveMobileUnclearDefaultPlaybackRate('ETHNIC_MINORITY'), 0.8);
  assert.equal(resolveMobileUnclearDefaultPlaybackRate('NORTH_STANDARD'), 1.0);
  assert.equal(resolveMobileUnclearDefaultPlaybackRate(undefined), 1.0);

  assert.equal(toggleMobileUnclearPlaybackRate(1.0), 0.8);
  assert.equal(toggleMobileUnclearPlaybackRate(0.8), 1.0);

  const calls: Array<{ rate: number; quality: string | undefined }> = [];
  const fakePlayer = {
    setPlaybackRate(rate: number, quality?: 'low' | 'medium' | 'high') {
      calls.push({ rate, quality });
    },
  };

  assert.equal(applyMobileUnclearPlayerPlaybackRate(fakePlayer, 0.8), 0.8);
  assert.equal(applyMobileUnclearPlayerPlaybackRate(fakePlayer, 1.0), 1.0);
  assert.deepEqual(calls, [
    { rate: 0.8, quality: 'high' },
    { rate: 1.0, quality: 'high' },
  ]);

  const throwingPlayer = {
    playbackRate: 1.0,
    setPlaybackRate() {
      throw new Error('NATIVE_PLAYER_RELEASED');
    },
  };
  assert.equal(applyMobileUnclearPlayerPlaybackRate(throwingPlayer, 0.8), 0.8);
  assert.equal(throwingPlayer.playbackRate, 0.8);
  assert.equal(applyMobileUnclearPlayerPlaybackRate(null, 0.8), 0.8);
});

test('V240-M10: buildMobileAttemptAudioStreamSource attaches Bearer Authorization header without disk caching and buildMobileUnclearReviewPutPayload stays guardrail-clean', () => {
  assert.equal(buildMobileAttemptAudioStreamSource('', 'tok-1', 'https://api.example/v1'), null);
  assert.equal(buildMobileAttemptAudioStreamSource('att-1', '   ', 'https://api.example/v1'), null);

  const source = buildMobileAttemptAudioStreamSource(
    'att-uuid-99',
    'jwt-secret-token',
    'https://speakup.example/v1///',
  );
  assert.deepEqual(source, {
    uri: 'https://speakup.example/v1/attempts/att-uuid-99/audio',
    headers: {
      Authorization: 'Bearer jwt-secret-token',
    },
  });

  const matchedPayload = buildMobileUnclearReviewPutPayload('TARGET_MATCHED');
  const reviewPayload = buildMobileUnclearReviewPutPayload('NOT_MATCHED');
  assert.equal(matchedPayload.decision, 'TARGET_MATCHED');
  assert.equal(reviewPayload.decision, 'NOT_MATCHED');
  assert.deepEqual(scanTextForForbiddenUiTerms(matchedPayload.reason), []);
  assert.deepEqual(scanTextForForbiddenUiTerms(reviewPayload.reason), []);
  assert.equal(matchedPayload.reason.includes('%'), false);
  assert.equal(reviewPayload.reason.includes('%'), false);
});

test('V240-M11: MobileDailyPathPanel.tsx & daily-path-mobile.ts static source contract for 5th Voice Game Nhảy Nón Lá (NON_LA_JUMP)', () => {
  const mobileRoot = resolveMobileRootDir();
  const dailyPathLogicSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/daily-path-mobile.ts'),
    'utf8',
  );
  const dailyPathPanelSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/MobileDailyPathPanel.tsx'),
    'utf8',
  );

  for (const requiredId of [
    "DailyPathSubMode = 'LESSON' | 'WORD_RAIN' | 'NON_LA_JUMP'",
    'mobile.dailyPath.mode.NON_LA_JUMP',
    'mobile.nonLaJump.panel',
    'mobile.nonLaJump.clearedCount',
    'mobile.nonLaJump.requiredPhrase',
    'mobile.nonLaJump.playAudio',
    'mobile.nonLaJump.recordVoice',
    'mobile.nonLaJump.action.JUMP',
    'mobile.nonLaJump.action.DUCK',
    'buildMobileNonLaJumpQuickEndpoint',
    'resolveMobileNonLaJumpQuickVoiceOutcome',
    'buildMobileNonLaJumpTurnPayload',
    'removeRecording(recordedUri)',
  ]) {
    assert.ok(
      dailyPathPanelSrc.includes(requiredId),
      `MobileDailyPathPanel.tsx missing required v2.4.0 Non La Jump token: ${requiredId}`,
    );
  }

  for (const [label, src] of [
    ['daily-path-mobile.ts', dailyPathLogicSrc],
    ['MobileDailyPathPanel.tsx', dailyPathPanelSrc],
  ] as const) {
    assert.equal(src.includes('%'), false, `${label} must contain zero '%' symbols`);
    assert.equal(src.includes('8 lượt'), false, `${label} must not hardcode '8 lượt'`);
    assert.equal((src.match(EMOJI_RX) ?? []).length, 0, `${label} must contain zero raw emojis`);
    assert.equal(/from\s+['"]node:/.test(src), false, `${label} must not import node:* in runtime`);
    assert.equal(
      /AsyncStorage|SecureStore|localStorage/.test(src),
      false,
      `${label} must not persist PII in local storage`,
    );
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(src), []);
    assert.deepEqual(scanTextForForbiddenUiTerms(src), []);
  }
});

test('V240-M12: App.tsx & practice.ts static source contract for Guardian unclear-attempt 0,8x / 1,0x slow-listening review playback', () => {
  const mobileRoot = resolveMobileRootDir();
  const practiceSrc = fs.readFileSync(path.join(mobileRoot, 'src/practice.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.join(mobileRoot, 'App.tsx'), 'utf8');

  for (const requiredToken of [
    'mobile.adult.unclearReviewSection',
    'mobile.adult.unclearSpeedToggle',
    'mobile.adult.unclearPlay.',
    'mobile.adult.unclearConfirmClear.',
    'mobile.adult.unclearConfirmReview.',
    "player.setPlaybackRate(rate, 'high')",
    'stopUnclearReviewAudio()',
    'buildMobileAttemptAudioStreamSource',
    'buildMobileUnclearReviewPutPayload',
  ]) {
    assert.ok(
      appSrc.includes(requiredToken),
      `App.tsx missing required v2.4.0 Guardian unclear-review token: ${requiredToken}`,
    );
  }

  const practiceUnclearStart = practiceSrc.indexOf('MobileUnclearReviewPlaybackRate');
  assert.ok(practiceUnclearStart > 0, 'practice.ts must export MobileUnclearReviewPlaybackRate');
  const practiceUnclearSection = practiceSrc.slice(practiceUnclearStart);
  assert.equal(
    practiceUnclearSection.includes('%'),
    false,
    'practice.ts v2.4.0 unclear-review section must contain zero "%" symbols',
  );
  assert.deepEqual(scanTextForForbiddenUiTerms(practiceSrc), []);

  const appUnclearStart = appSrc.indexOf('testID="mobile.adult.unclearReviewSection"');
  const appUnclearEnd = appSrc.indexOf('progress.history.slice(0, 6).map', appUnclearStart);
  assert.ok(appUnclearStart > 0 && appUnclearEnd > appUnclearStart);
  const appUnclearJsx = appSrc.slice(appUnclearStart, appUnclearEnd);
  assert.equal(
    appUnclearJsx.includes('%'),
    false,
    'App.tsx unclearReviewSection JSX must contain zero "%" symbols',
  );
  assert.equal(
    appUnclearJsx.includes('dân tộc'),
    false,
    'App.tsx unclearReviewSection JSX must contain zero "dân tộc" labels',
  );
  assert.deepEqual(scanTextForForbiddenUiTerms(appUnclearJsx), []);

  for (const [label, src] of [
    ['practice.ts', practiceSrc],
    ['App.tsx', appSrc],
  ] as const) {
    assert.equal((src.match(EMOJI_RX) ?? []).length, 0, `${label} must contain zero raw emojis`);
    assert.equal(/from\s+['"]node:/.test(src), false, `${label} must not import node:* in runtime`);
    assert.equal(
      /AsyncStorage|SecureStore|localStorage/.test(src),
      false,
      `${label} must not persist PII in local storage`,
    );
  }
});
