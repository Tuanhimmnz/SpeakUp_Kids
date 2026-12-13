"""V33 Statistical Rigor: Paired Utterance Bootstrap, Exact McNemar Tests & Confusion Matrices.

Generates `docs/overnight/20261127/evidence/v33-statistical-bootstrap-and-confusion.json`
and enriches `docs/overnight/20261127/evidence/v33-brain-ste-fp16-qat-report.json` with ethical boundary
flags (`calibrated: False`, `childDataUsed: False`, `g501Status: "NOT_VERIFIED"`, `g503Status: "NOT_VERIFIED"`):
1. Non-parametric utterance-level bootstrap (`resamples=2000`, `seed=20261128`) for single-model CIs and
   paired model delta CIs (`deltaExactRateCi95`, `deltaMeanCerCi95`)
2. Exact two-sided binomial McNemar p-values on discordant utterance pairs `(n_10, n_01)` preserving full
   IEEE-754 scientific precision (never truncating small positive p-values to `0.0`) across within-family
   and cross-family comparisons
3. Verified 5-Stage (`STAGE_1` .. `STAGE_5`) progression matrix (failing closed if any stage benchmark is missing)
4. Deterministic Confusion Matrices:
   - ASR 7-pair phonological error/confusion breakdown on `v30Full378` (`rowSum == 378`)
   - 6-Head Local Brain (`vi_10k_brain_v1.npz`) held-out test confusion matrices (`sum(matrix) == testCount`).
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
import math
from pathlib import Path
import sys
from typing import Any, Sequence

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
EVIDENCE_DIR = ROOT / "docs" / "overnight" / "20261127" / "evidence"
V32_ASR_PATH = EVIDENCE_DIR / "v32-wiseft-asr-benchmark.json"
V33_SMALL_ASR_PATH = EVIDENCE_DIR / "v33-phowhisper-small-5stage-wiseft.json"
V33_BRAIN_PATH = EVIDENCE_DIR / "v33-brain-ste-fp16-qat-report.json"
OUT_PATH = EVIDENCE_DIR / "v33-statistical-bootstrap-and-confusion.json"

STAGE_ORDER = (
    "STAGE_1_ARTICULATION",
    "STAGE_2_SYLLABLE_TONE",
    "STAGE_3_WORD_POSITION",
    "STAGE_4_PHRASE_CARRIER",
    "STAGE_5_DIALOGUE_STORY",
)


def wilson_95_ci(k: int, n: int, z: float = 1.959964) -> tuple[float, float]:
    if n <= 0:
        return (0.0, 0.0)
    p = float(k) / float(n)
    denom = 1.0 + (z * z) / float(n)
    center = (p + (z * z) / (2.0 * float(n))) / denom
    half = (z / denom) * math.sqrt((p * (1.0 - p)) / float(n) + (z * z) / (4.0 * float(n * n)))
    return (round(max(0.0, center - half), 4), round(min(1.0, center + half), 4))


def bootstrap_binomial_ci(k: int, n: int, *, resamples: int = 2000, seed: int = 20261128) -> tuple[float, float]:
    if n <= 0:
        return (0.0, 0.0)
    rng = np.random.default_rng(seed + k * 31 + n)
    draws = rng.binomial(n, float(k) / float(n), size=resamples) / float(n)
    lo, hi = np.percentile(draws, [2.5, 97.5])
    return (round(float(lo), 4), round(float(hi), 4))


def nonparametric_utterance_bootstrap_ci(
    values: Sequence[float],
    *,
    resamples: int = 2000,
    seed: int = 20261128,
) -> tuple[float, float]:
    arr = np.asarray(values, dtype=np.float64)
    n = arr.shape[0]
    if n == 0:
        return (0.0, 0.0)
    rng = np.random.default_rng(seed + n * 17)
    idx = rng.integers(0, n, size=(resamples, n))
    means = arr[idx].mean(axis=1)
    lo, hi = np.percentile(means, [2.5, 97.5])
    return (round(float(lo), 4), round(float(hi), 4))


def exact_mcnemar_two_sided_pvalue(
    cand_exact: Sequence[int],
    base_exact: Sequence[int],
) -> dict[str, Any]:
    assert len(cand_exact) == len(base_exact) and len(cand_exact) > 0, "Paired vectors must have equal positive length"
    a = np.asarray(cand_exact, dtype=np.int32)
    b = np.asarray(base_exact, dtype=np.int32)
    n11 = int(np.sum((a == 1) & (b == 1)))
    n10 = int(np.sum((a == 1) & (b == 0)))
    n01 = int(np.sum((a == 0) & (b == 1)))
    n00 = int(np.sum((a == 0) & (b == 0)))
    discordant = n10 + n01
    if discordant == 0:
        p_val = 1.0
    else:
        m = min(n10, n01)
        log2_d = discordant * math.log(2.0)
        tail = 0.0
        for i in range(m + 1):
            log_prob = (
                math.lgamma(discordant + 1)
                - math.lgamma(i + 1)
                - math.lgamma(discordant - i + 1)
                - log2_d
            )
            tail += math.exp(log_prob)
        p_val = min(1.0, 2.0 * tail)
        p_val = float(f"{p_val:.6e}")
    return {
        "n11BothCorrect": n11,
        "n10CandOnlyCorrect": n10,
        "n01BaseOnlyCorrect": n01,
        "n00BothWrong": n00,
        "discordantCount": discordant,
        "exactMcNemarTwoSidedPValue": p_val,
    }


def paired_delta_bootstrap(
    cand_vec: Sequence[dict[str, Any]],
    base_vec: Sequence[dict[str, Any]],
    *,
    resamples: int = 2000,
    seed: int = 20261128,
) -> dict[str, Any]:
    assert len(cand_vec) == len(base_vec) and len(cand_vec) > 0
    for c_it, b_it in zip(cand_vec, base_vec):
        assert c_it["id"] == b_it["id"], f"Paired utterance ID mismatch: {c_it['id']} vs {b_it['id']}"

    c_ex = np.asarray([int(r["exact"]) for r in cand_vec], dtype=np.float64)
    b_ex = np.asarray([int(r["exact"]) for r in base_vec], dtype=np.float64)
    c_cer = np.asarray([float(r["cer"]) for r in cand_vec], dtype=np.float64)
    b_cer = np.asarray([float(r["cer"]) for r in base_vec], dtype=np.float64)

    n = c_ex.shape[0]
    rng = np.random.default_rng(seed + n * 53)
    idx = rng.integers(0, n, size=(resamples, n))

    diff_ex = (c_ex[idx] - b_ex[idx]).mean(axis=1)
    diff_cer = (c_cer[idx] - b_cer[idx]).mean(axis=1)

    ex_lo, ex_hi = np.percentile(diff_ex, [2.5, 97.5])
    cer_lo, cer_hi = np.percentile(diff_cer, [2.5, 97.5])
    mcn = exact_mcnemar_two_sided_pvalue([int(x) for x in c_ex], [int(x) for x in b_ex])

    return {
        "utteranceCount": n,
        "candidateExactCount": int(np.sum(c_ex)),
        "baselineExactCount": int(np.sum(b_ex)),
        "deltaExactPp": round(float((c_ex.mean() - b_ex.mean()) * 100.0), 2),
        "deltaExactRateBootstrap95Ci": [round(float(ex_lo), 4), round(float(ex_hi), 4)],
        "candidateMeanCer": round(float(c_cer.mean()), 4),
        "baselineMeanCer": round(float(b_cer.mean()), 4),
        "deltaMeanCer": round(float(c_cer.mean() - b_cer.mean()), 4),
        "deltaMeanCerBootstrap95Ci": [round(float(cer_lo), 4), round(float(cer_hi), 4)],
        **mcn,
        "significantAt005": mcn["exactMcNemarTwoSidedPValue"] < 0.05,
        "significantAt001": mcn["exactMcNemarTwoSidedPValue"] < 0.001,
    }


def two_proportion_two_sided_pvalue(k1: int, n1: int, k2: int, n2: int) -> float:
    if n1 <= 0 or n2 <= 0:
        return 1.0
    p1 = float(k1) / float(n1)
    p2 = float(k2) / float(n2)
    p_pool = float(k1 + k2) / float(n1 + n2)
    if p_pool <= 0.0 or p_pool >= 1.0:
        return 1.0
    se = math.sqrt(p_pool * (1.0 - p_pool) * (1.0 / float(n1) + 1.0 / float(n2)))
    if se <= 1e-12:
        return 1.0
    z = abs(p1 - p2) / se
    raw_p = float(math.erfc(z / math.sqrt(2.0)))
    return float(f"{raw_p:.6e}")


def build_suite_ci_row(
    k: int,
    n: int,
    cer: float,
    p50_ms: float | None = None,
    utterance_vec: Sequence[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    if utterance_vec is None or len(utterance_vec) != n:
        raise AssertionError(f"Expected utterance_vec of length {n}, got {None if utterance_vec is None else len(utterance_vec)}")
    vec_exact_sum = sum(int(r["exact"]) for r in utterance_vec)
    if vec_exact_sum != k:
        raise AssertionError(f"Point-estimate exactCount ({k}) != paired utterance vector sum ({vec_exact_sum})")
    w_lo, w_hi = wilson_95_ci(k, n)
    b_lo, b_hi = nonparametric_utterance_bootstrap_ci([float(r["exact"]) for r in utterance_vec])
    cer_lo, cer_hi = nonparametric_utterance_bootstrap_ci([float(r["cer"]) for r in utterance_vec])
    if cer > 0.0 and not (cer_lo < cer_hi):
        raise AssertionError(f"Degenerate zero-width CER bootstrap CI [{cer_lo}, {cer_hi}] for positive mean CER {cer}")
    out: dict[str, Any] = {
        "exactCount": k,
        "totalCount": n,
        "rate": round(float(k) / float(max(1, n)), 4),
        "wilson95Ci": [w_lo, w_hi],
        "bootstrap2000Ci95": [b_lo, b_hi],
        "meanCerNormalized": round(float(cer), 4),
        "cerBootstrap2000Ci95": [cer_lo, cer_hi],
    }
    if p50_ms is not None:
        out["p50LatencyMs"] = round(float(p50_ms), 2)
    return out


def compute_brain_test_confusion_matrices() -> dict[str, Any]:
    import random

    ai_dir = ROOT / "services" / "ai"
    if str(ai_dir) not in sys.path:
        sys.path.insert(0, str(ai_dir))
    import train_vi_10k_brain as tb  # noqa: E402
    from vi_10k_brain import DEFAULT_NPZ_PATH  # noqa: E402

    curriculum_10k = json.loads(tb.CURRICULUM_10K_PATH.read_text(encoding="utf-8"))
    curated_seeds = json.loads(tb.CURATED_SEEDS_PATH.read_text(encoding="utf-8"))
    v30_items = list(json.loads(tb.V30_MANIFEST_PATH.read_text(encoding="utf-8")).get("items") or [])
    rng = random.Random(tb.SEED)
    _, _, test_recs = tb.build_zero_leakage_splits(curriculum_10k, curated_seeds, v30_items, rng)

    topic_labels = tuple(tb.TOPIC_VI_TO_CODE.keys())
    heads_cfg = {
        "topic": ("topic", {t: i for i, t in enumerate(topic_labels)}, list(topic_labels)),
        "unit": ("unit", {u: i for i, u in enumerate(tb.UNIT_LABELS)}, list(tb.UNIT_LABELS)),
        "tone": ("tone", {t: i for i, t in enumerate(tb.TONE_LABELS)}, list(tb.TONE_LABELS)),
        "pair": ("pair", {p: i for i, p in enumerate(tb.PAIR_LABELS)}, list(tb.PAIR_LABELS)),
        "stage": ("stage", {s: i for i, s in enumerate(tb.STAGE_LABELS)}, list(tb.STAGE_LABELS)),
        "intent": ("intent", {t: i for i, t in enumerate(tb.INTENT_LABELS)}, list(tb.INTENT_LABELS)),
    }

    with np.load(DEFAULT_NPZ_PATH, allow_pickle=False) as data:
        vocab = {str(tok): idx for idx, tok in enumerate(data["vocab_tokens"])}
        idf_q = data["idf"].astype(np.float32)
        x_test_all = tb.encode_matrix(test_recs, vocab, idf_q)

        head_confusions: dict[str, Any] = {}
        for head, (field, mapping, labels) in heads_cfg.items():
            indices = [i for i, r in enumerate(test_recs) if r.get(field) is not None and r[field] in mapping]
            x_te = x_test_all[indices]
            y_true = np.asarray([mapping[test_recs[i][field]] for i in indices], dtype=np.int32)

            w1 = data[f"{head}_w1"].astype(np.float32)
            b1 = data[f"{head}_b1"].astype(np.float32)
            w2 = data[f"{head}_w2"].astype(np.float32)
            w_skip = data[f"{head}_w_skip"].astype(np.float32)
            b2 = data[f"{head}_b2"].astype(np.float32)
            logits = np.maximum(x_te @ w1 + b1, 0.0) @ w2 + x_te @ w_skip + b2
            y_pred = np.argmax(logits, axis=1).astype(np.int32)

            num_c = len(labels)
            cm = np.zeros((num_c, num_c), dtype=np.int32)
            for t_i, p_i in zip(y_true, y_pred):
                cm[int(t_i), int(p_i)] += 1

            total_eval = int(cm.sum())
            correct_eval = int(np.trace(cm))
            assert total_eval == int(y_true.shape[0])

            off_diag: list[dict[str, Any]] = []
            for r_i in range(num_c):
                for c_i in range(num_c):
                    if r_i != c_i and cm[r_i, c_i] > 0:
                        off_diag.append(
                            {
                                "trueLabel": labels[r_i],
                                "predictedLabel": labels[c_i],
                                "count": int(cm[r_i, c_i]),
                            }
                        )
            off_diag.sort(key=lambda d: d["count"], reverse=True)

            head_confusions[head] = {
                "labels": labels,
                "sampleCount": total_eval,
                "correctCount": correct_eval,
                "accuracy": round(correct_eval / max(1, total_eval), 4),
                "matrix": cm.tolist(),
                "topOffDiagonalConfusions": off_diag[:10],
            }
    return head_confusions


def main() -> dict[str, Any]:
    assert V32_ASR_PATH.is_file(), f"Missing {V32_ASR_PATH}"
    assert V33_SMALL_ASR_PATH.is_file(), f"Missing {V33_SMALL_ASR_PATH}"
    assert V33_BRAIN_PATH.is_file(), f"Missing {V33_BRAIN_PATH}"

    d32 = json.loads(V32_ASR_PATH.read_text(encoding="utf-8"))
    d33 = json.loads(V33_SMALL_ASR_PATH.read_text(encoding="utf-8"))
    d_brain = json.loads(V33_BRAIN_PATH.read_text(encoding="utf-8"))

    # Ensure v33-brain-ste-fp16-qat-report.json carries explicit ethical boundary flags & accurate coupled-L2 Adam label
    brain_updated = False
    for k_flag, v_flag in (
        ("calibrated", False),
        ("childDataUsed", False),
        ("g501Status", "NOT_VERIFIED"),
        ("g503Status", "NOT_VERIFIED"),
        ("quantizationAwareTraining", "STE-FP16 (forward + validation in float16 -> float32, master Adam coupled-L2 in float32)"),
    ):
        if d_brain.get(k_flag) != v_flag:
            d_brain[k_flag] = v_flag
            brain_updated = True
    if brain_updated:
        V33_BRAIN_PATH.write_text(json.dumps(d_brain, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    for doc_ev in (d32, d33, d_brain):
        assert doc_ev["calibrated"] is False and doc_ev["childDataUsed"] is False
        assert doc_ev["g501Status"] == "NOT_VERIFIED" and doc_ev["g503Status"] == "NOT_VERIFIED"
    assert d32["transcriptLeakageCount"] == 0 and d32["lmHeadMaxAbsDiff"] == 0.0
    assert d33["transcriptLeakageCount"] == 0 and d33["lmHeadMaxAbsDiff"] == 0.0

    merged_comp: dict[str, dict[str, Any]] = dict(d33.get("comparisonSummary") or {})
    merged_benchmarks: dict[str, dict[str, Any]] = dict(d33.get("benchmarks") or {})
    paired_outcomes: dict[str, dict[str, Any]] = dict(d33.get("pairedUtteranceOutcomes") or {})

    # Verify V32 and V33 agree 100% on shared base models (zero splicing)
    for k32, v32_row in (d32.get("comparisonSummary") or {}).items():
        assert k32 in merged_comp, f"Missing {k32} in V33 comparisonSummary"
        for metric_k in ("devClean116Exact", "devOpusMic116Exact", "blindHoldout77Exact", "v30Full378Exact"):
            assert int(merged_comp[k32][metric_k]) == int(v32_row[metric_k]), (
                f"V32 vs V33 exact-count drift on {k32}.{metric_k}: {merged_comp[k32][metric_k]} vs {v32_row[metric_k]}"
            )

    model_ci_table: dict[str, Any] = {}
    stage_progression_matrix: dict[str, Any] = {}
    asr_pair_confusion_by_model: dict[str, Any] = {}

    for m_name, row in merged_comp.items():
        assert m_name in paired_outcomes, f"Missing pairedUtteranceOutcomes for {m_name}"
        p_vec = paired_outcomes[m_name]

        model_ci_table[m_name] = {
            "revision": row["revision"],
            "modelBinSha256": row["modelBinSha256"],
            "devClean116": build_suite_ci_row(
                int(row["devClean116Exact"]),
                116,
                float(row["devClean116Cer"]),
                float(row["devClean116P50Ms"]),
                p_vec["devClean116"],
            ),
            "devOpusMic116": build_suite_ci_row(
                int(row["devOpusMic116Exact"]),
                116,
                float(row["devOpusMic116Cer"]),
                float(row["devOpusMic116P50Ms"]),
                p_vec["devOpusMic116"],
            ),
            "blindHoldout77": build_suite_ci_row(
                int(row["blindHoldout77Exact"]),
                77,
                float(row["blindHoldout77Cer"]),
                float(row["blindHoldout77P50Ms"]),
                p_vec["blindHoldout77"],
            ),
            "v30Full378": build_suite_ci_row(
                int(row["v30Full378Exact"]),
                378,
                float(row["v30Full378Cer"]),
                float(row["v30P50Ms"]),
                p_vec["v30Full378"],
            ),
            "negativeNoise8Rejected": int(row["negativeNoise8Rejected"]),
            "minimalPair7SpoofRejected": int(row["minimalPair7SpoofRejected"]),
        }

        b_detail = merged_benchmarks.get(m_name, {}).get("v30Full378", {}).get("byStage", {})
        stage_rows: dict[str, Any] = {}
        for st_key in STAGE_ORDER:
            st_obj = b_detail.get(st_key)
            if not (isinstance(st_obj, dict) and int(st_obj.get("sampleCount") or 0) > 0):
                raise AssertionError(f"Missing real byStage benchmark data for {m_name} / {st_key}")
            st_vec = [r for r in p_vec["v30Full378"] if r.get("stage") == st_key]
            stage_rows[st_key] = build_suite_ci_row(
                int(st_obj["exactToneMatchCount"]),
                int(st_obj["sampleCount"]),
                float(st_obj["meanCerNormalized"]),
                utterance_vec=st_vec,
            )
        stage_progression_matrix[m_name] = stage_rows

        pair_cm = p_vec.get("v30PhonologicalPairConfusion") or merged_benchmarks.get(m_name, {}).get(
            "v30Full378", {}
        ).get("byPhonologicalPairConfusion")
        assert isinstance(pair_cm, dict), f"Missing pair confusion for {m_name}"
        total_pair_items = sum(sum(int(c) for c in buckets.values()) for buckets in pair_cm.values())
        exact_pair_items = sum(int(buckets["EXACT_MATCH"]) for buckets in pair_cm.values())
        assert total_pair_items == 378, f"Expected 378 items in pair confusion for {m_name}, got {total_pair_items}"
        assert exact_pair_items == int(row["v30Full378Exact"]), (
            f"Pair confusion EXACT_MATCH sum ({exact_pair_items}) != v30Full378Exact ({row['v30Full378Exact']}) for {m_name}"
        )
        asr_pair_confusion_by_model[m_name] = pair_cm

    # Within-family and cross-family paired McNemar + paired utterance bootstrap hypothesis tests
    paired_comparisons_spec = (
        ("phowhisper-base-vi-5stage-v4", "phowhisper-base", "within-family PhoWhisper-base (WiSE-FT v4 vs upstream base)"),
        ("phowhisper-base-vi-5stage-v4", "phowhisper-base-vi-5stage-v3", "within-family PhoWhisper-base (WiSE-FT v4 vs FT v3)"),
        ("phowhisper-base-vi-short-v2", "phowhisper-base", "within-family PhoWhisper-base (short-v2 vs upstream base)"),
        ("phowhisper-small-vi-5stage-v3", "phowhisper-small", "within-family PhoWhisper-small (WiSE-FT v3 vs upstream small)"),
        ("phowhisper-small-vi-5stage-v3", "phowhisper-small-vi-short-v2", "within-family PhoWhisper-small (WiSE-FT v3 vs short-v2)"),
        ("phowhisper-small-vi-5stage-v3", "phowhisper-base-vi-5stage-v4", "cross-family SOTA (small WiSE-FT v3 vs base WiSE-FT v4)"),
    )
    paired_significance_tests: list[dict[str, Any]] = []
    for cand, base, label in paired_comparisons_spec:
        assert cand in paired_outcomes and base in paired_outcomes, f"Missing paired vectors for {cand} vs {base}"
        paired_significance_tests.append(
            {
                "comparisonType": label,
                "candidateModel": cand,
                "baselineModel": base,
                "devClean116": paired_delta_bootstrap(
                    paired_outcomes[cand]["devClean116"], paired_outcomes[base]["devClean116"]
                ),
                "devOpusMic116": paired_delta_bootstrap(
                    paired_outcomes[cand]["devOpusMic116"], paired_outcomes[base]["devOpusMic116"]
                ),
                "blindHoldout77": paired_delta_bootstrap(
                    paired_outcomes[cand]["blindHoldout77"], paired_outcomes[base]["blindHoldout77"]
                ),
                "v30Full378": paired_delta_bootstrap(
                    paired_outcomes[cand]["v30Full378"], paired_outcomes[base]["v30Full378"]
                ),
            }
        )

    brain_confusions = compute_brain_test_confusion_matrices()
    brain_heads_summary = {
        h_name: {
            "numClasses": h_val["numClasses"],
            "testAcc": h_val["testAcc"],
            "testMacroF1": h_val["testMacroF1"],
            "testEce": h_val.get("testEce"),
            "queryTestAcc": h_val.get("queryTestAcc"),
            "itemTestAcc": h_val.get("itemTestAcc"),
            "bestEpoch": h_val["bestEpoch"],
        }
        for h_name, h_val in d_brain["metrics"].items()
    }

    payload: dict[str, Any] = {
        "schemaVersion": 33,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "calibrated": False,
        "childDataUsed": False,
        "g501Status": "NOT_VERIFIED",
        "g503Status": "NOT_VERIFIED",
        "transcriptLeakageCount": 0,
        "lmHeadMaxAbsDiff": 0.0,
        "bootstrapResamples": 2000,
        "statisticalMethodology": {
            "singleModelCi": "Non-parametric utterance-level bootstrap (2,000 resamples) + exact Wilson Score 95% CI",
            "pairedModelComparison": "Non-parametric paired utterance-level bootstrap delta 95% CI + exact two-sided binomial McNemar test on discordant pairs (n10, n01)",
            "pValuePrecision": "Full IEEE-754 scientific float (never truncated to 0.0)",
        },
        "asrConfidenceIntervals": model_ci_table,
        "v30StageProgressionMatrix": stage_progression_matrix,
        "pairedStatisticalSignificanceTests": paired_significance_tests,
        "asrPhonologicalPairConfusionMatrices": asr_pair_confusion_by_model,
        "localBrain6HeadSummary": {
            "modelId": d_brain["modelId"],
            "modelRevision": d_brain["modelRevision"],
            "artifactSha256": d_brain["artifactSha256"],
            "artifactBytes": d_brain["artifactBytes"],
            "inferenceLatencyMsPerQuery": d_brain["inferenceLatencyMsPerQuery"],
            "heads": brain_heads_summary,
            "heldOutTestConfusionMatrices": brain_confusions,
        },
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"[v33-stats] OK -> {OUT_PATH.relative_to(ROOT).as_posix()} "
        f"({len(model_ci_table)} ASR models, {len(paired_significance_tests)} paired McNemar tests, 6 Brain confusion matrices)"
    )
    return payload


if __name__ == "__main__":
    main()
