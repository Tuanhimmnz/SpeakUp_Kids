export type VietnameseTone = 'ngang' | 'huyền' | 'sắc' | 'hỏi' | 'ngã' | 'nặng';

export type ContentUnitType = 'WORD' | 'PHRASE' | 'SENTENCE';
export type InteractionModeType = 'LISTEN_REPEAT' | 'PICTURE_NAMING' | 'CHOICE_SPEAK';
export type AgeBandType = '4-6' | '7-8';
export type ApprovalTierType = 'REVIEWED' | 'SAMPLED' | 'DRAFT' | 'VALIDATED';

export interface VietnameseSyllableAnalysis {
  valid: boolean;
  normalized: string;
  initial: string;
  rhyme: string;
  tone: VietnameseTone;
}

export interface VietnameseTextAnalysis {
  valid: boolean;
  normalized: string;
  syllableCount: number;
  tones: VietnameseTone[];
  initials: string[];
  rhymes: string[];
  syllables: VietnameseSyllableAnalysis[];
}

export interface ContentLibraryItemInput {
  slug?: string;
  title?: string;
  targetText: string;
  acceptedAnswers: string[];
  contentUnit: ContentUnitType;
  interactionMode: InteractionModeType;
  ageBands: AgeBandType[];
  topic?: string;
  tags?: string[];
  difficulty?: number;
  illustrationRef?: string | null;
  choices?: string[] | null;
  modelAudio?: string | null;
  modelAudioDurationMs?: number | null;
  source: string;
  licenseId: string;
  approvalTier?: ApprovalTierType;
  contentPackId?: string;
  version?: number;
}

export interface ContentValidationResult {
  valid: boolean;
  errors: string[];
  normalizedTarget: string;
  dedupKey: string;
  analysis: VietnameseTextAnalysis;
}

export const CONTENT_TOPICS_30 = [
  'con vật',
  'côn trùng',
  'chim',
  'cá và biển',
  'trái cây',
  'rau củ',
  'thức ăn',
  'đồ uống',
  'màu sắc',
  'hình khối',
  'số đếm',
  'gia đình',
  'cơ thể',
  'quần áo',
  'đồ dùng học tập',
  'đồ chơi',
  'nhà cửa',
  'đồ bếp',
  'phương tiện',
  'thời tiết',
  'thiên nhiên',
  'mùa và lễ Tết',
  'cảm xúc',
  'hành động',
  'nghề nghiệp',
  'trường học',
  'vị trí và phương hướng',
  'thời gian',
  'chào hỏi và lễ phép',
  'an toàn',
] as const;

export type ContentTopic = (typeof CONTENT_TOPICS_30)[number];

export const BLOCKLIST_TERMS: readonly string[] = [
  // An toàn nội dung cho trẻ
  'bạo lực',
  'đáng sợ',
  'ma quỷ',
  'máu',
  'chết',
  'đánh nhau',
  'rượu',
  'bia',
  'thuốc lá',
  'thương hiệu',
  'súng',
  'dao găm',
  'giết',
  'cờ bạc',
  'tục tĩu',
  // Từ cấm đạo đức và định vị sản phẩm (AGENTS.md)
  'sai',
  'kém',
  'yếu',
  'chẩn đoán',
  'điều trị',
  'rối loạn',
  'bệnh',
  'điểm phát âm',
  '% phát âm',
  'chính xác',
  'giỏi hơn bạn',
  'thua',
];

const TONE_MAP: Record<string, { base: string; tone: VietnameseTone }> = {
  à: { base: 'a', tone: 'huyền' },
  á: { base: 'a', tone: 'sắc' },
  ả: { base: 'a', tone: 'hỏi' },
  ã: { base: 'a', tone: 'ngã' },
  ạ: { base: 'a', tone: 'nặng' },

  ằ: { base: 'ă', tone: 'huyền' },
  ắ: { base: 'ă', tone: 'sắc' },
  ẳ: { base: 'ă', tone: 'hỏi' },
  ẵ: { base: 'ă', tone: 'ngã' },
  ặ: { base: 'ă', tone: 'nặng' },

  ầ: { base: 'â', tone: 'huyền' },
  ấ: { base: 'â', tone: 'sắc' },
  ẩ: { base: 'â', tone: 'hỏi' },
  ẫ: { base: 'â', tone: 'ngã' },
  ậ: { base: 'â', tone: 'nặng' },

  è: { base: 'e', tone: 'huyền' },
  é: { base: 'e', tone: 'sắc' },
  ẻ: { base: 'e', tone: 'hỏi' },
  ẽ: { base: 'e', tone: 'ngã' },
  ẹ: { base: 'e', tone: 'nặng' },

  ề: { base: 'ê', tone: 'huyền' },
  ế: { base: 'ê', tone: 'sắc' },
  ể: { base: 'ê', tone: 'hỏi' },
  ễ: { base: 'ê', tone: 'ngã' },
  ệ: { base: 'ê', tone: 'nặng' },

  ì: { base: 'i', tone: 'huyền' },
  í: { base: 'i', tone: 'sắc' },
  ỉ: { base: 'i', tone: 'hỏi' },
  ĩ: { base: 'i', tone: 'ngã' },
  ị: { base: 'i', tone: 'nặng' },

  ò: { base: 'o', tone: 'huyền' },
  ó: { base: 'o', tone: 'sắc' },
  ỏ: { base: 'o', tone: 'hỏi' },
  õ: { base: 'o', tone: 'ngã' },
  ọ: { base: 'o', tone: 'nặng' },

  ồ: { base: 'ô', tone: 'huyền' },
  ố: { base: 'ô', tone: 'sắc' },
  ổ: { base: 'ô', tone: 'hỏi' },
  ỗ: { base: 'ô', tone: 'ngã' },
  ộ: { base: 'ô', tone: 'nặng' },

  ờ: { base: 'ơ', tone: 'huyền' },
  ớ: { base: 'ơ', tone: 'sắc' },
  ở: { base: 'ơ', tone: 'hỏi' },
  ỡ: { base: 'ơ', tone: 'ngã' },
  ợ: { base: 'ơ', tone: 'nặng' },

  ù: { base: 'u', tone: 'huyền' },
  ú: { base: 'u', tone: 'sắc' },
  ủ: { base: 'u', tone: 'hỏi' },
  ũ: { base: 'u', tone: 'ngã' },
  ụ: { base: 'u', tone: 'nặng' },

  ừ: { base: 'ư', tone: 'huyền' },
  ứ: { base: 'ư', tone: 'sắc' },
  ử: { base: 'ư', tone: 'hỏi' },
  ữ: { base: 'ư', tone: 'ngã' },
  ự: { base: 'ư', tone: 'nặng' },

  ỳ: { base: 'y', tone: 'huyền' },
  ý: { base: 'y', tone: 'sắc' },
  ỷ: { base: 'y', tone: 'hỏi' },
  ỹ: { base: 'y', tone: 'ngã' },
  ỵ: { base: 'y', tone: 'nặng' },
};

const INITIALS_ORDERED = [
  'ngh',
  'ng',
  'gh',
  'gi',
  'qu',
  'ch',
  'tr',
  'th',
  'kh',
  'ph',
  'nh',
  'đ',
  'b',
  'c',
  'd',
  'g',
  'h',
  'k',
  'l',
  'm',
  'n',
  'p',
  'r',
  's',
  't',
  'v',
  'x',
] as const;

const BASE_VOWELS = new Set(['a', 'ă', 'â', 'e', 'ê', 'i', 'o', 'ô', 'ơ', 'u', 'ư', 'y']);

const VALID_VOWEL_CLUSTERS = new Set([
  // 1 nguyên âm
  'a', 'ă', 'â', 'e', 'ê', 'i', 'o', 'ô', 'ơ', 'u', 'ư', 'y',
  // 2 nguyên âm
  'ai', 'ao', 'au', 'ay', 'âu', 'ây', 'eo', 'êu',
  'ia', 'iê', 'iu',
  'oa', 'oă', 'oe', 'oi', 'ôi', 'ơi', 'oo',
  'ua', 'uă', 'uâ', 'uê', 'ui', 'uô', 'uơ', 'uy',
  'ưa', 'ưi', 'ưu', 'ươ',
  'ya', 'yê', 'yu',
  // 3 nguyên âm
  'iêu', 'yêu',
  'oai', 'oao', 'oay', 'oeo',
  'uây', 'uôi', 'ươi', 'ươu',
  'uya', 'uyê', 'uyu',
]);

const NON_OPEN_VOWEL_CLUSTERS = new Set([
  'ă', 'â', 'iê', 'uô', 'ươ', 'yê', 'oă', 'uă', 'uâ', 'uyê', 'oo',
]);

const CODA_CAPABLE_VOWEL_CLUSTERS = new Set([
  'a', 'ă', 'â', 'e', 'ê', 'i', 'o', 'ô', 'ơ', 'u', 'ư', 'y',
  'iê', 'yê', 'uô', 'ươ',
  'oa', 'oă', 'oe', 'oo',
  'uă', 'uâ', 'uê', 'uy',
  'uyê',
]);

const PALATAL_CODA_VOWEL_CLUSTERS = new Set([
  'a', 'ê', 'i', 'y', 'oa', 'uê', 'uy',
]);

const VALID_CODAS = new Set(['', 'c', 'ch', 'm', 'n', 'ng', 'nh', 'p', 't']);

const RHYME_PATTERN = /^([aăâeêioôơuưy]{1,3})(ch|ng|nh|c|m|n|p|t|)$/;

export function stripUnicodeFormatChars(value: string): string {
  return value.replace(/[\p{Cf}\p{Variation_Selector}\u00AD]+/gu, '');
}

export function normalizeVietnameseText(value: string): string {
  return stripUnicodeFormatChars(value)
    .normalize('NFC')
    .replace(/[\s\u0085]+/gu, ' ')
    .trim();
}

