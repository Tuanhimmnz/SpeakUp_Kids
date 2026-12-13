'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  analyzeVietnameseSyllable,
  findLnFocusSyllableIndices,
  normalizeVietnameseText,
} from '@speakup/contracts';
import { PopIcon } from './icons';

export type VocalTractMode =
  | 'N_NASAL'
  | 'L_LATERAL'
  | 'TR_RETROFLEX'
  | 'CH_PALATAL'
  | 'S_FRICATIVE'
  | 'X_ALVEOLAR'
  | 'NG_VELAR'
  | 'R_APICAL'
  | 'D_GI_ALVEOLAR'
  | 'CODA_N_ALVEOLAR'
  | 'CODA_NG_VELAR'
  | 'CODA_T_ALVEOLAR'
  | 'CODA_C_VELAR'
  | 'CODA_M_BILABIAL'
  | 'CODA_P_BILABIAL'
  | 'TONE_HOI_DIP'
  | 'TONE_NGA_GLOTTAL';

interface VocalTractPreset {
  mode: VocalTractMode;
  shortBadge: string;
  title: string;
  velumOpen: boolean;
  velumLabel: string;
  tongueLabel: string;
  airflowLabel: string;
  tactileCue: string;
  tonguePath: string;
  velumPath: string;
  contactPoint: { cx: number; cy: number };
  contrastMode: VocalTractMode;
  lipsClosed?: boolean;
  pitchContour?: 'HOI_DIP' | 'NGA_GLOTTAL';
}

