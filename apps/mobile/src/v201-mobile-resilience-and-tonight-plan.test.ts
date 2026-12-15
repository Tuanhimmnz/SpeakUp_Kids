import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CANONICAL_PHONEME_GROUPS_10,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  type CompleteDailyTurnResponseType,
  type PhonemeContrastGroup10Type,
} from '@speakup/contracts';
import { buildMobileSpeechGameDailyTurnPayload } from './components/speech-games-logic';
import {
  MOBILE_DAILY_TURN_ATTEMPT_TIMEOUT_MS,
  MOBILE_PENDING_TURN_BACKOFF_MS,
  MOBILE_PENDING_TURN_MAX_QUEUE,
  MOBILE_PENDING_TURN_TTL_MS,
  MobilePendingDailyTurnQueue,
  buildMobileDailyTurnPayload,
  buildMobileLessonTurnIdempotencyKey,
  buildMobileWordRainTapTurnPayload,
  computeMobilePendingTurnBackoffMs,
  isRetryableMobileDailyTurnError,
  type MobileDailyTurnApi,
} from './daily-path-mobile';
import { generateClientUUID } from './practice';
import {
  CANONICAL_MOBILE_TONIGHT_GROUPS,
  MOBILE_TONIGHT_GROUP_CHIP_LABELS,
  buildMobileTonightPlan,
  selectMobileTonightFocusGroup,
} from './tonight-plan-mobile';

const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function resolveMobileRootDir(): string {
  const fromRepoRoot = path.resolve(process.cwd(), 'apps/mobile');
  return fs.existsSync(fromRepoRoot) ? fromRepoRoot : process.cwd();
}

function makeTurnResponse(overrides?: Partial<CompleteDailyTurnResponseType>): CompleteDailyTurnResponseType {
  return {
    todayXp: 25,
    todayMinutes: 4,
    goalMet: false,
    streakDays: 3,
    streakFreezes: 1,
    leitnerBox: 2,
    nextDueAt: '2026-12-16T00:00:00.000Z',
    ...overrides,
  };
}

test('V201-M1: Mobile tsconfig.json aligns TS 5.9.3 & TS 6.0.3 explicit types and generateClientUUID accepts Uint8Array<ArrayBuffer> Web Crypto', () => {
  const mobileRoot = resolveMobileRootDir();
  const rawTsconfig = JSON.parse(
    fs.readFileSync(path.join(mobileRoot, 'tsconfig.json'), 'utf8'),
  ) as {
    compilerOptions?: {
      strict?: boolean;
      allowImportingTsExtensions?: boolean;
      types?: string[];
    };
  };

  assert.equal(rawTsconfig.compilerOptions?.strict, true);
  assert.equal(rawTsconfig.compilerOptions?.allowImportingTsExtensions, true);
  assert.deepEqual(rawTsconfig.compilerOptions?.types, ['node', 'react']);

  const uuidV4Rx = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  assert.match(generateClientUUID(), uuidV4Rx);
  assert.match(generateClientUUID(globalThis.crypto), uuidV4Rx);

  const deterministicFromArrayBufferView = generateClientUUID({
    getRandomValues(arr: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
      for (let i = 0; i < arr.length; i += 1) {
        arr[i] = (i * 17) & 0xff;
      }
      return arr;
    },
  });
  assert.match(deterministicFromArrayBufferView, uuidV4Rx);

  const fromRandomUuid = generateClientUUID({
    randomUUID: () => '12345678-1234-4123-8123-123456789abc',
  });
  assert.equal(fromRandomUuid, '12345678-1234-4123-8123-123456789abc');
  assert.match(generateClientUUID(null), uuidV4Rx);
});

