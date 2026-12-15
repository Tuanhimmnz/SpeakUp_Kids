import {
  analyzeVietnameseSyllable,
  findLnFocusSyllableIndices,
  normalizeVietnameseText,
} from '@speakup/contracts';

export type VocalTractMode =
  | 'N_NASAL' | 'L_LATERAL' | 'TR_RETROFLEX' | 'CH_PALATAL' | 'S_FRICATIVE' | 'X_ALVEOLAR'
  | 'NG_VELAR' | 'K_VELAR_STOP' | 'KW_LABIOVELAR' | 'R_APICAL' | 'D_GI_ALVEOLAR'
  | 'CODA_N_ALVEOLAR' | 'CODA_NG_VELAR' | 'CODA_T_ALVEOLAR' | 'CODA_C_VELAR'
  | 'CODA_M_BILABIAL' | 'CODA_P_BILABIAL' | 'TONE_HOI_DIP' | 'TONE_NGA_GLOTTAL';

export interface VocalTractPreset {
  readonly mode: VocalTractMode;
  readonly shortBadge: string;
  readonly title: string;
  readonly velumOpen: boolean;
  readonly velumLabel: string;
  readonly tongueLabel: string;
  readonly airflowLabel: string;
  readonly tactileCue: string;
  readonly tonguePath: string;
  readonly velumPath: string;
  readonly contactPoint: { readonly cx: number; readonly cy: number };
  readonly contrastMode: VocalTractMode;
  readonly lipsClosed?: boolean;
  readonly lipsRounded?: boolean;
  readonly pitchContour?: 'HOI_DIP' | 'NGA_GLOTTAL';
}

const VC = 'M 96 64 Q 84 68 72 72';
const VO_ALV = 'M 96 64 Q 112 82 116 102';
const VO_VEL = 'M 96 64 Q 114 82 122 96';

