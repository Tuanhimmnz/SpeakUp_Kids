import argparse
from datetime import datetime, timezone
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import sys
import time
from typing import Any
import unicodedata
import wave

import av
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SPEECH_DIR = ROOT / "services" / "speech"
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from engine import PINNED_MODELS, SpeechEngine  # noqa: E402
from scripts.speech_training.text_norm import (  # noqa: E402
    JS_WHITESPACE,
    normalize_vi_keep_tones as normalize_vi,
    strip_unicode_format_chars,
)


def _levenshtein_distance(seq_a: list[str], seq_b: list[str]) -> int:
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


def compute_wer(reference: str, hypothesis: str, normalize: bool = True) -> float:
    ref_text = normalize_vi(reference) if normalize else unicodedata.normalize("NFC", reference or "").strip()
    hyp_text = normalize_vi(hypothesis) if normalize else unicodedata.normalize("NFC", hypothesis or "").strip()
    ref_words = ref_text.split() if ref_text else []
    hyp_words = hyp_text.split() if hyp_text else []
    if not ref_words:
        return 0.0 if not hyp_words else 1.0
    distance = _levenshtein_distance(ref_words, hyp_words)
    return float(distance) / float(len(ref_words))


def compute_cer(reference: str, hypothesis: str, normalize: bool = True) -> float:
    if normalize:
        ref_text = normalize_vi(reference)
        hyp_text = normalize_vi(hypothesis)
    else:
        ref_text = re.sub(r"\s+", " ", unicodedata.normalize("NFC", reference or "").strip())
        hyp_text = re.sub(r"\s+", " ", unicodedata.normalize("NFC", hypothesis or "").strip())
    ref_chars = list(ref_text)
    hyp_chars = list(hyp_text)
    if not ref_chars:
        return 0.0 if not hyp_chars else 1.0
    distance = _levenshtein_distance(ref_chars, hyp_chars)
    return float(distance) / float(len(ref_chars))


def evaluate_match(
    transcript: str | None,
    quality_code: str,
    speech_detected: bool,
    accepted_answers: list[str],
    gold_outcome: str | None = None,
) -> dict:
    if quality_code != "OK" or not speech_detected:
        predicted_outcome = "RECORD_AGAIN"
        status = "REJECTED"
        rule = "audio-quality-v1"
        normalized_transcript = ""
    else:
        normalized_transcript = normalize_vi(transcript)
        normalized_targets = {normalize_vi(ans) for ans in accepted_answers if normalize_vi(ans)}
        if normalized_transcript and normalized_transcript in normalized_targets:
            predicted_outcome = "TARGET_MATCHED"
            status = "EVALUATED"
        else:
            predicted_outcome = "NEEDS_REVIEW"
            status = "NEEDS_REVIEW"
        rule = "transcript-exact-v1"

    abstained = predicted_outcome == "NEEDS_REVIEW"
    false_accept = bool(
        gold_outcome is not None
        and gold_outcome != "TARGET_MATCHED"
        and predicted_outcome == "TARGET_MATCHED"
    )
    false_reject = bool(
        gold_outcome is not None
        and gold_outcome == "TARGET_MATCHED"
        and predicted_outcome in {"NOT_MATCHED", "RECORD_AGAIN"}
    )
    return {
        "predictedOutcome": predicted_outcome,
        "status": status,
        "ruleVersion": rule,
        "normalizedTranscript": normalized_transcript,
        "goldOutcome": gold_outcome,
        "abstained": abstained,
        "falseAccept": false_accept,
        "falseReject": false_reject,
    }


def summarize_match_metrics(evaluations: list[dict]) -> dict:
    total = len(evaluations)
    if total == 0:
        return {
            "totalSamples": 0,
            "abstainCount": 0,
            "abstainRate": 0.0,
            "audioRejectionCount": 0,
            "audioRejectionRate": 0.0,
            "falseAcceptCount": 0,
            "falseAcceptDenominator": 0,
            "falseAcceptRate": 0.0,
            "falseRejectCount": 0,
            "falseRejectDenominator": 0,
            "falseRejectRate": 0.0,
        }
    abstain_count = sum(1 for item in evaluations if item.get("abstained"))
    rejection_count = sum(
        1
        for item in evaluations
        if item.get("status") == "REJECTED" or item.get("predictedOutcome") == "RECORD_AGAIN"
    )
    gold_non_matched = [
        item for item in evaluations if item.get("goldOutcome") is not None and item.get("goldOutcome") != "TARGET_MATCHED"
    ]
    gold_matched = [
        item for item in evaluations if item.get("goldOutcome") == "TARGET_MATCHED"
    ]
    fa_count = sum(1 for item in gold_non_matched if item.get("falseAccept"))
    fr_count = sum(1 for item in gold_matched if item.get("falseReject"))
    return {
        "totalSamples": total,
        "abstainCount": abstain_count,
        "abstainRate": round(float(abstain_count) / float(total), 4),
        "audioRejectionCount": rejection_count,
        "audioRejectionRate": round(float(rejection_count) / float(total), 4),
        "falseAcceptCount": fa_count,
        "falseAcceptDenominator": len(gold_non_matched),
        "falseAcceptRate": round(float(fa_count) / float(len(gold_non_matched)), 4) if gold_non_matched else 0.0,
        "falseRejectCount": fr_count,
        "falseRejectDenominator": len(gold_matched),
        "falseRejectRate": round(float(fr_count) / float(len(gold_matched)), 4) if gold_matched else 0.0,
    }


def compute_percentiles(values: list[float]) -> dict:
    if not values:
        return {"min": 0.0, "p50": 0.0, "p95": 0.0, "max": 0.0, "mean": 0.0}
    ordered = sorted(float(v) for v in values)
    n = len(ordered)

    def pick(p: float) -> float:
        idx = max(0, min(n - 1, math.ceil(p * n) - 1))
        return round(ordered[idx], 3)

    return {
        "min": round(ordered[0], 3),
        "p50": pick(0.50),
        "p95": pick(0.95),
        "max": round(ordered[-1], 3),
        "mean": round(sum(ordered) / n, 3),
    }


def _write_wav(path: Path, samples: np.ndarray, rate: int = 16000) -> None:
    with wave.open(str(path), "wb") as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(rate)
        writer.writeframes(samples.astype("<i2").tobytes())


def _transcode_fixture(source_wav: Path, target_path: Path, container_format: str, codec_name: str, target_rate: int) -> None:
    if target_path.exists():
        return
    with av.open(str(source_wav)) as src_container:
        src_stream = next(s for s in src_container.streams if s.type == "audio")
        output_buf = io.BytesIO()
        with av.open(output_buf, mode="w", format=container_format) as out_container:
            out_stream = out_container.add_stream(codec_name, rate=target_rate)
            out_stream.layout = "mono"
            resampler = av.AudioResampler(
                format=out_stream.codec_context.format or "fltp",
                layout="mono",
                rate=target_rate,
            )
            for frame in src_container.decode(src_stream):
                for converted in resampler.resample(frame):
                    for packet in out_stream.encode(converted):
                        out_container.mux(packet)
            for converted in resampler.resample(None):
                for packet in out_stream.encode(converted):
                    out_container.mux(packet)
            for packet in out_stream.encode(None):
                out_container.mux(packet)
        target_path.write_bytes(output_buf.getvalue())


