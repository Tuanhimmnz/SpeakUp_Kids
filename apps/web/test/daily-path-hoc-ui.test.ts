import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DailyPathResponse,
  SyllableScoreSchema,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import { AppFooter, AppHeader } from '../app/_ui/app-shell';
import {
  clearAppSession,
  getEthnicRegionalNote,
  setEthnicRegionalNote,
} from '../app/_ui/session-store';
import { DailyLessonPlayer } from '../app/hoc/daily-lesson-player';
import {
  DailyPathMap,
  orderUnitsForLearnerProfile,
} from '../app/hoc/daily-path-map';
import {
  ETHNIC_L1_REGIONAL_PRESETS,
  resolveEthnicRegionalTip,
} from '../app/hoc/ethnic-l1-regional-notes';
import {
  buildFallbackDailyPath,
  buildSyntheticPronunciationScore,
} from '../app/hoc/hoc-preview-data';
import { HocDailyPathScreen } from '../app/hoc/page';
import {
  FINAL_CONSONANT_MOUTH_GUIDES,
  SyllableColorFeedback,
  TONE_TRAJECTORY_GUIDES,
  detectFinalConsonantClosure,
} from '../app/hoc/syllable-color-feedback';
import {
  SELF_COMPARE_GAP_MS,
  replaceSelfVoiceObjectUrl,
} from '../app/hoc/use-lesson-audio';

(globalThis as Record<string, unknown>).React = React;

const APP_DIR = path.resolve(process.cwd(), 'apps', 'web', 'app');
const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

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
  assert.equal(EMOJI_RX.test(html), false, `${label}: rendered HTML must contain 0 Unicode emojis`);
  const plain = stripHtmlTags(html);
  assert.equal(plain.includes('%'), false, `${label}: rendered child surface must contain 0 percent signs`);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(plain), [], `${label}: child guardrails`);
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), [], `${label}: UI guardrails`);
}

test('HOC-01: DailyPathMap renders Habit Bar (SVG goal ring, humane streak + weekly freeze shield, due reviews, /mua-chu) and 4-tier mastery badges across NORTH_STANDARD & ETHNIC_MINORITY', () => {
  const northPath = DailyPathResponse.parse(buildFallbackDailyPath('NORTH_STANDARD'));
  const northHtml = renderToStaticMarkup(
    React.createElement(DailyPathMap, {
      dailyPath: northPath,
      childNickname: 'Bé Minh',
      onStartLesson: () => {},
    }),
  );

  assert.equal(northHtml.includes('data-testid="hoc.habit-bar"'), true);
  assert.equal(northHtml.includes('data-testid="hoc.habit.goal-ring"'), true);
  assert.equal(northHtml.includes('2 / 5 phút'), true);
  assert.equal(northHtml.includes('data-testid="hoc.habit.streak"'), true);
  assert.equal(northHtml.includes('3 ngày liên tiếp'), true);
  assert.equal(northHtml.includes('data-testid="hoc.habit.freeze-shield"'), true);
  assert.equal(northHtml.includes('Lá chắn nghỉ 1 ngày/tuần'), true);
  assert.equal(northHtml.includes('data-testid="hoc.habit.due-reviews"'), true);
  assert.equal(northHtml.includes('2 thẻ đến hạn ôn'), true);
  assert.equal(northHtml.includes('href="/mua-chu"'), true);
  assert.equal(northHtml.includes('Chơi Mưa chữ'), true);

  // Verify all 4 mastery level badges render in Vietnamese
  for (const masteryLabel of ['Chưa luyện', 'Đang luyện', 'Cần ôn', 'Đã vững']) {
    assert.equal(northHtml.includes(masteryLabel), true, `Missing mastery badge "${masteryLabel}"`);
  }
  assertCleanChildHtml(northHtml, 'DailyPathMap NORTH_STANDARD');

  // Verify ETHNIC_MINORITY prioritizes 6 Thanh điệu & Âm cuối first even if units arrive reversed
  const ethnicPath = DailyPathResponse.parse(buildFallbackDailyPath('ETHNIC_MINORITY'));
  const reordered = orderUnitsForLearnerProfile([...ethnicPath.units].reverse(), 'ETHNIC_MINORITY');
  assert.equal(reordered[0]?.pairGroup, 'tone');
  assert.equal(reordered[1]?.pairGroup, 'final_coda');

  const ethnicHtml = renderToStaticMarkup(
    React.createElement(DailyPathMap, {
      dailyPath: ethnicPath,
      childNickname: 'Bé Hoa',
      onStartLesson: () => {},
    }),
  );
  assert.equal(ethnicHtml.includes('data-testid="hoc.profile.ethnic-badge"'), true);
  assert.equal(ethnicHtml.includes('data-testid="hoc.ethnic.domain-summary"'), true);
  assert.ok(
    ethnicHtml.indexOf('6 Thanh điệu tiếng Việt') < ethnicHtml.indexOf('Đầu lưỡi L &amp; N'),
    '6 Thanh điệu must appear before L/N in ETHNIC_MINORITY path map',
  );
  assertCleanChildHtml(ethnicHtml, 'DailyPathMap ETHNIC_MINORITY');
});

