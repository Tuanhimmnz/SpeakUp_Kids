import type { LearnerProfileType } from '@speakup/contracts';
import type { PhonemeMasteryRowView } from './guardian-overview-helpers';

export type CanonicalPhonemeGroupKey =
  | 'l/n'
  | 'tr/ch'
  | 's/x'
  | 'r/d/gi'
  | 'ng/ngh'
  | 'c/k/q'
  | 'hỏi/ngã'
  | 'n/ng'
  | 't/c'
  | 'm/p';

export const CANONICAL_TONIGHT_PHONEME_GROUPS: readonly CanonicalPhonemeGroupKey[] = [
  'l/n',
  'tr/ch',
  's/x',
  'r/d/gi',
  'ng/ngh',
  'c/k/q',
  'hỏi/ngã',
  'n/ng',
  't/c',
  'm/p',
] as const;

export interface TonightReferenceAudioClip {
  readonly focusSyllable: string;
  readonly spokenLabelVi: string;
  readonly audioPath: string;
}

export interface GuardianTonightStep {
  readonly stepNumber: 1 | 2 | 3;
  readonly minutes: number;
  readonly title: string;
  readonly instruction: string;
}

export interface GuardianTonightPlan {
  readonly focusGroup: CanonicalPhonemeGroupKey;
  readonly labelVi: string;
  readonly ageBand: '4-6' | '7-8';
  readonly ageBandLabelVi: string;
  readonly learnerProfile: LearnerProfileType;
  readonly profileBadgeVi: string;
  readonly sampleWords: readonly [string, string];
  readonly referenceAudioPair: readonly [TonightReferenceAudioClip, TonightReferenceAudioClip];
  readonly totalMinutes: 5;
  readonly practiceHref: string;
  readonly steps: readonly [GuardianTonightStep, GuardianTonightStep, GuardianTonightStep];
}

interface TonightGroupSpec {
  readonly labelVi: string;
  readonly sampleWords: readonly [string, string];
  readonly referenceAudioPair: readonly [TonightReferenceAudioClip, TonightReferenceAudioClip];
  readonly northCue: string;
  readonly ethnicCue: string;
  readonly objectPoint46: string;
  readonly detective78: string;
  readonly cozySentence: string;
}

function makeClip(
  focusSyllable: string,
  spokenLabelVi: string,
  audioPath: string,
): TonightReferenceAudioClip {
  return { focusSyllable, spokenLabelVi, audioPath };
}

