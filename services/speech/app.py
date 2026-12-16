import asyncio
from collections import deque
import functools
import json
import math
import os
import re
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.datastructures import UploadFile as StarletteUploadFile
from starlette.exceptions import HTTPException as StarletteHTTPException
from uuid import UUID, uuid4

from audio import MAX_PAYLOAD_BYTES, InvalidAudioError, decode_audio
from engine import (
    ModelBusyError,
    ModelUnavailableError,
    SpeechConfigError,
    SpeechEngine,
    SpeechPolicy,
    validate_contrast_candidates,
)
from pron.g2p_north import (
    LEARNER_PROFILES,
    TONE_NAMES,
    canonicalize_vietnamese_orthography,
    g2p_phrase,
    normalize_vietnamese_text,
)
from pron.scorer import DEFAULT_PRON_MODEL_ID, PronunciationScorer, SyllableScore, UnitScore

MULTIPART_OVERHEAD_BYTES = 65536
IN_MEMORY_SPOOL_BYTES = MAX_PAYLOAD_BYTES + MULTIPART_OVERHEAD_BYTES + 1024
READY_CACHE_TTL_SECONDS = 3.0
PRON_TELEMETRY_WINDOW_MAX = 128


def _linear_percentile_sorted(sorted_vals: list[float], pct: float) -> float:
    n = len(sorted_vals)
    if n == 0:
        return 0.0
    if n == 1:
        return sorted_vals[0]
    pos = (pct / 100.0) * float(n - 1)
    lo = int(pos)
    hi = min(n - 1, lo + 1)
    return sorted_vals[lo] + (pos - float(lo)) * (sorted_vals[hi] - sorted_vals[lo])


class PronunciationTelemetryRing:
    """Thread-safe bounded (maxlen=128) rolling pronunciation P50/P95 latency & MODEL_BUSY ring."""

    def __init__(self, maxlen: int = PRON_TELEMETRY_WINDOW_MAX) -> None:
        self._maxlen = max(1, int(maxlen))
        self._lock = threading.Lock()
        self._latencies_ms: deque[float] = deque(maxlen=self._maxlen)
        self._scored_count = 0
        self._model_busy_count = 0

    def record_scored(self, latency_ms: float) -> None:
        val = (
            float(latency_ms)
            if (isinstance(latency_ms, (int, float)) and not isinstance(latency_ms, bool) and math.isfinite(float(latency_ms)))
            else 0.0
        )
        val = max(0.0, val)
        with self._lock:
            self._scored_count += 1
            self._latencies_ms.append(val)

    def record_model_busy(self) -> None:
        with self._lock:
            self._model_busy_count += 1

    def snapshot(self) -> dict:
        with self._lock:
            scored = self._scored_count
            busy = self._model_busy_count
            samples = list(self._latencies_ms)
        if samples:
            samples.sort()
            p50 = round(_linear_percentile_sorted(samples, 50.0), 2)
            p95 = round(_linear_percentile_sorted(samples, 95.0), 2)
        else:
            p50 = 0.0
            p95 = 0.0
        return {
            "scoredCount": scored,
            "modelBusyCount": busy,
            "windowSize": len(samples),
            "windowMax": self._maxlen,
            "latencyP50Ms": p50,
            "latencyP95Ms": p95,
        }


def _get_or_init_pron_telemetry(state) -> PronunciationTelemetryRing:
    ring = getattr(state, "pron_telemetry", None)
    if not isinstance(ring, PronunciationTelemetryRing):
        ring = PronunciationTelemetryRing(maxlen=PRON_TELEMETRY_WINDOW_MAX)
        if state is not None:
            state.pron_telemetry = ring
    return ring


def _extract_observed_latency_ms(res: object, started_perf: float) -> float:
    elapsed_ms = max(0.0, (time.perf_counter() - started_perf) * 1000.0)
    if isinstance(res, dict):
        raw = res.get("latencyMs")
        if (
            isinstance(raw, (int, float))
            and not isinstance(raw, bool)
            and math.isfinite(float(raw))
            and float(raw) >= 0.0
        ):
            return float(raw)
    return elapsed_ms
def _resolve_repo_root() -> Path:
    """Repo root in a checkout (services/speech/app.py); falls back to /app inside the Docker image."""
    here = Path(__file__).resolve()
    return here.parents[2] if len(here.parents) > 2 else here.parent


REPO_ROOT = _resolve_repo_root()
_SAFE_ERROR_CODE_RE = re.compile(r"^[A-Z0-9_]{2,64}$")

# Keep child audio strictly in RAM (never spool 1..4 MiB multipart uploads to /tmp disk).
if hasattr(StarletteUploadFile, "spool_max_size"):
    StarletteUploadFile.spool_max_size = IN_MEMORY_SPOOL_BYTES
if hasattr(UploadFile, "spool_max_size"):
    UploadFile.spool_max_size = IN_MEMORY_SPOOL_BYTES
