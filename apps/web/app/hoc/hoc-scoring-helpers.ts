import {
  analyzeVietnameseText,
  deriveCodaMinimalFoil,
  deriveLnMinimalFoil,
  detectPhonologicalPairGroup,
  normalizeVietnameseText,
  type DailyMasteryLevelType,
  type DailyPathResponseType,
  type DailyPathTurnType,
  type LearnerProfileType,
  type PronunciationScoreResponseType,
  type PronunciationVerdictType,
  type SyllableScoreType,
} from '@speakup/contracts';

export const MASTERY_LABELS_VI: Readonly<Record<DailyMasteryLevelType, string>> = {
  UNEXPLORED: 'Chưa luyện',
  GROWING: 'Đang luyện',
  NEEDS_REVIEW: 'Cần ôn',
  STEADY: 'Đã vững',
};

const PAIR_GROUP_LABELS_VI: Readonly<Record<string, string>> = {
  tone: 'Thanh điệu',
  'tones-6': '6 Thanh điệu',
  'hỏi/ngã': 'Thanh hỏi / ngã',
  'sắc/huyền': 'Thanh sắc / huyền',
  final_coda: 'Âm cuối',
  coda: 'Âm cuối',
  'n/ng,t/c,m/p': 'Âm cuối khép gọn',
  'l/n': 'Cặp L / N',
  's/x': 'Cặp S / X',
  'tr/ch': 'Cặp TR / CH',
  'r/d/gi': 'Cặp R / D / GI',
  'n/ng': 'Âm cuối -N / -NG',
  't/c': 'Âm cuối -T / -C',
  'm/p': 'Âm cuối -M / -P',
};

export function formatPairGroupVi(pairGroup: string): string {
  const key = pairGroup.trim().toLocaleLowerCase('vi-VN');
  return PAIR_GROUP_LABELS_VI[key] ?? pairGroup.replace(/_/g, ' ').toLocaleUpperCase('vi-VN');
}

export function sanitizeChildFeedbackText(raw: string): string {
  const pctPattern = new RegExp('\\d+(?:[.,]\\d+)?\\s*\\x25|\\x25', 'g');
  return raw
    .replace(pctPattern, '')
    .replace(
      /(?<![\p{L}\p{N}\p{M}])(?:sai\s*rồi|thất\s*bại|mất\s*mạng|sai|lỗi|kém|yếu|thua)(?![\p{L}\p{N}\p{M}])/giu,
      'cần nghe thêm',
    )
    .replace(/(?:phát\s*âm|đọc|nói|giọng|âm|xếp)\s+chuẩn/giu, 'mẫu rõ nét')
    .replace(/chuẩn\s+(?:phát\s*âm|giọng)/giu, 'rõ giọng mẫu')
    .replace(/\s+/g, ' ')
    .trim();
}

export function appendUniqueMissedTurn(
  existing: readonly DailyPathTurnType[],
  turn: DailyPathTurnType,
  maxUnique = 2,
): DailyPathTurnType[] {
  const targetNorm = normalizeVietnameseText(turn.exercise.targetText).toLocaleLowerCase('vi-VN');
  const alreadyTracked = existing.some(
    item =>
      item.exercise.id === turn.exercise.id ||
      normalizeVietnameseText(item.exercise.targetText).toLocaleLowerCase('vi-VN') === targetNorm,
  );
  if (alreadyTracked || existing.length >= maxUnique) {
    return [...existing];
  }
  return [...existing, turn];
}

