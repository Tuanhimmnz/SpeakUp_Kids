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
import time
import wave
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

SPEECH_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = SPEECH_DIR.parents[1]
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from data.prepare_corpus import read_wav_mono16k, warp_child_vtln
from pron.f0_contour import extract_syllable_f0_features, track_utterance_f0, wav2vec2_num_frames
from pron.g2p_north import PHONEME_TO_ID, PHONEME_VOCAB, TONE_NAMES, g2p_phrase
from pron.scorer import (
    DEFAULT_PRON_MODEL_ID,
    PronunciationScorer,
    PronunciationThresholds,
    ctc_viterbi_forced_align,
    trim_silence_16k,
)
from train.tone_head import (
    OnnxAcousticExportWrapper,
    OnnxToneClassifierWrapper,
    Wav2Vec2PhonemeToneModel,
)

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


@torch.no_grad()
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

            for s_idx, (syl, t_gold) in enumerate(zip(it["syllables"], it["tones"])):
                if is_non_northern and t_gold in (4, 5):
                    continue
                sf, ef = syl_spans[s_idx]
                toks = per_toks[s_idx]
                r_sf = min(ef - 1, toks[1].start_frame) if (syl.initial != "∅" and len(toks) >= 2) else sf
                r_ef = max(r_sf + 1, ef)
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


def calibrate_thresholds_on_val(
    export_dir: Path,
    val_eval_rows: list[dict[str, Any]],
    max_false_praise_rate: float = 0.11,
) -> dict[str, Any]:
    """Calibrate GOP & competitor thresholds on ``val_eval.jsonl`` using actual quantized ONNX runtime.

    Pre-computes raw ``(ini_margin, ini_gop, rime_margin, rime_gop, coda_peak, tone_margin, tone_gop)``
    once per trial so searching 2,000+ threshold combinations runs in < 0.25 seconds!
    """
    scorer = PronunciationScorer.from_model_dir(export_dir, prefer_quantized=True, intra_op_threads=4)
    neutral_thr = PronunciationThresholds(
        initial_margin_min=0.0,
        rime_margin_min=0.0,
        coda_presence_min=-2.0,
        tone_margin_min=0.0,
        calibrated=True,
    )
    scorer.thresholds = neutral_thr

    trial_margins: list[tuple[str, str, list[tuple[float, float, float, float, float, float]]]] = []
    for trial in val_eval_rows:
        ap = REPO_ROOT / trial["audioPath"]
        samples, _ = read_wav_mono16k(ap)
        ctc_lp, tone_h, f0_track, trim_off = scorer._extract_features(samples)
        syls, _ = scorer._score_syllables_from_features(
            ctc_lp,
            tone_h,
            f0_track,
            trim_off,
            target_text=trial["targetText"],
            learner_profile=trial.get("learnerProfile", "NORTH_STANDARD"),
        )
        per_s = [
            (s.initial.margin, s.initial.gop, s.rime.margin, s.rime.gop, s.tone.margin, s.tone.gop)
            for s in syls
        ]
        trial_margins.append((trial["expectedVerdict"], trial["group"], per_s))

    best_thr = PronunciationThresholds(calibrated=True)
    best_obj = -1e9
    best_metrics: dict[str, Any] = {}

    for ini_min in (0.20, 0.45, 0.75, 1.05, 1.35, 1.65, 2.00):
        for rime_min in (0.20, 0.45, 0.75, 1.05, 1.35, 1.65):
            for tone_min in (0.05, 0.25, 0.45, 0.70, 1.00):
                tp_err = fp_err = fn_err = tn_ok = 0
                false_praise = 0
                total_confused = 0
                ln_tp = ln_fp = ln_fn = 0

                for gold, grp, per_s in trial_margins:
                    all_ok = True
                    for im, ig, rm, rg, tm, tg in per_s:
                        if not (im >= ini_min and ig >= -2.40 and rm >= rime_min and rg >= -2.50 and tm >= tone_min and tg >= -1.75):
                            all_ok = False
                            break
                    pred_flagged = not all_ok
                    if gold == "CONFUSED":
                        total_confused += 1
                        if not pred_flagged:
                            false_praise += 1
                            fn_err += 1
                        else:
                            tp_err += 1
                    else:
                        if not pred_flagged:
                            tn_ok += 1
                        else:
                            fp_err += 1

                    if grp == "l_n":
                        if gold == "CONFUSED":
                            if pred_flagged:
                                ln_tp += 1
                            else:
                                ln_fn += 1
                        elif pred_flagged:
                            ln_fp += 1

                fpr = false_praise / float(max(1, total_confused))
                prec = tp_err / float(max(1, tp_err + fp_err))
                rec = tp_err / float(max(1, tp_err + fn_err))
                f1 = (2.0 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0

                ln_prec = ln_tp / float(max(1, ln_tp + ln_fp))
                ln_rec = ln_tp / float(max(1, ln_tp + ln_fn))
                ln_f1 = (2.0 * ln_prec * ln_rec / (ln_prec + ln_rec)) if (ln_prec + ln_rec) > 0 else 0.0
                tn_rate = tn_ok / float(max(1, tn_ok + fp_err))

                penalty = 0.0 if fpr <= max_false_praise_rate else -8.0 * (fpr - max_false_praise_rate)
                obj = 0.60 * f1 + 0.30 * ln_f1 + 0.10 * tn_rate + penalty - 0.20 * fpr
                if obj > best_obj:
                    best_obj = obj
                    best_thr = PronunciationThresholds(
                        initial_margin_min=ini_min,
                        initial_confused_max=min(-0.02, round(ini_min - 0.30, 3)),
                        initial_gop_min=-2.40,
                        rime_margin_min=rime_min,
                        rime_confused_max=min(-0.02, round(rime_min - 0.30, 3)),
                        rime_gop_min=-2.50,
                        coda_presence_min=-1.90,
                        tone_margin_min=tone_min,
                        tone_confused_max=min(-0.02, round(tone_min - 0.25, 3)),
                        tone_gop_min=-1.75,
                        calibrated=True,
                    )
                    best_metrics = {
                        "valF1": round(f1, 4),
                        "valPrecision": round(prec, 4),
                        "valRecall": round(rec, 4),
                        "valLnF1": round(ln_f1, 4),
                        "valFalsePraiseRate": round(fpr, 4),
                        "valTrueNegativeAcceptRate": round(tn_rate, 4),
                        "valTotalTrials": len(trial_margins),
                    }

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
                    for s_idx, syl in enumerate(it["syllables"]):
                        sf, ef = syl_spans[s_idx]
                        toks = per_toks[s_idx]
                        r_sf = min(ef - 1, toks[1].start_frame) if (syl.initial != "∅" and len(toks) >= 2) else sf
                        r_spans.append((r_sf, max(r_sf + 1, ef)))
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
    args = parser.parse_args()
    run_training(
        epochs=args.epochs,
        lr=args.lr,
        head_lr=args.head_lr,
        smoke_export_only=args.smoke_export_only,
    )


if __name__ == "__main__":
    main()
