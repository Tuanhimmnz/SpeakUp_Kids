import {
  analyzeVietnameseSyllable,
  normalizeVietnameseText,
  stripVietnameseDiacritics,
} from '@speakup/contracts';

export type WordRainPhase =
  | 'Ready'
  | 'Falling'
  | 'Listening'
  | 'Scoring'
  | 'Paused'
  | 'Summary';

export type WordRainDifficultyLevel = 1 | 2 | 3;

export type WordRainPhonemeGroup =
  | 'L_N'
  | 'S_X'
  | 'TR_CH'
  | 'FINAL_CONSONANT'
  | 'TONE';

export type WordRainAgeBand = '4-6' | '7-8';

export type WordRainCardRenderMode = 'picture-first' | 'word-highlight';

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
}

export interface WordRainDifficultySpec {
  readonly level: WordRainDifficultyLevel;
  readonly label: string;
  readonly subtitle: string;
  readonly baseFallSpeedPxPerSec: number;
  readonly maxSimultaneousCards: number;
  readonly spawnIntervalMs: number;
  readonly spawnMinimalPairCompetitors: boolean;
  readonly correctXpReward: number;
}

export interface WordRainPhonemeGroupMeta {
  readonly id: WordRainPhonemeGroup;
  readonly label: string;
  readonly shortHint: string;
}

export interface WordRainFallingCard {
  readonly instanceId: string;
  readonly entryId: string;
  readonly word: string;
  readonly displayWord: string;
  readonly phonemeGroup: WordRainPhonemeGroup;
  readonly renderMode: WordRainCardRenderMode;
  readonly lane: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly baseSpeedPxPerSec: number;
  readonly modelAudioUrl: string;
  readonly promptImage: string;
  readonly illustrationKind: WordRainIllustrationKind;
  readonly initialHighlight: string;
  readonly codaHighlight: string;
  readonly toneLabel: string;
  readonly minimalPairFoils: readonly string[];
  readonly articulatoryHint: string;
  readonly isMinimalPairWave: boolean;
  readonly confusedGlowRemainingMs: number;
}

export interface WordRainStarParticle {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly radius: number;
  readonly lifeRemainingMs: number;
  readonly totalLifeMs: number;
  readonly colorHex: string;
}

export interface WordRainHintBanner {
  readonly cardInstanceId: string;
  readonly word: string;
  readonly hint: string;
  readonly remainingMs: number;
}

export interface WordRainReviewItem {
  readonly entryId: string;
  readonly word: string;
  readonly phonemeGroup: WordRainPhonemeGroup;
  readonly modelAudioUrl: string;
  readonly promptImage: string;
  readonly articulatoryHint: string;
  readonly count: number;
}

export interface WordRainDailyTurnPayload {
  readonly idempotencyKey: string;
  readonly entryId: string;
  readonly word: string;
  readonly phonemeGroup: WordRainPhonemeGroup;
  readonly verdict: 'CORRECT' | 'CONFUSED';
  readonly xpEarned: number;
  readonly durationSeconds?: number;
  readonly source: 'WORD_RAIN';
  readonly reason: 'SPOKEN_MATCH' | 'MINIMAL_PAIR_CONFUSED' | 'BASKET_REVIEW';
}

export type WordRainEngineEvent =
  | {
      readonly type: 'PLAY_CHIME';
      readonly word: string;
      readonly xpAwarded: number;
    }
  | {
      readonly type: 'REPLAY_MODEL_AUDIO';
      readonly word: string;
      readonly modelAudioUrl: string;
      readonly playbackRate: number;
      readonly hint: string;
    }
  | {
      readonly type: 'CARD_LANDED_IN_BASKET';
      readonly word: string;
      readonly entryId: string;
    }
  | {
      readonly type: 'ROUND_COMPLETED';
      readonly totalXp: number;
      readonly starsEarned: number;
    };

export interface WordRainEngineConfig {
  readonly ageBand?: WordRainAgeBand;
  readonly level?: WordRainDifficultyLevel;
  readonly phonemeGroup?: WordRainPhonemeGroup;
  readonly slowMode?: boolean;
  readonly roundDurationMs?: number;
  readonly stageWidth?: number;
  readonly stageHeight?: number;
  readonly groundY?: number;
  readonly seed?: number;
}

export interface WordRainEngineState {
  readonly phase: WordRainPhase;
  readonly resumePhaseFromPause: 'Falling';
  readonly ageBand: WordRainAgeBand;
  readonly level: WordRainDifficultyLevel;
  readonly phonemeGroup: WordRainPhonemeGroup;
  readonly slowMode: boolean;
  readonly roundDurationMs: number;
  readonly remainingMs: number;
  readonly elapsedMs: number;
  readonly stageWidth: number;
  readonly stageHeight: number;
  readonly groundY: number;
  readonly activeCards: readonly WordRainFallingCard[];
  readonly starParticles: readonly WordRainStarParticle[];
  readonly activeHintBanner: WordRainHintBanner | null;
  readonly basketCatchPulseMs: number;
  readonly xp: number;
  readonly correctCount: number;
  readonly confusedCount: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly masteredWords: readonly string[];
  readonly missedForReview: readonly WordRainReviewItem[];
  readonly pendingDailyTurns: readonly WordRainDailyTurnPayload[];
  readonly recentEvents: readonly WordRainEngineEvent[];
  readonly spawnCooldownMs: number;
  readonly nextSpawnIndex: number;
  readonly nextInstanceSeq: number;
  readonly rngState: number;
}

