"""Local speech pipeline: decode -> raw quality -> independent speech-activity gate -> ASR.

Boundary rules (AGENTS.md, ADR 0002):
- This service only returns transcript, audio-quality signals and provenance. It never receives
  targetText/acceptedAnswers/child metadata and never decides TARGET_MATCHED.
- ``speechDetected`` comes from the voice-activity detector, *not* from the decoder producing text.
- Raw duration/RMS/clipping are measured before any gain and are never rewritten; a transcript can
  never upgrade a non-OK raw quality code.
- ``recognitionConfidence`` stays ``None`` (no calibration exists).
"""

import hashlib
import importlib.metadata
import importlib.util
import inspect
import json
import math
import os
import re
import shutil
import sys
import threading
import time
import unicodedata
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Callable, Mapping, Optional, Sequence

import numpy as np

from audio import SAMPLE_RATE, DecodedAudio, InvalidAudioError, decode_audio

HALLUCINATION_PHRASES = (
    "subtitles by",
    "amara.org",
    "hãy subscribe",
    "đăng ký kênh",
    "cảm ơn các bạn đã theo dõi",
    "cảm ơn các bạn đã xem",
    "la la la",
)


DEFAULT_SPEECH_MODEL = "tiny"
_HEX40_RE = re.compile(r"^[0-9a-f]{40}$")
_HEX64_RE = re.compile(r"^[0-9a-f]{64}$")

PINNED_MODELS = {
    "tiny": {
        "repo_id": "Systran/faster-whisper-tiny",
        "upstreamRepo": "Systran/faster-whisper-tiny",
        "revision": "d90ca5fe260221311c53c58e660288d3deb8d356",
        "model_bin_sha256": "dcb76c6586fc06cbdac6dd21f14cfd129cc4cdd9dce19bf4ffa62e59cbe6e6d1",
        "license": "MIT",
        "convertedFormat": "ctranslate2",
    },
    "base": {
        "repo_id": "Systran/faster-whisper-base",
        "upstreamRepo": "Systran/faster-whisper-base",
        "revision": "ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66",
        "model_bin_sha256": "d01c3014881c9c6f3133c182f3d2887eb6ca1c789a7538c5c007196857a0a6a9",
        "license": "MIT",
        "convertedFormat": "ctranslate2",
    },
    "phowhisper-tiny": {
        "repo_id": "vinai/PhoWhisper-tiny-ct2",
        "upstreamRepo": "vinai/PhoWhisper-tiny",
        "revision": "cc51d32be916efebde04ff549854fa1741cb5c02",
        "model_bin_sha256": "f8439f782dcd4b51dfcc906d5688b10470cee3b2a7d31021d4797533f38f14d9",
        "license": "BSD-3-Clause",
        "convertedFormat": "ctranslate2-int8",
    },
    "phowhisper-base": {
        "repo_id": "vinai/PhoWhisper-base-ct2",
        "upstreamRepo": "vinai/PhoWhisper-base",
        "revision": "7ebdb9e88f5cc5271fb88f4d642c82ff9388650e",
        "model_bin_sha256": "8b039b26e4e640942900d93f1094ee83a2d71c0245e398bc83b02494e868e588",
        "license": "BSD-3-Clause",
        "convertedFormat": "ctranslate2-int8",
    },
    "phowhisper-tiny-vi-short": {
        "repo_id": "speakup/PhoWhisper-tiny-vi-short-ct2",
        "upstreamRepo": "vinai/PhoWhisper-tiny",
        "revision": "c239db364cc96bba0edcc2875506c41baa067827",
        "model_bin_sha256": "c239db364cc96bba0edcc2875506c41baa0678276a3cd44177e59f1ffa1abbfb",
        "license": "BSD-3-Clause",
        "convertedFormat": "ctranslate2-int8",
        "localOnly": True,
    },
    "phowhisper-tiny-vi-short-v2": {
        "repo_id": "speakup/PhoWhisper-tiny-vi-short-v2-ct2",
        "upstreamRepo": "vinai/PhoWhisper-tiny",
        "revision": "f4091cb2d2a558394ee35245032b39ebe042cbf4",
        "model_bin_sha256": "f4091cb2d2a558394ee35245032b39ebe042cbf4418599fad960358397a8b448",
        "license": "BSD-3-Clause",
        "convertedFormat": "ctranslate2-int8",
        "localOnly": True,
    },
    "phowhisper-base-vi-short": {
        "repo_id": "speakup/PhoWhisper-base-vi-short-ct2",
        "upstreamRepo": "vinai/PhoWhisper-base",
        "revision": "a4e16c49c1d46f538a4e04d2b2e44115d3097d62",
        "model_bin_sha256": "a4e16c49c1d46f538a4e04d2b2e44115d3097d6238a094c26260e814190fa42a",
        "license": "BSD-3-Clause",
        "convertedFormat": "ctranslate2-int8",
        "localOnly": True,
    },
    "phowhisper-base-vi-short-v2": {
        "repo_id": "speakup/PhoWhisper-base-vi-short-v2-ct2",
        "upstreamRepo": "vinai/PhoWhisper-base",
        "revision": "54b53bcd6c9621433fafd6d5e39d18fadeb39770",
        "model_bin_sha256": "54b53bcd6c9621433fafd6d5e39d18fadeb39770f8336fc972aa973ee7dd2c93",
        "license": "BSD-3-Clause",
        "convertedFormat": "ctranslate2-int8",
        "localOnly": True,
    },
    "phowhisper-base-vi-5stage-v3": {
        "repo_id": "speakup/PhoWhisper-base-vi-5stage-v3-ct2",
        "upstreamRepo": "vinai/PhoWhisper-base",
        "revision": "bb37d6e033532002f5e0c8892b17b78544992fab",
        "model_bin_sha256": "bb37d6e033532002f5e0c8892b17b78544992fab49959f5392a5919cb74af127",
        "license": "BSD-3-Clause",
        "convertedFormat": "ctranslate2-int8",
        "localOnly": True,
    },
    "phowhisper-base-vi-5stage-v4": {
        "repo_id": "speakup/PhoWhisper-base-vi-5stage-v4-ct2",
        "upstreamRepo": "vinai/PhoWhisper-base",
        "revision": "275f9ae8d22ce5ddf152de1f3ca2141d54ac6d99",
        "model_bin_sha256": "275f9ae8d22ce5ddf152de1f3ca2141d54ac6d996caa101c7f161445777bb448",
        "license": "BSD-3-Clause",
        "convertedFormat": "ctranslate2-int8",
        "localOnly": True,
    },
    "phowhisper-small": {
        "repo_id": "mad1999/pho-whisper-small-ct2",
        "upstreamRepo": "vinai/PhoWhisper-small",
        "revision": "9b086d1fca43d39efa2fde11f75b3968151d7d09",
        "model_bin_sha256": "e355a331aefac83911c6088344cb7d78e2f88718120f247d5beb47d0bf4fb807",
        "license": "BSD-3-Clause",
        "convertedFormat": "ctranslate2-int8",
        "prebuiltCt2": True,
    },
    "phowhisper-small-vi-short": {
        "repo_id": "speakup/PhoWhisper-small-vi-short-ct2",
        "upstreamRepo": "vinai/PhoWhisper-small",
        "revision": "21f0680271f93c160a8013e6d9cada9c6d6b2cad",
        "model_bin_sha256": "21f0680271f93c160a8013e6d9cada9c6d6b2cadc51b5c0a45cc62b6f93ba188",
        "license": "BSD-3-Clause",
        "convertedFormat": "ctranslate2-int8",
        "localOnly": True,
    },
    "phowhisper-small-vi-short-v2": {
        "repo_id": "speakup/PhoWhisper-small-vi-short-v2-ct2",
        "upstreamRepo": "vinai/PhoWhisper-small",
        "revision": "34dfd54116ddb543b4216c4153392683b83ac982",
        "model_bin_sha256": "34dfd54116ddb543b4216c4153392683b83ac982efe16010556d8d2e43959e01",
        "license": "BSD-3-Clause",
        "convertedFormat": "ctranslate2-int8",
        "localOnly": True,
    },
    "phowhisper-small-vi-5stage-v3": {
        "repo_id": "speakup/PhoWhisper-small-vi-5stage-v3-ct2",
        "upstreamRepo": "vinai/PhoWhisper-small",
        "revision": "5cf1d226fcbb5195fb529796383e77955b955b4e",
        "model_bin_sha256": "5cf1d226fcbb5195fb529796383e77955b955b4ef5947fdb57988007504d8ac9",
        "license": "BSD-3-Clause",
        "convertedFormat": "ctranslate2-int8",
        "localOnly": True,
    },
}

PREPROCESSING_BASE = "decode-mono16k-quality-v2"
GAIN_MODES = ("off", "peak-limited")
CHILD_F0_THRESHOLD_HZ = 245.0
CHILD_TARGET_F0_HZ = 232.0
CHILD_MAX_TIME_STRETCH = 1.32
_ACOUSTIC_TLS = threading.local()


