"""Unit tests for M-04 standard Vietnamese open-source reference corpus builder and holdout guards."""

from __future__ import annotations

from pathlib import Path
import json
import re
import sys
import unittest

sys.dont_write_bytecode = True

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts.data.build_standard_vietnamese_corpus import (  # noqa: E402
    GROUPS_10_SPEC,
    OUTPUT_ROOT,
    SAFE_LINGUA_LIBRE_SPEAKERS,
    assert_sacred_holdout_untouched,
    classify_10_phonological_groups,
    compute_acoustic_qc_16k,
    encode_pcm16_16k_mono_wav,
    is_clean_school_vietnamese_phrase,
    load_exclusion_registry,
)

ANONYMIZED_SPEAKER_ID_RE = re.compile(r"^[a-z0-9_-]{3,32}$")


class StandardVietnameseCorpusPipelineTests(unittest.TestCase):
    def test_sacred_holdout_guard_blocks_test_manifests(self):
        for forbidden in (
            "test.jsonl",
            "test_eval.jsonl",
            ".local/data/manifests/test.jsonl",
            ".local/data/manifests/test_eval.jsonl",
            REPO_ROOT / ".local" / "data" / "manifests" / "test.jsonl",
            REPO_ROOT / ".local" / "data" / "manifests" / "test_eval.jsonl",
        ):
            with self.subTest(path=str(forbidden)):
                with self.assertRaises(PermissionError):
                    assert_sacred_holdout_untouched(forbidden)

        # Allowed paths pass cleanly
        for allowed in (
            REPO_ROOT / ".local" / "data" / "manifests" / "train.jsonl",
            REPO_ROOT / ".local" / "data" / "manifests" / "val.jsonl",
            REPO_ROOT / ".local" / "data" / "manifests" / "val_eval.jsonl",
            OUTPUT_ROOT / "standard_vi_10groups_manifest.jsonl",
        ):
            self.assertEqual(assert_sacred_holdout_untouched(allowed), Path(allowed))

    def test_phrase_filter_and_10_phonological_group_classification(self):
        group_examples = {
            "l/n": "nón lá",
            "s/x": "ngôi sao xanh",
            "tr/ch": "con chim trắng",
            "r/d/gi": "cơn gió rì rào",
            "ng/ngh": "con nghé ngoan",
            "c/k/q": "quả cam kiến",
            "hỏi/ngã": "vất vả mãi",
            "n/ng": "bàn thắng",
            "t/c": "hạt thóc",
            "m/p": "ấm áp",
        }
        for expected_pg, phrase in group_examples.items():
            ok, norm, syls = is_clean_school_vietnamese_phrase(phrase, min_syllables=1, max_syllables=6)
            self.assertTrue(ok, f"Expected valid phrase: {phrase}")
            hits = classify_10_phonological_groups(syls)
            self.assertIn(expected_pg, hits, f"Expected {expected_pg} in {hits} for {norm}")

        # Reject digits, hyphenated foreign transliterations, and sensitive vocabulary
        for rejected in ("năm 2024", "Bô-khâu", "mặc quần lót", "vũ khí nguy hiểm", ""):
            ok, _norm, _syls = is_clean_school_vietnamese_phrase(rejected)
            self.assertFalse(ok, f"Expected rejection for: {rejected!r}")

    def test_wav16k_encoder_and_acoustic_qc_metrics(self):
        t = np.arange(16000, dtype=np.float64) / 16000.0
        # 200 ms leading silence + 600 ms clean voiced harmonic + 200 ms trailing silence
        env = np.zeros_like(t)
        env[3200:12800] = 1.0
        sig = (0.28 * np.sin(2.0 * np.pi * 220.0 * t) * env + 1e-4 * np.sin(2.0 * np.pi * 60.0 * t)).astype(
            np.float32
        )
        wav_bytes = encode_pcm16_16k_mono_wav(sig)
        self.assertEqual(wav_bytes[:4], b"RIFF")
        self.assertEqual(wav_bytes[8:12], b"WAVE")
        self.assertEqual(len(wav_bytes), 44 + 16000 * 2)

        qc = compute_acoustic_qc_16k(sig)
        self.assertAlmostEqual(qc["durationSeconds"], 1.0, places=3)
        self.assertEqual(qc["clippingRatio"], 0.0)
        self.assertGreater(qc["snrDb"], 30.0)

    def test_curated_manifest_integrity_when_present(self):
        manifest_path = OUTPUT_ROOT / "standard_vi_10groups_manifest.jsonl"
        studio_path = OUTPUT_ROOT / "studio_export_manifest_v1.json"
        if not manifest_path.is_file():
            return  # Graceful skip in fresh environment prior to running corpus download

        excluded_sha256, _urls, _pairs = load_exclusion_registry(REPO_ROOT)
        rows = [
            json.loads(line)
            for line in manifest_path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
        self.assertGreaterEqual(len(rows), 300)

        seen_ids: set[str] = set()
        seen_shas: set[str] = set()
        counts_by_pg: dict[str, int] = {}
        for row in rows:
            self.assertIs(row["childConsentFieldDataUsed"], False)
            self.assertEqual(row["sampleRateHz"], 16000)
            self.assertEqual(row["channels"], 1)
            self.assertEqual(row["bitsPerSample"], 16)
            self.assertEqual(row["qc"]["clippingRatio"], 0.0)
            self.assertGreaterEqual(row["qc"]["snrDb"], 18.0)
            self.assertNotIn(row["rawSha256"], excluded_sha256)
            self.assertNotIn(row["wav16kSha256"], excluded_sha256)
            self.assertNotIn(row["id"], seen_ids)
            self.assertNotIn(row["wav16kSha256"], seen_shas)
            seen_ids.add(row["id"])
            seen_shas.add(row["wav16kSha256"])

            spk = row["speakerId"]
            self.assertRegex(spk, ANONYMIZED_SPEAKER_ID_RE)
            self.assertIsNone(re.search(r"\d{8,}", spk))
            self.assertTrue((REPO_ROOT / row["audioPath"]).is_file())
            counts_by_pg[row["pairGroup"]] = counts_by_pg.get(row["pairGroup"], 0) + 1

        expected_pgs = {pg for pg, _, _, _ in GROUPS_10_SPEC}
        self.assertEqual(set(counts_by_pg.keys()), expected_pgs)
        for pg in expected_pgs:
            self.assertGreaterEqual(counts_by_pg[pg], 25, f"Insufficient samples in group {pg}")

        self.assertTrue(studio_path.is_file())
        studio_doc = json.loads(studio_path.read_text(encoding="utf-8"))
        self.assertEqual(studio_doc["schemaVersion"], 1)
        self.assertTrue(studio_doc["speakerDisjointVerified"])
        self.assertEqual(studio_doc["totalUploadedSamples"], len(rows))
        self.assertEqual(set(SAFE_LINGUA_LIBRE_SPEAKERS.keys()), {"Penn Zero MSSJ", "Zoopermarkt"})


if __name__ == "__main__":
    unittest.main()
