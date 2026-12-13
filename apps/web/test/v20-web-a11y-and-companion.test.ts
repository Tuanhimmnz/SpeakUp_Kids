import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  PHONOLOGICAL_HINT_DISCLAIMER,
  buildVietnamesePhonologicalCompanionHint,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  selectCompanionDisplayTips,
} from '@speakup/contracts';
import { PracticePlanPanel, childSafePlanExerciseTitle } from '../app/PracticePlanPanel';
import { Sheet } from '../app/_ui/pop-primitives';
import { inferSmartLibraryFiltersLocal } from '../app/_ui/vietnamese-voice-catalog';
import { VoiceLibraryShowcase, resolveLibraryApiBase } from '../app/library/page';

(globalThis as Record<string, unknown>).React = React;

const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function stripHtmlTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

test('V22-01: PHONOLOGICAL_HINT_DISCLAIMER and companion display tips pass all guardrails', () => {
  assert.deepEqual(scanTextForForbiddenUiTerms(PHONOLOGICAL_HINT_DISCLAIMER), []);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(PHONOLOGICAL_HINT_DISCLAIMER), []);

  const hint = buildVietnamesePhonologicalCompanionHint({
    targetText: 'quả cam',
    acceptedAnswers: ['quả cam', 'trái cam'],
    observedTranscript: 'cả cam',
    audience: 'ADULT_COMPANION_ONLY',
  });
  const tips = selectCompanionDisplayTips(hint, 4);
  assert.ok(tips.length >= 2);
  assert.ok(tips[0]?.startsWith('Quan sát thêm ở '));
  assert.ok(tips.some(t => t.includes("'qu-'")) && tips.some(t => t.includes("'c-'")));
  assert.equal(scanTextForForbiddenUiTerms(hint.disclaimer).length, 0);
  for (const tip of tips) {
    assert.deepEqual(scanTextForForbiddenUiTerms(tip), []);
  }
});

test('V22-02: /library exposes all 7 phonological pair filters including c/k/q and inferSmartLibraryFiltersLocal avoids false positives', () => {
  const html = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, {
      initialExercises: [],
      autoFetch: false,
    }),
  );
  assert.equal(html.includes('data-testid="library.pair.l_n"'), true);
  assert.equal(html.includes('data-testid="library.pair.ng_ngh"'), true);
  assert.equal(html.includes('data-testid="library.pair.c_k_q"'), true);
  assert.equal(html.includes('Cặp âm (l/n, tr/ch, s/x, r/d/gi, ng/ngh, c/k/q)'), true);
  assert.equal(EMOJI_RX.test(html), false);
  const plain = stripHtmlTags(html);
  assert.equal(plain.includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);

  assert.equal(inferSmartLibraryFiltersLocal('cặp c / k / q').pairGroup, 'c/k/q');
  assert.equal(inferSmartLibraryFiltersLocal('luyện âm đầu q').pairGroup, 'c/k/q');
  assert.equal(inferSmartLibraryFiltersLocal('luyện cặp l / n').pairGroup, 'l/n');
  assert.equal(inferSmartLibraryFiltersLocal('bài ng / ngh').pairGroup, 'ng/ngh');
  assert.equal(inferSmartLibraryFiltersLocal('con cá nhỏ').pairGroup, null);
  assert.equal(inferSmartLibraryFiltersLocal('từ có hai tiếng').pairGroup, null);
});

test('V22-03: Sheet ARIA avoids duplicate label, ChildPracticeView unwraps hold button from label, Dark Mode & specificity fixes stay intact', () => {
  const sheetHtml = renderToStaticMarkup(
    React.createElement(Sheet, {
      open: true,
      onClose: () => {},
      title: 'Chi tiết âm vị',
      testId: 'library.phonetics.sheet',
      children: React.createElement('p', null, 'Nội dung test'),
    }),
  );
  assert.equal(sheetHtml.includes('aria-labelledby="library.phonetics.sheet-title"'), true);
  assert.equal(sheetHtml.includes('aria-label="Chi tiết âm vị"'), false);

  const planChildHtml = renderToStaticMarkup(
    React.createElement(PracticePlanPanel, {
      token: '',
      childId: '00000000-0000-4000-8000-000000000001',
      childMode: true,
    }),
  );
  assert.equal(planChildHtml.includes('data-testid="plan.choices.filter-bar"'), false);
  assert.equal(EMOJI_RX.test(planChildHtml), false);

  const webDir = path.resolve(process.cwd(), 'apps/web/app');
  const primitivesCss = fs.readFileSync(path.join(webDir, 'styles/primitives.css'), 'utf8');
  const baseCss = fs.readFileSync(path.join(webDir, 'styles/base.css'), 'utf8');
  const childViewSrc = fs.readFileSync(path.join(webDir, '_ui/child-practice-view.tsx'), 'utf8');
  const planSrc = fs.readFileSync(path.join(webDir, 'PracticePlanPanel.tsx'), 'utf8');

  assert.equal(primitivesCss.includes('.demo-mode-banner'), false);
  assert.equal(primitivesCss.includes('background: var(--surface-warm);'), true);
  assert.equal(baseCss.includes(':where(main.adult-workspace) button'), true);
  assert.equal(baseCss.includes('[tabindex]:not([tabindex="-1"]):focus-visible'), true);
  assert.equal(
    /<label>[\s\S]{0,600}child\.practice\.evidence-gate\.hold/.test(childViewSrc),
    false,
    'Evidence gate hold button must not be wrapped inside <label>',
  );
  assert.equal(planSrc.includes('max={21}'), true);
  assert.equal(planSrc.includes('data-testid="plan.choices.search"'), true);
  assert.equal(planSrc.includes('matchesPhonologicalPairGroup'), true);
});

