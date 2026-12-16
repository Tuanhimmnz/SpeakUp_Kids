"""Fast pure-NumPy 20ms frame-aligned 1D-Viterbi F0 tracker & Northern Vietnamese syllable contour extractor.

Shared identically between PyTorch GPU training (``services/speech/train/tone_head.py``) and
lightweight ``.venv`` ONNX Runtime inference (``services/speech/pron/scorer.py``) with zero
PyTorch dependency and < 0.6 ms CPU execution time per short utterance.

Extracts:
  1. The 5 canonical speaker-normalized syllable F0 features for ``tone_classifier.onnx``:
     ``[mean, slope, curvature, min_pos, glottal_drop]``
  2. Deterministic Northern acoustic tone cues ``SyllableToneCues``:
     ``(late_rise_st, mid_creak_jitter, final_glottal_cutoff, end_minus_start_st, voiced_frames, first_half_slope_st, second_half_rise_st)``
"""

from __future__ import annotations

from dataclasses import dataclass
import math
import os
import threading
from typing import Literal

import numpy as np

SAMPLE_RATE = 16000
WAV2VEC2_HOP_SAMPLES = 320   # 20.0 ms exact Wav2Vec2 frame stride at 16 kHz
F0_WINDOW_SAMPLES = 512      # 32.0 ms autocorrelation analysis window
F0_NFFT = 1024               # 2^10 fast radix-2 FFT
MIN_F0_HZ = 85.0
MAX_F0_HZ = 620.0
TOP_K_PITCH_CANDS = 5
VITERBI_OCTAVE_COST = 1.8

# DSP v2.2 feature flag (default OFF in production after blind test_eval ship-gate rollback to v2.0.0;
# opt-in via SPEAKUP_DSP_V22_ENABLE=all or f0_hann_anchor, or set_dsp_v22_flags(enable_all=True)).
F0_V22_DEFAULTS: dict[str, bool] = {"f0_hann_anchor": False}
F0_V22_FLAGS: dict[str, bool] = dict(F0_V22_DEFAULTS)
for _nm in (os.environ.get("SPEAKUP_DSP_V22_ENABLE") or "").split(","):
    _k = _nm.strip()
    if _k == "all":
        for _fk in F0_V22_FLAGS:
            F0_V22_FLAGS[_fk] = True
    elif _k in F0_V22_FLAGS:
        F0_V22_FLAGS[_k] = True
for _nm in (os.environ.get("SPEAKUP_DSP_V22_DISABLE") or "").split(","):
    if _nm.strip() in F0_V22_FLAGS:
        F0_V22_FLAGS[_nm.strip()] = False

F0_FEATURE_NAMES: tuple[str, ...] = (
    "mean",
    "slope",
    "curvature",
    "min_pos",
    "glottal_drop",
)
F0_FEATURE_DIM = 5

ToneContourShape = Literal[
    "LEVEL",
    "FALLING",
    "RISING",
    "DIPPING_HOI",
    "BROKEN_NGA",
    "LOW_GLOTTAL_NANG",
    "UNVOICED_SHORT",
]
TONE_CONTOUR_SHAPES: tuple[ToneContourShape, ...] = (
    "LEVEL",
    "FALLING",
    "RISING",
    "DIPPING_HOI",
    "BROKEN_NGA",
    "LOW_GLOTTAL_NANG",
    "UNVOICED_SHORT",
)


def wav2vec2_num_frames(num_samples: int) -> int:
    """Exact output frame count of Wav2Vec2 7-layer CNN feature extractor."""
    length = int(num_samples)
    if length < 400:
        return 0
    for kernel, stride in ((10, 5), (3, 2), (3, 2), (3, 2), (3, 2), (2, 2), (2, 2)):
        length = (length - kernel) // stride + 1
    return max(0, length)


@dataclass(frozen=True)
class UtteranceF0Track:
    """Frame-aligned (20 ms stride) F0, periodicity, RMS, and speaker-normalized semitones."""

    f0_hz: np.ndarray          # float32 [T]
    voiced: np.ndarray         # bool [T]
    periodicity: np.ndarray    # float32 [T] in [0, 1]
    rms: np.ndarray            # float32 [T]
    semitones_norm: np.ndarray # float32 [T], speaker-normalized semitones / 6.0
    ref_f0_hz: float


@dataclass(frozen=True)
class SyllableToneCues:
    """Deterministic Northern glottalization, late-rise, half-slope, and final-cutoff cues."""

    late_rise_st: float          # Pitch rise (semitones) from mid-rime trough to final 30%
    mid_creak_jitter: float      # Mid-syllable periodicity+energy dip + local F0 jitter (ngã creak)
    final_glottal_cutoff: float  # Steep post-peak decay + monotonic low-falling tail cutoff (nặng [21ʔ])
    end_minus_start_st: float    # Semitone delta between final third and initial third
    voiced_frames: int
    first_half_slope_st: float = 0.0   # Semitone delta from initial quarter to mid-rime [40%..68%]
    second_half_rise_st: float = 0.0   # Median final-quarter semitone rise above mid-rime [25%..72%] trough


_HANN_512 = np.hanning(F0_WINDOW_SAMPLES).astype(np.float32)
_HANN_SPEC = np.fft.rfft(_HANN_512.astype(np.float64), n=F0_NFFT)
_HANN_ACF_RAW = np.fft.irfft(_HANN_SPEC * np.conj(_HANN_SPEC), n=F0_NFFT)[:F0_WINDOW_SAMPLES]
_HANN_ACF_NORM = np.maximum(_HANN_ACF_RAW / max(float(_HANN_ACF_RAW[0]), 1e-12), 0.15).astype(np.float32)

_DEFAULT_MIN_LAG = max(2, int(SAMPLE_RATE / MAX_F0_HZ))
_DEFAULT_MAX_LAG = min(F0_WINDOW_SAMPLES - 3, int(SAMPLE_RATE / MIN_F0_HZ))
_DEFAULT_ACF_COLS = _DEFAULT_MAX_LAG + 3
_DEFAULT_LAGS_1D = np.arange(_DEFAULT_ACF_COLS, dtype=np.float64)
_DEFAULT_WIN_COMP_2D = (0.42 + 0.58 * _HANN_ACF_NORM[:_DEFAULT_ACF_COLS].astype(np.float64))[None, :]
_DEFAULT_LAG_DECAY_2D = (1.0 - 0.055 * (_DEFAULT_LAGS_1D / float(max(1, _DEFAULT_MAX_LAG + 1))))[None, :]
_ARANGE_BY_K: dict[int, np.ndarray] = {
    3: np.arange(3, dtype=np.intp),
    TOP_K_PITCH_CANDS: np.arange(TOP_K_PITCH_CANDS, dtype=np.intp),
}


