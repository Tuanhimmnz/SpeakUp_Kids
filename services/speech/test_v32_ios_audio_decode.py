"""Unit tests for v3.2 iPhone Safari / WebKit multi-container audio decoding and quick-score priming tolerance."""

from __future__ import annotations

import io
import json
import os
import struct
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import av
import numpy as np

SPEECH_DIR = Path(__file__).resolve().parent
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

import audio as audio_mod
from audio import ALLOWED_CONTAINERS, InvalidAudioError, SAMPLE_RATE, decode_audio
from test_pronunciation_scorer import make_harmonic_speech_like, make_synthetic_scorer_for_spoken_phrase


def _synth_pcm16_signal(duration_s: float, rate: int, channels: int = 1, f0_hz: float = 220.0) -> np.ndarray:
    """Create deterministic speech-like multi-harmonic int16 PCM samples with shape (channels, frames) or (frames,)."""
    n = int(round(duration_s * rate))
    t = np.arange(n, dtype=np.float64) / float(rate)
    mono_f = (
        0.26 * np.sin(2.0 * np.pi * f0_hz * t)
        + 0.14 * np.sin(2.0 * np.pi * 2.0 * f0_hz * t)
        + 0.08 * np.sin(2.0 * np.pi * 3.0 * f0_hz * t)
    )
    mono_i16 = np.clip(np.round(mono_f * 32767.0), -32768, 32767).astype(np.int16)
    if channels == 1:
        return mono_i16
    right_f = (
        0.24 * np.sin(2.0 * np.pi * f0_hz * t + 0.15)
        + 0.12 * np.sin(2.0 * np.pi * 2.0 * f0_hz * t)
    )
    right_i16 = np.clip(np.round(right_f * 32767.0), -32768, 32767).astype(np.int16)
    return np.column_stack((mono_i16, right_i16))


def _encode_pyav_container(
    container_format: str,
    codec_name: str,
    rate: int,
    channels: int = 1,
    duration_s: float = 1.0,
    options: dict[str, str] | None = None,
    chunk_seconds: float | None = None,
) -> bytes:
    """Encode real audio container bytes via PyAV/FFmpeg (MP4, fMP4, M4A, ADTS AAC, CoreAudio CAF)."""
    pcm = _synth_pcm16_signal(duration_s, rate, channels=channels)
    layout = "mono" if channels == 1 else "stereo"
    buf = io.BytesIO()
    open_kwargs: dict[str, object] = {"mode": "w", "format": container_format}
    if options:
        open_kwargs["options"] = options

    with av.open(buf, **open_kwargs) as out:
        stream = out.add_stream(codec_name, rate=rate)
        stream.layout = layout
        total_frames = pcm.shape[0]
        step = int(round((chunk_seconds or duration_s) * rate))
        step = max(256, step)
        pts = 0
        for start in range(0, total_frames, step):
            sl = pcm[start : start + step]
            if channels == 1:
                arr = np.ascontiguousarray(sl.reshape(1, -1))
                frame = av.AudioFrame.from_ndarray(arr, format="s16", layout="mono")
            else:
                interleaved = np.ascontiguousarray(sl.reshape(1, -1))
                frame = av.AudioFrame.from_ndarray(interleaved, format="s16", layout="stereo")
            frame.sample_rate = rate
            frame.pts = pts
            pts += sl.shape[0]
            for packet in stream.encode(frame):
                out.mux(packet)
        for packet in stream.encode(None):
            out.mux(packet)
    return buf.getvalue()


