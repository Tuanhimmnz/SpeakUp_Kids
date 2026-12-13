"""Audits all 159 curated CC0-1.0 Vietnamese WAV files with Silero VAD + PhoWhisper-tiny-vi-short
and cross-maps the 187 curated seeds + 10,000-item curriculum alignment.

Outputs empirical JSON evidence to:
`artifacts/agent-company/20261118-v18-master-qa-10k-ux/voice-159-and-10k-audit.json`
"""

from __future__ import annotations

from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import sys
import time
import unicodedata

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
SPEECH_DIR = ROOT / "services" / "speech"
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from audio import decode_audio  # noqa: E402
from engine import SpeechEngine  # noqa: E402
from scripts.speech_training.text_norm import normalize_vi_keep_tones  # noqa: E402

MANIFEST_PATH = ROOT / "docs" / "evidence" / "curated-vietnamese-audio-manifest.json"
CURRICULUM_10K_PATH = ROOT / ".cache" / "v18-ai-train" / "curriculum_10k.json"
CURATED_SEEDS_PATH = ROOT / ".cache" / "v18-ai-train" / "curated_seeds_export.json"
OUT_PATH = ROOT / "artifacts" / "agent-company" / "20261118-v18-master-qa-10k-ux" / "voice-159-and-10k-audit.json"

TONE_COMBINING_MARKS = frozenset({"\u0300", "\u0301", "\u0309", "\u0303", "\u0323"})
TONE_MARK_TO_NAME = {
    "\u0300": "huyền",
    "\u0301": "sắc",
    "\u0309": "hỏi",
    "\u0303": "ngã",
    "\u0323": "nặng",
}
MULTI_INITIALS = ("ngh", "ng", "nh", "gh", "gi", "qu", "ch", "tr", "th", "kh", "ph")


def strip_tone_marks_keep_vowels(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text)
    filtered = "".join(ch for ch in nfd if ch not in TONE_COMBINING_MARKS)
    return unicodedata.normalize("NFC", filtered)


def extract_syllable_tone(syllable: str) -> str:
    nfd = unicodedata.normalize("NFD", syllable.lower())
    for ch in nfd:
        if ch in TONE_MARK_TO_NAME:
            return TONE_MARK_TO_NAME[ch]
    return "ngang"


def extract_syllable_initial(syllable: str) -> str:
    clean = strip_tone_marks_keep_vowels(syllable.lower()).strip()
    for prefix in MULTI_INITIALS:
        if clean.startswith(prefix):
            return prefix
    if clean and clean[0] in "bcdfghklmnpqrstvwxzđ":
        return clean[0]
    return "∅"


