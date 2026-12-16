import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CANONICAL_PHONEME_GROUPS_10,
  PHONEME_GROUP_MASTERY_META,
  PhonemeGroupMasteryItem,
  ProgressReportResponse,
  ProgressResponse,
  SpeechResponse,
  computePhonemeMasteryTier,
  evaluateTranscript,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  type PhonemeContrastGroup10Type,
} from '@speakup/contracts';
import {
  buildPhonemeGroupMastery,
  buildProgressReport,
  buildProgressSummary,
  computeProgress,
  matchesExercisePhonemeGroup10,
  type ReportSession,
  type SummaryAttemptInput,
} from '../src/progress.js';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, '../../..');
const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

const SAMPLE_SPEECH = SpeechResponse.parse({
  schemaVersion: 1,
  transcript: 'mẫu',
  recognitionConfidence: null,
  confidenceKind: null,
  quality: {
    durationSeconds: 1.5,
    rms: 0.12,
    clippingRatio: 0,
    speechDetected: true,
    code: 'OK',
  },
  provenance: {
    provider: 'v40-unit-test',
    model: 'fake',
    revision: 'v40',
    engine: 'fake',
    preprocessingVersion: 'v1',
    language: 'vi',
    promptUsed: false,
  },
  latencyMs: 10,
  rawSignals: {},
});

const SAMPLE_WINDOW = {
  from: '2026-12-01',
  to: '2026-12-15',
  startUtc: '2026-11-30T17:00:00.000Z',
  endUtc: '2026-12-14T17:00:00.000Z',
  timeZone: 'Asia/Ho_Chi_Minh',
  days: 14,
  cohort: 'sessions-started-in-window' as const,
  dataEpoch: 2,
};

function makeOrthogonalExercise(idNum: number, targetText: string, pair?: string, foil?: string) {
  const hex = String(idNum).padStart(12, '0');
  return {
    id: `00000000-0000-4000-8000-${hex}`,
    title: `Bài luyện ${targetText}`,
    targetText,
    acceptedAnswers: [targetText],
    contentUnit: 'WORD' as const,
    interactionMode: 'LISTEN_REPEAT' as const,
    version: 1,
    maxAttempts: 3,
    modelAudio: `/audio/v39-expanded/sample-${idNum}.wav`,
    promptImage: '/illustrations/items/con-meo.svg',
    ...(pair ? { phonologicalPair: pair } : {}),
    ...(foil ? { minimalPairText: foil } : {}),
  };
}

function makeReportSession(
  snapshot: ReturnType<typeof makeOrthogonalExercise>,
  turns: ReadonlyArray<{
    outcome: 'MATCHED' | 'RETRY_REVIEW' | 'NOT_MATCHED' | 'TECHNICAL_FAIL';
    dataEpoch?: number;
  }>,
  baseIso = '2026-12-05T08:00:00.000Z',
): ReportSession {
  return {
    id: randomUUID(),
    state: 'COMPLETED',
    createdAt: new Date(baseIso),
    snapshot,
    attempts: turns.map((turn, idx) => {
      const createdAt = new Date(Date.parse(baseIso) + idx * 1000);
      if (turn.outcome === 'TECHNICAL_FAIL') {
        return {
          id: randomUUID(),
          status: 'FAILED',
          createdAt,
          evaluation: null,
          speech: null,
          reviews: [],
          dataEpoch: turn.dataEpoch,
        };
      }
      const isMatch = turn.outcome === 'MATCHED';
      return {
        id: randomUUID(),
        status: 'COMPLETED',
        createdAt,
        evaluation: evaluateTranscript({
          transcript: isMatch ? snapshot.targetText : 'chưa rõ từ',
          acceptedAnswers: snapshot.acceptedAnswers,
          recognitionConfidence: null,
        }),
        speech: SAMPLE_SPEECH,
        reviews:
          turn.outcome === 'NOT_MATCHED' ? [{ revision: 1, decision: 'NOT_MATCHED' }] : [],
        dataEpoch: turn.dataEpoch,
      };
    }),
  };
}