export interface WordRainPronunciationInput {
  readonly verdict: 'CORRECT' | 'CONFUSED' | 'NO_MATCH';
  readonly matchedWord?: string | null;
  readonly targetCardInstanceId?: string | null;
  readonly transcript?: string | null;
  readonly articulatoryHint?: string | null;
  readonly authRequired?: boolean;
}

export const WORD_RAIN_DEFAULT_ROUND_MS = 90_000;
export const WORD_RAIN_SLOW_MODE_MULTIPLIER = 0.8;
export const WORD_RAIN_NORMAL_MULTIPLIER = 1.0;
export const WORD_RAIN_STAGE_WIDTH = 760;
export const WORD_RAIN_STAGE_HEIGHT = 500;
export const WORD_RAIN_DEFAULT_GROUND_Y = 392;

export const WORD_RAIN_PHONEME_GROUPS: readonly WordRainPhonemeGroupMeta[] = [
  {
    id: 'L_N',
    label: 'L / N',
    shortHint: 'Phân biệt đầu lưỡi cong nhẹ và đầu lưỡi chạm lợi trên',
  },
  {
    id: 'S_X',
    label: 'S / X',
    shortHint: 'Phân biệt âm uốn lưỡi nhẹ và âm mặt lưỡi thoát hơi êm',
  },
  {
    id: 'TR_CH',
    label: 'TR / CH',
    shortHint: 'Phân biệt đầu lưỡi nâng nhẹ và mặt lưỡi chạm vòm trước',
  },
  {
    id: 'FINAL_CONSONANT',
    label: 'Âm cuối',
    shortHint: 'Giữ rõ âm khép cuối từ như -n / -ng, -t / -c, -m / -p',
  },
  {
    id: 'TONE',
    label: 'Thanh điệu',
    shortHint: 'Lắng nghe đường nét trầm bổng của thanh hỏi và thanh ngã',
  },
];

export const WORD_RAIN_DIFFICULTY_SPECS: Readonly<
  Record<WordRainDifficultyLevel, WordRainDifficultySpec>
> = {
  1: {
    level: 1,
    label: 'Khởi động',
    subtitle: 'Nhịp rơi thong thả, tối đa 2 thẻ rõ ràng',
    baseFallSpeedPxPerSec: 42,
    maxSimultaneousCards: 2,
    spawnIntervalMs: 2500,
    spawnMinimalPairCompetitors: false,
    correctXpReward: 10,
  },
  2: {
    level: 2,
    label: 'Vững nhịp',
    subtitle: 'Nhịp vừa phải, tối đa 3 thẻ theo nhóm âm trọng tâm',
    baseFallSpeedPxPerSec: 58,
    maxSimultaneousCards: 3,
    spawnIntervalMs: 1950,
    spawnMinimalPairCompetitors: false,
    correctXpReward: 10,
  },
  3: {
    level: 3,
    label: 'Thử thách cặp âm',
    subtitle: 'Cặp từ tối thiểu cùng rơi để bé phát âm thật tròn vành',
    baseFallSpeedPxPerSec: 74,
    maxSimultaneousCards: 3,
    spawnIntervalMs: 1750,
    spawnMinimalPairCompetitors: true,
    correctXpReward: 15,
  },
};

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

function wrapIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  const quotient = Math.floor(index / length);
  return index - quotient * length;
}

function nextDeterministicSeed(seed: number): number {
  const next = Math.imul(seed ^ 0x9e3779b9, 1664525) + 1013904223;
  return next >>> 0;
}

export function resolveWordRainCardRenderMode(
  ageBand: WordRainAgeBand,
): WordRainCardRenderMode {
  return ageBand === '4-6' ? 'picture-first' : 'word-highlight';
}

export function getEffectiveFallSpeedMultiplier(slowMode: boolean): number {
  return slowMode ? WORD_RAIN_SLOW_MODE_MULTIPLIER : WORD_RAIN_NORMAL_MULTIPLIER;
}

export function getEffectiveModelPlaybackRate(slowMode: boolean): number {
  return slowMode ? WORD_RAIN_SLOW_MODE_MULTIPLIER : WORD_RAIN_NORMAL_MULTIPLIER;
}

export function computeWordRainStarsEarned(correctCount: number, xp: number): number {
  if (correctCount >= 8 || xp >= 90) return 3;
  if (correctCount >= 4 || xp >= 40) return 2;
  return 1;
}

export function inferPhonemeGroupFromProfile(
  focusGroups?: readonly string[] | null,
): WordRainPhonemeGroup {
  if (!focusGroups || focusGroups.length === 0) return 'L_N';
  for (const raw of focusGroups) {
    const clean = raw.trim().toLowerCase();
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
  }
  return 'L_N';
}

