"""Comprehensive unit tests for Forced-Alignment GOP Scorer and /pronunciation/* FastAPI endpoints."""

from __future__ import annotations

import io
import json
import os
import sys
import unittest
from unittest.mock import patch
import wave
from pathlib import Path
from types import SimpleNamespace

import numpy as np

SPEECH_DIR = Path(__file__).resolve().parent
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from pron.f0_contour import extract_syllable_f0_features, track_utterance_f0, wav2vec2_num_frames
from pron.g2p_north import PHONEME_TO_ID, PHONEME_VOCAB, g2p_phrase
from pron.scorer import (
    PronunciationScorer,
    PronunciationThresholds,
    SyllableScore,
    UnitScore,
    ctc_forward_log_likelihood,
    ctc_viterbi_forced_align,
    trim_silence_16k,
)

RATE = 16000


def make_wav16k_bytes(samples: np.ndarray, sr: int = RATE) -> bytes:
    pcm = np.clip(np.round(np.asarray(samples, dtype=np.float64) * 32767.0), -32767, 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())
    return buf.getvalue()


def make_harmonic_speech_like(duration_s: float = 0.85, f0_start: float = 190.0, f0_end: float = 240.0) -> np.ndarray:
    """Create deterministic multi-harmonic voiced waveform passing audio.py raw quality checks."""
    n = int(round(duration_s * RATE))
    t = np.arange(n, dtype=np.float64) / RATE
    f0_t = np.linspace(f0_start, f0_end, n)
    phase = 2.0 * np.pi * np.cumsum(f0_t) / RATE
    sig = 0.22 * np.sin(phase) + 0.11 * np.sin(2.0 * phase) + 0.06 * np.sin(3.0 * phase)
    # Add 90ms lead/tail quiet room floor
    pad = 0.0005 * np.sin(2.0 * np.pi * 60.0 * np.arange(int(0.09 * RATE)) / RATE)
    full = np.concatenate([pad, sig, pad]).astype(np.float32)
    return full[:n] if full.size > n else np.pad(full, (0, n - full.size)).astype(np.float32)


