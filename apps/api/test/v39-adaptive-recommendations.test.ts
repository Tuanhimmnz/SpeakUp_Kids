import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  AdminChildSummary,
  AdminExerciseResponse,
  ChildResponse,
  Exercise,
  GameContentResponse,
  RecommendationResponse,
  SpeechResponse,
  evaluateTranscript,
} from '@speakup/contracts';
import { buildDeterministicWav16kMono } from '../src/content-media.js';
import { Platform } from '../src/platform.js';
import {
  safeParseExerciseSnapshot,
  sortExercisesWithV39Featured,
  type ReportSession,
} from '../src/progress.js';
import { buildRecommendations, type CatalogExercise } from '../src/recommendations.js';

const NOW = new Date('2026-12-08T10:00:00.000Z');

const SAMPLE_SPEECH = SpeechResponse.parse({
  schemaVersion: 1,
  transcript: 'lá sen',
  recognitionConfidence: null,
  confidenceKind: null,
  quality: {
    durationSeconds: 1.3,
    rms: 0.1,
    clippingRatio: 0,
    speechDetected: true,
    code: 'OK',
  },
  provenance: {
    provider: 'fake-unit-test',
    model: 'fake',
    revision: 'v39',
    engine: 'fake',
    preprocessingVersion: 'v39',
    language: 'vi',
    promptUsed: false,
  },
  latencyMs: 12,
  rawSignals: {},
});

function makeMatchedSession(
  entry: CatalogExercise,
  createdAtIso: string,
  decision: 'TARGET_MATCHED' | 'NOT_MATCHED' = 'TARGET_MATCHED',
): ReportSession {
  const { approved: _a, enabled: _e, ageBands: _ab, status: _s, approvalTier: _at, slug: _sl, ...snap } = entry;
  const createdAt = new Date(createdAtIso);
  return {
    id: randomUUID(),
    state: 'COMPLETED',
    createdAt,
    snapshot: snap,
    attempts: [
      {
        id: randomUUID(),
        createdAt,
        status: 'COMPLETED',
        evaluation: evaluateTranscript({
          transcript: decision === 'TARGET_MATCHED' ? entry.targetText : 'không khớp',
          acceptedAnswers: entry.acceptedAnswers,
          recognitionConfidence: null,
        }),
        speech: SAMPLE_SPEECH,
        reviews: [{ revision: 1, decision }],
      },
    ],
  };
}

test('V39 GAP-01: buildRecommendations and safeParseExerciseSnapshot preserve all 14 optional 5-stage & V39 curriculum fields', () => {
  const richEntry: CatalogExercise = {
    id: '39000000-0000-4000-8000-000000000001',
    slug: 'v39.story.non-la-lang-que',
    title: 'Chuyến đi làng quê chiếc nón lá',
    targetText: 'chiếc lá xanh',
    acceptedAnswers: ['chiếc lá xanh', 'lá xanh'],
    contentUnit: 'PHRASE',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 4,
    modelAudio: '/audio/curriculum-v30/stage1-la.wav',
    promptImage: '/illustrations/v39-expanded/v39-leaf-boat.svg',
    curriculumStage: 'STAGE_5_DIALOGUE_STORY',
    phonologicalPair: 'l/n',
    minimalPairText: 'chiếc ná xanh',
    minimalPairAudio: '/audio/curriculum-v30/stage1-na.wav',
    minimalPairImage: '/illustrations/ln-v1/ln-na.svg',
    southernModelAudio: '/audio/southern-vi/chiec-la-xanh-south.wav',
    storyBranches: [
      {
        id: 'branch-river',
        label: 'Chèo thuyền lá sen',
        targetText: 'thuyền lá sen',
        promptImage: '/illustrations/v39-expanded/v39-lotus-boat.svg',
        outcomeText: 'Chim Chích lướt nhẹ qua đầm sen thơm ngát!',
      },
      {
        id: 'branch-hat',
        label: 'Đội nón lá mới',
        targetText: 'đội nón lá',
        promptImage: null,
        outcomeText: 'Chim Chích đội nón lá che nắng ấm áp!',
      },
    ],
    articulatoryCue: {
      title: 'Khẩu hình âm L',
      tonguePlacement: 'Chạm đầu lưỡi lên lợi trên rồi bật nhẹ xuống.',
      lipShape: 'Môi mở tự nhiên.',
      airflowGuide: 'Luồng hơi thoát qua hai bên lưỡi.',
    },
    dialoguePrompt: 'Chim Chích đi dạo làng quê sẽ chọn món đồ nào nhỉ?',
    dialoguePromptAudio: '/audio/curriculum-v30/prompt-lang-que.wav',
    topic: 'thiên nhiên',
    syllableCount: 3,
    tones: ['sắc', 'sắc', 'ngang'],
    initials: ['ch', 'l', 'x'],
    approved: true,
    enabled: true,
    ageBands: ['4-6', '7-8'],
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
  };

  const res = buildRecommendations(
    [richEntry],
    [],
    null,
    {
      id: '39111111-1111-4111-8111-111111111111',
      ageBand: '4-6',
      dataEpoch: 1,
      currentStage: 'STAGE_5_DIALOGUE_STORY',
      dialectMode: 'SOUTH_HOME',
      focusPhonemePairs: ['l/n'],
    },
    NOW,
  );

  assert.doesNotThrow(() => RecommendationResponse.parse(res));
  assert.equal(res.ruleVersion, 'practice-recommendation-v1');
  assert.equal(res.calibrated, false);
  assert.equal(res.items.length, 1);

  for (const ex of [res.items[0]!.exercise, res.availableExercises[0]!]) {
    assert.equal(ex.curriculumStage, 'STAGE_5_DIALOGUE_STORY');
    assert.equal(ex.phonologicalPair, 'l/n');
    assert.equal(ex.minimalPairText, 'chiếc ná xanh');
    assert.equal(ex.minimalPairAudio, '/audio/curriculum-v30/stage1-na.wav');
    assert.equal(ex.minimalPairImage, '/illustrations/ln-v1/ln-na.svg');
    assert.equal(ex.southernModelAudio, '/audio/southern-vi/chiec-la-xanh-south.wav');
    assert.equal(ex.storyBranches?.length, 2);
    assert.equal(ex.storyBranches?.[0]?.targetText, 'thuyền lá sen');
    assert.equal(ex.articulatoryCue?.title, 'Khẩu hình âm L');
    assert.equal(ex.dialoguePrompt, 'Chim Chích đi dạo làng quê sẽ chọn món đồ nào nhỉ?');
    assert.equal(ex.dialoguePromptAudio, '/audio/curriculum-v30/prompt-lang-que.wav');
    assert.equal(ex.topic, 'thiên nhiên');
    assert.equal(ex.syllableCount, 3);
    assert.deepEqual(ex.tones, ['sắc', 'sắc', 'ngang']);
    assert.deepEqual(ex.initials, ['ch', 'l', 'x']);
  }

  // Malformed storyBranches (only 1 branch) is omitted without dropping valid sibling optional fields
  const partialParsed = safeParseExerciseSnapshot({
    ...richEntry,
    storyBranches: [{ id: 'only-one', label: 'Một nhánh', targetText: 'lá', outcomeText: 'Thiếu nhánh 2' }],
  });
  assert.ok(partialParsed !== null);
  assert.equal(partialParsed.curriculumStage, 'STAGE_5_DIALOGUE_STORY');
  assert.equal(partialParsed.southernModelAudio, '/audio/southern-vi/chiec-la-xanh-south.wav');
  assert.equal(partialParsed.storyBranches, undefined);
});

