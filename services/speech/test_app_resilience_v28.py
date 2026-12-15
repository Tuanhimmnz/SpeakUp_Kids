"""Deterministic unit tests for Wave 7 (v2.8.0) Track A rolling /ready pronTelemetry & thread-safe resilience."""

from __future__ import annotations

import hashlib
import io
import os
import sys
import threading
import unittest
import wave
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient

SPEECH_DIR = Path(__file__).resolve().parent
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

import app as speech_app_mod
from app import PRON_TELEMETRY_WINDOW_MAX, PronunciationTelemetryRing
from engine import ModelBusyError
from pron.scorer import DEFAULT_PRON_MODEL_ID, PronunciationThresholds

RATE = 16000
REPO_ROOT = SPEECH_DIR.parent.parent


def _make_wav16k_bytes(seconds: float = 0.6) -> bytes:
    t = np.arange(int(seconds * RATE), dtype=np.float64) / float(RATE)
    pcm16 = (np.sin(2.0 * np.pi * 220.0 * t) * 7000.0).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(RATE)
        wf.writeframes(pcm16.tobytes())
    return buf.getvalue()


class _ControlledLatencyScorer:
    def __init__(self, latencies_ms: list[float]) -> None:
        self._latencies = list(latencies_ms)
        self._idx = 0
        self.model_id = "hermetic-pron-v28"
        self.thresholds = PronunciationThresholds(calibrated=True)

    def _next_latency(self) -> float:
        val = self._latencies[min(self._idx, len(self._latencies) - 1)]
        self._idx += 1
        return val

    def score_payload(self, _payload: bytes, target_text: str, learner_profile: str = "NORTH_STANDARD") -> dict:
        return {
            "targetText": target_text,
            "learnerProfile": learner_profile,
            "overallVerdict": "CORRECT",
            "coachingHint": "Con đọc rất rõ ràng!",
            "syllables": [
                {
                    "text": target_text,
                    "initial": {"expected": "l", "heard": "l", "gop": -0.05, "margin": 2.4, "ok": True},
                    "rime": {"expected": "a", "heard": "a", "gop": -0.04, "margin": 2.6, "ok": True},
                    "tone": {"expected": "sắc", "heard": "sắc", "gop": -0.03, "margin": 2.8, "ok": True},
                    "verdict": "CORRECT",
                    "hint": "Con đọc tốt lắm!",
                }
            ],
            "audioQuality": {"durationSeconds": 0.6, "rms": 0.15, "clippingRatio": 0.0},
            "latencyMs": self._next_latency(),
            "modelId": self.model_id,
            "calibrated": True,
        }

    def score_quick_payload(
        self,
        _payload: bytes,
        target_text: str | None,
        candidates: list[str] | None,
        learner_profile: str = "NORTH_STANDARD",
        _max_dur: float = 1.5,
    ) -> dict:
        chosen = target_text or (candidates[0] if candidates else "lá")
        base = self.score_payload(_payload, chosen, learner_profile)
        return {
            "matchedText": chosen,
            "matchedIndex": 0,
            "targetText": chosen,
            "verdict": "CORRECT",
            "syllables": base["syllables"],
            "coachingHint": base["coachingHint"],
            "audioQuality": base["audioQuality"],
            "latencyMs": base["latencyMs"],
            "modelId": self.model_id,
            "calibrated": True,
        }


