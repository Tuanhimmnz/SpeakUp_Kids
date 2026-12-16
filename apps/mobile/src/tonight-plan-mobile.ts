import {
  CANONICAL_PHONEME_GROUPS_10,
  type LearnerProfileType,
  type PhonemeContrastGroup10Type,
} from '@speakup/contracts';

export type CanonicalTonightPhonemeGroupKey = PhonemeContrastGroup10Type;

export const CANONICAL_MOBILE_TONIGHT_GROUPS: readonly CanonicalTonightPhonemeGroupKey[] =
  CANONICAL_PHONEME_GROUPS_10;

export const MOBILE_TONIGHT_GROUP_CHIP_LABELS: Readonly<
  Record<CanonicalTonightPhonemeGroupKey, string>
> = {
  'l/n': 'L / N',
  'tr/ch': 'TR / CH',
  's/x': 'S / X',
  'r/d/gi': 'R / D / GI',
  'ng/ngh': 'NG / NGH',
  'c/k/q': 'C / K / Q',
  'hỏi/ngã': 'Hỏi / Ngã',
  'n/ng': '-N / -NG',
  't/c': '-T / -C',
  'm/p': '-M / -P',
};

export const MOBILE_TONIGHT_REFERENCE_PAIR_GAP_MS = 320;

export type MobileTonightPlaybackRate = 0.8 | 1.0;

export type MobileTonightDialectMode =
  | 'STANDARD_SCHOOL'
  | 'NORTH_HOME'
  | 'CENTRAL_HOME'
  | 'SOUTH_HOME';

export interface MobileTonightReferenceAudioClip {
  readonly focusSyllable: string;
  readonly spokenLabelVi: string;
  readonly audioPath: string;
}

export interface MobileTonightStep {
  readonly stepNumber: 1 | 2 | 3;
  readonly minutes: 1 | 2;
  readonly title: string;
  readonly instruction: string;
}

export interface MobileTonightPlan {
  readonly focusGroup: CanonicalTonightPhonemeGroupKey;
  readonly labelVi: string;
  readonly ageBand: '4-6' | '7-8';
  readonly ageBandLabelVi: string;
  readonly learnerProfile: LearnerProfileType;
  readonly profileBadgeVi: string;
  readonly sampleWords: readonly [string, string];
  readonly referenceAudioPair: readonly [
    MobileTonightReferenceAudioClip,
    MobileTonightReferenceAudioClip,
  ];
  readonly totalMinutes: 5;
  readonly steps: readonly [MobileTonightStep, MobileTonightStep, MobileTonightStep];
  readonly dialectNoteVi?: string;
}

export interface MobileTonightMasteryRowInput {
  readonly group: string;
  readonly masteryTier?: string | null;
  readonly masteryKey?: string | null;
}

interface MobileTonightGroupSpec {
  readonly labelVi: string;
  readonly sampleWords: readonly [string, string];
  readonly referenceAudioPair: readonly [
    MobileTonightReferenceAudioClip,
    MobileTonightReferenceAudioClip,
  ];
  readonly northCue: string;
  readonly ethnicCue: string;
  readonly objectPoint46: string;
  readonly detective78: string;
  readonly cozySentence: string;
}

function makeTonightClip(
  focusSyllable: string,
  spokenLabelVi: string,
  audioPath: string,
): MobileTonightReferenceAudioClip {
  return { focusSyllable, spokenLabelVi, audioPath };
}

export function resolveMobileTonightDefaultPlaybackRate(
  learnerProfile?: LearnerProfileType | string | null,
): MobileTonightPlaybackRate {
  return learnerProfile === 'ETHNIC_MINORITY' ? 0.8 : 1.0;
}

export function toggleMobileTonightPlaybackRate(
  current: MobileTonightPlaybackRate,
): MobileTonightPlaybackRate {
  return current === 0.8 ? 1.0 : 0.8;
}

