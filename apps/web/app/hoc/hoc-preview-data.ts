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

export function sanitizeChildFeedbackText(raw: string): string {
  const pctPattern = new RegExp('\\d+(?:[.,]\\d+)?\\s*\\x25|\\x25', 'g');
  return raw
    .replace(pctPattern, '')
    .replace(/(?<![\p{L}\p{N}\p{M}])(?:sai\s*rồi|thất\s*bại|mất\s*mạng|sai|lỗi|kém|yếu|thua)(?![\p{L}\p{N}\p{M}])/giu, 'cần nghe thêm')
    .replace(/(?:phát\s*âm|đọc|nói|giọng|âm|xếp)\s+chuẩn/giu, 'mẫu rõ nét')
    .replace(/chuẩn\s+(?:phát\s*âm|giọng)/giu, 'rõ giọng mẫu')
    .replace(/\s+/g, ' ')
    .trim();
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
    const initialConfusion = initialExp === 'n' ? 'l' : initialExp === 'l' ? 'n' : initialExp || 'm';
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

export function buildFallbackDailyPath(
  learnerProfile: LearnerProfileType = 'NORTH_STANDARD',
): DailyPathResponseType {
  const isEthnic = learnerProfile === 'ETHNIC_MINORITY';
  const units = isEthnic
    ? [
        { unitId: 'unit-ethnic-1-tones', pairGroup: 'tone', title: '6 Thanh điệu tiếng Việt', subtitle: 'Nghe chọn và giữ vững đường nét 6 thanh điệu Bắc Bộ ở tốc độ 0,8×', lessonsTotal: 5, lessonsCompleted: 1, masteryLevel: 'GROWING' as const, unlocked: true },
        { unitId: 'unit-ethnic-2-coda', pairGroup: 'final_coda', title: 'Âm cuối -p, -t, -c, -ng, -nh', subtitle: 'Lắng nghe và khép gọn âm cuối không bị rơi cuối từ', lessonsTotal: 5, lessonsCompleted: 0, masteryLevel: 'NEEDS_REVIEW' as const, unlocked: true },
        { unitId: 'unit-ethnic-3-ln', pairGroup: 'l/n', title: 'Đầu lưỡi L & N', subtitle: 'Nghe chọn trước rồi bật rõ đầu lưỡi L, ngân mũi N', lessonsTotal: 5, lessonsCompleted: 0, masteryLevel: 'UNEXPLORED' as const, unlocked: false },
        { unitId: 'unit-ethnic-4-sx', pairGroup: 's/x', title: 'Gió nhẹ S & X', subtitle: 'Nghe chọn trước rồi thổi hơi nhẹ cho S và X', lessonsTotal: 5, lessonsCompleted: 0, masteryLevel: 'UNEXPLORED' as const, unlocked: false },
        { unitId: 'unit-ethnic-5-trch', pairGroup: 'tr/ch', title: 'Uốn lưỡi TR & CH', subtitle: 'Nghe chọn trước rồi uốn lưỡi TR và hạ mặt lưỡi CH', lessonsTotal: 5, lessonsCompleted: 0, masteryLevel: 'UNEXPLORED' as const, unlocked: false },
      ]
    : [
        { unitId: 'unit-north-1-ln', pairGroup: 'l/n', title: 'Đầu lưỡi L & N', subtitle: 'Phân biệt âm bên L và âm mũi N qua cặp từ gần gũi', lessonsTotal: 5, lessonsCompleted: 2, masteryLevel: 'GROWING' as const, unlocked: true },
        { unitId: 'unit-north-2-sx', pairGroup: 's/x', title: 'Gió nhẹ S & X', subtitle: 'Cảm nhận luồng hơi cong lưỡi S và mỉm môi nhẹ X', lessonsTotal: 5, lessonsCompleted: 5, masteryLevel: 'STEADY' as const, unlocked: true },
        { unitId: 'unit-north-3-trch', pairGroup: 'tr/ch', title: 'Uốn lưỡi TR & CH', subtitle: 'Tập uốn đầu lưỡi TR đối chiếu mặt lưỡi êm CH', lessonsTotal: 5, lessonsCompleted: 1, masteryLevel: 'NEEDS_REVIEW' as const, unlocked: true },
        { unitId: 'unit-north-4-coda', pairGroup: 'n/ng,t/c,m/p', title: 'Âm cuối khép gọn', subtitle: 'Giữ trọn nhịp khép âm cuối -n/-ng, -t/-c, -m/-p', lessonsTotal: 5, lessonsCompleted: 0, masteryLevel: 'UNEXPLORED' as const, unlocked: true },
        { unitId: 'unit-north-5-tone', pairGroup: 'hỏi/ngã', title: 'Dấu thanh trầm bổng', subtitle: 'Luyện đường lượn cao độ thanh hỏi và thanh ngã', lessonsTotal: 5, lessonsCompleted: 0, masteryLevel: 'UNEXPLORED' as const, unlocked: false },
      ];

  const baseItems = [
    {
      id: '00000000-0000-4000-8000-000000003534',
      title: 'Vẻ đẹp',
      targetText: 'vẻ đẹp',
      minimalPairText: 'vẽ tranh',
      modelAudio: '/audio/v40-mega/v40-mp-164-ve-dep.wav',
      promptImage: '/illustrations/items/nu-cuoi.svg',
      phonologicalPair: 'hỏi/ngã',
      tones: ['hỏi', 'nặng'],
      articulatoryHint: 'Lượn nhẹ giọng xuống rồi nâng lên cho dấu hỏi, khép đôi môi gọn cuối tiếng đẹp.',
    },
    {
      id: '00000000-0000-4000-8000-000000003541',
      title: 'Bản làng',
      targetText: 'bản làng',
      minimalPairText: 'bảng phấn',
      modelAudio: '/audio/v40-mega/v40-mp-004-ban-lang.wav',
      promptImage: '/illustrations/ln-v1/ln-lang-que.svg',
      phonologicalPair: 'n/ng',
      tones: ['hỏi', 'huyền'],
      articulatoryHint: 'Chạm đầu lưỡi lên lợi trên cho -n ở bản, mở nhẹ gốc lưỡi ngân âm -ng ở làng.',
    },
    {
      id: '00000000-0000-4000-8000-000000003501',
      title: 'No',
      targetText: 'no',
      minimalPairText: 'lo',
      modelAudio: '/audio/ln-v1/ln-mp-n-no-lo.wav',
      promptImage: '/illustrations/ln-v1/ln-bung-no.svg',
      phonologicalPair: 'l/n',
      tones: ['ngang'],
      articulatoryHint: 'Chạm đầu lưỡi sát lợi trên và ngân nhẹ qua mũi cho âm N.',
    },
    {
      id: '00000000-0000-4000-8000-000000003512',
      title: 'Ngôi sao',
      targetText: 'ngôi sao',
      minimalPairText: 'xôn xao',
      modelAudio: '/audio/v37-diverse/v37-mp-sx-ngoi-sao.wav',
      promptImage: '/illustrations/items/ngoi-sao.svg',
      phonologicalPair: 's/x',
      tones: ['ngang', 'ngang'],
      articulatoryHint: 'Cong nhẹ đầu lưỡi hướng lên vòm miệng khi đọc tiếng sao.',
    },
  ];

  const turns = Array.from({ length: 8 }, (_, idx) => {
    const pairSlot = Math.floor(idx / 2);
    const itemSlot = pairSlot - Math.floor(pairSlot / baseItems.length) * baseItems.length;
    const raw = baseItems[itemSlot]!;
    const bucket = idx < 5 ? ('NEW' as const) : idx < 7 ? ('REVIEW' as const) : ('CONFUSED_FOCUS' as const);
    const mod3 = idx - Math.floor(idx / 3) * 3;
    const turnKind = isEthnic
      ? (idx & 1) === 0
        ? ('LISTEN_SELECT' as const)
        : ('LISTEN_REPEAT' as const)
      : idx === 0
        ? ('LISTEN_SELECT' as const)
        : mod3 === 1
          ? ('LISTEN_REPEAT' as const)
          : mod3 === 2
            ? ('PICTURE_NAMING' as const)
            : ('READ_WORD' as const);

    return {
      turnIndex: idx,
      turnKind,
      sourceBucket: bucket,
      exercise: {
        id: raw.id,
        title: raw.title,
        targetText: raw.targetText,
        acceptedAnswers: [raw.targetText],
        contentUnit: 'WORD' as const,
        interactionMode: 'LISTEN_REPEAT' as const,
        minimalPairText: raw.minimalPairText,
        minimalPairImage: null,
        minimalPairAudio: null,
        modelAudio: raw.modelAudio,
        promptImage: raw.promptImage,
        phonologicalPair: raw.phonologicalPair,
        tones: raw.tones,
        articulatoryHint: raw.articulatoryHint,
        slowPlaybackDefault: isEthnic,
      },
    };
  });

  return {
    childId: '00000000-0000-4000-8000-000000000101',
    learnerProfile,
    day: '2026-12-13',
    dailyGoalMinutes: 5,
    todayMinutes: 2,
    todayXp: 30,
    goalMet: false,
    streakDays: 3,
    streakFreezes: 1,
    freezeUsedRecently: false,
    dueReviewCount: 2,
    units,
    todayLesson: {
      unitId: units[0]!.unitId,
      lessonTitle: units[0]!.title,
      turns,
    },
    ethnicMinorityBreakdown: isEthnic
      ? {
          toneMastery: 'GROWING',
          finalConsonantMastery: 'NEEDS_REVIEW',
          toneSteadyCount: 2,
          finalConsonantSteadyCount: 1,
          toneEvaluatedCount: 4,
          finalConsonantEvaluatedCount: 3,
        }
      : null,
  };
}