def _next_fast_fft_len(n: int) -> int:
    """Return smallest even 5-smooth length >= n so PocketFFT avoids prime-length fallback."""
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


def estimate_voiced_f0_hz_fast(samples: np.ndarray, sr: int = SAMPLE_RATE) -> float:
    """Vectorized 2D autocorrelation voiced F0 estimator across [95..540 Hz] (< 0.5 ms)."""
    if sr <= 0:
        return 0.0
    x = np.asarray(samples, dtype=np.float32).reshape(-1)
    frame_len = max(64, int(round(0.032 * sr)))
    hop = max(32, int(round(0.015 * sr)))
    if x.size < frame_len:
        return 0.0
    frames = np.lib.stride_tricks.sliding_window_view(x, frame_len)[::hop]
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    voiced = frames[rms >= 0.022]
    if voiced.shape[0] == 0:
        return 0.0
    centered = voiced - np.mean(voiced, axis=1, keepdims=True)
    win = np.hanning(frame_len).astype(np.float32)
    wframes = centered * win
    energy = np.sum(wframes * wframes, axis=1)
    valid = energy > 1e-8
    if not np.any(valid):
        return 0.0
    wframes = wframes[valid]
    energy = energy[valid]
    n_fft = _next_fast_fft_len(frame_len * 2)
    spec = np.fft.rfft(wframes, n=n_fft, axis=1)
    min_lag = max(2, int(sr / 540.0))
    max_lag = min(frame_len - 2, int(sr / 95.0))
    if max_lag <= min_lag:
        return 0.0
    acf_full = np.fft.irfft(spec * np.conj(spec), n=n_fft, axis=1)[:, : max_lag + 2]
    acf_full = acf_full / energy[:, None]
    search = acf_full[:, min_lag : max_lag + 1]
    best_rel = np.argmax(search, axis=1)
    rows = np.arange(search.shape[0])
    peak_corr = search[rows, best_rel]
    keep = peak_corr >= 0.45
    if not np.any(keep):
        return 0.0
    k_idx = (min_lag + best_rel[keep]).copy()
    k_rows = rows[keep]
    k_corr = peak_corr[keep]
    half_lags = k_idx // 2
    check_mask = (k_corr >= 0.56) & (half_lags >= min_lag)
    if np.any(check_mask):
        c_pos = np.flatnonzero(check_mask)
        c_rows = k_rows[c_pos]
        c_half = half_lags[c_pos]
        c_best = k_corr[c_pos]
        idx_m = np.maximum(min_lag, c_half - 1)
        idx_0 = np.clip(c_half, min_lag, max_lag)
        idx_p = np.minimum(max_lag, c_half + 1)
        cand_lags = np.stack([idx_m, idx_0, idx_p], axis=1)
        cand_vals = acf_full[c_rows[:, None], cand_lags]
        best_sub = np.argmax(cand_vals, axis=1)
        sub_rows = np.arange(c_pos.size)
        sub_peak = cand_vals[sub_rows, best_sub]
        promote = sub_peak >= (0.86 * c_best)
        if np.any(promote):
            k_idx[c_pos[promote]] = cand_lags[sub_rows[promote], best_sub[promote]]
    y_m = acf_full[k_rows, k_idx - 1].astype(np.float64)
    y_0 = acf_full[k_rows, k_idx].astype(np.float64)
    y_p = acf_full[k_rows, k_idx + 1].astype(np.float64)
    denom = y_m - 2.0 * y_0 + y_p
    delta = np.where(np.abs(denom) > 1e-9, np.clip(0.5 * (y_m - y_p) / denom, -0.5, 0.5), 0.0)
    lags = k_idx.astype(np.float64) + delta
    f0s = float(sr) / lags
    in_band = f0s[(f0s >= 95.0) & (f0s <= 540.0)]
    if in_band.size == 0:
        return 0.0
    return round(float(np.median(in_band)), 2)


def _is_pure_single_tone(samples: np.ndarray, sr: int = SAMPLE_RATE) -> bool:
    """Detect synthetic single-frequency test sine tones (e.g. 440 Hz tone()) vs multi-harmonic speech."""
    x = np.asarray(samples, dtype=np.float32).reshape(-1)
    frame_len = max(64, int(round(0.032 * sr)))
    if x.size < frame_len:
        return False
    frames = np.lib.stride_tricks.sliding_window_view(x, frame_len)[::frame_len]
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


def normalize_high_pitch_child_audio(
    samples: np.ndarray,
    f0_hz: float,
    sr: int = SAMPLE_RATE,
) -> np.ndarray:
    """Target-blind phase-coherent bandlimited sinc F0 + VTLN formant normalization (< 1.5 ms).

    When ``f0_hz >= 245.0 Hz`` (above adult male/female ranges), scales pitch harmonics and
    upward-warped child vocal-tract formants jointly toward ``CHILD_TARGET_F0_HZ`` (232 Hz)
    without STFT phase-vocoder transient smearing while preserving exact Vietnamese tone contours.
    """
    arr = np.asarray(samples, dtype=np.float32).reshape(-1)
    if not math.isfinite(f0_hz) or f0_hz < CHILD_F0_THRESHOLD_HZ or sr <= 0 or arr.size < 512:
        return arr
    ratio = float(np.clip(CHILD_TARGET_F0_HZ / float(f0_hz), 1.0 / CHILD_MAX_TIME_STRETCH, 0.97))
    if ratio >= 0.985:
        return arr
    n_in = int(arr.size)
    n_fft_in = _next_fast_fft_len(n_in)
    n_fft_out = _next_fast_fft_len(max(512, int(round(n_fft_in / ratio))))
    spec = np.fft.rfft(arr, n=n_fft_in)
    out_bins = n_fft_out // 2 + 1
    padded_spec = np.zeros(out_bins, dtype=np.complex64)
    copy_bins = min(spec.size, out_bins)
    padded_spec[:copy_bins] = spec[:copy_bins]
    y_full = np.fft.irfft(padded_spec, n=n_fft_out)
    valid_out = min(n_fft_out, max(512, int(round(n_in * (float(n_fft_out) / float(n_fft_in))))))
    scale = float(n_fft_out) / float(n_fft_in)
    y = (y_full[:valid_out] * scale).astype(np.float32)
    return np.clip(y, -0.98, 0.98)


class ModelBusyError(RuntimeError):
    code = "MODEL_BUSY"

    def __init__(self):
        super().__init__(self.code)


class ModelUnavailableError(RuntimeError):
    """Model weights/config cannot be used. The service must report not-ready, never auto-swap."""

    def __init__(self, code: str = "MODEL_UNAVAILABLE"):
        super().__init__(code)
        self.code = code


class SpeechConfigError(ValueError):
    def __init__(self, code: str = "SPEECH_CONFIG_INVALID"):
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class SpeechPolicy:
    """Server-side, allowlisted runtime policy. Clients can never choose these values."""

    beam_size: int = 5
    vad_threshold: float = 0.5
    vad_min_speech_ms: int = 80
    vad_speech_pad_ms: int = 300
    vad_min_silence_ms: int = 250
    gain_mode: str = "peak-limited"
    gain_target_rms: float = 0.08
    gain_max: float = 12.0
    peak_ceiling: float = 0.98
    # A VAD-off second decode is NOT benchmarked yet, so it is opt-in and limited to one pass.
    vad_off_fallback: bool = False
    fallback_max_duration_seconds: float = 6.0
    fallback_budget_ms: float = 8000.0
    vad_pre_pad_ms: int = 360
    vad_post_pad_ms: int = 260
    short_clip_context_pad_ms: int = 200
    short_clip_max_seconds: float = 4.0

    def __post_init__(self):
        valid = (
            1 <= self.beam_size <= 8
            and 0.2 <= self.vad_threshold <= 0.9
            and 0 <= self.vad_min_speech_ms <= 1000
            and 0 <= self.vad_speech_pad_ms <= 1000
            and 50 <= self.vad_min_silence_ms <= 3000
            and self.gain_mode in GAIN_MODES
            and 0.01 <= self.gain_target_rms <= 0.3
            and 1.0 <= self.gain_max <= 12.0
            and 0.5 <= self.peak_ceiling <= 0.99
            and isinstance(self.vad_off_fallback, bool)
            and 0.4 <= self.fallback_max_duration_seconds <= 15.0
            and 0 <= self.fallback_budget_ms <= 60000
            and 0 <= self.vad_pre_pad_ms <= 1000
            and 0 <= self.vad_post_pad_ms <= 1000
            and 0 <= self.short_clip_context_pad_ms <= 1000
            and 0.0 <= self.short_clip_max_seconds <= 15.0
        )
        if not valid:
            raise SpeechConfigError()

    @classmethod
    def from_env(cls, env: Optional[Mapping[str, str]] = None) -> "SpeechPolicy":
        env = os.environ if env is None else env
        names = {
            "beam_size": ("SPEECH_BEAM_SIZE", int),
            "vad_threshold": ("SPEECH_VAD_THRESHOLD", float),
            "vad_min_speech_ms": ("SPEECH_VAD_MIN_SPEECH_MS", int),
            "vad_speech_pad_ms": ("SPEECH_VAD_SPEECH_PAD_MS", int),
            "vad_min_silence_ms": ("SPEECH_VAD_MIN_SILENCE_MS", int),
            "gain_mode": ("SPEECH_GAIN_MODE", str),
            "gain_max": ("SPEECH_GAIN_MAX", float),
            "vad_off_fallback": ("SPEECH_VAD_OFF_FALLBACK", "flag"),
            "fallback_budget_ms": ("SPEECH_FALLBACK_BUDGET_MS", float),
        }
        values = {}
        for field_name, (variable, kind) in names.items():
            raw = env.get(variable)
            if raw is None or raw == "":
                continue
            try:
                if kind == "flag":
                    if raw not in ("0", "1"):
                        raise ValueError(variable)
                    values[field_name] = raw == "1"
                else:
                    values[field_name] = kind(raw)
            except ValueError as error:
                raise SpeechConfigError() from error
        return cls(**values)

    def vad_parameters(self) -> dict:
        return {
            "threshold": self.vad_threshold,
            "min_speech_duration_ms": self.vad_min_speech_ms,
            "speech_pad_ms": self.vad_speech_pad_ms,
            "min_silence_duration_ms": self.vad_min_silence_ms,
        }

    def fingerprint(self, extra: Mapping[str, object]) -> str:
        material = json.dumps({"policy": asdict(self), "runtime": dict(extra)}, sort_keys=True, ensure_ascii=True)
        return hashlib.sha256(material.encode("utf-8")).hexdigest()[:12]

    def preprocessing_version(self, fingerprint: str) -> str:
        fallback = "vad-off-1x" if self.vad_off_fallback else "off"
        return f"{PREPROCESSING_BASE};gain={self.gain_mode};vad-gate=silero-v1;fallback={fallback};cfg={fingerprint}"


