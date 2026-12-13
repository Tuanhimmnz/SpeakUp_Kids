"""Honest multi-source L/N contrastive evaluation benchmark (Phase 1.4 & 3.7).

Evaluates 3 real cohorts through SpeechEngine.score_candidates (`phowhisper-base-vi-5stage-v4`):
  1. `synth_target_hoaimy`: Synthetic `vi-VN-HoaiMyNeural` reading TRUE targets (tuning split).
  2. `synth_mispronounced_2voices`: Deliberate L<->N mispronounced foils across TWO voices
     (`vi-VN-HoaiMyNeural` female + held-out `vi-VN-NamMinhNeural` male).
  3. `human_cc0_adult`: Real human adult CC0 recordings from `apps/web/public/audio/curated-vi/`
     that contain initial `l-` or `n-` (held-out real-voice evaluation).

Also materializes 4 deterministic 16kHz mono PCM mispronounced showcase clips in
`apps/web/public/audio/curated-vi/` (`mispronounced-*.wav`, gitignored by `*.wav` rule)
so `/voice-lab` has live "Thử bản thu NÓI SAI" verification without committing raw audio to Git.

Explicitly reports `calibrated = False` and `childDataUsed = False`.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import os
import re
import statistics
import sys
import unicodedata
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "speech"))
os.environ.setdefault("SPEECH_MODEL", "phowhisper-base-vi-5stage-v4")
os.chdir(ROOT)

import av  # noqa: E402
import edge_tts  # noqa: E402
import numpy as np  # noqa: E402

import app as speech_app  # noqa: E402

CACHE_DIR = ROOT / ".cache" / "ln-contrast-eval"
PUBLIC_CURATED_DIR = ROOT / "apps" / "web" / "public" / "audio" / "curated-vi"

TARGET_MARGIN = 0.28
FOIL_MARGIN = -0.22


def clean_tokens(text: str) -> list[str]:
    norm = unicodedata.normalize("NFC", text or "").lower()
    norm = re.sub(r"[^\w\s]+", " ", norm, flags=re.UNICODE)
    return [t for t in norm.split() if t]


def initial_ln(tok: str) -> str | None:
    if tok.startswith(("ngh", "ng", "nh")):
        return None
    if tok.startswith("l"):
        return "l"
    if tok.startswith("n"):
        return "n"
    return None


def swap_first_ln(text: str) -> str | None:
    toks = clean_tokens(text)
    for i, t in enumerate(toks):
        ini = initial_ln(t)
        if ini == "l":
            toks[i] = "n" + t[1:]
            return " ".join(toks)
        if ini == "n":
            toks[i] = "l" + t[1:]
            return " ".join(toks)
    return None


def mp3_bytes_to_wav16k(mp3_bytes: bytes) -> bytes:
    container = av.open(io.BytesIO(mp3_bytes))
    resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
    pcm_chunks: list[np.ndarray] = []
    for frame in container.decode(audio=0):
        for out_frame in resampler.resample(frame):
            arr = out_frame.to_ndarray().reshape(-1)
            pcm_chunks.append(arr)
    for out_frame in resampler.resample(None):
        arr = out_frame.to_ndarray().reshape(-1)
        pcm_chunks.append(arr)
    container.close()
    pcm = np.concatenate(pcm_chunks) if pcm_chunks else np.zeros(16000, dtype=np.int16)
    # Normalize peak to -3 dBFS (~23170 int16)
    peak = int(np.max(np.abs(pcm))) if pcm.size else 0
    if peak > 0:
        scale = min(6.0, 23170.0 / float(peak))
        pcm = np.clip(np.round(pcm.astype(np.float64) * scale), -32767, 32767).astype(np.int16)
    pad = np.zeros(2400, dtype=np.int16)  # 150ms lead/tail silence
    pcm = np.concatenate([pad, pcm, pad])
    out = io.BytesIO()
    with wave.open(out, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(pcm.tobytes())
    return out.getvalue()


async def synth_wav_cached(spoken_text: str, voice: str, slug: str, slow_fallback: bool = False) -> tuple[Path, str]:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    out_path = CACHE_DIR / f"{slug}.wav"
    meta_path = CACHE_DIR / f"{slug}.engine.txt"
    if out_path.is_file() and out_path.stat().st_size > 1024:
        eng = meta_path.read_text(encoding="utf-8").strip() if meta_path.is_file() else voice
        return out_path, eng

    mp3_bytes: bytes | None = None
    used_engine = f"edge_tts:{voice}"
    for rate_try in ("-8%", "+0%"):
        try:
            comm = edge_tts.Communicate(spoken_text, voice=voice, rate=rate_try)
            mp3_buf = bytearray()
            async for chunk in comm.stream():
                if chunk.get("type") == "audio":
                    mp3_buf.extend(chunk["data"])
            if len(mp3_buf) >= 256:
                mp3_bytes = bytes(mp3_buf)
                break
        except Exception:
            await asyncio.sleep(0.25)

    if mp3_bytes is None:
        from gtts import gTTS

        used_engine = "gtts_vi_slow" if slow_fallback else "gtts_vi_normal"
        mp3_io = io.BytesIO()
        tts = gTTS(text=spoken_text, lang="vi", slow=slow_fallback)
        await asyncio.to_thread(tts.write_to_fp, mp3_io)
        mp3_bytes = mp3_io.getvalue()

    wav_bytes = mp3_bytes_to_wav16k(mp3_bytes)
    out_path.write_bytes(wav_bytes)
    meta_path.write_text(used_engine, encoding="utf-8")
    return out_path, used_engine


def free_decode_verdict(target: str, foil: str, transcript: str | None) -> str:
    t_toks = clean_tokens(target)
    f_toks = clean_tokens(foil)
    o_toks = clean_tokens(transcript or "")
    if not o_toks:
        return "NO_SPEECH"
    if o_toks == t_toks:
        return "TARGET_HEARD"
    if o_toks == f_toks:
        return "FOIL_HEARD"
    # Check focus syllable initial substitution
    for idx, tt in enumerate(t_toks):
        t_ini = initial_ln(tt)
        if t_ini and idx < len(o_toks):
            o_ini = initial_ln(o_toks[idx])
            if o_ini and o_ini != t_ini and tt[1:] == o_toks[idx][1:]:
                return "FOIL_HEARD"
    return "UNSURE"


def two_afc_verdict(margin: float | None) -> str:
    if margin is None:
        return "UNSURE"
    return "TARGET_HEARD" if margin > 0 else "FOIL_HEARD"


def hybrid_verdict(
    target: str,
    foil: str,
    transcript: str | None,
    lp_target: float | None,
    lp_foil: float | None,
) -> str:
    fd = free_decode_verdict(target, foil, transcript)
    if fd == "NO_SPEECH":
        return "NO_SPEECH"
    if lp_target is None or lp_foil is None:
        return fd
    margin = lp_target - lp_foil
    if fd == "FOIL_HEARD":
        if margin > 0.85 and lp_target > -0.6:
            return "UNSURE"
        return "FOIL_HEARD"
    if fd == "TARGET_HEARD":
        if lp_target < -8.0 and lp_foil < -8.0:
            return "UNSURE"
        if margin <= FOIL_MARGIN:
            return "FOIL_HEARD"
        if margin < TARGET_MARGIN:
            return "UNSURE"
        return "TARGET_HEARD"
    # fd == UNSURE
    t_toks = clean_tokens(target)
    o_toks = clean_tokens(transcript or "")
    focus_indices = [i for i, tok in enumerate(t_toks) if initial_ln(tok) is not None]
    initials_match = bool(focus_indices) and all(
        idx < len(o_toks) and initial_ln(o_toks[idx]) == initial_ln(t_toks[idx])
        for idx in focus_indices
    )
    if margin <= -0.35 and lp_foil > -8.0:
        return "FOIL_HEARD"
    if initials_match and margin >= 0.45 and lp_target > -5.5:
        return "TARGET_HEARD"
    return "UNSURE"


async def prepare_datasets() -> tuple[list[dict], list[dict]]:
    cases: list[dict] = []

    # 1. Cohort A: 16 curriculum HoaiMy target WAVs (expected = TARGET_HEARD)
    manifest = json.loads((ROOT / "docs/curriculum/v30-5stage-manifest.json").read_text(encoding="utf-8"))
    ln_items = [x for x in manifest["items"] if x.get("phonologicalPair") == "l/n"]
    for item in ln_items[:16]:
        target = item["targetText"]
        foil = swap_first_ln(target)
        if not foil:
            continue
        wav_path = ROOT / "apps/web/public" / item["modelAudio"].lstrip("/")
        if wav_path.is_file():
            cases.append(
                {
                    "cohort": "synth_target_hoaimy",
                    "voice": "vi-VN-HoaiMyNeural",
                    "target": target,
                    "foil": foil,
                    "spoken": target,
                    "expected": "TARGET_HEARD",
                    "wav": wav_path,
                }
            )

    # 2. Cohort B: Deliberate L<->N mispronunciations across HoaiMy (female) & NamMinh (male, held-out voice)
    mispronounced_specs = [
        ("nón lá", "lón lá", "lon-la-for-non-la"),
        ("nón lá", "nón ná", "non-na-for-non-la"),
        ("no", "lo", "lo-for-no"),
        ("lo", "no", "no-for-lo"),
        ("nửa", "lửa", "lua-for-nua"),
        ("lửa", "nửa", "nua-for-lua"),
        ("nồi", "lồi", "loi-for-noi"),
        ("lồi", "nồi", "noi-for-loi"),
        ("nặng", "lặng", "lang-for-nang"),
        ("lặng", "nặng", "nang-for-lang"),
        ("làm bài", "nàm bài", "nam-bai-for-lam-bai"),
        ("con lợn", "con nợn", "con-non-for-con-lon"),
    ]
    showcase_exports: list[dict] = []
    PUBLIC_CURATED_DIR.mkdir(parents=True, exist_ok=True)

    for target, spoken_foil, base_slug in mispronounced_specs:
        for voice, vtag, slow_fb in (
            ("vi-VN-HoaiMyNeural", "voiceA", False),
            ("vi-VN-NamMinhNeural", "voiceB", True),
        ):
            wav_path, used_eng = await synth_wav_cached(
                spoken_foil, voice, f"mis-{vtag}-{base_slug}", slow_fallback=slow_fb
            )
            cases.append(
                {
                    "cohort": f"synth_mispronounced_{vtag}",
                    "voice": used_eng,
                    "target": target,
                    "foil": spoken_foil,
                    "spoken": spoken_foil,
                    "expected": "FOIL_HEARD",
                    "wav": wav_path,
                }
            )
            if vtag == "voiceA" and base_slug in (
                "lon-la-for-non-la",
                "non-na-for-non-la",
                "lo-for-no",
                "nam-bai-for-lam-bai",
            ):
                pub_name = f"mispronounced-{base_slug}.wav"
                pub_path = PUBLIC_CURATED_DIR / pub_name
                data = wav_path.read_bytes()
                pub_path.write_bytes(data)
                showcase_exports.append(
                    {
                        "publicPath": f"/audio/curated-vi/{pub_name}",
                        "targetText": target,
                        "spokenMispronounced": spoken_foil,
                        "voice": used_eng,
                        "sha256": hashlib.sha256(data).hexdigest(),
                        "bytes": len(data),
                    }
                )

    # 3. Cohort C: Real human CC0 recordings in curated-vi containing initial l- or n-
    human_cc0_specs = [
        ("lá", "la.wav"),
        ("lắng nghe", "lang-nghe.wav"),
        ("lớp học", "lop-hoc.wav"),
        ("nấu ăn", "nau-an.wav"),
        ("nụ cười", "nu-cuoi.wav"),
        ("núi", "nui.wav"),
        ("nước đá", "nuoc-da.wav"),
        ("nước", "nuoc.wav"),
    ]
    for target, fname in human_cc0_specs:
        wav_path = PUBLIC_CURATED_DIR / fname
        foil = swap_first_ln(target)
        if not wav_path.is_file() or not foil:
            continue
        cases.append(
            {
                "cohort": "human_cc0_adult",
                "voice": "lingualibre-cc0-adult",
                "target": target,
                "foil": foil,
                "spoken": target,
                "expected": "TARGET_HEARD",
                "wav": wav_path,
            }
        )
        cases.append(
            {
                "cohort": "human_cc0_adult",
                "voice": "lingualibre-cc0-adult",
                "target": foil,
                "foil": target,
                "spoken": target,
                "expected": "FOIL_HEARD",
                "wav": wav_path,
            }
        )

    return cases, showcase_exports


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    cases, showcase_exports = asyncio.run(prepare_datasets())
    engine = speech_app.load_engine()
    if engine is None:
        raise SystemExit("SpeechEngine failed to load")

    results: list[dict] = []
    for idx, c in enumerate(cases):
        payload = c["wav"].read_bytes()
        # Deterministic blind order alternation
        cands = [c["target"], c["foil"]] if idx % 2 == 0 else [c["foil"], c["target"]]
        out = engine.score_candidates(payload, cands)
        by_text = {item["text"]: item["meanLogProb"] for item in out["candidates"]}
        lp_t = by_text.get(unicodedata.normalize("NFC", c["target"]).strip())
        lp_f = by_text.get(unicodedata.normalize("NFC", c["foil"]).strip())
        margin = round(lp_t - lp_f, 4) if lp_t is not None and lp_f is not None else None
        v_fd = free_decode_verdict(c["target"], c["foil"], out["transcript"])
        v_2afc = two_afc_verdict(margin)
        v_hyb = hybrid_verdict(c["target"], c["foil"], out["transcript"], lp_t, lp_f)
        results.append(
            {
                "cohort": c["cohort"],
                "voice": c["voice"],
                "target": c["target"],
                "foil": c["foil"],
                "spoken": c["spoken"],
                "expected": c["expected"],
                "transcript": out["transcript"],
                "lpTarget": lp_t,
                "lpFoil": lp_f,
                "margin": margin,
                "latencyMs": out["latencyMs"],
                "freeDecode": v_fd,
                "twoAfc": v_2afc,
                "hybrid": v_hyb,
            }
        )

    cohorts = sorted(set(r["cohort"] for r in results)) + ["ALL"]
    summary_by_cohort: dict[str, dict] = {}
    for coh in cohorts:
        sub = results if coh == "ALL" else [r for r in results if r["cohort"] == coh]
        latencies = sorted(r["latencyMs"] for r in sub)
        p50 = round(statistics.median(latencies), 1) if latencies else 0.0
        p95 = round(latencies[min(len(latencies) - 1, int(0.95 * len(latencies)))], 1) if latencies else 0.0
        methods = {}
        for m in ("freeDecode", "twoAfc", "hybrid"):
            exp_target = [r for r in sub if r["expected"] == "TARGET_HEARD"]
            exp_foil = [r for r in sub if r["expected"] == "FOIL_HEARD"]
            tp_target = sum(1 for r in exp_target if r[m] == "TARGET_HEARD")
            false_accept_foil = sum(1 for r in exp_foil if r[m] == "TARGET_HEARD")
            caught_foil = sum(1 for r in exp_foil if r[m] == "FOIL_HEARD")
            unsure = sum(1 for r in sub if r[m] == "UNSURE")
            methods[m] = {
                "n": len(sub),
                "expectedTargetN": len(exp_target),
                "expectedFoilN": len(exp_foil),
                "targetHit": f"{tp_target}/{len(exp_target)}",
                "foilCaught": f"{caught_foil}/{len(exp_foil)}",
                "falseRewardOnError": f"{false_accept_foil}/{len(exp_foil)}",
                "unsureCount": f"{unsure}/{len(sub)}",
            }
        summary_by_cohort[coh] = {
            "count": len(sub),
            "latencyP50Ms": p50,
            "latencyP95Ms": p95,
            "methods": methods,
        }

    report = {
        "generatedAt": "2026-12-05",
        "model": engine.name,
        "revision": engine.revision,
        "calibrated": False,
        "childDataUsed": False,
        "thresholds": {"targetMargin": TARGET_MARGIN, "foilMargin": FOIL_MARGIN},
        "showcaseMispronouncedClips": showcase_exports,
        "summaryByCohort": summary_by_cohort,
        "cases": results,
    }
    out_json = CACHE_DIR / "ln-contrast-benchmark-20261205.json"
    out_json.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"summaryByCohort": summary_by_cohort, "showcaseMispronouncedClips": showcase_exports}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
