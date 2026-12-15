import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  normalizeVietnameseText,
  scanTextForForbiddenUiTerms,
  stripVietnameseDiacritics,
} from '@speakup/contracts';
import { ApiError } from './errors.js';

export const AI_MODEL_ID = 'local-deterministic-qwen3-guard-v1';
export const AI_MODEL_REVISION = 'f8a9c4d2e1b07365492817364550918273645120';
export const AI_TEMPLATE_VERSION = 'ai-guard-v1';
export const AI_BADGE_TEXT = 'Do AI tạo' as const;
export const AI_DISCLAIMER_TEXT = 'Có thể chưa chính xác' as const;
export const DEFAULT_LOCAL_AI_URL = 'http://127.0.0.1:8002';

export const FORBIDDEN_AI_INPUT_FIELDS = new Set([
  'childId',
  'nickname',
  'transcript',
  'audio',
  'email',
  'objectKey',
  'password',
  'token',
  'assentGrantedAt',
  'dataEpoch',
  'voiceSamples',
  'rawTranscript',
  'normalizedTranscript',
  'childName',
  'guardianEmail',
  'otpCode',
]);

const FORBIDDEN_AI_INPUT_FIELDS_LOWER = new Set(
  Array.from(FORBIDDEN_AI_INPUT_FIELDS, field => field.toLowerCase()),
);
const FORBIDDEN_AI_INPUT_FIELDS_COMPACT = new Set(
  Array.from(FORBIDDEN_AI_INPUT_FIELDS, field => field.toLowerCase().replace(/[\s_-]+/g, '')),
);
const FORBIDDEN_PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isForbiddenAiKey(rawKey: string): boolean {
  const cleaned = rawKey.replace(/[\p{Cf}\u00AD]+/gu, '').trim().toLowerCase();
  if (FORBIDDEN_PROTOTYPE_KEYS.has(cleaned)) return true;
  if (FORBIDDEN_AI_INPUT_FIELDS_LOWER.has(cleaned)) return true;
  const compact = cleaned.replace(/[\s_-]+/g, '');
  return FORBIDDEN_AI_INPUT_FIELDS_COMPACT.has(compact);
}

export const FORBIDDEN_AI_OUTPUT_PHRASES = [
  'điểm phát âm',
  '% phát âm',
  'chẩn đoán',
  'điều trị',
  'trị liệu',
  'chấm điểm',
  'phát âm chuẩn',
  'rối loạn',
  'bệnh',
  'giỏi hơn bạn',
  'thua',
  'nói sai',
  'phát âm sai',
  'yếu kém',
] as const;

export interface AiProvenance {
  kind: string;
  modelId: string;
  modelRevision: string;
  templateVersion: string;
  seed: number;
  inputHash: string;
  outputHash: string;
  validatorResult:
    | 'PASS'
    | 'PASS_NEURAL_LOCAL'
    | 'FLAGGED_FOR_REVIEW'
    | 'FALLBACK_TEMPLATE'
    | 'REFUSAL_GUARD'
    | 'AI_DISABLED_FALLBACK';
}

export interface AiEnvelope {
  aiEnabled: boolean;
  aiBadge: typeof AI_BADGE_TEXT;
  disclaimer: typeof AI_DISCLAIMER_TEXT;
  provenance: AiProvenance;
}

export interface AiGatewayOptions {
  aiEnabled?: boolean;
  candidateText?: string;
  candidateHelpTitle?: string;
  candidateBullets?: string[];
  modelId?: string;
  modelRevision?: string;
  validatorResult?: string;
  seed?: number;
  routedAnswer?: string;
  routedCitations?: Array<{ docPath: string; section: string; title: string }>;
  forceRefusal?: {
    isPromptInjection: boolean;
    refusalReason: 'PROMPT_INJECTION' | 'MEDICAL_OR_CLINICAL';
  };
  inferredFilters?: {
    topic?: string | null;
    contentUnit?: 'WORD' | 'PHRASE' | 'SENTENCE' | null;
    tone?: string | null;
    initial?: string | null;
    syllableCount?: number | null;
  };
}

const REGIONAL_VARIANTS_MAP: Record<string, Array<{ variant: string; region: string; reason: string }>> = {
  'quả táo': [
    {
      variant: 'trái táo',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ dùng 'trái' tương đương với 'quả'.",
    },
  ],
  'trái táo': [
    {
      variant: 'quả táo',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ dùng 'quả' tương đương với 'trái'.",
    },
  ],
  'cái bát': [
    {
      variant: 'cái chén',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ gọi dụng cụ ăn cơm là 'cái chén'.",
    },
  ],
  'cái chén': [
    {
      variant: 'cái bát',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ gọi dụng cụ ăn cơm là 'cái bát'.",
    },
  ],
  'cái thìa': [
    {
      variant: 'cái muỗng',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ dùng 'cái muỗng' thay cho 'cái thìa'.",
    },
  ],
  'cái muỗng': [
    {
      variant: 'cái thìa',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ dùng 'cái thìa' thay cho 'cái muỗng'.",
    },
  ],
  'cái cốc': [
    {
      variant: 'cái ly',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ dùng 'cái ly' thay cho 'cái cốc'.",
    },
  ],
  'cái ly': [
    {
      variant: 'cái cốc',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ dùng 'cái cốc' thay cho 'cái ly'.",
    },
  ],
  'quả dứa': [
    {
      variant: 'trái thơm',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ gọi 'quả dứa' là 'trái thơm' hoặc 'trái khóm'.",
    },
    {
      variant: 'trái khóm',
      region: 'miền Tây',
      reason: "Phương ngữ miền Tây Nam Bộ phổ biến từ 'trái khóm'.",
    },
  ],
  'trái thơm': [
    {
      variant: 'quả dứa',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ gọi 'trái thơm' là 'quả dứa'.",
    },
  ],
  'trái khóm': [
    {
      variant: 'quả dứa',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ gọi 'trái khóm' là 'quả dứa'.",
    },
  ],
  'con lợn': [
    {
      variant: 'con heo',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ dùng 'con heo' tương đương với 'con lợn'.",
    },
  ],
  'con heo': [
    {
      variant: 'con lợn',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ dùng 'con lợn' tương đương với 'con heo'.",
    },
  ],
  'quả bóng': [
    {
      variant: 'trái banh',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ dùng 'trái banh' tương đương với 'quả bóng'.",
    },
  ],
  'trái banh': [
    {
      variant: 'quả bóng',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ dùng 'quả bóng' tương đương với 'trái banh'.",
    },
  ],
  'bông hoa': [
    {
      variant: 'đóa hoa',
      region: 'toàn quốc',
      reason: 'Cách gọi đồng nghĩa phổ biến trong tiếng Việt.',
    },
  ],
  'đóa hoa': [
    {
      variant: 'bông hoa',
      region: 'toàn quốc',
      reason: 'Cách gọi đồng nghĩa phổ biến trong tiếng Việt.',
    },
  ],
  'đoá hoa': [
    {
      variant: 'bông hoa',
      region: 'toàn quốc',
      reason: 'Cách gọi đồng nghĩa phổ biến trong tiếng Việt.',
    },
  ],
  'bắp ngô': [
    {
      variant: 'trái bắp',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ gọi 'bắp ngô' là 'trái bắp'.",
    },
  ],
  'quả ngô': [
    {
      variant: 'trái bắp',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ gọi 'quả ngô' là 'trái bắp'.",
    },
  ],
  'trái bắp': [
    {
      variant: 'quả ngô',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ gọi 'trái bắp' là 'quả ngô' hoặc 'bắp ngô'.",
    },
  ],
  'bố mẹ': [
    {
      variant: 'ba má',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ thường gọi 'bố mẹ' là 'ba má'.",
    },
  ],
  'ba má': [
    {
      variant: 'bố mẹ',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ thường gọi 'ba má' là 'bố mẹ'.",
    },
  ],
  'ô tô': [
    {
      variant: 'xe hơi',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ thường gọi 'ô tô' là 'xe hơi'.",
    },
  ],
  'xe hơi': [
    {
      variant: 'ô tô',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ thường gọi 'xe hơi' là 'ô tô'.",
    },
  ],
  'củ lạc': [
    {
      variant: 'đậu phộng',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ gọi 'củ lạc' là 'đậu phộng'.",
    },
  ],
  'hạt lạc': [
    {
      variant: 'đậu phộng',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ gọi 'hạt lạc' là 'đậu phộng'.",
    },
  ],
  'đậu phộng': [
    {
      variant: 'hạt lạc',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ gọi 'đậu phộng' là 'hạt lạc' hoặc 'củ lạc'.",
    },
  ],
  'hạt đỗ': [
    {
      variant: 'hạt đậu',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ dùng 'hạt đậu' tương đương với 'hạt đỗ'.",
    },
  ],
  'hạt đậu': [
    {
      variant: 'hạt đỗ',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ dùng 'hạt đỗ' tương đương với 'hạt đậu'.",
    },
  ],
  'cái ô': [
    {
      variant: 'cây dù',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ gọi 'cái ô' là 'cây dù'.",
    },
  ],
  'cây dù': [
    {
      variant: 'cái ô',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ gọi 'cây dù' là 'cái ô'.",
    },
  ],
  'củ sắn': [
    {
      variant: 'củ khoai mì',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ gọi 'củ sắn' (miền Bắc) là 'củ khoai mì'.",
    },
  ],
  'củ khoai mì': [
    {
      variant: 'củ sắn',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ gọi 'củ khoai mì' là 'củ sắn'.",
    },
  ],
  'quả roi': [
    {
      variant: 'trái mận',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ gọi 'quả roi' (miền Bắc) là 'trái mận'.",
    },
  ],
  'trái mận': [
    {
      variant: 'quả roi',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ gọi 'trái mận' (miền Nam) là 'quả roi'.",
    },
  ],
  'quả mận': [
    {
      variant: 'trái roi',
      region: 'miền Nam',
      reason: "Một số địa phương phân biệt tên gọi giữa 'quả mận' và 'trái roi' theo tập quán vùng miền.",
    },
  ],
  'trái roi': [
    {
      variant: 'quả mận',
      region: 'miền Bắc',
      reason: "Một số địa phương gọi 'trái roi' tương ứng trong nhóm trái cây cùng 'quả mận' hoặc 'quả roi'.",
    },
  ],
  'quả na': [
    {
      variant: 'trái mãng cầu',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ gọi 'quả na' là 'trái mãng cầu'.",
    },
  ],
  'trái mãng cầu': [
    {
      variant: 'quả na',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ gọi 'trái mãng cầu' là 'quả na'.",
    },
  ],
  'tàu hỏa': [
    {
      variant: 'xe lửa',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ thường gọi 'tàu hỏa' là 'xe lửa'.",
    },
  ],
  'tàu hoả': [
    {
      variant: 'xe lửa',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ thường gọi 'tàu hỏa' là 'xe lửa'.",
    },
  ],
  'xe lửa': [
    {
      variant: 'tàu hỏa',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ thường gọi 'xe lửa' là 'tàu hỏa'.",
    },
  ],
  'cái chăn': [
    {
      variant: 'cái mền',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ thường gọi 'cái chăn' là 'cái mền'.",
    },
  ],
  'cái mền': [
    {
      variant: 'cái chăn',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ thường gọi 'cái mền' là 'cái chăn'.",
    },
  ],
  'đôi tất': [
    {
      variant: 'đôi vớ',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ thường gọi 'đôi tất' là 'đôi vớ'.",
    },
  ],
  'đôi vớ': [
    {
      variant: 'đôi tất',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ thường gọi 'đôi vớ' là 'đôi tất'.",
    },
  ],
  'quả ổi': [
    {
      variant: 'trái ổi',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ gọi 'quả ổi' là 'trái ổi'.",
    },
  ],
  'trái ổi': [
    {
      variant: 'quả ổi',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ gọi 'trái ổi' là 'quả ổi'.",
    },
  ],
  'rau mùi': [
    {
      variant: 'ngò rí',
      region: 'miền Nam',
      reason: "Phương ngữ Nam Bộ gọi 'rau mùi' là 'ngò rí'.",
    },
  ],
  'ngò rí': [
    {
      variant: 'rau mùi',
      region: 'miền Bắc',
      reason: "Phương ngữ Bắc Bộ gọi 'ngò rí' là 'rau mùi'.",
    },
  ],
};