export function getPoolForTierAndGroup(
  level: WordRainDifficultyLevel,
  phonemeGroup: WordRainPhonemeGroup,
): readonly WordRainLexiconEntry[] {
  if (level === 1) {
    // Tier 1 (Khởi động): distinct familiar words across catalogue, prioritizing selected focus group first
    const focusTier1 = WORD_RAIN_LEXICON.filter(
      item => item.tier1Eligible && item.phonemeGroup === phonemeGroup,
    );
    const otherTier1 = WORD_RAIN_LEXICON.filter(
      item => item.tier1Eligible && item.phonemeGroup !== phonemeGroup,
    );
    return [...focusTier1, ...otherTier1];
  }
  const groupEntries = WORD_RAIN_LEXICON.filter(item => item.phonemeGroup === phonemeGroup);
  if (level === 2) {
    const eligible = groupEntries.filter(item => item.tier1Eligible);
    return eligible.length >= 2 ? eligible : groupEntries;
  }
  return groupEntries.length > 0 ? groupEntries : WORD_RAIN_LEXICON;
}

export function buildCardDimensions(renderMode: WordRainCardRenderMode): {
  width: number;
  height: number;
} {
  if (renderMode === 'picture-first') {
    return { width: 164, height: 124 };
  }
  return { width: 176, height: 96 };
}

function computeLaneX(
  lane: number,
  laneCount: number,
  stageWidth: number,
  cardWidth: number,
): number {
  const safeLanes = Math.max(2, laneCount);
  const horizontalMargin = 36;
  const usableWidth = Math.max(cardWidth * safeLanes, stageWidth - horizontalMargin * 2);
  const slotWidth = usableWidth / safeLanes;
  const clampedLane = wrapIndex(Math.max(0, lane), safeLanes);
  const center = horizontalMargin + slotWidth * clampedLane + slotWidth * 0.5;
  return Math.round(
    Math.max(16, Math.min(stageWidth - cardWidth - 16, center - cardWidth * 0.5)),
  );
}

export function createWordRainFallingCard(params: {
  entry: WordRainLexiconEntry;
  ageBand: WordRainAgeBand;
  level: WordRainDifficultyLevel;
  lane: number;
  stageWidth: number;
  instanceSeq: number;
  startY?: number;
  isMinimalPairWave?: boolean;
}): WordRainFallingCard {
  const renderMode = resolveWordRainCardRenderMode(params.ageBand);
  const dims = buildCardDimensions(renderMode);
  const spec = WORD_RAIN_DIFFICULTY_SPECS[params.level];
  const laneCount = 3;
  const usePhraseDisplay =
    params.ageBand === '7-8' && !params.isMinimalPairWave && params.entry.phrase78.trim().length > 0;
  const displayWord = usePhraseDisplay ? params.entry.phrase78 : params.entry.word;

  return {
    instanceId: `wr-card-${params.instanceSeq}`,
    entryId: params.entry.id,
    word: displayWord,
    displayWord,
    phonemeGroup: params.entry.phonemeGroup,
    renderMode,
    lane: wrapIndex(params.lane, laneCount),
    x: computeLaneX(params.lane, laneCount, params.stageWidth, dims.width),
    y: params.startY ?? 72,
    width: dims.width,
    height: dims.height,
    baseSpeedPxPerSec: spec.baseFallSpeedPxPerSec,
    modelAudioUrl: params.entry.modelAudioUrl,
    promptImage: params.entry.promptImage,
    illustrationKind: params.entry.illustrationKind,
    initialHighlight: params.entry.initialHighlight,
    codaHighlight: params.entry.codaHighlight,
    toneLabel: params.entry.toneLabel,
    minimalPairFoils: params.entry.minimalPairFoils,
    articulatoryHint: params.entry.articulatoryHint,
    isMinimalPairWave: Boolean(params.isMinimalPairWave),
    confusedGlowRemainingMs: 0,
  };
}

export function createInitialWordRainState(
  config: WordRainEngineConfig = {},
): WordRainEngineState {
  const ageBand = config.ageBand ?? '4-6';
  const level = config.level ?? 1;
  const phonemeGroup = config.phonemeGroup ?? 'L_N';
  const slowMode = Boolean(config.slowMode);
  const roundDurationMs =
    typeof config.roundDurationMs === 'number' && config.roundDurationMs >= 5_000
      ? config.roundDurationMs
      : WORD_RAIN_DEFAULT_ROUND_MS;
  const stageWidth = config.stageWidth ?? WORD_RAIN_STAGE_WIDTH;
  const stageHeight = config.stageHeight ?? WORD_RAIN_STAGE_HEIGHT;
  const groundY = config.groundY ?? WORD_RAIN_DEFAULT_GROUND_Y;
  const seed = (config.seed ?? 20261213) >>> 0;

  return {
    phase: 'Ready',
    resumePhaseFromPause: 'Falling',
    ageBand,
    level,
    phonemeGroup,
    slowMode,
    roundDurationMs,
    remainingMs: roundDurationMs,
    elapsedMs: 0,
    stageWidth,
    stageHeight,
    groundY,
    activeCards: [],
    starParticles: [],
    activeHintBanner: null,
    basketCatchPulseMs: 0,
    xp: 0,
    correctCount: 0,
    confusedCount: 0,
    streak: 0,
    bestStreak: 0,
    masteredWords: [],
    missedForReview: [],
    pendingDailyTurns: [],
    recentEvents: [],
    spawnCooldownMs: 0,
    nextSpawnIndex: 0,
    nextInstanceSeq: 1,
    rngState: seed,
  };
}