class AppResilienceV28Tests(unittest.TestCase):
    # 1. Bounded maxlen=128 ring buffer P50/P95 accuracy & multi-threaded lock safety
    def test_pron_telemetry_ring_bounded_128_percentiles_and_thread_safety(self) -> None:
        ring = PronunciationTelemetryRing(maxlen=PRON_TELEMETRY_WINDOW_MAX)
        empty = ring.snapshot()
        self.assertEqual(
            empty,
            {
                "scoredCount": 0,
                "modelBusyCount": 0,
                "windowSize": 0,
                "windowMax": 128,
                "latencyP50Ms": 0.0,
                "latencyP95Ms": 0.0,
            },
        )

        # Record 200 sequential samples (1.0 .. 200.0): window retains latest 128 samples [73.0 .. 200.0]
        for i in range(1, 201):
            ring.record_scored(float(i))
        snap = ring.snapshot()
        self.assertEqual(snap["scoredCount"], 200)
        self.assertEqual(snap["windowSize"], 128)
        self.assertEqual(snap["windowMax"], 128)
        # On [73 .. 200] (128 items): P50 = 73 + 0.50 * 127 = 136.5; P95 = 73 + 0.95 * 127 = 193.65
        self.assertAlmostEqual(snap["latencyP50Ms"], 136.5, places=2)
        self.assertAlmostEqual(snap["latencyP95Ms"], 193.65, places=2)

        # NaN / negative inputs sanitize safely to 0.0 without corrupting percentiles
        nan_ring = PronunciationTelemetryRing(maxlen=8)
        nan_ring.record_scored(float("nan"))
        nan_ring.record_scored(-12.5)
        self.assertEqual(nan_ring.snapshot()["latencyP50Ms"], 0.0)
        self.assertEqual(nan_ring.snapshot()["latencyP95Ms"], 0.0)

        # Multi-threaded stress test (8 worker threads)
        errors: list[Exception] = []

        def worker(tid: int) -> None:
            try:
                for step in range(50):
                    ring.record_scored(10.0 + float((tid * 7 + step) % 40))
                    if step % 5 == 0:
                        ring.record_model_busy()
                    if step % 3 == 0:
                        s = ring.snapshot()
                        assert s["windowSize"] <= 128
                        assert s["latencyP95Ms"] >= s["latencyP50Ms"]
            except Exception as exc:  # pragma: no cover
                errors.append(exc)

        threads = [threading.Thread(target=worker, args=(t,)) for t in range(8)]
        for th in threads:
            th.start()
        for th in threads:
            th.join()

        self.assertEqual(errors, [])
        after = ring.snapshot()
        self.assertEqual(after["scoredCount"], 200 + 8 * 50)
        self.assertEqual(after["modelBusyCount"], 8 * 10)
        self.assertEqual(after["windowSize"], 128)

    # 2. GET /ready backward compatibility & live /pronunciation/{score,quick} + MODEL_BUSY telemetry
    def test_ready_exposes_additive_pron_telemetry_across_score_quick_and_model_busy(self) -> None:
        app = speech_app_mod.app
        client = TestClient(app)
        wav_payload = _make_wav16k_bytes(0.6)

        prev_engine = getattr(app.state, "engine", None)
        prev_scorer = getattr(app.state, "pron_scorer", None)
        prev_cache = getattr(app.state, "ready_verified_cache", None)
        prev_not_ready = getattr(app.state, "not_ready_code", None)
        prev_inflight_pron = getattr(app.state, "in_flight_pronunciations", 0)
        prev_tel = getattr(app.state, "pron_telemetry", None)

        try:
            # 1. 503 not-ready response remains exact 2-key envelope {"status": "not-ready", "code": ...}
            app.state.engine = None
            app.state.not_ready_code = "MODEL_ARTIFACTS_INCOMPLETE"
            r_503 = client.get("/ready")
            self.assertEqual(r_503.status_code, 503)
            self.assertEqual(r_503.json(), {"status": "not-ready", "code": "MODEL_ARTIFACTS_INCOMPLETE"})

            # 2. 200 ready response preserves all existing keys and attaches pronTelemetry
            stub_engine = SimpleNamespace(
                provider="faster-whisper",
                name="tiny",
                revision="d90ca5fe260221311c53c58e660288d3deb8d356",
                preprocessing_version="decode-mono16k-quality-v2",
                warmup_ms=8.5,
                verify_local_ready=lambda: None,
            )
            controlled_scorer = _ControlledLatencyScorer([12.0, 18.0, 24.0, 40.0, 90.0])
            app.state.engine = stub_engine
            app.state.ready_verified_cache = None
            app.state.pron_scorer = controlled_scorer
            app.state.in_flight_pronunciations = 0
            app.state.pron_telemetry = PronunciationTelemetryRing(maxlen=128)

            r0 = client.get("/ready")
            self.assertEqual(r0.status_code, 200)
            b0 = r0.json()
            self.assertEqual(b0["status"], "ready")
            self.assertTrue(b0["pronReady"])
            self.assertEqual(b0["pronModel"], "hermetic-pron-v28")
            self.assertTrue(b0["pronCalibrated"])
            self.assertEqual(
                b0["pronTelemetry"],
                {
                    "scoredCount": 0,
                    "modelBusyCount": 0,
                    "windowSize": 0,
                    "windowMax": 128,
                    "latencyP50Ms": 0.0,
                    "latencyP95Ms": 0.0,
                },
            )

            # 3. 3x /pronunciation/score + 2x /pronunciation/quick -> scoredCount == 5, P50=24.0, P95=80.0
            for _ in range(3):
                rs = client.post(
                    "/pronunciation/score",
                    data={"target_text": "lá"},
                    files={"file": ("clip.wav", wav_payload, "audio/wav")},
                )
                self.assertEqual(rs.status_code, 200)
            for _ in range(2):
                rq = client.post(
                    "/pronunciation/quick",
                    data={"target_text": "lá", "candidates": '["lá","ná"]'},
                    files={"file": ("clip.wav", wav_payload, "audio/wav")},
                )
                self.assertEqual(rq.status_code, 200)

            tel_after_5 = client.get("/ready").json()["pronTelemetry"]
            self.assertEqual(tel_after_5["scoredCount"], 5)
            self.assertEqual(tel_after_5["modelBusyCount"], 0)
            self.assertEqual(tel_after_5["windowSize"], 5)
            self.assertAlmostEqual(tel_after_5["latencyP50Ms"], 24.0, places=2)
            self.assertAlmostEqual(tel_after_5["latencyP95Ms"], 80.0, places=2)

            # 4. Pre-multipart backpressure (in_flight_pronunciations >= max_pron) increments modelBusyCount
            with patch.dict(os.environ, {"SPEECH_MAX_INFLIGHT_PRON": "2"}, clear=False):
                app.state.in_flight_pronunciations = 2
                try:
                    r_busy1 = client.post(
                        "/pronunciation/quick",
                        data={"target_text": "lá"},
                        files={"file": ("clip.wav", wav_payload, "audio/wav")},
                    )
                finally:
                    app.state.in_flight_pronunciations = 0
            self.assertEqual(r_busy1.status_code, 503)
            self.assertEqual(r_busy1.json()["code"], "MODEL_BUSY")

            # 5. Whisper fallback ModelBusyError also increments modelBusyCount
            busy_engine = SimpleNamespace(
                provider="faster-whisper",
                name="tiny",
                revision="d90ca5fe260221311c53c58e660288d3deb8d356",
                preprocessing_version="decode-mono16k-quality-v2",
                warmup_ms=8.5,
                verify_local_ready=lambda: None,
                transcribe=lambda _payload: (_ for _ in ()).throw(ModelBusyError()),
            )
            app.state.engine = busy_engine
            app.state.ready_verified_cache = None
            with patch.dict(os.environ, {"SPEECH_FALLBACK_WHISPER": "1"}, clear=False):
                r_busy2 = client.post(
                    "/pronunciation/score",
                    data={"target_text": "lá"},
                    files={"file": ("clip.wav", wav_payload, "audio/wav")},
                )
            self.assertEqual(r_busy2.status_code, 503)
            self.assertEqual(r_busy2.json()["code"], "MODEL_BUSY")

            tel_final = client.get("/ready").json()["pronTelemetry"]
            self.assertEqual(tel_final["scoredCount"], 5)
            self.assertEqual(tel_final["modelBusyCount"], 2)
        finally:
            app.state.engine = prev_engine
            app.state.pron_scorer = prev_scorer
            app.state.ready_verified_cache = prev_cache
            app.state.not_ready_code = prev_not_ready
            app.state.in_flight_pronunciations = prev_inflight_pron
            app.state.pron_telemetry = (
                prev_tel
                if isinstance(prev_tel, PronunciationTelemetryRing)
                else PronunciationTelemetryRing(maxlen=128)
            )

    # 3. Zero PyTorch imports & calibration.json SHA-256 invariance
    def test_zero_torch_runtime_imports_and_calibration_sha256_invariance(self) -> None:
        self.assertNotIn("torch", sys.modules)
        self.assertFalse(hasattr(speech_app_mod, "torch"))
        calib_path = REPO_ROOT / ".cache" / "models" / DEFAULT_PRON_MODEL_ID / "calibration.json"
        if calib_path.is_file():
            calib_sha = hashlib.sha256(calib_path.read_bytes()).hexdigest()
            self.assertEqual(calib_sha, "30e483c236ffbb560a91f5c4904a43dadbcbc02eb3f6e506af046cbadb89ae1e")


if __name__ == "__main__":
    unittest.main()
