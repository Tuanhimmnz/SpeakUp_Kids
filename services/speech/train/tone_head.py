"""6-class Northern Vietnamese Tone Head + Joint Wav2Vec2 Phoneme CTC & Tone Architecture.

Combines:
  1. Pretrained Vietnamese ``Wav2Vec2Model`` acoustic hidden states (768-D at 20 ms frame stride).
  2. Frame-level 48-phoneme CTC projection head (``PHONEME_VOCAB``).
  3. ``NorthernToneHead``:
     - Temporal 1D-CNN contextual encoder projecting Wav2Vec2 hidden states -> 256-D tone frames.
     - Bi-halves syllable span pooling ``[mean(s:e), mean(mid:e) - mean(s:mid)]`` (512-D) capturing
       both stationary pitch register/voice quality (creaky glottalization in ``ngã``/``nặng``) and
       rising/falling tonal trajectory.
     - Explicit fusion with the 5-D speaker-normalized syllable F0 contour vector
       ``[mean, slope, curvature, min_pos, glottal_drop]`` -> 6-class Northern tone logits
       (``1: ngang, 2: huyền, 3: sắc, 4: hỏi, 5: ngã, 6: nặng``).
"""

from __future__ import annotations

from pathlib import Path
from typing import Sequence

import torch
import torch.nn as nn
import torch.nn.functional as F
from transformers import Wav2Vec2Config, Wav2Vec2Model

TONE_HIDDEN_DIM = 256
POOLED_TONE_DIM = TONE_HIDDEN_DIM * 2  # 512: [mean_all, second_half - first_half]
F0_CONTOUR_DIM = 5                     # [mean, slope, curvature, min_pos, glottal_drop]
NUM_NORTHERN_TONES = 6


class ToneSpanClassifier(nn.Module):
    """Lightweight MLP fusing 512-D pooled syllable hidden state + 5-D normalized F0 contour."""

    def __init__(
        self,
        pooled_dim: int = POOLED_TONE_DIM,
        f0_dim: int = F0_CONTOUR_DIM,
        num_tones: int = NUM_NORTHERN_TONES,
        dropout: float = 0.12,
    ) -> None:
        super().__init__()
        self.f0_proj = nn.Sequential(
            nn.Linear(f0_dim, 32),
            nn.GELU(),
        )
        self.mlp = nn.Sequential(
            nn.Linear(pooled_dim + 32, 160),
            nn.GELU(),
            nn.Dropout(dropout),
            nn.Linear(160, num_tones),
        )

    def forward(self, pooled_hidden: torch.Tensor, f0_features: torch.Tensor) -> torch.Tensor:
        """Return 6-class tone logits ``[N_syllables, 6]``."""
        f0_emb = self.f0_proj(f0_features)
        fused = torch.cat([pooled_hidden, f0_emb], dim=-1)
        return self.mlp(fused)


class NorthernToneHead(nn.Module):
    """Contextual frame tone encoder + syllable span pooler + F0 contour fusion head."""

    def __init__(
        self,
        hidden_size: int = 768,
        tone_dim: int = TONE_HIDDEN_DIM,
        f0_dim: int = F0_CONTOUR_DIM,
        num_tones: int = NUM_NORTHERN_TONES,
        dropout: float = 0.12,
    ) -> None:
        super().__init__()
        self.conv1 = nn.Conv1d(hidden_size, tone_dim, kernel_size=5, padding=2)
        self.norm1 = nn.GroupNorm(16, tone_dim)
        self.conv2 = nn.Conv1d(tone_dim, tone_dim, kernel_size=5, padding=2)
        self.norm2 = nn.GroupNorm(16, tone_dim)
        self.dropout = nn.Dropout(dropout)
        self.classifier = ToneSpanClassifier(
            pooled_dim=tone_dim * 2,
            f0_dim=f0_dim,
            num_tones=num_tones,
            dropout=dropout,
        )

    def encode_frames(self, hidden_states: torch.Tensor) -> torch.Tensor:
        """Project Wav2Vec2 ``[B, T, H]`` -> contextualized tone frames ``[B, T, 256]``."""
        x = hidden_states.transpose(1, 2)  # [B, H, T]
        x = F.gelu(self.norm1(self.conv1(x)))
        x = self.dropout(x)
        x = F.gelu(self.norm2(self.conv2(x)))
        return x.transpose(1, 2)  # [B, T, 256]

    @staticmethod
    def pool_span(tone_frames_1d: torch.Tensor, start_frame: int, end_frame: int) -> torch.Tensor:
        """Pool ``[T, 256]`` over ``[start_frame, end_frame)`` into ``[512]`` trajectory vector.

        Matches the exact NumPy pooling formula in ``services/speech/pron/scorer.py``.
        """
        T = int(tone_frames_1d.shape[0])
        s = max(0, min(T - 1, int(start_frame)))
        e = max(s + 1, min(T, int(end_frame)))
        seg = tone_frames_1d[s:e]  # [L, 256]
        mean_all = seg.mean(dim=0)
        L = int(seg.shape[0])
        if L >= 2:
            mid = L // 2
            first_half = seg[:mid].mean(dim=0)
            second_half = seg[mid:].mean(dim=0)
            delta = second_half - first_half
        else:
            delta = torch.zeros_like(mean_all)
        return torch.cat([mean_all, delta], dim=-1)

    def classify_spans(
        self,
        tone_hidden: torch.Tensor,
        batch_spans: Sequence[tuple[int, int, int]],
        f0_features: torch.Tensor,
    ) -> torch.Tensor:
        """Classify a batch of ``(batch_idx, start_frame, end_frame)`` spans with ``f0_features [N, 5]``."""
        pooled = torch.stack(
            [self.pool_span(tone_hidden[b_idx], s_f, e_f) for (b_idx, s_f, e_f) in batch_spans],
            dim=0,
        )
        return self.classifier(pooled, f0_features)