export async function runMobileTonightPairSequence(params: {
  readonly pair: readonly [MobileTonightReferenceAudioClip, MobileTonightReferenceAudioClip];
  readonly gapMs?: number;
  readonly isCancelled?: () => boolean;
  readonly playClip: (
    clip: MobileTonightReferenceAudioClip,
    slotIndex: 0 | 1,
  ) => Promise<void>;
  readonly waitGap?: (ms: number) => Promise<void>;
}): Promise<boolean> {
  const gapMs =
    typeof params.gapMs === 'number' && Number.isFinite(params.gapMs) && params.gapMs >= 0
      ? Math.trunc(params.gapMs)
      : MOBILE_TONIGHT_REFERENCE_PAIR_GAP_MS;
  const cancelled = params.isCancelled ?? (() => false);
  const waitFn =
    params.waitGap ??
    ((ms: number) =>
      new Promise<void>(resolve => {
        setTimeout(resolve, ms);
      }));

  if (cancelled()) {
    return false;
  }
  await params.playClip(params.pair[0], 0);
  if (cancelled()) {
    return false;
  }
  await waitFn(gapMs);
  if (cancelled()) {
    return false;
  }
  await params.playClip(params.pair[1], 1);
  return !cancelled();
}

const MOBILE_TONIGHT_GROUP_SPECS: Readonly<
  Record<CanonicalTonightPhonemeGroupKey, MobileTonightGroupSpec>
