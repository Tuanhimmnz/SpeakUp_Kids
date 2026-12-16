"""Unit tests for v3.1 high-pitch F0 tracking (up to 620 Hz) and 2D child formant/VTLN normalization."""

from __future__ import annotations

import unittest
import sys
from pathlib import Path

import numpy as np

SPEECH_DIR = Path(__file__).resolve().parent
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from pron.f0_contour import MAX_F0_HZ, MIN_F0_HZ, extract_syllable_f0_features, track_utterance_f0
from pron.scorer import (
    CHILD_FORMANT_CENTROID_THRESHOLD_HZ,
    _estimate_vocal_tract_f_scale,
    _measure_voiced_upper_formant_metrics_16k,
    normalize_child_acoustic_2d_16k,
    normalize_child_vtln_16k,
    warp_cepstral_formant_envelope_16k,
)

RATE = 16000


def _synth_formant_voiced_clip(
    duration_s: float,
    f0_start_hz: float,
    f0_end_hz: float,
    formants_hz: tuple[float, ...],
    bandwidth_hz: float = 120.0,
    amp: float = 0.26,
) -> np.ndarray:
    """Synthesize a deterministic multi-harmonic voiced syllable shaped by explicit formant resonances."""
    n = int(round(duration_s * RATE))
    t = np.arange(n, dtype=np.float64) / float(RATE)
    f0_curve = np.linspace(f0_start_hz, f0_end_hz, n, dtype=np.float64)
    phase = 2.0 * np.pi * np.cumsum(f0_curve) / float(RATE)
    out = np.zeros(n, dtype=np.float64)
    max_f0 = max(f0_start_hz, f0_end_hz)
    h = 1
    while h * max_f0 < 7600.0:
        fh_mid = h * 0.5 * (f0_start_hz + f0_end_hz)
        env_gain = sum(1.0 / (1.0 + ((fh_mid - fm) / bandwidth_hz) ** 2) for fm in formants_hz)
        tilt = 1.0 / (1.0 + 0.00025 * fh_mid)
        out += (env_gain * tilt) * np.sin(float(h) * phase + 0.13 * h)
        h += 1
    win_env = np.hanning(n) ** 0.25
    out *= win_env
    peak = float(np.max(np.abs(out))) + 1e-12
    return (amp * out / peak).astype(np.float32)


