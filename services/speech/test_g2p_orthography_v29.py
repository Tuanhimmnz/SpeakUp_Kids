"""Deterministic unit tests for Wave 8 (v2.9.0) Track A cached CTC tokenizers & school-orthography G2P mirror."""

from __future__ import annotations

import hashlib
import json
import sys
import unittest
from pathlib import Path

SPEECH_DIR = Path(__file__).resolve().parent
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from pron.g2p_north import (
    PHONEME_TO_ID,
    format_vietnamese_g2p_unit_display,
    phrase_to_ctc_Ids,
    phrase_to_ctc_tokens,
)
from pron.scorer import DEFAULT_PRON_MODEL_ID, PronunciationScorer

REPO_ROOT = SPEECH_DIR.parent.parent


class G2pOrthographyV29Tests(unittest.TestCase):
    # 1. @lru_cache(maxsize=2048) hits & defensive copy immutability on phrase_to_ctc_tokens / phrase_to_ctc_Ids
    def test_cached_ctc_tokenizers_lru_hits_and_defensive_copy_immutability(self) -> None:
        phrase_to_ctc_tokens.cache_clear()
        phrase_to_ctc_Ids.cache_clear()
        self.assertEqual(phrase_to_ctc_tokens.cache_info().maxsize, 2048)
        self.assertEqual(phrase_to_ctc_Ids.cache_info().maxsize, 2048)

        phrase = "chiếc nón lá quê hương"
        toks1 = phrase_to_ctc_tokens(phrase)
        self.assertIsInstance(toks1, list)
        self.assertGreater(len(toks1), 8)
        self.assertEqual(phrase_to_ctc_tokens.cache_info().misses, 1)

        # Mutate caller list and verify subsequent cached call returns clean unmutated copy
        snapshot_toks = list(toks1)
        toks1.append("CORRUPTED_TOKEN")
        toks1[0] = "BAD"
        toks2 = phrase_to_ctc_tokens(phrase)
        self.assertEqual(toks2, snapshot_toks)
        self.assertIsNot(toks1, toks2)
        self.assertGreaterEqual(phrase_to_ctc_tokens.cache_info().hits, 1)

        ids1 = phrase_to_ctc_Ids(phrase)
        self.assertEqual(ids1, [PHONEME_TO_ID[t] for t in snapshot_toks])
        snapshot_ids = list(ids1)
        ids1.append(999999)
        ids1[0] = -99
        ids2 = phrase_to_ctc_Ids(phrase)
        self.assertEqual(ids2, snapshot_ids)
        self.assertIsNot(ids1, ids2)
        self.assertGreaterEqual(phrase_to_ctc_Ids.cache_info().hits, 1)

    # 2. Exact 1-to-1 parity with @speakup/contracts formatVietnameseG2pUnitDisplay across all 90+ golden cases
    def test_format_vietnamese_g2p_unit_display_exact_parity_with_ts_contracts(self) -> None:
        initial_cases: list[tuple[str, str | None, str]] = [
            ("∅", "ăn", "âm mở"),
            ("", "ấm", "âm mở"),
            ("   ", "ơi", "âm mở"),
            ("âm mở", "áo", "âm mở"),
            ("d_", "đá", "đ"),
            ("d_", "tá", "đ"),
            ("f", "phở", "ph"),
            ("f", "bở", "ph"),
            ("z", "dâu", "d"),
            ("z", "da", "d"),
            ("z", "gia", "gi"),
            ("z", "gió", "gi"),
            ("z", "gì", "gi"),
            ("z", "giếng", "gi"),
            ("z", "râu", "d"),
            ("k", "cái", "c"),
            ("k", "cổ", "c"),
            ("k", "kẹo", "k"),
            ("k", "kính", "k"),
            ("k", "ký", "k"),
            ("k", "quả", "qu"),
            ("k", "quốc", "qu"),
            ("k", "tím", "k"),
            ("k", "táo", "c"),
            ("k", None, "c"),
            ("q", "qua", "qu"),
            ("ng", "ngô", "ng"),
            ("ng", "nghê", "ngh"),
            ("ng", "nghệ", "ngh"),
            ("ng", "nhỉ", "ngh"),
            ("g", "gà", "g"),
            ("g", "ghế", "gh"),
            ("g", "ghi", "gh"),
            ("g", "kế", "gh"),
            ("tr", "tre", "tr"),
            ("ch", "che", "ch"),
            ("s", "sao", "s"),
            ("x", "xao", "x"),
            ("l", "lửa", "l"),
            ("n", "nửa", "n"),
        ]
        for raw_code, syl_text, expected in initial_cases:
            actual = format_vietnamese_g2p_unit_display("initial", raw_code, syl_text)
            self.assertEqual(
                actual,
                expected,
                f"initial({raw_code!r}, {syl_text!r}) -> {actual!r} != {expected!r}",
            )

        rime_cases: list[tuple[str, str | None, str]] = [
            ("aj", "cái", "ai"),
            ("ăj", "tay", "ay"),
            ("âj", "cây", "ây"),
            ("aw", "sao", "ao"),
            ("ăw", "đau", "au"),
            ("âw", "dâu", "âu"),
            ("ew", "mèo", "eo"),
            ("êw", "lều", "êu"),
            ("oj", "voi", "oi"),
            ("ôj", "đôi", "ôi"),
            ("ơj", "bơi", "ơi"),
            ("uj", "núi", "ui"),
            ("ưj", "gửi", "ưi"),
            ("iw", "dịu", "iu"),
            ("ưw", "hưu", "ưu"),
            ("iêw", "diều", "iêu"),
            ("iêw", "yêu", "yêu"),
            ("ươw", "hươu", "ươu"),
            ("uôj", "chuối", "uôi"),
            ("ươj", "cười", "ươi"),
            ("iê", "mía", "ia"),
            ("ươ", "lửa", "ưa"),
            ("uô", "lúa", "ua"),
            ("wa", "hoa", "oa"),
            ("wa", "quả", "a"),
            ("wan", "toán", "oan"),
            ("waj", "hoài", "oai"),
            ("waj", "quai", "ai"),
            ("wăj", "xoay", "oay"),
            ("wăj", "quay", "ay"),
            ("we", "khỏe", "oe"),
            ("wew", "ngoẹo", "oeo"),
            ("wê", "huệ", "uê"),
            ("wê", "quê", "ê"),
            ("wân", "xuân", "uân"),
            ("wân", "quần", "ân"),
            ("wâj", "khuây", "uây"),
            ("wi", "thủy", "uy"),
            ("wi", "quý", "y"),
            ("wiw", "khuỷu", "uyu"),
            ("wiê", "khuya", "uya"),
            ("wiêt", "tuyết", "uyêt"),
            ("wiêt", "quyết", "yêt"),
            ("wuôc", "quốc", "ôc"),
            ("wăt", "khuắt", "uăt"),
            ("wăt", "ngoắt", "oăt"),
            ("i", "mỹ", "y"),
            ("i", "bí", "i"),
            ("iên", "yên", "yên"),
            ("on", "nón", "on"),
            ("ang", "bàng", "ang"),
            ("∅", "ăn", ""),
        ]
        for raw_code, syl_text, expected in rime_cases:
            actual = format_vietnamese_g2p_unit_display("rime", raw_code, syl_text)
            self.assertEqual(
                actual,
                expected,
                f"rime({raw_code!r}, {syl_text!r}) -> {actual!r} != {expected!r}",
            )

        self.assertEqual(format_vietnamese_g2p_unit_display("tone", "3", "lá"), "sắc")
        self.assertEqual(format_vietnamese_g2p_unit_display("tone", "hỏi", "cỏ"), "hỏi")
        with self.assertRaises(ValueError):
            format_vietnamese_g2p_unit_display("unknown_kind", "a", "la")

    # 3. Read-only val_eval.jsonl (N=94) zero verdict delta, zero raw G2P leaks & zero torch imports
    def test_val_eval_94_zero_verdict_delta_clean_orthography_and_zero_torch(self) -> None:
        manifest_path = REPO_ROOT / ".local" / "data" / "manifests" / "val_eval.jsonl"
        model_dir = REPO_ROOT / ".cache" / "models" / DEFAULT_PRON_MODEL_ID
        calib_path = model_dir / "calibration.json"
        if not manifest_path.is_file() or not calib_path.is_file():
            self.skipTest("Local val_eval.jsonl or ONNX model cache not present in this environment")

        calib_sha = hashlib.sha256(calib_path.read_bytes()).hexdigest()
        self.assertEqual(calib_sha, "30e483c236ffbb560a91f5c4904a43dadbcbc02eb3f6e506af046cbadb89ae1e")

        rows = [
            json.loads(line)
            for line in manifest_path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
        self.assertEqual(len(rows), 94)

        scorer = PronunciationScorer.from_model_dir(model_dir)
        tp = fp = fn = tn = 0
        for row in rows:
            raw_bytes = (REPO_ROOT / row["audioPath"]).read_bytes()
            res = scorer.score_payload(raw_bytes, row["targetText"], row.get("learnerProfile", "NORTH_STANDARD"))
            for syl in res["syllables"]:
                syl_txt = syl["text"]
                for kind in ("initial", "rime"):
                    for side in ("expected", "heard"):
                        disp = format_vietnamese_g2p_unit_display(kind, syl[kind][side], syl_txt)
                        self.assertNotIn("∅", disp)
                        self.assertNotIn("d_", disp)
                        self.assertNotIn("j", disp)
                        self.assertNotIn("w", disp)
                        self.assertNotIn("%", disp)

            pred = res["overallVerdict"]
            gold = row["expectedVerdict"]
            if gold == "CONFUSED":
                if pred != "CORRECT":
                    tp += 1
                else:
                    fn += 1
            else:
                if pred == "CORRECT":
                    tn += 1
                else:
                    fp += 1

        self.assertEqual((tp, fp, fn, tn), (43, 9, 4, 38))
        f1 = (2.0 * tp) / max(1, 2 * tp + fp + fn)
        self.assertAlmostEqual(f1, 0.8687, places=4)
        self.assertNotIn("torch", sys.modules)


if __name__ == "__main__":
    unittest.main()