test('V39 Adaptive Mastery: directional L/N telemetry (L->N vs N->L) and currentStage proximity scaffold items while preserving PINNED > PRACTICE_AGAIN > PLAN', () => {
  const baseExercise: Omit<CatalogExercise, 'id' | 'title' | 'targetText' | 'acceptedAnswers'> = {
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/sample.wav',
    promptImage: '/illustrations/v39-expanded/sample.svg',
    approved: true,
    enabled: true,
    ageBands: ['4-6', '7-8'],
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
  };

  const exLStage2: CatalogExercise = {
    ...baseExercise,
    id: '39000000-0000-4000-8000-000000000091',
    slug: 'thien-nhien.la-sen',
    title: 'Lá sen',
    targetText: 'lá sen',
    acceptedAnswers: ['lá sen'],
    curriculumStage: 'STAGE_2_SYLLABLE_TONE',
    phonologicalPair: 'l/n',
    topic: 'thiên nhiên',
  };
  const exLStage3Adj: CatalogExercise = {
    ...baseExercise,
    id: '39000000-0000-4000-8000-000000000092',
    slug: 'am-thuc.lua-chin',
    title: 'Lúa chín',
    targetText: 'lúa chín',
    acceptedAnswers: ['lúa chín'],
    curriculumStage: 'STAGE_3_WORD_POSITION',
    phonologicalPair: 'l/n',
    topic: 'ẩm thực',
  };
  const exLStage5Far: CatalogExercise = {
    ...baseExercise,
    id: '39000000-0000-4000-8000-000000000093',
    slug: 'gia-dinh.loi-chao-le-phep',
    title: 'Lời chào',
    targetText: 'lời chào ông bà',
    acceptedAnswers: ['lời chào ông bà'],
    contentUnit: 'SENTENCE',
    curriculumStage: 'STAGE_5_DIALOGUE_STORY',
    phonologicalPair: 'l/n',
    topic: 'gia đình',
  };
  const exNStage2: CatalogExercise = {
    ...baseExercise,
    id: '39000000-0000-4000-8000-000000000010',
    slug: 'thoi-tiet.nang-mai',
    title: 'Nắng mai',
    targetText: 'nắng mai',
    acceptedAnswers: ['nắng mai'],
    curriculumStage: 'STAGE_2_SYLLABLE_TONE',
    phonologicalPair: 'l/n',
    topic: 'thời tiết',
  };
  const exOtherPair: CatalogExercise = {
    ...baseExercise,
    id: '39000000-0000-4000-8000-000000000002',
    slug: 'bau-troi.sao-sang',
    title: 'Sao sáng',
    targetText: 'sao sáng',
    acceptedAnswers: ['sao sáng'],
    curriculumStage: 'STAGE_2_SYLLABLE_TONE',
    phonologicalPair: 's/x',
    topic: 'bầu trời',
  };
  const exPinned: CatalogExercise = {
    ...baseExercise,
    id: '39000000-0000-4000-8000-000000000099',
    slug: 'truong-hoc.truong-em',
    title: 'Trường em',
    targetText: 'trường em',
    acceptedAnswers: ['trường em'],
    curriculumStage: 'STAGE_4_PHRASE_CARRIER',
    phonologicalPair: 'tr/ch',
    topic: 'trường học',
  };

  const pool = [exOtherPair, exNStage2, exLStage5Far, exLStage3Adj, exLStage2, exPinned];

  // 1) Child substitutes L -> N (lnDirectionLtoN > lnDirectionNtoL) at STAGE_2_SYLLABLE_TONE:
  //    'l'-initial STAGE_2 ranks before 'l'-initial STAGE_3 (±1), before 'l'-initial STAGE_5 (±3), before 'n'-initial STAGE_2, before non-focus!
  const lToNResult = buildRecommendations(
    pool,
    [],
    { revision: 2, exerciseIds: [exPinned.id], pinnedExerciseId: exPinned.id },
    {
      id: '39222222-2222-4222-8222-222222222222',
      ageBand: '4-6',
      dataEpoch: 1,
      focusPhonemePairs: ['l/n'],
      currentStage: 'STAGE_2_SYLLABLE_TONE',
      lnGameTelemetry: {
        lnDirectionLtoN: 6,
        lnDirectionNtoL: 1,
        lnTargetNCorrect: 7,
        lnTargetNTotal: 8,
        lnTargetLCorrect: 2,
        lnTargetLTotal: 8,
      },
    },
    NOW,
  );

  assert.equal(lToNResult.items[0]?.exercise.id, exPinned.id);
  assert.equal(lToNResult.items[0]?.reasonCode, 'PINNED');
  assert.deepEqual(
    lToNResult.items.slice(1).map(i => i.exercise.id),
    [exLStage2.id, exLStage3Adj.id, exLStage5Far.id, exNStage2.id, exOtherPair.id],
  );

  // 2) Child substitutes N -> L (lnDirectionNtoL > lnDirectionLtoN) at STAGE_2_SYLLABLE_TONE:
  //    'n'-initial STAGE_2 flips immediately to rank ahead of 'l'-initial items!
  const nToLResult = buildRecommendations(
    pool,
    [],
    null,
    {
      id: '39222222-2222-4222-8222-222222222222',
      ageBand: '4-6',
      dataEpoch: 1,
      focusPhonemePairs: ['l/n'],
      currentStage: 'STAGE_2_SYLLABLE_TONE',
      lnGameTelemetry: {
        lnDirectionLtoN: 1,
        lnDirectionNtoL: 7,
        lnTargetNCorrect: 1,
        lnTargetNTotal: 8,
        lnTargetLCorrect: 7,
        lnTargetLTotal: 8,
      },
    },
    NOW,
  );
  assert.equal(nToLResult.items[0]?.exercise.id, exNStage2.id);
});

