import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Exercise,
  evaluateTranscript,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  AttemptResponse,
} from '@speakup/contracts';
import { AdventureMapView } from '../app/_ui/adventure-map-view';
import {
  ChildPracticeView,
  childSafeExerciseLabel,
  cleanChildDisplayTitle,
} from '../app/_ui/child-practice-view';
import {
  formatSyllableConsistentUnitLabel,
  getExerciseTopicMeta,
  hasQuickTryMinimalContrast,
  inferExerciseTopicKey,
} from '../app/_ui/vietnamese-voice-catalog';
import { AdultAuthPanel } from '../app/components/adult-auth-panel';
import { SpeechGamesHub } from '../app/components/speech-games/hub';
import {
  ChildPracticeGuardNotice,
  StickerAlbumSection,
  WEB_STICKER_CATALOG,
} from '../app/components/ui-kit';

(globalThis as Record<string, unknown>).React = React;

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(TEST_DIR, '..');
const APP_DIR = path.join(WEB_DIR, 'app');
const PUBLIC_DIR = path.join(WEB_DIR, 'public');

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

test('V41-01: childSafeExerciseLabel & cleanChildDisplayTitle strip all editorial/technical prefixes while preserving PICTURE_NAMING masking', () => {
  const baseExercise = Exercise.parse({
    id: '00000000-0000-4000-8000-000000004101',
    title: 'Âm cuối -T/-C: cát biển',
    targetText: 'cát biển',
    acceptedAnswers: ['cát biển'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/bien-xanh.wav',
    promptImage: '/illustrations/items/bai-bien.svg',
  });

  assert.equal(
    childSafeExerciseLabel({ ...baseExercise, title: 'Âm cuối -T/-C: cát biển' }, 0),
    'cát biển',
  );
  assert.equal(cleanChildDisplayTitle('Âm cuối -T/-C: cát biển'), 'Cát biển');

  assert.equal(
    childSafeExerciseLabel({ ...baseExercise, title: 'Luyện cụm từ: đồng hồ' }, 0),
    'đồng hồ',
  );
  assert.equal(cleanChildDisplayTitle('Luyện cụm từ: đồng hồ'), 'Đồng hồ');

  const extraEditorialCases: ReadonlyArray<[string, string, string]> = [
    ['Âm đầu TR/CH: cây tre (đối chiếu ô che)', 'cây tre', 'Cây tre'],
    ['Luyện từ đơn: quả bưởi', 'quả bưởi', 'Quả bưởi'],
    ['Luyện câu ngắn: bé đội nón lá', 'bé đội nón lá', 'Bé đội nón lá'],
    ['Cặp tối thiểu -N/-NG: đèn bàn (cặp cây bàng)', 'đèn bàn', 'Đèn bàn'],
    ['Truyện kể miền quê: Đàn trâu về bản', 'Đàn trâu về bản', 'Đàn trâu về bản'],
    ['Nhóm âm S/X: giọt sương', 'giọt sương', 'Giọt sương'],
    ['Thanh hỏi: quyển vở', 'quyển vở', 'Quyển vở'],
    ['Thanh ngã: mâm cỗ', 'mâm cỗ', 'Mâm cỗ'],
  ];

  for (const [rawTitle, expectedSafe, expectedDisplay] of extraEditorialCases) {
    assert.equal(
      childSafeExerciseLabel({ ...baseExercise, title: rawTitle }, 0),
      expectedSafe,
      `Expected childSafeExerciseLabel("${rawTitle}") === "${expectedSafe}"`,
    );
    assert.equal(
      cleanChildDisplayTitle(rawTitle),
      expectedDisplay,
      `Expected cleanChildDisplayTitle("${rawTitle}") === "${expectedDisplay}"`,
    );
  }

  assert.equal(
    childSafeExerciseLabel(
      { ...baseExercise, title: 'Gọi tên tranh: cát biển', interactionMode: 'PICTURE_NAMING' },
      0,
    ),
    'Đố tranh vui',
  );
});

test('V41-02: Word-boundary-safe getExerciseTopicMeta classifies nature, ocean, clothing, fruit & food items accurately without substring leaks', () => {
  // Nature & village items (both without topic and with foil-tainted DB topics)
  assert.equal(
    getExerciseTopicMeta({ title: 'Ngọn cỏ', targetText: 'ngọn cỏ' }).key,
    'thiên nhiên',
  );
  assert.equal(
    getExerciseTopicMeta({ title: 'Ngọn cỏ', targetText: 'ngọn cỏ', topic: 'nghề nghiệp' }).key,
    'thiên nhiên',
  );
  assert.equal(
    getExerciseTopicMeta({ title: 'Bản làng', targetText: 'bản làng' }).key,
    'thiên nhiên',
  );
  assert.equal(
    getExerciseTopicMeta({ title: 'Bản làng', targetText: 'bản làng', topic: 'trường học' }).key,
    'thiên nhiên',
  );
  assert.equal(
    getExerciseTopicMeta({ title: 'Bùn non', targetText: 'bùn non' }).key,
    'thiên nhiên',
  );
  assert.equal(
    getExerciseTopicMeta({ title: 'Bùn non', targetText: 'bùn non' }).islandId,
    'nature',
  );

  // Ocean & beach items
  assert.equal(
    getExerciseTopicMeta({ title: 'Âm cuối -T/-C: cát biển', targetText: 'cát biển' }).key,
    'cá và biển',
  );
  assert.equal(
    getExerciseTopicMeta({ title: 'San hô rực rỡ', targetText: 'san hô' }).key,
    'cá và biển',
  );
  assert.equal(
    getExerciseTopicMeta({ title: 'Rùa biển', targetText: 'rùa biển' }).key,
    'cá và biển',
  );

  // Enriched clothing, fruit & Vietnamese everyday food items
  assert.equal(
    inferExerciseTopicKey({ title: 'Nón lá', targetText: 'nón lá' }),
    'quần áo',
  );
  assert.equal(
    inferExerciseTopicKey({ title: 'Quả bưởi', targetText: 'quả bưởi' }),
    'trái cây',
  );
  assert.equal(
    inferExerciseTopicKey({ title: 'Quả khế', targetText: 'quả khế' }),
    'trái cây',
  );
  assert.equal(
    inferExerciseTopicKey({ title: 'Bánh cuốn', targetText: 'bánh cuốn' }),
    'thức ăn',
  );
  assert.equal(
    inferExerciseTopicKey({ title: 'Xôi gấc', targetText: 'xôi gấc' }),
    'thức ăn',
  );
  assert.equal(
    inferExerciseTopicKey({ title: 'Kẹo lạc', targetText: 'kẹo lạc' }),
    'thức ăn',
  );

  // Word-boundary safety: substrings like "kien" inside "mắt kiếng" or "trung" inside "trung thu" must NOT misclassify
  assert.equal(
    inferExerciseTopicKey({ title: 'Đêm Trung thu', targetText: 'trung thu' }),
    'mùa và lễ Tết',
  );
  assert.equal(
    inferExerciseTopicKey({ title: 'Mắt kiếng', targetText: 'mắt kiếng' }),
    'thiên nhiên',
  );

  // V41 Round-1 SLP topic overrides
  assert.equal(
    inferExerciseTopicKey({ title: 'Ngả lưng', targetText: 'ngả lưng' }),
    'hành động',
  );
  assert.equal(
    inferExerciseTopicKey({ title: 'Nhịp trống', targetText: 'nhịp trống' }),
    'trường học',
  );
  assert.equal(
    inferExerciseTopicKey({ title: 'Cục gôm', targetText: 'cục gôm' }),
    'đồ dùng học tập',
  );
  assert.equal(
    inferExerciseTopicKey({ title: 'Muỗng gỗ', targetText: 'muỗng gỗ' }),
    'đồ bếp',
  );
  assert.equal(
    inferExerciseTopicKey({ title: 'Banh da', targetText: 'banh da' }),
    'đồ chơi',
  );

  // Syllable-consistent unit badge labels
  assert.equal(formatSyllableConsistentUnitLabel('no', 'WORD'), 'Từ đơn');
  assert.equal(formatSyllableConsistentUnitLabel('bản làng', 'WORD'), 'Từ 2 tiếng');
  assert.equal(formatSyllableConsistentUnitLabel('bé đội nón', 'PHRASE'), 'Cụm từ');
  assert.equal(formatSyllableConsistentUnitLabel('cánh diều bay cao', 'PHRASE'), 'Cụm từ');
  assert.equal(
    formatSyllableConsistentUnitLabel('bé đội nón lá ra đồng', 'SENTENCE'),
    'Câu ngắn',
  );

  // Quick-try minimal pair phonological contrast filter
  assert.equal(hasQuickTryMinimalContrast('vẻ đẹp', 'vẽ tranh', 'hỏi/ngã'), true);
  assert.equal(hasQuickTryMinimalContrast('bản làng', 'bảng phấn', 'n/ng'), true);
  assert.equal(hasQuickTryMinimalContrast('no', 'lo', 'l/n'), true);
  assert.equal(hasQuickTryMinimalContrast('nước sôi', 'đĩa xôi', 's/x'), true);
  assert.equal(hasQuickTryMinimalContrast('cây tre', 'ô che', 'tr/ch'), true);
  assert.equal(hasQuickTryMinimalContrast('củ sả', 'ngã tư', 'hỏi/ngã'), false);
  assert.equal(hasQuickTryMinimalContrast('bùn non', 'bừng sáng', 'n/ng'), false);
  assert.equal(hasQuickTryMinimalContrast('ngọn cỏ', 'nghệ gốm', 'ng/ngh'), false);
});

test('V41-03: Collectible Vietnamese Childhood Sticker Book renders 12 rich 64x64 SVGs, filter pills, spotlight rhyme bar, and zero rotation overlap', () => {
  assert.equal(WEB_STICKER_CATALOG.length, 12);

  const albumHtml = renderToStaticMarkup(
    React.createElement(StickerAlbumSection, {
      unlockedIds: ['sticker-01', 'sticker-02'],
      totalSessions: 4,
    }),
  );

  assert.equal(albumHtml.includes('data-testid="child.album.section"'), true);
  assert.equal(albumHtml.includes('data-testid="child.album.filter-all"'), true);
  assert.equal(albumHtml.includes('data-testid="child.album.filter-unlocked"'), true);
  assert.equal(albumHtml.includes('data-testid="child.album.filter-locked"'), true);
  assert.equal(albumHtml.includes('Tất cả (12)'), true);
  assert.equal(albumHtml.includes('Đã mở (4)'), true);
  assert.equal(albumHtml.includes('Sắp mở (8)'), true);
  assert.equal(
    albumHtml.includes(
      'Chạm từng nhãn dán để nghe chuông nhạc và đọc câu vè tuổi thơ · Mở hình mới sau mỗi buổi tập cùng người lớn!',
    ),
    true,
  );
  assert.equal(albumHtml.includes('không tính theo độ khớp hay chuỗi ngày'), false);

  // Spotlight rhyme bar right above grid with 40x40 mini emblem + Nghe chuông button
  assert.equal(albumHtml.includes('data-testid="child.album.spotlight"'), true);
  assert.equal(albumHtml.includes('data-testid="child.album.spotlight-chime"'), true);
  assert.equal(albumHtml.includes('Nghe chuông'), true);
  assert.equal(albumHtml.includes('Sao nhỏ lấp lánh:'), true);
  const spotlightMiniSvgMatches =
    albumHtml.match(/<svg[^>]*class="sticker-badge-svg"[^>]*width="40"[^>]*height="40"/g) ?? [];
  assert.equal(spotlightMiniSvgMatches.length, 1);

  // 12 rich 64x64 SVGs + interactive role="button" cards
  for (const item of WEB_STICKER_CATALOG) {
    assert.equal(
      albumHtml.includes(`data-testid="child.album.sticker.${item.id}"`),
      true,
      `Missing sticker card ${item.id}`,
    );
  }
  const badgeSvgMatches =
    albumHtml.match(/<svg[^>]*class="sticker-badge-svg"[^>]*width="64"[^>]*height="64"/g) ?? [];
  assert.equal(badgeSvgMatches.length, 12);
  const interactiveCardMatches =
    albumHtml.match(/role="button"[^>]*tabindex="0"[^>]*data-testid="child\.album\.sticker\./g) ??
    [];
  assert.equal(interactiveCardMatches.length, 12);

  const plainText = stripHtmlTags(albumHtml);
  assert.equal(plainText.includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(plainText), []);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(plainText), []);

  // Verify child.css removes resting rotation overlap (transform: none) on .child-sticker-book-panel .sticker-card
  const childCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'child.css'), 'utf8');
  assert.match(
    childCss,
    /\.child-sticker-book-panel\s+\.sticker-card[\s\S]*?border-radius:\s*18px;[\s\S]*?transform:\s*none;/,
  );
});

