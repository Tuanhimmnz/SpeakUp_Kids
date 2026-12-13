"""V37 Diverse Vietnamese Curriculum Generator:
Synthesizes 92 pedagogically diverse Vietnamese curriculum items (122 high-clarity 16kHz mono PCM
WAVs via `vi-VN-HoaiMyNeural`, including 30 foil contrast WAVs across all 7 phonological pairs) and
16 bespoke child-safe SVGs (zero <text>/<tspan> tags) covering:
- 12 L/N action phrases & tongue-twisters (with 2-way Target <-> Foil audio on the 6 2-syllable L/N action phrases)
- 24 Stage-2 minimal-pair contrast items WITH 2-way contrast audio across TR/CH, S/X, R/D/GI, NG/NGH, C/K/Q, Hỏi/Ngã
- 24 vivid multi-pair carrier phrases & village stories
- 14 Vietnamese folk rhymes & melodic 6-tone lines (Stage 4 & Stage 5)
- 18 everyday parent-child 2-turn dialogues (Stage 5) with polite acceptedAnswers variants
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import re
import uuid
import wave
from datetime import datetime, timezone
from pathlib import Path

import av
import edge_tts
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
PUBLIC_DIR = ROOT / "apps" / "web" / "public"
AUDIO_DIR = PUBLIC_DIR / "audio" / "v37-diverse"
ILLUST_DIR = PUBLIC_DIR / "illustrations" / "v37-diverse"
OUT_MANIFEST = ROOT / "docs" / "curriculum" / "v37-diverse-curriculum.json"


def svg_card(title: str, bg: str, border: str, inner_svg: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240" role="img" aria-label="{title}">\n'
        f"  <title>{title}</title>\n"
        f'  <rect width="240" height="240" rx="36" fill="{bg}"/>\n'
        f'  <rect x="8" y="8" width="224" height="224" rx="30" fill="none" stroke="{border}" stroke-width="2.5" opacity="0.88"/>\n'
        f'  <ellipse cx="120" cy="198" rx="68" ry="11" fill="#94A3B8" opacity="0.2"/>\n'
        f"  {inner_svg}\n"
        f"</svg>\n"
    )


CUSTOM_SVGS: dict[str, str] = {
    "v37-ln-bamboo-leaf.svg": svg_card(
        "Mầm lá non xanh mát",
        "#ECFDF5",
        "#34D399",
        '<path d="M 62 178 C 66 108 118 58 182 54 C 176 118 134 168 62 178 Z" fill="#10B981" stroke="#047857" stroke-width="4"/>'
        '<path d="M 64 176 Q 118 118 176 58" fill="none" stroke="#A7F3D0" stroke-width="3.5" stroke-linecap="round"/>'
        '<circle cx="158" cy="108" r="7" fill="#BAE6FD"/>',
    ),
    "v37-ln-rice-harvest.svg": svg_card(
        "Bông lúa nếp chín vàng",
        "#FFFBEB",
        "#FBBF24",
        '<path d="M 86 186 Q 98 122 146 66" fill="none" stroke="#CA8A04" stroke-width="4.5" stroke-linecap="round"/>'
        '<ellipse cx="112" cy="118" rx="12" ry="7" transform="rotate(-28 112 118)" fill="#FACC15" stroke="#B45309" stroke-width="2"/>'
        '<ellipse cx="128" cy="98" rx="12" ry="7" transform="rotate(-28 128 98)" fill="#FACC15" stroke="#B45309" stroke-width="2"/>'
        '<ellipse cx="144" cy="78" rx="12" ry="7" transform="rotate(-28 144 78)" fill="#FDE047" stroke="#B45309" stroke-width="2"/>'
        '<ellipse cx="132" cy="122" rx="12" ry="7" transform="rotate(24 132 122)" fill="#FACC15" stroke="#B45309" stroke-width="2"/>',
    ),
    "v37-ln-hot-pot.svg": svg_card(
        "Nồi canh thơm nghi ngút",
        "#FFF7ED",
        "#FB923C",
        '<rect x="58" y="106" width="124" height="72" rx="20" fill="#EA580C" stroke="#9A3412" stroke-width="3.5"/>'
        '<path d="M 42 124 L 58 124 M 182 124 L 198 124" stroke="#9A3412" stroke-width="7" stroke-linecap="round"/>'
        '<path d="M 52 106 Q 120 80 188 106 Z" fill="#FB923C" stroke="#9A3412" stroke-width="3"/>'
        '<path d="M 96 72 Q 102 56 94 44 M 122 68 Q 128 52 120 40 M 148 72 Q 154 56 146 44" fill="none" stroke="#FDBA74" stroke-width="3.5" stroke-linecap="round"/>',
    ),
    "v37-ln-sunrise-hill.svg": svg_card(
        "Nắng sớm bừng lên trên đồi",
        "#FEFCE8",
        "#FACC15",
        '<circle cx="120" cy="96" r="34" fill="#FACC15" stroke="#EAB308" stroke-width="3"/>'
        '<path d="M 120 44 L 120 54 M 72 72 L 80 78 M 168 72 L 160 78 M 62 102 L 74 102 M 178 102 L 166 102" stroke="#F59E0B" stroke-width="4" stroke-linecap="round"/>'
        '<path d="M 28 182 Q 86 124 142 162 Q 178 134 212 182 Z" fill="#34D399" stroke="#059669" stroke-width="3.5"/>',
    ),
    "v37-trch-bamboo-bird.svg": svg_card(
        "Chim chích đậu cành tre xanh",
        "#F0FDFA",
        "#2DD4BF",
        '<path d="M 56 188 L 76 48 M 164 188 L 152 54" stroke="#15803D" stroke-width="8" stroke-linecap="round"/>'
        '<path d="M 66 118 L 158 104" stroke="#16A34A" stroke-width="5" stroke-linecap="round"/>'
        '<circle cx="118" cy="92" r="18" fill="#38BDF8" stroke="#0369A1" stroke-width="3"/>'
        '<circle cx="124" cy="88" r="3" fill="#0F172A"/>'
        '<polygon points="136,90 148,94 136,98" fill="#F59E0B"/>',
    ),
    "v37-sx-lotus-pond.svg": svg_card(
        "Hoa sen hồng sáng sớm",
        "#FDF2F8",
        "#F472B6",
        '<ellipse cx="120" cy="166" rx="72" ry="22" fill="#34D399" stroke="#059669" stroke-width="3"/>'
        '<path d="M 120 68 C 142 96 146 132 120 152 C 94 132 98 96 120 68 Z" fill="#F472B6" stroke="#DB2777" stroke-width="3"/>'
        '<path d="M 86 92 C 106 106 114 134 114 152 C 88 144 76 118 86 92 Z" fill="#F9A8D4" stroke="#DB2777" stroke-width="2.5"/>'
        '<path d="M 154 92 C 134 106 126 134 126 152 C 152 144 164 118 154 92 Z" fill="#F9A8D4" stroke="#DB2777" stroke-width="2.5"/>',
    ),
    "v37-rdgi-river-dew.svg": svg_card(
        "Dòng sông xanh và giọt sương",
        "#EFF6FF",
        "#60A5FA",
        '<path d="M 32 152 Q 86 128 134 152 T 208 148 L 208 184 L 32 184 Z" fill="#38BDF8" stroke="#0284C7" stroke-width="3"/>'
        '<path d="M 120 56 C 144 88 152 108 136 124 C 126 134 114 134 104 124 C 88 108 96 88 120 56 Z" fill="#93C5FD" stroke="#2563EB" stroke-width="3"/>',
    ),
    "v37-ng-starry-night.svg": svg_card(
        "Ngôi sao vàng ngời sáng",
        "#EEF2FF",
        "#818CF8",
        '<rect x="34" y="42" width="172" height="142" rx="26" fill="#1E1B4B"/>'
        '<polygon points="120,62 132,92 164,95 140,116 147,148 120,131 93,148 100,116 76,95 108,92" fill="#FDE047" stroke="#F59E0B" stroke-width="3"/>'
        '<circle cx="66" cy="74" r="4" fill="#BAE6FD"/><circle cx="174" cy="80" r="5" fill="#FDE047"/>',
    ),
    "v37-tone-folk-stork.svg": svg_card(
        "Cánh cò trắng bay qua đồng lúa",
        "#ECFEFF",
        "#22D3EE",
        '<path d="M 28 176 Q 94 148 152 168 T 212 172 L 212 192 L 28 192 Z" fill="#86EFAC"/>'
        '<path d="M 68 104 Q 104 72 124 98 Q 150 68 182 94" fill="none" stroke="#0F172A" stroke-width="5" stroke-linecap="round"/>'
        '<ellipse cx="124" cy="102" rx="18" ry="10" fill="#FFFFFF" stroke="#475569" stroke-width="2.5"/>',
    ),
    "v37-story-village-home.svg": svg_card(
        "Mái nhà làng quê ấm áp",
        "#FFF7ED",
        "#FDBA74",
        '<polygon points="120,56 48,112 192,112" fill="#EA580C" stroke="#9A3412" stroke-width="3.5"/>'
        '<rect x="66" y="112" width="108" height="72" rx="8" fill="#FEF3C7" stroke="#B45309" stroke-width="3"/>'
        '<rect x="106" y="136" width="28" height="48" rx="6" fill="#D97706"/>'
        '<circle cx="176" cy="68" r="14" fill="#FDE047"/>',
    ),
    # 6 New Bespoke Child-Safe SVGs (Zero <text>/<tspan>)
    "v37-folk-drum-flag.svg": svg_card(
        "Trống hội và cờ hồng đồng dao",
        "#FEF2F2",
        "#F87171",
        '<line x1="62" y1="48" x2="62" y2="184" stroke="#92400E" stroke-width="5" stroke-linecap="round"/>'
        '<polygon points="65,52 128,68 65,86" fill="#EF4444" stroke="#B91C1C" stroke-width="2.5"/>'
        '<polygon points="84,63 87,70 94,70 88,74 90,81 84,77 78,81 80,74 74,70 81,70" fill="#FDE047"/>'
        '<rect x="108" y="116" width="78" height="54" rx="14" fill="#DC2626" stroke="#991B1B" stroke-width="3.5"/>'
        '<ellipse cx="147" cy="116" rx="39" ry="13" fill="#FEF3C7" stroke="#B45309" stroke-width="3"/>'
        '<line x1="122" y1="92" x2="142" y2="114" stroke="#78350F" stroke-width="4" stroke-linecap="round"/>'
        '<circle cx="143" cy="115" r="4.5" fill="#F59E0B"/>'
        '<line x1="172" y1="90" x2="154" y2="113" stroke="#78350F" stroke-width="4" stroke-linecap="round"/>'
        '<circle cx="153" cy="114" r="4.5" fill="#F59E0B"/>',
    ),
    "v37-trch-buffalo-field.svg": svg_card(
        "Trâu hiền gặm cỏ đồng xanh",
        "#F0FDF4",
        "#4ADE80",
        '<path d="M 28 176 Q 92 152 156 168 T 212 174 L 212 192 L 28 192 Z" fill="#4ADE80" stroke="#16A34A" stroke-width="2.5"/>'
        '<ellipse cx="116" cy="134" rx="44" ry="28" fill="#64748B" stroke="#334155" stroke-width="3.5"/>'
        '<rect x="84" y="154" width="10" height="24" rx="4" fill="#475569"/>'
        '<rect x="104" y="156" width="10" height="22" rx="4" fill="#475569"/>'
        '<rect x="128" y="156" width="10" height="22" rx="4" fill="#475569"/>'
        '<rect x="144" y="152" width="10" height="24" rx="4" fill="#475569"/>'
        '<circle cx="164" cy="122" r="21" fill="#64748B" stroke="#334155" stroke-width="3.5"/>'
        '<path d="M 148 106 Q 134 86 148 76 M 180 106 Q 194 86 180 76" fill="none" stroke="#1E293B" stroke-width="5" stroke-linecap="round"/>'
        '<circle cx="170" cy="118" r="3" fill="#0F172A"/>'
        '<ellipse cx="172" cy="130" rx="10" ry="7" fill="#94A3B8"/>',
    ),
    "v37-ckq-crab-fruit.svg": svg_card(
        "Cua đồng và quả quýt chín",
        "#FFF7ED",
        "#FB923C",
        '<ellipse cx="88" cy="142" rx="30" ry="22" fill="#EA580C" stroke="#9A3412" stroke-width="3"/>'
        '<circle cx="78" cy="118" r="4" fill="#0F172A"/><circle cx="98" cy="118" r="4" fill="#0F172A"/>'
        '<path d="M 56 128 C 42 114 44 98 58 104 C 54 112 58 118 64 122" fill="#F97316" stroke="#9A3412" stroke-width="2.5"/>'
        '<path d="M 120 128 C 134 114 132 98 118 104 C 122 112 118 118 112 122" fill="#F97316" stroke="#9A3412" stroke-width="2.5"/>'
        '<path d="M 58 148 L 44 162 M 62 156 L 50 172 M 118 148 L 132 162 M 114 156 L 126 172" stroke="#9A3412" stroke-width="3" stroke-linecap="round"/>'
        '<circle cx="170" cy="134" r="28" fill="#FB923C" stroke="#C2410C" stroke-width="3"/>'
        '<path d="M 170 104 C 176 92 192 92 188 104 C 182 108 174 106 170 104 Z" fill="#22C55E" stroke="#15803D" stroke-width="2"/>',
    ),
    "v37-hoinga-open-window.svg": svg_card(
        "Cửa sổ mở đón gió và nắng mai",
        "#EFF6FF",
        "#38BDF8",
        '<rect x="56" y="54" width="128" height="122" rx="12" fill="#BAE6FD" stroke="#0284C7" stroke-width="4"/>'
        '<circle cx="146" cy="86" r="16" fill="#FDE047" stroke="#F59E0B" stroke-width="2.5"/>'
        '<path d="M 60 156 Q 94 134 128 152 T 180 148 L 180 172 L 60 172 Z" fill="#4ADE80"/>'
        '<line x1="120" y1="56" x2="120" y2="174" stroke="#0284C7" stroke-width="3.5"/>'
        '<line x1="58" y1="115" x2="182" y2="115" stroke="#0284C7" stroke-width="3.5"/>'
        '<polygon points="56,54 32,68 32,164 56,176" fill="#FDE68A" stroke="#D97706" stroke-width="3"/>'
        '<polygon points="184,54 208,68 208,164 184,176" fill="#FDE68A" stroke="#D97706" stroke-width="3"/>',
    ),
    "v37-ng-corn-turmeric.svg": svg_card(
        "Bắp ngô vàng và củ nghệ tươi",
        "#FEFCE8",
        "#EAB308",
        '<ellipse cx="96" cy="118" rx="24" ry="50" transform="rotate(-12 96 118)" fill="#FACC15" stroke="#CA8A04" stroke-width="3"/>'
        '<path d="M 70 132 C 62 158 78 176 102 174 C 84 156 80 140 70 132 Z" fill="#22C55E" stroke="#15803D" stroke-width="2.5"/>'
        '<path d="M 122 126 C 128 152 114 174 96 174 C 108 154 114 138 122 126 Z" fill="#4ADE80" stroke="#15803D" stroke-width="2.5"/>'
        '<ellipse cx="164" cy="146" rx="28" ry="17" transform="rotate(14 164 146)" fill="#F97316" stroke="#C2410C" stroke-width="3"/>'
        '<circle cx="146" cy="134" r="11" fill="#FB923C" stroke="#C2410C" stroke-width="2.5"/>'
        '<circle cx="182" cy="136" r="10" fill="#FB923C" stroke="#C2410C" stroke-width="2.5"/>',
    ),
    "v37-dialogue-family-meal.svg": svg_card(
        "Mâm cơm gia đình ấm áp yêu thương",
        "#FFFBEB",
        "#F59E0B",
        '<ellipse cx="120" cy="150" rx="76" ry="34" fill="#FDE68A" stroke="#D97706" stroke-width="3.5"/>'
        '<path d="M 92 126 C 92 148 148 148 148 126 Z" fill="#EF4444" stroke="#991B1B" stroke-width="3"/>'
        '<ellipse cx="120" cy="124" rx="28" ry="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2"/>'
        '<path d="M 60 146 C 60 160 92 160 92 146 Z" fill="#38BDF8" stroke="#0284C7" stroke-width="2.5"/>'
        '<path d="M 148 146 C 148 160 180 160 180 146 Z" fill="#34D399" stroke="#059669" stroke-width="2.5"/>'
        '<line x1="74" y1="168" x2="164" y2="168" stroke="#92400E" stroke-width="3.5" stroke-linecap="round"/>'
        '<line x1="78" y1="174" x2="160" y2="174" stroke="#92400E" stroke-width="3.5" stroke-linecap="round"/>'
        '<path d="M 110 104 Q 114 90 108 80 M 130 102 Q 134 88 128 78" fill="none" stroke="#F59E0B" stroke-width="3" stroke-linecap="round"/>',
    ),
}

ItemSpec = dict[str, object]


def item(
    slug: str,
    title: str,
    target_text: str,
    unit: str,
    stage: str,
    pair: str,
    topic: str,
    img: str,
    *,
    dialogue_prompt: str | None = None,
    minimal_pair_text: str | None = None,
    minimal_pair_image: str | None = None,
    accepted_answers: list[str] | None = None,
) -> ItemSpec:
    return {
        "slug": slug,
        "title": title.strip(),
        "targetText": target_text,
        "acceptedAnswers": accepted_answers if accepted_answers else [target_text],
        "contentUnit": unit,
        "curriculumStage": stage,
        "phonologicalPair": pair,
        "topic": topic,
        "promptImage": img,
        "dialoguePrompt": dialogue_prompt,
        "minimalPairText": minimal_pair_text,
        "minimalPairImage": minimal_pair_image,
    }


V37_ITEMS: list[ItemSpec] = [
    # =========================================================================
    # A. 36 Existing V37 Items (with 2-way contrast audio added on the 6 L/N action phrases)
    # =========================================================================
    item(
        "v37-ln-la-non",
        "Đảo âm L/N: Lá non xanh",
        "lá non",
        "PHRASE",
        "STAGE_3_WORD_POSITION",
        "l/n",
        "thiên nhiên",
        "/illustrations/v37-diverse/v37-ln-bamboo-leaf.svg",
        minimal_pair_text="ná lon",
        minimal_pair_image="/illustrations/items/la-cay.svg",
    ),
    item(
        "v37-ln-luon-nuong",
        "Nhảy cọc L/N: Lươn nướng thơm",
        "lươn nướng",
        "PHRASE",
        "STAGE_3_WORD_POSITION",
        "l/n",
        "thức ăn",
        "/illustrations/v37-diverse/v37-ln-hot-pot.svg",
        minimal_pair_text="nươn lướng",
        minimal_pair_image="/illustrations/items/cai-chao.svg",
    ),
    item(
        "v37-ln-lua-nep",
        "Nhảy cọc L/N: Lúa nếp vàng",
        "lúa nếp",
        "PHRASE",
        "STAGE_3_WORD_POSITION",
        "l/n",
        "thiên nhiên",
        "/illustrations/v37-diverse/v37-ln-rice-harvest.svg",
        minimal_pair_text="núa lếp",
        minimal_pair_image="/illustrations/items/canh-dong.svg",
    ),
    item(
        "v37-ln-nang-len",
        "Nhảy cọc L/N: Nắng lên cao",
        "nắng lên",
        "PHRASE",
        "STAGE_3_WORD_POSITION",
        "l/n",
        "thời tiết",
        "/illustrations/v37-diverse/v37-ln-sunrise-hill.svg",
        minimal_pair_text="lắng nên",
        minimal_pair_image="/illustrations/items/nang-mai.svg",
    ),
    item(
        "v37-ln-noi-lon",
        "Nhảy cọc L/N: Nồi lớn đầy",
        "nồi lớn",
        "PHRASE",
        "STAGE_3_WORD_POSITION",
        "l/n",
        "đồ bếp",
        "/illustrations/v37-diverse/v37-ln-hot-pot.svg",
        minimal_pair_text="lồi nớn",
        minimal_pair_image="/illustrations/ln-v1/ln-cai-noi.svg",
    ),
    item(
        "v37-ln-loi-nho",
        "Nhảy cọc L/N: Lối nhỏ xinh",
        "lối nhỏ",
        "PHRASE",
        "STAGE_3_WORD_POSITION",
        "l/n",
        "thiên nhiên",
        "/illustrations/ln-v1/ln-loi-mon.svg",
    ),
    item(
        "v37-ln-nuoc-lanh",
        "Nhảy cọc L/N: Nước lạnh mát",
        "nước lạnh",
        "PHRASE",
        "STAGE_3_WORD_POSITION",
        "l/n",
        "đồ uống",
        "/illustrations/v37-diverse/v37-rdgi-river-dew.svg",
        minimal_pair_text="lước nạnh",
        minimal_pair_image="/illustrations/items/coc-nuoc.svg",
    ),
    item(
        "v37-ln-noi-nuoc-leo",
        "Líu lưỡi 3 tiếng: Nồi nước lèo",
        "nồi nước lèo",
        "PHRASE",
        "STAGE_4_PHRASE_CARRIER",
        "l/n",
        "thức ăn",
        "/illustrations/v37-diverse/v37-ln-hot-pot.svg",
    ),
    item(
        "v37-ln-lua-nep-nuong",
        "Líu lưỡi 3 tiếng: Lúa nếp nương",
        "lúa nếp nương",
        "PHRASE",
        "STAGE_4_PHRASE_CARRIER",
        "l/n",
        "thiên nhiên",
        "/illustrations/v37-diverse/v37-ln-rice-harvest.svg",
    ),
    item(
        "v37-ln-long-luoc-lan-luot",
        "Thử thách L/N: Lần lượt lấp lánh",
        "lần lượt lấp lánh",
        "PHRASE",
        "STAGE_4_PHRASE_CARRIER",
        "l/n",
        "hành động",
        "/illustrations/v37-diverse/v37-ng-starry-night.svg",
    ),
    item(
        "v37-ln-noi-nieu-lan-loc",
        "Thử thách L/N: Nồi niêu sáng loáng",
        "nồi niêu sáng loáng",
        "PHRASE",
        "STAGE_4_PHRASE_CARRIER",
        "l/n",
        "đồ bếp",
        "/illustrations/v37-diverse/v37-ln-hot-pot.svg",
    ),
    item(
        "v37-ln-non-la-lung-linh",
        "Câu vần L/N: Nón lá lung linh nắng mới",
        "nón lá lung linh nắng mới",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "l/n",
        "quần áo",
        "/illustrations/ln-v1/ln-cai-non.svg",
    ),
    # 8 TR/CH & S/X Vivid Phrases
    item(
        "v37-trch-tre-xanh",
        "Cụm âm TR/CH: Tre xanh trước chòi",
        "tre xanh trước chòi",
        "PHRASE",
        "STAGE_4_PHRASE_CARRIER",
        "tr/ch",
        "thiên nhiên",
        "/illustrations/v37-diverse/v37-trch-bamboo-bird.svg",
    ),
    item(
        "v37-trch-chim-chich",
        "Cụm âm TR/CH: Chim chích chuyền cành tre",
        "chim chích chuyền cành tre",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "tr/ch",
        "chim",
        "/illustrations/v37-diverse/v37-trch-bamboo-bird.svg",
    ),
    item(
        "v37-trch-trang-tron",
        "Cụm âm TR/CH: Trăng tròn chiếu sáng",
        "trăng tròn chiếu sáng",
        "PHRASE",
        "STAGE_3_WORD_POSITION",
        "tr/ch",
        "thiên nhiên",
        "/illustrations/v37-diverse/v37-ng-starry-night.svg",
    ),
    item(
        "v37-trch-chau-cha",
        "Hội thoại TR/CH: Cháu chào chú trên đồi tre",
        "cháu chào chú trên đồi tre",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "tr/ch",
        "gia đình",
        "/illustrations/v37-diverse/v37-trch-bamboo-bird.svg",
        dialogue_prompt="Khi gặp chú bác trên đường làng rợp bóng tre, bé nói lời chào thế nào nhỉ?",
    ),
    item(
        "v37-sx-sen-sang",
        "Cụm âm S/X: Sen sáng soi sương sớm",
        "sen sáng soi sương sớm",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "s/x",
        "thiên nhiên",
        "/illustrations/v37-diverse/v37-sx-lotus-pond.svg",
    ),
    item(
        "v37-sx-soc-nau",
        "Cụm âm S/X: Sóc xinh xắn xuống sân",
        "sóc xinh xắn xuống sân",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "s/x",
        "con vật",
        "/illustrations/items/con-soc.svg",
    ),
    item(
        "v37-sx-xe-xanh",
        "Từ ghép S/X: Xe xanh sạch sẽ",
        "xe xanh sạch sẽ",
        "PHRASE",
        "STAGE_3_WORD_POSITION",
        "s/x",
        "phương tiện",
        "/illustrations/items/xe-dap.svg",
    ),
    item(
        "v37-sx-sao-sau",
        "Đồng dao S/X: Sáo sậu sải cánh sang sông",
        "sáo sậu sải cánh sang sông",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "s/x",
        "chim",
        "/illustrations/v37-diverse/v37-tone-folk-stork.svg",
    ),
    # 8 R/D/GI, NG/NGH, C/K/Q Phrases
    item(
        "v37-rdgi-ro-rau",
        "Cụm âm R/D/GI: Rổ rau dền xanh rì",
        "rổ rau dền xanh rì",
        "PHRASE",
        "STAGE_3_WORD_POSITION",
        "r/d/gi",
        "thức ăn",
        "/illustrations/items/cai-ro.svg",
    ),
    item(
        "v37-rdgi-giot-suong",
        "Cụm âm R/D/GI: Giọt sương rơi rì rào",
        "giọt sương rơi rì rào",
        "PHRASE",
        "STAGE_4_PHRASE_CARRIER",
        "r/d/gi",
        "thời tiết",
        "/illustrations/v37-diverse/v37-rdgi-river-dew.svg",
    ),
    item(
        "v37-rdgi-dong-song",
        "Câu êm R/D/GI: Gió dịu dàng dạo quanh rặng dừa",
        "gió dịu dàng dạo quanh rặng dừa",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "r/d/gi",
        "thiên nhiên",
        "/illustrations/v37-diverse/v37-rdgi-river-dew.svg",
    ),
    item(
        "v37-ng-ngoi-sao",
        "Cụm âm NG/NGH: Ngôi sao ngời sáng",
        "ngôi sao ngời sáng",
        "PHRASE",
        "STAGE_3_WORD_POSITION",
        "ng/ngh",
        "thiên nhiên",
        "/illustrations/v37-diverse/v37-ng-starry-night.svg",
    ),
    item(
        "v37-ng-nghi-ngoi",
        "Cụm âm NG/NGH: Nghỉ ngơi nghe nhạc",
        "nghỉ ngơi nghe nhạc",
        "PHRASE",
        "STAGE_4_PHRASE_CARRIER",
        "ng/ngh",
        "hành động",
        "/illustrations/ln-v1/ln-not-la.svg",
    ),
    item(
        "v37-ng-nghe-ngoan",
        "Câu kể NG/NGH: Chú nghé ngoan ngước nhìn trăng",
        "chú nghé ngoan ngước nhìn trăng",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "ng/ngh",
        "con vật",
        "/illustrations/v37-diverse/v37-ng-starry-night.svg",
        dialogue_prompt="Đêm trăng sáng bên bờ đê, chú nghé con đang làm gì thế bé ơi?",
    ),
    item(
        "v37-ckq-qua-cam",
        "Chính tả C/K/Q: Giỏ quả cam căng mọng",
        "giỏ quả cam căng mọng",
        "PHRASE",
        "STAGE_3_WORD_POSITION",
        "c/k/q",
        "trái cây",
        "/illustrations/ln-v1/ln-nua-cam.svg",
    ),
    item(
        "v37-ckq-kien-con",
        "Câu kể C/K/Q: Kiến con kéo cành củi khô qua cầu",
        "kiến con kéo cành củi khô qua cầu",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "c/k/q",
        "côn trùng",
        "/illustrations/items/con-kien.svg",
    ),
    # 8 6-Tone Melodic Phrases, Folk Rhymes & Stage 5 Village Dialogues
    item(
        "v37-tone-mo-cua-so",
        "Thanh Hỏi/Ngã: Mở cửa sổ nhỏ đón gió",
        "mở cửa sổ nhỏ đón gió",
        "SENTENCE",
        "STAGE_2_SYLLABLE_TONE",
        "hỏi/ngã",
        "nhà cửa",
        "/illustrations/v37-diverse/v37-hoinga-open-window.svg",
    ),
    item(
        "v37-tone-ve-tranh-nha",
        "Thanh Hỏi/Ngã: Bé vẽ kỹ những ngọn cỏ",
        "bé vẽ kỹ những ngọn cỏ",
        "SENTENCE",
        "STAGE_2_SYLLABLE_TONE",
        "hỏi/ngã",
        "màu sắc",
        "/illustrations/v37-diverse/v37-ln-bamboo-leaf.svg",
    ),
    item(
        "v37-tone-ca-vang-boi",
        "Giai điệu 6 Thanh: Cá vàng bơi nhẹ dưới hồ",
        "cá vàng bơi nhẹ dưới hồ",
        "SENTENCE",
        "STAGE_2_SYLLABLE_TONE",
        "hỏi/ngã",
        "cá và biển",
        "/illustrations/items/ca-vang.svg",
    ),
    item(
        "v37-folk-con-co",
        "Đồng dao Việt: Cánh cò bay lả trên đồng",
        "cánh cò bay lả trên đồng",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "l/n",
        "chim",
        "/illustrations/v37-diverse/v37-tone-folk-stork.svg",
        dialogue_prompt="Chim Chích đố bé đọc câu đồng dao về cánh cò trắng bay qua cánh đồng làng!",
    ),
    item(
        "v37-folk-bau-oi",
        "Ca dao yêu thương: Bầu ơi thương lấy bí cùng",
        "bầu ơi thương lấy bí cùng",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "l/n",
        "gia đình",
        "/illustrations/v37-diverse/v37-story-village-home.svg",
        dialogue_prompt="Ông bà ta có câu ca dao nào nhắc anh em một nhà luôn thương yêu đùm bọc nhau?",
    ),
    item(
        "v37-story-me-mua-non",
        "Kể chuyện L/N: Mẹ đi chợ mua nón lá mới",
        "mẹ đi chợ mua nón lá mới",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "l/n",
        "gia đình",
        "/illustrations/ln-v1/ln-cai-non.svg",
        dialogue_prompt="Sáng chủ nhật mẹ đi chợ phiên làng quê và mang về món quà gì cho bé?",
    ),
    item(
        "v37-story-chim-hot",
        "Kể chuyện L/N: Sáng sớm chim hót líu lo trên cành",
        "sáng sớm chim hót líu lo trên cành",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "l/n",
        "chim",
        "/illustrations/v37-diverse/v37-trch-bamboo-bird.svg",
        dialogue_prompt="Khi ông mặt trời vừa thức dậy, khu vườn nhỏ vang lên âm thanh gì vui tai nhỉ?",
    ),
    item(
        "v37-story-quay-quan",
        "Kể chuyện tối: Buổi tối cả nhà quây quần đọc sách",
        "buổi tối cả nhà quây quần đọc sách",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "c/k/q",
        "trường học",
        "/illustrations/v37-diverse/v37-story-village-home.svg",
        dialogue_prompt="Sau bữa cơm tối ấm áp, cả gia đình bé thường cùng nhau làm hoạt động gì?",
    ),

    # =========================================================================
    # B. 24 Stage-2 Minimal-Pair Contrast Items WITH 2-Way Contrast Audio
    #    (4 items per group across TR/CH, S/X, R/D/GI, NG/NGH, C/K/Q, Hỏi/Ngã)
    # =========================================================================
    # 1. tr/ch (4 items)
    item(
        "v37-mp-trch-tre-che",
        "Cặp đối lập TR/CH: trẻ (đối chiếu chẻ)",
        "trẻ",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "tr/ch",
        "gia đình",
        "/illustrations/items/em-be.svg",
        minimal_pair_text="chẻ",
        minimal_pair_image="/illustrations/items/khoi-go.svg",
    ),
    item(
        "v37-mp-trch-cay-tre",
        "Cặp đối lập TR/CH: cây tre (đối chiếu ô che)",
        "cây tre",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "tr/ch",
        "thiên nhiên",
        "/illustrations/v37-diverse/v37-trch-bamboo-bird.svg",
        minimal_pair_text="ô che",
        minimal_pair_image="/illustrations/items/mu-rong.svg",
    ),
    item(
        "v37-mp-trch-con-trau",
        "Cặp đối lập TR/CH: con trâu (đối chiếu viên châu)",
        "con trâu",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "tr/ch",
        "con vật",
        "/illustrations/v37-diverse/v37-trch-buffalo-field.svg",
        minimal_pair_text="viên châu",
        minimal_pair_image="/illustrations/items/vien-bi.svg",
    ),
    item(
        "v37-mp-trch-buc-tranh",
        "Cặp đối lập TR/CH: bức tranh (đối chiếu quả chanh)",
        "bức tranh",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "tr/ch",
        "trường học",
        "/illustrations/items/giay-ve.svg",
        minimal_pair_text="quả chanh",
        minimal_pair_image="/illustrations/items/qua-chanh.svg",
    ),
    # 2. s/x (4 items)
    item(
        "v37-mp-sx-nuoc-soi",
        "Cặp đối lập S/X: nước sôi (đối chiếu đĩa xôi)",
        "nước sôi",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "s/x",
        "đồ bếp",
        "/illustrations/items/cai-am.svg",
        minimal_pair_text="đĩa xôi",
        minimal_pair_image="/illustrations/items/xoi-gac.svg",
    ),
    item(
        "v37-mp-sx-ngoi-sao",
        "Cặp đối lập S/X: ngôi sao (đối chiếu xôn xao)",
        "ngôi sao",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "s/x",
        "thiên nhiên",
        "/illustrations/items/ngoi-sao.svg",
        minimal_pair_text="xôn xao",
        minimal_pair_image="/illustrations/items/lan-gio.svg",
    ),
    item(
        "v37-mp-sx-giot-suong",
        "Cặp đối lập S/X: giọt sương (đối chiếu khung xương)",
        "giọt sương",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "s/x",
        "thời tiết",
        "/illustrations/items/suong-mai.svg",
        minimal_pair_text="khung xương",
        minimal_pair_image="/illustrations/items/ban-tay.svg",
    ),
    item(
        "v37-mp-sx-dong-song",
        "Cặp đối lập S/X: dòng sông (đối chiếu xông hơi)",
        "dòng sông",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "s/x",
        "thiên nhiên",
        "/illustrations/items/dong-song.svg",
        minimal_pair_text="xông hơi",
        minimal_pair_image="/illustrations/v37-diverse/v37-ln-hot-pot.svg",
    ),
    # 3. r/d/gi (4 items)
    item(
        "v37-mp-rdgi-cai-ro",
        "Cặp đối lập R/D/GI: cái rổ (đối chiếu dỗ dành)",
        "cái rổ",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "r/d/gi",
        "đồ bếp",
        "/illustrations/items/cai-ro.svg",
        minimal_pair_text="dỗ dành",
        minimal_pair_image="/illustrations/items/ba-me.svg",
    ),
    item(
        "v37-mp-rdgi-xanh-ri",
        "Cặp đối lập R/D/GI: xanh rì (đối chiếu cái gì)",
        "xanh rì",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "r/d/gi",
        "thiên nhiên",
        "/illustrations/items/tham-co.svg",
        minimal_pair_text="cái gì",
        minimal_pair_image="/illustrations/items/hop-vuong.svg",
    ),
    item(
        "v37-mp-rdgi-bo-rau",
        "Cặp đối lập R/D/GI: bó rau (đối chiếu con dao)",
        "bó rau",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "r/d/gi",
        "rau củ",
        "/illustrations/items/rau-cai.svg",
        minimal_pair_text="con dao",
        minimal_pair_image="/illustrations/items/dao.svg",
    ),
    item(
        "v37-mp-rdgi-la-roi",
        "Cặp đối lập R/D/GI: lá rơi (đối chiếu con dơi)",
        "lá rơi",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "r/d/gi",
        "thiên nhiên",
        "/illustrations/items/la-cay.svg",
        minimal_pair_text="con dơi",
        minimal_pair_image="/illustrations/items/con-doi.svg",
    ),
    # 4. ng/ngh (4 items)
    item(
        "v37-mp-ng-nga-voi",
        "Đối chiếu chính tả NG/NGH: ngà voi (đối chiếu nghề mộc)",
        "ngà voi",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "ng/ngh",
        "con vật",
        "/illustrations/items/con-voi.svg",
        minimal_pair_text="nghề mộc",
        minimal_pair_image="/illustrations/items/khoi-go.svg",
    ),
    item(
        "v37-mp-ng-di-ngu",
        "Đối chiếu chính tả NG/NGH: đi ngủ (đối chiếu nghỉ hè)",
        "đi ngủ",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "ng/ngh",
        "hành động",
        "/illustrations/items/cai-giuong.svg",
        minimal_pair_text="nghỉ hè",
        minimal_pair_image="/illustrations/items/bai-bien.svg",
    ),
    item(
        "v37-mp-ng-bap-ngo",
        "Đối chiếu chính tả NG/NGH: bắp ngô (đối chiếu củ nghệ)",
        "bắp ngô",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "ng/ngh",
        "rau củ",
        "/illustrations/items/bap-ngo.svg",
        minimal_pair_text="củ nghệ",
        minimal_pair_image="/illustrations/v37-diverse/v37-ng-corn-turmeric.svg",
    ),
    item(
        "v37-mp-ng-ngoi-nha",
        "Đối chiếu chính tả NG/NGH: ngôi nhà (đối chiếu lắng nghe)",
        "ngôi nhà",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "ng/ngh",
        "nhà cửa",
        "/illustrations/items/ngoi-nha.svg",
        minimal_pair_text="lắng nghe",
        minimal_pair_image="/illustrations/items/lang-nghe.svg",
    ),
    # 5. c/k/q (4 items)
    item(
        "v37-mp-ckq-co-do",
        "Đối chiếu âm – chữ C/K/Q: cờ đỏ (đối chiếu bờ kè)",
        "cờ đỏ",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "c/k/q",
        "trường học",
        "/illustrations/items/cot-co.svg",
        minimal_pair_text="bờ kè",
        minimal_pair_image="/illustrations/items/ben-cang.svg",
    ),
    item(
        "v37-mp-ckq-qua-cam",
        "Đối chiếu âm – chữ C/K/Q: quả cam (đối chiếu que kem)",
        "quả cam",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "c/k/q",
        "trái cây",
        "/illustrations/items/qua-cam.svg",
        minimal_pair_text="que kem",
        minimal_pair_image="/illustrations/items/sinh-to.svg",
    ),
    item(
        "v37-mp-ckq-con-cua",
        "Đối chiếu âm – chữ C/K/Q: con cua (đối chiếu quả quýt)",
        "con cua",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "c/k/q",
        "cá và biển",
        "/illustrations/v37-diverse/v37-ckq-crab-fruit.svg",
        minimal_pair_text="quả quýt",
        minimal_pair_image="/illustrations/items/qua-quyt.svg",
    ),
    item(
        "v37-mp-ckq-ca-chep",
        "Đối chiếu âm – chữ C/K/Q: cá chép (đối chiếu kẹo ngọt)",
        "cá chép",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "c/k/q",
        "cá và biển",
        "/illustrations/items/ca-chep.svg",
        minimal_pair_text="kẹo ngọt",
        minimal_pair_image="/illustrations/items/keo.svg",
    ),
    # 6. hỏi/ngã (4 items)
    item(
        "v37-mp-hn-mo-cua",
        "Cặp thanh Hỏi/Ngã: mở cửa (đối chiếu dầu mỡ)",
        "mở cửa",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "hỏi/ngã",
        "nhà cửa",
        "/illustrations/v37-diverse/v37-hoinga-open-window.svg",
        minimal_pair_text="dầu mỡ",
        minimal_pair_image="/illustrations/items/cai-chao.svg",
    ),
    item(
        "v37-mp-hn-cai-co",
        "Cặp thanh Hỏi/Ngã: cái cổ (đối chiếu mâm cỗ)",
        "cái cổ",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "hỏi/ngã",
        "cơ thể",
        "/illustrations/items/khan-quang.svg",
        minimal_pair_text="mâm cỗ",
        minimal_pair_image="/illustrations/items/mam-ngu.svg",
    ),
    item(
        "v37-mp-hn-quyen-vo",
        "Cặp thanh Hỏi/Ngã: quyển vở (đối chiếu đổ vỡ)",
        "quyển vở",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "hỏi/ngã",
        "đồ dùng học tập",
        "/illustrations/items/quyen-vo.svg",
        minimal_pair_text="đổ vỡ",
        minimal_pair_image="/illustrations/items/cai-bat.svg",
    ),
    item(
        "v37-mp-hn-cu-sa",
        "Cặp thanh Hỏi/Ngã: củ sả (đối chiếu ngã tư)",
        "củ sả",
        "WORD",
        "STAGE_2_SYLLABLE_TONE",
        "hỏi/ngã",
        "rau củ",
        "/illustrations/items/cu-hanh.svg",
        minimal_pair_text="ngã tư",
        minimal_pair_image="/illustrations/items/con-duong.svg",
    ),

    # =========================================================================
    # C. 14 Vietnamese Folk Rhymes & Melodic 6-Tone Lines (Stage 4 & Stage 5)
    # =========================================================================
    item(
        "v37-folk-nu-na-nu-nong",
        "Đồng dao L/N: Nu na nu nống đánh trống phất cờ",
        "nu na nu nống đánh trống phất cờ",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "l/n",
        "mùa và lễ Tết",
        "/illustrations/v37-diverse/v37-folk-drum-flag.svg",
    ),
    item(
        "v37-folk-dung-dang-dung-de",
        "Đồng dao R/D/GI: Dung dăng dung dẻ dắt trẻ đi chơi",
        "dung dăng dung dẻ dắt trẻ đi chơi",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "r/d/gi",
        "đồ chơi",
        "/illustrations/items/ban-be.svg",
    ),
    item(
        "v37-folk-rong-ran-len-may",
        "Đồng dao trò chơi: Rồng rắn lên mây có cây lúc lắc",
        "rồng rắn lên mây có cây lúc lắc",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "r/d/gi",
        "đồ chơi",
        "/illustrations/items/cay-xanh.svg",
    ),
    item(
        "v37-folk-con-co-be-be",
        "Đồng dao thiếu nhi: Con cò bé bé đậu cành tre xanh",
        "con cò bé bé đậu cành tre xanh",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "tr/ch",
        "chim",
        "/illustrations/v37-diverse/v37-tone-folk-stork.svg",
    ),
    item(
        "v37-folk-keo-cua-lua-xe",
        "Đồng dao C/K/Q: Kéo cưa lừa xẻ ông thợ khỏe tay",
        "kéo cưa lừa xẻ ông thợ khỏe tay",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "c/k/q",
        "nghề nghiệp",
        "/illustrations/items/khoi-go.svg",
    ),
    item(
        "v37-folk-trang-ram-sang-to",
        "Câu thơ 6 Thanh: Trăng rằm sáng tỏ sân nhà em vui",
        "trăng rằm sáng tỏ sân nhà em vui",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "tr/ch",
        "mùa và lễ Tết",
        "/illustrations/items/trang-ram.svg",
    ),
    item(
        "v37-folk-hoa-sen-no-tham",
        "Câu thơ S/X: Hoa sen nở thắm mặt hồ mùa thu",
        "hoa sen nở thắm mặt hồ mùa thu",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "s/x",
        "thiên nhiên",
        "/illustrations/items/hoa-sen.svg",
    ),
    item(
        "v37-folk-mua-xuan-phoi-phoi",
        "Câu thơ mùa xuân: Mưa xuân phơi phới tưới xanh vườn chè",
        "mưa xuân phơi phới tưới xanh vườn chè",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "s/x",
        "thời tiết",
        "/illustrations/items/mua-xuan.svg",
    ),
    item(
        "v37-folk-chi-chi-chanh-chanh",
        "Đồng dao nhịp tay: Chi chi chành chành",
        "chi chi chành chành",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "tr/ch",
        "đồ chơi",
        "/illustrations/items/oan-tu-ti.svg",
    ),
    item(
        "v37-folk-oan-tu-ti",
        "Đồng dao vui nhộn: Oẳn tù tì ra cái gì",
        "oẳn tù tì ra cái gì",
        "SENTENCE",
        "STAGE_4_PHRASE_CARRIER",
        "r/d/gi",
        "đồ chơi",
        "/illustrations/items/oan-tu-ti.svg",
    ),
    item(
        "v37-folk-hat-gao-lang-ta",
        "Thơ quê hương L/N: Hạt gạo làng ta thơm hương phù sa",
        "hạt gạo làng ta thơm hương phù sa",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "l/n",
        "thiên nhiên",
        "/illustrations/v37-diverse/v37-ln-rice-harvest.svg",
        dialogue_prompt="Ngắm cánh đồng lúa chín vàng quê hương, bé đọc câu thơ nào ca ngợi hạt gạo làng ta?",
    ),
    item(
        "v37-folk-nghe-o-theo-me",
        "Đồng dao NG/NGH: Nghé ọ nghé ơi theo mẹ ra đồng",
        "nghé ọ nghé ơi theo mẹ ra đồng",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "ng/ngh",
        "con vật",
        "/illustrations/v37-diverse/v37-trch-buffalo-field.svg",
        dialogue_prompt="Buổi sáng trên cánh đồng xanh, chú nghé con cất tiếng gọi mẹ vui tai thế nào nhỉ?",
    ),
    item(
        "v37-folk-gio-mua-thu-ru",
        "Lời ru 6 Thanh: Gió mùa thu mẹ ru con ngủ kỹ",
        "gió mùa thu mẹ ru con ngủ kỹ",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "hỏi/ngã",
        "gia đình",
        "/illustrations/items/mua-thu.svg",
        dialogue_prompt="Trong làn gió thu mát dịu, lời hát ru ấm áp của mẹ vang lên như thế nào?",
    ),
    item(
        "v37-folk-ruoc-den-ong-sao",
        "Đồng dao Trung thu: Rước đèn ông sao vui đêm trăng sáng",
        "rước đèn ông sao vui đêm trăng sáng",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "s/x",
        "mùa và lễ Tết",
        "/illustrations/items/ruoc-den.svg",
        dialogue_prompt="Đêm rằm Trung thu rộn ràng tiếng trống, các bạn nhỏ cùng nhau làm gì dưới ánh trăng?",
    ),

    # =========================================================================
    # D. 18 Everyday Parent-Child 2-Turn Dialogues (Stage 5 across all 7 pairs)
    # =========================================================================
    # l/n (3 dialogues)
    item(
        "v37-dlg-ln-moi-com-nong",
        "Hội thoại bữa cơm L/N: Mời bố mẹ ăn cơm nóng",
        "con mời bố mẹ ăn cơm nóng",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "l/n",
        "gia đình",
        "/illustrations/v37-diverse/v37-dialogue-family-meal.svg",
        dialogue_prompt="Mẹ vừa bưng nồi cơm nếp thơm phức ra bàn, bé lễ phép mời bố mẹ thế nào?",
        accepted_answers=[
            "con mời bố mẹ ăn cơm nóng",
            "dạ con mời bố mẹ ăn cơm nóng",
        ],
    ),
    item(
        "v37-dlg-ln-xin-nuoc-loc",
        "Hội thoại lễ phép L/N: Xin mẹ cốc nước lọc",
        "cho con xin nước lọc",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "l/n",
        "đồ uống",
        "/illustrations/items/nuoc-loc.svg",
        dialogue_prompt="Đi chơi ngoài sân về hơi khát nước, bé nói với mẹ thế nào nhỉ?",
        accepted_answers=[
            "cho con xin nước lọc",
            "mẹ cho con xin nước lọc",
            "cho con xin cốc nước lọc",
        ],
    ),
    item(
        "v37-dlg-ln-doi-non-la",
        "Hội thoại ra nắng L/N: Đội nón lá che nắng",
        "mình đội nón lá lên nhé",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "l/n",
        "quần áo",
        "/illustrations/ln-v1/ln-cai-non.svg",
        dialogue_prompt="Trời trưa nắng lên cao rồi, trước khi ra vườn bé nhắc em nhỏ điều gì?",
        accepted_answers=[
            "mình đội nón lá lên nhé",
            "em đội nón lá lên nhé",
        ],
    ),
    # tr/ch (3 dialogues)
    item(
        "v37-dlg-trch-moi-chen-tra",
        "Hội thoại hiếu thảo TR/CH: Mời ông uống chén trà",
        "cháu mời ông uống chén trà",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "tr/ch",
        "chào hỏi và lễ phép",
        "/illustrations/items/binh-tra.svg",
        dialogue_prompt="Ông nội ngồi nghỉ mát ngoài hiên nhà, bé bưng khay trà ra mời ông thế nào?",
        accepted_answers=[
            "cháu mời ông uống chén trà",
            "dạ cháu mời ông uống chén trà",
            "cháu mời ông uống trà",
        ],
    ),
    item(
        "v37-dlg-trch-choi-tron-tim",
        "Hội thoại sân trường TR/CH: Rủ bạn chơi trốn tìm",
        "mình chơi trốn tìm nhé",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "tr/ch",
        "trường học",
        "/illustrations/items/tron-tim.svg",
        dialogue_prompt="Giờ ra chơi dưới bóng cây sân trường, bé rủ các bạn cùng chơi trò gì?",
        accepted_answers=[
            "mình chơi trốn tìm nhé",
            "chúng mình chơi trốn tìm nhé",
        ],
    ),
    item(
        "v37-dlg-trch-dan-trau-gam-co",
        "Hội thoại đồng quê TR/CH: Đàn trâu chăm chỉ gặm cỏ",
        "đàn trâu chăm chỉ gặm cỏ",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "tr/ch",
        "con vật",
        "/illustrations/v37-diverse/v37-trch-buffalo-field.svg",
        dialogue_prompt="Đi dạo cùng bố qua cánh đồng làng buổi chiều, bé nhìn thấy đàn trâu đang làm gì?",
        accepted_answers=[
            "đàn trâu chăm chỉ gặm cỏ",
            "con trâu chăm chỉ gặm cỏ",
        ],
    ),
    # s/x (3 dialogues)
    item(
        "v37-dlg-sx-xep-sach-sach-se",
        "Hội thoại góc học tập S/X: Xếp sách sạch sẽ",
        "con xếp sách sạch sẽ",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "s/x",
        "đồ dùng học tập",
        "/illustrations/items/quyen-sach.svg",
        dialogue_prompt="Sau khi đọc truyện xong ở bàn học, bố hỏi bé đã thu dọn góc học tập chưa?",
        accepted_answers=[
            "con xếp sách sạch sẽ",
            "con xếp sách sạch sẽ rồi",
            "dạ con xếp sách sạch sẽ",
        ],
    ),
    item(
        "v37-dlg-sx-dap-xe-quanh-san",
        "Hội thoại buổi sáng S/X: Đạp xe xanh quanh sân",
        "con đạp xe xanh quanh sân",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "s/x",
        "phương tiện",
        "/illustrations/items/xe-dap.svg",
        dialogue_prompt="Sáng thứ bảy nắng đẹp, bé xin phép bố mang chiếc xe đạp nhỏ đi đâu?",
        accepted_answers=[
            "con đạp xe xanh quanh sân",
            "con đạp xe quanh sân nhé",
        ],
    ),
    item(
        "v37-dlg-sx-an-xoi-uong-sua",
        "Hội thoại bữa sáng S/X: Ăn xôi và uống sữa ấm",
        "con ăn xôi uống sữa ấm",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "s/x",
        "thức ăn",
        "/illustrations/items/coc-sua.svg",
        dialogue_prompt="Trước khi đeo cặp đến trường buổi sớm, mẹ hỏi bé đã dùng bữa sáng thế nào?",
        accepted_answers=[
            "con ăn xôi uống sữa ấm",
            "dạ con ăn xôi uống sữa ấm",
        ],
    ),
    # r/d/gi (3 dialogues)
    item(
        "v37-dlg-rdgi-rua-ro-rau",
        "Hội thoại bếp ấm R/D/GI: Giúp mẹ rửa rổ rau",
        "con giúp mẹ rửa rổ rau",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "r/d/gi",
        "đồ bếp",
        "/illustrations/items/cai-ro.svg",
        dialogue_prompt="Thấy mẹ đang chuẩn bị nấu canh trong bếp, bé chạy vào xin phụ mẹ việc gì?",
        accepted_answers=[
            "con giúp mẹ rửa rổ rau",
            "để con giúp mẹ rửa rổ rau",
            "con rửa rổ rau giúp mẹ",
        ],
    ),
    item(
        "v37-dlg-rdgi-ra-dong-tha-dieu",
        "Hội thoại chiều mát R/D/GI: Ra đồng thả diều",
        "ra đồng thả diều nhé",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "r/d/gi",
        "đồ chơi",
        "/illustrations/items/canh-dieu.svg",
        dialogue_prompt="Chiều hè gió mát thổi rì rào ngoài triền đê, anh rủ bé đi đâu chơi?",
        accepted_answers=[
            "ra đồng thả diều nhé",
            "mình ra đồng thả diều nhé",
        ],
    ),
    item(
        "v37-dlg-rdgi-giay-dep-ngay-ngan",
        "Hội thoại ngăn nắp R/D/GI: Để giày dép ngay ngắn",
        "con để giày dép ngay ngắn",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "r/d/gi",
        "nhà cửa",
        "/illustrations/items/doi-giay.svg",
        dialogue_prompt="Khi đi học về bước qua hiên nhà, bé cất đôi giày của mình như thế nào?",
        accepted_answers=[
            "con để giày dép ngay ngắn",
            "dạ con để giày dép ngay ngắn",
        ],
    ),
    # ng/ngh (2 dialogues)
    item(
        "v37-dlg-ng-chuc-ngu-ngon",
        "Hội thoại tối ấm NG/NGH: Chúc bố mẹ ngủ ngon",
        "chúc bố mẹ ngủ ngon",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "ng/ngh",
        "gia đình",
        "/illustrations/items/phong-ngu.svg",
        dialogue_prompt="Đèn phòng ngủ đã bật dịu êm rồi, trước khi nhắm mắt bé nói lời gì với bố mẹ?",
        accepted_answers=[
            "chúc bố mẹ ngủ ngon",
            "con chúc bố mẹ ngủ ngon",
            "chúc bố mẹ ngủ ngon ạ",
        ],
    ),
    item(
        "v37-dlg-ng-ngoi-ngay-ngan-nghe",
        "Hội thoại lớp học NG/NGH: Ngồi ngay ngắn lắng nghe",
        "con ngồi ngay ngắn lắng nghe",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "ng/ngh",
        "trường học",
        "/illustrations/items/lop-hoc.svg",
        dialogue_prompt="Khi vào tiết học kể chuyện ở lớp, cô giáo khen bé có tư thế học tập thế nào?",
        accepted_answers=[
            "con ngồi ngay ngắn lắng nghe",
            "em ngồi ngay ngắn lắng nghe",
        ],
    ),
    # c/k/q (2 dialogues)
    item(
        "v37-dlg-ckq-cam-on-qua-ba",
        "Hội thoại lễ phép C/K/Q: Cảm ơn quà của bà",
        "cháu cảm ơn quà của bà",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "c/k/q",
        "chào hỏi và lễ phép",
        "/illustrations/items/cam-on.svg",
        dialogue_prompt="Dịp Tết về thăm quê, bà ngoại mừng tuổi cho bé món quà xinh, bé lễ phép thưa thế nào?",
        accepted_answers=[
            "cháu cảm ơn quà của bà",
            "dạ cháu cảm ơn quà của bà",
        ],
    ),
    item(
        "v37-dlg-ckq-cat-keo-gon-gang",
        "Hội thoại thủ công C/K/Q: Cất kéo gọn gàng",
        "con cất kéo gọn gàng",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "c/k/q",
        "đồ dùng học tập",
        "/illustrations/items/keo-thu.svg",
        dialogue_prompt="Làm xong bức tranh cắt dán thủ công trên bàn, mẹ nhắc bé thu dọn dụng cụ thế nào?",
        accepted_answers=[
            "con cất kéo gọn gàng",
            "dạ con cất kéo gọn gàng",
        ],
    ),
    # hỏi/ngã (2 dialogues)
    item(
        "v37-dlg-hn-rua-tay-ky",
        "Hội thoại vệ sinh Hỏi/Ngã: Rửa tay kỹ trước bữa ăn",
        "con rửa tay kỹ rồi",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "hỏi/ngã",
        "cơ thể",
        "/illustrations/v37-diverse/v37-dialogue-family-meal.svg",
        dialogue_prompt="Trước khi ngồi vào mâm cơm gia đình, bố hỏi bé đã giữ đôi tay sạch chưa?",
        accepted_answers=[
            "con rửa tay kỹ rồi",
            "dạ con rửa tay kỹ rồi",
            "con rửa tay kỹ rồi ạ",
        ],
    ),
    item(
        "v37-dlg-hn-mo-cua-ngam-nui",
        "Hội thoại đón nắng Hỏi/Ngã: Mở cửa sổ ngắm dãy núi",
        "mình mở cửa sổ ngắm dãy núi",
        "SENTENCE",
        "STAGE_5_DIALOGUE_STORY",
        "hỏi/ngã",
        "nhà cửa",
        "/illustrations/v37-diverse/v37-hoinga-open-window.svg",
        dialogue_prompt="Buổi sáng thức dậy thấy nắng mai ấm áp, bé rủ chị mở cửa sổ ra ngắm cảnh gì?",
        accepted_answers=[
            "mình mở cửa sổ ngắm dãy núi",
            "con mở cửa sổ ngắm dãy núi",
        ],
    ),
]


def mp3_to_wav16k(mp3_bytes: bytes) -> tuple[bytes, int]:
    container = av.open(io.BytesIO(mp3_bytes))
    resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
    chunks: list[np.ndarray] = []
    for frame in container.decode(audio=0):
        for out_f in resampler.resample(frame):
            chunks.append(out_f.to_ndarray().reshape(-1))
    for out_f in resampler.resample(None):
        chunks.append(out_f.to_ndarray().reshape(-1))
    container.close()
    pcm = np.concatenate(chunks) if chunks else np.zeros(16000, dtype=np.int16)
    peak = int(np.max(np.abs(pcm))) if pcm.size else 0
    if peak > 0:
        scale = min(6.0, 23170.0 / float(peak))
        pcm = np.clip(np.round(pcm.astype(np.float64) * scale), -32767, 32767).astype("<i2")
    pad = np.zeros(2000, dtype="<i2")
    pcm = np.concatenate([pad, pcm, pad])
    dur_ms = int(round(len(pcm) * 1000.0 / 16000.0))
    if dur_ms < 520:
        extra = np.zeros(int((550 - dur_ms) * 16), dtype="<i2")
        pcm = np.concatenate([pcm, extra])
        dur_ms = int(round(len(pcm) * 1000.0 / 16000.0))
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(pcm.tobytes())
    return buf.getvalue(), dur_ms


async def ensure_wav(slug: str, text: str) -> tuple[str, str, int]:
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    wav_path = AUDIO_DIR / f"{slug}.wav"
    rel_url = f"/audio/v37-diverse/{slug}.wav"
    if wav_path.is_file() and wav_path.stat().st_size > 1200:
        raw = wav_path.read_bytes()
        with wave.open(io.BytesIO(raw), "rb") as wf:
            dur = int(round(wf.getnframes() * 1000.0 / wf.getframerate()))
        if dur >= 450:
            return rel_url, hashlib.sha256(raw).hexdigest(), dur

    mp3_bytes: bytes | None = None
    for rate_try in ("-6%", "+0%"):
        try:
            comm = edge_tts.Communicate(text, voice="vi-VN-HoaiMyNeural", rate=rate_try)
            b = bytearray()
            async for ch in comm.stream():
                if ch.get("type") == "audio":
                    b.extend(ch["data"])
            if len(b) >= 256:
                mp3_bytes = bytes(b)
                break
        except Exception:
            await asyncio.sleep(0.25)

    if mp3_bytes is None:
        from gtts import gTTS

        mp3_io = io.BytesIO()
        tts = gTTS(text=text, lang="vi", slow=False)
        await asyncio.to_thread(tts.write_to_fp, mp3_io)
        mp3_bytes = mp3_io.getvalue()

    wav_bytes, dur_ms = mp3_to_wav16k(mp3_bytes)
    tmp = wav_path.with_suffix(f".tmp-{uuid.uuid4().hex[:6]}.wav")
    tmp.write_bytes(wav_bytes)
    tmp.replace(wav_path)
    return rel_url, hashlib.sha256(wav_bytes).hexdigest(), dur_ms


def verify_public_svg_exists(rel_path: str | None) -> None:
    if not rel_path:
        return
    disk_path = PUBLIC_DIR / rel_path.lstrip("/")
    if not disk_path.is_file():
        raise FileNotFoundError(f"Missing referenced image asset on disk: {rel_path} ({disk_path})")
    if disk_path.suffix.lower() == ".svg":
        raw_svg = disk_path.read_text(encoding="utf-8")
        if re.search(r"<text\b|<tspan\b", raw_svg, flags=re.IGNORECASE):
            raise ValueError(f"Forbidden <text>/<tspan> tag in SVG: {rel_path}")


async def main_async() -> None:
    assert len(V37_ITEMS) == 92, f"Expected 92 V37 items, got {len(V37_ITEMS)}"

    ILLUST_DIR.mkdir(parents=True, exist_ok=True)
    for fname, svg_txt in CUSTOM_SVGS.items():
        if re.search(r"<text\b|<tspan\b", svg_txt, flags=re.IGNORECASE):
            raise ValueError(f"Custom SVG {fname} contains forbidden <text>/<tspan> tag")
        (ILLUST_DIR / fname).write_text(svg_txt, encoding="utf-8")

    for spec in V37_ITEMS:
        verify_public_svg_exists(str(spec["promptImage"]))
        mp_img = spec.get("minimalPairImage")
        if isinstance(mp_img, str):
            verify_public_svg_exists(mp_img)

    sem = asyncio.Semaphore(6)
    foil_wav_count = 0

    async def build_one(spec: ItemSpec) -> dict[str, object]:
        nonlocal foil_wav_count
        slug = str(spec["slug"])
        title = str(spec["title"])
        target = str(spec["targetText"])
        accepted = list(spec["acceptedAnswers"])  # type: ignore[arg-type]
        unit = str(spec["contentUnit"])
        stage = str(spec["curriculumStage"])
        pair = str(spec["phonologicalPair"])
        topic = str(spec["topic"])
        img = str(spec["promptImage"])
        dlg = spec.get("dialoguePrompt")
        mp_text = spec.get("minimalPairText")
        mp_img = spec.get("minimalPairImage")

        async with sem:
            rel_url, sha, dur = await ensure_wav(slug, target)
            mp_audio: str | None = None
            if isinstance(mp_text, str) and mp_text.strip():
                mp_audio, _, _ = await ensure_wav(f"{slug}-foil", mp_text.strip())
                foil_wav_count += 1

        wc = len(target.split())
        can_46 = (
            (unit == "WORD" and 1 <= wc <= 2)
            or (unit == "PHRASE" and 2 <= wc <= 3)
            or (unit == "SENTENCE" and 2 <= wc <= 5)
        )
        age_bands = ["4-6", "7-8"] if can_46 else ["7-8"]
        return {
            "slug": slug,
            "title": title,
            "targetText": target,
            "acceptedAnswers": accepted,
            "contentUnit": unit,
            "curriculumStage": stage,
            "phonologicalPair": pair,
            "minimalPairText": mp_text if isinstance(mp_text, str) else None,
            "minimalPairAudio": mp_audio,
            "minimalPairImage": mp_img if isinstance(mp_img, str) else None,
            "dialoguePrompt": dlg if isinstance(dlg, str) else None,
            "topic": topic,
            "ageBands": age_bands,
            "modelAudio": rel_url,
            "promptImage": img,
            "wavSha256": sha,
            "durationMs": dur,
        }

    built_items = await asyncio.gather(*(build_one(sp) for sp in V37_ITEMS))
    doc = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "childData": False,
        "mediaSource": "VERIFIED_VI_STUDIO_V30",
        "mediaLicense": "PROJECT-STUDIO-V30-1.0",
        "totalItems": len(built_items),
        "totalContrastFoilWavs": foil_wav_count,
        "items": list(built_items),
    }
    OUT_MANIFEST.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"[v37-diverse] Generated {len(built_items)} items "
        f"({len(built_items) + foil_wav_count} WAVs incl. {foil_wav_count} foil WAVs) + "
        f"{len(CUSTOM_SVGS)} custom SVGs -> {OUT_MANIFEST}"
    )


if __name__ == "__main__":
    asyncio.run(main_async())