try:
    from starlette.formparsers import MultiPartParser as _StarletteMultiPartParser

    for _attr in ("spool_max_size", "max_file_size", "max_part_size"):
        if hasattr(_StarletteMultiPartParser, _attr):
            setattr(_StarletteMultiPartParser, _attr, IN_MEMORY_SPOOL_BYTES)
except Exception:
    pass


def _safe_error_code(detail: object, fallback: str = "HTTP_ERROR") -> str:
    if isinstance(detail, str):
        cleaned = detail.strip()
        if _SAFE_ERROR_CODE_RE.fullmatch(cleaned):
            return cleaned
    return fallback


def _load_repo_dotenv() -> None:
    """Populate unset SPEECH_* env vars from repo-root .env when starting standalone uvicorn."""
    env_file = REPO_ROOT / ".env"
    if not env_file.is_file():
        return
    try:
        for raw_line in env_file.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            if not key.startswith("SPEECH_"):
                continue
            val = val.strip()
            if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
                val = val[1:-1]
            elif " #" in val:
                val = val[: val.index(" #")].rstrip()
            if key:
                os.environ.setdefault(key, val)
    except OSError:
        pass


def load_engine():
    """Load configuration once at startup. Failures leave the service alive but not-ready."""
    policy = SpeechPolicy.from_env()
    raw_cache = os.getenv("SPEECH_CACHE", ".cache/models")
    cache_path = Path(raw_cache)
    if not cache_path.is_absolute() and not cache_path.exists():
        repo_cache = REPO_ROOT / raw_cache
        if repo_cache.exists():
            raw_cache = str(repo_cache)
    engine = SpeechEngine(
        name=os.getenv("SPEECH_MODEL", "tiny"),
        cache=raw_cache,
        device=os.getenv("SPEECH_DEVICE", "cpu"),
        compute_type=os.getenv("SPEECH_COMPUTE_TYPE", "int8"),
        language=os.getenv("SPEECH_LANGUAGE", "vi"),
        policy=policy,
    )
    engine.verify_local_ready()
    if os.getenv("SPEECH_WARMUP", "1") == "1":
        engine.warmup()
    return engine


