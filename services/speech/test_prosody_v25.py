"""Deterministic unit tests for Wave 4 (v2.5.0) Track A utterance prosody telemetry & val_eval parity."""

from __future__ import annotations

import hashlib
import io
import json
import math
import re
import sys
import time
import unittest
import wave
from pathlib import Path

import numpy as np

SPEECH_DIR = Path(__file__).resolve().parent
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from audio import SAMPLE_RATE, decode_audio
from pron.f0_contour import UtteranceF0Track
from pron.g2p_north import PHONEME_TO_ID, PHONEME_VOCAB
from pron.prosody import (
    UtteranceProsodySummary,
    compute_utterance_prosody,
    compute_utterance_prosody_summary,
)
from pron.scorer import (
    DEFAULT_PRON_MODEL_ID,
    PronunciationScorer,
    PronunciationThresholds,
    SyllableScore,
    UnitScore,
)

RATE = SAMPLE_RATE
REPO_ROOT = SPEECH_DIR.parent.parent

_FORBIDDEN_CHILD_RE = re.compile(
    r"(%|điểm\s*phát\s*âm|chẩn\s*đoán|điều\s*trị|trị\s*liệu|rối\s*loạn|\bbệnh\b|\bsai\b|\bkém\b|\byếu\b|\bthua\b|(?:phát\s*âm|đọc|nói|giọng|âm)\s+chuẩn)",
    re.IGNORECASE,
)


def _has_emoji(text: str) -> bool:
    for ch in text:
        cp = ord(ch)
        if (
            0x1F300 <= cp <= 0x1FAFF
            or 0x2600 <= cp <= 0x27BF
            or 0xFE00 <= cp <= 0xFE0F
            or cp == 0x20E3
        ):
            return True
    return False


