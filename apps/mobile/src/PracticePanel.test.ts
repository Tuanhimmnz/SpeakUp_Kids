import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  AttemptResponse,
  Exercise,
  mapErrorCodeToVietnameseMessage,
  mapFeedbackToChildView,
  sanitizeObservedTranscriptForCompanion,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import type { z } from 'zod';
import { shouldHideMobileExerciseTargetText, shouldHideTargetTextInChildMode } from './components/ui-kit-logic';
import { hasMobileMessage, message as mobileMessage } from './messages';
import {
  buildMobileChoiceSpeakOptions,
  canStartPracticeRecording,
  computeMobileShowableAiScore,
  dbfsSamplesToMicPreflight,
  friendlyPracticePhaseLabel,
  generateClientUUID,
  isMobileRecordButtonDisabled,
  resolveMobileAssetUrl,
  resolveMobileRecordButtonLabel,
  resolvePracticeChildPrompt,
  resolvePracticeHeaderTitle,
  type PracticePhase,
} from './practice';

type ExerciseItem = z.infer<typeof Exercise>;
type AttemptResult = z.infer<typeof AttemptResponse>;

const PICTURE_NAMING_EXERCISE: ExerciseItem = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Gọi tên bạn mèo',
  targetText: 'bạn mèo',
  acceptedAnswers: ['bạn mèo', 'con mèo'],
  contentUnit: 'WORD',
  interactionMode: 'PICTURE_NAMING',
  version: 1,
  maxAttempts: 3,
  modelAudio: null,
  promptImage: '/cat.svg',
};

const LISTEN_REPEAT_EXERCISE: ExerciseItem = {
  id: '22222222-2222-4222-8222-222222222222',
  title: 'Áo ấm mùa đông',
  targetText: 'áo ấm',
  acceptedAnswers: ['áo ấm'],
  contentUnit: 'WORD',
  interactionMode: 'LISTEN_REPEAT',
  version: 1,
  maxAttempts: 3,
  modelAudio: '/audio/curated-vi/ao-am.wav',
  promptImage: '/illustrations/items/ao-am.svg',
};

const CHOICE_SPEAK_EXERCISE: ExerciseItem = {
  id: '55555555-5555-4555-8555-555555555555',
  title: 'Chọn hình quả bóng',
  targetText: 'quả bóng',
  acceptedAnswers: ['quả bóng', 'con mèo'],
  contentUnit: 'WORD',
  interactionMode: 'CHOICE_SPEAK',
  version: 1,
  maxAttempts: 3,
  modelAudio: '/audio/curated-vi/qua-bong.wav',
  promptImage: '/illustrations/items/qua-bong.png',
};

function makeAttemptResult(overrides: Partial<AttemptResult>): AttemptResult {
  return {
    attemptId: '33333333-3333-4333-8333-333333333333',
    sessionId: '44444444-4444-4444-8444-444444444444',
    jobStatus: 'COMPLETED',
    errorCode: null,
    feedbackCode: 'TARGET_MATCHED',
    evaluation: {
      ruleVersion: 'transcript-exact-v1',
      calibrated: false,
      transcript: 'canary-raw-transcript-do-not-render',
      normalizedTranscript: 'canary raw transcript do not render',
      recognitionConfidence: null,
      feedbackCode: 'TARGET_MATCHED',
      eligible: true,
    },
    speech: {
      schemaVersion: 1,
      transcript: 'canary-raw-transcript-do-not-render',
      recognitionConfidence: null,
      confidenceKind: null,
      quality: {
        durationSeconds: 1.5,
        rms: 0.08,
        clippingRatio: 0,
        speechDetected: true,
        code: 'OK',
      },
      provenance: {
        provider: 'faster-whisper',
        model: 'tiny',
        revision: 'd90ca5fe260221311c53c58e660288d3deb8d356',
        engine: 'faster-whisper/1.1.0',
        preprocessingVersion:
          'decode-mono16k-quality-v2;gain=peak-limited;vad-gate=silero-v1;fallback=off',
        language: 'vi',
        promptUsed: false,
      },
      latencyMs: 120,
      rawSignals: {},
    },
    createdAt: '2026-10-28T00:00:00.000Z',
    completedAt: '2026-10-28T00:00:02.000Z',
    ...overrides,
  };
}

