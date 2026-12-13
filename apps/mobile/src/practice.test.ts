import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  MOBILE_SAMPLE_PLAYBACK_ERROR_MESSAGE,
  Practice,
  createMobileMicPreflightController,
  createMobileSamplePlaybackController,
  type MobileAudioPlaybackStatusLike,
  type MobileAudioPlayerLike,
  type MobileSamplePlaybackSnapshot,
} from './practice';

const sessionId = '11111111-1111-4111-8111-111111111111';
const attemptId = '22222222-2222-4222-8222-222222222222';
const session = { id: sessionId, childId: sessionId, exerciseId: sessionId, state: 'ACTIVE', createdAt: '2026-10-14T00:00:00Z', expiresAt: '2026-10-14T00:30:00Z', completedAt: null, snapshot: { id: sessionId, title: 'Synthetic', targetText: 'mèo', acceptedAnswers: ['mèo'], contentUnit: 'WORD', interactionMode: 'PICTURE_NAMING', version: 1, maxAttempts: 3, modelAudio: null, promptImage: '/cat.svg' } };
const result = (jobStatus: string) => ({ attemptId, sessionId, jobStatus, errorCode: null, feedbackCode: null, evaluation: null, speech: null, createdAt: '2026-10-14T00:00:00Z', completedAt: null });
const capture = () => ({ permission: async () => true, prepare: async () => {}, record: () => {}, stop: async () => 'local.m4a', discard: async () => {}, remove: async () => {} });

test('background while permission is pending never starts a recorder or reserves an attempt', async () => {
  let resolvePermission!: (value: boolean) => void;
  let records = 0;
  let reservations = 0;
  const practice = new Practice({ request: async () => { reservations++; throw new Error('UNEXPECTED_NETWORK'); } }, {
    permission: () => new Promise<boolean>(resolve => { resolvePermission = resolve; }),
    prepare: async () => {}, record: () => { records++; }, stop: async () => 'local.m4a', discard: async () => {}, remove: async () => {},
  }, { childId: 'synthetic', exerciseId: 'synthetic' }, () => 'key');
  const pending = practice.start();
  await practice.interrupt();
  resolvePermission(true);
  await pending;
  assert.equal(records, 0);
  assert.equal(reservations, 0);
  assert.equal(practice.snapshot().phase, 'INTERRUPTED');
});

test('lost reservation response reuses the same idempotency key before recording', async () => {
  const keys: string[] = [];
  let records = 0;
  const practice = new Practice({ request: async (path, method, body, headers) => {
    if (path === '/sessions') return session;
    keys.push(headers!['Idempotency-Key']);
    if (keys.length === 1) throw new Error('NETWORK_UNAVAILABLE');
    return { attemptId, jobStatus: 'PENDING_UPLOAD' };
  } }, { ...capture(), record: () => { records++; } }, { childId: sessionId, exerciseId: sessionId }, () => 'stable-key');
  await practice.start();
  assert.equal(practice.snapshot().phase, 'ERROR');
  assert.equal(records, 0);
  await practice.retry();
  assert.deepEqual(keys, ['stable-key', 'stable-key']);
  assert.equal(practice.snapshot().phase, 'RECORDING');
  assert.equal(records, 1);
});

test('lost upload response recovers the committed result without resending audio or a new attempt', async () => {
  let uploads = 0;
  let removed = 0;
  let childViewPolls = 0;
  const practice = new Practice({ request: async path => {
    if (path === '/sessions') return session;
    if (path === '/attempts') return { attemptId, jobStatus: 'PENDING_UPLOAD' };
    if (path === '/attempts/' + attemptId + '/audio?view=child') { uploads++; throw new Error('NETWORK_UNAVAILABLE'); }
    if (path === '/attempts/' + attemptId + '?view=child') childViewPolls++;
    return result(uploads ? 'COMPLETED' : 'PENDING_UPLOAD');
  } }, { ...capture(), remove: async () => { removed++; } }, { childId: sessionId, exerciseId: sessionId }, () => 'stable-key');
  await practice.start(); await practice.stop();
  assert.equal(practice.snapshot().phase, 'ERROR');
  assert.equal(removed, 0);
  await practice.retry();
  assert.equal(practice.snapshot().phase, 'FEEDBACK');
  assert.equal(uploads, 1);
  assert.equal(removed, 1);
  assert.equal(childViewPolls >= 2, true);
});