def prepare_benchmark_manifest() -> dict:
    fixtures_dir = ROOT / ".cache" / "fixtures"
    fixtures_dir.mkdir(parents=True, exist_ok=True)
    jfk_wav = fixtures_dir / "jfk.wav"
    if not jfk_wav.exists():
        import subprocess
        subprocess.run([sys.executable, str(ROOT / "scripts" / "prepare_fixture.py")], cwd=ROOT, check=True)

    jfk_webm = fixtures_dir / "jfk_48k.webm"
    _transcode_fixture(jfk_wav, jfk_webm, "webm", "libopus", 48000)

    jfk_mp4 = fixtures_dir / "jfk_44k.mp4"
    _transcode_fixture(jfk_wav, jfk_mp4, "mp4", "aac", 44100)

    silence_wav = fixtures_dir / "silence_16k.wav"
    if not silence_wav.exists():
        _write_wav(silence_wav, np.zeros(16000, dtype=np.int16), 16000)

    clipped_wav = fixtures_dir / "clipped_16k.wav"
    if not clipped_wav.exists():
        _write_wav(clipped_wav, np.full(16000, 32767, dtype=np.int16), 16000)

    gold_jfk = "And so my fellow Americans, ask not what your country can do for you, ask what you can do for your country."
    records = [
        {
            "id": "jfk-wav-16k-matched",
            "relativePath": ".cache/fixtures/jfk.wav",
            "sha256": hashlib.sha256(jfk_wav.read_bytes()).hexdigest(),
            "speakerPseudonym": "SPK_PUBLIC_JFK_01",
            "language": "en",
            "accent": "en-US",
            "ageGroup": "ADULT",
            "humanVerifiedTranscript": gold_jfk,
            "targetText": gold_jfk,
            "acceptedAnswers": [gold_jfk],
            "expectedQualityCode": "OK",
            "expectedOutcome": "TARGET_MATCHED",
            "sourceUrl": "https://github.com/openai/whisper/blob/main/tests/jfk.flac",
            "license": "Public Domain (US Government work) / MIT repository fixture",
            "consentReference": "PUBLIC_DOMAIN_HISTORICAL_SPEECH_NO_CHILD_DATA",
            "split": "test",
            "provenance": "Converted from upstream jfk.flac to 16kHz mono WAV via scripts/prepare_fixture.py",
        },
        {
            "id": "jfk-webm-opus-48k-matched",
            "relativePath": ".cache/fixtures/jfk_48k.webm",
            "sha256": hashlib.sha256(jfk_webm.read_bytes()).hexdigest(),
            "speakerPseudonym": "SPK_PUBLIC_JFK_01",
            "language": "en",
            "accent": "en-US",
            "ageGroup": "ADULT",
            "humanVerifiedTranscript": gold_jfk,
            "targetText": gold_jfk,
            "acceptedAnswers": [gold_jfk],
            "expectedQualityCode": "OK",
            "expectedOutcome": "TARGET_MATCHED",
            "sourceUrl": "https://github.com/openai/whisper/blob/main/tests/jfk.flac",
            "license": "Public Domain (US Government work) / MIT repository fixture",
            "consentReference": "PUBLIC_DOMAIN_HISTORICAL_SPEECH_NO_CHILD_DATA",
            "split": "test",
            "provenance": "Transcoded from .cache/fixtures/jfk.wav to 48kHz WebM/Opus (browser capture simulation)",
        },
        {
            "id": "jfk-m4a-aac-44k-matched",
            "relativePath": ".cache/fixtures/jfk_44k.mp4",
            "sha256": hashlib.sha256(jfk_mp4.read_bytes()).hexdigest(),
            "speakerPseudonym": "SPK_PUBLIC_JFK_01",
            "language": "en",
            "accent": "en-US",
            "ageGroup": "ADULT",
            "humanVerifiedTranscript": gold_jfk,
            "targetText": gold_jfk,
            "acceptedAnswers": [gold_jfk],
            "expectedQualityCode": "OK",
            "expectedOutcome": "TARGET_MATCHED",
            "sourceUrl": "https://github.com/openai/whisper/blob/main/tests/jfk.flac",
            "license": "Public Domain (US Government work) / MIT repository fixture",
            "consentReference": "PUBLIC_DOMAIN_HISTORICAL_SPEECH_NO_CHILD_DATA",
            "split": "test",
            "provenance": "Transcoded from .cache/fixtures/jfk.wav to 44.1kHz MP4/AAC (mobile native capture simulation)",
        },
        {
            "id": "jfk-wav-16k-nonmatching-target",
            "relativePath": ".cache/fixtures/jfk.wav",
            "sha256": hashlib.sha256(jfk_wav.read_bytes()).hexdigest(),
            "speakerPseudonym": "SPK_PUBLIC_JFK_01",
            "language": "en",
            "accent": "en-US",
            "ageGroup": "ADULT",
            "humanVerifiedTranscript": gold_jfk,
            "targetText": "Ask what your fellow citizens can do today",
            "acceptedAnswers": ["Ask what your fellow citizens can do today"],
            "expectedQualityCode": "OK",
            "expectedOutcome": "NEEDS_REVIEW",
            "sourceUrl": "https://github.com/openai/whisper/blob/main/tests/jfk.flac",
            "license": "Public Domain (US Government work) / MIT repository fixture",
            "consentReference": "PUBLIC_DOMAIN_HISTORICAL_SPEECH_NO_CHILD_DATA",
            "split": "test",
            "provenance": "Negative target pairing on public-domain JFK fixture to test abstain/false-accept boundary",
        },
        {
            "id": "synthetic-silence-16k",
            "relativePath": ".cache/fixtures/silence_16k.wav",
            "sha256": hashlib.sha256(silence_wav.read_bytes()).hexdigest(),
            "speakerPseudonym": "SYNTHETIC_SIGNAL",
            "language": "vi",
            "accent": None,
            "ageGroup": "SYNTHETIC",
            "humanVerifiedTranscript": "",
            "targetText": "con mèo",
            "acceptedAnswers": ["con mèo"],
            "expectedQualityCode": "NO_SPEECH",
            "expectedOutcome": "RECORD_AGAIN",
            "sourceUrl": "local://synthetic/silence_16k.wav",
            "license": "CC0-1.0 (deterministic zero-sample waveform generated in-repo)",
            "consentReference": "SYNTHETIC_AUDIO_NO_HUMAN_SPEAKER",
            "split": "test",
            "provenance": "Deterministic 1.0s 16kHz mono zero-sample WAV",
        },
        {
            "id": "synthetic-clipped-16k",
            "relativePath": ".cache/fixtures/clipped_16k.wav",
            "sha256": hashlib.sha256(clipped_wav.read_bytes()).hexdigest(),
            "speakerPseudonym": "SYNTHETIC_SIGNAL",
            "language": "vi",
            "accent": None,
            "ageGroup": "SYNTHETIC",
            "humanVerifiedTranscript": "",
            "targetText": "con mèo",
            "acceptedAnswers": ["con mèo"],
            "expectedQualityCode": "CLIPPED",
            "expectedOutcome": "RECORD_AGAIN",
            "sourceUrl": "local://synthetic/clipped_16k.wav",
            "license": "CC0-1.0 (deterministic full-scale clipped waveform generated in-repo)",
            "consentReference": "SYNTHETIC_AUDIO_NO_HUMAN_SPEAKER",
            "split": "test",
            "provenance": "Deterministic 1.0s 16kHz mono saturated WAV (clippingRatio = 1.0)",
        },
    ]

    manifest = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "datasetStatus": "ADULT_SMOKE_ONLY",
        "vietnameseCorpusStatus": "NOT_VERIFIED_AWAITING_LICENSED_CORPUS",
        "childBenchmarkStatus": "NOT_VERIFIED_NO_CHILD_CONSENT_DATASET",
        "normalizationVersion": "vi-nfc-lower-punctstrip-keep-tones-v1",
        "matchingRuleVersion": "transcript-exact-v1",
        "speakerSplitPolicy": "Single public-domain adult speaker (SPK_PUBLIC_JFK_01) plus deterministic synthetic signals; held-out accuracy claim is NOT permitted.",
        "records": records,
    }
    manifest_path = ROOT / "docs" / "evidence" / "benchmark-manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifest


def _is_expected_ok_quality(item: dict[str, Any]) -> bool:
    code = item.get("expectedQualityCode")
    if code is None:
        code = item.get("expected_quality_code", "OK")
    return str(code).strip().upper() == "OK"


def validate_real_model_provenance(provenance: dict[str, Any] | None) -> bool:
    if not isinstance(provenance, dict):
        return False
    provider = str(provenance.get("provider") or "").strip()
    model_name = str(provenance.get("model") or "").strip()
    return (
        provider in {"faster-whisper", "ctranslate2"}
        and bool(model_name)
        and model_name != "fallback-deterministic"
        and model_name in PINNED_MODELS
    )


def _validate_unique_utterance_ids(records: list[dict[str, Any]]) -> None:
    seen_ids: set[str] = set()
    for rec in records:
        uid = str(rec.get("id") or rec.get("utterance_id") or "").strip()
        if not uid:
            raise ValueError("MISSING_UTTERANCE_ID")
        if uid in seen_ids:
            raise ValueError(f"DUPLICATE_UTTERANCE_ID:{uid}")
        seen_ids.add(uid)


def _measure_single_run(engine: SpeechEngine, payload: bytes) -> dict:
    total_start = time.perf_counter()
    result = engine.transcribe(payload)
    total_ms = (time.perf_counter() - total_start) * 1000.0
    if isinstance(result, dict) and not validate_real_model_provenance(result.get("provenance")):
        raise RuntimeError("FALLBACK_DETERMINISTIC_MODEL_REJECTED")
    timing = result.get("rawSignals", {}).get("timingMs", {}) if isinstance(result, dict) else {}
    decode_ms = float(timing.get("decode", 0.0) or 0.0)
    raw_quality = result.get("rawSignals", {}).get("rawQualityCode") if isinstance(result, dict) else None
    inference_ms = (
        float(timing.get("vad", 0.0) or 0.0) + float(timing.get("asr", 0.0) or 0.0)
        if raw_quality == "OK"
        else 0.0
    )
    return {
        "decodeMs": round(decode_ms, 3),
        "inferenceMs": round(inference_ms, 3),
        "totalMs": round(float(result["latencyMs"]), 3),
        "wallMs": round(total_ms, 3),
        "response": result,
    }


def run_benchmark() -> dict:
    manifest = prepare_benchmark_manifest()
    records = manifest["records"]
    cache_dir = str(ROOT / ".cache" / "models")
    cpu_threads = int(os.getenv("SPEECH_CPU_THREADS", "4"))

    model_reports = []
    for model_name in ("tiny", "base"):
        pinned = PINNED_MODELS[model_name]
        engine = SpeechEngine(
            name=model_name,
            cache=cache_dir,
            device="cpu",
            compute_type="int8",
            language="en",
            expected_sha256=pinned["model_bin_sha256"],
            expected_revision=pinned["revision"],
        )
        first_payload = (ROOT / records[0]["relativePath"]).read_bytes()
        warmup_run = _measure_single_run(engine, first_payload)

        sample_results = []
        all_warm_decode_ms: list[float] = []
        all_warm_infer_ms: list[float] = []
        all_warm_total_ms: list[float] = []
        speech_warm_infer_ms: list[float] = []
        speech_warm_total_ms: list[float] = []
        evaluations: list[dict] = []
        wer_norm_values: list[float] = []
        wer_raw_values: list[float] = []
        cer_norm_values: list[float] = []
        cer_raw_values: list[float] = []

        for record in records:
            payload = (ROOT / record["relativePath"]).read_bytes()
            actual_sha256 = hashlib.sha256(payload).hexdigest()
            if actual_sha256 != record["sha256"]:
                raise ValueError(f"MANIFEST_HASH_MISMATCH:{record['id']}")
            engine.language = record["language"]
            warm_runs = [_measure_single_run(engine, payload) for _ in range(3)]
            for run in warm_runs:
                all_warm_decode_ms.append(run["decodeMs"])
                all_warm_infer_ms.append(run["inferenceMs"])
                all_warm_total_ms.append(run["totalMs"])
                if record["expectedQualityCode"] == "OK":
                    speech_warm_infer_ms.append(run["inferenceMs"])
                    speech_warm_total_ms.append(run["totalMs"])

            representative = warm_runs[0]["response"]
            transcript = representative["transcript"]
            quality_code = representative["quality"]["code"]
            speech_detected = representative["quality"]["speechDetected"]

            match_eval = evaluate_match(
                transcript=transcript,
                quality_code=quality_code,
                speech_detected=speech_detected,
                accepted_answers=record["acceptedAnswers"],
                gold_outcome=record["expectedOutcome"],
            )
            evaluations.append(match_eval)

            sample_wer_norm = None
            sample_wer_raw = None
            sample_cer_norm = None
            sample_cer_raw = None
            if record["expectedQualityCode"] == "OK" and record["humanVerifiedTranscript"]:
                sample_wer_norm = round(compute_wer(record["humanVerifiedTranscript"], transcript or "", normalize=True), 4)
                sample_wer_raw = round(compute_wer(record["humanVerifiedTranscript"], transcript or "", normalize=False), 4)
                sample_cer_norm = round(compute_cer(record["humanVerifiedTranscript"], transcript or "", normalize=True), 4)
                sample_cer_raw = round(compute_cer(record["humanVerifiedTranscript"], transcript or "", normalize=False), 4)
                wer_norm_values.append(sample_wer_norm)
                wer_raw_values.append(sample_wer_raw)
                cer_norm_values.append(sample_cer_norm)
                cer_raw_values.append(sample_cer_raw)

            sample_results.append(
                {
                    "sampleId": record["id"],
                    "relativePath": record["relativePath"],
                    "sha256": actual_sha256,
                    "expectedQualityCode": record["expectedQualityCode"],
                    "observedQualityCode": quality_code,
                    "speechDetected": speech_detected,
                    "transcript": transcript,
                    "werNormalized": sample_wer_norm,
                    "werUnnormalized": sample_wer_raw,
                    "cerNormalized": sample_cer_norm,
                    "cerUnnormalized": sample_cer_raw,
                    "evaluation": match_eval,
                    "latencySummaryMs": {
                        "decode": compute_percentiles([r["decodeMs"] for r in warm_runs]),
                        "inference": compute_percentiles([r["inferenceMs"] for r in warm_runs]),
                        "total": compute_percentiles([r["totalMs"] for r in warm_runs]),
                    },
                    "warmRuns": warm_runs,
                }
            )

        match_summary = summarize_match_metrics(evaluations)
        model_reports.append(
            {
                "configuration": {
                    "provider": "faster-whisper",
                    "engineVersion": engine.engine_version,
                    "model": model_name,
                    "revision": engine.revision,
                    "modelBinSha256": engine.model_bin_sha256,
                    "device": "cpu",
                    "computeType": "int8",
                    "cpuThreads": cpu_threads,
                    "preprocessingVersion": engine.preprocessing_version,
                    "promptUsed": False,
                },
                "coldLoadMs": round(engine.load_ms, 3),
                "warmupMs": warmup_run["totalMs"],
                "latencyMs": {
                    "allSamples": {
                        "decode": compute_percentiles(all_warm_decode_ms),
                        "inference": compute_percentiles(all_warm_infer_ms),
                        "total": compute_percentiles(all_warm_total_ms),
                    },
                    "speechSamplesOnly": {
                        "inference": compute_percentiles(speech_warm_infer_ms),
                        "total": compute_percentiles(speech_warm_total_ms),
                    },
                },
                "accuracySmokeMetrics": {
                    "evaluatedSpeechSampleCount": len(wer_norm_values),
                    "meanWerNormalized": round(sum(wer_norm_values) / len(wer_norm_values), 4) if wer_norm_values else None,
                    "meanWerUnnormalized": round(sum(wer_raw_values) / len(wer_raw_values), 4) if wer_raw_values else None,
                    "meanCerNormalized": round(sum(cer_norm_values) / len(cer_norm_values), 4) if cer_norm_values else None,
                    "meanCerUnnormalized": round(sum(cer_raw_values) / len(cer_raw_values), 4) if cer_raw_values else None,
                },
                "decisionMetrics": match_summary,
                "samples": sample_results,
            }
        )

    benchmark_report = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "evidenceKind": "REAL_MODEL_SMOKE_AND_BOUNDARY_EVAL",
        "datasetStatus": manifest["datasetStatus"],
        "vietnameseCorpusStatus": manifest["vietnameseCorpusStatus"],
        "childBenchmarkStatus": manifest["childBenchmarkStatus"],
        "manifestPath": "docs/evidence/benchmark-manifest.json",
        "normalizationVersion": manifest["normalizationVersion"],
        "matchingRuleVersion": manifest["matchingRuleVersion"],
        "sampleCount": len(records),
        "warmRunsPerSample": 3,
        "models": model_reports,
        "limitations": [
            "Real speech samples derive from public-domain adult English JFK recording across WAV 16kHz, WebM/Opus 48kHz, and MP4/AAC 44.1kHz containers plus synthetic silence/clipping boundaries.",
            "Vietnamese corpus benchmark is NOT_VERIFIED_AWAITING_LICENSED_CORPUS per project decision.",
            "Child speech benchmark is NOT_VERIFIED_NO_CHILD_CONSENT_DATASET; no child audio was collected or evaluated.",
            "Metrics verify pipeline determinism, revision pinning, container resampling, and abstain/rejection rules, NOT clinical or Vietnamese child ASR accuracy.",
        ],
    }
    out_path = ROOT / "docs" / "evidence" / "asr-benchmark.json"
    out_path.write_text(json.dumps(benchmark_report, ensure_ascii=False, indent=2), encoding="utf-8")
    return benchmark_report


