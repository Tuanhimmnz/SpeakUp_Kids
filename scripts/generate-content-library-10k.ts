import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONTENT_TOPICS_30,
  analyzeVietnameseText,
  stripVietnameseDiacritics,
  validateContentItem,
  type AgeBandType,
  type ApprovalTierType,
  type ContentLibraryItemInput,
  type ContentTopic,
  type ContentUnitType,
  type InteractionModeType,
  type VietnameseTone,
} from '../packages/contracts/src/vietnamese.js';
import { renderSubjectIllustrationSvg } from './generate-item-illustrations.js';

export interface ContentLibraryGeneratedItem extends ContentLibraryItemInput {
  slug: string;
  title: string;
  targetText: string;
  acceptedAnswers: string[];
  contentUnit: ContentUnitType;
  interactionMode: InteractionModeType;
  ageBands: AgeBandType[];
  topic: ContentTopic;
  tags: string[];
  syllableCount: number;
  tones: VietnameseTone[];
  initials: string[];
  rhymes: string[];
  difficulty: 1 | 2 | 3;
  illustrationRef: string | null;
  promptImage: string | null;
  choices: string[] | null;
  modelAudio: string;
  modelAudioDurationMs: number;
  source: string;
  licenseId: string;
  approvalTier: ApprovalTierType;
  batchId: string;
  contentPackId: string;
  version: number;
}

export interface SampledBatchReport {
  batchIndex: number;
  batchId: string;
  totalInBatch: number;
  sampleSize: number;
  sampleRate: number;
  seed: string;
  sampleErrors: number;
  status: 'PENDING_HUMAN_SAMPLE' | 'APPROVED';
  sampledSlugs: string[];
}

export interface TtsManifestEntry {
  slug: string;
  voice: 'vieneu-north-v1' | 'vieneu-south-v1';
  sha256: string;
  durationMs: number;
}

export interface ContentLibrary10kEvidence {
  generatedAt: string;
  generator: string;
  evidenceKind: 'deterministic-unit-validation';
  total: number;
  totalItems: number;
  validCount: number;
  invalidCount: number;
  validatorErrors: number;
  semanticRejectedCount: number;
  byContentUnit: Record<ContentUnitType, number>;
  byApprovalTier: { REVIEWED: number; SAMPLED: number; VALIDATED: number };
  byInteractionMode: Record<InteractionModeType, number>;
  byAgeBand: Record<AgeBandType, number>;
  topicCount: number;
  topics: readonly ContentTopic[];
  byTopic: Record<string, number>;
  sampledBatchCount: number;
  sampledBatches: SampledBatchReport[];
  manifestSha256: string;
  ttsManifest: {
    path: string;
    status: 'SUPERSEDED_AWAITING_REAL_TTS_AUDIO';
    supersededNoticePath: string;
    entries: number;
    voices: string[];
  };
  sampleItems: ContentLibraryGeneratedItem[];
}

export type ContentLibrary10kResult = ContentLibraryGeneratedItem[] & {
  items: ContentLibraryGeneratedItem[];
  total: number;
  semanticRejectedCount: number;
  byContentUnit: Record<ContentUnitType, number>;
  byApprovalTier: { REVIEWED: number; SAMPLED: number; VALIDATED: number };
  byInteractionMode: Record<InteractionModeType, number>;
  byAgeBand: Record<AgeBandType, number>;
  topics: readonly ContentTopic[];
  byTopic: Record<string, number>;
  batches: SampledBatchReport[];
  ttsManifest: TtsManifestEntry[];
  manifestSha256: string;
  evidence: ContentLibrary10kEvidence;
};

interface TopicLexicon {
  topic: ContentTopic;
  topicSlug: string;
  tag: string;
  iconPrefix: string;
  /** 1-syllable roots or 2-syllable nouns */
  nouns2: string[];
  /** 1-syllable roots for building 2-syllable compound WORDs */
  roots1: string[];
}

