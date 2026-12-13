import type { LearnerProfileType } from '@speakup/contracts';

export type StudioTopGroupKey = 'l_n' | 's_x' | 'tr_ch' | 'final_coda' | 'tone';
export type StudioCategory6Key =
  | 'l_n'
  | 's_x'
  | 'tr_ch'
  | 'final_coda'
  | 'tone_hoi_nga_nang'
  | 'tone_sac_huyen';
export type StudioCanonicalPairGroup = 'l/n' | 's/x' | 'tr/ch' | 'final_coda' | 'tone';
export type StudioFocusUnit = 'initial' | 'rime' | 'tone';

export interface StudioWordPairItem {
  readonly index: number;
  readonly id: string;
  readonly group: StudioTopGroupKey;
  readonly category6: StudioCategory6Key;
  readonly pairGroup: StudioCanonicalPairGroup;
  readonly subgroup: string;
  readonly focusUnit: StudioFocusUnit;
  readonly target: string;
  readonly foil: string;
  readonly expectedUnit: string;
  readonly foilUnit: string;
  readonly articulatoryHint: string;
  readonly learnerProfiles: readonly LearnerProfileType[];
}

type RawPairTuple = readonly [
  id: string,
  group: StudioTopGroupKey,
  subgroup: string,
  focusUnit: StudioFocusUnit,
  target: string,
  foil: string,
  expectedUnit: string,
  foilUnit: string,
  articulatoryHint: string,
  profileScope: 'NORTH' | 'BOTH',
];