def _make_wav16k_bytes(samples: np.ndarray) -> bytes:
    pcm16 = np.clip(np.round(np.asarray(samples, dtype=np.float64) * 32767.0), -32768, 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(RATE)
        wf.writeframes(pcm16.tobytes())
    return buf.getvalue()


def _make_f0_track(
    num_frames: int = 40,
    voiced_slice: slice = slice(6, 32),
    f0_lo: float = 175.0,
    f0_hi: float = 245.0,
) -> UtteranceF0Track:
    f0 = np.zeros(num_frames, dtype=np.float32)
    voiced = np.zeros(num_frames, dtype=bool)
    voiced[voiced_slice] = True
    n_v = int(np.count_nonzero(voiced))
    if n_v > 0:
        f0[voiced] = np.linspace(f0_lo, f0_hi, n_v, dtype=np.float32)
    per = np.where(voiced, 0.82, 0.0).astype(np.float32)
    rms = np.where(voiced, 0.14, 0.002).astype(np.float32)
    st = np.zeros(num_frames, dtype=np.float32)
    ref = float(np.median(f0[voiced])) if n_v > 0 else 210.0
    return UtteranceF0Track(f0_hz=f0, voiced=voiced, periodicity=per, rms=rms, semitones_norm=st, ref_f0_hz=ref)


def _make_dummy_syllable(text: str, start_ms: float, end_ms: float) -> SyllableScore:
    u = UnitScore("n", "n", 0.0, 2.5, True)
    return SyllableScore(
        text=text,
        initial=u,
        rime=UnitScore("on", "on", 0.0, 2.2, True),
        tone=UnitScore("sắc", "sắc", 0.0, 3.0, True),
        verdict="CORRECT",
        hint="Con phát âm rất rõ!",
        start_ms=start_ms,
        end_ms=end_ms,
    )


def _log_softmax_rows(logits: np.ndarray) -> np.ndarray:
    x = np.asarray(logits, dtype=np.float64)
    mx = np.max(x, axis=-1, keepdims=True)
    sh = x - mx
    return (sh - np.log(np.sum(np.exp(sh), axis=-1, keepdims=True))).astype(np.float32)


def _make_hermetic_scorer() -> PronunciationScorer:
    vocab_size = len(PHONEME_VOCAB)

    def fake_acoustic(waveform: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        T = max(12, int(waveform.size) // 320)
        logits = np.full((T, vocab_size), -5.0, dtype=np.float32)
        logits[:, 0] = -0.6
        logits[:, PHONEME_TO_ID["n"]] = 1.9
        logits[:, PHONEME_TO_ID["o"]] = 2.2
        logits[:, PHONEME_TO_ID["-n"]] = 1.8
        logits[:, PHONEME_TO_ID["l"]] = 1.9
        logits[:, PHONEME_TO_ID["a"]] = 2.2
        hid = np.zeros((T, 256), dtype=np.float32)
        hid[:, 0] = 1.0
        return _log_softmax_rows(logits), hid

    def fake_tone(pooled: np.ndarray, _f0: np.ndarray) -> np.ndarray:
        n_syl = int(pooled.shape[0])
        logits = np.full((n_syl, 6), -3.5, dtype=np.float32)
        logits[:, 2] = 3.1  # sắc
        return _log_softmax_rows(logits)

    return PronunciationScorer(
        acoustic_fn=fake_acoustic,
        tone_fn=fake_tone,
        thresholds=PronunciationThresholds(calibrated=True),
        model_id="hermetic-prosody-v25",
    )


class ProsodyV25Tests(unittest.TestCase):
    def _assert_hint_safe(self, text: str) -> None:
        self.assertIsInstance(text, str)
        self.assertGreater(len(text.strip()), 10)
        self.assertNotIn("%", text)
        self.assertFalse(_has_emoji(text), f"Unexpected emoji in rhythmCoachHintVi: {text!r}")
        self.assertIsNone(_FORBIDDEN_CHILD_RE.search(text), f"Forbidden child term in: {text!r}")

    # 1. Pace band classification (SLOW / NATURAL / FAST) & inter-syllable pause detection
    def test_pace_bands_pause_and_pitch_span_across_dataclass_and_dict_inputs(self) -> None:
        track = _make_f0_track(num_frames=50, voiced_slice=slice(5, 40), f0_lo=160.0, f0_hi=240.0)

        # NATURAL: 2 syllables across 720 ms (~2.78 syl/s), 90 ms inter-syllable gap
        nat_syls = [_make_dummy_syllable("nón", 120.0, 440.0), _make_dummy_syllable("lá", 530.0, 840.0)]
        nat = compute_utterance_prosody(nat_syls, track, 1.0)
        self.assertEqual(nat["paceBand"], "NATURAL")
        self.assertAlmostEqual(nat["syllablesPerSecond"], 2.0 / 0.72, places=2)
        self.assertAlmostEqual(nat["interSyllablePauseMsMax"], 90.0, places=1)
        self.assertAlmostEqual(nat["voicedRatio"], 35.0 / 50.0, places=4)
        self.assertGreater(nat["pitchSpanSemitones"], 5.0)
        self._assert_hint_safe(nat["rhythmCoachHintVi"])

        # Dict inputs produce identical prosody output
        nat_from_dicts = compute_utterance_prosody([s.to_dict() for s in nat_syls], track, 1.0)
        self.assertEqual(nat, nat_from_dicts)

        # SLOW: 2 syllables stretched over 1600 ms (1.25 syl/s < 1.65)
        slow_syls = [_make_dummy_syllable("nón", 100.0, 820.0), _make_dummy_syllable("lá", 980.0, 1700.0)]
        slow = compute_utterance_prosody(slow_syls, track, 1.9)
        self.assertEqual(slow["paceBand"], "SLOW")
        self.assertLess(slow["syllablesPerSecond"], 1.65)
        self._assert_hint_safe(slow["rhythmCoachHintVi"])

        # FAST: 4 syllables compressed into 620 ms (~6.45 syl/s > 4.85)
        fast_syls = [
            _make_dummy_syllable("bé", 100.0, 230.0),
            _make_dummy_syllable("đội", 240.0, 380.0),
            _make_dummy_syllable("nón", 390.0, 550.0),
            _make_dummy_syllable("lá", 560.0, 720.0),
        ]
        fast = compute_utterance_prosody(fast_syls, track, 0.85)
        self.assertEqual(fast["paceBand"], "FAST")
        self.assertGreater(fast["syllablesPerSecond"], 4.85)
        self._assert_hint_safe(fast["rhythmCoachHintVi"])

        # Long inter-syllable hesitation (>= 420 ms) while paceBand stays NATURAL
        hesitant_syls = [
            _make_dummy_syllable("bé", 100.0, 260.0),
            _make_dummy_syllable("đội", 740.0, 920.0),  # 480 ms pause
            _make_dummy_syllable("nón", 950.0, 1180.0),
        ]
        hesitant = compute_utterance_prosody(hesitant_syls, track, 1.35)
        self.assertEqual(hesitant["paceBand"], "NATURAL")
        self.assertAlmostEqual(hesitant["interSyllablePauseMsMax"], 480.0, places=1)
        self.assertIn("liền mạch", hesitant["rhythmCoachHintVi"])
        self._assert_hint_safe(hesitant["rhythmCoachHintVi"])

    # 2. Micro-latency budget (< 0.15 ms per call)
    def test_compute_utterance_prosody_runs_under_0_15_ms(self) -> None:
        track = _make_f0_track(num_frames=64, voiced_slice=slice(8, 54), f0_lo=180.0, f0_hi=260.0)
        syls = [
            _make_dummy_syllable("con", 110.0, 360.0),
            _make_dummy_syllable("cá", 390.0, 660.0),
            _make_dummy_syllable("vàng", 690.0, 1020.0),
        ]
        # Warmup
        _ = compute_utterance_prosody(syls, track, 1.2)
        iters = 300
        t0 = time.perf_counter()
        for _ in range(iters):
            _ = compute_utterance_prosody(syls, track, 1.2)
        mean_ms = ((time.perf_counter() - t0) * 1000.0) / float(iters)
        self.assertLess(mean_ms, 0.15, f"Expected < 0.15 ms per prosody call, got {mean_ms:.4f} ms")

    # 3. Degenerate / silent / unvoiced / NaN inputs produce zero NaN or Inf
    def test_degenerate_and_unvoiced_inputs_produce_safe_finite_prosody(self) -> None:
        unvoiced_track = _make_f0_track(num_frames=20, voiced_slice=slice(0, 0))
        syls = [_make_dummy_syllable("lá", 0.0, 0.0)]

        for summary in (
            compute_utterance_prosody_summary(None, None, 0.0),
            compute_utterance_prosody_summary([], unvoiced_track, -1.0),
            compute_utterance_prosody_summary(syls, None, float("nan")),
            compute_utterance_prosody_summary(syls, unvoiced_track, 0.5),
        ):
            self.assertIsInstance(summary, UtteranceProsodySummary)
            d = summary.to_dict()
            self.assertEqual(d["paceBand"], "SLOW")
            self.assertEqual(d["syllablesPerSecond"], 0.0)
            self.assertEqual(d["voicedRatio"], 0.0)
            self.assertEqual(d["pitchSpanSemitones"], 0.0)
            self.assertTrue(math.isfinite(d["interSyllablePauseMsMax"]))
            self._assert_hint_safe(d["rhythmCoachHintVi"])

    # 4. Additive prosody attachment on score_samples, score_payload, and score_quick_payload
    def test_scorer_attaches_additive_prosody_across_samples_payload_and_quick(self) -> None:
        scorer = _make_hermetic_scorer()
        t = np.arange(int(0.95 * RATE), dtype=np.float64) / float(RATE)
        voiced = (0.24 * np.sin(2.0 * np.pi * 210.0 * t) + 0.10 * np.sin(2.0 * np.pi * 420.0 * t)).astype(np.float32)
        voiced[:1600] = 0.0
        voiced[-1600:] = 0.0
        wav_bytes = _make_wav16k_bytes(voiced)
        raw_dec = decode_audio(wav_bytes)

        res_samples = scorer.score_samples(voiced, "nón lá", "NORTH_STANDARD")
        res_payload = scorer.score_payload(wav_bytes, "nón lá", "NORTH_STANDARD")
        res_quick = scorer.score_quick_payload(
            wav_bytes,
            target_text="nón lá",
            candidates=["nón lá", "lón ná"],
            learner_profile="NORTH_STANDARD",
            max_duration_seconds=2.0,
        )

        for res in (res_samples, res_payload, res_quick):
            self.assertIn("prosody", res)
            p = res["prosody"]
            self.assertIn(p["paceBand"], ("SLOW", "NATURAL", "FAST"))
            self.assertGreater(p["syllablesPerSecond"], 0.0)
            self.assertGreater(p["voicedRatio"], 0.0)
            self._assert_hint_safe(p["rhythmCoachHintVi"])

        # ADR 0002 raw DecodedAudio invariance preserved
        self.assertEqual(res_payload["audioQuality"]["rms"], round(raw_dec.rms, 6))
        self.assertEqual(res_payload["audioQuality"]["clippingRatio"], round(raw_dec.clipping_ratio, 6))

        # Quiet / short early-exit paths also include valid additive prosody
        silent_wav = _make_wav16k_bytes(np.zeros(int(0.5 * RATE), dtype=np.float32))
        quiet_res = scorer.score_payload(silent_wav, "nón lá", "NORTH_STANDARD")
        quiet_quick = scorer.score_quick_payload(silent_wav, target_text="nón lá", candidates=["nón lá", "lón ná"])
        self.assertEqual(quiet_res["prosody"]["paceBand"], "SLOW")
        self.assertEqual(quiet_quick["prosody"]["paceBand"], "SLOW")
        self._assert_hint_safe(quiet_res["prosody"]["rhythmCoachHintVi"])

    # 5. Read-only val_eval.jsonl (N=94) zero-regression & calibration SHA-256 invariance check
    def test_val_eval_94_zero_verdict_regression_and_valid_prosody_telemetry(self) -> None:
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
            self.assertIn("prosody", res)
            p = res["prosody"]
            self.assertIn(p["paceBand"], ("SLOW", "NATURAL", "FAST"))
            self.assertTrue(0.0 <= float(p["voicedRatio"]) <= 1.0)
            self.assertGreaterEqual(float(p["syllablesPerSecond"]), 0.0)
            self.assertGreaterEqual(float(p["interSyllablePauseMsMax"]), 0.0)
            self.assertGreaterEqual(float(p["pitchSpanSemitones"]), 0.0)
            self._assert_hint_safe(p["rhythmCoachHintVi"])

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

        f1 = (2.0 * tp) / max(1, 2 * tp + fp + fn)
        false_praise_rate = fn / max(1, tp + fn)
        # Exact v2.3.0 / v2.4.0 clean val_eval parity: TP=43, FP=9, FN=4, TN=38 -> F1=0.8687, FPR=8.51% <= 15%
        self.assertEqual((tp, fp, fn, tn), (43, 9, 4, 38))
        self.assertAlmostEqual(f1, 0.8687, places=4)
        self.assertLessEqual(false_praise_rate, 0.15)

    # 6. Zero PyTorch runtime imports
    def test_zero_torch_runtime_imports(self) -> None:
        import pron.prosody as prosody_mod
        import pron.scorer as scorer_mod

        self.assertNotIn("torch", sys.modules)
        self.assertFalse(hasattr(prosody_mod, "torch"))
        self.assertFalse(hasattr(scorer_mod, "torch"))


if __name__ == "__main__":
    unittest.main()
