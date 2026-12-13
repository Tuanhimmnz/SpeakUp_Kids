import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Exercise,
  getCurriculum10kCatalog,
  matchesPhonologicalPairGroup,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  sortExercisesPedagogically,
  type ExerciseSnapshot,
} from '@speakup/contracts';
import { ChildPracticeView } from '../app/_ui/child-practice-view';
import { FloatingBackToTop, AppFooter } from '../app/_ui/app-shell';
import { ChimChichVoiceHelper } from '../app/_ui/voice-visualizer';
import {
  buildLibraryHrefWithUrlState,
  clampLibraryPage,
  parseLibraryUrlState,
} from '../app/_ui/library-url';
import { VoiceLibraryShowcase } from '../app/library/page';

(globalThis as Record<string, unknown>).React = React;

const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function stripHtmlTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeFixtures(count = 10): ExerciseSnapshot[] {
  const words = ['con mèo', 'quả táo', 'bầu trời', 'cái bàn', 'xe đạp', 'bông hoa', 'nón lá', 'con chó', 'trường học', 'mặt trời'];
  return Array.from({ length: count }, (_, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const target = words[idx % words.length];
    return Exercise.parse({
      id: `10000000-0000-4000-8000-0000000000${num}`,
      title: `Bài mẫu ${idx + 1}: ${target}`,
      targetText: target,
      acceptedAnswers: [target],
      contentUnit: idx % 3 === 0 ? 'WORD' : idx % 3 === 1 ? 'PHRASE' : 'SENTENCE',
      interactionMode: idx % 4 === 0 ? 'PICTURE_NAMING' : 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 3,
      modelAudio: `/audio/curated-vi/sample-${num}.wav`,
      promptImage: `/illustrations/items/sample-${num}.svg`,
    });
  });
}

test('V18-01: ChildPracticeView renders inline Deck Control Strip & Unit Filter Chips, locks during RECORDING, and preserves zero emojis & B-04', () => {
  const fixtures = makeFixtures(6);
  const idleHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: fixtures,
      exerciseId: fixtures[1].id,
      exercise: fixtures[1],
      stage: 'IDLE',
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
      gateSeed: 42,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );

  assert.equal(idleHtml.includes('data-testid="child.practice.deck-strip"'), true);
  assert.equal(idleHtml.includes('data-testid="child.practice.deck-prev"'), true);
  assert.equal(idleHtml.includes('data-testid="child.practice.deck-shuffle"'), true);
  assert.equal(idleHtml.includes('data-testid="child.practice.deck-next"'), true);
  assert.equal(idleHtml.includes('data-testid="child.practice.unit.word"'), true);
  // Week-1 child UI: visible shuffle label is short ("Xáo bài"); deck position stays exposed via aria-label.
  assert.equal(idleHtml.includes('Xáo bài'), true);
  assert.equal(idleHtml.includes('đang ở bài 2 trên 6'), true);
  assert.equal(EMOJI_RX.test(idleHtml), false);

  const plainChildText = stripHtmlTags(idleHtml);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(plainChildText), []);
  assert.equal(plainChildText.includes('%'), false);

  const recordingHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: fixtures,
      exerciseId: fixtures[1].id,
      exercise: fixtures[1],
      stage: 'RECORDING',
      seconds: 2,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: null,
      progress: null,
      gateSeed: 42,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.match(
    recordingHtml,
    /<button[^>]*disabled=""[^>]*data-testid="child\.practice\.deck-next"|<button[^>]*data-testid="child\.practice\.deck-next"[^>]*disabled=""/,
  );
  assert.match(
    recordingHtml,
    /<button[^>]*disabled=""[^>]*data-testid="child\.practice\.deck-shuffle"|<button[^>]*data-testid="child\.practice\.deck-shuffle"[^>]*disabled=""/,
  );
});