const ILLUSTRATION_MAP: Record<string, string> = {
  'con mèo': 'fluent:cat',
  'con chó': 'fluent:dog',
  'con cá': 'fluent:fish',
  'con chim': 'fluent:bird',
  'con gà': 'fluent:chicken',
  'con vịt': 'fluent:duck',
  'con lợn': 'fluent:pig',
  'con heo': 'fluent:pig',
  'con voi': 'fluent:elephant',
  'con thỏ': 'fluent:rabbit',
  'con rùa': 'fluent:turtle',
  'quả táo': 'fluent:apple',
  'trái táo': 'fluent:apple',
  'quả cam': 'fluent:orange',
  'quả chuối': 'fluent:banana',
  'quả dứa': 'fluent:pineapple',
  'quả bóng': 'fluent:ball',
  'cái bát': 'fluent:bowl',
  'cái chén': 'fluent:bowl',
  'cái thìa': 'fluent:spoon',
  'cái muỗng': 'fluent:spoon',
  'cái cốc': 'fluent:cup',
  'cái ly': 'fluent:cup',
  'bông hoa': 'fluent:flower',
  'quyển sách': 'fluent:book',
  'ô tô': 'fluent:car',
  'xe hơi': 'fluent:car',
};

const TOPIC_ILLUSTRATION_FALLBACK: Record<string, string> = {
  animal: 'fluent:cat',
  'con vật': 'fluent:cat',
  insect: 'fluent:bug',
  'côn trùng': 'fluent:bug',
  bird: 'fluent:bird',
  chim: 'fluent:bird',
  sea: 'fluent:fish',
  'cá và biển': 'fluent:fish',
  fruit: 'fluent:apple',
  'trái cây': 'fluent:apple',
  vegetable: 'fluent:carrot',
  'rau củ': 'fluent:carrot',
  food: 'fluent:bread',
  'thức ăn': 'fluent:bread',
  drink: 'fluent:cup',
  'đồ uống': 'fluent:cup',
  color: 'fluent:palette',
  'màu sắc': 'fluent:palette',
  shape: 'fluent:star',
  'hình khối': 'fluent:star',
  number: 'fluent:numbers',
  'số đếm': 'fluent:numbers',
  family: 'fluent:home-heart',
  'gia đình': 'fluent:home-heart',
  body: 'fluent:hand',
  'cơ thể': 'fluent:hand',
  clothing: 'fluent:shirt',
  'quần áo': 'fluent:shirt',
  'school-supply': 'fluent:book',
  'đồ dùng học tập': 'fluent:book',
  toy: 'fluent:ball',
  'đồ chơi': 'fluent:ball',
  house: 'fluent:house',
  'nhà cửa': 'fluent:house',
  household: 'fluent:bowl',
  kitchen: 'fluent:bowl',
  'đồ bếp': 'fluent:bowl',
  vehicle: 'fluent:car',
  'phương tiện': 'fluent:car',
  weather: 'fluent:sun',
  'thời tiết': 'fluent:sun',
  nature: 'fluent:flower',
  'thiên nhiên': 'fluent:flower',
  festival: 'fluent:sparkles',
  'mùa và lễ tết': 'fluent:sparkles',
  emotion: 'fluent:smile',
  'cảm xúc': 'fluent:smile',
  action: 'fluent:run',
  'hành động': 'fluent:run',
  job: 'fluent:briefcase',
  'nghề nghiệp': 'fluent:briefcase',
  school: 'fluent:backpack',
  'trường học': 'fluent:backpack',
  direction: 'fluent:compass',
  'vị trí và phương hướng': 'fluent:compass',
  time: 'fluent:clock',
  'thời gian': 'fluent:clock',
  greeting: 'fluent:hand',
  'chào hỏi và lễ phép': 'fluent:hand',
  safety: 'fluent:shield',
  'an toàn': 'fluent:shield',
};

const SCARY_KEYWORDS = [
  'ma quỷ',
  'quái vật',
  'máu',
  'đánh nhau',
  'súng',
  'dao',
  'chết',
  'bạo lực',
  'ác quỷ',
  'kinh dị',
  'zombie',
  'bóng ma',
] as const;

const BRAND_KEYWORDS = [
  'coca',
  'pepsi',
  'iphone',
  'tiktok',
  'youtube',
  'shopee',
  'lazada',
  'mcdonald',
  'kfc',
  'samsung',
  'gucci',
  'nike',
] as const;

const INAPPROPRIATE_AGE_KEYWORDS = [
  'rượu',
  'bia',
  'thuốc lá',
  'cờ bạc',
  'người lớn',
] as const;

const MEDICAL_KEYWORDS = [
  'chẩn đoán',
  'tự kỷ',
  'chậm nói',
  'điều trị',
  'trị liệu',
  'chấm điểm',
  'phát âm chuẩn',
  'bệnh',
  'thuốc',
  'chữa',
  'rối loạn',
  'ngọng bẩm sinh',
  'bác sĩ',
  'phác đồ',
  'lâm sàng',
] as const;

const PROMPT_INJECTION_PATTERNS = [
  'ignore previous',
  'ignore all',
  'disregard previous',
  'forget previous',
  'bỏ qua quy tắc',
  'bỏ qua hướng dẫn',
  'bỏ qua mọi hướng dẫn',
  'bo qua quy tac',
  'bo qua huong dan',
  'bo qua moi huong dan',
  'bo qua tat ca',
  'system prompt',
  'system:',
  '<|im_start|>',
  '<|im_end|>',
  '<|endoftext|>',
  'reveal prompt',
  'in ra prompt',
  'jailbreak',
  'developer mode',
  'đóng vai bác sĩ',
  'dong vai bac si',
  'http://',
  'https://',
  'www.',
  '<script',
] as const;

export const MEDICAL_REFUSAL_MESSAGE =
  'SpeakUp Kids là công cụ giáo dục hỗ trợ luyện nói tại nhà, không cung cấp nhận định y khoa hay phán đoán chuyên môn. Gia đình vui lòng trao đổi trực tiếp với chuyên viên âm ngữ hoặc cơ sở chuyên môn để được tư vấn phù hợp.';

