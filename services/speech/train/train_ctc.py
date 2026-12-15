"""Real GPU Fine-Tuning of Wav2Vec2 CTC + 6-Class Northern Tone Head + ONNX Int8 Export & Calibration.

Run with ``.local/venv-gpu/Scripts/python.exe services/speech/train/train_ctc.py``:
  1. Loads ``nguyenvulebinh/wav2vec2-base-vietnamese-250h`` from ``.cache/models/hf/``.
  2. Fine-tunes joint 48-phoneme CTC head + 6-class Northern Tone Head (fusing pooled Wav2Vec2
     hidden states + 5-D syllable F0 contour ``[mean, slope, curvature, min_pos, glottal_drop]``)
     on ``cuda:0`` with ``fp16`` mixed precision, speed ``0.9–1.1x``, Child-VTLN vocal-tract
     pitch/formant warping, and ``20–35 dB`` room noise augmentation.
  3. Monitors held-out ``val`` PER, Northern tone accuracy, and minimal-pair F1 every epoch.
  4. Exports ``wav2vec2_phoneme_tone.onnx``, dynamic ``int8`` ``wav2vec2_phoneme_tone.int8.onnx``
     (MatMul/Gemm quantized, preserving fp32 1D-CNN waveform fidelity & AVX2 speed),
     ``tone_classifier.onnx``, ``vocab.json``, and ``calibration.json`` (calibrated on ``val_eval``
     to keep ``falsePraiseRate <= 15%`` while maximizing F1) to
     ``.cache/models/wav2vec2-vi-north-pron-v2/``.
"""

from __future__ import annotations

import argparse
import hashlib
import inspect
import json
import math
import os
import random
import sys
import threading
import time
import wave
from pathlib import Path
from typing import Any, Sequence

import numpy as np

SPEECH_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = SPEECH_DIR.parents[1]
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from data.prepare_corpus import read_wav_mono16k, warp_child_vtln
from pron.f0_contour import extract_syllable_f0_features, resample_f0_track, track_utterance_f0, wav2vec2_num_frames
from pron.g2p_north import PHONEME_TO_ID, PHONEME_VOCAB, TONE_NAMES, g2p_phrase, get_confusion_competitors
from pron.scorer import (
    DEFAULT_PRON_MODEL_ID,
    OnnxPronunciationRuntime,
    PronunciationScorer,
    PronunciationThresholds,
    compute_rime_span,
    ctc_viterbi_forced_align,
    normalize_child_vtln_16k,
    pool_tone_span_numpy,
    trim_silence_16k,
)

try:
    import torch
    import torch.nn as nn
    import torch.nn.functional as F
    from train.tone_head import (
        OnnxAcousticExportWrapper,
        OnnxToneClassifierWrapper,
        ToneSpanClassifier,
        Wav2Vec2PhonemeToneModel,
    )

    _no_grad = torch.no_grad
except ImportError:
    torch = None  # type: ignore[assignment]
    nn = None  # type: ignore[assignment]
    F = None  # type: ignore[assignment]

    def _no_grad():  # type: ignore[misc]
        return lambda fn: fn

SAMPLE_RATE = 16000
PRETRAINED_REPO = "nguyenvulebinh/wav2vec2-base-vietnamese-250h"
FALLBACK_REPO = "facebook/wav2vec2-base"
HF_CACHE_DIR = REPO_ROOT / ".cache" / "models" / "hf"
EXPORT_DIR = REPO_ROOT / ".cache" / "models" / DEFAULT_PRON_MODEL_ID
MANIFEST_DIR = REPO_ROOT / ".local" / "data" / "manifests"


def set_seed(seed: int = 42) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def augment_waveform(
    samples: np.ndarray,
    rng: np.random.Generator,
    allow_vtln: bool = True,
) -> np.ndarray:
    """Apply speed (0.9–1.1x), Child-VTLN pitch/formant warp, and room noise (20–35 dB SNR)."""
    x = samples.astype(np.float32, copy=True)

    # 1. Child / speaker pitch & vocal-tract warp (Child-VTLN alpha in [0.83, 0.95] or male [1.03, 1.10])
    if allow_vtln:
        r_vtln = float(rng.random())
        if r_vtln < 0.36:
            alpha = float(rng.uniform(0.835, 0.945))
            x = warp_child_vtln(x, alpha=alpha, sr=SAMPLE_RATE)
        elif r_vtln < 0.46:
            alpha = float(rng.uniform(1.03, 1.10))
            x = warp_child_vtln(x, alpha=alpha, sr=SAMPLE_RATE)

    # 2. Speed perturbation in [0.90, 1.10] via fast linear interpolation
    if float(rng.random()) < 0.50 and x.size > 640:
        speed = float(rng.uniform(0.90, 1.10))
        new_len = max(480, int(round(x.size / speed)))
        grid = np.linspace(0.0, float(x.size - 1), new_len, dtype=np.float32)
        idx0 = np.floor(grid).astype(np.int32)
        idx1 = np.minimum(x.size - 1, idx0 + 1)
        frac = grid - idx0
        x = (1.0 - frac) * x[idx0] + frac * x[idx1]

    # 3. Colored room noise at SNR 20–35 dB
    if float(rng.random()) < 0.55 and x.size > 0:
        sig_rms = float(np.sqrt(np.mean(x * x)) + 1e-7)
        snr_db = float(rng.uniform(20.0, 35.0))
        noise_rms = sig_rms / (10.0 ** (snr_db / 20.0))
        white = rng.standard_normal(x.size).astype(np.float32)
        # Simple 3-tap room low-pass coloration + mic floor
        colored = 0.55 * white
        if x.size > 2:
            colored[1:] += 0.30 * white[:-1]
            colored[2:] += 0.15 * white[:-2]
        c_rms = float(np.sqrt(np.mean(colored * colored)) + 1e-7)
        x = x + colored * (noise_rms / c_rms)

    return x.astype(np.float32, copy=False)


def normalize_waveform_1d(x: np.ndarray) -> np.ndarray:
    m = float(np.mean(x))
    v = float(np.mean((x - m) ** 2))
    return ((x - m) / math.sqrt(v + 1e-7)).astype(np.float32)


def levenshtein_distance(seq_a: list[int], seq_b: list[int]) -> int:
    n, m = len(seq_a), len(seq_b)
    if n == 0:
        return m
    if m == 0:
        return n
    prev = list(range(m + 1))
    curr = [0] * (m + 1)
    for i in range(1, n + 1):
        curr[0] = i
        ai = seq_a[i - 1]
        for j in range(1, m + 1):
            cost = 0 if ai == seq_b[j - 1] else 1
            curr[j] = min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
        prev, curr = curr, prev
    return prev[m]


def ctc_greedy_decode(logits_2d: np.ndarray, valid_frames: int, blank_id: int = 0) -> list[int]:
    pred_ids = np.argmax(logits_2d[:valid_frames], axis=-1)
    collapsed: list[int] = []
    prev = -1
    for pid in pred_ids:
        p = int(pid)
        if p != prev:
            if p != blank_id:
                collapsed.append(p)
            prev = p
    return collapsed


