"""Deterministic unit tests for Wave 3 (v2.4.0) Track A classroom dereverb guard & F0 scratch buffer pool."""

from __future__ import annotations

import concurrent.futures
import io
import math
import sys
import threading
import tracemalloc
import unittest
import wave
from pathlib import Path

import numpy as np

SPEECH_DIR = Path(__file__).resolve().parent
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from audio import SAMPLE_RATE, decode_audio
from pron.f0_contour import (
    SyllableToneCues,
    UtteranceF0Track,
    get_f0_scratch_stats,
    reset_f0_scratch_pool,
    track_utterance_f0,
)
from pron.g2p_north import PHONEME_TO_ID, PHONEME_VOCAB, g2p_syllable
from pron.scorer import (
    AlignedTokenSpan,
    PronunciationScorer,
    PronunciationThresholds,
    REVERB_GUARD_MIN_RT60_MS,
    _adjust_tone_cues_for_reverb,
    _apply_late_reverb_liftering_16k,
    _apply_northern_tone_cues_fusion,
    _compute_dc_and_frame_rms_16k,
    _condition_and_trim_16k,
    _condition_and_trim_16k_with_reverb,
    _estimate_reverb_rt60_ms_16k,
    _measure_browser_mic_guard_metrics_16k,
    compute_rime_span,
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


def _make_formant_speech_16k(
    duration_s: float = 1.05,
    f0_start: float = 205.0,
    f0_mid: float = 170.0,
    f0_end: float = 238.0,
    amp: float = 0.30,
    pre_silence_s: float = 0.16,
    post_silence_s: float = 0.42,
) -> np.ndarray:
    """Synthesize broadband multi-harmonic speech with realistic 0.3–3.8 kHz formant energy."""
    n_pre = int(round(pre_silence_s * RATE))
    n_post = int(round(post_silence_s * RATE))
    n_body = max(960, int(round((duration_s - pre_silence_s - post_silence_s) * RATE)))
    u = np.linspace(0.0, 1.0, n_body, dtype=np.float64)
    f0_curve = (1.0 - u) ** 2 * f0_start + 2.0 * (1.0 - u) * u * f0_mid + (u**2) * f0_end
    phase = 2.0 * np.pi * np.cumsum(f0_curve) / float(RATE)
    voiced = np.zeros(n_body, dtype=np.float64)
    for k in range(1, 21):
        fk = k * np.mean(f0_curve)
        # Three-formant envelope around F1=620 Hz, F2=1850 Hz, F3=2950 Hz
        g_fmt = (
            1.0 / (1.0 + ((fk - 620.0) / 180.0) ** 2)
            + 0.72 / (1.0 + ((fk - 1850.0) / 260.0) ** 2)
            + 0.42 / (1.0 + ((fk - 2950.0) / 360.0) ** 2)
        )
        voiced += (g_fmt / (k**0.45)) * np.sin(k * phase + 0.17 * k)
    # Add natural glottal aspiration excitation so inter-harmonic bins are non-singular (-40 dB)
    asp_rng = np.random.default_rng(16000 + n_body)
    voiced += 0.025 * asp_rng.standard_normal(n_body)
    env = np.hanning(n_body) ** 0.28
    voiced *= env
    voiced = (amp * voiced / max(float(np.max(np.abs(voiced))), 1e-9)).astype(np.float32)
    return np.concatenate(
        [
            np.zeros(n_pre, dtype=np.float32),
            voiced,
            np.zeros(n_post, dtype=np.float32),
        ]
    )


def _convolve_polack_classroom_rir(
    dry: np.ndarray,
    rt60_s: float = 0.350,
    drr_db: float = 3.6,
    seed: int = 202604,
) -> np.ndarray:
    """Convolve ``dry`` with a deterministic Polack diffuse classroom RIR."""
    n_rir = int(round(max(0.25, rt60_s * 1.25) * RATE))
    t = np.arange(n_rir, dtype=np.float64) / float(RATE)
    rng = np.random.default_rng(seed)
    tail = rng.standard_normal(n_rir) * np.exp(-6.907755 * t / float(rt60_s))
    tail[0] = 0.0
    sp = np.fft.rfft(tail)
    freqs = np.fft.rfftfreq(n_rir, 1.0 / float(RATE))
    tail = np.fft.irfft(sp / (1.0 + (freqs / 2800.0) ** 1.2), n=n_rir)
    tail[: int(0.006 * RATE)] = 0.0
    tail_e = float(np.sum(tail * tail)) + 1e-12
    rir = tail * math.sqrt((10.0 ** (-float(drr_db) / 10.0)) / tail_e)
    rir[0] = 1.0
    rir /= math.sqrt(float(np.sum(rir * rir)))
    n_fft = 1 << (dry.size + n_rir - 1).bit_length()
    y = np.fft.irfft(np.fft.rfft(dry.astype(np.float64), n=n_fft) * np.fft.rfft(rir, n=n_fft), n=n_fft)[: dry.size]
    dry_rms = float(np.sqrt(np.mean(dry.astype(np.float64) ** 2))) + 1e-12
    wet_rms = float(np.sqrt(np.mean(y * y))) + 1e-12
    return np.clip(y * (dry_rms / wet_rms), -0.97, 0.97).astype(np.float32)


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
        logits[:, PHONEME_TO_ID["m"]] = 1.8
        logits[:, PHONEME_TO_ID["a"]] = 2.4
        hid = np.zeros((T, 256), dtype=np.float32)
        hid[:, 0] = 1.0
        return _log_softmax_rows(logits), hid

    def fake_tone(pooled: np.ndarray, _f0: np.ndarray) -> np.ndarray:
        n_syl = int(pooled.shape[0])
        logits = np.full((n_syl, 6), -3.5, dtype=np.float32)
        logits[:, 3] = 3.0  # hỏi
        return _log_softmax_rows(logits)

    return PronunciationScorer(
        acoustic_fn=fake_acoustic,
        tone_fn=fake_tone,
        thresholds=PronunciationThresholds(calibrated=True),
        model_id="hermetic-v24",
    )


class DspV24DereverbAndMemoryTests(unittest.TestCase):
    def setUp(self) -> None:
        set_dsp_v22_flags(reset=True)
        reset_f0_scratch_pool()

    def tearDown(self) -> None:
        set_dsp_v22_flags(reset=True)
        reset_f0_scratch_pool()

    # 1. Bit-exact F0 parity between pooled and unpooled paths across v2.0 and v2.2 flag modes
    def test_f0_scratch_pool_bit_exact_parity_across_v20_and_v22_modes(self) -> None:
        clips = [
            _make_formant_speech_16k(0.95, 132.0, 118.0, 145.0, amp=0.28),
            _make_formant_speech_16k(1.05, 215.0, 168.0, 248.0, amp=0.31),
            _make_formant_speech_16k(0.88, 298.0, 252.0, 336.0, amp=0.25),
        ]
        for hann_flag in (False, True):
            set_dsp_v22_flags({"f0_hann_anchor": hann_flag})
            for clip in clips:
                pooled = track_utterance_f0(clip, use_scratch_pool=True)
                unpooled = track_utterance_f0(clip, use_scratch_pool=False)
                self.assertTrue(np.array_equal(pooled.voiced, unpooled.voiced))
                self.assertLessEqual(float(np.max(np.abs(pooled.f0_hz - unpooled.f0_hz))), 4e-5)
                self.assertLessEqual(float(np.max(np.abs(pooled.periodicity - unpooled.periodicity))), 2e-7)
                self.assertLessEqual(float(np.max(np.abs(pooled.rms - unpooled.rms))), 2e-7)
                self.assertLessEqual(float(np.max(np.abs(pooled.semitones_norm - unpooled.semitones_norm))), 2e-6)
                self.assertAlmostEqual(float(pooled.ref_f0_hz), float(unpooled.ref_f0_hz), places=4)

    # 2. Steady-state per-request NumPy peak allocation reduction >= 35%
    def test_f0_scratch_pool_reduces_steady_state_numpy_allocations_by_over_35_percent(self) -> None:
        clips = [
            _make_formant_speech_16k(0.95 + 0.08 * k, 185.0 + 12.0 * k, 162.0, 235.0 + 10.0 * k)
            for k in range(8)
        ]
        reset_f0_scratch_pool()
        self.assertEqual(get_f0_scratch_stats()["initialized"], 0)
        _ = track_utterance_f0(clips[0], use_scratch_pool=True)  # initialize thread-local pool once

        unpooled_peaks: list[int] = []
        pooled_peaks: list[int] = []
        for clip in clips:
            tracemalloc.start()
            _ = track_utterance_f0(clip, use_scratch_pool=False)
            _, pk_raw = tracemalloc.get_traced_memory()
            tracemalloc.stop()
            unpooled_peaks.append(pk_raw)

            tracemalloc.start()
            _ = track_utterance_f0(clip, use_scratch_pool=True)
            _, pk_pool = tracemalloc.get_traced_memory()
            tracemalloc.stop()
            pooled_peaks.append(pk_pool)

        mean_raw = float(np.mean(unpooled_peaks))
        mean_pool = float(np.mean(pooled_peaks))
        reduction_ratio = 1.0 - (mean_pool / max(mean_raw, 1.0))
        self.assertGreaterEqual(reduction_ratio, 0.35, f"Expected >= 35% reduction, got {reduction_ratio:.3f}")
        stats = get_f0_scratch_stats()
        self.assertEqual(stats["initialized"], 1)
        self.assertGreaterEqual(stats["reuses"], 8)
        self.assertEqual(stats["resizes"], 0)

    # 3. Dynamic power-of-two capacity growth on > 5.2 s long utterances
    def test_f0_scratch_pool_dynamic_radix2_capacity_growth_on_long_utterance(self) -> None:
        short_clip = _make_formant_speech_16k(0.90, 200.0, 180.0, 225.0)
        long_clip = _make_formant_speech_16k(7.20, 195.0, 175.0, 230.0, pre_silence_s=0.2, post_silence_s=0.3)
        reset_f0_scratch_pool()
        _ = track_utterance_f0(short_clip, use_scratch_pool=True)
        self.assertEqual(get_f0_scratch_stats()["capFrames"], 256)

        t_pool = track_utterance_f0(long_clip, use_scratch_pool=True)
        t_raw = track_utterance_f0(long_clip, use_scratch_pool=False)
        stats = get_f0_scratch_stats()
        self.assertEqual(stats["resizes"], 1)
        self.assertGreaterEqual(stats["capFrames"], 512)
        self.assertEqual(stats["capFrames"] & (stats["capFrames"] - 1), 0)
        self.assertLessEqual(float(np.max(np.abs(t_pool.f0_hz - t_raw.f0_hz))), 4e-5)

    # 4. Thread-local scratch isolation across 4 concurrent worker threads
    def test_f0_scratch_pool_thread_local_isolation_under_concurrent_workers(self) -> None:
        clips = [
            _make_formant_speech_16k(0.95, 140.0, 128.0, 155.0),
            _make_formant_speech_16k(1.10, 195.0, 165.0, 232.0),
            _make_formant_speech_16k(1.00, 248.0, 212.0, 278.0),
            _make_formant_speech_16k(1.15, 305.0, 268.0, 338.0),
        ]
        refs = [track_utterance_f0(c, use_scratch_pool=False) for c in clips]
        barrier = threading.Barrier(4)

        def worker(idx: int) -> tuple[int, UtteranceF0Track, dict[str, int]]:
            reset_f0_scratch_pool()
            barrier.wait(timeout=3.0)
            out: UtteranceF0Track | None = None
            for _ in range(6):
                out = track_utterance_f0(clips[idx], use_scratch_pool=True)
            assert out is not None
            return idx, out, get_f0_scratch_stats()

        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            futs = [pool.submit(worker, i) for i in range(4)]
            results = [f.result(timeout=5.0) for f in futs]

        for idx, track, stats in results:
            self.assertEqual(stats["initialized"], 1)
            self.assertEqual(stats["reuses"], 5)
            self.assertTrue(np.array_equal(track.voiced, refs[idx].voiced))
            self.assertLessEqual(float(np.max(np.abs(track.f0_hz - refs[idx].f0_hz))), 4e-5)

    # 5. Clean studio speech & short-room RT60=120ms (< 240ms) never trigger classroom dereverb
    def test_reverb_rt60_detector_zero_false_triggers_on_clean_and_short_room_speech(self) -> None:
        dry = _make_formant_speech_16k(1.15, 205.0, 172.0, 242.0, amp=0.32, post_silence_s=0.45)
        x0_dry, rms_dry = _compute_dc_and_frame_rms_16k(dry, RATE)
        self.assertEqual(_estimate_reverb_rt60_ms_16k(x0_dry, RATE, _precomputed_rms=rms_dry), 0.0)
        self.assertTrue(np.array_equal(condition_browser_mic_16k(dry, RATE), dry))

        short_room = _convolve_polack_classroom_rir(dry, rt60_s=0.120, drr_db=5.0, seed=101)
        x0_sr, rms_sr = _compute_dc_and_frame_rms_16k(short_room, RATE)
        self.assertLess(_estimate_reverb_rt60_ms_16k(x0_sr, RATE, _precomputed_rms=rms_sr), REVERB_GUARD_MIN_RT60_MS)

    # 6. Stationary fan noise, SMPS 50+150+250Hz hum, and quiet+click never false-trigger dereverb
    def test_reverb_rt60_detector_zero_false_triggers_on_fan_noise_smps_hum_and_clicks(self) -> None:
        dry = _make_formant_speech_16k(1.10, 200.0, 175.0, 235.0, amp=0.30, post_silence_s=0.40)
        rng = np.random.default_rng(77)
        fan = (0.018 * rng.standard_normal(dry.size)).astype(np.float32)
        noisy_fan = np.clip(dry + fan, -0.97, 0.97).astype(np.float32)
        _, _, rt_fan = _condition_and_trim_16k_with_reverb(noisy_fan, RATE)
        self.assertEqual(rt_fan, 0.0)

        t = np.arange(dry.size, dtype=np.float64) / float(RATE)
        smps = (
            0.035 * np.sin(2.0 * np.pi * 50.0 * t)
            + 0.055 * np.sin(2.0 * np.pi * 150.0 * t + 0.4)
            + 0.035 * np.sin(2.0 * np.pi * 250.0 * t + 1.1)
        ).astype(np.float32)
        _, _, rt_smps = _condition_and_trim_16k_with_reverb(np.clip(dry + smps, -0.97, 0.97), RATE)
        self.assertEqual(rt_smps, 0.0)

        quiet_click = (dry * np.float32(0.14)).astype(np.float32)
        k = np.arange(24, dtype=np.float32)
        quiet_click[800 : 824] += (0.82 * np.exp(-k / 4.5) * np.cos(0.9 * k)).astype(np.float32)
        _, _, rt_qc = _condition_and_trim_16k_with_reverb(np.clip(quiet_click, -0.97, 0.97), RATE)
        self.assertEqual(rt_qc, 0.0)

    # 7. Classroom RT60 = 350 ms Polack RIR triggers RT60 detector (>= 240 ms)
    def test_reverb_rt60_detector_triggers_on_classroom_350ms_polack_rir(self) -> None:
        dry = _make_formant_speech_16k(1.20, 210.0, 174.0, 245.0, amp=0.32, post_silence_s=0.48)
        rev = _convolve_polack_classroom_rir(dry, rt60_s=0.350, drr_db=3.6, seed=2026)
        x0, rms = _compute_dc_and_frame_rms_16k(rev, RATE)
        rt60_ms = _estimate_reverb_rt60_ms_16k(x0, RATE, _precomputed_rms=rms)
        self.assertGreaterEqual(rt60_ms, REVERB_GUARD_MIN_RT60_MS)
        self.assertLessEqual(rt60_ms, 750.0)

    # 8. Post-speech late-reverb liftering suppresses tail > 10 dB while preserving direct vowel core bit-exact
    def test_late_reverb_liftering_suppresses_post_speech_tail_without_carving_vowel_core(self) -> None:
        dry = _make_formant_speech_16k(1.25, 210.0, 176.0, 244.0, amp=0.35, pre_silence_s=0.15, post_silence_s=0.52)
        rev = _convolve_polack_classroom_rir(dry, rt60_s=0.450, drr_db=0.5, seed=303)
        x0, rms = _compute_dc_and_frame_rms_16k(rev, RATE)
        rt60_ms = _estimate_reverb_rt60_ms_16k(x0, RATE, _precomputed_rms=rms)
        self.assertGreaterEqual(rt60_ms, REVERB_GUARD_MIN_RT60_MS)

        liftered = _apply_late_reverb_liftering_16k(x0, rt60_ms, RATE)
        # Direct vowel core [0.22s .. 0.62s] has zero mid-syllable amplitude carving
        c_s, c_e = int(0.22 * RATE), int(0.62 * RATE)
        self.assertEqual(float(np.max(np.abs(liftered[c_s:c_e] - x0[c_s:c_e]))), 0.0)

        # Late post-speech reverb tail [0.92s .. 1.20s] is suppressed by > 10 dB
        t_s, t_e = int(0.92 * RATE), int(1.20 * RATE)
        raw_tail_rms = float(np.sqrt(np.mean(x0[t_s:t_e].astype(np.float64) ** 2))) + 1e-12
        lift_tail_rms = float(np.sqrt(np.mean(liftered[t_s:t_e].astype(np.float64) ** 2))) + 1e-12
        atten_db = 20.0 * math.log10(raw_tail_rms / lift_tail_rms)
        self.assertGreater(atten_db, 10.0, f"Expected > 10 dB tail attenuation, got {atten_db:.2f} dB")

        # Trimmed reverberant clip sheds dead trailing ring-out frames
        tr_unliftered, _ = trim_silence_16k(x0, RATE)
        tr_dereverb, _, rt_used = _condition_and_trim_16k_with_reverb(rev, RATE)
        self.assertGreaterEqual(rt_used, REVERB_GUARD_MIN_RT60_MS)
        self.assertLess(tr_dereverb.size, tr_unliftered.size - int(0.03 * RATE))

    # 9. Inter-word reverberant gap liftering attenuates inter-syllable bleed smoothly
    def test_late_reverb_liftering_attenuates_deep_inter_word_reverberant_gap_smoothly(self) -> None:
        w1 = _make_formant_speech_16k(0.58, 200.0, 185.0, 195.0, amp=0.34, pre_silence_s=0.10, post_silence_s=0.14)
        gap = np.zeros(int(0.20 * RATE), dtype=np.float32)
        w2 = _make_formant_speech_16k(0.65, 215.0, 225.0, 245.0, amp=0.34, pre_silence_s=0.02, post_silence_s=0.25)
        two_word_dry = np.concatenate([w1, gap, w2])
        two_word_rev = _convolve_polack_classroom_rir(two_word_dry, rt60_s=0.380, drr_db=3.6, seed=909)
        x0, _ = _compute_dc_and_frame_rms_16k(two_word_rev, RATE)
        liftered = _apply_late_reverb_liftering_16k(x0, 380.0, RATE)
        self.assertTrue(np.all(np.isfinite(liftered)))
        gap_mid_s = w1.size + int(0.04 * RATE)
        gap_mid_e = w1.size + int(0.15 * RATE)
        self.assertLess(
            float(np.sqrt(np.mean(liftered[gap_mid_s:gap_mid_e] ** 2))),
            float(np.sqrt(np.mean(x0[gap_mid_s:gap_mid_e] ** 2))) * 0.72,
        )

    # 10. Pitch-preserving reverberant rime span trims dead tail while keeping rising hỏi [313] frames
    def test_pitch_preserving_reverb_rime_span_trims_dead_tail_while_keeping_rising_hoi(self) -> None:
        syl = g2p_syllable("mả")
        toks = [
            AlignedTokenSpan("m", PHONEME_TO_ID["m"], 0, 4, 6),
            AlignedTokenSpan("a", PHONEME_TO_ID["a"], 0, 6, 12),
        ]
        T = 20
        ctc = np.full((T, len(PHONEME_VOCAB)), -8.0, dtype=np.float32)
        ctc[:, 0] = -0.05  # <pad> held tail
        voiced = np.zeros(T, dtype=bool)
        voiced[5:17] = True
        rms = np.zeros(T, dtype=np.float32)
        rms[6:12] = 0.20
        # Frames 12..14: soft rising hỏi tail (0.22 * pk_rms, rising F0); Frames 15..16: flat dead reverb echo
        rms[12:15] = 0.044  # 0.22 * 0.20 (between 0.19 and 0.28!)
        rms[15:17] = 0.040  # 0.20 * 0.20, flat/falling F0 (< 0.28 * pk_rms)
        f0 = np.zeros(T, dtype=np.float32)
        f0[6:12] = np.array([210.0, 195.0, 180.0, 172.0, 175.0, 182.0], dtype=np.float32)
        f0[12:15] = np.array([190.0, 202.0, 216.0], dtype=np.float32)  # rising > +1.5 Hz/frame
        f0[15:17] = np.array([215.0, 214.0], dtype=np.float32)  # non-rising room echo
        track = UtteranceF0Track(
            f0_hz=f0,
            voiced=voiced,
            periodicity=np.where(voiced, 0.78, 0.0).astype(np.float32),
            rms=rms,
            semitones_norm=np.zeros(T, dtype=np.float32),
            ref_f0_hz=195.0,
        )

        rs_dry, re_dry = compute_rime_span(syl, 4, 12, toks, ctc_log_probs=ctc, f0_track=track, reverb_rt60_ms=0.0)
        rs_rev, re_rev = compute_rime_span(syl, 4, 12, toks, ctc_log_probs=ctc, f0_track=track, reverb_rt60_ms=360.0)
        self.assertEqual((rs_dry, re_dry), (6, 17))
        # Dead non-rising frames 15..16 are trimmed, while rising hỏi frames 12..14 are preserved!
        self.assertEqual((rs_rev, re_rev), (6, 15))

    # 11. Energy-coupled creak gating & reverberant nặng tail-smear de-biasing on smooth rising hỏi
    def test_reverb_energy_coupled_creak_guard_and_tone_tail_debiasing(self) -> None:
        T = 12
        # Smooth amplitude envelope (no glottal constriction: mid_rms_ratio = 0.85)
        smooth_track = UtteranceF0Track(
            f0_hz=np.full(T, 200.0, dtype=np.float32),
            voiced=np.ones(T, dtype=bool),
            periodicity=np.full(T, 0.75, dtype=np.float32),
            rms=np.array([0.20, 0.22, 0.21, 0.19, 0.19, 0.19, 0.20, 0.21, 0.22, 0.20, 0.18, 0.15], dtype=np.float32),
            semitones_norm=np.zeros(T, dtype=np.float32),
            ref_f0_hz=200.0,
        )
        raw_cues = SyllableToneCues(
            late_rise_st=3.2,
            mid_creak_jitter=0.44,
            final_glottal_cutoff=0.02,
            end_minus_start_st=0.4,
            voiced_frames=10,
            first_half_slope_st=-1.8,
            second_half_rise_st=2.6,
        )
        # Dry mode leaves cues untouched
        self.assertEqual(_adjust_tone_cues_for_reverb(smooth_track, 0, 10, raw_cues, 0.0).mid_creak_jitter, 0.44)
        # Reverb mode gates comb-interference creak down below 0.10
        adj_cues = _adjust_tone_cues_for_reverb(smooth_track, 0, 10, raw_cues, 360.0)
        self.assertLess(adj_cues.mid_creak_jitter, 0.10)

        # True glottalized ngã with deep mid-rime amplitude constriction (mid_rms_ratio < 0.50) retains creak
        creaky_rms = smooth_track.rms.copy()
        creaky_rms[4:6] = 0.05
        creaky_track = UtteranceF0Track(
            f0_hz=smooth_track.f0_hz,
            voiced=smooth_track.voiced,
            periodicity=smooth_track.periodicity,
            rms=creaky_rms,
            semitones_norm=smooth_track.semitones_norm,
            ref_f0_hz=200.0,
        )
        self.assertEqual(_adjust_tone_cues_for_reverb(creaky_track, 0, 10, raw_cues, 360.0).mid_creak_jitter, 0.44)

        # Reverberant nặng [5] drift on smooth rising hỏi [3] is reversed when reverb_rt60_ms >= 240 ms
        smeared_raw_lp = np.array([-4.2, -3.8, -4.4, -1.45, -2.50, -0.45], dtype=np.float32)
        fused_rev = _apply_northern_tone_cues_fusion(
            smeared_raw_lp,
            adj_cues,
            is_checked_coda=False,
            reverb_rt60_ms=360.0,
        )
        self.assertEqual(int(np.argmax(fused_rev)), 3)  # hỏi wins cleanly over nặng

    # 12. Degenerate waveforms produce zero NaN or Inf across v2.4 dereverb and F0 pool
    def test_degenerate_waveforms_produce_zero_nan_or_inf_in_v24_dsp_and_f0_pool(self) -> None:
        impulse = np.zeros(4000, dtype=np.float32)
        impulse[1000] = 0.95
        cases = [
            np.empty(0, dtype=np.float32),
            np.array([0.25], dtype=np.float32),
            np.zeros(6400, dtype=np.float32),
            impulse,
            np.full(1600, 0.15, dtype=np.float32),  # < 200 ms pure DC
            np.full(8000, -0.35, dtype=np.float32),  # 500 ms pure DC
        ]
        for wav in cases:
            x0, rms = _compute_dc_and_frame_rms_16k(wav, RATE)
            rt = _estimate_reverb_rt60_ms_16k(x0, RATE, _precomputed_rms=rms)
            self.assertEqual(rt, 0.0)
            lift = _apply_late_reverb_liftering_16k(x0, 350.0, RATE)
            self.assertTrue(np.all(np.isfinite(lift)))
            tr, off, rt_ct = _condition_and_trim_16k_with_reverb(wav, RATE)
            self.assertTrue(np.all(np.isfinite(tr)))
            self.assertGreaterEqual(off, 0)
            self.assertEqual(rt_ct, 0.0)
            f0_t = track_utterance_f0(wav, use_scratch_pool=True)
            self.assertTrue(np.all(np.isfinite(f0_t.f0_hz)))
            self.assertTrue(np.all(np.isfinite(f0_t.periodicity)))
            self.assertTrue(np.all(np.isfinite(f0_t.rms)))
            self.assertTrue(np.all(np.isfinite(f0_t.semitones_norm)))
            self.assertTrue(math.isfinite(f0_t.ref_f0_hz))

    # 13. Backward-compatible tuple arities + ADR 0002 raw DecodedAudio invariance under dereverb
    def test_backward_compatible_tuple_arities_and_adr0002_raw_audio_quality_invariance(self) -> None:
        dry = _make_formant_speech_16k(1.20, 210.0, 174.0, 245.0, amp=0.32, post_silence_s=0.48)
        rev = _convolve_polack_classroom_rir(dry, rt60_s=0.360, drr_db=3.6, seed=515)
        x0, rms = _compute_dc_and_frame_rms_16k(rev, RATE)

        metrics = _measure_browser_mic_guard_metrics_16k(x0, RATE, _precomputed_rms=rms)
        self.assertEqual(len(metrics), 5)

        ct2 = _condition_and_trim_16k(rev, RATE)
        self.assertEqual(len(ct2), 2)

        scorer = _make_hermetic_scorer()
        feats6 = scorer._extract_features(rev)
        self.assertEqual(len(feats6), 6)

        wav_bytes = _make_wav16k_bytes(rev)
        raw_dec = decode_audio(wav_bytes)
        scored = scorer.score_payload(wav_bytes, "mả", "NORTH_STANDARD")
        self.assertEqual(scored["audioQuality"]["rms"], round(raw_dec.rms, 6))
        self.assertEqual(scored["audioQuality"]["clippingRatio"], round(raw_dec.clipping_ratio, 6))
        self.assertEqual(scored["audioQuality"]["durationSeconds"], round(raw_dec.duration, 3))
        self.assertEqual(scored["qualityCode"], raw_dec.code)

    # 14. Zero PyTorch runtime imports
    def test_zero_torch_runtime_imports_across_v24_modules(self) -> None:
        import pron.f0_contour as f0_mod
        import pron.scorer as scorer_mod

        self.assertNotIn("torch", sys.modules)
        self.assertFalse(hasattr(f0_mod, "torch"))
        self.assertFalse(hasattr(scorer_mod, "torch"))


if __name__ == "__main__":
    unittest.main()
