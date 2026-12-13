import {
  CONTENT_TOPICS_30,
  analyzeVietnameseSyllable,
  analyzeVietnameseText,
  normalizeVietnameseText,
  stripVietnameseDiacritics,
  type ContentTopic,
  type ContentUnitType,
  type InteractionModeType,
  type PhonologicalPairGroup,
  type VietnameseTone,
} from '@speakup/contracts';

export type AdventureIslandId = 'nature' | 'animals' | 'home' | 'feast' | 'social';

export type TopicAccentTone = 'tone-teal' | 'tone-amber' | 'tone-purple' | 'tone-neutral';

export interface VoiceTopicMeta {
  key: ContentTopic;
  label: string;
  icon: string;
  toneClass: TopicAccentTone;
  islandId: AdventureIslandId;
  summary: string;
}

export interface AdventureIslandMeta {
  id: AdventureIslandId;
  title: string;
  subtitle: string;
  icon: string;
  toneClass: TopicAccentTone;
  topics: readonly ContentTopic[];
}

export const VOICE_TOPIC_CATALOG: Record<ContentTopic, VoiceTopicMeta> = {
  'con vật': {
    key: 'con vật',
    label: 'Con vật quen thuộc',
    icon: 'bird',
    toneClass: 'tone-amber',
    islandId: 'animals',
    summary: 'Thú cưng và các con vật thân quen quanh bé',
  },
  'côn trùng': {
    key: 'côn trùng',
    label: 'Côn trùng nhỏ xinh',
    icon: 'sparkles',
    toneClass: 'tone-amber',
    islandId: 'animals',
    summary: 'Ong chăm chỉ, bướm rực rỡ trong khu vườn',
  },
  chim: {
    key: 'chim',
    label: 'Các loài chim',
    icon: 'bird',
    toneClass: 'tone-teal',
    islandId: 'animals',
    summary: 'Chim sẻ, chim bồ câu và tiếng hót buổi sớm',
  },
  'cá và biển': {
    key: 'cá và biển',
    label: 'Cá và đại dương',
    icon: 'turtle',
    toneClass: 'tone-teal',
    islandId: 'animals',
    summary: 'Sinh vật dưới nước và bờ biển xanh mát',
  },
  'trái cây': {
    key: 'trái cây',
    label: 'Trái cây ngọt lành',
    icon: 'sun',
    toneClass: 'tone-amber',
    islandId: 'feast',
    summary: 'Táo, chuối, cam, xoài nhiều sắc màu tươi mát',
  },
  'rau củ': {
    key: 'rau củ',
    label: 'Rau củ tươi xanh',
    icon: 'sparkles',
    toneClass: 'tone-teal',
    islandId: 'feast',
    summary: 'Cà rốt, bí đỏ và vườn rau gia đình',
  },
  'thức ăn': {
    key: 'thức ăn',
    label: 'Món ăn hằng ngày',
    icon: 'heart',
    toneClass: 'tone-amber',
    islandId: 'feast',
    summary: 'Cơm ấm, bánh mì, phở ngon trong bữa cơm nhà',
  },
  'đồ uống': {
    key: 'đồ uống',
    label: 'Đồ uống thanh mát',
    icon: 'sparkles',
    toneClass: 'tone-teal',
    islandId: 'feast',
    summary: 'Sữa ấm, nước lọc và nước cam mỗi ngày',
  },
  'màu sắc': {
    key: 'màu sắc',
    label: 'Màu sắc rực rỡ',
    icon: 'star',
    toneClass: 'tone-purple',
    islandId: 'feast',
    summary: 'Đỏ, vàng, xanh lá, xanh dương quanh thế giới của bé',
  },
  'hình khối': {
    key: 'hình khối',
    label: 'Hình khối cơ bản',
    icon: 'layers',
    toneClass: 'tone-purple',
    islandId: 'feast',
    summary: 'Hình tròn, hình vuông, ngôi sao dễ nhận biết',
  },
  'số đếm': {
    key: 'số đếm',
    label: 'Số đếm vui nhộn',
    icon: 'target',
    toneClass: 'tone-purple',
    islandId: 'social',
    summary: 'Đếm từng món đồ chơi cùng người lớn đồng hành',
  },
  'gia đình': {
    key: 'gia đình',
    label: 'Gia đình yêu thương',
    icon: 'users',
    toneClass: 'tone-amber',
    islandId: 'home',
    summary: 'Ông bà, bố mẹ, anh chị em gắn kết mỗi ngày',
  },
  'cơ thể': {
    key: 'cơ thể',
    label: 'Cơ thể của bé',
    icon: 'user',
    toneClass: 'tone-amber',
    islandId: 'home',
    summary: 'Đôi mắt, bàn tay, nụ cười rạng rỡ',
  },
  'quần áo': {
    key: 'quần áo',
    label: 'Trang phục gọn gàng',
    icon: 'sticker',
    toneClass: 'tone-purple',
    islandId: 'home',
    summary: 'Áo mới, mũ rộng vành, đôi giày xinh xắn',
  },
  'đồ dùng học tập': {
    key: 'đồ dùng học tập',
    label: 'Đồ dùng học tập',
    icon: 'book',
    toneClass: 'tone-teal',
    islandId: 'social',
    summary: 'Quyển sách, bút chì, cặp sách đến lớp',
  },
  'đồ chơi': {
    key: 'đồ chơi',
    label: 'Góc đồ chơi',
    icon: 'gamepad',
    toneClass: 'tone-amber',
    islandId: 'home',
    summary: 'Quả bóng tròn, gấu bông và chong chóng gió',
  },
  'nhà cửa': {
    key: 'nhà cửa',
    label: 'Ngôi nhà thân thương',
    icon: 'home',
    toneClass: 'tone-teal',
    islandId: 'home',
    summary: 'Cửa sổ nắng sớm, chiếc bàn gỗ và góc phòng ấm áp',
  },
  'đồ bếp': {
    key: 'đồ bếp',
    label: 'Góc bếp gia đình',
    icon: 'home',
    toneClass: 'tone-neutral',
    islandId: 'home',
    summary: 'Cái bát, chiếc thìa, cốc nước sạch sẽ',
  },
  'phương tiện': {
    key: 'phương tiện',
    label: 'Phương tiện di chuyển',
    icon: 'rocket',
    toneClass: 'tone-teal',
    islandId: 'social',
    summary: 'Xe đạp, ô tô, tàu hỏa, máy bay trên bầu trời',
  },
  'thời tiết': {
    key: 'thời tiết',
    label: 'Thời tiết bốn mùa',
    icon: 'sun',
    toneClass: 'tone-teal',
    islandId: 'nature',
    summary: 'Nắng ấm, mưa rào, đám mây trắng và cầu vồng',
  },
  'thiên nhiên': {
    key: 'thiên nhiên',
    label: 'Thiên nhiên tươi đẹp',
    icon: 'sun',
    toneClass: 'tone-teal',
    islandId: 'nature',
    summary: 'Mặt trời, ngôi sao, bông hoa, ngọn núi xanh',
  },
  'mùa và lễ Tết': {
    key: 'mùa và lễ Tết',
    label: 'Mùa và lễ Tết',
    icon: 'calendar',
    toneClass: 'tone-amber',
    islandId: 'nature',
    summary: 'Mùa xuân hoa nở, đèn lồng Trung thu ấm cúng',
  },
  'cảm xúc': {
    key: 'cảm xúc',
    label: 'Cảm xúc tích cực',
    icon: 'heart',
    toneClass: 'tone-purple',
    islandId: 'social',
    summary: 'Vui vẻ, hào hứng, bình tĩnh chia sẻ cùng gia đình',
  },
  'hành động': {
    key: 'hành động',
    label: 'Hoạt động hằng ngày',
    icon: 'music',
    toneClass: 'tone-teal',
    islandId: 'social',
    summary: 'Đọc sách, tưới cây, vỗ tay, hát vang',
  },
  'nghề nghiệp': {
    key: 'nghề nghiệp',
    label: 'Nghề nghiệp quanh em',
    icon: 'award',
    toneClass: 'tone-neutral',
    islandId: 'social',
    summary: 'Cô giáo, chú lính cứu hỏa, bác nông dân',
  },
  'trường học': {
    key: 'trường học',
    label: 'Trường lớp mến yêu',
    icon: 'book',
    toneClass: 'tone-teal',
    islandId: 'social',
    summary: 'Lớp học vui, sân trường và bạn bè thân mến',
  },
  'vị trí và phương hướng': {
    key: 'vị trí và phương hướng',
    label: 'Vị trí & không gian',
    icon: 'compass',
    toneClass: 'tone-neutral',
    islandId: 'nature',
    summary: 'Ở trên, ở dưới, bên trong, bên ngoài',
  },
  'thời gian': {
    key: 'thời gian',
    label: 'Nhịp điệu thời gian',
    icon: 'clock',
    toneClass: 'tone-neutral',
    islandId: 'nature',
    summary: 'Buổi sáng, buổi tối, hôm nay và ngày mai',
  },
  'chào hỏi và lễ phép': {
    key: 'chào hỏi và lễ phép',
    label: 'Chào hỏi & lễ phép',
    icon: 'chat',
    toneClass: 'tone-amber',
    islandId: 'social',
    summary: 'Xin chào, cảm ơn, dạ vâng, tạm biệt ấm áp',
  },
  'an toàn': {
    key: 'an toàn',
    label: 'Kỹ năng an toàn',
    icon: 'shield',
    toneClass: 'tone-teal',
    islandId: 'social',
    summary: 'Đi trên vỉa hè, đội mũ bảo hiểm, nắm tay người lớn',
  },
};