export function buildSyntheticPronunciationScore(
  targetText: string,
  verdict: PronunciationVerdictType,
  learnerProfile: LearnerProfileType,
): PronunciationScoreResponseType {
  const analysis = analyzeVietnameseText(targetText);
  const words = targetText.trim().split(/\s+/).filter(Boolean);
  const syllables: SyllableScoreType[] = words.map((word, index) => {
    const syl = analysis.valid ? analysis.syllables[index] : undefined;
    const initialExp = syl?.initial ?? '';
    const rimeExp = syl?.rhyme ?? word;
    const toneExp = syl?.tone ?? 'ngang';
    const isOk = verdict === 'CORRECT';
    const initialConfusion =
      initialExp === 'n' ? 'l' : initialExp === 'l' ? 'n' : initialExp || 'm';
    const rimeConfusion = /(?:ng|nh|ch|c|m|n|p|t)$/u.test(rimeExp)
      ? rimeExp.replace(/(?:ng|nh|ch|c|m|n|p|t)$/u, '')
      : rimeExp;
    const toneConfusion = toneExp === 'ngã' ? 'hỏi' : toneExp === 'hỏi' ? 'ngã' : 'ngang';
    const confuseInitial = !isOk && learnerProfile !== 'ETHNIC_MINORITY';
    const confuseRimeOrTone = !isOk && learnerProfile === 'ETHNIC_MINORITY';

    return {
      text: word,
      initial: {
        expected: initialExp,
        heard: confuseInitial ? initialConfusion : initialExp,
        gop: isOk ? -0.18 : -1.42,
        margin: isOk ? 1.25 : -0.45,
        ok: !confuseInitial,
      },
      rime: {
        expected: rimeExp,
        heard: confuseRimeOrTone ? rimeConfusion : rimeExp,
        gop: isOk ? -0.22 : -1.35,
        margin: isOk ? 1.12 : -0.38,
        ok: !confuseRimeOrTone,
      },
      tone: {
        expected: toneExp,
        heard: confuseRimeOrTone ? toneConfusion : toneExp,
        gop: isOk ? -0.15 : -1.28,
        margin: isOk ? 1.3 : -0.42,
        ok: !confuseRimeOrTone,
      },
      verdict,
      hint: isOk
        ? 'Âm đầu, vần cuối và đường thanh đều rõ nét!'
        : learnerProfile === 'ETHNIC_MINORITY'
          ? 'Mình giữ nhịp khép cuối từ và lượn theo đường thanh chậm 0,8× nhé.'
          : 'Mình nghe lại mẫu miền Bắc rồi đặt nhẹ đầu lưỡi thử lần nữa nhé.',
    };
  });

  return {
    syllables,
    overallVerdict: verdict,
    coachingHint:
      verdict === 'CORRECT'
        ? 'Giọng của bé vang và rõ lắm! Mình sang chặng tiếp nhé.'
        : 'Gần khớp rồi! Bé quan sát màu từng phần âm và nghe lại mẫu nhé.',
    latencyMs: 120,
    modelId: 'local-gop-aligner-v1',
    matchedTarget: verdict === 'CORRECT' ? targetText : null,
    targetText,
    learnerProfile,
    calibrated: false,
  };
}

