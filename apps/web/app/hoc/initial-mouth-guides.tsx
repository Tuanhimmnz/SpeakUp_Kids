'use client';

import React from 'react';
import { analyzeVietnameseSyllable, type SyllableScoreType } from '@speakup/contracts';
import type { CanonicalViTone } from './ethnic-phonology-guides';

export type ArticulationPostureId =
  | 'L_TIP' | 'N_NASAL' | 'S_RETRO' | 'X_DENTAL' | 'TR_CURL' | 'CH_FLAT'
  | 'CODA_M_NASAL' | 'CODA_P_ORAL' | 'CODA_OPEN_DROP'
  | 'CODA_N_NASAL' | 'CODA_T_ORAL' | 'CODA_NG_NASAL' | 'CODA_C_ORAL'
  | 'TONE_HOI' | 'TONE_NGA' | 'TONE_SAC' | 'TONE_HUYEN' | 'TONE_NGANG' | 'TONE_NANG';

export interface ArticulationPostureSpec {
  readonly id: ArticulationPostureId;
  readonly badge: string;
  readonly title: string;
  readonly tactileTip: string;
  readonly tonguePath: string;
  readonly velumOpen: boolean;
  readonly lipsClosed: boolean;
  readonly contact: { readonly cx: number; readonly cy: number };
  readonly pitchCurve?: string;
}

export interface TwoPartToneSplitGuide {
  readonly toneKey: 'hỏi' | 'ngã';
  readonly formulaVi: string;
  readonly exampleVi: string;
  readonly handGestureVi: string;
  readonly partOnePath: string;
  readonly partTwoPath: string;
  readonly glottalStop?: { readonly cx: number; readonly cy: number };
}

type ReadonlyRecord<K extends string, V> = { readonly [P in K]: V };

export const ETHNIC_TWO_PART_TONE_SPLITS: ReadonlyRecord<'hỏi' | 'ngã', TwoPartToneSplitGuide> = {
  hỏi: {
    toneKey: 'hỏi',
    formulaVi: 'Thanh hỏi: hạ giọng trầm xuống rồi vuốt nhẹ lên (Cả → Cà… a↑)',
    exampleVi: 'Ví dụ tách 2 nhịp: Cả → Cà… a↑',
    handGestureVi:
      'Động tác vẽ tay: Hạ bàn tay trầm xuống êm rồi vuốt nhẹ đầu ngón tay đi lên.',
    partOnePath: 'M 14 20 Q 38 42 60 52',
    partTwoPath: 'M 64 52 Q 88 50 114 22',
  },
  ngã: {
    toneKey: 'ngã',
    formulaVi: 'Thanh ngã = Nặng + Sắc, nghỉ nhẹ ở giữa rồi vút cao (Sữa → Sựa-á)',
    exampleVi: 'Ví dụ tách 2 nhịp: Sữa → Sựa-á',
    handGestureVi:
      'Động tác vẽ tay: Hạ nhẹ bàn tay rồi nghỉ một nhịp ở giữa, sau đó nhấc bàn tay vút cao như dấu sắc.',
    partOnePath: 'M 14 34 Q 36 50 56 46',
    partTwoPath: 'M 68 42 Q 90 18 116 12',
    glottalStop: { cx: 62, cy: 44 },
  },
};