class Wav2Vec2PhonemeToneModel(nn.Module):
    """Joint Wav2Vec2 CTC Phoneme + Northern Tone model."""

    def __init__(
        self,
        pretrained_name_or_path: str | Path,
        vocab_size: int,
        cache_dir: str | Path | None = None,
        ctc_dropout: float = 0.10,
        tone_dropout: float = 0.12,
        freeze_feature_encoder: bool = True,
    ) -> None:
        super().__init__()
        kwargs = {}
        if cache_dir is not None:
            kwargs["cache_dir"] = str(cache_dir)
        config = Wav2Vec2Config.from_pretrained(str(pretrained_name_or_path), **kwargs)
        config.apply_spec_augment = True
        config.mask_time_prob = 0.05
        config.mask_feature_prob = 0.04
        self.wav2vec2 = Wav2Vec2Model.from_pretrained(
            str(pretrained_name_or_path),
            config=config,
            **kwargs,
        )
        if freeze_feature_encoder:
            self.wav2vec2.feature_extractor._freeze_parameters()

        hidden_size = int(config.hidden_size)
        self.ctc_dropout = nn.Dropout(ctc_dropout)
        self.ctc_head = nn.Linear(hidden_size, vocab_size)
        self.tone_head = NorthernToneHead(
            hidden_size=hidden_size,
            tone_dim=TONE_HIDDEN_DIM,
            f0_dim=F0_CONTOUR_DIM,
            num_tones=NUM_NORTHERN_TONES,
            dropout=tone_dropout,
        )

    def _get_feat_extract_output_lengths(self, input_lengths: torch.Tensor) -> torch.Tensor:
        return self.wav2vec2._get_feat_extract_output_lengths(input_lengths)

    def forward(
        self,
        input_values: torch.Tensor,
        attention_mask: torch.Tensor | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        outputs = self.wav2vec2(input_values=input_values, attention_mask=attention_mask)
        hidden_states = outputs.last_hidden_state
        ctc_logits = self.ctc_head(self.ctc_dropout(hidden_states))
        tone_hidden = self.tone_head.encode_frames(hidden_states)
        return ctc_logits, tone_hidden


class OnnxAcousticExportWrapper(nn.Module):
    """Single-input ONNX wrapper: ``input_values [B, N]`` -> ``(ctc_log_probs [B, T, V], tone_hidden [B, T, 256])``."""

    def __init__(self, core: Wav2Vec2PhonemeToneModel) -> None:
        super().__init__()
        self.core = core

    def forward(self, input_values: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        # Zero-mean unit-variance waveform normalization inside ONNX graph for total runtime parity
        mean = input_values.mean(dim=-1, keepdim=True)
        var = ((input_values - mean) ** 2).mean(dim=-1, keepdim=True)
        normed = (input_values - mean) / torch.sqrt(var + 1e-7)
        ctc_logits, tone_hidden = self.core(normed, attention_mask=None)
        ctc_log_probs = F.log_softmax(ctc_logits, dim=-1)
        return ctc_log_probs, tone_hidden


class OnnxToneClassifierWrapper(nn.Module):
    """ONNX wrapper for ``ToneSpanClassifier``: ``(pooled_hidden [S, 512], f0_features [S, 5]) -> tone_log_probs [S, 6]``."""

    def __init__(self, classifier: ToneSpanClassifier) -> None:
        super().__init__()
        self.classifier = classifier

    def forward(self, pooled_hidden: torch.Tensor, f0_features: torch.Tensor) -> torch.Tensor:
        logits = self.classifier(pooled_hidden, f0_features)
        return F.log_softmax(logits, dim=-1)