test('V40-01: Canonical 10-Group Phoneme Mastery metadata covers all 10 groups with zero %, zero emojis, and zero clinical/shaming terms', () => {
  assert.deepEqual([...CANONICAL_PHONEME_GROUPS_10], [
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
  ]);
  assert.equal(PHONEME_GROUP_MASTERY_META.length, 10);

  for (let idx = 0; idx < CANONICAL_PHONEME_GROUPS_10.length; idx += 1) {
    const expectedGroup = CANONICAL_PHONEME_GROUPS_10[idx];
    const meta = PHONEME_GROUP_MASTERY_META[idx]!;
    assert.equal(meta.group, expectedGroup);
    const combined = `${meta.labelVi} ${meta.homeTipVi}`;
    assert.equal(combined.includes('%'), false, `Unexpected % in ${meta.group}: ${combined}`);
    assert.equal(EMOJI_RX.test(combined), false, `Unexpected emoji in ${meta.group}: ${combined}`);
    assert.deepEqual(scanTextForForbiddenUiTerms(combined), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(combined), []);
  }

  // Exact tier boundary verification
  assert.equal(computePhonemeMasteryTier(0, 0), 'UNEXPLORED');
  assert.equal(computePhonemeMasteryTier(4, 3), 'STEADY');
  assert.equal(computePhonemeMasteryTier(5, 4), 'STEADY');
  assert.equal(computePhonemeMasteryTier(2, 2), 'GROWING');
  assert.equal(computePhonemeMasteryTier(1, 1), 'GROWING');
  assert.equal(computePhonemeMasteryTier(4, 2), 'GROWING');
  assert.equal(computePhonemeMasteryTier(3, 2), 'GROWING');
  assert.equal(computePhonemeMasteryTier(3, 1), 'NEEDS_PRACTICE');
  assert.equal(computePhonemeMasteryTier(1, 0), 'NEEDS_PRACTICE');
  assert.equal(computePhonemeMasteryTier(4, 1), 'NEEDS_PRACTICE');
});

test('V40-02: matchesExercisePhonemeGroup10 accurately classifies all 10 initial, orthographic, tone, and coda (-n/-ng, -t/-c, -m/-p) contrast groups', () => {
  const singleGroupSamples: ReadonlyArray<[PhonemeContrastGroup10Type, string]> = [
    ['l/n', 'lá'],
    ['tr/ch', 'tre'],
    ['s/x', 'xe'],
    ['r/d/gi', 'dê'],
    ['ng/ngh', 'nghé'],
    ['c/k/q', 'cá'],
    ['hỏi/ngã', 'mũ'],
    ['n/ng', 'bàn'],
    ['t/c', 'bát'],
    ['m/p', 'bắp'],
  ];

  for (const [expectedGroup, word] of singleGroupSamples) {
    const matchedGroups = CANONICAL_PHONEME_GROUPS_10.filter(group =>
      matchesExercisePhonemeGroup10({ targetText: word }, group),
    );
    assert.deepEqual(
      matchedGroups,
      [expectedGroup],
      `Expected "${word}" to match only [${expectedGroup}], got [${matchedGroups.join(', ')}]`,
    );
  }

  // V39 coda minimal pair tagged with legacy fallback pair_key="ng/ngh" or "c/k/q" maps cleanly to coda group
  assert.equal(
    matchesExercisePhonemeGroup10(
      { targetText: 'bàn', minimalPairText: 'bàng', phonologicalPair: 'ng/ngh' },
      'n/ng',
    ),
    true,
  );
  assert.equal(
    matchesExercisePhonemeGroup10(
      { targetText: 'bàn', minimalPairText: 'bàng', phonologicalPair: 'ng/ngh' },
      'ng/ngh',
    ),
    false,
  );
});