const TONIGHT_GROUP_SPECS: Readonly<Record<CanonicalPhonemeGroupKey, TonightGroupSpec>> = {
  'l/n': {
    labelVi: 'Cặp âm đầu L / N',
    sampleWords: ['lửa', 'nửa'],
    referenceAudioPair: [
      makeClip('lửa', 'lửa', '/audio/ln-v1/ln-mp-l-nua-lua.wav'),
      makeClip('nửa', 'nửa', '/audio/ln-v1/ln-mp-n-nua-lua.wav'),
    ],
    northCue: 'Trong sinh hoạt gia đình ở một số vùng đồng bằng Bắc Bộ, L và N thường hòa âm tự nhiên; khi rèn chuẩn phát âm – chính tả học đường, âm L đặt đầu lưỡi chạm lợi trên để luồng hơi thoát qua hai bên lưỡi, còn âm N giữ lưỡi cho hơi ngân qua mũi.',
    ethnicCue: 'Mở mẫu chậm 0,8× để con nghe rõ luồng hơi qua hai bên lưỡi của âm L khác nhịp ngân mũi của âm N, giúp phân biệt mặt chữ L / N khi đọc và viết đúng chính tả ở trường, đồng thời giữ tròn vần cuối.',
    objectPoint46: 'Bố mẹ chỉ vào đồ vật quanh phòng như cái ly, cái nồi hoặc tranh ngọn lửa - một nửa quả cam để con chạm tay gọi tên và làm quen mặt chữ L / N.',
    detective78: 'Chơi Thám tử chính tả đổi vai: bố mẹ đọc «lửa» hoặc «nửa» kèm gợi ý nghĩa (ngọn lửa / một nửa), con phân biệt chữ L hay N theo chuẩn đọc – viết chính tả ở trường rồi đổi vai đố lại bố mẹ.',
    cozySentence: '«Bếp lửa ấm hồng bên nửa quả cam thơm.»',
  },
  'tr/ch': {
    labelVi: 'Cặp âm đầu TR / CH',
    sampleWords: ['tre', 'che'],
    referenceAudioPair: [
      makeClip('tre', 'cây tre', '/audio/v37-diverse/v37-mp-trch-cay-tre.wav'),
      makeClip('che', 'ô che', '/audio/v37-diverse/v37-mp-trch-cay-tre-foil.wav'),
    ],
    northCue: 'Trong lời nói miền Bắc thường ngày, TR và CH phát âm gần nhau; bố mẹ trò chuyện giúp con phân biệt khi nghe và viết đúng chính tả qua nghĩa từ.',
    ethnicCue: 'Nghe mẫu chậm 0,8× để con làm quen cách phân biệt khi nghe và viết đúng chính tả chữ TR / CH, đồng thời giữ tròn nguyên âm cuối tiếng.',
    objectPoint46: 'Chỉ vào tranh cây tre, chiếc ô che nắng hoặc chậu cây quanh phòng để con chạm tay chỉ đồ vật và làm quen mặt chữ.',
    detective78: 'Chơi Thám tử chính tả đổi vai: một người đọc «tre» hoặc «che» kèm gợi ý nghĩa (cây tre / che mưa), người kia đoán chữ TR hay CH để phân biệt khi nghe và viết đúng chính tả rồi đổi lượt.',
    cozySentence: '«Khóm tre xanh mát che nắng cho sân nhà.»',
  },
  's/x': {
    labelVi: 'Cặp âm đầu S / X',
    sampleWords: ['sao', 'xao'],
    referenceAudioPair: [
      makeClip('sao', 'ngôi sao', '/audio/v37-diverse/v37-mp-sx-ngoi-sao.wav'),
      makeClip('xao', 'xôn xao', '/audio/v37-diverse/v37-mp-sx-ngoi-sao-foil.wav'),
    ],
    northCue: 'Trong giao tiếp miền Bắc hằng ngày, S và X thường đồng âm nhẹ nhàng; bố mẹ gợi nghĩa từ để con phân biệt khi nghe và viết đúng chính tả.',
    ethnicCue: 'Bật tốc độ chậm 0,8× để con làm quen cách phân biệt khi nghe và viết đúng chính tả chữ S / X, đồng thời ngân rõ vần và thanh điệu.',
    objectPoint46: 'Cùng con chỉ ra cửa sổ tìm ngôi sao, quyển sách hoặc chiếc xe đồ chơi trong nhà để nhận biết chữ cái đầu từ vui vẻ.',
    detective78: 'Chơi Thám tử chính tả đổi vai: bố mẹ đọc «sao» hoặc «xao» kèm gợi ý (ngôi sao / xôn xao), con chọn chữ S hay X để phân biệt khi nghe và viết đúng chính tả rồi đổi vai.',
    cozySentence: '«Ngôi sao lấp lánh trên cành lá xôn xao.»',
  },
  'r/d/gi': {
    labelVi: 'Nhóm âm đầu R / D / GI',
    sampleWords: ['râu', 'dâu'],
    referenceAudioPair: [
      makeClip('râu', 'râu ngô', '/audio/v40-mega/v40-mp-126-rau-ngo.wav'),
      makeClip('dâu', 'quả dâu', '/audio/v40-mega/v40-mp-126-rau-ngo-foil.wav'),
    ],
    northCue: 'Ở tiếng Việt miền Bắc thường ngày, R, D và GI hòa âm tự nhiên khi trò chuyện; bố mẹ cùng con gắn với nghĩa từ để phân biệt khi nghe và viết đúng chính tả.',
    ethnicCue: 'Nghe mẫu chậm 0,8× để con nhận biết mặt chữ R / D / GI nhằm phân biệt khi nghe và viết đúng chính tả, đồng thời giữ đều đường nét thanh điệu.',
    objectPoint46: 'Chỉ vào rổ đồ chơi, quả dâu hoặc tờ giấy vẽ quanh bàn để con chạm tay chỉ vật và nhớ mặt chữ đầu từ.',
    detective78: 'Chơi Thám tử chính tả đổi vai: đố nhau qua cặp «râu» (bộ râu) - «dâu» (quả dâu), đoán đúng chữ R hay D để phân biệt khi nghe và viết đúng chính tả rồi đổi vai.',
    cozySentence: '«Ông vuốt chòm râu bạc bên đĩa dâu chín đỏ.»',
  },
  'ng/ngh': {
    labelVi: 'Nhóm âm gốc lưỡi NG / NGH',
    sampleWords: ['ngô', 'nghê'],
    referenceAudioPair: [
      makeClip('ngô', 'bắp ngô', '/audio/v37-diverse/v37-mp-ng-bap-ngo.wav'),
      makeClip('nghê', 'củ nghệ', '/audio/v37-diverse/v37-mp-ng-bap-ngo-foil.wav'),
    ],
    northCue: 'Nâng nhẹ gốc lưỡi cho hơi ngân qua mũi và cùng con nhớ mẹo phân biệt khi nghe và viết đúng chính tả: NGH đứng trước e, ê, i còn NG đứng trước các nguyên âm khác.',
    ethnicCue: 'Mở mẫu chậm 0,8× để con nghe rõ nhịp ngân mũi đầu từ và làm quen quy tắc phân biệt khi nghe và viết đúng chính tả NG / NGH.',
    objectPoint46: 'Chỉ vào bắp ngô, củ nghệ trong bếp hoặc tượng chú nghê nhỏ để con chỉ tay nhận biết và đọc theo bố mẹ.',
    detective78: 'Chơi Thám tử chính tả đổi vai: một người đọc «ngô» hoặc «nghê», người kia đoán viết NG hay NGH theo nguyên âm đi sau rồi đổi lượt.',
    cozySentence: '«Bắp ngô vàng ươm đặt cạnh chú nghê gốm nhỏ.»',
  },
  'c/k/q': {
    labelVi: 'Nhóm âm đầu C / K / Q',
    sampleWords: ['ca', 'qua'],
    referenceAudioPair: [
      makeClip('ca', 'ca nô', '/audio/v39-expanded/v39-dual-018-ca-no.wav'),
      makeClip('qua', 'hôm qua', '/audio/v40-mega/v40-mp-062-hop-qua-foil.wav'),
    ],
    northCue: 'Bật gọn gốc lưỡi thẳng môi ở tiếng «ca», tròn môi rõ nét ở tổ hợp QU- trong tiếng «qua» và nhớ viết K khi đi trước e, ê, i.',
    ethnicCue: 'Nghe mẫu chậm 0,8× để con quan sát miệng mở tự nhiên ở «ca» khác độ tròn môi ở «qua» và giữ đều thanh điệu.',
    objectPoint46: 'Chỉ vào cái ca uống nước, chiếc kéo an toàn hoặc quả cam trên bàn để con chạm tay chỉ vật và gọi tên.',
    detective78: 'Chơi Thám tử đối âm đổi vai: bố mẹ đọc «ca» hoặc «qua», con lắng nghe độ tròn môi để phân biệt âm đầu C hay QU rồi đổi vai đố lại.',
    cozySentence: '«Con cầm cái ca nhỏ đi qua bàn ăn.»',
  },
  'hỏi/ngã': {
    labelVi: 'Thanh điệu Hỏi / Ngã',
    sampleWords: ['cổ', 'cỗ'],
    referenceAudioPair: [
      makeClip('cổ', 'cổ áo', '/audio/v40-mega/v40-mp-162-co-ao.wav'),
      makeClip('cỗ', 'cỗ Tết', '/audio/v40-mega/v40-mp-162-co-ao-foil.wav'),
    ],
    northCue: 'Thanh hỏi hạ trầm mềm rồi nâng nhẹ cuối âm; thanh ngã có nhịp ngắt nhẹ ở giữa rồi vút sáng lên cao.',
    ethnicCue: 'Bật nghe chậm 0,8× và vẽ tay theo đường sóng thanh hỏi - thanh ngã để con bắt nhịp cao độ giọng Bắc thật êm.',
    objectPoint46: 'Chỉ vào cổ áo, chiếc mũ hoặc hộp sữa quanh nhà, vừa chỉ đồ vật vừa vẽ đường sóng tay theo dấu thanh.',
    detective78: 'Chơi Thám tử thanh điệu đổi vai: bố mẹ đọc «cổ» hoặc «cỗ», con lắng nghe đường cao độ để đoán dấu hỏi hay ngã rồi đổi vai thử tài bố mẹ.',
    cozySentence: '«Bé quàng khăn ấm cổ trước bữa cỗ sum vầy.»',
  },
  'n/ng': {
    labelVi: 'Âm cuối -N / -NG',
    sampleWords: ['bàn', 'bàng'],
    referenceAudioPair: [
      makeClip('bàn', 'cái bàn', '/audio/v39-expanded/v39-mp-001-cai-ban.wav'),
      makeClip('bàng', 'cây bàng', '/audio/v40-mega/v40-mp-021-den-ban-foil.wav'),
    ],
    northCue: 'Âm cuối -N kết thúc bằng đầu lưỡi chạm lợi trên; âm cuối -NG mở nhẹ miệng để gốc lưỡi ngân vang.',
    ethnicCue: 'Mở mẫu chậm 0,8× và giữ nhịp ngân cuối từ thêm nửa giây để con nghe rõ độ khép âm cuối -N khác độ mở vang của -NG.',
    objectPoint46: 'Chỉ vào chiếc bàn học, cái chăn hoặc tranh cây bàng để con chạm tay vào đồ vật và ngân rõ âm cuối.',
    detective78: 'Chơi Thám tử âm cuối đổi vai: một người đọc «bàn» hoặc «bàng», người kia đoán âm cuối đầu lưỡi (-N) hay gốc lưỡi (-NG) rồi đổi vai.',
    cozySentence: '«Chiếc bàn gỗ đặt cạnh khung cửa ngắm tán bàng xanh.»',
  },
  't/c': {
    labelVi: 'Âm cuối -T / -C',
    sampleWords: ['bát', 'bác'],
    referenceAudioPair: [
      makeClip('bát', 'bát canh', '/audio/v40-mega/v40-mp-025-bat-canh.wav'),
      makeClip('bác', 'bác sĩ', '/audio/v40-mega/v40-mp-025-bat-canh-foil.wav'),
    ],
    northCue: 'Âm cuối -T khép gọn bằng đầu lưỡi chạm lợi trên; âm cuối -C khép dứt khoát ở gốc lưỡi.',
    ethnicCue: 'Nghe mẫu chậm 0,8× để con bắt rõ nhịp khép gọn cuối vần -T / -C, giữ trọn phụ âm cuối của từng tiếng.',
    objectPoint46: 'Chỉ vào cái bát ăn cơm, cây bút hoặc chiếc cốc trong nhà để con chỉ tay gọi tên và cảm nhận nhịp khép gọn cuối từ.',
    detective78: 'Chơi Thám tử âm cuối đổi vai: bố mẹ đọc «bát» hoặc «bác», con lắng nghe âm khép cuối -T hay -C rồi đổi vai đố lại bố mẹ.',
    cozySentence: '«Bé bưng cái bát sạch mời bác dùng cơm.»',
  },
  'm/p': {
    labelVi: 'Âm cuối -M / -P',
    sampleWords: ['nấm', 'nấp'],
    referenceAudioPair: [
      makeClip('nấm', 'cây nấm', '/audio/v40-mega/v40-mp-055-cay-nam.wav'),
      makeClip('nấp', 'ẩn nấp', '/audio/v40-mega/v40-mp-055-cay-nam-foil.wav'),
    ],
    northCue: 'Cả hai âm cuối đều khép hai môi: âm -M giữ hơi ngân êm qua mũi, còn âm -P khép môi gọn và dứt khoát.',
    ethnicCue: 'Bật nghe chậm 0,8× và cùng con nhìn miệng khép hai môi cuối từ để giữ trọn phụ âm cuối -M và -P.',
    objectPoint46: 'Chỉ vào tranh cây nấm, quả cam hoặc chiếc hộp đồ chơi quanh nhà để con chỉ đồ vật và khép hai môi rõ cuối từ.',
    detective78: 'Chơi Thám tử khép môi đổi vai: một người đọc «nấm» hoặc «nấp», người kia phân biệt âm cuối ngân môi (-M) hay khép gọn (-P) rồi đổi vai.',
    cozySentence: '«Chú thỏ trốn nấp sau khóm nấm nhỏ bên vườn.»',
  },
};