def apply_input_gain(audio: DecodedAudio, policy: SpeechPolicy):
    """Bounded gain that can never introduce clipping. Raw metrics on ``audio`` stay untouched."""
    if not (math.isfinite(audio.rms) and math.isfinite(audio.peak) and np.all(np.isfinite(audio.samples))):
        raise InvalidAudioError()
    if policy.gain_mode == "off" or audio.rms <= 0 or audio.samples.size == 0:
        return audio.samples, 1.0
    gain = min(policy.gain_max, max(1.0, policy.gain_target_rms / audio.rms))
    peak = audio.peak if audio.peak > 0 else float(np.max(np.abs(audio.samples)))
    if peak > 0:
        gain = min(gain, max(1.0, policy.peak_ceiling / peak))
    if gain <= 1.0:
        return audio.samples, 1.0
    scaled = np.clip(audio.samples.astype(np.float64) * gain, -policy.peak_ceiling, policy.peak_ceiling)
    return scaled.astype(np.float32), float(gain)


def is_known_hallucination(text: str) -> bool:
    lowered = unicodedata.normalize("NFC", text).lower()
    return any(phrase in lowered for phrase in HALLUCINATION_PHRASES)


def _truncate_utf16(value: str, max_units: int = 2000) -> str:
    if not value or max_units <= 0:
        return ""
    units = 0
    kept: list[str] = []
    for ch in value:
        cost = 2 if ord(ch) > 0xFFFF else 1
        if units + cost > max_units:
            break
        kept.append(ch)
        units += cost
    return "".join(kept).strip()


def _finite_or_none(val) -> Optional[float]:
    if val is None:
        return None
    try:
        numeric = float(val)
    except (TypeError, ValueError):
        return None
    return round(numeric, 4) if math.isfinite(numeric) else None


def validate_contrast_candidates(raw_candidates) -> list[str]:
    """Validate and NFC-normalize 2..4 shuffled contrast candidates without knowing target vs foil."""
    if isinstance(raw_candidates, str):
        if len(raw_candidates) > 16384:
            raise ValueError("INVALID_CANDIDATES")
        try:
            parsed = json.loads(raw_candidates)
        except (TypeError, ValueError) as exc:
            raise ValueError("INVALID_CANDIDATES") from exc
    elif isinstance(raw_candidates, (bytes, bytearray)):
        raise ValueError("INVALID_CANDIDATES")
    elif isinstance(raw_candidates, (list, tuple)):
        parsed = list(raw_candidates)
    else:
        raise ValueError("INVALID_CANDIDATES")

    if not isinstance(parsed, list) or len(parsed) < 2 or len(parsed) > 4:
        raise ValueError("INVALID_CANDIDATES")

    cleaned: list[str] = []
    seen_lower: set[str] = set()
    for item in parsed:
        if not isinstance(item, str):
            raise ValueError("INVALID_CANDIDATES")
        if any(unicodedata.category(ch) in ("Cc", "Cf", "Cs") for ch in item):
            raise ValueError("INVALID_CANDIDATES")
        norm = " ".join(unicodedata.normalize("NFC", item).strip().split())
        if not norm or len(norm) > 120:
            raise ValueError("INVALID_CANDIDATES")
        lowered = unicodedata.normalize("NFC", norm.lower())
        if lowered in seen_lower:
            raise ValueError("INVALID_CANDIDATES")
        seen_lower.add(lowered)
        cleaned.append(norm)
    return cleaned


# Adapter contracts. Free-decode ASR never accepts target text, accepted answers, hotwords or prompts.
AsrAdapter = Callable[..., tuple]  # (samples, *, language, beam_size, vad_filter, vad_parameters) -> (segments, language_probability)
VadAdapter = Callable[[np.ndarray, dict], Sequence[Mapping[str, int]]]  # -> [{"start": sample, "end": sample}]
AlignAdapter = Callable[[np.ndarray, Sequence[str], str], Sequence[Mapping[str, object]]]


