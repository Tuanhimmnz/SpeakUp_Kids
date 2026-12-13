import 'dotenv/config';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  CONTENT_TOPICS_30,
  CURRICULUM_STAGES,
  DEFAULT_ARTICULATORY_CUES_BY_PAIR,
  Exercise,
  StoryBranchOption,
  analyzeVietnameseText,
  assessContentMediaMetadata,
  curriculumSlugToUuid,
  detectPhonologicalPairGroup,
  isTrueVietnameseMinimalPair,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  stripVietnameseDiacritics,
  validateContentItem,
  type AgeBandType,
  type ContentUnitType,
  type CurriculumStageType,
  type StoryBranchOptionType,
} from '@speakup/contracts';
import { PUBLIC_ROOT, checkContentApprovalReadiness } from '../apps/api/src/content-media.js';
import { seedStarterCatalog } from '../apps/api/src/seed.js';

interface V30ManifestItem {
  slug: string;
  title: string;
  targetText: string;
  acceptedAnswers: string[];
  contentUnit: ContentUnitType;
  curriculumStage: CurriculumStageType;
  phonologicalPair: string;
  minimalPairText: string | null;
  minimalPairAudio?: string | null;
  minimalPairImage?: string | null;
  southernModelAudio?: string | null;
  storyBranches?: StoryBranchOptionType[] | null;
  dialoguePrompt: string | null;
  topic: string;
  ageBands: AgeBandType[];
  modelAudio: string;
  promptImage: string;
  wavSha256: string;
  durationMs: number;
}

interface V30ManifestDocument {
  schemaVersion: number;
  totalItems: number;
  items: V30ManifestItem[];
}

const WORKSPACE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_MANIFEST_PATH = resolve(WORKSPACE_ROOT, 'docs/curriculum/v30-5stage-manifest.json');
const LN_MINIMAL_PAIRS_MANIFEST_PATH = resolve(
  WORKSPACE_ROOT,
  'docs/curriculum/ln-minimal-pairs-v1.json',
);
const V37_DIVERSE_MANIFEST_PATH = resolve(
  WORKSPACE_ROOT,
  'docs/curriculum/v37-diverse-curriculum.json',
);
const V39_EXPANDED_MANIFEST_PATH = resolve(
  WORKSPACE_ROOT,
  'docs/curriculum/v39-expanded-curriculum.json',
);
const V40_MEGA_MANIFEST_PATH = resolve(
  WORKSPACE_ROOT,
  'docs/curriculum/v40-mega-curriculum.json',
);

const ENRICHED_STAGE5_STORY_BRANCHES: Readonly<Record<string, readonly StoryBranchOptionType[]>> = {
  'v37-story-me-mua-non': [
    {
      id: 'branch-a',
      label: 'Đội nón lá ra vườn',
      targetText: 'đội nón lá',
      promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
      outcomeText: 'Bé đội chiếc nón lá thơm mùi lá mới bước ra vườn hoa cùng mẹ.',
    },
    {
      id: 'branch-b',
      label: 'Biếu bà chiếc nón mới',
      targetText: 'biếu bà nón mới',
      promptImage: '/illustrations/items/ba-me.svg',
      outcomeText: 'Bà ngoại mỉm cười hiền từ đón nhận chiếc nón lá trắng tinh.',
    },
  ],
  'v37-story-chim-hot': [
    {
      id: 'branch-a',
      label: 'Mở cửa sổ lắng nghe',
      targetText: 'mở cửa sổ nghe',
      promptImage: '/illustrations/v37-diverse/v37-hoinga-open-window.svg',
      outcomeText: 'Khung cửa sổ mở rộng đón tiếng chim líu lo và làn gió mai mát lành.',
    },
    {
      id: 'branch-b',
      label: 'Tưới bồn hoa buổi sớm',
      targetText: 'tưới hoa buổi sớm',
      promptImage: '/illustrations/items/vuon-hoa.svg',
      outcomeText: 'Những cánh hoa ướt sương rung rinh theo nhịp hót vui tươi trên vòm lá.',
    },
  ],
  'v37-story-quay-quan': [
    {
      id: 'branch-a',
      label: 'Đọc bài đồng dao vui',
      targetText: 'đọc bài đồng dao',
      promptImage: '/illustrations/items/bai-tho.svg',
      outcomeText: 'Cả nhà cùng ngân nga khúc đồng dao quê hương thật rộn ràng ấm áp.',
    },
    {
      id: 'branch-b',
      label: 'Xem sách tranh cổ tích',
      targetText: 'xem sách cổ tích',
      promptImage: '/illustrations/items/quyen-sach.svg',
      outcomeText: 'Trang sách tranh mở ra thế giới cổ tích lung linh dưới ánh đèn vàng.',
    },
  ],
  'v37-folk-ruoc-den-ong-sao': [
    {
      id: 'branch-a',
      label: 'Rước đèn ông sao sáng',
      targetText: 'rước đèn ông sao',
      promptImage: '/illustrations/items/ruoc-den.svg',
      outcomeText: 'Ánh nến lung linh từ chiếc đèn năm cánh soi sáng cả khoảng sân làng.',
    },
    {
      id: 'branch-b',
      label: 'Bày mâm ngũ quả rằm',
      targetText: 'bày mâm ngũ quả',
      promptImage: '/illustrations/items/mam-ngu.svg',
      outcomeText: 'Các bạn nhỏ quây quần bên mâm cỗ bưởi hồng dưới ánh trăng rằm.',
    },
  ],
};