const RAW_WORD_PAIRS_V1: readonly RawPairTuple[] = [
  ['wp-001', 'l_n', 'n_vs_l', 'initial', 'nón', 'lón', 'n', 'l', "Khép đầu lưỡi chạm lợi trên để hơi ngân qua mũi cho âm 'n' trong 'nón'.", 'NORTH'],
  ['wp-002', 'l_n', 'l_vs_n', 'initial', 'lá', 'ná', 'l', 'n', "Chạm nhẹ đầu lưỡi lên lợi trên rồi bật xuống cho âm 'l' trong 'lá'.", 'NORTH'],
  ['wp-003', 'l_n', 'n_vs_l', 'initial', 'nồi', 'lồi', 'n', 'l', "Giữ đầu lưỡi áp lợi trên để âm mũi 'n' ngân rõ trong 'nồi'.", 'NORTH'],
  ['wp-004', 'l_n', 'l_vs_n', 'initial', 'lúa', 'núa', 'l', 'n', "Bật nhẹ đầu lưỡi khỏi lợi trên cho âm bên 'l' trong 'lúa'.", 'NORTH'],
  ['wp-005', 'l_n', 'n_vs_l', 'initial', 'năm', 'lăm', 'n', 'l', "Đẩy luồng hơi ngân qua mũi khi đọc âm 'n' trong 'năm'.", 'NORTH'],
  ['wp-006', 'l_n', 'n_vs_l', 'initial', 'na', 'la', 'n', 'l', "Khép đầu lưỡi ở lợi trên và ngân mũi cho tiếng 'na'.", 'NORTH'],
  ['wp-007', 'l_n', 'n_vs_l', 'initial', 'no', 'lo', 'n', 'l', "Ngân nhẹ qua mũi ở âm đầu 'n' cho tiếng 'no', không bật lưỡi sang bên như 'lo'.", 'NORTH'],
  ['wp-008', 'l_n', 'n_vs_l', 'initial', 'nửa', 'lửa', 'n', 'l', "Giữ luồng hơi qua mũi cho âm 'n' trong 'nửa', phân biệt với 'lửa'.", 'NORTH'],
  ['wp-009', 'l_n', 'l_vs_n', 'initial', 'lửa', 'nửa', 'l', 'n', "Bật đầu lưỡi gọn không qua mũi cho âm 'l' trong 'lửa'.", 'NORTH'],
  ['wp-010', 'l_n', 'n_vs_l', 'initial', 'nàng', 'làng', 'n', 'l', "Ngân âm mũi đầu lưỡi 'n' trong 'nàng', phân biệt với 'làng'.", 'NORTH'],
  ['wp-011', 'l_n', 'l_vs_n', 'initial', 'làng', 'nàng', 'l', 'n', "Chạm đầu lưỡi vào lợi trên rồi hạ nhanh cho âm 'l' trong 'làng'.", 'NORTH'],
  ['wp-012', 'l_n', 'n_vs_l', 'initial', 'nên', 'lên', 'n', 'l', "Ngân mũi rõ ở âm đầu 'n' của tiếng 'nên'.", 'NORTH'],
  ['wp-013', 'l_n', 'l_vs_n', 'initial', 'lên', 'nên', 'l', 'n', "Bật nhẹ đầu lưỡi cho âm 'l' của tiếng 'lên', không đẩy hơi lên mũi.", 'NORTH'],
  ['wp-014', 'l_n', 'n_vs_l', 'initial', 'nông', 'lông', 'n', 'l', "Ngân nhẹ qua mũi ở đầu tiếng 'nông'.", 'NORTH'],
  ['wp-015', 'l_n', 'l_vs_n', 'initial', 'lông', 'nông', 'l', 'n', "Bật đầu lưỡi dứt khoát cho âm 'l' ở đầu tiếng 'lông'.", 'NORTH'],
  ['wp-016', 'l_n', 'n_vs_l', 'initial', 'nạc', 'lạc', 'n', 'l', "Giữ hơi ngân mũi đầu tiếng 'nạc', phân biệt với củ 'lạc'.", 'NORTH'],
  ['wp-017', 'l_n', 'l_vs_n', 'initial', 'lạc', 'nạc', 'l', 'n', "Hạ nhanh đầu lưỡi cho âm bên 'l' trong 'lạc'.", 'NORTH'],
  ['wp-018', 'l_n', 'n_vs_l', 'initial', 'nai', 'lai', 'n', 'l', "Đặt đầu lưỡi kín lợi trên cho âm mũi 'n' trong 'nai'.", 'NORTH'],
  ['wp-019', 'l_n', 'l_vs_n', 'initial', 'lan', 'nan', 'l', 'n', "Mở hai bên lưỡi cho hơi thoát qua miệng ở âm 'l' trong 'lan'.", 'NORTH'],
  ['wp-020', 'l_n', 'n_vs_l', 'initial', 'nâu', 'lâu', 'n', 'l', "Ngân mũi nhẹ ở âm đầu 'n' cho màu 'nâu'.", 'NORTH'],
  ['wp-021', 'l_n', 'n_vs_l', 'initial', 'núi', 'lúi', 'n', 'l', "Ngân hơi qua mũi cho âm đầu 'n' trong 'núi'.", 'NORTH'],
  ['wp-022', 'l_n', 'l_vs_n', 'initial', 'lát', 'nát', 'l', 'n', "Bật nhẹ đầu lưỡi cho âm 'l' trong 'lát'.", 'NORTH'],
  ['wp-023', 'l_n', 'n_vs_l', 'initial', 'nắm', 'lắm', 'n', 'l', "Giữ âm mũi 'n' rõ ràng ở đầu tiếng 'nắm'.", 'NORTH'],
  ['wp-024', 'l_n', 'n_vs_l', 'initial', 'nặng', 'lặng', 'n', 'l', "Ngân mũi âm 'n' đầu tiếng 'nặng', phân biệt với yên 'lặng'.", 'NORTH'],
  ['wp-025', 'l_n', 'l_vs_n', 'initial', 'lặng', 'nặng', 'l', 'n', "Bật nhẹ đầu lưỡi khỏi lợi trên cho âm 'l' trong 'lặng'.", 'NORTH'],
  ['wp-026', 'l_n', 'n_vs_l', 'initial', 'nấm', 'lấm', 'n', 'l', "Đẩy hơi ngân qua mũi ở âm đầu 'n' trong cây 'nấm'.", 'NORTH'],
  ['wp-027', 'l_n', 'n_vs_l', 'initial', 'nắng', 'lắng', 'n', 'l', "Ngân mũi âm đầu 'n' trong 'nắng', không đọc thành 'lắng'.", 'NORTH'],
  ['wp-028', 'l_n', 'l_vs_n', 'initial', 'lắng', 'nắng', 'l', 'n', "Bật nhẹ đầu lưỡi không ngân mũi cho âm 'l' trong 'lắng'.", 'NORTH'],
  ['wp-029', 'l_n', 'n_vs_l', 'initial', 'nón lá', 'lón lá', 'n', 'l', "Tiếng đầu là 'nón' (âm mũi 'n'), tiếng sau là 'lá' (âm bên 'l') — chuyển lưỡi nhịp nhàng nhé!", 'NORTH'],
  ['wp-030', 'l_n', 'l_vs_n', 'initial', 'làm bài', 'nàm bài', 'l', 'n', "Bật nhẹ đầu lưỡi cho âm 'l' trong 'làm bài', tránh ngân mũi thành 'nàm'.", 'NORTH'],
  ['wp-031', 's_x', 's_vs_x', 'initial', 'sôi', 'xôi', 's', 'x', "Cong nhẹ đầu lưỡi lên vòm trên khi xì hơi cho âm 's' trong nước 'sôi'.", 'NORTH'],
  ['wp-032', 's_x', 'x_vs_s', 'initial', 'xôi', 'sôi', 'x', 's', "Hạ đầu lưỡi sát mặt sau răng cửa dưới khi xì hơi cho gói 'xôi'.", 'NORTH'],
  ['wp-033', 's_x', 's_vs_x', 'initial', 'sấu', 'xấu', 's', 'x', "Uốn nhẹ đầu lưỡi lên trên cho âm 's' trong quả 'sấu'.", 'NORTH'],
  ['wp-034', 's_x', 'x_vs_s', 'initial', 'xấu', 'sấu', 'x', 's', "Giữ đầu lưỡi thẳng thấp sát răng dưới cho âm 'x' trong 'xấu'.", 'NORTH'],
  ['wp-035', 's_x', 's_vs_x', 'initial', 'sa', 'xa', 's', 'x', "Cong đầu lưỡi hướng vòm cứng cho âm 's' trong phù 'sa'.", 'NORTH'],
  ['wp-036', 's_x', 'x_vs_s', 'initial', 'xa', 'sa', 'x', 's', "Đặt đầu lưỡi thấp gần răng cửa dưới, xì hơi êm cho tiếng 'xa'.", 'NORTH'],
  ['wp-037', 's_x', 's_vs_x', 'initial', 'sách', 'xách', 's', 'x', "Uốn nhẹ đầu lưỡi tạo âm xát 's' rõ cho quyển 'sách'.", 'NORTH'],
  ['wp-038', 's_x', 's_vs_x', 'initial', 'sao', 'xao', 's', 'x', "Cong nhẹ đầu lưỡi lên lợi sau cho ngôi 'sao'.", 'NORTH'],
  ['wp-039', 's_x', 's_vs_x', 'initial', 'sông', 'xông', 's', 'x', "Uốn đầu lưỡi lên vòm cứng khi xì hơi âm 's' trong dòng 'sông'.", 'NORTH'],
  ['wp-040', 's_x', 's_vs_x', 'initial', 'sen', 'xen', 's', 'x', "Cong nhẹ đầu lưỡi cho âm 's' trong hoa 'sen', phân biệt với 'xen'.", 'NORTH'],
  ['wp-041', 'tr_ch', 'tr_vs_ch', 'initial', 'tre', 'che', 'tr', 'ch', "Uốn cong đầu lưỡi chạm vòm cứng rồi bật âm 'tr' trong cây 'tre'.", 'NORTH'],
  ['wp-042', 'tr_ch', 'ch_vs_tr', 'initial', 'che', 'tre', 'ch', 'tr', "Nâng mặt lưỡi chạm vòm trước, giữ đầu lưỡi thẳng cho tiếng 'che'.", 'NORTH'],
  ['wp-043', 'tr_ch', 'tr_vs_ch', 'initial', 'tranh', 'chanh', 'tr', 'ch', "Cong đầu lưỡi lên vòm cứng khi bật âm 'tr' trong bức 'tranh'.", 'NORTH'],
  ['wp-044', 'tr_ch', 'ch_vs_tr', 'initial', 'chanh', 'tranh', 'ch', 'tr', "Giữ đầu lưỡi thấp, dùng mặt lưỡi bật nhẹ âm 'ch' trong quả 'chanh'.", 'NORTH'],
  ['wp-045', 'tr_ch', 'tr_vs_ch', 'initial', 'trâu', 'châu', 'tr', 'ch', "Uốn đầu lưỡi lên cao cho âm 'tr' trong con 'trâu'.", 'NORTH'],
  ['wp-046', 'tr_ch', 'tr_vs_ch', 'initial', 'trẻ', 'chẻ', 'tr', 'ch', "Cong đầu lưỡi bật rõ âm 'tr' trong 'trẻ', không đọc bẹt thành 'chẻ'.", 'NORTH'],
  ['wp-047', 'tr_ch', 'tr_vs_ch', 'initial', 'trăng', 'chăng', 'tr', 'ch', "Uốn cong đầu lưỡi cho âm 'tr' trong vầng 'trăng'.", 'NORTH'],
  ['wp-048', 'tr_ch', 'tr_vs_ch', 'initial', 'trống', 'chống', 'tr', 'ch', "Cong đầu lưỡi lên vòm trên khi bật tiếng cái 'trống'.", 'NORTH'],
  ['wp-049', 'tr_ch', 'tr_vs_ch', 'initial', 'trải', 'chải', 'tr', 'ch', "Uốn đầu lưỡi cho âm 'tr' trong 'trải' chiếu, phân biệt với 'chải' tóc.", 'NORTH'],
  ['wp-050', 'tr_ch', 'ch_vs_tr', 'initial', 'chải', 'trải', 'ch', 'tr', "Đặt mặt lưỡi sát vòm trước, không cong đầu lưỡi cho tiếng 'chải'.", 'NORTH'],
  ['wp-051', 'final_coda', 'n_vs_ng', 'rime', 'bàn', 'bàng', 'an', 'ang', "Chạm đầu lưỡi lên lợi trên khi kết thúc âm cuối '-n' của cái 'bàn'.", 'BOTH'],
  ['wp-052', 'final_coda', 'ng_vs_n', 'rime', 'bàng', 'bàn', 'ang', 'an', "Nâng gốc lưỡi khép vòm mềm khi ngân âm cuối '-ng' của cây 'bàng'.", 'BOTH'],
  ['wp-053', 'final_coda', 'n_vs_ng', 'rime', 'đan', 'đang', 'an', 'ang', "Khép đầu lưỡi vào lợi trên ở cuối tiếng 'đan', không mở gốc lưỡi thành 'đang'.", 'BOTH'],
  ['wp-054', 'final_coda', 'ng_vs_n', 'rime', 'đang', 'đan', 'ang', 'an', "Nâng gốc lưỡi ngân âm cuối '-ng' cho tiếng 'đang'.", 'BOTH'],
  ['wp-055', 'final_coda', 'n_vs_ng', 'rime', 'than', 'thang', 'an', 'ang', "Đặt đầu lưỡi chạm lợi trên ở cuối tiếng 'than'.", 'BOTH'],
  ['wp-056', 'final_coda', 'n_vs_ng', 'rime', 'lan', 'lang', 'an', 'ang', "Kết thúc bằng đầu lưỡi chạm lợi trên cho âm cuối '-n' trong hoa 'lan'.", 'BOTH'],
  ['wp-057', 'final_coda', 'n_vs_ng', 'rime', 'bản', 'bảng', 'an', 'ang', "Khép đầu lưỡi chạm lợi trên ở cuối tiếng 'bản', phân biệt với tấm 'bảng'.", 'BOTH'],
  ['wp-058', 'final_coda', 'n_vs_ng', 'rime', 'khăn', 'khăng', 'ăn', 'ăng', "Giữ đầu lưỡi chạm lợi trên khi dứt âm cuối '-n' của cái 'khăn'.", 'BOTH'],
  ['wp-059', 'final_coda', 'n_vs_ng', 'rime', 'bùn', 'bùng', 'un', 'ung', "Chạm đầu lưỡi vào lợi trên ở cuối tiếng 'bùn'.", 'BOTH'],
  ['wp-060', 'final_coda', 't_vs_c', 'rime', 'mát', 'mác', 'at', 'ac', "Khép nhanh đầu lưỡi lên lợi trên ở cuối tiếng 'mát', không lùi gốc lưỡi thành 'mác'.", 'BOTH'],
  ['wp-061', 'final_coda', 't_vs_c', 'rime', 'hạt', 'hạc', 'at', 'ac', "Chạm gọn đầu lưỡi vào lợi trên cho âm cuối '-t' trong 'hạt'.", 'BOTH'],
  ['wp-062', 'final_coda', 'c_vs_t', 'rime', 'hạc', 'hạt', 'ac', 'at', "Nâng gốc lưỡi khép gọn vòm mềm cho âm cuối '-c' trong chim 'hạc'.", 'BOTH'],
  ['wp-063', 'final_coda', 't_vs_c', 'rime', 'mắt', 'mắc', 'ăt', 'ăc', "Đưa đầu lưỡi chạm nhanh lợi trên ở cuối tiếng đôi 'mắt'.", 'BOTH'],
  ['wp-064', 'final_coda', 't_vs_c', 'rime', 'quạt', 'quạc', 'wat', 'wac', "Khép gọn đầu lưỡi vào lợi trên khi kết thúc tiếng cái 'quạt'.", 'BOTH'],
  ['wp-065', 'final_coda', 't_vs_c', 'rime', 'tốt', 'tốc', 'ôt', 'ôc', "Dứt âm cuối '-t' bằng đầu lưỡi chạm lợi trên trong tiếng 'tốt'.", 'BOTH'],
  ['wp-066', 'final_coda', 't_vs_c', 'rime', 'mứt', 'mức', 'ưt', 'ưc', "Khép đầu lưỡi vào lợi trên cho âm cuối '-t' của hộp 'mứt'.", 'BOTH'],
  ['wp-067', 'final_coda', 't_vs_c', 'rime', 'bát', 'bác', 'at', 'ac', "Chạm đầu lưỡi lên lợi trên khi đóng âm cuối '-t' trong cái 'bát'.", 'BOTH'],
  ['wp-068', 'final_coda', 'coda_deletion', 'rime', 'cát', 'cá', 'at', 'a', "Nhớ đóng gọn đầu lưỡi cho âm cuối '-t' trong bãi 'cát', đừng bỏ rơi thành 'cá'.", 'BOTH'],
  ['wp-069', 'final_coda', 'coda_deletion', 'rime', 'đẹp', 'đẹ', 'ep', 'e', "Mím gọn hai môi ở cuối tiếng 'đẹp' để giữ rõ âm cuối '-p' nhé!", 'BOTH'],
  ['wp-070', 'final_coda', 'coda_deletion', 'rime', 'bắp', 'bắ', 'ăp', 'ă', "Khép hai môi dứt khoát ở cuối tiếng 'bắp' cho rõ âm '-p'.", 'BOTH'],
  ['wp-071', 'final_coda', 'coda_deletion', 'rime', 'học', 'họ', 'oc', 'o', "Khép gốc lưỡi và hai môi ở cuối tiếng 'học' để không mất âm cuối '-c'.", 'BOTH'],
  ['wp-072', 'final_coda', 'coda_deletion', 'rime', 'bàn', 'bà', 'an', 'a', "Ngân rõ âm mũi đầu lưỡi '-n' ở cuối tiếng 'bàn', đừng nuốt thành 'bà'.", 'BOTH'],
  ['wp-073', 'final_coda', 'coda_deletion', 'rime', 'mát', 'má', 'at', 'a', "Đóng gọn đầu lưỡi cho âm cuối '-t' trong gió 'mát', không bỏ âm cuối thành 'má'.", 'BOTH'],
  ['wp-074', 'final_coda', 'coda_deletion', 'rime', 'hộp', 'hộ', 'ôp', 'ô', "Mím hai môi khép âm cuối '-p' ở cuối tiếng cái 'hộp'.", 'BOTH'],
  ['wp-075', 'final_coda', 'coda_deletion', 'rime', 'bút', 'bú', 'ut', 'u', "Chạm đầu lưỡi lên lợi trên để giữ âm cuối '-t' cho cây 'bút'.", 'BOTH'],
  ['wp-076', 'tone', 'hoi_vs_nga', 'tone', 'mả', 'mã', 'hỏi', 'ngã', 'Thanh hỏi: hạ giọng xuống thấp rồi uốn nhẹ êm ái, không nghẹn cổ giữa chừng như thanh ngã.', 'BOTH'],
  ['wp-077', 'tone', 'nga_vs_hoi', 'tone', 'mã', 'mả', 'ngã', 'hỏi', "Thanh ngã: nhấn nghẹn nhẹ ở giữa rồi vút cao giọng ở nửa cuối tiếng 'mã'.", 'BOTH'],
  ['wp-078', 'tone', 'hoi_vs_nang', 'tone', 'mả', 'mạ', 'hỏi', 'nặng', "Thanh hỏi: hạ giọng mềm và ngân nhẹ cuối âm, đừng ngắt trầm đột ngột như 'mạ'.", 'BOTH'],
  ['wp-079', 'tone', 'nga_vs_nang', 'tone', 'mã', 'mạ', 'ngã', 'nặng', "Thanh ngã: nhớ vút cao giọng lên ở cuối tiếng 'mã', đừng hạ trầm hẳn thành 'mạ'.", 'BOTH'],
  ['wp-080', 'tone', 'nang_vs_hoi', 'tone', 'mạ', 'mả', 'nặng', 'hỏi', "Thanh nặng: hạ giọng thấp và dứt gọn ở cuối tiếng cây 'mạ'.", 'BOTH'],
  ['wp-081', 'tone', 'hoi_vs_nga', 'tone', 'cổ', 'cỗ', 'hỏi', 'ngã', "Thanh hỏi: hạ giọng êm đều cho tiếng 'cổ', không nghẹn vút cao như mâm 'cỗ'.", 'BOTH'],
  ['wp-082', 'tone', 'nga_vs_hoi', 'tone', 'cỗ', 'cổ', 'ngã', 'hỏi', "Thanh ngã: nhấn nhẹ giữa âm rồi vút cao giọng cho tiếng mâm 'cỗ'.", 'BOTH'],
  ['wp-083', 'tone', 'hoi_vs_nang', 'tone', 'cổ', 'cộ', 'hỏi', 'nặng', "Thanh hỏi: uốn giọng mềm ở tiếng 'cổ', không dứt trầm nặng như 'cộ'.", 'BOTH'],
  ['wp-084', 'tone', 'nga_vs_nang', 'tone', 'cỗ', 'cộ', 'ngã', 'nặng', "Thanh ngã: nâng cao giọng ở nửa sau tiếng 'cỗ', phân biệt với thanh nặng 'cộ'.", 'BOTH'],
  ['wp-085', 'tone', 'hoi_vs_nga', 'tone', 'vẻ', 'vẽ', 'hỏi', 'ngã', "Thanh hỏi: hạ giọng xuống mềm mại ở tiếng 'vẻ', không nghẹn cao như 'vẽ'.", 'BOTH'],
  ['wp-086', 'tone', 'nga_vs_hoi', 'tone', 'vẽ', 'vẻ', 'ngã', 'hỏi', "Thanh ngã: nhấn nhẹ rồi vút cao giọng ở cuối tiếng tập 'vẽ'.", 'BOTH'],
  ['wp-087', 'tone', 'hoi_vs_nang', 'tone', 'vẻ', 'vẹ', 'hỏi', 'nặng', "Thanh hỏi: ngân uốn nhẹ cuối tiếng 'vẻ', không dứt nặng thành 'vẹ'.", 'BOTH'],
  ['wp-088', 'tone', 'nga_vs_nang', 'tone', 'vẽ', 'vẹ', 'ngã', 'nặng', "Thanh ngã: vút cao nửa sau âm tiết 'vẽ', không hạ trầm dứt gấp như 'vẹ'.", 'BOTH'],
  ['wp-089', 'tone', 'nga_vs_hoi', 'tone', 'sữa', 'sửa', 'ngã', 'hỏi', "Thanh ngã: nhấn nghẹn nhẹ rồi nâng cao cuối tiếng hộp 'sữa', phân biệt với 'sửa'.", 'BOTH'],
  ['wp-090', 'tone', 'hoi_vs_nang', 'tone', 'cửa', 'cựa', 'hỏi', 'nặng', "Thanh hỏi: hạ giọng êm rồi mở nhẹ cuối tiếng cánh 'cửa'.", 'BOTH'],
  ['wp-091', 'tone', 'hoi_vs_nga', 'tone', 'nghỉ', 'nghĩ', 'hỏi', 'ngã', "Thanh hỏi: hạ giọng trầm mềm ở tiếng 'nghỉ' ngơi, không vút cao như suy 'nghĩ'.", 'BOTH'],
  ['wp-092', 'tone', 'nga_vs_hoi', 'tone', 'nghĩ', 'nghỉ', 'ngã', 'hỏi', "Thanh ngã: nhấn nhẹ giữa âm rồi vút cao giọng cho tiếng suy 'nghĩ'.", 'BOTH'],
  ['wp-093', 'tone', 'sac_vs_huyen', 'tone', 'má', 'mà', 'sắc', 'huyền', "Thanh sắc: đưa cao độ giọng vút lên sáng rõ cho tiếng 'má'.", 'BOTH'],
  ['wp-094', 'tone', 'huyen_vs_sac', 'tone', 'mà', 'má', 'huyền', 'sắc', "Thanh huyền: thả giọng đi xuống trầm và êm đều cho tiếng 'mà'.", 'BOTH'],
  ['wp-095', 'tone', 'sac_vs_huyen', 'tone', 'lá', 'là', 'sắc', 'huyền', "Thanh sắc: nâng cao giọng sáng rõ ở tiếng chiếc 'lá'.", 'BOTH'],
  ['wp-096', 'tone', 'huyen_vs_sac', 'tone', 'là', 'lá', 'huyền', 'sắc', "Thanh huyền: hạ giọng trầm đều từ đầu đến cuối tiếng 'là'.", 'BOTH'],
  ['wp-097', 'tone', 'sac_vs_huyen', 'tone', 'cá', 'cà', 'sắc', 'huyền', "Thanh sắc: đưa giọng đi lên cao cho con 'cá', phân biệt với quả 'cà'.", 'BOTH'],
  ['wp-098', 'tone', 'huyen_vs_sac', 'tone', 'cà', 'cá', 'huyền', 'sắc', "Thanh huyền: giữ giọng trầm xuống êm cho quả 'cà'.", 'BOTH'],
  ['wp-099', 'tone', 'sac_vs_huyen', 'tone', 'bá', 'bà', 'sắc', 'huyền', "Thanh sắc: nâng cao giọng ở tiếng 'bá', không hạ trầm như 'bà'.", 'BOTH'],
  ['wp-100', 'tone', 'huyen_vs_sac', 'tone', 'bà', 'bá', 'huyền', 'sắc', "Thanh huyền: thả giọng trầm ấm đi xuống cho tiếng 'bà'.", 'BOTH'],
] as const;

