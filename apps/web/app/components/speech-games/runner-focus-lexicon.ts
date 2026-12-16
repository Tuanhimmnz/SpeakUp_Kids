import {
  analyzeVietnameseSyllable,
  analyzeVietnameseText,
  deriveCodaMinimalFoil,
  deriveLnMinimalFoil,
  type LearnerProfileType,
} from '@speakup/contracts';
import { hasStandaloneLnInitial, normalizeViSpeech } from './live-speech-matcher';

export type RunnerDifficultyWave = 'easy' | 'medium' | 'hard';
export type RunnerFocusGroup = 'L_N' | 'S_X' | 'TR_CH' | 'FINAL_CODA' | 'TONE';

export interface LnRunnerPhraseEntry {
  readonly id: string;
  readonly level: RunnerDifficultyWave;
  readonly text: string;
  readonly contrastPhrase?: string | null;
  readonly modelAudio?: string | null;
  readonly promptImage?: string | null;
  readonly focusGroup?: RunnerFocusGroup;
  readonly exerciseId?: string;
}

export const RUNNER_FOCUS_GROUP_OPTIONS: ReadonlyArray<{
  readonly id: RunnerFocusGroup;
  readonly label: string;
  readonly pairLabelVi: string;
  readonly mouthTipVi: string;
}> = [
  {
    id: 'L_N',
    label: 'Cặp L / N',
    pairLabelVi: 'Nhịp làng L / N',
    mouthTipVi: 'Chữ L bật nhẹ đầu lưỡi cho hơi qua hai bên lưỡi, chữ N chạm lợi rung êm cánh mũi.',
  },
  {
    id: 'S_X',
    label: 'Cặp S / X',
    pairLabelVi: 'Gió nhẹ S / X',
    mouthTipVi: 'Chữ S cong nhẹ đầu lưỡi hướng vòm trên, chữ X mỉm nhẹ khóe môi.',
  },
  {
    id: 'TR_CH',
    label: 'Cặp TR / CH',
    pairLabelVi: 'Rặng tre TR / CH',
    mouthTipVi: 'Chữ TR uốn nhẹ đầu lưỡi lên vòm miệng trên, chữ CH nâng mặt lưỡi chạm êm vòm miệng trên.',
  },
  {
    id: 'FINAL_CODA',
    label: 'Âm cuối khép gọn',
    pairLabelVi: 'Âm cuối -m/-p · -n/-t · -ng/-c',
    mouthTipVi: 'Giữ nhịp khép môi (-m/-p), đầu lưỡi (-n/-t) hoặc gốc lưỡi (-ng/-c) cuối từ.',
  },
  {
    id: 'TONE',
    label: 'Thanh Hỏi / Ngã',
    pairLabelVi: 'Đường thanh Hỏi / Ngã',
    mouthTipVi: 'Thanh hỏi hạ giọng trầm xuống rồi vuốt nhẹ lên, thanh ngã nghỉ nhẹ ở giữa rồi vút cao.',
  },
];

