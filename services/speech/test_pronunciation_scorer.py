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

from audio import InvalidAudioError, decode_audio
from pron.f0_contour import extract_syllable_f0_features, extract_syllable_tone_cues, track_utterance_f0, wav2vec2_num_frames
from pron.g2p_north import PHONEME_TO_ID, PHONEME_VOCAB, g2p_phrase, g2p_syllable
from pron.scorer import (
    PronunciationScorer,
    PronunciationThresholds,
    SyllableScore,
    UnitScore,
    _apply_northern_tone_cues_fusion,
    _compute_coda_dsp_cues,
    _condition_and_trim_16k,
    _count_detected_vowel_clusters,
    _estimate_vocal_tract_f_scale,
    compute_rime_span,
    condition_browser_mic_16k,
    ctc_forward_log_likelihood,
    ctc_viterbi_forced_align,
    normalize_child_vtln_16k,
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
        import importlib

        for mod_name in ("app", "audio", "engine", "pron.scorer", "pron.g2p_north", "pron.f0_contour"):
            importlib.import_module(mod_name)
        self.assertIsNone(sys.modules.get("torch"))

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
        two_syl_payload = make_wav16k_bytes(make_harmonic_speech_like(2.10))
        long_payload = make_wav16k_bytes(make_harmonic_speech_like(3.30))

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

            # 4. /pronunciation/quick accepts 2.1s two-syllable clip under 3.0s default cap,
            #    rejects > 3.0s audio with 422 AUDIO_TOO_LONG by default, accepts it when
            #    max_duration_seconds=4.5, clamps [0.4, 15.0], and rejects NaN/Inf with 400
            r_two_syl = client.post(
                "/pronunciation/quick",
                data={"target_text": "xôi"},
                files={"file": ("two-syl.wav", two_syl_payload, "audio/wav")},
            )
            self.assertEqual(r_two_syl.status_code, 200)

            r_long = client.post(
                "/pronunciation/quick",
                data={"target_text": "xôi"},
                files={"file": ("long.wav", long_payload, "audio/wav")},
            )
            self.assertEqual(r_long.status_code, 422)
            self.assertEqual(r_long.json()["code"], "AUDIO_TOO_LONG")

            r_flex_ok = client.post(
                "/pronunciation/quick",
                data={"target_text": "xôi", "max_duration_seconds": "4.5"},
                files={"file": ("long.wav", long_payload, "audio/wav")},
            )
            self.assertEqual(r_flex_ok.status_code, 200)
            b_flex = r_flex_ok.json()
            self.assertEqual(b_flex["verdict"], "CORRECT")
            self.assertIn("audioQuality", b_flex)
            self.assertAlmostEqual(b_flex["audioQuality"]["durationSeconds"], 3.3, delta=0.05)
            self.assertGreater(b_flex["audioQuality"]["rms"], 0.05)
            self.assertIn("clippingRatio", b_flex["audioQuality"])
            self.assertIn("audioQuality", b_conf)

            # Clamped lower bound 0.4s rejects 0.85s clip
            r_clamp_low = client.post(
                "/pronunciation/quick",
                data={"target_text": "xôi", "max_duration_seconds": "0.1"},
                files={"file": ("clip.wav", wav_payload, "audio/wav")},
            )
            self.assertEqual(r_clamp_low.status_code, 422)
            self.assertEqual(r_clamp_low.json()["code"], "AUDIO_TOO_LONG")

            # Non-finite NaN / Inf max_duration_seconds -> 400 INVALID_REQUEST
            for bad_dur in ("nan", "inf", "-inf"):
                r_nan = client.post(
                    "/pronunciation/quick",
                    data={"target_text": "xôi", "max_duration_seconds": bad_dur},
                    files={"file": ("clip.wav", wav_payload, "audio/wav")},
                )
                self.assertEqual(r_nan.status_code, 400)
                self.assertEqual(r_nan.json()["code"], "INVALID_REQUEST")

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

    def test_carrier_word_substring_alignment_be_doi_non_la(self):
        wav = make_harmonic_speech_like(1.55)
        # 1. Carrier prefix "bé đội nón lá" scored against target "nón lá" -> locks onto "nón lá", CORRECT!
        sc_carrier_ok = make_synthetic_scorer_for_spoken_phrase("bé đội nón lá")
        trimmed, _ = trim_silence_16k(wav)
        ctc_lp, _ = sc_carrier_ok._acoustic_fn(trimmed)
        target_syls = g2p_phrase("nón lá")
        spans, _ = ctc_viterbi_forced_align(ctc_lp, target_syls)
        # "bé đội" occupies first ~50% of frames; "nón" must align in second half, never hijacking "bé" at frame 0
        self.assertGreaterEqual(spans[0][0], ctc_lp.shape[0] // 2 - 4)
        res_ok = sc_carrier_ok.score_samples(wav, "nón lá", "NORTH_STANDARD")
        self.assertEqual(res_ok["overallVerdict"], "CORRECT")

        # 2. Carrier prefix + real l/n mispronunciation ("bé đội lón lá" for target "nón lá") -> catches l/n on "nón"!
        sc_carrier_err = make_synthetic_scorer_for_spoken_phrase("bé đội lón lá")
        res_err = sc_carrier_err.score_samples(wav, "nón lá", "NORTH_STANDARD")
        self.assertEqual(res_err["overallVerdict"], "CONFUSED")
        self.assertEqual(res_err["syllableObjects"][0].initial.heard, "l")
        self.assertEqual(res_err["syllableObjects"][1].verdict, "CORRECT")

    def test_viterbi_f0_eliminates_2x_octave_jumping(self):
        n = int(0.90 * RATE)
        t = np.arange(n, dtype=np.float64) / RATE
        f0_true = 209.0
        phase = 2.0 * np.pi * f0_true * t
        # Inject an intense 2nd-harmonic (418 Hz) burst in middle frames [0.35s .. 0.55s]
        env2 = np.where((t >= 0.35) & (t <= 0.55), 0.42, 0.12)
        sig = (0.14 * np.sin(phase) + env2 * np.sin(2.0 * phase) + 0.07 * np.sin(3.0 * phase)).astype(np.float32)
        track = track_utterance_f0(sig)
        voiced_f0 = track.f0_hz[track.voiced]
        self.assertGreaterEqual(voiced_f0.size, 25)
        # Every voiced frame must remain locked near 209 Hz with zero 2x octave jumps (~418 Hz)
        self.assertTrue(np.all((voiced_f0 >= 185.0) & (voiced_f0 <= 235.0)), f"Octave jump in {voiced_f0.tolist()}")

    def test_r_start_recovers_ctc_blank_gap_vowel_span_and_curvature(self):
        # Simulate U-shaped hỏi contour (225 -> 165 -> 240 Hz) where CTC spikes 'm' at [3,5) and 'a' at [18,19)
        n = int(0.60 * RATE)
        t = np.arange(n, dtype=np.float64) / RATE
        u_norm = np.linspace(-1.0, 1.0, n)
        f0_curve = 165.0 + 68.0 * (u_norm ** 2)
        phase = 2.0 * np.pi * np.cumsum(f0_curve) / RATE
        wav = (0.24 * np.sin(phase) + 0.12 * np.sin(2.0 * phase) + 0.06 * np.sin(3.0 * phase)).astype(np.float32)

        f0_track = track_utterance_f0(wav)
        T = int(f0_track.f0_hz.size)
        V = len(PHONEME_VOCAB)
        logits = np.full((T, V), -9.0, dtype=np.float32)
        logits[:, 0] = 0.0  # CTC <pad> holds most of the vowel
        logits[2:4, PHONEME_TO_ID["m"]] = 5.0
        logits[T - 6 : T - 5, PHONEME_TO_ID["a"]] = 5.0
        max_l = np.max(logits, axis=-1, keepdims=True)
        ctc_lp = (logits - max_l) - np.log(np.sum(np.exp(logits - max_l), axis=-1, keepdims=True))

        syls = g2p_phrase("mả")
        syl_spans, per_toks = ctc_viterbi_forced_align(ctc_lp, syls)
        r_start, r_end = compute_rime_span(
            syls[0],
            syl_spans[0][0],
            syl_spans[0][1],
            per_toks[0],
            ctc_log_probs=ctc_lp,
            f0_track=f0_track,
        )
        self.assertLessEqual(r_start, 5)
        self.assertGreaterEqual(r_end - r_start, T - 7)
        f0_feats = extract_syllable_f0_features(f0_track, r_start, r_end)
        self.assertGreater(float(f0_feats[2]), 0.40)  # strong positive quadratic U-curvature recovered!

    def test_stereo_inverted_polarity_phase_cancellation_guard(self):
        mono = make_harmonic_speech_like(0.75)
        pcm_l = np.clip(np.round(mono * 22000.0), -32767, 32767).astype("<i2")
        pcm_r = (-pcm_l).astype("<i2")
        interleaved_16k = np.column_stack([pcm_l, pcm_r]).reshape(-1)

        buf16 = io.BytesIO()
        with wave.open(buf16, "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(RATE)
            wf.writeframes(interleaved_16k.tobytes())
        dec16 = decode_audio(buf16.getvalue())
        self.assertEqual(dec16.code, "OK")
        self.assertGreater(dec16.rms, 0.08)

        # Also test non-16kHz PyAV fallback path (44.1 kHz inverted stereo)
        n44 = int(0.75 * 44100)
        l44 = (np.sin(2.0 * np.pi * 220.0 * np.arange(n44) / 44100.0) * 16000.0).astype("<i2")
        inter44 = np.column_stack([l44, (-l44).astype("<i2")]).reshape(-1)
        buf44 = io.BytesIO()
        with wave.open(buf44, "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(44100)
            wf.writeframes(inter44.tobytes())
        dec44 = decode_audio(buf44.getvalue())
        self.assertEqual(dec44.code, "OK")
        self.assertGreater(dec44.rms, 0.15)

    def test_button_click_dc_offset_and_right_boundary_silence_trimming(self):
        # 1.4s buffer with +0.12 DC offset, loud 8ms button click at 30ms, and real speech at [0.58s .. 1.05s]
        n = int(1.40 * RATE)
        buf = np.full(n, 0.12, dtype=np.float32)
        buf[int(0.030 * RATE) : int(0.038 * RATE)] += 0.85  # transient button click (< 2 frames)
        speech = make_harmonic_speech_like(0.47)
        s0 = int(0.58 * RATE)
        buf[s0 : s0 + speech.size] += speech

        trimmed, trim_off = trim_silence_16k(buf, RATE)
        self.assertAlmostEqual(float(np.mean(trimmed)), 0.0, delta=0.02)
        # Must ignore the 30ms click and preserve ~130ms pre-pad before voiced speech onset (s0 + 90ms pad)
        voiced_onset = s0 + int(0.09 * RATE)
        self.assertGreater(trim_off, int(0.35 * RATE))
        self.assertLessEqual(trim_off, voiced_onset - int(0.09 * RATE))

        # Right-boundary min_len underflow check: tiny speech burst at tail end [0.43s .. 0.49s] of 0.50s clip
        tail_clip = np.zeros(int(0.50 * RATE), dtype=np.float32)
        t_axis = np.arange(int(0.06 * RATE), dtype=np.float32) / RATE
        tail_clip[int(0.43 * RATE) : int(0.49 * RATE)] = 0.25 * np.sin(2.0 * np.pi * 220.0 * t_axis)
        tr_tail, _ = trim_silence_16k(tail_clip, RATE)
        self.assertGreaterEqual(tr_tail.size, int(0.28 * RATE))

    def test_too_long_over_15s_rejected_before_wav2vec2_and_ready_telemetry(self):
        from fastapi.testclient import TestClient
        import app as service

        calls = {"acoustic": 0}
        base_sc = make_synthetic_scorer_for_spoken_phrase("nón")
        orig_fn = base_sc._acoustic_fn

        def counting_acoustic(w: np.ndarray):
            calls["acoustic"] += 1
            return orig_fn(w)

        base_sc._acoustic_fn = counting_acoustic
        over_15s_wav = make_wav16k_bytes(np.full(int(15.25 * RATE), 0.10, dtype=np.float32))

        with self.assertRaises(InvalidAudioError) as ctx:
            base_sc.score_payload(over_15s_wav, "nón")
        self.assertEqual(ctx.exception.code, "TOO_LONG")
        self.assertEqual(calls["acoustic"], 0)

        client = TestClient(service.app)
        prev_scorer = getattr(service.app.state, "pron_scorer", None)
        prev_engine = getattr(service.app.state, "engine", None)
        prev_cache = getattr(service.app.state, "ready_verified_cache", None)
        try:
            stub_engine = SimpleNamespace(
                provider="faster-whisper",
                name="tiny",
                revision="d90ca5fe260221311c53c58e660288d3deb8d356",
                preprocessing_version="decode-mono16k-quality-v2",
                warmup_ms=10.0,
                verify_local_ready=lambda: None,
            )
            service.app.state.engine = stub_engine
            service.app.state.ready_verified_cache = None
            service.app.state.pron_scorer = None

            r_no_pron = client.get("/ready")
            self.assertEqual(r_no_pron.status_code, 200)
            b0 = r_no_pron.json()
            self.assertEqual(b0["status"], "ready")
            self.assertFalse(b0["pronReady"])
            self.assertIsNone(b0["pronModel"])
            self.assertFalse(b0["pronCalibrated"])

            service.app.state.pron_scorer = base_sc
            r_with_pron = client.get("/ready")
            self.assertEqual(r_with_pron.status_code, 200)
            b1 = r_with_pron.json()
            self.assertTrue(b1["pronReady"])
            self.assertEqual(b1["pronModel"], "hermetic-test-pron-v2")
            self.assertTrue(b1["pronCalibrated"])

            r_score_long = client.post(
                "/pronunciation/score",
                data={"target_text": "nón"},
                files={"file": ("over15s.wav", over_15s_wav, "audio/wav")},
            )
            self.assertEqual(r_score_long.status_code, 422)
            self.assertEqual(r_score_long.json()["code"], "AUDIO_TOO_LONG")
            self.assertEqual(calls["acoustic"], 0)
        finally:
            service.app.state.pron_scorer = prev_scorer
            service.app.state.engine = prev_engine
            service.app.state.ready_verified_cache = prev_cache

    def test_child_vtln_warping_and_northern_v_z_front_vowel_allophony(self):
        high_child = make_harmonic_speech_like(0.75, f0_start=300.0, f0_end=330.0)
        f0_child = track_utterance_f0(high_child)
        self.assertGreaterEqual(f0_child.ref_f0_hz, 290.0)
        warped, time_scale = normalize_child_vtln_16k(high_child, f0_child.ref_f0_hz)
        self.assertGreater(warped.size, high_child.size)
        self.assertLess(time_scale, 0.90)
        f0_after = track_utterance_f0(warped)
        self.assertLess(f0_after.ref_f0_hz, 260.0)

        # Northern labiodental allophony: "vẽ" pronounced with [z]-like friction before front vowel 'e' passes
        sc_ve_as_ze = make_synthetic_scorer_for_spoken_phrase("dẽ")
        res_ve = sc_ve_as_ze.score_samples(make_harmonic_speech_like(0.75), "vẽ", "NORTH_STANDARD")
        self.assertTrue(res_ve["syllableObjects"][0].initial.ok)
        self.assertEqual(res_ve["overallVerdict"], "CORRECT")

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

    def test_nga_mid_rime_glottal_bridge_and_creaky_single_syllable_carrier_guard(self):
        # Construct Northern ngã [32ʔ4] (0.64s): falling [225 -> 178 Hz], 2-frame (40 ms) [ʔ] closure,
        # then strong post-glottal [4] rising tail [205 -> 262 Hz]
        n = int(0.64 * RATE)
        t = np.arange(n, dtype=np.float64) / RATE
        f0_curve = np.where(t < 0.30, 225.0 - 155.0 * (t / 0.30), 195.0 + 210.0 * ((t - 0.30) / 0.34))
        phase = 2.0 * np.pi * np.cumsum(f0_curve) / RATE
        sig = (0.24 * np.sin(phase) + 0.12 * np.sin(2.0 * phase) + 0.06 * np.sin(3.0 * phase)).astype(np.float32)
        # Carve a 2-frame (~42 ms) mid-syllable glottal stop [ʔ] around 0.28..0.322s
        sig[int(0.280 * RATE) : int(0.322 * RATE)] *= 0.01

        f0_track = track_utterance_f0(sig)
        T = int(f0_track.f0_hz.size)
        V = len(PHONEME_VOCAB)
        logits = np.full((T, V), -9.0, dtype=np.float32)
        logits[:, 0] = 0.0
        logits[2:4, PHONEME_TO_ID["m"]] = 5.0
        # Two creaky vowel spikes across the 2-frame glottal gap (frames 9 and 13, inter_gap = 3 < 4, no consonant)
        logits[9:10, PHONEME_TO_ID["a"]] = 4.5
        logits[13:14, PHONEME_TO_ID["a"]] = 4.5
        max_l = np.max(logits, axis=-1, keepdims=True)
        ctc_lp = (logits - max_l) - np.log(np.sum(np.exp(logits - max_l), axis=-1, keepdims=True))

        # 1. Creaky single syllable must NOT trigger multi-word carrier_mode (vowel clusters == 1)
        self.assertEqual(_count_detected_vowel_clusters(ctc_lp), 1)
        # Whereas an intervening consonant peak ("l" at frame 11) splits into 2 syllable clusters
        logits_2syl = logits.copy()
        logits_2syl[11, PHONEME_TO_ID["l"]] = 4.5
        max_l2 = np.max(logits_2syl, axis=-1, keepdims=True)
        ctc_lp_2syl = (logits_2syl - max_l2) - np.log(np.sum(np.exp(logits_2syl - max_l2), axis=-1, keepdims=True))
        self.assertEqual(_count_detected_vowel_clusters(ctc_lp_2syl), 2)

        # 2. Force early e_frame right before the glottal stop (frame 13) and verify compute_rime_span
        #    bridges across the 2-frame unvoiced [ʔ] gap to recover the [4] rising tail up to ~frame 21+
        syl_ma = g2p_syllable("mã")
        _, per_toks = ctc_viterbi_forced_align(ctc_lp, [syl_ma])
        early_e = int(0.285 * RATE) // 320
        r_start, r_end = compute_rime_span(
            syl_ma,
            2,
            early_e,
            per_toks[0],
            ctc_log_probs=ctc_lp,
            f0_track=f0_track,
        )
        self.assertGreater(r_end, early_e + 4)
        cues = extract_syllable_tone_cues(f0_track, r_start, r_end)
        self.assertGreater(cues.late_rise_st, 3.0)

    def test_low_tone_child_vtln_f_scale_guard_prevents_downward_band_compression(self):
        # Dipping hỏi contour where >55% of frames sit in the 182 Hz pitch trough (median < 190 Hz),
        # while onset/offset frames reach 236 Hz (p85 >= 225 Hz) and child F3/F4 resonates at 3500 Hz.
        n = int(0.70 * RATE)
        t = np.arange(n, dtype=np.float64) / RATE
        f0_dip = np.where((t >= 0.14) & (t <= 0.52), 182.0, 236.0)
        phase = 2.0 * np.pi * np.cumsum(f0_dip) / RATE
        child_low_tone = (
            0.22 * np.sin(phase)
            + 0.11 * np.sin(2.0 * phase)
            + 0.08 * np.sin(2.0 * np.pi * 3550.0 * t)
        ).astype(np.float32)
        f0_child = track_utterance_f0(child_low_tone)
        self.assertLess(f0_child.ref_f0_hz, 195.0)
        f_scale_child = _estimate_vocal_tract_f_scale(f0_child, child_low_tone)
        self.assertGreaterEqual(f_scale_child, 1.00)

        # Adult male low voice (115..135 Hz) still scales down (< 0.92)
        male_wav = make_harmonic_speech_like(0.70, f0_start=135.0, f0_end=115.0)
        f0_male = track_utterance_f0(male_wav)
        self.assertLess(_estimate_vocal_tract_f_scale(f0_male, male_wav), 0.92)

    def test_back_vowel_coda_locus_direction_and_palatal_steady_state_s0_anchor(self):
        # Build two /u/ rimes (0.60s, r_start=2, coda_start=18, r_end=24):
        #   - alveolar "bùn": steady F2=880 Hz shifting UP to 1220 Hz at closure [frames 17..22]
        #   - velar    "bùng": steady F2=880 Hz dropping DOWN to 660 Hz at closure [frames 17..22]
        n = int(0.60 * RATE)
        t = np.arange(n, dtype=np.float64) / RATE
        base_voice = 0.16 * np.sin(2.0 * np.pi * 210.0 * t) + 0.08 * np.sin(2.0 * np.pi * 420.0 * t)
        in_closure = t >= (16.5 * 320 / RATE)

        f2_alv = np.where(in_closure, 1220.0, 880.0)
        f2_vel = np.where(in_closure, 660.0, 880.0)
        wav_bun = (base_voice + 0.14 * np.sin(2.0 * np.pi * np.cumsum(f2_alv) / RATE)).astype(np.float32)
        wav_bung = (base_voice + 0.14 * np.sin(2.0 * np.pi * np.cumsum(f2_vel) / RATE)).astype(np.float32)

        syl_bun = g2p_syllable("bùn")
        f0_bun = track_utterance_f0(wav_bun)
        f0_bung = track_utterance_f0(wav_bung)
        cues_bun = _compute_coda_dsp_cues(wav_bun, 1.0, syl_bun, 2, 24, 18, f0_bun, 24)
        cues_bung = _compute_coda_dsp_cues(wav_bung, 1.0, syl_bun, 2, 24, 18, f0_bung, 24)

        self.assertEqual(cues_bun["active"], 1.0)
        self.assertGreater(cues_bun["mur_back_alv_db"], cues_bung["mur_back_alv_db"] + 6.0)
        self.assertGreater(cues_bun["f2_pre"], cues_bung["f2_pre"] + 150.0)

        # Palatal nh- onset burst (2850 Hz in initial 20% of rime [frames 2..5]) must NOT contaminate
        # steady-state s0 [0.25 .. 0.55] where vowel /a/ holds F2=1650 Hz -> delta_cent near 0!
        in_palatal_onset = t < (5.0 * 320 / RATE)
        f2_nha = np.where(in_palatal_onset, 2850.0, 1650.0)
        wav_nhan = (
            base_voice
            + 0.10 * np.sin(2.0 * np.pi * 920.0 * t)
            + 0.12 * np.sin(2.0 * np.pi * np.cumsum(f2_nha) / RATE)
        ).astype(np.float32)
        cues_nhan = _compute_coda_dsp_cues(wav_nhan, 1.0, g2p_syllable("nhạn"), 2, 26, 20, track_utterance_f0(wav_nhan), 26)
        self.assertLess(abs(cues_nhan["delta_cent"]), 120.0)

    def test_quick_canonical_orthography_candidate_deduplication(self):
        from fastapi.testclient import TestClient
        import app as service

        parsed = service._parse_quick_candidates(json.dumps(["hoà bình", "hòa bình", "nòa bình", "gì", "gi"]))
        self.assertEqual(parsed, ["hoà bình", "nòa bình", "gì", "gi"])

        wav_payload = make_wav16k_bytes(make_harmonic_speech_like(0.85))
        base_sc = make_synthetic_scorer_for_spoken_phrase("hòa bình")
        align_calls: list[str] = []
        orig_prep = base_sc._prepare_candidate_alignment

        def spy_prep(ctc_lp, tone_h, f0_track, syllables):
            align_calls.append(" ".join(s.text for s in syllables))
            return orig_prep(ctc_lp, tone_h, f0_track, syllables)

        base_sc._prepare_candidate_alignment = spy_prep
        res = base_sc.score_quick_payload(
            wav_payload,
            target_text="hòa bình",
            candidates=["hoà bình", "nòa bình"],
        )
        self.assertEqual(res["verdict"], "CORRECT")
        self.assertEqual(res["matchedText"], "hòa bình")
        self.assertEqual(res["matchedIndex"], 0)
        self.assertEqual([c["text"] for c in res["candidateScores"]], ["hòa bình", "nòa bình"])
        self.assertEqual(align_calls, ["hòa bình", "nòa bình"])

        client = TestClient(service.app)
        prev_scorer = getattr(service.app.state, "pron_scorer", None)
        try:
            service.app.state.pron_scorer = make_synthetic_scorer_for_spoken_phrase("hoà bình")
            r_http = client.post(
                "/pronunciation/quick",
                data={
                    "target_text": "hòa bình",
                    "candidates": json.dumps(["hoà bình", "nòa bình"]),
                },
                files={"file": ("clip.wav", wav_payload, "audio/wav")},
            )
            self.assertEqual(r_http.status_code, 200)
            body = r_http.json()
            self.assertEqual(body["matchedText"], "hòa bình")
            self.assertEqual(body["matchedIndex"], 0)
            self.assertEqual([c["text"] for c in body["candidateScores"]], ["hòa bình", "nòa bình"])
        finally:
            service.app.state.pron_scorer = prev_scorer

    def test_condition_browser_mic_16k_clean_bypass_hum_thump_quiet_recovery_and_adr0002(self):
        # 1. Bit-exact clean bypass on clean studio / human speech
        clean = make_harmonic_speech_like(0.85, f0_start=185.0, f0_end=235.0)
        cond_clean = condition_browser_mic_16k(clean, RATE)
        self.assertTrue(np.array_equal(cond_clean, clean))
        tr_cond, off_cond = _condition_and_trim_16k(clean, RATE)
        tr_orig, off_orig = trim_silence_16k(clean, RATE)
        self.assertEqual(off_cond, off_orig)
        self.assertTrue(np.array_equal(tr_cond, tr_orig))

        # 2. 50/100 Hz mains hum + 42 Hz plosive thump attenuation while preserving >= 85 Hz baritone voice (< 0.05 dB)
        n = int(0.95 * RATE)
        t = np.arange(n, dtype=np.float64) / RATE
        baritone_voice = (
            0.14 * np.sin(2.0 * np.pi * 88.0 * t)
            + 0.12 * np.sin(2.0 * np.pi * 176.0 * t)
            + 0.09 * np.sin(2.0 * np.pi * 264.0 * t)
            + 0.06 * np.sin(2.0 * np.pi * 352.0 * t)
        ).astype(np.float32)
        hum_50_100 = (0.075 * np.sin(2.0 * np.pi * 50.0 * t) + 0.040 * np.sin(2.0 * np.pi * 100.0 * t)).astype(np.float32)
        plosive_42 = (0.26 * np.sin(2.0 * np.pi * 42.0 * t) * np.exp(-(((t - 0.12) / 0.04) ** 2))).astype(np.float32)
        noisy = (baritone_voice + hum_50_100 + plosive_42).astype(np.float32)

        cleaned = condition_browser_mic_16k(noisy, RATE)
        spec_before = np.abs(np.fft.rfft(noisy))
        spec_after = np.abs(np.fft.rfft(cleaned))
        freqs = np.fft.rfftfreq(n, 1.0 / RATE)

        def _band_energy(sp: np.ndarray, lo: float, hi: float) -> float:
            m = (freqs >= lo) & (freqs <= hi)
            return float(np.sum(sp[m].astype(np.float64) ** 2))

        hum50_atten_db = 10.0 * np.log10((_band_energy(spec_after, 48.5, 51.5) + 1e-18) / _band_energy(spec_before, 48.5, 51.5))
        hum100_atten_db = 10.0 * np.log10((_band_energy(spec_after, 98.0, 102.0) + 1e-18) / _band_energy(spec_before, 98.0, 102.0))
        thump42_atten_db = 10.0 * np.log10((_band_energy(spec_after, 36.0, 45.0) + 1e-18) / _band_energy(spec_before, 36.0, 45.0))
        self.assertLess(hum50_atten_db, -18.0)
        self.assertLess(hum100_atten_db, -14.0)
        self.assertLess(thump42_atten_db, -11.0)

        # Verify >= 85 Hz baritone harmonic speech energy & zero phase shift
        spec_voice_ref = np.fft.rfft(baritone_voice)
        spec_voice_out = np.fft.rfft(cleaned)
        for f_harm in (176.0, 264.0, 352.0):
            b_idx = int(np.argmin(np.abs(freqs - f_harm)))
            gain_db = 20.0 * np.log10(abs(spec_voice_out[b_idx]) / max(abs(spec_voice_ref[b_idx]), 1e-12))
            phase_diff = abs(float(np.angle(spec_voice_out[b_idx] * np.conj(spec_voice_ref[b_idx]))))
            self.assertLess(abs(gain_db), 0.05)
            self.assertLess(phase_diff, 0.03)

        # 3. Quiet child speech (RMS = 0.012) with hỏi dipping trough recovers voiced F0 without clipping + ADR 0002 invariance
        u_grid = np.linspace(-1.0, 1.0, n)
        f0_child = 215.0 + 75.0 * (u_grid ** 2)
        env_trough = 0.32 + 0.68 * (u_grid ** 2)  # pitch trough also dips in amplitude like real child hỏi
        ph_c = 2.0 * np.pi * np.cumsum(f0_child) / RATE
        raw_child = (env_trough * (0.65 * np.sin(ph_c) + 0.25 * np.sin(2.0 * ph_c) + 0.10 * np.sin(3.0 * ph_c))).astype(np.float32)
        raw_child_rms = float(np.sqrt(np.mean(raw_child.astype(np.float64) ** 2)))
        quiet_child = (raw_child * np.float32(0.012 / raw_child_rms)).astype(np.float32)

        quiet_wav = make_wav16k_bytes(quiet_child)
        dec_quiet = decode_audio(quiet_wav)
        self.assertAlmostEqual(dec_quiet.rms, 0.012, delta=0.0005)
        self.assertEqual(dec_quiet.clipping_ratio, 0.0)
        self.assertEqual(dec_quiet.code, "OK")

        uncond_f0 = track_utterance_f0(quiet_child)
        cond_child = condition_browser_mic_16k(quiet_child, RATE)
        cond_f0 = track_utterance_f0(cond_child)
        self.assertLessEqual(float(np.max(np.abs(cond_child))), 0.925)
        self.assertGreater(int(np.count_nonzero(cond_f0.voiced)), int(np.count_nonzero(uncond_f0.voiced)) + 8)

        sc = make_synthetic_scorer_for_spoken_phrase("mả")
        scored = sc.score_payload(quiet_wav, "mả", "NORTH_STANDARD")
        # ADR 0002: reported audioQuality reflects raw DecodedAudio metrics before DSP gain!
        self.assertAlmostEqual(scored["audioQuality"]["rms"], round(dec_quiet.rms, 6), places=6)
        self.assertEqual(scored["audioQuality"]["clippingRatio"], 0.0)
        self.assertEqual(scored["qualityCode"], "OK")


if __name__ == "__main__":
    unittest.main()
