"""Unit tests for Northern Vietnamese G2P and phonological confusion competitors (>= 220 words)."""

from __future__ import annotations

import sys
import unicodedata
import unittest
from pathlib import Path

SPEECH_DIR = Path(__file__).resolve().parent
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from pron.g2p_north import (
    PHONEME_TO_ID,
    PHONEME_VOCAB,
    canonicalize_vietnamese_orthography,
    g2p_phrase,
    g2p_syllable,
    get_confusion_competitors,
    phrase_to_ctc_Ids,
    phrase_to_ctc_tokens,
    render_syllable_text,
)


# 228 diverse Vietnamese words covering every onset, ortho_initial, medial, 14 nuclei,
# 10 codas (-m, -n, -ng, -nh, -p, -t, -c, -ch, -w, -j), gi/giê/qu/ngh/gh/oo/y, and all 6 tones.
# Tuple format: (word, initial, ortho_initial, medial, nucleus, coda, tone)
CANONICAL_G2P_CASES: tuple[tuple[str, str, str, str, str, str, int], ...] = (
    # --- 1. Prompt showcase & tricky digraphs/trigraphs (24) ---
    ("nón", "n", "n", "", "o", "n", 3),
    ("lón", "l", "l", "", "o", "n", 3),
    ("nghiêng", "ng", "ngh", "", "iê", "ng", 1),
    ("quốc", "k", "q", "w", "uô", "c", 3),
    ("quộc", "k", "q", "w", "uô", "c", 6),
    ("giếng", "z", "gi", "", "iê", "ng", 3),
    ("giềng", "z", "gi", "", "iê", "ng", 2),
    ("giết", "z", "gi", "", "iê", "t", 3),
    ("gì", "z", "gi", "", "i", "", 2),
    ("gỉ", "z", "gi", "", "i", "", 4),
    ("gìn", "z", "gi", "", "i", "n", 2),
    ("giữ", "z", "gi", "", "ư", "", 5),
    ("giữa", "z", "gi", "", "ươ", "", 5),
    ("giường", "z", "gi", "", "ươ", "ng", 2),
    ("già", "z", "gi", "", "a", "", 2),
    ("gió", "z", "gi", "", "o", "", 3),
    ("giờ", "z", "gi", "", "ơ", "", 2),
    ("giỗ", "z", "gi", "", "ô", "", 5),
    ("giúp", "z", "gi", "", "u", "p", 3),
    ("giặc", "z", "gi", "", "ă", "c", 6),
    ("giấc", "z", "gi", "", "â", "c", 3),
    ("gieo", "z", "gi", "", "e", "w", 1),
    ("giàu", "z", "gi", "", "ă", "w", 2),
    ("giấy", "z", "gi", "", "â", "j", 3),
    # --- 2. Velars & glottals: c/k/q, ng/ngh, g/gh, kh, h, zero-onset (28) ---
    ("cá", "k", "c", "", "a", "", 3),
    ("cát", "k", "c", "", "a", "t", 3),
    ("cổ", "k", "c", "", "ô", "", 4),
    ("cỗ", "k", "c", "", "ô", "", 5),
    ("cộ", "k", "c", "", "ô", "", 6),
    ("kính", "k", "k", "", "i", "nh", 3),
    ("kênh", "k", "k", "", "ê", "nh", 1),
    ("kéo", "k", "k", "", "e", "w", 3),
    ("kiến", "k", "k", "", "iê", "n", 3),
    ("kỹ", "k", "k", "", "i", "", 5),
    ("quả", "k", "q", "w", "a", "", 4),
    ("quê", "k", "q", "w", "ê", "", 1),
    ("quên", "k", "q", "w", "ê", "n", 1),
    ("quý", "k", "q", "w", "i", "", 3),
    ("quỳnh", "k", "q", "w", "i", "nh", 2),
    ("quyết", "k", "q", "w", "iê", "t", 3),
    ("quân", "k", "q", "w", "â", "n", 1),
    ("quăn", "k", "q", "w", "ă", "n", 1),
    ("quơ", "k", "q", "w", "ơ", "", 1),
    ("ngà", "ng", "ng", "", "a", "", 2),
    ("ngủ", "ng", "ng", "", "u", "", 4),
    ("người", "ng", "ng", "", "ươ", "j", 2),
    ("nghỉ", "ng", "ngh", "", "i", "", 4),
    ("nghe", "ng", "ngh", "", "e", "", 1),
    ("nghệ", "ng", "ngh", "", "ê", "", 6),
    ("gà", "g", "g", "", "a", "", 2),
    ("ghế", "g", "gh", "", "ê", "", 3),
    ("ghim", "g", "gh", "", "i", "m", 1),
    # --- 3. Labials & dentals: b, p, m, ph, v, t, th, đ, n, l (34) ---
    ("bà", "b", "b", "", "a", "", 2),
    ("bàn", "b", "b", "", "a", "n", 2),
    ("bàng", "b", "b", "", "a", "ng", 2),
    ("bắp", "b", "b", "", "ă", "p", 3),
    ("bắ", "b", "b", "", "ă", "", 3),
    ("buồn", "b", "b", "", "uô", "n", 2),
    ("bướm", "b", "b", "", "ươ", "m", 3),
    ("bưởi", "b", "b", "", "ươ", "j", 4),
    ("pin", "p", "p", "", "i", "n", 1),
    ("má", "m", "m", "", "a", "", 3),
    ("mà", "m", "m", "", "a", "", 2),
    ("mả", "m", "m", "", "a", "", 4),
    ("mã", "m", "m", "", "a", "", 5),
    ("mạ", "m", "m", "", "a", "", 6),
    ("mát", "m", "m", "", "a", "t", 3),
    ("mác", "m", "m", "", "a", "c", 3),
    ("muối", "m", "m", "", "uô", "j", 3),
    ("mưa", "m", "m", "", "ươ", "", 1),
    ("phở", "f", "ph", "", "ơ", "", 4),
    ("phúc", "f", "ph", "", "u", "c", 3),
    ("phiêu", "f", "ph", "", "iê", "w", 1),
    ("vẻ", "v", "v", "", "e", "", 4),
    ("vẽ", "v", "v", "", "e", "", 5),
    ("vẹ", "v", "v", "", "e", "", 6),
    ("vườn", "v", "v", "", "ươ", "n", 2),
    ("việc", "v", "v", "", "iê", "c", 6),
    ("ta", "t", "t", "", "a", "", 1),
    ("toán", "t", "t", "w", "a", "n", 3),
    ("tuyết", "t", "t", "w", "iê", "t", 3),
    ("tuần", "t", "t", "w", "â", "n", 2),
    ("tuổi", "t", "t", "", "uô", "j", 4),
    ("thỏ", "th", "th", "", "o", "", 4),
    ("thuốc", "th", "th", "", "uô", "c", 3),
    ("thuỷ", "th", "th", "w", "i", "", 4),
    # --- 4. Minimal pair families: đ, l/n, s/x, tr/ch, r/d, nh, kh, h (46) ---
    ("đẹp", "d_", "đ", "", "e", "p", 6),
    ("đẹ", "d_", "đ", "", "e", "", 6),
    ("đường", "d_", "đ", "", "ươ", "ng", 2),
    ("đĩa", "d_", "đ", "", "iê", "", 5),
    ("đồi", "d_", "đ", "", "ô", "j", 2),
    ("đau", "d_", "đ", "", "ă", "w", 1),
    ("đâu", "d_", "đ", "", "â", "w", 1),
    ("lá", "l", "l", "", "a", "", 3),
    ("ná", "n", "n", "", "a", "", 3),
    ("là", "l", "l", "", "a", "", 2),
    ("lồi", "l", "l", "", "ô", "j", 2),
    ("nồi", "n", "n", "", "ô", "j", 2),
    ("lúa", "l", "l", "", "uô", "", 3),
    ("núa", "n", "n", "", "uô", "", 3),
    ("lửa", "l", "l", "", "ươ", "", 4),
    ("nửa", "n", "n", "", "ươ", "", 4),
    ("năm", "n", "n", "", "ă", "m", 1),
    ("lăm", "l", "l", "", "ă", "m", 1),
    ("làng", "l", "l", "", "a", "ng", 2),
    ("nàng", "n", "n", "", "a", "ng", 2),
    ("sôi", "s", "s", "", "ô", "j", 1),
    ("xôi", "x", "x", "", "ô", "j", 1),
    ("sấu", "s", "s", "", "â", "w", 3),
    ("xấu", "x", "x", "", "â", "w", 3),
    ("sa", "s", "s", "", "a", "", 1),
    ("xa", "x", "x", "", "a", "", 1),
    ("sách", "s", "s", "", "a", "ch", 3),
    ("xách", "x", "x", "", "a", "ch", 3),
    ("sữa", "s", "s", "", "ươ", "", 5),
    ("xưa", "x", "x", "", "ươ", "", 1),
    ("xuân", "x", "x", "w", "â", "n", 1),
    ("suối", "s", "s", "", "uô", "j", 3),
    ("tre", "tr", "tr", "", "e", "", 1),
    ("che", "ch", "ch", "", "e", "", 1),
    ("tranh", "tr", "tr", "", "a", "nh", 1),
    ("chanh", "ch", "ch", "", "a", "nh", 1),
    ("trâu", "tr", "tr", "", "â", "w", 1),
    ("châu", "ch", "ch", "", "â", "w", 1),
    ("trường", "tr", "tr", "", "ươ", "ng", 2),
    ("chương", "ch", "ch", "", "ươ", "ng", 1),
    ("rùa", "r", "r", "", "uô", "", 2),
    ("rượu", "r", "r", "", "ươ", "w", 6),
    ("rổ", "r", "r", "", "ô", "", 4),
    ("dổ", "z", "d", "", "ô", "", 4),
    ("dưa", "z", "d", "", "ươ", "", 1),
    ("dạy", "z", "d", "", "ă", "j", 6),
    # --- 5. Palatals, velar fricatives, glottals & medial w combinations (36) ---
    ("nhà", "nh", "nh", "", "a", "", 2),
    ("nhím", "nh", "nh", "", "i", "m", 3),
    ("nhện", "nh", "nh", "", "ê", "n", 6),
    ("nhựa", "nh", "nh", "", "ươ", "", 6),
    ("nhanh", "nh", "nh", "", "a", "nh", 1),
    ("khỉ", "kh", "kh", "", "i", "", 4),
    ("khỏe", "kh", "kh", "w", "e", "", 4),
    ("khoẻ", "kh", "kh", "w", "e", "", 4),
    ("khuya", "kh", "kh", "w", "iê", "", 1),
    ("khuỷu", "kh", "kh", "w", "i", "w", 4),
    ("khuyên", "kh", "kh", "w", "iê", "n", 1),
    ("khuất", "kh", "kh", "w", "â", "t", 3),
    ("khuynh", "kh", "kh", "w", "i", "nh", 1),
    ("khoai", "kh", "kh", "w", "a", "j", 1),
    ("khoèo", "kh", "kh", "w", "e", "w", 2),
    ("hoa", "h", "h", "w", "a", "", 1),
    ("hòa", "h", "h", "w", "a", "", 2),
    ("hoà", "h", "h", "w", "a", "", 2),
    ("hoàng", "h", "h", "w", "a", "ng", 2),
    ("hoạch", "h", "h", "w", "a", "ch", 6),
    ("hoặc", "h", "h", "w", "ă", "c", 6),
    ("huệ", "h", "h", "w", "ê", "", 6),
    ("huỳnh", "h", "h", "w", "i", "nh", 2),
    ("huỵch", "h", "h", "w", "i", "ch", 6),
    ("huơ", "h", "h", "w", "ơ", "", 1),
    ("thuở", "th", "th", "w", "ơ", "", 4),
    ("thuê", "th", "th", "w", "ê", "", 1),
    ("hươu", "h", "h", "", "ươ", "w", 1),
    ("hưu", "h", "h", "", "ư", "w", 1),
    ("học", "h", "h", "", "o", "c", 6),
    ("họ", "h", "h", "", "o", "", 6),
    ("hạt", "h", "h", "", "a", "t", 6),
    ("hạc", "h", "h", "", "a", "c", 6),
    ("xoay", "x", "x", "w", "ă", "j", 1),
    ("xoăn", "x", "x", "w", "ă", "n", 1),
    ("xoong", "x", "x", "", "o", "ng", 1),
    # --- 6. Zero-onset (glottal ∅) syllables across vowels, medials, codas (30) ---
    ("ăn", "∅", "", "", "ă", "n", 1),
    ("ắt", "∅", "", "", "ă", "t", 3),
    ("ắp", "∅", "", "", "ă", "p", 3),
    ("âm", "∅", "", "", "â", "m", 1),
    ("ấm", "∅", "", "", "â", "m", 3),
    ("ập", "∅", "", "", "â", "p", 6),
    ("anh", "∅", "", "", "a", "nh", 1),
    ("ách", "∅", "", "", "a", "ch", 3),
    ("áo", "∅", "", "", "a", "w", 3),
    ("au", "∅", "", "", "ă", "w", 1),
    ("âu", "∅", "", "", "â", "w", 1),
    ("ai", "∅", "", "", "a", "j", 1),
    ("ay", "∅", "", "", "ă", "j", 1),
    ("ây", "∅", "", "", "â", "j", 1),
    ("em", "∅", "", "", "e", "m", 1),
    ("ép", "∅", "", "", "e", "p", 3),
    ("ếch", "∅", "", "", "ê", "ch", 3),
    ("êm", "∅", "", "", "ê", "m", 1),
    ("ích", "∅", "", "", "i", "ch", 3),
    ("inh", "∅", "", "", "i", "nh", 1),
    ("y", "∅", "", "", "i", "", 1),
    ("ý", "∅", "", "", "i", "", 3),
    ("yêu", "∅", "", "", "iê", "w", 1),
    ("yến", "∅", "", "", "iê", "n", 3),
    ("oai", "∅", "", "w", "a", "j", 1),
    ("oắt", "∅", "", "w", "ă", "t", 3),
    ("oe", "∅", "", "w", "e", "", 1),
    ("uống", "∅", "", "", "uô", "ng", 3),
    ("ướt", "∅", "", "", "ươ", "t", 3),
    ("ướp", "∅", "", "", "ươ", "p", 3),
    # --- 7. Full coda & off-glide contrasts across remaining vowels (30) ---
    ("cam", "k", "c", "", "a", "m", 1),
    ("cạp", "k", "c", "", "a", "p", 6),
    ("đan", "d_", "đ", "", "a", "n", 1),
    ("đang", "d_", "đ", "", "a", "ng", 1),
    ("lịch", "l", "l", "", "i", "ch", 6),
    ("lĩnh", "l", "l", "", "i", "nh", 5),
    ("bệnh", "b", "b", "", "ê", "nh", 6),
    ("bệch", "b", "b", "", "ê", "ch", 6),
    ("cơm", "k", "c", "", "ơ", "m", 1),
    ("cợp", "k", "c", "", "ơ", "p", 6),
    ("sơn", "s", "s", "", "ơ", "n", 1),
    ("ớt", "∅", "", "", "ơ", "t", 3),
    ("tôm", "t", "t", "", "ô", "m", 1),
    ("hộp", "h", "h", "", "ô", "p", 6),
    ("côn", "k", "c", "", "ô", "n", 1),
    ("công", "k", "c", "", "ô", "ng", 1),
    ("tốt", "t", "t", "", "ô", "t", 3),
    ("tốc", "t", "t", "", "ô", "c", 3),
    ("chùm", "ch", "ch", "", "u", "m", 2),
    ("chụp", "ch", "ch", "", "u", "p", 6),
    ("bùn", "b", "b", "", "u", "n", 2),
    ("bùng", "b", "b", "", "u", "ng", 2),
    ("bút", "b", "b", "", "u", "t", 3),
    ("cúc", "k", "c", "", "u", "c", 3),
    ("vui", "v", "v", "", "u", "j", 1),
    ("gửi", "g", "g", "", "ư", "j", 4),
    ("lưu", "l", "l", "", "ư", "w", 1),
    ("mức", "m", "m", "", "ư", "c", 3),
    ("mứt", "m", "m", "", "ư", "t", 3),
    ("rừng", "r", "r", "", "ư", "ng", 2),
)