export function selectFallbackUnitLesson(
  basePath: DailyPathResponseType,
  requestedUnitId?: string,
): DailyPathResponseType {
  if (!requestedUnitId) return basePath;
  const targetUnit = basePath.units.find(u => u.unitId === requestedUnitId && u.unlocked);
  if (!targetUnit) return basePath;
  const groupTokens = targetUnit.pairGroup
    .toLocaleLowerCase('vi-VN')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const matchesUnit = (pair: string): boolean => {
    const p = pair.trim().toLocaleLowerCase('vi-VN');
    if (groupTokens.includes(p)) return true;
    if (groupTokens.includes('tone') && (p.includes('hỏi') || p.includes('ngã') || p.includes('thanh'))) {
      return true;
    }
    if (groupTokens.includes('final_coda') && (p === 'n/ng' || p === 't/c' || p === 'm/p')) {
      return true;
    }
    return false;
  };
  const prioritized = [
    ...basePath.todayLesson.turns.filter(t => matchesUnit(t.exercise.phonologicalPair)),
    ...basePath.todayLesson.turns.filter(t => !matchesUnit(t.exercise.phonologicalPair)),
  ].map((turn, idx) => ({ ...turn, turnIndex: idx }));

  return {
    ...basePath,
    todayLesson: {
      unitId: targetUnit.unitId,
      lessonTitle: targetUnit.title,
      turns: prioritized,
    },
  };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UNSAFE_QUERY_TARGET_RE = /[0-9@"'`/\\<>]/;

export function focusOrPrependExerciseInPath(
  path: DailyPathResponseType,
  queryExerciseId: string,
  queryTargetText: string,
): DailyPathResponseType {
  const cleanId = queryExerciseId.trim();
  const normTarget = normalizeVietnameseText(queryTargetText).trim().replace(/\s+/g, ' ');
  if (!cleanId && !normTarget) return path;

  const targetLower = normTarget.toLocaleLowerCase('vi-VN');
  const parsedTarget =
    normTarget.length > 0 && normTarget.length <= 80 && !UNSAFE_QUERY_TARGET_RE.test(normTarget)
      ? analyzeVietnameseText(normTarget)
      : null;
  const isTargetSafe = Boolean(parsedTarget?.valid);

  const existingIdx = path.todayLesson.turns.findIndex(
    turn =>
      (cleanId.length > 0 && turn.exercise.id === cleanId) ||
      (isTargetSafe &&
        normalizeVietnameseText(turn.exercise.targetText).toLocaleLowerCase('vi-VN') === targetLower),
  );

  if (existingIdx >= 0) {
    const matched = path.todayLesson.turns[existingIdx]!;
    const focusedFirst: DailyPathTurnType = {
      ...matched,
      turnIndex: 0,
      turnKind: 'LISTEN_REPEAT',
    };
    const rest = path.todayLesson.turns.filter((_, idx) => idx !== existingIdx);
    const reordered = [focusedFirst, ...rest].map((turn, idx) => ({ ...turn, turnIndex: idx }));
    return { ...path, todayLesson: { ...path.todayLesson, turns: reordered } };
  }

  if (!isTargetSafe || !parsedTarget) return path;

  const fallbackUuid =
    path.todayLesson.turns[0]?.exercise.id ?? '00000000-0000-4000-8000-000000003501';
  const resolvedId = UUID_PATTERN.test(cleanId) ? cleanId : fallbackUuid;
  const detectedPair = detectPhonologicalPairGroup(normTarget);
  const codaFoil = deriveCodaMinimalFoil(normTarget);
  const lnFoil = deriveLnMinimalFoil(normTarget);
  const pairGroup = detectedPair !== 'other' ? detectedPair : (codaFoil?.codaPair ?? 'l/n');
  const sylCount = parsedTarget.syllables.length;
  const contentUnit = sylCount <= 1 ? 'WORD' : sylCount <= 3 ? 'PHRASE' : 'SENTENCE';
  const title = normTarget.charAt(0).toLocaleUpperCase('vi-VN') + normTarget.slice(1);

  const prependedTurn: DailyPathTurnType = {
    turnIndex: 0,
    turnKind: 'LISTEN_REPEAT',
    sourceBucket: 'NEW',
    exercise: {
      id: resolvedId,
      title,
      targetText: normTarget,
      acceptedAnswers: [normTarget],
      contentUnit,
      interactionMode: 'LISTEN_REPEAT',
      minimalPairText: lnFoil?.foilText ?? codaFoil?.foilText ?? null,
      minimalPairImage: null,
      minimalPairAudio: null,
      modelAudio: null,
      promptImage: null,
      phonologicalPair: pairGroup,
      tones: parsedTarget.syllables.map(s => s.tone),
      articulatoryHint:
        'Bé đọc rõ từng tiếng để Chim Chích tô màu âm đầu, vần cuối và thanh điệu nhé.',
      slowPlaybackDefault: path.learnerProfile === 'ETHNIC_MINORITY',
    },
  };

  const nextTurns = [prependedTurn, ...path.todayLesson.turns]
    .slice(0, 6)
    .map((turn, idx) => ({ ...turn, turnIndex: idx }));

  return { ...path, todayLesson: { ...path.todayLesson, turns: nextTurns } };
}