test('HOC-02: SyllableColorFeedback renders 3-part color breakdown (Âm đầu, Vần & Âm cuối, Thanh điệu), 6-tone SVG trajectory curves, 3 final-consonant mouth closure SVGs, and 1-tap Northern replay', () => {
  assert.equal(TONE_TRAJECTORY_GUIDES.length, 6);
  assert.equal(FINAL_CONSONANT_MOUTH_GUIDES.length, 3);
  assert.equal(detectFinalConsonantClosure('ăm', 'tăm'), 'lip_closure');
  assert.equal(detectFinalConsonantClosure('ap', 'tháp'), 'lip_closure');
  assert.equal(detectFinalConsonantClosure('an', 'bản'), 'alveolar_stop');
  assert.equal(detectFinalConsonantClosure('at', 'hát'), 'alveolar_stop');
  assert.equal(detectFinalConsonantClosure('ang', 'làng'), 'velar_palatal');
  assert.equal(detectFinalConsonantClosure('ac', 'nhạc'), 'velar_palatal');

  const syllables = [
    SyllableScoreSchema.parse({
      text: 'bản',
      initial: { expected: 'b', heard: 'b', gop: -0.1, margin: 1.4, ok: true },
      rime: { expected: 'an', heard: 'a', gop: -1.6, margin: -0.5, ok: false },
      tone: { expected: 'hỏi', heard: 'ngã', gop: -1.4, margin: -0.4, ok: false },
      verdict: 'CONFUSED',
      hint: 'Giữ đầu lưỡi chạm lợi trên cho âm cuối -n và lượn xuống cho thanh hỏi.',
    }),
    SyllableScoreSchema.parse({
      text: 'làng',
      initial: { expected: 'l', heard: 'n', gop: -1.5, margin: -0.35, ok: false },
      rime: { expected: 'ang', heard: 'ang', gop: -0.15, margin: 1.2, ok: true },
      tone: { expected: 'huyền', heard: 'huyền', gop: -0.12, margin: 1.3, ok: true },
      verdict: 'CONFUSED',
      hint: 'Bật nhẹ đầu lưỡi cho âm L.',
    }),
  ];

  const feedbackHtml = renderToStaticMarkup(
    React.createElement(SyllableColorFeedback, {
      syllables,
      learnerProfile: 'ETHNIC_MINORITY',
      coachingHint: 'Cùng xem từng phần màu xanh và màu cam ấm nhé!',
      phonologicalPair: 'n/ng',
      onReplayNorthernModel: () => {},
    }),
  );

  assert.equal(feedbackHtml.includes('data-testid="hoc.syllable.0.initial"'), true);
  assert.equal(feedbackHtml.includes('data-testid="hoc.syllable.0.rime"'), true);
  assert.equal(feedbackHtml.includes('data-testid="hoc.syllable.0.tone"'), true);
  assert.match(feedbackHtml, /data-part-status="ok"[^>]*data-testid="hoc\.syllable\.0\.initial"/);
  assert.match(feedbackHtml, /data-part-status="warm"[^>]*data-testid="hoc\.syllable\.0\.rime"/);
  assert.match(feedbackHtml, /data-part-status="warm"[^>]*data-testid="hoc\.syllable\.0\.tone"/);
  assert.match(feedbackHtml, /data-part-status="warm"[^>]*data-testid="hoc\.syllable\.1\.initial"/);
  assert.equal(feedbackHtml.includes('n → l'), true);
  assert.equal(feedbackHtml.includes('Thanh ngã → Thanh hỏi'), true);
  assert.equal(feedbackHtml.includes('data-testid="hoc.guide.tone-curve"'), true);
  assert.equal(feedbackHtml.includes('data-testid="hoc.guide.final-consonant"'), true);
  assert.equal(feedbackHtml.includes('data-testid="hoc.feedback.replay-northern"'), true);
  assert.equal(feedbackHtml.includes('Nghe lại mẫu giọng Bắc Bộ'), true);

  assertCleanChildHtml(feedbackHtml, 'SyllableColorFeedback ETHNIC_MINORITY');
});

