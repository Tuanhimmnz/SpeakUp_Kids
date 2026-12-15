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
import os

import numpy as np

SAMPLE_RATE = 16000
WAV2VEC2_HOP_SAMPLES = 320   # 20.0 ms exact Wav2Vec2 frame stride at 16 kHz
F0_WINDOW_SAMPLES = 512      # 32.0 ms autocorrelation analysis window
F0_NFFT = 1024               # 2^10 fast radix-2 FFT
MIN_F0_HZ = 85.0
MAX_F0_HZ = 540.0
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


def _median_smooth_voiced_runs(f0_hz: np.ndarray, voiced: np.ndarray, periodicity: np.ndarray) -> np.ndarray:
    """Apply 3-tap median smoothing on contiguous voiced runs + endpoint octave-glitch clamping."""
    out = f0_hz.copy()
    T = int(out.size)
    if T < 2 or not np.any(voiced):
        return out

    v_int = voiced.astype(np.int8)
    padded = np.empty(T + 2, dtype=np.int8)
    padded[0] = 0
    padded[1:-1] = v_int
    padded[-1] = 0
    diffs = np.diff(padded)
    starts = np.flatnonzero(diffs == 1)
    ends = np.flatnonzero(diffs == -1)

    for s, e in zip(starts.tolist(), ends.tolist()):
        L = e - s
        if L >= 3:
            seg = out[s:e]
            # Vectorized 3-tap median on interior frames [s+1 .. e-2]
            a = seg[:-2]
            b = seg[1:-1]
            c = seg[2:]
            med = np.sort(np.stack([a, b, c], axis=1), axis=1)[:, 1]
            out[s + 1 : e - 1] = med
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