const POSTURES: ReadonlyRecord<ArticulationPostureId, ArticulationPostureSpec> = {
  L_TIP: {
    id: 'L_TIP', badge: 'Âm L · Hơi qua hai bên lưỡi',
    title: 'Đầu lưỡi chạm nhẹ lợi trên rồi bật xuống, hơi mát thoát hai bên lưỡi',
    tactileTip: 'Chạm ngón tay cạnh cánh mũi: mũi không rung khi đọc la-la.',
    tonguePath: 'M 32 92 Q 70 84 102 60 Q 124 44 136 36 Q 132 58 110 78 Q 78 96 42 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 136, cy: 36 },
  },
  N_NASAL: {
    id: 'N_NASAL', badge: 'Âm N · Ngân qua mũi',
    title: 'Đầu lưỡi áp kín lợi trên để luồng hơi ấm ngân êm qua mũi',
    tactileTip: 'Đặt nhẹ ngón tay cạnh cánh mũi thấy rung êm nnn trước khi mở miệng.',
    tonguePath: 'M 32 92 Q 66 78 98 52 Q 120 38 136 34 Q 138 54 116 74 Q 84 94 42 98 Z',
    velumOpen: true, lipsClosed: false, contact: { cx: 136, cy: 34 },
  },
  S_RETRO: {
    id: 'S_RETRO', badge: 'Âm S · Cong nhẹ đầu lưỡi',
    title: 'Đầu lưỡi nâng cong hướng vòm trước tạo khe gió ấm',
    tactileTip: 'Môi hơi mở tròn tự nhiên, đầu lưỡi nâng lên không chạm răng dưới.',
    tonguePath: 'M 32 92 Q 68 78 102 52 Q 118 38 124 34 Q 128 56 108 76 Q 78 96 42 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 123, cy: 34 },
  },
  X_DENTAL: {
    id: 'X_DENTAL', badge: 'Âm X · Mỉm nhẹ khóe môi',
    title: 'Đầu lưỡi hạ gần mặt sau răng cửa dưới, hơi xì mảnh qua kẽ răng',
    tactileTip: 'Kéo nhẹ hai khóe môi sang ngang như đang mỉm cười.',
    tonguePath: 'M 32 92 Q 74 80 112 58 Q 134 52 146 56 Q 134 76 108 88 Q 76 96 42 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 144, cy: 55 },
  },
  TR_CURL: {
    id: 'TR_CURL', badge: 'Âm TR · Uốn đầu lưỡi',
    title: 'Đầu lưỡi uốn cong lên vòm miệng trên, môi hơi tròn nhẹ',
    tactileTip: 'Cuộn nhẹ đầu lưỡi lên vòm miệng trên rồi bật gọn ra.',
    tonguePath: 'M 32 92 Q 68 76 98 48 Q 112 32 118 28 Q 124 50 106 74 Q 76 94 42 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 118, cy: 28 },
  },
  CH_FLAT: {
    id: 'CH_FLAT', badge: 'Âm CH · Mặt lưỡi chạm vòm miệng',
    title: 'Mặt lưỡi nâng chạm nhẹ vòm miệng trên, môi mở tự nhiên',
    tactileTip: 'Không cuộn đầu lưỡi như TR; nâng mặt lưỡi chạm êm vòm miệng trên rồi buông gọn.',
    tonguePath: 'M 32 92 Q 70 62 104 34 Q 122 30 138 46 Q 128 68 104 84 Q 74 96 42 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 110, cy: 31 },
  },
  CODA_M_NASAL: {
    id: 'CODA_M_NASAL', badge: 'Âm cuối -M · Khép môi ngân mũi',
    title: 'Hai môi khép chạm nhau để hơi ấm ngân êm qua mũi',
    tactileTip: 'Khép đôi môi cuối tiếng và cảm nhận cánh mũi rung êm với âm -m.',
    tonguePath: 'M 34 92 Q 76 82 118 76 Q 136 74 144 76 Q 132 90 102 96 Q 68 98 42 98 Z',
    velumOpen: true, lipsClosed: true, contact: { cx: 154, cy: 62 },
  },
  CODA_P_ORAL: {
    id: 'CODA_P_ORAL', badge: 'Âm cuối -P · Khép gọn hai môi',
    title: 'Hai môi khép gọn giữ trọn âm ở miệng, mũi không rung',
    tactileTip: 'Khép dứt gọn hai môi ở cuối tiếng, mũi không rung với âm -p.',
    tonguePath: 'M 34 92 Q 76 82 118 76 Q 136 74 144 76 Q 132 90 102 96 Q 68 98 42 98 Z',
    velumOpen: false, lipsClosed: true, contact: { cx: 154, cy: 62 },
  },
  CODA_OPEN_DROP: {
    id: 'CODA_OPEN_DROP', badge: 'Môi còn mở · Rơi âm cuối',
    title: 'Môi hoặc lưỡi chưa khép ở cuối tiếng làm âm cuối bị hụt',
    tactileTip: 'Đừng dừng hơi khi miệng còn mở rộng, hãy khép nhẹ nhịp cuối từ.',
    tonguePath: 'M 34 94 Q 78 88 120 84 Q 138 84 144 86 Q 130 96 98 98 Q 66 98 42 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 152, cy: 72 },
  },
  CODA_N_NASAL: {
    id: 'CODA_N_NASAL', badge: 'Âm cuối -N · Lợi trên ngân mũi',
    title: 'Đầu lưỡi chạm lợi trên cho hơi ấm ngân nhẹ qua mũi',
    tactileTip: 'Giữ đầu lưỡi chạm lợi sau răng cửa trên, mũi ngân êm ở cuối tiếng -n.',
    tonguePath: 'M 32 92 Q 68 80 102 54 Q 124 38 136 35 Q 134 56 112 76 Q 80 94 42 98 Z',
    velumOpen: true, lipsClosed: false, contact: { cx: 136, cy: 35 },
  },
  CODA_T_ORAL: {
    id: 'CODA_T_ORAL', badge: 'Âm cuối -T · Chạm gọn lợi trên',
    title: 'Đầu lưỡi chạm gọn lợi trên, dứt âm ở miệng không qua mũi',
    tactileTip: 'Chạm gọn đầu lưỡi vào lợi trên, không ngân mũi để âm -t rõ nét.',
    tonguePath: 'M 32 92 Q 68 80 102 54 Q 124 38 136 35 Q 134 56 112 76 Q 80 94 42 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 136, cy: 35 },
  },
  CODA_NG_NASAL: {
    id: 'CODA_NG_NASAL', badge: 'Âm cuối -NG · Gốc lưỡi ngân mũi',
    title: 'Gốc lưỡi nâng nhẹ để luồng hơi ấm ngân êm qua mũi',
    tactileTip: 'Đầu lưỡi nằm yên dưới, gốc lưỡi nâng lên và mũi ngân êm với âm -ng.',
    tonguePath: 'M 32 82 Q 58 40 86 44 Q 112 64 140 78 Q 130 92 102 96 Q 68 98 40 98 Z',
    velumOpen: true, lipsClosed: false, contact: { cx: 74, cy: 42 },
  },
  CODA_C_ORAL: {
    id: 'CODA_C_ORAL', badge: 'Âm cuối -C · Khép gọn gốc lưỡi',
    title: 'Gốc lưỡi nâng khép gọn giữ âm ở miệng, không ngân qua mũi',
    tactileTip: 'Đầu lưỡi thả lỏng dưới, gốc lưỡi khép gọn âm miệng -c không ngân mũi.',
    tonguePath: 'M 32 82 Q 58 40 86 44 Q 112 64 140 78 Q 130 92 102 96 Q 68 98 40 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 74, cy: 42 },
  },
  TONE_HOI: {
    id: 'TONE_HOI', badge: 'Thanh hỏi · Hạ trầm rồi vuốt lên',
    title: 'Thanh hỏi: hạ giọng trầm xuống rồi vuốt nhẹ lên (Cả → Cà… a↑)',
    tactileTip: 'Tách chậm 2 nhịp Cả → Cà… a↑, cổ thả lỏng rồi vuốt nhẹ lên.',
    tonguePath: 'M 34 92 Q 76 76 116 68 Q 136 66 144 70 Q 130 88 100 96 Q 68 98 42 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 96, cy: 72 },
    pitchCurve: 'M 24 24 C 54 54, 86 54, 122 24',
  },
  TONE_NGA: {
    id: 'TONE_NGA', badge: 'Thanh ngã · Nghỉ nhẹ rồi vút cao',
    title: 'Nặng + Sắc, nghỉ nhẹ ở giữa rồi vút cao (Sữa → Sựa-á)',
    tactileTip: 'Tách chậm 2 nhịp Sữa → Sựa-á, nghỉ nhẹ một nhịp rồi nhấc giọng lên.',
    tonguePath: 'M 34 90 Q 74 68 114 58 Q 134 56 144 62 Q 130 84 100 94 Q 68 98 42 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 76, cy: 62 },
    pitchCurve: 'M 24 38 Q 46 48 62 34 L 72 44 Q 96 18 122 12',
  },
  TONE_SAC: {
    id: 'TONE_SAC', badge: 'Thanh sắc · Vút sáng đi lên',
    title: 'Đưa cao độ đi lên sáng rõ từ giữa đến cuối tiếng',
    tactileTip: 'Nâng bàn tay hướng chéo lên theo tiếng đọc.',
    tonguePath: 'M 34 90 Q 76 70 116 60 Q 136 58 144 64 Q 130 86 100 96 Q 68 98 42 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 112, cy: 60 },
    pitchCurve: 'M 24 48 Q 68 34 122 14',
  },
  TONE_HUYEN: {
    id: 'TONE_HUYEN', badge: 'Thanh huyền · Hạ trầm êm đều',
    title: 'Thả giọng đi xuống chậm rãi và êm đều đến cuối tiếng',
    tactileTip: 'Hạ bàn tay nhẹ nhàng đi xuống theo hơi thở êm.',
    tonguePath: 'M 34 92 Q 76 80 116 74 Q 136 74 144 78 Q 130 92 100 96 Q 68 98 42 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 98, cy: 76 },
    pitchCurve: 'M 24 18 Q 70 34 122 48',
  },
  TONE_NGANG: {
    id: 'TONE_NGANG', badge: 'Thanh ngang · Giữ cao độ phẳng',
    title: 'Giữ đường giọng đi ngang bằng phẳng, sáng và đều hơi',
    tactileTip: 'Đưa bàn tay lướt ngang song song trước ngực.',
    tonguePath: 'M 34 92 Q 76 74 116 66 Q 136 66 144 70 Q 130 88 100 96 Q 68 98 42 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 106, cy: 68 },
    pitchCurve: 'M 24 30 L 122 30',
  },
  TONE_NANG: {
    id: 'TONE_NANG', badge: 'Thanh nặng · Trầm gọn cuối tiếng',
    title: 'Hạ giọng xuống trầm và khép gọn dứt nhịp ở cuối tiếng',
    tactileTip: 'Hạ bàn tay xuống thấp và dừng gọn đầu ngón tay.',
    tonguePath: 'M 34 92 Q 72 78 112 72 Q 134 72 142 76 Q 128 92 98 96 Q 66 98 42 98 Z',
    velumOpen: false, lipsClosed: false, contact: { cx: 74, cy: 76 },
    pitchCurve: 'M 24 24 Q 64 44 104 50',
  },
};