test('V39 Adaptive Topic Interleaving: 50% Struggle Focus · 30% Spaced Maintenance · 20% Fresh Topic Discovery across large multi-topic catalog', () => {
  const focusTopics = ['thiên nhiên', 'gia đình', 'đồ vật', 'ẩm thực', 'trường học', 'lễ hội'];
  const freshTopics = ['vũ trụ', 'biển cả', 'nhạc cụ', 'thể thao'];

  const focusColdStart: CatalogExercise[] = Array.from({ length: 18 }, (_, i) => ({
    id: `39010000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    slug: `focus-${i}`,
    title: `Lá xanh ${i + 1}`,
    targetText: `lá xanh ${i + 1}`,
    acceptedAnswers: [`lá xanh ${i + 1}`],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: '/illustrations/v39-expanded/la.svg',
    curriculumStage: 'STAGE_2_SYLLABLE_TONE',
    phonologicalPair: 'l/n',
    topic: focusTopics[i % focusTopics.length],
    approved: true,
    enabled: true,
    ageBands: ['4-6'],
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
  }));

  const maintainItems: CatalogExercise[] = Array.from({ length: 6 }, (_, i) => ({
    id: `39020000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    slug: `maintain-${i}`,
    title: `Lúa mới ${i + 1}`,
    targetText: `lúa mới`,
    acceptedAnswers: ['lúa mới'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/lua.wav',
    promptImage: '/illustrations/v37-diverse/lua.svg',
    curriculumStage: 'STAGE_2_SYLLABLE_TONE',
    phonologicalPair: 'l/n',
    topic: 'nông trại',
    approved: true,
    enabled: true,
    ageBands: ['4-6'],
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
  }));

  const discoveryItems: CatalogExercise[] = Array.from({ length: 12 }, (_, i) => ({
    id: `39030000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    slug: `discovery-${i}`,
    title: `Sao mai ${i + 1}`,
    targetText: `sao mai`,
    acceptedAnswers: ['sao mai'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/sao.wav',
    promptImage: '/illustrations/v39-expanded/sao.svg',
    curriculumStage: 'STAGE_2_SYLLABLE_TONE',
    phonologicalPair: 's/x',
    topic: freshTopics[i % freshTopics.length],
    approved: true,
    enabled: true,
    ageBands: ['4-6'],
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
  }));

  const maintainSessions = maintainItems.map((entry, idx) =>
    makeMatchedSession(entry, `2026-12-0${idx + 1}T08:00:00.000Z`, 'TARGET_MATCHED'),
  );

  const catalog = [...focusColdStart, ...maintainItems, ...discoveryItems];
  const res = buildRecommendations(
    catalog,
    maintainSessions,
    null,
    {
      id: '39333333-3333-4333-8333-333333333333',
      ageBand: '4-6',
      dataEpoch: 1,
      focusPhonemePairs: ['l/n'],
      currentStage: 'STAGE_2_SYLLABLE_TONE',
      lnGameTelemetry: {
        lnDirectionLtoN: 5,
        lnDirectionNtoL: 0,
        lnTargetNCorrect: 6,
        lnTargetNTotal: 6,
        lnTargetLCorrect: 1,
        lnTargetLTotal: 6,
      },
    },
    NOW,
  );

  assert.equal(res.items.length, 12);
  const focusCount = res.items.filter(
    i => i.reasonCode === 'COLD_START' && i.exercise.phonologicalPair === 'l/n',
  ).length;
  const maintainCount = res.items.filter(i => i.reasonCode === 'MAINTAIN').length;
  const discoveryCount = res.items.filter(
    i => i.reasonCode === 'COLD_START' && i.exercise.phonologicalPair === 's/x',
  ).length;

  // 12-slot schedule: 6 Struggle Focus (50%), 4 Spaced Maintenance (~33%), 2 Fresh Topic Discovery (~17%)
  assert.equal(focusCount, 6);
  assert.equal(maintainCount, 4);
  assert.equal(discoveryCount, 2);

  // Oldest practiced MAINTAIN item (2026-12-01) is scheduled first among MAINTAIN reviews
  const firstMaintain = res.items.find(i => i.reasonCode === 'MAINTAIN');
  assert.equal(firstMaintain?.exercise.id, maintainItems[0]?.id);
});

test('V39 Featured Interleaving & Platform Dialect / Southern Audio / StoryBranches End-to-End Wiring', async () => {
  // 1) sortExercisesWithV39Featured elevates /illustrations/v39-expanded/ into tier 0 ahead of generic placeholders
  const placeholderItem = {
    id: '39400000-0000-4000-8000-000000000001',
    targetText: 'lá',
    contentUnit: 'WORD' as const,
    promptImage: '/assets/4d/island-stage2-tones-4d.png',
    curriculumStage: 'STAGE_2_SYLLABLE_TONE',
    phonologicalPair: 'l/n',
  };
  const v39ExpandedItem = {
    id: '39400000-0000-4000-8000-000000000002',
    targetText: 'nón',
    contentUnit: 'WORD' as const,
    promptImage: '/illustrations/v39-expanded/non-la-v39.svg',
    curriculumStage: 'STAGE_2_SYLLABLE_TONE',
    phonologicalPair: 'l/n',
  };
  const featuredSorted = sortExercisesWithV39Featured([placeholderItem, v39ExpandedItem], 'featured');
  assert.equal(featuredSorted[0]?.id, v39ExpandedItem.id);
  assert.equal(featuredSorted[0]?.promptImage, '/illustrations/v39-expanded/non-la-v39.svg');

  // 2) Platform wiring: dialectMode CRUD + southernModelAudio & storyBranches across queryExercises, gameContent, adminExercises, and recommendations
  const tempPublicDir = resolve('.local', `tmp-v39-platform-${randomUUID()}`);
  mkdirSync(resolve(tempPublicDir, 'audio', 'curated-vi'), { recursive: true });
  mkdirSync(resolve(tempPublicDir, 'audio', 'southern-vi'), { recursive: true });
  mkdirSync(resolve(tempPublicDir, 'illustrations', 'v39-expanded'), { recursive: true });

  const wavBytes = buildDeterministicWav16kMono(650, 350);
  writeFileSync(resolve(tempPublicDir, 'audio', 'curated-vi', 'story.wav'), wavBytes);
  writeFileSync(resolve(tempPublicDir, 'audio', 'southern-vi', 'story-south.wav'), wavBytes);
  writeFileSync(
    resolve(tempPublicDir, 'illustrations', 'v39-expanded', 'story.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>',
  );

  const parentId = randomUUID();
  const adminId = randomUUID();
  const users = new Map<string, Record<string, unknown>>([
    [
      parentId,
      {
        id: parentId,
        email: 'parent.v39@speakup.local',
        displayName: 'Phụ huynh V39',
        role: 'PARENT',
        status: 'ACTIVE',
        tokenVersion: 0,
      },
    ],
    [
      adminId,
      {
        id: adminId,
        email: 'admin.v39@speakup.local',
        displayName: 'Admin V39',
        role: 'ADMIN',
        status: 'ACTIVE',
        tokenVersion: 0,
      },
    ],
  ]);

  const children = new Map<string, Record<string, unknown>>();
  const exercises = new Map<string, Record<string, unknown>>();
  const gameSessions: Array<Record<string, unknown>> = [];

  for (let i = 0; i < 6; i += 1) {
    const id = `39500000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
    const isL = i >= 3;
    exercises.set(id, {
      id,
      slug: `v39.g3.item-${i}`,
      title: isL ? `Lá sen hồng ${i}` : `Nắng sớm mai ${i}`,
      targetText: isL ? 'lá sen hồng' : 'nắng sớm mai',
      acceptedAnswers: [isL ? 'lá sen hồng' : 'nắng sớm mai'],
      contentUnit: 'PHRASE',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/curated-vi/story.wav',
      promptImage: '/illustrations/v39-expanded/story.svg',
      southernModelAudio: '/audio/southern-vi/story-south.wav',
      storyBranches: [
        {
          id: 'b1',
          label: 'Thăm đầm sen',
          targetText: 'lá sen hồng',
          promptImage: '/illustrations/v39-expanded/story.svg',
          outcomeText: 'Chim Chích bay qua đầm sen!',
        },
        {
          id: 'b2',
          label: 'Đón nắng sớm',
          targetText: 'nắng sớm mai',
          promptImage: null,
          outcomeText: 'Chim Chích đón nắng ban mai!',
        },
      ],
      curriculumStage: 'STAGE_4_PHRASE_CARRIER',
      phonologicalPair: 'l/n',
      minimalPairText: isL ? 'ná sen hồng' : 'lắng sớm mai',
      minimalPairAudio: '/audio/curated-vi/story.wav',
      minimalPairImage: '/illustrations/v39-expanded/story.svg',
      articulatoryCue: null,
      dialoguePrompt: 'Chim Chích chọn hướng nào nhỉ?',
      dialoguePromptAudio: null,
      topic: `chủ-đề-${i}`,
      syllableCount: 3,
      tones: ['sắc', 'ngang', 'huyền'],
      initials: isL ? ['l', 's', 'h'] : ['n', 's', 'm'],
      ageBands: ['4-6', '7-8'],
      approved: true,
      enabled: true,
      status: 'APPROVED',
      approvalTier: 'REVIEWED',
      mediaLicense: 'CC-BY-4.0',
      mediaSource: 'STUDIO_V39',
      mediaMimeType: 'audio/wav',
      approvedById: adminId,
      approvedAt: NOW,
      createdAt: NOW,
    });
  }

  const tx = {
    $queryRaw: async () => [],
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
    },
    childProfile: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = randomUUID();
        const row = {
          id,
          guardianId: data.guardianId,
          nickname: data.nickname,
          ageBand: data.ageBand,
          currentStage: data.currentStage ?? 'STAGE_1_ARTICULATION',
          focusPhonemePairs: data.focusPhonemePairs ?? ['l/n'],
          dialectMode: data.dialectMode ?? 'STANDARD_SCHOOL',
          guardianNotes: data.guardianNotes ?? null,
          consentActive: data.consentActive ?? true,
          assentGrantedAt: data.assentGrantedAt ?? null,
          dataEpoch: data.dataEpoch ?? 1,
          deletedAt: null,
          createdAt: NOW,
        };
        children.set(id, row);
        return { ...row, guardian: users.get(row.guardianId as string)! };
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const found = children.get(where.id);
        return found ? { ...found, guardian: users.get(found.guardianId as string)! } : null;
      },
      findMany: async () =>
        [...children.values()].map(c => ({
          ...c,
          guardian: users.get(c.guardianId as string)!,
        })),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = children.get(where.id)!;
        const next = { ...cur, ...data };
        children.set(where.id, next);
        return { ...next, guardian: users.get(next.guardianId as string)! };
      },
    },
    consentEvent: { create: async ({ data }: { data: unknown }) => data },
    systemAuditEvent: { create: async ({ data }: { data: unknown }) => data },
    specialistAssignment: { findFirst: async () => null },
    practiceSession: { count: async () => 0, findMany: async () => [] },
    practiceAttempt: { findMany: async () => [] },
    practicePlanRevision: { findFirst: async () => null },
    gameSession: {
      findMany: async ({ where }: { where?: { childId?: string; dataEpoch?: number } }) =>
        gameSessions.filter(
          g =>
            (!where?.childId || g.childId === where.childId) &&
            (where?.dataEpoch === undefined || g.dataEpoch === where.dataEpoch),
        ),
    },
    exercise: {
      findMany: async ({ where }: { where?: Record<string, unknown> }) => {
        let rows = [...exercises.values()];
        if (where?.AND && Array.isArray(where.AND)) {
          for (const clause of where.AND as Array<Record<string, unknown>>) {
            if (
              clause.id &&
              typeof clause.id === 'object' &&
              'gt' in (clause.id as Record<string, unknown>)
            ) {
              const gt = (clause.id as { gt: string }).gt;
              rows = rows.filter(r => String(r.id) > gt);
            }
          }
        }
        if (where?.id && typeof where.id === 'object') {
          const idObj = where.id as { in?: string[]; notIn?: string[] };
          if (idObj.in) rows = rows.filter(r => idObj.in!.includes(String(r.id)));
          if (idObj.notIn) rows = rows.filter(r => !idObj.notIn!.includes(String(r.id)));
        }
        return rows;
      },
    },
  };

  const platform = Object.create(Platform.prototype) as Platform;
  Object.assign(platform, {
    jwtSecret: 'v39-unit-test-secret-with-at-least-32-chars!!',
    webPublicDir: tempPublicDir,
    db: {
      ...tx,
      $transaction: async <T>(fn: (transaction: typeof tx) => Promise<T>) => fn(tx),
    },
  });

  try {
    // Guardian createChild + updateOwnedChildProfile + children() preserve dialectMode
    const created = await platform.createChild(parentId, 'Bé Nam Bộ', '4-6', {
      currentStage: 'STAGE_4_PHRASE_CARRIER',
      focusPhonemePairs: ['l/n'],
      dialectMode: 'SOUTH_HOME',
    });
    assert.equal(created.dialectMode, 'SOUTH_HOME');
    // Activate consent on mock record
    children.set(created.id, { ...children.get(created.id)!, consentActive: true, dataEpoch: 1 });

    const listedOwned = await platform.children(parentId);
    assert.equal(ChildResponse.parse(listedOwned[0]).dialectMode, 'SOUTH_HOME');

    const updatedOwned = await platform.updateOwnedChildProfile(created.id, parentId, {
      dialectMode: 'CENTRAL_HOME',
    });
    assert.equal(ChildResponse.parse(updatedOwned).dialectMode, 'CENTRAL_HOME');

    // Admin list & update preserve dialectMode
    const adminUpdated = await platform.adminUpdateChild(adminId, created.id, {
      dialectMode: 'SOUTH_HOME',
    });
    assert.equal(AdminChildSummary.parse(adminUpdated).dialectMode, 'SOUTH_HOME');
    const adminList = await platform.adminListChildren(adminId, {});
    assert.equal(AdminChildSummary.parse(adminList[0]).dialectMode, 'SOUTH_HOME');

    // queryExercises, adminExercises, and gameContent serialize southernModelAudio & storyBranches
    const catalogList = (await platform.queryExercises(parentId, {
      paginated: '0',
      sort: 'featured',
    })) as Array<ReturnType<typeof Exercise.parse>>;
    assert.equal(catalogList.length, 6);
    assert.equal(catalogList[0]?.southernModelAudio, '/audio/southern-vi/story-south.wav');
    assert.equal(catalogList[0]?.storyBranches?.length, 2);

    const adminExList = await platform.adminExercises(adminId);
    assert.equal(AdminExerciseResponse.parse(adminExList[0]).southernModelAudio, '/audio/southern-vi/story-south.wav');
    assert.equal(AdminExerciseResponse.parse(adminExList[0]).storyBranches?.length, 2);

    const g3Content = GameContentResponse.parse(
      await platform.gameContent(created.id, parentId, { game: 'G3' }),
    );
    assert.equal(g3Content.available, true);
    assert.equal(g3Content.items[0]?.southernModelAudio, '/audio/southern-vi/story-south.wav');
    assert.equal(g3Content.items[0]?.storyBranches?.length, 2);

    // Record 14-day GameSession L->N directional errors under current dataEpoch -> recommendations rank 'l'-initial items first!
    gameSessions.push({
      id: randomUUID(),
      childId: created.id,
      dataEpoch: 1,
      startedAt: NOW,
      lnDirectionLtoN: 8,
      lnDirectionNtoL: 1,
      lnTargetNCorrect: 7,
      lnTargetNTotal: 8,
      lnTargetLCorrect: 1,
      lnTargetLTotal: 8,
    });

    const recs = await platform.recommendations(created.id, parentId, {});
    assert.equal(recs.items.length, 6);
    // First 3 items are the 3 'l'-initial items (indices 3, 4, 5), ahead of the 3 'n'-initial items!
    assert.ok(
      recs.items.slice(0, 3).every(item => item.exercise.targetText === 'lá sen hồng'),
    );
    assert.equal(recs.items[0]?.exercise.southernModelAudio, '/audio/southern-vi/story-south.wav');
    assert.equal(recs.items[0]?.exercise.storyBranches?.length, 2);
  } finally {
    rmSync(tempPublicDir, { recursive: true, force: true });
  }
});