function toPairGroup(group: StudioTopGroupKey): StudioCanonicalPairGroup {
  if (group === 'l_n') return 'l/n';
  if (group === 's_x') return 's/x';
  if (group === 'tr_ch') return 'tr/ch';
  return group;
}

function toCategory6(group: StudioTopGroupKey, subgroup: string): StudioCategory6Key {
  if (group === 'tone') {
    return subgroup === 'sac_vs_huyen' || subgroup === 'huyen_vs_sac'
      ? 'tone_sac_huyen'
      : 'tone_hoi_nga_nang';
  }
  return group;
}

export const NORTHERN_WORD_PAIRS_100: readonly StudioWordPairItem[] = RAW_WORD_PAIRS_V1.map(
  (row, idx) => ({
    index: idx + 1,
    id: row[0],
    group: row[1],
    category6: toCategory6(row[1], row[2]),
    pairGroup: toPairGroup(row[1]),
    subgroup: row[2],
    focusUnit: row[3],
    target: row[4],
    foil: row[5],
    expectedUnit: row[6],
    foilUnit: row[7],
    articulatoryHint: row[8],
    learnerProfiles:
      row[9] === 'BOTH' ? ['NORTH_STANDARD', 'ETHNIC_MINORITY'] : ['NORTH_STANDARD'],
  }),
);