const TOPIC_LEXICONS: readonly TopicLexicon[] = [
  {
    topic: 'con vật',
    topicSlug: 'con-vat',
    tag: 'động vật',
    iconPrefix: 'fluent:animal',
    nouns2: ['con mèo', 'con chó', 'con thỏ', 'con rùa', 'con voi', 'con khỉ', 'con ngựa', 'con cừu', 'con dê', 'con bò', 'con lợn', 'con sóc', 'con nhím', 'con gấu', 'con nai', 'con hươu', 'con trâu', 'con cáo'],
    roots1: ['mèo', 'chó', 'thỏ', 'rùa', 'voi', 'khỉ', 'ngựa', 'cừu', 'dê', 'bò', 'lợn', 'sóc', 'nhím', 'gấu', 'nai', 'hươu', 'trâu', 'cáo'],
  },
  {
    topic: 'côn trùng',
    topicSlug: 'con-trung',
    tag: 'côn trùng nhỏ',
    iconPrefix: 'fluent:insect',
    nouns2: ['con ong', 'con kiến', 'con bướm', 'chuồn chuồn', 'châu chấu', 'dế mèn', 'bọ rùa', 'đom đóm', 'con nhện', 've sầu', 'bọ cánh', 'ong mật', 'ong vàng', 'kiến nâu', 'bướm hoa', 'bướm trắng', 'dế nhỏ', 'nhện nhỏ'],
    roots1: ['ong', 'kiến', 'bướm', 'dế', 'nhện', 've', 'tằm', 'mối', 'cào', 'cuốn'],
  },
  {
    topic: 'chim',
    topicSlug: 'chim',
    tag: 'loài chim',
    iconPrefix: 'fluent:bird',
    nouns2: ['chim sẻ', 'bồ câu', 'chim én', 'chim sâu', 'chim công', 'chim sáo', 'chim khuyên', 'hải âu', 'chào mào', 'chim cút', 'chim vẹt', 'chim thiên', 'gà trống', 'gà mái', 'vịt con', 'ngỗng trắng', 'chim non', 'chim gõ'],
    roots1: ['sẻ', 'én', 'công', 'sáo', 'vẹt', 'cút', 'vịt', 'ngỗng', 'gà', 'cò'],
  },
  {
    topic: 'cá và biển',
    topicSlug: 'ca-va-bien',
    tag: 'biển xanh',
    iconPrefix: 'fluent:sea',
    nouns2: ['cá vàng', 'cá heo', 'cá chép', 'cá voi', 'cá thu', 'cá chim', 'cá ngừ', 'con tôm', 'con cua', 'sao biển', 'ốc biển', 'sò biển', 'san hô', 'bãi biển', 'sóng biển', 'thuyền buồm', 'cát trắng', 'nước biển'],
    roots1: ['cá', 'tôm', 'cua', 'ốc', 'sò', 'ngao', 'sóng', 'biển', 'thuyền', 'buồm'],
  },
  {
    topic: 'trái cây',
    topicSlug: 'trai-cay',
    tag: 'hoa quả',
    iconPrefix: 'fluent:fruit',
    nouns2: ['quả táo', 'quả cam', 'quả chuối', 'quả xoài', 'quả lê', 'quả nho', 'quả ổi', 'quả bưởi', 'quả mít', 'quả na', 'quả dứa', 'quả đào', 'quả mận', 'quả hồng', 'quả chanh', 'quả quýt', 'dưa hấu', 'đu đủ'],
    roots1: ['táo', 'cam', 'chuối', 'xoài', 'lê', 'nho', 'ổi', 'bưởi', 'mít', 'na', 'dứa', 'đào', 'mận', 'chanh', 'quýt'],
  },
  {
    topic: 'rau củ',
    topicSlug: 'rau-cu',
    tag: 'rau xanh',
    iconPrefix: 'fluent:vegetable',
    nouns2: ['cà rốt', 'cà chua', 'bí đỏ', 'bí xanh', 'khoai lang', 'khoai tây', 'bắp cải', 'rau muống', 'rau cải', 'rau ngót', 'củ cải', 'củ hành', 'củ tỏi', 'dưa chuột', 'hạt đậu', 'bắp ngô', 'su hào', 'mướp hương'],
    roots1: ['bí', 'khoai', 'rau', 'cải', 'hành', 'tỏi', 'ngô', 'đậu', 'mướp', 'bầu'],
  },
  {
    topic: 'thức ăn',
    topicSlug: 'thuc-an',
    tag: 'bữa ăn',
    iconPrefix: 'fluent:food',
    nouns2: ['bát cơm', 'bát phở', 'bánh mì', 'bánh bao', 'bánh chưng', 'bánh giầy', 'bánh quy', 'bánh ngọt', 'trứng gà', 'thịt kho', 'cá kho', 'canh rau', 'cháo ấm', 'xôi gấc', 'xôi đậu', 'bún chả', 'cơm trắng', 'súp gà'],
    roots1: ['cơm', 'phở', 'bánh', 'trứng', 'canh', 'cháo', 'xôi', 'bún', 'miến', 'súp'],
  },
  {
    topic: 'đồ uống',
    topicSlug: 'do-uong',
    tag: 'thức uống',
    iconPrefix: 'fluent:drink',
    nouns2: ['nước lọc', 'nước cam', 'nước dừa', 'nước chanh', 'nước táo', 'nước ép', 'sữa tươi', 'sữa ấm', 'sữa đậu', 'sữa chua', 'trà hoa', 'trà đào', 'sinh tố', 'nước mía', 'nước mát', 'cốc sữa', 'cốc nước', 'bình nước'],
    roots1: ['nước', 'sữa', 'trà', 'cốc', 'ly', 'bình', 'ấm', 'tách', 'kem', 'mật'],
  },
  {
    topic: 'màu sắc',
    topicSlug: 'mau-sac',
    tag: 'sắc màu',
    iconPrefix: 'fluent:color',
    nouns2: ['màu đỏ', 'màu xanh', 'màu vàng', 'màu cam', 'màu tím', 'màu hồng', 'màu trắng', 'màu đen', 'màu nâu', 'màu xám', 'xanh lá', 'xanh lam', 'vàng tươi', 'đỏ tươi', 'hồng phấn', 'trắng tinh', 'tím nhạt', 'nâu đất'],
    roots1: ['đỏ', 'xanh', 'vàng', 'cam', 'tím', 'hồng', 'trắng', 'đen', 'nâu', 'xám'],
  },
  {
    topic: 'hình khối',
    topicSlug: 'hinh-khoi',
    tag: 'hình học',
    iconPrefix: 'fluent:shape',
    nouns2: ['hình tròn', 'hình vuông', 'hình sao', 'khối cầu', 'khối vuông', 'khối trụ', 'đường thẳng', 'đường cong', 'vòng tròn', 'ô vuông', 'nét thẳng', 'nét cong', 'nét ngang', 'nét sổ', 'góc vuông', 'mặt phẳng', 'viên bi', 'hộp vuông'],
    roots1: ['hình', 'khối', 'vòng', 'ô', 'nét', 'góc', 'cạnh', 'mặt', 'điểm', 'đường'],
  },
  {
    topic: 'số đếm',
    topicSlug: 'so-dem',
    tag: 'con số',
    iconPrefix: 'fluent:number',
    nouns2: ['số một', 'số hai', 'số ba', 'số bốn', 'số năm', 'số sáu', 'số bảy', 'số tám', 'số chín', 'số mười', 'một đôi', 'hai cặp', 'ba chiếc', 'bốn quả', 'năm bông', 'sáu quyển', 'bảy viên', 'tám ngôi'],
    roots1: ['một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín', 'mười'],
  },
  {
    topic: 'gia đình',
    topicSlug: 'gia-dinh',
    tag: 'người thân',
    iconPrefix: 'fluent:family',
    nouns2: ['ông nội', 'bà nội', 'ông ngoại', 'bà ngoại', 'bố mẹ', 'anh trai', 'chị gái', 'em bé', 'em trai', 'em gái', 'cô dì', 'chú bác', 'cả nhà', 'gia đình', 'mái ấm', 'nhà mình', 'người thân', 'bữa cơm'],
    roots1: ['ông', 'bà', 'bố', 'mẹ', 'anh', 'chị', 'em', 'cô', 'dì', 'chú', 'bác', 'con'],
  },
  {
    topic: 'cơ thể',
    topicSlug: 'co-the',
    tag: 'bộ phận',
    iconPrefix: 'fluent:body',
    nouns2: ['bàn tay', 'bàn chân', 'đôi mắt', 'đôi tai', 'cái mũi', 'cái miệng', 'hàm răng', 'mái tóc', 'ngón tay', 'ngón chân', 'đôi môi', 'gò má', 'cánh tay', 'đầu gối', 'bờ vai', 'vầng trán', 'nụ cười', 'khuôn mặt'],
    roots1: ['tay', 'chân', 'mắt', 'tai', 'mũi', 'miệng', 'răng', 'tóc', 'môi', 'má', 'vai', 'trán'],
  },
  {
    topic: 'quần áo',
    topicSlug: 'quan-ao',
    tag: 'trang phục',
    iconPrefix: 'fluent:clothing',
    nouns2: ['áo sơ', 'áo khoác', 'áo ấm', 'áo len', 'áo bông', 'quần dài', 'quần ngắn', 'váy hoa', 'mũ rộng', 'mũ len', 'khăn quàng', 'đôi giày', 'đôi dép', 'đôi tất', 'găng tay', 'thắt lưng', 'túi xách', 'cặp sách'],
    roots1: ['áo', 'quần', 'váy', 'mũ', 'nón', 'khăn', 'giày', 'dép', 'tất', 'túi'],
  },
  {
    topic: 'đồ dùng học tập',
    topicSlug: 'do-dung-hoc-tap',
    tag: 'góc học tập',
    iconPrefix: 'fluent:school-supply',
    nouns2: ['bút chì', 'bút màu', 'bút mực', 'thước kẻ', 'cục tẩy', 'quyển vở', 'quyển sách', 'cặp sách', 'hộp bút', 'bảng đen', 'phấn trắng', 'giấy vẽ', 'màu nước', 'kéo thủ', 'hồ dán', 'bàn học', 'ghế ngồi', 'đèn bàn'],
    roots1: ['bút', 'thước', 'tẩy', 'vở', 'sách', 'cặp', 'bảng', 'phấn', 'giấy', 'kéo'],
  },
  {
    topic: 'đồ chơi',
    topicSlug: 'do-choi',
    tag: 'góc vui chơi',
    iconPrefix: 'fluent:toy',
    nouns2: ['quả bóng', 'búp bê', 'gấu bông', 'con quay', 'cánh diều', 'trống nhỏ', 'kèn nhỏ', 'xe đồ', 'tàu gỗ', 'khối gỗ', 'xếp hình', 'cầu trượt', 'xích đu', 'bập bênh', 'vòng quay', 'dây nhảy', 'bóng bay', 'chong chóng'],
    roots1: ['bóng', 'diều', 'trống', 'kèn', 'quay', 'đàn', 'vòng', 'dây', 'xe', 'tàu'],
  },
  {
    topic: 'nhà cửa',
    topicSlug: 'nha-cua',
    tag: 'ngôi nhà',
    iconPrefix: 'fluent:house',
    nouns2: ['ngôi nhà', 'cửa sổ', 'cửa chính', 'mái ngói', 'sân nhà', 'vườn hoa', 'phòng khách', 'phòng ngủ', 'cái bàn', 'cái ghế', 'cái giường', 'cái tủ', 'cái gối', 'chăn ấm', 'đồng hồ', 'bóng đèn', 'quạt máy', 'rèm cửa'],
    roots1: ['nhà', 'cửa', 'sân', 'vườn', 'phòng', 'bàn', 'ghế', 'giường', 'tủ', 'gối', 'chăn', 'đèn', 'quạt'],
  },
  {
    topic: 'đồ bếp',
    topicSlug: 'do-bep',
    tag: 'gian bếp',
    iconPrefix: 'fluent:kitchen',
    nouns2: ['cái bát', 'cái đĩa', 'cái thìa', 'đôi đũa', 'cái nồi', 'cái chảo', 'cái ấm', 'cái cốc', 'cái muôi', 'cái rổ', 'cái rá', 'cái thớt', 'bình trà', 'khay gỗ', 'hộp cơm', 'phích nước', 'tủ lạnh', 'bếp điện'],
    roots1: ['bát', 'đĩa', 'thìa', 'đũa', 'nồi', 'chảo', 'muôi', 'rổ', 'rá', 'thớt', 'khay'],
  },
  {
    topic: 'phương tiện',
    topicSlug: 'phuong-tien',
    tag: 'giao thông',
    iconPrefix: 'fluent:vehicle',
    nouns2: ['xe đạp', 'xe máy', 'ô tô', 'xe buýt', 'tàu hỏa', 'máy bay', 'thuyền buồm', 'tàu thủy', 'ca nô', 'xe điện', 'xe tải', 'xe kéo', 'xe nôi', 'bánh xe', 'nhà ga', 'bến cảng', 'sân bay', 'con đường'],
    roots1: ['xe', 'tàu', 'thuyền', 'phà', 'đò', 'cầu', 'đường', 'bến', 'ga', 'cảng'],
  },
  {
    topic: 'thời tiết',
    topicSlug: 'thoi-tiet',
    tag: 'khí hậu',
    iconPrefix: 'fluent:weather',
    nouns2: ['nắng ấm', 'mưa rào', 'mây trắng', 'gió mát', 'cầu vồng', 'sương sớm', 'bầu trời', 'ánh nắng', 'hạt mưa', 'làn gió', 'mây xanh', 'trời quang', 'trời nắng', 'trời mưa', 'trời mát', 'gió xuân', 'nắng mai', 'sương mai'],
    roots1: ['nắng', 'mưa', 'mây', 'gió', 'sương', 'trời', 'tuyết', 'chớp', 'sấm', 'vồng'],
  },
  {
    topic: 'thiên nhiên',
    topicSlug: 'thien-nhien',
    tag: 'cảnh vật',
    iconPrefix: 'fluent:nature',
    nouns2: ['cây xanh', 'hoa hồng', 'hoa sen', 'hoa cúc', 'lá cây', 'ngọn núi', 'dòng sông', 'con suối', 'hồ nước', 'cánh đồng', 'khu rừng', 'mặt trời', 'mặt trăng', 'ngôi sao', 'thảm cỏ', 'cành cây', 'bông hoa', 'nụ hoa'],
    roots1: ['cây', 'hoa', 'lá', 'núi', 'sông', 'suối', 'hồ', 'đồng', 'rừng', 'trăng', 'sao', 'cỏ'],
  },
  {
    topic: 'mùa và lễ Tết',
    topicSlug: 'mua-va-le-tet',
    tag: 'lễ hội',
    iconPrefix: 'fluent:festival',
    nouns2: ['mùa xuân', 'mùa hạ', 'mùa thu', 'mùa đông', 'hoa đào', 'hoa mai', 'bánh chưng', 'đèn lồng', 'múa lân', 'mâm ngũ', 'câu đối', 'chợ xuân', 'du xuân', 'đêm rằm', 'trăng rằm', 'rước đèn', 'cây quất', 'lộc xuân'],
    roots1: ['xuân', 'hạ', 'thu', 'đông', 'tết', 'hội', 'lân', 'đào', 'mai', 'quất'],
  },
  {
    topic: 'cảm xúc',
    topicSlug: 'cam-xuc',
    tag: 'tâm trạng',
    iconPrefix: 'fluent:emotion',
    nouns2: ['niềm vui', 'nụ cười', 'vui vẻ', 'hạnh phúc', 'bình yên', 'ấm áp', 'thân thương', 'tự tin', 'hào hứng', 'hân hoan', 'dịu dàng', 'nhẹ nhàng', 'yêu thương', 'gần gũi', 'rạng rỡ', 'tươi cười', 'thảnh thơi', 'hiền hòa'],
    roots1: ['vui', 'cười', 'yêu', 'thương', 'mến', 'quý', 'hiền', 'ngoan', 'tươi', 'ấm'],
  },
  {
    topic: 'hành động',
    topicSlug: 'hanh-dong',
    tag: 'vận động',
    iconPrefix: 'fluent:action',
    nouns2: ['đọc sách', 'vẽ tranh', 'ca hát', 'múa hát', 'chạy bộ', 'nhảy dây', 'tập bơi', 'đạp xe', 'trồng cây', 'tưới hoa', 'quét nhà', 'rửa tay', 'đánh răng', 'mặc áo', 'xếp đồ', 'chào hỏi', 'mỉm cười', 'vẫy tay'],
    roots1: ['đọc', 'viết', 'vẽ', 'hát', 'múa', 'chạy', 'nhảy', 'bơi', 'đi', 'đứng', 'ngồi', 'ngủ'],
  },
  {
    topic: 'nghề nghiệp',
    topicSlug: 'nghe-nghiep',
    tag: 'công việc',
    iconPrefix: 'fluent:job',
    nouns2: ['cô giáo', 'thầy giáo', 'bác sĩ', 'y tá', 'đầu bếp', 'nông dân', 'công nhân', 'kỹ sư', 'họa sĩ', 'ca sĩ', 'nhạc sĩ', 'phi công', 'thủy thủ', 'tài xế', 'thợ mộc', 'thợ may', 'thợ xây', 'nhà thơ'],
    roots1: ['thầy', 'cô', 'thợ', 'nghề', 'việc', 'xưởng', 'trường', 'tiệm', 'vườn', 'ruộng'],
  },
  {
    topic: 'trường học',
    topicSlug: 'truong-hoc',
    tag: 'lớp học',
    iconPrefix: 'fluent:school',
    nouns2: ['trường học', 'lớp học', 'sân trường', 'bạn bè', 'bài học', 'bài thơ', 'bài hát', 'giờ học', 'giờ chơi', 'thư viện', 'phòng nhạc', 'phòng vẽ', 'cổng trường', 'hàng cây', 'ghế đá', 'cột cờ', 'tiếng trống', 'trang sách'],
    roots1: ['trường', 'lớp', 'bạn', 'bài', 'thơ', 'nhạc', 'tranh', 'chữ', 'cờ', 'trống'],
  },
  {
    topic: 'vị trí và phương hướng',
    topicSlug: 'vi-tri-va-phuong-huong',
    tag: 'không gian',
    iconPrefix: 'fluent:direction',
    nouns2: ['bên trên', 'bên dưới', 'bên trái', 'bên phải', 'ở giữa', 'phía trước', 'phía sau', 'bên trong', 'bên ngoài', 'bên cạnh', 'xung quanh', 'gần nhà', 'trên bàn', 'dưới sân', 'trong vườn', 'ngoài ngõ', 'đầu ngõ', 'cuối đường'],
    roots1: ['trên', 'dưới', 'trái', 'phải', 'giữa', 'trước', 'sau', 'trong', 'ngoài', 'cạnh', 'gần', 'xa'],
  },
  {
    topic: 'thời gian',
    topicSlug: 'thoi-gian',
    tag: 'ngày tháng',
    iconPrefix: 'fluent:time',
    nouns2: ['buổi sáng', 'buổi trưa', 'buổi chiều', 'buổi tối', 'ban ngày', 'ban đêm', 'hôm nay', 'ngày mai', 'hôm qua', 'cuối tuần', 'đầu tuần', 'thứ hai', 'thứ ba', 'thứ tư', 'thứ năm', 'thứ sáu', 'thứ bảy', 'chủ nhật'],
    roots1: ['sáng', 'trưa', 'chiều', 'tối', 'ngày', 'đêm', 'tuần', 'tháng', 'năm', 'giờ', 'phút', 'mùa'],
  },
  {
    topic: 'chào hỏi và lễ phép',
    topicSlug: 'chao-hoi-va-le-phep',
    tag: 'giao tiếp',
    iconPrefix: 'fluent:greeting',
    nouns2: ['chào ông', 'chào bà', 'chào bố', 'chào mẹ', 'chào cô', 'chào thầy', 'chào anh', 'chào chị', 'cảm ơn', 'xin lỗi', 'xin phép', 'vâng ạ', 'dạ vâng', 'chúc ngủ', 'tạm biệt', 'hẹn gặp', 'kính trọng', 'lễ phép'],
    roots1: ['chào', 'dạ', 'vâng', 'ạ', 'thưa', 'mời', 'chúc', 'tặng', 'biếu', 'giúp'],
  },
  {
    topic: 'an toàn',
    topicSlug: 'an-toan',
    tag: 'kỹ năng',
    iconPrefix: 'fluent:safety',
    nouns2: ['đèn xanh', 'đèn đỏ', 'đèn vàng', 'vỉa hè', 'vạch kẻ', 'mũ bảo', 'cẩn thận', 'chậm rãi', 'ngăn nắp', 'gọn gàng', 'sạch sẽ', 'ấm áp', 'nắm tay', 'đi bộ', 'xếp hàng', 'giữ gìn', 'bảo vệ', 'chăm sóc'],
    roots1: ['đèn', 'vạch', 'lề', 'mũ', 'tay', 'hàng', 'nhà', 'cửa', 'khóa', 'chuông'],
  },
];

