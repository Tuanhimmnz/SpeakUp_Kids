"""Deterministic unit tests for Wave 2 (v2.3.0) Track A Speech DSP resilience & lock-free concurrency."""

from __future__ import annotations

import concurrent.futures
import io
import json
import math
import os
import sys
import threading
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

import numpy as np

SPEECH_DIR = Path(__file__).resolve().parent
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

import app as speech_app
from audio import SAMPLE_RATE, decode_audio
from pron.f0_contour import UtteranceF0Track, track_utterance_f0
from pron.g2p_north import (
    PHONEME_TO_ID,
    PHONEME_VOCAB,
    g2p_phrase,
    g2p_syllable,
    get_confusion_competitors,
)
from pron.scorer import (
    PronunciationScorer,
    PronunciationThresholds,
    _apply_quiet_child_gain_16k,
    _apply_stationary_wiener_noise_gate_16k,
    _apply_zero_phase_hpf_and_hum_notch_16k,
    _compute_dc_and_frame_rms_16k,
    _condition_and_trim_16k,
    _despike_transient_clicks_16k,
    _has_stationary_noise_floor_16k,
    _measure_browser_mic_guard_metrics_16k,
    condition_browser_mic_16k,
    set_dsp_v22_flags,
    trim_silence_16k,
)

RATE = SAMPLE_RATE