export function stripVietnameseDiacritics(text: string): string {
  return stripUnicodeFormatChars(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFC');
}

export function analyzeVietnameseSyllable(rawSyllable: string): VietnameseSyllableAnalysis {
  if (typeof rawSyllable !== 'string') {
    return { valid: false, normalized: '', initial: '', rhyme: '', tone: 'ngang' };
  }
  const normalized = rawSyllable.normalize('NFC').toLowerCase().trim();
  if (!normalized || /\s/.test(normalized)) {
    return { valid: false, normalized, initial: '', rhyme: '', tone: 'ngang' };
  }

  let tone: VietnameseTone = 'ngang';
  let toneMarkCount = 0;
  let toneless = '';

  for (const ch of normalized) {
    const mapped = TONE_MAP[ch];
    if (mapped) {
      tone = mapped.tone;
      toneMarkCount += 1;
      toneless += mapped.base;
    } else {
      toneless += ch;
    }
  }

  if (toneMarkCount > 1) {
    return { valid: false, normalized, initial: '', rhyme: '', tone };
  }

  let initial = '';
  let rhyme = toneless;

  for (const candidate of INITIALS_ORDERED) {
    if (toneless.startsWith(candidate)) {
      if (candidate === 'gi') {
        const rest = toneless.slice(2);
        if (rest.length > 0 && BASE_VOWELS.has(rest[0])) {
          initial = 'gi';
          rhyme =
            rest.startsWith('ê') &&
            rest.length > 1 &&
            !rest.endsWith('ch') &&
            !rest.endsWith('nh')
              ? `i${rest}`
              : rest;
        } else {
          // Trường hợp "gì", "gỉ", "gìn", "gịp"... âm 'i' vừa thuộc âm đầu 'gi' vừa là nguyên âm chính của vần
          initial = 'gi';
          rhyme = toneless.slice(1);
        }
      } else {
        initial = candidate;
        rhyme = toneless.slice(candidate.length);
      }
      break;
    }
  }

  const match = RHYME_PATTERN.exec(rhyme);
  if (!match) {
    return { valid: false, normalized, initial, rhyme, tone };
  }

  const [, vowelCluster, coda] = match;
  if (!VALID_VOWEL_CLUSTERS.has(vowelCluster) || !VALID_CODAS.has(coda)) {
    return { valid: false, normalized, initial, rhyme, tone };
  }

  if (coda === '' && NON_OPEN_VOWEL_CLUSTERS.has(vowelCluster)) {
    return { valid: false, normalized, initial, rhyme, tone };
  }

  if (coda !== '' && !CODA_CAPABLE_VOWEL_CLUSTERS.has(vowelCluster)) {
    return { valid: false, normalized, initial, rhyme, tone };
  }

  if ((coda === 'ch' || coda === 'nh') && !PALATAL_CODA_VOWEL_CLUSTERS.has(vowelCluster)) {
    return { valid: false, normalized, initial, rhyme, tone };
  }

  // Ràng buộc thanh điệu với âm cuối tắc (c, ch, p, t chỉ đi với thanh sắc hoặc nặng)
  if ((coda === 'c' || coda === 'ch' || coda === 'p' || coda === 't') && tone !== 'sắc' && tone !== 'nặng') {
    return { valid: false, normalized, initial, rhyme, tone };
  }

  // Ràng buộc chính tả âm đầu c/k, g/gh, ng/ngh trước nguyên âm hàng trước (i, e, ê, y)
  const startsWithFrontVowel = /^[ieê]/.test(rhyme);
  const startsWithFrontOrY = /^[ieêy]/.test(rhyme);
  if (
    (initial === 'c' && startsWithFrontOrY) ||
    (initial === 'k' && !startsWithFrontOrY) ||
    ((initial === 'gh' || initial === 'ngh') && !startsWithFrontVowel) ||
    (initial === 'ng' && startsWithFrontVowel) ||
    (initial === 'g' && /^[eê]/.test(rhyme))
  ) {
    return { valid: false, normalized, initial, rhyme, tone };
  }

  return {
    valid: true,
    normalized,
    initial,
    rhyme,
    tone,
  };
}

export function analyzeVietnameseText(text: string): VietnameseTextAnalysis {
  if (typeof text !== 'string') {
    return { valid: false, normalized: '', syllableCount: 0, tones: [], initials: [], rhymes: [], syllables: [] };
  }
  const normalized = text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return { valid: false, normalized: '', syllableCount: 0, tones: [], initials: [], rhymes: [], syllables: [] };
  }
  const rawTokens = normalized.split(' ');
  const syllables = rawTokens.map(token => analyzeVietnameseSyllable(token));
  const valid = syllables.length > 0 && syllables.every(s => s.valid);
  return {
    valid,
    normalized,
    syllableCount: syllables.length,
    tones: syllables.map(s => s.tone),
    initials: syllables.map(s => s.initial),
    rhymes: syllables.map(s => s.rhyme),
    syllables,
  };
}

function hasInvalidFormat(value: string): boolean {
  if (typeof value !== 'string' || value.length === 0) return true;
  if (value !== value.normalize('NFC')) return true;
  if (/[\u0000-\u001F\u007F-\u009F]/.test(value)) return true;
  if (value !== value.trim() || /\s{2,}/.test(value) || /[\t\r\n]/.test(value)) return true;
  return false;
}

function containsBlockedTerm(text: string): boolean {
  const norm = text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  const padded = ` ${norm} `;
  for (const term of BLOCKLIST_TERMS) {
    const normTerm = term.normalize('NFC').toLowerCase().trim();
    if (normTerm.includes('%')) {
      if (norm.includes(normTerm)) return true;
    } else if (padded.includes(` ${normTerm} `)) {
      return true;
    }
  }
  return false;
}

export function validateContentItem(
  item: ContentLibraryItemInput,
  existingKeys?: Set<string>,
): ContentValidationResult {
  const errors: string[] = [];

  // Quy tắc 1: NFC, không ký tự điều khiển, không khoảng trắng thừa
  const stringsToCheckFormat = [
    item.targetText,
    ...(Array.isArray(item.acceptedAnswers) ? item.acceptedAnswers : []),
    ...(item.title ? [item.title] : []),
  ];
  if (
    !Array.isArray(item.acceptedAnswers) ||
    item.acceptedAnswers.length === 0 ||
    stringsToCheckFormat.some(s => hasInvalidFormat(s))
  ) {
    errors.push('RULE_1_NFC_WHITESPACE_CONTROL');
  }

  // Quy tắc 2: Mọi âm tiết trong targetText và acceptedAnswers là âm tiết tiếng Việt hợp lệ
  const analysis = analyzeVietnameseText(typeof item.targetText === 'string' ? item.targetText : '');
  const answersValid =
    Array.isArray(item.acceptedAnswers) &&
    item.acceptedAnswers.length > 0 &&
    item.acceptedAnswers.every(ans => analyzeVietnameseText(ans).valid);
  if (!analysis.valid || !answersValid) {
    errors.push('RULE_2_INVALID_VIETNAMESE_SYLLABLE');
  }

  // Quy tắc 3: Không chấp nhận đáp án không dấu cho từ mục tiêu có dấu
  const targetNorm = analysis.normalized;
  const targetStripped = stripVietnameseDiacritics(targetNorm);
  const targetHasDiacritics = targetStripped !== targetNorm;
  const targetTokenSet = new Set(targetNorm ? targetNorm.split(' ') : []);
  const strippedAccentedSyllables = new Set<string>();
  if (targetNorm) {
    for (const token of targetNorm.split(' ')) {
      const strippedToken = stripVietnameseDiacritics(token);
      if (strippedToken !== token) {
        strippedAccentedSyllables.add(strippedToken);
      }
    }
  }

  if (Array.isArray(item.acceptedAnswers) && item.acceptedAnswers.length > 0) {
    const normalizedAnswers = item.acceptedAnswers.map(a =>
      typeof a === 'string' ? a.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim() : '',
    );
    const targetCanonical = canonicalizeVietnameseTextOrthography(targetNorm);
    const hasCanonicalTargetAnswer = normalizedAnswers.some(
      a =>
        a === targetNorm ||
        (Boolean(targetCanonical) && canonicalizeVietnameseTextOrthography(a) === targetCanonical),
    );
    if (!hasCanonicalTargetAnswer) {
      errors.push('RULE_3_TARGET_MISSING_IN_ACCEPTED_ANSWERS');
    }
    for (const ansNorm of normalizedAnswers) {
      if (!ansNorm) continue;
      const ansTokens = ansNorm.split(' ');
      const isExactSubsetOfTargetTokens = ansTokens.every(tok => targetTokenSet.has(tok));
      if (targetHasDiacritics && stripVietnameseDiacritics(ansNorm) === ansNorm && !isExactSubsetOfTargetTokens) {
        errors.push('RULE_3_DIACRITIC_STRIPPED_ANSWER');
        break;
      }
      if (ansTokens.some(tok => strippedAccentedSyllables.has(tok))) {
        errors.push('RULE_3_DIACRITIC_STRIPPED_ANSWER');
        break;
      }
    }
  } else {
    errors.push('RULE_3_DIACRITIC_STRIPPED_ANSWER');
  }

  // Quy tắc 4: Độ dài âm tiết hợp lệ theo ageBands
  // 4-6: WORD 1–2, PHRASE 2–3, SENTENCE <= 5
  // 7-8: WORD 1–3, PHRASE 2–5, SENTENCE <= 10
  if (!Array.isArray(item.ageBands) || item.ageBands.length === 0) {
    errors.push('RULE_4_AGE_BAND_LENGTH');
  } else {
    const count = analysis.syllableCount;
    for (const band of item.ageBands) {
      if (band === '4-6') {
        if (item.contentUnit === 'WORD' && (count < 1 || count > 2)) errors.push('RULE_4_AGE_BAND_LENGTH');
        else if (item.contentUnit === 'PHRASE' && (count < 2 || count > 3)) errors.push('RULE_4_AGE_BAND_LENGTH');
        else if (item.contentUnit === 'SENTENCE' && (count < 2 || count > 5)) errors.push('RULE_4_AGE_BAND_LENGTH');
      } else if (band === '7-8') {
        if (item.contentUnit === 'WORD' && (count < 1 || count > 3)) errors.push('RULE_4_AGE_BAND_LENGTH');
        else if (item.contentUnit === 'PHRASE' && (count < 2 || count > 5)) errors.push('RULE_4_AGE_BAND_LENGTH');
        else if (item.contentUnit === 'SENTENCE' && (count < 2 || count > 10)) errors.push('RULE_4_AGE_BAND_LENGTH');
      } else {
        errors.push('RULE_4_AGE_BAND_LENGTH');
      }
    }
  }

  // Quy tắc 5: Danh sách chặn (BLOCKLIST_TERMS)
  const textsToScan = [
    item.targetText ?? '',
    item.title ?? '',
    ...(Array.isArray(item.acceptedAnswers) ? item.acceptedAnswers : []),
    ...(Array.isArray(item.choices) ? item.choices : []),
    ...(Array.isArray(item.tags) ? item.tags : []),
  ];
  if (textsToScan.some(t => typeof t === 'string' && containsBlockedTerm(t))) {
    errors.push('RULE_5_BLOCKLIST_TERM');
  }

  // Quy tắc 6: Không trùng lặp khóa (contentUnit + ':' + interactionMode + ':' + normalizedTarget)
  const dedupKey = `${item.contentUnit}:${item.interactionMode}:${targetNorm}`;
  if (existingKeys) {
    if (existingKeys.has(dedupKey)) {
      errors.push('RULE_6_DUPLICATE_ITEM');
    } else {
      existingKeys.add(dedupKey);
    }
  }

  // Quy tắc 7: PICTURE_NAMING bắt buộc có illustrationRef; CHOICE_SPEAK bắt buộc có choices (2–3 lựa chọn khác nhau)
  if (item.interactionMode === 'PICTURE_NAMING') {
    if (typeof item.illustrationRef !== 'string' || item.illustrationRef.trim().length === 0) {
      errors.push('RULE_7_MISSING_ILLUSTRATION_REF');
    }
  } else if (item.interactionMode === 'CHOICE_SPEAK') {
    if (!Array.isArray(item.choices) || item.choices.length < 2 || item.choices.length > 3) {
      errors.push('RULE_7_INVALID_CHOICES');
    } else {
      const normChoices = item.choices.map(c =>
        typeof c === 'string' ? c.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim() : '',
      );
      if (normChoices.some(c => !c || !analyzeVietnameseText(c).valid) || new Set(normChoices).size !== normChoices.length) {
        errors.push('RULE_7_INVALID_CHOICES');
      }
    }
  }

  // Quy tắc 8: Nếu có modelAudioDurationMs, bắt buộc 400 <= modelAudioDurationMs <= 15000
  if (item.modelAudioDurationMs !== undefined && item.modelAudioDurationMs !== null) {
    if (
      typeof item.modelAudioDurationMs !== 'number' ||
      !Number.isFinite(item.modelAudioDurationMs) ||
      item.modelAudioDurationMs < 400 ||
      item.modelAudioDurationMs > 15000
    ) {
      errors.push('RULE_8_AUDIO_DURATION_RANGE');
    }
  }

  // Quy tắc 9: Bắt buộc có licenseId và source hợp lệ
  if (
    typeof item.licenseId !== 'string' ||
    item.licenseId.trim().length < 2 ||
    typeof item.source !== 'string' ||
    item.source.trim().length < 2
  ) {
    errors.push('RULE_9_MISSING_LICENSE_OR_SOURCE');
  }

  return {
    valid: errors.length === 0,
    errors,
    normalizedTarget: targetNorm,
    dedupKey,
    analysis,
  };
}

