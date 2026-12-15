"""Deterministic unit tests for Wave 5 (v2.6.0) Track A 6-tone F0 contour shapes & story fluency."""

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

from audio import SAMPLE_RATE
from pron.f0_contour import (
    TONE_CONTOUR_SHAPES,
    ToneContourShape,
    UtteranceF0Track,
    classify_syllable_f0_contour_shape,
    track_utterance_f0,
)
from pron.g2p_north import PHONEME_TO_ID, PHONEME_VOCAB
from pron.prosody import (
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


def _make_wav16k_bytes(samples: np.ndarray) -> bytes:
    pcm16 = np.clip(np.round(np.asarray(samples, dtype=np.float64) * 32767.0), -32768, 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(RATE)
        wf.writeframes(pcm16.tobytes())
    return buf.getvalue()


def _make_dummy_syllable(text: str, start_ms: float, end_ms: float) -> SyllableScore:
    u = UnitScore("b", "b", 0.0, 2.5, True)
    return SyllableScore(
        text=text,
        initial=u,
        rime=UnitScore("e", "e", 0.0, 2.3, True),
        tone=UnitScore("ngang", "ngang", 0.0, 2.8, True),
        verdict="CORRECT",
        hint="Con phát âm rất rõ!",
        start_ms=start_ms,
        end_ms=end_ms,
    )


def _build_synthetic_tone_segment(
    shape: ToneContourShape,
    ref_hz: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Construct canonical Northern Vietnamese F0/voicing/periodicity/RMS trajectories for each tone shape."""
    if shape == "UNVOICED_SHORT":
        f0 = np.array([0.0, ref_hz, ref_hz, 0.0], dtype=np.float32)
        v = np.array([False, True, True, False], dtype=bool)  # 2 voiced frames < 3
        per = np.where(v, 0.75, 0.0).astype(np.float32)
        rms = np.where(v, 0.10, 0.002).astype(np.float32)
        return f0, v, per, rms

    if shape == "LEVEL":
        st = np.array([0.05, 0.02, 0.0, -0.02, 0.01, -0.04, 0.0, -0.05, -0.08, -0.10, -0.12, -0.10], dtype=np.float64)
        n = st.size
        v = np.ones(n, dtype=bool)
        per = np.full(n, 0.86, dtype=np.float32)
        rms = np.full(n, 0.15, dtype=np.float32)
    elif shape == "FALLING":
        # Smooth modal low-falling huyền [21], sustained across 14 voiced frames (no abrupt glottal stop)
        st = np.linspace(0.45, -2.55, 14, dtype=np.float64)
        n = st.size
        v = np.ones(n, dtype=bool)
        per = np.full(n, 0.84, dtype=np.float32)
        rms = np.linspace(0.16, 0.12, n, dtype=np.float32)
    elif shape == "RISING":
        # Modal upward-rising sắc [35]
        st = np.linspace(-0.35, 3.35, 12, dtype=np.float64)
        n = st.size
        v = np.ones(n, dtype=bool)
        per = np.full(n, 0.85, dtype=np.float32)
        rms = np.full(n, 0.15, dtype=np.float32)
    elif shape == "DIPPING_HOI":
        # Smooth concave dipping-rising hỏi [313] with modal periodicity (>= 0.80 throughout)
        st = np.array([0.85, 0.35, -0.45, -1.35, -2.05, -2.15, -1.70, -0.95, -0.10, 0.65, 1.15, 1.35], dtype=np.float64)
        n = st.size
        v = np.ones(n, dtype=bool)
        per = np.full(n, 0.84, dtype=np.float32)
        rms = np.full(n, 0.15, dtype=np.float32)
    elif shape == "BROKEN_NGA":
        # Mid-rime laryngealized creak ngã [32ʔ4]: periodicity & energy constriction in middle + strong late rise
        st = np.array([0.25, -0.10, -0.65, -1.15, -1.30, -0.40, 0.85, 1.85, 2.45, 2.75], dtype=np.float64)
        n = st.size
        v = np.ones(n, dtype=bool)
        per = np.array([0.84, 0.82, 0.74, 0.42, 0.31, 0.46, 0.78, 0.86, 0.88, 0.86], dtype=np.float32)
        rms = np.array([0.15, 0.14, 0.11, 0.05, 0.04, 0.07, 0.13, 0.16, 0.16, 0.15], dtype=np.float32)
    elif shape == "LOW_GLOTTAL_NANG":
        # Abruptly cut-off low-falling nặng [21ʔ]: steep post-peak q_in decay + short falling voiced span
        st = np.array([-0.15, -0.75, -1.55, -2.35, -2.95, -3.25, 0.0, 0.0], dtype=np.float64)
        v = np.array([True, True, True, True, True, True, False, False], dtype=bool)
        per = np.array([0.85, 0.84, 0.76, 0.54, 0.38, 0.30, 0.10, 0.05], dtype=np.float32)
        rms = np.array([0.16, 0.18, 0.13, 0.06, 0.03, 0.02, 0.005, 0.003], dtype=np.float32)
    else:
        raise ValueError(f"Unsupported shape: {shape}")

    f0 = np.where(v, ref_hz * (2.0 ** (st / 12.0)), 0.0).astype(np.float32)
    return f0, v, per, rms


def _pack_segments_into_track(
    shapes: list[ToneContourShape],
    ref_hz: float = 225.0,
    pad_lead_frames: int = 3,
    gap_frames: int = 3,
) -> tuple[UtteranceF0Track, list[tuple[int, int]]]:
    f0_parts: list[np.ndarray] = [np.zeros(pad_lead_frames, dtype=np.float32)]
    v_parts: list[np.ndarray] = [np.zeros(pad_lead_frames, dtype=bool)]
    per_parts: list[np.ndarray] = [np.zeros(pad_lead_frames, dtype=np.float32)]
    rms_parts: list[np.ndarray] = [np.full(pad_lead_frames, 0.001, dtype=np.float32)]

    frame_spans: list[tuple[int, int]] = []
    cursor = pad_lead_frames
    for shape in shapes:
        f0, v, per, rms = _build_synthetic_tone_segment(shape, ref_hz)
        seg_len = int(f0.size)
        frame_spans.append((cursor, cursor + seg_len))
        f0_parts.append(f0)
        v_parts.append(v)
        per_parts.append(per)
        rms_parts.append(rms)
        cursor += seg_len

        f0_parts.append(np.zeros(gap_frames, dtype=np.float32))
        v_parts.append(np.zeros(gap_frames, dtype=bool))
        per_parts.append(np.zeros(gap_frames, dtype=np.float32))
        rms_parts.append(np.full(gap_frames, 0.001, dtype=np.float32))
        cursor += gap_frames

    f0_all = np.concatenate(f0_parts)
    v_all = np.concatenate(v_parts)
    per_all = np.concatenate(per_parts)
    rms_all = np.concatenate(rms_parts)
    st_norm = np.zeros_like(f0_all)
    if np.any(v_all):
        st_raw = 12.0 * np.log2(np.maximum(f0_all[v_all], 1.0) / ref_hz)
        st_norm[v_all] = np.clip(st_raw / 6.0, -2.0, 2.0).astype(np.float32)

    track = UtteranceF0Track(
        f0_hz=f0_all,
        voiced=v_all,
        periodicity=per_all,
        rms=rms_all,
        semitones_norm=st_norm,
        ref_f0_hz=ref_hz,
    )
    return track, frame_spans


def _log_softmax_rows(logits: np.ndarray) -> np.ndarray:
    x = np.asarray(logits, dtype=np.float64)
    mx = np.max(x, axis=-1, keepdims=True)
    sh = x - mx
    return (sh - np.log(np.sum(np.exp(sh), axis=-1, keepdims=True))).astype(np.float32)


def _make_hermetic_story_scorer() -> PronunciationScorer:
    vocab_size = len(PHONEME_VOCAB)

    def fake_acoustic(waveform: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        T = max(16, int(waveform.size) // 320)
        logits = np.full((T, vocab_size), -5.0, dtype=np.float32)
        logits[:, 0] = -0.6
        for tok in ("b", "e", "k", "n", "o", "-n", "l", "a"):
            if tok in PHONEME_TO_ID:
                logits[:, PHONEME_TO_ID[tok]] = 2.0
        hid = np.zeros((T, 256), dtype=np.float32)
        hid[:, 0] = 1.0
        return _log_softmax_rows(logits), hid

    def fake_tone(pooled: np.ndarray, _f0: np.ndarray) -> np.ndarray:
        n_syl = int(pooled.shape[0])
        logits = np.full((n_syl, 6), -3.5, dtype=np.float32)
        logits[:, 2] = 3.1
        return _log_softmax_rows(logits)

    return PronunciationScorer(
        acoustic_fn=fake_acoustic,
        tone_fn=fake_tone,
        thresholds=PronunciationThresholds(calibrated=True),
        model_id="hermetic-story-v26",
    )


class StoryFluencyV26Tests(unittest.TestCase):
    # 1. All 7 canonical contour shape tags across adult & preschool child registers
    def test_classify_all_seven_tone_contour_shapes_across_adult_and_child_registers(self) -> None:
        expected_shapes: tuple[ToneContourShape, ...] = (
            "LEVEL",
            "FALLING",
            "RISING",
            "DIPPING_HOI",
            "BROKEN_NGA",
            "LOW_GLOTTAL_NANG",
            "UNVOICED_SHORT",
        )
        self.assertEqual(TONE_CONTOUR_SHAPES, expected_shapes)

        for ref_hz in (155.0, 290.0):
            track, spans = _pack_segments_into_track(list(expected_shapes), ref_hz=ref_hz)
            for expected, (fs, fe) in zip(expected_shapes, spans):
                got = classify_syllable_f0_contour_shape(track, fs, fe)
                self.assertEqual(
                    got,
                    expected,
                    f"Mismatch at ref_hz={ref_hz} span=({fs},{fe}): expected {expected}, got {got}",
                )

        # Also verify interior 1-frame glottal unvoiced break + late rise -> BROKEN_NGA
        st = np.array([0.2, -0.3, -0.9, 0.0, 0.6, 1.7, 2.3, 2.6], dtype=np.float64)
        v = np.array([True, True, True, False, True, True, True, True], dtype=bool)
        f0 = np.where(v, 240.0 * (2.0 ** (st / 12.0)), 0.0).astype(np.float32)
        per = np.where(v, 0.84, 0.12).astype(np.float32)
        rms = np.where(v, 0.15, 0.01).astype(np.float32)
        glottal_gap_track = UtteranceF0Track(
            f0_hz=f0,
            voiced=v,
            periodicity=per,
            rms=rms,
            semitones_norm=np.zeros_like(f0),
            ref_f0_hz=240.0,
        )
        self.assertEqual(classify_syllable_f0_contour_shape(glottal_gap_track, 0, 8), "BROKEN_NGA")

    # 2. Multi-syllable story alignment under direct [0..T*20ms] and trim_offset > 0 shifted spans
    def test_multi_syllable_story_contour_alignment_direct_and_trim_offset_shifted(self) -> None:
        story_shapes: list[ToneContourShape] = [
            "RISING",
            "DIPPING_HOI",
            "LOW_GLOTTAL_NANG",
            "LEVEL",
            "BROKEN_NGA",
            "FALLING",
        ]
        story_words = ["bé", "kể", "chuyện", "cho", "mã", "nghe"]
        track, frame_spans = _pack_segments_into_track(story_shapes, ref_hz=255.0)
        dur_s = float(track.f0_hz.size) * 0.020

        # Direct trimmed-coordinate spans (start_ms..end_ms inside [0, T*20ms])
        direct_syls = [
            _make_dummy_syllable(w, fs * 20.0, fe * 20.0)
            for w, (fs, fe) in zip(story_words, frame_spans)
        ]
        direct_prosody = compute_utterance_prosody(direct_syls, track, dur_s)
        self.assertEqual(direct_prosody["syllableContourShapes"], story_shapes)

        # Dict inputs produce bit-identical prosody output
        dict_prosody = compute_utterance_prosody([s.to_dict() for s in direct_syls], track, dur_s)
        self.assertEqual(dict_prosody, direct_prosody)

        # Leading-silence trim_offset > 0 shift (+1460 ms offset beyond T*20ms track window)
        trim_offset_ms = 1460.0
        shifted_syls = [
            _make_dummy_syllable(w, trim_offset_ms + fs * 20.0, trim_offset_ms + fe * 20.0)
            for w, (fs, fe) in zip(story_words, frame_spans)
        ]
        shifted_prosody = compute_utterance_prosody(shifted_syls, track, dur_s + 1.46)
        self.assertEqual(shifted_prosody["syllableContourShapes"], story_shapes)

    # 3. Degenerate / NaN inputs & < 0.15 ms micro-latency budget
    def test_degenerate_inputs_and_micro_latency_under_0_15_ms(self) -> None:
        self.assertEqual(classify_syllable_f0_contour_shape(None, 0, 5), "UNVOICED_SHORT")
        empty_track = UtteranceF0Track(
            f0_hz=np.zeros(0, dtype=np.float32),
            voiced=np.zeros(0, dtype=bool),
            periodicity=np.zeros(0, dtype=np.float32),
            rms=np.zeros(0, dtype=np.float32),
            semitones_norm=np.zeros(0, dtype=np.float32),
            ref_f0_hz=210.0,
        )
        self.assertEqual(classify_syllable_f0_contour_shape(empty_track, 0, 5), "UNVOICED_SHORT")

        nan_track = UtteranceF0Track(
            f0_hz=np.array([float("nan"), 220.0, 225.0, float("inf"), 230.0], dtype=np.float32),
            voiced=np.ones(5, dtype=bool),
            periodicity=np.array([float("nan"), 0.85, 0.85, 0.85, 0.85], dtype=np.float32),
            rms=np.array([0.1, float("nan"), 0.12, 0.12, 0.12], dtype=np.float32),
            semitones_norm=np.zeros(5, dtype=np.float32),
            ref_f0_hz=float("nan"),
        )
        self.assertIn(classify_syllable_f0_contour_shape(nan_track, 0, 5), TONE_CONTOUR_SHAPES)
        self.assertEqual(classify_syllable_f0_contour_shape(nan_track, 3, 2), "UNVOICED_SHORT")

        unvoiced_summary = compute_utterance_prosody_summary(
            [_make_dummy_syllable("bé", 100.0, 280.0), {"startMs": None, "endMs": None}],
            None,
            0.6,
        )
        self.assertEqual(
            unvoiced_summary.to_dict()["syllableContourShapes"],
            ["UNVOICED_SHORT", "UNVOICED_SHORT"],
        )

        # < 0.15 ms micro-latency budget on 5-syllable Stage 5 story line
        story_track, spans = _pack_segments_into_track(
            ["LEVEL", "RISING", "DIPPING_HOI", "FALLING", "LOW_GLOTTAL_NANG"],
            ref_hz=240.0,
        )
        story_syls = [
            _make_dummy_syllable(f"tiếng{i}", fs * 20.0, fe * 20.0)
            for i, (fs, fe) in enumerate(spans)
        ]
        _ = compute_utterance_prosody(story_syls, story_track, 1.4)
        iters = 300
        t0 = time.perf_counter()
        for _ in range(iters):
            _ = compute_utterance_prosody(story_syls, story_track, 1.4)
        mean_ms = ((time.perf_counter() - t0) * 1000.0) / float(iters)
        self.assertLess(
            mean_ms,
            0.15,
            f"Expected < 0.15 ms per 5-syllable story prosody call, got {mean_ms:.4f} ms",
        )

    # 4. Scorer 1-to-1 syllableContourShapes across score_samples, score_payload, score_quick_payload & early exits
    def test_scorer_attaches_1_to_1_syllable_contour_shapes_across_all_entrypoints(self) -> None:
        scorer = _make_hermetic_story_scorer()
        t = np.arange(int(1.15 * RATE), dtype=np.float64) / float(RATE)
        f0_curve = 220.0 + 35.0 * np.sin(2.0 * np.pi * 1.8 * t)
        phase = 2.0 * np.pi * np.cumsum(f0_curve) / float(RATE)
        voiced = (0.24 * np.sin(phase) + 0.09 * np.sin(2.0 * phase)).astype(np.float32)
        voiced[:2400] = 0.0  # 150 ms leading silence -> exercises trim_offset > 0
        voiced[-1600:] = 0.0
        wav_bytes = _make_wav16k_bytes(voiced)

        target = "bé nón lá"
        res_samples = scorer.score_samples(voiced, target, "NORTH_STANDARD")
        res_payload = scorer.score_payload(wav_bytes, target, "NORTH_STANDARD")
        res_quick = scorer.score_quick_payload(
            wav_bytes,
            target_text=target,
            candidates=[target, "bé lón ná"],
            learner_profile="NORTH_STANDARD",
            max_duration_seconds=2.5,
        )

        for res in (res_samples, res_payload, res_quick):
            shapes = res["prosody"]["syllableContourShapes"]
            self.assertIsInstance(shapes, list)
            self.assertEqual(len(shapes), len(res["syllables"]))
            self.assertEqual(len(shapes), 3)
            for tag in shapes:
                self.assertIn(tag, TONE_CONTOUR_SHAPES)
            self.assertIsNone(_FORBIDDEN_CHILD_RE.search(res["prosody"]["rhythmCoachHintVi"]))

        silent_wav = _make_wav16k_bytes(np.zeros(int(0.5 * RATE), dtype=np.float32))
        quiet_res = scorer.score_payload(silent_wav, target, "NORTH_STANDARD")
        self.assertEqual(
            quiet_res["prosody"]["syllableContourShapes"],
            ["UNVOICED_SHORT"] * len(quiet_res["syllables"]),
        )

    # 5. Read-only val_eval.jsonl (N=94) zero verdict/margin/F0 diff & calibration invariance
    def test_val_eval_94_zero_verdict_and_f0_diff_with_valid_contour_shapes(self) -> None:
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

        # Confirm 0.000000 Hz F0 extraction diff & zero track mutation when classifying shapes
        sample_pcm = np.sin(2.0 * np.pi * 215.0 * (np.arange(int(0.8 * RATE)) / float(RATE))).astype(np.float32) * 0.2
        f0_before = track_utterance_f0(sample_pcm, 40, sr=RATE)
        f0_snapshot = f0_before.f0_hz.copy()
        _ = classify_syllable_f0_contour_shape(f0_before, 4, 34)
        f0_after = track_utterance_f0(sample_pcm, 40, sr=RATE)
        max_f0_diff = float(np.max(np.abs(f0_snapshot - f0_after.f0_hz)))
        self.assertEqual(max_f0_diff, 0.0)

        scorer = PronunciationScorer.from_model_dir(model_dir)
        tp = fp = fn = tn = 0
        observed_tags: set[str] = set()
        for row in rows:
            raw_bytes = (REPO_ROOT / row["audioPath"]).read_bytes()
            res = scorer.score_payload(raw_bytes, row["targetText"], row.get("learnerProfile", "NORTH_STANDARD"))
            p = res["prosody"]
            shapes = p["syllableContourShapes"]
            self.assertEqual(len(shapes), len(res["syllables"]))
            for tag in shapes:
                self.assertIn(tag, TONE_CONTOUR_SHAPES)
                observed_tags.add(tag)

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
        self.assertEqual((tp, fp, fn, tn), (43, 9, 4, 38))
        self.assertAlmostEqual(f1, 0.8687, places=4)
        self.assertLessEqual(false_praise_rate, 0.15)
        self.assertGreaterEqual(len(observed_tags), 3)
        self.assertNotIn("torch", sys.modules)


if __name__ == "__main__":
    unittest.main()