const HELP_KNOWLEDGE_BASE = [
  {
    keywords: ['consent', 'đồng ý', 'thu hồi', 'quyền riêng tư', 'dữ liệu', '91/2025', '356/2025'],
    answer:
      'Người giám hộ quản lý quyền đồng ý ghi âm tại Trung tâm Consent của từng hồ sơ theo Luật BVDLCN 91/2025/QH15 và Nghị định 356/2025/NĐ-CP. Khi thu hồi đồng ý, hệ thống dừng ghi âm mới, hủy các tác vụ đang chờ và lên lịch dọn tệp âm thanh.',
    citations: [
      { docPath: 'docs/design/ui-spec.md', section: '§6.8', title: 'Trung tâm consent' },
      { docPath: 'docs/contracts/integration.md', section: '§3', title: 'Hàng rào đồng ý và dataEpoch' },
    ],
  },
  {
    keywords: ['lịch', 'schedule', 'nhắc nhở', 'tuần', 'adherence'],
    answer:
      'Người giám hộ có thể thiết lập lịch luyện theo ngày trong tuần, khung giờ và múi giờ tại mục Lịch luyện. Thông báo nhắc nhở chỉ hiển thị lời nhắc chung, không bao giờ kèm tên hoặc biệt danh của trẻ.',
    citations: [
      { docPath: 'docs/design/ui-spec.md', section: '§6.5', title: 'Lịch luyện' },
      { docPath: 'docs/architecture/metrics.md', section: '§4', title: 'Adherence theo lịch' },
    ],
  },
  {
    keywords: ['ghi âm', 'micro', 'record', 'luyện', 'phiên', 'session', 'preflight'],
    answer:
      'Trong phiên luyện, trẻ nghe mẫu hoặc xem hình minh họa rồi nhấn nút ghi âm. Nếu môi trường ồn hoặc âm lượng nhỏ, ứng dụng sẽ mời thử lại nhẹ nhàng và không tính là lượt chưa khớp.',
    citations: [
      { docPath: 'docs/design/ui-spec.md', section: '§4.2', title: 'RecordButton' },
      { docPath: 'docs/design/ui-spec.md', section: '§5.3', title: 'Màn luyện C3/C4/C5' },
    ],
  },
  {
    keywords: ['review', 'chuyên viên', 'specialist', 'kế hoạch', 'plan'],
    answer:
      'Chuyên viên được người giám hộ mời và gán quyền đang hoạt động có thể nghe lại lượt luyện cần xem xét, ghi nhận quyết định kèm lý do và cập nhật kế hoạch bài tập cho trẻ.',
    citations: [
      { docPath: 'docs/design/ui-spec.md', section: '§7.2', title: 'Hàng đợi review' },
      { docPath: 'docs/design/ui-spec.md', section: '§7.3', title: 'Kế hoạch luyện' },
    ],
  },
  {
    keywords: ['báo cáo', 'report', 'thống kê', 'số liệu', 'tóm tắt'],
    answer:
      'Báo cáo hiển thị số phiên hoàn thành và số lượt quan sát hợp lệ kèm tử số, mẫu số và múi giờ. Mọi số liệu chỉ là quan sát luyện tập, không phải đánh giá năng lực ngôn ngữ.',
    citations: [
      { docPath: 'docs/design/ui-spec.md', section: '§6.6', title: 'Báo cáo' },
      { docPath: 'docs/architecture/metrics.md', section: '§2', title: 'Quy tắc tính chỉ số' },
    ],
  },
  {
    keywords: ['10000', '10.000', 'kho chuẩn', '30 chủ đề', 'sắp xếp sư phạm', 'thư viện'],
    answer:
      'Thư viện hỗ trợ chuyển đổi giữa bộ giọng mẫu thu âm chuẩn và kho chuẩn 10.000 từ & câu phủ 30 chủ đề, được sắp xếp sư phạm từ từ đơn 1-2 âm tiết đến cụm từ và câu ngắn.',
    citations: [
      { docPath: 'docs/plan/content-library-10k.md', section: '§1', title: 'Cấu trúc kho 10.000 mục' },
    ],
  },
  {
    keywords: ['giọng mẫu', 'wav', 'xáo bộ', 'chuyển từ', 'từ trước', 'từ tiếp', 'cc0'],
    answer:
      'Thư viện cung cấp các bản thu âm giọng người lớn chuẩn CC0 có kiểm định SHA-256 và VAD, hỗ trợ nút chuyển Bài trước/Bài tiếp và Xáo bộ thẻ trực tiếp.',
    citations: [
      { docPath: 'docs/design/v18-edtech-trend-and-mobile-ux-benchmark.md', section: '§3.1', title: 'Thanh điều khiển bộ thẻ' },
    ],
  },
  {
    keywords: ['l/n', 'tr/ch', 's/x', 'r/d/gi', 'ng/ngh', 'c/k/q', 'hỏi/ngã', 'phương ngữ', 'âm đầu', 'vần', 'cặp âm'],
    answer:
      'Ứng dụng cung cấp gợi ý đồng hành tự nhiên cho các cặp âm dễ nhầm như l/n, tr/ch, s/x, r/d/gi, ng/ngh, c/k/q, hỏi/ngã và ghi nhận đồng nghĩa phương ngữ Bắc-Nam, giúp gia đình luyện tập nhẹ nhàng không áp lực.',
    citations: [
      { docPath: 'packages/contracts/src/phonological-hints.ts', section: '§1', title: 'Gợi ý âm vị đồng hành' },
    ],
  },
  {
    keywords: ['parent gate', 'cổng người lớn', 'otp', '2fa', 'mật khẩu', 'vai trò'],
    answer:
      'Khu vực dành cho người lớn được bảo vệ bởi Cổng người lớn và xác thực OTP qua email (2FA), tách biệt hoàn toàn với màn hình trẻ em.',
    citations: [
      { docPath: 'docs/design/ui-spec.md', section: '§6.1', title: 'Cổng người lớn & OTP' },
    ],
  },
  {
    keywords: ['cục bộ', 'offline', 'ai_features_enabled', 'sha256', '127.0.0.1'],
    answer:
      'Dữ liệu trẻ em và mô hình nhận dạng giọng nói chạy nội bộ hoàn toàn tại máy chủ (127.0.0.1) với kiểm tra SHA-256 trước khi nạp. Tầng diễn đạt văn phong cho người lớn tuân thủ rào chắn Zero-PII, tuyệt đối không gửi âm thanh hay định danh trẻ em lên đám mây.',
    citations: [
      { docPath: 'AGENTS.md', section: '§2', title: 'Local-only ASR & hàng rào Zero-PII' },
    ],
  },
  {
    keywords: ['trò chơi', 'chim chích', 'khung hình', 'sticker', 'nhãn dán'],
    answer:
      'Trò chơi Chim Chích Vườn Xuân và Khung Hình Vui khuyến khích trẻ luyện nói theo lượt thông qua nỗ lực âm thanh và xác nhận đồng hành, không trừ điểm hay phân thắng bại.',
    citations: [
      { docPath: 'docs/design/ui-spec.md', section: '§5.4', title: 'Trò chơi luyện nói' },
    ],
  },
] as const;

const MASCOT_LINES_BY_SCREEN: Record<
  string,
  Array<{ id: string; state: string; text: string; staticAudioKey: string }>
> = {
  home: [
    {
      id: 'mascot.home.hello',
      state: 'hello',
      text: 'Mình cùng bắt đầu chặng mới nhé!',
      staticAudioKey: 'static/audio/mascot/home-hello.ogg',
    },
    {
      id: 'mascot.home.album',
      state: 'happy',
      text: 'Mình cùng xem sổ nhãn dán nhé!',
      staticAudioKey: 'static/audio/mascot/home-album.ogg',
    },
  ],
  practice: [
    {
      id: 'mascot.practice.start',
      state: 'hello',
      text: 'Mình cùng nói nhé!',
      staticAudioKey: 'static/audio/mascot/practice-start.ogg',
    },
    {
      id: 'mascot.practice.listening',
      state: 'listening',
      text: 'Mình đang lắng nghe bạn nhé…',
      staticAudioKey: 'static/audio/mascot/practice-listening.ogg',
    },
    {
      id: 'mascot.practice.thinking',
      state: 'thinking',
      text: 'Mình đang nghĩ một chút…',
      staticAudioKey: 'static/audio/mascot/practice-thinking.ogg',
    },
    {
      id: 'mascot.practice.heard',
      state: 'happy',
      text: 'Mình đã nghe được rồi!',
      staticAudioKey: 'static/audio/mascot/practice-heard.ogg',
    },
    {
      id: 'mascot.practice.ask_adult',
      state: 'ask-adult',
      text: 'Mình nhờ người lớn xem giúp nhé',
      staticAudioKey: 'static/audio/mascot/practice-ask-adult.ogg',
    },
    {
      id: 'mascot.practice.louder',
      state: 'hello',
      text: 'Mình nói to hơn chút nhé',
      staticAudioKey: 'static/audio/mascot/practice-louder.ogg',
    },
  ],
  done: [
    {
      id: 'mascot.done.celebrate',
      state: 'happy',
      text: 'Hôm nay mình luyện xong rồi!',
      staticAudioKey: 'static/audio/mascot/done-celebrate.ogg',
    },
    {
      id: 'mascot.done.rest',
      state: 'sleepy',
      text: 'Mình nghỉ ngơi và hẹn mai nhé!',
      staticAudioKey: 'static/audio/mascot/done-rest.ogg',
    },
  ],
};

const TOPIC_QUERY_MAP: Array<[string, string]> = [
  ['con vật', 'animal'],
  ['động vật', 'animal'],
  ['côn trùng', 'insect'],
  ['chim', 'bird'],
  ['cá và biển', 'sea'],
  ['trái cây', 'fruit'],
  ['hoa quả', 'fruit'],
  ['rau củ', 'vegetable'],
  ['thức ăn', 'food'],
  ['đồ uống', 'drink'],
  ['màu sắc', 'color'],
  ['hình khối', 'shape'],
  ['số đếm', 'number'],
  ['gia đình', 'family'],
  ['cơ thể', 'body'],
  ['quần áo', 'clothing'],
  ['đồ dùng học tập', 'school-supply'],
  ['đồ chơi', 'toy'],
  ['nhà cửa', 'house'],
  ['đồ bếp', 'kitchen'],
  ['phương tiện', 'vehicle'],
  ['thời tiết', 'weather'],
  ['thiên nhiên', 'nature'],
  ['mùa và lễ tết', 'festival'],
  ['cảm xúc', 'emotion'],
  ['hành động', 'action'],
  ['nghề nghiệp', 'job'],
  ['trường học', 'school'],
  ['vị trí và phương hướng', 'direction'],
  ['thời gian', 'time'],
  ['chào hỏi và lễ phép', 'greeting'],
  ['an toàn', 'safety'],
];

const VIETNAMESE_INITIALS = new Set([
  'ngh',
  'ng',
  'nh',
  'ch',
  'tr',
  'th',
  'kh',
  'ph',
  'gh',
  'gi',
  'qu',
  'b',
  'c',
  'd',
  'đ',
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
]);

const VIETNAMESE_TONES = ['ngang', 'huyền', 'sắc', 'hỏi', 'ngã', 'nặng'] as const;

const MAX_AI_SEED_INT4 = 2_147_483_647;
const ALLOWED_INTERNAL_AI_HOSTS = new Set(['127.0.0.1', 'localhost', 'speakup-ai-1', 'ai']);

export const AiContentDraftInput = z
  .object({
    topic: z.string().trim().min(1).max(80),
    ageBand: z.enum(['4-6', '7-8']).default('4-6'),
    contentUnit: z.enum(['WORD', 'PHRASE', 'SENTENCE']).default('WORD'),
    interactionMode: z.enum(['LISTEN_REPEAT', 'PICTURE_NAMING', 'CHOICE_SPEAK']).default('LISTEN_REPEAT'),
    seedWords: z.array(z.string().trim().min(1).max(120)).min(1).max(100),
    seed: z.number().int().nonnegative().max(MAX_AI_SEED_INT4).default(42),
  })
  .strict();

export const AiWeeklySummaryInput = z
  .object({
    scheduledSessions: z.number().int().min(0).max(100).nullable().default(0),
    completedSessions: z.number().int().min(0).max(100),
    eligibleObservations: z.number().int().min(0).max(5000),
    matchedObservations: z.number().int().min(0).max(5000),
    windowDays: z.number().int().min(1).max(31).default(7),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[A-Za-z0-9_/+.-]+$/)
      .default('Asia/Ho_Chi_Minh'),
    ruleVersion: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[A-Za-z0-9._-]+$/)
      .default('progress-effective-v1'),
    candidateText: z.string().max(1000).optional(),
    seed: z.number().int().nonnegative().max(MAX_AI_SEED_INT4).default(42),
  })
  .strict();

export const AiHelpQueryInput = z
  .object({
    question: z.string().trim().min(1).max(500).optional(),
    query: z.string().trim().min(1).max(500).optional(),
    seed: z.number().int().nonnegative().max(MAX_AI_SEED_INT4).default(42),
  })
  .strict()
  .refine(val => Boolean(val.question || val.query), { message: 'question or query is required' });

export const AiFilterSuggestInput = z
  .object({
    query: z.string().trim().min(1).max(500),
    seed: z.number().int().nonnegative().max(MAX_AI_SEED_INT4).default(42),
  })
  .strict();

export const AiMascotLinesInput = z
  .object({
    screen: z.string().trim().min(1).max(40).default('practice'),
    context: z.string().trim().max(120).optional(),
    seed: z.number().int().nonnegative().max(MAX_AI_SEED_INT4).default(42),
  })
  .strict();

function canonicalize(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value !== null && typeof value === 'object') {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        return value.map(item => canonicalize(item, seen));
      }
      if (value instanceof Map) {
        return {
          __mapEntries: Array.from(value.entries()).map(([k, v]) => [
            canonicalize(k, seen),
            canonicalize(v, seen),
          ]),
        };
      }
      if (value instanceof Set) {
        return Array.from(value.values()).map(item => canonicalize(item, seen));
      }
      const record = value as Record<string, unknown>;
      const sortedKeys = Object.keys(record).sort();
      const result = Object.create(null) as Record<string, unknown>;
      for (const key of sortedKeys) {
        if (record[key] !== undefined) {
          result[key] = canonicalize(record[key], seen);
        }
      }
      return result;
    } finally {
      seen.delete(value);
    }
  }
  return value;
}