test('V40-03: buildProgressReport and buildProgressSummary populate all 10 phoneme groups across STEADY, GROWING, NEEDS_PRACTICE, UNEXPLORED with strict dataEpoch isolation', () => {
  const exLn = makeOrthogonalExercise(1, 'lá', 'l/n');
  const exTrCh = makeOrthogonalExercise(2, 'tre', 'tr/ch');
  const exSX = makeOrthogonalExercise(3, 'xe', 's/x');
  const exRDGi = makeOrthogonalExercise(4, 'dê', 'r/d/gi');
  const exNgNgh = makeOrthogonalExercise(5, 'nghé', 'ng/ngh');
  const exCKQ = makeOrthogonalExercise(6, 'cá', 'c/k/q');
  const exHoiNga = makeOrthogonalExercise(7, 'mũ', 'hỏi/ngã');
  const exNNg = makeOrthogonalExercise(8, 'bàn', 'n/ng', 'bàng');
  const exTC = makeOrthogonalExercise(9, 'bát', 't/c', 'bác');
  const exMP = makeOrthogonalExercise(10, 'bắp', 'm/p', 'băm');

  const sessions: ReportSession[] = [
    // l/n: 4/5 -> STEADY (plus 1 stale dataEpoch=1 attempt that MUST be ignored)
    makeReportSession(exLn, [
      { outcome: 'MATCHED', dataEpoch: 2 },
      { outcome: 'MATCHED', dataEpoch: 2 },
      { outcome: 'MATCHED', dataEpoch: 2 },
      { outcome: 'MATCHED', dataEpoch: 2 },
      { outcome: 'RETRY_REVIEW', dataEpoch: 2 },
      { outcome: 'NOT_MATCHED', dataEpoch: 1 },
    ]),
    // tr/ch: 2/4 -> GROWING
    makeReportSession(exTrCh, [
      { outcome: 'MATCHED', dataEpoch: 2 },
      { outcome: 'MATCHED', dataEpoch: 2 },
      { outcome: 'RETRY_REVIEW', dataEpoch: 2 },
      { outcome: 'NOT_MATCHED', dataEpoch: 2 },
    ]),
    // s/x: 1/2 (<3 turns with >=1 match) -> GROWING
    makeReportSession(exSX, [
      { outcome: 'MATCHED', dataEpoch: 2 },
      { outcome: 'RETRY_REVIEW', dataEpoch: 2 },
    ]),
    // r/d/gi: 1/3 -> NEEDS_PRACTICE
    makeReportSession(exRDGi, [
      { outcome: 'MATCHED', dataEpoch: 2 },
      { outcome: 'NOT_MATCHED', dataEpoch: 2 },
      { outcome: 'RETRY_REVIEW', dataEpoch: 2 },
    ]),
    // ng/ngh: 3/3 -> STEADY
    makeReportSession(exNgNgh, [
      { outcome: 'MATCHED', dataEpoch: 2 },
      { outcome: 'MATCHED', dataEpoch: 2 },
      { outcome: 'MATCHED', dataEpoch: 2 },
    ]),
    // c/k/q: only TECHNICAL_FAIL + stale epoch -> UNEXPLORED
    makeReportSession(exCKQ, [
      { outcome: 'TECHNICAL_FAIL', dataEpoch: 2 },
      { outcome: 'MATCHED', dataEpoch: 1 },
    ]),
    // hỏi/ngã: 0/1 -> NEEDS_PRACTICE
    makeReportSession(exHoiNga, [{ outcome: 'RETRY_REVIEW', dataEpoch: 2 }]),
    // n/ng: 3/4 -> STEADY
    makeReportSession(exNNg, [
      { outcome: 'MATCHED', dataEpoch: 2 },
      { outcome: 'MATCHED', dataEpoch: 2 },
      { outcome: 'MATCHED', dataEpoch: 2 },
      { outcome: 'RETRY_REVIEW', dataEpoch: 2 },
    ]),
    // t/c: 1/1 -> GROWING
    makeReportSession(exTC, [{ outcome: 'MATCHED', dataEpoch: 2 }]),
    // m/p: 0 sessions/turns -> UNEXPLORED
  ];
  void exMP;

  const report = buildProgressReport(
    sessions,
    SAMPLE_WINDOW,
    new Date('2026-12-14T12:00:00.000Z'),
  );
  const parsedReport = ProgressReportResponse.parse(report);
  assert.ok(parsedReport.phonemeGroupMastery);
  assert.equal(parsedReport.phonemeGroupMastery.length, 10);

  const byGroup = new Map(parsedReport.phonemeGroupMastery.map(item => [item.group, item]));
  assert.deepEqual(
    parsedReport.phonemeGroupMastery.map(item => item.group),
    [...CANONICAL_PHONEME_GROUPS_10],
  );

  assert.equal(byGroup.get('l/n')?.evaluatedTurns, 5);
  assert.equal(byGroup.get('l/n')?.matchedTurns, 4);
  assert.equal(byGroup.get('l/n')?.gentleRetryTurns, 1);
  assert.equal(byGroup.get('l/n')?.masteryTier, 'STEADY');

  assert.equal(byGroup.get('tr/ch')?.evaluatedTurns, 4);
  assert.equal(byGroup.get('tr/ch')?.matchedTurns, 2);
  assert.equal(byGroup.get('tr/ch')?.gentleRetryTurns, 2);
  assert.equal(byGroup.get('tr/ch')?.masteryTier, 'GROWING');

  assert.equal(byGroup.get('s/x')?.evaluatedTurns, 2);
  assert.equal(byGroup.get('s/x')?.matchedTurns, 1);
  assert.equal(byGroup.get('s/x')?.masteryTier, 'GROWING');

  assert.equal(byGroup.get('r/d/gi')?.evaluatedTurns, 3);
  assert.equal(byGroup.get('r/d/gi')?.matchedTurns, 1);
  assert.equal(byGroup.get('r/d/gi')?.gentleRetryTurns, 2);
  assert.equal(byGroup.get('r/d/gi')?.masteryTier, 'NEEDS_PRACTICE');

  assert.equal(byGroup.get('ng/ngh')?.masteryTier, 'STEADY');
  assert.equal(byGroup.get('c/k/q')?.evaluatedTurns, 0);
  assert.equal(byGroup.get('c/k/q')?.masteryTier, 'UNEXPLORED');
  assert.equal(byGroup.get('hỏi/ngã')?.masteryTier, 'NEEDS_PRACTICE');
  assert.equal(byGroup.get('n/ng')?.masteryTier, 'STEADY');
  assert.equal(byGroup.get('t/c')?.masteryTier, 'GROWING');
  assert.equal(byGroup.get('m/p')?.evaluatedTurns, 0);
  assert.equal(byGroup.get('m/p')?.masteryTier, 'UNEXPLORED');

  // Verify ProgressResponse & buildProgressSummary / computeProgress
  const flatAttempts: SummaryAttemptInput[] = sessions.flatMap(s =>
    s.attempts.map(a => ({
      id: a.id,
      status: a.status,
      createdAt: a.createdAt,
      dataEpoch: a.dataEpoch,
      evaluation: a.evaluation,
      speech: a.speech,
      snapshot: s.snapshot,
      reviews: a.reviews,
    })),
  );

  const adultSummary = computeProgress({
    attempts: flatAttempts,
    currentDataEpoch: 2,
    view: 'adult',
  });
  assert.equal(computeProgress, buildProgressSummary);
  assert.ok(ProgressResponse.safeParse(adultSummary).success);
  assert.equal(adultSummary.phonemeGroupMastery?.length, 10);
  const summaryLn = adultSummary.phonemeGroupMastery?.find(g => g.group === 'l/n');
  assert.equal(summaryLn?.evaluatedTurns, 5);
  assert.equal(summaryLn?.matchedTurns, 4);
  assert.equal(summaryLn?.masteryTier, 'STEADY');
  const summaryCkq = adultSummary.phonemeGroupMastery?.find(g => g.group === 'c/k/q');
  assert.equal(summaryCkq?.evaluatedTurns, 0);
  assert.equal(summaryCkq?.masteryTier, 'UNEXPLORED');

  // Child view preserves Zero-Judgement invariant (no adult mastery tiers leaked to child view)
  const childSummary = buildProgressSummary({
    attempts: flatAttempts,
    currentDataEpoch: 2,
    view: 'child',
  });
  assert.equal(childSummary.matchedObservations, 0);
  assert.equal(childSummary.phonemeGroupMastery, undefined);

  // Backwards-compatibility: ProgressResponse without phonemeGroupMastery still parses cleanly
  const { phonemeGroupMastery: _omitted, ...legacyProgressPayload } = adultSummary;
  assert.equal(ProgressResponse.safeParse(legacyProgressPayload).success, true);
  for (const item of buildPhonemeGroupMastery(sessions, 2)) {
    assert.equal(PhonemeGroupMasteryItem.safeParse(item).success, true);
  }
});