def summarize_split_results(sample_results: list[dict]) -> dict:
    evaluations = [item["evaluation"] for item in sample_results]
    wer_norm = [item["werNormalized"] for item in sample_results if item.get("includeInAccuracyMetrics") and item.get("werNormalized") is not None]
    wer_raw = [item["werUnnormalized"] for item in sample_results if item.get("includeInAccuracyMetrics") and item.get("werUnnormalized") is not None]
    cer_norm = [item["cerNormalized"] for item in sample_results if item.get("includeInAccuracyMetrics") and item.get("cerNormalized") is not None]
    cer_raw = [item["cerUnnormalized"] for item in sample_results if item.get("includeInAccuracyMetrics") and item.get("cerUnnormalized") is not None]
    exact_matches = sum(1 for val in wer_norm if val == 0.0)

    decode_vals = [run["decodeMs"] for item in sample_results for run in item.get("warmRuns", [])]
    infer_vals = [run["inferenceMs"] for item in sample_results for run in item.get("warmRuns", [])]
    total_vals = [run["totalMs"] for item in sample_results for run in item.get("warmRuns", [])]
    speech_decode_vals = [
        run["decodeMs"]
        for item in sample_results
        if _is_expected_ok_quality(item)
        for run in item.get("warmRuns", [])
    ]
    speech_infer_vals = [
        run["inferenceMs"]
        for item in sample_results
        if _is_expected_ok_quality(item)
        for run in item.get("warmRuns", [])
    ]
    speech_total_vals = [
        run["totalMs"]
        for item in sample_results
        if _is_expected_ok_quality(item)
        for run in item.get("warmRuns", [])
    ]

    return {
        "sampleCount": len(sample_results),
        "accuracySmokeMetrics": {
            "evaluatedSpeechSampleCount": len(wer_norm),
            "exactNormalizedMatchCount": exact_matches,
            "exactNormalizedMatchRate": round(exact_matches / len(wer_norm), 4) if wer_norm else None,
            "meanWerNormalized": round(sum(wer_norm) / len(wer_norm), 4) if wer_norm else None,
            "meanWerUnnormalized": round(sum(wer_raw) / len(wer_raw), 4) if wer_raw else None,
            "meanCerNormalized": round(sum(cer_norm) / len(cer_norm), 4) if cer_norm else None,
            "meanCerUnnormalized": round(sum(cer_raw) / len(cer_raw), 4) if cer_raw else None,
        },
        "decisionMetrics": summarize_match_metrics(evaluations),
        "latencyMs": {
            "allSamples": {
                "decode": compute_percentiles(decode_vals),
                "inference": compute_percentiles(infer_vals),
                "total": compute_percentiles(total_vals),
            },
            "speechSamplesOnly": {
                "decode": compute_percentiles(speech_decode_vals),
                "inference": compute_percentiles(speech_infer_vals),
                "total": compute_percentiles(speech_total_vals),
            },
        },
    }


SYNTHETIC_SPEAKER_LABELS: frozenset[str] = frozenset(
    {"SYNTHETIC_NON_SPEECH", "SYNTHETIC_SIGNAL", "SYNTHETIC"}
)

LOCAL_SPEECH_LATENCY_SCOPE_NOTE = (
    "Local in-process latency inside services/speech (PyAV container decode/resample + "
    "Silero VAD gate + CTranslate2 int8 ASR); strictly excludes HTTP transport, "
    "S3Proxy object storage, BullMQ queue wait, and PostgreSQL persistence."
)


def _is_human_speech_record(record: dict[str, Any]) -> bool:
    if not _is_expected_ok_quality(record):
        return False
    if record.get("recordKind") == "negative_synthetic":
        return False
    if str(record.get("ageGroup") or "").upper() == "SYNTHETIC":
        return False
    speaker = str(record.get("speakerPseudonym") or "").strip()
    if not speaker or speaker in SYNTHETIC_SPEAKER_LABELS:
        return False
    return True


def _is_manifest_human_attested(manifest: dict[str, Any]) -> bool:
    att_sha = manifest.get("reviewer_attestation_sha256") or manifest.get("reviewerAttestationSha256")
    has_valid_att_sha = isinstance(att_sha, str) and bool(re.fullmatch(r"[0-9a-fA-F]{64}", att_sha.strip()))
    if manifest.get("attestationMode") == "HUMAN_ATTESTED" and has_valid_att_sha:
        return True
    records = list(manifest.get("records") or [])
    speech_recs = [r for r in records if _is_human_speech_record(r)]
    return bool(speech_recs) and all(
        r.get("ageGroup") == "ADULT"
        and r.get("transcriptVerificationStatus") in {"HUMAN_LISTENER_ATTESTED", "ATTESTED_HUMAN"}
        for r in speech_recs
    )