// ============================================================================
// V30 Scientific 5-Stage Vietnamese Articulation & Phonological Hierarchy
// (Clinical SLP Hierarchy × LingWav2Vec2 Initial/Rhyme/Tone × Age-Band Tolerance)
// ============================================================================

export const CURRICULUM_STAGES = [
  'STAGE_1_ARTICULATION',
  'STAGE_2_SYLLABLE_TONE',
  'STAGE_3_WORD_POSITION',
  'STAGE_4_PHRASE_CARRIER',
  'STAGE_5_DIALOGUE_STORY',
] as const;

export type CurriculumStageType = (typeof CURRICULUM_STAGES)[number];

export interface CurriculumStageMeta {
  readonly id: CurriculumStageType;
  readonly levelNumber: 1 | 2 | 3 | 4 | 5;
  readonly shortLabel: string;
  readonly title: string;
  readonly subtitle: string;
  readonly scientificBasis: string;
  readonly targetSyllableRange: string;
  readonly islandAsset4d: string;
  readonly recommendedGame: 'G1' | 'G2' | 'G3';
}

export const CURRICULUM_STAGE_META: Readonly<Record<CurriculumStageType, CurriculumStageMeta>> = {
  STAGE_1_ARTICULATION: {
    id: 'STAGE_1_ARTICULATION',
    levelNumber: 1,
    shortLabel: 'Bậc 1 · Khẩu hình & Âm vị',
    title: 'Khởi động Khẩu hình, Lưỡi & Luồng hơi',
    subtitle: 'Nhận biết vị trí đặt đầu lưỡi, độ mở môi và hướng luồng hơi cho từng âm gốc tiếng Việt.',
    scientificBasis: 'Làm quen cách đặt đầu lưỡi, mở môi và điều tiết luồng hơi nhẹ nhàng trước khi vào từ.',
    targetSyllableRange: '1 âm tiết mở / âm khởi động',
    islandAsset4d: '/assets/4d/island-stage1-mouth-4d.png',
    recommendedGame: 'G1',
  },
  STAGE_2_SYLLABLE_TONE: {
    id: 'STAGE_2_SYLLABLE_TONE',
    levelNumber: 2,
    shortLabel: 'Bậc 2 · Đánh vần & 6 Thanh',
    title: 'Ghép Âm tiết & Cặp đối lập Tối thiểu',
    subtitle: 'Tách rõ Âm đầu + Vần + 6 Thanh điệu và phân biệt các cặp dễ nhầm (L/N, TR/CH, S/X, Hỏi/Ngã).',
    scientificBasis: 'Luyện ghép vần kèm 6 thanh điệu và phân biệt các cặp âm gần nhau qua đôi từ quen thuộc.',
    targetSyllableRange: '1–2 âm tiết đối lập tối thiểu',
    islandAsset4d: '/assets/4d/island-stage2-tones-4d.png',
    recommendedGame: 'G2',
  },
  STAGE_3_WORD_POSITION: {
    id: 'STAGE_3_WORD_POSITION',
    levelNumber: 3,
    shortLabel: 'Bậc 3 · Từ đơn & Từ ghép',
    title: 'Từ vựng Đa vị trí, Từ ghép & Từ láy',
    subtitle: 'Ổn định phát âm trong từ đơn, từ ghép hai tiếng và từ láy giàu nhạc điệu theo chủ đề gần gũi.',
    scientificBasis: 'Giữ âm rõ ràng ở nhiều vị trí trong từ đơn, từ ghép và từ láy giàu nhạc điệu.',
    targetSyllableRange: '1–2 âm tiết từ vựng',
    islandAsset4d: '/assets/4d/island-stage3-words-4d.png',
    recommendedGame: 'G1',
  },
  STAGE_4_PHRASE_CARRIER: {
    id: 'STAGE_4_PHRASE_CARRIER',
    levelNumber: 4,
    shortLabel: 'Bậc 4 · Cụm từ & Câu khung',
    title: 'Cụm từ Mở rộng & Câu khung Giao tiếp',
    subtitle: 'Nối hơi mượt mà trong cụm từ và câu giao tiếp 3–8 tiếng theo nhịp điệu tự nhiên.',
    scientificBasis: 'Nối hơi tự nhiên từ từng từ rời sang cụm từ và câu nói ngắn hằng ngày.',
    targetSyllableRange: '3–8 âm tiết cụm từ & câu',
    islandAsset4d: '/assets/4d/island-stage4-phrases-4d.png',
    recommendedGame: 'G3',
  },
  STAGE_5_DIALOGUE_STORY: {
    id: 'STAGE_5_DIALOGUE_STORY',
    levelNumber: 5,
    shortLabel: 'Bậc 5 · Hội thoại & Truyện kể',
    title: 'Hội thoại Tình huống & Kể chuyện Tương tác',
    subtitle: 'Nghe câu hỏi tình huống của Chim Chích và phản xạ trả lời trọn câu trong ngữ cảnh sinh hoạt.',
    scientificBasis: 'Trò chuyện và kể lại câu chuyện gần gũi để bé chủ động dùng lời nói trong sinh hoạt.',
    targetSyllableRange: '4–10 âm tiết hội thoại ngữ cảnh',
    islandAsset4d: '/assets/4d/island-stage5-story-4d.png',
    recommendedGame: 'G3',
  },
};

export interface ArticulatoryCueInfo {
  readonly pairKey: string;
  readonly title: string;
  readonly tonguePlacement: string;
  readonly lipShape: string;
  readonly airflowGuide: string;
  readonly mouthAsset4d: string;
  readonly parentCoachTip: string;
}

