import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  type ExerciseSnapshot,
} from '@speakup/contracts';
import {
  DEFAULT_GUEST_SHOWCASE_DECK,
  LandingSegmentedShowcase,
  isCarrierSyllableContrastPair,
  isGenuinePhonologicalMinimalPair,
  isStrictWholePhraseMinimalPair,
  selectDiverseShowcaseCards,
  stripShowcaseEditorialPrefix,
} from '../app/_ui/landing-showcase';
import {
  NON_LA_MINIMAL_PAIR_DECK,
  NonLaVoiceLab,
  VOICE_LAB_CONTRAST_GROUPS,
  resolveVoiceLabGroupFromSearch,
} from '../app/_ui/non-la-voice-lab';
import {
  SagittalVocalTractCoach,
  inferVocalTractMode,
} from '../app/_ui/sagittal-vocal-tract-coach';

const PUBLIC_DIR = resolve(process.cwd(), 'apps/web/public');
const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

test('V41-01: All 10 VOICE_LAB_CONTRAST_GROUPS expose >= 4 verified dual-WAV cards with 4D mouth assets and zero forbidden terms', () => {
  const expectedKeys = [
    'l/n',
    'tr/ch',
    's/x',
    'r/d/gi',
    'ng/ngh',
    'c/k/q',
    'hỏi/ngã',
    'n/ng',
    't/c',
    'm/p',
  ] as const;

  assert.deepEqual(
    VOICE_LAB_CONTRAST_GROUPS.map(group => group.key),
    [...expectedKeys],
  );
  assert.equal(VOICE_LAB_CONTRAST_GROUPS[0]?.cards, NON_LA_MINIMAL_PAIR_DECK);

  const seenCardIds = new Set<string>();
  let primaryMinimalPairCount = 0;

  for (const group of VOICE_LAB_CONTRAST_GROUPS) {
    assert.equal(
      group.sagittalPairHint,
      group.key,
      `Group ${group.key} must set sagittalPairHint === '${group.key}'`,
    );
    assert.ok(
      group.cards.length >= 4,
      `Group ${group.key} must expose >= 4 minimal-pair cards, got ${group.cards.length}`,
    );
    assert.deepEqual(scanTextForForbiddenUiTerms(`${group.label} ${group.shortCue}`), []);

    const primaryCards = group.key === 'l/n' ? group.cards.slice(0, 6) : group.cards;
    primaryMinimalPairCount += primaryCards.length;
    if (group.key !== 'ng/ngh' && group.key !== 'c/k/q') {
      for (const primaryCard of primaryCards) {
        assert.equal(
          isCarrierSyllableContrastPair(
            primaryCard.targetText,
            primaryCard.contrastText,
            group.key,
          ),
          true,
          `Primary Voice Lab card ${primaryCard.id} (${primaryCard.targetText} <-> ${primaryCard.contrastText}) must have true single-feature contrast for ${group.key}`,
        );
      }
    }

    for (const card of group.cards) {
      assert.equal(seenCardIds.has(card.id), false, `Duplicate Voice Lab card id: ${card.id}`);
      seenCardIds.add(card.id);

      assert.notEqual(
        card.targetText.trim().toLocaleLowerCase('vi-VN'),
        card.contrastText.trim().toLocaleLowerCase('vi-VN'),
        `Card ${card.id} must have distinct targetText vs contrastText`,
      );

      for (const relPath of [card.targetAudioPath, card.contrastAudioPath, card.mouthAsset4d]) {
        const diskPath = resolve(PUBLIC_DIR, relPath.replace(/^\//, ''));
        assert.equal(
          existsSync(diskPath),
          true,
          `Missing Voice Lab asset on disk for ${card.id}: ${diskPath}`,
        );
      }

      const cardCopy = [
        card.title,
        card.pairBadge,
        card.contrastBadge ?? '',
        card.targetText,
        card.contrastText,
        card.targetSampleNote,
        card.contrastSampleNote,
        card.articulationTip,
      ].join(' ');
      assert.equal(cardCopy.includes('%'), false, `Card ${card.id} copy must not contain %`);
      assert.equal(EMOJI_RX.test(cardCopy), false, `Card ${card.id} copy must not contain emojis`);
      assert.deepEqual(scanTextForForbiddenUiTerms(cardCopy), []);
      assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(cardCopy), []);
    }
  }

  assert.equal(
    primaryMinimalPairCount,
    49,
    `Expected 49 primary Voice Lab cards across 10 groups, got ${primaryMinimalPairCount}`,
  );

  // Verify initial 6 L/N badges are concise for single-line horizontal baseline alignment
  assert.deepEqual(
    NON_LA_MINIMAL_PAIR_DECK.slice(0, 6).map(card => card.pairBadge),
    ['Thanh ngang', 'Nguyên âm mở', 'Thanh hỏi', 'Thanh huyền', 'Vần khép -ên', 'Thanh nặng'],
  );
  for (const lnCard of NON_LA_MINIMAL_PAIR_DECK.slice(0, 6)) {
    assert.equal(lnCard.contrastBadge, 'Đối chiếu B · Cặp L / N');
  }

  // Verify ?group= URL query helper resolves all 10 groups cleanly
  assert.equal(resolveVoiceLabGroupFromSearch('?group=s%2Fx')?.key, 's/x');
  assert.equal(resolveVoiceLabGroupFromSearch('?group=r%2Fd%2Fgi')?.key, 'r/d/gi');
  assert.equal(resolveVoiceLabGroupFromSearch('?group=ng%2Fngh')?.key, 'ng/ngh');
  assert.equal(resolveVoiceLabGroupFromSearch('?group=c%2Fk%2Fq')?.key, 'c/k/q');
  assert.equal(resolveVoiceLabGroupFromSearch('?group=h%E1%BB%8Fi%2Fng%C3%A3')?.key, 'hỏi/ngã');
  assert.equal(resolveVoiceLabGroupFromSearch('?group=m%2Fp')?.key, 'm/p');
  assert.equal(resolveVoiceLabGroupFromSearch('?group=unknown'), null);
});

test('V41-01b: SagittalVocalTractCoach resolves 16 distinct anatomical modes across all 8 phonological groups (bilabial seal, F0 pitch guides, apical R, alveolar/velar codas)', () => {
  // Backwards-compatible existing modes
  assert.equal(inferVocalTractMode('no', 'l/n'), 'N_NASAL');
  assert.equal(inferVocalTractMode('lo', 'l/n'), 'L_LATERAL');
  assert.equal(inferVocalTractMode('bụi tre', 'tr/ch'), 'TR_RETROFLEX');
  assert.equal(inferVocalTractMode('lá che', 'tr/ch'), 'CH_PALATAL');
  assert.equal(inferVocalTractMode('ven sông', 's/x'), 'S_FRICATIVE');
  assert.equal(inferVocalTractMode('xông hơi', 's/x'), 'X_ALVEOLAR');
  assert.equal(inferVocalTractMode('ngôi sao', 'ng/ngh'), 'NG_VELAR');

  // 10 new anatomically authentic modes across the remaining 5 contrast groups (never falling back to N_NASAL / L_LATERAL / TR_RETROFLEX)
  assert.equal(inferVocalTractMode('suối reo', 'r/d/gi'), 'R_APICAL');
  assert.equal(inferVocalTractMode('gieo hạt', 'r/d/gi'), 'D_GI_ALVEOLAR');
  assert.equal(inferVocalTractMode('da tay', 'r/d/gi'), 'D_GI_ALVEOLAR');

  assert.equal(inferVocalTractMode('cổ áo', 'hỏi/ngã'), 'TONE_HOI_DIP');
  assert.equal(inferVocalTractMode('cỗ Tết', 'hỏi/ngã'), 'TONE_NGA_GLOTTAL');

  assert.equal(inferVocalTractMode('bản làng', 'n/ng'), 'CODA_N_ALVEOLAR');
  assert.equal(inferVocalTractMode('bảng phấn', 'n/ng'), 'CODA_NG_VELAR');

  assert.equal(inferVocalTractMode('lát bánh', 't/c'), 'CODA_T_ALVEOLAR');
  assert.equal(inferVocalTractMode('lác đác', 't/c'), 'CODA_C_VELAR');

  assert.equal(inferVocalTractMode('tấm ván', 'm/p'), 'CODA_M_BILABIAL');
  assert.equal(inferVocalTractMode('tấp bến', 'm/p'), 'CODA_P_BILABIAL');
  assert.equal(inferVocalTractMode('bắp cải', 'm/p'), 'CODA_P_BILABIAL');

  // Verify S_FRICATIVE cue update, bilabial closed-lips SVG seal, and Hỏi/Ngã F0 pitch guides
  const sHtml = renderToStaticMarkup(
    React.createElement(SagittalVocalTractCoach, {
      targetText: 'ven sông',
      contrastText: 'xông hơi',
      phonologicalPair: 's/x',
    }),
  );
  assert.equal(
    sHtml.includes('Nâng nhẹ đầu lưỡi hướng vòm trước, thổi luồng hơi ấm êm'),
    true,
  );

  const mpHtml = renderToStaticMarkup(
    React.createElement(SagittalVocalTractCoach, {
      targetText: 'tấm ván',
      contrastText: 'tấp bến',
      phonologicalPair: 'm/p',
    }),
  );
  assert.equal(mpHtml.includes('data-active-mode="CODA_M_BILABIAL"'), true);
  assert.equal(mpHtml.includes('data-lips-closed="true"'), true);
  assert.equal(mpHtml.includes('data-testid="sagittal.bilabial-seal"'), true);
  assert.equal(mpHtml.includes('Đuôi -M (tấm ván)'), true);
  assert.equal(mpHtml.includes('Đuôi -P (tấp bến)'), true);

  const hoiHtml = renderToStaticMarkup(
    React.createElement(SagittalVocalTractCoach, {
      targetText: 'cổ áo',
      contrastText: 'cỗ Tết',
      phonologicalPair: 'hỏi/ngã',
    }),
  );
  assert.equal(hoiHtml.includes('data-active-mode="TONE_HOI_DIP"'), true);
  assert.equal(hoiHtml.includes('data-testid="sagittal.pitch-guide.hoi"'), true);
  assert.equal(hoiHtml.includes('Thanh Hỏi (cổ áo)'), true);
  assert.equal(hoiHtml.includes('Thanh Ngã (cỗ Tết)'), true);

  const ngaHtml = renderToStaticMarkup(
    React.createElement(SagittalVocalTractCoach, {
      targetText: 'cỗ Tết',
      contrastText: 'cổ áo',
      phonologicalPair: 'hỏi/ngã',
    }),
  );
  assert.equal(ngaHtml.includes('data-active-mode="TONE_NGA_GLOTTAL"'), true);
  assert.equal(ngaHtml.includes('data-testid="sagittal.pitch-guide.nga"'), true);

  const rHtml = renderToStaticMarkup(
    React.createElement(SagittalVocalTractCoach, {
      targetText: 'suối reo',
      contrastText: 'gieo hạt',
      phonologicalPair: 'r/d/gi',
    }),
  );
  assert.equal(rHtml.includes('data-active-mode="R_APICAL"'), true);
  assert.equal(rHtml.includes('Âm R (suối reo)'), true);
  assert.equal(rHtml.includes('Âm D/GI (gieo hạt)'), true);

  for (const snippet of [sHtml, mpHtml, hoiHtml, ngaHtml, rHtml]) {
    const plain = stripHtml(snippet);
    assert.equal(plain.includes('%'), false);
    assert.equal(EMOJI_RX.test(snippet), false);
    assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);
  }
});