test('HOC-03: DailyLessonPlayer supports ETHNIC_MINORITY Listen-Select Step 1 at 0.8x slow default, PICTURE_NAMING answer hiding, Celebration screen, and deterministic E2E hook', () => {
  const ethnicPath = DailyPathResponse.parse(buildFallbackDailyPath('ETHNIC_MINORITY'));
  const listenSelectHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: ethnicPath,
      apiUrl: 'http://localhost:4000/v1',
      onExitToMap: () => {},
    }),
  );

  assert.equal(listenSelectHtml.includes('data-testid="hoc.turn.listen-select"'), true);
  assert.equal(listenSelectHtml.includes('data-testid="hoc.listen-select.ethnic-step1"'), true);
  assert.equal(listenSelectHtml.includes('Bước 1: Nghe phân biệt mẫu Bắc Bộ'), true);
  assert.equal(listenSelectHtml.includes('data-testid="hoc.listen-select.option-target"'), true);
  assert.equal(listenSelectHtml.includes('data-testid="hoc.listen-select.option-foil"'), true);
  assert.match(listenSelectHtml, /class="hoc-speed-btn hoc-speed-active"[^>]*aria-pressed="true"[^>]*data-testid="hoc\.speed\.slow"/);
  assert.equal(listenSelectHtml.includes('data-testid="hoc.lesson.a11y-complete-turn"'), true);
  assert.equal(listenSelectHtml.includes('Qua lượt (không dùng micro)'), true);
  assertCleanChildHtml(listenSelectHtml, 'DailyLessonPlayer LISTEN_SELECT');

  // Verify PICTURE_NAMING hides targetText until scored
  const northPath = DailyPathResponse.parse(buildFallbackDailyPath('NORTH_STANDARD'));
  const picTurnOnly = {
    ...northPath,
    todayLesson: {
      ...northPath.todayLesson,
      turns: [
        {
          ...northPath.todayLesson.turns[2]!,
          turnIndex: 0,
          turnKind: 'PICTURE_NAMING' as const,
        },
      ],
    },
  };
  const picHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: picTurnOnly,
      apiUrl: 'http://localhost:4000/v1',
      onExitToMap: () => {},
    }),
  );
  assert.equal(picHtml.includes('Đây là gì nhỉ? Bé gọi tên tranh nhé!'), true);
  assert.equal(stripHtmlTags(picHtml).includes(picTurnOnly.todayLesson.turns[0]!.exercise.targetText), false);
  assertCleanChildHtml(picHtml, 'DailyLessonPlayer PICTURE_NAMING');

  // Verify End-of-Lesson Celebration Screen and Score Preview render cleanly
  const celebrationHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: northPath,
      apiUrl: 'http://localhost:4000/v1',
      initialCompleted: true,
      onExitToMap: () => {},
    }),
  );
  assert.equal(celebrationHtml.includes('data-testid="hoc.lesson.celebration"'), true);
  assert.equal(celebrationHtml.includes('data-testid="hoc.celebration.stars"'), true);
  assert.equal(celebrationHtml.includes('data-testid="hoc.celebration.xp"'), true);
  assert.equal(celebrationHtml.includes('data-testid="hoc.celebration.streak"'), true);
  assert.equal(celebrationHtml.includes('data-testid="hoc.celebration.sticker"'), true);
  assert.equal(celebrationHtml.includes('data-testid="hoc.celebration.first-try-mastery"'), true);
  assertCleanChildHtml(celebrationHtml, 'DailyLessonPlayer Celebration');

  const previewScore = buildSyntheticPronunciationScore('bản làng', 'CONFUSED', 'ETHNIC_MINORITY');
  const speakTurnOnly = {
    ...ethnicPath,
    todayLesson: {
      ...ethnicPath.todayLesson,
      turns: [{ ...ethnicPath.todayLesson.turns[1]!, turnIndex: 0 }],
    },
  };
  const scoredHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: speakTurnOnly,
      apiUrl: 'http://localhost:4000/v1',
      initialScorePreview: previewScore,
      onExitToMap: () => {},
    }),
  );
  assert.equal(scoredHtml.includes('data-testid="hoc.syllable-feedback"'), true);
  assert.equal(scoredHtml.includes('data-testid="hoc.lesson.next-turn-btn"'), true);
  assertCleanChildHtml(scoredHtml, 'DailyLessonPlayer Scored');

  // Verify full /hoc route screen renders cleanly
  const screenHtml = renderToStaticMarkup(
    React.createElement(HocDailyPathScreen, { initialProfile: 'ETHNIC_MINORITY' }),
  );
  assert.equal(screenHtml.includes('data-testid="hoc.page.root"'), true);
  assertCleanChildHtml(screenHtml, 'HocDailyPathScreen');
});