const VOCAL_TRACT_PRESETS: Readonly<Record<VocalTractMode, VocalTractPreset>> = {
  N_NASAL: {
    mode: 'N_NASAL',
    shortBadge: 'Âm N · Đường mũi',
    title: 'Đầu lưỡi chạm kín lợi trên · Hơi ngân qua mũi',
    velumOpen: true,
    velumLabel: 'Ngạc mềm hạ mở khoang mũi',
    tongueLabel: 'Đầu lưỡi áp kín gờ lợi trên',
    airflowLabel: 'Luồng hơi vàng ấm đi qua mũi',
    tactileCue: 'Đặt nhẹ ngón tay lên cánh mũi thấy rung êm (nnn…)',
    tonguePath: 'M 74 166 Q 118 148 162 114 Q 194 94 218 83 Q 222 106 196 132 Q 158 164 98 176 Z',
    velumPath: 'M 96 64 Q 112 82 116 102',
    contactPoint: { cx: 217, cy: 82 },
    contrastMode: 'L_LATERAL',
  },
  L_LATERAL: {
    mode: 'L_LATERAL',
    shortBadge: 'Âm L · Hai bên lưỡi',
    title: 'Đầu lưỡi bật nhẹ lợi trên · Hơi thoát hai bên lưỡi',
    velumOpen: false,
    velumLabel: 'Ngạc mềm nâng đóng khoang mũi',
    tongueLabel: 'Đầu lưỡi chạm nhẹ rồi bật xuống',
    airflowLabel: 'Luồng hơi xanh mát thoát hai bên lưỡi',
    tactileCue: 'Cánh mũi không rung, hơi mát lướt ra miệng (la-la…)',
    tonguePath: 'M 74 168 Q 124 154 170 124 Q 202 100 218 85 Q 214 114 186 140 Q 148 168 96 178 Z',
    velumPath: 'M 96 64 Q 84 68 72 72',
    contactPoint: { cx: 217, cy: 84 },
    contrastMode: 'N_NASAL',
  },
  TR_RETROFLEX: {
    mode: 'TR_RETROFLEX',
    shortBadge: 'Âm TR · Cong đầu lưỡi',
    title: 'Đầu lưỡi uốn cong về sau gờ lợi cứng',
    velumOpen: false,
    velumLabel: 'Ngạc mềm đóng khoang mũi',
    tongueLabel: 'Đầu lưỡi cong nhẹ lên vòm cứng',
    airflowLabel: 'Luồng hơi bật gọn qua khe vòm cứng',
    tactileCue: 'Tròn nhẹ môi và cuộn nhẹ đầu lưỡi lên trên',
    tonguePath: 'M 74 168 Q 122 146 168 106 Q 188 82 194 75 Q 204 102 182 136 Q 146 168 96 178 Z',
    velumPath: 'M 96 64 Q 84 68 72 72',
    contactPoint: { cx: 193, cy: 74 },
    contrastMode: 'CH_PALATAL',
  },
  CH_PALATAL: {
    mode: 'CH_PALATAL',
    shortBadge: 'Âm CH · Mặt lưỡi phẳng',
    title: 'Mặt lưỡi nâng sát vòm trước · Môi dẹt tự nhiên',
    velumOpen: false,
    velumLabel: 'Ngạc mềm đóng khoang mũi',
    tongueLabel: 'Mặt lưỡi chạm nhẹ vùng lợi trước',
    airflowLabel: 'Luồng hơi bật êm ra kẽ răng trước',
    tactileCue: 'Mỉm nhẹ khóe miệng, không cuộn ngược đầu lưỡi',
    tonguePath: 'M 74 168 Q 126 138 178 96 Q 206 86 224 94 Q 212 122 182 146 Q 146 170 96 178 Z',
    velumPath: 'M 96 64 Q 84 68 72 72',
    contactPoint: { cx: 204, cy: 86 },
    contrastMode: 'TR_RETROFLEX',
  },
  S_FRICATIVE: {
    mode: 'S_FRICATIVE',
    shortBadge: 'Âm S · Xát cong lưỡi',
    title: 'Đầu lưỡi nâng gần gờ lợi sau tạo khe xát ấm',
    velumOpen: false,
    velumLabel: 'Ngạc mềm đóng khoang mũi',
    tongueLabel: 'Đầu lưỡi nâng cao không chạm hẳn',
    airflowLabel: 'Luồng hơi xát trầm qua vòm trước',
    tactileCue: 'Nâng nhẹ đầu lưỡi hướng vòm trước, thổi luồng hơi ấm êm',
    tonguePath: 'M 74 168 Q 124 146 170 110 Q 192 88 200 82 Q 206 108 182 138 Q 146 168 96 178 Z',
    velumPath: 'M 96 64 Q 84 68 72 72',
    contactPoint: { cx: 198, cy: 80 },
    contrastMode: 'X_ALVEOLAR',
  },
  X_ALVEOLAR: {
    mode: 'X_ALVEOLAR',
    shortBadge: 'Âm X · Xát mặt răng',
    title: 'Đầu lưỡi hạ gần mặt sau răng cửa dưới',
    velumOpen: false,
    velumLabel: 'Ngạc mềm đóng khoang mũi',
    tongueLabel: 'Đầu lưỡi hướng nhẹ về răng cửa',
    airflowLabel: 'Luồng hơi xì mảnh qua kẽ răng cửa',
    tactileCue: 'Khóe môi kéo nhẹ sang ngang như mỉm cười',
    tonguePath: 'M 74 168 Q 128 148 182 114 Q 214 102 232 106 Q 216 130 184 150 Q 146 170 96 178 Z',
    velumPath: 'M 96 64 Q 84 68 72 72',
    contactPoint: { cx: 226, cy: 100 },
    contrastMode: 'S_FRICATIVE',
  },
  NG_VELAR: {
    mode: 'NG_VELAR',
    shortBadge: 'Âm NG/NGH · Gốc lưỡi',
    title: 'Gốc lưỡi nâng chạm ngạc mềm · Ngân vang khoang mũi',
    velumOpen: true,
    velumLabel: 'Ngạc mềm hạ chạm gốc lưỡi',
    tongueLabel: 'Gốc lưỡi nâng cao phía trong, đầu lưỡi thả lỏng',
    airflowLabel: 'Luồng hơi ngân sâu qua khoang mũi',
    tactileCue: 'Mở nhẹ miệng, cảm nhận tiếng ngân ấm ở gốc mũi',
    tonguePath: 'M 74 152 Q 108 92 142 96 Q 178 118 222 134 Q 214 154 180 164 Q 136 174 92 176 Z',
    velumPath: 'M 96 64 Q 114 82 122 96',
    contactPoint: { cx: 120, cy: 94 },
    contrastMode: 'L_LATERAL',
  },
  R_APICAL: {
    mode: 'R_APICAL',
    shortBadge: 'Âm R · Rung đầu lưỡi',
    title: 'Đầu lưỡi nâng mềm gần gờ lợi trên · Luồng hơi rung nhẹ',
    velumOpen: false,
    velumLabel: 'Ngạc mềm đóng khoang mũi',
    tongueLabel: 'Đầu lưỡi nâng mềm gần gờ lợi sau',
    airflowLabel: 'Luồng hơi ấm lướt qua đầu lưỡi mềm',
    tactileCue: 'Thả lỏng đầu lưỡi nâng nhẹ gần gờ lợi trên, không gồng cứng',
    tonguePath: 'M 74 168 Q 124 146 172 108 Q 196 86 206 78 Q 210 106 184 138 Q 146 168 96 178 Z',
    velumPath: 'M 96 64 Q 84 68 72 72',
    contactPoint: { cx: 205, cy: 78 },
    contrastMode: 'D_GI_ALVEOLAR',
  },
  D_GI_ALVEOLAR: {
    mode: 'D_GI_ALVEOLAR',
    shortBadge: 'Âm D/GI · Mặt lưỡi êm',
    title: 'Mặt lưỡi hạ êm gần lợi trước và răng cửa dưới',
    velumOpen: false,
    velumLabel: 'Ngạc mềm đóng khoang mũi',
    tongueLabel: 'Mặt lưỡi dàn êm hướng vùng răng cửa',
    airflowLabel: 'Luồng hơi êm lướt qua khe lợi trước',
    tactileCue: 'Mặt lưỡi thả êm gần răng cửa, không cuộn đầu lưỡi lên cao',
    tonguePath: 'M 74 168 Q 128 144 180 106 Q 212 94 230 102 Q 214 128 184 148 Q 146 170 96 178 Z',
    velumPath: 'M 96 64 Q 84 68 72 72',
    contactPoint: { cx: 222, cy: 96 },
    contrastMode: 'R_APICAL',
  },
  CODA_N_ALVEOLAR: {
    mode: 'CODA_N_ALVEOLAR',
    shortBadge: 'Đuôi -N · Khép lợi trên',
    title: 'Cuối tiếng đầu lưỡi khép kín lợi trên · Hơi ngân qua mũi',
    velumOpen: true,
    velumLabel: 'Ngạc mềm hạ mở khoang mũi',
    tongueLabel: 'Đầu lưỡi chạm gọn gờ lợi trên khi khép vần',
    airflowLabel: 'Luồng hơi vàng ấm ngân qua mũi',
    tactileCue: 'Khép vần bằng đầu lưỡi chạm lợi trên, cánh mũi rung nhẹ',
    tonguePath: 'M 74 166 Q 118 148 164 112 Q 196 92 220 82 Q 222 106 196 132 Q 158 164 98 176 Z',
    velumPath: 'M 96 64 Q 112 82 116 102',
    contactPoint: { cx: 218, cy: 82 },
    contrastMode: 'CODA_NG_VELAR',
  },
  CODA_NG_VELAR: {
    mode: 'CODA_NG_VELAR',
    shortBadge: 'Đuôi -NG · Ngân gốc lưỡi',
    title: 'Cuối tiếng gốc lưỡi nâng chạm ngạc mềm · Ngân sâu khoang mũi',
    velumOpen: true,
    velumLabel: 'Ngạc mềm hạ chạm gốc lưỡi',
    tongueLabel: 'Gốc lưỡi nâng khép phía trong, đầu lưỡi nằm thấp',
    airflowLabel: 'Luồng hơi ngân sâu qua khoang mũi',
    tactileCue: 'Thả đầu lưỡi nằm thấp phía dưới, để gốc lưỡi ngân ấm ở sau',
    tonguePath: 'M 74 150 Q 108 90 144 94 Q 180 118 224 136 Q 214 154 180 164 Q 136 174 92 176 Z',
    velumPath: 'M 96 64 Q 114 82 122 96',
    contactPoint: { cx: 122, cy: 94 },
    contrastMode: 'CODA_N_ALVEOLAR',
  },
  CODA_T_ALVEOLAR: {
    mode: 'CODA_T_ALVEOLAR',
    shortBadge: 'Đuôi -T · Chạm gọn lợi',
    title: 'Cuối tiếng đầu lưỡi chạm gọn lợi trên · Ngắt hơi dứt gọn',
    velumOpen: false,
    velumLabel: 'Ngạc mềm đóng kín khoang mũi',
    tongueLabel: 'Đầu lưỡi áp gọn vào gờ lợi trên để ngắt âm',
    airflowLabel: 'Luồng hơi miệng khép gọn tại lợi trên',
    tactileCue: 'Chạm nhanh đầu lưỡi lên lợi trên cuối tiếng, không ngân mũi',
    tonguePath: 'M 74 168 Q 120 148 166 112 Q 198 92 220 82 Q 220 108 194 134 Q 156 166 96 178 Z',
    velumPath: 'M 96 64 Q 84 68 72 72',
    contactPoint: { cx: 218, cy: 82 },
    contrastMode: 'CODA_C_VELAR',
  },
  CODA_C_VELAR: {
    mode: 'CODA_C_VELAR',
    shortBadge: 'Đuôi -C · Khép gốc lưỡi',
    title: 'Cuối tiếng gốc lưỡi khép vào vòm mềm · Dứt hơi phía trong',
    velumOpen: false,
    velumLabel: 'Ngạc mềm đóng kín khoang mũi',
    tongueLabel: 'Gốc lưỡi nâng khép phía trong, đầu lưỡi hạ thấp',
    airflowLabel: 'Luồng hơi miệng dứt gọn tại gốc lưỡi',
    tactileCue: 'Đầu lưỡi giữ thấp sau răng dưới, khép gọn hơi ở gốc lưỡi',
    tonguePath: 'M 74 150 Q 110 86 146 90 Q 182 116 224 136 Q 214 154 180 164 Q 136 174 92 176 Z',
    velumPath: 'M 96 64 Q 84 68 72 72',
    contactPoint: { cx: 132, cy: 86 },
    contrastMode: 'CODA_T_ALVEOLAR',
  },
  CODA_M_BILABIAL: {
    mode: 'CODA_M_BILABIAL',
    shortBadge: 'Đuôi -M · Khép môi ngân mũi',
    title: 'Cuối tiếng hai môi khép chạm nhau · Hơi ngân êm qua mũi',
    velumOpen: true,
    velumLabel: 'Ngạc mềm hạ mở đường ngân mũi',
    tongueLabel: 'Lưỡi thả lỏng tự nhiên, hai môi chạm khép kín',
    airflowLabel: 'Hai môi khép kín · Luồng hơi vàng ngân qua mũi',
    tactileCue: 'Khép mềm hai môi chạm nhau cuối tiếng, cảm nhận mũi rung ấm',
    tonguePath: 'M 74 166 Q 126 146 178 132 Q 210 126 226 128 Q 214 148 182 162 Q 142 172 96 176 Z',
    velumPath: 'M 96 64 Q 112 82 116 102',
    contactPoint: { cx: 260, cy: 109 },
    contrastMode: 'CODA_P_BILABIAL',
    lipsClosed: true,
  },
  CODA_P_BILABIAL: {
    mode: 'CODA_P_BILABIAL',
    shortBadge: 'Đuôi -P · Khép môi dứt gọn',
    title: 'Cuối tiếng hai môi khép chạm nhau · Khoang mũi đóng dứt hơi',
    velumOpen: false,
    velumLabel: 'Ngạc mềm đóng kín khoang mũi',
    tongueLabel: 'Lưỡi thả lỏng tự nhiên, hai môi khép ngắt hơi',
    airflowLabel: 'Hai môi và khoang mũi đều khép để ngắt hơi gọn',
    tactileCue: 'Chạm gọn hai môi cuối tiếng và ngắt hơi ngay, cánh mũi không rung',
    tonguePath: 'M 74 166 Q 126 146 178 132 Q 210 126 226 128 Q 214 148 182 162 Q 142 172 96 176 Z',
    velumPath: 'M 96 64 Q 84 68 72 72',
    contactPoint: { cx: 260, cy: 109 },
    contrastMode: 'CODA_M_BILABIAL',
    lipsClosed: true,
  },
  TONE_HOI_DIP: {
    mode: 'TONE_HOI_DIP',
    shortBadge: 'Thanh Hỏi · Lượn trầm mềm',
    title: 'Đường cao độ hạ trầm mềm rồi nâng nhẹ liền hơi',
    velumOpen: false,
    velumLabel: 'Khoang miệng mở thoáng tự nhiên',
    tongueLabel: 'Cổ họng và lưỡi thả mềm theo đường giọng lượn',
    airflowLabel: 'Luồng hơi đều đặn lượn xuống trầm rồi nâng nhẹ',
    tactileCue: 'Thả mềm cổ họng, lượn giọng xuống trầm rồi nâng nhẹ liền một hơi',
    tonguePath: 'M 74 166 Q 124 144 176 126 Q 208 118 226 122 Q 214 146 182 160 Q 142 172 96 176 Z',
    velumPath: 'M 96 64 Q 84 68 72 72',
    contactPoint: { cx: 88, cy: 150 },
    contrastMode: 'TONE_NGA_GLOTTAL',
    pitchContour: 'HOI_DIP',
  },
  TONE_NGA_GLOTTAL: {
    mode: 'TONE_NGA_GLOTTAL',
    shortBadge: 'Thanh Ngã · Nhấn ngắt vút cao',
    title: 'Đường cao độ có nhịp nhấn khẽ ở giữa rồi vút cao rõ nét',
    velumOpen: false,
    velumLabel: 'Khoang miệng mở sáng ở nửa cuối tiếng',
    tongueLabel: 'Nhịp nhấn thanh quản khẽ rồi nảy cao độ lên trên',
    airflowLabel: 'Luồng hơi có nhịp ngắt nhẹ rồi bật vươn cao',
    tactileCue: 'Nhấn ngắt khẽ ở giữa tiếng rồi bật giọng vút cao tươi sáng ở cuối',
    tonguePath: 'M 74 164 Q 124 140 176 120 Q 208 112 226 116 Q 214 142 182 158 Q 142 172 96 176 Z',
    velumPath: 'M 96 64 Q 84 68 72 72',
    contactPoint: { cx: 88, cy: 146 },
    contrastMode: 'TONE_HOI_DIP',
    pitchContour: 'NGA_GLOTTAL',
  },
};