export const VOCAL_TRACT_PRESETS: Readonly<Record<VocalTractMode, VocalTractPreset>> = {
  N_NASAL: {
    mode: 'N_NASAL', shortBadge: 'Âm N · Đường mũi', title: 'Đầu lưỡi chạm kín lợi trên · Hơi ngân qua mũi',
    velumOpen: true, velumLabel: 'Ngạc mềm hạ mở khoang mũi', tongueLabel: 'Đầu lưỡi áp kín gờ lợi trên',
    airflowLabel: 'Luồng hơi vàng ấm đi qua mũi', tactileCue: 'Đặt nhẹ ngón tay lên cánh mũi thấy rung êm (nnn…)',
    tonguePath: 'M 74 166 Q 118 148 162 114 Q 194 94 218 83 Q 222 106 196 132 Q 158 164 98 176 Z',
    velumPath: VO_ALV, contactPoint: { cx: 217, cy: 82 }, contrastMode: 'L_LATERAL',
  },
  L_LATERAL: {
    mode: 'L_LATERAL', shortBadge: 'Âm L · Hai bên lưỡi', title: 'Đầu lưỡi bật nhẹ lợi trên · Hơi thoát hai bên lưỡi',
    velumOpen: false, velumLabel: 'Ngạc mềm nâng đóng khoang mũi', tongueLabel: 'Đầu lưỡi chạm nhẹ rồi bật xuống',
    airflowLabel: 'Luồng hơi xanh mát thoát hai bên lưỡi', tactileCue: 'Cánh mũi không rung, hơi mát lướt ra miệng (la-la…)',
    tonguePath: 'M 74 168 Q 124 154 170 124 Q 202 100 218 85 Q 214 114 186 140 Q 148 168 96 178 Z',
    velumPath: VC, contactPoint: { cx: 217, cy: 84 }, contrastMode: 'N_NASAL',
  },
  TR_RETROFLEX: {
    mode: 'TR_RETROFLEX', shortBadge: 'Âm TR · Cong đầu lưỡi', title: 'Đầu lưỡi uốn cong về sau gờ lợi cứng',
    velumOpen: false, velumLabel: 'Ngạc mềm đóng khoang mũi', tongueLabel: 'Đầu lưỡi cong nhẹ lên vòm cứng',
    airflowLabel: 'Luồng hơi bật gọn qua khe vòm cứng', tactileCue: 'Tròn nhẹ môi và cuộn nhẹ đầu lưỡi lên trên',
    tonguePath: 'M 74 168 Q 122 146 168 106 Q 188 82 194 75 Q 204 102 182 136 Q 146 168 96 178 Z',
    velumPath: VC, contactPoint: { cx: 193, cy: 74 }, contrastMode: 'CH_PALATAL',
  },
  CH_PALATAL: {
    mode: 'CH_PALATAL', shortBadge: 'Âm CH · Mặt lưỡi phẳng', title: 'Mặt lưỡi nâng sát vòm trước · Môi dẹt tự nhiên',
    velumOpen: false, velumLabel: 'Ngạc mềm đóng khoang mũi', tongueLabel: 'Mặt lưỡi chạm nhẹ vùng lợi trước',
    airflowLabel: 'Luồng hơi bật êm ra kẽ răng trước', tactileCue: 'Mỉm nhẹ khóe miệng, không cuộn ngược đầu lưỡi',
    tonguePath: 'M 74 168 Q 126 138 178 96 Q 206 86 224 94 Q 212 122 182 146 Q 146 170 96 178 Z',
    velumPath: VC, contactPoint: { cx: 204, cy: 86 }, contrastMode: 'TR_RETROFLEX',
  },
  S_FRICATIVE: {
    mode: 'S_FRICATIVE', shortBadge: 'Âm S · Xát cong lưỡi', title: 'Đầu lưỡi nâng gần gờ lợi sau tạo khe xát ấm',
    velumOpen: false, velumLabel: 'Ngạc mềm đóng khoang mũi', tongueLabel: 'Đầu lưỡi nâng cao không chạm hẳn',
    airflowLabel: 'Luồng hơi xát trầm qua vòm trước', tactileCue: 'Nâng nhẹ đầu lưỡi hướng vòm trước, thổi luồng hơi ấm êm',
    tonguePath: 'M 74 168 Q 124 146 170 110 Q 192 88 200 82 Q 206 108 182 138 Q 146 168 96 178 Z',
    velumPath: VC, contactPoint: { cx: 198, cy: 80 }, contrastMode: 'X_ALVEOLAR',
  },
  X_ALVEOLAR: {
    mode: 'X_ALVEOLAR', shortBadge: 'Âm X · Xát mặt răng', title: 'Đầu lưỡi hạ gần mặt sau răng cửa dưới',
    velumOpen: false, velumLabel: 'Ngạc mềm đóng khoang mũi', tongueLabel: 'Đầu lưỡi hướng nhẹ về răng cửa',
    airflowLabel: 'Luồng hơi xì mảnh qua kẽ răng cửa', tactileCue: 'Khóe môi kéo nhẹ sang ngang như mỉm cười',
    tonguePath: 'M 74 168 Q 128 148 182 114 Q 214 102 232 106 Q 216 130 184 150 Q 146 170 96 178 Z',
    velumPath: VC, contactPoint: { cx: 226, cy: 100 }, contrastMode: 'S_FRICATIVE',
  },
  NG_VELAR: {
    mode: 'NG_VELAR', shortBadge: 'Âm NG/NGH · Gốc lưỡi', title: 'Gốc lưỡi nâng chạm ngạc mềm · Ngân vang khoang mũi',
    velumOpen: true, velumLabel: 'Ngạc mềm hạ chạm gốc lưỡi', tongueLabel: 'Gốc lưỡi nâng cao phía trong, đầu lưỡi thả lỏng',
    airflowLabel: 'Luồng hơi ngân sâu qua khoang mũi', tactileCue: 'Mở nhẹ miệng, cảm nhận tiếng ngân ấm ở gốc mũi',
    tonguePath: 'M 74 152 Q 108 92 142 96 Q 178 118 222 134 Q 214 154 180 164 Q 136 174 92 176 Z',
    velumPath: VO_VEL, contactPoint: { cx: 120, cy: 94 }, contrastMode: 'L_LATERAL',
  },
  K_VELAR_STOP: {
    mode: 'K_VELAR_STOP', shortBadge: 'Âm C/K · Bật gốc lưỡi', title: 'Gốc lưỡi nâng chạm ngạc mềm rồi bật gọn · Môi mở tự nhiên',
    velumOpen: false, velumLabel: 'Ngạc mềm đóng kín khoang mũi', tongueLabel: 'Gốc lưỡi khép ngạc mềm rồi bật hơi gọn',
    airflowLabel: 'Luồng hơi miệng bật gọn từ gốc lưỡi', tactileCue: 'Đầu lưỡi giữ thấp sau răng dưới, bật gọn hơi từ gốc lưỡi (cá, kê…)',
    tonguePath: 'M 74 150 Q 110 86 146 90 Q 182 116 224 136 Q 214 154 180 164 Q 136 174 92 176 Z',
    velumPath: VC, contactPoint: { cx: 132, cy: 86 }, contrastMode: 'KW_LABIOVELAR',
  },
  KW_LABIOVELAR: {
    mode: 'KW_LABIOVELAR', shortBadge: 'Âm QU · Gốc lưỡi tròn môi', title: 'Gốc lưỡi bật gọn kết hợp hai môi chu tròn mở ra',
    velumOpen: false, velumLabel: 'Ngạc mềm đóng kín khoang mũi', tongueLabel: 'Gốc lưỡi chạm ngạc mềm cùng hai môi chu tròn',
    airflowLabel: 'Luồng hơi bật qua gốc lưỡi và khe môi tròn', tactileCue: 'Chu tròn nhẹ hai môi ngay khi bật âm gốc lưỡi rồi mở theo nguyên âm (quả, quê…)',
    tonguePath: 'M 74 150 Q 112 88 148 92 Q 184 118 226 134 Q 214 154 180 164 Q 136 174 92 176 Z',
    velumPath: VC, contactPoint: { cx: 134, cy: 88 }, contrastMode: 'K_VELAR_STOP', lipsRounded: true,
  },
  R_APICAL: {
    mode: 'R_APICAL', shortBadge: 'Âm R · Rung đầu lưỡi', title: 'Đầu lưỡi nâng mềm gần gờ lợi trên · Luồng hơi rung nhẹ',
    velumOpen: false, velumLabel: 'Ngạc mềm đóng khoang mũi', tongueLabel: 'Đầu lưỡi nâng mềm gần gờ lợi sau',
    airflowLabel: 'Luồng hơi ấm lướt qua đầu lưỡi mềm', tactileCue: 'Thả lỏng đầu lưỡi nâng nhẹ gần gờ lợi trên, không gồng cứng',
    tonguePath: 'M 74 168 Q 124 146 172 108 Q 196 86 206 78 Q 210 106 184 138 Q 146 168 96 178 Z',
    velumPath: VC, contactPoint: { cx: 205, cy: 78 }, contrastMode: 'D_GI_ALVEOLAR',
  },
  D_GI_ALVEOLAR: {
    mode: 'D_GI_ALVEOLAR', shortBadge: 'Âm D/GI · Mặt lưỡi êm', title: 'Mặt lưỡi hạ êm gần lợi trước và răng cửa dưới',
    velumOpen: false, velumLabel: 'Ngạc mềm đóng khoang mũi', tongueLabel: 'Mặt lưỡi dàn êm hướng vùng răng cửa',
    airflowLabel: 'Luồng hơi êm lướt qua khe lợi trước', tactileCue: 'Mặt lưỡi thả êm gần răng cửa, không cuộn đầu lưỡi lên cao',
    tonguePath: 'M 74 168 Q 128 144 180 106 Q 212 94 230 102 Q 214 128 184 148 Q 146 170 96 178 Z',
    velumPath: VC, contactPoint: { cx: 222, cy: 96 }, contrastMode: 'R_APICAL',
  },
  CODA_N_ALVEOLAR: {
    mode: 'CODA_N_ALVEOLAR', shortBadge: 'Đuôi -N · Khép lợi trên', title: 'Cuối tiếng đầu lưỡi khép kín lợi trên · Hơi ngân qua mũi',
    velumOpen: true, velumLabel: 'Ngạc mềm hạ mở khoang mũi', tongueLabel: 'Đầu lưỡi chạm gọn gờ lợi trên khi khép vần',
    airflowLabel: 'Luồng hơi vàng ấm ngân qua mũi', tactileCue: 'Khép vần bằng đầu lưỡi chạm lợi trên, cánh mũi rung nhẹ',
    tonguePath: 'M 74 166 Q 118 148 164 112 Q 196 92 220 82 Q 222 106 196 132 Q 158 164 98 176 Z',
    velumPath: VO_ALV, contactPoint: { cx: 218, cy: 82 }, contrastMode: 'CODA_NG_VELAR',
  },
  CODA_NG_VELAR: {
    mode: 'CODA_NG_VELAR', shortBadge: 'Đuôi -NG · Ngân gốc lưỡi', title: 'Cuối tiếng gốc lưỡi nâng chạm ngạc mềm · Ngân sâu khoang mũi',
    velumOpen: true, velumLabel: 'Ngạc mềm hạ chạm gốc lưỡi', tongueLabel: 'Gốc lưỡi nâng khép phía trong, đầu lưỡi nằm thấp',
    airflowLabel: 'Luồng hơi ngân sâu qua khoang mũi', tactileCue: 'Thả đầu lưỡi nằm thấp phía dưới, để gốc lưỡi ngân ấm ở sau',
    tonguePath: 'M 74 150 Q 108 90 144 94 Q 180 118 224 136 Q 214 154 180 164 Q 136 174 92 176 Z',
    velumPath: VO_VEL, contactPoint: { cx: 122, cy: 94 }, contrastMode: 'CODA_N_ALVEOLAR',
  },
  CODA_T_ALVEOLAR: {
    mode: 'CODA_T_ALVEOLAR', shortBadge: 'Đuôi -T · Chạm gọn lợi', title: 'Cuối tiếng đầu lưỡi chạm gọn lợi trên · Ngắt hơi dứt gọn',
    velumOpen: false, velumLabel: 'Ngạc mềm đóng kín khoang mũi', tongueLabel: 'Đầu lưỡi áp gọn vào gờ lợi trên để ngắt âm',
    airflowLabel: 'Luồng hơi miệng khép gọn tại lợi trên', tactileCue: 'Chạm nhanh đầu lưỡi lên lợi trên cuối tiếng, không ngân mũi',
    tonguePath: 'M 74 168 Q 120 148 166 112 Q 198 92 220 82 Q 220 108 194 134 Q 156 166 96 178 Z',
    velumPath: VC, contactPoint: { cx: 218, cy: 82 }, contrastMode: 'CODA_C_VELAR',
  },
  CODA_C_VELAR: {
    mode: 'CODA_C_VELAR', shortBadge: 'Đuôi -C · Khép gốc lưỡi', title: 'Cuối tiếng gốc lưỡi khép vào vòm mềm · Dứt hơi phía trong',
    velumOpen: false, velumLabel: 'Ngạc mềm đóng kín khoang mũi', tongueLabel: 'Gốc lưỡi nâng khép phía trong, đầu lưỡi hạ thấp',
    airflowLabel: 'Luồng hơi miệng dứt gọn tại gốc lưỡi', tactileCue: 'Đầu lưỡi giữ thấp sau răng dưới, khép gọn hơi ở gốc lưỡi',
    tonguePath: 'M 74 150 Q 110 86 146 90 Q 182 116 224 136 Q 214 154 180 164 Q 136 174 92 176 Z',
    velumPath: VC, contactPoint: { cx: 132, cy: 86 }, contrastMode: 'CODA_T_ALVEOLAR',
  },
  CODA_M_BILABIAL: {
    mode: 'CODA_M_BILABIAL', shortBadge: 'Đuôi -M · Khép môi ngân mũi', title: 'Cuối tiếng hai môi khép chạm nhau · Hơi ngân êm qua mũi',
    velumOpen: true, velumLabel: 'Ngạc mềm hạ mở đường ngân mũi', tongueLabel: 'Lưỡi thả lỏng tự nhiên, hai môi chạm khép kín',
    airflowLabel: 'Hai môi khép kín · Luồng hơi vàng ngân qua mũi', tactileCue: 'Khép mềm hai môi chạm nhau cuối tiếng, cảm nhận mũi rung ấm',
    tonguePath: 'M 74 166 Q 126 146 178 132 Q 210 126 226 128 Q 214 148 182 162 Q 142 172 96 176 Z',
    velumPath: VO_ALV, contactPoint: { cx: 260, cy: 109 }, contrastMode: 'CODA_P_BILABIAL', lipsClosed: true,
  },
  CODA_P_BILABIAL: {
    mode: 'CODA_P_BILABIAL', shortBadge: 'Đuôi -P · Khép môi dứt gọn', title: 'Cuối tiếng hai môi khép chạm nhau · Khoang mũi đóng dứt hơi',
    velumOpen: false, velumLabel: 'Ngạc mềm đóng kín khoang mũi', tongueLabel: 'Lưỡi thả lỏng tự nhiên, hai môi khép ngắt hơi',
    airflowLabel: 'Hai môi và khoang mũi đều khép để ngắt hơi gọn', tactileCue: 'Chạm gọn hai môi cuối tiếng và ngắt hơi ngay, cánh mũi không rung',
    tonguePath: 'M 74 166 Q 126 146 178 132 Q 210 126 226 128 Q 214 148 182 162 Q 142 172 96 176 Z',
    velumPath: VC, contactPoint: { cx: 260, cy: 109 }, contrastMode: 'CODA_M_BILABIAL', lipsClosed: true,
  },
  TONE_HOI_DIP: {
    mode: 'TONE_HOI_DIP', shortBadge: 'Thanh Hỏi · Lượn trầm mềm', title: 'Đường cao độ hạ trầm mềm rồi nâng nhẹ liền hơi',
    velumOpen: false, velumLabel: 'Khoang miệng mở thoáng tự nhiên', tongueLabel: 'Cổ họng và lưỡi thả mềm theo đường giọng lượn',
    airflowLabel: 'Luồng hơi đều đặn lượn xuống trầm rồi nâng nhẹ', tactileCue: 'Thả mềm cổ họng, lượn giọng xuống trầm rồi nâng nhẹ liền một hơi',
    tonguePath: 'M 74 166 Q 124 144 176 126 Q 208 118 226 122 Q 214 146 182 160 Q 142 172 96 176 Z',
    velumPath: VC, contactPoint: { cx: 88, cy: 150 }, contrastMode: 'TONE_NGA_GLOTTAL', pitchContour: 'HOI_DIP',
  },
  TONE_NGA_GLOTTAL: {
    mode: 'TONE_NGA_GLOTTAL', shortBadge: 'Thanh Ngã · Nhấn ngắt vút cao', title: 'Đường cao độ có nhịp nhấn khẽ ở giữa rồi vút cao rõ nét',
    velumOpen: false, velumLabel: 'Khoang miệng mở sáng ở nửa cuối tiếng', tongueLabel: 'Nhịp nhấn thanh quản khẽ rồi nảy cao độ lên trên',
    airflowLabel: 'Luồng hơi có nhịp ngắt nhẹ rồi bật vươn cao', tactileCue: 'Nhấn ngắt khẽ ở giữa tiếng rồi bật giọng vút cao tươi sáng ở cuối',
    tonguePath: 'M 74 164 Q 124 140 176 120 Q 208 112 226 116 Q 214 142 182 158 Q 142 172 96 176 Z',
    velumPath: VC, contactPoint: { cx: 88, cy: 146 }, contrastMode: 'TONE_HOI_DIP', pitchContour: 'NGA_GLOTTAL',
  },
};

