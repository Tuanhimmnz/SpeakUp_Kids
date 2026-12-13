"""Curated 100 Northern Vietnamese minimal-pair specification for docs/data/word-pairs-v1.json."""

from __future__ import annotations

import json
import sys
from pathlib import Path

SPEECH_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = SPEECH_DIR.parents[1]
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from pron.g2p_north import TONE_NAMES, g2p_phrase

# 100 curated minimal pairs across 5 groups:
#   - l_n: 30 pairs
#   - s_x: 10 pairs
#   - tr_ch: 10 pairs
#   - final_coda: 25 pairs (-n/-ng, -t/-c, coda_deletion)
#   - tone: 25 pairs (hỏi/ngã/nặng, sắc/huyền)
RAW_WORD_PAIRS: tuple[tuple[str, str, str, str, str, str], ...] = (
    # --- Group 1: l_n (30 pairs) ---
    ("l_n", "n_vs_l", "initial", "nón", "lón", "Khép đầu lưỡi chạm lợi trên để hơi ngân qua mũi cho âm 'n' trong 'nón'."),
    ("l_n", "l_vs_n", "initial", "lá", "ná", "Chạm nhẹ đầu lưỡi lên lợi trên rồi bật xuống cho âm 'l' trong 'lá'."),
    ("l_n", "n_vs_l", "initial", "nồi", "lồi", "Giữ đầu lưỡi áp lợi trên để âm mũi 'n' ngân rõ trong 'nồi'."),
    ("l_n", "l_vs_n", "initial", "lúa", "núa", "Bật nhẹ đầu lưỡi khỏi lợi trên cho âm bên 'l' trong 'lúa'."),
    ("l_n", "n_vs_l", "initial", "năm", "lăm", "Đẩy luồng hơi ngân qua mũi khi đọc âm 'n' trong 'năm'."),
    ("l_n", "n_vs_l", "initial", "na", "la", "Khép đầu lưỡi ở lợi trên và ngân mũi cho tiếng 'na'."),
    ("l_n", "n_vs_l", "initial", "no", "lo", "Ngân nhẹ qua mũi ở âm đầu 'n' cho tiếng 'no', không bật lưỡi sang bên như 'lo'."),
    ("l_n", "n_vs_l", "initial", "nửa", "lửa", "Giữ luồng hơi qua mũi cho âm 'n' trong 'nửa', phân biệt với 'lửa'."),
    ("l_n", "l_vs_n", "initial", "lửa", "nửa", "Bật đầu lưỡi gọn không qua mũi cho âm 'l' trong 'lửa'."),
    ("l_n", "n_vs_l", "initial", "nàng", "làng", "Ngân âm mũi đầu lưỡi 'n' trong 'nàng', phân biệt với 'làng'."),
    ("l_n", "l_vs_n", "initial", "làng", "nàng", "Chạm đầu lưỡi vào lợi trên rồi hạ nhanh cho âm 'l' trong 'làng'."),
    ("l_n", "n_vs_l", "initial", "nên", "lên", "Ngân mũi rõ ở âm đầu 'n' của tiếng 'nên'."),
    ("l_n", "l_vs_n", "initial", "lên", "nên", "Bật nhẹ đầu lưỡi cho âm 'l' của tiếng 'lên', không đẩy hơi lên mũi."),
    ("l_n", "n_vs_l", "initial", "nông", "lông", "Ngân nhẹ qua mũi ở đầu tiếng 'nông'."),
    ("l_n", "l_vs_n", "initial", "lông", "nông", "Bật đầu lưỡi dứt khoát cho âm 'l' ở đầu tiếng 'lông'."),
    ("l_n", "n_vs_l", "initial", "nạc", "lạc", "Giữ hơi ngân mũi đầu tiếng 'nạc', phân biệt với củ 'lạc'."),
    ("l_n", "l_vs_n", "initial", "lạc", "nạc", "Hạ nhanh đầu lưỡi cho âm bên 'l' trong 'lạc'."),
    ("l_n", "n_vs_l", "initial", "nai", "lai", "Đặt đầu lưỡi kín lợi trên cho âm mũi 'n' trong 'nai'."),
    ("l_n", "l_vs_n", "initial", "lan", "nan", "Mở hai bên lưỡi cho hơi thoát qua miệng ở âm 'l' trong 'lan'."),
    ("l_n", "n_vs_l", "initial", "nâu", "lâu", "Ngân mũi nhẹ ở âm đầu 'n' cho màu 'nâu'."),
    ("l_n", "n_vs_l", "initial", "núi", "lúi", "Ngân hơi qua mũi cho âm đầu 'n' trong 'núi'."),
    ("l_n", "l_vs_n", "initial", "lát", "nát", "Bật nhẹ đầu lưỡi cho âm 'l' trong 'lát'."),
    ("l_n", "n_vs_l", "initial", "nắm", "lắm", "Giữ âm mũi 'n' rõ ràng ở đầu tiếng 'nắm'."),
    ("l_n", "n_vs_l", "initial", "nặng", "lặng", "Ngân mũi âm 'n' đầu tiếng 'nặng', phân biệt với yên 'lặng'."),
    ("l_n", "l_vs_n", "initial", "lặng", "nặng", "Bật nhẹ đầu lưỡi khỏi lợi trên cho âm 'l' trong 'lặng'."),
    ("l_n", "n_vs_l", "initial", "nấm", "lấm", "Đẩy hơi ngân qua mũi ở âm đầu 'n' trong cây 'nấm'."),
    ("l_n", "n_vs_l", "initial", "nắng", "lắng", "Ngân mũi âm đầu 'n' trong 'nắng', không đọc thành 'lắng'."),
    ("l_n", "l_vs_n", "initial", "lắng", "nắng", "Bật nhẹ đầu lưỡi không ngân mũi cho âm 'l' trong 'lắng'."),
    ("l_n", "n_vs_l", "initial", "nón lá", "lón lá", "Tiếng đầu là 'nón' (âm mũi 'n'), tiếng sau là 'lá' (âm bên 'l') — chuyển lưỡi nhịp nhàng nhé!"),
    ("l_n", "l_vs_n", "initial", "làm bài", "nàm bài", "Bật nhẹ đầu lưỡi cho âm 'l' trong 'làm bài', tránh ngân mũi thành 'nàm'."),
    # --- Group 2: s_x (10 pairs) ---
    ("s_x", "s_vs_x", "initial", "sôi", "xôi", "Cong nhẹ đầu lưỡi lên vòm trên khi xì hơi cho âm 's' trong nước 'sôi'."),
    ("s_x", "x_vs_s", "initial", "xôi", "sôi", "Hạ đầu lưỡi sát mặt sau răng cửa dưới khi xì hơi cho gói 'xôi'."),
    ("s_x", "s_vs_x", "initial", "sấu", "xấu", "Uốn nhẹ đầu lưỡi lên trên cho âm 's' trong quả 'sấu'."),
    ("s_x", "x_vs_s", "initial", "xấu", "sấu", "Giữ đầu lưỡi thẳng thấp sát răng dưới cho âm 'x' trong 'xấu'."),
    ("s_x", "s_vs_x", "initial", "sa", "xa", "Cong đầu lưỡi hướng vòm cứng cho âm 's' trong phù 'sa'."),
    ("s_x", "x_vs_s", "initial", "xa", "sa", "Đặt đầu lưỡi thấp gần răng cửa dưới, xì hơi êm cho tiếng 'xa'."),
    ("s_x", "s_vs_x", "initial", "sách", "xách", "Uốn nhẹ đầu lưỡi tạo âm xát 's' rõ cho quyển 'sách'."),
    ("s_x", "s_vs_x", "initial", "sao", "xao", "Cong nhẹ đầu lưỡi lên lợi sau cho ngôi 'sao'."),
    ("s_x", "s_vs_x", "initial", "sông", "xông", "Uốn đầu lưỡi lên vòm cứng khi xì hơi âm 's' trong dòng 'sông'."),
    ("s_x", "s_vs_x", "initial", "sen", "xen", "Cong nhẹ đầu lưỡi cho âm 's' trong hoa 'sen', phân biệt với 'xen'."),
    # --- Group 3: tr_ch (10 pairs) ---
    ("tr_ch", "tr_vs_ch", "initial", "tre", "che", "Uốn cong đầu lưỡi chạm vòm cứng rồi bật âm 'tr' trong cây 'tre'."),
    ("tr_ch", "ch_vs_tr", "initial", "che", "tre", "Nâng mặt lưỡi chạm vòm trước, giữ đầu lưỡi thẳng cho tiếng 'che'."),
    ("tr_ch", "tr_vs_ch", "initial", "tranh", "chanh", "Cong đầu lưỡi lên vòm cứng khi bật âm 'tr' trong bức 'tranh'."),
    ("tr_ch", "ch_vs_tr", "initial", "chanh", "tranh", "Giữ đầu lưỡi thấp, dùng mặt lưỡi bật nhẹ âm 'ch' trong quả 'chanh'."),
    ("tr_ch", "tr_vs_ch", "initial", "trâu", "châu", "Uốn đầu lưỡi lên cao cho âm 'tr' trong con 'trâu'."),
    ("tr_ch", "tr_vs_ch", "initial", "trẻ", "chẻ", "Cong đầu lưỡi bật rõ âm 'tr' trong 'trẻ', không đọc bẹt thành 'chẻ'."),
    ("tr_ch", "tr_vs_ch", "initial", "trăng", "chăng", "Uốn cong đầu lưỡi cho âm 'tr' trong vầng 'trăng'."),
    ("tr_ch", "tr_vs_ch", "initial", "trống", "chống", "Cong đầu lưỡi lên vòm trên khi bật tiếng cái 'trống'."),
    ("tr_ch", "tr_vs_ch", "initial", "trải", "chải", "Uốn đầu lưỡi cho âm 'tr' trong 'trải' chiếu, phân biệt với 'chải' tóc."),
    ("tr_ch", "ch_vs_tr", "initial", "chải", "trải", "Đặt mặt lưỡi sát vòm trước, không cong đầu lưỡi cho tiếng 'chải'."),
    # --- Group 4: final_coda (25 pairs: 9 -n/-ng, 8 -t/-c, 8 coda_deletion) ---
    ("final_coda", "n_vs_ng", "rime", "bàn", "bàng", "Chạm đầu lưỡi lên lợi trên khi kết thúc âm cuối '-n' của cái 'bàn'."),
    ("final_coda", "ng_vs_n", "rime", "bàng", "bàn", "Nâng gốc lưỡi khép vòm mềm khi ngân âm cuối '-ng' của cây 'bàng'."),
    ("final_coda", "n_vs_ng", "rime", "đan", "đang", "Khép đầu lưỡi vào lợi trên ở cuối tiếng 'đan', không mở gốc lưỡi thành 'đang'."),
    ("final_coda", "ng_vs_n", "rime", "đang", "đan", "Nâng gốc lưỡi ngân âm cuối '-ng' cho tiếng 'đang'."),
    ("final_coda", "n_vs_ng", "rime", "than", "thang", "Đặt đầu lưỡi chạm lợi trên ở cuối tiếng 'than'."),
    ("final_coda", "n_vs_ng", "rime", "lan", "lang", "Kết thúc bằng đầu lưỡi chạm lợi trên cho âm cuối '-n' trong hoa 'lan'."),
    ("final_coda", "n_vs_ng", "rime", "bản", "bảng", "Khép đầu lưỡi chạm lợi trên ở cuối tiếng 'bản', phân biệt với tấm 'bảng'."),
    ("final_coda", "n_vs_ng", "rime", "khăn", "khăng", "Giữ đầu lưỡi chạm lợi trên khi dứt âm cuối '-n' của cái 'khăn'."),
    ("final_coda", "n_vs_ng", "rime", "bùn", "bùng", "Chạm đầu lưỡi vào lợi trên ở cuối tiếng 'bùn'."),
    ("final_coda", "t_vs_c", "rime", "mát", "mác", "Khép nhanh đầu lưỡi lên lợi trên ở cuối tiếng 'mát', không lùi gốc lưỡi thành 'mác'."),
    ("final_coda", "t_vs_c", "rime", "hạt", "hạc", "Chạm gọn đầu lưỡi vào lợi trên cho âm cuối '-t' trong 'hạt'."),
    ("final_coda", "c_vs_t", "rime", "hạc", "hạt", "Nâng gốc lưỡi khép gọn vòm mềm cho âm cuối '-c' trong chim 'hạc'."),
    ("final_coda", "t_vs_c", "rime", "mắt", "mắc", "Đưa đầu lưỡi chạm nhanh lợi trên ở cuối tiếng đôi 'mắt'."),
    ("final_coda", "t_vs_c", "rime", "quạt", "quạc", "Khép gọn đầu lưỡi vào lợi trên khi kết thúc tiếng cái 'quạt'."),
    ("final_coda", "t_vs_c", "rime", "tốt", "tốc", "Dứt âm cuối '-t' bằng đầu lưỡi chạm lợi trên trong tiếng 'tốt'."),
    ("final_coda", "t_vs_c", "rime", "mứt", "mức", "Khép đầu lưỡi vào lợi trên cho âm cuối '-t' của hộp 'mứt'."),
    ("final_coda", "t_vs_c", "rime", "bát", "bác", "Chạm đầu lưỡi lên lợi trên khi đóng âm cuối '-t' trong cái 'bát'."),
    ("final_coda", "coda_deletion", "rime", "cát", "cá", "Nhớ đóng gọn đầu lưỡi cho âm cuối '-t' trong bãi 'cát', đừng bỏ rơi thành 'cá'."),
    ("final_coda", "coda_deletion", "rime", "đẹp", "đẹ", "Mím gọn hai môi ở cuối tiếng 'đẹp' để giữ rõ âm cuối '-p' nhé!"),
    ("final_coda", "coda_deletion", "rime", "bắp", "bắ", "Khép hai môi dứt khoát ở cuối tiếng 'bắp' cho rõ âm '-p'."),
    ("final_coda", "coda_deletion", "rime", "học", "họ", "Khép gốc lưỡi và hai môi ở cuối tiếng 'học' để không mất âm cuối '-c'."),
    ("final_coda", "coda_deletion", "rime", "bàn", "bà", "Ngân rõ âm mũi đầu lưỡi '-n' ở cuối tiếng 'bàn', đừng nuốt thành 'bà'."),
    ("final_coda", "coda_deletion", "rime", "mát", "má", "Đóng gọn đầu lưỡi cho âm cuối '-t' trong gió 'mát', không bỏ âm cuối thành 'má'."),
    ("final_coda", "coda_deletion", "rime", "hộp", "hộ", "Mím hai môi khép âm cuối '-p' ở cuối tiếng cái 'hộp'."),
    ("final_coda", "coda_deletion", "rime", "bút", "bú", "Chạm đầu lưỡi lên lợi trên để giữ âm cuối '-t' cho cây 'bút'."),
    # --- Group 5: tone (25 pairs: 17 hỏi/ngã/nặng, 8 sắc/huyền) ---
    ("tone", "hoi_vs_nga", "tone", "mả", "mã", "Thanh hỏi: hạ giọng xuống thấp rồi uốn nhẹ êm ái, không nghẹn cổ giữa chừng như thanh ngã."),
    ("tone", "nga_vs_hoi", "tone", "mã", "mả", "Thanh ngã: nhấn nghẹn nhẹ ở giữa rồi vút cao giọng ở nửa cuối tiếng 'mã'."),
    ("tone", "hoi_vs_nang", "tone", "mả", "mạ", "Thanh hỏi: hạ giọng mềm và ngân nhẹ cuối âm, đừng ngắt trầm đột ngột như 'mạ'."),
    ("tone", "nga_vs_nang", "tone", "mã", "mạ", "Thanh ngã: nhớ vút cao giọng lên ở cuối tiếng 'mã', đừng hạ trầm hẳn thành 'mạ'."),
    ("tone", "nang_vs_hoi", "tone", "mạ", "mả", "Thanh nặng: hạ giọng thấp và dứt gọn ở cuối tiếng cây 'mạ'."),
    ("tone", "hoi_vs_nga", "tone", "cổ", "cỗ", "Thanh hỏi: hạ giọng êm đều cho tiếng 'cổ', không nghẹn vút cao như mâm 'cỗ'."),
    ("tone", "nga_vs_hoi", "tone", "cỗ", "cổ", "Thanh ngã: nhấn nhẹ giữa âm rồi vút cao giọng cho tiếng mâm 'cỗ'."),
    ("tone", "hoi_vs_nang", "tone", "cổ", "cộ", "Thanh hỏi: uốn giọng mềm ở tiếng 'cổ', không dứt trầm nặng như 'cộ'."),
    ("tone", "nga_vs_nang", "tone", "cỗ", "cộ", "Thanh ngã: nâng cao giọng ở nửa sau tiếng 'cỗ', phân biệt với thanh nặng 'cộ'."),
    ("tone", "hoi_vs_nga", "tone", "vẻ", "vẽ", "Thanh hỏi: hạ giọng xuống mềm mại ở tiếng 'vẻ', không nghẹn cao như 'vẽ'."),
    ("tone", "nga_vs_hoi", "tone", "vẽ", "vẻ", "Thanh ngã: nhấn nhẹ rồi vút cao giọng ở cuối tiếng tập 'vẽ'."),
    ("tone", "hoi_vs_nang", "tone", "vẻ", "vẹ", "Thanh hỏi: ngân uốn nhẹ cuối tiếng 'vẻ', không dứt nặng thành 'vẹ'."),
    ("tone", "nga_vs_nang", "tone", "vẽ", "vẹ", "Thanh ngã: vút cao nửa sau âm tiết 'vẽ', không hạ trầm dứt gấp như 'vẹ'."),
    ("tone", "nga_vs_hoi", "tone", "sữa", "sửa", "Thanh ngã: nhấn nghẹn nhẹ rồi nâng cao cuối tiếng hộp 'sữa', phân biệt với 'sửa'."),
    ("tone", "hoi_vs_nang", "tone", "cửa", "cựa", "Thanh hỏi: hạ giọng êm rồi mở nhẹ cuối tiếng cánh 'cửa'."),
    ("tone", "hoi_vs_nga", "tone", "nghỉ", "nghĩ", "Thanh hỏi: hạ giọng trầm mềm ở tiếng 'nghỉ' ngơi, không vút cao như suy 'nghĩ'."),
    ("tone", "nga_vs_hoi", "tone", "nghĩ", "nghỉ", "Thanh ngã: nhấn nhẹ giữa âm rồi vút cao giọng cho tiếng suy 'nghĩ'."),
    ("tone", "sac_vs_huyen", "tone", "má", "mà", "Thanh sắc: đưa cao độ giọng vút lên sáng rõ cho tiếng 'má'."),
    ("tone", "huyen_vs_sac", "tone", "mà", "má", "Thanh huyền: thả giọng đi xuống trầm và êm đều cho tiếng 'mà'."),
    ("tone", "sac_vs_huyen", "tone", "lá", "là", "Thanh sắc: nâng cao giọng sáng rõ ở tiếng chiếc 'lá'."),
    ("tone", "huyen_vs_sac", "tone", "là", "lá", "Thanh huyền: hạ giọng trầm đều từ đầu đến cuối tiếng 'là'."),
    ("tone", "sac_vs_huyen", "tone", "cá", "cà", "Thanh sắc: đưa giọng đi lên cao cho con 'cá', phân biệt với quả 'cà'."),
    ("tone", "huyen_vs_sac", "tone", "cà", "cá", "Thanh huyền: giữ giọng trầm xuống êm cho quả 'cà'."),
    ("tone", "sac_vs_huyen", "tone", "bá", "bà", "Thanh sắc: nâng cao giọng ở tiếng 'bá', không hạ trầm như 'bà'."),
    ("tone", "huyen_vs_sac", "tone", "bà", "bá", "Thanh huyền: thả giọng trầm ấm đi xuống cho tiếng 'bà'."),
)