export const DEFAULT_ARTICULATORY_CUES_BY_PAIR: Readonly<Record<string, ArticulatoryCueInfo>> = {
  'l/n': {
    pairKey: 'l/n',
    title: 'Phân biệt Âm bên L và Âm mũi N',
    tonguePlacement:
      'Cả hai âm đều đặt đầu lưỡi chạm lợi trên: âm N giữ yên đầu lưỡi để hơi ngân qua mũi; âm L bật nhẹ đầu lưỡi xuống để hơi thoát ra miệng.',
    lipShape: 'Môi mở tự nhiên, thoải mái, không gồng cứng hàm.',
    airflowGuide:
      'Âm N luồng hơi đi qua khoang mũi; âm L luồng hơi thoát êm qua hai bên lưỡi ra miệng.',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    parentCoachTip:
      'Đặt nhẹ ngón tay lên cánh mũi bé: khi nói N cánh mũi rung nhẹ, còn khi nói L cánh mũi không rung (bịt nhẹ mũi nói "la" vẫn vang rõ).',
  },
  'tr/ch': {
    pairKey: 'tr/ch',
    title: 'Phân biệt Âm quặt lưỡi TR và Âm mặt lưỡi CH',
    tonguePlacement: 'Âm TR: đầu lưỡi uốn cong lên vòm miệng trên. Âm CH: đầu lưỡi hạ nhẹ sau răng cửa dưới.',
    lipShape: 'Âm TR môi hơi tròn chu nhẹ ra trước; âm CH môi mở dẹt như đang mỉm cười.',
    airflowGuide: 'Bật hơi gọn và dứt khoát ngay từ vòm miệng ra ngoài.',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    parentCoachTip: 'Làm mẫu chậm tư thế môi tròn cho TR ("trăng tròn") đối chiếu với môi mỉm cười cho CH ("chim chích").',
  },
  's/x': {
    pairKey: 's/x',
    title: 'Phân biệt Âm xát cong lưỡi S và Âm xát thẳng lưỡi X',
    tonguePlacement: 'Âm S: đầu lưỡi cong lên gần vòm trên tạo khe hẹp. Âm X: đầu lưỡi đặt nhẹ gần mặt sau răng cửa dưới.',
    lipShape: 'Âm S môi hơi tròn; âm X khóe miệng kéo sang hai bên nhẹ nhàng.',
    airflowGuide: 'Thổi luồng hơi êm liên tục qua khe răng như tiếng gió rì rào.',
    mouthAsset4d: '/assets/4d/mouth-dental-ch-x-4d.png',
    parentCoachTip: 'Cho bé đặt lòng bàn tay trước miệng để cảm nhận làn gió ấm nhẹ khi kéo dài âm S và âm X.',
  },
  'r/d/gi': {
    pairKey: 'r/d/gi',
    title: 'Khẩu hình Âm rung R và Âm xát D / GI',
    tonguePlacement: 'Âm R: đầu lưỡi nâng cao hướng lên vòm trên và rung nhẹ. Âm D/GI: mặt lưỡi nâng gần vòm cứng.',
    lipShape: 'Môi mở vừa phải, giữ cằm thả lỏng tự nhiên.',
    airflowGuide: 'Duy trì hơi thở đều từ bụng để đầu lưỡi mềm mại, không gồng cứng cổ họng.',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    parentCoachTip: 'Khuyến khích bé đọc chậm từng tiếng ở tốc độ 0.8x trước khi nối thành cụm từ dài.',
  },
  'ng/ngh': {
    pairKey: 'ng/ngh',
    title: 'Âm gốc lưỡi NG / NGH',
    tonguePlacement: 'Cuối lưỡi nâng nhẹ chạm phần vòm mềm phía trong, đầu lưỡi nằm thấp tự nhiên.',
    lipShape: 'Miệng mở tròn vừa theo nguyên âm đi kèm (a, o, u hoặc i, e, ê).',
    airflowGuide: 'Ngân vang nhẹ qua khoang mũi rồi mở ra nguyên âm sáng rõ.',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    parentCoachTip: 'Ghép chậm từ tiếng ngân "ng..." sang nguyên âm để bé cảm nhận độ mở tự nhiên của khoang miệng.',
  },
  'c/k/q': {
    pairKey: 'c/k/q',
    title: 'Âm bật gốc lưỡi C / K / QU',
    tonguePlacement: 'Gốc lưỡi chạm nhanh vào vòm mềm rồi hạ xuống gọn gàng.',
    lipShape: 'Với âm QU, hai môi chúm tròn rồi mở rộng sang nguyên âm tiếp theo.',
    airflowGuide: 'Bật hơi ngắn, rõ nét, không kéo lê âm đầu.',
    mouthAsset4d: '/assets/4d/mouth-dental-ch-x-4d.png',
    parentCoachTip: 'Với các từ có QU ("quả quýt", "quê hương"), nhắc bé chúm môi tròn trước khi bật tiếng.',
  },
  'hỏi/ngã': {
    pairKey: 'hỏi/ngã',
    title: 'Đường lượn Cao độ Thanh Hỏi & Thanh Ngã',
    tonguePlacement: 'Giữ nguyên vị trí lưỡi của vần, điều chỉnh độ cao giọng mềm mại.',
    lipShape: 'Mở miệng rõ và giữ hơi đủ dài đến hết vần.',
    airflowGuide: 'Thanh Hỏi: giọng hạ trầm nhẹ rồi lượn lên êm. Thanh Ngã: giọng nâng cao có nhịp ngắt nhẹ ở giữa vần.',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    parentCoachTip: 'Dùng tay vẽ đường cong võng xuống cho dấu Hỏi và đường vút cao cho dấu Ngã để bé nhìn theo nhịp tay.',
  },
  other: {
    pairKey: 'other',
    title: 'Mở khẩu hình sáng rõ & Giữ nhịp hơi đều',
    tonguePlacement: 'Đặt lưỡi linh hoạt theo âm đầu, giữ vần cuối trọn vẹn.',
    lipShape: 'Mở miệng tự nhiên, rõ ràng từng tiếng theo nhịp điệu tiếng Việt.',
    airflowGuide: 'Lấy hơi nhẹ nhàng qua mũi trước khi đọc cụm từ hoặc câu dài.',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    parentCoachTip: 'Nghe mẫu ở tốc độ 0.8x cùng bé rồi đọc nối chữ chậm rãi, vui vẻ.',
  },
};

export function inferCurriculumStage(item: {
  contentUnit?: string | null;
  targetText: string;
  minimalPairText?: string | null;
  dialoguePrompt?: string | null;
  curriculumStage?: string | null;
}): CurriculumStageType {
  if (
    item.curriculumStage &&
    (CURRICULUM_STAGES as readonly string[]).includes(item.curriculumStage)
  ) {
    return item.curriculumStage as CurriculumStageType;
  }
  if (item.dialoguePrompt && item.dialoguePrompt.trim().length > 0) {
    return 'STAGE_5_DIALOGUE_STORY';
  }
  if (item.minimalPairText && item.minimalPairText.trim().length > 0) {
    return 'STAGE_2_SYLLABLE_TONE';
  }
  const analysis = analyzeVietnameseText(item.targetText);
  if (item.contentUnit === 'SENTENCE' || analysis.syllableCount >= 4) {
    return 'STAGE_4_PHRASE_CARRIER';
  }
  if (item.contentUnit === 'PHRASE' || analysis.syllableCount === 3) {
    return 'STAGE_4_PHRASE_CARRIER';
  }
  return 'STAGE_3_WORD_POSITION';
}

export type SyllableAlignmentStatus =
  | 'EXACT'
  | 'TONE_SHIFT'
  | 'INITIAL_SHIFT'
  | 'RHYME_NEAR'
  | 'MISSED';

export interface SyllableAlignmentItem {
  readonly index: number;
  readonly targetSyllable: string;
  readonly observedSyllable: string | null;
  readonly status: SyllableAlignmentStatus;
  readonly targetInitial: string;
  readonly targetRhyme: string;
  readonly targetTone: VietnameseTone;
  readonly observedInitial: string | null;
  readonly observedRhyme: string | null;
  readonly observedTone: VietnameseTone | null;
}

export type FocusVerdictType = 'TARGET_HEARD' | 'FOIL_HEARD' | 'UNSURE' | 'NO_SPEECH';
export type LnErrorDirectionType = 'L_TO_N' | 'N_TO_L';
export type FocusEvidenceType = 'ASR_CONTRAST' | 'ASR_WEAK' | 'PARENT';

export interface UtteranceAlignmentResult {
  readonly overallOutcome: 'BULLSEYE' | 'CLOSE_HIT' | 'EFFORT_RETRY';
  readonly matchedSyllableCount: number;
  readonly closeSyllableCount: number;
  readonly totalSyllableCount: number;
  readonly ageBand: AgeBandType;
  readonly detectedConfusionPair: string | null;
  readonly focusSyllableIndices: readonly number[];
  readonly focusVerdict: FocusVerdictType;
  readonly errorDirection: LnErrorDirectionType | null;
  readonly articulatoryTip: string;
  readonly mouthAsset4d: string;
  readonly syllables: SyllableAlignmentItem[];
}

export const MEANINGFUL_VIETNAMESE_LN_SYLLABLES: ReadonlySet<string> = new Set([
  // 16+ true minimal-pair words (both sides meaningful in everyday Vietnamese)
  'na', 'la',
  'no', 'lo',
  'nên', 'lên',
  'nửa', 'lửa',
  'nàng', 'làng',
  'nông', 'lông',
  'nạc', 'lạc',
  'năm', 'lăm',
  'nặng', 'lặng',
  'nồi', 'lồi',
  'nấp', 'lấp',
  'nắm', 'lắm',
  'nối', 'lối',
  'nóng', 'lóng',
  'nát', 'lát',
  'nương', 'lương',
  'nai', 'lai',
  'non', 'lon',
  'nơ', 'lơ',
  'nam', 'lam',
  'nan', 'lan',
  'nanh', 'lanh',
  'nảy', 'lảy',
  'nằm', 'lằm',
  'nặn', 'lặn',
  'nâu', 'lâu',
  'nấy', 'lấy',
  'nẻ', 'lẻ',
  'nêm',
  'nền', 'lền',
  'nếp',
  'niềm', 'liềm',
  'níu', 'líu',
  'nọ', 'lọ',
  'nói', 'lói',
  'nòng', 'lòng',
  'nổi',
  'nốt', 'lốt',
  'nở', 'lở',
  'nợ', 'lợ',
  'nơi', 'lơi',
  'nớp', 'lớp',
  'nụ', 'lụ',
  'núi', 'lúi',
  'nung', 'lung',
  'nuôi', 'luôi',
  'nữ', 'lữ',
  'nức',
  'nứt', 'lứt',
  // Common single-side meaningful child vocabulary (note: foils like "lón", "nợn", "nàm", "ná" for "lá" handled accurately)
  'nón', 'lá', 'lợn', 'nước', 'làm', 'lúa', 'nắng', 'lắng', 'lê', 'lựu', 'nấm', 'nơ', 'lược', 'lều', 'lẩu', 'nấu', 'nem', 'lịch', 'lính', 'nhà',
]);