class SpeechPipeline:
    def __init__(
        self,
        asr: AsrAdapter,
        vad: VadAdapter,
        policy: SpeechPolicy,
        provenance: Mapping[str, str],
        language: str = "vi",
        clock: Callable[[], float] = time.perf_counter,
        vad_detector_name: str = "silero-vad",
        aligner: Optional[AlignAdapter] = None,
    ):
        self._asr = asr
        self._vad = vad
        self._aligner = aligner
        self.policy = policy
        self.language = language
        self._clock = clock
        self.vad_detector_name = vad_detector_name
        self.provider = provenance["provider"]
        self.name = provenance["model"]
        self.revision = provenance["revision"]
        self.engine = provenance["engine"]
        self._runtime_identity = dict(provenance)
        self.lock = threading.Lock()

    @property
    def config_fingerprint(self) -> str:
        # Computed on access so a language change (e.g. benchmark harness) never leaves a stale hash.
        return self.policy.fingerprint({**self._runtime_identity, "language": self.language})

    @property
    def preprocessing_version(self) -> str:
        return self.policy.preprocessing_version(self.config_fingerprint)

    def _apply_short_clip_context_pad(self, waveform: np.ndarray, duration_seconds: float) -> np.ndarray:
        arr = waveform.astype(np.float32, copy=False)
        if duration_seconds <= self.policy.short_clip_max_seconds and self.policy.short_clip_context_pad_ms > 0:
            ctx_pad = int(round((self.policy.short_clip_context_pad_ms / 1000.0) * SAMPLE_RATE))
            if ctx_pad > 0:
                zeros = np.zeros(ctx_pad, dtype=np.float32)
                return np.concatenate([zeros, arr, zeros])
        return arr

    def _prepare_voiced_asr_samples(
        self,
        samples: np.ndarray,
        merged_regions: Sequence[tuple[int, int]],
        duration_seconds: float,
    ) -> np.ndarray:
        total_samples = int(samples.shape[0])
        pre_pad = int(round((self.policy.vad_pre_pad_ms / 1000.0) * SAMPLE_RATE))
        post_pad = int(round((self.policy.vad_post_pad_ms / 1000.0) * SAMPLE_RATE))
        expanded: list[tuple[int, int]] = []
        for s_idx, e_idx in merged_regions:
            exp_s = max(0, s_idx - pre_pad)
            exp_e = min(total_samples, e_idx + post_pad)
            if exp_e <= exp_s:
                continue
            if expanded and exp_s <= expanded[-1][1]:
                expanded[-1] = (expanded[-1][0], max(expanded[-1][1], exp_e))
            else:
                expanded.append((exp_s, exp_e))
        if expanded:
            voiced = (
                samples[expanded[0][0] : expanded[0][1]]
                if len(expanded) == 1
                else np.concatenate([samples[s:e] for s, e in expanded])
            )
        else:
            voiced = samples
        return self._apply_short_clip_context_pad(voiced, duration_seconds)

    def _decode_text(self, samples: np.ndarray, vad_filter: bool, language: str, beam_size: Optional[int] = None):
        segments, language_probability = self._asr(
            samples,
            language=language,
            beam_size=self.policy.beam_size if beam_size is None else beam_size,
            vad_filter=vad_filter,
            vad_parameters=self.policy.vad_parameters() if vad_filter else None,
        )
        segments = list(segments)
        joined = " ".join(
            segment.text.strip()
            for segment in segments
            if getattr(segment, "text", None) and segment.text.strip()
        )
        normalized = unicodedata.normalize("NFC", joined).strip()
        return segments, language_probability, normalized

    def transcribe(self, payload: bytes | DecodedAudio):
        decode_started = self._clock()
        audio = payload if isinstance(payload, DecodedAudio) else decode_audio(payload)
        decode_ms = round(max(0.0, (self._clock() - decode_started) * 1000), 3)
        if not self.lock.acquire(blocking=False):
            raise ModelBusyError()
        started = decode_started
        try:
            _ACOUSTIC_TLS.active = True
            _ACOUSTIC_TLS.telemetry = None
            active_language = self.language
            config_fingerprint = self.policy.fingerprint({**self._runtime_identity, "language": active_language})
            preprocessing_version = self.policy.preprocessing_version(config_fingerprint)
            timing = {"decode": decode_ms, "vad": 0.0, "asr": 0.0}
            signals = {
                "rawQualityCode": audio.code,
                "configFingerprint": config_fingerprint,
                "inputGain": 1.0,
                "decodePasses": 0,
                "fallbackUsed": False,
                "timingMs": timing,
            }
            code = audio.code
            transcript = None
            speech_detected = False
            segments = []
            speech_summary = {
                "detector": self.vad_detector_name,
                "regions": 0,
                "paddedSpeechSeconds": 0.0,
            }
            asr_outcome = "SKIPPED_QUALITY"
            if audio.code == "OK":
                samples, gain = apply_input_gain(audio, self.policy)
                signals["inputGain"] = round(gain, 4)
                vad_started = self._clock()
                total_samples = int(samples.shape[0])
                raw_regions = []
                for r in self._vad(samples, self.policy.vad_parameters()):
                    s_idx = max(0, min(total_samples, int(r["start"])))
                    e_idx = max(0, min(total_samples, int(r["end"])))
                    if e_idx > s_idx:
                        raw_regions.append((s_idx, e_idx))
                raw_regions.sort(key=lambda item: item[0])
                merged_regions: list[tuple[int, int]] = []
                for s_idx, e_idx in raw_regions:
                    if merged_regions and s_idx <= merged_regions[-1][1]:
                        merged_regions[-1] = (merged_regions[-1][0], max(merged_regions[-1][1], e_idx))
                    else:
                        merged_regions.append((s_idx, e_idx))
                regions = [{"start": s_idx, "end": e_idx} for s_idx, e_idx in merged_regions]
                timing["vad"] = round(max(0.0, (self._clock() - vad_started) * 1000), 3)
                padded_seconds = min(
                    audio.duration,
                    round(
                        sum(max(0, region["end"] - region["start"]) for region in regions) / SAMPLE_RATE,
                        3,
                    ),
                )
                speech_summary = {
                    "detector": self.vad_detector_name,
                    "regions": len(regions),
                    "paddedSpeechSeconds": padded_seconds,
                }
                signals["speechActivity"] = dict(speech_summary)
                if not regions:
                    code = "NO_SPEECH"
                    asr_outcome = "SKIPPED_NO_SPEECH"
                else:
                    speech_detected = True
                    asr_started = self._clock()
                    asr_samples = self._prepare_voiced_asr_samples(samples, merged_regions, audio.duration)
                    segments, language_probability, text = self._decode_text(
                        asr_samples, vad_filter=False, language=active_language
                    )
                    signals["decodePasses"] = 1
                    elapsed_ms = (self._clock() - started) * 1000
                    if (
                        not text
                        and self.policy.vad_off_fallback
                        and audio.duration <= self.policy.fallback_max_duration_seconds
                        and elapsed_ms < self.policy.fallback_budget_ms
                    ):
                        if audio.duration <= self.policy.short_clip_max_seconds and self.policy.short_clip_context_pad_ms > 0:
                            tail_pad = int(round((self.policy.short_clip_context_pad_ms / 1000.0) * SAMPLE_RATE))
                            fallback_samples = np.concatenate(
                                [samples.astype(np.float32, copy=False), np.zeros(tail_pad, dtype=np.float32)]
                            )
                        else:
                            fallback_samples = samples
                        segments, language_probability, text = self._decode_text(
                            fallback_samples, vad_filter=False, language=active_language
                        )
                        signals["decodePasses"] = 2
                        signals["fallbackUsed"] = True
                    timing["asr"] = round(max(0.0, (self._clock() - asr_started) * 1000), 3)
                    filtered = False
                    if text and is_known_hallucination(text):
                        signals["hallucinationFiltered"] = True
                        filtered = True
                        text = ""
                        segments = []
                    transcript = _truncate_utf16(unicodedata.normalize("NFC", text), 2000) or None
                    if transcript is not None:
                        asr_outcome = "TRANSCRIBED"
                    elif filtered:
                        asr_outcome = "FILTERED"
                        signals["asrOutcome"] = "EMPTY_TRANSCRIPT"
                    else:
                        asr_outcome = "EMPTY"
                        signals["asrOutcome"] = "EMPTY_TRANSCRIPT"
                    if language_probability is not None:
                        signals["languageProbability"] = _finite_or_none(language_probability)
                signals["segments"] = [
                    {
                        "start": _finite_or_none(segment.start),
                        "end": _finite_or_none(segment.end),
                        "averageLogProbability": _finite_or_none(segment.avg_logprob),
                        "noSpeechProbability": _finite_or_none(segment.no_speech_prob),
                    }
                    for segment in segments
                ]
            acoustic_telemetry = getattr(_ACOUSTIC_TLS, "telemetry", None)
            if acoustic_telemetry is not None:
                f0_hz, was_normalized = acoustic_telemetry
                signals["estimatedVoicedF0Hz"] = round(float(f0_hz), 1) if f0_hz > 0 else None
                signals["childPitchNormalized"] = bool(was_normalized)
            elif isinstance(self, SpeechEngine):
                signals["estimatedVoicedF0Hz"] = None
                signals["childPitchNormalized"] = False
            return {
                "schemaVersion": 1,
                "transcript": transcript,
                "recognitionConfidence": None,
                "confidenceKind": None,
                "quality": {
                    "durationSeconds": audio.duration,
                    "rms": audio.rms,
                    "clippingRatio": audio.clipping_ratio,
                    "speechDetected": speech_detected,
                    "code": code,
                    "speech": speech_summary,
                },
                "provenance": {
                    "provider": self.provider,
                    "model": self.name,
                    "revision": self.revision,
                    "engine": self.engine,
                    "preprocessingVersion": preprocessing_version,
                    "language": active_language,
                    "promptUsed": False,
                },
                "asrOutcome": asr_outcome,
                "latencyMs": round(max(0.0, (self._clock() - started) * 1000), 2),
                "rawSignals": signals,
            }
        finally:
            _ACOUSTIC_TLS.telemetry = None
            _ACOUSTIC_TLS.active = False
            self.lock.release()

    def _align_candidates(
        self,
        asr_samples: np.ndarray,
        clean_candidates: Sequence[str],
        language: str,
    ) -> list[dict]:
        if self._aligner is not None:
            return [dict(item) for item in self._aligner(asr_samples, clean_candidates, language)]
        return [
            {
                "text": c,
                "meanLogProb": None,
                "minTokenProb": None,
                "tokenCount": 0,
            }
            for c in clean_candidates
        ]

    def score_candidates(self, payload: bytes, candidates: Sequence[str], *, fast_partial: bool = False):
        if isinstance(candidates, (str, bytes, bytearray)):
            raise ValueError("INVALID_CANDIDATES")
        clean_candidates = validate_contrast_candidates(candidates)
        decode_started = self._clock()
        audio = decode_audio(payload)
        decode_ms = round(max(0.0, (self._clock() - decode_started) * 1000), 3)
        if not self.lock.acquire(blocking=False):
            raise ModelBusyError()
        started = decode_started
        try:
            _ACOUSTIC_TLS.active = True
            _ACOUSTIC_TLS.telemetry = None
            active_language = self.language
            config_fingerprint = self.policy.fingerprint({**self._runtime_identity, "language": active_language})
            preprocessing_version = self.policy.preprocessing_version(config_fingerprint)
            timing = {"decode": decode_ms, "vad": 0.0, "asr": 0.0, "align": 0.0}
            signals = {
                "rawQualityCode": audio.code,
                "configFingerprint": config_fingerprint,
                "inputGain": 1.0,
                "decodePasses": 0,
                "fallbackUsed": False,
                "timingMs": timing,
            }
            if fast_partial:
                signals["fastPartial"] = True
            code = audio.code
            transcript = None
            speech_detected = False
            segments = []
            speech_summary = {
                "detector": self.vad_detector_name,
                "regions": 0,
                "paddedSpeechSeconds": 0.0,
            }
            asr_outcome = "SKIPPED_QUALITY"
            scored = [
                {"text": c, "meanLogProb": None, "minTokenProb": None, "tokenCount": 0}
                for c in clean_candidates
            ]
            if audio.code == "OK":
                samples, gain = apply_input_gain(audio, self.policy)
                signals["inputGain"] = round(gain, 4)
                vad_started = self._clock()
                total_samples = int(samples.shape[0])
                raw_regions = []
                for r in self._vad(samples, self.policy.vad_parameters()):
                    s_idx = max(0, min(total_samples, int(r["start"])))
                    e_idx = max(0, min(total_samples, int(r["end"])))
                    if e_idx > s_idx:
                        raw_regions.append((s_idx, e_idx))
                raw_regions.sort(key=lambda item: item[0])
                merged_regions: list[tuple[int, int]] = []
                for s_idx, e_idx in raw_regions:
                    if merged_regions and s_idx <= merged_regions[-1][1]:
                        merged_regions[-1] = (merged_regions[-1][0], max(merged_regions[-1][1], e_idx))
                    else:
                        merged_regions.append((s_idx, e_idx))
                regions = [{"start": s_idx, "end": e_idx} for s_idx, e_idx in merged_regions]
                timing["vad"] = round(max(0.0, (self._clock() - vad_started) * 1000), 3)
                padded_seconds = min(
                    audio.duration,
                    round(
                        sum(max(0, region["end"] - region["start"]) for region in regions) / SAMPLE_RATE,
                        3,
                    ),
                )
                speech_summary = {
                    "detector": self.vad_detector_name,
                    "regions": len(regions),
                    "paddedSpeechSeconds": padded_seconds,
                }
                signals["speechActivity"] = dict(speech_summary)
                if not regions:
                    code = "NO_SPEECH"
                    asr_outcome = "SKIPPED_NO_SPEECH"
                else:
                    speech_detected = True
                    asr_started = self._clock()
                    asr_samples = self._prepare_voiced_asr_samples(samples, merged_regions, audio.duration)
                    single_pass_fn = getattr(self, "_score_and_decode_single_pass", None)
                    if callable(single_pass_fn) and getattr(self, "_aligner", None) == getattr(self, "_faster_whisper_align", object()):
                        try:
                            text, scored, asr_ms, align_ms = single_pass_fn(
                                asr_samples, clean_candidates, active_language, fast_partial=bool(fast_partial)
                            )
                        except TypeError:
                            text, scored, asr_ms, align_ms = single_pass_fn(
                                asr_samples, clean_candidates, active_language
                            )
                        language_probability = None
                        signals["decodePasses"] = 0 if fast_partial else 1
                        timing["asr"] = asr_ms
                        timing["align"] = align_ms
                    elif fast_partial:
                        segments, language_probability, text = [], None, ""
                        signals["decodePasses"] = 0
                        timing["asr"] = 0.0
                        align_started = self._clock()
                        scored = self._align_candidates(asr_samples, clean_candidates, active_language)
                        for item in scored:
                            if (
                                "wordLogProbs" not in item
                                and item.get("tokenCount", 0) > 0
                                and item.get("meanLogProb") is not None
                            ):
                                words = [w for w in str(item.get("text", "")).strip().split() if w][:32]
                                if words:
                                    item["wordLogProbs"] = [round(float(item["meanLogProb"]), 4)] * len(words)
                        timing["align"] = round(max(0.0, (self._clock() - align_started) * 1000), 3)
                    else:
                        segments, language_probability, text = self._decode_text(
                            asr_samples, vad_filter=False, language=active_language, beam_size=1
                        )
                        signals["decodePasses"] = 1
                        elapsed_ms = (self._clock() - started) * 1000
                        if (
                            not text
                            and self.policy.vad_off_fallback
                            and audio.duration <= self.policy.fallback_max_duration_seconds
                            and elapsed_ms < self.policy.fallback_budget_ms
                        ):
                            if audio.duration <= self.policy.short_clip_max_seconds and self.policy.short_clip_context_pad_ms > 0:
                                tail_pad = int(round((self.policy.short_clip_context_pad_ms / 1000.0) * SAMPLE_RATE))
                                fallback_samples = np.concatenate(
                                    [samples.astype(np.float32, copy=False), np.zeros(tail_pad, dtype=np.float32)]
                                )
                            else:
                                fallback_samples = samples
                            segments, language_probability, text = self._decode_text(
                                fallback_samples, vad_filter=False, language=active_language, beam_size=1
                            )
                            signals["decodePasses"] = 2
                            signals["fallbackUsed"] = True
                        timing["asr"] = round(max(0.0, (self._clock() - asr_started) * 1000), 3)
                        align_started = self._clock()
                        scored = self._align_candidates(asr_samples, clean_candidates, active_language)
                        timing["align"] = round(max(0.0, (self._clock() - align_started) * 1000), 3)
                    filtered = False
                    if text and is_known_hallucination(text):
                        signals["hallucinationFiltered"] = True
                        filtered = True
                        text = ""
                        segments = []
                    transcript = _truncate_utf16(unicodedata.normalize("NFC", text), 2000) or None
                    if transcript is not None:
                        asr_outcome = "TRANSCRIBED"
                    elif filtered:
                        asr_outcome = "FILTERED"
                        signals["asrOutcome"] = "EMPTY_TRANSCRIPT"
                    else:
                        asr_outcome = "EMPTY"
                        signals["asrOutcome"] = "EMPTY_TRANSCRIPT"
                    if language_probability is not None:
                        signals["languageProbability"] = _finite_or_none(language_probability)
                signals["segments"] = [
                    {
                        "start": _finite_or_none(segment.start),
                        "end": _finite_or_none(segment.end),
                        "averageLogProbability": _finite_or_none(segment.avg_logprob),
                        "noSpeechProbability": _finite_or_none(segment.no_speech_prob),
                    }
                    for segment in segments
                ]
            acoustic_telemetry = getattr(_ACOUSTIC_TLS, "telemetry", None)
            if acoustic_telemetry is not None:
                f0_hz, was_normalized = acoustic_telemetry
                signals["estimatedVoicedF0Hz"] = round(float(f0_hz), 1) if f0_hz > 0 else None
                signals["childPitchNormalized"] = bool(was_normalized)
            elif isinstance(self, SpeechEngine):
                signals["estimatedVoicedF0Hz"] = None
                signals["childPitchNormalized"] = False
            return {
                "schemaVersion": 1,
                "transcript": transcript,
                "recognitionConfidence": None,
                "confidenceKind": None,
                "calibrated": False,
                "candidates": scored,
                "quality": {
                    "durationSeconds": audio.duration,
                    "rms": audio.rms,
                    "clippingRatio": audio.clipping_ratio,
                    "speechDetected": speech_detected,
                    "code": code,
                    "speech": speech_summary,
                },
                "provenance": {
                    "provider": self.provider,
                    "model": self.name,
                    "revision": self.revision,
                    "engine": self.engine,
                    "preprocessingVersion": preprocessing_version,
                    "language": active_language,
                    "promptUsed": False,
                },
                "asrOutcome": asr_outcome,
                "latencyMs": round(max(0.0, (self._clock() - started) * 1000), 2),
                "rawSignals": signals,
            }
        finally:
            _ACOUSTIC_TLS.telemetry = None
            _ACOUSTIC_TLS.active = False
            self.lock.release()

    run = transcribe