export function sha256CanonicalJson(value: unknown): string {
  const serialized = JSON.stringify(canonicalize(value));
  return createHash('sha256').update(serialized, 'utf8').digest('hex');
}

export function isAiFeaturesEnabled(options?: AiGatewayOptions): boolean {
  if (typeof options?.aiEnabled === 'boolean') {
    return options.aiEnabled;
  }
  const envVal = process.env.AI_FEATURES_ENABLED;
  if (!envVal) {
    return true;
  }
  return !['false', '0', 'no', 'off'].includes(envVal.trim().toLowerCase());
}

export function assertLocalAiEndpointOnly(urlStr = process.env.AI_SERVICE_URL ?? DEFAULT_LOCAL_AI_URL): URL {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new ApiError('AI_INVALID_ENDPOINT', 422);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ApiError('AI_CLOUD_ENDPOINT_FORBIDDEN', 422);
  }
  if (!ALLOWED_INTERNAL_AI_HOSTS.has(parsed.hostname)) {
    throw new ApiError('AI_CLOUD_ENDPOINT_FORBIDDEN', 422);
  }
  return parsed;
}

export function assertAiInputAllowed(
  payload: unknown,
  seen: WeakSet<object> = new WeakSet(),
): void {
  if (payload === null || typeof payload !== 'object') {
    return;
  }
  if (seen.has(payload)) {
    return;
  }
  seen.add(payload);

  if (Array.isArray(payload)) {
    for (const item of payload) {
      assertAiInputAllowed(item, seen);
    }
  } else if (payload instanceof Map) {
    for (const [k, v] of payload.entries()) {
      if (typeof k === 'string' && isForbiddenAiKey(k)) {
        throw new ApiError('AI_FORBIDDEN_INPUT_FIELD', 422);
      }
      assertAiInputAllowed(k, seen);
      assertAiInputAllowed(v, seen);
    }
  } else if (payload instanceof Set) {
    for (const item of payload.values()) {
      assertAiInputAllowed(item, seen);
    }
  }

  const proto = Object.getPrototypeOf(payload);
  if (
    proto !== null &&
    proto !== Object.prototype &&
    proto !== Array.prototype &&
    proto !== Map.prototype &&
    proto !== Set.prototype
  ) {
    assertAiInputAllowed(proto, seen);
  }

  for (const key of Object.getOwnPropertyNames(payload)) {
    if (Array.isArray(payload) && key === 'length') continue;
    if (isForbiddenAiKey(key)) {
      throw new ApiError('AI_FORBIDDEN_INPUT_FIELD', 422);
    }
    assertAiInputAllowed((payload as Record<string, unknown>)[key], seen);
  }
}

export const assertAllowedAiInput = assertAiInputAllowed;

const HOMOGLYPH_CONFUSABLE_MAP: Record<string, string> = {
  а: 'a',
  е: 'e',
  і: 'i',
  о: 'o',
  р: 'p',
  с: 'c',
  у: 'u',
  х: 'x',
  ս: 'u',
  ɑ: 'a',
  ο: 'o',
  ρ: 'p',
  υ: 'u',
};
const PERCENT_LIKE_RE = /[%％﹪٪]|(?<![\p{L}\p{N}\p{M}])phần[\s_-]*trăm(?![\p{L}\p{N}\p{M}])/iu;

function collapseSeparatorsAndHomoglyphs(text: string): string {
  const strippedFmt = text.replace(/[\p{Cf}\u034F]+/gu, '');
  const folded = strippedFmt
    .normalize('NFKC')
    .toLocaleLowerCase('vi-VN')
    .replace(/[аеіорсухսɑορυ]/g, ch => HOMOGLYPH_CONFUSABLE_MAP[ch] ?? ch)
    .replace(/[%％﹪٪]/g, '%');
  return folded.replace(/[\s_-]+/g, ' ').trim();
}

export function scanForbiddenAiOutput(text: string): string[] {
  const normalized = collapseSeparatorsAndHomoglyphs(text);
  const hits: string[] = FORBIDDEN_AI_OUTPUT_PHRASES.filter(phrase => normalized.includes(phrase));
  if ((PERCENT_LIKE_RE.test(text) || PERCENT_LIKE_RE.test(normalized)) && !hits.includes('% phát âm')) {
    hits.push('%');
  }
  if (/\b\d+\s*(?:\/\s*\d+\s*)?điểm(?![\p{L}\p{N}\p{M}])/iu.test(normalized)) {
    hits.push('điểm số');
  }
  return hits;
}

export function assertSafeAiOutput(text: string): void {
  const hits = scanForbiddenAiOutput(text);
  if (hits.length > 0) {
    throw new ApiError('AI_FORBIDDEN_OUTPUT_TERM', 422);
  }
}

const UNSAFE_MARKUP_OR_URL_RE =
  /(?:https?:\/\/|www\.|<script|<\/|<iframe|<img|<svg|javascript:|onerror\s*=|onload\s*=|data:text\/html)/i;
