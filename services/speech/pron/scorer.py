"""ONNX Forced-Alignment + GOP + DSP-Fused Confusion-Competitor Pronunciation Scorer (Zero PyTorch).

Runs inside lightweight ``.venv`` using ``onnxruntime`` + ``numpy``:
  1. Fast PCM16k WAV / PyAV decode + DC-free 95th-percentile click-immune silence trimming + ``TOO_LONG`` guard.
  2. Target-blind phase-coherent Child-VTLN formant normalization (``ref_f0_hz >= 255 Hz -> 232 Hz``)
     before Wav2Vec2 inference while preserving the unwarped 1D-Viterbi F0 track for tone scoring.
  3. Vectorized CTC Viterbi forced alignment with carrier-word prefix/suffix absorption & tight
     articulatory confusion neighborhoods, plus CTC ``<pad>``-gap-safe voiced rime span recovery.
  4. Exact unattenuated CTC Forward LLR + frame GOP + lightweight pure-NumPy DSP acoustic fusion:
     - Pitch-normalized Sibilant Band-Energy Ratio (``SBER``: ``4.3–7.8 kHz`` vs ``1.7–3.9 kHz``) for ``s / x``.
     - Stop closure RMS decay cliff, Nasal Murmur Energy Ratio (``180–480 Hz`` vs ``750–2500 Hz``),
       and pre-closure ``[1000–2700 Hz]`` spectral centroid + 8-order LPC F2 transition for ``final_coda``.
     - 6-class Northern tone classifier + deterministic ``late_rise_st``, ``mid_creak_jitter``,
       and ``final_glottal_cutoff`` cues + Northern ``v ~ z`` front-vowel allophony handling.
  5. Leakage-free ``val_eval`` calibrated thresholds enforcing ``falsePraiseRate <= 15%``.
"""

from __future__ import annotations

import json
import math
import os
import threading
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Callable, Literal, Mapping, Sequence

import numpy as np

from audio import CLIPPING_LEVEL, MAX_DECODED_SAMPLES, SAMPLE_RATE, InvalidAudioError, decode_audio
from .f0_contour import (
    WAV2VEC2_HOP_SAMPLES,
    SyllableToneCues,
    UtteranceF0Track,
    extract_syllable_f0_features,
    extract_syllable_tone_cues,
    resample_f0_track,
    track_utterance_f0,
)
from .prosody import compute_utterance_prosody
from .g2p_north import (
    CHECKED_CODAS,
    CODA_TO_CTC,
    CONSONANT_CODAS,
    LEARNER_PROFILES,
    PHONEME_TO_ID,
    PHONEME_VOCAB,
    TONE_NAMES,
    ConfusionCompetitor,
    SyllablePhones,
    canonicalize_vietnamese_orthography,
    format_vietnamese_g2p_unit_display,
    g2p_phrase,
    get_confusion_competitors,
    normalize_vietnamese_text,
)

VerdictKind = Literal["CORRECT", "CONFUSED", "UNCLEAR"]

# ---------------------------------------------------------------------------------------------
# DSP v2.2 rule feature flags.
# Following the single blind held-out ship gate against v2.0.0, pure-math exact speedups
# (``ctc_forward_log_likelihood_batch`` + ``quick_pruning`` with minimal-pair Levenshtein <= 2 guard)
# ship enabled by default, whereas heuristic acoustic/G2P rule overrides default to OFF so production
# retains exact v2.0.0 scoring parity (F1 = 0.8986, falsePraiseRate = 1.59%).
# Opt in via ``SPEAKUP_DSP_V22_ENABLE=all`` (or comma-separated names) / ``set_dsp_v22_flags(..., enable_all=True)``.
# ---------------------------------------------------------------------------------------------
SCORER_V22_DEFAULTS: dict[str, bool] = {
    "sibilant_v22": False,           # s/x: pre-emphasis + [prev_syl, v_start) clamp + cent/q25/SBER fusion
    "trch_clamp": False,             # tr/ch burst window clamped to [prev_syl, v_start)
    "syl_window_clamp": False,       # multi-syllable CTC/onset/coda windows clamped to neighbour syllables
    "rime_ceiling_next_syl": False,  # compute_rime_span ceiling stops 2 frames before next onset
    "lpc_fft_envelope": False,       # 512-FFT LPC envelope peak-picking (v2.0: np.roots + bw < 700 Hz)
    "s0_anchor_all_onsets": False,   # coda s0 steady-state anchor [0.22..0.52] on all onsets (v2.0: nh/ch/tr)
    "back_nasal_murmur": False,      # back-rounded -n/-ng murmur locus for u/uô/ô/o (v2.0: u only)
    "labial_front_f2": False,        # labial vs alveolar F2 reference 2120 Hz on front vowels
    "tone_rule_a": False,            # checked-coda {sắc, nặng} phonotactic mask
    "tone_rule_b": False,            # abrupt short low-fall nặng vs hỏi (v2.2 gains + terminal-min branch)
    "tone_rule_c": False,            # open-rime mid-trough ngã vs nặng (competitive-ngã + mid-register/creak guard)
    "tone_rule_f": False,            # smooth onset-rising sắc vs ngã
    "quick_pruning": True,           # /quick two-stage coarse CTC candidate pruning (exact minimal-pair parity)
}
SCORER_V22_FLAGS: dict[str, bool] = dict(SCORER_V22_DEFAULTS)


def _flags_from_env(defaults: Mapping[str, bool]) -> dict[str, bool]:
    out = dict(defaults)
    for name in (os.environ.get("SPEAKUP_DSP_V22_ENABLE") or "").split(","):
        k = name.strip()
        if k == "all":
            for fk in out:
                out[fk] = True
        elif k in out:
            out[k] = True
    for name in (os.environ.get("SPEAKUP_DSP_V22_DISABLE") or "").split(","):
        k = name.strip()
        if k == "all":
            for fk in out:
                out[fk] = False
        elif k in out:
            out[k] = False
    return out


SCORER_V22_FLAGS.update(_flags_from_env(SCORER_V22_FLAGS))


def _flag(name: str) -> bool:
    return bool(SCORER_V22_FLAGS.get(name, False))


def get_dsp_v22_flags() -> dict[str, bool]:
    """Return a merged snapshot of all DSP v2.2 rule flags (scorer + f0_contour + g2p_north)."""
    from . import f0_contour as _f0m
    from . import g2p_north as _g2pm

    return {**SCORER_V22_FLAGS, **_f0m.F0_V22_FLAGS, **_g2pm.G2P_V22_FLAGS}


def set_dsp_v22_flags(
    overrides: Mapping[str, bool] | None = None,
    *,
    reset: bool = False,
    enable_all: bool = False,
) -> dict[str, bool]:
    """Update DSP v2.2 rule flags in-process (used by validation ablation and unit tests)."""
    from . import f0_contour as _f0m
    from . import g2p_north as _g2pm

    if reset:
        SCORER_V22_FLAGS.update(SCORER_V22_DEFAULTS)
        _f0m.F0_V22_FLAGS.update(_f0m.F0_V22_DEFAULTS)
        _g2pm.G2P_V22_FLAGS.update(_g2pm.G2P_V22_DEFAULTS)
    if enable_all:
        for d in (SCORER_V22_FLAGS, _f0m.F0_V22_FLAGS, _g2pm.G2P_V22_FLAGS):
            for k in d:
                d[k] = True
    for k, v in (overrides or {}).items():
        for d in (SCORER_V22_FLAGS, _f0m.F0_V22_FLAGS, _g2pm.G2P_V22_FLAGS):
            if k in d:
                d[k] = bool(v)
                break
        else:
            raise KeyError(f"Unknown DSP v2.2 flag {k!r}")
    return get_dsp_v22_flags()

DEFAULT_PRON_MODEL_ID = "wav2vec2-vi-north-pron-v2"

CHILD_VTLN_F0_THRESHOLD_HZ = 255.0
CHILD_VTLN_TARGET_F0_HZ = 232.0
CHILD_VTLN_MAX_STRETCH = 1.35
CHILD_FORMANT_CENTROID_THRESHOLD_HZ = 2415.0
CHILD_FORMANT_UPPER_RATIO_MIN = 0.16

# Broad phoneme position classes
_ONSET_IDS: np.ndarray = np.array([idx for idx in range(1, 23)], dtype=np.int32)
_MEDIAL_IDS: np.ndarray = np.array([23], dtype=np.int32)
_NUCLEUS_IDS: np.ndarray = np.array([idx for idx in range(24, 38)], dtype=np.int32)
_CODA_IDS: np.ndarray = np.array([idx for idx in range(38, 48)], dtype=np.int32)
_CONSONANT_CODA_IDS: np.ndarray = np.array([idx for idx in range(38, 46)], dtype=np.int32)
_INTER_CLUSTER_CONS_IDS: np.ndarray = np.concatenate([_ONSET_IDS, _CONSONANT_CODA_IDS])

_FRONT_VOWELS: frozenset[str] = frozenset({"i", "e", "ê", "iê"})
_BACK_ROUNDED_VOWELS: frozenset[str] = frozenset({"u", "ô", "o", "uô"})
_LOW_A_VOWELS: frozenset[str] = frozenset({"a", "ă"})
_VELAR_PINCH_VOWELS: frozenset[str] = frozenset({"i", "e", "ê", "iê", "a", "ă", "â", "ơ", "ươ"})
_NASAL_CODAS: frozenset[str] = frozenset({"m", "n", "ng", "nh"})
_VELAR_CODAS: frozenset[str] = frozenset({"ng", "c", "nh", "ch"})
_ALVEOLAR_CODAS: frozenset[str] = frozenset({"n", "t"})
_LABIAL_CODAS: frozenset[str] = frozenset({"m", "p"})

# Articulatory confusion neighborhoods (tighter than 22-wide onset / 14-wide vowel classes so
# carrier words like "bé" never masquerade as "nón" during forced alignment).
_ARTICULATORY_GROUPS: tuple[tuple[str, ...], ...] = (
    ("b", "p", "m", "f", "v"),
    ("t", "th", "d_", "n", "l"),
    ("n", "l", "nh"),
    ("s", "x", "z", "r"),
    ("tr", "ch", "nh", "z"),
    ("z", "r", "v"),
    ("k", "kh", "ng", "g", "h"),
    ("w",),
    ("a", "ă", "â", "ơ"),
    ("e", "ê", "i", "iê"),
    ("o", "ô", "u", "uô"),
    ("ơ", "â", "ư", "ươ"),
    ("-m", "-n", "-ng", "-nh", "-p", "-t", "-c", "-ch"),
    ("-w", "-j"),
)

_CLOSE_NEIGHBORS_BY_ID: dict[int, np.ndarray] = {}
for _tok_idx, _tok_str in enumerate(PHONEME_VOCAB):
    if _tok_idx == 0:
        continue
    _nbrs: set[int] = {_tok_idx}
    for _grp in _ARTICULATORY_GROUPS:
        if _tok_str in _grp:
            for _g_tok in _grp:
                _nbrs.add(PHONEME_TO_ID[_g_tok])
    _CLOSE_NEIGHBORS_BY_ID[_tok_idx] = np.array(sorted(_nbrs), dtype=np.int32)

_HANN_256 = np.hanning(256).astype(np.float32)
_FREQS_256 = np.fft.rfftfreq(256, 1.0 / float(SAMPLE_RATE)).astype(np.float32)
_FREQS_512 = np.fft.rfftfreq(512, 1.0 / float(SAMPLE_RATE)).astype(np.float32)


def _broad_class_for_id(tok_id: int, tight: bool = False) -> np.ndarray:
    if tight and tok_id in _CLOSE_NEIGHBORS_BY_ID:
        return _CLOSE_NEIGHBORS_BY_ID[tok_id]
    if 1 <= tok_id <= 22:
        return _ONSET_IDS
    if tok_id == 23:
        return _MEDIAL_IDS
    if 24 <= tok_id <= 37:
        return _NUCLEUS_IDS
    if 38 <= tok_id <= 47:
        return _CODA_IDS
    return np.array([tok_id], dtype=np.int32)


def _next_fast_fft_len(n: int) -> int:
    """Smallest even 5-smooth FFT size >= n for fast PocketFFT execution."""
    if n <= 16:
        return 16
    cand = n + (n & 1)
    while True:
        rem = cand
        while (rem & 1) == 0:
            rem >>= 1
        while rem % 3 == 0:
            rem //= 3
        while rem % 5 == 0:
            rem //= 5
        if rem == 1:
            return cand
        cand += 2


def _is_pure_single_tone(samples: np.ndarray, sr: int = SAMPLE_RATE) -> bool:
    """Guard synthetic single-sine test tones from Child-VTLN warping."""
    frame_len = max(64, int(round(0.032 * sr)))
    if samples.size < frame_len:
        return False
    frames = np.lib.stride_tricks.sliding_window_view(samples, frame_len)[::frame_len]
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    voiced = frames[rms >= 0.022]
    if voiced.shape[0] == 0:
        return False
    wframes = (voiced - np.mean(voiced, axis=1, keepdims=True)) * np.hanning(frame_len).astype(np.float32)
    spec = np.fft.rfft(wframes, axis=1)[:, 1:]
    if spec.shape[1] < 4:
        return False
    mag2 = spec.real * spec.real + spec.imag * spec.imag
    top3 = np.sum(np.partition(mag2, -3, axis=1)[:, -3:], axis=1)
    tot = np.sum(mag2, axis=1) + 1e-12
    return float(np.median(top3 / tot)) > 0.96


def normalize_child_vtln_16k(
    samples: np.ndarray,
    ref_f0_hz: float,
    sr: int = SAMPLE_RATE,
) -> tuple[np.ndarray, float]:
    """Target-blind phase-coherent ``rfft``/``irfft`` spectral formant & F0 normalization (< 1 ms).

    When voiced median ``ref_f0_hz >= 255.0 Hz`` (high-pitch child speech), scales harmonics and
    upward-shifted child formants jointly toward ``232.0 Hz``. Returns ``(warped_samples, time_scale)``
    where ``time_scale = len(samples) / len(warped_samples)`` maps warped frames back to raw time.
    """
    arr = np.asarray(samples, dtype=np.float32).reshape(-1)
    if (
        not math.isfinite(ref_f0_hz)
        or ref_f0_hz < CHILD_VTLN_F0_THRESHOLD_HZ
        or sr <= 0
        or arr.size < 512
        or _is_pure_single_tone(arr, sr)
    ):
        return arr, 1.0

    ratio = float(np.clip(CHILD_VTLN_TARGET_F0_HZ / float(ref_f0_hz), 1.0 / CHILD_VTLN_MAX_STRETCH, 0.97))
    if ratio >= 0.985:
        return arr, 1.0

    n_in = int(arr.size)
    n_fft_in = _next_fast_fft_len(n_in)
    n_fft_out = _next_fast_fft_len(max(512, int(round(n_fft_in / ratio))))
    spec = np.fft.rfft(arr, n=n_fft_in)
    out_bins = n_fft_out // 2 + 1
    padded_spec = np.zeros(out_bins, dtype=np.complex64)
    copy_bins = min(spec.size, out_bins)
    padded_spec[:copy_bins] = spec[:copy_bins]
    y_full = np.fft.irfft(padded_spec, n=n_fft_out)
    scale = float(n_fft_out) / float(n_fft_in)
    valid_out = min(n_fft_out, max(512, int(round(n_in * scale))))
    y = np.clip((y_full[:valid_out] * scale).astype(np.float32), -0.98, 0.98)
    time_scale = float(n_in) / float(max(1, valid_out))
    return y, time_scale


_HANN_512_F64 = np.hanning(512).astype(np.float64)
_HANN_512_SQ_F64 = _HANN_512_F64 * _HANN_512_F64
_CEP_LIFTER_512: np.ndarray = np.zeros(512, dtype=np.float64)
_CEP_LIFTER_512[0] = 1.0
_CEP_TAPER_14 = 0.5 * (1.0 + np.cos(np.pi * np.arange(1, 15, dtype=np.float64) / 15.0))
_CEP_LIFTER_512[1:15] = _CEP_TAPER_14
_CEP_LIFTER_512[-14:] = _CEP_TAPER_14[::-1]
_NORM_BINS_257 = np.linspace(0.0, 1.0, 257, dtype=np.float64)


def _measure_voiced_upper_formant_metrics_16k(
    samples: np.ndarray,
    f0_track: UtteranceF0Track,
    sr: int = SAMPLE_RATE,
) -> tuple[float, float, int]:
    """Measure pre-emphasized voiced spectral centroid (Hz), ``[3.4..5.6 kHz] / [0.5..3.2 kHz]`` energy ratio, and voiced frames."""
    arr = np.asarray(samples, dtype=np.float32).reshape(-1)
    n_voiced = int(np.count_nonzero(f0_track.voiced))
    if arr.size < 512 or sr <= 0:
        return 1900.0, 0.08, n_voiced

    pre = np.empty(arr.size, dtype=np.float64)
    pre[0] = float(arr[0])
    pre[1:] = arr[1:].astype(np.float64) - 0.97 * arr[:-1].astype(np.float64)
    wins = np.lib.stride_tricks.sliding_window_view(pre, 512)[::WAV2VEC2_HOP_SAMPLES]
    nf = min(int(wins.shape[0]), int(f0_track.voiced.size))
    if nf <= 0:
        return 1900.0, 0.08, n_voiced

    pk_rms = float(np.max(f0_track.rms[:nf])) if nf > 0 else 0.0
    vm = f0_track.voiced[:nf] & (f0_track.rms[:nf] >= 0.35 * (pk_rms + 1e-6))
    if int(np.count_nonzero(vm)) < 2:
        vm = f0_track.voiced[:nf]
    vw = wins[:nf][vm] if np.any(vm) else wins[:nf]

    sp = np.mean(np.abs(np.fft.rfft(vw * _HANN_512_F64, n=512, axis=1)) ** 2, axis=0)
    freqs = _FREQS_512 if sr == SAMPLE_RATE else np.fft.rfftfreq(512, 1.0 / float(sr))
    m_band = (freqs >= 300.0) & (freqs <= 5400.0)
    cent = float(np.sum(freqs[m_band] * sp[m_band]) / (float(np.sum(sp[m_band])) + 1e-12))
    e_hi = float(np.sum(sp[(freqs >= 3400.0) & (freqs <= 5600.0)]))
    e_lo = float(np.sum(sp[(freqs >= 500.0) & (freqs < 3200.0)])) + 1e-12
    return cent, float(e_hi / e_lo), n_voiced


