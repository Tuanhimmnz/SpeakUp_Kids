r"""Deterministic Simulated Child-Speech Acoustic Robustness Benchmark on ``val_eval.jsonl`` (v3.1).

IMPORTANT ETHICAL & DATA-INTEGRITY BOUNDARY:
  - Evaluates EXCLUSIVELY on ``.local/data/manifests/val_eval.jsonl`` (``N = 94`` trials, ``108`` syllables)
    and its clean adult subset (``adult_clean``, ``N = 54``).
  - NEVER reads, opens, or touches held-out ``test.jsonl`` or ``test_eval.jsonl`` (hard runtime assertion).
  - All pitch-shifted (``+2 / +4 / +6`` semitones) and formant/frequency-axis shifted (``x1.10 / x1.20``)
    waveforms are DETERMINISTIC SIGNAL-PROCESSING SIMULATIONS derived from adult validation recordings
    (``childConsentFieldDataUsed = False``) — NOT field recordings of real children.

Reproducible execution in ``.venv`` (zero ``torch`` or ``scipy`` dependency):
  ``.\.venv\Scripts\python.exe scripts/experiments/eval_child_robustness_val.py --compare-v30``
"""

from __future__ import annotations

import argparse
import collections
import io
import json
import math
import sys
import wave
from pathlib import Path
from typing import Any, Callable

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
SPEECH_DIR = REPO_ROOT / "services" / "speech"
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from audio import SAMPLE_RATE, decode_audio
import pron.f0_contour as f0_mod
import pron.scorer as scorer_mod
from pron.f0_contour import (
    extract_syllable_f0_features,
    extract_syllable_tone_cues,
    resample_f0_track,
    track_utterance_f0,
)
from pron.g2p_north import CHECKED_CODAS, CONSONANT_CODAS, g2p_phrase
from pron.scorer import (
    DEFAULT_PRON_MODEL_ID,
    PronunciationScorer,
    _apply_northern_tone_cues_fusion,
    compute_rime_span,
    ctc_viterbi_forced_align,
    pool_tone_span_numpy,
    trim_silence_16k,
    warp_cepstral_formant_envelope_16k,
)

DEFAULT_VAL_MANIFEST = REPO_ROOT / ".local" / "data" / "manifests" / "val_eval.jsonl"
MODEL_DIR = REPO_ROOT / ".cache" / "models" / DEFAULT_PRON_MODEL_ID


def assert_strictly_validation_manifest(manifest_path: Path) -> None:
    """Enforce sacred Rule C2: unconditionally block any path referencing held-out test manifests."""
    norm_parts = [p.lower() for p in manifest_path.parts]
    fname = manifest_path.name.lower()
    if "test" in fname or any(p in ("test.jsonl", "test_eval.jsonl") for p in norm_parts):
        raise RuntimeError(f"FORBIDDEN_MANIFEST_ACCESS: refusing to touch held-out test manifest {manifest_path}")
    if fname != "val_eval.jsonl":
        raise RuntimeError(f"UNEXPECTED_MANIFEST: expected val_eval.jsonl, got {manifest_path}")


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    assert_strictly_validation_manifest(path)
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as handle:
        for raw_line in handle:
            line = raw_line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def pcm16k_to_wav_bytes(samples: np.ndarray, sr: int = SAMPLE_RATE) -> bytes:
    """Losslessly pack float32 [-1, 1] mono 16 kHz samples into standard RIFF/WAVE PCM16 bytes."""
    pcm = np.clip(np.round(np.asarray(samples, dtype=np.float64) * 32768.0), -32768, 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())
    return buf.getvalue()


def _cepstral_envelope_512(mag_2d: np.ndarray, q_cut: int = 14) -> np.ndarray:
    n_fft = 512
    cep = np.fft.irfft(np.log(mag_2d), n=n_fft, axis=1)
    lifter = np.zeros(n_fft, dtype=np.float64)
    lifter[0] = 1.0
    taper = 0.5 * (1.0 + np.cos(np.pi * np.arange(1, q_cut + 1, dtype=np.float64) / float(q_cut + 1)))
    lifter[1 : q_cut + 1] = taper
    lifter[-q_cut:] = taper[::-1]
    return np.fft.rfft(cep * lifter, n=n_fft, axis=1).real


