import io
import math
import struct
from dataclasses import dataclass
from typing import Optional

import av
import numpy as np

SAMPLE_RATE = 16000
MIN_INPUT_SAMPLE_RATE = 4000
MAX_INPUT_SAMPLE_RATE = 384000
MAX_INPUT_CHANNELS = 8
MAX_PAYLOAD_BYTES = 4 * 1024 * 1024
MAX_AUDIO_BYTES = MAX_PAYLOAD_BYTES
MIN_DURATION_SECONDS = 0.4
MAX_DURATION_SECONDS = 15.0
MAX_DECODED_SAMPLES = int(MAX_DURATION_SECONDS * SAMPLE_RATE)
MAX_BUFFERED_SAMPLES = MAX_DECODED_SAMPLES + SAMPLE_RATE
NO_SIGNAL_RMS = 0.000001
TOO_QUIET_RMS = 0.003
CLIPPING_LEVEL = 0.99
CLIPPED_RATIO = 0.08
ALLOWED_CONTAINERS = frozenset({"wav", "matroska,webm", "mov,mp4,m4a,3gp,3g2,mj2", "ogg"})
_FLOAT_SAMPLE_FORMATS = frozenset({"flt", "fltp", "dbl", "dblp"})


class InvalidAudioError(ValueError):
    """Payload is not decodable audio (or exceeds hard duration cap). Mapped to HTTP 422."""

    def __init__(self, code: str = "INVALID_AUDIO"):
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class DecodedAudio:
    """Mono 16 kHz samples plus *raw* quality metrics measured before any gain/denoise."""

    samples: np.ndarray
    duration: float
    rms: float
    clipping_ratio: float
    code: str
    peak: float = 0.0


def classify_raw_quality(duration: float, rms: float, clipping_ratio: float) -> str:
    if not (math.isfinite(duration) and math.isfinite(rms) and math.isfinite(clipping_ratio)):
        raise InvalidAudioError()
    if duration < MIN_DURATION_SECONDS:
        return "TOO_SHORT"
    if duration > MAX_DURATION_SECONDS:
        return "TOO_LONG"
    if rms < NO_SIGNAL_RMS:
        return "NO_SPEECH"
    if rms < TOO_QUIET_RMS:
        return "TOO_QUIET"
    if clipping_ratio > CLIPPED_RATIO:
        return "CLIPPED"
    return "OK"


def _validate_rate_and_channels(sample_rate: int | None, channels: int | None) -> None:
    if sample_rate is None or sample_rate < MIN_INPUT_SAMPLE_RATE or sample_rate > MAX_INPUT_SAMPLE_RATE:
        raise InvalidAudioError()
    if channels is None or channels < 1 or channels > MAX_INPUT_CHANNELS:
        raise InvalidAudioError()