test('V201-M2: MobilePendingDailyTurnQueue enforces 4500ms AbortController timeout, deduplicates in-place preserving FIFO order & idempotency keys, and replays sequentially under single-flight mutex', async () => {
  assert.equal(MOBILE_DAILY_TURN_ATTEMPT_TIMEOUT_MS, 4500);
  assert.equal(MOBILE_PENDING_TURN_MAX_QUEUE, 64);
  assert.equal(MOBILE_PENDING_TURN_TTL_MS, 2 * 3_600_000);
  assert.deepEqual(MOBILE_PENDING_TURN_BACKOFF_MS, [2000, 4000, 8000, 16000, 30000]);

  assert.equal(isRetryableMobileDailyTurnError(new Error('NETWORK_UNAVAILABLE')), true);
  assert.equal(isRetryableMobileDailyTurnError(new Error('SERVER_UNAVAILABLE')), true);
  assert.equal(isRetryableMobileDailyTurnError(new Error('RATE_LIMITED')), true);
  assert.equal(isRetryableMobileDailyTurnError(new TypeError('Failed to fetch')), true);
  assert.equal(isRetryableMobileDailyTurnError(new Error('CONSENT_REQUIRED')), false);
  assert.equal(isRetryableMobileDailyTurnError(new Error('UNAUTHORIZED')), false);
  assert.equal(isRetryableMobileDailyTurnError(new Error('FORBIDDEN')), false);
  assert.equal(isRetryableMobileDailyTurnError(new Error('INVALID_INPUT')), false);

  const childId = '11111111-1111-4111-8111-111111111111';
  const queue = new MobilePendingDailyTurnQueue();

  // 1. Timeout via AbortController when upstream hangs
  let receivedAbortSignal = false;
  const hangingApi: MobileDailyTurnApi = {
    request: (_path, _method, _body, _headers, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener(
          'abort',
          () => {
            receivedAbortSignal = true;
            reject(new Error('NETWORK_UNAVAILABLE'));
          },
          { once: true },
        );
      }),
  };

  const lessonTurn0 = buildMobileDailyTurnPayload({
    exerciseId: '22222222-2222-4222-8222-222222222201',
    targetText: 'lửa',
    verdict: 'UNCLEAR',
    source: 'DAILY_LESSON',
    idempotencyKey: buildMobileLessonTurnIdempotencyKey('runA', 0),
  });
  const wordRainTurn = buildMobileWordRainTapTurnPayload({
    runId: 'wrA',
    roundIndex: 3,
    targetWord: 'nón',
    phonemeGroup: 'l/n',
    isTarget: true,
    elapsedSeconds: 3,
  });
  const speechGameTurn = buildMobileSpeechGameDailyTurnPayload({
    sessionKey: 'sess7',
    targetIndex: 1,
    tryIndex: 0,
    exerciseId: '22222222-2222-4222-8222-222222222202',
    targetText: 'sao',
    outcome: 'BULLSEYE',
    focusVerdict: 'TARGET_HEARD',
    durationSeconds: 4,
  });

  const q0 = await queue.submitOrEnqueue({
    api: hangingApi,
    childId,
    dataEpoch: 1,
    payload: lessonTurn0,
    timeoutMs: 60,
    nowMs: 1000,
  });
  assert.equal(receivedAbortSignal, true);
  assert.equal(q0.status, 'QUEUED');
  assert.equal(q0.pendingCount, 1);

  const offlineApi: MobileDailyTurnApi = {
    request: async () => {
      throw new Error('NETWORK_UNAVAILABLE');
    },
  };
  await queue.submitOrEnqueue({
    api: offlineApi,
    childId,
    dataEpoch: 1,
    payload: wordRainTurn,
    nowMs: 1100,
  });
  await queue.submitOrEnqueue({
    api: offlineApi,
    childId,
    dataEpoch: 1,
    payload: speechGameTurn,
    nowMs: 1200,
  });
  assert.equal(queue.getPendingCount(childId, 1), 3);

  // 2. Re-submitting turn 0 with same idempotencyKey deduplicates IN-PLACE at index 0 (FIFO preserved!)
  const updatedLessonTurn0 = buildMobileDailyTurnPayload({
    exerciseId: '22222222-2222-4222-8222-222222222201',
    targetText: 'lửa',
    verdict: 'CORRECT',
    source: 'DAILY_LESSON',
    idempotencyKey: buildMobileLessonTurnIdempotencyKey('runA', 0),
  });
  const dedupedRes = await queue.submitOrEnqueue({
    api: offlineApi,
    childId,
    dataEpoch: 1,
    payload: updatedLessonTurn0,
    nowMs: 1300,
  });
  assert.equal(dedupedRes.status, 'QUEUED');
  assert.equal(dedupedRes.pendingCount, 3);

  const snapBeforeFlush = queue.snapshot(childId);
  assert.deepEqual(
    snapBeforeFlush.map(e => e.payload.idempotencyKey),
    ['runA_0', 'wrA_wr_3', 'sg_sess7_t1_r0'],
  );
  assert.equal(snapBeforeFlush[0]?.payload.verdict, 'CORRECT');

  // 3. Single-flight concurrent flush replays strictly sequentially in FIFO order without duplicate sends
  const replayedKeys: string[] = [];
  let inFlightRequests = 0;
  let maxConcurrentRequests = 0;
  const onlineApi: MobileDailyTurnApi = {
    request: async (_path, _method, body) => {
      inFlightRequests += 1;
      maxConcurrentRequests = Math.max(maxConcurrentRequests, inFlightRequests);
      await new Promise(r => setTimeout(r, 15));
      inFlightRequests -= 1;
      const typed = body as { idempotencyKey?: string };
      replayedKeys.push(typed.idempotencyKey ?? '');
      return makeTurnResponse({ todayXp: 10 * replayedKeys.length });
    },
  };

  const syncedCallbacks: number[] = [];
  const [flushA, flushB] = await Promise.all([
    queue.flush({
      api: onlineApi,
      childId,
      dataEpoch: 1,
      force: true,
      nowMs: 5000,
      onSynced: res => syncedCallbacks.push(res.todayXp),
    }),
    queue.flush({
      api: onlineApi,
      childId,
      dataEpoch: 1,
      force: true,
      nowMs: 5000,
    }),
  ]);

  assert.equal(maxConcurrentRequests, 1, 'Replay must be sequential (never parallel fan-out)');
  assert.deepEqual(replayedKeys, ['runA_0', 'wrA_wr_3', 'sg_sess7_t1_r0']);
  assert.equal(flushA.syncedCount, 3);
  assert.equal(flushB.syncedCount, 3);
  assert.equal(queue.getPendingCount(childId, 1), 0);
  assert.deepEqual(syncedCallbacks, [10, 20, 30]);

  // 4. Live 200 OK removes queued duplicate and triggers background drain of older queued turns
  await queue.submitOrEnqueue({
    api: offlineApi,
    childId,
    dataEpoch: 1,
    payload: lessonTurn0,
    nowMs: 6000,
  });
  await queue.submitOrEnqueue({
    api: offlineApi,
    childId,
    dataEpoch: 1,
    payload: wordRainTurn,
    nowMs: 6100,
  });
  assert.equal(queue.getPendingCount(childId, 1), 2);

  const bgDrained: string[] = [];
  const liveSyncRes = await queue.submitOrEnqueue({
    api: onlineApi,
    childId,
    dataEpoch: 1,
    payload: wordRainTurn,
    nowMs: 6200,
    onBackgroundSynced: (_res, entry) => bgDrained.push(entry.payload.idempotencyKey ?? ''),
  });
  assert.equal(liveSyncRes.status, 'SYNCED');
  await new Promise(r => setTimeout(r, 40));
  assert.equal(queue.getPendingCount(childId, 1), 0);
  assert.deepEqual(bgDrained, ['runA_0']);
});

