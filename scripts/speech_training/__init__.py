"""Vietnamese ASR training, manifest validation, and CTranslate2 pinned export toolkit."""

from __future__ import annotations

from typing import Any

from .text_norm import (
    DEFAULT_WORKSPACE_ROOT,
    JS_WHITESPACE,
    ensure_default_workspace_hf_env,
    normalize_vi_keep_tones,
    strip_unicode_format_chars,
)

# Populate workspace-local HF_* env defaults in memory (zero disk writes) before transitive HF imports freeze constants.
ensure_default_workspace_hf_env()

from .manifest_validator import (
    ALLOWED_SPLITS,
    ALLOWED_TRAINING_LICENSES,
    EthicalFirewallViolationError,
    EthicalTrainingFirewall,
    ManifestValidationError,
    SpeakerLeakageError,
    TranscriptLeakageError,
    UnapprovedLicenseError,
    ValidatedManifestReport,
    ValidatedTrainingSample,
    WorkspaceBoundaryError,
    extract_vietnamese_tones,
    normalize_vietnamese_transcript,
    validate_manifest_file,
    validate_training_records,
)

check_transcript_invariants = normalize_vietnamese_transcript

_LAZY_EXPORT_CT2_ATTRS: dict[str, str] = {
    "ALLOWED_QUANTIZATIONS": "ALLOWED_QUANTIZATIONS",
    "UNPUBLISHED_REVISION_PLACEHOLDER": "UNPUBLISHED_REVISION_PLACEHOLDER",
    "PinnedModelDescriptor": "PinnedModelDescriptor",
    "export_whisper_to_ct2_pinned": "export_whisper_to_ct2_pinned",
    "verify_ct2_faster_whisper_artifacts": "verify_ct2_faster_whisper_artifacts",
    "export_ct2_with_pinned_converter": "export_whisper_to_ct2_pinned",
    "verify_ct2_bundle": "verify_ct2_faster_whisper_artifacts",
}

_LAZY_TRAIN_WHISPER_ATTRS: dict[str, str] = {
    "DevEvaluationMetrics": "DevEvaluationMetrics",
    "TimestampPreservingWhisperCollator": "TimestampPreservingWhisperCollator",
    "WhisperSeq2SeqCollator": "WhisperSeq2SeqCollator",
    "WhisperTrainingConfig": "WhisperTrainingConfig",
    "WhisperTrainingResult": "WhisperTrainingResult",
    "build_whisper_collator": "build_whisper_collator",
    "compute_vietnamese_cer": "compute_vietnamese_cer",
    "compute_vietnamese_wer": "compute_vietnamese_wer",
    "configure_workspace_hf_cache": "configure_workspace_hf_cache",
    "evaluate_dev_split": "evaluate_dev_split",
    "resolve_training_config_from_cli": "resolve_training_config_from_cli",
    "run_vietnamese_whisper_finetuning": "run_vietnamese_whisper_finetuning",
    "train_from_manifest_file": "train_from_manifest_file",
    "train_from_records": "train_from_records",
    "TrainConfig": "WhisperTrainingConfig",
    "build_arg_parser": "build_arg_parser",
    "export_whisper_to_ct2": "export_whisper_to_ct2",
    "prepare_filtered_splits": "prepare_filtered_splits",
    "run_finetune": "run_vietnamese_whisper_finetuning",
}


def __getattr__(name: str) -> Any:
    """PEP 562 lazy attribute loader so importing `scripts.speech_training` never eagerly imports `torch`."""
    if name in _LAZY_EXPORT_CT2_ATTRS:
        from . import export_ct2_pinned

        target = _LAZY_EXPORT_CT2_ATTRS[name]
        return getattr(export_ct2_pinned, target)
    if name in _LAZY_TRAIN_WHISPER_ATTRS:
        from . import train_vietnamese_whisper

        target = _LAZY_TRAIN_WHISPER_ATTRS[name]
        return getattr(train_vietnamese_whisper, target)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


__all__ = [
    "ALLOWED_QUANTIZATIONS",
    "ALLOWED_SPLITS",
    "ALLOWED_TRAINING_LICENSES",
    "DEFAULT_WORKSPACE_ROOT",
    "DevEvaluationMetrics",
    "EthicalFirewallViolationError",
    "EthicalTrainingFirewall",
    "JS_WHITESPACE",
    "ManifestValidationError",
    "PinnedModelDescriptor",
    "SpeakerLeakageError",
    "TimestampPreservingWhisperCollator",
    "TrainConfig",
    "TranscriptLeakageError",
    "UNPUBLISHED_REVISION_PLACEHOLDER",
    "UnapprovedLicenseError",
    "ValidatedManifestReport",
    "ValidatedTrainingSample",
    "WhisperSeq2SeqCollator",
    "WhisperTrainingConfig",
    "WhisperTrainingResult",
    "WorkspaceBoundaryError",
    "build_arg_parser",
    "build_whisper_collator",
    "check_transcript_invariants",
    "compute_vietnamese_cer",
    "compute_vietnamese_wer",
    "configure_workspace_hf_cache",
    "ensure_default_workspace_hf_env",
    "evaluate_dev_split",
    "export_ct2_with_pinned_converter",
    "export_whisper_to_ct2",
    "export_whisper_to_ct2_pinned",
    "extract_vietnamese_tones",
    "normalize_vi_keep_tones",
    "normalize_vietnamese_transcript",
    "prepare_filtered_splits",
    "resolve_training_config_from_cli",
    "run_finetune",
    "run_vietnamese_whisper_finetuning",
    "strip_unicode_format_chars",
    "train_from_manifest_file",
    "train_from_records",
    "validate_manifest_file",
    "validate_training_records",
    "verify_ct2_bundle",
    "verify_ct2_faster_whisper_artifacts",
]