def _compute_accuracy_and_error_rates(samples: list[dict[str, Any]]) -> dict[str, Any]:
    eval_samples = [
        s
        for s in samples
        if s.get("includeInAccuracyMetrics") and bool(s.get("groundTruthTranscript"))
    ]
    n = len(eval_samples)
    if n == 0:
        return {
            "evaluatedSampleCount": 0,
            "exactMatchCount": 0,
            "exactMatchDenominator": 0,
            "exactMatchFraction": "0/0",
            "exactMatchRate": None,
            "macroWerNormalized": None,
            "macroCerNormalized": None,
            "macroWerUnnormalized": None,
            "macroCerUnnormalized": None,
            "wordEditDistanceNormalized": 0,
            "referenceWordCountNormalized": 0,
            "microWerNormalizedFraction": "0/0",
            "microWerNormalized": None,
            "charEditDistanceNormalized": 0,
            "referenceCharCountNormalized": 0,
            "microCerNormalizedFraction": "0/0",
            "microCerNormalized": None,
            "wordEditDistanceUnnormalized": 0,
            "referenceWordCountUnnormalized": 0,
            "microWerUnnormalized": None,
            "charEditDistanceUnnormalized": 0,
            "referenceCharCountUnnormalized": 0,
            "microCerUnnormalized": None,
        }

    wer_norm_list: list[float] = []
    cer_norm_list: list[float] = []
    wer_raw_list: list[float] = []
    cer_raw_list: list[float] = []

    word_dist_norm = 0
    word_ref_norm = 0
    char_dist_norm = 0
    char_ref_norm = 0

    word_dist_raw = 0
    word_ref_raw = 0
    char_dist_raw = 0
    char_ref_raw = 0

    exact_matches = 0

    for item in eval_samples:
        gt = str(item.get("groundTruthTranscript") or "")
        hyp = str(item.get("transcript") or "")

        item_wer_norm = round(compute_wer(gt, hyp, normalize=True), 4)
        item_cer_norm = round(compute_cer(gt, hyp, normalize=True), 4)
        item_wer_raw = round(compute_wer(gt, hyp, normalize=False), 4)
        item_cer_raw = round(compute_cer(gt, hyp, normalize=False), 4)

        for field_key, computed_val in (
            ("werNormalized", item_wer_norm),
            ("cerNormalized", item_cer_norm),
            ("werUnnormalized", item_wer_raw),
            ("cerUnnormalized", item_cer_raw),
        ):
            if item.get(field_key) is not None and abs(float(item[field_key]) - computed_val) > 1e-3:
                raise ValueError(f"TAMPERED_SAMPLE_METRIC:{item.get('sampleId')}:{field_key}")

        wer_norm_list.append(item_wer_norm)
        cer_norm_list.append(item_cer_norm)
        wer_raw_list.append(item_wer_raw)
        cer_raw_list.append(item_cer_raw)
        if item_wer_norm == 0.0:
            exact_matches += 1

        ref_norm = normalize_vi(gt)
        hyp_norm = normalize_vi(hyp)
        ref_words_norm = ref_norm.split() if ref_norm else []
        hyp_words_norm = hyp_norm.split() if hyp_norm else []
        word_dist_norm += _levenshtein_distance(ref_words_norm, hyp_words_norm)
        word_ref_norm += len(ref_words_norm)
        ref_chars_norm = list(ref_norm)
        hyp_chars_norm = list(hyp_norm)
        char_dist_norm += _levenshtein_distance(ref_chars_norm, hyp_chars_norm)
        char_ref_norm += len(ref_chars_norm)

        ref_raw = unicodedata.normalize("NFC", gt).strip()
        hyp_raw = unicodedata.normalize("NFC", hyp).strip()
        ref_words_raw = ref_raw.split() if ref_raw else []
        hyp_words_raw = hyp_raw.split() if hyp_raw else []
        word_dist_raw += _levenshtein_distance(ref_words_raw, hyp_words_raw)
        word_ref_raw += len(ref_words_raw)
        ref_chars_raw = list(re.sub(r"\s+", " ", ref_raw))
        hyp_chars_raw = list(re.sub(r"\s+", " ", hyp_raw))
        char_dist_raw += _levenshtein_distance(ref_chars_raw, hyp_chars_raw)
        char_ref_raw += len(ref_chars_raw)

    return {
        "evaluatedSampleCount": n,
        "exactMatchCount": exact_matches,
        "exactMatchDenominator": n,
        "exactMatchFraction": f"{exact_matches}/{n}",
        "exactMatchRate": round(exact_matches / float(n), 4),
        "macroWerNormalized": round(sum(wer_norm_list) / float(n), 4),
        "macroCerNormalized": round(sum(cer_norm_list) / float(n), 4),
        "macroWerUnnormalized": round(sum(wer_raw_list) / float(n), 4),
        "macroCerUnnormalized": round(sum(cer_raw_list) / float(n), 4),
        "wordEditDistanceNormalized": word_dist_norm,
        "referenceWordCountNormalized": word_ref_norm,
        "microWerNormalizedFraction": f"{word_dist_norm}/{word_ref_norm}",
        "microWerNormalized": round(word_dist_norm / float(word_ref_norm), 4) if word_ref_norm else None,
        "charEditDistanceNormalized": char_dist_norm,
        "referenceCharCountNormalized": char_ref_norm,
        "microCerNormalizedFraction": f"{char_dist_norm}/{char_ref_norm}",
        "microCerNormalized": round(char_dist_norm / float(char_ref_norm), 4) if char_ref_norm else None,
        "wordEditDistanceUnnormalized": word_dist_raw,
        "referenceWordCountUnnormalized": word_ref_raw,
        "microWerUnnormalized": round(word_dist_raw / float(word_ref_raw), 4) if word_ref_raw else None,
        "charEditDistanceUnnormalized": char_dist_raw,
        "referenceCharCountUnnormalized": char_ref_raw,
        "microCerUnnormalized": round(char_dist_raw / float(char_ref_raw), 4) if char_ref_raw else None,
    }


def _summarize_false_accept_slice(samples: list[dict[str, Any]]) -> dict[str, Any]:
    eligible = [
        s
        for s in samples
        if s.get("evaluation", {}).get("goldOutcome") is not None
        and s.get("evaluation", {}).get("goldOutcome") != "TARGET_MATCHED"
    ]
    denom = len(eligible)
    fa_count = sum(1 for s in eligible if s.get("evaluation", {}).get("falseAccept"))
    abstain_count = sum(1 for s in eligible if s.get("evaluation", {}).get("abstained"))
    rejected_count = sum(
        1
        for s in eligible
        if s.get("evaluation", {}).get("status") == "REJECTED"
        or s.get("evaluation", {}).get("predictedOutcome") == "RECORD_AGAIN"
    )
    return {
        "falseAcceptCount": fa_count,
        "denominator": denom,
        "fraction": f"{fa_count}/{denom}",
        "falseAcceptRate": round(fa_count / float(denom), 4) if denom else 0.0,
        "abstainCount": abstain_count,
        "audioRejectionCount": rejected_count,
        "audioRejectionFraction": f"{rejected_count}/{denom}",
        "audioRejectionRate": round(rejected_count / float(denom), 4) if denom else 0.0,
    }


