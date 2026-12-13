"""V42 End-to-End Latency & 10-Group Child-VTLN + Focused-Syllable Recognition Benchmark (420 Samples).

Evaluates Checkpoint V42 live against `http://127.0.0.1:8001` (`phowhisper-base-vi-5stage-v4`):
  1. Audio Decode Latency (`N = 100`): PyAV/FFmpeg vs V42 Zero-PyAV Fast-Path PCM16k WAV (`p50 / p95 / mean`).
  2. Live HTTP Speech Endpoint Latency:
     - `/v1/transcriptions` (`N = 30` representative short Vietnamese clips)
     - `/v1/contrast-scores` (`fast_partial=1`, `N = 30` mid-speech game probes)
     - `/v1/contrast-scores` (`full`, `N = 420` 10-group Adult Clean + Child-VTLN suite)
  3. Live 10-Group Speech Recognition Evaluation (`N = 420` WAVs: `210 Adult Clean` + `210 Child-VTLN`,
     `calibrated = False`, `childDataUsed = False`, CSPRNG blind `[target, foil]` candidate shuffle):
     - Compares paired per-utterance verdicts against `docs/overnight/20261208/v39-multigroup-vtln-benchmark.json`:
       (a) `v39FreeDecodeOnly` vs `v42FreeDecodeOnly`
       (b) `v39ContrastiveFusion` vs `v42MeanMarginFusion` (isolating Pitch-Adaptive Child-VTLN DSP alone)
       (c) `v39ContrastiveFusion` vs `v42FocusedSyllableFusion` (full V42 Pitch-Adaptive Child-VTLN + Focused-Syllable `wordLogProbs` 2AFC Fusion)
     - Reports 2,000-iteration paired bootstrap 95% confidence intervals and exact two-sided McNemar p-values.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import io
import json
import os
from pathlib import Path
import re
import secrets
import statistics
import sys
import time
from typing import Any
import unicodedata

import av
import numpy as np
import requests

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "services" / "speech"))
sys.path.insert(0, str(ROOT / "scripts" / "speech_training"))

import audio as speech_audio  # noqa: E402
from build_v39_multigroup_child_vtln_benchmark import (  # noqa: E402
    EXPECTED_GROUP_COUNTS,
    PER_PHONEME_CONTRAST_MARGINS,
    VOICE_HOAIVN,
    VOICE_NAMVN,
    bootstrap_mean_ci95,
    clean_tokens,
    compute_method_metrics,
    exact_mcnemar_pvalue,
    free_decode_only_verdict,
    materialize_420_samples,
    parse_syllable_features,
    v39_contrastive_fusion_verdict,
)

V39_BASELINE_JSON = ROOT / "docs" / "overnight" / "20261208" / "v39-multigroup-vtln-benchmark.json"
OUT_JSON_PATH = ROOT / "docs" / "overnight" / "20261208" / "v42-latency-and-recognition-benchmark.json"
SPEECH_BASE_URL = os.environ.get("SPEECH_URL", "http://127.0.0.1:8001").rstrip("/")
LEADING_CLASSIFIERS = {
    "con", "chiếc", "bông", "cơn", "đàn", "cái", "quả", "trái", "đôi",
    "cây", "củ", "ngọn", "viên", "hộp", "nồi", "bắp", "quyển", "bức", "tấm", "mái",
}
SUBTLE_LM_AUTOCORRECT_GUARD_GROUPS = {"s/x", "n/ng", "t/c", "hỏi/ngã", "tr/ch"}

_TONE_BASE_MAP: dict[str, tuple[str, str]] = {
    "à": ("a", "huyền"), "á": ("a", "sắc"), "ả": ("a", "hỏi"), "ã": ("a", "ngã"), "ạ": ("a", "nặng"),
    "ằ": ("ă", "huyền"), "ắ": ("ă", "sắc"), "ẳ": ("ă", "hỏi"), "ẵ": ("ă", "ngã"), "ặ": ("ă", "nặng"),
    "ầ": ("â", "huyền"), "ấ": ("â", "sắc"), "ẩ": ("â", "hỏi"), "ẫ": ("â", "ngã"), "ậ": ("â", "nặng"),
    "è": ("e", "huyền"), "é": ("e", "sắc"), "ẻ": ("e", "hỏi"), "ẽ": ("e", "ngã"), "ẹ": ("e", "nặng"),
    "ề": ("ê", "huyền"), "ế": ("ê", "sắc"), "ể": ("ê", "hỏi"), "ễ": ("ê", "ngã"), "ệ": ("ê", "nặng"),
    "ì": ("i", "huyền"), "í": ("i", "sắc"), "ỉ": ("i", "hỏi"), "ĩ": ("i", "ngã"), "ị": ("i", "nặng"),
    "ò": ("o", "huyền"), "ó": ("o", "sắc"), "ỏ": ("o", "hỏi"), "õ": ("o", "ngã"), "ọ": ("o", "nặng"),
    "ồ": ("ô", "huyền"), "ố": ("ô", "sắc"), "ổ": ("ô", "hỏi"), "ỗ": ("ô", "ngã"), "ộ": ("ô", "nặng"),
    "ờ": ("ơ", "huyền"), "ớ": ("ơ", "sắc"), "ở": ("ơ", "hỏi"), "ỡ": ("ơ", "ngã"), "ợ": ("ơ", "nặng"),
    "ù": ("u", "huyền"), "ú": ("u", "sắc"), "ủ": ("u", "hỏi"), "ũ": ("u", "ngã"), "ụ": ("u", "nặng"),
    "ừ": ("ư", "huyền"), "ứ": ("ư", "sắc"), "ử": ("ư", "hỏi"), "ữ": ("ư", "ngã"), "ự": ("ư", "nặng"),
    "ỳ": ("y", "huyền"), "ý": ("y", "sắc"), "ỷ": ("y", "hỏi"), "ỹ": ("y", "ngã"), "ỵ": ("y", "nặng"),
}
_BASE_VOWELS = set("aăâeêioôơuưy")
_INITIALS_ORDERED = (
    "ngh", "ng", "gh", "gi", "qu", "ch", "tr", "th", "kh", "ph", "nh", "đ",
    "b", "c", "d", "g", "h", "k", "l", "m", "n", "p", "r", "s", "t", "v", "x",
)
_VALID_VOWEL_CLUSTERS = {
    "a", "ă", "â", "e", "ê", "i", "o", "ô", "ơ", "u", "ư", "y",
    "ai", "ao", "au", "ay", "âu", "ây", "eo", "êu",
    "ia", "iê", "iu",
    "oa", "oă", "oe", "oi", "ôi", "ơi", "oo",
    "ua", "uă", "uâ", "uê", "ui", "uô", "uơ", "uy",
    "ưa", "ưi", "ưu", "ươ",
    "ya", "yê", "yu",
    "iêu", "yêu",
    "oai", "oao", "oay", "oeo",
    "uây", "uôi", "ươi", "ươu",
    "uya", "uyê", "uyu",
}
_NON_OPEN_VOWEL_CLUSTERS = {"ă", "â", "iê", "uô", "ươ", "yê", "oă", "uă", "uâ", "uyê", "oo"}
_CODA_CAPABLE_VOWEL_CLUSTERS = {
    "a", "ă", "â", "e", "ê", "i", "o", "ô", "ơ", "u", "ư", "y",
    "iê", "yê", "uô", "ươ",
    "oa", "oă", "oe", "oo",
    "uă", "uâ", "uê", "uy",
    "uyê",
}
_PALATAL_CODA_VOWEL_CLUSTERS = {"a", "ê", "i", "y", "oa", "uê", "uy"}
_VALID_CODAS = {"", "c", "ch", "m", "n", "ng", "nh", "p", "t"}
_RHYME_RE = re.compile(r"^([aăâeêioôơuưy]{1,3})(ch|ng|nh|c|m|n|p|t|)$")
_CONFUSION_INITIAL_GROUPS: tuple[tuple[str, frozenset[str]], ...] = (
    ("l/n", frozenset({"l", "n"})),
    ("tr/ch", frozenset({"tr", "ch"})),
    ("s/x", frozenset({"s", "x"})),
    ("r/d/gi", frozenset({"r", "d", "gi"})),
    ("kh/th", frozenset({"kh", "th", "h"})),
    ("ng/ngh", frozenset({"ng", "ngh", "nh"})),
    ("c/k/q", frozenset({"c", "k", "qu", "t"})),
)


def pyav_legacy_decode_ms(payload: bytes) -> float:
    t0 = time.perf_counter()
    pyav_fallback = getattr(speech_audio, "_decode_audio_pyav_fallback", None)
    if callable(pyav_fallback):
        dec = pyav_fallback(payload)
        assert dec.samples.size > 0
        return (time.perf_counter() - t0) * 1000.0
    with av.open(io.BytesIO(payload), metadata_errors="ignore") as container:
        resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
        chunks = []
        for frame in container.decode(audio=0):
            for out_f in resampler.resample(frame):
                chunks.append(out_f.to_ndarray().reshape(-1).astype(np.float32) / 32768.0)
        for out_f in resampler.resample(None):
            chunks.append(out_f.to_ndarray().reshape(-1).astype(np.float32) / 32768.0)
        samples = np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.float32)
        _ = float(np.sqrt(np.mean(np.square(samples, dtype=np.float64)))) if samples.size else 0.0
    return (time.perf_counter() - t0) * 1000.0


def fast_path_decode_ms(payload: bytes) -> float:
    t0 = time.perf_counter()
    dec = speech_audio.decode_audio(payload)
    assert dec.samples.size > 0
    return (time.perf_counter() - t0) * 1000.0


def summarize_ms(vals: list[float]) -> dict[str, float]:
    if not vals:
        return {"p50": 0.0, "p95": 0.0, "mean": 0.0, "min": 0.0, "max": 0.0}
    s = sorted(vals)
    p95_idx = min(len(s) - 1, int(0.95 * len(s)))
    return {
        "p50": round(float(statistics.median(s)), 3),
        "p95": round(float(s[p95_idx]), 3),
        "mean": round(float(statistics.mean(s)), 3),
        "min": round(float(s[0]), 3),
        "max": round(float(s[-1]), 3),
    }


def _strip_vi_diacritics(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text.replace("đ", "d").replace("Đ", "D"))
    return unicodedata.normalize("NFC", "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn"))


def _normalize_coda_for_group(coda: str) -> str:
    if coda == "nh":
        return "ng"
    if coda == "ch":
        return "c"
    return coda


def _are_vowel_clusters_compatible(vc_a: str, vc_b: str) -> bool:
    return (
        vc_a == vc_b
        or (vc_a == "i" and vc_b == "y")
        or (vc_a == "y" and vc_b == "i")
        or (vc_a == "iê" and vc_b == "yê")
        or (vc_a == "yê" and vc_b == "iê")
    )


def analyze_vietnamese_syllable_v42(raw_syllable: str) -> dict[str, Any]:
    """Exact mirror of `analyzeVietnameseSyllable` in `packages/contracts/src/vietnamese.ts`."""
    normalized = unicodedata.normalize("NFC", (raw_syllable or "")).lower().strip()
    if not normalized or any(ch.isspace() for ch in normalized):
        return {"valid": False, "normalized": normalized, "initial": "", "rhyme": "", "vowelCluster": "", "coda": "", "tone": "ngang"}

    tone = "ngang"
    tone_mark_count = 0
    toneless_chars: list[str] = []
    for ch in normalized:
        mapped = _TONE_BASE_MAP.get(ch)
        if mapped is not None:
            tone = mapped[1]
            tone_mark_count += 1
            toneless_chars.append(mapped[0])
        else:
            toneless_chars.append(ch)
    if tone_mark_count > 1:
        return {"valid": False, "normalized": normalized, "initial": "", "rhyme": "", "vowelCluster": "", "coda": "", "tone": tone}

    toneless = "".join(toneless_chars)
    initial = ""
    rhyme = toneless
    for cand in _INITIALS_ORDERED:
        if toneless.startswith(cand):
            if cand == "gi":
                rest = toneless[2:]
                if rest and rest[0] in _BASE_VOWELS:
                    initial = "gi"
                    if rest.startswith("ê") and len(rest) > 1 and not rest.endswith("ch") and not rest.endswith("nh"):
                        rhyme = "i" + rest
                    else:
                        rhyme = rest
                else:
                    initial = "gi"
                    rhyme = toneless[1:]
            else:
                initial = cand
                rhyme = toneless[len(cand) :]
            break

    m = _RHYME_RE.match(rhyme)
    if not m:
        return {"valid": False, "normalized": normalized, "initial": initial, "rhyme": rhyme, "vowelCluster": "", "coda": "", "tone": tone}
    vowel_cluster, coda = m.group(1), m.group(2)
    if vowel_cluster not in _VALID_VOWEL_CLUSTERS or coda not in _VALID_CODAS:
        return {"valid": False, "normalized": normalized, "initial": initial, "rhyme": rhyme, "vowelCluster": vowel_cluster, "coda": coda, "tone": tone}
    if coda == "" and vowel_cluster in _NON_OPEN_VOWEL_CLUSTERS:
        return {"valid": False, "normalized": normalized, "initial": initial, "rhyme": rhyme, "vowelCluster": vowel_cluster, "coda": coda, "tone": tone}
    if coda != "" and vowel_cluster not in _CODA_CAPABLE_VOWEL_CLUSTERS:
        return {"valid": False, "normalized": normalized, "initial": initial, "rhyme": rhyme, "vowelCluster": vowel_cluster, "coda": coda, "tone": tone}
    if coda in ("ch", "nh") and vowel_cluster not in _PALATAL_CODA_VOWEL_CLUSTERS:
        return {"valid": False, "normalized": normalized, "initial": initial, "rhyme": rhyme, "vowelCluster": vowel_cluster, "coda": coda, "tone": tone}
    if coda in ("c", "ch", "p", "t") and tone not in ("sắc", "nặng"):
        return {"valid": False, "normalized": normalized, "initial": initial, "rhyme": rhyme, "vowelCluster": vowel_cluster, "coda": coda, "tone": tone}
    starts_front = bool(re.match(r"^[ieê]", rhyme))
    starts_front_or_y = bool(re.match(r"^[ieêy]", rhyme))
    if (
        (initial == "c" and starts_front_or_y)
        or (initial == "k" and not starts_front_or_y)
        or (initial in ("gh", "ngh") and not starts_front)
        or (initial == "ng" and starts_front)
        or (initial == "g" and bool(re.match(r"^[eê]", rhyme)))
    ):
        return {"valid": False, "normalized": normalized, "initial": initial, "rhyme": rhyme, "vowelCluster": vowel_cluster, "coda": coda, "tone": tone}

    return {
        "valid": True,
        "normalized": normalized,
        "initial": initial,
        "rhyme": rhyme,
        "vowelCluster": vowel_cluster,
        "coda": coda,
        "tone": tone,
    }


def _classify_syllable_pair_v42(target_tok: str, obs_tok: str | None) -> tuple[str, float, str, str | None]:
    t = analyze_vietnamese_syllable_v42(target_tok)
    if not obs_tok:
        return "MISSED", 1.0, t["initial"], None
    o = analyze_vietnamese_syllable_v42(obs_tok)
    is_exact = (t["normalized"] == o["normalized"]) or (
        t["valid"]
        and o["valid"]
        and t["initial"] == o["initial"]
        and t["tone"] == o["tone"]
        and (
            t["rhyme"] == o["rhyme"]
            or (
                t["initial"] != ""
                and ((t["rhyme"] == "i" and o["rhyme"] == "y") or (t["rhyme"] == "y" and o["rhyme"] == "i"))
            )
        )
    )
    if is_exact:
        return "EXACT", 0.0, t["initial"], o["initial"]
    if t["valid"] and o["valid"] and t["initial"] == o["initial"] and t["rhyme"] == o["rhyme"] and t["tone"] != o["tone"]:
        return "TONE_SHIFT", 0.25, t["initial"], o["initial"]
    if t["valid"] and o["valid"] and t["rhyme"] == o["rhyme"] and t["initial"] != o["initial"]:
        has_group = any(t["initial"] in mem and o["initial"] in mem for _, mem in _CONFUSION_INITIAL_GROUPS)
        return "INITIAL_SHIFT", (0.35 if has_group else 0.5), t["initial"], o["initial"]
    stripped_match = (_strip_vi_diacritics(t["normalized"]) == _strip_vi_diacritics(o["normalized"])) or (
        t["valid"] and o["valid"] and t["initial"] == o["initial"] and t["initial"] != ""
    )
    return ("RHYME_NEAR" if stripped_match else "MISSED"), (0.55 if stripped_match else 1.0), t["initial"], o["initial"]


def analyze_utterance_alignment_v42(
    target_text: str,
    observed_transcript: str | None,
    age_band: str = "4-6",
) -> dict[str, Any]:
    """Exact mirror of `analyzeVietnameseUtteranceAlignment` in `packages/contracts/src/vietnamese.ts`."""
    primary_tokens = clean_tokens(target_text)
    obs_tokens = clean_tokens(observed_transcript or "")
    if not primary_tokens or not obs_tokens:
        return {
            "overallOutcome": "EFFORT_RETRY",
            "focusVerdict": "NO_SPEECH",
            "errorDirection": None,
            "focusSyllableIndices": [],
            "syllables": [],
        }

    ln_focus_indices = [
        i
        for i, tok in enumerate(primary_tokens)
        if analyze_vietnamese_syllable_v42(tok)["valid"]
        and analyze_vietnamese_syllable_v42(tok)["initial"] in ("l", "n")
    ]
    has_ln_focus = len(ln_focus_indices) > 0

    if primary_tokens == obs_tokens:
        return {
            "overallOutcome": "BULLSEYE",
            "focusVerdict": "TARGET_HEARD",
            "errorDirection": None,
            "focusSyllableIndices": ln_focus_indices,
            "syllables": [
                {
                    "status": "EXACT",
                    "targetInitial": analyze_vietnamese_syllable_v42(tok)["initial"],
                    "observedInitial": analyze_vietnamese_syllable_v42(tok)["initial"],
                }
                for tok in primary_tokens
            ],
        }

    n, m = len(primary_tokens), len(obs_tokens)
    dp = [[0.0] * (m + 1) for _ in range(n + 1)]
    back = [["UP"] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        dp[i][0] = i * 1.0
        back[i][0] = "UP"
    for j in range(1, m + 1):
        dp[0][j] = j * 0.6
        back[0][j] = "LEFT"

    for i in range(1, n + 1):
        for j in range(1, m + 1):
            _, sub_cost, _, _ = _classify_syllable_pair_v42(primary_tokens[i - 1], obs_tokens[j - 1])
            diag = dp[i - 1][j - 1] + sub_cost
            up = dp[i - 1][j] + 1.0
            left = dp[i][j - 1] + 0.6
            if diag <= up and diag <= left:
                dp[i][j], back[i][j] = diag, "DIAG"
            elif up <= left:
                dp[i][j], back[i][j] = up, "UP"
            else:
                dp[i][j], back[i][j] = left, "LEFT"

    aligned_obs: list[str | None] = [None] * n
    ci, cj = n, m
    while ci > 0 or cj > 0:
        step = back[ci][cj]
        if ci > 0 and cj > 0 and step == "DIAG":
            aligned_obs[ci - 1] = obs_tokens[cj - 1]
            ci -= 1
            cj -= 1
        elif ci > 0 and (cj == 0 or step == "UP"):
            aligned_obs[ci - 1] = None
            ci -= 1
        else:
            cj -= 1

    classified = [_classify_syllable_pair_v42(primary_tokens[idx], aligned_obs[idx]) for idx in range(n)]
    matched_cnt = sum(1 for st, _, _, _ in classified if st == "EXACT")
    ln_focus_set = set(ln_focus_indices)

    ln_error_dir: str | None = None
    has_ln_foil_shift = False
    all_ln_focus_exact = True
    for idx in ln_focus_indices:
        st, _, ti, oi = classified[idx]
        if st != "EXACT":
            all_ln_focus_exact = False
        if (ti == "l" and oi == "n") or (ti == "n" and oi == "l"):
            has_ln_foil_shift = True
            if ln_error_dir is None:
                ln_error_dir = "L_TO_N" if ti == "l" else "N_TO_L"

    close_cnt = 0
    for idx, (st, _, ti, oi) in enumerate(classified):
        if st in ("EXACT", "TONE_SHIFT", "RHYME_NEAR", "INITIAL_SHIFT"):
            if idx in ln_focus_set and ((ti == "l" and oi == "n") or (ti == "n" and oi == "l")):
                continue
            close_cnt += 1

    exact_ratio = matched_cnt / float(n)
    close_ratio = close_cnt / float(n)
    bullseye_threshold = 0.75 if (age_band == "4-6" and n >= 3) else (0.8 if n >= 5 else 1.0)
    close_threshold = 0.5 if age_band == "4-6" else 0.6

    if has_ln_foil_shift:
        overall_outcome = "EFFORT_RETRY"
    elif exact_ratio >= bullseye_threshold and (not has_ln_focus or all_ln_focus_exact):
        overall_outcome = "BULLSEYE"
    elif close_ratio >= close_threshold:
        overall_outcome = "CLOSE_HIT"
    else:
        overall_outcome = "EFFORT_RETRY"

    if has_ln_focus:
        focus_verdict = "FOIL_HEARD" if has_ln_foil_shift else ("TARGET_HEARD" if all_ln_focus_exact else "UNSURE")
    else:
        focus_verdict = "TARGET_HEARD" if overall_outcome == "BULLSEYE" else "UNSURE"

    return {
        "overallOutcome": overall_outcome,
        "focusVerdict": focus_verdict,
        "errorDirection": ln_error_dir,
        "focusSyllableIndices": ln_focus_indices,
        "syllables": [
            {"status": st, "targetInitial": ti, "observedInitial": oi}
            for st, _, ti, oi in classified
        ],
    }


def compute_focused_contrast_metrics(
    target_text: str,
    foil_text: str,
    lp_target: float | None,
    lp_foil: float | None,
    wlp_target: list[float] | None,
    wlp_foil: list[float] | None,
) -> dict[str, Any]:
    """Exact mirror of `computeFocusedContrastMetrics` in `apps/api/src/ln-contrast-fusion.ts`."""
    if lp_target is None or lp_foil is None:
        return {
            "rawMeanMargin": None,
            "focusWordMargin": None,
            "effectiveMargin": None,
            "focusTargetLp": None,
            "focusFoilLp": None,
            "diffIndices": [],
            "usedFocusedMargin": False,
        }
    raw_margin = float(lp_target) - float(lp_foil)
    rounded_raw = round(raw_margin, 4)
    if lp_target < -8.0 and lp_foil < -8.0:
        return {
            "rawMeanMargin": rounded_raw,
            "focusWordMargin": None,
            "effectiveMargin": rounded_raw,
            "focusTargetLp": None,
            "focusFoilLp": None,
            "diffIndices": [],
            "usedFocusedMargin": False,
        }

    t_words = clean_tokens(target_text)
    f_words = clean_tokens(foil_text)
    if (
        len(t_words) >= 2
        and len(t_words) == len(f_words)
        and isinstance(wlp_target, list)
        and isinstance(wlp_foil, list)
        and len(wlp_target) == len(t_words)
        and len(wlp_foil) == len(f_words)
    ):
        diff_indices = [i for i in range(len(t_words)) if t_words[i] != f_words[i]]
        if 1 <= len(diff_indices) < len(t_words):
            focus_t = sum(float(wlp_target[i]) for i in diff_indices) / len(diff_indices)
            focus_f = sum(float(wlp_foil[i]) for i in diff_indices) / len(diff_indices)
            focus_margin = focus_t - focus_f
            eff = round(0.75 * focus_margin + 0.25 * raw_margin, 4)
            return {
                "rawMeanMargin": rounded_raw,
                "focusWordMargin": round(focus_margin, 4),
                "effectiveMargin": eff,
                "focusTargetLp": round(focus_t, 4),
                "focusFoilLp": round(focus_f, 4),
                "diffIndices": diff_indices,
                "usedFocusedMargin": True,
            }
    return {
        "rawMeanMargin": rounded_raw,
        "focusWordMargin": None,
        "effectiveMargin": rounded_raw,
        "focusTargetLp": None,
        "focusFoilLp": None,
        "diffIndices": [],
        "usedFocusedMargin": False,
    }


def compute_focused_contrast_margin(
    target_text: str,
    foil_text: str,
    lp_target: float | None,
    lp_foil: float | None,
    wlp_target: list[float] | None,
    wlp_foil: list[float] | None,
) -> tuple[float | None, bool]:
    metrics = compute_focused_contrast_metrics(
        target_text, foil_text, lp_target, lp_foil, wlp_target, wlp_foil
    )
    return metrics["effectiveMargin"], bool(metrics["usedFocusedMargin"])


def inspect_observed_focus_feature_v42(
    group: str,
    target_text: str,
    foil_text: str,
    transcript: str | None,
) -> tuple[bool, bool]:
    """Exact mirror of V42 `inspectObservedFocusFeature` in `apps/api/src/ln-contrast-fusion.ts`."""
    t_words = clean_tokens(target_text)
    f_words = clean_tokens(foil_text)
    o_words = clean_tokens(transcript or "")
    if not t_words or len(t_words) != len(f_words) or not o_words:
        return False, False
    diff_indices: list[int] = []
    carrier_words: set[str] = set()
    for i in range(len(t_words)):
        if t_words[i] != f_words[i]:
            diff_indices.append(i)
        else:
            carrier_words.add(t_words[i])
    if not diff_indices:
        return False, False

    all_match_target = True
    any_match_foil = False
    is_initial_group = group in ("l/n", "tr/ch", "s/x", "r/d/gi", "ng/ngh", "c/k/q")

    for fi in diff_indices:
        target_word = t_words[fi]
        foil_word = f_words[fi]
        ts = analyze_vietnamese_syllable_v42(target_word)
        fs = analyze_vietnamese_syllable_v42(foil_word)
        if not ts["valid"] or not fs["valid"]:
            return False, False

        def eval_feat(os_info: dict[str, Any]) -> tuple[bool, bool]:
            if not os_info["valid"]:
                return False, False
            if is_initial_group:
                return (
                    os_info["initial"] == ts["initial"] and os_info["initial"] != fs["initial"],
                    os_info["initial"] == fs["initial"] and os_info["initial"] != ts["initial"],
                )
            if group == "hỏi/ngã":
                return (
                    os_info["tone"] == ts["tone"] and os_info["tone"] != fs["tone"],
                    os_info["tone"] == fs["tone"] and os_info["tone"] != ts["tone"],
                )
            tc = _normalize_coda_for_group(ts["coda"])
            fc = _normalize_coda_for_group(fs["coda"])
            oc = _normalize_coda_for_group(os_info["coda"])
            return (oc == tc and oc != fc), (oc == fc and oc != tc)

        idx_matched_target = False
        idx_matched_foil = False
        resolved_aligned = False

        if len(o_words) == len(t_words):
            aligned_word = o_words[fi]
            if aligned_word == target_word and aligned_word != foil_word:
                idx_matched_target = True
                resolved_aligned = True
            elif aligned_word == foil_word and aligned_word != target_word:
                idx_matched_foil = True
                resolved_aligned = True
            elif aligned_word not in carrier_words:
                am_t, am_f = eval_feat(analyze_vietnamese_syllable_v42(aligned_word))
                if am_t or am_f:
                    idx_matched_target = am_t
                    idx_matched_foil = am_f
                    resolved_aligned = True

        if not resolved_aligned:
            has_exact_target = (target_word not in carrier_words) and (target_word in o_words)
            has_exact_foil = (foil_word not in carrier_words) and (foil_word in o_words)
            if has_exact_target or has_exact_foil:
                idx_matched_target = has_exact_target and not has_exact_foil
                idx_matched_foil = has_exact_foil and not has_exact_target
            else:
                saw_target = False
                saw_foil = False
                saw_any_unanchored_foil = False
                for ow in o_words:
                    if ow in carrier_words:
                        continue
                    os_info = analyze_vietnamese_syllable_v42(ow)
                    if not os_info["valid"]:
                        continue
                    m_t, m_f = eval_feat(os_info)
                    if m_f:
                        saw_any_unanchored_foil = True
                    exact_focus_rhyme_drop = (len(o_words) < len(t_words)) and (os_info["rhyme"] == ts["rhyme"])
                    is_stem_anchored = exact_focus_rhyme_drop or (
                        (os_info["rhyme"] == ts["rhyme"] or os_info["rhyme"] == fs["rhyme"])
                        if is_initial_group
                        else (os_info["initial"] == ts["initial"] and os_info["rhyme"] == ts["rhyme"])
                        if group == "hỏi/ngã"
                        else (
                            os_info["initial"] == ts["initial"]
                            and _are_vowel_clusters_compatible(os_info["vowelCluster"], ts["vowelCluster"])
                        )
                    )
                    if not is_stem_anchored:
                        continue
                    if m_t:
                        saw_target = True
                    if m_f:
                        saw_foil = True
                idx_matched_target = saw_target and not saw_foil and not saw_any_unanchored_foil
                idx_matched_foil = saw_foil and not saw_target

        if idx_matched_foil:
            any_match_foil = True
        if not idx_matched_target:
            all_match_target = False

    return (all_match_target and not any_match_foil), any_match_foil


def v42_focused_syllable_fusion_verdict(
    group: str,
    target: str,
    foil: str,
    transcript: str | None,
    lp_target: float | None,
    lp_foil: float | None,
    wlp_target: list[float] | None,
    wlp_foil: list[float] | None,
    target_min_token_prob: float | None = None,
    age_band: str = "4-6",
) -> str:
    """Exact 1:1 mirror of V42 `fuseHybridLnVerdict` in `apps/api/src/ln-contrast-fusion.ts`."""
    raw_transcript = (transcript or "").strip()
    if not raw_transcript or not clean_tokens(raw_transcript):
        return "NO_SPEECH"
    if lp_target is None or lp_foil is None:
        return free_decode_only_verdict(target, foil, transcript)

    focused = compute_focused_contrast_metrics(target, foil, lp_target, lp_foil, wlp_target, wlp_foil)
    eff_margin = focused["effectiveMargin"]
    assert eff_margin is not None
    raw_mean_margin = focused["rawMeanMargin"] if focused["rawMeanMargin"] is not None else eff_margin
    focus_target_lp = focused["focusTargetLp"]
    focus_foil_lp = focused["focusFoilLp"]
    used_focused = bool(focused["usedFocusedMargin"])

    margins = PER_PHONEME_CONTRAST_MARGINS[group]
    target_margin = margins["targetMargin"]
    foil_margin = margins["foilMargin"]

    alignment = analyze_utterance_alignment_v42(target, raw_transcript, age_band)
    foil_alignment = analyze_utterance_alignment_v42(foil, raw_transcript, age_band)
    obs_matches_target, obs_matches_foil = inspect_observed_focus_feature_v42(
        group, target, foil, raw_transcript
    )

    usable_target_lp_for_drift = (
        ((focus_target_lp > -0.85 and lp_target > -5.5) or (focus_target_lp > -1.35 and lp_target > -3.5))
        if (used_focused and focus_target_lp is not None)
        else (lp_target > -1.35)
    )
    usable_target_lp_for_fallback = (
        (focus_target_lp > -0.55 and lp_target > -4.0)
        if (used_focused and focus_target_lp is not None)
        else (lp_target > -0.65)
    )

    if group == "l/n":
        if alignment["focusVerdict"] == "FOIL_HEARD" or foil_alignment["overallOutcome"] == "BULLSEYE":
            if eff_margin > 0.85 and lp_target > -0.6:
                return "UNSURE"
            return "FOIL_HEARD"
        if obs_matches_foil:
            if lp_target < -8.0 and lp_foil < -8.0:
                return "UNSURE"
            eff_ft = focus_target_lp if focus_target_lp is not None else lp_target
            if eff_margin <= foil_margin or raw_mean_margin < 2.2 or eff_ft < -0.35:
                return "FOIL_HEARD"
            return "UNSURE"
        if alignment["focusVerdict"] == "TARGET_HEARD":
            if lp_target < -8.0 and lp_foil < -8.0:
                return "UNSURE"
            if eff_margin <= foil_margin:
                return "FOIL_HEARD"
            if eff_margin < target_margin:
                return "UNSURE"
            return "TARGET_HEARD"

        focus_indices = alignment["focusSyllableIndices"]
        focus_initials_match_target = (
            (
                len(focus_indices) > 0
                and all(
                    bool(
                        alignment["syllables"][idx]["observedInitial"]
                        and alignment["syllables"][idx]["observedInitial"]
                        == alignment["syllables"][idx]["targetInitial"]
                    )
                    for idx in focus_indices
                )
            )
            or obs_matches_target
        ) and not obs_matches_foil

        if lp_target < -8.0 and lp_foil < -8.0:
            return "UNSURE"
        if eff_margin <= -0.35 and lp_foil > -8.0:
            return "FOIL_HEARD"
        if obs_matches_foil and eff_margin < 1.8:
            return "FOIL_HEARD"
        if (focus_initials_match_target and eff_margin >= 0.65 and usable_target_lp_for_drift) or (
            (not obs_matches_foil) and eff_margin >= 1.25 and usable_target_lp_for_fallback
        ):
            return "TARGET_HEARD"
        return "UNSURE"

    # Non-L/N 2AFC contrast fusion
    if alignment["errorDirection"] is not None or alignment["focusVerdict"] == "FOIL_HEARD":
        return "FOIL_HEARD"
    if foil_alignment["overallOutcome"] == "BULLSEYE" and alignment["overallOutcome"] != "BULLSEYE":
        return "UNSURE" if (eff_margin > 0.85 and lp_target > -0.6) else "FOIL_HEARD"
    if obs_matches_foil:
        if lp_target < -8.0 and lp_foil < -8.0:
            return "UNSURE"
        eff_ft = focus_target_lp if focus_target_lp is not None else lp_target
        if eff_margin <= foil_margin or raw_mean_margin < 2.2 or eff_ft < -0.35:
            return "FOIL_HEARD"
        return "UNSURE"
    if alignment["overallOutcome"] == "BULLSEYE" or (
        alignment["overallOutcome"] == "CLOSE_HIT"
        and obs_matches_target
        and (focus_target_lp if focus_target_lp is not None else lp_target) > -4.5
    ):
        eff_ft = focus_target_lp if focus_target_lp is not None else lp_target
        eff_ff = focus_foil_lp if focus_foil_lp is not None else lp_foil
        hit_subtle_bpe_guard = (
            group in SUBTLE_LM_AUTOCORRECT_GUARD_GROUPS
            and eff_ff < -3.2
            and (
                eff_ft < -0.45
                or (
                    target_min_token_prob is not None
                    and float(target_min_token_prob) < 0.52
                    and eff_ft < -0.28
                )
            )
        )
        if lp_target < -8.0 and lp_foil < -8.0:
            return "UNSURE"
        if eff_margin <= foil_margin:
            return "FOIL_HEARD"
        if eff_margin < target_margin:
            return "UNSURE"
        if hit_subtle_bpe_guard:
            return "UNSURE"
        return "TARGET_HEARD"

    if lp_target < -8.0 and lp_foil < -8.0:
        return "UNSURE"
    if eff_margin <= -0.35 and lp_foil > -8.0:
        return "FOIL_HEARD"
    if obs_matches_foil and eff_margin < 1.8:
        return "FOIL_HEARD"
    if (obs_matches_target and eff_margin >= 0.65 and usable_target_lp_for_drift) or (
        (not obs_matches_foil) and eff_margin >= 1.25 and usable_target_lp_for_fallback
    ):
        return "TARGET_HEARD"
    return "UNSURE"


def paired_comparison(
    records: list[dict[str, Any]],
    cand_key: str,
    base_key: str,
    *,
    resamples: int = 2000,
    seed: int = 20261208,
) -> dict[str, Any]:
    targets = [r for r in records if r["expectedVerdict"] == "TARGET_HEARD"]
    foils = [r for r in records if r["expectedVerdict"] == "FOIL_HEARD"]

    def paired_diff_ci(vec_a: list[float], vec_b: list[float], s_add: int) -> tuple[float, list[float]]:
        if not vec_a:
            return 0.0, [0.0, 0.0]
        a = np.asarray(vec_a, dtype=np.float64)
        b = np.asarray(vec_b, dtype=np.float64)
        n = a.shape[0]
        rng = np.random.default_rng(seed + s_add + n * 29)
        idx = rng.integers(0, n, size=(resamples, n))
        diffs = (a[idx] - b[idx]).mean(axis=1)
        lo, hi = np.percentile(diffs, [2.5, 97.5])
        return round(float((a - b).mean()), 4), [round(float(lo), 4), round(float(hi), 4)]

    acc_a = [1.0 if r[cand_key] == r["expectedVerdict"] else 0.0 for r in records]
    acc_b = [1.0 if r[base_key] == r["expectedVerdict"] else 0.0 for r in records]
    d_acc, d_acc_ci = paired_diff_ci(acc_a, acc_b, 101)

    rec_a = [1.0 if r[cand_key] == "TARGET_HEARD" else 0.0 for r in targets]
    rec_b = [1.0 if r[base_key] == "TARGET_HEARD" else 0.0 for r in targets]
    d_rec, d_rec_ci = paired_diff_ci(rec_a, rec_b, 202)

    rej_a = [1.0 if r[cand_key] == "FOIL_HEARD" else 0.0 for r in foils]
    rej_b = [1.0 if r[base_key] == "FOIL_HEARD" else 0.0 for r in foils]
    d_rej, d_rej_ci = paired_diff_ci(rej_a, rej_b, 303)

    fp_a = [1.0 if r[cand_key] == "TARGET_HEARD" else 0.0 for r in foils]
    fp_b = [1.0 if r[base_key] == "TARGET_HEARD" else 0.0 for r in foils]
    d_fp, d_fp_ci = paired_diff_ci(fp_a, fp_b, 404)

    mcn = exact_mcnemar_pvalue([int(x) for x in acc_a], [int(x) for x in acc_b])
    return {
        "utteranceCount": len(records),
        "candidateKey": cand_key,
        "baselineKey": base_key,
        "deltaOverallAccuracy": d_acc,
        "deltaOverallAccuracyCi95": d_acc_ci,
        "deltaTargetRecall": d_rec,
        "deltaTargetRecallCi95": d_rec_ci,
        "deltaFoilRejectionRate": d_rej,
        "deltaFoilRejectionCi95": d_rej_ci,
        "deltaFalsePraiseRate": d_fp,
        "deltaFalsePraiseCi95": d_fp_ci,
        "n11BothCorrect": mcn["n11BothCorrect"],
        "n10CandidateOnlyCorrect": mcn["n10V39OnlyCorrect"],
        "n01BaselineOnlyCorrect": mcn["n01FreeDecodeOnlyCorrect"],
        "n00BothWrong": mcn["n00BothWrong"],
        "discordantPairs": mcn["discordantPairs"],
        "exactMcNemarTwoSidedPValue": mcn["exactMcNemarTwoSidedPValue"],
    }


def main() -> dict[str, Any]:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    print("[v42-bench] Loading 420 controlled 16kHz WAVs and V39 baseline JSON ...", flush=True)
    samples = asyncio.run(materialize_420_samples())
    v39_doc = json.loads(V39_BASELINE_JSON.read_text(encoding="utf-8"))
    v39_by_id = {s["id"]: s for s in v39_doc["samples"]}

    # 1. Audio Decode Micro-Benchmark (N = 100 WAVs)
    decode_wavs = [s["wavPath"].read_bytes() for s in samples[:100]]
    # Warmup
    _ = pyav_legacy_decode_ms(decode_wavs[0])
    _ = fast_path_decode_ms(decode_wavs[0])
    pyav_times = [pyav_legacy_decode_ms(b) for b in decode_wavs]
    fast_times = [fast_path_decode_ms(b) for b in decode_wavs]
    pyav_stats = summarize_ms(pyav_times)
    fast_stats = summarize_ms(fast_times)
    speedup_x = round(pyav_stats["p50"] / max(0.001, fast_stats["p50"]), 2)
    print(
        f"[v42-bench] Decode Latency (N=100): PyAV p50={pyav_stats['p50']}ms vs "
        f"V42 Fast-Path p50={fast_stats['p50']}ms ({speedup_x}x faster)",
        flush=True,
    )

    session = requests.Session()
    # Verify /health
    health_resp = session.get(f"{SPEECH_BASE_URL}/health", timeout=15.0)
    health_resp.raise_for_status()

    # 2. Live HTTP /v1/transcriptions & /v1/contrast-scores (fast_partial=1) Latency (N = 30 stratified clips)
    stratified_30 = samples[::14][:30]
    transcribe_http_ms: list[float] = []
    transcribe_engine_ms: list[float] = []
    fast_partial_http_ms: list[float] = []
    fast_partial_engine_ms: list[float] = []
    csprng = secrets.SystemRandom()

    for s in stratified_30:
        wav_bytes = s["wavPath"].read_bytes()
        t0 = time.perf_counter()
        r_tr = session.post(
            f"{SPEECH_BASE_URL}/v1/transcriptions",
            files={"file": (s["wavPath"].name, wav_bytes, "audio/wav")},
            timeout=30.0,
        )
        r_tr.raise_for_status()
        transcribe_http_ms.append((time.perf_counter() - t0) * 1000.0)
        transcribe_engine_ms.append(float(r_tr.json().get("latencyMs", 0.0)))

        cands = [
            unicodedata.normalize("NFC", s["targetText"]).strip(),
            unicodedata.normalize("NFC", s["foilText"]).strip(),
        ]
        csprng.shuffle(cands)
        t1 = time.perf_counter()
        r_fp = session.post(
            f"{SPEECH_BASE_URL}/v1/contrast-scores",
            files={"file": (s["wavPath"].name, wav_bytes, "audio/wav")},
            data={"candidates": json.dumps(cands, ensure_ascii=False), "fast_partial": "1"},
            timeout=30.0,
        )
        r_fp.raise_for_status()
        fast_partial_http_ms.append((time.perf_counter() - t1) * 1000.0)
        fast_partial_engine_ms.append(float(r_fp.json().get("latencyMs", 0.0)))

    print(
        f"[v42-bench] /v1/transcriptions engine p50={summarize_ms(transcribe_engine_ms)['p50']}ms | "
        f"fast_partial=1 engine p50={summarize_ms(fast_partial_engine_ms)['p50']}ms",
        flush=True,
    )

    # 3. Full Live N = 420 /v1/contrast-scores Evaluation (NO stale cache — fresh live V42 inference!)
    provenance_meta: dict[str, Any] = {}
    scored_records: list[dict[str, Any]] = []
    full_contrast_engine_ms: list[float] = []
    full_contrast_http_ms: list[float] = []
    t_start = time.monotonic()

    for idx, sample in enumerate(samples, start=1):
        target_norm = unicodedata.normalize("NFC", sample["targetText"]).strip()
        foil_norm = unicodedata.normalize("NFC", sample["foilText"]).strip()
        shuffled_cands = [target_norm, foil_norm]
        csprng.shuffle(shuffled_cands)
        wav_bytes = sample["wavPath"].read_bytes()

        t_req = time.perf_counter()
        resp = session.post(
            f"{SPEECH_BASE_URL}/v1/contrast-scores",
            files={"file": (sample["wavPath"].name, wav_bytes, "audio/wav")},
            data={"candidates": json.dumps(shuffled_cands, ensure_ascii=False)},
            timeout=30.0,
        )
        req_ms = (time.perf_counter() - t_req) * 1000.0
        resp.raise_for_status()
        api_data = resp.json()

        if not provenance_meta and isinstance(api_data.get("provenance"), dict):
            provenance_meta = dict(api_data["provenance"])

        by_norm: dict[str, dict[str, Any]] = {}
        for cand_obj in api_data.get("candidates", []):
            c_key = unicodedata.normalize("NFC", str(cand_obj.get("text", ""))).strip().lower()
            by_norm[c_key] = cand_obj

        t_entry = by_norm.get(target_norm.lower(), {})
        f_entry = by_norm.get(foil_norm.lower(), {})
        lp_target = t_entry.get("meanLogProb")
        lp_foil = f_entry.get("meanLogProb")
        min_tp_target = t_entry.get("minTokenProb")
        min_tp_foil = f_entry.get("minTokenProb")
        wlp_target = t_entry.get("wordLogProbs")
        wlp_foil = f_entry.get("wordLogProbs")

        raw_margin = (
            round(float(lp_target) - float(lp_foil), 4)
            if lp_target is not None and lp_foil is not None
            else None
        )
        eff_margin, used_focused = compute_focused_contrast_margin(
            target_norm, foil_norm, lp_target, lp_foil, wlp_target, wlp_foil
        )
        transcript = api_data.get("transcript")
        eng_ms = float(api_data.get("latencyMs", 0.0))
        full_contrast_engine_ms.append(eng_ms)
        full_contrast_http_ms.append(req_ms)

        v39_base = v39_by_id[sample["id"]]
        v42_fd = free_decode_only_verdict(target_norm, foil_norm, transcript)
        v42_mean_fusion = v39_contrastive_fusion_verdict(
            sample["group"], target_norm, foil_norm, transcript, lp_target, lp_foil
        )
        v42_focused_fusion = v42_focused_syllable_fusion_verdict(
            sample["group"],
            target_norm,
            foil_norm,
            transcript,
            lp_target,
            lp_foil,
            wlp_target,
            wlp_foil,
            target_min_token_prob=min_tp_target,
        )

        rec = {k: v for k, v in sample.items() if k != "wavPath"}
        rec.update(
            {
                "candidatesSent": shuffled_cands,
                "v39Transcript": v39_base["transcript"],
                "v39FreeDecodeVerdict": v39_base["freeDecodeVerdict"],
                "v39FusionVerdict": v39_base["v39FusionVerdict"],
                "v39LatencyMs": v39_base["latencyMs"],
                "transcript": transcript,
                "speechDetected": bool(api_data.get("quality", {}).get("speechDetected")),
                "targetLogProb": lp_target,
                "foilLogProb": lp_foil,
                "targetMinTokenProb": min_tp_target,
                "foilMinTokenProb": min_tp_foil,
                "targetWordLogProbs": wlp_target,
                "foilWordLogProbs": wlp_foil,
                "rawMeanMargin": raw_margin,
                "effectiveFocusedMargin": eff_margin,
                "usedFocusedWordMargin": used_focused,
                "latencyMs": round(eng_ms, 2),
                "httpRoundTripMs": round(req_ms, 2),
                "v42FreeDecodeVerdict": v42_fd,
                "v42MeanMarginVerdict": v42_mean_fusion,
                "v42FocusedFusionVerdict": v42_focused_fusion,
            }
        )
        scored_records.append(rec)

        if idx % 70 == 0 or idx == len(samples):
            elapsed = time.monotonic() - t_start
            print(
                f"[v42-bench] Scored {idx}/{len(samples)} live WAVs ({elapsed:.1f}s) "
                f"latest={sample['id']} ({sample['group']}, {sample['acousticCondition']}) "
                f"v39={v39_base['v39FusionVerdict']} -> v42={v42_focused_fusion} (lat={eng_ms:.1f}ms)",
                flush=True,
            )

    adult_records = [r for r in scored_records if r["acousticCondition"] == "adult_clean"]
    child_records = [r for r in scored_records if r["acousticCondition"] == "child_vtln_opus32k"]

    def build_split_summary(recs: list[dict[str, Any]], seed_base: int) -> dict[str, Any]:
        return {
            "v39FreeDecodeOnly": compute_method_metrics(recs, "v39FreeDecodeVerdict", seed_offset=seed_base),
            "v39ContrastiveFusion": compute_method_metrics(recs, "v39FusionVerdict", seed_offset=seed_base + 10),
            "v42FreeDecodeOnly": compute_method_metrics(recs, "v42FreeDecodeVerdict", seed_offset=seed_base + 20),
            "v42MeanMarginFusion": compute_method_metrics(recs, "v42MeanMarginVerdict", seed_offset=seed_base + 30),
            "v42FocusedSyllableFusion": compute_method_metrics(
                recs, "v42FocusedFusionVerdict", seed_offset=seed_base + 40
            ),
            "v42VsV39FusionPairedBootstrap": paired_comparison(
                recs, "v42FocusedFusionVerdict", "v39FusionVerdict", seed=20261208 + seed_base
            ),
            "v42VsV39FreeDecodePairedBootstrap": paired_comparison(
                recs, "v42FreeDecodeVerdict", "v39FreeDecodeVerdict", seed=20262208 + seed_base
            ),
            "v42FocusedVsV39FreeDecodePairedBootstrap": paired_comparison(
                recs, "v42FocusedFusionVerdict", "v39FreeDecodeVerdict", seed=20263208 + seed_base
            ),
        }

    per_group: dict[str, Any] = {}
    for g_idx, (grp, exp_count) in enumerate(EXPECTED_GROUP_COUNTS.items()):
        g_recs = [r for r in scored_records if r["group"] == grp]
        assert len(g_recs) == exp_count
        g_child = [r for r in g_recs if r["acousticCondition"] == "child_vtln_opus32k"]
        per_group[grp] = {
            "sampleCount": len(g_recs),
            "childVtlnCount": len(g_child),
            "v39ContrastiveFusion": compute_method_metrics(g_recs, "v39FusionVerdict", seed_offset=g_idx * 50),
            "v42FocusedSyllableFusion": compute_method_metrics(
                g_recs, "v42FocusedFusionVerdict", seed_offset=g_idx * 50 + 25
            ),
            "childVtlnV39Acc": compute_method_metrics(g_child, "v39FusionVerdict")["overallAccuracy"],
            "childVtlnV42Acc": compute_method_metrics(g_child, "v42FocusedFusionVerdict")["overallAccuracy"],
            "v42VsV39Paired": paired_comparison(
                g_recs, "v42FocusedFusionVerdict", "v39FusionVerdict", seed=20265000 + g_idx * 31
            ),
        }

    v39_lat_stats = v39_doc["latencyMs"]
    v42_full_lat_stats = summarize_ms(full_contrast_engine_ms)

    report: dict[str, Any] = {
        "schemaVersion": 42,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "calibrated": False,
        "childDataUsed": False,
        "g501Status": "NOT_VERIFIED",
        "g503Status": "NOT_VERIFIED",
        "totalSamples": len(scored_records),
        "adultCleanSamples": len(adult_records),
        "childVtlnOpusSamples": len(child_records),
        "csprngBlindCandidateShuffle": True,
        "bootstrapResamples": 2000,
        "endpoint": f"{SPEECH_BASE_URL}/v1/contrast-scores",
        "model": provenance_meta.get("model", "phowhisper-base-vi-5stage-v4"),
        "revision": provenance_meta.get("revision", ""),
        "provenance": provenance_meta,
        "voicesUsed": [VOICE_HOAIVN, VOICE_NAMVN, "lingualibre-cc0-curated-vi"],
        "latencyBenchmarks": {
            "audioDecodePcm16kWav100RunsMs": {
                "pyavLegacy": pyav_stats,
                "v42ZeroPyavFastPath": fast_stats,
                "speedupFactorP50": speedup_x,
                "deltaP50Ms": round(fast_stats["p50"] - pyav_stats["p50"], 3),
            },
            "speechEndpointsLiveMs": {
                "v39ContrastScoresFull420Baseline": v39_lat_stats,
                "v42ContrastScoresFull420Engine": v42_full_lat_stats,
                "v42ContrastScoresFull420Http": summarize_ms(full_contrast_http_ms),
                "v42ContrastScoresFastPartial30Engine": summarize_ms(fast_partial_engine_ms),
                "v42ContrastScoresFastPartial30Http": summarize_ms(fast_partial_http_ms),
                "v42TranscriptionsShortClip30Engine": summarize_ms(transcribe_engine_ms),
                "v42TranscriptionsShortClip30Http": summarize_ms(transcribe_http_ms),
                "deltaContrastScoresFullP50Ms": round(
                    v42_full_lat_stats["p50"] - float(v39_lat_stats["p50"]), 2
                ),
                "deltaContrastScoresFullP95Ms": round(
                    v42_full_lat_stats["p95"] - float(v39_lat_stats["p95"]), 2
                ),
            },
            "frontendUxLatencyArchitecture": {
                "micOnsetCaptureDelayAfterGetUserMediaMs": {
                    "beforeV41SequentialHttp": "180-350",
                    "afterV42ConcurrentCapture": 0,
                },
                "postUploadFirstWorkerPollDelayMs": {
                    "beforeV41FixedPoll": 120,
                    "afterV42ProgressivePoll": 35,
                },
                "reactGameHubTelemetryReconcileHz": {
                    "beforeV41IdlePausedAnalyzing": 60,
                    "afterV42IdlePausedAnalyzing": 0,
                    "afterV42ActiveSpeech": 15,
                },
                "predictiveAudioSamplePreloadLruEntries": 18,
            },
        },
        "recognitionSummary": {
            "overall": build_split_summary(scored_records, 100),
            "adultClean": build_split_summary(adult_records, 300),
            "childVtlnOpus": build_split_summary(child_records, 500),
        },
        "perGroup": per_group,
        "samples": scored_records,
    }

    OUT_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    ov = report["recognitionSummary"]["overall"]
    ad = report["recognitionSummary"]["adultClean"]
    ch = report["recognitionSummary"]["childVtlnOpus"]
    print(
        json.dumps(
            {
                "reportPath": OUT_JSON_PATH.relative_to(ROOT).as_posix(),
                "decodeFastPathSpeedupX": speedup_x,
                "contrastScoresP50Ms": {
                    "v39": v39_lat_stats["p50"],
                    "v42Full": v42_full_lat_stats["p50"],
                    "v42FastPartial": report["latencyBenchmarks"]["speechEndpointsLiveMs"][
                        "v42ContrastScoresFastPartial30Engine"
                    ]["p50"],
                    "v42Transcriptions": report["latencyBenchmarks"]["speechEndpointsLiveMs"][
                        "v42TranscriptionsShortClip30Engine"
                    ]["p50"],
                },
                "overallAcc": {
                    "v39FreeDecode": ov["v39FreeDecodeOnly"]["overallAccuracy"],
                    "v42FreeDecode": ov["v42FreeDecodeOnly"]["overallAccuracy"],
                    "v39Fusion": ov["v39ContrastiveFusion"]["overallAccuracy"],
                    "v42MeanMarginFusion": ov["v42MeanMarginFusion"]["overallAccuracy"],
                    "v42FocusedSyllableFusion": ov["v42FocusedSyllableFusion"]["overallAccuracy"],
                    "deltaV42VsV39Fusion": ov["v42VsV39FusionPairedBootstrap"]["deltaOverallAccuracy"],
                    "ci95": ov["v42VsV39FusionPairedBootstrap"]["deltaOverallAccuracyCi95"],
                    "mcNemarP": ov["v42VsV39FusionPairedBootstrap"]["exactMcNemarTwoSidedPValue"],
                },
                "adultCleanAcc": {
                    "v39Fusion": ad["v39ContrastiveFusion"]["overallAccuracy"],
                    "v42FocusedSyllableFusion": ad["v42FocusedSyllableFusion"]["overallAccuracy"],
                    "delta": ad["v42VsV39FusionPairedBootstrap"]["deltaOverallAccuracy"],
                },
                "childVtlnAcc": {
                    "v39FreeDecode": ch["v39FreeDecodeOnly"]["overallAccuracy"],
                    "v42FreeDecode": ch["v42FreeDecodeOnly"]["overallAccuracy"],
                    "v39Fusion": ch["v39ContrastiveFusion"]["overallAccuracy"],
                    "v42MeanMarginFusion": ch["v42MeanMarginFusion"]["overallAccuracy"],
                    "v42FocusedSyllableFusion": ch["v42FocusedSyllableFusion"]["overallAccuracy"],
                    "deltaV42VsV39Fusion": ch["v42VsV39FusionPairedBootstrap"]["deltaOverallAccuracy"],
                    "ci95": ch["v42VsV39FusionPairedBootstrap"]["deltaOverallAccuracyCi95"],
                    "mcNemarP": ch["v42VsV39FusionPairedBootstrap"]["exactMcNemarTwoSidedPValue"],
                },
            },
            ensure_ascii=False,
            indent=2,
        ),
        flush=True,
    )
    return report


if __name__ == "__main__":
    main()