export interface ArticulationContrastResolution {
  readonly targetPosture: ArticulationPostureSpec;
  readonly contrastPosture: ArticulationPostureSpec;
  readonly toneSplits: readonly TwoPartToneSplitGuide[];
}

function pickTonePosturePair(tone: CanonicalViTone): [ArticulationPostureId, ArticulationPostureId] {
  if (tone === 'ngã') return ['TONE_NGA', 'TONE_HOI'];
  if (tone === 'hỏi') return ['TONE_HOI', 'TONE_NGA'];
  if (tone === 'sắc') return ['TONE_SAC', 'TONE_HUYEN'];
  if (tone === 'huyền') return ['TONE_HUYEN', 'TONE_SAC'];
  if (tone === 'nặng') return ['TONE_NANG', 'TONE_NGANG'];
  return ['TONE_NGANG', 'TONE_NANG'];
}

export function resolveArticulationContrastGuide(params: {
  readonly phonologicalPair?: string;
  readonly targetText?: string;
  readonly syllables?: readonly SyllableScoreType[];
  readonly includeEthnicToneSplits?: boolean;
}): ArticulationContrastResolution {
  const pair = (params.phonologicalPair ?? '').trim().toLocaleLowerCase('vi-VN');
  const words = (params.targetText ?? '').trim().split(/\s+/).filter(Boolean);
  const parsedSyls = words.map(w => analyzeVietnameseSyllable(w));
  const mismatchSyl = params.syllables?.find(s => s.verdict !== 'CORRECT');
  let targetId: ArticulationPostureId = 'L_TIP';
  let contrastId: ArticulationPostureId = 'N_NASAL';

  const hasToneFocus =
    pair.includes('hỏi') || pair.includes('ngã') || pair.includes('tone') ||
    pair.includes('thanh') || Boolean(mismatchSyl && !mismatchSyl.tone.ok);

  if (pair === 'l/n' || (mismatchSyl && !mismatchSyl.initial.ok && /^[ln]$/i.test(mismatchSyl.initial.expected))) {
    const expIni = mismatchSyl?.initial.expected.toLocaleLowerCase('vi-VN') ||
      parsedSyls.find(p => p.initial === 'l' || p.initial === 'n')?.initial || 'l';
    targetId = expIni === 'n' ? 'N_NASAL' : 'L_TIP';
    contrastId = expIni === 'n' ? 'L_TIP' : 'N_NASAL';
  } else if (pair === 's/x' || (mismatchSyl && !mismatchSyl.initial.ok && /^[sx]$/i.test(mismatchSyl.initial.expected))) {
    const expIni = mismatchSyl?.initial.expected.toLocaleLowerCase('vi-VN') ||
      parsedSyls.find(p => p.initial === 's' || p.initial === 'x')?.initial || 's';
    targetId = expIni === 'x' ? 'X_DENTAL' : 'S_RETRO';
    contrastId = expIni === 'x' ? 'S_RETRO' : 'X_DENTAL';
  } else if (pair === 'tr/ch' || (mismatchSyl && !mismatchSyl.initial.ok && /^(?:tr|ch)$/i.test(mismatchSyl.initial.expected))) {
    const expIni = mismatchSyl?.initial.expected.toLocaleLowerCase('vi-VN') ||
      parsedSyls.find(p => p.initial === 'tr' || p.initial === 'ch')?.initial || 'tr';
    targetId = expIni === 'ch' ? 'CH_FLAT' : 'TR_CURL';
    contrastId = expIni === 'ch' ? 'TR_CURL' : 'CH_FLAT';
  } else if (
    pair === 'm/p' || pair === '-m/-p' || pair === 'n/ng' || pair === 't/c' ||
    pair.includes('coda') || pair.includes('final') || Boolean(mismatchSyl && !mismatchSyl.rime.ok)
  ) {
    const rimeSample =
      mismatchSyl?.rime.expected.toLocaleLowerCase('vi-VN') ||
      parsedSyls.find(p => /(?:ng|nh|ch|c|m|n|p|t)$/u.test(p.rhyme.toLocaleLowerCase('vi-VN')))
        ?.rhyme.toLocaleLowerCase('vi-VN') || '';
    if (rimeSample.endsWith('p') || pair === '-p') {
      targetId = 'CODA_P_ORAL'; contrastId = 'CODA_OPEN_DROP';
    } else if (rimeSample.endsWith('m') || pair === 'm/p' || pair === '-m/-p') {
      targetId = 'CODA_M_NASAL'; contrastId = 'CODA_OPEN_DROP';
    } else if (/(?:c|ch)$/u.test(rimeSample) || (pair === 't/c' && !rimeSample.endsWith('t'))) {
      targetId = 'CODA_C_ORAL'; contrastId = 'CODA_T_ORAL';
    } else if (rimeSample.endsWith('t') || pair === 't/c') {
      targetId = 'CODA_T_ORAL'; contrastId = 'CODA_C_ORAL';
    } else if (/(?:ng|nh)$/u.test(rimeSample)) {
      targetId = 'CODA_NG_NASAL'; contrastId = 'CODA_N_NASAL';
    } else {
      targetId = 'CODA_N_NASAL'; contrastId = 'CODA_NG_NASAL';
    }
  } else if (hasToneFocus) {
    const rawTone = (
      mismatchSyl?.tone.expected ||
      parsedSyls.find(p => p.tone === 'hỏi' || p.tone === 'ngã')?.tone ||
      parsedSyls[0]?.tone || 'hỏi'
    ).toLocaleLowerCase('vi-VN') as CanonicalViTone;
    [targetId, contrastId] = pickTonePosturePair(rawTone);
  }

  const detectedTones = new Set<string>([
    ...parsedSyls.filter(p => p.valid).map(p => p.tone),
    ...(params.syllables ?? []).map(s => s.tone.expected.toLocaleLowerCase('vi-VN')),
  ]);
  const showBothHoiNgaSplits =
    hasToneFocus &&
    (Boolean(params.includeEthnicToneSplits) ||
      pair.includes('hỏi') ||
      pair.includes('ngã') ||
      detectedTones.has('hỏi') ||
      detectedTones.has('ngã'));
  const toneSplits: TwoPartToneSplitGuide[] = [];
  if (showBothHoiNgaSplits || detectedTones.has('hỏi')) {
    toneSplits.push(ETHNIC_TWO_PART_TONE_SPLITS.hỏi);
  }
  if (showBothHoiNgaSplits || detectedTones.has('ngã')) {
    toneSplits.push(ETHNIC_TWO_PART_TONE_SPLITS.ngã);
  }

  return { targetPosture: POSTURES[targetId], contrastPosture: POSTURES[contrastId], toneSplits };
}

