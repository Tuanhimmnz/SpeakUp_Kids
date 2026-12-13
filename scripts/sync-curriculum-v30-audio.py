#!/usr/bin/env python3
"""
SpeakUp Kids V30 — Scientific 5-Stage Vietnamese Phonological Curriculum & Studio WAV Generator.

Generates >= 360 (378) curated Vietnamese speech exercises across:
  - 5 Clinical/Pedagogical Stages (STAGE_1_ARTICULATION .. STAGE_5_DIALOGUE_STORY)
  - 7 Vietnamese Phonological Contrast Groups (l/n, tr/ch, s/x, r/d/gi, ng/ngh, c/k/q, hỏi/ngã)

Synthesizes natural Vietnamese audio using Microsoft Neural TTS (vi-VN-HoaiMyNeural, rate=-8%),
decodes via PyAV to canonical 16000 Hz mono 16-bit PCM WAV, trims leading/trailing silence <= 250ms,
normalizes peak amplitude to -3.0 dBFS, writes docs/curriculum/v30-5stage-manifest.json,
and optionally verifies 15 stratified WAV samples against local PhoWhisper ASR (127.0.0.1:8001).
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import io
import json
import math
import random
import re
import subprocess
import sys
import unicodedata
import urllib.request
import uuid
import wave
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import av
import edge_tts
import numpy as np

WORKSPACE_ROOT = Path(__file__).resolve().parent.parent
AUDIO_OUT_DIR = WORKSPACE_ROOT / "apps" / "web" / "public" / "audio" / "curriculum-v30"
MANIFEST_OUT_PATH = WORKSPACE_ROOT / "docs" / "curriculum" / "v30-5stage-manifest.json"

VOICE_PRIMARY = "vi-VN-HoaiMyNeural"
VOICE_FALLBACK = "vi-VN-NamMinhNeural"
TTS_RATE = "-8%"
TARGET_SAMPLE_RATE = 16000
PEAK_DBFS = -3.0
PEAK_LINEAR = 10.0 ** (PEAK_DBFS / 20.0)  # ~0.70794578

STAGE_ISLAND_ASSETS: dict[str, str] = {
    "STAGE_1_ARTICULATION": "/assets/4d/island-stage1-mouth-4d.png",
    "STAGE_2_SYLLABLE_TONE": "/assets/4d/island-stage2-tones-4d.png",
    "STAGE_3_WORD_POSITION": "/assets/4d/island-stage3-words-4d.png",
    "STAGE_4_PHRASE_CARRIER": "/assets/4d/island-stage4-phrases-4d.png",
    "STAGE_5_DIALOGUE_STORY": "/assets/4d/island-stage5-story-4d.png",
}

CONTENT_TOPICS_30 = {
    "con vật",
    "côn trùng",
    "chim",
    "cá và biển",
    "trái cây",
    "rau củ",
    "thức ăn",
    "đồ uống",
    "màu sắc",
    "hình khối",
    "số đếm",
    "gia đình",
    "cơ thể",
    "quần áo",
    "đồ dùng học tập",
    "đồ chơi",
    "nhà cửa",
    "đồ bếp",
    "phương tiện",
    "thời tiết",
    "thiên nhiên",
    "mùa và lễ Tết",
    "cảm xúc",
    "hành động",
    "nghề nghiệp",
    "trường học",
    "vị trí và phương hướng",
    "thời gian",
    "chào hỏi và lễ phép",
    "an toàn",
}

PHONOLOGICAL_PAIRS = (
    "l/n",
    "tr/ch",
    "s/x",
    "r/d/gi",
    "ng/ngh",
    "c/k/q",
    "hỏi/ngã",
)

# Exact mirror of BLOCKLIST_TERMS + FORBIDDEN_UI_RULES + FORBIDDEN_CHILD_SURFACE_RULES
STRICT_FORBIDDEN_WORDS = (
    "bạo lực",
    "đáng sợ",
    "ma quỷ",
    "máu",
    "chết",
    "đánh nhau",
    "rượu",
    "bia",
    "thuốc lá",
    "thương hiệu",
    "súng",
    "dao găm",
    "giết",
    "cờ bạc",
    "tục tĩu",
    "sai",
    "kém",
    "yếu",
    "lỗi",
    "thua",
    "thua cuộc",
    "bệnh",
    "rối loạn",
    "chẩn đoán",
    "điều trị",
    "trị liệu",
    "điểm phát âm",
    "chấm điểm phát âm",
    "phần trăm",
    "chính xác",
    "giỏi hơn bạn",
    "phát âm sai",
    "nói sai",
    "yếu kém",
    "chuẩn",
)

TONE_MAP: dict[str, tuple[str, str]] = {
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

INITIALS_ORDERED = (
    "ngh", "ng", "gh", "gi", "qu", "ch", "tr", "th", "kh", "ph", "nh",
    "đ", "b", "c", "d", "g", "h", "k", "l", "m", "n", "p", "r", "s", "t", "v", "x",
)

BASE_VOWELS = set("aăâeêioôơuưy")

VALID_VOWEL_CLUSTERS = {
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

NON_OPEN_VOWEL_CLUSTERS = {"ă", "â", "iê", "uô", "ươ", "yê", "oă", "uă", "uâ", "uyê", "oo"}
CODA_CAPABLE_VOWEL_CLUSTERS = {
    "a", "ă", "â", "e", "ê", "i", "o", "ô", "ơ", "u", "ư", "y",
    "iê", "yê", "uô", "ươ",
    "oa", "oă", "oe", "oo",
    "uă", "uâ", "uê", "uy",
    "uyê",
}
PALATAL_CODA_VOWEL_CLUSTERS = {"a", "ê", "i", "y", "oa", "uê", "uy"}
VALID_CODAS = {"", "c", "ch", "m", "n", "ng", "nh", "p", "t"}
RHYME_RE = re.compile(r"^([aăâeêioôơuưy]{1,3})(ch|ng|nh|c|m|n|p|t|)$")


def strip_diacritics(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text)
    stripped = "".join(ch for ch in nfd if not (0x0300 <= ord(ch) <= 0x036F))
    return unicodedata.normalize("NFC", stripped.replace("đ", "d").replace("Đ", "D"))


def slugify_vi(text: str) -> str:
    ascii_text = strip_diacritics(text.lower())
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_text).strip("-")
    return re.sub(r"-{2,}", "-", slug)


def analyze_syllable(raw_syllable: str) -> dict[str, Any]:
    norm = unicodedata.normalize("NFC", raw_syllable).lower().strip()
    if not norm or any(ch.isspace() for ch in norm):
        return {"valid": False, "normalized": norm, "initial": "", "rhyme": "", "tone": "ngang"}

    tone = "ngang"
    tone_marks = 0
    toneless_chars: list[str] = []
    for ch in norm:
        mapped = TONE_MAP.get(ch)
        if mapped:
            base, tone = mapped
            tone_marks += 1
            toneless_chars.append(base)
        else:
            toneless_chars.append(ch)
    if tone_marks > 1:
        return {"valid": False, "normalized": norm, "initial": "", "rhyme": "", "tone": tone}

    toneless = "".join(toneless_chars)
    initial = ""
    rhyme = toneless
    for cand in INITIALS_ORDERED:
        if toneless.startswith(cand):
            if cand == "gi":
                rest = toneless[2:]
                if rest and rest[0] in BASE_VOWELS:
                    initial = "gi"
                    rhyme = rest
                else:
                    initial = "gi"
                    rhyme = toneless[1:]
            else:
                initial = cand
                rhyme = toneless[len(cand):]
            break

    m = RHYME_RE.match(rhyme)
    if not m:
        return {"valid": False, "normalized": norm, "initial": initial, "rhyme": rhyme, "tone": tone}
    vowel_cluster, coda = m.group(1), m.group(2)
    if vowel_cluster not in VALID_VOWEL_CLUSTERS or coda not in VALID_CODAS:
        return {"valid": False, "normalized": norm, "initial": initial, "rhyme": rhyme, "tone": tone}
    if coda == "" and vowel_cluster in NON_OPEN_VOWEL_CLUSTERS:
        return {"valid": False, "normalized": norm, "initial": initial, "rhyme": rhyme, "tone": tone}
    if coda != "" and vowel_cluster not in CODA_CAPABLE_VOWEL_CLUSTERS:
        return {"valid": False, "normalized": norm, "initial": initial, "rhyme": rhyme, "tone": tone}
    if coda in {"ch", "nh"} and vowel_cluster not in PALATAL_CODA_VOWEL_CLUSTERS:
        return {"valid": False, "normalized": norm, "initial": initial, "rhyme": rhyme, "tone": tone}
    if coda in {"c", "ch", "p", "t"} and tone not in {"sắc", "nặng"}:
        return {"valid": False, "normalized": norm, "initial": initial, "rhyme": rhyme, "tone": tone}

    starts_front = bool(re.match(r"^[ieê]", rhyme))
    starts_front_or_y = bool(re.match(r"^[ieêy]", rhyme))
    if (
        (initial == "c" and starts_front_or_y)
        or (initial == "k" and not starts_front_or_y)
        or (initial in {"gh", "ngh"} and not starts_front)
        or (initial == "ng" and starts_front)
        or (initial == "g" and bool(re.match(r"^[eê]", rhyme)))
    ):
        return {"valid": False, "normalized": norm, "initial": initial, "rhyme": rhyme, "tone": tone}

    return {"valid": True, "normalized": norm, "initial": initial, "rhyme": rhyme, "tone": tone}


def analyze_text(text: str) -> dict[str, Any]:
    norm = re.sub(r"\s+", " ", unicodedata.normalize("NFC", text).lower()).strip()
    if not norm:
        return {"valid": False, "normalized": "", "syllableCount": 0, "syllables": []}
    tokens = norm.split(" ")
    syllables = [analyze_syllable(tok) for tok in tokens]
    return {
        "valid": len(syllables) > 0 and all(s["valid"] for s in syllables),
        "normalized": norm,
        "syllableCount": len(syllables),
        "syllables": syllables,
    }


def check_forbidden_text(text: str, field_name: str, slug: str) -> None:
    if text != unicodedata.normalize("NFC", text):
        raise ValueError(f"[{slug}] {field_name} is not Unicode NFC: {text!r}")
    if text != text.strip() or "  " in text or any(ord(c) < 32 for c in text):
        raise ValueError(f"[{slug}] {field_name} has invalid whitespace/control chars: {text!r}")
    if "%" in text or "％" in text:
        raise ValueError(f"[{slug}] {field_name} contains forbidden '%' symbol: {text!r}")
    # Check emojis / digits
    for ch in text:
        if ch.isdigit():
            raise ValueError(f"[{slug}] {field_name} contains digit {ch!r}: {text!r}")
        if ord(ch) >= 0x1F000:
            raise ValueError(f"[{slug}] {field_name} contains emoji/pictograph {ch!r}: {text!r}")

    words_only = re.sub(r"[,.:;?!\"'“”‘’()\-–—/]+", " ", text.lower())
    words_only = re.sub(r"\s+", " ", words_only).strip()
    padded = f" {words_only} "
    for term in STRICT_FORBIDDEN_WORDS:
        norm_term = unicodedata.normalize("NFC", term).lower().strip()
        if f" {norm_term} " in padded:
            raise ValueError(f"[{slug}] {field_name} contains forbidden term {term!r}: {text!r}")

    # Every word token in every field must also be a valid Vietnamese syllable!
    for tok in words_only.split(" "):
        if not tok:
            continue
        res = analyze_syllable(tok)
        if not res["valid"]:
            raise ValueError(f"[{slug}] {field_name} has invalid Vietnamese syllable {tok!r} in {text!r}")


def build_safe_accepted_answers(target_text: str, candidates: list[str] | None = None) -> list[str]:
    t_norm = unicodedata.normalize("NFC", target_text).lower().strip()
    t_tokens = t_norm.split(" ")
    t_token_set = set(t_tokens)
    t_has_diacritics = strip_diacritics(t_norm) != t_norm
    stripped_accented = {
        strip_diacritics(tok) for tok in t_tokens if strip_diacritics(tok) != tok
    }

    accepted: list[str] = [t_norm]
    seen = {t_norm}
    for raw in candidates or []:
        cand = re.sub(r"\s+", " ", unicodedata.normalize("NFC", raw).lower()).strip()
        if not cand or cand in seen:
            continue
        analysis = analyze_text(cand)
        if not analysis["valid"]:
            continue
        c_tokens = cand.split(" ")
        is_subset = all(tok in t_token_set for tok in c_tokens)
        if t_has_diacritics and strip_diacritics(cand) == cand and not is_subset:
            continue
        if any(tok in stripped_accented for tok in c_tokens):
            continue
        seen.add(cand)
        accepted.append(cand)
    return accepted


# ==============================================================================
# 378 Scientific 5-Stage Vietnamese Phonological Curriculum Items
# ==============================================================================
# Stage 1: 9 items x 7 pairs = 63 items (WORD, 1-2 syllables, articulatory warmup)
STAGE_1_RAW: dict[str, list[tuple[str, str, list[str]]]] = {
    "l/n": [
        ("la la", "hành động", ["la la"]),
        ("na na", "trái cây", ["na na", "quả na"]),
        ("lá non", "thiên nhiên", ["lá non"]),
        ("nụ hoa", "thiên nhiên", ["nụ hoa"]),
        ("lê vàng", "trái cây", ["lê vàng", "quả lê"]),
        ("nai con", "con vật", ["nai con", "chú nai"]),
        ("lúa mới", "thiên nhiên", ["lúa mới"]),
        ("nồi cơm", "đồ bếp", ["nồi cơm"]),
        ("làn gió", "thời tiết", ["làn gió"]),
    ],
    "tr/ch": [
        ("tre xanh", "thiên nhiên", ["tre xanh", "cây tre"]),
        ("che nắng", "thời tiết", ["che nắng"]),
        ("trà thơm", "đồ uống", ["trà thơm"]),
        ("chà là", "trái cây", ["chà là"]),
        ("trứng gà", "thức ăn", ["trứng gà"]),
        ("chim non", "chim", ["chim non", "chú chim"]),
        ("trâu đồng", "con vật", ["trâu đồng", "con trâu"]),
        ("châu chấu", "côn trùng", ["châu chấu"]),
        ("trăng sáng", "thiên nhiên", ["trăng sáng", "ánh trăng"]),
    ],
    "s/x": [
        ("sáo sậu", "chim", ["sáo sậu", "chim sáo"]),
        ("xích đu", "đồ chơi", ["xích đu"]),
        ("sông sâu", "thiên nhiên", ["sông sâu", "dòng sông"]),
        ("xôi gấc", "thức ăn", ["xôi gấc"]),
        ("sen hồng", "thiên nhiên", ["sen hồng", "hoa sen"]),
        ("xe lăn", "phương tiện", ["xe lăn"]),
        ("sóc nhỏ", "con vật", ["sóc nhỏ", "chú sóc"]),
        ("xúc xắc", "đồ chơi", ["xúc xắc"]),
        ("sương sớm", "thời tiết", ["sương sớm"]),
    ],
    "r/d/gi": [
        ("rùa vàng", "con vật", ["rùa vàng", "chú rùa"]),
        ("dế mèn", "côn trùng", ["dế mèn", "chú dế"]),
        ("gió mát", "thời tiết", ["gió mát"]),
        ("rá tre", "đồ bếp", ["rá tre"]),
        ("dưa đỏ", "trái cây", ["dưa đỏ", "quả dưa"]),
        ("giỏ mây", "nhà cửa", ["giỏ mây"]),
        ("rau muống", "rau củ", ["rau muống"]),
        ("dê trắng", "con vật", ["dê trắng", "chú dê"]),
        ("giọt mưa", "thời tiết", ["giọt mưa"]),
    ],
    "ng/ngh": [
        ("nghé ọ", "con vật", ["nghé ọ", "chú nghé"]),
        ("ngựa ô", "con vật", ["ngựa ô", "chú ngựa"]),
        ("ngô nếp", "rau củ", ["ngô nếp", "bắp ngô"]),
        ("nghệ vàng", "rau củ", ["nghệ vàng", "củ nghệ"]),
        ("ngỗng trắng", "chim", ["ngỗng trắng", "con ngỗng"]),
        ("nghe nhạc", "hành động", ["nghe nhạc"]),
        ("ngà voi", "con vật", ["ngà voi"]),
        ("nghỉ hè", "thời gian", ["nghỉ hè"]),
        ("ngọn đồi", "thiên nhiên", ["ngọn đồi"]),
    ],
    "c/k/q": [
        ("cá cờ", "cá và biển", ["cá cờ", "con cá"]),
        ("kẹo vừng", "thức ăn", ["kẹo vừng"]),
        ("quả quýt", "trái cây", ["quả quýt", "trái quýt"]),
        ("cò trắng", "chim", ["cò trắng", "cánh cò"]),
        ("kính mắt", "quần áo", ["kính mắt"]),
        ("quạt giấy", "nhà cửa", ["quạt giấy"]),
        ("cua đồng", "cá và biển", ["cua đồng", "con cua"]),
        ("cái kéo", "đồ dùng học tập", ["cái kéo"]),
        ("quê nhà", "gia đình", ["quê nhà", "quê hương"]),
    ],
    "hỏi/ngã": [
        ("củ cải", "rau củ", ["củ cải"]),
        ("mũ vải", "quần áo", ["mũ vải", "chiếc mũ"]),
        ("vỏ ốc", "cá và biển", ["vỏ ốc"]),
        ("gỗ lim", "thiên nhiên", ["gỗ lim"]),
        ("thỏ thẻ", "hành động", ["thỏ thẻ"]),
        ("ngã tư", "an toàn", ["ngã tư"]),
        ("chổi rơm", "nhà cửa", ["chổi rơm"]),
        ("đũa tre", "đồ bếp", ["đũa tre", "đôi đũa"]),
        ("bể cá", "cá và biển", ["bể cá"]),
    ],
}

# Stage 2: 14 items x 7 pairs = 98 items (WORD, 1-2 syllables, mandatory minimalPairText)
STAGE_2_RAW: dict[str, list[tuple[str, str, str, list[str]]]] = {
    "l/n": [
        ("nón lá", "lá non", "quần áo", ["nón lá", "chiếc nón"]),
        ("lúa chín", "nứa xanh", "thiên nhiên", ["lúa chín"]),
        ("lên núi", "nên người", "thiên nhiên", ["lên núi"]),
        ("nắng ấm", "lắng nghe", "thời tiết", ["nắng ấm"]),
        ("lọ hoa", "nọ kia", "nhà cửa", ["lọ hoa", "bình hoa"]),
        ("nồi đất", "lồi lõm", "đồ bếp", ["nồi đất"]),
        ("làng xóm", "nàng tiên", "gia đình", ["làng xóm"]),
        ("nước lọc", "lướt sóng", "đồ uống", ["nước lọc"]),
        ("quả lê", "quả na", "trái cây", ["quả lê", "trái lê"]),
        ("nơ hồng", "lơ lửng", "quần áo", ["nơ hồng", "chiếc nơ"]),
        ("lạc rang", "nạc vai", "thức ăn", ["lạc rang"]),
        ("núm vú", "lúm đồng", "cơ thể", ["núm vú"]),
        ("lịch bàn", "nịch nịch", "đồ dùng học tập", ["lịch bàn"]),
        ("nấm rơm", "lấm tấm", "rau củ", ["nấm rơm"]),
    ],
    "tr/ch": [
        ("con trâu", "viên châu", "con vật", ["con trâu"]),
        ("cây tre", "ô che", "thiên nhiên", ["cây tre"]),
        ("trăng rằm", "chăn ấm", "mùa và lễ Tết", ["trăng rằm"]),
        ("cháo cá", "tráo đổi", "thức ăn", ["cháo cá", "bát cháo"]),
        ("trồng cây", "chồng sách", "hành động", ["trồng cây"]),
        ("chiếc chổi", "trôi nổi", "nhà cửa", ["chiếc chổi"]),
        ("trái cam", "chái bếp", "trái cây", ["trái cam", "quả cam"]),
        ("chim sẻ", "trầm bổng", "chim", ["chim sẻ", "chú chim sẻ"]),
        ("trống trường", "chống nắng", "trường học", ["trống trường"]),
        ("chợ quê", "trợ giúp", "gia đình", ["chợ quê"]),
        ("trứng cút", "chứng nhận", "thức ăn", ["trứng cút"]),
        ("chải tóc", "trải chiếu", "hành động", ["chải tóc"]),
        ("truyền tin", "chuyền cành", "hành động", ["truyền tin"]),
        ("chung sức", "trung thu", "mùa và lễ Tết", ["chung sức"]),
    ],
    "s/x": [
        ("chim sâu", "xâu hạt", "chim", ["chim sâu"]),
        ("xe gỗ", "se chỉ", "đồ chơi", ["xe gỗ"]),
        ("dòng sông", "cây thông", "thiên nhiên", ["dòng sông"]),
        ("xôi đậu", "sôi nổi", "thức ăn", ["xôi đậu"]),
        ("sách mới", "xách giỏ", "đồ dùng học tập", ["sách mới", "quyển sách"]),
        ("xà phòng", "sà xuống", "cơ thể", ["xà phòng"]),
        ("sữa tươi", "xưa kia", "đồ uống", ["sữa tươi", "hộp sữa"]),
        ("xương rồng", "sương mù", "thiên nhiên", ["xương rồng"]),
        ("sân trường", "mùa xuân", "trường học", ["sân trường"]),
        ("xanh biếc", "sanh đôi", "màu sắc", ["xanh biếc"]),
        ("sao biển", "xao xuyến", "cá và biển", ["sao biển"]),
        ("chia sẻ", "chiếc xe", "cảm xúc", ["chia sẻ"]),
        ("suối nguồn", "xuôi dòng", "thiên nhiên", ["suối nguồn", "con suối"]),
        ("xếp hình", "sắp hàng", "đồ chơi", ["xếp hình"]),
    ],
    "r/d/gi": [
        ("rổ rau", "dỗ dành", "rau củ", ["rổ rau"]),
        ("da dẻ", "ra về", "cơ thể", ["da dẻ"]),
        ("gió mùa", "rõ ràng", "thời tiết", ["gió mùa"]),
        ("rừng thông", "dừng bước", "thiên nhiên", ["rừng thông"]),
        ("dải lụa", "rải sỏi", "quần áo", ["dải lụa"]),
        ("giếng nước", "riêng tư", "nhà cửa", ["giếng nước"]),
        ("rắn lục", "dặn dò", "con vật", ["rắn lục"]),
        ("dâu tây", "râu ngô", "trái cây", ["dâu tây", "quả dâu"]),
        ("giấy vẽ", "dây thừng", "đồ dùng học tập", ["giấy vẽ", "tờ giấy"]),
        ("rùa biển", "dừa xiêm", "cá và biển", ["rùa biển"]),
        ("dép nhựa", "rễ cây", "quần áo", ["dép nhựa", "đôi dép"]),
        ("gia vị", "ra khơi", "đồ bếp", ["gia vị"]),
        ("rơm vàng", "dòm ngó", "thiên nhiên", ["rơm vàng"]),
        ("giữ gìn", "dự phần", "hành động", ["giữ gìn"]),
    ],
    "ng/ngh": [
        ("ngôi sao", "nhấp nhô", "thiên nhiên", ["ngôi sao"]),
        ("nghé con", "nhé con", "con vật", ["nghé con", "chú nghé"]),
        ("ngà trắng", "nhà tranh", "nhà cửa", ["ngà trắng"]),
        ("nghe kể", "nhẹ tênh", "hành động", ["nghe kể"]),
        ("ngủ ngon", "nhủ thầm", "hành động", ["ngủ ngon"]),
        ("nghỉ trưa", "nhỏ nhẹ", "thời gian", ["nghỉ trưa"]),
        ("người thân", "nhường nhịn", "gia đình", ["người thân"]),
        ("nghề mộc", "ngô luộc", "nghề nghiệp", ["nghề mộc"]),
        ("ngọn nến", "nhọn hoắt", "nhà cửa", ["ngọn nến"]),
        ("nghiêng nón", "nguyên vẹn", "quần áo", ["nghiêng nón"]),
        ("ngăn nắp", "nhăn mặt", "nhà cửa", ["ngăn nắp"]),
        ("nghêu hấp", "ngao biển", "thức ăn", ["nghêu hấp"]),
        ("ngọt ngào", "nhọt đỏ", "cảm xúc", ["ngọt ngào"]),
        ("nghĩ ngợi", "ngơ ngác", "cảm xúc", ["nghĩ ngợi"]),
    ],
    "c/k/q": [
        ("con cá", "tán lá", "cá và biển", ["con cá"]),
        ("cái kẹo", "tái tạo", "thức ăn", ["cái kẹo", "viên kẹo"]),
        ("quả cam", "cả đám", "trái cây", ["quả cam", "trái cam"]),
        ("con kiến", "tiến bước", "côn trùng", ["con kiến"]),
        ("quê hương", "cây sương", "gia đình", ["quê hương"]),
        ("cánh cò", "tò mò", "chim", ["cánh cò"]),
        ("kẻ vở", "thẻ nhớ", "đồ dùng học tập", ["kẻ vở"]),
        ("quần dài", "tuần lễ", "quần áo", ["quần dài"]),
        ("cốc nước", "tốc hành", "đồ uống", ["cốc nước", "ly nước"]),
        ("kỳ đà", "tỳ bà", "con vật", ["kỳ đà"]),
        ("quà Tết", "cà tím", "mùa và lễ Tết", ["quà Tết"]),
        ("cầu vồng", "tàu thủy", "thời tiết", ["cầu vồng"]),
        ("kim chỉ", "tim tím", "đồ bếp", ["kim chỉ"]),
        ("quả quất", "cất bước", "trái cây", ["quả quất"]),
    ],
    "hỏi/ngã": [
        ("quyển vở", "mảnh vỡ", "đồ dùng học tập", ["quyển vở", "cuốn vở"]),
        ("cổ tích", "cỗ bàn", "mùa và lễ Tết", ["cổ tích"]),
        ("sửa xe", "sữa đậu", "nghề nghiệp", ["sửa xe"]),
        ("ngủ trưa", "ngũ sắc", "thời gian", ["ngủ trưa"]),
        ("mở cửa", "mỡ màng", "nhà cửa", ["mở cửa"]),
        ("hỏi thăm", "hãi hùng", "chào hỏi và lễ phép", ["hỏi thăm"]),
        ("thỏ trắng", "gõ trống", "con vật", ["thỏ trắng", "chú thỏ"]),
        ("vẽ tranh", "vẻ mặt", "trường học", ["vẽ tranh"]),
        ("bản đồ", "bạn cũ", "trường học", ["bản đồ"]),
        ("nước lã", "chiếc lá", "đồ uống", ["nước lã"]),
        ("chỉ đường", "chữ viết", "vị trí và phương hướng", ["chỉ đường"]),
        ("mũi thuyền", "múi bưởi", "phương tiện", ["mũi thuyền"]),
        ("rửa tay", "giữa sân", "cơ thể", ["rửa tay"]),
        ("nghỉ ngơi", "nghĩ thêm", "hành động", ["nghỉ ngơi"]),
    ],
}

# Stage 3: 10 items x 7 pairs = 70 items (WORD, 2 syllables, compound & reduplicative words)
STAGE_3_RAW: dict[str, list[tuple[str, str, list[str]]]] = {
    "l/n": [
        ("lung linh", "mùa và lễ Tết", ["lung linh"]),
        ("náo nức", "cảm xúc", ["náo nức"]),
        ("lấp lánh", "thiên nhiên", ["lấp lánh"]),
        ("nồng nàn", "cảm xúc", ["nồng nàn"]),
        ("long lanh", "thiên nhiên", ["long lanh"]),
        ("noãn hoa", "thiên nhiên", ["noãn hoa"]),
        ("lễ phép", "chào hỏi và lễ phép", ["lễ phép"]),
        ("niềm vui", "cảm xúc", ["niềm vui"]),
        ("lưu luyến", "cảm xúc", ["lưu luyến"]),
        ("nắng nôi", "thời tiết", ["nắng nôi"]),
    ],
    "tr/ch": [
        ("trăng tròn", "thiên nhiên", ["trăng tròn"]),
        ("chim chích", "chim", ["chim chích", "chú chim chích"]),
        ("trong trẻo", "thời tiết", ["trong trẻo"]),
        ("chăm chỉ", "trường học", ["chăm chỉ"]),
        ("tròn trịa", "hình khối", ["tròn trịa"]),
        ("chắc chắn", "hành động", ["chắc chắn"]),
        ("trập trùng", "thiên nhiên", ["trập trùng"]),
        ("chậm chạp", "hành động", ["chậm chạp"]),
        ("trắng trẻo", "màu sắc", ["trắng trẻo"]),
        ("chín chắn", "cảm xúc", ["chín chắn"]),
    ],
    "s/x": [
        ("sạch sẽ", "nhà cửa", ["sạch sẽ"]),
        ("xinh xắn", "cảm xúc", ["xinh xắn"]),
        ("sẵn sàng", "trường học", ["sẵn sàng"]),
        ("xôn xao", "thiên nhiên", ["xôn xao"]),
        ("sáng sủa", "nhà cửa", ["sáng sủa"]),
        ("xa xôi", "vị trí và phương hướng", ["xa xôi"]),
        ("sôi sục", "hành động", ["sôi sục"]),
        ("xanh xao", "màu sắc", ["xanh xao"]),
        ("sum suê", "thiên nhiên", ["sum suê"]),
        ("xúm xít", "gia đình", ["xúm xít"]),
    ],
    "r/d/gi": [
        ("rực rỡ", "màu sắc", ["rực rỡ"]),
        ("dịu dàng", "gia đình", ["dịu dàng"]),
        ("giỏi giang", "trường học", ["giỏi giang"]),
        ("rộn ràng", "mùa và lễ Tết", ["rộn ràng"]),
        ("dễ dàng", "hành động", ["dễ dàng"]),
        ("giòn giã", "cảm xúc", ["giòn giã"]),
        ("ríu rít", "chim", ["ríu rít"]),
        ("dào dạt", "thiên nhiên", ["dào dạt"]),
        ("giữ giàng", "an toàn", ["giữ giàng"]),
        ("róc rách", "thiên nhiên", ["róc rách"]),
    ],
    "ng/ngh": [
        ("ngây ngô", "cảm xúc", ["ngây ngô"]),
        ("nghiêm nghị", "cảm xúc", ["nghiêm nghị"]),
        ("ngào ngạt", "thiên nhiên", ["ngào ngạt"]),
        ("nghệ nhân", "nghề nghiệp", ["nghệ nhân"]),
        ("ngân nga", "hành động", ["ngân nga"]),
        ("nghẹn ngào", "cảm xúc", ["nghẹn ngào"]),
        ("ngẫm nghĩ", "trường học", ["ngẫm nghĩ"]),
        ("ngộ nghĩnh", "đồ chơi", ["ngộ nghĩnh"]),
        ("ngập ngừng", "cảm xúc", ["ngập ngừng"]),
        ("nghiêng nghiêng", "vị trí và phương hướng", ["nghiêng nghiêng"]),
    ],
    "c/k/q": [
        ("cứng cáp", "cơ thể", ["cứng cáp"]),
        ("kính cẩn", "chào hỏi và lễ phép", ["kính cẩn"]),
        ("quấn quýt", "gia đình", ["quấn quýt"]),
        ("cởi mở", "cảm xúc", ["cởi mở"]),
        ("kỹ càng", "trường học", ["kỹ càng"]),
        ("quanh co", "vị trí và phương hướng", ["quanh co"]),
        ("cần cù", "nghề nghiệp", ["cần cù"]),
        ("kêu ca", "hành động", ["kêu ca"]),
        ("quả quyết", "cảm xúc", ["quả quyết"]),
        ("cào cào", "côn trùng", ["cào cào", "chú cào cào"]),
    ],
    "hỏi/ngã": [
        ("vững chãi", "nhà cửa", ["vững chãi"]),
        ("nhỏ nhắn", "hình khối", ["nhỏ nhắn"]),
        ("gọn gàng", "nhà cửa", ["gọn gàng"]),
        ("mạnh mẽ", "cơ thể", ["mạnh mẽ"]),
        ("vui vẻ", "cảm xúc", ["vui vẻ"]),
        ("kỹ lưỡng", "hành động", ["kỹ lưỡng"]),
        ("rộng rãi", "nhà cửa", ["rộng rãi"]),
        ("khỏe khoắn", "cơ thể", ["khỏe khoắn"]),
        ("mềm mại", "quần áo", ["mềm mại"]),
        ("dũng cảm", "cảm xúc", ["dũng cảm"]),
    ],
}

# Stage 4: 12 items x 7 pairs = 84 items (PHRASE for 3 syl; SENTENCE for 4-7 syl)
STAGE_4_RAW: dict[str, list[tuple[str, str, list[str]]]] = {
    "l/n": [
        ("chiếc nón lá", "quần áo", ["chiếc nón lá", "nón lá"]),
        ("làn nước mát", "thiên nhiên", ["làn nước mát"]),
        ("nồi canh nóng", "thức ăn", ["nồi canh nóng"]),
        ("lá sen xanh ngát", "thiên nhiên", ["lá sen xanh ngát"]),
        ("bé đội nón lá", "quần áo", ["bé đội nón lá"]),
        ("lúa nếp chín vàng", "thiên nhiên", ["lúa nếp chín vàng"]),
        ("nắng lên lấp lánh", "thời tiết", ["nắng lên lấp lánh"]),
        ("mẹ nấu nồi chè sen", "thức ăn", ["mẹ nấu nồi chè sen"]),
        ("chiếc lồng đèn lung linh", "mùa và lễ Tết", ["chiếc lồng đèn lung linh"]),
        ("chiếc nón lá của bà đẹp quá", "gia đình", ["chiếc nón lá của bà đẹp quá"]),
        ("cánh đồng lúa nếp thơm ngát hương", "thiên nhiên", ["cánh đồng lúa nếp thơm ngát hương"]),
        ("buổi sáng nắng lên ấm áp khắp làng", "thời tiết", ["buổi sáng nắng lên ấm áp khắp làng"]),
    ],
    "tr/ch": [
        ("bầu trời xanh", "thời tiết", ["bầu trời xanh"]),
        ("chú chim chích", "chim", ["chú chim chích", "chim chích"]),
        ("ánh trăng tròn", "thiên nhiên", ["ánh trăng tròn"]),
        ("con chào ông bà ạ", "chào hỏi và lễ phép", ["con chào ông bà ạ", "cháu chào ông bà ạ"]),
        ("bầu trời trong xanh", "thời tiết", ["bầu trời trong xanh"]),
        ("bé chăm chải tóc", "cơ thể", ["bé chăm chải tóc"]),
        ("trăng rằm chiếu sáng", "mùa và lễ Tết", ["trăng rằm chiếu sáng"]),
        ("chú trâu gặm cỏ non", "con vật", ["chú trâu gặm cỏ non"]),
        ("bầu trời mùa thu trong xanh", "thời tiết", ["bầu trời mùa thu trong xanh"]),
        ("chú chim chích chuyền cành cây", "chim", ["chú chim chích chuyền cành cây"]),
        ("buổi trưa hè trời nắng chang chang", "thời tiết", ["buổi trưa hè trời nắng chang chang"]),
        ("chúng em chăm chú nghe cô giảng bài", "trường học", ["chúng em chăm chú nghe cô giảng bài"]),
    ],
    "s/x": [
        ("dòng sông xanh", "thiên nhiên", ["dòng sông xanh"]),
        ("chiếc xe đạp", "phương tiện", ["chiếc xe đạp", "xe đạp"]),
        ("ngôi sao sáng", "thiên nhiên", ["ngôi sao sáng"]),
        ("bé xếp sách vở", "đồ dùng học tập", ["bé xếp sách vở"]),
        ("hoa sen nở sớm", "thiên nhiên", ["hoa sen nở sớm"]),
        ("mùa xuân xôn xao", "mùa và lễ Tết", ["mùa xuân xôn xao"]),
        ("bé uống sữa buổi sáng", "đồ uống", ["bé uống sữa buổi sáng"]),
        ("sân trường sạch sẽ quá", "trường học", ["sân trường sạch sẽ quá"]),
        ("dòng sông quê em xanh biếc", "thiên nhiên", ["dòng sông quê em xanh biếc"]),
        ("bố chở bé bằng chiếc xe đạp", "phương tiện", ["bố chở bé bằng chiếc xe đạp"]),
        ("những ngôi sao sáng lấp lánh trên cao", "thiên nhiên", ["những ngôi sao sáng lấp lánh trên cao"]),
        ("mùa xuân cây cối đâm chồi xanh tươi", "mùa và lễ Tết", ["mùa xuân cây cối đâm chồi xanh tươi"]),
    ],
    "r/d/gi": [
        ("cơn gió mát", "thời tiết", ["cơn gió mát"]),
        ("rổ dưa đỏ", "trái cây", ["rổ dưa đỏ"]),
        ("chú rùa nhỏ", "con vật", ["chú rùa nhỏ"]),
        ("bé tự đánh răng", "cơ thể", ["bé tự đánh răng"]),
        ("cánh diều no gió", "đồ chơi", ["cánh diều no gió"]),
        ("suối chảy róc rách", "thiên nhiên", ["suối chảy róc rách"]),
        ("buổi sáng bé đánh răng", "cơ thể", ["buổi sáng bé đánh răng"]),
        ("giọt mưa rơi tí tách", "thời tiết", ["giọt mưa rơi tí tách"]),
        ("vườn hoa rực rỡ sắc màu", "màu sắc", ["vườn hoa rực rỡ sắc màu"]),
        ("cô giáo dịu dàng dạy bé hát", "trường học", ["cô giáo dịu dàng dạy bé hát"]),
        ("gia đình bé quây quần bên mâm cơm", "gia đình", ["gia đình bé quây quần bên mâm cơm"]),
        ("cánh diều sặc sỡ bay cao trong gió", "đồ chơi", ["cánh diều sặc sỡ bay cao trong gió"]),
    ],
    "ng/ngh": [
        ("chú nghé non", "con vật", ["chú nghé non"]),
        ("bắp ngô ngọt", "rau củ", ["bắp ngô ngọt"]),
        ("ngôi nhà nhỏ", "nhà cửa", ["ngôi nhà nhỏ"]),
        ("bé ngồi ngay ngắn", "trường học", ["bé ngồi ngay ngắn"]),
        ("chú ngựa phi nhanh", "con vật", ["chú ngựa phi nhanh"]),
        ("bé thích nghe nhạc", "hành động", ["bé thích nghe nhạc"]),
        ("mẹ luộc ngô thơm ngát", "thức ăn", ["mẹ luộc ngô thơm ngát"]),
        ("chú nghé gọi mẹ đồng xa", "con vật", ["chú nghé gọi mẹ đồng xa"]),
        ("bé ngồi ngay ngắn nghe cô kể", "trường học", ["bé ngồi ngay ngắn nghe cô kể"]),
        ("hương hoa bưởi ngào ngạt đầu ngõ", "thiên nhiên", ["hương hoa bưởi ngào ngạt đầu ngõ"]),
        ("mùa hè bé được về quê nghỉ ngơi", "thời gian", ["mùa hè bé được về quê nghỉ ngơi"]),
        ("cả nhà chúc nhau ngủ ngon mỗi tối", "gia đình", ["cả nhà chúc nhau ngủ ngon mỗi tối"]),
    ],
    "c/k/q": [
        ("giỏ quả quýt", "trái cây", ["giỏ quả quýt"]),
        ("chiếc kính cận", "quần áo", ["chiếc kính cận"]),
        ("đàn cá vàng", "cá và biển", ["đàn cá vàng"]),
        ("con cảm ơn mẹ ạ", "chào hỏi và lễ phép", ["con cảm ơn mẹ ạ"]),
        ("bé cất gọn cặp sách", "đồ dùng học tập", ["bé cất gọn cặp sách"]),
        ("cầu vồng bảy sắc tươi", "thời tiết", ["cầu vồng bảy sắc tươi"]),
        ("bà tặng bé giỏ quả quýt", "trái cây", ["bà tặng bé giỏ quả quýt"]),
        ("mẹ ơi cho con uống nước", "đồ uống", ["mẹ ơi cho con uống nước"]),
        ("cánh cò trắng bay qua cánh đồng", "chim", ["cánh cò trắng bay qua cánh đồng"]),
        ("em quý mến quê hương tươi đẹp", "gia đình", ["em quý mến quê hương tươi đẹp"]),
        ("đàn kiến nhỏ cần cù tha mồi", "côn trùng", ["đàn kiến nhỏ cần cù tha mồi"]),
        ("quanh nhà bà trồng nhiều cây cam ngọt", "nhà cửa", ["quanh nhà bà trồng nhiều cây cam ngọt"]),
    ],
    "hỏi/ngã": [
        ("quyển vở mới", "đồ dùng học tập", ["quyển vở mới"]),
        ("bữa cỗ quê", "mùa và lễ Tết", ["bữa cỗ quê"]),
        ("chú thỏ nhỏ", "con vật", ["chú thỏ nhỏ"]),
        ("bé rửa tay kỹ", "cơ thể", ["bé rửa tay kỹ"]),
        ("bé mở cửa sổ", "nhà cửa", ["bé mở cửa sổ"]),
        ("em vẽ biển xanh", "cá và biển", ["em vẽ biển xanh"]),
        ("bé giữ quyển vở phẳng phiu", "đồ dùng học tập", ["bé giữ quyển vở phẳng phiu"]),
        ("bà kể chuyện cổ tích xưa", "gia đình", ["bà kể chuyện cổ tích xưa"]),
        ("chú thỏ nhỏ nhảy giữa bãi cỏ", "con vật", ["chú thỏ nhỏ nhảy giữa bãi cỏ"]),
        ("bé lễ phép hỏi thăm ông bà", "chào hỏi và lễ phép", ["bé lễ phép hỏi thăm ông bà"]),
        ("mỗi bữa ăn bé dùng đũa gọn gàng", "đồ bếp", ["mỗi bữa ăn bé dùng đũa gọn gàng"]),
        ("giờ giải lao chúng em nhảy dây", "trường học", ["giờ giải lao chúng em nhảy dây"]),
    ],
}

# Stage 5: 9 items x 7 pairs = 63 items (SENTENCE, 4-7 syllables, mandatory dialoguePrompt)
STAGE_5_RAW: dict[str, list[tuple[str, str, str, list[str]]]] = {
    "l/n": [
        (
            "Khi nắng trưa chiếu rực trên đường làng, con nhắc em đội gì lên đầu nhỉ?",
            "em nhớ đội nón lá nhé",
            "an toàn",
            ["em nhớ đội nón lá nhé", "em đội chiếc nón lá nhé"],
        ),
        (
            "Thấy bà đang nhặt lá ngoài sân, con chạy lại nói gì để giúp bà?",
            "bà để con nhặt lá phụ bà",
            "gia đình",
            ["bà để con nhặt lá phụ bà", "con nhặt lá giúp bà ạ"],
        ),
        (
            "Đêm rằm trung thu có đèn đẹp quá, con khoe với mẹ thế nào?",
            "mẹ ơi lồng đèn lung linh quá",
            "mùa và lễ Tết",
            ["mẹ ơi lồng đèn lung linh quá", "chiếc lồng đèn lung linh quá"],
        ),
        (
            "Khi khát nước sau giờ chơi, con nói lễ phép với cô thế nào?",
            "cô cho con uống nước lọc ạ",
            "chào hỏi và lễ phép",
            ["cô cho con uống nước lọc ạ", "con xin phép uống nước lọc ạ"],
        ),
        (
            "Ngửi thấy mùi cơm mới mẹ nấu trong bếp, con reo lên thế nào nhỉ?",
            "nồi cơm nếp thơm lừng mẹ ơi",
            "thức ăn",
            ["nồi cơm nếp thơm lừng mẹ ơi", "cơm nếp mẹ nấu thơm quá"],
        ),
        (
            "Buổi sáng thức dậy thấy nụ hồng mới hé, con kể cho bố nghe nhé?",
            "bố ơi nụ hoa nở rồi",
            "thiên nhiên",
            ["bố ơi nụ hoa nở rồi", "nụ hoa hồng nở rồi ạ"],
        ),
        (
            "Đi dã ngoại qua cánh đồng làng Nón, con thấy lúa thế nào nhỉ?",
            "lúa chín vàng khắp cánh đồng",
            "thiên nhiên",
            ["lúa chín vàng khắp cánh đồng", "đồng lúa chín vàng ươm"],
        ),
        (
            "Trước khi đi ngủ buổi tối, con chúc bố mẹ câu gì thật ấm áp?",
            "con chúc bố mẹ ngủ ngon",
            "gia đình",
            ["con chúc bố mẹ ngủ ngon", "con chúc cả nhà ngủ ngon ạ"],
        ),
        (
            "Khi nhận bao lì xì đầu năm mới, con khoanh tay nói sao nhỉ?",
            "con chúc ông bà luôn vui khỏe",
            "mùa và lễ Tết",
            ["con chúc ông bà luôn vui khỏe", "cháu chúc ông bà năm mới an lành"],
        ),
    ],
    "tr/ch": [
        (
            "Khi đi học về gặp ông bà ở nhà, con khoanh tay chào thế nào nhỉ?",
            "con chào ông bà con mới về",
            "chào hỏi và lễ phép",
            ["con chào ông bà con mới về", "cháu chào ông bà cháu mới về ạ"],
        ),
        (
            "Nghe tiếng chim hót trên vòm lá, con chỉ cho bạn xem thế nào?",
            "chú chim chích hót trên cành tre",
            "chim",
            ["chú chim chích hót trên cành tre", "chim chích đang hót trên cây"],
        ),
        (
            "Buổi sáng mẹ hỏi con muốn ăn món gì ấm bụng trước khi tới lớp?",
            "mẹ cho con ăn cháo trứng ạ",
            "thức ăn",
            ["mẹ cho con ăn cháo trứng ạ", "con thích ăn cháo trứng nóng ạ"],
        ),
        (
            "Nhìn lên bầu trời đêm rằm tháng tám, con thấy ánh trăng ra sao?",
            "ông trăng tròn sáng trên trời cao",
            "thiên nhiên",
            ["ông trăng tròn sáng trên trời cao", "trăng rằm tròn vành vạnh"],
        ),
        (
            "Ở góc sân trường giờ ra chơi, con rủ bạn cùng chơi trò gì nhỉ?",
            "chúng mình cùng chơi trốn tìm nhé",
            "đồ chơi",
            ["chúng mình cùng chơi trốn tìm nhé", "mình cùng chơi chuyền thẻ nhé"],
        ),
        (
            "Thấy bạn nhỏ đang tìm bút chì màu, con đưa bút cho bạn và nói gì?",
            "mình cho bạn mượn chì màu này",
            "trường học",
            ["mình cho bạn mượn chì màu này", "bạn dùng chung bút chì nhé"],
        ),
        (
            "Khi trời bất chợt đổ mưa rào, con nhắc mẹ mang theo vật gì?",
            "mẹ nhớ cầm ô che mưa nhé",
            "thời tiết",
            ["mẹ nhớ cầm ô che mưa nhé", "mình che ô kẻo ướt mưa ạ"],
        ),
        (
            "Cùng bố ra vườn chăm cây nhỏ, con hứa sẽ làm việc gì mỗi ngày?",
            "con chăm tưới nước cho cây trồng",
            "hành động",
            ["con chăm tưới nước cho cây trồng", "mỗi chiều con tưới cây giúp bố"],
        ),
        (
            "Nghe tiếng trống vang lên ở sân trường, con nhắc bạn điều gì?",
            "tiếng trống trường vang rồi bạn ơi",
            "trường học",
            ["tiếng trống trường vang rồi bạn ơi", "trống điểm giờ vào lớp rồi"],
        ),
    ],
    "s/x": [
        (
            "Học bài xong buổi tối, con tự giác thu dọn góc học tập thế nào?",
            "con xếp sách vở thật ngăn nắp",
            "đồ dùng học tập",
            ["con xếp sách vở thật ngăn nắp", "em cất sách vào cặp gọn gàng"],
        ),
        (
            "Được bố tập cho đi xe ngoài công viên, con hào hứng khoe thế nào?",
            "con đạp xe quanh sân vui lắm",
            "phương tiện",
            ["con đạp xe quanh sân vui lắm", "hôm nay con biết đi xe đạp"],
        ),
        (
            "Đứng bên hồ nước mùa hạ, con thấy những bông sen nở thế nào nhỉ?",
            "hoa sen hồng nở thơm ngát đầm",
            "thiên nhiên",
            ["hoa sen hồng nở thơm ngát đầm", "bông sen hồng xinh xắn quá"],
        ),
        (
            "Buổi sáng trước khi mang cặp đi học, mẹ đưa hộp sữa thì con nói gì?",
            "con uống hết hộp sữa tươi ạ",
            "đồ uống",
            ["con uống hết hộp sữa tươi ạ", "sữa tươi buổi sáng ngon quá ạ"],
        ),
        (
            "Nhìn đàn chim nhỏ bay về vườn cây, con kể lại cho em nghe nhé?",
            "chim sâu nhảy nhót trên cành xoài",
            "chim",
            ["chim sâu nhảy nhót trên cành xoài", "chú chim sâu chuyền cành xoài"],
        ),
        (
            "Mùa Tết đến cây đào trước hiên hé nụ, con cảm nhận mùa xuân ra sao?",
            "mùa xuân về ấm áp xôn xao",
            "mùa và lễ Tết",
            ["mùa xuân về ấm áp xôn xao", "mùa xuân sang cây lá xanh tươi"],
        ),
        (
            "Thấy bạn sóc nhỏ trong truyện cổ đang tìm hạt dẻ, con cổ vũ bạn sao?",
            "sóc nhỏ cố tìm hạt dẻ nhé",
            "con vật",
            ["sóc nhỏ cố tìm hạt dẻ nhé", "chú sóc nâu nhanh nhẹn lắm"],
        ),
        (
            "Đi dạo bờ biển cùng gia đình, con nhặt được vật gì trên cát vàng?",
            "con thấy sao biển nằm trên cát",
            "cá và biển",
            ["con thấy sao biển nằm trên cát", "ngôi sao biển đẹp quá mẹ ơi"],
        ),
        (
            "Trước giờ ăn cơm trưa ở lớp, cô nhắc cả tổ làm gì cho sạch tay?",
            "chúng con rửa tay bằng xà phòng",
            "cơ thể",
            ["chúng con rửa tay bằng xà phòng", "con xoa xà phòng sạch bàn tay"],
        ),
    ],
    "r/d/gi": [
        (
            "Mỗi sáng thức dậy và tối trước khi ngủ, con giữ răng trắng thế nào?",
            "con đánh răng đều đặn mỗi ngày",
            "cơ thể",
            ["con đánh răng đều đặn mỗi ngày", "sáng tối con đều tự đánh răng"],
        ),
        (
            "Chiều lộng gió trên đồi cỏ rộng, con rủ anh thả món đồ chơi gì?",
            "anh ơi mình thả diều đón gió",
            "đồ chơi",
            ["anh ơi mình thả diều đón gió", "cánh diều bay cao giữa trời gió"],
        ),
        (
            "Khi cô giáo trao phần thưởng ở lớp, con nhận bằng hai tay và nói gì?",
            "con thưa cô con xin nhận ạ",
            "chào hỏi và lễ phép",
            ["con thưa cô con xin nhận ạ", "em cảm ơn cô giáo hiền dịu"],
        ),
        (
            "Đi chợ quê cùng mẹ chọn rau xanh, con thấy rổ rau hôm nay thế nào?",
            "rổ rau muống xanh non tươi quá",
            "rau củ",
            ["rổ rau muống xanh non tươi quá", "mớ rau xanh tươi lắm mẹ ơi"],
        ),
        (
            "Nghe tiếng mưa rơi ngoài hiên cửa, con miêu tả âm thanh ấy thế nào?",
            "giọt mưa rơi rì rào ngoài sân",
            "thời tiết",
            ["giọt mưa rơi rì rào ngoài sân", "mưa rơi tí tách trên mái hiên"],
        ),
        (
            "Trong truyện rùa và thỏ đi bộ, chú rùa kiên trì bước đi ra sao?",
            "chú rùa vàng chậm rãi bước đi",
            "con vật",
            ["chú rùa vàng chậm rãi bước đi", "rùa nhỏ kiên nhẫn đi tới đích"],
        ),
        (
            "Sau bữa cơm chiều ấm cúng, con phụ bố mẹ thu dọn bàn ăn thế nào?",
            "con giúp mẹ dọn dẹp mâm bát",
            "gia đình",
            ["con giúp mẹ dọn dẹp mâm bát", "con cất rổ đũa giúp mẹ ạ"],
        ),
        (
            "Mùa hè nắng nóng mẹ bổ quả dưa đỏ, con mời ông bà thế nào nhỉ?",
            "cháu mời ông bà ăn dưa ạ",
            "chào hỏi và lễ phép",
            ["cháu mời ông bà ăn dưa ạ", "con mời cả nhà ăn dưa mát"],
        ),
        (
            "Khi băng qua đường phố đông xe, con nắm tay người lớn thế nào?",
            "con giữ chặt tay mẹ qua đường",
            "an toàn",
            ["con giữ chặt tay mẹ qua đường", "đi qua đường con nắm tay bố"],
        ),
    ],
    "ng/ngh": [
        (
            "Vào giờ học kể chuyện trên lớp, tư thế ngồi của con thế nào nhỉ?",
            "con ngồi ngay ngắn nghe cô kể",
            "trường học",
            ["con ngồi ngay ngắn nghe cô kể", "em ngồi thẳng lưng nghe giảng bài"],
        ),
        (
            "Về thăm trang trại của bác nông dân, con thấy chú nghé làm gì?",
            "chú nghé non đi theo mẹ trâu",
            "con vật",
            ["chú nghé non đi theo mẹ trâu", "nghé ọ ăn cỏ bên bờ đê"],
        ),
        (
            "Mẹ mang đĩa ngô nếp mới luộc ra bàn, con mời bố cùng thưởng thức nhé?",
            "con mời bố ăn bắp ngô ngọt",
            "thức ăn",
            ["con mời bố ăn bắp ngô ngọt", "ngô nếp nóng thơm ngọt lắm ạ"],
        ),
        (
            "Kỳ nghỉ hè năm nay được về thăm quê, con mong chờ điều gì nhất?",
            "nghỉ hè con thích về thăm quê",
            "thời gian",
            ["nghỉ hè con thích về thăm quê", "mùa hè con về quê ngoại chơi"],
        ),
        (
            "Buổi tối cả nhà quây quần nghe đàn, con thấy giai điệu thế nào?",
            "tiếng nhạc ngân nga êm dịu quá",
            "cảm xúc",
            ["tiếng nhạc ngân nga êm dịu quá", "con thích nghe khúc nhạc êm đềm"],
        ),
        (
            "Đi ngang vườn hoa bưởi đầu xuân, con hít hà hương thơm ra sao?",
            "hương hoa thơm ngào ngạt khắp ngõ",
            "thiên nhiên",
            ["hương hoa thơm ngào ngạt khắp ngõ", "hoa bưởi tỏa hương thơm ngát vườn"],
        ),
        (
            "Thấy em bé đang thiu thiu chợp mắt, con bước đi nhẹ nhàng thế nào?",
            "con đi nhẹ cho em ngủ ngon",
            "gia đình",
            ["con đi nhẹ cho em ngủ ngon", "mình nói khẽ để em nghỉ trưa"],
        ),
        (
            "Khi gặp bài toán đố thú vị, con bình tĩnh suy nghĩ ra sao nhỉ?",
            "con ngẫm nghĩ kỹ rồi trả lời",
            "trường học",
            ["con ngẫm nghĩ kỹ rồi trả lời", "em suy nghĩ cẩn thận từng bước"],
        ),
        (
            "Xem bác thợ mộc chạm gỗ khéo tay, con khen bác thế nào nhỉ?",
            "bác nghệ nhân khéo tay quá ạ",
            "nghề nghiệp",
            ["bác nghệ nhân khéo tay quá ạ", "nghề mộc của bác thật tài hoa"],
        ),
    ],
    "c/k/q": [
        (
            "Khi được bà trao tặng túi quýt chín vàng, con nói lời gì lễ phép?",
            "cháu cảm ơn bà tặng quả quýt",
            "chào hỏi và lễ phép",
            ["cháu cảm ơn bà tặng quả quýt", "con cảm ơn bà nhiều lắm ạ"],
        ),
        (
            "Sau cơn mưa rào bầu trời hửng nắng, con thấy dải màu gì xuất hiện?",
            "cầu vồng rực sáng ngang bầu trời",
            "thời tiết",
            ["cầu vồng rực sáng ngang bầu trời", "chiếc cầu vồng đẹp quá mẹ ơi"],
        ),
        (
            "Nhìn bể kính trong phòng khách, con thấy đàn cá bơi thế nào nhỉ?",
            "đàn cá cờ tung tăng bơi lội",
            "cá và biển",
            ["đàn cá cờ tung tăng bơi lội", "mấy chú cá vàng bơi quấn quýt"],
        ),
        (
            "Trời oi bức mà bà đang ngồi khâu áo, con lấy vật gì quạt mát cho bà?",
            "con cầm quạt giấy quạt mát bà",
            "gia đình",
            ["con cầm quạt giấy quạt mát bà", "để cháu quạt mát giúp bà nhé"],
        ),
        (
            "Quan sát đàn kiến nhỏ dưới gốc cây, con thấy chúng làm việc ra sao?",
            "đàn kiến cần cù tha mồi nhỏ",
            "côn trùng",
            ["đàn kiến cần cù tha mồi nhỏ", "những chú kiến chăm chỉ nối đuôi"],
        ),
        (
            "Trước khi đi ngủ tối mai tới trường sớm, con cất đồ dùng vào đâu?",
            "con cất thước kẻ vào cặp sách",
            "đồ dùng học tập",
            ["con cất thước kẻ vào cặp sách", "em soạn cặp sách gọn từ tối"],
        ),
        (
            "Ngày Tết cùng bố mẹ mang quà biếu ông bà, con chúc câu gì vui tươi?",
            "con kính biếu ông bà quà Tết",
            "mùa và lễ Tết",
            ["con kính biếu ông bà quà Tết", "cháu chúc ông bà đón Tết vui"],
        ),
        (
            "Đứng trên đê ngắm đồng lúa chiều, con thấy đàn cò bay thế nào?",
            "cánh cò bay lả trên đồng quê",
            "chim",
            ["cánh cò bay lả trên đồng quê", "đàn cò trắng bay về quê hương"],
        ),
        (
            "Khi bạn nhỏ chia cho con một viên kẹo vừng, con mỉm cười đáp sao?",
            "mình cảm ơn bạn cho kẹo thơm",
            "chào hỏi và lễ phép",
            ["mình cảm ơn bạn cho kẹo thơm", "viên kẹo vừng bùi thơm lắm nhé"],
        ),
    ],
    "hỏi/ngã": [
        (
            "Nhận quyển vở thơm mùi giấy mới đầu năm học, con hứa giữ gìn sao?",
            "con giữ quyển vở luôn thẳng phẳng",
            "đồ dùng học tập",
            ["con giữ quyển vở luôn thẳng phẳng", "em bọc quyển vở mới cẩn thận"],
        ),
        (
            "Buổi tối nằm cạnh bà trên phản gỗ, con thủ thỉ xin bà kể chuyện gì?",
            "bà ơi bà kể cổ tích nhé",
            "gia đình",
            ["bà ơi bà kể cổ tích nhé", "cháu thích nghe chuyện cổ tích ạ"],
        ),
        (
            "Thấy không khí trong phòng hơi bí, con xin phép mẹ mở gì đón nắng?",
            "mẹ cho con mở cửa sổ nhé",
            "nhà cửa",
            ["mẹ cho con mở cửa sổ nhé", "con mở cửa sổ đón gió mát"],
        ),
        (
            "Đi học về tay dính bụi phấn, việc đầu tiên con làm ở bồn nước là gì?",
            "con rửa tay sạch rồi mới ăn",
            "cơ thể",
            ["con rửa tay sạch rồi mới ăn", "bé rửa tay kỹ dưới vòi nước"],
        ),
        (
            "Trong giờ mỹ thuật cô giao giấy trắng, con dự định vẽ bức tranh gì?",
            "em vẽ cảnh biển đảo quê hương",
            "trường học",
            ["em vẽ cảnh biển đảo quê hương", "con vẽ thuyền buồm cưỡi sóng biển"],
        ),
        (
            "Gặp bác hàng xóm đi làm về ở ngõ, con lễ phép hỏi thăm thế nào?",
            "cháu chào bác mới đi làm về",
            "chào hỏi và lễ phép",
            ["cháu chào bác mới đi làm về", "con lễ phép hỏi thăm ông bà"],
        ),
        (
            "Nhìn chú thỏ bông đặt trên kệ gỗ, con khen chú thỏ đáng yêu thế nào?",
            "chú thỏ trắng có đôi tai dài",
            "đồ chơi",
            ["chú thỏ trắng có đôi tai dài", "bạn thỏ nhỏ trông dễ thương quá"],
        ),
        (
            "Đến ngã tư đường có đèn tín hiệu giao thông, con dừng lại khi nào?",
            "gặp đèn đỏ mình dừng ở vạch",
            "an toàn",
            ["gặp đèn đỏ mình dừng ở vạch", "tới ngã tư con nhìn đèn hiệu"],
        ),
        (
            "Sau khi chơi đồ chơi gỗ xong, con thu xếp hộp đồ chơi ra sao nhỉ?",
            "con xếp đồ chơi gọn vào giỏ",
            "nhà cửa",
            ["con xếp đồ chơi gọn vào giỏ", "mình cất giữ đồ chơi gọn gàng"],
        ),
    ],
}


@dataclass
class CurriculumSeedSpec:
    slug: str
    title: str
    targetText: str
    acceptedAnswers: list[str]
    contentUnit: str
    curriculumStage: str
    phonologicalPair: str
    minimalPairText: str | None
    dialoguePrompt: str | None
    topic: str
    ageBands: list[str]
    promptImage: str
    modelAudio: str


def build_and_validate_catalog() -> list[CurriculumSeedSpec]:
    specs: list[CurriculumSeedSpec] = []
    seen_slugs: set[str] = set()
    seen_targets: set[str] = set()
    errors: list[str] = []

    def register(
        stage: str,
        stage_code: str,
        pair: str,
        title: str,
        target_text: str,
        topic: str,
        raw_accepted: list[str],
        minimal_pair: str | None = None,
        dialogue_prompt: str | None = None,
    ) -> None:
        try:
            t_norm = unicodedata.normalize("NFC", target_text).lower().strip()
            analysis = analyze_text(t_norm)
            if not analysis["valid"]:
                bad = [s["normalized"] for s in analysis["syllables"] if not s["valid"]]
                raise ValueError(f"Invalid targetText {t_norm!r} (bad syllables={bad})")

            syl_count = analysis["syllableCount"]
            if stage in {"STAGE_1_ARTICULATION", "STAGE_2_SYLLABLE_TONE", "STAGE_3_WORD_POSITION"}:
                content_unit = "WORD"
                if not (1 <= syl_count <= 2):
                    raise ValueError(f"[{stage}] {t_norm!r} must have 1-2 syllables, got {syl_count}")
                age_bands = ["4-6", "7-8"]
            elif stage == "STAGE_4_PHRASE_CARRIER":
                if syl_count == 3:
                    content_unit = "PHRASE"
                    age_bands = ["4-6", "7-8"]
                elif 4 <= syl_count <= 5:
                    content_unit = "SENTENCE"
                    age_bands = ["4-6", "7-8"]
                elif 6 <= syl_count <= 8:
                    content_unit = "SENTENCE"
                    age_bands = ["7-8"]
                else:
                    raise ValueError(f"[STAGE_4] {t_norm!r} must have 3-8 syllables, got {syl_count}")
            elif stage == "STAGE_5_DIALOGUE_STORY":
                content_unit = "SENTENCE"
                if 4 <= syl_count <= 5:
                    age_bands = ["4-6", "7-8"]
                elif 6 <= syl_count <= 8:
                    age_bands = ["7-8"]
                else:
                    raise ValueError(f"[STAGE_5] {t_norm!r} must have 4-8 syllables, got {syl_count}")
                if not dialogue_prompt or len(dialogue_prompt.strip()) < 10:
                    raise ValueError(f"[STAGE_5] {t_norm!r} missing dialoguePrompt")
            else:
                raise ValueError(f"Unknown stage: {stage}")

            if stage == "STAGE_2_SYLLABLE_TONE":
                if not minimal_pair:
                    raise ValueError(f"[STAGE_2] {t_norm!r} missing minimalPairText")
                mp_analysis = analyze_text(minimal_pair)
                if not mp_analysis["valid"]:
                    raise ValueError(f"[STAGE_2] invalid minimalPairText {minimal_pair!r}")

            if topic not in CONTENT_TOPICS_30:
                raise ValueError(f"Invalid topic {topic!r} for {t_norm!r}")
            if pair not in PHONOLOGICAL_PAIRS:
                raise ValueError(f"Invalid pair {pair!r} for {t_norm!r}")

            pair_slug = slugify_vi(pair.replace("/", "-"))
            base_slug = f"v30-{stage_code}-{pair_slug}-{slugify_vi(t_norm)}"
            slug = base_slug[:72].rstrip("-")
            if slug in seen_slugs:
                raise ValueError(f"Duplicate slug: {slug} ({t_norm!r})")
            if t_norm in seen_targets:
                raise ValueError(f"Duplicate targetText across V30 catalog: {t_norm!r}")

            accepted = build_safe_accepted_answers(t_norm, raw_accepted)
            # Enforce exact @speakup/contracts RULE_3_DIACRITIC_STRIPPED_ANSWER even on target_text itself!
            t_tokens_check = t_norm.split(" ")
            stripped_accented_check = {
                strip_diacritics(tok)
                for tok in t_tokens_check
                if strip_diacritics(tok) != tok
            }
            for ans_check in accepted:
                ans_toks = ans_check.split(" ")
                bad_homographs = [tok for tok in ans_toks if tok in stripped_accented_check]
                if bad_homographs:
                    raise ValueError(
                        f"[{slug}] RULE_3_DIACRITIC_STRIPPED_ANSWER in {ans_check!r} (target={t_norm!r}, conflict={bad_homographs})"
                    )
            check_forbidden_text(title, "title", slug)
            check_forbidden_text(t_norm, "targetText", slug)
            for ans in accepted:
                check_forbidden_text(ans, "acceptedAnswers", slug)
            if minimal_pair is not None:
                check_forbidden_text(minimal_pair, "minimalPairText", slug)
            if dialogue_prompt is not None:
                check_forbidden_text(dialogue_prompt, "dialoguePrompt", slug)

            seen_slugs.add(slug)
            seen_targets.add(t_norm)
            specs.append(
                CurriculumSeedSpec(
                    slug=slug,
                    title=unicodedata.normalize("NFC", title),
                    targetText=t_norm,
                    acceptedAnswers=accepted,
                    contentUnit=content_unit,
                    curriculumStage=stage,
                    phonologicalPair=pair,
                    minimalPairText=unicodedata.normalize("NFC", minimal_pair).lower().strip()
                    if minimal_pair
                    else None,
                    dialoguePrompt=unicodedata.normalize("NFC", dialogue_prompt).strip()
                    if dialogue_prompt
                    else None,
                    topic=topic,
                    ageBands=age_bands,
                    promptImage=STAGE_ISLAND_ASSETS[stage],
                    modelAudio=f"/audio/curriculum-v30/{slug}.wav",
                )
            )
        except Exception as exc:
            errors.append(str(exc))

    for pair in PHONOLOGICAL_PAIRS:
        for target_text, topic, accepted in STAGE_1_RAW[pair]:
            register(
                "STAGE_1_ARTICULATION",
                "s1",
                pair,
                f"Khởi động khẩu hình: {target_text}",
                target_text,
                topic,
                accepted,
            )

    for pair in PHONOLOGICAL_PAIRS:
        for target_text, minimal_pair, topic, accepted in STAGE_2_RAW[pair]:
            register(
                "STAGE_2_SYLLABLE_TONE",
                "s2",
                pair,
                f"Đối lập âm thanh: {target_text}",
                target_text,
                topic,
                accepted,
                minimal_pair=minimal_pair,
            )

    for pair in PHONOLOGICAL_PAIRS:
        for target_text, topic, accepted in STAGE_3_RAW[pair]:
            register(
                "STAGE_3_WORD_POSITION",
                "s3",
                pair,
                f"Từ ghép nhạc điệu: {target_text}",
                target_text,
                topic,
                accepted,
            )

    for pair in PHONOLOGICAL_PAIRS:
        for target_text, topic, accepted in STAGE_4_RAW[pair]:
            register(
                "STAGE_4_PHRASE_CARRIER",
                "s4",
                pair,
                f"Nối hơi cụm câu: {target_text}",
                target_text,
                topic,
                accepted,
            )

    for pair in PHONOLOGICAL_PAIRS:
        for prompt_q, target_text, topic, accepted in STAGE_5_RAW[pair]:
            register(
                "STAGE_5_DIALOGUE_STORY",
                "s5",
                pair,
                f"Hội thoại tình huống: {target_text}",
                target_text,
                topic,
                accepted,
                dialogue_prompt=prompt_q,
            )

    if errors:
        raise ValueError("Catalog validation errors:\n  - " + "\n  - ".join(errors))
    if len(specs) < 360:
        raise RuntimeError(f"Expected >= 360 items, got {len(specs)}")
    return specs


# ==============================================================================
# Audio Decoding, Silence Trimming (<= 250ms), -3 dBFS Peak Normalization & WAV Check
# ==============================================================================
def decode_and_normalize_to_wav_bytes(encoded_audio_bytes: bytes) -> tuple[bytes, int, float]:
    container = av.open(io.BytesIO(encoded_audio_bytes))
    resampler = av.AudioResampler(format="s16", layout="mono", rate=TARGET_SAMPLE_RATE)
    chunks: list[np.ndarray] = []
    for frame in container.decode(audio=0):
        for rframe in resampler.resample(frame):
            chunks.append(rframe.to_ndarray().reshape(-1))
    for rframe in resampler.resample(None):
        chunks.append(rframe.to_ndarray().reshape(-1))
    container.close()

    if not chunks:
        raise RuntimeError("Decoded 0 audio samples from TTS stream")

    raw_i16 = np.concatenate(chunks).astype(np.float32)
    samples = raw_i16 / 32768.0
    peak_raw = float(np.max(np.abs(samples)))
    if peak_raw < 1e-4:
        raise RuntimeError("Decoded audio is near-silent")

    # Smooth envelope over 10ms window (160 samples) to trim silence > 250ms cleanly
    win = 160
    abs_s = np.abs(samples)
    kernel = np.ones(win, dtype=np.float32) / float(win)
    env = np.convolve(abs_s, kernel, mode="same")
    thresh = max(0.012 * peak_raw, 0.0025)
    active_idx = np.flatnonzero(env >= thresh)

    if len(active_idx) == 0:
        voiced = samples
    else:
        start_idx = int(active_idx[0])
        end_idx = int(active_idx[-1]) + 1
        voiced_core = samples[start_idx:end_idx]
        # Pad 160ms head + 180ms tail (strictly <= 250ms silence at both ends)
        head_pad = int(0.160 * TARGET_SAMPLE_RATE)
        tail_pad = int(0.180 * TARGET_SAMPLE_RATE)
        # Ensure total duration >= 580ms while keeping silence <= 240ms each side
        min_samples = int(0.580 * TARGET_SAMPLE_RATE)
        if len(voiced_core) + head_pad + tail_pad < min_samples:
            extra_needed = min_samples - len(voiced_core)
            head_pad = min(int(0.235 * TARGET_SAMPLE_RATE), extra_needed // 2)
            tail_pad = min(int(0.235 * TARGET_SAMPLE_RATE), extra_needed - head_pad)

        actual_start = max(0, start_idx - head_pad)
        actual_end = min(len(samples), end_idx + tail_pad)
        voiced = samples[actual_start:actual_end]
        # If source had less than needed padding, pad clean zeros up to <= 235ms
        if len(voiced) < min_samples:
            pad_more = min_samples - len(voiced)
            left_z = min(int(0.08 * TARGET_SAMPLE_RATE), pad_more // 2)
            right_z = pad_more - left_z
            voiced = np.pad(voiced, (left_z, right_z), mode="constant")

    # Normalize peak to -3.0 dBFS (~0.70794578)
    voiced = voiced - float(np.mean(voiced))
    peak = float(np.max(np.abs(voiced)))
    gain = PEAK_LINEAR / max(peak, 1e-6)
    normalized = np.clip(voiced * gain, -0.98, 0.98)
    pcm_i16 = np.round(normalized * 32767.0).astype("<i2")

    rms = float(np.sqrt(np.mean((pcm_i16.astype(np.float32) / 32768.0) ** 2)))
    duration_ms = int(round(len(pcm_i16) * 1000.0 / TARGET_SAMPLE_RATE))
    if duration_ms < 450 or duration_ms > 14500:
        raise RuntimeError(f"Normalized WAV duration out of bounds: {duration_ms}ms")
    if rms < 0.01:
        raise RuntimeError(f"Normalized WAV RMS too low: {rms:.5f}")

    out_buf = io.BytesIO()
    with wave.open(out_buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(TARGET_SAMPLE_RATE)
        wf.writeframes(pcm_i16.tobytes())
    return out_buf.getvalue(), duration_ms, rms


def verify_existing_wav(path: Path) -> tuple[bool, str, int]:
    if not path.exists():
        return False, "", 0
    try:
        raw = path.read_bytes()
        if len(raw) < 44 or raw[:4] != b"RIFF" or raw[8:12] != b"WAVE":
            return False, "", 0
        with wave.open(io.BytesIO(raw), "rb") as wf:
            if wf.getnchannels() != 1 or wf.getsampwidth() != 2 or wf.getframerate() != TARGET_SAMPLE_RATE:
                return False, "", 0
            nframes = wf.getnframes()
            dur_ms = int(round(nframes * 1000.0 / TARGET_SAMPLE_RATE))
            if dur_ms < 450 or dur_ms > 14500:
                return False, "", 0
            frames = wf.readframes(nframes)
        arr = np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768.0
        rms = float(np.sqrt(np.mean(arr * arr)))
        if rms < 0.01:
            return False, "", 0
        sha256 = hashlib.sha256(raw).hexdigest()
        return True, sha256, dur_ms
    except Exception:
        return False, "", 0


async def fetch_edge_tts_mp3(text: str, voice: str, rate: str) -> bytes:
    comm = edge_tts.Communicate(text, voice=voice, rate=rate)
    audio_buf = bytearray()
    async for chunk in comm.stream():
        if chunk.get("type") == "audio":
            audio_buf.extend(chunk["data"])
    if len(audio_buf) < 256:
        raise RuntimeError(f"Empty TTS payload ({len(audio_buf)} bytes)")
    return bytes(audio_buf)


def gtts_vietnamese_fallback_mp3(text: str) -> bytes:
    """Genuine Vietnamese Google TTS fallback if Microsoft Edge TTS throttles an item."""
    from gtts import gTTS

    mp3_io = io.BytesIO()
    tts = gTTS(text=text, lang="vi", slow=False)
    tts.write_to_fp(mp3_io)
    data = mp3_io.getvalue()
    if len(data) < 256:
        raise RuntimeError("gTTS(lang='vi') returned empty audio")
    return data


async def synthesize_one_item(
    spec: CurriculumSeedSpec,
    sem: asyncio.Semaphore,
    force: bool = False,
) -> dict[str, Any]:
    out_path = AUDIO_OUT_DIR / f"{spec.slug}.wav"
    if not force:
        ok, existing_sha, existing_dur = verify_existing_wav(out_path)
        if ok:
            return {
                "slug": spec.slug,
                "wavSha256": existing_sha,
                "durationMs": existing_dur,
                "cached": True,
                "engine": "cached",
            }

    async with sem:
        encoded_bytes: bytes | None = None
        engine_used = "edge_tts"
        last_err: Exception | None = None
        attempts = [
            (VOICE_PRIMARY, TTS_RATE, spec.targetText),
            (VOICE_PRIMARY, "+0%", spec.targetText),
            (VOICE_FALLBACK, "-5%", spec.targetText),
        ]
        for idx, (voice, rate, prompt_txt) in enumerate(attempts):
            try:
                encoded_bytes = await asyncio.wait_for(
                    fetch_edge_tts_mp3(prompt_txt, voice=voice, rate=rate),
                    timeout=18.0,
                )
                break
            except Exception as exc:
                last_err = exc
                await asyncio.sleep(0.8 * (idx + 1) + random.uniform(0.1, 0.4))

        if encoded_bytes is None:
            try:
                engine_used = "gtts_vi"
                encoded_bytes = await asyncio.to_thread(
                    gtts_vietnamese_fallback_mp3, spec.targetText
                )
            except Exception as fb_exc:
                raise RuntimeError(
                    f"Failed to synthesize Vietnamese TTS for {spec.slug} ({spec.targetText!r}): edge={last_err}; gtts={fb_exc}"
                ) from fb_exc

        wav_bytes, duration_ms, _rms = await asyncio.to_thread(
            decode_and_normalize_to_wav_bytes, encoded_bytes
        )
        tmp_path = out_path.with_suffix(f".tmp-{uuid.uuid4().hex[:8]}.wav")
        tmp_path.write_bytes(wav_bytes)
        tmp_path.replace(out_path)
        sha256 = hashlib.sha256(wav_bytes).hexdigest()
        return {
            "slug": spec.slug,
            "wavSha256": sha256,
            "durationMs": duration_ms,
            "cached": False,
            "engine": engine_used,
        }


def verify_samples_with_phowhisper(
    manifest_items: list[dict[str, Any]],
    sample_count: int = 15,
    endpoint: str = "http://127.0.0.1:8001/v1/transcriptions",
) -> list[dict[str, Any]]:
    rng = random.Random(3003)
    by_stage: dict[str, list[dict[str, Any]]] = {}
    for item in manifest_items:
        by_stage.setdefault(item["curriculumStage"], []).append(item)

    per_stage = max(1, sample_count // 5)
    picked: list[dict[str, Any]] = []
    for stage in STAGE_ISLAND_ASSETS:
        pool = by_stage.get(stage, [])
        picked.extend(rng.sample(pool, min(per_stage, len(pool))))

    results: list[dict[str, Any]] = []
    for item in picked[:sample_count]:
        wav_path = AUDIO_OUT_DIR / f"{item['slug']}.wav"
        wav_bytes = wav_path.read_bytes()
        boundary = f"----SpeakUpV30Boundary{uuid.uuid4().hex}"
        body = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="{item["slug"]}.wav"\r\n'
            f"Content-Type: audio/wav\r\n\r\n"
        ).encode("utf-8") + wav_bytes + f"\r\n--{boundary}--\r\n".encode("utf-8")

        req = urllib.request.Request(
            endpoint,
            data=body,
            method="POST",
            headers={
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "X-Correlation-ID": str(uuid.uuid4()),
            },
        )
        with urllib.request.urlopen(req, timeout=45) as resp:
            payload = json.loads(resp.read().decode("utf-8"))

        transcript = (payload.get("transcript") or "").strip()
        norm_target = re.sub(r"[^\w\s]+", " ", item["targetText"].lower()).strip()
        norm_obs = re.sub(r"[^\w\s]+", " ", transcript.lower()).strip()
        norm_obs = re.sub(r"\s+", " ", norm_obs)
        exact = norm_obs == norm_target or norm_obs in [
            re.sub(r"\s+", " ", re.sub(r"[^\w\s]+", " ", a.lower()).strip())
            for a in item["acceptedAnswers"]
        ]
        results.append(
            {
                "stage": item["curriculumStage"],
                "slug": item["slug"],
                "targetText": item["targetText"],
                "transcript": transcript,
                "exactMatch": exact,
                "qualityCode": payload.get("quality", {}).get("code"),
                "speechDetected": payload.get("quality", {}).get("speechDetected"),
                "latencyMs": payload.get("latencyMs"),
            }
        )
    return results


async def async_main(args: argparse.Namespace) -> None:
    specs = build_and_validate_catalog()
    print(f"[v30-audio] Validated {len(specs)} 5-stage curriculum specs (0 forbidden terms, 100% NFC valid syllables).")

    AUDIO_OUT_DIR.mkdir(parents=True, exist_ok=True)
    MANIFEST_OUT_PATH.parent.mkdir(parents=True, exist_ok=True)

    sem = asyncio.Semaphore(args.concurrency)
    tasks = [synthesize_one_item(spec, sem, force=args.force) for spec in specs]

    synth_map: dict[str, dict[str, Any]] = {}
    completed = 0
    for coro in asyncio.as_completed(tasks):
        res = await coro
        synth_map[res["slug"]] = res
        completed += 1
        if completed % 40 == 0 or completed == len(specs):
            print(f"[v30-audio] Progress: {completed}/{len(specs)} WAV files ready...", flush=True)

    stage_counts: dict[str, int] = {}
    pair_counts: dict[str, int] = {}
    manifest_items: list[dict[str, Any]] = []

    for spec in specs:
        meta = synth_map[spec.slug]
        stage_counts[spec.curriculumStage] = stage_counts.get(spec.curriculumStage, 0) + 1
        pair_counts[spec.phonologicalPair] = pair_counts.get(spec.phonologicalPair, 0) + 1
        manifest_items.append(
            {
                "slug": spec.slug,
                "title": spec.title,
                "targetText": spec.targetText,
                "acceptedAnswers": spec.acceptedAnswers,
                "contentUnit": spec.contentUnit,
                "curriculumStage": spec.curriculumStage,
                "phonologicalPair": spec.phonologicalPair,
                "minimalPairText": spec.minimalPairText,
                "dialoguePrompt": spec.dialoguePrompt,
                "topic": spec.topic,
                "ageBands": spec.ageBands,
                "modelAudio": spec.modelAudio,
                "promptImage": spec.promptImage,
                "wavSha256": meta["wavSha256"],
                "durationMs": meta["durationMs"],
            }
        )

    manifest_doc = {
        "schemaVersion": 30,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "childData": False,
        "voice": VOICE_PRIMARY,
        "rate": TTS_RATE,
        "sampleRate": TARGET_SAMPLE_RATE,
        "channels": 1,
        "bitsPerSample": 16,
        "peakNormalizationDbfs": PEAK_DBFS,
        "mediaSource": "VERIFIED_VI_STUDIO_V30",
        "mediaLicense": "PROJECT-STUDIO-V30-1.0",
        "totalItems": len(manifest_items),
        "stageCounts": stage_counts,
        "pairCounts": pair_counts,
        "items": manifest_items,
    }
    MANIFEST_OUT_PATH.write_text(
        json.dumps(manifest_doc, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    cached_count = sum(1 for v in synth_map.values() if v["cached"])
    fresh_count = len(synth_map) - cached_count
    print(
        f"[v30-audio] Manifest written to {MANIFEST_OUT_PATH} "
        f"(total={len(manifest_items)}, fresh={fresh_count}, cached={cached_count})."
    )
    print(f"[v30-audio] Stage distribution: {json.dumps(stage_counts, ensure_ascii=False)}")
    print(f"[v30-audio] Pair distribution:  {json.dumps(pair_counts, ensure_ascii=False)}")

    if not args.skip_asr:
        print(f"[v30-audio] Verifying {args.verify_count} stratified WAV samples against PhoWhisper ({args.asr_url})...")
        asr_results = await asyncio.to_thread(
            verify_samples_with_phowhisper,
            manifest_items,
            args.verify_count,
            args.asr_url,
        )
        exact_n = sum(1 for r in asr_results if r["exactMatch"])
        speech_ok_n = sum(1 for r in asr_results if r["qualityCode"] == "OK" and r["speechDetected"])
        for idx, r in enumerate(asr_results, 1):
            print(
                f"  [{idx:02d}] {r['stage']} | target={r['targetText']!r} -> "
                f"asr={r['transcript']!r} | exact={r['exactMatch']} | quality={r['qualityCode']} ({r['latencyMs']}ms)"
            )
        print(
            f"[v30-audio] PhoWhisper verification summary: speechDetected={speech_ok_n}/{len(asr_results)}, "
            f"exactTranscriptMatch={exact_n}/{len(asr_results)}"
        )


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="Generate SpeakUp Kids V30 5-stage curriculum WAVs & manifest.")
    parser.add_argument("--concurrency", type=int, default=8)
    parser.add_argument("--force", action="store_true", help="Re-synthesize existing WAV files")
    parser.add_argument("--skip-asr", action="store_true", help="Skip PhoWhisper HTTP verification")
    parser.add_argument("--verify-count", type=int, default=15)
    parser.add_argument("--asr-url", type=str, default="http://127.0.0.1:8001/v1/transcriptions")
    args = parser.parse_args()
    asyncio.run(async_main(args))


if __name__ == "__main__":
    main()