function extractSyllableCoda(rhyme: string): string {
  const match = rhyme.match(/(ng|nh|ch|n|m|p|t|c)$/u);
  return match?.[1] ?? '';
}

export function inferVocalTractMode(
  targetText?: string | null,
  phonologicalPair?: string | null,
): VocalTractMode {
  const clean = normalizeVietnameseText(targetText ?? '').toLocaleLowerCase('vi-VN');
  const tokens = clean.split(/\s+/).filter(Boolean);
  const pair = (phonologicalPair ?? '').trim().toLocaleLowerCase('vi-VN');

  if (pair === 'tr/ch') {
    const matched = tokens.find(t => {
      const ini = analyzeVietnameseSyllable(t).initial;
      return ini === 'tr' || ini === 'ch';
    });
    if (matched) {
      return analyzeVietnameseSyllable(matched).initial === 'tr' ? 'TR_RETROFLEX' : 'CH_PALATAL';
    }
    return 'TR_RETROFLEX';
  }

  if (pair === 'r/d/gi') {
    const matched = tokens.find(t => {
      const ini = analyzeVietnameseSyllable(t).initial;
      return ini === 'r' || ini === 'd' || ini === 'gi';
    });
    if (matched) {
      return analyzeVietnameseSyllable(matched).initial === 'r' ? 'R_APICAL' : 'D_GI_ALVEOLAR';
    }
    return 'R_APICAL';
  }

  if (pair === 's/x') {
    const matched = tokens.find(t => {
      const ini = analyzeVietnameseSyllable(t).initial;
      return ini === 's' || ini === 'x';
    });
    if (matched) {
      return analyzeVietnameseSyllable(matched).initial === 's' ? 'S_FRICATIVE' : 'X_ALVEOLAR';
    }
    return 'S_FRICATIVE';
  }

  if (pair === 'hỏi/ngã') {
    const matched = tokens.find(t => {
      const tone = analyzeVietnameseSyllable(t).tone;
      return tone === 'hỏi' || tone === 'ngã';
    });
    if (matched) {
      return analyzeVietnameseSyllable(matched).tone === 'ngã' ? 'TONE_NGA_GLOTTAL' : 'TONE_HOI_DIP';
    }
    return 'TONE_HOI_DIP';
  }

  if (pair === 'n/ng') {
    const matched = tokens.find(t => {
      const coda = extractSyllableCoda(analyzeVietnameseSyllable(t).rhyme);
      return coda === 'n' || coda === 'ng';
    });
    if (matched) {
      const coda = extractSyllableCoda(analyzeVietnameseSyllable(matched).rhyme);
      return coda === 'ng' ? 'CODA_NG_VELAR' : 'CODA_N_ALVEOLAR';
    }
    return 'CODA_N_ALVEOLAR';
  }

  if (pair === 't/c') {
    const matched = tokens.find(t => {
      const coda = extractSyllableCoda(analyzeVietnameseSyllable(t).rhyme);
      return coda === 't' || coda === 'c';
    });
    if (matched) {
      const coda = extractSyllableCoda(analyzeVietnameseSyllable(matched).rhyme);
      return coda === 'c' ? 'CODA_C_VELAR' : 'CODA_T_ALVEOLAR';
    }
    return 'CODA_T_ALVEOLAR';
  }

  if (pair === 'm/p') {
    const matched = tokens.find(t => {
      const coda = extractSyllableCoda(analyzeVietnameseSyllable(t).rhyme);
      return coda === 'm' || coda === 'p';
    });
    if (matched) {
      const coda = extractSyllableCoda(analyzeVietnameseSyllable(matched).rhyme);
      return coda === 'p' ? 'CODA_P_BILABIAL' : 'CODA_M_BILABIAL';
    }
    return 'CODA_M_BILABIAL';
  }

  if (pair === 'ng/ngh') {
    return 'NG_VELAR';
  }

  const lnFocus = !pair || pair === 'l/n' ? findLnFocusSyllableIndices(clean) : [];
  const primaryToken = lnFocus.length > 0 ? tokens[lnFocus[0]!] : tokens[0];

  if (primaryToken) {
    const syl = analyzeVietnameseSyllable(primaryToken);
    if (syl.initial === 'n' || syl.initial === 'nh' || syl.initial === 'm') return 'N_NASAL';
    if (syl.initial === 'l') return 'L_LATERAL';
    if (syl.initial === 'tr') return 'TR_RETROFLEX';
    if (syl.initial === 'r') return pair === 'l/n' ? 'L_LATERAL' : 'TR_RETROFLEX';
    if (syl.initial === 'ch' || syl.initial === 'd' || syl.initial === 'gi') return 'CH_PALATAL';
    if (syl.initial === 's') return 'S_FRICATIVE';
    if (syl.initial === 'x') return 'X_ALVEOLAR';
    if (syl.initial === 'ng' || syl.initial === 'ngh') return 'NG_VELAR';
  }

  return clean.startsWith('n') ? 'N_NASAL' : 'L_LATERAL';
}