function tokenizeCleanVietnamese(raw: string): string[] {
  return stripUnicodeFormatChars(raw)
    .normalize('NFC')
    .toLocaleLowerCase('vi-VN')
    .replace(/[^\p{L}\p{N}\p{M}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

export function findLnFocusSyllableIndices(targetText: string): number[] {
  const tokens = tokenizeCleanVietnamese(targetText);
  const indices: number[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const syl = analyzeVietnameseSyllable(tokens[i]!);
    if (syl.valid && (syl.initial === 'l' || syl.initial === 'n')) {
      indices.push(i);
    }
  }
  return indices;
}

export function isTrueVietnameseMinimalPair(
  textA: string,
  textB: string,
  pair: 'l/n' | 'tone' = 'l/n',
): boolean {
  const tokensA = tokenizeCleanVietnamese(textA);
  const tokensB = tokenizeCleanVietnamese(textB);
  if (tokensA.length === 0 || tokensA.length !== tokensB.length) {
    return false;
  }
  const pairSet = pair === 'l/n' ? new Set(['l', 'n']) : new Set<string>();
  let diffCount = 0;
  for (let i = 0; i < tokensA.length; i += 1) {
    const a = analyzeVietnameseSyllable(tokensA[i]!);
    const b = analyzeVietnameseSyllable(tokensB[i]!);
    if (!a.valid || !b.valid) return false;
    if (
      a.normalized === b.normalized ||
      canonicalizeVietnameseSyllableOrthography(tokensA[i]!) ===
        canonicalizeVietnameseSyllableOrthography(tokensB[i]!)
    ) {
      continue;
    }
    if (
      pair === 'tone' &&
      a.initial === b.initial &&
      a.rhyme === b.rhyme &&
      a.tone !== b.tone
    ) {
      diffCount += 1;
    } else if (
      pair === 'l/n' &&
      pairSet.has(a.initial) &&
      pairSet.has(b.initial) &&
      a.initial !== b.initial &&
      a.rhyme === b.rhyme &&
      a.tone === b.tone
    ) {
      diffCount += 1;
    } else {
      return false;
    }
  }
  return diffCount === 1;
}

function swapSingleSyllableLn(rawSyllable: string): {
  swapped: string;
  targetInitial: 'l' | 'n';
  foilInitial: 'l' | 'n';
} | null {
  const norm = rawSyllable.normalize('NFC').toLocaleLowerCase('vi-VN').trim();
  const parsed = analyzeVietnameseSyllable(norm);
  if (!parsed.valid || (parsed.initial !== 'l' && parsed.initial !== 'n')) {
    return null;
  }
  const targetInitial = parsed.initial;
  const foilInitial: 'l' | 'n' = targetInitial === 'l' ? 'n' : 'l';
  const swapped = (foilInitial + norm.slice(1)).normalize('NFC');
  const swappedParsed = analyzeVietnameseSyllable(swapped);
  if (!swappedParsed.valid || swappedParsed.rhyme !== parsed.rhyme || swappedParsed.tone !== parsed.tone) {
    return null;
  }
  return { swapped, targetInitial, foilInitial };
}

export function deriveLnMinimalFoil(
  targetText: string,
  explicitFoil?: string | null,
): {
  foilText: string;
  focusIndex: number;
  targetInitial: 'l' | 'n';
  foilInitial: 'l' | 'n';
  isTrueMinimalPair: boolean;
  isBothSidesMeaningful: boolean;
} | null {
  const targetTokens = tokenizeCleanVietnamese(targetText);
  if (targetTokens.length === 0) return null;

  if (explicitFoil && explicitFoil.trim().length > 0) {
    const foilTokens = tokenizeCleanVietnamese(explicitFoil);
    if (isTrueVietnameseMinimalPair(targetText, explicitFoil, 'l/n')) {
      for (let i = 0; i < targetTokens.length; i += 1) {
        const a = analyzeVietnameseSyllable(targetTokens[i]!);
        const aCanon = canonicalizeVietnameseSyllableOrthography(targetTokens[i]!);
        const bCanon = canonicalizeVietnameseSyllableOrthography(foilTokens[i]!);
        if (aCanon !== bCanon && (a.initial === 'l' || a.initial === 'n')) {
          const targetInitial = a.initial;
          const foilInitial: 'l' | 'n' = targetInitial === 'l' ? 'n' : 'l';
          const isMeaningfulLnToken = (t: string) =>
            MEANINGFUL_VIETNAMESE_LN_SYLLABLES.has(t) ||
            MEANINGFUL_VIETNAMESE_LN_SYLLABLES.has(canonicalizeVietnameseSyllableOrthography(t)) ||
            !['l', 'n'].includes(analyzeVietnameseSyllable(t).initial);
          const bothMeaningful =
            targetTokens.every(isMeaningfulLnToken) &&
            foilTokens.every(isMeaningfulLnToken);
          return {
            foilText: foilTokens.join(' '),
            focusIndex: i,
            targetInitial,
            foilInitial,
            isTrueMinimalPair: true,
            isBothSidesMeaningful: bothMeaningful,
          };
        }
      }
    }
  }

  for (let i = 0; i < targetTokens.length; i += 1) {
    const swapped = swapSingleSyllableLn(targetTokens[i]!);
    if (swapped) {
      const foilTokens = [...targetTokens];
      foilTokens[i] = swapped.swapped;
      const bothMeaningful =
        (MEANINGFUL_VIETNAMESE_LN_SYLLABLES.has(targetTokens[i]!) ||
          MEANINGFUL_VIETNAMESE_LN_SYLLABLES.has(
            canonicalizeVietnameseSyllableOrthography(targetTokens[i]!),
          )) &&
        (MEANINGFUL_VIETNAMESE_LN_SYLLABLES.has(swapped.swapped) ||
          MEANINGFUL_VIETNAMESE_LN_SYLLABLES.has(
            canonicalizeVietnameseSyllableOrthography(swapped.swapped),
          ));
      return {
        foilText: foilTokens.join(' '),
        focusIndex: i,
        targetInitial: swapped.targetInitial,
        foilInitial: swapped.foilInitial,
        isTrueMinimalPair: true,
        isBothSidesMeaningful: bothMeaningful,
      };
    }
  }
  return null;
}

export type VietnameseCodaPair = 'n/ng' | 't/c' | 'm/p';

const BASE_VOWEL_TO_TONED: Readonly<Record<string, Readonly<Record<VietnameseTone, string>>>> = (() => {
  const table: Record<string, Record<VietnameseTone, string>> = {};
  for (const v of BASE_VOWELS) {
    table[v] = {
      ngang: v,
      huyền: v,
      sắc: v,
      hỏi: v,
      ngã: v,
      nặng: v,
    };
  }
  for (const [accented, info] of Object.entries(TONE_MAP)) {
    if (table[info.base]) {
      table[info.base]![info.tone] = accented;
    }
  }
  return table;
})();

const CODA_SWAP_RULES: Readonly<
  Record<string, { foilCoda: string; codaPair: VietnameseCodaPair }>
> = {
  n: { foilCoda: 'ng', codaPair: 'n/ng' },
  ng: { foilCoda: 'n', codaPair: 'n/ng' },
  nh: { foilCoda: 'n', codaPair: 'n/ng' },
  t: { foilCoda: 'c', codaPair: 't/c' },
  c: { foilCoda: 't', codaPair: 't/c' },
  ch: { foilCoda: 't', codaPair: 't/c' },
  m: { foilCoda: 'p', codaPair: 'm/p' },
  p: { foilCoda: 'm', codaPair: 'm/p' },
};

const LEADING_CLASSIFIER_TOKENS: ReadonlySet<string> = new Set([
  'con',
  'chiếc',
  'bông',
  'cơn',
  'đàn',
  'cái',
  'quả',
  'trái',
  'đôi',
  'quyển',
  'cặp',
]);

function applyCanonicalToneToVowelCluster(
  vowelCluster: string,
  coda: string,
  tone: VietnameseTone,
): string {
  const chars = Array.from(vowelCluster);
  if (chars.length === 0 || tone === 'ngang') {
    return vowelCluster;
  }
  let modifiedIdx = -1;
  for (let i = 0; i < chars.length; i += 1) {
    if ('ăâêôơư'.includes(chars[i]!)) {
      modifiedIdx = i;
    }
  }
  let targetIdx: number;
  if (modifiedIdx >= 0) {
    targetIdx = modifiedIdx;
  } else if (chars.length === 3) {
    targetIdx = 1;
  } else if (coda !== '') {
    targetIdx = chars.length - 1;
  } else {
    targetIdx = 0;
  }
  const baseChar = chars[targetIdx]!;
  const mapped = BASE_VOWEL_TO_TONED[baseChar]?.[tone];
  if (!mapped) {
    return vowelCluster;
  }
  chars[targetIdx] = mapped;
  return chars.join('').normalize('NFC');
}

export function canonicalizeVietnameseSyllableOrthography(rawSyllable: string): string {
  if (typeof rawSyllable !== 'string') return '';
  const cleaned = stripUnicodeFormatChars(rawSyllable)
    .normalize('NFC')
    .toLocaleLowerCase('vi-VN')
    .trim();
  if (!cleaned || /\s/.test(cleaned)) {
    return cleaned;
  }
  const parsed = analyzeVietnameseSyllable(cleaned);
  if (!parsed.valid) {
    return cleaned;
  }
  const match = RHYME_PATTERN.exec(parsed.rhyme);
  if (!match) {
    return parsed.normalized;
  }
  const [, vowelCluster, coda] = match;
  if (!vowelCluster) {
    return parsed.normalized;
  }
  const onsetPrefix =
    parsed.initial === 'gi' && vowelCluster.startsWith('i') ? 'g' : parsed.initial;
  const tonedCluster = applyCanonicalToneToVowelCluster(vowelCluster, coda ?? '', parsed.tone);
  return `${onsetPrefix}${tonedCluster}${coda ?? ''}`.normalize('NFC');
}

export function canonicalizeVietnameseTextOrthography(rawText: string): string {
  if (typeof rawText !== 'string') return '';
  const tokens = tokenizeCleanVietnamese(rawText);
  if (tokens.length === 0) return '';
  return tokens.map(tok => canonicalizeVietnameseSyllableOrthography(tok)).join(' ');
}

function applyToneToClosedVowelCluster(vowelCluster: string, tone: VietnameseTone): string {
  return applyCanonicalToneToVowelCluster(vowelCluster, 'n', tone);
}

function swapSingleSyllableCoda(rawSyllable: string): {
  swapped: string;
  codaPair: VietnameseCodaPair;
} | null {
  const norm = rawSyllable.normalize('NFC').toLocaleLowerCase('vi-VN').trim();
  const parsed = analyzeVietnameseSyllable(norm);
  if (!parsed.valid) {
    return null;
  }
  const rhymeMatch = RHYME_PATTERN.exec(parsed.rhyme);
  if (!rhymeMatch) {
    return null;
  }
  const [, vowelCluster, coda] = rhymeMatch;
  if (!vowelCluster || !coda) {
    return null;
  }
  const swapRule = CODA_SWAP_RULES[coda];
  if (!swapRule) {
    return null;
  }

  let toneless = '';
  for (const ch of norm) {
    const mapped = TONE_MAP[ch];
    toneless += mapped ? mapped.base : ch;
  }

  const onsetPrefix =
    parsed.initial === 'gi' && vowelCluster.startsWith('i') ? 'g' : parsed.initial;

  let foilTone: VietnameseTone = parsed.tone;
  if (
    (swapRule.foilCoda === 'c' || swapRule.foilCoda === 'p' || swapRule.foilCoda === 't') &&
    foilTone !== 'sắc' &&
    foilTone !== 'nặng'
  ) {
    foilTone = foilTone === 'ngã' ? 'sắc' : 'nặng';
  }

  const tonedCluster = applyToneToClosedVowelCluster(vowelCluster, foilTone);
  const candidate = `${onsetPrefix}${tonedCluster}${swapRule.foilCoda}`.normalize('NFC');
  if (candidate === norm) {
    return null;
  }
  const candidateParsed = analyzeVietnameseSyllable(candidate);
  if (!candidateParsed.valid) {
    return null;
  }
  return {
    swapped: candidate,
    codaPair: swapRule.codaPair,
  };
}

export function deriveCodaMinimalFoil(targetText: string): {
  foilText: string;
  codaPair: VietnameseCodaPair;
  focusIndex: number;
} | null {
  const targetTokens = tokenizeCleanVietnamese(targetText);
  if (targetTokens.length === 0) {
    return null;
  }

  const candidateOrder: number[] = [];
  const skipLeadingClassifierFirst =
    targetTokens.length > 1 && LEADING_CLASSIFIER_TOKENS.has(targetTokens[0]!);
  if (skipLeadingClassifierFirst) {
    for (let i = 1; i < targetTokens.length; i += 1) {
      candidateOrder.push(i);
    }
    candidateOrder.push(0);
  } else {
    for (let i = 0; i < targetTokens.length; i += 1) {
      candidateOrder.push(i);
    }
  }

  for (const idx of candidateOrder) {
    const swapped = swapSingleSyllableCoda(targetTokens[idx]!);
    if (swapped) {
      const foilTokens = [...targetTokens];
      foilTokens[idx] = swapped.swapped;
      return {
        foilText: foilTokens.join(' '),
        codaPair: swapped.codaPair,
        focusIndex: idx,
      };
    }
  }

  return null;
}

export function buildLnParentDirectionalTip(
  direction: LnErrorDirectionType | null,
  targetInitial?: 'l' | 'n' | null,
): { tip: string; mouthAsset4d: string } {
  if (direction === 'N_TO_L' || (!direction && targetInitial === 'n')) {
    return {
      tip: 'Âm N: đầu lưỡi chạm lợi trên và giữ yên để hơi đi qua mũi. Mời bé đặt ngón tay ở cánh mũi thấy rung nhẹ rồi ngân nnn trước khi đọc.',
      mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    };
  }
  return {
    tip: 'Âm L: đầu lưỡi chạm lợi trên rồi bật nhẹ xuống, hơi thoát qua hai bên lưỡi ra miệng (cánh mũi không rung). Bịt nhẹ mũi bé nói la vẫn vang rõ.',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
  };
}

export function buildLnChildFeedbackCopy(params: {
  verdict: FocusVerdictType;
  targetText: string;
  foilText?: string | null;
  isBothSidesMeaningful?: boolean;
}): string {
  const cleanTarget = normalizeVietnameseText(params.targetText);
  const cleanFoil = params.foilText ? normalizeVietnameseText(params.foilText) : null;
  if (params.verdict === 'TARGET_HEARD') {
    return `Chích nghe rõ ${cleanTarget} rồi! Bay lên nào!`;
  }
  if (params.verdict === 'FOIL_HEARD') {
    if (params.isBothSidesMeaningful && cleanFoil) {
      return `Ồ, Chích nghe thành ${cleanFoil}. Mình nói ${cleanTarget} nhé!`;
    }
    const focusIndices = findLnFocusSyllableIndices(cleanTarget);
    const firstFocusTok =
      focusIndices.length > 0 ? tokenizeCleanVietnamese(cleanTarget)[focusIndices[0]!] : null;
    const initial = firstFocusTok ? analyzeVietnameseSyllable(firstFocusTok).initial : 'l';
    if (initial === 'n') {
      return `Chích nghe chưa ra ${cleanTarget}. Ngân mũi nnn rồi thử nhé!`;
    }
    return `Chích nghe chưa ra ${cleanTarget}. Bật lưỡi rồi thử lại nhé!`;
  }
  if (params.verdict === 'UNSURE') {
    return 'Chích chưa chắc lắm, bố mẹ nghe giúp nhé!';
  }
  return 'Bé nói vang hơn một chút cho Chích nghe nhé!';
}

const CONFUSION_INITIAL_GROUPS: ReadonlyArray<{ pair: string; members: ReadonlySet<string> }> = [
  { pair: 'l/n', members: new Set(['l', 'n']) },
  { pair: 'tr/ch', members: new Set(['tr', 'ch']) },
  { pair: 's/x', members: new Set(['s', 'x']) },
  { pair: 'r/d/gi', members: new Set(['r', 'd', 'gi']) },
  { pair: 'kh/th', members: new Set(['kh', 'th', 'h']) },
  { pair: 'ng/ngh', members: new Set(['ng', 'ngh', 'nh']) },
  { pair: 'c/k/q', members: new Set(['c', 'k', 'qu', 't']) },
];

function classifySyllablePair(
  targetTok: string,
  obsTok: string | null,
  index: number,
): { item: SyllableAlignmentItem; cost: number; confusionPair: string | null } {
  const t = analyzeVietnameseSyllable(targetTok);
  if (!obsTok) {
    return {
      item: {
        index,
        targetSyllable: targetTok,
        observedSyllable: null,
        status: 'MISSED',
        targetInitial: t.initial,
        targetRhyme: t.rhyme,
        targetTone: t.tone,
        observedInitial: null,
        observedRhyme: null,
        observedTone: null,
      },
      cost: 1.0,
      confusionPair: null,
    };
  }
  const o = analyzeVietnameseSyllable(obsTok);
  const isCanonicalOrthographicExact =
    t.normalized === o.normalized ||
    (t.valid &&
      o.valid &&
      t.initial === o.initial &&
      t.tone === o.tone &&
      (t.rhyme === o.rhyme ||
        (t.initial !== '' &&
          ((t.rhyme === 'i' && o.rhyme === 'y') || (t.rhyme === 'y' && o.rhyme === 'i')))));
  if (isCanonicalOrthographicExact) {
    return {
      item: {
        index,
        targetSyllable: targetTok,
        observedSyllable: obsTok,
        status: 'EXACT',
        targetInitial: t.initial,
        targetRhyme: t.rhyme,
        targetTone: t.tone,
        observedInitial: o.initial,
        observedRhyme: o.rhyme,
        observedTone: o.tone,
      },
      cost: 0,
      confusionPair: null,
    };
  }
  if (t.valid && o.valid && t.initial === o.initial && t.rhyme === o.rhyme && t.tone !== o.tone) {
    const isHoiNga =
      (t.tone === 'hỏi' && o.tone === 'ngã') || (t.tone === 'ngã' && o.tone === 'hỏi');
    return {
      item: {
        index,
        targetSyllable: targetTok,
        observedSyllable: obsTok,
        status: 'TONE_SHIFT',
        targetInitial: t.initial,
        targetRhyme: t.rhyme,
        targetTone: t.tone,
        observedInitial: o.initial,
        observedRhyme: o.rhyme,
        observedTone: o.tone,
      },
      cost: 0.25,
      confusionPair: isHoiNga ? 'hỏi/ngã' : null,
    };
  }
  if (t.valid && o.valid && t.rhyme === o.rhyme && t.initial !== o.initial) {
    const group = CONFUSION_INITIAL_GROUPS.find(
      g => g.members.has(t.initial) && g.members.has(o.initial),
    );
    return {
      item: {
        index,
        targetSyllable: targetTok,
        observedSyllable: obsTok,
        status: 'INITIAL_SHIFT',
        targetInitial: t.initial,
        targetRhyme: t.rhyme,
        targetTone: t.tone,
        observedInitial: o.initial,
        observedRhyme: o.rhyme,
        observedTone: o.tone,
      },
      cost: group ? 0.35 : 0.5,
      confusionPair: group?.pair ?? null,
    };
  }
  const strippedMatch =
    stripVietnameseDiacritics(t.normalized) === stripVietnameseDiacritics(o.normalized) ||
    (t.valid && o.valid && t.initial === o.initial && t.initial !== '');
  return {
    item: {
      index,
      targetSyllable: targetTok,
      observedSyllable: obsTok,
      status: strippedMatch ? 'RHYME_NEAR' : 'MISSED',
      targetInitial: t.initial,
      targetRhyme: t.rhyme,
      targetTone: t.tone,
      observedInitial: o.initial,
      observedRhyme: o.rhyme,
      observedTone: o.tone,
    },
    cost: strippedMatch ? 0.55 : 1.0,
    confusionPair: null,
  };
}

export function analyzeVietnameseUtteranceAlignment(
  targetText: string,
  observedTranscript: string | null | undefined,
  ageBand: AgeBandType = '4-6',
  acceptedAnswers?: readonly string[] | null,
  options?: { focusPair?: string | null; strictTargetOnly?: boolean },
): UtteranceAlignmentResult {
  const cleanTokens = tokenizeCleanVietnamese;
  const primaryTokens = cleanTokens(targetText);
  const lnFocusIndices = findLnFocusSyllableIndices(targetText);
  const hasLnFocus = lnFocusIndices.length > 0;
  const firstLnInitial =
    hasLnFocus && primaryTokens[lnFocusIndices[0]!]
      ? (analyzeVietnameseSyllable(primaryTokens[lnFocusIndices[0]!]).initial as 'l' | 'n')
      : null;

  // For L/N focus exercises, enforce strict target matching if strictTargetOnly is set,
  // and reject acceptedAnswers that drop any focus L/N syllable.
  const rawAccepted = options?.strictTargetOnly ? [] : [...(acceptedAnswers ?? [])];
  const safeAccepted = hasLnFocus
    ? rawAccepted.filter(ans => {
        const ansFocus = findLnFocusSyllableIndices(ans);
        return ansFocus.length >= lnFocusIndices.length;
      })
    : rawAccepted;

  const candidates = Array.from(
    new Set([targetText, ...safeAccepted].map(s => s.trim()).filter(Boolean)),
  );
  const obsTokens = observedTranscript ? cleanTokens(observedTranscript) : [];

  if (primaryTokens.length === 0) {
    const cue = DEFAULT_ARTICULATORY_CUES_BY_PAIR.other!;
    return {
      overallOutcome: 'EFFORT_RETRY',
      matchedSyllableCount: 0,
      closeSyllableCount: 0,
      totalSyllableCount: 0,
      ageBand,
      detectedConfusionPair: null,
      focusSyllableIndices: [],
      focusVerdict: 'NO_SPEECH',
      errorDirection: null,
      articulatoryTip: cue.parentCoachTip,
      mouthAsset4d: cue.mouthAsset4d,
      syllables: [],
    };
  }

  // Check if any accepted answer is an exact full match (including old/new diacritic placement & kì/kỳ equivalence)
  const obsCanonicalJoined = obsTokens.map(canonicalizeVietnameseSyllableOrthography).join(' ');
  for (const cand of candidates) {
    const cTokens = cleanTokens(cand);
    const isCanonicalExactMatch =
      cTokens.length > 0 &&
      cTokens.length === obsTokens.length &&
      (cTokens.join(' ') === obsTokens.join(' ') ||
        cTokens.map(canonicalizeVietnameseSyllableOrthography).join(' ') === obsCanonicalJoined ||
        cTokens.every((tok, idx) => classifySyllablePair(tok, obsTokens[idx]!, idx).cost === 0));
    if (isCanonicalExactMatch) {
      const directional = hasLnFocus ? buildLnParentDirectionalTip(null, firstLnInitial) : null;
      const cue = DEFAULT_ARTICULATORY_CUES_BY_PAIR.other!;
      return {
        overallOutcome: 'BULLSEYE',
        matchedSyllableCount: cTokens.length,
        closeSyllableCount: cTokens.length,
        totalSyllableCount: cTokens.length,
        ageBand,
        detectedConfusionPair: null,
        focusSyllableIndices: findLnFocusSyllableIndices(cand),
        focusVerdict: 'TARGET_HEARD',
        errorDirection: null,
        articulatoryTip: 'Tuyệt vời! Bé phát âm tròn vành rõ chữ cả câu!',
        mouthAsset4d: directional ? directional.mouthAsset4d : cue.mouthAsset4d,
        syllables: cTokens.map((tok, idx) =>
          classifySyllablePair(tok, obsTokens[idx] ?? tok, idx).item,
        ),
      };
    }
  }

  // Dynamic programming sequence alignment (Needleman-Wunsch on syllables)
  const n = primaryTokens.length;
  const m = obsTokens.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0));
  const back: Array<Array<'DIAG' | 'UP' | 'LEFT'>> = Array.from({ length: n + 1 }, () =>
    Array<'DIAG' | 'UP' | 'LEFT'>(m + 1).fill('UP'),
  );

  for (let i = 1; i <= n; i += 1) {
    dp[i]![0] = i * 1.0;
    back[i]![0] = 'UP';
  }
  for (let j = 1; j <= m; j += 1) {
    dp[0]![j] = j * 0.6;
    back[0]![j] = 'LEFT';
  }

  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      const subCost = classifySyllablePair(primaryTokens[i - 1]!, obsTokens[j - 1]!, i - 1).cost;
      const diag = dp[i - 1]![j - 1]! + subCost;
      const up = dp[i - 1]![j]! + 1.0; // missed target syllable
      const left = dp[i]![j - 1]! + 0.6; // extra filler syllable
      if (diag <= up && diag <= left) {
        dp[i]![j] = diag;
        back[i]![j] = 'DIAG';
      } else if (up <= left) {
        dp[i]![j] = up;
        back[i]![j] = 'UP';
      } else {
        dp[i]![j] = left;
        back[i]![j] = 'LEFT';
      }
    }
  }

  const alignedObs: Array<string | null> = Array<string | null>(n).fill(null);
  let ci = n;
  let cj = m;
  while (ci > 0 || cj > 0) {
    const step = back[ci]?.[cj] ?? 'UP';
    if (ci > 0 && cj > 0 && step === 'DIAG') {
      alignedObs[ci - 1] = obsTokens[cj - 1]!;
      ci -= 1;
      cj -= 1;
    } else if (ci > 0 && (cj === 0 || step === 'UP')) {
      alignedObs[ci - 1] = null;
      ci -= 1;
    } else {
      cj -= 1;
    }
  }

  let detectedConfusionPair: string | null = null;
  const syllables: SyllableAlignmentItem[] = primaryTokens.map((tok, idx) => {
    const classified = classifySyllablePair(tok, alignedObs[idx] ?? null, idx);
    if (!detectedConfusionPair && classified.confusionPair) {
      detectedConfusionPair = classified.confusionPair;
    }
    return classified.item;
  });

  const matchedSyllableCount = syllables.filter(s => s.status === 'EXACT').length;
  const lnFocusSet = new Set(lnFocusIndices);

  // Detect L<->N initial substitution on focus syllables (P0: never count L<->N substitution as "close"!)
  let lnErrorDirection: LnErrorDirectionType | null = null;
  let hasLnFoilShift = false;
  let allLnFocusExact = true;

  for (const idx of lnFocusIndices) {
    const syl = syllables[idx];
    if (!syl) continue;
    if (syl.status !== 'EXACT') {
      allLnFocusExact = false;
    }
    const isLnSwap =
      (syl.targetInitial === 'l' && syl.observedInitial === 'n') ||
      (syl.targetInitial === 'n' && syl.observedInitial === 'l');
    if (isLnSwap) {
      hasLnFoilShift = true;
      if (!lnErrorDirection) {
        lnErrorDirection = syl.targetInitial === 'l' ? 'L_TO_N' : 'N_TO_L';
      }
      if (!detectedConfusionPair) {
        detectedConfusionPair = 'l/n';
      }
    }
  }

  const closeSyllableCount = syllables.filter((s, idx) => {
    if (s.status === 'EXACT' || s.status === 'TONE_SHIFT' || s.status === 'RHYME_NEAR') {
      // Do not treat RHYME_NEAR with an L<->N swap on a focus syllable as close
      if (
        lnFocusSet.has(idx) &&
        ((s.targetInitial === 'l' && s.observedInitial === 'n') ||
          (s.targetInitial === 'n' && s.observedInitial === 'l'))
      ) {
        return false;
      }
      return true;
    }
    if (s.status === 'INITIAL_SHIFT') {
      // L<->N initial shift on a focus syllable is the exact target error being remediated -> NEVER close!
      if (
        lnFocusSet.has(idx) &&
        ((s.targetInitial === 'l' && s.observedInitial === 'n') ||
          (s.targetInitial === 'n' && s.observedInitial === 'l'))
      ) {
        return false;
      }
      return true;
    }
    return false;
  }).length;

  // Age-band leniency (ages 4-6 get developmental phonetic tolerance ONLY on non-focus syllables)
  const exactRatio = matchedSyllableCount / n;
  const closeRatio = closeSyllableCount / n;
  const bullseyeThreshold = ageBand === '4-6' && n >= 3 ? 0.75 : n >= 5 ? 0.8 : 1.0;
  const closeThreshold = ageBand === '4-6' ? 0.5 : 0.6;

  let focusVerdict: FocusVerdictType = 'UNSURE';
  if (obsTokens.length === 0) {
    focusVerdict = 'NO_SPEECH';
  } else if (hasLnFocus) {
    if (hasLnFoilShift) {
      focusVerdict = 'FOIL_HEARD';
    } else if (allLnFocusExact) {
      focusVerdict = 'TARGET_HEARD';
    } else {
      focusVerdict = 'UNSURE';
    }
  }

  let overallOutcome: 'BULLSEYE' | 'CLOSE_HIT' | 'EFFORT_RETRY' = 'EFFORT_RETRY';
  if (obsTokens.length === 0 || hasLnFoilShift) {
    // P0 invariant: L<->N substitution on a focus syllable NEVER earns BULLSEYE or CLOSE_HIT
    overallOutcome = 'EFFORT_RETRY';
  } else if (exactRatio >= bullseyeThreshold && (!hasLnFocus || allLnFocusExact)) {
    overallOutcome = 'BULLSEYE';
  } else if (closeRatio >= closeThreshold) {
    overallOutcome = 'CLOSE_HIT';
  }

  if (!hasLnFocus && obsTokens.length > 0) {
    focusVerdict = overallOutcome === 'BULLSEYE' ? 'TARGET_HEARD' : 'UNSURE';
  }

  if (hasLnFocus && (hasLnFoilShift || detectedConfusionPair === 'l/n' || options?.focusPair === 'l/n')) {
    const directional = buildLnParentDirectionalTip(lnErrorDirection, firstLnInitial);
    return {
      overallOutcome,
      matchedSyllableCount,
      closeSyllableCount,
      totalSyllableCount: n,
      ageBand,
      detectedConfusionPair: detectedConfusionPair ?? (hasLnFoilShift ? 'l/n' : null),
      focusSyllableIndices: lnFocusIndices,
      focusVerdict,
      errorDirection: lnErrorDirection,
      articulatoryTip:
        overallOutcome === 'BULLSEYE'
          ? 'Tuyệt vời! Nhịp hơi và âm đầu của bé rất sáng rõ!'
          : directional.tip,
      mouthAsset4d: directional.mouthAsset4d,
      syllables,
    };
  }

  const cueKey = detectedConfusionPair ?? 'other';
  const cue = DEFAULT_ARTICULATORY_CUES_BY_PAIR[cueKey] ?? DEFAULT_ARTICULATORY_CUES_BY_PAIR.other!;
  const fallbackMouth =
    hasLnFocus && firstLnInitial
      ? buildLnParentDirectionalTip(null, firstLnInitial).mouthAsset4d
      : cue.mouthAsset4d;

  return {
    overallOutcome,
    matchedSyllableCount,
    closeSyllableCount,
    totalSyllableCount: n,
    ageBand,
    detectedConfusionPair,
    focusSyllableIndices: lnFocusIndices,
    focusVerdict,
    errorDirection: lnErrorDirection,
    articulatoryTip:
      overallOutcome === 'BULLSEYE'
        ? 'Tuyệt vời! Nhịp hơi và âm tiết của bé rất sáng rõ!'
        : `${cue.tonguePlacement} ${cue.airflowGuide}`,
    mouthAsset4d: fallbackMouth,
    syllables,
  };
}

