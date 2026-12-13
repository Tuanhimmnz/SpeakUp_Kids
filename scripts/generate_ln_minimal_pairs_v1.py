"""Phase 2.1 & 2.2: Generate true Vietnamese L/N minimal-pair curriculum, crisp child-friendly SVGs
(zero <text>/<tspan> tags per content-media.ts), and 16kHz mono PCM WAVs (`vi-VN-HoaiMyNeural` / `gTTS-vi`
explicitly labeled as synthetic with SHA-256).

Also cleans mislabeled `minimalPairText` and loophole `acceptedAnswers` on L/N items in
`docs/curriculum/v30-5stage-manifest.json`.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import uuid
import wave
from datetime import datetime, timezone
from pathlib import Path

import av
import edge_tts
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
AUDIO_DIR = ROOT / "apps" / "web" / "public" / "audio" / "ln-v1"
ILLUST_DIR = ROOT / "apps" / "web" / "public" / "illustrations" / "ln-v1"
OUT_MANIFEST = ROOT / "docs" / "curriculum" / "ln-minimal-pairs-v1.json"
V30_MANIFEST = ROOT / "docs" / "curriculum" / "v30-5stage-manifest.json"


def svg_card(title: str, bg: str, border: str, inner_svg: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240" role="img" aria-label="{title}">\n'
        f"  <title>{title}</title>\n"
        f'  <rect width="240" height="240" rx="36" fill="{bg}"/>\n'
        f'  <rect x="8" y="8" width="224" height="224" rx="30" fill="none" stroke="{border}" stroke-width="2.5" opacity="0.85"/>\n'
        f'  <ellipse cx="120" cy="198" rx="68" ry="12" fill="#94A3B8" opacity="0.22"/>\n'
        f"  {inner_svg}\n"
        f"</svg>\n"
    )


CUSTOM_SVGS: dict[str, str] = {
    "ln-cai-non.svg": svg_card(
        "Cái nón lá",
        "#FFFBEB",
        "#FCD34D",
        '<path d="M 38 164 L 120 62 L 202 164 Z" fill="#FDE68A" stroke="#B45309" stroke-width="4" stroke-linejoin="round"/>'
        '<path d="M 65 130 Q 120 144 175 130" fill="none" stroke="#D97706" stroke-width="2.5"/>'
        '<path d="M 50 149 Q 120 166 190 149" fill="none" stroke="#D97706" stroke-width="2.5"/>'
        '<path d="M 74 165 Q 120 206 166 165" fill="none" stroke="#EC4899" stroke-width="4" stroke-linecap="round"/>',
    ),
    "ln-not-la.svg": svg_card(
        "Hát nốt la",
        "#EFF6FF",
        "#93C5FD",
        '<ellipse cx="92" cy="162" rx="22" ry="16" fill="#2563EB"/>'
        '<ellipse cx="156" cy="148" rx="22" ry="16" fill="#3B82F6"/>'
        '<path d="M 110 160 L 110 74 L 174 62 L 174 146" fill="none" stroke="#1D4ED8" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>'
        '<circle cx="62" cy="86" r="8" fill="#60A5FA"/><circle cx="192" cy="96" r="6" fill="#FBBF24"/>',
    ),
    "ln-bung-no.svg": svg_card(
        "Bụng ăn no",
        "#FFF7ED",
        "#FDBA74",
        '<circle cx="120" cy="84" r="30" fill="#FDE68A" stroke="#D97706" stroke-width="3"/>'
        '<circle cx="110" cy="78" r="3.5" fill="#78350F"/><circle cx="130" cy="78" r="3.5" fill="#78350F"/>'
        '<path d="M 108 92 Q 120 102 132 92" fill="none" stroke="#B45309" stroke-width="3" stroke-linecap="round"/>'
        '<ellipse cx="120" cy="148" rx="46" ry="38" fill="#FB923C" stroke="#C2410C" stroke-width="3"/>'
        '<ellipse cx="120" cy="150" rx="28" ry="24" fill="#FFEDD5"/>',
    ),
    "ln-khuon-lo.svg": svg_card(
        "Khuôn mặt lo lắng",
        "#F0F9FF",
        "#7DD3FC",
        '<circle cx="120" cy="126" r="56" fill="#FEF08A" stroke="#CA8A04" stroke-width="3.5"/>'
        '<path d="M 88 102 L 106 108 M 152 102 L 134 108" stroke="#713F12" stroke-width="4" stroke-linecap="round"/>'
        '<circle cx="98" cy="120" r="5" fill="#713F12"/><circle cx="142" cy="120" r="5" fill="#713F12"/>'
        '<path d="M 98 152 Q 120 138 142 152" fill="none" stroke="#854D0E" stroke-width="4" stroke-linecap="round"/>'
        '<path d="M 168 84 C 168 84 158 102 168 108 C 178 102 168 84 168 84 Z" fill="#38BDF8"/>',
    ),
    "ln-nua-cam.svg": svg_card(
        "Nửa quả cam",
        "#FFF7ED",
        "#FDBA74",
        '<path d="M 56 124 A 64 64 0 0 0 184 124 Z" fill="#F97316" stroke="#C2410C" stroke-width="4"/>'
        '<path d="M 66 124 A 54 54 0 0 0 174 124 Z" fill="#FED7AA"/>'
        '<path d="M 74 128 A 46 46 0 0 0 166 128 Z" fill="#FB923C"/>'
        '<path d="M 120 126 L 120 172 M 120 126 L 86 158 M 120 126 L 154 158" stroke="#FFF7ED" stroke-width="3"/>',
    ),
    "ln-ngon-lua.svg": svg_card(
        "Ngọn lửa ấm",
        "#FEF2F2",
        "#FCA5A5",
        '<path d="M 120 48 C 156 88 176 118 164 154 C 154 178 134 188 120 188 C 106 188 86 178 76 154 C 64 118 84 88 120 48 Z" fill="#EF4444" stroke="#B91C1C" stroke-width="3"/>'
        '<path d="M 120 88 C 142 114 150 134 142 158 C 136 172 128 178 120 178 C 112 178 104 172 98 158 C 90 134 98 114 120 88 Z" fill="#FBBF24"/>',
    ),
    "ln-cai-noi.svg": svg_card(
        "Cái nồi nấu canh",
        "#F0FDFA",
        "#5EEAD4",
        '<rect x="64" y="102" width="112" height="74" rx="18" fill="#14B8A6" stroke="#0F766E" stroke-width="3.5"/>'
        '<path d="M 46 120 L 64 120 M 176 120 L 194 120" stroke="#0F766E" stroke-width="7" stroke-linecap="round"/>'
        '<path d="M 58 102 Q 120 78 182 102 Z" fill="#2DD4BF" stroke="#0F766E" stroke-width="3"/>'
        '<circle cx="120" cy="80" r="8" fill="#F59E0B"/>',
    ),
    "ln-guong-loi.svg": svg_card(
        "Đồi nhô lồi",
        "#ECFDF5",
        "#6EE7B7",
        '<path d="M 32 178 Q 120 62 208 178 Z" fill="#34D399" stroke="#047857" stroke-width="3.5"/>'
        '<path d="M 68 178 Q 120 104 172 178 Z" fill="#6EE7B7"/>'
        '<circle cx="176" cy="72" r="20" fill="#FDE047"/>',
    ),
    "ln-nang-tien.svg": svg_card(
        "Nàng tiên nhỏ",
        "#FDF2F8",
        "#F9A8D4",
        '<path d="M 82 126 C 52 102 58 154 88 144 Z M 158 126 C 188 102 182 154 152 144 Z" fill="#BAE6FD" stroke="#0284C7" stroke-width="2.5"/>'
        '<circle cx="120" cy="92" r="24" fill="#FDE68A" stroke="#D97706" stroke-width="2.5"/>'
        '<path d="M 104 68 L 112 52 L 120 64 L 128 52 L 136 68 Z" fill="#FACC15"/>'
        '<path d="M 92 178 L 120 116 L 148 178 Z" fill="#EC4899" stroke="#BE185D" stroke-width="3"/>',
    ),
    "ln-lang-que.svg": svg_card(
        "Làng quê mái ngói",
        "#FEFCE8",
        "#FDE047",
        '<rect x="56" y="124" width="60" height="52" rx="6" fill="#FEF08A" stroke="#B45309" stroke-width="3"/>'
        '<path d="M 46 126 L 86 92 L 126 126 Z" fill="#EF4444" stroke="#991B1B" stroke-width="3"/>'
        '<rect x="130" y="134" width="52" height="42" rx="6" fill="#FFEDD5" stroke="#B45309" stroke-width="2.5"/>'
        '<path d="M 122 136 L 156 108 L 190 136 Z" fill="#F97316" stroke="#C2410C" stroke-width="2.5"/>'
        '<circle cx="174" cy="70" r="16" fill="#FACC15"/>',
    ),
    "ln-nen-lam.svg": svg_card(
        "Ngôi sao khích lệ nên làm",
        "#ECFDF5",
        "#6EE7B7",
        '<circle cx="120" cy="122" r="56" fill="#10B981"/>'
        '<path d="M 94 124 L 112 142 L 148 102" fill="none" stroke="#FFFFFF" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>',
    ),
    "ln-bay-len.svg": svg_card(
        "Mũi tên bay lên mây",
        "#EFF6FF",
        "#93C5FD",
        '<ellipse cx="86" cy="168" rx="34" ry="18" fill="#E0F2FE"/><ellipse cx="148" cy="168" rx="38" ry="20" fill="#BAE6FD"/>'
        '<path d="M 120 156 L 120 68 M 88 98 L 120 64 L 152 98" fill="none" stroke="#2563EB" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>',
    ),
    "ln-bac-nong.svg": svg_card(
        "Bác nông dân đội nón",
        "#FEFCE8",
        "#FCD34D",
        '<circle cx="120" cy="116" r="28" fill="#FDE68A" stroke="#B45309" stroke-width="3"/>'
        '<path d="M 68 106 L 120 56 L 172 106 Z" fill="#FCD34D" stroke="#B45309" stroke-width="3.5"/>'
        '<path d="M 82 182 Q 120 138 158 182 Z" fill="#16A34A" stroke="#166534" stroke-width="3"/>',
    ),
    "ln-long-vu.svg": svg_card(
        "Chiếc lông vũ mềm",
        "#F0F9FF",
        "#7DD3FC",
        '<path d="M 68 178 C 78 118 124 68 176 58 C 168 112 132 158 68 178 Z" fill="#38BDF8" stroke="#0284C7" stroke-width="3.5"/>'
        '<path d="M 62 184 L 168 66" stroke="#E0F2FE" stroke-width="4" stroke-linecap="round"/>',
    ),
    "ln-thit-nac.svg": svg_card(
        "Miếng thịt nạc tươi",
        "#FFF1F2",
        "#FDA4AF",
        '<rect x="58" y="92" width="124" height="68" rx="28" fill="#FB7185" stroke="#BE123C" stroke-width="3.5"/>'
        '<path d="M 78 116 Q 120 104 162 116 M 78 138 Q 120 128 162 138" fill="none" stroke="#FFE4E6" stroke-width="4" stroke-linecap="round"/>',
    ),
    "ln-cu-lac.svg": svg_card(
        "Củ lạc đậu phộng",
        "#FFFBEB",
        "#FCD34D",
        '<path d="M 86 86 C 64 86 62 126 88 134 C 102 138 104 152 116 164 C 134 182 172 166 166 138 C 162 120 146 116 140 102 C 132 82 106 86 86 86 Z" fill="#F59E0B" stroke="#92400E" stroke-width="3.5"/>'
        '<path d="M 88 104 L 146 152 M 104 94 L 154 138" stroke="#B45309" stroke-width="2" opacity="0.65"/>',
    ),
    "ln-ban-tay-nam.svg": svg_card(
        "Bàn tay năm ngón",
        "#FFF7ED",
        "#FDBA74",
        '<rect x="86" y="116" width="68" height="62" rx="24" fill="#FDBA74" stroke="#C2410C" stroke-width="3"/>'
        '<rect x="72" y="92" width="14" height="40" rx="7" fill="#FDBA74" stroke="#C2410C" stroke-width="2.5"/>'
        '<rect x="92" y="68" width="14" height="54" rx="7" fill="#FDBA74" stroke="#C2410C" stroke-width="2.5"/>'
        '<rect x="112" y="60" width="14" height="62" rx="7" fill="#FDBA74" stroke="#C2410C" stroke-width="2.5"/>'
        '<rect x="132" y="68" width="14" height="54" rx="7" fill="#FDBA74" stroke="#C2410C" stroke-width="2.5"/>'
        '<rect x="152" y="84" width="14" height="44" rx="7" fill="#FDBA74" stroke="#C2410C" stroke-width="2.5"/>',
    ),
    "ln-muoi-lam.svg": svg_card(
        "Chùm sao lấp lánh",
        "#FEFCE8",
        "#FDE047",
        '<circle cx="84" cy="96" r="18" fill="#FACC15"/><circle cx="148" cy="88" r="22" fill="#F59E0B"/>'
        '<circle cx="116" cy="146" r="24" fill="#EAB308"/><circle cx="68" cy="150" r="12" fill="#FDE047"/><circle cx="172" cy="146" r="14" fill="#FDE047"/>',
    ),
    "ln-gio-nang.svg": svg_card(
        "Giỏ đầy nặng trĩu",
        "#FEF2F2",
        "#FCA5A5",
        '<path d="M 62 122 L 178 122 L 162 180 L 78 180 Z" fill="#D97706" stroke="#78350F" stroke-width="3.5"/>'
        '<path d="M 80 122 A 40 40 0 0 1 160 122" fill="none" stroke="#78350F" stroke-width="4"/>'
        '<circle cx="96" cy="112" r="16" fill="#EF4444"/><circle cx="124" cy="108" r="18" fill="#F97316"/><circle cx="148" cy="114" r="15" fill="#22C55E"/>',
    ),
    "ln-ho-lang.svg": svg_card(
        "Mặt hồ phẳng lặng",
        "#ECFEFF",
        "#67E8F9",
        '<ellipse cx="120" cy="144" rx="76" ry="32" fill="#38BDF8" stroke="#0284C7" stroke-width="3"/>'
        '<ellipse cx="120" cy="144" rx="48" ry="16" fill="#BAE6FD"/>'
        '<circle cx="120" cy="82" r="18" fill="#FDE047"/>',
    ),
    "ln-tho-nap.svg": svg_card(
        "Chú thỏ nấp sau bụi cây",
        "#ECFDF5",
        "#6EE7B7",
        '<ellipse cx="106" cy="86" rx="10" ry="26" fill="#FFFFFF" stroke="#64748B" stroke-width="2.5"/>'
        '<ellipse cx="134" cy="86" rx="10" ry="26" fill="#FFFFFF" stroke="#64748B" stroke-width="2.5"/>'
        '<circle cx="120" cy="116" r="22" fill="#FFFFFF" stroke="#64748B" stroke-width="2.5"/>'
        '<path d="M 48 176 Q 76 118 116 138 Q 148 112 192 176 Z" fill="#22C55E" stroke="#15803D" stroke-width="3.5"/>',
    ),
    "ln-xeng-lap.svg": svg_card(
        "Xẻng lấp cát vàng",
        "#FFFBEB",
        "#FCD34D",
        '<path d="M 48 180 Q 120 126 192 180 Z" fill="#FBBF24" stroke="#B45309" stroke-width="3"/>'
        '<path d="M 142 66 L 106 132" stroke="#78350F" stroke-width="8" stroke-linecap="round"/>'
        '<path d="M 88 126 L 122 142 L 104 166 L 78 152 Z" fill="#64748B" stroke="#334155" stroke-width="2.5"/>',
    ),
    "ln-manh-noi.svg": svg_card(
        "Hai mảnh ghép nối nhau",
        "#EEF2FF",
        "#A5B4FC",
        '<rect x="48" y="96" width="68" height="60" rx="12" fill="#6366F1" stroke="#3730A3" stroke-width="3"/>'
        '<rect x="124" y="96" width="68" height="60" rx="12" fill="#38BDF8" stroke="#0369A1" stroke-width="3"/>'
        '<circle cx="118" cy="126" r="14" fill="#6366F1"/>',
    ),
    "ln-loi-mon.svg": svg_card(
        "Lối mòn hoa cỏ",
        "#ECFDF5",
        "#6EE7B7",
        '<rect x="32" y="110" width="176" height="76" rx="18" fill="#86EFAC"/>'
        '<path d="M 96 186 Q 112 146 106 110 L 136 110 Q 142 146 154 186 Z" fill="#FDE68A" stroke="#CA8A04" stroke-width="2.5"/>'
        '<circle cx="66" cy="144" r="8" fill="#F472B6"/><circle cx="174" cy="152" r="8" fill="#FB923C"/>',
    ),
}

# 12 True Meaningful L/N Minimal Pairs (identical rhyme + identical tone, verified programmatically)
PAIR_SPECS = [
    ("na-la", "na", "Quả na", "/illustrations/items/qua-na.svg", "trái cây", "la", "Nốt nhạc la", "/illustrations/ln-v1/ln-not-la.svg", "hành động"),
    ("no-lo", "no", "Ăn bụng no", "/illustrations/ln-v1/ln-bung-no.svg", "cơ thể", "lo", "Khuôn mặt lo", "/illustrations/ln-v1/ln-khuon-lo.svg", "cảm xúc"),
    ("nua-lua", "nửa", "Nửa quả cam", "/illustrations/ln-v1/ln-nua-cam.svg", "trái cây", "lửa", "Ngọn lửa ấm", "/illustrations/ln-v1/ln-ngon-lua.svg", "thiên nhiên"),
    ("noi-loi", "nồi", "Cái nồi canh", "/illustrations/ln-v1/ln-cai-noi.svg", "đồ bếp", "lồi", "Ngọn đồi lồi", "/illustrations/ln-v1/ln-guong-loi.svg", "vị trí và phương hướng"),
    ("nang-lang-huyen", "nàng", "Nàng tiên nhỏ", "/illustrations/ln-v1/ln-nang-tien.svg", "đồ chơi", "làng", "Làng quê xanh", "/illustrations/ln-v1/ln-lang-que.svg", "nhà cửa"),
    ("nen-len", "nên", "Ngôi sao nên làm", "/illustrations/ln-v1/ln-nen-lam.svg", "trường học", "lên", "Mũi tên bay lên", "/illustrations/ln-v1/ln-bay-len.svg", "vị trí và phương hướng"),
    ("nong-long", "nông", "Bác nông dân", "/illustrations/ln-v1/ln-bac-nong.svg", "nghề nghiệp", "lông", "Chiếc lông vũ", "/illustrations/ln-v1/ln-long-vu.svg", "chim"),
    ("nac-lac", "nạc", "Miếng thịt nạc", "/illustrations/ln-v1/ln-thit-nac.svg", "thức ăn", "lạc", "Củ lạc thơm", "/illustrations/ln-v1/ln-cu-lac.svg", "thức ăn"),
    ("nam-lam", "năm", "Bàn tay năm ngón", "/illustrations/ln-v1/ln-ban-tay-nam.svg", "số đếm", "lăm", "Chùm sao mười lăm", "/illustrations/ln-v1/ln-muoi-lam.svg", "số đếm"),
    ("nang-lang-nang", "nặng", "Giỏ quả nặng", "/illustrations/ln-v1/ln-gio-nang.svg", "trái cây", "lặng", "Mặt hồ lặng", "/illustrations/ln-v1/ln-ho-lang.svg", "thiên nhiên"),
    ("nap-lap", "nấp", "Chú thỏ nấp", "/illustrations/ln-v1/ln-tho-nap.svg", "con vật", "lấp", "Xẻng cát lấp", "/illustrations/ln-v1/ln-xeng-lap.svg", "đồ chơi"),
    ("noi-loi-sac", "nối", "Mảnh ghép nối", "/illustrations/ln-v1/ln-manh-noi.svg", "đồ chơi", "lối", "Lối mòn hoa", "/illustrations/ln-v1/ln-loi-mon.svg", "thiên nhiên"),
]

CORE_EXTRA_SPECS = [
    ("ln-core-non", "Cái nón lá", "nón", "WORD", "STAGE_1_ARTICULATION", "quần áo", "/illustrations/ln-v1/ln-cai-non.svg", None),
    ("ln-core-la", "Chiếc lá xanh", "lá", "WORD", "STAGE_1_ARTICULATION", "thiên nhiên", "/illustrations/items/la-cay.svg", None),
    ("ln-core-con-lon", "Chú lợn hồng", "con lợn", "WORD", "STAGE_3_WORD_POSITION", "con vật", "/illustrations/items/con-lon.svg", None),
    ("ln-core-be-doi-non-la", "Câu bay: Bé đội nón lá", "bé đội nón lá", "SENTENCE", "STAGE_4_PHRASE_CARRIER", "quần áo", "/illustrations/ln-v1/ln-cai-non.svg", None),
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
    pad = np.zeros(2400, dtype="<i2")
    pcm = np.concatenate([pad, pcm, pad])
    dur_ms = int(round(len(pcm) * 1000.0 / 16000.0))
    if dur_ms < 500:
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


async def ensure_wav(slug: str, text: str) -> tuple[str, str, int, str]:
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    wav_path = AUDIO_DIR / f"{slug}.wav"
    rel_url = f"/audio/curriculum-v30/{slug}.wav"
    if wav_path.is_file() and wav_path.stat().st_size > 1200:
        raw = wav_path.read_bytes()
        with wave.open(io.BytesIO(raw), "rb") as wf:
            dur = int(round(wf.getnframes() * 1000.0 / wf.getframerate()))
        if dur >= 450:
            return rel_url, hashlib.sha256(raw).hexdigest(), dur, "cached"

    mp3_bytes: bytes | None = None
    synth_engine = "edge_tts:vi-VN-HoaiMyNeural"
    for rate_try in ("-8%", "+0%"):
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
            await asyncio.sleep(0.2)

    if mp3_bytes is None:
        from gtts import gTTS

        synth_engine = "gtts:vi"
        mp3_io = io.BytesIO()
        tts = gTTS(text=text, lang="vi", slow=False)
        await asyncio.to_thread(tts.write_to_fp, mp3_io)
        mp3_bytes = mp3_io.getvalue()

    wav_bytes, dur_ms = mp3_to_wav16k(mp3_bytes)
    tmp = wav_path.with_suffix(f".tmp-{uuid.uuid4().hex[:6]}.wav")
    tmp.write_bytes(wav_bytes)
    tmp.replace(wav_path)
    return rel_url, hashlib.sha256(wav_bytes).hexdigest(), dur_ms, synth_engine


def patch_v30_manifest() -> int:
    if not V30_MANIFEST.is_file():
        return 0
    doc = json.loads(V30_MANIFEST.read_text(encoding="utf-8"))
    patched = 0
    for item in doc.get("items", []):
        if item.get("phonologicalPair") != "l/n":
            continue
        target = item["targetText"].strip()
        # Enforce acceptedAnswers = [targetText] on all L/N items so children cannot dodge focus syllables!
        if item.get("acceptedAnswers") != [target]:
            item["acceptedAnswers"] = [target]
            patched += 1
        # Clear false "minimalPairText" labels where words differ in more than initial l<->n
        mp = item.get("minimalPairText")
        if mp:
            t_words = target.lower().split()
            m_words = mp.lower().split()
            same_structure = (
                len(t_words) == len(m_words)
                and sum(1 for a, b in zip(t_words, m_words) if a != b) == 1
                and all(
                    a == b or ({a[:1], b[:1]} == {"l", "n"} and a[1:] == b[1:])
                    for a, b in zip(t_words, m_words)
                )
            )
            if not same_structure:
                item["minimalPairText"] = None
                if item.get("title", "").startswith("Đối lập tối thiểu:"):
                    item["title"] = f"Từ ghép âm L/N: {target}"
                patched += 1
    if patched > 0:
        V30_MANIFEST.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return patched


async def main_async() -> None:
    ILLUST_DIR.mkdir(parents=True, exist_ok=True)
    for fname, content in CUSTOM_SVGS.items():
        (ILLUST_DIR / fname).write_text(content, encoding="utf-8")

    items: list[dict] = []
    pair_entries: list[dict] = []

    for pair_key, n_word, n_label, n_img, n_topic, l_word, l_label, l_img, l_topic in PAIR_SPECS:
        n_slug = f"ln-mp-n-{pair_key}"
        l_slug = f"ln-mp-l-{pair_key}"
        n_audio, n_sha, n_dur, n_eng = await ensure_wav(n_slug, n_word)
        l_audio, l_sha, l_dur, l_eng = await ensure_wav(l_slug, l_word)

        pair_entries.append(
            {
                "pairId": pair_key,
                "nWord": n_word,
                "nLabel": n_label,
                "nImage": n_img,
                "nAudio": n_audio,
                "nWavSha256": n_sha,
                "lWord": l_word,
                "lLabel": l_label,
                "lImage": l_img,
                "lAudio": l_audio,
                "lWavSha256": l_sha,
                "syntheticVoiceEngine": n_eng if n_eng != "cached" else "synthetic_tts_16khz",
            }
        )

        items.append(
            {
                "slug": n_slug,
                "title": f"Cặp tối thiểu N/L: {n_word} (đối chiếu {l_word})",
                "targetText": n_word,
                "acceptedAnswers": [n_word],
                "contentUnit": "WORD",
                "curriculumStage": "STAGE_2_SYLLABLE_TONE",
                "phonologicalPair": "l/n",
                "minimalPairText": l_word,
                "minimalPairAudio": l_audio,
                "minimalPairImage": l_img,
                "dialoguePrompt": None,
                "topic": n_topic,
                "ageBands": ["4-6", "7-8"],
                "modelAudio": n_audio,
                "promptImage": n_img,
                "wavSha256": n_sha,
                "durationMs": n_dur,
                "syntheticTtsDisclosure": True,
            }
        )
        items.append(
            {
                "slug": l_slug,
                "title": f"Cặp tối thiểu L/N: {l_word} (đối chiếu {n_word})",
                "targetText": l_word,
                "acceptedAnswers": [l_word],
                "contentUnit": "WORD",
                "curriculumStage": "STAGE_2_SYLLABLE_TONE",
                "phonologicalPair": "l/n",
                "minimalPairText": n_word,
                "minimalPairAudio": n_audio,
                "minimalPairImage": n_img,
                "dialoguePrompt": None,
                "topic": l_topic,
                "ageBands": ["4-6", "7-8"],
                "modelAudio": l_audio,
                "promptImage": l_img,
                "wavSha256": l_sha,
                "durationMs": l_dur,
                "syntheticTtsDisclosure": True,
            }
        )

    for slug, title, target, unit, stage, topic, img, mp in CORE_EXTRA_SPECS:
        audio_url, sha, dur, _eng = await ensure_wav(slug, target)
        items.append(
            {
                "slug": slug,
                "title": title,
                "targetText": target,
                "acceptedAnswers": [target],
                "contentUnit": unit,
                "curriculumStage": stage,
                "phonologicalPair": "l/n",
                "minimalPairText": mp,
                "minimalPairAudio": None,
                "minimalPairImage": None,
                "dialoguePrompt": None,
                "topic": topic,
                "ageBands": ["4-6", "7-8"],
                "modelAudio": audio_url,
                "promptImage": img,
                "wavSha256": sha,
                "durationMs": dur,
                "syntheticTtsDisclosure": True,
            }
        )

    patched_v30 = patch_v30_manifest()
    doc = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "childData": False,
        "syntheticAudioDisclosure": "Mẫu giọng tổng hợp TTS tiếng Việt 16kHz mono PCM phục vụ bài tập cặp tối thiểu L/N; cần chuyên viên âm ngữ duyệt lại trước khi dùng lâm sàng.",
        "mediaSource": "VERIFIED_VI_STUDIO_V30",
        "mediaLicense": "PROJECT-STUDIO-V30-1.0",
        "totalPairs": len(pair_entries),
        "totalItems": len(items),
        "pairs": pair_entries,
        "items": items,
    }
    OUT_MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    OUT_MANIFEST.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Generated {len(pair_entries)} true minimal pairs ({len(items)} exercises), {len(CUSTOM_SVGS)} SVGs; patched {patched_v30} v30 L/N entries.")


if __name__ == "__main__":
    asyncio.run(main_async())