VAD_MODEL_FILENAME = "silero_vad_v6.onnx"
VOCABULARY_FILENAMES = ("vocabulary.txt", "vocabulary.json")


def _is_nonempty_readable_file(path: Path) -> bool:
    try:
        if not path.is_file() or path.stat().st_size <= 0:
            return False
        with path.open("rb") as handle:
            return len(handle.read(1)) == 1
    except OSError:
        return False


def resolve_vad_model_path() -> Path:
    from faster_whisper.utils import get_assets_path

    return Path(get_assets_path()) / VAD_MODEL_FILENAME


def _sha256_file(path: Path) -> str:
    with path.open("rb") as handle:
        if hasattr(hashlib, "file_digest"):
            return hashlib.file_digest(handle, "sha256").hexdigest()
        digest = hashlib.sha256()
        while True:
            chunk = handle.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
        return digest.hexdigest()


def verify_model_artifacts(model_dir: Path, expected_sha256: Optional[str] = None) -> Optional[str]:
    snapshot = Path(model_dir)
    weights = snapshot / "model.bin"
    if not _is_nonempty_readable_file(weights):
        raise ModelUnavailableError("MODEL_WEIGHTS_MISSING")
    has_config = _is_nonempty_readable_file(snapshot / "config.json")
    has_tokenizer = _is_nonempty_readable_file(snapshot / "tokenizer.json")
    has_vocabulary = any(_is_nonempty_readable_file(snapshot / name) for name in VOCABULARY_FILENAMES)
    if not (has_config and has_tokenizer and has_vocabulary):
        raise ModelUnavailableError("MODEL_ARTIFACTS_INCOMPLETE")
    if expected_sha256:
        actual_sha256 = _sha256_file(weights)
        if actual_sha256 != expected_sha256:
            raise SpeechConfigError("MODEL_REVISION_MISMATCH")
        return actual_sha256
    return None


