"""Local CPU ONNX Runtime generator for pinned Qwen2.5-0.5B-Instruct (offline-first).

Hard invariants:
- No cloud APIs, no torch/transformers dependencies (uses onnxruntime + tokenizers + numpy + huggingface_hub only).
- Offline by default (local_files_only=True unless AI_ALLOW_MODEL_DOWNLOAD == "1").
- Verifies pinned model revision and artifact hashes (onnx/model_quantized.onnx SHA-256 and tokenizer.json)
  BEFORE constructing onnxruntime.InferenceSession.
- Never crashes service startup or /health when offline weights are absent or disabled; callers degrade
  cleanly to deterministic templates.
"""

from __future__ import annotations

import hashlib
import os
import threading
import time
import unicodedata
from pathlib import Path
from typing import Any, Callable

import numpy as np

QWEN_MODEL_ID = "onnx-community/Qwen2.5-0.5B-Instruct"
QWEN_REVISION = "22942cb7d7ba4cc81bb4673549ca4d4614469b5e"
QWEN_ONNX_SHA256 = "41834041ab1b29eff9fc592f1a29a1844133aea35832ea9fa91682be13016100"
QWEN_TOKENIZER_SHA256 = "a8506e7111b80c6d8635951a02eab0f4e1a8e4e5772da83846579e97b16f61bf"

ONNX_MODEL_REL_PATH = "onnx/model_quantized.onnx"
TOKENIZER_REL_PATH = "tokenizer.json"

DEFAULT_EOS_TOKEN_IDS = frozenset({151645, 151643})
def _resolve_repo_root() -> Path:
    """Repo root in a checkout (services/ai/onnx_llm.py); falls back to /app inside the Docker image."""
    here = Path(__file__).resolve()
    return here.parents[2] if len(here.parents) > 2 else here.parent


REPO_ROOT = _resolve_repo_root()


class LlmUnavailableError(RuntimeError):
    """Raised when local ONNX model artifacts are missing or disabled."""

    def __init__(self, code: str = "LLM_UNAVAILABLE"):
        super().__init__(code)
        self.code = code


class LlmIntegrityError(RuntimeError):
    """Raised when a local artifact fails pinned hash verification."""

    def __init__(self, code: str = "LLM_HASH_MISMATCH"):
        super().__init__(code)
        self.code = code


def is_llm_enabled(env: dict[str, str] | os._Environ[str] | None = None) -> bool:
    source = os.environ if env is None else env
    raw = source.get("AI_LLM_ENABLED")
    if raw is None or not raw.strip():
        return True
    return raw.strip().lower() not in {"0", "false", "no", "off"}


def _default_cache_dir() -> Path:
    env_cache = os.getenv("AI_MODEL_CACHE_DIR", "").strip()
    if env_cache:
        return Path(env_cache)
    return REPO_ROOT / ".cache" / "models"


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def _sha1_file(path: Path) -> str:
    digest = hashlib.sha1()
    with path.open("rb") as handle:
        while chunk := handle.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def _git_blob_sha1_file(path: Path) -> str:
    size = path.stat().st_size
    digest = hashlib.sha1()
    digest.update(f"blob {size}\0".encode("ascii"))
    with path.open("rb") as handle:
        while chunk := handle.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def verify_pinned_file_hash(path: Path, expected_hash: str, label: str) -> str:
    """Verify file integrity against a pinned 64-hex SHA-256 or 40-hex HF git blob SHA-1."""
    if not path.is_file():
        raise LlmUnavailableError(f"LLM_MISSING_{label}")
    expected = expected_hash.strip().lower()
    if len(expected) == 64:
        actual = _sha256_file(path)
        if actual != expected:
            raise LlmIntegrityError(f"LLM_SHA256_MISMATCH_{label}")
        return actual
    if len(expected) == 40:
        actual_git = _git_blob_sha1_file(path)
        actual_raw = _sha1_file(path)
        if expected not in {actual_git, actual_raw}:
            raise LlmIntegrityError(f"LLM_HASH_MISMATCH_{label}")
        return actual_git
    raise LlmIntegrityError(f"LLM_INVALID_PINNED_HASH_{label}")