export const ADVENTURE_ISLANDS: readonly AdventureIslandMeta[] = [
  {
    id: 'nature',
    title: 'Đảo Thiên Nhiên & Bầu Trời',
    subtitle: 'Mặt trời, mây trắng, cầu vồng và bốn mùa tươi sáng',
    icon: 'sun',
    toneClass: 'tone-teal',
    topics: ['thiên nhiên', 'thời tiết', 'mùa và lễ Tết', 'vị trí và phương hướng', 'thời gian'],
  },
  {
    id: 'animals',
    title: 'Vườn Thú Đáng Yêu',
    subtitle: 'Làm quen thú cưng, chim hót, côn trùng và biển xanh',
    icon: 'bird',
    toneClass: 'tone-amber',
    topics: ['con vật', 'côn trùng', 'chim', 'cá và biển'],
  },
  {
    id: 'home',
    title: 'Ngôi Nhà & Gia Đình',
    subtitle: 'Tổ ấm yêu thương, đồ chơi, trang phục và góc bếp nhỏ',
    icon: 'home',
    toneClass: 'tone-purple',
    topics: ['gia đình', 'nhà cửa', 'đồ chơi', 'quần áo', 'cơ thể', 'đồ bếp'],
  },
  {
    id: 'feast',
    title: 'Bàn Tiệc Sắc Màu',
    subtitle: 'Trái cây ngọt lành, món ngon, màu sắc và hình khối',
    icon: 'heart',
    toneClass: 'tone-amber',
    topics: ['trái cây', 'rau củ', 'thức ăn', 'đồ uống', 'màu sắc', 'hình khối'],
  },
  {
    id: 'social',
    title: 'Quảng Trường Giao Tiếp',
    subtitle: 'Lời chào lễ phép, trường lớp, phương tiện và hoạt động vui',
    icon: 'users',
    toneClass: 'tone-teal',
    topics: [
      'chào hỏi và lễ phép',
      'hành động',
      'cảm xúc',
      'trường học',
      'đồ dùng học tập',
      'phương tiện',
      'số đếm',
      'nghề nghiệp',
      'an toàn',
    ],
  },
] as const;

export const CONTENT_UNIT_LABELS: Record<ContentUnitType, string> = {
  WORD: 'Từ đơn',
  PHRASE: 'Cụm từ',
  SENTENCE: 'Câu giao tiếp ngắn',
};

export const CONTENT_UNIT_SHORT_LABELS: Record<ContentUnitType, string> = {
  WORD: 'Từ đơn',
  PHRASE: 'Cụm từ',
  SENTENCE: 'Câu ngắn',
};

