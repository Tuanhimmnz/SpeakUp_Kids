"""Real-model smoke for the speech-activity gate, with an ablation against another engine dir.

Evidence class: REAL-MODEL SMOKE on synthetic signals + public-domain ADULT speech (JFK).
It is NOT a child-data benchmark and NOT a Vietnamese accuracy benchmark. No child audio is used.

Usage (parent mode, writes a NEW evidence file, never overwrites):
  python -B scripts/speech_negative_smoke.py --out docs/evidence/speech-gate-smoke-YYYY-MM-DD.json \
      --candidate services/speech --baseline .cache/speech-ablation-head
Child mode (internal): python -B scripts/speech_negative_smoke.py --engine-dir DIR --child
"""

import argparse
import hashlib
import io
import json
import os
import subprocess
import sys
import time
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
RATE = 16000


def wav_bytes(samples: np.ndarray) -> bytes:
    clipped = np.clip(samples, -1.0, 1.0)
    output = io.BytesIO()
    with wave.open(output, "wb") as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(RATE)
        writer.writeframes((clipped * 32767).astype("<i2").tobytes())
    return output.getvalue()


def read_wav(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as reader:
        assert reader.getframerate() == RATE and reader.getnchannels() == 1 and reader.getsampwidth() == 2
        return np.frombuffer(reader.readframes(reader.getnframes()), dtype="<i2").astype(np.float32) / 32768.0


def scale_to_rms(samples: np.ndarray, target: float) -> np.ndarray:
    rms = float(np.sqrt(np.mean(samples ** 2)))
    return samples * (target / rms) if rms > 0 else samples


def fixtures():
    rng = np.random.default_rng(20261027)
    seconds = 3.0
    count = int(seconds * RATE)
    t = np.arange(count) / RATE
    brown = np.cumsum(rng.standard_normal(count))
    brown = brown - np.convolve(brown, np.ones(801) / 801, mode="same")
    taps = np.zeros(count)
    for start in rng.integers(0, count - 400, 12):
        taps[start:start + 400] += np.exp(-np.arange(400) / 40) * rng.standard_normal(400)
    chord = sum(np.sin(2 * np.pi * f * t) for f in (261.6, 329.6, 392.0, 523.3)) * (0.6 + 0.4 * np.sin(2 * np.pi * 2 * t))
    negatives = {
        "digital-silence": np.zeros(count),
        "room-noise-white-45dBFS": scale_to_rms(rng.standard_normal(count), 0.0056),
        "fan-brown-noise-30dBFS": scale_to_rms(brown, 0.0316),
        "keyboard-taps": scale_to_rms(taps, 0.02),
        "pure-tone-440Hz": scale_to_rms(np.sin(2 * np.pi * 440 * t), 0.05),
        "music-like-chord": scale_to_rms(chord, 0.05),
        "hum-50Hz-harmonics": scale_to_rms(sum(np.sin(2 * np.pi * 50 * k * t) / k for k in range(1, 8)), 0.03),
    }
    cases = [{"id": name, "kind": "negative-synthetic", "expectSpeech": False, "payload": wav_bytes(samples)} for name, samples in negatives.items()]
    jfk_path = ROOT / ".cache" / "fixtures" / "jfk.wav"
    if jfk_path.is_file():
        jfk = read_wav(jfk_path)
        cases += [
            {"id": "jfk-full-adult-en", "kind": "positive-adult-public-domain", "expectSpeech": True, "payload": jfk_path.read_bytes()},
            {"id": "jfk-short-1.5s", "kind": "positive-adult-public-domain", "expectSpeech": True, "payload": wav_bytes(jfk[int(0.2 * RATE):int(1.7 * RATE)])},
            {"id": "jfk-quiet-rms0.01", "kind": "positive-adult-public-domain", "expectSpeech": True, "payload": wav_bytes(scale_to_rms(jfk, 0.01))},
            {"id": "jfk-too-quiet-rms0.002", "kind": "quiet-adult-public-domain", "expectSpeech": None, "payload": wav_bytes(scale_to_rms(jfk, 0.002))},
            {"id": "jfk-over-fan-noise", "kind": "positive-adult-public-domain", "expectSpeech": True, "payload": wav_bytes(jfk + scale_to_rms(np.resize(brown, jfk.size), 0.01))},
        ]
    for path in (ROOT / ".cache" / "fixtures" / "jfk_48k.webm", ROOT / ".cache" / "fixtures" / "jfk_44k.mp4"):
        if path.is_file():
            cases.append({"id": path.name, "kind": "positive-adult-public-domain-codec", "expectSpeech": True, "payload": path.read_bytes()})
    return cases


def run_child(engine_dir: Path, model: str, language: str):
    sys.path.insert(0, str(engine_dir.resolve()))
    os.chdir(ROOT)
    from engine import SpeechEngine  # noqa: E402  (resolved from engine_dir)

    kwargs = {"name": model, "cache": str(ROOT / ".cache" / "models"), "device": "cpu", "compute_type": "int8", "language": language}
    load_started = time.perf_counter()
    engine = SpeechEngine(**kwargs)
    load_ms = (time.perf_counter() - load_started) * 1000
    if hasattr(engine, "warmup"):
        engine.warmup()
    rows = []
    for case in fixtures():
        result = engine.transcribe(case["payload"])
        rows.append({
            "id": case["id"],
            "kind": case["kind"],
            "expectSpeech": case["expectSpeech"],
            "payloadSha256": hashlib.sha256(case["payload"]).hexdigest(),
            "qualityCode": result["quality"]["code"],
            "speechDetected": result["quality"]["speechDetected"],
            "hasTranscript": bool(result["transcript"]),
            "transcript": result["transcript"],
            "latencyMs": round(result["latencyMs"], 1),
            "preprocessingVersion": result["provenance"]["preprocessingVersion"],
            "rawSignals": {k: v for k, v in result["rawSignals"].items() if k != "segments"},
        })
    print(json.dumps({"engineDir": str(engine_dir), "model": model, "revision": engine.revision, "loadMs": round(load_ms, 1), "rows": rows}, ensure_ascii=False))


def summarize(rows):
    negatives = [r for r in rows if r["expectSpeech"] is False]
    positives = [r for r in rows if r["expectSpeech"] is True]
    usable = lambda r: r["qualityCode"] == "OK" and r["speechDetected"] and r["hasTranscript"]
    return {
        "negativeUsableTranscript": {"numerator": sum(usable(r) for r in negatives), "denominator": len(negatives)},
        "positiveUsableTranscript": {"numerator": sum(usable(r) for r in positives), "denominator": len(positives)},
    }


def run_policy_ablation(engine_dir: Path, model: str, language: str) -> dict:
    sys.path.insert(0, str(engine_dir.resolve()))
    os.chdir(ROOT)
    from engine import SpeechEngine, SpeechPolicy  # noqa: E402

    load_started = time.perf_counter()
    engine = SpeechEngine(
        name=model,
        cache=str(ROOT / ".cache" / "models"),
        device="cpu",
        compute_type="int8",
        language=language,
    )
    load_ms = (time.perf_counter() - load_started) * 1000
    warmup_ms = engine.warmup() if hasattr(engine, "warmup") else 0.0

    cases = fixtures()
    # Also include up to 4 real Vietnamese CC0 audio fixtures if present on disk
    vi_manifest_path = ROOT / "docs" / "evidence" / "vietnamese-benchmark-v2-manifest.json"
    if vi_manifest_path.is_file():
        vi_manifest = json.loads(vi_manifest_path.read_text(encoding="utf-8"))
        added_vi = 0
        for rec in vi_manifest.get("records", []):
            if rec.get("recordKind") == "positive_target" and rec.get("split") == "holdout":
                wav_path = ROOT / rec["relativePath"]
                if wav_path.is_file():
                    raw_samples = read_wav(wav_path)
                    cases.append(
                        {
                            "id": f"vi-holdout-{rec['id']}",
                            "kind": "positive-adult-vi-cc0",
                            "expectSpeech": True,
                            "payload": wav_path.read_bytes(),
                        }
                    )
                    cases.append(
                        {
                            "id": f"vi-holdout-quiet-{rec['id']}",
                            "kind": "positive-adult-vi-cc0-quiet",
                            "expectSpeech": True,
                            "payload": wav_bytes(scale_to_rms(raw_samples, 0.012)),
                        }
                    )
                    added_vi += 1
                    if added_vi >= 2:
                        break

    policy_variants = {
        "default_peak_vad050_nofallback": SpeechPolicy(),
        "gain_off_vad050_nofallback": SpeechPolicy(gain_mode="off"),
        "peak_vad035_nofallback": SpeechPolicy(vad_threshold=0.35),
        "peak_vad050_fallback_on": SpeechPolicy(vad_off_fallback=True),
    }

    variant_reports = {}
    for variant_name, policy in policy_variants.items():
        engine.policy = policy
        rows = []
        for case in cases:
            result = engine.transcribe(case["payload"])
            rows.append(
                {
                    "id": case["id"],
                    "kind": case["kind"],
                    "expectSpeech": case["expectSpeech"],
                    "payloadSha256": hashlib.sha256(case["payload"]).hexdigest(),
                    "qualityCode": result["quality"]["code"],
                    "speechDetected": result["quality"]["speechDetected"],
                    "asrOutcome": result.get("asrOutcome"),
                    "hasTranscript": bool(result["transcript"]),
                    "transcript": result["transcript"],
                    "latencyMs": round(result["latencyMs"], 1),
                    "preprocessingVersion": result["provenance"]["preprocessingVersion"],
                    "gainApplied": result["rawSignals"].get("gainApplied"),
                    "gainFactor": result["rawSignals"].get("gainFactor"),
                    "fallbackUsed": result["rawSignals"].get("fallbackUsed"),
                }
            )
        variant_reports[variant_name] = {
            "preprocessingVersion": engine.preprocessing_version,
            "summary": summarize(rows),
            "rows": rows,
        }

    return {
        "model": model,
        "revision": engine.revision,
        "modelBinSha256": getattr(engine, "model_bin_sha256", None),
        "coldLoadMs": round(load_ms, 1),
        "warmupMs": round(float(warmup_ms or 0.0), 1),
        "variants": variant_reports,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--child", action="store_true")
    parser.add_argument("--policy-ablation", action="store_true")
    parser.add_argument("--engine-dir", default="services/speech")
    parser.add_argument("--candidate", default="services/speech")
    parser.add_argument("--baseline")
    parser.add_argument("--model", default="tiny")
    parser.add_argument("--language", default="vi")
    parser.add_argument("--out")
    args = parser.parse_args()
    if args.child:
        run_child(Path(args.engine_dir), args.model, args.language)
        return
    if not args.out:
        parser.error("--out is required in parent mode")
    out = ROOT / args.out
    if out.exists():
        raise SystemExit("REFUSING_TO_OVERWRITE_EVIDENCE " + args.out)
    if args.policy_ablation:
        ablation = run_policy_ablation(Path(args.engine_dir), args.model, args.language)
        evidence = {
            "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            "evidenceClass": "REAL_MODEL_SMOKE_POLICY_ABLATION",
            "notEvidenceOf": [
                "child-data benchmark",
                "pronunciation correctness",
                "clinical diagnosis",
            ],
            "childBenchmarkStatus": "NOT_VERIFIED_NO_CHILD_CONSENT_DATASET",
            "serviceLanguage": args.language,
            "hardware": {
                "cpuThreads": int(os.getenv("SPEECH_CPU_THREADS", "4")),
                "computeType": "int8",
                "device": "cpu",
            },
            "ablation": ablation,
        }
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding="utf-8")
        print(
            json.dumps(
                {
                    k: {
                        "preprocessingVersion": v["preprocessingVersion"],
                        "summary": v["summary"],
                    }
                    for k, v in ablation["variants"].items()
                },
                ensure_ascii=False,
            )
        )
        return
    runs = {}
    for label, engine_dir in (("candidate", args.candidate), ("baseline", args.baseline)):
        if not engine_dir:
            continue
        env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "PYTHONIOENCODING": "utf-8", "SPEECH_ALLOW_MODEL_DOWNLOAD": "0"}
        completed = subprocess.run([sys.executable, "-B", __file__, "--child", "--engine-dir", engine_dir, "--model", args.model, "--language", args.language], capture_output=True, text=True, encoding="utf-8", env=env, cwd=ROOT)
        if completed.returncode != 0:
            raise SystemExit(f"{label} failed: {completed.stderr[-2000:]}")
        report = json.loads(completed.stdout.strip().splitlines()[-1])
        report["summary"] = summarize(report["rows"])
        runs[label] = report
    evidence = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "evidenceClass": "REAL_MODEL_SMOKE",
        "notEvidenceOf": ["child-data benchmark", "Vietnamese accuracy", "pronunciation correctness", "production latency SLO"],
        "data": "Deterministic synthetic negatives (seed 20261027) + public-domain adult English JFK fixture; no child audio, no Vietnamese corpus.",
        "serviceLanguage": args.language,
        "hardware": {"cpuThreads": int(os.getenv("SPEECH_CPU_THREADS", "4")), "computeType": "int8", "device": "cpu"},
        "runs": runs,
    }
    out.write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({label: run["summary"] for label, run in runs.items()}, ensure_ascii=False))


if __name__ == "__main__":
    main()
