"""V40 Controlled N=420 Child-VTLN Acoustic Browser Codec Ablation (PCM 16kHz FIR vs Opus 96k vs Opus 32k).

Evaluates the 210 Child-VTLN utterances (105 targets + 105 minimal-pair foils across all 10 Vietnamese
phonological & coda contrast groups: `l/n`, `tr/ch`, `s/x`, `r/d/gi`, `ng/ngh`, `c/k/q`, `hỏi/ngã`,
`n/ng`, `t/c`, `m/p`; VTLN alpha = 0.86, child F0 ~ 290.9 Hz, room noise SNR = 26 dB) under 3 browser
capture pipelines (3 x 210 = 630 live ASR evaluations against `http://127.0.0.1:8001/v1/contrast-scores`,
linked with the 210 Adult Clean studio utterances = 840 total evaluation points):

  1. `opus_32kbps_legacy`: Child-VTLN (48 kHz) -> Legacy MediaRecorder WebM/Opus 32 kbps (VoIP default)
  2. `opus_96kbps_fallback`: Child-VTLN (48 kHz) -> Upgraded High-Bitrate WebM/Opus 96 kbps fallback
  3. `pcm_16khz_lossless_fir`: Child-VTLN (48 kHz) -> V40 WebAudio 17-tap Hann-Windowed Sinc Anti-Aliasing
     Low-Pass FIR (`fc = 7,600 Hz`) -> Lossless 16 kHz 16-bit mono RIFF WAV

All temporary cache data is written strictly inside `.cache/v40_ablation_tmp/` (zero `.wav` files in `docs/`).
Outputs structured scientific report to `docs/overnight/20261208/v40-pcm16k-vs-opus32k-ablation.json`
with `calibrated = False`, `childDataUsed = False`, `g501Status = "NOT_VERIFIED"`, `g503Status = "NOT_VERIFIED"`.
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
import random
import secrets
import statistics
import sys
import time
from typing import Any, Sequence
import unicodedata

import av
import numpy as np
import requests

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT / "scripts" / "speech_training") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts" / "speech_training"))

import build_v39_multigroup_child_vtln_benchmark as v39

TMP_CACHE_DIR = ROOT / ".cache" / "v40_ablation_tmp"
RAW_FALLBACK_DIR = TMP_CACHE_DIR / "raw_sources"
V39_RAW_DIR = ROOT / ".cache" / "v39-multigroup-eval" / "raw_sources"
V39_REPORT_PATH = ROOT / "docs" / "overnight" / "20261208" / "v39-multigroup-vtln-benchmark.json"
OUT_JSON_PATH = ROOT / "docs" / "overnight" / "20261208" / "v40-pcm16k-vs-opus32k-ablation.json"
SPEECH_BASE_URL = os.environ.get("SPEECH_URL", "http://127.0.0.1:8001").rstrip("/")

FIR_TAPS = 17
FIR_HALF_WIDTH = (FIR_TAPS - 1) // 2  # 8
FIR_CUTOFF_HZ = 7600.0
BROWSER_CAPTURE_SR = 48000
TARGET_ASR_SR = 16000

PIPELINE_SPECS: tuple[dict[str, Any], ...] = (
    {
        "id": "opus_32kbps_legacy",
        "label": "Child-VTLN + Legacy MediaRecorder Opus 32 kbps",
        "codec": "webm/libopus",
        "bitrateBps": 32000,
        "opusOptions": {"application": "voip", "cutoff": "6000"},
        "description": "Legacy browser MediaRecorder default voice stream (48 kHz WebM/Opus 32 kbps VoIP -> 16 kHz decode)",
    },
    {
        "id": "opus_96kbps_fallback",
        "label": "Child-VTLN + High-Bitrate Opus 96 kbps",
        "codec": "webm/libopus",
        "bitrateBps": 96000,
        "opusOptions": {"application": "audio"},
        "description": "V40 upgraded MediaRecorder fallback (`audioBitsPerSecond: 96000`, fullband CELT -> 16 kHz decode)",
    },
    {
        "id": "pcm_16khz_lossless_fir",
        "label": "Child-VTLN + Lossless 16 kHz PCM WAV (FIR Windowed-Sinc 48k -> 16k)",
        "codec": "pcm_s16le_16000_fir17_hann_fc7600",
        "bitrateBps": 256000,
        "opusOptions": None,
        "description": "V40 primary WebAudio lossless tap: 17-tap Hann-windowed sinc anti-aliasing low-pass FIR (fc = 7,600 Hz) decimating 48 kHz -> 16 kHz 16-bit mono RIFF WAV",
    },
)

FRICATIVE_GROUPS: tuple[str, ...] = ("s/x", "tr/ch", "r/d/gi")
CODA_GROUPS: tuple[str, ...] = ("n/ng", "t/c", "m/p")


def wait_for_speech_server_ready(timeout_sec: float = 90.0) -> dict[str, Any]:
    deadline = time.monotonic() + timeout_sec
    last_err = "unknown"
    while time.monotonic() < deadline:
        try:
            resp = requests.get(f"{SPEECH_BASE_URL}/ready", timeout=5.0)
            if resp.status_code == 200:
                return resp.json()
            last_err = f"HTTP {resp.status_code}: {resp.text[:160]}"
        except requests.RequestException as exc:
            last_err = str(exc)
        time.sleep(0.5)
    raise RuntimeError(f"Speech server {SPEECH_BASE_URL}/ready not ready within {timeout_sec}s: {last_err}")


def build_v40_17tap_hann_sinc_kernel(
    sample_rate: float = 48000.0,
    cutoff_hz: float = FIR_CUTOFF_HZ,
) -> np.ndarray:
    """Exact mirror of `buildHannWindowedSincKernel(fcNorm, 0)` in `voice-turn-recorder.ts`."""
    n = np.arange(-FIR_HALF_WIDTH, FIR_HALF_WIDTH + 1, dtype=np.float64)
    fc_norm = cutoff_hz / sample_rate
    window_pos = np.abs(n) / float(FIR_HALF_WIDTH + 1)
    hann = np.where(window_pos >= 1.0, 0.0, 0.5 * (1.0 + np.cos(np.pi * window_pos)))
    taps = np.sinc(2.0 * fc_norm * n) * hann
    taps /= np.sum(taps)
    return taps


FIR_48K_TO_16K_KERNEL = build_v40_17tap_hann_sinc_kernel(float(BROWSER_CAPTURE_SR), FIR_CUTOFF_HZ)


def encode_float48k_via_v40_fir_wav(float48: np.ndarray) -> tuple[bytes, np.ndarray]:
    """Exact mirror of `encodeFloat32ChunksToWavBlob(chunks, 48000)` in `voice-turn-recorder.ts`."""
    x = np.where(np.isfinite(float48), float48, 0.0).astype(np.float64)
    out_samples = max(1, len(x) // 3)
    padded = np.pad(x, (FIR_HALF_WIDTH, FIR_HALF_WIDTH), mode="edge")
    conv = np.convolve(padded, FIR_48K_TO_16K_KERNEL[::-1], mode="valid")
    decimated = conv[::3][:out_samples]
    clamped = np.clip(decimated, -1.0, 1.0)
    pcm16 = np.where(
        clamped < 0.0,
        np.round(clamped * 32768.0),
        np.round(clamped * 32767.0),
    ).astype(np.int16)
    return v39.pcm16_to_wav_bytes(pcm16, TARGET_ASR_SR), pcm16


def encode_float48k_via_webm_opus(
    float48: np.ndarray,
    *,
    bitrate_bps: int,
    opus_options: dict[str, str] | None = None,
) -> tuple[bytes, np.ndarray]:
    """Simulates browser MediaRecorder 48 kHz WebM/libopus capture + server 16 kHz mono decode."""
    pcm48 = np.clip(np.round(float48.astype(np.float64) * 32767.0), -32767, 32767).astype(np.int16)
    webm_buf = io.BytesIO()
    out_c = av.open(webm_buf, mode="w", format="webm")
    stream_kwargs: dict[str, Any] = {"rate": BROWSER_CAPTURE_SR}
    if opus_options:
        stream_kwargs["options"] = dict(opus_options)
    opus_stream = out_c.add_stream("libopus", **stream_kwargs)
    opus_stream.bit_rate = int(bitrate_bps)

    in_frame = av.AudioFrame.from_ndarray(pcm48.reshape(1, -1), format="s16", layout="mono")
    in_frame.sample_rate = BROWSER_CAPTURE_SR
    for pkt in opus_stream.encode(in_frame):
        out_c.mux(pkt)
    for pkt in opus_stream.encode(None):
        out_c.mux(pkt)
    out_c.close()

    in_c = av.open(io.BytesIO(webm_buf.getvalue()), mode="r")
    res_out = av.AudioResampler(format="s16", layout="mono", rate=TARGET_ASR_SR)
    dec_chunks: list[np.ndarray] = []
    for frame in in_c.decode(audio=0):
        for out_frame in res_out.resample(frame):
            dec_chunks.append(out_frame.to_ndarray().reshape(-1))
    for out_frame in res_out.resample(None):
        dec_chunks.append(out_frame.to_ndarray().reshape(-1))
    in_c.close()

    pcm16 = np.concatenate(dec_chunks) if dec_chunks else np.zeros(TARGET_ASR_SR, dtype=np.int16)
    return v39.pcm16_to_wav_bytes(pcm16, TARGET_ASR_SR), pcm16


def synthesize_child_vtln_mic_48khz(
    pcm16_clean: np.ndarray,
    *,
    semitones: float,
    vtln_alpha: float = 0.86,
    snr_db: float = 26.0,
    seed: int = 20261208,
) -> np.ndarray:
    """Produces the 48,000 Hz Child-VTLN + 26 dB SNR room-noise simulated microphone stream
    fed identically into all 3 browser capture pipelines:
      1. Bandlimited upsample to 48 kHz WebAudio native capture rate
      2. Identity-phase-locked STFT phase-vocoder pitch shift (+3.8..+4.8 st -> ~290.9 Hz child F0)
      3. Cepstral VTLN vocal-tract formant & sibilant warp (alpha = 0.86)
      4. 26 dB SNR pink+white room ambience across 0..24 kHz
    """
    res48 = av.AudioResampler(format="flt", layout="mono", rate=BROWSER_CAPTURE_SR)
    fr16 = av.AudioFrame.from_ndarray(pcm16_clean.reshape(1, -1), format="s16", layout="mono")
    fr16.sample_rate = TARGET_ASR_SR
    up_chunks = [of.to_ndarray().reshape(-1) for of in res48.resample(fr16)] + [
        of.to_ndarray().reshape(-1) for of in res48.resample(None)
    ]
    x = np.concatenate(up_chunks).astype(np.float64)
    n_samples = len(x)
    pitch_factor = 2.0 ** (float(semitones) / 12.0)

    n_fft = 2048
    hop = 384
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
        q_cut = 42  # < 0.9 ms quefrency @ 48 kHz: captures F1..F4 + sibilant poles, excludes F0 harmonics
        taper = 0.5 * (1.0 + np.cos(np.pi * np.arange(1, q_cut + 1) / float(q_cut + 1)))
        lifter[1 : q_cut + 1] = taper
        lifter[-q_cut:] = taper[::-1]
        return np.fft.rfft(cep * lifter, n=n_fft, axis=1).real

    env_orig = smooth_cepstral_envelope(np.log(mag))
    env_pitch = smooth_cepstral_envelope(np.log(mag_p))
    nyquist_hz = BROWSER_CAPTURE_SR / 2.0
    freqs_hz = np.linspace(0.0, nyquist_hz, k_bins)
    w0_hz = 9300.0
    warped_src_hz = np.where(
        freqs_hz <= w0_hz,
        vtln_alpha * freqs_hz,
        vtln_alpha * w0_hz + (nyquist_hz - vtln_alpha * w0_hz) * (freqs_hz - w0_hz) / (nyquist_hz - w0_hz),
    )
    env_vtln = np.vstack([np.interp(warped_src_hz, freqs_hz, row) for row in env_orig])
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
    return np.clip(y_noisy, -1.0, 1.0).astype(np.float32)


def measure_hf_band_power_db(
    signal: np.ndarray,
    sample_rate: int,
    *,
    f_low_hz: float = 4000.0,
    f_high_hz: float = 7600.0,
) -> float:
    """Computes sample-rate-calibrated Welch/STFT band power (dBFS) across [4,000 .. 7,600 Hz]
    on active speech frames so 48 kHz pre-codec and 16 kHz post-codec measurements lie on an
    identical physical energy scale.
    """
    x = (
        signal.astype(np.float64) / 32768.0
        if signal.dtype == np.int16
        else signal.astype(np.float64)
    )
    n_fft = int(round(0.032 * sample_rate))  # 32 ms window (1536 @ 48k, 512 @ 16k)
    hop = int(round(0.010 * sample_rate))  # 10 ms hop (480 @ 48k, 160 @ 16k)
    if len(x) < n_fft:
        x = np.pad(x, (0, n_fft - len(x)))
    win = np.hanning(n_fft)
    frames = np.lib.stride_tricks.sliding_window_view(x, n_fft)[::hop]
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    active = frames[rms > 0.015]
    if len(active) == 0:
        active = frames
    win_energy = float(np.sum(win * win))
    psd = (np.abs(np.fft.rfft(active * win, axis=1)) ** 2) / (win_energy * float(sample_rate))
    df = float(sample_rate) / float(n_fft)
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / float(sample_rate))
    mask = (freqs >= f_low_hz) & (freqs <= f_high_hz)
    mean_band_power = float(np.mean(np.sum(psd[:, mask], axis=1) * df))
    return round(10.0 * math.log10(max(mean_band_power, 1e-15)), 4)


async def load_or_synthesize_clean_child_base(
    spoken_text: str,
    hoaimy_disk: dict[str, Path],
    sem: asyncio.Semaphore,
    edge_online: bool,
) -> tuple[np.ndarray, str]:
    """Reads cached 16kHz source WAV from `.cache/v39-multigroup-eval/raw_sources/` (read-only)
    or synthesizes fallback strictly inside `.cache/v40_ablation_tmp/raw_sources/`.
    """
    norm_key = unicodedata.normalize("NFC", spoken_text).strip().lower()
    if norm_key in hoaimy_disk and hoaimy_disk[norm_key].is_file():
        pcm = v39.decode_any_audio_to_pcm16k(hoaimy_disk[norm_key].read_bytes())
        return pcm, f"local_curated:{v39.VOICE_HOAIVN}"

    cache_key = hashlib.sha256(f"{v39.VOICE_HOAIVN}:{spoken_text}".encode("utf-8")).hexdigest()[:16]
    fname_wav = f"hoaimy-{v39.slugify_vi(spoken_text)}-{cache_key}.wav"
    fname_meta = f"hoaimy-{v39.slugify_vi(spoken_text)}-{cache_key}.engine.txt"

    for search_dir in (V39_RAW_DIR, RAW_FALLBACK_DIR):
        cand_wav = search_dir / fname_wav
        cand_meta = search_dir / fname_meta
        if cand_wav.is_file() and cand_wav.stat().st_size > 1024:
            eng = (
                cand_meta.read_text(encoding="utf-8").strip()
                if cand_meta.is_file()
                else f"tts:{v39.VOICE_HOAIVN}"
            )
            return v39.wav_bytes_to_pcm16(cand_wav.read_bytes()), eng

    RAW_FALLBACK_DIR.mkdir(parents=True, exist_ok=True)
    orig_raw_dir = v39.RAW_TTS_DIR
    try:
        v39.RAW_TTS_DIR = RAW_FALLBACK_DIR
        return await v39.synthesize_raw_source(
            spoken_text,
            v39.VOICE_HOAIVN,
            sem,
            None,
            hoaimy_disk=hoaimy_disk,
            namminh_disk={},
            edge_online=edge_online,
        )
    finally:
        v39.RAW_TTS_DIR = orig_raw_dir


async def build_210_child_utterance_plan() -> list[dict[str, Any]]:
    TMP_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    sem = asyncio.Semaphore(4)
    hoaimy_disk, _ = v39.build_local_disk_voice_index()

    plan: list[dict[str, Any]] = []
    needed_texts: set[str] = set()
    v39_sample_idx = 0
    child_utterance_idx = 0

    for grp, pairs in v39.GROUP_PAIR_SPECS.items():
        for p_idx, (target_text, foil_text, _cc0_rel) in enumerate(pairs):
            st_target = round(3.8 + ((p_idx * 7 + 1) % 11) * 0.1, 2)
            st_foil = round(3.8 + ((p_idx * 7 + 5) % 11) * 0.1, 2)
            # Match exact V39 1..420 sampleIndex numbering (slots +3 and +4 of each 4-tuple are Child-VTLN)
            v39_sample_idx += 2  # skip 2 adult_clean slots
            for exp_verdict, spoken, st_val in (
                ("TARGET_HEARD", target_text, st_target),
                ("FOIL_HEARD", foil_text, st_foil),
            ):
                v39_sample_idx += 1
                child_utterance_idx += 1
                needed_texts.add(spoken)
                plan.append(
                    {
                        "utteranceId": f"v40-child-{child_utterance_idx:03d}",
                        "childIndex": child_utterance_idx,
                        "v39SampleIndex": v39_sample_idx,
                        "group": grp,
                        "expectedVerdict": exp_verdict,
                        "targetText": target_text,
                        "foilText": foil_text,
                        "spokenText": spoken,
                        "pitchShiftSemitones": st_val,
                        "vtlnAlpha": 0.86,
                        "snrDb": 26.0,
                        "noiseSeed": 20261208 + v39_sample_idx * 37,
                    }
                )

    assert len(plan) == 210, f"Expected 210 Child-VTLN utterances, got {len(plan)}"

    sorted_texts = sorted(needed_texts)
    # Only probe edge_tts if any source is missing on disk
    any_missing = False
    for txt in sorted_texts:
        norm_k = unicodedata.normalize("NFC", txt).strip().lower()
        if norm_k in hoaimy_disk:
            continue
        ck = hashlib.sha256(f"{v39.VOICE_HOAIVN}:{txt}".encode("utf-8")).hexdigest()[:16]
        fw = f"hoaimy-{v39.slugify_vi(txt)}-{ck}.wav"
        if not ((V39_RAW_DIR / fw).is_file() or (RAW_FALLBACK_DIR / fw).is_file()):
            any_missing = True
            break

    edge_online = await v39.probe_edge_tts_online() if any_missing else False
    resolved: dict[str, tuple[np.ndarray, str]] = {}
    results = await asyncio.gather(
        *[load_or_synthesize_clean_child_base(t, hoaimy_disk, sem, edge_online) for t in sorted_texts]
    )
    for t, res in zip(sorted_texts, results):
        resolved[t] = res

    for item in plan:
        pcm_src, voice_lbl = resolved[item["spokenText"]]
        item["srcPcm16"] = pcm_src
        item["voice"] = voice_lbl

    return plan


def score_wav_on_live_phowhisper(
    session: requests.Session,
    csprng: secrets.SystemRandom,
    score_cache: dict[str, dict[str, Any]],
    *,
    wav_bytes: bytes,
    wav_sha256: str,
    file_label: str,
    target_text: str,
    foil_text: str,
) -> tuple[dict[str, Any], list[str], bool]:
    target_norm = unicodedata.normalize("NFC", target_text).strip()
    foil_norm = unicodedata.normalize("NFC", foil_text).strip()
    cache_key = f"{wav_sha256}::{target_norm}::{foil_norm}"
    if cache_key in score_cache:
        entry = score_cache[cache_key]
        return entry["response"], entry["candidatesSent"], True

    shuffled_cands = [target_norm, foil_norm]
    csprng.shuffle(shuffled_cands)

    for attempt in range(90):
        try:
            resp = session.post(
                f"{SPEECH_BASE_URL}/v1/contrast-scores",
                files={"file": (file_label, wav_bytes, "audio/wav")},
                data={"candidates": json.dumps(shuffled_cands, ensure_ascii=False)},
                timeout=35.0,
            )
            if resp.status_code == 200:
                api_data = resp.json()
                score_cache[cache_key] = {
                    "candidatesSent": shuffled_cands,
                    "response": api_data,
                }
                return api_data, shuffled_cands, False
            if resp.status_code == 503:
                # Polite jittered backoff when :8001 single-flight lock is busy
                time.sleep(min(1.5, 0.10 + random.random() * 0.18 + 0.03 * attempt))
                continue
            raise RuntimeError(f"Unexpected HTTP {resp.status_code} on {file_label}: {resp.text[:200]}")
        except requests.RequestException:
            time.sleep(min(2.0, 0.20 * (attempt + 1)))

    raise RuntimeError(f"Speech server {SPEECH_BASE_URL} remained busy/unreachable on {file_label}")


def compute_pipeline_summary(
    records: list[dict[str, Any]],
    *,
    seed_offset: int = 0,
) -> dict[str, Any]:
    v40_metrics = v39.compute_method_metrics(records, "v40ContrastiveVerdict", seed_offset=seed_offset)
    fd_metrics = v39.compute_method_metrics(records, "freeDecodeVerdict", seed_offset=seed_offset + 5)

    hf_losses = [float(r["hfEnergyDeltaDb"]) for r in records]
    hf_abs = [float(r["pipelineHfBandDb"]) for r in records]
    raw_hf = [float(r["rawChildVtlnHfBandDb"]) for r in records]
    signed_margins = [
        float(r["signedExpectedMargin"])
        for r in records
        if r.get("signedExpectedMargin") is not None
    ]
    latencies = sorted(float(r["latencyMs"]) for r in records if r.get("latencyMs", 0) > 0)

    return {
        "spectralHf4000To7600Hz": {
            "rawChildVtlnMeanDb": round(float(statistics.mean(raw_hf)), 3) if raw_hf else 0.0,
            "pipelineMeanDb": round(float(statistics.mean(hf_abs)), 3) if hf_abs else 0.0,
            "meanDeltaDbVsRawChildVtln": round(float(statistics.mean(hf_losses)), 3) if hf_losses else 0.0,
            "medianDeltaDbVsRawChildVtln": round(float(statistics.median(hf_losses)), 3) if hf_losses else 0.0,
            "deltaDbCi95": v39.bootstrap_mean_ci95(hf_losses, seed=20261208 + seed_offset + 11),
        },
        "signedExpectedLogProbMargin": {
            "mean": round(float(statistics.mean(signed_margins)), 4) if signed_margins else 0.0,
            "median": round(float(statistics.median(signed_margins)), 4) if signed_margins else 0.0,
            "ci95": v39.bootstrap_mean_ci95(signed_margins, seed=20261208 + seed_offset + 13),
        },
        "v40Contrastive2Afc": v40_metrics,
        "freeDecodeOnly": fd_metrics,
        "latencyMs": {
            "p50": round(float(statistics.median(latencies)), 2) if latencies else 0.0,
            "p95": (
                round(float(latencies[min(len(latencies) - 1, int(0.95 * len(latencies)))]), 2)
                if latencies
                else 0.0
            ),
            "mean": round(float(statistics.mean(latencies)), 2) if latencies else 0.0,
        },
    }


def compute_pairwise_pipeline_ablation(
    cand_records: list[dict[str, Any]],
    base_records: list[dict[str, Any]],
    *,
    cand_label: str,
    base_label: str,
    resamples: int = 2000,
    seed: int = 20261208,
) -> dict[str, Any]:
    assert len(cand_records) == len(base_records)
    for c_rec, b_rec in zip(cand_records, base_records):
        assert c_rec["utteranceId"] == b_rec["utteranceId"]

    def paired_diff(vec_a: list[float], vec_b: list[float], s_off: int) -> tuple[float, list[float]]:
        if not vec_a:
            return 0.0, [0.0, 0.0]
        a = np.asarray(vec_a, dtype=np.float64)
        b = np.asarray(vec_b, dtype=np.float64)
        n = a.shape[0]
        rng = np.random.default_rng(seed + s_off + n * 31)
        idx = rng.integers(0, n, size=(resamples, n))
        diffs = (a[idx] - b[idx]).mean(axis=1)
        lo, hi = np.percentile(diffs, [2.5, 97.5])
        return round(float((a - b).mean()), 4), [round(float(lo), 4), round(float(hi), 4)]

    c_acc = [1.0 if r["v40ContrastiveVerdict"] == r["expectedVerdict"] else 0.0 for r in cand_records]
    b_acc = [1.0 if r["v40ContrastiveVerdict"] == r["expectedVerdict"] else 0.0 for r in base_records]
    d_acc, d_acc_ci = paired_diff(c_acc, b_acc, 11)

    c_targets = [r for r in cand_records if r["expectedVerdict"] == "TARGET_HEARD"]
    b_targets = [r for r in base_records if r["expectedVerdict"] == "TARGET_HEARD"]
    c_rec = [1.0 if r["v40ContrastiveVerdict"] == "TARGET_HEARD" else 0.0 for r in c_targets]
    b_rec = [1.0 if r["v40ContrastiveVerdict"] == "TARGET_HEARD" else 0.0 for r in b_targets]
    d_rec, d_rec_ci = paired_diff(c_rec, b_rec, 22)

    c_foils = [r for r in cand_records if r["expectedVerdict"] == "FOIL_HEARD"]
    b_foils = [r for r in base_records if r["expectedVerdict"] == "FOIL_HEARD"]
    c_rej = [1.0 if r["v40ContrastiveVerdict"] == "FOIL_HEARD" else 0.0 for r in c_foils]
    b_rej = [1.0 if r["v40ContrastiveVerdict"] == "FOIL_HEARD" else 0.0 for r in b_foils]
    d_rej, d_rej_ci = paired_diff(c_rej, b_rej, 33)

    c_fp = [1.0 if r["v40ContrastiveVerdict"] == "TARGET_HEARD" else 0.0 for r in c_foils]
    b_fp = [1.0 if r["v40ContrastiveVerdict"] == "TARGET_HEARD" else 0.0 for r in b_foils]
    d_fp, d_fp_ci = paired_diff(c_fp, b_fp, 44)

    c_hf = [float(r["hfEnergyDeltaDb"]) for r in cand_records]
    b_hf = [float(r["hfEnergyDeltaDb"]) for r in base_records]
    d_hf, d_hf_ci = paired_diff(c_hf, b_hf, 55)

    paired_margins_c: list[float] = []
    paired_margins_b: list[float] = []
    for cr, br in zip(cand_records, base_records):
        if cr.get("signedExpectedMargin") is not None and br.get("signedExpectedMargin") is not None:
            paired_margins_c.append(float(cr["signedExpectedMargin"]))
            paired_margins_b.append(float(br["signedExpectedMargin"]))
    d_mrg, d_mrg_ci = paired_diff(paired_margins_c, paired_margins_b, 66)

    raw_mcn = v39.exact_mcnemar_pvalue([int(x) for x in c_acc], [int(x) for x in b_acc])
    return {
        "candidatePipeline": cand_label,
        "baselinePipeline": base_label,
        "utteranceCount": len(cand_records),
        "deltaHfRetentionDb_4000_7600Hz": round(d_hf, 3),
        "deltaHfRetentionDbCi95": [round(d_hf_ci[0], 3), round(d_hf_ci[1], 3)],
        "deltaSignedExpectedLogProbMargin": d_mrg,
        "deltaSignedExpectedLogProbMarginCi95": d_mrg_ci,
        "deltaOverallAccuracy": d_acc,
        "deltaOverallAccuracyCi95": d_acc_ci,
        "deltaTargetRecall": d_rec,
        "deltaTargetRecallCi95": d_rec_ci,
        "deltaFoilRejectionRate": d_rej,
        "deltaFoilRejectionCi95": d_rej_ci,
        "deltaFalsePraiseRate": d_fp,
        "deltaFalsePraiseCi95": d_fp_ci,
        "n11BothCorrect": raw_mcn["n11BothCorrect"],
        "n10CandidateOnlyCorrect": raw_mcn["n10V39OnlyCorrect"],
        "n01BaselineOnlyCorrect": raw_mcn["n01FreeDecodeOnlyCorrect"],
        "n00BothWrong": raw_mcn["n00BothWrong"],
        "discordantPairs": raw_mcn["discordantPairs"],
        "exactMcNemarTwoSidedPValue": raw_mcn["exactMcNemarTwoSidedPValue"],
    }


def load_v39_adult_clean_linkage() -> dict[str, Any]:
    if not V39_REPORT_PATH.is_file():
        return {"available": False, "adultCleanSamples": 0}
    doc = json.loads(V39_REPORT_PATH.read_text(encoding="utf-8"))
    adult_summary = doc.get("summary", {}).get("adultClean", {})
    return {
        "available": True,
        "linkedBenchmarkReport": V39_REPORT_PATH.relative_to(ROOT).as_posix(),
        "adultCleanSamples": int(doc.get("adultCleanSamples", 210)),
        "measuredAdultMedianF0Hz": doc.get("childAcousticTransform", {}).get("measuredAdultMedianF0Hz", 195.1),
        "v39ContrastiveFusion": adult_summary.get("v39ContrastiveFusion", {}),
        "freeDecodeOnly": adult_summary.get("freeDecodeOnly", {}),
    }


def main() -> dict[str, Any]:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    TMP_CACHE_DIR.mkdir(parents=True, exist_ok=True)

    ready_info = wait_for_speech_server_ready(90.0)
    print(
        f"[v40-ablation] Speech server ready: model={ready_info.get('model')} "
        f"revision={ready_info.get('revision')}",
        flush=True,
    )

    plan = asyncio.run(build_210_child_utterance_plan())
    print(
        f"[v40-ablation] Synthesizing 210 Child-VTLN 48kHz mic streams & 630 browser pipeline WAVs in RAM ...",
        flush=True,
    )

    score_cache_path = TMP_CACHE_DIR / "live_contrast_scores_cache.json"
    score_cache: dict[str, dict[str, Any]] = {}
    if score_cache_path.is_file():
        try:
            score_cache = json.loads(score_cache_path.read_text(encoding="utf-8"))
        except Exception:
            score_cache = {}

    session = requests.Session()
    csprng = secrets.SystemRandom()
    provenance_meta: dict[str, Any] = {}
    by_pipeline_records: dict[str, list[dict[str, Any]]] = {p["id"]: [] for p in PIPELINE_SPECS}
    child_f0_values: list[float] = []

    t0 = time.monotonic()
    eval_counter = 0
    cache_hits = 0

    for u_idx, item in enumerate(plan, start=1):
        float48 = synthesize_child_vtln_mic_48khz(
            item["srcPcm16"],
            semitones=item["pitchShiftSemitones"],
            vtln_alpha=item["vtlnAlpha"],
            snr_db=item["snrDb"],
            seed=item["noiseSeed"],
        )
        raw_hf_db = measure_hf_band_power_db(float48, BROWSER_CAPTURE_SR)

        for p_spec in PIPELINE_SPECS:
            p_id = p_spec["id"]
            if p_id == "pcm_16khz_lossless_fir":
                wav_bytes, pcm16 = encode_float48k_via_v40_fir_wav(float48)
            else:
                wav_bytes, pcm16 = encode_float48k_via_webm_opus(
                    float48,
                    bitrate_bps=int(p_spec["bitrateBps"]),
                    opus_options=p_spec["opusOptions"],
                )

            if p_id == "pcm_16khz_lossless_fir":
                f0_est = v39.estimate_voiced_f0_hz(pcm16, TARGET_ASR_SR)
                if f0_est > 0:
                    child_f0_values.append(f0_est)
            else:
                f0_est = v39.estimate_voiced_f0_hz(pcm16, TARGET_ASR_SR)

            pipe_hf_db = measure_hf_band_power_db(pcm16, TARGET_ASR_SR)
            hf_delta_db = round(pipe_hf_db - raw_hf_db, 4)
            wav_sha = hashlib.sha256(wav_bytes).hexdigest()
            dur_ms = int(round(len(pcm16) * 1000.0 / float(TARGET_ASR_SR)))

            api_data, cands_sent, was_cached = score_wav_on_live_phowhisper(
                session,
                csprng,
                score_cache,
                wav_bytes=wav_bytes,
                wav_sha256=wav_sha,
                file_label=f"{item['utteranceId']}_{p_id}.wav",
                target_text=item["targetText"],
                foil_text=item["foilText"],
            )
            eval_counter += 1
            if was_cached:
                cache_hits += 1

            if not provenance_meta and isinstance(api_data.get("provenance"), dict):
                provenance_meta = dict(api_data["provenance"])

            target_norm = unicodedata.normalize("NFC", item["targetText"]).strip()
            foil_norm = unicodedata.normalize("NFC", item["foilText"]).strip()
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
            signed_expected_margin = (
                (margin if item["expectedVerdict"] == "TARGET_HEARD" else round(-margin, 4))
                if margin is not None
                else None
            )
            transcript = api_data.get("transcript")
            fd_verdict = v39.free_decode_only_verdict(target_norm, foil_norm, transcript)
            v40_verdict = v39.v39_contrastive_fusion_verdict(
                item["group"],
                target_norm,
                foil_norm,
                transcript,
                lp_target,
                lp_foil,
            )

            by_pipeline_records[p_id].append(
                {
                    "utteranceId": item["utteranceId"],
                    "childIndex": item["childIndex"],
                    "v39SampleIndex": item["v39SampleIndex"],
                    "pipelineId": p_id,
                    "group": item["group"],
                    "voice": item["voice"],
                    "targetText": item["targetText"],
                    "foilText": item["foilText"],
                    "spokenText": item["spokenText"],
                    "expectedVerdict": item["expectedVerdict"],
                    "pitchShiftSemitones": item["pitchShiftSemitones"],
                    "vtlnAlpha": item["vtlnAlpha"],
                    "snrDb": item["snrDb"],
                    "estimatedF0Hz": f0_est,
                    "durationMs": dur_ms,
                    "wavSha256": wav_sha,
                    "rawChildVtlnHfBandDb": raw_hf_db,
                    "pipelineHfBandDb": pipe_hf_db,
                    "hfEnergyDeltaDb": hf_delta_db,
                    "candidatesSent": cands_sent,
                    "transcript": transcript,
                    "speechDetected": bool(api_data.get("quality", {}).get("speechDetected")),
                    "qualityCode": api_data.get("quality", {}).get("code"),
                    "targetLogProb": lp_target,
                    "foilLogProb": lp_foil,
                    "contrastMargin": margin,
                    "signedExpectedMargin": signed_expected_margin,
                    "latencyMs": round(float(api_data.get("latencyMs", 0.0)), 2),
                    "freeDecodeVerdict": fd_verdict,
                    "v40ContrastiveVerdict": v40_verdict,
                }
            )

        if u_idx % 15 == 0 or u_idx == len(plan):
            score_cache_path.write_text(
                json.dumps(score_cache, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            elapsed = time.monotonic() - t0
            r32 = by_pipeline_records["opus_32kbps_legacy"][-1]
            rfir = by_pipeline_records["pcm_16khz_lossless_fir"][-1]
            print(
                f"[v40-ablation] {u_idx}/{len(plan)} utterances ({eval_counter}/630 evals, {elapsed:.1f}s, "
                f"cached={cache_hits}) latest='{item['spokenText']}' ({item['group']}) "
                f"HF_loss: opus32={r32['hfEnergyDeltaDb']:+.2f}dB vs pcm16k_fir={rfir['hfEnergyDeltaDb']:+.2f}dB | "
                f"verdict: opus32={r32['v40ContrastiveVerdict']} vs pcm16k_fir={rfir['v40ContrastiveVerdict']}",
                flush=True,
            )

    rec_32 = by_pipeline_records["opus_32kbps_legacy"]
    rec_96 = by_pipeline_records["opus_96kbps_fallback"]
    rec_fir = by_pipeline_records["pcm_16khz_lossless_fir"]
    assert len(rec_32) == 210 and len(rec_96) == 210 and len(rec_fir) == 210

    pipeline_summaries = {
        "opus_32kbps_legacy": compute_pipeline_summary(rec_32, seed_offset=100),
        "opus_96kbps_fallback": compute_pipeline_summary(rec_96, seed_offset=200),
        "pcm_16khz_lossless_fir": compute_pipeline_summary(rec_fir, seed_offset=300),
    }

    pairwise_overall = {
        "pcm16kFir_vs_opus32kLegacy": compute_pairwise_pipeline_ablation(
            rec_fir,
            rec_32,
            cand_label="pcm_16khz_lossless_fir",
            base_label="opus_32kbps_legacy",
            seed=20264001,
        ),
        "opus96kFallback_vs_opus32kLegacy": compute_pairwise_pipeline_ablation(
            rec_96,
            rec_32,
            cand_label="opus_96kbps_fallback",
            base_label="opus_32kbps_legacy",
            seed=20264002,
        ),
        "pcm16kFir_vs_opus96kFallback": compute_pairwise_pipeline_ablation(
            rec_fir,
            rec_96,
            cand_label="pcm_16khz_lossless_fir",
            base_label="opus_96kbps_fallback",
            seed=20264003,
        ),
    }

    def subset_by_groups(recs: list[dict[str, Any]], groups: Sequence[str]) -> list[dict[str, Any]]:
        gset = set(groups)
        return [r for r in recs if r["group"] in gset]

    macro_subsets: dict[str, Sequence[str]] = {
        "highFrequencyFricatives_s_x_tr_ch_r_d_gi": FRICATIVE_GROUPS,
        "alveolarLateralNasal_l_n": ("l/n",),
        "unreleasedFinalCodas_n_ng_t_c_m_p": CODA_GROUPS,
        "velarAndTonal_ng_ngh_c_k_q_hoi_nga": ("ng/ngh", "c/k/q", "hỏi/ngã"),
    }
    macro_breakdown: dict[str, Any] = {}
    for m_idx, (m_key, m_groups) in enumerate(macro_subsets.items()):
        sub_32 = subset_by_groups(rec_32, m_groups)
        sub_96 = subset_by_groups(rec_96, m_groups)
        sub_fir = subset_by_groups(rec_fir, m_groups)
        macro_breakdown[m_key] = {
            "groups": list(m_groups),
            "childUtteranceCount": len(sub_fir),
            "opus_32kbps_legacy": compute_pipeline_summary(sub_32, seed_offset=500 + m_idx * 30),
            "opus_96kbps_fallback": compute_pipeline_summary(sub_96, seed_offset=510 + m_idx * 30),
            "pcm_16khz_lossless_fir": compute_pipeline_summary(sub_fir, seed_offset=520 + m_idx * 30),
            "pcm16kFir_vs_opus32kLegacy": compute_pairwise_pipeline_ablation(
                sub_fir,
                sub_32,
                cand_label="pcm_16khz_lossless_fir",
                base_label="opus_32kbps_legacy",
                seed=20264100 + m_idx * 17,
            ),
        }

    per_group_breakdown: dict[str, Any] = {}
    for g_idx, grp in enumerate(v39.EXPECTED_GROUP_COUNTS.keys()):
        g_32 = subset_by_groups(rec_32, (grp,))
        g_96 = subset_by_groups(rec_96, (grp,))
        g_fir = subset_by_groups(rec_fir, (grp,))
        per_group_breakdown[grp] = {
            "childUtteranceCount": len(g_fir),
            "targetCount": sum(1 for r in g_fir if r["expectedVerdict"] == "TARGET_HEARD"),
            "foilCount": sum(1 for r in g_fir if r["expectedVerdict"] == "FOIL_HEARD"),
            "opus_32kbps_legacy": compute_pipeline_summary(g_32, seed_offset=800 + g_idx * 30),
            "opus_96kbps_fallback": compute_pipeline_summary(g_96, seed_offset=810 + g_idx * 30),
            "pcm_16khz_lossless_fir": compute_pipeline_summary(g_fir, seed_offset=820 + g_idx * 30),
            "pcm16kFir_vs_opus32kLegacy": compute_pairwise_pipeline_ablation(
                g_fir,
                g_32,
                cand_label="pcm_16khz_lossless_fir",
                base_label="opus_32kbps_legacy",
                seed=20264300 + g_idx * 23,
            ),
        }

    adult_linkage = load_v39_adult_clean_linkage()
    adult_n = int(adult_linkage.get("adultCleanSamples", 210))

    # Build compact paired utterance ledger (210 utterances, each carrying all 3 pipeline results)
    paired_utterances: list[dict[str, Any]] = []
    for r32, r96, rfir in zip(rec_32, rec_96, rec_fir):
        paired_utterances.append(
            {
                "utteranceId": rfir["utteranceId"],
                "v39SampleIndex": rfir["v39SampleIndex"],
                "group": rfir["group"],
                "voice": rfir["voice"],
                "targetText": rfir["targetText"],
                "foilText": rfir["foilText"],
                "spokenText": rfir["spokenText"],
                "expectedVerdict": rfir["expectedVerdict"],
                "pitchShiftSemitones": rfir["pitchShiftSemitones"],
                "vtlnAlpha": rfir["vtlnAlpha"],
                "snrDb": rfir["snrDb"],
                "estimatedF0Hz": rfir["estimatedF0Hz"],
                "rawChildVtlnHfBandDb": rfir["rawChildVtlnHfBandDb"],
                "pipelines": {
                    p_rec["pipelineId"]: {
                        "wavSha256": p_rec["wavSha256"],
                        "pipelineHfBandDb": p_rec["pipelineHfBandDb"],
                        "hfEnergyDeltaDb": p_rec["hfEnergyDeltaDb"],
                        "transcript": p_rec["transcript"],
                        "targetLogProb": p_rec["targetLogProb"],
                        "foilLogProb": p_rec["foilLogProb"],
                        "contrastMargin": p_rec["contrastMargin"],
                        "signedExpectedMargin": p_rec["signedExpectedMargin"],
                        "freeDecodeVerdict": p_rec["freeDecodeVerdict"],
                        "v40ContrastiveVerdict": p_rec["v40ContrastiveVerdict"],
                        "latencyMs": p_rec["latencyMs"],
                    }
                    for p_rec in (r32, r96, rfir)
                },
            }
        )

    report: dict[str, Any] = {
        "schemaVersion": 40,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "calibrated": False,
        "childDataUsed": False,
        "g501Status": "NOT_VERIFIED",
        "g503Status": "NOT_VERIFIED",
        "studyTitle": "V40 Pillar 1 — Browser Lossless 16 kHz PCM FIR Windowed-Sinc vs Opus 96 kbps vs Legacy Opus 32 kbps Child-VTLN Ablation",
        "baseBenchmarkUtterances": 420,
        "childVtlnUtterances": 210,
        "childTargetUtterances": 105,
        "childFoilUtterances": 105,
        "adultCleanLinkedUtterances": adult_n,
        "liveChildPipelineEvaluations": len(rec_32) + len(rec_96) + len(rec_fir),
        "totalLinkedEvaluationPoints": len(rec_32) + len(rec_96) + len(rec_fir) + adult_n,
        "csprngBlindCandidateShuffle": True,
        "bootstrapResamples": 2000,
        "endpoint": f"{SPEECH_BASE_URL}/v1/contrast-scores",
        "model": provenance_meta.get("model", ready_info.get("model", "phowhisper-base-vi-5stage-v4")),
        "revision": provenance_meta.get("revision", ready_info.get("revision", "")),
        "provenance": provenance_meta,
        "dspSpecification": {
            "browserNativeCaptureHz": BROWSER_CAPTURE_SR,
            "targetAsrSampleRateHz": TARGET_ASR_SR,
            "firFilterType": "17-tap Hann-Windowed Sinc Anti-Aliasing Low-Pass FIR",
            "firTapCount": FIR_TAPS,
            "firCutoffHz": FIR_CUTOFF_HZ,
            "firKernelCoefficients": [round(float(w), 8) for w in FIR_48K_TO_16K_KERNEL],
            "spectralMeasurementBandHz": [4000, 7600],
        },
        "childAcousticTransform": {
            "method": "48 kHz Identity-phase-locked STFT phase-vocoder + cepstral VTLN formant/sibilant warp (alpha=0.86) + 26 dB SNR broadband room noise",
            "pitchShiftSemitonesRange": [3.8, 4.8],
            "vtlnAlpha": 0.86,
            "roomNoiseSnrDb": 26.0,
            "measuredChildVtlnMedianF0Hz": (
                round(float(statistics.median(child_f0_values)), 1) if child_f0_values else 0.0
            ),
            "measuredChildVtlnMeanF0Hz": (
                round(float(statistics.mean(child_f0_values)), 1) if child_f0_values else 0.0
            ),
        },
        "pipelines": list(PIPELINE_SPECS),
        "adultCleanReference": adult_linkage,
        "summary": {
            "pipelines": pipeline_summaries,
            "pairwiseComparisons": pairwise_overall,
            "macroPhonologicalCategories": macro_breakdown,
        },
        "perGroup": per_group_breakdown,
        "utterances": paired_utterances,
    }

    OUT_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    p32 = pipeline_summaries["opus_32kbps_legacy"]
    p96 = pipeline_summaries["opus_96kbps_fallback"]
    pfir = pipeline_summaries["pcm_16khz_lossless_fir"]
    cmp_main = pairwise_overall["pcm16kFir_vs_opus32kLegacy"]
    fric_cmp = macro_breakdown["highFrequencyFricatives_s_x_tr_ch_r_d_gi"]
    print(
        json.dumps(
            {
                "reportPath": OUT_JSON_PATH.relative_to(ROOT).as_posix(),
                "liveChildPipelineEvaluations": report["liveChildPipelineEvaluations"],
                "totalLinkedEvaluationPoints": report["totalLinkedEvaluationPoints"],
                "measuredChildVtlnMedianF0Hz": report["childAcousticTransform"]["measuredChildVtlnMedianF0Hz"],
                "hfDeltaDb_4000_7600Hz": {
                    "opus_32kbps_legacy": p32["spectralHf4000To7600Hz"]["meanDeltaDbVsRawChildVtln"],
                    "opus_96kbps_fallback": p96["spectralHf4000To7600Hz"]["meanDeltaDbVsRawChildVtln"],
                    "pcm_16khz_lossless_fir": pfir["spectralHf4000To7600Hz"]["meanDeltaDbVsRawChildVtln"],
                },
                "overall2AfcAccuracy": {
                    "opus_32kbps_legacy": p32["v40Contrastive2Afc"]["overallAccuracy"],
                    "opus_96kbps_fallback": p96["v40Contrastive2Afc"]["overallAccuracy"],
                    "pcm_16khz_lossless_fir": pfir["v40Contrastive2Afc"]["overallAccuracy"],
                },
                "fricative2AfcAccuracy_N64": {
                    "opus_32kbps_legacy": fric_cmp["opus_32kbps_legacy"]["v40Contrastive2Afc"]["overallAccuracy"],
                    "opus_96kbps_fallback": fric_cmp["opus_96kbps_fallback"]["v40Contrastive2Afc"]["overallAccuracy"],
                    "pcm_16khz_lossless_fir": fric_cmp["pcm_16khz_lossless_fir"]["v40Contrastive2Afc"]["overallAccuracy"],
                },
                "pcm16kFir_vs_opus32kLegacy": cmp_main,
            },
            ensure_ascii=False,
            indent=2,
        ),
        flush=True,
    )
    return report


if __name__ == "__main__":
    main()