test('microphone denial never opens a session or reports child failure', async () => {
  let calls = 0;
  const practice = new Practice({ request: async () => { calls++; return null; } }, { ...capture(), permission: async () => false }, { childId: sessionId, exerciseId: sessionId }, () => 'key');
  await practice.start();
  assert.equal(calls, 0);
  assert.equal(practice.snapshot().error, 'MIC_PERMISSION_DENIED');
  assert.equal(practice.snapshot().result, null);
});

test('cleanup failure blocks reopening microphone', async () => {
  let permissions = 0;
  const practice = new Practice({ request: async () => null }, { ...capture(), permission: async () => { permissions++; return true; }, discard: async () => { throw new Error('STORAGE_ERROR'); } }, { childId: sessionId, exerciseId: sessionId }, () => 'key');
  await practice.interrupt(); await practice.start();
  assert.equal(practice.snapshot().error, 'LOCAL_CLEANUP_FAILED');
  assert.equal(permissions, 0);
});

test('native start failure releases a prepared recorder before retry', async () => {
  let discarded = 0;
  const practice = new Practice({ request: async path => path === '/sessions' ? session : { attemptId, jobStatus: 'PENDING_UPLOAD' } }, { ...capture(), record: () => { throw new Error('RECORDER_START_FAILED'); }, discard: async () => { discarded++; } }, { childId: sessionId, exerciseId: sessionId }, () => 'key');
  await practice.start();
  assert.equal(practice.snapshot().phase, 'ERROR');
  assert.equal(discarded, 1);
});

test('system permission dialog interruption reports a subsequent denial without recording', async () => {
  let resolvePermission!: (value: boolean) => void;
  const practice = new Practice({ request: async () => { throw new Error('UNEXPECTED_NETWORK'); } }, { ...capture(), permission: () => new Promise<boolean>(resolve => { resolvePermission = resolve; }) }, { childId: sessionId, exerciseId: sessionId }, () => 'key');
  const pending = practice.start();
  await practice.interrupt(); resolvePermission(false); await pending;
  assert.equal(practice.snapshot().error, 'MIC_PERMISSION_DENIED');
  assert.equal(practice.snapshot().result, null);
});