function resolveEffectiveStoryBranches(
  item: V30ManifestItem,
  publicRoot: string,
): StoryBranchOptionType[] | null {
  const rawBranches =
    Array.isArray(item.storyBranches) && item.storyBranches.length >= 2
      ? item.storyBranches
      : item.curriculumStage === 'STAGE_5_DIALOGUE_STORY'
        ? ENRICHED_STAGE5_STORY_BRANCHES[item.slug]
        : undefined;
  if (!rawBranches || rawBranches.length < 2) {
    return null;
  }
  const validated: StoryBranchOptionType[] = [];
  for (const br of rawBranches) {
    const parsed = StoryBranchOption.parse(br);
    if (parsed.promptImage) {
      const brImgDisk = resolve(publicRoot, '.' + parsed.promptImage);
      if (!existsSync(brImgDisk)) {
        return null;
      }
    }
    validated.push(parsed);
  }
  return validated;
}

const STAGE_DIFFICULTY_MAP: Record<CurriculumStageType, number> = {
  STAGE_1_ARTICULATION: 1,
  STAGE_2_SYLLABLE_TONE: 2,
  STAGE_3_WORD_POSITION: 3,
  STAGE_4_PHRASE_CARRIER: 4,
  STAGE_5_DIALOGUE_STORY: 5,
};

const CODA_ARTICULATORY_CUES_FALLBACK: Readonly<
  Record<
    string,
    {
      pairKey: string;
      title: string;
      tonguePlacement: string;
      lipShape: string;
      airflowGuide: string;
      mouthAsset4d: string;
      parentCoachTip: string;
    }
  >
> = {
  'n/ng': {
    pairKey: 'n/ng',
    title: 'Phân biệt Âm cuối đầu lưỡi -N và gốc lưỡi -NG',
    tonguePlacement:
      'Âm cuối -N: đầu lưỡi nâng lên chạm nhẹ lợi trên khi khép vần. Âm cuối -NG: đầu lưỡi hạ thấp, gốc lưỡi nâng chạm vòm mềm.',
    lipShape: 'Âm -N miệng khép vừa tự nhiên; âm -NG khoang miệng mở rộng hơn ở cuối tiếng.',
    airflowGuide: 'Cả hai âm đều ngân nhẹ qua khoang mũi ở cuối vần, không bật hơi gắt.',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    parentCoachTip:
      'Nhắc bé chạm nhẹ đầu lưỡi lên chân răng trên ở cuối chữ có -N ("bàn"), và thả lỏng đầu lưỡi mở rộng họng với chữ có -NG ("bàng").',
  },
  't/c': {
    pairKey: 't/c',
    title: 'Phân biệt Âm cuối tắc đầu lưỡi -T và gốc lưỡi -C',
    tonguePlacement:
      'Âm cuối -T: đầu lưỡi chạm dứt khoát vào lợi trên để ngắt hơi. Âm cuối -C: gốc lưỡi nâng chạm vòm mềm phía trong.',
    lipShape: 'Môi giữ tự nhiên theo nguyên âm trước đó, khép gọn dứt tiếng.',
    airflowGuide: 'Ngắt luồng hơi gọn gàng ngay điểm chạm của lưỡi ở cuối vần.',
    mouthAsset4d: '/assets/4d/mouth-dental-ch-x-4d.png',
    parentCoachTip:
      'Làm mẫu chậm động tác đưa đầu lưỡi chạm lợi trên ở cuối tiếng "hát" (-T), đối chiếu với giữ đầu lưỡi thấp ở tiếng "hạc" (-C).',
  },
  'm/p': {
    pairKey: 'm/p',
    title: 'Phân biệt Âm cuối khép môi ngân -M và khép môi tắc -P',
    tonguePlacement: 'Lưỡi thả lỏng nằm thấp tự nhiên trong khoang miệng ở cả hai âm cuối.',
    lipShape: 'Cả -M và -P đều khép kín hai môi nhẹ nhàng khi kết thúc tiếng.',
    airflowGuide:
      'Âm cuối -M: hai môi khép nhưng hơi vẫn ngân êm qua mũi. Âm cuối -P: hai môi khép ngắt gọn luồng hơi.',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    parentCoachTip:
      'Cho bé cảm nhận độ ngân êm ở mũi khi khép môi đọc chữ có -M ("cam", "nấm") so với nhịp khép môi gọn dứt ở chữ có -P ("cắp", "nấp").',
  },
};

function toCueRecord(pairKey: string): Record<string, string> {
  const cue =
    DEFAULT_ARTICULATORY_CUES_BY_PAIR[pairKey] ??
    CODA_ARTICULATORY_CUES_FALLBACK[pairKey] ??
    DEFAULT_ARTICULATORY_CUES_BY_PAIR.other!;
  return {
    pairKey: cue.pairKey,
    title: cue.title,
    tonguePlacement: cue.tonguePlacement,
    lipShape: cue.lipShape,
    airflowGuide: cue.airflowGuide,
    mouthAsset4d: cue.mouthAsset4d,
    parentCoachTip: cue.parentCoachTip,
  };
}

function inferExistingApprovedStage(row: {
  contentUnit: string;
  targetText: string;
  minimalPairText: string | null;
  dialoguePrompt: string | null;
}): CurriculumStageType {
  if (row.dialoguePrompt && row.dialoguePrompt.trim().length > 0) {
    return 'STAGE_5_DIALOGUE_STORY';
  }
  if (row.minimalPairText && row.minimalPairText.trim().length > 0) {
    return 'STAGE_2_SYLLABLE_TONE';
  }
  const analysis = analyzeVietnameseText(row.targetText);
  if (
    row.contentUnit === 'PHRASE' ||
    row.contentUnit === 'SENTENCE' ||
    analysis.syllableCount >= 3
  ) {
    return 'STAGE_4_PHRASE_CARRIER';
  }
  if (analysis.syllableCount <= 1) {
    return 'STAGE_1_ARTICULATION';
  }
  return 'STAGE_3_WORD_POSITION';
}

