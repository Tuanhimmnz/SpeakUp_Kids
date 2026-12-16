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
ALLOWED_CONTAINERS = frozenset(
    {"wav", "matroska,webm", "mov,mp4,m4a,3gp,3g2,mj2", "ogg", "aac", "caf"}
)
_FLOAT_SAMPLE_FORMATS = frozenset({"flt", "fltp", "dbl", "dblp"})
_FAST_WAV_RATES = frozenset({16000, 32000, 48000})
_WAV_EXTENSIBLE_TAG = 0xFFFE
_KSDATAFORMAT_GUID_TAIL = b"\x00\x00\x10\x00\x80\x00\x00\xaa\x00\x38\x9b\x71"
_FIR_NUM_TAPS = 31
_FIR_HALF_TAPS = _FIR_NUM_TAPS // 2
_FIR_CUTOFF_HZ = 7200.0


def _build_blackman_lowpass_fir(cutoff_hz: float, sample_rate: int) -> np.ndarray:
    """Precompute symmetric 31-tap Blackman-windowed low-pass FIR with exact DC unity gain."""
    norm_fc = (2.0 * float(cutoff_hz)) / float(sample_rate)
    k = np.arange(_FIR_NUM_TAPS, dtype=np.float64) - float(_FIR_HALF_TAPS)
    windowed = (norm_fc * np.sinc(norm_fc * k)) * np.blackman(_FIR_NUM_TAPS)
    windowed /= float(np.sum(windowed))
    return windowed.astype(np.float32)


_FIR_LP_32K_DIV2 = _build_blackman_lowpass_fir(_FIR_CUTOFF_HZ, 32000)
_FIR_LP_48K_DIV3 = _build_blackman_lowpass_fir(_FIR_CUTOFF_HZ, 48000)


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


def _downmix_stereo_antiphase_safe(pcm: np.ndarray) -> np.ndarray:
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
            return (left if rms_l >= rms_r else right).astype(np.float32, copy=True)
    return downmixed


def _decimate_mono_to_16k(mono: np.ndarray, decim: int) -> np.ndarray:
    if decim == 1 or mono.size == 0:
        return mono
    kernel = _FIR_LP_32K_DIV2 if decim == 2 else _FIR_LP_48K_DIV3
    padded = np.pad(mono, (_FIR_HALF_TAPS, _FIR_HALF_TAPS), mode="edge")
    windows = np.lib.stride_tricks.sliding_window_view(padded, _FIR_NUM_TAPS)[::decim]
    return (windows @ kernel).astype(np.float32, copy=False)