export function formatSyllableConsistentUnitLabel(
  targetText: string | null | undefined,
  fallbackUnit?: ContentUnitType,
): string {
  const cleaned = normalizeVietnameseText(targetText ?? '').trim();
  const syllables = cleaned.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (syllables.length === 1) return 'Từ đơn';
  if (syllables.length === 2) return 'Từ 2 tiếng';
  if (syllables.length === 3 || syllables.length === 4) return 'Cụm từ';
  if (syllables.length >= 5) return 'Câu ngắn';
  return fallbackUnit ? CONTENT_UNIT_SHORT_LABELS[fallbackUnit] : 'Từ đơn';
}

const VIETNAMESE_TONE_COMBINING_MARKS_RX = /[\u0300\u0301\u0303\u0309\u0323]/gu;

const QUICK_TRY_INITIAL_CONTRAST_SETS: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['l', 'n']),
  new Set(['tr', 'ch']),
  new Set(['s', 'x']),
  new Set(['r', 'd', 'gi']),
];

const QUICK_TRY_CODA_CONTRAST_SETS: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['n', 'ng']),
  new Set(['t', 'c']),
  new Set(['m', 'p']),
];

function stripToneMarksKeepVowelQuality(syllable: string): string {
  return syllable
    .normalize('NFD')
    .replace(VIETNAMESE_TONE_COMBINING_MARKS_RX, '')
    .normalize('NFC');
}

function canonicalPhonemeInitial(asciiInitial: string): string {
  if (asciiInitial === 'c' || asciiInitial === 'k' || asciiInitial === 'q' || asciiInitial === 'qu') {
    return asciiInitial === 'q' || asciiInitial === 'qu' ? 'qu' : 'k';
  }
  if (asciiInitial === 'g' || asciiInitial === 'gh') return 'g';
  if (asciiInitial === 'ng' || asciiInitial === 'ngh') return 'ng';
  return asciiInitial;
}

function extractTonelessNfcRhyme(tonelessWord: string, asciiInitial: string): string {
  if (!asciiInitial) return tonelessWord;
  if (asciiInitial === 'd' && tonelessWord.startsWith('đ')) {
    return tonelessWord.slice(1);
  }
  if (asciiInitial === 'gi' && tonelessWord.startsWith('gi')) {
    const rest = tonelessWord.slice(2);
    return rest.length > 0 ? rest : 'i';
  }
  if ((asciiInitial === 'q' || asciiInitial === 'qu') && tonelessWord.startsWith('qu')) {
    return tonelessWord.slice(2);
  }
  return tonelessWord.slice(asciiInitial.length);
}

function splitTonelessRhymeNucleusAndCoda(
  rhyme: string,
): { nucleus: string; coda: string } | null {
  const match = rhyme.match(/^(.*?)(ng|nh|ch|n|m|p|t|c)$/u);
  if (!match || !match[1] || !match[2]) return null;
  return { nucleus: match[1], coda: match[2] };
}

export function hasQuickTryMinimalContrast(
  targetText?: string | null,
  minimalPairText?: string | null,
  phonologicalPair?: string | null,
): boolean {
  if (!targetText || !minimalPairText) return false;
  const cleanA = normalizeVietnameseText(targetText).toLocaleLowerCase('vi-VN').trim();
  const cleanB = normalizeVietnameseText(minimalPairText).toLocaleLowerCase('vi-VN').trim();
  if (!cleanA || !cleanB || cleanA === cleanB) return false;

  const pairTag = (phonologicalPair ?? '').trim().toLocaleLowerCase('vi-VN');
  if (pairTag === 'ng/ngh' || pairTag === 'c/k/q' || pairTag === 'g/gh') {
    return false;
  }

  const tokensA = cleanA.split(/\s+/).filter(Boolean);
  const tokensB = cleanB.split(/\s+/).filter(Boolean);
  if (tokensA.length === 0 || tokensB.length === 0 || tokensA.length > 3 || tokensB.length > 3) {
    return false;
  }

  const sylsA = tokensA.map(tok => ({
    ...analyzeVietnameseSyllable(tok),
    nfcToneless: stripToneMarksKeepVowelQuality(tok),
  }));
  const sylsB = tokensB.map(tok => ({
    ...analyzeVietnameseSyllable(tok),
    nfcToneless: stripToneMarksKeepVowelQuality(tok),
  }));
  if (!sylsA.every(s => s.valid) || !sylsB.every(s => s.valid)) {
    return false;
  }

  for (const sA of sylsA) {
    const iniA = canonicalPhonemeInitial(sA.initial);
    const rhymeA = extractTonelessNfcRhyme(sA.nfcToneless, sA.initial);
    for (const sB of sylsB) {
      if (sA.normalized === sB.normalized) continue;
      const iniB = canonicalPhonemeInitial(sB.initial);
      const rhymeB = extractTonelessNfcRhyme(sB.nfcToneless, sB.initial);

      // 1. Initial consonant contrast with identical toneless NFC rhyme & tone
      if (iniA !== iniB && rhymeA === rhymeB && sA.tone === sB.tone) {
        const validPair = QUICK_TRY_INITIAL_CONTRAST_SETS.some(
          set => set.has(sA.initial) && set.has(sB.initial) && sA.initial !== sB.initial,
        );
        if (validPair) {
          if (!pairTag) return true;
          if (pairTag === 'l/n' && ['l', 'n'].includes(sA.initial) && ['l', 'n'].includes(sB.initial)) {
            return true;
          }
          if (pairTag === 'tr/ch' && ['tr', 'ch'].includes(sA.initial) && ['tr', 'ch'].includes(sB.initial)) {
            return true;
          }
          if (pairTag === 's/x' && ['s', 'x'].includes(sA.initial) && ['s', 'x'].includes(sB.initial)) {
            return true;
          }
          if (pairTag === 'r/d/gi' && ['r', 'd', 'gi'].includes(sA.initial) && ['r', 'd', 'gi'].includes(sB.initial)) {
            return true;
          }
        }
      }

      // 2. Tone contrast (hỏi/ngã) with identical initial & toneless NFC rhyme
      if (iniA === iniB && rhymeA === rhymeB && sA.tone !== sB.tone) {
        const tones = new Set<string>([sA.tone, sB.tone]);
        const isHoiNga =
          (tones.has('hỏi') || tones.has('hoi')) && (tones.has('ngã') || tones.has('nga'));
        if (isHoiNga && (!pairTag || pairTag === 'hỏi/ngã')) {
          return true;
        }
      }

      // 3. Nuclear+coda contrast (-n/-ng, -t/-c, -m/-p) with identical initial, nuclear vowel & tone
      if (iniA === iniB && sA.tone === sB.tone && rhymeA !== rhymeB) {
        const partA = splitTonelessRhymeNucleusAndCoda(rhymeA);
        const partB = splitTonelessRhymeNucleusAndCoda(rhymeB);
        if (
          partA &&
          partB &&
          partA.nucleus === partB.nucleus &&
          partA.coda !== partB.coda &&
          QUICK_TRY_CODA_CONTRAST_SETS.some(set => set.has(partA.coda) && set.has(partB.coda))
        ) {
          if (!pairTag || ['n/ng', 't/c', 'm/p'].includes(pairTag)) {
            return true;
          }
        }
      }
    }
  }

  return false;
}