export const STUDIO_GROUP_FILTERS: ReadonlyArray<{
  readonly id: 'all' | StudioTopGroupKey;
  readonly label: string;
  readonly count: number;
}> = [
  { id: 'all', label: 'Tất cả (100 cặp)', count: 100 },
  { id: 'l_n', label: 'L / N (30)', count: 30 },
  { id: 's_x', label: 'S / X (10)', count: 10 },
  { id: 'tr_ch', label: 'TR / CH (10)', count: 10 },
  { id: 'final_coda', label: 'Âm cuối -n/-ng, -t/-c, -p (25)', count: 25 },
  { id: 'tone', label: 'Thanh điệu hỏi/ngã/nặng, sắc/huyền (25)', count: 25 },
] as const;

export const STUDIO_CATEGORY_6_META: ReadonlyArray<{
  readonly key: StudioCategory6Key;
  readonly label: string;
  readonly expectedCount: number;
}> = [
  { key: 'l_n', label: 'Phụ âm đầu L / N', expectedCount: 30 },
  { key: 's_x', label: 'Phụ âm đầu S / X', expectedCount: 10 },
  { key: 'tr_ch', label: 'Phụ âm đầu TR / CH', expectedCount: 10 },
  { key: 'final_coda', label: 'Âm cuối (-n/-ng, -t/-c, -p)', expectedCount: 25 },
  { key: 'tone_hoi_nga_nang', label: 'Thanh Hỏi / Ngã / Nặng', expectedCount: 17 },
  { key: 'tone_sac_huyen', label: 'Thanh Sắc / Huyền', expectedCount: 8 },
] as const;

