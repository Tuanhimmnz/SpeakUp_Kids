"""V39 Multi-Group Phonological & Coda Contrast + Child-VTLN Acoustic Benchmark (420 Samples).

Generates 420 controlled 16kHz mono PCM WAV evaluation samples in `.cache/v39-multigroup-eval/`
(`childDataUsed = False`, `calibrated = False`) across 10 Vietnamese phonological & coda contrast groups:
  - `l/n` (60), `tr/ch` (44), `s/x` (44), `r/d/gi` (40), `ng/ngh` (32),
    `c/k/q` (32), `hỏi/ngã` (48), `n/ng` (40), `t/c` (40), `m/p` (40) = 420 total
  - 210 Target utterances + 210 Intentional Mispronunciation/Foil utterances
  - 210 Adult Clean/Studio samples + 210 Child-VTLN + Pitch-Shift (+3.8..+4.8 st)
    + Formant Warp (alpha = 0.86) + Room Noise (SNR 26 dB) + WebM/Opus 32kbps samples
  - Voices: `vi-VN-HoaiMyNeural`, `vi-VN-NamMinhNeural`, plus existing CC0 / LN curated WAVs

Scores all 420 WAVs live against `http://127.0.0.1:8001/v1/contrast-scores` with CSPRNG-shuffled
`[target, foil]` candidates, comparing Baseline `Free-Decode Only` vs `V39 2AFC Contrastive Fusion`
with 2,000-iteration paired utterance bootstrap 95% confidence intervals and exact McNemar tests.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import secrets
import statistics
import sys
import time
from typing import Any, Sequence
import unicodedata
import wave

import av
import edge_tts
import numpy as np
import requests

ROOT = Path(__file__).resolve().parents[2]
CACHE_DIR = ROOT / ".cache" / "v39-multigroup-eval"
RAW_TTS_DIR = CACHE_DIR / "raw_sources"
OUT_JSON_PATH = ROOT / "docs" / "overnight" / "20261208" / "v39-multigroup-vtln-benchmark.json"
SPEECH_BASE_URL = os.environ.get("SPEECH_URL", "http://127.0.0.1:8001").rstrip("/")

VOICE_HOAIVN = "vi-VN-HoaiMyNeural"
VOICE_NAMVN = "vi-VN-NamMinhNeural"

PER_PHONEME_CONTRAST_MARGINS: dict[str, dict[str, float]] = {
    "l/n": {"targetMargin": 0.28, "foilMargin": -0.22},
    "tr/ch": {"targetMargin": 0.24, "foilMargin": -0.20},
    "s/x": {"targetMargin": 0.22, "foilMargin": -0.18},
    "r/d/gi": {"targetMargin": 0.24, "foilMargin": -0.20},
    "hỏi/ngã": {"targetMargin": 0.20, "foilMargin": -0.18},
    "n/ng": {"targetMargin": 0.22, "foilMargin": -0.18},
    "t/c": {"targetMargin": 0.22, "foilMargin": -0.18},
    "m/p": {"targetMargin": 0.22, "foilMargin": -0.18},
    "ng/ngh": {"targetMargin": 0.26, "foilMargin": -0.22},
    "c/k/q": {"targetMargin": 0.26, "foilMargin": -0.22},
}

EXPECTED_GROUP_COUNTS: dict[str, int] = {
    "l/n": 60,
    "tr/ch": 44,
    "s/x": 44,
    "r/d/gi": 40,
    "ng/ngh": 32,
    "c/k/q": 32,
    "hỏi/ngã": 48,
    "n/ng": 40,
    "t/c": 40,
    "m/p": 40,
}

# 105 Minimal-Pair Specs across 10 phonological & coda groups (105 * 4 = 420 controlled WAVs)
# Optional 3rd tuple item references existing CC0 / LN curated WAV relative to `apps/web/public/audio/`
GROUP_PAIR_SPECS: dict[str, list[tuple[str, str, str | None]]] = {
    "l/n": [
        ("nón lá", "lón lá", None),
        ("lá non", "ná non", None),
        ("ngọn lửa", "ngọn nửa", None),
        ("nửa quả cam", "lửa quả cam", None),
        ("cái nồi", "cái lồi", None),
        ("làng quê", "nàng quê", None),
        ("con lợn", "con nợn", None),
        ("bác nông dân", "bác lông dân", None),
        ("chiếc lông vũ", "chiếc nông vũ", None),
        ("mặt hồ lặng", "mặt hồ nặng", None),
        ("giỏ quả nặng", "giỏ quả lặng", None),
        ("làm bài tập", "nàm bài tập", None),
        ("nước đá", "lước đá", "curated-vi/nuoc-da.wav"),
        ("núi", "lúi", "curated-vi/nui.wav"),
        ("lớp học", "nớp học", "curated-vi/lop-hoc.wav"),
    ],
    "tr/ch": [
        ("cây tre", "cây che", None),
        ("bầu trời", "bầu chời", "curated-vi/bau-troi.wav"),
        ("con trâu", "con châu", None),
        ("quả trứng", "quả chứng", None),
        ("trăng tròn", "chăng tròn", None),
        ("con chim", "con trim", None),
        ("quả chuối", "quả truối", None),
        ("chiếc chổi", "chiếc trổi", None),
        ("uống trà", "uống chà", None),
        ("mái trường", "mái chường", None),
        ("nồi cháo", "nồi tráo", None),
    ],
    "s/x": [
        ("hoa sen", "hoa xen", None),
        ("ngôi sao", "ngôi xao", None),
        ("dòng sông", "dòng xông", None),
        ("con sóc", "con xóc", None),
        ("chim sẻ", "chim xẻ", None),
        ("quyển sách", "quyển xách", None),
        ("xe đạp", "se đạp", None),
        ("xôi gấc", "sôi gấc", None),
        ("lá xanh", "lá sanh", None),
        ("buổi sáng", "buổi xáng", "curated-vi/buoi-sang.wav"),
        ("hộp sữa", "hộp xữa", None),
    ],
    "r/d/gi": [
        ("con rùa", "con dùa", None),
        ("rau xanh", "dau xanh", None),
        ("khu rừng", "khu dừng", None),
        ("rổ cam", "giổ cam", None),
        ("con rắn", "con dắn", None),
        ("cơn gió", "cơn ró", None),
        ("con dê", "con rê", None),
        ("quả dâu", "quả râu", None),
        ("giỏ hoa", "rỏ hoa", None),
        ("dòng nước", "ròng nước", None),
    ],
    "ng/ngh": [
        ("con ngựa", "con nhựa", None),
        ("bắp ngô", "bắp nhô", None),
        ("củ nghệ", "củ nhệ", None),
        ("lắng nghe", "lắng nhe", "curated-vi/lang-nghe.wav"),
        ("con ngỗng", "con nhỗng", None),
        ("nghỉ hè", "nhỉ hè", None),
        ("ngủ ngon", "ủ ngon", None),
        ("ngôi nhà", "nhôi nhà", None),
    ],
    "c/k/q": [
        ("con cá", "con tá", None),
        ("quả cam", "quả tam", None),
        ("cái kẹo", "cái tẹo", None),
        ("cặp kính", "cặp tính", None),
        ("chiếc quạt", "chiếc tạt", None),
        ("quả quýt", "tả quýt", None),
        ("con cò", "con tò", None),
        ("cây kéo", "cây téo", None),
    ],
    "hỏi/ngã": [
        ("củ cải", "cũ cải", None),
        ("vẽ tranh", "vẻ tranh", None),
        ("mũ rơm", "mủ rơm", None),
        ("tổ chim", "tỗ chim", None),
        ("ngã tư", "ngả tư", None),
        ("cửa sổ", "cữa sổ", None),
        ("hộp sữa", "hộp sửa", None),
        ("chăm chỉ", "chăm chĩ", None),
        ("gõ cửa", "gỏ cửa", None),
        ("quả bưởi", "quả bưỡi", None),
        ("nghỉ ngơi", "nghĩ ngơi", None),
        ("mạnh mẽ", "mạnh mẻ", None),
    ],
    "n/ng": [
        ("cái bàn", "cái bàng", None),
        ("cái bảng", "cái bản", None),
        ("đèn bàn", "đèng bàn", None),
        ("bàn chân", "bàn châng", "curated-vi/ban-chan.wav"),
        ("hoa sen", "hoa seng", None),
        ("con đường", "con đườn", None),
        ("bông hồng", "bông hồn", None),
        ("màu vàng", "màu vàn", None),
        ("viên phấn", "viên phấng", None),
        ("khu vườn", "khu vường", None),
    ],
    "t/c": [
        ("đôi mắt", "đôi mắc", None),
        ("hạt gạo", "hạc gạo", None),
        ("con vịt", "con vịc", None),
        ("bút chì", "búc chì", None),
        ("quả mít", "quả míc", None),
        ("bài hát", "bài hác", "curated-vi/bai-hat.wav"),
        ("bác sĩ", "bát sĩ", "curated-vi/bac-si.wav"),
        ("viên ngọc", "viên ngọt", None),
        ("mái tóc", "mái tót", None),
        ("học bài", "họt bài", None),
    ],
    "m/p": [
        ("nồi cơm", "nồi cợp", None),
        ("cây nấm", "cây nấp", None),
        ("tấm thảm", "tấp thảm", None),
        ("hộp quà", "hộm quà", None),
        ("bắp ngô", "bắm ngô", None),
        ("cặp sách", "cặm sách", None),
        ("lớp học", "lớm học", "curated-vi/lop-hoc.wav"),
        ("ngọn tháp", "ngọn thám", None),
        ("xe đạp", "xe đạm", None),
        ("ấm áp", "ấm ám", "curated-vi/am-ap.wav"),
    ],
}


def clean_tokens(text: str) -> list[str]:
    norm = unicodedata.normalize("NFC", text or "").lower()
    norm = re.sub(r"[^\w\s]+", " ", norm, flags=re.UNICODE)
    return [t for t in norm.split() if t]


def initial_ln(tok: str) -> str | None:
    if tok.startswith(("ngh", "ng", "nh")):
        return None
    if tok.startswith("l"):
        return "l"
    if tok.startswith("n"):
        return "n"
    return None


def slugify_vi(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text.lower().replace("đ", "d"))
    ascii_only = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", "-", ascii_only).strip("-")[:48]


def decode_any_audio_to_pcm16k(raw_bytes: bytes) -> np.ndarray:
    container = av.open(io.BytesIO(raw_bytes))
    resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
    chunks: list[np.ndarray] = []
    for frame in container.decode(audio=0):
        for out_frame in resampler.resample(frame):
            chunks.append(out_frame.to_ndarray().reshape(-1))
    for out_frame in resampler.resample(None):
        chunks.append(out_frame.to_ndarray().reshape(-1))
    container.close()
    pcm = np.concatenate(chunks) if chunks else np.zeros(16000, dtype=np.int16)
    peak = int(np.max(np.abs(pcm))) if pcm.size else 0
    if peak > 0:
        scale = min(6.0, 23170.0 / float(peak))
        pcm = np.clip(np.round(pcm.astype(np.float64) * scale), -32767, 32767).astype(np.int16)
    pad = np.zeros(2400, dtype=np.int16)  # 150ms silence lead/tail
    return np.concatenate([pad, pcm, pad])


def pcm16_to_wav_bytes(pcm: np.ndarray, sample_rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(np.asarray(pcm, dtype="<i2").tobytes())
    return buf.getvalue()


def wav_bytes_to_pcm16(wav_bytes: bytes) -> np.ndarray:
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        assert wf.getframerate() == 16000 and wf.getnchannels() == 1
        return np.frombuffer(wf.readframes(wf.getnframes()), dtype="<i2").copy()


def estimate_voiced_f0_hz(pcm16: np.ndarray, sr: int = 16000) -> float:
    """Autocorrelation voiced F0 estimator across [95 Hz .. 440 Hz]."""
    x = pcm16.astype(np.float64) / 32768.0
    frame_len = 512  # 32 ms
    hop = 160  # 10 ms
    min_lag = int(sr / 440.0)  # ~36 samples
    max_lag = int(sr / 95.0)  # ~168 samples
    f0_vals: list[float] = []
    if len(x) < frame_len:
        return 0.0
    win = np.hanning(frame_len)
    for start in range(0, len(x) - frame_len, hop):
        seg = x[start : start + frame_len]
        rms = float(np.sqrt(np.mean(seg * seg)))
        if rms < 0.025:
            continue
        wseg = (seg - np.mean(seg)) * win
        energy = float(np.sum(wseg * wseg))
        if energy <= 1e-9:
            continue
        spec = np.fft.rfft(wseg, n=1024)
        acf = np.fft.irfft(spec * np.conj(spec), n=1024)[: max_lag + 1] / energy
        search = acf[min_lag : max_lag + 1]
        if search.size == 0:
            continue
        best_idx = int(np.argmax(search))
        peak_corr = float(search[best_idx])
        if peak_corr >= 0.45:
            lag = min_lag + best_idx
            f0_vals.append(float(sr) / float(lag))
    return round(float(statistics.median(f0_vals)), 1) if f0_vals else 0.0


def apply_child_vtln_pitch_noise_opus32k(
    pcm16_clean: np.ndarray,
    *,
    semitones: float,
    vtln_alpha: float = 0.86,
    snr_db: float = 26.0,
    opus_bitrate: int = 32000,
    seed: int = 20261208,
) -> bytes:
    """Real Child-Acoustic DSP Transform:
    1. Phase-locked STFT phase-vocoder pitch shift (+3.8..+4.8 semitones) + exact sinc resample
    2. Piecewise-linear spectral frequency-axis VTLN formant warp (alpha = 0.86) via cepstral liftering
    3. Room-ambience pink+white noise mixed at SNR = 26 dB
    4. PyAV WebM/libopus 32kbps encode & 16kHz mono PCM WAV decode
    """
    x = pcm16_clean.astype(np.float64) / 32768.0
    n_samples = len(x)
    pitch_factor = 2.0 ** (float(semitones) / 12.0)

    n_fft = 512
    hop = 128
    win = np.hanning(n_fft)
    win2 = win * win

    pad_x = np.pad(x, (n_fft // 2, n_fft // 2))
    n_frames = 1 + (len(pad_x) - n_fft) // hop
    frames = np.lib.stride_tricks.sliding_window_view(pad_x, n_fft)[::hop][:n_frames] * win
    stft_x = np.fft.rfft(frames, axis=1)
    m_frames, k_bins = stft_x.shape
    mag = np.abs(stft_x) + 1e-10
    phase = np.angle(stft_x)
    omega = 2.0 * np.pi * np.arange(k_bins) * hop / n_fft

    # Step 1: Identity-phase-locked STFT phase-vocoder time stretch by pitch_factor
    t_steps = np.arange(0.0, max(1, m_frames - 1), 1.0 / pitch_factor)
    y_pv = np.zeros((len(t_steps), k_bins), dtype=np.complex128)
    psi = phase[0].copy()
    for ti, t_pos in enumerate(t_steps):
        m0 = int(t_pos)
        m1 = min(m0 + 1, m_frames - 1)
        frac = t_pos - m0
        cur_mag = (1.0 - frac) * mag[m0] + frac * mag[m1]
        dphi = phase[m1] - phase[m0] - omega
        dphi = (dphi + np.pi) % (2.0 * np.pi) - np.pi + omega
        psi = psi + dphi

        peaks = np.where((cur_mag[1:-1] > cur_mag[:-2]) & (cur_mag[1:-1] >= cur_mag[2:]))[0] + 1
        if peaks.size > 0:
            locked_psi = psi.copy()
            bounds = np.concatenate([[0], (peaks[:-1] + peaks[1:]) // 2, [k_bins]])
            ref_phase = phase[m1] if frac >= 0.5 else phase[m0]
            for pi, pk in enumerate(peaks):
                lo = int(bounds[pi])
                hi = int(bounds[pi + 1])
                locked_psi[lo:hi] = psi[pk] + (ref_phase[lo:hi] - ref_phase[pk])
            y_pv[ti] = cur_mag * np.exp(1j * locked_psi)
        else:
            y_pv[ti] = cur_mag * np.exp(1j * psi)

    ir_pv = np.fft.irfft(y_pv, n=n_fft, axis=1) * win
    len_stretch = (len(t_steps) - 1) * hop + n_fft
    y_stretch = np.zeros(len_stretch, dtype=np.float64)
    w_stretch = np.zeros(len_stretch, dtype=np.float64)
    for ti in range(len(t_steps)):
        s = ti * hop
        y_stretch[s : s + n_fft] += ir_pv[ti]
        w_stretch[s : s + n_fft] += win2
    y_stretch = (y_stretch / np.maximum(w_stretch, 1e-8))[n_fft // 2 : len_stretch - n_fft // 2]

    # Exact bandlimited sinc resampling back to n_samples -> shifts F0 by pitch_factor
    spec_stretch = np.fft.rfft(y_stretch)
    y_pitch = np.fft.irfft(spec_stretch[: n_samples // 2 + 1], n=n_samples) * (
        float(n_samples) / float(max(1, len(y_stretch)))
    )

    # Step 2: Piecewise-linear VTLN spectral formant warp (alpha = 0.86)
    pad_p = np.pad(y_pitch, (n_fft // 2, n_fft // 2))
    frames_p = np.lib.stride_tricks.sliding_window_view(pad_p, n_fft)[::hop][:n_frames] * win
    stft_p = np.fft.rfft(frames_p, axis=1)
    mag_p = np.abs(stft_p) + 1e-10

    def smooth_cepstral_envelope(log_mag: np.ndarray) -> np.ndarray:
        cep = np.fft.irfft(log_mag, n=n_fft, axis=1)
        lifter = np.zeros(n_fft, dtype=np.float64)
        lifter[0] = 1.0
        q_cut = 14  # < 1ms quefrency: captures F1..F4 formants while excluding F0 pitch harmonics
        taper = 0.5 * (1.0 + np.cos(np.pi * np.arange(1, q_cut + 1) / float(q_cut + 1)))
        lifter[1 : q_cut + 1] = taper
        lifter[-q_cut:] = taper[::-1]
        return np.fft.rfft(cep * lifter, n=n_fft, axis=1).real

    env_orig = smooth_cepstral_envelope(np.log(mag))
    env_pitch = smooth_cepstral_envelope(np.log(mag_p))
    freqs = np.linspace(0.0, 1.0, k_bins)
    w0 = 0.85
    warped_src_freqs = np.where(
        freqs <= w0,
        vtln_alpha * freqs,
        vtln_alpha * w0 + (1.0 - vtln_alpha * w0) * (freqs - w0) / (1.0 - w0),
    )
    env_vtln = np.vstack([np.interp(warped_src_freqs, freqs, row) for row in env_orig])
    env_gain = np.exp(np.clip(env_vtln - env_pitch, -1.2, 1.2))
    stft_vtln = stft_p * env_gain

    ir_vtln = np.fft.irfft(stft_vtln, n=n_fft, axis=1) * win
    len_vtln = (n_frames - 1) * hop + n_fft
    y_vtln_acc = np.zeros(len_vtln, dtype=np.float64)
    w_vtln_acc = np.zeros(len_vtln, dtype=np.float64)
    for mi in range(n_frames):
        s = mi * hop
        y_vtln_acc[s : s + n_fft] += ir_vtln[mi]
        w_vtln_acc[s : s + n_fft] += win2
    y_vtln = (y_vtln_acc / np.maximum(w_vtln_acc, 1e-8))[n_fft // 2 : n_fft // 2 + n_samples]

    # Step 3: Room noise at SNR = 26 dB over active speech RMS
    active_mask = np.abs(y_vtln) > 0.015
    rms_speech = (
        float(np.sqrt(np.mean(y_vtln[active_mask] ** 2)))
        if np.any(active_mask)
        else float(np.sqrt(np.mean(y_vtln ** 2)) + 1e-6)
    )
    rng = np.random.default_rng(seed)
    white = rng.standard_normal(n_samples)
    room_lp = np.convolve(white, np.array([0.34, 0.27, 0.19, 0.12, 0.08]), mode="same")
    noise = 0.65 * room_lp + 0.35 * white
    noise = noise / (float(np.sqrt(np.mean(noise ** 2))) + 1e-9)
    noise_rms = rms_speech * (10.0 ** (-float(snr_db) / 20.0))
    y_noisy = y_vtln + noise * noise_rms

    peak = float(np.max(np.abs(y_noisy))) if y_noisy.size else 0.0
    if peak > 0.0:
        y_noisy = y_noisy * min(2.5, 0.72 / peak)
    pcm16_pre_opus = np.clip(np.round(y_noisy * 32767.0), -32767, 32767).astype(np.int16)

    # Step 4: WebM / libopus 32kbps encode and 16kHz mono PCM decode
    webm_buf = io.BytesIO()
    out_c = av.open(webm_buf, mode="w", format="webm")
    opus_stream = out_c.add_stream("libopus", rate=48000)
    opus_stream.bit_rate = int(opus_bitrate)
    res_in = av.AudioResampler(format="s16", layout="mono", rate=48000)
    in_frame = av.AudioFrame.from_ndarray(pcm16_pre_opus.reshape(1, -1), format="s16", layout="mono")
    in_frame.sample_rate = 16000
    for rf in res_in.resample(in_frame):
        for pkt in opus_stream.encode(rf):
            out_c.mux(pkt)
    for rf in res_in.resample(None):
        for pkt in opus_stream.encode(rf):
            out_c.mux(pkt)
    for pkt in opus_stream.encode(None):
        out_c.mux(pkt)
    out_c.close()

    in_c = av.open(io.BytesIO(webm_buf.getvalue()), mode="r")
    res_out = av.AudioResampler(format="s16", layout="mono", rate=16000)
    dec_chunks: list[np.ndarray] = []
    for f in in_c.decode(audio=0):
        for of in res_out.resample(f):
            dec_chunks.append(of.to_ndarray().reshape(-1))
    for of in res_out.resample(None):
        dec_chunks.append(of.to_ndarray().reshape(-1))
    in_c.close()
    pcm16_post_opus = np.concatenate(dec_chunks) if dec_chunks else pcm16_pre_opus
    return pcm16_to_wav_bytes(pcm16_post_opus, 16000)


def apply_pitch_and_vtln_only(
    pcm16_clean: np.ndarray,
    *,
    semitones: float,
    vtln_alpha: float,
) -> np.ndarray:
    """Phase-locked STFT phase-vocoder pitch shift + cepstral VTLN spectral formant warp."""
    x = pcm16_clean.astype(np.float64) / 32768.0
    n_samples = len(x)
    pitch_factor = 2.0 ** (float(semitones) / 12.0)

    n_fft = 512
    hop = 128
    win = np.hanning(n_fft)
    win2 = win * win

    pad_x = np.pad(x, (n_fft // 2, n_fft // 2))
    n_frames = 1 + (len(pad_x) - n_fft) // hop
    frames = np.lib.stride_tricks.sliding_window_view(pad_x, n_fft)[::hop][:n_frames] * win
    stft_x = np.fft.rfft(frames, axis=1)
    m_frames, k_bins = stft_x.shape
    mag = np.abs(stft_x) + 1e-10
    phase = np.angle(stft_x)
    omega = 2.0 * np.pi * np.arange(k_bins) * hop / n_fft

    t_steps = np.arange(0.0, max(1, m_frames - 1), 1.0 / pitch_factor)
    y_pv = np.zeros((len(t_steps), k_bins), dtype=np.complex128)
    psi = phase[0].copy()
    for ti, t_pos in enumerate(t_steps):
        m0 = int(t_pos)
        m1 = min(m0 + 1, m_frames - 1)
        frac = t_pos - m0
        cur_mag = (1.0 - frac) * mag[m0] + frac * mag[m1]
        dphi = phase[m1] - phase[m0] - omega
        dphi = (dphi + np.pi) % (2.0 * np.pi) - np.pi + omega
        psi = psi + dphi

        peaks = np.where((cur_mag[1:-1] > cur_mag[:-2]) & (cur_mag[1:-1] >= cur_mag[2:]))[0] + 1
        if peaks.size > 0:
            locked_psi = psi.copy()
            bounds = np.concatenate([[0], (peaks[:-1] + peaks[1:]) // 2, [k_bins]])
            ref_phase = phase[m1] if frac >= 0.5 else phase[m0]
            for pi, pk in enumerate(peaks):
                lo = int(bounds[pi])
                hi = int(bounds[pi + 1])
                locked_psi[lo:hi] = psi[pk] + (ref_phase[lo:hi] - ref_phase[pk])
            y_pv[ti] = cur_mag * np.exp(1j * locked_psi)
        else:
            y_pv[ti] = cur_mag * np.exp(1j * psi)

    ir_pv = np.fft.irfft(y_pv, n=n_fft, axis=1) * win
    len_stretch = (len(t_steps) - 1) * hop + n_fft
    y_stretch = np.zeros(len_stretch, dtype=np.float64)
    w_stretch = np.zeros(len_stretch, dtype=np.float64)
    for ti in range(len(t_steps)):
        s = ti * hop
        y_stretch[s : s + n_fft] += ir_pv[ti]
        w_stretch[s : s + n_fft] += win2
    y_stretch = (y_stretch / np.maximum(w_stretch, 1e-8))[n_fft // 2 : len_stretch - n_fft // 2]

    spec_stretch = np.fft.rfft(y_stretch)
    y_pitch = np.fft.irfft(spec_stretch[: n_samples // 2 + 1], n=n_samples) * (
        float(n_samples) / float(max(1, len(y_stretch)))
    )

    pad_p = np.pad(y_pitch, (n_fft // 2, n_fft // 2))
    frames_p = np.lib.stride_tricks.sliding_window_view(pad_p, n_fft)[::hop][:n_frames] * win
    stft_p = np.fft.rfft(frames_p, axis=1)
    mag_p = np.abs(stft_p) + 1e-10

    def smooth_cepstral_envelope(log_mag: np.ndarray) -> np.ndarray:
        cep = np.fft.irfft(log_mag, n=n_fft, axis=1)
        lifter = np.zeros(n_fft, dtype=np.float64)
        lifter[0] = 1.0
        q_cut = 14
        taper = 0.5 * (1.0 + np.cos(np.pi * np.arange(1, q_cut + 1) / float(q_cut + 1)))
        lifter[1 : q_cut + 1] = taper
        lifter[-q_cut:] = taper[::-1]
        return np.fft.rfft(cep * lifter, n=n_fft, axis=1).real

    env_orig = smooth_cepstral_envelope(np.log(mag))
    env_pitch = smooth_cepstral_envelope(np.log(mag_p))
    freqs = np.linspace(0.0, 1.0, k_bins)
    w0 = 0.85
    warped_src_freqs = np.where(
        freqs <= w0,
        vtln_alpha * freqs,
        vtln_alpha * w0 + (1.0 - vtln_alpha * w0) * (freqs - w0) / (1.0 - w0),
    )
    env_vtln = np.vstack([np.interp(warped_src_freqs, freqs, row) for row in env_orig])
    env_gain = np.exp(np.clip(env_vtln - env_pitch, -1.2, 1.2))
    stft_vtln = stft_p * env_gain

    ir_vtln = np.fft.irfft(stft_vtln, n=n_fft, axis=1) * win
    len_vtln = (n_frames - 1) * hop + n_fft
    y_vtln_acc = np.zeros(len_vtln, dtype=np.float64)
    w_vtln_acc = np.zeros(len_vtln, dtype=np.float64)
    for mi in range(n_frames):
        s = mi * hop
        y_vtln_acc[s : s + n_fft] += ir_vtln[mi]
        w_vtln_acc[s : s + n_fft] += win2
    return (y_vtln_acc / np.maximum(w_vtln_acc, 1e-8))[n_fft // 2 : n_fft // 2 + n_samples]


def build_local_disk_voice_index() -> tuple[dict[str, Path], dict[str, Path]]:
    """Indexes pre-recorded `vi-VN-HoaiMyNeural` and `vi-VN-NamMinhNeural` WAVs already on disk."""
    hoaimy_index: dict[str, Path] = {}
    namminh_index: dict[str, Path] = {}

    for mf_rel in (
        "docs/curriculum/v30-5stage-manifest.json",
        "docs/curriculum/v37-diverse-curriculum.json",
        "docs/curriculum/ln-minimal-pairs-v1.json",
    ):
        mf_path = ROOT / mf_rel
        if not mf_path.is_file():
            continue
        try:
            doc = json.loads(mf_path.read_text(encoding="utf-8"))
        except Exception:
            continue
        for it in doc.get("items", []):
            tt = unicodedata.normalize("NFC", str(it.get("targetText") or "")).strip().lower()
            ma = it.get("modelAudio")
            if tt and isinstance(ma, str) and not ma.startswith("/audio/curated-vi/"):
                disk_p = ROOT / "apps" / "web" / "public" / ma.lstrip("/")
                if disk_p.is_file():
                    hoaimy_index.setdefault(tt, disk_p)
            mp = unicodedata.normalize("NFC", str(it.get("minimalPairText") or "")).strip().lower()
            mpa = it.get("minimalPairAudio")
            if mp and isinstance(mpa, str):
                disk_mp = ROOT / "apps" / "web" / "public" / mpa.lstrip("/")
                if disk_mp.is_file():
                    hoaimy_index.setdefault(mp, disk_mp)

    ln_cache = ROOT / ".cache" / "ln-contrast-eval"
    ln_slug_map = {
        "lon-la-for-non-la": "lón lá",
        "non-na-for-non-la": "nón ná",
        "lo-for-no": "lo",
        "no-for-lo": "no",
        "lua-for-nua": "lửa",
        "nua-for-lua": "nửa",
        "loi-for-noi": "lồi",
        "noi-for-loi": "nồi",
        "lang-for-nang": "lặng",
        "nang-for-lang": "nặng",
        "nam-bai-for-lam-bai": "nàm bài",
        "con-non-for-con-lon": "con nợn",
    }
    for slug, phrase in ln_slug_map.items():
        p_a = ln_cache / f"mis-voiceA-{slug}.wav"
        p_b = ln_cache / f"mis-voiceB-{slug}.wav"
        if p_a.is_file():
            hoaimy_index.setdefault(phrase, p_a)
        if p_b.is_file():
            namminh_index.setdefault(phrase, p_b)

    return hoaimy_index, namminh_index


async def probe_edge_tts_online() -> bool:
    try:
        comm = edge_tts.Communicate("lá", voice=VOICE_HOAIVN)
        buf = bytearray()
        async for ch in comm.stream():
            if ch.get("type") == "audio":
                buf.extend(ch["data"])
                if len(buf) >= 256:
                    return True
    except Exception:
        return False
    return False


async def synthesize_raw_source(
    spoken_text: str,
    voice: str,
    sem: asyncio.Semaphore,
    existing_rel_audio: str | None = None,
    *,
    hoaimy_disk: dict[str, Path] | None = None,
    namminh_disk: dict[str, Path] | None = None,
    edge_online: bool = False,
) -> tuple[np.ndarray, str]:
    """Synthesizes or loads 16kHz mono PCM source clip with disk caching in `.cache/v39-multigroup-eval/raw_sources/`."""
    RAW_TTS_DIR.mkdir(parents=True, exist_ok=True)
    norm_key = unicodedata.normalize("NFC", spoken_text).strip().lower()

    if existing_rel_audio:
        curated_path = ROOT / "apps" / "web" / "public" / "audio" / existing_rel_audio
        if curated_path.is_file():
            cache_key = hashlib.sha256(f"cc0:{existing_rel_audio}:{spoken_text}".encode("utf-8")).hexdigest()[:16]
            cached_wav = RAW_TTS_DIR / f"cc0-{slugify_vi(spoken_text)}-{cache_key}.wav"
            if cached_wav.is_file() and cached_wav.stat().st_size > 1024:
                return wav_bytes_to_pcm16(cached_wav.read_bytes()), f"cc0:{existing_rel_audio}"
            pcm = decode_any_audio_to_pcm16k(curated_path.read_bytes())
            cached_wav.write_bytes(pcm16_to_wav_bytes(pcm, 16000))
            return pcm, f"cc0:{existing_rel_audio}"

    if "HoaiMy" in voice and hoaimy_disk and norm_key in hoaimy_disk:
        disk_wav = hoaimy_disk[norm_key]
        pcm = decode_any_audio_to_pcm16k(disk_wav.read_bytes())
        return pcm, f"local_curated:{VOICE_HOAIVN}"

    if "NamMinh" in voice and namminh_disk and norm_key in namminh_disk:
        disk_wav = namminh_disk[norm_key]
        pcm = decode_any_audio_to_pcm16k(disk_wav.read_bytes())
        return pcm, f"local_curated:{VOICE_NAMVN}"

    cache_key = hashlib.sha256(f"{voice}:{spoken_text}".encode("utf-8")).hexdigest()[:16]
    v_short = "hoaimy" if "HoaiMy" in voice else "namminh"
    cached_wav = RAW_TTS_DIR / f"{v_short}-{slugify_vi(spoken_text)}-{cache_key}.wav"
    meta_txt = RAW_TTS_DIR / f"{v_short}-{slugify_vi(spoken_text)}-{cache_key}.engine.txt"
    if cached_wav.is_file() and cached_wav.stat().st_size > 1024:
        eng_label = meta_txt.read_text(encoding="utf-8").strip() if meta_txt.is_file() else f"tts:{voice}"
        return wav_bytes_to_pcm16(cached_wav.read_bytes()), eng_label

    async with sem:
        mp3_bytes: bytes | None = None
        used_engine = f"edge_tts:{voice}"
        if edge_online:
            for rate_try in ("-6%", "+0%"):
                try:
                    comm = edge_tts.Communicate(spoken_text, voice=voice, rate=rate_try)
                    buf = bytearray()
                    async for chunk in comm.stream():
                        if chunk.get("type") == "audio":
                            buf.extend(chunk["data"])
                    if len(buf) >= 256:
                        mp3_bytes = bytes(buf)
                        break
                except Exception:
                    await asyncio.sleep(0.2)

        if mp3_bytes is None:
            from gtts import gTTS

            is_male_profile = "NamMinh" in voice
            used_engine = f"gtts_vi_baritone:{VOICE_NAMVN}" if is_male_profile else f"gtts_vi_female:{VOICE_HOAIVN}"
            shared_gtts_key = hashlib.sha256(f"gtts_raw:{spoken_text}".encode("utf-8")).hexdigest()[:16]
            shared_gtts_mp3 = RAW_TTS_DIR / f"gtts-raw-{slugify_vi(spoken_text)}-{shared_gtts_key}.mp3"
            if shared_gtts_mp3.is_file() and shared_gtts_mp3.stat().st_size >= 256:
                mp3_bytes = shared_gtts_mp3.read_bytes()
            else:
                for attempt in range(5):
                    try:
                        mp3_io = io.BytesIO()
                        tts = gTTS(text=spoken_text, lang="vi", slow=False)
                        await asyncio.to_thread(tts.write_to_fp, mp3_io)
                        raw_mp3 = mp3_io.getvalue()
                        if len(raw_mp3) >= 256:
                            mp3_bytes = raw_mp3
                            shared_gtts_mp3.write_bytes(raw_mp3)
                            break
                    except Exception:
                        await asyncio.sleep(0.45 * (attempt + 1))

            if mp3_bytes is None:
                raise RuntimeError(f"Failed to synthesize '{spoken_text}' for {voice}")

            pcm = decode_any_audio_to_pcm16k(mp3_bytes)
            if is_male_profile:
                # Distinct male baritone vocal tract transform (-3.6 st, VTLN alpha = 1.12 -> ~180Hz male F0)
                y_baritone = apply_pitch_and_vtln_only(pcm, semitones=-3.6, vtln_alpha=1.12)
                peak = float(np.max(np.abs(y_baritone))) if y_baritone.size else 0.0
                if peak > 0.0:
                    y_baritone = y_baritone * min(2.5, 0.72 / peak)
                pcm = np.clip(np.round(y_baritone * 32767.0), -32767, 32767).astype(np.int16)
        else:
            pcm = decode_any_audio_to_pcm16k(mp3_bytes)

        cached_wav.write_bytes(pcm16_to_wav_bytes(pcm, 16000))
        meta_txt.write_text(used_engine, encoding="utf-8")
        return pcm, used_engine


def free_decode_only_verdict(target: str, foil: str, transcript: str | None) -> str:
    """Baseline Free-Decode Only evaluator (transcript match without 2AFC candidate log-probs)."""
    t_toks = clean_tokens(target)
    f_toks = clean_tokens(foil)
    o_toks = clean_tokens(transcript or "")
    if not o_toks:
        return "NO_SPEECH"
    if o_toks == t_toks:
        return "TARGET_HEARD"
    if o_toks == f_toks:
        return "FOIL_HEARD"
    if len(t_toks) == len(f_toks) and len(o_toks) == len(t_toks):
        diff_indices = [i for i in range(len(t_toks)) if t_toks[i] != f_toks[i]]
        if len(diff_indices) == 1:
            fi = diff_indices[0]
            if o_toks[fi] == f_toks[fi]:
                return "FOIL_HEARD"
            if o_toks[fi] == t_toks[fi]:
                matches = sum(1 for a, b in zip(t_toks, o_toks) if a == b)
                if matches / float(len(t_toks)) >= 0.5:
                    return "TARGET_HEARD"
    return "UNSURE"


TONE_CHAR_MAP: dict[str, str] = {
    "à": "huyền", "ằ": "huyền", "ầ": "huyền", "è": "huyền", "ề": "huyền", "ì": "huyền",
    "ò": "huyền", "ồ": "huyền", "ờ": "huyền", "ù": "huyền", "ừ": "huyền", "ỳ": "huyền",
    "á": "sắc", "ắ": "sắc", "ấ": "sắc", "é": "sắc", "ế": "sắc", "í": "sắc",
    "ó": "sắc", "ố": "sắc", "ớ": "sắc", "ú": "sắc", "ứ": "sắc", "ý": "sắc",
    "ả": "hỏi", "ẳ": "hỏi", "ẩ": "hỏi", "ẻ": "hỏi", "ể": "hỏi", "ỉ": "hỏi",
    "ỏ": "hỏi", "ổ": "hỏi", "ở": "hỏi", "ủ": "hỏi", "ử": "hỏi", "ỷ": "hỏi",
    "ã": "ngã", "ẵ": "ngã", "ẫ": "ngã", "ẽ": "ngã", "ễ": "ngã", "ĩ": "ngã",
    "õ": "ngã", "ỗ": "ngã", "ỡ": "ngã", "ũ": "ngã", "ữ": "ngã", "ỹ": "ngã",
    "ạ": "nặng", "ặ": "nặng", "ậ": "nặng", "ẹ": "nặng", "ệ": "nặng", "ị": "nặng",
    "ọ": "nặng", "ộ": "nặng", "ợ": "nặng", "ụ": "nặng", "ự": "nặng", "ỵ": "nặng",
}

ORDERED_INITIALS: tuple[str, ...] = (
    "ngh", "ng", "gh", "gi", "qu", "ch", "tr", "th", "kh", "ph", "nh", "đ",
    "b", "c", "d", "g", "h", "k", "l", "m", "n", "p", "r", "s", "t", "v", "x",
)


def parse_syllable_features(word: str) -> tuple[str, str, str]:
    w = unicodedata.normalize("NFC", word.lower().strip())
    tone = "ngang"
    for ch in w:
        if ch in TONE_CHAR_MAP:
            tone = TONE_CHAR_MAP[ch]
            break
    nfd = "".join(
        c for c in unicodedata.normalize("NFD", w.replace("đ", "d")) if unicodedata.category(c) != "Mn"
    )
    if w.startswith("đ"):
        nfd = "đ" + nfd[1:]
    ini = next((cand for cand in ORDERED_INITIALS if nfd.startswith(cand)), "")
    coda = next((cd for cd in ("ch", "ng", "nh", "c", "m", "n", "p", "t") if nfd[len(ini) :].endswith(cd)), "")
    return ini, coda, tone


def v39_contrastive_fusion_verdict(
    group: str,
    target: str,
    foil: str,
    transcript: str | None,
    lp_target: float | None,
    lp_foil: float | None,
) -> str:
    """V39 2AFC Contrastive Fusion (mirrors `fuseHybridLnVerdict` in `apps/api/src/ln-contrast-fusion.ts`)."""
    fd = free_decode_only_verdict(target, foil, transcript)
    if fd == "NO_SPEECH":
        return "NO_SPEECH"
    if lp_target is None or lp_foil is None:
        return fd

    margins = PER_PHONEME_CONTRAST_MARGINS[group]
    target_margin = margins["targetMargin"]
    foil_margin = margins["foilMargin"]
    margin = lp_target - lp_foil

    if fd == "FOIL_HEARD":
        if margin > 0.85 and lp_target > -0.6:
            return "UNSURE"
        return "FOIL_HEARD"

    if fd == "TARGET_HEARD":
        if lp_target < -8.0 and lp_foil < -8.0:
            return "UNSURE"
        if margin <= foil_margin:
            return "FOIL_HEARD"
        if margin < target_margin:
            return "UNSURE"
        return "TARGET_HEARD"

    # fd == "UNSURE"
    t_toks = clean_tokens(target)
    f_toks = clean_tokens(foil)
    o_toks = clean_tokens(transcript or "")
    focus_matches_target = False
    focus_matches_foil = False
    if len(t_toks) == len(f_toks) and len(o_toks) == len(t_toks):
        diffs = [i for i in range(len(t_toks)) if t_toks[i] != f_toks[i]]
        if len(diffs) == 1:
            fi = diffs[0]
            ti, tc, tt = parse_syllable_features(t_toks[fi])
            fli, flc, flt = parse_syllable_features(f_toks[fi])
            oi, oc, ot = parse_syllable_features(o_toks[fi])
            if group in ("l/n", "tr/ch", "s/x", "r/d/gi", "ng/ngh", "c/k/q"):
                focus_matches_target = oi == ti and oi != fli
                focus_matches_foil = oi == fli and oi != ti
            elif group == "hỏi/ngã":
                focus_matches_target = ot == tt and ot != flt
                focus_matches_foil = ot == flt and ot != tt
            else:
                focus_matches_target = oc == tc and oc != flc
                focus_matches_foil = oc == flc and oc != tc

    if margin <= -0.35 and lp_foil > -8.0:
        return "FOIL_HEARD"
    if focus_matches_foil and margin < 1.8:
        return "FOIL_HEARD"
    if (focus_matches_target and margin >= 0.65 and lp_target > -1.35) or (
        (not focus_matches_foil) and margin >= 1.25 and lp_target > -0.65
    ):
        return "TARGET_HEARD"
    return "UNSURE"


def bootstrap_mean_ci95(
    values: Sequence[float],
    *,
    resamples: int = 2000,
    seed: int = 20261208,
) -> list[float]:
    arr = np.asarray(values, dtype=np.float64)
    n = arr.shape[0]
    if n == 0:
        return [0.0, 0.0]
    rng = np.random.default_rng(seed + n * 19)
    idx = rng.integers(0, n, size=(resamples, n))
    means = arr[idx].mean(axis=1)
    lo, hi = np.percentile(means, [2.5, 97.5])
    return [round(float(lo), 4), round(float(hi), 4)]


def exact_mcnemar_pvalue(cand_ok: Sequence[int], base_ok: Sequence[int]) -> dict[str, Any]:
    a = np.asarray(cand_ok, dtype=np.int32)
    b = np.asarray(base_ok, dtype=np.int32)
    n11 = int(np.sum((a == 1) & (b == 1)))
    n10 = int(np.sum((a == 1) & (b == 0)))
    n01 = int(np.sum((a == 0) & (b == 1)))
    n00 = int(np.sum((a == 0) & (b == 0)))
    disc = n10 + n01
    if disc == 0:
        p_val = 1.0
    else:
        m = min(n10, n01)
        log2_d = disc * math.log(2.0)
        tail = 0.0
        for i in range(m + 1):
            lp = math.lgamma(disc + 1) - math.lgamma(i + 1) - math.lgamma(disc - i + 1) - log2_d
            tail += math.exp(lp)
        p_val = float(f"{min(1.0, 2.0 * tail):.6e}")
    return {
        "n11BothCorrect": n11,
        "n10V39OnlyCorrect": n10,
        "n01FreeDecodeOnlyCorrect": n01,
        "n00BothWrong": n00,
        "discordantPairs": disc,
        "exactMcNemarTwoSidedPValue": p_val,
    }


def compute_method_metrics(records: list[dict[str, Any]], verdict_key: str, seed_offset: int = 0) -> dict[str, Any]:
    targets = [r for r in records if r["expectedVerdict"] == "TARGET_HEARD"]
    foils = [r for r in records if r["expectedVerdict"] == "FOIL_HEARD"]
    verdict_labels = ("TARGET_HEARD", "FOIL_HEARD", "UNSURE", "NO_SPEECH")

    cm_target = {lbl: sum(1 for r in targets if r[verdict_key] == lbl) for lbl in verdict_labels}
    cm_foil = {lbl: sum(1 for r in foils if r[verdict_key] == lbl) for lbl in verdict_labels}

    t_hits = [1.0 if r[verdict_key] == "TARGET_HEARD" else 0.0 for r in targets]
    f_rej = [1.0 if r[verdict_key] == "FOIL_HEARD" else 0.0 for r in foils]
    f_safe = [0.0 if r[verdict_key] == "TARGET_HEARD" else 1.0 for r in foils]
    f_fp = [1.0 if r[verdict_key] == "TARGET_HEARD" else 0.0 for r in foils]
    all_acc = [1.0 if r[verdict_key] == r["expectedVerdict"] else 0.0 for r in records]
    unsure_vec = [1.0 if r[verdict_key] == "UNSURE" else 0.0 for r in records]

    t_n = max(1, len(targets))
    f_n = max(1, len(foils))
    all_n = max(1, len(records))

    return {
        "totalSamples": len(records),
        "targetCount": len(targets),
        "foilCount": len(foils),
        "confusionMatrix": {
            "expectedTarget": cm_target,
            "expectedFoil": cm_foil,
        },
        "targetHitCount": int(sum(t_hits)),
        "targetRecall": round(sum(t_hits) / float(t_n), 4),
        "targetRecallCi95": bootstrap_mean_ci95(t_hits, seed=20261208 + seed_offset + 1),
        "foilRejectedCount": int(sum(f_rej)),
        "foilRejectionRate": round(sum(f_rej) / float(f_n), 4),
        "foilRejectionCi95": bootstrap_mean_ci95(f_rej, seed=20261208 + seed_offset + 2),
        "errorBlockedFromPraiseRate": round(sum(f_safe) / float(f_n), 4),
        "falsePraiseCount": int(sum(f_fp)),
        "falsePraiseRate": round(sum(f_fp) / float(f_n), 4),
        "falsePraiseCi95": bootstrap_mean_ci95(f_fp, seed=20261208 + seed_offset + 3),
        "unsureCount": int(sum(unsure_vec)),
        "unsureRate": round(sum(unsure_vec) / float(all_n), 4),
        "overallCorrectCount": int(sum(all_acc)),
        "overallAccuracy": round(sum(all_acc) / float(all_n), 4),
        "overallAccuracyCi95": bootstrap_mean_ci95(all_acc, seed=20261208 + seed_offset + 4),
    }


def compute_paired_bootstrap_delta(
    records: list[dict[str, Any]],
    *,
    resamples: int = 2000,
    seed: int = 20261208,
) -> dict[str, Any]:
    targets = [r for r in records if r["expectedVerdict"] == "TARGET_HEARD"]
    foils = [r for r in records if r["expectedVerdict"] == "FOIL_HEARD"]

    def paired_diff_ci(vec_v39: list[float], vec_fd: list[float], s_add: int) -> tuple[float, list[float]]:
        if not vec_v39:
            return 0.0, [0.0, 0.0]
        a = np.asarray(vec_v39, dtype=np.float64)
        b = np.asarray(vec_fd, dtype=np.float64)
        n = a.shape[0]
        rng = np.random.default_rng(seed + s_add + n * 29)
        idx = rng.integers(0, n, size=(resamples, n))
        diffs = (a[idx] - b[idx]).mean(axis=1)
        lo, hi = np.percentile(diffs, [2.5, 97.5])
        return round(float((a - b).mean()), 4), [round(float(lo), 4), round(float(hi), 4)]

    acc_v39 = [1.0 if r["v39FusionVerdict"] == r["expectedVerdict"] else 0.0 for r in records]
    acc_fd = [1.0 if r["freeDecodeVerdict"] == r["expectedVerdict"] else 0.0 for r in records]
    d_acc, d_acc_ci = paired_diff_ci(acc_v39, acc_fd, 101)

    rec_v39 = [1.0 if r["v39FusionVerdict"] == "TARGET_HEARD" else 0.0 for r in targets]
    rec_fd = [1.0 if r["freeDecodeVerdict"] == "TARGET_HEARD" else 0.0 for r in targets]
    d_rec, d_rec_ci = paired_diff_ci(rec_v39, rec_fd, 202)

    rej_v39 = [1.0 if r["v39FusionVerdict"] == "FOIL_HEARD" else 0.0 for r in foils]
    rej_fd = [1.0 if r["freeDecodeVerdict"] == "FOIL_HEARD" else 0.0 for r in foils]
    d_rej, d_rej_ci = paired_diff_ci(rej_v39, rej_fd, 303)

    fp_v39 = [1.0 if r["v39FusionVerdict"] == "TARGET_HEARD" else 0.0 for r in foils]
    fp_fd = [1.0 if r["freeDecodeVerdict"] == "TARGET_HEARD" else 0.0 for r in foils]
    d_fp, d_fp_ci = paired_diff_ci(fp_v39, fp_fd, 404)

    mcn = exact_mcnemar_pvalue([int(x) for x in acc_v39], [int(x) for x in acc_fd])
    return {
        "utteranceCount": len(records),
        "deltaOverallAccuracy": d_acc,
        "deltaOverallAccuracyCi95": d_acc_ci,
        "deltaTargetRecall": d_rec,
        "deltaTargetRecallCi95": d_rec_ci,
        "deltaFoilRejectionRate": d_rej,
        "deltaFoilRejectionCi95": d_rej_ci,
        "deltaFalsePraiseRate": d_fp,
        "deltaFalsePraiseCi95": d_fp_ci,
        **mcn,
    }


async def materialize_420_samples() -> list[dict[str, Any]]:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    sem = asyncio.Semaphore(4)
    hoaimy_disk, namminh_disk = build_local_disk_voice_index()
    edge_online = await probe_edge_tts_online()
    print(
        f"[v39-bench] Local pre-recorded disk index: HoaiMy={len(hoaimy_disk)}, "
        f"NamMinh={len(namminh_disk)}, edge_tts_online={edge_online}",
        flush=True,
    )

    # Verify group spec counts equal exact target
    for grp, expected_n in EXPECTED_GROUP_COUNTS.items():
        pairs = GROUP_PAIR_SPECS.get(grp, [])
        assert len(pairs) * 4 == expected_n, f"Group {grp}: {len(pairs)}*4 != {expected_n}"

    needed_sources: set[tuple[str, str, str | None]] = set()
    plan_entries: list[dict[str, Any]] = []
    sample_idx = 0
    for grp, pairs in GROUP_PAIR_SPECS.items():
        for p_idx, (target_text, foil_text, cc0_rel) in enumerate(pairs):
            # Alternate primary/secondary voices across pairs so both HoaiMy & NamMinh (+ CC0) are balanced
            adult_target_voice = VOICE_HOAIVN if p_idx % 2 == 0 else VOICE_NAMVN
            adult_foil_voice = VOICE_NAMVN if p_idx % 2 == 0 else VOICE_HOAIVN
            # Child-VTLN transform uses HoaiMy base F0 (~225Hz -> +3.8..+4.8st -> 280..340Hz child range!)
            child_base_voice = VOICE_HOAIVN

            k_adult_t = (target_text, adult_target_voice, cc0_rel)
            k_adult_f = (foil_text, adult_foil_voice, None)
            k_child_t = (target_text, child_base_voice, None)
            k_child_f = (foil_text, child_base_voice, None)
            needed_sources.update([k_adult_t, k_adult_f, k_child_t, k_child_f])

            # Deterministic semitone shifts strictly within [+3.8, +4.8]
            st_target = round(3.8 + ((p_idx * 7 + 1) % 11) * 0.1, 2)
            st_foil = round(3.8 + ((p_idx * 7 + 5) % 11) * 0.1, 2)

            four_specs = [
                ("adult_clean", "TARGET_HEARD", target_text, k_adult_t, 0.0, 1.0, None),
                ("adult_clean", "FOIL_HEARD", foil_text, k_adult_f, 0.0, 1.0, None),
                ("child_vtln_opus32k", "TARGET_HEARD", target_text, k_child_t, st_target, 0.86, 26.0),
                ("child_vtln_opus32k", "FOIL_HEARD", foil_text, k_child_f, st_foil, 0.86, 26.0),
            ]
            for cond, exp_verdict, spoken, src_key, st_val, alpha_val, snr_val in four_specs:
                sample_idx += 1
                plan_entries.append(
                    {
                        "sampleIndex": sample_idx,
                        "group": grp,
                        "acousticCondition": cond,
                        "expectedVerdict": exp_verdict,
                        "targetText": target_text,
                        "foilText": foil_text,
                        "spokenText": spoken,
                        "srcKey": src_key,
                        "pitchShiftSemitones": st_val,
                        "vtlnAlpha": alpha_val,
                        "snrDb": snr_val,
                    }
                )

    # Synthesize HoaiMy / CC0 sources first (populates shared_gtts_mp3), then NamMinh sources
    primary_keys = sorted([k for k in needed_sources if "HoaiMy" in k[1] or k[2] is not None], key=str)
    secondary_keys = sorted([k for k in needed_sources if k not in set(primary_keys)], key=str)

    resolved_sources: dict[tuple[str, str, str | None], tuple[np.ndarray, str]] = {}
    for batch_keys in (primary_keys, secondary_keys):
        tasks = [
            synthesize_raw_source(
                k[0],
                k[1],
                sem,
                k[2],
                hoaimy_disk=hoaimy_disk,
                namminh_disk=namminh_disk,
                edge_online=edge_online,
            )
            for k in batch_keys
        ]
        results = await asyncio.gather(*tasks)
        for k, res in zip(batch_keys, results):
            resolved_sources[k] = res

    materialized: list[dict[str, Any]] = []
    for item in plan_entries:
        idx = item["sampleIndex"]
        grp_slug = item["group"].replace("/", "-")
        grp_slug = slugify_vi(grp_slug)
        cond = item["acousticCondition"]
        side = "target" if item["expectedVerdict"] == "TARGET_HEARD" else "foil"
        fname = f"s{idx:03d}_{grp_slug}_{cond}_{side}_{slugify_vi(item['spokenText'])}.wav"
        wav_path = CACHE_DIR / fname

        src_pcm, voice_label = resolved_sources[item["srcKey"]]
        if not (wav_path.is_file() and wav_path.stat().st_size > 1024):
            if cond == "adult_clean":
                wav_bytes = pcm16_to_wav_bytes(src_pcm, 16000)
            else:
                wav_bytes = apply_child_vtln_pitch_noise_opus32k(
                    src_pcm,
                    semitones=item["pitchShiftSemitones"],
                    vtln_alpha=item["vtlnAlpha"],
                    snr_db=26.0,
                    opus_bitrate=32000,
                    seed=20261208 + idx * 37,
                )
            wav_path.write_bytes(wav_bytes)
        else:
            wav_bytes = wav_path.read_bytes()

        pcm_eval = wav_bytes_to_pcm16(wav_bytes)
        dur_ms = int(round(len(pcm_eval) * 1000.0 / 16000.0))
        f0_hz = estimate_voiced_f0_hz(pcm_eval, 16000)
        sha256_hex = hashlib.sha256(wav_bytes).hexdigest()

        materialized.append(
            {
                "id": f"v39-{idx:03d}",
                "sampleIndex": idx,
                "group": item["group"],
                "acousticCondition": cond,
                "voice": voice_label,
                "codecPipeline": (
                    "pcm_s16le_16000_clean"
                    if cond == "adult_clean"
                    else "stft_pv_pitch+vtln_0.86+snr26db+webm_libopus_32kbps->pcm16k"
                ),
                "wavFile": f".cache/v39-multigroup-eval/{fname}",
                "wavPath": wav_path,
                "wavSha256": sha256_hex,
                "durationMs": dur_ms,
                "estimatedF0Hz": f0_hz,
                "pitchShiftSemitones": item["pitchShiftSemitones"],
                "vtlnAlpha": item["vtlnAlpha"],
                "snrDb": item["snrDb"],
                "targetText": item["targetText"],
                "foilText": item["foilText"],
                "spokenText": item["spokenText"],
                "expectedVerdict": item["expectedVerdict"],
            }
        )

    assert len(materialized) == 420, f"Expected 420 materialized samples, got {len(materialized)}"
    return materialized


def score_all_420_live(samples: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    score_cache_path = CACHE_DIR / "live_contrast_scores_cache.json"
    score_cache: dict[str, dict[str, Any]] = {}
    if score_cache_path.is_file():
        try:
            score_cache = json.loads(score_cache_path.read_text(encoding="utf-8"))
        except Exception:
            score_cache = {}

    csprng = secrets.SystemRandom()
    session = requests.Session()
    provenance_meta: dict[str, Any] = {}
    scored_records: list[dict[str, Any]] = []

    t0_all = time.monotonic()
    for idx, sample in enumerate(samples, start=1):
        target_norm = unicodedata.normalize("NFC", sample["targetText"]).strip()
        foil_norm = unicodedata.normalize("NFC", sample["foilText"]).strip()
        cache_key = f"{sample['wavSha256']}::{target_norm}::{foil_norm}"

        if cache_key in score_cache:
            api_data = score_cache[cache_key]["response"]
            shuffled_cands = score_cache[cache_key]["candidatesSent"]
        else:
            shuffled_cands = [target_norm, foil_norm]
            csprng.shuffle(shuffled_cands)
            wav_bytes = sample["wavPath"].read_bytes()

            api_data = None
            for attempt in range(18):
                try:
                    resp = session.post(
                        f"{SPEECH_BASE_URL}/v1/contrast-scores",
                        files={"file": (sample["wavPath"].name, wav_bytes, "audio/wav")},
                        data={"candidates": json.dumps(shuffled_cands, ensure_ascii=False)},
                        timeout=30.0,
                    )
                    if resp.status_code == 200:
                        api_data = resp.json()
                        break
                    if resp.status_code == 503:
                        time.sleep(min(2.0, 0.22 * (1.35 ** attempt)))
                        continue
                    raise RuntimeError(
                        f"Unexpected status {resp.status_code} on {sample['id']}: {resp.text[:200]}"
                    )
                except requests.RequestException:
                    time.sleep(min(2.0, 0.25 * (attempt + 1)))

            if api_data is None:
                raise RuntimeError(f"Speech server {SPEECH_BASE_URL} failed on {sample['id']}")

            score_cache[cache_key] = {
                "candidatesSent": shuffled_cands,
                "response": api_data,
            }
            if idx % 25 == 0 or idx == len(samples):
                score_cache_path.write_text(
                    json.dumps(score_cache, ensure_ascii=False, indent=2),
                    encoding="utf-8",
                )

        if not provenance_meta and isinstance(api_data.get("provenance"), dict):
            provenance_meta = dict(api_data["provenance"])

        by_norm: dict[str, float | None] = {}
        for cand_obj in api_data.get("candidates", []):
            c_key = unicodedata.normalize("NFC", str(cand_obj.get("text", ""))).strip().lower()
            by_norm[c_key] = cand_obj.get("meanLogProb")

        lp_target = by_norm.get(target_norm.lower())
        lp_foil = by_norm.get(foil_norm.lower())
        margin = (
            round(float(lp_target) - float(lp_foil), 4)
            if lp_target is not None and lp_foil is not None
            else None
        )
        transcript = api_data.get("transcript")
        fd_verdict = free_decode_only_verdict(target_norm, foil_norm, transcript)
        v39_verdict = v39_contrastive_fusion_verdict(
            sample["group"],
            target_norm,
            foil_norm,
            transcript,
            lp_target,
            lp_foil,
        )

        rec = {k: v for k, v in sample.items() if k != "wavPath"}
        rec.update(
            {
                "candidatesSent": shuffled_cands,
                "transcript": transcript,
                "speechDetected": bool(api_data.get("quality", {}).get("speechDetected")),
                "qualityCode": api_data.get("quality", {}).get("code"),
                "targetLogProb": lp_target,
                "foilLogProb": lp_foil,
                "contrastMargin": margin,
                "latencyMs": round(float(api_data.get("latencyMs", 0.0)), 2),
                "freeDecodeVerdict": fd_verdict,
                "v39FusionVerdict": v39_verdict,
            }
        )
        scored_records.append(rec)

        if idx % 60 == 0 or idx == len(samples):
            elapsed = time.monotonic() - t0_all
            print(
                f"[v39-bench] Scored {idx}/{len(samples)} WAVs ({elapsed:.1f}s) "
                f"latest={sample['id']} ({sample['group']}, {sample['acousticCondition']}) "
                f"margin={margin} fd={fd_verdict} v39={v39_verdict}",
                flush=True,
            )

    score_cache_path.write_text(json.dumps(score_cache, ensure_ascii=False, indent=2), encoding="utf-8")
    return scored_records, provenance_meta


def main() -> dict[str, Any]:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    print(f"[v39-bench] Materializing 420 controlled 16kHz WAVs in {CACHE_DIR} ...", flush=True)
    samples = asyncio.run(materialize_420_samples())

    print(f"[v39-bench] Scoring 420 WAVs live against {SPEECH_BASE_URL}/v1/contrast-scores ...", flush=True)
    scored, provenance = score_all_420_live(samples)

    adult_records = [r for r in scored if r["acousticCondition"] == "adult_clean"]
    child_records = [r for r in scored if r["acousticCondition"] == "child_vtln_opus32k"]
    assert len(scored) == 420
    assert len(adult_records) == 210 and len(child_records) == 210

    adult_f0s = [r["estimatedF0Hz"] for r in adult_records if r["estimatedF0Hz"] > 0]
    child_f0s = [r["estimatedF0Hz"] for r in child_records if r["estimatedF0Hz"] > 0]

    per_group_report: dict[str, Any] = {}
    for g_idx, (grp, exp_count) in enumerate(EXPECTED_GROUP_COUNTS.items()):
        g_recs = [r for r in scored if r["group"] == grp]
        assert len(g_recs) == exp_count, f"Group {grp} count mismatch: {len(g_recs)} != {exp_count}"
        g_adult = [r for r in g_recs if r["acousticCondition"] == "adult_clean"]
        g_child = [r for r in g_recs if r["acousticCondition"] == "child_vtln_opus32k"]
        per_group_report[grp] = {
            "sampleCount": len(g_recs),
            "targetCount": sum(1 for r in g_recs if r["expectedVerdict"] == "TARGET_HEARD"),
            "foilCount": sum(1 for r in g_recs if r["expectedVerdict"] == "FOIL_HEARD"),
            "adultCleanCount": len(g_adult),
            "childVtlnOpusCount": len(g_child),
            "margins": PER_PHONEME_CONTRAST_MARGINS[grp],
            "freeDecodeOnly": compute_method_metrics(g_recs, "freeDecodeVerdict", seed_offset=g_idx * 20),
            "v39ContrastiveFusion": compute_method_metrics(g_recs, "v39FusionVerdict", seed_offset=g_idx * 20 + 10),
            "pairedBootstrapComparison": compute_paired_bootstrap_delta(g_recs, seed=20261208 + g_idx * 50),
        }

    latencies = sorted(r["latencyMs"] for r in scored)
    p50_lat = round(float(statistics.median(latencies)), 2) if latencies else 0.0
    p95_lat = round(float(latencies[min(len(latencies) - 1, int(0.95 * len(latencies)))]), 2) if latencies else 0.0
    mean_lat = round(float(statistics.mean(latencies)), 2) if latencies else 0.0

    report: dict[str, Any] = {
        "schemaVersion": 39,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "calibrated": False,
        "childDataUsed": False,
        "g501Status": "NOT_VERIFIED",
        "g503Status": "NOT_VERIFIED",
        "totalSamples": len(scored),
        "targetSamples": sum(1 for r in scored if r["expectedVerdict"] == "TARGET_HEARD"),
        "foilSamples": sum(1 for r in scored if r["expectedVerdict"] == "FOIL_HEARD"),
        "adultCleanSamples": len(adult_records),
        "childVtlnOpusSamples": len(child_records),
        "csprngBlindCandidateShuffle": True,
        "bootstrapResamples": 2000,
        "endpoint": f"{SPEECH_BASE_URL}/v1/contrast-scores",
        "model": provenance.get("model", "phowhisper-base-vi-5stage-v4"),
        "revision": provenance.get("revision", ""),
        "provenance": provenance,
        "voicesUsed": [VOICE_HOAIVN, VOICE_NAMVN, "lingualibre-cc0-curated-vi"],
        "groupSampleCounts": EXPECTED_GROUP_COUNTS,
        "perPhonemeMargins": PER_PHONEME_CONTRAST_MARGINS,
        "childAcousticTransform": {
            "method": "Identity-phase-locked STFT phase-vocoder + cepstral VTLN formant warp + 26dB SNR room noise + PyAV WebM/libopus 32kbps",
            "pitchShiftSemitonesRange": [3.8, 4.8],
            "targetChildF0HzRange": [260, 380],
            "measuredAdultMedianF0Hz": round(float(statistics.median(adult_f0s)), 1) if adult_f0s else 0.0,
            "measuredChildVtlnMedianF0Hz": round(float(statistics.median(child_f0s)), 1) if child_f0s else 0.0,
            "measuredChildVtlnMeanF0Hz": round(float(statistics.mean(child_f0s)), 1) if child_f0s else 0.0,
            "vtlnAlpha": 0.86,
            "roomNoiseSnrDb": 26.0,
            "opusBitrateBps": 32000,
        },
        "latencyMs": {
            "p50": p50_lat,
            "p95": p95_lat,
            "mean": mean_lat,
        },
        "summary": {
            "overall": {
                "freeDecodeOnly": compute_method_metrics(scored, "freeDecodeVerdict", seed_offset=500),
                "v39ContrastiveFusion": compute_method_metrics(scored, "v39FusionVerdict", seed_offset=600),
                "pairedBootstrapComparison": compute_paired_bootstrap_delta(scored, seed=20261299),
            },
            "adultClean": {
                "freeDecodeOnly": compute_method_metrics(adult_records, "freeDecodeVerdict", seed_offset=700),
                "v39ContrastiveFusion": compute_method_metrics(adult_records, "v39FusionVerdict", seed_offset=800),
                "pairedBootstrapComparison": compute_paired_bootstrap_delta(adult_records, seed=20261399),
            },
            "childVtlnOpus": {
                "freeDecodeOnly": compute_method_metrics(child_records, "freeDecodeVerdict", seed_offset=900),
                "v39ContrastiveFusion": compute_method_metrics(child_records, "v39FusionVerdict", seed_offset=1000),
                "pairedBootstrapComparison": compute_paired_bootstrap_delta(child_records, seed=20261499),
            },
        },
        "perGroup": per_group_report,
        "samples": scored,
    }

    OUT_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    ov_fd = report["summary"]["overall"]["freeDecodeOnly"]
    ov_v39 = report["summary"]["overall"]["v39ContrastiveFusion"]
    ov_delta = report["summary"]["overall"]["pairedBootstrapComparison"]
    print(
        json.dumps(
            {
                "reportPath": OUT_JSON_PATH.relative_to(ROOT).as_posix(),
                "totalSamples": report["totalSamples"],
                "measuredAdultMedianF0Hz": report["childAcousticTransform"]["measuredAdultMedianF0Hz"],
                "measuredChildVtlnMedianF0Hz": report["childAcousticTransform"]["measuredChildVtlnMedianF0Hz"],
                "freeDecodeOnly": {
                    "targetRecall": ov_fd["targetRecall"],
                    "foilRejectionRate": ov_fd["foilRejectionRate"],
                    "falsePraiseRate": ov_fd["falsePraiseRate"],
                    "overallAccuracy": ov_fd["overallAccuracy"],
                },
                "v39ContrastiveFusion": {
                    "targetRecall": ov_v39["targetRecall"],
                    "foilRejectionRate": ov_v39["foilRejectionRate"],
                    "falsePraiseRate": ov_v39["falsePraiseRate"],
                    "overallAccuracy": ov_v39["overallAccuracy"],
                },
                "pairedDelta": ov_delta,
            },
            ensure_ascii=False,
            indent=2,
        ),
        flush=True,
    )
    return report


if __name__ == "__main__":
    main()