export const LN_RUNNER_CURATED_PHRASES: readonly LnRunnerPhraseEntry[] = [
  {
    id: 'ln-e01',
    level: 'easy',
    text: 'Nón lá',
    contrastPhrase: 'Lón lá',
    modelAudio: '/audio/curriculum-v30/v30-s2-l-n-non-la.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e02',
    level: 'easy',
    text: 'Ngọn lửa',
    contrastPhrase: 'Ngọn nửa',
    promptImage: '/illustrations/ln-v1/ln-ngon-lua.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e03',
    level: 'easy',
    text: 'Bụng no',
    contrastPhrase: 'Bụng lo',
    promptImage: '/illustrations/ln-v1/ln-bung-no.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e04',
    level: 'easy',
    text: 'Làng quê',
    contrastPhrase: 'Nàng quê',
    modelAudio: '/audio/curriculum-v30/v30-s2-l-n-lang-xom.wav',
    promptImage: '/illustrations/ln-v1/ln-lang-que.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e05',
    level: 'easy',
    text: 'Lá cây',
    contrastPhrase: 'Ná cây',
    promptImage: '/illustrations/items/la-cay.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e06',
    level: 'easy',
    text: 'Lông vũ',
    contrastPhrase: 'Nông vũ',
    promptImage: null,
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e07',
    level: 'easy',
    text: 'Lá non',
    contrastPhrase: 'Ná non',
    modelAudio: '/audio/curriculum-v30/v30-s1-l-n-la-non.wav',
    promptImage: '/illustrations/ln-v1/ln-not-la.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e08',
    level: 'easy',
    text: 'Lúa nếp',
    contrastPhrase: 'Núa nếp',
    modelAudio: '/audio/curriculum-v30/v30-s1-l-n-lua-moi.wav',
    promptImage: '/illustrations/v37-diverse/v37-ln-rice-harvest.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e09',
    level: 'easy',
    text: 'Nắng ấm',
    contrastPhrase: 'Lắng ấm',
    modelAudio: '/audio/curriculum-v30/v30-s2-l-n-nang-am.wav',
    promptImage: '/illustrations/ln-v1/ln-gio-nang.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e10',
    level: 'easy',
    text: 'Nồi đất',
    contrastPhrase: 'Lồi đất',
    modelAudio: '/audio/curriculum-v30/v30-s2-l-n-noi-dat.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-noi.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e11',
    level: 'easy',
    text: 'Lối nhỏ',
    contrastPhrase: 'Nối nhỏ',
    modelAudio: '/audio/v37-diverse/v37-ln-loi-nho.wav',
    promptImage: '/illustrations/ln-v1/ln-loi-mon.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e12',
    level: 'easy',
    text: 'Nước lọc',
    contrastPhrase: 'Nước nọc',
    modelAudio: '/audio/curriculum-v30/v30-s2-l-n-nuoc-loc.wav',
    promptImage: '/illustrations/items/nuoc-loc.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e13',
    level: 'easy',
    text: 'Hồ lặng',
    contrastPhrase: 'Hồ nặng',
    promptImage: '/illustrations/ln-v1/ln-ho-lang.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e14',
    level: 'easy',
    text: 'Bay lên',
    contrastPhrase: 'Bay nên',
    promptImage: '/illustrations/ln-v1/ln-bay-len.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e15',
    level: 'easy',
    text: 'Lung linh',
    contrastPhrase: 'Nung linh',
    modelAudio: '/audio/curriculum-v30/v30-s3-l-n-lung-linh.wav',
    promptImage: '/illustrations/items/ngoi-sao.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e16',
    level: 'easy',
    text: 'Làn gió',
    contrastPhrase: 'Nàn gió',
    promptImage: '/illustrations/items/lan-gio.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e17',
    level: 'easy',
    text: 'Lúa mới',
    contrastPhrase: 'Núa mới',
    modelAudio: '/audio/curriculum-v30/v30-s1-l-n-lua-moi.wav',
    promptImage: '/illustrations/v37-diverse/v37-ln-rice-harvest.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-e18',
    level: 'easy',
    text: 'Quả na',
    contrastPhrase: 'Quả la',
    promptImage: null,
    focusGroup: 'L_N',
  },
  {
    id: 'ln-m01',
    level: 'medium',
    text: 'Lúa nếp nương',
    contrastPhrase: 'Núa nếp nương',
    modelAudio: '/audio/v37-diverse/v37-ln-lua-nep-nuong.wav',
    promptImage: '/illustrations/v37-diverse/v37-ln-rice-harvest.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-m02',
    level: 'medium',
    text: 'Nồi canh nóng',
    contrastPhrase: 'Lồi canh nóng',
    modelAudio: '/audio/curriculum-v30/v30-s4-l-n-noi-canh-nong.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-noi.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-m03',
    level: 'medium',
    text: 'Nón lá mới',
    contrastPhrase: 'Lón lá mới',
    promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-m04',
    level: 'medium',
    text: 'Lá non xanh',
    contrastPhrase: 'Ná non xanh',
    promptImage: '/illustrations/ln-v1/ln-not-la.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-m05',
    level: 'medium',
    text: 'Nước mát lành',
    contrastPhrase: 'Nước mát nành',
    promptImage: '/illustrations/items/coc-nuoc.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-m06',
    level: 'medium',
    text: 'Nắng ấm lên',
    contrastPhrase: 'Lắng ấm lên',
    promptImage: '/illustrations/ln-v1/ln-gio-nang.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-m07',
    level: 'medium',
    text: 'Làng quê yên',
    contrastPhrase: 'Nàng quê yên',
    promptImage: '/illustrations/ln-v1/ln-lang-que.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-m08',
    level: 'medium',
    text: 'Ngọn lửa ấm',
    contrastPhrase: 'Ngọn nửa ấm',
    promptImage: '/illustrations/ln-v1/ln-ngon-lua.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-m09',
    level: 'medium',
    text: 'Làn gió mát',
    contrastPhrase: 'Nàn gió mát',
    promptImage: '/illustrations/items/lan-gio.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-m10',
    level: 'medium',
    text: 'Nước lạnh lắm',
    contrastPhrase: 'Nước nạnh lắm',
    promptImage: '/illustrations/items/nuoc-da.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-m11',
    level: 'medium',
    text: 'Chim bay lên',
    contrastPhrase: 'Chim bay nên',
    promptImage: '/illustrations/ln-v1/ln-bay-len.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-m12',
    level: 'medium',
    text: 'Nụ hoa nở',
    contrastPhrase: 'Lụ hoa nở',
    promptImage: '/illustrations/items/bong-hoa.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-h01',
    level: 'hard',
    text: 'Bé đội nón lá',
    contrastPhrase: 'Bé đội lón lá',
    modelAudio: '/audio/curriculum-v30/v30-s4-l-n-be-doi-non-la.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-h02',
    level: 'hard',
    text: 'Nắng lên lấp lánh',
    contrastPhrase: 'Lắng lên lấp lánh',
    modelAudio: '/audio/curriculum-v30/v30-s4-l-n-nang-len-lap-lanh.wav',
    promptImage: '/illustrations/items/mat-troi.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-h03',
    level: 'hard',
    text: 'Lúa nếp làng mình',
    contrastPhrase: 'Núa nếp làng mình',
    promptImage: '/illustrations/v37-diverse/v37-ln-rice-harvest.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-h04',
    level: 'hard',
    text: 'Nón lá lung linh',
    contrastPhrase: 'Lón lá lung linh',
    promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-h05',
    level: 'hard',
    text: 'Lối nhỏ quanh làng',
    contrastPhrase: 'Nối nhỏ quanh làng',
    promptImage: '/illustrations/ln-v1/ln-loi-mon.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-h06',
    level: 'hard',
    text: 'Hồ nước lặng yên',
    contrastPhrase: 'Hồ nước nặng yên',
    promptImage: '/illustrations/items/ho-nuoc.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-h07',
    level: 'hard',
    text: 'Làn gió mát lành',
    contrastPhrase: 'Nàn gió mát lành',
    promptImage: '/illustrations/items/lan-gio.svg',
    focusGroup: 'L_N',
  },
  {
    id: 'ln-h08',
    level: 'hard',
    text: 'Nồi niêu sáng bóng',
    contrastPhrase: 'Lồi niêu sáng bóng',
    promptImage: '/illustrations/ln-v1/ln-cai-noi.svg',
    focusGroup: 'L_N',
  },
];