test('V39 BA Council Fixes: 10-group coda focus recommendations, tied L/N accuracy-ratio & pure-before-mixed ranking, and G3 storyBranch evaluateGameVoiceTurn alignment', async () => {
  const baseEx: Omit<CatalogExercise, 'id' | 'slug' | 'title' | 'targetText' | 'acceptedAnswers'> = {
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/sample.wav',
    promptImage: '/illustrations/v39-expanded/sample.svg',
    curriculumStage: 'STAGE_2_SYLLABLE_TONE',
    approved: true,
    enabled: true,
    ageBands: ['4-6', '7-8'],
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
  };

  // 1) All 10 focus pairs including coda groups ('n/ng', 't/c', 'm/p') match via phonologicalPair or deriveCodaMinimalFoil
  const exCodaNng: CatalogExercise = {
    ...baseEx,
    id: '39600000-0000-4000-8000-000000000011',
    slug: 'nha-cua.cai-ban',
    title: 'Cái bàn',
    targetText: 'cái bàn',
    acceptedAnswers: ['cái bàn'],
    phonologicalPair: 'ng/ngh',
    topic: 'nhà cửa',
  };
  const exCodaTc: CatalogExercise = {
    ...baseEx,
    id: '39600000-0000-4000-8000-000000000012',
    slug: 'co-the.doi-mat',
    title: 'Đôi mắt',
    targetText: 'đôi mắt',
    acceptedAnswers: ['đôi mắt'],
    phonologicalPair: 'c/k/q',
    topic: 'cơ thể',
  };
  const exCodaMp: CatalogExercise = {
    ...baseEx,
    id: '39600000-0000-4000-8000-000000000013',
    slug: 'thuc-an.cam-gao',
    title: 'Cám gạo',
    targetText: 'cám gạo',
    acceptedAnswers: ['cám gạo'],
    phonologicalPair: 'other',
    topic: 'thức ăn',
  };
  const exOpenVowel: CatalogExercise = {
    ...baseEx,
    id: '39600000-0000-4000-8000-000000000001',
    slug: 'thien-nhien.hoa-mo',
    title: 'Hoa mơ',
    targetText: 'hoa mơ',
    acceptedAnswers: ['hoa mơ'],
    phonologicalPair: 'other',
    topic: 'thiên nhiên',
  };

  for (const [codaFocus, expectedTopId] of [
    ['n/ng', exCodaNng.id],
    ['t/c', exCodaTc.id],
    ['m/p', exCodaMp.id],
  ] as const) {
    const codaRecs = buildRecommendations(
      [exOpenVowel, exCodaNng, exCodaTc, exCodaMp],
      [],
      null,
      {
        id: '39611111-1111-4111-8111-111111111111',
        ageBand: '4-6',
        dataEpoch: 1,
        focusPhonemePairs: [codaFocus],
        currentStage: 'STAGE_2_SYLLABLE_TONE',
      },
      NOW,
    );
    assert.equal(codaRecs.items[0]?.exercise.id, expectedTopId, `Expected ${codaFocus} to prioritize ${expectedTopId}`);
  }

  // 2) Tied lnDirectionLtoN === lnDirectionNtoL > 0 uses lower target accuracy ratio as tie-breaker,
  //    AND mixed l+n words ('nón lá', 'lá non') rank AFTER pure single-initial words ('lá sen', 'nắng mai')
  const exPureL: CatalogExercise = {
    ...baseEx,
    id: '39620000-0000-4000-8000-000000000021',
    slug: 'ln.la-sen',
    title: 'Lá sen',
    targetText: 'lá sen',
    acceptedAnswers: ['lá sen'],
    phonologicalPair: 'l/n',
  };
  const exPureN: CatalogExercise = {
    ...baseEx,
    id: '39620000-0000-4000-8000-000000000022',
    slug: 'ln.nang-mai',
    title: 'Nắng mai',
    targetText: 'nắng mai',
    acceptedAnswers: ['nắng mai'],
    phonologicalPair: 'l/n',
  };
  const exMixedLN: CatalogExercise = {
    ...baseEx,
    id: '39620000-0000-4000-8000-000000000001',
    slug: 'ln.la-non',
    title: 'Lá non',
    targetText: 'lá non',
    acceptedAnswers: ['lá non'],
    phonologicalPair: 'l/n',
  };
  const exMixedNL: CatalogExercise = {
    ...baseEx,
    id: '39620000-0000-4000-8000-000000000002',
    slug: 'ln.non-la',
    title: 'Nón lá',
    targetText: 'nón lá',
    acceptedAnswers: ['nón lá'],
    phonologicalPair: 'l/n',
  };

  // Tied directional errors (3 vs 3), N accuracy (1/6) < L accuracy (5/6) -> pure N first, then pure L, then mixed!
  const tiePreferN = buildRecommendations(
    [exMixedLN, exMixedNL, exPureL, exPureN],
    [],
    null,
    {
      id: '39622222-2222-4222-8222-222222222222',
      ageBand: '4-6',
      dataEpoch: 1,
      focusPhonemePairs: ['l/n'],
      currentStage: 'STAGE_2_SYLLABLE_TONE',
      lnGameTelemetry: {
        lnDirectionLtoN: 3,
        lnDirectionNtoL: 3,
        lnTargetNCorrect: 1,
        lnTargetNTotal: 6,
        lnTargetLCorrect: 5,
        lnTargetLTotal: 6,
      },
    },
    NOW,
  );
  assert.deepEqual(
    tiePreferN.items.map(i => i.exercise.id),
    [exPureN.id, exPureL.id, exMixedNL.id, exMixedLN.id],
  );

  // Tied directional errors (3 vs 3) AND tied accuracy ratios (2/6 vs 2/6) -> pure single-initial words rank ahead of mixed l+n words!
  const tieBothEqual = buildRecommendations(
    [exMixedLN, exMixedNL, exPureL, exPureN],
    [],
    null,
    {
      id: '39622222-2222-4222-8222-222222222222',
      ageBand: '4-6',
      dataEpoch: 1,
      focusPhonemePairs: ['l/n'],
      currentStage: 'STAGE_2_SYLLABLE_TONE',
      lnGameTelemetry: {
        lnDirectionLtoN: 3,
        lnDirectionNtoL: 3,
        lnTargetNCorrect: 2,
        lnTargetNTotal: 6,
        lnTargetLCorrect: 2,
        lnTargetLTotal: 6,
      },
    },
    NOW,
  );
  const topTwoIds = new Set(tieBothEqual.items.slice(0, 2).map(i => i.exercise.id));
  assert.equal(topTwoIds.has(exPureL.id), true);
  assert.equal(topTwoIds.has(exPureN.id), true);

  // 3) evaluateGameVoiceTurn scores directly against chosen G3 storyBranch targetText ("tưới rau cải" / "hái cà rốt")
  let mockSpokenTranscript = 'tưới rau cải';
  const mockSpeechServer = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.url?.startsWith('/v1/contrast-scores')) {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ code: 'NOT_FOUND' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          ...SAMPLE_SPEECH,
          transcript: mockSpokenTranscript,
        }),
      );
    });
  });
  await new Promise<void>(resolveListen => mockSpeechServer.listen(0, '127.0.0.1', () => resolveListen()));
  const port = (mockSpeechServer.address() as AddressInfo).port;
  const prevSpeechUrl = process.env.SPEECH_URL;
  process.env.SPEECH_URL = `http://127.0.0.1:${port}`;

  const parentId = randomUUID();
  const childId = randomUUID();
  const storyExerciseId = '39700000-0000-4000-8000-000000000016';
  const storyRow = {
    id: storyExerciseId,
    slug: 'v39-story-16-be-cham-luong-rau-xanh-moi-chieu',
    title: 'Truyện nhánh vườn rau: Bé làm người làm vườn',
    targetText: 'bé chăm luống rau xanh mỗi chiều',
    acceptedAnswers: ['bé chăm luống rau xanh mỗi chiều'],
    contentUnit: 'SENTENCE',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/v39-expanded/story-16.wav',
    promptImage: '/illustrations/v39-expanded/v39-garden-watering-can.svg',
    minimalPairText: null,
    storyBranches: [
      {
        id: 'branch-a',
        label: 'Tưới luống cải xanh',
        targetText: 'tưới rau cải',
        promptImage: '/illustrations/v39-expanded/v39-garden-watering-can.svg',
        outcomeText: 'Những giọt nước mát làm lá cải non vươn mình xanh mướt.',
      },
      {
        id: 'branch-b',
        label: 'Nhổ củ cà rốt',
        targetText: 'hái cà rốt',
        promptImage: '/illustrations/items/ca-rot.svg',
        outcomeText: 'Những củ cà rốt cam tươi tròn mập nằm gọn trong rổ tre nhỏ.',
      },
    ],
  };

  const mockTx = {
    $queryRaw: async () => [{ id: childId }],
    user: {
      findUnique: async () => ({ id: parentId, role: 'PARENT', status: 'ACTIVE' }),
    },
    childProfile: {
      findUnique: async () => ({
        id: childId,
        guardianId: parentId,
        nickname: 'Bé Vườn Rau',
        ageBand: '4-6',
        dialectMode: 'STANDARD_SCHOOL',
        consentActive: true,
        assentGrantedAt: null,
        dataEpoch: 1,
        deletedAt: null,
      }),
    },
    specialistAssignment: { findFirst: async () => null },
    exercise: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === storyExerciseId ? storyRow : null,
    },
  };

  const branchPlatform = Object.create(Platform.prototype) as Platform;
  Object.assign(branchPlatform, {
    jwtSecret: 'v39-branch-unit-test-secret-with-32-chars!!',
    activeGameVoiceTurns: 0,
    db: {
      ...mockTx,
      $transaction: async <T>(fn: (transaction: typeof mockTx) => Promise<T>) => fn(mockTx),
    },
  });

  try {
    const audioBuf = buildDeterministicWav16kMono(700, 320);

    // Child picks branch-a ("TƯỚI RAU CẢI" in uppercase/NFD) and speaks "tưới rau cải" -> 3/3 BULLSEYE!
    mockSpokenTranscript = 'tưới rau cải';
    const exactBranchTurn = await branchPlatform.evaluateGameVoiceTurn(
      childId,
      parentId,
      audioBuf,
      'audio/wav',
      {
        exerciseId: storyExerciseId,
        targetText: 'TƯỚI RAU CẢI'.normalize('NFD'),
        game: 'G3',
      },
    );
    assert.equal(exactBranchTurn.outcome, 'BULLSEYE');
    assert.equal(exactBranchTurn.totalSyllableCount, 3);
    assert.equal(exactBranchTurn.matchedSyllableCount, 3);

    // Child picks branch-b ("hái cà rốt") and says 2/3 syllables ("hái cà chua") -> aligns against 3-syllable branch (CLOSE_HIT), NOT 7-syllable parent sentence!
    mockSpokenTranscript = 'hái cà chua';
    const closeBranchTurn = await branchPlatform.evaluateGameVoiceTurn(
      childId,
      parentId,
      audioBuf,
      'audio/wav',
      {
        exerciseId: storyExerciseId,
        targetText: 'hái cà rốt',
        game: 'G3',
      },
    );
    assert.equal(closeBranchTurn.totalSyllableCount, 3);
    assert.equal(closeBranchTurn.matchedSyllableCount, 2);
    assert.equal(closeBranchTurn.outcome, 'CLOSE_HIT');
  } finally {
    if (prevSpeechUrl === undefined) {
      delete process.env.SPEECH_URL;
    } else {
      process.env.SPEECH_URL = prevSpeechUrl;
    }
    await new Promise<void>(resolveClose => mockSpeechServer.close(() => resolveClose()));
  }
});
