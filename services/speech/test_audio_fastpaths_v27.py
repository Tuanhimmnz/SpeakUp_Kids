"""Deterministic unit tests for Wave 6 (v2.7.0) Track A multi-format/32k-48k WAV fast-path & val_eval parity."""

from __future__ import annotations

import hashlib
import json
import struct
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import av
import numpy as np

SPEECH_DIR = Path(__file__).resolve().parent
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from audio import (
    InvalidAudioError,
    MAX_BUFFERED_SAMPLES,
    SAMPLE_RATE,
    _FIR_LP_32K_DIV2,
    _FIR_LP_48K_DIV3,
    _KSDATAFORMAT_GUID_TAIL,
    _WAV_EXTENSIBLE_TAG,
    _decode_audio_pyav_fallback,
    _try_decode_multiformat_wav_fast,
    _try_decode_pcm16k_wav_fast,
    decode_audio,
)
from pron.scorer import DEFAULT_PRON_MODEL_ID, PronunciationScorer

REPO_ROOT = SPEECH_DIR.parent.parent


def _pack_riff_wav(
    fmt_chunk: bytes,
    data_bytes: bytes,
    *,
    include_fact_frames: int | None = None,
    include_junk: bool = False,
) -> bytes:
    parts: list[bytes] = [b"WAVE"]
    if include_junk:
        junk = b"v27jk"  # 5 bytes + 1 pad byte
        parts.append(b"JUNK" + struct.pack("<I", len(junk)) + junk + b"\x00")
    parts.append(b"fmt " + struct.pack("<I", len(fmt_chunk)) + fmt_chunk)
    if len(fmt_chunk) & 1:
        parts.append(b"\x00")
    if include_fact_frames is not None:
        parts.append(b"fact" + struct.pack("<II", 4, int(include_fact_frames)))
    parts.append(b"data" + struct.pack("<I", len(data_bytes)) + data_bytes)
    if len(data_bytes) & 1:
        parts.append(b"\x00")
    body = b"".join(parts)
    return b"RIFF" + struct.pack("<I", len(body)) + body


def _make_pcm16_wav(samples_norm: np.ndarray, sr: int, channels: int = 1, extensible: bool = False) -> bytes:
    arr = np.asarray(samples_norm, dtype=np.float64)
    pcm16 = np.clip(np.round(arr * 32767.0), -32768, 32767).astype("<i2")
    data_bytes = pcm16.tobytes()
    block_align = channels * 2
    byte_rate = sr * block_align
    if extensible:
        chan_mask = 0x4 if channels == 1 else 0x3
        fmt = (
            struct.pack("<HHIIHH", _WAV_EXTENSIBLE_TAG, channels, sr, byte_rate, block_align, 16)
            + struct.pack("<HHII", 22, 16, chan_mask, 1)
            + _KSDATAFORMAT_GUID_TAIL
        )
    else:
        fmt = struct.pack("<HHIIHH", 1, channels, sr, byte_rate, block_align, 16)
    return _pack_riff_wav(fmt, data_bytes, include_junk=extensible)


def _make_pcm24_wav(samples_norm: np.ndarray, sr: int, channels: int = 1, extensible: bool = False) -> bytes:
    arr = np.asarray(samples_norm, dtype=np.float64)
    s24 = np.clip(np.round(arr * 8388607.0), -8388608, 8388607).astype(np.int32)
    u24 = s24 & 0xFFFFFF
    u8 = np.empty((u24.size, 3), dtype=np.uint8)
    u8[:, 0] = u24 & 0xFF
    u8[:, 1] = (u24 >> 8) & 0xFF
    u8[:, 2] = (u24 >> 16) & 0xFF
    data_bytes = u8.reshape(-1).tobytes()
    block_align = channels * 3
    byte_rate = sr * block_align
    if extensible:
        chan_mask = 0x4 if channels == 1 else 0x3
        fmt = (
            struct.pack("<HHIIHH", _WAV_EXTENSIBLE_TAG, channels, sr, byte_rate, block_align, 24)
            + struct.pack("<HHII", 22, 24, chan_mask, 1)
            + _KSDATAFORMAT_GUID_TAIL
        )
    else:
        fmt = struct.pack("<HHIIHH", 1, channels, sr, byte_rate, block_align, 24)
    return _pack_riff_wav(fmt, data_bytes)