def _try_decode_pcm16k_wav_fast(payload: bytes) -> Optional[DecodedAudio]:
    """Zero-PyAV fast path for standard uncompressed 16-bit 16 kHz mono/stereo RIFF/WAVE.

    Returns ``None`` on any non-WAV, non-16kHz, compressed, float, or malformed header so
    ``decode_audio`` falls through to PyAV with unchanged validation/error semantics.
    """
    n_bytes = len(payload)
    if n_bytes < 44 or n_bytes > MAX_PAYLOAD_BYTES:
        return None
    if payload[:4] != b"RIFF" or payload[8:12] != b"WAVE":
        return None
    riff_size = struct.unpack_from("<I", payload, 4)[0]
    riff_end = 8 + riff_size
    if riff_size < 36 or riff_end > n_bytes or (n_bytes - riff_end) > 1:
        return None

    offset = 12
    fmt_seen = False
    channels = 0
    data_start = -1
    data_len = -1
    while offset + 8 <= riff_end:
        chunk_id = payload[offset : offset + 4]
        chunk_size = struct.unpack_from("<I", payload, offset + 4)[0]
        chunk_data_start = offset + 8
        chunk_data_end = chunk_data_start + chunk_size
        if chunk_data_end > riff_end:
            return None
        if chunk_id == b"fmt ":
            if fmt_seen or chunk_size < 16:
                return None
            (
                audio_format,
                ch,
                sample_rate,
                byte_rate,
                block_align,
                bits_per_sample,
            ) = struct.unpack_from("<HHIIHH", payload, chunk_data_start)
            if (
                audio_format != 1
                or bits_per_sample != 16
                or sample_rate != SAMPLE_RATE
                or ch not in (1, 2)
                or block_align != ch * 2
                or byte_rate != SAMPLE_RATE * ch * 2
            ):
                return None
            fmt_seen = True
            channels = ch
        elif chunk_id == b"data":
            if not fmt_seen or data_start >= 0:
                return None
            data_start = chunk_data_start
            data_len = chunk_size
        pad = chunk_size & 1
        if pad and chunk_data_end < riff_end and chunk_data_end + 1 > n_bytes:
            return None
        offset = chunk_data_end + pad

    if not fmt_seen or data_start < 0 or data_len <= 0:
        return None
    frame_bytes = 2 * channels
    if data_len % frame_bytes != 0:
        return None

    total_frames = data_len // frame_bytes
    kept_frames = min(total_frames, MAX_BUFFERED_SAMPLES)
    data_view = memoryview(payload)[data_start : data_start + kept_frames * frame_bytes]
    pcm = np.frombuffer(data_view, dtype="<i2").astype(np.float32) / np.float32(32768.0)
    if channels == 2:
        left = pcm[0::2]
        right = pcm[1::2]
        downmixed = ((left + right) * np.float32(0.5)).astype(np.float32, copy=False)
        if left.size > 0:
            l64 = left.astype(np.float64)
            r64 = right.astype(np.float64)
            d64 = downmixed.astype(np.float64)
            rms_l = float(np.sqrt(np.dot(l64, l64) / l64.size))
            rms_r = float(np.sqrt(np.dot(r64, r64) / r64.size))
            rms_sum = float(np.sqrt(np.dot(d64, d64) / d64.size))
            max_lr = max(rms_l, rms_r)
            if max_lr > 0.0 and rms_sum < 0.25 * max_lr:
                samples = (left if rms_l >= rms_r else right).astype(np.float32, copy=True)
            else:
                samples = downmixed
        else:
            samples = downmixed
    else:
        samples = pcm

    decoded_samples = kept_frames if total_frames > MAX_DECODED_SAMPLES else total_frames
    duration = decoded_samples / SAMPLE_RATE
    samples_f64 = samples.astype(np.float64)
    rms = float(np.sqrt(np.dot(samples_f64, samples_f64) / samples_f64.size))
    abs_samples = np.abs(samples)
    clipping = float(np.count_nonzero(abs_samples >= CLIPPING_LEVEL) / samples.size)
    peak = float(np.max(abs_samples))
    code = (
        "TOO_LONG"
        if total_frames > MAX_DECODED_SAMPLES
        else classify_raw_quality(duration, rms, clipping)
    )
    return DecodedAudio(samples, duration, rms, clipping, code, peak)