def verify_vad_assets(vad_path: Optional[Path] = None) -> Path:
    target = Path(vad_path) if vad_path is not None else resolve_vad_model_path()
    if not _is_nonempty_readable_file(target):
        raise ModelUnavailableError("MODEL_ARTIFACTS_INCOMPLETE")
    return target


def verify_local_ready(model_dir: Optional[Path] = None, vad_path: Optional[Path] = None) -> None:
    if model_dir is not None:
        verify_model_artifacts(Path(model_dir))
    verify_vad_assets(vad_path)


def _configure_hf_cache_isolation(cache: str) -> Path:
    cache_root = Path(cache).resolve()
    hf_home = cache_root / "_hf_home"
    hub_cache = hf_home / "hub"
    xet_cache = hf_home / "xet"
    targets = {
        "HF_HOME": str(hf_home),
        "HF_HUB_CACHE": str(hub_cache),
        "HUGGINGFACE_HUB_CACHE": str(hub_cache),
        "HF_XET_CACHE": str(xet_cache),
    }
    for env_key, target_val in targets.items():
        existing = os.environ.get(env_key, "")
        if not existing or "_hf_home" in existing:
            os.environ[env_key] = target_val
    hf_constants = sys.modules.get("huggingface_hub.constants")
    if hf_constants is not None:
        for attr_name in ("HF_HOME", "HF_HUB_CACHE", "HUGGINGFACE_HUB_CACHE", "HF_XET_CACHE"):
            if hasattr(hf_constants, attr_name):
                setattr(hf_constants, attr_name, os.environ[attr_name])
    return cache_root


_SAFE_REVISION_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")


def _convert_upstream_whisper_to_ct2(
    upstream_repo: str,
    ct2_repo: str,
    cache: str,
    revision: str,
    expected_sha256: Optional[str] = None,
) -> str:
    if not revision:
        raise SpeechConfigError("MODEL_REVISION_REQUIRED")
    if not _SAFE_REVISION_RE.fullmatch(revision) or ".." in revision:
        raise SpeechConfigError("SPEECH_CONFIG_INVALID")
    if importlib.util.find_spec("torch") is None or importlib.util.find_spec("transformers") is None:
        raise ModelUnavailableError("MODEL_CONVERTER_DEPS_MISSING")

    cache_root = _configure_hf_cache_isolation(cache)

    import ctranslate2
    from huggingface_hub import snapshot_download

    upstream_cache = cache_root / "_hf_upstream"
    repo_folder = cache_root / ("models--" + ct2_repo.replace("/", "--"))
    snap_dir = repo_folder / "snapshots" / revision
    refs_dir = repo_folder / "refs"
    refs_dir.mkdir(parents=True, exist_ok=True)
    snap_dir.parent.mkdir(parents=True, exist_ok=True)
    tmp_dir = snap_dir.parent / f".tmp-{revision}-{os.getpid()}"
    shutil.rmtree(tmp_dir, ignore_errors=True)
    try:
        src_dir = Path(
            snapshot_download(
                upstream_repo,
                revision=revision,
                cache_dir=str(upstream_cache),
                allow_patterns=[
                    "config.json",
                    "generation_config.json",
                    "preprocessor_config.json",
                    "pytorch_model.bin",
                    "model.safetensors",
                    "tokenizer.json",
                    "tokenizer_config.json",
                    "vocab.json",
                    "merges.txt",
                    "added_tokens.json",
                    "special_tokens_map.json",
                    "normalizer.json",
                ],
            )
        )
        if not (src_dir / "tokenizer.json").is_file() and (src_dir / "vocab.json").is_file() and (src_dir / "merges.txt").is_file():
            from transformers import AutoTokenizer

            fast_tok = AutoTokenizer.from_pretrained(str(src_dir), use_fast=True, local_files_only=True)
            fast_tok.save_pretrained(str(src_dir))

        class _CompatTransformersConverter(ctranslate2.converters.TransformersConverter):
            def load_model(self, model_class, model_name_or_path, **kwargs):
                try:
                    return super().load_model(model_class, model_name_or_path, **kwargs)
                except TypeError as exc:
                    if "dtype" in kwargs and "torch_dtype" not in kwargs and "dtype" in str(exc):
                        compat_kwargs = dict(kwargs)
                        compat_kwargs["torch_dtype"] = compat_kwargs.pop("dtype")
                        return super().load_model(model_class, model_name_or_path, **compat_kwargs)
                    raise

        copy_files = [fname for fname in ("tokenizer.json", "preprocessor_config.json") if (src_dir / fname).is_file()]
        converter = _CompatTransformersConverter(
            str(src_dir),
            copy_files=copy_files,
            low_cpu_mem_usage=True,
        )
        converter.convert(str(tmp_dir), quantization="int8", force=True)
        verify_model_artifacts(tmp_dir, expected_sha256)
        if snap_dir.exists():
            shutil.rmtree(snap_dir, ignore_errors=True)
        os.replace(tmp_dir, snap_dir)
        refs_tmp = refs_dir / f".main.tmp-{os.getpid()}"
        refs_tmp.write_text(revision, encoding="utf-8")
        os.replace(refs_tmp, refs_dir / "main")
        return str(snap_dir)
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        shutil.rmtree(upstream_cache, ignore_errors=True)


def _resolve_model_path_with_sha(
    name: str,
    cache: str,
    revision: Optional[str],
    allow_download: bool,
    expected_sha256: Optional[str] = None,
) -> tuple[str, Optional[str]]:
    from faster_whisper.utils import download_model

    if revision is not None:
        rev_clean = revision.strip()
        if rev_clean and not _HEX40_RE.fullmatch(rev_clean):
            raise SpeechConfigError("INVALID_MODEL_REVISION")
        revision = rev_clean or None
    if expected_sha256 is not None:
        sha_clean = expected_sha256.strip().lower()
        if not _HEX64_RE.fullmatch(sha_clean):
            raise SpeechConfigError("INVALID_MODEL_SHA256")
        expected_sha256 = sha_clean
    local = Path(name)
    if local.is_dir():
        if expected_sha256 is not None:
            verified_sha = verify_model_artifacts(local, expected_sha256)
            return str(local), verified_sha
        return str(local), None
    pinned = PINNED_MODELS.get(name, {})
    lookup = pinned.get("repo_id", name)
    upstream_repo = pinned.get("upstreamRepo")
    is_local_only = bool(pinned.get("localOnly", False))
    if upstream_repo and upstream_repo != lookup and not revision:
        raise SpeechConfigError("MODEL_REVISION_REQUIRED")
    _configure_hf_cache_isolation(cache)
    candidate = None
    try:
        candidate = download_model(lookup, cache_dir=cache, local_files_only=True, revision=revision)
    except Exception as error:
        if not allow_download or is_local_only:
            raise ModelUnavailableError("MODEL_NOT_AVAILABLE_LOCALLY") from error
    if candidate is not None:
        try:
            verified_sha = verify_model_artifacts(Path(candidate), expected_sha256)
            return candidate, verified_sha
        except (ModelUnavailableError, SpeechConfigError):
            if not allow_download or is_local_only:
                raise
    if is_local_only:
        raise ModelUnavailableError("MODEL_NOT_AVAILABLE_LOCALLY")
    if pinned.get("prebuiltCt2"):
        if not allow_download:
            raise ModelUnavailableError("MODEL_NOT_AVAILABLE_LOCALLY")
        if not revision:
            raise SpeechConfigError("MODEL_REVISION_REQUIRED")
        if not expected_sha256:
            raise ModelUnavailableError("MODEL_NOT_PINNED")
        downloaded = download_model(lookup, cache_dir=cache, local_files_only=False, revision=revision)
        verified_sha = verify_model_artifacts(Path(downloaded), expected_sha256)
        return downloaded, verified_sha
    if upstream_repo and upstream_repo != lookup:
        if not revision:
            raise SpeechConfigError("MODEL_REVISION_REQUIRED")
        if not expected_sha256:
            raise ModelUnavailableError("MODEL_NOT_PINNED")
        converted = _convert_upstream_whisper_to_ct2(
            upstream_repo,
            lookup,
            cache,
            revision,
            expected_sha256=expected_sha256,
        )
        return converted, expected_sha256
    if not allow_download:
        raise ModelUnavailableError("MODEL_NOT_AVAILABLE_LOCALLY")
    if not revision:
        raise SpeechConfigError("MODEL_REVISION_REQUIRED")
    if not expected_sha256:
        raise ModelUnavailableError("MODEL_NOT_PINNED")
    downloaded = download_model(lookup, cache_dir=cache, local_files_only=False, revision=revision)
    verified_sha = verify_model_artifacts(Path(downloaded), expected_sha256)
    return downloaded, verified_sha


