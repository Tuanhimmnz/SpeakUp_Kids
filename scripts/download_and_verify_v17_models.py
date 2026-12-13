"""Download, pin-verify, and offline-smoke-test V17 dual-model local assets.

Downloads both pinned models into ``.cache/models`` using Hugging Face
``snapshot_download`` with isolated HF cache env vars, verifies free disk space
(>= 15.0 GB), checks exact file digests, and verifies strict-offline loading
and transcription for ``SpeechEngine(name="phowhisper-small", allow_download=False)``.
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import shutil
import sys
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SPEECH_DIR = ROOT / "services" / "speech"
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from engine import (  # noqa: E402
    PINNED_MODELS,
    SpeechEngine,
    _configure_hf_cache_isolation,
    _sha256_file,
    verify_model_artifacts,
)

MIN_FREE_DISK_GB = 15.0
CACHE_DIR = ROOT / ".cache" / "models"
CURATED_VI_DIR = ROOT / "apps" / "web" / "public" / "audio" / "curated-vi"

PHOWHISPER_SMALL_SPEC = {
    "repo_id": "mad1999/pho-whisper-small-ct2",
    "revision": "9b086d1fca43d39efa2fde11f75b3968151d7d09",
    "allow_patterns": [
        "config.json",
        "model.bin",
        "preprocessor_config.json",
        "tokenizer.json",
        "vocabulary.json",
    ],
    "model_bin_sha256": "e355a331aefac83911c6088344cb7d78e2f88718120f247d5beb47d0bf4fb807",
}

QWEN_INSTRUCT_SPEC = {
    "repo_id": "onnx-community/Qwen2.5-0.5B-Instruct",
    "revision": "22942cb7d7ba4cc81bb4673549ca4d4614469b5e",
    "allow_patterns": [
        "config.json",
        "generation_config.json",
        "tokenizer.json",
        "tokenizer_config.json",
        "special_tokens_map.json",
        "onnx/model_quantized.onnx",
    ],
    "onnx_sha256": "41834041ab1b29eff9fc592f1a29a1844133aea35832ea9fa91682be13016100",
    # Git blob SHA-1 OID (40 hex chars) stored by Hugging Face for non-LFS tokenizer.json.
    "tokenizer_git_blob_sha1": "d24314ef7f0afd1b678c2e24c767e19f24f86b0e",
}


def _git_blob_sha1(path: Path) -> str:
    data = path.read_bytes()
    header = f"blob {len(data)}\0".encode("ascii")
    return hashlib.sha1(header + data).hexdigest()


def _verify_file_digest(path: Path, expected_hex: str) -> dict[str, str | bool]:
    if not path.is_file() or path.stat().st_size <= 0:
        raise FileNotFoundError(f"MISSING_OR_EMPTY_FILE:{path}")
    actual_sha256 = _sha256_file(path)
    actual_git_sha1 = _git_blob_sha1(path)
    if len(expected_hex) == 64:
        matched = actual_sha256 == expected_hex
        kind = "sha256"
    elif len(expected_hex) == 40:
        matched = actual_git_sha1 == expected_hex
        kind = "git_blob_sha1"
    else:
        raise ValueError(f"UNEXPECTED_DIGEST_LENGTH:{len(expected_hex)}")
    if not matched:
        raise RuntimeError(
            f"DIGEST_MISMATCH:{path.name}:expected({kind})={expected_hex}:"
            f"actual_sha256={actual_sha256}:actual_git_blob_sha1={actual_git_sha1}"
        )
    return {
        "path": str(path),
        "sizeBytes": path.stat().st_size,
        "verifiedKind": kind,
        "expectedDigest": expected_hex,
        "sha256": actual_sha256,
        "gitBlobSha1": actual_git_sha1,
        "matched": matched,
    }


def _check_free_disk_gb(target_dir: Path, min_free_gb: float = MIN_FREE_DISK_GB) -> float:
    target_dir.mkdir(parents=True, exist_ok=True)
    usage = shutil.disk_usage(target_dir)
    free_gb = usage.free / float(1024**3)
    if free_gb < min_free_gb:
        raise RuntimeError(
            f"INSUFFICIENT_DISK_SPACE: free={free_gb:.2f}GB < required={min_free_gb:.2f}GB"
        )
    return round(free_gb, 3)


def _select_sample_audio() -> tuple[str, bytes]:
    if CURATED_VI_DIR.is_dir():
        preferred = [
            CURATED_VI_DIR / "con-meo.wav",
            CURATED_VI_DIR / "meo.wav",
            CURATED_VI_DIR / "qua-tao.wav",
            CURATED_VI_DIR / "tao.wav",
            CURATED_VI_DIR / "am-ap.wav",
        ]
        for candidate in preferred:
            if candidate.is_file() and candidate.stat().st_size > 44:
                return candidate.relative_to(ROOT).as_posix(), candidate.read_bytes()
        wavs = sorted(CURATED_VI_DIR.glob("*.wav"))
        for candidate in wavs:
            if candidate.is_file() and candidate.stat().st_size > 44:
                return candidate.relative_to(ROOT).as_posix(), candidate.read_bytes()

    sample_rate = 16000
    t = np.arange(sample_rate, dtype=np.float32)
    samples = (np.sin(2.0 * np.pi * 440.0 * t / sample_rate) * 4000.0).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(sample_rate)
        writer.writeframes(samples.tobytes())
    return "synthetic://440hz-1s-16k.wav", buf.getvalue()


def main() -> dict:
    free_gb = _check_free_disk_gb(CACHE_DIR, MIN_FREE_DISK_GB)
    _configure_hf_cache_isolation(str(CACHE_DIR))

    from huggingface_hub import snapshot_download

    pho_dir = Path(
        snapshot_download(
            PHOWHISPER_SMALL_SPEC["repo_id"],
            revision=PHOWHISPER_SMALL_SPEC["revision"],
            cache_dir=str(CACHE_DIR),
            allow_patterns=PHOWHISPER_SMALL_SPEC["allow_patterns"],
        )
    )
    verified_pho_sha = verify_model_artifacts(
        pho_dir, expected_sha256=PHOWHISPER_SMALL_SPEC["model_bin_sha256"]
    )
    pho_model_bin_check = _verify_file_digest(
        pho_dir / "model.bin", PHOWHISPER_SMALL_SPEC["model_bin_sha256"]
    )

    qwen_dir = Path(
        snapshot_download(
            QWEN_INSTRUCT_SPEC["repo_id"],
            revision=QWEN_INSTRUCT_SPEC["revision"],
            cache_dir=str(CACHE_DIR),
            allow_patterns=QWEN_INSTRUCT_SPEC["allow_patterns"],
        )
    )
    for rel_name in QWEN_INSTRUCT_SPEC["allow_patterns"]:
        required_path = qwen_dir / rel_name
        if not required_path.is_file() or required_path.stat().st_size <= 0:
            raise FileNotFoundError(f"QWEN_ARTIFACT_MISSING:{required_path}")

    qwen_onnx_check = _verify_file_digest(
        qwen_dir / "onnx" / "model_quantized.onnx", QWEN_INSTRUCT_SPEC["onnx_sha256"]
    )
    qwen_tokenizer_check = _verify_file_digest(
        qwen_dir / "tokenizer.json", QWEN_INSTRUCT_SPEC["tokenizer_git_blob_sha1"]
    )

    # Strict offline SpeechEngine load + warmup + transcription smoke test
    os.environ["SPEECH_ALLOW_MODEL_DOWNLOAD"] = "0"
    pinned = PINNED_MODELS["phowhisper-small"]
    if pinned["model_bin_sha256"] != verified_pho_sha:
        raise RuntimeError("PINNED_MODELS_SHA256_MISMATCH")

    engine = SpeechEngine(
        name="phowhisper-small",
        cache=str(CACHE_DIR),
        device="cpu",
        compute_type="int8",
        language="vi",
        allow_download=False,
    )
    engine.verify_local_ready()
    warmup_ms = round(engine.warmup(), 3)

    sample_source, payload = _select_sample_audio()
    sample_result = engine.transcribe(payload)
    if sample_result["provenance"]["promptUsed"] is not False:
        raise RuntimeError("INVARIANT_VIOLATION:promptUsed")
    if sample_result["recognitionConfidence"] is not None:
        raise RuntimeError("INVARIANT_VIOLATION:recognitionConfidence")
    if sample_result["quality"]["speech"]["detector"] != "silero-vad":
        raise RuntimeError("INVARIANT_VIOLATION:silero-vad")

    report = {
        "status": "OK",
        "freeDiskGb": free_gb,
        "minRequiredDiskGb": MIN_FREE_DISK_GB,
        "cacheDir": str(CACHE_DIR),
        "phowhisperSmall": {
            "repoId": PHOWHISPER_SMALL_SPEC["repo_id"],
            "revision": PHOWHISPER_SMALL_SPEC["revision"],
            "snapshotDir": str(pho_dir),
            "modelBin": pho_model_bin_check,
        },
        "qwen25Instruct05B": {
            "repoId": QWEN_INSTRUCT_SPEC["repo_id"],
            "revision": QWEN_INSTRUCT_SPEC["revision"],
            "snapshotDir": str(qwen_dir),
            "onnxModelQuantized": qwen_onnx_check,
            "tokenizerJson": qwen_tokenizer_check,
        },
        "offlineSpeechSmoke": {
            "model": engine.name,
            "revision": engine.revision,
            "modelBinSha256": engine.model_bin_sha256,
            "coldLoadMs": round(engine.load_ms, 3),
            "warmupMs": warmup_ms,
            "sampleAudio": sample_source,
            "asrOutcome": sample_result["asrOutcome"],
            "quality": sample_result["quality"],
            "transcript": sample_result["transcript"],
            "recognitionConfidence": sample_result["recognitionConfidence"],
            "promptUsed": sample_result["provenance"]["promptUsed"],
            "latencyMs": sample_result["latencyMs"],
        },
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return report


if __name__ == "__main__":
    main()