def simulate_pitch_shift_16k(
    samples: np.ndarray,
    semitones: float,
    *,
    preserve_formants: bool = True,
) -> np.ndarray:
    """Deterministic identity-phase-locked STFT phase-vocoder pitch shift (+2 / +4 / +6 semitones).

    Preserves exact utterance duration via bandlimited FFT sinc resampling and restores the
    original < 1 ms quefrency cepstral formant envelope when ``preserve_formants=True`` so
    fundamental frequency (F0) elevation is isolated cleanly from vocal-tract shortening.
    """
    x = np.asarray(samples, dtype=np.float64).reshape(-1)
    n_samples = int(x.size)
    if abs(float(semitones)) < 1e-6 or n_samples < 1024:
        return np.asarray(samples, dtype=np.float32).copy()

    pitch_factor = 2.0 ** (float(semitones) / 12.0)
    n_fft = 512
    hop = 128
    win = np.hanning(n_fft).astype(np.float64)
    win_sq = win * win

    pad_x = np.pad(x, (n_fft // 2, n_fft // 2))
    n_frames = 1 + (pad_x.size - n_fft) // hop
    frames = np.lib.stride_tricks.sliding_window_view(pad_x, n_fft)[::hop][:n_frames] * win
    stft_x = np.fft.rfft(frames, axis=1)
    m_frames, k_bins = stft_x.shape
    mag = np.abs(stft_x) + 1e-10
    phase = np.angle(stft_x)
    omega = 2.0 * np.pi * np.arange(k_bins, dtype=np.float64) * float(hop) / float(n_fft)

    t_steps = np.arange(0.0, float(max(1, m_frames - 1)), 1.0 / pitch_factor, dtype=np.float64)
    y_pv = np.zeros((t_steps.size, k_bins), dtype=np.complex128)
    psi = phase[0].copy()
    for ti, t_pos in enumerate(t_steps.tolist()):
        m0 = int(t_pos)
        m1 = min(m0 + 1, m_frames - 1)
        frac = t_pos - float(m0)
        cur_mag = (1.0 - frac) * mag[m0] + frac * mag[m1]
        dphi = phase[m1] - phase[m0] - omega
        dphi = (dphi + np.pi) % (2.0 * np.pi) - np.pi + omega
        psi = psi + dphi

        peaks = np.where((cur_mag[1:-1] > cur_mag[:-2]) & (cur_mag[1:-1] >= cur_mag[2:]))[0] + 1
        if peaks.size > 0:
            locked_psi = psi.copy()
            bounds = np.concatenate([[0], (peaks[:-1] + peaks[1:]) // 2, [k_bins]])
            ref_phase = phase[m1] if frac >= 0.5 else phase[m0]
            for pi, pk in enumerate(peaks.tolist()):
                lo = int(bounds[pi])
                hi = int(bounds[pi + 1])
                locked_psi[lo:hi] = psi[pk] + (ref_phase[lo:hi] - ref_phase[pk])
            y_pv[ti] = cur_mag * np.exp(1j * locked_psi)
        else:
            y_pv[ti] = cur_mag * np.exp(1j * psi)

    ir_pv = np.fft.irfft(y_pv, n=n_fft, axis=1) * win
    len_stretch = (t_steps.size - 1) * hop + n_fft
    y_stretch = np.zeros(len_stretch, dtype=np.float64)
    w_stretch = np.zeros(len_stretch, dtype=np.float64)
    for ti in range(t_steps.size):
        s = ti * hop
        y_stretch[s : s + n_fft] += ir_pv[ti]
        w_stretch[s : s + n_fft] += win_sq
    y_stretch = (y_stretch / np.maximum(w_stretch, 1e-8))[n_fft // 2 : len_stretch - n_fft // 2]

    spec_stretch = np.fft.rfft(y_stretch)
    out_bins = n_samples // 2 + 1
    pad_spec = np.zeros(out_bins, dtype=np.complex128)
    copy_bins = min(spec_stretch.size, out_bins)
    pad_spec[:copy_bins] = spec_stretch[:copy_bins]
    y_pitch = np.fft.irfft(pad_spec, n=n_samples) * (float(n_samples) / float(max(1, y_stretch.size)))

    if not preserve_formants:
        return np.clip(y_pitch, -0.97, 0.97).astype(np.float32)

    pad_p = np.pad(y_pitch, (n_fft // 2, n_fft // 2))
    frames_p = np.lib.stride_tricks.sliding_window_view(pad_p, n_fft)[::hop][:n_frames] * win
    stft_p = np.fft.rfft(frames_p, axis=1)
    env_orig = _cepstral_envelope_512(mag)
    env_pitch = _cepstral_envelope_512(np.abs(stft_p) + 1e-10)
    stft_out = stft_p * np.exp(np.clip(env_orig - env_pitch, -1.5, 1.5))

    ir_out = np.fft.irfft(stft_out, n=n_fft, axis=1) * win
    len_out = (n_frames - 1) * hop + n_fft
    y_acc = np.zeros(len_out, dtype=np.float64)
    w_acc = np.zeros(len_out, dtype=np.float64)
    for mi in range(n_frames):
        s = mi * hop
        y_acc[s : s + n_fft] += ir_out[mi]
        w_acc[s : s + n_fft] += win_sq
    y_final = (y_acc / np.maximum(w_acc, 1e-8))[n_fft // 2 : n_fft // 2 + n_samples]
    return np.clip(y_final, -0.97, 0.97).astype(np.float32)


def simulate_formant_warp_16k(samples: np.ndarray, factor: float) -> np.ndarray:
    """Deterministic piecewise-linear cepstral formant shift (x1.10 / x1.20, Lee & Rose 1998)."""
    return warp_cepstral_formant_envelope_16k(samples, factor, SAMPLE_RATE)


def simulate_joint_freq_speed_warp_16k(samples: np.ndarray, factor: float) -> np.ndarray:
    """Deterministic FFT frequency- and time-axis scaling (x1.10 / x1.20 joint F0 + formant + rate shift)."""
    x = np.asarray(samples, dtype=np.float64).reshape(-1)
    n_in = int(x.size)
    if abs(float(factor) - 1.0) < 1e-6 or n_in < 640:
        return np.asarray(samples, dtype=np.float32).copy()
    n_out = max(640, int(round(n_in / float(factor))))
    spec = np.fft.rfft(x, n=n_in)
    out_bins = n_out // 2 + 1
    pad_spec = np.zeros(out_bins, dtype=np.complex128)
    copy_bins = min(spec.size, out_bins)
    pad_spec[:copy_bins] = spec[:copy_bins]
    y = np.fft.irfft(pad_spec, n=n_out) * (float(n_out) / float(n_in))
    return np.clip(y, -0.97, 0.97).astype(np.float32)


def compute_binary_metrics(tp: int, fp: int, fn: int, tn: int) -> dict[str, Any]:
    prec = tp / float(tp + fp) if (tp + fp) > 0 else 0.0
    rec = tp / float(tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (2.0 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
    total = tp + fp + fn + tn
    acc = (tp + tn) / float(max(1, total))
    fpr = fn / float(max(1, tp + fn))
    return {
        "total": total,
        "tp": tp,
        "fp": fp,
        "fn_falsePraise": fn,
        "tn_trueCorrect": tn,
        "precision": round(prec, 4),
        "recall": round(rec, 4),
        "f1": round(f1, 4),
        "accuracy": round(acc, 4),
        "falsePraiseRate": round(fpr, 4),
    }


def _accum_verdict(bucket: list[int], gold: str, pred: str) -> None:
    if gold == "CONFUSED":
        if pred != "CORRECT":
            bucket[0] += 1
        else:
            bucket[2] += 1
    else:
        if pred == "CORRECT":
            bucket[3] += 1
        else:
            bucket[1] += 1


def evaluate_variant_dataset(
    scorer: PronunciationScorer,
    trials: list[dict[str, Any]],
    wav_payloads: list[bytes],
) -> dict[str, Any]:
    ov = [0, 0, 0, 0]
    adult_ov = [0, 0, 0, 0]
    by_group: dict[str, list[int]] = collections.defaultdict(lambda: [0, 0, 0, 0])
    hoi_nga_ov = [0, 0, 0, 0]

    tone6_all = [0, 0]
    tone6_adult = [0, 0]
    f0_medians: list[float] = []
    verdicts: list[str] = []

    for trial, payload in zip(trials, wav_payloads):
        target_text = trial["targetText"]
        profile = trial.get("learnerProfile", "NORTH_STANDARD")
        gold = trial["expectedVerdict"]
        grp = trial["group"]
        subgrp = trial["subgroup"]
        is_adult = trial["acousticDomain"] == "adult_clean"

        res = scorer.score_payload(payload, target_text=target_text, learner_profile=profile)
        pred = str(res["overallVerdict"])
        verdicts.append(pred)

        _accum_verdict(ov, gold, pred)
        _accum_verdict(by_group[grp], gold, pred)
        if subgrp in ("hoi_vs_nga", "nga_vs_hoi"):
            _accum_verdict(hoi_nga_ov, gold, pred)
        if is_adult:
            _accum_verdict(adult_ov, gold, pred)

        decoded = decode_audio(payload)
        ctc_lp, tone_h, f0_track, _, _, _, rev = scorer._extract_features_with_reverb(decoded.samples)
        f0_medians.append(float(f0_track.ref_f0_hz))

        spoken_syls = g2p_phrase(trial["spokenText"])
        syl_spans, per_toks = ctc_viterbi_forced_align(ctc_lp, spoken_syls)
        n_syl = len(spoken_syls)
        p_list: list[np.ndarray] = []
        f_list: list[np.ndarray] = []
        c_list: list[tuple[Any, bool, bool]] = []
        for s_idx, syl in enumerate(spoken_syls):
            sf, ef = syl_spans[s_idx]
            toks = per_toks[s_idx]
            next_sf = per_toks[s_idx + 1][0].start_frame if (s_idx + 1 < n_syl) else None
            next_zero = (s_idx + 1 < n_syl) and (spoken_syls[s_idx + 1].initial == "∅")
            r_sf, r_ef = compute_rime_span(
                syl,
                sf,
                ef,
                toks,
                ctc_log_probs=ctc_lp,
                f0_track=f0_track,
                next_syl_start_frame=next_sf,
                next_syl_zero_onset=next_zero,
                reverb_rt60_ms=rev,
            )
            p_list.append(pool_tone_span_numpy(tone_h, r_sf, r_ef))
            f_list.append(extract_syllable_f0_features(f0_track, r_sf, r_ef))
            c_list.append(
                (
                    extract_syllable_tone_cues(f0_track, r_sf, r_ef),
                    syl.coda in CHECKED_CODAS,
                    syl.coda in CONSONANT_CODAS,
                )
            )
        raw_t_lp = scorer._tone_fn(np.stack(p_list, axis=0), np.stack(f_list, axis=0))
        for k, syl in enumerate(spoken_syls):
            fused = _apply_northern_tone_cues_fusion(
                raw_t_lp[k],
                c_list[k][0],
                c_list[k][1],
                f_list[k],
                is_consonant_coda=c_list[k][2],
                reverb_rt60_ms=rev,
            )
            hit = int((int(np.argmax(fused)) + 1) == syl.tone)
            tone6_all[0] += hit
            tone6_all[1] += 1
            if is_adult:
                tone6_adult[0] += hit
                tone6_adult[1] += 1

    return {
        "overall": compute_binary_metrics(*ov),
        "adultCleanSubset": compute_binary_metrics(*adult_ov),
        "byGroup": {g: compute_binary_metrics(*vals) for g, vals in sorted(by_group.items())},
        "hoiNgaSubgroup": compute_binary_metrics(*hoi_nga_ov),
        "toneAccuracyAll": {
            "correct": tone6_all[0],
            "total": tone6_all[1],
            "accuracy": round(tone6_all[0] / float(max(1, tone6_all[1])), 4),
        },
        "toneAccuracyAdultClean": {
            "correct": tone6_adult[0],
            "total": tone6_adult[1],
            "accuracy": round(tone6_adult[0] / float(max(1, tone6_adult[1])), 4),
        },
        "medianRefF0Hz": round(float(np.median(f0_medians)), 1) if f0_medians else 0.0,
        "maxRefF0Hz": round(float(np.max(f0_medians)), 1) if f0_medians else 0.0,
        "verdicts": verdicts,
    }


def _run_suite_under_v30_legacy(
    scorer: PronunciationScorer,
    trials: list[dict[str, Any]],
    variant_payloads: dict[str, list[bytes]],
) -> dict[str, dict[str, Any]]:
    """Temporarily restore v3.0.0 F0 ceiling (540 Hz) and 1D Child-VTLN for direct A/B comparison."""
    saved_max_f0 = f0_mod.MAX_F0_HZ
    saved_min_lag = f0_mod._DEFAULT_MIN_LAG
    saved_extract = PronunciationScorer._extract_features_with_reverb
    saved_f_scale = scorer_mod._estimate_vocal_tract_f_scale

    def legacy_f_scale(f0_track, trimmed=None):
        vf = f0_track.f0_hz[f0_track.voiced & (f0_track.f0_hz > 0.0)]
        p85_f0 = float(np.percentile(vf, 85)) if vf.size >= 2 else (float(vf[0]) if vf.size == 1 else float(f0_track.ref_f0_hz))
        eff_f0 = min(p85_f0, float(f0_track.ref_f0_hz) * 1.15)
        f_scale = float(np.clip(eff_f0 / 225.0, 0.88, 1.22))
        if f_scale < 1.00 and p85_f0 >= 200.0 and trimmed is not None and trimmed.size >= 512:
            mid_s = int(0.25 * trimmed.size)
            mid_seg = trimmed[mid_s : min(trimmed.size, mid_s + 512)]
            if mid_seg.size >= 256:
                x = mid_seg.astype(np.float64)
                x[1:] = x[1:] - 0.95 * x[:-1]
                sp = np.abs(np.fft.rfft(x * np.hamming(x.size), n=512)) ** 2
                e_hi_fmt = float(np.sum(sp[(scorer_mod._FREQS_512 >= 3000.0) & (scorer_mod._FREQS_512 <= 4400.0)]))
                e_mid_fmt = float(np.sum(sp[(scorer_mod._FREQS_512 >= 1200.0) & (scorer_mod._FREQS_512 < 3000.0)])) + 1e-12
                if (e_hi_fmt / e_mid_fmt) >= 0.22:
                    f_scale = max(f_scale, 1.00)
        if p85_f0 >= 218.0 and float(f0_track.ref_f0_hz) >= 175.0:
            f_scale = max(f_scale, 1.00)
        return f_scale

    def legacy_extract(self, samples: np.ndarray):
        trimmed, trim_offset, reverb_rt60_ms = scorer_mod._condition_and_trim_16k_with_reverb(samples, SAMPLE_RATE)
        raw_f0_track = track_utterance_f0(trimmed, num_frames=None, sr=SAMPLE_RATE)
        acoustic_wav, time_scale = scorer_mod.normalize_child_vtln_16k(trimmed, raw_f0_track.ref_f0_hz, SAMPLE_RATE)
        ctc_log_probs, tone_hidden = self._acoustic_fn(acoustic_wav)
        T = int(ctc_log_probs.shape[0])
        f0_track = resample_f0_track(raw_f0_track, T)
        return ctc_log_probs, tone_hidden, f0_track, trim_offset, trimmed, time_scale, reverb_rt60_ms

    try:
        f0_mod.MAX_F0_HZ = 540.0
        f0_mod._DEFAULT_MIN_LAG = max(2, int(SAMPLE_RATE / 540.0))
        f0_mod.reset_f0_scratch_pool()
        scorer_mod._estimate_vocal_tract_f_scale = legacy_f_scale
        PronunciationScorer._extract_features_with_reverb = legacy_extract
        return {
            name: evaluate_variant_dataset(scorer, trials, payloads)
            for name, payloads in variant_payloads.items()
        }
    finally:
        f0_mod.MAX_F0_HZ = saved_max_f0
        f0_mod._DEFAULT_MIN_LAG = saved_min_lag
        f0_mod.reset_f0_scratch_pool()
        scorer_mod._estimate_vocal_tract_f_scale = saved_f_scale
        PronunciationScorer._extract_features_with_reverb = saved_extract


def format_summary_table(title: str, results: dict[str, dict[str, Any]]) -> str:
    lines = [
        f"### {title}",
        "",
        "| Biến thể mô phỏng (`val_eval.jsonl`, `N=94`) | `med F0` | `F1` | `Accuracy` | `falsePraiseRate` | `Tone Acc` (`108` âm tiết) | `l/n F1` | `s/x F1` | `tr/ch F1` | `tone F1` (`hỏi/ngã`) | `final_coda F1` | `adult_clean F1` (`N=54`) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for vname, bundle in results.items():
        ov = bundle["overall"]
        ad = bundle["adultCleanSubset"]
        bg = bundle["byGroup"]
        hn = bundle["hoiNgaSubgroup"]
        ta = bundle["toneAccuracyAll"]
        lines.append(
            f"| `{vname}` | `{bundle['medianRefF0Hz']:.1f} Hz` | **`{ov['f1']:.4f}`** | `{ov['accuracy']*100:.2f}%` | `{ov['falsePraiseRate']*100:.2f}%` | `{ta['accuracy']*100:.2f}%` (`{ta['correct']}/{ta['total']}`) | `{bg['l_n']['f1']:.4f}` | `{bg['s_x']['f1']:.4f}` | `{bg['tr_ch']['f1']:.4f}` | `{bg['tone']['f1']:.4f}` (`{hn['f1']:.4f}`) | `{bg['final_coda']['f1']:.4f}` | `{ad['f1']:.4f}` |"
        )
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Deterministic simulated child pitch & formant robustness benchmark on val_eval.jsonl."
    )
    parser.add_argument("--manifest", type=str, default=str(DEFAULT_VAL_MANIFEST))
    parser.add_argument("--compare-v30", action="store_true", help="Run direct A/B comparison against v3.0.0 DSP.")
    parser.add_argument("--json-out", type=str, default="", help="Optional path to save JSON summary.")
    args = parser.parse_args()

    if "torch" in sys.modules:
        raise RuntimeError("eval_child_robustness_val.py must execute in lightweight .venv without torch.")

    manifest_path = Path(args.manifest).resolve()
    assert_strictly_validation_manifest(manifest_path)
    trials = load_jsonl(manifest_path)

    scorer = PronunciationScorer.from_model_dir(MODEL_DIR, prefer_quantized=True, intra_op_threads=4)
    base_samples = [decode_audio((REPO_ROOT / tr["audioPath"]).read_bytes()).samples for tr in trials]

    variant_transforms: list[tuple[str, Callable[[np.ndarray], np.ndarray]]] = [
        ("baseline_orig", lambda s: s),
        ("pitch_+2st", lambda s: simulate_pitch_shift_16k(s, 2.0, preserve_formants=True)),
        ("pitch_+4st", lambda s: simulate_pitch_shift_16k(s, 4.0, preserve_formants=True)),
        ("pitch_+6st", lambda s: simulate_pitch_shift_16k(s, 6.0, preserve_formants=True)),
        ("formant_x1.10", lambda s: simulate_formant_warp_16k(s, 1.10)),
        ("formant_x1.20", lambda s: simulate_formant_warp_16k(s, 1.20)),
        ("freq_axis_x1.10", lambda s: simulate_joint_freq_speed_warp_16k(s, 1.10)),
        ("freq_axis_x1.20", lambda s: simulate_joint_freq_speed_warp_16k(s, 1.20)),
    ]

    variant_payloads: dict[str, list[bytes]] = {}
    for vname, fn in variant_transforms:
        if vname == "baseline_orig":
            variant_payloads[vname] = [(REPO_ROOT / tr["audioPath"]).read_bytes() for tr in trials]
        else:
            variant_payloads[vname] = [pcm16k_to_wav_bytes(fn(smp)) for smp in base_samples]

    v31_results = {
        name: evaluate_variant_dataset(scorer, trials, payloads)
        for name, payloads in variant_payloads.items()
    }

    v30_results: dict[str, dict[str, Any]] | None = None
    baseline_verdict_diffs = 0
    if args.compare_v30:
        v30_results = _run_suite_under_v30_legacy(scorer, trials, variant_payloads)
        v30_base_v = v30_results["baseline_orig"]["verdicts"]
        v31_base_v = v31_results["baseline_orig"]["verdicts"]
        baseline_verdict_diffs = sum(1 for a, b in zip(v30_base_v, v31_base_v) if a != b)

    print("================================================================================")
    print("SIMULATED DATA NOTICE: DỮ LIỆU MÔ PHỎNG TRÊN TẬP XÁC THỰC NGƯỜI LỚN")
    print("manifest = .local/data/manifests/val_eval.jsonl | N = 94 | childConsentFieldDataUsed = false")
    print("================================================================================")
    if v30_results is not None:
        print(format_summary_table("Mốc trước cải tiến (`v3.0.0` — `MAX_F0_HZ = 540 Hz`, Child-VTLN 1 chiều)", v30_results))
        print()
    print(format_summary_table("Sau cải tiến an toàn (`v3.1.0` `K-03` — `MAX_F0_HZ = 620 Hz`, Child-VTLN & Formant 2 chiều)", v31_results))
    if v30_results is not None:
        v30_sim_mean = float(np.mean([v["overall"]["f1"] for k, v in v30_results.items() if k != "baseline_orig"]))
        v31_sim_mean = float(np.mean([v["overall"]["f1"] for k, v in v31_results.items() if k != "baseline_orig"]))
        print()
        print(
            f"[gate-check] baseline_orig verdict diffs (v3.0.0 vs v3.1.0): {baseline_verdict_diffs} / {len(trials)} "
            f"| mean simulated F1 (7 variants): {v30_sim_mean:.4f} -> {v31_sim_mean:.4f} ({(v31_sim_mean - v30_sim_mean)*100:+.2f} pp)"
        )
        if baseline_verdict_diffs != 0:
            raise AssertionError(f"Expected 0 baseline verdict diffs, got {baseline_verdict_diffs}")

    if args.json_out:
        out_p = Path(args.json_out)
        payload_out = {
            "simulatedAdultValidationData": True,
            "childConsentFieldDataUsed": False,
            "manifest": ".local/data/manifests/val_eval.jsonl",
            "totalTrials": len(trials),
            "baselineVerdictDiffsVsV30": baseline_verdict_diffs,
            "v30": {k: {kk: vv for kk, vv in b.items() if kk != "verdicts"} for k, b in (v30_results or {}).items()},
            "v31": {k: {kk: vv for kk, vv in b.items() if kk != "verdicts"} for k, b in v31_results.items()},
        }
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text(json.dumps(payload_out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
