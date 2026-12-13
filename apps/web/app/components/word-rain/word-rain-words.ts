import {
  analyzeVietnameseSyllable,
  normalizeVietnameseText,
  type ReviewQueueItemType,
} from '@speakup/contracts';

export type WordRainPhonemeGroup =
  | 'L_N'
  | 'S_X'
  | 'TR_CH'
  | 'FINAL_CONSONANT'
  | 'TONE';

export type WordRainIllustrationKind =
  | 'non_la'
  | 'chiec_la'
  | 'con_ca'
  | 'bai_cat'
  | 'con_meo'
  | 'ngoi_sao'
  | 'xoi_gac'
  | 'hoa_sen'
  | 'cay_tre'
  | 'con_chim'
  | 'con_trau'
  | 'bong_lua'
  | 'mat_troi'
  | 'cai_noi'
  | 'cai_ban'
  | 'hop_sua'
  | 'cai_mu'
  | 'quyen_vo'
  | 'bat_com'
  | 'bong_hoa';

export interface WordRainLexiconEntry {
  readonly id: string;
  readonly word: string;
  readonly phrase78: string;
  readonly phonemeGroup: WordRainPhonemeGroup;
  readonly tier1Eligible: boolean;
  readonly minimalPairPartnerId?: string;
  readonly minimalPairFoils: readonly string[];
  readonly articulatoryHint: string;
  readonly modelAudioUrl: string;
  readonly promptImage: string;
  readonly illustrationKind: WordRainIllustrationKind;
  readonly initialHighlight: string;
  readonly codaHighlight: string;
  readonly toneLabel: string;
  readonly exerciseId?: string;
  readonly isDueReview?: boolean;
}