export function ArticulationSagittalSvg({ posture }: { readonly posture: ArticulationPostureSpec }) {
  return (
    <svg viewBox="0 0 180 112" width="180" height="112" className="hoc-mouth-svg" role="img" aria-label={posture.badge}>
      <rect x="4" y="4" width="172" height="104" rx="18" fill="var(--surface)" stroke="var(--border)" />
      <path d="M 30 28 Q 86 12 146 34" fill="none" stroke="#64748b" strokeWidth="3" strokeLinecap="round" />
      <path
        d={posture.velumOpen ? 'M 58 24 Q 68 38 72 48' : 'M 58 24 Q 46 26 36 30'}
        fill="none" stroke={posture.velumOpen ? '#f59e0b' : '#0f766e'} strokeWidth="3.5" strokeLinecap="round"
      />
      <rect x="136" y="31" width="8" height="12" rx="2" fill="#f8fafc" stroke="#475569" strokeWidth="1.6" />
      <rect x="136" y="72" width="8" height="11" rx="2" fill="#f8fafc" stroke="#475569" strokeWidth="1.6" />
      <path d={posture.tonguePath} fill="rgba(244, 63, 94, 0.22)" stroke="#e11d48" strokeWidth="3" strokeLinejoin="round" />
      {posture.lipsClosed ? (
        <path d="M 148 56 Q 158 58 148 62 M 148 62 Q 158 64 148 68" fill="none" stroke="#e11d48" strokeWidth="4" strokeLinecap="round" />
      ) : (
        <>
          <path d="M 146 38 Q 160 40 154 48" fill="none" stroke="#e11d48" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M 146 80 Q 160 76 154 68" fill="none" stroke="#e11d48" strokeWidth="3.5" strokeLinecap="round" />
        </>
      )}
      {posture.velumOpen && <path d="M 62 18 Q 98 14 134 18" fill="none" stroke="#f59e0b" strokeWidth="2.5" strokeDasharray="4 3" />}
      {posture.pitchCurve && <path d={posture.pitchCurve} fill="none" stroke="#0f766e" strokeWidth="3" strokeLinecap="round" />}
      <circle cx={posture.contact.cx} cy={posture.contact.cy} r="5.5" fill="#0f766e" />
    </svg>
  );
}
