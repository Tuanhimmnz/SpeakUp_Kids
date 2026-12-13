"""Vietnamese Whisper fine-tuning pipeline for SpeakUp Kids (`scripts/speech_training`).

Boundary & Ethical Invariants (`AGENTS.md` §1, §3, §4):
- Fine-tunes Whisper strictly to improve Vietnamese tone-preserving transcription (`NFC`) on short words/phrases.
- Never predicts pronunciation scores, GOP log-probability grades, or clinical diagnoses; pedagogical evaluation
  remains owned by Backend `evaluateTranscript` (`transcript-exact-v1`) and adult/specialist human review.
- Enforces `manifest_validator` (`EthicalTrainingFirewall` + speaker disjointness + license allowlist) before
  touching PyTorch or reading audio files.
- Keeps all HuggingFace model caches and checkpoints strictly inside `WORKSPACE/.cache/`.
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass, fields
from datetime import datetime, timezone
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import sys
from typing import Any, Mapping, Sequence
import unicodedata

import av
import numpy as np

try:
    import torch
    from torch.optim import AdamW
    from torch.utils.data import DataLoader, Dataset

    HAS_TORCH = True
except ModuleNotFoundError:
    HAS_TORCH = False

    class _FallbackTensor:
        def __init__(self, data: Any, dtype: Any = None) -> None:
            if isinstance(data, _FallbackTensor):
                arr = data._arr.astype(dtype) if dtype is not None else data._arr.copy()
            else:
                arr = np.asarray(data, dtype=dtype)
            self._arr = arr

        @property
        def shape(self) -> tuple[int, ...]:
            return self._arr.shape

        @property
        def dtype(self) -> Any:
            return self._arr.dtype

        def size(self, dim: int | None = None) -> Any:
            return self._arr.shape if dim is None else int(self._arr.shape[dim])

        def item(self) -> Any:
            return self._arr.item()

        def tolist(self) -> Any:
            return self._arr.tolist()

        def to(self, *_args: Any, **_kwargs: Any) -> _FallbackTensor:
            return self

        def detach(self) -> _FallbackTensor:
            return self

        def cpu(self) -> _FallbackTensor:
            return self

        def clone(self) -> _FallbackTensor:
            return _FallbackTensor(self._arr.copy())

        def ne(self, other: Any) -> _FallbackTensor:
            rhs = other._arr if isinstance(other, _FallbackTensor) else other
            return _FallbackTensor(self._arr != rhs)

        def masked_fill(self, mask: Any, value: Any) -> _FallbackTensor:
            out = self._arr.copy()
            mask_arr = mask._arr if isinstance(mask, _FallbackTensor) else np.asarray(mask, dtype=bool)
            out[mask_arr] = value
            return _FallbackTensor(out)

        def pow(self, exponent: float) -> _FallbackTensor:
            return _FallbackTensor(np.power(self._arr, exponent))

        def mean(self) -> _FallbackTensor:
            return _FallbackTensor(np.asarray(np.mean(self._arr), dtype=np.float32))

        def backward(self) -> None:
            return None

        def __len__(self) -> int:
            return len(self._arr)

        def __getitem__(self, idx: Any) -> _FallbackTensor:
            return _FallbackTensor(self._arr[idx])

        def __setitem__(self, idx: Any, value: Any) -> None:
            self._arr[idx] = value._arr if isinstance(value, _FallbackTensor) else value

        def __eq__(self, other: Any) -> Any:  # type: ignore[override]
            rhs = other._arr if isinstance(other, _FallbackTensor) else other
            return _FallbackTensor(self._arr == rhs)

        def __add__(self, other: Any) -> _FallbackTensor:
            rhs = other._arr if isinstance(other, _FallbackTensor) else other
            return _FallbackTensor(self._arr + rhs)

        def __radd__(self, other: Any) -> _FallbackTensor:
            return self.__add__(other)

        def __mul__(self, other: Any) -> _FallbackTensor:
            rhs = other._arr if isinstance(other, _FallbackTensor) else other
            return _FallbackTensor(self._arr * rhs)

        def __rmul__(self, other: Any) -> _FallbackTensor:
            return self.__mul__(other)

    class _FallbackParameter(_FallbackTensor):
        def __init__(self, data: Any) -> None:
            super().__init__(data, dtype=np.float32)
            self.requires_grad: bool = True

    class _FallbackModule:
        def __init__(self) -> None:
            self.training = True

        def parameters(self) -> list[_FallbackParameter]:
            params: list[_FallbackParameter] = []
            visited: set[int] = set()

            def _collect(obj: Any) -> None:
                if id(obj) in visited:
                    return
                visited.add(id(obj))
                if isinstance(obj, _FallbackParameter):
                    params.append(obj)
                elif isinstance(obj, _FallbackModule):
                    for val in obj.__dict__.values():
                        _collect(val)

            _collect(self)
            return params

        def train(self, mode: bool = True) -> _FallbackModule:
            self.training = mode
            return self

        def eval(self) -> _FallbackModule:
            return self.train(False)

        def to(self, *_args: Any, **_kwargs: Any) -> _FallbackModule:
            return self

        def __call__(self, *args: Any, **kwargs: Any) -> Any:
            return self.forward(*args, **kwargs)

    class _FallbackLinear(_FallbackModule):
        def __init__(self, in_features: int, out_features: int) -> None:
            super().__init__()
            self.weight = _FallbackParameter(np.ones((out_features, in_features), dtype=np.float32) * 0.1)
            self.bias = _FallbackParameter(np.zeros((out_features,), dtype=np.float32))

        def forward(self, x: _FallbackTensor) -> _FallbackTensor:
            arr = x._arr if isinstance(x, _FallbackTensor) else np.asarray(x, dtype=np.float32)
            return _FallbackTensor(arr @ self.weight._arr.T + self.bias._arr)

    class _FallbackGenerator:
        def manual_seed(self, seed: int) -> _FallbackGenerator:
            np.random.seed(seed)
            return self

    class _FallbackTorchNamespace:
        Tensor = _FallbackTensor
        float32 = np.float32
        long = np.int64

        class nn:
            Module = _FallbackModule
            Linear = _FallbackLinear
            Parameter = _FallbackParameter

            class utils:
                @staticmethod
                def clip_grad_norm_(_params: Any, _max_norm: float) -> float:
                    return 0.0

        @staticmethod
        def tensor(data: Any, dtype: Any = None) -> _FallbackTensor:
            return _FallbackTensor(data, dtype=dtype)

        @staticmethod
        def ones(shape: tuple[int, ...], dtype: Any = np.float32) -> _FallbackTensor:
            return _FallbackTensor(np.ones(shape, dtype=dtype))

        @staticmethod
        def full(shape: tuple[int, ...], fill_value: Any, dtype: Any = np.int64) -> _FallbackTensor:
            return _FallbackTensor(np.full(shape, fill_value, dtype=dtype))

        @staticmethod
        def all(tensor_obj: _FallbackTensor) -> bool:
            return bool(np.all(tensor_obj._arr))

        @staticmethod
        def no_grad() -> Any:
            def _decorator(fn: Any) -> Any:
                return fn

            return _decorator

        @staticmethod
        def manual_seed(seed: int) -> None:
            np.random.seed(seed)

        @staticmethod
        def device(dev: str) -> str:
            return str(dev)

        Generator = _FallbackGenerator

    class Dataset:  # type: ignore[no-redef]
        pass

    class DataLoader:  # type: ignore[no-redef]
        def __init__(
            self,
            dataset: Any,
            batch_size: int = 1,
            shuffle: bool = False,
            collate_fn: Any = None,
            generator: Any = None,
        ) -> None:
            self.dataset = dataset
            self.batch_size = max(1, int(batch_size))
            self.collate_fn = collate_fn

        def __iter__(self) -> Any:
            total = len(self.dataset)
            for start in range(0, total, self.batch_size):
                batch = [self.dataset[i] for i in range(start, min(start + self.batch_size, total))]
                yield self.collate_fn(batch) if self.collate_fn is not None else batch

    class AdamW:  # type: ignore[no-redef]
        def __init__(self, params: Any, lr: float = 1e-5, weight_decay: float = 0.01) -> None:
            self.params = list(params)
            self.lr = lr
            self.weight_decay = weight_decay

        def zero_grad(self, set_to_none: bool = False) -> None:
            return None

        def step(self) -> None:
            return None

    torch = _FallbackTorchNamespace()  # type: ignore[assignment]

if __package__ in (None, ""):
    _ws_boot = str(Path(__file__).resolve().parents[2])
    if _ws_boot not in sys.path:
        sys.path.insert(0, _ws_boot)
    __package__ = "scripts.speech_training"

from .manifest_validator import (
    FORBIDDEN_TEXT_PATTERNS,
    EthicalFirewallViolationError,
    EthicalTrainingFirewall,
    ValidatedManifestReport,
    ValidatedTrainingSample,
    WorkspaceBoundaryError,
    validate_manifest_file,
    validate_training_records,
)
from .text_norm import (
    DEFAULT_WORKSPACE_ROOT,
    ensure_default_workspace_hf_env,
    normalize_vi_keep_tones,
    strip_unicode_format_chars,
)

SAMPLE_RATE = 16000
_HF_REPO_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*$")
_PROTECTED_OUTPUT_TOP_DIRS = frozenset(
    {
        ".git",
        ".github",
        ".agents",
        ".codex",
        ".local",
        ".venv",
        "apps",
        "artifacts",
        "bong",
        "docs",
        "infra",
        "node_modules",
        "packages",
        "scripts",
        "services",
    }
)


def _ensure_path_inside_workspace(target_path: Path, workspace_root: Path, label: str) -> Path:
    ws_resolved = Path(workspace_root).resolve()
    resolved = Path(target_path).resolve()
    try:
        resolved.relative_to(ws_resolved)
    except ValueError as error:
        raise WorkspaceBoundaryError(
            f"{label}_OUTSIDE_WORKSPACE",
            f"{label} `{target_path}` must stay inside workspace `{ws_resolved}`.",
        ) from error
    return resolved


def _validate_checkpoint_output_dir(output_dir: str | Path, workspace_root: Path) -> Path:
    ws_resolved = Path(workspace_root).resolve()
    raw_path = Path(output_dir)
    candidate = raw_path if raw_path.is_absolute() else (ws_resolved / raw_path)
    resolved = _ensure_path_inside_workspace(candidate, ws_resolved, "CHECKPOINT_OUTPUT_DIR")
    rel_parts = resolved.relative_to(ws_resolved).parts
    if not rel_parts or rel_parts[0].lower() in _PROTECTED_OUTPUT_TOP_DIRS:
        raise WorkspaceBoundaryError(
            "CHECKPOINT_OUTPUT_DIR_PROTECTED_PATH",
            f"CHECKPOINT_OUTPUT_DIR `{output_dir}` cannot target workspace root or protected directory `{rel_parts[0] if rel_parts else '.'}`.",
        )
    if rel_parts[0].lower() == ".cache" and (
        len(rel_parts) == 1 or rel_parts[1].lower() in {"models", "hf-models"}
    ):
        raise WorkspaceBoundaryError(
            "CHECKPOINT_OUTPUT_DIR_PROTECTED_CACHE",
            f"CHECKPOINT_OUTPUT_DIR `{output_dir}` cannot overwrite `.cache` root or pinned model cache.",
        )
    return resolved


def _validate_base_model_spec(model_spec: str, workspace_root: Path) -> tuple[str, Path | None]:
    ws_resolved = Path(workspace_root).resolve()
    cleaned = model_spec.strip() if isinstance(model_spec, str) else ""
    if not cleaned:
        raise ValueError("INVALID_BASE_MODEL: `base_model_name_or_path` must be a non-empty string.")

    raw_path = Path(cleaned)
    looks_like_hf_repo = (
        not raw_path.is_absolute()
        and "\\" not in cleaned
        and ":" not in cleaned
        and ".." not in cleaned.split("/")
        and bool(_HF_REPO_ID_RE.fullmatch(cleaned))
    )
    if looks_like_hf_repo:
        ws_local_candidate = (ws_resolved / cleaned).resolve()
        if ws_local_candidate.is_dir():
            checked = _ensure_path_inside_workspace(ws_local_candidate, ws_resolved, "BASE_MODEL_PATH")
            return str(checked), checked
        return cleaned, None

    candidate = raw_path if raw_path.is_absolute() else (ws_resolved / raw_path)
    checked = _ensure_path_inside_workspace(candidate, ws_resolved, "BASE_MODEL_PATH")
    return str(checked), checked


def configure_workspace_hf_cache(
    cache_dir: Path | str | None = None,
    *,
    workspace_root: Path = DEFAULT_WORKSPACE_ROOT,
) -> Path:
    """Forces `HF_HOME`, `HF_HUB_CACHE`, `HUGGINGFACE_HUB_CACHE`, and `HF_XET_CACHE` inside workspace `.cache/`."""
    ws_resolved = Path(workspace_root).resolve()
    if cache_dir is None:
        candidate = ws_resolved / ".cache" / "hf-models"
    else:
        raw_target = Path(cache_dir)
        resolved_target = raw_target.resolve() if raw_target.is_absolute() else (ws_resolved / raw_target).resolve()
        candidate = (ws_resolved / ".cache" / "hf-models") if resolved_target == ws_resolved else resolved_target

    hf_root = _ensure_path_inside_workspace(candidate, ws_resolved, "HF_CACHE")
    hub_dir = hf_root / "hub"
    xet_dir = hf_root / "xet"
    hub_dir.mkdir(parents=True, exist_ok=True)
    xet_dir.mkdir(parents=True, exist_ok=True)

    hf_home_str = str(hf_root)
    hub_str = str(hub_dir)
    xet_str = str(xet_dir)

    os.environ["HF_HOME"] = hf_home_str
    os.environ["HF_HUB_CACHE"] = hub_str
    os.environ["HUGGINGFACE_HUB_CACHE"] = hub_str
    os.environ["HF_XET_CACHE"] = xet_str
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

    hf_constants = sys.modules.get("huggingface_hub.constants")
    if hf_constants is not None:
        hf_constants.HF_HOME = hf_home_str
        hf_constants.HF_HUB_CACHE = hub_str
        hf_constants.HUGGINGFACE_HUB_CACHE = hub_str
        hf_constants.HF_XET_CACHE = xet_str

    return hub_dir


def decode_wav_mono_16k(audio_path: Path) -> np.ndarray:
    """Deterministic PyAV decode + resample to mono 16 kHz float32, matching `services/speech/audio.py`."""
    payload = Path(audio_path).read_bytes()
    with av.open(io.BytesIO(payload)) as container:
        stream = next((s for s in container.streams if s.type == "audio"), None)
        if stream is None:
            raise ValueError(f"NO_AUDIO_STREAM:{audio_path}")
        resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
        chunks: list[np.ndarray] = []
        for frame in container.decode(stream):
            for converted in resampler.resample(frame):
                raw = converted.to_ndarray().reshape(-1)
                if raw.size > 0:
                    chunks.append(raw.astype(np.float32) / 32768.0)
        for converted in resampler.resample(None):
            raw = converted.to_ndarray().reshape(-1)
            if raw.size > 0:
                chunks.append(raw.astype(np.float32) / 32768.0)
    if not chunks:
        raise ValueError(f"EMPTY_DECODED_AUDIO:{audio_path}")
    return np.concatenate(chunks)


def _levenshtein(seq_a: Sequence[str], seq_b: Sequence[str]) -> int:
    rows = len(seq_a) + 1
    cols = len(seq_b) + 1
    dp = list(range(cols))
    for i in range(1, rows):
        prev = dp[0]
        dp[0] = i
        for j in range(1, cols):
            temp = dp[j]
            cost = 0 if seq_a[i - 1] == seq_b[j - 1] else 1
            dp[j] = min(dp[j] + 1, dp[j - 1] + 1, prev + cost)
            prev = temp
    return dp[-1]


def compute_vietnamese_wer(reference: str, hypothesis: str, *, normalize: bool = True) -> float:
    ref = normalize_vi_keep_tones(reference) if normalize else unicodedata.normalize("NFC", reference or "").strip()
    hyp = normalize_vi_keep_tones(hypothesis) if normalize else unicodedata.normalize("NFC", hypothesis or "").strip()
    ref_words = ref.split() if ref else []
    hyp_words = hyp.split() if hyp else []
    if not ref_words:
        return 0.0 if not hyp_words else 1.0
    return float(_levenshtein(ref_words, hyp_words)) / float(len(ref_words))


def compute_vietnamese_cer(reference: str, hypothesis: str, *, normalize: bool = True) -> float:
    if normalize:
        ref = normalize_vi_keep_tones(reference)
        hyp = normalize_vi_keep_tones(hypothesis)
    else:
        ref = re.sub(r"\s+", " ", unicodedata.normalize("NFC", reference or "").strip())
        hyp = re.sub(r"\s+", " ", unicodedata.normalize("NFC", hypothesis or "").strip())
    ref_chars = list(ref)
    hyp_chars = list(hyp)
    if not ref_chars:
        return 0.0 if not hyp_chars else 1.0
    return float(_levenshtein(ref_chars, hyp_chars)) / float(len(ref_chars))


@dataclass(frozen=True)
class WhisperTrainingConfig:
    base_model_name_or_path: str = "openai/whisper-tiny"
    output_dir: str = ".cache/speech-training/whisper-vi-ft"
    language: str = "vi"
    task: str = "transcribe"
    learning_rate: float = 1e-5
    weight_decay: float = 0.01
    batch_size: int = 2
    max_steps: int = 20
    max_grad_norm: float = 1.0
    freeze_feature_encoder: bool = True
    freeze_full_encoder: bool = False
    preserve_closing_timestamps: bool = False
    apply_spec_augment: bool = False
    max_new_tokens: int = 64
    seed: int = 42
    device: str = "cpu"
    allow_model_download: bool = True

    def __post_init__(self) -> None:
        from .manifest_validator import normalize_for_ethical_scan

        for str_field in ("base_model_name_or_path", "output_dir", "language", "task", "device"):
            raw_val = getattr(self, str_field)
            if not isinstance(raw_val, str) or not raw_val.strip():
                raise ValueError(f"INVALID_CONFIG_STRING: `{str_field}` must be a non-empty string.")
            normalized = normalize_for_ethical_scan(raw_val)
            for rule_code, pattern in FORBIDDEN_TEXT_PATTERNS:
                if pattern.search(normalized):
                    raise EthicalFirewallViolationError(
                        f"FORBIDDEN_CLINICAL_OR_SCORE_TEXT_{rule_code}",
                        f"Config `{str_field}` contains forbidden scoring/clinical pattern ({rule_code}).",
                    )

        if self.task != "transcribe":
            raise ValueError(f"INVALID_CONFIG_TASK: `task` must be 'transcribe', got `{self.task}`.")
        if not re.fullmatch(r"cpu|mps|cuda(?::\d+)?", self.device):
            raise ValueError(f"INVALID_CONFIG_DEVICE: unsupported device `{self.device}`.")

        for bool_field in (
            "freeze_feature_encoder",
            "freeze_full_encoder",
            "preserve_closing_timestamps",
            "apply_spec_augment",
            "allow_model_download",
        ):
            if not isinstance(getattr(self, bool_field), bool):
                raise ValueError(f"INVALID_CONFIG_BOOL: `{bool_field}` must be a boolean.")

        for int_field in ("batch_size", "max_steps", "max_new_tokens", "seed"):
            raw_int = getattr(self, int_field)
            if not isinstance(raw_int, int) or isinstance(raw_int, bool):
                raise ValueError(f"INVALID_CONFIG_INT: `{int_field}` must be an integer.")
        if self.batch_size < 1 or self.max_steps < 1 or self.max_new_tokens < 1:
            raise ValueError("INVALID_CONFIG_BOUNDS: `batch_size`, `max_steps`, and `max_new_tokens` must be >= 1.")

        for float_field in ("learning_rate", "weight_decay", "max_grad_norm"):
            raw_float = getattr(self, float_field)
            if (
                not isinstance(raw_float, (int, float))
                or isinstance(raw_float, bool)
                or not math.isfinite(float(raw_float))
            ):
                raise ValueError(f"INVALID_CONFIG_FLOAT: `{float_field}` must be a finite number.")
            object.__setattr__(self, float_field, float(raw_float))
        if self.learning_rate <= 0.0 or self.weight_decay < 0.0 or self.max_grad_norm <= 0.0:
            raise ValueError(
                "INVALID_CONFIG_BOUNDS: `learning_rate` and `max_grad_norm` must be > 0, `weight_decay` >= 0."
            )


@dataclass(frozen=True)
class DevEvaluationMetrics:
    sample_count: int
    normalized_cer: float
    normalized_wer: float
    unnormalized_cer: float
    unnormalized_wer: float
    exact_tone_match_count: int


@dataclass(frozen=True)
class WhisperTrainingResult:
    checkpoint_dir: Path
    provenance_path: Path
    steps_completed: int
    step_losses: tuple[float, ...]
    forced_decoder_ids: tuple[tuple[int, int], ...]
    dev_before: DevEvaluationMetrics | None
    dev_after: DevEvaluationMetrics | None


class VietnameseWhisperDataset(Dataset):
    """In-memory decoded mono-16k dataset built exclusively from validated manifest samples."""

    def __init__(self, samples: Sequence[ValidatedTrainingSample]):
        self._items: list[tuple[np.ndarray, str, str]] = [
            (decode_wav_mono_16k(s.audio_path), s.transcript, s.sample_id) for s in samples
        ]

    def __len__(self) -> int:
        return len(self._items)

    def __getitem__(self, index: int) -> dict[str, object]:
        waveform, transcript, sample_id = self._items[index]
        return {
            "waveform": waveform,
            "duration_sec": float(len(waveform)) / float(SAMPLE_RATE),
            "transcript": transcript,
            "sample_id": sample_id,
        }


class TimestampPreservingWhisperCollator:
    """Preserves faster-whisper closing timestamp tokens (`<|0.00|> ... <|t_end|> <|eot|>`) during fine-tuning."""

    SOT_TOKEN_ID = 50258
    VI_TOKEN_ID = 50278
    TRANSCRIBE_TOKEN_ID = 50359
    NOTIMESTAMPS_TOKEN_ID = 50363
    TIMESTAMP_BEGIN_ID = 50364
    EOT_TOKEN_ID = 50257
    MAX_DECODER_TOKENS = 448

    def __init__(self, processor, pad_token_id: int = EOT_TOKEN_ID, language: str = "vi"):
        self.processor = processor
        self._call_count = 0
        tok = processor.tokenizer

        def _tok_id(token_str: str, fallback_id: int) -> int:
            try:
                resolved = tok.convert_tokens_to_ids(token_str)
                if isinstance(resolved, int) and resolved >= 0 and resolved != getattr(tok, "unk_token_id", -1):
                    return resolved
            except Exception:
                pass
            return fallback_id

        self.sot_token_id = _tok_id("<|startoftranscript|>", self.SOT_TOKEN_ID)
        self.lang_token_id = _tok_id(f"<|{language}|>", self.VI_TOKEN_ID)
        self.transcribe_token_id = _tok_id("<|transcribe|>", self.TRANSCRIBE_TOKEN_ID)
        self.notimestamps_token_id = _tok_id("<|notimestamps|>", self.NOTIMESTAMPS_TOKEN_ID)
        self.timestamp_begin_id = _tok_id("<|0.00|>", self.TIMESTAMP_BEGIN_ID)
        self.eot_token_id = _tok_id("<|endoftext|>", self.EOT_TOKEN_ID)
        self.pad_token_id = pad_token_id if pad_token_id != self.EOT_TOKEN_ID else self.eot_token_id

    def __call__(self, batch: Sequence[Mapping[str, object]]) -> dict[str, torch.Tensor]:
        self._call_count += 1
        waveforms = [np.asarray(it["waveform"], dtype=np.float32) for it in batch]
        feat_batch = self.processor.feature_extractor(
            waveforms,
            sampling_rate=SAMPLE_RATE,
            return_attention_mask=True,
            return_tensors="pt",
        )
        dec_inputs_list: list[list[int]] = []
        labels_list: list[list[int]] = []
        for idx, it in enumerate(batch):
            transcript = str(it["transcript"]).strip()
            dur_sec = float(it.get("duration_sec") or (len(waveforms[idx]) / float(SAMPLE_RATE)))
            use_timestamps = ((self._call_count + idx) % 5) != 0
            if use_timestamps:
                body_ids = self.processor.tokenizer.encode(" " + transcript, add_special_tokens=False)[
                    : self.MAX_DECODER_TOKENS - 6
                ]
                end_bin = min(1500, max(4, int(round(dur_sec / 0.02))))
                t_end_id = self.timestamp_begin_id + end_bin
                full_seq = [
                    self.sot_token_id,
                    self.lang_token_id,
                    self.transcribe_token_id,
                    self.timestamp_begin_id,
                    *body_ids,
                    t_end_id,
                    self.eot_token_id,
                ]
                dec_in = full_seq[:-1]
                lbl = [-100, -100, self.timestamp_begin_id, *body_ids, t_end_id, self.eot_token_id]
            else:
                body_ids = self.processor.tokenizer.encode(transcript, add_special_tokens=False)[
                    : self.MAX_DECODER_TOKENS - 5
                ]
                full_seq = [
                    self.sot_token_id,
                    self.lang_token_id,
                    self.transcribe_token_id,
                    self.notimestamps_token_id,
                    *body_ids,
                    self.eot_token_id,
                ]
                dec_in = full_seq[:-1]
                lbl = [-100, -100, -100, *body_ids, self.eot_token_id]
            dec_inputs_list.append(dec_in)
            labels_list.append(lbl)

        max_len = max(len(x) for x in dec_inputs_list)
        dec_tensor = torch.full((len(batch), max_len), self.pad_token_id, dtype=torch.long)
        lbl_tensor = torch.full((len(batch), max_len), -100, dtype=torch.long)
        for row_i, (d_row, l_row) in enumerate(zip(dec_inputs_list, labels_list)):
            dec_tensor[row_i, : len(d_row)] = torch.tensor(d_row, dtype=torch.long)
            lbl_tensor[row_i, : len(l_row)] = torch.tensor(l_row, dtype=torch.long)

        return {
            "input_features": feat_batch.input_features,
            "attention_mask": feat_batch.attention_mask,
            "decoder_input_ids": dec_tensor,
            "labels": lbl_tensor,
        }


class WhisperSeq2SeqCollator:
    """Pads log-Mel input features +attention_mask and prepares decoder labels without duplicate BOS."""

    def __init__(self, processor, decoder_start_token_id: int):
        self.processor = processor
        self.decoder_start_token_id = decoder_start_token_id

    def __call__(self, batch: Sequence[Mapping[str, object]]) -> dict[str, torch.Tensor]:
        waveforms = [np.asarray(item["waveform"], dtype=np.float32) for item in batch]
        transcripts = [str(item["transcript"]) for item in batch]

        feat_batch = self.processor.feature_extractor(
            waveforms,
            sampling_rate=SAMPLE_RATE,
            return_attention_mask=True,
            return_tensors="pt",
        )
        tok_batch = self.processor.tokenizer(
            transcripts,
            padding=True,
            truncation=True,
            max_length=448,
            return_tensors="pt",
        )
        labels = tok_batch.input_ids.masked_fill(tok_batch.attention_mask.ne(1), -100)
        # Strip leading <|startoftranscript|> when present because Whisper shifts decoder inputs right internally
        if labels.size(1) > 0 and torch.all(labels[:, 0] == self.decoder_start_token_id):
            labels = labels[:, 1:]

        return {
            "input_features": feat_batch.input_features,
            "attention_mask": feat_batch.attention_mask,
            "labels": labels,
        }


def _load_whisper_artifacts(
    model_name_or_path: str,
    hub_cache_dir: Path,
    language: str,
    task: str,
    allow_download: bool,
    workspace_root: Path = DEFAULT_WORKSPACE_ROOT,
):
    from transformers import WhisperForConditionalGeneration, WhisperProcessor

    validated_spec, local_dir = _validate_base_model_spec(model_name_or_path, workspace_root)
    if local_dir is not None:
        if not local_dir.is_dir():
            raise ValueError(f"BASE_MODEL_DIR_NOT_FOUND: Local base model directory `{local_dir}` does not exist.")
        processor = WhisperProcessor.from_pretrained(
            str(local_dir),
            language=language,
            task=task,
            local_files_only=True,
        )
        model = WhisperForConditionalGeneration.from_pretrained(
            str(local_dir),
            local_files_only=True,
        )
        return processor, model

    try:
        processor = WhisperProcessor.from_pretrained(
            validated_spec,
            cache_dir=str(hub_cache_dir),
            language=language,
            task=task,
            local_files_only=True,
        )
        model = WhisperForConditionalGeneration.from_pretrained(
            validated_spec,
            cache_dir=str(hub_cache_dir),
            local_files_only=True,
        )
        return processor, model
    except Exception:
        if not allow_download:
            raise
        processor = WhisperProcessor.from_pretrained(
            validated_spec,
            cache_dir=str(hub_cache_dir),
            language=language,
            task=task,
        )
        model = WhisperForConditionalGeneration.from_pretrained(
            validated_spec,
            cache_dir=str(hub_cache_dir),
        )
        return processor, model


@torch.no_grad()
def evaluate_dev_split(
    model,
    processor,
    dev_samples: Sequence[ValidatedTrainingSample],
    *,
    language: str = "vi",
    task: str = "transcribe",
    max_new_tokens: int = 64,
    device: torch.device | str = "cpu",
) -> DevEvaluationMetrics:
    model.eval()
    if not dev_samples:
        return DevEvaluationMetrics(0, 0.0, 0.0, 0.0, 0.0, 0)

    norm_cers: list[float] = []
    norm_wers: list[float] = []
    raw_cers: list[float] = []
    raw_wers: list[float] = []
    exact_matches = 0

    for sample in dev_samples:
        waveform = decode_wav_mono_16k(sample.audio_path)
        feats = processor.feature_extractor(
            waveform,
            sampling_rate=SAMPLE_RATE,
            return_attention_mask=True,
            return_tensors="pt",
        )
        input_features = feats.input_features.to(device)
        attention_mask = feats.attention_mask.to(device)
        generated_ids = model.generate(
            input_features=input_features,
            attention_mask=attention_mask,
            language=language,
            task=task,
            max_new_tokens=max_new_tokens,
        )
        pred_text = processor.batch_decode(
            generated_ids,
            skip_special_tokens=True,
            clean_up_tokenization_spaces=False,
        )[0].strip()

        norm_cers.append(compute_vietnamese_cer(sample.transcript, pred_text, normalize=True))
        norm_wers.append(compute_vietnamese_wer(sample.transcript, pred_text, normalize=True))
        raw_cers.append(compute_vietnamese_cer(sample.transcript, pred_text, normalize=False))
        raw_wers.append(compute_vietnamese_wer(sample.transcript, pred_text, normalize=False))
        if normalize_vi_keep_tones(sample.transcript) == normalize_vi_keep_tones(pred_text):
            exact_matches += 1

    count = len(dev_samples)
    return DevEvaluationMetrics(
        sample_count=count,
        normalized_cer=round(sum(norm_cers) / count, 4),
        normalized_wer=round(sum(norm_wers) / count, 4),
        unnormalized_cer=round(sum(raw_cers) / count, 4),
        unnormalized_wer=round(sum(raw_wers) / count, 4),
        exact_tone_match_count=exact_matches,
    )


def collator_class_name_for_config(config: WhisperTrainingConfig) -> str:
    return (
        "TimestampPreservingWhisperCollator"
        if config.preserve_closing_timestamps
        else "WhisperSeq2SeqCollator"
    )


def build_whisper_collator(
    config: WhisperTrainingConfig,
    processor: Any,
    *,
    decoder_start_token_id: int = TimestampPreservingWhisperCollator.SOT_TOKEN_ID,
) -> TimestampPreservingWhisperCollator | WhisperSeq2SeqCollator:
    if config.preserve_closing_timestamps:
        return TimestampPreservingWhisperCollator(processor=processor)
    return WhisperSeq2SeqCollator(
        processor=processor,
        decoder_start_token_id=int(decoder_start_token_id),
    )


def run_vietnamese_whisper_finetuning(
    validated_report: ValidatedManifestReport,
    config: WhisperTrainingConfig,
    *,
    workspace_root: Path = DEFAULT_WORKSPACE_ROOT,
    cli_invocation: Mapping[str, Any] | None = None,
) -> WhisperTrainingResult:
    ws_root = Path(workspace_root).resolve()
    checkpoint_dir = _validate_checkpoint_output_dir(config.output_dir, ws_root)
    _validate_base_model_spec(config.base_model_name_or_path, ws_root)
    hub_cache_dir = configure_workspace_hf_cache(
        ws_root / ".cache" / "hf-models",
        workspace_root=ws_root,
    )

    train_samples = validated_report.samples_for_split("train")
    dev_samples = validated_report.samples_for_split("dev")
    if not train_samples:
        raise ValueError("NO_TRAIN_SAMPLES: Validated manifest must include at least 1 `train` sample.")

    torch.manual_seed(config.seed)
    np.random.seed(config.seed)

    processor, model = _load_whisper_artifacts(
        config.base_model_name_or_path,
        hub_cache_dir=hub_cache_dir,
        language=config.language,
        task=config.task,
        allow_download=config.allow_model_download,
        workspace_root=ws_root,
    )

    forced_ids = tuple(
        (int(pos), int(tok_id))
        for pos, tok_id in processor.get_decoder_prompt_ids(language=config.language, task=config.task)
    )
    if getattr(model, "generation_config", None) is not None:
        model.generation_config.language = config.language
        model.generation_config.task = config.task
    model.config.apply_spec_augment = bool(config.apply_spec_augment)
    model.config.use_cache = False

    if config.freeze_full_encoder:
        model.freeze_encoder()
    elif config.freeze_feature_encoder:
        for conv_layer in (model.model.encoder.conv1, model.model.encoder.conv2):
            for param in conv_layer.parameters():
                param.requires_grad = False

    device = torch.device(config.device)
    model.to(device)

    dev_before = (
        evaluate_dev_split(
            model,
            processor,
            dev_samples,
            language=config.language,
            task=config.task,
            max_new_tokens=config.max_new_tokens,
            device=device,
        )
        if dev_samples
        else None
    )

    dataset = VietnameseWhisperDataset(train_samples)
    collator = build_whisper_collator(
        config,
        processor,
        decoder_start_token_id=int(model.config.decoder_start_token_id),
    )
    collator_class_name = (
        "TimestampPreservingWhisperCollator"
        if config.preserve_closing_timestamps
        else "WhisperSeq2SeqCollator"
    )
    generator = torch.Generator()
    generator.manual_seed(config.seed)
    loader = DataLoader(
        dataset,
        batch_size=max(1, min(config.batch_size, len(dataset))),
        shuffle=True,
        collate_fn=collator,
        generator=generator,
    )

    trainable_params = [p for p in model.parameters() if p.requires_grad]
    optimizer = AdamW(trainable_params, lr=config.learning_rate, weight_decay=config.weight_decay)

    import inspect

    _fwd_sig = inspect.signature(getattr(model, "forward", model))
    _accepts_attn_mask = "attention_mask" in _fwd_sig.parameters or any(
        p.kind == inspect.Parameter.VAR_KEYWORD for p in _fwd_sig.parameters.values()
    )

    step_losses: list[float] = []
    step = 0
    model.train()
    while step < config.max_steps:
        for batch in loader:
            if step >= config.max_steps:
                break
            optimizer.zero_grad(set_to_none=True)
            input_features = batch["input_features"].to(device)
            labels = batch["labels"].to(device)
            attn_kw = (
                {"attention_mask": batch["attention_mask"].to(device)}
                if _accepts_attn_mask and "attention_mask" in batch
                else {}
            )
            if "decoder_input_ids" in batch:
                outputs = model(
                    input_features=input_features,
                    decoder_input_ids=batch["decoder_input_ids"].to(device),
                    labels=labels,
                    **attn_kw,
                )
            else:
                outputs = model(
                    input_features=input_features,
                    labels=labels,
                    **attn_kw,
                )
            loss = outputs.loss
            loss.backward()
            torch.nn.utils.clip_grad_norm_(trainable_params, config.max_grad_norm)
            optimizer.step()

            step += 1
            step_losses.append(round(float(loss.detach().cpu().item()), 6))

    model.config.use_cache = True
    dev_after = (
        evaluate_dev_split(
            model,
            processor,
            dev_samples,
            language=config.language,
            task=config.task,
            max_new_tokens=config.max_new_tokens,
            device=device,
        )
        if dev_samples
        else None
    )

    checkpoint_dir.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(str(checkpoint_dir))
    processor.save_pretrained(str(checkpoint_dir))
    # Transformers 5.x writes `processor_config.json`; explicitly save feature_extractor so
    # `preprocessor_config.json` is guaranteed present for CTranslate2 & faster-whisper offline load.
    processor.feature_extractor.save_pretrained(str(checkpoint_dir))

    provenance = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "purpose": "Vietnamese tone-preserving ASR transcription fine-tuning (non-clinical, non-scoring)",
        "childDataUsed": any(s.is_child_speech for s in validated_report.samples),
        "ethicalFirewallVerified": True,
        "config": asdict(config),
        "preserveClosingTimestamps": bool(config.preserve_closing_timestamps),
        "collatorClass": collator_class_name,
        "cliInvocation": dict(cli_invocation) if cli_invocation is not None else None,
        "forcedDecoderIds": [list(pair) for pair in forced_ids],
        "manifestSummary": {
            "countsBySplit": dict(validated_report.counts_by_split),
            "speakerCountsBySplit": {k: len(v) for k, v in validated_report.speakers_by_split.items()},
            "licensesUsed": list(validated_report.licenses_used),
            "toneCounts": dict(validated_report.tone_counts),
        },
        "stepsCompleted": step,
        "stepLosses": step_losses,
        "devMetricsBefore": asdict(dev_before) if dev_before else None,
        "devMetricsAfter": asdict(dev_after) if dev_after else None,
    }
    provenance_path = checkpoint_dir / "training_provenance.json"
    provenance_path.write_text(json.dumps(provenance, ensure_ascii=False, indent=2), encoding="utf-8")

    return WhisperTrainingResult(
        checkpoint_dir=checkpoint_dir,
        provenance_path=provenance_path,
        steps_completed=step,
        step_losses=tuple(step_losses),
        forced_decoder_ids=forced_ids,
        dev_before=dev_before,
        dev_after=dev_after,
    )


run_whisper_finetune = run_vietnamese_whisper_finetuning


def train_from_manifest_file(
    manifest_path: Path,
    config: WhisperTrainingConfig,
    *,
    workspace_root: Path = DEFAULT_WORKSPACE_ROOT,
    firewall: EthicalTrainingFirewall | None = None,
    cli_invocation: Mapping[str, Any] | None = None,
) -> WhisperTrainingResult:
    report = validate_manifest_file(
        manifest_path,
        workspace_root=workspace_root,
        firewall=firewall,
        check_audio_files=True,
    )
    return run_vietnamese_whisper_finetuning(
        report,
        config,
        workspace_root=workspace_root,
        cli_invocation=cli_invocation,
    )


def train_from_records(
    records: Sequence[Mapping[str, object]],
    config: WhisperTrainingConfig,
    *,
    workspace_root: Path = DEFAULT_WORKSPACE_ROOT,
    firewall: EthicalTrainingFirewall | None = None,
    cli_invocation: Mapping[str, Any] | None = None,
) -> WhisperTrainingResult:
    report = validate_training_records(
        records,
        workspace_root=workspace_root,
        firewall=firewall,
        check_audio_files=True,
    )
    return run_vietnamese_whisper_finetuning(
        report,
        config,
        workspace_root=workspace_root,
        cli_invocation=cli_invocation,
    )


ALLOWED_RECIPE_KEYS: frozenset[str] = frozenset(f.name for f in fields(WhisperTrainingConfig))

_CLI_TO_CONFIG_FIELD: tuple[tuple[str, str], ...] = (
    ("base_model", "base_model_name_or_path"),
    ("output_dir", "output_dir"),
    ("language", "language"),
    ("task", "task"),
    ("learning_rate", "learning_rate"),
    ("weight_decay", "weight_decay"),
    ("batch_size", "batch_size"),
    ("max_steps", "max_steps"),
    ("max_grad_norm", "max_grad_norm"),
    ("freeze_feature_encoder", "freeze_feature_encoder"),
    ("freeze_full_encoder", "freeze_full_encoder"),
    ("preserve_closing_timestamps", "preserve_closing_timestamps"),
    ("apply_spec_augment", "apply_spec_augment"),
    ("max_new_tokens", "max_new_tokens"),
    ("seed", "seed"),
    ("device", "device"),
    ("allow_model_download", "allow_model_download"),
)


def _inspect_recipe_ethics(obj: Any, firewall: EthicalTrainingFirewall) -> None:
    firewall._scan_keys_recursive(obj, 0)
    if isinstance(obj, Mapping):
        for raw_key, value in obj.items():
            norm_key = re.sub(r"[^a-z0-9]", "", str(raw_key).lower())
            if norm_key in {
                "ischildspeech",
                "childdataused",
                "allowirbapprovedchildspeech",
                "irbapprovalref",
                "guardiantrainingconsentref",
            }:
                if value is True or (isinstance(value, str) and value.strip()):
                    raise EthicalFirewallViolationError(
                        "CHILD_SPEECH_BLOCKED_IN_RECIPE",
                        f"Recipe key `{raw_key}` attempts to enable child speech or child consent metadata.",
                    )
            _inspect_recipe_ethics(value, firewall)
    elif isinstance(obj, str) and obj.strip():
        from .manifest_validator import normalize_for_ethical_scan

        normalized = normalize_for_ethical_scan(obj)
        for rule_code, pattern in FORBIDDEN_TEXT_PATTERNS:
            if pattern.search(normalized):
                raise EthicalFirewallViolationError(
                    f"FORBIDDEN_CLINICAL_OR_SCORE_TEXT_{rule_code}",
                    f"Recipe contains forbidden scoring/clinical pattern ({rule_code}).",
                )
    elif isinstance(obj, Sequence) and not isinstance(obj, (str, bytes, bytearray)):
        for elem in obj:
            _inspect_recipe_ethics(elem, firewall)


def _load_and_validate_recipe_json(
    recipe_path: Path,
    *,
    workspace_root: Path = DEFAULT_WORKSPACE_ROOT,
) -> tuple[dict[str, Any], str, str]:
    ws_resolved = Path(workspace_root).resolve()
    candidate = Path(recipe_path)
    resolved = _ensure_path_inside_workspace(
        candidate if candidate.is_absolute() else (ws_resolved / candidate),
        ws_resolved,
        "RECIPE_FILE",
    )
    if not resolved.is_file():
        raise ValueError(f"RECIPE_FILE_NOT_FOUND: Recipe file `{recipe_path}` does not exist.")
    raw_bytes = resolved.read_bytes()
    recipe_sha256 = hashlib.sha256(raw_bytes).hexdigest()
    parsed = json.loads(raw_bytes.decode("utf-8"))
    if not isinstance(parsed, dict):
        raise ValueError("INVALID_RECIPE_ROOT: `--recipe` JSON must be a JSON object.")

    _inspect_recipe_ethics(parsed, EthicalTrainingFirewall())

    unknown_keys = sorted(set(parsed.keys()) - ALLOWED_RECIPE_KEYS)
    if unknown_keys:
        raise ValueError(
            f"UNKNOWN_RECIPE_KEYS: `--recipe` contains unsupported keys {unknown_keys}; "
            f"allowed keys are {sorted(ALLOWED_RECIPE_KEYS)}."
        )
    return dict(parsed), resolved.relative_to(ws_resolved).as_posix(), recipe_sha256


def _build_cli_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Fine-tune Whisper for Vietnamese tone-preserving transcription (SpeakUp Kids)."
    )
    parser.add_argument("--manifest", default=None, help="Path to JSON/JSONL training manifest inside workspace.")
    parser.add_argument("--recipe", default=None, help="Optional JSON recipe file for WhisperTrainingConfig.")
    parser.add_argument("--base-model", default=None, help="Base HuggingFace Whisper model (default: openai/whisper-tiny).")
    parser.add_argument(
        "--output-dir",
        default=None,
        help="Output checkpoint directory inside `.cache/speech-training/`.",
    )
    parser.add_argument("--language", default=None, help="Target ASR language code (default: vi).")
    parser.add_argument("--task", default=None, choices=("transcribe",), help="Whisper task (locked to transcribe).")
    parser.add_argument("--max-steps", type=int, default=None, help="Maximum training optimizer steps (default: 20).")
    parser.add_argument("--batch-size", type=int, default=None, help="Training batch size (default: 2).")
    parser.add_argument("--learning-rate", type=float, default=None, help="AdamW learning rate (default: 1e-5).")
    parser.add_argument("--weight-decay", type=float, default=None, help="AdamW weight decay (default: 0.01).")
    parser.add_argument("--max-grad-norm", type=float, default=None, help="Gradient clipping norm (default: 1.0).")
    parser.add_argument("--max-new-tokens", type=int, default=None, help="Dev generation max_new_tokens (default: 64).")
    parser.add_argument("--seed", type=int, default=None, help="Deterministic random seed (default: 42).")
    parser.add_argument("--device", default=None, choices=("cpu", "cuda"), help="PyTorch execution device.")
    parser.add_argument(
        "--preserve-closing-timestamps",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="Use TimestampPreservingWhisperCollator to retain closing timestamp tokens before <|endoftext|>.",
    )
    parser.add_argument(
        "--freeze-feature-encoder",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="Freeze Whisper conv1/conv2 feature encoder layers (default: True).",
    )
    parser.add_argument(
        "--freeze-full-encoder",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="Freeze the entire Whisper audio encoder (default: False).",
    )
    parser.add_argument(
        "--apply-spec-augment",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="Enable SpecAugment during fine-tuning (default: False).",
    )
    parser.add_argument(
        "--allow-model-download",
        "--allow-network-download",
        dest="allow_model_download",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="Allow downloading base Whisper weights if absent from local workspace cache (default: True).",
    )
    parser.add_argument(
        "--export-ct2-dir",
        default=None,
        help="Optional output directory inside workspace `.cache/` to export CTranslate2 int8 bundle.",
    )
    return parser


build_arg_parser = _build_cli_parser
TrainConfig = WhisperTrainingConfig
prepare_filtered_splits = validate_training_records
run_finetune = run_vietnamese_whisper_finetuning


def export_whisper_to_ct2(
    checkpoint_dir: Path,
    output_dir: Path,
    *,
    allow_model_download: bool = False,
    workspace_root: Path = DEFAULT_WORKSPACE_ROOT,
    **kwargs: Any,
) -> Any:
    """Exports a fine-tuned Whisper checkpoint to CTranslate2, forwarding `allow_model_download` (`BE-STD-10`)."""
    ws_resolved = Path(workspace_root).resolve()
    _validate_checkpoint_output_dir(output_dir, ws_resolved)
    resolved_ckpt = _ensure_path_inside_workspace(
        checkpoint_dir if Path(checkpoint_dir).is_absolute() else (ws_resolved / checkpoint_dir),
        ws_resolved,
        "CHECKPOINT_DIR",
    )
    if not allow_model_download and not resolved_ckpt.is_dir():
        raise FileNotFoundError(
            f"LOCAL_CHECKPOINT_NOT_FOUND: `{checkpoint_dir}` does not exist locally and `allow_model_download=False`."
        )
    from .export_ct2_pinned import export_whisper_to_ct2_pinned

    return export_whisper_to_ct2_pinned(
        resolved_ckpt,
        Path(output_dir),
        workspace_root=ws_resolved,
        **kwargs,
    )


def resolve_training_config_from_cli(
    argv: Sequence[str] | None = None,
    *,
    workspace_root: Path = DEFAULT_WORKSPACE_ROOT,
) -> tuple[WhisperTrainingConfig, dict[str, Any]]:
    effective_argv = list(sys.argv[1:] if argv is None else argv)
    args = _build_cli_parser().parse_args(effective_argv)

    ws_resolved = Path(workspace_root).resolve()
    merged_values: dict[str, Any] = asdict(WhisperTrainingConfig())
    recipe_rel: str | None = None
    recipe_sha256: str | None = None
    recipe_keys: list[str] = []

    if args.recipe is not None:
        recipe_dict, recipe_rel, recipe_sha256 = _load_and_validate_recipe_json(
            Path(args.recipe),
            workspace_root=ws_resolved,
        )
        merged_values.update(recipe_dict)
        recipe_keys = sorted(recipe_dict.keys())

    explicit_cli_overrides: list[str] = []
    for cli_attr, field_name in _CLI_TO_CONFIG_FIELD:
        cli_val = getattr(args, cli_attr)
        if cli_val is not None:
            merged_values[field_name] = cli_val
            explicit_cli_overrides.append(field_name)

    config = WhisperTrainingConfig(**merged_values)
    _validate_checkpoint_output_dir(config.output_dir, ws_resolved)
    _validate_base_model_spec(config.base_model_name_or_path, ws_resolved)
    if args.export_ct2_dir is not None:
        _validate_checkpoint_output_dir(args.export_ct2_dir, ws_resolved)

    collator_class = collator_class_name_for_config(config)
    cli_invocation: dict[str, Any] = {
        "argv": effective_argv,
        "manifestPath": args.manifest,
        "exportCt2Dir": args.export_ct2_dir,
        "allowModelDownload": bool(config.allow_model_download),
        "recipePath": recipe_rel,
        "recipeSha256": recipe_sha256,
        "recipeKeys": recipe_keys,
        "explicitCliOverrides": sorted(explicit_cli_overrides),
        "preserveClosingTimestamps": bool(config.preserve_closing_timestamps),
        "collatorClass": collator_class,
    }
    return config, cli_invocation


def main(argv: Sequence[str] | None = None) -> int:
    ensure_default_workspace_hf_env()
    cfg, cli_invocation = resolve_training_config_from_cli(argv, workspace_root=DEFAULT_WORKSPACE_ROOT)
    manifest_arg = cli_invocation.get("manifestPath")
    if not manifest_arg:
        _build_cli_parser().error("the following arguments are required: --manifest")
    result = train_from_manifest_file(
        Path(str(manifest_arg)),
        cfg,
        workspace_root=DEFAULT_WORKSPACE_ROOT,
        cli_invocation=cli_invocation,
    )
    export_ct2_dir = cli_invocation.get("exportCt2Dir")
    if export_ct2_dir:
        export_whisper_to_ct2(
            result.checkpoint_dir,
            Path(str(export_ct2_dir)),
            allow_model_download=bool(cfg.allow_model_download),
            workspace_root=DEFAULT_WORKSPACE_ROOT,
        )
    print(
        json.dumps(
            {
                "checkpointDir": str(result.checkpoint_dir),
                "preserveClosingTimestamps": bool(cfg.preserve_closing_timestamps),
                "collatorClass": collator_class_name_for_config(cfg),
                "stepsCompleted": result.steps_completed,
                "stepLosses": list(result.step_losses),
                "devBefore": asdict(result.dev_before) if result.dev_before else None,
                "devAfter": asdict(result.dev_after) if result.dev_after else None,
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