def load_pronunciation_scorer() -> Optional[PronunciationScorer]:
    """Load ONNX wav2vec2-vi-north-pron-v2 scorer when local ONNX artifacts exist."""
    raw_dir = os.getenv("SPEECH_PRON_MODEL_DIR", "")
    if raw_dir:
        model_dir = Path(raw_dir)
        if not model_dir.is_absolute() and not model_dir.exists():
            model_dir = REPO_ROOT / raw_dir
    else:
        raw_cache = os.getenv("SPEECH_CACHE", ".cache/models")
        cache_path = Path(raw_cache)
        if not cache_path.is_absolute() and not cache_path.exists():
            repo_cache = REPO_ROOT / raw_cache
            if repo_cache.exists():
                cache_path = repo_cache
        model_dir = cache_path / DEFAULT_PRON_MODEL_ID

    if not model_dir.is_dir():
        return None
    has_onnx = (
        (model_dir / "wav2vec2_phoneme_tone.int8.onnx").is_file()
        or (model_dir / "wav2vec2_phoneme_tone.onnx").is_file()
    ) and (model_dir / "tone_classifier.onnx").is_file()
    if not has_onnx:
        return None
    raw_max_pron = os.getenv("SPEECH_MAX_INFLIGHT_PRON", "2") or "2"
    try:
        max_pron = max(1, min(4, int(raw_max_pron)))
    except ValueError:
        max_pron = 2
    cpu_total = os.cpu_count() or 2
    default_threads = min(4, max(1, cpu_total // max_pron)) if max_pron > 1 else min(4, cpu_total)
    raw_threads = os.getenv("SPEECH_PRON_THREADS", str(default_threads)) or str(default_threads)
    threads = max(1, min(4, int(raw_threads)))
    prefer_int8 = os.getenv("SPEECH_PRON_INT8", "1") != "0"
    return PronunciationScorer.from_model_dir(
        model_dir=model_dir,
        prefer_quantized=prefer_int8,
        intra_op_threads=threads,
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.engine = None
    app.state.pron_scorer = None
    app.state.in_flight_transcriptions = 0
    app.state.in_flight_pronunciations = 0
    app.state.pron_telemetry = PronunciationTelemetryRing(maxlen=PRON_TELEMETRY_WINDOW_MAX)
    app.state.not_ready_code = "MODEL_LOADING"
    if "unittest" not in os.sys.modules and "pytest" not in os.sys.modules:
        _load_repo_dotenv()
    try:
        app.state.pron_scorer = await asyncio.to_thread(load_pronunciation_scorer)
    except Exception as error:
        app.state.pron_scorer = None
        print(f"SPEECH_PRON_NOT_READY {type(error).__name__}: {error}", flush=True)
    try:
        app.state.engine = await asyncio.to_thread(load_engine)
        app.state.not_ready_code = None
    except (ModelUnavailableError, SpeechConfigError) as error:
        app.state.not_ready_code = error.code
        print("SPEECH_NOT_READY " + error.code, flush=True)
    except Exception:
        app.state.not_ready_code = "MODEL_UNAVAILABLE"
        print("SPEECH_NOT_READY MODEL_UNAVAILABLE", flush=True)
    yield


app = FastAPI(title="SpeakUp local transcription", lifespan=lifespan)
app.state.pron_telemetry = PronunciationTelemetryRing(maxlen=PRON_TELEMETRY_WINDOW_MAX)


class _PayloadTooLargeError(Exception):
    pass


class PayloadLimitMiddleware:
    """Reject oversized requests before multipart/form-data buffering begins."""

    def __init__(self, asgi_app, max_bytes: int):
        self.asgi_app = asgi_app
        self.max_bytes = max_bytes

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            await self.asgi_app(scope, receive, send)
            return

        headers = {k.lower(): v for k, v in scope.get("headers", [])}
        try:
            cid = str(UUID(headers.get(b"x-correlation-id", b"").decode("latin-1")))
        except ValueError:
            cid = str(uuid4())

        cl_raw = headers.get(b"content-length")
        if cl_raw is not None:
            try:
                cl_val = int(cl_raw.decode("latin-1"))
            except ValueError:
                resp = JSONResponse(
                    status_code=400,
                    content={"code": "INVALID_REQUEST", "message": "INVALID_REQUEST", "correlationId": cid},
                    headers={"X-Correlation-ID": cid, "Connection": "close"},
                )
                await resp(scope, receive, send)
                return
            if cl_val < 0 or cl_val > self.max_bytes:
                resp = JSONResponse(
                    status_code=413,
                    content={"code": "PAYLOAD_TOO_LARGE", "message": "PAYLOAD_TOO_LARGE", "correlationId": cid},
                    headers={"X-Correlation-ID": cid, "Connection": "close"},
                )
                await resp(scope, receive, send)
                return

        content_type_lower = headers.get(b"content-type", b"").lower()
        is_multipart_post = (
            scope.get("method") == "POST"
            and content_type_lower.startswith(b"multipart/form-data")
        )
        req_path = scope.get("path")
        is_transcription_post = is_multipart_post and req_path in (
            "/v1/transcriptions",
            "/v1/contrast-scores",
        )
        is_pronunciation_post = is_multipart_post and req_path in (
            "/pronunciation/score",
            "/pronunciation/quick",
        )
        scope_app = scope.get("app") if (is_transcription_post or is_pronunciation_post) else None
        state = getattr(scope_app, "state", None) if scope_app is not None else None
        claimed_inflight_slot = False
        claimed_pron_slot = False

        if is_transcription_post and state is not None:
            active_engine = getattr(state, "engine", None)
            engine_lock = getattr(active_engine, "lock", None) if active_engine is not None else None
            in_flight = int(getattr(state, "in_flight_transcriptions", 0) or 0)
            is_locked = bool(engine_lock is not None and callable(getattr(engine_lock, "locked", None)) and engine_lock.locked())
            if is_locked or in_flight >= 1:
                resp = JSONResponse(
                    status_code=503,
                    content={"code": "MODEL_BUSY", "message": "MODEL_BUSY", "correlationId": cid},
                    headers={"X-Correlation-ID": cid, "Connection": "close"},
                )
                await resp(scope, receive, send)
                return
            state.in_flight_transcriptions = in_flight + 1
            claimed_inflight_slot = True

        if is_pronunciation_post and state is not None:
            raw_max_pron = os.getenv("SPEECH_MAX_INFLIGHT_PRON", "2") or "2"
            try:
                parsed_max_pron = int(raw_max_pron)
            except ValueError:
                parsed_max_pron = 2
            max_pron = max(1, min(4, parsed_max_pron))
            in_flight_pron = int(getattr(state, "in_flight_pronunciations", 0) or 0)
            whisper_fallback_busy = False
            if os.getenv("SPEECH_FALLBACK_WHISPER", "0") == "1":
                active_engine = getattr(state, "engine", None)
                engine_lock = getattr(active_engine, "lock", None) if active_engine is not None else None
                in_flight_tr = int(getattr(state, "in_flight_transcriptions", 0) or 0)
                is_locked = bool(
                    engine_lock is not None
                    and callable(getattr(engine_lock, "locked", None))
                    and engine_lock.locked()
                )
                whisper_fallback_busy = is_locked or in_flight_tr >= 1
            if in_flight_pron >= max_pron or whisper_fallback_busy:
                _get_or_init_pron_telemetry(state).record_model_busy()
                resp = JSONResponse(
                    status_code=503,
                    content={"code": "MODEL_BUSY", "message": "MODEL_BUSY", "correlationId": cid},
                    headers={"X-Correlation-ID": cid, "Connection": "close"},
                )
                await resp(scope, receive, send)
                return
            state.in_flight_pronunciations = in_flight_pron + 1
            claimed_pron_slot = True

        received_bytes = 0
        exceeded = False
        downstream_started = False

        async def limited_receive():
            nonlocal received_bytes, exceeded
            if exceeded:
                return {"type": "http.request", "body": b"", "more_body": False}
            message = await receive()
            if message.get("type") == "http.request":
                received_bytes += len(message.get("body", b""))
                if received_bytes > self.max_bytes:
                    exceeded = True
                    raise _PayloadTooLargeError()
            return message

        async def guarded_send(message):
            nonlocal downstream_started
            if exceeded:
                return
            if message.get("type") == "http.response.start":
                downstream_started = True
            await send(message)

        try:
            await self.asgi_app(scope, limited_receive, guarded_send)
        except _PayloadTooLargeError:
            exceeded = True
        finally:
            if claimed_inflight_slot and state is not None:
                cur_tr = getattr(state, "in_flight_transcriptions", None)
                state.in_flight_transcriptions = max(0, (int(cur_tr) if cur_tr is not None else 1) - 1)
            if claimed_pron_slot and state is not None:
                cur_pron = getattr(state, "in_flight_pronunciations", None)
                state.in_flight_pronunciations = max(0, (int(cur_pron) if cur_pron is not None else 1) - 1)

        if exceeded and not downstream_started:
            resp = JSONResponse(
                status_code=413,
                content={"code": "PAYLOAD_TOO_LARGE", "message": "PAYLOAD_TOO_LARGE", "correlationId": cid},
                headers={"X-Correlation-ID": cid, "Connection": "close"},
            )
            await resp(scope, receive, send)


def correlation_id(request: Request) -> str:
    existing = getattr(request.state, "correlation_id", None)
    if existing:
        return existing
    try:
        cid = str(UUID(request.headers.get("x-correlation-id", "")))
    except ValueError:
        cid = str(uuid4())
    request.state.correlation_id = cid
    return cid


@app.middleware("http")
async def attach_correlation_header(request: Request, call_next):
    cid = correlation_id(request)
    response = await call_next(request)
    response.headers["X-Correlation-ID"] = cid
    return response


app.add_middleware(PayloadLimitMiddleware, max_bytes=MAX_PAYLOAD_BYTES + MULTIPART_OVERHEAD_BYTES)


@app.exception_handler(StarletteHTTPException)
async def starlette_error_envelope(request: Request, error: StarletteHTTPException):
    detail = _safe_error_code(error.detail, "NOT_FOUND" if error.status_code == 404 else "HTTP_ERROR")
    return JSONResponse(
        status_code=error.status_code,
        content={"code": detail, "message": detail, "correlationId": correlation_id(request)},
        headers={"X-Correlation-ID": correlation_id(request)},
    )


@app.exception_handler(HTTPException)
async def error_envelope(request: Request, error: HTTPException):
    detail = _safe_error_code(error.detail, "HTTP_ERROR")
    return JSONResponse(
        status_code=error.status_code,
        content={"code": detail, "message": detail, "correlationId": correlation_id(request)},
        headers={"X-Correlation-ID": correlation_id(request)},
    )


@app.exception_handler(RequestValidationError)
async def validation_error_envelope(request: Request, _error: RequestValidationError):
    cid = correlation_id(request)
    return JSONResponse(
        status_code=400,
        content={"code": "INVALID_REQUEST", "message": "INVALID_REQUEST", "correlationId": cid},
        headers={"X-Correlation-ID": cid},
    )


@app.exception_handler(_PayloadTooLargeError)
async def payload_too_large_envelope(request: Request, _error: _PayloadTooLargeError):
    cid = correlation_id(request)
    return JSONResponse(
        status_code=413,
        content={"code": "PAYLOAD_TOO_LARGE", "message": "PAYLOAD_TOO_LARGE", "correlationId": cid},
        headers={"X-Correlation-ID": cid},
    )


@app.exception_handler(Exception)
async def unhandled_error_envelope(request: Request, _error: Exception):
    cid = correlation_id(request)
    return JSONResponse(
        status_code=500,
        content={"code": "MODEL_ERROR", "message": "MODEL_ERROR", "correlationId": cid},
        headers={"X-Correlation-ID": cid},
    )


@app.get("/health")
async def health():
    return {"status": "ok", "schemaVersion": 1}


@app.get("/ready")
def ready(request: Request):
    engine = getattr(request.app.state, "engine", None)
    if engine is None:
        code = getattr(request.app.state, "not_ready_code", None) or "MODEL_UNAVAILABLE"
        return JSONResponse(status_code=503, content={"status": "not-ready", "code": code})
    verify = getattr(engine, "verify_local_ready", None)
    if callable(verify):
        now_mono = time.monotonic()
        cached_pair = getattr(request.app.state, "ready_verified_cache", None)
        if not (isinstance(cached_pair, tuple) and len(cached_pair) == 2 and cached_pair[0] == id(engine) and cached_pair[1] > now_mono):
            try:
                verify()
                request.app.state.ready_verified_cache = (id(engine), now_mono + READY_CACHE_TTL_SECONDS)
            except (ModelUnavailableError, SpeechConfigError) as error:
                request.app.state.ready_verified_cache = None
                return JSONResponse(status_code=503, content={"status": "not-ready", "code": error.code})
            except Exception:
                request.app.state.ready_verified_cache = None
                return JSONResponse(status_code=503, content={"status": "not-ready", "code": "MODEL_UNAVAILABLE"})
    pron_scorer = getattr(request.app.state, "pron_scorer", None)
    pron_thresholds = getattr(pron_scorer, "thresholds", None) if pron_scorer is not None else None
    return {
        "status": "ready",
        "provider": engine.provider,
        "model": engine.name,
        "revision": engine.revision,
        "preprocessingVersion": engine.preprocessing_version,
        "warm": getattr(engine, "warmup_ms", None) is not None,
        "pronReady": pron_scorer is not None,
        "pronModel": getattr(pron_scorer, "model_id", None) if pron_scorer is not None else None,
        "pronCalibrated": bool(getattr(pron_thresholds, "calibrated", False)) if pron_scorer is not None else False,
        "pronTelemetry": _get_or_init_pron_telemetry(request.app.state).snapshot(),
    }


@app.post("/v1/transcriptions")
async def transcribe(request: Request, file: UploadFile = File(...)):
    try:
        content_length_raw = request.headers.get("content-length")
        if content_length_raw is not None:
            try:
                content_length = int(content_length_raw)
            except ValueError:
                raise HTTPException(400, "INVALID_REQUEST")
            if content_length < 0 or content_length > MAX_PAYLOAD_BYTES + MULTIPART_OVERHEAD_BYTES:
                raise HTTPException(413, "PAYLOAD_TOO_LARGE")
        payload = await file.read(MAX_PAYLOAD_BYTES + 1)
    finally:
        await file.close()
    if len(payload) > MAX_PAYLOAD_BYTES:
        raise HTTPException(413, "PAYLOAD_TOO_LARGE")
    engine = getattr(request.app.state, "engine", None)
    if engine is None:
        raise HTTPException(503, "MODEL_UNAVAILABLE")
    try:
        return await asyncio.to_thread(engine.transcribe, payload)
    except InvalidAudioError:
        raise HTTPException(422, "INVALID_AUDIO")
    except ModelBusyError:
        raise HTTPException(503, "MODEL_BUSY")
    except Exception:
        # Never echo native/runtime messages: they are technical failures, not child mistakes.
        raise HTTPException(500, "MODEL_ERROR")


@app.post("/v1/contrast-scores")
async def contrast_scores(
    request: Request,
    file: UploadFile = File(...),
    candidates: str = Form(...),
    fast_partial: bool = Form(False),
):
    try:
        content_length_raw = request.headers.get("content-length")
        if content_length_raw is not None:
            try:
                content_length = int(content_length_raw)
            except ValueError:
                raise HTTPException(400, "INVALID_REQUEST")
            if content_length < 0 or content_length > MAX_PAYLOAD_BYTES + MULTIPART_OVERHEAD_BYTES:
                raise HTTPException(413, "PAYLOAD_TOO_LARGE")
        payload = await file.read(MAX_PAYLOAD_BYTES + 1)
    finally:
        await file.close()
    if len(payload) > MAX_PAYLOAD_BYTES:
        raise HTTPException(413, "PAYLOAD_TOO_LARGE")
    try:
        clean_candidates = validate_contrast_candidates(candidates)
    except ValueError:
        raise HTTPException(400, "INVALID_REQUEST")
    engine = getattr(request.app.state, "engine", None)
    if engine is None:
        raise HTTPException(503, "MODEL_UNAVAILABLE")

    def _invoke_score():
        try:
            return engine.score_candidates(payload, clean_candidates, fast_partial=bool(fast_partial))
        except TypeError as err:
            if "fast_partial" in str(err) and not fast_partial:
                return engine.score_candidates(payload, clean_candidates)
            raise

    try:
        return await asyncio.to_thread(_invoke_score)
    except InvalidAudioError:
        raise HTTPException(422, "INVALID_AUDIO")
    except ModelBusyError:
        raise HTTPException(503, "MODEL_BUSY")
    except ValueError as err:
        if err.args and err.args[0] == "INVALID_CANDIDATES":
            raise HTTPException(400, "INVALID_REQUEST")
        raise HTTPException(500, "MODEL_ERROR")
    except Exception:
        # Never echo native/runtime messages: they are technical failures, not child mistakes.
        raise HTTPException(500, "MODEL_ERROR")


@functools.lru_cache(maxsize=512)
def _parse_quick_candidates_cached(raw_candidates: str) -> tuple[str, ...]:
    parsed = json.loads(raw_candidates)
    if not isinstance(parsed, list) or len(parsed) < 1 or len(parsed) > 12:
        raise ValueError("INVALID_REQUEST")
    cleaned: list[str] = []
    seen_canonical: set[str] = set()
    for item in parsed:
        if not isinstance(item, str):
            raise ValueError("INVALID_REQUEST")
        norm = normalize_vietnamese_text(item)
        if not norm or len(norm) > 120:
            raise ValueError("INVALID_REQUEST")
        if not g2p_phrase(norm):
            raise ValueError("INVALID_REQUEST")
        canon = canonicalize_vietnamese_orthography(norm)
        if canon not in seen_canonical:
            seen_canonical.add(canon)
            cleaned.append(norm)
    if not cleaned:
        raise ValueError("INVALID_REQUEST")
    return tuple(cleaned)


def _parse_quick_candidates(raw_candidates: Optional[str]) -> Optional[list[str]]:
    if raw_candidates is None or not raw_candidates.strip():
        return None
    if len(raw_candidates) > 16384:
        raise ValueError("INVALID_REQUEST")
    return list(_parse_quick_candidates_cached(raw_candidates))


_parse_quick_candidates.cache_info = _parse_quick_candidates_cached.cache_info  # type: ignore[attr-defined]
_parse_quick_candidates.cache_clear = _parse_quick_candidates_cached.cache_clear  # type: ignore[attr-defined]


def _whisper_fallback_score(
    engine,
    payload: bytes,
    target_text: str,
    learner_profile: str,
    max_duration_seconds: Optional[float] = None,
) -> dict:
    """Fallback pronunciation evaluator behind SPEECH_FALLBACK_WHISPER=1 when requested."""
    t0 = time.perf_counter()
    decoded = decode_audio(payload)
    if decoded.code == "TOO_LONG":
        raise InvalidAudioError("TOO_LONG")
    if max_duration_seconds is not None and decoded.duration > max_duration_seconds:
        raise ValueError("QUICK_AUDIO_TOO_LONG")
    # Pass pre-decoded audio directly to SpeechEngine.transcribe (avoiding double decode),
    # while falling back to raw bytes for lightweight unit-test stubs.
    if isinstance(engine, SpeechEngine):
        asr_res = engine.transcribe(decoded)
    else:
        asr_res = engine.transcribe(payload)
    heard_raw = normalize_vietnamese_text(asr_res.get("transcript") or "")
    target_syls = g2p_phrase(target_text)
    heard_syls = []
    if heard_raw:
        try:
            heard_syls = g2p_phrase(heard_raw)
        except ValueError:
            heard_syls = []

    syl_dicts: list[dict] = []
    for idx, ts in enumerate(target_syls):
        hs = heard_syls[idx] if idx < len(heard_syls) else None
        if hs is None:
            s_obj = SyllableScore(
                text=ts.text,
                initial=UnitScore(ts.initial, "∅", -3.0, -1.5, False),
                rime=UnitScore(ts.rime, "", -3.0, -1.5, False),
                tone=UnitScore(TONE_NAMES[ts.tone], "ngang", -3.0, -1.5, False),
                verdict="UNCLEAR",
                hint=f"Chưa nghe rõ tiếng '{ts.text}', con đọc lại rõ hơn nhé!",
            )
        else:
            ini_ok = hs.initial == ts.initial
            rime_ok = hs.rime == ts.rime
            tone_ok = hs.tone == ts.tone
            verdict = "CORRECT" if (ini_ok and rime_ok and tone_ok) else "CONFUSED"
            s_obj = SyllableScore(
                text=ts.text,
                initial=UnitScore(ts.initial, hs.initial, 0.0 if ini_ok else -2.0, 1.0 if ini_ok else -1.0, ini_ok),
                rime=UnitScore(ts.rime, hs.rime, 0.0 if rime_ok else -2.0, 1.0 if rime_ok else -1.0, rime_ok),
                tone=UnitScore(
                    TONE_NAMES[ts.tone],
                    TONE_NAMES[hs.tone],
                    0.0 if tone_ok else -2.0,
                    1.0 if tone_ok else -1.0,
                    tone_ok,
                ),
                verdict=verdict,
                hint="Con phát âm tốt!" if verdict == "CORRECT" else f"Nghe giống '{hs.text}', con chú ý tiếng '{ts.text}' nhé!",
            )
        syl_dicts.append(s_obj.to_dict())

    verdicts = [s["verdict"] for s in syl_dicts]
    overall = "CORRECT" if all(v == "CORRECT" for v in verdicts) else ("CONFUSED" if any(v == "CONFUSED" for v in verdicts) else "UNCLEAR")
    hint = "Tuyệt vời!" if overall == "CORRECT" else (syl_dicts[0]["hint"] if syl_dicts else "")
    return {
        "schemaVersion": 2,
        "targetText": normalize_vietnamese_text(target_text),
        "learnerProfile": learner_profile,
        "overallVerdict": overall,
        "coachingHint": hint,
        "syllables": syl_dicts,
        "audioQuality": {
            "durationSeconds": round(float(decoded.duration), 3),
            "rms": round(float(decoded.rms), 6),
            "clippingRatio": round(float(decoded.clipping_ratio), 6),
        },
        "latencyMs": round((time.perf_counter() - t0) * 1000.0, 2),
        "modelId": f"whisper-fallback:{getattr(engine, 'name', 'whisper')}",
        "calibrated": False,
    }


def _attach_audio_quality_if_missing(res: dict, payload: bytes) -> None:
    if "audioQuality" in res and isinstance(res["audioQuality"], dict):
        return
    try:
        dec = decode_audio(payload)
        res["audioQuality"] = {
            "durationSeconds": round(float(dec.duration), 3),
            "rms": round(float(dec.rms), 6),
            "clippingRatio": round(float(dec.clipping_ratio), 6),
        }
    except Exception:
        res["audioQuality"] = {
            "durationSeconds": float(res.get("durationSeconds", 0.0) or 0.0),
            "rms": 0.0,
            "clippingRatio": 0.0,
        }


async def _read_bounded_audio_upload(request: Request, file: UploadFile) -> bytes:
    try:
        content_length_raw = request.headers.get("content-length")
        if content_length_raw is not None:
            try:
                content_length = int(content_length_raw)
            except ValueError:
                raise HTTPException(400, "INVALID_REQUEST")
            if content_length < 0 or content_length > MAX_PAYLOAD_BYTES + MULTIPART_OVERHEAD_BYTES:
                raise HTTPException(413, "PAYLOAD_TOO_LARGE")
        payload = await file.read(MAX_PAYLOAD_BYTES + 1)
    finally:
        await file.close()
    if len(payload) > MAX_PAYLOAD_BYTES:
        raise HTTPException(413, "PAYLOAD_TOO_LARGE")
    return payload


@app.post("/pronunciation/score")
async def pronunciation_score(
    request: Request,
    file: UploadFile = File(...),
    target_text: str = Form(...),
    learner_profile: str = Form("NORTH_STANDARD"),
):
    payload = await _read_bounded_audio_upload(request, file)
    profile = (learner_profile or "NORTH_STANDARD").strip().upper()
    if profile not in LEARNER_PROFILES:
        raise HTTPException(400, "INVALID_REQUEST")
    norm_target = normalize_vietnamese_text(target_text)
    if not norm_target or len(norm_target) > 200:
        raise HTTPException(400, "INVALID_REQUEST")
    try:
        if not g2p_phrase(norm_target):
            raise HTTPException(400, "INVALID_REQUEST")
    except ValueError:
        raise HTTPException(400, "INVALID_REQUEST")

    use_whisper_fallback = os.getenv("SPEECH_FALLBACK_WHISPER", "0") == "1"
    pron_scorer = getattr(request.app.state, "pron_scorer", None)
    engine = getattr(request.app.state, "engine", None)

    if use_whisper_fallback and engine is not None:
        t0 = time.perf_counter()
        try:
            fb_res = await asyncio.to_thread(_whisper_fallback_score, engine, payload, norm_target, profile)
            _get_or_init_pron_telemetry(request.app.state).record_scored(
                _extract_observed_latency_ms(fb_res, t0)
            )
            return fb_res
        except InvalidAudioError as err:
            err_code = "AUDIO_TOO_LONG" if getattr(err, "code", "") == "TOO_LONG" else "INVALID_AUDIO"
            raise HTTPException(422, err_code)
        except ModelBusyError:
            _get_or_init_pron_telemetry(request.app.state).record_model_busy()
            raise HTTPException(503, "MODEL_BUSY")
        except Exception:
            raise HTTPException(500, "MODEL_ERROR")

    if pron_scorer is None:
        raise HTTPException(503, "MODEL_UNAVAILABLE")

    t0 = time.perf_counter()
    try:
        res = await asyncio.to_thread(pron_scorer.score_payload, payload, norm_target, profile)
        res["schemaVersion"] = 2
        _attach_audio_quality_if_missing(res, payload)
        _get_or_init_pron_telemetry(request.app.state).record_scored(
            _extract_observed_latency_ms(res, t0)
        )
        return res
    except InvalidAudioError as err:
        err_code = "AUDIO_TOO_LONG" if getattr(err, "code", "") == "TOO_LONG" else "INVALID_AUDIO"
        raise HTTPException(422, err_code)
    except ModelBusyError:
        _get_or_init_pron_telemetry(request.app.state).record_model_busy()
        raise HTTPException(503, "MODEL_BUSY")
    except ValueError:
        raise HTTPException(400, "INVALID_REQUEST")
    except Exception:
        raise HTTPException(500, "MODEL_ERROR")


@app.post("/pronunciation/quick")
async def pronunciation_quick(
    request: Request,
    file: UploadFile = File(...),
    candidates: Optional[str] = Form(None),
    target_text: Optional[str] = Form(None),
    learner_profile: str = Form("NORTH_STANDARD"),
    max_duration_seconds: float = Form(3.0),
):
    payload = await _read_bounded_audio_upload(request, file)
    profile = (learner_profile or "NORTH_STANDARD").strip().upper()
    if profile not in LEARNER_PROFILES:
        raise HTTPException(400, "INVALID_REQUEST")

    try:
        raw_max_dur = float(max_duration_seconds)
    except (TypeError, ValueError):
        raise HTTPException(400, "INVALID_REQUEST")
    if not math.isfinite(raw_max_dur):
        raise HTTPException(400, "INVALID_REQUEST")
    max_dur = max(0.4, min(15.0, raw_max_dur))

    try:
        cand_list = _parse_quick_candidates(candidates)
        norm_target = normalize_vietnamese_text(target_text) if target_text else None
        if norm_target:
            if len(norm_target) > 120 or not g2p_phrase(norm_target):
                raise ValueError("INVALID_REQUEST")
        if not cand_list and not norm_target:
            raise ValueError("INVALID_REQUEST")
    except ValueError:
        raise HTTPException(400, "INVALID_REQUEST")

    use_whisper_fallback = os.getenv("SPEECH_FALLBACK_WHISPER", "0") == "1"
    pron_scorer = getattr(request.app.state, "pron_scorer", None)
    engine = getattr(request.app.state, "engine", None)

    if use_whisper_fallback and engine is not None:
        t0 = time.perf_counter()
        try:
            eval_target = norm_target or (cand_list[0] if cand_list else "")
            fb = await asyncio.to_thread(
                _whisper_fallback_score,
                engine,
                payload,
                eval_target,
                profile,
                max_dur + 0.05,
            )
            _get_or_init_pron_telemetry(request.app.state).record_scored(
                _extract_observed_latency_ms(fb, t0)
            )
            first_syl = fb["syllables"][0] if fb["syllables"] else None
            return {
                "schemaVersion": 2,
                "matchedText": eval_target if fb["overallVerdict"] == "CORRECT" else None,
                "matchedIndex": 0 if fb["overallVerdict"] == "CORRECT" else -1,
                "targetText": eval_target,
                "verdict": fb["overallVerdict"],
                "syllableScore": first_syl,
                "syllables": fb["syllables"],
                "coachingHint": fb["coachingHint"],
                "audioQuality": fb["audioQuality"],
                "latencyMs": fb["latencyMs"],
                "modelId": fb["modelId"],
                "calibrated": False,
            }
        except HTTPException:
            raise
        except InvalidAudioError as err:
            err_code = "AUDIO_TOO_LONG" if getattr(err, "code", "") == "TOO_LONG" else "INVALID_AUDIO"
            raise HTTPException(422, err_code)
        except ValueError as err:
            if err.args and err.args[0] == "QUICK_AUDIO_TOO_LONG":
                raise HTTPException(422, "AUDIO_TOO_LONG")
            raise HTTPException(400, "INVALID_REQUEST")
        except ModelBusyError:
            _get_or_init_pron_telemetry(request.app.state).record_model_busy()
            raise HTTPException(503, "MODEL_BUSY")
        except Exception:
            raise HTTPException(500, "MODEL_ERROR")

    if pron_scorer is None:
        raise HTTPException(503, "MODEL_UNAVAILABLE")

    t0 = time.perf_counter()
    try:
        res = await asyncio.to_thread(
            pron_scorer.score_quick_payload,
            payload,
            norm_target,
            cand_list,
            profile,
            max_dur,
        )
        res["schemaVersion"] = 2
        res["syllableScore"] = res["syllables"][0] if res.get("syllables") else None
        _attach_audio_quality_if_missing(res, payload)
        _get_or_init_pron_telemetry(request.app.state).record_scored(
            _extract_observed_latency_ms(res, t0)
        )
        return res
    except InvalidAudioError as err:
        err_code = "AUDIO_TOO_LONG" if getattr(err, "code", "") == "TOO_LONG" else "INVALID_AUDIO"
        raise HTTPException(422, err_code)
    except ModelBusyError:
        _get_or_init_pron_telemetry(request.app.state).record_model_busy()
        raise HTTPException(503, "MODEL_BUSY")
    except ValueError as err:
        if err.args and err.args[0] == "QUICK_AUDIO_TOO_LONG":
            raise HTTPException(422, "AUDIO_TOO_LONG")
        raise HTTPException(400, "INVALID_REQUEST")
    except Exception:
        raise HTTPException(500, "MODEL_ERROR")