export const WORD_RAIN_LEXICON: readonly WordRainLexiconEntry[] = [
  // L / N group
  {
    id: 'wr-ln-non',
    word: 'nón',
    phrase78: 'nón',
    phonemeGroup: 'L_N',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-ln-lon',
    minimalPairFoils: ['lón', 'lón lá', 'lá non'],
    articulatoryHint: 'Nâng đầu lưỡi chạm nhẹ lợi trên rồi mở hơi mũi: nón',
    modelAudioUrl: '/audio/curriculum-v30/v30-s2-l-n-non-la.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
    illustrationKind: 'non_la',
    initialHighlight: 'n-',
    codaHighlight: '-n',
    toneLabel: 'Thanh sắc',
  },
  {
    id: 'wr-ln-lon',
    word: 'lón',
    phrase78: 'lón',
    phonemeGroup: 'L_N',
    tier1Eligible: false,
    minimalPairPartnerId: 'wr-ln-non',
    minimalPairFoils: ['nón'],
    articulatoryHint: 'Uốn nhẹ đầu lưỡi để luồng hơi thoát hai bên má: lón',
    modelAudioUrl: '/audio/curriculum-v30/v30-s1-l-n-la-non.wav',
    promptImage: '/illustrations/ln-v1/ln-not-la.svg',
    illustrationKind: 'chiec_la',
    initialHighlight: 'l-',
    codaHighlight: '-n',
    toneLabel: 'Thanh sắc',
  },
  {
    id: 'wr-ln-la',
    word: 'lá',
    phrase78: 'lá non',
    phonemeGroup: 'L_N',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-ln-na',
    minimalPairFoils: ['ná', 'ná non', 'nón lá'],
    articulatoryHint: 'Đặt đầu lưỡi sau răng trên và bật nhẹ không qua mũi: lá',
    modelAudioUrl: '/audio/curated-vi/la.wav',
    promptImage: '/illustrations/ln-v1/ln-not-la.svg',
    illustrationKind: 'chiec_la',
    initialHighlight: 'l-',
    codaHighlight: '',
    toneLabel: 'Thanh sắc',
  },
  {
    id: 'wr-ln-na',
    word: 'ná',
    phrase78: 'nắng ấm',
    phonemeGroup: 'L_N',
    tier1Eligible: false,
    minimalPairPartnerId: 'wr-ln-la',
    minimalPairFoils: ['lá', 'lắng ấm'],
    articulatoryHint: 'Chạm đầu lưỡi vào lợi trên với tiếng ngân mũi êm: ná',
    modelAudioUrl: '/audio/curriculum-v30/v30-s2-l-n-nang-am.wav',
    promptImage: '/illustrations/ln-v1/ln-gio-nang.svg',
    illustrationKind: 'mat_troi',
    initialHighlight: 'n-',
    codaHighlight: '',
    toneLabel: 'Thanh sắc',
  },
  {
    id: 'wr-ln-lua',
    word: 'lúa',
    phrase78: 'lúa mới',
    phonemeGroup: 'L_N',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-ln-noi',
    minimalPairFoils: ['núa', 'núa mới'],
    articulatoryHint: 'Mở đầu lưỡi linh hoạt, thả hơi trong trẻo: lúa',
    modelAudioUrl: '/audio/curriculum-v30/v30-s1-l-n-lua-moi.wav',
    promptImage: '/illustrations/v37-diverse/v37-ln-rice-harvest.svg',
    illustrationKind: 'bong_lua',
    initialHighlight: 'l-',
    codaHighlight: '',
    toneLabel: 'Thanh sắc',
  },
  {
    id: 'wr-ln-noi',
    word: 'nồi',
    phrase78: 'nồi cơm',
    phonemeGroup: 'L_N',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-ln-lua',
    minimalPairFoils: ['lồi', 'lồi cơm'],
    articulatoryHint: 'Giữ đầu lưỡi áp nhẹ lợi trên trước khi mở âm đôi: nồi',
    modelAudioUrl: '/audio/curriculum-v30/v30-s1-l-n-noi-com.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-noi.svg',
    illustrationKind: 'cai_noi',
    initialHighlight: 'n-',
    codaHighlight: '',
    toneLabel: 'Thanh huyền',
  },

  // S / X group
  {
    id: 'wr-sx-sao',
    word: 'sao',
    phrase78: 'ngôi sao',
    phonemeGroup: 'S_X',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-sx-xao',
    minimalPairFoils: ['xao', 'ngôi xao'],
    articulatoryHint: 'Nâng nhẹ đầu lưỡi hướng lên vòm trên khi mở hơi: sao',
    modelAudioUrl: '/audio/curated-vi/ngoi-sao.wav',
    promptImage: '/illustrations/items/ngoi-sao.svg',
    illustrationKind: 'ngoi_sao',
    initialHighlight: 's-',
    codaHighlight: '',
    toneLabel: 'Thanh ngang',
  },
  {
    id: 'wr-sx-xao',
    word: 'xôi',
    phrase78: 'xôi gấc',
    phonemeGroup: 'S_X',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-sx-sao',
    minimalPairFoils: ['sôi', 'sôi gấc'],
    articulatoryHint: 'Đặt đầu lưỡi gần mặt sau răng cửa dưới, hơi thoát êm: xôi',
    modelAudioUrl: '/audio/curriculum-v30/v30-s1-s-x-xoi-gac.wav',
    promptImage: '/illustrations/items/xoi-gac.svg',
    illustrationKind: 'xoi_gac',
    initialHighlight: 'x-',
    codaHighlight: '',
    toneLabel: 'Thanh ngang',
  },
  {
    id: 'wr-sx-sen',
    word: 'sen',
    phrase78: 'sen hồng',
    phonemeGroup: 'S_X',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-sx-xen',
    minimalPairFoils: ['xen', 'xen hồng'],
    articulatoryHint: 'Uốn nhẹ đầu lưỡi rồi khép gọn âm cuối -n: sen',
    modelAudioUrl: '/audio/curriculum-v30/v30-s1-s-x-sen-hong.wav',
    promptImage: '/illustrations/items/bong-hoa.svg',
    illustrationKind: 'hoa_sen',
    initialHighlight: 's-',
    codaHighlight: '-n',
    toneLabel: 'Thanh ngang',
  },
  {
    id: 'wr-sx-xen',
    word: 'xen',
    phrase78: 'xích đu',
    phonemeGroup: 'S_X',
    tier1Eligible: false,
    minimalPairPartnerId: 'wr-sx-sen',
    minimalPairFoils: ['sen', 'sích đu'],
    articulatoryHint: 'Mỉm nhẹ khóe môi, hơi xát mảnh ở phía trước răng: xen',
    modelAudioUrl: '/audio/curriculum-v30/v30-s1-s-x-xich-du.wav',
    promptImage: '/illustrations/items/xich-du.svg',
    illustrationKind: 'bong_hoa',
    initialHighlight: 'x-',
    codaHighlight: '-n',
    toneLabel: 'Thanh ngang',
  },

  // TR / CH group
  {
    id: 'wr-tc-tre',
    word: 'tre',
    phrase78: 'tre xanh',
    phonemeGroup: 'TR_CH',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-tc-che',
    minimalPairFoils: ['che', 'che xanh'],
    articulatoryHint: 'Nâng đầu lưỡi cong nhẹ lên vòm trên rồi bật rõ: tre',
    modelAudioUrl: '/audio/curriculum-v30/v30-s1-tr-ch-tre-xanh.wav',
    promptImage: '/illustrations/ln-v1/ln-lang-que.svg',
    illustrationKind: 'cay_tre',
    initialHighlight: 'tr-',
    codaHighlight: '',
    toneLabel: 'Thanh ngang',
  },
  {
    id: 'wr-tc-che',
    word: 'che',
    phrase78: 'che nắng',
    phonemeGroup: 'TR_CH',
    tier1Eligible: false,
    minimalPairPartnerId: 'wr-tc-tre',
    minimalPairFoils: ['tre', 'tre nắng'],
    articulatoryHint: 'Chạm mặt lưỡi nhẹ vào vòm trước, bật hơi gọn: che',
    modelAudioUrl: '/audio/curriculum-v30/v30-s1-tr-ch-che-nang.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
    illustrationKind: 'non_la',
    initialHighlight: 'ch-',
    codaHighlight: '',
    toneLabel: 'Thanh ngang',
  },
  {
    id: 'wr-tc-chim',
    word: 'chim',
    phrase78: 'chim non',
    phonemeGroup: 'TR_CH',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-tc-trau',
    minimalPairFoils: ['trim', 'trim non'],
    articulatoryHint: 'Đặt mặt lưỡi chạm vòm trước rồi khép hai môi ở cuối từ: chim',
    modelAudioUrl: '/audio/curated-vi/chim.wav',
    promptImage: '/illustrations/items/mat-troi.svg',
    illustrationKind: 'con_chim',
    initialHighlight: 'ch-',
    codaHighlight: '-m',
    toneLabel: 'Thanh ngang',
  },
  {
    id: 'wr-tc-trau',
    word: 'trâu',
    phrase78: 'trâu đồng',
    phonemeGroup: 'TR_CH',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-tc-chim',
    minimalPairFoils: ['châu', 'châu đồng'],
    articulatoryHint: 'Cong nhẹ đầu lưỡi khi mở âm rồi tròn môi về cuối: trâu',
    modelAudioUrl: '/audio/curated-vi/trau.wav',
    promptImage: '/illustrations/ln-v1/ln-lang-que.svg',
    illustrationKind: 'con_trau',
    initialHighlight: 'tr-',
    codaHighlight: '',
    toneLabel: 'Thanh ngang',
  },

  // FINAL_CONSONANT group (-t / open / -c, -n / -ng, -m / -p)
  {
    id: 'wr-fc-ca',
    word: 'cá',
    phrase78: 'cá',
    phonemeGroup: 'FINAL_CONSONANT',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-fc-cat',
    minimalPairFoils: ['cát', 'các'],
    articulatoryHint: 'Mở miệng thoáng và giữ nguyên âm mở đến hết tiếng: cá',
    modelAudioUrl: '/audio/curated-vi/ca.wav',
    promptImage: '/illustrations/v40-mega/v40-coral-reef-turtle.svg',
    illustrationKind: 'con_ca',
    initialHighlight: 'c-',
    codaHighlight: '',
    toneLabel: 'Thanh sắc',
  },
  {
    id: 'wr-fc-cat',
    word: 'cát',
    phrase78: 'cát',
    phonemeGroup: 'FINAL_CONSONANT',
    tier1Eligible: false,
    minimalPairPartnerId: 'wr-fc-ca',
    minimalPairFoils: ['cá', 'các'],
    articulatoryHint: 'Khép đầu lưỡi chạm lợi trên ở cuối tiếng thật gọn: cát',
    modelAudioUrl: '/audio/curated-vi/bat.wav',
    promptImage: '/illustrations/v39-expanded/v39-seashell-beach.svg',
    illustrationKind: 'bai_cat',
    initialHighlight: 'c-',
    codaHighlight: '-t',
    toneLabel: 'Thanh sắc',
  },
  {
    id: 'wr-fc-ban',
    word: 'bàn',
    phrase78: 'cái bàn',
    phonemeGroup: 'FINAL_CONSONANT',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-fc-com',
    minimalPairFoils: ['bàng', 'cái bàng'],
    articulatoryHint: 'Kết thúc bằng đầu lưỡi chạm nhẹ lợi trên để rõ âm -n: bàn',
    modelAudioUrl: '/audio/curated-vi/ban.wav',
    promptImage: '/illustrations/items/bong-hoa.svg',
    illustrationKind: 'cai_ban',
    initialHighlight: 'b-',
    codaHighlight: '-n',
    toneLabel: 'Thanh huyền',
  },
  {
    id: 'wr-fc-com',
    word: 'cơm',
    phrase78: 'bát cơm',
    phonemeGroup: 'FINAL_CONSONANT',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-fc-ban',
    minimalPairFoils: ['cơp', 'cơn', 'bát cơn'],
    articulatoryHint: 'Khép nhẹ hai môi lại ở cuối tiếng để giữ tròn âm -m: cơm',
    modelAudioUrl: '/audio/curated-vi/com.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-noi.svg',
    illustrationKind: 'bat_com',
    initialHighlight: 'c-',
    codaHighlight: '-m',
    toneLabel: 'Thanh ngang',
  },

  // TONE group (thanh hỏi / thanh ngã + distinct Tier 1 starters)
  {
    id: 'wr-tn-meo',
    word: 'mèo',
    phrase78: 'mèo tam thể',
    phonemeGroup: 'TONE',
    tier1Eligible: true,
    minimalPairFoils: ['méo', 'mẹo'],
    articulatoryHint: 'Hạ giọng êm và đều từ đầu đến cuối tiếng: mèo',
    modelAudioUrl: '/audio/curated-vi/meo.wav',
    promptImage: '/illustrations/items/bong-hoa.svg',
    illustrationKind: 'con_meo',
    initialHighlight: 'm-',
    codaHighlight: '',
    toneLabel: 'Thanh huyền',
  },
  {
    id: 'wr-tn-sua',
    word: 'sữa',
    phrase78: 'hộp sữa',
    phonemeGroup: 'TONE',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-tn-vo',
    minimalPairFoils: ['sửa', 'hộp sửa'],
    articulatoryHint: 'Nâng cao giọng ở nửa sau với nhịp nhấn rõ thanh ngã: sữa',
    modelAudioUrl: '/audio/curated-vi/sua.wav',
    promptImage: '/illustrations/items/bong-hoa.svg',
    illustrationKind: 'hop_sua',
    initialHighlight: 's-',
    codaHighlight: '',
    toneLabel: 'Thanh ngã',
  },
  {
    id: 'wr-tn-vo',
    word: 'vở',
    phrase78: 'quyển vở',
    phonemeGroup: 'TONE',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-tn-mu',
    minimalPairFoils: ['vỡ', 'quyển vỡ'],
    articulatoryHint: 'Hạ nhẹ giọng xuống rồi vuốt mềm lên cho thanh hỏi: vở',
    modelAudioUrl: '/audio/curated-vi/vo.wav',
    promptImage: '/illustrations/v40-mega/v40-library-globe-books.svg',
    illustrationKind: 'quyen_vo',
    initialHighlight: 'v-',
    codaHighlight: '',
    toneLabel: 'Thanh hỏi',
  },
  {
    id: 'wr-tn-mu',
    word: 'mũ',
    phrase78: 'mũ vải',
    phonemeGroup: 'TONE',
    tier1Eligible: true,
    minimalPairPartnerId: 'wr-tn-vo',
    minimalPairFoils: ['mủ', 'mủ vải'],
    articulatoryHint: 'Đưa giọng vươn cao dứt khoát ở nửa sau cho thanh ngã: mũ',
    modelAudioUrl: '/audio/curated-vi/mu.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
    illustrationKind: 'cai_mu',
    initialHighlight: 'm-',
    codaHighlight: '',
    toneLabel: 'Thanh ngã',
  },
];