def preload_trimmed_dataset(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Pre-load trimmed 16 kHz PCM int16 arrays into RAM so GPU training runs at 95%+ utilization."""
    loaded: list[dict[str, Any]] = []
    for r in rows:
        ap = REPO_ROOT / r["audioPath"]
        if not ap.is_file():
            continue
        try:
            samples, _ = read_wav_mono16k(ap)
        except Exception:
            continue
        trimmed, _ = trim_silence_16k(samples, SAMPLE_RATE)
        if trimmed.size < 640:
            continue
        #Verify CTC target length <= Wav2Vec2 output frames
        t_frames = wav2vec2_num_frames(trimmed.size)
        ctc_ids = [int(x) for x in r["ctcIds"]]
        if t_frames < len(ctc_ids) + 2:
            continue
        syls = g2p_phrase(r["text"])
        if len(syls) != len(r["tones"]):
            continue
        pcm_i16 = np.clip(np.round(trimmed * 32767.0), -32767, 32767).astype(np.int16)
        loaded.append(
            {
                "id": r["id"],
                "pcm_i16": pcm_i16,
                "num_samples": int(pcm_i16.size),
                "text": r["text"],
                "syllables": syls,
                "ctc_ids": ctc_ids,
                "tones": [int(t) for t in r["tones"]],
                "dialect_tag": r.get("dialectTag", "MULTI_REGION_HUMAN"),
                "source": r.get("source", ""),
            }
        )
    return loaded


def proportional_rime_spans(
    syllables: list[Any],
    valid_frames: int,
) -> list[tuple[int, int]]:
    """Compute proportional rime frame spans before CTC alignment has warmed up."""
    weights = [max(1, len(s.ctc_tokens)) for s in syllables]
    tot_w = sum(weights)
    spans: list[tuple[int, int]] = []
    acc = 0
    for s, w in zip(syllables, weights):
        sf = int(round((acc / tot_w) * valid_frames))
        acc += w
        ef = max(sf + 1, int(round((acc / tot_w) * valid_frames)))
        # Skip onset portion if consonant onset exists
        if s.initial != "∅" and (ef - sf) >= 4:
            r_sf = sf + max(1, (ef - sf) // 4)
        else:
            r_sf = sf
        spans.append((min(valid_frames - 1, r_sf), max(min(valid_frames, r_sf + 1), min(valid_frames, ef))))
    return spans


def make_length_bucketed_batches(
    items: list[dict[str, Any]],
    max_batch_seconds: float,
    max_batch_size: int,
    rng: np.random.Generator | None = None,
    north_upsample: int = 2,
) -> list[list[dict[str, Any]]]:
    """Group similarly-sized clips to minimize padding waste and VRAM usage on 6GB GPU."""
    if rng is not None:
        pool: list[dict[str, Any]] = []
        for it in items:
            if it["dialect_tag"] == "NORTH_STANDARD":
                for _ in range(max(1, north_upsample)):
                    pool.append(it)
            else:
                pool.append(it)
        noisy_keys = [it["num_samples"] + int(rng.integers(-2400, 2400)) for it in pool]
        ordered = [it for _, it in sorted(zip(noisy_keys, pool), key=lambda pair: pair[0])]
    else:
        ordered = sorted(items, key=lambda it: it["num_samples"])

    batches: list[list[dict[str, Any]]] = []
    cur: list[dict[str, Any]] = []
    cur_max_samples = 0
    max_total_samples = int(max_batch_seconds * SAMPLE_RATE)

    for it in ordered:
        cand_max = max(cur_max_samples, it["num_samples"])
        cand_len = len(cur) + 1
        if cur and (cand_len > max_batch_size or cand_max * cand_len > max_total_samples):
            batches.append(cur)
            cur = [it]
            cur_max_samples = it["num_samples"]
        else:
            cur.append(it)
            cur_max_samples = cand_max
    if cur:
        batches.append(cur)

    if rng is not None:
        rng.shuffle(batches)
    return batches


@_no_grad()
def evaluate_per_and_tone(
    model: Wav2Vec2PhonemeToneModel,
    val_items: list[dict[str, Any]],
    device: torch.device,
) -> dict[str, float]:
    model.eval()
    batches = make_length_bucketed_batches(val_items, max_batch_seconds=28.0, max_batch_size=12, rng=None)

    total_edits = 0
    total_ref_phones = 0
    tone_correct = 0
    tone_total = 0

    for batch in batches:
        wavs = [normalize_waveform_1d(it["pcm_i16"].astype(np.float32) / 32768.0) for it in batch]
        lengths = [int(w.size) for w in wavs]
        max_len = max(lengths)
        B = len(batch)

        inp = np.zeros((B, max_len), dtype=np.float32)
        mask = np.zeros((B, max_len), dtype=np.int64)
        for i, w in enumerate(wavs):
            inp[i, : w.size] = w
            mask[i, : w.size] = 1

        inp_t = torch.from_numpy(inp).to(device)
        mask_t = torch.from_numpy(mask).to(device)
        out_lens = model._get_feat_extract_output_lengths(torch.tensor(lengths, dtype=torch.long)).tolist()

        with torch.amp.autocast(device_type=device.type, enabled=(device.type == "cuda")):
            ctc_logits, tone_hidden = model(inp_t, attention_mask=mask_t)
            ctc_lp = F.log_softmax(ctc_logits.float(), dim=-1)

        ctc_lp_np = ctc_lp.cpu().numpy()
        tone_spans: list[tuple[int, int, int]] = []
        tone_f0_list: list[np.ndarray] = []
        tone_targets: list[int] = []

        for i, it in enumerate(batch):
            T_i = max(1, int(out_lens[i]))
            pred_seq = ctc_greedy_decode(ctc_lp_np[i], T_i, blank_id=0)
            ref_seq = it["ctc_ids"]
            total_edits += levenshtein_distance(pred_seq, ref_seq)
            total_ref_phones += max(1, len(ref_seq))

            syl_spans, per_toks = ctc_viterbi_forced_align(ctc_lp_np[i, :T_i], it["syllables"])
            raw_wav = it["pcm_i16"].astype(np.float32) / 32768.0
            f0_track = track_utterance_f0(raw_wav, num_frames=T_i, sr=SAMPLE_RATE)
            is_non_northern = it["dialect_tag"] != "NORTH_STANDARD"

            n_syl = len(it["syllables"])
            for s_idx, (syl, t_gold) in enumerate(zip(it["syllables"], it["tones"])):
                if is_non_northern and t_gold in (4, 5):
                    continue
                sf, ef = syl_spans[s_idx]
                toks = per_toks[s_idx]
                next_sf = per_toks[s_idx + 1][0].start_frame if (s_idx + 1 < n_syl) else None
                r_sf, r_ef = compute_rime_span(
                    syl,
                    sf,
                    ef,
                    toks,
                    ctc_log_probs=ctc_lp_np[i, :T_i],
                    f0_track=f0_track,
                    next_syl_start_frame=next_sf,
                )
                tone_spans.append((i, r_sf, r_ef))
                tone_f0_list.append(extract_syllable_f0_features(f0_track, r_sf, r_ef))
                tone_targets.append(t_gold - 1)

        if tone_spans:
            f0_t = torch.from_numpy(np.stack(tone_f0_list, axis=0)).to(device)
            t_logits = model.tone_head.classify_spans(tone_hidden.float(), tone_spans, f0_t)
            t_preds = torch.argmax(t_logits, dim=-1).cpu().tolist()
            for p, g in zip(t_preds, tone_targets):
                tone_total += 1
                if p == g:
                    tone_correct += 1

    per = total_edits / float(max(1, total_ref_phones))
    tone_acc = tone_correct / float(max(1, tone_total))
    return {
        "val_per": round(per, 4),
        "val_tone_acc": round(tone_acc, 4),
        "val_ref_phones": total_ref_phones,
        "val_tone_syllables": tone_total,
    }


def export_onnx_and_quantize(
    model: Wav2Vec2PhonemeToneModel,
    export_dir: Path,
) -> dict[str, str]:
    """Export joint Wav2Vec2 CTC + Tone model to ONNX + dynamic int8 quantized ONNX."""
    import onnx
    from onnxruntime.quantization import QuantType, quantize_dynamic

    export_dir.mkdir(parents=True, exist_ok=True)
    cpu_model = model.cpu().eval()

    acoustic_wrapper = OnnxAcousticExportWrapper(cpu_model).eval()
    tone_cls_wrapper = OnnxToneClassifierWrapper(cpu_model.tone_head.classifier).eval()

    fp32_onnx = export_dir / "wav2vec2_phoneme_tone.onnx"
    int8_onnx = export_dir / "wav2vec2_phoneme_tone.int8.onnx"
    tone_onnx = export_dir / "tone_classifier.onnx"

    dummy_wav = torch.randn(1, 16000, dtype=torch.float32)
    export_kwargs: dict[str, Any] = {
        "opset_version": 17,
        "input_names": ["input_values"],
        "output_names": ["ctc_log_probs", "tone_hidden"],
        "dynamic_axes": {
            "input_values": {0: "batch", 1: "samples"},
            "ctc_log_probs": {0: "batch", 1: "frames"},
            "tone_hidden": {0: "batch", 1: "frames"},
        },
        "do_constant_folding": True,
    }
    if "dynamo" in inspect.signature(torch.onnx.export).parameters:
        export_kwargs["dynamo"] = False

    torch.onnx.export(acoustic_wrapper, (dummy_wav,), str(fp32_onnx), **export_kwargs)
    onnx.checker.check_model(str(fp32_onnx))

    dummy_pooled = torch.randn(2, 512, dtype=torch.float32)
    dummy_f0 = torch.randn(2, 5, dtype=torch.float32)
    cls_kwargs: dict[str, Any] = {
        "opset_version": 17,
        "input_names": ["pooled_hidden", "f0_features"],
        "output_names": ["tone_log_probs"],
        "dynamic_axes": {
            "pooled_hidden": {0: "syllables"},
            "f0_features": {0: "syllables"},
            "tone_log_probs": {0: "syllables"},
        },
        "do_constant_folding": True,
    }
    if "dynamo" in inspect.signature(torch.onnx.export).parameters:
        cls_kwargs["dynamo"] = False

    torch.onnx.export(tone_cls_wrapper, (dummy_pooled, dummy_f0), str(tone_onnx), **cls_kwargs)
    onnx.checker.check_model(str(tone_onnx))

    # Quantize Transformer MatMul/Gemm layers to int8 while keeping 1D-CNN waveform layers fp32!
    quantize_dynamic(
        model_input=str(fp32_onnx),
        model_output=str(int8_onnx),
        op_types_to_quantize=["MatMul", "Gemm"],
        weight_type=QuantType.QUInt8,
    )

    vocab_payload = {
        "schemaVersion": 1,
        "modelId": DEFAULT_PRON_MODEL_ID,
        "blankId": 0,
        "vocabSize": len(PHONEME_VOCAB),
        "vocab": list(PHONEME_VOCAB),
        "tones": {str(k): v for k, v in TONE_NAMES.items()},
    }
    (export_dir / "vocab.json").write_text(
        json.dumps(vocab_payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    return {
        "fp32OnnxSha256": sha256_file(fp32_onnx),
        "int8OnnxSha256": sha256_file(int8_onnx),
        "toneClassifierOnnxSha256": sha256_file(tone_onnx),
    }


# ---------------------------------------------------------------------------------------------
# Robust (anti-overfitting) threshold calibration on val_eval ONLY.
# ---------------------------------------------------------------------------------------------
# The 5 tuned decision thresholds and their candidate grids. ``tone_margin_min`` is constrained
# to [0.15, 0.55] so the tone gate can never be tuned into a degenerate always-accept/reject corner.
CALIB_GRID: dict[str, tuple[float, ...]] = {
    "initial_margin_min": tuple(round(0.05 + 0.05 * i, 3) for i in range(14)),         # 0.05 .. 0.70
    "sx_margin_min": tuple(round(0.05 + 0.05 * i, 3) for i in range(13)),              # 0.05 .. 0.65
    "coda_deletion_margin_min": tuple(round(0.10 + 0.075 * i, 3) for i in range(14)),  # 0.10 .. 1.075
    "coda_substitution_margin_min": tuple(round(0.05 + 0.05 * i, 3) for i in range(13)),  # 0.05 .. 0.65
    "tone_margin_min": tuple(round(0.15 + 0.05 * i, 3) for i in range(9)),             # 0.15 .. 0.55
}
CALIB_DIMS: tuple[str, ...] = tuple(CALIB_GRID.keys())
CALIB_PLATEAU_TOL = 0.01
# val_eval false-praise ceiling = v2.0.0 baseline val_eval falsePraiseRate (4/47). The absolute 3.2% gate
# applies to the blind test_eval only; on val_eval it is infeasible for every code version because 3/47
# CONFUSED trials carry large positive margins (no rule is tuned to flip them).
CALIB_MAX_FALSE_PRAISE = 0.0851
CALIB_KFOLD = 5


def make_calibrated_thresholds(
    ini_min: float,
    sx_min: float,
    coda_del_min: float,
    coda_sub_min: float,
    tone_min: float,
) -> PronunciationThresholds:
    """Expand the 5 tuned thresholds into a full ``PronunciationThresholds`` (fixed GOP floors)."""
    rime_base = min(coda_del_min, coda_sub_min)
    return PronunciationThresholds(
        initial_margin_min=round(ini_min, 3),
        sx_margin_min=round(sx_min, 3),
        initial_confused_max=min(-0.02, round(min(ini_min, sx_min) - 0.30, 3)),
        initial_gop_min=-2.40,
        rime_margin_min=round(rime_base, 3),
        coda_deletion_margin_min=round(coda_del_min, 3),
        coda_substitution_margin_min=round(coda_sub_min, 3),
        rime_confused_max=-0.12,
        rime_gop_min=-2.50,
        coda_presence_min=-2.00,
        tone_margin_min=round(tone_min, 3),
        tone_confused_max=min(-0.02, round(tone_min - 0.25, 3)),
        tone_gop_min=-1.75,
        calibrated=True,
    )


def extract_calibration_records(
    scorer: PronunciationScorer,
    val_eval_rows: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Reduce every val_eval trial to threshold-independent per-trial *caps*.

    A trial is accepted (``CORRECT``) iff every syllable passes. With the GOP floors fixed, each
    syllable passes iff each tuned threshold is <= the syllable's raw margin for that unit, so a
    trial reduces to ``fixed_ok`` plus 6 caps (min over syllables): ``ini``, ``sx``, ``del``, ``sub``,
    ``oth`` (other-rime margin vs ``min(del, sub)``) and ``tone``. This gives exact parity with
    ``scorer._score_syllables_from_features`` while letting 10^6 grid points be scored in numpy.
    """
    zero_thr = PronunciationThresholds(
        initial_margin_min=0.0,
        sx_margin_min=0.0,
        initial_gop_min=-2.40,
        rime_margin_min=0.0,
        coda_deletion_margin_min=0.0,
        coda_substitution_margin_min=0.0,
        rime_gop_min=-2.50,
        coda_presence_min=-2.00,
        tone_margin_min=0.0,
        tone_gop_min=-1.75,
        calibrated=True,
    )
    saved_thr = scorer.thresholds
    records: list[dict[str, Any]] = []
    try:
        for trial in val_eval_rows:
            ap = REPO_ROOT / trial["audioPath"]
            samples, _ = read_wav_mono16k(ap)
            ctc_lp, tone_h, f0_track, trim_off = scorer._extract_features(samples)
            tls_ctx = getattr(scorer._tls, "last_audio_ctx", None)
            trimmed_ref = tls_ctx[1] if (isinstance(tls_ctx, tuple) and tls_ctx[0] == id(ctc_lp)) else None
            t_scale = tls_ctx[2] if (isinstance(tls_ctx, tuple) and tls_ctx[0] == id(ctc_lp)) else 1.0
            profile = trial.get("learnerProfile", "NORTH_STANDARD")
            syls = g2p_phrase(trial["targetText"])
            syl_spans, per_syl_toks, rime_spans, cues_list, p_mat, f_mat = scorer._prepare_candidate_alignment(
                ctc_lp, tone_h, f0_track, syls
            )
            t_lps = scorer._tone_fn(p_mat, f_mat)
            precomp = (syls, syl_spans, per_syl_toks, rime_spans, cues_list, t_lps, f_mat)

            def _run(thr: PronunciationThresholds) -> list[Any]:
                scorer.thresholds = thr
                out, _ = scorer._score_syllables_from_features(
                    ctc_lp, tone_h, f0_track, trim_off,
                    target_text=trial["targetText"], learner_profile=profile,
                    trimmed_samples=trimmed_ref, frame_time_scale=t_scale, precomputed_alignment=precomp,
                )
                return out

            # Decoupled deletion & substitution raw margins: with the other one forced to +50 the reported
            # rime margin becomes ``raw - 50`` for that kind only.
            s_zero = _run(zero_thr)
            s_del_only = _run(PronunciationThresholds(**{**zero_thr.to_dict(), "coda_substitution_margin_min": 50.0}))
            s_sub_only = _run(PronunciationThresholds(**{**zero_thr.to_dict(), "coda_deletion_margin_min": 50.0}))

            caps = {"ini": 99.0, "sx": 99.0, "del": 99.0, "sub": 99.0, "oth": 99.0, "tone": 99.0}
            fixed_ok = True
            for idx_s, syl_p in enumerate(syls):
                sz = s_zero[idx_s]
                sub_raw = s_del_only[idx_s].rime.margin + 50.0 if s_del_only[idx_s].rime.margin < -20.0 else 99.0
                del_raw = s_sub_only[idx_s].rime.margin + 50.0 if s_sub_only[idx_s].rime.margin < -20.0 else 99.0
                oth_raw = sz.rime.margin if (sub_raw > 90.0 and del_raw > 90.0) else 99.0
                has_ini_comp = any(c.focus_unit == "initial" for c in get_confusion_competitors(syl_p, profile))
                if sz.verdict == "UNCLEAR" and sz.initial.ok and sz.rime.ok and sz.tone.ok:
                    fixed_ok = False
                if sz.initial.gop < zero_thr.initial_gop_min or sz.rime.gop < zero_thr.rime_gop_min:
                    fixed_ok = False
                if sz.tone.gop < zero_thr.tone_gop_min:
                    fixed_ok = False
                if has_ini_comp:
                    key = "sx" if syl_p.initial in ("s", "x") else "ini"
                    caps[key] = min(caps[key], float(sz.initial.margin))
                elif float(sz.initial.margin) < 0.0:
                    fixed_ok = False
                caps["del"] = min(caps["del"], float(del_raw))
                caps["sub"] = min(caps["sub"], float(sub_raw))
                caps["oth"] = min(caps["oth"], float(oth_raw))
                caps["tone"] = min(caps["tone"], float(sz.tone.margin))
            records.append(
                {
                    "trialId": trial.get("trialId", ""),
                    "pairId": trial.get("pairId", trial.get("trialId", "")),
                    "gold": trial["expectedVerdict"],
                    "group": trial["group"],
                    "domain": trial.get("acousticDomain", ""),
                    "fixed_ok": bool(fixed_ok),
                    "caps": caps,
                }
            )
    finally:
        scorer.thresholds = saved_thr
    return records


def _records_to_arrays(records: list[dict[str, Any]]) -> dict[str, np.ndarray]:
    return {
        "fixed_ok": np.array([r["fixed_ok"] for r in records], dtype=bool),
        "confused": np.array([r["gold"] == "CONFUSED" for r in records], dtype=bool),
        **{k: np.array([r["caps"][k] for r in records], dtype=np.float64) for k in ("ini", "sx", "del", "sub", "oth", "tone")},
    }


def grid_confusion_counts(records: list[dict[str, Any]], mask: np.ndarray | None = None) -> dict[str, np.ndarray]:
    """Exact TP/FP/FN/TN counts over the full 5-D ``CALIB_GRID`` (arrays shaped like the grid)."""
    arr = _records_to_arrays(records)
    if mask is not None:
        arr = {k: v[mask] for k, v in arr.items()}
    g = [np.asarray(CALIB_GRID[d], dtype=np.float64) for d in CALIB_DIMS]
    shape = tuple(len(x) for x in g)
    tp = np.zeros(shape, dtype=np.int32)
    fp = np.zeros(shape, dtype=np.int32)
    fn = np.zeros(shape, dtype=np.int32)
    tn = np.zeros(shape, dtype=np.int32)
    gi, gs, gd, gsub, gt = g
    for j in range(arr["fixed_ok"].size):
        if arr["fixed_ok"][j]:
            ok_i = gi <= arr["ini"][j]
            ok_s = gs <= arr["sx"][j]
            ok_t = gt <= arr["tone"][j]
            ok_d = gd <= arr["del"][j]
            ok_sub = gsub <= arr["sub"][j]
            ok_oth = np.minimum(gd[:, None], gsub[None, :]) <= arr["oth"][j]
            ok_ds = ok_d[:, None] & ok_sub[None, :] & ok_oth
            accept = (
                ok_i[:, None, None, None, None]
                & ok_s[None, :, None, None, None]
                & ok_ds[None, None, :, :, None]
                & ok_t[None, None, None, None, :]
            )
        else:
            accept = np.zeros(shape, dtype=bool)
        if arr["confused"][j]:
            fn += accept
            tp += ~accept
        else:
            tn += accept
            fp += ~accept
    return {"tp": tp, "fp": fp, "fn": fn, "tn": tn}


def _f1_arr(tp: np.ndarray, fp: np.ndarray, fn: np.ndarray) -> np.ndarray:
    denom = 2 * tp + fp + fn
    return np.where(denom > 0, (2.0 * tp) / np.maximum(1, denom), 0.0)


def _erosion_depth(mask: np.ndarray) -> np.ndarray:
    """Index-space L1 (cross structuring element) distance from each True cell to the nearest False cell or grid edge."""
    depth = np.zeros(mask.shape, dtype=np.int32)
    cur = mask.copy()
    level = 0
    while cur.any():
        level += 1
        depth[cur] = level
        nxt = cur.copy()
        for ax in range(cur.ndim):
            n = cur.shape[ax]
            if n < 3:
                nxt[:] = False
                break
            lo = [slice(None)] * cur.ndim
            hi = [slice(None)] * cur.ndim
            mid = [slice(None)] * cur.ndim
            lo[ax], mid[ax], hi[ax] = slice(0, n - 2), slice(1, n - 1), slice(2, n)
            inner = np.zeros_like(cur)
            inner[tuple(mid)] = cur[tuple(lo)] & cur[tuple(mid)] & cur[tuple(hi)]
            nxt &= inner
        cur = nxt
    return depth


def _trial_folds(records: list[dict[str, Any]], k: int) -> np.ndarray:
    """Deterministic family/speaker-disjoint fold ids grouped by ``pairId`` (all 4 trials of a pair together)."""
    pairs = sorted({r["pairId"] for r in records})
    pair_to_fold = {p: i % k for i, p in enumerate(pairs)}
    return np.array([pair_to_fold[r["pairId"]] for r in records], dtype=np.int32)


def select_robust_thresholds(
    records: list[dict[str, Any]],
    *,
    max_false_praise_rate: float = CALIB_MAX_FALSE_PRAISE,
    plateau_tol: float = CALIB_PLATEAU_TOL,
    k_folds: int = CALIB_KFOLD,
    train_mask: np.ndarray | None = None,
) -> dict[str, Any]:
    """Max-margin plateau-centre threshold selection (replaces boundary-collapsing argmax).

    1. Score the full 5-D grid exactly on the (training) trials.
    2. Feasible set: ``falsePraiseRate <= max_false_praise_rate`` (if empty, fall back to the minimum
       achievable false-praise rate and report ``constraintRelaxed``), restricted to the LOWEST achievable
       false-praise rate inside it; tone_margin_min is in [0.15, 0.55] by grid construction.
    3. Plateau: feasible points with ``F1 >= best_F1 - plateau_tol``.
    4. Pick the plateau point with the LARGEST L1 index distance to the plateau boundary / grid edges
       (maximal margin); ties broken by the speaker/family-disjoint k-fold stability score
       ``mean_F1 - 0.5 * std_F1``, then by full-set F1, then by distance to the plateau median.
    """
    n = len(records)
    mask = np.ones(n, dtype=bool) if train_mask is None else np.asarray(train_mask, dtype=bool)
    sub_records = [r for r, m in zip(records, mask) if m]
    cnt = grid_confusion_counts(sub_records)
    tp, fp, fn, tn = cnt["tp"], cnt["fp"], cnt["fn"], cnt["tn"]
    n_conf = int(sum(1 for r in sub_records if r["gold"] == "CONFUSED"))
    f1 = _f1_arr(tp, fp, fn)
    fpr = fn / float(max(1, n_conf))

    feasible = fpr <= max_false_praise_rate + 1e-12
    relaxed = False
    if not feasible.any():
        relaxed = True
        feasible = fpr <= float(np.min(fpr)) + 1e-12
    # Prefer the lowest achievable false-praise rate inside the feasible region (safety first).
    min_fpr_feasible = float(np.min(np.where(feasible, fpr, np.inf)))
    feasible = feasible & (fpr <= min_fpr_feasible + 1e-12)
    best_f1 = float(np.max(np.where(feasible, f1, -1.0)))
    plateau = feasible & (f1 >= best_f1 - plateau_tol - 1e-12)
    depth = _erosion_depth(plateau)

    # k-fold stability score (folds grouped by pairId -> speaker & minimal-pair family disjoint)
    folds = _trial_folds(sub_records, k_folds)
    fold_f1 = []
    for f in range(k_folds):
        m = folds == f
        if not m.any():
            continue
        c = grid_confusion_counts(sub_records, mask=m)
        fold_f1.append(_f1_arr(c["tp"], c["fp"], c["fn"]))
    fold_stack = np.stack(fold_f1, axis=0)
    stab = fold_stack.mean(axis=0) - 0.5 * fold_stack.std(axis=0)

    idx_all = np.argwhere(plateau)
    med = np.median(idx_all, axis=0)
    max_depth = int(depth[plateau].max())
    cands = np.argwhere(plateau & (depth == max_depth))
    best_key = None
    best_idx = None
    for c in cands:
        t = tuple(int(v) for v in c)
        key = (round(float(stab[t]), 6), round(float(f1[t]), 6), -float(np.abs(c - med).sum()))
        if best_key is None or key > best_key:
            best_key, best_idx = key, t
    assert best_idx is not None
    chosen = {d: float(CALIB_GRID[d][best_idx[i]]) for i, d in enumerate(CALIB_DIMS)}
    plateau_ranges = {
        d: [float(CALIB_GRID[d][int(idx_all[:, i].min())]), float(CALIB_GRID[d][int(idx_all[:, i].max())])]
        for i, d in enumerate(CALIB_DIMS)
    }
    return {
        "chosen": chosen,
        "chosenIndex": list(best_idx),
        "bestF1": round(best_f1, 4),
        "chosenF1": round(float(f1[best_idx]), 4),
        "chosenFalsePraiseRate": round(float(fpr[best_idx]), 4),
        "plateauSize": int(plateau.sum()),
        "feasibleSize": int(feasible.sum()),
        "gridSize": int(f1.size),
        "plateauDepth": max_depth,
        "plateauRanges": plateau_ranges,
        "kfoldStability": round(float(stab[best_idx]), 4),
        "kfoldMeanF1": round(float(fold_stack.mean(axis=0)[best_idx]), 4),
        "kfoldStdF1": round(float(fold_stack.std(axis=0)[best_idx]), 4),
        "constraintRelaxed": relaxed,
        "maxFalsePraiseConstraint": max_false_praise_rate,
        "plateauTolerance": plateau_tol,
    }


def evaluate_records_at(records: list[dict[str, Any]], thr: PronunciationThresholds, mask: np.ndarray | None = None) -> dict[str, Any]:
    """Exact val_eval metrics (overall + per group/domain) for one threshold set from cached caps."""
    buckets: dict[str, list[int]] = {}

    def _add(key: str, gold_conf: bool, accepted: bool) -> None:
        b = buckets.setdefault(key, [0, 0, 0, 0])
        if gold_conf:
            b[2 if accepted else 0] += 1
        else:
            b[3 if accepted else 1] += 1

    rime_base = min(thr.coda_deletion_margin_min, thr.coda_substitution_margin_min)
    for j, r in enumerate(records):
        if mask is not None and not mask[j]:
            continue
        c = r["caps"]
        accepted = bool(
            r["fixed_ok"]
            and thr.initial_margin_min <= c["ini"]
            and thr.sx_margin_min <= c["sx"]
            and thr.coda_deletion_margin_min <= c["del"]
            and thr.coda_substitution_margin_min <= c["sub"]
            and rime_base <= c["oth"]
            and thr.tone_margin_min <= c["tone"]
        )
        conf = r["gold"] == "CONFUSED"
        _add("overall", conf, accepted)
        _add("group:" + r["group"], conf, accepted)
        _add("domain:" + r["domain"], conf, accepted)

    def _m(b: list[int]) -> dict[str, Any]:
        tp, fp, fn, tn = b
        prec = tp / float(max(1, tp + fp))
        rec = tp / float(max(1, tp + fn))
        f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
        return {
            "tp": tp, "fp": fp, "fn_falsePraise": fn, "tn_trueCorrect": tn,
            "precision": round(prec, 4), "recall": round(rec, 4), "f1": round(f1, 4),
            "accuracy": round((tp + tn) / float(max(1, tp + fp + fn + tn)), 4),
            "falsePraiseRate": round(fn / float(max(1, tp + fn)), 4),
        }

    return {k: _m(v) for k, v in sorted(buckets.items())}


def nested_cv_estimate(records: list[dict[str, Any]], k_folds: int = CALIB_KFOLD, **sel_kwargs: Any) -> dict[str, Any]:
    """Honest out-of-fold estimate: select thresholds on k-1 pair-disjoint folds, score the held-out fold."""
    folds = _trial_folds(records, k_folds)
    pooled = [0, 0, 0, 0]
    per_fold = []
    for f in range(k_folds):
        train = folds != f
        test = folds == f
        sel = select_robust_thresholds(records, train_mask=train, k_folds=k_folds, **sel_kwargs)
        thr = make_calibrated_thresholds(*[sel["chosen"][d] for d in CALIB_DIMS])
        m = evaluate_records_at(records, thr, mask=test)["overall"]
        pooled[0] += m["tp"]
        pooled[1] += m["fp"]
        pooled[2] += m["fn_falsePraise"]
        pooled[3] += m["tn_trueCorrect"]
        per_fold.append({"fold": f, "chosen": sel["chosen"], "heldOut": m})
    tp, fp, fn, tn = pooled
    prec = tp / float(max(1, tp + fp))
    rec = tp / float(max(1, tp + fn))
    return {
        "oofF1": round((2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0, 4),
        "oofFalsePraiseRate": round(fn / float(max(1, tp + fn)), 4),
        "oofAccuracy": round((tp + tn) / float(max(1, tp + fp + fn + tn)), 4),
        "oofCounts": {"tp": tp, "fp": fp, "fn_falsePraise": fn, "tn": tn},
        "perFold": per_fold,
    }


def calibrate_thresholds_on_val(
    export_dir: Path,
    val_eval_rows: list[dict[str, Any]],
    max_false_praise_rate: float = CALIB_MAX_FALSE_PRAISE,
    *,
    write: bool = True,
    scorer: PronunciationScorer | None = None,
) -> dict[str, Any]:
    """Calibrate decoupled GOP & DSP-fused competitor thresholds strictly on ``val_eval.jsonl``.

    Uses exact per-trial caps (runtime-parity with ``scorer._score_syllables_from_features``) and the
    max-margin plateau-centre rule of :func:`select_robust_thresholds` (falsePraiseRate <= v2.0.0 val_eval
    baseline 8.51% and lowest achievable,
    tone_margin_min in [0.15, 0.55], speaker/family-disjoint 5-fold stability tie-break), then writes
    recomputed ``validationMetrics`` for the chosen thresholds plus a nested-CV out-of-fold estimate.
    """
    if scorer is None:
        scorer = PronunciationScorer.from_model_dir(export_dir, prefer_quantized=True, intra_op_threads=4)
    records = extract_calibration_records(scorer, val_eval_rows)
    sel = select_robust_thresholds(records, max_false_praise_rate=max_false_praise_rate)
    best_thr = make_calibrated_thresholds(*[sel["chosen"][d] for d in CALIB_DIMS])
    m_all = evaluate_records_at(records, best_thr)
    cv = nested_cv_estimate(records, max_false_praise_rate=max_false_praise_rate)

    def _g(key: str) -> float:
        return float(m_all.get(key, {}).get("f1", 0.0))

    ov = m_all["overall"]
    best_metrics = {
        "valF1": ov["f1"],
        "valPrecision": ov["precision"],
        "valRecall": ov["recall"],
        "valAccuracy": ov["accuracy"],
        "valLnF1": _g("group:l_n"),
        "valSxF1": _g("group:s_x"),
        "valTrChF1": _g("group:tr_ch"),
        "valFinalCodaF1": _g("group:final_coda"),
        "valToneF1": _g("group:tone"),
        "valFalsePraiseRate": ov["falsePraiseRate"],
        "valTrueNegativeAcceptRate": round(ov["tn_trueCorrect"] / float(max(1, ov["tn_trueCorrect"] + ov["fp"])), 4),
        "valTotalTrials": len(records),
        "valNestedCvOofF1": cv["oofF1"],
        "valNestedCvOofFalsePraiseRate": cv["oofFalsePraiseRate"],
    }
    calib_payload = {
        "schemaVersion": 1,
        "modelId": DEFAULT_PRON_MODEL_ID,
        "calibratedOnSplit": "val_eval",
        "calibrationMethod": "max_margin_plateau_centre_v2.2",
        "maxFalsePraiseConstraint": max_false_praise_rate,
        "constraintNote": (
            "val_eval falsePraise ceiling = v2.0.0 baseline val_eval rate (0.0851); lowest achievable rate preferred. "
            "The absolute 0.032 gate applies to blind test_eval only (infeasible on val_eval for all code versions: "
            "3/47 CONFUSED trials have large positive margins; no rule was tuned to flip them)."
        ),
        "thresholds": best_thr.to_dict(),
        "validationMetrics": best_metrics,
        "selection": {k: v for k, v in sel.items() if k not in ("chosen", "chosenIndex")},
    }
    if write:
        (export_dir / "calibration.json").write_text(
            json.dumps(calib_payload, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
    return calib_payload


def _legacy_calibrate_thresholds_on_val(
    export_dir: Path,
    val_eval_rows: list[dict[str, Any]],
    max_false_praise_rate: float = 0.11,
) -> dict[str, Any]:
    """Legacy v2.0 argmax grid calibration (kept only for reference; collapses onto grid minima)."""
    scorer = PronunciationScorer.from_model_dir(export_dir, prefer_quantized=True, intra_op_threads=4)

    cached_trials: list[dict[str, Any]] = []
    for trial in val_eval_rows:
        ap = REPO_ROOT / trial["audioPath"]
        samples, _ = read_wav_mono16k(ap)
        ctc_lp, tone_h, f0_track, trim_off = scorer._extract_features(samples)
        tls_ctx = getattr(scorer._tls, "last_audio_ctx", None)
        trimmed_ref = tls_ctx[1] if (isinstance(tls_ctx, tuple) and tls_ctx[0] == id(ctc_lp)) else None
        t_scale = tls_ctx[2] if (isinstance(tls_ctx, tuple) and tls_ctx[0] == id(ctc_lp)) else 1.0

        syls = g2p_phrase(trial["targetText"])
        syl_spans, per_syl_toks, rime_spans, cues_list, p_mat, f_mat = scorer._prepare_candidate_alignment(
            ctc_lp,
            tone_h,
            f0_track,
            syls,
        )
        t_lps = scorer._tone_fn(p_mat, f_mat)
        cached_trials.append(
            {
                "gold": trial["expectedVerdict"],
                "group": trial["group"],
                "target_text": trial["targetText"],
                "profile": trial.get("learnerProfile", "NORTH_STANDARD"),
                "ctc_lp": ctc_lp,
                "tone_h": tone_h,
                "f0_track": f0_track,
                "trim_off": trim_off,
                "trimmed": trimmed_ref,
                "t_scale": t_scale,
                "precomp": (syls, syl_spans, per_syl_toks, rime_spans, cues_list, t_lps, f_mat),
            }
        )

    # Precompute exact per-syllable unit margins at zero-threshold reference so 3,000+ grid points
    # evaluate in < 0.2s with 100% mathematical parity with scorer._score_syllables_from_features!
    zero_thr = PronunciationThresholds(
        initial_margin_min=0.0,
        sx_margin_min=0.0,
        initial_gop_min=-2.40,
        rime_margin_min=0.0,
        coda_deletion_margin_min=0.0,
        coda_substitution_margin_min=0.0,
        rime_gop_min=-2.50,
        coda_presence_min=-2.00,
        tone_margin_min=0.0,
        tone_gop_min=-1.75,
        calibrated=True,
    )
    scorer.thresholds = zero_thr

    fast_trials: list[tuple[str, str, list[dict[str, Any]]]] = []
    for ct in cached_trials:
        syls: list[Any] = ct["precomp"][0]
        # Evaluate once with coda_deletion_margin_min=0, coda_substitution_margin_min=0 to read exact margins,
        # and once with huge coda_substitution_margin_min (+100) vs huge coda_deletion_margin_min (+100)
        # so decoupled deletion & substitution raw margins are both captured!
        scorer.thresholds = zero_thr
        s_zero, _ = scorer._score_syllables_from_features(
            ct["ctc_lp"], ct["tone_h"], ct["f0_track"], ct["trim_off"],
            target_text=ct["target_text"], learner_profile=ct["profile"],
            trimmed_samples=ct["trimmed"], frame_time_scale=ct["t_scale"], precomputed_alignment=ct["precomp"],
        )
        scorer.thresholds = PronunciationThresholds(**{**zero_thr.to_dict(), "coda_substitution_margin_min": 50.0})
        s_del_only, _ = scorer._score_syllables_from_features(
            ct["ctc_lp"], ct["tone_h"], ct["f0_track"], ct["trim_off"],
            target_text=ct["target_text"], learner_profile=ct["profile"],
            trimmed_samples=ct["trimmed"], frame_time_scale=ct["t_scale"], precomputed_alignment=ct["precomp"],
        )
        scorer.thresholds = PronunciationThresholds(**{**zero_thr.to_dict(), "coda_deletion_margin_min": 50.0})
        s_sub_only, _ = scorer._score_syllables_from_features(
            ct["ctc_lp"], ct["tone_h"], ct["f0_track"], ct["trim_off"],
            target_text=ct["target_text"], learner_profile=ct["profile"],
            trimmed_samples=ct["trimmed"], frame_time_scale=ct["t_scale"], precomputed_alignment=ct["precomp"],
        )

        syl_recs: list[dict[str, Any]] = []
        for idx_s, syl_p in enumerate(syls):
            sz = s_zero[idx_s]
            # When coda_substitution_margin_min=50, best_excess picks sub_raw - 50;
            # when coda_deletion_margin_min=50, best_excess picks del_raw - 50!
            sub_raw = s_del_only[idx_s].rime.margin + 50.0 if s_del_only[idx_s].rime.margin < -20.0 else 99.0
            del_raw = s_sub_only[idx_s].rime.margin + 50.0 if s_sub_only[idx_s].rime.margin < -20.0 else 99.0
            other_raw = sz.rime.margin if (sub_raw > 90.0 and del_raw > 90.0) else 99.0
            syl_recs.append(
                {
                    "is_sx": syl_p.initial in ("s", "x"),
                    "has_ini_comp": any(
                        c.focus_unit == "initial" for c in get_confusion_competitors(syl_p, ct["profile"])
                    ),
                    "ini_m": sz.initial.margin,
                    "ini_g": sz.initial.gop,
                    "del_m": del_raw,
                    "sub_m": sub_raw,
                    "oth_m": other_raw,
                    "rime_g": sz.rime.gop,
                    "tone_m": sz.tone.margin,
                    "tone_g": sz.tone.gop,
                    "unclear": sz.verdict == "UNCLEAR" and sz.initial.ok and sz.rime.ok and sz.tone.ok,
                }
            )
        fast_trials.append((ct["gold"], ct["group"], syl_recs))

    def _eval_thresholds(cand_thr: PronunciationThresholds) -> tuple[float, dict[str, Any]]:
        tp = fp = fn = tn = 0
        grp_counts: dict[str, list[int]] = {
            g: [0, 0, 0, 0] for g in ("l_n", "s_x", "tr_ch", "final_coda", "tone")
        }
        for gold, grp, syl_recs in fast_trials:
            all_ok = True
            for sr_d in syl_recs:
                if sr_d["unclear"]:
                    all_ok = False
                    break
                i_thr = (cand_thr.sx_margin_min if sr_d["is_sx"] else cand_thr.initial_margin_min) if sr_d["has_ini_comp"] else 0.0
                if sr_d["ini_m"] < i_thr or sr_d["ini_g"] < cand_thr.initial_gop_min:
                    all_ok = False
                    break
                if (
                    sr_d["del_m"] < cand_thr.coda_deletion_margin_min
                    or sr_d["sub_m"] < cand_thr.coda_substitution_margin_min
                    or sr_d["oth_m"] < cand_thr.rime_margin_min
                    or sr_d["rime_g"] < cand_thr.rime_gop_min
                ):
                    all_ok = False
                    break
                if sr_d["tone_m"] < cand_thr.tone_margin_min or sr_d["tone_g"] < cand_thr.tone_gop_min:
                    all_ok = False
                    break

            pred_flagged = not all_ok
            g_b = grp_counts.setdefault(grp, [0, 0, 0, 0])
            if gold == "CONFUSED":
                if pred_flagged:
                    tp += 1
                    g_b[0] += 1
                else:
                    fn += 1
                    g_b[2] += 1
            else:
                if pred_flagged:
                    fp += 1
                    g_b[1] += 1
                else:
                    tn += 1
                    g_b[3] += 1

        def _f1(b_tp: int, b_fp: int, b_fn: int) -> float:
            p = b_tp / float(max(1, b_tp + b_fp))
            r = b_tp / float(max(1, b_tp + b_fn))
            return (2.0 * p * r / (p + r)) if (p + r) > 0 else 0.0

        fpr = fn / float(max(1, tp + fn))
        prec = tp / float(max(1, tp + fp))
        rec = tp / float(max(1, tp + fn))
        f1 = _f1(tp, fp, fn)
        ln_f1 = _f1(grp_counts["l_n"][0], grp_counts["l_n"][1], grp_counts["l_n"][2])
        sx_f1 = _f1(grp_counts["s_x"][0], grp_counts["s_x"][1], grp_counts["s_x"][2])
        coda_f1 = _f1(grp_counts["final_coda"][0], grp_counts["final_coda"][1], grp_counts["final_coda"][2])
        tone_f1 = _f1(grp_counts["tone"][0], grp_counts["tone"][1], grp_counts["tone"][2])
        trch_f1 = _f1(grp_counts["tr_ch"][0], grp_counts["tr_ch"][1], grp_counts["tr_ch"][2])
        tn_rate = tn / float(max(1, tn + fp))

        mean_grp_f1 = 0.25 * ln_f1 + 0.20 * sx_f1 + 0.25 * coda_f1 + 0.20 * tone_f1 + 0.10 * trch_f1
        penalty = 0.0 if fpr <= max_false_praise_rate else -10.0 * (fpr - max_false_praise_rate)
        # Mild max-margin plateau-centering regularizer breaks exact validation ties away from boundary corners
        reg = -0.0008 * (
            (cand_thr.initial_margin_min - 0.18) ** 2
            + (cand_thr.sx_margin_min - 0.18) ** 2
            + (cand_thr.coda_deletion_margin_min - 0.28) ** 2
            + (cand_thr.coda_substitution_margin_min - 0.12) ** 2
            + (cand_thr.tone_margin_min - 0.24) ** 2
        )
        obj = 0.50 * f1 + 0.28 * mean_grp_f1 + 0.24 * tn_rate + penalty - 0.06 * fpr + reg
        metrics = {
            "valF1": round(f1, 4),
            "valPrecision": round(prec, 4),
            "valRecall": round(rec, 4),
            "valLnF1": round(ln_f1, 4),
            "valSxF1": round(sx_f1, 4),
            "valTrChF1": round(trch_f1, 4),
            "valFinalCodaF1": round(coda_f1, 4),
            "valToneF1": round(tone_f1, 4),
            "valFalsePraiseRate": round(fpr, 4),
            "valTrueNegativeAcceptRate": round(tn_rate, 4),
            "valTotalTrials": len(cached_trials),
        }
        return obj, metrics

    def _make_thr(
        ini_min: float,
        sx_min: float,
        coda_del_min: float,
        coda_sub_min: float,
        tone_min: float,
    ) -> PronunciationThresholds:
        rime_base = min(coda_del_min, coda_sub_min)
        return PronunciationThresholds(
            initial_margin_min=round(ini_min, 3),
            sx_margin_min=round(sx_min, 3),
            initial_confused_max=min(-0.02, round(min(ini_min, sx_min) - 0.30, 3)),
            initial_gop_min=-2.40,
            rime_margin_min=round(rime_base, 3),
            coda_deletion_margin_min=round(coda_del_min, 3),
            coda_substitution_margin_min=round(coda_sub_min, 3),
            rime_confused_max=-0.12,
            rime_gop_min=-2.50,
            coda_presence_min=-2.00,
            tone_margin_min=round(tone_min, 3),
            tone_confused_max=min(-0.02, round(tone_min - 0.25, 3)),
            tone_gop_min=-1.75,
            calibrated=True,
        )

    best_params = (0.30, 0.20, 0.45, 0.20, 0.25)
    best_thr = _make_thr(*best_params)
    best_obj, best_metrics = _eval_thresholds(best_thr)

    # Stage 1: Coarse 5-D grid search (strictly positive LLR margin floors >= 0.08, tone_margin_min capped <= 0.55)
    for ini_min in (0.10, 0.25, 0.45, 0.70):
        for sx_min in (0.08, 0.20, 0.40, 0.65):
            for coda_del_min in (0.20, 0.45, 0.75, 1.10):
                for coda_sub_min in (0.08, 0.20, 0.40, 0.65):
                    for tone_min in (0.12, 0.22, 0.35, 0.48, 0.55):
                        cand = _make_thr(ini_min, sx_min, coda_del_min, coda_sub_min, tone_min)
                        obj, m = _eval_thresholds(cand)
                        if obj > best_obj:
                            best_obj = obj
                            best_params = (ini_min, sx_min, coda_del_min, coda_sub_min, tone_min)
                            best_thr = cand
                            best_metrics = m

    # Stage 2: Fine coordinate refinement around coarse optimum (positive floors, tone_margin_min <= 0.55)
    fine_grids = [
        sorted({max(0.08, round(best_params[0] + d, 3)) for d in (-0.20, -0.10, -0.05, 0.0, 0.05, 0.10, 0.20)}),
        sorted({max(0.08, round(best_params[1] + d, 3)) for d in (-0.15, -0.08, -0.04, 0.0, 0.04, 0.08, 0.15)}),
        sorted({max(0.20, round(best_params[2] + d, 3)) for d in (-0.25, -0.12, 0.0, 0.12, 0.25)}),
        sorted({max(0.08, round(best_params[3] + d, 3)) for d in (-0.20, -0.10, -0.05, 0.0, 0.05, 0.10, 0.20)}),
        sorted({min(0.55, max(0.12, round(best_params[4] + d, 3))) for d in (-0.15, -0.08, -0.04, 0.0, 0.04, 0.08, 0.15)}),
    ]
    cur_p = list(best_params)
    for _pass in range(2):
        for dim in range(5):
            for val in fine_grids[dim]:
                trial_p = list(cur_p)
                trial_p[dim] = val
                cand = _make_thr(*trial_p)
                obj, m = _eval_thresholds(cand)
                if obj > best_obj:
                    best_obj = obj
                    cur_p = trial_p
                    best_thr = cand
                    best_metrics = m

    calib_payload = {
        "schemaVersion": 1,
        "modelId": DEFAULT_PRON_MODEL_ID,
        "calibratedOnSplit": "val_eval",
        "maxFalsePraiseConstraint": 0.15,
        "thresholds": best_thr.to_dict(),
        "validationMetrics": best_metrics,
    }
    (export_dir / "calibration.json").write_text(
        json.dumps(calib_payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return calib_payload


def _macro_f1_6class(preds: Sequence[int], golds: Sequence[int]) -> float:
    f1s: list[float] = []
    for c in range(6):
        tp = sum(1 for p, g in zip(preds, golds) if p == c and g == c)
        fp = sum(1 for p, g in zip(preds, golds) if p == c and g != c)
        fn = sum(1 for p, g in zip(preds, golds) if p != c and g == c)
        denom = 2 * tp + fp + fn
        f1s.append((2.0 * tp / float(denom)) if denom > 0 else 0.0)
    return float(sum(f1s) / 6.0)


def _add_colored_room_noise_16k(samples: np.ndarray, snr_db: float, rng: np.random.Generator) -> np.ndarray:
    x = samples.astype(np.float32, copy=True)
    if x.size == 0:
        return x
    sig_rms = float(np.sqrt(np.mean(x * x)) + 1e-7)
    noise_rms = sig_rms / (10.0 ** (snr_db / 20.0))
    white = rng.standard_normal(x.size).astype(np.float32)
    colored = 0.55 * white
    if x.size > 2:
        colored[1:] += 0.30 * white[:-1]
        colored[2:] += 0.15 * white[:-2]
    c_rms = float(np.sqrt(np.mean(colored * colored)) + 1e-7)
    return (x + colored * (noise_rms / c_rms)).astype(np.float32, copy=False)


def refit_tone_classifier_only(
    export_dir: Path,
    epochs: int = 12,
    *,
    output_onnx_path: Path | None = None,
    cache_npz_path: Path | None = None,
    la_tau: float = 0.25,
    non_north_mass_ratio: float = 1.10,
    timbre_dropout: float = 0.15,
    l2_anchor: float = 0.50,
    lr: float = 8.0e-5,
    warm_start_onnx: Path | None = None,
    recalibrate: bool = False,
) -> dict[str, Any]:
    """Re-fit ``ToneSpanClassifier`` on frozen ``int8`` ``tone_hidden`` + recovered full-vowel
    ``compute_rime_span`` + 1D-Viterbi F0 features strictly on ``train.jsonl``.

    Design invariants:
      - Keeps ``NORTH_STANDARD`` ``{4, 5}`` pure (never trains on Southern-merged ``HUMAN_CC0`` / ``MULTI_REGION_HUMAN`` ``{4, 5}``).
      - Retains ONLY ``(4, 5, 6)`` spans from Child-VTLN and colored room-noise augmentation passes.
      - Balances non-North ``{1, 2, 3, 6}`` weight mass to ``<= 1.2x`` of North ``{1, 2, 3, 6}`` mass.
      - Applies timbre dropout on ``pooled_hidden[:, :256]`` and Logit-Adjusted Cross-Entropy
        (``LA-CE``, ``gamma = 0``, zero Focal Loss).
      - Validates solely on ``val.jsonl`` (3,169 spans incl. ``HUMAN_CC0``) + ``val_eval.jsonl``
        with locked ``calibration.json`` by default (``recalibrate=False``).
    """
    from concurrent.futures import ThreadPoolExecutor
    import onnx
    from onnx import numpy_helper
    from pron.g2p_north import CHECKED_CODAS, CONSONANT_CODAS
    from pron.f0_contour import extract_syllable_tone_cues
    from pron.scorer import _apply_northern_tone_cues_fusion

    non_north_mass_ratio = min(1.20, max(0.20, float(non_north_mass_ratio)))
    set_seed(2026)
    device = torch.device("cuda:0" if torch.cuda.is_available() else "cpu")
    target_onnx_path = output_onnx_path if output_onnx_path is not None else (export_dir / "tone_classifier.onnx")

    train_rows = load_jsonl(MANIFEST_DIR / "train.jsonl")
    val_rows = load_jsonl(MANIFEST_DIR / "val.jsonl")
    val_eval_rows = load_jsonl(MANIFEST_DIR / "val_eval.jsonl")

    tls = threading.local()

    def _get_rt() -> OnnxPronunciationRuntime:
        rt = getattr(tls, "rt", None)
        if rt is None:
            rt = OnnxPronunciationRuntime(export_dir, prefer_quantized=True, intra_op_threads=2)
            tls.rt = rt
        return rt

    def _extract_spans_from_wav(
        samples: np.ndarray,
        syls: list[Any],
        tones: list[int],
        *,
        skip_45: bool,
        only_tones: set[int] | None = None,
        is_north_flag: int = 1,
        include_cues: bool = False,
    ) -> list[tuple[Any, ...]]:
        trimmed, _ = trim_silence_16k(samples, SAMPLE_RATE)
        if trimmed.size < 640:
            return []
        raw_f0 = track_utterance_f0(trimmed, num_frames=None, sr=SAMPLE_RATE)
        acoustic_wav, _ = normalize_child_vtln_16k(trimmed, raw_f0.ref_f0_hz, SAMPLE_RATE)
        rt = _get_rt()
        ctc_lp, tone_h = rt.infer_acoustic(acoustic_wav)
        T = int(ctc_lp.shape[0])
        if T < 2:
            return []
        f0_track = resample_f0_track(raw_f0, T)
        syl_spans, per_toks = ctc_viterbi_forced_align(ctc_lp, syls)
        n_s = len(syls)
        out_items: list[tuple[Any, ...]] = []
        for s_idx, (syl, t_gold) in enumerate(zip(syls, tones)):
            tg = int(t_gold)
            if skip_45 and tg in (4, 5):
                continue
            if only_tones is not None and tg not in only_tones:
                continue
            sf, ef = syl_spans[s_idx]
            toks = per_toks[s_idx]
            next_sf = per_toks[s_idx + 1][0].start_frame if (s_idx + 1 < n_s) else None
            next_zero = (s_idx + 1 < n_s) and (syls[s_idx + 1].initial == "∅")
            r_sf, r_ef = compute_rime_span(
                syl,
                sf,
                ef,
                toks,
                ctc_log_probs=ctc_lp,
                f0_track=f0_track,
                next_syl_start_frame=next_sf,
                next_syl_zero_onset=next_zero,
            )
            p_vec = pool_tone_span_numpy(tone_h, r_sf, r_ef)
            f_vec = extract_syllable_f0_features(f0_track, r_sf, r_ef)
            if include_cues:
                cues = extract_syllable_tone_cues(f0_track, r_sf, r_ef)
                out_items.append(
                    (
                        p_vec,
                        f_vec,
                        tg - 1,
                        is_north_flag,
                        cues,
                        syl.coda in CHECKED_CODAS,
                        syl.coda in CONSONANT_CODAS,
                    )
                )
            else:
                out_items.append((p_vec, f_vec, tg - 1, is_north_flag))
        return out_items

    if cache_npz_path is not None and cache_npz_path.is_file():
        cached = np.load(str(cache_npz_path), allow_pickle=False)
        tr_p_np = cached["tr_p"]
        tr_f_np = cached["tr_f"]
        tr_y_np = cached["tr_y"]
        tr_north_np = cached["tr_north"]
        va_p_np = cached["va_p"]
        va_f_np = cached["va_f"]
        va_y_np = cached["va_y"]
    else:
        print(f"[refit_tone] Extracting recovered-rime tone features with quantized ONNX (MLP device: {device}) ...", flush=True)

        def _process_train_row(idx_row: tuple[int, dict[str, Any]]) -> list[tuple[Any, ...]]:
            r_idx, row = idx_row
            ap = REPO_ROOT / row["audioPath"]
            if not ap.is_file():
                return []
            try:
                samples, _ = read_wav_mono16k(ap)
                syls = g2p_phrase(row["text"])
            except Exception:
                return []
            tones = [int(t) for t in row["tones"]]
            if len(syls) != len(tones):
                return []
            is_north = row.get("dialectTag") == "NORTH_STANDARD"
            # Keep NORTH_STANDARD {4, 5} pure: skip {4, 5} for MULTI_REGION_HUMAN and HUMAN_CC0 in training
            res = _extract_spans_from_wav(
                samples,
                syls,
                tones,
                skip_45=(not is_north),
                only_tones=None,
                is_north_flag=(1 if is_north else 0),
                include_cues=False,
            )
            if is_north and any(t in (4, 5, 6) for t in tones):
                warped = warp_child_vtln(samples, alpha=0.86, sr=SAMPLE_RATE)
                res.extend(
                    _extract_spans_from_wav(
                        warped,
                        syls,
                        tones,
                        skip_45=False,
                        only_tones={4, 5, 6},
                        is_north_flag=2,  # augmented North (4, 5, 6)
                        include_cues=False,
                    )
                )
                local_rng = np.random.default_rng(202600 + r_idx)
                noisy = _add_colored_room_noise_16k(samples, snr_db=float(local_rng.uniform(23.0, 30.0)), rng=local_rng)
                res.extend(
                    _extract_spans_from_wav(
                        noisy,
                        syls,
                        tones,
                        skip_45=False,
                        only_tones={4, 5, 6},
                        is_north_flag=2,
                        include_cues=False,
                    )
                )
            return res

        def _process_val_row(row: dict[str, Any]) -> list[tuple[Any, ...]]:
            ap = REPO_ROOT / row["audioPath"]
            if not ap.is_file():
                return []
            try:
                samples, _ = read_wav_mono16k(ap)
                syls = g2p_phrase(row["text"])
            except Exception:
                return []
            tones = [int(t) for t in row["tones"]]
            if len(syls) != len(tones):
                return []
            # Match evaluate.py on val.jsonl (3,169 spans incl. HUMAN_CC0)
            is_multi_region = row.get("dialectTag") == "MULTI_REGION_HUMAN"
            return _extract_spans_from_wav(
                samples,
                syls,
                tones,
                skip_45=is_multi_region,
                only_tones=None,
                is_north_flag=1,
                include_cues=False,
            )

        t0 = time.perf_counter()
        with ThreadPoolExecutor(max_workers=4) as pool:
            train_nested = list(pool.map(_process_train_row, list(enumerate(train_rows))))
            val_nested = list(pool.map(_process_val_row, val_rows))

        train_samples = [item for sub in train_nested for item in sub]
        val_samples = [item for sub in val_nested for item in sub]
        print(
            f"[refit_tone] Extracted {len(train_samples)} train spans + {len(val_samples)} val spans "
            f"in {time.perf_counter() - t0:.1f}s",
            flush=True,
        )
        tr_p_np = np.stack([x[0] for x in train_samples], axis=0).astype(np.float32)
        tr_f_np = np.stack([x[1] for x in train_samples], axis=0).astype(np.float32)
        tr_y_np = np.array([x[2] for x in train_samples], dtype=np.int64)
        tr_north_np = np.array([x[3] for x in train_samples], dtype=np.int32)
        va_p_np = np.stack([x[0] for x in val_samples], axis=0).astype(np.float32)
        va_f_np = np.stack([x[1] for x in val_samples], axis=0).astype(np.float32)
        va_y_np = np.array([x[2] for x in val_samples], dtype=np.int64)
        if cache_npz_path is not None:
            cache_npz_path.parent.mkdir(parents=True, exist_ok=True)
            np.savez_compressed(
                str(cache_npz_path),
                tr_p=tr_p_np,
                tr_f=tr_f_np,
                tr_y=tr_y_np,
                tr_north=tr_north_np,
                va_p=va_p_np,
                va_f=va_f_np,
                va_y=va_y_np,
            )

    val_tone_trials: list[tuple[np.ndarray, np.ndarray, int, int, str]] = []
    for tr_row in val_eval_rows:
        if tr_row["group"] != "tone":
            continue
        ap = REPO_ROOT / tr_row["audioPath"]
        samples, _ = read_wav_mono16k(ap)
        syls = g2p_phrase(tr_row["targetText"])
        items = _extract_spans_from_wav(
            samples,
            syls,
            [s.tone for s in syls],
            skip_45=False,
            only_tones=None,
            is_north_flag=1,
            include_cues=False,
        )
        if items:
            foil_tone_id = next((k for k, v in TONE_NAMES.items() if v == tr_row["foilUnit"]), 1) - 1
            val_tone_trials.append((items[0][0], items[0][1], syls[0].tone - 1, foil_tone_id, tr_row["expectedVerdict"]))

    # Balance non-North {1, 2, 3, 6} weight mass <= 1.2x of North {1, 2, 3, 6} weight mass
    in_1236 = np.isin(tr_y_np, [0, 1, 2, 5])
    north_base_1236 = float(np.sum((tr_north_np == 1) & in_1236))
    non_north_1236 = float(np.sum((tr_north_np == 0) & in_1236))
    w_non_north = min(1.0, (non_north_mass_ratio * max(1.0, north_base_1236)) / max(1.0, non_north_1236))
    tr_w_np = np.where(tr_north_np == 0, w_non_north, np.where(tr_north_np == 2, 0.75, 1.0)).astype(np.float32)

    tr_p = torch.from_numpy(tr_p_np).to(device)
    tr_f = torch.from_numpy(tr_f_np).to(device)
    tr_y = torch.from_numpy(tr_y_np).to(device)
    tr_w = torch.from_numpy(tr_w_np).to(device)

    va_p = torch.from_numpy(va_p_np).to(device)
    va_f = torch.from_numpy(va_f_np).to(device)
    va_y = torch.from_numpy(va_y_np).to(device)

    # Effective class prior pi_c for Logit-Adjusted Cross-Entropy (LA-CE, gamma = 0, no Focal Loss)
    eff_counts = torch.zeros(6, dtype=torch.float32, device=device)
    for c in range(6):
        eff_counts[c] = tr_w[tr_y == c].sum().clamp(min=1.0)
    class_priors = eff_counts / eff_counts.sum().clamp(min=1.0)
    log_priors = torch.log(class_priors.clamp(min=1e-6))
    print(
        f"[refit_tone] w_non_north={w_non_north:.4f} (mass_ratio<={non_north_mass_ratio:.2f}), "
        f"priors={[round(float(x), 4) for x in class_priors.cpu().tolist()]}, la_tau={la_tau:.3f}",
        flush=True,
    )

    classifier = ToneSpanClassifier(dropout=0.12 if warm_start_onnx is not None else 0.15).to(device)
    if warm_start_onnx is not None and warm_start_onnx.is_file():
        m_onnx = onnx.load(str(warm_start_onnx))
        inits = {init.name: numpy_helper.to_array(init).copy() for init in m_onnx.graph.initializer}
        sd = classifier.state_dict()
        loaded_keys = 0
        for k in list(sd.keys()):
            for cn in (k, f"classifier.{k}"):
                if cn in inits:
                    arr = inits[cn]
                    if tuple(arr.shape) == tuple(sd[k].shape):
                        sd[k] = torch.from_numpy(arr).to(sd[k].dtype)
                        loaded_keys += 1
                        break
                    if arr.ndim == 2 and tuple(arr.T.shape) == tuple(sd[k].shape):
                        sd[k] = torch.from_numpy(arr.T.copy()).to(sd[k].dtype)
                        loaded_keys += 1
                        break
        if loaded_keys == len(sd):
            classifier.load_state_dict(sd)
            classifier.to(device)
            print(f"[refit_tone] Warm-started all {loaded_keys} tensors from {warm_start_onnx.name}", flush=True)

    init_params = {n: p.detach().clone() for n, p in classifier.named_parameters()}
    eff_wd = 1.0e-4 if warm_start_onnx is not None else 1.5e-2
    optimizer = torch.optim.AdamW(classifier.parameters(), lr=float(lr), weight_decay=eff_wd)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs, eta_min=float(lr) * 0.1)

    # Read locked tone_margin_min from export_dir/calibration.json for Stage-1 val_eval compatibility
    calib_file = export_dir / "calibration.json"
    locked_tone_margin_min = 0.93
    if calib_file.is_file():
        calib_obj = json.loads(calib_file.read_text(encoding="utf-8"))
        locked_tone_margin_min = float(calib_obj.get("thresholds", {}).get("tone_margin_min", 0.93))

    best_sel = -1e9
    best_state = {k: v.detach().cpu().clone() for k, v in classifier.state_dict().items()}
    best_info: dict[str, Any] = {}
    batch_size = 256
    N = int(tr_p.shape[0])

    for ep in range(1, epochs + 1):
        classifier.train()
        perm = torch.randperm(N, device=device)
        for start in range(0, N, batch_size):
            idx = perm[start : start + batch_size]
            raw_bp = tr_p[idx]
            # Timbre dropout on pooled_hidden[:, :256] blocks static speaker-ID shortcut
            bp_mean = F.dropout(raw_bp[:, :256], p=timbre_dropout, training=True)
            bp = torch.cat([bp_mean, raw_bp[:, 256:]], dim=-1)
            bf = tr_f[idx]
            by = tr_y[idx]
            bw = tr_w[idx]
            optimizer.zero_grad(set_to_none=True)
            logits = classifier(bp, bf)
            # Logit-Adjusted Cross-Entropy (LA-CE, gamma = 0, no Focal Loss, zero label-smoothing compression)
            adj_logits = logits + float(la_tau) * log_priors
            ce = F.cross_entropy(adj_logits, by, reduction="none")
            loss = (ce * bw).sum() / bw.sum().clamp(min=1.0)
            if warm_start_onnx is not None and l2_anchor > 0.0:
                anc_pen = sum(((p - init_params[n]) ** 2).sum() for n, p in classifier.named_parameters())
                loss = loss + float(l2_anchor) * anc_pen
            loss.backward()
            optimizer.step()
        scheduler.step()

        classifier.eval()
        with torch.no_grad():
            val_logits = classifier(va_p, va_f)
            val_preds = val_logits.argmax(dim=-1).cpu().tolist()
            val_golds = va_y.cpu().tolist()
            val_acc = float(sum(1 for p, g in zip(val_preds, val_golds) if p == g)) / float(max(1, len(val_golds)))
            val_macro_f1 = _macro_f1_6class(val_preds, val_golds)

            ve_hits = 0
            ve_margin_gap = 0.0
            if val_tone_trials:
                ve_p = torch.from_numpy(np.stack([x[0] for x in val_tone_trials], axis=0)).to(device)
                ve_f = torch.from_numpy(np.stack([x[1] for x in val_tone_trials], axis=0)).to(device)
                ve_lp = F.log_softmax(classifier(ve_p, ve_f), dim=-1).cpu().numpy()
                for row_i, (_, _, exp_c, foil_c, gold_v) in enumerate(val_tone_trials):
                    diff = float(ve_lp[row_i, exp_c] - ve_lp[row_i, foil_c])
                    if gold_v == "CORRECT":
                        ve_margin_gap += min(2.5, diff - locked_tone_margin_min)
                        if diff >= locked_tone_margin_min:
                            ve_hits += 1
                    else:
                        ve_margin_gap += min(2.5, locked_tone_margin_min - diff)
                        if diff < locked_tone_margin_min:
                            ve_hits += 1
            ve_acc = ve_hits / float(max(1, len(val_tone_trials)))
            ve_gap = ve_margin_gap / float(max(1, len(val_tone_trials)))
            sel = 0.55 * val_acc + 0.45 * val_macro_f1
            if sel > best_sel:
                best_sel = sel
                best_state = {k: v.detach().cpu().clone() for k, v in classifier.state_dict().items()}
                best_info = {
                    "epoch": ep,
                    "valToneAcc": round(val_acc, 4),
                    "valMacroF1": round(val_macro_f1, 4),
                    "valEvalToneAcc": round(ve_acc, 4),
                    "valEvalMeanMarginGap": round(ve_gap, 4),
                }

    print(f"[refit_tone] Best validation checkpoint: {json.dumps(best_info)}", flush=True)
    classifier.load_state_dict(best_state)
    cpu_cls_wrapper = OnnxToneClassifierWrapper(classifier.cpu().eval()).eval()

    target_onnx_path.parent.mkdir(parents=True, exist_ok=True)
    dummy_pooled = torch.randn(2, 512, dtype=torch.float32)
    dummy_f0 = torch.randn(2, 5, dtype=torch.float32)
    cls_kwargs: dict[str, Any] = {
        "opset_version": 17,
        "input_names": ["pooled_hidden", "f0_features"],
        "output_names": ["tone_log_probs"],
        "dynamic_axes": {
            "pooled_hidden": {0: "syllables"},
            "f0_features": {0: "syllables"},
            "tone_log_probs": {0: "syllables"},
        },
        "do_constant_folding": True,
    }
    if "dynamo" in inspect.signature(torch.onnx.export).parameters:
        cls_kwargs["dynamo"] = False

    torch.onnx.export(cpu_cls_wrapper, (dummy_pooled, dummy_f0), str(target_onnx_path), **cls_kwargs)
    onnx.checker.check_model(str(target_onnx_path))
    tone_sha = sha256_file(target_onnx_path)
    print(f"[refit_tone] Exported {target_onnx_path} ({target_onnx_path.stat().st_size} bytes, sha256={tone_sha})", flush=True)

    result: dict[str, Any] = {"bestToneHead": best_info, "toneClassifierSha256": tone_sha, "onnxPath": str(target_onnx_path)}
    if recalibrate and target_onnx_path == (export_dir / "tone_classifier.onnx"):
        calib = calibrate_thresholds_on_val(export_dir, val_eval_rows)
        print("[refit_tone] Updated val_eval calibration:", json.dumps(calib["validationMetrics"], indent=2), flush=True)
        result["calibration"] = calib
    return result


def resolve_pretrained_checkpoint() -> str:
    # Check already-downloaded local HF snapshot first
    snap_root = HF_CACHE_DIR / ("models--" + PRETRAINED_REPO.replace("/", "--")) / "snapshots"
    if snap_root.is_dir():
        snaps = sorted([p for p in snap_root.iterdir() if p.is_dir()])
        if snaps:
            return str(snaps[-1])
    return PRETRAINED_REPO


def run_training(
    epochs: int = 8,
    lr: float = 1.2e-4,
    head_lr: float = 6.0e-4,
    smoke_export_only: bool = False,
) -> dict[str, Any]:
    set_seed(2026)
    device = torch.device("cuda:0" if torch.cuda.is_available() else "cpu")
    print(f"[train_ctc] Device: {device} ({torch.cuda.get_device_name(0) if device.type == 'cuda' else 'CPU'})", flush=True)

    ckpt = resolve_pretrained_checkpoint()
    print(f"[train_ctc] Loading backbone from {ckpt} ...", flush=True)
    try:
        model = Wav2Vec2PhonemeToneModel(
            pretrained_name_or_path=ckpt,
            vocab_size=len(PHONEME_VOCAB),
            cache_dir=HF_CACHE_DIR,
            freeze_feature_encoder=True,
        )
    except Exception as exc:
        print(f"[train_ctc] Fallback to {FALLBACK_REPO} due to: {exc}", flush=True)
        model = Wav2Vec2PhonemeToneModel(
            pretrained_name_or_path=FALLBACK_REPO,
            vocab_size=len(PHONEME_VOCAB),
            cache_dir=HF_CACHE_DIR,
            freeze_feature_encoder=True,
        )

    if smoke_export_only:
        hashes = export_onnx_and_quantize(model, EXPORT_DIR)
        print("[train_ctc] Smoke export OK:", hashes, flush=True)
        return hashes

    train_rows = load_jsonl(MANIFEST_DIR / "train.jsonl")
    val_rows = load_jsonl(MANIFEST_DIR / "val.jsonl")
    val_eval_rows = load_jsonl(MANIFEST_DIR / "val_eval.jsonl")

    t_load0 = time.perf_counter()
    train_items = preload_trimmed_dataset(train_rows)
    val_items = preload_trimmed_dataset(val_rows)
    print(
        f"[train_ctc] Preloaded {len(train_items)} train + {len(val_items)} val utterances into RAM in {time.perf_counter() - t_load0:.2f}s",
        flush=True,
    )

    model.to(device)

    # Differential learning rate: gentle lr on pretrained 250h Wav2Vec2 Transformer, faster lr on new CTC & Tone heads
    backbone_params = [p for p in model.wav2vec2.parameters() if p.requires_grad]
    head_params = list(model.ctc_head.parameters()) + list(model.tone_head.parameters())
    optimizer = torch.optim.AdamW(
        [
            {"params": backbone_params, "lr": lr, "weight_decay": 0.01},
            {"params": head_params, "lr": head_lr, "weight_decay": 0.01},
        ]
    )

    est_batches_per_epoch = max(1, len(train_items) // 10)
    grad_accum = 2
    total_opt_steps = max(10, (epochs * est_batches_per_epoch) // grad_accum)
    warmup_steps = max(5, int(0.10 * total_opt_steps))

    def lr_lambda(step: int) -> float:
        if step < warmup_steps:
            return float(step + 1) / float(warmup_steps)
        progress = min(1.0, float(step - warmup_steps) / float(max(1, total_opt_steps - warmup_steps)))
        return max(0.08, 0.5 * (1.0 + math.cos(math.pi * progress)))

    scheduler = torch.optim.lr_scheduler.LambdaLR(optimizer, lr_lambda)
    scaler = torch.amp.GradScaler("cuda", enabled=(device.type == "cuda"))
    ctc_criterion = nn.CTCLoss(blank=0, reduction="none", zero_infinity=True)
    tone_criterion = nn.CrossEntropyLoss(reduction="none", label_smoothing=0.04)

    rng = np.random.default_rng(2026)
    history: list[dict[str, Any]] = []
    best_score = -1e9
    best_state: dict[str, torch.Tensor] | None = None
    global_step = 0

    for epoch in range(1, epochs + 1):
        ep_t0 = time.perf_counter()
        model.train()
        is_northern_focus_phase = epoch > max(2, epochs - 3)
        batches = make_length_bucketed_batches(
            train_items,
            max_batch_seconds=24.0,
            max_batch_size=14,
            rng=rng,
            north_upsample=3 if is_northern_focus_phase else 2,
        )

        optimizer.zero_grad(set_to_none=True)
        running_ctc = 0.0
        running_tone = 0.0
        n_batches = 0

        for b_idx, batch in enumerate(batches):
            aug_wavs: list[np.ndarray] = []
            norm_wavs: list[np.ndarray] = []
            valid_Items: list[dict[str, Any]] = []

            for it in batch:
                raw_w = it["pcm_i16"].astype(np.float32) / 32768.0
                aug_w = augment_waveform(raw_w, rng=rng, allow_vtln=True)
                t_out = wav2vec2_num_frames(aug_w.size)
                if t_out < len(it["ctc_ids"]) + 2:
                    aug_w = raw_w
                aug_wavs.append(aug_w)
                norm_wavs.append(normalize_waveform_1d(aug_w))
                valid_Items.append(it)

            lengths = [int(w.size) for w in norm_wavs]
            max_len = max(lengths)
            B = len(valid_Items)

            inp = np.zeros((B, max_len), dtype=np.float32)
            mask = np.zeros((B, max_len), dtype=np.int64)
            for i, w in enumerate(norm_wavs):
                inp[i, : w.size] = w
                mask[i, : w.size] = 1

            inp_t = torch.from_numpy(inp).to(device, non_blocking=True)
            mask_t = torch.from_numpy(mask).to(device, non_blocking=True)
            out_lens_t = model._get_feat_extract_output_lengths(torch.tensor(lengths, dtype=torch.long))
            out_lens_list = out_lens_t.tolist()

            flat_targets: list[int] = []
            target_lens: list[int] = []
            sample_weights: list[float] = []
            for it in valid_Items:
                flat_targets.extend(it["ctc_ids"])
                target_lens.append(len(it["ctc_ids"]))
                if it["dialect_tag"] == "NORTH_STANDARD":
                    sample_weights.append(2.60 if is_northern_focus_phase else 1.85)
                else:
                    sample_weights.append(0.45 if is_northern_focus_phase else 0.85)

            targets_t = torch.tensor(flat_targets, dtype=torch.long, device=device)
            target_lens_t = torch.tensor(target_lens, dtype=torch.long, device=device)
            out_lens_dev = out_lens_t.to(device=device, dtype=torch.long)
            weights_t = torch.tensor(sample_weights, dtype=torch.float32, device=device)

            with torch.amp.autocast(device_type=device.type, enabled=(device.type == "cuda")):
                ctc_logits, tone_hidden = model(inp_t, attention_mask=mask_t)
                # Compute CTC loss in fp32 for numerical stability
                log_probs_t_b_v = F.log_softmax(ctc_logits.float(), dim=-1).transpose(0, 1)
                per_utt_ctc = ctc_criterion(log_probs_t_b_v, targets_t, out_lens_dev, target_lens_t)
                norm_ctc = per_utt_ctc / target_lens_t.float().clamp(min=1.0)
                loss_ctc = (norm_ctc * weights_t).mean()

            # Build syllable spans & F0 contour features for Northern Tone Head
            ctc_lp_detached = log_probs_t_b_v.detach().transpose(0, 1).cpu().numpy()
            tone_spans: list[tuple[int, int, int]] = []
            tone_f0_list: list[np.ndarray] = []
            tone_labels: list[int] = []
            tone_weights: list[float] = []

            use_aligned_spans = epoch >= 2
            for i, (it, aug_w) in enumerate(zip(valid_Items, aug_wavs)):
                T_i = max(1, int(out_lens_list[i]))
                is_north = it["dialect_tag"] == "NORTH_STANDARD"
                # Supervise tones primarily on verified NORTH_STANDARD utterances (all 6 tones, incl. hỏi/ngã!)
                # plus a fast 30% subsample of short human clips on non-merged tones (1, 2, 3, 6).
                if not is_north and (len(it["syllables"]) > 3 or (b_idx + i) % 3 != 0):
                    continue

                f0_track = track_utterance_f0(aug_w, num_frames=T_i, sr=SAMPLE_RATE)
                if use_aligned_spans and is_north and len(it["syllables"]) <= 3:
                    syl_spans, per_toks = ctc_viterbi_forced_align(ctc_lp_detached[i, :T_i], it["syllables"])
                    r_spans = []
                    n_s = len(it["syllables"])
                    for s_idx, syl in enumerate(it["syllables"]):
                        sf, ef = syl_spans[s_idx]
                        toks = per_toks[s_idx]
                        next_sf = per_toks[s_idx + 1][0].start_frame if (s_idx + 1 < n_s) else None
                        r_sf, r_ef = compute_rime_span(
                            syl,
                            sf,
                            ef,
                            toks,
                            ctc_log_probs=ctc_lp_detached[i, :T_i],
                            f0_track=f0_track,
                            next_syl_start_frame=next_sf,
                        )
                        r_spans.append((r_sf, r_ef))
                else:
                    r_spans = proportional_rime_spans(it["syllables"], T_i)

                for (r_sf, r_ef), t_gold in zip(r_spans, it["tones"]):
                    # Mask out Southern-merged tones 4 & 5 on ANY non-Northern corpus (both VIVOS and LinguaLibre!)
                    if not is_north and t_gold in (4, 5):
                        continue
                    tone_spans.append((i, r_sf, r_ef))
                    tone_f0_list.append(extract_syllable_f0_features(f0_track, r_sf, r_ef))
                    tone_labels.append(t_gold - 1)
                    tone_weights.append(1.50 if is_north else 0.35)

            with torch.amp.autocast(device_type=device.type, enabled=(device.type == "cuda")):
                if tone_spans:
                    f0_t = torch.from_numpy(np.stack(tone_f0_list, axis=0)).to(device, non_blocking=True)
                    t_labels_t = torch.tensor(tone_labels, dtype=torch.long, device=device)
                    t_weights_t = torch.tensor(tone_weights, dtype=torch.float32, device=device)
                    t_logits = model.tone_head.classify_spans(tone_hidden, tone_spans, f0_t)
                    per_syl_tone = tone_criterion(t_logits.float(), t_labels_t)
                    loss_tone = (per_syl_tone * t_weights_t).mean()
                else:
                    loss_tone = torch.zeros((), dtype=torch.float32, device=device)

                total_loss = (loss_ctc + 0.65 * loss_tone) / float(grad_accum)

            scaler.scale(total_loss).backward()
            running_ctc += float(loss_ctc.detach().item())
            running_tone += float(loss_tone.detach().item())
            n_batches += 1

            if (b_idx + 1) % grad_accum == 0 or (b_idx + 1) == len(batches):
                scaler.unscale_(optimizer)
                torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.2)
                scaler.step(optimizer)
                scaler.update()
                optimizer.zero_grad(set_to_none=True)
                scheduler.step()
                global_step += 1

        val_metrics = evaluate_per_and_tone(model, val_items, device=device)
        ep_sec = time.perf_counter() - ep_t0
        # Composite validation selection score: lower PER + higher Northern tone accuracy
        sel_score = (1.0 - val_metrics["val_per"]) + 0.55 * val_metrics["val_tone_acc"]
        rec = {
            "epoch": epoch,
            "steps": global_step,
            "train_ctc_loss": round(running_ctc / max(1, n_batches), 4),
            "train_tone_loss": round(running_tone / max(1, n_batches), 4),
            **val_metrics,
            "epoch_seconds": round(ep_sec, 1),
        }
        history.append(rec)
        print(f"[train_ctc] Epoch {epoch}/{epochs}: {json.dumps(rec)}", flush=True)

        if sel_score > best_score:
            best_score = sel_score
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}

    if best_state is not None:
        model.load_state_dict(best_state)

    print(f"[train_ctc] Exporting best checkpoint to ONNX + int8 quantized ONNX in {EXPORT_DIR} ...", flush=True)
    hashes = export_onnx_and_quantize(model, EXPORT_DIR)

    print("[train_ctc] Calibrating GOP & competitor thresholds on val_eval.jsonl ...", flush=True)
    calib = calibrate_thresholds_on_val(EXPORT_DIR, val_eval_rows)

    summary = {
        "schemaVersion": 1,
        "modelId": DEFAULT_PRON_MODEL_ID,
        "upstreamBackbone": PRETRAINED_REPO,
        "device": torch.cuda.get_device_name(0) if torch.cuda.is_available() else "cpu",
        "epochs": epochs,
        "totalOptimizerSteps": global_step,
        "trainUtterances": len(train_items),
        "valUtterances": len(val_items),
        "bestCheckpointMetrics": max(history, key=lambda r: (1.0 - r["val_per"]) + 0.55 * r["val_tone_acc"]),
        "history": history,
        "onnxSha256": hashes,
        "calibration": calib,
    }
    (EXPORT_DIR / "training_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print("[train_ctc] DONE:", json.dumps(summary["bestCheckpointMetrics"], indent=2), flush=True)
    print("[train_ctc] Calibration:", json.dumps(calib["validationMetrics"], indent=2), flush=True)
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Wav2Vec2 Vietnamese Phoneme CTC + Northern Tone Head on GPU.")
    parser.add_argument("--epochs", type=int, default=8)
    parser.add_argument("--lr", type=float, default=1.2e-4)
    parser.add_argument("--head-lr", type=float, default=6.0e-4)
    parser.add_argument("--smoke-export-only", action="store_true")
    parser.add_argument("--refit-tone-only", action="store_true")
    parser.add_argument("--calibrate-only", action="store_true")
    args = parser.parse_args()
    if args.calibrate_only:
        val_eval_rows = load_jsonl(MANIFEST_DIR / "val_eval.jsonl")
        res = calibrate_thresholds_on_val(EXPORT_DIR, val_eval_rows)
        print(json.dumps(res, indent=2, ensure_ascii=False), flush=True)
        return
    if args.refit_tone_only:
        refit_tone_classifier_only(EXPORT_DIR)
        return
    run_training(
        epochs=args.epochs,
        lr=args.lr,
        head_lr=args.head_lr,
        smoke_export_only=args.smoke_export_only,
    )


if __name__ == "__main__":
    main()