const SX_RUNNER_PHRASES: readonly LnRunnerPhraseEntry[] = [
  {
    id: 'sx-e01',
    level: 'easy',
    text: 'Ngôi sao',
    contrastPhrase: 'Ngôi xao',
    modelAudio: '/audio/curated-vi/ngoi-sao.wav',
    promptImage: '/illustrations/items/ngoi-sao.svg',
    focusGroup: 'S_X',
  },
  {
    id: 'sx-e02',
    level: 'easy',
    text: 'Xôi gấc',
    contrastPhrase: 'Sôi gấc',
    modelAudio: '/audio/curriculum-v30/v30-s1-s-x-xoi-gac.wav',
    promptImage: '/illustrations/items/xoi-gac.svg',
    focusGroup: 'S_X',
  },
  {
    id: 'sx-e03',
    level: 'easy',
    text: 'Sen hồng',
    contrastPhrase: 'Xen hồng',
    modelAudio: '/audio/curriculum-v30/v30-s1-s-x-sen-hong.wav',
    promptImage: '/illustrations/items/bong-hoa.svg',
    focusGroup: 'S_X',
  },
  {
    id: 'sx-e04',
    level: 'easy',
    text: 'Xích đu',
    contrastPhrase: 'Sích đu',
    modelAudio: '/audio/curriculum-v30/v30-s1-s-x-xich-du.wav',
    promptImage: '/illustrations/items/xich-du.svg',
    focusGroup: 'S_X',
  },
  {
    id: 'sx-m01',
    level: 'medium',
    text: 'Ngôi sao sáng',
    contrastPhrase: 'Ngôi xao sáng',
    modelAudio: '/audio/curated-vi/ngoi-sao.wav',
    promptImage: '/illustrations/items/ngoi-sao.svg',
    focusGroup: 'S_X',
  },
  {
    id: 'sx-m02',
    level: 'medium',
    text: 'Hoa sen hồng',
    contrastPhrase: 'Hoa xen hồng',
    modelAudio: '/audio/curriculum-v30/v30-s1-s-x-sen-hong.wav',
    promptImage: '/illustrations/items/bong-hoa.svg',
    focusGroup: 'S_X',
  },
  {
    id: 'sx-h01',
    level: 'hard',
    text: 'Sen hồng soi bóng',
    contrastPhrase: 'Xen hồng soi bóng',
    modelAudio: '/audio/curriculum-v30/v30-s1-s-x-sen-hong.wav',
    promptImage: '/illustrations/items/bong-hoa.svg',
    focusGroup: 'S_X',
  },
];

