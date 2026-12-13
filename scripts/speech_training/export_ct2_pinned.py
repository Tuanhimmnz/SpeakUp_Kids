"""Export fine-tuned HuggingFace Whisper checkpoints to CTranslate2 (`int8`) with SHA-256 pinning.

Designed to integrate directly with `services/speech/engine.py` (`PINNED_MODELS` & `SpeechEngine`):
- Converts HuggingFace checkpoint via `ctranslate2.converters.TransformersConverter`.
- Copies/ensures `tokenizer.json` and `preprocessor_config.json` alongside `model.bin`, `config.json`,
  and `vocabulary.json`.
- Verifies 100% offline loading via `faster_whisper.WhisperModel(..., local_files_only=True)`.
- Emits deterministic `PinnedModelDescriptor` containing `model_bin_sha256` and `revision`.
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys
from typing import Mapping, Sequence

if __package__ in (None, ""):
    _ws_boot = str(Path(__file__).resolve().parents[2])
    if _ws_boot not in sys.path:
        sys.path.insert(0, _ws_boot)
    __package__ = "scripts.speech_training"

from .manifest_validator import WorkspaceBoundaryError
from .text_norm import DEFAULT_WORKSPACE_ROOT, ensure_default_workspace_hf_env

ALLOWED_QUANTIZATIONS: frozenset[str] = frozenset(
    {"int8", "int8_float16", "int8_float32", "float16", "float32"}
)
UNPUBLISHED_REVISION_PLACEHOLDER = "0" * 40


def _ensure_inside_workspace(path: Path, workspace_root: Path, label: str) -> Path:
    ws_resolved = Path(workspace_root).resolve()
    resolved = Path(path).resolve()
    try:
        resolved.relative_to(ws_resolved)
    except ValueError as error:
        raise WorkspaceBoundaryError(
            f"{label}_OUTSIDE_WORKSPACE",
            f"{label} `{path}` must reside within workspace `{ws_resolved}`.",
        ) from error
    return resolved


def _ensure_tokenizer_json(checkpoint_dir: Path) -> Path:
    """Ensures `tokenizer.json` exists in HF checkpoint (synthesizes fast tokenizer offline from `vocab.json`+`merges.txt` for PhoWhisper)."""
    tok_path = checkpoint_dir / "tokenizer.json"
    if tok_path.is_file() and tok_path.stat().st_size > 0:
        return tok_path
    if (checkpoint_dir / "vocab.json").is_file() and (checkpoint_dir / "merges.txt").is_file():
        from transformers import AutoTokenizer

        fast_tok = AutoTokenizer.from_pretrained(str(checkpoint_dir), use_fast=True, local_files_only=True)
        fast_tok.save_pretrained(str(checkpoint_dir))
        if tok_path.is_file() and tok_path.stat().st_size > 0:
            return tok_path
    raise FileNotFoundError(f"Missing `tokenizer.json` in `{checkpoint_dir}`.")


def _ensure_preprocessor_config(checkpoint_dir: Path) -> Path:
    """Ensures `preprocessor_config.json` exists in HF checkpoint (handles Transformers 5.x `processor_config.json`)."""
    preproc_path = checkpoint_dir / "preprocessor_config.json"
    if preproc_path.is_file() and preproc_path.stat().st_size > 0:
        return preproc_path

    proc_cfg_path = checkpoint_dir / "processor_config.json"
    if proc_cfg_path.is_file():
        raw = json.loads(proc_cfg_path.read_text(encoding="utf-8"))
        feat_cfg = raw.get("feature_extractor", raw)
        preproc_path.write_text(json.dumps(feat_cfg, ensure_ascii=False, indent=2), encoding="utf-8")
        return preproc_path

    raise FileNotFoundError(f"Missing `preprocessor_config.json` in `{checkpoint_dir}`.")


@dataclass(frozen=True)
class PinnedModelDescriptor:
    model_alias: str
    ct2_model_dir: str
    quantization: str
    revision: str
    model_bin_sha256: str
    model_bin_bytes: int
    offline_verified: bool
    sample_transcript: str | None
    local_runtime_env: Mapping[str, str]
    pinned_models_template: Mapping[str, Mapping[str, str]]


def verify_ct2_faster_whisper_artifacts(ct2_dir: Path) -> None:
    required_files = ("model.bin", "config.json", "tokenizer.json", "preprocessor_config.json")
    for fname in required_files:
        fpath = ct2_dir / fname
        if not fpath.is_file() or fpath.stat().st_size <= 0:
            raise RuntimeError(f"CT2_ARTIFACT_MISSING:{fname}")
    has_vocab = any(
        (ct2_dir / vname).is_file() and (ct2_dir / vname).stat().st_size > 0
        for vname in ("vocabulary.json", "vocabulary.txt")
    )
    if not has_vocab:
        raise RuntimeError("CT2_ARTIFACT_MISSING:vocabulary.json|vocabulary.txt")


def export_whisper_to_ct2_pinned(
    checkpoint_dir: Path,
    output_dir: Path,
    *,
    model_alias: str = "whisper-vi-ft-int8",
    quantization: str = "int8",
    workspace_root: Path = DEFAULT_WORKSPACE_ROOT,
    verify_audio_path: Path | None = None,
    language: str = "vi",
    repo_id: str | None = None,
    upstream_repo: str = "openai/whisper-tiny",
    commit_revision: str | None = None,
    license_id: str = "MIT",
) -> PinnedModelDescriptor:
    if quantization not in ALLOWED_QUANTIZATIONS:
        raise ValueError(f"UNSUPPORTED_QUANTIZATION:{quantization}")

    if commit_revision is not None and not re.fullmatch(r"[0-9a-f]{40}", commit_revision):
        raise ValueError(f"INVALID_COMMIT_REVISION_40_HEX:{commit_revision}")

    ws_root = Path(workspace_root).resolve()
    from .train_vietnamese_whisper import (
        _validate_checkpoint_output_dir,
        configure_workspace_hf_cache,
    )

    configure_workspace_hf_cache(ws_root / ".cache" / "hf-models", workspace_root=ws_root)

    ckpt_abs = _ensure_inside_workspace(
        ws_root / checkpoint_dir if not Path(checkpoint_dir).is_absolute() else Path(checkpoint_dir),
        ws_root,
        "CHECKPOINT_DIR",
    )
    out_abs = _validate_checkpoint_output_dir(output_dir, ws_root)
    if out_abs == ckpt_abs or ckpt_abs.is_relative_to(out_abs) or out_abs.is_relative_to(ckpt_abs):
        raise WorkspaceBoundaryError(
            "CHECKPOINT_OUTPUT_OVERLAPS_SOURCE",
            f"Export output directory `{out_abs}` cannot overlap source checkpoint `{ckpt_abs}`.",
        )

    if not ckpt_abs.is_dir():
        raise FileNotFoundError(f"Checkpoint directory does not exist: `{ckpt_abs}`")

    tokenizer_src = _ensure_tokenizer_json(ckpt_abs)
    preproc_src = _ensure_preprocessor_config(ckpt_abs)

    import ctranslate2
    from faster_whisper import WhisperModel

    class _CompatTransformersConverter(ctranslate2.converters.TransformersConverter):
        """Bridges ctranslate2>=4.8 (`dtype=`) with transformers<=4.46 (`torch_dtype=`)."""

        def load_model(self, model_class, model_name_or_path, **kwargs):
            try:
                return super().load_model(model_class, model_name_or_path, **kwargs)
            except TypeError as exc:
                if "dtype" in kwargs and "torch_dtype" not in kwargs and "dtype" in str(exc):
                    compat_kwargs = dict(kwargs)
                    compat_kwargs["torch_dtype"] = compat_kwargs.pop("dtype")
                    return super().load_model(model_class, model_name_or_path, **compat_kwargs)
                raise

    out_abs.parent.mkdir(parents=True, exist_ok=True)
    converter = _CompatTransformersConverter(
        str(ckpt_abs),
        copy_files=["tokenizer.json", "preprocessor_config.json"],
    )
    converter.convert(str(out_abs), quantization=quantization, force=True)

    # Defensive copy check in case converter skipped any metadata file
    for src_file in (tokenizer_src, preproc_src):
        dst_file = out_abs / src_file.name
        if not dst_file.is_file():
            shutil.copy2(src_file, dst_file)

    verify_ct2_faster_whisper_artifacts(out_abs)

    model_bin = out_abs / "model.bin"
    model_bin_bytes = model_bin.stat().st_size
    with model_bin.open("rb") as model_bin_fp:
        if hasattr(hashlib, "file_digest"):
            model_bin_sha256 = hashlib.file_digest(model_bin_fp, "sha256").hexdigest()
        else:
            digest = hashlib.sha256()
            while True:
                chunk = model_bin_fp.read(1024 * 1024)
                if not chunk:
                    break
                digest.update(chunk)
            model_bin_sha256 = digest.hexdigest()
    revision = f"local-sha256:{model_bin_sha256}"

    # Verify offline loading with `faster-whisper` (`local_files_only=True`)
    compute_type = "int8" if quantization.startswith("int8") else "float32"
    fw_model = WhisperModel(
        str(out_abs),
        device="cpu",
        compute_type=compute_type,
        cpu_threads=2,
        num_workers=1,
        local_files_only=True,
    )

    sample_transcript: str | None = None
    if verify_audio_path is not None:
        audio_abs = _ensure_inside_workspace(
            ws_root / verify_audio_path if not Path(verify_audio_path).is_absolute() else Path(verify_audio_path),
            ws_root,
            "VERIFY_AUDIO_PATH",
        )
        segments, _ = fw_model.transcribe(
            str(audio_abs),
            language=language,
            task="transcribe",
            beam_size=2,
            temperature=0,
            initial_prompt=None,
            condition_on_previous_text=False,
            vad_filter=False,
        )
        sample_transcript = "".join(seg.text for seg in segments).strip()

    rel_ct2_dir = out_abs.relative_to(ws_root).as_posix()
    local_runtime_env = {
        "SPEECH_MODEL": rel_ct2_dir,
        "SPEECH_MODEL_SHA256": model_bin_sha256,
        "SPEECH_ALLOW_MODEL_DOWNLOAD": "0",
    }
    effective_repo_id = repo_id.strip() if repo_id and repo_id.strip() else f"local-unpublished/{model_alias}-ct2"
    effective_commit_revision = (
        commit_revision if commit_revision is not None else UNPUBLISHED_REVISION_PLACEHOLDER
    )
    pinned_models_template = {
        model_alias: {
            "repo_id": effective_repo_id,
            "upstreamRepo": upstream_repo,
            "revision": effective_commit_revision,
            "model_bin_sha256": model_bin_sha256,
            "license": license_id,
            "convertedFormat": f"ctranslate2-{quantization}",
        }
    }

    descriptor = PinnedModelDescriptor(
        model_alias=model_alias,
        ct2_model_dir=rel_ct2_dir,
        quantization=quantization,
        revision=revision,
        model_bin_sha256=model_bin_sha256,
        model_bin_bytes=model_bin_bytes,
        offline_verified=True,
        sample_transcript=sample_transcript,
        local_runtime_env=local_runtime_env,
        pinned_models_template=pinned_models_template,
    )

    manifest_payload = {
        "schemaVersion": 1,
        "exportedAt": datetime.now(timezone.utc).isoformat(),
        **asdict(descriptor),
    }
    (out_abs / "pinned_model_manifest.json").write_text(
        json.dumps(manifest_payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return descriptor


def _build_cli_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Convert a fine-tuned HuggingFace Whisper checkpoint to pinned CTranslate2 int8."
    )
    parser.add_argument("--checkpoint-dir", required=True, help="Input HF checkpoint directory inside workspace.")
    parser.add_argument("--output-dir", required=True, help="Output CTranslate2 directory inside workspace.")
    parser.add_argument("--model-alias", default="whisper-vi-ft-int8")
    parser.add_argument("--quantization", default="int8", choices=sorted(ALLOWED_QUANTIZATIONS))
    parser.add_argument("--verify-audio", default=None, help="Optional Vietnamese WAV path to transcribe offline.")
    parser.add_argument("--repo-id", default=None, help="Optional target HF CT2 repo_id for PINNED_MODELS template.")
    parser.add_argument("--upstream-repo", default="openai/whisper-tiny", help="Base upstream HF repo id.")
    parser.add_argument("--commit-revision", default=None, help="Optional 40-hex commit SHA for PINNED_MODELS template.")
    parser.add_argument("--license", default="MIT", dest="license_id", help="SPDX license identifier.")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    ensure_default_workspace_hf_env()
    args = _build_cli_parser().parse_args(argv)
    descriptor = export_whisper_to_ct2_pinned(
        Path(args.checkpoint_dir),
        Path(args.output_dir),
        model_alias=args.model_alias,
        quantization=args.quantization,
        workspace_root=DEFAULT_WORKSPACE_ROOT,
        verify_audio_path=Path(args.verify_audio) if args.verify_audio else None,
        repo_id=args.repo_id,
        upstream_repo=args.upstream_repo,
        commit_revision=args.commit_revision,
        license_id=args.license_id,
    )
    print(json.dumps(asdict(descriptor), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