def track_utterance_f0(samples: np.ndarray, num_frames: int | None = None, sr: int = SAMPLE_RATE) -> UtteranceF0Track:
    """Compute vectorized 20ms-hop 1D-Viterbi F0 contour aligned 1-to-1 with Wav2Vec2 frames."""
    x = np.asarray(samples, dtype=np.float32).reshape(-1)
    target_T = wav2vec2_num_frames(x.size) if num_frames is None else int(num_frames)
    if target_T <= 0 or x.size < 400:
        empty_f = np.zeros(max(1, target_T), dtype=np.float32)
        empty_b = np.zeros(max(1, target_T), dtype=bool)
        return UtteranceF0Track(empty_f, empty_b, empty_f.copy(), empty_f.copy(), empty_f.copy(), 210.0)

    # Pad waveform symmetrically around 200-sample Wav2Vec2 receptive-field centers so frame t
    # aligns with sample center (200 + t * 320).
    needed_len = 200 + (target_T - 1) * WAV2VEC2_HOP_SAMPLES + (F0_WINDOW_SAMPLES - 200)
    if x.size < needed_len:
        x_pad = np.pad(x, (56, max(0, needed_len - x.size)))
    else:
        x_pad = np.pad(x, (56, 56))

    max_avail = (x_pad.size - F0_WINDOW_SAMPLES) // WAV2VEC2_HOP_SAMPLES + 1
    if max_avail < target_T:
        x_pad = np.pad(x_pad, (0, (target_T - max_avail + 1) * WAV2VEC2_HOP_SAMPLES))

    frames = np.lib.stride_tricks.sliding_window_view(x_pad, F0_WINDOW_SAMPLES)[::WAV2VEC2_HOP_SAMPLES][:target_T]
    rms = np.sqrt(np.mean(frames * frames, axis=1)).astype(np.float32)

    p90_rms = float(np.percentile(rms, 90)) if rms.size > 0 else 0.0
    rms_gate = max(0.010, 0.10 * p90_rms)

    f0_hz = np.zeros(target_T, dtype=np.float32)
    periodicity = np.zeros(target_T, dtype=np.float32)

    cand_mask = rms >= rms_gate
    if np.any(cand_mask):
        cand_idx = np.flatnonzero(cand_mask)
        sub = frames[cand_idx]
        centered = sub - np.mean(sub, axis=1, keepdims=True)
        wframes = centered * _HANN_512
        energy = np.sum(wframes * wframes, axis=1)
        valid_e = energy > 1e-8
        if np.any(valid_e):
            v_idx = cand_idx[valid_e]
            vw = wframes[valid_e]
            ve = energy[valid_e]

            spec = np.fft.rfft(vw, n=F0_NFFT, axis=1)
            min_lag = max(2, int(sr / MAX_F0_HZ))
            max_lag = min(F0_WINDOW_SAMPLES - 3, int(sr / MIN_F0_HZ))
            raw_acf = np.fft.irfft(spec * np.conj(spec), n=F0_NFFT, axis=1)[:, : max_lag + 3]
            raw_acf = raw_acf / ve[:, None]

            # Hann-window overlap compensation (damped Boersma norm + gentle lag_decay against subharmonics)
            # while retaining uncompensated raw_acf for periodicity creak gating.
            use_v22 = bool(F0_V22_FLAGS.get("f0_hann_anchor", True))
            raw_gate = 0.24 if use_v22 else 0.0
            lags_1d = np.arange(max_lag + 3, dtype=np.float64)
            win_comp = 0.42 + 0.58 * _HANN_ACF_NORM[: max_lag + 3].astype(np.float64)
            lag_decay = 1.0 - 0.055 * (lags_1d / float(max(1, max_lag + 1)))
            acf = (raw_acf / win_comp[None, :]) * lag_decay[None, :] if use_v22 else raw_acf

            raw_search = raw_acf[:, min_lag : max_lag + 1]
            search = acf[:, min_lag : max_lag + 1]
            best_rel_all = np.argmax(search, axis=1)
            rows_all = np.arange(search.shape[0])
            max_comp_corr = np.clip(search[rows_all, best_rel_all], 0.0, 1.25 if use_v22 else 1.0).astype(np.float32)
            max_raw_corr = np.clip(np.max(raw_search, axis=1), 0.0, 1.0).astype(np.float32)
            periodicity[v_idx] = max_raw_corr

            keep = (max_comp_corr >= 0.36) & (max_raw_corr >= raw_gate)
            if np.any(keep):
                k_rows = rows_all[keep]
                k_out_idx = v_idx[keep]
                n_voiced = int(k_rows.size)

                # Extract top-5 distinct local autocorrelation peak lags per frame (±2 sample neighborhood)
                lag_grid = np.arange(min_lag, max_lag + 1, dtype=np.int32)
                c0 = acf[k_rows[:, None], lag_grid[None, :]]
                cm1 = acf[k_rows[:, None], lag_grid[None, :] - 1]
                cp1 = acf[k_rows[:, None], lag_grid[None, :] + 1]
                cm2 = acf[k_rows[:, None], np.maximum(1, lag_grid[None, :] - 2)]
                cp2 = acf[k_rows[:, None], np.minimum(acf.shape[1] - 1, lag_grid[None, :] + 2)]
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
                unary_anchor = 0.68 * np.maximum(0.0, np.abs(log2_lags - anchor_log2) - 0.52)
                if not use_v22:
                    unary_anchor = np.zeros_like(log2_lags)

                # 1D Viterbi Pitch-Continuity DP minimizing:
                #   sum_t [ -peak_corr[t, k] + unary_anchor[t, k] + w_oct * |log2(lag[t, k] / lag[t-1, j])| ]
                dp = np.empty((n_voiced, K), dtype=np.float64)
                back = np.zeros((n_voiced, K), dtype=np.int32)
                dp[0] = -top_vals[0] + unary_anchor[0]

                for t in range(1, n_voiced):
                    frame_gap = int(k_out_idx[t] - k_out_idx[t - 1])
                    if frame_gap <= 1:
                        w_oct = VITERBI_OCTAVE_COST
                    elif frame_gap == 2:
                        w_oct = 1.35
                    else:
                        w_oct = 0.85
                    # trans[j, k] = dp[t-1, j] + w_oct * |log2_lags[t, k] - log2_lags[t-1, j]|
                    trans = dp[t - 1, :, None] + w_oct * np.abs(log2_lags[t, None, :] - log2_lags[t - 1, :, None])
                    best_prev_j = np.argmin(trans, axis=0)
                    dp[t] = trans[best_prev_j, np.arange(K)] - top_vals[t] + unary_anchor[t]
                    back[t] = best_prev_j

                chosen_slot = np.empty(n_voiced, dtype=np.int32)
                cur_k = int(np.argmin(dp[n_voiced - 1]))
                for t in range(n_voiced - 1, -1, -1):
                    chosen_slot[t] = cur_k
                    cur_k = int(back[t, cur_k])

                v_rows_1d = np.arange(n_voiced)
                k_lag = top_lags[v_rows_1d, chosen_slot]
                k_comp_corr = top_vals[v_rows_1d, chosen_slot].astype(np.float32)
                k_raw_corr = np.clip(raw_acf[k_rows, k_lag], 0.0, 1.0).astype(np.float32)
                periodicity[k_out_idx] = k_raw_corr

                # Parabolic sub-sample lag refinement around Viterbi-selected fundamental lag
                ym = acf[k_rows, k_lag - 1].astype(np.float64)
                y0 = acf[k_rows, k_lag].astype(np.float64)
                yp = acf[k_rows, k_lag + 1].astype(np.float64)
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
        f0_hz = _median_smooth_voiced_runs(f0_hz, voiced, periodicity)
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