function buildSurfaceStrings(options: {
  exercise?: ExerciseItem;
  phase: PracticePhase;
  error?: string;
  result?: AttemptResult | null;
  isPlayingModelAudio?: boolean;
  isSpeakerCooldown?: boolean;
}): string[] {
  const ex = options.exercise ?? PICTURE_NAMING_EXERCISE;
  const hideTarget = shouldHideMobileExerciseTargetText(
    ex.interactionMode,
    '4-6',
    Boolean(ex.promptImage),
  );
  const strings: string[] = [
    friendlyPracticePhaseLabel(options.phase),
    resolvePracticeHeaderTitle(ex),
    resolvePracticeChildPrompt(ex, options.phase, options.result ?? null),
    resolveMobileRecordButtonLabel(
      options.phase,
      options.isPlayingModelAudio ?? false,
      options.isSpeakerCooldown ?? false,
    ),
  ];
  if (ex.interactionMode === 'LISTEN_REPEAT' && !hideTarget) {
    strings.push(ex.targetText);
  }
  if (ex.interactionMode === 'CHOICE_SPEAK') {
    strings.push(...buildMobileChoiceSpeakOptions(ex));
  }
  if (options.error) {
    strings.push(
      hasMobileMessage(options.error)
        ? mobileMessage(options.error)
        : mapErrorCodeToVietnameseMessage(options.error),
    );
  }
  return strings;
}