> = {
  'l/n': {
    labelVi: 'Cặp âm đầu L / N',
    sampleWords: ['lửa', 'nửa'],
    referenceAudioPair: [
      makeTonightClip('lửa', 'lửa', '/audio/ln-v1/ln-mp-l-nua-lua.wav'),
      makeTonightClip('nửa', 'nửa', '/audio/ln-v1/ln-mp-n-nua-lua.wav'),
    ],
    northCue:
      'Âm L đặt đầu lưỡi chạm lợi trên để luồng hơi thoát qua hai bên lưỡi; âm N giữ lưỡi chặn lợi trên cho hơi ngân qua mũi.',
    ethnicCue:
      'Mở mẫu chậm 0,8× để nghe rõ luồng hơi qua hai bên lưỡi của âm L khác nhịp ngân mũi của âm N, đồng thời giữ tròn vần cuối.',
    objectPoint46:
      'Bố mẹ chỉ vào đồ vật quanh phòng như cái ly, cái nồi hoặc tranh ngọn lửa - một nửa quả cam để con chạm tay và gọi tên.',
    detective78:
      'Chơi Thám tử tai tinh đổi vai: bố mẹ đọc «lửa» hoặc «nửa», con lắng nghe phân biệt đúng âm đầu L hay N rồi đổi vai đố lại bố mẹ.',
    cozySentence: '«Bếp lửa ấm hồng bên nửa quả cam thơm.»',
  },
  'tr/ch': {
    labelVi: 'Cặp âm đầu TR / CH',
    sampleWords: ['tre', 'che'],
    referenceAudioPair: [
      makeTonightClip('tre', 'cây tre', '/audio/v37-diverse/v37-mp-trch-cay-tre.wav'),
      makeTonightClip('che', 'ô che', '/audio/v37-diverse/v37-mp-trch-cay-tre-foil.wav'),
    ],
    northCue:
      'Trong lời nói miền Bắc thường ngày, TR và CH phát âm gần nhau; bố mẹ trò chuyện giúp con phân biệt khi nghe và viết đúng chính tả qua nghĩa từ.',
    ethnicCue:
      'Nghe mẫu chậm 0,8× để con làm quen cách phân biệt khi nghe và viết đúng chính tả chữ TR / CH, đồng thời giữ tròn nguyên âm cuối tiếng.',
    objectPoint46:
      'Chỉ vào tranh cây tre, chiếc ô che nắng hoặc chậu cây quanh phòng để con chạm tay chỉ đồ vật và làm quen mặt chữ.',
    detective78:
      'Chơi Thám tử chính tả đổi vai: một người đọc «tre» hoặc «che» kèm gợi ý nghĩa (cây tre / che mưa), người kia đoán chữ TR hay CH để phân biệt khi nghe và viết đúng chính tả rồi đổi lượt.',
    cozySentence: '«Khóm tre xanh mát che nắng cho sân nhà.»',
  },
  's/x': {
    labelVi: 'Cặp âm đầu S / X',
    sampleWords: ['sao', 'xao'],
    referenceAudioPair: [
      makeTonightClip('sao', 'ngôi sao', '/audio/v37-diverse/v37-mp-sx-ngoi-sao.wav'),
      makeTonightClip('xao', 'xôn xao', '/audio/v37-diverse/v37-mp-sx-ngoi-sao-foil.wav'),
    ],
    northCue:
      'Trong giao tiếp miền Bắc hằng ngày, S và X thường đồng âm nhẹ nhàng; bố mẹ gợi nghĩa từ để con phân biệt khi nghe và viết đúng chính tả.',
    ethnicCue:
      'Bật tốc độ chậm 0,8× để con làm quen cách phân biệt khi nghe và viết đúng chính tả chữ S / X, đồng thời ngân rõ vần và thanh điệu.',
    objectPoint46:
      'Cùng con chỉ ra cửa sổ tìm ngôi sao, quyển sách hoặc chiếc xe đồ chơi trong nhà để nhận biết chữ cái đầu từ vui vẻ.',
    detective78:
      'Chơi Thám tử chính tả đổi vai: bố mẹ đọc «sao» hoặc «xao» kèm gợi ý (ngôi sao / xôn xao), con chọn chữ S hay X để phân biệt khi nghe và viết đúng chính tả rồi đổi vai.',
    cozySentence: '«Ngôi sao lấp lánh trên cành lá xôn xao.»',
  },
  'r/d/gi': {
    labelVi: 'Nhóm âm đầu R / D / GI',
    sampleWords: ['râu', 'dâu'],
    referenceAudioPair: [
      makeTonightClip('râu', 'râu ngô', '/audio/v40-mega/v40-mp-126-rau-ngo.wav'),
      makeTonightClip('dâu', 'quả dâu', '/audio/v40-mega/v40-mp-126-rau-ngo-foil.wav'),
    ],
    northCue:
      'Ở tiếng Việt miền Bắc thường ngày, R, D và GI hòa âm tự nhiên khi trò chuyện; bố mẹ cùng con gắn với nghĩa từ để phân biệt khi nghe và viết đúng chính tả.',
    ethnicCue:
      'Nghe mẫu chậm 0,8× để con nhận biết mặt chữ R / D / GI nhằm phân biệt khi nghe và viết đúng chính tả, đồng thời giữ đều đường nét thanh điệu.',
    objectPoint46:
      'Chỉ vào rổ đồ chơi, quả dâu hoặc tờ giấy vẽ quanh bàn để con chạm tay chỉ vật và nhớ mặt chữ đầu từ.',
    detective78:
      'Chơi Thám tử chính tả đổi vai: đố nhau qua cặp «râu» (bộ râu) - «dâu» (quả dâu), đoán đúng chữ R hay D để phân biệt khi nghe và viết đúng chính tả rồi đổi vai.',
    cozySentence: '«Ông vuốt chòm râu bạc bên đĩa dâu chín đỏ.»',
  },
  'ng/ngh': {
    labelVi: 'Nhóm âm gốc lưỡi NG / NGH',
    sampleWords: ['ngô', 'nghê'],
    referenceAudioPair: [
      makeTonightClip('ngô', 'bắp ngô', '/audio/v37-diverse/v37-mp-ng-bap-ngo.wav'),
      makeTonightClip('nghê', 'củ nghệ', '/audio/v37-diverse/v37-mp-ng-bap-ngo-foil.wav'),
    ],
    northCue:
      'Nâng nhẹ gốc lưỡi cho hơi ngân qua mũi và cùng con nhớ mẹo phân biệt khi nghe và viết đúng chính tả: NGH đứng trước e, ê, i còn NG đứng trước các nguyên âm khác.',
    ethnicCue:
      'Mở mẫu chậm 0,8× để con nghe rõ nhịp ngân mũi đầu từ và làm quen quy tắc phân biệt khi nghe và viết đúng chính tả NG / NGH.',
    objectPoint46:
      'Chỉ vào bắp ngô, củ nghệ trong bếp hoặc tượng chú nghê nhỏ để con chỉ tay nhận biết và đọc theo bố mẹ.',
    detective78:
      'Chơi Thám tử chính tả đổi vai: một người đọc «ngô» hoặc «nghê», người kia đoán viết NG hay NGH theo nguyên âm đi sau rồi đổi lượt.',
    cozySentence: '«Bắp ngô vàng ươm đặt cạnh chú nghê gốm nhỏ.»',
  },
  'c/k/q': {
    labelVi: 'Nhóm âm đầu C / K / Q',
    sampleWords: ['ca', 'qua'],
    referenceAudioPair: [
      makeTonightClip('ca', 'ca nô', '/audio/v39-expanded/v39-dual-018-ca-no.wav'),
      makeTonightClip('qua', 'hôm qua', '/audio/v40-mega/v40-mp-062-hop-qua-foil.wav'),
    ],
    northCue:
      'Bật gọn gốc lưỡi thẳng môi ở tiếng «ca», tròn môi rõ nét ở tổ hợp QU- trong tiếng «qua» và nhớ viết K khi đi trước e, ê, i.',
    ethnicCue:
      'Nghe mẫu chậm 0,8× để con quan sát miệng mở tự nhiên ở «ca» khác độ tròn môi ở «qua» và giữ đều thanh điệu.',
    objectPoint46:
      'Chỉ vào cái ca uống nước, chiếc kéo an toàn hoặc quả cam trên bàn để con chạm tay chỉ vật và gọi tên.',
    detective78:
      'Chơi Thám tử đối âm đổi vai: bố mẹ đọc «ca» hoặc «qua», con lắng nghe độ tròn môi để phân biệt âm đầu C hay QU rồi đổi vai đố lại.',
    cozySentence: '«Con cầm cái ca nhỏ đi qua bàn ăn.»',
  },
  'hỏi/ngã': {
    labelVi: 'Thanh điệu Hỏi / Ngã',
    sampleWords: ['cổ', 'cỗ'],
    referenceAudioPair: [
      makeTonightClip('cổ', 'cổ áo', '/audio/v40-mega/v40-mp-162-co-ao.wav'),
      makeTonightClip('cỗ', 'cỗ Tết', '/audio/v40-mega/v40-mp-162-co-ao-foil.wav'),
    ],
    northCue:
      'Thanh hỏi hạ trầm mềm rồi nâng nhẹ cuối âm; thanh ngã có nhịp ngắt nhẹ ở giữa rồi vút sáng lên cao.',
    ethnicCue:
      'Bật nghe chậm 0,8× và vẽ tay theo đường sóng thanh hỏi - thanh ngã để con bắt nhịp cao độ giọng Bắc thật êm.',
    objectPoint46:
      'Chỉ vào cổ áo, chiếc mũ hoặc hộp sữa quanh nhà, vừa chỉ đồ vật vừa vẽ đường sóng tay theo dấu thanh.',
    detective78:
      'Chơi Thám tử thanh điệu đổi vai: bố mẹ đọc «cổ» hoặc «cỗ», con lắng nghe đường cao độ để đoán dấu hỏi hay ngã rồi đổi vai thử tài bố mẹ.',
    cozySentence: '«Bé quàng khăn ấm cổ trước bữa cỗ sum vầy.»',
  },
  'n/ng': {
    labelVi: 'Âm cuối -N / -NG',
    sampleWords: ['bàn', 'bàng'],
    referenceAudioPair: [
      makeTonightClip('bàn', 'cái bàn', '/audio/v39-expanded/v39-mp-001-cai-ban.wav'),
      makeTonightClip('bàng', 'cây bàng', '/audio/v40-mega/v40-mp-021-den-ban-foil.wav'),
    ],
    northCue:
      'Âm cuối -N kết thúc bằng đầu lưỡi chạm lợi trên; âm cuối -NG mở nhẹ miệng để gốc lưỡi ngân vang.',
    ethnicCue:
      'Mở mẫu chậm 0,8× và giữ nhịp ngân cuối từ thêm nửa giây để con nghe rõ độ khép âm cuối -N khác độ mở vang của -NG.',
    objectPoint46:
      'Chỉ vào chiếc bàn học, cái chăn hoặc tranh cây bàng để con chạm tay vào đồ vật và ngân rõ âm cuối.',
    detective78:
      'Chơi Thám tử âm cuối đổi vai: một người đọc «bàn» hoặc «bàng», người kia đoán âm cuối đầu lưỡi (-N) hay gốc lưỡi (-NG) rồi đổi vai.',
    cozySentence: '«Chiếc bàn gỗ đặt cạnh khung cửa ngắm tán bàng xanh.»',
  },
  't/c': {
    labelVi: 'Âm cuối -T / -C',
    sampleWords: ['bát', 'bác'],
    referenceAudioPair: [
      makeTonightClip('bát', 'bát canh', '/audio/v40-mega/v40-mp-025-bat-canh.wav'),
      makeTonightClip('bác', 'bác sĩ', '/audio/v40-mega/v40-mp-025-bat-canh-foil.wav'),
    ],
    northCue:
      'Âm cuối -T khép gọn bằng đầu lưỡi chạm lợi trên; âm cuối -C khép dứt khoát ở gốc lưỡi.',
    ethnicCue:
      'Nghe mẫu chậm 0,8× để con bắt rõ nhịp khép gọn cuối vần -T / -C, giữ trọn phụ âm cuối của từng tiếng.',
    objectPoint46:
      'Chỉ vào cái bát ăn cơm, cây bút hoặc chiếc cốc trong nhà để con chỉ tay gọi tên và cảm nhận nhịp khép gọn cuối từ.',
    detective78:
      'Chơi Thám tử âm cuối đổi vai: bố mẹ đọc «bát» hoặc «bác», con lắng nghe âm khép cuối -T hay -C rồi đổi vai đố lại bố mẹ.',
    cozySentence: '«Bé bưng cái bát sạch mời bác dùng cơm.»',
  },
  'm/p': {
    labelVi: 'Âm cuối -M / -P',
    sampleWords: ['nấm', 'nấp'],
    referenceAudioPair: [
      makeTonightClip('nấm', 'cây nấm', '/audio/v40-mega/v40-mp-055-cay-nam.wav'),
      makeTonightClip('nấp', 'ẩn nấp', '/audio/v40-mega/v40-mp-055-cay-nam-foil.wav'),
    ],
    northCue:
      'Cả hai âm cuối đều khép hai môi: âm -M giữ hơi ngân êm qua mũi, còn âm -P khép môi gọn và dứt khoát.',
    ethnicCue:
      'Bật nghe chậm 0,8× và cùng con nhìn miệng khép hai môi cuối từ để giữ trọn phụ âm cuối -M và -P.',
    objectPoint46:
      'Chỉ vào tranh cây nấm, quả cam hoặc chiếc hộp đồ chơi quanh nhà để con chỉ đồ vật và khép hai môi rõ cuối từ.',
    detective78:
      'Chơi Thám tử khép môi đổi vai: một người đọc «nấm» hoặc «nấp», người kia phân biệt âm cuối ngân môi (-M) hay khép gọn (-P) rồi đổi vai.',
    cozySentence: '«Chú thỏ trốn nấp sau khóm nấm nhỏ bên vườn.»',
  },
};