export function SagittalVocalTractCoach({
  targetText,
  contrastText,
  phonologicalPair,
  isAnimating = false,
  compact = false,
  onPlayTargetSample,
  onPlayContrastSample,
}: {
  targetText?: string | null;
  contrastText?: string | null;
  phonologicalPair?: string | null;
  isAnimating?: boolean;
  compact?: boolean;
  onPlayTargetSample?: () => void;
  onPlayContrastSample?: () => void;
}) {
  const inferredPrimary = useMemo(
    () => inferVocalTractMode(targetText, phonologicalPair),
    [targetText, phonologicalPair],
  );
  const [inspectSide, setInspectSide] = useState<'PRIMARY' | 'CONTRAST'>('PRIMARY');

  useEffect(() => {
    setInspectSide('PRIMARY');
  }, [targetText, phonologicalPair]);

  const activeMode =
    inspectSide === 'PRIMARY'
      ? inferredPrimary
      : VOCAL_TRACT_PRESETS[inferredPrimary].contrastMode;
  const preset = VOCAL_TRACT_PRESETS[activeMode];
  const primaryPreset = VOCAL_TRACT_PRESETS[inferredPrimary];
  const contrastPreset = VOCAL_TRACT_PRESETS[primaryPreset.contrastMode];

  return (
    <div
      className={compact ? 'sagittal-coach sagittal-coach-compact' : 'sagittal-coach'}
      data-testid="sagittal-vocal-tract-coach"
      data-active-mode={preset.mode}
      data-lips-closed={preset.lipsClosed ? 'true' : 'false'}
      data-pitch-contour={preset.pitchContour ?? 'NONE'}
    >
      <div className="sagittal-coach-topbar">
        {!compact ? (
          <span className="sagittal-mode-pill">
            <PopIcon name="sparkles" size={14} />
            <span>{preset.shortBadge}</span>
          </span>
        ) : null}
        <div className="sagittal-toggle-group" role="group" aria-label="Đối chiếu vị trí lưỡi và luồng hơi">
          <button
            type="button"
            className={inspectSide === 'PRIMARY' ? 'sagittal-toggle-btn active' : 'sagittal-toggle-btn'}
            aria-pressed={inspectSide === 'PRIMARY'}
            onClick={() => {
              setInspectSide('PRIMARY');
              onPlayTargetSample?.();
            }}
            data-testid="sagittal.toggle.primary"
          >
            {targetText ? `${primaryPreset.shortBadge.split('·')[0]!.trim()} (${targetText})` : primaryPreset.shortBadge}
          </button>
          <button
            type="button"
            className={inspectSide === 'CONTRAST' ? 'sagittal-toggle-btn active' : 'sagittal-toggle-btn'}
            aria-pressed={inspectSide === 'CONTRAST'}
            onClick={() => {
              setInspectSide('CONTRAST');
              onPlayContrastSample?.();
            }}
            data-testid="sagittal.toggle.contrast"
          >
            {contrastText ? `${contrastPreset.shortBadge.split('·')[0]!.trim()} (${contrastText})` : contrastPreset.shortBadge}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 320 176"
        className={isAnimating ? 'sagittal-svg sagittal-svg-live' : 'sagittal-svg'}
        role="img"
        aria-label={`Mặt cắt dọc khoang miệng và khoang mũi: ${preset.title}`}
      >
        <defs>
          <linearGradient id="sagittalCavityBg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0f172a" />
            <stop offset="1" stopColor="#1e293b" />
          </linearGradient>
          <linearGradient id="sagittalTongueGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fb7185" />
            <stop offset="1" stopColor="#e11d48" />
          </linearGradient>
        </defs>

        <rect x="4" y="4" width="312" height="168" rx="18" fill="url(#sagittalCavityBg)" />

        {/* Nasal Cavity Chamber (Khoang mũi) */}
        <path
          d="M 68 62 Q 112 28 196 30 Q 244 34 266 56 L 246 62 Q 186 52 100 62 Z"
          fill={preset.velumOpen ? 'rgba(250, 204, 21, 0.22)' : 'rgba(148, 163, 184, 0.14)'}
          stroke={preset.velumOpen ? '#facc15' : 'rgba(148, 163, 184, 0.42)'}
          strokeWidth="2"
        />
        <text x="164" y="20" fill="#e2e8f0" fontSize="12.5" fontWeight="700" textAnchor="middle">
          {preset.velumOpen ? 'Khoang mũi MỞ (rung nhẹ)' : 'Khoang mũi ĐÓNG'}
        </text>

        {/* Hard Palate & Alveolar Ridge (Vòm cứng & Gờ lợi trên) */}
        <path
          d="M 96 64 Q 158 56 208 72 Q 224 78 232 88"
          fill="none"
          stroke="#cbd5e1"
          strokeWidth="5.5"
          strokeLinecap="round"
        />
        {/* Upper & Lower Incisors + Lips (Bilabial seal for -M / -P) */}
        <rect x="231" y="84" width="8" height="15" rx="3" fill="#f8fafc" />
        <rect x="230" y="122" width="8" height="14" rx="3" fill="#f8fafc" />
        {preset.lipsClosed ? (
          <g data-testid="sagittal.bilabial-seal">
            <path
              d="M 238 82 Q 258 90 260 109"
              fill="none"
              stroke="#fda4af"
              strokeWidth="5.5"
              strokeLinecap="round"
            />
            <path
              d="M 237 135 Q 258 128 260 109"
              fill="none"
              stroke="#fda4af"
              strokeWidth="5.5"
              strokeLinecap="round"
            />
            <line
              x1="252"
              y1="109"
              x2="265"
              y2="109"
              stroke="#fef08a"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </g>
        ) : (
          <g>
            <path
              d="M 238 80 Q 256 84 258 95"
              fill="none"
              stroke="#fda4af"
              strokeWidth="5"
              strokeLinecap="round"
            />
            <path
              d="M 237 137 Q 255 134 257 123"
              fill="none"
              stroke="#fda4af"
              strokeWidth="5"
              strokeLinecap="round"
            />
          </g>
        )}

        {/* Dynamic Velum Gate (Ngạc mềm đóng/mở đường mũi) */}
        <path
          d={preset.velumPath}
          fill="none"
          stroke={preset.velumOpen ? '#fde047' : '#94a3b8'}
          strokeWidth="6"
          strokeLinecap="round"
        />

        {/* Dynamic Tongue Body & Tip (Thân lưỡi & Đầu lưỡi) */}
        <path
          d={preset.tonguePath}
          fill="url(#sagittalTongueGrad)"
          stroke="#fecdd3"
          strokeWidth="2"
        />
        <text x="148" y="149" fill="#fff1f2" fontSize="13" fontWeight="800" textAnchor="middle">
          Lưỡi
        </text>

        {/* Golden Articulation Contact Target */}
        <circle
          cx={preset.contactPoint.cx}
          cy={preset.contactPoint.cy}
          r="7"
          fill="#fde047"
          stroke="#78350f"
          strokeWidth="2"
        />

        {/* Airflow Stream & F0 Pitch Curve Guide */}
        {preset.velumOpen ? (
          <g>
            <path
              d="M 80 128 Q 88 82 138 56 Q 198 50 278 55"
              fill="none"
              stroke="#fde047"
              strokeWidth="3.2"
              strokeDasharray="6 6"
              className="sagittal-airflow-dash"
            />
            <circle cx="272" cy="54" r="9" fill="none" stroke="#fde047" strokeWidth="1.8" strokeOpacity="0.85" />
            <circle cx="272" cy="54" r="15" fill="none" stroke="#fde047" strokeWidth="1.3" strokeOpacity="0.5" />
          </g>
        ) : preset.pitchContour === 'HOI_DIP' ? (
          <g data-testid="sagittal.pitch-guide.hoi">
            <path
              d="M 148 92 C 176 98, 194 126, 222 124 C 246 122, 268 106, 294 94"
              fill="none"
              stroke="#38bdf8"
              strokeWidth="3.6"
              strokeLinecap="round"
            />
            <circle cx="148" cy="92" r="4" fill="#38bdf8" />
            <circle cx="216" cy="123" r="4" fill="#6ee7b7" />
            <circle cx="294" cy="94" r="4.5" fill="#fde047" />
            <text x="272" y="76" fill="#bae6fd" fontSize="10.5" fontWeight="700" textAnchor="middle">
              Lượn trầm mềm
            </text>
          </g>
        ) : preset.pitchContour === 'NGA_GLOTTAL' ? (
          <g data-testid="sagittal.pitch-guide.nga">
            <path
              d="M 148 106 Q 178 114 202 116"
              fill="none"
              stroke="#facc15"
              strokeWidth="3.4"
              strokeLinecap="round"
            />
            <line x1="208" y1="106" x2="208" y2="124" stroke="#fb7185" strokeWidth="2.6" strokeLinecap="round" />
            <line x1="214" y1="104" x2="214" y2="122" stroke="#fb7185" strokeWidth="2.6" strokeLinecap="round" />
            <path
              d="M 220 112 Q 254 80 294 64"
              fill="none"
              stroke="#fde047"
              strokeWidth="3.8"
              strokeLinecap="round"
            />
            <circle cx="294" cy="64" r="4.8" fill="#fde047" />
            <text x="268" y="54" fill="#fef08a" fontSize="10.5" fontWeight="700" textAnchor="middle">
              Nhấn ngắt · vút cao
            </text>
          </g>
        ) : preset.lipsClosed ? (
          <g>
            <path
              d="M 88 132 Q 150 108 248 109"
              fill="none"
              stroke="#38bdf8"
              strokeWidth="3.2"
              strokeDasharray="6 5"
            />
          </g>
        ) : (
          <g>
            <path
              d="M 88 132 Q 146 106 206 104 Q 246 106 292 108"
              fill="none"
              stroke="#38bdf8"
              strokeWidth="3.4"
              strokeDasharray="7 5"
              className="sagittal-airflow-dash"
            />
            <path
              d="M 176 116 Q 226 116 288 118"
              fill="none"
              stroke="#6ee7b7"
              strokeWidth="2.4"
              strokeDasharray="5 5"
              className="sagittal-airflow-dash"
            />
          </g>
        )}
      </svg>

      <p className="sagittal-coach-caption">
        {compact ? (
          preset.tactileCue
        ) : (
          <>
            <strong>{preset.title}:</strong> {preset.tactileCue}
          </>
        )}
      </p>
    </div>
  );
}