const TRCH_RUNNER_PHRASES: readonly LnRunnerPhraseEntry[] = [
  {
    id: 'trch-e01',
    level: 'easy',
    text: 'Tre xanh',
    contrastPhrase: 'Che xanh',
    modelAudio: '/audio/curriculum-v30/v30-s1-tr-ch-tre-xanh.wav',
    promptImage: '/illustrations/v37-diverse/v37-trch-bamboo-bird.svg',
    focusGroup: 'TR_CH',
  },
  {
    id: 'trch-e02',
    level: 'easy',
    text: 'Che nắng',
    contrastPhrase: 'Tre nắng',
    modelAudio: '/audio/curriculum-v30/v30-s1-tr-ch-che-nang.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
    focusGroup: 'TR_CH',
  },
  {
    id: 'trch-e03',
    level: 'easy',
    text: 'Chim non',
    contrastPhrase: 'Trim non',
    modelAudio: '/audio/curated-vi/chim.wav',
    promptImage: '/illustrations/items/chim-non.svg',
    focusGroup: 'TR_CH',
  },
  {
    id: 'trch-e04',
    level: 'easy',
    text: 'Trâu đồng',
    contrastPhrase: 'Châu đồng',
    modelAudio: '/audio/curated-vi/trau.wav',
    promptImage: '/illustrations/v37-diverse/v37-trch-buffalo-field.svg',
    focusGroup: 'TR_CH',
  },
  {
    id: 'trch-m01',
    level: 'medium',
    text: 'Tre xanh mát',
    contrastPhrase: 'Che xanh mát',
    modelAudio: '/audio/curriculum-v30/v30-s1-tr-ch-tre-xanh.wav',
    promptImage: '/illustrations/v37-diverse/v37-trch-bamboo-bird.svg',
    focusGroup: 'TR_CH',
  },
  {
    id: 'trch-m02',
    level: 'medium',
    text: 'Nón che nắng',
    contrastPhrase: 'Nón tre nắng',
    modelAudio: '/audio/curriculum-v30/v30-s1-tr-ch-che-nang.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
    focusGroup: 'TR_CH',
  },
  {
    id: 'trch-h01',
    level: 'hard',
    text: 'Tre xanh bóng mát',
    contrastPhrase: 'Che xanh bóng mát',
    modelAudio: '/audio/curriculum-v30/v30-s1-tr-ch-tre-xanh.wav',
    promptImage: '/illustrations/v37-diverse/v37-trch-bamboo-bird.svg',
    focusGroup: 'TR_CH',
  },
];

const CODA_RUNNER_PHRASES: readonly LnRunnerPhraseEntry[] = [
  {
    id: 'coda-e01',
    level: 'easy',
    text: 'Bản làng',
    contrastPhrase: 'Bảng làng',
    modelAudio: '/audio/v40-mega/v40-mp-004-ban-lang.wav',
    promptImage: '/illustrations/ln-v1/ln-lang-que.svg',
    focusGroup: 'FINAL_CODA',
  },
  {
    id: 'coda-e02',
    level: 'easy',
    text: 'Cái bàn',
    contrastPhrase: 'Cái bàng',
    modelAudio: '/audio/curated-vi/ban.wav',
    promptImage: '/illustrations/items/cai-ban.svg',
    focusGroup: 'FINAL_CODA',
  },
  {
    id: 'coda-e03',
    level: 'easy',
    text: 'Bát cơm',
    contrastPhrase: 'Bác cơm',
    modelAudio: '/audio/curated-vi/com.wav',
    promptImage: '/illustrations/items/bat-com.svg',
    focusGroup: 'FINAL_CODA',
  },
  {
    id: 'coda-e04',
    level: 'easy',
    text: 'Bãi cát',
    contrastPhrase: 'Bãi các',
    modelAudio: '/audio/curated-vi/bat.wav',
    promptImage: '/illustrations/v39-expanded/v39-seashell-beach.svg',
    focusGroup: 'FINAL_CODA',
  },
  {
    id: 'coda-m01',
    level: 'medium',
    text: 'Bản làng xanh',
    contrastPhrase: 'Bảng làng xanh',
    modelAudio: '/audio/v40-mega/v40-mp-004-ban-lang.wav',
    promptImage: '/illustrations/ln-v1/ln-lang-que.svg',
    focusGroup: 'FINAL_CODA',
  },
  {
    id: 'coda-m02',
    level: 'medium',
    text: 'Bát cơm thơm',
    contrastPhrase: 'Bác cơm thơm',
    modelAudio: '/audio/curated-vi/com.wav',
    promptImage: '/illustrations/items/bat-com.svg',
    focusGroup: 'FINAL_CODA',
  },
  {
    id: 'coda-h01',
    level: 'hard',
    text: 'Bản làng yên ấm',
    contrastPhrase: 'Bảng làng yên ấm',
    modelAudio: '/audio/v40-mega/v40-mp-004-ban-lang.wav',
    promptImage: '/illustrations/ln-v1/ln-lang-que.svg',
    focusGroup: 'FINAL_CODA',
  },
];

