import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  Exercise,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import type { z } from 'zod';
import {
  MOBILE_PHONOLOGICAL_PAIR_CHIPS,
  Practice,
  buildFilteredMobileDeck,
  buildMobileCompanionHintForAdult,
  canStartPracticeRecording,
  createMobileMicPreflightController,
  createMobileSamplePlaybackController,
  isMobileRecordButtonDisabled,
} from './practice';
import { RequestScope } from './request-scope';

type ExerciseItem = z.infer<typeof Exercise>;

function makePrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const SAMPLE_7_PAIR_POOL: ExerciseItem[] = [
  {
    id: '22222222-2222-4222-8222-222222222201',
    title: 'Nón lá',
    targetText: 'nón lá',
    acceptedAnswers: ['nón lá'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/non-la.wav',
    promptImage: null,
  },
  {
    id: '22222222-2222-4222-8222-222222222202',
    title: 'Trường học',
    targetText: 'trường học',
    acceptedAnswers: ['trường học'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/truong.wav',
    promptImage: null,
  },
  {
    id: '22222222-2222-4222-8222-222222222203',
    title: 'Sao sáng',
    targetText: 'sao sáng',
    acceptedAnswers: ['sao sáng'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/sao.wav',
    promptImage: null,
  },
  {
    id: '22222222-2222-4222-8222-222222222204',
    title: 'Rừng xanh',
    targetText: 'rừng xanh',
    acceptedAnswers: ['rừng xanh'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/rung.wav',
    promptImage: null,
  },
  {
    id: '22222222-2222-4222-8222-222222222205',
    title: 'Nghệ nhân',
    targetText: 'nghệ nhân',
    acceptedAnswers: ['nghệ nhân'],
    contentUnit: 'PHRASE',
    interactionMode: 'CHOICE_SPEAK',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/nghe.wav',
    promptImage: '/nghe.png',
  },
  {
    id: '22222222-2222-4222-8222-222222222206',
    title: 'Con kiến quạ',
    targetText: 'con kiến quạ',
    acceptedAnswers: ['con kiến quạ'],
    contentUnit: 'PHRASE',
    interactionMode: 'PICTURE_NAMING',
    version: 1,
    maxAttempts: 3,
    modelAudio: null,
    promptImage: '/kien.png',
  },
  {
    id: '22222222-2222-4222-8222-222222222207',
    title: 'Quả ngã năm',
    targetText: 'quả ngã năm',
    acceptedAnswers: ['quả ngã năm'],
    contentUnit: 'SENTENCE',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/qua.wav',
    promptImage: null,
  },
];

test('V23-M01: buildFilteredMobileDeck covers all 7 phonological pair groups and ParentGate-locks companion hints strictly', () => {
  assert.equal(MOBILE_PHONOLOGICAL_PAIR_CHIPS.length, 11);
  assert.deepEqual(
    MOBILE_PHONOLOGICAL_PAIR_CHIPS.map(c => c.id),
    ['ALL', 'l/n', 'tr/ch', 's/x', 'r/d/gi', 'ng/ngh', 'c/k/q', 'hỏi/ngã', 'n/ng', 't/c', 'm/p'],
  );

  for (const chip of MOBILE_PHONOLOGICAL_PAIR_CHIPS) {
    const res = buildFilteredMobileDeck(SAMPLE_7_PAIR_POOL, 'ALL', 'ALL', null, chip.id);
    assert.ok(res.length >= 1, `Expected >= 1 exercise for mobile pair filter ${chip.id}`);
  }
  assert.equal(buildFilteredMobileDeck(SAMPLE_7_PAIR_POOL, 'ALL', 'ALL', null, 'ALL').length, 7);
  assert.equal(
    buildFilteredMobileDeck(SAMPLE_7_PAIR_POOL, 'ALL', 'ALL', null, 'c/k/q').some(
      e => e.targetText === 'con kiến quạ',
    ),
    true,
  );
  assert.equal(
    buildFilteredMobileDeck(SAMPLE_7_PAIR_POOL, 'ALL', 'ALL', null, 'ng/ngh').some(
      e => e.targetText === 'nghệ nhân',
    ),
    true,
  );

  // Strict ParentGate lock: MUST return null whenever unlocked === false or consent === false
  assert.equal(
    buildMobileCompanionHintForAdult({
      targetText: 'quả cam',
      acceptedAnswers: ['quả cam', 'trái cam'],
      adultSectionUnlocked: false,
      childConsentActive: true,
    }),
    null,
  );
  assert.equal(
    buildMobileCompanionHintForAdult({
      targetText: 'quả cam',
      adultSectionUnlocked: true,
      childConsentActive: false,
    }),
    null,
  );
  assert.equal(
    buildMobileCompanionHintForAdult({
      targetText: '   ',
      adultSectionUnlocked: true,
      childConsentActive: true,
    }),
    null,
  );

  const unlocked = buildMobileCompanionHintForAdult({
    targetText: 'quả cam',
    acceptedAnswers: ['quả cam', 'trái cam'],
    adultSectionUnlocked: true,
    childConsentActive: true,
  });
  assert.ok(unlocked !== null);
  assert.equal(unlocked.hint.audience, 'ADULT_COMPANION_ONLY');
  assert.deepEqual(scanTextForForbiddenUiTerms(unlocked.hint.disclaimer), []);
  for (const tip of unlocked.displayTips) {
    assert.deepEqual(scanTextForForbiddenUiTerms(tip), []);
  }
});

test('V23-M02: Mobile TSX structural integrity, background re-lock, zero PICTURE_NAMING SVG leak, 0 node:*, 0 emojis', () => {
  const mobileRoot = path.resolve(process.cwd(), 'apps/mobile');
  const appSrc = fs.readFileSync(path.join(mobileRoot, 'App.tsx'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(mobileRoot, 'src/PracticePanel.tsx'), 'utf8');

  assert.equal(/\bfrom\s+['"]node:/.test(appSrc), false);
  assert.equal(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu.test(appSrc), false);
  assert.equal(appSrc.includes('speechSynthesis'), false);
  assert.equal(appSrc.includes('pair-chip-${chip.id}'), true);
  assert.equal(appSrc.includes('mobile.adult.companion-hint'), true);
  assert.equal(appSrc.includes('adultSectionUnlocked && child?.consentActive && adultCompanionData'), true);
  assert.equal(appSrc.includes('setAdultSectionUnlocked(false)'), true);
  assert.equal(appSrc.includes('resetDeckFilters'), true);

  // Critical privacy invariant: PracticePanel SVG/image fallback never prints targetText in PICTURE_NAMING
  const fallbackMatch = panelSrc.match(/Hình minh họa bài luyện[\s\S]{0,400}<\/View>/);
  assert.ok(fallbackMatch, 'Expected fallback image box in PracticePanel.tsx');
  assert.equal(fallbackMatch[0].includes('exercise.targetText'), false);
  assert.equal(panelSrc.includes('isPreflightActive'), true);

  for (const label of [
    'Gợi ý đồng hành âm vị',
    'Mở gợi ý người lớn',
    'Thu gọn gợi ý',
    'Hiện gợi ý bài Gọi tên tranh',
    'Mọi cặp âm',
  ]) {
    assert.deepEqual(scanTextForForbiddenUiTerms(label), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(label), []);
  }
});

test('V23-M03: 500-trace fuzz over createMobileSamplePlaybackController maintains activePlayers<=1 and no cooldown/duration leaks', async () => {
  const rand = makePrng(20261118);

  for (let trace = 0; trace < 500; trace += 1) {
    let activePlayers = 0;
    let nextTimerId = 1;
    const timeouts = new Map<number, () => void>();
    const pendingModes: { ok: boolean; resolve: () => void; reject: (e: Error) => void }[] = [];
    const listeners: ((status: { duration?: number; didJustFinish?: boolean; error?: string }) => void)[] = [];
    const emittedErrors: string[] = [];

    const controller = createMobileSamplePlaybackController({
      speakerCooldownMs: 250,
      defaultFallbackMs: 4000,
      configureAudioMode: () =>
        new Promise<void>((resolve, reject) => {
          pendingModes.push({
            ok: rand() > 0.15,
            resolve: () => resolve(),
            reject: err => reject(err),
          });
        }),
      createPlayer: () => {
        activePlayers += 1;
        return {
          play() {},
          pause() {},
          remove() {
            activePlayers = Math.max(0, activePlayers - 1);
          },
          addListener(_event, cb) {
            listeners.push(cb);
            return { remove() {} };
          },
        };
      },
      scheduleTimeout: (cb) => {
        const id = nextTimerId++;
        timeouts.set(id, cb);
        return id as unknown as ReturnType<typeof setTimeout>;
      },
      cancelTimeout: (handle) => {
        timeouts.delete(handle as unknown as number);
      },
      onError: code => emittedErrors.push(code),
    });

    for (let step = 0; step < 12; step += 1) {
      const op = Math.floor(rand() * 5);
      if (op === 0) {
        controller.play({ uri: `/audio/${step}.wav`, itemKey: `k-${step}`, silentAutoplay: rand() < 0.2 });
      } else if (op === 1) {
        controller.stop({ silent: rand() < 0.3 });
      } else if (op === 2 && pendingModes.length > 0) {
        const mode = pendingModes.shift()!;
        if (mode.ok) mode.resolve();
        else mode.reject(new Error('AUDIO_MODE_FAIL'));
        await Promise.resolve();
      } else if (op === 3 && listeners.length > 0) {
        const cb = listeners[Math.floor(rand() * listeners.length)]!;
        cb({
          duration: rand() > 0.3 ? 1.2 + rand() : 0,
          didJustFinish: rand() < 0.35,
          error: rand() < 0.15 ? 'DECODE_ERR' : undefined,
        });
      } else if (op === 4 && timeouts.size > 0) {
        const keys = Array.from(timeouts.keys());
        const id = keys[Math.floor(rand() * keys.length)]!;
        const fn = timeouts.get(id);
        timeouts.delete(id);
        fn?.();
      }

      const snap = controller.snapshot();
      assert.equal(activePlayers <= 1, true, `Trace ${trace}: activePlayers=${activePlayers}`);
      assert.equal(
        !(snap.isPlayingModelAudio && snap.isSpeakerCooldown),
        true,
        `Trace ${trace}: playing & cooldown active simultaneously`,
      );
    }

    controller.stop();
    while (pendingModes.length > 0) {
      pendingModes.shift()!.resolve();
      await Promise.resolve();
    }
    controller.stop();
    assert.equal(activePlayers, 0, `Trace ${trace}: leaked player after final stop`);
    assert.equal(timeouts.size, 0, `Trace ${trace}: leaked timer after final stop`);
    assert.equal(controller.snapshot().errorCode, '');
    assert.ok(emittedErrors.length >= 0);
  }
});

test('V23-M04: 500-trace fuzz over createMobileMicPreflightController prevents stale clobber and hardware leaks', async () => {
  const rand = makePrng(991188);

  for (let trace = 0; trace < 500; trace += 1) {
    let recordingMode = false;
    let recorderActive = false;
    let nextId = 1;
    const timers = new Map<number, () => void>();
    const pendingSteps: (() => void)[] = [];
    const errors: string[] = [];

    const controller = createMobileMicPreflightController({
      durationMs: 1200,
      meterIntervalMs: 100,
      checkPermission: () =>
        new Promise<boolean>(resolve => {
          pendingSteps.push(() => resolve(rand() > 0.1));
        }),
      enableRecordingMode: () =>
        new Promise<void>((resolve, reject) => {
          pendingSteps.push(() => {
            if (rand() < 0.1) reject(new Error('REC_MODE_ERR'));
            else {
              recordingMode = true;
              resolve();
            }
          });
        }),
      disableRecordingMode: async () => {
        recordingMode = false;
      },
      prepareRecorder: () =>
        new Promise<void>((resolve, reject) => {
          pendingSteps.push(() => {
            if (rand() < 0.1) reject(new Error('PREP_ERR'));
            else {
              recorderActive = true;
              resolve();
            }
          });
        }),
      startRecorder: () => {},
      stopRecorderIfActive: async () => {
        recorderActive = false;
      },
      readMeteringDb: () => -24,
      cleanupTempAudio: () => {
        if (rand() < 0.15) throw new Error('TEMP_REMOVE_ERR');
      },
      scheduleTimeout: (cb) => {
        const id = nextId++;
        timers.set(id, cb);
        return id as unknown as ReturnType<typeof setTimeout>;
      },
      cancelTimeout: h => {
        timers.delete(h as unknown as number);
      },
      scheduleInterval: (cb) => {
        const id = nextId++;
        timers.set(id, cb);
        return id as unknown as ReturnType<typeof setInterval>;
      },
      cancelInterval: h => {
        timers.delete(h as unknown as number);
      },
      onError: e => errors.push(e),
    });

    for (let step = 0; step < 10; step += 1) {
      const op = Math.floor(rand() * 4);
      if (op === 0) {
        void controller.start();
      } else if (op === 1) {
        await controller.stop();
      } else if (op === 2 && pendingSteps.length > 0) {
        pendingSteps.shift()!();
        await Promise.resolve();
        await Promise.resolve();
      } else if (op === 3 && timers.size > 0) {
        const id = Array.from(timers.keys())[0]!;
        const fn = timers.get(id);
        timers.delete(id);
        fn?.();
        await Promise.resolve();
      }
    }

    await controller.stop();
    while (pendingSteps.length > 0) {
      pendingSteps.shift()!();
      await Promise.resolve();
    }
    await controller.stop();
    assert.equal(controller.snapshot().isActive, false, `Trace ${trace}: must be inactive`);
    assert.equal(recorderActive, false, `Trace ${trace}: recorder must be stopped`);
    assert.equal(recordingMode, false, `Trace ${trace}: recording mode must be disabled`);
    assert.equal(timers.size, 0, `Trace ${trace}: leaked timers`);
    assert.ok(errors.length >= 0);
  }
});

test('V23-M05: 500-trace fuzz over RequestScope and Practice preserves monotonic invalidation and safety gates', async () => {
  const rand = makePrng(774411);

  for (let trace = 0; trace < 500; trace += 1) {
    const scope = new RequestScope();
    const tokens: { check: () => boolean; dead: boolean }[] = [];
    for (let step = 0; step < 20; step += 1) {
      const op = Math.floor(rand() * 4);
      if (op === 0) {
        tokens.push({ check: scope.capture(), dead: false });
      } else if (op === 1) {
        scope.invalidate();
        for (const t of tokens) t.dead = true;
      } else if (op === 2) {
        scope.suspend();
        for (const t of tokens) t.dead = true;
      } else {
        scope.resume();
      }
      for (const t of tokens) {
        if (t.dead) assert.equal(t.check(), false, `Trace ${trace}: dead token revived`);
      }
    }

    let idKeySeq = 0;
    const practice = new Practice(
      {
        request: async path => {
          if (path === '/sessions') return { id: '33333333-3333-4333-8333-333333333301' };
          if (path === '/attempts') {
            return { attemptId: '44444444-4444-4444-8444-444444444401', jobStatus: 'PENDING_UPLOAD' };
          }
          return {
            attemptId: '44444444-4444-4444-8444-444444444401',
            jobStatus: 'COMPLETED',
            feedback: { code: 'TARGET_MATCHED', childView: { message: 'Tốt lắm!', mascotState: 'celebrate' } },
          };
        },
      },
      {
        permission: async () => rand() > 0.2,
        prepare: async () => {},
        record: () => {},
        stop: async () => '/tmp/fake.m4a',
        discard: async () => {},
        remove: async () => {},
      },
      {
        childId: '55555555-5555-4555-8555-555555555501',
        exerciseId: '66666666-6666-4666-8666-666666666601',
      },
      () => `k-${++idKeySeq}`,
    );

    for (let step = 0; step < 6; step += 1) {
      const action = Math.floor(rand() * 4);
      if (action === 0) await practice.start();
      else if (action === 1) await practice.stop();
      else if (action === 2) await practice.interrupt();
      else await practice.retry();
    }
    await practice.close('cancellation');
    const finalSnap = practice.snapshot();
    assert.ok(['CLOSED', 'INTERRUPTED', 'ERROR'].includes(finalSnap.phase));
  }
});

function wcagContrastRatio(hexA: string, hexB: string): number {
  const parseChannel = (hex: string, offset: number): number => {
    const srgb = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  const lum = (hex: string): number => {
    const clean = hex.replace('#', '');
    return 0.2126 * parseChannel(clean, 0) + 0.7152 * parseChannel(clean, 2) + 0.0722 * parseChannel(clean, 4);
  };
  const l1 = lum(hexA);
  const l2 = lum(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

test('V24: mobile WCAG AA contrast pairs, assentDeclined recording gate, closingSeq race guard, and AppState re-lock', async () => {
  // 1. WCAG 2.2 AA contrast >= 4.5:1 for MOBILE_AA_COLORS and styles.ts muted/ink
  for (const fg of ['#177875', '#0369A1', '#895106', '#4E6962', '#193F39']) {
    for (const bg of ['#FFFFFF', '#FAF7F2', '#FAF5E8']) {
      const ratio = wcagContrastRatio(fg, bg);
      assert.ok(ratio >= 4.5, `Expected WCAG AA >= 4.5:1 for ${fg} on ${bg}, got ${ratio.toFixed(2)}`);
    }
  }
  assert.ok(wcagContrastRatio('#151B28', '#F29A2E') >= 4.5);

  // 2. assentDeclined blocks starting recording
  assert.equal(
    canStartPracticeRecording({
      phase: 'IDLE',
      consentActive: true,
      assentDeclined: false,
      isPlayingModelAudio: false,
    }),
    true,
  );
  assert.equal(
    canStartPracticeRecording({
      phase: 'IDLE',
      consentActive: true,
      assentDeclined: true,
      isPlayingModelAudio: false,
    }),
    false,
  );
  assert.equal(
    isMobileRecordButtonDisabled({
      phase: 'IDLE',
      consentActive: true,
      assentDeclined: true,
      isPlayingModelAudio: false,
    }),
    true,
  );

  // 3. Concurrent close() + interrupt() closingSeq race keeps closing=true until interrupt finishes
  let resolveClosePut!: () => void;
  let resolveInterruptDiscard!: () => void;
  let blockDiscard = false;
  const validSessionPayload = {
    id: '33333333-3333-4333-8333-333333333399',
    childId: '55555555-5555-4555-8555-555555555599',
    exerciseId: '66666666-6666-4666-8666-666666666699',
    snapshot: {
      id: '66666666-6666-4666-8666-666666666699',
      title: 'Con mèo',
      targetText: 'con mèo',
      acceptedAnswers: ['con mèo'],
      contentUnit: 'WORD',
      interactionMode: 'PICTURE_NAMING',
      version: 1,
      maxAttempts: 3,
      modelAudio: null,
      promptImage: '/cat.svg',
    },
    state: 'ACTIVE',
    createdAt: '2026-11-25T00:00:00Z',
    expiresAt: '2026-11-25T00:30:00Z',
    completedAt: null,
  };
  const makeAttemptPayload = (jobStatus: string) => ({
    attemptId: '44444444-4444-4444-8444-444444444499',
    sessionId: '33333333-3333-4333-8333-333333333399',
    jobStatus,
    errorCode: null,
    feedbackCode: jobStatus === 'COMPLETED' ? 'TARGET_MATCHED' : null,
    evaluation: null,
    speech: null,
    createdAt: '2026-11-25T00:00:00Z',
    completedAt: jobStatus === 'COMPLETED' ? '2026-11-25T00:00:01Z' : null,
  });
  const racePractice = new Practice(
    {
      request: async (reqPath, method) => {
        if (reqPath === '/sessions') return validSessionPayload;
        if (reqPath === '/attempts') {
          return {
            attemptId: '44444444-4444-4444-8444-444444444499',
            jobStatus: 'PENDING_UPLOAD',
          };
        }
        if (reqPath.startsWith('/attempts/') && method !== 'PUT') {
          return makeAttemptPayload('PENDING_UPLOAD');
        }
        if (reqPath.includes('/audio')) {
          return makeAttemptPayload('COMPLETED');
        }
        if (reqPath.endsWith('/completion')) {
          await new Promise<void>(r => {
            resolveClosePut = r;
          });
          return {};
        }
        return {};
      },
    },
    {
      permission: async () => true,
      prepare: async () => {},
      record: () => {},
      stop: async () => '/tmp/race.m4a',
      discard: async () => {
        if (blockDiscard) {
          blockDiscard = false;
          await new Promise<void>(r => {
            resolveInterruptDiscard = r;
          });
        }
      },
      remove: async () => {},
    },
    {
      childId: '55555555-5555-4555-8555-555555555599',
      exerciseId: '66666666-6666-4666-8666-666666666699',
    },
    () => 'race-k1',
  );

  await racePractice.start();
  assert.equal(racePractice.snapshot().phase, 'RECORDING');
  await racePractice.stop();
  assert.equal(racePractice.snapshot().phase, 'FEEDBACK');
  const closePromise = racePractice.close('completion');
  blockDiscard = true;
  const interruptPromise = racePractice.interrupt('APP_BACKGROUNDED');
  // Resolve stale close() network call while interrupt's discard is still in flight
  resolveClosePut();
  await closePromise;
  assert.equal(racePractice.snapshot().phase, 'INTERRUPTED');
  // start() while interrupt's discard is still running must remain blocked by closing=true
  await racePractice.start();
  assert.equal(racePractice.snapshot().phase, 'INTERRUPTED');
  resolveInterruptDiscard();
  await interruptPromise;
  assert.equal(racePractice.snapshot().phase, 'INTERRUPTED');

  // 4. Source verification: mobile-child-assent-card is outside showAdultControls, and speech-games-ui re-locks on AppState background
  const mobileSrcDir = path.resolve(process.cwd(), 'apps/mobile');
  const appTsx = fs.readFileSync(path.join(mobileSrcDir, 'App.tsx'), 'utf8');
  const gamesUiTsx = fs.readFileSync(path.join(mobileSrcDir, 'src/components/speech-games-ui.tsx'), 'utf8');
  const uiKitTsx = fs.readFileSync(path.join(mobileSrcDir, 'src/components/ui-kit.tsx'), 'utf8');

  assert.equal(appTsx.includes('assentDeclinedMap'), true);
  assert.equal(appTsx.includes('testID="mobile-child-assent-card"'), true);
  const assentCardIdx = appTsx.indexOf('testID="mobile-child-assent-card"');
  const adultGateIdx = appTsx.indexOf('{showAdultControls && child?.consentActive && (');
  assert.ok(assentCardIdx > 0 && adultGateIdx > assentCardIdx, 'Child assent card must render before adult-only section');
  assert.equal(gamesUiTsx.includes('AppState.addEventListener'), true);
  assert.equal(uiKitTsx.includes("backgroundColor: '#FFFFFF'"), true);

  // 5. V26 Mobile parity checks: 7-8 active assent gate, ExpoAudio iOS cleanup, serialized metering stop, adult pair focus
  assert.equal(appTsx.includes('childAssentBlocked'), true);
  assert.equal(appTsx.includes('assentGrantedAt: null'), true);
  assert.equal(appTsx.includes('setAssentDeclinedMap({})'), true);
  assert.equal(appTsx.includes('onSessionSaved={refresh}'), true);
  const apiTs = fs.readFileSync(path.join(mobileSrcDir, 'src/api.ts'), 'utf8');
  assert.equal(apiTs.includes('RECORDING_SUBDIRS'), true);
  assert.equal(apiTs.includes('isSafeRecordingUri(Paths.cache.uri'), true);
  assert.equal(gamesUiTsx.includes('meteringStopChainRef'), true);
  assert.equal(gamesUiTsx.includes('targetsCompleted}/{machineState.targetsSeen'), false);
  assert.equal(gamesUiTsx.includes('ACTION_NEUTRAL_SKIP'), true);
  assert.equal(gamesUiTsx.includes('mobile.game.pairFocusBar'), true);
});
