"""Zero-overhead (< 0.15 ms) pure-NumPy utterance prosody & speaking-rate telemetry (Zero PyTorch).

Computes additive non-verdict rhythm & pitch telemetry from existing Viterbi syllable spans and
``UtteranceF0Track`` without modifying pronunciation verdicts, margins, or calibrated thresholds.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Literal, Mapping, Sequence

import numpy as np

from .f0_contour import (
    TONE_CONTOUR_SHAPES,
    ToneContourShape,
    UtteranceF0Track,
    _classify_syllable_contour_slices,
    classify_syllable_f0_contour_shape,
)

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
    """Additive utterance-level speaking-rate, pause, voicing, pitch-range, and 6-tone contour summary."""

    syllables_per_second: float
    pace_band: PaceBand
    inter_syllable_pause_ms_max: float
    voiced_ratio: float
    pitch_span_semitones: float
    rhythm_coach_hint_vi: str
    syllable_contour_shapes: tuple[ToneContourShape, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return {
            "syllablesPerSecond": round(float(self.syllables_per_second), 3),
            "paceBand": self.pace_band,
            "interSyllablePauseMsMax": round(float(self.inter_syllable_pause_ms_max), 1),
            "voicedRatio": round(float(self.voiced_ratio), 4),
            "pitchSpanSemitones": round(float(self.pitch_span_semitones), 2),
            "rhythmCoachHintVi": self.rhythm_coach_hint_vi,
            "syllableContourShapes": list(self.syllable_contour_shapes),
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


def _linear_quantile_sorted(sorted_vals: list[float], q: float) -> float:
    n = len(sorted_vals)
    pos = q * float(n - 1)
    lo_i = int(pos)
    hi_i = lo_i + 1 if lo_i + 1 < n else lo_i
    return sorted_vals[lo_i] + (pos - float(lo_i)) * (sorted_vals[hi_i] - sorted_vals[lo_i])


def _derive_syllable_contour_shapes(
    raw_spans: Sequence[tuple[float, float] | None],
    f0_list: list[float],
    v_list: list[bool],
    per_list: list[float],
    rms_list: list[float],
    ref_f0_hz: float,
    first_v_idx: int,
    last_v_idx: int,
) -> tuple[ToneContourShape, ...]:
    n_syl = len(raw_spans)
    if n_syl == 0:
        return ()
    T = len(f0_list)
    valid_spans = [sp for sp in raw_spans if sp is not None]
    if T <= 0 or first_v_idx < 0 or not valid_spans:
        return tuple("UNVOICED_SHORT" for _ in range(n_syl))

    first_s_ms = valid_spans[0][0]
    last_e_ms = valid_spans[-1][1]
    track_dur_ms = float(T) * 20.0
    in_track_bounds = (
        last_e_ms <= track_dur_ms + 25.0
        and first_s_ms < float(last_v_idx + 1) * 20.0
        and last_e_ms > float(first_v_idx) * 20.0
    )
    if in_track_bounds:
        base_ms = 0.0
        frame_ms = 20.0
    else:
        anchor_start_f = max(0, first_v_idx - 1)
        anchor_end_f = min(T, last_v_idx + 2)
        span_ms_tot = max(20.0, last_e_ms - first_s_ms)
        voiced_frames_span = max(1.0, float(anchor_end_f - anchor_start_f))
        if abs(span_ms_tot - voiced_frames_span * 20.0) <= 80.0:
            frame_ms = 20.0
        else:
            raw_f_ms = span_ms_tot / voiced_frames_span
            frame_ms = 14.5 if raw_f_ms < 14.5 else (21.0 if raw_f_ms > 21.0 else raw_f_ms)
        base_ms = first_s_ms - float(anchor_start_f) * frame_ms

    inv_frame_ms = 1.0 / frame_ms
    out: list[ToneContourShape] = []
    for sp in raw_spans:
        if sp is None:
            out.append("UNVOICED_SHORT")
            continue
        s_ms, e_ms = sp
        fs = int(round((s_ms - base_ms) * inv_frame_ms))
        if fs < 0:
            fs = 0
        elif fs >= T:
            fs = T - 1
        fe = int(round((e_ms - base_ms) * inv_frame_ms))
        if fe <= fs:
            fe = fs + 1
        elif fe > T:
            fe = T
        out.append(
            _classify_syllable_contour_slices(
                f0_list[fs:fe],
                v_list[fs:fe],
                per_list[fs:fe],
                rms_list[fs:fe],
                ref_f0_hz,
            )
        )
    return tuple(out)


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
    unvoiced_shapes: tuple[ToneContourShape, ...] = tuple("UNVOICED_SHORT" for _ in range(n_syl))

    if f0_track is None or n_syl == 0 or int(f0_track.f0_hz.size) == 0:
        return UtteranceProsodySummary(
            syllables_per_second=0.0,
            pace_band="SLOW",
            inter_syllable_pause_ms_max=0.0,
            voiced_ratio=0.0,
            pitch_span_semitones=0.0,
            rhythm_coach_hint_vi=_HINT_NO_VOICE,
            syllable_contour_shapes=unvoiced_shapes,
        )

    f0_list = f0_track.f0_hz.tolist()
    v_list = f0_track.voiced.tolist()
    T = len(f0_list)
    isfinite = math.isfinite

    vf: list[float] = []
    first_v_idx = -1
    last_v_idx = -1
    for i in range(T):
        if v_list[i]:
            f = float(f0_list[i])
            if isfinite(f) and f > 0.0:
                if first_v_idx < 0:
                    first_v_idx = i
                last_v_idx = i
                vf.append(f)

    n_voiced = len(vf)
    voiced_ratio = min(1.0, max(0.0, float(n_voiced) / float(max(1, T))))

    if n_voiced >= 2:
        if n_voiced >= 6:
            vf_sorted = sorted(vf)
            lo_hz = _linear_quantile_sorted(vf_sorted, 0.05)
            hi_hz = _linear_quantile_sorted(vf_sorted, 0.95)
        else:
            lo_hz = min(vf)
            hi_hz = max(vf)
        pitch_span_st = max(0.0, 12.0 * math.log2(max(hi_hz, 1.0) / max(lo_hz, 1.0)))
    else:
        pitch_span_st = 0.0

    raw_spans: list[tuple[float, float] | None] = []
    spans: list[tuple[float, float]] = []
    for it in items:
        sp = _extract_syllable_span_ms(it)
        raw_spans.append(sp)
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
            syllable_contour_shapes=unvoiced_shapes,
        )

    contour_shapes = _derive_syllable_contour_shapes(
        raw_spans,
        f0_list,
        v_list,
        f0_track.periodicity.tolist(),
        f0_track.rms.tolist(),
        f0_track.ref_f0_hz,
        first_v_idx,
        last_v_idx,
    )

    raw_sps = float(n_syl) / max(0.10, active_span_s)
    sps = 0.0 if raw_sps < 0.0 else (12.0 if raw_sps > 12.0 else raw_sps)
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
        syllable_contour_shapes=contour_shapes,
    )


def compute_utterance_prosody(
    syl_scores: Sequence[Any] | None,
    f0_track: UtteranceF0Track | None,
    duration_seconds: float,
) -> dict[str, Any]:
    """Return additive JSON-serializable ``prosody`` telemetry dictionary in ``< 0.15 ms``."""
    return compute_utterance_prosody_summary(syl_scores, f0_track, duration_seconds).to_dict()