const TONE_RUNNER_PHRASES: readonly LnRunnerPhraseEntry[] = [
  {
    id: 'tone-e01',
    level: 'easy',
    text: 'Quyển vở',
    contrastPhrase: 'Quyển vỡ',
    modelAudio: '/audio/curated-vi/vo.wav',
    promptImage: '/illustrations/items/quyen-vo.svg',
    focusGroup: 'TONE',
  },
  {
    id: 'tone-e02',
    level: 'easy',
    text: 'Hộp sữa',
    contrastPhrase: 'Hộp sửa',
    modelAudio: '/audio/curated-vi/sua.wav',
    promptImage: '/illustrations/items/coc-sua.svg',
    focusGroup: 'TONE',
  },
  {
    id: 'tone-e03',
    level: 'easy',
    text: 'Mũ vải',
    contrastPhrase: 'Mủ vải',
    modelAudio: '/audio/curated-vi/mu.wav',
    promptImage: '/illustrations/items/chiec-mu.svg',
    focusGroup: 'TONE',
  },
  {
    id: 'tone-e04',
    level: 'easy',
    text: 'Vẻ đẹp',
    contrastPhrase: 'Vẽ đẹp',
    modelAudio: '/audio/v40-mega/v40-mp-164-ve-dep.wav',
    promptImage: '/illustrations/items/nu-cuoi.svg',
    focusGroup: 'TONE',
  },
  {
    id: 'tone-m01',
    level: 'medium',
    text: 'Quyển vở mới',
    contrastPhrase: 'Quyển vỡ mới',
    modelAudio: '/audio/curated-vi/vo.wav',
    promptImage: '/illustrations/items/quyen-vo.svg',
    focusGroup: 'TONE',
  },
  {
    id: 'tone-m02',
    level: 'medium',
    text: 'Hộp sữa ấm',
    contrastPhrase: 'Hộp sửa ấm',
    modelAudio: '/audio/curated-vi/sua.wav',
    promptImage: '/illustrations/items/sua-am.svg',
    focusGroup: 'TONE',
  },
  {
    id: 'tone-h01',
    level: 'hard',
    text: 'Mở quyển vở mới',
    contrastPhrase: 'Mỡ quyển vở mới',
    modelAudio: '/audio/curated-vi/vo.wav',
    promptImage: '/illustrations/items/quyen-vo.svg',
    focusGroup: 'TONE',
  },
];

export const RUNNER_CURATED_DECKS_BY_GROUP: Readonly<
  Record<RunnerFocusGroup, readonly LnRunnerPhraseEntry[]>
> = {
  L_N: LN_RUNNER_CURATED_PHRASES,
  S_X: SX_RUNNER_PHRASES,
  TR_CH: TRCH_RUNNER_PHRASES,
  FINAL_CODA: CODA_RUNNER_PHRASES,
  TONE: TONE_RUNNER_PHRASES,
};

export function getRunnerCuratedDeck(
  focusGroup: RunnerFocusGroup,
): readonly LnRunnerPhraseEntry[] {
  return RUNNER_CURATED_DECKS_BY_GROUP[focusGroup] ?? LN_RUNNER_CURATED_PHRASES;
}

export function mapPairToRunnerFocusGroup(rawPair?: string | null): RunnerFocusGroup | null {
  if (!rawPair) return null;
  const clean = rawPair.trim().toLocaleLowerCase('vi-VN');
  if (!clean || clean === 'all') return null;
  if (clean === 'l_n' || clean === 'ln' || clean.includes('l/n')) return 'L_N';
  if (clean === 's_x' || clean === 'sx' || clean.includes('s/x')) return 'S_X';
  if (clean === 'tr_ch' || clean === 'trch' || clean.includes('tr/ch')) return 'TR_CH';
  if (
    clean === 'final_coda' ||
    clean === 'final_consonant' ||
    clean.includes('coda') ||
    clean.includes('n/ng') ||
    clean.includes('t/c') ||
    clean.includes('m/p')
  ) {
    return 'FINAL_CODA';
  }
  if (
    clean === 'tone' ||
    clean.includes('tones') ||
    clean.includes('hỏi') ||
    clean.includes('ngã') ||
    clean.includes('thanh')
  ) {
    return 'TONE';
  }
  return null;
}