def _make_wav16k_bytes(samples: np.ndarray) -> bytes:
    pcm16 = np.clip(np.round(np.asarray(samples, dtype=np.float64) * 32767.0), -32768, 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(RATE)
        wf.writeframes(pcm16.tobytes())
    return buf.getvalue()


def _make_speech_utterance(
    duration_s: float = 0.90,
    f0_start: float = 195.0,
    f0_end: float = 240.0,
    amp: float = 0.28,
    pre_silence_s: float = 0.22,
    post_silence_s: float = 0.20,
) -> np.ndarray:
    n_pre = int(round(pre_silence_s * RATE))
    n_post = int(round(post_silence_s * RATE))
    n_body = max(640, int(round((duration_s - pre_silence_s - post_silence_s) * RATE)))
    f0_curve = np.linspace(f0_start, f0_end, n_body, dtype=np.float64)
    phase = 2.0 * np.pi * np.cumsum(f0_curve) / float(RATE)
    env = np.hanning(n_body) ** 0.35
    voiced = env * (
        0.58 * np.sin(phase)
        + 0.26 * np.sin(2.0 * phase + 0.2)
        + 0.11 * np.sin(3.0 * phase + 0.5)
        + 0.05 * np.sin(4.0 * phase + 0.8)
    )
    voiced = (amp * voiced / max(float(np.max(np.abs(voiced))), 1e-9)).astype(np.float32)
    return np.concatenate(
        [
            np.zeros(n_pre, dtype=np.float32),
            voiced,
            np.zeros(n_post, dtype=np.float32),
        ]
    )


def _log_softmax_rows(logits: np.ndarray) -> np.ndarray:
    x = np.asarray(logits, dtype=np.float64)
    mx = np.max(x, axis=-1, keepdims=True)
    sh = x - mx
    return (sh - np.log(np.sum(np.exp(sh), axis=-1, keepdims=True))).astype(np.float32)


def _make_hermetic_phrase_scorer(barrier: threading.Barrier | None = None) -> PronunciationScorer:
    """Hermetic scorer encoding waveform energy/frequency signature into deterministic CTC posteriors."""
    vocab_size = len(PHONEME_VOCAB)

    def fake_acoustic(waveform: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        if barrier is not None:
            barrier.wait(timeout=3.0)
        T = max(12, int(waveform.size) // 320)
        # Deterministic posterior favouring whichever phrase tokens match a synthetic seed tag
        tag_id = int(round(float(np.clip(np.mean(np.abs(waveform)) * 100.0, 1.0, vocab_size - 2))))
        logits = np.full((T, vocab_size), -5.0, dtype=np.float32)
        logits[:, 0] = -0.8
        logits[:, tag_id] = 2.4
        hid = np.zeros((T, 256), dtype=np.float32)
        hid[:, 0] = 1.0
        return _log_softmax_rows(logits), hid

    def fake_tone(pooled: np.ndarray, _f0: np.ndarray) -> np.ndarray:
        n_syl = int(pooled.shape[0])
        logits = np.full((n_syl, 6), -3.5, dtype=np.float32)
        logits[:, 0] = 3.2
        return _log_softmax_rows(logits)

    return PronunciationScorer(
        acoustic_fn=fake_acoustic,
        tone_fn=fake_tone,
        thresholds=PronunciationThresholds(calibrated=True),
        model_id="hermetic-v23",
    )


class DspV23ResilienceTests(unittest.TestCase):
    def setUp(self) -> None:
        set_dsp_v22_flags(reset=True)

    def tearDown(self) -> None:
        set_dsp_v22_flags(reset=True)

    # 1. Clean studio speech bypass + single-pass precomputed RMS/DC bit-exact parity
    def test_clean_studio_speech_bit_exact_bypass_and_single_pass_trim_parity(self) -> None:
        clean = _make_speech_utterance(0.92, f0_start=185.0, f0_end=235.0, amp=0.34)
        x0, rms = _compute_dc_and_frame_rms_16k(clean, RATE)
        lf_ratio, hum_f0, p95_rms, floor_rms, has_click = _measure_browser_mic_guard_metrics_16k(
            x0,
            RATE,
            _precomputed_rms=rms,
        )
        self.assertLess(lf_ratio, 0.10)
        self.assertEqual(hum_f0, 0.0)
        self.assertGreaterEqual(p95_rms, 0.042)
        self.assertLess(floor_rms, 0.0045)
        self.assertFalse(has_click)

        cond = condition_browser_mic_16k(clean, RATE)
        self.assertTrue(np.array_equal(cond, clean))

        tr_fast, off_fast = _condition_and_trim_16k(clean, RATE)
        tr_ref, off_ref = trim_silence_16k(clean, RATE)
        self.assertEqual(off_fast, off_ref)
        self.assertTrue(np.array_equal(tr_fast, tr_ref))

    # 2. Transient < 8 ms button-tap / mic-pop click despiker before quiet child gain + ADR 0002
    def test_transient_button_tap_click_detection_and_despiking_recovers_quiet_gain_adr0002(self) -> None:
        base = _make_speech_utterance(0.95, f0_start=225.0, f0_end=285.0, amp=0.30)
        quiet = (base * np.float32(0.08)).astype(np.float32)  # peak ~0.024, p95_rms ~0.014 (< 0.042)
        with_click = quiet.copy()
        t_click = np.arange(40, dtype=np.float32) / float(RATE)  # 2.5 ms (< 8 ms)
        impulse = (0.88 * np.sin(2.0 * np.pi * 1700.0 * t_click) * np.exp(-t_click / 0.0008)).astype(np.float32)
        with_click[900 : 900 + impulse.size] += impulse

        x0, rms = _compute_dc_and_frame_rms_16k(with_click, RATE)
        _, _, p95_rms, _, has_click = _measure_browser_mic_guard_metrics_16k(x0, RATE, _precomputed_rms=rms)
        self.assertTrue(has_click)

        despiked = _despike_transient_clicks_16k(x0, RATE, p95_rms=p95_rms)
        self.assertLess(float(np.max(np.abs(despiked[890:950]))), 0.05)

        tr_recovered, _ = _condition_and_trim_16k(with_click, RATE)
        tr_quiet_ref, _ = _condition_and_trim_16k(quiet, RATE)
        rec_rms = float(np.sqrt(np.mean(tr_recovered.astype(np.float64) ** 2)))
        raw_quiet_rms = float(np.sqrt(np.mean(quiet[3200:11200].astype(np.float64) ** 2)))
        # Quiet child gain (~5-6x) is unlocked once the 0.88 click spike is removed before peak headroom!
        self.assertGreater(rec_rms, raw_quiet_rms * 4.2)
        self.assertLessEqual(float(np.max(np.abs(tr_recovered))), 0.925)
        self.assertAlmostEqual(rec_rms, float(np.sqrt(np.mean(tr_quiet_ref.astype(np.float64) ** 2))), delta=0.004)

        # ADR 0002 raw DecodedAudio metrics must remain untouched
        wav_bytes = _make_wav16k_bytes(with_click)
        raw_dec = decode_audio(wav_bytes)
        scorer = _make_hermetic_phrase_scorer()
        scored = scorer.score_payload(wav_bytes, "con cá", "NORTH_STANDARD")
        self.assertEqual(scored["audioQuality"]["rms"], round(raw_dec.rms, 6))
        self.assertEqual(scored["audioQuality"]["clippingRatio"], round(raw_dec.clipping_ratio, 6))
        self.assertEqual(scored["qualityCode"], raw_dec.code)

    # 3. Normal plosive speech onset (> 8 ms sustained vowel flank, normal crest) does NOT false-trigger
    def test_plosive_speech_onset_never_false_triggers_click_despiker(self) -> None:
        utt = _make_speech_utterance(0.90, f0_start=175.0, f0_end=215.0, amp=0.58)
        # Add realistic 18 ms burst + sustained vowel transition (crest ~3.2, span > 8 ms)
        burst_n = int(0.018 * RATE)
        rng = np.random.default_rng(202603)
        burst = (0.48 * np.hanning(burst_n) * rng.standard_normal(burst_n)).astype(np.float32)
        onset_idx = int(0.22 * RATE) - burst_n // 2
        utt[onset_idx : onset_idx + burst_n] = np.clip(utt[onset_idx : onset_idx + burst_n] + burst, -0.82, 0.82)

        x0, rms = _compute_dc_and_frame_rms_16k(utt, RATE)
        _, _, _, _, has_click = _measure_browser_mic_guard_metrics_16k(x0, RATE, _precomputed_rms=rms)
        self.assertFalse(has_click)
        self.assertTrue(np.array_equal(condition_browser_mic_16k(utt, RATE), utt))

    # 4. SMPS 50 Hz rectified odd-harmonic comb (weak 50 Hz + strong 150 Hz & 250 Hz) detection & cancellation
    def test_smps_50hz_odd_harmonic_comb_detection_and_cancellation(self) -> None:
        speech = _make_speech_utterance(1.10, f0_start=192.0, f0_end=232.0, amp=0.30)
        t = np.arange(speech.size, dtype=np.float64) / float(RATE)
        smps_hum = (
            0.012 * np.sin(2.0 * np.pi * 50.0 * t + 0.2)
            + 0.055 * np.sin(2.0 * np.pi * 150.0 * t + 0.9)
            + 0.038 * np.sin(2.0 * np.pi * 250.0 * t + 1.7)
        ).astype(np.float32)
        noisy = (speech + smps_hum).astype(np.float32)

        x0, rms = _compute_dc_and_frame_rms_16k(noisy, RATE)
        _, hum_f0, _, _, _ = _measure_browser_mic_guard_metrics_16k(x0, RATE, _precomputed_rms=rms)
        self.assertEqual(hum_f0, 50.0)

        cleaned = condition_browser_mic_16k(noisy, RATE)
        freqs = np.fft.rfftfreq(noisy.size, 1.0 / float(RATE))
        sp_before = np.abs(np.fft.rfft(noisy)) ** 2
        sp_after = np.abs(np.fft.rfft(cleaned)) ** 2

        for f_h in (50.0, 150.0, 250.0):
            m = (freqs >= f_h - 1.5) & (freqs <= f_h + 1.5)
            atten_db = 10.0 * math.log10((float(np.sum(sp_after[m])) + 1e-18) / float(np.sum(sp_before[m])))
            self.assertLess(atten_db, -22.0, f"Expected > 22 dB attenuation at {f_h} Hz, got {atten_db:.2f} dB")

    # 5. SMPS 60 Hz odd/even harmonic comb (60, 120, 180, 240, 300 Hz) super-Gaussian zero-phase notch
    def test_smps_60hz_odd_harmonic_comb_detection_and_notch_attenuation(self) -> None:
        n = int(1.0 * RATE)
        t = np.arange(n, dtype=np.float64) / float(RATE)
        voice = (0.16 * np.sin(2.0 * np.pi * 205.0 * t) + 0.10 * np.sin(2.0 * np.pi * 410.0 * t)).astype(np.float32)
        hum60 = (
            0.015 * np.sin(2.0 * np.pi * 60.0 * t)
            + 0.048 * np.sin(2.0 * np.pi * 180.0 * t + 0.5)
            + 0.032 * np.sin(2.0 * np.pi * 300.0 * t + 1.2)
        ).astype(np.float32)
        sig = (voice + hum60).astype(np.float32)

        x0, rms = _compute_dc_and_frame_rms_16k(sig, RATE)
        _, hum_f0, _, _, _ = _measure_browser_mic_guard_metrics_16k(x0, RATE, _precomputed_rms=rms)
        self.assertEqual(hum_f0, 60.0)

        out = _apply_zero_phase_hpf_and_hum_notch_16k(x0, RATE, hum_f0=60.0, apply_hpf=False)
        freqs = np.fft.rfftfreq(n, 1.0 / float(RATE))
        sp_in = np.fft.rfft(sig)
        sp_out = np.fft.rfft(out)
        # Steady-state interior (excluding 120 ms zero-padded rectangular step boundaries) achieves > 25 dB attenuation
        trim_edge = int(0.14 * RATE)
        f_int = np.fft.rfftfreq(n - 2 * trim_edge, 1.0 / float(RATE))
        sp_in_int = np.fft.rfft(sig[trim_edge:-trim_edge])
        sp_out_int = np.fft.rfft(out[trim_edge:-trim_edge])
        for f_h in (180.0, 300.0):
            m_full = (freqs >= f_h - 1.5) & (freqs <= f_h + 1.5)
            atten_full_db = 10.0 * math.log10(
                (float(np.sum(np.abs(sp_out[m_full]) ** 2)) + 1e-18) / float(np.sum(np.abs(sp_in[m_full]) ** 2))
            )
            self.assertLess(atten_full_db, -15.0)
            m_int = (f_int >= f_h - 1.8) & (f_int <= f_h + 1.8)
            atten_int_db = 10.0 * math.log10(
                (float(np.sum(np.abs(sp_out_int[m_int]) ** 2)) + 1e-18) / float(np.sum(np.abs(sp_in_int[m_int]) ** 2))
            )
            self.assertLess(atten_int_db, -20.0)
        # 205 Hz voice harmonic (25 Hz away from 180 Hz notch) stays phase-true and unattenuated (< 0.05 dB)
        b205 = int(np.argmin(np.abs(freqs - 205.0)))
        gain_205_db = 20.0 * math.log10(abs(sp_out[b205]) / max(abs(sp_in[b205]), 1e-12))
        phase_205 = abs(float(np.angle(sp_out[b205] * np.conj(sp_in[b205]))))
        self.assertLess(abs(gain_205_db), 0.05)
        self.assertLess(phase_205, 0.03)

    # 6. Non-stationary human pitch glide crossing 150 Hz / 180 Hz never false-triggers hum comb
    def test_human_pitch_glide_near_150hz_and_180hz_never_false_triggers_hum(self) -> None:
        for f_start, f_end in ((144.0, 156.0), (173.0, 187.0)):
            voice = _make_speech_utterance(1.05, f0_start=f_start, f0_end=f_end, amp=0.32)
            x0, rms = _compute_dc_and_frame_rms_16k(voice, RATE)
            _, hum_f0, _, _, _ = _measure_browser_mic_guard_metrics_16k(x0, RATE, _precomputed_rms=rms)
            self.assertEqual(hum_f0, 0.0)
            self.assertTrue(np.array_equal(condition_browser_mic_16k(voice, RATE), voice))

    # 7. Stationary Wiener spectral gate attenuates < 4200 Hz background noise & leaves >= 4200 Hz sibilants untouched
    def test_stationary_wiener_noise_gate_attenuates_low_band_and_preserves_above_4200hz(self) -> None:
        speech = _make_speech_utterance(1.10, f0_start=205.0, f0_end=245.0, amp=0.35, pre_silence_s=0.28, post_silence_s=0.25)
        rng = np.random.default_rng(77)
        # Add high-frequency sibilant burst (4.6-7.4 kHz) right before voiced onset
        sib_n = int(0.11 * RATE)
        sib_white = rng.standard_normal(sib_n)
        sib_sp = np.fft.rfft(sib_white)
        sib_f = np.fft.rfftfreq(sib_n, 1.0 / float(RATE))
        sib_sp[(sib_f < 4600.0) | (sib_f > 7400.0)] = 0.0
        sibilant = np.fft.irfft(sib_sp, n=sib_n)
        sibilant = (0.12 * sibilant / (float(np.max(np.abs(sibilant))) + 1e-9)).astype(np.float32)
        sib_start = int(0.17 * RATE)
        speech[sib_start : sib_start + sib_n] += sibilant

        # Add stationary 700..3800 Hz fan/ventilation noise floor (RMS = 0.012 >= 0.0045)
        n_white = rng.standard_normal(speech.size)
        n_sp = np.fft.rfft(n_white)
        n_f = np.fft.rfftfreq(speech.size, 1.0 / float(RATE))
        n_sp[(n_f < 750.0) | (n_f > 3800.0)] = 0.0
        fan = np.fft.irfft(n_sp, n=speech.size)
        fan = (0.012 * fan / (float(np.sqrt(np.mean(fan * fan))) + 1e-12)).astype(np.float32)
        noisy = (speech + fan).astype(np.float32)

        gated = condition_browser_mic_16k(noisy, RATE)
        # 1) Lead background noise floor in [800..3600 Hz] is attenuated by ~7-9 dB (toward 0.35x floor)
        lead_before = float(np.sqrt(np.mean(noisy[: int(0.14 * RATE)].astype(np.float64) ** 2)))
        lead_after = float(np.sqrt(np.mean(gated[: int(0.14 * RATE)].astype(np.float64) ** 2)))
        self.assertLess(lead_after, lead_before * 0.50)

        # 2) High-frequency >= 4300 Hz sibilant band is preserved untouched (< 0.12 dB delta)
        sib_seg_in = noisy[sib_start : sib_start + sib_n]
        sib_seg_out = gated[sib_start : sib_start + sib_n]
        f_seg = np.fft.rfftfreq(sib_n, 1.0 / float(RATE))
        hi = f_seg >= 4350.0
        e_hi_in = float(np.sum(np.abs(np.fft.rfft(sib_seg_in)[hi]) ** 2))
        e_hi_out = float(np.sum(np.abs(np.fft.rfft(sib_seg_out)[hi]) ** 2))
        hi_diff_db = abs(10.0 * math.log10((e_hi_out + 1e-18) / (e_hi_in + 1e-18)))
        self.assertLess(hi_diff_db, 0.12)

    # 8. Wiener gate stays bypassed when floor_rms < 0.0045 OR on tightly cropped steady speech without pause
    def test_stationary_wiener_bypassed_below_0_0045_floor_and_on_unpadded_steady_voice(self) -> None:
        speech = _make_speech_utterance(0.95, amp=0.32)
        rng = np.random.default_rng(19)
        faint_noise = (0.0012 * rng.standard_normal(speech.size)).astype(np.float32)
        mild = (speech + faint_noise).astype(np.float32)
        self.assertTrue(np.array_equal(condition_browser_mic_16k(mild, RATE), mild))

        # Tightly cropped 100%-duty-cycle vowel without silence pause (floor_rms >= 0.05, p95/floor < 2.1)
        t_v = np.arange(int(0.75 * RATE), dtype=np.float64) / float(RATE)
        ph_v = 2.0 * np.pi * np.cumsum(np.linspace(190.0, 225.0, t_v.size)) / float(RATE)
        steady_voice = (0.16 * np.sin(ph_v) + 0.09 * np.sin(2.0 * ph_v) + 0.05 * np.sin(3.0 * ph_v)).astype(np.float32)
        x0, rms = _compute_dc_and_frame_rms_16k(steady_voice, RATE)
        _, _, p95_rms, floor_rms, _ = _measure_browser_mic_guard_metrics_16k(x0, RATE, _precomputed_rms=rms)
        self.assertFalse(_has_stationary_noise_floor_16k(floor_rms, p95_rms))
        self.assertTrue(np.array_equal(condition_browser_mic_16k(steady_voice, RATE), steady_voice))

    # 9. SMPS hum in silence pads that drops below 0.0045 after comb cancellation does NOT trigger Wiener
    def test_notched_mains_hum_without_broadband_noise_skips_wiener_gate(self) -> None:
        speech = _make_speech_utterance(1.0, f0_start=200.0, f0_end=240.0, amp=0.32)
        t = np.arange(speech.size, dtype=np.float64) / float(RATE)
        # Hum RMS in silence pads is ~0.020 >= 0.0045 before comb cancellation, ~0.0001 after!
        hum = (0.028 * np.sin(2.0 * np.pi * 150.0 * t)).astype(np.float32)
        noisy = (speech + hum).astype(np.float32)
        with patch("pron.scorer._apply_stationary_wiener_noise_gate_16k") as wiener_spy:
            cleaned = condition_browser_mic_16k(noisy, RATE)
            tr, _ = _condition_and_trim_16k(noisy, RATE)
            self.assertEqual(wiener_spy.call_count, 0)
            self.assertGreater(cleaned.size, 0)
            self.assertGreater(tr.size, 0)

    # 10. Degenerate waveforms (0-len, 1-sample, all-zero, single impulse, short, DC, square): zero NaN/Inf
    def test_degenerate_waveforms_produce_zero_nan_or_inf(self) -> None:
        impulse = np.zeros(int(0.45 * RATE), dtype=np.float32)
        impulse[1200] = 1.0
        square = np.where((np.arange(int(0.40 * RATE)) // 40) % 2 == 0, 0.95, -0.95).astype(np.float32)
        cases: list[tuple[str, np.ndarray]] = [
            ("empty", np.empty(0, dtype=np.float32)),
            ("single_sample", np.array([0.42], dtype=np.float32)),
            ("all_zero_500ms", np.zeros(int(0.50 * RATE), dtype=np.float32)),
            ("single_dirac_impulse", impulse),
            ("ultra_short_80ms", np.full(int(0.08 * RATE), 0.05, dtype=np.float32)),
            ("pure_dc_offset", np.full(int(0.50 * RATE), 0.45, dtype=np.float32)),
            ("full_scale_square", square),
        ]
        scorer = _make_hermetic_phrase_scorer()
        for name, arr in cases:
            with self.subTest(case=name):
                x0, rms = _compute_dc_and_frame_rms_16k(arr, RATE)
                metrics = _measure_browser_mic_guard_metrics_16k(x0, RATE, _precomputed_rms=rms)
                self.assertTrue(all(math.isfinite(float(v)) for v in metrics[:4]))
                d = _despike_transient_clicks_16k(x0, RATE, p95_rms=0.03)
                h = _apply_zero_phase_hpf_and_hum_notch_16k(x0, RATE, hum_f0=50.0, apply_hpf=True)
                w = _apply_stationary_wiener_noise_gate_16k(x0, RATE)
                g = _apply_quiet_child_gain_16k(x0, RATE)
                c = condition_browser_mic_16k(arr, RATE)
                tr, off = _condition_and_trim_16k(arr, RATE)
                for out in (x0, rms, d, h, w, g, c, tr):
                    self.assertTrue(np.all(np.isfinite(out)), f"Non-finite output in {name}")
                self.assertGreaterEqual(off, 0)
                if arr.size > 0:
                    res = scorer.score_samples(arr, "con cá", "NORTH_STANDARD")
                    self.assertTrue(math.isfinite(float(res["acousticScore"])))

    # 11. Lock-free _extract_features 6-tuple & true parallel ThreadPoolExecutor concurrency (Barrier(4) proof)
    def test_lock_free_extract_features_tuple_and_parallel_threadpool_concurrency(self) -> None:
        barrier = threading.Barrier(4)
        scorer = _make_hermetic_phrase_scorer(barrier=barrier)
        self.assertFalse(hasattr(scorer, "lock"))
        self.assertFalse(hasattr(scorer, "_tls"))

        sample_utt = _make_speech_utterance(0.75, amp=0.25)
        # Single-thread inspection of pure 6-tuple contract on a non-barrier scorer
        plain_scorer = _make_hermetic_phrase_scorer()
        feat_tuple = plain_scorer._extract_features(sample_utt)
        self.assertEqual(len(feat_tuple), 6)
        ctc_lp, tone_h, f0_track, trim_offset, trimmed, time_scale = feat_tuple
        self.assertEqual(ctc_lp.ndim, 2)
        self.assertEqual(tone_h.ndim, 2)
        self.assertIsInstance(f0_track, UtteranceF0Track)
        self.assertIsInstance(trim_offset, int)
        self.assertEqual(trimmed.ndim, 1)
        self.assertGreater(time_scale, 0.0)

        # If _extract_features held a lock, Barrier(4) inside acoustic_fn would deadlock/BrokenBarrierError!
        jobs = [
            (_make_wav16k_bytes(_make_speech_utterance(0.72, amp=0.20 + 0.04 * i)), phrase)
            for i, phrase in enumerate(("con cá", "quả na", "cây tre", "bầu trời"))
        ]
        ref_outputs = [plain_scorer.score_payload(wav_b, text) for wav_b, text in jobs]

        def _worker(idx: int) -> dict:
            wav_b, text = jobs[idx]
            if idx % 2 == 0:
                return scorer.score_payload(wav_b, text, "NORTH_STANDARD")
            return scorer.score_quick_payload(wav_b, candidates=[text, "mặt trời"], learner_profile="NORTH_STANDARD")

        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            futs = [pool.submit(_worker, i) for i in range(4)]
            results = [f.result(timeout=5.0) for f in futs]

        for idx in (0, 2):
            self.assertEqual(results[idx]["targetText"], ref_outputs[idx]["targetText"])
            self.assertEqual(results[idx]["overallVerdict"], ref_outputs[idx]["overallVerdict"])
            self.assertEqual(results[idx]["acousticScore"], ref_outputs[idx]["acousticScore"])
        for idx in (1, 3):
            self.assertEqual(len(results[idx]["candidateScores"]), 2)

    # 12. Single-pass score_payload -> score_samples(_precomputed_quality=...) parity
    def test_single_pass_score_payload_precomputed_quality_and_adr0002_invariance(self) -> None:
        utt = _make_speech_utterance(0.80, amp=0.24)
        wav_b = _make_wav16k_bytes(utt)
        dec = decode_audio(wav_b)
        scorer = _make_hermetic_phrase_scorer()

        from_payload = scorer.score_payload(wav_b, "quả cam", "NORTH_STANDARD")
        from_samples = scorer.score_samples(dec.samples, "quả cam", "NORTH_STANDARD")
        self.assertEqual(from_payload["overallVerdict"], from_samples["overallVerdict"])
        self.assertEqual(from_payload["acousticScore"], from_samples["acousticScore"])
        self.assertEqual(from_payload["syllables"], from_samples["syllables"])
        self.assertEqual(from_payload["audioQuality"], from_samples["audioQuality"])

    # 13. @lru_cache(maxsize=2048) on g2p_phrase & get_confusion_competitors + list mutation isolation
    def test_g2p_phrase_and_confusion_competitors_lru_cache_and_mutation_safety(self) -> None:
        g2p_phrase.cache_clear()
        get_confusion_competitors.cache_clear()

        first = g2p_phrase("con chim sẻ")
        info1 = g2p_phrase.cache_info()
        self.assertEqual(info1.maxsize, 2048)
        self.assertEqual(info1.misses, 1)

        # Mutating caller's returned list must NOT corrupt subsequent cached calls
        first.clear()
        second = g2p_phrase("con chim sẻ")
        self.assertEqual(len(second), 3)
        self.assertGreaterEqual(g2p_phrase.cache_info().hits, 1)

        syl = g2p_syllable("lúa")
        comps1 = get_confusion_competitors(syl, "NORTH_STANDARD")
        c_info1 = get_confusion_competitors.cache_info()
        self.assertEqual(c_info1.maxsize, 2048)
        self.assertGreater(len(comps1), 0)
        orig_len = len(comps1)
        comps1.pop()
        comps2 = get_confusion_competitors(syl, "NORTH_STANDARD")
        self.assertEqual(len(comps2), orig_len)
        self.assertGreaterEqual(get_confusion_competitors.cache_info().hits, 1)

    # 14. get_confusion_competitors cache stays coherent when DSP v2.2 flags toggle
    def test_g2p_competitors_cache_coherence_across_dsp_v22_flag_toggles(self) -> None:
        get_confusion_competitors.cache_clear()
        syl_nga = g2p_syllable("mã")

        set_dsp_v22_flags({"comp_nga_sac": True})
        with_sac = {c.competitor for c in get_confusion_competitors(syl_nga, "NORTH_STANDARD") if c.kind == "tone"}
        self.assertIn("sắc", with_sac)

        set_dsp_v22_flags({"comp_nga_sac": False})
        without_sac = {c.competitor for c in get_confusion_competitors(syl_nga, "NORTH_STANDARD") if c.kind == "tone"}
        self.assertNotIn("sắc", without_sac)

    # 15. app.py _parse_quick_candidates cache + SPEECH_MAX_INFLIGHT_PRON default thread scaling
    def test_app_parse_quick_candidates_lru_cache_and_pron_thread_budget(self) -> None:
        speech_app._parse_quick_candidates.cache_clear()
        raw = json.dumps(["quả na", "quả la", "hoà bình", "hòa bình"])
        c1 = speech_app._parse_quick_candidates(raw)
        self.assertEqual(c1, ["quả na", "quả la", "hoà bình"])
        c1.append("mutated")
        c2 = speech_app._parse_quick_candidates(raw)
        self.assertEqual(c2, ["quả na", "quả la", "hoà bình"])
        self.assertGreaterEqual(speech_app._parse_quick_candidates.cache_info().hits, 1)

        with (
            patch("os.cpu_count", return_value=6),
            patch.dict(os.environ, {"SPEECH_MAX_INFLIGHT_PRON": "2"}, clear=False),
            patch.object(Path, "is_dir", return_value=True),
            patch.object(Path, "is_file", return_value=True),
            patch("app.PronunciationScorer.from_model_dir") as from_dir_mock,
        ):
            os.environ.pop("SPEECH_PRON_THREADS", None)
            speech_app.load_pronunciation_scorer()
            self.assertEqual(from_dir_mock.call_args.kwargs["intra_op_threads"], 3)

    # 16. Sacred invariant: zero torch runtime imports
    def test_zero_torch_runtime_imports(self) -> None:
        self.assertNotIn("torch", sys.modules)


if __name__ == "__main__":
    unittest.main()
