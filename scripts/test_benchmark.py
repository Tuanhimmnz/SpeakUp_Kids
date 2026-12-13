import hashlib
import io
import json
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import unicodedata
import unittest
from unittest.mock import patch
import wave

import numpy as np

SCRIPTS_DIR = Path(__file__).resolve().parent
ROOT = SCRIPTS_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from benchmark_eval import (  # noqa: E402
    compute_cer,
    compute_percentiles,
    compute_wer,
    evaluate_match,
    normalize_vi,
    summarize_benchmark_evidence,
    summarize_match_metrics,
    summarize_split_results,
)
from prepare_vietnamese_corpus import (  # noqa: E402
    DEV_MISMATCH_CASES,
    DEV_WORDS,
    HOLDOUT_MISMATCH_CASES,
    HOLDOUT_WORDS,
    LINGUA_LIBRE_CATEGORY,
    MAX_DOWNLOAD_BYTES,
    SPEAKER_A_COMMONS,
    SPEAKER_A_PSEUDONYM,
    SPEAKER_B_COMMONS,
    SPEAKER_B_PSEUDONYM,
    _SafeWikimediaRedirectHandler,
    _ensure_cli_path_inside_root,
    _http_get_bytes,
    _prepare_speaker_split,
    build_vietnamese_manifest,
    load_attestation_map,
    query_commons_metadata,
    resolve_clip_attestation,
    validate_wikimedia_url,
    write_wav_mono16k,
)