export function resolveRunnerFocusGroup(params: {
  readonly initialFocusGroup?: RunnerFocusGroup;
  readonly pairFocus?: string | null;
  readonly focusPhonemePairs?: readonly string[] | null;
  readonly learnerProfile?: LearnerProfileType | null;
}): RunnerFocusGroup {
  if (params.initialFocusGroup) return params.initialFocusGroup;
  const fromPair = mapPairToRunnerFocusGroup(params.pairFocus);
  if (fromPair) return fromPair;

  const mappedList = (params.focusPhonemePairs ?? [])
    .map(p => mapPairToRunnerFocusGroup(p))
    .filter((g): g is RunnerFocusGroup => g !== null);

  if (params.learnerProfile === 'ETHNIC_MINORITY') {
    const ethnicMatch = mappedList.find(g => g === 'TONE' || g === 'FINAL_CODA');
    return ethnicMatch ?? 'TONE';
  }
  if (mappedList.includes('L_N')) return 'L_N';
  return mappedList[0] ?? 'L_N';
}

function flipSingleInitialInPhrase(
  phrase: string,
  group: 'L_N' | 'S_X' | 'TR_CH',
): string {
  const tokens = phrase.trim().split(/\s+/).filter(Boolean);
  let flippedOnce = false;
  const transformed = tokens.map(tok => {
    if (flippedOnce) return tok;
    const isUpper = tok[0] === tok[0]?.toLocaleUpperCase('vi-VN');
    const low = tok.toLocaleLowerCase('vi-VN');
    const parsed = analyzeVietnameseSyllable(low);
    let next = low;
    if (group === 'L_N') {
      if (parsed.initial === 'l' && low.startsWith('l')) {
        next = `n${low.slice(1)}`;
        flippedOnce = true;
      } else if (parsed.initial === 'n' && low.startsWith('n')) {
        next = `l${low.slice(1)}`;
        flippedOnce = true;
      }
    } else if (group === 'S_X') {
      if (parsed.initial === 's' && low.startsWith('s')) {
        next = `x${low.slice(1)}`;
        flippedOnce = true;
      } else if (parsed.initial === 'x' && low.startsWith('x')) {
        next = `s${low.slice(1)}`;
        flippedOnce = true;
      }
    } else {
      if (parsed.initial === 'tr' && low.startsWith('tr')) {
        next = `ch${low.slice(2)}`;
        flippedOnce = true;
      } else if (parsed.initial === 'ch' && low.startsWith('ch')) {
        next = `tr${low.slice(2)}`;
        flippedOnce = true;
      }
    }
    return isUpper ? next.charAt(0).toLocaleUpperCase('vi-VN') + next.slice(1) : next;
  });
  return flippedOnce ? transformed.join(' ') : '';
}

const HOI_NGA_SWAP: Readonly<Record<string, string>> = {
  ả: 'ã', ã: 'ả', ẳ: 'ẵ', ẵ: 'ẳ', ẩ: 'ẫ', ẫ: 'ẩ',
  ẻ: 'ẽ', ẽ: 'ẻ', ể: 'ễ', ễ: 'ể', ỉ: 'ĩ', ĩ: 'ỉ',
  ỏ: 'õ', õ: 'ỏ', ổ: 'ỗ', ỗ: 'ổ', ở: 'ỡ', ỡ: 'ở',
  ủ: 'ũ', ũ: 'ủ', ử: 'ữ', ữ: 'ử', ỷ: 'ỹ', ỹ: 'ỷ',
};

function flipSingleHoiNgaSyllable(phrase: string): string {
  const tokens = phrase.trim().split(/\s+/).filter(Boolean);
  let flippedOnce = false;
  const out = tokens.map(tok => {
    if (flippedOnce) return tok;
    let tokChanged = false;
    const chars = [...tok].map(ch => {
      if (tokChanged) return ch;
      const low = ch.toLocaleLowerCase('vi-VN');
      const swapped = HOI_NGA_SWAP[low];
      if (!swapped) return ch;
      tokChanged = true;
      flippedOnce = true;
      return ch === low ? swapped : swapped.toLocaleUpperCase('vi-VN');
    });
    return chars.join('');
  });
  return flippedOnce ? out.join(' ') : '';
}