// ============================================================================
// School-Orthography Vietnamese G2P Unit Formatter (Child & Guardian Surfaces)
// ============================================================================

export type VietnameseG2pUnitKind = 'initial' | 'rime';

const G2P_OFFGLIDE_RIME_MAP: Readonly<Record<string, string>> = {
  aj: 'ai',
  ăj: 'ay',
  âj: 'ây',
  aw: 'ao',
  ăw: 'au',
  âw: 'âu',
  ew: 'eo',
  êw: 'êu',
  oj: 'oi',
  ôj: 'ôi',
  ơj: 'ơi',
  uj: 'ui',
  ưj: 'ưi',
  iw: 'iu',
  ưw: 'ưu',
  iêw: 'iêu',
  ươw: 'ươu',
  uôj: 'uôi',
  ươj: 'ươi',
};

const G2P_MEDIAL_W_EXACT_RIME_MAP: Readonly<Record<string, string>> = {
  waj: 'oai',
  wăj: 'oay',
  waw: 'oao',
  wăw: 'oau',
  wew: 'oeo',
  wâj: 'uây',
  wiw: 'uyu',
  wiê: 'uya',
  wuôc: 'uôc',
};

function stripToneMarksKeepVowelQuality(raw: string): string {
  let out = '';
  for (const ch of raw) {
    const mapped = TONE_MAP[ch];
    out += mapped ? mapped.base : ch;
  }
  return out;
}

