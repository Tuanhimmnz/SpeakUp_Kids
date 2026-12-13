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
import { normalizeMobileCatalogRequestPath } from './api-base';
import {
  MOBILE_DEFAULT_EXERCISE_SORT_MODE,
  MOBILE_DIALECT_MODE_LABELS,
  buildFilteredMobileDeck,
  buildMobileExerciseCatalogPath,
  resolveMobileChildDialectBadge,
  resolveMobileMinimalPairContrast,
  resolveMobilePrimaryModelAudioUrl,
  sortMobileExercisesFeaturedV39,
} from './practice';

type ExerciseItem = z.infer<typeof Exercise>;

const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

const V39_MOBILE_POOL: ExerciseItem[] = [
  {
    id: '39000000-1111-4111-8111-000000000001',
    title: 'Câu dài chào ông bà',
    targetText: 'con chào ông bà buổi sáng ạ',
    acceptedAnswers: ['con chào ông bà buổi sáng ạ'],
    contentUnit: 'SENTENCE',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/chao-ong-ba.wav',
    promptImage: '/assets/4d/island-stage4-phrases-4d.png',
    curriculumStage: 'STAGE_4_PHRASE_CARRIER',
    phonologicalPair: 'tr/ch',
  },
  {
    id: '39000000-1111-4111-8111-000000000002',
    title: 'Lá sen làng quê',
    targetText: 'lá sen',
    acceptedAnswers: ['lá sen'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/la-sen.wav',
    promptImage: '/illustrations/v39-expanded/v39-la-sen.svg',
    curriculumStage: 'STAGE_2_SYLLABLE_TONE',
    phonologicalPair: 'l/n',
    minimalPairText: 'ná sen',
    minimalPairAudio: '/audio/curated-vi/na-sen.wav',
    minimalPairImage: '/illustrations/ln-v1/na-sen.svg',
    southernModelAudio: '/audio/southern-vi/la-sen-south.wav',
  },
  {
    id: '39000000-1111-4111-8111-000000000003',
    title: 'Hình đố vui nón lá',
    targetText: 'nón lá',
    acceptedAnswers: ['nón lá'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    version: 1,
    maxAttempts: 3,
    modelAudio: null,
    promptImage: '/illustrations/v37-diverse/v37-non-la.svg',
    curriculumStage: 'STAGE_3_WORD_POSITION',
    phonologicalPair: 'l/n',
    minimalPairText: 'lón ná',
    minimalPairAudio: '/audio/curated-vi/lon-na.wav',
    southernModelAudio: '/audio/southern-vi/non-la-south.wav',
  },
];

test('V39-MOB-01: Mobile catalog fetch defaults to sort=featured while preserving explicit user sort overrides and deck filters', () => {
  assert.equal(MOBILE_DEFAULT_EXERCISE_SORT_MODE, 'featured');
  assert.equal(normalizeMobileCatalogRequestPath('/exercises'), '/exercises?sort=featured');
  assert.equal(
    normalizeMobileCatalogRequestPath('/exercises?ageBand=4-6'),
    '/exercises?ageBand=4-6&sort=featured',
  );
  // Explicit user sort overrides are preserved untouched
  assert.equal(
    normalizeMobileCatalogRequestPath('/exercises?sort=pedagogical'),
    '/exercises?sort=pedagogical',
  );
  assert.equal(
    normalizeMobileCatalogRequestPath('/exercises?topic=gia-dinh&sort=alphabetical'),
    '/exercises?topic=gia-dinh&sort=alphabetical',
  );
  // Non-catalog routes and non-GET requests remain untouched
  assert.equal(normalizeMobileCatalogRequestPath('/children', 'GET'), '/children');
  assert.equal(normalizeMobileCatalogRequestPath('/exercises', 'POST'), '/exercises');

  assert.equal(buildMobileExerciseCatalogPath(), '/exercises?sort=featured');
  assert.equal(
    buildMobileExerciseCatalogPath({
      sort: 'syllables',
      ageBand: '4-6',
      stage: 'STAGE_2_SYLLABLE_TONE',
      pair: 'l/n',
    }),
    '/exercises?sort=syllables&ageBand=4-6&stage=STAGE_2_SYLLABLE_TONE&pair=l%2Fn',
  );

  // V39 featured deck elevates /illustrations/v39-expanded/ and /illustrations/v37-diverse/ ahead of island-stage placeholders
  const featuredDeck = buildFilteredMobileDeck(V39_MOBILE_POOL, 'ALL', 'ALL', null, 'ALL', 'ALL');
  assert.equal(featuredDeck.length, 3);
  assert.notEqual(
    featuredDeck[0]?.id,
    V39_MOBILE_POOL[0]?.id,
    'Bespoke V39/V37 illustrated exercises must rank ahead of generic island-stage placeholders in featured mode',
  );
  // Original promptImage path is preserved without mutation
  const v39ItemInDeck = featuredDeck.find(item => item.id === V39_MOBILE_POOL[1]!.id);
  assert.equal(v39ItemInDeck?.promptImage, '/illustrations/v39-expanded/v39-la-sen.svg');

  // Explicit user sort override ('alphabetical') is honored
  const alphaDeck = buildFilteredMobileDeck(
    V39_MOBILE_POOL,
    'ALL',
    'ALL',
    null,
    'ALL',
    'ALL',
    'alphabetical',
  );
  assert.deepEqual(
    alphaDeck.map(x => x.targetText),
    ['con chào ông bà buổi sáng ạ', 'lá sen', 'nón lá'],
  );

  const directV39 = sortMobileExercisesFeaturedV39(V39_MOBILE_POOL, 'featured');
  assert.equal(directV39.length, 3);
});

test('V39-MOB-02: Minimal-pair contrast & Southern dialect audio helper respects PICTURE_NAMING secrecy and SOUTH_HOME preference', () => {
  // 1) PICTURE_NAMING strictly hides minimal-pair contrast & foil so answers never leak
  assert.equal(
    resolveMobileMinimalPairContrast(V39_MOBILE_POOL[2]!, {
      dialectMode: 'SOUTH_HOME',
      apiBaseUrl: 'http://127.0.0.1:4000/v1',
    }),
    null,
  );

  // 2) LISTEN_REPEAT with STANDARD_SCHOOL keeps modelAudio primary and surfaces contrast + Southern preview URLs
  const standardContrast = resolveMobileMinimalPairContrast(V39_MOBILE_POOL[1]!, {
    dialectMode: 'STANDARD_SCHOOL',
    apiBaseUrl: 'http://127.0.0.1:4000/v1',
  });
  assert.ok(standardContrast !== null);
  assert.equal(standardContrast.preferSouthernPrimary, false);
  assert.equal(
    standardContrast.primaryModelAudioUrl,
    'http://127.0.0.1:4000/audio/curated-vi/la-sen.wav',
  );
  assert.equal(
    standardContrast.minimalPairAudioUrl,
    'http://127.0.0.1:4000/audio/curated-vi/na-sen.wav',
  );
  assert.equal(
    standardContrast.southernModelAudioUrl,
    'http://127.0.0.1:4000/audio/southern-vi/la-sen-south.wav',
  );
  assert.equal(standardContrast.contrastHeaderLabel, 'Đối chiếu cặp âm: lá sen · ná sen');
  assert.equal(standardContrast.foilHintLabel, 'Đối âm: ná sen');

  // 3) SOUTH_HOME switches primary model audio to southernModelAudio while preserving standard & contrast URLs
  const southContrast = resolveMobileMinimalPairContrast(V39_MOBILE_POOL[1]!, {
    dialectMode: 'SOUTH_HOME',
    apiBaseUrl: 'http://127.0.0.1:4000/v1',
  });
  assert.ok(southContrast !== null);
  assert.equal(southContrast.preferSouthernPrimary, true);
  assert.equal(
    southContrast.primaryModelAudioUrl,
    'http://127.0.0.1:4000/audio/southern-vi/la-sen-south.wav',
  );
  assert.equal(
    resolveMobilePrimaryModelAudioUrl(V39_MOBILE_POOL[1]!, {
      dialectMode: 'SOUTH_HOME',
      apiBaseUrl: 'http://127.0.0.1:4000/v1',
    }),
    'http://127.0.0.1:4000/audio/southern-vi/la-sen-south.wav',
  );
  assert.equal(
    resolveMobilePrimaryModelAudioUrl(V39_MOBILE_POOL[0]!, {
      dialectMode: 'SOUTH_HOME',
      apiBaseUrl: 'http://127.0.0.1:4000/v1',
    }),
    'http://127.0.0.1:4000/audio/curated-vi/chao-ong-ba.wav',
  );

  // Exercise with no contrast or Southern audio returns null
  assert.equal(
    resolveMobileMinimalPairContrast(V39_MOBILE_POOL[0]!, {
      dialectMode: 'STANDARD_SCHOOL',
      apiBaseUrl: 'http://127.0.0.1:4000/v1',
    }),
    null,
  );
});

test('V39-MOB-03: All V39 dialect & contrast copy and mobile sources pass 0%, 0 emojis, 0 Web Speech API, 0 node:*, and 0 forbidden terms', () => {
  assert.equal(resolveMobileChildDialectBadge('STANDARD_SCHOOL'), 'Phổ thông học đường');
  assert.equal(resolveMobileChildDialectBadge('NORTH_HOME'), 'Phương ngữ Bắc');
  assert.equal(resolveMobileChildDialectBadge('CENTRAL_HOME'), 'Phương ngữ Trung');
  assert.equal(resolveMobileChildDialectBadge('SOUTH_HOME'), 'Phương ngữ Nam');
  assert.equal(resolveMobileChildDialectBadge(null), null);
  assert.equal(resolveMobileChildDialectBadge('INVALID_MODE'), null);

  const contrast = resolveMobileMinimalPairContrast(V39_MOBILE_POOL[1]!, {
    dialectMode: 'SOUTH_HOME',
    apiBaseUrl: 'http://127.0.0.1:4000/v1',
  })!;
  const labelsToScan = [
    ...Object.values(MOBILE_DIALECT_MODE_LABELS),
    contrast.contrastHeaderLabel,
    contrast.foilHintLabel ?? '',
    contrast.playContrastAudioLabel,
    contrast.playSouthernAudioLabel,
  ];
  for (const label of labelsToScan) {
    assert.equal(label.includes('%'), false, `Unexpected % in "${label}"`);
    assert.equal(EMOJI_RX.test(label), false, `Unexpected emoji in "${label}"`);
    assert.deepEqual(scanTextForForbiddenUiTerms(label), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(label), []);
  }

  const mobileSrcDir = fs.existsSync(path.resolve(process.cwd(), 'apps/mobile/src'))
    ? path.resolve(process.cwd(), 'apps/mobile/src')
    : path.resolve(process.cwd(), 'src');

  for (const relFile of ['api.ts', 'api-base.ts', 'practice.ts', 'PracticePanel.tsx']) {
    const content = fs.readFileSync(path.join(mobileSrcDir, relFile), 'utf8');
    assert.equal(/\bfrom\s+['"]node:/.test(content), false, `${relFile} must have 0 node:* imports`);
    assert.equal(EMOJI_RX.test(content), false, `${relFile} must have 0 raw emojis`);
    assert.equal(content.includes('speechSynthesis'), false, `${relFile} must have 0 Web Speech API`);
    assert.equal(
      content.includes('SpeechSynthesisUtterance'),
      false,
      `${relFile} must have 0 SpeechSynthesisUtterance`,
    );
    assert.deepEqual(scanTextForForbiddenUiTerms(content), []);
  }

  const panelSrc = fs.readFileSync(path.join(mobileSrcDir, 'PracticePanel.tsx'), 'utf8');
  assert.equal(panelSrc.includes('testID="practice-minimal-pair-pill"'), true);
  assert.equal(panelSrc.includes('testID="play-contrast-audio-button"'), true);
  assert.equal(panelSrc.includes('testID="play-southern-audio-button"'), true);
});