class BenchmarkEvalUnitTests(unittest.TestCase):
    def test_normalize_vi_preserves_tones_and_matches_contracts_parity(self):
        self.assertEqual(normalize_vi("Con mèo!"), "con mèo")
        nfd_cat = unicodedata.normalize("NFD", "Con   mèo,  trắng?!")
        self.assertEqual(normalize_vi(nfd_cat), "con mèo trắng")
        self.assertNotEqual(normalize_vi("con meo"), normalize_vi("con mèo"))
        self.assertNotEqual(normalize_vi("quả bóng"), normalize_vi("qua bong"))
        self.assertNotEqual(normalize_vi("không phải con mèo"), normalize_vi("con mèo"))

        # Format characters inside a syllable or at string boundaries strip cleanly before NFC
        self.assertEqual(normalize_vi("con m\u200bèo"), "con mèo")
        self.assertEqual(normalize_vi("con m\u00adèo"), "con mèo")
        self.assertEqual(normalize_vi("\ufeffcon mèo"), "con mèo")
        self.assertEqual(normalize_vi("con me\u200b\u0300o"), "con mèo")
        self.assertEqual(normalize_vi("con\u200b mèo"), "con mèo")

        # JS whitespace (\u0085, \u00a0, \u3000) and non-letter control chars (\x1c-\x1f) collapse to single space
        self.assertEqual(normalize_vi("con\x85mèo"), "con mèo")
        self.assertEqual(normalize_vi("con\x1dmèo"), "con mèo")
        for sep in ("\x1c", "\x1e", "\x1f", "\u00a0", "\u2028", "\u2029", "\u3000"):
            self.assertEqual(normalize_vi(f"con{sep}mèo"), "con mèo")

        # Format characters without an actual space must NOT invent a word boundary
        for glued in ("con\u200bmèo", "con\u00admèo", "con\ufeffmèo"):
            self.assertEqual(normalize_vi(glued), "conmèo")
            self.assertNotEqual(normalize_vi(glued), normalize_vi("con mèo"))

        for empty_variant in (None, "", "   ", "... !? ---", "\u200b\u00ad\ufeff"):
            self.assertEqual(normalize_vi(empty_variant), "")

    def test_evaluate_match_rejects_negation_and_glued_format_chars(self):
        negation = evaluate_match(
            transcript="không phải con mèo",
            quality_code="OK",
            speech_detected=True,
            accepted_answers=["con mèo"],
            gold_outcome="NEEDS_REVIEW",
        )
        self.assertEqual(negation["predictedOutcome"], "NEEDS_REVIEW")
        self.assertTrue(negation["abstained"])
        self.assertFalse(negation["falseAccept"])

        glued = evaluate_match(
            transcript="con\u200bmèo",
            quality_code="OK",
            speech_detected=True,
            accepted_answers=["con mèo"],
            gold_outcome="NEEDS_REVIEW",
        )
        self.assertEqual(glued["normalizedTranscript"], "conmèo")
        self.assertEqual(glued["predictedOutcome"], "NEEDS_REVIEW")
        self.assertTrue(glued["abstained"])

    def test_compute_wer_and_cer_normalized_and_unnormalized(self):
        ref = "And so my fellow Americans, ask not what your country can do for you."
        hyp = "And so my fellow Americans ask not what your country can do for you"
        self.assertEqual(compute_wer(ref, hyp, normalize=True), 0.0)
        self.assertEqual(compute_cer(ref, hyp, normalize=True), 0.0)
        self.assertGreater(compute_wer(ref, hyp, normalize=False), 0.0)
        self.assertGreater(compute_cer(ref, hyp, normalize=False), 0.0)

        vi_ref = "con mèo trắng"
        vi_hyp = "con meo trắng"
        self.assertAlmostEqual(compute_wer(vi_ref, vi_hyp, normalize=True), 1.0 / 3.0, places=4)
        self.assertGreater(compute_cer(vi_ref, vi_hyp, normalize=True), 0.0)

    def test_evaluate_match_and_rate_metrics(self):
        matched = evaluate_match(
            transcript="Con mèo!",
            quality_code="OK",
            speech_detected=True,
            accepted_answers=["con mèo", "chú mèo"],
            gold_outcome="TARGET_MATCHED",
        )
        self.assertEqual(matched["predictedOutcome"], "TARGET_MATCHED")
        self.assertEqual(matched["status"], "EVALUATED")
        self.assertFalse(matched["abstained"])
        self.assertFalse(matched["falseAccept"])

        abstain_tone = evaluate_match(
            transcript="con meo",
            quality_code="OK",
            speech_detected=True,
            accepted_answers=["con mèo"],
            gold_outcome="NEEDS_REVIEW",
        )
        self.assertEqual(abstain_tone["predictedOutcome"], "NEEDS_REVIEW")
        self.assertEqual(abstain_tone["status"], "NEEDS_REVIEW")
        self.assertTrue(abstain_tone["abstained"])

        rejected_quality = evaluate_match(
            transcript=None,
            quality_code="NO_SPEECH",
            speech_detected=False,
            accepted_answers=["con mèo"],
            gold_outcome="RECORD_AGAIN",
        )
        self.assertEqual(rejected_quality["predictedOutcome"], "RECORD_AGAIN")
        self.assertEqual(rejected_quality["status"], "REJECTED")

        false_accept_case = evaluate_match(
            transcript="con mèo",
            quality_code="OK",
            speech_detected=True,
            accepted_answers=["con mèo"],
            gold_outcome="NEEDS_REVIEW",
        )
        self.assertTrue(false_accept_case["falseAccept"])

        summary = summarize_match_metrics([matched, abstain_tone, rejected_quality, false_accept_case])
        self.assertEqual(summary["totalSamples"], 4)
        self.assertAlmostEqual(summary["abstainRate"], 0.25, places=4)
        self.assertAlmostEqual(summary["falseAcceptRate"], 1.0 / 3.0, places=4)
        self.assertEqual(summary["falseRejectRate"], 0.0)

    def test_compute_percentiles(self):
        stats = compute_percentiles([100.0, 200.0, 300.0, 400.0, 500.0])
        self.assertEqual(stats["p50"], 300.0)
        self.assertGreaterEqual(stats["p95"], 400.0)

    def test_audio_rejection_rate_and_split_summary_deduplicate_mismatch_wer(self):
        positive_hit = {
            "expectedQualityCode": "OK",
            "includeInAccuracyMetrics": True,
            "werNormalized": 0.0,
            "werUnnormalized": 0.5,
            "cerNormalized": 0.0,
            "cerUnnormalized": 0.125,
            "evaluation": evaluate_match("Con chó.", "OK", True, ["con chó"], "TARGET_MATCHED"),
            "warmRuns": [{"decodeMs": 2.0, "inferenceMs": 80.0, "totalMs": 82.0}],
        }
        mismatch_abstain = {
            "expectedQualityCode": "OK",
            "includeInAccuracyMetrics": False,
            "werNormalized": 0.0,
            "werUnnormalized": 0.5,
            "cerNormalized": 0.0,
            "cerUnnormalized": 0.125,
            "evaluation": evaluate_match("Con chó.", "OK", True, ["con mèo"], "NEEDS_REVIEW"),
            "warmRuns": [{"decodeMs": 2.0, "inferenceMs": 84.0, "totalMs": 86.0}],
        }
        negative_rejected = {
            "expectedQualityCode": "NO_SPEECH",
            "includeInAccuracyMetrics": False,
            "werNormalized": None,
            "werUnnormalized": None,
            "cerNormalized": None,
            "cerUnnormalized": None,
            "evaluation": evaluate_match(None, "NO_SPEECH", False, ["con mèo"], "RECORD_AGAIN"),
            "warmRuns": [{"decodeMs": 1.0, "inferenceMs": 0.0, "totalMs": 1.0}],
        }
        split_summary = summarize_split_results([positive_hit, mismatch_abstain, negative_rejected])
        self.assertEqual(split_summary["sampleCount"], 3)
        self.assertEqual(split_summary["accuracySmokeMetrics"]["evaluatedSpeechSampleCount"], 1)
        self.assertEqual(split_summary["accuracySmokeMetrics"]["exactNormalizedMatchRate"], 1.0)
        self.assertEqual(split_summary["accuracySmokeMetrics"]["meanWerNormalized"], 0.0)
        self.assertEqual(split_summary["decisionMetrics"]["falseAcceptCount"], 0)
        self.assertEqual(split_summary["decisionMetrics"]["falseAcceptDenominator"], 2)
        self.assertEqual(split_summary["decisionMetrics"]["audioRejectionCount"], 1)
        self.assertAlmostEqual(split_summary["decisionMetrics"]["audioRejectionRate"], 0.3333, places=4)

    def test_commons_cc0_license_gate_rejects_non_cc0_and_wrong_category(self):
        title = "File:LL-Q9199 (vie)-Test-mèo.wav"

        def make_response(license_name: str, categories: list[str]) -> bytes:
            return json.dumps(
                {
                    "query": {
                        "pages": {
                            "1": {
                                "title": title,
                                "categories": [{"title": c} for c in categories],
                                "imageinfo": [
                                    {
                                        "url": "https://upload.wikimedia.org/wikipedia/commons/a/ab/Test.wav",
                                        "descriptionurl": "https://commons.wikimedia.org/wiki/File:Test.wav",
                                        "size": 1024,
                                        "sha1": "a" * 40,
                                        "extmetadata": {"LicenseShortName": {"value": license_name}},
                                    }
                                ],
                            }
                        }
                    }
                }
            ).encode("utf-8")

        with patch(
            "prepare_vietnamese_corpus._http_get_bytes",
            return_value=make_response("CC0", [LINGUA_LIBRE_CATEGORY]),
        ):
            meta = query_commons_metadata([title])
            self.assertEqual(meta[title]["licenseShortName"], "CC0")

        with patch(
            "prepare_vietnamese_corpus._http_get_bytes",
            return_value=make_response("CC-BY-SA-4.0", [LINGUA_LIBRE_CATEGORY]),
        ):
            with self.assertRaisesRegex(RuntimeError, "LICENSE_NOT_CC0"):
                query_commons_metadata([title])

        with patch(
            "prepare_vietnamese_corpus._http_get_bytes",
            return_value=make_response("CC0", ["Category:Other"]),
        ):
            with self.assertRaisesRegex(RuntimeError, "COMMONS_CATEGORY_MISMATCH"):
                query_commons_metadata([title])

    def test_wikimedia_url_allowlist_max_download_bytes_and_atomic_writes(self):
        self.assertEqual(
            validate_wikimedia_url("https://commons.wikimedia.org/w/api.php?action=query"),
            "https://commons.wikimedia.org/w/api.php?action=query",
        )
        valid_audio_url = "https://upload.wikimedia.org/wikipedia/commons/4/41/LL-Q9199.wav"
        self.assertEqual(
            validate_wikimedia_url(valid_audio_url, require_upload_commons=True),
            valid_audio_url,
        )

        rejected_urls = (
            ("http://upload.wikimedia.org/wikipedia/commons/4/41/LL-Q9199.wav", True),
            ("https://evil.example.com/wikipedia/commons/4/41/LL-Q9199.wav", False),
            ("https://user:pass@upload.wikimedia.org/wikipedia/commons/4/41/LL-Q9199.wav", True),
            ("https://upload.wikimedia.org:8443/wikipedia/commons/4/41/LL-Q9199.wav", True),
            ("https://commons.wikimedia.org/wikipedia/commons/4/41/LL-Q9199.wav", True),
            ("https://upload.wikimedia.org/other/path/LL-Q9199.wav", True),
            ("https://upload.wikimedia.org/wikipedia/commons/../secret.wav", True),
            ("https://upload.wikimedia.org/wikipedia/commons/%2e%2e/secret.wav", True),
        )
        for bad_url, req_upload in rejected_urls:
            with self.assertRaises(ValueError, msg=bad_url):
                validate_wikimedia_url(bad_url, require_upload_commons=req_upload)
            with patch("urllib.request.urlopen") as urlopen_spy:
                with self.assertRaises(ValueError, msg=bad_url):
                    _http_get_bytes(bad_url, require_upload_commons=req_upload)
                urlopen_spy.assert_not_called()

        class FakeHttpResponse:
            def __init__(self, payload: bytes, final_url: str = valid_audio_url):
                self._buf = io.BytesIO(payload)
                self._final_url = final_url

            def read(self, n: int = -1) -> bytes:
                return self._buf.read(n)

            def geturl(self) -> str:
                return self._final_url

            def __enter__(self):
                return self

            def __exit__(self, exc_type, exc, tb):
                return False

        # Exact MAX_DOWNLOAD_BYTES succeeds; MAX_DOWNLOAD_BYTES + 1 raises DOWNLOAD_TOO_LARGE
        with patch(
            "urllib.request.urlopen",
            return_value=FakeHttpResponse(b"x" * MAX_DOWNLOAD_BYTES),
        ):
            exact_bytes = _http_get_bytes(valid_audio_url, require_upload_commons=True)
            self.assertEqual(len(exact_bytes), MAX_DOWNLOAD_BYTES)

        with patch(
            "urllib.request.urlopen",
            return_value=FakeHttpResponse(b"x" * (MAX_DOWNLOAD_BYTES + 1)),
        ):
            with self.assertRaisesRegex(ValueError, "DOWNLOAD_TOO_LARGE"):
                _http_get_bytes(valid_audio_url, require_upload_commons=True)

        # Redirect to non-allowlisted domain is rejected
        with patch(
            "urllib.request.urlopen",
            return_value=FakeHttpResponse(b"ok", final_url="https://attacker.invalid/wikipedia/commons/a.wav"),
        ):
            with self.assertRaisesRegex(ValueError, "UNSAFE_URL_HOST"):
                _http_get_bytes(valid_audio_url, require_upload_commons=True)

        # Atomic WAV write leaves zero temporary files behind
        (ROOT / ".cache").mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=ROOT / ".cache", prefix="vi-atomic-wav-") as temp_dir:
            target_wav = Path(temp_dir) / "atomic_test.wav"
            sha = write_wav_mono16k(target_wav, np.zeros(8000, dtype=np.int16))
            self.assertTrue(target_wav.is_file())
            self.assertEqual(len(sha), 64)
            self.assertEqual(list(Path(temp_dir).glob("*.tmp*")), [])
            self.assertEqual(list(Path(temp_dir).glob(".*.tmp*")), [])

    def test_vietnamese_manifest_invariants_speaker_disjoint_and_cc0(self):
        manifest_path = ROOT / "docs" / "evidence" / "vietnamese-benchmark-manifest.json"
        if not manifest_path.is_file():
            self.skipTest("Vietnamese benchmark manifest not generated yet")
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        self.assertEqual(manifest["datasetStatus"], "ADULT_VIETNAMESE_CC0_OPEN_CORPUS")
        self.assertEqual(manifest["childBenchmarkStatus"], "NOT_VERIFIED_NO_CHILD_CONSENT_DATASET")
        self.assertEqual(manifest["license"], "CC0-1.0")

        records = manifest["records"]
        dev = [r for r in records if r["split"] == "dev"]
        holdout = [r for r in records if r["split"] == "holdout"]
        negative = [r for r in records if r["split"] == "negative"]

        dev_positive = [r for r in dev if r["recordKind"] == "positive_target"]
        dev_mismatch = [r for r in dev if r["recordKind"] == "mismatch_target"]
        holdout_positive = [r for r in holdout if r["recordKind"] == "positive_target"]
        holdout_mismatch = [r for r in holdout if r["recordKind"] == "mismatch_target"]

        self.assertGreaterEqual(len(dev_positive), 12)
        self.assertGreaterEqual(len(dev_mismatch), 3)
        self.assertGreaterEqual(len(holdout_positive), 12)
        self.assertGreaterEqual(len(holdout_mismatch), 3)
        self.assertEqual(len(negative), 5)

        dev_speakers = {r["speakerPseudonym"] for r in dev}
        holdout_speakers = {r["speakerPseudonym"] for r in holdout}
        self.assertTrue(dev_speakers.isdisjoint(holdout_speakers))

        dev_paths = {r["relativePath"] for r in dev}
        holdout_paths = {r["relativePath"] for r in holdout}
        self.assertTrue(dev_paths.isdisjoint(holdout_paths))

        for rec in records:
            self.assertEqual(rec["license"], "CC0-1.0")
            self.assertIn(rec["ageGroup"], {"ADULT", "SYNTHETIC"})
            self.assertGreaterEqual(rec["durationSeconds"], 0.45)
            self.assertLessEqual(rec["durationSeconds"], 14.5)

    def test_summarize_benchmark_evidence_matches_v2_manifest_and_report_exactly(self):
        manifest_path = ROOT / "docs" / "evidence" / "vietnamese-benchmark-v2-manifest.json"
        report_path = ROOT / "docs" / "evidence" / "vietnamese-asr-benchmark-v2-2026-10-29.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        report = json.loads(report_path.read_text(encoding="utf-8"))

        summary = summarize_benchmark_evidence(manifest, report)

        self.assertEqual(summary["totalTestCases"], 93)
        self.assertEqual(summary["uniqueAudioCount"], 78)
        self.assertEqual(summary["reusedAudioCaseCount"], 15)
        self.assertEqual(
            summary["recordKindCounts"],
            {
                "positive_target": 70,
                "mismatch_tone_minimal_pair": 9,
                "mismatch_target": 6,
                "negative_synthetic": 8,
            },
        )
        self.assertEqual(summary["positiveTargetBySplit"], {"dev": 20, "holdout": 50})
        self.assertEqual(summary["splitCounts"], {"dev": 20, "holdout": 65, "negative": 8})
        self.assertEqual(summary["uniqueAudioBySplit"], {"dev": 20, "holdout": 50, "negative": 8})
        self.assertEqual(
            summary["speakersBySplit"],
            {
                "dev": ["vi-adult-cc0-spkA"],
                "holdout": ["vi-adult-cc0-spkB"],
                "negative": [],
            },
        )
        self.assertEqual(summary["speakerCountBySplit"], {"dev": 1, "holdout": 1, "negative": 0})
        self.assertEqual(summary["crossSplitAudioOverlapCount"], 0)
        self.assertEqual(summary["crossSplitSpeakerOverlapCount"], 0)
        self.assertEqual(summary["childBenchmarkStatus"], "NOT_VERIFIED_NO_CHILD_CONSENT_DATASET")

        expected_models = (
            "tiny",
            "base",
            "phowhisper-tiny",
            "phowhisper-base",
            "phowhisper-tiny-vi-short",
        )
        self.assertEqual(tuple(summary["modelOrder"]), expected_models)

        # Verify phowhisper-tiny-vi-short exact fractions, Macro & Micro WER/CER, FAR breakdown, and latency
        short_model = summary["models"]["phowhisper-tiny-vi-short"]
        self.assertEqual(short_model["accuracy"]["overall"]["exactMatchFraction"], "42/70")
        self.assertEqual(short_model["accuracy"]["overall"]["exactMatchRate"], 0.6)
        self.assertEqual(short_model["accuracy"]["bySplit"]["holdout"]["exactMatchFraction"], "27/50")
        self.assertEqual(short_model["accuracy"]["bySplit"]["holdout"]["exactMatchRate"], 0.54)
        self.assertEqual(short_model["accuracy"]["bySplit"]["dev"]["exactMatchFraction"], "15/20")
        self.assertEqual(short_model["accuracy"]["bySplit"]["dev"]["exactMatchRate"], 0.75)

        self.assertEqual(short_model["accuracy"]["overall"]["macroWerNormalized"], 0.3524)
        self.assertEqual(short_model["accuracy"]["overall"]["macroCerNormalized"], 0.1878)
        self.assertEqual(short_model["accuracy"]["overall"]["microWerNormalizedFraction"], "30/96")
        self.assertEqual(short_model["accuracy"]["overall"]["microWerNormalized"], 0.3125)
        self.assertEqual(short_model["accuracy"]["overall"]["microCerNormalizedFraction"], "50/339")
        self.assertEqual(short_model["accuracy"]["overall"]["microCerNormalized"], 0.1475)
        self.assertEqual(short_model["accuracy"]["bySplit"]["holdout"]["microWerNormalizedFraction"], "25/63")
        self.assertEqual(short_model["accuracy"]["bySplit"]["holdout"]["microWerNormalized"], 0.3968)
        self.assertEqual(short_model["accuracy"]["bySplit"]["holdout"]["microCerNormalizedFraction"], "45/221")
        self.assertEqual(short_model["accuracy"]["bySplit"]["holdout"]["microCerNormalized"], 0.2036)

        # Verify phowhisper-tiny baseline fractions & Macro/Micro WER/CER
        pho_tiny = summary["models"]["phowhisper-tiny"]
        self.assertEqual(pho_tiny["accuracy"]["overall"]["exactMatchFraction"], "39/70")
        self.assertEqual(pho_tiny["accuracy"]["overall"]["exactMatchRate"], 0.5571)
        self.assertEqual(pho_tiny["accuracy"]["bySplit"]["holdout"]["exactMatchFraction"], "24/50")
        self.assertEqual(pho_tiny["accuracy"]["bySplit"]["holdout"]["exactMatchRate"], 0.48)
        self.assertEqual(pho_tiny["accuracy"]["overall"]["macroWerNormalized"], 0.4238)
        self.assertEqual(pho_tiny["accuracy"]["overall"]["microWerNormalizedFraction"], "35/96")
        self.assertEqual(pho_tiny["accuracy"]["overall"]["microWerNormalized"], 0.3646)
        self.assertEqual(pho_tiny["accuracy"]["overall"]["microCerNormalizedFraction"], "58/339")
        self.assertEqual(pho_tiny["accuracy"]["overall"]["microCerNormalized"], 0.1711)

        # Verify disaggregated False Accept Rate across 9 + 6 + 8 = 23 non-matching cases
        for zero_fa_name in ("tiny", "phowhisper-tiny", "phowhisper-tiny-vi-short"):
            fa = summary["models"][zero_fa_name]["falseAcceptBreakdown"]
            self.assertEqual(fa["byRecordKind"]["mismatch_tone_minimal_pair"]["fraction"], "0/9")
            self.assertEqual(fa["byRecordKind"]["mismatch_target"]["fraction"], "0/6")
            self.assertEqual(fa["byRecordKind"]["negative_synthetic"]["fraction"], "0/8")
            self.assertEqual(fa["byRecordKind"]["negative_synthetic"]["audioRejectionFraction"], "8/8")
            self.assertEqual(fa["holdoutSpeechMismatch"]["fraction"], "0/15")
            self.assertEqual(fa["allNonMatching"]["fraction"], "0/23")
            self.assertEqual(
                fa["allNonMatching"]["compositionByRecordKind"],
                {
                    "mismatch_tone_minimal_pair": 9,
                    "mismatch_target": 6,
                    "negative_synthetic": 8,
                },
            )

        for base_fa_name in ("base", "phowhisper-base"):
            fa = summary["models"][base_fa_name]["falseAcceptBreakdown"]
            self.assertEqual(fa["byRecordKind"]["mismatch_tone_minimal_pair"]["fraction"], "1/9")
            self.assertEqual(fa["byRecordKind"]["mismatch_tone_minimal_pair"]["falseAcceptRate"], 0.1111)
            self.assertEqual(fa["byRecordKind"]["mismatch_target"]["fraction"], "0/6")
            self.assertEqual(fa["byRecordKind"]["negative_synthetic"]["fraction"], "0/8")
            self.assertEqual(fa["byRecordKind"]["negative_synthetic"]["audioRejectionFraction"], "8/8")
            self.assertEqual(fa["holdoutSpeechMismatch"]["fraction"], "1/15")
            self.assertEqual(fa["holdoutSpeechMismatch"]["falseAcceptRate"], 0.0667)
            self.assertEqual(fa["allNonMatching"]["fraction"], "1/23")
            self.assertEqual(fa["allNonMatching"]["falseAcceptRate"], 0.0435)

        # Verify stage-by-stage local speech service latency metrics
        for model_name in expected_models:
            lat = summary["models"][model_name]["latencyMs"]
            self.assertEqual(lat["scope"], "LOCAL_SPEECH_SERVICE_INTERNAL_ONLY")
            self.assertIn("services/speech", lat["scopeNote"])
            self.assertGreater(lat["speechSamplesOnly"]["decode"]["p50"], 0.0)
            self.assertGreater(lat["speechSamplesOnly"]["inference"]["p50"], 0.0)
            self.assertGreater(lat["speechSamplesOnly"]["total"]["p50"], 0.0)
            self.assertGreater(lat["allSamples"]["total"]["p50"], 0.0)

        self.assertEqual(short_model["latencyMs"]["speechSamplesOnly"]["decode"]["p50"], 6.614)
        self.assertEqual(short_model["latencyMs"]["speechSamplesOnly"]["inference"]["p50"], 251.284)
        self.assertEqual(short_model["latencyMs"]["speechSamplesOnly"]["total"]["p50"], 258.33)
        self.assertEqual(short_model["latencyMs"]["speechSamplesOnly"]["total"]["p95"], 288.42)
        self.assertEqual(short_model["latencyMs"]["allSamples"]["total"]["p50"], 254.75)

        # Fail-closed check if report sampleCount is tampered
        tampered = {**report, "sampleCount": 92}
        with self.assertRaisesRegex(ValueError, "SAMPLE_COUNT_MISMATCH"):
            summarize_benchmark_evidence(manifest, tampered)

    def test_benchmark_report_and_research_docs_honesty_invariants(self):
        report_md = (ROOT / "docs" / "ai" / "benchmark-report.md").read_text(encoding="utf-8")
        self.assertNotIn("từ `13` lên `23`", report_md)
        self.assertNotIn("từ 13 lên 23", report_md)

        required_report_tokens = (
            "93",
            "78",
            "mismatch_tone_minimal_pair",
            "mismatch_target",
            "negative_synthetic",
            "27/50",
            "39/70",
            "42/70",
            "vi-adult-cc0-spkA",
            "vi-adult-cc0-spkB",
            "Macro WER",
            "Micro WER",
            "Macro CER",
            "Micro CER",
            "speechSamplesOnly.decode",
            "speechSamplesOnly.inference",
            "speechSamplesOnly.total",
            "allSamples.total",
            "NOT_VERIFIED_NO_CHILD_CONSENT_DATASET",
        )
        for token in required_report_tokens:
            self.assertIn(token, report_md, msg=f"Missing required token in benchmark-report.md: {token}")

        corpora_md = (
            ROOT / "docs" / "research" / "vietnamese-speech-corpora-and-training.md"
        ).read_text(encoding="utf-8")
        license_md = (ROOT / "docs" / "research" / "dataset-license.md").read_text(encoding="utf-8")
        for doc_name, content in (
            ("vietnamese-speech-corpora-and-training.md", corpora_md),
            ("dataset-license.md", license_md),
        ):
            self.assertIn("159", content, msg=doc_name)
            self.assertIn("187", content, msg=doc_name)
            self.assertIn("CURATED_CC0_VIETNAMESE_SEEDS", content, msg=doc_name)
            self.assertIn("npm run audio:verify", content, msg=doc_name)
            self.assertIn("UNKNOWN_UPSTREAM_AGE", content, msg=doc_name)

    def test_prepare_vietnamese_corpus_unattested_and_attested_modes(self):
        # Create a valid 0.6s 16kHz PCM16 mono WAV buffer in memory for hermetic offline testing
        buf = io.BytesIO()
        tone = (np.sin(2.0 * np.pi * 220.0 * (np.arange(9600) / 16000.0)) * 8000.0).astype("<i2")
        with wave.open(buf, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(16000)
            wf.writeframes(tone.tobytes())
        wav_bytes = buf.getvalue()
        wav_sha1 = hashlib.sha1(wav_bytes).hexdigest()

        def fake_query_commons(file_titles: list[str]) -> dict[str, dict]:
            return {
                t: {
                    "title": t,
                    "downloadUrl": "https://upload.wikimedia.org/wikipedia/commons/1/11/Mock.wav",
                    "descriptionUrl": "https://commons.wikimedia.org/wiki/File:Mock.wav",
                    "size": len(wav_bytes),
                    "sha1": wav_sha1,
                    "licenseShortName": "CC0",
                }
                for t in file_titles
            }

        (ROOT / ".cache").mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=ROOT / ".cache", prefix="vi-attest-test-") as tmp:
            tmp_dir = Path(tmp)
            unattested_out = tmp_dir / "unattested-manifest.json"
            attested_out = tmp_dir / "attested-manifest.json"
            attestations_json = tmp_dir / "attestations.json"

            with (
                patch("prepare_vietnamese_corpus.query_commons_metadata", side_effect=fake_query_commons),
                patch("prepare_vietnamese_corpus._http_get_bytes", return_value=wav_bytes),
            ):
                # Mode 1: Unattested (no attestation_map)
                unattested = build_vietnamese_manifest(
                    manifest_path=unattested_out,
                    overwrite=True,
                    attestation_map=None,
                    corpus_dir=tmp_dir / "corpus-unattested",
                )
                self.assertEqual(unattested["datasetStatus"], "OPEN_VIETNAMESE_CC0_UNATTESTED_UPSTREAM")
                self.assertEqual(unattested["attestationMode"], "UNATTESTED_UPSTREAM_METADATA_ONLY")
                speech_unattested = [
                    r for r in unattested["records"] if r["recordKind"] != "negative_synthetic"
                ]
                self.assertGreater(len(speech_unattested), 0)
                for rec in speech_unattested:
                    self.assertEqual(rec["ageGroup"], "UNKNOWN_UPSTREAM_AGE")
                    self.assertEqual(rec["speakerAgeAttestation"], "UNVERIFIED_WIKIMEDIA_CONTRIBUTOR")
                    self.assertIsNone(rec["humanVerifiedTranscript"])
                    self.assertIsNone(rec["groundTruthTranscript"])
                    self.assertEqual(rec["transcriptVerificationStatus"], "UPSTREAM_FILENAME_PROMPT_ONLY")
                    self.assertTrue(bool(rec["promptTranscript"]))
                    self.assertFalse(rec["includeInAccuracyMetrics"])

                # Mode 2: Explicit attestation_map loaded from JSON
                raw_att_map: dict[str, dict] = {}
                for slug, word in DEV_WORDS:
                    raw_att_map[f"dev:{slug}"] = {
                        "adultSpeakerVerified": True,
                        "humanVerifiedTranscript": word,
                        "speakerPseudonym": SPEAKER_A_PSEUDONYM,
                    }
                for slug, word in HOLDOUT_WORDS:
                    raw_att_map[f"holdout:{slug}"] = {
                        "adultSpeakerVerified": True,
                        "humanVerifiedTranscript": word,
                        "speakerPseudonym": SPEAKER_B_PSEUDONYM,
                    }
                attestations_json.write_text(
                    json.dumps({"attestations": raw_att_map}, ensure_ascii=False, indent=2),
                    encoding="utf-8",
                )
                loaded_map = load_attestation_map(attestations_json)

                attested = build_vietnamese_manifest(
                    manifest_path=attested_out,
                    overwrite=True,
                    attestation_map=loaded_map,
                    corpus_dir=tmp_dir / "corpus-attested",
                )
                self.assertEqual(attested["datasetStatus"], "ADULT_VIETNAMESE_CC0_OPEN_CORPUS")
                self.assertEqual(attested["attestationMode"], "HUMAN_ATTESTED")
                speech_attested = [
                    r for r in attested["records"] if r["recordKind"] != "negative_synthetic"
                ]
                for rec in speech_attested:
                    self.assertEqual(rec["ageGroup"], "ADULT")
                    self.assertEqual(rec["speakerAgeAttestation"], "ATTESTED_ADULT_CONTRIBUTOR")
                    self.assertEqual(rec["humanVerifiedTranscript"], rec["promptTranscript"])
                    self.assertEqual(rec["groundTruthTranscript"], rec["promptTranscript"])
                    self.assertEqual(rec["transcriptVerificationStatus"], "HUMAN_LISTENER_ATTESTED")
                    if rec["recordKind"] == "positive_target":
                        self.assertTrue(rec["includeInAccuracyMetrics"])

            # Tone-stripped attestation transcript must NOT pass as HUMAN_LISTENER_ATTESTED
            tone_mismatch_att = resolve_clip_attestation(
                word="con mèo",
                split_name="dev",
                slug="con_cho",
                speaker_pseudonym=SPEAKER_A_PSEUDONYM,
                wikimedia_title=f"File:LL-Q9199 (vie)-{SPEAKER_A_COMMONS}-con mèo.wav",
                attestation_map={
                    "dev:con_cho": {
                        "adultSpeakerVerified": True,
                        "humanVerifiedTranscript": "con meo",
                    }
                },
            )
            self.assertEqual(tone_mismatch_att["ageGroup"], "ADULT")
            self.assertIsNone(tone_mismatch_att["humanVerifiedTranscript"])
            self.assertEqual(
                tone_mismatch_att["transcriptVerificationStatus"],
                "UPSTREAM_FILENAME_PROMPT_ONLY",
            )

            # Child speech flag in attestation map fails closed immediately
            with self.assertRaisesRegex(ValueError, "CHILD_SPEECH_FORBIDDEN_IN_OPEN_CORPUS"):
                resolve_clip_attestation(
                    word="mèo",
                    split_name="holdout",
                    slug="meo",
                    speaker_pseudonym=SPEAKER_B_PSEUDONYM,
                    wikimedia_title=f"File:LL-Q9199 (vie)-{SPEAKER_B_COMMONS}-mèo.wav",
                    attestation_map={"holdout:meo": {"isChildSpeech": True}},
                )

    def test_curated_159_wav_audit_and_offline_verify_only_fail_closed(self):
        manifest_path = ROOT / "docs" / "evidence" / "curated-vietnamese-audio-manifest.json"
        public_root = ROOT / "apps" / "web" / "public"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

        self.assertIs(manifest["childData"], False)
        self.assertEqual(manifest["mediaSource"], "CURATED_CC0")
        self.assertEqual(manifest["mediaLicense"], "CC0-1.0")
        items = manifest["items"]
        self.assertEqual(len(items), 159)
        self.assertEqual(manifest.get("totalItems"), 159)

        seen_slugs: set[str] = set()
        for item in items:
            slug = item["slug"]
            self.assertNotIn(slug, seen_slugs)
            seen_slugs.add(slug)

            # Provenance & license gates: Wikimedia Commons CC0-1.0 only, zero SYNTHETIC_TTS
            self.assertEqual(item["mediaSource"], "CURATED_CC0")
            self.assertNotEqual(item["mediaSource"], "SYNTHETIC_TTS")
            self.assertEqual(item["mediaLicense"], "CC0-1.0")
            self.assertEqual(item.get("licenseShortName"), "CC0")
            self.assertTrue(
                item["sourceUrl"].startswith("https://upload.wikimedia.org/wikipedia/commons/"),
                msg=slug,
            )
            self.assertTrue(
                item.get("wikimediaPageUrl", "").startswith("https://commons.wikimedia.org/wiki/File:"),
                msg=slug,
            )
            self.assertEqual(item.get("asrSampleRate"), 16000, msg=slug)
            self.assertEqual(item["publicPath"], f"/audio/curated-vi/{slug}.wav")

            wav_path = public_root / item["publicPath"].lstrip("/")
            self.assertTrue(wav_path.is_file(), msg=f"Missing curated WAV on disk: {wav_path}")
            raw_bytes = wav_path.read_bytes()
            self.assertEqual(len(raw_bytes), item["byteLength"], msg=slug)
            self.assertEqual(hashlib.sha256(raw_bytes).hexdigest(), item["wavSha256"], msg=slug)
            self.assertEqual(hashlib.sha1(raw_bytes).hexdigest(), item["upstreamSha1"], msg=slug)

            # RIFF/WAVE PCM16 mono header & waveform quality audit
            self.assertEqual(raw_bytes[0:4], b"RIFF", msg=slug)
            self.assertEqual(raw_bytes[8:12], b"WAVE", msg=slug)
            with wave.open(io.BytesIO(raw_bytes), "rb") as wf:
                self.assertEqual(wf.getcomptype(), "NONE", msg=slug)
                self.assertEqual(wf.getnchannels(), 1, msg=slug)
                self.assertEqual(wf.getsampwidth(), 2, msg=slug)
                self.assertEqual(wf.getframerate(), item["sampleRate"], msg=slug)
                self.assertIn(wf.getframerate(), {16000, 44100, 48000}, msg=slug)
                n_frames = wf.getnframes()
                duration_s = n_frames / float(wf.getframerate())
                self.assertGreaterEqual(duration_s, 0.5, msg=slug)
                self.assertLessEqual(duration_s, 6.0, msg=slug)
                self.assertAlmostEqual(duration_s, float(item["durationSeconds"]), delta=0.005, msg=slug)
                pcm = np.frombuffer(wf.readframes(n_frames), dtype="<i2").astype(np.float64) / 32768.0
                rms = float(np.sqrt(np.mean(pcm * pcm)))
                clipping = float(np.mean(np.abs(pcm) >= 0.99))
                self.assertGreaterEqual(rms, 0.005, msg=slug)
                self.assertLessEqual(clipping, 0.05, msg=slug)

            # Also verify PCM audioFormat == 1 in fmt chunk
            offset = 12
            found_fmt = False
            while offset + 8 <= len(raw_bytes):
                chunk_id = raw_bytes[offset : offset + 4]
                chunk_size = struct.unpack_from("<I", raw_bytes, offset + 4)[0]
                if chunk_id == b"fmt ":
                    audio_fmt, ch, sr = struct.unpack_from("<HHI", raw_bytes, offset + 8)
                    bits = struct.unpack_from("<H", raw_bytes, offset + 22)[0]
                    self.assertEqual(audio_fmt, 1, msg=slug)
                    self.assertEqual(ch, 1, msg=slug)
                    self.assertEqual(bits, 16, msg=slug)
                    self.assertEqual(sr, item["sampleRate"], msg=slug)
                    found_fmt = True
                    break
                offset += 8 + chunk_size + (chunk_size % 2)
            self.assertTrue(found_fmt, msg=slug)

        # Verify `scripts/sync-curated-vietnamese-audio.ts --verify-only` offline & fail-closed behavior
        node_bin = shutil.which("node")
        tsx_cli = ROOT / "node_modules" / "tsx" / "dist" / "cli.mjs"
        self.assertIsNotNone(node_bin, "Node.js binary is required to verify sync-curated-vietnamese-audio.ts")
        self.assertTrue(tsx_cli.is_file(), f"tsx CLI missing at {tsx_cli}")

        (ROOT / ".cache").mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=ROOT / ".cache", prefix="curated-verify-only-") as tmp:
            tmp_dir = Path(tmp)
            no_net_preload = tmp_dir / "forbid-network.mjs"
            no_net_preload.write_text(
                "\n".join(
                    [
                        "import http from 'node:http';",
                        "import https from 'node:https';",
                        "import dns from 'node:dns';",
                        "const block = () => { throw new Error('NETWORK_ACCESS_FORBIDDEN_IN_VERIFY_ONLY'); };",
                        "globalThis.fetch = async () => block();",
                        "http.request = block;",
                        "http.get = block;",
                        "https.request = block;",
                        "https.get = block;",
                        "dns.lookup = block;",
                    ]
                ),
                encoding="utf-8",
            )

            # 1) Real CLI `--verify-only` against the 159-item curated manifest succeeds with zero network access
            cli_proc = subprocess.run(
                [
                    str(node_bin),
                    "--import",
                    no_net_preload.as_uri(),
                    str(tsx_cli),
                    str(ROOT / "scripts" / "sync-curated-vietnamese-audio.ts"),
                    "--verify-only",
                ],
                cwd=ROOT,
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=30,
            )
            self.assertEqual(cli_proc.returncode, 0, msg=cli_proc.stderr)
            self.assertIn("total=159, skippedVerified=159, downloadedVerified=0", cli_proc.stdout)
            self.assertNotIn("NETWORK_ACCESS_FORBIDDEN_IN_VERIFY_ONLY", cli_proc.stderr)

            # Build isolated 12-item temporary manifest + publicRoot to test fail-closed missing & corrupted WAVs
            subset_items = items[:12]
            temp_public = tmp_dir / "public"
            (temp_public / "audio" / "curated-vi").mkdir(parents=True, exist_ok=True)
            for sub in subset_items:
                src_wav = public_root / sub["publicPath"].lstrip("/")
                dst_wav = temp_public / sub["publicPath"].lstrip("/")
                shutil.copyfile(src_wav, dst_wav)

            temp_manifest = tmp_dir / "temp-curated-manifest.json"
            temp_manifest.write_text(
                json.dumps(
                    {
                        "schemaVersion": 2,
                        "childData": False,
                        "mediaSource": "CURATED_CC0",
                        "mediaLicense": "CC0-1.0",
                        "items": subset_items,
                    },
                    ensure_ascii=False,
                    indent=2,
                ),
                encoding="utf-8",
            )

            runner_script = tmp_dir / "run-verify-only.ts"
            runner_script.write_text(
                "\n".join(
                    [
                        f"import {{ syncCuratedVietnameseAudio }} from {(ROOT / 'scripts' / 'sync-curated-vietnamese-audio.ts').as_uri()!r};",
                        "const [manifestPath, publicRoot] = process.argv.slice(2);",
                        "await syncCuratedVietnameseAudio({ manifestPath, publicRoot, verifyOnly: true });",
                    ]
                ),
                encoding="utf-8",
            )

            def run_temp_verify() -> subprocess.CompletedProcess[str]:
                return subprocess.run(
                    [
                        str(node_bin),
                        "--import",
                        no_net_preload.as_uri(),
                        str(tsx_cli),
                        str(runner_script),
                        str(temp_manifest),
                        str(temp_public),
                    ],
                    cwd=ROOT,
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    timeout=30,
                )

            # Baseline temp manifest passes offline
            ok_proc = run_temp_verify()
            self.assertEqual(ok_proc.returncode, 0, msg=ok_proc.stderr)

            # 2) Corrupted WAV payload (flipped bytes, same file size) fails closed with HASH_MISMATCH_ON_DISK and zero network calls
            target_slug = subset_items[0]["slug"]
            target_wav_path = temp_public / subset_items[0]["publicPath"].lstrip("/")
            original_wav_bytes = target_wav_path.read_bytes()
            corrupted_bytes = bytearray(original_wav_bytes)
            corrupted_bytes[-1] ^= 0xFF
            target_wav_path.write_bytes(bytes(corrupted_bytes))

            corrupt_proc = run_temp_verify()
            self.assertNotEqual(corrupt_proc.returncode, 0)
            combined_corrupt_err = corrupt_proc.stdout + "\n" + corrupt_proc.stderr
            self.assertIn(f"HASH_MISMATCH_ON_DISK:{target_slug}", combined_corrupt_err)
            self.assertNotIn("NETWORK_ACCESS_FORBIDDEN_IN_VERIFY_ONLY", combined_corrupt_err)

            # 3) Missing WAV on disk fails closed with MISSING_ON_DISK and zero network calls
            target_wav_path.unlink()
            missing_proc = run_temp_verify()
            self.assertNotEqual(missing_proc.returncode, 0)
            combined_missing_err = missing_proc.stdout + "\n" + missing_proc.stderr
            self.assertIn(f"MISSING_ON_DISK:{target_slug}", combined_missing_err)
            self.assertNotIn("NETWORK_ACCESS_FORBIDDEN_IN_VERIFY_ONLY", combined_missing_err)

            # 4) Invalid RIFF/WAVE header (even if manifest hash matches) fails closed with INVALID_RIFF_WAVE_HEADER
            bad_header_bytes = b"NOT_RIFF_WAVE" + b"\x00" * 100
            target_wav_path.write_bytes(bad_header_bytes)
            bad_items = [dict(subset_items[0]), *subset_items[1:]]
            bad_items[0]["wavSha256"] = hashlib.sha256(bad_header_bytes).hexdigest()
            bad_items[0]["byteLength"] = len(bad_header_bytes)
            temp_manifest.write_text(
                json.dumps(
                    {
                        "schemaVersion": 2,
                        "childData": False,
                        "mediaSource": "CURATED_CC0",
                        "mediaLicense": "CC0-1.0",
                        "items": bad_items,
                    },
                    ensure_ascii=False,
                    indent=2,
                ),
                encoding="utf-8",
            )
            bad_header_proc = run_temp_verify()
            self.assertNotEqual(bad_header_proc.returncode, 0)
            combined_header_err = bad_header_proc.stdout + "\n" + bad_header_proc.stderr
            self.assertIn("INVALID_RIFF_WAVE_HEADER", combined_header_err)
            self.assertNotIn("NETWORK_ACCESS_FORBIDDEN_IN_VERIFY_ONLY", combined_header_err)

    def test_legacy_asr_benchmark_table_and_redirect_preconnect_guard(self):
        import urllib.request

        # RP-F1: Section 4 of docs/ai/benchmark-report.md must match docs/evidence/asr-benchmark.json P50 tiny/base exactly
        legacy_json = json.loads((ROOT / "docs" / "evidence" / "asr-benchmark.json").read_text(encoding="utf-8"))
        md_text = (ROOT / "docs" / "ai" / "benchmark-report.md").read_text(encoding="utf-8")
        models_by_name = {m["configuration"]["model"]: m for m in legacy_json["models"]}
        tiny_samples = {s["sampleId"]: s for s in models_by_name["tiny"]["samples"]}
        base_samples = {s["sampleId"]: s for s in models_by_name["base"]["samples"]}
        for sample_id in (
            "jfk-wav-16k-matched",
            "jfk-webm-opus-48k-matched",
            "jfk-m4a-aac-44k-matched",
            "jfk-wav-16k-nonmatching-target",
            "synthetic-silence-16k",
            "synthetic-clipped-16k",
        ):
            t_p50 = tiny_samples[sample_id]["latencySummaryMs"]["total"]["p50"]
            b_p50 = base_samples[sample_id]["latencySummaryMs"]["total"]["p50"]
            expected_cell = f"`{t_p50:.3f} ms` / `{b_p50:.3f} ms`"
            self.assertIn(
                expected_cell,
                md_text,
                f"benchmark-report.md Section 4 mismatch for {sample_id}: expected {expected_cell}",
            )

        # RS-F6: _SafeWikimediaRedirectHandler validates redirect targets BEFORE connecting and caps hops
        handler = _SafeWikimediaRedirectHandler(require_upload_commons=True, max_hops=2)
        origin_req = urllib.request.Request(
            "https://upload.wikimedia.org/wikipedia/commons/a/ab/LL-Q9199_%28vie%29-a.wav"
        )
        with self.assertRaisesRegex(ValueError, "UNSAFE_URL_HOST"):
            handler.redirect_request(
                origin_req,
                None,
                302,
                "Found",
                {},
                "https://attacker.invalid/wikipedia/commons/evil.wav",
            )

        handler2 = _SafeWikimediaRedirectHandler(require_upload_commons=True, max_hops=2)
        next_req1 = handler2.redirect_request(
            origin_req,
            None,
            302,
            "Found",
            {},
            "https://upload.wikimedia.org/wikipedia/commons/c/cd/LL-Q9199_%28vie%29-b.wav",
        )
        self.assertIsNotNone(next_req1)
        next_req2 = handler2.redirect_request(
            next_req1,
            None,
            302,
            "Found",
            {},
            "https://upload.wikimedia.org/wikipedia/commons/e/ef/LL-Q9199_%28vie%29-c.wav",
        )
        self.assertIsNotNone(next_req2)
        with self.assertRaisesRegex(ValueError, "TOO_MANY_REDIRECTS"):
            handler2.redirect_request(
                next_req2,
                None,
                302,
                "Found",
                {},
                "https://upload.wikimedia.org/wikipedia/commons/1/12/LL-Q9199_%28vie%29-d.wav",
            )

        with self.assertRaisesRegex(ValueError, "OUT_MANIFEST_OUTSIDE_WORKSPACE"):
            _ensure_cli_path_inside_root(Path("../outside_manifest.json"), "OUT_MANIFEST")

    def test_v13_benchmark_and_corpus_hardening(self):
        from benchmark_eval import (
            _is_expected_ok_quality,
            validate_real_model_provenance,
        )
        from prepare_vietnamese_corpus import format_curated_cc0_speaker_alias

        # [BE-STD-02] Quality rejection derived from expectedQualityCode / expected_quality_code, not filename
        self.assertTrue(_is_expected_ok_quality({"relativePath": "silence.wav", "expected_quality_code": "OK"}))
        self.assertFalse(_is_expected_ok_quality({"relativePath": "speech.wav", "expected_quality_code": "NO_SPEECH"}))
        self.assertFalse(_is_expected_ok_quality({"relativePath": "speech.wav", "expectedQualityCode": "CLIPPED"}))

        # [BE-STD-14] Provenance check verifies model != fallback-deterministic
        self.assertFalse(validate_real_model_provenance({"provider": "faster-whisper", "model": "fallback-deterministic"}))
        self.assertTrue(validate_real_model_provenance({"provider": "faster-whisper", "model": "phowhisper-tiny"}))

        # [BE-STD-13] Duplicate utterance_id / id raises DUPLICATE_UTTERANCE_ID
        dup_manifest = {
            "records": [
                {"id": "dup-1", "sha256": "a" * 64, "speakerPseudonym": "vi-cc0-001", "expectedQualityCode": "OK"},
                {"id": "dup-1", "sha256": "b" * 64, "speakerPseudonym": "vi-cc0-001", "expectedQualityCode": "OK"},
            ]
        }
        with self.assertRaisesRegex(ValueError, "DUPLICATE_UTTERANCE_ID:dup-1"):
            summarize_benchmark_evidence(dup_manifest, {"sampleCount": 2, "models": []})

        # [BE-STD-07] attestation_status is PENDING_HUMAN_ATTESTATION when unattested and ATTESTED_HUMAN when attested
        unattested_manifest = {
            "attestationMode": "UNATTESTED_UPSTREAM_METADATA_ONLY",
            "reviewer_attestation_sha256": None,
            "records": [
                {
                    "id": "u-1",
                    "sha256": "a" * 64,
                    "speakerPseudonym": "vi-cc0-001",
                    "ageGroup": "UNKNOWN_UPSTREAM_AGE",
                    "transcriptVerificationStatus": "UPSTREAM_FILENAME_PROMPT_ONLY",
                    "expectedQualityCode": "OK",
                }
            ],
        }
        unattested_summary = summarize_benchmark_evidence(
            unattested_manifest, {"sampleCount": 1, "models": []}
        )
        self.assertEqual(unattested_summary["attestation_status"], "PENDING_HUMAN_ATTESTATION")

        attested_manifest = {
            "attestationMode": "HUMAN_ATTESTED",
            "reviewer_attestation_sha256": "c" * 64,
            "records": unattested_manifest["records"],
        }
        attested_summary = summarize_benchmark_evidence(
            attested_manifest, {"sampleCount": 1, "models": []}
        )
        self.assertEqual(attested_summary["attestation_status"], "ATTESTED_HUMAN")

        # [BE-STD-08, BE-STD-12, BE-STD-15] Speaker alias formatting, transcript_source, and speaker + audio_sha256 binding
        self.assertEqual(format_curated_cc0_speaker_alias(1), "vi-cc0-001")
        self.assertEqual(format_curated_cc0_speaker_alias(12), "vi-cc0-012")

        wrong_hash_att = resolve_clip_attestation(
            word="con chó",
            split_name="dev",
            slug="con_cho",
            speaker_pseudonym="vi-cc0-001",
            wikimedia_title="File:LL-Q9199 (vie)-test-con chó.wav",
            wav_sha256="1" * 64,
            attestation_map={
                "dev:con_cho": {
                    "speaker_alias": "vi-cc0-001",
                    "audio_sha256": "2" * 64,
                    "adultSpeakerVerified": True,
                    "humanVerifiedTranscript": "con chó",
                }
            },
        )
        self.assertFalse(wrong_hash_att["isFullyAttested"])
        self.assertEqual(wrong_hash_att["ageGroup"], "UNKNOWN_UPSTREAM_AGE")
        self.assertEqual(wrong_hash_att["transcript_source"], "CATALOG_TARGET_TEXT_HEURISTIC")

        matching_hash_att = resolve_clip_attestation(
            word="con chó",
            split_name="dev",
            slug="con_cho",
            speaker_pseudonym="vi-cc0-001",
            wikimedia_title="File:LL-Q9199 (vie)-test-con chó.wav",
            wav_sha256="1" * 64,
            attestation_map={
                "dev:con_cho": {
                    "speaker_alias": "vi-cc0-001",
                    "audio_sha256": "1" * 64,
                    "adultSpeakerVerified": True,
                    "humanVerifiedTranscript": "con chó",
                }
            },
        )
        self.assertTrue(matching_hash_att["isFullyAttested"])
        self.assertEqual(matching_hash_att["ageGroup"], "ADULT")
        self.assertEqual(matching_hash_att["transcript_source"], "CATALOG_TARGET_TEXT_HEURISTIC")

        # [V21] Reject empty/None provenance model, duplicate sampleId in report, non-hex SHA attestation, bool sampleCount
        self.assertFalse(validate_real_model_provenance({}))
        self.assertFalse(validate_real_model_provenance({"model": ""}))
        base_manifest = {
            "attestationMode": "UNATTESTED_UPSTREAM_METADATA_ONLY",
            "reviewer_attestation_sha256": "z" * 64,
            "records": [
                {"id": "s1", "sha256": "a" * 64, "speakerPseudonym": "vi-cc0-001", "expectedQualityCode": "OK"},
                {"id": "s2", "sha256": "b" * 64, "speakerPseudonym": "vi-cc0-001", "expectedQualityCode": "OK"},
            ],
        }
        non_hex_summary = summarize_benchmark_evidence(base_manifest, {"sampleCount": 2, "models": []})
        self.assertEqual(non_hex_summary["attestation_status"], "PENDING_HUMAN_ATTESTATION")
        with self.assertRaisesRegex(ValueError, "SAMPLE_COUNT_MISMATCH"):
            summarize_benchmark_evidence(base_manifest, {"sampleCount": True, "models": []})
        with self.assertRaisesRegex(ValueError, "DUPLICATE_OR_EMPTY_SAMPLE_IN_REPORT"):
            summarize_benchmark_evidence(
                base_manifest,
                {
                    "sampleCount": 2,
                    "models": [
                        {
                            "configuration": {"model": "tiny"},
                            "samples": [
                                {"sampleId": "s1", "sha256": "a" * 64},
                                {"sampleId": "s1", "sha256": "a" * 64},
                            ],
                        }
                    ],
                },
            )

        # [V24] Pinned model enforcement, HUMAN_ATTESTED SHA requirement, and TAMPERED_SAMPLE_METRIC guard
        from benchmark_eval import _is_manifest_human_attested

        self.assertFalse(validate_real_model_provenance({"model": "phowhisper-tiny"}))
        self.assertFalse(validate_real_model_provenance({"provider": "faster-whisper", "model": "unpinned-custom"}))
        self.assertTrue(validate_real_model_provenance({"provider": "faster-whisper", "model": "phowhisper-base"}))

        self.assertFalse(
            _is_manifest_human_attested(
                {
                    "attestationMode": "HUMAN_ATTESTED",
                    "reviewer_attestation_sha256": None,
                    "records": base_manifest["records"],
                }
            )
        )
        self.assertTrue(
            _is_manifest_human_attested(
                {
                    "attestationMode": "HUMAN_ATTESTED",
                    "reviewer_attestation_sha256": "d" * 64,
                    "records": base_manifest["records"],
                }
            )
        )

        with self.assertRaisesRegex(ValueError, "UNPINNED_MODEL_IN_REPORT"):
            summarize_benchmark_evidence(
                base_manifest,
                {
                    "sampleCount": 2,
                    "models": [
                        {
                            "configuration": {"model": "custom-unpinned"},
                            "samples": [
                                {"sampleId": "s1", "sha256": "a" * 64},
                                {"sampleId": "s2", "sha256": "b" * 64},
                            ],
                        }
                    ],
                },
            )

        tamper_manifest = {
            "records": [
                {
                    "id": "s1",
                    "sha256": "a" * 64,
                    "speakerPseudonym": "vi-cc0-001",
                    "expectedQualityCode": "OK",
                    "split": "dev",
                    "recordKind": "positive_target",
                }
            ]
        }
        with self.assertRaisesRegex(ValueError, "TAMPERED_SAMPLE_METRIC:s1:werNormalized"):
            summarize_benchmark_evidence(
                tamper_manifest,
                {
                    "sampleCount": 1,
                    "models": [
                        {
                            "configuration": {"model": "tiny"},
                            "samples": [
                                {
                                    "sampleId": "s1",
                                    "sha256": "a" * 64,
                                    "split": "dev",
                                    "recordKind": "positive_target",
                                    "includeInAccuracyMetrics": True,
                                    "groundTruthTranscript": "con mèo",
                                    "transcript": "con chó",
                                    "werNormalized": 0.0,
                                    "evaluation": {
                                        "predictedOutcome": "NEEDS_REVIEW",
                                        "status": "NEEDS_REVIEW",
                                        "goldOutcome": "TARGET_MATCHED",
                                        "abstained": True,
                                        "falseAccept": False,
                                        "falseReject": False,
                                    },
                                }
                            ],
                        }
                    ],
                },
            )


if __name__ == "__main__":
    unittest.main()