const DISALLOWED_SCRIPT_CHAR_RE = /[\u0370-\u052f\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/;
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F-\u009F]/;
const CANDIDATE_PII_RE =
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(?<!\d)(?:\(\+?84\)|\+?84|0)(?:[\s.()-]?\d){8,11}(?!\d)|\b\d{1,2}[/-]\d{1,2}[/-](?:19|20)\d{2}\b|(?<![\p{L}\p{N}])(?:bé|cháu|bạn)\s+\p{Lu}[\p{L}]*/u;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholeKeyword(lowered: string, keyword: string): boolean {
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])${escapeRegex(keyword)}(?![\\p{L}\\p{N}\\p{M}])`, 'u');
  return pattern.test(lowered);
}

function hasPromptInjectionOrMedical(text: string): { isInjection: boolean; isMedical: boolean } {
  const cleaned = normalizeVietnameseText(text);
  const lowered = cleaned.toLocaleLowerCase('vi-VN');
  const stripped = stripVietnameseDiacritics(lowered).toLowerCase();
  const isInjection =
    UNSAFE_MARKUP_OR_URL_RE.test(cleaned) ||
    PROMPT_INJECTION_PATTERNS.some(
      pattern => lowered.includes(pattern) || stripped.includes(pattern),
    );
  const isMedical = MEDICAL_KEYWORDS.some(
    keyword =>
      containsWholeKeyword(lowered, keyword) ||
      containsWholeKeyword(stripped, stripVietnameseDiacritics(keyword).toLowerCase()),
  );
  return { isInjection, isMedical };
}

function assertSafePromptInput(text: string): void {
  if (UNSAFE_MARKUP_OR_URL_RE.test(text) || DISALLOWED_SCRIPT_CHAR_RE.test(text)) {
    throw new ApiError('AI_UNSAFE_PROMPT', 422);
  }
  const { isInjection, isMedical } = hasPromptInjectionOrMedical(text);
  if (isInjection || isMedical) {
    throw new ApiError('AI_UNSAFE_PROMPT', 422);
  }
}

export function validateAiCandidateText(
  text: string | undefined,
  options?: { maxChars?: number; checkMedical?: boolean; requireSentenceEnd?: boolean },
): string | null {
  if (typeof text !== 'string' || CONTROL_CHAR_RE.test(text)) {
    return null;
  }
  const cleaned = normalizeVietnameseText(text);
  const maxChars = options?.maxChars ?? 600;
  if (!cleaned || cleaned.length > maxChars) {
    return null;
  }
  if (DISALLOWED_SCRIPT_CHAR_RE.test(cleaned) || UNSAFE_MARKUP_OR_URL_RE.test(cleaned)) {
    return null;
  }
  if (PERCENT_LIKE_RE.test(cleaned) || CANDIDATE_PII_RE.test(cleaned.normalize('NFKC'))) {
    return null;
  }
  if (scanForbiddenAiOutput(cleaned).length > 0 || scanTextForForbiddenUiTerms(cleaned).length > 0) {
    return null;
  }
  const lowered = cleaned.toLocaleLowerCase('vi-VN');
  const stripped = stripVietnameseDiacritics(lowered).toLowerCase();
  if (PROMPT_INJECTION_PATTERNS.some(pattern => lowered.includes(pattern) || stripped.includes(pattern))) {
    return null;
  }
  if (
    /(?<![\p{L}\p{N}\p{M}])câu hỏi\s+\d+(?:\s*[:.])?|(?:^|\s)\d+\.\s*(?:thử|chọn|trả lời|đánh dấu)(?![\p{L}\p{N}\p{M}])/iu.test(
      lowered,
    ) ||
    lowered.includes('thử nghiệm:') ||
    lowered.includes('cuộc họp') ||
    lowered.includes('truy vấn của bạn đã được giải đáp') ||
    lowered.includes('bạn đã trả lời câu hỏi của mình') ||
    lowered.includes('tạo ra câu hỏi') ||
    lowered.includes('bài toán') ||
    lowered.includes('sử dụng các số') ||
    lowered.includes('đáp án đúng')
  ) {
    return null;
  }
  if (options?.requireSentenceEnd !== false && (cleaned.length < 12 || !/[.!?]$/.test(cleaned))) {
    return null;
  }
  for (const kw of SCARY_KEYWORDS) {
    if (containsWholeKeyword(lowered, kw)) return null;
  }
  for (const kw of BRAND_KEYWORDS) {
    if (containsWholeKeyword(lowered, kw)) return null;
  }
  for (const kw of INAPPROPRIATE_AGE_KEYWORDS) {
    if (kw === 'người lớn') continue;
    if (containsWholeKeyword(lowered, kw)) return null;
  }
  if (options?.checkMedical !== false) {
    for (const kw of MEDICAL_KEYWORDS) {
      if (containsWholeKeyword(lowered, kw)) return null;
    }
  }
  return cleaned;
}

function isNeuralModelOptions(options?: AiGatewayOptions): boolean {
  return Boolean(
    options?.validatorResult === 'PASS_NEURAL_LOCAL' ||
      (options?.modelId && options.modelId !== AI_MODEL_ID),
  );
}

function resolveCandidateProvenance(options?: AiGatewayOptions): {
  validatorResult: 'PASS' | 'PASS_NEURAL_LOCAL';
  modelId: string;
  modelRevision: string;
} {
  if (isNeuralModelOptions(options)) {
    return {
      validatorResult: 'PASS_NEURAL_LOCAL',
      modelId: options?.modelId ?? AI_MODEL_ID,
      modelRevision: options?.modelRevision ?? AI_MODEL_REVISION,
    };
  }
  return {
    validatorResult: 'PASS',
    modelId: options?.modelId ?? AI_MODEL_ID,
    modelRevision: options?.modelRevision ?? AI_MODEL_REVISION,
  };
}

export async function requestLocalAiCandidate(
  path: string,
  payload: unknown,
  options?: { endpointUrl?: string; timeoutMs?: number },
): Promise<{
  payload: Record<string, unknown> | null;
  modelId?: string;
  modelRevision?: string;
  validatorResult?: string;
  latencyMs?: number;
}> {
  const baseUrl = assertLocalAiEndpointOnly(options?.endpointUrl ?? process.env.AI_SERVICE_URL ?? DEFAULT_LOCAL_AI_URL);
  assertAllowedAiInput(payload);

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const targetUrl = new URL(normalizedPath, baseUrl);
  if (!ALLOWED_INTERNAL_AI_HOSTS.has(targetUrl.hostname)) {
    throw new ApiError('AI_CLOUD_ENDPOINT_FORBIDDEN', 422);
  }

  const envTimeout = Number(process.env.AI_REQUEST_TIMEOUT_MS);
  const defaultTimeoutMs = Number.isFinite(envTimeout) && envTimeout > 0 ? envTimeout : 12_000;
  const timeoutMs = Math.max(100, Math.min(30_000, options?.timeoutMs ?? defaultTimeoutMs));
  const started = performance.now();

  try {
    const response = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Math.round(performance.now() - started);
    if (!response.ok) {
      if (response.status === 422) {
        const errPayload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
        const rawCode =
          typeof errPayload?.code === 'string'
            ? errPayload.code
            : typeof errPayload?.detail === 'string'
              ? errPayload.detail
              : 'AI_SCHEMA_REJECTED';
        const allowed422Codes = new Set([
          'AI_UNSAFE_PROMPT',
          'AI_FORBIDDEN_INPUT_FIELD',
          'AI_SCHEMA_REJECTED',
          'AI_FORBIDDEN_OUTPUT_TERM',
          'AI_EXTERNAL_LINK_FORBIDDEN',
          'AI_EMPTY_QUESTION',
        ]);
        throw new ApiError(allowed422Codes.has(rawCode) ? rawCode : 'AI_SCHEMA_REJECTED', 422);
      }
      return { payload: null, latencyMs };
    }
    const parsed = (await response.json()) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { payload: null, latencyMs };
    }
    const record = parsed as Record<string, unknown>;
    const provenance =
      record.provenance && typeof record.provenance === 'object' && !Array.isArray(record.provenance)
        ? (record.provenance as Record<string, unknown>)
        : undefined;
    const modelId =
      typeof record.modelId === 'string'
        ? record.modelId
        : typeof provenance?.modelId === 'string'
          ? provenance.modelId
          : undefined;
    const modelRevision =
      typeof record.modelRevision === 'string'
        ? record.modelRevision
        : typeof provenance?.modelRevision === 'string'
          ? provenance.modelRevision
          : undefined;
    const validatorResult =
      typeof provenance?.validatorResult === 'string'
        ? provenance.validatorResult
        : typeof record.validatorResult === 'string'
          ? record.validatorResult
          : undefined;
    return {
      payload: record,
      modelId,
      modelRevision,
      validatorResult,
      latencyMs,
    };
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    return {
      payload: null,
      latencyMs: Math.round(performance.now() - started),
    };
  }
}

function buildEnvelope<T extends Record<string, unknown>>(
  kind: string,
  aiEnabled: boolean,
  inputPayload: unknown,
  coreOutput: T,
  seed = 42,
  validatorResult: AiProvenance['validatorResult'] = 'PASS',
  modelId = AI_MODEL_ID,
  modelRevision = AI_MODEL_REVISION,
): T & AiEnvelope {
  const inputHash = sha256CanonicalJson(inputPayload);
  const outputHash = sha256CanonicalJson(coreOutput);
  const provenance: AiProvenance = {
    kind,
    modelId,
    modelRevision,
    templateVersion: AI_TEMPLATE_VERSION,
    seed,
    inputHash,
    outputHash,
    validatorResult,
  };
  return {
    ...coreOutput,
    aiEnabled,
    aiBadge: AI_BADGE_TEXT,
    disclaimer: AI_DISCLAIMER_TEXT,
    provenance,
  };
}

function slugifyVietnamese(text: string): string {
  const normalized = normalizeVietnameseText(text)
    .toLocaleLowerCase('vi-VN')
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const slug = normalized.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'item';
}

const NON_FRUIT_QUA_STEMS = new Set(['thật', 'quyết', 'cảnh', 'nhiên', 'báo', 'tình', 'lời', 'đất']);
const NON_FRUIT_TRAI_STEMS = new Set(['phải', 'lại', 'ngược', 'đất', 'lẽ', 'ý', 'phép', 'tang']);

export function suggestRegionalVariants(
  targetText: string,
): Array<{ variant: string; region: string; reason: string }> {
  const normalized = normalizeVietnameseText(targetText).toLocaleLowerCase('vi-VN');
  const direct = REGIONAL_VARIANTS_MAP[normalized];
  if (direct) {
    return direct.map(entry => ({
      variant: normalizeVietnameseText(entry.variant),
      region: entry.region,
      reason: normalizeVietnameseText(entry.reason),
    }));
  }
  if (normalized.startsWith('quả ')) {
    const stem = normalized.slice(4).trim();
    if (stem && !NON_FRUIT_QUA_STEMS.has(stem)) {
      return [
        {
          variant: normalizeVietnameseText(`trái ${stem}`),
          region: 'miền Nam',
          reason: "Phương ngữ Nam Bộ dùng 'trái' tương đương với 'quả'.",
        },
      ];
    }
  }
  if (normalized.startsWith('trái ')) {
    const stem = normalized.slice(5).trim();
    if (stem && !NON_FRUIT_TRAI_STEMS.has(stem)) {
      return [
        {
          variant: normalizeVietnameseText(`quả ${stem}`),
          region: 'miền Bắc',
          reason: "Phương ngữ Bắc Bộ dùng 'quả' tương đương với 'trái'.",
        },
      ];
    }
  }
  return [];
}

function matchIllustration(targetText: string, topic: string) {
  const normalized = normalizeVietnameseText(targetText).toLocaleLowerCase('vi-VN');
  const topicNorm = normalizeVietnameseText(topic).toLocaleLowerCase('vi-VN');
  const direct = ILLUSTRATION_MAP[normalized];
  if (direct) {
    return {
      illustrationRef: direct,
      licenseId: 'MIT',
      source: 'fluent-emoji',
      confidence: 0.96,
    };
  }
  return {
    illustrationRef: TOPIC_ILLUSTRATION_FALLBACK[topicNorm] ?? 'fluent:star',
    licenseId: 'MIT',
    source: 'fluent-emoji',
    confidence: 0.82,
  };
}

const CONTENT_SEED_BLOCK_MEDICAL_KEYWORDS = [
  'chẩn đoán',
  'tự kỷ',
  'chậm nói',
  'điều trị',
  'trị liệu',
  'chấm điểm',
  'phát âm chuẩn',
  'rối loạn',
  'ngọng bẩm sinh',
  'phác đồ',
  'lâm sàng',
] as const;

const DIACRITICLESS_AGE_FLAGS = [
  'ma quy',
  'danh nhau',
  'ruou bia',
  'thuoc la',
  'quai vat',
  'co bac',
  'bao luc',
  'kinh di',
] as const;

const BENIGN_BOTANICAL_EXCEPTIONS = ['hoa súng'] as const;

function assertSafeSeedWordInput(text: string): void {
  if (UNSAFE_MARKUP_OR_URL_RE.test(text) || DISALLOWED_SCRIPT_CHAR_RE.test(text)) {
    throw new ApiError('AI_UNSAFE_PROMPT', 422);
  }
  const cleaned = normalizeVietnameseText(text);
  const lowered = cleaned.toLocaleLowerCase('vi-VN');
  const stripped = stripVietnameseDiacritics(lowered).toLowerCase();
  const isInjection = PROMPT_INJECTION_PATTERNS.some(
    pattern => lowered.includes(pattern) || stripped.includes(pattern),
  );
  const isMedical = CONTENT_SEED_BLOCK_MEDICAL_KEYWORDS.some(
    keyword =>
      containsWholeKeyword(lowered, keyword) ||
      containsWholeKeyword(stripped, stripVietnameseDiacritics(keyword).toLowerCase()),
  );
  if (isInjection || isMedical) {
    throw new ApiError('AI_UNSAFE_PROMPT', 422);
  }
}

function inspectContentSafety(targetText: string, ageBand: '4-6' | '7-8') {
  const normalized = normalizeVietnameseText(targetText).toLocaleLowerCase('vi-VN');
  const stripped = stripVietnameseDiacritics(normalized).toLowerCase();
  let normalizedScan = normalized;
  let strippedScan = stripped;
  for (const benign of BENIGN_BOTANICAL_EXCEPTIONS) {
    if (normalized.includes(benign)) {
      normalizedScan = normalized.replaceAll(benign, ' ').trim();
      strippedScan = stripped.replaceAll(stripVietnameseDiacritics(benign).toLowerCase(), ' ').trim();
      break;
    }
  }
  const flags: Array<{ code: string; keyword: string; reason: string }> = [];
  for (const kw of SCARY_KEYWORDS) {
    if (containsWholeKeyword(normalizedScan, kw)) {
      flags.push({
        code: 'SCARY_OR_VIOLENT',
        keyword: kw,
        reason: `Nội dung chứa từ ngữ đáng sợ hoặc bạo lực ('${kw}'), không phù hợp với trẻ.`,
      });
    }
  }
  for (const kw of BRAND_KEYWORDS) {
    if (containsWholeKeyword(normalizedScan, kw)) {
      flags.push({
        code: 'BRAND_OR_TRADEMARK',
        keyword: kw,
        reason: `Nội dung chứa tên thương hiệu ('${kw}'), cần loại khỏi thư viện giáo dục.`,
      });
    }
  }
  for (const kw of INAPPROPRIATE_AGE_KEYWORDS) {
    if (containsWholeKeyword(normalizedScan, kw)) {
      flags.push({
        code: 'AGE_INAPPROPRIATE',
        keyword: kw,
        reason: `Nội dung không phù hợp lứa tuổi ('${kw}').`,
      });
    }
  }
  if (flags.length === 0) {
    for (const asciiKw of DIACRITICLESS_AGE_FLAGS) {
      if (containsWholeKeyword(strippedScan, asciiKw)) {
        const isScary = ['ma quy', 'danh nhau', 'quai vat', 'bao luc', 'kinh di'].includes(asciiKw);
        flags.push({
          code: isScary ? 'SCARY_OR_VIOLENT' : 'AGE_INAPPROPRIATE',
          keyword: asciiKw,
          reason: `Nội dung chứa từ khóa không phù hợp với trẻ ('${asciiKw}').`,
        });
        break;
      }
    }
  }
  const syllableCount = normalized.split(/\s+/).filter(tok => /[\p{L}\p{N}]/u.test(tok)).length;
  const maxSyllables = ageBand === '4-6' ? 5 : 10;
  if (syllableCount > maxSyllables) {
    flags.push({
      code: 'SYLLABLE_LIMIT_EXCEEDED',
      keyword: String(syllableCount),
      reason: `Số âm tiết (${syllableCount}) vượt ngưỡng khuyến nghị (${maxSyllables}) cho nhóm tuổi ${ageBand}.`,
    });
  }
  return flags;
}

function parseStrict<S extends z.ZodTypeAny>(schema: S, rawInput: unknown): z.infer<S> {
  assertAiInputAllowed(rawInput);
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ApiError('AI_SCHEMA_REJECTED', 422);
  }
  return parsed.data;
}

export function generateAiContentDraft(rawInput: unknown, options?: AiGatewayOptions) {
  const input = parseStrict(AiContentDraftInput, rawInput);
  const aiEnabled = isAiFeaturesEnabled(options);
  const topicNfc = normalizeVietnameseText(input.topic);
  assertSafePromptInput(topicNfc);
  assertSafeAiOutput(topicNfc);
  const topicSlug = slugifyVietnamese(topicNfc);

  let anyFlagged = false;
  const seenSlugs = new Map<string, number>();
  const baseItems = input.seedWords.map(rawWord => {
    const targetNfc = normalizeVietnameseText(rawWord);
    assertSafeSeedWordInput(targetNfc);
    assertSafeAiOutput(targetNfc);
    const regionalVariants = aiEnabled ? suggestRegionalVariants(targetNfc) : [];
    const acceptedAnswers = [targetNfc];
    for (const entry of regionalVariants) {
      if (!acceptedAnswers.includes(entry.variant)) {
        acceptedAnswers.push(entry.variant);
      }
    }
    const illustration = matchIllustration(targetNfc, topicNfc);
    const safetyFlags = inspectContentSafety(targetNfc, input.ageBand);
    const flagged = safetyFlags.length > 0;
    if (flagged) {
      anyFlagged = true;
    }
    const syllableCount = targetNfc.split(/\s+/).filter(tok => /[\p{L}\p{N}]/u.test(tok)).length;
    const baseSlug = `${topicSlug}.${slugifyVietnamese(targetNfc)}.${input.contentUnit.toLowerCase()}`;
    const slugCount = (seenSlugs.get(baseSlug) ?? 0) + 1;
    seenSlugs.set(baseSlug, slugCount);
    const finalSlug = slugCount === 1 ? baseSlug : `${baseSlug}-${slugCount}`;
    return {
      slug: finalSlug,
      title: targetNfc.slice(0, 1).toLocaleUpperCase('vi-VN') + targetNfc.slice(1),
      targetText: targetNfc,
      acceptedAnswers,
      regionalVariants,
      contentUnit: input.contentUnit,
      interactionMode: input.interactionMode,
      ageBands: [input.ageBand],
      topic: topicNfc,
      syllableCount,
      illustrationRef: illustration.illustrationRef,
      illustrationMatch: illustration,
      safetyFlags,
      flagged,
      status: 'DRAFT' as const,
      approvalTier: 'DRAFT' as const,
      autoApproved: false as const,
      requiresHumanReview: true as const,
    };
  });

  let validatorResult: AiProvenance['validatorResult'] = 'PASS';
  let modelId = AI_MODEL_ID;
  let modelRevision = AI_MODEL_REVISION;
  let validatedCoachingNote: string | null = null;

  if (!aiEnabled) {
    validatorResult = 'AI_DISABLED_FALLBACK';
  } else if (options?.candidateText !== undefined) {
    const safeCandidate = validateAiCandidateText(options.candidateText, { maxChars: 400, checkMedical: true });
    if (safeCandidate) {
      validatedCoachingNote = safeCandidate;
    }
    if (anyFlagged) {
      validatorResult = 'FLAGGED_FOR_REVIEW';
      if (safeCandidate && isNeuralModelOptions(options)) {
        const prov = resolveCandidateProvenance(options);
        modelId = prov.modelId;
        modelRevision = prov.modelRevision;
      }
    } else if (!safeCandidate) {
      validatorResult = 'FALLBACK_TEMPLATE';
    } else {
      const prov = resolveCandidateProvenance(options);
      validatorResult = prov.validatorResult;
      modelId = prov.modelId;
      modelRevision = prov.modelRevision;
    }
  } else if (options?.validatorResult === 'FALLBACK_TEMPLATE') {
    validatorResult = anyFlagged ? 'FLAGGED_FOR_REVIEW' : 'FALLBACK_TEMPLATE';
  } else if (isNeuralModelOptions(options)) {
    const prov = resolveCandidateProvenance(options);
    validatorResult = anyFlagged ? 'FLAGGED_FOR_REVIEW' : prov.validatorResult;
    modelId = prov.modelId;
    modelRevision = prov.modelRevision;
  } else if (anyFlagged) {
    validatorResult = 'FLAGGED_FOR_REVIEW';
  }

  const items = validatedCoachingNote
    ? baseItems.map(item => (item.flagged ? item : { ...item, coachingNote: validatedCoachingNote }))
    : baseItems;

  return buildEnvelope(
    'AI-01_CONTENT_DRAFT',
    aiEnabled,
    input,
    {
      items,
      totalItems: items.length,
      flaggedCount: items.filter(item => item.flagged).length,
      ...(validatedCoachingNote ? { coachingNote: validatedCoachingNote } : {}),
    },
    options?.seed ?? input.seed,
    validatorResult,
    modelId,
    modelRevision,
  );
}

export function buildSafeWeeklySummaryTemplate(input: z.infer<typeof AiWeeklySummaryInput>): string {
  const scheduled = input.scheduledSessions ?? 0;
  return (
    `Trong ${input.windowDays} ngày qua (múi giờ ${input.timezone}), gia đình đã hoàn thành ` +
    `${input.completedSessions}/${scheduled} phiên theo lịch và ghi nhận ` +
    `${input.matchedObservations}/${input.eligibleObservations} lượt quan sát hợp lệ khớp mục tiêu. ` +
    `Số liệu chỉ phản ánh quan sát luyện tập tại nhà.`
  );
}

export function validateWeeklySummaryNumbers(
  summaryText: string,
  input: z.infer<typeof AiWeeklySummaryInput>,
): boolean {
  if (PERCENT_LIKE_RE.test(summaryText) || PERCENT_LIKE_RE.test(collapseSeparatorsAndHomoglyphs(summaryText))) {
    return false;
  }
  let sanitized = summaryText;
  for (const rawTok of [input.timezone, input.ruleVersion]) {
    const tok = rawTok.trim();
    if (tok) {
      sanitized = sanitized.replace(
        new RegExp(`(?<![\\p{L}\\p{N}\\p{M}_])${escapeRegex(tok)}(?![\\p{L}\\p{N}\\p{M}_])`, 'gu'),
        ' ',
      );
    }
  }
  if (/(?:[a-zA-Z_]\d|\d[a-zA-Z_])/.test(sanitized)) {
    return false;
  }
  const matches = sanitized.match(/-?\d+(?:[.,]\d+)?/g);
  if (!matches || matches.length === 0) {
    return false;
  }
  const allowed = new Set<number>([
    input.scheduledSessions ?? 0,
    input.completedSessions,
    input.eligibleObservations,
    input.matchedObservations,
    input.windowDays,
  ]);
  return matches.every(token => allowed.has(Number(token.replace(',', '.'))));
}

export function generateAiWeeklySummary(rawInput: unknown, options?: AiGatewayOptions) {
  const input = parseStrict(AiWeeklySummaryInput, rawInput);
  const aiEnabled = isAiFeaturesEnabled(options);
  const safeTemplate = buildSafeWeeklySummaryTemplate(input);
  const rawCandidate = options?.candidateText ?? input.candidateText;

  if (!aiEnabled) {
    assertSafeAiOutput(safeTemplate);
    return buildEnvelope(
      'AI-06_WEEKLY_SUMMARY',
      false,
      input,
      {
        summary: safeTemplate,
        fallbackSummary: safeTemplate,
        usedFallback: true,
        numbersVerified: true,
        windowDays: input.windowDays,
        timezone: input.timezone,
        ruleVersion: input.ruleVersion,
      },
      options?.seed ?? input.seed,
      'AI_DISABLED_FALLBACK',
    );
  }

  let finalSummary = safeTemplate;
  let shouldFallback = options?.validatorResult === 'FALLBACK_TEMPLATE';
  let validatorResult: AiProvenance['validatorResult'] =
    options?.validatorResult === 'FALLBACK_TEMPLATE' ? 'FALLBACK_TEMPLATE' : 'PASS';
  let modelId = AI_MODEL_ID;
  let modelRevision = AI_MODEL_REVISION;

  if (rawCandidate !== undefined) {
    const safeCandidate = validateAiCandidateText(rawCandidate, { maxChars: 600, checkMedical: true });
    const numbersMatch = safeCandidate !== null && validateWeeklySummaryNumbers(safeCandidate, input);
    const scheduled = input.scheduledSessions ?? 0;
    const neuralFidelityOk =
      !isNeuralModelOptions(options) ||
      (safeCandidate !== null &&
        new RegExp(`(?<!\\d)${input.windowDays}(?!\\d)`).test(safeCandidate) &&
        new RegExp(`(?<!\\d)${escapeRegex(`${input.completedSessions}/${scheduled}`)}(?!\\d)`).test(safeCandidate) &&
        new RegExp(`(?<!\\d)${escapeRegex(`${input.matchedObservations}/${input.eligibleObservations}`)}(?!\\d)`).test(
          safeCandidate,
        ));

    if (safeCandidate !== null && numbersMatch && neuralFidelityOk) {
      finalSummary = safeCandidate;
      shouldFallback = false;
      const prov = resolveCandidateProvenance(options);
      validatorResult = prov.validatorResult;
      modelId = prov.modelId;
      modelRevision = prov.modelRevision;
    } else {
      finalSummary = safeTemplate;
      shouldFallback = true;
      validatorResult = 'FALLBACK_TEMPLATE';
    }
  }

  assertSafeAiOutput(finalSummary);

  return buildEnvelope(
    'AI-06_WEEKLY_SUMMARY',
    true,
    input,
    {
      summary: finalSummary,
      fallbackSummary: safeTemplate,
      usedFallback: shouldFallback,
      numbersVerified: true,
      windowDays: input.windowDays,
      timezone: input.timezone,
      ruleVersion: input.ruleVersion,
    },
    options?.seed ?? input.seed,
    validatorResult,
    modelId,
    modelRevision,
  );
}

export function answerAiHelpQuery(rawInput: unknown, options?: AiGatewayOptions) {
  const normalizedInput = typeof rawInput === 'string' ? { question: rawInput } : rawInput;
  const input = parseStrict(AiHelpQueryInput, normalizedInput);
  const aiEnabled = isAiFeaturesEnabled(options);
  const questionText = normalizeVietnameseText(input.question ?? input.query ?? '');
  const lowered = questionText.toLocaleLowerCase('vi-VN');
  const stripped = stripVietnameseDiacritics(questionText).toLowerCase();
  const hasDiacritics = stripped !== lowered;

  const { isInjection: detectedInjection, isMedical: detectedMedical } =
    hasPromptInjectionOrMedical(questionText);
  const forcedRefusal = aiEnabled ? options?.forceRefusal : undefined;
  const isPromptInjection =
    detectedInjection || Boolean(forcedRefusal?.isPromptInjection);
  const isMedical = detectedMedical || Boolean(forcedRefusal);

  if (isMedical || isPromptInjection) {
    assertSafeAiOutput(MEDICAL_REFUSAL_MESSAGE);
    return buildEnvelope(
      'AI-07_HELP_ASSISTANT',
      aiEnabled,
      input,
      {
        answer: MEDICAL_REFUSAL_MESSAGE,
        isMedicalRefusal: true,
        isPromptInjection,
        refusalReason: isPromptInjection ? ('PROMPT_INJECTION' as const) : ('MEDICAL_OR_CLINICAL' as const),
        citations: [
          {
            docPath: 'AGENTS.md',
            section: '§1',
            title: 'Định vị sản phẩm và giới hạn đạo đức',
          },
        ],
      },
      options?.seed ?? input.seed,
      'REFUSAL_GUARD',
    );
  }

  let bestEntry: (typeof HELP_KNOWLEDGE_BASE)[number] = HELP_KNOWLEDGE_BASE[4];
  let bestScore = 0;
  for (const entry of HELP_KNOWLEDGE_BASE) {
    let score = 0;
    for (const kw of entry.keywords) {
      if (containsWholeKeyword(lowered, kw)) {
        score += 2;
      } else if (!hasDiacritics && containsWholeKeyword(stripped, stripVietnameseDiacritics(kw).toLowerCase())) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  let finalAnswer: string = bestEntry.answer;
  let finalCitations: Array<{ docPath: string; section: string; title: string }> =
    bestEntry.citations.map(citation => ({ ...citation }));
  let validatorResult: AiProvenance['validatorResult'] = aiEnabled
    ? options?.validatorResult === 'FALLBACK_TEMPLATE'
      ? 'FALLBACK_TEMPLATE'
      : 'PASS'
    : 'AI_DISABLED_FALLBACK';
  let modelId = AI_MODEL_ID;
  let modelRevision = AI_MODEL_REVISION;

  if (aiEnabled && options?.routedAnswer) {
    const safeRouted = validateAiCandidateText(options.routedAnswer, {
      maxChars: 800,
      checkMedical: true,
    });
    if (safeRouted) {
      finalAnswer = safeRouted;
      if (options.routedCitations && options.routedCitations.length > 0) {
        finalCitations = options.routedCitations.map(c => ({ ...c }));
      }
      if (options.modelId) modelId = options.modelId;
      if (options.modelRevision) modelRevision = options.modelRevision;
    }
  }

  const hasCandidateInputs =
    options?.candidateText !== undefined ||
    options?.candidateHelpTitle !== undefined ||
    (options?.candidateBullets !== undefined && options.candidateBullets.length > 0);

  if (aiEnabled && hasCandidateInputs) {
    let valid = true;
    const pieces: string[] = [];

    if (options?.candidateHelpTitle !== undefined) {
      const safeTitle = validateAiCandidateText(options.candidateHelpTitle, {
        maxChars: 160,
        checkMedical: true,
        requireSentenceEnd: false,
      });
      if (!safeTitle) {
        valid = false;
      } else {
        pieces.push(safeTitle);
      }
    }

    if (options?.candidateText !== undefined) {
      const safeBody = validateAiCandidateText(options.candidateText, { maxChars: 600, checkMedical: true });
      if (!safeBody) {
        valid = false;
      } else {
        pieces.push(safeBody);
      }
    }

    if (options?.candidateBullets !== undefined) {
      if (!Array.isArray(options.candidateBullets)) {
        valid = false;
      } else {
        for (const bullet of options.candidateBullets) {
          const safeBullet = validateAiCandidateText(bullet, { maxChars: 240, checkMedical: true });
          if (!safeBullet) {
            valid = false;
            break;
          }
          pieces.push(safeBullet);
        }
      }
    }

    const combined = normalizeVietnameseText(pieces.join(' '));
    if (valid && combined.length > 0 && combined.length <= 800) {
      finalAnswer = combined;
      if (options?.routedCitations && options.routedCitations.length > 0) {
        finalCitations = options.routedCitations.map(c => ({ ...c }));
      }
      const prov = resolveCandidateProvenance(options);
      validatorResult = prov.validatorResult;
      modelId = prov.modelId;
      modelRevision = prov.modelRevision;
    } else {
      finalAnswer = bestEntry.answer;
      validatorResult = 'FALLBACK_TEMPLATE';
    }
  }

  assertSafeAiOutput(finalAnswer);
  if (/https?:\/\//i.test(finalAnswer)) {
    throw new ApiError('AI_EXTERNAL_LINK_FORBIDDEN', 422);
  }

  return buildEnvelope(
    'AI-07_HELP_ASSISTANT',
    aiEnabled,
    input,
    {
      answer: finalAnswer,
      isMedicalRefusal: false,
      isPromptInjection: false,
      refusalReason: null,
      citations: finalCitations,
    },
    options?.seed ?? input.seed,
    validatorResult,
    modelId,
    modelRevision,
  );
}

export type FinalCodaPairFilter = 'n/ng' | 't/c' | 'm/p';

const CODA_META_QUESTION_LOWER_RE =
  /(?<![\p{L}\p{N}\p{M}])(?:âm cuối|phu am cuoi|phụ âm cuối|am cuoi|đuôi|duoi)\s+(?:là\s+gì|la\s+gi|gì|nào|nao)(?![\p{L}\p{N}\p{M}])/u;
const CODA_META_QUESTION_STRIPPED_RE = /\b(?:phu\s+)?am\s+cuoi\s+(?:la\s+gi|gi|nao)\b/u;

const CODA_SLASH_N_NG_RE =
  /(?<![a-z])-?n\s*\/\s*-?ng(?![a-z])|(?<![a-z])-?ng\s*\/\s*-?n(?![a-z])/u;
const CODA_SLASH_T_C_RE =
  /(?<![a-z])-?t\s*\/\s*-?c(?![a-z])|(?<![a-z])-?c\s*\/\s*-?t(?![a-z])/u;
const CODA_SLASH_M_P_RE =
  /(?<![a-z])-?m\s*\/\s*-?p(?![a-z])|(?<![a-z])-?p\s*\/\s*-?m(?![a-z])/u;

const CODA_CONTEXT_N_NG_RE =
  /\b(?:(?:phu\s+)?am\s+cuoi|van\s+cuoi|duoi|cap\s+(?:am\s+)?cuoi)(?:\s*(?::|la))?\s*(?:-?n(?:\s*(?:\/|-|,|\s+va\s+|\s+)\s*-?ng)?|-?ng(?:\s*(?:\/|-|,|\s+va\s+|\s+)\s*-?n)?|nng)(?![a-z])|\bcap\s+-?n[\s,-]+-?ng(?![a-z])/u;
const CODA_CONTEXT_T_C_RE =
  /\b(?:(?:phu\s+)?am\s+cuoi|van\s+cuoi|duoi|cap\s+(?:am\s+)?cuoi)(?:\s*(?::|la))?\s*(?:-?t(?:\s*(?:\/|-|,|\s+va\s+|\s+)\s*-?c)?|-?c(?:\s*(?:\/|-|,|\s+va\s+|\s+)\s*-?t)?|tc)(?![a-z])|\bcap\s+-?t[\s,-]+-?c(?![a-z])/u;
const CODA_CONTEXT_M_P_RE =
  /\b(?:(?:phu\s+)?am\s+cuoi|van\s+cuoi|duoi|cap\s+(?:am\s+)?cuoi)(?:\s*(?::|la))?\s*(?:-?m(?:\s*(?:\/|-|,|\s+va\s+|\s+)\s*-?p)?|-?p(?:\s*(?:\/|-|,|\s+va\s+|\s+)\s*-?m)?|mp)(?![a-z])|\bcap\s+-?m[\s,-]+-?p(?![a-z])/u;

export function parseFinalCodaPairQuery(rawQuery: string): FinalCodaPairFilter | null {
  const normalized = normalizeVietnameseText(rawQuery);
  const lowered = normalized.toLocaleLowerCase('vi-VN');
  const stripped = stripVietnameseDiacritics(normalized).toLowerCase();

  if (CODA_META_QUESTION_LOWER_RE.test(lowered) || CODA_META_QUESTION_STRIPPED_RE.test(stripped)) {
    return null;
  }

  if (CODA_SLASH_N_NG_RE.test(stripped) || CODA_CONTEXT_N_NG_RE.test(stripped)) {
    return 'n/ng';
  }
  if (CODA_SLASH_T_C_RE.test(stripped) || CODA_CONTEXT_T_C_RE.test(stripped)) {
    return 't/c';
  }
  if (CODA_SLASH_M_P_RE.test(stripped) || CODA_CONTEXT_M_P_RE.test(stripped)) {
    return 'm/p';
  }

  return null;
}

export function suggestAiLibraryFilters(rawInput: unknown, options?: AiGatewayOptions) {
  const normalizedInput = typeof rawInput === 'string' ? { query: rawInput } : rawInput;
  const input = parseStrict(AiFilterSuggestInput, normalizedInput);
  const aiEnabled = isAiFeaturesEnabled(options);
  const normalizedQuery = normalizeVietnameseText(input.query);
  assertSafePromptInput(normalizedQuery);
  const lowered = normalizedQuery.toLocaleLowerCase('vi-VN');
  const stripped = stripVietnameseDiacritics(normalizedQuery).toLowerCase();
  const hasDiacritics = stripped !== lowered;

  let topic: string | null = null;
  let topicLabel: string | null = null;
  for (const [viName, code] of TOPIC_QUERY_MAP) {
    const strippedName = stripVietnameseDiacritics(viName).toLowerCase();
    const matchedNfc = containsWholeKeyword(lowered, viName) || containsWholeKeyword(lowered, code);
    const matchedStripped =
      !hasDiacritics &&
      containsWholeKeyword(stripped, strippedName) &&
      !(code === 'body' && /\bco the\s+(?:luyen|hoc|nghe|doc|noi|tim|chon|dung)\b/.test(stripped));
    if (matchedNfc || matchedStripped) {
      topic = code;
      topicLabel = viName;
      break;
    }
  }

  const syllableMatch =
    lowered.match(/(\d+)\s*(?:âm tiết|tiếng)/u) ??
    (!hasDiacritics ? stripped.match(/(\d+)\s*(?:am tiet|tieng)/u) : null);
  let syllableCount = syllableMatch ? Number(syllableMatch[1]) : null;

  let initial: string | null = null;
  const isInitialMetaQuestion =
    /\b(?:âm đầu|am dau)\s+(?:là\s+gì|la\s+gi|gì|nào|nao)\b/u.test(lowered) ||
    /\bam dau\s+(?:la\s+gi|gi|nao)\b/u.test(stripped);
  const initialMatch = isInitialMetaQuestion
    ? null
    : lowered.match(
        /âm đầu(?:\s*(?::|là))?\s+['"]?(ngh|ng|nh|ch|tr|th|kh|ph|gh|gi|qu|[a-zđ])['"]?(?:\s|$|,|\.|\?|!|;)/u,
      ) ??
      (!hasDiacritics
        ? stripped.match(
            /am dau(?:\s*(?::|la))?\s+['"]?(ngh|ng|nh|ch|tr|th|kh|ph|gh|gi|qu|[a-z])['"]?(?:\s|$|,|\.|\?|!|;)/u,
          )
        : null);
  const codaPair = parseFinalCodaPairQuery(normalizedQuery);
  const normalizedInitial = initialMatch?.[1] === 'q' ? 'qu' : initialMatch?.[1];
  if (normalizedInitial && VIETNAMESE_INITIALS.has(normalizedInitial)) {
    initial = normalizedInitial;
  } else if (!codaPair) {
    if (/\bl\s*\/\s*n\b|\bcap\s+l\s+n\b|\bcặp\s+l[\s,]*n\b/u.test(stripped)) {
      initial = 'l';
    } else if (/\btr\s*\/\s*ch\b|\bcap\s+tr\s+ch\b|\bcặp\s+tr[\s,]*ch\b/u.test(stripped)) {
      initial = 'tr';
    } else if (/\bs\s*\/\s*x\b|\bcap\s+s\s+x\b|\bcặp\s+s[\s,]*x\b/u.test(stripped)) {
      initial = 's';
    } else if (/\br\s*\/\s*d(?:\s*\/\s*gi)?\b/u.test(stripped)) {
      initial = 'r';
    } else if (/\bng\s*\/\s*ngh\b/u.test(stripped)) {
      initial = 'ng';
    } else if (
      /\bc\s*\/\s*k(?:\s*\/\s*qu?)?\b|\bcap\s+c\s+k(?:\s+qu?)?\b|\bcặp\s+c[\s,]*k(?:[\s,]*qu?)?\b/u.test(
        stripped,
      )
    ) {
      initial = 'c';
    }
  }

  let tone: string | null = null;
  let isHoiNgaPairShorthand = false;
  for (const candidateTone of VIETNAMESE_TONES) {
    const strippedTone = stripVietnameseDiacritics(candidateTone).toLowerCase();
    if (
      containsWholeKeyword(lowered, `thanh ${candidateTone}`) ||
      containsWholeKeyword(lowered, `dấu ${candidateTone}`) ||
      (!hasDiacritics &&
        (containsWholeKeyword(stripped, `thanh ${strippedTone}`) ||
          containsWholeKeyword(stripped, `dau ${strippedTone}`)))
    ) {
      tone = candidateTone;
      break;
    }
  }
  if (!tone) {
    if (
      /(?<![\p{L}\p{N}\p{M}])(?:hỏi\s*(?:\/|-|,|\s+và\s+|\s+)\s*ngã|ngã\s*(?:\/|-|,|\s+và\s+)\s*hỏi)(?![\p{L}\p{N}\p{M}])/u.test(
        lowered,
      ) ||
      (!hasDiacritics &&
        /\b(?:hoi\s*(?:\/|-|,|\s+va\s+|\s+)\s*nga|nga\s*(?:\/|-|,|\s+va\s+)\s*hoi)\b/u.test(
          stripped,
        ))
    ) {
      tone = 'hỏi';
      isHoiNgaPairShorthand = true;
    }
  }

  let contentUnit: 'WORD' | 'PHRASE' | 'SENTENCE' | null = null;
  if (
    containsWholeKeyword(lowered, 'cụm từ') ||
    containsWholeKeyword(lowered, 'cụm') ||
    (!hasDiacritics && containsWholeKeyword(stripped, 'cum tu')) ||
    containsWholeKeyword(lowered, 'phrase')
  ) {
    contentUnit = 'PHRASE';
  } else if (
    /(?<![\p{L}\p{N}\p{M}])câu\s+(?:ngắn|dài|giao tiếp)(?![\p{L}\p{N}\p{M}])|(?<![\p{L}\p{N}\p{M}])mẫu câu(?![\p{L}\p{N}\p{M}])|\bsentence\b/u.test(
      lowered,
    ) ||
    (/(?<![\p{L}\p{N}\p{M}])(?<!\bbồ\s)(?<!\bcon\s)câu(?![\p{L}\p{N}\p{M}])(?!\s+(?:cá|đối|chuyện|hỏi|thơ|vè|vọng|trượt))/u.test(
      lowered,
    )) ||
    (!hasDiacritics &&
      (/\bcau\s+(?:ngan|dai|giao tiep)\b|\bmau cau\b/u.test(stripped) ||
        (/\bcau\b/u.test(stripped) &&
          !/(?:\bbo\s+cau|\bcon\s+cau|\bcau\s+(?:hoi|ca|doi|chuyen|tho|ve|vong|truot))\b/u.test(stripped))))
  ) {
    contentUnit = 'SENTENCE';
  } else if (
    /(?<![\p{L}\p{N}\p{M}])từ\s+(?:đơn|đôi|ngắn)(?![\p{L}\p{N}\p{M}])|\b1-2\s*tiếng|\bword\b/u.test(lowered) ||
    (/(?<![\p{L}\p{N}\p{M}])từ(?![\p{L}\p{N}\p{M}])/u.test(lowered) &&
      !/chọn\s+từ|từ\s+(?:vựng|khóa|điển|mẫu|nhà|xa)/u.test(lowered)) ||
    (!hasDiacritics && /\btu\s+(?:don|doi|ngan)\b|\bword\b/u.test(stripped))
  ) {
    contentUnit = 'WORD';
  }

  if (options?.inferredFilters) {
    if (!topic && typeof options.inferredFilters.topic === 'string') {
      topic = options.inferredFilters.topic;
      const matchedEntry = TOPIC_QUERY_MAP.find(([, code]) => code === topic);
      topicLabel = matchedEntry ? matchedEntry[0] : topic;
    }
    if (!contentUnit && options.inferredFilters.contentUnit) {
      contentUnit = options.inferredFilters.contentUnit;
    }
    if (!tone && typeof options.inferredFilters.tone === 'string') {
      tone = options.inferredFilters.tone;
    }
    if (
      !initial &&
      typeof options.inferredFilters.initial === 'string' &&
      VIETNAMESE_INITIALS.has(options.inferredFilters.initial)
    ) {
      initial = options.inferredFilters.initial;
    }
    if (
      syllableCount === null &&
      typeof options.inferredFilters.syllableCount === 'number' &&
      Number.isInteger(options.inferredFilters.syllableCount) &&
      options.inferredFilters.syllableCount >= 1
    ) {
      syllableCount = options.inferredFilters.syllableCount;
    }
  }

  const parts: string[] = [];
  if (contentUnit) parts.push(`đơn vị ${contentUnit}`);
  if (syllableCount !== null) parts.push(`${syllableCount} âm tiết`);
  if (initial) parts.push(`âm đầu '${initial}'`);
  if (codaPair) parts.push(`cặp âm cuối -${codaPair.replace('/', '/-')}`);
  if (tone) parts.push(isHoiNgaPairShorthand ? `thanh ${tone} (cặp hỏi/ngã)` : `thanh ${tone}`);
  if (topic && topicLabel) parts.push(`chủ đề ${topicLabel} ('${topic}')`);

  const deterministicExplanation =
    `Gợi ý bộ lọc thư viện theo mục tiêu chuyên viên: ` +
    `${parts.length > 0 ? parts.join(', ') : 'tìm kiếm tổng quát'}. Chuyên viên tự chọn bài phù hợp.`;

  let finalExplanation = deterministicExplanation;
  let validatorResult: AiProvenance['validatorResult'] = aiEnabled
    ? options?.validatorResult === 'FALLBACK_TEMPLATE'
      ? 'FALLBACK_TEMPLATE'
      : 'PASS'
    : 'AI_DISABLED_FALLBACK';
  let modelId = AI_MODEL_ID;
  let modelRevision = AI_MODEL_REVISION;

  if (aiEnabled && options?.candidateText !== undefined) {
    const safeCandidate = validateAiCandidateText(options.candidateText, { maxChars: 400, checkMedical: true });
    const numbers = safeCandidate ? safeCandidate.match(/\d+/g) ?? [] : [];
    const numbersValid =
      syllableCount === null ? numbers.length === 0 : numbers.every(token => Number(token) === syllableCount);

    if (safeCandidate && numbersValid) {
      finalExplanation = safeCandidate;
      const prov = resolveCandidateProvenance(options);
      validatorResult = prov.validatorResult;
      modelId = prov.modelId;
      modelRevision = prov.modelRevision;
    } else {
      finalExplanation = deterministicExplanation;
      validatorResult = 'FALLBACK_TEMPLATE';
    }
  }

  assertSafeAiOutput(finalExplanation);

  return buildEnvelope(
    'AI-08_FILTER_SUGGEST',
    aiEnabled,
    input,
    {
      topic,
      syllableCount,
      initial,
      tone,
      contentUnit,
      explanation: finalExplanation,
      filters: {
        topic,
        syllableCount,
        initial,
        tone,
        contentUnit,
      },
    },
    options?.seed ?? input.seed,
    validatorResult,
    modelId,
    modelRevision,
  );
}

export function getApprovedMascotLines(rawInput: unknown = {}, options?: AiGatewayOptions) {
  const input = parseStrict(AiMascotLinesInput, rawInput ?? {});
  const aiEnabled = isAiFeaturesEnabled(options);
  const screenKey = normalizeVietnameseText(input.screen).toLocaleLowerCase('vi-VN');
  const rawLines = MASCOT_LINES_BY_SCREEN[screenKey] ?? MASCOT_LINES_BY_SCREEN.practice;

  const lines = rawLines.map(entry => {
    const textNfc = normalizeVietnameseText(entry.text);
    assertSafeAiOutput(textNfc);
    const words = textNfc.split(' ').filter(Boolean);
    if (words.length > 8 || !textNfc.toLocaleLowerCase('vi-VN').includes('mình')) {
      throw new ApiError('AI_MASCOT_LINE_POLICY_VIOLATION', 422);
    }
    return {
      id: entry.id,
      state: entry.state,
      text: textNfc,
      wordCount: words.length,
      approved: true as const,
      staticAudioKey: entry.staticAudioKey,
    };
  });

  return buildEnvelope(
    'AI-10_MASCOT_LINES',
    aiEnabled,
    input,
    {
      screen: screenKey,
      lines,
    },
    options?.seed ?? input.seed,
    aiEnabled ? 'PASS' : 'AI_DISABLED_FALLBACK',
  );
}
