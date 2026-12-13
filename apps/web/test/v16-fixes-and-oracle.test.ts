import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  createGameTurnMachine,
  scanGameUiText,
  type ExerciseSnapshot,
  type GameTargetItem,
} from '@speakup/contracts';
import { ChildPracticeView } from '../app/_ui/child-practice-view';
import {
  buildLibraryHrefWithUrlState,
  clampLibraryPage,
  parseLibraryUrlState,
} from '../app/_ui/library-url';
import { SpeechGameStage } from '../app/components/speech-games/stage';

(globalThis as Record<string, unknown>).React = React;

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type ControlRole = 'child-primary' | 'child-secondary' | 'adult';

export interface ControlMeasurementSample {
  id: string;
  role: ControlRole;
  width: number;
  height: number;
  inViewport: boolean;
  centerCovered: boolean;
  animationName?: string;
  animationIterations?: string;
  animationPlayState?: string;
}

export interface OracleResult {
  pass: boolean;
  violations: string[];
}

export function evaluateControlTouchAndMotionOracle(
  samples: ControlMeasurementSample[],
  options: { reducedMotion: boolean },
): OracleResult {
  const violations: string[] = [];
  for (const item of samples) {
    const minSize =
      item.role === 'child-primary' ? 96 : item.role === 'child-secondary' ? 56 : 44;
    if (item.width < minSize || item.height < minSize) {
      violations.push(
        `${item.id} (${item.role}) size ${item.width}x${item.height} < ${minSize}x${minSize}`,
      );
    }
    if (!item.inViewport) {
      violations.push(`${item.id} (${item.role}) is outside initial viewport`);
    }
    if (item.centerCovered) {
      violations.push(`${item.id} (${item.role}) center is covered by another element`);
    }
    if (
      options.reducedMotion &&
      item.animationName &&
      item.animationName !== 'none' &&
      item.animationIterations === 'infinite' &&
      item.animationPlayState !== 'paused'
    ) {
      violations.push(
        `${item.id} keeps infinite running animation "${item.animationName}" under reduced-motion`,
      );
    }
  }
  return { pass: violations.length === 0, violations };
}

test('SPEC-01: library URL parser, deferred clamp while loading, and replaceState builder handle edge cases', () => {
  assert.deepEqual(parseLibraryUrlState('?page=2'), { page: 2, topic: 'ALL' });
  assert.deepEqual(parseLibraryUrlState('?topic=con+v%E1%BA%ADt&page=3'), {
    page: 3,
    topic: 'con vật',
  });
  assert.deepEqual(parseLibraryUrlState('?topic=unknown-topic&page=0'), {
    page: 1,
    topic: 'ALL',
  });
  assert.deepEqual(parseLibraryUrlState('?page=-5'), { page: 1, topic: 'ALL' });
  assert.deepEqual(parseLibraryUrlState('?page=abc'), { page: 1, topic: 'ALL' });
  assert.deepEqual(parseLibraryUrlState('?page=2.5'), { page: 1, topic: 'ALL' });

  // While fetch is still pending (totalItems = 0, isDataReady = false), ?page=2 MUST NOT clamp to 1!
  assert.deepEqual(clampLibraryPage(2, 0, 12, false), { totalPages: 1, safePage: 2 });

  // Once 25 items arrive (isDataReady = true), page=2 stays 2 and page=99 clamps to 3
  assert.deepEqual(clampLibraryPage(2, 25, 12, true), { totalPages: 3, safePage: 2 });
  assert.deepEqual(clampLibraryPage(99, 25, 12, true), { totalPages: 3, safePage: 3 });

  // URL builder preserves unrelated query params and hash
  assert.equal(
    buildLibraryHrefWithUrlState('http://127.0.0.1:3148/library?foo=bar#top', {
      page: 2,
      topic: 'con vật',
    }),
    '/library?foo=bar&page=2&topic=con+v%E1%BA%ADt#top',
  );
  assert.equal(
    buildLibraryHrefWithUrlState('http://127.0.0.1:3148/library?page=2&foo=bar', {
      page: 1,
      topic: 'ALL',
    }),
    '/library?foo=bar',
  );
});

