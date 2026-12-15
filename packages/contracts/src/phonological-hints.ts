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
export type CodaFocusPair = '-n / -ng' | '-t / -c' | '-m / -p' | '-nh / -ch';
export type ConsonantCoda = 'n' | 'ng' | 't' | 'c' | 'm' | 'p' | 'nh' | 'ch';
export type CheckedStopCoda = 'p' | 't' | 'c' | 'ch';
export type ToneFocusPair = 'thanh hỏi / thanh ngã' | 'thanh sắc / thanh nặng';
export type CompanionDialectMode =
  | 'STANDARD_SCHOOL'
  | 'NORTH_HOME'
  | 'CENTRAL_HOME'
  | 'SOUTH_HOME';
export type CompanionLearnerProfile = 'NORTH_STANDARD' | 'ETHNIC_MINORITY';

export interface BuildPhonologicalHintInput {
  targetText: string;
  acceptedAnswers?: readonly string[];
  observedTranscript?: string | null;
  audience?: PhonologicalHintAudience | string;
  dialectMode?: CompanionDialectMode | string | null;
  learnerProfile?: CompanionLearnerProfile | string | null;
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

export interface CodaFocusHint {
  pair: CodaFocusPair;
  index: number;
  syllable: string;
  coda: ConsonantCoda;
  observedCoda?: string;
  tip: string;
}

export interface ToneFocusHint {
  pair: ToneFocusPair;
  index: number;
  syllable: string;
  tone: 'hỏi' | 'ngã' | 'sắc' | 'nặng';
  coda?: CheckedStopCoda;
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
  dialectMode: string | null;
  learnerProfile: string | null;
  dialectGuidance: string | null;
  learnerProfileGuidance: string | null;
  syllables: PhonologicalSyllableBreakdown[];
  consonantFocuses: ConsonantFocusHint[];
  codaFocuses: CodaFocusHint[];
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

const CHECKED_TONE_FOCUS_TIPS: Readonly<Record<'sắc' | 'nặng', string>> = {
  sắc: "Ở tiếng khép âm cuối '-p / -t / -c / -ch', thanh sắc đi lên cao gọn và khép miệng dứt khoát ngay cuối tiếng; người lớn có thể nghe mẫu 0.8x rồi vỗ nhịp tay nhẹ lên cao cùng bé.",
  nặng: "Ở tiếng khép âm cuối '-p / -t / -c / -ch', thanh nặng hạ trầm ngắn và khép gọn âm cuối ngay sau nguyên âm; người lớn làm mẫu chậm rãi để bé cảm nhận độ trầm ấm.",
};

const RHYME_NUCLEUS_CODA_RE = /^([aăâeêioôơuưy]{1,3})(ch|ng|nh|c|m|n|p|t|)$/u;
const BACK_ROUNDED_NUCLEI: ReadonlySet<string> = new Set(['o', 'ô', 'u', 'uô', 'oo']);
const CHECKED_STOP_CODA_SET: ReadonlySet<string> = new Set(['p', 't', 'c', 'ch']);

interface CodaPairRule {
  pair: CodaFocusPair;
  codas: ReadonlySet<ConsonantCoda>;
  tipsByCoda: Readonly<Record<string, string>>;
  backRoundedTipsByCoda?: Readonly<Record<string, string>>;
}

const CODA_FOCUS_RULES: readonly CodaPairRule[] = [
  {
    pair: '-n / -ng',
    codas: new Set<ConsonantCoda>(['n', 'ng']),
    tipsByCoda: {
      n: "Âm cuối '-n' khép nhẹ đầu lưỡi chạm vòm lợi trên và ngân êm qua mũi ở cuối tiếng; người lớn có thể nghe mẫu 0.8x rồi giữ nhịp cuối chậm cùng bé.",
      ng: "Âm cuối '-ng' nâng nhẹ cuống lưỡi về phía vòm mềm trong khi đầu lưỡi hạ thư giãn dưới răng dưới, để tiếng ngân vang nhẹ qua mũi.",
    },
    backRoundedTipsByCoda: {
      n: "Với vần '-on / -ôn / -un', cuối tiếng đưa đầu lưỡi chạm nhẹ vòm lợi trên và giữ môi mở tự nhiên, không khép tròn phồng hai má như '-ong / -ông / -ung'.",
      ng: "Với vần lưng tròn môi '-ong / -ông / -ung', cuối tiếng nâng cuống lưỡi chạm vòm mềm đồng thời hai môi khép tròn nhẹ (phồng nhẹ má), không chạm đầu lưỡi lên lợi như '-on / -ôn / -un'.",
    },
  },
  {
    pair: '-t / -c',
    codas: new Set<ConsonantCoda>(['t', 'c']),
    tipsByCoda: {
      t: "Âm cuối '-t' đưa đầu lưỡi chạm gọn lên vòm lợi trên rồi dứt hơi dứt khoát, không bật hơi gió ra ngoài sau khi khép.",
      c: "Âm cuối '-c' nâng gọn cuống lưỡi chạm vòm mềm rồi dứt hơi nhẹ nhàng, đầu lưỡi giữ thấp tự nhiên; thử nghe mẫu 0.8x cùng bé.",
    },
    backRoundedTipsByCoda: {
      t: "Với vần '-ot / -ôt / -ut', cuối tiếng chạm gọn đầu lưỡi lên vòm lợi trên rồi dứt hơi nhanh, giữ môi thư giãn không khép tròn phồng má như '-oc / -ôc / -uc'.",
      c: "Với vần khép tròn môi '-oc / -ôc / -uc', cuối tiếng nâng cuống lưỡi khép gọn ở vòm mềm kèm hai môi khép tròn nhẹ, dứt hơi gọn không bật gió.",
    },
  },
  {
    pair: '-m / -p',
    codas: new Set<ConsonantCoda>(['m', 'p']),
    tipsByCoda: {
      m: "Âm cuối '-m' khép hai môi chạm nhẹ vào nhau và ngân êm qua mũi một nhịp ngắn ở cuối tiếng; bé có thể nhìn môi người lớn làm mẫu chậm.",
      p: "Âm cuối '-p' khép gọn hai môi chạm nhau và giữ hơi lại ngay cuối tiếng, không bật hơi mở môi ra sau khi khép.",
    },
  },
  {
    pair: '-nh / -ch',
    codas: new Set<ConsonantCoda>(['nh', 'ch']),
    tipsByCoda: {
      nh: "Âm cuối '-nh' nâng mặt lưỡi chạm nhẹ vòm cứng (ngạc giữa) và ngân êm qua mũi, khóe miệng hơi mở ngang tự nhiên.",
      ch: "Âm cuối '-ch' nâng mặt lưỡi áp gọn lên vòm cứng rồi dứt hơi nhẹ ngay cuối tiếng; người lớn cho bé nghe mẫu 0.8x để cảm nhận nhịp khép nhanh.",
    },
  },
];

const DIALECT_MODE_GUIDANCE: Readonly<Record<CompanionDialectMode, string>> = {
  STANDARD_SCHOOL:
    "Đồng hành theo chế độ nghe mẫu trường học: người lớn ưu tiên mở mẫu chậm 0.8x một đến hai lượt rồi cùng bé đọc nối nhịp nhẹ nhàng, luôn tôn trọng giọng nói tự nhiên trong gia đình.",
  NORTH_HOME:
    "Gia đình sinh hoạt giọng miền Bắc: người lớn trò chuyện tự nhiên theo nhịp quen thuộc và dùng mẫu chậm 0.8x như trò chơi lắng nghe khi phân biệt các cặp âm gần nhau như 'l / n' hay 's / x'.",
  CENTRAL_HOME:
    "Gia đình sinh hoạt giọng miền Trung: trong giao tiếp hằng ngày thanh hỏi và thanh ngã hoặc một số âm cuối nghe gần nhau là nét tự nhiên của phương ngữ; người lớn cứ khích lệ bé thoải mái và nghe mẫu 0.8x khi làm quen chính tả trên lớp.",
  SOUTH_HOME:
    "Gia đình sinh hoạt giọng miền Nam: thói quen đọc nhẹ thanh hỏi gần thanh ngã hoặc các âm cuối '-n / -ng', '-t / -c' là nét tự nhiên phương ngữ Nam Bộ; phụ huynh đồng hành vui vẻ, dùng mẫu 0.8x như trò chơi tai nghe để bé nhận diện mặt chữ trường học.",
};

const LEARNER_PROFILE_GUIDANCE: Readonly<Record<string, string>> = {
  ETHNIC_MINORITY:
    "Đồng hành cùng bé tăng cường tiếng Việt: nhiều tiếng mẹ đẻ quen với âm tiết mở nên bé có thể lướt nhẹ âm cuối '-m / -n / -ng / -p / -t / -c' hoặc đường nét sáu thanh; người lớn mở mẫu 0.8x, giữ nhẹ nhịp khép môi hay đầu lưỡi ở cuối tiếng và khen ngợi sự tự tin của bé.",
};

function extractNucleusAndCoda(rhyme: string): { nucleus: string; coda: string } {
  const m = RHYME_NUCLEUS_CODA_RE.exec(rhyme);
  if (!m) {
    return { nucleus: rhyme, coda: '' };
  }
  return { nucleus: m[1] ?? '', coda: m[2] ?? '' };
}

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
    displayVariants: ['hạt lạc', 'củ lạc', 'đậu phộng'],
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
  {
    pair: 'cái chăn / cái mền',
    terms: ['cái chăn', 'cái mền', 'chăn ấm', 'mền ấm'],
    displayVariants: ['cái chăn', 'cái mền'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'cái chăn' (phổ biến miền Bắc) và 'cái mền' (phổ biến miền Nam) cùng chỉ đồ đắp giữ ấm quen thuộc của bé.",
  },
  {
    pair: 'đôi tất / đôi vớ',
    terms: ['đôi tất', 'đôi vớ', 'chiếc tất', 'chiếc vớ'],
    displayVariants: ['đôi tất', 'đôi vớ'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'đôi tất' (phổ biến miền Bắc) và 'đôi vớ' (phổ biến miền Nam) đều là cách gọi tự nhiên cho cùng một vật dụng hằng ngày.",
  },
  {
    pair: 'rau mùi / ngò rí',
    terms: ['rau mùi', 'ngò rí', 'cây rau mùi'],
    displayVariants: ['rau mùi', 'ngò rí'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'rau mùi' (miền Bắc) và 'ngò rí' (miền Nam) cùng chỉ một loại rau thơm quen thuộc trong bữa cơm.",
  },
  {
    pair: 'cái phích / bình thủy',
    terms: ['cái phích', 'phích nước', 'bình thủy', 'bình thuỷ'],
    displayVariants: ['cái phích', 'bình thủy'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'cái phích' (miền Bắc) và 'bình thủy' (miền Nam) cùng chỉ bình giữ nước ấm trong sinh hoạt gia đình.",
  },
  {
    pair: 'quả ổi / trái ổi',
    terms: ['quả ổi', 'trái ổi'],
    displayVariants: ['quả ổi', 'trái ổi'],
    tip: "Tôn trọng cách gọi vùng miền gia đình: 'quả ổi' (phổ biến miền Bắc) và 'trái ổi' (phổ biến miền Nam) đều tự nhiên và gần gũi với trẻ nhỏ.",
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

  const normalizedDialectMode =
    typeof input.dialectMode === 'string' && input.dialectMode.trim().length > 0
      ? input.dialectMode.trim().toUpperCase()
      : null;
  const normalizedLearnerProfile =
    typeof input.learnerProfile === 'string' && input.learnerProfile.trim().length > 0
      ? input.learnerProfile.trim().toUpperCase()
      : null;
  const rawDialectTip =
    normalizedDialectMode && normalizedDialectMode in DIALECT_MODE_GUIDANCE
      ? DIALECT_MODE_GUIDANCE[normalizedDialectMode as CompanionDialectMode]
      : null;
  const dialectGuidance = rawDialectTip ? assertCompanionTextSafe(rawDialectTip) : null;
  const rawLearnerTip =
    normalizedLearnerProfile && normalizedLearnerProfile in LEARNER_PROFILE_GUIDANCE
      ? LEARNER_PROFILE_GUIDANCE[normalizedLearnerProfile]
      : null;
  const learnerProfileGuidance = rawLearnerTip ? assertCompanionTextSafe(rawLearnerTip) : null;

  const consonantFocuses: ConsonantFocusHint[] = [];
  const codaFocuses: CodaFocusHint[] = [];
  const toneFocuses: ToneFocusHint[] = [];

  for (const syl of syllables) {
    const observedSyl = observedAnalysis?.syllables[syl.index];
    const { nucleus, coda } = extractNucleusAndCoda(syl.rhyme);
    const obsExtracted = observedSyl ? extractNucleusAndCoda(observedSyl.rhyme) : null;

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

    if (coda) {
      const isBackRounded = BACK_ROUNDED_NUCLEI.has(nucleus);
      for (const codaRule of CODA_FOCUS_RULES) {
        if (codaRule.codas.has(coda as ConsonantCoda)) {
          const rawCodaTip =
            (isBackRounded ? codaRule.backRoundedTipsByCoda?.[coda] : undefined) ??
            codaRule.tipsByCoda[coda];
          codaFocuses.push({
            pair: codaRule.pair,
            index: syl.index,
            syllable: syl.syllable,
            coda: coda as ConsonantCoda,
            ...(obsExtracted && obsExtracted.coda !== coda
              ? { observedCoda: obsExtracted.coda }
              : {}),
            tip: assertCompanionTextSafe(rawCodaTip),
          });
        }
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
    } else if (
      CHECKED_STOP_CODA_SET.has(coda) &&
      (syl.tone === 'sắc' || syl.tone === 'nặng')
    ) {
      toneFocuses.push({
        pair: 'thanh sắc / thanh nặng',
        index: syl.index,
        syllable: syl.syllable,
        tone: syl.tone,
        coda: coda as CheckedStopCoda,
        ...(observedSyl && observedSyl.tone !== syl.tone
          ? { observedTone: observedSyl.tone }
          : {}),
        tip: assertCompanionTextSafe(CHECKED_TONE_FOCUS_TIPS[syl.tone]),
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
  for (const cd of codaFocuses) {
    addTip(cd.tip);
  }
  for (const tf of toneFocuses) {
    addTip(tf.tip);
  }
  if (learnerProfileGuidance) {
    addTip(learnerProfileGuidance);
  }
  if (dialectGuidance) {
    addTip(dialectGuidance);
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
    dialectMode: normalizedDialectMode,
    learnerProfile: normalizedLearnerProfile,
    dialectGuidance,
    learnerProfileGuidance,
    syllables,
    consonantFocuses,
    codaFocuses,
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

export type ProsodyPaceBand = 'SLOW' | 'NATURAL' | 'FAST';
export type ToneContourShapeTag =
  | 'LEVEL'
  | 'FALLING'
  | 'RISING'
  | 'DIPPING_HOI'
  | 'BROKEN_NGA'
  | 'LOW_GLOTTAL_NANG'
  | 'UNVOICED_SHORT';
export type ProsodyStageContext = 'WORD_WARMUP' | 'PHRASE_CARRIER' | 'DIALOGUE_STORY';

export interface BuildParentProsodyAndPacingTipInput {
  audience?: PhonologicalHintAudience | string;
  targetText?: string | null;
  curriculumStage?: string | null;
  syllableCount?: number | null;
  paceBand?: ProsodyPaceBand | string | null;
  syllablesPerSecond?: number | null;
  interSyllablePauseMsMax?: number | null;
  pitchSpanSemitones?: number | null;
  voicedRatio?: number | null;
  syllableContourShapes?: readonly (ToneContourShapeTag | string)[] | null;
  dialectMode?: CompanionDialectMode | string | null;
  learnerProfile?: CompanionLearnerProfile | string | null;
}

export interface ParentProsodyAndPacingTip {
  audience: PhonologicalHintAudience;
  calibrated: false;
  nonDiagnostic: true;
  disclaimer: typeof PHONOLOGICAL_HINT_DISCLAIMER;
  stageContext: ProsodyStageContext;
  isMultiWordPhraseOrStory: boolean;
  resolvedSyllableCount: number;
  paceBand: ProsodyPaceBand;
  tip: string;
  headlineTip: string;
  coReadingTips: string[];
}

function resolveProsodyPaceBand(
  paceBand: string | null | undefined,
  syllablesPerSecond: number | null | undefined,
  voicedRatio: number | null | undefined,
): ProsodyPaceBand {
  if (typeof voicedRatio === 'number' && Number.isFinite(voicedRatio) && voicedRatio <= 0.05) {
    return 'SLOW';
  }
  const norm = typeof paceBand === 'string' ? paceBand.trim().toUpperCase() : '';
  if (norm === 'SLOW' || norm === 'NATURAL' || norm === 'FAST') {
    return norm;
  }
  if (typeof syllablesPerSecond === 'number' && Number.isFinite(syllablesPerSecond)) {
    if (syllablesPerSecond < 1.65) return 'SLOW';
    if (syllablesPerSecond > 4.85) return 'FAST';
  }
  return 'NATURAL';
}

/**
 * Builds warm, non-clinical Stage 4–5 phrase & interactive-story co-reading guidance
 * exclusively for adult companions (`ADULT_COMPANION_ONLY`, 0 `%`, 0 emojis).
 */
export function buildParentProsodyAndPacingTip(
  input: BuildParentProsodyAndPacingTipInput,
): ParentProsodyAndPacingTip {
  if (input.audience !== undefined && input.audience !== 'ADULT_COMPANION_ONLY') {
    throw new Error('PHONOLOGICAL_HINTS_ADULT_COMPANION_ONLY');
  }

  const cleanTarget =
    typeof input.targetText === 'string' ? stripPunctuationForAnalysis(input.targetText) : '';
  const analyzedCount = cleanTarget ? analyzeVietnameseText(cleanTarget).syllableCount : 0;
  const fallbackCount =
    typeof input.syllableCount === 'number' && Number.isFinite(input.syllableCount)
      ? Math.max(0, Math.trunc(input.syllableCount))
      : 0;
  const resolvedSyllableCount = analyzedCount > 0 ? analyzedCount : fallbackCount;

  const rawStage =
    typeof input.curriculumStage === 'string' ? input.curriculumStage.trim().toUpperCase() : '';
  let stageContext: ProsodyStageContext;
  if (rawStage === 'STAGE_5_DIALOGUE_STORY' || resolvedSyllableCount >= 5) {
    stageContext = 'DIALOGUE_STORY';
  } else if (rawStage === 'STAGE_4_PHRASE_CARRIER' || resolvedSyllableCount >= 2) {
    stageContext = 'PHRASE_CARRIER';
  } else {
    stageContext = 'WORD_WARMUP';
  }
  const isMultiWordPhraseOrStory = stageContext !== 'WORD_WARMUP';

  const paceBand = resolveProsodyPaceBand(
    input.paceBand,
    input.syllablesPerSecond,
    input.voicedRatio,
  );
  const pauseMax =
    typeof input.interSyllablePauseMsMax === 'number' &&
    Number.isFinite(input.interSyllablePauseMsMax)
      ? Math.max(0, input.interSyllablePauseMsMax)
      : 0;
  const pitchSpan =
    typeof input.pitchSpanSemitones === 'number' && Number.isFinite(input.pitchSpanSemitones)
      ? Math.max(0, input.pitchSpanSemitones)
      : null;

  const coReadingTips: string[] = [];
  const pushTip = (raw: string) => {
    const safe = assertCompanionTextSafe(raw);
    if (!coReadingTips.includes(safe)) {
      coReadingTips.push(safe);
    }
  };

  if (paceBand === 'FAST') {
    if (isMultiWordPhraseOrStory) {
      pushTip(
        'Bé đang hào hứng nên lướt cụm từ hơi nhanh: người lớn cùng đọc đồng thanh chậm lại, gõ nhẹ nhịp tay ở mỗi cụm hai đến ba tiếng và mở mẫu 0.8x trước khi vào câu chuyện.',
      );
    } else {
      pushTip(
        'Bé bật tiếng khá nhanh: người lớn làm mẫu chậm từng nhịp và mời bé ngân trọn vần trước khi chuyển sang từ mới.',
      );
    }
  } else if (paceBand === 'SLOW') {
    if (isMultiWordPhraseOrStory) {
      pushTip(
        'Nhịp đọc cụm từ đang thong thả: người lớn có thể đọc mẫu nối liền hai tiếng một cụm như kể chuyện thủ thỉ để bé bắt nhịp hơi tự nhiên hơn.',
      );
    } else {
      pushTip(
        'Nhịp nói đang chậm rãi: người lớn mở mẫu 0.8x rồi cùng bé nói to rõ với hơi thở đều đặn.',
      );
    }
  } else if (stageContext === 'DIALOGUE_STORY') {
    pushTip(
      'Nhịp kể chuyện của bé đang đều đặn và tự nhiên: người lớn có thể phân vai hỏi đáp nối câu để buổi đọc truyện thêm sinh động.',
    );
  } else if (stageContext === 'PHRASE_CARRIER') {
    pushTip(
      'Nhịp nối cụm từ của bé vừa vặn và êm tai: người lớn tiếp tục đồng hành vỗ nhịp nhẹ theo từng cụm từ quen thuộc.',
    );
  } else {
    pushTip(
      'Nhịp phát âm từng tiếng của bé vừa vặn và rõ nét: người lớn khích lệ bé giữ nhịp thở thoải mái như hiện tại.',
    );
  }

  if (pauseMax >= 420 && isMultiWordPhraseOrStory) {
    pushTip(
      'Giữa các tiếng có khoảng nghỉ hơi dài: phụ huynh có thể chỉ tay lướt mượt dưới từng cụm hai tiếng trên tranh truyện để bé nối hơi liền mạch hơn.',
    );
  }

  if (pitchSpan !== null && isMultiWordPhraseOrStory) {
    if (pitchSpan < 2.2) {
      pushTip(
        'Đường nét cao độ đang khá phẳng: khi đọc câu chuyện, người lớn thử nhấn giọng trầm bổng giàu biểu cảm và vẽ đường sóng tay mềm mại để bé cảm nhận giai điệu sáu thanh.',
      );
    } else if (pitchSpan >= 4.5 && stageContext === 'DIALOGUE_STORY') {
      pushTip(
        'Giọng đọc có độ trầm bổng sinh động rất hợp với kể chuyện phân vai: người lớn có thể đặt thêm một câu hỏi mở về bức tranh để bé hào hứng trò chuyện tiếp.',
      );
    }
  }

  if (Array.isArray(input.syllableContourShapes) && input.syllableContourShapes.length > 0) {
    const shapes = new Set(input.syllableContourShapes.map(s => String(s).trim().toUpperCase()));
    if (shapes.has('UNVOICED_SHORT')) {
      pushTip(
        'Một vài tiếng trong cụm còn hơi nhỏ hơi: người lớn nhắc bé giữ khoảng cách gần micro và hít nhẹ trước khi đọc cả cụm từ.',
      );
    } else if (shapes.has('DIPPING_HOI') || shapes.has('BROKEN_NGA')) {
      pushTip(
        'Trong cụm từ có tiếng mang đường nét uốn lượn hỏi hoặc ngã: người lớn có thể mở mẫu chậm 0.8x và cùng bé ngân nhẹ nhịp uốn giữa cụm từ.',
      );
    }
  }

  if (stageContext === 'DIALOGUE_STORY') {
    pushTip(
      'Gợi ý đọc truyện tương tác Giai đoạn 5: người lớn đọc câu dẫn trước, mời bé chọn nhánh truyện yêu thích rồi cùng mở rộng thêm một câu miêu tả nhân vật theo cách gọi thân thuộc của gia đình.',
    );
  } else if (stageContext === 'PHRASE_CARRIER') {
    pushTip(
      'Gợi ý nối cụm từ Giai đoạn 4: người lớn đọc mẫu cả cụm gắn với đồ vật thật quanh nhà để âm đang làm quen hòa tự nhiên vào lời nói hằng ngày.',
    );
  }

  const normLearner =
    typeof input.learnerProfile === 'string' ? input.learnerProfile.trim().toUpperCase() : '';
  if (normLearner === 'ETHNIC_MINORITY' && isMultiWordPhraseOrStory) {
    pushTip(
      'Khi nối nhiều tiếng liên tiếp, người lớn giúp bé giữ trọn âm khép cuối ở tiếng đứng trước rồi mới chuyển nhẹ sang tiếng kế tiếp, luôn khen ngợi sự mạnh dạn của bé.',
    );
  }

  const normDialect =
    typeof input.dialectMode === 'string' ? input.dialectMode.trim().toUpperCase() : '';
  if ((normDialect === 'CENTRAL_HOME' || normDialect === 'SOUTH_HOME') && isMultiWordPhraseOrStory) {
    pushTip(
      'Trong sinh hoạt đọc truyện tại nhà, ngữ điệu vùng miền của gia đình luôn được trân trọng; mẫu 0.8x chỉ đóng vai trò trò chơi lắng nghe bổ trợ cho giờ học trên lớp.',
    );
  }

  const headlineTip = coReadingTips[0]!;
  return {
    audience: 'ADULT_COMPANION_ONLY',
    calibrated: false,
    nonDiagnostic: true,
    disclaimer: PHONOLOGICAL_HINT_DISCLAIMER,
    stageContext,
    isMultiWordPhraseOrStory,
    resolvedSyllableCount,
    paceBand,
    tip: headlineTip,
    headlineTip,
    coReadingTips,
  };
}