test('V41-04: Tactile CHOICE_SPEAK renders .choice-speak-card without inline styles while keeping B-04 PICTURE_NAMING identical HTML intact', () => {
  const choiceHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeGuardNotice, {
      interactionMode: 'CHOICE_SPEAK',
      exerciseId: '00000000-0000-4000-8000-000000004104',
      targetText: 'con chó',
      acceptedAnswers: ['con chó', 'chó', 'con mèo', 'mèo'],
      selectedChoiceOption: 'con chó',
    }),
  );

  assert.equal(choiceHtml.includes('data-testid="child.practice.choice-option-0"'), true);
  assert.equal(choiceHtml.includes('data-testid="child.practice.choice-option-1"'), true);
  assert.equal(choiceHtml.includes('chip-btn choice-speak-card active'), true);
  assert.equal(choiceHtml.includes('chip-btn choice-speak-card"'), true);
  assert.equal(choiceHtml.includes('style="'), false, 'CHOICE_SPEAK options must not use inline styles');
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(choiceHtml)), []);

  // B-04 Guardrail: PICTURE_NAMING ChildPracticeGuardNotice & terminal TARGET_MATCHED vs NOT_MATCHED stay 100% identical
  const pictureGuardHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeGuardNotice, {
      interactionMode: 'PICTURE_NAMING',
      targetText: 'con mèo',
    }),
  );
  assert.equal(
    pictureGuardHtml,
    '<div data-testid="child.practice.picture-naming-prompt"><p class="child-guard-prompt">Đây là gì nhỉ? Mình nhìn hình và gọi tên nhé!</p></div>',
  );

  const pictureEx = {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Gọi tên con mèo',
    targetText: 'con mèo',
    acceptedAnswers: ['con mèo', 'mèo'],
    contentUnit: 'PHRASE' as const,
    interactionMode: 'PICTURE_NAMING' as const,
    version: 1,
    maxAttempts: 5,
    modelAudio: null,
    promptImage: '/cat.svg',
  };
  const baseEval = evaluateTranscript({
    transcript: 'con mèo',
    acceptedAnswers: ['con mèo'],
    recognitionConfidence: null,
  });
  const baseCompleted = {
    attemptId: '44444444-4444-4444-8444-444444444444',
    sessionId: '55555555-5555-4555-8555-555555555555',
    jobStatus: 'COMPLETED' as const,
    errorCode: null,
    speech: null,
    createdAt: '2026-10-27T00:00:00.000Z',
    completedAt: '2026-10-27T00:00:02.000Z',
  };
  const matchedHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [pictureEx],
      exerciseId: pictureEx.id,
      exercise: pictureEx,
      stage: 'FEEDBACK',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: AttemptResponse.parse({
        ...baseCompleted,
        feedbackCode: 'TARGET_MATCHED',
        evaluation: { ...baseEval, feedbackCode: 'TARGET_MATCHED' },
      }),
      progress: null,
      gateSeed: 101,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  const notMatchedHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [pictureEx],
      exerciseId: pictureEx.id,
      exercise: pictureEx,
      stage: 'FEEDBACK',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: AttemptResponse.parse({
        ...baseCompleted,
        feedbackCode: 'NOT_MATCHED',
        evaluation: { ...baseEval, feedbackCode: 'NOT_MATCHED' },
      }),
      progress: null,
      gateSeed: 101,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(matchedHtml, notMatchedHtml);
});

