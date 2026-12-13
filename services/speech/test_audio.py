import contextlib
import hashlib
import io
import os
from pathlib import Path
import tempfile
import tracemalloc
import unittest
from unittest.mock import patch
import wave

import av
import numpy as np
import sys

if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from audio import (
    InvalidAudioError,
    MAX_AUDIO_BYTES,
    MAX_BUFFERED_SAMPLES,
    SAMPLE_RATE,
    _decode_audio_pyav_fallback,
    _try_decode_pcm16k_wav_fast,
    decode_audio,
)
from engine import (
    ModelUnavailableError,
    PINNED_MODELS,
    SpeechConfigError,
    SpeechEngine,
    verify_model_artifacts,
)

ROOT = Path(__file__).resolve().parents[2]
TMP_TEST_MODELS_ROOT = ROOT / ".cache" / "tmp-test-models"


@contextlib.contextmanager
def isolated_download_root(prefix: str = "audio-test-cache-"):
    TMP_TEST_MODELS_ROOT.mkdir(parents=True, exist_ok=True)
    isolated_env = {
        key: value
        for key, value in os.environ.items()
        if key
        not in {
            "HF_HOME",
            "HF_HUB_CACHE",
            "HUGGINGFACE_HUB_CACHE",
            "HF_XET_CACHE",
            "SPEECH_MODEL_SHA256",
            "SPEECH_MODEL_REVISION",
            "SPEECH_ALLOW_MODEL_DOWNLOAD",
        }
    }
    try:
        with tempfile.TemporaryDirectory(dir=TMP_TEST_MODELS_ROOT, prefix=prefix) as temp_dir:
            download_root = Path(temp_dir) / "download_root"
            download_root.mkdir(parents=True, exist_ok=True)
            with patch.dict("os.environ", isolated_env, clear=True):
                yield download_root
    finally:
        try:
            TMP_TEST_MODELS_ROOT.rmdir()
        except OSError:
            pass


def create_synthetic_ct2_snapshot(
    download_root: Path,
    *,
    repo_id: str = "Systran/faster-whisper-tiny",
    revision: str,
    weights_payload: bytes = b"synthetic-ct2-tiny-weights-v1",
) -> tuple[Path, str]:
    repo_folder = Path(download_root) / ("models--" + repo_id.replace("/", "--"))
    refs_dir = repo_folder / "refs"
    snapshot_dir = repo_folder / "snapshots" / revision
    refs_dir.mkdir(parents=True, exist_ok=True)
    snapshot_dir.mkdir(parents=True, exist_ok=True)
    (refs_dir / "main").write_text(revision, encoding="utf-8")
    (snapshot_dir / "model.bin").write_bytes(weights_payload)
    (snapshot_dir / "config.json").write_text('{"model_type":"whisper"}', encoding="utf-8")
    (snapshot_dir / "tokenizer.json").write_text('{"version":"1.0"}', encoding="utf-8")
    (snapshot_dir / "vocabulary.txt").write_text("con\nmèo\n", encoding="utf-8")
    actual_sha256 = hashlib.sha256(weights_payload).hexdigest()
    return snapshot_dir, actual_sha256


def wav_bytes(samples, rate=16000, channels=1):
    output = io.BytesIO()
    with wave.open(output, "wb") as writer:
        writer.setnchannels(channels)
        writer.setsampwidth(2)
        writer.setframerate(rate)
        writer.writeframes(samples.astype("<i2").tobytes())
    return output.getvalue()


def encoded_container_bytes(
    container_format: str,
    codec_name: str,
    rate: int = 48000,
    duration_seconds: int = 1,
    amplitude: int = 8000,
) -> bytes:
    output = io.BytesIO()
    with av.open(output, mode="w", format=container_format) as container:
        stream = container.add_stream(codec_name, rate=rate)
        stream.layout = "mono"
        resampler = av.AudioResampler(
            format=stream.codec_context.format or "fltp",
            layout="mono",
            rate=rate,
        )
        one_sec = (
            (np.sin(np.arange(rate) * 2 * np.pi * 440 / rate) * amplitude).astype(np.int16)
            if amplitude > 0
            else np.zeros(rate, dtype=np.int16)
        )
        for index in range(duration_seconds):
            frame = av.AudioFrame.from_ndarray(one_sec.reshape(1, -1), format="s16", layout="mono")
            frame.sample_rate = rate
            frame.pts = index * rate
            for converted in resampler.resample(frame):
                for packet in stream.encode(converted):
                    container.mux(packet)
        for converted in resampler.resample(None):
            for packet in stream.encode(converted):
                container.mux(packet)
        for packet in stream.encode(None):
            container.mux(packet)
    return output.getvalue()