export const INTERACTION_MODE_LABELS: Record<InteractionModeType, string> = {
  LISTEN_REPEAT: 'Nghe & nhắc lại',
  PICTURE_NAMING: 'Gọi tên tranh',
  CHOICE_SPEAK: 'Chọn từ nói',
};

export const APPROVAL_TIER_LABELS: Record<string, string> = {
  DRAFT: 'Bản nháp',
  VALIDATED: 'Đã kiểm kỹ thuật',
  SAMPLED: 'Duyệt theo mẫu',
  SAMPLE_PREAPPROVED: 'Duyệt theo mẫu',
  REVIEWED: 'Đã duyệt',
  HUMAN_APPROVED: 'Đã duyệt thủ công',
  MANUAL: 'Đã duyệt thủ công',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Cần chỉnh sửa',
  PENDING_HUMAN_SAMPLE: 'Đang chờ duyệt',
  DISABLED: 'Đã lưu trữ',
};

export const CONTENT_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Bản nháp',
  VALIDATED: 'Đã kiểm kỹ thuật',
  REVIEWED: 'Đã duyệt',
  SAMPLED: 'Duyệt theo mẫu',
  APPROVED: 'Đã duyệt',
  ARCHIVED: 'Đã lưu trữ',
  REJECTED: 'Cần chỉnh sửa',
  PENDING: 'Đang chờ duyệt',
  DISABLED: 'Đã lưu trữ',
  PASSED: 'Đã duyệt',
};

export function formatInteractionModeVi(mode: string | null | undefined): string {
  if (!mode) return 'Luyện nói';
  if (mode === 'PICTURE_NAMING') return 'Nhìn hình gọi tên';
  if (mode === 'LISTEN_REPEAT') return 'Nghe và nhắc lại';
  if (mode === 'CHOICE_SPEAK') return 'Chọn rồi nói';
  return INTERACTION_MODE_LABELS[mode as InteractionModeType] ?? 'Luyện nói';
}

export function formatApprovalTierVi(tier: string | null | undefined): string {
  if (!tier) return 'Chưa phân loại';
  return APPROVAL_TIER_LABELS[tier] ?? 'Đã kiểm kỹ thuật';
}

export function formatContentStatusVi(status: string | null | undefined): string {
  if (!status) return 'Đang chờ duyệt';
  return CONTENT_STATUS_LABELS[status] ?? 'Đang chờ duyệt';
}

export const TONE_VIETNAMESE_LABELS: Record<VietnameseTone, string> = {
  ngang: 'Thanh ngang',
  huyền: 'Thanh huyền',
  sắc: 'Thanh sắc',
  hỏi: 'Thanh hỏi',
  ngã: 'Thanh ngã',
  nặng: 'Thanh nặng',
};