export function deriveRunnerMinimalFoil(
  phrase: string,
  focusGroup: RunnerFocusGroup,
  explicitContrast?: string | null,
): string {
  const cleanExplicit = (explicitContrast ?? '').trim();
  if (cleanExplicit && normalizeViSpeech(cleanExplicit) !== normalizeViSpeech(phrase)) {
    return cleanExplicit;
  }
  if (focusGroup === 'L_N') {
    const ln =
      deriveLnMinimalFoil(phrase)?.foilText || flipSingleInitialInPhrase(phrase, 'L_N');
    if (ln && normalizeViSpeech(ln) !== normalizeViSpeech(phrase)) return ln;
  } else if (focusGroup === 'S_X' || focusGroup === 'TR_CH') {
    const flipped = flipSingleInitialInPhrase(phrase, focusGroup);
    if (flipped && normalizeViSpeech(flipped) !== normalizeViSpeech(phrase)) return flipped;
  } else if (focusGroup === 'FINAL_CODA') {
    const coda = deriveCodaMinimalFoil(phrase)?.foilText;
    if (coda && normalizeViSpeech(coda) !== normalizeViSpeech(phrase)) return coda;
  } else if (focusGroup === 'TONE') {
    const toneFlipped = flipSingleHoiNgaSyllable(phrase);
    if (toneFlipped && normalizeViSpeech(toneFlipped) !== normalizeViSpeech(phrase)) {
      return toneFlipped;
    }
  }
  for (const altFn of [
    () => deriveLnMinimalFoil(phrase)?.foilText ?? '',
    () => flipSingleInitialInPhrase(phrase, 'S_X'),
    () => flipSingleInitialInPhrase(phrase, 'TR_CH'),
    () => deriveCodaMinimalFoil(phrase)?.foilText ?? '',
    () => flipSingleHoiNgaSyllable(phrase),
  ]) {
    const cand = altFn();
    if (cand && normalizeViSpeech(cand) !== normalizeViSpeech(phrase)) {
      return cand;
    }
  }
  const fallbackDeck = getRunnerCuratedDeck(focusGroup);
  const alt = fallbackDeck.find(e => normalizeViSpeech(e.text) !== normalizeViSpeech(phrase));
  return alt?.contrastPhrase ?? alt?.text ?? 'Ná non';
}

function toAsciiSlugTokens(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(tok => tok.length >= 2);
}

const GENERIC_ICON_GUARDS: Readonly<Record<string, readonly string[]>> = {
  'bong-hoa': ['hoa', 'sen', 'hong', 'cuc', 'dao', 'mai', 'lan', 'vuon'],
  'mat-troi': ['mat troi', 'nang', 'binh minh', 'lap lanh', 'sang'],
  'ngoi-sao': ['ngoi sao', 'sao', 'lung linh', 'lap lanh', 'dem'],
};

const SEMANTIC_SLUG_KEYWORDS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['rice-harvest', ['lua', 'nep', 'gat', 'dong']],
  ['seashell-beach', ['cat', 'bai', 'bien']],
  ['library-globe-books', ['vo', 'sach', 'thu vien']],
  ['buffalo-field', ['trau', 'dong']],
  ['bamboo-bird', ['tre', 'truc', 'chim']],
  ['gio-nang', ['gio', 'nang']],
  ['nu-cuoi', ['cuoi', 've dep', 'vui']],
];

function hasWholeAsciiPhrase(asciiPhrase: string, keyword: string): boolean {
  const padded = ` ${asciiPhrase} `;
  return padded.includes(` ${keyword} `);
}

function isCustomImageMatchingPhrase(phrase: string, customImg: string): boolean {
  const cleanPath = customImg.trim();
  if (!cleanPath) return false;
  const baseFile = (cleanPath.split('/').pop() ?? '').replace(/\.[a-z0-9]+$/i, '').toLowerCase();
  if (!baseFile) return false;

  const asciiPhrase = toAsciiSlugTokens(phrase).join(' ');
  const phraseTokens = new Set(toAsciiSlugTokens(phrase));

  const guarded = GENERIC_ICON_GUARDS[baseFile];
  if (guarded) {
    return guarded.some(kw => hasWholeAsciiPhrase(asciiPhrase, kw));
  }

  for (const [slugPart, kws] of SEMANTIC_SLUG_KEYWORDS) {
    if (baseFile.includes(slugPart)) {
      return kws.some(kw => hasWholeAsciiPhrase(asciiPhrase, kw));
    }
  }

  const slugTokens = baseFile
    .split(/[^a-z0-9]+/)
    .filter(t => t.length >= 2 && !/^(?:ln|v\d+|mp|\d+)$/.test(t));
  return slugTokens.some(tok => phraseTokens.has(tok));
}

