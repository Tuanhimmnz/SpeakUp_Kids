import hashlib
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "services" / "speech"))
from engine import SpeechEngine

fixture = root / ".cache" / "fixtures" / "jfk.wav"
payload = fixture.read_bytes()
results = []
for model in ("tiny", "base"):
    print("Loading CPU int8 configuration " + model, flush=True)
    engine = SpeechEngine(name=model, cache=str(root / ".cache" / "models"), language="en")
    warmup = engine.transcribe(payload)
    runs = [engine.transcribe(payload) for iteration in range(3)]
    results.append({"configuration": {"model": model, "device": "cpu", "computeType": "int8", "language": "en", "cpuThreads": 4}, "loadMs": engine.load_ms, "warmupMs": warmup["latencyMs"], "runs": runs})
    print("Completed " + model, flush=True)
report = {"purpose": "REAL_MODEL_ENGLISH_SMOKE_NOT_VIETNAMESE_CHILD_BENCHMARK", "fixtureSha256": hashlib.sha256(payload).hexdigest(), "models": results, "sampleCount": 1, "hasHumanGoldLabels": False, "wer": None, "cer": None, "limits": ["one upstream demo sample", "not Vietnamese", "not child speech", "not clinical accuracy", "three warm repetitions not load-test P95"]}
(root / "docs" / "evidence" / "asr-smoke.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print("Saved actual measurements; no accuracy claim", flush=True)