test('RV-AUDIO-01: Mobile sample playback generation controller ignores late setAudioModeAsync resolve/reject across rapid A->B switches and background/stop/unmount', async () => {
  type DeferredMode = {
    resolve: () => void;
    reject: (reason?: unknown) => void;
  };
  type FakeTimer = {
    id: number;
    ms: number;
    cb: () => void;
    cancelled: boolean;
  };
  type FakePlayerRecord = {
    uri: string;
    playCalls: number;
    pauseCalls: number;
    removeCalls: number;
    subRemovedBeforePause: boolean | null;
    subRemoved: boolean;
    emitStatus: (status: MobileAudioPlaybackStatusLike) => void;
  };

  const audioModeQueue: DeferredMode[] = [];
  const timers: FakeTimer[] = [];
  let nextTimerId = 1;
  const createdPlayers: FakePlayerRecord[] = [];
  const snapshots: MobileSamplePlaybackSnapshot[] = [];
  const emittedErrors: string[] = [];

  const controller = createMobileSamplePlaybackController({
    speakerCooldownMs: 250,
    defaultFallbackMs: 4000,
    configureAudioMode: () =>
      new Promise<void>((resolve, reject) => {
        audioModeQueue.push({ resolve, reject });
      }),
    createPlayer: (uri: string): MobileAudioPlayerLike => {
      let listener: ((status: MobileAudioPlaybackStatusLike) => void) | null = null;
      const record: FakePlayerRecord = {
        uri,
        playCalls: 0,
        pauseCalls: 0,
        removeCalls: 0,
        subRemovedBeforePause: null,
        subRemoved: false,
        emitStatus(status) {
          listener?.(status);
        },
      };
      createdPlayers.push(record);
      return {
        play() {
          record.playCalls += 1;
        },
        pause() {
          if (record.subRemovedBeforePause === null) {
            record.subRemovedBeforePause = record.subRemoved;
          }
          record.pauseCalls += 1;
        },
        remove() {
          record.removeCalls += 1;
        },
        addListener(_event, cb) {
          listener = cb;
          return {
            remove() {
              record.subRemoved = true;
              listener = null;
            },
          };
        },
      };
    },
    scheduleTimeout: (cb, ms) => {
      const entry: FakeTimer = { id: nextTimerId++, ms, cb, cancelled: false };
      timers.push(entry);
      return entry.id as unknown as ReturnType<typeof setTimeout>;
    },
    cancelTimeout: handle => {
      const id = handle as unknown as number;
      const found = timers.find(t => t.id === id);
      if (found) found.cancelled = true;
    },
    onStateChange: snap => snapshots.push(snap),
    onError: code => emittedErrors.push(code),
  });

  // 1. Rapid A -> B while A's setAudioModeAsync resolves late: A must never create/play an orphan player
  const tokenA = controller.play({ uri: 'http://127.0.0.1:4000/audio/a.wav', itemKey: 'ex-a' });
  assert.equal(tokenA, 1);
  assert.equal(controller.snapshot().isPlayingModelAudio, true);
  assert.equal(controller.snapshot().playingItemKey, 'ex-a');

  const tokenB = controller.play({ uri: 'http://127.0.0.1:4000/audio/b.wav', itemKey: 'ex-b' });
  assert.equal(tokenB, 2);
  assert.equal(controller.isCurrent(tokenA), false);
  assert.equal(controller.isCurrent(tokenB), true);
  assert.equal(controller.snapshot().isPlayingModelAudio, true);
  assert.equal(controller.snapshot().playingItemKey, 'ex-b');

  // Late resolve of A -> ignored; then resolve B -> B creates player & plays
  audioModeQueue[0]!.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(createdPlayers.length, 0);
  assert.equal(controller.snapshot().isPlayingModelAudio, true);

  audioModeQueue[1]!.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(createdPlayers.length, 1);
  assert.equal(createdPlayers[0]!.uri, 'http://127.0.0.1:4000/audio/b.wav');
  assert.equal(createdPlayers[0]!.playCalls, 1);

  // 2. Rapid C -> D while C's setAudioModeAsync REJECTS late -> D keeps playing and zero error is surfaced
  const stalePlayerB = createdPlayers[0]!;
  let staleBListenerRef: ((status: MobileAudioPlaybackStatusLike) => void) | null =
    status => stalePlayerB.emitStatus(status);
  const tokenC = controller.play({ uri: 'http://127.0.0.1:4000/audio/c.wav', itemKey: 'ex-c' });
  assert.equal(stalePlayerB.subRemovedBeforePause, true);
  assert.equal(stalePlayerB.pauseCalls, 1);
  assert.equal(stalePlayerB.removeCalls, 1);
  // Stale status from B does nothing
  staleBListenerRef?.({ didJustFinish: true, duration: 1.2 });

  const tokenD = controller.play({ uri: 'http://127.0.0.1:4000/audio/d.wav', itemKey: 'ex-d' });
  assert.ok(tokenD > tokenC);

  audioModeQueue[3]!.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(createdPlayers.length, 2);
  assert.equal(createdPlayers[1]!.uri, 'http://127.0.0.1:4000/audio/d.wav');
  assert.equal(createdPlayers[1]!.playCalls, 1);

  // Now C's setAudioModeAsync rejects late -> D must NOT be stopped and no error emitted!
  audioModeQueue[2]!.reject(new Error('LATE_AUDIO_SESSION_BUSY'));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(controller.snapshot().isPlayingModelAudio, true);
  assert.equal(controller.snapshot().playingItemKey, 'ex-d');
  assert.equal(controller.snapshot().errorCode, '');
  assert.equal(createdPlayers[1]!.pauseCalls, 0);
  assert.deepEqual(emittedErrors, []);

  // Complete D -> enters 250ms speaker cooldown, then stop() on background/start-recording cancels cooldown
  createdPlayers[1]!.emitStatus({ didJustFinish: true, duration: 1.1 });
  assert.equal(controller.snapshot().isPlayingModelAudio, false);
  assert.equal(controller.snapshot().isSpeakerCooldown, true);
  const cooldownTimerD = timers.at(-1)!;
  assert.equal(cooldownTimerD.cancelled, false);

  // 3. Start E then immediately stop() (background / unmount / start recording) while setAudioModeAsync is pending
  controller.play({ uri: 'http://127.0.0.1:4000/audio/e.wav', itemKey: 'ex-e' });
  assert.equal(cooldownTimerD.cancelled, true);
  controller.stop();
  assert.equal(controller.snapshot().isPlayingModelAudio, false);
  assert.equal(controller.snapshot().isSpeakerCooldown, false);

  // Late resolve of E after stop() -> never creates or plays an orphan player!
  audioModeQueue[4]!.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(createdPlayers.length, 2);
  assert.equal(controller.snapshot().isPlayingModelAudio, false);
  assert.deepEqual(emittedErrors, []);

  // 4. Genuine failure on current generation F -> releases lock & surfaces warm Vietnamese playback notice
  controller.play({ uri: 'http://127.0.0.1:4000/audio/missing-404.wav', itemKey: 'ex-f' });
  audioModeQueue[5]!.reject(new Error('AUDIO_SESSION_FAILED'));
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(controller.snapshot().isPlayingModelAudio, false);
  assert.equal(controller.snapshot().isSpeakerCooldown, false);
  assert.equal(controller.snapshot().errorCode, 'AUDIO_PLAYBACK_FAILED');
  assert.deepEqual(emittedErrors, ['AUDIO_PLAYBACK_FAILED']);
  assert.equal(MOBILE_SAMPLE_PLAYBACK_ERROR_MESSAGE.includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(MOBILE_SAMPLE_PLAYBACK_ERROR_MESSAGE), []);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(MOBILE_SAMPLE_PLAYBACK_ERROR_MESSAGE), []);
});