class ChildRobustnessV31Tests(unittest.TestCase):
    def test_f0_ceiling_tracks_high_child_rising_contour_above_540hz(self) -> None:
        self.assertEqual(MIN_F0_HZ, 85.0)
        self.assertGreaterEqual(MAX_F0_HZ, 620.0)

        # Simulate a young child rising tone (sắc): 370 Hz -> 585 Hz (> old 540 Hz cap)
        sig = _synth_formant_voiced_clip(
            duration_s=0.68,
            f0_start_hz=370.0,
            f0_end_hz=585.0,
            formants_hz=(550.0, 1850.0, 3200.0),
        )
        track = track_utterance_f0(sig)
        voiced_f0 = track.f0_hz[track.voiced]
        self.assertGreaterEqual(voiced_f0.size, 18)
        self.assertGreater(float(np.max(voiced_f0)), 555.0)
        self.assertLessEqual(float(np.max(voiced_f0)), MAX_F0_HZ)

        feats = extract_syllable_f0_features(track, 2, int(track.f0_hz.size) - 2)
        self.assertEqual(feats.shape, (5,))
        self.assertTrue(np.all(np.isfinite(feats)))
        self.assertGreater(float(feats[1]), 0.15)  # positive rising slope preserved past 540 Hz

    def test_cepstral_formant_warp_shifts_spectral_envelope_while_preserving_f0_and_length(self) -> None:
        adult = _synth_formant_voiced_clip(
            duration_s=0.72,
            f0_start_hz=205.0,
            f0_end_hz=215.0,
            formants_hz=(520.0, 1650.0, 2750.0, 3750.0),
        )
        f0_adult = track_utterance_f0(adult)
        cent_adult, _, _ = _measure_voiced_upper_formant_metrics_16k(adult, f0_adult)

        up_120 = warp_cepstral_formant_envelope_16k(adult, 1.20)
        self.assertEqual(up_120.size, adult.size)
        self.assertEqual(up_120.dtype, np.float32)

        f0_up = track_utterance_f0(up_120)
        cent_up, _, _ = _measure_voiced_upper_formant_metrics_16k(up_120, f0_up)
        # F0 remains invariant (~210 Hz) while voiced formant spectral centroid shifts substantially upward
        self.assertAlmostEqual(f0_up.ref_f0_hz, f0_adult.ref_f0_hz, delta=4.0)
        self.assertGreater(cent_up, cent_adult + 180.0)

        # Near-unity factor (< 1.5% delta) returns exact input array without unnecessary STFT pass
        untouched = warp_cepstral_formant_envelope_16k(adult, 1.005)
        self.assertTrue(np.array_equal(untouched, adult))

    def test_2d_child_normalization_leaves_adult_speech_bit_exact(self) -> None:
        adult = _synth_formant_voiced_clip(
            duration_s=0.72,
            f0_start_hz=190.0,
            f0_end_hz=220.0,
            formants_hz=(500.0, 1550.0, 2600.0),
        )
        f0_track = track_utterance_f0(adult)
        cent_hz, hr_val, _ = _measure_voiced_upper_formant_metrics_16k(adult, f0_track)
        self.assertLess(f0_track.ref_f0_hz, 255.0)
        self.assertLess(cent_hz, CHILD_FORMANT_CENTROID_THRESHOLD_HZ)
        self.assertLess(hr_val, 0.40)

        out_wav, t_scale = normalize_child_acoustic_2d_16k(adult, f0_track)
        self.assertEqual(t_scale, 1.0)
        self.assertTrue(np.array_equal(out_wav, adult))

    def test_2d_child_normalization_handles_high_formant_low_tone_and_f_scale(self) -> None:
        # Simulate child low/falling tone (F0 = 200..185 Hz < 255 Hz) with short vocal-tract high formants
        high_fmt_low_f0 = _synth_formant_voiced_clip(
            duration_s=0.74,
            f0_start_hz=204.0,
            f0_end_hz=186.0,
            formants_hz=(680.0, 2350.0, 3650.0, 4650.0),
            bandwidth_hz=160.0,
        )
        f0_track = track_utterance_f0(high_fmt_low_f0)
        self.assertLess(f0_track.ref_f0_hz, 255.0)
        cent_before, hr_before, _ = _measure_voiced_upper_formant_metrics_16k(high_fmt_low_f0, f0_track)
        self.assertTrue(cent_before >= CHILD_FORMANT_CENTROID_THRESHOLD_HZ or hr_before >= 0.40)

        # Legacy 1D VTLN does not trigger because ref_f0_hz < 255 Hz
        legacy_wav, legacy_ts = normalize_child_vtln_16k(high_fmt_low_f0, f0_track.ref_f0_hz)
        self.assertEqual(legacy_ts, 1.0)
        self.assertTrue(np.array_equal(legacy_wav, high_fmt_low_f0))

        # 2D normalizer lowers elevated formants while keeping exact duration & F0
        norm_wav, norm_ts = normalize_child_acoustic_2d_16k(high_fmt_low_f0, f0_track)
        self.assertEqual(norm_ts, 1.0)
        self.assertEqual(norm_wav.size, high_fmt_low_f0.size)
        f0_after = track_utterance_f0(norm_wav)
        cent_after, _, _ = _measure_voiced_upper_formant_metrics_16k(norm_wav, f0_after)
        self.assertLess(cent_after, cent_before - 90.0)
        self.assertAlmostEqual(f0_after.ref_f0_hz, f0_track.ref_f0_hz, delta=4.0)

        # DSP band scale tracks elevated formants (> 1.08) despite low F0 (< 205 Hz)
        f_scale = _estimate_vocal_tract_f_scale(f0_track, high_fmt_low_f0)
        self.assertGreater(f_scale, 1.08)
        self.assertLessEqual(f_scale, 1.22)

    def test_2d_child_normalization_delegates_high_pitch_above_255hz_to_phase_coherent_vtln(self) -> None:
        high_pitch = _synth_formant_voiced_clip(
            duration_s=0.76,
            f0_start_hz=285.0,
            f0_end_hz=315.0,
            formants_hz=(620.0, 1950.0, 3200.0),
        )
        f0_in = track_utterance_f0(high_pitch)
        self.assertGreaterEqual(f0_in.ref_f0_hz, 280.0)

        norm_wav, t_scale = normalize_child_acoustic_2d_16k(high_pitch, f0_in)
        ref_wav, ref_ts = normalize_child_vtln_16k(high_pitch, f0_in.ref_f0_hz)
        self.assertEqual(t_scale, ref_ts)
        self.assertLess(t_scale, 0.90)
        self.assertTrue(np.array_equal(norm_wav, ref_wav))
        f0_out = track_utterance_f0(norm_wav)
        self.assertLess(f0_out.ref_f0_hz, 250.0)


if __name__ == "__main__":
    unittest.main()