class _F0ScratchBuffers:
    """Per-thread pre-allocated radix-2 FFT, autocorrelation, and 1D-Viterbi scratch pool."""

    __slots__ = (
        "cap_frames",
        "cap_samples",
        "cap_acf_cols",
        "reuses",
        "resizes",
        "pad_buf",
        "sq_buf",
        "wframes_buf",
        "mean_buf",
        "energy_buf",
        "fft_in_buf",
        "spec128_buf",
        "spec_buf",
        "psd_c_buf",
        "acf_full_buf",
        "raw_acf_buf",
        "acf_buf",
        "acf_k_buf",
        "peak_mask_buf",
        "peak_tmp_buf",
        "masked_buf",
        "dp_buf",
        "back_buf",
        "chosen_buf",
        "trans_5",
        "best_j_5",
        "trans_3",
        "best_j_3",
        "med_pad_buf",
    )

    def __init__(self, cap_frames: int = 256, cap_acf_cols: int = 256) -> None:
        self.reuses = 0
        self.resizes = 0
        self.trans_5 = np.empty((TOP_K_PITCH_CANDS, TOP_K_PITCH_CANDS), dtype=np.float64)
        self.best_j_5 = np.empty(TOP_K_PITCH_CANDS, dtype=np.intp)
        self.trans_3 = np.empty((3, 3), dtype=np.float64)
        self.best_j_3 = np.empty(3, dtype=np.intp)
        self._allocate(cap_frames, cap_acf_cols)

    def _allocate(self, cap_frames: int, cap_acf_cols: int) -> None:
        cf = 1 << max(6, int(cap_frames - 1).bit_length())
        cc = 1 << max(8, int(cap_acf_cols - 1).bit_length())
        cs = 1 << max(14, int(cf * WAV2VEC2_HOP_SAMPLES + F0_NFFT).bit_length())
        self.cap_frames = cf
        self.cap_acf_cols = cc
        self.cap_samples = cs
        self.pad_buf = np.zeros(cs, dtype=np.float32)
        self.sq_buf = np.empty((cf, F0_WINDOW_SAMPLES), dtype=np.float32)
        self.wframes_buf = np.empty((cf, F0_WINDOW_SAMPLES), dtype=np.float32)
        self.mean_buf = np.empty((cf, 1), dtype=np.float32)
        self.energy_buf = np.empty(cf, dtype=np.float32)
        self.fft_in_buf = np.zeros((cf, F0_NFFT), dtype=np.float64)
        self.spec128_buf = np.empty((cf, F0_NFFT // 2 + 1), dtype=np.complex128)
        self.spec_buf = np.empty((cf, F0_NFFT // 2 + 1), dtype=np.complex64)
        self.psd_c_buf = np.empty((cf, F0_NFFT // 2 + 1), dtype=np.complex64)
        self.acf_full_buf = np.empty((cf, F0_NFFT), dtype=np.float32)
        self.raw_acf_buf = np.empty((cf, cc), dtype=np.float64)
        self.acf_buf = np.empty((cf, cc), dtype=np.float64)
        self.acf_k_buf = np.empty((cf, cc), dtype=np.float64)
        self.peak_mask_buf = np.empty((cf, cc), dtype=bool)
        self.peak_tmp_buf = np.empty((cf, cc), dtype=bool)
        self.masked_buf = np.empty((cf, cc), dtype=np.float64)
        self.dp_buf = np.empty((cf, TOP_K_PITCH_CANDS), dtype=np.float64)
        self.back_buf = np.empty((cf, TOP_K_PITCH_CANDS), dtype=np.int32)
        self.chosen_buf = np.empty(cf, dtype=np.int32)
        self.med_pad_buf = np.empty(cf + 2, dtype=np.int8)

    def ensure_capacity(self, frames_needed: int, samples_needed: int, acf_cols_needed: int) -> None:
        if (
            frames_needed > self.cap_frames
            or samples_needed > self.cap_samples
            or acf_cols_needed > self.cap_acf_cols
        ):
            req_f = max(self.cap_frames, frames_needed, (samples_needed // WAV2VEC2_HOP_SAMPLES) + 4)
            req_c = max(self.cap_acf_cols, acf_cols_needed)
            self._allocate(req_f, req_c)
            self.resizes += 1
        else:
            self.reuses += 1


_F0_SCRATCH_TLS = threading.local()


def _get_f0_scratch(frames_needed: int, samples_needed: int, acf_cols_needed: int) -> _F0ScratchBuffers:
    pool: _F0ScratchBuffers | None = getattr(_F0_SCRATCH_TLS, "pool", None)
    if pool is None:
        pool = _F0ScratchBuffers(
            cap_frames=max(256, frames_needed),
            cap_acf_cols=max(256, acf_cols_needed),
        )
        if samples_needed > pool.cap_samples:
            pool.ensure_capacity(frames_needed, samples_needed, acf_cols_needed)
        _F0_SCRATCH_TLS.pool = pool
        return pool
    pool.ensure_capacity(frames_needed, samples_needed, acf_cols_needed)
    return pool


def reset_f0_scratch_pool() -> None:
    """Clear the calling thread's F0 scratch pool (used by memory/allocation unit tests)."""
    if hasattr(_F0_SCRATCH_TLS, "pool"):
        delattr(_F0_SCRATCH_TLS, "pool")


def get_f0_scratch_stats() -> dict[str, int]:
    """Return thread-local F0 scratch buffer capacity and reuse counters."""
    pool: _F0ScratchBuffers | None = getattr(_F0_SCRATCH_TLS, "pool", None)
    if pool is None:
        return {"initialized": 0, "capFrames": 0, "capSamples": 0, "reuses": 0, "resizes": 0}
    return {
        "initialized": 1,
        "capFrames": int(pool.cap_frames),
        "capSamples": int(pool.cap_samples),
        "reuses": int(pool.reuses),
        "resizes": int(pool.resizes),
    }


def _median_smooth_voiced_runs(
    f0_hz: np.ndarray,
    voiced: np.ndarray,
    periodicity: np.ndarray,
    *,
    _padded_buf: np.ndarray | None = None,
) -> np.ndarray:
    """Apply 3-tap median smoothing on contiguous voiced runs + endpoint octave-glitch clamping."""
    out = f0_hz.copy()
    T = int(out.size)
    if T < 2 or not np.any(voiced):
        return out

    padded = _padded_buf[: T + 2] if (_padded_buf is not None and _padded_buf.size >= T + 2) else np.empty(T + 2, dtype=np.int8)
    padded[0] = 0
    padded[1:-1] = voiced
    padded[-1] = 0
    diffs = np.diff(padded)
    starts = np.flatnonzero(diffs == 1)
    ends = np.flatnonzero(diffs == -1)

    for s, e in zip(starts.tolist(), ends.tolist()):
        L = e - s
        if L >= 3:
            seg = out[s:e]
            # Vectorized 3-tap median on interior frames [s+1 .. e-2] using median-of-3 min/max identities (zero sort/stack alloc)
            a = seg[:-2]
            b = seg[1:-1]
            c = seg[2:]
            lo_ab = np.minimum(a, b)
            hi_ab = np.maximum(a, b)
            out[s + 1 : e - 1] = np.maximum(lo_ab, np.minimum(hi_ab, c))
            # Guard 1-frame endpoint spikes (> ~4.2 semitones in 20 ms)
            if out[s + 1] > 0 and abs(float(np.log2(max(out[s], 1.0) / out[s + 1]))) > 0.35:
                out[s] = out[s + 1]
            if out[e - 2] > 0 and abs(float(np.log2(max(out[e - 1], 1.0) / out[e - 2]))) > 0.35:
                out[e - 1] = out[e - 2]
        elif L == 2:
            if out[s] > 0 and out[s + 1] > 0 and abs(float(np.log2(out[s] / out[s + 1]))) > 0.50:
                if periodicity[s] >= periodicity[s + 1]:
                    out[s + 1] = out[s]
                else:
                    out[s] = out[s + 1]
    return out


def track_utterance_f0(
    samples: np.ndarray,
    num_frames: int | None = None,
    sr: int = SAMPLE_RATE,
    *,
    use_scratch_pool: bool = True,
) -> UtteranceF0Track:
    """Compute vectorized 20ms-hop 1D-Viterbi F0 contour aligned 1-to-1 with Wav2Vec2 frames."""
    x = np.asarray(samples, dtype=np.float32).reshape(-1)
    target_T = wav2vec2_num_frames(x.size) if num_frames is None else int(num_frames)
    if target_T <= 0 or x.size < 400:
        empty_f = np.zeros(max(1, target_T), dtype=np.float32)
        empty_b = np.zeros(max(1, target_T), dtype=bool)
        return UtteranceF0Track(empty_f, empty_b, empty_f.copy(), empty_f.copy(), empty_f.copy(), 210.0)

    min_lag = _DEFAULT_MIN_LAG if sr == SAMPLE_RATE else max(2, int(sr / MAX_F0_HZ))
    max_lag = _DEFAULT_MAX_LAG if sr == SAMPLE_RATE else min(F0_WINDOW_SAMPLES - 3, int(sr / MIN_F0_HZ))
    acf_cols = max_lag + 3

    # Pad waveform symmetrically around 200-sample Wav2Vec2 receptive-field centers so frame t
    # aligns with sample center (200 + t * 320).
    needed_len = 200 + (target_T - 1) * WAV2VEC2_HOP_SAMPLES + (F0_WINDOW_SAMPLES - 200)
    right_pad = max(0, needed_len - x.size) if x.size < needed_len else 56
    base_pad_len = 56 + x.size + right_pad
    max_avail = (base_pad_len - F0_WINDOW_SAMPLES) // WAV2VEC2_HOP_SAMPLES + 1
    extra_pad = (target_T - max_avail + 1) * WAV2VEC2_HOP_SAMPLES if max_avail < target_T else 0
    total_pad_len = base_pad_len + extra_pad

    scratch = _get_f0_scratch(target_T, total_pad_len, acf_cols) if use_scratch_pool else None

    if scratch is not None:
        x_pad = scratch.pad_buf[:total_pad_len]
        x_pad[:56] = 0.0
        x_pad[56 : 56 + x.size] = x
        x_pad[56 + x.size :] = 0.0
        frames = np.lib.stride_tricks.sliding_window_view(x_pad, F0_WINDOW_SAMPLES)[::WAV2VEC2_HOP_SAMPLES][:target_T]
        sq_view = scratch.sq_buf[:target_T]
        np.multiply(frames, frames, out=sq_view)
        rms = np.empty(target_T, dtype=np.float32)
        np.mean(sq_view, axis=1, dtype=np.float32, out=rms)
        np.sqrt(rms, out=rms)
    else:
        if x.size < needed_len:
            x_pad = np.pad(x, (56, max(0, needed_len - x.size)))
        else:
            x_pad = np.pad(x, (56, 56))
        if max_avail < target_T:
            x_pad = np.pad(x_pad, (0, extra_pad))
        frames = np.lib.stride_tricks.sliding_window_view(x_pad, F0_WINDOW_SAMPLES)[::WAV2VEC2_HOP_SAMPLES][:target_T]
        rms = np.sqrt(np.mean(frames * frames, axis=1)).astype(np.float32)

    p90_rms = float(np.percentile(rms, 90)) if rms.size > 0 else 0.0
    rms_gate = max(0.010, 0.10 * p90_rms)

    f0_hz = np.zeros(target_T, dtype=np.float32)
    periodicity = np.zeros(target_T, dtype=np.float32)

    cand_mask = rms >= rms_gate
    if np.any(cand_mask):
        cand_idx = np.flatnonzero(cand_mask)
        n_cand = int(cand_idx.size)
        if scratch is not None:
            wframes = scratch.wframes_buf[:n_cand]
            sub = frames[cand_idx]
            mb = scratch.mean_buf[:n_cand]
            np.mean(sub, axis=1, keepdims=True, out=mb)
            np.subtract(sub, mb, out=wframes)
            np.multiply(wframes, _HANN_512, out=wframes)
            sq_c = scratch.sq_buf[:n_cand]
            np.multiply(wframes, wframes, out=sq_c)
            energy = scratch.energy_buf[:n_cand]
            np.sum(sq_c, axis=1, out=energy)
        else:
            sub = frames[cand_idx]
            centered = sub - np.mean(sub, axis=1, keepdims=True)
            wframes = centered * _HANN_512
            energy = np.sum(wframes * wframes, axis=1)

        valid_e = energy > 1e-8
        if np.any(valid_e):
            v_idx = cand_idx[valid_e]
            n_val = int(v_idx.size)
            ve = energy[valid_e]

            if scratch is not None:
                fft_in = scratch.fft_in_buf[:n_val]
                if n_val == n_cand:
                    fft_in[:, :F0_WINDOW_SAMPLES] = wframes
                else:
                    val_rel = np.flatnonzero(valid_e)
                    vw_tmp = scratch.sq_buf[:n_val]
                    np.take(wframes, val_rel, axis=0, out=vw_tmp)
                    fft_in[:, :F0_WINDOW_SAMPLES] = vw_tmp
                fft_in[:, F0_WINDOW_SAMPLES:] = 0.0
                spec128 = scratch.spec128_buf[:n_val]
                np.fft.rfft(fft_in, n=F0_NFFT, axis=1, out=spec128)
                spec = scratch.spec_buf[:n_val]
                np.copyto(spec, spec128)
                psd_c = scratch.psd_c_buf[:n_val]
                np.conjugate(spec, out=psd_c)
                np.multiply(spec, psd_c, out=psd_c)
                acf_full = scratch.acf_full_buf[:n_val]
                np.fft.irfft(psd_c, n=F0_NFFT, axis=1, out=acf_full)
                raw_acf = scratch.raw_acf_buf[:n_val, :acf_cols]
                np.divide(acf_full[:, :acf_cols], ve[:, None], out=raw_acf)
            else:
                vw = wframes[valid_e]
                spec = np.fft.rfft(vw, n=F0_NFFT, axis=1)
                raw_acf = np.fft.irfft(spec * np.conj(spec), n=F0_NFFT, axis=1)[:, :acf_cols]
                raw_acf = raw_acf / ve[:, None]

            # Hann-window overlap compensation (damped Boersma norm + gentle lag_decay against subharmonics)
            # while retaining uncompensated raw_acf for periodicity creak gating.
            use_v22 = bool(F0_V22_FLAGS.get("f0_hann_anchor", True))
            raw_gate = 0.24 if use_v22 else 0.0
            if sr == SAMPLE_RATE:
                win_comp_2d = _DEFAULT_WIN_COMP_2D
                lag_decay_2d = _DEFAULT_LAG_DECAY_2D
            else:
                lags_1d = np.arange(acf_cols, dtype=np.float64)
                win_comp_2d = (0.42 + 0.58 * _HANN_ACF_NORM[:acf_cols].astype(np.float64))[None, :]
                lag_decay_2d = (1.0 - 0.055 * (lags_1d / float(max(1, max_lag + 1))))[None, :]

            if use_v22:
                if scratch is not None:
                    acf = scratch.acf_buf[:n_val, :acf_cols]
                    np.divide(raw_acf, win_comp_2d, out=acf)
                    np.multiply(acf, lag_decay_2d, out=acf)
                else:
                    acf = (raw_acf / win_comp_2d) * lag_decay_2d
            else:
                acf = raw_acf

            raw_search = raw_acf[:, min_lag : max_lag + 1]
            search = acf[:, min_lag : max_lag + 1]
            best_rel_all = np.argmax(search, axis=1)
            rows_all = np.arange(n_val)
            max_comp_corr = np.clip(search[rows_all, best_rel_all], 0.0, 1.25 if use_v22 else 1.0).astype(np.float32)
            max_raw_corr = np.clip(np.max(raw_search, axis=1), 0.0, 1.0).astype(np.float32)
            periodicity[v_idx] = max_raw_corr

            keep = (max_comp_corr >= 0.36) & (max_raw_corr >= raw_gate)
            if np.any(keep):
                k_rows = rows_all[keep]
                k_out_idx = v_idx[keep]
                n_voiced = int(k_rows.size)

                # Extract top-5 distinct local autocorrelation peak lags per frame (±2 sample neighborhood)
                n_lags = max_lag - min_lag + 1
                if scratch is not None and min_lag >= 3:
                    acf_k = scratch.acf_k_buf[:n_voiced, :acf_cols]
                    np.take(acf, k_rows, axis=0, out=acf_k)
                    c0 = acf_k[:, min_lag : max_lag + 1]
                    cm1 = acf_k[:, min_lag - 1 : max_lag]
                    cp1 = acf_k[:, min_lag + 1 : max_lag + 2]
                    cm2 = acf_k[:, min_lag - 2 : max_lag - 1]
                    cp2 = acf_k[:, min_lag + 2 : max_lag + 3]
                    pm = scratch.peak_mask_buf[:n_voiced, :n_lags]
                    pt = scratch.peak_tmp_buf[:n_voiced, :n_lags]
                    np.greater_equal(c0, cm1, out=pm)
                    np.greater(c0, cp1, out=pt)
                    np.logical_and(pm, pt, out=pm)
                    np.greater_equal(c0, cm2, out=pt)
                    np.logical_and(pm, pt, out=pm)
                    np.greater_equal(c0, cp2, out=pt)
                    np.logical_and(pm, pt, out=pm)
                    np.greater(c0, 0.20, out=pt)
                    np.logical_and(pm, pt, out=pm)
                    masked_scores = scratch.masked_buf[:n_voiced, :n_lags]
                    masked_scores.fill(-1.0)
                    np.copyto(masked_scores, c0, where=pm)
                else:
                    lag_grid = np.arange(min_lag, max_lag + 1, dtype=np.int32)
                    acf_k = acf[k_rows]
                    c0 = acf_k[:, lag_grid]
                    cm1 = acf_k[:, lag_grid - 1]
                    cp1 = acf_k[:, lag_grid + 1]
                    cm2 = acf_k[:, np.maximum(1, lag_grid - 2)]
                    cp2 = acf_k[:, np.minimum(acf.shape[1] - 1, lag_grid + 2)]
                    is_local_peak = (c0 >= cm1) & (c0 > cp1) & (c0 >= cm2) & (c0 >= cp2) & (c0 > 0.20)
                    masked_scores = np.where(is_local_peak, c0, -1.0)

                K = TOP_K_PITCH_CANDS if use_v22 else 3
                if masked_scores.shape[1] >= K:
                    top_rel = np.argpartition(masked_scores, -K, axis=1)[:, -K:]
                else:
                    top_rel = np.repeat(best_rel_all[keep][:, None], K, axis=1)

                r_arange = np.arange(n_voiced)[:, None]
                top_vals = masked_scores[r_arange, top_rel]
                # Order descending by correlation so slot 0 is strongest local peak
                ord_k = np.argsort(-top_vals, axis=1)
                top_rel = top_rel[r_arange, ord_k]
                top_vals = top_vals[r_arange, ord_k]

                fallback_rel = best_rel_all[keep][:, None]
                fallback_val = max_comp_corr[keep][:, None]
                invalid_slot = top_vals <= 0.20
                top_rel = np.where(invalid_slot, fallback_rel, top_rel)
                top_vals = np.clip(np.where(invalid_slot, fallback_val, top_vals), 0.0, 1.15 if use_v22 else 1.0).astype(np.float64)
                top_lags = (min_lag + top_rel).astype(np.int32)
                log2_lags = np.log2(top_lags.astype(np.float64))

                # Utterance fundamental register anchor (±0.52 octave dead-zone) prevents adult-male
                # 2x/3x/4x harmonic jumps across unvoiced consonant gaps without distorting tone contours.
                conf_mask = top_vals[:, 0] >= 0.44
                anchor_pool = log2_lags[conf_mask, 0] if int(np.count_nonzero(conf_mask)) >= 3 else log2_lags[:, 0]
                anchor_log2 = float(np.percentile(anchor_pool, 62))
                unary_anchor = (
                    0.68 * np.maximum(0.0, np.abs(log2_lags - anchor_log2) - 0.52)
                    if use_v22
                    else None
                )

                # 1D Viterbi Pitch-Continuity DP minimizing:
                #   sum_t [ -peak_corr[t, k] + unary_anchor[t, k] + w_oct * |log2(lag[t, k] / lag[t-1, j])| ]
                if scratch is not None:
                    dp = scratch.dp_buf[:n_voiced, :K]
                    back = scratch.back_buf[:n_voiced, :K]
                    back.fill(0)
                    chosen_slot = scratch.chosen_buf[:n_voiced]
                    trans_buf = scratch.trans_5 if K == TOP_K_PITCH_CANDS else scratch.trans_3
                    best_j_buf = scratch.best_j_5 if K == TOP_K_PITCH_CANDS else scratch.best_j_3
                else:
                    dp = np.empty((n_voiced, K), dtype=np.float64)
                    back = np.zeros((n_voiced, K), dtype=np.int32)
                    chosen_slot = np.empty(n_voiced, dtype=np.int32)
                    trans_buf = np.empty((K, K), dtype=np.float64)
                    best_j_buf = np.empty(K, dtype=np.intp)

                arange_k = _ARANGE_BY_K[K]
                if unary_anchor is not None:
                    np.subtract(unary_anchor[0], top_vals[0], out=dp[0])
                else:
                    np.negative(top_vals[0], out=dp[0])

                for t in range(1, n_voiced):
                    frame_gap = int(k_out_idx[t] - k_out_idx[t - 1])
                    if frame_gap <= 1:
                        w_oct = VITERBI_OCTAVE_COST
                    elif frame_gap == 2:
                        w_oct = 1.35
                    else:
                        w_oct = 0.85
                    np.subtract(log2_lags[t, None, :], log2_lags[t - 1, :, None], out=trans_buf)
                    np.abs(trans_buf, out=trans_buf)
                    trans_buf *= w_oct
                    trans_buf += dp[t - 1, :, None]
                    np.argmin(trans_buf, axis=0, out=best_j_buf)
                    dp[t] = trans_buf[best_j_buf, arange_k]
                    dp[t] -= top_vals[t]
                    if unary_anchor is not None:
                        dp[t] += unary_anchor[t]
                    back[t] = best_j_buf

                cur_k = int(np.argmin(dp[n_voiced - 1]))
                for t in range(n_voiced - 1, -1, -1):
                    chosen_slot[t] = cur_k
                    cur_k = int(back[t, cur_k])

                v_rows_1d = r_arange[:, 0]
                k_lag = top_lags[v_rows_1d, chosen_slot]
                k_comp_corr = top_vals[v_rows_1d, chosen_slot].astype(np.float32)
                k_raw_corr = np.clip(raw_acf[k_rows, k_lag], 0.0, 1.0).astype(np.float32)
                periodicity[k_out_idx] = k_raw_corr

                # Parabolic sub-sample lag refinement around Viterbi-selected fundamental lag
                ym = acf_k[v_rows_1d, k_lag - 1]
                y0 = acf_k[v_rows_1d, k_lag]
                yp = acf_k[v_rows_1d, k_lag + 1]
                denom = ym - 2.0 * y0 + yp
                valid_d = np.abs(denom) > 1e-9
                safe_denom = np.where(valid_d, denom, 1.0)
                delta = np.where(valid_d, np.clip(0.5 * (ym - yp) / safe_denom, -0.5, 0.5), 0.0)
                refined_f0 = (float(sr) / (k_lag.astype(np.float64) + delta)).astype(np.float32)
                in_band = (refined_f0 >= MIN_F0_HZ) & (refined_f0 <= MAX_F0_HZ) & (k_comp_corr >= 0.36) & (k_raw_corr >= raw_gate)
                f0_hz[k_out_idx[in_band]] = refined_f0[in_band]

    voiced_gate = 0.24 if bool(F0_V22_FLAGS.get("f0_hann_anchor", True)) else 0.36
    voiced = (f0_hz >= MIN_F0_HZ) & (periodicity >= voiced_gate)
    if np.any(voiced):
        f0_hz = _median_smooth_voiced_runs(
            f0_hz,
            voiced,
            periodicity,
            _padded_buf=scratch.med_pad_buf if scratch is not None else None,
        )
        voiced = (f0_hz >= MIN_F0_HZ) & (periodicity >= voiced_gate)

    if np.any(voiced):
        ref_f0 = float(np.median(f0_hz[voiced]))
    else:
        ref_f0 = 210.0

    semitones_norm = np.zeros(target_T, dtype=np.float32)
    if np.any(voiced) and ref_f0 > 0:
        st = 12.0 * np.log2(np.maximum(f0_hz[voiced], 1.0) / ref_f0)
        semitones_norm[voiced] = np.clip(st / 6.0, -2.0, 2.0).astype(np.float32)

    return UtteranceF0Track(
        f0_hz=f0_hz,
        voiced=voiced,
        periodicity=periodicity,
        rms=rms,
        semitones_norm=semitones_norm,
        ref_f0_hz=ref_f0,
    )


def resample_f0_track(track: UtteranceF0Track, target_T: int) -> UtteranceF0Track:
    """Align an unwarped ``UtteranceF0Track`` cleanly to ``target_T`` Wav2Vec2 frames without 0-Hz edge bleeding."""
    src_T = int(track.f0_hz.size)
    if target_T <= 0:
        target_T = 1
    if src_T == target_T:
        return track
    if src_T <= 1:
        f0 = np.full(target_T, float(track.f0_hz[0]) if src_T == 1 else 0.0, dtype=np.float32)
        v = np.full(target_T, bool(track.voiced[0]) if src_T == 1 else False, dtype=bool)
        per = np.full(target_T, float(track.periodicity[0]) if src_T == 1 else 0.0, dtype=np.float32)
        rms = np.full(target_T, float(track.rms[0]) if src_T == 1 else 0.0, dtype=np.float32)
        st = np.full(target_T, float(track.semitones_norm[0]) if src_T == 1 else 0.0, dtype=np.float32)
        return UtteranceF0Track(f0, v, per, rms, st, track.ref_f0_hz)

    grid = np.linspace(0.0, float(src_T - 1), target_T, dtype=np.float64)
    src_idx = np.arange(src_T, dtype=np.float64)
    rms_out = np.interp(grid, src_idx, track.rms.astype(np.float64)).astype(np.float32)
    per_out = np.interp(grid, src_idx, track.periodicity.astype(np.float64)).astype(np.float32)

    i0 = np.floor(grid).astype(np.int32)
    i1 = np.minimum(src_T - 1, i0 + 1)
    w = (grid - i0).astype(np.float32)

    v0 = track.voiced[i0]
    v1 = track.voiced[i1]
    both_v = v0 & v1
    only_v0 = v0 & (~v1) & (w < 0.5)
    only_v1 = (~v0) & v1 & (w >= 0.5)
    voiced_out = both_v | only_v0 | only_v1

    f0_out = np.zeros(target_T, dtype=np.float32)
    if np.any(both_v):
        f0_out[both_v] = (1.0 - w[both_v]) * track.f0_hz[i0[both_v]] + w[both_v] * track.f0_hz[i1[both_v]]
    if np.any(only_v0):
        f0_out[only_v0] = track.f0_hz[i0[only_v0]]
    if np.any(only_v1):
        f0_out[only_v1] = track.f0_hz[i1[only_v1]]

    st_out = np.zeros(target_T, dtype=np.float32)
    if np.any(voiced_out) and track.ref_f0_hz > 0:
        st = 12.0 * np.log2(np.maximum(f0_out[voiced_out], 1.0) / track.ref_f0_hz)
        st_out[voiced_out] = np.clip(st / 6.0, -2.0, 2.0).astype(np.float32)

    return UtteranceF0Track(
        f0_hz=f0_out,
        voiced=voiced_out,
        periodicity=per_out,
        rms=rms_out,
        semitones_norm=st_out,
        ref_f0_hz=track.ref_f0_hz,
    )


def extract_syllable_f0_features(
    track: UtteranceF0Track,
    start_frame: int,
    end_frame: int,
) -> np.ndarray:
    """Compute ``[mean, slope, curvature, min_pos, glottal_drop]`` for frame span ``[start_frame, end_frame)``."""
    T = int(track.f0_hz.size)
    if T <= 0:
        return np.zeros(F0_FEATURE_DIM, dtype=np.float32)

    s = max(0, min(T - 1, int(start_frame)))
    e = max(s + 1, min(T, int(end_frame)))
    span_len = e - s

    st_sub = track.semitones_norm[s:e]
    v_sub = track.voiced[s:e]
    per_sub = track.periodicity[s:e]
    rms_sub = track.rms[s:e]

    # Glottalization / creaky-voice mid-syllable drop (signature of Northern ngã(5) & nặng(6))
    quality_env = per_sub * np.sqrt(np.maximum(rms_sub, 0.0) / (float(np.max(rms_sub)) + 1e-6))
    if span_len >= 4:
        m0 = max(1, int(round(0.20 * span_len)))
        m1 = min(span_len - 1, max(m0 + 1, int(round(0.82 * span_len))))
        edge_peak = max(float(np.max(quality_env[:m0])), float(np.max(quality_env[m1:])))
        mid_dip = float(np.min(quality_env[m0:m1]))
        glottal_drop = float(np.clip(edge_peak - mid_dip, 0.0, 1.5))
    elif span_len >= 2:
        glottal_drop = float(np.clip(float(np.max(quality_env)) - float(np.min(quality_env)), 0.0, 1.5))
    else:
        glottal_drop = 0.0

    v_indices = np.flatnonzero(v_sub)
    if v_indices.size == 0:
        return np.array([0.0, 0.0, 0.0, 0.0, glottal_drop], dtype=np.float32)

    v_vals = st_sub[v_indices].astype(np.float64)
    f_mean = float(np.mean(v_vals))

    # Normalized relative positions in [0, 1] and centered [-1, +1]
    rel_pos = (v_indices.astype(np.float64) + 0.5) / float(span_len)
    tau = 2.0 * rel_pos - 1.0  # in [-1, +1]

    min_rel_idx = int(np.argmin(v_vals))
    min_pos_centered = float(rel_pos[min_rel_idx] - 0.5)  # in [-0.5, +0.5]

    if v_indices.size == 1:
        return np.array([f_mean, 0.0, 0.0, min_pos_centered, glottal_drop], dtype=np.float32)

    # First-order slope via least squares
    tau_c = tau - float(np.mean(tau))
    denom1 = float(np.dot(tau_c, tau_c))
    val_c = v_vals - f_mean
    slope = float(np.dot(tau_c, val_c) / denom1) if denom1 > 1e-6 else 0.0
    slope = float(np.clip(slope, -2.5, 2.5))

    # Second-order quadratic curvature (U-shape dip for hỏi(4) / ngã(5))
    if v_indices.size >= 3 and denom1 > 1e-6:
        residual = val_c - slope * tau_c
        q = tau_c * tau_c
        # Orthogonalize q against [1, tau_c]
        q_orth = q - float(np.mean(q)) - (float(np.dot(q, tau_c)) / denom1) * tau_c
        denom2 = float(np.dot(q_orth, q_orth))
        curvature = float(np.dot(q_orth, residual) / denom2) if denom2 > 1e-6 else 0.0
        curvature = float(np.clip(curvature, -3.0, 3.0))
    else:
        curvature = 0.0

    return np.array([f_mean, slope, curvature, min_pos_centered, glottal_drop], dtype=np.float32)


def extract_syllable_tone_cues(
    track: UtteranceF0Track,
    start_frame: int,
    end_frame: int,
) -> SyllableToneCues:
    """Extract deterministic Northern acoustic cues separating ``hỏi (4)``, ``ngã (5)``, and ``nặng (6)``.

    Cues:
      - ``late_rise_st``: Semitone rise from mid-syllable trough (20%..75%) to final 30% of voiced rime.
        Strongly positive on ``ngã`` [32ʔ4] and inflected ``hỏi`` [313]; <= 0 on ``nặng`` [21ʔ].
      - ``mid_creak_jitter``: Mid-rime voice-quality dip (periodicity * sqrt(norm_rms)) with post-dip
        re-voicing recovery + local F0 step jitter (signature of Northern ``ngã`` laryngealization).
      - ``final_glottal_cutoff``: Steep post-peak energy+periodicity cutoff combined with falling/low
        terminal F0 and absence of late rise (signature of Northern open-rime ``nặng`` [21ʔ]).
    """
    T = int(track.f0_hz.size)
    if T <= 0:
        return SyllableToneCues(0.0, 0.0, 0.0, 0.0, 0)

    s = max(0, min(T - 1, int(start_frame)))
    e = max(s + 1, min(T, int(end_frame)))
    f0_sub = track.f0_hz[s:e]
    v_sub = track.voiced[s:e]
    per_sub = track.periodicity[s:e]
    rms_sub = track.rms[s:e]

    v_idx = np.flatnonzero(v_sub & (f0_sub > 0.0))
    n_v = int(v_idx.size)
    if n_v < 2:
        return SyllableToneCues(0.0, 0.0, 0.0, 0.0, n_v)

    st_vals = 12.0 * np.log2(np.maximum(f0_sub[v_idx].astype(np.float64), 1.0) / max(track.ref_f0_hz, 50.0))

    # 1. Late rise in semitones: final 30% peak/mean vs mid-rime [20%..75%] trough
    trough_start = max(0, int(np.floor(0.18 * n_v)))
    trough_end = max(trough_start + 1, int(np.ceil(0.78 * n_v)))
    trough_st = float(np.min(st_vals[trough_start:trough_end]))

    tail_start = max(0, int(np.floor(0.70 * n_v)))
    tail_slice = st_vals[tail_start:]
    if tail_slice.size >= 2:
        # Mean of top-2 tail frames avoids single-frame release glitch while capturing late rise peak
        tail_sorted = np.sort(tail_slice)
        tail_st = float(0.5 * (tail_sorted[-1] + tail_sorted[-2]))
    else:
        tail_st = float(tail_slice[-1])
    late_rise_st = float(tail_st - trough_st)

    head_end = max(1, int(np.ceil(0.32 * n_v)))
    end_minus_start_st = float(np.mean(st_vals[tail_start:]) - np.mean(st_vals[:head_end]))

    if n_v >= 3:
        h0_end = max(1, int(np.ceil(0.26 * n_v)))
        mid_s = max(1, int(np.floor(0.40 * n_v)))
        mid_e = max(mid_s + 1, min(n_v, int(np.ceil(0.68 * n_v))))
        first_half_slope_st = float(np.mean(st_vals[mid_s:mid_e]) - np.mean(st_vals[:h0_end]))

        mid_tr_s = max(0, int(np.floor(0.25 * n_v)))
        mid_tr_e = max(mid_tr_s + 1, int(np.ceil(0.72 * n_v)))
        tail_q_s = max(mid_tr_s + 1, min(n_v - 1, int(np.floor(0.72 * n_v))))
        second_half_rise_st = float(np.median(st_vals[tail_q_s:]) - float(np.min(st_vals[mid_tr_s:mid_tr_e])))
    else:
        first_half_slope_st = float(st_vals[-1] - st_vals[0])
        second_half_rise_st = float(st_vals[-1] - st_vals[0])

    # 2. Mid-syllable glottal creak (ngã [32ʔ4]: true mid-rime periodicity constriction + tail recovery,
    # avoiding false triggers on smooth modal U-shaped hỏi [313] where periodicity stays >= 0.60)
    span_len = e - s
    if span_len >= 5:
        p_head = float(np.max(per_sub[: max(1, int(round(0.32 * span_len)))]))
        m0 = max(1, int(round(0.25 * span_len)))
        m1 = min(span_len - 1, max(m0 + 1, int(round(0.75 * span_len))))
        p_mid_min = float(np.min(per_sub[m0:m1]))
        p_tail = float(np.max(per_sub[m1:]))
        # Genuine laryngeal creak drops autocorrelation periodicity below ~0.58 before re-voicing
        creak_gate = 1.0 if p_mid_min < 0.58 else 0.25
        recovery_dip = creak_gate * max(0.0, min(p_head, p_tail) - p_mid_min)
    else:
        recovery_dip = 0.0

    if n_v >= 4:
        d_per = np.abs(np.diff(per_sub[v_idx]))
        mid_dp = d_per[max(0, n_v // 5) : max(1, (4 * n_v) // 5)]
        jitter = float(np.max(mid_dp)) if mid_dp.size else 0.0
    else:
        jitter = 0.0
    mid_creak_jitter = float(np.clip(recovery_dip + 0.30 * max(0.0, jitter - 0.14), 0.0, 1.5))

    # 3. Final glottal cutoff (nặng [21ʔ]: abrupt post-peak decay + monotonic falling tail, zero late rise)
    # Include 2 trailing frames after end_frame if available to observe abrupt stop vs sustained tail
    ext_e = min(T, e + 2)
    rms_ext = track.rms[s:ext_e] / (float(np.max(track.rms[s:ext_e])) + 1e-6)
    per_ext = track.periodicity[s:ext_e]
    q_ext = rms_ext * per_ext
    pk_pos = int(np.argmax(rms_ext[: max(1, span_len)]))
    tail_after_pk = q_ext[pk_pos:]
    if tail_after_pk.size >= 2:
        # Steep drop within 3 frames (~60 ms) after peak or short voiced span with low falling F0
        step_idx = min(tail_after_pk.size - 1, 3)
        drop_3 = float(tail_after_pk[0] - tail_after_pk[step_idx])
    else:
        drop_3 = 0.0
    shortness = float(np.clip((11.0 - float(n_v)) / 6.0, 0.0, 1.0))
    no_rise_factor = float(np.clip((1.0 - late_rise_st) / 1.8, 0.0, 1.2))
    falling_factor = float(np.clip(-end_minus_start_st / 2.5, 0.0, 1.2))
    final_glottal_cutoff = float(
        np.clip((0.45 * drop_3 + 0.35 * shortness + 0.35 * falling_factor) * no_rise_factor, 0.0, 1.5)
    )

    return SyllableToneCues(
        late_rise_st=round(late_rise_st, 4),
        mid_creak_jitter=round(mid_creak_jitter, 4),
        final_glottal_cutoff=round(final_glottal_cutoff, 4),
        end_minus_start_st=round(end_minus_start_st, 4),
        voiced_frames=n_v,
        first_half_slope_st=round(first_half_slope_st, 4),
        second_half_rise_st=round(second_half_rise_st, 4),
    )


def _classify_syllable_contour_slices(
    f0_sub: list[float],
    v_sub: list[bool],
    raw_per: list[float],
    raw_rms: list[float],
    ref_f0_hz: float,
) -> ToneContourShape:
    """Zero-allocation slice classifier shared by ``classify_syllable_f0_contour_shape`` and ``prosody.py``."""
    span_len = len(f0_sub)
    if span_len < 3:
        return "UNVOICED_SHORT"

    isfinite = math.isfinite
    log2 = math.log2
    ref_raw = float(ref_f0_hz)
    ref_hz = ref_raw if (isfinite(ref_raw) and ref_raw > 50.0) else 210.0
    inv_ref = 1.0 / ref_hz

    v_idx: list[int] = []
    st_vals: list[float] = []
    for i in range(span_len):
        if v_sub[i]:
            f = float(f0_sub[i])
            if isfinite(f) and f > 0.0:
                v_idx.append(i)
                st_vals.append(12.0 * log2((f if f > 1.0 else 1.0) * inv_ref))

    n_v = len(v_idx)
    if n_v < 3:
        return "UNVOICED_SHORT"

    head_end = max(1, (n_v + 2) // 3)
    tail_start = max(0, (2 * n_v) // 3)
    head_mean = sum(st_vals[:head_end]) / float(head_end)
    tail_slice = st_vals[tail_start:]
    tail_len = len(tail_slice)
    tail_mean = sum(tail_slice) / float(tail_len)
    end_minus_start_st = tail_mean - head_mean
    mean_st = sum(st_vals) / float(n_v)

    tr_s = max(0, int(0.18 * n_v))
    tr_e = max(tr_s + 1, int(math.ceil(0.78 * n_v)))
    trough_idx = tr_s
    trough_st = st_vals[tr_s]
    for j in range(tr_s + 1, tr_e):
        val = st_vals[j]
        if val < trough_st:
            trough_st = val
            trough_idx = j

    tail_peak_st = 0.5 * (max(tail_slice) + tail_mean) if tail_len >= 2 else tail_slice[-1]
    late_rise_st = tail_peak_st - trough_st
    initial_dip_st = head_mean - trough_st

    per_sub: list[float] = []
    rms_sub: list[float] = []
    pk_rms = 0.0
    for i in range(span_len):
        p_val = float(raw_per[i])
        per_sub.append(p_val if isfinite(p_val) else 0.0)
        r_val = float(raw_rms[i])
        r_clean = r_val if (isfinite(r_val) and r_val > 0.0) else 0.0
        rms_sub.append(r_clean)
        if r_clean > pk_rms:
            pk_rms = r_clean
    inv_pk_rms = 1.0 / (pk_rms + 1e-6)
    q_in = [(rms_sub[i] * inv_pk_rms) * per_sub[i] for i in range(span_len)]

    has_interior_gap = (v_idx[-1] - v_idx[0] + 1 - n_v) >= 1
    has_glottal_break = has_interior_gap and late_rise_st >= 0.90
    if not has_glottal_break and span_len >= 4:
        m0 = max(1, span_len // 4)
        m1 = min(span_len - 1, max(m0 + 1, (3 * span_len) // 4))
        p_edge = min(max(per_sub[:m0]), max(per_sub[m1:]))
        p_mid_min = min(per_sub[m0:m1])
        q_edge = min(max(q_in[:m0]), max(q_in[m1:]))
        q_mid_min = min(q_in[m0:m1])
        if (p_mid_min < 0.58 and (p_edge - p_mid_min) >= 0.16) or (
            p_mid_min < 0.68 and (q_edge - q_mid_min) >= 0.34
        ):
            has_glottal_break = True

    if has_glottal_break and (late_rise_st >= 1.05 or end_minus_start_st >= 0.75):
        return "BROKEN_NGA"

    if initial_dip_st >= 0.85 and late_rise_st >= 1.10 and 0 < trough_idx < (n_v - 1):
        return "DIPPING_HOI"

    pk_in = 0
    pk_q = q_in[0]
    for i in range(1, span_len):
        qv = q_in[i]
        if qv > pk_q:
            pk_q = qv
            pk_in = i
    tail_drop_in = pk_q - q_in[-1]
    steep_3_in = pk_q - q_in[min(span_len - 1, pk_in + 3)]
    if late_rise_st < 0.80 and end_minus_start_st <= -1.00 and (
        (steep_3_in >= 0.48 and n_v <= 10)
        or (n_v <= 7 and (mean_st <= -0.75 or tail_drop_in >= 0.35))
        or (tail_drop_in >= 0.58 and per_sub[-1] < 0.55)
    ):
        return "LOW_GLOTTAL_NANG"

    if end_minus_start_st >= 1.05 or (late_rise_st >= 1.35 and initial_dip_st < 0.85):
        return "RISING"

    if end_minus_start_st <= -0.95:
        return "FALLING"

    return "LEVEL"


def classify_syllable_f0_contour_shape(
    track: UtteranceF0Track | None,
    start_frame: int,
    end_frame: int,
) -> ToneContourShape:
    """Derive a non-verdict 6-tone biofeedback contour shape tag from ``track`` over ``[start_frame, end_frame)``.

    Tags correspond to Northern Vietnamese tonal trajectories without modifying pronunciation verdicts:
      - ``LEVEL``: steady modal contour (``ngang`` [33])
      - ``FALLING``: smooth modal low-falling contour (``huyền`` [21])
      - ``RISING``: modal upward-rising contour (``sắc`` [35])
      - ``DIPPING_HOI``: smooth concave dipping-rising contour (``hỏi`` [313])
      - ``BROKEN_NGA``: mid-rime laryngealized / glottal-break rising contour (``ngã`` [32ʔ4])
      - ``LOW_GLOTTAL_NANG``: short or abruptly cut-off low-falling contour (``nặng`` [21ʔ])
      - ``UNVOICED_SHORT``: fewer than 3 valid voiced frames in the span
    """
    if track is None:
        return "UNVOICED_SHORT"
    T = int(track.f0_hz.size)
    if T <= 0 or int(end_frame) <= int(start_frame):
        return "UNVOICED_SHORT"

    s = max(0, min(T - 1, int(start_frame)))
    e = max(s + 1, min(T, int(end_frame)))
    if (e - s) < 3:
        return "UNVOICED_SHORT"

    return _classify_syllable_contour_slices(
        track.f0_hz[s:e].tolist(),
        track.voiced[s:e].tolist(),
        track.periodicity[s:e].tolist(),
        track.rms[s:e].tolist(),
        track.ref_f0_hz,
    )