def _decode_audio_pyav_fallback(payload: bytes) -> DecodedAudio:
    """PyAV container sniffer, decoder, s16 mono 16 kHz resampler, and raw quality classifier."""
    if not payload or len(payload) > MAX_PAYLOAD_BYTES:
        raise InvalidAudioError()
    try:
        with av.open(io.BytesIO(payload)) as container:
            if container.format.name not in ALLOWED_CONTAINERS:
                raise InvalidAudioError()
            stream = next((stream for stream in container.streams if stream.type == "audio"), None)
            if stream is None or stream.codec_context is None or stream.codec_context.codec is None:
                raise InvalidAudioError()
            in_channels = getattr(stream.codec_context, "channels", None)
            _validate_rate_and_channels(
                getattr(stream.codec_context, "sample_rate", None),
                in_channels,
            )
            preserve_stereo = in_channels == 2
            resampler = av.AudioResampler(
                format="s16",
                layout="stereo" if preserve_stereo else "mono",
                rate=SAMPLE_RATE,
            )
            chunks: list[np.ndarray] = []
            chunks_l: list[np.ndarray] = []
            chunks_r: list[np.ndarray] = []
            buffered_samples = 0
            decoded_samples = 0

            def take(converted) -> bool:
                nonlocal buffered_samples, decoded_samples
                arr = converted.to_ndarray()
                if preserve_stereo:
                    if arr.ndim == 2 and arr.shape[0] == 2:
                        raw_l = arr[0].reshape(-1)
                        raw_r = arr[1].reshape(-1)
                    else:
                        flat = arr.reshape(-1)
                        raw_l = flat[0::2]
                        raw_r = flat[1::2]
                    n_frames = min(raw_l.size, raw_r.size)
                    decoded_samples += n_frames
                    remaining_cap = MAX_BUFFERED_SAMPLES - buffered_samples
                    if remaining_cap > 0 and n_frames > 0:
                        keep_n = min(remaining_cap, n_frames)
                        chunks_l.append(raw_l[:keep_n].astype(np.float32) / 32768.0)
                        chunks_r.append(raw_r[:keep_n].astype(np.float32) / 32768.0)
                        buffered_samples += keep_n
                else:
                    raw = arr.reshape(-1)
                    decoded_samples += raw.size
                    remaining_cap = MAX_BUFFERED_SAMPLES - buffered_samples
                    if remaining_cap > 0 and raw.size > 0:
                        kept = raw[:remaining_cap].astype(np.float32) / 32768.0
                        chunks.append(kept)
                        buffered_samples += kept.size
                return decoded_samples <= MAX_DECODED_SAMPLES and buffered_samples < MAX_BUFFERED_SAMPLES

            within_bound = True
            try:
                for frame in container.decode(stream):
                    _validate_rate_and_channels(
                        getattr(frame, "sample_rate", None),
                        len(frame.layout.channels) if getattr(frame, "layout", None) is not None else None,
                    )
                    fmt_name = getattr(getattr(frame, "format", None), "name", "")
                    if fmt_name in _FLOAT_SAMPLE_FORMATS and not np.all(np.isfinite(frame.to_ndarray())):
                        raise InvalidAudioError()
                    for converted in resampler.resample(frame):
                        if not take(converted):
                            within_bound = False
                            break
                    if not within_bound:
                        break
                if within_bound:
                    for converted in resampler.resample(None):
                        if not take(converted):
                            within_bound = False
                            break
            except (av.error.EOFError, av.error.InvalidDataError):
                # Browser MediaRecorder.stop() can emit a truncated trailing packet at EOF;
                # preserve valid decoded speech when >= MIN_DURATION_SECONDS was already decoded.
                if decoded_samples < int(MIN_DURATION_SECONDS * SAMPLE_RATE):
                    raise InvalidAudioError()
            if decoded_samples == 0:
                raise InvalidAudioError()
            if preserve_stereo:
                if chunks_l:
                    left = np.concatenate(chunks_l)
                    right = np.concatenate(chunks_r)
                    downmixed = ((left + right) * np.float32(0.5)).astype(np.float32, copy=False)
                    l64 = left.astype(np.float64)
                    r64 = right.astype(np.float64)
                    d64 = downmixed.astype(np.float64)
                    rms_l = float(np.sqrt(np.mean(l64 * l64)))
                    rms_r = float(np.sqrt(np.mean(r64 * r64)))
                    rms_sum = float(np.sqrt(np.mean(d64 * d64)))
                    max_lr = max(rms_l, rms_r)
                    if max_lr > 0.0 and rms_sum < 0.25 * max_lr:
                        samples = (left if rms_l >= rms_r else right).astype(np.float32, copy=True)
                    else:
                        samples = downmixed
                else:
                    samples = np.empty(0, dtype=np.float32)
            else:
                samples = np.concatenate(chunks) if chunks else np.empty(0, dtype=np.float32)
            if samples.size and not np.all(np.isfinite(samples)):
                raise InvalidAudioError()
    except InvalidAudioError:
        raise
    except Exception as error:
        raise InvalidAudioError() from error
    duration = decoded_samples / SAMPLE_RATE
    if samples.size:
        samples_f64 = samples.astype(np.float64)
        rms = float(np.sqrt(np.mean(samples_f64 * samples_f64)))
        clipping = float(np.mean(np.abs(samples) >= CLIPPING_LEVEL))
        peak = float(np.max(np.abs(samples)))
    else:
        rms = 0.0
        clipping = 0.0
        peak = 0.0
    code = "TOO_LONG" if decoded_samples > MAX_DECODED_SAMPLES else classify_raw_quality(duration, rms, clipping)
    return DecodedAudio(samples, duration, rms, clipping, code, peak)


def decode_audio(payload: bytes) -> DecodedAudio:
    """Sniff the container from bytes (never trusts client MIME), decode, resample to mono 16 kHz.

    Decoding stops as soon as the decoded length exceeds the 15 s bound and hard-caps
    in-memory sample accumulation at ``MAX_BUFFERED_SAMPLES`` so a compressed duration
    bomb cannot grow memory without limit while still reporting real raw quality metrics
    measured on the decoded window.
    """
    if not payload or len(payload) > MAX_PAYLOAD_BYTES:
        raise InvalidAudioError()
    fast_decoded = _try_decode_pcm16k_wav_fast(payload)
    if fast_decoded is not None:
        return fast_decoded
    return _decode_audio_pyav_fallback(payload)