def summarize_benchmark_evidence(manifest: dict[str, Any], report: dict[str, Any]) -> dict[str, Any]:
    """Deterministically audits and summarizes a benchmark manifest + report JSON pair without side effects."""
    records = list(manifest.get("records") or [])
    if not records:
        raise ValueError("EMPTY_BENCHMARK_MANIFEST")
    _validate_unique_utterance_ids(records)
    raw_sc = report.get("sampleCount")
    if isinstance(raw_sc, bool) or not isinstance(raw_sc, int) or raw_sc != len(records):
        raise ValueError(
            f"SAMPLE_COUNT_MISMATCH: manifest={len(records)} vs report={raw_sc}"
        )

    canonical_splits = ("dev", "holdout", "negative")
    observed_splits = list(dict.fromkeys([*(sp for sp in canonical_splits if any(r.get("split") == sp for r in records)), *(str(r.get("split") or "test") for r in records)]))

    canonical_kinds = (
        "positive_target",
        "mismatch_tone_minimal_pair",
        "mismatch_target",
        "negative_synthetic",
    )
    observed_kinds = list(
        dict.fromkeys(
            [
                *(rk for rk in canonical_kinds if any(r.get("recordKind") == rk for r in records)),
                *(str(r.get("recordKind") or "speech") for r in records),
            ]
        )
    )

    all_hashes = [str(r.get("wavSha256") or r["sha256"]) for r in records]
    unique_hashes = set(all_hashes)

    record_kind_counts = {
        rk: sum(1 for r in records if str(r.get("recordKind") or "speech") == rk)
        for rk in observed_kinds
    }
    split_counts = {
        sp: sum(1 for r in records if str(r.get("split") or "test") == sp)
        for sp in observed_splits
    }
    positive_target_by_split = {
        sp: sum(
            1
            for r in records
            if str(r.get("split") or "test") == sp and r.get("recordKind") == "positive_target"
        )
        for sp in observed_splits
        if any(
            str(r.get("split") or "test") == sp and r.get("recordKind") == "positive_target"
            for r in records
        )
    }
    unique_audio_by_split = {
        sp: len(
            {
                str(r.get("wavSha256") or r["sha256"])
                for r in records
                if str(r.get("split") or "test") == sp
            }
        )
        for sp in observed_splits
    }
    speakers_by_split = {
        sp: sorted(
            {
                str(r["speakerPseudonym"])
                for r in records
                if str(r.get("split") or "test") == sp and _is_human_speech_record(r)
            }
        )
        for sp in observed_splits
    }
    speaker_count_by_split = {sp: len(spks) for sp, spks in speakers_by_split.items()}

    cross_split_audio_overlap = 0
    cross_split_speaker_overlap = 0
    for idx_a, sp_a in enumerate(observed_splits):
        hashes_a = {
            str(r.get("wavSha256") or r["sha256"])
            for r in records
            if str(r.get("split") or "test") == sp_a
        }
        spks_a = set(speakers_by_split[sp_a])
        for sp_b in observed_splits[idx_a + 1 :]:
            hashes_b = {
                str(r.get("wavSha256") or r["sha256"])
                for r in records
                if str(r.get("split") or "test") == sp_b
            }
            spks_b = set(speakers_by_split[sp_b])
            cross_split_audio_overlap += len(hashes_a & hashes_b)
            cross_split_speaker_overlap += len(spks_a & spks_b)

    for rec in records:
        rec_id = str(rec.get("id") or "")
        rec_sha = str(rec.get("wavSha256") or rec.get("sha256") or "").strip()
        if not re.fullmatch(r"[0-9a-fA-F]{64}", rec_sha):
            raise ValueError(f"INVALID_MANIFEST_SHA256:{rec_id}")
    manifest_by_id = {str(r["id"]): r for r in records}
    models_summary: dict[str, dict[str, Any]] = {}
    model_order: list[str] = []

    for model_entry in report.get("models") or []:
        cfg = model_entry.get("configuration") or {}
        model_name = str(cfg.get("model") or "").strip()
        if not model_name or model_name not in PINNED_MODELS:
            raise ValueError(f"UNPINNED_MODEL_IN_REPORT:{model_name}")
        samples = list(model_entry.get("samples") or [])
        if len(samples) != len(records):
            raise ValueError(
                f"MODEL_SAMPLE_COUNT_MISMATCH:{model_name}:{len(samples)}!={len(records)}"
            )
        seen_model_samples: set[str] = set()
        for sample in samples:
            sid = str(sample.get("sampleId") or "")
            if not sid or sid in seen_model_samples:
                raise ValueError(f"DUPLICATE_OR_EMPTY_SAMPLE_IN_REPORT:{model_name}:{sid}")
            seen_model_samples.add(sid)
            mrec = manifest_by_id.get(sid)
            if mrec is None:
                raise ValueError(f"UNKNOWN_SAMPLE_IN_REPORT:{model_name}:{sid}")
            expected_sha = str(mrec.get("wavSha256") or mrec["sha256"]).strip()
            if str(sample.get("sha256") or "").strip() != expected_sha:
                raise ValueError(f"SAMPLE_SHA256_MISMATCH:{model_name}:{sid}")
            if sample.get("split") is not None and mrec.get("split") is not None:
                if str(sample.get("split")) != str(mrec.get("split")):
                    raise ValueError(f"SAMPLE_SPLIT_MISMATCH:{model_name}:{sid}")
            if sample.get("recordKind") is not None and mrec.get("recordKind") is not None:
                if str(sample.get("recordKind")) != str(mrec.get("recordKind")):
                    raise ValueError(f"SAMPLE_KIND_MISMATCH:{model_name}:{sid}")

        overall_acc = _compute_accuracy_and_error_rates(samples)
        acc_by_split = {
            sp: _compute_accuracy_and_error_rates(
                [s for s in samples if str(s.get("split") or "test") == sp]
            )
            for sp in observed_splits
            if any(
                str(s.get("split") or "test") == sp and s.get("includeInAccuracyMetrics")
                for s in samples
            )
        }

        fa_by_kind = {
            rk: _summarize_false_accept_slice(
                [s for s in samples if str(s.get("recordKind") or "speech") == rk]
            )
            for rk in observed_kinds
            if rk != "positive_target"
        }
        holdout_speech_mismatch = _summarize_false_accept_slice(
            [
                s
                for s in samples
                if str(s.get("split") or "") == "holdout"
                and str(s.get("recordKind") or "") != "negative_synthetic"
            ]
        )
        all_non_matching = _summarize_false_accept_slice(samples)

        all_decode_vals = [
            float(run["decodeMs"]) for s in samples for run in (s.get("warmRuns") or [])
        ]
        all_infer_vals = [
            float(run["inferenceMs"]) for s in samples for run in (s.get("warmRuns") or [])
        ]
        all_total_vals = [
            float(run["totalMs"]) for s in samples for run in (s.get("warmRuns") or [])
        ]
        speech_decode_vals = [
            float(run["decodeMs"])
            for s in samples
            if _is_expected_ok_quality(s)
            for run in (s.get("warmRuns") or [])
        ]
        speech_infer_vals = [
            float(run["inferenceMs"])
            for s in samples
            if _is_expected_ok_quality(s)
            for run in (s.get("warmRuns") or [])
        ]
        speech_total_vals = [
            float(run["totalMs"])
            for s in samples
            if _is_expected_ok_quality(s)
            for run in (s.get("warmRuns") or [])
        ]

        evaluations = [s["evaluation"] for s in samples]
        decision_summary = summarize_match_metrics(evaluations)

        model_order.append(model_name)
        models_summary[model_name] = {
            "model": model_name,
            "revision": cfg.get("revision"),
            "modelBinSha256": cfg.get("modelBinSha256"),
            "license": cfg.get("license"),
            "coldLoadMs": round(float(model_entry.get("coldLoadMs", 0.0)), 3),
            "warmupMs": round(float(model_entry.get("warmupMs", 0.0)), 3),
            "accuracy": {
                "overall": overall_acc,
                "bySplit": acc_by_split,
            },
            "falseAcceptBreakdown": {
                "byRecordKind": fa_by_kind,
                "holdoutSpeechMismatch": holdout_speech_mismatch,
                "allNonMatching": {
                    **all_non_matching,
                    "compositionByRecordKind": {
                        rk: fa_by_kind[rk]["denominator"] for rk in fa_by_kind
                    },
                },
            },
            "decisionMetrics": {
                **decision_summary,
                "abstainFraction": f"{decision_summary['abstainCount']}/{decision_summary['totalSamples']}",
                "falseRejectFraction": f"{decision_summary['falseRejectCount']}/{decision_summary['falseRejectDenominator']}",
            },
            "latencyMs": {
                "scope": "LOCAL_SPEECH_SERVICE_INTERNAL_ONLY",
                "scopeNote": LOCAL_SPEECH_LATENCY_SCOPE_NOTE,
                "speechSamplesOnly": {
                    "decode": compute_percentiles(speech_decode_vals),
                    "inference": compute_percentiles(speech_infer_vals),
                    "total": compute_percentiles(speech_total_vals),
                },
                "allSamples": {
                    "decode": compute_percentiles(all_decode_vals),
                    "inference": compute_percentiles(all_infer_vals),
                    "total": compute_percentiles(all_total_vals),
                },
            },
        }

    manifest_attestation_valid = _is_manifest_human_attested(manifest)
    attestation_status = (
        "ATTESTED_HUMAN" if manifest_attestation_valid else "PENDING_HUMAN_ATTESTATION"
    )

    return {
        "evidenceKind": report.get("evidenceKind"),
        "datasetStatus": report.get("datasetStatus") or manifest.get("datasetStatus"),
        "vietnameseCorpusStatus": report.get("vietnameseCorpusStatus")
        or manifest.get("vietnameseCorpusStatus"),
        "childBenchmarkStatus": report.get("childBenchmarkStatus")
        or manifest.get("childBenchmarkStatus"),
        "attestation_status": attestation_status,
        "attestationStatus": attestation_status,
        "normalizationVersion": report.get("normalizationVersion")
        or manifest.get("normalizationVersion"),
        "matchingRuleVersion": report.get("matchingRuleVersion")
        or manifest.get("matchingRuleVersion"),
        "warmRunsPerSample": report.get("warmRunsPerSample"),
        "totalTestCases": len(records),
        "uniqueAudioCount": len(unique_hashes),
        "reusedAudioCaseCount": len(records) - len(unique_hashes),
        "recordKindCounts": record_kind_counts,
        "positiveTargetBySplit": positive_target_by_split,
        "splitCounts": split_counts,
        "uniqueAudioBySplit": unique_audio_by_split,
        "speakersBySplit": speakers_by_split,
        "speakerCountBySplit": speaker_count_by_split,
        "crossSplitAudioOverlapCount": cross_split_audio_overlap,
        "crossSplitSpeakerOverlapCount": cross_split_speaker_overlap,
        "latencyScopeNote": LOCAL_SPEECH_LATENCY_SCOPE_NOTE,
        "modelOrder": model_order,
        "models": models_summary,
    }