function spawnNextWaveIfEligible(state: WordRainEngineState): WordRainEngineState {
  const spec = WORD_RAIN_DIFFICULTY_SPECS[state.level];
  if (state.activeCards.length >= spec.maxSimultaneousCards) {
    return state;
  }

  const pool = getPoolForTierAndGroup(state.level, state.phonemeGroup);
  if (pool.length === 0) return state;

  const occupiedWords = new Set(state.activeCards.map(c => c.entryId));
  const occupiedTopLanes = new Set(
    state.activeCards.filter(c => c.y < 168).map(c => c.lane),
  );

  const availableLanes = [0, 1, 2].filter(l => !occupiedTopLanes.has(l));
  if (availableLanes.length === 0) {
    return {
      ...state,
      spawnCooldownMs: 420,
    };
  }

  let chosenEntry = pool[wrapIndex(state.nextSpawnIndex, pool.length)]!;
  for (let offset = 0; offset < pool.length; offset += 1) {
    const candidate = pool[wrapIndex(state.nextSpawnIndex + offset, pool.length)]!;
    if (!occupiedWords.has(candidate.id)) {
      chosenEntry = candidate;
      break;
    }
  }

  const nextRng = nextDeterministicSeed(state.rngState);
  const primaryLane = availableLanes[wrapIndex(nextRng, availableLanes.length)]!;
  let seq = state.nextInstanceSeq;
  const spawned: WordRainFallingCard[] = [];

  const partnerEntry =
    spec.spawnMinimalPairCompetitors && chosenEntry.minimalPairPartnerId
      ? WORD_RAIN_LEXICON.find(item => item.id === chosenEntry.minimalPairPartnerId) ?? null
      : null;

  const canSpawnCompetitorPair =
    Boolean(partnerEntry) &&
    !occupiedWords.has(partnerEntry!.id) &&
    availableLanes.length >= 2 &&
    state.activeCards.length + 2 <= spec.maxSimultaneousCards;

  const primaryCard = createWordRainFallingCard({
    entry: chosenEntry,
    ageBand: state.ageBand,
    level: state.level,
    lane: primaryLane,
    stageWidth: state.stageWidth,
    instanceSeq: seq,
    startY: 72,
    isMinimalPairWave: canSpawnCompetitorPair,
  });
  seq += 1;
  spawned.push(primaryCard);

  if (canSpawnCompetitorPair && partnerEntry) {
    const remainingLanes = availableLanes.filter(l => l !== primaryLane);
    const partnerLane = remainingLanes[0]!;
    const competitorCard = createWordRainFallingCard({
      entry: partnerEntry,
      ageBand: state.ageBand,
      level: state.level,
      lane: partnerLane,
      stageWidth: state.stageWidth,
      instanceSeq: seq,
      startY: 86,
      isMinimalPairWave: true,
    });
    seq += 1;
    spawned.push(competitorCard);
  }

  return {
    ...state,
    activeCards: [...state.activeCards, ...spawned],
    spawnCooldownMs: spec.spawnIntervalMs,
    nextSpawnIndex: state.nextSpawnIndex + 1,
    nextInstanceSeq: seq,
    rngState: nextRng,
  };
}

export function startWordRainRound(
  state: WordRainEngineState,
  overrides?: Partial<
    Pick<WordRainEngineConfig, 'ageBand' | 'level' | 'phonemeGroup' | 'slowMode' | 'roundDurationMs'>
  >,
): WordRainEngineState {
  const reset = createInitialWordRainState({
    ageBand: overrides?.ageBand ?? state.ageBand,
    level: overrides?.level ?? state.level,
    phonemeGroup: overrides?.phonemeGroup ?? state.phonemeGroup,
    slowMode: overrides?.slowMode ?? state.slowMode,
    roundDurationMs: overrides?.roundDurationMs ?? state.roundDurationMs,
    stageWidth: state.stageWidth,
    stageHeight: state.stageHeight,
    groundY: state.groundY,
    seed: state.rngState,
  });

  const fallingState: WordRainEngineState = {
    ...reset,
    phase: 'Falling',
  };
  return spawnNextWaveIfEligible(fallingState);
}

export function pauseWordRainRound(state: WordRainEngineState): WordRainEngineState {
  if (
    state.phase !== 'Falling' &&
    state.phase !== 'Listening' &&
    state.phase !== 'Scoring'
  ) {
    return state;
  }
  return {
    ...state,
    phase: 'Paused',
    resumePhaseFromPause: 'Falling',
    recentEvents: [],
  };
}

export function resumeWordRainRound(state: WordRainEngineState): WordRainEngineState {
  if (state.phase !== 'Paused') {
    return state;
  }
  return {
    ...state,
    phase: state.resumePhaseFromPause,
    recentEvents: [],
  };
}

export function toggleWordRainPause(state: WordRainEngineState): WordRainEngineState {
  if (state.phase === 'Paused') {
    return resumeWordRainRound(state);
  }
  return pauseWordRainRound(state);
}