export const STUDIO_PAIR_GROUP_LABELS_VI: Readonly<Record<string, string>> = {
  'l/n': 'L / N',
  l_n: 'L / N',
  's/x': 'S / X',
  s_x: 'S / X',
  'tr/ch': 'TR / CH',
  tr_ch: 'TR / CH',
  final_coda: 'Âm cuối',
  'n/ng': 'Âm cuối -N / -NG',
  't/c': 'Âm cuối -T / -C',
  'm/p': 'Âm cuối -M / -P',
  tone: 'Thanh điệu',
  'hỏi/ngã': 'Thanh điệu',
} as const;

export function formatStudioPairGroupVi(rawGroup: string): string {
  const key = rawGroup.trim().toLowerCase();
  return STUDIO_PAIR_GROUP_LABELS_VI[key] ?? rawGroup.trim();
}

export const STUDIO_READING_KIND_LABELS_VI: Readonly<Record<string, string>> = {
  dung: 'Đọc chuẩn',
  'ngong:l': 'Ngọng L',
  'ngong:n': 'Ngọng N',
  'ngong:s': 'Ngọng S',
  'ngong:x': 'Ngọng X',
  'ngong:tr': 'Ngọng TR',
  'ngong:ch': 'Ngọng CH',
  mat_am_cuoi: 'Mất âm cuối',
  sai_am_cuoi: 'Lẫn âm cuối',
  sai_thanh: 'Lệch thanh',
} as const;