def audit_all() -> dict:
    started = time.perf_counter()
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    manifest_items = manifest.get("items", [])

    engine = SpeechEngine(
        name="phowhisper-tiny-vi-short",
        cache=str(ROOT / ".cache" / "models"),
        device="cpu",
        compute_type="int8",
        language="vi",
        allow_download=False,
    )
    engine.warmup()

    per_wav_results = []
    sha_mismatches = 0
    quality_ok_count = 0
    vad_detected_count = 0
    exact_norm_match = 0
    toneless_base_match = 0
    zero_clipping_count = 0
    tone_stats: dict[str, dict[str, int]] = defaultdict(lambda: {"total": 0, "matched": 0})
    initial_stats: dict[str, dict[str, int]] = defaultdict(lambda: {"total": 0, "matched": 0})
    mismatches = []
    durations: list[float] = []
    latencies: list[float] = []

    wav_by_target: dict[str, list[dict]] = defaultdict(list)

    for entry in manifest_items:
        rel_path = entry["publicPath"].lstrip("/")
        wav_path = ROOT / "apps" / "web" / "public" / rel_path
        payload = wav_path.read_bytes()
        actual_sha = hashlib.sha256(payload).hexdigest()
        sha_ok = actual_sha == entry["wavSha256"]
        if not sha_ok:
            sha_mismatches += 1

        decoded = decode_audio(payload)
        q_ok = decoded.code == "OK" and 0.4 <= decoded.duration <= 15.0
        if q_ok:
            quality_ok_count += 1
        if decoded.clipping_ratio == 0.0:
            zero_clipping_count += 1
        durations.append(float(decoded.duration))

        res = engine.transcribe(payload)
        latencies.append(float(res["latencyMs"]))
        if res["quality"]["speechDetected"]:
            vad_detected_count += 1

        expected_norm = normalize_vi_keep_tones(entry["targetText"])
        pred_norm = normalize_vi_keep_tones(res["transcript"] or "")
        is_exact = expected_norm == pred_norm and expected_norm != ""
        is_base_match = (
            strip_tone_marks_keep_vowels(expected_norm)
            == strip_tone_marks_keep_vowels(pred_norm)
            and expected_norm != ""
        )
        if is_exact:
            exact_norm_match += 1
        else:
            mismatches.append(
                {
                    "slug": entry["slug"],
                    "targetText": entry["targetText"],
                    "expectedNorm": expected_norm,
                    "predictedTranscript": res["transcript"],
                    "predictedNorm": pred_norm,
                    "baseMatchIgnoringTone": is_base_match,
                    "asrOutcome": res["asrOutcome"],
                    "durationSeconds": decoded.duration,
                }
            )
        if is_base_match:
            toneless_base_match += 1

        exp_syls = expected_norm.split()
        pred_syls = pred_norm.split()
        for idx, esyl in enumerate(exp_syls):
            tname = extract_syllable_tone(esyl)
            iname = extract_syllable_initial(esyl)
            tone_stats[tname]["total"] += 1
            initial_stats[iname]["total"] += 1
            if idx < len(pred_syls):
                psyl = pred_syls[idx]
                if extract_syllable_tone(psyl) == tname and strip_tone_marks_keep_vowels(psyl) == strip_tone_marks_keep_vowels(esyl):
                    tone_stats[tname]["matched"] += 1
                elif extract_syllable_tone(psyl) == tname and len(exp_syls) == len(pred_syls):
                    tone_stats[tname]["matched"] += 1
                if extract_syllable_initial(psyl) == iname:
                    initial_stats[iname]["matched"] += 1

        wav_info = {
            "slug": entry["slug"],
            "targetText": entry["targetText"],
            "publicPath": entry["publicPath"],
            "sha256Ok": sha_ok,
            "durationSeconds": round(float(decoded.duration), 3),
            "rms": round(float(decoded.rms), 5),
            "clippingRatio": round(float(decoded.clipping_ratio), 6),
            "speechDetected": bool(res["quality"]["speechDetected"]),
            "asrOutcome": res["asrOutcome"],
            "transcript": res["transcript"],
            "exactMatch": is_exact,
            "baseMatchIgnoringTone": is_base_match,
            "latencyMs": float(res["latencyMs"]),
        }
        per_wav_results.append(wav_info)
        wav_by_target[expected_norm].append(wav_info)

    # Cross-map against curated_seeds_export & curriculum_10k
    curated_seeds = json.loads(CURATED_SEEDS_PATH.read_text(encoding="utf-8"))
    curriculum_10k = json.loads(CURRICULUM_10K_PATH.read_text(encoding="utf-8"))

    audio_target_set = {normalize_vi_keep_tones(it["targetText"]): it["publicPath"] for it in manifest_items}
    exact_10k_with_real_wav = 0
    substring_root_10k_with_real_wav = 0
    unit_counts: Counter[str] = Counter()
    mode_counts: Counter[str] = Counter()
    topic_counts: Counter[str] = Counter()
    age_counts: Counter[str] = Counter()
    sort_inversions_in_raw_10k = 0
    unit_rank = {"WORD": 0, "PHRASE": 1, "SENTENCE": 2}
    for idx, item in enumerate(curriculum_10k):
        norm = normalize_vi_keep_tones(item["targetText"])
        unit_counts[item["contentUnit"]] += 1
        mode_counts[item["interactionMode"]] += 1
        topic_counts[item["topic"]] += 1
        for band in item["ageBands"]:
            age_counts[band] += 1
        if norm in audio_target_set:
            exact_10k_with_real_wav += 1
        elif any(tok in audio_target_set for tok in norm.split()):
            substring_root_10k_with_real_wav += 1
        if idx > 0:
            prev = curriculum_10k[idx - 1]
            if (unit_rank[prev["contentUnit"]], prev["syllableCount"]) > (unit_rank[item["contentUnit"]], item["syllableCount"]):
                sort_inversions_in_raw_10k += 1

    seed_wav_missing = 0
    for s in curated_seeds:
        if s.get("modelAudio"):
            path = ROOT / "apps" / "web" / "public" / s["modelAudio"].lstrip("/")
            if not path.is_file():
                seed_wav_missing += 1

    focus_initials = {
        k: {
            **v,
            "accuracy": round(v["matched"] / max(1, v["total"]), 4),
        }
        for k, v in sorted(initial_stats.items())
        if k in {"l", "n", "tr", "ch", "s", "x", "r", "d", "gi", "ng", "ngh", "c", "b", "t", "m", "h", "v", "đ"}
    }
    tone_summary = {
        k: {
            **v,
            "accuracy": round(v["matched"] / max(1, v["total"]), 4),
        }
        for k, v in tone_stats.items()
    }

    sorted_latencies = sorted(latencies)
    p50 = sorted_latencies[len(sorted_latencies) // 2] if sorted_latencies else 0.0
    p95 = sorted_latencies[min(len(sorted_latencies) - 1, int(len(sorted_latencies) * 0.95))] if sorted_latencies else 0.0

    report = {
        "schemaVersion": 1,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "evidenceKind": "REAL_MODEL_SMOKE_CURATED_ADULT_CC0_159_AND_10K_AUDIT",
        "childBenchmarkStatus": "NOT_VERIFIED_NO_CHILD_CONSENT_DATASET",
        "model": "phowhisper-tiny-vi-short",
        "elapsedSeconds": round(time.perf_counter() - started, 2),
        "curatedWavAudit": {
            "totalWavs": len(manifest_items),
            "sha256Matches": len(manifest_items) - sha_mismatches,
            "sha256Mismatches": sha_mismatches,
            "qualityOkCount": quality_ok_count,
            "zeroClippingCount": zero_clipping_count,
            "vadSpeechDetectedCount": vad_detected_count,
            "minDurationSec": round(min(durations), 3) if durations else 0.0,
            "maxDurationSec": round(max(durations), 3) if durations else 0.0,
            "exactToneNormalizedMatchCount": exact_norm_match,
            "exactToneNormalizedMatchRate": round(exact_norm_match / max(1, len(manifest_items)), 4),
            "baseMatchIgnoringToneCount": toneless_base_match,
            "baseMatchIgnoringToneRate": round(toneless_base_match / max(1, len(manifest_items)), 4),
            "latencyMs": {"p50": round(p50, 2), "p95": round(p95, 2)},
            "toneAccuracy": tone_summary,
            "focusInitialAccuracy": focus_initials,
            "mismatchCount": len(mismatches),
            "mismatchesSample": mismatches[:40],
        },
        "curriculum10kCrossMap": {
            "total10kItems": len(curriculum_10k),
            "curatedApprovedSeeds": len(curated_seeds),
            "curatedSeedMissingWavsOnDisk": seed_wav_missing,
            "byContentUnit": dict(unit_counts),
            "byInteractionMode": dict(mode_counts),
            "byAgeBand": dict(age_counts),
            "topicCount": len(topic_counts),
            "exactTargetMatchIn159Wavs": exact_10k_with_real_wav,
            "rootSyllableOverlapWith159Wavs": substring_root_10k_with_real_wav,
            "pedagogicalSortInversionsInRawStride20Order": sort_inversions_in_raw_10k,
        },
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"AUDIT_COMPLETE wavs={len(manifest_items)} sha_ok={len(manifest_items)-sha_mismatches} "
        f"vad_ok={vad_detected_count} exact={exact_norm_match}/{len(manifest_items)} "
        f"base={toneless_base_match}/{len(manifest_items)} sort_inversions_raw={sort_inversions_in_raw_10k}"
    )
    return report


if __name__ == "__main__":
    audit_all()