export function setWordRainSlowMode(
  state: WordRainEngineState,
  slowMode: boolean,
): WordRainEngineState {
  return {
    ...state,
    slowMode,
  };
}

export function setWordRainConfiguration(
  state: WordRainEngineState,
  patch: {
    ageBand?: WordRainAgeBand;
    level?: WordRainDifficultyLevel;
    phonemeGroup?: WordRainPhonemeGroup;
  },
): WordRainEngineState {
  const nextAgeBand = patch.ageBand ?? state.ageBand;
  const nextLevel = patch.level ?? state.level;
  const nextGroup = patch.phonemeGroup ?? state.phonemeGroup;
  const nextRenderMode = resolveWordRainCardRenderMode(nextAgeBand);
  const dims = buildCardDimensions(nextRenderMode);
  const spec = WORD_RAIN_DIFFICULTY_SPECS[nextLevel];

  const updatedCards = state.activeCards.map(card => ({
    ...card,
    renderMode: nextRenderMode,
    width: dims.width,
    height: dims.height,
    x: computeLaneX(card.lane, 3, state.stageWidth, dims.width),
    baseSpeedPxPerSec: spec.baseFallSpeedPxPerSec,
  }));

  return {
    ...state,
    ageBand: nextAgeBand,
    level: nextLevel,
    phonemeGroup: nextGroup,
    activeCards: updatedCards,
  };
}

export function beginWordRainListening(state: WordRainEngineState): WordRainEngineState {
  if (state.phase !== 'Falling') {
    return state;
  }
  return {
    ...state,
    phase: 'Listening',
    recentEvents: [],
  };
}

export function cancelWordRainListening(state: WordRainEngineState): WordRainEngineState {
  if (state.phase !== 'Listening') {
    return state;
  }
  return {
    ...state,
    phase: 'Falling',
    recentEvents: [],
  };
}

export function beginWordRainScoring(state: WordRainEngineState): WordRainEngineState {
  if (state.phase !== 'Listening' && state.phase !== 'Falling') {
    return state;
  }
  return {
    ...state,
    phase: 'Scoring',
    recentEvents: [],
  };
}

export function finishWordRainRound(state: WordRainEngineState): WordRainEngineState {
  if (state.phase === 'Summary') return state;
  const stars = computeWordRainStarsEarned(state.correctCount, state.xp);
  return {
    ...state,
    phase: 'Summary',
    remainingMs: 0,
    recentEvents: [
      {
        type: 'ROUND_COMPLETED',
        totalXp: state.xp,
        starsEarned: stars,
      },
    ],
  };
}

function createBurstParticlesForCard(
  card: WordRainFallingCard,
  baseSeq: number,
): readonly WordRainStarParticle[] {
  const cx = card.x + card.width * 0.5;
  const cy = Math.max(56, card.y - card.height * 0.5);
  const palette = ['#f59e0b', '#fbbf24', '#fde047', '#10b981', '#38bdf8'];
  const count = 14;
  const particles: WordRainStarParticle[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count - Math.PI * 0.5;
    const ringBoost = wrapIndex(i, 2) === 0 ? 158 : 104;
    particles.push({
      id: `wr-star-${baseSeq}-${i}`,
      x: cx,
      y: cy,
      vx: Math.cos(angle) * ringBoost,
      vy: Math.sin(angle) * ringBoost - 38,
      radius: wrapIndex(i, 2) === 0 ? 7.5 : 5,
      lifeRemainingMs: 680,
      totalLifeMs: 680,
      colorHex: palette[wrapIndex(i, palette.length)]!,
    });
  }
  return particles;
}

function appendReviewItem(
  existing: readonly WordRainReviewItem[],
  card: WordRainFallingCard,
): readonly WordRainReviewItem[] {
  const idx = existing.findIndex(item => item.entryId === card.entryId);
  if (idx === -1) {
    return [
      ...existing,
      {
        entryId: card.entryId,
        word: card.word,
        phonemeGroup: card.phonemeGroup,
        modelAudioUrl: card.modelAudioUrl,
        promptImage: card.promptImage,
        articulatoryHint: card.articulatoryHint,
        count: 1,
      },
    ];
  }
  return existing.map((item, i) =>
    i === idx ? { ...item, count: item.count + 1 } : item,
  );
}

/**
 * Advances the deterministic WordRain simulation by `dtMs` milliseconds.
 * Invariant: While `Paused` (or `Ready` / `Summary`), `dt = 0` — zero card drift and zero timer drift!
 */
