"""ONNX Forced-Alignment + GOP + Confusion-Competitor Pronunciation Scorer (Zero PyTorch Dependency).

Runs inside lightweight ``.venv`` using ``onnxruntime`` + ``numpy``:
  1. Fast PCM16k WAV / PyAV decode + leading/trailing silence trimming.
  2. Frame-level 48-phoneme CTC log-posteriors + 256-D contextual tone frames via
     ``wav2vec2_phoneme_tone.int8.onnx`` (or ``.onnx``) with ``intra_op_num_threads=4``.
  3. Broad-class stabilized CTC Viterbi forced alignment locating each syllable's
     ``[start_frame, end_frame)`` and its ``(initial, rime, tone)`` sub-spans.
  4. Exact CTC Forward log-likelihood ratio + frame GOP for ``initial`` and ``rime``
     (explicitly testing final consonant presence ``-p/-t/-c/-ch/-m/-n/-ng/-nh`` & substitutions)
     + 6-class Northern ``tone`` probabilities fusing pooled hidden states and 5-D syllable F0
     contour ``[mean, slope, curvature, min_pos, glottal_drop]``.
  5. Calibrated thresholds enforcing ``falsePraiseRate <= 15%`` while maximizing F1.
"""

from __future__ import annotations

import json
import math
import os
import threading
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Callable, Literal, Mapping, Sequence

import numpy as np

from audio import SAMPLE_RATE, InvalidAudioError, decode_audio
from .f0_contour import UtteranceF0Track, extract_syllable_f0_features, track_utterance_f0
from .g2p_north import (
    CODA_TO_CTC,
    CONSONANT_CODAS,
    LEARNER_PROFILES,
    PHONEME_TO_ID,
    PHONEME_VOCAB,
    TONE_NAMES,
    ConfusionCompetitor,
    SyllablePhones,
    g2p_phrase,
    get_confusion_competitors,
    normalize_vietnamese_text,
)

VerdictKind = Literal["CORRECT", "CONFUSED", "UNCLEAR"]

DEFAULT_PRON_MODEL_ID = "wav2vec2-vi-north-pron-v2"

# Broad phoneme position classes used to prevent mispronounced-phoneme squashing during Viterbi alignment
_ONSET_IDS: np.ndarray = np.array([ idx for idx in range(1, 23) ], dtype=np.int32)
_MEDIAL_IDS: np.ndarray = np.array([23], dtype=np.int32)
_NUCLEUS_IDS: np.ndarray = np.array([ idx for idx in range(24, 38) ], dtype=np.int32)
_CODA_IDS: np.ndarray = np.array([ idx for idx in range(38, 48) ], dtype=np.int32)
_CONSONANT_CODA_IDS: np.ndarray = np.array([ idx for idx in range(38, 46) ], dtype=np.int32)


def _broad_class_for_id(tok_id: int) -> np.ndarray:
    if 1 <= tok_id <= 22:
        return _ONSET_IDS
    if tok_id == 23:
        return _MEDIAL_IDS
    if 24 <= tok_id <= 37:
        return _NUCLEUS_IDS
    if 38 <= tok_id <= 47:
        return _CODA_IDS
    return np.array([tok_id], dtype=np.int32)


@dataclass
class UnitScore:
    expected: str
    heard: str
    gop: float
    margin: float
    ok: bool

    def to_dict(self) -> dict[str, Any]:
        return {
            "expected": self.expected,
            "heard": self.heard,
            "gop": round(float(self.gop), 4),
            "margin": round(float(self.margin), 4),
            "ok": bool(self.ok),
        }


@dataclass
class SyllableScore:
    text: str
    initial: UnitScore
    rime: UnitScore
    tone: UnitScore
    verdict: Literal["CORRECT", "CONFUSED", "UNCLEAR"]
    hint: str
    start_ms: float = 0.0
    end_ms: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "text": self.text,
            "initial": self.initial.to_dict(),
            "rime": self.rime.to_dict(),
            "tone": self.tone.to_dict(),
            "verdict": self.verdict,
            "hint": self.hint,
            "startMs": round(float(self.start_ms), 1),
            "endMs": round(float(self.end_ms), 1),
        }