const TOPIC_KEYWORD_RULES: ReadonlyArray<{ topic: ContentTopic; keywords: readonly string[] }> = [
  {
    topic: 'chào hỏi và lễ phép',
    keywords: [
      'xin chao',
      'cam on',
      'tam biet',
      'xin loi',
      'da vang',
      'chuc ngu ngon',
      'vang a',
      'loi chao',
      'chao co',
      'chao ba',
      'chao me',
      'chao bo',
      'ton trong',
    ],
  },
  {
    topic: 'gia đình',
    keywords: ['bo me', 'ong ba', 'anh chi', 'em be', 'me oi', 'bo oi', 'gia dinh', 'ba ngoai', 'ong noi', 'khon lon'],
  },
  {
    topic: 'cá và biển',
    keywords: [
      'con ca',
      'ca heo',
      'ca voi',
      'ca chep',
      'ca kiem',
      'con cua',
      'cang cua',
      'con tom',
      'tom tuoi',
      'con rua',
      'rua bien',
      'bien xanh',
      'cat bien',
      'bai bien',
      'bo bien',
      'song bien',
      'sao bien',
      'san ho',
      'rong bien',
      'ngoc trai',
      'con muc',
      'bach tuoc',
    ],
  },
  {
    topic: 'côn trùng',
    keywords: ['con ong', 'ong mat', 'con buom', 'con kien', 'dan kien', 'chuon chuon', 'con chuon', 'bo rua', 'dom dom', 'de men'],
  },
  {
    topic: 'chim',
    keywords: ['con chim', 'chim se', 'chim en', 'chim cut', 'chao mao', 'bo cau', 'chim cu', 'con cong', 'chim canh cut', 'dai bang', 'con nhan'],
  },
  {
    topic: 'con vật',
    keywords: [
      'con meo',
      'con cho',
      'con ga',
      'dan ga',
      'con vit',
      'con tho',
      'con voi',
      'con khi',
      'con ho',
      'con bo',
      'con lon',
      'con ngua',
      'con cuu',
      'con huou',
      'con trau',
      'con tran',
      'con ngong',
      'chu nghe',
      'con gau',
      'su tu',
    ],
  },
  {
    topic: 'trái cây',
    keywords: [
      'qua tao',
      'qua chuoi',
      'qua cam',
      'qua xoai',
      'dua hau',
      'qua nho',
      'dau tay',
      'qua le',
      'qua na',
      'du du',
      'qua buoi',
      'mui buoi',
      'qua khe',
      'qua quyt',
      'qua chanh',
      'qua dua',
      'qua dao',
      'hot mit',
      'qua ngot',
    ],
  },
  {
    topic: 'rau củ',
    keywords: ['ca rot', 'ca chua', 'bi do', 'khoai tay', 'khoai lang', 'bap ngo', 'nuong ngo', 'rau xanh', 'dua leo', 'bong cai', 'bap cai', 'cay nam', 'cu sa', 'cu gung'],
  },
  {
    topic: 'đồ uống',
    keywords: ['coc sua', 'hop sua', 'ly nuoc', 'nuoc cam', 'uong sua', 'uong nuoc', 'khat nuoc', 'sinh to'],
  },
  {
    topic: 'thức ăn',
    keywords: [
      'bat com',
      'banh mi',
      'lat banh',
      'to pho',
      'bat pho',
      'qua trung',
      'trung ga',
      'vo trung',
      'bat chao',
      'chao ga',
      'chao ca',
      'banh bao',
      'banh cuon',
      'banh ran',
      'xoi gac',
      'xoi nep',
      'keo lac',
      'bun rieu',
      'bun cha',
      'mien tron',
      'luon dong',
      'an com',
    ],
  },
  {
    topic: 'thời tiết',
    keywords: ['dam may', 'con mua', 'mua roi', 'cau vong', 'gio mat', 'bau troi', 'tia chop', 'suong mu', 'giot suong', 'bat nang', 'bao bien', 'tuyet roi'],
  },
  {
    topic: 'thiên nhiên',
    keywords: [
      'mat troi',
      'ngoi sao',
      'mat trang',
      'vang trang',
      'bong hoa',
      'hoa sen',
      'dam sen',
      'gio lan',
      'hoa lan',
      'cai cay',
      'mam cay',
      're cay',
      'chiec la',
      'ngon co',
      'bai co',
      'tham co',
      'dam co',
      'ban lang',
      'ban nho',
      'lang que',
      'bui tre',
      'cay tre',
      'lat tre',
      'trong lua',
      'canh dong',
      'dong lua',
      'bun non',
      'ngon nui',
      'dong song',
      'thac nuoc',
      'dong suoi',
      'suoi reo',
      'bia rung',
    ],
  },
  {
    topic: 'mùa và lễ Tết',
    keywords: ['den long', 'banh chung', 'mua xuan', 'mua he', 'trung thu', 'hoa dao', 'hoa mai', 'ngu qua', 'hop qua'],
  },
  {
    topic: 'phương tiện',
    keywords: ['xe dap', 'o to', 'xe buyt', 'tau hoa', 'may bay', 'con thuyen', 'thuyen buom', 'xe may', 'tau thuy'],
  },
  {
    topic: 'đồ dùng học tập',
    keywords: ['quyen sach', 'tu sach', 'dat sach', 'but chi', 'cap sach', 'thuoc ke', 'ke vach', 'cuc tay', 'cuc gom', 'quyen vo', 'but mau', 'luoi keo', 'ngan ban'],
  },
  {
    topic: 'trường học',
    keywords: ['lop hoc', 'ngoi truong', 'san truong', 'bang den', 'bang phan', 'ban hoc', 'di hoc', 'co giao', 'hom thu', 'nhip trong'],
  },
  {
    topic: 'đồ chơi',
    keywords: ['qua bong', 'gau bong', 'bup be', 'chong chong', 'xep hinh', 'con quay', 'canh dieu', 'ngua go', 'ken dong', 'tieng sao', 'banh da'],
  },
  {
    topic: 'quần áo',
    keywords: ['non la', 'cai ao', 'co ao', 'ao dai', 'ao len', 'cai quan', 'quan ngan', 'cai mu', 'doi giay', 'doi tat', 'khan quang', 'khan len', 'ao khoac', 'cai vay', 'kep toc'],
  },
  {
    topic: 'cơ thể',
    keywords: ['doi mat', 'chop mat', 'ban tay', 'ban chan', 'cai mui', 'ngat mui', 'doi tai', 'cai co', 'tran cao', 'nu cuoi', 'ham rang', 'mai toc'],
  },
  {
    topic: 'đồ bếp',
    keywords: ['cai bat', 'bat canh', 'cai thia', 'muong go', 'cai coc', 'cai dia', 'cai noi', 'am nuoc', 'nuoc soi', 'do nuoc', 'doi dua', 'than cui', 'ra gao', 'ray bot'],
  },
  {
    topic: 'nhà cửa',
    keywords: ['ngoi nha', 'cot nha', 'cua so', 'canh cua', 'mo cua', 'mo cong', 'hang rao', 'cai ban', 'den ban', 'ngon den', 'tat den', 'cai ghe', 'cai giuong', 'cai den', 'chiec goi', 'dong ho', 'ke sach', 'ruong go'],
  },
  {
    topic: 'màu sắc',
    keywords: ['mau do', 'mau vang', 'cuc vang', 'mau xanh', 'mau hong', 'mau tim', 'mau cam', 'mau trang', 'mau sac'],
  },
  {
    topic: 'hình khối',
    keywords: ['hinh tron', 'hinh vuong', 'tam giac', 'chu nhat', 'trai tim'],
  },
  {
    topic: 'số đếm',
    keywords: ['so mot', 'so hai', 'so ba', 'so bon', 'so nam', 'so le', 'mot nua', 'tam qua', 'hai lam', 'bon lam', 'mot hai', 'dem so'],
  },
  {
    topic: 'cảm xúc',
    keywords: ['vui ve', 'hanh phuc', 'yeu thuong', 'binh tinh', 'tinh tao', 'hao hung', 'dam am', 'tot dep'],
  },
  {
    topic: 'an toàn',
    keywords: ['mu bao hiem', 'den giao thong', 'via he', 'rua tay', 'an toan'],
  },
  {
    topic: 'nghề nghiệp',
    keywords: ['linh cuu hoa', 'nong dan', 'ngu dan', 'dau bep', 'phi cong', 'ky su', 'han sat', 'buon ban'],
  },
  {
    topic: 'thời gian',
    keywords: ['buoi sang', 'buoi trua', 'buoi toi', 'hom nay', 'ngay mai', 'giac ngu', 'ky nghi'],
  },
  {
    topic: 'vị trí và phương hướng',
    keywords: ['ben tren', 'ben duoi', 'ben trong', 'ben ngoai', 'phia truoc', 'nga tu', 'nga ba', 'cay cau', 'con kenh'],
  },
  {
    topic: 'hành động',
    keywords: ['doc sach', 'tuoi cay', 'vo tay', 'chay bo', 'hat vang', 'tien buoc', 'bat nhay', 'cam trai', 'ra san', 're bong', 'danh rang', 'di ngu', 'nga lung'],
  },
];