function isCanonicalPhonemeGroup(raw: string | null | undefined): raw is CanonicalPhonemeGroupKey {
  return Boolean(raw && (CANONICAL_TONIGHT_PHONEME_GROUPS as readonly string[]).includes(raw));
}

function selectTonightFocusGroup(params: {
  focusGroupOverride?: string | null;
  pinnedPairs?: readonly string[] | null;
  phonemeRows?: readonly PhonemeMasteryRowView[] | null;
  learnerProfile: LearnerProfileType;
}): CanonicalPhonemeGroupKey {
  if (isCanonicalPhonemeGroup(params.focusGroupOverride)) {
    return params.focusGroupOverride;
  }
  const cleanPinned = (params.pinnedPairs ?? [])
    .map(item => item.trim().toLowerCase())
    .filter(isCanonicalPhonemeGroup);
  const rows = params.phonemeRows ?? [];
  const rowMap = new Map(rows.map(r => [r.group, r]));

  const pinnedNeedsReview = cleanPinned.find(g => rowMap.get(g)?.masteryKey === 'NEEDS_REVIEW');
  if (pinnedNeedsReview) return pinnedNeedsReview;
  if (cleanPinned.length > 0) return cleanPinned[0]!;

  const anyNeedsReview = rows.find(
    r => r.masteryKey === 'NEEDS_REVIEW' && isCanonicalPhonemeGroup(r.group),
  );
  if (anyNeedsReview && isCanonicalPhonemeGroup(anyNeedsReview.group)) {
    return anyNeedsReview.group;
  }
  const anyGrowing = rows.find(
    r => r.masteryKey === 'GROWING' && isCanonicalPhonemeGroup(r.group),
  );
  if (anyGrowing && isCanonicalPhonemeGroup(anyGrowing.group)) {
    return anyGrowing.group;
  }
  return params.learnerProfile === 'ETHNIC_MINORITY' ? 'hỏi/ngã' : 'l/n';
}