function isCanonicalTonightGroup(
  raw: string | null | undefined,
): raw is CanonicalTonightPhonemeGroupKey {
  return Boolean(raw && (CANONICAL_MOBILE_TONIGHT_GROUPS as readonly string[]).includes(raw));
}

function normalizeCandidateGroup(
  raw: string | null | undefined,
): CanonicalTonightPhonemeGroupKey | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  return isCanonicalTonightGroup(cleaned) ? cleaned : null;
}

function isNeedsPracticeOrReviewRow(row: MobileTonightMasteryRowInput | undefined): boolean {
  const tier = row?.masteryTier ?? row?.masteryKey;
  return tier === 'NEEDS_PRACTICE' || tier === 'NEEDS_REVIEW';
}

function isGrowingRow(row: MobileTonightMasteryRowInput | undefined): boolean {
  const tier = row?.masteryTier ?? row?.masteryKey;
  return tier === 'GROWING';
}

export function selectMobileTonightFocusGroup(params: {
  readonly focusGroupOverride?: string | null;
  readonly pinnedPairs?: readonly string[] | null;
  readonly phonemeGroupMastery?: readonly MobileTonightMasteryRowInput[] | null;
  readonly phonemeRows?: readonly MobileTonightMasteryRowInput[] | null;
  readonly learnerProfile: LearnerProfileType;
}): CanonicalTonightPhonemeGroupKey {
  const explicitOverride = normalizeCandidateGroup(params.focusGroupOverride);
  if (explicitOverride) {
    return explicitOverride;
  }

  const cleanPinned: CanonicalTonightPhonemeGroupKey[] = [];
  for (const raw of params.pinnedPairs ?? []) {
    const grp = normalizeCandidateGroup(raw);
    if (grp && !cleanPinned.includes(grp)) {
      cleanPinned.push(grp);
    }
  }

  const rawRows = params.phonemeGroupMastery ?? params.phonemeRows ?? [];
  const rowMap = new Map<CanonicalTonightPhonemeGroupKey, MobileTonightMasteryRowInput>();
  for (const row of rawRows) {
    const grp = normalizeCandidateGroup(row.group);
    if (grp && !rowMap.has(grp)) {
      rowMap.set(grp, row);
    }
  }

  const pinnedNeedsPractice = cleanPinned.find(grp => isNeedsPracticeOrReviewRow(rowMap.get(grp)));
  if (pinnedNeedsPractice) {
    return pinnedNeedsPractice;
  }
  if (cleanPinned.length > 0) {
    return cleanPinned[0]!;
  }

  for (const row of rawRows) {
    const grp = normalizeCandidateGroup(row.group);
    if (grp && isNeedsPracticeOrReviewRow(row)) {
      return grp;
    }
  }

  for (const row of rawRows) {
    const grp = normalizeCandidateGroup(row.group);
    if (grp && isGrowingRow(row)) {
      return grp;
    }
  }

  return params.learnerProfile === 'ETHNIC_MINORITY' ? 'hỏi/ngã' : 'l/n';
}