def build_word_pairs_payload() -> dict[str, object]:
    if len(RAW_WORD_PAIRS) != 100:
        raise AssertionError(f"Expected 100 pairs, got {len(RAW_WORD_PAIRS)}")

    counts: dict[str, int] = {"l_n": 0, "s_x": 0, "tr_ch": 0, "final_coda": 0, "tone": 0}
    seen_keys: set[tuple[str, str, str]] = set()
    entries: list[dict[str, object]] = []

    for idx, (group, subgroup, focus_unit, target, foil, hint) in enumerate(RAW_WORD_PAIRS, start=1):
        key = (group, target, foil)
        if key in seen_keys:
            raise AssertionError(f"Duplicate minimal pair entry: {key}")
        seen_keys.add(key)
        counts[group] += 1

        t_syls = g2p_phrase(target)
        f_syls = g2p_phrase(foil)
        if len(t_syls) != len(f_syls):
            raise AssertionError(f"Syllable length mismatch for {target!r} vs {foil!r}")

        t0, f0 = t_syls[0], f_syls[0]
        if focus_unit == "initial":
            exp_unit, foil_unit = t0.initial, f0.initial
        elif focus_unit == "rime":
            exp_unit, foil_unit = t0.rime, f0.rime
        else:
            exp_unit, foil_unit = TONE_NAMES[t0.tone], TONE_NAMES[f0.tone]

        profiles = ["NORTH_STANDARD"]
        if subgroup == "coda_deletion" or group in ("final_coda", "tone"):
            profiles.append("ETHNIC_MINORITY")

        entries.append(
            {
                "id": f"wp-{idx:03d}",
                "group": group,
                "subgroup": subgroup,
                "focusUnit": focus_unit,
                "target": target,
                "foil": foil,
                "expectedUnit": exp_unit,
                "foilUnit": foil_unit,
                "targetPhones": [s.to_dict() for s in t_syls],
                "foilPhones": [s.to_dict() for s in f_syls],
                "articulatoryHint": hint,
                "learnerProfiles": profiles,
            }
        )

    assert counts == {"l_n": 30, "s_x": 10, "tr_ch": 10, "final_coda": 25, "tone": 25}, counts
    return {
        "schemaVersion": 1,
        "dialect": "NORTHERN_VIETNAMESE",
        "totalPairs": len(entries),
        "groupCounts": counts,
        "pairs": entries,
    }


def main() -> None:
    payload = build_word_pairs_payload()
    out_path = REPO_ROOT / "docs" / "data" / "word-pairs-v1.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {payload['totalPairs']} pairs to {out_path} -> {payload['groupCounts']}")


if __name__ == "__main__":
    main()