test('SP-W01: PICTURE_NAMING hides targetText/title while LISTEN_REPEAT and CHOICE_SPEAK expose mode-appropriate prompts and asset URLs', () => {
  for (const preFeedbackPhase of [
    'IDLE',
    'PREPARING',
    'RECORDING',
    'UPLOADING',
    'WAITING',
  ] as const) {
    const rendered = buildSurfaceStrings({
      exercise: PICTURE_NAMING_EXERCISE,
      phase: preFeedbackPhase,
      result: null,
      });
    const fullText = rendered.join(' | ');

    assert.equal(
      fullText.includes(PICTURE_NAMING_EXERCISE.targetText),
      false,
      `Phase ${preFeedbackPhase} leaked targetText: ${fullText}`,
    );
    assert.equal(
      fullText.includes(PICTURE_NAMING_EXERCISE.title),
      false,
      `Phase ${preFeedbackPhase} leaked exercise.title: ${fullText}`,
    );
    assert.equal(
      fullText.toLowerCase().includes('mèo'),
      false,
      `Phase ${preFeedbackPhase} leaked answer word 'mèo': ${fullText}`,
    );
  }

  assert.equal(shouldHideTargetTextInChildMode('PICTURE_NAMING'), true);
  assert.equal(resolvePracticeHeaderTitle(PICTURE_NAMING_EXERCISE), 'Hình đố vui');
  assert.equal(resolvePracticeHeaderTitle(LISTEN_REPEAT_EXERCISE), 'Áo ấm mùa đông');
  assert.equal(resolvePracticeHeaderTitle(CHOICE_SPEAK_EXERCISE), 'Chọn từ và nói cùng mình');

  const idlePic = buildSurfaceStrings({ exercise: PICTURE_NAMING_EXERCISE, phase: 'IDLE' }).join(
    ' | ',
  );
  assert.equal(idlePic.includes('Nhìn hình và gọi tên nhé!'), true);

  const idleListen = buildSurfaceStrings({
    exercise: LISTEN_REPEAT_EXERCISE,
    phase: 'IDLE',
  }).join(' | ');
  assert.equal(idleListen.includes('Nghe mẫu trước rồi nói lại cùng mình nhé'), true);
  assert.equal(idleListen.includes('áo ấm'), true);

  const choiceOptions = buildMobileChoiceSpeakOptions(CHOICE_SPEAK_EXERCISE);
  assert.equal(choiceOptions.length, 2);
  assert.equal(choiceOptions.includes('quả bóng'), true);
  assert.equal(choiceOptions.includes('con mèo'), true);
  assert.deepEqual(choiceOptions, buildMobileChoiceSpeakOptions(CHOICE_SPEAK_EXERCISE));

  // Single-acceptedAnswer CHOICE_SPEAK must never invent unaccepted companion distractors
  const singleAcceptedOptions = buildMobileChoiceSpeakOptions({
    id: '55555555-5555-4555-8555-555555555556',
    targetText: 'quả bóng',
    acceptedAnswers: ['quả bóng'],
  });
  assert.deepEqual(singleAcceptedOptions, ['quả bóng']);

  assert.equal(
    resolveMobileAssetUrl('/audio/curated-vi/ao-am.wav', 'http://127.0.0.1:4000/v1'),
    'http://127.0.0.1:4000/audio/curated-vi/ao-am.wav',
  );
  assert.equal(
    resolveMobileAssetUrl('/illustrations/items/bach-tuoc.svg', 'http://127.0.0.1:4000/v1', 'android'),
    'http://127.0.0.1:4000/illustrations/items/bach-tuoc.png',
  );
  assert.equal(
    resolveMobileAssetUrl('/illustrations/items/bach-tuoc.svg', 'http://127.0.0.1:4000/v1', 'ios'),
    'http://127.0.0.1:4000/illustrations/items/bach-tuoc.png',
  );
  assert.equal(
    resolveMobileAssetUrl('/illustrations/items/bach-tuoc.svg', 'http://127.0.0.1:4000/v1', 'web'),
    'http://127.0.0.1:4000/illustrations/items/bach-tuoc.svg',
  );
  assert.equal(
    resolveMobileAssetUrl('/cat.svg', 'http://127.0.0.1:4000/v1', 'android'),
    'http://127.0.0.1:4000/cat.svg',
  );
  assert.equal(
    resolveMobileAssetUrl('https://cdn.example.test/cat.png', 'http://127.0.0.1:4000/v1'),
    'https://cdn.example.test/cat.png',
  );
  assert.equal(resolveMobileAssetUrl(null, 'http://127.0.0.1:4000/v1'), null);

  // V10R2-03: Classifier-aware CHOICE_SPEAK options extract genuine acceptedAnswers choices
  const curatedDogCatOptions = buildMobileChoiceSpeakOptions({
    id: '00000000-0000-4000-8800-000000000096',
    targetText: 'con chó',
    acceptedAnswers: ['con chó', 'chó', 'mèo', 'con mèo'],
    });
  assert.equal(curatedDogCatOptions.length, 2);
  assert.equal(curatedDogCatOptions.includes('con chó'), true);
  assert.equal(curatedDogCatOptions.includes('con mèo'), true);

  const curatedBreadMilkOptions = buildMobileChoiceSpeakOptions({
    id: '00000000-0000-4000-8800-000000000098',
    targetText: 'bánh mì',
    acceptedAnswers: ['bánh mì', 'ổ bánh mì', 'cốc sữa', 'ly sữa', 'sữa'],
    });
  assert.equal(curatedBreadMilkOptions.length, 2);
  assert.equal(curatedBreadMilkOptions.includes('bánh mì'), true);
  assert.equal(curatedBreadMilkOptions.includes('cốc sữa'), true);
});