export function mapRawPairToWordRainGroup(rawPair: string): WordRainPhonemeGroup {
  const clean = rawPair.trim().toLowerCase();
  if (clean.includes('l/n') || clean === 'l_n' || clean === 'ln') return 'L_N';
  if (clean.includes('s/x') || clean === 's_x' || clean === 'sx') return 'S_X';
  if (clean.includes('tr/ch') || clean === 'tr_ch' || clean === 'trch') return 'TR_CH';
  if (
    clean.includes('coda') ||
    clean.includes('final') ||
    clean.includes('n/ng') ||
    clean.includes('t/c') ||
    clean.includes('m/p') ||
    clean.includes('âm cuối')
  ) {
    return 'FINAL_CONSONANT';
  }
  if (clean.includes('tone') || clean.includes('hỏi') || clean.includes('ngã') || clean.includes('thanh')) {
    return 'TONE';
  }
  return 'L_N';
}

const DEFAULT_ILLUSTRATION_BY_GROUP: Readonly<Record<WordRainPhonemeGroup, {
  readonly kind: WordRainIllustrationKind;
  readonly image: string;
  readonly audio: string;
}>> = {
  L_N: {
    kind: 'non_la',
    image: '/illustrations/ln-v1/ln-cai-non.svg',
    audio: '/audio/curriculum-v30/v30-s2-l-n-non-la.wav',
  },
  S_X: {
    kind: 'ngoi_sao',
    image: '/illustrations/items/ngoi-sao.svg',
    audio: '/audio/curated-vi/ngoi-sao.wav',
  },
  TR_CH: {
    kind: 'cay_tre',
    image: '/illustrations/ln-v1/ln-lang-que.svg',
    audio: '/audio/curriculum-v30/v30-s1-tr-ch-tre-xanh.wav',
  },
  FINAL_CONSONANT: {
    kind: 'cai_ban',
    image: '/illustrations/items/bong-hoa.svg',
    audio: '/audio/curated-vi/ban.wav',
  },
  TONE: {
    kind: 'quyen_vo',
    image: '/illustrations/v40-mega/v40-library-globe-books.svg',
    audio: '/audio/curated-vi/vo.wav',
  },
};