@dataclass(frozen=True)
class PronunciationThresholds:
    """Calibrated GOP & log-likelihood-ratio decision thresholds."""

    initial_margin_min: float = 0.35
    initial_confused_max: float = -0.10
    initial_gop_min: float = -2.20

    rime_margin_min: float = 0.35
    rime_confused_max: float = -0.10
    rime_gop_min: float = -2.40
    coda_presence_min: float = -2.10

    tone_margin_min: float = 0.25
    tone_confused_max: float = -0.05
    tone_gop_min: float = -1.65

    unclear_gop_floor: float = -5.50
    ethnic_coda_prior_boost: float = 0.20
    ethnic_tone_prior_boost: float = 0.15
    calibrated: bool = False

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "PronunciationThresholds":
        kwargs: dict[str, Any] = {}
        for k in cls.__dataclass_fields__:
            if k in data:
                val = data[k]
                kwargs[k] = bool(val) if k == "calibrated" else float(val)
        return cls(**kwargs)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def trim_silence_16k(
    samples: np.ndarray,
    sr: int = SAMPLE_RATE,
    pre_pad_ms: float = 85.0,
    post_pad_ms: float = 105.0,
) -> tuple[np.ndarray, int]:
    """Trim dead leading/trailing silence while protecting onset bursts and unreleased final codas."""
    x = np.asarray(samples, dtype=np.float32).reshape(-1)
    if x.size < int(0.20 * sr):
        return x, 0

    win = int(0.015 * sr)  # 15 ms
    hop = int(0.010 * sr)  # 10 ms
    if x.size <= win:
        return x, 0

    frames = np.lib.stride_tricks.sliding_window_view(x, win)[::hop]
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    peak_rms = float(np.max(rms)) if rms.size else 0.0
    if peak_rms < 0.002:
        return x, 0

    thr = max(0.006, 0.085 * peak_rms)
    active = np.flatnonzero(rms >= thr)
    if active.size == 0:
        return x, 0

    first_sample = int(active[0]) * hop
    last_sample = min(x.size, int(active[-1]) * hop + win)
    pre = int(round((pre_pad_ms / 1000.0) * sr))
    post = int(round((post_pad_ms / 1000.0) * sr))

    s_idx = max(0, first_sample - pre)
    e_idx = min(x.size, last_sample + post)
    # Wav2Vec2 requires >= 480 samples (~30 ms) minimum; keep >= 0.28s context
    min_len = int(0.28 * sr)
    if e_idx - s_idx < min_len:
        center = (s_idx + e_idx) // 2
        s_idx = max(0, center - min_len // 2)
        e_idx = min(x.size, s_idx + min_len)
    return x[s_idx:e_idx], s_idx


def _logsumexp2(a: float, b: float) -> float:
    if a == -math.inf:
        return b
    if b == -math.inf:
        return a
    if a > b:
        return a + math.log1p(math.exp(b - a))
    return b + math.log1p(math.exp(a - b))


def ctc_forward_log_likelihood(log_probs: np.ndarray, token_ids: Sequence[int], blank_id: int = 0) -> float:
    """Exact CTC Forward log-probability ``log P_CTC(token_ids | log_probs[T, V])`` normalized per frame."""
    T = int(log_probs.shape[0])
    M = len(token_ids)
    if T == 0:
        return -50.0
    if M == 0:
        return float(np.mean(log_probs[:, blank_id]))

    S = 2 * M + 1
    ext = np.empty(S, dtype=np.int32)
    ext[0::2] = blank_id
    ext[1::2] = np.asarray(token_ids, dtype=np.int32)

    NEG_INF = -1e9
    alpha = np.full(S, NEG_INF, dtype=np.float64)
    alpha[0] = float(log_probs[0, ext[0]])
    if S > 1:
        alpha[1] = float(log_probs[0, ext[1]])

    can_skip = np.zeros(S, dtype=bool)
    for s in range(2, S):
        if ext[s] != blank_id and ext[s] != ext[s - 2]:
            can_skip[s] = True

    for t in range(1, T):
        lp_t = log_probs[t, ext].astype(np.float64)
        prev0 = alpha
        prev1 = np.empty_like(alpha)
        prev1[0] = NEG_INF
        prev1[1:] = alpha[:-1]

        # Pairwise logaddexp(prev0, prev1)
        m01 = np.maximum(prev0, prev1)
        lse = np.where(m01 <= NEG_INF * 0.5, NEG_INF, m01 + np.log1p(np.exp(-np.abs(prev0 - prev1))))

        # Add skip transition s-2 -> s where allowed
        prev2 = np.full_like(alpha, NEG_INF)
        prev2[2:] = np.where(can_skip[2:], alpha[:-2], NEG_INF)
        m012 = np.maximum(lse, prev2)
        lse_all = np.where(m012 <= NEG_INF * 0.5, NEG_INF, m012 + np.log1p(np.exp(-np.abs(lse - prev2))))

        alpha = lse_all + lp_t

    final_ll = _logsumexp2(float(alpha[S - 1]), float(alpha[S - 2])) if S >= 2 else float(alpha[0])
    return float(final_ll / max(1, T))


@dataclass(frozen=True)
class AlignedTokenSpan:
    token: str
    token_id: int
    syllable_index: int
    start_frame: int
    end_frame: int


def ctc_viterbi_forced_align(
    ctc_log_probs: np.ndarray,
    syllables: Sequence[SyllablePhones],
    blank_id: int = 0,
) -> tuple[list[tuple[int, int]], list[list[AlignedTokenSpan]]]:
    """Broad-class stabilized CTC Viterbi forced alignment.

    Returns:
      - ``syllable_spans``: ``[(start_frame, end_frame), ...]`` for each syllable (`end_frame > start_frame`).
      - ``per_syllable_tokens``: aligned ``AlignedTokenSpan`` list for each syllable's ``ctc_tokens``.
    """
    T, V = ctc_log_probs.shape
    n_syl = len(syllables)
    if n_syl == 0 or T == 0:
        return [], []

    flat_tokens: list[tuple[str, int, int]] = []
    for s_idx, syl in enumerate(syllables):
        for tok in syl.ctc_tokens:
            flat_tokens.append((tok, PHONEME_TO_ID[tok], s_idx))

    M = len(flat_tokens)
    if T < M:
        # Very short audio clip: distribute proportionally across syllables/tokens
        syl_spans: list[tuple[int, int]] = []
        tok_spans: list[list[AlignedTokenSpan]] = [[] for _ in range(n_syl)]
        for idx, (tok, tid, s_idx) in enumerate(flat_tokens):
            sf = min(T - 1, int(idx * T // max(1, M)))
            ef = max(sf + 1, min(T, int((idx + 1) * T // max(1, M))))
            tok_spans[s_idx].append(AlignedTokenSpan(tok, tid, s_idx, sf, ef))
        for s_idx in range(n_syl):
            if tok_spans[s_idx]:
                syl_spans.append((tok_spans[s_idx][0].start_frame, tok_spans[s_idx][-1].end_frame))
            else:
                syl_spans.append((0, max(1, T)))
        return syl_spans, tok_spans

    # Build broad-class stabilized emission matrix [T, S] so a substituted onset/coda still aligns
    # to its true acoustic time span rather than collapsing into a 1-frame boundary jump.
    S = 2 * M + 1
    emit = np.empty((T, S), dtype=np.float32)
    blank_col = ctc_log_probs[:, blank_id]
    emit[:, 0::2] = blank_col[:, None]

    broad_Penalty = math.log(0.82)
    for k, (_, tid, _) in enumerate(flat_tokens):
        b_ids = _broad_class_for_id(tid)
        broad_max = np.max(ctc_log_probs[:, b_ids], axis=1) + broad_Penalty
        emit[:, 2 * k + 1] = np.maximum(ctc_log_probs[:, tid], broad_max)

    ext_ids = np.zeros(S, dtype=np.int32)
    for k, (_, tid, _) in enumerate(flat_tokens):
        ext_ids[2 * k + 1] = tid

    NEG_INF = -1e9
    dp = np.full((T, S), NEG_INF, dtype=np.float32)
    back = np.zeros((T, S), dtype=np.int32)

    dp[0, 0] = emit[0, 0]
    if S > 1:
        dp[0, 1] = emit[0, 1]

    for t in range(1, T):
        for s in range(S):
            best_prev = dp[t - 1, s]
            best_idx = s
            if s >= 1 and dp[t - 1, s - 1] > best_prev:
                best_prev = dp[t - 1, s - 1]
                best_idx = s - 1
            if s >= 2 and ext_ids[s] != blank_id and ext_ids[s] != ext_ids[s - 2]:
                if dp[t - 1, s - 2] > best_prev:
                    best_prev = dp[t - 1, s - 2]
                    best_idx = s - 2
            dp[t, s] = best_prev + emit[t, s]
            back[t, s] = best_idx

    cur_s = S - 1 if dp[T - 1, S - 1] >= dp[T - 1, S - 2] else S - 2
    state_path = np.empty(T, dtype=np.int32)
    for t in range(T - 1, -1, -1):
        state_path[t] = cur_s
        cur_s = int(back[t, cur_s])

    # Extract frame ranges for each token k (odd state 2*k + 1)
    raw_tok_ranges: list[tuple[int, int]] = []
    for k in range(M):
        odd_s = 2 * k + 1
        frames_k = np.flatnonzero(state_path == odd_s)
        if frames_k.size > 0:
            raw_tok_ranges.append((int(frames_k[0]), int(frames_k[-1]) + 1))
        else:
            # Fallback if skipped: interpolate between neighbors
            approx = min(T - 1, int(round((k + 0.5) * T / max(1, M))))
            raw_tok_ranges.append((approx, min(T, approx + 1)))

    per_syllable_tokens: list[list[AlignedTokenSpan]] = [[] for _ in range(n_syl)]
    for k, (tok, tid, s_idx) in enumerate(flat_tokens):
        sf, ef = raw_tok_ranges[k]
        per_syllable_tokens[s_idx].append(AlignedTokenSpan(tok, tid, s_idx, sf, ef))

    # Build contiguous syllable spans covering [first_token_start .. last_token_end]
    # and gently absorb adjacent non-blank acoustic energy at boundaries.
    syllable_spans: list[tuple[int, int]] = []
    for s_idx in range(n_syl):
        t_list = per_syllable_tokens[s_idx]
        sf = t_list[0].start_frame
        ef = t_list[-1].end_frame
        if s_idx == 0:
            sf = max(0, sf - 1)
        if s_idx == n_syl - 1:
            ef = min(T, ef + 1)
        ef = max(sf + 1, min(T, ef))
        syllable_spans.append((sf, ef))

    return syllable_spans, per_syllable_tokens


def pool_tone_span_numpy(tone_hidden_2d: np.ndarray, start_frame: int, end_frame: int) -> np.ndarray:
    """Exact NumPy counterpart of ``NorthernToneHead.pool_span`` -> ``float32[512]``."""
    T = int(tone_hidden_2d.shape[0])
    s = max(0, min(T - 1, int(start_frame)))
    e = max(s + 1, min(T, int(end_frame)))
    seg = tone_hidden_2d[s:e]  # [L, 256]
    mean_all = np.mean(seg, axis=0, dtype=np.float32)
    L = int(seg.shape[0])
    if L >= 2:
        mid = L // 2
        first_half = np.mean(seg[:mid], axis=0, dtype=np.float32)
        second_half = np.mean(seg[mid:], axis=0, dtype=np.float32)
        delta = (second_half - first_half).astype(np.float32)
    else:
        delta = np.zeros_like(mean_all)
    return np.concatenate([mean_all, delta], axis=-1).astype(np.float32)


AcousticBackend = Callable[[np.ndarray], tuple[np.ndarray, np.ndarray]]
ToneClassifierBackend = Callable[[np.ndarray, np.ndarray], np.ndarray]


class OnnxPronunciationRuntime:
    """Thread-safe ONNX Runtime loader for ``wav2vec2-vi-north-pron-v2``."""

    def __init__(
        self,
        model_dir: str | Path,
        prefer_quantized: bool = True,
        intra_op_threads: int = 4,
    ) -> None:
        import onnxruntime as ort

        self.model_dir = Path(model_dir)
        int8_path = self.model_dir / "wav2vec2_phoneme_tone.int8.onnx"
        fp32_path = self.model_dir / "wav2vec2_phoneme_tone.onnx"
        tone_cls_path = self.model_dir / "tone_classifier.onnx"
        vocab_path = self.model_dir / "vocab.json"
        calib_path = self.model_dir / "calibration.json"

        if prefer_quantized and int8_path.is_file():
            self.acoustic_onnx_path = int8_path
        elif fp32_path.is_file():
            self.acoustic_onnx_path = fp32_path
        elif int8_path.is_file():
            self.acoustic_onnx_path = int8_path
        else:
            raise FileNotFoundError(f"Missing Wav2Vec2 ONNX weights in {self.model_dir}")

        if not tone_cls_path.is_file():
            raise FileNotFoundError(f"Missing tone_classifier.onnx in {self.model_dir}")

        opts = ort.SessionOptions()
        opts.intra_op_num_threads = max(1, int(intra_op_threads))
        opts.inter_op_num_threads = 1
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

        providers = ["CPUExecutionProvider"]
        self.acoustic_session = ort.InferenceSession(str(self.acoustic_onnx_path), sess_options=opts, providers=providers)
        self.tone_session = ort.InferenceSession(str(tone_cls_path), sess_options=opts, providers=providers)

        self.vocab = list(PHONEME_VOCAB)
        if vocab_path.is_file():
            loaded_v = json.loads(vocab_path.read_text(encoding="utf-8"))
            if isinstance(loaded_v, dict) and "vocab" in loaded_v:
                self.vocab = list(loaded_v["vocab"])
            elif isinstance(loaded_v, list):
                self.vocab = list(loaded_v)

        if calib_path.is_file():
            calib_raw = json.loads(calib_path.read_text(encoding="utf-8"))
            thr_dict = calib_raw.get("thresholds", calib_raw)
            self.thresholds = PronunciationThresholds.from_dict(thr_dict)
            self.model_id = str(calib_raw.get("modelId", DEFAULT_PRON_MODEL_ID))
        else:
            self.thresholds = PronunciationThresholds(calibrated=False)
            self.model_id = DEFAULT_PRON_MODEL_ID

    def infer_acoustic(self, waveform_1d: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        inp = np.asarray(waveform_1d, dtype=np.float32).reshape(1, -1)
        ctc_log_probs, tone_hidden = self.acoustic_session.run(None, {"input_values": inp})
        return np.asarray(ctc_log_probs[0], dtype=np.float32), np.asarray(tone_hidden[0], dtype=np.float32)

    def infer_tones(self, pooled_hidden_2d: np.ndarray, f0_features_2d: np.ndarray) -> np.ndarray:
        out = self.tone_session.run(
            None,
            {
                "pooled_hidden": np.asarray(pooled_hidden_2d, dtype=np.float32),
                "f0_features": np.asarray(f0_features_2d, dtype=np.float32),
            },
        )[0]
        return np.asarray(out, dtype=np.float32)


class PronunciationScorer:
    """Forced-Alignment + GOP + Competitor Scorer for Northern Vietnamese Pronunciation."""

    def __init__(
        self,
        acoustic_fn: Callable[[np.ndarray], tuple[np.ndarray, np.ndarray]],
        tone_fn: Callable[[np.ndarray, np.ndarray], np.ndarray],
        thresholds: PronunciationThresholds | None = None,
        model_id: str = DEFAULT_PRON_MODEL_ID,
    ) -> None:
        self._acoustic_fn = acoustic_fn
        self._tone_fn = tone_fn
        self.thresholds = thresholds or PronunciationThresholds()
        self.model_id = model_id
        self.lock = threading.Lock()

    @classmethod
    def from_model_dir(
        cls,
        model_dir: str | Path,
        prefer_quantized: bool = True,
        intra_op_threads: int = 4,
    ) -> "PronunciationScorer":
        rt = OnnxPronunciationRuntime(
            model_dir=model_dir,
            prefer_quantized=prefer_quantized,
            intra_op_threads=intra_op_threads,
        )
        scorer = cls(
            acoustic_fn=rt.infer_acoustic,
            tone_fn=rt.infer_tones,
            thresholds=rt.thresholds,
            model_id=rt.model_id,
        )
        scorer.warmup()
        return scorer

    def warmup(self) -> None:
        dummy = (0.04 * np.sin(2.0 * np.pi * 200.0 * np.arange(8000, dtype=np.float32) / SAMPLE_RATE)).astype(np.float32)
        ctc_lp, tone_h = self._acoustic_fn(dummy)
        T = max(1, int(tone_h.shape[0]))
        pooled = pool_tone_span_numpy(tone_h, 0, T).reshape(1, -1)
        f0_dummy = np.zeros((1, 5), dtype=np.float32)
        self._tone_fn(pooled, f0_dummy)

    def _extract_features(self, samples: np.ndarray) -> tuple[np.ndarray, np.ndarray, UtteranceF0Track, int]:
        trimmed, trim_offset = trim_silence_16k(samples, SAMPLE_RATE)
        ctc_log_probs, tone_hidden = self._acoustic_fn(trimmed)
        T = int(ctc_log_probs.shape[0])
        f0_track = track_utterance_f0(trimmed, num_frames=T, sr=SAMPLE_RATE)
        return ctc_log_probs, tone_hidden, f0_track, trim_offset

    def _score_syllables_from_features(
        self,
        ctc_log_probs: np.ndarray,
        tone_hidden: np.ndarray,
        f0_track: UtteranceF0Track,
        trim_offset: int,
        target_text: str,
        learner_profile: str = "NORTH_STANDARD",
    ) -> tuple[list[SyllableScore], float]:
        profile = (learner_profile or "NORTH_STANDARD").strip().upper()
        if profile not in LEARNER_PROFILES:
            raise ValueError(f"INVALID_LEARNER_PROFILE: {learner_profile!r}")
        is_ethnic = profile == "ETHNIC_MINORITY"
        thr = self.thresholds

        syllables = g2p_phrase(target_text)
        if not syllables:
            raise ValueError("EMPTY_TARGET_TEXT")

        T = int(ctc_log_probs.shape[0])
        syl_spans, per_syl_tokens = ctc_viterbi_forced_align(ctc_log_probs, syllables)

        # Compute pooled tone hidden + F0 contour features for all syllables in one vectorized call
        pooled_list: list[np.ndarray] = []
        f0_feat_list: list[np.ndarray] = []
        rime_spans: list[tuple[int, int]] = []
        for s_idx, syl in enumerate(syllables):
            s_frame, e_frame = syl_spans[s_idx]
            toks = per_syl_tokens[s_idx]
            # Rime span starts after initial consonant (if present) so unvoiced onset doesn't pollute F0
            if syl.initial != "∅" and len(toks) >= 2:
                r_start = min(e_frame - 1, toks[1].start_frame)
            else:
                r_start = s_frame
            r_end = max(r_start + 1, e_frame)
            rime_spans.append((r_start, r_end))
            pooled_list.append(pool_tone_span_numpy(tone_hidden, r_start, r_end))
            f0_feat_list.append(extract_syllable_f0_features(f0_track, r_start, r_end))

        pooled_mat = np.stack(pooled_list, axis=0)
        f0_mat = np.stack(f0_feat_list, axis=0)
        tone_log_probs_mat = self._tone_fn(pooled_mat, f0_mat)  # [N_syl, 6]

        results: list[SyllableScore] = []
        total_phrase_ll = 0.0

        for s_idx, syl in enumerate(syllables):
            s_frame, e_frame = syl_spans[s_idx]
            toks = per_syl_tokens[s_idx]
            # Expand syllable window by ±2 frames for CTC forward competitor likelihood comparison
            win_s = max(0, s_frame - 2)
            win_e = min(T, e_frame + 2)
            sub_lp = ctc_log_probs[win_s:win_e]

            base_ctc_ll = ctc_forward_log_likelihood(sub_lp, syl.ctc_ids)
            total_phrase_ll += base_ctc_ll

            competitors = get_confusion_competitors(syl, profile)
            ini_comps = [c for c in competitors if c.focus_unit == "initial"]
            rime_comps = [c for c in competitors if c.focus_unit == "rime"]
            tone_comps = [c for c in competitors if c.focus_unit == "tone"]

            # --- 1. INITIAL SCORING ---
            if syl.initial == "∅":
                # Check if an unexpected consonant onset was inserted at syllable start
                o_end = min(T, s_frame + 2)
                onset_win = ctc_log_probs[max(0, s_frame - 1) : max(s_frame + 1, o_end)]
                best_ins_lp = float(np.max(onset_win[:, _ONSET_IDS])) if onset_win.size else -10.0
                nuc_id = PHONEME_TO_ID[syl.nucleus]
                nuc_lp = float(np.max(onset_win[:, [0, nuc_id]])) if onset_win.size else -0.1
                ini_gop = min(0.0, nuc_lp - best_ins_lp)
                best_onset_clarity = float(max(nuc_lp, best_ins_lp))
                ini_margin = float(nuc_lp - best_ins_lp + 1.5)
                ini_ok = ini_margin >= thr.initial_margin_min
                ini_heard = "∅" if ini_ok else PHONEME_VOCAB[int(_ONSET_IDS[int(np.argmax(np.max(onset_win[:, _ONSET_IDS], axis=0)))])]
                ini_hint = ""
            else:
                ini_span = toks[0]
                o_s = max(0, ini_span.start_frame - 2)
                o_e = min(T, ini_span.end_frame + 2)
                o_lp = ctc_log_probs[o_s:o_e]
                exp_id = ini_span.token_id
                exp_peak = float(np.max(o_lp[:, exp_id])) if o_lp.size else -10.0
                all_onset_peaks = np.max(o_lp[:, _ONSET_IDS], axis=0) if o_lp.size else np.full(_ONSET_IDS.size, -10.0)
                best_any_idx = int(np.argmax(all_onset_peaks))
                best_any_onset = PHONEME_VOCAB[int(_ONSET_IDS[best_any_idx])]
                ini_gop = min(0.0, float(exp_peak - float(all_onset_peaks[best_any_idx])))
                best_onset_clarity = float(all_onset_peaks[best_any_idx])

                best_comp_hint = ""
                if ini_comps:
                    best_diff = math.inf
                    worst_comp: ConfusionCompetitor | None = None
                    for comp in ini_comps:
                        comp_ll = ctc_forward_log_likelihood(sub_lp, comp.syllable.ctc_ids)
                        comp_id = PHONEME_TO_ID[comp.competitor]
                        comp_peak = float(np.max(o_lp[:, comp_id])) if o_lp.size else -10.0
                        # Blend full-syllable CTC forward LLR (scaled to phoneme span) + local onset peak LLR
                        span_scale = max(2.0, float(win_e - win_s) * 0.45)
                        combined_llr = 0.55 * ((base_ctc_ll - comp_ll) * span_scale) + 0.45 * (exp_peak - comp_peak)
                        # Natural colloquial Northern r -> z allowance when not an explicit r drill
                        if syl.ortho_initial == "r" and comp.competitor == "z" and profile == "NORTH_STANDARD":
                            combined_llr += 0.35
                        if combined_llr < best_diff:
                            best_diff = combined_llr
                            worst_comp = comp
                    ini_margin = float(best_diff)
                    if ini_margin >= thr.initial_margin_min and ini_gop >= thr.initial_gop_min:
                        ini_ok = True
                        ini_heard = syl.initial
                    else:
                        ini_ok = False
                        ini_heard = worst_comp.competitor if (worst_comp is not None and ini_margin < thr.initial_margin_min) else best_any_onset
                        best_comp_hint = worst_comp.hint if worst_comp is not None else ""
                else:
                    # Non-pair initial (e.g. m, b, h): compare against second-best onset
                    sorted_peaks = np.sort(all_onset_peaks)
                    second_peak = float(sorted_peaks[-2]) if sorted_peaks.size >= 2 else -10.0
                    ini_margin = float(exp_peak - second_peak) if best_any_onset == syl.initial else float(exp_peak - float(all_onset_peaks[best_any_idx]))
                    ini_ok = ini_margin >= 0.0 and ini_gop >= thr.initial_gop_min
                    ini_heard = syl.initial if ini_ok else best_any_onset
                ini_hint = best_comp_hint if not ini_ok else ""

            ini_score = UnitScore(
                expected=syl.initial,
                heard=ini_heard,
                gop=ini_gop,
                margin=ini_margin,
                ok=ini_ok,
            )

            # --- 2. RIME & FINAL CODA SCORING ---
            rime_toks = toks[1:] if (syl.initial != "∅" and len(toks) >= 2) else toks
            rime_gops: list[float] = []
            rime_clarities: list[float] = []
            coda_peak_lp = 0.0
            for rt in rime_toks:
                rs = max(0, rt.start_frame - 2)
                re_ = min(T, rt.end_frame + 2)
                rlp = ctc_log_probs[rs:re_]
                b_ids = _broad_class_for_id(rt.token_id)
                tp = float(np.max(rlp[:, rt.token_id])) if rlp.size else -10.0
                bp = float(np.max(rlp[:, b_ids])) if rlp.size else -10.0
                rime_gops.append(min(0.0, tp - bp))
                rime_clarities.append(bp)
                if syl.coda in CONSONANT_CODAS and rt.token == CODA_TO_CTC[syl.coda]:
                    coda_peak_lp = tp
            rime_gop = float(np.mean(rime_gops)) if rime_gops else -3.0
            best_rime_clarity = float(np.mean(rime_clarities)) if rime_clarities else -3.0

            rime_hint = ""
            if rime_comps:
                best_r_diff = math.inf
                worst_r_comp: ConfusionCompetitor | None = None
                coda_tok_span = rime_toks[-1] if (syl.coda in CONSONANT_CODAS and rime_toks) else None
                c_s = max(0, coda_tok_span.start_frame - 2) if coda_tok_span else max(0, e_frame - 5)
                c_e = min(T, (coda_tok_span.end_frame if coda_tok_span else e_frame) + 2)
                c_lp = ctc_log_probs[c_s:c_e]

                for comp in rime_comps:
                    comp_ll = ctc_forward_log_likelihood(sub_lp, comp.syllable.ctc_ids)
                    span_scale = max(2.0, float(win_e - win_s) * 0.48)
                    ctc_diff = (base_ctc_ll - comp_ll) * span_scale

                    if comp.kind == "coda_substitution" and syl.coda in CONSONANT_CODAS and comp.syllable.coda in CONSONANT_CODAS:
                        exp_cid = PHONEME_TO_ID[CODA_TO_CTC[syl.coda]]
                        cmp_cid = PHONEME_TO_ID[CODA_TO_CTC[comp.syllable.coda]]
                        exp_cp = float(np.max(c_lp[:, exp_cid])) if c_lp.size else -10.0
                        cmp_cp = float(np.max(c_lp[:, cmp_cid])) if c_lp.size else -10.0
                        combined_r = 0.55 * ctc_diff + 0.45 * (exp_cp - cmp_cp)
                    elif comp.kind == "coda_deletion" and syl.coda in CONSONANT_CODAS:
                        # Explicit final coda presence check (-p/-t/-c/-ch/-m/-n/-ng/-nh vs deletion!)
                        exp_cid = PHONEME_TO_ID[CODA_TO_CTC[syl.coda]]
                        exp_cp = float(np.max(c_lp[:, exp_cid])) if c_lp.size else -10.0
                        # If coda was deleted, coda posterior stays well below thr.coda_presence_min
                        coda_presence_margin = exp_cp - thr.coda_presence_min
                        combined_r = 0.60 * ctc_diff + 0.40 * coda_presence_margin
                        if is_ethnic:
                            combined_r -= thr.ethnic_coda_prior_boost
                    else:
                        combined_r = ctc_diff

                    if combined_r < best_r_diff:
                        best_r_diff = combined_r
                        worst_r_comp = comp

                rime_margin = float(best_r_diff)
                coda_present_ok = (syl.coda not in CONSONANT_CODAS) or (coda_peak_lp >= thr.coda_presence_min - 1.2)
                if rime_margin >= thr.rime_margin_min and rime_gop >= thr.rime_gop_min and coda_present_ok:
                    rime_ok = True
                    rime_heard = syl.rime
                else:
                    rime_ok = False
                    rime_heard = worst_r_comp.competitor if worst_r_comp is not None else syl.rime
                    rime_hint = worst_r_comp.hint if worst_r_comp is not None else f"Con chú ý phát âm rõ vần '{syl.rime}' nhé!"
            else:
                # Open / glide-ended rime: check if an unwanted consonant coda was appended (e.g. "cát" spoken for "cá")
                tail_lp = ctc_log_probs[max(0, e_frame - 4) : min(T, e_frame + 2)]
                spurious_coda_lp = float(np.max(tail_lp[:, _CONSONANT_CODA_IDS])) if tail_lp.size else -10.0
                if spurious_coda_lp > -0.75:
                    spurious_tok = PHONEME_VOCAB[int(_CONSONANT_CODA_IDS[int(np.argmax(np.max(tail_lp[:, _CONSONANT_CODA_IDS], axis=0)))])]
                    rime_margin = float(-0.75 - spurious_coda_lp)
                    rime_ok = False
                    rime_heard = f"{syl.rime}{spurious_tok.lstrip('-')}"
                    rime_hint = f"Tiếng '{syl.text}' là vần mở '{syl.rime}', con không đóng âm cuối '{spurious_tok}' nhé!"
                else:
                    rime_margin = float(max(0.5, 2.0 + rime_gop))
                    rime_ok = rime_gop >= thr.rime_gop_min
                    rime_heard = syl.rime

            rime_score = UnitScore(
                expected=syl.rime,
                heard=rime_heard,
                gop=rime_gop,
                margin=rime_margin,
                ok=rime_ok,
            )

            # --- 3. NORTHERN 6-TONE SCORING ---
            t_lp = tone_log_probs_mat[s_idx]  # [6] log-probs for tones 1..6
            exp_t_idx = syl.tone - 1
            exp_t_lp = float(t_lp[exp_t_idx])
            best_t_idx = int(np.argmax(t_lp))
            tone_gop = min(0.0, float(exp_t_lp - float(t_lp[best_t_idx])))

            tone_hint = ""
            if tone_comps:
                best_t_diff = math.inf
                worst_t_comp: ConfusionCompetitor | None = None
                for comp in tone_comps:
                    c_t_idx = comp.syllable.tone - 1
                    diff = exp_t_lp - float(t_lp[c_t_idx])
                    if is_ethnic and comp.syllable.tone == 1 and syl.tone != 1:
                        diff -= thr.ethnic_tone_prior_boost
                    if diff < best_t_diff:
                        best_t_diff = diff
                        worst_t_comp = comp
                tone_margin = float(best_t_diff)
                if tone_margin >= thr.tone_margin_min and tone_gop >= thr.tone_gop_min:
                    tone_ok = True
                    tone_heard = TONE_NAMES[syl.tone]
                else:
                    tone_ok = False
                    if worst_t_comp is not None and tone_margin < thr.tone_margin_min:
                        tone_heard = worst_t_comp.competitor
                        tone_hint = worst_t_comp.hint
                    else:
                        tone_heard = TONE_NAMES[best_t_idx + 1]
                        tone_hint = f"Con chú ý dấu thanh {TONE_NAMES[syl.tone]} của tiếng '{syl.text}' nhé!"
            else:
                other_lps = [float(t_lp[i]) for i in range(6) if i != exp_t_idx]
                tone_margin = float(exp_t_lp - max(other_lps))
                tone_ok = tone_margin >= thr.tone_margin_min
                tone_heard = TONE_NAMES[syl.tone] if tone_ok else TONE_NAMES[best_t_idx + 1]

            tone_score = UnitScore(
                expected=TONE_NAMES[syl.tone],
                heard=tone_heard,
                gop=tone_gop,
                margin=tone_margin,
                ok=tone_ok,
            )

            # --- 4. OVERALL SYLLABLE VERDICT & COACHING HINT ---
            # Acoustic clarity checks whether ANY phoneme was clearly articulated (vs unintelligible noise).
            acoustic_clarity = 0.5 * (best_onset_clarity + best_rime_clarity)
            if acoustic_clarity < thr.unclear_gop_floor:
                verdict: VerdictKind = "UNCLEAR"
                hint = f"Âm thanh tiếng '{syl.text}' chưa rõ, con nói to và gần micro hơn một chút nhé!"
            elif ini_score.ok and rime_score.ok and tone_score.ok:
                verdict = "CORRECT"
                hint = f"Con phát âm tiếng '{syl.text}' rất chuẩn!"
            else:
                # Distinguish clear phonological confusion (CONFUSED) from borderline dead-zone (UNCLEAR)
                failed_units: list[tuple[float, str, float]] = []
                if not ini_score.ok:
                    failed_units.append((ini_score.margin, ini_hint or f"Con chú ý phụ âm đầu của tiếng '{syl.text}' nhé!", thr.initial_confused_max))
                if not rime_score.ok:
                    failed_units.append((rime_score.margin, rime_hint or f"Con chú ý vần '{syl.rime}' của tiếng '{syl.text}' nhé!", thr.rime_confused_max))
                if not tone_score.ok:
                    failed_units.append((tone_score.margin, tone_hint or f"Con chú ý thanh {TONE_NAMES[syl.tone]} của tiếng '{syl.text}' nhé!", thr.tone_confused_max))

                failed_units.sort(key=lambda item: item[0])
                worst_margin, primary_hint, confused_cutoff = failed_units[0]
                any_clearly_confused = any(m <= cutoff for (m, _, cutoff) in failed_units)
                if any_clearly_confused:
                    verdict = "CONFUSED"
                    hint = primary_hint
                else:
                    verdict = "UNCLEAR"
                    hint = f"Tiếng '{syl.text}' gần đúng rồi, con đọc chậm và rõ hơn một chút nhé! ({primary_hint})"

            offset_ms = (trim_offset / float(SAMPLE_RATE)) * 1000.0
            start_ms = offset_ms + s_frame * 20.0
            end_ms = offset_ms + e_frame * 20.0
            results.append(
                SyllableScore(
                    text=syl.text,
                    initial=ini_score,
                    rime=rime_score,
                    tone=tone_score,
                    verdict=verdict,
                    hint=hint,
                    start_ms=start_ms,
                    end_ms=end_ms,
                )
            )

        mean_phrase_ll = total_phrase_ll / max(1, len(syllables))
        return results, mean_phrase_ll

    def score_samples(
        self,
        samples: np.ndarray,
        target_text: str,
        learner_profile: str = "NORTH_STANDARD",
    ) -> dict[str, Any]:
        """Score pre-decoded 16 kHz mono float32 PCM samples against ``target_text``."""
        t0 = time.perf_counter()
        x = np.asarray(samples, dtype=np.float32).reshape(-1)
        if x.size == 0 or not np.all(np.isfinite(x)):
            raise InvalidAudioError()

        rms = float(np.sqrt(np.mean(x.astype(np.float64) ** 2)))
        duration = float(x.size) / float(SAMPLE_RATE)
        if duration < 0.20 or rms < 0.0015:
            syls = g2p_phrase(target_text)
            if not syls:
                raise ValueError("EMPTY_TARGET_TEXT")
            unclear_syls = [
                SyllableScore(
                    text=s.text,
                    initial=UnitScore(s.initial, "∅", -6.0, -3.0, False),
                    rime=UnitScore(s.rime, "", -6.0, -3.0, False),
                    tone=UnitScore(TONE_NAMES[s.tone], "ngang", -6.0, -3.0, False),
                    verdict="UNCLEAR",
                    hint="Chưa nghe rõ tiếng nói, con đọc to và rõ hơn nhé!",
                )
                for s in syls
            ]
            return {
                "targetText": normalize_vietnamese_text(target_text),
                "learnerProfile": (learner_profile or "NORTH_STANDARD").strip().upper(),
                "overallVerdict": "UNCLEAR",
                "coachingHint": "Chưa nghe rõ tiếng nói, con đọc to và rõ hơn nhé!",
                "syllables": [s.to_dict() for s in unclear_syls],
                "syllableObjects": unclear_syls,
                "acousticScore": -25.0,
                "calibrated": bool(self.thresholds.calibrated),
                "modelId": self.model_id,
                "durationSeconds": round(duration, 3),
                "latencyMs": round((time.perf_counter() - t0) * 1000.0, 2),
            }

        with self.lock:
            ctc_lp, tone_h, f0_track, trim_offset = self._extract_features(x)

        syl_scores, phrase_ll = self._score_syllables_from_features(
            ctc_lp,
            tone_h,
            f0_track,
            trim_offset,
            target_text=target_text,
            learner_profile=learner_profile,
        )

        verdicts = [s.verdict for s in syl_scores]
        if all(v == "CORRECT" for v in verdicts):
            overall: VerdictKind = "CORRECT"
            coaching = "Tuyệt vời! Con phát âm đúng cả âm đầu, vần và dấu thanh rồi!"
        elif any(v == "CONFUSED" for v in verdicts):
            overall = "CONFUSED"
            first_conf = next(s for s in syl_scores if s.verdict == "CONFUSED")
            coaching = first_conf.hint
        else:
            overall = "UNCLEAR"
            first_unc = next(s for s in syl_scores if s.verdict != "CORRECT")
            coaching = first_unc.hint

        return {
            "targetText": normalize_vietnamese_text(target_text),
            "learnerProfile": (learner_profile or "NORTH_STANDARD").strip().upper(),
            "overallVerdict": overall,
            "coachingHint": coaching,
            "syllables": [s.to_dict() for s in syl_scores],
            "syllableObjects": syl_scores,
            "acousticScore": round(float(phrase_ll), 4),
            "calibrated": bool(self.thresholds.calibrated),
            "modelId": self.model_id,
            "durationSeconds": round(duration, 3),
            "latencyMs": round((time.perf_counter() - t0) * 1000.0, 2),
        }

    def score_payload(
        self,
        payload: bytes,
        target_text: str,
        learner_profile: str = "NORTH_STANDARD",
    ) -> dict[str, Any]:
        """Decode audio bytes (using zero-PyAV PCM16k fast path when WAV) and score ``target_text``."""
        t0 = time.perf_counter()
        decoded = decode_audio(payload)
        res = self.score_samples(decoded.samples, target_text=target_text, learner_profile=learner_profile)
        res["qualityCode"] = decoded.code
        res["latencyMs"] = round((time.perf_counter() - t0) * 1000.0, 2)
        res.pop("syllableObjects", None)
        return res

    def score_quick_payload(
        self,
        payload: bytes,
        target_text: str | None = None,
        candidates: Sequence[str] | None = None,
        learner_profile: str = "NORTH_STANDARD",
        max_duration_seconds: float = 1.5,
    ) -> dict[str, Any]:
        """Ultra-fast single-pass ONNX scorer for ``/pronunciation/quick`` (WordRain game <= 1.5s).

        Runs the Wav2Vec2 ONNX encoder **once** and evaluates ``target_text`` or all ``candidates``
        on the shared frame log-posteriors in < 100 ms P50 on CPU!
        """
        t0 = time.perf_counter()
        decoded = decode_audio(payload)
        if decoded.duration > max_duration_seconds + 0.05:
            raise ValueError("QUICK_AUDIO_TOO_LONG")

        cand_list: list[str] = []
        if candidates:
            for c in candidates:
                nc = normalize_vietnamese_text(c)
                if nc and nc not in cand_list:
                    cand_list.append(nc)
        if target_text:
            nt = normalize_vietnamese_text(target_text)
            if nt and nt not in cand_list:
                cand_list.insert(0, nt)
        if not cand_list:
            raise ValueError("EMPTY_TARGET_TEXT")

        if decoded.code in ("NO_SPEECH", "TOO_QUIET") or decoded.rms < 0.002:
            primary = cand_list[0]
            res = self.score_samples(np.zeros(int(0.1 * SAMPLE_RATE), dtype=np.float32), primary, learner_profile)
            res.pop("syllableObjects", None)
            return {
                "matchedText": None,
                "matchedIndex": -1,
                "verdict": "UNCLEAR",
                "targetText": primary,
                "syllables": res["syllables"],
                "coachingHint": res["coachingHint"],
                "candidateScores": [{"text": c, "acousticScore": -25.0, "verdict": "UNCLEAR"} for c in cand_list],
                "calibrated": bool(self.thresholds.calibrated),
                "modelId": self.model_id,
                "durationSeconds": decoded.duration,
                "latencyMs": round((time.perf_counter() - t0) * 1000.0, 2),
            }

        # Single ONNX forward pass across all WordRain candidates!
        with self.lock:
            ctc_lp, tone_h, f0_track, trim_offset = self._extract_features(decoded.samples)

        eval_items: list[dict[str, Any]] = []
        for idx, cand in enumerate(cand_list):
            syl_scores, cand_ll = self._score_syllables_from_features(
                ctc_lp,
                tone_h,
                f0_track,
                trim_offset,
                target_text=cand,
                learner_profile=learner_profile,
            )
            # Combine CTC likelihood with tone log-prob for crisp tonal card disambiguation
            tone_bonus = float(np.mean([s.tone.gop for s in syl_scores])) if syl_scores else 0.0
            rank_score = float(cand_ll + 0.35 * tone_bonus)
            verdicts = [s.verdict for s in syl_scores]
            if all(v == "CORRECT" for v in verdicts):
                c_verdict: VerdictKind = "CORRECT"
            elif any(v == "CONFUSED" for v in verdicts):
                c_verdict = "CONFUSED"
            else:
                c_verdict = "UNCLEAR"
            eval_items.append(
                {
                    "index": idx,
                    "text": cand,
                    "rankScore": rank_score,
                    "acousticScore": round(float(cand_ll), 4),
                    "verdict": c_verdict,
                    "syllables": [s.to_dict() for s in syl_scores],
                    "hint": syl_scores[0].hint if syl_scores else "",
                }
            )

        # If target_text was explicitly supplied without multi-card choice, report against target_text;
        # otherwise pick best-matching candidate card whose pronunciation is CORRECT!
        if target_text and (not candidates or len(cand_list) == 1):
            chosen = eval_items[0]
        else:
            correct_items = [it for it in eval_items if it["verdict"] == "CORRECT"]
            pool = correct_items if correct_items else eval_items
            chosen = max(pool, key=lambda it: it["rankScore"])

        matched_text = chosen["text"] if chosen["verdict"] == "CORRECT" else None
        matched_index = chosen["index"] if chosen["verdict"] == "CORRECT" else -1
        return {
            "matchedText": matched_text,
            "matchedIndex": matched_index,
            "verdict": chosen["verdict"],
            "targetText": chosen["text"],
            "syllables": chosen["syllables"],
            "coachingHint": chosen["hint"],
            "candidateScores": [
                {
                    "text": it["text"],
                    "acousticScore": it["acousticScore"],
                    "rankScore": round(it["rankScore"], 4),
                    "verdict": it["verdict"],
                }
                for it in eval_items
            ],
            "calibrated": bool(self.thresholds.calibrated),
            "modelId": self.model_id,
            "durationSeconds": decoded.duration,
            "latencyMs": round((time.perf_counter() - t0) * 1000.0, 2),
        }