test('HOC-04: AppShell links to /hoc, /mua-chu, /library, /voice-lab, /phu-huynh, /workspace; page.tsx & _home/* < 400 lines; /hoc/* < 380 lines; 0 emojis & 0 % in /hoc', () => {
  const headerHtml = renderToStaticMarkup(
    React.createElement(AppHeader, { surface: 'home', userRole: 'PARENT' }),
  );
  const footerHtml = renderToStaticMarkup(
    React.createElement(AppFooter, { variant: 'home' }),
  );
  for (const route of ['/hoc', '/mua-chu', '/library', '/voice-lab', '/phu-huynh']) {
    assert.equal(headerHtml.includes(`href="${route}"`), true, `AppHeader missing link to ${route}`);
    assert.equal(footerHtml.includes(`href="${route}"`), true, `AppFooter missing link to ${route}`);
  }
  assert.equal(headerHtml.includes('data-testid="app.header.workspace-switch"'), true);
  assert.equal(footerHtml.includes('href="/workspace"'), true);

  // Verify modularized page.tsx and _home/* are strictly < 400 lines each
  const homeDir = path.join(APP_DIR, '_home');
  const homeFiles = [
    path.join(APP_DIR, 'page.tsx'),
    ...fs.readdirSync(homeDir).map(name => path.join(homeDir, name)),
  ];
  assert.ok(homeFiles.length >= 8, 'Expected modular _home/* split');
  for (const filePath of homeFiles) {
    const src = fs.readFileSync(filePath, 'utf8');
    const lineCount = src.split(/\r?\n/).length;
    const rel = path.relative(APP_DIR, filePath);
    assert.ok(lineCount < 400, `Expected ${rel} < 400 lines, got ${lineCount}`);
    assert.equal(EMOJI_RX.test(src), false, `Found raw Unicode emoji in ${rel}`);
  }

  // Verify all files in apps/web/app/hoc/* are < 375 lines, contain 0 raw emojis, 0 '%', & 0 web-storage refs
  const hocDir = path.join(APP_DIR, 'hoc');
  const hocFiles = fs.readdirSync(hocDir).map(name => path.join(hocDir, name));
  const storageRx = /\b(?:localStorage|sessionStorage|indexedDB)\b|document\.cookie/;
  for (const filePath of hocFiles) {
    const src = fs.readFileSync(filePath, 'utf8');
    const lineCount = src.split(/\r?\n/).length;
    const rel = path.relative(APP_DIR, filePath);
    assert.ok(lineCount < 360, `Expected ${rel} < 360 lines, got ${lineCount}`);
    assert.equal(EMOJI_RX.test(src), false, `Found raw Unicode emoji in ${rel}`);
    assert.equal(src.includes('%'), false, `Found '%' symbol in ${rel}`);
    assert.equal(storageRx.test(src), false, `Found forbidden browser storage reference in ${rel}`);
    assert.equal(src.includes('localhost:4000'), false, `Found hardcoded localhost:4000 in ${rel}`);
  }

  const playerSrc = fs.readFileSync(path.join(hocDir, 'daily-lesson-player.tsx'), 'utf8');
  const audioHookSrc = fs.readFileSync(path.join(hocDir, 'use-lesson-audio.ts'), 'utf8');
  assert.ok(audioHookSrc.split(/\r?\n/).length < 200, 'Expected use-lesson-audio.ts < 200 lines');
  assert.equal(audioHookSrc.includes('attachWebAudioLosslessWavTap'), true);
  assert.equal(audioHookSrc.includes('createObjectURL'), true);
  assert.equal(audioHookSrc.includes('revokeObjectURL'), true);
  assert.equal(playerSrc.includes('/pronunciation-score?targetText='), true);
  assert.equal(playerSrc.includes('/daily-turn'), true);
  assert.equal(playerSrc.includes('__SPEAKUP_TEST_DAILY_LESSON__'), true);
  assert.equal(
    playerSrc.includes("completeTurnDeterministic('UNCLEAR', true)"),
    true,
    'a11y skip button must record UNCLEAR rather than CORRECT',
  );

  // Verify hoc.css <-> hoc/*.tsx bidirectional CSS class parity and >= 48px touch controls
  const hocCss = fs.readFileSync(path.join(hocDir, 'hoc.css'), 'utf8');
  assert.equal(hocCss.includes('!important'), false);
  assert.equal(/:root\s*\{/.test(hocCss), false);
  assert.equal(/display\s*:\s*none/i.test(hocCss), false);
  const definedHocClasses = new Set<string>();
  for (const m of hocCss.matchAll(/\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) {
    if (m[1]) definedHocClasses.add(m[1]);
  }
  const usedHocClasses = new Set<string>();
  for (const filePath of hocFiles.filter(f => f.endsWith('.tsx'))) {
    const src = fs.readFileSync(filePath, 'utf8');
    for (const m of src.matchAll(/\bhoc-[a-z0-9-]+\b/g)) {
      if (m[0] !== 'hoc-preview-data') usedHocClasses.add(m[0]);
    }
  }
  for (const cls of usedHocClasses) {
    assert.equal(definedHocClasses.has(cls), true, `Missing .${cls} in hoc.css`);
  }
  for (const cls of definedHocClasses) {
    assert.equal(usedHocClasses.has(cls), true, `Orphaned .${cls} in hoc.css`);
  }
});

test('HOC-05: 3 Daily Micro-Quests, 0 Leitner jargon, locked-unit trail collapse, Self-Voice Replay 0,8x side-by-side comparison, and 4 Regional L1 Notes', () => {
  const northPath = DailyPathResponse.parse(buildFallbackDailyPath('NORTH_STANDARD'));
  const mapHtml = renderToStaticMarkup(
    React.createElement(DailyPathMap, {
      dailyPath: northPath,
      childNickname: 'Bé Minh',
      onStartLesson: () => {},
    }),
  );

  // 1. 3 Daily Micro-Quests & zero "Leitner" jargon
  assert.equal(mapHtml.includes('data-testid="hoc.daily-quests"'), true);
  assert.equal(mapHtml.includes('3 Nhiệm vụ nhỏ hôm nay'), true);
  assert.equal(mapHtml.includes('data-testid="hoc.quest.daily-lesson"'), true);
  assert.equal(mapHtml.includes('data-testid="hoc.quest.review-basket"'), true);
  assert.equal(mapHtml.includes('data-testid="hoc.quest.word-rain"'), true);
  assert.equal(mapHtml.includes('data-testid="hoc.quest.nonla-jump"'), true);
  assert.equal(mapHtml.includes('data-testid="hoc.quest.focus-badge"'), true);
  assert.equal(mapHtml.includes('Giỏ thẻ nhớ lâu'), true);
  assert.equal(mapHtml.includes('Ôn lại từ quen'), true);
  assert.equal(/leitner/i.test(mapHtml), false, 'DailyPathMap must contain 0 Leitner jargon');

  // 2. Locked units collapse .hoc-nodes-trail while keeping unit card & badge visible
  const unlockedUnits = northPath.units.filter(u => u.unlocked);
  const lockedUnits = northPath.units.filter(u => !u.unlocked);
  assert.ok(unlockedUnits.length >= 1 && lockedUnits.length >= 1);
  for (const u of unlockedUnits) {
    assert.equal(mapHtml.includes(`data-testid="hoc.unit.${u.unitId}"`), true);
    assert.equal(mapHtml.includes(`data-testid="hoc.node.${u.unitId}.1"`), true);
  }
  for (const u of lockedUnits) {
    assert.equal(mapHtml.includes(`data-testid="hoc.unit.${u.unitId}"`), true);
    assert.equal(mapHtml.includes(`data-testid="hoc.unit.badge.${u.unitId}"`), true);
    assert.equal(
      mapHtml.includes(`data-testid="hoc.node.${u.unitId}.1"`),
      false,
      `Locked unit ${u.unitId} must collapse .hoc-nodes-trail`,
    );
  }
  assertCleanChildHtml(mapHtml, 'DailyPathMap Quests & Collapsed Locked Units');

  // 3. Self-Voice Replay & 0,8x Side-by-Side Comparison + URL revocation
  assert.equal(SELF_COMPARE_GAP_MS, 320);
  const revokedUrls: string[] = [];
  let createdSeq = 0;
  const fakeUrlApi = {
    createObjectURL: () => `blob:speakup-self-${++createdSeq}`,
    revokeObjectURL: (u: string) => {
      revokedUrls.push(u);
    },
  };
  const firstUrl = replaceSelfVoiceObjectUrl('', new Blob(['a']), fakeUrlApi);
  assert.equal(firstUrl, 'blob:speakup-self-1');
  assert.deepEqual(revokedUrls, []);
  const secondUrl = replaceSelfVoiceObjectUrl(firstUrl, new Blob(['b']), fakeUrlApi);
  assert.equal(secondUrl, 'blob:speakup-self-2');
  assert.deepEqual(revokedUrls, ['blob:speakup-self-1']);

  const ethnicPath = DailyPathResponse.parse(buildFallbackDailyPath('ETHNIC_MINORITY'));
  const reviewTurnPlayer = {
    ...ethnicPath,
    todayLesson: {
      ...ethnicPath.todayLesson,
      turns: [
        {
          ...ethnicPath.todayLesson.turns[1]!,
          turnIndex: 0,
          sourceBucket: 'REVIEW' as const,
        },
      ],
    },
  };
  const previewScore = buildSyntheticPronunciationScore('bản làng', 'CONFUSED', 'ETHNIC_MINORITY');
  const playerWithSelfHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: reviewTurnPlayer,
      apiUrl: 'http://localhost:4000/v1',
      initialScorePreview: previewScore,
      initialSelfAudioUrl: 'blob:http://localhost:3000/self-child-turn',
      onExitToMap: () => {},
    }),
  );
  assert.equal(/leitner/i.test(playerWithSelfHtml), false);
  assert.equal(playerWithSelfHtml.includes('Ôn lại từ quen'), true);
  assert.equal(playerWithSelfHtml.includes('data-testid="hoc.feedback.replay-self"'), true);
  assert.equal(playerWithSelfHtml.includes('Nghe lại giọng con'), true);
  assert.equal(playerWithSelfHtml.includes('data-testid="hoc.feedback.compare-slow"'), true);
  assert.equal(playerWithSelfHtml.includes('So sánh chậm 0,8× (Mẫu → Con)'), true);
  assert.equal(playerWithSelfHtml.includes('data-testid="hoc.ethnic.l1-select"'), true);
  assert.equal(playerWithSelfHtml.includes('data-testid="hoc.ethnic.l1-tip"'), true);
  assertCleanChildHtml(playerWithSelfHtml, 'DailyLessonPlayer Self-Voice & Ethnic L1');

  // 4. All 4 EthnicRegionalNoteId presets stay in memory and pass child guardrails
  assert.equal(ETHNIC_L1_REGIONAL_PRESETS.length, 4);
  try {
    clearAppSession();
    assert.equal(getEthnicRegionalNote(), 'general_north');
    for (const preset of ETHNIC_L1_REGIONAL_PRESETS) {
      setEthnicRegionalNote(preset.id);
      assert.equal(getEthnicRegionalNote(), preset.id);
      for (const pair of ['l/n', 'tr/ch', 'n/ng', 'hỏi/ngã', '']) {
        const tip = resolveEthnicRegionalTip(preset.id, pair);
        assert.equal(tip.includes('%'), false);
        assert.equal(EMOJI_RX.test(tip), false);
        assert.equal(tip.includes('hai bên má'), false);
        assert.equal(tip.includes('lợi trước'), false);
        assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(tip), []);
        assert.deepEqual(scanTextForForbiddenUiTerms(tip), []);
      }
    }
  } finally {
    clearAppSession();
  }
});