test('SPEC-03: ChildPracticeView uses accurate micro/thu am prompt instead of "nút vàng"', () => {
  const sampleExercises: ExerciseSnapshot[] = [
    {
      id: '00000000-0000-4000-8000-000000000010',
      title: 'Nghe nhắc lá non',
      targetText: 'lá non',
      acceptedAnswers: ['lá non'],
      contentUnit: 'PHRASE',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/curated-vi/fixture.wav',
      promptImage: '/cat.svg',
    },
    {
      id: '00000000-0000-4000-8000-000000000011',
      title: 'Chọn từ nón lá',
      targetText: 'nón lá',
      acceptedAnswers: ['nón lá'],
      contentUnit: 'PHRASE',
      interactionMode: 'CHOICE_SPEAK',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/curated-vi/fixture.wav',
      promptImage: '/cat.svg',
    },
  ];

  for (const ex of sampleExercises) {
    const html = renderToStaticMarkup(
      React.createElement(ChildPracticeView, {
        childId: '00000000-0000-4000-8000-000000000099',
        childAgeBand: '7-8',
        childAssentGrantedAt: new Date().toISOString(),
        exercises: sampleExercises,
        exerciseId: ex.id,
        exercise: ex,
        stage: 'READY',
        seconds: 0,
        busy: false,
        consentActive: true,
        consentBusy: false,
        playingModelAudio: false,
        hasActiveSession: false,
        canRecover: false,
        sessionNotice: '',
        attempt: null,
        progress: null,
        onSelectExercise: () => {},
        onPlayModelPrompt: () => {},
        onToggleRecord: () => {},
        onRecover: () => {},
        onCloseSession: () => {},
      }),
    );
    assert.equal(html.includes('nút vàng'), false, `Found stale "nút vàng" copy in ${ex.interactionMode}`);
    assert.equal(html.includes('nút thu âm'), true, `Expected "nút thu âm" copy in ${ex.interactionMode}`);
  }
});

test('SPEC-02: Role-aware touch & reduced-motion oracle rejects 84px/36px/infinite-loop negative fixture and accepts fixed measurements', () => {
  const negativeFixture: ControlMeasurementSample[] = [
    {
      id: 'child.practice.record-btn',
      role: 'child-primary',
      width: 84,
      height: 84,
      inViewport: true,
      centerCovered: false,
      animationName: 'recordOrbBreath',
      animationIterations: 'infinite',
      animationPlayState: 'running',
    },
    {
      id: 'child.practice.play-sample',
      role: 'child-secondary',
      width: 138,
      height: 36,
      inViewport: true,
      centerCovered: false,
    },
  ];

  const badResult = evaluateControlTouchAndMotionOracle(negativeFixture, { reducedMotion: true });
  assert.equal(badResult.pass, false);
  assert.equal(badResult.violations.length, 3);
  assert.ok(badResult.violations.some(v => v.includes('84x84 < 96x96')));
  assert.ok(badResult.violations.some(v => v.includes('138x36 < 56x56')));
  assert.ok(badResult.violations.some(v => v.includes('recordOrbBreath')));

  const fixedSample: ControlMeasurementSample[] = [
    {
      id: 'child.practice.record-btn',
      role: 'child-primary',
      width: 104,
      height: 104,
      inViewport: true,
      centerCovered: false,
      animationName: 'none',
      animationIterations: '1',
      animationPlayState: 'running',
    },
    {
      id: 'child.practice.play-sample',
      role: 'child-secondary',
      width: 168,
      height: 56,
      inViewport: true,
      centerCovered: false,
    },
    {
      id: 'child.dock.focus',
      role: 'adult',
      width: 112,
      height: 44,
      inViewport: true,
      centerCovered: false,
    },
  ];
  const goodResult = evaluateControlTouchAndMotionOracle(fixedSample, { reducedMotion: true });
  assert.equal(goodResult.pass, true, goodResult.violations.join('; '));
});

test('Case 8 (G1/G2 stage child surface): G1 and G2 never leak hidden targetText on 4-6 picture-first or expose percentages', () => {
  const targets: GameTargetItem[] = Array.from({ length: 5 }, (_, idx) => ({
    exerciseId: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
    targetText: idx === 0 ? 'bí mật cây cầu' : `từ mẫu ${idx + 1}`,
    contentUnit: 'PHRASE',
    topic: 'thiên nhiên',
    modelAudio: '/audio/curated-vi/fixture.wav',
    promptImage: '/cat.svg',
    source: 'PLAN',
  }));

  for (const gameType of ['G1', 'G2'] as const) {
    const state = createGameTurnMachine({
      gameType,
      mode: 'SOLO_EFFORT',
      targets,
      nowMs: 1000,
    });
    const html = renderToStaticMarkup(
      React.createElement(SpeechGameStage, {
        activeGame: gameType,
        machineState: state,
        reducedMotion: true,
        childAgeBand: '4-6',
        sessionSaved: false,
        undoRemainingMs: 0,
        detectorEvent: 'SPEAKING',
        currentDbLevel: -25,
        onTogglePause: () => {},
        onEarlyExit: () => {},
        onPlayAgain: () => {},
        onBackToHub: () => {},
        onAdultDecision: () => {},
        onUndo: () => {},
        onReplayPrompt: () => {},
      }),
    );
    const visibleText = stripHtmlTags(html);
    assert.equal(html.includes('bí mật cây cầu'), false, `${gameType} SOLO_EFFORT leaked targetText in 4-6 mode`);
    assert.equal(visibleText.includes('%'), false, `${gameType} leaked percentage symbol in visible text`);
    const scan = scanGameUiText(visibleText);
    assert.equal(scan.safe, true, `${gameType} B13 violations: ${scan.violations.join(', ')}`);
  }
});