function formatTonelessNonMedialG2pRime(
  code: string,
  parsedSyl: VietnameseSyllableAnalysis | null,
): string {
  if (!code || code === '∅') {
    return '';
  }
  if (code === 'iêw' && parsedSyl?.valid && parsedSyl.rhyme === 'yêu') {
    return 'yêu';
  }
  const offglideMapped = G2P_OFFGLIDE_RIME_MAP[code];
  if (offglideMapped) {
    return offglideMapped;
  }
  if (code === 'iê') {
    return parsedSyl?.valid && parsedSyl.rhyme === 'ya' ? 'ya' : 'ia';
  }
  if (code === 'ươ') {
    return 'ưa';
  }
  if (code === 'uô') {
    return 'ua';
  }
  if (code === 'i' && parsedSyl?.valid && parsedSyl.rhyme === 'y') {
    return 'y';
  }
  if (
    code.startsWith('iê') &&
    code.length > 2 &&
    parsedSyl?.valid &&
    parsedSyl.rhyme === `y${code.slice(1)}`
  ) {
    return `y${code.slice(1)}`;
  }
  return code;
}

/**
 * Formats internal Northern G2P / CTC phoneme or rime codes (`"∅"`, `"d_"`, `"f"`, `"z"`,
 * `"k"`, `"ng"`, `"g"`, `"aj"`, `"ăw"`, `"wa"`, `"wiêt"`, etc.) into familiar Vietnamese
 * school orthography using optional `syllableText` spelling context.
 */