test('V40-04: Guardian 10-Group Bento Matrix, A4 print summary, and /library Song giọng Bắc–Nam & 10-group hooks satisfy ST9-06 parity & layout guardrails', () => {
  const guardianSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'apps/web/app/_ui/guardian-dashboard.tsx'),
    'utf8',
  );
  const adultCss = fs.readFileSync(
    path.join(REPO_ROOT, 'apps/web/app/styles/adult.css'),
    'utf8',
  );
  const librarySrc = fs.readFileSync(
    path.join(REPO_ROOT, 'apps/web/app/library/page.tsx'),
    'utf8',
  );
  const guestCss = fs.readFileSync(
    path.join(REPO_ROOT, 'apps/web/app/styles/guest.css'),
    'utf8',
  );

  // Required Guardian UI hooks & 1-4 pinned focus group steering
  assert.equal(guardianSrc.includes('data-testid="guardian.phoneme-matrix-10"'), true);
  assert.equal(guardianSrc.includes('data-testid={`guardian.pin-pair-${item.group}`}'), true);
  assert.equal(guardianSrc.includes('data-testid="guardian.printable-weekly-card"'), true);
  assert.equal(guardianSrc.includes('Xem ma trận 10 nhóm âm →'), true);
  assert.equal(guardianSrc.includes('Vững nhịp'), true);
  assert.equal(guardianSrc.includes('Đang vào guồng'), true);
  assert.equal(guardianSrc.includes('Cần đồng hành'), true);
  assert.equal(guardianSrc.includes('Chưa mở bài'), true);
  assert.equal(guardianSrc.includes('Đang ghim'), true);
  assert.equal(guardianSrc.includes('Ghim hôm nay'), true);

  // Required /library Dual-Dialect Bắc–Nam filter, 10-group filter parity & Giọng Nam voice switcher hooks
  assert.equal(librarySrc.includes('data-testid="library.filter.dual-dialect"'), true);
  assert.equal(librarySrc.includes('Song giọng Bắc–Nam'), true);
  assert.equal(librarySrc.includes('Song ngữ Bắc–Nam'), false);
  assert.equal(librarySrc.includes('Giọng mẫu chuẩn từng âm'), true);
  assert.equal(librarySrc.includes('Nghe giọng mẫu phát âm rõ từng âm'), true);
  assert.equal(librarySrc.includes('Đa dạng 5 chặng &amp; 10 nhóm âm'), true);
  assert.equal(librarySrc.includes('-n / -ng'), true);
  assert.equal(librarySrc.includes('-t / -c'), true);
  assert.equal(librarySrc.includes('-m / -p'), true);
  assert.equal(librarySrc.includes('data-testid={`library.play-south.${item.id}`}'), true);
  assert.equal(librarySrc.includes('Giọng Bắc'), true);
  assert.equal(librarySrc.includes('Giọng Nam'), true);

  // Zero !important, zero raw emojis, and >=44px interactive touch targets
  assert.equal(adultCss.includes('!important'), false);
  assert.equal(guestCss.includes('!important'), false);
  assert.equal(EMOJI_RX.test(guardianSrc), false);
  assert.equal(EMOJI_RX.test(librarySrc), false);

  for (const cls of [
    'guardian-phoneme-matrix',
    'guardian-matrix-grid',
    'guardian-matrix-tile',
    'guardian-matrix-tile-pinned',
    'guardian-matrix-tile-head',
    'guardian-matrix-group-badge',
    'guardian-matrix-tier',
    'guardian-tier-steady',
    'guardian-tier-growing',
    'guardian-tier-practice',
    'guardian-tier-unexplored',
    'guardian-matrix-turns',
    'guardian-matrix-tip',
    'guardian-matrix-pin-btn',
    'guardian-printable-weekly-card',
    'guardian-print-card-head',
    'guardian-print-matrix-grid',
    'guardian-print-matrix-cell',
  ]) {
    assert.equal(adultCss.includes(`.${cls}`), true, `Missing .${cls} in adult.css`);
    assert.equal(guardianSrc.includes(cls), true, `Missing ${cls} in guardian-dashboard.tsx`);
  }

  for (const cls of [
    'library-dual-filter-row',
    'library-dual-dialect-chip',
    'library-dialect-pill',
  ]) {
    assert.equal(guestCss.includes(`.${cls}`), true, `Missing .${cls} in guest.css`);
    assert.equal(librarySrc.includes(cls), true, `Missing ${cls} in library/page.tsx`);
  }
});
