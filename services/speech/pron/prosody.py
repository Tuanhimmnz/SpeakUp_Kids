"""Zero-overhead (< 0.15 ms) pure-NumPy utterance prosody & speaking-rate telemetry (Zero PyTorch).

Computes additive non-verdict rhythm & pitch telemetry from existing Viterbi syllable spans and
``UtteranceF0Track`` without modifying pronunciation verdicts, margins, or calibrated thresholds.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Literal, Mapping, Sequence

import numpy as np

from .f0_contour import UtteranceF0Track

PaceBand = Literal["SLOW", "NATURAL", "FAST"]

SLOW_PACE_MAX_SPS = 1.65
FAST_PACE_MIN_SPS = 4.85
HESITATION_PAUSE_MS = 420.0

_HINT_NO_VOICE = "Con hít thở nhẹ và nói to rõ từng tiếng gần micro hơn một chút nhé!"
_HINT_FAST_PACE = "Con nói hơi nhanh rồi, mình thả chậm nhịp lại để rõ từng tiếng nhé!"
_HINT_LONG_PAUSE = "Con nối các tiếng liền mạch và đều nhịp hơn như dòng suối nhỏ nhé!"
_HINT_SLOW_PACE = "Con giữ hơi đều và nối tiếng gọn gàng hơn một chút nhé!"
_HINT_NATURAL_PACE = "Nhịp nói của con rất vừa vặn và rõ ràng, mình tiếp tục phát huy nhé!"


@dataclass(frozen=True)
class UtteranceProsodySummary:
    """Additive utterance-level speaking-rate, pause, voicing, and pitch-range summary."""

    syllables_per_second: float
    pace_band: PaceBand
    inter_syllable_pause_ms_max: float
    voiced_ratio: float
    pitch_span_semitones: float
    rhythm_coach_hint_vi: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "syllablesPerSecond": round(float(self.syllables_per_second), 3),
            "paceBand": self.pace_band,
            "interSyllablePauseMsMax": round(float(self.inter_syllable_pause_ms_max), 1),
            "voicedRatio": round(float(self.voiced_ratio), 4),
            "pitchSpanSemitones": round(float(self.pitch_span_semitones), 2),
            "rhythmCoachHintVi": self.rhythm_coach_hint_vi,
        }


def _extract_syllable_span_ms(item: Any) -> tuple[float, float] | None:
    if isinstance(item, Mapping):
        raw_s = item.get("startMs", item.get("start_ms"))
        raw_e = item.get("endMs", item.get("end_ms"))
    else:
        raw_s = getattr(item, "start_ms", getattr(item, "startMs", None))
        raw_e = getattr(item, "end_ms", getattr(item, "endMs", None))
    if raw_s is None or raw_e is None:
        return None
    try:
        s_ms = float(raw_s)
        e_ms = float(raw_e)
    except (TypeError, ValueError):
        return None
    if not (math.isfinite(s_ms) and math.isfinite(e_ms)) or e_ms <= s_ms or s_ms < 0.0:
        return None
    return s_ms, e_ms


def compute_utterance_prosody_summary(
    syl_scores: Sequence[Any] | None,
    f0_track: UtteranceF0Track | None,
    duration_seconds: float,
) -> UtteranceProsodySummary:
    """Compute typed ``UtteranceProsodySummary`` in ``< 0.15 ms`` from aligned spans and ``f0_track``."""
    safe_dur = float(duration_seconds) if (duration_seconds is not None and math.isfinite(duration_seconds)) else 0.0
    safe_dur = max(0.0, safe_dur)
    items = list(syl_scores) if syl_scores is not None else []
    n_syl = len(items)

    if f0_track is None or n_syl == 0 or int(f0_track.f0_hz.size) == 0:
        return UtteranceProsodySummary(
            syllables_per_second=0.0,
            pace_band="SLOW",
            inter_syllable_pause_ms_max=0.0,
            voiced_ratio=0.0,
            pitch_span_semitones=0.0,
            rhythm_coach_hint_vi=_HINT_NO_VOICE,
        )

    T = int(f0_track.f0_hz.size)
    v_mask = np.asarray(f0_track.voiced, dtype=bool) & np.isfinite(f0_track.f0_hz) & (f0_track.f0_hz > 0.0)
    n_voiced = int(np.count_nonzero(v_mask))
    voiced_ratio = float(np.clip(float(n_voiced) / float(max(1, T)), 0.0, 1.0))

    if n_voiced >= 2:
        vf = f0_track.f0_hz[v_mask].astype(np.float64)
        if n_voiced >= 6:
            lo_hz = float(np.percentile(vf, 5))
            hi_hz = float(np.percentile(vf, 95))
        else:
            lo_hz = float(np.min(vf))
            hi_hz = float(np.max(vf))
        pitch_span_st = max(0.0, 12.0 * math.log2(max(hi_hz, 1.0) / max(lo_hz, 1.0)))
    else:
        pitch_span_st = 0.0

    spans: list[tuple[float, float]] = []
    for it in items:
        sp = _extract_syllable_span_ms(it)
        if sp is not None:
            spans.append(sp)

    pause_max_ms = 0.0
    if len(spans) >= 2:
        for idx in range(1, len(spans)):
            gap = spans[idx][0] - spans[idx - 1][1]
            if gap > pause_max_ms:
                pause_max_ms = gap

    if spans and (spans[-1][1] - spans[0][0]) >= 60.0:
        active_span_s = (spans[-1][1] - spans[0][0]) / 1000.0
    elif safe_dur > 0.0:
        active_span_s = max(0.12, safe_dur)
    else:
        active_span_s = max(0.12, float(T) * 0.020)

    if n_voiced == 0:
        return UtteranceProsodySummary(
            syllables_per_second=0.0,
            pace_band="SLOW",
            inter_syllable_pause_ms_max=max(0.0, pause_max_ms),
            voiced_ratio=0.0,
            pitch_span_semitones=0.0,
            rhythm_coach_hint_vi=_HINT_NO_VOICE,
        )

    sps = float(np.clip(float(n_syl) / max(0.10, active_span_s), 0.0, 12.0))
    if sps < SLOW_PACE_MAX_SPS:
        pace_band: PaceBand = "SLOW"
    elif sps > FAST_PACE_MIN_SPS:
        pace_band = "FAST"
    else:
        pace_band = "NATURAL"

    if pace_band == "FAST":
        hint = _HINT_FAST_PACE
    elif pause_max_ms >= HESITATION_PAUSE_MS:
        hint = _HINT_LONG_PAUSE
    elif pace_band == "SLOW":
        hint = _HINT_SLOW_PACE
    else:
        hint = _HINT_NATURAL_PACE

    return UtteranceProsodySummary(
        syllables_per_second=sps,
        pace_band=pace_band,
        inter_syllable_pause_ms_max=max(0.0, pause_max_ms),
        voiced_ratio=voiced_ratio,
        pitch_span_semitones=pitch_span_st,
        rhythm_coach_hint_vi=hint,
    )


def compute_utterance_prosody(
    syl_scores: Sequence[Any] | None,
    f0_track: UtteranceF0Track | None,
    duration_seconds: float,
) -> dict[str, Any]:
    """Return additive JSON-serializable ``prosody`` telemetry dictionary in ``< 0.15 ms``."""
    return compute_utterance_prosody_summary(syl_scores, f0_track, duration_seconds).to_dict()