export function formatStudioReadingKindVi(rawKind: string): string {
  const key = rawKind.trim();
  return STUDIO_READING_KIND_LABELS_VI[key] ?? key;
}

export const STUDIO_READING_KINDS: ReadonlyArray<{
  readonly value: string;
  readonly label: string;
}> = [
  { value: 'dung', label: 'Đọc chuẩn — Giọng Bắc mẫu' },
  { value: 'ngong:l', label: 'Ngọng L — Đọc mẫu lẫn phụ âm đầu sang L' },
  { value: 'ngong:n', label: 'Ngọng N — Đọc mẫu lẫn phụ âm đầu sang N' },
  { value: 'ngong:s', label: 'Ngọng S — Đọc mẫu lẫn phụ âm đầu sang S' },
  { value: 'ngong:x', label: 'Ngọng X — Đọc mẫu lẫn phụ âm đầu sang X' },
  { value: 'ngong:tr', label: 'Ngọng TR — Đọc mẫu lẫn phụ âm đầu sang TR' },
  { value: 'ngong:ch', label: 'Ngọng CH — Đọc mẫu lẫn phụ âm đầu sang CH' },
  { value: 'mat_am_cuoi', label: 'Mất âm cuối — Đọc mẫu bỏ hoặc lẫn âm cuối' },
  { value: 'sai_am_cuoi', label: 'Lẫn âm cuối — Đọc mẫu lẫn cặp âm cuối (-n/-ng, -t/-c)' },
  { value: 'sai_thanh', label: 'Lệch thanh — Đọc mẫu lẫn thanh điệu' },
] as const;