def _try_decode_multiformat_wav_fast(payload: bytes) -> Optional[DecodedAudio]:
    """Zero-PyAV fast path for uncompressed RIFF/WAVE across 16/24-bit PCM, 32-bit IEEE float,
    ``WAVE_FORMAT_EXTENSIBLE`` (``0xFFFE``), mono/stereo, and ``16000 / 32000 / 48000 Hz``.

    Standard ``16-bit PCM`` at ``16000 Hz`` (`audio_format == 1`) is left exclusively to
    ``_try_decode_pcm16k_wav_fast`` so its bit-for-bit behavior and direct unit spies remain untouched.
    Raises ``InvalidAudioError`` on ``NaN``/``Inf`` IEEE-float samples; returns ``None`` on any
    unsupported rate/codec (e.g. ``44100 Hz``, ADPCM) to fall back cleanly to PyAV.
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
    raw_audio_format = 0
    effective_format = 0  # 1 = PCM (16/24-bit), 3 = IEEE float (32-bit)
    channels = 0
    sample_rate = 0
    bits_per_sample = 0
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
                sr,
                byte_rate,
                block_align,
                bps,
            ) = struct.unpack_from("<HHIIHH", payload, chunk_data_start)
            if ch not in (1, 2) or sr not in _FAST_WAV_RATES:
                return None

            if audio_format == 1:
                if bps not in (16, 24):
                    return None
                if bps == 16 and sr == SAMPLE_RATE:
                    # Handled exclusively by _try_decode_pcm16k_wav_fast
                    return None
                eff_fmt = 1
            elif audio_format == 3:
                if bps != 32:
                    return None
                eff_fmt = 3
            elif audio_format == _WAV_EXTENSIBLE_TAG:
                if chunk_size < 40:
                    return None
                cb_size, valid_bits, _chan_mask, sub_tag = struct.unpack_from(
                    "<HHII", payload, chunk_data_start + 16
                )
                guid_tail = payload[chunk_data_start + 28 : chunk_data_start + 40]
                if cb_size < 22 or guid_tail != _KSDATAFORMAT_GUID_TAIL:
                    return None
                if valid_bits not in (0, bps):
                    return None
                if sub_tag == 1 and bps in (16, 24):
                    eff_fmt = 1
                elif sub_tag == 3 and bps == 32:
                    eff_fmt = 3
                else:
                    return None
            else:
                return None

            bytes_per_sample = bps // 8
            expected_align = ch * bytes_per_sample
            if block_align != expected_align or byte_rate != sr * expected_align:
                return None

            fmt_seen = True
            raw_audio_format = audio_format
            effective_format = eff_fmt
            channels = ch
            sample_rate = sr
            bits_per_sample = bps
        elif chunk_id == b"data":
            if not fmt_seen or data_start >= 0:
                return None
            data_start = chunk_data_start
            data_len = chunk_size
        pad = chunk_size & 1
        if pad and chunk_data_end < riff_end and chunk_data_end + 1 > n_bytes:
            return None
        offset = chunk_data_end + pad

    if not fmt_seen or data_start < 0 or data_len <= 0 or raw_audio_format == 0:
        return None
    bytes_per_sample = bits_per_sample // 8
    frame_bytes = channels * bytes_per_sample
    if data_len % frame_bytes != 0:
        return None

    decim = sample_rate // SAMPLE_RATE
    total_in_frames = data_len // frame_bytes
    max_decoded_in_frames = MAX_DECODED_SAMPLES * decim
    max_buffered_in_frames = MAX_BUFFERED_SAMPLES * decim
    kept_in_frames = min(total_in_frames, max_buffered_in_frames)

    if effective_format == 3:
        full_view = memoryview(payload)[data_start : data_start + total_in_frames * frame_bytes]
        all_floats = np.frombuffer(full_view, dtype="<f4")
        if not np.all(np.isfinite(all_floats)):
            raise InvalidAudioError()
        pcm = np.clip(all_floats[: kept_in_frames * channels], -1.0, 1.0).astype(np.float32, copy=True)
    elif bits_per_sample == 16:
        kept_view = memoryview(payload)[data_start : data_start + kept_in_frames * frame_bytes]
        pcm = np.frombuffer(kept_view, dtype="<i2").astype(np.float32) / np.float32(32768.0)
    else:
        # 24-bit little-endian signed two's-complement PCM
        kept_view = memoryview(payload)[data_start : data_start + kept_in_frames * frame_bytes]
        u8 = np.frombuffer(kept_view, dtype=np.uint8).reshape(-1, 3)
        u24 = (
            u8[:, 0].astype(np.int32)
            | (u8[:, 1].astype(np.int32) << 8)
            | (u8[:, 2].astype(np.int32) << 16)
        )
        s24 = (u24 ^ 0x800000) - 0x800000
        pcm = s24.astype(np.float32) / np.float32(8388608.0)

    mono_raw = _downmix_stereo_antiphase_safe(pcm) if channels == 2 else pcm

    effective_in_frames = kept_in_frames if total_in_frames > max_decoded_in_frames else total_in_frames
    duration = effective_in_frames / float(sample_rate)
    raw_f64 = mono_raw.astype(np.float64)
    rms = float(np.sqrt(np.dot(raw_f64, raw_f64) / raw_f64.size))
    abs_raw = np.abs(mono_raw)
    clipping = float(np.count_nonzero(abs_raw >= CLIPPING_LEVEL) / mono_raw.size)
    peak = float(np.max(abs_raw))

    samples = _decimate_mono_to_16k(mono_raw, decim)
    code = (
        "TOO_LONG"
        if total_in_frames > max_decoded_in_frames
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
            in_rate = getattr(stream.codec_context, "sample_rate", None)
            in_channels = getattr(stream.codec_context, "channels", None)
            if in_rate not in (None, 0) and (
                in_rate < MIN_INPUT_SAMPLE_RATE or in_rate > MAX_INPUT_SAMPLE_RATE
            ):
                raise InvalidAudioError()
            if in_channels not in (None, 0) and (
                in_channels < 1 or in_channels > MAX_INPUT_CHANNELS
            ):
                raise InvalidAudioError()
            preserve_stereo = in_channels == 2
            resampler: Optional[av.AudioResampler] = (
                av.AudioResampler(
                    format="s16",
                    layout="stereo" if preserve_stereo else "mono",
                    rate=SAMPLE_RATE,
                )
                if in_channels not in (None, 0)
                else None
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
                    frame_rate = getattr(frame, "sample_rate", None)
                    frame_channels = (
                        len(frame.layout.channels)
                        if getattr(frame, "layout", None) is not None
                        else None
                    )
                    _validate_rate_and_channels(frame_rate, frame_channels)
                    if resampler is None or (
                        decoded_samples == 0 and (frame_channels == 2) != preserve_stereo
                    ):
                        preserve_stereo = frame_channels == 2
                        resampler = av.AudioResampler(
                            format="s16",
                            layout="stereo" if preserve_stereo else "mono",
                            rate=SAMPLE_RATE,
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
                if within_bound and resampler is not None:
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
    fast_multi = _try_decode_multiformat_wav_fast(payload)
    if fast_multi is not None:
        return fast_multi
    return _decode_audio_pyav_fallback(payload)