const VALID_CURRICULUM_TOPICS_SET = new Set<string>(CONTENT_TOPICS_30);

const cachedItemSvgSets = new Map<string, ReadonlySet<string>>();

function getAvailableItemSvgs(publicRoot: string): ReadonlySet<string> {
  const rootKey = resolve(publicRoot);
  const cached = cachedItemSvgSets.get(rootKey);
  if (cached) return cached;
  const itemsDir = resolve(rootKey, 'illustrations/items');
  if (!existsSync(itemsDir)) {
    const empty = new Set<string>();
    cachedItemSvgSets.set(rootKey, empty);
    return empty;
  }
  const names = readdirSync(itemsDir)
    .filter(name => /^[a-z0-9-]+\.svg$/i.test(name))
    .sort((a, b) => a.localeCompare(b));
  const discovered = new Set<string>(names);
  cachedItemSvgSets.set(rootKey, discovered);
  return discovered;
}

function slugifyAsciiTokens(tokens: readonly string[]): string {
  return stripVietnameseDiacritics(tokens.join(' ').normalize('NFC').toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const ACCENTED_KEYWORD_TO_ITEM_SVGS: ReadonlyArray<readonly [string, readonly string[]]> = [
  // Multi-word concrete phrases (checked before single-word keywords)
  ['mặt trời', ['mat-troi.svg', 'troi-nang.svg']],
  ['trăng rằm', ['trang-ram.svg', 'mat-trang.svg']],
  ['sao biển', ['sao-bien.svg']],
  ['ngôi sao', ['ngoi-sao.svg']],
  ['cầu vồng', ['cau-vong.svg']],
  ['bầu trời', ['bau-troi.svg']],
  ['dòng sông', ['dong-song.svg']],
  ['cánh đồng', ['canh-dong.svg']],
  ['sân trường', ['san-truong.svg', 'truong-hoc.svg']],
  ['trống trường', ['trong-nho.svg', 'tieng-trong.svg']],
  ['cánh diều', ['canh-dieu.svg']],
  ['lồng đèn', ['den-long.svg', 'ruoc-den.svg']],
  ['xích đu', ['xich-du.svg']],
  ['nhảy dây', ['day-nhay.svg']],
  ['trốn tìm', ['tron-tim.svg']],
  ['xếp hình', ['xep-hinh.svg']],
  ['châu chấu', ['chau-chau.svg']],
  ['cào cào', ['chau-chau.svg']],
  ['dế mèn', ['de-men.svg']],
  ['cá chép', ['ca-chep.svg']],
  ['cá vàng', ['ca-vang.svg']],
  ['cá cờ', ['ca-vang.svg', 'con-ca.svg']],
  ['bể cá', ['ca-vang.svg', 'con-ca.svg']],
  ['chim sẻ', ['chim-se.svg']],
  ['chim sâu', ['chim-sau.svg']],
  ['chim chích', ['chim-se.svg', 'chim-non.svg']],
  ['chim non', ['chim-non.svg']],
  ['sáo sậu', ['chim-sao.svg']],
  ['ngỗng trắng', ['ngong-trang.svg']],
  ['trứng gà', ['trung-ga.svg']],
  ['trứng cút', ['trung-ga.svg', 'trung.svg']],
  ['hoa sen', ['hoa-sen.svg']],
  ['nụ hoa', ['nu-hoa.svg']],
  ['vườn hoa', ['vuon-hoa.svg']],
  ['quả cam', ['qua-cam.svg']],
  ['trái cam', ['qua-cam.svg']],
  ['cây cam', ['qua-cam.svg']],
  ['quả quýt', ['qua-quyt.svg']],
  ['quả quất', ['cay-quat.svg', 'qua-quyt.svg']],
  ['quả lê', ['qua-le.svg']],
  ['bắp ngô', ['bap-ngo.svg']],
  ['rau muống', ['rau-muong.svg']],
  ['củ cải', ['cu-cai.svg']],
  ['xôi gấc', ['xoi-gac.svg']],
  ['xôi đậu', ['xoi-dau.svg']],
  ['sữa tươi', ['sua-tuoi.svg']],
  ['nước lọc', ['nuoc-loc.svg']],
  ['cốc nước', ['coc-nuoc.svg']],
  ['mâm cơm', ['bat-com.svg', 'com-trang.svg']],
  ['nồi cơm', ['bat-com.svg', 'cai-noi.svg']],
  ['cặp sách', ['cap-sach.svg']],
  ['quyển vở', ['quyen-vo.svg', 'quyen-sach.svg']],
  ['thước kẻ', ['thuoc-ke.svg']],
  ['giấy vẽ', ['giay-ve.svg']],
  ['vẽ tranh', ['giay-ve.svg', 'phong-ve.svg']],
  ['cửa sổ', ['cua-so.svg']],
  ['ngôi nhà', ['ngoi-nha.svg']],
  ['quê nhà', ['ngoi-nha.svg']],
  ['xe đạp', ['xe-dap.svg']],
  ['mũi thuyền', ['thuyen-buom.svg', 'thuyen.svg']],
  ['đánh răng', ['ham-rang.svg']],
  ['chải tóc', ['mai-toc.svg']],
  ['rửa tay', ['ban-tay.svg']],
  ['nghe nhạc', ['nhac-cu.svg', 'phong-nhac.svg']],
  ['mùa xuân', ['mua-xuan.svg']],
  ['mùa hè', ['mua-ha.svg']],
  ['trưa hè', ['troi-nang.svg', 'mua-ha.svg']],
  ['mùa thu', ['mua-thu.svg']],
  ['ngã tư', ['con-duong.svg']],
  // Single-word concrete Vietnamese object keywords
  ['trâu', ['con-trau.svg', 'trau.svg']],
  ['nghé', ['con-trau.svg', 'trau.svg']],
  ['cá', ['con-ca.svg', 'ca-vang.svg']],
  ['mèo', ['con-meo.svg', 'meo-tam-the.svg']],
  ['chó', ['con-cho.svg']],
  ['gà', ['con-ga.svg', 'ga.svg']],
  ['trứng', ['trung-ga.svg', 'trung.svg']],
  ['chim', ['chim-se.svg', 'chim.svg']],
  ['sáo', ['chim-sao.svg']],
  ['cò', ['hai-au.svg', 'bo-cau.svg']],
  ['ngỗng', ['ngong-trang.svg']],
  ['vịt', ['con-vit.svg', 'vit-con.svg']],
  ['nai', ['con-nai.svg']],
  ['sóc', ['con-soc.svg']],
  ['rùa', ['con-rua.svg']],
  ['dê', ['con-de.svg']],
  ['ngựa', ['con-ngua.svg']],
  ['voi', ['con-voi.svg']],
  ['cua', ['con-cua.svg']],
  ['kiến', ['con-kien.svg']],
  ['thỏ', ['con-tho.svg']],
  ['ốc', ['oc-bien.svg']],
  ['dế', ['de-men.svg']],
  ['sen', ['hoa-sen.svg']],
  ['hoa', ['bong-hoa.svg']],
  ['lá', ['chiec-la.svg', 'la-cay.svg', 'la.svg']],
  ['lúa', ['canh-dong.svg']],
  ['tre', ['cay-xanh.svg', 'cay.svg']],
  ['cây', ['cai-cay.svg', 'cay-xanh.svg', 'cay.svg']],
  ['cỏ', ['tham-co.svg', 'co.svg']],
  ['rừng', ['khu-rung.svg', 'rung.svg']],
  ['núi', ['ngon-nui.svg', 'nui.svg']],
  ['đồi', ['ngon-nui.svg', 'nui.svg']],
  ['sông', ['dong-song.svg', 'song.svg']],
  ['suối', ['con-suoi.svg', 'suoi.svg']],
  ['biển', ['bai-bien.svg', 'bien.svg']],
  ['sao', ['ngoi-sao.svg']],
  ['trăng', ['mat-trang.svg']],
  ['nắng', ['anh-nang.svg', 'troi-nang.svg']],
  ['mây', ['dam-may.svg', 'may-trang.svg']],
  ['mưa', ['dam-may.svg', 'troi-mua.svg', 'hat-mua.svg']],
  ['sương', ['suong-som.svg', 'suong-mai.svg']],
  ['gió', ['gio-mat.svg', 'lan-gio.svg']],
  ['cam', ['qua-cam.svg']],
  ['chuối', ['qua-chuoi.svg']],
  ['táo', ['qua-tao.svg']],
  ['lê', ['qua-le.svg']],
  ['quýt', ['qua-quyt.svg']],
  ['dưa', ['dua-hau.svg']],
  ['ngô', ['bap-ngo.svg', 'ngo.svg']],
  ['rau', ['rau-muong.svg', 'rau-cai.svg', 'canh-rau.svg']],
  ['sách', ['quyen-sach.svg', 'sach.svg']],
  ['vở', ['quyen-vo.svg', 'quyen-sach.svg']],
  ['kéo', ['keo-thu.svg']],
  ['chì', ['but-chi.svg']],
  ['bút', ['but-chi.svg', 'hop-but.svg']],
  ['nhà', ['ngoi-nha.svg']],
  ['cửa', ['cua-chinh.svg', 'cua-so.svg']],
  ['giường', ['cai-giuong.svg']],
  ['ngủ', ['phong-ngu.svg', 'cai-giuong.svg']],
  ['quạt', ['quat-may.svg']],
  ['xe', ['xe-dap.svg']],
  ['thuyền', ['thuyen-buom.svg', 'thuyen.svg']],
  ['bóng', ['qua-bong.svg']],
  ['diều', ['canh-dieu.svg']],
  ['trống', ['trong-nho.svg', 'tieng-trong.svg']],
  ['cờ', ['cot-co.svg']],
  ['cơm', ['bat-com.svg', 'com-trang.svg']],
  ['bát', ['bat-com.svg', 'cai-bat.svg']],
  ['nồi', ['cai-noi.svg']],
  ['cháo', ['chao-am.svg']],
  ['xôi', ['xoi-gac.svg', 'xoi-dau.svg']],
  ['sữa', ['sua-tuoi.svg', 'coc-sua.svg']],
  ['trà', ['binh-tra.svg', 'tra.svg']],
  ['kẹo', ['keo.svg']],
  ['cỗ', ['mam-ngu.svg']],
  ['đũa', ['doi-dua.svg']],
  ['rổ', ['cai-ro.svg']],
  ['rá', ['cai-ra.svg']],
  ['giỏ', ['cai-ro.svg']],
  ['nón', ['mu-rong.svg', 'chiec-mu.svg']],
  ['mũ', ['chiec-mu.svg', 'mu-rong.svg']],
  ['quần', ['quan-dai.svg']],
  ['dép', ['doi-dep.svg']],
  ['tóc', ['mai-toc.svg']],
  ['răng', ['ham-rang.svg']],
  ['tay', ['ban-tay.svg']],
  ['nhạc', ['nhac-cu.svg', 'phong-nhac.svg']],
  ['trường', ['truong-hoc.svg', 'san-truong.svg']],
];

/**
 * Deterministically upgrades generic 4D stage-island images (`/assets/4d/island-stage*-4d.png`)
 * on V30 curriculum items to verified concrete object SVGs in `/illustrations/items/*.svg`
 * whenever `targetText` contains a matching Vietnamese object/concept keyword, without touching
 * `docs/curriculum/v30-5stage-manifest.json` on disk (`PF-09` safe).
 */
export function resolveRichObjectSvgForGenericIsland(
  targetText: string,
  currentPromptImage: string,
): string {
  if (!currentPromptImage || !currentPromptImage.includes('/assets/4d/island-stage')) {
    return currentPromptImage;
  }
  const availableSvgs = getAvailableItemSvgs(PUBLIC_ROOT);
  if (availableSvgs.size === 0) {
    return currentPromptImage;
  }

  const pickVerifiedSvg = (fileName: string): string | null => {
    if (!availableSvgs.has(fileName)) return null;
    const diskPath = resolve(PUBLIC_ROOT, 'illustrations/items', fileName);
    return existsSync(diskPath) ? `/illustrations/items/${fileName}` : null;
  };

  const normalized = targetText
    .normalize('NFC')
    .toLocaleLowerCase('vi-VN')
    .replace(/[^\p{L}\p{N}\p{M}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) {
    return currentPromptImage;
  }

  const tokens = normalized.split(' ');
  const padded = ` ${normalized} `;

  // 1. Exact 2..3-word slug match against discovered /illustrations/items/*.svg
  if (tokens.length >= 2 && tokens.length <= 3) {
    const fullSlugFile = `${slugifyAsciiTokens(tokens)}.svg`;
    const directHit = pickVerifiedSvg(fullSlugFile);
    if (directHit) return directHit;
  }

  // 2. Ordered accented Vietnamese phrase & object keyword table
  for (const [kw, candidates] of ACCENTED_KEYWORD_TO_ITEM_SVGS) {
    if (padded.includes(` ${kw} `)) {
      for (const candidate of candidates) {
        const hit = pickVerifiedSvg(candidate);
        if (hit) return hit;
      }
    }
  }

  // 3. Contiguous 2-word bigram slug discovery inside multi-word carrier phrases/sentences
  if (tokens.length >= 3) {
    for (let i = 0; i < tokens.length - 1; i += 1) {
      const bigramFile = `${slugifyAsciiTokens([tokens[i]!, tokens[i + 1]!])}.svg`;
      const bigramHit = pickVerifiedSvg(bigramFile);
      if (bigramHit) return bigramHit;
    }
  }

  return currentPromptImage;
}

function isValidLnContrastPairOrActionPhrase(targetText: string, minimalPairText: string): boolean {
  if (isTrueVietnameseMinimalPair(targetText, minimalPairText, 'l/n')) {
    return true;
  }
  const a = analyzeVietnameseText(targetText);
  const b = analyzeVietnameseText(minimalPairText);
  if (!a.valid || !b.valid || a.syllableCount < 2 || a.syllableCount !== b.syllableCount) {
    return false;
  }
  let lnSwapCount = 0;
  for (let i = 0; i < a.syllables.length; i += 1) {
    const sa = a.syllables[i]!;
    const sb = b.syllables[i]!;
    if (sa.normalized === sb.normalized) continue;
    const bothLn =
      (sa.initial === 'l' || sa.initial === 'n') &&
      (sb.initial === 'l' || sb.initial === 'n') &&
      sa.initial !== sb.initial;
    if (bothLn && sa.rhyme === sb.rhyme && sa.tone === sb.tone) {
      lnSwapCount += 1;
    } else {
      return false;
    }
  }
  return lnSwapCount >= 1;
}

async function validateManifestAndAssets(
  manifest: V30ManifestDocument,
  publicRoot: string,
  minItems = 360,
): Promise<void> {
  if (!Array.isArray(manifest.items) || manifest.items.length < minItems) {
    throw new Error(
      `Manifest requires >= ${minItems} items, found ${manifest.items?.length ?? 0}`,
    );
  }

  const dedupKeys = new Set<string>();
  const seenSlugs = new Set<string>();

  for (const item of manifest.items) {
    if (seenSlugs.has(item.slug)) {
      throw new Error(`Duplicate slug in V30 manifest: ${item.slug}`);
    }
    seenSlugs.add(item.slug);

    const validation = validateContentItem(
      {
        slug: item.slug,
        title: item.title,
        targetText: item.targetText,
        acceptedAnswers: item.acceptedAnswers,
        contentUnit: item.contentUnit,
        interactionMode: 'LISTEN_REPEAT',
        ageBands: item.ageBands,
        topic: item.topic,
        modelAudio: item.modelAudio,
        modelAudioDurationMs: item.durationMs,
        source: 'VERIFIED_VI_STUDIO_V30',
        licenseId: 'PROJECT-STUDIO-V30-1.0',
        approvalTier: 'REVIEWED',
      },
      dedupKeys,
    );
    if (!validation.valid) {
      throw new Error(
        `Contract validation failed for ${item.slug} ("${item.targetText}"): ${validation.errors.join(', ')}`,
      );
    }

    const childSurfaceTexts = [
      item.title,
      item.targetText,
      ...item.acceptedAnswers,
      ...(item.minimalPairText ? [item.minimalPairText] : []),
      ...(item.dialoguePrompt ? [item.dialoguePrompt] : []),
      ...(Array.isArray(item.storyBranches)
        ? item.storyBranches.flatMap(br => [br.label, br.targetText, br.outcomeText])
        : []),
    ];
    for (const txt of childSurfaceTexts) {
      const uiViolations = scanTextForForbiddenUiTerms(txt);
      const childViolations = scanChildSurfaceTextForForbiddenTerms(txt);
      if (uiViolations.length > 0 || childViolations.length > 0) {
        throw new Error(
          `Forbidden guardrail violation in ${item.slug}: ${[...uiViolations, ...childViolations].join(', ')}`,
        );
      }
    }

    const mediaMeta = assessContentMediaMetadata({
      interactionMode: 'LISTEN_REPEAT',
      targetText: item.targetText,
      modelAudio: item.modelAudio,
      promptImage: item.promptImage,
      mediaSource: 'VERIFIED_VI_STUDIO_V30',
      mediaLicense: 'PROJECT-STUDIO-V30-1.0',
      requireProvenance: true,
    });
    if (!mediaMeta.canApprove) {
      throw new Error(
        `Media metadata rejected for ${item.slug}: ${mediaMeta.reasonCode} (${mediaMeta.reasonMessage})`,
      );
    }

    const wavDiskPath = resolve(publicRoot, '.' + item.modelAudio);
    if (!existsSync(wavDiskPath)) {
      throw new Error(`Missing WAV file on disk for ${item.slug}: ${wavDiskPath}`);
    }
    const wavBytes = readFileSync(wavDiskPath);
    const actualSha = createHash('sha256').update(wavBytes).digest('hex');
    if (actualSha !== item.wavSha256) {
      throw new Error(
        `WAV SHA-256 mismatch for ${item.slug}: expected ${item.wavSha256}, got ${actualSha}`,
      );
    }

    const readiness = await checkContentApprovalReadiness(
      {
        interactionMode: 'LISTEN_REPEAT',
        targetText: item.targetText,
        modelAudio: item.modelAudio,
        promptImage: item.promptImage,
        mediaSource: 'VERIFIED_VI_STUDIO_V30',
        mediaLicense: 'PROJECT-STUDIO-V30-1.0',
      },
      publicRoot,
    );
    if (!readiness.approvable) {
      throw new Error(
        `Approval readiness failed for ${item.slug}: ${readiness.reasonCode} (${readiness.reasonMessage})`,
      );
    }

    if (!VALID_CURRICULUM_TOPICS_SET.has(item.topic)) {
      throw new Error(`Invalid curriculum topic for ${item.slug}: "${item.topic}"`);
    }

    if (item.minimalPairText) {
      const mpAnalysis = analyzeVietnameseText(item.minimalPairText);
      if (!mpAnalysis.valid) {
        throw new Error(
          `Invalid Vietnamese minimalPairText for ${item.slug}: "${item.minimalPairText}"`,
        );
      }
    }
    if (item.phonologicalPair === 'l/n' && item.minimalPairText) {
      if (!isValidLnContrastPairOrActionPhrase(item.targetText, item.minimalPairText)) {
        throw new Error(
          `Invalid L/N minimal pair in ${item.slug}: "${item.targetText}" vs "${item.minimalPairText}"`,
        );
      }
    }
    if (item.minimalPairAudio) {
      const foilAudioDisk = resolve(publicRoot, '.' + item.minimalPairAudio);
      if (!existsSync(foilAudioDisk)) {
        throw new Error(`Missing foil WAV for ${item.slug}: ${foilAudioDisk}`);
      }
    }
    if (item.minimalPairImage) {
      const foilImgDisk = resolve(publicRoot, '.' + item.minimalPairImage);
      if (!existsSync(foilImgDisk)) {
        throw new Error(`Missing foil image for ${item.slug}: ${foilImgDisk}`);
      }
    }
    if (item.southernModelAudio) {
      const southDisk = resolve(publicRoot, '.' + item.southernModelAudio);
      if (!existsSync(southDisk)) {
        throw new Error(`Missing southernModelAudio WAV for ${item.slug}: ${southDisk}`);
      }
      const southBytes = readFileSync(southDisk);
      if (
        southBytes.length <= 1000 ||
        southBytes.subarray(0, 4).toString('ascii') !== 'RIFF' ||
        southBytes.subarray(8, 12).toString('ascii') !== 'WAVE'
      ) {
        throw new Error(`Invalid southernModelAudio WAV header/size for ${item.slug}: ${southDisk}`);
      }
    }
    if (Array.isArray(item.storyBranches) && item.storyBranches.length > 0) {
      if (item.storyBranches.length < 2 || item.storyBranches.length > 3) {
        throw new Error(`storyBranches must have 2..3 options for ${item.slug}`);
      }
      for (const br of item.storyBranches) {
        const parsedBr = StoryBranchOption.parse(br);
        const brAnalysis = analyzeVietnameseText(parsedBr.targetText);
        if (!brAnalysis.valid) {
          throw new Error(
            `Invalid Vietnamese storyBranch targetText in ${item.slug}: "${parsedBr.targetText}"`,
          );
        }
        if (parsedBr.promptImage) {
          if (
            parsedBr.promptImage.startsWith('/illustrations/topics/') ||
            parsedBr.promptImage === '/cat.svg'
          ) {
            throw new Error(`Forbidden placeholder image in storyBranches for ${item.slug}: ${parsedBr.promptImage}`);
          }
          const brImgDisk = resolve(publicRoot, '.' + parsedBr.promptImage);
          if (!existsSync(brImgDisk)) {
            throw new Error(`Missing storyBranch image for ${item.slug}: ${brImgDisk}`);
          }
        }
      }
    }
  }
}

export async function runSeedV30Curriculum(): Promise<void> {
  const manifestPath = DEFAULT_MANIFEST_PATH;
  if (!existsSync(manifestPath)) {
    throw new Error(
      `Missing V30 manifest at ${manifestPath}. Run scripts/sync-curriculum-v30-audio.py first.`,
    );
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as V30ManifestDocument;
  await validateManifestAndAssets(manifest, PUBLIC_ROOT, 360);

  let lnManifestItems: V30ManifestItem[] = [];
  if (existsSync(LN_MINIMAL_PAIRS_MANIFEST_PATH)) {
    const lnDoc = JSON.parse(readFileSync(LN_MINIMAL_PAIRS_MANIFEST_PATH, 'utf8')) as V30ManifestDocument;
    await validateManifestAndAssets(lnDoc, PUBLIC_ROOT, 24);
    lnManifestItems = lnDoc.items;
  }
  let v37DiverseItems: V30ManifestItem[] = [];
  if (existsSync(V37_DIVERSE_MANIFEST_PATH)) {
    const v37Doc = JSON.parse(readFileSync(V37_DIVERSE_MANIFEST_PATH, 'utf8')) as V30ManifestDocument;
    await validateManifestAndAssets(v37Doc, PUBLIC_ROOT, 92);
    v37DiverseItems = v37Doc.items;
  }
  let v39ExpandedItems: V30ManifestItem[] = [];
  if (existsSync(V39_EXPANDED_MANIFEST_PATH)) {
    const v39Doc = JSON.parse(readFileSync(V39_EXPANDED_MANIFEST_PATH, 'utf8')) as V30ManifestDocument;
    await validateManifestAndAssets(v39Doc, PUBLIC_ROOT, 900);
    v39ExpandedItems = v39Doc.items;
  }
  let v40MegaItems: V30ManifestItem[] = [];
  if (existsSync(V40_MEGA_MANIFEST_PATH)) {
    const v40Doc = JSON.parse(readFileSync(V40_MEGA_MANIFEST_PATH, 'utf8')) as V30ManifestDocument;
    await validateManifestAndAssets(v40Doc, PUBLIC_ROOT, 1000);
    v40MegaItems = v40Doc.items;
  }
  const combinedItems = [
    ...manifest.items,
    ...lnManifestItems,
    ...v37DiverseItems,
    ...v39ExpandedItems,
    ...v40MegaItems,
  ];
  const combinedSlugSet = new Set<string>();
  for (const it of combinedItems) {
    if (combinedSlugSet.has(it.slug)) {
      throw new Error(`Cross-manifest duplicate slug detected: ${it.slug}`);
    }
    combinedSlugSet.add(it.slug);
  }

  const db = new PrismaClient();
  try {
    // 1. Ensure baseline starter + 188 CURATED_CC0 items exist (non-destructive)
    const starterReport = await seedStarterCatalog(db);
    console.log(
      `[v30-seed] Baseline starter/CC0 check: created=${starterReport.createdCount}, existing=${starterReport.skippedExistingCount}`,
    );

    // 2. Upsert all V30 5-stage + L/N v1 + V37 diverse + V39 expanded studio WAV curriculum exercises
    const now = new Date();
    let v30Created = 0;
    let v30Updated = 0;
    let v30RichSvgUpgraded = 0;
    let dualDialectSeeded = 0;
    let foilAudioSeeded = 0;
    let storyBranchExercisesSeeded = 0;
    const exerciseShape = (Exercise as unknown as { shape?: Record<string, unknown> }).shape ?? {};
    const existingSlugRows = await db.exercise.findMany({
      where: { slug: { in: combinedItems.map(i => i.slug) } },
      select: { id: true, slug: true },
    });
    const existingBySlugMap = new Map<string, string>();
    for (const row of existingSlugRows) {
      if (row.slug) {
        existingBySlugMap.set(row.slug, row.id);
      }
    }

    for (const item of combinedItems) {
      const analysis = analyzeVietnameseText(item.targetText);
      const cueRecord = toCueRecord(item.phonologicalPair);
      const deterministicId = curriculumSlugToUuid(item.slug);
      const difficulty = STAGE_DIFFICULTY_MAP[item.curriculumStage] ?? 2;
      const resolvedPromptImage = resolveRichObjectSvgForGenericIsland(
        item.targetText,
        item.promptImage,
      );
      if (resolvedPromptImage !== item.promptImage) {
        v30RichSvgUpgraded += 1;
      }
      const effectiveSouthernAudio = item.southernModelAudio ?? null;
      const effectiveStoryBranches = resolveEffectiveStoryBranches(item, PUBLIC_ROOT);
      if (effectiveSouthernAudio) {
        dualDialectSeeded += 1;
      }
      if (item.minimalPairAudio) {
        foilAudioSeeded += 1;
      }
      if (effectiveStoryBranches) {
        storyBranchExercisesSeeded += 1;
      }
      const tags = [
        'v30-5stage',
        `stage:${item.curriculumStage}`,
        `pair:${item.phonologicalPair}`,
        `wavSha256:${item.wavSha256}`,
      ];

      // Strict runtime contract check before writing to DB
      Exercise.parse({
        id: deterministicId,
        title: item.title,
        targetText: item.targetText,
        acceptedAnswers: item.acceptedAnswers,
        contentUnit: item.contentUnit,
        interactionMode: 'LISTEN_REPEAT',
        version: 1,
        maxAttempts: 3,
        modelAudio: item.modelAudio,
        promptImage: resolvedPromptImage,
        curriculumStage: item.curriculumStage,
        phonologicalPair: item.phonologicalPair,
        minimalPairText: item.minimalPairText ?? null,
        ...('minimalPairAudio' in exerciseShape
          ? { minimalPairAudio: item.minimalPairAudio ?? null }
          : {}),
        ...('minimalPairImage' in exerciseShape
          ? { minimalPairImage: item.minimalPairImage ?? null }
          : {}),
        ...('southernModelAudio' in exerciseShape
          ? { southernModelAudio: effectiveSouthernAudio }
          : {}),
        ...('storyBranches' in exerciseShape && effectiveStoryBranches
          ? { storyBranches: effectiveStoryBranches }
          : {}),
        articulatoryCue: cueRecord,
        dialoguePrompt: item.dialoguePrompt,
        topic: item.topic,
        syllableCount: analysis.syllableCount,
        tones: analysis.tones,
        initials: analysis.initials,
      });

      const payload = {
        slug: item.slug,
        title: item.title,
        targetText: item.targetText,
        acceptedAnswers: item.acceptedAnswers as unknown as Prisma.InputJsonValue,
        contentUnit: item.contentUnit,
        interactionMode: 'LISTEN_REPEAT',
        maxAttempts: 3,
        modelAudio: item.modelAudio,
        promptImage: resolvedPromptImage,
        status: 'APPROVED',
        approvalTier: 'REVIEWED',
        approved: true,
        enabled: true,
        ageBands: item.ageBands,
        topic: item.topic,
        tags,
        syllableCount: analysis.syllableCount,
        tones: analysis.tones,
        initials: analysis.initials,
        rhymes: analysis.rhymes,
        difficulty,
        curriculumStage: item.curriculumStage,
        phonologicalPair: item.phonologicalPair,
        minimalPairText: item.minimalPairText ?? null,
        minimalPairAudio: item.minimalPairAudio ?? null,
        minimalPairImage: item.minimalPairImage ?? null,
        southernModelAudio: effectiveSouthernAudio,
        storyBranches: effectiveStoryBranches
          ? (effectiveStoryBranches as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        articulatoryCue: cueRecord as unknown as Prisma.InputJsonValue,
        dialoguePrompt: item.dialoguePrompt,
        contentPackId: 'v30-scientific-5stage',
        mediaSource: 'VERIFIED_VI_STUDIO_V30',
        mediaLicense: 'PROJECT-STUDIO-V30-1.0',
        mediaMimeType: 'audio/wav',
        updatedAt: now,
      };

      const existingIdBySlug = existingBySlugMap.get(item.slug);
      if (existingIdBySlug) {
        await db.exercise.update({
          where: { id: existingIdBySlug },
          data: payload,
        });
        v30Updated += 1;
      } else {
        await db.exercise.upsert({
          where: { id: deterministicId },
          update: payload,
          create: {
            id: deterministicId,
            version: 1,
            approvedAt: now,
            reviewDecision: 'APPROVE',
            reviewNotes: 'V30/V39/V40 5-stage studio WAV & contract verified',
            ...payload,
          },
        });
        v30Created += 1;
      }
    }

    // 3. Backfill curriculumStage, phonologicalPair, articulatoryCue, and linguistic metadata
    //    on existing APPROVED exercises WITHOUT altering status or modelAudio!
    const legacyApproved = await db.exercise.findMany({
      where: {
        status: 'APPROVED',
        OR: [
          { mediaSource: null },
          { mediaSource: { not: 'VERIFIED_VI_STUDIO_V30' } },
        ],
      },
      select: {
        id: true,
        targetText: true,
        contentUnit: true,
        minimalPairText: true,
        dialoguePrompt: true,
      },
    });

    let legacyEnrichedCount = 0;
    for (const row of legacyApproved) {
      const analysis = analyzeVietnameseText(row.targetText);
      const pair = detectPhonologicalPairGroup(row.targetText);
      const stage = inferExistingApprovedStage(row);
      const cueRecord = toCueRecord(pair);
      await db.exercise.update({
        where: { id: row.id },
        data: {
          curriculumStage: stage,
          phonologicalPair: pair,
          articulatoryCue: cueRecord as unknown as Prisma.InputJsonValue,
          ...(analysis.valid
            ? {
                syllableCount: analysis.syllableCount,
                tones: analysis.tones,
                initials: analysis.initials,
                rhymes: analysis.rhymes,
              }
            : {}),
        },
      });
      legacyEnrichedCount += 1;
    }

    // 4. Final verification summary
    const approvedByStageRows = await db.exercise.groupBy({
      by: ['curriculumStage'],
      where: { status: 'APPROVED', approved: true, enabled: true },
      _count: { _all: true },
    });
    const approvedBySourceRows = await db.exercise.groupBy({
      by: ['mediaSource'],
      where: { status: 'APPROVED', approved: true, enabled: true },
      _count: { _all: true },
    });
    const totalApproved = approvedByStageRows.reduce((acc, r) => acc + r._count._all, 0);
    const stageMap: Record<string, number> = {};
    for (const st of CURRICULUM_STAGES) {
      stageMap[st] = approvedByStageRows.find(r => r.curriculumStage === st)?._count._all ?? 0;
    }

    console.log(
      JSON.stringify(
        {
          event: 'V30_5STAGE_CURRICULUM_SEEDED',
          v30ManifestItems: manifest.items.length,
          lnManifestItems: lnManifestItems.length,
          v37ManifestItems: v37DiverseItems.length,
          v39ManifestItems: v39ExpandedItems.length,
          v40ManifestItems: v40MegaItems.length,
          dualDialectSeeded,
          foilAudioSeeded,
          storyBranchExercisesSeeded,
          v30RichSvgUpgraded,
          v30Created,
          v30Updated,
          legacyApprovedEnriched: legacyEnrichedCount,
          totalApprovedExercises: totalApproved,
          approvedByStage: stageMap,
          approvedByMediaSource: Object.fromEntries(
            approvedBySourceRows.map(r => [r.mediaSource ?? 'NULL', r._count._all]),
          ),
        },
        null,
        2,
      ),
    );

    if (totalApproved < 540) {
      throw new Error(`Expected >= 540 APPROVED exercises in PostgreSQL, got ${totalApproved}`);
    }
    for (const st of CURRICULUM_STAGES) {
      if ((stageMap[st] ?? 0) === 0) {
        throw new Error(`Stage ${st} has 0 APPROVED exercises!`);
      }
    }
  } finally {
    await db.$disconnect();
  }
}

const isDirectRun =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  runSeedV30Curriculum().catch(err => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[v30-seed] FAILED: ${msg}`);
    process.exit(1);
  });
}