test('V41-02: Default /voice-lab SSR render keeps l/n (No — Lo) active with 8-group switcher and closed compact utility pill bar', () => {
  const html = renderToStaticMarkup(
    React.createElement(NonLaVoiceLab, {
      apiUrl: 'http://localhost:4000/v1',
      autoProbe: false,
      compact: false,
    }),
  );

  assert.equal(html.includes('Phòng Thử Giọng Nón Lá'), true);
  assert.equal(html.includes('data-testid="voicelab.group-switcher"'), true);
  for (const group of VOICE_LAB_CONTRAST_GROUPS) {
    assert.equal(
      html.includes(`data-testid="voicelab.group-tab.${group.key}"`),
      true,
      `Expected group tab pill for ${group.key}`,
    );
  }

  // Default group l/n and first card No — Lo are active
  assert.match(
    html,
    /<button[^>]*aria-selected="true"[^>]*data-testid="voicelab\.group-tab\.l\/n"|<button[^>]*data-testid="voicelab\.group-tab\.l\/n"[^>]*aria-selected="true"/,
  );
  assert.match(
    html,
    /<button[^>]*aria-pressed="true"[^>]*data-testid="voice-lab\.deck\.ln-mp-no-lo"|<button[^>]*data-testid="voice-lab\.deck\.ln-mp-no-lo"[^>]*aria-pressed="true"/,
  );
  assert.equal(html.includes('No — Lo'), true);
  assert.match(
    html,
    /data-testid="voice-lab\.card-target"[\s\S]*?<strong class="voice-lab-word-display">no<\/strong>/,
  );
  assert.match(
    html,
    /data-testid="voice-lab\.card-contrast"[\s\S]*?<strong class="voice-lab-word-display">lo<\/strong>/,
  );

  // Compact utility pill bar renders 4 closed toggle pills by default
  assert.equal(html.includes('data-testid="voicelab.utility-bar"'), true);
  for (const utilKey of ['compounds', 'custom', 'warmup', 'tones'] as const) {
    const rx = new RegExp(
      `<button[^>]*aria-expanded="false"[^>]*data-testid="voicelab\\.utility\\.${utilKey}"|<button[^>]*data-testid="voicelab\\.utility\\.${utilKey}"[^>]*aria-expanded="false"`,
    );
    assert.match(html, rx, `Utility pill ${utilKey} must be collapsed (aria-expanded="false") by default`);
  }
  assert.equal(html.includes('data-testid="voicelab.drawer.compounds"'), false);
  assert.equal(html.includes('data-testid="voicelab.drawer.custom"'), false);
  assert.equal(html.includes('data-testid="voicelab.drawer.tones"'), false);
  assert.match(
    html,
    /<details[^>]*hidden=""[^>]*data-testid="voice-lab\.mouth-gym-drawer"/,
  );

  const plainText = stripHtml(html);
  assert.equal(plainText.includes('%'), false);
  assert.equal(EMOJI_RX.test(html), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(plainText), []);
});

