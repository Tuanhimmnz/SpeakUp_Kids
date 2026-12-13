#!/usr/bin/env python3
"""SpeakUp Kids V40 — 1,000-Item Mega Curriculum & 10k Corpus Mining Generator.

Reaches 2,622 APPROVED / 2,606 public audio-backed exercises in PostgreSQL by generating:
  1. 20 bespoke text-free child-friendly vector SVGs in `apps/web/public/illustrations/v40-mega/*.svg`
     (`viewBox="0 0 320 240"`, strictly ZERO `<text>` or `<tspan>` tags).
  2. 1,000 non-duplicate, 100% real meaningful Vietnamese speech exercises in
     `docs/curriculum/v40-mega-curriculum.json` across all 5 pedagogical stages
     (`S1: 140`, `S2: 220`, `S3: 280`, `S4: 220`, `S5: 140`), all 30 `CONTENT_TOPICS_30` topics,
     and all 10 phoneme contrast groups (`l/n`, `tr/ch`, `s/x`, `r/d/gi`, `ng/ngh`, `c/k/q`,
     `hỏi/ngã`, `n/ng`, `t/c`, `m/p`):
       - 170 Dual-Dialect North-South Items (`modelAudio` via `vi-VN-HoaiMyNeural` +
         `southernModelAudio` via `vi-VN-NamMinhNeural`, bringing system total 150 -> 320)
       - 176 Real-Word 2-Way Minimal-Pair Foil Items (`minimalPairText` + `minimalPairAudio` +
         `minimalPairImage` across all 10 contrast groups, bringing system total 174 -> 350)
       - 28 Interactive Branching Voice Stories (`STAGE_5_DIALOGUE_STORY` with 2 voice-selectable
         `storyBranches` covering all 10 phoneme groups, bringing system total 28 -> 56)
       - 626 Mined `Curriculum 10k` Vocabulary + Folk Rhymes (Đồng dao) + Carrier Sentences +
         Polite Daily Parent-Child Dialogues
  3. 1,346 verified 16,000 Hz mono 16-bit PCM RIFF WAVs (`size > 4,000` bytes) in
     `apps/web/public/audio/v40-mega/*.wav` synthesized concurrently (`asyncio.Semaphore(28)`).
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import io
import json
import random
import re
import unicodedata
import uuid
import wave
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import av
import edge_tts
import edge_tts.communicate as edge_comm
import edge_tts.constants as edge_const
import numpy as np

# Upgrade Edge ReadAloud user-agent / Sec-MS-GEC version header for high first-try hit rate
_EDGE_VER = "148.0.3965.42"
_EDGE_MAJOR = _EDGE_VER.split(".", maxsplit=1)[0]
edge_const.CHROMIUM_FULL_VERSION = _EDGE_VER
edge_const.SEC_MS_GEC_VERSION = f"2-{_EDGE_VER}"
edge_comm.SEC_MS_GEC_VERSION = f"2-{_EDGE_VER}"
_EDGE_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    f"(KHTML, like Gecko) Chrome/{_EDGE_MAJOR}.0.0.0 Safari/537.36 Edg/{_EDGE_MAJOR}.0.0.0"
)
edge_const.WSS_HEADERS["User-Agent"] = _EDGE_UA
edge_comm.WSS_HEADERS["User-Agent"] = _EDGE_UA

ROOT = Path(__file__).resolve().parents[1]
PUBLIC_DIR = ROOT / "apps" / "web" / "public"
AUDIO_DIR = PUBLIC_DIR / "audio" / "v40-mega"
ILLUST_DIR = PUBLIC_DIR / "illustrations" / "v40-mega"
OUT_MANIFEST = ROOT / "docs" / "curriculum" / "v40-mega-curriculum.json"

VOICE_NORTH = "vi-VN-HoaiMyNeural"
VOICE_SOUTH = "vi-VN-NamMinhNeural"
TARGET_SR = 16000
PEAK_LINEAR = 10.0 ** (-3.0 / 20.0)
MIN_WAV_BYTES = 4096

CONTENT_TOPICS_30: tuple[str, ...] = (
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
)

ALL_10_PAIRS: tuple[str, ...] = (
    "l/n",
    "tr/ch",
    "s/x",
    "r/d/gi",
    "ng/ngh",
    "c/k/q",
    "hỏi/ngã",
    "n/ng",
    "t/c",
    "m/p",
)

STAGE_1 = "STAGE_1_ARTICULATION"
STAGE_2 = "STAGE_2_SYLLABLE_TONE"
STAGE_3 = "STAGE_3_WORD_POSITION"
STAGE_4 = "STAGE_4_PHRASE_CARRIER"
STAGE_5 = "STAGE_5_DIALOGUE_STORY"

EXPECTED_V40_SVGS: tuple[str, ...] = (
    "v40-coral-reef-turtle.svg",
    "v40-telescope-starry-sky.svg",
    "v40-pottery-wheel-vase.svg",
    "v40-dan-bau-bamboo.svg",
    "v40-fire-truck-rescue.svg",
    "v40-doctor-stethoscope-bear.svg",
    "v40-vegetable-basket-harvest.svg",
    "v40-butterfly-orchid-garden.svg",
    "v40-train-mountain-pass.svg",
    "v40-sailboat-lighthouse.svg",
    "v40-camping-tent-pine.svg",
    "v40-bakery-steamed-bun.svg",
    "v40-library-globe-books.svg",
    "v40-soccer-playground.svg",
    "v40-autumn-banyan-leaves.svg",
    "v40-honeybee-sunflower.svg",
    "v40-dragonfly-lotus-leaf.svg",
    "v40-rainbow-waterfall.svg",
    "v40-grandma-story-hammock.svg",
    "v40-tet-peach-blossom.svg",
)

# ============================================================================
# 1. Exact Port of Vietnamese Orthography & Safety Validator (`@speakup/contracts`)
# ============================================================================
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
    "iêu", "yêu", "oai", "oao", "oay", "oeo", "uây", "uôi", "ươi", "ươu", "uya", "uyê", "uyu",
}
NON_OPEN_VOWEL_CLUSTERS = {"ă", "â", "iê", "uô", "ươ", "yê", "oă", "uă", "uâ", "uyê", "oo"}
CODA_CAPABLE_VOWEL_CLUSTERS = {
    "a", "ă", "â", "e", "ê", "i", "o", "ô", "ơ", "u", "ư", "y",
    "iê", "yê", "uô", "ươ", "oa", "oă", "oe", "oo", "uă", "uâ", "uê", "uy", "uyê",
}
PALATAL_CODA_VOWEL_CLUSTERS = {"a", "ê", "i", "y", "oa", "uê", "uy"}
VALID_CODAS = {"", "c", "ch", "m", "n", "ng", "nh", "p", "t"}
RHYME_RE = re.compile(r"^([aăâeêioôơuưy]{1,3})(ch|ng|nh|c|m|n|p|t|)$")

FORBIDDEN_STANDALONE_TERMS = (
    "bạo lực", "đáng sợ", "ma quỷ", "máu", "chết", "đánh nhau", "rượu", "bia",
    "thuốc lá", "thương hiệu", "súng", "dao găm", "giết", "cờ bạc", "tục tĩu",
    "sai", "kém", "yếu", "chẩn đoán", "điều trị", "trị liệu", "rối loạn", "bệnh",
    "điểm phát âm", "chính xác", "giỏi hơn bạn", "thua", "thua cuộc", "phần trăm",
    "phát âm chuẩn", "đọc chuẩn", "nói chuẩn", "giọng chuẩn", "âm chuẩn", "xếp chuẩn",
    "chuẩn phát âm", "chuẩn giọng", "chấm điểm phát âm", "phát âm sai", "nói sai", "yếu kém",
)

EDITORIAL_TITLE_PREFIXES = (
    "khởi động", "luyện nói", "song ngữ", "cặp đối lập", "âm cuối",
    "truyện nhánh", "từ ghép", "câu mẫu", "nhịp thanh", "bậc 1", "bậc 2",
    "bậc 3", "bậc 4", "bậc 5", "v39", "v40",
)


def strip_diacritics(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text)
    out = "".join(ch for ch in nfd if not (0x0300 <= ord(ch) <= 0x036F))
    return unicodedata.normalize("NFC", out.replace("đ", "d").replace("Đ", "D"))


def slugify_vi(text: str) -> str:
    s = strip_diacritics(text.lower())
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


def child_title(text: str) -> str:
    """Clean sentence-case child-friendly title with zero editorial prefixes or punctuation clutter."""
    clean = unicodedata.normalize("NFC", text.strip())
    return clean[0].upper() + clean[1:] if clean else clean


def analyze_syllable(raw: str) -> tuple[bool, str, str, str, str]:
    s = unicodedata.normalize("NFC", raw.strip().lower())
    if not s or " " in s:
        return False, "", "", "", "ngang"
    tone = "ngang"
    tcount = 0
    toneless_chars: list[str] = []
    for ch in s:
        if ch in TONE_MAP:
            b, t = TONE_MAP[ch]
            tone = t
            tcount += 1
            toneless_chars.append(b)
        else:
            toneless_chars.append(ch)
    if tcount > 1:
        return False, "", "", "", tone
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
        return False, initial, rhyme, "", tone
    vc, coda = m.group(1), m.group(2)
    if vc not in VALID_VOWEL_CLUSTERS or coda not in VALID_CODAS:
        return False, initial, rhyme, coda, tone
    if coda == "" and vc in NON_OPEN_VOWEL_CLUSTERS:
        return False, initial, rhyme, coda, tone
    if coda != "" and vc not in CODA_CAPABLE_VOWEL_CLUSTERS:
        return False, initial, rhyme, coda, tone
    if coda in ("ch", "nh") and vc not in PALATAL_CODA_VOWEL_CLUSTERS:
        return False, initial, rhyme, coda, tone
    if coda in ("c", "ch", "p", "t") and tone not in ("sắc", "nặng"):
        return False, initial, rhyme, coda, tone
    front_vowel = bool(re.match(r"^[ieê]", rhyme))
    front_or_y = bool(re.match(r"^[ieêy]", rhyme))
    if (
        (initial == "c" and front_or_y)
        or (initial == "k" and not front_or_y)
        or (initial in ("gh", "ngh") and not front_vowel)
        or (initial == "ng" and front_vowel)
        or (initial == "g" and bool(re.match(r"^[eê]", rhyme)))
    ):
        return False, initial, rhyme, coda, tone
    return True, initial, rhyme, coda, tone


def analyze_text(text: str) -> tuple[bool, list[tuple[str, str, str, str]]]:
    norm = unicodedata.normalize("NFC", text.strip().lower())
    if not norm or "  " in text or text != text.strip():
        return False, []
    tokens = norm.split(" ")
    parsed: list[tuple[str, str, str, str]] = []
    for tok in tokens:
        ok, ini, rhy, coda, ton = analyze_syllable(tok)
        if not ok:
            return False, []
        parsed.append((ini, rhy, coda, ton))
    return True, parsed


def text_matches_pair_feature(text: str, pair: str) -> bool:
    ok, parsed = analyze_text(text)
    if not ok:
        return False
    if pair == "l/n":
        return any(ini in ("l", "n") for ini, _, _, _ in parsed)
    if pair == "tr/ch":
        return any(ini in ("tr", "ch") for ini, _, _, _ in parsed)
    if pair == "s/x":
        return any(ini in ("s", "x") for ini, _, _, _ in parsed)
    if pair == "r/d/gi":
        return any(ini in ("r", "d", "gi") for ini, _, _, _ in parsed)
    if pair == "ng/ngh":
        return any(ini in ("ng", "ngh") for ini, _, _, _ in parsed)
    if pair == "c/k/q":
        return any(ini in ("c", "k", "qu") for ini, _, _, _ in parsed)
    if pair == "hỏi/ngã":
        return any(ton in ("hỏi", "ngã") for _, _, _, ton in parsed)
    if pair == "n/ng":
        return any(coda in ("n", "ng") for _, _, coda, _ in parsed)
    if pair == "t/c":
        return any(coda in ("t", "c") for _, _, coda, _ in parsed)
    if pair == "m/p":
        return any(coda in ("m", "p") for _, _, coda, _ in parsed)
    return False


def detect_balanced_pair_group(text: str, prefer_coda: bool = False) -> str:
    ok, parsed = analyze_text(text)
    if not ok:
        return "l/n"
    if prefer_coda:
        for _, _, coda, _ in parsed:
            if coda in ("m", "p"):
                return "m/p"
            if coda in ("t", "c"):
                return "t/c"
            if coda in ("n", "ng"):
                return "n/ng"
    for ini, _, _, _ in parsed:
        if ini in ("l", "n"):
            return "l/n"
        if ini in ("tr", "ch"):
            return "tr/ch"
        if ini in ("s", "x"):
            return "s/x"
        if ini in ("r", "d", "gi"):
            return "r/d/gi"
        if ini in ("ng", "ngh"):
            return "ng/ngh"
    if any(ton in ("hỏi", "ngã") for _, _, _, ton in parsed):
        return "hỏi/ngã"
    if any(ini in ("c", "k", "qu") for ini, _, _, _ in parsed):
        return "c/k/q"
    for _, _, coda, _ in parsed:
        if coda in ("n", "ng"):
            return "n/ng"
        if coda in ("t", "c"):
            return "t/c"
        if coda in ("m", "p"):
            return "m/p"
    return "other"


def has_forbidden_terms(text: str) -> str | None:
    if "%" in text or "％" in text:
        return "%"
    norm = unicodedata.normalize("NFC", text.lower())
    cleaned = re.sub(r"[^\w\s]+", " ", norm)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    padded = f" {cleaned} "
    for term in FORBIDDEN_STANDALONE_TERMS:
        if f" {term} " in padded:
            return term
    tokens = cleaned.split()
    for idx, tok in enumerate(tokens):
        if tok == "lỗi" and (idx == 0 or tokens[idx - 1] != "xin"):
            return "lỗi"
    return None


def validate_accepted_answers_rule3(target_text: str, accepted_answers: list[str]) -> str | None:
    t_norm = unicodedata.normalize("NFC", target_text.strip().lower())
    t_stripped = strip_diacritics(t_norm)
    t_has_diacritics = t_stripped != t_norm
    t_tokens = set(t_norm.split())
    stripped_accented = {
        strip_diacritics(tok) for tok in t_norm.split() if strip_diacritics(tok) != tok
    }
    norm_answers = [unicodedata.normalize("NFC", a.strip().lower()) for a in accepted_answers]
    if t_norm not in norm_answers:
        return "TARGET_MISSING_IN_ACCEPTED"
    for ans in norm_answers:
        ans_tokens = ans.split()
        is_subset = all(tok in t_tokens for tok in ans_tokens)
        if t_has_diacritics and strip_diacritics(ans) == ans and not is_subset:
            return f"DIACRITIC_STRIPPED_ANSWER:{ans}"
        if any(tok in stripped_accented for tok in ans_tokens):
            return f"STRIPPED_ACCENTED_TOKEN:{ans}"
    return None


# ============================================================================
# 2. Topic SVGs (Incorporating All 20 New V40 Bespoke SVGs + Verified Concrete SVGs)
# ============================================================================
TOPIC_SVGS: dict[str, tuple[str, ...]] = {
    "con vật": (
        "/illustrations/v40-mega/v40-coral-reef-turtle.svg",
        "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg",
        "/illustrations/items/con-tho.svg",
        "/illustrations/items/con-nai.svg",
        "/illustrations/items/con-soc.svg",
        "/illustrations/items/con-ngua.svg",
        "/illustrations/items/con-voi.svg",
    ),
    "côn trùng": (
        "/illustrations/v40-mega/v40-honeybee-sunflower.svg",
        "/illustrations/v40-mega/v40-dragonfly-lotus-leaf.svg",
        "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg",
        "/illustrations/items/ong-mat.svg",
        "/illustrations/items/chuon-chuon.svg",
        "/illustrations/items/bo-rua.svg",
        "/illustrations/items/de-men.svg",
    ),
    "chim": (
        "/illustrations/items/chim-se.svg",
        "/illustrations/items/chim-en.svg",
        "/illustrations/items/chim-sao.svg",
        "/illustrations/items/bo-cau.svg",
        "/illustrations/v39-expanded/v39-morning-rooster.svg",
        "/illustrations/v37-diverse/v37-tone-folk-stork.svg",
    ),
    "cá và biển": (
        "/illustrations/v40-mega/v40-coral-reef-turtle.svg",
        "/illustrations/v40-mega/v40-sailboat-lighthouse.svg",
        "/illustrations/items/ca-heo.svg",
        "/illustrations/items/ca-chep.svg",
        "/illustrations/items/sao-bien.svg",
        "/illustrations/items/san-ho.svg",
        "/illustrations/v39-expanded/v39-seashell-beach.svg",
    ),
    "trái cây": (
        "/illustrations/items/qua-buoi.svg",
        "/illustrations/items/qua-xoai.svg",
        "/illustrations/items/qua-oi.svg",
        "/illustrations/items/dua-hau.svg",
        "/illustrations/v39-expanded/v39-market-fruit-basket.svg",
        "/illustrations/v39-expanded/v39-starfruit-tree.svg",
    ),
    "rau củ": (
        "/illustrations/v40-mega/v40-vegetable-basket-harvest.svg",
        "/illustrations/items/ca-rot.svg",
        "/illustrations/items/khoai-lang.svg",
        "/illustrations/items/bap-ngo.svg",
        "/illustrations/items/rau-muong.svg",
        "/illustrations/items/bi-do.svg",
    ),
    "thức ăn": (
        "/illustrations/v40-mega/v40-bakery-steamed-bun.svg",
        "/illustrations/items/bat-pho.svg",
        "/illustrations/items/banh-bao.svg",
        "/illustrations/items/xoi-gac.svg",
        "/illustrations/items/sup-ga.svg",
        "/illustrations/v39-expanded/v39-rice-cake-pot.svg",
    ),
    "đồ uống": (
        "/illustrations/items/nuoc-cam.svg",
        "/illustrations/items/nuoc-dua.svg",
        "/illustrations/items/sua-tuoi.svg",
        "/illustrations/items/tra-dao.svg",
        "/illustrations/items/sinh-to.svg",
        "/illustrations/v39-expanded/v39-family-tea-table.svg",
    ),
    "màu sắc": (
        "/illustrations/v40-mega/v40-rainbow-waterfall.svg",
        "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg",
        "/illustrations/items/but-mau.svg",
        "/illustrations/items/mau-nuoc.svg",
        "/illustrations/items/cau-vong.svg",
        "/illustrations/items/mau-xanh-la-cay.svg",
    ),
    "hình khối": (
        "/illustrations/v40-mega/v40-pottery-wheel-vase.svg",
        "/illustrations/items/hinh-tron.svg",
        "/illustrations/items/hinh-vuong.svg",
        "/illustrations/items/hinh-sao.svg",
        "/illustrations/items/tam-giac.svg",
        "/illustrations/items/khoi-cau.svg",
    ),
    "số đếm": (
        "/illustrations/items/bang-cuu-chuong.svg",
        "/illustrations/ln-v1/ln-ban-tay-nam.svg",
        "/illustrations/ln-v1/ln-muoi-lam.svg",
        "/illustrations/items/vien-bi.svg",
        "/illustrations/v39-expanded/v39-clay-piggy-bank.svg",
        "/illustrations/items/hat-dau.svg",
    ),
    "gia đình": (
        "/illustrations/v40-mega/v40-grandma-story-hammock.svg",
        "/illustrations/items/gia-dinh.svg",
        "/illustrations/items/ba-me.svg",
        "/illustrations/items/em-be.svg",
        "/illustrations/v39-expanded/v39-family-tea-table.svg",
        "/illustrations/v37-diverse/v37-dialogue-family-meal.svg",
    ),
    "cơ thể": (
        "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg",
        "/illustrations/items/ban-tay.svg",
        "/illustrations/items/doi-mat.svg",
        "/illustrations/items/ham-rang.svg",
        "/illustrations/items/mai-toc.svg",
        "/illustrations/items/doi-tai.svg",
    ),
    "quần áo": (
        "/illustrations/items/ao-dai.svg",
        "/illustrations/items/ao-khoac.svg",
        "/illustrations/items/mu-len.svg",
        "/illustrations/items/khan-quang.svg",
        "/illustrations/v39-expanded/v39-woven-conical-hat.svg",
        "/illustrations/items/doi-giay.svg",
    ),
    "đồ dùng học tập": (
        "/illustrations/v40-mega/v40-library-globe-books.svg",
        "/illustrations/items/but-chi.svg",
        "/illustrations/items/quyen-sach.svg",
        "/illustrations/items/quyen-vo.svg",
        "/illustrations/items/thuoc-ke.svg",
        "/illustrations/items/cap-sach.svg",
    ),
    "đồ chơi": (
        "/illustrations/v40-mega/v40-soccer-playground.svg",
        "/illustrations/v40-mega/v40-dan-bau-bamboo.svg",
        "/illustrations/v39-expanded/v39-village-kite.svg",
        "/illustrations/items/xep-hinh.svg",
        "/illustrations/items/xich-du.svg",
        "/illustrations/items/qua-bong.svg",
    ),
    "nhà cửa": (
        "/illustrations/v40-mega/v40-grandma-story-hammock.svg",
        "/illustrations/items/ngoi-nha.svg",
        "/illustrations/items/cua-so.svg",
        "/illustrations/items/phong-khach.svg",
        "/illustrations/items/cai-ban.svg",
        "/illustrations/items/cai-giuong.svg",
    ),
    "đồ bếp": (
        "/illustrations/v40-mega/v40-pottery-wheel-vase.svg",
        "/illustrations/v40-mega/v40-bakery-steamed-bun.svg",
        "/illustrations/items/cai-noi.svg",
        "/illustrations/items/cai-am.svg",
        "/illustrations/items/cai-bat.svg",
        "/illustrations/items/doi-dua.svg",
    ),
    "phương tiện": (
        "/illustrations/v40-mega/v40-train-mountain-pass.svg",
        "/illustrations/v40-mega/v40-sailboat-lighthouse.svg",
        "/illustrations/v40-mega/v40-fire-truck-rescue.svg",
        "/illustrations/items/xe-dap.svg",
        "/illustrations/items/tau-hoa.svg",
        "/illustrations/items/thuyen-buom.svg",
    ),
    "thời tiết": (
        "/illustrations/v40-mega/v40-rainbow-waterfall.svg",
        "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg",
        "/illustrations/v39-expanded/v39-raindrop-leaf.svg",
        "/illustrations/items/anh-nang.svg",
        "/illustrations/items/dam-may.svg",
        "/illustrations/items/gio-mat.svg",
    ),
    "thiên nhiên": (
        "/illustrations/v40-mega/v40-camping-tent-pine.svg",
        "/illustrations/v40-mega/v40-rainbow-waterfall.svg",
        "/illustrations/v40-mega/v40-dragonfly-lotus-leaf.svg",
        "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg",
        "/illustrations/v40-mega/v40-honeybee-sunflower.svg",
        "/illustrations/items/hoa-sen.svg",
    ),
    "mùa và lễ Tết": (
        "/illustrations/v40-mega/v40-tet-peach-blossom.svg",
        "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg",
        "/illustrations/v39-expanded/v39-lantern-festival.svg",
        "/illustrations/v39-expanded/v39-rice-cake-pot.svg",
        "/illustrations/items/hoa-dao.svg",
        "/illustrations/items/hoa-mai.svg",
    ),
    "cảm xúc": (
        "/illustrations/v40-mega/v40-grandma-story-hammock.svg",
        "/illustrations/items/vui-ve.svg",
        "/illustrations/items/hanh-phuc.svg",
        "/illustrations/items/nu-cuoi.svg",
        "/illustrations/items/chia-se.svg",
        "/illustrations/items/chuc-mung.svg",
    ),
    "hành động": (
        "/illustrations/v40-mega/v40-soccer-playground.svg",
        "/illustrations/v40-mega/v40-camping-tent-pine.svg",
        "/illustrations/v39-expanded/v39-garden-watering-can.svg",
        "/illustrations/items/tap-the-duc.svg",
        "/illustrations/items/di-bo.svg",
        "/illustrations/items/nau-an.svg",
    ),
    "nghề nghiệp": (
        "/illustrations/v40-mega/v40-pottery-wheel-vase.svg",
        "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg",
        "/illustrations/v40-mega/v40-fire-truck-rescue.svg",
        "/illustrations/v40-mega/v40-bakery-steamed-bun.svg",
        "/illustrations/items/bac-si.svg",
        "/illustrations/ln-v1/ln-bac-nong.svg",
    ),
    "trường học": (
        "/illustrations/v40-mega/v40-library-globe-books.svg",
        "/illustrations/v40-mega/v40-dan-bau-bamboo.svg",
        "/illustrations/v39-expanded/v39-school-drum.svg",
        "/illustrations/items/truong-hoc.svg",
        "/illustrations/items/lop-hoc.svg",
        "/illustrations/items/thu-vien.svg",
    ),
    "vị trí và phương hướng": (
        "/illustrations/v40-mega/v40-sailboat-lighthouse.svg",
        "/illustrations/v40-mega/v40-train-mountain-pass.svg",
        "/illustrations/v40-mega/v40-telescope-starry-sky.svg",
        "/illustrations/v39-expanded/v39-compass-treasure-map.svg",
        "/illustrations/v39-expanded/v39-wooden-bridge-canal.svg",
        "/illustrations/items/con-duong.svg",
    ),
    "thời gian": (
        "/illustrations/v40-mega/v40-telescope-starry-sky.svg",
        "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg",
        "/illustrations/v39-expanded/v39-clock-calendar-sun.svg",
        "/illustrations/items/dong-ho.svg",
        "/illustrations/items/buoi-sang.svg",
        "/illustrations/items/buoi-toi.svg",
    ),
    "chào hỏi và lễ phép": (
        "/illustrations/v40-mega/v40-grandma-story-hammock.svg",
        "/illustrations/items/cam-on.svg",
        "/illustrations/items/xin-vui-long.svg",
        "/illustrations/v39-expanded/v39-family-tea-table.svg",
        "/illustrations/items/chia-se.svg",
        "/illustrations/items/ban-be.svg",
    ),
    "an toàn": (
        "/illustrations/v40-mega/v40-fire-truck-rescue.svg",
        "/illustrations/v40-mega/v40-sailboat-lighthouse.svg",
        "/illustrations/v39-expanded/v39-crosswalk-traffic-light.svg",
        "/illustrations/items/con-duong.svg",
        "/illustrations/items/tram-xe-buyt.svg",
        "/illustrations/items/chiec-mu.svg",
    ),
}


def pick_topic_svg(topic: str, index_seed: int) -> str:
    pool = TOPIC_SVGS[topic]
    return pool[index_seed % len(pool)]


# Ordered Longest-Phrase-First Entity -> Verified Concrete SVG Priority Table
ENTITY_SVG_PRIORITY_RULES: tuple[tuple[str, str], ...] = (
    # --- Multi-word compound entities first (prevents partial-noun hijacking!) ---
    ("kính thiên văn", "/illustrations/v40-mega/v40-telescope-starry-sky.svg"),
    ("khám sức khỏe", "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg"),
    ("hoa hướng dương", "/illustrations/v40-mega/v40-honeybee-sunflower.svg"),
    ("hướng dương", "/illustrations/v40-mega/v40-honeybee-sunflower.svg"),
    ("chuồn chuồn", "/illustrations/v40-mega/v40-dragonfly-lotus-leaf.svg"),
    ("xe cứu thương", "/illustrations/items/xe-cuu-thuong.svg"),
    ("xe cứu hỏa", "/illustrations/v40-mega/v40-fire-truck-rescue.svg"),
    ("lính cứu hỏa", "/illustrations/v40-mega/v40-fire-truck-rescue.svg"),
    ("cứu hỏa", "/illustrations/v40-mega/v40-fire-truck-rescue.svg"),
    ("quả địa cầu", "/illustrations/v40-mega/v40-library-globe-books.svg"),
    ("địa cầu", "/illustrations/v40-mega/v40-library-globe-books.svg"),
    ("rùa biển", "/illustrations/v40-mega/v40-coral-reef-turtle.svg"),
    ("san hô", "/illustrations/v40-mega/v40-coral-reef-turtle.svg"),
    ("đàn bầu", "/illustrations/v40-mega/v40-dan-bau-bamboo.svg"),
    ("bàn xoay gốm", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg"),
    ("làng gốm", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg"),
    ("xưởng gốm", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg"),
    ("bình gốm", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg"),
    ("thợ gốm", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg"),
    ("nghề gốm", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg"),
    ("ống nghe", "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg"),
    ("gấu bông", "/illustrations/items/gau-bong.svg"),
    ("gấu nhồi bông", "/illustrations/items/gau-bong.svg"),
    ("hải đăng", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg"),
    ("thuyền giấy", "/illustrations/v39-expanded/v39-paper-boat-rain.svg"),
    ("thuyền hoa sen", "/illustrations/v39-expanded/v39-lotus-boat.svg"),
    ("thuyền buồm", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg"),
    ("cánh buồm", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg"),
    ("tàu thủy", "/illustrations/items/tau-thuy.svg"),
    ("tàu đánh cá", "/illustrations/items/ben-cang.svg"),
    ("đoàn tàu", "/illustrations/v40-mega/v40-train-mountain-pass.svg"),
    ("tàu hỏa", "/illustrations/items/tau-hoa.svg"),
    ("toa tàu", "/illustrations/v40-mega/v40-train-mountain-pass.svg"),
    ("đường ray", "/illustrations/v40-mega/v40-train-mountain-pass.svg"),
    ("đèo mây", "/illustrations/v40-mega/v40-train-mountain-pass.svg"),
    ("vượt đèo", "/illustrations/v40-mega/v40-train-mountain-pass.svg"),
    ("cắm trại", "/illustrations/v40-mega/v40-camping-tent-pine.svg"),
    ("dựng lều", "/illustrations/v40-mega/v40-camping-tent-pine.svg"),
    ("lều trại", "/illustrations/v40-mega/v40-camping-tent-pine.svg"),
    ("lều bạt", "/illustrations/v40-mega/v40-camping-tent-pine.svg"),
    ("rừng thông", "/illustrations/v40-mega/v40-camping-tent-pine.svg"),
    ("đồi thông", "/illustrations/v40-mega/v40-camping-tent-pine.svg"),
    ("thác nước", "/illustrations/v40-mega/v40-rainbow-waterfall.svg"),
    ("thác trắng", "/illustrations/v40-mega/v40-rainbow-waterfall.svg"),
    ("thác đổ", "/illustrations/v40-mega/v40-rainbow-waterfall.svg"),
    ("cầu vồng", "/illustrations/v40-mega/v40-rainbow-waterfall.svg"),
    ("chiếc võng", "/illustrations/v40-mega/v40-grandma-story-hammock.svg"),
    ("nằm võng", "/illustrations/v40-mega/v40-grandma-story-hammock.svg"),
    ("võng tre", "/illustrations/v40-mega/v40-grandma-story-hammock.svg"),
    ("trà đào", "/illustrations/items/tra-dao.svg"),
    ("quả đào", "/illustrations/items/qua-dao.svg"),
    ("cành đào", "/illustrations/v40-mega/v40-tet-peach-blossom.svg"),
    ("hoa đào", "/illustrations/v40-mega/v40-tet-peach-blossom.svg"),
    ("nụ đào", "/illustrations/v40-mega/v40-tet-peach-blossom.svg"),
    ("cánh đào", "/illustrations/v40-mega/v40-tet-peach-blossom.svg"),
    ("hoa lan", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg"),
    ("lan tím", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg"),
    ("giò lan", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg"),
    ("vườn lan", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg"),
    ("nhành lan", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg"),
    ("bướm trắng", "/illustrations/items/buom-trang.svg"),
    ("bướm vàng", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg"),
    ("đôi bướm", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg"),
    ("con bướm", "/illustrations/items/con-buom.svg"),
    ("bọ rùa", "/illustrations/items/bo-rua.svg"),
    ("bọ ngựa", "/illustrations/items/bo-canh.svg"),
    ("bọ cánh", "/illustrations/items/bo-canh.svg"),
    ("ong mật", "/illustrations/v40-mega/v40-honeybee-sunflower.svg"),
    ("ong vàng", "/illustrations/items/ong-vang.svg"),
    ("con ong", "/illustrations/items/con-ong.svg"),
    ("đàn ong", "/illustrations/v40-mega/v40-honeybee-sunflower.svg"),
    ("dế mèn", "/illustrations/items/de-men.svg"),
    ("ve sầu", "/illustrations/items/ve-sau.svg"),
    ("tiếng ve", "/illustrations/items/ve-sau.svg"),
    ("ve ngân", "/illustrations/items/ve-sau.svg"),
    ("đom đóm", "/illustrations/items/dom-dom.svg"),
    ("con nhện", "/illustrations/items/con-nhen.svg"),
    ("nhện giăng", "/illustrations/items/con-nhen.svg"),
    ("nhện nhỏ", "/illustrations/items/nhen-nho.svg"),
    ("châu chấu", "/illustrations/items/chau-chau.svg"),
    ("con kiến", "/illustrations/items/con-kien.svg"),
    ("đàn kiến", "/illustrations/items/con-kien.svg"),
    ("kiến tha", "/illustrations/items/con-kien.svg"),
    ("kiến nâu", "/illustrations/items/kien-nau.svg"),
    ("kiến vàng", "/illustrations/items/con-kien.svg"),
    ("bồ câu", "/illustrations/items/bo-cau.svg"),
    ("chào mào", "/illustrations/items/chao-mao.svg"),
    ("chim én", "/illustrations/items/chim-en.svg"),
    ("cánh én", "/illustrations/items/chim-en.svg"),
    ("đàn én", "/illustrations/items/chim-en.svg"),
    ("én mùa xuân", "/illustrations/items/chim-en.svg"),
    ("chim sâu", "/illustrations/items/chim-sau.svg"),
    ("chim sẻ", "/illustrations/items/chim-se.svg"),
    ("đàn sẻ", "/illustrations/items/chim-se.svg"),
    ("sẻ non", "/illustrations/items/chim-se.svg"),
    ("sẻ nâu", "/illustrations/items/chim-se.svg"),
    ("chim sáo", "/illustrations/items/chim-sao.svg"),
    ("sáo mỏ vàng", "/illustrations/items/chim-sao.svg"),
    ("chim công", "/illustrations/items/chim-cong.svg"),
    ("chim cút", "/illustrations/items/chim-cut.svg"),
    ("chim vẹt", "/illustrations/items/chim-vet.svg"),
    ("vẹt lông xanh", "/illustrations/items/chim-vet.svg"),
    ("chim khuyên", "/illustrations/items/chim-khuyen.svg"),
    ("chim non", "/illustrations/items/chim-non.svg"),
    ("tổ chim", "/illustrations/items/chim-non.svg"),
    ("hải âu", "/illustrations/items/hai-au.svg"),
    ("bồ nông", "/illustrations/items/hai-au.svg"),
    ("chim sếu", "/illustrations/v37-diverse/v37-tone-folk-stork.svg"),
    ("chim hạc", "/illustrations/v37-diverse/v37-tone-folk-stork.svg"),
    ("con cò", "/illustrations/v37-diverse/v37-tone-folk-stork.svg"),
    ("cánh cò", "/illustrations/v37-diverse/v37-tone-folk-stork.svg"),
    ("đàn cò", "/illustrations/v37-diverse/v37-tone-folk-stork.svg"),
    ("gà trống", "/illustrations/items/ga-trong.svg"),
    ("gà mái", "/illustrations/items/ga-mai.svg"),
    ("đàn gà", "/illustrations/items/con-ga.svg"),
    ("gà ấp", "/illustrations/items/trung-ga.svg"),
    ("trứng gà", "/illustrations/items/trung-ga.svg"),
    ("vỏ trứng", "/illustrations/items/trung-ga.svg"),
    ("tráng trứng", "/illustrations/items/trung-ga.svg"),
    ("vịt con", "/illustrations/items/vit-con.svg"),
    ("đàn vịt", "/illustrations/items/con-vit.svg"),
    ("con vịt", "/illustrations/items/con-vit.svg"),
    ("con ngỗng", "/illustrations/items/ngong-trang.svg"),
    ("ngỗng trắng", "/illustrations/items/ngong-trang.svg"),
    ("cá voi", "/illustrations/items/ca-voi.svg"),
    ("cá heo", "/illustrations/items/ca-heo.svg"),
    ("cá chép", "/illustrations/items/ca-chep.svg"),
    ("cá thu", "/illustrations/items/ca-thu.svg"),
    ("cá ngừ", "/illustrations/items/ca-ngu.svg"),
    ("cá chim", "/illustrations/items/ca-chim.svg"),
    ("cá vàng", "/illustrations/items/ca-vang.svg"),
    ("cá kho", "/illustrations/items/ca-kho.svg"),
    ("sao biển", "/illustrations/items/sao-bien.svg"),
    ("sứa biển", "/illustrations/items/sao-bien.svg"),
    ("ốc biển", "/illustrations/items/oc-bien.svg"),
    ("sò biển", "/illustrations/items/so-bien.svg"),
    ("vỏ sò", "/illustrations/v39-expanded/v39-seashell-beach.svg"),
    ("càng cua", "/illustrations/items/con-cua.svg"),
    ("con cua", "/illustrations/items/con-cua.svg"),
    ("con tôm", "/illustrations/items/con-tom.svg"),
    ("tôm tươi", "/illustrations/items/con-tom.svg"),
    ("tôm càng", "/illustrations/items/con-tom.svg"),
    ("tôm biển", "/illustrations/items/con-tom.svg"),
    ("heo đất", "/illustrations/v39-expanded/v39-clay-piggy-bank.svg"),
    ("ống heo", "/illustrations/v39-expanded/v39-clay-piggy-bank.svg"),
    ("con thỏ", "/illustrations/items/con-tho.svg"),
    ("chú thỏ", "/illustrations/items/con-tho.svg"),
    ("thỏ con", "/illustrations/items/con-tho.svg"),
    ("thỏ tai dài", "/illustrations/items/con-tho.svg"),
    ("con voi", "/illustrations/items/con-voi.svg"),
    ("chú voi", "/illustrations/items/con-voi.svg"),
    ("đàn voi", "/illustrations/items/con-voi.svg"),
    ("đôi ngà", "/illustrations/items/con-voi.svg"),
    ("con sóc", "/illustrations/items/con-soc.svg"),
    ("chú sóc", "/illustrations/items/con-soc.svg"),
    ("sóc bay", "/illustrations/items/con-soc.svg"),
    ("sóc chuyền", "/illustrations/items/con-soc.svg"),
    ("con hươu", "/illustrations/items/con-huou.svg"),
    ("hươu sao", "/illustrations/items/con-huou.svg"),
    ("con nai", "/illustrations/items/con-nai.svg"),
    ("chú nai", "/illustrations/items/con-nai.svg"),
    ("con khỉ", "/illustrations/items/con-khi.svg"),
    ("chú khỉ", "/illustrations/items/con-khi.svg"),
    ("khỉ leo", "/illustrations/items/con-khi.svg"),
    ("con ngựa", "/illustrations/items/con-ngua.svg"),
    ("đàn ngựa", "/illustrations/items/con-ngua.svg"),
    ("ngựa gỗ", "/illustrations/items/con-ngua.svg"),
    ("cưỡi ngựa", "/illustrations/items/con-ngua.svg"),
    ("con cừu", "/illustrations/items/con-cuu.svg"),
    ("cừu non", "/illustrations/items/con-cuu.svg"),
    ("con dê", "/illustrations/items/con-de.svg"),
    ("con bò", "/illustrations/items/con-bo.svg"),
    ("con trâu", "/illustrations/items/con-trau.svg"),
    ("đàn trâu", "/illustrations/items/con-trau.svg"),
    ("chăn trâu", "/illustrations/items/con-trau.svg"),
    ("chú nghé", "/illustrations/items/con-trau.svg"),
    ("nghé đồng", "/illustrations/v37-diverse/v37-trch-buffalo-field.svg"),
    ("con nhím", "/illustrations/items/con-nhim.svg"),
    ("con cáo", "/illustrations/items/con-cao.svg"),
    ("con dơi", "/illustrations/items/con-doi.svg"),
    ("con mèo", "/illustrations/items/con-meo.svg"),
    ("con chó", "/illustrations/items/con-cho.svg"),
    ("con rùa", "/illustrations/items/con-rua.svg"),
    ("phở bò", "/illustrations/items/bat-pho.svg"),
    ("bát phở", "/illustrations/items/bat-pho.svg"),
    ("hủ tiếu", "/illustrations/items/bat-pho.svg"),
    ("bún chả", "/illustrations/items/bun-cha.svg"),
    ("bún riêu", "/illustrations/items/bun-cha.svg"),
    ("bánh chưng", "/illustrations/items/banh-chung.svg"),
    ("bánh tét", "/illustrations/items/banh-chung.svg"),
    ("bánh giầy", "/illustrations/items/banh-giay.svg"),
    ("bánh mì", "/illustrations/items/banh-mi.svg"),
    ("bánh quy", "/illustrations/items/banh-quy.svg"),
    ("bánh ngọt", "/illustrations/items/banh-ngot.svg"),
    ("bánh bao", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg"),
    ("xửng bánh", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg"),
    ("tiệm bánh", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg"),
    ("quầy bánh", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg"),
    ("bánh hấp", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg"),
    ("bánh rán", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg"),
    ("xôi gấc", "/illustrations/items/xoi-gac.svg"),
    ("xôi nếp", "/illustrations/items/xoi-gac.svg"),
    ("xôi đậu", "/illustrations/items/xoi-dau.svg"),
    ("súp gà", "/illustrations/items/sup-ga.svg"),
    ("cháo ấm", "/illustrations/items/chao-am.svg"),
    ("cháo đậu", "/illustrations/items/chao-am.svg"),
    ("bát cơm", "/illustrations/items/bat-com.svg"),
    ("cơm trắng", "/illustrations/items/com-trang.svg"),
    ("cơm nắm", "/illustrations/items/com-trang.svg"),
    ("thịt kho", "/illustrations/items/thit-kho.svg"),
    ("nước cam", "/illustrations/items/nuoc-cam.svg"),
    ("ép cam", "/illustrations/items/nuoc-cam.svg"),
    ("nước chanh", "/illustrations/items/nuoc-chanh.svg"),
    ("nước dừa", "/illustrations/items/nuoc-dua.svg"),
    ("nước mía", "/illustrations/items/nuoc-mia.svg"),
    ("nước táo", "/illustrations/items/nuoc-tao.svg"),
    ("ép táo", "/illustrations/items/nuoc-tao.svg"),
    ("nước lọc", "/illustrations/items/nuoc-loc.svg"),
    ("sinh tố", "/illustrations/items/sinh-to.svg"),
    ("sữa chua", "/illustrations/items/sua-chua.svg"),
    ("sữa đậu", "/illustrations/items/sua-dau.svg"),
    ("sữa ấm", "/illustrations/items/sua-am.svg"),
    ("cốc sữa", "/illustrations/items/coc-sua.svg"),
    ("hộp sữa", "/illustrations/items/sua-tuoi.svg"),
    ("sữa bắp", "/illustrations/items/sua-tuoi.svg"),
    ("sữa hạt", "/illustrations/items/sua-tuoi.svg"),
    ("trà hoa", "/illustrations/items/tra-hoa.svg"),
    ("bình trà", "/illustrations/items/binh-tra.svg"),
    ("ấm trà", "/illustrations/items/binh-tra.svg"),
    ("rót trà", "/illustrations/items/binh-tra.svg"),
    ("dưa hấu", "/illustrations/items/dua-hau.svg"),
    ("dưa chuột", "/illustrations/items/dua-chuot.svg"),
    ("dưa leo", "/illustrations/items/dua-chuot.svg"),
    ("dưa gang", "/illustrations/items/dua-hau.svg"),
    ("quả dứa", "/illustrations/items/qua-dua.svg"),
    ("mứt dừa", "/illustrations/items/nuoc-dua.svg"),
    ("hàng dừa", "/illustrations/items/cay-xanh.svg"),
    ("quả bưởi", "/illustrations/items/qua-buoi.svg"),
    ("múi bưởi", "/illustrations/items/qua-buoi.svg"),
    ("bưởi năm roi", "/illustrations/items/qua-buoi.svg"),
    ("quả xoài", "/illustrations/items/qua-xoai.svg"),
    ("xoài cát", "/illustrations/items/qua-xoai.svg"),
    ("xoài chín", "/illustrations/items/qua-xoai.svg"),
    ("dĩa xoài", "/illustrations/items/qua-xoai.svg"),
    ("quả táo", "/illustrations/items/qua-tao.svg"),
    ("miếng táo", "/illustrations/items/qua-tao.svg"),
    ("táo chín", "/illustrations/items/qua-tao.svg"),
    ("quả cam", "/illustrations/items/qua-cam.svg"),
    ("cam sành", "/illustrations/items/qua-cam.svg"),
    ("quả chanh", "/illustrations/items/qua-chanh.svg"),
    ("trái chanh", "/illustrations/items/qua-chanh.svg"),
    ("quả chuối", "/illustrations/items/qua-chuoi.svg"),
    ("chuối chín", "/illustrations/items/qua-chuoi.svg"),
    ("chuối tiêu", "/illustrations/items/qua-chuoi.svg"),
    ("quả nho", "/illustrations/items/qua-nho.svg"),
    ("trái nho", "/illustrations/items/qua-nho.svg"),
    ("nho xanh", "/illustrations/items/qua-nho.svg"),
    ("quả ổi", "/illustrations/items/qua-oi.svg"),
    ("trái ổi", "/illustrations/items/qua-oi.svg"),
    ("quả lê", "/illustrations/items/qua-le.svg"),
    ("trái lê", "/illustrations/items/qua-le.svg"),
    ("quả mận", "/illustrations/items/qua-man.svg"),
    ("trái mận", "/illustrations/items/qua-man.svg"),
    ("quả mít", "/illustrations/items/qua-mit.svg"),
    ("trái mít", "/illustrations/items/qua-mit.svg"),
    ("hột mít", "/illustrations/items/qua-mit.svg"),
    ("mít mật", "/illustrations/items/qua-mit.svg"),
    ("quả na", "/illustrations/items/qua-na.svg"),
    ("na mở mắt", "/illustrations/items/qua-na.svg"),
    ("quả hồng", "/illustrations/items/qua-hong.svg"),
    ("quả quýt", "/illustrations/items/qua-quyt.svg"),
    ("quả quất", "/illustrations/items/cay-quat.svg"),
    ("cây quất", "/illustrations/items/cay-quat.svg"),
    ("quả khế", "/illustrations/v39-expanded/v39-starfruit-tree.svg"),
    ("quả sung", "/illustrations/items/qua-sung.svg"),
    ("đu đủ", "/illustrations/items/du-du.svg"),
    ("quả nhãn", "/illustrations/v39-expanded/v39-market-fruit-basket.svg"),
    ("chùm nhãn", "/illustrations/v39-expanded/v39-market-fruit-basket.svg"),
    ("rổ rau", "/illustrations/v40-mega/v40-vegetable-basket-harvest.svg"),
    ("cà rốt", "/illustrations/items/ca-rot.svg"),
    ("cà chua", "/illustrations/items/ca-chua.svg"),
    ("bắp cải", "/illustrations/items/bap-cai.svg"),
    ("bông cải", "/illustrations/items/bong-cai-xanh.svg"),
    ("súp lơ", "/illustrations/items/bong-cai-xanh.svg"),
    ("rau muống", "/illustrations/items/rau-muong.svg"),
    ("rau ngót", "/illustrations/items/rau-ngot.svg"),
    ("rau cải", "/illustrations/items/rau-cai.svg"),
    ("cải ngọt", "/illustrations/items/rau-cai.svg"),
    ("cải xanh", "/illustrations/items/rau-cai.svg"),
    ("củ cải", "/illustrations/items/cu-cai.svg"),
    ("su hào", "/illustrations/items/su-hao.svg"),
    ("bí đỏ", "/illustrations/items/bi-do.svg"),
    ("bí ngô", "/illustrations/items/bi-do.svg"),
    ("bí xanh", "/illustrations/items/bi-xanh.svg"),
    ("giàn mướp", "/illustrations/items/muop-huong.svg"),
    ("dàn mướp", "/illustrations/items/muop-huong.svg"),
    ("khoai lang", "/illustrations/items/khoai-lang.svg"),
    ("khoai lát", "/illustrations/items/khoai-lang.svg"),
    ("củ khoai", "/illustrations/items/khoai-lang.svg"),
    ("khoai môn", "/illustrations/items/khoai-tay.svg"),
    ("khoai sọ", "/illustrations/items/khoai-tay.svg"),
    ("bắp ngô", "/illustrations/items/bap-ngo.svg"),
    ("nương ngô", "/illustrations/items/bap-ngo.svg"),
    ("rẫy bắp", "/illustrations/items/bap-ngo.svg"),
    ("râu ngô", "/illustrations/items/bap-ngo.svg"),
    ("củ tỏi", "/illustrations/items/cu-toi.svg"),
    ("củ hành", "/illustrations/items/cu-hanh.svg"),
    ("hành lá", "/illustrations/items/cu-hanh.svg"),
    ("củ lạc", "/illustrations/ln-v1/ln-cu-lac.svg"),
    ("kẹo lạc", "/illustrations/ln-v1/ln-cu-lac.svg"),
    ("hạt đậu", "/illustrations/items/hat-dau.svg"),
    ("đỗ xanh", "/illustrations/items/hat-dau.svg"),
    ("củ nghệ", "/illustrations/v37-diverse/v37-ng-corn-turmeric.svg"),
    ("hoa sen", "/illustrations/items/hoa-sen.svg"),
    ("đầm sen", "/illustrations/items/hoa-sen.svg"),
    ("hồ sen", "/illustrations/items/hoa-sen.svg"),
    ("ao sen", "/illustrations/items/hoa-sen.svg"),
    ("lá sen", "/illustrations/v40-mega/v40-dragonfly-lotus-leaf.svg"),
    ("hoa cúc", "/illustrations/items/hoa-cuc.svg"),
    ("cúc vàng", "/illustrations/items/hoa-cuc.svg"),
    ("hoa hồng", "/illustrations/items/hoa-hong.svg"),
    ("bông hồng", "/illustrations/items/hoa-hong.svg"),
    ("hoa mai", "/illustrations/items/hoa-mai.svg"),
    ("lá bàng", "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg"),
    ("cây bàng", "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg"),
    ("gốc bàng", "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg"),
    ("tán bàng", "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg"),
    ("lá vàng", "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg"),
    ("thư viện", "/illustrations/v40-mega/v40-library-globe-books.svg"),
    ("bút chì", "/illustrations/items/but-chi.svg"),
    ("bút mực", "/illustrations/items/but-muc.svg"),
    ("viết máy", "/illustrations/items/but-muc.svg"),
    ("bút màu", "/illustrations/items/but-mau.svg"),
    ("hộp màu", "/illustrations/items/but-mau.svg"),
    ("chì màu", "/illustrations/items/but-mau.svg"),
    ("màu nước", "/illustrations/items/mau-nuoc.svg"),
    ("thước kẻ", "/illustrations/items/thuoc-ke.svg"),
    ("cây thước", "/illustrations/items/thuoc-ke.svg"),
    ("thước gỗ", "/illustrations/items/thuoc-ke.svg"),
    ("cục tẩy", "/illustrations/items/cuc-tay.svg"),
    ("cục gôm", "/illustrations/items/cuc-tay.svg"),
    ("tẩy trắng", "/illustrations/items/cuc-tay.svg"),
    ("cặp sách", "/illustrations/items/cap-sach.svg"),
    ("chiếc cặp", "/illustrations/items/cap-sach.svg"),
    ("quyển vở", "/illustrations/items/quyen-vo.svg"),
    ("trang vở", "/illustrations/items/quyen-vo.svg"),
    ("vở tập viết", "/illustrations/items/quyen-vo.svg"),
    ("quyển sách", "/illustrations/items/quyen-sach.svg"),
    ("tủ sách", "/illustrations/v40-mega/v40-library-globe-books.svg"),
    ("kệ sách", "/illustrations/v40-mega/v40-library-globe-books.svg"),
    ("chồng sách", "/illustrations/v40-mega/v40-library-globe-books.svg"),
    ("đọc sách", "/illustrations/items/quyen-sach.svg"),
    ("bảng đen", "/illustrations/items/bang-den.svg"),
    ("bảng phấn", "/illustrations/items/bang-den.svg"),
    ("bảng lớp", "/illustrations/items/bang-den.svg"),
    ("lau bảng", "/illustrations/items/bang-den.svg"),
    ("hồ dán", "/illustrations/items/ho-dan.svg"),
    ("lưỡi kéo", "/illustrations/items/keo-thu.svg"),
    ("kéo nhỏ", "/illustrations/items/keo-thu.svg"),
    ("cắt kéo", "/illustrations/items/keo-thu.svg"),
    ("cắt giấy", "/illustrations/items/keo-thu.svg"),
    ("sân bóng", "/illustrations/v40-mega/v40-soccer-playground.svg"),
    ("khung thành", "/illustrations/v40-mega/v40-soccer-playground.svg"),
    ("đá bóng", "/illustrations/v40-mega/v40-soccer-playground.svg"),
    ("sút bóng", "/illustrations/v40-mega/v40-soccer-playground.svg"),
    ("truyền bóng", "/illustrations/v40-mega/v40-soccer-playground.svg"),
    ("bóng bay", "/illustrations/items/bong-bay.svg"),
    ("quả bóng", "/illustrations/items/qua-bong.svg"),
    ("banh da", "/illustrations/items/qua-bong.svg"),
    ("cầu trượt", "/illustrations/items/cau-truot.svg"),
    ("xích đu", "/illustrations/items/xich-du.svg"),
    ("bập bênh", "/illustrations/items/bap-benh.svg"),
    ("chong chóng", "/illustrations/items/chong-chong.svg"),
    ("cánh diều", "/illustrations/items/canh-dieu.svg"),
    ("diều sáo", "/illustrations/v39-expanded/v39-village-kite.svg"),
    ("diều giấy", "/illustrations/v39-expanded/v39-village-kite.svg"),
    ("búp bê", "/illustrations/items/bup-be.svg"),
    ("con quay", "/illustrations/items/con-quay.svg"),
    ("nhảy dây", "/illustrations/items/day-nhay.svg"),
    ("dây nhảy", "/illustrations/items/day-nhay.svg"),
    ("ghép hình", "/illustrations/items/xep-hinh.svg"),
    ("tiếng sáo", "/illustrations/v39-expanded/v39-bamboo-flute.svg"),
    ("thổi sáo", "/illustrations/v39-expanded/v39-bamboo-flute.svg"),
    ("xe buýt", "/illustrations/items/xe-buyt.svg"),
    ("trạm xe", "/illustrations/items/tram-xe-buyt.svg"),
    ("xe đạp", "/illustrations/items/xe-dap.svg"),
    ("đạp xe", "/illustrations/items/xe-dap.svg"),
    ("xe máy", "/illustrations/items/xe-may.svg"),
    ("xe tải", "/illustrations/items/xe-tai.svg"),
    ("ô tô", "/illustrations/items/o-to.svg"),
    ("máy bay", "/illustrations/items/may-bay.svg"),
    ("sân bay", "/illustrations/items/san-bay.svg"),
    ("nhà ga", "/illustrations/items/nha-ga.svg"),
    ("bến ga", "/illustrations/items/nha-ga.svg"),
    ("bến cảng", "/illustrations/items/ben-cang.svg"),
    ("hải cảng", "/illustrations/items/ben-cang.svg"),
    ("ca nô", "/illustrations/items/ca-no.svg"),
    ("đồng hồ", "/illustrations/items/dong-ho.svg"),
    ("đèn lồng", "/illustrations/items/den-long.svg"),
    ("rước đèn", "/illustrations/items/ruoc-den.svg"),
    ("đèn bàn", "/illustrations/items/den-ban.svg"),
    ("bóng đèn", "/illustrations/items/bong-den.svg"),
    ("đèn chuyển xanh", "/illustrations/v39-expanded/v39-crosswalk-traffic-light.svg"),
    ("qua đường", "/illustrations/v39-expanded/v39-crosswalk-traffic-light.svg"),
    ("bác sĩ", "/illustrations/items/bac-si.svg"),
    ("y tá", "/illustrations/items/bac-si.svg"),
    ("nông dân", "/illustrations/ln-v1/ln-bac-nong.svg"),
    ("gặt lúa", "/illustrations/v37-diverse/v37-ln-rice-harvest.svg"),
    ("đập lúa", "/illustrations/v37-diverse/v37-ln-rice-harvest.svg"),
    ("ruộng lúa", "/illustrations/items/canh-dong.svg"),
    ("nương lúa", "/illustrations/items/canh-dong.svg"),
    ("mũ bảo hiểm", "/illustrations/items/chiec-mu.svg"),
    ("nón bảo hiểm", "/illustrations/items/chiec-mu.svg"),
    ("mũ rộng vành", "/illustrations/items/mu-rong.svg"),
    ("nón lá", "/illustrations/v39-expanded/v39-woven-conical-hat.svg"),
    ("mũ len", "/illustrations/items/mu-len.svg"),
    ("khăn quàng", "/illustrations/items/khan-quang.svg"),
    ("quàng khăn", "/illustrations/items/khan-quang.svg"),
    ("khăn len", "/illustrations/items/khan-quang.svg"),
    ("áo dài", "/illustrations/items/ao-dai.svg"),
    ("áo khoác", "/illustrations/items/ao-khoac.svg"),
    ("áo mưa", "/illustrations/items/ao-mua.svg"),
    ("áo len", "/illustrations/items/ao-len.svg"),
    ("áo bông", "/illustrations/items/ao-bong.svg"),
    ("đôi giày", "/illustrations/items/doi-giay.svg"),
    ("giày thể thao", "/illustrations/items/doi-giay.svg"),
    ("đôi dép", "/illustrations/items/doi-dep.svg"),
    ("đôi tất", "/illustrations/items/doi-tat.svg"),
    ("tất len", "/illustrations/items/doi-tat.svg"),
    ("găng tay", "/illustrations/items/gang-tay.svg"),
    ("váy hoa", "/illustrations/items/vay-hoa.svg"),
    ("hàm răng", "/illustrations/items/ham-rang.svg"),
    ("chải răng", "/illustrations/items/ham-rang.svg"),
    ("đánh răng", "/illustrations/items/ham-rang.svg"),
    ("đôi mắt", "/illustrations/items/doi-mat.svg"),
    ("ánh mắt", "/illustrations/items/doi-mat.svg"),
    ("chớp mắt", "/illustrations/items/doi-mat.svg"),
    ("đôi tai", "/illustrations/items/doi-tai.svg"),
    ("mái tóc", "/illustrations/items/mai-toc.svg"),
    ("kẹp tóc", "/illustrations/items/mai-toc.svg"),
    ("chải đầu", "/illustrations/items/mai-toc.svg"),
    ("chiếc lược", "/illustrations/items/mai-toc.svg"),
    ("đôi môi", "/illustrations/items/doi-moi.svg"),
    ("vầng trán", "/illustrations/items/vang-tran.svg"),
    ("trán cao", "/illustrations/items/vang-tran.svg"),
    ("bàn tay", "/illustrations/items/ban-tay.svg"),
    ("ngón tay", "/illustrations/items/ngon-tay.svg"),
    ("rửa tay", "/illustrations/items/ban-tay.svg"),
    ("hai tay", "/illustrations/items/ban-tay.svg"),
    ("bàn chân", "/illustrations/items/ban-chan.svg"),
    ("ngón chân", "/illustrations/items/ngon-chan.svg"),
    ("đôi chân", "/illustrations/items/ban-chan.svg"),
    ("gót chân", "/illustrations/items/ban-chan.svg"),
    ("mỏi chân", "/illustrations/items/ban-chan.svg"),
    ("nụ cười", "/illustrations/items/nu-cuoi.svg"),
    ("mỉm cười", "/illustrations/items/nu-cuoi.svg"),
    ("đôi đũa", "/illustrations/items/doi-dua.svg"),
    ("cái thớt", "/illustrations/items/cai-thot.svg"),
    ("thớt gỗ", "/illustrations/items/cai-thot.svg"),
    ("phích nước", "/illustrations/items/phich-nuoc.svg"),
    ("tủ lạnh", "/illustrations/items/tu-lanh.svg"),
    ("bếp điện", "/illustrations/items/bep-dien.svg"),
    ("cái muôi", "/illustrations/items/cai-muoi.svg"),
    ("muôi múc", "/illustrations/items/cai-muoi.svg"),
    ("cái chảo", "/illustrations/items/cai-chao.svg"),
    ("chảo chống dính", "/illustrations/items/cai-chao.svg"),
    ("cái nồi", "/illustrations/items/cai-noi.svg"),
    ("vung nồi", "/illustrations/items/cai-noi.svg"),
    ("nắp nồi", "/illustrations/items/cai-noi.svg"),
    ("chiếc nồi", "/illustrations/items/cai-noi.svg"),
    ("ấm nước", "/illustrations/items/cai-am.svg"),
    ("ấm đun", "/illustrations/items/cai-am.svg"),
    ("cái ấm", "/illustrations/items/cai-am.svg"),
    ("bát canh", "/illustrations/items/canh-rau.svg"),
    ("cái bát", "/illustrations/items/cai-bat.svg"),
    ("chồng bát", "/illustrations/items/cai-bat.svg"),
    ("cái đĩa", "/illustrations/items/cai-dia.svg"),
    ("cái thìa", "/illustrations/items/cai-thia.svg"),
    ("muỗng gỗ", "/illustrations/items/cai-thia.svg"),
    ("cái rá", "/illustrations/items/cai-ra.svg"),
    ("rá tre", "/illustrations/items/cai-ra.svg"),
    ("rổ tre", "/illustrations/items/cai-ro.svg"),
    ("rổ cam", "/illustrations/items/cai-ro.svg"),
    ("cửa sổ", "/illustrations/items/cua-so.svg"),
    ("cửa chính", "/illustrations/items/cua-chinh.svg"),
    ("cánh cửa", "/illustrations/items/cua-chinh.svg"),
    ("mái ngói", "/illustrations/items/mai-ngoi.svg"),
    ("chiếc gối", "/illustrations/items/cai-goi.svg"),
    ("cái gối", "/illustrations/items/cai-goi.svg"),
    ("chăn ấm", "/illustrations/items/chan-am.svg"),
    ("chăn bông", "/illustrations/items/chan-am.svg"),
    ("cái giường", "/illustrations/items/cai-giuong.svg"),
    ("giường tre", "/illustrations/items/cai-giuong.svg"),
    ("phòng ngủ", "/illustrations/items/phong-ngu.svg"),
    ("phòng khách", "/illustrations/items/phong-khach.svg"),
    ("tủ gỗ", "/illustrations/items/cai-tu.svg"),
    ("cái tủ", "/illustrations/items/cai-tu.svg"),
    ("mặt trời", "/illustrations/items/mat-troi.svg"),
    ("vầng trăng", "/illustrations/items/mat-trang.svg"),
    ("trăng sáng", "/illustrations/items/mat-trang.svg"),
    ("trăng khuyết", "/illustrations/v40-mega/v40-telescope-starry-sky.svg"),
    ("đêm rằm", "/illustrations/items/dem-ram.svg"),
    ("ngôi sao", "/illustrations/items/ngoi-sao.svg"),
    ("ánh sao", "/illustrations/v40-mega/v40-telescope-starry-sky.svg"),
    ("mây trắng", "/illustrations/items/may-trang.svg"),
    ("dải mây", "/illustrations/items/dam-may.svg"),
    ("mưa rào", "/illustrations/items/mua-rao.svg"),
    ("mưa xuân", "/illustrations/items/hat-mua.svg"),
    ("sương mai", "/illustrations/items/suong-mai.svg"),
    ("sương mù", "/illustrations/items/suong-som.svg"),
    ("hình tròn", "/illustrations/items/hinh-tron.svg"),
    ("khối cầu", "/illustrations/items/khoi-cau.svg"),
    ("hình vuông", "/illustrations/items/hinh-vuong.svg"),
    ("ô vuông", "/illustrations/items/o-vuong.svg"),
    ("góc vuông", "/illustrations/items/goc-vuong.svg"),
    ("khối vuông", "/illustrations/items/khoi-vuong.svg"),
    ("hộp vuông", "/illustrations/items/hop-vuong.svg"),
    ("khối hộp", "/illustrations/items/hop-vuong.svg"),
    ("tam giác", "/illustrations/items/tam-giac.svg"),
    ("hình sao", "/illustrations/items/hinh-sao.svg"),
    ("khối trụ", "/illustrations/items/khoi-tru.svg"),
    ("viên bi", "/illustrations/items/vien-bi.svg"),
    ("cột cờ", "/illustrations/items/cot-co.svg"),
    ("treo cờ", "/illustrations/items/cot-co.svg"),
    ("cờ tươi", "/illustrations/items/cot-co.svg"),
    ("múa lân", "/illustrations/items/mua-lan.svg"),
    ("câu đối", "/illustrations/items/cau-doi.svg"),
    ("chợ hoa", "/illustrations/items/cho-xuan.svg"),
    ("chợ xuân", "/illustrations/items/cho-xuan.svg"),
    ("quyển truyện", "/illustrations/items/quyen-sach.svg"),
    ("đọc báo", "/illustrations/items/quyen-sach.svg"),
    ("mở rèm", "/illustrations/items/rem-cua.svg"),
    ("hạc giấy", "/illustrations/items/giay-ve.svg"),
    ("chiếc hạc", "/illustrations/items/giay-ve.svg"),
    ("đi ngủ", "/illustrations/items/phong-ngu.svg"),
    ("bà ru cháu", "/illustrations/v40-mega/v40-grandma-story-hammock.svg"),
    ("bà nội kể chuyện", "/illustrations/v40-mega/v40-grandma-story-hammock.svg"),
    ("tủ đầu giường", "/illustrations/items/cai-giuong.svg"),
    ("cúc áo", "/illustrations/items/ao-so-mi.svg"),
    ("khâu chiếc áo", "/illustrations/items/ao-so-mi.svg"),
    ("may áo", "/illustrations/items/ao-so-mi.svg"),
    ("quần vải", "/illustrations/items/quan-dai.svg"),
    ("quạt tre", "/illustrations/items/cay-quat.svg"),
    ("lau bàn", "/illustrations/items/cai-ban.svg"),
    ("mang bát", "/illustrations/items/cai-bat.svg"),
    ("hửng nắng", "/illustrations/items/troi-nang.svg"),
    ("nắng vàng", "/illustrations/items/troi-nang.svg"),
    ("nắng xuân", "/illustrations/items/nang-am.svg"),
    ("nắng đầu hạ", "/illustrations/items/troi-nang.svg"),
    ("sáng chủ nhật", "/illustrations/items/buoi-sang.svg"),
    ("buổi trưa hè", "/illustrations/items/troi-nang.svg"),
    ("hái hoa", "/illustrations/items/bong-hoa.svg"),
    ("cắm hoa", "/illustrations/items/bong-hoa.svg"),
    ("cánh sen", "/illustrations/items/hoa-sen.svg"),
    ("ngôi trường", "/illustrations/items/truong-hoc.svg"),
    ("mái trường", "/illustrations/items/truong-hoc.svg"),
    ("chào cờ", "/illustrations/items/truong-hoc.svg"),
    ("phát biểu", "/illustrations/items/lop-hoc.svg"),
    ("giảng bài", "/illustrations/items/lop-hoc.svg"),
    ("xếp hàng", "/illustrations/items/lop-hoc.svg"),
    ("dạy nhạc", "/illustrations/items/phong-nhac.svg"),
    ("dạy đàn", "/illustrations/v40-mega/v40-dan-bau-bamboo.svg"),
    ("cầu tre", "/illustrations/v39-expanded/v39-wooden-bridge-canal.svg"),
    ("làm bánh", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg"),
    ("thủy thủ", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg"),
    ("bến phà", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg"),
    ("tưới chậu cây", "/illustrations/v39-expanded/v39-garden-watering-can.svg"),
    ("tưới cây", "/illustrations/v39-expanded/v39-garden-watering-can.svg"),
    ("tưới vườn", "/illustrations/v39-expanded/v39-garden-watering-can.svg"),
    ("tưới nước", "/illustrations/v39-expanded/v39-garden-watering-can.svg"),
    ("trồng cây", "/illustrations/v39-expanded/v39-garden-watering-can.svg"),
    ("tuần lễ", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg"),
    ("mười hai tháng", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg"),
    ("từng phút", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg"),
    ("đi sát lề", "/illustrations/v39-expanded/v39-crosswalk-traffic-light.svg"),
    ("cài dây đai", "/illustrations/items/o-to.svg"),
    ("xe ba bánh", "/illustrations/items/xe-dap.svg"),
    ("đi bơi", "/illustrations/items/bai-bien.svg"),
    ("cát vàng", "/illustrations/items/bai-bien.svg"),
    ("bờ hồ", "/illustrations/items/ho-nuoc.svg"),
    ("bờ ao", "/illustrations/items/ho-nuoc.svg"),
    ("cất kéo", "/illustrations/items/keo-thu.svg"),
    ("uống nước", "/illustrations/items/coc-nuoc.svg"),
    ("ổ điện", "/illustrations/items/bep-dien.svg"),
    ("cánh rừng", "/illustrations/items/khu-rung.svg"),
    ("bãi cỏ", "/illustrations/items/tham-co.svg"),
    ("lộc biếc", "/illustrations/items/loc-xuan.svg"),
    ("cổng gỗ", "/illustrations/items/cua-chinh.svg"),
    ("nhường ghế", "/illustrations/items/cai-ghe.svg"),
    ("mây ngũ sắc", "/illustrations/items/cau-vong.svg"),
    ("gió đồng", "/illustrations/items/canh-dong.svg"),
    # --- Single-word concrete fallback entities ---
    ("thỏ", "/illustrations/items/con-tho.svg"),
    ("voi", "/illustrations/items/con-voi.svg"),
    ("sóc", "/illustrations/items/con-soc.svg"),
    ("hươu", "/illustrations/items/con-huou.svg"),
    ("nai", "/illustrations/items/con-nai.svg"),
    ("khỉ", "/illustrations/items/con-khi.svg"),
    ("ngựa", "/illustrations/items/con-ngua.svg"),
    ("cừu", "/illustrations/items/con-cuu.svg"),
    ("trâu", "/illustrations/items/con-trau.svg"),
    ("nhím", "/illustrations/items/con-nhim.svg"),
    ("vịt", "/illustrations/items/con-vit.svg"),
    ("gà", "/illustrations/items/con-ga.svg"),
    ("bướm", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg"),
    ("ong", "/illustrations/v40-mega/v40-honeybee-sunflower.svg"),
    ("dế", "/illustrations/items/de-men.svg"),
    ("kiến", "/illustrations/items/con-kien.svg"),
    ("tôm", "/illustrations/items/con-tom.svg"),
    ("cua", "/illustrations/items/con-cua.svg"),
    ("cá", "/illustrations/items/ca-chep.svg"),
    ("táo", "/illustrations/items/qua-tao.svg"),
    ("xoài", "/illustrations/items/qua-xoai.svg"),
    ("bưởi", "/illustrations/items/qua-buoi.svg"),
    ("chuối", "/illustrations/items/qua-chuoi.svg"),
    ("ổi", "/illustrations/items/qua-oi.svg"),
    ("nho", "/illustrations/items/qua-nho.svg"),
    ("mít", "/illustrations/items/qua-mit.svg"),
    ("quýt", "/illustrations/items/qua-quyt.svg"),
    ("gốm", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg"),
    ("võng", "/illustrations/v40-mega/v40-grandma-story-hammock.svg"),
    ("lều", "/illustrations/v40-mega/v40-camping-tent-pine.svg"),
    ("thuyền", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg"),
    ("xuồng", "/illustrations/items/thuyen-buom.svg"),
    ("suối", "/illustrations/items/con-suoi.svg"),
    ("sông", "/illustrations/items/dong-song.svg"),
    ("núi", "/illustrations/items/ngon-nui.svg"),
)

_ITEMS_SVG_LOOKUP: dict[str, str] | None = None


def _get_items_svg_lookup() -> dict[str, str]:
    global _ITEMS_SVG_LOOKUP
    if _ITEMS_SVG_LOOKUP is None:
        _ITEMS_SVG_LOOKUP = {
            p.stem: f"/illustrations/items/{p.name}"
            for p in (PUBLIC_DIR / "illustrations" / "items").glob("*.svg")
        }
    return _ITEMS_SVG_LOOKUP


def resolve_semantic_svg(text: str, topic: str, index_seed: int) -> str:
    """4-tier Entity-Keyword Priority SVG Matcher checking disk existence before topic fallback."""
    norm = unicodedata.normalize("NFC", text.strip().lower())
    items_map = _get_items_svg_lookup()

    # Tier 1: Exact whole-phrase slug match in /illustrations/items/*.svg
    whole_slug = slugify_vi(norm)
    if whole_slug in items_map and (PUBLIC_DIR / items_map[whole_slug].lstrip("/")).is_file():
        return items_map[whole_slug]

    # Tier 2: Longest-phrase-first Entity Keyword Priority Table
    padded = f" {norm} "
    for kw, rel_svg in ENTITY_SVG_PRIORITY_RULES:
        if f" {kw} " in padded and (PUBLIC_DIR / rel_svg.lstrip("/")).is_file():
            return rel_svg

    # Tier 3: Contiguous 3-word and 2-word n-gram slug lookup in /illustrations/items/*.svg
    tokens = norm.split()
    for n in (3, 2):
        if len(tokens) >= n:
            for i in range(len(tokens) - n + 1):
                ng_slug = slugify_vi(" ".join(tokens[i : i + n]))
                if ng_slug in items_map and ng_slug not in {
                    "xe-do", "chim-thien", "chim-go", "keo-thu", "mu-rong", "ao-so", "mam-ngu", "chao-am"
                }:
                    cand = items_map[ng_slug]
                    if (PUBLIC_DIR / cand.lstrip("/")).is_file():
                        return cand

    # Tier 4: Topic pool fallback
    return pick_topic_svg(topic, index_seed)


def compute_unit_and_age_bands(stage: str, target_text: str) -> tuple[str, list[str]]:
    wc = len(target_text.split())
    if wc <= 2:
        unit = "WORD"
    elif wc == 3:
        unit = "SENTENCE" if stage == STAGE_5 else "PHRASE"
    else:
        unit = "SENTENCE"
    can_46 = (
        (unit == "WORD" and 1 <= wc <= 2)
        or (unit == "PHRASE" and 2 <= wc <= 3)
        or (unit == "SENTENCE" and 2 <= wc <= 5)
    )
    return unit, (["4-6", "7-8"] if can_46 else ["7-8"])


# ============================================================================
# 3. 170 Dual-Dialect North-South Items (40 S1 + 34 S2 + 46 S3 + 35 S4 + 15 S5)
# ============================================================================
def build_dual_dialect_170() -> list[dict[str, Any]]:
    # Tuple: (target, stage, topic, img, accepted_or_None, dialogue_or_None, pair_override_or_None)
    raw: list[tuple[str, str, str, str | None, list[str] | None, str | None, str | None]] = [
        # --- 40 STAGE_1_ARTICULATION (1-2 syllables) ---
        ("rặng biển", STAGE_1, "cá và biển", "/illustrations/v40-mega/v40-coral-reef-turtle.svg", None, None, "r/d/gi"),
        ("hải đăng", STAGE_1, "cá và biển", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg", None, None, "hỏi/ngã"),
        ("làng gốm", STAGE_1, "nghề nghiệp", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg", None, None, "l/n"),
        ("đàn bầu", STAGE_1, "đồ chơi", "/illustrations/v40-mega/v40-dan-bau-bamboo.svg", None, None, "n/ng"),
        ("trăng non", STAGE_1, "thời gian", "/illustrations/v40-mega/v40-telescope-starry-sky.svg", None, None, "tr/ch"),
        ("lều bạt", STAGE_1, "thiên nhiên", "/illustrations/v40-mega/v40-camping-tent-pine.svg", None, None, "t/c"),
        ("rừng trúc", STAGE_1, "thiên nhiên", "/illustrations/v40-mega/v40-dan-bau-bamboo.svg", None, None, "r/d/gi"),
        ("bánh hấp", STAGE_1, "thức ăn", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg", None, None, "m/p"),
        ("quả cầu", STAGE_1, "đồ dùng học tập", "/illustrations/v40-mega/v40-library-globe-books.svg", None, None, "c/k/q"),
        ("khung thành", STAGE_1, "hành động", "/illustrations/v40-mega/v40-soccer-playground.svg", None, None, "n/ng"),
        ("lá bàng", STAGE_1, "mùa và lễ Tết", "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg", None, None, "l/n"),
        ("hướng dương", STAGE_1, "thiên nhiên", "/illustrations/v40-mega/v40-honeybee-sunflower.svg", None, None, "r/d/gi"),
        ("đầm lầy", STAGE_1, "thiên nhiên", "/illustrations/v40-mega/v40-dragonfly-lotus-leaf.svg", None, None, "m/p"),
        ("thác đổ", STAGE_1, "thiên nhiên", "/illustrations/v40-mega/v40-rainbow-waterfall.svg", None, None, "t/c"),
        ("võng tre", STAGE_1, "nhà cửa", "/illustrations/v40-mega/v40-grandma-story-hammock.svg", None, None, "hỏi/ngã"),
        ("nụ đào", STAGE_1, "mùa và lễ Tết", "/illustrations/v40-mega/v40-tet-peach-blossom.svg", None, None, "l/n"),
        ("lan tím", STAGE_1, "màu sắc", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg", None, None, "m/p"),
        ("đỉnh đèo", STAGE_1, "vị trí và phương hướng", "/illustrations/v40-mega/v40-train-mountain-pass.svg", None, None, "hỏi/ngã"),
        ("ống nghe", STAGE_1, "nghề nghiệp", "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg", None, None, "ng/ngh"),
        ("thang cứu", STAGE_1, "an toàn", "/illustrations/v40-mega/v40-fire-truck-rescue.svg", None, None, "c/k/q"),
        ("củ dền", STAGE_1, "rau củ", "/illustrations/v40-mega/v40-vegetable-basket-harvest.svg", None, None, "r/d/gi"),
        ("súp lơ", STAGE_1, "rau củ", "/illustrations/v40-mega/v40-vegetable-basket-harvest.svg", None, None, "s/x"),
        ("trái ổi", STAGE_1, "trái cây", "/illustrations/items/qua-oi.svg", ["trái ổi", "quả ổi"], None, "tr/ch"),
        ("trái mít", STAGE_1, "trái cây", "/illustrations/items/qua-mit.svg", ["trái mít", "quả mít"], None, "t/c"),
        ("chim sếu", STAGE_1, "chim", "/illustrations/v37-diverse/v37-tone-folk-stork.svg", None, None, "s/x"),
        ("chim công", STAGE_1, "chim", "/illustrations/items/chim-cong.svg", None, None, "tr/ch"),
        ("ve ngân", STAGE_1, "côn trùng", "/illustrations/items/ve-sau.svg", None, None, "ng/ngh"),
        ("kiến vàng", STAGE_1, "côn trùng", "/illustrations/items/con-kien.svg", None, None, "c/k/q"),
        ("cá thu", STAGE_1, "cá và biển", "/illustrations/items/ca-thu.svg", None, None, "c/k/q"),
        ("nước chanh", STAGE_1, "đồ uống", "/illustrations/items/nuoc-chanh.svg", None, None, "t/c"),
        ("sữa bắp", STAGE_1, "đồ uống", "/illustrations/items/sua-tuoi.svg", ["sữa bắp", "sữa ngô"], None, "m/p"),
        ("khối hộp", STAGE_1, "hình khối", "/illustrations/items/hop-vuong.svg", None, None, "m/p"),
        ("bốn chục", STAGE_1, "số đếm", "/illustrations/items/bang-cuu-chuong.svg", None, None, "t/c"),
        ("dì út", STAGE_1, "gia đình", "/illustrations/items/gia-dinh.svg", None, None, "r/d/gi"),
        ("cổ tay", STAGE_1, "cơ thể", "/illustrations/items/ban-tay.svg", None, None, "hỏi/ngã"),
        ("nón vải", STAGE_1, "quần áo", "/illustrations/items/chiec-mu.svg", ["nón vải", "mũ vải"], None, "l/n"),
        ("xích lô", STAGE_1, "phương tiện", "/illustrations/items/xe-dap.svg", None, None, "s/x"),
        ("gió bấc", STAGE_1, "thời tiết", "/illustrations/items/gio-mat.svg", None, None, "t/c"),
        ("hào hứng", STAGE_1, "cảm xúc", "/illustrations/items/vui-ve.svg", None, None, "n/ng"),
        ("lời thưa", STAGE_1, "chào hỏi và lễ phép", "/illustrations/items/xin-vui-long.svg", None, None, "l/n"),

        # --- 34 STAGE_2_SYLLABLE_TONE (2 syllables) ---
        ("trái mận", STAGE_2, "trái cây", "/illustrations/items/qua-man.svg", ["trái mận", "quả roi"], None, "tr/ch"),
        ("trái nho", STAGE_2, "trái cây", "/illustrations/items/qua-nho.svg", ["trái nho", "quả nho"], None, "tr/ch"),
        ("trái lê", STAGE_2, "trái cây", "/illustrations/items/qua-le.svg", ["trái lê", "quả lê"], None, "l/n"),
        ("bông cải", STAGE_2, "rau củ", "/illustrations/items/bong-cai-xanh.svg", None, None, "hỏi/ngã"),
        ("khoai môn", STAGE_2, "rau củ", "/illustrations/items/khoai-tay.svg", None, None, "n/ng"),
        ("hủ tiếu", STAGE_2, "thức ăn", "/illustrations/items/bat-pho.svg", None, None, "hỏi/ngã"),
        ("bánh tét", STAGE_2, "mùa và lễ Tết", "/illustrations/v39-expanded/v39-rice-cake-pot.svg", None, None, "t/c"),
        ("nước mía", STAGE_2, "đồ uống", "/illustrations/items/nuoc-mia.svg", None, None, "l/n"),
        ("trà tắc", STAGE_2, "đồ uống", "/illustrations/items/tra-dao.svg", ["trà tắc", "trà quất"], None, "t/c"),
        ("vàng nghệ", STAGE_2, "màu sắc", "/illustrations/items/vang.svg", None, None, "ng/ngh"),
        ("xanh ngọc", STAGE_2, "màu sắc", "/illustrations/items/mau-xanh-la-cay.svg", None, None, "s/x"),
        ("khối nón", STAGE_2, "hình khối", "/illustrations/items/tam-giac.svg", None, None, "n/ng"),
        ("năm chục", STAGE_2, "số đếm", "/illustrations/items/bang-cuu-chuong.svg", None, None, "m/p"),
        ("chú thím", STAGE_2, "gia đình", "/illustrations/items/gia-dinh.svg", None, None, "m/p"),
        ("bắp chân", STAGE_2, "cơ thể", "/illustrations/items/ban-chan.svg", None, None, "m/p"),
        ("áo chàm", STAGE_2, "quần áo", "/illustrations/items/ao-dai.svg", None, None, "m/p"),
        ("viết máy", STAGE_2, "đồ dùng học tập", "/illustrations/items/but-muc.svg", ["viết máy", "bút máy"], None, "t/c"),
        ("cục gôm", STAGE_2, "đồ dùng học tập", "/illustrations/items/cuc-tay.svg", ["cục gôm", "cục tẩy"], None, "m/p"),
        ("banh da", STAGE_2, "đồ chơi", "/illustrations/v40-mega/v40-soccer-playground.svg", ["banh da", "bóng da"], None, "r/d/gi"),
        ("mái hiên", STAGE_2, "nhà cửa", "/illustrations/v40-mega/v40-grandma-story-hammock.svg", None, None, "n/ng"),
        ("cái chảo", STAGE_2, "đồ bếp", "/illustrations/items/cai-chao.svg", None, None, "hỏi/ngã"),
        ("muỗng gỗ", STAGE_2, "đồ bếp", "/illustrations/items/cai-thia.svg", ["muỗng gỗ", "thìa gỗ"], None, "n/ng"),
        ("xuồng máy", STAGE_2, "phương tiện", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg", ["xuồng máy", "thuyền máy"], None, "s/x"),
        ("nắng gắt", STAGE_2, "thời tiết", "/illustrations/items/anh-nang.svg", None, None, "t/c"),
        ("mưa rào", STAGE_2, "thời tiết", "/illustrations/items/mua-rao.svg", None, None, "r/d/gi"),
        ("san hô", STAGE_2, "cá và biển", "/illustrations/v40-mega/v40-coral-reef-turtle.svg", None, None, "s/x"),
        ("sứa biển", STAGE_2, "cá và biển", "/illustrations/items/sao-bien.svg", None, None, "s/x"),
        ("bồ nông", STAGE_2, "chim", "/illustrations/items/hai-au.svg", None, None, "n/ng"),
        ("bọ ngựa", STAGE_2, "côn trùng", "/illustrations/items/bo-canh.svg", None, None, "ng/ngh"),
        ("sóc bay", STAGE_2, "con vật", "/illustrations/items/con-soc.svg", None, None, "t/c"),
        ("rạng ngời", STAGE_2, "cảm xúc", "/illustrations/items/nu-cuoi.svg", None, None, "ng/ngh"),
        ("đá cầu", STAGE_2, "hành động", "/illustrations/v40-mega/v40-soccer-playground.svg", None, None, "c/k/q"),
        ("thợ gốm", STAGE_2, "nghề nghiệp", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg", None, None, "m/p"),
        ("giờ giấc", STAGE_2, "thời gian", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg", None, None, "t/c"),

        # --- 46 STAGE_3_WORD_POSITION (2-3 syllables) ---
        ("rùa bơi chậm", STAGE_3, "cá và biển", "/illustrations/v40-mega/v40-coral-reef-turtle.svg", None, None, "m/p"),
        ("rặng san hô", STAGE_3, "cá và biển", "/illustrations/v40-mega/v40-coral-reef-turtle.svg", None, None, "r/d/gi"),
        ("kính thiên văn", STAGE_3, "đồ dùng học tập", "/illustrations/v40-mega/v40-telescope-starry-sky.svg", None, None, "c/k/q"),
        ("trăng lưỡi liềm", STAGE_3, "thời gian", "/illustrations/v40-mega/v40-telescope-starry-sky.svg", None, None, "m/p"),
        ("bình gốm sứ", STAGE_3, "đồ bếp", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg", None, None, "s/x"),
        ("bàn xoay gốm", STAGE_3, "nghề nghiệp", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg", None, None, "m/p"),
        ("tiếng đàn bầu", STAGE_3, "trường học", "/illustrations/v40-mega/v40-dan-bau-bamboo.svg", None, None, "n/ng"),
        ("khóm trúc xanh", STAGE_3, "thiên nhiên", "/illustrations/v40-mega/v40-dan-bau-bamboo.svg", None, None, "tr/ch"),
        ("xe cứu hỏa", STAGE_3, "phương tiện", "/illustrations/v40-mega/v40-fire-truck-rescue.svg", None, None, "hỏi/ngã"),
        ("lính cứu hỏa", STAGE_3, "nghề nghiệp", "/illustrations/v40-mega/v40-fire-truck-rescue.svg", None, None, "l/n"),
        ("khám sức khỏe", STAGE_3, "cơ thể", "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg", None, None, "hỏi/ngã"),
        ("gấu bông hiền", STAGE_3, "đồ chơi", "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg", None, None, "n/ng"),
        ("rổ rau tươi", STAGE_3, "rau củ", "/illustrations/v40-mega/v40-vegetable-basket-harvest.svg", None, None, "r/d/gi"),
        ("cà chua chín", STAGE_3, "rau củ", "/illustrations/items/ca-chua.svg", None, None, "tr/ch"),
        ("vườn lan tím", STAGE_3, "thiên nhiên", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg", None, None, "m/p"),
        ("đôi bướm vàng", STAGE_3, "côn trùng", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg", None, None, "m/p"),
        ("tàu vượt đèo", STAGE_3, "phương tiện", "/illustrations/v40-mega/v40-train-mountain-pass.svg", None, None, "t/c"),
        ("đường ray sắt", STAGE_3, "vị trí và phương hướng", "/illustrations/v40-mega/v40-train-mountain-pass.svg", None, None, "t/c"),
        ("đèn hải đăng", STAGE_3, "an toàn", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg", None, None, "n/ng"),
        ("cánh buồm cam", STAGE_3, "phương tiện", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg", None, None, "m/p"),
        ("dựng lều trại", STAGE_3, "hành động", "/illustrations/v40-mega/v40-camping-tent-pine.svg", None, None, "r/d/gi"),
        ("đồi thông reo", STAGE_3, "thiên nhiên", "/illustrations/v40-mega/v40-camping-tent-pine.svg", None, None, "r/d/gi"),
        ("xửng bánh bao", STAGE_3, "thức ăn", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg", None, None, "s/x"),
        ("tiệm bánh nhỏ", STAGE_3, "nghề nghiệp", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg", None, None, "m/p"),
        ("quả địa cầu", STAGE_3, "trường học", "/illustrations/v40-mega/v40-library-globe-books.svg", None, None, "c/k/q"),
        ("chồng sách mới", STAGE_3, "đồ dùng học tập", "/illustrations/v40-mega/v40-library-globe-books.svg", None, None, "tr/ch"),
        ("sân cỏ rộng", STAGE_3, "hành động", "/illustrations/v40-mega/v40-soccer-playground.svg", None, None, "s/x"),
        ("sút bóng tròn", STAGE_3, "đồ chơi", "/illustrations/v40-mega/v40-soccer-playground.svg", None, None, "t/c"),
        ("lá bàng thu", STAGE_3, "thời tiết", "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg", None, None, "l/n"),
        ("gốc bàng già", STAGE_3, "thiên nhiên", "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg", None, None, "t/c"),
        ("hoa hướng dương", STAGE_3, "màu sắc", "/illustrations/v40-mega/v40-honeybee-sunflower.svg", None, None, "n/ng"),
        ("ong góp mật", STAGE_3, "côn trùng", "/illustrations/v40-mega/v40-honeybee-sunflower.svg", None, None, "t/c"),
        ("chuồn chuồn cam", STAGE_3, "côn trùng", "/illustrations/v40-mega/v40-dragonfly-lotus-leaf.svg", None, None, "m/p"),
        ("tàu lá sen", STAGE_3, "thiên nhiên", "/illustrations/v40-mega/v40-dragonfly-lotus-leaf.svg", None, None, "l/n"),
        ("thác nước đổ", STAGE_3, "thiên nhiên", "/illustrations/v40-mega/v40-rainbow-waterfall.svg", None, None, "t/c"),
        ("cầu vồng đôi", STAGE_3, "thời tiết", "/illustrations/v40-mega/v40-rainbow-waterfall.svg", None, None, "c/k/q"),
        ("chiếc võng đay", STAGE_3, "nhà cửa", "/illustrations/v40-mega/v40-grandma-story-hammock.svg", None, None, "hỏi/ngã"),
        ("bà kể chuyện", STAGE_3, "gia đình", "/illustrations/v40-mega/v40-grandma-story-hammock.svg", None, None, "c/k/q"),
        ("cành đào xuân", STAGE_3, "mùa và lễ Tết", "/illustrations/v40-mega/v40-tet-peach-blossom.svg", None, None, "n/ng"),
        ("lộc đầu năm", STAGE_3, "mùa và lễ Tết", "/illustrations/v40-mega/v40-tet-peach-blossom.svg", None, None, "m/p"),
        ("ly sinh tố", STAGE_3, "đồ uống", "/illustrations/items/sinh-to.svg", ["ly sinh tố", "cốc sinh tố"], None, "s/x"),
        ("dĩa trái cây", STAGE_3, "trái cây", "/illustrations/v39-expanded/v39-market-fruit-basket.svg", ["dĩa trái cây", "đĩa trái cây"], None, "r/d/gi"),
        ("nón bảo hiểm", STAGE_3, "an toàn", "/illustrations/items/chiec-mu.svg", ["nón bảo hiểm", "mũ bảo hiểm"], None, "m/p"),
        ("áo thun trắng", STAGE_3, "quần áo", "/illustrations/items/ao-so-mi.svg", ["áo thun trắng", "áo phông trắng"], None, "n/ng"),
        ("hình lục giác", STAGE_3, "hình khối", "/illustrations/items/khoi-vuong.svg", None, None, "t/c"),
        ("chim hải âu", STAGE_3, "chim", "/illustrations/items/hai-au.svg", None, None, "hỏi/ngã"),

        # --- 35 STAGE_4_PHRASE_CARRIER (4-7 syllables) ---
        ("rùa biển bơi quanh rặng san hô", STAGE_4, "cá và biển", "/illustrations/v40-mega/v40-coral-reef-turtle.svg", None, None, "r/d/gi"),
        ("bé ngắm sao qua kính thiên văn", STAGE_4, "thời gian", "/illustrations/v40-mega/v40-telescope-starry-sky.svg", None, None, "ng/ngh"),
        ("nghệ nhân nặn bình gốm khéo tay", STAGE_4, "nghề nghiệp", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg", None, None, "ng/ngh"),
        ("tiếng đàn bầu ngân bên khóm trúc", STAGE_4, "trường học", "/illustrations/v40-mega/v40-dan-bau-bamboo.svg", None, None, "t/c"),
        ("xe cứu hỏa sẵn sàng giúp dân", STAGE_4, "an toàn", "/illustrations/v40-mega/v40-fire-truck-rescue.svg", None, None, "s/x"),
        ("bác sĩ khám cho chú gấu bông", STAGE_4, "cơ thể", "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg", None, None, "t/c"),
        ("mẹ hái đầy rổ rau củ tươi", STAGE_4, "rau củ", "/illustrations/v40-mega/v40-vegetable-basket-harvest.svg", None, None, "r/d/gi"),
        ("bướm vàng đậu bên nhành lan tím", STAGE_4, "côn trùng", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg", None, None, "m/p"),
        ("đoàn tàu nhỏ băng qua đèo cao", STAGE_4, "phương tiện", "/illustrations/v40-mega/v40-train-mountain-pass.svg", None, None, "n/ng"),
        ("ngọn hải đăng soi đường tàu thuyền", STAGE_4, "vị trí và phương hướng", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg", None, None, "ng/ngh"),
        ("cả nhà cắm trại giữa đồi thông", STAGE_4, "hành động", "/illustrations/v40-mega/v40-camping-tent-pine.svg", None, None, "m/p"),
        ("xửng bánh bao mới hấp thơm lừng", STAGE_4, "thức ăn", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg", None, None, "m/p"),
        ("bé xoay nhẹ quả địa cầu xanh", STAGE_4, "đồ dùng học tập", "/illustrations/v40-mega/v40-library-globe-books.svg", None, None, "c/k/q"),
        ("các bạn nhỏ đá bóng trên sân", STAGE_4, "đồ chơi", "/illustrations/v40-mega/v40-soccer-playground.svg", None, None, "t/c"),
        ("lá vàng rơi đầy sân mùa thu", STAGE_4, "thời tiết", "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg", None, None, "l/n"),
        ("ong chăm chỉ bên hoa hướng dương", STAGE_4, "thiên nhiên", "/illustrations/v40-mega/v40-honeybee-sunflower.svg", None, None, "tr/ch"),
        ("chuồn chuồn đỏ đậu trên lá sen", STAGE_4, "côn trùng", "/illustrations/v40-mega/v40-dragonfly-lotus-leaf.svg", None, None, "l/n"),
        ("cầu vồng hiện lên bên thác trắng", STAGE_4, "màu sắc", "/illustrations/v40-mega/v40-rainbow-waterfall.svg", None, None, "n/ng"),
        ("bé nằm võng nghe bà kể chuyện", STAGE_4, "gia đình", "/illustrations/v40-mega/v40-grandma-story-hammock.svg", None, None, "hỏi/ngã"),
        ("cành đào thắm báo mùa xuân sang", STAGE_4, "mùa và lễ Tết", "/illustrations/v40-mega/v40-tet-peach-blossom.svg", None, None, "m/p"),
        ("ba má mua cho bé nón mới", STAGE_4, "quần áo", "/illustrations/items/chiec-mu.svg", ["ba má mua cho bé nón mới", "bố mẹ mua cho bé mũ mới"], None, "l/n"),
        ("mẹ pha ly sữa bắp ấm nóng", STAGE_4, "đồ uống", "/illustrations/items/sua-tuoi.svg", ["mẹ pha ly sữa bắp ấm nóng", "mẹ pha cốc sữa ngô ấm nóng"], None, "m/p"),
        ("dĩa xoài chín ngọt thơm đầu mùa", STAGE_4, "trái cây", "/illustrations/items/qua-xoai.svg", ["dĩa xoài chín ngọt thơm đầu mùa", "đĩa xoài chín ngọt thơm đầu mùa"], None, "t/c"),
        ("con xếp bốn khối hộp ngay ngắn", STAGE_4, "hình khối", "/illustrations/items/hop-vuong.svg", None, None, "m/p"),
        ("bé đếm mười hai ngôi sao sáng", STAGE_4, "số đếm", "/illustrations/v40-mega/v40-telescope-starry-sky.svg", None, None, "m/p"),
        ("đàn hải âu bay lượn trên sóng", STAGE_4, "chim", "/illustrations/items/hai-au.svg", None, None, "hỏi/ngã"),
        ("chú nai vàng dạo bên suối trong", STAGE_4, "con vật", "/illustrations/items/con-nai.svg", None, None, "l/n"),
        ("mẹ xếp chén dĩa lên kệ bếp", STAGE_4, "đồ bếp", "/illustrations/items/cai-bat.svg", ["mẹ xếp chén dĩa lên kệ bếp", "mẹ xếp bát đĩa lên kệ bếp"], None, "m/p"),
        ("căn phòng nhỏ ngập nắng ban trưa", STAGE_4, "nhà cửa", "/illustrations/items/phong-khach.svg", None, None, "m/p"),
        ("bé luôn mỉm cười thật thân thiện", STAGE_4, "cảm xúc", "/illustrations/items/nu-cuoi.svg", None, None, "n/ng"),
        ("em khoanh tay thưa ông bà ngoại", STAGE_4, "chào hỏi và lễ phép", "/illustrations/items/xin-vui-long.svg", None, None, "ng/ngh"),
        ("kim đồng hồ nhích sang tám giờ", STAGE_4, "thời gian", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg", None, None, "m/p"),
        ("trạm xe buýt nằm cạnh công viên", STAGE_4, "vị trí và phương hướng", "/illustrations/items/tram-xe-buyt.svg", None, None, "t/c"),
        ("chiếc áo khoác giữ ấm ngày đông", STAGE_4, "quần áo", "/illustrations/items/ao-khoac.svg", None, None, "t/c"),
        ("cô giáo khen cả lớp chăm ngoan", STAGE_4, "trường học", "/illustrations/items/lop-hoc.svg", None, None, "c/k/q"),

        # --- 15 STAGE_5_DIALOGUE_STORY (4-8 syllables with dialoguePrompt) ---
        ("dạ con mời ba má dùng cơm", STAGE_5, "gia đình", "/illustrations/v37-diverse/v37-dialogue-family-meal.svg", ["dạ con mời ba má dùng cơm", "dạ con mời bố mẹ dùng cơm"], "Khi mâm cơm chiều đã dọn thơm phức trên bàn, bé lễ phép mời ba má thế nào?", "m/p"),
        ("con đội nón bảo hiểm cài quai", STAGE_5, "an toàn", "/illustrations/items/chiec-mu.svg", ["con đội nón bảo hiểm cài quai", "con đội mũ bảo hiểm cài quai"], "Trước khi ngồi lên xe cùng ba đi dạo phố, bé nhớ chuẩn bị gì để luôn an toàn?", "c/k/q"),
        ("con thích ngắm trăng qua kính nhỏ", STAGE_5, "thời gian", "/illustrations/v40-mega/v40-telescope-starry-sky.svg", None, "Đêm rằm trời quang mây tạnh ngoài sân thượng, bé muốn ngắm bầu trời bằng gì?", "n/ng"),
        ("con phụ mẹ nhặt rau rửa sạch", STAGE_5, "rau củ", "/illustrations/v40-mega/v40-vegetable-basket-harvest.svg", None, "Thấy mẹ bưng rổ rau mới hái vào gian bếp, bé chạy tới phụ mẹ việc gì?", "t/c"),
        ("chúng con đá bóng ngoài sân cỏ", STAGE_5, "hành động", "/illustrations/v40-mega/v40-soccer-playground.svg", None, "Chiều thứ bảy nắng dịu ở công viên khu phố, nhóm bạn rủ nhau chơi môn gì?", "hỏi/ngã"),
        ("con xin phép đọc sách địa lý", STAGE_5, "trường học", "/illustrations/v40-mega/v40-library-globe-books.svg", None, "Bước vào góc thư viện có quả địa cầu xanh, bé nói với cô thủ thư điều gì?", "t/c"),
        ("dạ con uống ly nước cam tươi", STAGE_5, "đồ uống", "/illustrations/items/nuoc-cam.svg", ["dạ con uống ly nước cam tươi", "dạ con uống cốc nước cam tươi"], "Đi chơi ngoài nắng về thấy khát nước, mẹ hỏi bé muốn uống gì cho mát?", "r/d/gi"),
        ("con tặng bà cành đào nở thắm", STAGE_5, "mùa và lễ Tết", "/illustrations/v40-mega/v40-tet-peach-blossom.svg", None, "Sáng mùng một Tết sang chúc thọ ông bà, bé mang món quà mùa xuân nào tặng bà?", "m/p"),
        ("con nghe tiếng đàn bầu êm ái", STAGE_5, "cảm xúc", "/illustrations/v40-mega/v40-dan-bau-bamboo.svg", None, "Trong buổi biểu diễn âm nhạc dân tộc ở trường, bé ấn tượng nhất với âm thanh nào?", "ng/ngh"),
        ("rùa biển bơi giữa rặng san hô", STAGE_5, "cá và biển", "/illustrations/v40-mega/v40-coral-reef-turtle.svg", None, "Xem tranh đại dương xanh thẳm cùng Chim Chích, bé thấy bạn rùa biển đang ở đâu?", "s/x"),
        ("đoàn tàu đang vượt qua đèo mây", STAGE_5, "phương tiện", "/illustrations/v40-mega/v40-train-mountain-pass.svg", None, "Nhìn bức tranh đường sắt miền núi hùng vĩ, bé thấy đoàn tàu đang đi qua nơi nào?", "t/c"),
        ("con cất gôm và thước vào hộp", STAGE_5, "đồ dùng học tập", "/illustrations/items/hop-but.svg", ["con cất gôm và thước vào hộp", "con cất tẩy và thước vào hộp"], "Sau khi làm xong bài vẽ hình học buổi tối, bé thu dọn đồ dùng học tập ra sao?", "m/p"),
        ("bác thợ gốm xoay bàn khéo léo", STAGE_5, "nghề nghiệp", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg", None, "Đến thăm xưởng gốm truyền thống cuối tuần, bé thấy bác nghệ nhân làm việc thế nào?", "l/n"),
        ("dạ cảm ơn cô cho bánh ấm", STAGE_5, "chào hỏi và lễ phép", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg", None, "Cô chủ tiệm bánh trao tận tay chiếc bánh bao nóng hổi, bé đáp lời lễ phép thế nào?", "m/p"),
        ("cầu vồng rực rỡ bên thác nước", STAGE_5, "thiên nhiên", "/illustrations/v40-mega/v40-rainbow-waterfall.svg", None, "Sau cơn mưa rào bên dòng thác trắng xóa, bé ngước nhìn lên trời thấy cảnh đẹp gì?", "r/d/gi"),
    ]
    assert len(raw) == 170, f"Expected 170 dual-dialect items, got {len(raw)}"
    items: list[dict[str, Any]] = []
    for idx, (target, stage, topic, img, acc, dlg, p_ovr) in enumerate(raw, start=1):
        unit, _ = compute_unit_and_age_bands(stage, target)
        pair = p_ovr or detect_balanced_pair_group(target)
        slug = f"v40-dual-{idx:03d}-{slugify_vi(target)[:32].rstrip('-')}"
        items.append(
            {
                "slug": slug,
                "title": child_title(target),
                "targetText": target,
                "acceptedAnswers": acc if acc else [target],
                "contentUnit": unit,
                "curriculumStage": stage,
                "phonologicalPair": pair,
                "topic": topic,
                "promptImage": img or pick_topic_svg(topic, idx),
                "dialoguePrompt": dlg,
                "minimalPairText": None,
                "minimalPairImage": None,
                "dualDialect": True,
                "storyBranches": None,
            }
        )
    return items


# ============================================================================
# 4. 176 Real-Word 2-Way Minimal-Pair Foil Items Across All 10 Contrast Groups
#    (100% True Opposing Syllable-Level Minimal Pairs!
#     n/ng:22, t/c:22, m/p:22, l/n:18, tr/ch:16,
#     s/x:16, r/d/gi:16, ng/ngh:15, c/k/q:14, hỏi/ngã:15 = 176)
# ============================================================================
def build_minimal_pairs_176() -> list[dict[str, Any]]:
    # Tuple: (pair_key, stage, target, foil, topic, target_img, foil_img)
    mp_specs: list[tuple[str, str, str, str, str, str, str]] = [
        # --- 1. Final-Consonant -N / -NG ("n/ng", 22 items: 4 S1 + 13 S2 + 5 S3) ---
        ("n/ng", STAGE_1, "con trăn", "vầng trăng", "con vật", "/illustrations/items/con-rua.svg", "/illustrations/items/mat-trang.svg"),
        ("n/ng", STAGE_1, "than củi", "thang tre", "đồ bếp", "/illustrations/v37-diverse/v37-ln-hot-pot.svg", "/illustrations/v40-mega/v40-dan-bau-bamboo.svg"),
        ("n/ng", STAGE_1, "giò lan", "khoai lang", "thiên nhiên", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg", "/illustrations/items/khoai-lang.svg"),
        ("n/ng", STAGE_1, "bản làng", "bảng phấn", "trường học", "/illustrations/ln-v1/ln-lang-que.svg", "/illustrations/items/bang-den.svg"),
        ("n/ng", STAGE_2, "liên hoan", "đất hoang", "trường học", "/illustrations/items/chuc-mung.svg", "/illustrations/items/canh-dong.svg"),
        ("n/ng", STAGE_2, "bánh rán", "ráng chiều", "thức ăn", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg", "/illustrations/items/anh-nang.svg"),
        ("n/ng", STAGE_2, "trán cao", "tráng trứng", "cơ thể", "/illustrations/items/vang-tran.svg", "/illustrations/items/trung-ga.svg"),
        ("n/ng", STAGE_2, "hàn sắt", "họ hàng", "nghề nghiệp", "/illustrations/items/khoi-go.svg", "/illustrations/items/gia-dinh.svg"),
        ("n/ng", STAGE_2, "miến trộn", "miếng táo", "thức ăn", "/illustrations/items/bat-pho.svg", "/illustrations/items/qua-tao.svg"),
        ("n/ng", STAGE_2, "tiến bước", "tiếng hát", "hành động", "/illustrations/items/di-bo.svg", "/illustrations/items/phong-nhac.svg"),
        ("n/ng", STAGE_2, "con chuồn", "chuồng chim", "côn trùng", "/illustrations/v40-mega/v40-dragonfly-lotus-leaf.svg", "/illustrations/items/chim-se.svg"),
        ("n/ng", STAGE_2, "buôn bán", "buông neo", "nghề nghiệp", "/illustrations/v39-expanded/v39-market-fruit-basket.svg", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg"),
        ("n/ng", STAGE_2, "luồn kim", "luồng gió", "quần áo", "/illustrations/items/ao-len.svg", "/illustrations/items/gio-mat.svg"),
        ("n/ng", STAGE_2, "bún riêu", "búng bi", "thức ăn", "/illustrations/items/bun-cha.svg", "/illustrations/items/vien-bi.svg"),
        ("n/ng", STAGE_2, "bùn non", "bùng sáng", "thiên nhiên", "/illustrations/v40-mega/v40-dragonfly-lotus-leaf.svg", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg"),
        ("n/ng", STAGE_2, "tôn trọng", "tông màu", "chào hỏi và lễ phép", "/illustrations/items/xin-vui-long.svg", "/illustrations/items/but-mau.svg"),
        ("n/ng", STAGE_2, "khôn lớn", "không trung", "gia đình", "/illustrations/items/em-be.svg", "/illustrations/v40-mega/v40-telescope-starry-sky.svg"),
        ("n/ng", STAGE_3, "lươn đồng", "lương khô", "thức ăn", "/illustrations/items/con-ca.svg", "/illustrations/items/banh-quy.svg"),
        ("n/ng", STAGE_3, "mắt kiếng", "đàn kiến", "đồ dùng học tập", "/illustrations/v40-mega/v40-library-globe-books.svg", "/illustrations/items/con-kien.svg"),
        ("n/ng", STAGE_3, "khăn len", "khăng khăng", "quần áo", "/illustrations/items/khan-quang.svg", "/illustrations/items/ban-be.svg"),
        ("n/ng", STAGE_3, "đèn bàn", "cây bàng", "nhà cửa", "/illustrations/items/den-ban.svg", "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg"),
        ("n/ng", STAGE_3, "bánh cuốn", "cuống lá", "thức ăn", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg", "/illustrations/items/la-cay.svg"),

        # --- 2. Final-Consonant -T / -C ("t/c", 22 items: 4 S1 + 13 S2 + 5 S3) ---
        ("t/c", STAGE_1, "lát bánh", "lác đác", "thức ăn", "/illustrations/items/banh-mi.svg", "/illustrations/items/la-cay.svg"),
        ("t/c", STAGE_1, "khát nước", "khác biệt", "đồ uống", "/illustrations/items/coc-nuoc.svg", "/illustrations/items/xep-hinh.svg"),
        ("t/c", STAGE_1, "bát canh", "bác sĩ", "đồ bếp", "/illustrations/items/canh-rau.svg", "/illustrations/items/bac-si.svg"),
        ("t/c", STAGE_1, "lạt tre", "củ lạc", "thiên nhiên", "/illustrations/v40-mega/v40-dan-bau-bamboo.svg", "/illustrations/ln-v1/ln-cu-lac.svg"),
        ("t/c", STAGE_2, "bạt nắng", "tóc bạc", "thời tiết", "/illustrations/v40-mega/v40-camping-tent-pine.svg", "/illustrations/items/mai-toc.svg"),
        ("t/c", STAGE_2, "ngạt mũi", "ngạc nhiên", "cơ thể", "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg", "/illustrations/items/nu-cuoi.svg"),
        ("t/c", STAGE_2, "chớp mắt", "mắc màn", "cơ thể", "/illustrations/items/doi-mat.svg", "/illustrations/items/cai-giuong.svg"),
        ("t/c", STAGE_2, "cắt giấy", "cắc kè", "đồ dùng học tập", "/illustrations/items/keo-thu.svg", "/illustrations/items/con-rua.svg"),
        ("t/c", STAGE_2, "tắt đèn", "tắc đường", "nhà cửa", "/illustrations/items/den-ban.svg", "/illustrations/items/con-duong.svg"),
        ("t/c", STAGE_2, "sắt thép", "màu sắc", "hình khối", "/illustrations/v40-mega/v40-train-mountain-pass.svg", "/illustrations/items/but-mau.svg"),
        ("t/c", STAGE_2, "đặt sách", "đặc sản", "đồ dùng học tập", "/illustrations/v40-mega/v40-library-globe-books.svg", "/illustrations/v39-expanded/v39-market-fruit-basket.svg"),
        ("t/c", STAGE_2, "bật nhảy", "bậc thềm", "hành động", "/illustrations/items/day-nhay.svg", "/illustrations/items/ngoi-nha.svg"),
        ("t/c", STAGE_2, "tốt đẹp", "tốc hành", "cảm xúc", "/illustrations/items/vui-ve.svg", "/illustrations/v40-mega/v40-train-mountain-pass.svg"),
        ("t/c", STAGE_2, "cột nhà", "tay cộc", "nhà cửa", "/illustrations/items/ngoi-nha.svg", "/illustrations/items/ao-so-mi.svg"),
        ("t/c", STAGE_2, "hột mít", "hộc bàn", "trái cây", "/illustrations/items/qua-mit.svg", "/illustrations/items/cai-ban.svg"),
        ("t/c", STAGE_2, "quả ngọt", "đá ngọc", "trái cây", "/illustrations/items/qua-xoai.svg", "/illustrations/items/vien-bi.svg"),
        ("t/c", STAGE_2, "chim cút", "hoa cúc", "chim", "/illustrations/items/chim-cut.svg", "/illustrations/items/hoa-cuc.svg"),
        ("t/c", STAGE_3, "đứt dây", "đức tính", "đồ chơi", "/illustrations/items/day-nhay.svg", "/illustrations/items/chia-se.svg"),
        ("t/c", STAGE_3, "thướt tha", "cây thước", "quần áo", "/illustrations/items/ao-dai.svg", "/illustrations/items/thuoc-ke.svg"),
        ("t/c", STAGE_3, "ướt áo", "mơ ước", "thời tiết", "/illustrations/items/ao-mua.svg", "/illustrations/v40-mega/v40-telescope-starry-sky.svg"),
        ("t/c", STAGE_3, "nhứt đầu", "nhức mỏi", "cơ thể", "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg", "/illustrations/items/ban-chan.svg"),
        ("t/c", STAGE_3, "lượt về", "chiếc lược", "vị trí và phương hướng", "/illustrations/items/con-duong.svg", "/illustrations/items/mai-toc.svg"),

        # --- 3. Final-Consonant -M / -P ("m/p", 22 items: 4 S1 + 13 S2 + 5 S3) ---
        ("m/p", STAGE_1, "tám quả", "táp sóng", "số đếm", "/illustrations/items/qua-cam.svg", "/illustrations/items/song-bien.svg"),
        ("m/p", STAGE_1, "đám cỏ", "đáp lời", "thiên nhiên", "/illustrations/items/tham-co.svg", "/illustrations/items/xin-vui-long.svg"),
        ("m/p", STAGE_1, "nhám tay", "giấy nháp", "đồ dùng học tập", "/illustrations/items/ban-tay.svg", "/illustrations/items/quyen-vo.svg"),
        ("m/p", STAGE_1, "tạm biệt", "tạp hóa", "chào hỏi và lễ phép", "/illustrations/items/ban-be.svg", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg"),
        ("m/p", STAGE_2, "chạm tay", "chạp Tết", "thời gian", "/illustrations/items/ban-tay.svg", "/illustrations/v40-mega/v40-tet-peach-blossom.svg"),
        ("m/p", STAGE_2, "nằm nghỉ", "nắp nồi", "nhà cửa", "/illustrations/items/cai-giuong.svg", "/illustrations/items/cai-noi.svg"),
        ("m/p", STAGE_2, "cắm trại", "cắp sách", "hành động", "/illustrations/v40-mega/v40-camping-tent-pine.svg", "/illustrations/items/cap-sach.svg"),
        ("m/p", STAGE_2, "thăm bà", "thắp đèn", "gia đình", "/illustrations/v40-mega/v40-grandma-story-hammock.svg", "/illustrations/items/den-ban.svg"),
        ("m/p", STAGE_2, "bắp cải", "băm nhỏ", "rau củ", "/illustrations/items/bap-cai.svg", "/illustrations/items/nau-an.svg"),
        ("m/p", STAGE_2, "tấm ván", "tấp bến", "nghề nghiệp", "/illustrations/items/khoi-go.svg", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg"),
        ("m/p", STAGE_2, "cây nấm", "ẩn nấp", "rau củ", "/illustrations/v39-expanded/v39-straw-haystack.svg", "/illustrations/items/tron-tim.svg"),
        ("m/p", STAGE_2, "đầm ấm", "gà ấp", "cảm xúc", "/illustrations/items/gia-dinh.svg", "/illustrations/items/trung-ga.svg"),
        ("m/p", STAGE_2, "bước chậm", "chập chững", "hành động", "/illustrations/items/di-bo.svg", "/illustrations/items/em-be.svg"),
        ("m/p", STAGE_2, "đậm đà", "đập lúa", "thức ăn", "/illustrations/items/bat-pho.svg", "/illustrations/v37-diverse/v37-ln-rice-harvest.svg"),
        ("m/p", STAGE_2, "mầm cây", "mập mạp", "thiên nhiên", "/illustrations/items/la-cay.svg", "/illustrations/v39-expanded/v39-clay-piggy-bank.svg"),
        ("m/p", STAGE_2, "hòm thư", "họp lớp", "trường học", "/illustrations/items/hop-vuong.svg", "/illustrations/items/lop-hoc.svg"),
        ("m/p", STAGE_2, "tôm tươi", "tốp ca", "cá và biển", "/illustrations/items/con-tom.svg", "/illustrations/items/phong-nhac.svg"),
        ("m/p", STAGE_3, "hộp quà", "hôm qua", "mùa và lễ Tết", "/illustrations/items/hop-vuong.svg", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg"),
        ("m/p", STAGE_3, "chớm thu", "tia chớp", "thời tiết", "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg", "/illustrations/items/dam-may.svg"),
        ("m/p", STAGE_3, "nếm thử", "xôi nếp", "thức ăn", "/illustrations/items/canh-rau.svg", "/illustrations/items/xoi-gac.svg"),
        ("m/p", STAGE_3, "kẹp tóc", "kem sữa", "quần áo", "/illustrations/items/mai-toc.svg", "/illustrations/items/sua-tuoi.svg"),
        ("m/p", STAGE_3, "nhịp trống", "con nhím", "trường học", "/illustrations/v39-expanded/v39-school-drum.svg", "/illustrations/items/con-nhim.svg"),

        # --- 4. True L / N Minimal Pairs ("l/n", 18 items: 4 S1 + 10 S2 + 4 S3 — exact L<->N swap & 100% natural Vietnamese!) ---
        ("l/n", STAGE_1, "hai lăm", "hai năm", "số đếm", "/illustrations/items/bang-cuu-chuong.svg", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg"),
        ("l/n", STAGE_1, "bốn lăm", "bốn năm", "số đếm", "/illustrations/items/bang-cuu-chuong.svg", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg"),
        ("l/n", STAGE_1, "sáu lăm", "sáu năm", "số đếm", "/illustrations/items/bang-cuu-chuong.svg", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg"),
        ("l/n", STAGE_1, "bảy lăm", "bảy năm", "số đếm", "/illustrations/items/bang-cuu-chuong.svg", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg"),
        ("l/n", STAGE_2, "tám lăm", "tám năm", "số đếm", "/illustrations/items/bang-cuu-chuong.svg", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg"),
        ("l/n", STAGE_2, "chín lăm", "chín năm", "số đếm", "/illustrations/items/bang-cuu-chuong.svg", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg"),
        ("l/n", STAGE_2, "mưa nặng", "mưa lặng", "thời tiết", "/illustrations/items/troi-mua.svg", "/illustrations/v40-mega/v40-rainbow-waterfall.svg"),
        ("l/n", STAGE_2, "sóng lặng", "sóng nặng", "cá và biển", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg", "/illustrations/items/song-bien.svg"),
        ("l/n", STAGE_2, "trời lắng", "trời nắng", "thời tiết", "/illustrations/items/dam-may.svg", "/illustrations/items/troi-nang.svg"),
        ("l/n", STAGE_2, "vung nồi", "vung lồi", "đồ bếp", "/illustrations/items/cai-noi.svg", "/illustrations/items/cai-chao.svg"),
        ("l/n", STAGE_2, "khoai lát", "khoai nát", "rau củ", "/illustrations/items/khoai-lang.svg", "/illustrations/items/sup-ga.svg"),
        ("l/n", STAGE_2, "bé nặn", "bé lặn", "hành động", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg", "/illustrations/v40-mega/v40-coral-reef-turtle.svg"),
        ("l/n", STAGE_2, "thợ lặn", "thợ nặn", "nghề nghiệp", "/illustrations/v40-mega/v40-coral-reef-turtle.svg", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg"),
        ("l/n", STAGE_2, "tập nặn", "tập lặn", "hành động", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg", "/illustrations/v40-mega/v40-coral-reef-turtle.svg"),
        ("l/n", STAGE_3, "lên nương", "lên lương", "nghề nghiệp", "/illustrations/ln-v1/ln-bac-nong.svg", "/illustrations/items/chuc-mung.svg"),
        ("l/n", STAGE_3, "chỗ nấp", "chỗ lấp", "đồ chơi", "/illustrations/items/tron-tim.svg", "/illustrations/items/cat-trang.svg"),
        ("l/n", STAGE_3, "mười năm", "mười lăm", "số đếm", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg", "/illustrations/ln-v1/ln-muoi-lam.svg"),
        ("l/n", STAGE_3, "ba lăm", "ba năm", "số đếm", "/illustrations/items/bang-cuu-chuong.svg", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg"),

        # --- 5. TR / CH True Rhyme-Sharing Minimal Pairs ("tr/ch", 16 items: 4 S1 + 8 S2 + 4 S3) ---
        ("tr/ch", STAGE_1, "bụi tre", "lá che", "thiên nhiên", "/illustrations/v40-mega/v40-dan-bau-bamboo.svg", "/illustrations/items/la-cay.svg"),
        ("tr/ch", STAGE_1, "trồng lúa", "chồng sách", "nghề nghiệp", "/illustrations/v37-diverse/v37-ln-rice-harvest.svg", "/illustrations/v40-mega/v40-library-globe-books.svg"),
        ("tr/ch", STAGE_1, "trăm hoa", "chăm học", "thiên nhiên", "/illustrations/items/vuon-hoa.svg", "/illustrations/items/quyen-sach.svg"),
        ("tr/ch", STAGE_1, "trái chanh", "bức tranh", "trái cây", "/illustrations/items/qua-chanh.svg", "/illustrations/items/giay-ve.svg"),
        ("tr/ch", STAGE_2, "nhà tranh", "quả chanh", "nhà cửa", "/illustrations/v37-diverse/v37-story-village-home.svg", "/illustrations/items/qua-chanh.svg"),
        ("tr/ch", STAGE_2, "truyền bóng", "chuyền cành", "hành động", "/illustrations/v40-mega/v40-soccer-playground.svg", "/illustrations/items/chim-se.svg"),
        ("tr/ch", STAGE_2, "trong vắt", "chong đèn", "thiên nhiên", "/illustrations/v40-mega/v40-rainbow-waterfall.svg", "/illustrations/items/den-ban.svg"),
        ("tr/ch", STAGE_2, "trải chiếu", "chải đầu", "nhà cửa", "/illustrations/items/cai-giuong.svg", "/illustrations/items/mai-toc.svg"),
        ("tr/ch", STAGE_2, "trồng trọt", "chồng bát", "nghề nghiệp", "/illustrations/v40-mega/v40-vegetable-basket-harvest.svg", "/illustrations/items/cai-bat.svg"),
        ("tr/ch", STAGE_2, "trèo cây", "chèo thuyền", "hành động", "/illustrations/items/cay-xanh.svg", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg"),
        ("tr/ch", STAGE_2, "trưa nắng", "chưa tối", "thời gian", "/illustrations/items/troi-nang.svg", "/illustrations/items/buoi-toi.svg"),
        ("tr/ch", STAGE_2, "trạm gác", "chạm nhẹ", "an toàn", "/illustrations/items/tram-xe-buyt.svg", "/illustrations/items/ban-tay.svg"),
        ("tr/ch", STAGE_3, "bé trai", "vỏ chai", "gia đình", "/illustrations/items/em-be.svg", "/illustrations/items/binh-nuoc.svg"),
        ("tr/ch", STAGE_3, "mặt trống", "chống nắng", "trường học", "/illustrations/v39-expanded/v39-school-drum.svg", "/illustrations/items/mu-rong.svg"),
        ("tr/ch", STAGE_3, "trà xanh", "chà sạch", "đồ uống", "/illustrations/items/binh-tra.svg", "/illustrations/items/san-nha.svg"),
        ("tr/ch", STAGE_3, "chăn trâu", "châu báu", "con vật", "/illustrations/items/con-trau.svg", "/illustrations/items/vien-bi.svg"),

        # --- 6. S / X True Rhyme-Sharing Minimal Pairs ("s/x", 16 items: 4 S1 + 8 S2 + 4 S3) ---
        ("s/x", STAGE_1, "sẻ non", "xẻ gỗ", "chim", "/illustrations/items/chim-se.svg", "/illustrations/items/khoi-go.svg"),
        ("s/x", STAGE_1, "ven sông", "xông hơi", "thiên nhiên", "/illustrations/items/dong-song.svg", "/illustrations/items/cai-noi.svg"),
        ("s/x", STAGE_1, "khóm sả", "xả nước", "rau củ", "/illustrations/v40-mega/v40-vegetable-basket-harvest.svg", "/illustrations/items/coc-nuoc.svg"),
        ("s/x", STAGE_1, "ánh sao", "xao xuyến", "thời gian", "/illustrations/v40-mega/v40-telescope-starry-sky.svg", "/illustrations/items/vui-ve.svg"),
        ("s/x", STAGE_2, "bột sắn", "xinh xắn", "thức ăn", "/illustrations/items/banh-giay.svg", "/illustrations/items/bup-be.svg"),
        ("s/x", STAGE_2, "con sâu", "xâu hạt", "côn trùng", "/illustrations/items/chim-sau.svg", "/illustrations/items/vien-bi.svg"),
        ("s/x", STAGE_2, "sôi nổi", "xôi gấc", "cảm xúc", "/illustrations/items/vui-ve.svg", "/illustrations/items/xoi-gac.svg"),
        ("s/x", STAGE_2, "cây si", "xi măng", "thiên nhiên", "/illustrations/items/cay-xanh.svg", "/illustrations/items/ngoi-nha.svg"),
        ("s/x", STAGE_2, "sắc màu", "xúc xắc", "màu sắc", "/illustrations/v40-mega/v40-rainbow-waterfall.svg", "/illustrations/items/nhac-cu.svg"),
        ("s/x", STAGE_2, "cây sung", "xung phong", "trái cây", "/illustrations/items/qua-sung.svg", "/illustrations/items/lop-hoc.svg"),
        ("s/x", STAGE_2, "sa mạc", "xa xôi", "vị trí và phương hướng", "/illustrations/items/cat-trang.svg", "/illustrations/items/ngon-nui.svg"),
        ("s/x", STAGE_2, "sương mù", "xương rồng", "thời tiết", "/illustrations/items/suong-som.svg", "/illustrations/items/cay-xanh.svg"),
        ("s/x", STAGE_3, "tủ sách", "xách nước", "đồ dùng học tập", "/illustrations/v40-mega/v40-library-globe-books.svg", "/illustrations/items/binh-nuoc.svg"),
        ("s/x", STAGE_3, "hoa sen", "xen kẽ", "thiên nhiên", "/illustrations/items/hoa-sen.svg", "/illustrations/items/xep-hinh.svg"),
        ("s/x", STAGE_3, "tiếng sáo", "xáo măng", "đồ chơi", "/illustrations/v39-expanded/v39-bamboo-flute.svg", "/illustrations/v40-mega/v40-vegetable-basket-harvest.svg"),
        ("s/x", STAGE_3, "sức khỏe", "xức dầu", "cơ thể", "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg", "/illustrations/items/binh-nuoc.svg"),

        # --- 7. R / D / GI True Rhyme-Sharing Minimal Pairs ("r/d/gi", 16 items: 4 S1 + 8 S2 + 4 S3) ---
        ("r/d/gi", STAGE_1, "ra sân", "da tay", "hành động", "/illustrations/items/san-truong.svg", "/illustrations/items/ban-tay.svg"),
        ("r/d/gi", STAGE_1, "rá gạo", "giá đỗ", "đồ bếp", "/illustrations/items/cai-ra.svg", "/illustrations/items/hat-dau.svg"),
        ("r/d/gi", STAGE_1, "bìa rừng", "dừng bước", "thiên nhiên", "/illustrations/v40-mega/v40-camping-tent-pine.svg", "/illustrations/v39-expanded/v39-crosswalk-traffic-light.svg"),
        ("r/d/gi", STAGE_1, "suối reo", "gieo hạt", "thiên nhiên", "/illustrations/items/con-suoi.svg", "/illustrations/v39-expanded/v39-garden-watering-can.svg"),
        ("r/d/gi", STAGE_2, "rải sỏi", "dải mây", "thiên nhiên", "/illustrations/items/con-duong.svg", "/illustrations/items/dam-may.svg"),
        ("r/d/gi", STAGE_2, "hàng rào", "dạt dào", "nhà cửa", "/illustrations/items/ngoi-nha.svg", "/illustrations/items/song-bien.svg"),
        ("r/d/gi", STAGE_2, "râm mát", "dâm bụt", "thời tiết", "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg", "/illustrations/items/bong-hoa.svg"),
        ("r/d/gi", STAGE_2, "rê bóng", "con dê", "hành động", "/illustrations/v40-mega/v40-soccer-playground.svg", "/illustrations/items/con-cuu.svg"),
        ("r/d/gi", STAGE_2, "mưa rơi", "con dơi", "thời tiết", "/illustrations/items/troi-mua.svg", "/illustrations/items/con-doi.svg"),
        ("r/d/gi", STAGE_2, "râu ngô", "quả dâu", "rau củ", "/illustrations/items/bap-ngo.svg", "/illustrations/items/qua-nho.svg"),
        ("r/d/gi", STAGE_2, "rành mạch", "để dành", "cảm xúc", "/illustrations/items/quyen-sach.svg", "/illustrations/v39-expanded/v39-clay-piggy-bank.svg"),
        ("r/d/gi", STAGE_2, "rây bột", "dây thừng", "đồ bếp", "/illustrations/items/banh-giay.svg", "/illustrations/items/day-nhay.svg"),
        ("r/d/gi", STAGE_3, "giá rẻ", "hạt dẻ", "trái cây", "/illustrations/v39-expanded/v39-market-fruit-basket.svg", "/illustrations/items/hat-dau.svg"),
        ("r/d/gi", STAGE_3, "rễ cây", "dễ thương", "thiên nhiên", "/illustrations/items/cay-xanh.svg", "/illustrations/items/nu-cuoi.svg"),
        ("r/d/gi", STAGE_3, "rong biển", "lá dong", "cá và biển", "/illustrations/v40-mega/v40-coral-reef-turtle.svg", "/illustrations/items/banh-chung.svg"),
        ("r/d/gi", STAGE_3, "rương gỗ", "dương cầm", "nhà cửa", "/illustrations/items/hop-vuong.svg", "/illustrations/items/phong-nhac.svg"),

        # --- 8. NG / NGH Minimal Pairs & Orthography ("ng/ngh", 15 items: 4 S1 + 8 S2 + 3 S3) ---
        ("ng/ngh", STAGE_1, "nương ngô", "củ nghệ", "rau củ", "/illustrations/items/bap-ngo.svg", "/illustrations/v37-diverse/v37-ng-corn-turmeric.svg"),
        ("ng/ngh", STAGE_1, "con ngỗng", "chú nghé", "con vật", "/illustrations/items/ngong-trang.svg", "/illustrations/items/con-trau.svg"),
        ("ng/ngh", STAGE_1, "giấc ngủ", "nghỉ trưa", "thời gian", "/illustrations/items/cai-giuong.svg", "/illustrations/v40-mega/v40-grandma-story-hammock.svg"),
        ("ng/ngh", STAGE_1, "ngọn cỏ", "nghề gốm", "nghề nghiệp", "/illustrations/items/tham-co.svg", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg"),
        ("ng/ngh", STAGE_2, "đôi ngà", "nghe đàn", "con vật", "/illustrations/items/con-voi.svg", "/illustrations/v40-mega/v40-dan-bau-bamboo.svg"),
        ("ng/ngh", STAGE_2, "tiếng ngân", "nghiêng nón", "cảm xúc", "/illustrations/items/phong-nhac.svg", "/illustrations/v39-expanded/v39-woven-conical-hat.svg"),
        ("ng/ngh", STAGE_2, "vị ngọt", "nghệ thuật", "trường học", "/illustrations/items/keo.svg", "/illustrations/items/phong-ve.svg"),
        ("ng/ngh", STAGE_2, "ngăn bàn", "nghiêm túc", "đồ dùng học tập", "/illustrations/items/cai-ban.svg", "/illustrations/items/lop-hoc.svg"),
        ("ng/ngh", STAGE_2, "ngôi trường", "nghĩ ngợi", "trường học", "/illustrations/items/truong-hoc.svg", "/illustrations/v40-mega/v40-library-globe-books.svg"),
        ("ng/ngh", STAGE_2, "ngư dân", "nghỉ mát", "nghề nghiệp", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg", "/illustrations/v39-expanded/v39-seashell-beach.svg"),
        ("ng/ngh", STAGE_2, "ngắm trăng", "nghe chuyện", "gia đình", "/illustrations/v40-mega/v40-telescope-starry-sky.svg", "/illustrations/v40-mega/v40-grandma-story-hammock.svg"),
        ("ng/ngh", STAGE_2, "ngựa gỗ", "nghề mộc", "đồ chơi", "/illustrations/items/con-ngua.svg", "/illustrations/items/khoi-go.svg"),
        ("ng/ngh", STAGE_3, "ngũ quả", "nghỉ lễ", "mùa và lễ Tết", "/illustrations/items/mam-ngu.svg", "/illustrations/v40-mega/v40-tet-peach-blossom.svg"),
        ("ng/ngh", STAGE_3, "ngã ba", "nghé đồng", "vị trí và phương hướng", "/illustrations/items/con-duong.svg", "/illustrations/v37-diverse/v37-trch-buffalo-field.svg"),
        ("ng/ngh", STAGE_3, "ngọc trai", "nghiên mực", "cá và biển", "/illustrations/v39-expanded/v39-seashell-beach.svg", "/illustrations/items/but-muc.svg"),

        # --- 9. C / K / QU Minimal Pairs ("c/k/q", 14 items: 4 S1 + 7 S2 + 3 S3 — every pair contrasts C/K vs QU!) ---
        ("c/k/q", STAGE_1, "càng cua", "quả quýt", "cá và biển", "/illustrations/items/con-cua.svg", "/illustrations/items/qua-quyt.svg"),
        ("c/k/q", STAGE_1, "lưỡi kéo", "quạt giấy", "đồ dùng học tập", "/illustrations/items/keo-thu.svg", "/illustrations/items/cay-quat.svg"),
        ("c/k/q", STAGE_1, "cánh cửa", "quả dứa", "nhà cửa", "/illustrations/items/cua-chinh.svg", "/illustrations/items/qua-dua.svg"),
        ("c/k/q", STAGE_1, "cây cầu", "quả cân", "vị trí và phương hướng", "/illustrations/v39-expanded/v39-wooden-bridge-canal.svg", "/illustrations/items/khoi-cau.svg"),
        ("c/k/q", STAGE_2, "cá kiếm", "quả quất", "cá và biển", "/illustrations/items/ca-heo.svg", "/illustrations/items/cay-quat.svg"),
        ("c/k/q", STAGE_2, "kẹo lạc", "quả khế", "thức ăn", "/illustrations/ln-v1/ln-cu-lac.svg", "/illustrations/v39-expanded/v39-starfruit-tree.svg"),
        ("c/k/q", STAGE_2, "củ khoai", "quê ngoại", "rau củ", "/illustrations/items/khoai-lang.svg", "/illustrations/v40-mega/v40-grandma-story-hammock.svg"),
        ("c/k/q", STAGE_2, "kệ sách", "quầy bánh", "nhà cửa", "/illustrations/v40-mega/v40-library-globe-books.svg", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg"),
        ("c/k/q", STAGE_2, "treo cờ", "quạt máy", "trường học", "/illustrations/items/cot-co.svg", "/illustrations/items/quat-may.svg"),
        ("c/k/q", STAGE_2, "kỳ nhông", "quả đào", "con vật", "/illustrations/items/con-rua.svg", "/illustrations/items/qua-dao.svg"),
        ("c/k/q", STAGE_2, "cúc vàng", "quang gánh", "màu sắc", "/illustrations/items/hoa-cuc.svg", "/illustrations/v39-expanded/v39-market-fruit-basket.svg"),
        ("c/k/q", STAGE_3, "cây kim", "quả nhãn", "quần áo", "/illustrations/items/ao-len.svg", "/illustrations/v39-expanded/v39-market-fruit-basket.svg"),
        ("c/k/q", STAGE_3, "con kênh", "quanh đồi", "vị trí và phương hướng", "/illustrations/v39-expanded/v39-wooden-bridge-canal.svg", "/illustrations/v40-mega/v40-train-mountain-pass.svg"),
        ("c/k/q", STAGE_3, "kèn đồng", "quà xuân", "đồ chơi", "/illustrations/items/ken-nho.svg", "/illustrations/v40-mega/v40-tet-peach-blossom.svg"),

        # --- 10. Thanh Hỏi / Thanh Ngã True Minimal Pairs ("hỏi/ngã", 15 items: 4 S1 + 7 S2 + 4 S3 — 15/15 exact onset+rhyme!) ---
        ("hỏi/ngã", STAGE_1, "cổ áo", "cỗ Tết", "quần áo", "/illustrations/items/ao-so-mi.svg", "/illustrations/items/mam-ngu.svg"),
        ("hỏi/ngã", STAGE_1, "mở cổng", "mỡ hành", "nhà cửa", "/illustrations/items/cua-so.svg", "/illustrations/items/bat-pho.svg"),
        ("hỏi/ngã", STAGE_1, "vẻ đẹp", "vẽ tranh", "màu sắc", "/illustrations/items/nu-cuoi.svg", "/illustrations/items/giay-ve.svg"),
        ("hỏi/ngã", STAGE_1, "hộp sữa", "sửa xe", "đồ uống", "/illustrations/items/sua-tuoi.svg", "/illustrations/items/xe-dap.svg"),
        ("hỏi/ngã", STAGE_2, "đổ nước", "đỗ xanh", "đồ bếp", "/illustrations/items/binh-nuoc.svg", "/illustrations/items/hat-dau.svg"),
        ("hỏi/ngã", STAGE_2, "vỏ trứng", "võ thuật", "thức ăn", "/illustrations/items/trung-ga.svg", "/illustrations/items/tap-the-duc.svg"),
        ("hỏi/ngã", STAGE_2, "kẻ vạch", "kẽ lá", "đồ dùng học tập", "/illustrations/items/thuoc-ke.svg", "/illustrations/items/la-cay.svg"),
        ("hỏi/ngã", STAGE_2, "tỉnh táo", "bình tĩnh", "cảm xúc", "/illustrations/items/buoi-sang.svg", "/illustrations/items/vui-ve.svg"),
        ("hỏi/ngã", STAGE_2, "kỳ nghỉ", "suy nghĩ", "thời gian", "/illustrations/v40-mega/v40-camping-tent-pine.svg", "/illustrations/v40-mega/v40-library-globe-books.svg"),
        ("hỏi/ngã", STAGE_2, "kỷ niệm", "kỹ càng", "cảm xúc", "/illustrations/items/chuc-mung.svg", "/illustrations/v40-mega/v40-library-globe-books.svg"),
        ("hỏi/ngã", STAGE_2, "củ gừng", "sách cũ", "rau củ", "/illustrations/v40-mega/v40-vegetable-basket-harvest.svg", "/illustrations/items/quyen-sach.svg"),
        ("hỏi/ngã", STAGE_3, "ngả lưng", "ngã tư", "vị trí và phương hướng", "/illustrations/v40-mega/v40-grandma-story-hammock.svg", "/illustrations/items/con-duong.svg"),
        ("hỏi/ngã", STAGE_3, "một nửa", "thêm nữa", "số đếm", "/illustrations/ln-v1/ln-nua-cam.svg", "/illustrations/items/qua-cam.svg"),
        ("hỏi/ngã", STAGE_3, "số lẻ", "lẽ phải", "số đếm", "/illustrations/items/bang-cuu-chuong.svg", "/illustrations/items/chia-se.svg"),
        ("hỏi/ngã", STAGE_3, "bảo vệ", "bão biển", "thời tiết", "/illustrations/items/chiec-mu.svg", "/illustrations/items/song-bien.svg"),
    ]
    assert len(mp_specs) == 176, f"Expected 176 minimal-pair items, got {len(mp_specs)}"
    items: list[dict[str, Any]] = []
    for idx, (pair, stage, target, foil, topic, t_img, f_img) in enumerate(mp_specs, start=1):
        unit, _ = compute_unit_and_age_bands(stage, target)
        slug = f"v40-mp-{idx:03d}-{slugify_vi(target)}"
        items.append(
            {
                "slug": slug,
                "title": child_title(target),
                "targetText": target,
                "acceptedAnswers": [target],
                "contentUnit": unit,
                "curriculumStage": stage,
                "phonologicalPair": pair,
                "topic": topic,
                "promptImage": t_img,
                "dialoguePrompt": None,
                "minimalPairText": foil,
                "minimalPairImage": f_img,
                "dualDialect": False,
                "storyBranches": None,
            }
        )
    return items


# ============================================================================
# 5. 28 Interactive Branching Voice Stories Across All 10 Phoneme Groups
#    (STAGE_5_DIALOGUE_STORY; l/n:3, tr/ch:3, s/x:3, r/d/gi:3, ng/ngh:3,
#     c/k/q:3, hỏi/ngã:3, n/ng:3, t/c:2, m/p:2 = 28)
# ============================================================================
def build_branching_stories_28() -> list[dict[str, Any]]:
    story_specs: list[dict[str, Any]] = [
        # --- l/n (3) ---
        {
            "title": "Mùa xuân nở thắm cành đào",
            "targetText": "nụ đào nở đón xuân",
            "pair": "l/n",
            "topic": "mùa và lễ Tết",
            "img": "/illustrations/v40-mega/v40-tet-peach-blossom.svg",
            "prompt": "Cành đào trước hiên vừa hé nụ hồng tươi, bé chọn cắm bình gốm hay treo thiệp xuân?",
            "a": ("branch-a", "Cắm vào bình gốm", "cắm bình gốm", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg", "Cành đào khoe sắc hồng rạng rỡ trong chiếc bình gốm nâu ấm áp."),
            "b": ("branch-b", "Treo thiệp chúc Tết", "treo thiệp xuân", "/illustrations/v40-mega/v40-tet-peach-blossom.svg", "Những tấm thiệp nhỏ đung đưa trên nhánh đào gửi lời chúc bình an."),
        },
        {
            "title": "Lá vàng rơi bên gốc đa làng",
            "targetText": "lá thu rơi đầy lối nhỏ",
            "pair": "l/n",
            "topic": "thời tiết",
            "img": "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg",
            "prompt": "Chiều thu lá vàng rơi êm trên sân gạch, bé muốn nhặt lá ép sổ hay phụ bà quét lối?",
            "a": ("branch-a", "Nhặt lá vàng đẹp", "nhặt lá vàng", "/illustrations/v40-mega/v40-autumn-banyan-leaves.svg", "Chiếc lá vàng hình quạt nằm gọn trong trang sổ lưu niệm của bé."),
            "b": ("branch-b", "Quét sạch lối sân", "quét lối sân", "/illustrations/items/ngoi-nha.svg", "Khoảng sân gạch lại sạch thoáng đón làn gió heo may mát lành."),
        },
        {
            "title": "Vườn lan tím đón nắng mai",
            "targetText": "nhành lan nở dưới nắng",
            "pair": "l/n",
            "topic": "thiên nhiên",
            "img": "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg",
            "prompt": "Ngoài giàn hoa sau nhà lan tím đã bung cánh, bé chọn tưới phun sương hay vẽ tranh hoa?",
            "a": ("branch-a", "Tưới làn sương mát", "tưới giò lan", "/illustrations/v39-expanded/v39-garden-watering-can.svg", "Giọt sương trong veo đọng trên cánh lan tím lung linh dưới nắng."),
            "b": ("branch-b", "Vẽ bức tranh lan", "vẽ nhành lan", "/illustrations/items/giay-ve.svg", "Bức tranh hoa lan và đôi bướm vàng hiện lên thật mềm mại."),
        },

        # --- tr/ch (3) ---
        {
            "title": "Chuồn chuồn đậu bên đầm sen",
            "targetText": "chuồn chuồn đậu trên lá",
            "pair": "tr/ch",
            "topic": "côn trùng",
            "img": "/illustrations/v40-mega/v40-dragonfly-lotus-leaf.svg",
            "prompt": "Chú chuồn chuồn đỏ vừa đáp xuống tàu lá sen xanh, bé chọn quan sát khẽ hay chụp bức ảnh?",
            "a": ("branch-a", "Đứng yên ngắm khẽ", "ngắm chuồn chuồn", "/illustrations/v40-mega/v40-dragonfly-lotus-leaf.svg", "Đôi cánh mỏng tang ánh lên sắc nắng bên búp sen hồng thơm ngát."),
            "b": ("branch-b", "Đếm búp sen hồng", "đếm búp sen", "/illustrations/items/hoa-sen.svg", "Năm búp sen hồng vươn cao khỏi mặt nước phẳng lặng buổi sớm."),
        },
        {
            "title": "Đoàn tàu vượt đèo mây trắng",
            "targetText": "tàu chạy trên triền núi",
            "pair": "tr/ch",
            "topic": "phương tiện",
            "img": "/illustrations/v40-mega/v40-train-mountain-pass.svg",
            "prompt": "Đoàn tàu uốn lượn qua sườn đèo mây phủ, ngồi bên khung cửa bé thích ngắm mây hay nhìn rừng thông?",
            "a": ("branch-a", "Ngắm mây trắng trôi", "ngắm mây trôi", "/illustrations/items/dam-may.svg", "Những dải mây trắng bồng bềnh trôi ngang khung cửa toa tàu ấm áp."),
            "b": ("branch-b", "Nhìn đồi thông xanh", "nhìn rừng thông", "/illustrations/v40-mega/v40-camping-tent-pine.svg", "Rừng thông xanh biếc nối tiếp nhau trải dài suốt triền núi cao."),
        },
        {
            "title": "Trận bóng vui trên sân cỏ",
            "targetText": "nhóm trẻ chơi bóng chiều",
            "pair": "tr/ch",
            "topic": "hành động",
            "img": "/illustrations/v40-mega/v40-soccer-playground.svg",
            "prompt": "Quả bóng tròn lăn tới chân bé trước khung thành, bé chọn chuyền cho bạn hay sút vào gôn?",
            "a": ("branch-a", "Chuyền bóng cho bạn", "chuyền bóng nhanh", "/illustrations/v40-mega/v40-soccer-playground.svg", "Pha phối hợp đồng đội ăn ý khiến cả sân vỗ tay reo mừng."),
            "b": ("branch-b", "Sút thẳng khung thành", "sút bóng tròn", "/illustrations/items/qua-bong.svg", "Quả bóng bay gọn vào lưới trong tiếng cười giòn tan của cả đội."),
        },

        # --- s/x (3) ---
        {
            "title": "Xưởng gốm nhỏ bên bờ sông",
            "targetText": "xưởng gốm bên sông xanh",
            "pair": "s/x",
            "topic": "nghề nghiệp",
            "img": "/illustrations/v40-mega/v40-pottery-wheel-vase.svg",
            "prompt": "Được bác nghệ nhân hướng dẫn bên bàn xoay gốm, bé muốn nặn chiếc cốc xinh hay bình cắm hoa?",
            "a": ("branch-a", "Xoay chiếc cốc nhỏ", "nặn chiếc cốc", "/illustrations/items/coc-nuoc.svg", "Chiếc cốc đất nung tròn đều mang dấu tay khéo léo của bé."),
            "b": ("branch-b", "Tạo dáng bình hoa", "xoay bình sứ", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg", "Chiếc bình gốm thon cao được vẽ thêm đường viền sóng nước mềm mại."),
        },
        {
            "title": "Tiệm bánh sáng sớm thơm lừng",
            "targetText": "xửng bánh sáng bốc hơi",
            "pair": "s/x",
            "topic": "thức ăn",
            "img": "/illustrations/v40-mega/v40-bakery-steamed-bun.svg",
            "prompt": "Tiệm bánh đầu phố vừa mở nắp xửng tre thơm phức, bé chọn bánh bao sữa hay xôi đậu xanh?",
            "a": ("branch-a", "Chọn bánh bao sữa", "mua bánh sữa", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg", "Lớp vỏ bánh trắng xốp mềm ngọt vị sữa tươi ấm nóng buổi sớm."),
            "b": ("branch-b", "Chọn gói xôi xanh", "gói xôi xanh", "/illustrations/items/xoi-dau.svg", "Gói xôi lá chuối dẻo thơm mùi đậu xanh giúp bé no bụng tới trường."),
        },
        {
            "title": "Xe cứu hỏa giúp xóm nhỏ",
            "targetText": "xe cứu hỏa sẵn sàng",
            "pair": "s/x",
            "topic": "an toàn",
            "img": "/illustrations/v40-mega/v40-fire-truck-rescue.svg",
            "prompt": "Trong buổi học kỹ năng an toàn ở sân trường, chú lính cứu hỏa mời bé tìm hiểu thiết bị nào?",
            "a": ("branch-a", "Xem thang vươn cao", "xem chiếc thang", "/illustrations/v40-mega/v40-fire-truck-rescue.svg", "Chiếc thang kim loại vươn cao vững chãi giúp cứu hộ thật nhanh chóng."),
            "b": ("branch-b", "Nhớ số gọi khẩn", "nhớ số gọi", "/illustrations/items/truong-hoc.svg", "Cả lớp cùng ghi nhớ kỹ năng báo tin cho người lớn khi cần giúp đỡ."),
        },

        # --- r/d/gi (3) ---
        {
            "title": "Rùa biển dạo quanh san hô",
            "targetText": "rùa dạo dưới rặng biển",
            "pair": "r/d/gi",
            "topic": "cá và biển",
            "img": "/illustrations/v40-mega/v40-coral-reef-turtle.svg",
            "prompt": "Bạn rùa biển xanh đang bơi giữa làn nước trong, bạn sẽ ghé thăm khóm san hô hay đàn cá heo?",
            "a": ("branch-a", "Ghé rặng san hô", "thăm rặng biển", "/illustrations/v40-mega/v40-coral-reef-turtle.svg", "Khóm san hô đỏ cam đung đưa chào đón bạn rùa hiền lành."),
            "b": ("branch-b", "Bơi cùng cá heo", "dạo cùng cá", "/illustrations/items/ca-heo.svg", "Đàn cá heo vui tính rẽ sóng bơi song hành cùng rùa biển."),
        },
        {
            "title": "Rổ rau tươi mùa thu hoạch",
            "targetText": "rổ rau dựng giữa vườn",
            "pair": "r/d/gi",
            "topic": "rau củ",
            "img": "/illustrations/v40-mega/v40-vegetable-basket-harvest.svg",
            "prompt": "Mảnh vườn gia đình hôm nay rau củ tươi tốt quá, bé muốn hái cà chua đỏ hay nhổ củ cải giòn?",
            "a": ("branch-a", "Hái cà chua chín", "giữ rổ cà", "/illustrations/v40-mega/v40-vegetable-basket-harvest.svg", "Những quả cà chua căng mọng xếp đầy góc rổ tre đan khéo."),
            "b": ("branch-b", "Nhổ củ cải trắng", "rửa củ cải", "/illustrations/items/cu-cai.svg", "Củ cải trắng tinh được rửa sạch dưới vòi nước mát sau vườn."),
        },
        {
            "title": "Ong mật dạo vườn hướng dương",
            "targetText": "ong dạo giữa vườn dương",
            "pair": "r/d/gi",
            "topic": "thiên nhiên",
            "img": "/illustrations/v40-mega/v40-honeybee-sunflower.svg",
            "prompt": "Nắng sớm chiếu rực cánh đồng hoa hướng dương, chú ong nhỏ chọn góp mật ngọt hay gọi bướm vàng?",
            "a": ("branch-a", "Góp giọt mật thơm", "gom giọt mật", "/illustrations/v40-mega/v40-honeybee-sunflower.svg", "Chú ong chăm chỉ mang hương nắng ngọt lành về tổ ấm trên cành."),
            "b": ("branch-b", "Rủ bạn bướm vàng", "gọi bạn bướm", "/illustrations/v40-mega/v40-butterfly-orchid-garden.svg", "Ong và bướm cùng bay lượn rộn ràng trên thảm hoa vàng rực."),
        },

        # --- ng/ngh (3) ---
        {
            "title": "Nghe tiếng đàn bầu ngân vang",
            "targetText": "bé nghe tiếng đàn ngân",
            "pair": "ng/ngh",
            "topic": "trường học",
            "img": "/illustrations/v40-mega/v40-dan-bau-bamboo.svg",
            "prompt": "Trong phòng âm nhạc có cây đàn bầu một dây độc đáo, bé chọn lắng nghe giai điệu hay gõ phách tre?",
            "a": ("branch-a", "Lắng nghe dây ngân", "nghe đàn ngân", "/illustrations/v40-mega/v40-dan-bau-bamboo.svg", "Một sợi dây đàn ngân lên cung bậc trong trẻo thiết tha của quê hương."),
            "b": ("branch-b", "Gõ nhịp phách tre", "giữ nhịp nghe", "/illustrations/items/phong-nhac.svg", "Tiếng phách tre giòn giã hòa quyện cùng khúc dân ca êm đềm."),
        },
        {
            "title": "Bác sĩ khám cho gấu bông",
            "targetText": "bé dùng ống nghe khám",
            "pair": "ng/ngh",
            "topic": "cơ thể",
            "img": "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg",
            "prompt": "Đóng vai bác sĩ nhí ân cần bên bạn gấu bông, bé muốn đặt ống nghe nhịp tim hay đo chiều cao?",
            "a": ("branch-a", "Đặt ống nghe êm", "nghe nhịp thở", "/illustrations/v40-mega/v40-doctor-stethoscope-bear.svg", "Bé mỉm cười dặn bạn gấu bông uống đủ nước ấm và ngủ đúng giờ."),
            "b": ("branch-b", "Đo chiều cao mới", "ngắm thước đo", "/illustrations/items/thuoc-ke.svg", "Bạn gấu bông ngồi thẳng lưng đo chiều cao thật ngoan ngoãn."),
        },
        {
            "title": "Ngọn hải đăng đêm trăng sáng",
            "targetText": "ngọn đèn biển ngời sáng",
            "pair": "ng/ngh",
            "topic": "vị trí và phương hướng",
            "img": "/illustrations/v40-mega/v40-sailboat-lighthouse.svg",
            "prompt": "Từ mũi đá cao nhìn ra mặt biển mênh mông, ngọn hải đăng soi lối cho thuyền buồm hay tàu cá?",
            "a": ("branch-a", "Soi cánh buồm cam", "ngắm thuyền ngang", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg", "Chiếc thuyền buồm cam theo ánh đèn cập bến cảng bình yên."),
            "b": ("branch-b", "Đón đoàn tàu cá", "nghỉ bến cảng", "/illustrations/items/ben-cang.svg", "Đoàn tàu đánh cá nối đuôi nhau trở về bến trong ánh bình minh."),
        },

        # --- c/k/q (3) ---
        {
            "title": "Quả địa cầu góc thư viện",
            "targetText": "bé quay quả địa cầu",
            "pair": "c/k/q",
            "topic": "đồ dùng học tập",
            "img": "/illustrations/v40-mega/v40-library-globe-books.svg",
            "prompt": "Ngồi bên bàn gỗ thư viện cùng quả địa cầu xanh, bé muốn tìm dải đất quê hương hay đọc sách biển?",
            "a": ("branch-a", "Tìm quê hương mình", "kiếm quê hương", "/illustrations/v40-mega/v40-library-globe-books.svg", "Ngón tay nhỏ chỉ đúng dải đất hình chữ S thân thương bên biển Đông."),
            "b": ("branch-b", "Mở cuốn sách biển", "coi quyển sách", "/illustrations/items/quyen-sach.svg", "Trang sách mở ra đại dương bao la với san hô và cá voi xanh."),
        },
        {
            "title": "Kính thiên văn ngắm bầu trời",
            "targetText": "qua kính ngắm trăng sao",
            "pair": "c/k/q",
            "topic": "thời gian",
            "img": "/illustrations/v40-mega/v40-telescope-starry-sky.svg",
            "prompt": "Đêm quang mây bố đặt kính thiên văn ngoài ban công, bé muốn nhìn vầng trăng khuyết hay chòm sao Bắc Đẩu?",
            "a": ("branch-a", "Nhìn vầng trăng khuyết", "coi trăng khuyết", "/illustrations/v40-mega/v40-telescope-starry-sky.svg", "Ánh trăng vàng dịu hiện lên rõ nét như chiếc thuyền nhỏ giữa trời đêm."),
            "b": ("branch-b", "Tìm chòm sao sáng", "kiếm chòm sao", "/illustrations/items/ngoi-sao.svg", "Bảy ngôi sao lấp lánh xếp thành hình chiếc gàu nhỏ trên nền trời thẳm."),
        },
        {
            "title": "Cầu vồng bên dòng thác trắng",
            "targetText": "cầu vồng qua khe núi",
            "pair": "c/k/q",
            "topic": "màu sắc",
            "img": "/illustrations/v40-mega/v40-rainbow-waterfall.svg",
            "prompt": "Nắng lên sau mưa chiếu qua màn nước thác đổ, bé muốn đếm bảy sắc cầu vồng hay nghe suối ca?",
            "a": ("branch-a", "Đếm bảy sắc màu", "kể bảy màu", "/illustrations/v40-mega/v40-rainbow-waterfall.svg", "Đỏ cam vàng lục lam chàm tím nối nhau bắc nhịp cầu lung linh."),
            "b": ("branch-b", "Nghe tiếng thác ca", "quanh bờ suối", "/illustrations/items/con-suoi.svg", "Làn hơi nước mát rượi tỏa khắp bờ cỏ xanh làm ai cũng sảng khoái."),
        },

        # --- hỏi/ngã (3) ---
        {
            "title": "Chiếc võng tre trưa hè mát",
            "targetText": "bà kể cổ tích hay",
            "pair": "hỏi/ngã",
            "topic": "gia đình",
            "img": "/illustrations/v40-mega/v40-grandma-story-hammock.svg",
            "prompt": "Trưa hè gió thổi đưa nhịp võng kẽo kẹt bên hiên, bé thích nghe bà kể cổ tích hay hát ru êm?",
            "a": ("branch-a", "Nghe chuyện cổ tích", "kể cổ tích", "/illustrations/v40-mega/v40-grandma-story-hammock.svg", "Câu chuyện cây khế ngọt làm đôi mắt bé ánh lên niềm vui thích."),
            "b": ("branch-b", "Nghe khúc hát ru", "ngủ giấc trưa", "/illustrations/items/cai-giuong.svg", "Lời ru trầm bổng của bà đưa bé vào giấc ngủ trưa mát lành."),
        },
        {
            "title": "Buổi cắm trại giữa đồi thông",
            "targetText": "cả tổ mở trại xuân",
            "pair": "hỏi/ngã",
            "topic": "thiên nhiên",
            "img": "/illustrations/v40-mega/v40-camping-tent-pine.svg",
            "prompt": "Đến bãi cỏ phẳng giữa rừng thông xanh mát, nhóm bạn nhỏ chọn trải thảm dã ngoại hay nhặt quả thông?",
            "a": ("branch-a", "Trải thảm nghỉ ngơi", "trải thảm cỏ", "/illustrations/v40-mega/v40-camping-tent-pine.svg", "Tấm thảm vải kẻ ô được trải phẳng phiu dưới bóng thông râm mát."),
            "b": ("branch-b", "Nhặt quả thông khô", "bỏ giỏ mây", "/illustrations/items/khu-rung.svg", "Những quả thông nâu xinh xắn được xếp vào giỏ làm đồ thủ công."),
        },
        {
            "title": "Hải đăng chỉ hướng biển khơi",
            "targetText": "thủy thủ giữ vững lái",
            "pair": "hỏi/ngã",
            "topic": "nghề nghiệp",
            "img": "/illustrations/v40-mega/v40-sailboat-lighthouse.svg",
            "prompt": "Chiếc thuyền buồm nhỏ chuẩn bị rời bến ra khơi, chú thủy thủ kiểm tra cánh buồm hay xem hải đồ?",
            "a": ("branch-a", "Mở rộng cánh buồm", "chỉnh cánh buồm", "/illustrations/v40-mega/v40-sailboat-lighthouse.svg", "Cánh buồm căng gió đưa con thuyền lướt nhẹ trên sóng biếc."),
            "b": ("branch-b", "Xem kỹ bản đồ", "giữ bản đồ", "/illustrations/v39-expanded/v39-compass-treasure-map.svg", "Tấm hải đồ và chiếc la bàn giúp thuyền đi đúng hướng an toàn."),
        },

        # --- n/ng (3) ---
        {
            "title": "Bàn xoay gốm làng Bát Tràng",
            "targetText": "bàn gốm quay tròn sáng",
            "pair": "n/ng",
            "topic": "hình khối",
            "img": "/illustrations/v40-mega/v40-pottery-wheel-vase.svg",
            "prompt": "Khối đất sét mềm đang xoay tròn trên bàn gỗ, bé muốn trang trí viền sóng hay chấm hoa tròn?",
            "a": ("branch-a", "Vẽ đường viền sóng", "viền sóng ngang", "/illustrations/v40-mega/v40-pottery-wheel-vase.svg", "Đường lượn sóng mềm chạy quanh thân bình trông thật sinh động."),
            "b": ("branch-b", "Chấm bông hoa tròn", "chấm bông tròn", "/illustrations/items/hinh-tron.svg", "Những hình tròn nhỏ nối tiếp tạo thành vòng hoa xinh quanh miệng bình."),
        },
        {
            "title": "Đàn chim én lượn trên đồng",
            "targetText": "đàn én lượn ngang đồng",
            "pair": "n/ng",
            "topic": "chim",
            "img": "/illustrations/items/chim-en.svg",
            "prompt": "Sáng xuân ấm áp đàn chim én chao liệng trên cánh đồng, đàn én sẽ đậu trên cành đào hay mái ngói?",
            "a": ("branch-a", "Đậu nhánh đào xuân", "bên nhánh xuân", "/illustrations/v40-mega/v40-tet-peach-blossom.svg", "Chim én hót líu lo bên những cánh đào hồng phấn đón Tết về."),
            "b": ("branch-b", "Đậu trên mái ngói", "trên hiên thoáng", "/illustrations/items/mai-ngoi.svg", "Đàn én ríu rít dưới hiên nhà báo hiệu một năm mới an lành."),
        },
        {
            "title": "Đèn bàn sáng góc học bài",
            "targetText": "ánh đèn sáng bàn con",
            "pair": "n/ng",
            "topic": "nhà cửa",
            "img": "/illustrations/items/den-ban.svg",
            "prompt": "Buổi tối bé bật ngọn đèn vàng ấm áp ở góc học tập, bé chọn ôn bài đọc hay xếp vở gọn?",
            "a": ("branch-a", "Ôn bài thơ mới", "ôn vần thơ", "/illustrations/items/bai-tho.svg", "Giọng đọc vang rõ từng tiếng làm mẹ ngồi cạnh mỉm cười khen ngợi."),
            "b": ("branch-b", "Xếp chồng vở ngay", "xếp chồng trang", "/illustrations/items/quyen-vo.svg", "Góc bàn học ngăn nắp giúp bé tìm sách bút thật nhanh mỗi sáng."),
        },

        # --- t/c (2) ---
        {
            "title": "Hạt giống nảy mầm vườn trường",
            "targetText": "hạt mầm mọc xanh tốt",
            "pair": "t/c",
            "topic": "trường học",
            "img": "/illustrations/v39-expanded/v39-garden-watering-can.svg",
            "prompt": "Chậu đậu xanh ở góc thiên nhiên của lớp đã nhú lá non, bé chọn tưới nước mát hay đặt ra nắng?",
            "a": ("branch-a", "Tưới giọt nước mát", "tưới nước mát", "/illustrations/v39-expanded/v39-garden-watering-can.svg", "Đất ẩm mềm giúp rễ cây hút nước để đôi lá non xanh mướt."),
            "b": ("branch-b", "Đặt cạnh bệ nắng", "đặt góc nắng", "/illustrations/items/cua-so.svg", "Ánh nắng ban mai ấm áp giúp mầm cây vươn thẳng cứng cáp."),
        },
        {
            "title": "Bác sĩ dặn giữ mắt sáng",
            "targetText": "bác dặn giữ đôi mắt",
            "pair": "t/c",
            "topic": "cơ thể",
            "img": "/illustrations/items/doi-mat.svg",
            "prompt": "Sau khi đọc truyện tranh suốt hai mươi phút, bé nhớ làm gì để đôi mắt được nghỉ ngơi khỏe mạnh?",
            "a": ("branch-a", "Nhìn cây xanh xa", "ngước mắt nhìn", "/illustrations/items/cay-xanh.svg", "Nhìn ra tán cây xanh ngoài khung cửa giúp đôi mắt dịu mát ngay."),
            "b": ("branch-b", "Chớp mắt thư giãn", "nhắm mắt nghỉ", "/illustrations/items/doi-mat.svg", "Đôi mắt được thư giãn nhẹ nhàng để luôn tinh anh mỗi ngày."),
        },

        # --- m/p (2) ---
        {
            "title": "Họp nhóm dựng lều rừng thông",
            "targetText": "nhóm bạn tập cắm lều",
            "pair": "m/p",
            "topic": "cảm xúc",
            "img": "/illustrations/v40-mega/v40-camping-tent-pine.svg",
            "prompt": "Trong ngày hội dã ngoại cuối học kỳ, nhóm bạn cùng hợp sức đóng cọc lều hay xếp hộp quà?",
            "a": ("branch-a", "Cùng đóng cọc lều", "giúp cắm lều", "/illustrations/v40-mega/v40-camping-tent-pine.svg", "Chiếc lều cam dựng lên vững vàng nhờ tinh thần đoàn kết của cả nhóm."),
            "b": ("branch-b", "Xếp hộp bánh cam", "gắp hộp bánh", "/illustrations/v40-mega/v40-bakery-steamed-bun.svg", "Mọi người quây quần chia sẻ những chiếc bánh thơm trong tiếng cười vui."),
        },
        {
            "title": "Tập gấp trang phục gọn gàng",
            "targetText": "em gấp nếp áo ấm",
            "pair": "m/p",
            "topic": "quần áo",
            "img": "/illustrations/items/ao-khoac.svg",
            "prompt": "Quần áo phơi nắng đã khô thơm phức mùi nắng mới, bé phụ mẹ gấp áo len hay xếp cặp tất?",
            "a": ("branch-a", "Gấp áo len mềm", "gấp tấm áo", "/illustrations/items/ao-len.svg", "Chiếc áo len được gấp vuông vức đặt ngay ngắn vào ngăn tủ gỗ."),
            "b": ("branch-b", "Ghép từng đôi tất", "xếp cặp tất", "/illustrations/items/doi-tat.svg", "Từng đôi tất nhỏ được ghép đúng màu trông thật xinh xắn gọn gàng."),
        },
    ]
    assert len(story_specs) == 28, f"Expected 28 branching stories, got {len(story_specs)}"
    items: list[dict[str, Any]] = []
    for idx, sp in enumerate(story_specs, start=1):
        target = sp["targetText"]
        ba_id, ba_lbl, ba_txt, ba_img, ba_out = sp["a"]
        bb_id, bb_lbl, bb_txt, bb_img, bb_out = sp["b"]
        slug = f"v40-story-{idx:02d}-{slugify_vi(target)[:32].rstrip('-')}"
        target_stripped_accented = {
            strip_diacritics(tok)
            for tok in target.split()
            if strip_diacritics(tok) != tok
        }
        acc = [target]
        for cand in (ba_txt, bb_txt):
            if (
                cand not in acc
                and not any(tok in target_stripped_accented for tok in cand.split())
                and validate_accepted_answers_rule3(target, [*acc, cand]) is None
            ):
                acc.append(cand)
        unit, _ = compute_unit_and_age_bands(STAGE_5, target)
        items.append(
            {
                "slug": slug,
                "title": sp["title"].strip(),
                "targetText": target,
                "acceptedAnswers": acc,
                "contentUnit": unit,
                "curriculumStage": STAGE_5,
                "phonologicalPair": sp["pair"],
                "topic": sp["topic"],
                "promptImage": sp["img"],
                "dialoguePrompt": sp["prompt"].strip(),
                "minimalPairText": None,
                "minimalPairImage": None,
                "dualDialect": False,
                "storyBranches": [
                    {
                        "id": ba_id,
                        "label": ba_lbl,
                        "targetText": ba_txt,
                        "promptImage": ba_img,
                        "outcomeText": ba_out,
                    },
                    {
                        "id": bb_id,
                        "label": bb_lbl,
                        "targetText": bb_txt,
                        "promptImage": bb_img,
                        "outcomeText": bb_out,
                    },
                ],
            }
        )
    return items


# ============================================================================
# 6. 626 Mined `Curriculum 10k` Pure Roots + Folk Rhymes (Đồng dao) +
#    Compound Vocabulary + Carrier Sentences + Polite Daily Dialogues
#    Exact Stage Quotas: 64 S1 + 86 S2 + 194 S3 + 185 S4 + 97 S5 = 626
#    (Bringing Grand Total to S1:140, S2:220, S3:280, S4:220, S5:140 = 1,000!)
# ============================================================================
SKIP_TRUNCATED_10K: set[str] = {
    "xe đồ", "chim thiên", "chim gõ", "kéo thủ", "mũ rộng", "áo sơ", "mâm ngũ", "chào ấm",
}

NATURAL_3W_MODIFIERS_WHITELIST: set[str] = {
    "nhỏ", "xinh", "ngoan", "hiền", "mới", "sạch", "thơm", "ngọt", "mát", "ấm",
    "xanh", "đỏ", "vàng", "trắng", "hồng", "tươi", "sáng", "tròn", "vuông", "cao",
}


def build_handcrafted_s3_s4_s5() -> tuple[
    list[tuple[str, str]],
    list[tuple[str, str]],
    list[tuple[str, str, str]],
]:
    """Returns handcrafted (topic, target) for S3 and S4, and (topic, target, dialoguePrompt) for S5."""
    # --- 105 AuthenticSTAGE_5 Polite Daily Dialogues across all 30 topics ---
    s5_bank: list[tuple[str, str, str]] = [
        ("con vật", "chú thỏ trắng ăn cà rốt tươi", "Trong vườn thú thiếu nhi sáng nay, bé thấy chú thỏ trắng đang nhấm nháp món gì?"),
        ("con vật", "đàn voi bước chậm bên bờ suối", "Xem tranh rừng xanh Tây Nguyên, bé thấy đàn voi đang dạo bước ở đâu?"),
        ("con vật", "chú sóc nâu chuyền cành thoăn thoắt", "Trên tán cây dẻ cao trong công viên, chú sóc nhỏ di chuyển thế nào?"),
        ("con vật", "ngựa gỗ lắc lư làm em thích", "Ở góc sân chơi nhà trẻ, món đồ hình con vật nào làm em bé cười vui?"),
        ("côn trùng", "ong mật bay về tổ trên cây", "Khi chiều buông xuống bên vườn nhãn, đàn ong chăm chỉ bay về đâu nghỉ ngơi?"),
        ("côn trùng", "bọ rùa đậu trên nhành lá non", "Nhìn qua kính lúp nhỏ ngoài vườn trường, bé phát hiện bạn bọ rùa ở đâu?"),
        ("côn trùng", "dế mèn ngân vang dưới thảm cỏ", "Đêm trăng hè yên tĩnh ngoài hiên quê, tiếng kêu trong trẻo phát ra từ đâu?"),
        ("chim", "chim bồ câu sà xuống sân gạch", "Buổi sáng ông rải hạt thóc vàng ngoài sân, đàn chim nào bay xuống mổ thóc?"),
        ("chim", "chim chào mào hót trên cành bưởi", "Giữa khu vườn tỏa hương hoa trắng, bé nghe tiếng chim nào hót líu lo?"),
        ("chim", "chim én chao nghiêng đón gió xuân", "Nhìn lên bầu trời tháng giêng ấm áp, cánh chim nào báo tin mùa xuân về?"),
        ("chim", "đàn vịt bơi nối đuôi mặt hồ", "Bên bờ hồ trong xanh đầu xóm, đàn vịt con bơi theo mẹ như thế nào?"),
        ("cá và biển", "đàn cá chép quẫy dưới ao sen", "Đứng trên cầu tre nhìn xuống mặt ao, bé thấy đàn cá chép đang làm gì?"),
        ("cá và biển", "thuyền buồm lướt êm trên sóng biếc", "Từ bờ cát trắng nhìn ra khơi xa, chiếc thuyền buồm di chuyển ra sao?"),
        ("cá và biển", "con thích ngắm sao biển năm cánh", "Dạo bước bên bờ biển buổi bình minh, bé thích ngắm sinh vật biển nào nhất?"),
        ("trái cây", "mẹ bổ dưa hấu mời cả nhà", "Trưa hè nóng nực đi học về, mẹ chuẩn bị món quả mát lành nào cho cả nhà?"),
        ("trái cây", "múi bưởi hồng ngọt thanh mát dịu", "Khi thưởng thức đĩa bưởi đào bà gọt, bé cảm nhận hương vị thế nào?"),
        ("trái cây", "con xếp táo chín vào khay gỗ", "Phụ mẹ bày bàn ăn nhẹ chiều chủ nhật, bé đặt những quả táo ở đâu?"),
        ("rau củ", "bắp ngô luộc thơm mùi đồng nội", "Mẹ vừa vớt nồi bắp mới hái trên nương, hương thơm của bắp thế nào nhỉ?"),
        ("rau củ", "canh bí đỏ nấu tôm ngọt lành", "Trong bữa trưa ở trường mầm non, món canh rau củ nào bé ăn hết veo?"),
        ("rau củ", "con tưới luống rau muống xanh non", "Mỗi chiều mát cầm bình tưới nhỏ ra vườn, bé chăm sóc luống rau nào?"),
        ("thức ăn", "bát phở bò thơm lừng buổi sáng", "Sáng cuối tuần cả nhà đi ăn điểm tâm, món ăn nóng hổi nào bốc khói thơm?"),
        ("thức ăn", "bánh chưng xanh dẻo thơm mùi lá", "Ngày Tết mở lớp lá dong xanh mướt, chiếc bánh truyền thống có hương vị gì?"),
        ("thức ăn", "con ăn gọn gàng không rơi vãi", "Khi ngồi vào bàn ăn cùng gia đình, bé giữ thói quen ăn uống lịch sự thế nào?"),
        ("đồ uống", "nước dừa xiêm mát ngọt ngày hè", "Giữa buổi trưa nắng vàng ở quê ngoại, thức uống tự nhiên nào làm dịu cơn khát?"),
        ("đồ uống", "mỗi sáng con uống một cốc sữa", "Trước khi đeo cặp sách tới lớp học, bé uống gì để có nhiều năng lượng?"),
        ("đồ uống", "con rót trà ấm mời ông nội", "Sau bữa tối ông ngồi đọc báo ở phòng khách, bé lễ phép chăm sóc ông ra sao?"),
        ("màu sắc", "con tô mặt trời màu cam ấm", "Khi vẽ bức tranh bình minh trên biển, bé chọn bút màu nào cho ông mặt trời?"),
        ("màu sắc", "lá cây xanh mướt sau cơn mưa", "Nhìn hàng cây trước cổng trường vừa tắm mưa xong, màu lá trông thế nào?"),
        ("màu sắc", "hoa cúc nở rực sắc vàng tươi", "Mùa thu về trên lối nhỏ công viên, khóm hoa cúc khoe sắc màu gì đẹp mắt?"),
        ("hình khối", "chiếc đồng hồ treo tường hình tròn", "Ngước nhìn lên bức tường lớp học, chiếc đồng hồ chỉ giờ có hình dạng gì?"),
        ("hình khối", "khăn tay của em gấp hình vuông", "Sau khi giặt sạch và phơi khô, bé gấp chiếc khăn tay thành hình khối nào?"),
        ("hình khối", "mái nhà nhỏ giống hình tam giác", "Khi ghép các mảnh gỗ màu trên bàn, bé dùng hình gì để làm mái ngói?"),
        ("số đếm", "bàn tay xinh xòe năm ngón đều", "Giơ một bàn tay lên tập múa cùng cô giáo, bé đếm được mấy ngón tay?"),
        ("số đếm", "một tuần lễ có đủ bảy ngày", "Nhìn tờ lịch treo tường cùng bố mỗi tối, bé biết một tuần gồm mấy ngày?"),
        ("số đếm", "con xếp mười quyển truyện lên kệ", "Dọn lại tủ sách thiếu nhi cuối tuần, bé đếm có bao nhiêu quyển truyện tranh?"),
        ("gia đình", "tối tối cả nhà cùng đọc sách", "Sau bữa cơm chiều ấm cúng bên nhau, gia đình bé thường quây quần làm gì?"),
        ("gia đình", "con chúc ông bà luôn mạnh khỏe", "Nhân dịp đầu xuân năm mới sum vầy, bé chắp tay chúc ông bà điều gì tốt đẹp?"),
        ("gia đình", "chị gái chỉ em xếp hạc giấy", "Giờ chơi buổi chiều trong phòng riêng, hai chị em cùng nhau làm món đồ chơi gì?"),
        ("gia đình", "con ôm mẹ trước giờ đi ngủ", "Khi đèn ngủ vàng dịu vừa bật sáng, bé thể hiện tình cảm với mẹ thế nào?"),
        ("cơ thể", "con rửa tay bằng xà phòng thơm", "Trước giờ ăn cơm và sau khi chơi ngoài sân, bé giữ đôi tay sạch thế nào?"),
        ("cơ thể", "tối nào con cũng chải răng sạch", "Để nụ cười luôn tươi tắn trắng sáng, trước khi đi ngủ bé nhớ làm việc gì?"),
        ("cơ thể", "đôi chân khỏe bước đều tới lớp", "Trên con đường rợp bóng cây mỗi sáng, đôi chân bé bước đi ra sao?"),
        ("quần áo", "con quàng khăn ấm khi gió lạnh", "Sáng mùa đông gió heo may thổi se lạnh, mẹ nhắc bé mang thêm gì quanh cổ?"),
        ("quần áo", "em tự cài cúc áo ngay ngắn", "Tập thói quen tự lập mỗi buổi sáng thức dậy, bé mặc áo sơ mi thế nào?"),
        ("quần áo", "con xếp đôi giày lên kệ gỗ", "Khi đi học về bước qua bậc cửa chính, bé cất đôi giày nhỏ ở đâu cho gọn?"),
        ("đồ dùng học tập", "con gọt bút chì vẽ đường thẳng", "Chuẩn bị cho tiết mỹ thuật sáng thứ hai, bé chăm chút cây bút chì ra sao?"),
        ("đồ dùng học tập", "em bọc bìa giữ quyển vở mới", "Nhận những quyển vở thơm mùi giấy đầu năm, bé làm gì để vở luôn phẳng đẹp?"),
        ("đồ dùng học tập", "dùng xong con đậy nắp hộp màu", "Sau khi tô xong bức tranh phong cảnh, bé bảo quản hộp bút màu thế nào?"),
        ("đồ chơi", "hai bạn thay phiên chơi cầu trượt", "Ở sân chơi công viên đông các bạn nhỏ, chúng mình chơi cầu trượt văn minh ra sao?"),
        ("đồ chơi", "chơi xong con thu gọn khối gỗ", "Khi kết thúc giờ ghép lâu đài trên thảm, bé cất các khối gỗ đi đâu?"),
        ("đồ chơi", "cánh quạt tre quay tít đón gió", "Cầm chiếc chong chóng chạy dọc bờ đê thoáng đãng, bé thấy cánh quạt quay thế nào?"),
        ("nhà cửa", "con mở rèm đón nắng vào phòng", "Mỗi sớm thức dậy nghe tiếng chim hót ngoài hiên, bé làm gì cho căn phòng sáng sủa?"),
        ("nhà cửa", "phòng ngủ gọn gàng chăn gấp phẳng", "Bước vào góc phòng riêng của bé ngoan, mọi người thấy chiếc giường được dọn thế nào?"),
        ("nhà cửa", "con lau bàn khách giúp bố mẹ", "Chuẩn bị đón cô chú tới chơi cuối tuần, bé cầm khăn mềm phụ bố mẹ việc gì?"),
        ("đồ bếp", "con bưng bát canh bằng hai tay", "Khi phụ mẹ dọn mâm cơm ấm nóng, bé cầm bát đũa cẩn thận như thế nào?"),
        ("đồ bếp", "mẹ đun ấm nước pha trà hoa", "Trong gian bếp sạch sẽ buổi sáng sớm, mẹ đang chuẩn bị ấm nước để làm gì?"),
        ("đồ bếp", "ăn xong con mang bát ra bồn", "Sau khi thưởng thức hết bữa cơm gia đình, bé tự giác phụ giúp việc bếp ra sao?"),
        ("phương tiện", "con ngồi yên khi đi xe buýt", "Khi cùng mẹ lên chuyến xe buýt tới bảo tàng, bé giữ trật tự trên ghế thế nào?"),
        ("phương tiện", "ba đạp xe chở bé dạo hồ", "Chiều mát cuối tuần quanh bờ hồ lộng gió, hai ba con dạo chơi bằng phương tiện gì?"),
        ("phương tiện", "tàu thủy rẽ sóng cập bến cảng", "Đứng ở bến cảng nhìn ra cửa biển rộng, bé thấy con tàu lớn tiến vào ra sao?"),
        ("thời tiết", "sau cơn mưa trời hửng nắng tươi", "Mây xám vừa tan hết trên bầu trời chiều, thời tiết chuyển sang khung cảnh thế nào?"),
        ("thời tiết", "sáng sớm sương đọng trên ngọn cỏ", "Bước ra vườn lúc mặt trời vừa ló rạng, bé thấy gì lấp lánh trên thảm cỏ xanh?"),
        ("thời tiết", "ra nắng con đội mũ rộng vành", "Trưa hè nắng chói chang khi đi dạo biển, bé đội gì trên đầu để che mát?"),
        ("thiên nhiên", "dòng suối nhỏ chảy qua khe đá", "Trong chuyến dã ngoại thăm rừng quốc gia, bé nghe tiếng suối chảy ở đâu?"),
        ("thiên nhiên", "con không bẻ cành hái hoa công viên", "Dạo chơi giữa vườn hoa rực rỡ sắc màu, bé nhớ giữ gìn cây cảnh thế nào?"),
        ("thiên nhiên", "hàng dừa xanh nghiêng bóng bên sông", "Về thăm miền quê sông nước hiền hòa, bé thấy hàng cây nào soi bóng xuống dòng sông?"),
        ("mùa và lễ Tết", "cả nhà đi chợ hoa ngày Tết", "Những ngày cuối tháng chạp rộn ràng sắc xuân, gia đình bé cùng đi đâu chọn đào quất?"),
        ("mùa và lễ Tết", "đêm Trung thu rước đèn phá cỗ", "Vào đêm rằm tháng tám trăng tròn vành vạnh, các bạn nhỏ trong xóm vui hội gì?"),
        ("mùa và lễ Tết", "mùa hạ về hoa phượng nở thắm", "Khi tiếng ve ngân vang khắp sân trường tháng năm, loài hoa nào nở rực góc sân?"),
        ("cảm xúc", "con rất vui khi được khen ngoan", "Khi cô giáo tặng bông hoa khen ngợi cuối tuần, trong lòng bé cảm thấy thế nào?"),
        ("cảm xúc", "em bình tĩnh hít sâu thở đều", "Mỗi khi chuẩn bị đứng lên đọc thơ trước lớp, bé giữ hơi thở thế nào cho tự tin?"),
        ("cảm xúc", "con an ủi khi bạn buồn lòng", "Thấy bạn cùng bàn lỡ làm rơi hộp bút, bé đến bên giúp nhặt và chia sẻ ra sao?"),
        ("hành động", "sáng sớm con vươn vai tập khỏe", "Vừa bước xuống giường đón ánh bình minh, bé vận động cơ thể thế nào cho sảng khoái?"),
        ("hành động", "hai tay con vỗ theo nhịp hát", "Trong giờ âm nhạc vui nhộn cùng cả lớp, đôi bàn tay bé hòa nhịp ra sao?"),
        ("hành động", "con bước nhẹ khi qua thư viện", "Đi ngang phòng đọc sách yên tĩnh của trường, bé chú ý bước chân thế nào?"),
        ("nghề nghiệp", "chú công nhân xây ngôi trường mới", "Nhìn công trường đang hoàn thiện dãy lớp học khang trang, ai là người xây nên những bức tường vững chãi?"),
        ("nghề nghiệp", "cô thợ may khâu chiếc áo xinh", "Nhờ bàn tay khéo léo bên chiếc máy may, ai đã may cho bé bộ đồng phục mới?"),
        ("nghề nghiệp", "bác nông dân gặt lúa chín vàng", "Trên cánh đồng tháng mười thơm mùi lúa mới, ai đang chăm chỉ thu hoạch mùa vàng?"),
        ("trường học", "con giơ tay xin phép phát biểu", "Khi biết câu trả lời cho đố vui của cô giáo, bé làm động tác gì thật lễ phép?"),
        ("trường học", "giờ ra chơi chúng em nhảy dây", "Tiếng trống báo hiệu giờ giải lao vừa vang lên, nhóm bạn ngoài sân trường cùng chơi gì?"),
        ("trường học", "con giữ bảng lớp luôn sạch phấn", "Đến phiên trực nhật giúp cô giáo cuối buổi học, bé chăm chút tấm bảng đen ra sao?"),
        ("vị trí và phương hướng", "thư viện nằm ở tầng hai trường", "Bạn mới hỏi đường lên phòng đọc sách thiếu nhi, bé chỉ vị trí thư viện ở đâu?"),
        ("vị trí và phương hướng", "cây bàng đứng bên phải cổng trường", "Nhìn từ ngoài đường bước vào sân trường quen thuộc, tán cây bàng tỏa bóng phía nào?"),
        ("vị trí và phương hướng", "con đi sát lề phía bên phải", "Khi đi bộ trên vỉa hè cùng ông bà mỗi sáng, bé nhớ đi về phía bên nào?"),
        ("thời gian", "đúng chín giờ tối con đi ngủ", "Để sáng mai thức dậy tỉnh táo tới trường, buổi tối bé lên giường lúc mấy giờ?"),
        ("thời gian", "chủ nhật cả nhà về thăm ngoại", "Vào ngày nghỉ cuối tuần nắng đẹp, gia đình bé thường thu xếp đi thăm ai?"),
        ("thời gian", "buổi chiều mát con tưới chậu cây", "Khi nắng gắt đã dịu xuống ngoài ban công, bé dành thời gian buổi chiều làm gì?"),
        ("chào hỏi và lễ phép", "đi học về con khoanh tay chào", "Vừa bước qua cổng nhà sau buổi học chiều, câu đầu tiên bé làm với ông bà là gì?"),
        ("chào hỏi và lễ phép", "con nói xin lỗi khi lỡ lời", "Nếu chẳng may va nhẹ vào bạn lúc xếp hàng, bé chủ động nói lời gì chân thành?"),
        ("chào hỏi và lễ phép", "nhận quà con cảm ơn bằng hai tay", "Khi bác hàng xóm tặng quả cam chín mọng, bé đón nhận và thưa gửi thế nào?"),
        ("chào hỏi và lễ phép", "con nhường ghế cho cụ già trước", "Trên chuyến xe buýt đông người sáng nay, thấy cụ già bước lên xe bé làm gì?"),
        ("an toàn", "con dừng lại chờ đèn chuyển xanh", "Đứng trước vạch kẻ đường khi đèn đỏ đang sáng, bé kiên nhẫn thực hiện quy tắc gì?"),
        ("an toàn", "con không chạm tay vào ổ điện", "Khi chơi đồ chơi trong phòng khách gia đình, bé luôn ghi nhớ tránh xa vật gì trên tường?"),
        ("an toàn", "khi đi bơi con mặc áo phao", "Trong buổi học bơi mùa hè ở hồ bơi thiếu nhi, bé mặc trang bị gì để nổi an toàn?"),
        ("an toàn", "con nhớ số điện thoại của mẹ", "Nếu đi siêu thị đông người cần liên lạc với gia đình, bé ghi nhớ điều gì quan trọng?"),
        ("số đếm", "hai bàn tay có mười ngón xinh", "Úp mở hai bàn tay sạch thơm trước ngực, bé đếm tổng cộng được bao nhiêu ngón?"),
        ("màu sắc", "bầu trời mùa thu xanh trong vắt", "Ngước nhìn lên cao trong buổi sáng tháng chín mát mẻ, bé thấy sắc trời thế nào?"),
    ]
    assert len(s5_bank) == 97, f"Expected 97 handcrafted S5 items, got {len(s5_bank)}"

    # --- 185 Authentic STAGE_4 Folk Rhymes (Đồng dao) & Daily Carrier Sentences ---
    s4_bank: list[tuple[str, str]] = [
        # Đồng dao & ca dao thiếu nhi Việt Nam truyền thống, trong sáng
        ("côn trùng", "chuồn chuồn bay thấp thì mưa"),
        ("côn trùng", "bay cao thì nắng bay vừa thì râm"),
        ("con vật", "cánh cò trắng muốt bay qua đồng làng"),
        ("thiên nhiên", "bay từ cửa phủ bay ra cánh đồng"),
        ("đồ chơi", "tay nắm bàn tay dắt nhau dạo vườn"),
        ("đồ chơi", "kéo cưa lừa xẻ ông thợ nào khỏe"),
        ("mùa và lễ Tết", "trăng sáng sân nhà em ca múa vui"),
        ("gia đình", "chị ngã em nâng thương nhau trọn đời"),
        ("trường học", "tiên học lễ hậu học văn"),
        ("nghề nghiệp", "ai ơi bưng bát cơm đầy"),
        ("thức ăn", "dẻo thơm một hạt đắng cay muôn phần"),
        ("thiên nhiên", "lá lành đùm lá rách"),
        ("chào hỏi và lễ phép", "gọi dạ bảo vâng lễ phép mỗi ngày"),
        ("chào hỏi và lễ phép", "đi hỏi về chào nết ngoan trò giỏi"),
        ("thời gian", "tháng tám thu sang gió đồng mát rượi"),
        ("thời tiết", "mưa xuân phơi phới hoa đào nở tươi"),
        ("cá và biển", "sóng biển rì rào vỗ bờ cát mịn"),
        ("chim", "chim sẻ gọi bầy ríu rít hiên mai"),
        ("chim", "chim sâu chăm chỉ bắt sâu vườn bưởi"),
        ("chim", "cánh én mùa xuân chao nghiêng nắng ấm"),
        ("chim", "gà mái cục tác dẫn đàn con thơ"),
        ("chim", "bồ câu trắng muốt đậu nóc nhà trường"),
        ("con vật", "thỏ con nhanh nhẹn nhảy qua bãi cỏ"),
        ("con vật", "đàn trâu thung thăng gặm cỏ triền đê"),
        ("con vật", "chú khỉ tinh nhanh chuyền cành cây cao"),
        ("con vật", "cừu non lông trắng dạo trên đồi xanh"),
        ("con vật", "đàn voi hiền lành bước qua suối mát"),
        ("côn trùng", "đàn kiến nối hàng tha mồi về tổ"),
        ("côn trùng", "bướm trắng dập dờn bên khóm cải vàng"),
        ("côn trùng", "ve sầu dạo nhạc gọi mùa hè sang"),
        ("côn trùng", "ong vàng hút nhụy giữa vườn hoa cam"),
        ("cá và biển", "cá voi phun nước giữa biển mênh mông"),
        ("cá và biển", "tôm càng búng nhẹ dưới làn nước trong"),
        ("cá và biển", "ốc biển nằm nghe tiếng sóng vỗ bờ"),
        ("cá và biển", "hải đăng rực sáng dẫn lối thuyền đêm"),
        ("cá và biển", "san hô khoe sắc dưới đáy đại dương"),
        ("trái cây", "xoài cát chín vàng thơm lừng góc bếp"),
        ("trái cây", "chùm nhãn đung đưa ngoài hiên nắng hạ"),
        ("trái cây", "trái ổi giòn thơm mẹ hái sau vườn"),
        ("trái cây", "quả na mở mắt đón gió thu sang"),
        ("trái cây", "cam sành mọng nước ngọt mát đầu mùa"),
        ("trái cây", "chuối chín vàng ươm trên mâm cỗ rằm"),
        ("rau củ", "cà rốt cam tươi giúp mắt thêm tinh"),
        ("rau củ", "khoai lang nướng ấm ngày đông gió mùa"),
        ("rau củ", "dàn mướp nở hoa vàng tươi trước ngõ"),
        ("rau củ", "bắp cải xanh tròn cuộn từng lớp lá"),
        ("rau củ", "rau ngót nấu canh thanh mát bữa trưa"),
        ("rau củ", "su hào giòn ngọt mẹ xào thơm ngon"),
        ("thức ăn", "xôi gấc đỏ tươi ngày vui sum họp"),
        ("thức ăn", "bánh giầy trắng mịn dẻo thơm hương nếp"),
        ("thức ăn", "nồi súp gà ngô ấm bụng chiều mưa"),
        ("thức ăn", "bánh quy bơ giòn mẹ nướng cuối tuần"),
        ("thức ăn", "bún chả Hà Nội thơm mùi than hoa"),
        ("đồ uống", "trà đào cam sả thơm dịu ngày nắng"),
        ("đồ uống", "sinh tố bơ xanh sánh mịn bổ dưỡng"),
        ("đồ uống", "cốc nước lọc trong đặt ngay đầu bàn"),
        ("đồ uống", "nước ép táo tươi ngọt lành tự nhiên"),
        ("đồ uống", "sữa đậu nành ấm bà nấu mỗi mai"),
        ("đồ uống", "ấm trà hoa cúc tỏa hương thanh bình"),
        ("màu sắc", "sắc tím hoa lan dịu dàng góc hiên"),
        ("màu sắc", "màu xanh da trời trải rộng bao la"),
        ("màu sắc", "sắc đỏ cờ tươi tung bay trước lớp"),
        ("màu sắc", "màu hồng cánh sen thắm tươi nắng sớm"),
        ("màu sắc", "bảy màu cầu vồng rực rỡ sau mưa"),
        ("màu sắc", "nắng vàng óng ả trải khắp đồng quê"),
        ("hình khối", "khối cầu lăn tròn trên mặt sàn gỗ"),
        ("hình khối", "bốn cạnh bằng nhau tạo thành hình vuông"),
        ("hình khối", "ngôi sao năm cánh tỏa sáng đêm rằm"),
        ("hình khối", "khối gỗ hình trụ đứng vững trên bàn"),
        ("hình khối", "đường thẳng ngay ngắn kẻ bằng thước gỗ"),
        ("hình khối", "ô vuông bàn cờ xếp đều thẳng tắp"),
        ("số đếm", "một hai ba bốn nhịp bước đều chân"),
        ("số đếm", "năm ngôi sao nhỏ dán trên trang vở"),
        ("số đếm", "mười hai tháng năm bốn mùa tươi đẹp"),
        ("số đếm", "sáu chú chim non hót trên cành bàng"),
        ("số đếm", "tám viên bi tròn lấp lánh sắc mây"),
        ("số đếm", "chín bông hồng thắm cắm trong bình sứ"),
        ("gia đình", "ông ngoại trồng cây bên thềm nắng ấm"),
        ("gia đình", "bà nội kể chuyện dưới hiên trăng thanh"),
        ("gia đình", "bố dạy em đạp chiếc xe ba bánh"),
        ("gia đình", "mẹ may áo mới thơm mùi vải bông"),
        ("gia đình", "hai anh em cùng tưới cây mỗi chiều"),
        ("cơ thể", "đôi mắt tinh anh ngắm nhìn thế giới"),
        ("cơ thể", "bàn tay khéo léo nặn bình đất sét"),
        ("cơ thể", "mái tóc gọn gàng kẹp chiếc nơ xinh"),
        ("cơ thể", "hàm răng đều tăm nhờ chăm đánh răng"),
        ("cơ thể", "đôi vai ngay ngắn khi ngồi viết chữ"),
        ("cơ thể", "nụ cười hiền hòa làm ai cũng mến"),
        ("quần áo", "tà áo dài xuân thướt tha phố nhỏ"),
        ("quần áo", "chiếc mũ len hồng giữ ấm đôi tai"),
        ("quần áo", "đôi dép quai hậu bước êm tới trường"),
        ("quần áo", "áo mưa gọn nhẹ cất trong ngăn cặp"),
        ("quần áo", "khăn quàng phẳng phiu trên vai học trò"),
        ("quần áo", "găng tay bông mềm ngày đông giá rét"),
        ("đồ dùng học tập", "cây thước kẻ gỗ vạch đường thẳng tắp"),
        ("đồ dùng học tập", "cục tẩy trắng tinh nằm cạnh bút chì"),
        ("đồ dùng học tập", "trang vở ô ly thơm mùi giấy mới"),
        ("đồ dùng học tập", "chiếc cặp nhỏ xinh theo em tới trường"),
        ("đồ dùng học tập", "kéo nhỏ thủ công cắt hình ngôi sao"),
        ("đồ dùng học tập", "lọ hồ dán giấy đậy nắp thật kỹ"),
        ("đồ chơi", "xích đu đung đưa dưới tán phượng hồng"),
        ("đồ chơi", "búp bê váy hồng ngồi bên kệ sách"),
        ("đồ chơi", "con quay gỗ mun xoay tròn tít tắp"),
        ("đồ chơi", "bập bênh nhịp nhàng tiếng cười vang sân"),
        ("đồ chơi", "quả bóng da tròn lăn trên thảm cỏ"),
        ("đồ chơi", "bộ ghép hình gỗ rèn trí thông minh"),
        ("nhà cửa", "mái ngói đỏ tươi ẩn dưới vòm cây"),
        ("nhà cửa", "chiếc gối bông mềm nâng giấc ngủ ngoan"),
        ("nhà cửa", "bàn gỗ sạch bong giữa gian phòng khách"),
        ("nhà cửa", "tủ gỗ ba ngăn xếp đồ ngăn nắp"),
        ("nhà cửa", "bậc thềm lát gạch mát rượi trưa hè"),
        ("nhà cửa", "bóng đèn bàn học tỏa ánh vàng êm"),
        ("đồ bếp", "đôi đũa tre già gắp thức ăn ngon"),
        ("đồ bếp", "chiếc nồi đồng nhỏ sáng bóng trên kệ"),
        ("đồ bếp", "cái thớt gỗ nghiến treo gọn góc tường"),
        ("đồ bếp", "phích nước giữ nhiệt đặt nơi an toàn"),
        ("đồ bếp", "cái muôi múc canh thơm nồng bữa tối"),
        ("đồ bếp", "rổ tre ráo nước đựng rau vừa nhặt"),
        ("phương tiện", "xe đạp hai bánh bon bon đường làng"),
        ("phương tiện", "máy bay vút cao giữa tầng mây trắng"),
        ("phương tiện", "ca nô lướt nhanh tuần tra bờ biển"),
        ("phương tiện", "nhà ga nhộn nhịp đón khách đường xa"),
        ("phương tiện", "chiếc thuyền gỗ nhỏ neo bến sông quê"),
        ("phương tiện", "xe cứu thương chạy nhường đường khẩn trương"),
        ("thời tiết", "nắng xuân dịu ngọt sưởi ấm mầm non"),
        ("thời tiết", "mây trắng bồng bềnh trôi ngang đỉnh núi"),
        ("thời tiết", "cơn gió đồng chiều mang hương lúa chín"),
        ("thời tiết", "mưa rào mùa hạ tưới mát hàng cây"),
        ("thời tiết", "sương mai lấp lánh trên cành hoa hồng"),
        ("thiên nhiên", "ngọn núi trập trùng ẩn hiện trong mây"),
        ("thiên nhiên", "rừng thông vi vu hát khúc ca chiều"),
        ("thiên nhiên", "đầm sen tháng sáu ngạt ngào hương thơm"),
        ("thiên nhiên", "thảm cỏ xanh non trải dài sườn đồi"),
        ("mùa và lễ Tết", "hoa mai vàng thắm nở rộ đầu xuân"),
        ("mùa và lễ Tết", "tiếng trống múa lân rộn ràng đầu ngõ"),
        ("mùa và lễ Tết", "đôi câu đối đỏ treo cạnh bàn thờ"),
        ("mùa và lễ Tết", "mâm cỗ trông trăng bày bưởi với hồng"),
        ("mùa và lễ Tết", "lộc biếc đầu cành đón mừng xuân mới"),
        ("cảm xúc", "tình bạn chân thành sẻ chia vui buồn"),
        ("cảm xúc", "lòng biết ơn sâu dành tặng thầy cô"),
        ("cảm xúc", "ánh mắt hân hoan ngày đầu tựu trường"),
        ("cảm xúc", "tự tin cất tiếng đọc bài thơ hay"),
        ("cảm xúc", "niềm vui giản dị khi giúp mẹ hiền"),
        ("cảm xúc", "trái tim nhân ái yêu thương muôn loài"),
        ("hành động", "cả nhóm xếp hàng ngay ngắn vào lớp"),
        ("hành động", "bé tập nhảy dây mười nhịp liền nhau"),
        ("hành động", "đôi tay khéo léo gấp chiếc hạc hồng"),
        ("hành động", "bước chân thong thả dạo quanh bờ hồ"),
        ("hành động", "em chăm tưới nước cho chậu xương rồng"),
        ("nghề nghiệp", "thầy giáo giảng bài giọng ấm truyền cảm"),
        ("nghề nghiệp", "bác lái tàu đưa khách tới bến ga"),
        ("nghề nghiệp", "bác đầu bếp nấu bữa trưa dinh dưỡng"),
        ("nghề nghiệp", "cô y tá dặn bé rửa tay sạch"),
        ("nghề nghiệp", "chú thủy thủ canh gác biển đảo xa"),
        ("trường học", "thư viện trường em có ngàn sách quý"),
        ("trường học", "cột cờ cao vút giữa sân nắng mai"),
        ("trường học", "bài học đầu tiên dạy điều nhân nghĩa"),
        ("trường học", "tiếng giảng của cô êm như suối nguồn"),
        ("trường học", "ghế đá hàng cây gắn bó tuổi thơ"),
        ("vị trí và phương hướng", "con đường lát gạch dẫn ra cổng làng"),
        ("vị trí và phương hướng", "bên trái ngôi nhà có giàn thiên lý"),
        ("vị trí và phương hướng", "phía trước sân trường rộng rãi thoáng mát"),
        ("vị trí và phương hướng", "cây cầu tre bắc ngang dòng mương nhỏ"),
        ("vị trí và phương hướng", "ngôi làng nằm dưới chân đồi thông xanh"),
        ("thời gian", "bình minh thức giấc chim ca rộn ràng"),
        ("thời gian", "hoàng hôn buông xuống nhuộm hồng mặt sông"),
        ("thời gian", "đêm rằm tháng tám trăng sáng như gương"),
        ("thời gian", "từng phút trôi qua quý như vàng ngọc"),
        ("thời gian", "sáng thứ hai đầu tuần chào cờ trang nghiêm"),
        ("chào hỏi và lễ phép", "lời chào cao hơn mâm cỗ đầy bàn"),
        ("chào hỏi và lễ phép", "cảm ơn xin lỗi nói năng dịu dàng"),
        ("chào hỏi và lễ phép", "kính trên nhường dưới nếp nhà đầm ấm"),
        ("chào hỏi và lễ phép", "biết lắng nghe bạn khi cùng trò chuyện"),
        ("an toàn", "qua đường nhìn trái nhìn phải kỹ càng"),
        ("an toàn", "đội mũ bảo hiểm mỗi khi lên xe"),
        ("an toàn", "không chạy nô đùa gần bờ ao sâu"),
        ("an toàn", "cất kéo gọn gàng sau giờ thủ công"),
        ("an toàn", "uống nước đun sôi để nguội mỗi ngày"),
        ("côn trùng", "đom đóm lập lòe bên rặng tre đêm"),
        ("trái cây", "mít mật chín cây thơm khắp xóm làng"),
        ("thức ăn", "cơm trắng dẻo thơm nấu từ gạo mới"),
        ("quần áo", "nón lá nghiêng che nắng trưa đường làng"),
        ("nhà cửa", "khung cửa sổ xanh nhìn ra vườn bưởi"),
        ("đồ bếp", "chén sứ trắng trong in hình hoa cúc"),
        ("phương tiện", "đoàn tàu thống nhất nối liền bắc nam"),
    ]
    assert len(s4_bank) == 185, f"Expected 185 handcrafted S4 items, got {len(s4_bank)}"

    # --- Handcrafted Natural 3-Word Compounds for STAGE_3 (supplemented by natural 10k 2-3w roots!) ---
    s3_bank: list[tuple[str, str]] = [
        ("con vật", "chú nai đồng"),
        ("con vật", "đàn ngựa thảo"),
        ("con vật", "gấu bông mềm"),
        ("con vật", "sóc chuyền cành"),
        ("con vật", "khỉ leo cây"),
        ("con vật", "thỏ tai dài"),
        ("côn trùng", "kiến tha mồi"),
        ("côn trùng", "ong xây tổ"),
        ("côn trùng", "bướm dạo vườn"),
        ("côn trùng", "dế gáy đêm"),
        ("côn trùng", "nhện giăng tơ"),
        ("chim", "chim sẻ nâu"),
        ("chim", "én mùa xuân"),
        ("chim", "bồ câu trắng"),
        ("chim", "sáo mỏ vàng"),
        ("chim", "vẹt lông xanh"),
        ("chim", "gà mái mơ"),
        ("cá và biển", "cá voi xanh"),
        ("cá và biển", "tôm biển tươi"),
        ("cá và biển", "cát vàng mịn"),
        ("cá và biển", "bến tàu cá"),
        ("cá và biển", "ốc xà cừ"),
        ("trái cây", "xoài chín mọng"),
        ("trái cây", "bưởi năm roi"),
        ("trái cây", "nho xanh ngọt"),
        ("trái cây", "cam sành mọng"),
        ("trái cây", "chuối tiêu hồng"),
        ("trái cây", "na mở mắt"),
        ("rau củ", "cải ngọt non"),
        ("rau củ", "bí ngô tròn"),
        ("rau củ", "khoai sọ bở"),
        ("rau củ", "su hào non"),
        ("rau củ", "dưa leo giòn"),
        ("rau củ", "hành lá xanh"),
        ("thức ăn", "phở bò tái"),
        ("thức ăn", "bún riêu cua"),
        ("thức ăn", "cháo đậu xanh"),
        ("thức ăn", "bánh giầy giò"),
        ("thức ăn", "cơm nắm muối"),
        ("đồ uống", "nước chanh tươi"),
        ("đồ uống", "trà hoa cúc"),
        ("đồ uống", "sữa hạt sen"),
        ("đồ uống", "nước mía lau"),
        ("đồ uống", "sinh tố xoài"),
        ("đồ uống", "nước ép cam"),
        ("màu sắc", "đỏ thắm tươi"),
        ("màu sắc", "vàng óng ả"),
        ("màu sắc", "tím biếc thu"),
        ("màu sắc", "trắng tinh khôi"),
        ("màu sắc", "hồng cánh đào"),
        ("màu sắc", "cam rực rỡ"),
        ("hình khối", "khối cầu tròn"),
        ("hình khối", "hộp chữ nhật"),
        ("hình khối", "nét gạch ngang"),
        ("hình khối", "đường cong mềm"),
        ("hình khối", "hình bán nguyệt"),
        ("hình khối", "mặt bàn phẳng"),
        ("số đếm", "ba mươi sáu"),
        ("số đếm", "bốn mươi hai"),
        ("số đếm", "năm mươi tám"),
        ("số đếm", "sáu mươi tư"),
        ("số đếm", "bảy mươi mốt"),
        ("số đếm", "tám mươi chín"),
        ("gia đình", "bà ru cháu"),
        ("gia đình", "bố đọc báo"),
        ("gia đình", "mẹ cắm hoa"),
        ("gia đình", "chị dạy đàn"),
        ("gia đình", "anh tưới vườn"),
        ("gia đình", "nhà sum họp"),
        ("cơ thể", "ngón tay út"),
        ("cơ thể", "gót chân hồng"),
        ("cơ thể", "đôi môi xinh"),
        ("cơ thể", "vầng trán cao"),
        ("cơ thể", "ánh mắt trong"),
        ("cơ thể", "nụ cười hiền"),
        ("quần áo", "áo bông dày"),
        ("quần áo", "quần vải lanh"),
        ("quần áo", "giày thể thao"),
        ("quần áo", "nón cói mềm"),
        ("quần áo", "tất len ấm"),
        ("quần áo", "túi vải thô"),
        ("đồ dùng học tập", "bút mực tím"),
        ("đồ dùng học tập", "thước gỗ dài"),
        ("đồ dùng học tập", "vở tập viết"),
        ("đồ dùng học tập", "hộp chì màu"),
        ("đồ dùng học tập", "tẩy trắng mềm"),
        ("đồ dùng học tập", "sách đồng dao"),
        ("đồ chơi", "cầu trượt xanh"),
        ("đồ chơi", "con quay gỗ"),
        ("đồ chơi", "diều sáo trúc"),
        ("đồ chơi", "bóng bay tròn"),
        ("đồ chơi", "gấu nhồi bông"),
        ("đồ chơi", "bập bênh gỗ"),
        ("nhà cửa", "bậc thềm gạch"),
        ("nhà cửa", "cổng gỗ lim"),
        ("nhà cửa", "phòng đọc sách"),
        ("nhà cửa", "tủ đầu giường"),
        ("nhà cửa", "chăn bông ấm"),
        ("nhà cửa", "chiếu cói mát"),
        ("đồ bếp", "thớt gỗ dày"),
        ("đồ bếp", "ấm đun trà"),
        ("đồ bếp", "chảo chống dính"),
        ("đồ bếp", "khay trà gỗ"),
        ("đồ bếp", "muôi múc canh"),
        ("đồ bếp", "rá vo gạo"),
        ("phương tiện", "tàu đánh cá"),
        ("phương tiện", "xe đạp điện"),
        ("phương tiện", "sân bay rộng"),
        ("phương tiện", "bến phà ngang"),
        ("phương tiện", "toa tàu khách"),
        ("phương tiện", "thuyền chèo tay"),
        ("thời tiết", "gió mùa thu"),
        ("thời tiết", "nắng đầu hạ"),
        ("thời tiết", "mây ngũ sắc"),
        ("thời tiết", "sương đầu đông"),
        ("thời tiết", "trời hửng nắng"),
        ("thiên nhiên", "cánh rừng già"),
        ("thiên nhiên", "bờ suối đá"),
        ("thiên nhiên", "bãi cỏ non"),
        ("thiên nhiên", "hồ sen thắm"),
        ("mùa và lễ Tết", "chợ hoa xuân"),
        ("mùa và lễ Tết", "múa lân rồng"),
        ("mùa và lễ Tết", "lộc đầu xuân"),
        ("mùa và lễ Tết", "bánh tét xanh"),
        ("cảm xúc", "lòng nhân hậu"),
        ("cảm xúc", "vui rộn rã"),
        ("cảm xúc", "thương ông bà"),
        ("cảm xúc", "quý bạn hiền"),
        ("cảm xúc", "yêu mái trường"),
        ("hành động", "xếp hàng ngay"),
        ("hành động", "gấp hạc giấy"),
        ("hành động", "lau bảng sạch"),
        ("hành động", "bước đều chân"),
        ("hành động", "rửa mặt sớm"),
        ("nghề nghiệp", "thợ làm bánh"),
        ("nghề nghiệp", "chú tài xế"),
        ("nghề nghiệp", "cô thợ may"),
        ("nghề nghiệp", "bác làm vườn"),
        ("nghề nghiệp", "thầy dạy nhạc"),
        ("trường học", "bảng phấn trắng"),
        ("trường học", "sân chào cờ"),
        ("trường học", "kệ sách lớp"),
        ("trường học", "giờ tập đọc"),
        ("trường học", "tiết học hát"),
        ("vị trí và phương hướng", "phía bên trái"),
        ("vị trí và phương hướng", "phía bên phải"),
        ("vị trí và phương hướng", "ngay chính giữa"),
        ("vị trí và phương hướng", "dưới tán cây"),
        ("vị trí và phương hướng", "trên đỉnh đồi"),
        ("thời gian", "sáng chủ nhật"),
        ("thời gian", "chiều thứ sáu"),
        ("thời gian", "giờ giải lao"),
        ("thời gian", "buổi trưa hè"),
        ("thời gian", "đêm giao thừa"),
        ("chào hỏi và lễ phép", "khoanh tay thưa"),
        ("chào hỏi và lễ phép", "vẫy tay chào"),
        ("chào hỏi và lễ phép", "biết nhường bạn"),
        ("chào hỏi và lễ phép", "nói lời hay"),
        ("chào hỏi và lễ phép", "giữ lời hứa"),
        ("an toàn", "cài dây đai"),
        ("an toàn", "bước chậm thôi"),
        ("an toàn", "mặc áo phao"),
        ("an toàn", "đi đúng làn"),
        ("an toàn", "nhìn biển báo"),
    ]
    return s3_bank, s4_bank, s5_bank


def mine_pure_10k_roots(used_targets: set[str]) -> list[tuple[str, str, str]]:
    """Mines 100% real 2-3 word root items from `CURRICULUM_10K` that match dedicated SVGs on disk."""
    items_svgs = {
        p.stem: f"/illustrations/items/{p.name}"
        for p in (PUBLIC_DIR / "illustrations" / "items").glob("*.svg")
    }
    ts_text = (ROOT / "packages" / "contracts" / "src" / "curriculum-10k-data.ts").read_text(encoding="utf-8")
    topics_10k = json.loads(re.search(r"CURRICULUM_10K_TOPICS = (\[.*?\]) as const;", ts_text).group(1))
    packed_10k = json.loads(re.search(r"CURRICULUM_10K_PACKED = (\".*\");", ts_text).group(1))

    mined: list[tuple[str, str, str]] = []
    seen: set[str] = set(used_targets)
    for line in packed_10k.split("\n"):
        parts = line.split("|")
        t_idx = int(parts[0])
        target = "|".join(parts[8:]).strip()
        tl = target.lower()
        if tl in seen or tl in SKIP_TRUNCATED_10K:
            continue
        ok, _ = analyze_text(target)
        if not ok or has_forbidden_terms(target) is not None:
            continue
        sl = slugify_vi(target)
        if sl in items_svgs:
            seen.add(tl)
            mined.append((topics_10k[t_idx], target, items_svgs[sl]))
    return mined


def build_mined_curated_626(existing_targets: set[str]) -> list[dict[str, Any]]:
    """Assembles exact stage quotas: 64 S1 + 86 S2 + 194 S3 + 185 S4 + 97 S5 = 626 items."""
    used: set[str] = set(existing_targets)
    items: list[dict[str, Any]] = []
    seq = 1

    def emit(
        target: str,
        stage: str,
        topic: str,
        img: str | None = None,
        dlg: str | None = None,
        prefer_coda: bool = False,
    ) -> None:
        nonlocal seq
        tl = target.strip().lower()
        if tl in used:
            raise ValueError(f"Duplicate targetText in build_mined_curated_626: {target!r}")
        used.add(tl)
        unit, _ = compute_unit_and_age_bands(stage, target)
        pair = detect_balanced_pair_group(target, prefer_coda=prefer_coda)
        if pair == "other":
            raise ValueError(f"Item {target!r} did not map to one of the 10 phoneme contrast groups!")
        slug = f"v40-cur-{seq:03d}-{slugify_vi(target)[:32].rstrip('-')}"
        items.append(
            {
                "slug": slug,
                "title": child_title(target),
                "targetText": target,
                "acceptedAnswers": [target],
                "contentUnit": unit,
                "curriculumStage": stage,
                "phonologicalPair": pair,
                "topic": topic,
                "promptImage": img or resolve_semantic_svg(target, topic, seq),
                "dialoguePrompt": dlg,
                "minimalPairText": None,
                "minimalPairImage": None,
                "dualDialect": False,
                "storyBranches": None,
            }
        )
        seq += 1

    s3_bank, s4_bank, s5_bank = build_handcrafted_s3_s4_s5()

    # 1. Emit 97 STAGE_5 dialogues
    for topic, txt, dlg in s5_bank:
        emit(txt, STAGE_5, topic, None, dlg, prefer_coda=(seq % 4 == 0))

    # 2. Emit 185 STAGE_4 folk rhymes & carrier phrases
    for topic, txt in s4_bank:
        emit(txt, STAGE_4, topic, None, None, prefer_coda=(seq % 4 == 0))

    # 3. Mine pure 2-word & 3-word root items from Curriculum 10k (with dedicated SVGs!)
    mined_10k = mine_pure_10k_roots(used)
    # Interleave across topics so all 30 topics are evenly represented
    by_topic_10k: dict[str, list[tuple[str, str]]] = {t: [] for t in CONTENT_TOPICS_30}
    for tp, txt, img in mined_10k:
        if detect_balanced_pair_group(txt) != "other":
            by_topic_10k[tp].append((txt, img))

    ordered_10k: list[tuple[str, str, str]] = []
    ptrs = {t: 0 for t in CONTENT_TOPICS_30}
    while True:
        progressed = False
        for tp in CONTENT_TOPICS_30:
            if ptrs[tp] < len(by_topic_10k[tp]):
                txt, img = by_topic_10k[tp][ptrs[tp]]
                ptrs[tp] += 1
                ordered_10k.append((tp, txt, img))
                progressed = True
        if not progressed:
            break

    # Dynamic exact stage completion to hit S1:140, S2:220, S3:280, S4:220, S5:140!
    need_s1 = 60
    need_s2 = 91
    need_s3 = 193
    assert need_s1 + need_s2 + need_s3 + len(s4_bank) + len(s5_bank) == 626
    two_word_10k = [(tp, txt, img) for tp, txt, img in ordered_10k if len(txt.split()) <= 2]
    three_word_10k = [(tp, txt, img) for tp, txt, img in ordered_10k if len(txt.split()) == 3]
    assert len(two_word_10k) >= (need_s1 + need_s2), f"Expected >= {need_s1 + need_s2} pure 2-word 10k roots, found {len(two_word_10k)}"

    for idx_s1 in range(need_s1):
        tp, txt, img = two_word_10k[idx_s1]
        emit(txt, STAGE_1, tp, img, None, prefer_coda=(idx_s1 % 4 == 0))

    for idx_s2 in range(need_s1, need_s1 + need_s2):
        tp, txt, img = two_word_10k[idx_s2]
        emit(txt, STAGE_2, tp, img, None, prefer_coda=(idx_s2 % 4 == 0))

    # 4. Fill exact STAGE_3 items using handcrafted 3-word compounds + remaining pure 10k roots!
    s3_emitted = 0
    for tp, txt in s3_bank:
        if s3_emitted >= need_s3:
            break
        if txt.strip().lower() in used:
            continue
        if detect_balanced_pair_group(txt) == "other":
            continue
        emit(txt, STAGE_3, tp, None, None, prefer_coda=(s3_emitted % 4 == 0))
        s3_emitted += 1

    remaining_10k_for_s3 = three_word_10k + two_word_10k[need_s1 + need_s2:]
    for tp, txt, img in remaining_10k_for_s3:
        if s3_emitted >= need_s3:
            break
        if txt.strip().lower() in used:
            continue
        emit(txt, STAGE_3, tp, img, None, prefer_coda=(s3_emitted % 4 == 0))
        s3_emitted += 1

    assert s3_emitted == need_s3, f"Expected {need_s3} S3 items, got {s3_emitted}"
    assert len(items) == 626, f"Expected 626 mined/curated items, got {len(items)}"
    return items


# ============================================================================
# 7. Exhaustive Preflight Validation (Zero Collisions, SVGs, Orthography, Quotas)
# ============================================================================
def verify_public_svg(rel_path: str | None) -> None:
    if not rel_path:
        raise ValueError("Missing promptImage path")
    if (
        rel_path.startswith("/illustrations/topics/")
        or rel_path.startswith("/assets/4d/")
        or rel_path == "/cat.svg"
    ):
        raise ValueError(f"Forbidden placeholder/single-concept SVG path: {rel_path}")
    disk_path = PUBLIC_DIR / rel_path.lstrip("/")
    if not disk_path.is_file():
        raise FileNotFoundError(f"Missing referenced SVG on disk: {rel_path} ({disk_path})")
    if disk_path.suffix.lower() == ".svg":
        raw = disk_path.read_text(encoding="utf-8")
        if re.search(r"<text\b|<tspan\b|<script\b|<foreignObject\b", raw, flags=re.IGNORECASE):
            raise ValueError(f"Forbidden tag (<text>/<tspan>/<script>/<foreignObject>) in SVG: {rel_path}")


def verify_all_20_v40_svgs() -> None:
    assert len(EXPECTED_V40_SVGS) == 20
    for fname in EXPECTED_V40_SVGS:
        p = ILLUST_DIR / fname
        if not p.is_file():
            raise FileNotFoundError(f"Missing V40 SVG: {p}")
        raw = p.read_text(encoding="utf-8")
        if 'viewBox="0 0 320 240"' not in raw:
            raise ValueError(f"V40 SVG {fname} missing viewBox='0 0 320 240'")
        if re.search(r"<text\b|<tspan\b|<script\b|<foreignObject\b", raw, flags=re.IGNORECASE):
            raise ValueError(f"V40 SVG {fname} contains forbidden <text>/<tspan>/<script> tag!")


def build_and_validate_all_1000() -> list[dict[str, Any]]:
    verify_all_20_v40_svgs()

    # Load ALL existing manifests + seed.ts to guarantee ZERO targetText or slug collisions
    cur_dir = ROOT / "docs" / "curriculum"
    prior_slugs: set[str] = set()
    prior_targets: set[str] = set()
    for fn in (
        "v30-5stage-manifest.json",
        "ln-minimal-pairs-v1.json",
        "v37-diverse-curriculum.json",
        "v39-expanded-curriculum.json",
    ):
        doc = json.loads((cur_dir / fn).read_text(encoding="utf-8"))
        for it in doc["items"]:
            prior_slugs.add(it["slug"])
            prior_targets.add(it["targetText"].strip().lower())

    seed_ts = (ROOT / "apps" / "api" / "src" / "seed.ts").read_text(encoding="utf-8")
    for m in re.finditer(r'(?:targetText|"targetText")\s*:\s*["\']([^"\']+)["\']', seed_ts):
        prior_targets.add(m.group(1).strip().lower())

    dual_170 = build_dual_dialect_170()
    mp_176 = build_minimal_pairs_176()
    stories_28 = build_branching_stories_28()

    used_so_far = set(prior_targets)
    for grp_name, grp in (("dual_170", dual_170), ("mp_176", mp_176), ("stories_28", stories_28)):
        for it in grp:
            tl = it["targetText"].strip().lower()
            if tl in used_so_far:
                raise ValueError(
                    f"Target collision in {grp_name}: targetText={it['targetText']!r} (slug={it['slug']})"
                )
            used_so_far.add(tl)

    curated_626 = build_mined_curated_626(used_so_far)
    all_items = dual_170 + mp_176 + stories_28 + curated_626
    assert len(all_items) == 1000, f"Expected 1000 items, got {len(all_items)}"

    seen_slugs = set(prior_slugs)
    seen_targets = set(prior_targets)
    stage_counts: dict[str, int] = {}
    topic_counts: dict[str, int] = {t: 0 for t in CONTENT_TOPICS_30}
    pair_counts: dict[str, int] = {p: 0 for p in ALL_10_PAIRS}
    story_pairs: set[str] = set()
    mp_pairs: set[str] = set()

    for it in all_items:
        slug = it["slug"]
        if slug in seen_slugs:
            raise ValueError(f"Duplicate slug: {slug}")
        seen_slugs.add(slug)

        target = it["targetText"]
        tl = target.strip().lower()
        if tl in seen_targets:
            raise ValueError(f"Duplicate targetText: {target!r} ({slug})")
        seen_targets.add(tl)

        # Title rules: non-clinical, child-safe, zero colons/parens/editorial prefixes
        title = it["title"]
        if ":" in title or "(" in title or ")" in title:
            raise ValueError(f"Editorial punctuation in title on {slug}: {title!r}")
        title_lower = title.lower()
        for ep in EDITORIAL_TITLE_PREFIXES:
            if title_lower.startswith(ep):
                raise ValueError(f"Editorial prefix {ep!r} in title on {slug}: {title!r}")

        stg = it["curriculumStage"]
        stage_counts[stg] = stage_counts.get(stg, 0) + 1

        tp = it["topic"]
        if tp not in topic_counts:
            raise ValueError(f"Invalid topic on {slug}: {tp!r}")
        topic_counts[tp] += 1

        pair = it["phonologicalPair"]
        if pair not in pair_counts:
            raise ValueError(f"Invalid phonologicalPair on {slug}: {pair!r}")
        if not text_matches_pair_feature(target, pair):
            raise ValueError(f"targetText {target!r} on {slug} does not exhibit pair feature {pair!r}")
        pair_counts[pair] += 1

        ok_t, parsed_t = analyze_text(target)
        if not ok_t:
            raise ValueError(f"Invalid Vietnamese syllables in targetText on {slug}: {target!r}")
        for ans in it["acceptedAnswers"]:
            ok_a, _ = analyze_text(ans)
            if not ok_a:
                raise ValueError(f"Invalid Vietnamese syllables in acceptedAnswers on {slug}: {ans!r}")
        r3_err = validate_accepted_answers_rule3(target, it["acceptedAnswers"])
        if r3_err:
            raise ValueError(f"Rule 3 acceptedAnswers violation on {slug} ({target!r}): {r3_err}")

        # Verify unit + ageBands contract (Rule 4)
        unit, age_bands = compute_unit_and_age_bands(stg, target)
        it["contentUnit"] = unit
        it["ageBands"] = age_bands
        wc = len(parsed_t)
        if wc < 1 or wc > 10:
            raise ValueError(f"Out-of-range word count ({wc}) on {slug}: {target!r}")

        if it["minimalPairText"]:
            mp_pairs.add(pair)
            ok_mp, parsed_mp = analyze_text(it["minimalPairText"])
            if not ok_mp:
                raise ValueError(
                    f"Invalid Vietnamese syllables in minimalPairText on {slug}: {it['minimalPairText']!r}"
                )
            # Strict SLP Opposing-Member & Rhyme/Nucleus Minimal-Pair Verification across ALL 10 Groups!
            syls_t = [
                (ini, re.match(r"^([aăâeêioôơuưy]{1,3})", rhy).group(1), coda, rhy, ton)
                for ini, rhy, coda, ton in parsed_t
            ]
            syls_m = [
                (ini, re.match(r"^([aăâeêioôơuưy]{1,3})", rhy).group(1), coda, rhy, ton)
                for ini, rhy, coda, ton in parsed_mp
            ]
            strict_mp_ok = False
            for ia, va, ca, ra, ta in syls_t:
                for ib, vb, cb, rb, tb in syls_m:
                    if pair == "n/ng" and {ca, cb} == {"n", "ng"} and ia == ib and va == vb and ta == tb:
                        strict_mp_ok = True
                    elif pair == "t/c" and {ca, cb} == {"t", "c"} and ia == ib and va == vb and ta == tb:
                        strict_mp_ok = True
                    elif pair == "m/p" and {ca, cb} == {"m", "p"} and ia == ib and va == vb:
                        strict_mp_ok = True
                    elif pair == "l/n" and {ia, ib} == {"l", "n"} and ra == rb and ta == tb:
                        strict_mp_ok = True
                    elif pair == "tr/ch" and {ia, ib} == {"tr", "ch"} and ra == rb and ta == tb:
                        strict_mp_ok = True
                    elif pair == "s/x" and {ia, ib} == {"s", "x"} and ra == rb and ta == tb:
                        strict_mp_ok = True
                    elif (
                        pair == "r/d/gi"
                        and ((ia == "r" and ib in ("d", "gi")) or (ib == "r" and ia in ("d", "gi")))
                        and ra == rb
                        and ta == tb
                    ):
                        strict_mp_ok = True
                    elif pair == "hỏi/ngã" and {ta, tb} == {"hỏi", "ngã"} and ia == ib and ra == rb:
                        strict_mp_ok = True
                    elif pair == "ng/ngh" and {ia, ib} == {"ng", "ngh"}:
                        strict_mp_ok = True
                    elif pair == "c/k/q" and (
                        (ia in ("c", "k") and ib == "qu") or (ib in ("c", "k") and ia == "qu")
                    ):
                        strict_mp_ok = True
            if not strict_mp_ok:
                raise ValueError(
                    f"SLP minimal-pair check failed on {slug} [{pair}]: {target!r} <-> {it['minimalPairText']!r}"
                )
            if pair == "l/n":
                if len(parsed_t) != len(parsed_mp):
                    raise ValueError(f"L/N minimal pair length mismatch on {slug}")
                swaps = 0
                for (ia, ra, _ca, ta), (ib, rb, _cb, tb) in zip(parsed_t, parsed_mp):
                    if (ia, ra, ta) == (ib, rb, tb):
                        continue
                    if {ia, ib} == {"l", "n"} and ra == rb and ta == tb:
                        swaps += 1
                    else:
                        raise ValueError(
                            f"Invalid L/N minimal pair swap on {slug}: {target!r} vs {it['minimalPairText']!r}"
                        )
                if swaps < 1:
                    raise ValueError(f"No L/N swap in {slug}")

        surface_texts = [
            title,
            target,
            *it["acceptedAnswers"],
            *([it["minimalPairText"]] if it["minimalPairText"] else []),
            *([it["dialoguePrompt"]] if it["dialoguePrompt"] else []),
        ]
        if it["storyBranches"]:
            assert stg == STAGE_5, f"Branching story {slug} must be STAGE_5"
            assert len(it["storyBranches"]) == 2
            story_pairs.add(pair)
            for br in it["storyBranches"]:
                ok_br, _ = analyze_text(br["targetText"])
                if not ok_br:
                    raise ValueError(f"Invalid branch targetText on {slug}: {br['targetText']!r}")
                verify_public_svg(br["promptImage"])
                surface_texts.extend([br["label"], br["targetText"], br["outcomeText"]])

        for stxt in surface_texts:
            if unicodedata.normalize("NFC", stxt) != stxt or stxt != stxt.strip() or "  " in stxt:
                raise ValueError(f"NFC/whitespace format error on {slug}: {stxt!r}")
            bad = has_forbidden_terms(stxt)
            if bad:
                raise ValueError(f"Forbidden term {bad!r} in {slug}: {stxt!r}")

        verify_public_svg(it["promptImage"])
        if it["minimalPairImage"]:
            verify_public_svg(it["minimalPairImage"])

    expected_stages = {
        STAGE_1: 140,
        STAGE_2: 220,
        STAGE_3: 280,
        STAGE_4: 220,
        STAGE_5: 140,
    }
    assert stage_counts == expected_stages, f"Stage counts {stage_counts} != {expected_stages}"
    assert story_pairs == set(ALL_10_PAIRS), f"Branching stories missing pairs: {set(ALL_10_PAIRS) - story_pairs}"
    assert mp_pairs == set(ALL_10_PAIRS), f"Minimal pairs missing pairs: {set(ALL_10_PAIRS) - mp_pairs}"
    for tp, cnt in topic_counts.items():
        if cnt < 15:
            raise ValueError(f"Topic {tp!r} under-represented in V40: {cnt} items")
    for pk, cnt in pair_counts.items():
        if cnt < 25:
            raise ValueError(f"Pair group {pk!r} under-represented in V40: {cnt} items")

    return all_items


# ============================================================================
# 8. High-Concurrency Edge-TTS + PyAV 16,000 Hz Mono s16 PCM WAV Pipeline
# ============================================================================
def mp3_to_wav16k(mp3_bytes: bytes) -> tuple[bytes, int]:
    container = av.open(io.BytesIO(mp3_bytes))
    resampler = av.AudioResampler(format="s16", layout="mono", rate=TARGET_SR)
    chunks: list[np.ndarray] = []
    for frame in container.decode(audio=0):
        for out_f in resampler.resample(frame):
            chunks.append(out_f.to_ndarray().reshape(-1))
    for out_f in resampler.resample(None):
        chunks.append(out_f.to_ndarray().reshape(-1))
    container.close()

    if not chunks:
        raise RuntimeError("Decoded 0 PCM samples from MP3 payload")

    raw_i16 = np.concatenate(chunks).astype(np.float32)
    samples = raw_i16 / 32768.0
    peak_raw = float(np.max(np.abs(samples)))
    if peak_raw < 1e-4:
        raise RuntimeError("Decoded audio is near-silent")

    win = 160
    env = np.convolve(np.abs(samples), np.ones(win, dtype=np.float32) / float(win), mode="same")
    thresh = max(0.012 * peak_raw, 0.0025)
    active = np.flatnonzero(env >= thresh)
    if len(active) > 0:
        head = int(0.150 * TARGET_SR)
        tail = int(0.170 * TARGET_SR)
        s0 = max(0, int(active[0]) - head)
        s1 = min(len(samples), int(active[-1]) + 1 + tail)
        voiced = samples[s0:s1]
    else:
        voiced = samples

    min_samples = int(0.560 * TARGET_SR)
    if len(voiced) < min_samples:
        need = min_samples - len(voiced)
        left = need // 2
        voiced = np.pad(voiced, (left, need - left), mode="constant")

    voiced = voiced - float(np.mean(voiced))
    peak = float(np.max(np.abs(voiced)))
    gain = min(6.0, PEAK_LINEAR / max(peak, 1e-6))
    pcm_i16 = np.clip(np.round(voiced * gain * 32767.0), -32767, 32767).astype("<i2")
    dur_ms = int(round(len(pcm_i16) * 1000.0 / TARGET_SR))
    if dur_ms < 450 or dur_ms > 14800:
        raise RuntimeError(f"WAV duration out of range: {dur_ms}ms")

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(TARGET_SR)
        wf.writeframes(pcm_i16.tobytes())
    wav_bytes = buf.getvalue()
    if len(wav_bytes) <= MIN_WAV_BYTES:
        raise RuntimeError(f"WAV byte size too small: {len(wav_bytes)} <= {MIN_WAV_BYTES}")
    return wav_bytes, dur_ms


def check_cached_wav(wav_path: Path) -> tuple[bool, str, int]:
    if not wav_path.is_file():
        return False, "", 0
    try:
        raw = wav_path.read_bytes()
        if len(raw) <= MIN_WAV_BYTES or raw[:4] != b"RIFF" or raw[8:12] != b"WAVE":
            return False, "", 0
        with wave.open(io.BytesIO(raw), "rb") as wf:
            if wf.getnchannels() != 1 or wf.getsampwidth() != 2 or wf.getframerate() != TARGET_SR:
                return False, "", 0
            dur_ms = int(round(wf.getnframes() * 1000.0 / float(TARGET_SR)))
            if dur_ms < 450 or dur_ms > 14800:
                return False, "", 0
        return True, hashlib.sha256(raw).hexdigest(), dur_ms
    except Exception:
        return False, "", 0


async def ensure_wav_file(
    file_stem: str,
    text: str,
    voice: str,
    sem: asyncio.Semaphore,
    allow_gtts_fallback: bool = True,
) -> tuple[str, str, int, str]:
    wav_path = AUDIO_DIR / f"{file_stem}.wav"
    rel_url = f"/audio/v40-mega/{file_stem}.wav"
    ok, sha, dur = check_cached_wav(wav_path)
    if ok:
        return rel_url, sha, dur, "cached"

    async with sem:
        ok, sha, dur = check_cached_wav(wav_path)
        if ok:
            return rel_url, sha, dur, "cached"

        mp3_bytes: bytes | None = None
        engine = f"edge_tts:{voice}"
        max_tries = 10 if allow_gtts_fallback else 18
        rates = ("-6%", "+0%", "-5%", "+0%")
        for attempt in range(max_tries):
            rate = rates[attempt % len(rates)]
            try:
                comm = edge_tts.Communicate(text, voice=voice, rate=rate)
                buf = bytearray()
                async for ch in comm.stream():
                    if ch.get("type") == "audio":
                        buf.extend(ch["data"])
                if len(buf) >= 256:
                    mp3_bytes = bytes(buf)
                    break
            except Exception:
                await asyncio.sleep(0.12 * (attempt + 1) + random.uniform(0.04, 0.20))

        if mp3_bytes is None:
            from gtts import gTTS

            engine = "gtts:vi"
            mp3_io = io.BytesIO()
            tts = gTTS(text=text, lang="vi", slow=False)
            await asyncio.to_thread(tts.write_to_fp, mp3_io)
            mp3_bytes = mp3_io.getvalue()

        wav_bytes, dur_ms = await asyncio.to_thread(mp3_to_wav16k, mp3_bytes)
        tmp = wav_path.with_suffix(f".tmp-{uuid.uuid4().hex[:8]}.wav")
        tmp.write_bytes(wav_bytes)
        tmp.replace(wav_path)
        return rel_url, hashlib.sha256(wav_bytes).hexdigest(), dur_ms, engine


async def main_async(validate_only: bool = False, concurrency: int = 28) -> None:
    specs = build_and_validate_all_1000()
    dual_cnt = sum(1 for s in specs if s["dualDialect"])
    mp_cnt = sum(1 for s in specs if s["minimalPairText"])
    story_cnt = sum(1 for s in specs if s["storyBranches"])
    assert dual_cnt == 170, f"Expected 170 dual-dialect items, got {dual_cnt}"
    assert mp_cnt == 176, f"Expected 176 minimal-pair foil items, got {mp_cnt}"
    assert story_cnt == 28, f"Expected 28 branching stories, got {story_cnt}"
    total_wav_jobs = len(specs) + dual_cnt + mp_cnt

    stg_preview: dict[str, int] = {}
    pair_preview: dict[str, int] = {}
    for s in specs:
        stg_preview[s["curriculumStage"]] = stg_preview.get(s["curriculumStage"], 0) + 1
        pair_preview[s["phonologicalPair"]] = pair_preview.get(s["phonologicalPair"], 0) + 1

    print(
        f"[v40-mega] Preflight PASS: {len(specs)} items "
        f"(dualDialect={dual_cnt}, minimalPairs={mp_cnt}, branchingStories={story_cnt}, "
        f"curated={len(specs) - dual_cnt - mp_cnt - story_cnt}), "
        f"{len(EXPECTED_V40_SVGS)} SVGs verified, {total_wav_jobs} WAV targets.\n"
        f"[v40-mega] Stages={stg_preview}\n"
        f"[v40-mega] Pairs={pair_preview}",
        flush=True,
    )

    if validate_only:
        return

    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    if OUT_MANIFEST.is_file():
        try:
            prev_doc = json.loads(OUT_MANIFEST.read_text(encoding="utf-8"))
            prev_texts: dict[str, str] = {}
            for pit in prev_doc.get("items", []):
                pslug = pit.get("slug", "")
                if pslug and pit.get("targetText"):
                    prev_texts[pslug] = pit["targetText"]
                    if pit.get("southernModelAudio"):
                        prev_texts[f"{pslug}-south"] = pit["targetText"]
                if pslug and pit.get("minimalPairText"):
                    prev_texts[f"{pslug}-foil"] = pit["minimalPairText"]
            for sp in specs:
                s = sp["slug"]
                if prev_texts.get(s) != sp["targetText"]:
                    (AUDIO_DIR / f"{s}.wav").unlink(missing_ok=True)
                if sp["dualDialect"] and prev_texts.get(f"{s}-south") != sp["targetText"]:
                    (AUDIO_DIR / f"{s}-south.wav").unlink(missing_ok=True)
                if sp["minimalPairText"] and prev_texts.get(f"{s}-foil") != sp["minimalPairText"]:
                    (AUDIO_DIR / f"{s}-foil.wav").unlink(missing_ok=True)
        except Exception:
            pass
    sem = asyncio.Semaphore(concurrency)

    wav_tasks: dict[str, asyncio.Task[tuple[str, str, int, str]]] = {}
    for sp in specs:
        slug = sp["slug"]
        wav_tasks[slug] = asyncio.create_task(
            ensure_wav_file(slug, sp["targetText"], VOICE_NORTH, sem, allow_gtts_fallback=True)
        )
        if sp["dualDialect"]:
            s_key = f"{slug}-south"
            wav_tasks[s_key] = asyncio.create_task(
                ensure_wav_file(s_key, sp["targetText"], VOICE_SOUTH, sem, allow_gtts_fallback=False)
            )
        if sp["minimalPairText"]:
            f_key = f"{slug}-foil"
            wav_tasks[f_key] = asyncio.create_task(
                ensure_wav_file(f_key, sp["minimalPairText"], VOICE_NORTH, sem, allow_gtts_fallback=True)
            )

    total_tasks = len(wav_tasks)
    done_cnt = 0
    engine_stats: dict[str, int] = {}
    for fut in asyncio.as_completed(list(wav_tasks.values())):
        _url, _sha, _dur, eng = await fut
        engine_stats[eng] = engine_stats.get(eng, 0) + 1
        done_cnt += 1
        if done_cnt % 100 == 0 or done_cnt == total_tasks:
            print(
                f"[v40-mega] WAV progress: {done_cnt}/{total_tasks} ready | engines={engine_stats}",
                flush=True,
            )

    built_items: list[dict[str, Any]] = []
    stage_counts: dict[str, int] = {}
    topic_counts: dict[str, int] = {}
    pair_counts: dict[str, int] = {}
    for sp in specs:
        slug = sp["slug"]
        model_url, sha, dur, _ = wav_tasks[slug].result()
        south_url = wav_tasks[f"{slug}-south"].result()[0] if sp["dualDialect"] else None
        foil_url = wav_tasks[f"{slug}-foil"].result()[0] if sp["minimalPairText"] else None
        stg = sp["curriculumStage"]
        tp = sp["topic"]
        pk = sp["phonologicalPair"]
        stage_counts[stg] = stage_counts.get(stg, 0) + 1
        topic_counts[tp] = topic_counts.get(tp, 0) + 1
        pair_counts[pk] = pair_counts.get(pk, 0) + 1

        # Verify physical WAV files on disk (> 4,000 bytes, 16kHz mono 16-bit PCM)
        for check_rel in filter(None, (model_url, south_url, foil_url)):
            disk_wav = PUBLIC_DIR / check_rel.lstrip("/")
            ok_w, _, _ = check_cached_wav(disk_wav)
            if not ok_w:
                raise RuntimeError(f"WAV verification failed on disk: {disk_wav}")

        entry: dict[str, Any] = {
            "slug": slug,
            "title": sp["title"],
            "targetText": sp["targetText"],
            "acceptedAnswers": sp["acceptedAnswers"],
            "contentUnit": sp["contentUnit"],
            "curriculumStage": stg,
            "phonologicalPair": pk,
            "minimalPairText": sp["minimalPairText"],
            "minimalPairAudio": foil_url,
            "minimalPairImage": sp["minimalPairImage"],
            "southernModelAudio": south_url,
            "dialoguePrompt": sp["dialoguePrompt"],
            "topic": tp,
            "ageBands": sp["ageBands"],
            "modelAudio": model_url,
            "promptImage": sp["promptImage"],
            "wavSha256": sha,
            "durationMs": dur,
        }
        if sp["storyBranches"]:
            entry["storyBranches"] = sp["storyBranches"]
        built_items.append(entry)

    # Prune any stale orphan WAVs from retired slugs so AUDIO_DIR stays 100% clean
    expected_wav_names = {f"{k}.wav" for k in wav_tasks}
    for existing_wav in AUDIO_DIR.glob("*.wav"):
        if existing_wav.name not in expected_wav_names:
            existing_wav.unlink(missing_ok=True)

    OUT_MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    doc = {
        "schemaVersion": 40,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "childData": False,
        "voices": {
            "northernPrimary": VOICE_NORTH,
            "southernCompanion": VOICE_SOUTH,
        },
        "sampleRate": TARGET_SR,
        "channels": 1,
        "bitsPerSample": 16,
        "mediaSource": "VERIFIED_VI_STUDIO_V30",
        "mediaLicense": "PROJECT-STUDIO-V30-1.0",
        "totalItems": len(built_items),
        "totalDualDialectItems": dual_cnt,
        "totalContrastFoilWavs": mp_cnt,
        "totalBranchingStories": story_cnt,
        "totalSynthesizedWavs": total_tasks,
        "stageCounts": stage_counts,
        "phonologicalPairCounts": pair_counts,
        "topicCounts": topic_counts,
        "engineStats": engine_stats,
        "items": built_items,
    }
    OUT_MANIFEST.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"[v40-mega] COMPLETE: {len(built_items)} items, {total_tasks} verified 16kHz WAVs, "
        f"{len(EXPECTED_V40_SVGS)} custom SVGs -> {OUT_MANIFEST}",
        flush=True,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--validate-only", action="store_true")
    parser.add_argument("--concurrency", type=int, default=28)
    cli_args = parser.parse_args()
    asyncio.run(main_async(validate_only=cli_args.validate_only, concurrency=cli_args.concurrency))