export interface BuildMobileTonightPlanParams {
  readonly ageBand?: '4-6' | '7-8' | string | null;
  readonly learnerProfile?: LearnerProfileType | string | null;
  readonly dialectMode?: MobileTonightDialectMode | string | null;
  readonly pinnedPairs?: readonly string[] | null;
  readonly phonemeGroupMastery?: readonly MobileTonightMasteryRowInput[] | null;
  readonly phonemeRows?: readonly MobileTonightMasteryRowInput[] | null;
  readonly focusGroupOverride?: string | null;
}

export function resolveMobileTonightDialectNoteVi(
  dialectMode?: MobileTonightDialectMode | string | null,
  focusGroup?: CanonicalTonightPhonemeGroupKey,
): string | undefined {
  const cleanMode = typeof dialectMode === 'string' ? dialectMode.trim().toUpperCase() : '';
  if (!cleanMode) {
    return undefined;
  }
  if (cleanMode === 'SOUTH_HOME') {
    if (focusGroup === 'hỏi/ngã') {
      return 'Gợi ý phương ngữ miền Nam: Trong lời nói thân thương ở nhà, thanh hỏi và thanh ngã thường hòa âm tự nhiên; buổi tối bố mẹ cùng con gắn với mặt chữ và nghĩa từ khi đọc sách.';
    }
    if (focusGroup === 'n/ng' || focusGroup === 't/c') {
      return 'Gợi ý phương ngữ miền Nam: Giọng gia đình miền Nam rất ấm áp; khi đọc bài ở trường, bố mẹ cùng con lắng nghe nhẹ độ mở miệng cuối vần để nhận biết mặt chữ âm cuối.';
    }
    return 'Gợi ý phương ngữ miền Nam: Bố mẹ luôn trân trọng giọng nói tự nhiên của gia đình và dùng âm mẫu học đường như trò chơi nhận biết mặt chữ vui vẻ cùng con.';
  }
  if (cleanMode === 'CENTRAL_HOME') {
    if (focusGroup === 'hỏi/ngã') {
      return 'Gợi ý phương ngữ miền Trung: Thanh hỏi và thanh ngã trong giọng quê nhà giàu nhạc tính; bố mẹ trò chuyện giúp con liên hệ nghĩa từ để nhớ dấu thanh khi đọc sách.';
    }
    return 'Gợi ý phương ngữ miền Trung: Bố mẹ gìn giữ nét ấm áp của tiếng nói gia đình và đồng hành nhẹ nhàng để con làm quen thêm mặt chữ tiếng Việt học đường.';
  }
  if (cleanMode === 'NORTH_HOME') {
    return 'Gợi ý phương ngữ miền Bắc: Trong giao tiếp hằng ngày ở nhà, một số cặp chữ phát âm gần nhau tự nhiên; bố mẹ gợi nghĩa từ gần gũi để con nhớ chính tả nhẹ nhàng.';
  }
  if (cleanMode === 'STANDARD_SCHOOL') {
    return 'Gợi ý tiếng Việt học đường: Bố mẹ cùng con lắng nghe chậm rãi từng tiếng trong không khí trò chuyện thoải mái trước giờ nghỉ tối.';
  }
  return undefined;
}