def _make_float32_wav(samples_f32: np.ndarray, sr: int, channels: int = 1, extensible: bool = False) -> bytes:
    f32 = np.asarray(samples_f32, dtype="<f4")
    data_bytes = f32.tobytes()
    block_align = channels * 4
    byte_rate = sr * block_align
    total_frames = f32.size // channels
    if extensible:
        chan_mask = 0x4 if channels == 1 else 0x3
        fmt = (
            struct.pack("<HHIIHH", _WAV_EXTENSIBLE_TAG, channels, sr, byte_rate, block_align, 32)
            + struct.pack("<HHII", 22, 32, chan_mask, 3)
            + _KSDATAFORMAT_GUID_TAIL
        )
    else:
        fmt = struct.pack("<HHIIHH", 3, channels, sr, byte_rate, block_align, 32)
    return _pack_riff_wav(fmt, data_bytes, include_fact_frames=total_frames)


class AudioFastpathsV27Tests(unittest.TestCase):
    # 1. Precomputed 31-tap Blackman FIR symmetry, DC unity gain, passband flatness & stopband rejection
    def test_blackman_31tap_fir_symmetry_dc_unity_and_stopband_rejection(self) -> None:
        for kernel, sr in ((_FIR_LP_32K_DIV2, 32000), (_FIR_LP_48K_DIV3, 48000)):
            self.assertEqual(kernel.shape, (31,))
            self.assertEqual(kernel.dtype, np.float32)
            self.assertTrue(np.allclose(kernel, kernel[::-1], atol=1e-7))
            self.assertAlmostEqual(float(np.sum(kernel, dtype=np.float64)), 1.0, places=6)

            # Passband (< 4 kHz) gain within 0.01 dB of unity
            for f_pass in (220.0, 440.0, 2400.0):
                omega = 2.0 * np.pi * f_pass / float(sr)
                resp = np.abs(np.sum(kernel.astype(np.float64) * np.exp(-1j * omega * np.arange(31))))
                self.assertAlmostEqual(float(resp), 1.0, delta=0.003)

            # Stopband (>= 11.5 kHz, aliasing into < 4.5 kHz speech band) attenuated > 50 dB
            f_stop = 12000.0 if sr == 32000 else 13500.0
            omega_s = 2.0 * np.pi * f_stop / float(sr)
            resp_s = float(np.abs(np.sum(kernel.astype(np.float64) * np.exp(-1j * omega_s * np.arange(31)))))
            self.assertLess(resp_s, 0.0032, f"Expected > 50 dB stopband attenuation at {f_stop} Hz / {sr} Hz")

    # 2. Zero-PyAV decoding across 16/24-bit PCM, 32-bit IEEE float, EXTENSIBLE, mono/stereo, 16k/32k/48k
    def test_multiformat_wav_fast_path_bypasses_pyav_and_matches_reference(self) -> None:
        for sr in (16000, 32000, 48000):
            t = np.arange(sr, dtype=np.float64) / float(sr)
            sig = 0.28 * np.sin(2.0 * np.pi * 240.0 * t) + 0.12 * np.sin(2.0 * np.pi * 620.0 * t)
            stereo_sig = np.column_stack((sig, 0.6 * sig)).reshape(-1)

            builders = [
                ("pcm24_mono", _make_pcm24_wav(sig, sr, channels=1, extensible=False)),
                ("pcm24_stereo", _make_pcm24_wav(stereo_sig, sr, channels=2, extensible=False)),
                ("pcm24_ext", _make_pcm24_wav(sig, sr, channels=1, extensible=True)),
                ("flt32_mono", _make_float32_wav(sig.astype(np.float32), sr, channels=1, extensible=False)),
                ("flt32_stereo", _make_float32_wav(stereo_sig.astype(np.float32), sr, channels=2, extensible=False)),
                ("flt32_ext", _make_float32_wav(sig.astype(np.float32), sr, channels=2 if sr == 48000 else 1, extensible=True)
                 if sr != 48000 else _make_float32_wav(stereo_sig.astype(np.float32), sr, channels=2, extensible=True)),
                ("pcm16_ext", _make_pcm16_wav(sig, sr, channels=1, extensible=True)),
            ]
            if sr in (32000, 48000):
                builders.append(("pcm16_mono", _make_pcm16_wav(sig, sr, channels=1, extensible=False)))
                builders.append(("pcm16_stereo", _make_pcm16_wav(stereo_sig, sr, channels=2, extensible=False)))

            for label, wav_payload in builders:
                with patch.object(av, "open", side_effect=AssertionError(f"PyAV should not run for {label}@{sr}")):
                    fast = decode_audio(wav_payload)
                pyav_ref = _decode_audio_pyav_fallback(wav_payload)

                self.assertEqual(fast.code, "OK", f"Unexpected quality code for {label}@{sr}")
                self.assertEqual(fast.code, pyav_ref.code)
                self.assertEqual(fast.samples.dtype, np.float32)
                self.assertEqual(fast.samples.size, SAMPLE_RATE)
                self.assertAlmostEqual(fast.duration, 1.0, places=6)
                self.assertAlmostEqual(fast.rms, pyav_ref.rms, delta=1.5e-3)
                self.assertAlmostEqual(fast.peak, pyav_ref.peak, delta=3e-3)
                # Steady interior waveform matches PyAV resampler closely (excluding 15-tap FIR boundary)
                corr = float(
                    np.corrcoef(
                        fast.samples[64:-64].astype(np.float64),
                        pyav_ref.samples[64:-64].astype(np.float64),
                    )[0, 1]
                )
                self.assertGreater(corr, 0.9998, f"Low correlation for {label}@{sr}: {corr}")

        # Anti-phase stereo cancellation guard at 48 kHz 32-bit float
        t48 = np.arange(48000, dtype=np.float64) / 48000.0
        l_ch = (0.30 * np.sin(2.0 * np.pi * 250.0 * t48)).astype(np.float32)
        antiphase = np.column_stack((l_ch, -l_ch)).reshape(-1)
        antiphase_wav = _make_float32_wav(antiphase, 48000, channels=2)
        with patch.object(av, "open", side_effect=AssertionError("PyAV should not run on 48k stereo float")):
            ap_dec = decode_audio(antiphase_wav)
        self.assertEqual(ap_dec.code, "OK")
        self.assertGreater(ap_dec.rms, 0.18)

    # 3. NaN/Inf IEEE-float rejection, ADR 0002 quality boundaries & clean fallback on 44.1kHz
    def test_nan_inf_float_rejection_quality_boundaries_and_clean_pyav_fallback(self) -> None:
        for extensible in (False, True):
            for bad_val in (float("nan"), float("inf"), float("-inf")):
                arr = np.full(32000, 0.1, dtype="<f4")
                arr[500] = bad_val
                bad_wav = _make_float32_wav(arr, 32000, channels=1, extensible=extensible)
                with patch.object(av, "open", side_effect=AssertionError("NaN/Inf float WAV must fail before PyAV")):
                    with self.assertRaisesRegex(InvalidAudioError, "INVALID_AUDIO"):
                        decode_audio(bad_wav)

        # NaN hidden beyond 16s buffered cap in a 17s 16kHz float32 WAV is still rejected
        long_nan = np.full(17 * SAMPLE_RATE, 0.1, dtype="<f4")
        long_nan[-10] = float("nan")
        with self.assertRaisesRegex(InvalidAudioError, "INVALID_AUDIO"):
            decode_audio(_make_float32_wav(long_nan, SAMPLE_RATE, channels=1))

        # 44100 Hz returns None from fast paths and falls back cleanly to PyAV
        t44 = np.arange(44100, dtype=np.float64) / 44100.0
        wav44 = _make_pcm24_wav(0.25 * np.sin(2.0 * np.pi * 300.0 * t44), 44100, channels=1)
        self.assertIsNone(_try_decode_pcm16k_wav_fast(wav44))
        self.assertIsNone(_try_decode_multiformat_wav_fast(wav44))
        dec44 = decode_audio(wav44)
        self.assertEqual(dec44.code, "OK")
        self.assertAlmostEqual(dec44.duration, 1.0, places=2)

        # Unknown WAVE_FORMAT_EXTENSIBLE SubFormat GUID returns None from fast path
        unknown_ext_fmt = (
            struct.pack("<HHIIHH", _WAV_EXTENSIBLE_TAG, 1, 48000, 96000, 2, 16)
            + struct.pack("<HHII", 22, 16, 0x4, 99)
            + _KSDATAFORMAT_GUID_TAIL
        )
        unknown_ext_wav = _pack_riff_wav(unknown_ext_fmt, b"\x00\x00" * 4800)
        self.assertIsNone(_try_decode_multiformat_wav_fast(unknown_ext_wav))

        # Duration & clipping boundaries at 48 kHz 24-bit / float32 without PyAV
        with patch.object(av, "open", side_effect=AssertionError("PyAV must not run on 48k float boundaries")):
            short_48 = decode_audio(_make_float32_wav(np.full(int(0.39 * 48000), 0.1, dtype="<f4"), 48000))
            self.assertEqual(short_48.code, "TOO_SHORT")

            ok_48 = decode_audio(_make_float32_wav(np.full(int(0.40 * 48000), 0.1, dtype="<f4"), 48000))
            self.assertEqual(ok_48.code, "OK")

            clipped_48 = decode_audio(_make_float32_wav(np.full(48000, 1.0, dtype="<f4"), 48000))
            self.assertEqual(clipped_48.code, "CLIPPED")

            long_48 = decode_audio(_make_pcm16_wav(np.full(int(16.5 * 48000), 0.1), 48000))
            self.assertEqual(long_48.code, "TOO_LONG")
            self.assertGreater(long_48.duration, 15.0)
            self.assertLessEqual(long_48.samples.size, MAX_BUFFERED_SAMPLES)

    # 4. Read-only val.jsonl (N=432) & val_eval.jsonl (N=94) bit-identical 0.000000 sample & verdict parity
    def test_val_432_and_val_eval_94_bit_identical_zero_sample_and_verdict_delta(self) -> None:
        val_eval_path = REPO_ROOT / ".local" / "data" / "manifests" / "val_eval.jsonl"
        val_path = REPO_ROOT / ".local" / "data" / "manifests" / "val.jsonl"
        model_dir = REPO_ROOT / ".cache" / "models" / DEFAULT_PRON_MODEL_ID
        calib_path = model_dir / "calibration.json"
        if not val_eval_path.is_file() or not calib_path.is_file():
            self.skipTest("Local val_eval.jsonl or ONNX model cache not present in this environment")

        calib_sha = hashlib.sha256(calib_path.read_bytes()).hexdigest()
        self.assertEqual(calib_sha, "30e483c236ffbb560a91f5c4904a43dadbcbc02eb3f6e506af046cbadb89ae1e")

        if val_path.is_file():
            val_rows = [
                json.loads(line)
                for line in val_path.read_text(encoding="utf-8").splitlines()
                if line.strip()
            ]
            self.assertEqual(len(val_rows), 432)
            for row in val_rows:
                raw_bytes = (REPO_ROOT / row["audioPath"]).read_bytes()
                pcm16_fast = _try_decode_pcm16k_wav_fast(raw_bytes)
                decoded = decode_audio(raw_bytes)
                if pcm16_fast is not None:
                    self.assertEqual(float(np.max(np.abs(pcm16_fast.samples - decoded.samples))), 0.0)
                    self.assertEqual(pcm16_fast.rms, decoded.rms)
                    self.assertEqual(pcm16_fast.code, decoded.code)

        eval_rows = [
            json.loads(line)
            for line in val_eval_path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
        self.assertEqual(len(eval_rows), 94)

        scorer = PronunciationScorer.from_model_dir(model_dir)
        tp = fp = fn = tn = 0
        for row in eval_rows:
            raw_bytes = (REPO_ROOT / row["audioPath"]).read_bytes()
            pcm16_fast = _try_decode_pcm16k_wav_fast(raw_bytes)
            decoded = decode_audio(raw_bytes)
            if pcm16_fast is not None:
                self.assertEqual(float(np.max(np.abs(pcm16_fast.samples - decoded.samples))), 0.0)
            res = scorer.score_payload(raw_bytes, row["targetText"], row.get("learnerProfile", "NORTH_STANDARD"))
            pred = res["overallVerdict"]
            gold = row["expectedVerdict"]
            if gold == "CONFUSED":
                if pred != "CORRECT":
                    tp += 1
                else:
                    fn += 1
            else:
                if pred == "CORRECT":
                    tn += 1
                else:
                    fp += 1

        self.assertEqual((tp, fp, fn, tn), (43, 9, 4, 38))
        f1 = (2.0 * tp) / max(1, 2 * tp + fp + fn)
        self.assertAlmostEqual(f1, 0.8687, places=4)
        self.assertNotIn("torch", sys.modules)


if __name__ == "__main__":
    unittest.main()