test('RS-F3: createMobileMicPreflightController keeps idle stop() side-effect-free and cancels mid-flight permission/prepare across background or exercise switch', async () => {
  let disableModeCalls = 0;
  let enableModeCalls = 0;
  let startRecorderCalls = 0;
  let stopRecorderCalls = 0;
  let cleanupCalls = 0;
  const completedAssessments: string[] = [];
  const emittedErrors: string[] = [];

  let resolvePerm!: (granted: boolean) => void;
  let resolvePrepare!: () => void;

  const timers: { cb: () => void; cancelled: boolean }[] = [];
  const intervals: { cb: () => void; cancelled: boolean }[] = [];

  const preflight = createMobileMicPreflightController({
    durationMs: 1500,
    meterIntervalMs: 100,
    checkPermission: () =>
      new Promise<boolean>(resolve => {
        resolvePerm = resolve;
      }),
    enableRecordingMode: async () => {
      enableModeCalls += 1;
    },
    disableRecordingMode: async () => {
      disableModeCalls += 1;
    },
    prepareRecorder: () =>
      new Promise<void>(resolve => {
        resolvePrepare = resolve;
      }),
    startRecorder: () => {
      startRecorderCalls += 1;
    },
    stopRecorderIfActive: async () => {
      stopRecorderCalls += 1;
    },
    readMeteringDb: () => -24,
    cleanupTempAudio: () => {
      cleanupCalls += 1;
    },
    scheduleInterval: cb => {
      const entry = { cb, cancelled: false };
      intervals.push(entry);
      return (intervals.length - 1) as unknown as ReturnType<typeof setInterval>;
    },
    cancelInterval: handle => {
      const idx = handle as unknown as number;
      if (intervals[idx]) intervals[idx]!.cancelled = true;
    },
    scheduleTimeout: cb => {
      const entry = { cb, cancelled: false };
      timers.push(entry);
      return (timers.length - 1) as unknown as ReturnType<typeof setTimeout>;
    },
    cancelTimeout: handle => {
      const idx = handle as unknown as number;
      if (timers[idx]) timers[idx]!.cancelled = true;
    },
    onComplete: assessment => completedAssessments.push(assessment.state),
    onError: code => emittedErrors.push(code),
  });

  // 1. Exercise switch when preflight was NEVER active -> 0 disableRecordingMode calls (never races main capture.start)
  await preflight.stop();
  assert.equal(disableModeCalls, 0);
  assert.equal(stopRecorderCalls, 0);
  assert.equal(cleanupCalls, 0);

  // 2. OS permission dialog triggers AppState inactive -> stop() while checkPermission is pending
  const pending1 = preflight.start();
  assert.equal(preflight.snapshot().isActive, true);
  await preflight.stop();
  assert.equal(preflight.snapshot().isActive, false);
  assert.equal(disableModeCalls, 1);

  // User taps Allow later -> aborted before enableRecordingMode / startRecorder!
  resolvePerm(true);
  await pending1;
  assert.equal(enableModeCalls, 0);
  assert.equal(startRecorderCalls, 0);
  assert.deepEqual(completedAssessments, []);
  assert.deepEqual(emittedErrors, []);

  // 3. Exercise switch mid-prepareRecorder -> cleans up orphan prepared recorder & never starts recording or emits stale assessment
  const pending2 = preflight.start();
  resolvePerm(true);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(enableModeCalls, 1);

  await preflight.stop();
  assert.equal(preflight.snapshot().isActive, false);
  resolvePrepare();
  await pending2;
  assert.equal(startRecorderCalls, 0);
  assert.ok(cleanupCalls >= 2);
  assert.deepEqual(completedAssessments, []);

  // 4. Normal uninterrupted preflight run completes cleanly and emits assessment
  const pending3 = preflight.start();
  resolvePerm(true);
  await Promise.resolve();
  await Promise.resolve();
  resolvePrepare();
  await pending3;
  assert.equal(startRecorderCalls, 1);
  assert.equal(preflight.snapshot().isActive, true);

  intervals.at(-1)!.cb();
  timers.at(-1)!.cb();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(preflight.snapshot().isActive, false);
  assert.equal(completedAssessments.length, 1);
  assert.deepEqual(emittedErrors, []);
});