export function buildMobileTonightPlan(
  params: BuildMobileTonightPlanParams = {},
): MobileTonightPlan {
  const ageBand: '4-6' | '7-8' = params.ageBand === '7-8' ? '7-8' : '4-6';
  const learnerProfile: LearnerProfileType =
    params.learnerProfile === 'ETHNIC_MINORITY' ? 'ETHNIC_MINORITY' : 'NORTH_STANDARD';
  const focusGroup = selectMobileTonightFocusGroup({
    focusGroupOverride: params.focusGroupOverride,
    pinnedPairs: params.pinnedPairs,
    phonemeGroupMastery: params.phonemeGroupMastery,
    phonemeRows: params.phonemeRows,
    learnerProfile,
  });
  const spec = MOBILE_TONIGHT_GROUP_SPECS[focusGroup];
  const isEnhancedProfile = learnerProfile === 'ETHNIC_MINORITY';

  const step1: MobileTonightStep = {
    stepNumber: 1,
    minutes: 1,
    title: isEnhancedProfile
      ? 'Nghe mẫu chậm 0,8× & làm quen khẩu hình'
      : 'Nghe mẫu & khởi động môi lưỡi',
    instruction: isEnhancedProfile
      ? `${spec.ethnicCue} Cùng đọc thong thả cặp từ «${spec.sampleWords[0]}» - «${spec.sampleWords[1]}».`
      : `${spec.northCue} Bố mẹ đọc mẫu vui vẻ cặp từ «${spec.sampleWords[0]}» - «${spec.sampleWords[1]}».`,
  };

  const step2: MobileTonightStep = {
    stepNumber: 2,
    minutes: 2,
    title:
      ageBand === '7-8'
        ? 'Trò chơi Thám tử đối âm đổi vai'
        : 'Trò chơi Chỉ đồ vật quanh nhà',
    instruction: ageBand === '7-8' ? spec.detective78 : spec.objectPoint46,
  };

  const step3: MobileTonightStep = {
    stepNumber: 3,
    minutes: 2,
    title: 'Ghép câu ấm áp & khen ngợi nỗ lực',
    instruction: isEnhancedProfile
      ? `Thử nói câu ngắn ${spec.cozySentence} ở nhịp 0,8× vừa phải, chú ý giữ tròn âm cuối cùng dấu thanh rồi đập tay khen ngợi sự cố gắng của con.`
      : `Cùng ghép câu ngắn ${spec.cozySentence} trong lúc trò chuyện buổi tối và đập tay khích lệ nỗ lực tự nhiên của con.`,
  };

  const dialectNoteVi = resolveMobileTonightDialectNoteVi(params.dialectMode, focusGroup);

  return {
    focusGroup,
    labelVi: spec.labelVi,
    ageBand,
    ageBandLabelVi: ageBand === '7-8' ? 'Nhóm 7–8 tuổi' : 'Nhóm 4–6 tuổi',
    learnerProfile,
    profileBadgeVi: isEnhancedProfile
      ? 'Chế độ tăng cường tiếng Việt (nghe chậm 0,8× & âm cuối)'
      : 'Chế độ tiếng Việt phổ thông · Phản xạ tự nhiên',
    sampleWords: spec.sampleWords,
    referenceAudioPair: spec.referenceAudioPair,
    totalMinutes: 5,
    steps: [step1, step2, step3],
    ...(dialectNoteVi ? { dialectNoteVi } : {}),
  };
}