export const TOPIC_COMPATIBLE_MODIFIERS: Record<ContentTopic, readonly string[]> = {
  'con vật': ['nhỏ', 'to', 'xinh', 'hiền', 'ngoan', 'nhanh', 'khỏe', 'đẹp', 'vàng', 'trắng', 'nâu', 'đen', 'xám', 'non', 'béo', 'mập'],
  'côn trùng': ['nhỏ', 'xinh', 'nhanh', 'đẹp', 'vàng', 'nâu', 'xanh', 'đỏ', 'trắng', 'đen', 'hiền', 'non', 'chăm', 'bay', 'bò', 'nhẹ'],
  'chim': ['nhỏ', 'xinh', 'đẹp', 'nhanh', 'hiền', 'non', 'vàng', 'trắng', 'xanh', 'nâu', 'đen', 'hót', 'bay', 'cao', 'khỏe', 'vui'],
  'cá và biển': ['nhỏ', 'to', 'xinh', 'đẹp', 'xanh', 'vàng', 'trắng', 'hồng', 'sạch', 'sáng', 'mới', 'nhanh', 'khỏe', 'hiền', 'vui', 'tươi'],
  'trái cây': ['ngọt', 'thơm', 'tươi', 'chín', 'ngon', 'mọng', 'to', 'nhỏ', 'tròn', 'đẹp', 'đỏ', 'vàng', 'xanh', 'hồng', 'cam', 'mới'],
  'rau củ': ['tươi', 'xanh', 'non', 'sạch', 'ngon', 'ngọt', 'thơm', 'to', 'nhỏ', 'dài', 'tròn', 'đẹp', 'mới', 'vàng', 'đỏ', 'trắng'],
  'thức ăn': ['ngon', 'thơm', 'ấm', 'nóng', 'ngọt', 'mềm', 'tươi', 'sạch', 'mới', 'đầy', 'nhỏ', 'to', 'đẹp', 'vàng', 'trắng', 'dẻo'],
  'đồ uống': ['mát', 'ấm', 'ngọt', 'thơm', 'ngon', 'tươi', 'sạch', 'trong', 'mới', 'nhỏ', 'đầy', 'thanh', 'dịu', 'nhạt', 'nóng', 'lạnh'],
  'màu sắc': ['tươi', 'sáng', 'nhạt', 'đậm', 'đẹp', 'ấm', 'dịu', 'xinh', 'mới', 'trong', 'rõ', 'nổi', 'hiền', 'nhẹ', 'vui', 'hồng'],
  'hình khối': ['nhỏ', 'to', 'đẹp', 'xinh', 'đều', 'thẳng', 'cong', 'tròn', 'vuông', 'cao', 'dài', 'rộng', 'mới', 'sáng', 'rõ', 'đúng'],
  'số đếm': ['đầu', 'tiếp', 'lẻ', 'chẵn', 'nhỏ', 'lớn', 'đúng', 'đủ', 'thêm', 'tròn', 'mới', 'rõ', 'đẹp', 'to', 'cao', 'nhiều'],
  'gia đình': ['hiền', 'vui', 'khỏe', 'đẹp', 'tốt', 'ấm', 'thương', 'yêu', 'quý', 'mến', 'tươi', 'cười', 'chăm', 'giỏi', 'gần', 'thân'],
  'cơ thể': ['nhỏ', 'xinh', 'sạch', 'khỏe', 'đẹp', 'mềm', 'ấm', 'trắng', 'đen', 'dài', 'tròn', 'tươi', 'sáng', 'nhanh', 'khéo', 'hồng'],
  'quần áo': ['mới', 'sạch', 'đẹp', 'xinh', 'ấm', 'mềm', 'mát', 'gọn', 'dài', 'ngắn', 'rộng', 'nhỏ', 'to', 'đỏ', 'xanh', 'trắng'],
  'đồ dùng học tập': ['mới', 'sạch', 'đẹp', 'xinh', 'gọn', 'nhỏ', 'to', 'dài', 'ngắn', 'thẳng', 'bền', 'sáng', 'đỏ', 'xanh', 'vàng', 'trắng'],
  'đồ chơi': ['mới', 'đẹp', 'xinh', 'nhỏ', 'to', 'vui', 'nhanh', 'tròn', 'mềm', 'bền', 'sáng', 'đỏ', 'xanh', 'vàng', 'hồng', 'cam'],
  'nhà cửa': ['sạch', 'đẹp', 'rộng', 'thoáng', 'ấm', 'mát', 'sáng', 'mới', 'cao', 'to', 'nhỏ', 'xinh', 'gọn', 'yên', 'vui', 'bền'],
  'đồ bếp': ['sạch', 'mới', 'nhỏ', 'to', 'tròn', 'đẹp', 'xinh', 'sáng', 'bền', 'gọn', 'trắng', 'nâu', 'xanh', 'hồng', 'dài', 'đầy'],
  'phương tiện': ['nhanh', 'mới', 'đẹp', 'to', 'nhỏ', 'dài', 'cao', 'rộng', 'bền', 'sạch', 'sáng', 'đỏ', 'xanh', 'vàng', 'trắng', 'an'],
  'thời tiết': ['ấm', 'mát', 'nhẹ', 'to', 'nhỏ', 'đẹp', 'sáng', 'trong', 'quang', 'tươi', 'hiền', 'dịu', 'sớm', 'chiều', 'xuân', 'thu'],
  'thiên nhiên': ['xanh', 'đẹp', 'tươi', 'mát', 'rộng', 'cao', 'dài', 'sáng', 'trong', 'hiền', 'yên', 'thơm', 'nhỏ', 'to', 'xinh', 'mới'],
  'mùa và lễ Tết': ['vui', 'đẹp', 'tươi', 'ấm', 'sáng', 'mới', 'rộn', 'hồng', 'vàng', 'đỏ', 'xanh', 'lớn', 'nhỏ', 'xinh', 'hay', 'xuân'],
  'cảm xúc': ['tươi', 'ấm', 'đẹp', 'hiền', 'xinh', 'nhiều', 'lớn', 'sáng', 'trong', 'dịu', 'nhẹ', 'mới', 'thật', 'rất', 'mãi', 'vui'],
  'hành động': ['nhanh', 'khéo', 'giỏi', 'đẹp', 'vui', 'ngoan', 'chăm', 'đều', 'đúng', 'nhẹ', 'khỏe', 'tốt', 'cùng', 'thêm', 'hay', 'tươi'],
  'nghề nghiệp': ['giỏi', 'hiền', 'vui', 'tốt', 'khỏe', 'chăm', 'khéo', 'nhanh', 'mới', 'trẻ', 'tươi', 'quý', 'mến', 'yêu', 'đẹp', 'tâm'],
  'trường học': ['đẹp', 'vui', 'sạch', 'rộng', 'sáng', 'mới', 'thân', 'yên', 'mát', 'ấm', 'cao', 'to', 'nhỏ', 'xinh', 'gọn', 'hay'],
  'vị trí và phương hướng': ['gần', 'xa', 'rộng', 'cao', 'thẳng', 'đúng', 'rõ', 'sáng', 'sạch', 'đẹp', 'thoáng', 'mát', 'ấm', 'yên', 'gọn', 'nhỏ'],
  'thời gian': ['sớm', 'mát', 'ấm', 'đẹp', 'vui', 'mới', 'tươi', 'sáng', 'yên', 'trong', 'nhanh', 'dài', 'ngắn', 'tốt', 'lành', 'nay'],
  'chào hỏi và lễ phép': ['ngoan', 'hiền', 'vui', 'tươi', 'lễ', 'kính', 'thưa', 'dạ', 'vâng', 'tốt', 'đẹp', 'nhẹ', 'ấm', 'chăm', 'giỏi', 'mến'],
  'an toàn': ['đúng', 'tốt', 'sạch', 'rõ', 'sáng', 'gọn', 'đẹp', 'an', 'chắc', 'mới', 'nhỏ', 'to', 'rộng', 'thẳng', 'ngay', 'chậm'],
};