test('V201-M3: Zero AsyncStorage/disk PII, dataEpoch & terminal 4xx privacy purges, 64-entry cap, TTL expiry, and exponential backoff early stop', async () => {
  // 1. Static privacy scan across all mobile runtime files: 0 AsyncStorage, 0 SecureStore, 0 localStorage
  const mobileRoot = resolveMobileRootDir();
  const runtimeFiles: string[] = [path.join(mobileRoot, 'App.tsx')];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (fs.statSync(full).isDirectory()) {
        walk(full);
      } else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) {
        runtimeFiles.push(full);
      }
    }
  };
  walk(path.join(mobileRoot, 'src'));

  for (const filePath of runtimeFiles) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(mobileRoot, filePath);
    assert.equal(raw.includes('AsyncStorage'), false, `${rel} must not reference AsyncStorage`);
    assert.equal(raw.includes('SecureStore'), false, `${rel} must not reference SecureStore`);
    assert.equal(raw.includes('localStorage'), false, `${rel} must not reference localStorage`);
  }

  const childA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const childB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const offlineApi: MobileDailyTurnApi = {
    request: async () => {
      throw new Error('NETWORK_UNAVAILABLE');
    },
  };

  // 2. Stale dataEpoch purge
  const epochQueue = new MobilePendingDailyTurnQueue();
  await epochQueue.submitOrEnqueue({
    api: offlineApi,
    childId: childA,
    dataEpoch: 1,
    payload: buildMobileDailyTurnPayload({
      word: 'lửa',
      verdict: 'CORRECT',
      source: 'WORD_RAIN',
      idempotencyKey: 'ep_old_1',
    }),
    nowMs: 1000,
  });
  assert.equal(epochQueue.getPendingCount(childA, 1), 1);

  let sentAfterEpochBump = 0;
  const countingApi: MobileDailyTurnApi = {
    request: async () => {
      sentAfterEpochBump += 1;
      return makeTurnResponse();
    },
  };
  const epochFlush = await epochQueue.flush({
    api: countingApi,
    childId: childA,
    dataEpoch: 2,
    force: true,
  });
  assert.equal(sentAfterEpochBump, 0, 'Stale dataEpoch=1 turns must be purged before network replay');
  assert.equal(epochFlush.syncedCount, 0);
  assert.equal(epochQueue.getPendingCount(childA), 0);

  // 3. Terminal CONSENT_REQUIRED / UNAUTHORIZED / FORBIDDEN purges childA queue without touching childB
  for (const terminalCode of ['CONSENT_REQUIRED', 'UNAUTHORIZED', 'FORBIDDEN'] as const) {
    const q = new MobilePendingDailyTurnQueue();
    await q.submitOrEnqueue({
      api: offlineApi,
      childId: childA,
      dataEpoch: 3,
      payload: buildMobileDailyTurnPayload({
        word: 'nón',
        verdict: 'CORRECT',
        source: 'WORD_RAIN',
        idempotencyKey: `k1_${terminalCode}`,
      }),
      nowMs: 1000,
    });
    await q.submitOrEnqueue({
      api: offlineApi,
      childId: childB,
      dataEpoch: 1,
      payload: buildMobileDailyTurnPayload({
        word: 'sao',
        verdict: 'CORRECT',
        source: 'WORD_RAIN',
        idempotencyKey: `kb_${terminalCode}`,
      }),
      nowMs: 1000,
    });
    const terminalApi: MobileDailyTurnApi = {
      request: async () => {
        throw new Error(terminalCode);
      },
    };
    const dropped = await q.submitOrEnqueue({
      api: terminalApi,
      childId: childA,
      dataEpoch: 3,
      payload: buildMobileDailyTurnPayload({
        word: 'tre',
        verdict: 'CORRECT',
        source: 'WORD_RAIN',
        idempotencyKey: `k2_${terminalCode}`,
      }),
      nowMs: 2000,
    });
    assert.deepEqual(dropped, {
      status: 'DROPPED_TERMINAL',
      code: terminalCode,
      pendingCount: 0,
    });
    assert.equal(q.getPendingCount(childA), 0);
    assert.equal(q.getPendingCount(childB), 1, 'Sibling child queue must remain isolated');
    q.clearAll();
    assert.equal(q.getPendingCount(), 0);
  }

  // 4. 64-entry max cap + TTL expiry + exponential backoff early stop
  const capQueue = new MobilePendingDailyTurnQueue();
  for (let i = 0; i < 70; i += 1) {
    await capQueue.submitOrEnqueue({
      api: offlineApi,
      childId: childA,
      dataEpoch: 1,
      payload: buildMobileDailyTurnPayload({
        word: 'bàn',
        verdict: 'CORRECT',
        source: 'WORD_RAIN',
        idempotencyKey: `cap_${i}`,
      }),
      nowMs: 10_000 + i,
    });
  }
  assert.equal(capQueue.getPendingCount(childA, 1), 64);
  const cappedKeys = capQueue.snapshot(childA).map(e => e.payload.idempotencyKey);
  assert.equal(cappedKeys[0], 'cap_6');
  assert.equal(cappedKeys.at(-1), 'cap_69');

  // Exponential backoff schedule: [2000, 4000, 8000, 16000, 30000, 30000]
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6].map(n => computeMobilePendingTurnBackoffMs(n)),
    [2000, 4000, 8000, 16000, 30000, 30000],
  );

  // Backoff gate stops batch early without calling API before nextRetryAtMs, and stops early on transient failure
  let flushCalls = 0;
  const stillOfflineApi: MobileDailyTurnApi = {
    request: async () => {
      flushCalls += 1;
      throw new Error('SERVER_UNAVAILABLE');
    },
  };
  const beforeBackoff = await capQueue.flush({
    api: stillOfflineApi,
    childId: childA,
    dataEpoch: 1,
    force: false,
    nowMs: 10_500,
  });
  assert.equal(beforeBackoff.stoppedByBackoff, true);
  assert.equal(flushCalls, 0);

  const afterFirstBackoff = await capQueue.flush({
    api: stillOfflineApi,
    childId: childA,
    dataEpoch: 1,
    force: false,
    nowMs: 13_000,
  });
  assert.equal(flushCalls, 1, 'Must stop batch immediately on first transient replay error');
  assert.equal(afterFirstBackoff.stoppedByBackoff, true);
  assert.equal(capQueue.snapshot(childA)[0]?.attempts, 2);
  assert.equal(capQueue.snapshot(childA)[0]?.nextRetryAtMs, 13_000 + 4000);

  // TTL expiry prunes items older than 2 hours
  capQueue.pruneExpired(10_000 + MOBILE_PENDING_TURN_TTL_MS + 100);
  assert.equal(capQueue.getPendingCount(childA), 0);

  // 5. Round-7 P1-2: clearChild / clearAll / purgeStaleEpoch while sendTurnAttempt is in-flight
  // MUST abort active AbortController and NEVER resurrect purged turns into RAM queue!
  for (const purgeKind of ['clearChild', 'clearAll', 'purgeStaleEpoch'] as const) {
    const raceQueue = new MobilePendingDailyTurnQueue();
    let capturedSignal: AbortSignal | undefined;
    let releaseNetwork: () => void = () => {};
    const slowOfflineApi: MobileDailyTurnApi = {
      request: async (_path, _method, _body, _extra, signal) => {
        capturedSignal = signal;
        await new Promise<void>(resolve => {
          releaseNetwork = resolve;
          signal?.addEventListener('abort', () => resolve(), { once: true });
        });
        throw new Error('NETWORK_UNAVAILABLE');
      },
    };
    const inFlightSubmit = raceQueue.submitOrEnqueue({
      api: slowOfflineApi,
      childId: childA,
      dataEpoch: 1,
      payload: buildMobileDailyTurnPayload({
        word: 'lúa',
        verdict: 'CORRECT',
        source: 'WORD_RAIN',
        idempotencyKey: `inflight_${purgeKind}`,
      }),
      nowMs: 20_000,
    });
    // Trigger purge while sendTurnAttempt is awaiting network!
    if (purgeKind === 'clearChild') {
      raceQueue.clearChild(childA);
    } else if (purgeKind === 'clearAll') {
      raceQueue.clearAll();
    } else {
      raceQueue.purgeStaleEpoch(childA, 2);
    }
    assert.equal(capturedSignal?.aborted, true, `Expected in-flight signal aborted on ${purgeKind}`);
    releaseNetwork();
    const raceOutcome = await inFlightSubmit;
    assert.equal(raceOutcome.status, 'DROPPED_TERMINAL');
    assert.equal(raceQueue.getPendingCount(), 0, `Resurrected turn after ${purgeKind}!`);
  }

  // 6. Round-7 P2-3: Concurrent flush() callers joining an active AppState flush receive onSynced
  // and upgrade non-forced or child-scoped flushes via follow-up pass
  const joinQueue = new MobilePendingDailyTurnQueue();
  await joinQueue.submitOrEnqueue({
    api: offlineApi,
    childId: childA,
    dataEpoch: 1,
    payload: buildMobileDailyTurnPayload({
      word: 'nón',
      verdict: 'CORRECT',
      source: 'WORD_RAIN',
      idempotencyKey: 'join_sync_1',
    }),
    nowMs: 30_000,
  });
  let unblockFlushSync: () => void = () => {};
  const gatedOnlineApi: MobileDailyTurnApi = {
    request: async () => {
      await new Promise<void>(resolve => {
        unblockFlushSync = resolve;
      });
      return makeTurnResponse({ todayXp: 55, todayMinutes: 6, streakDays: 5 });
    },
  };
  // Caller 1 (App.tsx AppState foreground) calls flush WITHOUT onSynced
  const appStateFlush = joinQueue.flush({
    api: gatedOnlineApi,
    childId: childA,
    dataEpoch: 1,
    force: true,
    nowMs: 30_100,
  });
  // Caller 2 (MobileDailyPathPanel) joins microseconds later WITH onSynced
  const panelSyncedWords: string[] = [];
  const panelFlush = joinQueue.flush({
    api: gatedOnlineApi,
    childId: childA,
    dataEpoch: 1,
    force: true,
    nowMs: 30_105,
    onSynced: (_resp, entry) => {
      panelSyncedWords.push(entry.payload.word ?? entry.payload.targetText ?? '');
    },
  });
  unblockFlushSync();
  const [res1, res2] = await Promise.all([appStateFlush, panelFlush]);
  assert.equal(res1.syncedCount, 1);
  assert.equal(res2.syncedCount, 1);
  assert.deepEqual(panelSyncedWords, ['nón']);
});