def run_manifest_benchmark(
    manifest_path: Path,
    out_path: Path,
    model_names: tuple[str, ...] = ("tiny", "base", "phowhisper-tiny", "phowhisper-base"),
    warm_runs_per_sample: int = 3,
    overwrite: bool = False,
) -> dict:
    if warm_runs_per_sample < 1:
        raise ValueError("INVALID_WARM_RUNS_PER_SAMPLE")
    if not model_names or any(m not in PINNED_MODELS for m in model_names):
        raise ValueError("INVALID_BENCHMARK_MODEL_NAMES")
    resolved_root = ROOT.resolve()
    manifest_path.resolve().relative_to(resolved_root)
    if out_path.exists() and not overwrite:
        raise FileExistsError(f"REFUSING_TO_OVERWRITE_EVIDENCE:{out_path}")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    records = manifest["records"]
    _validate_unique_utterance_ids(records)
    for record in records:
        audio_candidate = (ROOT / record["relativePath"]).resolve()
        if not audio_candidate.is_relative_to(resolved_root):
            raise ValueError(f"RELATIVE_PATH_OUTSIDE_ROOT:{record['id']}")
    cache_dir = str(ROOT / ".cache" / "models")
    cpu_threads = int(os.getenv("SPEECH_CPU_THREADS", "4"))

    model_reports = []
    for model_name in model_names:
        pinned = PINNED_MODELS[model_name]
        engine = SpeechEngine(
            name=model_name,
            cache=cache_dir,
            device="cpu",
            compute_type="int8",
            language="vi",
            expected_sha256=pinned["model_bin_sha256"],
            expected_revision=pinned["revision"],
            allow_download=False,
        )
        warmup_ms = round(engine.warmup(), 3)

        sample_results = []
        split_order: list[str] = []

        for record in records:
            split_name = record.get("split", "test")
            if split_name not in split_order:
                split_order.append(split_name)

            payload = (ROOT / record["relativePath"]).read_bytes()
            expected_hash = record.get("wavSha256") or record["sha256"]
            actual_sha256 = hashlib.sha256(payload).hexdigest()
            if actual_sha256 != expected_hash:
                raise ValueError(f"MANIFEST_HASH_MISMATCH:{record['id']}")

            engine.language = record.get("language", "vi")
            raw_runs = [_measure_single_run(engine, payload) for _ in range(warm_runs_per_sample)]
            representative = raw_runs[0]["response"]
            transcript = representative["transcript"]
            quality_code = representative["quality"]["code"]
            speech_detected = representative["quality"]["speechDetected"]
            asr_outcome = representative.get("asrOutcome")

            match_eval = evaluate_match(
                transcript=transcript,
                quality_code=quality_code,
                speech_detected=speech_detected,
                accepted_answers=record["acceptedAnswers"],
                gold_outcome=record["expectedOutcome"],
            )

            ground_truth = record.get("groundTruthTranscript")
            if ground_truth is None:
                ground_truth = record.get("humanVerifiedTranscript", "")
            expected_ok = _is_expected_ok_quality(record)
            include_in_accuracy = bool(
                record.get("includeInAccuracyMetrics", expected_ok and bool(ground_truth))
            )

            sample_wer_norm = None
            sample_wer_raw = None
            sample_cer_norm = None
            sample_cer_raw = None
            if expected_ok and ground_truth:
                sample_wer_norm = round(compute_wer(ground_truth, transcript or "", normalize=True), 4)
                sample_wer_raw = round(compute_wer(ground_truth, transcript or "", normalize=False), 4)
                sample_cer_norm = round(compute_cer(ground_truth, transcript or "", normalize=True), 4)
                sample_cer_raw = round(compute_cer(ground_truth, transcript or "", normalize=False), 4)

            compact_warm_runs = [
                {
                    "decodeMs": r["decodeMs"],
                    "inferenceMs": r["inferenceMs"],
                    "totalMs": r["totalMs"],
                    "wallMs": r["wallMs"],
                }
                for r in raw_runs
            ]

            sample_results.append(
                {
                    "sampleId": record["id"],
                    "split": split_name,
                    "recordKind": record.get("recordKind", "speech"),
                    "includeInAccuracyMetrics": include_in_accuracy,
                    "speakerPseudonym": record.get("speakerPseudonym"),
                    "relativePath": record["relativePath"],
                    "sha256": actual_sha256,
                    "groundTruthTranscript": ground_truth,
                    "targetText": record["targetText"],
                    "expectedQualityCode": record["expectedQualityCode"],
                    "observedQualityCode": quality_code,
                    "speechDetected": speech_detected,
                    "asrOutcome": asr_outcome,
                    "transcript": transcript,
                    "werNormalized": sample_wer_norm,
                    "werUnnormalized": sample_wer_raw,
                    "cerNormalized": sample_cer_norm,
                    "cerUnnormalized": sample_cer_raw,
                    "evaluation": match_eval,
                    "latencySummaryMs": {
                        "decode": compute_percentiles([r["decodeMs"] for r in compact_warm_runs]),
                        "inference": compute_percentiles([r["inferenceMs"] for r in compact_warm_runs]),
                        "total": compute_percentiles([r["totalMs"] for r in compact_warm_runs]),
                    },
                    "warmRuns": compact_warm_runs,
                }
            )

        overall_summary = summarize_split_results(sample_results)
        splits_summary = {
            sp: summarize_split_results([s for s in sample_results if s["split"] == sp])
            for sp in split_order
        }

        model_reports.append(
            {
                "configuration": {
                    "provider": "faster-whisper",
                    "engineVersion": engine.engine_version,
                    "model": model_name,
                    "upstreamRepo": pinned.get("upstreamRepo", model_name),
                    "license": pinned.get("license", "UNKNOWN"),
                    "convertedFormat": pinned.get("convertedFormat", "ctranslate2"),
                    "revision": engine.revision,
                    "modelBinSha256": engine.model_bin_sha256,
                    "device": "cpu",
                    "computeType": "int8",
                    "cpuThreads": cpu_threads,
                    "preprocessingVersion": engine.preprocessing_version,
                    "promptUsed": False,
                },
                "coldLoadMs": round(engine.load_ms, 3),
                "warmupMs": warmup_ms,
                "latencyMs": overall_summary["latencyMs"],
                "accuracySmokeMetrics": overall_summary["accuracySmokeMetrics"],
                "decisionMetrics": overall_summary["decisionMetrics"],
                "splits": splits_summary,
                "samples": sample_results,
            }
        )

    rel_manifest = manifest_path.resolve().relative_to(ROOT.resolve()).as_posix()
    negative_count = sum(1 for r in records if not _is_expected_ok_quality(r))
    manifest_attestation_valid = _is_manifest_human_attested(manifest)
    attestation_status = (
        "ATTESTED_HUMAN" if manifest_attestation_valid else "PENDING_HUMAN_ATTESTATION"
    )
    benchmark_report = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "evidenceKind": "REAL_MODEL_SMOKE_AND_OPEN_VIETNAMESE_ADULT_BENCHMARK",
        "datasetStatus": manifest.get("datasetStatus", "ADULT_VIETNAMESE_CC0_OPEN_CORPUS"),
        "vietnameseCorpusStatus": manifest.get("vietnameseCorpusStatus", "VERIFIED_ADULT_CC0_LINGUA_LIBRE_SPEAKER_DISJOINT"),
        "childBenchmarkStatus": "NOT_VERIFIED_NO_CHILD_CONSENT_DATASET",
        "attestation_status": attestation_status,
        "attestationStatus": attestation_status,
        "manifestPath": rel_manifest,
        "normalizationVersion": manifest.get("normalizationVersion", "vi-cfstrip-nfc-lower-jsws-keep-tones-v2"),
        "matchingRuleVersion": manifest.get("matchingRuleVersion", "transcript-exact-v1"),
        "sampleCount": len(records),
        "warmRunsPerSample": warm_runs_per_sample,
        "models": model_reports,
        "limitations": [
            f"Speech clips are real human adult Vietnamese recordings licensed CC0-1.0 from Wikimedia Commons (Lingua Libre), partitioned strictly speaker-disjoint between dev (vi-adult-cc0-spkA) and holdout (vi-adult-cc0-spkB), plus {negative_count} deterministic synthetic non-speech/clipped boundary files.",
            "Child speech benchmark remains NOT_VERIFIED_NO_CHILD_CONSENT_DATASET; zero child audio or personal child identifiers were collected or evaluated.",
            "Metrics measure local CPU ASR transcription fidelity (NFC tone-preserving WER/CER), abstain/false-accept safety under transcript-exact-v1, and Silero VAD non-speech rejection, NOT clinical speech assessment or pronunciation grading.",
        ],
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(benchmark_report, ensure_ascii=False, indent=2), encoding="utf-8")
    return benchmark_report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run SpeakUp Kids ASR benchmark evaluation.")
    parser.add_argument("--manifest", help="Optional path to benchmark manifest JSON.")
    parser.add_argument("--out", help="Output report JSON path (required when running --manifest).")
    parser.add_argument(
        "--summarize-report",
        help="Read-only path to an existing benchmark report JSON to audit/summarize against --manifest.",
    )
    parser.add_argument(
        "--models",
        default="tiny,base,phowhisper-tiny,phowhisper-base",
        help="Comma-separated model keys from PINNED_MODELS when --manifest is provided.",
    )
    parser.add_argument("--warm-runs", type=int, default=3)
    parser.add_argument("--overwrite", action="store_true")
    cli_args = parser.parse_args()

    if cli_args.summarize_report:
        if not cli_args.manifest:
            parser.error("--manifest is required when --summarize-report is specified")
        manifest_in = Path(cli_args.manifest).resolve()
        report_in = Path(cli_args.summarize_report).resolve()
        manifest_in.relative_to(ROOT.resolve())
        report_in.relative_to(ROOT.resolve())
        manifest_obj = json.loads(manifest_in.read_text(encoding="utf-8"))
        report_obj = json.loads(report_in.read_text(encoding="utf-8"))
        print(
            json.dumps(
                summarize_benchmark_evidence(manifest_obj, report_obj),
                ensure_ascii=False,
                indent=2,
            )
        )
        raise SystemExit(0)

    if cli_args.manifest:
        if not cli_args.out:
            parser.error("--out is required when --manifest is specified")
        manifest_in = Path(cli_args.manifest).resolve()
        out_in = Path(cli_args.out).resolve()
        manifest_in.relative_to(ROOT.resolve())
        out_in.relative_to(ROOT.resolve())
        selected_models = tuple(m.strip() for m in cli_args.models.split(",") if m.strip())
        report = run_manifest_benchmark(
            manifest_path=manifest_in,
            out_path=out_in,
            model_names=selected_models,
            warm_runs_per_sample=cli_args.warm_runs,
            overwrite=cli_args.overwrite,
        )
    else:
        report = run_benchmark()

    print(
        json.dumps(
            {
                "status": "OK",
                "datasetStatus": report["datasetStatus"],
                "childBenchmarkStatus": report["childBenchmarkStatus"],
                "models": [
                    {
                        "model": m["configuration"]["model"],
                        "revision": m["configuration"]["revision"],
                        "coldLoadMs": m["coldLoadMs"],
                        "warmupMs": m["warmupMs"],
                        "speechTotalP50Ms": m["latencyMs"]["speechSamplesOnly"]["total"]["p50"],
                        "speechTotalP95Ms": m["latencyMs"]["speechSamplesOnly"]["total"]["p95"],
                        "meanWerNormalized": m["accuracySmokeMetrics"]["meanWerNormalized"],
                        "meanCerNormalized": m["accuracySmokeMetrics"]["meanCerNormalized"],
                        "falseAcceptRate": m["decisionMetrics"]["falseAcceptRate"],
                        "falseRejectRate": m["decisionMetrics"]["falseRejectRate"],
                        "abstainRate": m["decisionMetrics"]["abstainRate"],
                        "splits": {
                            sp: {
                                "wer": sp_data["accuracySmokeMetrics"]["meanWerNormalized"],
                                "cer": sp_data["accuracySmokeMetrics"]["meanCerNormalized"],
                                "exactMatchRate": sp_data["accuracySmokeMetrics"]["exactNormalizedMatchRate"],
                                "falseAcceptRate": sp_data["decisionMetrics"]["falseAcceptRate"],
                                "falseRejectRate": sp_data["decisionMetrics"]["falseRejectRate"],
                                "abstainRate": sp_data["decisionMetrics"]["abstainRate"],
                                "audioRejectionRate": sp_data["decisionMetrics"]["audioRejectionRate"],
                            }
                            for sp, sp_data in m.get("splits", {}).items()
                        },
                    }
                    for m in report["models"]
                ],
            },
            ensure_ascii=False,
            indent=2,
        )
    )