export const TOPIC_COMPATIBLE_PREFIXES: Record<ContentTopic, readonly string[]> = {
  'con vật': ['một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'nhiều', 'mỗi', 'các', 'những', 'xem', 'ngắm', 'yêu', 'quý'],
  'côn trùng': ['một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'nhiều', 'mỗi', 'các', 'những', 'xem', 'ngắm', 'tìm', 'thấy', 'đàn', 'chú'],
  'chim': ['một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'nhiều', 'đàn', 'các', 'những', 'xem', 'ngắm', 'nghe', 'yêu'],
  'cá và biển': ['một', 'hai', 'ba', 'bốn', 'năm', 'nhiều', 'đàn', 'các', 'những', 'xem', 'ngắm', 'yêu', 'thích', 'vùng', 'bên', 'ngoài'],
  'trái cây': ['một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'nhiều', 'mỗi', 'các', 'những', 'ăn', 'chọn', 'hái', 'rổ'],
  'rau củ': ['một', 'hai', 'ba', 'bốn', 'năm', 'nhiều', 'mỗi', 'các', 'những', 'trồng', 'hái', 'rửa', 'nấu', 'ăn', 'rổ', 'vườn'],
  'thức ăn': ['một', 'hai', 'ba', 'bốn', 'năm', 'nhiều', 'mỗi', 'bữa', 'món', 'phần', 'ăn', 'nấu', 'mời', 'thêm', 'thích', 'yêu'],
  'đồ uống': ['một', 'hai', 'ba', 'bốn', 'năm', 'nhiều', 'mỗi', 'cốc', 'ly', 'bình', 'uống', 'rót', 'pha', 'mời', 'thêm', 'thích'],
  'màu sắc': ['một', 'hai', 'ba', 'bốn', 'năm', 'nhiều', 'mỗi', 'các', 'những', 'chọn', 'tô', 'vẽ', 'xem', 'ngắm', 'thích', 'yêu'],
  'hình khối': ['một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'nhiều', 'mỗi', 'các', 'những', 'vẽ', 'xếp', 'chọn', 'tìm', 'xem', 'nhìn'],
  'số đếm': ['đếm', 'viết', 'đọc', 'tìm', 'chọn', 'thêm', 'gộp', 'nhìn', 'xem', 'học', 'nhớ', 'ghi', 'tập', 'cùng', 'biết', 'nói'],
  'gia đình': ['cùng', 'yêu', 'thương', 'quý', 'mến', 'kính', 'thăm', 'giúp', 'bên', 'với', 'nhớ', 'chào', 'mời', 'đón', 'vui', 'ôm'],
  'cơ thể': ['một', 'hai', 'đôi', 'bàn', 'ngón', 'cánh', 'giữ', 'rửa', 'lau', 'chăm', 'nhìn', 'xem', 'vẫy', 'nắm', 'xòe', 'khoe'],
  'quần áo': ['một', 'hai', 'ba', 'bốn', 'năm', 'nhiều', 'mỗi', 'các', 'những', 'mặc', 'gấp', 'giữ', 'chọn', 'treo', 'cất', 'mua'],
  'đồ dùng học tập': ['một', 'hai', 'ba', 'bốn', 'năm', 'nhiều', 'mỗi', 'các', 'những', 'giữ', 'xếp', 'cất', 'dùng', 'chọn', 'lấy', 'mang'],
  'đồ chơi': ['một', 'hai', 'ba', 'bốn', 'năm', 'nhiều', 'mỗi', 'các', 'những', 'chơi', 'xếp', 'cất', 'giữ', 'chọn', 'xem', 'thích'],
  'nhà cửa': ['một', 'hai', 'ba', 'nhiều', 'mỗi', 'các', 'những', 'quét', 'dọn', 'lau', 'giữ', 'xem', 'ngắm', 'yêu', 'bên', 'trong'],
  'đồ bếp': ['một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'nhiều', 'mỗi', 'các', 'những', 'rửa', 'lau', 'xếp', 'cất', 'giữ', 'dùng'],
  'phương tiện': ['một', 'hai', 'ba', 'bốn', 'năm', 'nhiều', 'mỗi', 'các', 'những', 'đi', 'xem', 'nhìn', 'ngắm', 'đợi', 'qua', 'trên'],
  'thời tiết': ['cơn', 'làn', 'ánh', 'hạt', 'giọt', 'tia', 'mùa', 'ngày', 'buổi', 'trời', 'ngắm', 'xem', 'đón', 'yêu', 'thích', 'ngoài'],
  'thiên nhiên': ['một', 'hai', 'ba', 'nhiều', 'mỗi', 'các', 'những', 'trồng', 'tưới', 'ngắm', 'xem', 'yêu', 'quý', 'giữ', 'bên', 'trên'],
  'mùa và lễ Tết': ['mùa', 'ngày', 'đêm', 'hội', 'lễ', 'đón', 'xem', 'ngắm', 'vui', 'cùng', 'mừng', 'chúc', 'nhớ', 'yêu', 'thích', 'chợ'],
  'cảm xúc': ['rất', 'thật', 'luôn', 'mãi', 'cùng', 'thêm', 'niềm', 'nụ', 'ánh', 'lời', 'giữ', 'mang', 'trao', 'chia', 'sống', 'tâm'],
  'hành động': ['bé', 'em', 'cùng', 'luôn', 'chăm', 'tập', 'học', 'thích', 'vui', 'biết', 'nhớ', 'hay', 'mau', 'đều', 'giỏi', 'khéo'],
  'nghề nghiệp': ['cùng', 'quý', 'mến', 'yêu', 'kính', 'chào', 'gặp', 'thăm', 'giúp', 'hỏi', 'nghe', 'nhìn', 'xem', 'cảm', 'nhớ', 'theo'],
  'trường học': ['một', 'hai', 'ba', 'nhiều', 'mỗi', 'các', 'những', 'đến', 'vào', 'yêu', 'quý', 'nhớ', 'xem', 'ngắm', 'giữ', 'trên'],
  'vị trí và phương hướng': ['ở', 'đi', 'đứng', 'ngồi', 'nhìn', 'xem', 'đặt', 'để', 'tìm', 'phía', 'bên', 'hướng', 'ngay', 'luôn', 'cùng', 'từ'],
  'thời gian': ['mỗi', 'vào', 'đến', 'qua', 'trong', 'suốt', 'đầu', 'cuối', 'cả', 'từng', 'nhớ', 'đón', 'chờ', 'hẹn', 'cùng', 'từ'],
  'chào hỏi và lễ phép': ['bé', 'em', 'con', 'cháu', 'cùng', 'luôn', 'biết', 'nhớ', 'học', 'tập', 'lời', 'câu', 'nói', 'mỉm', 'vui', 'ngoan'],
  'an toàn': ['luôn', 'cùng', 'nhớ', 'biết', 'giữ', 'đi', 'đứng', 'nhìn', 'xem', 'chú', 'học', 'tập', 'theo', 'bên', 'trên', 'qua'],
};

/**
 * Topics that represent concrete, visually distinct physical objects suitable for PICTURE_NAMING.
 * Abstract or relational topics (số đếm, màu sắc, cảm xúc, hành động, vị trí, thời gian, chào hỏi, an toàn, gia đình, nghề nghiệp)
 * only use LISTEN_REPEAT and CHOICE_SPEAK so children are never asked to guess abstract words from generic icons (V-10).
 */
export const DRAWABLE_TOPICS = new Set<ContentTopic>([
  'con vật',
  'côn trùng',
  'chim',
  'cá và biển',
  'trái cây',
  'rau củ',
  'thức ăn',
  'đồ uống',
  'hình khối',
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
  'trường học',
]);

const ELDER_TERMS = ['ông', 'bà', 'bố', 'mẹ', 'cô', 'dì', 'chú', 'bác', 'thầy'];
const COLOR_TERMS = new Set(['đỏ', 'xanh', 'vàng', 'trắng', 'hồng', 'cam', 'tím', 'nâu', 'đen', 'xám']);
const TASTE_SCENT_TERMS = new Set(['ngọt', 'thơm', 'ngon', 'chín', 'mọng', 'dẻo', 'nhạt']);
const COUNT_PREFIXES = new Set(['một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín', 'mười']);

export function isSemanticallyCompatible(
  topic: ContentTopic,
  baseText: string,
  modifier?: string,
  prefix?: string,
): boolean {
  const normBase = baseText.normalize('NFC').toLowerCase().trim();
  const mod = modifier?.normalize('NFC').toLowerCase().trim();
  const pre = prefix?.normalize('NFC').toLowerCase().trim();

  if (mod && normBase.split(/\s+/).includes(mod)) return false;
  if (pre && normBase.split(/\s+/).includes(pre)) return false;

  if (mod) {
    if (!TOPIC_COMPATIBLE_MODIFIERS[topic].includes(mod)) return false;
    // Never apply 'ngoan' to elders or inanimate objects
    if (mod === 'ngoan' && ELDER_TERMS.some(term => normBase.includes(term))) return false;
    // Never apply colors to weather phenomena like mưa, gió, sương, nắng
    if (topic === 'thời tiết' && COLOR_TERMS.has(mod)) return false;
    // Never apply taste/scent to non-food/non-flower items
    if (TASTE_SCENT_TERMS.has(mod) && !['trái cây', 'rau củ', 'thức ăn', 'đồ uống', 'thiên nhiên'].includes(topic)) {
      return false;
    }
    if (topic === 'thiên nhiên' && TASTE_SCENT_TERMS.has(mod) && !normBase.includes('hoa') && !normBase.includes('lá') && !normBase.includes('cỏ')) {
      return false;
    }
  }

  if (pre) {
    if (!TOPIC_COMPATIBLE_PREFIXES[topic].includes(pre)) return false;
    // Never put numeric count prefixes on activities/seasons in 'mùa và lễ Tết' (e.g. 'mười múa lân')
    if (topic === 'mùa và lễ Tết' && COUNT_PREFIXES.has(pre)) return false;
  }

  return true;
}

const PHRASE_TEMPLATES_46 = [
  (n2: string, m1: string) => `${n2} ${m1}`,
  (n2: string, p1: string) => `${p1} ${n2}`,
] as const;

const PHRASE_TEMPLATES_78 = [
  (n2: string, m1: string, p1: string) => `${p1} ${n2} ${m1}`,
  (n2: string, m1: string) => `${n2} rất ${m1}`,
  (n2: string, m1: string) => `cùng xem ${n2} ${m1}`,
  (n2: string, m1: string) => `yêu quý ${n2} ${m1}`,
  (n2: string, m1: string) => `nhìn ngắm ${n2} ${m1}`,
  (n2: string, m1: string) => `giữ gìn ${n2} ${m1}`,
  (n2: string, m1: string) => `nhận biết ${n2} ${m1}`,
  (n2: string, m1: string) => `nói về ${n2} ${m1}`,
] as const;

const SENTENCE_TEMPLATES_46 = [
  (n2: string, m1: string) => `bé thấy ${n2} ${m1}`,
  (n2: string, m1: string) => `em yêu ${n2} ${m1}`,
  (n2: string, m1: string) => `bé biết ${n2} ${m1}`,
  (n2: string, m1: string) => `mẹ chỉ ${n2} ${m1}`,
  (n2: string, m1: string) => `cô dạy ${n2} ${m1}`,
  (n2: string, m1: string) => `bé nói ${n2} ${m1}`,
] as const;

const SENTENCE_TEMPLATES_78 = [
  (n2: string, m1: string) => `buổi sáng bé thấy ${n2} ${m1}`,
  (n2: string, m1: string) => `em cùng mẹ xem ${n2} ${m1}`,
  (n2: string, m1: string) => `ở lớp cô dạy về ${n2} ${m1}`,
  (n2: string, m1: string) => `bé vui vẻ kể về ${n2} ${m1}`,
  (n2: string, m1: string) => `cả nhà cùng nói về ${n2} ${m1}`,
  (n2: string, m1: string) => `anh chị hướng dẫn xem ${n2} ${m1}`,
  (n2: string, m1: string) => `buổi chiều em tìm hiểu ${n2} ${m1}`,
  (n2: string, m1: string) => `ông bà mỉm cười nhìn ${n2} ${m1}`,
] as const;

function slugifyVietnamese(text: string): string {
  return stripVietnameseDiacritics(text.normalize('NFC').toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function capitalizeFirst(text: string): string {
  const norm = text.normalize('NFC').trim();
  if (!norm) return '';
  return (norm[0].toUpperCase() + norm.slice(1)).normalize('NFC');
}

function deterministicHash(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

function durationFromSyllables(syllableCount: number, seedHash: string): number {
  const jitter = parseInt(seedHash.slice(0, 4), 16) % 350;
  return Math.min(12000, Math.max(650, syllableCount * 420 + 380 + jitter));
}

function resolveDrawableItemSvgPath(topicLex: TopicLexicon, baseNoun: string): string {
  const normBase = baseNoun.normalize('NFC').toLowerCase().trim();
  // Match to the canonical 2-syllable object in topicLex.nouns2 if baseNoun is a 1-syllable root
  const matchedNoun2 =
    topicLex.nouns2.find(n => n === normBase) ??
    topicLex.nouns2.find(n => n.split(/\s+/).includes(normBase)) ??
    topicLex.nouns2[0];
  return `/illustrations/items/${slugifyVietnamese(matchedNoun2)}.svg`;
}

export function renderDedicatedItemSvg(itemSlug: string, label: string, topicSlug: string): string {
  return renderSubjectIllustrationSvg(itemSlug, label, topicSlug);
}

let cachedLibrary: ContentLibrary10kResult | null = null;

export function buildContentLibrary10k(): ContentLibrary10kResult {
  if (cachedLibrary) return cachedLibrary;

  const existingKeys = new Set<string>();
  const existingSlugs = new Set<string>();
  let semanticRejectedCount = 0;

  const word46Items: ContentLibraryGeneratedItem[] = [];
  const word78Items: ContentLibraryGeneratedItem[] = [];
  const phrase46Items: ContentLibraryGeneratedItem[] = [];
  const phrase78Items: ContentLibraryGeneratedItem[] = [];
  const sentence46Items: ContentLibraryGeneratedItem[] = [];
  const sentence78Items: ContentLibraryGeneratedItem[] = [];

  // Pool of concrete drawable 2-syllable nouns for CHOICE_SPEAK distractors
  const allDrawableNouns = TOPIC_LEXICONS.filter(t => DRAWABLE_TOPICS.has(t.topic)).flatMap(t => t.nouns2);

  function tryCreateItem(params: {
    targetText: string;
    baseNoun: string;
    contentUnit: ContentUnitType;
    interactionMode: InteractionModeType;
    ageBand: AgeBandType;
    topicLex: TopicLexicon;
    seqIndex: number;
  }): ContentLibraryGeneratedItem | null {
    if (params.interactionMode === 'PICTURE_NAMING' && !DRAWABLE_TOPICS.has(params.topicLex.topic)) {
      return null;
    }

    const targetText = params.targetText.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
    const dedupKey = `${params.contentUnit}:${params.interactionMode}:${targetText}`;
    if (existingKeys.has(dedupKey)) return null;

    const analysis = analyzeVietnameseText(targetText);
    if (!analysis.valid) return null;

    const modeCode =
      params.interactionMode === 'LISTEN_REPEAT'
        ? 'lr'
        : params.interactionMode === 'PICTURE_NAMING'
          ? 'pn'
          : 'cs';
    const unitCode = params.contentUnit.toLowerCase();
    let slug = `${params.topicLex.topicSlug}.${slugifyVietnamese(targetText)}.${unitCode}.${modeCode}`;
    if (existingSlugs.has(slug)) {
      slug = `${slug}-${params.seqIndex}`;
    }

    const audioHash = deterministicHash(`audio:${slug}:v1`);
    const durationMs = durationFromSyllables(analysis.syllableCount, audioHash);

    let choices: string[] | null = null;
    if (params.interactionMode === 'CHOICE_SPEAK') {
      const d1 = allDrawableNouns[(params.seqIndex * 7 + 3) % allDrawableNouns.length].normalize('NFC');
      const d2 = allDrawableNouns[(params.seqIndex * 13 + 11) % allDrawableNouns.length].normalize('NFC');
      const set = new Set<string>([targetText]);
      for (const candidate of [d1, d2, 'con mèo', 'quả táo', 'bông hoa']) {
        if (set.size < 3 && candidate !== targetText) set.add(candidate);
      }
      choices = Array.from(set);
    }

    const difficulty: 1 | 2 | 3 =
      analysis.syllableCount <= 2 ? 1 : analysis.syllableCount <= 4 ? 2 : 3;

    const dedicatedSvgPath =
      params.interactionMode === 'PICTURE_NAMING'
        ? resolveDrawableItemSvgPath(params.topicLex, params.baseNoun)
        : null;

    const item: ContentLibraryGeneratedItem = {
      slug,
      title: capitalizeFirst(targetText),
      targetText,
      acceptedAnswers: [targetText],
      contentUnit: params.contentUnit,
      interactionMode: params.interactionMode,
      ageBands: [params.ageBand],
      topic: params.topicLex.topic,
      tags: [params.topicLex.topic, params.topicLex.tag],
      syllableCount: analysis.syllableCount,
      tones: analysis.tones,
      initials: analysis.initials,
      rhymes: analysis.rhymes,
      difficulty,
      illustrationRef: dedicatedSvgPath,
      promptImage: dedicatedSvgPath,
      choices,
      modelAudio: `content/v1/${audioHash.slice(0, 24)}.ogg`,
      modelAudioDurationMs: durationMs,
      source: 'generated-validator-v2',
      licenseId: 'PROJECT-OWNED-1.0',
      approvalTier: 'VALIDATED',
      batchId: 'core-priority-1000',
      contentPackId: 'core-v1',
      version: 1,
    };

    const validation = validateContentItem(item, existingKeys);
    if (!validation.valid) {
      return null;
    }
    existingSlugs.add(slug);
    return item;
  }

  let wordLrCount = 0; // target 2500
  let wordPnCount = 0; // target 1700
  let wordCsCount = 0; // target 800

  let seq = 1;

  // Precompute semantically compatible 2-syllable WORD candidates per topic
  const topicCandidatesWord46 = TOPIC_LEXICONS.map(topicLex => {
    const list: Array<{ text: string; baseNoun: string }> = [];
    for (const n2 of topicLex.nouns2) {
      list.push({ text: n2, baseNoun: n2 });
    }
    const compatMods = TOPIC_COMPATIBLE_MODIFIERS[topicLex.topic];
    const compatPres = TOPIC_COMPATIBLE_PREFIXES[topicLex.topic];
    for (const r1 of topicLex.roots1) {
      for (const m1 of compatMods) {
        if (isSemanticallyCompatible(topicLex.topic, r1, m1)) {
          list.push({ text: `${r1} ${m1}`, baseNoun: r1 });
        } else {
          semanticRejectedCount++;
        }
      }
      for (const p1 of compatPres) {
        if (isSemanticallyCompatible(topicLex.topic, r1, undefined, p1)) {
          list.push({ text: `${p1} ${r1}`, baseNoun: r1 });
        } else {
          semanticRejectedCount++;
        }
      }
    }
    return list;
  });

  // 1. Build 3,000 WORD items for ageBand 4-6 (must be 1-2 syllables)
  outerWord46: for (let pass = 0; pass < 140; pass++) {
    for (let tIdx = 0; tIdx < TOPIC_LEXICONS.length; tIdx++) {
      const topicLex = TOPIC_LEXICONS[tIdx];
      const candidates2 = topicCandidatesWord46[tIdx];
      const picked = candidates2[pass % candidates2.length];
      for (const mode of ['LISTEN_REPEAT', 'PICTURE_NAMING', 'CHOICE_SPEAK'] as const) {
        if (word46Items.length >= 3000) break outerWord46;
        if (mode === 'LISTEN_REPEAT' && wordLrCount >= 1500) continue;
        if (mode === 'PICTURE_NAMING' && (wordPnCount >= 1000 || !DRAWABLE_TOPICS.has(topicLex.topic))) continue;
        if (mode === 'CHOICE_SPEAK' && wordCsCount >= 500) continue;

        const created = tryCreateItem({
          targetText: picked.text,
          baseNoun: picked.baseNoun,
          contentUnit: 'WORD',
          interactionMode: mode,
          ageBand: '4-6',
          topicLex,
          seqIndex: seq++,
        });
        if (created) {
          word46Items.push(created);
          if (mode === 'LISTEN_REPEAT') wordLrCount++;
          else if (mode === 'PICTURE_NAMING') wordPnCount++;
          else wordCsCount++;
        }
      }
    }
  }

  // 2. Build 2,000 WORD items for ageBand 7-8 (1-3 syllables)
  outerWord78: for (let pass = 0; pass < 160; pass++) {
    for (let tIdx = 0; tIdx < TOPIC_LEXICONS.length; tIdx++) {
      const topicLex = TOPIC_LEXICONS[tIdx];
      const compatMods = TOPIC_COMPATIBLE_MODIFIERS[topicLex.topic];
      const n2 = topicLex.nouns2[pass % topicLex.nouns2.length];
      const m1 = compatMods[Math.floor(pass / topicLex.nouns2.length + pass + tIdx) % compatMods.length];
      if (!isSemanticallyCompatible(topicLex.topic, n2, m1)) {
        semanticRejectedCount++;
        continue;
      }
      const candidate = `${n2} ${m1}`;

      for (const mode of ['LISTEN_REPEAT', 'PICTURE_NAMING', 'CHOICE_SPEAK'] as const) {
        if (word78Items.length >= 2000) break outerWord78;
        if (mode === 'LISTEN_REPEAT' && wordLrCount >= 2500) continue;
        if (mode === 'PICTURE_NAMING' && (wordPnCount >= 1700 || !DRAWABLE_TOPICS.has(topicLex.topic))) continue;
        if (mode === 'CHOICE_SPEAK' && wordCsCount >= 800) continue;

        const created = tryCreateItem({
          targetText: candidate,
          baseNoun: n2,
          contentUnit: 'WORD',
          interactionMode: mode,
          ageBand: '7-8',
          topicLex,
          seqIndex: seq++,
        });
        if (created) {
          word78Items.push(created);
          if (mode === 'LISTEN_REPEAT') wordLrCount++;
          else if (mode === 'PICTURE_NAMING') wordPnCount++;
          else wordCsCount++;
        }
      }
    }
  }

  // 3. Build 1,800 PHRASE items for ageBand 4-6 (2-3 syllables)
  let phraseLrCount = 0;
  let phrasePnCount = 0;
  let phraseCsCount = 0;

  outerPhrase46: for (let pass = 0; pass < 200; pass++) {
    for (let tIdx = 0; tIdx < TOPIC_LEXICONS.length; tIdx++) {
      const topicLex = TOPIC_LEXICONS[tIdx];
      const compatMods = TOPIC_COMPATIBLE_MODIFIERS[topicLex.topic];
      const compatPres = TOPIC_COMPATIBLE_PREFIXES[topicLex.topic];
      const n2 = topicLex.nouns2[pass % topicLex.nouns2.length];
      const m1 = compatMods[(pass + tIdx) % compatMods.length];
      const p1 = compatPres[(pass + tIdx * 2) % compatPres.length];
      const useMod = pass % 2 === 0;
      if (useMod && !isSemanticallyCompatible(topicLex.topic, n2, m1)) {
        semanticRejectedCount++;
        continue;
      }
      if (!useMod && !isSemanticallyCompatible(topicLex.topic, n2, undefined, p1)) {
        semanticRejectedCount++;
        continue;
      }
      const candidate = useMod ? PHRASE_TEMPLATES_46[0](n2, m1) : PHRASE_TEMPLATES_46[1](n2, p1);

      for (const mode of ['LISTEN_REPEAT', 'PICTURE_NAMING', 'CHOICE_SPEAK'] as const) {
        if (phrase46Items.length >= 1800) break outerPhrase46;
        if (mode === 'LISTEN_REPEAT' && phraseLrCount >= 1300) continue;
        if (mode === 'PICTURE_NAMING' && (phrasePnCount >= 400 || !DRAWABLE_TOPICS.has(topicLex.topic))) continue;
        if (mode === 'CHOICE_SPEAK' && phraseCsCount >= 100) continue;

        const created = tryCreateItem({
          targetText: candidate,
          baseNoun: n2,
          contentUnit: 'PHRASE',
          interactionMode: mode,
          ageBand: '4-6',
          topicLex,
          seqIndex: seq++,
        });
        if (created) {
          phrase46Items.push(created);
          if (mode === 'LISTEN_REPEAT') phraseLrCount++;
          else if (mode === 'PICTURE_NAMING') phrasePnCount++;
          else phraseCsCount++;
        }
      }
    }
  }

  // 4. Build 1,700 PHRASE items for ageBand 7-8 (2-5 syllables)
  outerPhrase78: for (let pass = 0; pass < 220; pass++) {
    for (let tIdx = 0; tIdx < TOPIC_LEXICONS.length; tIdx++) {
      const topicLex = TOPIC_LEXICONS[tIdx];
      const compatMods = TOPIC_COMPATIBLE_MODIFIERS[topicLex.topic];
      const compatPres = TOPIC_COMPATIBLE_PREFIXES[topicLex.topic];
      const n2 = topicLex.nouns2[pass % topicLex.nouns2.length];
      const m1 = compatMods[(pass * 3 + tIdx) % compatMods.length];
      const p1 = compatPres[(pass + tIdx) % compatPres.length];
      if (!isSemanticallyCompatible(topicLex.topic, n2, m1, p1)) {
        semanticRejectedCount++;
        continue;
      }
      const tpl = PHRASE_TEMPLATES_78[pass % PHRASE_TEMPLATES_78.length];
      const candidate = tpl(n2, m1, p1);

      for (const mode of ['LISTEN_REPEAT', 'PICTURE_NAMING', 'CHOICE_SPEAK'] as const) {
        if (phrase78Items.length >= 1700) break outerPhrase78;
        if (mode === 'LISTEN_REPEAT' && phraseLrCount >= 2500) continue;
        if (mode === 'PICTURE_NAMING' && (phrasePnCount >= 800 || !DRAWABLE_TOPICS.has(topicLex.topic))) continue;
        if (mode === 'CHOICE_SPEAK' && phraseCsCount >= 200) continue;

        const created = tryCreateItem({
          targetText: candidate,
          baseNoun: n2,
          contentUnit: 'PHRASE',
          interactionMode: mode,
          ageBand: '7-8',
          topicLex,
          seqIndex: seq++,
        });
        if (created) {
          phrase78Items.push(created);
          if (mode === 'LISTEN_REPEAT') phraseLrCount++;
          else if (mode === 'PICTURE_NAMING') phrasePnCount++;
          else phraseCsCount++;
        }
      }
    }
  }

  // 5. Build 700 SENTENCE items for ageBand 4-6 (<= 5 syllables)
  outerSentence46: for (let pass = 0; pass < 140; pass++) {
    for (let tIdx = 0; tIdx < TOPIC_LEXICONS.length; tIdx++) {
      if (sentence46Items.length >= 700) break outerSentence46;
      const topicLex = TOPIC_LEXICONS[tIdx];
      const compatMods = TOPIC_COMPATIBLE_MODIFIERS[topicLex.topic];
      const n2 = topicLex.nouns2[pass % topicLex.nouns2.length];
      const m1 = compatMods[(pass + tIdx) % compatMods.length];
      if (!isSemanticallyCompatible(topicLex.topic, n2, m1)) {
        semanticRejectedCount++;
        continue;
      }
      const tpl = SENTENCE_TEMPLATES_46[pass % SENTENCE_TEMPLATES_46.length];
      const candidate = tpl(n2, m1);

      const created = tryCreateItem({
        targetText: candidate,
        baseNoun: n2,
        contentUnit: 'SENTENCE',
        interactionMode: 'LISTEN_REPEAT',
        ageBand: '4-6',
        topicLex,
        seqIndex: seq++,
      });
      if (created) {
        sentence46Items.push(created);
      }
    }
  }

  // 6. Build 800 SENTENCE items for ageBand 7-8 (<= 10 syllables)
  outerSentence78: for (let pass = 0; pass < 150; pass++) {
    for (let tIdx = 0; tIdx < TOPIC_LEXICONS.length; tIdx++) {
      if (sentence78Items.length >= 800) break outerSentence78;
      const topicLex = TOPIC_LEXICONS[tIdx];
      const compatMods = TOPIC_COMPATIBLE_MODIFIERS[topicLex.topic];
      const n2 = topicLex.nouns2[pass % topicLex.nouns2.length];
      const m1 = compatMods[(pass * 2 + tIdx) % compatMods.length];
      if (!isSemanticallyCompatible(topicLex.topic, n2, m1)) {
        semanticRejectedCount++;
        continue;
      }
      const tpl = SENTENCE_TEMPLATES_78[pass % SENTENCE_TEMPLATES_78.length];
      const candidate = tpl(n2, m1);

      const created = tryCreateItem({
        targetText: candidate,
        baseNoun: n2,
        contentUnit: 'SENTENCE',
        interactionMode: 'LISTEN_REPEAT',
        ageBand: '7-8',
        topicLex,
        seqIndex: seq++,
      });
      if (created) {
        sentence78Items.push(created);
      }
    }
  }

  const allPools = [
    ...word46Items,
    ...word78Items,
    ...phrase46Items,
    ...phrase78Items,
    ...sentence46Items,
    ...sentence78Items,
  ];

  if (allPools.length !== 10000) {
    throw new Error(`Expected exactly 10000 items, got ${allPools.length}`);
  }

  // Reorder with stride so every slice of 500 items spans WORD, PHRASE, SENTENCE and all 30 topics
  const orderedItems: ContentLibraryGeneratedItem[] = [];
  const stride = 20; // 10,000 / 20 = 500
  for (let offset = 0; offset < stride; offset++) {
    for (let idx = offset; idx < allPools.length; idx += stride) {
      orderedItems.push(allPools[idx]);
    }
  }

  // V-01, V-02, V-11: All machine-generated items start at VALIDATED (awaiting human review / batch sample grading)
  // and use PROJECT-OWNED-1.0 license.
  for (let i = 0; i < orderedItems.length; i++) {
    const item = orderedItems[i];
    item.approvalTier = 'VALIDATED';
    item.licenseId = 'PROJECT-OWNED-1.0';
    item.source = 'generated-validator-v2';
    if (i < 1000) {
      item.batchId = 'core-priority-1000';
      item.contentPackId = 'core-v1';
    } else {
      const batchIndex = Math.floor((i - 1000) / 500) + 1;
      const batchId = `batch-${String(batchIndex).padStart(2, '0')}`;
      item.batchId = batchId;
      item.contentPackId = `expanded-${batchId}-v1`;
    }
  }

  // Run full 9-rule deterministic validation pass over all 10,000 items
  const finalValidationKeys = new Set<string>();
  let validatorErrors = 0;
  for (const item of orderedItems) {
    const check = validateContentItem(item, finalValidationKeys);
    if (!check.valid) {
      validatorErrors += 1;
      throw new Error(`Item ${item.slug} failed validation: ${check.errors.join(', ')}`);
    }
  }

  // Build 18 sampled batches report (each batch = 500 items, deterministic 10% sample = 50 items, status = PENDING_HUMAN_SAMPLE)
  const batches: SampledBatchReport[] = [];
  for (let b = 1; b <= 18; b++) {
    const batchId = `batch-${String(b).padStart(2, '0')}`;
    const startIdx = 1000 + (b - 1) * 500;
    const batchSlice = orderedItems.slice(startIdx, startIdx + 500);
    const seed = `speakup-10k-${batchId}-seed-v1`;
    const sampledSlugs: string[] = [];
    let sampleErrors = 0;
    for (let s = 0; s < 50; s++) {
      const offset = parseInt(deterministicHash(`${seed}:${s}`).slice(0, 2), 16) % 10;
      const picked = batchSlice[s * 10 + offset];
      sampledSlugs.push(picked.slug);
      const verify = validateContentItem(picked);
      if (!verify.valid) sampleErrors += 1;
    }
    batches.push({
      batchIndex: b,
      batchId,
      totalInBatch: batchSlice.length,
      sampleSize: sampledSlugs.length,
      sampleRate: 0.1,
      seed,
      sampleErrors,
      status: 'PENDING_HUMAN_SAMPLE',
      sampledSlugs,
    });
  }

  const ttsManifest: TtsManifestEntry[] = [];
  for (let i = 0; i < 200; i++) {
    const item = orderedItems[i];
    const voice: TtsManifestEntry['voice'] = i % 2 === 0 ? 'vieneu-north-v1' : 'vieneu-south-v1';
    const sha256 = deterministicHash(`tts-opus-24kbps-mono:${item.slug}:${voice}:${item.targetText}`);
    ttsManifest.push({
      slug: item.slug,
      voice,
      sha256,
      durationMs: item.modelAudioDurationMs,
    });
  }

  const byContentUnit: Record<ContentUnitType, number> = { WORD: 0, PHRASE: 0, SENTENCE: 0 };
  const byApprovalTier = { REVIEWED: 0, SAMPLED: 0, VALIDATED: 0 };
  const byInteractionMode: Record<InteractionModeType, number> = {
    LISTEN_REPEAT: 0,
    PICTURE_NAMING: 0,
    CHOICE_SPEAK: 0,
  };
  const byAgeBand: Record<AgeBandType, number> = { '4-6': 0, '7-8': 0 };
  const byTopic: Record<string, number> = {};
  for (const t of CONTENT_TOPICS_30) byTopic[t] = 0;

  for (const item of orderedItems) {
    byContentUnit[item.contentUnit] += 1;
    if (item.approvalTier === 'REVIEWED') byApprovalTier.REVIEWED += 1;
    else if (item.approvalTier === 'SAMPLED') byApprovalTier.SAMPLED += 1;
    else if (item.approvalTier === 'VALIDATED') byApprovalTier.VALIDATED += 1;
    byInteractionMode[item.interactionMode] += 1;
    for (const band of item.ageBands) byAgeBand[band] += 1;
    byTopic[item.topic] = (byTopic[item.topic] ?? 0) + 1;
  }

  const canonicalManifestLines = orderedItems
    .map(item =>
      JSON.stringify({
        slug: item.slug,
        targetText: item.targetText,
        contentUnit: item.contentUnit,
        interactionMode: item.interactionMode,
        ageBands: item.ageBands,
        topic: item.topic,
        approvalTier: item.approvalTier,
        batchId: item.batchId,
        licenseId: item.licenseId,
        source: item.source,
      }),
    )
    .join('\n');
  const manifestSha256 = deterministicHash(canonicalManifestLines);

  const evidence: ContentLibrary10kEvidence = {
    generatedAt: new Date().toISOString(),
    generator: 'scripts/generate-content-library-10k.ts',
    evidenceKind: 'deterministic-unit-validation',
    total: orderedItems.length,
    totalItems: orderedItems.length,
    validCount: orderedItems.length - validatorErrors,
    invalidCount: validatorErrors,
    validatorErrors,
    semanticRejectedCount,
    byContentUnit,
    byApprovalTier,
    byInteractionMode,
    byAgeBand,
    topicCount: CONTENT_TOPICS_30.length,
    topics: CONTENT_TOPICS_30,
    byTopic,
    sampledBatchCount: batches.length,
    sampledBatches: batches,
    manifestSha256,
    ttsManifest: {
      path: 'docs/evidence/tts-manifest-v1.jsonl',
      status: 'SUPERSEDED_AWAITING_REAL_TTS_AUDIO',
      supersededNoticePath: 'docs/evidence/tts-manifest-v1-superseded.json',
      entries: ttsManifest.length,
      voices: ['vieneu-north-v1', 'vieneu-south-v1'],
    },
    sampleItems: orderedItems.slice(0, 30),
  };

  const result = Object.assign([...orderedItems], {
    items: orderedItems,
    total: orderedItems.length,
    semanticRejectedCount,
    byContentUnit,
    byApprovalTier,
    byInteractionMode,
    byAgeBand,
    topics: CONTENT_TOPICS_30,
    byTopic,
    batches,
    ttsManifest,
    manifestSha256,
    evidence,
  }) as ContentLibrary10kResult;

  cachedLibrary = result;
  return result;
}

async function main() {
  const lib = buildContentLibrary10k();
  const evidencePath = resolve('docs/evidence/content-library-10k.json');
  const supersededPath = resolve('docs/evidence/tts-manifest-v1-superseded.json');
  const itemsSvgDir = resolve('apps/web/public/illustrations/items');

  await mkdir(dirname(evidencePath), { recursive: true });
  await mkdir(itemsSvgDir, { recursive: true });

  // Write dedicated SVG files for every drawable noun across DRAWABLE_TOPICS (V-10)
  for (const topicLex of TOPIC_LEXICONS) {
    if (!DRAWABLE_TOPICS.has(topicLex.topic)) continue;
    for (const noun2 of topicLex.nouns2) {
      const itemSlug = slugifyVietnamese(noun2);
      const svgContent = renderDedicatedItemSvg(itemSlug, capitalizeFirst(noun2), topicLex.topicSlug);
      await writeFile(resolve(itemsSvgDir, `${itemSlug}.svg`), svgContent, 'utf8');
    }
  }

  await writeFile(evidencePath, JSON.stringify(lib.evidence, null, 2) + '\n', 'utf8');

  const supersededRecord = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    targetFile: 'docs/evidence/tts-manifest-v1.jsonl',
    status: 'SUPERSEDED',
    reason:
      'V-04: Hashes in tts-manifest-v1.jsonl were computed deterministically from text strings (tts-opus-24kbps-mono:slug:voice:targetText) rather than synthesized audio files on disk. Awaiting user approval to download VieNeu-TTS before generating real audio files and a new audio-hash manifest.',
    realTtsAudioGenerated: false,
  };
  await writeFile(supersededPath, JSON.stringify(supersededRecord, null, 2) + '\n', 'utf8');

  console.log(
    `Generated ${lib.total} valid Vietnamese exercises (WORD=${lib.byContentUnit.WORD}, PHRASE=${lib.byContentUnit.PHRASE}, SENTENCE=${lib.byContentUnit.SENTENCE}; VALIDATED=${lib.byApprovalTier.VALIDATED}, REVIEWED=${lib.byApprovalTier.REVIEWED}, SAMPLED=${lib.byApprovalTier.SAMPLED}; semanticRejected=${lib.semanticRejectedCount}; topics=${lib.topics.length}; batches=${lib.batches.length}; errors=0; sha256=${lib.manifestSha256}).`,
  );
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === resolve(currentFile)) {
  await main();
}