def make_synthetic_scorer_for_spoken_phrase(
    spoken_phrase: str,
    thresholds: PronunciationThresholds | None = None,
    borderline_tone: bool = False,
) -> PronunciationScorer:
    """Build a deterministic hermetic PronunciationScorer simulating crisp frame posteriors for ``spoken_phrase``.

    Enables 100% deterministic unit testing of Viterbi alignment, GOP, LLR competitor margins,
    learner profiles, and HTTP endpoints even when ``.cache/models`` is absent.
    """
    spoken_syls = g2p_phrase(spoken_phrase)
    flat_tokens: list[str] = []
    for s in spoken_syls:
        flat_tokens.extend(s.ctc_tokens)

    V = len(PHONEME_VOCAB)

    def fake_acoustic(waveform: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        T = max(12, wav2vec2_num_frames(waveform.size) or 32)
        logits = np.full((T, V), -7.5, dtype=np.float32)
        logits[:, 0] = -2.2  # blank baseline

        M = max(1, len(flat_tokens))
        for k, tok in enumerate(flat_tokens):
            sf = int(round(k * T / M))
            ef = max(sf + 1, int(round((k + 1) * T / M)))
            tid = PHONEME_TO_ID[tok]
            # Leave 1 blank frame at right edge when two adjacent tokens are identical
            active_end = max(sf + 1, ef - 1)
            logits[sf:active_end, tid] = 3.6
            if active_end < ef:
                logits[active_end:ef, 0] = 2.8

        # Log-softmax across V
        max_l = np.max(logits, axis=-1, keepdims=True)
        shifted = logits - max_l
        log_probs = shifted - np.log(np.sum(np.exp(shifted), axis=-1, keepdims=True))
        # Encode syllable index signature into tone_hidden[:, 0] so fake_tone maps each syllable's spoken tone
        tone_hidden = np.zeros((T, 256), dtype=np.float32)
        n_syl = max(1, len(spoken_syls))
        for s_idx, syl in enumerate(spoken_syls):
            sf = int(round(s_idx * T / n_syl))
            ef = max(sf + 1, int(round((s_idx + 1) * T / n_syl)))
            tone_hidden[sf:ef, syl.tone - 1] = 1.0
        return log_probs.astype(np.float32), tone_hidden

    def fake_tone(pooled_2d: np.ndarray, _f0_2d: np.ndarray) -> np.ndarray:
        S = int(pooled_2d.shape[0])
        logits = np.full((S, 6), -4.0, dtype=np.float32)
        for i in range(S):
            dom_tone = int(np.argmax(pooled_2d[i, :6]))
            if borderline_tone:
                logits[i, dom_tone] = 1.15
                logits[i, 0] = 1.00  # close ngang(1) competitor
            else:
                logits[i, dom_tone] = 3.5
        max_l = np.max(logits, axis=-1, keepdims=True)
        shifted = logits - max_l
        return (shifted - np.log(np.sum(np.exp(shifted), axis=-1, keepdims=True))).astype(np.float32)

    return PronunciationScorer(
        acoustic_fn=fake_acoustic,
        tone_fn=fake_tone,
        thresholds=thresholds or PronunciationThresholds(calibrated=True),
        model_id="hermetic-test-pron-v2",
    )


class PronunciationScorerUnitTests(unittest.TestCase):
    def test_zero_torch_dependency_in_runtime(self):
        self.assertNotIn("torch", sys.modules)

    def test_f0_contour_features_shape_and_finiteness(self):
        rising = make_harmonic_speech_like(0.8, f0_start=170.0, f0_end=260.0)
        falling = make_harmonic_speech_like(0.8, f0_start=240.0, f0_end=150.0)
        tr_rise = track_utterance_f0(rising)
        tr_fall = track_utterance_f0(falling)
        feat_rise = extract_syllable_f0_features(tr_rise, 4, len(tr_rise.f0_hz) - 4)
        feat_fall = extract_syllable_f0_features(tr_fall, 4, len(tr_fall.f0_hz) - 4)
        self.assertEqual(feat_rise.shape, (5,))
        self.assertTrue(np.all(np.isfinite(feat_rise)))
        self.assertGreater(feat_rise[1], 0.10)  # positive slope for rising tone (sắc)
        self.assertLess(feat_fall[1], -0.10)    # negative slope for falling tone (huyền)

    def test_viterbi_alignment_does_not_squash_substituted_initial(self):
        # Spoken "lón" aligned against target "nón" must still allocate multi-frame onset span to slot 0
        scorer = make_synthetic_scorer_for_spoken_phrase("lón")
        wav = make_harmonic_speech_like(0.75)
        trimmed, _ = trim_silence_16k(wav)
        ctc_lp, _ = scorer._acoustic_fn(trimmed)
        syls = g2p_phrase("nón")
        syl_spans, tok_spans = ctc_viterbi_forced_align(ctc_lp, syls)
        self.assertEqual(len(syl_spans), 1)
        self.assertEqual(len(tok_spans[0]), 3)  # ["n", "o", "-n"]
        ini_span = tok_spans[0][0]
        self.assertGreaterEqual(ini_span.end_frame - ini_span.start_frame, 3)

    def test_correct_vs_ln_initial_confusion_coda_deletion_and_tone_confusion(self):
        wav = make_harmonic_speech_like(0.85)

        # 1. Exact match: spoken "nón lá" vs target "nón lá" -> CORRECT
        sc_ok = make_synthetic_scorer_for_spoken_phrase("nón lá")
        res_ok = sc_ok.score_samples(wav, "nón lá", "NORTH_STANDARD")
        self.assertEqual(res_ok["overallVerdict"], "CORRECT")
        self.assertEqual(len(res_ok["syllableObjects"]), 2)
        s0: SyllableScore = res_ok["syllableObjects"][0]
        self.assertIsInstance(s0, SyllableScore)
        self.assertIsInstance(s0.initial, UnitScore)
        self.assertTrue(s0.initial.ok and s0.rime.ok and s0.tone.ok)
        self.assertEqual(s0.verdict, "CORRECT")

        # 2. Initial l/n confusion: spoken "lón lá" vs target "nón lá" -> CONFUSED on syllable 0 initial
        sc_ln = make_synthetic_scorer_for_spoken_phrase("lón lá")
        res_ln = sc_ln.score_samples(wav, "nón lá", "NORTH_STANDARD")
        self.assertEqual(res_ln["overallVerdict"], "CONFUSED")
        s0_ln = res_ln["syllableObjects"][0]
        s1_ln = res_ln["syllableObjects"][1]
        self.assertEqual(s0_ln.verdict, "CONFUSED")
        self.assertFalse(s0_ln.initial.ok)
        self.assertEqual(s0_ln.initial.expected, "n")
        self.assertEqual(s0_ln.initial.heard, "l")
        self.assertLess(s0_ln.initial.margin, 0.0)
        self.assertEqual(s1_ln.verdict, "CORRECT")

        # 3. Coda deletion: spoken "cá" vs target "cát" -> CONFUSED on rime
        sc_coda = make_synthetic_scorer_for_spoken_phrase("cá")
        res_coda = sc_coda.score_samples(wav, "cát", "ETHNIC_MINORITY")
        self.assertEqual(res_coda["overallVerdict"], "CONFUSED")
        s_coda = res_coda["syllableObjects"][0]
        self.assertTrue(s_coda.initial.ok)
        self.assertFalse(s_coda.rime.ok)
        self.assertEqual(s_coda.rime.expected, "at")
        self.assertEqual(s_coda.rime.heard, "a")

        # 4. Tone confusion: spoken "mạ" vs target "mả" -> CONFUSED on tone
        sc_tone = make_synthetic_scorer_for_spoken_phrase("mạ")
        res_tone = sc_tone.score_samples(wav, "mả", "NORTH_STANDARD")
        self.assertEqual(res_tone["overallVerdict"], "CONFUSED")
        s_tone = res_tone["syllableObjects"][0]
        self.assertTrue(s_tone.initial.ok and s_tone.rime.ok)
        self.assertFalse(s_tone.tone.ok)
        self.assertEqual(s_tone.tone.expected, "hỏi")
        self.assertEqual(s_tone.tone.heard, "nặng")

    def test_north_standard_vs_ethnic_minority_profile_sensitivity(self):
        wav = make_harmonic_speech_like(0.75)
        thr = PronunciationThresholds(tone_margin_min=0.12, ethnic_tone_prior_boost=0.20, calibrated=True)
        # Borderline tone between hỏi(4) and flat ngang(1): margin = 0.15
        # NORTH_STANDARD does not list ngang(1) as primary hỏi competitor -> passes;
        # ETHNIC_MINORITY injects ngang(1) competitor with prior boost -> catches flat-tone drift!
        sc = make_synthetic_scorer_for_spoken_phrase("mả", thresholds=thr, borderline_tone=True)
        res_north = sc.score_samples(wav, "mả", "NORTH_STANDARD")
        res_ethnic = sc.score_samples(wav, "mả", "ETHNIC_MINORITY")
        self.assertEqual(res_north["overallVerdict"], "CORRECT")
        self.assertIn(res_ethnic["overallVerdict"], ("CONFUSED", "UNCLEAR"))

    def test_silence_returns_unclear_never_false_praise(self):
        sc = make_synthetic_scorer_for_spoken_phrase("nón")
        silent = np.zeros(int(0.8 * RATE), dtype=np.float32)
        res = sc.score_samples(silent, "nón", "NORTH_STANDARD")
        self.assertEqual(res["overallVerdict"], "UNCLEAR")
        self.assertEqual(res["syllableObjects"][0].verdict, "UNCLEAR")

    def test_fastapi_pronunciation_score_and_quick_endpoints(self):
        from fastapi.testclient import TestClient
        import app as service

        client = TestClient(service.app)
        prev_scorer = getattr(service.app.state, "pron_scorer", None)
        prev_engine = getattr(service.app.state, "engine", None)
        wav_payload = make_wav16k_bytes(make_harmonic_speech_like(0.85))
        long_payload = make_wav16k_bytes(make_harmonic_speech_like(2.10))

        try:
            # 1. When no scorer is loaded -> 503 MODEL_UNAVAILABLE
            service.app.state.pron_scorer = None
            service.app.state.engine = None
            r503 = client.post(
                "/pronunciation/score",
                data={"target_text": "nón lá"},
                files={"file": ("clip.wav", wav_payload, "audio/wav")},
            )
            self.assertEqual(r503.status_code, 503)
            self.assertEqual(r503.json()["code"], "MODEL_UNAVAILABLE")

            # 2. Load hermetic phoneme scorer simulating spoken "xôi"
            service.app.state.pron_scorer = make_synthetic_scorer_for_spoken_phrase("xôi")

            # Score against "sôi" -> CONFUSED (s vs x)
            r_conf = client.post(
                "/pronunciation/score",
                data={"target_text": "sôi", "learner_profile": "NORTH_STANDARD"},
                files={"file": ("clip.wav", wav_payload, "audio/wav")},
            )
            self.assertEqual(r_conf.status_code, 200)
            b_conf = r_conf.json()
            self.assertEqual(b_conf["overallVerdict"], "CONFUSED")
            self.assertEqual(b_conf["syllables"][0]["initial"]["expected"], "s")
            self.assertEqual(b_conf["syllables"][0]["initial"]["heard"], "x")
            self.assertTrue(b_conf["calibrated"])
            self.assertIn("latencyMs", b_conf)

            # 3. /pronunciation/quick WordRain multi-card match: spoken "xôi" with candidates ["nón", "xôi", "lá"] -> matches index 1 ("xôi")!
            r_quick = client.post(
                "/pronunciation/quick",
                data={"candidates": json.dumps(["nón", "xôi", "lá"])},
                files={"file": ("clip.wav", wav_payload, "audio/wav")},
            )
            self.assertEqual(r_quick.status_code, 200)
            b_quick = r_quick.json()
            self.assertEqual(b_quick["verdict"], "CORRECT")
            self.assertEqual(b_quick["matchedText"], "xôi")
            self.assertEqual(b_quick["matchedIndex"], 1)
            self.assertEqual(b_quick["syllableScore"]["verdict"], "CORRECT")

            # 4. /pronunciation/quick rejects > 1.5s audio with 422 AUDIO_TOO_LONG
            r_long = client.post(
                "/pronunciation/quick",
                data={"target_text": "xôi"},
                files={"file": ("long.wav", long_payload, "audio/wav")},
            )
            self.assertEqual(r_long.status_code, 422)
            self.assertEqual(r_long.json()["code"], "AUDIO_TOO_LONG")

            # 5. Invalid learner_profile -> 400 INVALID_REQUEST
            r_bad = client.post(
                "/pronunciation/score",
                data={"target_text": "xôi", "learner_profile": "MARS_DIALECT"},
                files={"file": ("clip.wav", wav_payload, "audio/wav")},
            )
            self.assertEqual(r_bad.status_code, 400)
            self.assertEqual(r_bad.json()["code"], "INVALID_REQUEST")

            # 6. SPEECH_FALLBACK_WHISPER=1 routes to Whisper engine fallback cleanly
            stub_whisper = SimpleNamespace(
                name="phowhisper-tiny-vi-short",
                transcribe=lambda _p: {"transcript": "nón lá"},
            )
            service.app.state.engine = stub_whisper
            with patch.dict(os.environ, {"SPEECH_FALLBACK_WHISPER": "1"}, clear=False):
                r_fb = client.post(
                    "/pronunciation/score",
                    data={"target_text": "lón lá"},
                    files={"file": ("clip.wav", wav_payload, "audio/wav")},
                )
                self.assertEqual(r_fb.status_code, 200)
                b_fb = r_fb.json()
                self.assertEqual(b_fb["overallVerdict"], "CONFUSED")
                self.assertFalse(b_fb["calibrated"])
                self.assertTrue(b_fb["modelId"].startswith("whisper-fallback:"))
        finally:
            service.app.state.pron_scorer = prev_scorer
            service.app.state.engine = prev_engine

    def test_real_onnx_runtime_loads_without_torch_when_cached(self):
        repo_root = SPEECH_DIR.parents[1]
        model_dir = repo_root / ".cache" / "models" / "wav2vec2-vi-north-pron-v2"
        if not (model_dir / "wav2vec2_phoneme_tone.int8.onnx").is_file():
            return  # Graceful skip in hermetic environments without local ONNX cache
        sc = PronunciationScorer.from_model_dir(model_dir, prefer_quantized=True, intra_op_threads=4)
        self.assertNotIn("torch", sys.modules)
        wav_payload = make_wav16k_bytes(make_harmonic_speech_like(0.80))
        quick_res = sc.score_quick_payload(wav_payload, candidates=["nón", "lá", "cá"])
        self.assertIn(quick_res["verdict"], ("CORRECT", "CONFUSED", "UNCLEAR"))
        self.assertLess(quick_res["latencyMs"], 300.0)


if __name__ == "__main__":
    unittest.main()