export function resolveValidatedRunnerThumbnail(
  phrase: string,
  customImg?: string | null,
): string {
  if (customImg && isCustomImageMatchingPhrase(phrase, customImg)) {
    return customImg.trim();
  }
  const norm = normalizeViSpeech(phrase);
  const words = new Set(norm.split(/\s+/).filter(Boolean));
  if (words.has('sữa')) {
    return words.has('ấm')
      ? '/illustrations/items/sua-am.svg'
      : '/illustrations/items/coc-sua.svg';
  }
  if (words.has('vở')) return '/illustrations/items/quyen-vo.svg';
  if (words.has('mũ')) return '/illustrations/items/chiec-mu.svg';
  if (words.has('bàn')) return '/illustrations/items/cai-ban.svg';
  if (words.has('cơm') || words.has('bát')) return '/illustrations/items/bat-com.svg';
  if (words.has('cát') || words.has('biển')) {
    return '/illustrations/v39-expanded/v39-seashell-beach.svg';
  }
  if (words.has('chim')) {
    return words.has('non')
      ? '/illustrations/items/chim-non.svg'
      : '/illustrations/items/chim.svg';
  }
  if (words.has('trâu')) return '/illustrations/v37-diverse/v37-trch-buffalo-field.svg';
  if (words.has('tre')) return '/illustrations/v37-diverse/v37-trch-bamboo-bird.svg';
  if (norm.includes('xôi gấc')) return '/illustrations/items/xoi-gac.svg';
  if (norm.includes('xích đu')) return '/illustrations/items/xich-du.svg';
  if (words.has('hoa') || words.has('sen')) return '/illustrations/items/bong-hoa.svg';
  if (words.has('nón')) return '/illustrations/ln-v1/ln-cai-non.svg';
  if (words.has('lá')) return '/illustrations/items/la-cay.svg';
  if (words.has('lúa') || words.has('nếp')) {
    return '/illustrations/v37-diverse/v37-ln-rice-harvest.svg';
  }
  if (words.has('nước')) {
    if (words.has('lạnh') || words.has('đá')) return '/illustrations/items/nuoc-da.svg';
    if (words.has('lọc')) return '/illustrations/items/nuoc-loc.svg';
    if (words.has('hồ')) return '/illustrations/items/ho-nuoc.svg';
    return '/illustrations/items/coc-nuoc.svg';
  }
  if (words.has('nồi') || words.has('canh')) return '/illustrations/ln-v1/ln-cai-noi.svg';
  if (words.has('lửa')) return '/illustrations/ln-v1/ln-ngon-lua.svg';
  if (words.has('nắng')) return '/illustrations/items/mat-troi.svg';
  if (words.has('sao') || norm.includes('lung linh') || norm.includes('lấp lánh')) {
    return '/illustrations/items/ngoi-sao.svg';
  }
  if (words.has('làng')) return '/illustrations/ln-v1/ln-lang-que.svg';
  if (words.has('lối')) return '/illustrations/ln-v1/ln-loi-mon.svg';
  if (words.has('hồ')) return '/illustrations/ln-v1/ln-ho-lang.svg';
  if (words.has('gió')) return '/illustrations/items/lan-gio.svg';
  return '';
}

export function itemMatchesRunnerFocusGroup(
  targetText: string,
  phonologicalPair: string | undefined,
  focusGroup: RunnerFocusGroup,
): boolean {
  const mappedPair = mapPairToRunnerFocusGroup(phonologicalPair);
  if (mappedPair === focusGroup) return true;
  if (focusGroup === 'L_N') return hasStandaloneLnInitial(targetText);

  const parsed = analyzeVietnameseText(targetText);
  if (!parsed.valid) return false;
  if (focusGroup === 'S_X') {
    return parsed.syllables.some(s => s.initial === 's' || s.initial === 'x');
  }
  if (focusGroup === 'TR_CH') {
    return parsed.syllables.some(s => s.initial === 'tr' || s.initial === 'ch');
  }
  if (focusGroup === 'FINAL_CODA') {
    return parsed.syllables.some(s => /(?:ng|nh|ch|c|m|n|p|t)$/u.test(s.rhyme));
  }
  return parsed.syllables.some(s => s.tone === 'hỏi' || s.tone === 'ngã');
}