class AudioQualityTests(unittest.TestCase):
    def test_silence_is_not_a_child_mismatch(self):
        result = decode_audio(wav_bytes(np.zeros(16000)))
        self.assertEqual(result.code, "NO_SPEECH")
        self.assertAlmostEqual(result.duration, 1.0)

    def test_invalid_audio_is_not_renamed_to_valid_codec(self):
        with self.assertRaisesRegex(ValueError, "INVALID_AUDIO"):
            decode_audio(b"this is not a wav even if file is named audio.wav")

    def test_clipped_audio_is_rejected(self):
        result = decode_audio(wav_bytes(np.full(16000, 32767)))
        self.assertEqual(result.code, "CLIPPED")

    def test_long_audio_is_bounded_and_preserves_measured_metrics(self):
        long_samples = np.ones(16 * SAMPLE_RATE) * 2000
        long_samples[: int(SAMPLE_RATE * 0.2)] = 32767
        result = decode_audio(wav_bytes(long_samples))
        self.assertEqual(result.code, "TOO_LONG")
        self.assertGreater(result.duration, 15.0)
        self.assertGreater(result.rms, 0.0)
        self.assertGreater(result.peak, 0.99)
        self.assertGreater(result.clipping_ratio, 0.0)
        self.assertLessEqual(result.samples.size, MAX_BUFFERED_SAMPLES)

    def test_matrix6_exact_duration_boundaries(self):
        s_039 = decode_audio(wav_bytes(np.ones(int(round(0.39 * SAMPLE_RATE))) * 2000))
        self.assertEqual(s_039.code, "TOO_SHORT")
        self.assertAlmostEqual(s_039.duration, 0.39, places=3)

        s_040 = decode_audio(wav_bytes(np.ones(int(round(0.40 * SAMPLE_RATE))) * 2000))
        self.assertEqual(s_040.code, "OK")
        self.assertAlmostEqual(s_040.duration, 0.40, places=3)

        s_1500 = decode_audio(wav_bytes(np.ones(int(round(15.00 * SAMPLE_RATE))) * 2000))
        self.assertEqual(s_1500.code, "OK")
        self.assertAlmostEqual(s_1500.duration, 15.00, places=3)

        s_1501 = decode_audio(wav_bytes(np.ones(int(round(15.01 * SAMPLE_RATE))) * 2000))
        self.assertEqual(s_1501.code, "TOO_LONG")
        self.assertGreater(s_1501.duration, 15.0)
        self.assertGreater(s_1501.rms, 0.0)
        self.assertGreater(s_1501.peak, 0.0)

    def test_matrix6_max_audio_bytes_exact_vs_plus_one(self):
        # 44-byte PCM WAV header + 1,048,565 stereo 16-bit frames @ 96kHz (~10.92s) == exact 4 MiB
        frames = (MAX_AUDIO_BYTES - 44) // 4
        t = np.arange(frames)
        tone_ch = (np.sin(t * 2 * np.pi * 440 / 96000) * 4000).astype(np.int16)
        interleaved = np.column_stack((tone_ch, tone_ch)).reshape(-1)
        exact_payload = wav_bytes(interleaved, rate=96000, channels=2)
        self.assertEqual(len(exact_payload), MAX_AUDIO_BYTES)

        valid_result = decode_audio(exact_payload)
        self.assertEqual(valid_result.code, "OK")
        self.assertGreater(valid_result.duration, 10.0)
        self.assertLess(valid_result.duration, 15.0)

        with self.assertRaises(InvalidAudioError):
            decode_audio(exact_payload + b"\x00")

    def test_matrix6_compressed_duration_bomb_caps_memory_and_stops_early(self):
        opus_tone_bomb = encoded_container_bytes("ogg", "libopus", rate=48000, duration_seconds=60, amplitude=6000)
        self.assertLess(len(opus_tone_bomb), MAX_AUDIO_BYTES)

        tracemalloc.start()
        try:
            bomb_result = decode_audio(opus_tone_bomb)
            _, peak_bytes = tracemalloc.get_traced_memory()
        finally:
            tracemalloc.stop()

        self.assertEqual(bomb_result.code, "TOO_LONG")
        self.assertGreater(bomb_result.duration, 15.0)
        self.assertLess(bomb_result.duration, 17.0)
        self.assertGreater(bomb_result.rms, 0.0)
        self.assertLessEqual(bomb_result.samples.size, MAX_BUFFERED_SAMPLES)
        self.assertLess(peak_bytes, 8 * 1024 * 1024)

        opus_silence_bomb = encoded_container_bytes("ogg", "libopus", rate=48000, duration_seconds=90, amplitude=0)
        self.assertLess(len(opus_silence_bomb), MAX_AUDIO_BYTES)
        silence_bomb_result = decode_audio(opus_silence_bomb)
        self.assertEqual(silence_bomb_result.code, "TOO_LONG")
        self.assertLessEqual(silence_bomb_result.samples.size, MAX_BUFFERED_SAMPLES)

        long_wav_8k = wav_bytes(np.ones(60 * 8000) * 3000, rate=8000)
        self.assertLess(len(long_wav_8k), MAX_AUDIO_BYTES)
        long_wav_result = decode_audio(long_wav_8k)
        self.assertEqual(long_wav_result.code, "TOO_LONG")
        self.assertGreater(long_wav_result.rms, 0.0)
        self.assertLessEqual(long_wav_result.samples.size, MAX_BUFFERED_SAMPLES)

    def test_matrix6_spoofed_headers_and_non_audio_payloads_rejected(self):
        valid_wav = wav_bytes(np.ones(SAMPLE_RATE) * 2000)
        spoofed_payloads = (
            b"RIFF",
            b"RIFF\x24\x00\x00\x00WAVEfmt ",
            valid_wav[:40],
            valid_wav[:44],  # complete WAV header with 0 PCM data bytes
            b'{"mime":"audio/wav","samples":[1,2,3]}',
            b"<html><body>not audio</body></html>",
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR",
            b"OggS" + b"\x00" * 128,
            b"\x1aE\xdf\xa3" + b"\xff" * 64,
        )
        for payload in spoofed_payloads:
            with self.assertRaises(InvalidAudioError):
                decode_audio(payload)

    def test_real_resampling_preserves_duration(self):
        signal = np.sin(np.arange(48000) * 2 * np.pi * 440 / 48000) * 4000
        result = decode_audio(wav_bytes(signal, 48000))
        self.assertEqual(result.code, "OK")
        self.assertAlmostEqual(result.duration, 1.0, places=2)

    def test_empty_and_oversized_payloads_raise_invalid_audio(self):
        with self.assertRaisesRegex(ValueError, "INVALID_AUDIO"):
            decode_audio(b"")
        with self.assertRaisesRegex(ValueError, "INVALID_AUDIO"):
            decode_audio(b"a" * (4 * 1024 * 1024 + 1))

    def test_too_short_boundary_below_400ms(self):
        short_samples = np.ones(int(0.35 * 16000)) * 2000
        short_result = decode_audio(wav_bytes(short_samples, 16000))
        self.assertEqual(short_result.code, "TOO_SHORT")
        self.assertLess(short_result.duration, 0.4)

        boundary_samples = np.ones(int(0.40 * 16000)) * 2000
        boundary_result = decode_audio(wav_bytes(boundary_samples, 16000))
        self.assertEqual(boundary_result.code, "OK")
        self.assertAlmostEqual(boundary_result.duration, 0.4, places=3)

    def test_too_quiet_boundary_between_no_speech_and_ok(self):
        quiet_samples = np.ones(16000) * 33
        quiet_result = decode_audio(wav_bytes(quiet_samples, 16000))
        self.assertEqual(quiet_result.code, "TOO_QUIET")
        self.assertGreaterEqual(quiet_result.rms, 0.000001)
        self.assertLess(quiet_result.rms, 0.003)

    def test_clipping_ratio_threshold_boundary(self):
        samples_ok = np.ones(16000) * 2000
        samples_ok[: int(16000 * 0.05)] = 32767
        ok_result = decode_audio(wav_bytes(samples_ok, 16000))
        self.assertEqual(ok_result.code, "OK")
        self.assertLessEqual(ok_result.clipping_ratio, 0.08)

        samples_clipped = np.ones(16000) * 2000
        samples_clipped[: int(16000 * 0.10)] = 32767
        clipped_result = decode_audio(wav_bytes(samples_clipped, 16000))
        self.assertEqual(clipped_result.code, "CLIPPED")
        self.assertGreater(clipped_result.clipping_ratio, 0.08)

    def test_unusual_sample_rates_and_stereo_downmix(self):
        for rate in (8000, 11025, 22050, 44100):
            signal = np.sin(np.arange(rate) * 2 * np.pi * 440 / rate) * 4000
            result = decode_audio(wav_bytes(signal, rate))
            self.assertEqual(result.code, "OK", f"Failed for rate {rate}")
            self.assertAlmostEqual(result.duration, 1.0, places=2)

        left = np.sin(np.arange(44100) * 2 * np.pi * 440 / 44100) * 4000
        right = np.sin(np.arange(44100) * 2 * np.pi * 880 / 44100) * 4000
        stereo = np.column_stack((left, right)).reshape(-1)
        stereo_result = decode_audio(wav_bytes(stereo, 44100, channels=2))
        self.assertEqual(stereo_result.code, "OK")
        self.assertAlmostEqual(stereo_result.duration, 1.0, places=2)

    def test_container_codecs_webm_opus_ogg_and_m4a_aac(self):
        for fmt, codec, rate in (("webm", "libopus", 48000), ("ogg", "libopus", 48000), ("mp4", "aac", 44100)):
            payload = encoded_container_bytes(fmt, codec, rate)
            result = decode_audio(payload)
            self.assertEqual(result.code, "OK", f"Failed for container {fmt}/{codec}")
            self.assertGreaterEqual(result.duration, 0.9)

    def test_container_without_audio_stream_rejected(self):
        output = io.BytesIO()
        with av.open(output, mode="w", format="mp4") as container:
            vstream = container.add_stream("mpeg4", rate=10)
            vstream.width = 64
            vstream.height = 64
            vstream.pix_fmt = "yuv420p"
            vframe = av.VideoFrame.from_ndarray(np.zeros((64, 64, 3), dtype=np.uint8), format="rgb24")
            for packet in vstream.encode(vframe):
                container.mux(packet)
            for packet in vstream.encode(None):
                container.mux(packet)
        with self.assertRaisesRegex(ValueError, "INVALID_AUDIO"):
            decode_audio(output.getvalue())

    def test_pinned_model_revision_mismatch_rejected(self):
        self.assertIn("tiny", PINNED_MODELS)
        self.assertIn("base", PINNED_MODELS)
        tiny_spec = PINNED_MODELS["tiny"]

        with isolated_download_root("rev-mismatch-") as download_root:
            self.assertNotEqual(download_root.resolve(), (ROOT / ".cache" / "models").resolve())
            self.assertEqual(list(download_root.iterdir()), [])

            # Brand-new empty download_root never falls back to .cache/models or network
            with self.assertRaises(ModelUnavailableError) as empty_err:
                SpeechEngine(
                    name="tiny",
                    cache=str(download_root),
                    expected_sha256="0" * 64,
                    allow_download=False,
                )
            self.assertEqual(empty_err.exception.code, "MODEL_NOT_AVAILABLE_LOCALLY")

            # Populate synthetic HuggingFace CTranslate2 snapshot inside isolated download_root
            snapshot_dir, actual_sha256 = create_synthetic_ct2_snapshot(
                download_root,
                repo_id=tiny_spec["repo_id"],
                revision=tiny_spec["revision"],
            )
            self.assertEqual(
                verify_model_artifacts(snapshot_dir, expected_sha256=actual_sha256),
                actual_sha256,
            )

            # 1. modelBinSha256 mismatch against explicit expected_sha256
            with self.assertRaisesRegex(ValueError, "MODEL_REVISION_MISMATCH") as sha_err:
                SpeechEngine(
                    name="tiny",
                    cache=str(download_root),
                    expected_sha256="0" * 64,
                    allow_download=False,
                )
            self.assertIsInstance(sha_err.exception, SpeechConfigError)
            self.assertEqual(sha_err.exception.code, "MODEL_REVISION_MISMATCH")

            # 2. modelBinSha256 mismatch against PINNED_MODELS["tiny"]["model_bin_sha256"]
            with self.assertRaisesRegex(ValueError, "MODEL_REVISION_MISMATCH") as pinned_sha_err:
                SpeechEngine(
                    name="tiny",
                    cache=str(download_root),
                    allow_download=False,
                )
            self.assertIsInstance(pinned_sha_err.exception, SpeechConfigError)
            self.assertEqual(pinned_sha_err.exception.code, "MODEL_REVISION_MISMATCH")

        # 3. Commit revision mismatch rejected even when model.bin SHA-256 matches actual_sha256
        with isolated_download_root("commit-mismatch-") as rev_root:
            wrong_revision = "a" * 40
            self.assertNotEqual(wrong_revision, tiny_spec["revision"])
            wrong_snapshot_dir, matching_sha256 = create_synthetic_ct2_snapshot(
                rev_root,
                repo_id=tiny_spec["repo_id"],
                revision=wrong_revision,
            )
            fake_vad = rev_root / "silero_vad_v6.onnx"
            fake_vad.write_bytes(b"synthetic-silero-vad-onnx")

            with self.assertRaisesRegex(ValueError, "MODEL_REVISION_MISMATCH") as rev_err:
                SpeechEngine(
                    name=str(wrong_snapshot_dir),
                    cache=str(rev_root),
                    expected_sha256=matching_sha256,
                    expected_revision=tiny_spec["revision"],
                    allow_download=False,
                    vad_model_path=fake_vad,
                )
            self.assertIsInstance(rev_err.exception, SpeechConfigError)
            self.assertEqual(rev_err.exception.code, "MODEL_REVISION_MISMATCH")

    def test_v21_malformed_codec_extreme_rate_and_nan_float_wav_rejected_without_segfault(self):
        import struct

        # 1. WAV with fmt_tag=0 / bits_per_sample=0 previously caused native codec_context=None SIGSEGV
        for fmt_tag, bps in ((0, 16), (1, 0), (0x9999, 16)):
            fmt_chunk = struct.pack("<HHIIHH", fmt_tag, 1, 16000, 32000, 2, bps)
            data_chunk = b"\x00" * 640
            riff_body = b"WAVEfmt " + struct.pack("<I", len(fmt_chunk)) + fmt_chunk + b"data" + struct.pack("<I", len(data_chunk)) + data_chunk
            bad_wav = b"RIFF" + struct.pack("<I", len(riff_body)) + riff_body
            with self.assertRaisesRegex(ValueError, "INVALID_AUDIO"):
                decode_audio(bad_wav)

        # 2. Extreme low sample_rate=1 block_align=4096 (single-frame OOM bomb) & ultra-high rate=10_000_000
        for bad_rate in (0, 1, 10_000_000):
            fmt_chunk = struct.pack("<HHIIHH", 1, 1, bad_rate, max(2, bad_rate * 2), 4096 if bad_rate == 1 else 2, 16)
            data_chunk = b"\x01\x00" * 2048
            riff_body = b"WAVEfmt " + struct.pack("<I", len(fmt_chunk)) + fmt_chunk + b"data" + struct.pack("<I", len(data_chunk)) + data_chunk
            rate_wav = b"RIFF" + struct.pack("<I", len(riff_body)) + riff_body
            with self.assertRaisesRegex(ValueError, "INVALID_AUDIO"):
                decode_audio(rate_wav)

        # 3. IEEE float32 WAV containing NaN or Inf samples must raise InvalidAudioError (never quantize to -1/+1)
        for bad_val in (float("nan"), float("inf"), float("-inf")):
            floats = np.full(16000, 0.05, dtype="<f4")
            floats[100:120] = bad_val
            fmt_chunk = struct.pack("<HHIIHH", 3, 1, 16000, 64000, 4, 32)
            data_bytes = floats.tobytes()
            riff_body = b"WAVEfmt " + struct.pack("<I", len(fmt_chunk)) + fmt_chunk + b"data" + struct.pack("<I", len(data_bytes)) + data_bytes
            float_wav = b"RIFF" + struct.pack("<I", len(riff_body)) + riff_body
            with self.assertRaisesRegex(ValueError, "INVALID_AUDIO"):
                decode_audio(float_wav)

    def test_v42_pcm16k_wav_fast_path_bypasses_pyav_matches_samples_and_falls_back_cleanly(self):
        import struct

        t = np.arange(SAMPLE_RATE)
        mono_pcm = (np.sin(t * 2 * np.pi * 220 / SAMPLE_RATE) * 9000).astype("<i2")
        mono_payload = wav_bytes(mono_pcm, rate=SAMPLE_RATE, channels=1)

        # Compare fast-path output directly against PyAV fallback (simulated by non-fast-path call via av.open)
        with patch.object(av, "open", side_effect=AssertionError("PyAV must not run on 16kHz PCM WAV")):
            fast_mono = decode_audio(mono_payload)
        self.assertEqual(fast_mono.code, "OK")
        self.assertEqual(fast_mono.samples.dtype, np.float32)
        self.assertAlmostEqual(fast_mono.duration, 1.0, places=6)

        with patch("audio._try_decode_pcm16k_wav_fast", return_value=None):
            pyav_mono = decode_audio(mono_payload)
        self.assertLess(float(np.max(np.abs(fast_mono.samples - pyav_mono.samples))), 1e-6)
        self.assertAlmostEqual(fast_mono.rms, pyav_mono.rms, places=7)
        self.assertAlmostEqual(fast_mono.peak, pyav_mono.peak, places=6)
        self.assertEqual(fast_mono.clipping_ratio, pyav_mono.clipping_ratio)
        self.assertEqual(fast_mono.code, pyav_mono.code)

        # Stereo 16kHz PCM WAV fast-path averages L/R without touching PyAV
        left = (np.sin(t * 2 * np.pi * 220 / SAMPLE_RATE) * 8000).astype("<i2")
        right = (np.sin(t * 2 * np.pi * 440 / SAMPLE_RATE) * 4000).astype("<i2")
        stereo_interleaved = np.column_stack((left, right)).reshape(-1)
        stereo_payload = wav_bytes(stereo_interleaved, rate=SAMPLE_RATE, channels=2)
        with patch.object(av, "open", side_effect=AssertionError("PyAV must not run on stereo 16kHz PCM WAV")):
            fast_stereo = decode_audio(stereo_payload)
        expected_mix = ((left.astype(np.float32) + right.astype(np.float32)) * 0.5) / 32768.0
        self.assertLess(float(np.max(np.abs(fast_stereo.samples - expected_mix))), 1e-6)
        self.assertEqual(fast_stereo.code, "OK")

        # Odd-sized JUNK metadata chunk padded to even boundary still hits fast-path
        fmt_chunk = struct.pack("<HHIIHH", 1, 1, SAMPLE_RATE, SAMPLE_RATE * 2, 2, 16)
        junk_body = b"abcde"  # 5 bytes + 1 pad byte
        pcm_bytes = mono_pcm.tobytes()
        riff_body = (
            b"WAVE"
            + b"JUNK"
            + struct.pack("<I", len(junk_body))
            + junk_body
            + b"\x00"
            + b"fmt "
            + struct.pack("<I", len(fmt_chunk))
            + fmt_chunk
            + b"data"
            + struct.pack("<I", len(pcm_bytes))
            + pcm_bytes
        )
        junk_wav = b"RIFF" + struct.pack("<I", len(riff_body)) + riff_body
        with patch.object(av, "open", side_effect=AssertionError("PyAV must not run on JUNK-chunk 16kHz WAV")):
            junk_res = decode_audio(junk_wav)
        self.assertLess(float(np.max(np.abs(junk_res.samples - fast_mono.samples))), 1e-6)

        # Non-16kHz WAVs, WebM/Opus, truncated data, and odd PCM byte length return None from fast-path
        self.assertIsNone(_try_decode_pcm16k_wav_fast(wav_bytes(mono_pcm, rate=48000, channels=1)))
        self.assertIsNone(_try_decode_pcm16k_wav_fast(encoded_container_bytes("webm", "libopus", 48000)))
        self.assertIsNone(_try_decode_pcm16k_wav_fast(mono_payload[:-3]))
        odd_data_riff = b"WAVEfmt " + struct.pack("<I", len(fmt_chunk)) + fmt_chunk + b"data" + struct.pack("<I", 641) + (b"\x00" * 642)
        odd_data_wav = b"RIFF" + struct.pack("<I", len(odd_data_riff)) + odd_data_riff
        self.assertIsNone(_try_decode_pcm16k_wav_fast(odd_data_wav))

    def test_v42_pyav_fallback_helper_direct_parity_and_bounds(self):
        t = np.arange(SAMPLE_RATE)
        mono_pcm = (np.sin(t * 2 * np.pi * 260 / SAMPLE_RATE) * 10000).astype("<i2")
        mono_payload = wav_bytes(mono_pcm, rate=SAMPLE_RATE, channels=1)

        fast_mono = _try_decode_pcm16k_wav_fast(mono_payload)
        self.assertIsNotNone(fast_mono)
        pyav_mono = _decode_audio_pyav_fallback(mono_payload)
        self.assertEqual(fast_mono.code, pyav_mono.code)
        self.assertEqual(fast_mono.samples.shape, pyav_mono.samples.shape)
        self.assertLess(float(np.max(np.abs(fast_mono.samples - pyav_mono.samples))), 1e-6)
        self.assertAlmostEqual(fast_mono.duration, pyav_mono.duration, places=6)
        self.assertAlmostEqual(fast_mono.rms, pyav_mono.rms, places=7)
        self.assertAlmostEqual(fast_mono.peak, pyav_mono.peak, places=6)
        self.assertEqual(fast_mono.clipping_ratio, pyav_mono.clipping_ratio)

        # Stereo 16kHz PCM WAV direct parity between fast-path and _decode_audio_pyav_fallback
        left = (np.sin(t * 2 * np.pi * 220 / SAMPLE_RATE) * 9000).astype("<i2")
        right = (np.sin(t * 2 * np.pi * 330 / SAMPLE_RATE) * 5000).astype("<i2")
        stereo_payload = wav_bytes(np.column_stack((left, right)).reshape(-1), rate=SAMPLE_RATE, channels=2)
        fast_stereo = _try_decode_pcm16k_wav_fast(stereo_payload)
        self.assertIsNotNone(fast_stereo)
        pyav_stereo = _decode_audio_pyav_fallback(stereo_payload)
        self.assertEqual(fast_stereo.code, pyav_stereo.code)
        self.assertEqual(fast_stereo.samples.shape, pyav_stereo.samples.shape)
        # PyAV s16 stereo->mono downmix rounds to int16 (+/- 1 LSB == 1/32768)
        self.assertLessEqual(float(np.max(np.abs(fast_stereo.samples - pyav_stereo.samples))), 1.5 / 32768.0)
        self.assertAlmostEqual(fast_stereo.rms, pyav_stereo.rms, places=4)

        # Quality-code parity across quiet, clipped, short, and >15s bounded payloads
        for raw_arr, expected_code in (
            (np.ones(int(0.35 * SAMPLE_RATE), dtype="<i2") * 2000, "TOO_SHORT"),
            (np.ones(SAMPLE_RATE, dtype="<i2") * 33, "TOO_QUIET"),
            (np.full(SAMPLE_RATE, 32767, dtype="<i2"), "CLIPPED"),
            (np.ones(int(15.2 * SAMPLE_RATE), dtype="<i2") * 2000, "TOO_LONG"),
        ):
            payload = wav_bytes(raw_arr, rate=SAMPLE_RATE, channels=1)
            f_dec = _try_decode_pcm16k_wav_fast(payload)
            p_dec = _decode_audio_pyav_fallback(payload)
            self.assertIsNotNone(f_dec)
            self.assertEqual(f_dec.code, expected_code)
            self.assertEqual(p_dec.code, expected_code)
            if expected_code == "TOO_LONG":
                self.assertGreater(f_dec.duration, 15.0)
                self.assertGreater(p_dec.duration, 15.0)
                self.assertLessEqual(f_dec.samples.size, MAX_BUFFERED_SAMPLES)
                self.assertLessEqual(p_dec.samples.size, MAX_BUFFERED_SAMPLES)
            else:
                self.assertEqual(f_dec.samples.size, p_dec.samples.size)
                self.assertAlmostEqual(f_dec.rms, p_dec.rms, places=7)

        # Direct bounds guard on _decode_audio_pyav_fallback
        with self.assertRaises(InvalidAudioError):
            _decode_audio_pyav_fallback(b"")
        with self.assertRaises(InvalidAudioError):
            _decode_audio_pyav_fallback(b"x" * (MAX_AUDIO_BYTES + 1))


if __name__ == "__main__":
    unittest.main()