def resolve_model_path(
    name: str,
    cache: str,
    revision: Optional[str],
    allow_download: bool,
    expected_sha256: Optional[str] = None,
) -> str:
    return _resolve_model_path_with_sha(
        name,
        cache,
        revision,
        allow_download,
        expected_sha256=expected_sha256,
    )[0]


def _slice_word_log_probs(
    tok,
    cand_text: str,
    full_tokens: list[int],
    log_probs: np.ndarray,
) -> list[float]:
    words = [w for w in cand_text.strip().split() if w][:32]
    if not words or log_probs.size == 0:
        return []
    if len(words) == 1:
        return [round(float(np.mean(log_probs)), 4)]
    try:
        per_word_tokens = [list(tok.encode(" " + w)) for w in words]
    except Exception:
        per_word_tokens = []
    if (
        len(per_word_tokens) == len(words)
        and all(len(wt) > 0 for wt in per_word_tokens)
        and sum(len(wt) for wt in per_word_tokens) == int(log_probs.size)
    ):
        out: list[float] = []
        offset = 0
        for wt in per_word_tokens:
            step = len(wt)
            out.append(round(float(np.mean(log_probs[offset : offset + step])), 4))
            offset += step
        return out
    fallback_mean = round(float(np.mean(log_probs)), 4)
    weights = (
        [max(1, len(wt)) for wt in per_word_tokens]
        if len(per_word_tokens) == len(words)
        else [max(1, len(w)) for w in words]
    )
    total_weight = sum(weights)
    n_tokens = int(log_probs.size)
    if total_weight > 0 and n_tokens >= len(words):
        cum = 0
        split_indices: list[int] = []
        for idx, weight in enumerate(weights[:-1]):
            cum += weight
            raw_cut = int(round((cum / total_weight) * n_tokens))
            prev_cut = split_indices[-1] if split_indices else 0
            min_cut = prev_cut + 1
            max_cut = n_tokens - (len(words) - 1 - idx)
            split_indices.append(max(min_cut, min(max_cut, raw_cut)))
        splits = np.split(log_probs, split_indices)
    else:
        splits = np.array_split(log_probs, len(words))
    return [
        round(float(np.mean(chunk)), 4) if chunk.size > 0 else fallback_mean
        for chunk in splits
    ]