export interface BuildGuardianTonightPlanParams {
  readonly ageBand?: '4-6' | '7-8' | string | null;
  readonly learnerProfile?: LearnerProfileType | null;
  readonly pinnedPairs?: readonly string[] | null;
  readonly phonemeRows?: readonly PhonemeMasteryRowView[] | null;
  readonly focusGroupOverride?: string | null;
}

export function buildGuardianTonightPlan(
  params: BuildGuardianTonightPlanParams = {},
): GuardianTonightPlan {
  const ageBand: '4-6' | '7-8' = params.ageBand === '7-8' ? '7-8' : '4-6';
  const learnerProfile: LearnerProfileType =
    params.learnerProfile === 'ETHNIC_MINORITY' ? 'ETHNIC_MINORITY' : 'NORTH_STANDARD';
  const focusGroup = selectTonightFocusGroup({
    focusGroupOverride: params.focusGroupOverride,
    pinnedPairs: params.pinnedPairs,
    phonemeRows: params.phonemeRows,
    learnerProfile,
  });
  const spec = TONIGHT_GROUP_SPECS[focusGroup];
  const isEthnic = learnerProfile === 'ETHNIC_MINORITY';

  const step1: GuardianTonightStep = {
    stepNumber: 1,
    minutes: 1,
    title: isEthnic ? 'Nghe mẫu chậm 0,8× & làm quen khẩu hình' : 'Nghe mẫu & khởi động môi lưỡi',
    instruction: isEthnic
      ? `${spec.ethnicCue} Cùng đọc thong thả cặp từ «${spec.sampleWords[0]}» - «${spec.sampleWords[1]}».`
      : `${spec.northCue} Bố mẹ đọc mẫu vui vẻ cặp từ «${spec.sampleWords[0]}» - «${spec.sampleWords[1]}».`,
  };

  const step2: GuardianTonightStep = {
    stepNumber: 2,
    minutes: 2,
    title:
      ageBand === '7-8'
        ? 'Trò chơi Thám tử đối âm đổi vai'
        : 'Trò chơi Chỉ đồ vật quanh nhà',
    instruction: ageBand === '7-8' ? spec.detective78 : spec.objectPoint46,
  };

  const step3: GuardianTonightStep = {
    stepNumber: 3,
    minutes: 2,
    title: 'Ghép câu ấm áp & khen ngợi nỗ lực',
    instruction: isEthnic
      ? `Thử nói câu ngắn ${spec.cozySentence} ở nhịp 0,8× vừa phải, chú ý giữ tròn âm cuối cùng dấu thanh rồi đập tay khen ngợi sự cố gắng của con.`
      : `Cùng ghép câu ngắn ${spec.cozySentence} trong lúc trò chuyện buổi tối và đập tay khích lệ nỗ lực tự nhiên của con.`,
  };

  return {
    focusGroup,
    labelVi: spec.labelVi,
    ageBand,
    ageBandLabelVi: ageBand === '7-8' ? 'Nhóm 7–8 tuổi' : 'Nhóm 4–6 tuổi',
    learnerProfile,
    profileBadgeVi: isEthnic
      ? 'Chế độ tăng cường tiếng Việt (nghe chậm 0,8× & âm cuối)'
      : 'Chế độ tiếng Việt phổ thông · Phản xạ tự nhiên',
    sampleWords: spec.sampleWords,
    referenceAudioPair: spec.referenceAudioPair,
    totalMinutes: 5,
    practiceHref: '/hoc',
    steps: [step1, step2, step3],
  };
}