test('V18-02: /library exposes Scope Toggle, Sort Select, Shuffle Study Deck, Mobile Disclosure & preserves CL-05/CL-10', () => {
  const fixtures = makeFixtures(14);
  const libraryHtml = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, {
      initialExercises: fixtures,
      autoFetch: false,
    }),
  );

  assert.equal(libraryHtml.includes('data-testid="library.scope-tabs"'), true);
  assert.equal(libraryHtml.includes('data-testid="library.scope.recorded"'), true);
  assert.equal(libraryHtml.includes('data-testid="library.scope.curriculum10k"'), true);
  assert.equal(libraryHtml.includes('data-testid="library.mobile-filter-toggle"'), true);
  assert.equal(libraryHtml.includes('data-testid="library.sort-select"'), true);
  assert.equal(libraryHtml.includes('data-testid="library.shuffle-btn"'), true);
  assert.equal(libraryHtml.includes('data-testid="library.pair.l_n"'), true);
  assert.equal(libraryHtml.includes('data-mobile-open="false"'), true);
  // CL-05 & CL-10
  assert.equal(libraryHtml.includes('Xem thêm (30)'), true);
  assert.equal(libraryHtml.includes('data-testid="library.now-playing.dock"'), false);
  assert.equal(EMOJI_RX.test(libraryHtml), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(libraryHtml)), []);

  // Verify 10k catalog pedagogical ordering integrated smoothly in contracts
  assert.equal(getCurriculum10kCatalog().length, 10000);
  assert.equal(sortExercisesPedagogically(fixtures, 'pedagogical')[0].contentUnit, 'WORD');
});

test('V18-04: AppFooter keeps mobile 2x2 CSS rule intact, renders clean VN legal citations, and FloatingBackToTop avoids child focus', () => {
  const footerHtml = renderToStaticMarkup(React.createElement(AppFooter, { variant: 'home' }));
  assert.equal(footerHtml.includes('91/2025/QH15'), true);
  assert.equal(EMOJI_RX.test(footerHtml), false);

  const backTopIdle = renderToStaticMarkup(React.createElement(FloatingBackToTop, {}));
  assert.equal(backTopIdle, '');

  const guestCss = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/styles/guest.css'),
    'utf8',
  );
  assert.match(guestCss, /@media \(max-width:\s*640px\)\s*\{\s*\.app-footer-grid\s*\{\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.equal(guestCss.includes('minmax(min(360px, 100%), 0.88fr)'), true);
});

test('V18-05: /library URL ?topic=...&page=3 parsing, clamping, 9-field buildLibraryFilterKey & cross-page step sync', () => {
  const built = buildLibraryHrefWithUrlState('/library', { topic: 'con vật', page: 3 });
  const parsed = parseLibraryUrlState(built.slice(built.indexOf('?')));
  assert.equal(parsed.topic, 'con vật');
  assert.equal(parsed.page, 3);
  assert.deepEqual(clampLibraryPage(3, 60, 12, true), { totalPages: 5, safePage: 3 });

  const librarySrc = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/library/page.tsx'),
    'utf8',
  );
  assert.equal(librarySrc.includes('prevFilterKeyRef.current = buildLibraryFilterKey('), true);
  assert.equal(librarySrc.includes('setCurrentPage(Math.floor(nextIdx / PAGE_SIZE) + 1)'), true);
});

test('V18-06: matchesPhonologicalPairGroup handles multi-pair Vietnamese strings and ChimChichVoiceHelper uses 0 Web Speech API', () => {
  assert.equal(matchesPhonologicalPairGroup('lợn nái', 'l/n'), true);
  assert.equal(matchesPhonologicalPairGroup('lá non', 'l/n'), true);
  assert.equal(matchesPhonologicalPairGroup('người nghệ sĩ', 'ng/ngh'), true);
  assert.equal(matchesPhonologicalPairGroup('hỏi ngã', 'hỏi/ngã'), true);
  assert.equal(matchesPhonologicalPairGroup('chim bồ câu', 's/x'), false);

  const helperHtml = renderToStaticMarkup(
    React.createElement(ChimChichVoiceHelper, { promptText: 'con mèo' }),
  );
  assert.equal(helperHtml.includes('Chim Chích'), true);
  assert.equal(EMOJI_RX.test(helperHtml), false);

  const visualizerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/_ui/voice-visualizer.tsx'),
    'utf8',
  );
  assert.equal(/speechSynthesis|SpeechSynthesisUtterance/.test(visualizerSrc), false);
});