export function stepWordRainEngine(
  state: WordRainEngineState,
  dtMs: number,
): WordRainEngineState {
  if (
    state.phase === 'Ready' ||
    state.phase === 'Paused' ||
    state.phase === 'Summary'
  ) {
    return state.recentEvents.length > 0 ? { ...state, recentEvents: [] } : state;
  }

  const safeDtMs = Number.isFinite(dtMs) && dtMs > 0 ? Math.min(dtMs, 250) : 0;
  if (safeDtMs === 0) {
    return state;
  }

  const dtSec = safeDtMs / 1000;
  const slowMult = getEffectiveFallSpeedMultiplier(state.slowMode);
  const phaseDampener =
    state.phase === 'Scoring' ? 0.25 : state.phase === 'Listening' ? 0.65 : 1.0;

  const events: WordRainEngineEvent[] = [];
  const survivingCards: WordRainFallingCard[] = [];
  let updatedReview = state.missedForReview;
  let updatedDailyTurns = state.pendingDailyTurns;
  let updatedStreak = state.streak;
  let basketPulse = Math.max(0, state.basketCatchPulseMs - safeDtMs);

  for (const card of state.activeCards) {
    const nextConfusedGlow = Math.max(0, card.confusedGlowRemainingMs - safeDtMs);
    const confusionSlowFactor = card.confusedGlowRemainingMs > 0 ? 0.45 : 1.0;
    const dy =
      card.baseSpeedPxPerSec * slowMult * phaseDampener * confusionSlowFactor * dtSec;
    const rawNextY = card.y + dy;

    // Hold cards just above basket rim while an utterance is actively Scoring in-flight
    const nextY =
      state.phase === 'Scoring'
        ? Math.min(state.groundY - 2, rawNextY)
        : rawNextY;

    if (nextY >= state.groundY) {
      updatedReview = appendReviewItem(updatedReview, card);
      updatedStreak = 0;
      basketPulse = 680;
      events.push({
        type: 'CARD_LANDED_IN_BASKET',
        word: card.word,
        entryId: card.entryId,
      });
      updatedDailyTurns = [
        ...updatedDailyTurns,
        {
          idempotencyKey: `wr-basket-${card.instanceId}-${state.elapsedMs + safeDtMs}`,
          entryId: card.entryId,
          word: card.word,
          phonemeGroup: card.phonemeGroup,
          verdict: 'CONFUSED',
          xpEarned: 0,
          source: 'WORD_RAIN',
          reason: 'BASKET_REVIEW',
        },
      ];
    } else {
      survivingCards.push({
        ...card,
        y: nextY,
        confusedGlowRemainingMs: nextConfusedGlow,
      });
    }
  }

  const nextParticles: WordRainStarParticle[] = [];
  for (const p of state.starParticles) {
    const rem = p.lifeRemainingMs - safeDtMs;
    if (rem > 0) {
      nextParticles.push({
        ...p,
        x: p.x + p.vx * dtSec,
        y: p.y + p.vy * dtSec,
        vy: p.vy + 210 * dtSec,
        lifeRemainingMs: rem,
      });
    }
  }

  const nextHint =
    state.activeHintBanner && state.activeHintBanner.remainingMs - safeDtMs > 0
      ? {
          ...state.activeHintBanner,
          remainingMs: state.activeHintBanner.remainingMs - safeDtMs,
        }
      : null;

  const nextElapsed = state.elapsedMs + safeDtMs;
  const nextRemaining = Math.max(0, state.remainingMs - safeDtMs);

  if (nextRemaining <= 0) {
    const stars = computeWordRainStarsEarned(state.correctCount, state.xp);
    events.push({
      type: 'ROUND_COMPLETED',
      totalXp: state.xp,
      starsEarned: stars,
    });
    return {
      ...state,
      phase: 'Summary',
      elapsedMs: nextElapsed,
      remainingMs: 0,
      activeCards: survivingCards,
      starParticles: nextParticles,
      activeHintBanner: nextHint,
      basketCatchPulseMs: basketPulse,
      streak: updatedStreak,
      missedForReview: updatedReview,
      pendingDailyTurns: updatedDailyTurns,
      recentEvents: events,
    };
  }

  const nextCooldown = Math.max(0, state.spawnCooldownMs - safeDtMs);
  let intermediate: WordRainEngineState = {
    ...state,
    elapsedMs: nextElapsed,
    remainingMs: nextRemaining,
    activeCards: survivingCards,
    starParticles: nextParticles,
    activeHintBanner: nextHint,
    basketCatchPulseMs: basketPulse,
    streak: updatedStreak,
    missedForReview: updatedReview,
    pendingDailyTurns: updatedDailyTurns,
    spawnCooldownMs: nextCooldown,
    recentEvents: events,
  };

  if (
    state.phase === 'Falling' &&
    (nextCooldown <= 0 || survivingCards.length === 0)
  ) {
    intermediate = spawnNextWaveIfEligible(intermediate);
  }

  return intermediate;
}

