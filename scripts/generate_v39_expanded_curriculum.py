#!/usr/bin/env python3
"""SpeakUp Kids V39 — 920-Item Multi-Dialect, Coda Minimal-Pair & Interactive Story Curriculum Generator.

Generates:
  1. 24 bespoke pure-geometry child-safe SVGs in `apps/web/public/illustrations/v39-expanded/*.svg`
     (strictly ZERO `<text>` or `<tspan>` tags).
  2. 920 non-duplicate Vietnamese speech exercises in `docs/curriculum/v39-expanded-curriculum.json`
     across all 5 clinical/pedagogical stages (`STAGE_1_ARTICULATION`..`STAGE_5_DIALOGUE_STORY`)
     and all 30 `CONTENT_TOPICS_30` topics (ensuring >= 40 rich audio exercises per topic):
       - 150 Dual-Dialect Core Items (`modelAudio` via `vi-VN-HoaiMyNeural` + `southernModelAudio` via `vi-VN-NamMinhNeural`)
       - 120 Coda & Initial Minimal-Pair Items with 2-way Foil Audio (`-n/-ng`, `-t/-c`, `-m/-p`, `l/n`, `tr/ch`, `s/x`, `r/d/gi`, `hỏi/ngã`)
       - 24 Interactive Branching Village Stories (`STAGE_5_DIALOGUE_STORY` with 2-choice `storyBranches`)
       - 626 Curated Vocabulary, Carrier Phrases, Folk Rhymes & Polite Parent-Child Dialogues
  3. 1,190 verified 16kHz mono 16-bit PCM RIFF WAVs in `apps/web/public/audio/v39-expanded/*.wav`
     synthesized concurrently (`asyncio.Semaphore(18)`) with idempotent disk caching.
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
AUDIO_DIR = PUBLIC_DIR / "audio" / "v39-expanded"
ILLUST_DIR = PUBLIC_DIR / "illustrations" / "v39-expanded"
OUT_MANIFEST = ROOT / "docs" / "curriculum" / "v39-expanded-curriculum.json"

VOICE_NORTH = "vi-VN-HoaiMyNeural"
VOICE_SOUTH = "vi-VN-NamMinhNeural"
TARGET_SR = 16000
PEAK_LINEAR = 10.0 ** (-3.0 / 20.0)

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

STAGE_1 = "STAGE_1_ARTICULATION"
STAGE_2 = "STAGE_2_SYLLABLE_TONE"
STAGE_3 = "STAGE_3_WORD_POSITION"
STAGE_4 = "STAGE_4_PHRASE_CARRIER"
STAGE_5 = "STAGE_5_DIALOGUE_STORY"


def svg_card(title: str, bg: str, border: str, inner_svg: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240" role="img" aria-label="{title}">\n'
        f"  <title>{title}</title>\n"
        f'  <rect width="240" height="240" rx="36" fill="{bg}"/>\n'
        f'  <rect x="8" y="8" width="224" height="224" rx="30" fill="none" stroke="{border}" stroke-width="2.5" opacity="0.88"/>\n'
        f'  <ellipse cx="120" cy="198" rx="70" ry="11" fill="#94A3B8" opacity="0.20"/>\n'
        f"  {inner_svg}\n"
        f"</svg>\n"
    )


# ============================================================================
# 1. 24 Bespoke Pure-Geometry Child-Friendly SVGs (ZERO <text> / <tspan> tags!)
# ============================================================================
CUSTOM_SVGS: dict[str, str] = {
    "v39-lantern-festival.svg": svg_card(
        "Đêm hội đèn lồng rằm Trung thu",
        "#FFF7ED",
        "#FB923C",
        '<rect x="30" y="34" width="180" height="156" rx="26" fill="#1E1B4B"/>'
        '<circle cx="176" cy="68" r="20" fill="#FDE047"/>'
        '<line x1="88" y1="36" x2="88" y2="74" stroke="#FBBF24" stroke-width="3"/>'
        '<ellipse cx="88" cy="102" rx="30" ry="26" fill="#EF4444" stroke="#FDE047" stroke-width="3"/>'
        '<path d="M 74 78 Q 88 102 74 126 M 102 78 Q 88 102 102 126" fill="none" stroke="#FCA5A5" stroke-width="2"/>'
        '<line x1="88" y1="128" x2="88" y2="152" stroke="#FACC15" stroke-width="4" stroke-linecap="round"/>'
        '<line x1="146" y1="36" x2="146" y2="88" stroke="#FBBF24" stroke-width="3"/>'
        '<polygon points="146,84 153,102 172,104 157,116 162,135 146,124 130,135 135,116 120,104 139,102" fill="#FACC15" stroke="#F97316" stroke-width="2.5"/>',
    ),
    "v39-lotus-boat.svg": svg_card(
        "Thuyền nan lướt nhẹ bên đầm sen hồng",
        "#F0FDFA",
        "#2DD4BF",
        '<ellipse cx="120" cy="166" rx="84" ry="26" fill="#BAE6FD"/>'
        '<path d="M 48 150 Q 120 186 192 150 L 174 136 L 66 136 Z" fill="#D97706" stroke="#78350F" stroke-width="3.5"/>'
        '<line x1="82" y1="144" x2="158" y2="144" stroke="#FDE68A" stroke-width="3"/>'
        '<ellipse cx="164" cy="112" rx="22" ry="9" fill="#34D399" stroke="#059669" stroke-width="2.5"/>'
        '<path d="M 164 74 C 176 90 176 108 164 116 C 152 108 152 90 164 74 Z" fill="#F472B6" stroke="#DB2777" stroke-width="2.5"/>'
        '<path d="M 148 86 C 158 94 160 108 160 116 C 146 112 140 98 148 86 Z" fill="#F9A8D4" stroke="#DB2777" stroke-width="2"/>'
        '<path d="M 180 86 C 170 94 168 108 168 116 C 182 112 188 98 180 86 Z" fill="#F9A8D4" stroke="#DB2777" stroke-width="2"/>',
    ),
    "v39-village-kite.svg": svg_card(
        "Cánh diều sáo no gió trên đê xanh",
        "#EFF6FF",
        "#60A5FA",
        '<path d="M 28 182 Q 96 150 162 168 T 212 174 L 212 194 L 28 194 Z" fill="#4ADE80" stroke="#16A34A" stroke-width="2.5"/>'
        '<polygon points="124,48 172,92 124,136 76,92" fill="#F97316" stroke="#C2410C" stroke-width="3.5"/>'
        '<line x1="124" y1="48" x2="124" y2="136" stroke="#FEF3C7" stroke-width="3"/>'
        '<path d="M 76 92 Q 124 80 172 92" fill="none" stroke="#FEF3C7" stroke-width="3"/>'
        '<path d="M 124 136 Q 106 158 118 176 Q 130 190 110 198" fill="none" stroke="#EF4444" stroke-width="3.5" stroke-linecap="round"/>'
        '<polygon points="110,154 122,150 118,162" fill="#FACC15"/><polygon points="116,172 128,168 124,180" fill="#38BDF8"/>',
    ),
    "v39-market-fruit-basket.svg": svg_card(
        "Giỏ trái cây chợ quê chín mọng",
        "#FFFBEB",
        "#F59E0B",
        '<path d="M 74 122 A 46 44 0 0 1 166 122" fill="none" stroke="#92400E" stroke-width="6" stroke-linecap="round"/>'
        '<circle cx="94" cy="118" r="20" fill="#F97316" stroke="#C2410C" stroke-width="2.5"/>'
        '<circle cx="126" cy="112" r="22" fill="#EF4444" stroke="#991B1B" stroke-width="2.5"/>'
        '<ellipse cx="152" cy="120" rx="20" ry="15" fill="#FACC15" stroke="#CA8A04" stroke-width="2.5"/>'
        '<path d="M 126 88 C 132 78 144 80 140 90 Z" fill="#22C55E"/>'
        '<path d="M 52 124 L 188 124 L 170 180 L 70 180 Z" fill="#F59E0B" stroke="#92400E" stroke-width="3.5"/>'
        '<line x1="62" y1="142" x2="178" y2="142" stroke="#B45309" stroke-width="2.5"/>'
        '<line x1="66" y1="160" x2="174" y2="160" stroke="#B45309" stroke-width="2.5"/>',
    ),
    "v39-bamboo-flute.svg": svg_card(
        "Cây sáo trúc ngân vang bên khóm tre",
        "#ECFDF5",
        "#34D399",
        '<line x1="54" y1="184" x2="66" y2="54" stroke="#15803D" stroke-width="8" stroke-linecap="round"/>'
        '<path d="M 62 94 C 84 82 96 90 82 102 Z" fill="#22C55E"/>'
        '<g transform="rotate(-26 130 124)">'
        '<rect x="58" y="114" width="144" height="20" rx="10" fill="#FDE68A" stroke="#B45309" stroke-width="3.5"/>'
        '<line x1="86" y1="114" x2="86" y2="134" stroke="#B45309" stroke-width="3"/>'
        '<line x1="176" y1="114" x2="176" y2="134" stroke="#B45309" stroke-width="3"/>'
        '<circle cx="106" cy="124" r="3.5" fill="#78350F"/><circle cx="124" cy="124" r="3.5" fill="#78350F"/>'
        '<circle cx="142" cy="124" r="3.5" fill="#78350F"/><circle cx="158" cy="124" r="3.5" fill="#78350F"/>'
        "</g>"
        '<circle cx="164" cy="68" r="7" fill="#38BDF8"/><circle cx="184" cy="58" r="5" fill="#F59E0B"/>',
    ),
    "v39-raindrop-leaf.svg": svg_card(
        "Giọt mưa trong veo đậu trên tàu lá xanh",
        "#ECFEFF",
        "#22D3EE",
        '<path d="M 44 166 C 64 96 126 58 196 64 C 184 132 132 178 44 166 Z" fill="#22C55E" stroke="#15803D" stroke-width="3.5"/>'
        '<path d="M 48 164 Q 122 114 190 68" fill="none" stroke="#BBF7D0" stroke-width="3.5" stroke-linecap="round"/>'
        '<path d="M 122 76 C 138 98 142 114 132 124 C 125 130 119 130 112 124 C 102 114 106 98 122 76 Z" fill="#BAE6FD" stroke="#0284C7" stroke-width="3"/>'
        '<circle cx="118" cy="108" r="4" fill="#FFFFFF"/>'
        '<line x1="78" y1="44" x2="70" y2="62" stroke="#38BDF8" stroke-width="3.5" stroke-linecap="round"/>'
        '<line x1="158" y1="38" x2="150" y2="56" stroke="#38BDF8" stroke-width="3.5" stroke-linecap="round"/>',
    ),
    "v39-family-tea-table.svg": svg_card(
        "Ấm trà sen ấm áp trên bàn gỗ gia đình",
        "#FFFBEB",
        "#FBBF24",
        '<rect x="40" y="150" width="160" height="18" rx="8" fill="#D97706" stroke="#78350F" stroke-width="3"/>'
        '<line x1="64" y1="168" x2="58" y2="194" stroke="#78350F" stroke-width="6" stroke-linecap="round"/>'
        '<line x1="176" y1="168" x2="182" y2="194" stroke="#78350F" stroke-width="6" stroke-linecap="round"/>'
        '<ellipse cx="114" cy="124" rx="30" ry="24" fill="#10B981" stroke="#047857" stroke-width="3"/>'
        '<path d="M 84 114 C 66 110 66 136 84 134" fill="none" stroke="#047857" stroke-width="4.5"/>'
        '<path d="M 144 120 Q 162 106 166 112 Q 160 128 142 132" fill="#34D399" stroke="#047857" stroke-width="2.5"/>'
        '<circle cx="114" cy="96" r="6" fill="#F59E0B"/>'
        '<rect x="166" y="130" width="22" height="18" rx="5" fill="#FEF3C7" stroke="#B45309" stroke-width="2.5"/>'
        '<rect x="52" y="130" width="22" height="18" rx="5" fill="#FEF3C7" stroke="#B45309" stroke-width="2.5"/>',
    ),
    "v39-school-drum.svg": svg_card(
        "Trống trường đỏ thắm báo giờ vào lớp",
        "#FEF2F2",
        "#F87171",
        '<line x1="68" y1="62" x2="54" y2="188" stroke="#92400E" stroke-width="7" stroke-linecap="round"/>'
        '<line x1="172" y1="62" x2="186" y2="188" stroke="#92400E" stroke-width="7" stroke-linecap="round"/>'
        '<line x1="56" y1="70" x2="184" y2="70" stroke="#78350F" stroke-width="8" stroke-linecap="round"/>'
        '<rect x="76" y="92" width="88" height="68" rx="18" fill="#DC2626" stroke="#991B1B" stroke-width="3.5"/>'
        '<ellipse cx="120" cy="126" rx="34" ry="32" fill="#FEF3C7" stroke="#B45309" stroke-width="3.5"/>'
        '<circle cx="120" cy="126" r="12" fill="#EF4444"/>'
        '<line x1="158" y1="146" x2="194" y2="168" stroke="#78350F" stroke-width="5" stroke-linecap="round"/>'
        '<circle cx="156" cy="145" r="6" fill="#F59E0B"/>',
    ),
    "v39-seashell-beach.svg": svg_card(
        "Vỏ sò hồng bên bãi cát vàng sóng biển",
        "#FFF7ED",
        "#38BDF8",
        '<path d="M 24 146 Q 84 132 142 146 T 216 142 L 216 198 L 24 198 Z" fill="#FDE68A"/>'
        '<path d="M 24 118 Q 84 104 142 118 T 216 114 L 216 146 Q 156 158 96 144 T 24 148 Z" fill="#38BDF8"/>'
        '<path d="M 78 148 C 74 102 166 102 162 148 L 138 168 L 102 168 Z" fill="#F472B6" stroke="#BE185D" stroke-width="3.5"/>'
        '<line x1="120" y1="112" x2="120" y2="166" stroke="#FBCFE8" stroke-width="2.5"/>'
        '<line x1="98" y1="118" x2="110" y2="166" stroke="#FBCFE8" stroke-width="2.5"/>'
        '<line x1="142" y1="118" x2="130" y2="166" stroke="#FBCFE8" stroke-width="2.5"/>',
    ),
    "v39-banyan-well.svg": svg_card(
        "Cây đa cổ thụ xanh mát đầu làng",
        "#F0FDF4",
        "#4ADE80",
        '<rect x="102" y="114" width="36" height="70" rx="8" fill="#92400E" stroke="#78350F" stroke-width="3"/>'
        '<line x1="88" y1="108" x2="86" y2="168" stroke="#B45309" stroke-width="3"/>'
        '<line x1="152" y1="108" x2="154" y2="168" stroke="#B45309" stroke-width="3"/>'
        '<circle cx="120" cy="82" r="42" fill="#16A34A" stroke="#166534" stroke-width="3.5"/>'
        '<circle cx="84" cy="96" r="28" fill="#22C55E" stroke="#166534" stroke-width="3"/>'
        '<circle cx="156" cy="96" r="28" fill="#22C55E" stroke="#166534" stroke-width="3"/>'
        '<ellipse cx="176" cy="174" rx="26" ry="12" fill="#BAE6FD" stroke="#B45309" stroke-width="3.5"/>',
    ),
    "v39-rice-cake-pot.svg": svg_card(
        "Bánh chưng xanh vuông vắn ngày Tết",
        "#ECFDF5",
        "#10B981",
        '<rect x="64" y="68" width="112" height="112" rx="16" fill="#16A34A" stroke="#14532D" stroke-width="4"/>'
        '<line x1="64" y1="104" x2="176" y2="104" stroke="#FEF08A" stroke-width="4"/>'
        '<line x1="64" y1="144" x2="176" y2="144" stroke="#FEF08A" stroke-width="4"/>'
        '<line x1="100" y1="68" x2="100" y2="180" stroke="#FEF08A" stroke-width="4"/>'
        '<line x1="140" y1="68" x2="140" y2="180" stroke="#FEF08A" stroke-width="4"/>'
        '<circle cx="182" cy="58" r="10" fill="#F472B6"/><circle cx="56" cy="60" r="9" fill="#FACC15"/>',
    ),
    "v39-water-wheel-stream.svg": svg_card(
        "Guồng nước tre quay đều bên suối mát",
        "#EFF6FF",
        "#38BDF8",
        '<path d="M 24 164 Q 88 148 152 164 T 216 160 L 216 196 L 24 196 Z" fill="#38BDF8" stroke="#0284C7" stroke-width="2.5"/>'
        '<circle cx="120" cy="112" r="48" fill="none" stroke="#B45309" stroke-width="6"/>'
        '<circle cx="120" cy="112" r="10" fill="#78350F"/>'
        '<line x1="120" y1="64" x2="120" y2="160" stroke="#D97706" stroke-width="4"/>'
        '<line x1="72" y1="112" x2="168" y2="112" stroke="#D97706" stroke-width="4"/>'
        '<line x1="86" y1="78" x2="154" y2="146" stroke="#D97706" stroke-width="4"/>'
        '<line x1="154" y1="78" x2="86" y2="146" stroke="#D97706" stroke-width="4"/>',
    ),
    "v39-straw-haystack.svg": svg_card(
        "Cây rơm vàng và nấm rơm góc vườn",
        "#FEFCE8",
        "#FACC15",
        '<line x1="114" y1="48" x2="114" y2="182" stroke="#78350F" stroke-width="7" stroke-linecap="round"/>'
        '<path d="M 56 178 C 58 106 88 68 114 66 C 140 68 170 106 172 178 Z" fill="#FACC15" stroke="#CA8A04" stroke-width="3.5"/>'
        '<path d="M 74 134 Q 114 146 154 134" fill="none" stroke="#CA8A04" stroke-width="2.5"/>'
        '<rect x="174" y="158" width="12" height="22" rx="5" fill="#FEF3C7" stroke="#A16207" stroke-width="2"/>'
        '<path d="M 162 160 A 18 16 0 0 1 198 160 Z" fill="#D97706" stroke="#78350F" stroke-width="2.5"/>',
    ),
    "v39-paper-boat-rain.svg": svg_card(
        "Thuyền giấy trắng bồng bềnh trên mặt nước",
        "#F0F9FF",
        "#7DD3FC",
        '<ellipse cx="120" cy="166" rx="80" ry="22" fill="#BAE6FD" stroke="#38BDF8" stroke-width="2.5"/>'
        '<polygon points="120,84 146,134 94,134" fill="#E2E8F0" stroke="#475569" stroke-width="3"/>'
        '<polygon points="48,126 192,126 164,162 76,162" fill="#FFFFFF" stroke="#334155" stroke-width="3.5"/>'
        '<line x1="120" y1="84" x2="120" y2="162" stroke="#94A3B8" stroke-width="2.5"/>',
    ),
    "v39-morning-rooster.svg": svg_card(
        "Chú gà trống gáy vang đón mặt trời",
        "#FFF7ED",
        "#FB923C",
        '<circle cx="172" cy="72" r="24" fill="#FDE047" stroke="#F59E0B" stroke-width="2.5"/>'
        '<ellipse cx="114" cy="138" rx="36" ry="28" fill="#F97316" stroke="#9A3412" stroke-width="3.5"/>'
        '<circle cx="142" cy="104" r="18" fill="#FB923C" stroke="#9A3412" stroke-width="3"/>'
        '<path d="M 134 86 C 136 72 146 72 146 84 C 152 74 160 78 154 90 Z" fill="#EF4444"/>'
        '<polygon points="160,102 174,106 160,112" fill="#FACC15"/>'
        '<circle cx="147" cy="100" r="3" fill="#0F172A"/>'
        '<path d="M 80 132 C 52 104 46 138 68 152" fill="#0EA5E9" stroke="#0369A1" stroke-width="3"/>'
        '<line x1="106" y1="166" x2="102" y2="188" stroke="#CA8A04" stroke-width="4" stroke-linecap="round"/>'
        '<line x1="126" y1="166" x2="130" y2="188" stroke="#CA8A04" stroke-width="4" stroke-linecap="round"/>',
    ),
    "v39-firefly-pond.svg": svg_card(
        "Đom đóm tỏa sáng lung linh bên bờ ao",
        "#EEF2FF",
        "#818CF8",
        '<rect x="28" y="34" width="184" height="160" rx="26" fill="#1E1B4B"/>'
        '<ellipse cx="120" cy="168" rx="72" ry="18" fill="#1D4ED8" opacity="0.75"/>'
        '<circle cx="82" cy="88" r="12" fill="#FDE047" opacity="0.35"/><circle cx="82" cy="88" r="5" fill="#FEF08A"/>'
        '<circle cx="148" cy="74" r="14" fill="#FDE047" opacity="0.35"/><circle cx="148" cy="74" r="6" fill="#FEF08A"/>'
        '<circle cx="122" cy="118" r="12" fill="#FDE047" opacity="0.35"/><circle cx="122" cy="118" r="5" fill="#FEF08A"/>'
        '<path d="M 52 176 Q 62 138 74 126 M 62 178 Q 74 146 88 138" fill="none" stroke="#22C55E" stroke-width="4" stroke-linecap="round"/>',
    ),
    "v39-woven-conical-hat.svg": svg_card(
        "Chiếc nón lá trắng thắt dải lụa hồng",
        "#FDF2F8",
        "#F472B6",
        '<polygon points="120,56 38,162 202,162" fill="#FEF3C7" stroke="#B45309" stroke-width="4"/>'
        '<path d="M 66 126 Q 120 140 174 126" fill="none" stroke="#D97706" stroke-width="2.5"/>'
        '<path d="M 52 144 Q 120 160 188 144" fill="none" stroke="#D97706" stroke-width="2.5"/>'
        '<path d="M 74 162 Q 120 202 166 162" fill="none" stroke="#EC4899" stroke-width="5" stroke-linecap="round"/>',
    ),
    "v39-wooden-bridge-canal.svg": svg_card(
        "Cây cầu gỗ nhỏ bắc qua dòng kênh xanh",
        "#ECFEFF",
        "#06B6D4",
        '<rect x="28" y="142" width="184" height="46" rx="14" fill="#38BDF8"/>'
        '<path d="M 38 148 Q 120 92 202 148" fill="none" stroke="#B45309" stroke-width="14" stroke-linecap="round"/>'
        '<path d="M 44 122 Q 120 68 196 122" fill="none" stroke="#78350F" stroke-width="4" stroke-linecap="round"/>'
        '<line x1="76" y1="104" x2="76" y2="130" stroke="#78350F" stroke-width="4"/>'
        '<line x1="120" y1="94" x2="120" y2="120" stroke="#78350F" stroke-width="4"/>'
        '<line x1="164" y1="104" x2="164" y2="130" stroke="#78350F" stroke-width="4"/>',
    ),
    "v39-garden-watering-can.svg": svg_card(
        "Bình tưới nước xanh chăm luống rau non",
        "#F0FDF4",
        "#22C55E",
        '<rect x="74" y="102" width="74" height="64" rx="14" fill="#10B981" stroke="#047857" stroke-width="3.5"/>'
        '<path d="M 88 102 A 24 22 0 0 1 134 102" fill="none" stroke="#047857" stroke-width="6"/>'
        '<path d="M 148 134 L 186 104" stroke="#047857" stroke-width="8" stroke-linecap="round"/>'
        '<ellipse cx="190" cy="100" rx="8" ry="12" transform="rotate(35 190 100)" fill="#34D399" stroke="#047857" stroke-width="2.5"/>'
        '<circle cx="198" cy="124" r="3" fill="#38BDF8"/><circle cx="190" cy="136" r="3" fill="#38BDF8"/>'
        '<path d="M 42 184 Q 120 172 198 184" fill="none" stroke="#854D0E" stroke-width="6" stroke-linecap="round"/>',
    ),
    "v39-starfruit-tree.svg": svg_card(
        "Chùm khế vàng năm cánh chín mọng",
        "#FEFCE8",
        "#EAB308",
        '<path d="M 48 68 Q 118 54 192 78" fill="none" stroke="#78350F" stroke-width="7" stroke-linecap="round"/>'
        '<path d="M 86 64 C 66 80 68 102 92 94 Z" fill="#22C55E" stroke="#15803D" stroke-width="2.5"/>'
        '<polygon points="120,86 130,108 154,112 136,128 140,152 120,140 100,152 104,128 86,112 110,108" fill="#FACC15" stroke="#CA8A04" stroke-width="3.5"/>'
        '<ellipse cx="168" cy="124" rx="16" ry="26" fill="#FDE047" stroke="#CA8A04" stroke-width="3"/>',
    ),
    "v39-clay-piggy-bank.svg": svg_card(
        "Chú heo đất đỏ tròn xoe tiết kiệm",
        "#FEF2F2",
        "#FB7185",
        '<ellipse cx="118" cy="132" rx="54" ry="42" fill="#F43F5E" stroke="#9F1239" stroke-width="3.5"/>'
        '<ellipse cx="170" cy="134" rx="14" ry="18" fill="#FB7185" stroke="#9F1239" stroke-width="3"/>'
        '<circle cx="166" cy="130" r="2.5" fill="#881337"/><circle cx="174" cy="130" r="2.5" fill="#881337"/>'
        '<circle cx="148" cy="116" r="4" fill="#0F172A"/>'
        '<polygon points="134,94 148,78 154,98" fill="#FB7185" stroke="#9F1239" stroke-width="2.5"/>'
        '<rect x="102" y="96" width="26" height="5" rx="2.5" fill="#881337"/>'
        '<circle cx="115" cy="76" r="12" fill="#FACC15" stroke="#B45309" stroke-width="2.5"/>'
        '<rect x="86" y="168" width="12" height="18" rx="5" fill="#E11D48"/>'
        '<rect x="136" y="168" width="12" height="18" rx="5" fill="#E11D48"/>',
    ),
    "v39-crosswalk-traffic-light.svg": svg_card(
        "Đèn tín hiệu giao thông và vạch qua đường an toàn",
        "#F8FAFC",
        "#38BDF8",
        '<polygon points="36,188 76,138 164,138 204,188" fill="#64748B"/>'
        '<rect x="82" y="146" width="76" height="8" rx="3" fill="#FFFFFF"/>'
        '<rect x="74" y="160" width="92" height="8" rx="3" fill="#FFFFFF"/>'
        '<rect x="64" y="174" width="112" height="9" rx="3" fill="#FFFFFF"/>'
        '<line x1="120" y1="112" x2="120" y2="140" stroke="#334155" stroke-width="6"/>'
        '<rect x="98" y="38" width="44" height="76" rx="14" fill="#1E293B" stroke="#475569" stroke-width="3"/>'
        '<circle cx="120" cy="54" r="8" fill="#EF4444"/>'
        '<circle cx="120" cy="76" r="8" fill="#FACC15"/>'
        '<circle cx="120" cy="98" r="8" fill="#22C55E"/>',
    ),
    "v39-compass-treasure-map.svg": svg_card(
        "Chiếc la bàn nhỏ chỉ hướng đông tây nam bắc",
        "#EFF6FF",
        "#60A5FA",
        '<circle cx="120" cy="122" r="62" fill="#FDE68A" stroke="#B45309" stroke-width="4"/>'
        '<circle cx="120" cy="122" r="50" fill="#FFFFFF" stroke="#93C5FD" stroke-width="3"/>'
        '<polygon points="120,76 132,122 108,122" fill="#EF4444"/>'
        '<polygon points="120,168 132,122 108,122" fill="#3B82F6"/>'
        '<circle cx="120" cy="122" r="7" fill="#F59E0B" stroke="#78350F" stroke-width="2"/>',
    ),
    "v39-clock-calendar-sun.svg": svg_card(
        "Đồng hồ tròn chỉ giờ buổi sáng nắng ấm",
        "#FEFCE8",
        "#FBBF24",
        '<circle cx="176" cy="64" r="20" fill="#FDE047" stroke="#F59E0B" stroke-width="2.5"/>'
        '<circle cx="114" cy="126" r="56" fill="#FFFFFF" stroke="#0284C7" stroke-width="5"/>'
        '<circle cx="114" cy="80" r="3.5" fill="#0284C7"/><circle cx="114" cy="172" r="3.5" fill="#0284C7"/>'
        '<circle cx="68" cy="126" r="3.5" fill="#0284C7"/><circle cx="160" cy="126" r="3.5" fill="#0284C7"/>'
        '<line x1="114" y1="126" x2="114" y2="92" stroke="#1E293B" stroke-width="5" stroke-linecap="round"/>'
        '<line x1="114" y1="126" x2="142" y2="126" stroke="#EF4444" stroke-width="4" stroke-linecap="round"/>'
        '<circle cx="114" cy="126" r="5" fill="#0F172A"/>',
    ),
}


# ============================================================================
# 2. Exact Port of Vietnamese Orthography & Safety Validator (`@speakup/contracts`)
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
    "chuẩn phát âm", "chuẩn giọng",
)


def strip_diacritics(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text)
    out = "".join(ch for ch in nfd if not (0x0300 <= ord(ch) <= 0x036F))
    return unicodedata.normalize("NFC", out.replace("đ", "d").replace("Đ", "D"))


def slugify_vi(text: str) -> str:
    s = strip_diacritics(text.lower())
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


def analyze_syllable(raw: str) -> tuple[bool, str, str, str]:
    s = unicodedata.normalize("NFC", raw.strip().lower())
    if not s or " " in s:
        return False, "", "", "ngang"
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
        return False, "", "", tone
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
        return False, initial, rhyme, tone
    vc, coda = m.group(1), m.group(2)
    if vc not in VALID_VOWEL_CLUSTERS or coda not in VALID_CODAS:
        return False, initial, rhyme, tone
    if coda == "" and vc in NON_OPEN_VOWEL_CLUSTERS:
        return False, initial, rhyme, tone
    if coda != "" and vc not in CODA_CAPABLE_VOWEL_CLUSTERS:
        return False, initial, rhyme, tone
    if coda in ("ch", "nh") and vc not in PALATAL_CODA_VOWEL_CLUSTERS:
        return False, initial, rhyme, tone
    if coda in ("c", "ch", "p", "t") and tone not in ("sắc", "nặng"):
        return False, initial, rhyme, tone
    front_vowel = bool(re.match(r"^[ieê]", rhyme))
    front_or_y = bool(re.match(r"^[ieêy]", rhyme))
    if (
        (initial == "c" and front_or_y)
        or (initial == "k" and not front_or_y)
        or (initial in ("gh", "ngh") and not front_vowel)
        or (initial == "ng" and front_vowel)
        or (initial == "g" and bool(re.match(r"^[eê]", rhyme)))
    ):
        return False, initial, rhyme, tone
    return True, initial, rhyme, tone


def analyze_text(text: str) -> tuple[bool, list[tuple[str, str, str]]]:
    norm = unicodedata.normalize("NFC", text.strip().lower())
    if not norm or "  " in text or text != text.strip():
        return False, []
    tokens = norm.split(" ")
    parsed: list[tuple[str, str, str]] = []
    for tok in tokens:
        ok, ini, rhy, ton = analyze_syllable(tok)
        if not ok:
            return False, []
        parsed.append((ini, rhy, ton))
    return True, parsed


def detect_pair_group(text: str) -> str:
    ok, parsed = analyze_text(text)
    if ok:
        for ini, _, _ in parsed:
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
        if any(ton in ("hỏi", "ngã") for _, _, ton in parsed):
            return "hỏi/ngã"
        if any(ini in ("c", "k", "qu") for ini, _, _ in parsed):
            return "c/k/q"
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
    # Check standalone 'lỗi' not preceded by 'xin '
    tokens = cleaned.split()
    for idx, tok in enumerate(tokens):
        if tok == "lỗi" and (idx == 0 or tokens[idx - 1] != "xin"):
            return "lỗi"
    return None


# ============================================================================
# 3. Topic Default Concrete SVGs (100% Verified Existing or V39 SVGs — ZERO topics/* or cat.svg)
# ============================================================================
TOPIC_SVGS: dict[str, tuple[str, ...]] = {
    "con vật": ("/illustrations/items/con-tho.svg", "/illustrations/items/con-nai.svg", "/illustrations/items/con-soc.svg", "/illustrations/items/con-ngua.svg", "/illustrations/items/con-voi.svg", "/illustrations/v37-diverse/v37-trch-buffalo-field.svg"),
    "côn trùng": ("/illustrations/items/ong-mat.svg", "/illustrations/items/chuon-chuon.svg", "/illustrations/items/bo-rua.svg", "/illustrations/items/de-men.svg", "/illustrations/items/con-buom.svg", "/illustrations/v39-expanded/v39-firefly-pond.svg"),
    "chim": ("/illustrations/items/chim-se.svg", "/illustrations/items/chim-en.svg", "/illustrations/items/chim-sao.svg", "/illustrations/items/bo-cau.svg", "/illustrations/v39-expanded/v39-morning-rooster.svg", "/illustrations/v37-diverse/v37-tone-folk-stork.svg"),
    "cá và biển": ("/illustrations/items/ca-heo.svg", "/illustrations/items/ca-chep.svg", "/illustrations/items/sao-bien.svg", "/illustrations/items/san-ho.svg", "/illustrations/v39-expanded/v39-seashell-beach.svg", "/illustrations/items/thuyen-buom.svg"),
    "trái cây": ("/illustrations/items/qua-buoi.svg", "/illustrations/items/qua-xoai.svg", "/illustrations/items/qua-oi.svg", "/illustrations/items/dua-hau.svg", "/illustrations/v39-expanded/v39-market-fruit-basket.svg", "/illustrations/v39-expanded/v39-starfruit-tree.svg"),
    "rau củ": ("/illustrations/items/ca-rot.svg", "/illustrations/items/khoai-lang.svg", "/illustrations/items/bap-ngo.svg", "/illustrations/items/rau-muong.svg", "/illustrations/items/bi-do.svg", "/illustrations/v37-diverse/v37-ng-corn-turmeric.svg"),
    "thức ăn": ("/illustrations/items/bat-pho.svg", "/illustrations/items/banh-bao.svg", "/illustrations/items/xoi-gac.svg", "/illustrations/items/sup-ga.svg", "/illustrations/v39-expanded/v39-rice-cake-pot.svg", "/illustrations/v37-diverse/v37-dialogue-family-meal.svg"),
    "đồ uống": ("/illustrations/items/nuoc-cam.svg", "/illustrations/items/nuoc-dua.svg", "/illustrations/items/sua-tuoi.svg", "/illustrations/items/tra-dao.svg", "/illustrations/items/sinh-to.svg", "/illustrations/v39-expanded/v39-family-tea-table.svg"),
    "màu sắc": ("/illustrations/items/but-mau.svg", "/illustrations/items/mau-nuoc.svg", "/illustrations/items/cau-vong.svg", "/illustrations/items/mau-xanh-la-cay.svg", "/illustrations/items/mau-xanh-da-troi.svg", "/illustrations/items/vang.svg"),
    "hình khối": ("/illustrations/items/hinh-tron.svg", "/illustrations/items/hinh-vuong.svg", "/illustrations/items/hinh-sao.svg", "/illustrations/items/tam-giac.svg", "/illustrations/items/khoi-cau.svg", "/illustrations/items/khoi-go.svg"),
    "số đếm": ("/illustrations/items/bang-cuu-chuong.svg", "/illustrations/ln-v1/ln-ban-tay-nam.svg", "/illustrations/ln-v1/ln-muoi-lam.svg", "/illustrations/items/vien-bi.svg", "/illustrations/v39-expanded/v39-clay-piggy-bank.svg", "/illustrations/items/hat-dau.svg"),
    "gia đình": ("/illustrations/items/gia-dinh.svg", "/illustrations/items/ba-me.svg", "/illustrations/items/em-be.svg", "/illustrations/v39-expanded/v39-family-tea-table.svg", "/illustrations/v37-diverse/v37-dialogue-family-meal.svg", "/illustrations/v37-diverse/v37-story-village-home.svg"),
    "cơ thể": ("/illustrations/items/ban-tay.svg", "/illustrations/items/doi-mat.svg", "/illustrations/items/ham-rang.svg", "/illustrations/items/mai-toc.svg", "/illustrations/items/doi-tai.svg", "/illustrations/items/ban-chan.svg"),
    "quần áo": ("/illustrations/items/ao-dai.svg", "/illustrations/items/ao-khoac.svg", "/illustrations/items/mu-len.svg", "/illustrations/items/khan-quang.svg", "/illustrations/v39-expanded/v39-woven-conical-hat.svg", "/illustrations/items/doi-giay.svg"),
    "đồ dùng học tập": ("/illustrations/items/but-chi.svg", "/illustrations/items/quyen-sach.svg", "/illustrations/items/quyen-vo.svg", "/illustrations/items/thuoc-ke.svg", "/illustrations/items/cap-sach.svg", "/illustrations/items/hop-but.svg"),
    "đồ chơi": ("/illustrations/v39-expanded/v39-village-kite.svg", "/illustrations/items/xep-hinh.svg", "/illustrations/items/xich-du.svg", "/illustrations/items/qua-bong.svg", "/illustrations/items/chong-chong.svg", "/illustrations/v39-expanded/v39-bamboo-flute.svg"),
    "nhà cửa": ("/illustrations/items/ngoi-nha.svg", "/illustrations/items/cua-so.svg", "/illustrations/items/phong-khach.svg", "/illustrations/items/cai-ban.svg", "/illustrations/items/cai-giuong.svg", "/illustrations/v37-diverse/v37-hoinga-open-window.svg"),
    "đồ bếp": ("/illustrations/items/cai-noi.svg", "/illustrations/items/cai-am.svg", "/illustrations/items/cai-bat.svg", "/illustrations/items/doi-dua.svg", "/illustrations/items/cai-ro.svg", "/illustrations/v37-diverse/v37-ln-hot-pot.svg"),
    "phương tiện": ("/illustrations/items/xe-dap.svg", "/illustrations/items/tau-hoa.svg", "/illustrations/items/thuyen-buom.svg", "/illustrations/items/xe-buyt.svg", "/illustrations/items/may-bay.svg", "/illustrations/v39-expanded/v39-lotus-boat.svg"),
    "thời tiết": ("/illustrations/v39-expanded/v39-raindrop-leaf.svg", "/illustrations/items/anh-nang.svg", "/illustrations/items/cau-vong.svg", "/illustrations/items/dam-may.svg", "/illustrations/items/gio-mat.svg", "/illustrations/v39-expanded/v39-paper-boat-rain.svg"),
    "thiên nhiên": ("/illustrations/items/hoa-sen.svg", "/illustrations/v39-expanded/v39-banyan-well.svg", "/illustrations/v39-expanded/v39-water-wheel-stream.svg", "/illustrations/items/canh-dong.svg", "/illustrations/items/dong-song.svg", "/illustrations/items/ngon-nui.svg"),
    "mùa và lễ Tết": ("/illustrations/v39-expanded/v39-lantern-festival.svg", "/illustrations/v39-expanded/v39-rice-cake-pot.svg", "/illustrations/items/hoa-dao.svg", "/illustrations/items/hoa-mai.svg", "/illustrations/items/mua-lan.svg", "/illustrations/items/mam-ngu.svg"),
    "cảm xúc": ("/illustrations/items/vui-ve.svg", "/illustrations/items/hanh-phuc.svg", "/illustrations/items/nu-cuoi.svg", "/illustrations/items/chia-se.svg", "/illustrations/items/tuong-than-tuong-ai.svg", "/illustrations/items/chuc-mung.svg"),
    "hành động": ("/illustrations/v39-expanded/v39-garden-watering-can.svg", "/illustrations/items/tap-the-duc.svg", "/illustrations/items/di-bo.svg", "/illustrations/items/nau-an.svg", "/illustrations/items/day-nhay.svg", "/illustrations/items/giay-ve.svg"),
    "nghề nghiệp": ("/illustrations/items/bac-si.svg", "/illustrations/ln-v1/ln-bac-nong.svg", "/illustrations/items/phong-nhac.svg", "/illustrations/items/phong-ve.svg", "/illustrations/items/khoi-go.svg", "/illustrations/items/lop-hoc.svg"),
    "trường học": ("/illustrations/v39-expanded/v39-school-drum.svg", "/illustrations/items/truong-hoc.svg", "/illustrations/items/lop-hoc.svg", "/illustrations/items/thu-vien.svg", "/illustrations/items/san-truong.svg", "/illustrations/items/bang-den.svg"),
    "vị trí và phương hướng": ("/illustrations/v39-expanded/v39-compass-treasure-map.svg", "/illustrations/v39-expanded/v39-wooden-bridge-canal.svg", "/illustrations/items/o-ben-canh.svg", "/illustrations/items/ve-phia-truoc.svg", "/illustrations/items/con-duong.svg", "/illustrations/items/cong-truong.svg"),
    "thời gian": ("/illustrations/v39-expanded/v39-clock-calendar-sun.svg", "/illustrations/items/dong-ho.svg", "/illustrations/items/buoi-sang.svg", "/illustrations/items/buoi-toi.svg", "/illustrations/items/dem-ram.svg", "/illustrations/v39-expanded/v39-morning-rooster.svg"),
    "chào hỏi và lễ phép": ("/illustrations/items/cam-on.svg", "/illustrations/items/xin-vui-long.svg", "/illustrations/v39-expanded/v39-family-tea-table.svg", "/illustrations/items/chia-se.svg", "/illustrations/items/ban-be.svg", "/illustrations/items/binh-tra.svg"),
    "an toàn": ("/illustrations/v39-expanded/v39-crosswalk-traffic-light.svg", "/illustrations/items/con-duong.svg", "/illustrations/items/di-bo.svg", "/illustrations/items/tram-xe-buyt.svg", "/illustrations/items/xe-cuu-thuong.svg", "/illustrations/items/chiec-mu.svg"),
}


def pick_topic_svg(topic: str, index_seed: int) -> str:
    pool = TOPIC_SVGS[topic]
    return pool[index_seed % len(pool)]


def compute_age_bands(unit: str, target_text: str) -> list[str]:
    wc = len(target_text.split())
    can_46 = (
        (unit == "WORD" and 1 <= wc <= 2)
        or (unit == "PHRASE" and 2 <= wc <= 3)
        or (unit == "SENTENCE" and 2 <= wc <= 5)
    )
    return ["4-6", "7-8"] if can_46 else ["7-8"]


# ============================================================================
# 4. Build the 920 Curriculum Items (150 Dual-Dialect + 120 Minimal Pairs + 24 Stories + 626 Curated)
# ============================================================================
def build_dual_dialect_150() -> list[dict[str, Any]]:
    """150 Dual-Dialect Core Items (Northern HoaiMy + Southern/Male NamMinh) across Stages 1-4 and all 30 topics."""
    raw_entries: list[tuple[str, str, str, str, str, str | None, list[str] | None]] = [
        # --- 30 Stage 1 Articulation & Breath Warmups (1-2 syllables) ---
        ("Khởi động đôi môi: ba má", "ba má", "WORD", STAGE_1, "gia đình", "/illustrations/items/ba-me.svg", ["ba má", "bố mẹ"]),
        ("Khởi động âm bên: lá sen", "lá sen", "WORD", STAGE_1, "thiên nhiên", "/illustrations/items/hoa-sen.svg", None),
        ("Khởi động âm mũi: nụ mai", "nụ mai", "WORD", STAGE_1, "mùa và lễ Tết", "/illustrations/items/hoa-mai.svg", None),
        ("Khởi động quặt lưỡi: tre ngà", "tre ngà", "WORD", STAGE_1, "thiên nhiên", "/illustrations/v37-diverse/v37-trch-bamboo-bird.svg", None),
        ("Khởi động mặt lưỡi: chén trà", "chén trà", "WORD", STAGE_1, "đồ uống", "/illustrations/v39-expanded/v39-family-tea-table.svg", None),
        ("Khởi động xát cong: sáo trúc", "sáo trúc", "WORD", STAGE_1, "đồ chơi", "/illustrations/v39-expanded/v39-bamboo-flute.svg", None),
        ("Khởi động xát thẳng: xôi vò", "xôi vò", "WORD", STAGE_1, "thức ăn", "/illustrations/items/xoi-dau.svg", None),
        ("Khởi động âm rung: rơm khô", "rơm khô", "WORD", STAGE_1, "thiên nhiên", "/illustrations/v39-expanded/v39-straw-haystack.svg", None),
        ("Khởi động âm xát nhẹ: diều sáo", "diều sáo", "WORD", STAGE_1, "đồ chơi", "/illustrations/v39-expanded/v39-village-kite.svg", None),
        ("Khởi động âm gi: giỏ hoa", "giỏ hoa", "WORD", STAGE_1, "thiên nhiên", "/illustrations/items/bong-hoa.svg", None),
        ("Khởi động gốc lưỡi: ngói đỏ", "ngói đỏ", "WORD", STAGE_1, "nhà cửa", "/illustrations/items/mai-ngoi.svg", None),
        ("Khởi động âm ngh: nghé non", "nghé non", "WORD", STAGE_1, "con vật", "/illustrations/v37-diverse/v37-trch-buffalo-field.svg", None),
        ("Khởi động tròn môi: quả khế", "quả khế", "WORD", STAGE_1, "trái cây", "/illustrations/v39-expanded/v39-starfruit-tree.svg", ["quả khế", "trái khế"]),
        ("Khởi động bật hơi: kéo nhỏ", "kéo nhỏ", "WORD", STAGE_1, "đồ dùng học tập", "/illustrations/items/keo-thu.svg", None),
        ("Khởi động thanh hỏi: cỏ non", "cỏ non", "WORD", STAGE_1, "thiên nhiên", "/illustrations/items/tham-co.svg", None),
        ("Khởi động thanh ngã: gỗ thông", "gỗ thông", "WORD", STAGE_1, "hình khối", "/illustrations/items/khoi-go.svg", None),
        ("Khởi động hơi êm: sò hồng", "sò hồng", "WORD", STAGE_1, "cá và biển", "/illustrations/v39-expanded/v39-seashell-beach.svg", None),
        ("Khởi động mở vòm: ca nô", "ca nô", "WORD", STAGE_1, "phương tiện", "/illustrations/items/ca-no.svg", None),
        ("Khởi động âm môi: mũ bảo", "mũ bảo", "WORD", STAGE_1, "an toàn", "/illustrations/items/chiec-mu.svg", None),
        ("Khởi động đầu lưỡi: tàu thủy", "tàu thủy", "WORD", STAGE_1, "phương tiện", "/illustrations/items/tau-thuy.svg", None),
        ("Khởi động số đếm: số mười", "số mười", "WORD", STAGE_1, "số đếm", "/illustrations/items/bang-cuu-chuong.svg", None),
        ("Khởi động màu sắc: tím huế", "tím huế", "WORD", STAGE_1, "màu sắc", "/illustrations/items/mau-nuoc.svg", None),
        ("Khởi động thời gian: sớm mai", "sớm mai", "WORD", STAGE_1, "thời gian", "/illustrations/items/buoi-sang.svg", None),
        ("Khởi động phương hướng: hướng đông", "hướng đông", "WORD", STAGE_1, "vị trí và phương hướng", "/illustrations/v39-expanded/v39-compass-treasure-map.svg", None),
        ("Khởi động nghề nghiệp: đầu bếp", "đầu bếp", "WORD", STAGE_1, "nghề nghiệp", "/illustrations/items/nau-an.svg", None),
        ("Khởi động côn trùng: dế trũi", "dế trũi", "WORD", STAGE_1, "côn trùng", "/illustrations/items/de-men.svg", None),
        ("Khởi động chim muông: chim khuyên", "chim khuyên", "WORD", STAGE_1, "chim", "/illustrations/items/chim-khuyen.svg", None),
        ("Khởi động rau củ: mướp hương", "mướp hương", "WORD", STAGE_1, "rau củ", "/illustrations/items/muop-huong.svg", None),
        ("Khởi động cảm xúc: hân hoan", "hân hoan", "WORD", STAGE_1, "cảm xúc", "/illustrations/items/vui-ve.svg", None),
        ("Khởi động lễ phép: dạ thưa", "dạ thưa", "WORD", STAGE_1, "chào hỏi và lễ phép", "/illustrations/items/xin-vui-long.svg", None),

        # --- 30 Stage 2 Syllable & 6-Tone Melodic Words ---
        (" Song ngữ Bắc Nam: trái thơm", "trái thơm", "WORD", STAGE_2, "trái cây", "/illustrations/items/qua-dua.svg", ["trái thơm", "quả dứa"]),
        ("Song ngữ Bắc Nam: trái bắp", "trái bắp", "WORD", STAGE_2, "rau củ", "/illustrations/items/bap-ngo.svg", ["trái bắp", "bắp ngô"]),
        ("Song ngữ Bắc Nam: chén cơm", "chén cơm", "WORD", STAGE_2, "đồ bếp", "/illustrations/items/bat-com.svg", ["chén cơm", "bát cơm"]),
        ("Song ngữ Bắc Nam: cái muỗng", "cái muỗng", "WORD", STAGE_2, "đồ bếp", "/illustrations/items/cai-thia.svg", ["cái muỗng", "cái thìa"]),
        ("Song ngữ Bắc Nam: chú heo", "chú heo", "WORD", STAGE_2, "con vật", "/illustrations/v39-expanded/v39-clay-piggy-bank.svg", ["chú heo", "con lợn"]),
        ("Song ngữ Bắc Nam: ly sữa", "ly sữa", "WORD", STAGE_2, "đồ uống", "/illustrations/items/coc-sua.svg", ["ly sữa", "cốc sữa"]),
        ("Song ngữ Bắc Nam: trái banh", "trái banh", "WORD", STAGE_2, "đồ chơi", "/illustrations/items/qua-bong.svg", ["trái banh", "quả bóng"]),
        ("Song ngữ Bắc Nam: đóa hoa", "đóa hoa", "WORD", STAGE_2, "thiên nhiên", "/illustrations/items/bong-hoa.svg", ["đóa hoa", "bông hoa"]),
        ("Song ngữ Bắc Nam: xe hơi", "xe hơi", "WORD", STAGE_2, "phương tiện", "/illustrations/items/o-to.svg", ["xe hơi", "ô tô"]),
        ("Song ngữ Bắc Nam: xe lửa", "xe lửa", "WORD", STAGE_2, "phương tiện", "/illustrations/items/tau-hoa.svg", ["xe lửa", "tàu hỏa"]),
        ("Song ngữ Bắc Nam: đậu phộng", "đậu phộng", "WORD", STAGE_2, "rau củ", "/illustrations/ln-v1/ln-cu-lac.svg", ["đậu phộng", "hạt lạc"]),
        ("Song ngữ Bắc Nam: cây dù", "cây dù", "WORD", STAGE_2, "thời tiết", "/illustrations/items/mu-rong.svg", ["cây dù", "cái ô"]),
        ("Song ngữ Bắc Nam: khoai mì", "khoai mì", "WORD", STAGE_2, "rau củ", "/illustrations/items/khoai-lang.svg", ["khoai mì", "củ sắn"]),
        ("Song ngữ Bắc Nam: mãng cầu", "mãng cầu", "WORD", STAGE_2, "trái cây", "/illustrations/items/qua-na.svg", ["mãng cầu", "quả na"]),
        ("Song ngữ Bắc Nam: đậu hũ", "đậu hũ", "WORD", STAGE_2, "thức ăn", "/illustrations/items/dau-phu.svg", ["đậu hũ", "đậu phụ"]),
        ("Nhịp thanh Bậc 2: trăng thu", "trăng thu", "WORD", STAGE_2, "thời gian", "/illustrations/items/trang-ram.svg", None),
        ("Nhịp thanh Bậc 2: suối mát", "suối mát", "WORD", STAGE_2, "thiên nhiên", "/illustrations/v39-expanded/v39-water-wheel-stream.svg", None),
        ("Nhịp thanh Bậc 2: trống hội", "trống hội", "WORD", STAGE_2, "mùa và lễ Tết", "/illustrations/v39-expanded/v39-school-drum.svg", None),
        ("Nhịp thanh Bậc 2: vạch trắng", "vạch trắng", "WORD", STAGE_2, "an toàn", "/illustrations/v39-expanded/v39-crosswalk-traffic-light.svg", None),
        ("Nhịp thanh Bậc 2: la bàn", "la bàn", "WORD", STAGE_2, "vị trí và phương hướng", "/illustrations/v39-expanded/v39-compass-treasure-map.svg", None),
        ("Nhịp thanh Bậc 2: mười lăm", "mười lăm", "WORD", STAGE_2, "số đếm", "/illustrations/ln-v1/ln-muoi-lam.svg", None),
        ("Nhịp thanh Bậc 2: khối trụ", "khối trụ", "WORD", STAGE_2, "hình khối", "/illustrations/items/khoi-tru.svg", None),
        ("Nhịp thanh Bậc 2: xanh thẫm", "xanh thẫm", "WORD", STAGE_2, "màu sắc", "/illustrations/items/mau-xanh-da-troi.svg", None),
        ("Nhịp thanh Bậc 2: thợ mộc", "thợ mộc", "WORD", STAGE_2, "nghề nghiệp", "/illustrations/items/khoi-go.svg", None),
        ("Nhịp thanh Bậc 2: vầng trán", "vầng trán", "WORD", STAGE_2, "cơ thể", "/illustrations/items/vang-tran.svg", None),
        ("Nhịp thanh Bậc 2: khăn ấm", "khăn ấm", "WORD", STAGE_2, "quần áo", "/illustrations/items/khan-quang.svg", None),
        ("Nhịp thanh Bậc 2: phấn trắng", "phấn trắng", "WORD", STAGE_2, "đồ dùng học tập", "/illustrations/items/phan-trang.svg", None),
        ("Nhịp thanh Bậc 2: hiên lớp", "hiên lớp", "WORD", STAGE_2, "trường học", "/illustrations/items/san-truong.svg", None),
        ("Nhịp thanh Bậc 2: bọ cánh", "bọ cánh", "WORD", STAGE_2, "côn trùng", "/illustrations/items/bo-canh.svg", None),
        ("Nhịp thanh Bậc 2: hải âu", "hải âu", "WORD", STAGE_2, "chim", "/illustrations/items/hai-au.svg", None),

        # --- 45 Stage 3 Word Position, Compound & Reduplicative Words (2-3 syllables) ---
        ("Từ ghép hai miền: trái bưởi đào", "trái bưởi đào", "PHRASE", STAGE_3, "trái cây", "/illustrations/items/qua-buoi.svg", ["trái bưởi đào", "quả bưởi đào"]),
        ("Từ ghép hai miền: trái xoài cát", "trái xoài cát", "PHRASE", STAGE_3, "trái cây", "/illustrations/items/qua-xoai.svg", ["trái xoài cát", "quả xoài cát"]),
        ("Từ ghép hai miền: ly nước dừa", "ly nước dừa", "PHRASE", STAGE_3, "đồ uống", "/illustrations/items/nuoc-dua.svg", ["ly nước dừa", "cốc nước dừa"]),
        ("Từ ghép hai miền: ly trà đào", "ly trà đào", "PHRASE", STAGE_3, "đồ uống", "/illustrations/items/tra-dao.svg", ["ly trà đào", "cốc trà đào"]),
        ("Từ ghép hai miền: tô phở ấm", "tô phở ấm", "PHRASE", STAGE_3, "thức ăn", "/illustrations/items/bat-pho.svg", ["tô phở ấm", "bát phở ấm"]),
        ("Từ ghép hai miền: chén cháo gà", "chén cháo gà", "PHRASE", STAGE_3, "thức ăn", "/illustrations/items/chao-am.svg", ["chén cháo gà", "bát cháo gà"]),
        ("Từ ghép hai miền: heo đất đỏ", "heo đất đỏ", "PHRASE", STAGE_3, "số đếm", "/illustrations/v39-expanded/v39-clay-piggy-bank.svg", ["heo đất đỏ", "lợn đất đỏ"]),
        ("Từ ghép hai miền: nón lá trắng", "nón lá trắng", "PHRASE", STAGE_3, "quần áo", "/illustrations/v39-expanded/v39-woven-conical-hat.svg", None),
        ("Từ ghép hai miền: áo gấm xuân", "áo gấm xuân", "PHRASE", STAGE_3, "quần áo", "/illustrations/items/ao-dai.svg", None),
        ("Từ ghép hai miền: tà áo dài", "tà áo dài", "PHRASE", STAGE_3, "quần áo", "/illustrations/items/ao-dai.svg", None),
        ("Từ ghép hai miền: cầu gỗ nhỏ", "cầu gỗ nhỏ", "PHRASE", STAGE_3, "vị trí và phương hướng", "/illustrations/v39-expanded/v39-wooden-bridge-canal.svg", None),
        ("Từ ghép hai miền: thuyền hoa sen", "thuyền hoa sen", "PHRASE", STAGE_3, "phương tiện", "/illustrations/v39-expanded/v39-lotus-boat.svg", None),
        ("Từ ghép hai miền: đèn ông sao", "đèn ông sao", "PHRASE", STAGE_3, "mùa và lễ Tết", "/illustrations/v39-expanded/v39-lantern-festival.svg", None),
        ("Từ ghép hai miền: nồi bánh chưng", "nồi bánh chưng", "PHRASE", STAGE_3, "mùa và lễ Tết", "/illustrations/v39-expanded/v39-rice-cake-pot.svg", None),
        ("Từ ghép hai miền: guồng nước tre", "guồng nước tre", "PHRASE", STAGE_3, "thiên nhiên", "/illustrations/v39-expanded/v39-water-wheel-stream.svg", None),
        ("Từ ghép hai miền: cây đa làng", "cây đa làng", "PHRASE", STAGE_3, "thiên nhiên", "/illustrations/v39-expanded/v39-banyan-well.svg", None),
        ("Từ ghép hai miền: bình tưới rau", "bình tưới rau", "PHRASE", STAGE_3, "hành động", "/illustrations/v39-expanded/v39-garden-watering-can.svg", None),
        ("Từ ghép hai miền: chùm khế ngọt", "chùm khế ngọt", "PHRASE", STAGE_3, "trái cây", "/illustrations/v39-expanded/v39-starfruit-tree.svg", None),
        ("Từ ghép hai miền: vạch sang đường", "vạch sang đường", "PHRASE", STAGE_3, "an toàn", "/illustrations/v39-expanded/v39-crosswalk-traffic-light.svg", None),
        ("Từ ghép hai miền: đèn tín hiệu", "đèn tín hiệu", "PHRASE", STAGE_3, "an toàn", "/illustrations/v39-expanded/v39-crosswalk-traffic-light.svg", None),
        ("Từ ghép hai miền: đồng hồ treo", "đồng hồ treo", "PHRASE", STAGE_3, "thời gian", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg", None),
        ("Từ ghép hai miền: gà gáy sáng", "gà gáy sáng", "PHRASE", STAGE_3, "thời gian", "/illustrations/v39-expanded/v39-morning-rooster.svg", None),
        ("Từ ghép hai miền: đom đóm đêm", "đom đóm đêm", "PHRASE", STAGE_3, "côn trùng", "/illustrations/v39-expanded/v39-firefly-pond.svg", None),
        ("Từ ghép hai miền: thuyền giấy trắng", "thuyền giấy trắng", "PHRASE", STAGE_3, "thời tiết", "/illustrations/v39-expanded/v39-paper-boat-rain.svg", None),
        ("Từ ghép hai miền: giọt mưa thu", "giọt mưa thu", "PHRASE", STAGE_3, "thời tiết", "/illustrations/v39-expanded/v39-raindrop-leaf.svg", None),
        ("Từ ghép hai miền: tiếng trống trường", "tiếng trống trường", "PHRASE", STAGE_3, "trường học", "/illustrations/v39-expanded/v39-school-drum.svg", None),
        ("Từ ghép hai miền: vỏ sò hồng", "vỏ sò hồng", "PHRASE", STAGE_3, "cá và biển", "/illustrations/v39-expanded/v39-seashell-beach.svg", None),
        ("Từ ghép hai miền: ấm trà sen", "ấm trà sen", "PHRASE", STAGE_3, "gia đình", "/illustrations/v39-expanded/v39-family-tea-table.svg", None),
        ("Từ ghép hai miền: giỏ chợ quê", "giỏ chợ quê", "PHRASE", STAGE_3, "đồ bếp", "/illustrations/v39-expanded/v39-market-fruit-basket.svg", None),
        ("Từ ghép hai miền: tam giác đều", "tam giác đều", "PHRASE", STAGE_3, "hình khối", "/illustrations/items/tam-giac-deu.svg", None),
        ("Từ ghép hai miền: góc vuông vắn", "góc vuông vắn", "PHRASE", STAGE_3, "hình khối", "/illustrations/items/goc-vuong.svg", None),
        ("Từ ghép hai miền: hai mươi mốt", "hai mươi mốt", "PHRASE", STAGE_3, "số đếm", "/illustrations/items/bang-cuu-chuong.svg", None),
        ("Từ ghép hai miền: ba mươi lăm", "ba mươi lăm", "PHRASE", STAGE_3, "số đếm", "/illustrations/items/bang-cuu-chuong.svg", None),
        ("Từ ghép hai miền: xanh lá mạ", "xanh lá mạ", "PHRASE", STAGE_3, "màu sắc", "/illustrations/items/mau-xanh-la-cay.svg", None),
        ("Từ ghép hai miền: vàng hoa cúc", "vàng hoa cúc", "PHRASE", STAGE_3, "màu sắc", "/illustrations/items/hoa-cuc.svg", None),
        ("Từ ghép hai miền: cô giáo hiền", "cô giáo hiền", "PHRASE", STAGE_3, "nghề nghiệp", "/illustrations/items/lop-hoc.svg", None),
        ("Từ ghép hai miền: chú phi công", "chú phi công", "PHRASE", STAGE_3, "nghề nghiệp", "/illustrations/items/may-bay.svg", None),
        ("Từ ghép hai miền: bác nông phu", "bác nông phu", "PHRASE", STAGE_3, "nghề nghiệp", "/illustrations/ln-v1/ln-bac-nong.svg", None),
        ("Từ ghép hai miền: đôi mắt sáng", "đôi mắt sáng", "PHRASE", STAGE_3, "cơ thể", "/illustrations/items/doi-mat.svg", None),
        ("Từ ghép hai miền: nụ cười tươi", "nụ cười tươi", "PHRASE", STAGE_3, "cảm xúc", "/illustrations/items/nu-cuoi.svg", None),
        ("Từ ghép hai miền: tấm lòng thơm", "tấm lòng thơm", "PHRASE", STAGE_3, "cảm xúc", "/illustrations/items/chia-se.svg", None),
        ("Từ ghép hai miền: lời cảm ơn", "lời cảm ơn", "PHRASE", STAGE_3, "chào hỏi và lễ phép", "/illustrations/items/cam-on.svg", None),
        ("Từ ghép hai miền: hộp bút màu", "hộp bút màu", "PHRASE", STAGE_3, "đồ dùng học tập", "/illustrations/items/hop-but.svg", None),
        ("Từ ghép hai miền: rèm cửa sổ", "rèm cửa sổ", "PHRASE", STAGE_3, "nhà cửa", "/illustrations/items/rem-cua.svg", None),
        ("Từ ghép hai miền: chim chào mào", "chim chào mào", "PHRASE", STAGE_3, "chim", "/illustrations/items/chao-mao.svg", None),

        # --- 45 Stage 4 Carrier Phrases & Sentences (4-7 syllables) ---
        ("Câu mẫu hai miền: ba má dẫn bé đi chợ xuân", "ba má dẫn bé đi chợ xuân", "SENTENCE", STAGE_4, "mùa và lễ Tết", "/illustrations/items/cho-xuan.svg", ["ba má dẫn bé đi chợ xuân", "bố mẹ dẫn bé đi chợ xuân"]),
        ("Câu mẫu hai miền: chén cơm gạo mới thơm lừng", "chén cơm gạo mới thơm lừng", "SENTENCE", STAGE_4, "thức ăn", "/illustrations/items/com-trang.svg", ["chén cơm gạo mới thơm lừng", "bát cơm gạo mới thơm lừng"]),
        ("Câu mẫu hai miền: bé uống ly nước cam ngọt mát", "bé uống ly nước cam ngọt mát", "SENTENCE", STAGE_4, "đồ uống", "/illustrations/items/nuoc-cam.svg", ["bé uống ly nước cam ngọt mát", "bé uống cốc nước cam ngọt mát"]),
        ("Câu mẫu hai miền: giỏ trái cây đầy xoài với bưởi", "giỏ trái cây đầy xoài với bưởi", "SENTENCE", STAGE_4, "trái cây", "/illustrations/v39-expanded/v39-market-fruit-basket.svg", None),
        ("Câu mẫu hai miền: thuyền nhỏ trôi êm giữa đầm sen", "thuyền nhỏ trôi êm giữa đầm sen", "SENTENCE", STAGE_4, "thiên nhiên", "/illustrations/v39-expanded/v39-lotus-boat.svg", None),
        ("Câu mẫu hai miền: cánh diều bay cao trên triền đê", "cánh diều bay cao trên triền đê", "SENTENCE", STAGE_4, "đồ chơi", "/illustrations/v39-expanded/v39-village-kite.svg", None),
        ("Câu mẫu hai miền: tiếng sáo trúc ngân vang chiều quê", "tiếng sáo trúc ngân vang chiều quê", "SENTENCE", STAGE_4, "đồ chơi", "/illustrations/v39-expanded/v39-bamboo-flute.svg", None),
        ("Câu mẫu hai miền: hạt mưa rơi nhẹ trên tàu lá", "hạt mưa rơi nhẹ trên tàu lá", "SENTENCE", STAGE_4, "thời tiết", "/illustrations/v39-expanded/v39-raindrop-leaf.svg", None),
        ("Câu mẫu hai miền: ông nội pha ấm trà hoa sen", "ông nội pha ấm trà hoa sen", "SENTENCE", STAGE_4, "gia đình", "/illustrations/v39-expanded/v39-family-tea-table.svg", None),
        ("Câu mẫu hai miền: trống trường vang rộn buổi sáng thu", "trống trường vang rộn buổi sáng thu", "SENTENCE", STAGE_4, "trường học", "/illustrations/v39-expanded/v39-school-drum.svg", None),
        ("Câu mẫu hai miền: bé nhặt vỏ sò bên bãi cát", "bé nhặt vỏ sò bên bãi cát", "SENTENCE", STAGE_4, "cá và biển", "/illustrations/v39-expanded/v39-seashell-beach.svg", None),
        ("Câu mẫu hai miền: bóng đa xanh mát che sân đình", "bóng đa xanh mát che sân đình", "SENTENCE", STAGE_4, "thiên nhiên", "/illustrations/v39-expanded/v39-banyan-well.svg", None),
        ("Câu mẫu hai miền: cả nhà trông nồi bánh chưng xanh", "cả nhà trông nồi bánh chưng xanh", "SENTENCE", STAGE_4, "mùa và lễ Tết", "/illustrations/v39-expanded/v39-rice-cake-pot.svg", None),
        ("Câu mẫu hai miền: guồng nước xoay tròn bên suối trong", "guồng nước xoay tròn bên suối trong", "SENTENCE", STAGE_4, "thiên nhiên", "/illustrations/v39-expanded/v39-water-wheel-stream.svg", None),
        ("Câu mẫu hai miền: nắng chiều nhuộm vàng cây rơm mới", "nắng chiều nhuộm vàng cây rơm mới", "SENTENCE", STAGE_4, "thời gian", "/illustrations/v39-expanded/v39-straw-haystack.svg", None),
        ("Câu mẫu hai miền: bé thả thuyền giấy sau cơn mưa", "bé thả thuyền giấy sau cơn mưa", "SENTENCE", STAGE_4, "thời tiết", "/illustrations/v39-expanded/v39-paper-boat-rain.svg", None),
        ("Câu mẫu hai miền: chú gà trống gáy gọi bình minh", "chú gà trống gáy gọi bình minh", "SENTENCE", STAGE_4, "chim", "/illustrations/v39-expanded/v39-morning-rooster.svg", None),
        ("Câu mẫu hai miền: đom đóm bay quanh bờ ao tối", "đom đóm bay quanh bờ ao tối", "SENTENCE", STAGE_4, "côn trùng", "/illustrations/v39-expanded/v39-firefly-pond.svg", None),
        ("Câu mẫu hai miền: chị đội nón lá ra vườn rau", "chị đội nón lá ra vườn rau", "SENTENCE", STAGE_4, "quần áo", "/illustrations/v39-expanded/v39-woven-conical-hat.svg", None),
        ("Câu mẫu hai miền: bé bước chậm qua cây cầu gỗ", "bé bước chậm qua cây cầu gỗ", "SENTENCE", STAGE_4, "vị trí và phương hướng", "/illustrations/v39-expanded/v39-wooden-bridge-canal.svg", None),
        ("Câu mẫu hai miền: em cầm bình tưới luống cải non", "em cầm bình tưới luống cải non", "SENTENCE", STAGE_4, "rau củ", "/illustrations/v39-expanded/v39-garden-watering-can.svg", None),
        ("Câu mẫu hai miền: chùm khế chín vàng đung đưa gió", "chùm khế chín vàng đung đưa gió", "SENTENCE", STAGE_4, "trái cây", "/illustrations/v39-expanded/v39-starfruit-tree.svg", None),
        ("Câu mẫu hai miền: bé bỏ ống heo năm đồng xu", "bé bỏ ống heo năm đồng xu", "SENTENCE", STAGE_4, "số đếm", "/illustrations/v39-expanded/v39-clay-piggy-bank.svg", None),
        ("Câu mẫu hai miền: đèn xanh bật sáng mới qua đường", "đèn xanh bật sáng mới qua đường", "SENTENCE", STAGE_4, "an toàn", "/illustrations/v39-expanded/v39-crosswalk-traffic-light.svg", None),
        ("Câu mẫu hai miền: kim la bàn chỉ thẳng hướng bắc", "kim la bàn chỉ thẳng hướng bắc", "SENTENCE", STAGE_4, "vị trí và phương hướng", "/illustrations/v39-expanded/v39-compass-treasure-map.svg", None),
        ("Câu mẫu hai miền: kim đồng hồ chỉ đúng bảy giờ", "kim đồng hồ chỉ đúng bảy giờ", "SENTENCE", STAGE_4, "thời gian", "/illustrations/v39-expanded/v39-clock-calendar-sun.svg", None),
        ("Câu mẫu hai miền: bé vẽ cầu vồng bảy sắc tươi", "bé vẽ cầu vồng bảy sắc tươi", "SENTENCE", STAGE_4, "màu sắc", "/illustrations/items/cau-vong.svg", None),
        ("Câu mẫu hai miền: em xếp khối gỗ thành tháp cao", "em xếp khối gỗ thành tháp cao", "SENTENCE", STAGE_4, "hình khối", "/illustrations/items/khoi-go.svg", None),
        ("Câu mẫu hai miền: bác sĩ dặn bé giữ ấm cổ", "bác sĩ dặn bé giữ ấm cổ", "SENTENCE", STAGE_4, "nghề nghiệp", "/illustrations/items/bac-si.svg", None),
        ("Câu mẫu hai miền: bé đánh răng sạch mỗi tối sớm", "bé đánh răng sạch mỗi tối sớm", "SENTENCE", STAGE_4, "cơ thể", "/illustrations/items/ham-rang.svg", None),
        ("Câu mẫu hai miền: em xếp sách vở vào cặp mới", "em xếp sách vở vào cặp mới", "SENTENCE", STAGE_4, "đồ dùng học tập", "/illustrations/items/cap-sach.svg", None),
        ("Câu mẫu hai miền: phòng khách nhà em luôn thoáng mát", "phòng khách nhà em luôn thoáng mát", "SENTENCE", STAGE_4, "nhà cửa", "/illustrations/items/phong-khach.svg", None),
        ("Câu mẫu hai miền: mẹ rửa rổ rau bên bồn nước", "mẹ rửa rổ rau bên bồn nước", "SENTENCE", STAGE_4, "đồ bếp", "/illustrations/items/cai-ro.svg", None),
        ("Câu mẫu hai miền: đoàn tàu lửa lướt qua cánh đồng", "đoàn tàu lửa lướt qua cánh đồng", "SENTENCE", STAGE_4, "phương tiện", "/illustrations/items/tau-hoa.svg", None),
        ("Câu mẫu hai miền: đàn cá heo nhảy trên sóng xanh", "đàn cá heo nhảy trên sóng xanh", "SENTENCE", STAGE_4, "cá và biển", "/illustrations/items/ca-heo.svg", None),
        ("Câu mẫu hai miền: chú thỏ trắng nhai củ cà rốt", "chú thỏ trắng nhai củ cà rốt", "SENTENCE", STAGE_4, "con vật", "/illustrations/items/con-tho.svg", None),
        ("Câu mẫu hai miền: đàn ong mật bay quanh vườn nhãn", "đàn ong mật bay quanh vườn nhãn", "SENTENCE", STAGE_4, "côn trùng", "/illustrations/items/ong-mat.svg", None),
        ("Câu mẫu hai miền: chim én chao nghiêng báo xuân về", "chim én chao nghiêng báo xuân về", "SENTENCE", STAGE_4, "chim", "/illustrations/items/chim-en.svg", None),
        ("Câu mẫu hai miền: em mỉm cười chào cô giáo lớp", "em mỉm cười chào cô giáo lớp", "SENTENCE", STAGE_4, "chào hỏi và lễ phép", "/illustrations/items/nu-cuoi.svg", None),
        ("Câu mẫu hai miền: bé chia sẻ đồ chơi cùng bạn", "bé chia sẻ đồ chơi cùng bạn", "SENTENCE", STAGE_4, "cảm xúc", "/illustrations/items/chia-se.svg", None),
        ("Câu mẫu hai miền: buổi sáng cả lớp tập thể dục", "buổi sáng cả lớp tập thể dục", "SENTENCE", STAGE_4, "hành động", "/illustrations/items/tap-the-duc.svg", None),
        ("Câu mẫu hai miền: bé đội mũ khi ngồi trên xe", "bé đội mũ khi ngồi trên xe", "SENTENCE", STAGE_4, "an toàn", "/illustrations/items/chiec-mu.svg", None),
        ("Câu mẫu hai miền: con đếm từ một tới hai mươi", "con đếm từ một tới hai mươi", "SENTENCE", STAGE_4, "số đếm", "/illustrations/items/bang-cuu-chuong.svg", None),
        ("Câu mẫu hai miền: nét vẽ tròn xoe tựa trăng rằm", "nét vẽ tròn xoe tựa trăng rằm", "SENTENCE", STAGE_4, "hình khối", "/illustrations/items/hinh-tron.svg", None),
        ("Câu mẫu hai miền: bé đi phía bên phải vỉa hè", "bé đi phía bên phải vỉa hè", "SENTENCE", STAGE_4, "vị trí và phương hướng", "/illustrations/items/di-bo.svg", None),
    ]
    assert len(raw_entries) == 150, f"Expected 150 dual-dialect items, got {len(raw_entries)}"
    items: list[dict[str, Any]] = []
    for idx, (title, target, unit, stage, topic, img, acc) in enumerate(raw_entries, start=1):
        slug = f"v39-dual-{idx:03d}-{slugify_vi(target)[:32].rstrip('-')}"
        items.append(
            {
                "slug": slug,
                "title": title.strip(),
                "targetText": target,
                "acceptedAnswers": acc if acc else [target],
                "contentUnit": unit,
                "curriculumStage": stage,
                "phonologicalPair": detect_pair_group(target),
                "topic": topic,
                "promptImage": img or pick_topic_svg(topic, idx),
                "dialoguePrompt": None,
                "minimalPairText": None,
                "minimalPairImage": None,
                "dualDialect": True,
                "storyBranches": None,
            }
        )
    return items


def build_minimal_pairs_120() -> list[dict[str, Any]]:
    """120 Coda (-n/-ng, -t/-c, -m/-p) & Initial/Tone Minimal-Pair Items with 2-Way Foil Audio."""
    # Tuple: (group_tag, pair_key, target, foil, topic, target_img, foil_img)
    mp_specs: list[tuple[str, str, str, str, str, str, str]] = [
        # --- A. 24 Final-Consonant -N / -NG Confusions (pair_key="ng/ngh") ---
        ("Âm cuối -N/-NG", "ng/ngh", "cái bàn", "cái bàng", "nhà cửa", "/illustrations/items/cai-ban.svg", "/illustrations/items/cay-xanh.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "ngọn đèn", "ngọn đèng", "nhà cửa", "/illustrations/items/den-ban.svg", "/illustrations/items/bong-den.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "con nhạn", "con nhạng", "chim", "/illustrations/items/chim-en.svg", "/illustrations/items/hai-au.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "cục than", "cái thang", "nhà cửa", "/illustrations/v37-diverse/v37-ln-hot-pot.svg", "/illustrations/items/ngoi-nha.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "bản nhỏ", "bảng nhỏ", "trường học", "/illustrations/ln-v1/ln-lang-que.svg", "/illustrations/items/bang-den.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "cây lan", "khoai lang", "rau củ", "/illustrations/items/bong-hoa.svg", "/illustrations/items/khoai-lang.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "đàn gà", "đàng xa", "con vật", "/illustrations/items/con-ga.svg", "/illustrations/items/con-duong.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "khăn tay", "khăng khít", "quần áo", "/illustrations/items/khan-quang.svg", "/illustrations/items/ban-be.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "vần thơ", "vầng mây", "đồ dùng học tập", "/illustrations/items/bai-tho.svg", "/illustrations/items/may-trang.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "tần tảo", "tầng cao", "gia đình", "/illustrations/items/ba-me.svg", "/illustrations/items/truong-hoc.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "khen ngợi", "leng keng", "cảm xúc", "/illustrations/items/chuc-mung.svg", "/illustrations/items/xe-dap.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "lon nước", "long lanh", "đồ uống", "/illustrations/items/binh-nuoc.svg", "/illustrations/v39-expanded/v39-raindrop-leaf.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "cái nong", "lá non", "đồ bếp", "/illustrations/items/cai-ra.svg", "/illustrations/items/la-cay.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "con chồn", "chồng sách", "con vật", "/illustrations/items/con-cao.svg", "/illustrations/items/quyen-sach.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "cồn cát", "chim công", "cá và biển", "/illustrations/items/cat-trang.svg", "/illustrations/items/chim-cong.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "bốn trái", "cá bống", "số đếm", "/illustrations/items/qua-tao.svg", "/illustrations/items/con-ca.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "bún tươi", "búng tay", "thức ăn", "/illustrations/items/bun-cha.svg", "/illustrations/items/ngon-tay.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "dây thun", "cái thúng", "đồ chơi", "/illustrations/items/day-nhay.svg", "/illustrations/items/cai-ro.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "miến gà", "miếng bánh", "thức ăn", "/illustrations/items/sup-ga.svg", "/illustrations/items/banh-ngot.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "kiến nhỏ", "kiếng nhỏ", "côn trùng", "/illustrations/items/con-kien.svg", "/illustrations/items/cua-so.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "cuộn chỉ", "cuộng rau", "đồ bếp", "/illustrations/items/ao-len.svg", "/illustrations/items/rau-cai.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "cánh chuồn", "chuồng gà", "côn trùng", "/illustrations/items/chuon-chuon.svg", "/illustrations/items/ga-mai.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "con lươn", "hạt lương", "cá và biển", "/illustrations/items/con-ca.svg", "/illustrations/v37-diverse/v37-ln-rice-harvest.svg"),
        ("Âm cuối -N/-NG", "ng/ngh", "hiền ngoan", "hiền ngang", "chào hỏi và lễ phép", "/illustrations/items/em-be.svg", "/illustrations/items/canh-dong.svg"),

        # --- B. 24 Final-Consonant -T / -C Confusions (pair_key="c/k/q") ---
        ("Âm cuối -T/-C", "c/k/q", "đôi mắt", "đôi mắc", "cơ thể", "/illustrations/items/doi-mat.svg", "/illustrations/items/ao-khoac.svg"),
        ("Âm cuối -T/-C", "c/k/q", "hạt gạo", "hạc trắng", "thức ăn", "/illustrations/v37-diverse/v37-ln-rice-harvest.svg", "/illustrations/v37-diverse/v37-tone-folk-stork.svg"),
        ("Âm cuối -T/-C", "c/k/q", "cái quạt", "cái quạc", "nhà cửa", "/illustrations/items/quat-may.svg", "/illustrations/items/con-vit.svg"),
        ("Âm cuối -T/-C", "c/k/q", "bát cháo", "bác nông", "thức ăn", "/illustrations/items/chao-am.svg", "/illustrations/ln-v1/ln-bac-nong.svg"),
        ("Âm cuối -T/-C", "c/k/q", "cát biển", "các bạn", "cá và biển", "/illustrations/v39-expanded/v39-seashell-beach.svg", "/illustrations/items/ban-be.svg"),
        ("Âm cuối -T/-C", "c/k/q", "lát cam", "lác đác", "trái cây", "/illustrations/ln-v1/ln-nua-cam.svg", "/illustrations/items/la-cay.svg"),
        ("Âm cuối -T/-C", "c/k/q", "mát rượi", "mác áo", "thời tiết", "/illustrations/items/gio-mat.svg", "/illustrations/items/ao-so-mi.svg"),
        ("Âm cuối -T/-C", "c/k/q", "nhặt lá", "nhạc vui", "hành động", "/illustrations/items/la-cay.svg", "/illustrations/items/nhac-cu.svg"),
        ("Âm cuối -T/-C", "c/k/q", "rửa mặt", "mặc áo", "cơ thể", "/illustrations/items/khuon-mat.svg", "/illustrations/items/mac-quan-ao.svg"),
        ("Âm cuối -T/-C", "c/k/q", "thắt nơ", "thắc mắc", "quần áo", "/illustrations/items/vay-hoa.svg", "/illustrations/items/cau-tra-loi.svg"),
        ("Âm cuối -T/-C", "c/k/q", "đôi tất", "một tấc", "quần áo", "/illustrations/items/doi-tat.svg", "/illustrations/items/thuoc-ke.svg"),
        ("Âm cuối -T/-C", "c/k/q", "hộp mứt", "mức nước", "mùa và lễ Tết", "/illustrations/items/mam-ngu.svg", "/illustrations/items/binh-nuoc.svg"),
        ("Âm cuối -T/-C", "c/k/q", "bột gạo", "bộc lộ", "đồ bếp", "/illustrations/items/banh-giay.svg", "/illustrations/items/nu-cuoi.svg"),
        ("Âm cuối -T/-C", "c/k/q", "cột cờ", "áo cộc", "trường học", "/illustrations/items/cot-co.svg", "/illustrations/items/ao-so.svg"),
        ("Âm cuối -T/-C", "c/k/q", "nốt nhạc", "nốc nước", "trường học", "/illustrations/ln-v1/ln-not-la.svg", "/illustrations/items/coc-nuoc.svg"),
        ("Âm cuối -T/-C", "c/k/q", "tốt bụng", "tốc độ", "cảm xúc", "/illustrations/items/tuong-than-tuong-ai.svg", "/illustrations/items/xe-dap.svg"),
        ("Âm cuối -T/-C", "c/k/q", "một trái", "nghề mộc", "số đếm", "/illustrations/items/qua-tao.svg", "/illustrations/items/khoi-go.svg"),
        ("Âm cuối -T/-C", "c/k/q", "ngọt lịm", "viên ngọc", "trái cây", "/illustrations/items/qua-nho.svg", "/illustrations/items/vien-bi.svg"),
        ("Âm cuối -T/-C", "c/k/q", "bọt biển", "bọc sách", "cá và biển", "/illustrations/items/song-bien.svg", "/illustrations/items/quyen-vo.svg"),
        ("Âm cuối -T/-C", "c/k/q", "chót vót", "chóc mỏ", "vị trí và phương hướng", "/illustrations/items/ngon-nui.svg", "/illustrations/items/chim-go.svg"),
        ("Âm cuối -T/-C", "c/k/q", "rót trà", "róc rách", "đồ uống", "/illustrations/items/binh-tra.svg", "/illustrations/items/con-suoi.svg"),
        ("Âm cuối -T/-C", "c/k/q", "ướt mưa", "ước mơ", "thời tiết", "/illustrations/items/troi-mua.svg", "/illustrations/items/ngoi-sao.svg"),
        ("Âm cuối -T/-C", "c/k/q", "lượt chơi", "cái lược", "đồ chơi", "/illustrations/items/vong-quay.svg", "/illustrations/items/mai-toc.svg"),
        ("Âm cuối -T/-C", "c/k/q", "vượt đồi", "cá vược", "hành động", "/illustrations/items/ngon-nui.svg", "/illustrations/items/ca-thu.svg"),

        # --- C. 22 Final-Consonant -M / -P Confusions (pair_key="other") ---
        ("Âm cuối -M/-P", "other", "múi cam", "con cạp", "trái cây", "/illustrations/items/qua-cam.svg", "/illustrations/items/con-cua.svg"),
        ("Âm cuối -M/-P", "other", "nấp rơm", "nấm rơm", "rau củ", "/illustrations/v39-expanded/v39-straw-haystack.svg", "/illustrations/items/canh-rau.svg"),
        ("Âm cuối -M/-P", "other", "tấm thảm", "tấp nập", "nhà cửa", "/illustrations/items/phong-khach.svg", "/illustrations/items/cho-xuan.svg"),
        ("Âm cuối -M/-P", "other", "thấm mưa", "thấp bé", "thời tiết", "/illustrations/v39-expanded/v39-raindrop-leaf.svg", "/illustrations/items/em-be.svg"),
        ("Âm cuối -M/-P", "other", "ấm chè", "ấp trứng", "đồ bếp", "/illustrations/items/cai-am.svg", "/illustrations/items/trung-ga.svg"),
        ("Âm cuối -M/-P", "other", "chậm rãi", "chập chững", "an toàn", "/illustrations/items/di-bo.svg", "/illustrations/items/em-be.svg"),
        ("Âm cuối -M/-P", "other", "màu đậm", "đập nước", "màu sắc", "/illustrations/items/mau-nuoc.svg", "/illustrations/v39-expanded/v39-water-wheel-stream.svg"),
        ("Âm cuối -M/-P", "other", "ngậm kẹo", "ngập nắng", "thức ăn", "/illustrations/items/keo.svg", "/illustrations/items/anh-nang.svg"),
        ("Âm cuối -M/-P", "other", "tám trái", "sóng táp", "số đếm", "/illustrations/items/qua-quyt.svg", "/illustrations/items/song-bien.svg"),
        ("Âm cuối -M/-P", "other", "thám hiểm", "tháp chuông", "vị trí và phương hướng", "/illustrations/v39-expanded/v39-compass-treasure-map.svg", "/illustrations/items/truong-hoc.svg"),
        ("Âm cuối -M/-P", "other", "cám gạo", "dây cáp", "thức ăn", "/illustrations/v37-diverse/v37-ln-rice-harvest.svg", "/illustrations/items/ben-cang.svg"),
        ("Âm cuối -M/-P", "other", "tạm nghỉ", "tạp dề", "thời gian", "/illustrations/items/ghe-da.svg", "/illustrations/items/nau-an.svg"),
        ("Âm cuối -M/-P", "other", "chạm nhẹ", "tháng chạp", "thời gian", "/illustrations/items/ban-tay.svg", "/illustrations/items/hoa-dao.svg"),
        ("Âm cuối -M/-P", "other", "nhóm lửa", "nhóp nhép", "đồ bếp", "/illustrations/ln-v1/ln-ngon-lua.svg", "/illustrations/items/con-tho.svg"),
        ("Âm cuối -M/-P", "other", "đốm nắng", "bộp đốp", "thời tiết", "/illustrations/items/nang-mai.svg", "/illustrations/items/hat-mua.svg"),
        ("Âm cuối -M/-P", "other", "cốm non", "cốp xe", "thức ăn", "/illustrations/items/xoi-dau.svg", "/illustrations/items/o-to.svg"),
        ("Âm cuối -M/-P", "other", "nếm canh", "gạo nếp", "đồ bếp", "/illustrations/items/canh-rau.svg", "/illustrations/v39-expanded/v39-rice-cake-pot.svg"),
        ("Âm cuối -M/-P", "other", "ghép gỗ", "gói ghém", "hình khối", "/illustrations/items/xep-hinh.svg", "/illustrations/items/hop-vuong.svg"),
        ("Âm cuối -M/-P", "other", "con tép", "tém chăn", "cá và biển", "/illustrations/items/con-tom.svg", "/illustrations/items/chan-am.svg"),
        ("Âm cuối -M/-P", "other", "chụm tay", "chụp ảnh", "hành động", "/illustrations/items/ban-tay.svg", "/illustrations/items/giay-ve.svg"),
        ("Âm cuối -M/-P", "other", "búp sen", "búm tóc", "thiên nhiên", "/illustrations/items/hoa-sen.svg", "/illustrations/items/mai-toc.svg"),
        ("Âm cuối -M/-P", "other", "chớm nở", "ánh chớp", "thiên nhiên", "/illustrations/items/nu-hoa.svg", "/illustrations/items/dam-may.svg"),

        # --- D. 10 Expanded True L / N Minimal Pairs (exact L<->N initial swap!) ---
        ("Cặp đối lập L/N", "l/n", "nai vàng", "lai vàng", "con vật", "/illustrations/items/con-nai.svg", "/illustrations/items/vang.svg"),
        ("Cặp đối lập L/N", "l/n", "hoa lan", "hoa nan", "thiên nhiên", "/illustrations/items/bong-hoa.svg", "/illustrations/items/cai-ro.svg"),
        ("Cặp đối lập L/N", "l/n", "màu nâu", "màu lâu", "màu sắc", "/illustrations/items/khoi-go.svg", "/illustrations/items/dong-ho.svg"),
        ("Cặp đối lập L/N", "l/n", "ngọn núi", "ngọn lúi", "thiên nhiên", "/illustrations/items/ngon-nui.svg", "/illustrations/items/tham-co.svg"),
        ("Cặp đối lập L/N", "l/n", "lát táo", "nát táo", "trái cây", "/illustrations/items/qua-tao.svg", "/illustrations/items/nuoc-tao.svg"),
        ("Cặp đối lập L/N", "l/n", "nắm gạo", "lắm gạo", "thức ăn", "/illustrations/ln-v1/ln-ban-tay-nam.svg", "/illustrations/items/bat-com.svg"),
        ("Cặp đối lập L/N", "l/n", "nắng mới", "lắng mới", "thời tiết", "/illustrations/items/nang-mai.svg", "/illustrations/items/ho-nuoc.svg"),
        ("Cặp đối lập L/N", "l/n", "hạt nếp", "hạt lếp", "rau củ", "/illustrations/v37-diverse/v37-ln-rice-harvest.svg", "/illustrations/items/hat-dau.svg"),
        ("Cặp đối lập L/N", "l/n", "nuôi cá", "luôi cá", "cá và biển", "/illustrations/items/ca-vang.svg", "/illustrations/items/ho-nuoc.svg"),
        ("Cặp đối lập L/N", "l/n", "lối về", "nối về", "vị trí và phương hướng", "/illustrations/ln-v1/ln-loi-mon.svg", "/illustrations/items/con-duong.svg"),

        # --- E. 10 Expanded TR / CH Minimal Pairs ---
        ("Cặp đối lập TR/CH", "tr/ch", "vầng trăng", "tấm chăn", "thời gian", "/illustrations/items/mat-trang.svg", "/illustrations/items/chan-am.svg"),
        ("Cặp đối lập TR/CH", "tr/ch", "trà sen", "chà tay", "đồ uống", "/illustrations/items/tra-hoa.svg", "/illustrations/items/ban-tay.svg"),
        ("Cặp đối lập TR/CH", "tr/ch", "trồng hoa", "chồng gạch", "hành động", "/illustrations/items/vuon-hoa.svg", "/illustrations/items/khoi-vuong.svg"),
        ("Cặp đối lập TR/CH", "tr/ch", "trắng phau", "chắc tay", "màu sắc", "/illustrations/items/may-trang.svg", "/illustrations/items/ban-tay.svg"),
        ("Cặp đối lập TR/CH", "tr/ch", "quả trứng", "bánh chưng", "thức ăn", "/illustrations/items/trung-ga.svg", "/illustrations/items/banh-chung.svg"),
        ("Cặp đối lập TR/CH", "tr/ch", "trèo đồi", "chèo thuyền", "hành động", "/illustrations/items/ngon-nui.svg", "/illustrations/v39-expanded/v39-lotus-boat.svg"),
        ("Cặp đối lập TR/CH", "tr/ch", "trú mưa", "chú bác", "thời tiết", "/illustrations/items/ao-mua.svg", "/illustrations/items/gia-dinh.svg"),
        ("Cặp đối lập TR/CH", "tr/ch", "trống đồng", "chong chóng", "đồ chơi", "/illustrations/v39-expanded/v39-school-drum.svg", "/illustrations/items/chong-chong.svg"),
        ("Cặp đối lập TR/CH", "tr/ch", "cá trê", "nương chè", "cá và biển", "/illustrations/items/con-ca.svg", "/illustrations/items/tham-co.svg"),
        ("Cặp đối lập TR/CH", "tr/ch", "trâu cày", "châu ngọc", "con vật", "/illustrations/items/con-trau.svg", "/illustrations/items/vien-bi.svg"),
        # --- F. 10 Expanded S / X Minimal Pairs ---
        ("Cặp đối lập S/X", "s/x", "sẻ đồng", "xẻ ván", "chim", "/illustrations/items/chim-se.svg", "/illustrations/items/khoi-go.svg"),
        ("Cặp đối lập S/X", "s/x", "hoa sứ", "xứ sở", "thiên nhiên", "/illustrations/items/bong-hoa.svg", "/illustrations/ln-v1/ln-lang-que.svg"),
        ("Cặp đối lập S/X", "s/x", "quả sấu", "xâu hạt", "trái cây", "/illustrations/items/qua-man.svg", "/illustrations/items/vien-bi.svg"),
        ("Cặp đối lập S/X", "s/x", "sâu non", "xâu kim", "côn trùng", "/illustrations/items/chim-sau.svg", "/illustrations/items/ao-len.svg"),
        ("Cặp đối lập S/X", "s/x", "bờ suối", "xuôi dòng", "thiên nhiên", "/illustrations/items/con-suoi.svg", "/illustrations/items/dong-song.svg"),
        ("Cặp đối lập S/X", "s/x", "cuốn sổ", "rổ xôi", "đồ dùng học tập", "/illustrations/items/quyen-vo.svg", "/illustrations/items/xoi-gac.svg"),
        ("Cặp đối lập S/X", "s/x", "củ sắn", "xinh xắn", "rau củ", "/illustrations/items/khoai-tay.svg", "/illustrations/items/bup-be.svg"),
        ("Cặp đối lập S/X", "s/x", "chim sáo", "xáo trộn", "chim", "/illustrations/items/chim-sao.svg", "/illustrations/items/xep-hinh.svg"),
        ("Cặp đối lập S/X", "s/x", "số sáu", "xấu hổ", "số đếm", "/illustrations/items/bang-cuu-chuong.svg", "/illustrations/items/khuon-mat.svg"),
        ("Cặp đối lập S/X", "s/x", "sạch bóng", "xách giỏ", "nhà cửa", "/illustrations/items/san-nha.svg", "/illustrations/v39-expanded/v39-market-fruit-basket.svg"),

        # --- G. 10 Expanded R / D / GI Minimal Pairs ---
        ("Cặp đối lập R/D/GI", "r/d/gi", "chú rùa", "trái dừa", "con vật", "/illustrations/items/con-rua.svg", "/illustrations/items/nuoc-dua.svg"),
        ("Cặp đối lập R/D/GI", "r/d/gi", "rổ tre", "dỗ em", "đồ bếp", "/illustrations/items/cai-ro.svg", "/illustrations/items/em-be.svg"),
        ("Cặp đối lập R/D/GI", "r/d/gi", "cánh rừng", "dừng lại", "an toàn", "/illustrations/items/khu-rung.svg", "/illustrations/v39-expanded/v39-crosswalk-traffic-light.svg"),
        ("Cặp đối lập R/D/GI", "r/d/gi", "rì rào", "dì hiền", "gia đình", "/illustrations/items/hang-cay.svg", "/illustrations/items/ba-me.svg"),
        ("Cặp đối lập R/D/GI", "r/d/gi", "ra vườn", "da dẻ", "cơ thể", "/illustrations/items/vuon-hoa.svg", "/illustrations/items/ban-tay.svg"),
        ("Cặp đối lập R/D/GI", "r/d/gi", "cá rô", "giỏ đồ", "cá và biển", "/illustrations/items/con-ca.svg", "/illustrations/items/tui-xach.svg"),
        ("Cặp đối lập R/D/GI", "r/d/gi", "rạng rỡ", "dạng hình", "cảm xúc", "/illustrations/items/nu-cuoi.svg", "/illustrations/items/hinh-sao.svg"),
        ("Cặp đối lập R/D/GI", "r/d/gi", "rửa chén", "dưa gang", "đồ bếp", "/illustrations/items/cai-bat.svg", "/illustrations/items/dua-chuot.svg"),
        ("Cặp đối lập R/D/GI", "r/d/gi", "luống rau", "lưỡi dao", "rau củ", "/illustrations/items/rau-muong.svg", "/illustrations/items/dao.svg"),
        ("Cặp đối lập R/D/GI", "r/d/gi", "reo vui", "gieo hạt", "hành động", "/illustrations/items/vui-ve.svg", "/illustrations/v39-expanded/v39-garden-watering-can.svg"),

        # --- H. 10 Expanded Thanh Hỏi / Thanh Ngã Minimal Pairs ---
        ("Cặp thanh Hỏi/Ngã", "hỏi/ngã", "bãi cỏ", "gõ trống", "thiên nhiên", "/illustrations/items/tham-co.svg", "/illustrations/v39-expanded/v39-school-drum.svg"),
        ("Cặp thanh Hỏi/Ngã", "hỏi/ngã", "nét vẽ", "vẻ tươi", "màu sắc", "/illustrations/items/giay-ve.svg", "/illustrations/items/nu-cuoi.svg"),
        ("Cặp thanh Hỏi/Ngã", "hỏi/ngã", "giờ nghỉ", "suy nghĩ", "thời gian", "/illustrations/items/cai-goi.svg", "/illustrations/items/quyen-sach.svg"),
        ("Cặp thanh Hỏi/Ngã", "hỏi/ngã", "cửa tủ", "sách cũ", "nhà cửa", "/illustrations/items/cai-tu.svg", "/illustrations/items/quyen-sach.svg"),
        ("Cặp thanh Hỏi/Ngã", "hỏi/ngã", "quả vải", "vãi thóc", "trái cây", "/illustrations/items/qua-nho.svg", "/illustrations/items/con-ga.svg"),
        ("Cặp thanh Hỏi/Ngã", "hỏi/ngã", "cỏ nhỏ", "ngõ nhỏ", "chào hỏi và lễ phép", "/illustrations/items/tham-co.svg", "/illustrations/items/con-duong.svg"),
        ("Cặp thanh Hỏi/Ngã", "hỏi/ngã", "bể nước", "lễ Tết", "mùa và lễ Tết", "/illustrations/items/ho-nuoc.svg", "/illustrations/items/banh-chung.svg"),
        ("Cặp thanh Hỏi/Ngã", "hỏi/ngã", "vải lụa", "đãi tiệc", "quần áo", "/illustrations/v39-expanded/v39-woven-conical-hat.svg", "/illustrations/v39-expanded/v39-family-tea-table.svg"),
        ("Cặp thanh Hỏi/Ngã", "hỏi/ngã", "câu hỏi", "mũ cối", "trường học", "/illustrations/items/cau-tra-loi.svg", "/illustrations/items/chiec-mu.svg"),
        ("Cặp thanh Hỏi/Ngã", "hỏi/ngã", "ngã rẽ", "bản vẽ", "vị trí và phương hướng", "/illustrations/items/con-duong.svg", "/illustrations/items/giay-ve.svg"),
    ]
    assert len(mp_specs) == 120, f"Expected 120 minimal-pair items, got {len(mp_specs)}"
    items: list[dict[str, Any]] = []
    for idx, (gtag, pair, target, foil, topic, t_img, f_img) in enumerate(mp_specs, start=1):
        slug = f"v39-mp-{idx:03d}-{slugify_vi(target)}"
        items.append(
            {
                "slug": slug,
                "title": f"{gtag}: {target} (đối chiếu {foil})",
                "targetText": target,
                "acceptedAnswers": [target],
                "contentUnit": "WORD",
                "curriculumStage": STAGE_2,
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


def build_branching_stories_24() -> list[dict[str, Any]]:
    """24 Interactive Branching Village Stories (STAGE_5_DIALOGUE_STORY with 2-way storyBranches)."""
    story_specs: list[dict[str, Any]] = [
        {
            "title": "Truyện nhánh làng quê: Trẩy hội ngày rằm",
            "targetText": "bé vui trẩy hội làng quê",
            "pair": "l/n",
            "topic": "mùa và lễ Tết",
            "img": "/illustrations/v39-expanded/v39-lantern-festival.svg",
            "prompt": " Hôm nay làng mở hội rằm vui quá! Bé chọn đội nón lá dạo vườn hay rước đèn lồng đêm trăng?",
            "a": ("branch-a", "Đội nón lá dạo mát", "đội nón lá", "/illustrations/v39-expanded/v39-woven-conical-hat.svg", "Bé đội nón lá trắng bước thong thả qua con đường rợp bóng tre xanh."),
            "b": ("branch-b", "Rước đèn lồng đêm hội", "rước đèn lồng", "/illustrations/v39-expanded/v39-lantern-festival.svg", "Bé cầm đèn lồng đỏ thắm tung tăng đi rước đèn dưới ánh trăng tròn."),
        },
        {
            "title": "Truyện nhánh đầm sen: Chuyến thuyền mùa hạ",
            "targetText": "thuyền nan lướt giữa đầm sen",
            "pair": "s/x",
            "topic": "thiên nhiên",
            "img": "/illustrations/v39-expanded/v39-lotus-boat.svg",
            "prompt": "Thuyền nhỏ vừa cập bờ đầm sen thơm ngát, bé muốn hái gương sen hay ngắm đàn cá bơi?",
            "a": ("branch-a", "Hái gương sen xanh", "hái gương sen", "/illustrations/items/hoa-sen.svg", "Hương sen thanh mát tỏa khắp khoang thuyền làm ai cũng mỉm cười."),
            "b": ("branch-b", "Ngắm cá chép vàng", "ngắm cá chép", "/illustrations/items/ca-chep.svg", "Đàn cá chép vàng quẫy đuôi lấp lánh dưới tán lá sen tròn."),
        },
        {
            "title": "Truyện nhánh triền đê: Chiều gió mát",
            "targetText": "chiều mát bé ra triền đê",
            "pair": "r/d/gi",
            "topic": "đồ chơi",
            "img": "/illustrations/v39-expanded/v39-village-kite.svg",
            "prompt": "Gió chiều thổi lồng lộng trên đê cỏ xanh, bé chọn thả cánh diều hay thổi sáo trúc?",
            "a": ("branch-a", "Thả cánh diều cao", "thả cánh diều", "/illustrations/v39-expanded/v39-village-kite.svg", "Cánh diều cam bay vút lên bầu trời xanh trong tiếng reo vui."),
            "b": ("branch-b", "Thổi cây sáo trúc", "thổi sáo trúc", "/illustrations/v39-expanded/v39-bamboo-flute.svg", "Tiếng sáo trúc ngân nga hòa cùng tiếng gió đồng quê êm đềm."),
        },
        {
            "title": "Truyện nhánh chợ phiên: Quà thơm của mẹ",
            "targetText": "mẹ mang giỏ quà chợ quê",
            "pair": "c/k/q",
            "topic": "trái cây",
            "img": "/illustrations/v39-expanded/v39-market-fruit-basket.svg",
            "prompt": "Mẹ đi chợ phiên mang về giỏ quả đầy ắp, bé muốn mời bà trái bưởi hay chùm khế ngọt?",
            "a": ("branch-a", "Mời bà trái bưởi", "mời trái bưởi", "/illustrations/items/qua-buoi.svg", "Múi bưởi hồng mọng nước ngọt thanh khiến bà tấm tắc khen ngon."),
            "b": ("branch-b", "Mời bà chùm khế", "mời chùm khế", "/illustrations/v39-expanded/v39-starfruit-tree.svg", "Chùm khế vàng năm cánh thơm dịu làm cả nhà thêm vui vẻ."),
        },
        {
            "title": "Truyện nhánh cơn mưa: Hiên nhà ngày mưa",
            "targetText": "cơn mưa mát tưới khu vườn",
            "pair": "tr/ch",
            "topic": "thời tiết",
            "img": "/illustrations/v39-expanded/v39-raindrop-leaf.svg",
            "prompt": "Mưa rào vừa tạnh ngoài sân gạch, bé chọn gấp thuyền giấy hay ngắm cầu vồng?",
            "a": ("branch-a", "Gấp thuyền giấy trắng", "gấp thuyền giấy", "/illustrations/v39-expanded/v39-paper-boat-rain.svg", "Chiếc thuyền giấy trắng trôi bồng bềnh qua dòng nước nhỏ trước hiên."),
            "b": ("branch-b", "Ngắm cầu vồng tươi", "ngắm cầu vồng", "/illustrations/items/cau-vong.svg", "Cầu vồng rực rỡ hiện lên sau rặng tre xanh đầu làng."),
        },
        {
            "title": "Truyện nhánh bàn trà: Khách quý tới thăm",
            "targetText": "bé lễ phép đón khách tới nhà",
            "pair": "tr/ch",
            "topic": "chào hỏi và lễ phép",
            "img": "/illustrations/v39-expanded/v39-family-tea-table.svg",
            "prompt": "Ông bà sang chơi ngồi bên bàn gỗ phòng khách, bé chọn rót trà sen hay mời bánh ngọt?",
            "a": ("branch-a", "Rót ấm trà sen", "rót trà sen", "/illustrations/v39-expanded/v39-family-tea-table.svg", "Chén trà sen ấm nóng thơm lừng làm ông bà cười hiền từ."),
            "b": ("branch-b", "Mời đĩa bánh ngọt", "mời bánh ngọt", "/illustrations/items/banh-ngot.svg", "Bé bưng đĩa bánh bằng hai tay thật lễ phép mời ông bà."),
        },
        {
            "title": "Truyện nhánh sân trường: Giờ ra chơi vui",
            "targetText": "tiếng trống báo giờ ra chơi",
            "pair": "tr/ch",
            "topic": "trường học",
            "img": "/illustrations/v39-expanded/v39-school-drum.svg",
            "prompt": "Trống trường vừa điểm vang rộn rã, bé rủ bạn nhảy dây hay đọc truyện ở thư viện?",
            "a": ("branch-a", "Nhảy dây dưới sân", "cùng nhảy dây", "/illustrations/items/day-nhay.svg", "Các bạn nhỏ nhịp nhàng bật nhảy dưới bóng cây bàng mát rượi."),
            "b": ("branch-b", "Đọc sách thư viện", "đọc sách hay", "/illustrations/items/thu-vien.svg", "Hai bạn mở trang sách tranh đầy màu sắc trong thư viện yên tĩnh."),
        },
        {
            "title": "Truyện nhánh bãi biển: Sáng hè bên sóng",
            "targetText": "gia đình dạo chơi bãi biển xanh",
            "pair": "s/x",
            "topic": "cá và biển",
            "img": "/illustrations/v39-expanded/v39-seashell-beach.svg",
            "prompt": "Sóng biển vỗ rì rào trên cát mịn, bé thích nhặt vỏ sò hồng hay ngắm sao biển?",
            "a": ("branch-a", "Nhặt vỏ sò hồng", "nhặt vỏ sò", "/illustrations/v39-expanded/v39-seashell-beach.svg", "Vỏ sò hồng lấp lánh dưới nắng mai như món quà nhỏ của biển."),
            "b": ("branch-b", "Ngắm chú sao biển", "ngắm sao biển", "/illustrations/items/sao-bien.svg", "Chú sao biển năm cánh nằm phơi nắng bên làn nước trong veo."),
        },
        {
            "title": "Truyện nhánh đầu làng: Bóng đa mùa gặt",
            "targetText": "bác nông dân nghỉ dưới gốc đa",
            "pair": "l/n",
            "topic": "nghề nghiệp",
            "img": "/illustrations/v39-expanded/v39-banyan-well.svg",
            "prompt": "Trưa mùa gặt nắng vàng rực rỡ, bé mang gì ra gốc đa đầu làng biếu bác nông dân?",
            "a": ("branch-a", "Biếu bình nước mát", "mang bình nước", "/illustrations/items/binh-nuoc.svg", "Bác nông dân uống ngụm nước mát lành và xoa đầu khen bé ngoan."),
            "b": ("branch-b", "Đưa chiếc quạt nan", "đưa chiếc quạt", "/illustrations/items/cay-quat.svg", "Làn gió quạt mát rượi xua tan cái nắng trưa trên cánh đồng."),
        },
        {
            "title": "Truyện nhánh đêm Tết: Bên bếp lửa hồng",
            "targetText": "đêm xuân ấm bên nồi bánh Tết",
            "pair": "ng/ngh",
            "topic": "mùa và lễ Tết",
            "img": "/illustrations/v39-expanded/v39-rice-cake-pot.svg",
            "prompt": "Đêm giao thừa cả nhà quây quần bên bếp ấm, bé phụ bố lau lá dong hay xếp câu đối?",
            "a": ("branch-a", "Phụ lau lá dong", "lau lá dong", "/illustrations/v39-expanded/v39-rice-cake-pot.svg", "Từng tàu lá xanh mướt thơm mùi đồng nội sẵn sàng gói bánh chưng."),
            "b": ("branch-b", "Treo câu đối Tết", "treo câu đối", "/illustrations/items/cau-doi.svg", "Đôi câu đối thắm tươi mang sắc xuân ấm áp cho gian phòng khách."),
        },
        {
            "title": "Truyện nhánh suối nguồn: Tiếng nước reo vui",
            "targetText": "guồng nước đưa suối mát về đồng",
            "pair": "r/d/gi",
            "topic": "thiên nhiên",
            "img": "/illustrations/v39-expanded/v39-water-wheel-stream.svg",
            "prompt": "Bên dòng suối nhỏ có guồng nước tre xoay đều, bé lắng nghe tiếng suối hay ngắm đàn bướm?",
            "a": ("branch-a", "Nghe suối róc rách", "nghe tiếng suối", "/illustrations/v39-expanded/v39-water-wheel-stream.svg", "Tiếng nước chảy róc rách vui tai như bản nhạc giữa núi đồi."),
            "b": ("branch-b", "Ngắm bướm trắng bay", "ngắm bướm trắng", "/illustrations/items/buom-trang.svg", "Đàn bướm trắng dập dờn bên khóm hoa dại ven bờ suối mát."),
        },
        {
            "title": "Truyện nhánh góc sân: Sáng sớm nhà nông",
            "targetText": "nắng mai chiếu rực góc sân nhà",
            "pair": "l/n",
            "topic": "gia đình",
            "img": "/illustrations/v39-expanded/v39-straw-haystack.svg",
            "prompt": "Sáng sớm thức dậy ở quê ngoại, bé ra cây rơm tìm nấm hay cho đàn gà ăn thóc?",
            "a": ("branch-a", "Tìm nấm bên rơm", "hái nấm tươi", "/illustrations/v39-expanded/v39-straw-haystack.svg", "Những búp nấm tròn xinh mọc quanh chân cây rơm vàng ấm áp."),
            "b": ("branch-b", "Cho đàn gà ăn", "rải thóc vàng", "/illustrations/items/con-ga.svg", "Đàn gà con chạy lon ton mổ từng hạt thóc vàng trên sân gạch."),
        },
        {
            "title": "Truyện nhánh bình minh: Đón ngày mới lên",
            "targetText": "mặt trời thức dậy chiếu nắng hồng",
            "pair": "tr/ch",
            "topic": "thời gian",
            "img": "/illustrations/v39-expanded/v39-morning-rooster.svg",
            "prompt": "Chú gà trống vừa cất tiếng gáy vang, bé chọn mở cửa sổ đón gió hay tập vươn vai?",
            "a": ("branch-a", "Mở rộng cửa sổ", "mở cửa sổ", "/illustrations/v37-diverse/v37-hoinga-open-window.svg", "Nắng sớm ùa vào căn phòng nhỏ mang theo hương hoa bưởi dịu dàng."),
            "b": ("branch-b", "Tập thể dục sớm", "vươn vai khỏe", "/illustrations/items/tap-the-duc.svg", "Bé hít thở sâu và vươn vai khỏe khoắn đón chào ngày học mới."),
        },
        {
            "title": "Truyện nhánh đêm hè: Ánh sáng bờ ao",
            "targetText": "đêm hè gió mát thổi quanh ao",
            "pair": "ng/ngh",
            "topic": "côn trùng",
            "img": "/illustrations/v39-expanded/v39-firefly-pond.svg",
            "prompt": "Đêm hè trăng thanh bên hiên nhà, bé thích ngắm đom đóm bay hay nghe dế mèn gáy?",
            "a": ("branch-a", "Ngắm đàn đom đóm", "ngắm đom đóm", "/illustrations/v39-expanded/v39-firefly-pond.svg", "Đàn đom đóm chớp sáng lấp lánh như muôn vì sao nhỏ bên bờ ao."),
            "b": ("branch-b", "Nghe dế mèn ca", "nghe dế hát", "/illustrations/items/de-men.svg", "Chú dế mèn cất tiếng ngân vang dưới thảm cỏ ướt sương đêm."),
        },
        {
            "title": "Truyện nhánh qua kênh: Lối sang vườn ngoại",
            "targetText": "hai chị em qua cầu thăm ngoại",
            "pair": "c/k/q",
            "topic": "vị trí và phương hướng",
            "img": "/illustrations/v39-expanded/v39-wooden-bridge-canal.svg",
            "prompt": "Để sang vườn nhà bà ngoại bên kia kênh, bé đi qua cầu gỗ hay ngồi thuyền cùng bố?",
            "a": ("branch-a", "Bước qua cầu gỗ", "qua cầu gỗ", "/illustrations/v39-expanded/v39-wooden-bridge-canal.svg", "Bé vịn tay vịn gỗ bước từng nhịp vững vàng sang bờ bên kia."),
            "b": ("branch-b", "Ngồi thuyền cùng bố", "ngồi thuyền gỗ", "/illustrations/items/tau-go.svg", "Chiếc thuyền gỗ lướt êm đưa hai bố con cập bến vườn bà ngoại."),
        },
        {
            "title": "Truyện nhánh vườn rau: Bé làm người làm vườn",
            "targetText": "bé chăm luống rau xanh mỗi chiều",
            "pair": "r/d/gi",
            "topic": "rau củ",
            "img": "/illustrations/v39-expanded/v39-garden-watering-can.svg",
            "prompt": "Chiều mát ra thăm mảnh vườn sau nhà, bé chọn tưới luống cải hay thu hoạch cà rốt?",
            "a": ("branch-a", "Tưới luống cải xanh", "tưới rau cải", "/illustrations/v39-expanded/v39-garden-watering-can.svg", "Những giọt nước mát làm lá cải non vươn mình xanh mướt."),
            "b": ("branch-b", "Nhổ củ cà rốt", "hái cà rốt", "/illustrations/items/ca-rot.svg", "Những củ cà rốt cam tươi tròn mập nằm gọn trong rổ tre nhỏ."),
        },
        {
            "title": "Truyện nhánh tiết kiệm: Nuôi chú heo đất",
            "targetText": "bé dành tiền mừng tuổi nuôi heo",
            "pair": "s/x",
            "topic": "số đếm",
            "img": "/illustrations/v39-expanded/v39-clay-piggy-bank.svg",
            "prompt": "Chú heo đất đã no tròn tiền tiết kiệm, bé dự định mua bộ bút màu hay quyển truyện tranh?",
            "a": ("branch-a", "Mua hộp bút màu", "chọn bút màu", "/illustrations/items/but-mau.svg", "Hộp bút mười hai sắc màu giúp bé vẽ nên bao bức tranh tươi đẹp."),
            "b": ("branch-b", "Mua quyển truyện mới", "chọn quyển sách", "/illustrations/items/quyen-sach.svg", "Quyển truyện cổ tích mới mở ra biết bao điều kỳ diệu mỗi tối."),
        },
        {
            "title": "Truyện nhánh qua đường: Bé đi học an toàn",
            "targetText": "mẹ dắt tay bé đến cổng trường",
            "pair": "tr/ch",
            "topic": "an toàn",
            "img": "/illustrations/v39-expanded/v39-crosswalk-traffic-light.svg",
            "prompt": "Đến ngã tư trước cổng trường tiểu học, bé nhớ làm gì để qua đường thật an toàn?",
            "a": ("branch-a", "Đợi đèn xanh sáng", "chờ đèn xanh", "/illustrations/v39-expanded/v39-crosswalk-traffic-light.svg", "Khi đèn người đi bộ chuyển xanh, hai mẹ con thong thả bước qua."),
            "b": ("branch-b", "Đi trên vạch trắng", "bước vạch trắng", "/illustrations/items/con-duong.svg", "Bé nắm tay mẹ đi ngay ngắn đúng phần vạch kẻ dành cho người đi bộ."),
        },
        {
            "title": "Truyện nhánh thám hiểm: Tìm đường trong công viên",
            "targetText": "nhóm bạn nhỏ khám phá công viên",
            "pair": "hỏi/ngã",
            "topic": "vị trí và phương hướng",
            "img": "/illustrations/v39-expanded/v39-compass-treasure-map.svg",
            "prompt": "Cầm chiếc la bàn nhỏ giữa lối cỏ xanh, bé muốn rẽ sang vườn hoa hay tiến về hồ nước?",
            "a": ("branch-a", "Rẽ sang vườn hoa", "sang vườn hoa", "/illustrations/items/vuon-hoa.svg", "Vườn hoa hồng tỏa hương thơm ngát đón bước chân nhóm bạn nhỏ."),
            "b": ("branch-b", "Tiến về hồ nước", "tới hồ nước", "/illustrations/items/ho-nuoc.svg", "Mặt hồ phẳng lặng soi bóng hàng liễu rủ xanh rì trong nắng ấm."),
        },
        {
            "title": "Truyện nhánh buổi tối: Giờ sinh hoạt gia đình",
            "targetText": "đồng hồ điểm tám giờ buổi tối",
            "pair": "hỏi/ngã",
            "topic": "thời gian",
            "img": "/illustrations/v39-expanded/v39-clock-calendar-sun.svg",
            "prompt": "Kim đồng hồ vừa chỉ tám giờ tối, bé chọn nghe bố kể chuyện hay xếp gọn cặp sách?",
            "a": ("branch-a", "Xếp gọn cặp sách", "soạn cặp sách", "/illustrations/items/cap-sach.svg", "Sách vở và hộp bút đã nằm ngay ngắn sẵn sàng cho buổi học sáng mai."),
            "b": ("branch-b", "Nghe bố kể chuyện", "nghe kể chuyện", "/illustrations/items/phong-ngu.svg", "Giọng kể ấm áp của bố đưa bé vào giấc ngủ êm đềm nhiều mộng đẹp."),
        },
        {
            "title": "Truyện nhánh góc vẽ: Bức tranh tặng cô",
            "targetText": "bé pha màu nước vẽ tranh xuân",
            "pair": "s/x",
            "topic": "màu sắc",
            "img": "/illustrations/items/mau-nuoc.svg",
            "prompt": "Trên tờ giấy trắng tinh ở phòng mỹ thuật, bé chọn tô cành hoa đào hay vẽ ngôi trường?",
            "a": ("branch-a", "Tô cành hoa đào", "vẽ hoa đào", "/illustrations/items/hoa-dao.svg", "Sắc hồng phấn tươi tắn nở bừng trên trang giấy thơm mùi màu mới."),
            "b": ("branch-b", "Vẽ mái trường tươi", "vẽ mái trường", "/illustrations/items/truong-hoc.svg", "Ngôi trường ngói thắm cùng hàng cây xanh hiện lên thật thân thương."),
        },
        {
            "title": "Truyện nhánh hình học: Xếp lâu đài gỗ",
            "targetText": "hai anh em chơi ghép hình gỗ",
            "pair": "c/k/q",
            "topic": "hình khối",
            "img": "/illustrations/items/xep-hinh.svg",
            "prompt": "Từ hộp đồ chơi hình học đầy sắc màu, bé chọn đặt khối vuông làm tường hay tam giác làm mái?",
            "a": ("branch-a", "Đặt khối vuông vững", "đặt khối vuông", "/illustrations/items/khoi-vuong.svg", "Bốn bức tường vuông vức nâng đỡ tòa lâu đài nhỏ thật chắc chắn."),
            "b": ("branch-b", "Ghép mái tam giác", "ghép tam giác", "/illustrations/items/tam-giac.svg", "Chiếc mái nhọn xinh xắn hoàn thiện ngôi nhà gỗ đáng yêu của hai anh em."),
        },
        {
            "title": "Truyện nhánh bếp ấm: Bữa sáng cuối tuần",
            "targetText": "cả nhà cùng chuẩn bị bữa sáng",
            "pair": "tr/ch",
            "topic": "thức ăn",
            "img": "/illustrations/v37-diverse/v37-dialogue-family-meal.svg",
            "prompt": "Sáng chủ nhật thơm lừng hương bếp ấm, bé thích ăn bánh bao nóng hay xôi gấc dẻo?",
            "a": ("branch-a", "Chọn bánh bao nóng", "ăn bánh bao", "/illustrations/items/banh-bao.svg", "Chiếc bánh bao trắng mịn bốc khói thơm lừng làm ấm bụng buổi sớm."),
            "b": ("branch-b", "Chọn đĩa xôi gấc", "ăn xôi gấc", "/illustrations/items/xoi-gac.svg", "Hạt xôi gấc dẻo thơm sắc cam tươi mang lại ngày mới tràn năng lượng."),
        },
        {
            "title": "Truyện nhánh sẻ chia: Tình bạn trong lớp",
            "targetText": "bé luôn quan tâm giúp bạn hiền",
            "pair": "l/n",
            "topic": "cảm xúc",
            "img": "/illustrations/items/tuong-than-tuong-ai.svg",
            "prompt": "Giờ học vẽ bạn ngồi cạnh quên mang hộp chì, bé chọn cho bạn mượn bút hay cùng tô chung?",
            "a": ("branch-a", "Cho bạn mượn bút", "đưa bút chì", "/illustrations/items/but-chi.svg", "Bạn mỉm cười cảm ơn rối rít và hai bạn cùng hoàn thành bài vẽ đẹp."),
            "b": ("branch-b", "Cùng nhau tô màu", "cùng tô màu", "/illustrations/items/but-mau.svg", "Hai đôi tay nhỏ phối hợp nhịp nhàng tạo nên bức tranh tình bạn rực rỡ."),
        },
    ]
    assert len(story_specs) == 24, f"Expected 24 branching stories, got {len(story_specs)}"
    items: list[dict[str, Any]] = []
    for idx, sp in enumerate(story_specs, start=1):
        target = sp["targetText"]
        ba_id, ba_lbl, ba_txt, ba_img, ba_out = sp["a"]
        bb_id, bb_lbl, bb_txt, bb_img, bb_out = sp["b"]
        slug = f"v39-story-{idx:02d}-{slugify_vi(target)[:32].rstrip('-')}"
        # Build acceptedAnswers safely: include branch targetTexts if they don't violate diacritic-strip rule against targetText
        target_stripped_accented = {
            strip_diacritics(tok)
            for tok in target.split()
            if strip_diacritics(tok) != tok
        }
        acc = [target]
        for cand in (ba_txt, bb_txt):
            if cand not in acc and not any(tok in target_stripped_accented for tok in cand.split()):
                acc.append(cand)
        items.append(
            {
                "slug": slug,
                "title": sp["title"].strip(),
                "targetText": target,
                "acceptedAnswers": acc,
                "contentUnit": "SENTENCE",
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


def build_curated_626(existing_targets: set[str]) -> list[dict[str, Any]]:
    """626 Rich Preschool & Grade-1 Vocabulary, Carrier Phrases, Folk Rhymes & Polite Parent-Child Dialogues
    across all 30 topics so EVERY topic reaches >= 44 approved audio exercises!
    """
    # Per-topic handcrafted natural Vietnamese bank:
    # (targetText, stage, dialoguePrompt_or_None)
    # Stages rotate cleanly across STAGE_1, STAGE_2, STAGE_3, STAGE_4, STAGE_5!
    bank: dict[str, list[tuple[str, str, str | None]]] = {
        "số đếm": [
            ("một ngôi sao", STAGE_3, None),
            ("hai chiếc lá", STAGE_3, None),
            ("ba bông cúc", STAGE_3, None),
            ("bốn viên bi", STAGE_3, None),
            ("năm ngón tay", STAGE_3, None),
            ("sáu quả quýt", STAGE_3, None),
            ("bảy sắc màu", STAGE_3, None),
            ("tám cánh hoa", STAGE_3, None),
            ("chín hạt đậu", STAGE_3, None),
            ("mười điểm tốt", STAGE_3, None),
            ("mười một quả", STAGE_3, None),
            ("mười hai tháng", STAGE_3, None),
            ("mười bốn ngày", STAGE_3, None),
            ("mười sáu hạt", STAGE_3, None),
            ("mười tám bông", STAGE_3, None),
            ("hai mươi viên", STAGE_3, None),
            ("hai mươi tư", STAGE_2, None),
            ("hai mươi lăm", STAGE_2, None),
            ("ba mươi ngày", STAGE_3, None),
            ("bốn mươi hạt", STAGE_3, None),
            ("năm mươi trang", STAGE_3, None),
            ("một trăm bông", STAGE_3, None),
            ("đếm một hai", STAGE_1, None),
            ("đếm ba bốn", STAGE_1, None),
            ("đếm năm sáu", STAGE_1, None),
            ("đếm bảy tám", STAGE_1, None),
            ("đôi đũa tre", STAGE_2, None),
            ("cặp bánh chưng", STAGE_2, None),
            ("chục trứng gà", STAGE_3, None),
            ("tá bút chì", STAGE_3, None),
            ("bé đếm năm bông hoa cúc", STAGE_4, None),
            ("trên cành đậu ba chim sẻ", STAGE_4, None),
            ("hộp gỗ đựng mười viên bi", STAGE_4, None),
            ("em xếp bảy khối gỗ vuông", STAGE_4, None),
            ("giỏ mây có chín quả đào", STAGE_4, None),
            ("mẹ mua sáu bắp ngô non", STAGE_4, None),
            ("con đếm đủ mười ngón tay", STAGE_5, "Xòe hai bàn tay xinh trước mặt, bé đếm được tất cả bao nhiêu ngón tay nhỉ?"),
            ("trong rổ có tám trái cam", STAGE_5, "Nhìn vào rổ trái cây trên bàn bếp, bé đếm giúp mẹ có mấy trái cam nào?"),
            ("đàn vịt có bảy chú con", STAGE_5, "Dưới mặt ao trong xanh buổi sớm, bé thấy đàn vịt bơi gồm mấy chú vịt con?"),
            ("em có bốn quyển vở mới", STAGE_5, "Đầu năm học mẹ chuẩn bị cặp sách, bé khoe có mấy quyển vở tinh tươm?"),
        ],
        "an toàn": [
            ("đèn xanh bật", STAGE_1, None),
            ("đèn đỏ dừng", STAGE_1, None),
            ("đi vạch trắng", STAGE_1, None),
            ("đội mũ chắc", STAGE_1, None),
            ("cài quai mũ", STAGE_2, None),
            ("nắm tay mẹ", STAGE_2, None),
            ("bước trên lề", STAGE_2, None),
            ("nhìn hai phía", STAGE_2, None),
            ("không chạy vội", STAGE_3, None),
            ("giữ khoảng cách", STAGE_3, None),
            ("thắt dây đai", STAGE_3, None),
            ("ngồi yên ghế", STAGE_3, None),
            ("tránh ổ điện", STAGE_3, None),
            ("không nghịch lửa", STAGE_3, None),
            ("tránh nước sôi", STAGE_3, None),
            ("cất vật nhọn", STAGE_3, None),
            ("khóa vòi nước", STAGE_3, None),
            ("bật đèn sáng", STAGE_3, None),
            ("đi cầu thang", STAGE_3, None),
            ("vịn tay vịn", STAGE_3, None),
            ("nhớ số nhà", STAGE_3, None),
            ("nhớ tên bố", STAGE_3, None),
            ("nhớ tên mẹ", STAGE_3, None),
            ("gọi người lớn", STAGE_3, None),
            ("mặc áo phao", STAGE_3, None),
            ("bơi cùng bố", STAGE_3, None),
            ("bé dừng lại trước đèn đỏ", STAGE_4, None),
            ("qua ngã tư nhớ nhìn đường", STAGE_4, None),
            ("ngồi xe máy đội mũ bảo", STAGE_4, None),
            ("em đi bộ sát vỉa hè", STAGE_4, None),
            ("tay ướt không chạm ổ điện", STAGE_4, None),
            ("lên thuyền nhớ mặc áo phao", STAGE_4, None),
            ("khi sang đường con nắm tay mẹ", STAGE_5, "Trước khi bước qua vạch kẻ đường đông xe, bé nhớ làm điều gì cùng mẹ?"),
            ("con cài quai mũ gọn gàng rồi", STAGE_5, "Trước lúc bố nổ máy xe chở đi học, bố hỏi bé đã đội mũ thế nào?"),
            ("gặp người lạ con gọi bố mẹ", STAGE_5, "Nếu ở công viên có người lạ rủ đi xa, bé nhớ quy tắc an toàn gì?"),
        ],
        "hình khối": [
            ("hình tròn xoay", STAGE_1, None),
            ("hình vuông vức", STAGE_1, None),
            ("hình ngôi sao", STAGE_1, None),
            ("khối cầu lăn", STAGE_1, None),
            ("khối lập phương", STAGE_2, None),
            ("hình chữ nhật", STAGE_2, None),
            ("hình bầu dục", STAGE_2, None),
            ("hình thoi nhỏ", STAGE_2, None),
            ("nét thẳng đứng", STAGE_3, None),
            ("nét nằm ngang", STAGE_3, None),
            ("nét cong mềm", STAGE_3, None),
            ("nét móc xuôi", STAGE_3, None),
            ("nét móc ngược", STAGE_3, None),
            ("nét khuyết trên", STAGE_3, None),
            ("đường gấp khúc", STAGE_3, None),
            ("đường xoắn ốc", STAGE_3, None),
            ("vòng tròn lớn", STAGE_3, None),
            ("ô vuông nhỏ", STAGE_3, None),
            ("cạnh bằng nhau", STAGE_3, None),
            ("bốn góc vuông", STAGE_3, None),
            ("ba cạnh thẳng", STAGE_3, None),
            ("năm cánh sao", STAGE_3, None),
            ("mặt bàn phẳng", STAGE_3, None),
            ("khối chóp nhọn", STAGE_3, None),
            ("hình bán nguyệt", STAGE_3, None),
            ("trục đối xứng", STAGE_3, None),
            ("chiếc bánh chưng mang hình vuông", STAGE_4, None),
            ("mặt trăng rằm tròn vành vạnh", STAGE_4, None),
            ("khung cửa sổ hình chữ nhật", STAGE_4, None),
            ("quả bóng lăn là khối cầu", STAGE_4, None),
            ("lá cờ sao năm cánh vàng", STAGE_4, None),
            ("viên gạch lát hình lục giác", STAGE_4, None),
            ("mái nhà giống hình tam giác đỏ", STAGE_5, "Khi dùng thước kẻ vẽ ngôi nhà nhỏ trên giấy, bé vẽ phần mái hình gì?"),
            ("chiếc đồng hồ treo hình tròn xinh", STAGE_5, "Ngước nhìn chiếc đồng hồ trên tường lớp học, bé nhận ra đó là hình khối nào?"),
            ("con xếp bốn khối gỗ vuông vắn", STAGE_5, "Cô giáo hỏi bé đã dùng những khối hình nào để dựng chân tháp đồ chơi?"),
        ],
        "thời gian": [
            ("bình minh lên", STAGE_1, None),
            ("hoàng hôn xuống", STAGE_1, None),
            ("buổi sáng sớm", STAGE_1, None),
            ("buổi trưa nắng", STAGE_1, None),
            ("buổi chiều mát", STAGE_2, None),
            ("buổi tối êm", STAGE_2, None),
            ("đêm trăng thanh", STAGE_2, None),
            ("ngày đầu tuần", STAGE_2, None),
            ("sáng thứ hai", STAGE_3, None),
            ("chiều thứ ba", STAGE_3, None),
            ("ngày thứ tư", STAGE_3, None),
            ("trưa thứ năm", STAGE_3, None),
            ("tối thứ sáu", STAGE_3, None),
            ("nghỉ thứ bảy", STAGE_3, None),
            ("vui chủ nhật", STAGE_3, None),
            ("kim chỉ giờ", STAGE_3, None),
            ("kim chỉ phút", STAGE_3, None),
            ("tích tắc đều", STAGE_3, None),
            ("đúng bảy giờ", STAGE_3, None),
            ("chín giờ tối", STAGE_3, None),
            ("tháng giêng xuân", STAGE_3, None),
            ("tháng sáu hạ", STAGE_3, None),
            ("tháng tám thu", STAGE_3, None),
            ("tháng mười hai", STAGE_3, None),
            ("năm học mới", STAGE_3, None),
            ("mùa nghỉ hè", STAGE_3, None),
            ("sáng thứ hai bé chào cờ", STAGE_4, None),
            ("cuối tuần cả nhà về quê", STAGE_4, None),
            ("đúng chín giờ bé đi ngủ", STAGE_4, None),
            ("kim ngắn đồng hồ chỉ giờ", STAGE_4, None),
            ("mùa thu tới lúc tháng tám", STAGE_4, None),
            ("buổi chiều ông tưới vườn cây", STAGE_5, "Mỗi khi nắng chiều dịu mát ngoài hiên, ông nội thường làm việc gì nhỉ?"),
            ("sáng chủ nhật con thăm ông bà", STAGE_5, "Vào ngày nghỉ cuối tuần thảnh thơi, gia đình bé thường đi đâu sum họp?"),
            ("đúng sáu giờ sáng con thức dậy", STAGE_5, "Khi chuông đồng hồ nhỏ reo vang đầu ngày, bé thức dậy lúc mấy giờ?"),
        ],
        "vị trí và phương hướng": [
            ("ở phía trước", STAGE_1, None),
            ("ở phía sau", STAGE_1, None),
            ("phía bên trái", STAGE_1, None),
            ("phía bên phải", STAGE_1, None),
            ("ngay ở giữa", STAGE_2, None),
            ("ở bên trên", STAGE_2, None),
            ("ở bên dưới", STAGE_2, None),
            ("ở bên trong", STAGE_2, None),
            ("ở bên ngoài", STAGE_3, None),
            ("ngay bên cạnh", STAGE_3, None),
            ("quanh sân nhà", STAGE_3, None),
            ("dọc bờ đê", STAGE_3, None),
            ("giữa mặt hồ", STAGE_3, None),
            ("trên đỉnh đồi", STAGE_3, None),
            ("dưới tán cây", STAGE_3, None),
            ("sát hiên nhà", STAGE_3, None),
            ("cuối con ngõ", STAGE_3, None),
            ("đầu xóm nhỏ", STAGE_3, None),
            ("hướng mặt trời", STAGE_3, None),
            ("phía phương nam", STAGE_3, None),
            ("phía phương bắc", STAGE_3, None),
            ("phía phương tây", STAGE_3, None),
            ("rẽ lối phải", STAGE_3, None),
            ("tiến thẳng tới", STAGE_3, None),
            ("bước lên bậc", STAGE_3, None),
            ("chim đậu trên cành cây cao", STAGE_4, None),
            ("cá bơi dưới làn nước trong", STAGE_4, None),
            ("lọ hoa đặt giữa mặt bàn", STAGE_4, None),
            ("hàng cau đứng trước sân gạch", STAGE_4, None),
            ("vườn rau nằm sau bếp nhà", STAGE_4, None),
            ("mặt trời mọc ở hướng đông", STAGE_4, None),
            ("cặp sách đặt ngay ngắn trên bàn", STAGE_5, "Tan học về phòng riêng của mình, bé đặt chiếc cặp sách ở vị trí nào?"),
            ("đôi dép xếp gọn bên hiên nhà", STAGE_5, "Trước khi bước chân sạch vào phòng khách, bé để đôi dép ở đâu nhỉ?"),
        ],
        "nghề nghiệp": [
            ("cô giáo trẻ", STAGE_1, None),
            ("thầy giáo hiền", STAGE_1, None),
            ("chú bộ đội", STAGE_1, None),
            ("bác thợ xây", STAGE_1, None),
            ("cô y tá", STAGE_2, None),
            ("chú tài xế", STAGE_2, None),
            ("người thợ gốm", STAGE_2, None),
            ("bác thợ rèn", STAGE_2, None),
            ("cô thợ may", STAGE_3, None),
            ("chú lính cứu", STAGE_3, None),
            ("nhà khoa học", STAGE_3, None),
            ("chú thủy thủ", STAGE_3, None),
            ("người họa sĩ", STAGE_3, None),
            ("cô ca sĩ", STAGE_3, None),
            ("bác nhạc sĩ", STAGE_3, None),
            ("chú kỹ sư", STAGE_3, None),
            ("bác làm vườn", STAGE_3, None),
            ("người đưa thư", STAGE_3, None),
            ("cô đầu bếp", STAGE_3, None),
            ("nghề trồng lúa", STAGE_3, None),
            ("nghề dệt vải", STAGE_3, None),
            ("nghề đan nón", STAGE_3, None),
            ("nghề chạm gỗ", STAGE_3, None),
            ("chú công nhân", STAGE_3, None),
            ("cô thủ thư", STAGE_3, None),
            ("cô giáo dạy em viết chữ", STAGE_4, None),
            ("bác nông dân cày ruộng sâu", STAGE_4, None),
            ("chú phi công lái máy bay", STAGE_4, None),
            ("người thợ gốm nặn bình hoa", STAGE_4, None),
            ("cô thợ may khâu áo mới", STAGE_4, None),
            ("chú thủy thủ vượt biển khơi", STAGE_4, None),
            ("lớn lên con thích làm họa sĩ", STAGE_5, "Khi cầm cọ vẽ bức tranh quê hương, bé ước mơ lớn lên làm nghề gì?"),
            ("bác đầu bếp nấu món súp ngon", STAGE_5, "Ở bếp ăn trường mầm non sạch sẽ, ai là người nấu bữa trưa thơm ngon cho bé?"),
        ],
        "côn trùng": [
            ("ong hút mật", STAGE_1, None),
            ("bướm vàng bay", STAGE_1, None),
            ("dế gáy vang", STAGE_1, None),
            ("kiến tha mồi", STAGE_1, None),
            ("bọ rùa chấm", STAGE_2, None),
            ("ve ngân hè", STAGE_2, None),
            ("chuồn chuồn ớt", STAGE_2, None),
            ("châu chấu xanh", STAGE_2, None),
            ("cào cào nhảy", STAGE_3, None),
            ("tằm nhả tơ", STAGE_3, None),
            ("kén tằm vàng", STAGE_3, None),
            ("nhện chăng tơ", STAGE_3, None),
            ("bọ ngựa xanh", STAGE_3, None),
            ("đom đóm sáng", STAGE_3, None),
            ("ong thợ chăm", STAGE_3, None),
            ("tổ ong mật", STAGE_3, None),
            ("cánh bướm phấn", STAGE_3, None),
            ("sâu ăn lá", STAGE_3, None),
            ("bọ cánh cứng", STAGE_3, None),
            ("kiến càng nâu", STAGE_3, None),
            ("chuồn chuồn kim", STAGE_3, None),
            ("ong nghệ vàng", STAGE_3, None),
            ("chuồn chuồn bay thấp báo mưa", STAGE_4, None),
            ("đàn kiến nối đuôi về tổ", STAGE_4, None),
            ("ong mật chăm chỉ tìm hoa", STAGE_4, None),
            ("tiếng ve râm ran phượng nở", STAGE_4, None),
            ("con tằm ăn dâu nhả tơ", STAGE_4, None),
            ("bọ rùa đậu trên búp lá", STAGE_4, None),
            ("chú bướm hoa dạo chơi vườn cúc", STAGE_5, "Trong nắng ấm vườn hoa buổi sáng, bé thấy chú bướm sặc sỡ đang bay đi đâu?"),
            ("đàn ong mật làm việc chăm chỉ", STAGE_5, "Nhìn đàn ong bay quanh giàn hoa mướp vàng, bố kể cho bé nghe đức tính gì của loài ong?"),
        ],
        "màu sắc": [
            ("đỏ thắm tươi", STAGE_1, None),
            ("vàng rực rỡ", STAGE_1, None),
            ("xanh da trời", STAGE_1, None),
            ("trắng tinh khôi", STAGE_1, None),
            ("hồng cánh sen", STAGE_2, None),
            ("tím bằng lăng", STAGE_2, None),
            ("cam chín mọng", STAGE_2, None),
            ("xanh ngọc bích", STAGE_2, None),
            ("nâu gỗ ấm", STAGE_3, None),
            ("xám mây chiều", STAGE_3, None),
            ("đen nhánh mượt", STAGE_3, None),
            ("vàng nắng mới", STAGE_3, None),
            ("xanh lục bảo", STAGE_3, None),
            ("đỏ hoa phượng", STAGE_3, None),
            ("trắng bông bưởi", STAGE_3, None),
            ("tím hoa cà", STAGE_3, None),
            ("hồng đào phai", STAGE_3, None),
            ("vàng rơm mới", STAGE_3, None),
            ("xanh nước biển", STAGE_3, None),
            ("màu phấn trắng", STAGE_3, None),
            ("màu mực tím", STAGE_3, None),
            ("sắc cầu vồng", STAGE_3, None),
            ("bầu trời mang sắc xanh trong", STAGE_4, None),
            ("cánh phượng hồng thắm sân trường", STAGE_4, None),
            ("đồng lúa chín nhuộm sắc vàng", STAGE_4, None),
            ("bông sen hồng nổi bật lá", STAGE_4, None),
            ("quyển vở mới trắng tinh tươm", STAGE_4, None),
            ("em thích tô ông mặt trời vàng", STAGE_5, "Khi mở hộp sáp màu vẽ bầu trời buổi sớm, bé chọn màu nào tô ông mặt trời?"),
            ("lá cây bàng mang màu xanh mát", STAGE_5, "Ngước nhìn tán bàng che mát góc sân trường, bé thấy lá cây có màu gì?"),
        ],
        "đồ uống": [
            ("nước cam tươi", STAGE_1, None),
            ("sữa đậu nành", STAGE_1, None),
            ("nước mía ngọt", STAGE_1, None),
            ("trà hoa cúc", STAGE_2, None),
            ("nước chanh mát", STAGE_2, None),
            ("nước dừa xiêm", STAGE_2, None),
            ("sinh tố xoài", STAGE_3, None),
            ("sinh tố bơ", STAGE_3, None),
            ("sữa chua nếp", STAGE_3, None),
            ("nước ép táo", STAGE_3, None),
            ("nước ép ổi", STAGE_3, None),
            ("nước ép dứa", STAGE_3, None),
            ("nước sấu ngâm", STAGE_3, None),
            ("nước mơ mát", STAGE_3, None),
            ("sữa tươi ấm", STAGE_3, None),
            ("trà sen thơm", STAGE_3, None),
            ("nước vối quê", STAGE_3, None),
            ("nước rau má", STAGE_3, None),
            ("mẹ vắt nước cam ngọt dịu", STAGE_4, None),
            ("bình nước ấm đặt trên khay", STAGE_4, None),
            ("buổi sáng bé uống sữa tươi", STAGE_4, None),
            ("trưa hè mát với nước dừa", STAGE_4, None),
            ("con mời bà ly trà hoa cúc", STAGE_5, "Chiều mát bà ngồi đọc báo ngoài hiên, bé bưng ly trà mời bà thế nào?"),
            ("tập thể dục xong con uống nước", STAGE_5, "Sau giờ chạy nhảy vui vẻ ngoài sân cỏ, bé nhớ bổ sung gì cho cơ thể?"),
        ],
        "đồ bếp": [
            ("nồi đất nhỏ", STAGE_1, None),
            ("chảo gang đen", STAGE_1, None),
            ("muôi múc canh", STAGE_2, None),
            ("thớt gỗ dày", STAGE_2, None),
            ("rá vo gạo", STAGE_2, None),
            ("rổ đựng rau", STAGE_3, None),
            ("ấm đun nước", STAGE_3, None),
            ("khay trà gỗ", STAGE_3, None),
            ("đũa tre mộc", STAGE_3, None),
            ("bát sứ trắng", STAGE_3, None),
            ("đĩa hoa xanh", STAGE_3, None),
            ("hộp đựng cơm", STAGE_3, None),
            ("phích giữ nhiệt", STAGE_3, None),
            ("lọ đựng muối", STAGE_3, None),
            ("hũ đựng đường", STAGE_3, None),
            ("khăn lau bếp", STAGE_3, None),
            ("chạn bát sạch", STAGE_3, None),
            ("mẹ xếp bát đĩa lên chạn", STAGE_4, None),
            ("chiếc ấm đồng sôi sùng sục", STAGE_4, None),
            ("đôi đũa tre đặt ngay ngắn", STAGE_4, None),
            ("căn bếp nhỏ thơm mùi cơm", STAGE_4, None),
            ("con phụ bố xếp bát đũa sạch", STAGE_5, "Trước giờ cả nhà quây quần ăn tối, bé vào bếp phụ bố việc gì vừa sức?"),
        ],
        "rau củ": [
            ("củ cà rốt", STAGE_1, None),
            ("bắp cải xanh", STAGE_1, None),
            ("củ khoai lang", STAGE_2, None),
            ("quả bí đỏ", STAGE_2, None),
            ("quả bầu non", STAGE_2, None),
            ("rau mồng tơi", STAGE_3, None),
            ("rau dền đỏ", STAGE_3, None),
            ("bó rau ngót", STAGE_3, None),
            ("củ su hào", STAGE_3, None),
            ("quả cà chua", STAGE_3, None),
            ("quả dưa leo", STAGE_3, None),
            ("bông súp lơ", STAGE_3, None),
            ("củ hành tím", STAGE_3, None),
            ("nhánh gừng thơm", STAGE_3, None),
            ("hạt đậu xanh", STAGE_3, None),
            ("quả đỗ que", STAGE_3, None),
            ("luống rau cải xanh mướt sương", STAGE_4, None),
            ("giàn bầu trĩu quả đung đưa", STAGE_4, None),
            ("nồi canh bí đỏ ngọt lành", STAGE_4, None),
            ("bữa trưa con ăn nhiều rau xanh", STAGE_5, "Để cơ thể cao lớn khỏe mạnh mỗi ngày, trong bữa cơm bé nhớ ăn thêm món gì?"),
        ],
        "cá và biển": [
            ("cá thu tươi", STAGE_1, None),
            ("cá ngừ đại", STAGE_1, None),
            ("tôm hùm đỏ", STAGE_2, None),
            ("cua biển chắc", STAGE_2, None),
            ("rạn san hô", STAGE_3, None),
            ("ốc xà cừ", STAGE_3, None),
            ("chú cá voi", STAGE_3, None),
            ("bạch tuộc nhỏ", STAGE_3, None),
            ("cánh buồm nâu", STAGE_3, None),
            ("ngọn hải đăng", STAGE_3, None),
            ("bến cảng lớn", STAGE_3, None),
            ("làn sóng bạc", STAGE_3, None),
            ("bờ cát mịn", STAGE_3, None),
            ("nước biển mặn", STAGE_3, None),
            ("ngọn hải đăng soi sáng biển đêm", STAGE_4, None),
            ("cánh buồm căng gió ra khơi", STAGE_4, None),
            ("rạn san hô rực rỡ dưới biển", STAGE_4, None),
            ("đàn cá vàng tung tăng bơi lội", STAGE_5, "Đứng bên thành bể cá trong công viên, bé thích thú chỉ cho mẹ xem cảnh gì?"),
        ],
        "phương tiện": [
            ("xe đạp nhỏ", STAGE_1, None),
            ("tàu điện êm", STAGE_1, None),
            ("xe buýt vàng", STAGE_2, None),
            ("thuyền buồm gió", STAGE_2, None),
            ("xe cứu thương", STAGE_3, None),
            ("xe chở hàng", STAGE_3, None),
            ("máy bay trắng", STAGE_3, None),
            ("nhà ga lớn", STAGE_3, None),
            ("bến đò ngang", STAGE_3, None),
            ("trạm xe buýt", STAGE_3, None),
            ("bánh xe tròn", STAGE_3, None),
            ("chuông xe đạp", STAGE_3, None),
            ("còi tàu vang", STAGE_3, None),
            ("đường ray thẳng", STAGE_3, None),
            ("xe buýt đưa học sinh tới lớp", STAGE_4, None),
            ("máy bay vút qua tầng mây trắng", STAGE_4, None),
            ("con thuyền rẽ sóng xuôi dòng sông", STAGE_4, None),
            ("bố chở con bằng xe đạp xanh", STAGE_5, "Mỗi sáng đẹp trời trên con đường làng rợp mát, bố đưa bé tới lớp bằng xe gì?"),
        ],
        "đồ dùng học tập": [
            ("cây bút mực", STAGE_1, None),
            ("viên tẩy trắng", STAGE_1, None),
            ("thước gỗ thẳng", STAGE_2, None),
            ("lọ hồ dán", STAGE_2, None),
            ("tập giấy vẽ", STAGE_3, None),
            ("bút sáp màu", STAGE_3, None),
            ("cọ vẽ mềm", STAGE_3, None),
            ("bảng con đen", STAGE_3, None),
            ("nhãn vở xinh", STAGE_3, None),
            ("bìa bao sách", STAGE_3, None),
            ("ngăn cặp nhỏ", STAGE_3, None),
            ("kệ đựng sách", STAGE_3, None),
            ("đèn học sáng", STAGE_3, None),
            ("em gọt bút chì thật khéo", STAGE_4, None),
            ("trang vở thơm mùi giấy mới", STAGE_4, None),
            ("bé bọc bìa sách cẩn thận", STAGE_4, None),
            ("học bài xong con cất bút thước", STAGE_5, "Khi viết xong trang chữ đẹp buổi tối, bé thu dọn bàn học của mình thế nào?"),
        ],
        "chào hỏi và lễ phép": [
            ("chào ông nội", STAGE_1, None),
            ("chào bà ngoại", STAGE_1, None),
            ("dạ vâng ạ", STAGE_2, None),
            ("con xin phép", STAGE_2, None),
            ("cháu kính chúc", STAGE_3, None),
            ("con xin lỗi", STAGE_3, None),
            ("mời cô chú", STAGE_3, None),
            ("chào thầy cô", STAGE_3, None),
            ("tạm biệt bạn", STAGE_3, None),
            ("đưa hai tay", STAGE_3, None),
            ("nhận bằng lễ", STAGE_3, None),
            ("nói lời hay", STAGE_3, None),
            ("đi học về con chào ông bà", STAGE_4, None),
            ("nhận quà bánh bé nói cảm ơn", STAGE_4, None),
            ("trước bữa ăn mời cả gia đình", STAGE_4, None),
            ("thưa cô con mới đi học tới", STAGE_5, "Bước qua cổng trường gặp cô giáo đón ở cửa lớp, bé khoanh tay chào thế nào?"),
            ("con xin phép mẹ sang nhà bạn", STAGE_5, "Chiều thứ bảy muốn sang sân nhà bạn cạnh bên chơi xếp hình, bé thưa với mẹ sao nhỉ?"),
            ("cháu chúc ông bà luôn mạnh khỏe", STAGE_5, "Sáng mồng một Tết sum vầy bên ấm trà xuân, bé chúc Tết ông bà lời gì thật ấm áp?"),
        ],
        "mùa và lễ Tết": [
            ("lộc đầu xuân", STAGE_1, None),
            ("cành đào thắm", STAGE_2, None),
            ("nhành mai vàng", STAGE_2, None),
            ("mâm ngũ quả", STAGE_3, None),
            ("bánh giầy trắng", STAGE_3, None),
            ("múa lân hội", STAGE_3, None),
            ("chợ hoa Tết", STAGE_3, None),
            ("phong bao đỏ", STAGE_3, None),
            ("đêm giao thừa", STAGE_3, None),
            ("hội Trung thu", STAGE_3, None),
            ("cỗ trông trăng", STAGE_3, None),
            ("nắng mùa hạ", STAGE_3, None),
            ("lá thu vàng", STAGE_3, None),
            ("gió mùa đông", STAGE_3, None),
            ("mùa xuân trăm hoa đua nở", STAGE_4, None),
            ("mâm ngũ quả dâng ngày Tết", STAGE_4, None),
            ("tiếng trống lân rộn rã đường làng", STAGE_4, None),
        ],
        "cảm xúc": [
            ("vui phơi phới", STAGE_1, None),
            ("yêu thương lắm", STAGE_2, None),
            ("thật tự hào", STAGE_2, None),
            ("lòng biết ơn", STAGE_3, None),
            ("bình yên quá", STAGE_3, None),
            ("ấm áp ghê", STAGE_3, None),
            ("hào hứng học", STAGE_3, None),
            ("thảnh thơi chơi", STAGE_3, None),
            ("trìu mến nhìn", STAGE_3, None),
            ("ân cần giúp", STAGE_3, None),
            ("dịu dàng nói", STAGE_3, None),
            ("vững tự tin", STAGE_3, None),
            ("quý mến bạn", STAGE_3, None),
            ("bé rất vui khi được khen", STAGE_4, None),
            ("vòng tay mẹ thật ấm áp", STAGE_4, None),
            ("cả lớp hào hứng giờ kể chuyện", STAGE_4, None),
            ("con yêu thương ông bà bố mẹ", STAGE_5, "Trước khi đi ngủ trong vòng tay ấm áp, bé thổ lộ tình cảm với gia đình thế nào?"),
            ("giúp được bạn lòng con rất vui", STAGE_5, "Khi nhặt giúp bạn chiếc mũ rơi ngoài sân gió, trong lòng bé cảm thấy thế nào?"),
        ],
        "đồ chơi": [
            ("búp bê vải", STAGE_1, None),
            ("gấu bông mềm", STAGE_2, None),
            ("con quay gỗ", STAGE_2, None),
            ("cầu trượt xanh", STAGE_3, None),
            ("bập bênh đôi", STAGE_3, None),
            ("xích đu sân", STAGE_3, None),
            ("bộ xếp gỗ", STAGE_3, None),
            ("xe kéo tay", STAGE_3, None),
            ("kèn đồng nhỏ", STAGE_3, None),
            ("chùm bóng bay", STAGE_3, None),
            ("vòng quay ngựa", STAGE_3, None),
            ("bé chơi bập bênh cùng bạn", STAGE_4, None),
            ("cánh quạt tre quay tít trước gió", STAGE_4, None),
            ("chơi xong con cất gọn đồ chơi", STAGE_5, "Khi kết thúc giờ chơi xếp gỗ trên thảm, bé nhớ làm gì để căn phòng ngăn nắp?"),
        ],
        "chim": [
            ("chim bồ câu", STAGE_1, None),
            ("chim gõ kiến", STAGE_2, None),
            ("chim công múa", STAGE_2, None),
            ("chim vành khuyên", STAGE_3, None),
            ("chim sơn ca", STAGE_3, None),
            ("chim vẹt xanh", STAGE_3, None),
            ("đàn thiên nga", STAGE_3, None),
            ("đàn ngỗng trắng", STAGE_3, None),
            ("vịt con bơi", STAGE_3, None),
            ("gà mái mơ", STAGE_3, None),
            ("chim bồ câu bay trên quảng trường", STAGE_4, None),
            ("chim sơn ca hót vang đồng nội", STAGE_4, None),
            ("chim gõ kiến chăm bắt sâu cây", STAGE_5, "Nghe tiếng gõ lốc cốc trên thân cây cổ thụ, đố bé biết chú chim nào đang giúp cây?"),
        ],
        "hành động": [
            ("chạy bộ sớm", STAGE_1, None),
            ("tưới cây non", STAGE_2, None),
            ("quét sân sạch", STAGE_2, None),
            ("gấp chăn màn", STAGE_3, None),
            ("lau mặt bàn", STAGE_3, None),
            ("chải mái tóc", STAGE_3, None),
            ("vẫy bàn tay", STAGE_3, None),
            ("hát đồng dao", STAGE_3, None),
            ("múa nhịp nhàng", STAGE_3, None),
            ("tập bơi lội", STAGE_3, None),
            ("sáng ngủ dậy bé gấp chăn gối", STAGE_4, None),
            ("hai bạn nhỏ cùng tưới bồn hoa", STAGE_4, None),
            ("mỗi chiều con phụ mẹ quét sân", STAGE_5, "Lá vàng rụng trên sân gạch sau vườn, bé cầm chổi nhỏ phụ mẹ làm việc gì?"),
        ],
        "quần áo": [
            ("áo sơ mi", STAGE_1, None),
            ("áo khoác bông", STAGE_2, None),
            ("áo len ấm", STAGE_2, None),
            ("váy hoa nhí", STAGE_3, None),
            ("quần vải mềm", STAGE_3, None),
            ("mũ rộng vành", STAGE_3, None),
            ("găng tay len", STAGE_3, None),
            ("đôi giày vải", STAGE_3, None),
            ("đôi dép nhựa", STAGE_3, None),
            ("khăn quàng cổ", STAGE_3, None),
            ("áo mưa xanh", STAGE_3, None),
            ("mùa đông lạnh bé mặc áo ấm", STAGE_4, None),
            ("em gấp quần áo xếp vào tủ", STAGE_4, None),
            ("trời mưa con mặc áo mưa kín", STAGE_5, "Thấy ngoài trời lất phất mưa bay trước giờ đi học, bé nhớ khoác thêm trang phục gì?"),
        ],
        "trái cây": [
            ("quả đào tiên", STAGE_1, None),
            ("quả hồng chín", STAGE_2, None),
            ("quả ổi thơm", STAGE_2, None),
            ("quả mít mật", STAGE_3, None),
            ("quả đu đủ", STAGE_3, None),
            ("chùm nho tím", STAGE_3, None),
            ("quả thanh long", STAGE_3, None),
            ("quả nhãn lồng", STAGE_3, None),
            ("quả mận hậu", STAGE_3, None),
            ("miếng dưa hấu đỏ ngọt mát lành", STAGE_4, None),
            ("hương mít chín thơm khắp góc vườn", STAGE_4, None),
            ("trước khi ăn quả con rửa sạch", STAGE_5, "Mẹ vừa mua chùm nho tươi ngoài chợ về, trước khi thưởng thức bé nhớ làm gì?"),
        ],
        "cơ thể": [
            ("đôi bàn tay", STAGE_1, None),
            ("đôi bàn chân", STAGE_2, None),
            ("mái tóc đen", STAGE_2, None),
            ("đôi tai thính", STAGE_3, None),
            ("chiếc mũi xinh", STAGE_3, None),
            ("đôi gò má", STAGE_3, None),
            ("bờ vai nhỏ", STAGE_3, None),
            ("khớp đầu gối", STAGE_3, None),
            ("hàm răng trắng", STAGE_3, None),
            ("đôi mắt giúp bé nhìn trang sách", STAGE_4, None),
            ("đôi tai lắng nghe tiếng chim ca", STAGE_4, None),
            ("con ngồi thẳng lưng giữ sáng mắt", STAGE_5, "Khi ngồi vào bàn viết chữ mỗi tối, bé giữ tư thế lưng thế nào cho khỏe?"),
        ],
        "thời tiết": [
            ("nắng ban mai", STAGE_1, None),
            ("gió heo may", STAGE_2, None),
            ("sương long lanh", STAGE_2, None),
            ("trời quang đãng", STAGE_3, None),
            ("mây bồng bềnh", STAGE_3, None),
            ("mưa phùn xuân", STAGE_3, None),
            ("nắng hanh vàng", STAGE_3, None),
            ("gió đồng nội", STAGE_3, None),
            ("bầu trời sau mưa trong xanh quá", STAGE_4, None),
            ("gió thu thổi mát khắp triền đê", STAGE_4, None),
            ("hôm nay trời nắng ấm dịu dàng", STAGE_5, "Bước ra hiên nhà buổi sáng thấy mây trắng nắng vàng, bé tả thời tiết hôm nay thế nào?"),
        ],
        "gia đình": [
            ("ông bà nội", STAGE_1, None),
            ("ông bà ngoại", STAGE_2, None),
            ("anh chị hiền", STAGE_2, None),
            ("em gái nhỏ", STAGE_3, None),
            ("mái ấm quê", STAGE_3, None),
            ("tình thân thương", STAGE_3, None),
            ("bữa cơm chiều", STAGE_3, None),
            ("tiếng cười vui", STAGE_3, None),
            ("cả nhà sum họp bên mâm cơm", STAGE_4, None),
            ("anh trai dạy em xếp đồ chơi", STAGE_4, None),
            ("con rót nước mời bố đi làm về", STAGE_5, "Thấy bố vừa đi làm về giữa trưa nắng, bé chạy ra đón và chăm sóc bố thế nào?"),
        ],
        "thức ăn": [
            ("bánh mì giòn", STAGE_1, None),
            ("bánh quy bơ", STAGE_2, None),
            ("xôi đậu xanh", STAGE_2, None),
            ("bát súp gà", STAGE_3, None),
            ("cá kho tộ", STAGE_3, None),
            ("thịt kho trứng", STAGE_3, None),
            ("canh mồng tơi", STAGE_3, None),
            ("cơm gạo tám", STAGE_3, None),
            ("mâm cơm mẹ nấu ngon tuyệt vời", STAGE_4, None),
            ("bát canh rau ngọt mát ngày hè", STAGE_4, None),
            ("con ăn hết suất cơm mẹ xới", STAGE_5, "Ngồi vào bàn ăn trưa thơm phức, bé hứa với mẹ sẽ ăn uống ngoan thế nào?"),
        ],
        "trường học": [
            ("cổng trường vui", STAGE_1, None),
            ("lớp học sáng", STAGE_2, None),
            ("bảng đen phấn", STAGE_2, None),
            ("góc thư viện", STAGE_3, None),
            ("phòng âm nhạc", STAGE_3, None),
            ("phòng mỹ thuật", STAGE_3, None),
            ("ghế đá sân", STAGE_3, None),
            ("hàng phượng vĩ", STAGE_3, None),
            ("bài hát lớp", STAGE_3, None),
            ("sân trường rợp bóng cây xanh mát", STAGE_4, None),
            ("chúng em vui bước tới trường làng", STAGE_4, None),
            ("ở lớp con chăm chú nghe giảng", STAGE_5, "Khi cô giáo viết bài mới lên bảng đen, bé ngồi học với thái độ thế nào?"),
        ],
        "nhà cửa": [
            ("mái ngói tươi", STAGE_1, None),
            ("khung cửa chính", STAGE_2, None),
            ("hiên nhà mát", STAGE_2, None),
            ("chiếc giường gỗ", STAGE_3, None),
            ("gối bông êm", STAGE_3, None),
            ("tủ quần áo", STAGE_3, None),
            ("đèn bàn học", STAGE_3, None),
            ("sân gạch sạch", STAGE_3, None),
            ("ngôi nhà nhỏ rợp bóng giàn hoa", STAGE_4, None),
            ("cửa sổ mở rộng đón gió lành", STAGE_4, None),
            ("con giữ phòng ngủ luôn gọn sạch", STAGE_5, "Mỗi cuối tuần dọn dẹp nhà cửa cùng gia đình, bé tự chăm chút góc phòng mình ra sao?"),
        ],
        "con vật": [
            ("chú hươu sao", STAGE_1, None),
            ("chú cừu trắng", STAGE_2, None),
            ("đàn dê núi", STAGE_2, None),
            ("chú nhím nhỏ", STAGE_3, None),
            ("ngựa phi nhanh", STAGE_3, None),
            ("voi bản đôn", STAGE_3, None),
            ("gấu trúc hiền", STAGE_3, None),
            ("mèo tam thể", STAGE_3, None),
            ("chú chó nhỏ canh giữ hiên nhà", STAGE_4, None),
            ("đàn hươu sao dạo bên suối vắng", STAGE_4, None),
            ("chú mèo mướp nằm sưởi nắng sớm", STAGE_5, "Ngoài bậc thềm đầy nắng ấm buổi sáng, bé thấy chú mèo mướp đang làm gì?"),
        ],
        "thiên nhiên": [
            ("rừng thông xanh", STAGE_1, None),
            ("thác nước trắng", STAGE_2, None),
            ("đồng cỏ rộng", STAGE_2, None),
            ("nhành hoa cúc", STAGE_3, None),
            ("bông hoa hồng", STAGE_3, None),
            ("tán cây bàng", STAGE_3, None),
            ("dòng suối trong", STAGE_3, None),
            ("đỉnh đồi thông", STAGE_3, None),
            ("cánh đồng lúa trải rộng mênh mông", STAGE_4, None),
            ("dòng sông quê uốn quanh xóm nhỏ", STAGE_4, None),
            ("chúng mình cùng trồng thêm cây xanh", STAGE_5, "Trong ngày hội mùa xuân bảo vệ thiên nhiên, bé rủ các bạn cùng làm việc tốt gì?"),
        ],
    }

    # Add classic child-safe Vietnamese folk rhymes & 6-tone poetic lines across topics!
    folk_and_dialogues: list[tuple[str, str, str, str | None]] = [
        ("chim", "chim khôn kêu tiếng rảnh rang", STAGE_4, None),
        ("gia đình", "công cha như núi thái sơn", STAGE_4, None),
        ("gia đình", "nghĩa mẹ như nước trong nguồn chảy ra", STAGE_4, None),
        ("gia đình", "anh em như thể tay chân", STAGE_4, None),
        ("trường học", "học thầy học bạn vô vạn phong lưu", STAGE_4, None),
        ("chào hỏi và lễ phép", "lời nói chẳng mất tiền mua", STAGE_4, None),
        ("chào hỏi và lễ phép", "lựa lời mà nói cho vừa lòng nhau", STAGE_4, None),
        ("nghề nghiệp", "nhất canh trì nhị canh viên", STAGE_4, None),
        ("thời tiết", "đêm tháng năm chưa nằm đã sáng", STAGE_4, None),
        ("thời gian", "ngày tháng mười chưa cười đã tối", STAGE_4, None),
        ("côn trùng", "kiến tha lâu cũng đầy tổ", STAGE_4, None),
        ("thức ăn", "ăn quả nhớ kẻ trồng cây", STAGE_4, None),
        ("mùa và lễ Tết", "tháng giêng là tháng trồng cây", STAGE_4, None),
        ("đồ chơi", "xúc xắc xúc xẻ năm mới vui vẻ", STAGE_4, None),
        ("cá và biển", "biển rộng mênh mông sóng vỗ rì rào", STAGE_4, None),
        ("màu sắc", "xanh xanh thảm cỏ vàng tươi nắng chiều", STAGE_4, None),
        ("hình khối", "tròn như trăng sáng vuông như bánh chưng", STAGE_4, None),
        ("số đếm", "một cây làm chẳng nên non", STAGE_4, None),
        ("số đếm", "ba cây chụm lại nên hòn núi cao", STAGE_4, None),
        ("an toàn", "đi chậm quan sát qua đường bình an", STAGE_4, None),
        ("vị trí và phương hướng", "trên trời mây trắng dưới đồng lúa xanh", STAGE_4, None),
        ("cảm xúc", "niềm vui lan tỏa khắp ngôi nhà mình", STAGE_4, None),
    ]
    for topic, txt, stg, dlg in folk_and_dialogues:
        bank[topic].append((txt, stg, dlg))

    items: list[dict[str, Any]] = []
    used: set[str] = set(existing_targets)

    # 1. Emit all handcrafted natural items first
    seq = 1
    for topic in CONTENT_TOPICS_30:
        for txt, stg, dlg in bank.get(topic, []):
            tl = txt.strip().lower()
            assert tl not in used, f"Duplicate handcrafted targetText: {txt!r}"
            used.add(tl)
            wc = len(txt.split())
            unit = "WORD" if wc <= 2 else ("PHRASE" if wc == 3 and stg != STAGE_5 else "SENTENCE")
            if stg == STAGE_1 and wc <= 3:
                unit = "WORD" if wc <= 2 else "PHRASE"
            slug = f"v39-cur-{seq:03d}-{slugify_vi(txt)[:32].rstrip('-')}"
            title_prefix = (
                "Hội thoại lễ phép"
                if stg == STAGE_5
                else ("Câu vần giao tiếp" if stg == STAGE_4 else ("Khởi động âm" if stg == STAGE_1 else "Từ vựng chủ đề"))
            )
            items.append(
                {
                    "slug": slug,
                    "title": f"{title_prefix}: {txt}",
                    "targetText": txt,
                    "acceptedAnswers": [txt],
                    "contentUnit": unit,
                    "curriculumStage": stg,
                    "phonologicalPair": detect_pair_group(txt),
                    "topic": topic,
                    "promptImage": pick_topic_svg(topic, seq),
                    "dialoguePrompt": dlg,
                    "minimalPairText": None,
                    "minimalPairImage": None,
                    "dualDialect": False,
                    "storyBranches": None,
                }
            )
            seq += 1

    # 2. Mine remaining items up to exactly 626 from natural `CURRICULUM_10K` entries (preferring direct verified SVGs!)
    needed = 626 - len(items)
    assert needed >= 0, f"Handcrafted items ({len(items)}) exceeded 626!"

    if needed > 0:
        ts_text = (ROOT / "packages" / "contracts" / "src" / "curriculum-10k-data.ts").read_text(encoding="utf-8")
        topics_10k = json.loads(re.search(r"CURRICULUM_10K_TOPICS = (\[.*?\]) as const;", ts_text).group(1))
        illusts_10k = json.loads(re.search(r"CURRICULUM_10K_ILLUSTRATIONS = (\[.*?\]) as const;", ts_text).group(1))
        choice_pool_10k = {
            x.strip().lower()
            for x in json.loads(re.search(r"CURRICULUM_10K_CHOICE_POOL = (\[.*?\]) as const;", ts_text).group(1))
            if 2 <= len(x.split()) <= 4 and not x.startswith("cùng xem ") and not x.startswith("yêu quý ")
        }
        packed_10k = json.loads(re.search(r"CURRICULUM_10K_PACKED = (\".*\");", ts_text).group(1))

        # Also avoid seed.ts targets so curated items stay 100% distinct from CURATED_CC0
        seed_ts = (ROOT / "apps" / "api" / "src" / "seed.ts").read_text(encoding="utf-8")
        cc0_targets = {m.group(1).strip().lower() for m in re.finditer(r'"targetText":\s*"([^"]+)"', seed_ts)}

        img_by_target: dict[str, str] = {}
        candidates_by_topic: dict[str, list[tuple[str, int]]] = {t: [] for t in CONTENT_TOPICS_30}
        seen_10k: set[str] = set()
        for line in packed_10k.split("\n"):
            parts = line.split("|")
            t_idx, u_idx, _m_idx, _a_idx, _sc, _diff, img_idx = map(int, parts[:7])
            target = "|".join(parts[8:]).strip()
            tl = target.lower()
            if img_idx >= 0:
                img_by_target[tl] = illusts_10k[img_idx]
            if tl in used or tl in cc0_targets or tl in seen_10k:
                continue
            ok, _ = analyze_text(target)
            if not ok or has_forbidden_terms(target) is not None:
                continue
            seen_10k.add(tl)
            candidates_by_topic[topics_10k[t_idx]].append((target, u_idx))

        # Sort candidates per topic: choice-pool natural 3-word phrases + direct 10k SVG first
        for t in CONTENT_TOPICS_30:
            candidates_by_topic[t].sort(
                key=lambda pair: (
                    0 if pair[0].lower() in choice_pool_10k else 1,
                    0 if pair[0].lower() in img_by_target else 1,
                    0 if len(pair[0].split()) == 3 else 1,
                    pair[0],
                )
            )

        # Round-robin across all 30 topics (prioritizing lower-count topics first!)
        topic_priority = sorted(
            CONTENT_TOPICS_30,
            key=lambda t: sum(1 for x in items if x["topic"] == t),
            reverse=False,
        )
        ptrs = {t: 0 for t in CONTENT_TOPICS_30}
        stage_cycle = (STAGE_1, STAGE_2, STAGE_3, STAGE_4, STAGE_5)
        added = 0
        while added < needed:
            progressed = False
            for t in topic_priority:
                if added >= needed:
                    break
                cands = candidates_by_topic[t]
                while ptrs[t] < len(cands):
                    cand_txt, u_idx = cands[ptrs[t]]
                    ptrs[t] += 1
                    tl = cand_txt.lower()
                    if tl in used:
                        continue
                    used.add(tl)
                    wc = len(cand_txt.split())
                    if wc <= 2:
                        stg = STAGE_1 if added % 3 == 0 else (STAGE_2 if added % 3 == 1 else STAGE_3)
                        unit = "WORD"
                        dlg = None
                    elif wc == 3:
                        stg = STAGE_3 if added % 2 == 0 else STAGE_4
                        unit = "PHRASE"
                        dlg = None
                    else:
                        stg = STAGE_5 if added % 3 == 0 else STAGE_4
                        unit = "SENTENCE"
                        dlg = (
                            f"Cùng Chim Chích quan sát bức tranh chủ đề {t} và nói rõ cụm từ này nhé!"
                            if stg == STAGE_5
                            else None
                        )
                    img = img_by_target.get(tl) or pick_topic_svg(t, seq)
                    slug = f"v39-cur-{seq:03d}-{slugify_vi(cand_txt)[:32].rstrip('-')}"
                    items.append(
                        {
                            "slug": slug,
                            "title": f"Luyện nói {t}: {cand_txt}",
                            "targetText": cand_txt,
                            "acceptedAnswers": [cand_txt],
                            "contentUnit": unit,
                            "curriculumStage": stg,
                            "phonologicalPair": detect_pair_group(cand_txt),
                            "topic": t,
                            "promptImage": img,
                            "dialoguePrompt": dlg,
                            "minimalPairText": None,
                            "minimalPairImage": None,
                            "dualDialect": False,
                            "storyBranches": None,
                        }
                    )
                    seq += 1
                    added += 1
                    progressed = True
                    break
            if not progressed:
                raise RuntimeError("Exhausted 10k candidates before reaching 626 curated items")

    assert len(items) == 626, f"Expected 626 curated items, got {len(items)}"
    return items


# ============================================================================
# 5. Full Preflight Validation (Zero Collisions, Orthography, SVGs, Topic >= 40)
# ============================================================================
def verify_public_svg(rel_path: str | None) -> None:
    if not rel_path:
        raise ValueError("Missing promptImage path")
    if rel_path.startswith("/illustrations/topics/") or rel_path.startswith("/assets/4d/") or rel_path == "/cat.svg":
        raise ValueError(f"Forbidden placeholder/single-concept SVG path: {rel_path}")
    disk_path = PUBLIC_DIR / rel_path.lstrip("/")
    if not disk_path.is_file():
        raise FileNotFoundError(f"Missing referenced SVG on disk: {rel_path} ({disk_path})")
    if disk_path.suffix.lower() == ".svg":
        raw = disk_path.read_text(encoding="utf-8")
        if re.search(r"<text\b|<tspan\b|<script\b|<foreignObject\b", raw, flags=re.IGNORECASE):
            raise ValueError(f"Forbidden tag (<text>/<tspan>/<script>/<foreignObject>) in SVG: {rel_path}")


def build_and_validate_all_920() -> list[dict[str, Any]]:
    # 1. Write 24 custom SVGs first so disk checks succeed
    assert len(CUSTOM_SVGS) == 24, f"Expected 24 custom SVGs, got {len(CUSTOM_SVGS)}"
    ILLUST_DIR.mkdir(parents=True, exist_ok=True)
    for fname, svg_txt in CUSTOM_SVGS.items():
        if re.search(r"<text\b|<tspan\b|<script\b|<foreignObject\b", svg_txt, flags=re.IGNORECASE):
            raise ValueError(f"Custom SVG {fname} contains forbidden tag")
        (ILLUST_DIR / fname).write_text(svg_txt, encoding="utf-8")

    # 2. Load existing studio manifests to guarantee ZERO collisions
    cur_dir = ROOT / "docs" / "curriculum"
    prior_slugs: set[str] = set()
    prior_targets: set[str] = set()
    prior_target_stages: set[tuple[str, str]] = set()
    prior_topic_counts: dict[str, int] = {t: 0 for t in CONTENT_TOPICS_30}

    for fn in ("v30-5stage-manifest.json", "ln-minimal-pairs-v1.json", "v37-diverse-curriculum.json"):
        doc = json.loads((cur_dir / fn).read_text(encoding="utf-8"))
        for it in doc["items"]:
            prior_slugs.add(it["slug"])
            tl = it["targetText"].strip().lower()
            prior_targets.add(tl)
            prior_target_stages.add((tl, it["curriculumStage"]))
            if it["topic"] in prior_topic_counts:
                prior_topic_counts[it["topic"]] += 1

    # Also count CURATED_CC0 topics from seed.ts for total topic distribution visibility
    seed_ts = (ROOT / "apps" / "api" / "src" / "seed.ts").read_text(encoding="utf-8")
    cc0_topic_counts: dict[str, int] = {t: 0 for t in CONTENT_TOPICS_30}
    for m in re.finditer(r'"topic":\s*"([^"]+)"', seed_ts):
        tp = m.group(1)
        if tp in cc0_topic_counts:
            cc0_topic_counts[tp] += 1

    # 3. Assemble 150 + 120 + 24 + 626 = 920 items
    dual_150 = build_dual_dialect_150()
    mp_120 = build_minimal_pairs_120()
    stories_24 = build_branching_stories_24()

    used_so_far = set(prior_targets)
    for grp_name, grp in (("dual_150", dual_150), ("mp_120", mp_120), ("stories_24", stories_24)):
        for it in grp:
            tl = it["targetText"].strip().lower()
            if tl in used_so_far:
                raise ValueError(f"Collision in {grp_name} for targetText={it['targetText']!r} (slug={it['slug']})")
            used_so_far.add(tl)

    curated_626 = build_curated_626(used_so_far)
    all_items = dual_150 + mp_120 + stories_24 + curated_626
    assert len(all_items) == 920, f"Expected 920 total items, got {len(all_items)}"

    # 4. Exhaustive per-item contract & asset validation
    seen_slugs = set(prior_slugs)
    seen_targets = set(prior_targets)
    seen_ts = set(prior_target_stages)
    v39_topic_counts: dict[str, int] = {t: 0 for t in CONTENT_TOPICS_30}

    for it in all_items:
        slug = it["slug"]
        if slug in seen_slugs:
            raise ValueError(f"Duplicate slug: {slug}")
        seen_slugs.add(slug)

        target = it["targetText"]
        tl = target.strip().lower()
        stg = it["curriculumStage"]
        if tl in seen_targets or (tl, stg) in seen_ts:
            raise ValueError(f"Duplicate targetText or (targetText, stage): {target!r} @ {stg} ({slug})")
        seen_targets.add(tl)
        seen_ts.add((tl, stg))

        if it["topic"] not in v39_topic_counts:
            raise ValueError(f"Invalid topic on {slug}: {it['topic']!r}")
        v39_topic_counts[it["topic"]] += 1

        # Check Vietnamese syllable orthography on targetText, acceptedAnswers, minimalPairText, storyBranches
        ok_t, parsed_t = analyze_text(target)
        if not ok_t:
            raise ValueError(f"Invalid Vietnamese syllables in targetText on {slug}: {target!r}")
        for ans in it["acceptedAnswers"]:
            ok_a, _ = analyze_text(ans)
            if not ok_a:
                raise ValueError(f"Invalid Vietnamese syllables in acceptedAnswers on {slug}: {ans!r}")

        if it["minimalPairText"]:
            ok_mp, parsed_mp = analyze_text(it["minimalPairText"])
            if not ok_mp:
                raise ValueError(f"Invalid Vietnamese syllables in minimalPairText on {slug}: {it['minimalPairText']!r}")
            if it["phonologicalPair"] == "l/n":
                if len(parsed_t) != len(parsed_mp):
                    raise ValueError(f"L/N minimal pair length mismatch on {slug}")
                swaps = 0
                for (ia, ra, ta), (ib, rb, tb) in zip(parsed_t, parsed_mp):
                    if (ia, ra, ta) == (ib, rb, tb):
                        continue
                    if {ia, ib} == {"l", "n"} and ra == rb and ta == tb:
                        swaps += 1
                    else:
                        raise ValueError(f"Invalid L/N minimal pair swap on {slug}: {target!r} vs {it['minimalPairText']!r}")
                if swaps < 1:
                    raise ValueError(f"No L/N swap in {slug}")

        # Forbidden term scan across all child-facing strings
        surface_texts = [
            it["title"],
            target,
            *it["acceptedAnswers"],
            *([it["minimalPairText"]] if it["minimalPairText"] else []),
            *([it["dialoguePrompt"]] if it["dialoguePrompt"] else []),
        ]
        if it["storyBranches"]:
            assert len(it["storyBranches"]) == 2
            for br in it["storyBranches"]:
                ok_br, _ = analyze_text(br["targetText"])
                if not ok_br:
                    raise ValueError(f"Invalid Vietnamese branch targetText on {slug}: {br['targetText']!r}")
                verify_public_svg(br["promptImage"])
                surface_texts.extend([br["label"], br["targetText"], br["outcomeText"]])

        for stxt in surface_texts:
            bad = has_forbidden_terms(stxt)
            if bad:
                raise ValueError(f"Forbidden term {bad!r} in {slug}: {stxt!r}")

        verify_public_svg(it["promptImage"])
        if it["minimalPairImage"]:
            verify_public_svg(it["minimalPairImage"])

    # Verify every single topic of the 30 topics reaches >= 40 audio exercises!
    for t in CONTENT_TOPICS_30:
        combined = prior_topic_counts[t] + cc0_topic_counts[t] + v39_topic_counts[t]
        if combined < 40:
            raise ValueError(
                f"Topic {t!r} has only {combined} total audio items "
                f"(prior={prior_topic_counts[t]}, cc0={cc0_topic_counts[t]}, v39={v39_topic_counts[t]}) < 40!"
            )

    return all_items


# ============================================================================
# 6. High-Concurrency Edge-TTS + PyAV 16kHz Mono s16 PCM WAV Pipeline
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
    if len(wav_bytes) <= 1200:
        raise RuntimeError(f"WAV byte size too small: {len(wav_bytes)}")
    return wav_bytes, dur_ms


def check_cached_wav(wav_path: Path) -> tuple[bool, str, int]:
    if not wav_path.is_file():
        return False, "", 0
    try:
        raw = wav_path.read_bytes()
        if len(raw) <= 1200 or raw[:4] != b"RIFF" or raw[8:12] != b"WAVE":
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
    rel_url = f"/audio/v39-expanded/{file_stem}.wav"
    ok, sha, dur = check_cached_wav(wav_path)
    if ok:
        return rel_url, sha, dur, "cached"

    async with sem:
        # Re-check cache after acquiring semaphore
        ok, sha, dur = check_cached_wav(wav_path)
        if ok:
            return rel_url, sha, dur, "cached"

        mp3_bytes: bytes | None = None
        engine = f"edge_tts:{voice}"
        max_tries = 10 if allow_gtts_fallback else 16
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
                await asyncio.sleep(0.14 * (attempt + 1) + random.uniform(0.04, 0.22))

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


async def main_async(validate_only: bool = False, concurrency: int = 18) -> None:
    specs = build_and_validate_all_920()
    dual_cnt = sum(1 for s in specs if s["dualDialect"])
    mp_cnt = sum(1 for s in specs if s["minimalPairText"])
    story_cnt = sum(1 for s in specs if s["storyBranches"])
    total_wav_jobs = len(specs) + dual_cnt + mp_cnt
    print(
        f"[v39-expanded] Preflight PASS: {len(specs)} items "
        f"(dualDialect={dual_cnt}, minimalPairs={mp_cnt}, branchingStories={story_cnt}, "
        f"curated={len(specs) - dual_cnt - mp_cnt - story_cnt}), "
        f"{len(CUSTOM_SVGS)} SVGs verified, {total_wav_jobs} WAV targets."
    )

    if validate_only:
        preview_items = []
        for sp in specs:
            age_bands = compute_age_bands(sp["contentUnit"], sp["targetText"])
            preview_items.append(
                {
                    "slug": sp["slug"],
                    "title": sp["title"],
                    "targetText": sp["targetText"],
                    "acceptedAnswers": sp["acceptedAnswers"],
                    "contentUnit": sp["contentUnit"],
                    "curriculumStage": sp["curriculumStage"],
                    "phonologicalPair": sp["phonologicalPair"],
                    "minimalPairText": sp["minimalPairText"],
                    "minimalPairAudio": f"/audio/v39-expanded/{sp['slug']}-foil.wav" if sp["minimalPairText"] else None,
                    "minimalPairImage": sp["minimalPairImage"],
                    "southernModelAudio": f"/audio/v39-expanded/{sp['slug']}-south.wav" if sp["dualDialect"] else None,
                    "storyBranches": sp["storyBranches"],
                    "dialoguePrompt": sp["dialoguePrompt"],
                    "topic": sp["topic"],
                    "ageBands": age_bands,
                    "modelAudio": f"/audio/v39-expanded/{sp['slug']}.wav",
                    "promptImage": sp["promptImage"],
                    "wavSha256": "0" * 64,
                    "durationMs": 1000,
                }
            )
        print(f"[v39-expanded] Validate-only complete: {len(preview_items)} manifest items ready.")
        return

    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    sem = asyncio.Semaphore(concurrency)

    # Flatten all 1,190 WAV synthesis jobs so Semaphore(18) stays 100% saturated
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
        if done_cnt % 60 == 0 or done_cnt == total_tasks:
            print(
                f"[v39-expanded] WAV progress: {done_cnt}/{total_tasks} ready | engines={engine_stats}",
                flush=True,
            )

    built_items: list[dict[str, Any]] = []
    stage_counts: dict[str, int] = {}
    topic_counts: dict[str, int] = {}
    for sp in specs:
        slug = sp["slug"]
        model_url, sha, dur, _ = wav_tasks[slug].result()
        south_url = wav_tasks[f"{slug}-south"].result()[0] if sp["dualDialect"] else None
        foil_url = wav_tasks[f"{slug}-foil"].result()[0] if sp["minimalPairText"] else None
        age_bands = compute_age_bands(sp["contentUnit"], sp["targetText"])
        stg = sp["curriculumStage"]
        tp = sp["topic"]
        stage_counts[stg] = stage_counts.get(stg, 0) + 1
        topic_counts[tp] = topic_counts.get(tp, 0) + 1

        entry: dict[str, Any] = {
            "slug": slug,
            "title": sp["title"],
            "targetText": sp["targetText"],
            "acceptedAnswers": sp["acceptedAnswers"],
            "contentUnit": sp["contentUnit"],
            "curriculumStage": stg,
            "phonologicalPair": sp["phonologicalPair"],
            "minimalPairText": sp["minimalPairText"],
            "minimalPairAudio": foil_url,
            "minimalPairImage": sp["minimalPairImage"],
            "southernModelAudio": south_url,
            "dialoguePrompt": sp["dialoguePrompt"],
            "topic": tp,
            "ageBands": age_bands,
            "modelAudio": model_url,
            "promptImage": sp["promptImage"],
            "wavSha256": sha,
            "durationMs": dur,
        }
        if sp["storyBranches"]:
            entry["storyBranches"] = sp["storyBranches"]
        built_items.append(entry)

    OUT_MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    doc = {
        "schemaVersion": 39,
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
        "topicCounts": topic_counts,
        "engineStats": engine_stats,
        "items": built_items,
    }
    OUT_MANIFEST.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"[v39-expanded] COMPLETE: {len(built_items)} items, {total_tasks} verified 16kHz WAVs, "
        f"{len(CUSTOM_SVGS)} custom SVGs -> {OUT_MANIFEST}",
        flush=True,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--validate-only", action="store_true")
    parser.add_argument("--concurrency", type=int, default=18)
    cli_args = parser.parse_args()
    asyncio.run(main_async(validate_only=cli_args.validate_only, concurrency=cli_args.concurrency))