export function formatVietnameseG2pUnitDisplay(
  unitKind: VietnameseG2pUnitKind,
  rawCode: string,
  syllableText?: string,
): string {
  const rawNorm =
    typeof rawCode === 'string'
      ? stripUnicodeFormatChars(rawCode)
          .normalize('NFC')
          .trim()
          .toLocaleLowerCase('vi-VN')
          .replace(/^-+/, '')
      : '';
  const cleanedCode = rawNorm ? stripToneMarksKeepVowelQuality(rawNorm) : '';
  const firstSylToken =
    typeof syllableText === 'string'
      ? (tokenizeCleanVietnamese(syllableText)[0] ?? '')
      : '';
  const tonelessSyl = firstSylToken ? stripToneMarksKeepVowelQuality(firstSylToken) : '';
  const parsedSyl = firstSylToken ? analyzeVietnameseSyllable(firstSylToken) : null;

  if (unitKind === 'initial') {
    if (!rawNorm || rawNorm === '∅' || rawNorm === 'âm mở' || cleanedCode === 'âm mơ') {
      return 'âm mở';
    }
    if (cleanedCode === 'd_' || cleanedCode === 'đ') {
      return 'đ';
    }
    if (cleanedCode === 'f' || cleanedCode === 'ph') {
      return 'ph';
    }
    if (cleanedCode === 'z') {
      if (tonelessSyl.startsWith('gi') || parsedSyl?.initial === 'gi') {
        return 'gi';
      }
      return 'd';
    }
    if (cleanedCode === 'q' || cleanedCode === 'qu') {
      return 'qu';
    }
    if (cleanedCode === 'k') {
      if (tonelessSyl.startsWith('qu') || parsedSyl?.initial === 'qu') {
        return 'qu';
      }
      if (tonelessSyl.startsWith('k') && !tonelessSyl.startsWith('kh')) {
        return 'k';
      }
      if (tonelessSyl.startsWith('c') && !tonelessSyl.startsWith('ch')) {
        return 'c';
      }
      if (parsedSyl?.valid && /^[ieêy]/.test(parsedSyl.rhyme)) {
        return 'k';
      }
      return 'c';
    }
    if (cleanedCode === 'ng') {
      if (tonelessSyl.startsWith('ngh') || parsedSyl?.initial === 'ngh') {
        return 'ngh';
      }
      if (tonelessSyl.startsWith('ng')) {
        return 'ng';
      }
      if (parsedSyl?.valid && /^[ieê]/.test(parsedSyl.rhyme)) {
        return 'ngh';
      }
      return 'ng';
    }
    if (cleanedCode === 'g') {
      if (tonelessSyl.startsWith('gh') || parsedSyl?.initial === 'gh') {
        return 'gh';
      }
      if (tonelessSyl.startsWith('g') && !tonelessSyl.startsWith('gi')) {
        return 'g';
      }
      if (parsedSyl?.valid && /^[ieê]/.test(parsedSyl.rhyme)) {
        return 'gh';
      }
      return 'g';
    }
    return cleanedCode;
  }

  // unitKind === 'rime'
  if (!cleanedCode || cleanedCode === '∅') {
    return '';
  }

  const sylStartsWithQu =
    (tonelessSyl.startsWith('qu') && tonelessSyl.length > 2) || parsedSyl?.initial === 'qu';

  if (cleanedCode.startsWith('w') && cleanedCode.length > 1) {
    const afterW = cleanedCode.slice(1);
    if (sylStartsWithQu) {
      if (cleanedCode === 'wuôc') {
        return 'ôc';
      }
      if (afterW === 'i') {
        return parsedSyl?.valid && parsedSyl.rhyme === 'i' ? 'i' : 'y';
      }
      if (
        afterW.startsWith('i') &&
        !afterW.startsWith('iê') &&
        parsedSyl?.valid &&
        parsedSyl.rhyme === `y${afterW.slice(1)}`
      ) {
        return `y${afterW.slice(1)}`;
      }
      if (afterW === 'iê') {
        return 'ya';
      }
      if (afterW === 'iêw') {
        return 'yêu';
      }
      if (afterW.startsWith('iê') && afterW.length > 2) {
        return `yê${afterW.slice(2)}`;
      }
      return formatTonelessNonMedialG2pRime(afterW, parsedSyl);
    }

    const exactMedial = G2P_MEDIAL_W_EXACT_RIME_MAP[cleanedCode];
    if (exactMedial) {
      return exactMedial;
    }
    if (afterW.startsWith('a')) {
      return `oa${afterW.slice(1)}`;
    }
    if (afterW.startsWith('ă')) {
      const prefix = parsedSyl?.valid && parsedSyl.rhyme.startsWith('uă') ? 'uă' : 'oă';
      return `${prefix}${afterW.slice(1)}`;
    }
    if (afterW.startsWith('e')) {
      return `oe${afterW.slice(1)}`;
    }
    if (afterW.startsWith('ê')) {
      return `uê${afterW.slice(1)}`;
    }
    if (afterW.startsWith('â')) {
      return `uâ${afterW.slice(1)}`;
    }
    if (afterW.startsWith('ơ')) {
      return `uơ${afterW.slice(1)}`;
    }
    if (afterW.startsWith('iê')) {
      return `uyê${afterW.slice(2)}`;
    }
    if (afterW.startsWith('i')) {
      return `uy${afterW.slice(1)}`;
    }
  }

  return formatTonelessNonMedialG2pRime(cleanedCode, parsedSyl);
}
