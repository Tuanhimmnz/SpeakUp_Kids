"""Regression tests for v3.0.0 Lô 1 B-05:
- Quốc Ngữ rime formatting in coachingHint ('waj'->'oai', 'ew'->'eo', 'wa'->'oa', 'âj'->'ây')
- Child-friendly mouth cues without adult anatomy jargon in g2p_north.py
- Default 3.0s duration cap on /pronunciation/quick
- Read-only val_eval.jsonl (N=94) 0/94 verdict drift & coachingHint orthography cleanliness
"""

from __future__ import annotations

import json
import re
import sys
import unittest
from pathlib import Path

_SPEECH_DIR = Path(__file__).resolve().parent
if str(_SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(_SPEECH_DIR))

from fastapi.testclient import TestClient

import app as service
from pron.g2p_north import (
    format_vietnamese_g2p_unit_display,
    g2p_phrase,
    get_confusion_competitors,
)
from pron.scorer import DEFAULT_PRON_MODEL_ID, PronunciationScorer
from test_pronunciation_scorer import (
    make_harmonic_speech_like,
    make_synthetic_scorer_for_spoken_phrase,
    make_wav16k_bytes,
)

REPO_ROOT = Path(__file__).resolve().parents[2]

_ADULT_JARGON_RE = re.compile(
    r"(?:thanh hầu|xát hữu thanh|bật hơi vô thanh|dây thanh|vòm cứng|khe xát|dân tộc)",
    re.IGNORECASE,
)
_RAW_G2P_RIME_IN_QUOTES_RE = re.compile(r"'(?:waj|ew|wa|âj|ăw|aj|oj|ôj|ơj|uj|ưj)'")


class V30PronHintsAndQuickTests(unittest.TestCase):
    def test_rime_coaching_hints_use_quoc_ngu_without_altering_unit_scores(self) -> None:
        cases = [
            ("xoài", "xồi", "waj", "oai"),
            ("mèo", "mò", "ew", "eo"),
            ("hoa", "hô", "wa", "oa"),
            ("cây", "cơ", "âj", "ây"),
        ]
        wav = make_harmonic_speech_like(0.85)
        for target_word, spoken_mismatch, expected_raw_rime, expected_quoc_ngu_rime in cases:
            self.assertEqual(
                format_vietnamese_g2p_unit_display("rime", expected_raw_rime, target_word),
                expected_quoc_ngu_rime,
            )
            sc = make_synthetic_scorer_for_spoken_phrase(spoken_mismatch)
            res = sc.score_samples(wav, target_word, "NORTH_STANDARD")
            syl = res["syllableObjects"][0]
            self.assertEqual(syl.rime.expected, expected_raw_rime)
            self.assertFalse(syl.rime.ok)
            self.assertIn(f"'{expected_quoc_ngu_rime}'", syl.hint)
            self.assertIsNone(
                _RAW_G2P_RIME_IN_QUOTES_RE.search(syl.hint),
                f"Raw G2P rime leaked in coachingHint for {target_word!r}: {syl.hint!r}",
            )

    def test_confusion_competitor_hints_contain_zero_adult_anatomy_jargon(self) -> None:
        sample_words = [
            "lá", "ná", "sôi", "xôi", "tre", "che", "rổ", "dổ",
            "khế", "hế", "ngà", "gà", "nghệ", "ghế", "pin", "bi",
            "nhà", "thỏ", "đá", "phở", "vở", "bàn", "bàng", "mát",
            "mác", "cơm", "cớp", "hỏi", "ngã", "nặng", "sắc", "huyền",
        ]
        for profile in ("NORTH_STANDARD", "ETHNIC_MINORITY"):
            for word in sample_words:
                syls = g2p_phrase(word)
                self.assertTrue(syls, f"Expected valid G2P for {word!r}")
                for comp in get_confusion_competitors(syls[0], profile):
                    self.assertIsNone(
                        _ADULT_JARGON_RE.search(comp.hint),
                        f"Adult jargon found in {profile} hint for {word!r}: {comp.hint!r}",
                    )
                    self.assertNotIn("%", comp.hint)

    def test_pronunciation_quick_default_3s_cap_accepts_two_syllable_wavs(self) -> None:
        client = TestClient(service.app)
        prev_scorer = getattr(service.app.state, "pron_scorer", None)
        try:
            service.app.state.pron_scorer = make_synthetic_scorer_for_spoken_phrase("lá cờ")
            wav_24s = make_wav16k_bytes(make_harmonic_speech_like(2.40))
            wav_33s = make_wav16k_bytes(make_harmonic_speech_like(3.30))

            r_ok = client.post(
                "/pronunciation/quick",
                data={"candidates": json.dumps(["lá cờ", "ná cờ"], ensure_ascii=False)},
                files={"file": ("two-syl.wav", wav_24s, "audio/wav")},
            )
            self.assertEqual(r_ok.status_code, 200)
            self.assertEqual(r_ok.json()["verdict"], "CORRECT")
            self.assertEqual(r_ok.json()["matchedText"], "lá cờ")

            r_too_long = client.post(
                "/pronunciation/quick",
                data={"candidates": json.dumps(["lá cờ", "ná cờ"], ensure_ascii=False)},
                files={"file": ("too-long.wav", wav_33s, "audio/wav")},
            )
            self.assertEqual(r_too_long.status_code, 422)
            self.assertEqual(r_too_long.json()["code"], "AUDIO_TOO_LONG")
        finally:
            service.app.state.pron_scorer = prev_scorer

    def test_val_eval_94_zero_verdict_drift_and_clean_coaching_hints(self) -> None:
        manifest_path = REPO_ROOT / ".local" / "data" / "manifests" / "val_eval.jsonl"
        model_dir = REPO_ROOT / ".cache" / "models" / DEFAULT_PRON_MODEL_ID
        calib_path = model_dir / "calibration.json"
        if not manifest_path.is_file() or not calib_path.is_file():
            self.skipTest("Local val_eval.jsonl or ONNX model cache not present in this environment")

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
            res = scorer.score_payload(
                raw_bytes,
                row["targetText"],
                row.get("learnerProfile", "NORTH_STANDARD"),
            )
            self.assertIsNone(_ADULT_JARGON_RE.search(res["coachingHint"]))
            self.assertIsNone(_RAW_G2P_RIME_IN_QUOTES_RE.search(res["coachingHint"]))
            for syl in res["syllables"]:
                self.assertIsNone(_ADULT_JARGON_RE.search(syl["hint"]))
                self.assertIsNone(_RAW_G2P_RIME_IN_QUOTES_RE.search(syl["hint"]))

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

        # Exact calibrated val_eval parity: 0/94 verdict drift
        self.assertEqual((tp, fp, fn, tn), (43, 9, 4, 38))


if __name__ == "__main__":
    unittest.main()