test('V24: Web WCAG contrast selectors, childSafePlanExerciseTitle partial-token masking, smart filter disambiguation, API base, Sheet/CmdK focus, and background re-lock', () => {
  const webDir = path.resolve(process.cwd(), 'apps/web/app');
  const guestCss = fs.readFileSync(path.join(webDir, 'styles/guest.css'), 'utf8');
  const childCss = fs.readFileSync(path.join(webDir, 'styles/child.css'), 'utf8');
  const popSrc = fs.readFileSync(path.join(webDir, '_ui/pop-primitives.tsx'), 'utf8');
  const adultWsSrc = fs.readFileSync(path.join(webDir, '_ui/adult-workspace-view.tsx'), 'utf8');
  const homeDir = path.join(webDir, '_home');
  const pageSrc = [
    path.join(webDir, 'page.tsx'),
    ...(fs.existsSync(homeDir)
      ? fs.readdirSync(homeDir).filter(n => /\.(ts|tsx)$/.test(n)).map(n => path.join(homeDir, n))
      : []),
  ]
    .map(f => fs.readFileSync(f, 'utf8'))
    .join('\n');
  const hubSrc = fs.readFileSync(path.join(webDir, 'components/speech-games/hub.tsx'), 'utf8');

  // C1-B1, C1-B2, C1-M3 contrast & specificity guards
  assert.equal(guestCss.includes('color: var(--btn-primary-fg);'), true);
  assert.equal(guestCss.includes('.nav-switch-link.secondary,'), true);
  assert.equal(childCss.includes('.record.record-orb'), true);

  // C1-M1, C1-M7 focus trap & restoration guards
  assert.equal(popSrc.includes('!insidePanel'), true);
  assert.equal(popSrc.includes('document.contains(prev)'), true);
  assert.equal(adultWsSrc.includes('cmdkInputRef.current?.focus()'), true);

  // C1-M4, C3-M1 child assent persistence & visibilitychange re-lock
  assert.equal(pageSrc.includes('assentDeclinedByChild'), true);
  assert.equal(pageSrc.includes('visibilitychange'), true);
  assert.equal(hubSrc.includes('visibilitychange'), true);

  // C1-M2 resolveLibraryApiBase normalizes custom apiUrl
  assert.equal(resolveLibraryApiBase('http://127.0.0.1:4569'), 'http://127.0.0.1:4569/v1');
  assert.equal(resolveLibraryApiBase('http://127.0.0.1:4569/v1/'), 'http://127.0.0.1:4569/v1');

  // C1-M5 childSafePlanExerciseTitle masks partial content words while keeping generic titles intact
  const basePicItem = {
    id: '00000000-0000-4000-8000-000000000091',
    targetText: 'con mèo',
    acceptedAnswers: ['con mèo', 'chú mèo'],
    contentUnit: 'WORD' as const,
    interactionMode: 'PICTURE_NAMING' as const,
    version: 1,
    maxAttempts: 3,
    modelAudio: null,
    promptImage: '/illustrations/items/con-meo.svg',
  };
  assert.equal(
    childSafePlanExerciseTitle({ ...basePicItem, title: 'Đố bé chú mèo' }, 0),
    'Hình đố vui #1',
  );
  assert.equal(
    childSafePlanExerciseTitle({ ...basePicItem, title: 'Nhìn hình gọi tên' }, 0),
    'Nhìn hình gọi tên',
  );

  // C2-M2 smart library filter disambiguation
  assert.equal(inferSmartLibraryFiltersLocal('âm đầu là gì').pairGroup, null);
  assert.equal(inferSmartLibraryFiltersLocal('bé có thể luyện cơ thể').topic, 'cơ thể');
  assert.equal(inferSmartLibraryFiltersLocal('từ hai tiếng').contentUnit, 'WORD');
  assert.equal(inferSmartLibraryFiltersLocal('ba tiếng').contentUnit, 'PHRASE');
  assert.equal(inferSmartLibraryFiltersLocal('năm tiếng').contentUnit, 'SENTENCE');
});