function cleanSpeechToken(text: string): string {
  return normalizeVietnameseText(text)
    .toLocaleLowerCase('vi-VN')
    .replace(/[^\p{L}\p{N}\p{M}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectPhonologicalMinimalPairConfusion(
  spokenWord: string,
  cardWord: string,
): boolean {
  const spokenTokens = cleanSpeechToken(spokenWord).split(' ').filter(Boolean);
  const cardTokens = cleanSpeechToken(cardWord).split(' ').filter(Boolean);
  if (spokenTokens.length === 0 || cardTokens.length === 0) return false;

  for (const sTok of spokenTokens) {
    const sSyl = analyzeVietnameseSyllable(sTok);
    if (!sSyl.valid) continue;
    for (const cTok of cardTokens) {
      if (sTok === cTok) continue;
      const cSyl = analyzeVietnameseSyllable(cTok);
      if (!cSyl.valid) continue;

      const sAscii = stripVietnameseDiacritics(sTok);
      const cAscii = stripVietnameseDiacritics(cTok);
      const sTail = sTok.slice(sSyl.initial.length);
      const cTail = cTok.slice(cSyl.initial.length);

      // Initial pair swap (l/n, s/x, tr/ch) with same rhyme & tone
      const isInitialPair =
        (['l', 'n'].includes(sSyl.initial) && ['l', 'n'].includes(cSyl.initial)) ||
        (['s', 'x'].includes(sSyl.initial) && ['s', 'x'].includes(cSyl.initial)) ||
        (['tr', 'ch'].includes(sSyl.initial) && ['tr', 'ch'].includes(cSyl.initial));
      if (isInitialPair && sSyl.initial !== cSyl.initial && sTail === cTail) {
        return true;
      }

      // Tone swap (e.g. hỏi / ngã) on identical toneless letters
      if (sAscii === cAscii && sSyl.tone !== cSyl.tone) {
        return true;
      }

      // Coda contrast (e.g. cá vs cát, bàn vs bàng, cơm vs cơn)
      if (
        sSyl.initial === cSyl.initial &&
        sSyl.tone === cSyl.tone &&
        sAscii.slice(0, 2) === cAscii.slice(0, 2) &&
        Math.abs(sAscii.length - cAscii.length) <= 2
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Pure deterministic evaluator matching a spoken Vietnamese transcript against currently falling cards.
 * Prioritizes cards closest to the woven basket (`highest y`) when multiple cards could match.
 */
export function evaluateSpokenTranscriptAgainstCards(
  rawTranscript: string,
  activeCards: readonly WordRainFallingCard[],
): WordRainPronunciationInput {
  const cleanHeard = cleanSpeechToken(rawTranscript);
  if (!cleanHeard || activeCards.length === 0) {
    return { verdict: 'NO_MATCH', transcript: cleanHeard };
  }

  const heardWords = cleanHeard.split(' ').filter(Boolean);
  const sortedByUrgency = [...activeCards].sort((a, b) => b.y - a.y);

  // 1. Check exact card word or phrase match first
  for (const card of sortedByUrgency) {
    const target = cleanSpeechToken(card.word);
    const baseEntry = WORD_RAIN_LEXICON.find(e => e.id === card.entryId);
    const baseSingleWord = baseEntry ? cleanSpeechToken(baseEntry.word) : target;

    const exactPhraseHit =
      cleanHeard === target ||
      cleanHeard.includes(target) ||
      (target.split(' ').length === 1 && heardWords.includes(target));

    const singleWordHitOnSingle =
      !card.isMinimalPairWave &&
      baseSingleWord.length > 0 &&
      heardWords.includes(baseSingleWord) &&
      !sortedByUrgency.some(
        other => other.instanceId !== card.instanceId && cleanSpeechToken(other.word) === cleanHeard,
      );

    if (exactPhraseHit || singleWordHitOnSingle) {
      return {
        verdict: 'CORRECT',
        matchedWord: card.word,
        targetCardInstanceId: card.instanceId,
        transcript: cleanHeard,
      };
    }
  }

  // 2. Check minimal-pair confusion against active cards
  for (const card of sortedByUrgency) {
    const explicitFoilHit = card.minimalPairFoils.some(foil => {
      const cleanFoil = cleanSpeechToken(foil);
      return cleanFoil.length > 0 && (cleanHeard === cleanFoil || heardWords.includes(cleanFoil));
    });
    if (explicitFoilHit || detectPhonologicalMinimalPairConfusion(cleanHeard, card.word)) {
      return {
        verdict: 'CONFUSED',
        matchedWord: card.word,
        targetCardInstanceId: card.instanceId,
        transcript: cleanHeard,
        articulatoryHint: card.articulatoryHint,
      };
    }
  }

  return {
    verdict: 'NO_MATCH',
    transcript: cleanHeard,
  };
}

function selectTargetCardForResult(
  activeCards: readonly WordRainFallingCard[],
  result: WordRainPronunciationInput,
): WordRainFallingCard | null {
  if (activeCards.length === 0) return null;
  if (result.targetCardInstanceId) {
    const byId = activeCards.find(c => c.instanceId === result.targetCardInstanceId);
    if (byId) return byId;
  }
  const cleanMatched = cleanSpeechToken(result.matchedWord ?? '');
  const sortedByUrgency = [...activeCards].sort((a, b) => b.y - a.y);

  if (cleanMatched) {
    const direct = sortedByUrgency.find(c => cleanSpeechToken(c.word) === cleanMatched);
    if (direct) return direct;
    const baseMatch = sortedByUrgency.find(c => {
      const entry = WORD_RAIN_LEXICON.find(e => e.id === c.entryId);
      return entry ? cleanSpeechToken(entry.word) === cleanMatched : false;
    });
    if (baseMatch) return baseMatch;
  }

  if (result.transcript) {
    const evaluated = evaluateSpokenTranscriptAgainstCards(result.transcript, activeCards);
    if (evaluated.targetCardInstanceId) {
      return activeCards.find(c => c.instanceId === evaluated.targetCardInstanceId) ?? null;
    }
  }

  return result.verdict === 'CONFUSED' ? sortedByUrgency[0] ?? null : null;
}

/**
 * Applies a pronunciation verdict (`CORRECT`, `CONFUSED`, or `NO_MATCH`),
 * transitioning `Scoring -> Falling` (or `Summary` if timer expired).
 * Guarantees:
 * - `CORRECT`: bursts matched card into golden star particles, awards +10 / +15 XP, queues DAILY_TURN CORRECT.
 * - `CONFUSED`: 0 XP penalty, slows card with warm amber glow, shows gentle articulatory hint, replays Northern model audio.
 */
export function applyWordRainPronunciationResult(
  state: WordRainEngineState,
  rawInput: WordRainPronunciationInput,
): WordRainEngineState {
  if (state.phase === 'Ready' || state.phase === 'Summary' || state.phase === 'Paused') {
    return state;
  }

  const resolvedInput =
    rawInput.verdict === 'NO_MATCH' && rawInput.transcript
      ? evaluateSpokenTranscriptAgainstCards(rawInput.transcript, state.activeCards)
      : rawInput;

  const nextPhase: WordRainPhase = state.remainingMs <= 0 ? 'Summary' : 'Falling';

  if (resolvedInput.verdict === 'CORRECT') {
    const targetCard = selectTargetCardForResult(state.activeCards, resolvedInput);
    if (!targetCard) {
      return {
        ...state,
        phase: nextPhase,
        recentEvents: [],
      };
    }

    const spec = WORD_RAIN_DIFFICULTY_SPECS[state.level];
    const xpAwarded =
      state.level === 3 || targetCard.isMinimalPairWave ? 15 : spec.correctXpReward;
    const burstParticles = createBurstParticlesForCard(targetCard, state.nextInstanceSeq);
    const remainingCards = state.activeCards.filter(
      c => c.instanceId !== targetCard.instanceId,
    );
    const nextStreak = state.streak + 1;
    const nextMastered = state.masteredWords.includes(targetCard.word)
      ? state.masteredWords
      : [...state.masteredWords, targetCard.word];

    const turnPayload: WordRainDailyTurnPayload = {
      idempotencyKey: `wr-correct-${targetCard.instanceId}-${state.elapsedMs}`,
      entryId: targetCard.entryId,
      word: targetCard.word,
      phonemeGroup: targetCard.phonemeGroup,
      verdict: 'CORRECT',
      xpEarned: xpAwarded,
      source: 'WORD_RAIN',
      reason: 'SPOKEN_MATCH',
    };

    let updatedState: WordRainEngineState = {
      ...state,
      phase: nextPhase,
      activeCards: remainingCards,
      starParticles: [...state.starParticles, ...burstParticles],
      xp: state.xp + xpAwarded,
      correctCount: state.correctCount + 1,
      streak: nextStreak,
      bestStreak: Math.max(state.bestStreak, nextStreak),
      masteredWords: nextMastered,
      pendingDailyTurns: [...state.pendingDailyTurns, turnPayload],
      nextInstanceSeq: state.nextInstanceSeq + 1,
      recentEvents: [
        {
          type: 'PLAY_CHIME',
          word: targetCard.word,
          xpAwarded,
        },
      ],
    };

    if (nextPhase === 'Falling' && updatedState.activeCards.length === 0) {
      updatedState = spawnNextWaveIfEligible(updatedState);
    }
    return updatedState;
  }

  if (resolvedInput.verdict === 'CONFUSED') {
    const confusedCard = selectTargetCardForResult(state.activeCards, resolvedInput);
    if (!confusedCard) {
      return {
        ...state,
        phase: nextPhase,
        recentEvents: [],
      };
    }

    const hintText =
      resolvedInput.articulatoryHint && resolvedInput.articulatoryHint.trim().length > 0
        ? resolvedInput.articulatoryHint.trim()
        : confusedCard.articulatoryHint;
    const playbackRate = getEffectiveModelPlaybackRate(state.slowMode);

    const updatedCards = state.activeCards.map(c =>
      c.instanceId === confusedCard.instanceId
        ? {
            ...c,
            confusedGlowRemainingMs: 2600,
          }
        : c,
    );

    return {
      ...state,
      phase: nextPhase,
      // 0 penalty: XP never decreases on CONFUSED!
      xp: state.xp,
      confusedCount: state.confusedCount + 1,
      streak: 0,
      activeCards: updatedCards,
      activeHintBanner: {
        cardInstanceId: confusedCard.instanceId,
        word: confusedCard.word,
        hint: hintText,
        remainingMs: 3400,
      },
      recentEvents: [
        {
          type: 'REPLAY_MODEL_AUDIO',
          word: confusedCard.word,
          modelAudioUrl: confusedCard.modelAudioUrl,
          playbackRate,
          hint: hintText,
        },
      ],
    };
  }

  return {
    ...state,
    phase: nextPhase,
    recentEvents: [],
  };
}

export function drainPendingWordRainDailyTurns(state: WordRainEngineState): {
  readonly nextState: WordRainEngineState;
  readonly turns: readonly WordRainDailyTurnPayload[];
} {
  if (state.pendingDailyTurns.length === 0) {
    return { nextState: state, turns: [] };
  }
  return {
    nextState: {
      ...state,
      pendingDailyTurns: [],
    },
    turns: state.pendingDailyTurns,
  };
}