test('V201-M4: 40-cell (10 groups x 2 ageBands x 2 learnerProfiles) buildMobileTonightPlan parity matrix & phonological/child-safety guardrails', () => {
  assert.deepEqual(CANONICAL_MOBILE_TONIGHT_GROUPS, CANONICAL_PHONEME_GROUPS_10);

  const expectedPairs: Readonly<Record<PhonemeContrastGroup10Type, readonly [string, string]>> = {
    'l/n': ['lửa', 'nửa'],
    'tr/ch': ['tre', 'che'],
    's/x': ['sao', 'xao'],
    'r/d/gi': ['râu', 'dâu'],
    'ng/ngh': ['ngô', 'nghê'],
    'c/k/q': ['ca', 'qua'],
    'hỏi/ngã': ['cổ', 'cỗ'],
    'n/ng': ['bàn', 'bàng'],
    't/c': ['bát', 'bác'],
    'm/p': ['nấm', 'nấp'],
  };
  const northernMergedSpellingGroups = new Set<PhonemeContrastGroup10Type>([
    'tr/ch',
    's/x',
    'r/d/gi',
    'ng/ngh',
  ]);

  let verifiedCells = 0;
  for (const group of CANONICAL_PHONEME_GROUPS_10) {
    assert.ok(MOBILE_TONIGHT_GROUP_CHIP_LABELS[group].length > 0);
    for (const ageBand of ['4-6', '7-8'] as const) {
      for (const learnerProfile of ['NORTH_STANDARD', 'ETHNIC_MINORITY'] as const) {
        const plan = buildMobileTonightPlan({
          focusGroupOverride: group,
          ageBand,
          learnerProfile,
        });
        verifiedCells += 1;

        assert.equal(plan.focusGroup, group);
        assert.deepEqual(plan.sampleWords, expectedPairs[group]);
        assert.equal(plan.totalMinutes, 5);
        assert.deepEqual(
          plan.steps.map(s => s.minutes),
          [1, 2, 2],
        );
        assert.equal(
          plan.steps.reduce((acc, step) => acc + step.minutes, 0),
          5,
        );

        if (group === 'l/n') {
          assert.equal(plan.steps[0].instruction.includes('hai bên lưỡi'), true);
          assert.equal(plan.steps[0].instruction.includes('hai bên má'), false);
        }
        if (northernMergedSpellingGroups.has(group)) {
          assert.equal(
            plan.steps[0].instruction.includes('phân biệt khi nghe và viết đúng chính tả'),
            true,
          );
          assert.equal(plan.steps[0].instruction.includes('rung nhẹ đầu lưỡi'), false);
          assert.equal(plan.steps[0].instruction.includes('theo giọng Bắc tự nhiên'), false);
        }
        if (ageBand === '4-6') {
          assert.equal(plan.steps[1].title, 'Trò chơi Chỉ đồ vật quanh nhà');
        } else {
          assert.equal(plan.steps[1].title, 'Trò chơi Thám tử đối âm đổi vai');
        }
        if (learnerProfile === 'ETHNIC_MINORITY') {
          assert.equal(plan.steps[0].instruction.includes('0,8×'), true);
          assert.equal(plan.steps[2].instruction.includes('0,8×'), true);
        }

        const serialized = JSON.stringify(plan);
        assert.equal(serialized.includes('%'), false, `Unexpected % in cell ${group}/${ageBand}/${learnerProfile}`);
        assert.equal(
          serialized.toLowerCase().includes('dân tộc'),
          false,
          `Unexpected ethnic label in cell ${group}/${ageBand}/${learnerProfile}`,
        );
        assert.equal(EMOJI_RX.test(serialized), false);
        assert.deepEqual(scanTextForForbiddenUiTerms(serialized), []);
        assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(serialized), []);
      }
    }
  }
  assert.equal(verifiedCells, 40);
});