def verify_model_snapshot(
    snapshot_dir: Path,
    *,
    onnx_sha256: str = QWEN_ONNX_SHA256,
    tokenizer_sha256: str = QWEN_TOKENIZER_SHA256,
) -> tuple[Path, Path]:
    """Verify required ONNX and tokenizer files inside a resolved snapshot directory."""
    onnx_path = snapshot_dir / ONNX_MODEL_REL_PATH
    tokenizer_path = snapshot_dir / TOKENIZER_REL_PATH
    verify_pinned_file_hash(onnx_path, onnx_sha256, "ONNX")
    verify_pinned_file_hash(tokenizer_path, tokenizer_sha256, "TOKENIZER")
    return onnx_path, tokenizer_path


def _direct_hf_snapshot_dir(cache_dir: Path, model_id: str, revision: str) -> Path | None:
    repo_slug = f"models--{model_id.replace('/', '--')}"
    candidates = (
        cache_dir / repo_slug / "snapshots" / revision,
        cache_dir / "snapshots" / revision,
    )
    for candidate in candidates:
        if (candidate / ONNX_MODEL_REL_PATH).is_file() and (candidate / TOKENIZER_REL_PATH).is_file():
            return candidate
    return None


def resolve_local_snapshot_dir(
    *,
    model_id: str = QWEN_MODEL_ID,
    revision: str = QWEN_REVISION,
    local_dir: str | Path | None = None,
    cache_dir: str | Path | None = None,
    allow_download: bool | None = None,
) -> Path:
    """Resolve the model snapshot directory offline-first without touching network unless explicitly enabled."""
    explicit_local = str(local_dir).strip() if local_dir is not None else os.getenv("AI_LLM_LOCAL_DIR", "").strip()
    if explicit_local:
        explicit_path = Path(explicit_local)
        if explicit_path.is_dir():
            return explicit_path
        raise LlmUnavailableError("LLM_LOCAL_DIR_NOT_FOUND")

    resolved_cache = Path(cache_dir) if cache_dir is not None else _default_cache_dir()
    direct = _direct_hf_snapshot_dir(resolved_cache, model_id, revision)
    if direct is not None:
        return direct

    if allow_download is None:
        allow_download = (
            os.getenv("AI_ALLOW_MODEL_DOWNLOAD", "").strip() == "1"
            or os.getenv("ALLOW_MODEL_DOWNLOAD", "").strip() == "1"
        )

    try:
        from huggingface_hub import snapshot_download
    except Exception as error:
        raise LlmUnavailableError("LLM_HF_HUB_MISSING") from error

    try:
        snapshot_path = snapshot_download(
            repo_id=model_id,
            revision=revision,
            cache_dir=str(resolved_cache),
            local_files_only=not allow_download,
            allow_patterns=[
                ONNX_MODEL_REL_PATH,
                TOKENIZER_REL_PATH,
                "config.json",
                "generation_config.json",
                "tokenizer_config.json",
            ],
        )
        return Path(snapshot_path)
    except Exception as error:
        raise LlmUnavailableError("LLM_SNAPSHOT_NOT_FOUND_OFFLINE") from error


def _strip_chatml_control_tokens(text: str) -> str:
    cleaned = unicodedata.normalize("NFC", text).replace("\x00", "")
    for token in ("<|im_start|>", "<|im_end|>", "<|endoftext|>"):
        cleaned = cleaned.replace(token, " ")
    return " ".join(cleaned.split()).strip()


def format_chatml_prompt(system_prompt: str, user_prompt: str) -> str:
    sys_clean = _strip_chatml_control_tokens(system_prompt)
    user_clean = _strip_chatml_control_tokens(user_prompt)
    return (
        f"<|im_start|>system\n{sys_clean}<|im_end|>\n"
        f"<|im_start|>user\n{user_clean}<|im_end|>\n"
        "<|im_start|>assistant\n"
    )