test('SP-W01 (R-11) & F-05: Record button locks during modelAudio playback/preflight and displays zero elapsed seconds while recording', () => {
  // R-11 playback & preflight locks
  assert.equal(
    canStartPracticeRecording({
      phase: 'IDLE',
      consentActive: true,
      isPlayingModelAudio: true,
    }),
    false,
  );
  assert.equal(
    isMobileRecordButtonDisabled({
      phase: 'IDLE',
      consentActive: true,
      isPlayingModelAudio: true,
    }),
    true,
  );
  assert.equal(
    isMobileRecordButtonDisabled({
      phase: 'IDLE',
      consentActive: true,
      isPlayingModelAudio: false,
      isSpeakerCooldown: true,
    }),
    true,
  );
  assert.equal(
    isMobileRecordButtonDisabled({
      phase: 'IDLE',
      consentActive: true,
      isPlayingModelAudio: false,
      isPreflightActive: true,
    }),
    true,
  );
  assert.equal(
    isMobileRecordButtonDisabled({
      phase: 'IDLE',
      consentActive: false,
      isPlayingModelAudio: false,
    }),
    true,
  );
  assert.equal(
    isMobileRecordButtonDisabled({
      phase: 'IDLE',
      consentActive: true,
      isPlayingModelAudio: false,
    }),
    false,
  );
  // While RECORDING, tapping stops recording so button must remain enabled
  assert.equal(
    isMobileRecordButtonDisabled({
      phase: 'RECORDING',
      consentActive: true,
      isPlayingModelAudio: false,
    }),
    false,
  );

  // F-05: zero elapsed seconds on child record button
  const recordingLabel = resolveMobileRecordButtonLabel('RECORDING', false, false);
  assert.equal(recordingLabel, 'Đang nghe · Bấm để dừng');
  assert.equal(/\d/.test(recordingLabel), false, 'Recording label must contain zero elapsed digits');
  assert.equal(resolveMobileRecordButtonLabel('IDLE', true, false), 'Đang phát mẫu…');
  assert.equal(resolveMobileRecordButtonLabel('IDLE', false, false), 'Bắt đầu ghi âm');
});

test('SP-W03: dbfsSamplesToMicPreflight classifies IDLE, TOO_QUIET, READY, and TOO_LOUD with purely technical device guidance', () => {
  const idle = dbfsSamplesToMicPreflight([]);
  assert.equal(idle.state, 'IDLE');

  const quiet = dbfsSamplesToMicPreflight([-52, -50, -49, -51]);
  assert.equal(quiet.state, 'TOO_QUIET');

  const ready = dbfsSamplesToMicPreflight([-22, -18, -16, -20]);
  assert.equal(ready.state, 'READY');

  const loud = dbfsSamplesToMicPreflight([-2, -0.5, -0.2, -1]);
  assert.equal(loud.state, 'TOO_LOUD');

  for (const item of [idle, quiet, ready, loud]) {
    assert.deepEqual(scanTextForForbiddenUiTerms(`${item.label} ${item.hint}`), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(`${item.label} ${item.hint}`), []);
  }
});

test('TARGET_MATCHED and NOT_MATCHED render identical neutral child feedback and never expose raw ASR transcript', () => {
  const matchedResult = makeAttemptResult({
    jobStatus: 'COMPLETED',
    feedbackCode: 'TARGET_MATCHED',
    });
  const notMatchedResult = makeAttemptResult({
    jobStatus: 'COMPLETED',
    feedbackCode: 'NOT_MATCHED',
    evaluation: {
      ruleVersion: 'transcript-exact-v1',
      calibrated: false,
      transcript: 'con cún',
      normalizedTranscript: 'con cún',
      recognitionConfidence: null,
      feedbackCode: 'NOT_MATCHED',
      eligible: true,
    },
    });

  const matchedStrings = buildSurfaceStrings({
    exercise: PICTURE_NAMING_EXERCISE,
    phase: 'FEEDBACK',
    result: matchedResult,
    });
  const notMatchedStrings = buildSurfaceStrings({
    exercise: PICTURE_NAMING_EXERCISE,
    phase: 'FEEDBACK',
    result: notMatchedResult,
    });

  assert.deepEqual(
    matchedStrings,
    notMatchedStrings,
    'Child surface must be 100% identical between TARGET_MATCHED and NOT_MATCHED',
  );
  assert.equal(matchedStrings.includes(mapFeedbackToChildView('TARGET_MATCHED').text), true);
  assert.equal(matchedStrings.join(' ').includes('canary-raw-transcript-do-not-render'), false);
  assert.equal(notMatchedStrings.join(' ').includes('con cún'), false);
});