const EXACT_TARGET_TOPIC_OVERRIDES: Readonly<Record<string, ContentTopic>> = {
  'ngon co': 'thiên nhiên',
  'bai co': 'thiên nhiên',
  'tham co': 'thiên nhiên',
  'dam co': 'thiên nhiên',
  'ban lang': 'thiên nhiên',
  'ban nho': 'thiên nhiên',
  'bui tre': 'thiên nhiên',
  'trong lua': 'thiên nhiên',
  'gio lan': 'thiên nhiên',
  'bun non': 'thiên nhiên',
  'hoa sen': 'thiên nhiên',
  'thac nuoc': 'thiên nhiên',
  'dong suoi': 'thiên nhiên',
  'canh dong': 'thiên nhiên',
  'non la': 'quần áo',
  'qua buoi': 'trái cây',
  'mui buoi': 'trái cây',
  'qua khe': 'trái cây',
  'banh cuon': 'thức ăn',
  'xoi gac': 'thức ăn',
  'keo lac': 'thức ăn',
  'vi ngot': 'thức ăn',
  'cat bien': 'cá và biển',
  'sao bien': 'cá và biển',
  'san ho': 'cá và biển',
  'rua bien': 'cá và biển',
  'nga lung': 'hành động',
  'nhip trong': 'trường học',
  'cuc gom': 'đồ dùng học tập',
  'muong go': 'đồ bếp',
  'banh da': 'đồ chơi',
};

function normalizeAsciiWords(raw: string): string {
  return stripVietnameseDiacritics(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function matchTopicRulesByWordBoundary(normalizedText: string): ContentTopic | null {
  if (!normalizedText) return null;
  const paddedHaystack = ` ${normalizedText} `;
  for (const rule of TOPIC_KEYWORD_RULES) {
    if (rule.keywords.some(kw => paddedHaystack.includes(` ${kw.trim()} `))) {
      return rule.topic;
    }
  }
  return null;
}

export function isCanonicalTopic(value: unknown): value is ContentTopic {
  return typeof value === 'string' && (CONTENT_TOPICS_30 as readonly string[]).includes(value);
}

export function inferExerciseTopicKey(exercise: {
  title: string;
  targetText: string;
  topic?: string | null;
  promptImage?: string | null;
}): ContentTopic {
  const normalizedTarget = normalizeAsciiWords(exercise.targetText);
  const exactTargetOverride = normalizedTarget
    ? EXACT_TARGET_TOPIC_OVERRIDES[normalizedTarget]
    : undefined;
  if (exactTargetOverride) {
    return exactTargetOverride;
  }

  if (isCanonicalTopic(exercise.topic)) {
    return exercise.topic;
  }

  const textMatched = matchTopicRulesByWordBoundary(
    normalizeAsciiWords(`${exercise.targetText} ${exercise.title}`),
  );
  if (textMatched) {
    return textMatched;
  }

  const imageMatched = matchTopicRulesByWordBoundary(
    normalizeAsciiWords(exercise.promptImage ?? ''),
  );
  if (imageMatched) {
    return imageMatched;
  }

  return 'thiên nhiên';
}

export function getExerciseTopicMeta(exercise: {
  title: string;
  targetText: string;
  topic?: string | null;
  promptImage?: string | null;
}): VoiceTopicMeta {
  return VOICE_TOPIC_CATALOG[inferExerciseTopicKey(exercise)];
}

export function normalizeVietnameseSearchQuery(input: string): {
  nfcLower: string;
  asciiLower: string;
} {
  const trimmed = input.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
  const asciiLower = stripVietnameseDiacritics(trimmed)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { nfcLower: trimmed, asciiLower };
}

export function matchesVietnameseVoiceSearch(
  exercise: {
    title: string;
    targetText: string;
    interactionMode: InteractionModeType;
    topic?: string | null;
    promptImage?: string | null;
  },
  rawQuery: string,
  options?: { allowPictureNamingTarget?: boolean },
): boolean {
  const { nfcLower, asciiLower } = normalizeVietnameseSearchQuery(rawQuery);
  if (!nfcLower && !asciiLower) return true;

  const topicMeta = getExerciseTopicMeta(exercise);
  const searchableParts = [topicMeta.label, topicMeta.key, topicMeta.summary];

  if (exercise.interactionMode !== 'PICTURE_NAMING' || options?.allowPictureNamingTarget) {
    searchableParts.push(exercise.targetText, exercise.title);
  } else {
    searchableParts.push('hình đố vui gọi tên qua tranh');
  }

  const combinedNfc = searchableParts.join(' ').normalize('NFC').toLowerCase();
  if (nfcLower && combinedNfc.includes(nfcLower)) return true;

  const combinedAscii = stripVietnameseDiacritics(combinedNfc)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ');
  return Boolean(asciiLower && combinedAscii.includes(asciiLower));
}

export interface FriendlyPhoneticSummary {
  syllableCount: number;
  toneLabels: string[];
  initials: string[];
  rhymes: string[];
  syllables: Array<{
    text: string;
    initialLabel: string;
    rhymeLabel: string;
    toneLabel: string;
  }>;
}

export function describeVietnamesePhonetics(text: string): FriendlyPhoneticSummary {
  const analysis = analyzeVietnameseText(text);
  const uniqueToneLabels = Array.from(
    new Set(analysis.tones.map(tone => TONE_VIETNAMESE_LABELS[tone] ?? 'Thanh ngang')),
  );
  const uniqueInitials = Array.from(
    new Set(analysis.initials.map(init => (init ? `Âm đầu ${init}-` : 'Khuyết âm đầu'))),
  );
  const uniqueRhymes = Array.from(
    new Set(analysis.rhymes.filter(Boolean).map(rhyme => `Vần -${rhyme}`)),
  );

  return {
    syllableCount: analysis.syllableCount,
    toneLabels: uniqueToneLabels,
    initials: uniqueInitials,
    rhymes: uniqueRhymes,
    syllables: analysis.syllables.map(item => ({
      text: item.normalized,
      initialLabel: item.initial ? `${item.initial}-` : 'Ø',
      rhymeLabel: item.rhyme ? `-${item.rhyme}` : '—',
      toneLabel: TONE_VIETNAMESE_LABELS[item.tone] ?? 'Thanh ngang',
    })),
  };
}

const SMART_TOPIC_ALIASES: ReadonlyArray<{ topic: ContentTopic; aliases: readonly string[] }> = [
  { topic: 'thức ăn', aliases: ['do an', 'mon an', 'bua an'] },
  { topic: 'đồ uống', aliases: ['thuc uong', 'nuoc uong'] },
  { topic: 'trái cây', aliases: ['hoa qua', 'qua ngot'] },
  { topic: 'con vật', aliases: ['dong vat', 'thu cung', 'thu nuoi'] },
  { topic: 'quần áo', aliases: ['trang phuc', 'ao quan'] },
  { topic: 'gia đình', aliases: ['nguoi than'] },
  { topic: 'đồ dùng học tập', aliases: ['sach vo', 'dung cu hoc tap'] },
  { topic: 'phương tiện', aliases: ['xe co', 'giao thong'] },
  { topic: 'chào hỏi và lễ phép', aliases: ['le phep', 'chao hoi'] },
];

export const AI_TOPIC_CODE_TO_VI: Record<string, ContentTopic> = {
  animal: 'con vật',
  insect: 'côn trùng',
  bird: 'chim',
  sea: 'cá và biển',
  fruit: 'trái cây',
  vegetable: 'rau củ',
  food: 'thức ăn',
  drink: 'đồ uống',
  color: 'màu sắc',
  shape: 'hình khối',
  number: 'số đếm',
  family: 'gia đình',
  body: 'cơ thể',
  clothing: 'quần áo',
  'school-supply': 'đồ dùng học tập',
  toy: 'đồ chơi',
  house: 'nhà cửa',
  kitchen: 'đồ bếp',
  vehicle: 'phương tiện',
  weather: 'thời tiết',
  nature: 'thiên nhiên',
  festival: 'mùa và lễ Tết',
  emotion: 'cảm xúc',
  action: 'hành động',
  job: 'nghề nghiệp',
  school: 'trường học',
  direction: 'vị trí và phương hướng',
  time: 'thời gian',
  greeting: 'chào hỏi và lễ phép',
  safety: 'an toàn',
};

export function resolveCanonicalTopicFromAi(raw: string | null | undefined): ContentTopic | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isCanonicalTopic(trimmed)) return trimmed;
  const byCode = AI_TOPIC_CODE_TO_VI[trimmed.toLowerCase()];
  if (byCode) return byCode;
  const ascii = stripVietnameseDiacritics(trimmed).toLowerCase();
  for (const t of CONTENT_TOPICS_30) {
    if (stripVietnameseDiacritics(t).toLowerCase() === ascii) return t;
  }
  return null;
}