def _np_dtype_from_ort_type(ort_type: str) -> Any:
    lowered = (ort_type or "").lower()
    if "float16" in lowered:
        return np.float16
    if "float" in lowered:
        return np.float32
    if "int64" in lowered:
        return np.int64
    if "int32" in lowered:
        return np.int32
    if "bool" in lowered:
        return np.bool_
    return np.float32


def _past_name_from_output_name(output_name: str, past_input_names: set[str]) -> str | None:
    if output_name in past_input_names:
        return output_name
    for prefix in ("present_key_values.", "present."):
        if output_name.startswith(prefix):
            candidate = "past_key_values." + output_name[len(prefix) :]
            if candidate in past_input_names:
                return candidate
    if output_name.startswith("present"):
        candidate = output_name.replace("present", "past", 1)
        if candidate in past_input_names:
            return candidate
    return None


class LocalQwenOnnxGenerator:
    """Thread-safe local CPU ONNX generator for Qwen2.5-0.5B-Instruct with KV cache."""

    def __init__(
        self,
        *,
        model_id: str = QWEN_MODEL_ID,
        revision: str = QWEN_REVISION,
        onnx_sha256: str = QWEN_ONNX_SHA256,
        tokenizer_sha256: str = QWEN_TOKENIZER_SHA256,
        local_dir: str | Path | None = None,
        cache_dir: str | Path | None = None,
        allow_download: bool | None = None,
        auto_load: bool = True,
        session_factory: Callable[[Path, Any], Any] | None = None,
        tokenizer_factory: Callable[[Path], Any] | None = None,
    ) -> None:
        self.model_id = model_id
        self.revision = revision
        self.onnx_sha256 = onnx_sha256
        self.tokenizer_sha256 = tokenizer_sha256
        self.local_dir = local_dir
        self.cache_dir = cache_dir
        self.allow_download = allow_download
        self._session_factory = session_factory
        self._tokenizer_factory = tokenizer_factory
        self._lock = threading.Lock()
        self._session: Any = None
        self._tokenizer: Any = None
        self.snapshot_dir: Path | None = None
        self.status_code = "NOT_INITIALIZED"
        self.last_error: str | None = None

        if auto_load:
            self.load()

    @property
    def enabled(self) -> bool:
        return is_llm_enabled()

    @property
    def available(self) -> bool:
        return self.enabled and self._session is not None and self._tokenizer is not None

    @property
    def mode(self) -> str:
        if not self.enabled:
            return "disabled"
        if self.available:
            return "onnx-kv-local"
        return "deterministic-fallback"

    def _build_session(self, onnx_path: Path) -> Any:
        import onnxruntime as ort

        cpu_threads_raw = os.getenv("AI_CPU_THREADS", "2").strip()
        try:
            cpu_threads = max(1, min(8, int(cpu_threads_raw)))
        except ValueError:
            cpu_threads = 2

        options = ort.SessionOptions()
        options.intra_op_num_threads = cpu_threads
        options.inter_op_num_threads = 1
        options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

        if self._session_factory is not None:
            return self._session_factory(onnx_path, options)
        return ort.InferenceSession(str(onnx_path), sess_options=options, providers=["CPUExecutionProvider"])

    def _load_tokenizer(self, tokenizer_path: Path) -> Any:
        if self._tokenizer_factory is not None:
            return self._tokenizer_factory(tokenizer_path)
        from tokenizers import Tokenizer

        return Tokenizer.from_file(str(tokenizer_path))

    def load(self) -> bool:
        """Attempt to resolve, verify, and load local ONNX model & tokenizer without raising on missing cache."""
        with self._lock:
            self._session = None
            self._tokenizer = None
            if not self.enabled:
                self.status_code = "DISABLED"
                self.last_error = None
                return False
            try:
                snapshot = resolve_local_snapshot_dir(
                    model_id=self.model_id,
                    revision=self.revision,
                    local_dir=self.local_dir,
                    cache_dir=self.cache_dir,
                    allow_download=self.allow_download,
                )
                onnx_path, tokenizer_path = verify_model_snapshot(
                    snapshot,
                    onnx_sha256=self.onnx_sha256,
                    tokenizer_sha256=self.tokenizer_sha256,
                )
                tokenizer = self._load_tokenizer(tokenizer_path)
                session = self._build_session(onnx_path)
                self.snapshot_dir = snapshot
                self._tokenizer = tokenizer
                self._session = session
                self.status_code = "READY"
                self.last_error = None
                return True
            except LlmUnavailableError as err:
                self.status_code = err.code
                self.last_error = err.code
                return False
            except LlmIntegrityError as err:
                self.status_code = err.code
                self.last_error = err.code
                return False
            except Exception as err:
                self.status_code = "LLM_LOAD_ERROR"
                self.last_error = type(err).__name__
                return False

    def health_info(self) -> dict[str, Any]:
        return {
            "llmEnabled": self.enabled,
            "llmAvailable": self.available,
            "llmModelId": self.model_id,
            "llmRevision": self.revision,
            "llmMode": self.mode,
            "llmStatusCode": self.status_code,
            "deterministicFallbackReady": True,
        }

    def generate(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        max_new_tokens: int = 96,
        seed: int = 42,
        timeout_sec: float | None = None,
    ) -> str | None:
        """Run greedy autoregressive KV-cache generation; returns NFC text or None if unavailable/error."""
        del seed  # Greedy decoding is deterministic regardless of seed.
        if not self.available:
            return None

        lock_timeout_raw = os.getenv("AI_LLM_LOCK_TIMEOUT_SEC", "4.0").strip()
        try:
            lock_timeout = max(0.1, float(lock_timeout_raw))
        except ValueError:
            lock_timeout = 4.0
        if timeout_sec is not None:
            lock_timeout = min(lock_timeout, max(0.1, float(timeout_sec) * 0.5))

        acquire_started = time.perf_counter()
        if not self._lock.acquire(timeout=lock_timeout):
            return None

        try:
            session = self._session
            tokenizer = self._tokenizer
            if session is None or tokenizer is None:
                return None

            prompt = format_chatml_prompt(system_prompt, user_prompt)
            encoded = tokenizer.encode(prompt)
            prompt_ids = list(getattr(encoded, "ids", encoded))
            if not prompt_ids:
                return None
            if len(prompt_ids) > 1024:
                sys_clean = _strip_chatml_control_tokens(system_prompt)
                user_clean = _strip_chatml_control_tokens(user_prompt)
                sys_enc = tokenizer.encode(f"<|im_start|>system\n{sys_clean}<|im_end|>\n<|im_start|>user\n")
                usr_enc = tokenizer.encode(user_clean)
                suf_enc = tokenizer.encode("<|im_end|>\n<|im_start|>assistant\n")
                sys_ids = list(getattr(sys_enc, "ids", sys_enc))
                usr_ids = list(getattr(usr_enc, "ids", usr_enc))
                suf_ids = list(getattr(suf_enc, "ids", suf_enc))
                if len(sys_ids) + len(suf_ids) < 1024:
                    keep_usr = 1024 - len(sys_ids) - len(suf_ids)
                    prompt_ids = sys_ids + usr_ids[-keep_usr:] + suf_ids
                else:
                    keep_sys = max(0, 1024 - len(suf_ids))
                    prompt_ids = (sys_ids[:keep_sys] + suf_ids)[-1024:]

            stop_ids = set(DEFAULT_EOS_TOKEN_IDS)
            for special_tok in ("<|im_end|>", "<|endoftext|>"):
                tok_id = tokenizer.token_to_id(special_tok)
                if isinstance(tok_id, int):
                    stop_ids.add(tok_id)

            input_meta = list(session.get_inputs())
            output_meta = list(session.get_outputs())
            input_names = {inp.name for inp in input_meta}
            input_type_by_name = {inp.name: inp.type for inp in input_meta}
            output_names = [out.name for out in output_meta]

            logits_idx = 0
            for idx, out in enumerate(output_meta):
                if out.name == "logits":
                    logits_idx = idx
                    break

            past_kv: dict[str, np.ndarray] = {}
            past_to_output_idx: dict[str, int] = {}
            for inp in input_meta:
                if inp.name.startswith("past_key_values.") or inp.name.startswith("past_"):
                    shape = getattr(inp, "shape", None) or []
                    num_heads = shape[1] if len(shape) >= 2 and isinstance(shape[1], int) and shape[1] > 0 else 2
                    head_dim = shape[3] if len(shape) >= 4 and isinstance(shape[3], int) and shape[3] > 0 else 64
                    dtype = _np_dtype_from_ort_type(inp.type)
                    past_kv[inp.name] = np.zeros((1, num_heads, 0, head_dim), dtype=dtype)

            past_input_names = set(past_kv.keys())
            for out_idx, out in enumerate(output_meta):
                mapped_past = _past_name_from_output_name(out.name, past_input_names)
                if mapped_past is not None:
                    past_to_output_idx[mapped_past] = out_idx

            clamped_max_tokens = max(1, min(256, int(max_new_tokens)))
            budget = timeout_sec
            if budget is None:
                budget_raw = os.getenv("AI_LLM_GENERATE_TIMEOUT_SEC", "4.0").strip()
                try:
                    budget = max(0.2, float(budget_raw))
                except ValueError:
                    budget = 4.0

            cur_ids = np.array([prompt_ids], dtype=np.int64)
            total_len = len(prompt_ids)
            past_len = 0
            generated_ids: list[int] = []
            started = acquire_started

            for step in range(clamped_max_tokens):
                if (time.perf_counter() - started) >= budget:
                    break

                feeds: dict[str, Any] = {}
                if "input_ids" in input_names:
                    id_dtype = _np_dtype_from_ort_type(input_type_by_name["input_ids"])
                    feeds["input_ids"] = cur_ids.astype(id_dtype) if cur_ids.dtype != id_dtype else cur_ids
                if "attention_mask" in input_names:
                    mask_dtype = _np_dtype_from_ort_type(input_type_by_name["attention_mask"])
                    feeds["attention_mask"] = np.ones((1, total_len), dtype=mask_dtype)
                if "position_ids" in input_names:
                    pos_dtype = _np_dtype_from_ort_type(input_type_by_name["position_ids"])
                    cur_seq_len = int(cur_ids.shape[1])
                    if past_len == 0:
                        feeds["position_ids"] = np.arange(0, cur_seq_len, dtype=pos_dtype).reshape(1, cur_seq_len)
                    else:
                        feeds["position_ids"] = np.array([[past_len]], dtype=pos_dtype)
                for past_name, past_tensor in past_kv.items():
                    feeds[past_name] = past_tensor

                outputs = session.run(output_names, feeds)
                logits = np.asarray(outputs[logits_idx])
                next_token_id = int(np.argmax(logits[0, -1, :]))
                if next_token_id in stop_ids:
                    break
                generated_ids.append(next_token_id)

                if past_to_output_idx:
                    for past_name, out_idx in past_to_output_idx.items():
                        present_tensor = np.asarray(outputs[out_idx])
                        expected_dtype = _np_dtype_from_ort_type(input_type_by_name[past_name])
                        if present_tensor.dtype != expected_dtype:
                            present_tensor = present_tensor.astype(expected_dtype)
                        past_kv[past_name] = present_tensor
                    past_len = total_len
                    total_len += 1
                    cur_ids = np.array([[next_token_id]], dtype=np.int64)
                else:
                    total_len += 1
                    cur_ids = np.array([prompt_ids + generated_ids], dtype=np.int64)

            if not generated_ids:
                return None
            decoded = tokenizer.decode(generated_ids, skip_special_tokens=True)
            if not isinstance(decoded, str):
                return None
            cleaned = decoded.split("<|im_end|>")[0].split("<|endoftext|>")[0]
            cleaned = unicodedata.normalize("NFC", cleaned).strip()
            return cleaned or None
        except Exception:
            return None
        finally:
            self._lock.release()