test('V41-03: LandingSegmentedShowcase renders 44x44 illustration thumbnails, clean prefix-free titles, genuine phonological pairs only, and diverse modes', () => {
  // 1. Editorial prefix stripping
  assert.equal(stripShowcaseEditorialPrefix('Âm cuối -T/-C: bát canh'), 'Bát canh');
  assert.equal(stripShowcaseEditorialPrefix('Luyện cụm từ: bé đội nón lá'), 'Bé đội nón lá');
  assert.equal(stripShowcaseEditorialPrefix('Cặp đối lập: hạt lúa'), 'Hạt lúa');
  assert.equal(stripShowcaseEditorialPrefix('Chặng 2 · Mặt trời'), 'Mặt trời');
  assert.equal(stripShowcaseEditorialPrefix('No (Cặp no ↔ lo)'), 'No');

  // 2. Strict whole-phrase minimal pair detector rejects non-minimal / mismatched-carrier / orthographic foils
  assert.equal(isGenuinePhonologicalMinimalPair('ngọn cỏ', 'nghệ gốm', 'ng/ngh'), false);
  assert.equal(isGenuinePhonologicalMinimalPair('ngọn cỏ', 'nghề gốm', 'ng/ngh'), false);
  assert.equal(isGenuinePhonologicalMinimalPair('ngọn cỏ', 'nghệ gốm'), false);
  assert.equal(isGenuinePhonologicalMinimalPair('bùn non', 'bùng sáng', 'n/ng'), false);
  assert.equal(isGenuinePhonologicalMinimalPair('bùn non', 'bùng sáng'), false);
  assert.equal(isStrictWholePhraseMinimalPair('bùn non', 'bùng sáng', 'n/ng'), false);
  assert.equal(isGenuinePhonologicalMinimalPair('bùn non', 'bừng sáng'), false);
  assert.equal(isGenuinePhonologicalMinimalPair('con cá', 'cây kéo', 'c/k/q'), false);
  assert.equal(isStrictWholePhraseMinimalPair('lát bánh', 'lác đác', 't/c'), false);
  assert.equal(isCarrierSyllableContrastPair('lát bánh', 'lác đác', 't/c'), true);

  assert.equal(isGenuinePhonologicalMinimalPair('no', 'lo', 'l/n'), true);
  assert.equal(isStrictWholePhraseMinimalPair('mười năm', 'mười lăm', 'l/n'), true);
  assert.equal(isStrictWholePhraseMinimalPair('bé nặn', 'bé lặn', 'l/n'), true);
  assert.equal(isStrictWholePhraseMinimalPair('lá non', 'ná lon', 'l/n'), true);
  assert.equal(isStrictWholePhraseMinimalPair('riềng', 'giềng', 'r/d/gi'), true);
  assert.equal(isStrictWholePhraseMinimalPair('cổ giếng', 'cổ riếng', 'r/d/gi'), true);
  assert.equal(isStrictWholePhraseMinimalPair('lát bánh', 'lác bánh', 't/c'), true);

  // 3. Verified disk assets on DEFAULT_GUEST_SHOWCASE_DECK (including Card 4 'bắp cải')
  assert.equal(DEFAULT_GUEST_SHOWCASE_DECK[3]?.targetText, 'bắp cải');
  assert.equal(DEFAULT_GUEST_SHOWCASE_DECK[3]?.phonologicalPair, 'm/p');
  assert.equal(
    DEFAULT_GUEST_SHOWCASE_DECK[3]?.modelAudio,
    '/audio/v40-mega/v40-mp-053-bap-cai.wav',
  );
  assert.equal(DEFAULT_GUEST_SHOWCASE_DECK[3]?.promptImage, '/illustrations/items/bap-cai.svg');
  for (const item of DEFAULT_GUEST_SHOWCASE_DECK) {
    for (const rel of [item.modelAudio, item.southernModelAudio, item.promptImage]) {
      if (!rel) continue;
      const diskPath = resolve(PUBLIC_DIR, rel.replace(/^\//, ''));
      assert.equal(existsSync(diskPath), true, `Missing default showcase asset: ${diskPath}`);
    }
  }

  // 4. Diversity selector & SSR rendering with editorial prefixes, non-minimal pair foil ("bùn non" <-> "bùng sáng"), dual-dialect twin buttons, and PICTURE_NAMING mystery card action
  const mixedPool: ExerciseSnapshot[] = [
    {
      id: '00000000-0000-4000-8000-000000004201',
      title: 'Cặp tối thiểu L/N: mười năm',
      targetText: 'Cặp tối thiểu L/N: mười năm',
      acceptedAnswers: ['mười năm'],
      contentUnit: 'PHRASE',
      interactionMode: 'LISTEN_REPEAT',
      phonologicalPair: 'l/n',
      minimalPairText: 'mười lăm',
      topic: 'số đếm',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/ln-v1/ln-mp-n-no-lo.wav',
      promptImage: '/illustrations/ln-v1/ln-bung-no.svg',
    },
    {
      id: '00000000-0000-4000-8000-000000004202',
      title: 'Cặp đối lập: bùn non',
      targetText: 'bùn non',
      acceptedAnswers: ['bùn non'],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      phonologicalPair: 'n/ng',
      minimalPairText: 'bùng sáng',
      topic: 'thiên nhiên',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/v40-mega/v40-dual-002-hai-dang.wav',
      southernModelAudio: '/audio/v40-mega/v40-dual-002-hai-dang-south.wav',
      promptImage: '',
    },
    {
      id: '00000000-0000-4000-8000-000000004203',
      title: 'Luyện cụm từ: trăng non',
      targetText: 'Luyện cụm từ: trăng non',
      acceptedAnswers: ['trăng non', 'trăng tròn'],
      contentUnit: 'PHRASE',
      interactionMode: 'CHOICE_SPEAK',
      topic: 'thiên nhiên',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/v40-mega/v40-dual-005-trang-non.wav',
      promptImage: '/illustrations/v40-mega/v40-telescope-starry-sky.svg',
    },
    {
      id: '00000000-0000-4000-8000-000000004204',
      title: 'Bắp cải xanh bí mật',
      targetText: 'bắp cải',
      acceptedAnswers: ['bắp cải'],
      contentUnit: 'WORD',
      interactionMode: 'PICTURE_NAMING',
      phonologicalPair: 'm/p',
      topic: 'rau củ',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/v40-mega/v40-mp-053-bap-cai.wav',
      promptImage: '/illustrations/items/bap-cai.svg',
    },
    {
      id: '00000000-0000-4000-8000-000000004205',
      title: 'Bài phụ thêm 1',
      targetText: 'quả na',
      acceptedAnswers: ['quả na'],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      topic: 'trái cây',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/ln-v1/ln-mp-n-na-la.wav',
      promptImage: '/illustrations/ln-v1/ln-qua-na.svg',
    },
    {
      id: '00000000-0000-4000-8000-000000004206',
      title: 'Bài phụ thêm 2',
      targetText: 'bông hoa',
      acceptedAnswers: ['bông hoa'],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      topic: 'thiên nhiên',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/curated-vi/hoa.wav',
      promptImage: '/illustrations/items/bong-hoa.svg',
    },
  ];

  const selected4 = selectDiverseShowcaseCards(mixedPool, 4);
  assert.equal(selected4.length, 4);
  const selectedModes = new Set(selected4.map(item => item.interactionMode));
  assert.equal(selectedModes.has('LISTEN_REPEAT'), true);
  assert.equal(selectedModes.has('CHOICE_SPEAK'), true);
  assert.equal(selectedModes.has('PICTURE_NAMING'), true);
  assert.equal(selected4.some(item => Boolean(item.southernModelAudio)), true);

  const html = renderToStaticMarkup(
    React.createElement(LandingSegmentedShowcase, {
      exercises: mixedPool,
      apiUrl: 'http://localhost:4000/v1',
    }),
  );

  // 44x44 thumbnail wrappers + SVG fallback + dual-dialect twin play buttons + mystery picture CTA
  const thumbMatches = [...html.matchAll(/data-testid="home\.guest\.thumb\.[^"]+"/g)];
  assert.equal(thumbMatches.length, 4);
  assert.equal(html.includes('class="showcase-card-thumb-img"'), true);
  assert.equal(html.includes('class="showcase-card-thumb-svg"'), true);
  assert.equal(html.includes('class="showcase-dual-play-row"'), true);
  assert.equal(
    html.includes('data-testid="home.guest.play-card.00000000-0000-4000-8000-000000004202"'),
    true,
  );
  assert.equal(
    html.includes('data-testid="home.guest.play-south.00000000-0000-4000-8000-000000004202"'),
    true,
  );
  assert.equal(html.includes('href="#home-auth-section"'), true);

  const plainText = stripHtml(html);
  // Editorial prefixes stripped
  assert.equal(plainText.includes('Cặp tối thiểu L/N:'), false);
  assert.equal(plainText.includes('Luyện cụm từ:'), false);
  assert.equal(plainText.includes('Cặp đối lập:'), false);
  assert.equal(plainText.includes('Mười năm'), true);
  assert.equal(plainText.includes('Trăng non'), true);

  // Genuine whole-phrase minimal pair displayed, non-minimal pair ("bùn non" <-> "bùng sáng") suppressed
  assert.equal(plainText.includes('Đối âm: “mười năm” ↔ “mười lăm”'), true);
  assert.equal(plainText.includes('bùng sáng'), false);
  assert.equal(plainText.includes('Giọng Bắc'), true);
  assert.equal(plainText.includes('Giọng Nam'), true);
  assert.equal(plainText.includes('Nghe chậm 0,8× & 1,0×'), true);

  // PICTURE_NAMING answer hidden, replaced by topic mystery title + balanced bottom CTA
  assert.equal(plainText.toLowerCase().includes('bắp cải'), false);
  assert.equal(plainText.includes('Hình đố vui #4'), false);
  assert.equal(plainText.includes('Đố vui tranh · Rau củ tươi xanh'), true);
  assert.equal(plainText.includes('Cùng bé mở tranh'), true);

  // Zero % / emojis / forbidden terms
  assert.equal(plainText.includes('%'), false);
  assert.equal(EMOJI_RX.test(html), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(plainText), []);
});

test('V41-04: Scoped ST9-06 CSS <-> JSX parity for guest.css, non-la-voice-lab.tsx, and landing-showcase.tsx with zero !important', () => {
  const appDir = resolve(process.cwd(), 'apps/web/app');
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const full = join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });

  const allCss = walk(appDir)
    .filter(f => f.endsWith('.css'))
    .map(f => readFileSync(f, 'utf8'))
    .join('\n');
  const definedClasses = new Set<string>();
  for (const m of allCss.matchAll(/\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) {
    if (m[1]) definedClasses.add(m[1]);
  }

  const guestCss = readFileSync(join(appDir, 'styles/guest.css'), 'utf8');
  const pagesCss = readFileSync(join(appDir, 'styles/pages.css'), 'utf8');
  assert.equal(guestCss.includes('!important'), false, 'guest.css must contain zero !important');
  assert.equal(pagesCss.includes('!important'), false, 'pages.css must contain zero !important');
  assert.match(
    pagesCss,
    /\.voice-lab-mascot-bridge\s+\.sagittal-coach-compact\s+\.sagittal-svg\s*\{\s*max-height:\s*128px;\s*\}/,
  );
  assert.match(
    guestCss,
    /\.showcase-card-head-badges\s*\{[\s\S]*?flex-wrap:\s*nowrap;[\s\S]*?white-space:\s*nowrap;/,
  );

  // Every class referenced in sagittal-vocal-tract-coach.tsx, non-la-voice-lab.tsx, and landing-showcase.tsx must exist in CSS
  for (const relFile of [
    '_ui/sagittal-vocal-tract-coach.tsx',
    '_ui/non-la-voice-lab.tsx',
    '_ui/landing-showcase.tsx',
  ]) {
    const src = readFileSync(join(appDir, relFile), 'utf8');
    for (const m of src.matchAll(/className\s*=\s*['"]([^'"]+)['"]/g)) {
      for (const tok of (m[1] ?? '').trim().split(/\s+/)) {
        if (tok) {
          assert.equal(definedClasses.has(tok), true, `Missing CSS rule for .${tok} in ${relFile}`);
        }
      }
    }
    for (const m of src.matchAll(/className\s*=\s*\{([\s\S]*?)\}/g)) {
      const expr = (m[1] ?? '').replace(/[!=]==?\s*['"][^'"]*['"]/g, '');
      for (const sm of expr.matchAll(/['"]([a-zA-Z0-9_\s-]+)['"]/g)) {
        for (const tok of (sm[1] ?? '').trim().split(/\s+/)) {
          if (tok && /^[a-z][a-z0-9_-]*$/.test(tok)) {
            assert.equal(definedClasses.has(tok), true, `Missing CSS rule for .${tok} in ${relFile}`);
          }
        }
      }
    }
  }

  // Every class defined in guest.css must be used somewhere in apps/web/app TS/TSX
  const usedJsxClasses = new Set<string>(['tone-teal', 'tone-amber', 'tone-purple', 'tone-neutral']);
  for (const file of walk(appDir).filter(f => f.endsWith('.ts') || f.endsWith('.tsx'))) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/className\s*=\s*['"]([^'"]+)['"]/g)) {
      for (const tok of (m[1] ?? '').trim().split(/\s+/)) {
        if (tok) usedJsxClasses.add(tok);
      }
    }
    for (const m of src.matchAll(/className\s*=\s*\{([\s\S]*?)\}/g)) {
      const expr = (m[1] ?? '').replace(/[!=]==?\s*['"][^'"]*['"]/g, '');
      for (const sm of expr.matchAll(/['"]([a-zA-Z0-9_\s-]+)['"]/g)) {
        for (const tok of (sm[1] ?? '').trim().split(/\s+/)) {
          if (tok && /^[a-z][a-z0-9_-]*$/.test(tok)) usedJsxClasses.add(tok);
        }
      }
      for (const tm of expr.matchAll(/`([^`]+)`/g)) {
        const cleaned = (tm[1] ?? '').replace(/\$\{[^}]+\}/g, ' ');
        for (const tok of cleaned.trim().split(/\s+/)) {
          if (tok && /^[a-z][a-z0-9_-]*$/.test(tok) && !tok.endsWith('-')) usedJsxClasses.add(tok);
        }
      }
    }
  }

  const guestClean = guestCss
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@keyframes\s+[\w-]+\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '');
  const guestClasses = new Set<string>();
  for (const m of guestClean.matchAll(/(?<![0-9])\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) {
    if (m[1]) guestClasses.add(m[1]);
  }
  const orphanedGuestClasses = [...guestClasses].filter(cls => !usedJsxClasses.has(cls));
  assert.deepEqual(orphanedGuestClasses, []);
});