test('V41-05: Guest Home 5-Group Quick-Try & Child Catalog 5-World Filter in page.tsx reference verified media assets and warm family copy', () => {
  const homeDir = path.join(APP_DIR, '_home');
  const pageSrc = [
    path.join(APP_DIR, 'page.tsx'),
    ...(fs.existsSync(homeDir)
      ? fs.readdirSync(homeDir).filter(n => /\.(ts|tsx)$/.test(n)).map(n => path.join(homeDir, n))
      : []),
  ]
    .map(f => fs.readFileSync(f, 'utf8'))
    .join('\n');

  assert.equal(
    pageSrc.includes('Giọng mẫu Bắc – Nam tự nhiên cùng 30 chủ đề gần gũi đời sống.'),
    true,
  );
  assert.equal(
    pageSrc.includes('<span>3 vai trò chính (Phụ huynh · Chuyên viên · Quản trị) trên cùng hệ thống.</span>'),
    false,
  );
  assert.equal(pageSrc.includes('Thử ngay 5 nhóm âm &amp; giọng mẫu'), true);

  for (const slug of ['ln', 'sx', 'trch', 'hoinga', 'nng']) {
    assert.equal(
      pageSrc.includes(`slug: '${slug}'`),
      true,
      `Missing quick-try contrast group slug "${slug}"`,
    );
  }
  assert.equal(pageSrc.includes('data-testid={`home.quicktry.group-${group.slug}`}'), true);

  for (const worldId of ['all', 'nature', 'animals', 'home', 'feast', 'social']) {
    assert.equal(
      pageSrc.includes(`id: '${worldId}'`),
      true,
      `Missing child catalog world filter "${worldId}"`,
    );
  }
  assert.equal(pageSrc.includes('data-testid={`child.catalog.world-${world.id}`}'), true);

  // Every curated /audio/... and /illustrations/... path in page.tsx must exist physically in apps/web/public
  const assetRefs = [
    ...pageSrc.matchAll(/['"](\/(?:audio|illustrations)\/[^'"]+\.(?:wav|svg|png))['"]/g),
  ].map(m => m[1]!);
  assert.ok(assetRefs.length >= 40, `Expected >= 40 curated media refs (20 audio + 20 svg), got ${assetRefs.length}`);
  for (const relAsset of assetRefs) {
    assert.equal(
      fs.existsSync(path.join(PUBLIC_DIR, relAsset)),
      true,
      `Missing physical public asset referenced in page.tsx: ${relAsset}`,
    );
  }

  // Round-1 BA upgrades: verified minimal pairs, concise contrast sub-caption, dynamic Voice Lab CTA, 2.606 count, and unified 4x2 child catalog
  assert.equal(pageSrc.includes("targetText: 'vẻ đẹp'"), true);
  assert.equal(pageSrc.includes("minimalPairText: 'vẽ tranh'"), true);
  assert.equal(pageSrc.includes("targetText: 'bản làng'"), true);
  assert.equal(pageSrc.includes("minimalPairText: 'bảng phấn'"), true);
  assert.equal(pageSrc.includes("targetText: 'củ sả'"), false);
  assert.equal(pageSrc.includes("targetText: 'con trăn'"), false);
  assert.equal(pageSrc.includes('`Đối âm: “${item.minimalPairText}”`'), true);
  assert.equal(
    pageSrc.includes('`/voice-lab?group=${encodeURIComponent(activeQuickTryGroupMeta.pairGroup)}`'),
    true,
  );
  assert.equal(pageSrc.includes('`Nói thử ${activeQuickTryGroupMeta.shortBadge}`'), true);
  assert.equal(pageSrc.includes('1.606'), false);
  assert.equal(pageSrc.includes('2.606'), true);
  assert.equal(
    pageSrc.includes('Kho bài nói theo thế giới ({filteredCatalogItems.length} bài)'),
    true,
  );
  assert.equal(pageSrc.includes('Thư viện người lớn'), true);
  assert.equal(pageSrc.includes('lesson-selector-grid'), false);
  assert.equal(pageSrc.includes('const quickItems ='), false);

  const childCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'child.css'), 'utf8');
  assert.match(
    childCss,
    /@media\s*\(max-width:\s*720px\)[\s\S]*?\.child-catalog-world-pills[\s\S]*?display:\s*grid;[\s\S]*?grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/,
  );
  assert.match(
    childCss,
    /@media\s*\(min-width:\s*900px\)[\s\S]*?\.child-stage-disclosures[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
  );
});