test('all child UI states pass scanTextForForbiddenUiTerms & scanChildSurfaceTextForForbiddenTerms with 0 violations, contain no %, and expose no raw technical codes', () => {
  const scenarios: {
    name: string;
    phase: PracticePhase;
    error?: string;
    result?: AttemptResult | null;
    exercise?: ExerciseItem;
  }[] = [
    { name: 'IDLE (PICTURE_NAMING)', phase: 'IDLE', exercise: PICTURE_NAMING_EXERCISE },
    { name: 'IDLE (LISTEN_REPEAT)', phase: 'IDLE', exercise: LISTEN_REPEAT_EXERCISE },
    { name: 'IDLE (CHOICE_SPEAK)', phase: 'IDLE', exercise: CHOICE_SPEAK_EXERCISE },
    { name: 'PREPARING', phase: 'PREPARING' },
    { name: 'RECORDING', phase: 'RECORDING' },
    { name: 'UPLOADING', phase: 'UPLOADING' },
    { name: 'WAITING', phase: 'WAITING' },
    {
      name: 'TARGET_MATCHED',
      phase: 'FEEDBACK',
      result: makeAttemptResult({ jobStatus: 'COMPLETED', feedbackCode: 'TARGET_MATCHED' }),
    },
    {
      name: 'NOT_MATCHED',
      phase: 'FEEDBACK',
      result: makeAttemptResult({ jobStatus: 'COMPLETED', feedbackCode: 'NOT_MATCHED' }),
    },
    {
      name: 'NEEDS_REVIEW',
      phase: 'FEEDBACK',
      result: makeAttemptResult({ jobStatus: 'COMPLETED', feedbackCode: 'NEEDS_REVIEW' }),
    },
    {
      name: 'RECORD_AGAIN',
      phase: 'FEEDBACK',
      result: makeAttemptResult({
        jobStatus: 'REJECTED',
        feedbackCode: 'RECORD_AGAIN',
        errorCode: null,
        evaluation: null,
      }),
    },
    {
      name: 'TECHNICAL_ERROR',
      phase: 'FEEDBACK',
      result: makeAttemptResult({
        jobStatus: 'FAILED',
        feedbackCode: 'TECHNICAL_ERROR',
        errorCode: 'SPEECH_SERVICE_UNAVAILABLE',
        evaluation: null,
        speech: null,
      }),
    },
    {
      name: 'NO_SPEECH',
      phase: 'FEEDBACK',
      result: makeAttemptResult({
        jobStatus: 'REJECTED',
        feedbackCode: 'RECORD_AGAIN',
        errorCode: 'NO_SPEECH',
        evaluation: null,
      }),
    },
    {
      name: 'ASR_NO_TRANSCRIPT',
      phase: 'FEEDBACK',
      result: makeAttemptResult({
        jobStatus: 'REJECTED',
        feedbackCode: 'RECORD_AGAIN',
        errorCode: 'ASR_NO_TRANSCRIPT',
        evaluation: null,
      }),
    },
    {
      name: 'TOO_QUIET',
      phase: 'FEEDBACK',
      result: makeAttemptResult({
        jobStatus: 'REJECTED',
        feedbackCode: 'RECORD_AGAIN',
        errorCode: 'TOO_QUIET',
        evaluation: null,
      }),
    },
    {
      name: 'CLIPPED',
      phase: 'FEEDBACK',
      result: makeAttemptResult({
        jobStatus: 'REJECTED',
        feedbackCode: 'RECORD_AGAIN',
        errorCode: 'CLIPPED',
        evaluation: null,
      }),
    },
    { name: 'ERROR (MIC_PERMISSION_DENIED)', phase: 'ERROR', error: 'MIC_PERMISSION_DENIED' },
    { name: 'ERROR (UNKNOWN_RAW_CODE)', phase: 'ERROR', error: 'RECORDER_ERROR' },
    { name: 'INTERRUPTED', phase: 'INTERRUPTED', error: 'APP_BACKGROUNDED' },
    { name: 'CLOSED', phase: 'CLOSED' },
  ];

  const rawTechnicalTokens = [
    'IDLE',
    'PREPARING',
    'RECORDING',
    'UPLOADING',
    'WAITING',
    'FEEDBACK',
    'COMPLETED',
    'REJECTED',
    'FAILED',
    'TIMED_OUT',
    'NO_SPEECH',
    'ASR_NO_TRANSCRIPT',
    'TOO_QUIET',
    'CLIPPED',
    'MIC_PERMISSION_DENIED',
    'RECORDER_ERROR',
    'SPEECH_SERVICE_UNAVAILABLE',
  ];

  for (const scenario of scenarios) {
    const strings = buildSurfaceStrings(scenario);
    assert.ok(strings.length > 0, `Scenario ${scenario.name} produced empty output`);

    for (const text of strings) {
      const violations = scanTextForForbiddenUiTerms(text);
      assert.deepEqual(
        violations,
        [],
        `Scenario ${scenario.name} string "${text}" triggered forbidden UI rules: ${violations.join(', ')}`,
      );
      const childViolations = scanChildSurfaceTextForForbiddenTerms(text);
      assert.deepEqual(
        childViolations,
        [],
        `Scenario ${scenario.name} string "${text}" triggered child-surface forbidden terms: ${childViolations.join(', ')}`,
      );
      assert.equal(
        text.includes('%'),
        false,
        `Scenario ${scenario.name} string "${text}" must not contain '%'`,
      );
    }

    const joined = strings.join(' | ');
    for (const rawCode of rawTechnicalTokens) {
      assert.equal(
        joined.includes(rawCode),
        false,
        `Scenario ${scenario.name} leaked raw technical token "${rawCode}" in child view: ${joined}`,
      );
    }
  }

  assert.ok(
    resolvePracticeChildPrompt(
      PICTURE_NAMING_EXERCISE,
      'FEEDBACK',
      makeAttemptResult({
        jobStatus: 'REJECTED',
        feedbackCode: 'RECORD_AGAIN',
        errorCode: 'TOO_QUIET',
      }),
    ).includes(mapFeedbackToChildView('RECORD_AGAIN').text),
  );
});

