import {
  analyzeVietnameseText,
  canonicalizeVietnameseTextOrthography,
  normalizeVietnameseText,
  type VietnameseTone,
} from './vietnamese.ts';
import {
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from './ui-guardrails.ts';

export const PHONOLOGICAL_HINT_DISCLAIMER =
  'Gợi ý đồng hành ngôn ngữ cho người lớn, không chấm điểm hay thay thế đánh giá chuyên môn.' as const;

export type PhonologicalHintAudience = 'ADULT_COMPANION_ONLY';
export type ConsonantFocusPair =
  | 'l / n'
  | 'tr / ch'
  | 's / x'
  | 'r / d / gi'
  | 'ng / ngh'
  | 'c / k / q';
export type ToneFocusPair = 'thanh hỏi / thanh ngã';

export interface BuildPhonologicalHintInput {
  targetText: string;
  acceptedAnswers?: readonly string[];
  observedTranscript?: string | null;
  audience?: PhonologicalHintAudience | string;
}

export interface PhonologicalSyllableBreakdown {
  index: number;
  syllable: string;
  valid: boolean;
  initial: string;
  rhyme: string;
  tone: VietnameseTone;
}

export interface ConsonantFocusHint {
  pair: ConsonantFocusPair;
  index: number;
  syllable: string;
  initial: string;
  observedInitial?: string;
  tip: string;
}

export interface ToneFocusHint {
  pair: ToneFocusPair;
  index: number;
  syllable: string;
  tone: 'hỏi' | 'ngã';
  observedTone?: VietnameseTone;
  tip: string;
}

export interface RegionalDialectHint {
  pair: string;
  matchedTerm: string;
  variants: string[];
  tip: string;
}

export interface VietnamesePhonologicalCompanionHint {
  audience: PhonologicalHintAudience;
  calibrated: false;
  nonDiagnostic: true;
  disclaimer: typeof PHONOLOGICAL_HINT_DISCLAIMER;
  targetText: string;
  acceptedAnswers: string[];
  observedTranscript: string | null;
  syllables: PhonologicalSyllableBreakdown[];
  consonantFocuses: ConsonantFocusHint[];
  toneFocuses: ToneFocusHint[];
  regionalDialectNotes: RegionalDialectHint[];
  coachingTips: string[];
}

interface ConsonantPairRule {
  pair: ConsonantFocusPair;
  initials: ReadonlySet<string>;
  tipsByInitial: Readonly<Record<string, string>>;
}

const CONSONANT_FOCUS_RULES: readonly ConsonantPairRule[] = [
  {
    pair: 'l / n',
    initials: new Set(['l', 'n']),
    tipsByInitial: {
      l: "Chạm nhẹ đầu lưỡi lên vòm lợi trên khi bật âm 'l-', sau đó hạ lưỡi tự nhiên vào nguyên âm; thử nghe mẫu 0.8x trước khi nói cùng bé.",
      n: "Đặt đầu lưỡi áp nhẹ mặt sau răng trên và thả hơi qua mũi êm dịu khi nói âm 'n-'; người lớn làm mẫu chậm từng tiếng.",
    },
  },
  {
    pair: 'tr / ch',
    initials: new Set(['tr', 'ch']),
    tipsByInitial: {
      tr: "Âm 'tr-' hơi cong nhẹ đầu lưỡi về phía ngạc cứng; nhiều phương ngữ đọc nhẹ gần 'ch-', người lớn chỉ cần làm mẫu chậm rõ theo giọng gia đình.",
      ch: "Âm 'ch-' đặt mặt lưỡi phẳng và thả hơi nhẹ nhàng; có thể nghe mẫu 0.8x để bé cảm nhận độ rõ của âm đầu.",
    },
  },
  {
    pair: 's / x',
    initials: new Set(['s', 'x']),
    tipsByInitial: {
      s: "Âm 's-' hơi uốn nhẹ đầu lưỡi với luồng hơi đều; người lớn có thể kéo dài nhẹ tiếng gió trước khi nối sang vần.",
      x: "Âm 'x-' giữ đầu lưỡi thư giãn gần chân răng cửa; kết hợp nghe mẫu 0.8x và nhắc bé thả lỏng môi.",
    },
  },
  {
    pair: 'r / d / gi',
    initials: new Set(['r', 'd', 'gi']),
    tipsByInitial: {
      r: "Với âm 'r-', gợi ý bé rung nhẹ đầu lưỡi một nhịp ngắn hoặc làm mẫu chậm; nhóm 'r / d / gi' có cách phát âm đa dạng theo vùng miền.",
      d: "Âm 'd-' được nói nhẹ nhàng tùy giọng vùng miền; người lớn làm mẫu tự nhiên theo thói quen giao tiếp của gia đình.",
      gi: "Âm 'gi-' nối mượt sang nguyên âm chính; có thể cho bé nghe mẫu 0.8x rồi lặp lại chậm theo nhịp tay.",
    },
  },
  {
    pair: 'ng / ngh',
    initials: new Set(['ng', 'ngh']),
    tipsByInitial: {
      ng: "Âm 'ng-' đặt cuống lưỡi nâng nhẹ chạm vòm mềm và thả hơi êm qua mũi; trong chính tả tiếng Việt, 'ng-' đứng trước a, ă, â, o, ô, ơ, u, ư (cùng nhóm quy tắc với 'g-' và 'c-').",
      ngh: "Âm 'ngh-' phát âm tương tự 'ng-', được viết thành 'ngh-' khi đứng trước e, ê, i (cùng nhóm quy tắc với 'gh-' và 'k-'); người lớn cho bé nghe mẫu 0.8x rồi nói chậm từng tiếng.",
    },
  },
  {
    pair: 'c / k / q',
    initials: new Set(['c', 'k', 'qu']),
    tipsByInitial: {
      c: "Âm 'c-' chạm nhẹ cuống lưỡi vào vòm mềm trước các nguyên âm a, ă, â, o, ô, ơ, u, ư; khi đứng trước e, ê, i thì tiếng Việt viết là 'k-' (tương đồng quy tắc 'gh-' và 'ngh-').",
      k: "Âm 'k-' phát âm ở cùng vị trí cuống lưỡi như 'c-', dùng trước e, ê, i (và y trong một số từ như kỹ, kỷ) theo quy tắc 'k / gh / ngh'; người lớn làm mẫu chậm từng tiếng.",
      qu: "Trong chính tả tiếng Việt, 'q' luôn đi cùng 'u' thành âm đầu 'qu-'; người lớn gợi ý bé tròn môi nhẹ ở đầu tiếng rồi mở mượt sang nguyên âm sau khi nghe mẫu 0.8x.",
    },
  },
];

const TONE_FOCUS_TIPS: Readonly<Record<'hỏi' | 'ngã', string>> = {
  hỏi: "Thanh hỏi hạ nhẹ cao độ xuống rồi nhấc nhẹ ở cuối tiếng; thử nghe mẫu 0.8x và vẽ nhịp tay vòng cung nhẹ cùng bé.",
  ngã: "Thanh ngã đi lên cao kèm nhịp ngắt nhẹ giữa tiếng; ở một số vùng miền thanh hỏi và thanh ngã nghe gần nhau, người lớn cứ làm mẫu thoải mái.",
};

interface RegionalDialectEntry {
  pair: string;
  terms: readonly string[];
  displayVariants?: readonly string[];
  tip: string;
}

const REGIONAL_DIALECT_ENTRIES: readonly RegionalDialectEntry[] = [
  {
    pair: 'quả / trái',
    terms: ['quả', 'trái'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'quả' (phổ biến miền Bắc) và 'trái' (phổ biến miền Nam) đều tự nhiên và được chấp nhận.",
  },
  {
    pair: 'bát / chén',
    terms: ['bát', 'chén'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'bát' và 'chén' là cặp từ tương đương theo vùng miền khi gọi đồ dùng ăn cơm.",
  },
  {
    pair: 'thìa / muỗng',
    terms: ['thìa', 'muỗng'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'thìa' và 'muỗng' đều là từ quen thuộc ở các địa phương khác nhau.",
  },
  {
    pair: 'lợn / heo',
    terms: ['con lợn', 'con heo', 'lợn'],
    displayVariants: ['lợn', 'heo'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'lợn' và 'heo' cùng chỉ một con vật quen thuộc, bé dùng cách gọi nào trong gia đình cũng phù hợp.",
  },
  {
    pair: 'cốc / ly',
    terms: ['cốc', 'ly'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'cốc' và 'ly' đều mang cùng nghĩa đồ đựng nước trong sinh hoạt hằng ngày.",
  },
  {
    pair: 'dứa / thơm / khóm',
    terms: ['dứa', 'trái thơm', 'trái khóm', 'khóm'],
    displayVariants: ['dứa', 'thơm', 'khóm'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'dứa', 'thơm' và 'khóm' là các tên gọi địa phương cùng chỉ một loại trái cây.",
  },
  {
    pair: 'ngô / bắp',
    terms: ['quả ngô', 'bắp ngô', 'trái bắp', 'ngô'],
    displayVariants: ['ngô', 'bắp'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'ngô' và 'bắp' đều tự nhiên tùy theo thói quen ngôn ngữ của từng vùng.",
  },
  {
    pair: 'đỗ / đậu',
    terms: ['đỗ', 'đậu'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'đỗ' và 'đậu' là cách gọi đồng nghĩa quen thuộc giữa các miền.",
  },
  {
    pair: 'quả bóng / trái banh',
    terms: ['quả bóng', 'trái banh'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'quả bóng' (phổ biến miền Bắc) và 'trái banh' (phổ biến miền Nam) đều tự nhiên và được chấp nhận.",
  },
  {
    pair: 'bông hoa / đóa hoa',
    terms: ['bông hoa', 'đóa hoa', 'đoá hoa'],
    displayVariants: ['bông hoa', 'đóa hoa'],
    tip: "Tôn trọng cách gọi đa dạng trong tiếng Việt: 'bông hoa' và 'đóa hoa' là hai cách diễn đạt đồng nghĩa quen thuộc, bé dùng cách nào cũng tự nhiên.",
  },
  {
    pair: 'bố mẹ / ba má',
    terms: ['bố mẹ', 'ba má'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'bố mẹ' (phổ biến miền Bắc) và 'ba má' (phổ biến miền Nam) cùng mang nghĩa thân thương trong gia đình.",
  },
  {
    pair: 'ô tô / xe hơi',
    terms: ['ô tô', 'xe hơi'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'ô tô' và 'xe hơi' cùng chỉ một phương tiện quen thuộc giữa các miền.",
  },
  {
    pair: 'tàu hỏa / xe lửa',
    terms: ['tàu hỏa', 'tàu hoả', 'xe lửa'],
    displayVariants: ['tàu hỏa', 'xe lửa'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'tàu hỏa' và 'xe lửa' là cặp từ đồng nghĩa quen thuộc giữa miền Bắc và miền Nam.",
  },
  {
    pair: 'hạt lạc / đậu phộng',
    terms: ['hạt lạc', 'củ lạc', 'đậu phộng'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'hạt lạc' hay 'củ lạc' (miền Bắc) và 'đậu phộng' (phổ biến miền Nam) đều cùng chỉ một loại hạt quen thuộc.",
  },
  {
    pair: 'cái ô / cây dù',
    terms: ['cái ô', 'cây dù', 'cái dù'],
    displayVariants: ['cái ô', 'cây dù'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'cái ô' (phổ biến miền Bắc) và 'cây dù' (phổ biến miền Nam) cùng chỉ vật dụng che nắng mưa.",
  },
  {
    pair: 'củ sắn / củ khoai mì',
    terms: ['củ sắn', 'củ khoai mì', 'khoai mì'],
    displayVariants: ['củ sắn', 'củ khoai mì'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'củ sắn' (miền Bắc) và 'củ khoai mì' (miền Nam) là hai tên gọi địa phương cho cùng một loại củ quen thuộc.",
  },
  {
    pair: 'quả mận / trái roi',
    terms: ['quả mận', 'trái roi', 'quả roi', 'trái mận'],
    displayVariants: ['quả roi', 'trái mận', 'quả mận'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: tên gọi trái cây có thể khác nhau theo miền (như 'quả roi' ngoài Bắc tương ứng 'trái mận' trong Nam, hoặc 'quả mận' / 'trái roi'), gia đình cứ dùng từ quen thuộc hằng ngày.",
  },
  {
    pair: 'quả na / trái mãng cầu',
    terms: ['quả na', 'trái mãng cầu', 'mãng cầu'],
    displayVariants: ['quả na', 'trái mãng cầu'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'quả na' (phổ biến miền Bắc) và 'trái mãng cầu' (phổ biến miền Nam) cùng chỉ một loại trái cây quen thuộc.",
  },
];

function stripPunctuationForAnalysis(text: string): string {
  return normalizeVietnameseText(text)
    .replace(/[^\p{L}\p{N}\p{M}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isTokenSafeForCompanionTip(token: string): boolean {
  const normalized = normalizeVietnameseText(token);
  if (!normalized) return false;
  return (
    scanTextForForbiddenUiTerms(normalized).length === 0 &&
    scanChildSurfaceTextForForbiddenTerms(normalized).length === 0
  );
}

function assertCompanionTextSafe(text: string): string {
  const normalized = normalizeVietnameseText(text);
  if (
    scanTextForForbiddenUiTerms(normalized).length > 0 ||
    scanChildSurfaceTextForForbiddenTerms(normalized).length > 0
  ) {
    throw new Error('PHONOLOGICAL_HINT_GUARDRAIL_VIOLATION');
  }
  return normalized;
}

export function buildVietnamesePhonologicalCompanionHint(
  input: BuildPhonologicalHintInput,
): VietnamesePhonologicalCompanionHint {
  if (input.audience !== undefined && input.audience !== 'ADULT_COMPANION_ONLY') {
    throw new Error('PHONOLOGICAL_HINTS_ADULT_COMPANION_ONLY');
  }

  const targetText = normalizeVietnameseText(input.targetText);
  if (!targetText) {
    throw new Error('PHONOLOGICAL_HINT_EMPTY_TARGET');
  }

  const cleanTargetForAnalysis = stripPunctuationForAnalysis(targetText);
  const targetAnalysis = analyzeVietnameseText(cleanTargetForAnalysis);

  const normalizedAccepted: string[] = [targetText];
  if (Array.isArray(input.acceptedAnswers)) {
    for (const rawAns of input.acceptedAnswers) {
      if (typeof rawAns !== 'string') continue;
      const ans = normalizeVietnameseText(rawAns);
      if (ans && !normalizedAccepted.includes(ans)) {
        normalizedAccepted.push(ans);
      }
    }
  }

  const observedRaw =
    typeof input.observedTranscript === 'string' && normalizeVietnameseText(input.observedTranscript)
      ? normalizeVietnameseText(input.observedTranscript)
      : null;
  const observedComparable = observedRaw
    ? stripPunctuationForAnalysis(observedRaw).toLocaleLowerCase('vi-VN')
    : '';
  const observedCanonical = observedComparable
    ? canonicalizeVietnameseTextOrthography(observedComparable)
    : '';
  const isAcceptedVariantMatch = Boolean(
    observedComparable &&
      normalizedAccepted.some(ans => {
        const cleanAns = stripPunctuationForAnalysis(ans).toLocaleLowerCase('vi-VN');
        return (
          cleanAns === observedComparable ||
          (observedCanonical.length > 0 &&
            canonicalizeVietnameseTextOrthography(cleanAns) === observedCanonical)
        );
      }),
  );
  const observedAnalysis =
    observedRaw && !isAcceptedVariantMatch
      ? analyzeVietnameseText(stripPunctuationForAnalysis(observedRaw))
      : null;

  const syllables: PhonologicalSyllableBreakdown[] = targetAnalysis.syllables.map((syl, index) => ({
    index,
    syllable: syl.normalized,
    valid: syl.valid,
    initial: syl.initial,
    rhyme: syl.rhyme,
    tone: syl.tone,
  }));

  const consonantFocuses: ConsonantFocusHint[] = [];
  const toneFocuses: ToneFocusHint[] = [];

  for (const syl of syllables) {
    const observedSyl = observedAnalysis?.syllables[syl.index];

    for (const rule of CONSONANT_FOCUS_RULES) {
      if (rule.initials.has(syl.initial)) {
        consonantFocuses.push({
          pair: rule.pair,
          index: syl.index,
          syllable: syl.syllable,
          initial: syl.initial,
          ...(observedSyl && observedSyl.initial !== syl.initial
            ? { observedInitial: observedSyl.initial }
            : {}),
          tip: assertCompanionTextSafe(rule.tipsByInitial[syl.initial]),
        });
      }
    }

    if (syl.tone === 'hỏi' || syl.tone === 'ngã') {
      toneFocuses.push({
        pair: 'thanh hỏi / thanh ngã',
        index: syl.index,
        syllable: syl.syllable,
        tone: syl.tone,
        ...(observedSyl && observedSyl.tone !== syl.tone
          ? { observedTone: observedSyl.tone }
          : {}),
        tip: assertCompanionTextSafe(TONE_FOCUS_TIPS[syl.tone]),
      });
    }
  }

  const candidateLexemes = new Set<string>();
  const candidatePhrases: string[] = [];
  for (const phrase of normalizedAccepted) {
    const cleaned = stripPunctuationForAnalysis(phrase).toLocaleLowerCase('vi-VN');
    if (cleaned) {
      candidatePhrases.push(` ${cleaned} `);
    }
    const strippedDirectionAndHomographs = ` ${cleaned} `
      .replace(
        /(?<= )(?:bên trái|tay trái|chân trái|rẽ trái|quay trái|phía trái|trái phải|trái lại|trái ngược|trái tim|trái đất|trái phép|trái ý|đậu phộng|đỗ xe|bãi đỗ|đỗ đạt|bát ngát|bát quái)(?= )/gu,
        '',
      )
      .replace(/\s+/g, ' ')
      .trim();
    for (const token of strippedDirectionAndHomographs.split(/\s+/)) {
      if (token) candidateLexemes.add(token);
    }
  }

  const regionalDialectNotes: RegionalDialectHint[] = [];
  for (const entry of REGIONAL_DIALECT_ENTRIES) {
    const matchedTerm = entry.terms.find(term =>
      term.includes(' ')
        ? candidatePhrases.some(padded => padded.includes(` ${term} `))
        : candidateLexemes.has(term),
    );
    if (matchedTerm) {
      regionalDialectNotes.push({
        pair: entry.pair,
        matchedTerm,
        variants: [...(entry.displayVariants ?? entry.terms)],
        tip: assertCompanionTextSafe(entry.tip),
      });
    }
  }

  const coachingTips: string[] = [];
  const addTip = (tip: string) => {
    const safeTip = assertCompanionTextSafe(tip);
    if (!coachingTips.includes(safeTip)) {
      coachingTips.push(safeTip);
    }
  };

  addTip('Nghe mẫu tốc độ 0.8x một đến hai lần cùng bé trước khi bắt đầu nói theo.');
  for (const cf of consonantFocuses) {
    addTip(cf.tip);
  }
  for (const tf of toneFocuses) {
    addTip(tf.tip);
  }
  for (const reg of regionalDialectNotes) {
    addTip(reg.tip);
  }

  if (observedRaw && observedAnalysis && observedAnalysis.syllables.length > 0) {
    const differences: string[] = [];
    for (const syl of syllables) {
      const obs = observedAnalysis.syllables[syl.index];
      if (!obs) continue;
      if (obs.initial !== syl.initial || obs.tone !== syl.tone || obs.rhyme !== syl.rhyme) {
        const targetSafe = isTokenSafeForCompanionTip(syl.syllable);
        const obsSafe = isTokenSafeForCompanionTip(obs.normalized);
        if (targetSafe && obsSafe) {
          differences.push(`tiếng '${syl.syllable}' (ghi nhận '${obs.normalized}')`);
        } else if (targetSafe) {
          differences.push(`tiếng '${syl.syllable}' (khác âm nghe được)`);
        } else {
          differences.push(`vị trí tiếng thứ ${syl.index + 1}`);
        }
      }
    }
    if (differences.length > 0) {
      addTip(
        `Quan sát thêm ở ${differences.join(', ')}: người lớn có thể tách chậm từng tiếng và làm mẫu lại một lượt nhẹ nhàng cho bé nghe.`,
      );
    }
  }

  if (coachingTips.length === 1) {
    addTip('Nói chậm rãi theo từng tiếng rõ nhịp để bé dễ lắng nghe và bắt nhịp cùng người lớn.');
  }

  return {
    audience: 'ADULT_COMPANION_ONLY',
    calibrated: false,
    nonDiagnostic: true,
    disclaimer: PHONOLOGICAL_HINT_DISCLAIMER,
    targetText,
    acceptedAnswers: normalizedAccepted,
    observedTranscript: observedRaw,
    syllables,
    consonantFocuses,
    toneFocuses,
    regionalDialectNotes,
    coachingTips,
  };
}

/**
 * Prioritizes actionable phonological and observed-transcript tips ahead of the
 * generic 0.8x baseline tip and avoids repeating the primary regional dialect note.
 */
export function selectCompanionDisplayTips(
  hint: Pick<VietnamesePhonologicalCompanionHint, 'coachingTips' | 'regionalDialectNotes'>,
  maxTips = 4,
): string[] {
  const limit = Math.max(1, Math.trunc(maxTips));
  const primaryDialectTip = hint.regionalDialectNotes[0]?.tip;
  const observationTips: string[] = [];
  const focusedTips: string[] = [];
  const baselineTips: string[] = [];

  for (const tip of hint.coachingTips) {
    if (primaryDialectTip && tip === primaryDialectTip && hint.coachingTips.length > 1) {
      continue;
    }
    if (tip.startsWith('Quan sát thêm ở ')) {
      observationTips.push(tip);
    } else if (tip.startsWith('Nghe mẫu tốc độ 0.8x')) {
      baselineTips.push(tip);
    } else {
      focusedTips.push(tip);
    }
  }

  return [...observationTips, ...focusedTips, ...baselineTips].slice(0, limit);
}