test('V41-06: AdultAuthPanel login de-clutter, AdventureMapView harmonized world pills, ChildPracticeView idle status, and SpeechGamesHub desktop meta row', () => {
  // 1. AdultAuthPanel omits duplicate heading & subtitle in default LOGIN mode
  const authLoginHtml = renderToStaticMarkup(
    React.createElement(AdultAuthPanel, {
      apiUrl: 'http://localhost:4000/v1',
      onAuthenticated: () => {},
    }),
  );
  assert.equal(authLoginHtml.includes('Chào mừng trở lại'), false);
  assert.equal(
    authLoginHtml.includes('Dành cho bố mẹ. Bảo mật bằng mã gửi qua email.'),
    false,
  );

  // 2. AdventureMapView uses vibrant child-world-pill, short stage badge, warm prompt, and topic + unit station subtitle
  const sampleEx = Exercise.parse({
    id: '00000000-0000-4000-8000-000000004106',
    title: 'Nón lá',
    targetText: 'nón lá',
    acceptedAnswers: ['nón lá'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    curriculumStage: 'STAGE_1_ARTICULATION',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/ln-v1/ln-mp-n-no-lo.wav',
    promptImage: '/illustrations/ln-v1/ln-bung-no.svg',
  });
  const mapHtml = renderToStaticMarkup(
    React.createElement(AdventureMapView, {
      exercises: [sampleEx],
      selectedExerciseId: sampleEx.id,
      childCurrentStage: 'STAGE_1_ARTICULATION',
      onStartStation: () => {},
    }),
  );
  assert.equal(mapHtml.includes('chip-btn child-world-pill tone-neutral active'), true);
  assert.equal(mapHtml.includes('chip-btn child-world-pill tone-teal'), true);
  assert.equal(mapHtml.includes('Đang mở · Bậc 1'), true);
  assert.equal(mapHtml.includes('Chọn một chặng bên dưới để cất lời cùng Chim Chích'), true);
  assert.equal(mapHtml.includes('Trang phục gọn gàng · Từ đơn'), true);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(mapHtml)), []);

  // 3. ChildPracticeView renders non-repetitive 'Sẵn sàng cùng bé' status when IDLE
  const idlePracticeHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [sampleEx],
      exerciseId: sampleEx.id,
      exercise: sampleEx,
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
      gateSeed: 101,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(idlePracticeHtml.includes('Sẵn sàng cùng bé'), true);

  // 4. SpeechGamesHub renders non-repetitive eyebrow and .sg-hub-meta-row wrapper
  const hubHtml = renderToStaticMarkup(
    React.createElement(SpeechGamesHub, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'tok-test',
      childId: '00000000-0000-4000-8000-000000000077',
      childNickname: 'Bé Mây',
    }),
  );
  assert.equal(hubHtml.includes('SÂN CHƠI GIỌNG NÓI · CÙNG CHIM CHÍCH'), true);
  assert.equal(hubHtml.includes('GÓC TRÒ CHƠI LUYỆN NÓI · CÙNG CHIM CHÍCH'), false);
  assert.equal(hubHtml.includes('Góc Trò chơi Luyện nói'), true);
  assert.equal(hubHtml.includes('sg-hub-meta-row'), true);
  assert.equal(hubHtml.includes('sg-hub-filter-details'), true);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(hubHtml)), []);
});