export interface SmartLibraryFilterSuggestion {
  topic: ContentTopic | null;
  contentUnit: ContentUnitType | null;
  pairGroup: PhonologicalPairGroup | 'n/ng' | 't/c' | 'm/p' | null;
  stage?:
    | 'STAGE_1_ARTICULATION'
    | 'STAGE_2_SYLLABLE_TONE'
    | 'STAGE_3_WORD_POSITION'
    | 'STAGE_4_PHRASE_CARRIER'
    | 'STAGE_5_DIALOGUE_STORY'
    | null;
  explanation: string;
}

export function inferSmartLibraryFiltersLocal(query: string): SmartLibraryFilterSuggestion {
  const { nfcLower, asciiLower } = normalizeVietnameseSearchQuery(query);
  if (!asciiLower && !nfcLower) {
    return {
      topic: null,
      contentUnit: null,
      pairGroup: null,
      stage: null,
      explanation: 'Hãy nhập từ khóa mô tả chủ đề, bậc học, độ dài từ hoặc cặp âm để phân tích bộ lọc.',
    };
  }

  const hasAccentedBody = /(?:^|\s)cơ thể(?:\s|$|[,.!?;:])/.test(nfcLower);
  const suppressCoThePhrase =
    !hasAccentedBody &&
    (nfcLower !== asciiLower ||
      /(?:\btim\b.*\bco the\b|\bco the\s+(?:luyen|hoc|tap|doc|noi|dung|nghe|xem|mo)\b|\blam sao co the\b)/.test(
        asciiLower,
      ));

  let matchedTopic: ContentTopic | null = null;
  for (const topicKey of CONTENT_TOPICS_30) {
    const keyAscii = stripVietnameseDiacritics(topicKey).toLowerCase();
    if (keyAscii === 'co the') {
      if (hasAccentedBody) {
        matchedTopic = topicKey;
        break;
      }
      if (suppressCoThePhrase) {
        continue;
      }
    }
    const labelAscii = stripVietnameseDiacritics(VOICE_TOPIC_CATALOG[topicKey].label).toLowerCase();
    if (
      (keyAscii && asciiLower.includes(keyAscii)) ||
      (labelAscii && asciiLower.includes(labelAscii))
    ) {
      matchedTopic = topicKey;
      break;
    }
  }
  if (!matchedTopic) {
    for (const rule of SMART_TOPIC_ALIASES) {
      if (rule.aliases.some(alias => asciiLower.includes(alias))) {
        matchedTopic = rule.topic;
        break;
      }
    }
  }
  if (!matchedTopic) {
    matchedTopic = matchTopicRulesByWordBoundary(asciiLower);
  }

  const normalizedSyllableWords = asciiLower
    .replace(/\bmot\s+(?=am tiet|tieng\b)/g, '1 ')
    .replace(/\bhai\s+(?=am tiet|tieng\b)/g, '2 ')
    .replace(/\bba\s+(?=am tiet|tieng\b)/g, '3 ')
    .replace(/\b(?:bon|tu)\s+(?=am tiet|tieng\b)/g, '4 ')
    .replace(/\bnam\s+(?=am tiet|tieng\b)/g, '5 ');

  let contentUnit: ContentUnitType | null = null;
  if (/(?:tu don|tu ngan|\b1\s*(?:am tiet|tieng)\b|\b2\s*(?:am tiet|tieng)\b|\bword\b)/.test(normalizedSyllableWords) && !/(?:cum|cau)/.test(asciiLower)) {
    contentUnit = 'WORD';
  } else if (/(?:cum tu|cum danh tu|cum 2-4 tieng|\b[34]\s*(?:am tiet|tieng)\b|\bphrase\b)/.test(normalizedSyllableWords) && !/\bcau\b/.test(asciiLower)) {
    contentUnit = 'PHRASE';
  } else if (/(?:cau ngan|cau giao tiep|cau dai|luyen cau|\b[5-9]\s*(?:am tiet|tieng)\b|\bsentence\b)/.test(normalizedSyllableWords)) {
    contentUnit = 'SENTENCE';
  }

  let pairGroup: SmartLibraryFilterSuggestion['pairGroup'] = null;
  const padded = ` ${asciiLower} `;
  const isMetaInitialQuestion =
    /\b(?:âm đầu|am dau)\s+(?:là\s+gì|la\s+gi|gì|nào|nao)\b/u.test(nfcLower) ||
    /\bam dau\s+(?:la\s+gi|gi|nao)\b/.test(padded);
  if (!isMetaInitialQuestion) {
    if (
      /(?:-\s*n\s*\/\s*-?\s*ng|\bn\s*\/\s*ng\b)/.test(nfcLower) ||
      /(?:\bam cuoi(?:\s+la)?\s+-?(?:n|ng)\b|\b-n\s+va\s+-ng\b)/.test(padded)
    ) {
      pairGroup = 'n/ng';
    } else if (
      /(?:-\s*t\s*\/\s*-?\s*c|\bt\s*\/\s*c\b)/.test(nfcLower) ||
      /(?:\bam cuoi(?:\s+la)?\s+-?(?:t|c)\b|\b-t\s+va\s+-c\b)/.test(padded)
    ) {
      pairGroup = 't/c';
    } else if (
      /(?:-\s*m\s*\/\s*-?\s*p|\bm\s*\/\s*p\b)/.test(nfcLower) ||
      /(?:\bam cuoi(?:\s+la)?\s+-?(?:m|p)\b|\b-m\s+va\s+-p\b)/.test(padded)
    ) {
      pairGroup = 'm/p';
    } else if (/(?:\bl\s+n\b|\bl\s+va\s+n\b|\bam dau(?:\s+la)?\s+(?:l|n)\b)/.test(padded) || /\bl\s*\/\s*n\b/.test(nfcLower)) {
      pairGroup = 'l/n';
    } else if (/(?:\btr\s+ch\b|\btr\s+va\s+ch\b|\bam dau(?:\s+la)?\s+(?:tr|ch)\b)/.test(padded) || /\btr\s*\/\s*ch\b/.test(nfcLower)) {
      pairGroup = 'tr/ch';
    } else if (/(?:\bs\s+x\b|\bs\s+va\s+x\b|\bam dau(?:\s+la)?\s+(?:s|x)\b)/.test(padded) || /\bs\s*\/\s*x\b/.test(nfcLower)) {
      pairGroup = 's/x';
    } else if (/(?:\br\s+d(?:\s+gi)?\b|\br\s+va\s+d\b|\bam dau(?:\s+la)?\s+(?:r|d|gi)\b)/.test(padded) || /\br\s*\/\s*d(?:\s*\/\s*gi)?\b/.test(nfcLower)) {
      pairGroup = 'r/d/gi';
    } else if (/(?:\bng\s+ngh\b|\bam dau(?:\s+la)?\s+(?:ng|ngh)\b)/.test(padded) || /\bng\s*\/\s*ngh\b/.test(nfcLower)) {
      pairGroup = 'ng/ngh';
    } else if (
      /(?:\bc\s+k(?:\s+qu?)?\b|\bc\s+va\s+k(?:\s+va\s+qu?)?\b|\bam dau(?:\s+la)?\s+(?:c|k|qu?)\b)/.test(padded) ||
      /\bc\s*\/\s*k(?:\s*\/\s*qu?)?\b/.test(nfcLower)
    ) {
      pairGroup = 'c/k/q';
    } else if (/(?:\bhoi\s+nga\b|\bthanh hoi\b|\bthanh nga\b|\bdau hoi\b|\bdau nga\b)/.test(padded) || /\bhỏi\s*\/\s*ngã\b/.test(nfcLower)) {
      pairGroup = 'hỏi/ngã';
    }
  }

  let stage: SmartLibraryFilterSuggestion['stage'] = null;
  if (/(?:\bbac\s*1\b|\bstage\s*1\b|\bkhau\s+hinh\b|\bam\s+vi\b)/.test(padded)) {
    stage = 'STAGE_1_ARTICULATION';
  } else if (/(?:\bbac\s*2\b|\bstage\s*2\b|\bcap\s+toi\s+thieu\b|\bdanh\s+van\b|\b6\s*thanh\b|\bsau\s+thanh\b)/.test(padded)) {
    stage = 'STAGE_2_SYLLABLE_TONE';
  } else if (/(?:\bbac\s*3\b|\bstage\s*3\b|\btu\s+ghep\b|\btu\s+lay\b|\bda\s+vi\s+tri\b)/.test(padded)) {
    stage = 'STAGE_3_WORD_POSITION';
  } else if (/(?:\bbac\s*4\b|\bstage\s*4\b|\bcau\s+noi\s+hoi\b|\bcau\s+khung\b|\bcum\s+cau\b)/.test(padded)) {
    stage = 'STAGE_4_PHRASE_CARRIER';
  } else if (/(?:\bbac\s*5\b|\bstage\s*5\b|\bhoi\s+thoai\b|\bke\s+chuyen\b|\btruyen\s+ke\b|\bdoi\s+thoai\b)/.test(padded)) {
    stage = 'STAGE_5_DIALOGUE_STORY';
  }

  const parts: string[] = [];
  if (stage) {
    const stageNum = stage.slice(6, 7);
    parts.push(`Bậc ${stageNum}`);
  }
  if (matchedTopic) parts.push(`Chủ đề: ${VOICE_TOPIC_CATALOG[matchedTopic].label}`);
  if (contentUnit) parts.push(`Đơn vị: ${CONTENT_UNIT_LABELS[contentUnit]}`);
  if (pairGroup) parts.push(`Cặp âm: ${pairGroup}`);

  return {
    topic: matchedTopic,
    contentUnit,
    pairGroup,
    stage,
    explanation:
      parts.length > 0
        ? `Đã áp dụng nhanh: ${parts.join(' · ')}.`
        : `Giữ tìm kiếm theo từ khóa “${query.trim()}”.`,
  };
}