def _build_coreaudio_wav_with_fllr_chunk(duration_s: float, rate: int, channels: int = 2) -> bytes:
    """Build a RIFF/WAVE file containing an Apple CoreAudio FLLR padding chunk before data."""
    pcm = _synth_pcm16_signal(duration_s, rate, channels=channels)
    pcm_bytes = np.ascontiguousarray(pcm).astype("<i2").tobytes()
    bytes_per_sample = 2
    block_align = channels * bytes_per_sample
    byte_rate = rate * block_align
    fmt_body = struct.pack("<HHIIHH", 1, channels, rate, byte_rate, block_align, 16)
    fllr_body = b"\x00" * 4044
    chunks = (
        b"fmt "
        + struct.pack("<I", len(fmt_body))
        + fmt_body
        + b"FLLR"
        + struct.pack("<I", len(fllr_body))
        + fllr_body
        + b"data"
        + struct.pack("<I", len(pcm_bytes))
        + pcm_bytes
    )
    return b"RIFF" + struct.pack("<I", 4 + len(chunks)) + b"WAVE" + chunks


class V32IosAudioDecodeTests(unittest.TestCase):
    def test_allowed_containers_include_aac_and_caf(self):
        self.assertIn("aac", ALLOWED_CONTAINERS)
        self.assertIn("caf", ALLOWED_CONTAINERS)
        self.assertIn("mov,mp4,m4a,3gp,3g2,mj2", ALLOWED_CONTAINERS)

    def test_safari_fragmented_mp4_empty_moov_multi_moof_and_truncated_tail(self):
        safari_opts = {"movflags": "frag_every_frame+empty_moov+default_base_moof"}
        single_fmp4 = _encode_pyav_container(
            "mp4", "aac", rate=48000, channels=1, duration_s=1.0, options=safari_opts
        )
        dec_single = decode_audio(single_fmp4)
        self.assertEqual(dec_single.code, "OK")
        self.assertEqual(dec_single.samples.dtype, np.float32)
        self.assertAlmostEqual(dec_single.duration, 1.0, delta=0.12)
        self.assertGreater(dec_single.rms, 0.08)

        multi_fmp4 = _encode_pyav_container(
            "mp4",
            "aac",
            rate=44100,
            channels=2,
            duration_s=1.0,
            options=safari_opts,
            chunk_seconds=0.20,
        )
        self.assertIn(b"moov", multi_fmp4)
        self.assertGreaterEqual(multi_fmp4.count(b"moof"), 2)
        dec_multi = decode_audio(multi_fmp4)
        self.assertEqual(dec_multi.code, "OK")
        self.assertAlmostEqual(dec_multi.duration, 1.0, delta=0.12)
        self.assertGreater(dec_multi.rms, 0.08)

        # Simulate iOS Safari MediaRecorder.stop() cutting the trailing 25 bytes of the final fragment
        dec_trunc = decode_audio(multi_fmp4[:-25])
        self.assertEqual(dec_trunc.code, "OK")
        self.assertGreaterEqual(dec_trunc.duration, 0.70)
        self.assertGreater(dec_trunc.rms, 0.08)

    def test_m4a_ipod_3gp_adts_aac_and_coreaudio_caf_decode_to_16k_mono(self):
        cases = (
            ("ipod", "aac", 44100, 2),
            ("mp4", "aac", 48000, 1),
            ("3gp", "aac", 16000, 1),
            ("adts", "aac", 44100, 1),
            ("adts", "aac", 48000, 2),
            ("caf", "pcm_s16le", 48000, 1),
            ("caf", "alac", 44100, 2),
        )
        for fmt, codec, rate, ch in cases:
            with self.subTest(fmt=fmt, codec=codec, rate=rate, channels=ch):
                payload = _encode_pyav_container(fmt, codec, rate=rate, channels=ch, duration_s=0.95)
                dec = decode_audio(payload)
                self.assertEqual(dec.code, "OK")
                self.assertEqual(dec.samples.ndim, 1)
                self.assertEqual(dec.samples.dtype, np.float32)
                self.assertAlmostEqual(dec.duration, 0.95, delta=0.12)
                self.assertAlmostEqual(dec.samples.size / float(SAMPLE_RATE), dec.duration, delta=0.01)
                self.assertGreater(dec.rms, 0.08)

    def test_ios_wav_48k_44k1_stereo_and_coreaudio_fllr_chunk(self):
        for rate in (48000, 44100):
            wav_fllr = _build_coreaudio_wav_with_fllr_chunk(0.90, rate=rate, channels=2)
            dec = decode_audio(wav_fllr)
            self.assertEqual(dec.code, "OK")
            self.assertEqual(dec.samples.ndim, 1)
            self.assertAlmostEqual(dec.duration, 0.90, delta=0.02)
            self.assertGreater(dec.rms, 0.08)

    def test_deferred_codec_context_zero_rate_and_channels_initialized_from_first_frame(self):
        """When empty_moov fMP4 / headerless ADTS exposes sample_rate=0, channels=0 at open(),
        decoder defers validation and resampler setup to the first decoded AudioFrame."""

        def _make_fake_frame(rate: int, channels: int, n_samples: int = 8000) -> av.AudioFrame:
            pcm = _synth_pcm16_signal(n_samples / float(rate), rate=rate, channels=channels)
            if channels == 1:
                frame = av.AudioFrame.from_ndarray(
                    np.ascontiguousarray(pcm.reshape(1, -1)), format="s16", layout="mono"
                )
            else:
                frame = av.AudioFrame.from_ndarray(
                    np.ascontiguousarray(pcm.reshape(1, -1)), format="s16", layout="stereo"
                )
            frame.sample_rate = rate
            return frame

        for ch in (1, 2):
            fake_stream = SimpleNamespace(
                type="audio",
                codec_context=SimpleNamespace(codec="aac", sample_rate=0, channels=0),
            )
            frames = [_make_fake_frame(48000, ch, 24000), _make_fake_frame(48000, ch, 24000)]

            class _FakeContainer:
                format = SimpleNamespace(name="aac")
                streams = [fake_stream]

                def __enter__(self):
                    return self

                def __exit__(self, exc_type, exc, tb):
                    return False

                def decode(self, _s):
                    return iter(frames)

            with patch.object(audio_mod.av, "open", return_value=_FakeContainer()):
                dec = audio_mod._decode_audio_pyav_fallback(b"\xff\xf1\x50\x80\x02\x1f\xfc")
            self.assertEqual(dec.code, "OK")
            self.assertAlmostEqual(dec.duration, 1.0, delta=0.03)
            self.assertGreater(dec.rms, 0.08)

        # Zero-frame stream with 0 header metadata must still raise InvalidAudioError
        empty_stream = SimpleNamespace(
            type="audio",
            codec_context=SimpleNamespace(codec="aac", sample_rate=0, channels=0),
        )

        class _EmptyContainer:
            format = SimpleNamespace(name="aac")
            streams = [empty_stream]

            def __enter__(self):
                return self

            def __exit__(self, exc_type, exc, tb):
                return False

            def decode(self, _s):
                return iter(())

        with patch.object(audio_mod.av, "open", return_value=_EmptyContainer()):
            with self.assertRaises(InvalidAudioError):
                audio_mod._decode_audio_pyav_fallback(b"\xff\xf1\x50\x80\x02\x1f\xfc")

    def test_fastapi_endpoints_accept_ios_containers_and_aac_priming_3_08s_clip(self):
        from fastapi.testclient import TestClient
        import app as service

        client = TestClient(service.app)
        prev_scorer = getattr(service.app.state, "pron_scorer", None)
        prev_engine = getattr(service.app.state, "engine", None)

        safari_opts = {"movflags": "frag_every_frame+empty_moov+default_base_moof"}
        fmp4_payload = _encode_pyav_container(
            "mp4", "aac", rate=48000, channels=1, duration_s=0.95, options=safari_opts, chunk_seconds=0.20
        )
        adts_payload = _encode_pyav_container("adts", "aac", rate=44100, channels=1, duration_s=0.95)
        caf_payload = _encode_pyav_container("caf", "pcm_s16le", rate=48000, channels=1, duration_s=0.95)
        wav48_stereo = _build_coreaudio_wav_with_fllr_chunk(0.95, rate=48000, channels=2)
        priming_3_08s_aac = _encode_pyav_container(
            "mp4", "aac", rate=48000, channels=1, duration_s=3.05, options=safari_opts
        )
        too_long_3_30s_aac = _encode_pyav_container(
            "mp4", "aac", rate=48000, channels=1, duration_s=3.30, options=safari_opts
        )

        try:
            service.app.state.pron_scorer = make_synthetic_scorer_for_spoken_phrase("nón")
            service.app.state.engine = None

            upload_variants = (
                ("clip.mp4", fmp4_payload, "audio/mp4;codecs=mp4a.40.2"),
                ("clip.mp4", fmp4_payload, "video/mp4"),
                ("clip.bin", fmp4_payload, "application/octet-stream"),
                ("clip.aac", adts_payload, "audio/aac"),
                ("clip.caf", caf_payload, "audio/x-caf"),
                ("clip.wav", wav48_stereo, "audio/wav"),
            )
            for fname, blob, mime in upload_variants:
                with self.subTest(endpoint="score", fname=fname, mime=mime):
                    r_score = client.post(
                        "/pronunciation/score",
                        data={"target_text": "nón", "learner_profile": "NORTH_STANDARD"},
                        files={"file": (fname, blob, mime)},
                    )
                    self.assertEqual(r_score.status_code, 200)
                    self.assertEqual(r_score.json()["overallVerdict"], "CORRECT")

                with self.subTest(endpoint="quick", fname=fname, mime=mime):
                    r_quick = client.post(
                        "/pronunciation/quick",
                        data={"candidates": json.dumps(["lón", "nón", "lá"])},
                        files={"file": (fname, blob, mime)},
                    )
                    self.assertEqual(r_quick.status_code, 200)
                    self.assertEqual(r_quick.json()["matchedText"], "nón")

            # Verify 3.05s input + AAC priming (~3.08-3.11s decoded) passes default 3.0s quick cap (+0.15s slack)
            dec_priming = decode_audio(priming_3_08s_aac)
            self.assertGreater(dec_priming.duration, 3.05)
            self.assertLessEqual(dec_priming.duration, 3.15)
            r_priming = client.post(
                "/pronunciation/quick",
                data={"target_text": "nón"},
                files={"file": ("safari-3s.m4a", priming_3_08s_aac, "audio/mp4")},
            )
            self.assertEqual(r_priming.status_code, 200)
            self.assertEqual(r_priming.json()["verdict"], "CORRECT")

            # Also verify whisper fallback path accepts the same ~3.08s AAC priming clip
            stub_whisper = SimpleNamespace(
                name="phowhisper-tiny-vi-short",
                transcribe=lambda _p: {"transcript": "nón"},
            )
            service.app.state.engine = stub_whisper
            with patch.dict(os.environ, {"SPEECH_FALLBACK_WHISPER": "1"}, clear=False):
                r_fb_ok = client.post(
                    "/pronunciation/quick",
                    data={"target_text": "nón"},
                    files={"file": ("safari-3s.m4a", priming_3_08s_aac, "audio/mp4")},
                )
                self.assertEqual(r_fb_ok.status_code, 200)

                r_fb_long = client.post(
                    "/pronunciation/quick",
                    data={"target_text": "nón"},
                    files={"file": ("safari-long.m4a", too_long_3_30s_aac, "audio/mp4")},
                )
                self.assertEqual(r_fb_long.status_code, 422)
                self.assertEqual(r_fb_long.json()["code"], "AUDIO_TOO_LONG")

            # And 3.30s clip is still rejected on primary ONNX scorer path with 422 AUDIO_TOO_LONG
            r_too_long = client.post(
                "/pronunciation/quick",
                data={"target_text": "nón"},
                files={"file": ("safari-long.m4a", too_long_3_30s_aac, "audio/mp4")},
            )
            self.assertEqual(r_too_long.status_code, 422)
            self.assertEqual(r_too_long.json()["code"], "AUDIO_TOO_LONG")
        finally:
            service.app.state.pron_scorer = prev_scorer
            service.app.state.engine = prev_engine


if __name__ == "__main__":
    unittest.main()