class NorthernG2PTests(unittest.TestCase):
    def test_phoneme_vocab_size_and_uniqueness(self):
        self.assertGreaterEqual(len(PHONEME_VOCAB), 42)
        self.assertLessEqual(len(PHONEME_VOCAB), 48)
        self.assertEqual(len(PHONEME_VOCAB), len(set(PHONEME_VOCAB)))
        self.assertEqual(PHONEME_VOCAB[0], "<pad>")
        self.assertEqual(PHONEME_TO_ID["<pad>"], 0)

    def test_228_diverse_vietnamese_words(self):
        self.assertGreaterEqual(len(CANONICAL_G2P_CASES), 200)
        for word, exp_ini, exp_ortho, exp_med, exp_nuc, exp_coda, exp_tone in CANONICAL_G2P_CASES:
            with self.subTest(word=word):
                syl = g2p_syllable(word)
                self.assertEqual(syl.initial, exp_ini)
                self.assertEqual(syl.ortho_initial, exp_ortho)
                self.assertEqual(syl.medial, exp_med)
                self.assertEqual(syl.nucleus, exp_nuc)
                self.assertEqual(syl.coda, exp_coda)
                self.assertEqual(syl.rime, f"{exp_med}{exp_nuc}{exp_coda}")
                self.assertEqual(syl.tone, exp_tone)
                self.assertTrue(len(syl.ctc_tokens) >= 1)
                for tok in syl.ctc_tokens:
                    self.assertIn(tok, PHONEME_TO_ID)

    def test_nfd_and_nfc_equivalence_and_phrase_splitting(self):
        phrase_nfc = "Bé đội nón lá đi qua giếng nước!"
        phrase_nfd = unicodedata.normalize("NFD", phrase_nfc)
        syls_nfc = g2p_phrase(phrase_nfc)
        syls_nfd = g2p_phrase(phrase_nfd)
        self.assertEqual(len(syls_nfc), 8)
        self.assertEqual(syls_nfc, syls_nfd)
        self.assertEqual(phrase_to_ctc_Ids(phrase_nfc), phrase_to_ctc_Ids(phrase_nfd))
        self.assertTrue(all(isinstance(i, int) and i > 0 for i in phrase_to_ctc_Ids(phrase_nfc)))
        self.assertEqual(
            phrase_to_ctc_tokens("nón lá"),
            ["n", "o", "-n", "l", "a"],
        )

    def test_colloquial_vs_orthographic_initials(self):
        s_word = g2p_syllable("sôi")
        x_word = g2p_syllable("xôi")
        self.assertEqual(s_word.ortho_initial, "s")
        self.assertEqual(x_word.ortho_initial, "x")
        self.assertNotEqual(s_word.initial, x_word.initial)
        self.assertEqual(s_word.colloquial_initial, x_word.colloquial_initial)

        tr_word = g2p_syllable("tre")
        ch_word = g2p_syllable("che")
        self.assertEqual(tr_word.initial, "tr")
        self.assertEqual(ch_word.initial, "ch")
        self.assertEqual(tr_word.colloquial_initial, "ch")

        r_word = g2p_syllable("rổ")
        d_word = g2p_syllable("dổ")
        gi_word = g2p_syllable("giỗ")
        self.assertEqual((r_word.ortho_initial, d_word.ortho_initial, gi_word.ortho_initial), ("r", "d", "gi"))
        self.assertEqual(r_word.colloquial_initial, "z")
        self.assertEqual(d_word.initial, "z")
        self.assertEqual(gi_word.initial, "z")

    def test_confusion_competitors_north_standard_vs_ethnic_minority(self):
        # 1. l <-> n + -n <-> -ng + coda deletion + tone
        non = g2p_syllable("nón")
        comps_north = get_confusion_competitors(non, "NORTH_STANDARD")
        ini_comps = [c for c in comps_north if c.kind == "initial"]
        self.assertEqual(len(ini_comps), 1)
        self.assertEqual(ini_comps[0].competitor, "l")
        self.assertEqual(ini_comps[0].syllable.text, "lón")
        self.assertEqual(ini_comps[0].syllable.ctc_tokens, ("l", "o", "-n"))

        coda_subs = [c for c in comps_north if c.kind == "coda_substitution"]
        self.assertTrue(any(c.syllable.coda == "ng" and c.syllable.text == "nóng" for c in coda_subs))
        coda_dels = [c for c in comps_north if c.kind == "coda_deletion"]
        self.assertEqual(len(coda_dels), 1)
        self.assertEqual(coda_dels[0].syllable.text, "nó")

        # 2. ETHNIC_MINORITY prioritizes coda deletion and adds flat ngang(1) tone competitor + aspiration confusion
        thap = g2p_syllable("tháp")
        comps_ethnic = get_confusion_competitors(thap, "ETHNIC_MINORITY")
        self.assertEqual(comps_ethnic[0].kind, "coda_deletion")
        self.assertEqual(comps_ethnic[0].syllable.text, "thá")
        self.assertTrue(any(c.kind == "initial" and c.competitor == "t" for c in comps_ethnic))

        ma_hoi = g2p_syllable("mả")
        tone_comps_north = [c.competitor for c in get_confusion_competitors(ma_hoi, "NORTH_STANDARD") if c.kind == "tone"]
        self.assertIn("ngã", tone_comps_north)
        self.assertIn("nặng", tone_comps_north)
        self.assertNotIn("ngang", tone_comps_north)

        tone_comps_ethnic = [c.competitor for c in get_confusion_competitors(ma_hoi, "ETHNIC_MINORITY") if c.kind == "tone"]
        self.assertIn("ngang", tone_comps_ethnic)

        # 3. Northern mountainous ETHNIC_MINORITY L1 transfer: b -> p devoicing, nh -> n depalatalization,
        #    and elevated checked-stop sắc <-> nặng tone confusion awareness
        ban = g2p_syllable("bàn")
        self.assertFalse(any(c.kind == "initial" and c.competitor == "p" for c in get_confusion_competitors(ban, "NORTH_STANDARD")))
        ban_eth_ini = [c for c in get_confusion_competitors(ban, "ETHNIC_MINORITY") if c.kind == "initial" and c.competitor == "p"]
        self.assertEqual(len(ban_eth_ini), 1)
        self.assertEqual(ban_eth_ini[0].syllable.text, "pàn")

        nha = g2p_syllable("nhà")
        self.assertFalse(any(c.kind == "initial" and c.competitor == "n" for c in get_confusion_competitors(nha, "NORTH_STANDARD")))
        nha_eth_ini = [c for c in get_confusion_competitors(nha, "ETHNIC_MINORITY") if c.kind == "initial" and c.competitor == "n"]
        self.assertEqual(len(nha_eth_ini), 1)
        self.assertEqual(nha_eth_ini[0].syllable.text, "nà")

        hoc = g2p_syllable("học")
        hoc_t_north = next(c for c in get_confusion_competitors(hoc, "NORTH_STANDARD") if c.kind == "tone")
        hoc_t_ethnic = next(c for c in get_confusion_competitors(hoc, "ETHNIC_MINORITY") if c.kind == "tone")
        self.assertEqual(hoc_t_ethnic.competitor, "sắc")
        self.assertEqual(hoc_t_ethnic.syllable.text, "hóc")
        self.assertGreater(hoc_t_ethnic.prior_weight, hoc_t_north.prior_weight)

    def test_ua_medial_w_and_gi_homophone_palatal_alignment(self):
        for word, exp_ini, exp_coda in (
            ("khuắt", "kh", "t"),
            ("khuăn", "kh", "n"),
            ("huăn", "h", "n"),
            ("huắt", "h", "t"),
        ):
            syl = g2p_syllable(word)
            self.assertEqual((syl.initial, syl.medial, syl.nucleus, syl.coda), (exp_ini, "w", "ă", exp_coda))
            self.assertEqual(syl.ctc_tokens, (exp_ini, "w", "ă", f"-{exp_coda}"))

        gieu = g2p_syllable("giễu")
        dieu = g2p_syllable("diễu")
        self.assertEqual((gieu.initial, gieu.nucleus, gieu.coda, gieu.tone), ("z", "iê", "w", 5))
        self.assertEqual(gieu.ctc_tokens, ("z", "iê", "-w"))
        self.assertEqual(gieu.ctc_tokens, dieu.ctc_tokens)

        gienh = g2p_syllable("giềnh")
        giech = g2p_syllable("giếch")
        self.assertEqual((gienh.initial, gienh.nucleus, gienh.coda, gienh.tone), ("z", "ê", "nh", 2))
        self.assertEqual((giech.initial, giech.nucleus, giech.coda, giech.tone), ("z", "ê", "ch", 3))

    def test_open_uya_rendering_multi_tone_rejection_and_competitor_round_trips(self):
        self.assertEqual(render_syllable_text("kh", "w", "iê", "", 2), "khuỳa")
        self.assertEqual(render_syllable_text("kh", "w", "iê", "", 4), "khuỷa")
        khuya_comps = get_confusion_competitors(g2p_syllable("khuya"), "NORTH_STANDARD")
        self.assertTrue(any(c.syllable.text == "khuỳa" for c in khuya_comps))
        self.assertFalse(any(c.syllable.text == "khuyà" for c in khuya_comps))

        for bad_multi_tone in ("hòà", "khỏẻ", "nóǹ", "a\u0301\u0300", "á\u0300"):
            with self.subTest(bad=bad_multi_tone):
                with self.assertRaises(ValueError):
                    g2p_syllable(bad_multi_tone)

        for comp in khuya_comps:
            parsed_khuya = g2p_syllable(comp.syllable.text)
            self.assertEqual(parsed_khuya.ctc_tokens, comp.syllable.ctc_tokens)
            self.assertEqual(parsed_khuya.tone, comp.syllable.tone)

        extra_words = ("khuắt", "khuăn", "huăn", "huắt", "giễu", "diễu", "giềnh", "giếch", "khuya", "khuỷa")
        for word in tuple(c[0] for c in CANONICAL_G2P_CASES) + extra_words:
            syl = g2p_syllable(word)
            for profile in ("NORTH_STANDARD", "ETHNIC_MINORITY"):
                for comp in get_confusion_competitors(syl, profile):
                    parsed = g2p_syllable(comp.syllable.text)
                    self.assertEqual(parsed.initial, comp.syllable.initial)
                    self.assertEqual(parsed.coda, comp.syllable.coda)
                    self.assertEqual(parsed.tone, comp.syllable.tone)

    def test_canonicalize_vietnamese_orthography_pairs_and_gi_non_collapse(self):
        ortho_pairs = (
            ("hòa", "hoà"),
            ("hòa bình", "hoà bình"),
            ("khỏe", "khoẻ"),
            ("thủy", "thuỷ"),
            ("thúy", "thuý"),
            ("tụy", "tuỵ"),
            ("òa", "oà"),
            ("óe", "oé"),
            ("ủy", "uỷ"),
            ("quý", "qúy"),
            ("quả", "qủa"),
            ("giá", "gía"),
            ("xoài", "xòai"),
            ("khuỷu", "khủyu"),
        )
        for old_form, new_form in ortho_pairs:
            with self.subTest(pair=(old_form, new_form)):
                self.assertEqual(
                    canonicalize_vietnamese_orthography(old_form),
                    canonicalize_vietnamese_orthography(new_form),
                )
        self.assertNotEqual(
            canonicalize_vietnamese_orthography("gì"),
            canonicalize_vietnamese_orthography("gi"),
        )


if __name__ == "__main__":
    unittest.main()