function deriveToneLabelVi(rawTone: string): string {
  if (rawTone === 'sắc') return 'Thanh sắc';
  if (rawTone === 'huyền') return 'Thanh huyền';
  if (rawTone === 'hỏi') return 'Thanh hỏi';
  if (rawTone === 'ngã') return 'Thanh ngã';
  if (rawTone === 'nặng') return 'Thanh nặng';
  return 'Thanh ngang';
}

export function buildWordRainReviewEntries(
  dueItems: readonly Pick<
    ReviewQueueItemType,
    'exerciseId' | 'targetText' | 'minimalPairText' | 'phonologicalPair'
  >[],
  focusPhonemeGroups?: readonly string[] | null,
): WordRainLexiconEntry[] {
  if (!Array.isArray(dueItems) || dueItems.length === 0) return [];
  const preferredGroups = new Set(
    (focusPhonemeGroups ?? []).map(raw => mapRawPairToWordRainGroup(raw)),
  );
  const seenExercises = new Set<string>();
  const built: WordRainLexiconEntry[] = [];

  for (const item of dueItems) {
    const cleanExerciseId = (item.exerciseId ?? '').trim();
    const cleanTarget = normalizeVietnameseText(item.targetText ?? '').trim();
    if (!cleanExerciseId || !cleanTarget || seenExercises.has(cleanExerciseId)) continue;
    seenExercises.add(cleanExerciseId);

    const lowerTarget = cleanTarget.toLocaleLowerCase('vi-VN');
    const matchedTemplate = WORD_RAIN_LEXICON.find(
      e =>
        e.word.toLocaleLowerCase('vi-VN') === lowerTarget ||
        e.phrase78.toLocaleLowerCase('vi-VN') === lowerTarget,
    );
    const group = matchedTemplate
      ? matchedTemplate.phonemeGroup
      : mapRawPairToWordRainGroup(item.phonologicalPair ?? '');
    const tokens = cleanTarget.split(/\s+/).filter(Boolean);
    const shortWord = tokens.length === 1 ? cleanTarget : (matchedTemplate?.word ?? cleanTarget);
    const firstSyl = analyzeVietnameseSyllable(tokens[0] ?? cleanTarget);
    const lastSyl = analyzeVietnameseSyllable(tokens[tokens.length - 1] ?? cleanTarget);
    const codaMatch = /(?:ng|nh|ch|c|m|n|p|t)$/u.exec(lastSyl.valid ? lastSyl.rhyme : '');
    const cleanFoil = item.minimalPairText ? normalizeVietnameseText(item.minimalPairText).trim() : '';
    const defaults = DEFAULT_ILLUSTRATION_BY_GROUP[group];

    built.push({
      id: `wr-due-${cleanExerciseId}`,
      word: shortWord,
      phrase78: cleanTarget,
      phonemeGroup: group,
      tier1Eligible: true,
      minimalPairFoils: cleanFoil
        ? Array.from(new Set([cleanFoil, ...(matchedTemplate?.minimalPairFoils ?? [])]))
        : (matchedTemplate?.minimalPairFoils ?? []),
      articulatoryHint:
        matchedTemplate?.articulatoryHint ??
        `Từ đến hạn ôn trong Giỏ thẻ nhớ lâu — bé đọc chậm và rõ âm: ${cleanTarget}`,
      modelAudioUrl: matchedTemplate?.modelAudioUrl ?? defaults.audio,
      promptImage: matchedTemplate?.promptImage ?? defaults.image,
      illustrationKind: matchedTemplate?.illustrationKind ?? defaults.kind,
      initialHighlight:
        matchedTemplate?.initialHighlight ??
        (firstSyl.valid && firstSyl.initial ? `${firstSyl.initial}-` : 'âm-'),
      codaHighlight:
        matchedTemplate?.codaHighlight ?? (codaMatch?.[0] ? `-${codaMatch[0]}` : ''),
      toneLabel:
        matchedTemplate?.toneLabel ??
        deriveToneLabelVi(firstSyl.valid ? firstSyl.tone : 'ngang'),
      exerciseId: cleanExerciseId,
      isDueReview: true,
    });
  }

  return built.sort((a, b) => {
    const aPinned = preferredGroups.has(a.phonemeGroup) ? 0 : 1;
    const bPinned = preferredGroups.has(b.phonemeGroup) ? 0 : 1;
    return aPinned - bPinned;
  });
}