test('generateClientUUID returns valid RFC 4122 v4 UUIDs across Web Crypto and JS fallback paths', () => {
  const uuidV4Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  const nativeOrWebUuid = generateClientUUID();
  assert.match(nativeOrWebUuid, uuidV4Pattern);

  const getRandomValuesUuid = generateClientUUID({
    getRandomValues(bytes) {
      bytes.fill(0xff);
      return bytes;
    },
    });
  assert.match(getRandomValuesUuid, uuidV4Pattern);
  assert.equal(getRandomValuesUuid, 'ffffffff-ffff-4fff-bfff-ffffffffffff');

  const mathRandomUuidA = generateClientUUID(null);
  const mathRandomUuidB = generateClientUUID(null);
  assert.match(mathRandomUuidA, uuidV4Pattern);
  assert.match(mathRandomUuidB, uuidV4Pattern);
  assert.notEqual(mathRandomUuidA, mathRandomUuidB);
});

test('F-04, F-16 & Metro bundle safety: mobile runtime files contain zero node:* imports, zero try/require RN mocks, zero dead resolvePracticeModeEyebrow, and zero forbidden UI terms', () => {
  const mobileRoot = existsSync(resolve('apps/mobile/App.tsx'))
    ? resolve('apps/mobile')
    : resolve('.');
  const runtimeFiles: string[] = [join(mobileRoot, 'App.tsx')];

  function collectMobileRuntimeFiles(dirPath: string): void {
    for (const entry of readdirSync(dirPath)) {
      const fullPath = join(dirPath, entry);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        collectMobileRuntimeFiles(fullPath);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(entry)) continue;
      if (/\.test\.(ts|tsx)$/.test(entry)) continue;
      runtimeFiles.push(fullPath);
    }
  }

  collectMobileRuntimeFiles(join(mobileRoot, 'src'));
  assert.ok(runtimeFiles.length >= 8, 'Expected to scan mobile runtime source files');

  const nodeBuiltinImportPattern = /(?:require\s*\(\s*|from\s+)['"]node:/;
  const silentDynamicRequirePattern =
    /try\s*\{[\s\S]{0,160}?require\s*\(\s*['"](?:react-native|expo-audio|expo-crypto|\.\/api|\.\/styles|\.\/ui)['"]\s*\)/;

  for (const filePath of runtimeFiles) {
    const content = readFileSync(filePath, 'utf8');
    const rel = relative(mobileRoot, filePath);
    assert.equal(
      nodeBuiltinImportPattern.test(content),
      false,
      `Metro bundler blocker: ${rel} must not import or require node:* core modules`,
    );
    assert.equal(
      silentDynamicRequirePattern.test(content),
      false,
      `F-04 violation: ${rel} must use clean static imports instead of try/require mocks`,
    );
    assert.equal(
      content.includes('resolvePracticeModeEyebrow'),
      false,
      `F-16 violation: dead resolvePracticeModeEyebrow found in ${rel}`,
    );
  }

  for (const guardedRel of [
    'App.tsx',
    'src/PracticePanel.tsx',
    'src/practice.ts',
    'src/messages.ts',
    'src/components/ui-kit.tsx',
    'src/components/ui-kit-logic.ts',
    'src/components/speech-games-ui.tsx',
    'src/components/speech-games-logic.ts',
  ]) {
    const source = readFileSync(join(mobileRoot, guardedRel), 'utf8');
    const violations = scanTextForForbiddenUiTerms(source);
    assert.deepEqual(
      violations,
      [],
      `${guardedRel} contains forbidden UI terms: ${violations.join(', ')}`,
    );
  }

  const appSource = readFileSync(join(mobileRoot, 'App.tsx'), 'utf8');
  assert.equal(appSource.includes('/game-sessions/summary'), false);
  assert.equal(appSource.includes('/game-summary'), true);
  assert.equal(appSource.includes('OtpCodeInput'), true);
});

test('V29 Mobile Parent Click-to-Grade Parity: computeMobileShowableAiScore and sanitizeObservedTranscriptForCompanion match Web 10-point rubric with zero forbidden terms', () => {
  const exactScore = computeMobileShowableAiScore(
    LISTEN_REPEAT_EXERCISE,
    makeAttemptResult({
      jobStatus: 'COMPLETED',
      feedbackCode: 'TARGET_MATCHED',
      speech: {
        ...makeAttemptResult({}).speech!,
        transcript: 'áo ấm',
      },
    }),
  );
  assert.equal(exactScore.pointsOutOf10, 10);
  assert.equal(exactScore.starsOutOf5, 5);
  assert.equal(exactScore.scoreLabel, '10/10 điểm · 5/5 Sao');

  const toneNearScore = computeMobileShowableAiScore(
    LISTEN_REPEAT_EXERCISE,
    makeAttemptResult({
      jobStatus: 'COMPLETED',
      feedbackCode: 'NEEDS_REVIEW',
      evaluation: {
        ...makeAttemptResult({}).evaluation!,
        feedbackCode: 'NEEDS_REVIEW',
      },
      speech: {
        ...makeAttemptResult({}).speech!,
        transcript: 'áo ẩm',
      },
    }),
  );
  assert.equal(toneNearScore.pointsOutOf10, 9);
  assert.equal(toneNearScore.starsOutOf5, 4);

  const rejectedScore = computeMobileShowableAiScore(
    LISTEN_REPEAT_EXERCISE,
    makeAttemptResult({
      jobStatus: 'REJECTED',
      feedbackCode: 'RECORD_AGAIN',
      evaluation: null,
      speech: {
        ...makeAttemptResult({}).speech!,
        transcript: null,
      },
    }),
  );
  assert.equal(rejectedScore.pointsOutOf10, 5);
  assert.equal(rejectedScore.starsOutOf5, 2);

  for (const sc of [exactScore, toneNearScore, rejectedScore]) {
    const combined = `${sc.scoreLabel} ${sc.cheerMessage}`;
    assert.equal(combined.includes('%'), false);
    assert.deepEqual(scanTextForForbiddenUiTerms(combined), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(combined), []);
  }

  const sanitized = sanitizeObservedTranscriptForCompanion('con mèo sai 95%');
  assert.ok(sanitized !== null);
  assert.equal(sanitized.includes('%'), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(sanitized), []);
});