test('V201-M5: Tonight focus-selector priority ladder & static source locks on tonight-plan-mobile, MobileTonightPlanCard, MobileDailyPathPanel, speech-games-ui, and App.tsx', () => {
  // 1. Deterministic 6-tier priority ladder
  const sampleMastery = [
    { group: 'l/n', masteryTier: 'STEADY' },
    { group: 's/x', masteryTier: 'GROWING' },
    { group: 't/c', masteryTier: 'NEEDS_PRACTICE' },
    { group: 'n/ng', masteryTier: 'NEEDS_PRACTICE' },
  ];

  // Tier 1: focusGroupOverride wins over everything
  assert.equal(
    selectMobileTonightFocusGroup({
      focusGroupOverride: 'm/p',
      pinnedPairs: ['n/ng'],
      phonemeGroupMastery: sampleMastery,
      learnerProfile: 'NORTH_STANDARD',
    }),
    'm/p',
  );

  // Tier 2: pinned NEEDS_PRACTICE / NEEDS_REVIEW wins over earlier pinned STEADY
  assert.equal(
    selectMobileTonightFocusGroup({
      pinnedPairs: ['l/n', 'n/ng'],
      phonemeGroupMastery: sampleMastery,
      learnerProfile: 'NORTH_STANDARD',
    }),
    'n/ng',
  );
  assert.equal(
    selectMobileTonightFocusGroup({
      pinnedPairs: ['l/n', 'tr/ch'],
      phonemeRows: [{ group: 'tr/ch', masteryKey: 'NEEDS_REVIEW' }],
      learnerProfile: 'NORTH_STANDARD',
    }),
    'tr/ch',
  );

  // Tier 3: first valid pinned pair when no pinned pair is NEEDS_PRACTICE
  assert.equal(
    selectMobileTonightFocusGroup({
      pinnedPairs: ['c/k/q', 's/x'],
      phonemeGroupMastery: sampleMastery,
      learnerProfile: 'NORTH_STANDARD',
    }),
    'c/k/q',
  );

  // Tier 4: report NEEDS_PRACTICE / NEEDS_REVIEW when no pinned pairs
  assert.equal(
    selectMobileTonightFocusGroup({
      pinnedPairs: [],
      phonemeGroupMastery: sampleMastery,
      learnerProfile: 'NORTH_STANDARD',
    }),
    't/c',
  );

  // Tier 5: report GROWING when no NEEDS_PRACTICE / NEEDS_REVIEW
  assert.equal(
    selectMobileTonightFocusGroup({
      pinnedPairs: [],
      phonemeGroupMastery: [
        { group: 'l/n', masteryTier: 'STEADY' },
        { group: 'r/d/gi', masteryTier: 'GROWING' },
      ],
      learnerProfile: 'NORTH_STANDARD',
    }),
    'r/d/gi',
  );

  // Tier 6: fallback 'hỏi/ngã' for ETHNIC_MINORITY else 'l/n'
  assert.equal(
    selectMobileTonightFocusGroup({
      pinnedPairs: [],
      phonemeGroupMastery: [],
      learnerProfile: 'ETHNIC_MINORITY',
    }),
    'hỏi/ngã',
  );
  assert.equal(
    selectMobileTonightFocusGroup({
      pinnedPairs: [],
      phonemeGroupMastery: [],
      learnerProfile: 'NORTH_STANDARD',
    }),
    'l/n',
  );

  // 2. Static source locks across new & modified mobile files
  const mobileRoot = resolveMobileRootDir();
  const tonightLogicSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/tonight-plan-mobile.ts'),
    'utf8',
  );
  const tonightCardSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/MobileTonightPlanCard.tsx'),
    'utf8',
  );
  const dailyPathLogicSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/daily-path-mobile.ts'),
    'utf8',
  );
  const dailyPathPanelSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/MobileDailyPathPanel.tsx'),
    'utf8',
  );
  const speechGamesUiSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/speech-games-ui.tsx'),
    'utf8',
  );
  const appSrc = fs.readFileSync(path.join(mobileRoot, 'App.tsx'), 'utf8');

  for (const [name, src] of [
    ['tonight-plan-mobile.ts', tonightLogicSrc],
    ['MobileTonightPlanCard.tsx', tonightCardSrc],
    ['daily-path-mobile.ts', dailyPathLogicSrc],
    ['MobileDailyPathPanel.tsx', dailyPathPanelSrc],
  ] as const) {
    assert.equal(src.includes('%'), false, `${name} must contain 0 % characters (including comments)`);
    assert.equal(EMOJI_RX.test(src), false, `${name} must contain 0 raw Unicode emojis`);
    assert.equal(/\bfrom\s+['"]node:/.test(src), false, `${name} must contain 0 node:* imports`);
    assert.deepEqual(scanTextForForbiddenUiTerms(src), [], `${name} failed scanTextForForbiddenUiTerms`);
    assert.deepEqual(
      scanChildSurfaceTextForForbiddenTerms(src),
      [],
      `${name} failed scanChildSurfaceTextForForbiddenTerms`,
    );
  }

  assert.equal(/['"]react-native['"]/.test(tonightLogicSrc), false);
  assert.equal(/['"]react-native['"]/.test(dailyPathLogicSrc), false);
  assert.equal(tonightLogicSrc.toLowerCase().includes('dân tộc'), false);
  assert.equal(tonightCardSrc.toLowerCase().includes('dân tộc'), false);

  for (const requiredCardToken of [
    'testID="mobile.adult.tonightCard"',
    'testID="mobile.adult.tonightProfileMeta"',
    'testID="mobile.adult.tonightGroupPicker"',
    'mobile.adult.tonightGroup.${grp}',
    'mobile.adult.tonightStep.${step.stepNumber}',
    'testID="mobile.adult.tonightOpenDailyPath"',
    'tokens.themes.adultLight',
    'minHeight: 48',
  ]) {
    assert.equal(
      tonightCardSrc.includes(requiredCardToken),
      true,
      `Missing ${requiredCardToken} in MobileTonightPlanCard.tsx`,
    );
  }

  for (const requiredDailyPathToken of [
    'childDataEpoch',
    'sharedMobilePendingTurnQueue',
    'testID="mobile.dailyPath.pendingSyncBadge"',
    'testID="mobile.dailyPath.flushSyncBtn"',
  ]) {
    assert.equal(
      dailyPathPanelSrc.includes(requiredDailyPathToken),
      true,
      `Missing ${requiredDailyPathToken} in MobileDailyPathPanel.tsx`,
    );
  }

  assert.equal(speechGamesUiSrc.includes('childDataEpoch'), true);
  assert.equal(speechGamesUiSrc.includes('sharedMobilePendingTurnQueue'), true);

  for (const requiredAppToken of [
    'MobileTonightPlanCard',
    'tonightGroupOverride',
    'childDataEpoch={child.dataEpoch}',
    'sharedMobilePendingTurnQueue.clearChild(child.id)',
    'sharedMobilePendingTurnQueue.clearAll()',
    "setActivityTab('DAILY_PATH')",
  ]) {
    assert.equal(appSrc.includes(requiredAppToken), true, `Missing ${requiredAppToken} in App.tsx`);
  }
});