test('createMobileMicPreflightController serializes in-flight releaseRecorderAndMode on rapid stop+restart and deducts prepareRecorder latency from remaining duration (BE-STD-05, BE-STD-09, BE-STD-16)', async () => {
  const callSequence: string[] = [];
  const scheduledTimeoutsMs: number[] = [];
  let resolveStopRecorder: () => void = () => {};
  let resolvePrepare: () => void = () => {};

  const preflight = createMobileMicPreflightController({
    durationMs: 1200,
    meterIntervalMs: 100,
    checkPermission: async () => {
      callSequence.push('checkPermission');
      return true;
    },
    enableRecordingMode: async () => {
      callSequence.push('enableRecordingMode');
    },
    disableRecordingMode: async () => {
      callSequence.push('disableRecordingMode');
    },
    prepareRecorder: () => {
      callSequence.push('prepareRecorder:start');
      return new Promise<void>(resolve => {
        resolvePrepare = () => {
          callSequence.push('prepareRecorder:end');
          resolve();
        };
      });
    },
    startRecorder: () => {
      callSequence.push('startRecorder');
    },
    stopRecorderIfActive: () => {
      callSequence.push('stopRecorderIfActive:start');
      return new Promise<void>(resolve => {
        resolveStopRecorder = () => {
          callSequence.push('stopRecorderIfActive:end');
          resolve();
        };
      });
    },
    readMeteringDb: () => -20,
    cleanupTempAudio: () => {
      callSequence.push('cleanupTempAudio');
    },
    scheduleInterval: () => 1 as unknown as ReturnType<typeof setInterval>,
    cancelInterval: () => {},
    scheduleTimeout: (_cb, ms) => {
      scheduledTimeoutsMs.push(ms);
      return 1 as unknown as ReturnType<typeof setTimeout>;
    },
    cancelTimeout: () => {},
  });

  // (a) Cancel/stop while prepareRecorder() is in-flight releases recorder AND recording mode once prepare resolves
  const run1 = preflight.start();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(callSequence.includes('prepareRecorder:start'), true);

  // Initiate stop() while prepareRecorder() is still pending; stopRecorderIfActive is now pending
  const stop1 = preflight.stop();
  await Promise.resolve();
  assert.equal(callSequence.includes('stopRecorderIfActive:start'), true);

  // Rapidly start a new run BEFORE stop1's stopRecorderIfActive has finished!
  const run2 = preflight.start();
  await Promise.resolve();
  // run2 MUST wait for releasingPromise to finish before calling checkPermission / prepareRecorder again
  assert.equal(
    callSequence.filter(entry => entry === 'checkPermission').length,
    1,
    'Second start() must await in-flight releaseRecorderAndMode before checkPermission/prepareRecorder',
  );

  // Finish stop1's release and run1's orphan prepareRecorder
  resolveStopRecorder();
  await stop1;
  resolvePrepare();
  // Resolve the orphan release triggered after run1's prepareRecorder noticed !isCurrent(token)
  await Promise.resolve();
  await Promise.resolve();
  resolveStopRecorder();
  await run1;

  // Now run2 proceeds through checkPermission -> enableRecordingMode -> prepareRecorder
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(callSequence.filter(entry => entry === 'checkPermission').length, 2);

  // Resolve run2's prepareRecorder and verify remaining timeout is bounded [25, 1200]
  resolvePrepare();
  await run2;
  assert.equal(callSequence.includes('startRecorder'), true);
  assert.equal(scheduledTimeoutsMs.length, 1);
  assert.ok(scheduledTimeoutsMs[0]! >= 25 && scheduledTimeoutsMs[0]! <= 1200);
});