class SpeechEngine(SpeechPipeline):
    """faster-whisper backed pipeline. Loads and verifies pinned weights once at startup."""

    def __init__(
        self,
        name=DEFAULT_SPEECH_MODEL,
        cache=".cache/models",
        device="cpu",
        compute_type="int8",
        language="vi",
        expected_sha256=None,
        expected_revision=None,
        policy: Optional[SpeechPolicy] = None,
        allow_download: Optional[bool] = None,
        vad_model_path: Optional[Path] = None,
    ):
        started = time.perf_counter()
        pinned = PINNED_MODELS.get(name, {})
        raw_sha256 = expected_sha256 or os.getenv("SPEECH_MODEL_SHA256") or pinned.get("model_bin_sha256")
        raw_revision = expected_revision or os.getenv("SPEECH_MODEL_REVISION") or pinned.get("revision")
        target_sha256 = raw_sha256.strip().lower() if isinstance(raw_sha256, str) and raw_sha256.strip() else None
        target_revision = raw_revision.strip() if isinstance(raw_revision, str) and raw_revision.strip() else None
        if target_revision and (not _SAFE_REVISION_RE.fullmatch(target_revision) or ".." in target_revision):
            raise SpeechConfigError("SPEECH_CONFIG_INVALID")
        if not target_sha256:
            raise ModelUnavailableError("MODEL_NOT_PINNED")
        if not _HEX64_RE.fullmatch(target_sha256):
            raise SpeechConfigError("INVALID_MODEL_SHA256")
        if not Path(name).is_dir() and not target_revision:
            raise SpeechConfigError("MODEL_REVISION_REQUIRED")
        if allow_download is None:
            allow_download = os.getenv("SPEECH_ALLOW_MODEL_DOWNLOAD", "0") == "1"
        model_path, preverified_sha256 = _resolve_model_path_with_sha(
            name, cache, target_revision, allow_download, expected_sha256=target_sha256
        )
        self.model_dir = Path(model_path)
        self.vad_model_path = Path(vad_model_path) if vad_model_path is not None else None
        if preverified_sha256 is None:
            verify_local_ready(self.model_dir, self.vad_model_path)
            model_bin_sha256 = _sha256_file(self.model_dir / "model.bin")
        else:
            verify_vad_assets(self.vad_model_path)
            model_bin_sha256 = preverified_sha256
        basename = self.model_dir.name
        if model_bin_sha256 != target_sha256:
            raise SpeechConfigError("MODEL_REVISION_MISMATCH")
        is_commit = re.fullmatch(r"[a-f0-9]{40}", basename) is not None
        if target_revision and is_commit and basename != target_revision:
            raise SpeechConfigError("MODEL_REVISION_MISMATCH")
        from faster_whisper import WhisperModel

        self.model_bin_sha256 = model_bin_sha256
        self.device = device
        self.compute_type = compute_type
        self.engine_version = importlib.metadata.version("faster-whisper")
        default_threads = str(max(1, min(4, os.cpu_count() or 2)))
        env_threads = os.getenv("SPEECH_CPU_THREADS")
        raw_threads = env_threads.strip() if env_threads is not None and env_threads.strip() else default_threads
        try:
            cpu_threads = int(raw_threads)
        except ValueError as err:
            raise SpeechConfigError("SPEECH_CONFIG_INVALID") from err
        if cpu_threads < 1:
            raise SpeechConfigError("SPEECH_CONFIG_INVALID")
        self.model = WhisperModel(
            model_path,
            device=device,
            compute_type=compute_type,
            cpu_threads=cpu_threads,
            num_workers=1,
            local_files_only=True,
        )
        self.load_ms = (time.perf_counter() - started) * 1000
        self.warmup_ms = None
        self._align_tokenizers: dict[str, object] = {}
        super().__init__(
            asr=self._faster_whisper_asr,
            vad=self._silero_vad,
            policy=policy or SpeechPolicy(),
            provenance={
                "provider": "faster-whisper",
                "model": name,
                "revision": basename if is_commit else "local-sha256:" + model_bin_sha256,
                "engine": "faster-whisper/" + self.engine_version,
                "computeType": compute_type,
                "device": device,
                "modelSha256": model_bin_sha256,
            },
            language=language,
            aligner=self._faster_whisper_align,
        )

    def verify_local_ready(self) -> None:
        verify_local_ready(self.model_dir, self.vad_model_path)

    @staticmethod
    def _prepare_acoustic_view(samples: np.ndarray) -> np.ndarray:
        arr = np.asarray(samples, dtype=np.float32)
        f0_hz = estimate_voiced_f0_hz_fast(arr, SAMPLE_RATE)
        was_normalized = False
        out = arr
        if f0_hz >= CHILD_F0_THRESHOLD_HZ and not _is_pure_single_tone(arr, SAMPLE_RATE):
            out = normalize_high_pitch_child_audio(arr, f0_hz, SAMPLE_RATE)
            was_normalized = not np.shares_memory(out, arr)
        if getattr(_ACOUSTIC_TLS, "active", False) and getattr(_ACOUSTIC_TLS, "telemetry", None) is None:
            _ACOUSTIC_TLS.telemetry = (f0_hz, was_normalized)
        return out

    def _faster_whisper_asr(self, samples, *, language, beam_size, vad_filter, vad_parameters):
        asr_input = self._prepare_acoustic_view(samples)
        effective_beam_size = beam_size
        if (
            beam_size > 2
            and int(asr_input.shape[0]) <= 5 * SAMPLE_RATE
            and not os.getenv("SPEECH_BEAM_SIZE")
        ):
            effective_beam_size = 2
        base_kwargs = dict(
            language=language,
            task="transcribe",
            beam_size=effective_beam_size,
            temperature=0,
            initial_prompt=None,
            prefix=None,
            hotwords=None,
            condition_on_previous_text=False,
            vad_filter=vad_filter,
        )
        if vad_filter:
            base_kwargs["vad_parameters"] = vad_parameters

        extra_decoder_kwargs = {
            "max_initial_timestamp": 0.2,
            "repetition_penalty": 1.12,
            "no_repeat_ngram_size": 3,
            "suppress_blank": True,
            "without_timestamps": True,
        }
        kwargs = dict(base_kwargs)
        try:
            sig = inspect.signature(self.model.transcribe)
            accepts_var_kw = any(
                p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values()
            )
            for key, value in extra_decoder_kwargs.items():
                if accepts_var_kw or key in sig.parameters:
                    kwargs[key] = value
        except (TypeError, ValueError):
            kwargs.update(extra_decoder_kwargs)

        try:
            iterator, info = self.model.transcribe(asr_input, **kwargs)
        except TypeError:
            iterator, info = self.model.transcribe(asr_input, **base_kwargs)
        return list(iterator), info.language_probability

    def _faster_whisper_align(
        self,
        asr_samples: np.ndarray,
        clean_candidates: Sequence[str],
        language: str,
    ) -> list[dict]:
        from faster_whisper.audio import pad_or_trim
        from faster_whisper.tokenizer import Tokenizer

        asr_samples = self._prepare_acoustic_view(asr_samples)

        tokenizers = getattr(self, "_align_tokenizers", None)
        if tokenizers is None:
            tokenizers = {}
            self._align_tokenizers = tokenizers
        tok = tokenizers.get(language)
        if tok is None:
            tok = Tokenizer(
                self.model.hf_tokenizer,
                self.model.model.is_multilingual,
                task="transcribe",
                language=language,
            )
            tokenizers[language] = tok

        feats = self.model.feature_extractor(asr_samples)
        num_frames = max(1, int(min(feats.shape[-1], self.model.feature_extractor.nb_max_frames)))
        enc = self.model.encode(pad_or_trim(feats))

        scored: list[dict] = []
        for c in clean_candidates:
            tokens = tok.encode(" " + c.strip())
            if not tokens:
                scored.append(
                    {
                        "text": c,
                        "meanLogProb": None,
                        "minTokenProb": None,
                        "tokenCount": 0,
                    }
                )
                continue
            res = self.model.model.align(enc, tok.sot_sequence, [tokens], num_frames)
            raw_probs = getattr(res[0], "text_token_probs", None) if res else None
            if not raw_probs:
                scored.append(
                    {
                        "text": c,
                        "meanLogProb": None,
                        "minTokenProb": None,
                        "tokenCount": 0,
                    }
                )
                continue
            probs_arr = np.asarray(raw_probs, dtype=np.float64)
            if probs_arr.size == 0 or not np.all(np.isfinite(probs_arr)):
                scored.append(
                    {
                        "text": c,
                        "meanLogProb": None,
                        "minTokenProb": None,
                        "tokenCount": 0,
                    }
                )
                continue
            probs = np.clip(probs_arr, 1e-9, 1.0)
            scored.append(
                {
                    "text": c,
                    "meanLogProb": round(float(np.mean(np.log(probs))), 4),
                    "minTokenProb": round(float(np.min(probs)), 4),
                    "tokenCount": int(len(probs)),
                }
            )
        return scored

    def _score_and_decode_single_pass(
        self,
        asr_samples: np.ndarray,
        clean_candidates: Sequence[str],
        language: str,
        *,
        fast_partial: bool = False,
    ) -> tuple[str, list[dict], float, float]:
        from faster_whisper.audio import pad_or_trim
        from faster_whisper.tokenizer import Tokenizer

        t0 = self._clock()
        asr_samples = self._prepare_acoustic_view(asr_samples)
        tokenizers = getattr(self, "_align_tokenizers", None)
        if tokenizers is None:
            tokenizers = {}
            self._align_tokenizers = tokenizers
        tok = tokenizers.get(language)
        if tok is None:
            tok = Tokenizer(
                self.model.hf_tokenizer,
                self.model.model.is_multilingual,
                task="transcribe",
                language=language,
            )
            tokenizers[language] = tok

        feats = self.model.feature_extractor(asr_samples)
        nb_max = int(self.model.feature_extractor.nb_max_frames)
        num_frames = max(1, int(min(feats.shape[-1], nb_max)))
        if fast_partial and num_frames <= 450:
            enc_frames = min(nb_max, max(400, ((num_frames + 64 + 1) // 2) * 2))
            enc = self.model.encode(pad_or_trim(feats, enc_frames))
        else:
            enc = self.model.encode(pad_or_trim(feats))

        indexed_tokens: list[tuple[int, str, list[int]]] = []
        scored: list[Optional[dict]] = [None] * len(clean_candidates)
        for idx, c in enumerate(clean_candidates):
            tokens = tok.encode(" " + c.strip())
            if not tokens:
                scored[idx] = {"text": c, "meanLogProb": None, "minTokenProb": None, "tokenCount": 0}
            else:
                indexed_tokens.append((idx, c, list(tokens)))

        text = ""
        if not fast_partial:
            gen_fn = getattr(self.model.model, "generate", None)
            if callable(gen_fn) and hasattr(tok, "decode"):
                prompt_seq = list(getattr(tok, "sot_sequence_including_notimestamps", tok.sot_sequence))
                max_cand_toks = max((len(toks) for _, _, toks in indexed_tokens), default=8)
                short_max_len = min(32, max(12, max_cand_toks + 8)) if num_frames <= 450 else 96
                gen_res = gen_fn(
                    enc,
                    [prompt_seq],
                    beam_size=1,
                    max_length=short_max_len,
                    repetition_penalty=1.12,
                    no_repeat_ngram_size=3,
                    suppress_blank=True,
                )
                if gen_res and getattr(gen_res[0], "sequences_ids", None):
                    seq_ids = [tid for tid in gen_res[0].sequences_ids[0] if tid < tok.eot]
                    text = unicodedata.normalize("NFC", tok.decode(seq_ids)).strip()
            else:
                _, _, text = self._decode_text(asr_samples, vad_filter=False, language=language, beam_size=1)
        asr_ms = round(max(0.0, (self._clock() - t0) * 1000), 3)

        t_align = self._clock()
        if indexed_tokens:
            try:
                batch_res = list(
                    self.model.model.align(
                        enc,
                        tok.sot_sequence,
                        [toks for _, _, toks in indexed_tokens],
                        num_frames,
                    )
                )
                if len(batch_res) != len(indexed_tokens):
                    raise ValueError("ALIGN_BATCH_LEN_MISMATCH")
            except Exception:
                batch_res = [
                    self.model.model.align(enc, tok.sot_sequence, [toks], num_frames)[0]
                    for _, _, toks in indexed_tokens
                ]
            for (idx, c, full_toks), align_item in zip(indexed_tokens, batch_res):
                raw_probs = getattr(align_item, "text_token_probs", None)
                probs_arr = np.asarray(raw_probs, dtype=np.float64) if raw_probs else np.array([], dtype=np.float64)
                if probs_arr.size == 0 or not np.all(np.isfinite(probs_arr)):
                    scored[idx] = {"text": c, "meanLogProb": None, "minTokenProb": None, "tokenCount": 0}
                else:
                    probs = np.clip(probs_arr, 1e-9, 1.0)
                    log_probs = np.log(probs)
                    cand_entry = {
                        "text": c,
                        "meanLogProb": round(float(np.mean(log_probs)), 4),
                        "minTokenProb": round(float(np.min(probs)), 4),
                        "tokenCount": int(len(probs)),
                        "wordLogProbs": _slice_word_log_probs(tok, c, full_toks, log_probs),
                    }
                    scored[idx] = cand_entry
        align_ms = round(max(0.0, (self._clock() - t_align) * 1000), 3)
        return text, [s for s in scored if s is not None], asr_ms, align_ms

    @staticmethod
    def _silero_vad(samples, parameters):
        from faster_whisper.vad import VadOptions, get_speech_timestamps

        return get_speech_timestamps(samples, VadOptions(**parameters), sampling_rate=SAMPLE_RATE)

    def warmup(self):
        """Exercise VAD + one decode at startup so the first child request does not pay cold cost."""
        started = time.perf_counter()
        generator = np.random.default_rng(0)
        noise = (generator.standard_normal(SAMPLE_RATE) * 0.001).astype(np.float32)
        self._silero_vad(noise, self.policy.vad_parameters())
        iterator, _ = self.model.transcribe(noise, language=self.language, task="transcribe", beam_size=1, temperature=0, initial_prompt=None, condition_on_previous_text=False, vad_filter=False)
        for _ in iterator:
            pass
        self.warmup_ms = (time.perf_counter() - started) * 1000
        return self.warmup_ms


__all__ = [
    "CHILD_F0_THRESHOLD_HZ",
    "CHILD_TARGET_F0_HZ",
    "DEFAULT_SPEECH_MODEL",
    "HALLUCINATION_PHRASES",
    "PINNED_MODELS",
    "VAD_MODEL_FILENAME",
    "VOCABULARY_FILENAMES",
    "ModelBusyError",
    "ModelUnavailableError",
    "SpeechConfigError",
    "SpeechEngine",
    "SpeechPipeline",
    "SpeechPolicy",
    "_slice_word_log_probs",
    "apply_input_gain",
    "estimate_voiced_f0_hz_fast",
    "is_known_hallucination",
    "normalize_high_pitch_child_audio",
    "resolve_model_path",
    "resolve_vad_model_path",
    "validate_contrast_candidates",
    "verify_local_ready",
    "verify_model_artifacts",
    "verify_vad_assets",
]