const codaOf = (t: string) => analyzeVietnameseSyllable(t).rhyme.match(/(ng|nh|ch|n|m|p|t|c)$/u)?.[1] ?? '';

export function inferVocalTractMode(targetText?: string | null, phonologicalPair?: string | null): VocalTractMode {
  const clean = normalizeVietnameseText(targetText ?? '').toLocaleLowerCase('vi-VN');
  const tokens = clean.split(/\s+/).filter(Boolean);
  const pair = (phonologicalPair ?? '').trim().toLocaleLowerCase('vi-VN').replace(/^-/, '').replace(/\/-/g, '/');
  if (pair === 'tr/ch') return tokens.some(t => analyzeVietnameseSyllable(t).initial === 'ch') && !tokens.some(t => analyzeVietnameseSyllable(t).initial === 'tr') ? 'CH_PALATAL' : (tokens.find(t => ['tr', 'ch'].includes(analyzeVietnameseSyllable(t).initial)) && analyzeVietnameseSyllable(tokens.find(t => ['tr', 'ch'].includes(analyzeVietnameseSyllable(t).initial))!).initial === 'ch' ? 'CH_PALATAL' : 'TR_RETROFLEX');
  if (pair === 'r/d/gi') { const h = tokens.find(t => ['r', 'd', 'gi'].includes(analyzeVietnameseSyllable(t).initial)); return h && analyzeVietnameseSyllable(h).initial !== 'r' ? 'D_GI_ALVEOLAR' : 'R_APICAL'; }
  if (pair === 's/x') { const h = tokens.find(t => ['s', 'x'].includes(analyzeVietnameseSyllable(t).initial)); return h && analyzeVietnameseSyllable(h).initial === 'x' ? 'X_ALVEOLAR' : 'S_FRICATIVE'; }
  if (pair === 'hỏi/ngã') { const h = tokens.find(t => ['hỏi', 'ngã'].includes(analyzeVietnameseSyllable(t).tone)); return h && analyzeVietnameseSyllable(h).tone === 'ngã' ? 'TONE_NGA_GLOTTAL' : 'TONE_HOI_DIP'; }
  if (pair === 'n/ng') { const h = tokens.find(t => ['n', 'ng'].includes(codaOf(t))); return h && codaOf(h) === 'ng' ? 'CODA_NG_VELAR' : 'CODA_N_ALVEOLAR'; }
  if (pair === 't/c') { const h = tokens.find(t => ['t', 'c'].includes(codaOf(t))); return h && codaOf(h) === 'c' ? 'CODA_C_VELAR' : 'CODA_T_ALVEOLAR'; }
  if (pair === 'm/p') { const h = tokens.find(t => ['m', 'p'].includes(codaOf(t))); return h && codaOf(h) === 'p' ? 'CODA_P_BILABIAL' : 'CODA_M_BILABIAL'; }
  if (pair === 'ng/ngh') return 'NG_VELAR';
  if (pair === 'c/k/q' || pair === 'c/k/qu') {
    const h = tokens.find(t => ['c', 'k', 'qu'].includes(analyzeVietnameseSyllable(t).initial) || t.startsWith('qu'));
    return h && (analyzeVietnameseSyllable(h).initial === 'qu' || h.startsWith('qu')) ? 'KW_LABIOVELAR' : 'K_VELAR_STOP';
  }
  const lnFocus = !pair || pair === 'l/n' ? findLnFocusSyllableIndices(clean) : [];
  const primaryToken = lnFocus.length > 0 ? tokens[lnFocus[0]!] : tokens[0];
  if (primaryToken) {
    const ini = analyzeVietnameseSyllable(primaryToken).initial;
    if (ini === 'n' || ini === 'nh' || ini === 'm') return 'N_NASAL';
    if (ini === 'l') return 'L_LATERAL';
    if (ini === 'tr') return 'TR_RETROFLEX';
    if (ini === 'r') return pair === 'l/n' ? 'L_LATERAL' : 'TR_RETROFLEX';
    if (ini === 'ch' || ini === 'd' || ini === 'gi') return 'CH_PALATAL';
    if (ini === 's') return 'S_FRICATIVE';
    if (ini === 'x') return 'X_ALVEOLAR';
    if (ini === 'ng' || ini === 'ngh') return 'NG_VELAR';
    if (ini === 'qu' || primaryToken.startsWith('qu')) return 'KW_LABIOVELAR';
    if (ini === 'c' || ini === 'k') return 'K_VELAR_STOP';
  }
  return clean.startsWith('n') ? 'N_NASAL' : 'L_LATERAL';
}