def warp_cepstral_formant_envelope_16k(
    samples: np.ndarray,
    factor: float,
    sr: int = SAMPLE_RATE,
) -> np.ndarray:
    """Piecewise-linear STFT cepstral-liftered formant envelope warp preserving F0, phase, and duration."""
    arr = np.asarray(samples, dtype=np.float32).reshape(-1)
    n_samples = int(arr.size)
    if sr <= 0 or n_samples < 1024 or not math.isfinite(factor) or abs(float(factor) - 1.0) < 0.015:
        return arr

    vtln_alpha = 1.0 / float(np.clip(factor, 0.75, 1.38))
    n_fft = 512
    hop = 128
    pad_x = np.pad(arr.astype(np.float64), (n_fft // 2, n_fft // 2))
    n_frames = 1 + (pad_x.size - n_fft) // hop
    frames = np.lib.stride_tricks.sliding_window_view(pad_x, n_fft)[::hop][:n_frames] * _HANN_512_F64
    stft_x = np.fft.rfft(frames, axis=1)
    mag = np.abs(stft_x) + 1e-10

    cep = np.fft.irfft(np.log(mag), n=n_fft, axis=1)
    env_orig = np.fft.rfft(cep * _CEP_LIFTER_512, n=n_fft, axis=1).real

    w0 = 0.85
    src_f = np.where(
        _NORM_BINS_257 <= w0,
        vtln_alpha * _NORM_BINS_257,
        vtln_alpha * w0 + (1.0 - vtln_alpha * w0) * (_NORM_BINS_257 - w0) / (1.0 - w0),
    )
    env_warped = np.vstack([np.interp(src_f, _NORM_BINS_257, row) for row in env_orig])
    stft_out = stft_x * np.exp(np.clip(env_warped - env_orig, -1.5, 1.5))

    ir_out = np.fft.irfft(stft_out, n=n_fft, axis=1) * _HANN_512_F64
    len_out = (n_frames - 1) * hop + n_fft
    y_acc = np.zeros(len_out, dtype=np.float64)
    w_acc = np.zeros(len_out, dtype=np.float64)
    for mi in range(n_frames):
        s = mi * hop
        y_acc[s : s + n_fft] += ir_out[mi]
        w_acc[s : s + n_fft] += _HANN_512_SQ_F64
    y_final = (y_acc / np.maximum(w_acc, 1e-8))[n_fft // 2 : n_fft // 2 + n_samples]
    return np.clip(y_final, -0.98, 0.98).astype(np.float32)


def normalize_child_acoustic_2d_16k(
    samples: np.ndarray,
    f0_track: UtteranceF0Track,
    sr: int = SAMPLE_RATE,
) -> tuple[np.ndarray, float]:
    """Two-dimensional target-blind child F0 & formant normalization for Wav2Vec2 inference.

    1. High F0 (``ref_f0_hz >= 255 Hz``): applies phase-coherent ``normalize_child_vtln_16k``
       scaling both harmonics and upward-shifted child formants jointly toward ``232 Hz``.
    2. Upward-shifted child formants at low/moderate pitch (``ref_f0_hz < 255 Hz``, e.g. ``hỏi/huyền/nặng``,
       with voiced spectral centroid ``>= 2415 Hz`` or upper-formant ratio ``>= 0.40``): normalizes
       the cepstral formant envelope toward the adult vocal-tract locus without altering F0 or duration.
    """
    arr = np.asarray(samples, dtype=np.float32).reshape(-1)
    ref_f0 = float(f0_track.ref_f0_hz)
    warped, time_scale = normalize_child_vtln_16k(arr, ref_f0, sr)
    if sr <= 0 or arr.size < 1024 or time_scale != 1.0 or not math.isfinite(ref_f0) or _is_pure_single_tone(arr, sr):
        return warped, time_scale

    cent_in, hr_in, n_voiced = _measure_voiced_upper_formant_metrics_16k(arr, f0_track, sr)
    if (
        n_voiced >= 5
        and cent_in >= CHILD_FORMANT_CENTROID_THRESHOLD_HZ
        and hr_in >= CHILD_FORMANT_UPPER_RATIO_MIN
    ):
        est_scale = max(cent_in / 2060.0, 1.0 + 0.40 * max(0.0, hr_in - 0.28))
        inv_factor = float(np.clip(1.0 / est_scale, 0.82, 0.95))
        return warp_cepstral_formant_envelope_16k(arr, inv_factor, sr), 1.0
    return warped, time_scale


@dataclass
class UnitScore:
    expected: str
    heard: str
    gop: float
    margin: float
    ok: bool

    def to_dict(self) -> dict[str, Any]:
        return {
            "expected": self.expected,
            "heard": self.heard,
            "gop": round(float(self.gop), 4),
            "margin": round(float(self.margin), 4),
            "ok": bool(self.ok),
        }


@dataclass
class SyllableScore:
    text: str
    initial: UnitScore
    rime: UnitScore
    tone: UnitScore
    verdict: Literal["CORRECT", "CONFUSED", "UNCLEAR"]
    hint: str
    start_ms: float = 0.0
    end_ms: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "text": self.text,
            "initial": self.initial.to_dict(),
            "rime": self.rime.to_dict(),
            "tone": self.tone.to_dict(),
            "verdict": self.verdict,
            "hint": self.hint,
            "startMs": round(float(self.start_ms), 1),
            "endMs": round(float(self.end_ms), 1),
        }


@dataclass(frozen=True)
class PronunciationThresholds:
    """Calibrated GOP & log-likelihood-ratio decision thresholds."""

    initial_margin_min: float = 0.35
    sx_margin_min: float = 0.35
    initial_confused_max: float = -0.10
    initial_gop_min: float = -2.20

    rime_margin_min: float = 0.35
    coda_deletion_margin_min: float = 0.55
    coda_substitution_margin_min: float = 0.35
    rime_confused_max: float = -0.10
    rime_gop_min: float = -2.40
    coda_presence_min: float = -2.10

    tone_margin_min: float = 0.25
    tone_confused_max: float = -0.05
    tone_gop_min: float = -1.65

    unclear_gop_floor: float = -5.50
    ethnic_coda_prior_boost: float = 0.20
    ethnic_tone_prior_boost: float = 0.15
    calibrated: bool = False

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "PronunciationThresholds":
        kwargs: dict[str, Any] = {}
        for k in cls.__dataclass_fields__:
            if k in data:
                val = data[k]
                kwargs[k] = bool(val) if k == "calibrated" else float(val)
        if "rime_margin_min" in data:
            r_base = float(data["rime_margin_min"])
            kwargs.setdefault("coda_deletion_margin_min", r_base)
            kwargs.setdefault("coda_substitution_margin_min", r_base)
        if "initial_margin_min" in data:
            kwargs.setdefault("sx_margin_min", float(data["initial_margin_min"]))
        return cls(**kwargs)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _compute_dc_and_frame_rms_16k(
    samples: np.ndarray,
    sr: int = SAMPLE_RATE,
) -> tuple[np.ndarray, np.ndarray]:
    """Single-pass DC-offset removal and 15 ms / 10 ms sliding-window RMS scan."""
    x = np.asarray(samples, dtype=np.float32).reshape(-1)
    if x.size == 0:
        return x, np.empty(0, dtype=np.float32)
    x0 = (x - float(np.mean(x, dtype=np.float64))).astype(np.float32, copy=False)
    win = int(0.015 * sr)
    hop = int(0.010 * sr)
    if sr <= 0 or x0.size <= win:
        return x0, np.empty(0, dtype=np.float32)
    frames = np.lib.stride_tricks.sliding_window_view(x0, win)[::hop]
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    return x0, rms


def _measure_browser_mic_guard_metrics_16k(
    x0: np.ndarray,
    sr: int = SAMPLE_RATE,
    *,
    _precomputed_rms: np.ndarray | None = None,
) -> tuple[float, float, float, float, bool]:
    """Measure ``(lf_ratio, hum_f0, p95_rms, floor_rms, has_click_transient)`` on DC-removed mono PCM ``x0``."""
    win = int(0.015 * sr)
    hop = int(0.010 * sr)
    if x0.size <= win or sr <= 0:
        val = float(np.sqrt(np.mean(x0 * x0))) if x0.size else 0.0
        return 0.0, 0.0, val, val, False

    if _precomputed_rms is not None:
        rms = _precomputed_rms
    else:
        frames = np.lib.stride_tricks.sliding_window_view(x0, win)[::hop]
        rms = np.sqrt(np.mean(frames * frames, axis=1))
    if rms.size == 0:
        return 0.0, 0.0, 0.0, 0.0, False
    raw_p95 = float(np.percentile(rms, 95))
    p99_rms = float(np.percentile(rms, 99))
    p05_rms = float(np.percentile(rms, 5))
    lead_med = float(np.median(rms[:4]))
    tail_med = float(np.median(rms[-4:]))
    floor_rms = min(p05_rms, min(lead_med, tail_med))
    # Guard ultra-short single words inside >= 2s silent buffers where <5% of frames carry speech
    p95_rms = max(raw_p95, 0.55 * p99_rms)

    # Detect isolated < 8 ms button-tap / mic-pop click transients (0/94 clean val_eval, 0/432 clean val.jsonl)
    has_click_transient = False
    abs_x = np.abs(x0)
    g_peak = float(np.max(abs_x)) if abs_x.size else 0.0
    g_crest = g_peak / max(p95_rms, 1e-6)
    if g_peak >= 0.55 and g_crest > 8.5 and x0.size >= int(0.080 * sr):
        w5 = max(8, int(0.005 * sr))
        h25 = max(4, int(0.0025 * sr))
        max_click_span = max(8, int(0.008 * sr))
        w_iso = int(0.024 * sr)
        f5 = np.lib.stride_tricks.sliding_window_view(abs_x, w5)[::h25]
        f5_pk = np.max(f5, axis=1)
        f5_rms = np.sqrt(np.mean(f5 * f5, axis=1))
        for ci_raw in np.flatnonzero(f5_pk >= 0.55):
            ci = int(ci_raw)
            s60 = max(0, ci - 12)
            e60 = min(f5_rms.size, ci + 13)
            med_rms = float(np.median(f5_rms[s60:e60]))
            if float(f5_pk[ci]) / max(med_rms, 1e-6) <= 11.0:
                continue
            c_start = ci * h25
            pk_pos = c_start + int(np.argmax(abs_x[c_start : c_start + w5]))
            pk_val = float(abs_x[pk_pos])
            seg = abs_x[max(0, pk_pos - w_iso) : min(x0.size, pk_pos + w_iso + 1)]
            hi = np.flatnonzero(seg >= max(0.18, 0.25 * pk_val))
            span = int(hi[-1] - hi[0] + 1) if hi.size else 0
            if span < max_click_span:
                has_click_transient = True
                break

    lf_ratio = 0.0
    hum_f0 = 0.0
    if x0.size >= 512:
        n_fft = _next_fast_fft_len(max(8192, x0.size))
        spec = np.fft.rfft(x0, n=n_fft)
        psd = spec.real.astype(np.float64) ** 2 + spec.imag.astype(np.float64) ** 2
        e_total = float(np.sum(psd[1:]))
        if e_total > 1e-18:
            freqs = np.fft.rfftfreq(n_fft, 1.0 / float(sr))
            lf_ratio = float(np.sum(psd[(freqs > 0.0) & (freqs < 62.0)])) / e_total

            # Hann-windowed spectrum eliminates bin scalloping for narrowband (<= 2 Hz) 1x / 3x SMPS hum lines
            xw = x0 * np.hanning(x0.size).astype(np.float32)
            spec_w = np.fft.rfft(xw, n=n_fft)
            psd_w = spec_w.real.astype(np.float64) ** 2 + spec_w.imag.astype(np.float64) ** 2
            e_tot_w = float(np.sum(psd_w[1:]))
            if e_tot_w > 1e-18:
                mid = x0.size // 2
                nh = _next_fast_fft_len(max(16384, mid))
                freqs_h: np.ndarray | None = None
                psd_h1: np.ndarray | None = None
                psd_h2: np.ndarray | None = None
                best_prominence = 0.0
                for f_mains in (50.0, 60.0):
                    for mult in (1.0, 3.0):
                        fc = f_mains * mult
                        pk_mask = (freqs >= fc - 1.1) & (freqs <= fc + 1.1)
                        nb_mask = ((freqs >= fc - 18.0) & (freqs <= fc - 4.0)) | (
                            (freqs >= fc + 4.0) & (freqs <= fc + 18.0)
                        )
                        if not np.any(pk_mask) or not np.any(nb_mask):
                            continue
                        peak_val = float(np.max(psd_w[pk_mask]))
                        med_nb = float(np.median(psd_w[nb_mask])) + 1e-18
                        if peak_val > 35.0 * med_nb and (peak_val / e_tot_w) >= 0.003:
                            if mid >= 256:
                                if freqs_h is None or psd_h1 is None or psd_h2 is None:
                                    freqs_h = np.fft.rfftfreq(nh, 1.0 / float(sr))
                                    sp1 = np.fft.rfft(x0[:mid] * np.hanning(mid).astype(np.float32), n=nh)
                                    sp2 = np.fft.rfft(x0[mid:] * np.hanning(x0.size - mid).astype(np.float32), n=nh)
                                    psd_h1 = sp1.real.astype(np.float64) ** 2 + sp1.imag.astype(np.float64) ** 2
                                    psd_h2 = sp2.real.astype(np.float64) ** 2 + sp2.imag.astype(np.float64) ** 2
                                h_pk = (freqs_h >= fc - 1.5) & (freqs_h <= fc + 1.5)
                                h_nb = ((freqs_h >= fc - 18.0) & (freqs_h <= fc - 4.0)) | (
                                    (freqs_h >= fc + 4.0) & (freqs_h <= fc + 18.0)
                                )
                                hb = np.flatnonzero(h_pk)
                                if hb.size == 0 or not np.any(h_nb):
                                    continue
                                b1 = int(hb[int(np.argmax(psd_h1[hb]))])
                                b2 = int(hb[int(np.argmax(psd_h2[hb]))])
                                pr1 = float(psd_h1[b1]) / (float(np.median(psd_h1[h_nb])) + 1e-18)
                                pr2 = float(psd_h2[b2]) / (float(np.median(psd_h2[h_nb])) + 1e-18)
                                if abs(float(freqs_h[b1]) - float(freqs_h[b2])) > 1.5 or min(pr1, pr2) < 12.0:
                                    continue
                            prom = peak_val / med_nb
                            if prom > best_prominence:
                                best_prominence = prom
                                hum_f0 = f_mains
    return lf_ratio, hum_f0, p95_rms, floor_rms, has_click_transient


def _despike_transient_clicks_16k(
    x0: np.ndarray,
    sr: int = SAMPLE_RATE,
    *,
    p95_rms: float = 0.05,
) -> np.ndarray:
    """Attenuate isolated ``< 8 ms`` button-tap / mic-pop click impulses via local raised-cosine median envelope."""
    n = int(x0.size)
    if n < int(0.080 * sr) or sr <= 0:
        return x0
    y = x0.astype(np.float32, copy=True)
    w5 = max(8, int(0.005 * sr))
    h25 = max(4, int(0.0025 * sr))
    max_span = max(8, int(0.008 * sr))
    w_iso = int(0.024 * sr)
    flank_in = int(0.006 * sr)
    flank_out = int(0.030 * sr)
    half_core = max(8, int(0.004 * sr))
    taper = max(4, int(0.0025 * sr))
    min_pk = max(0.20, 4.5 * float(p95_rms))

    for _ in range(6):
        abs_y = np.abs(y)
        if float(np.max(abs_y)) < min_pk:
            break
        f5 = np.lib.stride_tricks.sliding_window_view(abs_y, w5)[::h25]
        f5_pk = np.max(f5, axis=1)
        f5_rms = np.sqrt(np.mean(f5 * f5, axis=1))
        cand_idx = np.flatnonzero(f5_pk >= min_pk)
        if cand_idx.size == 0:
            break
        order = cand_idx[np.argsort(f5_pk[cand_idx])[::-1]]
        fixed_one = False
        for ci_raw in order:
            ci = int(ci_raw)
            s60 = max(0, ci - 12)
            e60 = min(f5_rms.size, ci + 13)
            med_rms = float(np.median(f5_rms[s60:e60]))
            if float(f5_pk[ci]) / max(med_rms, 1e-6) <= 11.0:
                continue
            c_start = ci * h25
            pk_pos = c_start + int(np.argmax(abs_y[c_start : c_start + w5]))
            pk_val = float(abs_y[pk_pos])
            seg_s = max(0, pk_pos - w_iso)
            seg_e = min(n, pk_pos + w_iso + 1)
            hi = np.flatnonzero(abs_y[seg_s:seg_e] >= max(0.16, 0.25 * pk_val))
            span = int(hi[-1] - hi[0] + 1) if hi.size else 0
            if span >= max_span:
                continue

            l_flank = abs_y[max(0, pk_pos - flank_out) : max(0, pk_pos - flank_in)]
            r_flank = abs_y[min(n, pk_pos + flank_in) : min(n, pk_pos + flank_out)]
            if l_flank.size + r_flank.size > 0:
                target_env = float(np.median(np.concatenate([l_flank, r_flank]))) * 1.4826
            else:
                target_env = med_rms

            c0 = max(0, pk_pos - half_core)
            c1 = min(n, pk_pos + half_core + 1)
            if hi.size:
                c0 = min(c0, seg_s + int(hi[0]))
                c1 = max(c1, seg_s + int(hi[-1]) + 1)

            g_min = min(1.0, target_env / max(pk_val, 1e-6))
            w_s = max(0, c0 - taper)
            w_e = min(n, c1 + taper)
            win_w = np.ones(w_e - w_s, dtype=np.float32)
            l_len = c0 - w_s
            if l_len > 0:
                k = np.arange(l_len, dtype=np.float32)
                win_w[:l_len] = 0.5 * (1.0 - np.cos(np.pi * (k + 1.0) / float(l_len + 1)))
            r_len = w_e - c1
            if r_len > 0:
                k = np.arange(r_len, dtype=np.float32)
                win_w[w_e - w_s - r_len :] = 0.5 * (1.0 + np.cos(np.pi * (k + 1.0) / float(r_len + 1)))
            y[w_s:w_e] *= 1.0 - (1.0 - np.float32(g_min)) * win_w
            fixed_one = True
            break
        if not fixed_one:
            break
    return y


def _apply_zero_phase_hpf_and_hum_notch_16k(
    x0: np.ndarray,
    sr: int = SAMPLE_RATE,
    hum_f0: float = 0.0,
    *,
    apply_hpf: bool = True,
) -> np.ndarray:
    """Zero-phase 4th-order Butterworth HPF at ``fc = 62 Hz`` + ``1..5 * f_mains`` stationary hum comb notch."""
    n = int(x0.size)
    if n == 0 or sr <= 0:
        return x0
    if not apply_hpf and hum_f0 <= 0.0:
        return x0

    work = x0.astype(np.float64, copy=True)
    stationary_harmonics: list[int] = []
    has_quiet_bg = False
    bg_mask = np.zeros(n, dtype=bool)
    if hum_f0 > 0.0:
        if n >= 512:
            win = int(0.020 * sr)
            hop = int(0.010 * sr)
            if n > win * 4:
                fr = np.lib.stride_tricks.sliding_window_view(work, win)[::hop]
                fr_rms = np.sqrt(np.mean(fr * fr, axis=1))
                p08 = float(np.percentile(fr_rms, 8))
                q45 = float(np.percentile(fr_rms, 45))
                bg_thr = min(q45, max(1.85 * p08, p08 + 0.0015))
                if float(np.max(fr_rms)) > 2.2 * max(bg_thr, 1e-6):
                    for fi in np.flatnonzero(fr_rms <= bg_thr):
                        bg_mask[int(fi) * hop : min(n, int(fi) * hop + win)] = True
                    has_quiet_bg = int(np.count_nonzero(bg_mask)) >= max(64, int(0.06 * n))

            if has_quiet_bg:
                bg_idx = np.flatnonzero(bg_mask)
                b_mid = bg_idx.size // 2
                b1_idx = bg_idx[:b_mid]
                b2_idx = bg_idx[b_mid:]
                t_idx = np.arange(n, dtype=np.float64)
                cols: list[np.ndarray] = []
                full_cols: list[np.ndarray] = []
                for harmonic in (1, 2, 3, 4, 5):
                    fc = float(hum_f0) * float(harmonic)
                    if fc >= 0.5 * float(sr):
                        break
                    w_rad = 2.0 * np.pi * fc / float(sr)
                    if b1_idx.size >= 16 and b2_idx.size >= 16:
                        c1, _, _, _ = np.linalg.lstsq(
                            np.column_stack([np.cos(w_rad * b1_idx), np.sin(w_rad * b1_idx)]),
                            work[b1_idx],
                            rcond=None,
                        )
                        c2, _, _, _ = np.linalg.lstsq(
                            np.column_stack([np.cos(w_rad * b2_idx), np.sin(w_rad * b2_idx)]),
                            work[b2_idx],
                            rcond=None,
                        )
                        a1 = float(np.hypot(c1[0], c1[1]))
                        a2 = float(np.hypot(c2[0], c2[1]))
                        diff_a = float(np.hypot(c1[0] - c2[0], c1[1] - c2[1]))
                        if min(a1, a2) < 0.0008 or diff_a > 0.45 * max(a1, a2):
                            continue
                    stationary_harmonics.append(harmonic)
                    cols.append(np.cos(w_rad * bg_idx))
                    cols.append(np.sin(w_rad * bg_idx))
                    full_cols.append(np.cos(w_rad * t_idx))
                    full_cols.append(np.sin(w_rad * t_idx))
                if cols:
                    coef, _, _, _ = np.linalg.lstsq(np.column_stack(cols), work[bg_idx], rcond=None)
                    work -= np.column_stack(full_cols) @ coef
            else:
                mid = n // 2
                nh = _next_fast_fft_len(max(16384, mid))
                fh = np.fft.rfftfreq(nh, 1.0 / float(sr))
                sp1 = np.fft.rfft(work[:mid] * np.hanning(mid), n=nh)
                sp2 = np.fft.rfft(work[mid:] * np.hanning(n - mid), n=nh)
                p1 = sp1.real * sp1.real + sp1.imag * sp1.imag
                p2 = sp2.real * sp2.real + sp2.imag * sp2.imag
                for harmonic in (1, 2, 3, 4, 5):
                    fc = float(hum_f0) * float(harmonic)
                    if fc >= 0.5 * float(sr):
                        break
                    hpkm = (fh >= fc - 1.6) & (fh <= fc + 1.6)
                    hnbm = ((fh >= fc - 18.0) & (fh <= fc - 4.0)) | ((fh >= fc + 4.0) & (fh <= fc + 18.0))
                    hb = np.flatnonzero(hpkm)
                    if hb.size == 0 or not np.any(hnbm):
                        continue
                    b1 = int(hb[int(np.argmax(p1[hb]))])
                    b2 = int(hb[int(np.argmax(p2[hb]))])
                    pr1 = float(p1[b1]) / (float(np.median(p1[hnbm])) + 1e-18)
                    pr2 = float(p2[b2]) / (float(np.median(p2[hnbm])) + 1e-18)
                    if harmonic in (1, 2) or (abs(float(fh[b1]) - float(fh[b2])) <= 1.5 and min(pr1, pr2) >= 10.0):
                        stationary_harmonics.append(harmonic)
        else:
            stationary_harmonics = [k for k in (1, 2, 3, 4, 5) if float(hum_f0) * k < 0.5 * float(sr)]

    n_fft = _next_fast_fft_len(max(4096, n + int(0.25 * sr)))
    spec = np.fft.rfft(work, n=n_fft)
    freqs = np.fft.rfftfreq(n_fft, 1.0 / float(sr))

    h = np.ones_like(freqs, dtype=np.float64)
    any_filter = False
    if apply_hpf:
        h[0] = 0.0
        pos = freqs > 0.0
        h[pos] = 1.0 / np.sqrt(1.0 + (62.0 / freqs[pos]) ** 8)
        any_filter = True
    if hum_f0 > 0.0:
        # Check residual hum strictly on speech-free background frames when available so 200/250 Hz speaker F0 is never notched
        if has_quiet_bg:
            bg_sig = np.where(bg_mask, work, 0.0)
            sp_check = np.fft.rfft(bg_sig, n=n_fft)
            psd_rem = sp_check.real * sp_check.real + sp_check.imag * sp_check.imag
        else:
            psd_rem = spec.real * spec.real + spec.imag * spec.imag
        half_bw = 1.8
        for harmonic in (stationary_harmonics or [1, 2, 3, 4, 5]):
            f_center = float(hum_f0) * float(harmonic)
            if f_center >= 0.5 * float(sr):
                break
            pkm = (freqs >= f_center - 1.8) & (freqs <= f_center + 1.8)
            nbm = ((freqs >= f_center - 18.0) & (freqs <= f_center - 4.0)) | (
                (freqs >= f_center + 4.0) & (freqs <= f_center + 18.0)
            )
            if (not has_quiet_bg and harmonic in (1, 2)) or (
                np.any(pkm)
                and np.any(nbm)
                and float(np.max(psd_rem[pkm])) > 18.0 * (float(np.median(psd_rem[nbm])) + 1e-18)
            ):
                dist = np.abs(freqs - f_center)
                h *= 1.0 - np.exp(-0.6931471805599453 * ((dist / half_bw) ** 4))
                any_filter = True

    if not any_filter:
        return work.astype(np.float32, copy=False)
    y = np.fft.irfft(spec * h, n=n_fft)[:n]
    return y.astype(np.float32, copy=False)


def _apply_stationary_wiener_noise_gate_16k(
    x: np.ndarray,
    sr: int = SAMPLE_RATE,
) -> np.ndarray:
    """Conservative stationary noise-floor Wiener spectral gate (``256`` Hann, ``128`` hop, ``< 4200 Hz`` only).

    Estimates stationary noise PSD ``P_n(f)`` strictly from the lowest-energy ``10%`` frames and bounds
    gain inside ``[0.35, 1.0]``, keeping ``G(f) == 1.0`` for ``f >= 4200 Hz`` so ``s/x`` sibilants and
    ``-t/-c`` release bursts remain untouched while preserving voiced ``< 700 Hz`` pitch harmonics.
    """
    n = int(x.size)
    n_win = 256
    hop = 128
    if n < n_win or sr <= 0:
        return x
    pad = n_win
    rem = (n + 2 * pad - n_win) % hop
    r_pad = pad + (hop - rem if rem else 0)
    x_pad = np.pad(x, (pad, r_pad), mode="reflect")
    w_per = 0.5 - 0.5 * np.cos(2.0 * np.pi * np.arange(n_win, dtype=np.float64) / float(n_win))
    w_root = np.sqrt(w_per)
    frames = np.lib.stride_tricks.sliding_window_view(x_pad, n_win)[::hop]
    F = int(frames.shape[0])
    spec = np.fft.rfft(frames.astype(np.float64) * w_root[None, :], axis=1)
    p_y = spec.real * spec.real + spec.imag * spec.imag
    freqs = np.fft.rfftfreq(n_win, 1.0 / float(sr))
    keep_mask = (freqs < 700.0) | (freqs >= 4200.0)

    f_inner_s = min(F - 1, pad // hop)
    f_inner_e = max(f_inner_s + 1, F - (r_pad // hop))
    p_inner = p_y[f_inner_s:f_inner_e] if (f_inner_e - f_inner_s) >= 4 else p_y
    frame_e_inner = np.sum(p_inner[:, 1:], axis=1)
    n_noise = max(1, int(math.ceil(0.10 * p_inner.shape[0])))
    noise_idx = np.argpartition(frame_e_inner, min(p_inner.shape[0] - 1, n_noise - 1))[:n_noise]
    e_ref = float(np.mean(frame_e_inner[noise_idx]))
    bg_pool = p_inner[frame_e_inner <= max(e_ref * 2.2, 1e-12)]
    p_n = np.maximum(
        np.mean(bg_pool, axis=0) if bg_pool.shape[0] >= n_noise else np.mean(p_inner[noise_idx], axis=0),
        1e-12,
    )

    p_f_sm = p_y.copy()
    p_f_sm[:, 1:-1] = 0.25 * p_y[:, :-2] + 0.50 * p_y[:, 1:-1] + 0.25 * p_y[:, 2:]

    g = np.ones_like(p_y)
    prev_post = np.zeros(p_y.shape[1], dtype=np.float64)
    for t in range(F):
        gamma_inst = np.maximum(p_f_sm[t] / p_n - 1.35, 0.0)
        xi = np.maximum(0.88 * prev_post + 0.12 * gamma_inst, 0.55 * np.maximum(p_f_sm[t] / p_n - 2.2, 0.0))
        gt = np.clip(xi / (1.0 + xi), 0.35, 1.0)
        gt[keep_mask] = 1.0
        g[t] = gt
        prev_post = (gt * gt) * p_y[t] / p_n

    rec_frames = np.fft.irfft(spec * g, n=n_win, axis=1) * w_root[None, :]
    out = np.zeros(x_pad.size, dtype=np.float64)
    for i in range(F):
        s = i * hop
        out[s : s + n_win] += rec_frames[i]
    return out[pad : pad + n].astype(np.float32, copy=False)


def _apply_quiet_child_gain_16k(trimmed: np.ndarray, sr: int = SAMPLE_RATE) -> np.ndarray:
    """Apply clean linear gain ``min(6.0, 0.12 / trimmed_p95_rms, 0.92 / peak)`` on quiet trimmed speech."""
    if trimmed.size == 0 or sr <= 0:
        return trimmed
    win = int(0.015 * sr)
    hop = int(0.010 * sr)
    if trimmed.size > win:
        tr_frames = np.lib.stride_tricks.sliding_window_view(trimmed, win)[::hop]
        tr_rms = np.sqrt(np.mean(tr_frames * tr_frames, axis=1))
        trimmed_p95_rms = float(np.percentile(tr_rms, 95)) if tr_rms.size else 0.0
    else:
        trimmed_p95_rms = float(np.sqrt(np.mean(trimmed * trimmed)))
    if 0.002 <= trimmed_p95_rms < 0.048:
        peak = float(np.max(np.abs(trimmed)))
        gain = min(6.0, 0.12 / trimmed_p95_rms, 0.92 / max(peak, 1e-6))
        if gain > 1.0:
            return (trimmed * np.float32(gain)).astype(np.float32, copy=False)
    return trimmed


def trim_silence_16k(
    samples: np.ndarray,
    sr: int = SAMPLE_RATE,
    pre_pad_ms: float = 130.0,
    post_pad_ms: float = 105.0,
    *,
    adaptive_noise_floor: bool = False,
    _precomputed_x0: np.ndarray | None = None,
    _precomputed_rms: np.ndarray | None = None,
) -> tuple[np.ndarray, int]:
    """Trim leading/trailing silence while removing DC offset, ignoring clicks, and protecting s-/x- onsets & codas."""
    if _precomputed_x0 is not None:
        x = _precomputed_x0
        if x.size == 0:
            return x, 0
    else:
        x = np.asarray(samples, dtype=np.float32).reshape(-1)
        if x.size == 0:
            return x, 0
        x = (x - float(np.mean(x, dtype=np.float64))).astype(np.float32, copy=False)
    if sr <= 0 or x.size < int(0.20 * sr):
        return x, 0

    win = int(0.015 * sr)  # 15 ms
    hop = int(0.010 * sr)  # 10 ms
    if x.size <= win:
        return x, 0

    if _precomputed_rms is not None:
        rms = _precomputed_rms
    else:
        frames = np.lib.stride_tricks.sliding_window_view(x, win)[::hop]
        rms = np.sqrt(np.mean(frames * frames, axis=1))
    p95_rms = float(np.percentile(rms, 95)) if rms.size else 0.0
    if not adaptive_noise_floor:
        if p95_rms < 0.002:
            return x, 0
        thr = max(0.006, 0.085 * p95_rms)
    else:
        p05_rms = float(np.percentile(rms, 5)) if rms.size else 0.0
        p99_rms = float(np.percentile(rms, 99)) if rms.size else 0.0
        floor_rms = min(p05_rms, min(float(np.median(rms[:4])), float(np.median(rms[-4:])))) if rms.size else 0.0
        eff_p95 = max(p95_rms, 0.55 * p99_rms)
        if eff_p95 < 0.0015:
            return x, 0
        thr = max(
            0.0018 if eff_p95 < 0.042 else 0.006,
            1.95 * floor_rms if (floor_rms >= 0.0045 and eff_p95 >= 2.25 * floor_rms) else 0.0,
            floor_rms + 0.085 * max(0.0, eff_p95 - floor_rms),
        )
    active_mask = rms >= thr
    # Require >= 3 contiguous active frames (>= 35 ms) so transient button/mic clicks don't blind trimming
    if active_mask.size >= 3:
        sustained = active_mask[:-2] & active_mask[1:-1] & active_mask[2:]
        sustained_idx = np.flatnonzero(sustained)
    else:
        sustained_idx = np.empty(0, dtype=np.int64)

    if sustained_idx.size > 0:
        first_frame = int(sustained_idx[0])
        last_frame = int(sustained_idx[-1]) + 2
    else:
        active = np.flatnonzero(active_mask)
        if active.size == 0:
            return x, 0
        first_frame = int(active[0])
        last_frame = int(active[-1])

    first_sample = first_frame * hop
    last_sample = min(x.size, last_frame * hop + win)
    pre = int(round((pre_pad_ms / 1000.0) * sr))
    post = int(round((post_pad_ms / 1000.0) * sr))

    s_idx = max(0, first_sample - pre)
    e_idx = min(x.size, last_sample + post)
    min_len = int(0.28 * sr)
    if e_idx - s_idx < min_len:
        center = (s_idx + e_idx) // 2
        s_idx = max(0, center - min_len // 2)
        e_idx = min(x.size, s_idx + min_len)
        if e_idx - s_idx < min_len:
            s_idx = max(0, e_idx - min_len)
    return x[s_idx:e_idx], s_idx


def _has_stationary_noise_floor_16k(floor_rms: float, p95_rms: float) -> bool:
    """True when lowest-energy frames represent a stationary background noise floor below speech."""
    return floor_rms >= 0.0045 and p95_rms >= 2.1 * floor_rms


def _should_apply_stationary_wiener_16k(filtered: np.ndarray, sr: int = SAMPLE_RATE) -> bool:
    """Re-verify stationary noise floor on post-HPF/notch audio so notched mains hum never triggers Wiener."""
    win = int(0.015 * sr)
    hop = int(0.010 * sr)
    if sr <= 0 or filtered.size <= win:
        return False
    frames = np.lib.stride_tricks.sliding_window_view(filtered, win)[::hop]
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    if rms.size == 0:
        return False
    flt_p95 = max(float(np.percentile(rms, 95)), 0.55 * float(np.percentile(rms, 99)))
    flt_floor = min(
        float(np.percentile(rms, 5)),
        min(float(np.median(rms[:4])), float(np.median(rms[-4:]))),
    )
    return _has_stationary_noise_floor_16k(flt_floor, flt_p95)


def _post_notch_lf_ratio_16k(x: np.ndarray, sr: int = SAMPLE_RATE) -> float:
    """Measure residual ``< 62 Hz`` energy fraction after ``50/60 Hz`` mains hum cancellation."""
    if sr <= 0 or x.size < 512:
        return 0.0
    n_fft = _next_fast_fft_len(max(4096, x.size))
    spec = np.fft.rfft(x, n=n_fft)
    psd = spec.real.astype(np.float64) ** 2 + spec.imag.astype(np.float64) ** 2
    e_tot = float(np.sum(psd[1:]))
    if e_tot <= 1e-18:
        return 0.0
    freqs = np.fft.rfftfreq(n_fft, 1.0 / float(sr))
    return float(np.sum(psd[(freqs > 0.0) & (freqs < 62.0)])) / e_tot


REVERB_GUARD_MIN_RT60_MS = 240.0


def _estimate_reverb_rt60_ms_16k(
    x0: np.ndarray,
    sr: int = SAMPLE_RATE,
    *,
    _precomputed_rms: np.ndarray | None = None,
) -> float:
    """Estimate classroom reverberation ``RT60`` (ms) when ``>= 240 ms``, or ``0.0`` on dry/noisy speech.

    Combines a fast ``5 µs`` post-offset energy pre-filter, dual-band (``260–1100 Hz`` + ``1100–3500 Hz``)
    post-speech / inter-syllable log-linear Schroeder decay regression (``R^2 >= 0.82``), a multi-offset
    dry-room open-vowel veto, and high-quefrency (``16.5–58 ms``) room-channel mean-log-PSD cepstral
    confirmation (``0/94`` clean ``val_eval``, ``0/432`` clean ``val.jsonl``).
    """
    if sr <= 0 or x0.size < int(0.36 * sr) or not np.all(np.isfinite(x0)):
        return 0.0
    if _precomputed_rms is not None and _precomputed_rms.size >= 16:
        p95_r = float(np.percentile(_precomputed_rms, 95))
        if p95_r < 0.002:
            return 0.0
        fl_r = min(
            float(np.percentile(_precomputed_rms, 5)),
            float(np.median(_precomputed_rms[:4])),
            float(np.median(_precomputed_rms[-4:])),
        )
        act_r = np.flatnonzero(_precomputed_rms >= 0.14 * p95_r)
        if act_r.size == 0 or (_precomputed_rms.size - int(act_r[-1])) < 8:
            return 0.0
        probe_off = min(10, _precomputed_rms.size - 1 - int(act_r[-1]))
        if probe_off >= 7 and float(_precomputed_rms[int(act_r[-1]) + probe_off]) <= max(2.1 * fl_r, 0.0025 * p95_r):
            return 0.0

    win = 256
    hop = 128
    frames = np.lib.stride_tricks.sliding_window_view(x0, win)[::hop]
    if frames.shape[0] < 32:
        return 0.0
    w = _HANN_256 if (sr == SAMPLE_RATE and _HANN_256.size == win) else np.hanning(win).astype(np.float32)
    sp = np.fft.rfft(frames * w[None, :], n=win, axis=1)
    psd = sp.real.astype(np.float64) ** 2 + sp.imag.astype(np.float64) ** 2
    freqs = _FREQS_256 if (sr == SAMPLE_RATE and _FREQS_256.size == psd.shape[1]) else np.fft.rfftfreq(win, 1.0 / float(sr))
    b_lo = (freqs >= 260.0) & (freqs < 1100.0)
    b_hi = (freqs >= 1100.0) & (freqs <= 3500.0)
    p_hi = np.sum(psd[:, b_hi], axis=1)
    p_band = np.sum(psd[:, b_lo], axis=1) + p_hi
    p_sm = 0.20 * (p_band[:-4] + p_band[1:-3] + p_band[2:-2] + p_band[3:-1] + p_band[4:])
    p_hi_sm = 0.25 * p_hi[1:-3] + 0.50 * p_hi[2:-2] + 0.25 * p_hi[3:-1]
    e_peak = float(np.percentile(p_sm, 96))
    e_floor = min(float(np.percentile(p_sm, 4)), float(np.median(p_sm[:3])), float(np.median(p_sm[-3:])))
    if e_peak <= max(1e-10, 45.0 * e_floor):
        return 0.0

    # Dry-room / short-room veto: any unobstructed post-vowel offset dropping >= 24 dB over 72 ms is < 180 ms RT60
    is_loud = p_sm >= 0.04 * e_peak
    for t_ev in np.flatnonzero(is_loud[:-1] & (~is_loud[1:])):
        te = int(t_ev)
        if te + 14 < p_sm.size and not np.any(is_loud[te + 1 : te + 14]):
            loc_pk = float(np.max(p_sm[max(0, te - 12) : te + 1]))
            if loc_pk >= 0.12 * e_peak:
                e_at_24 = max(p_sm[te + 3] - 1.3 * e_floor, 1e-15)
                e_at_96 = max(p_sm[te + 12] - 1.3 * e_floor, 1e-15)
                if e_at_96 < loc_pk * 2.5e-5 or 10.0 * math.log10(max(e_at_24, 1e-15) / e_at_96) >= 24.0:
                    return 0.0

    active = np.flatnonzero(p_sm >= 0.025 * e_peak)
    if active.size == 0:
        return 0.0

    cand_starts = [int(active[-1]) + 3]
    for idx_g in range(active.size - 1):
        if int(active[idx_g + 1] - active[idx_g]) >= 15:
            cand_starts.append(int(active[idx_g]) + 3)

    best_rt60 = 0.0
    hi_floor = min(float(np.percentile(p_hi_sm, 5)), float(np.median(p_hi_sm[-3:])))
    min_valid = max(2.8 * e_floor, e_peak * 2.5e-5, 1e-11)
    hop_sec = float(hop) / float(sr)
    for idx_c, t_off in enumerate(cand_starts):
        limit_e = p_sm.size if idx_c == 0 else min(p_sm.size, t_off + 20)
        max_tail = min(limit_e, t_off + 28)
        if max_tail - t_off < 10:
            continue
        tail = p_sm[t_off:max_tail] - 1.5 * e_floor
        valid_len = 0
        for k in range(tail.size):
            if idx_c > 0 and p_sm[t_off + k] >= 0.025 * e_peak:
                break
            if tail[k] >= min_valid:
                valid_len = k + 1
            elif k + 1 < tail.size and tail[k + 1] >= min_valid:
                continue
            else:
                break
        if valid_len < 10:
            continue
        hi_tail = p_hi_sm[t_off : t_off + valid_len] - 1.5 * hi_floor
        n_edge = min(4, valid_len // 2)
        if float(np.mean(hi_tail[:n_edge])) <= max(2.8 * hi_floor, float(np.mean(hi_tail[-n_edge:])) * 2.1, 1e-12):
            continue
        y_db = 10.0 * np.log10(np.maximum(tail[:valid_len], 1e-14))
        # Veto short RT60 (< 200 ms) tails that flatten against the floor after an initial steep drop
        if float(y_db[0] - y_db[9]) > 23.0:
            continue
        t_sec = np.arange(valid_len, dtype=np.float64) * hop_sec
        tc = t_sec - float(np.mean(t_sec))
        yc = y_db - float(np.mean(y_db))
        slope = float(np.dot(tc, yc) / (float(np.dot(tc, tc)) + 1e-12))
        drop_db = float(y_db[0] - y_db[-1])
        min_drop = 6.0 if valid_len < 14 else 7.5
        if slope >= -65.0 or drop_db < min_drop:
            continue
        r2 = 1.0 - float(np.sum((yc - slope * tc) ** 2)) / (float(np.dot(yc, yc)) + 1e-12)
        if r2 < (0.86 if valid_len < 14 else 0.82):
            continue
        rt60_cand = (-60.0 / slope) * 1000.0
        if REVERB_GUARD_MIN_RT60_MS <= rt60_cand <= 1200.0:
            best_rt60 = max(best_rt60, rt60_cand)
            break
    if best_rt60 < REVERB_GUARD_MIN_RT60_MS:
        return 0.0

    # Stationary room-channel high-quefrency (16.5..58 ms) mean-log-PSD cepstral confirmation
    n_cwin = 2048
    c_hop = 512
    if x0.size < n_cwin + c_hop * 2:
        return 0.0
    c_frames = np.lib.stride_tricks.sliding_window_view(x0, n_cwin)[::c_hop]
    fe = np.mean(c_frames * c_frames, axis=1)
    pk_fe = float(np.max(fe))
    if pk_fe < 1e-7:
        return 0.0
    act_cf = c_frames[fe >= 0.08 * pk_fe]
    if act_cf.shape[0] < 2:
        return 0.0
    cw = np.hanning(n_cwin).astype(np.float64)
    csp = np.fft.rfft(act_cf.astype(np.float64) * cw[None, :], n=n_cwin, axis=1)
    log_psd_mean = np.mean(np.log(csp.real * csp.real + csp.imag * csp.imag + 1e-14), axis=0)
    pad_lp = np.pad(log_psd_mean, (8, 8), mode="edge")
    ripple = log_psd_mean - np.convolve(pad_lp, np.ones(17, dtype=np.float64) / 17.0, mode="valid")
    cfreqs = np.fft.rfftfreq(n_cwin, 1.0 / float(sr))
    band_ripple = np.zeros_like(ripple)
    bm = (cfreqs >= 300.0) & (cfreqs <= 3800.0)
    n_bm = int(np.count_nonzero(bm))
    if n_bm < 8:
        return 0.0
    band_ripple[bm] = ripple[bm] * np.hanning(n_bm)
    cep = np.fft.irfft(band_ripple, n=n_cwin)
    q_lo = max(1, int(round(0.0165 * sr)))
    q_hi = min(n_cwin // 2, max(q_lo + 1, int(round(0.0580 * sr))))
    cep_score = float(np.sqrt(np.mean(cep[q_lo:q_hi] ** 2))) * 1000.0
    return best_rt60 if cep_score >= 3.90 else 0.0


def _apply_late_reverb_liftering_16k(
    x0: np.ndarray,
    rt60_ms: float,
    sr: int = SAMPLE_RATE,
) -> np.ndarray:
    """Post-direct-speech late-reverberation tail envelope liftering (zero mid-vowel modulation)."""
    n = int(x0.size)
    n_win = 256
    hop = 128
    if n < n_win * 2 or sr <= 0 or rt60_ms < REVERB_GUARD_MIN_RT60_MS:
        return x0
    frames = np.lib.stride_tricks.sliding_window_view(x0, n_win)[::hop]
    fe = np.mean(frames.astype(np.float64) ** 2, axis=1)
    if fe.size < 8:
        return x0
    fe_sm = np.convolve(np.pad(fe, (2, 2), mode="edge"), np.ones(5, dtype=np.float64) / 5.0, mode="valid")
    pk_e = float(np.percentile(fe_sm, 96)) + 1e-15
    act = np.flatnonzero(fe_sm >= 0.025 * pk_e)
    if act.size == 0:
        return x0

    y = x0.astype(np.float32, copy=True)
    tau = max(0.035, min(0.075, (float(rt60_ms) / 1000.0) * 0.14))

    # 1. Attenuate post-utterance reverberant ring-out tail so trim_silence_16k recovers dry duration
    off_sample = min(n, (int(act[-1]) + 2) * hop)
    if n - off_sample >= int(0.04 * sr):
        t_tail = np.arange(n - off_sample, dtype=np.float64) / float(sr)
        y[off_sample:] *= (0.12 + 0.88 * np.exp(-t_tail / tau)).astype(np.float32)

    # 2. Attenuate deep inter-word reverberant gaps (>= 96 ms below direct-speech gate) with smooth fade-back
    for idx_g in range(act.size - 1):
        h0 = int(act[idx_g]) + 2
        h1 = int(act[idx_g + 1]) - 1
        if h1 - h0 >= 12:
            g_s = min(n, h0 * hop)
            g_e = min(n, h1 * hop)
            if g_e - g_s >= 256:
                g_len = g_e - g_s
                t_gap = np.arange(g_len, dtype=np.float64) / float(sr)
                decay_g = 0.28 + 0.72 * np.exp(-t_gap / tau)
                ramp = min(128, g_len // 4)
                if ramp > 0:
                    r_w = np.linspace(0.0, 1.0, ramp, dtype=np.float64)
                    decay_g[-ramp:] = decay_g[-ramp:] * (1.0 - r_w) + r_w
                y[g_s:g_e] *= decay_g.astype(np.float32)
    return y


def condition_browser_mic_16k(samples: np.ndarray, sr: int = SAMPLE_RATE) -> np.ndarray:
    """Zero-distortion conditional browser mic DSP guard (strict bit-exact bypass on clean audio).

    Operates *after* ``decode_audio`` so ``DecodedAudio`` raw ``rms`` / ``clipping_ratio`` / ``code``
    stay 100% invariant (ADR 0002). Returns ``samples`` bit-for-bit untouched when
    ``lf_ratio < 0.10``, no ``50/60 Hz`` stationary mains hum comb, ``p95_rms >= 0.042``,
    no stationary noise floor (``floor_rms < 0.0045``), no isolated ``< 8 ms`` click transient,
    and no classroom late reverberation (``RT60_est < 240 ms``).
    """
    x = np.asarray(samples, dtype=np.float32).reshape(-1)
    if sr <= 0 or x.size < int(0.20 * sr):
        return x
    x0, rms = _compute_dc_and_frame_rms_16k(x, sr)
    lf_ratio, hum_f0, p95_rms, floor_rms, has_click = _measure_browser_mic_guard_metrics_16k(
        x0,
        sr,
        _precomputed_rms=rms,
    )
    has_noise = _has_stationary_noise_floor_16k(floor_rms, p95_rms)
    reverb_rt60_ms = (
        0.0
        if has_noise
        else _estimate_reverb_rt60_ms_16k(x0, sr, _precomputed_rms=rms)
    )
    has_reverb = reverb_rt60_ms >= REVERB_GUARD_MIN_RT60_MS
    if (
        lf_ratio < 0.10
        and hum_f0 == 0.0
        and p95_rms >= 0.042
        and not has_noise
        and not has_click
        and not has_reverb
    ):
        return x

    work = _despike_transient_clicks_16k(x0, sr, p95_rms=p95_rms) if (has_click or p95_rms < 0.042) else x0
    hpf_done = lf_ratio >= 0.10 and hum_f0 == 0.0
    filtered = _apply_zero_phase_hpf_and_hum_notch_16k(work, sr, hum_f0=hum_f0, apply_hpf=hpf_done)
    apply_wiener = has_noise and _should_apply_stationary_wiener_16k(filtered, sr)
    need_post_hpf = (not hpf_done) and (
        apply_wiener or (lf_ratio >= 0.10 and _post_notch_lf_ratio_16k(filtered, sr) >= 0.025)
    )
    if need_post_hpf:
        filtered = _apply_zero_phase_hpf_and_hum_notch_16k(filtered, sr, hum_f0=0.0, apply_hpf=True)
    if apply_wiener:
        filtered = _apply_stationary_wiener_noise_gate_16k(filtered, sr)
    elif has_reverb:
        filtered = _apply_late_reverb_liftering_16k(filtered, reverb_rt60_ms, sr)
    trimmed_view, _ = trim_silence_16k(filtered, sr, adaptive_noise_floor=(apply_wiener or p95_rms < 0.042))
    if trimmed_view.size > 0:
        win = int(0.015 * sr)
        hop = int(0.010 * sr)
        if trimmed_view.size > win:
            tr_frames = np.lib.stride_tricks.sliding_window_view(trimmed_view, win)[::hop]
            tr_rms = np.sqrt(np.mean(tr_frames * tr_frames, axis=1))
            trimmed_p95_rms = float(np.percentile(tr_rms, 95)) if tr_rms.size else 0.0
        else:
            trimmed_p95_rms = float(np.sqrt(np.mean(trimmed_view * trimmed_view)))
        if 0.002 <= trimmed_p95_rms < 0.048:
            peak = float(np.max(np.abs(trimmed_view)))
            gain = min(6.0, 0.12 / trimmed_p95_rms, 0.92 / max(peak, 1e-6))
            if gain > 1.0:
                return np.clip(filtered * np.float32(gain), -0.98, 0.98).astype(np.float32, copy=False)
    return filtered


def _condition_and_trim_16k_with_reverb(
    samples: np.ndarray,
    sr: int = SAMPLE_RATE,
) -> tuple[np.ndarray, int, float]:
    """Single-pass bit-exact ``trim_silence_16k`` on clean audio, or conditional DSP + dereverb + gain."""
    x = np.asarray(samples, dtype=np.float32).reshape(-1)
    if sr <= 0 or x.size < int(0.20 * sr):
        tr, off = trim_silence_16k(x, sr)
        return tr, off, 0.0
    x0, rms = _compute_dc_and_frame_rms_16k(x, sr)
    lf_ratio, hum_f0, p95_rms, floor_rms, has_click = _measure_browser_mic_guard_metrics_16k(
        x0,
        sr,
        _precomputed_rms=rms,
    )
    has_noise = _has_stationary_noise_floor_16k(floor_rms, p95_rms)
    reverb_rt60_ms = (
        0.0
        if has_noise
        else _estimate_reverb_rt60_ms_16k(x0, sr, _precomputed_rms=rms)
    )
    has_reverb = reverb_rt60_ms >= REVERB_GUARD_MIN_RT60_MS
    if (
        lf_ratio < 0.10
        and hum_f0 == 0.0
        and p95_rms >= 0.042
        and not has_noise
        and not has_click
        and not has_reverb
    ):
        tr, off = trim_silence_16k(x, sr, _precomputed_x0=x0, _precomputed_rms=rms)
        return tr, off, 0.0

    work = _despike_transient_clicks_16k(x0, sr, p95_rms=p95_rms) if (has_click or p95_rms < 0.042) else x0
    hpf_done = lf_ratio >= 0.10 and hum_f0 == 0.0
    filtered = _apply_zero_phase_hpf_and_hum_notch_16k(work, sr, hum_f0=hum_f0, apply_hpf=hpf_done)
    apply_wiener = has_noise and _should_apply_stationary_wiener_16k(filtered, sr)
    need_post_hpf = (not hpf_done) and (
        apply_wiener or (lf_ratio >= 0.10 and _post_notch_lf_ratio_16k(filtered, sr) >= 0.025)
    )
    if need_post_hpf:
        filtered = _apply_zero_phase_hpf_and_hum_notch_16k(filtered, sr, hum_f0=0.0, apply_hpf=True)
    if apply_wiener:
        tr_raw, trim_offset = trim_silence_16k(filtered, sr, adaptive_noise_floor=True)
        gated = _apply_stationary_wiener_noise_gate_16k(filtered, sr)
        trimmed = gated[trim_offset : trim_offset + tr_raw.size]
        eff_reverb = 0.0
    else:
        eff_reverb = reverb_rt60_ms if has_reverb else 0.0
        if has_reverb:
            filtered = _apply_late_reverb_liftering_16k(filtered, reverb_rt60_ms, sr)
        trimmed, trim_offset = trim_silence_16k(filtered, sr, adaptive_noise_floor=(p95_rms < 0.042))
    trimmed = _apply_quiet_child_gain_16k(trimmed, sr)
    return trimmed, trim_offset, eff_reverb


def _condition_and_trim_16k(samples: np.ndarray, sr: int = SAMPLE_RATE) -> tuple[np.ndarray, int]:
    """Single-pass bit-exact ``trim_silence_16k`` on clean audio, or conditional despike/comb-notch/Wiener/dereverb + gain."""
    trimmed, trim_offset, _ = _condition_and_trim_16k_with_reverb(samples, sr)
    return trimmed, trim_offset


def _logsumexp2(a: float, b: float) -> float:
    if a == -math.inf:
        return b
    if b == -math.inf:
        return a
    if a > b:
        return a + math.log1p(math.exp(b - a))
    return b + math.log1p(math.exp(a - b))


def ctc_forward_log_likelihood(log_probs: np.ndarray, token_ids: Sequence[int], blank_id: int = 0) -> float:
    """Exact CTC Forward log-probability ``log P_CTC(token_ids | log_probs[T, V])`` normalized per frame."""
    T = int(log_probs.shape[0])
    M = len(token_ids)
    if T == 0:
        return -50.0
    if M == 0:
        return float(np.mean(log_probs[:, blank_id]))

    S = 2 * M + 1
    ext = np.empty(S, dtype=np.int32)
    ext[0::2] = blank_id
    ext[1::2] = np.asarray(token_ids, dtype=np.int32)

    NEG_INF = -1e9
    alpha = np.full(S, NEG_INF, dtype=np.float64)
    alpha[0] = float(log_probs[0, ext[0]])
    if S > 1:
        alpha[1] = float(log_probs[0, ext[1]])

    can_skip = np.zeros(S, dtype=bool)
    if S >= 3:
        can_skip[2:] = (ext[2:] != blank_id) & (ext[2:] != ext[:-2])

    for t in range(1, T):
        lp_t = log_probs[t, ext].astype(np.float64)
        prev0 = alpha
        prev1 = np.empty_like(alpha)
        prev1[0] = NEG_INF
        prev1[1:] = alpha[:-1]

        m01 = np.maximum(prev0, prev1)
        lse = np.where(m01 <= NEG_INF * 0.5, NEG_INF, m01 + np.log1p(np.exp(-np.abs(prev0 - prev1))))

        prev2 = np.full_like(alpha, NEG_INF)
        prev2[2:] = np.where(can_skip[2:], alpha[:-2], NEG_INF)
        m012 = np.maximum(lse, prev2)
        lse_all = np.where(m012 <= NEG_INF * 0.5, NEG_INF, m012 + np.log1p(np.exp(-np.abs(lse - prev2))))

        alpha = lse_all + lp_t

    final_ll = _logsumexp2(float(alpha[S - 1]), float(alpha[S - 2])) if S >= 2 else float(alpha[0])
    return float(final_ll / max(1, T))


def _token_edit_distance_le(a: Sequence[int], b: Sequence[int], k: int) -> bool:
    """Return True when Levenshtein(a, b) <= k (tiny banded DP; sequences are < 40 tokens)."""
    la, lb = len(a), len(b)
    if abs(la - lb) > k:
        return False
    prev = list(range(lb + 1))
    for i in range(1, la + 1):
        cur = [i] + [0] * lb
        row_min = cur[0]
        for j in range(1, lb + 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (0 if a[i - 1] == b[j - 1] else 1))
            row_min = min(row_min, cur[j])
        if row_min > k:
            return False
        prev = cur
    return prev[lb] <= k


def ctc_forward_log_likelihood_batch(
    log_probs: np.ndarray,
    token_id_seqs: Sequence[Sequence[int]],
    blank_id: int = 0,
) -> list[float]:
    """Vectorized CTC Forward log-likelihood across ``B`` sequences simultaneously (exact 0.0 diff vs scalar)."""
    B = len(token_id_seqs)
    if B == 0:
        return []
    if B == 1:
        return [ctc_forward_log_likelihood(log_probs, token_id_seqs[0], blank_id=blank_id)]
    T = int(log_probs.shape[0])
    if T == 0:
        return [-50.0] * B

    lengths = [len(seq) for seq in token_id_seqs]
    max_M = max(lengths)
    if max_M == 0:
        blank_mean = float(np.mean(log_probs[:, blank_id]))
        return [blank_mean] * B

    S_max = 2 * max_M + 1
    S_lens = np.array([2 * m + 1 for m in lengths], dtype=np.int32)
    ext = np.full((B, S_max), blank_id, dtype=np.int32)
    for b, seq in enumerate(token_id_seqs):
        m = len(seq)
        if m > 0:
            ext[b, 1 : 2 * m : 2] = np.asarray(seq, dtype=np.int32)

    s_grid = np.arange(S_max, dtype=np.int32)[None, :]
    valid_mask = s_grid < S_lens[:, None]

    NEG_INF = -1e9
    alpha = np.full((B, S_max), NEG_INF, dtype=np.float64)
    alpha[:, 0] = log_probs[0, ext[:, 0]].astype(np.float64)
    has_s1 = S_lens > 1
    if np.any(has_s1):
        alpha[has_s1, 1] = log_probs[0, ext[has_s1, 1]].astype(np.float64)

    can_skip = np.zeros((B, S_max), dtype=bool)
    if S_max >= 3:
        can_skip[:, 2:] = valid_mask[:, 2:] & (ext[:, 2:] != blank_id) & (ext[:, 2:] != ext[:, :-2])

    prev1 = np.full((B, S_max), NEG_INF, dtype=np.float64)
    prev2 = np.full((B, S_max), NEG_INF, dtype=np.float64)
    lp_all = log_probs[:, ext].astype(np.float64)

    for t in range(1, T):
        prev0 = alpha
        prev1[:, 0] = NEG_INF
        prev1[:, 1:] = prev0[:, :-1]

        m01 = np.maximum(prev0, prev1)
        lse = np.where(m01 <= NEG_INF * 0.5, NEG_INF, m01 + np.log1p(np.exp(-np.abs(prev0 - prev1))))

        if S_max >= 3:
            prev2[:, :2] = NEG_INF
            prev2[:, 2:] = np.where(can_skip[:, 2:], prev0[:, :-2], NEG_INF)
            m012 = np.maximum(lse, prev2)
            lse_all = np.where(m012 <= NEG_INF * 0.5, NEG_INF, m012 + np.log1p(np.exp(-np.abs(lse - prev2))))
        else:
            lse_all = lse

        alpha = np.where(valid_mask, lse_all + lp_all[t], NEG_INF)

    blank_mean_cached: float | None = None
    out: list[float] = []
    inv_T = 1.0 / float(max(1, T))
    for b, m in enumerate(lengths):
        if m == 0:
            if blank_mean_cached is None:
                blank_mean_cached = float(np.mean(log_probs[:, blank_id]))
            out.append(blank_mean_cached)
        else:
            sb = int(S_lens[b])
            final_ll = _logsumexp2(float(alpha[b, sb - 1]), float(alpha[b, sb - 2])) if sb >= 2 else float(alpha[b, 0])
            out.append(float(final_ll * inv_T))
    return out


@dataclass(frozen=True)
class AlignedTokenSpan:
    token: str
    token_id: int
    syllable_index: int
    start_frame: int
    end_frame: int


def _count_detected_vowel_clusters(ctc_log_probs: np.ndarray) -> int:
    """Count distinct spoken syllable nuclei in ``ctc_log_probs`` to detect extra carrier words.

    Merges a brief ``1–3`` frame non-vowel dip when the same/neighboring vowel nucleus resumes
    without an intervening consonant peak (protecting single creaky ``ngã`` syllables from
    spurious ``carrier_mode = True``), while still splitting multi-word zero-onset hiatuses
    (e.g. ``"bé ăn"``) across distinct vowel groups.
    """
    if ctc_log_probs.shape[0] == 0:
        return 0
    nuc_slice = ctc_log_probs[:, _NUCLEUS_IDS]
    nuc_arg = np.argmax(nuc_slice, axis=1)
    nuc_max = nuc_slice[np.arange(ctc_log_probs.shape[0]), nuc_arg]
    active = nuc_max > -2.2
    if not np.any(active):
        return 0
    idx = np.flatnonzero(active)
    clusters = 1
    for i in range(1, int(idx.size)):
        prev_f = int(idx[i - 1])
        curr_f = int(idx[i])
        inter_gap = curr_f - prev_f - 1
        if inter_gap <= 0:
            continue
        has_cons_peak = float(np.max(ctc_log_probs[prev_f + 1 : curr_f, _INTER_CLUSTER_CONS_IDS])) > -1.85
        if inter_gap >= 4 or has_cons_peak:
            clusters += 1
        elif inter_gap >= 2:
            prev_nid = int(_NUCLEUS_IDS[int(nuc_arg[prev_f])])
            curr_nid = int(_NUCLEUS_IDS[int(nuc_arg[curr_f])])
            if curr_nid not in _broad_class_for_id(prev_nid, tight=True):
                clusters += 1
    return clusters


def ctc_viterbi_forced_align(
    ctc_log_probs: np.ndarray,
    syllables: Sequence[SyllablePhones],
    blank_id: int = 0,
) -> tuple[list[tuple[int, int]], list[list[AlignedTokenSpan]]]:
    """Vectorized CTC Viterbi forced alignment with carrier-word prefix/suffix wildcard absorption.

    Returns:
      - ``syllable_spans``: ``[(start_frame, end_frame), ...]`` for each syllable (`end_frame > start_frame`).
      - ``per_syllable_tokens``: aligned ``AlignedTokenSpan`` list for each syllable's ``ctc_tokens``.
    """
    T, _V = ctc_log_probs.shape
    n_syl = len(syllables)
    if n_syl == 0 or T == 0:
        return [], []

    flat_tokens: list[tuple[str, int, int]] = []
    for s_idx, syl in enumerate(syllables):
        for tok in syl.ctc_tokens:
            flat_tokens.append((tok, PHONEME_TO_ID[tok], s_idx))

    M = len(flat_tokens)
    if T < M:
        syl_spans: list[tuple[int, int]] = []
        tok_spans: list[list[AlignedTokenSpan]] = [[] for _ in range(n_syl)]
        for idx, (tok, tid, s_idx) in enumerate(flat_tokens):
            sf = min(T - 1, int(idx * T // max(1, M)))
            ef = max(sf + 1, min(T, int((idx + 1) * T // max(1, M))))
            tok_spans[s_idx].append(AlignedTokenSpan(tok, tid, s_idx, sf, ef))
        for s_idx in range(n_syl):
            if tok_spans[s_idx]:
                syl_spans.append((tok_spans[s_idx][0].start_frame, tok_spans[s_idx][-1].end_frame))
            else:
                syl_spans.append((0, max(1, T)))
        return syl_spans, tok_spans

    # Detect carrier words (extra spoken syllables before/after target, e.g. "bé đội nón lá" -> "nón lá")
    n_detected_nuclei = _count_detected_vowel_clusters(ctc_log_probs)
    carrier_mode = n_detected_nuclei > n_syl

    S = 2 * M + 1
    emit = np.empty((T, S), dtype=np.float32)
    blank_col = ctc_log_probs[:, blank_id]
    emit[:, 0::2] = blank_col[:, None]

    if carrier_mode:
        # Prefix (state 0) and suffix (state S-1) absorb extra carrier words at mild wildcard penalty,
        # while target phoneme states use tight articulatory confusion neighborhoods so "bé" != "nón"!
        non_blank_max = np.max(ctc_log_probs[:, 1:], axis=1)
        wildcard_col = np.maximum(blank_col, non_blank_max + np.float32(-0.85))
        emit[:, 0] = wildcard_col
        emit[:, S - 1] = wildcard_col
        close_pen = np.float32(math.log(0.58))
        far_pen = np.float32(-3.20)
        for k, (_, tid, _) in enumerate(flat_tokens):
            close_ids = _broad_class_for_id(tid, tight=True)
            broad_ids = _broad_class_for_id(tid, tight=False)
            close_max = np.max(ctc_log_probs[:, close_ids], axis=1) + close_pen
            far_max = np.max(ctc_log_probs[:, broad_ids], axis=1) + far_pen
            emit[:, 2 * k + 1] = np.maximum(ctc_log_probs[:, tid], np.maximum(close_max, far_max))
    else:
        close_pen = np.float32(math.log(0.80))
        far_pen = np.float32(math.log(0.32))
        for k, (_, tid, _) in enumerate(flat_tokens):
            close_ids = _broad_class_for_id(tid, tight=True)
            broad_ids = _broad_class_for_id(tid, tight=False)
            close_max = np.max(ctc_log_probs[:, close_ids], axis=1) + close_pen
            far_max = np.max(ctc_log_probs[:, broad_ids], axis=1) + far_pen
            emit[:, 2 * k + 1] = np.maximum(ctc_log_probs[:, tid], np.maximum(close_max, far_max))

    ext_ids = np.zeros(S, dtype=np.int32)
    for k, (_, tid, _) in enumerate(flat_tokens):
        ext_ids[2 * k + 1] = tid

    NEG_INF = np.float32(-1e9)
    dp = np.full((T, S), NEG_INF, dtype=np.float32)
    back = np.zeros((T, S), dtype=np.int32)

    dp[0, 0] = emit[0, 0]
    if S > 1:
        dp[0, 1] = emit[0, 1]

    # Vectorized DP across all S states per frame t (zero inner Python loop)
    can_skip = np.zeros(S, dtype=bool)
    if S >= 3:
        can_skip[2:] = (ext_ids[2:] != blank_id) & (ext_ids[2:] != ext_ids[:-2])
    s_arange = np.arange(S, dtype=np.int32)
    prev1_buf = np.full(S, NEG_INF, dtype=np.float32)
    prev2_buf = np.full(S, NEG_INF, dtype=np.float32)

    for t in range(1, T):
        prev0 = dp[t - 1]
        prev1_buf[1:] = prev0[:-1]
        m1 = prev1_buf > prev0
        best_prev = np.where(m1, prev1_buf, prev0)
        best_idx = np.where(m1, s_arange - 1, s_arange)
        if S >= 3:
            prev2_buf[2:] = np.where(can_skip[2:], prev0[:-2], NEG_INF)
            m2 = prev2_buf > best_prev
            best_prev = np.where(m2, prev2_buf, best_prev)
            best_idx = np.where(m2, s_arange - 2, best_idx)
        dp[t] = best_prev + emit[t]
        back[t] = best_idx

    cur_s = S - 1 if dp[T - 1, S - 1] >= dp[T - 1, S - 2] else S - 2
    state_path = np.empty(T, dtype=np.int32)
    for t in range(T - 1, -1, -1):
        state_path[t] = cur_s
        cur_s = int(back[t, cur_s])

    raw_tok_ranges: list[tuple[int, int]] = []
    for k in range(M):
        odd_s = 2 * k + 1
        frames_k = np.flatnonzero(state_path == odd_s)
        if frames_k.size > 0:
            raw_tok_ranges.append((int(frames_k[0]), int(frames_k[-1]) + 1))
        else:
            approx = min(T - 1, int(round((k + 0.5) * T / max(1, M))))
            raw_tok_ranges.append((approx, min(T, approx + 1)))

    per_syllable_tokens: list[list[AlignedTokenSpan]] = [[] for _ in range(n_syl)]
    for k, (tok, tid, s_idx) in enumerate(flat_tokens):
        sf, ef = raw_tok_ranges[k]
        per_syllable_tokens[s_idx].append(AlignedTokenSpan(tok, tid, s_idx, sf, ef))

    syllable_spans: list[tuple[int, int]] = []
    for s_idx in range(n_syl):
        t_list = per_syllable_tokens[s_idx]
        sf = t_list[0].start_frame
        ef = t_list[-1].end_frame
        prev_ceiling = per_syllable_tokens[s_idx - 1][-1].end_frame if s_idx > 0 else 0
        next_floor = per_syllable_tokens[s_idx + 1][0].start_frame if (s_idx + 1 < n_syl) else T
        if s_idx == 0 and not carrier_mode:
            sf = max(0, sf - 1)
        elif sf > prev_ceiling:
            sf = max(prev_ceiling, sf - 1)
        if s_idx == n_syl - 1 and not carrier_mode:
            ef = min(T, ef + 1)
        elif ef < next_floor:
            ef = min(next_floor, ef + 1)
        ef = max(sf + 1, min(T, ef))
        syllable_spans.append((sf, ef))

    return syllable_spans, per_syllable_tokens


def compute_rime_span(
    syl: SyllablePhones,
    s_frame: int,
    e_frame: int,
    toks: Sequence[AlignedTokenSpan],
    ctc_log_probs: np.ndarray | None = None,
    f0_track: UtteranceF0Track | None = None,
    next_syl_start_frame: int | None = None,
    next_syl_zero_onset: bool = False,
    *,
    reverb_rt60_ms: float = 0.0,
) -> tuple[int, int]:
    """Recover full voiced rime span ``[r_start, r_end)`` across CTC ``<pad>``-held vowel frames.

    Fixes two CTC Dirac-spike slicing bugs:
      1. ``r_start`` begins right at ``toks[0].end_frame`` (not ``toks[1].start_frame``, which discarded
         80%+ of the voiced vowel held in ``<pad>`` frames and collapsed ``curvature = 0.0``), advancing
         at most 1–2 frames if still unvoiced and the onset posterior dominates the vowel posterior.
      2. ``r_end`` extends across contiguous voiced ``<pad>`` vowel-tail frames up to ``next_syl_start_frame``
         so late tonal trajectories (``ngã``/``hỏi`` late rise vs ``nặng`` glottal cutoff) are preserved,
         and bridges a brief ``1–3`` frame mid-rime glottal closure ``[ʔ]`` on open/glide rimes.
    """
    if syl.initial != "∅" and len(toks) >= 2:
        r_start = min(e_frame - 1, max(s_frame, int(toks[0].end_frame)))
        if ctc_log_probs is not None and f0_track is not None:
            T_lp = int(ctc_log_probs.shape[0])
            T_f0 = int(f0_track.voiced.size)
            ini_id = int(toks[0].token_id)
            rime_first_id = int(toks[1].token_id)
            for _ in range(2):
                if r_start >= e_frame - 1 or r_start >= T_lp or r_start >= T_f0:
                    break
                if (
                    not bool(f0_track.voiced[r_start])
                    and float(ctc_log_probs[r_start, ini_id]) > float(ctc_log_probs[r_start, rime_first_id])
                ):
                    r_start += 1
                else:
                    break
    else:
        r_start = s_frame

    r_end = max(r_start + 1, e_frame)
    if ctc_log_probs is not None and f0_track is not None and toks:
        is_reverb = reverb_rt60_ms >= REVERB_GUARD_MIN_RT60_MS
        T_lp = min(int(ctc_log_probs.shape[0]), int(f0_track.voiced.size))
        ceiling = T_lp if next_syl_start_frame is None else min(T_lp, int(next_syl_start_frame))
        if next_syl_zero_onset:
            ceiling = min(ceiling, e_frame + 1)
        elif next_syl_start_frame is not None and (_flag("rime_ceiling_next_syl") or is_reverb):
            ceiling = min(ceiling, max(e_frame + 2, int(next_syl_start_frame) - 2), r_end + 8)
        else:
            ceiling = min(ceiling, r_end + 8)
        last_tid = int(toks[-1].token_id)
        base_rms_slice = f0_track.rms[r_start:r_end]
        pk_rms = float(np.max(base_rms_slice)) if base_rms_slice.size > 0 else 0.0
        allow_glottal_bridge = (syl.coda not in CONSONANT_CODAS) and (not next_syl_zero_onset)
        while r_end < ceiling:
            if bool(f0_track.voiced[r_end]) and float(f0_track.rms[r_end]) >= 0.16 * pk_rms:
                top_tok = int(np.argmax(ctc_log_probs[r_end]))
                if top_tok not in (0, last_tid):
                    break
                r_end += 1
                continue

            # Bridge brief 1..3 frame (20..60 ms) mid-syllable glottal closure [ʔ] (Northern ngã [32ʔ4])
            # strictly on open/semivowel rimes when halted mid-syllable (never past consonant codas).
            bridged = False
            if allow_glottal_bridge and (r_end - r_start) <= 12:
                max_gap = min(3, ceiling - r_end - 1)
                for gap in range(1, max_gap + 1):
                    probe = r_end + gap
                    if not all(int(np.argmax(ctc_log_probs[g])) in (0, last_tid) for g in range(r_end, probe)):
                        break
                    if (
                        bool(f0_track.voiced[probe])
                        and float(f0_track.rms[probe]) >= 0.15 * pk_rms
                        and int(np.argmax(ctc_log_probs[probe])) in (0, last_tid)
                    ):
                        r_end = probe + 1
                        bridged = True
                        break
            if not bridged:
                break

        # Under RT60 >= 240 ms reverb, trim non-rising decaying room-echo frames beyond e_frame + 1
        # while preserving low-amplitude rising hỏi [313] / ngã [32ʔ4] tail frames.
        if is_reverb and r_end > e_frame + 1:
            while r_end > max(r_start + 2, e_frame + 1):
                k = r_end - 1
                is_rising_f0 = (
                    k >= 2
                    and bool(f0_track.voiced[k])
                    and bool(f0_track.voiced[k - 1])
                    and float(f0_track.f0_hz[k]) > float(f0_track.f0_hz[k - 1]) + 1.5
                )
                if float(f0_track.rms[k]) < (0.19 * pk_rms if is_rising_f0 else 0.28 * pk_rms):
                    r_end -= 1
                else:
                    break

    return r_start, max(r_start + 1, r_end)


def _estimate_vocal_tract_f_scale(
    f0_track: UtteranceF0Track,
    trimmed: np.ndarray | None = None,
) -> float:
    """Estimate vocal-tract frequency scale ``f_scale`` without low-tone pitch-trough compression.

    On dipping/low Northern tones (``hỏi``, ``huyền``, ``nặng``), raw median ``ref_f0_hz`` sits inside
    the pitch trough (~184–195 Hz even on upward-warped child speech), which previously compressed
    DSP bands down to ``0.85`` (-15%). Using the 85th-percentile voiced F0 (clamped against extreme
    single-syllable ``sắc`` excursion) plus an upper-formant child vocal-tract guard prevents
    downward band compression on low-tone child speech while keeping adult male scaling intact.
    """
    vf = f0_track.f0_hz[f0_track.voiced & (f0_track.f0_hz > 0.0)]
    if vf.size >= 2:
        p85_f0 = float(np.percentile(vf, 85))
    elif vf.size == 1:
        p85_f0 = float(vf[0])
    else:
        p85_f0 = float(f0_track.ref_f0_hz)

    eff_f0 = min(p85_f0, float(f0_track.ref_f0_hz) * 1.15)
    f_scale = float(np.clip(eff_f0 / 225.0, 0.88, 1.22))

    # Child vocal-tract upper-formant guard: when F3/F4 energy in [3000..4400 Hz] is strong
    # and voiced pitch is above baritone range, never compress formant/fricative bands below 1.0.
    if f_scale < 1.00 and p85_f0 >= 200.0 and trimmed is not None and trimmed.size >= 512:
        mid_s = int(0.25 * trimmed.size)
        mid_seg = trimmed[mid_s : min(trimmed.size, mid_s + 512)]
        if mid_seg.size >= 256:
            x = mid_seg.astype(np.float64)
            x[1:] = x[1:] - 0.95 * x[:-1]
            sp = np.abs(np.fft.rfft(x * np.hamming(x.size), n=512)) ** 2
            e_hi_fmt = float(np.sum(sp[(_FREQS_512 >= 3000.0) & (_FREQS_512 <= 4400.0)]))
            e_mid_fmt = float(np.sum(sp[(_FREQS_512 >= 1200.0) & (_FREQS_512 < 3000.0)])) + 1e-12
            if (e_hi_fmt / e_mid_fmt) >= 0.22:
                f_scale = max(f_scale, 1.00)
    if p85_f0 >= 218.0 and float(f0_track.ref_f0_hz) >= 175.0:
        f_scale = max(f_scale, 1.00)
    if trimmed is not None and trimmed.size >= 1024 and np.any(f0_track.voiced):
        cent_hz, hr_val, _ = _measure_voiced_upper_formant_metrics_16k(trimmed, f0_track, SAMPLE_RATE)
        if cent_hz >= CHILD_FORMANT_CENTROID_THRESHOLD_HZ and hr_val >= CHILD_FORMANT_UPPER_RATIO_MIN:
            fmt_scale = float(np.clip(max(cent_hz / 2050.0, 1.0 + 0.35 * (hr_val - 0.25)), 1.0, 1.22))
            f_scale = max(f_scale, fmt_scale)
    return f_scale


def _compute_sibilant_sber_llr(
    trimmed: np.ndarray | None,
    frame_time_scale: float,
    ini_span: AlignedTokenSpan,
    s_frame: int,
    e_frame: int,
    f0_track: UtteranceF0Track,
    expected_ini: str,
    *,
    prev_syl_end_frame: int = 0,
    f_scale: float | None = None,
) -> tuple[float, bool]:
    """Compute pre-emphasized unvoiced sibilant LLR fusing ``cent_hz`` (5820 Hz), ``q25_hz`` (5100 Hz), and ``SBER``.

    Clamps strictly to ``[prev_syl_end_frame, v_start)`` with zero vowel F2 bleed and gates active
    unvoiced sibilant windows (``e_hf / e_lf >= 1.20`` across ``>= 2`` windows), returning ``(0.0, False)``
    on synthetic silent/low-harmonic test stubs so hermetic unit tests stay deterministic.
    """
    if trimmed is None or trimmed.size < 400 or expected_ini not in ("s", "x"):
        return 0.0, False
    if not _flag("sibilant_v22") or _estimate_trimmed_preemph_noise_psd_256(trimmed) is not None:
        return _compute_sibilant_sber_llr_v20(trimmed, frame_time_scale, ini_span, s_frame, e_frame, f0_track, expected_ini)

    T_f0 = int(f0_track.voiced.size)
    floor_f = max(0, int(prev_syl_end_frame))
    search_s = max(floor_f, min(T_f0, int(s_frame)))
    search_e = max(search_s, min(T_f0, int(e_frame)))
    voiced_rel = np.flatnonzero(f0_track.voiced[search_s:search_e])
    v_start = search_s + int(voiced_rel[0]) if voiced_rel.size > 0 else int(ini_span.end_frame)
    if v_start <= floor_f:
        return 0.0, False

    fr_s = max(floor_f, min(int(ini_span.start_frame) - 2, v_start - 4))
    fr_e = max(fr_s + 1, v_start)
    hop_raw = float(WAV2VEC2_HOP_SAMPLES) * float(frame_time_scale)
    samp_s = max(int(round(floor_f * hop_raw)), int(round(fr_s * hop_raw)))
    samp_e = min(int(trimmed.size), int(round(fr_e * hop_raw)))
    if samp_e - samp_s < 256:
        return 0.0, False

    seg = trimmed[samp_s:samp_e].astype(np.float64)
    pre = np.empty(seg.size, dtype=np.float32)
    pre[0] = np.float32(seg[0])
    pre[1:] = (seg[1:] - 0.95 * seg[:-1]).astype(np.float32)

    wins = np.lib.stride_tricks.sliding_window_view(pre, 256)[::64]
    if wins.shape[0] < 2:
        return 0.0, False
    spec2 = np.abs(np.fft.rfft(wins * _HANN_256, n=256, axis=1)) ** 2

    lf_mask = (_FREQS_256 >= 120.0) & (_FREQS_256 < 1700.0)
    hf_mask = (_FREQS_256 >= 1700.0) & (_FREQS_256 <= 7880.0)
    e_lf_win = np.sum(spec2[:, lf_mask], axis=1) + 1e-12
    e_hf_win = np.sum(spec2[:, hf_mask], axis=1)
    active_win = (e_hf_win > 1e-8) & ((e_hf_win / e_lf_win) >= 1.20)
    if int(np.count_nonzero(active_win)) < 2:
        return 0.0, False

    sp_act = np.mean(spec2[active_win], axis=0)
    eff_f_scale = _estimate_vocal_tract_f_scale(f0_track, trimmed) if f_scale is None else float(f_scale)

    f_sub = _FREQS_256[hf_mask].astype(np.float64)
    p_sub = sp_act[hf_mask].astype(np.float64) + 1e-15
    p_sum = float(np.sum(p_sub))
    cent_hz = float(np.sum(f_sub * p_sub) / p_sum)
    cdf = np.cumsum(p_sub) / p_sum
    q25_hz = float(np.interp(0.25, cdf, f_sub))

    low_mask = (_FREQS_256 >= 1700.0 * eff_f_scale) & (_FREQS_256 <= 3900.0 * eff_f_scale)
    hi_mask = (_FREQS_256 >= 4300.0 * eff_f_scale) & (_FREQS_256 <= min(7880.0, 7800.0 * eff_f_scale))
    e_low = float(np.sum(sp_act[low_mask])) + 1e-12
    e_hi = float(np.sum(sp_act[hi_mask])) + 1e-12
    sber_db = 10.0 * math.log10(e_hi / e_low)

    cent_ev = float(np.clip((cent_hz - 5820.0) / 550.0, -2.5, 2.5))
    q25_ev = float(np.clip((q25_hz - 5100.0) / 650.0, -2.5, 2.5))
    sber_ev = float(np.clip((sber_db - 8.8) / 2.8, -2.5, 2.5))
    raw_x_minus_s = float(np.clip((0.42 * cent_ev + 0.36 * q25_ev + 0.22 * sber_ev) * 1.45, -3.2, 3.2))
    return (-raw_x_minus_s if expected_ini == "s" else raw_x_minus_s), True


def _preemphasize_1d(seg: np.ndarray) -> np.ndarray:
    if seg.size == 0:
        return seg.astype(np.float32, copy=False)
    out = np.empty(seg.size, dtype=np.float32)
    out[0] = np.float32(seg[0])
    if seg.size > 1:
        out[1:] = (seg[1:].astype(np.float64) - 0.95 * seg[:-1].astype(np.float64)).astype(np.float32)
    return out


def _estimate_trimmed_preemph_noise_psd_256(trimmed: np.ndarray) -> np.ndarray | None:
    """Detect residual high-floor ambient noise on ``trimmed`` lead/tail pads (0/94 on clean ``val_eval``)."""
    if trimmed.size < 1600:
        return None
    lead_pre = _preemphasize_1d(trimmed[:1024])
    tail_pre = _preemphasize_1d(trimmed[-1024:])
    r_lead = float(np.sqrt(np.mean(lead_pre[:512] * lead_pre[:512])))
    r_tail = float(np.sqrt(np.mean(tail_pre[-512:] * tail_pre[-512:])))
    if min(r_lead, r_tail) < 0.00032:
        return None
    all_w = np.concatenate(
        [
            np.lib.stride_tricks.sliding_window_view(lead_pre, 256)[::64],
            np.lib.stride_tricks.sliding_window_view(tail_pre, 256)[::64],
        ],
        axis=0,
    )
    sp2 = np.abs(np.fft.rfft(all_w * _HANN_256, n=256, axis=1)) ** 2
    we = np.sum(sp2[:, 1:], axis=1)
    k = max(4, all_w.shape[0] // 2)
    return np.mean(sp2[np.argpartition(we, k - 1)[:k]], axis=0)


def _compute_sibilant_sber_llr_v20(
    trimmed: np.ndarray,
    frame_time_scale: float,
    ini_span: AlignedTokenSpan,
    s_frame: int,
    e_frame: int,
    f0_track: UtteranceF0Track,
    expected_ini: str,
) -> tuple[float, bool]:
    """v2.0.0 Sibilant Band-Energy Ratio LLR (``4.3–7.8 kHz`` vs ``1.7–3.9 kHz``) with stationary noise-floor guard."""
    p_bg = _estimate_trimmed_preemph_noise_psd_256(trimmed)
    T_f0 = int(f0_track.voiced.size)
    search_s = max(0, min(T_f0, s_frame))
    search_e = max(search_s, min(T_f0, e_frame))
    voiced_rel = np.flatnonzero(f0_track.voiced[search_s:search_e])
    v_start = search_s + int(voiced_rel[0]) if voiced_rel.size > 0 else int(ini_span.end_frame)
    hop_raw = float(WAV2VEC2_HOP_SAMPLES) * float(frame_time_scale)

    if p_bg is not None:
        fr_s = max(0, min(int(ini_span.start_frame) - 2, v_start - 4))
        fr_e = max(fr_s + 1, v_start)
        samp_s = max(0, int(round(fr_s * hop_raw)))
        samp_e = min(int(trimmed.size), max(samp_s + 256, int(round(fr_e * hop_raw))))
        if samp_e - samp_s < 256:
            return 0.0, True
        pre = _preemphasize_1d(trimmed[samp_s:samp_e])
        wins = np.lib.stride_tricks.sliding_window_view(pre, 256)[::64]
        spec2 = np.abs(np.fft.rfft(wins * _HANN_256, n=256, axis=1)) ** 2
        hf_mask = (_FREQS_256 >= 1700.0) & (_FREQS_256 <= 7880.0)
        win_hf = np.sum(spec2[:, hf_mask], axis=1)
        bg_hf = float(np.sum(p_bg[hf_mask])) + 1e-12
        act = win_hf >= 1.8 * bg_hf
        if int(np.count_nonzero(act)) < 2:
            return 0.0, True
        sp_act = np.maximum(0.0, np.mean(spec2[act], axis=0) - 1.15 * p_bg)
        f_scale = _estimate_vocal_tract_f_scale(f0_track, trimmed)
        f_sub = _FREQS_256[hf_mask].astype(np.float64)
        p_sub = sp_act[hf_mask].astype(np.float64) + 1e-15
        p_sum = float(np.sum(p_sub))
        cent_hz = float(np.sum(f_sub * p_sub) / p_sum)
        cdf = np.cumsum(p_sub) / p_sum
        q25_hz = float(np.interp(0.25, cdf, f_sub))
        low_mask = (_FREQS_256 >= 1700.0 * f_scale) & (_FREQS_256 <= 3900.0 * f_scale)
        hi_mask = (_FREQS_256 >= 4300.0 * f_scale) & (_FREQS_256 <= min(7880.0, 7800.0 * f_scale))
        e_low = float(np.sum(sp_act[low_mask])) + 1e-12
        e_hi = float(np.sum(sp_act[hi_mask])) + 1e-12
        sber_db = 10.0 * math.log10(e_hi / e_low)
        cent_ev = float(np.clip((cent_hz - 5820.0) / 550.0, -2.5, 2.5))
        q25_ev = float(np.clip((q25_hz - 5100.0) / 650.0, -2.5, 2.5))
        sber_ev = float(np.clip((sber_db - 8.8) / 2.8, -2.5, 2.5))
        snr_conf = float(np.clip((float(np.mean(win_hf[act])) / bg_hf - 1.8) / 2.5, 0.0, 1.0))
        raw_x_minus_s = snr_conf * float(np.clip((0.42 * cent_ev + 0.36 * q25_ev + 0.22 * sber_ev) * 1.45, -3.2, 3.2))
        return (-raw_x_minus_s if expected_ini == "s" else raw_x_minus_s), True

    fr_s = max(0, min(int(ini_span.start_frame) - 2, v_start - 4))
    fr_e = max(fr_s + 1, max(int(ini_span.end_frame), v_start))
    samp_s = max(0, int(round(fr_s * hop_raw)))
    samp_e = min(int(trimmed.size), max(samp_s + 256, int(round(fr_e * hop_raw + 180.0 * frame_time_scale))))
    seg = trimmed[samp_s:samp_e]
    if seg.size < 256:
        return 0.0, False
    wins = np.lib.stride_tricks.sliding_window_view(seg, 256)[::64]
    spec2 = np.abs(np.fft.rfft(wins * _HANN_256, n=256, axis=1)) ** 2
    tot_e = float(np.mean(np.sum(spec2[:, 1:], axis=1))) + 1e-12
    f_scale = _estimate_vocal_tract_f_scale(f0_track, trimmed)
    low_mask = (_FREQS_256 >= 1700.0 * f_scale) & (_FREQS_256 <= 3900.0 * f_scale)
    hi_mask = (_FREQS_256 >= 4300.0 * f_scale) & (_FREQS_256 <= min(7880.0, 7800.0 * f_scale))
    e_low = float(np.mean(np.sum(spec2[:, low_mask], axis=1))) + 1e-12
    e_hi = float(np.mean(np.sum(spec2[:, hi_mask], axis=1))) + 1e-12
    if (e_low + e_hi) / tot_e < 0.04:
        return 0.0, False
    sber_db = 10.0 * math.log10(e_hi / e_low)
    raw_x_minus_s = float(np.clip((sber_db - 3.85) * 0.72, -3.2, 3.2))
    return (-raw_x_minus_s if expected_ini == "s" else raw_x_minus_s), True


def _compute_affricate_trch_llr(
    trimmed: np.ndarray | None,
    frame_time_scale: float,
    ini_span: AlignedTokenSpan,
    s_frame: int,
    e_frame: int,
    f0_track: UtteranceF0Track,
    expected_ini: str,
    *,
    prev_syl_end_frame: int = 0,
    f_scale: float | None = None,
    reverb_rt60_ms: float = 0.0,
) -> tuple[float, bool]:
    """Compute bounded affricate burst tilt (``3.5–7.2 kHz`` vs ``1.6–3.3 kHz``) for ``tr`` vs ``ch``."""
    if trimmed is None or trimmed.size < 400 or expected_ini not in ("tr", "ch"):
        return 0.0, False

    T_f0 = int(f0_track.voiced.size)
    hop_raw = float(WAV2VEC2_HOP_SAMPLES) * float(frame_time_scale)
    p_bg = _estimate_trimmed_preemph_noise_psd_256(trimmed)
    if p_bg is not None:
        voiced_rel = np.flatnonzero(f0_track.voiced[max(0, s_frame) : min(T_f0, e_frame)])
        v_start = max(0, s_frame) + int(voiced_rel[0]) if voiced_rel.size > 0 else int(ini_span.end_frame)
        fr_s = max(0, min(int(ini_span.start_frame) - 2, v_start - 3))
        fr_e = max(fr_s + 1, v_start)
        samp_s = max(0, int(round(fr_s * hop_raw)))
        samp_e = min(int(trimmed.size), max(samp_s + 256, int(round(fr_e * hop_raw))))
        if samp_e - samp_s < 256:
            return 0.0, True
        pre = _preemphasize_1d(trimmed[samp_s:samp_e])
        wins = np.lib.stride_tricks.sliding_window_view(pre, 256)[::64]
        spec2 = np.abs(np.fft.rfft(wins * _HANN_256, n=256, axis=1)) ** 2
        eff_f_scale = _estimate_vocal_tract_f_scale(f0_track, trimmed) if f_scale is None else float(f_scale)
        low_mask = (_FREQS_256 >= 1600.0 * eff_f_scale) & (_FREQS_256 <= 3300.0 * eff_f_scale)
        hi_mask = (_FREQS_256 >= 3500.0 * eff_f_scale) & (_FREQS_256 <= min(7800.0, 7200.0 * eff_f_scale))
        win_hi = np.sum(spec2[:, hi_mask], axis=1)
        k_top = min(spec2.shape[0], 2)
        top_idx = np.argpartition(win_hi, spec2.shape[0] - k_top)[-k_top:]
        sp_burst = np.maximum(0.0, np.mean(spec2[top_idx], axis=0) - 1.15 * p_bg)
        bg_hi = float(np.sum(p_bg[hi_mask])) + 1e-12
        burst_snr = float(np.mean(win_hi[top_idx])) / bg_hi
        if burst_snr < 1.5:
            return 0.0, True
        e_low = float(np.sum(sp_burst[low_mask])) + 1e-12
        e_hi = float(np.sum(sp_burst[hi_mask])) + 1e-12
        tilt_db = 10.0 * math.log10(e_hi / e_low)
        snr_conf = float(np.clip((burst_snr - 1.5) / 2.0, 0.0, 1.0))
        ch_minus_tr = snr_conf * float(np.clip((tilt_db - 6.2) * 0.55, -2.8, 2.8))
        return (-ch_minus_tr if expected_ini == "tr" else ch_minus_tr), True

    if not _flag("trch_clamp") and reverb_rt60_ms < REVERB_GUARD_MIN_RT60_MS:
        voiced_rel = np.flatnonzero(f0_track.voiced[max(0, s_frame) : min(T_f0, e_frame)])
        v_start = max(0, s_frame) + int(voiced_rel[0]) if voiced_rel.size > 0 else int(ini_span.end_frame)
        fr_s = max(0, int(ini_span.start_frame) - 1)
        fr_e = max(fr_s + 1, max(int(ini_span.end_frame), v_start))
        samp_s = max(0, int(round(fr_s * hop_raw)))
        samp_e = min(int(trimmed.size), max(samp_s + 256, int(round(fr_e * hop_raw + 160.0 * frame_time_scale))))
        seg = trimmed[samp_s:samp_e]
        if seg.size < 256:
            return 0.0, False
        return _trch_tilt_from_segment(seg, f0_track, trimmed, f_scale, expected_ini)

    floor_f = max(0, int(prev_syl_end_frame))
    search_s = max(floor_f, min(T_f0, int(s_frame)))
    search_e = max(search_s, min(T_f0, int(e_frame)))
    voiced_rel = np.flatnonzero(f0_track.voiced[search_s:search_e])
    v_start = search_s + int(voiced_rel[0]) if voiced_rel.size > 0 else int(ini_span.end_frame)
    if v_start <= floor_f:
        return 0.0, False

    fr_s = max(floor_f, min(int(ini_span.start_frame) - 1, v_start - 3))
    fr_e = max(fr_s + 1, v_start)
    samp_s = max(int(round(floor_f * hop_raw)), int(round(fr_s * hop_raw)))
    samp_e = min(int(trimmed.size), int(round(fr_e * hop_raw)))
    seg = trimmed[samp_s:samp_e]
    if seg.size < 256:
        return 0.0, False
    return _trch_tilt_from_segment(seg, f0_track, trimmed, f_scale, expected_ini, reverb_rt60_ms=reverb_rt60_ms)


def _trch_tilt_from_segment(
    seg: np.ndarray,
    f0_track: UtteranceF0Track,
    trimmed: np.ndarray,
    f_scale: float | None,
    expected_ini: str,
    *,
    reverb_rt60_ms: float = 0.0,
) -> tuple[float, bool]:
    wins = np.lib.stride_tricks.sliding_window_view(seg, 256)[::64]
    spec2 = np.abs(np.fft.rfft(wins * _HANN_256, n=256, axis=1)) ** 2
    tot_e = float(np.mean(np.sum(spec2[:, 1:], axis=1))) + 1e-12

    eff_f_scale = _estimate_vocal_tract_f_scale(f0_track, trimmed) if f_scale is None else float(f_scale)
    low_mask = (_FREQS_256 >= 1600.0 * eff_f_scale) & (_FREQS_256 <= 3300.0 * eff_f_scale)
    hi_mask = (_FREQS_256 >= 3500.0 * eff_f_scale) & (_FREQS_256 <= min(7800.0, 7200.0 * eff_f_scale))
    e_low = float(np.mean(np.sum(spec2[:, low_mask], axis=1))) + 1e-12
    e_hi = float(np.mean(np.sum(spec2[:, hi_mask], axis=1))) + 1e-12
    if (e_low + e_hi) / tot_e < 0.03:
        return 0.0, False

    tilt_db = 10.0 * math.log10(e_hi / e_low)
    if reverb_rt60_ms >= REVERB_GUARD_MIN_RT60_MS:
        tilt_db += 1.45
    # Palatal ch burst tilts higher (> 3.0 dB) than retroflex tr (< 2.5 dB)
    ch_minus_tr = float(np.clip((tilt_db - 2.8) * 0.35, -1.8, 1.8))
    return (-ch_minus_tr if expected_ini == "tr" else ch_minus_tr), True


def _spectral_centroid_and_lpc12_formants(
    seg: np.ndarray,
    f_scale: float,
    *,
    is_back_vowel: bool = False,
    is_low_a: bool = False,
    sr: int = SAMPLE_RATE,
) -> tuple[float, float, float, float, float, float, float]:
    """Compute pre-emphasized 512-FFT centroids, 8-order LPC ``(F2, F3)``, locus band ratios, and upper-band presence."""
    default_f2 = (960.0 if is_back_vowel else 1600.0) * f_scale
    default_f3 = 2700.0 * f_scale
    if seg.size < 140:
        return default_f2, default_f2, default_f2, default_f3, 0.0, 0.0, 0.0

    x = np.empty(seg.size, dtype=np.float64)
    x[0] = float(seg[0])
    x[1:] = seg[1:].astype(np.float64) - 0.95 * seg[:-1].astype(np.float64)
    w = x * np.hamming(x.size)
    if float(np.dot(w, w)) < 1e-10:
        return default_f2, default_f2, default_f2, default_f3, 0.0, 0.0, 0.0

    # Use 512-sample pre-closure spectrum so post-closure stop silence / burst tails never invert delta_cent
    sp = np.abs(np.fft.rfft(w, n=512)) ** 2
    tot_sp = float(np.sum(sp[1:])) + 1e-12
    upper_ratio = float(np.sum(sp[_FREQS_512 >= 750.0])) / tot_sp

    mid_band = (_FREQS_512 >= 1000.0 * f_scale) & (_FREQS_512 <= min(3500.0, 2700.0 * f_scale))
    back_band = (_FREQS_512 >= 620.0 * f_scale) & (_FREQS_512 <= min(2300.0, 1750.0 * f_scale))
    sc_mid = float(np.sum(_FREQS_512[mid_band] * sp[mid_band]) / (float(np.sum(sp[mid_band])) + 1e-12))
    sc_back = float(np.sum(_FREQS_512[back_band] * sp[back_band]) / (float(np.sum(sp[back_band])) + 1e-12))

    # Sub-band locus ratios:
    #   b0 [480..930 Hz] (back-vowel velar F2 / pharyngeal murmur)
    #   b1 [930..1450 Hz] (back-vowel alveolar F2 locus)
    #   b2 [1450..2080 Hz] (canonical ~1750 Hz alveolar stop/nasal locus)
    e_b0 = float(np.sum(sp[(_FREQS_512 >= 480.0 * f_scale) & (_FREQS_512 < 930.0 * f_scale)])) + 1e-12
    e_b1 = float(np.sum(sp[(_FREQS_512 >= 930.0 * f_scale) & (_FREQS_512 < 1450.0 * f_scale)])) + 1e-12
    e_b2 = float(np.sum(sp[(_FREQS_512 >= 1450.0 * f_scale) & (_FREQS_512 <= min(3400.0, 2080.0 * f_scale))])) + 1e-12
    back_alv_db = 10.0 * math.log10(e_b1 / e_b0)
    alv_locus_db = 10.0 * math.log10(e_b2 / e_b0)

    # 8-order Levinson-Durbin LPC root F2 + F3 estimation across full window w
    order = 8
    r = np.array([float(np.dot(w[: w.size - k], w[k:])) for k in range(order + 1)], dtype=np.float64)
    if r[0] <= 1e-10:
        sc_ref = sc_back if is_back_vowel else sc_mid
        return sc_mid, sc_back, sc_ref, default_f3, back_alv_db, alv_locus_db, upper_ratio
    a = np.zeros(order + 1, dtype=np.float64)
    a[0] = 1.0
    err = r[0]
    for i in range(1, order + 1):
        acc = r[i] + float(np.dot(a[1:i], r[i - 1 : 0 : -1]))
        k_val = float(np.clip(-acc / (err + 1e-12), -0.999, 0.999))
        a_new = a.copy()
        a_new[1:i] = a[1:i] + k_val * a[i - 1 : 0 : -1]
        a_new[i] = k_val
        a = a_new
        err *= max(1e-8, 1.0 - k_val * k_val)

    # Fast 512-pt FFT all-pole LPC spectral envelope peak-picking + parabolic interpolation (zero LAPACK eigensolve)
    if not _flag("lpc_fft_envelope"):
        roots = np.roots(a)
        roots = roots[np.imag(roots) >= 0.01]
        if roots.size == 0:
            sc_ref = sc_back if is_back_vowel else sc_mid
            return sc_mid, sc_back, sc_ref, default_f3, back_alv_db, alv_locus_db, upper_ratio
        angs = np.arctan2(np.imag(roots), np.real(roots)) * (float(sr) / (2.0 * np.pi))
        bws = -0.5 * (float(sr) / (2.0 * np.pi)) * np.log(np.maximum(np.abs(roots), 1e-6))
        formants = sorted(
            [float(f) for f, bw in zip(angs.tolist(), bws.tolist()) if (250.0 <= f <= 3500.0 and bw < 700.0)]
        )
        return _pick_f2_f3(formants, f_scale, is_back_vowel, sc_mid, sc_back, default_f3, back_alv_db, alv_locus_db, upper_ratio)

    a_spec = np.fft.rfft(a, n=512)
    env_log = -np.log(a_spec.real * a_spec.real + a_spec.imag * a_spec.imag + 1e-12)
    pk_bins = np.flatnonzero((env_log[1:-1] >= env_log[:-2]) & (env_log[1:-1] > env_log[2:])) + 1
    if pk_bins.size == 0:
        sc_ref = sc_back if is_back_vowel else sc_mid
        return sc_mid, sc_back, sc_ref, default_f3, back_alv_db, alv_locus_db, upper_ratio

    bin_hz = float(sr) / 512.0
    formants: list[float] = []
    for k in pk_bins.tolist():
        ym = float(env_log[k - 1])
        y0 = float(env_log[k])
        yp = float(env_log[k + 1])
        sharpness = 2.0 * y0 - ym - yp
        if sharpness <= 0.0025:
            continue
        denom = ym - 2.0 * y0 + yp
        delta = float(np.clip(0.5 * (ym - yp) / denom, -0.5, 0.5)) if abs(denom) > 1e-9 else 0.0
        f_hz = (float(k) + delta) * bin_hz
        if 250.0 <= f_hz <= 3500.0:
            formants.append(f_hz)
    if not formants:
        sc_ref = sc_back if is_back_vowel else sc_mid
        return sc_mid, sc_back, sc_ref, default_f3, back_alv_db, alv_locus_db, upper_ratio
    return _pick_f2_f3(formants, f_scale, is_back_vowel, sc_mid, sc_back, default_f3, back_alv_db, alv_locus_db, upper_ratio)


def _pick_f2_f3(
    formants: list[float],
    f_scale: float,
    is_back_vowel: bool,
    sc_mid: float,
    sc_back: float,
    default_f3: float,
    back_alv_db: float,
    alv_locus_db: float,
    upper_ratio: float,
) -> tuple[float, float, float, float, float, float, float]:
    f2_floor = (740.0 if is_back_vowel else 820.0) * f_scale
    f2_max = (2100.0 if is_back_vowel else 2950.0) * f_scale
    f2_pool = [f for f in formants if 820.0 * f_scale <= f <= f2_max]
    if len(formants) >= 2 and formants[0] < 920.0 * f_scale and formants[1] <= f2_max:
        f2_hz = formants[1]
    elif f2_pool:
        f2_hz = f2_pool[0]
    else:
        back_pool = [f for f in formants if f2_floor <= f <= f2_max] if is_back_vowel else []
        f2_hz = back_pool[0] if back_pool else (sc_back if is_back_vowel else sc_mid)

    higher_f3 = [f for f in formants if f >= max(1950.0 * f_scale, f2_hz + 160.0 * f_scale)]
    f3_hz = higher_f3[0] if higher_f3 else max(f2_hz + 1000.0 * f_scale, default_f3)
    return sc_mid, sc_back, f2_hz, f3_hz, back_alv_db, alv_locus_db, upper_ratio


def _compute_coda_dsp_cues(
    trimmed: np.ndarray | None,
    frame_time_scale: float,
    syl: SyllablePhones,
    r_start: int,
    r_end: int,
    coda_start_frame: int,
    f0_track: UtteranceF0Track,
    coda_end_bound_frame: int | None = None,
    *,
    f_scale: float | None = None,
    reverb_rt60_ms: float = 0.0,
) -> dict[str, float]:
    """Compute lightweight DSP final-coda cues with steady-state anchor, fast FFT-LPC F2/F3 pinch, and closure locus."""
    neutral = {
        "active": 0.0,
        "stop_cliff": 0.0,
        "nasal_murmur": 0.0,
        "delta_cent": 0.0,
        "delta_back_cent": 0.0,
        "f2_pre": 1600.0,
        "delta_f2": 0.0,
        "pinch_hz": 1100.0,
        "mur_back_alv_db": 0.0,
        "delta_back_alv_db": 0.0,
        "mur_alv_locus_db": 0.0,
    }
    if trimmed is None or trimmed.size < 400:
        return neutral

    is_reverb = reverb_rt60_ms >= REVERB_GUARD_MIN_RT60_MS
    hop_raw = float(WAV2VEC2_HOP_SAMPLES) * float(frame_time_scale)
    eff_f_scale = _estimate_vocal_tract_f_scale(f0_track, trimmed) if f_scale is None else float(f_scale)
    T_f0 = int(f0_track.rms.size)
    is_back = syl.nucleus in _BACK_ROUNDED_VOWELS
    is_low_a = syl.nucleus in _LOW_A_VOWELS

    # Anchor s0 in steady-state vowel core [0.22 .. 0.52] across all consonant onsets so onset-to-vowel
    # locus transitions (labial b-/m-, lateral l-, palatal nh-/ch-/tr-, velar k-) never bleed into s0.
    v_end = max(r_start + 1, min(r_end, coda_start_frame))
    v_span = float(v_end - r_start)
    if syl.initial != "∅" and v_span >= 4.0 and (_flag("s0_anchor_all_onsets") or is_reverb):
        s0_start = max(0, int(round((r_start + 0.22 * v_span) * hop_raw)))
        s0_end = min(
            int(trimmed.size),
            max(s0_start + 256, int(round((r_start + 0.52 * v_span) * hop_raw + 120.0 * frame_time_scale))),
        )
    elif syl.initial in ("nh", "ch", "tr") and not _flag("s0_anchor_all_onsets"):
        s0_start = max(0, int(round((r_start + 0.25 * v_span) * hop_raw)))
        s0_end = min(int(trimmed.size), max(s0_start + 256, int(round((r_start + 0.55 * v_span) * hop_raw + 120.0 * frame_time_scale))))
    else:
        mid_frame = (r_start + v_end) // 2
        s0_start = max(0, int(round(r_start * hop_raw)))
        s0_end = min(int(trimmed.size), max(s0_start + 256, int(round(mid_frame * hop_raw + 180.0 * frame_time_scale))))

    s1_start = max(s0_start, int(round(max(r_start, coda_start_frame - 2) * hop_raw)))
    s1_end = min(int(trimmed.size), max(s1_start + 220, int(round(coda_start_frame * hop_raw + 200.0 * frame_time_scale))))
    bound_f = max(r_end, coda_start_frame + 1) if coda_end_bound_frame is None else max(coda_start_frame + 1, coda_end_bound_frame)
    mur_start = max(s1_start, int(round(max(float(r_start) + 1.0, float(coda_start_frame) - 0.2) * hop_raw)))
    mur_end = min(int(trimmed.size), max(mur_start + 240, int(round(min(float(bound_f) + 0.6, float(coda_start_frame) + 2.6) * hop_raw))))

    s0_seg = trimmed[s0_start:s0_end]
    sc0, scb0, f2_0, _f3_0, badb0, _aldb0, up_ratio = _spectral_centroid_and_lpc12_formants(
        s0_seg, eff_f_scale, is_back_vowel=is_back, is_low_a=is_low_a
    )
    if up_ratio < 0.002:
        return neutral
    sc1, scb1, f2_1, f3_1, badb1, aldb1, _ = _spectral_centroid_and_lpc12_formants(
        trimmed[s1_start:s1_end], eff_f_scale, is_back_vowel=is_back, is_low_a=is_low_a
    )
    if mur_end - mur_start >= 140:
        _scm, _scbm, _f2m, _f3m, mur_back_alv_db, mur_alv_locus_db, _ = _spectral_centroid_and_lpc12_formants(
            trimmed[mur_start:mur_end], eff_f_scale, is_back_vowel=is_back, is_low_a=is_low_a
        )
    else:
        mur_back_alv_db, mur_alv_locus_db = badb1, aldb1

    # (a) Stop closure post-peak RMS decay cliff
    rms_win = f0_track.rms[max(0, min(T_f0 - 1, r_start)) : min(T_f0, min(bound_f, r_end) + 3)]
    if rms_win.size >= 2:
        pk_i = int(np.argmax(rms_win))
        pk_v = float(rms_win[pk_i]) + 1e-7
        aft_i = min(int(rms_win.size) - 1, pk_i + 3)
        rms_ratio_3 = float(rms_win[aft_i]) / pk_v
    else:
        rms_ratio_3 = 0.5
    if is_reverb:
        rms_ratio_3 = max(0.0, rms_ratio_3 - 0.14)
    n_v_rime = int(np.count_nonzero(f0_track.voiced[max(0, r_start) : min(T_f0, r_end)]))
    stop_cliff = float(np.clip((0.52 - rms_ratio_3) * 1.9 + np.clip((9.5 - float(n_v_rime)) * 0.14, -0.5, 0.7), -1.6, 1.6))

    # (b) Nasal Murmur Energy Ratio (180–480 Hz vs 750–2500 Hz in final 45% of rime)
    nm_s = max(0, int(round((r_start + 0.55 * max(1, r_end - r_start)) * hop_raw)))
    nm_e = min(int(trimmed.size), max(nm_s + 256, int(round(min(bound_f, r_end) * hop_raw))))
    nm_seg = trimmed[nm_s:nm_e]
    if nm_seg.size >= 160:
        n_fft_nm = max(512, _next_fast_fft_len(int(nm_seg.size)))
        sp_nm = np.abs(np.fft.rfft(nm_seg * np.hanning(nm_seg.size), n=n_fft_nm)) ** 2
        if is_reverb and s0_seg.size >= 160:
            sp_s0_nm = np.abs(np.fft.rfft(s0_seg * np.hanning(s0_seg.size), n=n_fft_nm)) ** 2
            sp_s0_nm *= float(nm_seg.size) / float(max(1, s0_seg.size))
            sp_nm = np.maximum(0.0, sp_nm - 0.28 * sp_s0_nm)
        f_nm = np.fft.rfftfreq(n_fft_nm, 1.0 / float(SAMPLE_RATE))
        e_murmur = float(np.sum(sp_nm[(f_nm >= 180.0) & (f_nm <= 480.0 * eff_f_scale)])) + 1e-12
        e_oral = float(np.sum(sp_nm[(f_nm >= 750.0 * eff_f_scale) & (f_nm <= 2500.0 * eff_f_scale)])) + 1e-12
        nm_db = 10.0 * math.log10(e_murmur / e_oral)
        nasal_murmur = float(np.clip((nm_db - 4.5) * 0.11, -1.4, 1.6))
    else:
        nasal_murmur = 0.0

    return {
        "active": 1.0,
        "stop_cliff": stop_cliff,
        "nasal_murmur": nasal_murmur,
        "delta_cent": (sc1 - sc0) / eff_f_scale,
        "delta_back_cent": (scb1 - scb0) / eff_f_scale,
        "f2_pre": f2_1 / eff_f_scale,
        "delta_f2": (f2_1 - f2_0) / eff_f_scale,
        "pinch_hz": max(80.0, (f3_1 - f2_1) / eff_f_scale),
        "mur_back_alv_db": mur_back_alv_db,
        "delta_back_alv_db": mur_back_alv_db - badb0,
        "mur_alv_locus_db": mur_alv_locus_db,
    }


def _adjust_tone_cues_for_reverb(
    track: UtteranceF0Track,
    start_frame: int,
    end_frame: int,
    cues: SyllableToneCues,
    reverb_rt60_ms: float,
) -> SyllableToneCues:
    """Gate false comb-filtered ``mid_creak_jitter`` on smooth gliding tones when ``RT60 >= 240 ms``."""
    if reverb_rt60_ms < REVERB_GUARD_MIN_RT60_MS or cues.mid_creak_jitter <= 0.06:
        return cues
    T = int(track.rms.size)
    s = max(0, min(max(0, T - 1), int(start_frame)))
    e = max(s + 1, min(T, int(end_frame)))
    span_len = e - s
    if span_len < 5:
        return cues
    rms_sub = track.rms[s:e]
    m0 = max(1, int(round(0.22 * span_len)))
    m1 = min(span_len - 1, max(m0 + 1, int(round(0.78 * span_len))))
    edge_rms = min(float(np.max(rms_sub[:m0])), float(np.max(rms_sub[m1:])))
    mid_min_rms = float(np.min(rms_sub[m0:m1]))
    mid_rms_ratio = mid_min_rms / max(edge_rms, 1e-6)
    if mid_rms_ratio < 0.55:
        return cues
    amp_gate = float(np.clip((0.80 - mid_rms_ratio) / 0.28, 0.10, 1.0))
    return SyllableToneCues(
        late_rise_st=cues.late_rise_st,
        mid_creak_jitter=round(float(cues.mid_creak_jitter) * amp_gate, 4),
        final_glottal_cutoff=cues.final_glottal_cutoff,
        end_minus_start_st=cues.end_minus_start_st,
        voiced_frames=cues.voiced_frames,
        first_half_slope_st=cues.first_half_slope_st,
        second_half_rise_st=cues.second_half_rise_st,
    )


def _apply_northern_tone_cues_fusion(
    raw_tone_lp: np.ndarray,
    cues: SyllableToneCues,
    is_checked_coda: bool,
    f0_feat: np.ndarray | None = None,
    *,
    is_consonant_coda: bool = False,
    reverb_rt60_ms: float = 0.0,
) -> np.ndarray:
    """Fuse 6-class Northern tone log-probs with phonotactic & deterministic F0/voice-quality rules.

    Implements:
      - Rule A: Checked-stop phonotactic mask (``-p, -t, -c, -ch`` -> ``[0, 1, 3, 4] = -30.0``,
        sharpening ``sắc [2]`` vs ``nặng [5]`` with log-softmax over ``{2, 5}``).
      - Rule B: Abrupt short monotonic low-fall ``nặng [21ʔ]`` vs ``hỏi [313]`` (incl. child-VTLN terminal minimum).
      - Rule C: Open/off-glide rime (``not is_consonant_coda``) mid-trough laryngealized inflection
        ``ngã [32ʔ4]`` vs ``nặng [21ʔ]`` (leaving nasal-coda ``nặng`` untouched).
      - Rule F: Smooth onset-rising ``sắc [35]`` vs broken ``ngã [32ʔ4]``.
    """
    adj = np.asarray(raw_tone_lp, dtype=np.float64).copy()

    # Rule A: Checked-stop phonotactic constraint ({sắc [2], nặng [5]} only)
    if is_checked_coda and not _flag("tone_rule_a"):
        return adj.astype(np.float32)
    if is_checked_coda:
        if cues.voiced_frames >= 3:
            f_mean = float(f0_feat[0]) if (f0_feat is not None and f0_feat.size >= 5) else 0.0
            f_slope = float(f0_feat[1]) if (f0_feat is not None and f0_feat.size >= 5) else 0.0
            sac_vs_nang = float(
                np.clip(1.15 * f_mean + 0.55 * f_slope + 0.18 * cues.end_minus_start_st, -1.4, 1.4)
            )
            adj[2] += 0.50 * sac_vs_nang
            adj[5] -= 0.50 * sac_vs_nang
        m25 = max(float(adj[2]), float(adj[5]))
        lse25 = m25 + math.log(math.exp(float(adj[2]) - m25) + math.exp(float(adj[5]) - m25))
        out_chk = np.full(6, -30.0, dtype=np.float32)
        out_chk[2] = np.float32(adj[2] - lse25)
        out_chk[5] = np.float32(adj[5] - lse25)
        return out_chk

    if cues.voiced_frames < 5:
        return adj.astype(np.float32)

    f_mean = float(f0_feat[0]) if (f0_feat is not None and f0_feat.size >= 5) else 0.0
    curvature = float(f0_feat[2]) if (f0_feat is not None and f0_feat.size >= 5) else 0.0
    min_pos = float(f0_feat[3]) if (f0_feat is not None and f0_feat.size >= 5) else 0.0
    glottal_drop = float(f0_feat[4]) if (f0_feat is not None and f0_feat.size >= 5) else 0.0

    # Rule B: Abrupt short monotonic low-fall nặng(6) [21ʔ] vs hỏi(4) [313]
    cutoff_min = 0.20 if cues.voiced_frames <= 10 else 0.32
    has_terminal_min = f0_feat is not None and f0_feat.size >= 5 and min_pos >= 0.28 and curvature <= 0.35
    if not _flag("tone_rule_b"):
        # v2.0.0 rule: strong terminal cutoff with short voiced span & monotonic low fall -> nặng(6)
        if cues.late_rise_st <= 0.25 and cues.end_minus_start_st <= -2.2 and cues.final_glottal_cutoff >= cutoff_min:
            short_gate = 1.25 if cues.voiced_frames <= 10 else 0.70
            nang_boost = min(
                1.65,
                short_gate * (0.85 * cues.final_glottal_cutoff + 0.26 * max(0.0, -cues.end_minus_start_st - 1.8)),
            )
            adj[5] += nang_boost
            adj[3] -= 0.55 * nang_boost
            adj[4] -= 0.70 * nang_boost
    elif cues.late_rise_st <= 0.25 and cues.end_minus_start_st <= -2.0 and cues.final_glottal_cutoff >= cutoff_min:
        short_gate = 1.45 if cues.voiced_frames <= 10 else 0.75
        term_bonus = 0.45 if has_terminal_min else 0.0
        nang_boost = min(
            2.25,
            short_gate * (0.95 * cues.final_glottal_cutoff + 0.30 * max(0.0, -cues.end_minus_start_st - 1.5))
            + term_bonus,
        )
        adj[5] += nang_boost
        adj[3] -= 0.78 * nang_boost
        adj[4] -= 0.80 * nang_boost
    elif (
        has_terminal_min
        and cues.voiced_frames <= 12
        and cues.second_half_rise_st <= 0.15
        and cues.end_minus_start_st <= -1.25
    ):
        adj[5] += 0.55
        adj[3] -= 0.45
        adj[4] -= 0.45

    # Rule C: Open/off-glide rime mid-trough laryngealized inflection ngã [32ʔ4] vs nặng [21ʔ].
    # Guards smooth low-register regional [212] nặng by requiring ngã to be competitive against modal tones
    # in raw_tone_lp plus mid/upper register (f_mean >= -0.12), interior mid-trough, and voice constriction.
    best_modal_lp = max(float(raw_tone_lp[0]), float(raw_tone_lp[1]), float(raw_tone_lp[2]), float(raw_tone_lp[3]))
    nga_is_competitive = (
        float(raw_tone_lp[4]) >= best_modal_lp + 0.15
        and (float(raw_tone_lp[5]) - float(raw_tone_lp[4])) <= 3.80
    ) or (
        float(raw_tone_lp[4]) >= float(np.max(raw_tone_lp)) - 1.20
        and float(raw_tone_lp[4]) >= float(raw_tone_lp[3]) - 0.15
    )
    has_mid_trough_inflection = (
        _flag("tone_rule_c")
        and not is_consonant_coda
        and nga_is_competitive
        and cues.first_half_slope_st <= -0.80
        and cues.second_half_rise_st >= 0.78
        and cues.late_rise_st >= 0.88
        and (
            f0_feat is None
            or (
                f_mean >= -0.12
                and -0.10 <= min_pos <= 0.24
                and curvature >= 0.28
                and (cues.mid_creak_jitter >= 0.22 or glottal_drop >= 0.07)
            )
        )
    )
    has_laryngeal_creak = _flag("tone_rule_c") and (
        (cues.mid_creak_jitter >= 0.22)
        or (has_mid_trough_inflection and float(raw_tone_lp[5]) > max(-1.8, float(raw_tone_lp[3]) + 0.6))
    )
    if has_mid_trough_inflection:
        nang_pen = min(2.60, 1.15 + 0.75 * max(0.0, cues.second_half_rise_st - 0.75))
        adj[5] -= nang_pen
        if has_laryngeal_creak:
            nga_transfer = min(2.45, max(0.0, float(raw_tone_lp[5]) - float(raw_tone_lp[4])) * 0.68 + 0.50)
            adj[4] += nga_transfer
            adj[5] -= 0.45 * nga_transfer
            adj[2] -= 0.75

    # Post-trough pitch rise (>= +2.0 st) rules out monotonic nặng(6)
    if cues.late_rise_st >= 2.0:
        rise_ev = min(1.40, 0.35 * (cues.late_rise_st - 1.6))
        adj[5] -= rise_ev

    # Mid-syllable periodicity creak favors ngã(5); smooth modal dipping [313] favors hỏi(4)
    if cues.mid_creak_jitter >= 0.24 and cues.late_rise_st >= 1.8:
        if _flag("tone_rule_c"):
            adj[4] += min(0.85, 1.15 * (cues.mid_creak_jitter - 0.18))
        else:
            adj[4] += min(0.75, 1.10 * (cues.mid_creak_jitter - 0.18))
    elif (
        cues.voiced_frames >= 10
        and cues.late_rise_st >= 2.4
        and cues.mid_creak_jitter <= 0.08
        and not has_laryngeal_creak
        and (f0_feat is None or (curvature >= 0.55 and glottal_drop <= 0.26 and cues.end_minus_start_st <= 2.25))
    ):
        adj[3] += 1.05
        adj[4] -= 1.35
    elif (
        cues.mid_creak_jitter <= 0.14
        and cues.late_rise_st >= 2.2
        and not has_laryngeal_creak
        and (f0_feat is None or curvature >= 0.45)
    ):
        adj[3] += 0.45

    # Rule F: Smooth onset-rising sắc [35] vs broken ngã [32ʔ4]
    if (
        _flag("tone_rule_f")
        and cues.first_half_slope_st >= -0.45
        and cues.second_half_rise_st >= 1.00
        and cues.end_minus_start_st >= 1.60
        and cues.mid_creak_jitter <= 0.14
        and (f0_feat is None or (min_pos <= -0.15 and glottal_drop <= 0.30))
    ):
        adj[2] += 0.85
        adj[4] -= 0.95

    # Reverb tail-smear de-biasing (RT60 >= 240 ms only): room reverberation muffles second-half
    # tone_hidden states, systematically drifting tone_classifier toward nặng [5] on rising hỏi [313]
    # and modal low-falling huyền [21].
    if reverb_rt60_ms >= REVERB_GUARD_MIN_RT60_MS:
        if cues.late_rise_st >= 1.35 and cues.second_half_rise_st >= 1.05 and cues.final_glottal_cutoff <= 0.22:
            adj[5] -= min(2.45, 1.05 + 0.45 * cues.late_rise_st)
            if cues.mid_creak_jitter <= 0.16 and not has_laryngeal_creak:
                adj[3] += 1.05
                adj[4] -= 0.45
        elif (
            -3.50 <= cues.end_minus_start_st <= -0.10
            and cues.late_rise_st <= 1.15
            and cues.mid_creak_jitter <= 0.16
            and cues.final_glottal_cutoff <= 0.25
            and float(raw_tone_lp[1]) >= float(np.max(raw_tone_lp)) - 3.20
        ):
            adj[1] += 0.95
            adj[5] -= 0.65

    # Renormalize in log-probability space
    m = float(np.max(adj))
    adj = adj - (m + math.log(float(np.sum(np.exp(adj - m)))))
    return adj.astype(np.float32)


def pool_tone_span_numpy(tone_hidden_2d: np.ndarray, start_frame: int, end_frame: int) -> np.ndarray:
    """Exact NumPy counterpart of ``NorthernToneHead.pool_span`` -> ``float32[512]``."""
    T = int(tone_hidden_2d.shape[0])
    s = max(0, min(T - 1, int(start_frame)))
    e = max(s + 1, min(T, int(end_frame)))
    seg = tone_hidden_2d[s:e]
    mean_all = np.mean(seg, axis=0, dtype=np.float32)
    L = int(seg.shape[0])
    if L >= 2:
        mid = L // 2
        first_half = np.mean(seg[:mid], axis=0, dtype=np.float32)
        second_half = np.mean(seg[mid:], axis=0, dtype=np.float32)
        delta = (second_half - first_half).astype(np.float32)
    else:
        delta = np.zeros_like(mean_all)
    return np.concatenate([mean_all, delta], axis=-1).astype(np.float32)


AcousticBackend = Callable[[np.ndarray], tuple[np.ndarray, np.ndarray]]
ToneClassifierBackend = Callable[[np.ndarray, np.ndarray], np.ndarray]


class OnnxPronunciationRuntime:
    """Low-latency thread-tuned ONNX Runtime loader for ``wav2vec2-vi-north-pron-v2``."""

    def __init__(
        self,
        model_dir: str | Path,
        prefer_quantized: bool = True,
        intra_op_threads: int | None = None,
    ) -> None:
        import onnxruntime as ort

        self.model_dir = Path(model_dir)
        int8_path = self.model_dir / "wav2vec2_phoneme_tone.int8.onnx"
        fp32_path = self.model_dir / "wav2vec2_phoneme_tone.onnx"
        tone_cls_path = self.model_dir / "tone_classifier.onnx"
        vocab_path = self.model_dir / "vocab.json"
        calib_path = self.model_dir / "calibration.json"

        if prefer_quantized and int8_path.is_file():
            self.acoustic_onnx_path = int8_path
        elif fp32_path.is_file():
            self.acoustic_onnx_path = fp32_path
        elif int8_path.is_file():
            self.acoustic_onnx_path = int8_path
        else:
            raise FileNotFoundError(f"Missing Wav2Vec2 ONNX weights in {self.model_dir}")

        if not tone_cls_path.is_file():
            raise FileNotFoundError(f"Missing tone_classifier.onnx in {self.model_dir}")

        default_threads = min(4, os.cpu_count() or 2)
        eff_threads = max(1, int(default_threads if intra_op_threads is None else intra_op_threads))

        acoustic_opts = ort.SessionOptions()
        acoustic_opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        acoustic_opts.intra_op_num_threads = eff_threads
        acoustic_opts.inter_op_num_threads = 1
        acoustic_opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        acoustic_opts.add_session_config_entry("session.intra_op.allow_spinning", "0")
        acoustic_opts.add_session_config_entry("session.inter_op.allow_spinning", "0")

        # Tiny 356 KB MLP runs fastest single-threaded with zero threadpool wake/spin overhead
        tone_opts = ort.SessionOptions()
        tone_opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        tone_opts.intra_op_num_threads = 1
        tone_opts.inter_op_num_threads = 1
        tone_opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        tone_opts.add_session_config_entry("session.intra_op.allow_spinning", "0")
        tone_opts.add_session_config_entry("session.inter_op.allow_spinning", "0")

        providers = ["CPUExecutionProvider"]
        self.acoustic_session = ort.InferenceSession(
            str(self.acoustic_onnx_path),
            sess_options=acoustic_opts,
            providers=providers,
        )
        self.tone_session = ort.InferenceSession(
            str(tone_cls_path),
            sess_options=tone_opts,
            providers=providers,
        )

        self.vocab = list(PHONEME_VOCAB)
        if vocab_path.is_file():
            loaded_v = json.loads(vocab_path.read_text(encoding="utf-8"))
            if isinstance(loaded_v, dict) and "vocab" in loaded_v:
                self.vocab = list(loaded_v["vocab"])
            elif isinstance(loaded_v, list):
                self.vocab = list(loaded_v)

        if calib_path.is_file():
            calib_raw = json.loads(calib_path.read_text(encoding="utf-8"))
            thr_dict = calib_raw.get("thresholds", calib_raw)
            self.thresholds = PronunciationThresholds.from_dict(thr_dict)
            self.model_id = str(calib_raw.get("modelId", DEFAULT_PRON_MODEL_ID))
        else:
            self.thresholds = PronunciationThresholds(calibrated=False)
            self.model_id = DEFAULT_PRON_MODEL_ID

    def infer_acoustic(self, waveform_1d: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        inp = np.asarray(waveform_1d, dtype=np.float32).reshape(1, -1)
        ctc_log_probs, tone_hidden = self.acoustic_session.run(None, {"input_values": inp})
        return np.asarray(ctc_log_probs[0], dtype=np.float32), np.asarray(tone_hidden[0], dtype=np.float32)

    def infer_tones(self, pooled_hidden_2d: np.ndarray, f0_features_2d: np.ndarray) -> np.ndarray:
        out = self.tone_session.run(
            None,
            {
                "pooled_hidden": np.asarray(pooled_hidden_2d, dtype=np.float32),
                "f0_features": np.asarray(f0_features_2d, dtype=np.float32),
            },
        )[0]
        return np.asarray(out, dtype=np.float32)


class PronunciationScorer:
    """Forced-Alignment + GOP + DSP-Fused Competitor Scorer for Northern Vietnamese Pronunciation."""

    def __init__(
        self,
        acoustic_fn: Callable[[np.ndarray], tuple[np.ndarray, np.ndarray]],
        tone_fn: Callable[[np.ndarray, np.ndarray], np.ndarray],
        thresholds: PronunciationThresholds | None = None,
        model_id: str = DEFAULT_PRON_MODEL_ID,
    ) -> None:
        self._acoustic_fn = acoustic_fn
        self._tone_fn = tone_fn
        self.thresholds = thresholds or PronunciationThresholds()
        self.model_id = model_id

    @classmethod
    def from_model_dir(
        cls,
        model_dir: str | Path,
        prefer_quantized: bool = True,
        intra_op_threads: int | None = None,
    ) -> "PronunciationScorer":
        rt = OnnxPronunciationRuntime(
            model_dir=model_dir,
            prefer_quantized=prefer_quantized,
            intra_op_threads=intra_op_threads,
        )
        scorer = cls(
            acoustic_fn=rt.infer_acoustic,
            tone_fn=rt.infer_tones,
            thresholds=rt.thresholds,
            model_id=rt.model_id,
        )
        scorer.warmup()
        return scorer

    def warmup(self) -> None:
        dummy = (0.04 * np.sin(2.0 * np.pi * 200.0 * np.arange(8000, dtype=np.float32) / SAMPLE_RATE)).astype(np.float32)
        ctc_lp, tone_h = self._acoustic_fn(dummy)
        T = max(1, int(tone_h.shape[0]))
        pooled = pool_tone_span_numpy(tone_h, 0, T).reshape(1, -1)
        f0_dummy = np.zeros((1, 5), dtype=np.float32)
        self._tone_fn(pooled, f0_dummy)

    def _extract_features_with_reverb(
        self,
        samples: np.ndarray,
    ) -> tuple[np.ndarray, np.ndarray, UtteranceF0Track, int, np.ndarray, float, float]:
        trimmed, trim_offset, reverb_rt60_ms = _condition_and_trim_16k_with_reverb(samples, SAMPLE_RATE)
        # 1. Track unwarped F0 contour BEFORE Wav2Vec2 so true speaker F0 & tones are preserved
        raw_f0_track = track_utterance_f0(trimmed, num_frames=None, sr=SAMPLE_RATE)
        # 2. Target-blind 2D Child-VTLN & cepstral formant normalization
        acoustic_wav, time_scale = normalize_child_acoustic_2d_16k(trimmed, raw_f0_track, SAMPLE_RATE)
        ctc_log_probs, tone_hidden = self._acoustic_fn(acoustic_wav)
        T = int(ctc_log_probs.shape[0])
        f0_track = resample_f0_track(raw_f0_track, T)
        return ctc_log_probs, tone_hidden, f0_track, trim_offset, trimmed, time_scale, reverb_rt60_ms

    def _extract_features(
        self,
        samples: np.ndarray,
    ) -> tuple[np.ndarray, np.ndarray, UtteranceF0Track, int, np.ndarray, float]:
        return self._extract_features_with_reverb(samples)[:6]

    def _extract_features_auto(
        self,
        samples: np.ndarray,
    ) -> tuple[np.ndarray, np.ndarray, UtteranceF0Track, int, np.ndarray, float, float]:
        if (
            type(self)._extract_features is PronunciationScorer._extract_features
            and "_extract_features" not in self.__dict__
        ):
            return self._extract_features_with_reverb(samples)
        ctc_lp, tone_h, f0_track, trim_offset, trimmed_ref, t_scale = self._extract_features(samples)
        return ctc_lp, tone_h, f0_track, trim_offset, trimmed_ref, t_scale, 0.0

    def _prepare_candidate_alignment(
        self,
        ctc_log_probs: np.ndarray,
        tone_hidden: np.ndarray,
        f0_track: UtteranceF0Track,
        syllables: list[SyllablePhones],
        *,
        reverb_rt60_ms: float = 0.0,
    ) -> tuple[
        list[tuple[int, int]],
        list[list[AlignedTokenSpan]],
        list[tuple[int, int]],
        list[SyllableToneCues],
        np.ndarray,
        np.ndarray,
    ]:
        syl_spans, per_syl_tokens = ctc_viterbi_forced_align(ctc_log_probs, syllables)
        n_syl = len(syllables)
        pooled_list: list[np.ndarray] = []
        f0_feat_list: list[np.ndarray] = []
        rime_spans: list[tuple[int, int]] = []
        cues_list: list[SyllableToneCues] = []

        for s_idx, syl in enumerate(syllables):
            s_frame, e_frame = syl_spans[s_idx]
            toks = per_syl_tokens[s_idx]
            next_start = per_syl_tokens[s_idx + 1][0].start_frame if (s_idx + 1 < n_syl) else None
            next_zero = (s_idx + 1 < n_syl) and (syllables[s_idx + 1].initial == "∅")
            r_start, r_end = compute_rime_span(
                syl,
                s_frame,
                e_frame,
                toks,
                ctc_log_probs=ctc_log_probs,
                f0_track=f0_track,
                next_syl_start_frame=next_start,
                next_syl_zero_onset=next_zero,
                reverb_rt60_ms=reverb_rt60_ms,
            )
            rime_spans.append((r_start, r_end))
            pooled_list.append(pool_tone_span_numpy(tone_hidden, r_start, r_end))
            f0_feat_list.append(extract_syllable_f0_features(f0_track, r_start, r_end))
            raw_cues = extract_syllable_tone_cues(f0_track, r_start, r_end)
            cues_list.append(_adjust_tone_cues_for_reverb(f0_track, r_start, r_end, raw_cues, reverb_rt60_ms))

        return (
            syl_spans,
            per_syl_tokens,
            rime_spans,
            cues_list,
            np.stack(pooled_list, axis=0),
            np.stack(f0_feat_list, axis=0),
        )

    def _score_syllables_from_features(
        self,
        ctc_log_probs: np.ndarray,
        tone_hidden: np.ndarray,
        f0_track: UtteranceF0Track,
        trim_offset: int,
        target_text: str,
        learner_profile: str = "NORTH_STANDARD",
        *,
        trimmed_samples: np.ndarray | None = None,
        frame_time_scale: float | None = None,
        precomputed_alignment: tuple[Any, ...] | None = None,
        reverb_rt60_ms: float = 0.0,
    ) -> tuple[list[SyllableScore], float]:
        profile = (learner_profile or "NORTH_STANDARD").strip().upper()
        if profile not in LEARNER_PROFILES:
            raise ValueError(f"INVALID_LEARNER_PROFILE: {learner_profile!r}")
        is_ethnic = profile == "ETHNIC_MINORITY"
        is_reverb = reverb_rt60_ms >= REVERB_GUARD_MIN_RT60_MS
        thr = self.thresholds

        eff_time_scale = 1.0 if frame_time_scale is None else float(frame_time_scale)
        utterance_f_scale = (
            _estimate_vocal_tract_f_scale(f0_track, trimmed_samples) if trimmed_samples is not None else None
        )

        if precomputed_alignment is not None:
            if len(precomputed_alignment) >= 7:
                syllables, syl_spans, per_syl_tokens, rime_spans, cues_list, tone_log_probs_mat, f0_mat = (
                    precomputed_alignment[:7]
                )
            else:
                syllables, syl_spans, per_syl_tokens, rime_spans, cues_list, tone_log_probs_mat = precomputed_alignment
                f0_mat = np.stack(
                    [extract_syllable_f0_features(f0_track, rs, re_) for (rs, re_) in rime_spans],
                    axis=0,
                )
        else:
            syllables = g2p_phrase(target_text)
            if not syllables:
                raise ValueError("EMPTY_TARGET_TEXT")
            if is_reverb and "_prepare_candidate_alignment" not in self.__dict__:
                syl_spans, per_syl_tokens, rime_spans, cues_list, pooled_mat, f0_mat = (
                    self._prepare_candidate_alignment(
                        ctc_log_probs,
                        tone_hidden,
                        f0_track,
                        syllables,
                        reverb_rt60_ms=reverb_rt60_ms,
                    )
                )
            else:
                syl_spans, per_syl_tokens, rime_spans, cues_list, pooled_mat, f0_mat = (
                    self._prepare_candidate_alignment(
                        ctc_log_probs,
                        tone_hidden,
                        f0_track,
                        syllables,
                    )
                )
            tone_log_probs_mat = self._tone_fn(pooled_mat, f0_mat)

        T = int(ctc_log_probs.shape[0])
        n_syl_tot = len(syllables)
        results: list[SyllableScore] = []
        total_phrase_ll = 0.0

        for s_idx, syl in enumerate(syllables):
            s_frame, e_frame = syl_spans[s_idx]
            r_start, r_end = rime_spans[s_idx]
            toks = per_syl_tokens[s_idx]

            prev_syl_bound = per_syl_tokens[s_idx - 1][-1].end_frame if s_idx > 0 else 0
            next_syl_bound = per_syl_tokens[s_idx + 1][0].start_frame if (s_idx + 1 < n_syl_tot) else T
            # Multi-syllable onset/coda/CTC window clamping to neighbouring syllables (v2.2 or high-RT60 reverb)
            use_win_clamp = _flag("syl_window_clamp") or is_reverb
            prev_clamp = prev_syl_bound if use_win_clamp else 0
            clamp_next = use_win_clamp and (s_idx + 1 < n_syl_tot)

            win_s = min(max(0, T - 1), max(prev_clamp, s_frame - (1 if (is_reverb and s_idx > 0) else 2)))
            win_e_raw = min(T, max(e_frame, r_end) + (1 if is_reverb else 2))
            win_e = max(win_s + 1, min(next_syl_bound, win_e_raw) if clamp_next else win_e_raw)
            sub_lp = ctc_log_probs[win_s:win_e]

            competitors = get_confusion_competitors(syl, profile)
            ini_comps = [c for c in competitors if c.focus_unit == "initial"]
            rime_comps = [c for c in competitors if c.focus_unit == "rime"]
            tone_comps = [c for c in competitors if c.focus_unit == "tone"]

            batch_seqs: list[Sequence[int]] = [syl.ctc_ids]
            for c in ini_comps:
                batch_seqs.append(c.syllable.ctc_ids)
            for c in rime_comps:
                batch_seqs.append(c.syllable.ctc_ids)
            batch_lls = ctc_forward_log_likelihood_batch(sub_lp, batch_seqs)
            base_ctc_ll = batch_lls[0]
            ini_comp_lls = batch_lls[1 : 1 + len(ini_comps)]
            rime_comp_lls = batch_lls[1 + len(ini_comps) :]
            total_phrase_ll += base_ctc_ll

            # --- 1. INITIAL SCORING ---
            if syl.initial == "∅":
                o_end = min(T, s_frame + 2)
                onset_win = ctc_log_probs[max(0, s_frame - 1) : max(s_frame + 1, o_end)]
                best_ins_lp = float(np.max(onset_win[:, _ONSET_IDS])) if onset_win.size else -10.0
                nuc_id = PHONEME_TO_ID[syl.nucleus]
                nuc_lp = float(np.max(onset_win[:, [0, nuc_id]])) if onset_win.size else -0.1
                ini_gop = min(0.0, nuc_lp - best_ins_lp)
                best_onset_clarity = float(max(nuc_lp, best_ins_lp))
                ini_margin = float(nuc_lp - best_ins_lp + 1.5)
                ini_ok = ini_margin >= thr.initial_margin_min
                ini_heard = (
                    "∅"
                    if ini_ok
                    else PHONEME_VOCAB[int(_ONSET_IDS[int(np.argmax(np.max(onset_win[:, _ONSET_IDS], axis=0)))])]
                )
                ini_hint = ""
            else:
                ini_span = toks[0]
                o_s = min(ini_span.start_frame, max(prev_clamp, ini_span.start_frame - 2))
                # Clamp unvoiced fricative onset window before voiced vowel frames so vowel-transition
                # retroflex/glide spikes (e.g. 'r' on "sôi") do not corrupt onset GOP
                if syl.initial in ("s", "x", "f", "kh", "h"):
                    v_rel = np.flatnonzero(f0_track.voiced[ini_span.start_frame : min(T, e_frame)])
                    if v_rel.size > 0:
                        v_first = ini_span.start_frame + int(v_rel[0])
                        o_e = min(T, max(ini_span.start_frame + 1, max(ini_span.end_frame, v_first)))
                    else:
                        o_e = min(T, ini_span.end_frame + 1)
                else:
                    o_e = min(T, ini_span.end_frame + 2)
                if clamp_next:
                    o_e = max(o_s + 1, min(o_e, next_syl_bound))

                o_lp = ctc_log_probs[o_s:o_e]
                exp_id = ini_span.token_id
                exp_peak = float(np.max(o_lp[:, exp_id])) if o_lp.size else -10.0
                all_onset_peaks = (
                    np.max(o_lp[:, _ONSET_IDS], axis=0).copy() if o_lp.size else np.full(_ONSET_IDS.size, -10.0)
                )

                # Northern labiodental allophony v ~ z before front vowels (i, e, ê, iê) on non-focus initials
                # so words like "vẽ" / "vẻ" / "vẹ" never fail on ini(v -> z)
                if syl.initial == "v" and syl.nucleus in _FRONT_VOWELS and not ini_comps and o_lp.size:
                    z_id = PHONEME_TO_ID["z"]
                    z_peak = float(np.max(o_lp[:, z_id]))
                    exp_peak = max(exp_peak, z_peak)
                    all_onset_peaks[exp_id - 1] = exp_peak
                    all_onset_peaks[z_id - 1] = min(all_onset_peaks[z_id - 1], exp_peak - 0.25)

                best_any_idx = int(np.argmax(all_onset_peaks))
                best_any_onset = PHONEME_VOCAB[int(_ONSET_IDS[best_any_idx])]
                ini_gop = min(0.0, float(exp_peak - float(all_onset_peaks[best_any_idx])))
                best_onset_clarity = float(all_onset_peaks[best_any_idx])

                best_comp_hint = ""
                if ini_comps:
                    is_sx_pair = syl.initial in ("s", "x")
                    is_trch_pair = syl.initial in ("tr", "ch")
                    sber_llr, has_sber = (
                        _compute_sibilant_sber_llr(
                            trimmed_samples,
                            eff_time_scale,
                            ini_span,
                            s_frame,
                            e_frame,
                            f0_track,
                            syl.initial,
                            prev_syl_end_frame=prev_syl_bound,
                            f_scale=utterance_f_scale,
                        )
                        if is_sx_pair
                        else (0.0, False)
                    )
                    trch_llr, has_trch = (
                        _compute_affricate_trch_llr(
                            trimmed_samples,
                            eff_time_scale,
                            ini_span,
                            s_frame,
                            e_frame,
                            f0_track,
                            syl.initial,
                            prev_syl_end_frame=prev_syl_bound,
                            f_scale=utterance_f_scale,
                            reverb_rt60_ms=reverb_rt60_ms,
                        )
                        if is_trch_pair
                        else (0.0, False)
                    )
                    eff_ini_thr = thr.sx_margin_min if is_sx_pair else thr.initial_margin_min

                    best_diff = math.inf
                    worst_comp: ConfusionCompetitor | None = None
                    for comp, comp_ll in zip(ini_comps, ini_comp_lls):
                        comp_id = PHONEME_TO_ID[comp.competitor]
                        comp_peak = float(np.max(o_lp[:, comp_id])) if o_lp.size else -10.0
                        span_scale = max(2.0, float(win_e - win_s) * 0.55)
                        combined_llr = 0.55 * ((base_ctc_ll - comp_ll) * span_scale) + 0.45 * (exp_peak - comp_peak)

                        if has_sber and {syl.initial, comp.competitor} == {"s", "x"}:
                            # Compensate Wav2Vec2 colloquial Northern s-over-x prior bias (~1.75 log-prob units)
                            # and fuse pitch-normalized Sibilant Band-Energy Ratio LLR
                            debiased_ctc = combined_llr - 1.75 if syl.initial == "s" else combined_llr + 1.75
                            combined_llr = 0.45 * debiased_ctc + 0.85 * sber_llr
                            if syl.initial == "x" and best_any_onset == "s" and combined_llr >= eff_ini_thr:
                                ini_gop = max(ini_gop, -0.25)
                        elif has_trch and {syl.initial, comp.competitor} == {"tr", "ch"}:
                            # Compensate Wav2Vec2 tr-over-ch prior bias (~1.45 log-prob units) + burst tilt
                            debiased_trch = combined_llr - 1.45 if syl.initial == "tr" else combined_llr + 1.45
                            combined_llr = 0.65 * debiased_trch + 0.70 * trch_llr
                            if syl.initial == "ch" and best_any_onset == "tr" and combined_llr >= eff_ini_thr:
                                ini_gop = max(ini_gop, -0.25)

                        # Natural colloquial Northern r -> z & ch <-> tr mild allowance
                        if syl.ortho_initial == "r" and comp.competitor == "z" and profile == "NORTH_STANDARD":
                            combined_llr += 0.35

                        if combined_llr < best_diff:
                            best_diff = combined_llr
                            worst_comp = comp

                    ini_margin = float(best_diff)
                    if ini_margin >= eff_ini_thr and ini_gop >= thr.initial_gop_min:
                        ini_ok = True
                        ini_heard = syl.initial
                    else:
                        ini_ok = False
                        ini_heard = (
                            worst_comp.competitor
                            if (worst_comp is not None and ini_margin < eff_ini_thr)
                            else best_any_onset
                        )
                        best_comp_hint = worst_comp.hint if worst_comp is not None else ""
                else:
                    sorted_peaks = np.sort(all_onset_peaks)
                    second_peak = float(sorted_peaks[-2]) if sorted_peaks.size >= 2 else -10.0
                    ini_margin = (
                        float(exp_peak - second_peak)
                        if best_any_onset == syl.initial
                        else float(exp_peak - float(all_onset_peaks[best_any_idx]))
                    )
                    non_focus_ini_min = -1.35 if is_reverb else 0.0
                    ini_ok = ini_margin >= non_focus_ini_min and ini_gop >= thr.initial_gop_min
                    ini_heard = syl.initial if ini_ok else best_any_onset
                ini_hint = best_comp_hint if not ini_ok else ""

            ini_score = UnitScore(
                expected=syl.initial,
                heard=ini_heard,
                gop=ini_gop,
                margin=ini_margin,
                ok=ini_ok,
            )

            # --- 2. RIME & FINAL CODA SCORING ---
            rime_toks = toks[1:] if (syl.initial != "∅" and len(toks) >= 2) else toks
            rime_gops: list[float] = []
            rime_clarities: list[float] = []
            coda_peak_lp = 0.0
            for rt in rime_toks:
                rs = max(0, rt.start_frame - 2)
                re_ = min(T, rt.end_frame + 2)
                rlp = ctc_log_probs[rs:re_]
                b_ids = _broad_class_for_id(rt.token_id)
                tp = float(np.max(rlp[:, rt.token_id])) if rlp.size else -10.0
                bp = float(np.max(rlp[:, b_ids])) if rlp.size else -10.0
                rime_gops.append(min(0.0, tp - bp))
                rime_clarities.append(bp)
                if syl.coda in CONSONANT_CODAS and rt.token == CODA_TO_CTC[syl.coda]:
                    coda_peak_lp = tp
            rime_gop = float(np.mean(rime_gops)) if rime_gops else -3.0
            best_rime_clarity = float(np.mean(rime_clarities)) if rime_clarities else -3.0

            rime_hint = ""
            if rime_comps:
                coda_tok_span = rime_toks[-1] if (syl.coda in CONSONANT_CODAS and rime_toks) else None
                c_s = (
                    max(prev_clamp, coda_tok_span.start_frame - 2)
                    if coda_tok_span
                    else max(prev_clamp, e_frame - 5)
                )
                c_e_raw = min(T, max(coda_tok_span.end_frame if coda_tok_span else e_frame, r_end) + 2)
                c_e = max(c_s + 1, min(next_syl_bound, c_e_raw) if clamp_next else c_e_raw)
                c_lp = ctc_log_probs[c_s:c_e]

                coda_start_f = coda_tok_span.start_frame if coda_tok_span is not None else max(r_start + 1, r_end - 2)
                coda_end_bound = min(next_syl_bound, max(e_frame, r_end))
                dsp_coda = _compute_coda_dsp_cues(
                    trimmed_samples,
                    eff_time_scale,
                    syl,
                    r_start,
                    r_end,
                    coda_start_f,
                    f0_track,
                    coda_end_bound_frame=coda_end_bound,
                    f_scale=utterance_f_scale,
                    reverb_rt60_ms=reverb_rt60_ms,
                )
                dsp_active = dsp_coda["active"] > 0.5

                best_excess = math.inf
                best_raw_r = math.inf
                worst_r_comp: ConfusionCompetitor | None = None

                # Exact unattenuated CTC Forward LLR across syllable window (removed old * 0.48 double-attenuation)
                full_span_scale = max(2.0, float(win_e - win_s))

                for comp, comp_ll in zip(rime_comps, rime_comp_lls):
                    ctc_diff = (base_ctc_ll - comp_ll) * full_span_scale

                    if (
                        comp.kind == "coda_substitution"
                        and syl.coda in CONSONANT_CODAS
                        and comp.syllable.coda in CONSONANT_CODAS
                    ):
                        exp_cid = PHONEME_TO_ID[CODA_TO_CTC[syl.coda]]
                        cmp_cid = PHONEME_TO_ID[CODA_TO_CTC[comp.syllable.coda]]
                        exp_cp = float(np.max(c_lp[:, exp_cid])) if c_lp.size else -10.0
                        cmp_cp = float(np.max(c_lp[:, cmp_cid])) if c_lp.size else -10.0
                        w_ctc_sub = 0.50 if is_reverb else 0.55
                        combined_r = w_ctc_sub * ctc_diff + (1.0 - w_ctc_sub) * (exp_cp - cmp_cp)

                        if dsp_active:
                            exp_c = syl.coda
                            cmp_c = comp.syllable.coda
                            dsp_bonus = 0.0
                            # (c1) Velar (-ng/-c) vs Alveolar (-n/-t): split back rounded vowels (inverted locus!)
                            #      from low /a, ă/ & front/central velar-pinch vowels.
                            if (exp_c in _VELAR_CODAS and cmp_c in _ALVEOLAR_CODAS) or (
                                exp_c in _ALVEOLAR_CODAS and cmp_c in _VELAR_CODAS
                            ):
                                is_nasal_pair = (exp_c in _NASAL_CODAS) and (cmp_c in _NASAL_CODAS)
                                if syl.nucleus in _BACK_ROUNDED_VOWELS:
                                    # Back rounded vowels (/u, ô, o, uô/): locus sign inversion! Rising/higher F2 &
                                    # centroid transition favors alveolar -n/-t; low/falling F2 favors velar -ng/-c.
                                    f2_low_ev = float(np.clip((1060.0 - dsp_coda["f2_pre"]) / 240.0, -1.0, 1.0))
                                    dc_fall_ev = float(np.clip((-60.0 - dsp_coda["delta_cent"]) / 180.0, -1.0, 1.0))
                                    df2_fall_ev = float(np.clip((-60.0 - dsp_coda["delta_f2"]) / 240.0, -1.0, 1.0))
                                    velar_ev = 0.45 * f2_low_ev + 0.30 * dc_fall_ev + 0.25 * df2_fall_ev
                                    if is_nasal_pair and not _flag("back_nasal_murmur"):
                                        if syl.nucleus == "u":
                                            velar_ev += 1.35 * float(
                                                np.clip((-9.0 - dsp_coda["mur_back_alv_db"]) / 2.8, -1.1, 1.4)
                                            )
                                    elif is_nasal_pair:
                                        if syl.nucleus in ("u", "uô"):
                                            velar_ev += 2.25 * float(
                                                np.clip((-8.8 - dsp_coda["mur_back_alv_db"]) / 2.2, -1.5, 1.6)
                                            )
                                        elif syl.nucleus == "ô":
                                            velar_ev += 1.45 * float(
                                                np.clip((-5.0 - dsp_coda["mur_back_alv_db"]) / 2.6, -1.3, 1.4)
                                            )
                                        else:
                                            velar_ev += 1.25 * float(
                                                np.clip((1.0 - dsp_coda["mur_back_alv_db"]) / 3.5, -1.2, 1.3)
                                            )
                                    w_back = 0.78 if (is_nasal_pair and _flag("back_nasal_murmur")) else 0.72
                                    dsp_bonus = w_back * velar_ev if (exp_c in _VELAR_CODAS) else -w_back * velar_ev
                                else:
                                    velar_ev = float(np.clip((dsp_coda["delta_cent"] - 70.0) / 150.0, -1.5, 1.5))
                                    if syl.nucleus in _VELAR_PINCH_VOWELS:
                                        velar_ev += 0.35 * float(
                                            np.clip((dsp_coda["f2_pre"] - 1900.0) / 360.0, -1.0, 1.0)
                                        )
                                        if dsp_coda["f2_pre"] >= 1800.0:
                                            velar_ev += 0.22 * float(
                                                np.clip((1080.0 - dsp_coda["pinch_hz"]) / 350.0, -0.7, 0.7)
                                            )
                                    dsp_bonus = 0.75 * velar_ev if (exp_c in _VELAR_CODAS) else -0.75 * velar_ev
                            # (c2) Labial (-m/-p) vs Alveolar (-n/-t) falling F2 transition (e.g. "hộp" vs "hột", "đẹp")
                            elif (exp_c in _LABIAL_CODAS and cmp_c in _ALVEOLAR_CODAS) or (
                                exp_c in _ALVEOLAR_CODAS and cmp_c in _LABIAL_CODAS
                            ):
                                lab_f2_ref = (
                                    2120.0
                                    if (syl.nucleus in _FRONT_VOWELS and (_flag("labial_front_f2") or is_reverb))
                                    else 1520.0
                                )
                                lab_ev = float(
                                    np.clip(
                                        ((lab_f2_ref - dsp_coda["f2_pre"]) / 420.0) - (dsp_coda["delta_f2"] / 480.0),
                                        -1.5,
                                        1.5,
                                    )
                                )
                                dsp_bonus = 0.70 * lab_ev if (exp_c in _LABIAL_CODAS) else -0.70 * lab_ev
                            # (c3) Checked stop (-p/-t/-c) vs Nasal (-m/-n/-ng) manner contrast
                            elif (exp_c in CHECKED_CODAS and cmp_c in _NASAL_CODAS) or (
                                exp_c in _NASAL_CODAS and cmp_c in CHECKED_CODAS
                            ):
                                stop_vs_nasal = float(
                                    np.clip(0.65 * dsp_coda["stop_cliff"] - 0.55 * dsp_coda["nasal_murmur"], -1.5, 1.5)
                                )
                                dsp_bonus = stop_vs_nasal if (exp_c in CHECKED_CODAS) else -stop_vs_nasal
                            combined_r += dsp_bonus

                        comp_thr = thr.coda_substitution_margin_min

                    elif comp.kind == "coda_deletion" and syl.coda in CONSONANT_CODAS:
                        exp_cid = PHONEME_TO_ID[CODA_TO_CTC[syl.coda]]
                        exp_cp = float(np.max(c_lp[:, exp_cid])) if c_lp.size else -10.0
                        coda_presence_margin = exp_cp - thr.coda_presence_min
                        combined_r = 0.62 * ctc_diff + 0.38 * coda_presence_margin
                        if dsp_active:
                            if syl.coda in CHECKED_CODAS:
                                combined_r += 0.75 * dsp_coda["stop_cliff"]
                            elif syl.coda in _NASAL_CODAS:
                                combined_r += 0.70 * dsp_coda["nasal_murmur"]
                        if is_ethnic:
                            combined_r -= thr.ethnic_coda_prior_boost
                        comp_thr = thr.coda_deletion_margin_min
                    else:
                        combined_r = ctc_diff
                        comp_thr = thr.rime_margin_min

                    excess = combined_r - comp_thr
                    if excess < best_excess:
                        best_excess = excess
                        best_raw_r = combined_r
                        worst_r_comp = comp

                # Shift rime_margin so `rime_margin >= thr.rime_margin_min` <=> `best_excess >= 0.0`
                rime_margin = float(best_excess + thr.rime_margin_min)
                coda_present_ok = (syl.coda not in CONSONANT_CODAS) or (
                    coda_peak_lp >= thr.coda_presence_min - 1.6 or best_raw_r >= thr.coda_deletion_margin_min + 0.6
                )
                eff_rime_gop_min = (
                    thr.unclear_gop_floor
                    if (is_reverb and best_excess >= 0.0 and (n_syl_tot >= 2 or not ini_comps))
                    else thr.rime_gop_min
                )
                if best_excess >= 0.0 and rime_gop >= eff_rime_gop_min and coda_present_ok:
                    rime_ok = True
                    rime_heard = syl.rime
                else:
                    rime_ok = False
                    rime_heard = worst_r_comp.competitor if worst_r_comp is not None else syl.rime
                    rime_disp = format_vietnamese_g2p_unit_display("rime", syl.rime, syl.text) or syl.rime
                    rime_hint = (
                        worst_r_comp.hint
                        if worst_r_comp is not None
                        else f"Con chú ý phát âm rõ vần '{rime_disp}' nhé!"
                    )
            else:
                tail_lp = ctc_log_probs[max(0, e_frame - 4) : min(T, max(e_frame, r_end) + (1 if is_reverb else 2))]
                spurious_coda_lp = float(np.max(tail_lp[:, _CONSONANT_CODA_IDS])) if tail_lp.size else -10.0
                spurious_thr = -0.25 if is_reverb else -0.75
                if spurious_coda_lp > spurious_thr:
                    spurious_tok = PHONEME_VOCAB[
                        int(_CONSONANT_CODA_IDS[int(np.argmax(np.max(tail_lp[:, _CONSONANT_CODA_IDS], axis=0)))])
                    ]
                    spurious_disp = "-c" if spurious_tok == "-k" else spurious_tok
                    rime_disp = format_vietnamese_g2p_unit_display("rime", syl.rime, syl.text) or syl.rime
                    rime_margin = float(spurious_thr - spurious_coda_lp)
                    rime_ok = False
                    rime_heard = f"{syl.rime}{spurious_tok.lstrip('-')}"
                    rime_hint = f"Tiếng '{syl.text}' là vần mở '{rime_disp}', con không đóng âm cuối '{spurious_disp}' nhé!"
                else:
                    rime_margin = float(max(0.5, 2.0 + rime_gop))
                    rime_ok = rime_gop >= thr.rime_gop_min
                    rime_heard = syl.rime

            rime_score = UnitScore(
                expected=syl.rime,
                heard=rime_heard,
                gop=rime_gop,
                margin=rime_margin,
                ok=rime_ok,
            )

            # --- 3. NORTHERN 6-TONE SCORING (MLP + DETERMINISTIC ACOUSTIC CUES) ---
            t_lp = _apply_northern_tone_cues_fusion(
                tone_log_probs_mat[s_idx],
                cues_list[s_idx],
                is_checked_coda=(syl.coda in CHECKED_CODAS),
                f0_feat=f0_mat[s_idx],
                is_consonant_coda=(syl.coda in CONSONANT_CODAS),
                reverb_rt60_ms=reverb_rt60_ms,
            )
            exp_t_idx = syl.tone - 1
            exp_t_lp = float(t_lp[exp_t_idx])
            best_t_idx = int(np.argmax(t_lp))
            tone_gop = min(0.0, float(exp_t_lp - float(t_lp[best_t_idx])))

            tone_hint = ""
            if tone_comps:
                best_t_diff = math.inf
                worst_t_comp: ConfusionCompetitor | None = None
                for comp in tone_comps:
                    c_t_idx = comp.syllable.tone - 1
                    diff = exp_t_lp - float(t_lp[c_t_idx])
                    if is_ethnic:
                        if comp.syllable.tone == 1 and syl.tone != 1:
                            diff -= thr.ethnic_tone_prior_boost
                        elif (
                            syl.coda in CHECKED_CODAS
                            and {syl.tone, comp.syllable.tone} == {3, 6}
                            and thr.tone_margin_min < 0.50
                        ):
                            diff -= 0.50 * thr.ethnic_tone_prior_boost
                    if diff < best_t_diff:
                        best_t_diff = diff
                        worst_t_comp = comp
                tone_margin = float(best_t_diff)
                if tone_margin >= thr.tone_margin_min and tone_gop >= thr.tone_gop_min:
                    tone_ok = True
                    tone_heard = TONE_NAMES[syl.tone]
                else:
                    tone_ok = False
                    if worst_t_comp is not None and tone_margin < thr.tone_margin_min:
                        tone_heard = worst_t_comp.competitor
                        tone_hint = worst_t_comp.hint
                    else:
                        tone_heard = TONE_NAMES[best_t_idx + 1]
                        tone_hint = f"Con chú ý dấu thanh {TONE_NAMES[syl.tone]} của tiếng '{syl.text}' nhé!"
            else:
                other_lps = [float(t_lp[i]) for i in range(6) if i != exp_t_idx]
                tone_margin = float(exp_t_lp - max(other_lps))
                tone_ok = tone_margin >= thr.tone_margin_min
                tone_heard = TONE_NAMES[syl.tone] if tone_ok else TONE_NAMES[best_t_idx + 1]

            tone_score = UnitScore(
                expected=TONE_NAMES[syl.tone],
                heard=tone_heard,
                gop=tone_gop,
                margin=tone_margin,
                ok=tone_ok,
            )

            # --- 4. OVERALL SYLLABLE VERDICT & COACHING HINT ---
            acoustic_clarity = 0.5 * (best_onset_clarity + best_rime_clarity)
            if acoustic_clarity < thr.unclear_gop_floor:
                verdict: VerdictKind = "UNCLEAR"
                hint = f"Âm thanh tiếng '{syl.text}' chưa rõ, con nói to và gần micro hơn một chút nhé!"
            elif ini_score.ok and rime_score.ok and tone_score.ok:
                verdict = "CORRECT"
                hint = f"Con phát âm tiếng '{syl.text}' rất chuẩn!"
            else:
                failed_units: list[tuple[float, str, float]] = []
                if not ini_score.ok:
                    failed_units.append(
                        (
                            ini_score.margin,
                            ini_hint or f"Con chú ý phụ âm đầu của tiếng '{syl.text}' nhé!",
                            thr.initial_confused_max,
                        )
                    )
                if not rime_score.ok:
                    rime_disp_fallback = format_vietnamese_g2p_unit_display("rime", syl.rime, syl.text) or syl.rime
                    failed_units.append(
                        (
                            rime_score.margin - thr.rime_margin_min,
                            rime_hint or f"Con chú ý vần '{rime_disp_fallback}' của tiếng '{syl.text}' nhé!",
                            thr.rime_confused_max,
                        )
                    )
                if not tone_score.ok:
                    failed_units.append(
                        (
                            tone_score.margin,
                            tone_hint or f"Con chú ý thanh {TONE_NAMES[syl.tone]} của tiếng '{syl.text}' nhé!",
                            thr.tone_confused_max,
                        )
                    )

                failed_units.sort(key=lambda item: item[0])
                _worst_margin, primary_hint, _confused_cutoff = failed_units[0]
                any_clearly_confused = any(m <= cutoff for (m, _, cutoff) in failed_units)
                if any_clearly_confused:
                    verdict = "CONFUSED"
                    hint = primary_hint
                else:
                    verdict = "UNCLEAR"
                    hint = f"Tiếng '{syl.text}' gần đúng rồi, con đọc chậm và rõ hơn một chút nhé! ({primary_hint})"

            offset_ms = (trim_offset / float(SAMPLE_RATE)) * 1000.0
            frame_ms = 20.0 * eff_time_scale
            start_ms = offset_ms + s_frame * frame_ms
            end_ms = offset_ms + max(e_frame, r_end) * frame_ms
            results.append(
                SyllableScore(
                    text=syl.text,
                    initial=ini_score,
                    rime=rime_score,
                    tone=tone_score,
                    verdict=verdict,
                    hint=hint,
                    start_ms=start_ms,
                    end_ms=end_ms,
                )
            )

        mean_phrase_ll = total_phrase_ll / max(1, len(syllables))
        return results, mean_phrase_ll

    def score_samples(
        self,
        samples: np.ndarray,
        target_text: str,
        learner_profile: str = "NORTH_STANDARD",
        *,
        _precomputed_quality: tuple[float, float, float] | None = None,
    ) -> dict[str, Any]:
        """Score pre-decoded 16 kHz mono float32 PCM samples against ``target_text``."""
        t0 = time.perf_counter()
        x = np.asarray(samples, dtype=np.float32).reshape(-1)
        if _precomputed_quality is not None:
            if x.size == 0:
                raise InvalidAudioError()
            if x.size > MAX_DECODED_SAMPLES:
                raise InvalidAudioError("TOO_LONG")
            duration, rms, clipping_ratio = _precomputed_quality
        else:
            if x.size == 0 or not np.all(np.isfinite(x)):
                raise InvalidAudioError()
            if x.size > MAX_DECODED_SAMPLES:
                raise InvalidAudioError("TOO_LONG")
            x64 = x.astype(np.float64)
            rms = float(np.sqrt(np.dot(x64, x64) / x64.size))
            clipping_ratio = float(np.count_nonzero(np.abs(x) >= CLIPPING_LEVEL) / x.size)
            duration = float(x.size) / float(SAMPLE_RATE)
        audio_quality = {
            "durationSeconds": round(duration, 3),
            "rms": round(rms, 6),
            "clippingRatio": round(clipping_ratio, 6),
        }
        if duration < 0.20 or rms < 0.0015:
            syls = g2p_phrase(target_text)
            if not syls:
                raise ValueError("EMPTY_TARGET_TEXT")
            unclear_syls = [
                SyllableScore(
                    text=s.text,
                    initial=UnitScore(s.initial, "∅", -6.0, -3.0, False),
                    rime=UnitScore(s.rime, "", -6.0, -3.0, False),
                    tone=UnitScore(TONE_NAMES[s.tone], "ngang", -6.0, -3.0, False),
                    verdict="UNCLEAR",
                    hint="Chưa nghe rõ tiếng nói, con đọc to và rõ hơn nhé!",
                )
                for s in syls
            ]
            return {
                "targetText": normalize_vietnamese_text(target_text),
                "learnerProfile": (learner_profile or "NORTH_STANDARD").strip().upper(),
                "overallVerdict": "UNCLEAR",
                "coachingHint": "Chưa nghe rõ tiếng nói, con đọc to và rõ hơn nhé!",
                "syllables": [s.to_dict() for s in unclear_syls],
                "syllableObjects": unclear_syls,
                "acousticScore": -25.0,
                "prosody": compute_utterance_prosody(unclear_syls, None, duration),
                "calibrated": bool(self.thresholds.calibrated),
                "modelId": self.model_id,
                "durationSeconds": round(duration, 3),
                "audioQuality": audio_quality,
                "latencyMs": round((time.perf_counter() - t0) * 1000.0, 2),
            }

        ctc_lp, tone_h, f0_track, trim_offset, trimmed_ref, t_scale, reverb_rt60_ms = self._extract_features_auto(x)

        score_kwargs: dict[str, Any] = {
            "target_text": target_text,
            "learner_profile": learner_profile,
            "trimmed_samples": trimmed_ref,
            "frame_time_scale": t_scale,
        }
        if reverb_rt60_ms >= REVERB_GUARD_MIN_RT60_MS and "_score_syllables_from_features" not in self.__dict__:
            score_kwargs["reverb_rt60_ms"] = reverb_rt60_ms
        syl_scores, phrase_ll = self._score_syllables_from_features(
            ctc_lp,
            tone_h,
            f0_track,
            trim_offset,
            **score_kwargs,
        )

        verdicts = [s.verdict for s in syl_scores]
        if all(v == "CORRECT" for v in verdicts):
            overall: VerdictKind = "CORRECT"
            coaching = "Tuyệt vời! Con phát âm đúng cả âm đầu, vần và dấu thanh rồi!"
        elif any(v == "CONFUSED" for v in verdicts):
            overall = "CONFUSED"
            first_conf = next(s for s in syl_scores if s.verdict == "CONFUSED")
            coaching = first_conf.hint
        else:
            overall = "UNCLEAR"
            first_unc = next(s for s in syl_scores if s.verdict != "CORRECT")
            coaching = first_unc.hint

        return {
            "targetText": normalize_vietnamese_text(target_text),
            "learnerProfile": (learner_profile or "NORTH_STANDARD").strip().upper(),
            "overallVerdict": overall,
            "coachingHint": coaching,
            "syllables": [s.to_dict() for s in syl_scores],
            "syllableObjects": syl_scores,
            "acousticScore": round(float(phrase_ll), 4),
            "prosody": compute_utterance_prosody(syl_scores, f0_track, duration),
            "calibrated": bool(self.thresholds.calibrated),
            "modelId": self.model_id,
            "durationSeconds": round(duration, 3),
            "audioQuality": audio_quality,
            "latencyMs": round((time.perf_counter() - t0) * 1000.0, 2),
        }

    def score_payload(
        self,
        payload: bytes,
        target_text: str,
        learner_profile: str = "NORTH_STANDARD",
    ) -> dict[str, Any]:
        """Decode audio bytes, guard ``TOO_LONG`` (> 15.0s), and score ``target_text``."""
        t0 = time.perf_counter()
        decoded = decode_audio(payload)
        if decoded.code == "TOO_LONG":
            raise InvalidAudioError("TOO_LONG")
        res = self.score_samples(
            decoded.samples,
            target_text=target_text,
            learner_profile=learner_profile,
            _precomputed_quality=(float(decoded.duration), float(decoded.rms), float(decoded.clipping_ratio)),
        )
        res["qualityCode"] = decoded.code
        res["audioQuality"] = {
            "durationSeconds": round(float(decoded.duration), 3),
            "rms": round(float(decoded.rms), 6),
            "clippingRatio": round(float(decoded.clipping_ratio), 6),
        }
        res["latencyMs"] = round((time.perf_counter() - t0) * 1000.0, 2)
        res.pop("syllableObjects", None)
        return res

    def score_quick_payload(
        self,
        payload: bytes,
        target_text: str | None = None,
        candidates: Sequence[str] | None = None,
        learner_profile: str = "NORTH_STANDARD",
        max_duration_seconds: float = 3.0,
    ) -> dict[str, Any]:
        """Ultra-fast single-pass ONNX scorer for ``/pronunciation/quick`` (default <= 3.0s, configurable 0.4..15.0s).

        Runs the Wav2Vec2 ONNX encoder **once** and batches ``tone_session`` **once** across all
        candidates simultaneously for < 75 ms CPU P50 latency! Allows +0.15s tolerance for
        AAC-LC priming and fragmented MP4 boundary frames from iOS Safari MediaRecorder.
        """
        t0 = time.perf_counter()
        decoded = decode_audio(payload)
        if decoded.code == "TOO_LONG":
            raise InvalidAudioError("TOO_LONG")
        if decoded.duration > max_duration_seconds + 0.15:
            raise ValueError("QUICK_AUDIO_TOO_LONG")
        audio_quality = {
            "durationSeconds": round(float(decoded.duration), 3),
            "rms": round(float(decoded.rms), 6),
            "clippingRatio": round(float(decoded.clipping_ratio), 6),
        }

        cand_list: list[str] = []
        seen_canonical: set[str] = set()
        if target_text:
            nt = normalize_vietnamese_text(target_text)
            if nt:
                seen_canonical.add(canonicalize_vietnamese_orthography(nt))
                cand_list.append(nt)
        if candidates:
            for c in candidates:
                nc = normalize_vietnamese_text(c)
                if nc:
                    canon_c = canonicalize_vietnamese_orthography(nc)
                    if canon_c not in seen_canonical:
                        seen_canonical.add(canon_c)
                        cand_list.append(nc)
        if not cand_list:
            raise ValueError("EMPTY_TARGET_TEXT")

        if decoded.code in ("NO_SPEECH", "TOO_QUIET") or decoded.rms < 0.002:
            primary = cand_list[0]
            res = self.score_samples(np.zeros(int(0.1 * SAMPLE_RATE), dtype=np.float32), primary, learner_profile)
            res.pop("syllableObjects", None)
            return {
                "matchedText": None,
                "matchedIndex": -1,
                "verdict": "UNCLEAR",
                "targetText": primary,
                "syllables": res["syllables"],
                "coachingHint": res["coachingHint"],
                "prosody": res["prosody"],
                "candidateScores": [{"text": c, "acousticScore": -25.0, "verdict": "UNCLEAR"} for c in cand_list],
                "calibrated": bool(self.thresholds.calibrated),
                "modelId": self.model_id,
                "durationSeconds": decoded.duration,
                "audioQuality": audio_quality,
                "latencyMs": round((time.perf_counter() - t0) * 1000.0, 2),
            }

        ctc_lp, tone_h, f0_track, trim_offset, trimmed_ref, t_scale, reverb_rt60_ms = self._extract_features_auto(
            decoded.samples
        )

        cand_syls_all: list[list[SyllablePhones]] = []
        for cand in cand_list:
            syls = g2p_phrase(cand)
            if not syls:
                raise ValueError("EMPTY_TARGET_TEXT")
            cand_syls_all.append(syls)

        # Stage 1: Coarse-CTC forward log-likelihood pruning (prunes distant WordRain foil words in ~0.1 ms
        # while retaining 100% of minimal-pair / tonal / phonetically close contenders for full DSP+Tone Stage 2).
        single_target_mode = bool(target_text and (not candidates or len(cand_list) == 1))
        if len(cand_list) >= 2 and not single_target_mode and _flag("quick_pruning"):
            flat_id_seqs = [
                [PHONEME_TO_ID[tok] for s in syls for tok in s.ctc_tokens]
                for syls in cand_syls_all
            ]
            coarse_lls = ctc_forward_log_likelihood_batch(ctc_lp, flat_id_seqs)
            best_coarse_idx = int(np.argmax(coarse_lls))
            best_coarse_ll = float(coarse_lls[best_coarse_idx])
            # Minimal-pair guard: candidates within <= 2 phoneme edits of the target or of the coarse
            # winner (l/n, s/x, tr/ch, coda and tone minimal pairs) are NEVER pruned, whatever their LL.
            anchors = [flat_id_seqs[best_coarse_idx]] + ([flat_id_seqs[0]] if target_text else [])
            active_indices = {
                idx
                for idx, cll in enumerate(coarse_lls)
                if idx == best_coarse_idx
                or (target_text and idx == 0)
                or cll >= best_coarse_ll - 1.35
                or any(_token_edit_distance_le(flat_id_seqs[idx], a, 2) for a in anchors)
            }
        else:
            coarse_lls = [0.0] * len(cand_list)
            active_indices = set(range(len(cand_list)))

        # Stage 2: Vectorized Viterbi alignment + single batched tone_session call on active contenders
        cand_prep: list[
            tuple[
                int,
                str,
                list[SyllablePhones],
                list[tuple[int, int]],
                list[list[AlignedTokenSpan]],
                list[tuple[int, int]],
                list[SyllableToneCues],
                int,
                int,
            ]
        ] = []
        pooled_batches: list[np.ndarray] = []
        f0_batches: list[np.ndarray] = []
        row_cursor = 0

        use_reverb_prep = (
            reverb_rt60_ms >= REVERB_GUARD_MIN_RT60_MS and "_prepare_candidate_alignment" not in self.__dict__
        )
        for idx, cand in enumerate(cand_list):
            if idx not in active_indices:
                continue
            syls = cand_syls_all[idx]
            if use_reverb_prep:
                syl_spans, per_syl_tokens, rime_spans, cues_list, p_mat, f_mat = self._prepare_candidate_alignment(
                    ctc_lp,
                    tone_h,
                    f0_track,
                    syls,
                    reverb_rt60_ms=reverb_rt60_ms,
                )
            else:
                syl_spans, per_syl_tokens, rime_spans, cues_list, p_mat, f_mat = self._prepare_candidate_alignment(
                    ctc_lp,
                    tone_h,
                    f0_track,
                    syls,
                )
            n_s = len(syls)
            pooled_batches.append(p_mat)
            f0_batches.append(f_mat)
            cand_prep.append(
                (idx, cand, syls, syl_spans, per_syl_tokens, rime_spans, cues_list, row_cursor, row_cursor + n_s)
            )
            row_cursor += n_s

        all_f0_mat = np.concatenate(f0_batches, axis=0)
        all_tone_lps = self._tone_fn(
            np.concatenate(pooled_batches, axis=0),
            all_f0_mat,
        )

        use_reverb_score = (
            reverb_rt60_ms >= REVERB_GUARD_MIN_RT60_MS and "_score_syllables_from_features" not in self.__dict__
        )
        active_eval_by_idx: dict[int, dict[str, Any]] = {}
        for idx, cand, syls, syl_spans, per_syl_tokens, rime_spans, cues_list, r0, r1 in cand_prep:
            q_kwargs: dict[str, Any] = {
                "target_text": cand,
                "learner_profile": learner_profile,
                "trimmed_samples": trimmed_ref,
                "frame_time_scale": t_scale,
                "precomputed_alignment": (
                    syls,
                    syl_spans,
                    per_syl_tokens,
                    rime_spans,
                    cues_list,
                    all_tone_lps[r0:r1],
                    all_f0_mat[r0:r1],
                ),
            }
            if use_reverb_score:
                q_kwargs["reverb_rt60_ms"] = reverb_rt60_ms
            syl_scores, cand_ll = self._score_syllables_from_features(
                ctc_lp,
                tone_h,
                f0_track,
                trim_offset,
                **q_kwargs,
            )
            tone_bonus = float(np.mean([s.tone.gop for s in syl_scores])) if syl_scores else 0.0
            rank_score = float(cand_ll + 0.35 * tone_bonus)
            verdicts = [s.verdict for s in syl_scores]
            if all(v == "CORRECT" for v in verdicts):
                c_verdict: VerdictKind = "CORRECT"
            elif any(v == "CONFUSED" for v in verdicts):
                c_verdict = "CONFUSED"
            else:
                c_verdict = "UNCLEAR"
            active_eval_by_idx[idx] = {
                "index": idx,
                "text": cand,
                "rankScore": rank_score,
                "acousticScore": round(float(cand_ll), 4),
                "verdict": c_verdict,
                "syllables": [s.to_dict() for s in syl_scores],
                "hint": syl_scores[0].hint if syl_scores else "",
            }

        eval_items: list[dict[str, Any]] = []
        for idx, cand in enumerate(cand_list):
            if idx in active_eval_by_idx:
                eval_items.append(active_eval_by_idx[idx])
            else:
                cll = float(coarse_lls[idx])
                pruned_verdict: VerdictKind = "CONFUSED" if cll >= self.thresholds.unclear_gop_floor else "UNCLEAR"
                eval_items.append(
                    {
                        "index": idx,
                        "text": cand,
                        "rankScore": float(cll - 1.0),
                        "acousticScore": round(cll, 4),
                        "verdict": pruned_verdict,
                        "syllables": [],
                        "hint": "",
                    }
                )

        if target_text and (not candidates or len(cand_list) == 1):
            chosen = eval_items[0]
        else:
            correct_items = [it for it in eval_items if it["verdict"] == "CORRECT"]
            pool = correct_items if correct_items else eval_items
            chosen = max(pool, key=lambda it: it["rankScore"])

        matched_text = chosen["text"] if chosen["verdict"] == "CORRECT" else None
        matched_index = chosen["index"] if chosen["verdict"] == "CORRECT" else -1
        return {
            "matchedText": matched_text,
            "matchedIndex": matched_index,
            "verdict": chosen["verdict"],
            "targetText": chosen["text"],
            "syllables": chosen["syllables"],
            "coachingHint": chosen["hint"],
            "prosody": compute_utterance_prosody(chosen["syllables"], f0_track, float(decoded.duration)),
            "candidateScores": [
                {
                    "text": it["text"],
                    "acousticScore": it["acousticScore"],
                    "rankScore": round(it["rankScore"], 4),
                    "verdict": it["verdict"],
                }
                for it in eval_items
            ],
            "calibrated": bool(self.thresholds.calibrated),
            "modelId": self.model_id,
            "durationSeconds": decoded.duration,
            "audioQuality": audio_quality,
            "latencyMs": round((time.perf_counter() - t0) * 1000.0, 2),
        }