test('V41-07: Scoped ST9-06 bidirectional CSS <-> JSX class parity for child.css, speech-games.css, and child/guest partition TSX files with zero !important', () => {
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });

  const allCssFiles = walk(APP_DIR).filter(f => f.endsWith('.css'));
  const combinedCss = allCssFiles.map(f => fs.readFileSync(f, 'utf8')).join('\n');

  const childCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'child.css'), 'utf8');
  const speechGamesCss = fs.readFileSync(
    path.join(APP_DIR, 'components', 'speech-games', 'speech-games.css'),
    'utf8',
  );
  assert.equal(childCss.includes('!important'), false, 'child.css must have zero !important');
  assert.equal(
    speechGamesCss.includes('!important'),
    false,
    'speech-games.css must have zero !important',
  );

  const definedClasses = new Set<string>();
  for (const match of combinedCss.matchAll(/\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) {
    if (match[1]) definedClasses.add(match[1]);
  }

  const usedJsxClasses = new Set<string>();
  const sourceFiles = walk(APP_DIR).filter(f => f.endsWith('.ts') || f.endsWith('.tsx'));
  const homeSubDir = path.join(APP_DIR, '_home');
  const partitionFiles = new Set([
    path.join(APP_DIR, 'page.tsx'),
    ...(fs.existsSync(homeSubDir)
      ? fs.readdirSync(homeSubDir).filter(n => /\.(ts|tsx)$/.test(n)).map(n => path.join(homeSubDir, n))
      : []),
    path.join(APP_DIR, 'components', 'adult-auth-panel.tsx'),
    path.join(APP_DIR, 'components', 'ui-kit.tsx'),
    path.join(APP_DIR, '_ui', 'child-practice-view.tsx'),
    path.join(APP_DIR, '_ui', 'adventure-map-view.tsx'),
    path.join(APP_DIR, 'components', 'speech-games', 'hub.tsx'),
  ]);
  const missingInPartition: string[] = [];

  for (const filePath of sourceFiles) {
    const src = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(APP_DIR, filePath);
    const isOwned = partitionFiles.has(filePath);
    const recordClass = (tok: string) => {
      usedJsxClasses.add(tok);
      if (isOwned && !definedClasses.has(tok)) {
        missingInPartition.push(`${tok} (${rel})`);
      }
    };

    for (const m of src.matchAll(/className\s*=\s*['"]([^'"]+)['"]/g)) {
      for (const tok of (m[1] ?? '').trim().split(/\s+/)) {
        if (tok) recordClass(tok);
      }
    }
    for (const tm of src.matchAll(/className\s*=\s*\{\s*`([^`]*)`\s*\}/g)) {
      const cleaned = (tm[1] ?? '').replace(/\$\{[\s\S]*?\}/g, ' ');
      for (const tok of cleaned.trim().split(/\s+/)) {
        if (tok && /^[a-z][a-z0-9_-]*$/.test(tok) && !tok.endsWith('-')) {
          recordClass(tok);
        }
      }
    }
    for (const m of src.matchAll(/className\s*=\s*\{([\s\S]*?)\}/g)) {
      const expr = (m[1] ?? '').replace(/[!=]==?\s*['"][^'"]*['"]/g, '');
      for (const sm of expr.matchAll(/['"]([a-zA-Z0-9_\s-]+)['"]/g)) {
        for (const tok of (sm[1] ?? '').trim().split(/\s+/)) {
          if (tok && /^[a-z][a-z0-9_-]*$/.test(tok)) {
            recordClass(tok);
          }
        }
      }
      for (const tm of expr.matchAll(/`([^`]+)`/g)) {
        const cleaned = (tm[1] ?? '').replace(/\$\{[^}]+\}/g, ' ');
        for (const tok of cleaned.trim().split(/\s+/)) {
          if (tok && /^[a-z][a-z0-9_-]*$/.test(tok) && !tok.endsWith('-')) {
            recordClass(tok);
          }
        }
      }
    }
  }

  assert.deepEqual(missingInPartition, []);

  // Reverse parity on child.css: zero orphan selectors
  const dynamicTemplateClasses = new Set<string>([
    'sr-only',
    'state-idle',
    'state-ready',
    'state-too_quiet',
    'state-too_loud',
    'tone-teal',
    'tone-amber',
    'tone-purple',
    'tone-neutral',
    'tone-coral',
    'tone-sun',
    'tone-mint',
    'tone-sky',
    'tone-grape',
    'pop-btn-primary',
  ]);
  const childCssClean = childCss
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@keyframes\s+[\w-]+\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '');
  const childCssClasses = new Set<string>();
  for (const match of childCssClean.matchAll(/(?<![0-9])\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) {
    if (match[1]) childCssClasses.add(match[1]);
  }
  const orphanedChildClasses = [...childCssClasses].filter(
    cls => !usedJsxClasses.has(cls) && !dynamicTemplateClasses.has(cls),
  );
  assert.deepEqual(orphanedChildClasses, []);
});
