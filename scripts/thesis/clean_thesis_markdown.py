from __future__ import annotations

from pathlib import Path
import re
import unicodedata

ROOT = Path(__file__).resolve().parents[2]
THESIS_DIR = ROOT / "docs" / "thesis-report"

LINK_RE = re.compile(r"(!?\[[^\]]*\]\([^)]+\)|`[^`]+`)")


def clean_outside_links_and_code(line: str) -> str:
    parts = LINK_RE.split(line)
    out: list[str] = []
    for idx, part in enumerate(parts):
        if idx % 2 == 1:
            # Inside markdown link or inline code: only clean visible label of markdown links
            if part.startswith("[") and "](" in part:
                sep = part.index("](")
                label = part[1:sep]
                target = part[sep:]
                label = clean_prose_segment(label)
                out.append(f"[{label}{target}")
            else:
                out.append(part)
        else:
            out.append(clean_prose_segment(part))
    return "".join(out)


def clean_prose_segment(seg: str) -> str:
    s = seg
    s = re.sub(r"MASTER ADMIN CMS TỔNG 360°?", "HỆ THỐNG QUẢN TRỊ HỌC LIỆU VÀ HỒ SƠ", s)
    s = re.sub(r"GAME GIỌNG NÓI 4D", "TRÒ CHƠI TƯƠNG TÁC GIỌNG NÓI", s)
    s = re.sub(r"GAME 4D", "TRÒ CHƠI GIỌNG NÓI", s)
    s = re.sub(r"Master Admin CMS Tổng 360°?", "Hệ thống Quản trị Học liệu & Hồ sơ", s)
    s = re.sub(r"Master Admin CMS 360°?", "Hệ thống Quản trị Học liệu & Hồ sơ", s)
    s = re.sub(r"Admin CMS 360°?", "Hệ thống Quản trị Học liệu & Hồ sơ", s)
    s = re.sub(r"360°", "toàn diện", s)
    s = re.sub(r"Hệ thống Hệ thống", "Hệ thống", s)
    s = re.sub(r"hệ thống Hệ thống", "Hệ thống", s)
    s = re.sub(r"Hồ sơ 360°?", "Hồ sơ chi tiết", s)
    s = re.sub(r"hồ sơ trẻ 360°?", "hồ sơ chi tiết của trẻ", s)
    s = re.sub(r"hồ sơ 360°?", "hồ sơ chi tiết", s)
    s = re.sub(r"chu trình khép kín 360°?", "chu trình quản lý khép kín", s)
    s = re.sub(r"\(PHIÊN BẢN V3[0-9]\)", "", s)
    s = re.sub(r"phiên bản \*\*V33 — [^*]+\*\* kế thừa kiến trúc nền tảng V30–V32", "kiến trúc đa dịch vụ tích hợp nhận dạng tiếng nói nội bộ và đối chiếu âm vị tiếng Việt", s)
    s = re.sub(r"phiên bản \*\*V30–V33\*\* của ", "", s)
    s = re.sub(r"\bSpeakUp Kids V3[0-9](?:–V3[0-9])?\b", "SpeakUp Kids", s)
    s = re.sub(r"\bphiên bản V3[0-9](?:\.[0-9])?\b", "hệ thống", s)
    s = re.sub(r"\bPhiên bản V3[0-9](?:\.[0-9])?\b", "Hệ thống", s)
    s = re.sub(r"\bDEC-V3[0-5]-\d+\b", "quyết định kiến trúc", s)
    s = re.sub(r"\s+V3[0-5](?:\.[0-9])?(?:–V3[0-5])?\b", "", s)
    s = re.sub(r"\bV3[0-5](?:–V3[0-5])?\s+", "", s)
    s = re.sub(r"\(V3[0-5](?:–V3[0-5])?\)", "", s)
    s = re.sub(r"—\s*V3[0-5]\)", ")", s)
    s = re.sub(r"Game Giọng nói 4D", "Trò chơi Tương tác Giọng nói", s)
    s = re.sub(r"Game 4D", "Trò chơi Giọng nói", s)
    s = re.sub(r"3 trò chơi 4D", "3 trò chơi tương tác giọng nói", s)
    s = re.sub(r"Trò chơi 4D", "Trò chơi Giọng nói", s)
    s = re.sub(r"\b4D\b", "trực quan", s)
    s = re.sub(r"582 học liệu", "610 học liệu", s)
    s = re.sub(r"582 bài", "610 bài", s)
    s = re.sub(r"  +", " ", s)
    return s


def process_file(md_path: Path) -> None:
    text = unicodedata.normalize("NFC", md_path.read_text(encoding="utf-8"))
    lines = text.splitlines()
    in_fence = False
    cleaned_lines: list[str] = []
    for line in lines:
        if line.strip().startswith("```"):
            in_fence = not in_fence
            cleaned_lines.append(line)
            continue
        if in_fence:
            # Inside mermaid blocks, clean V3x / 360 / 4D labels gently too
            mline = line.replace("Master Admin CMS 360", "Quản trị Học liệu & Hồ sơ")
            mline = mline.replace("Game 4D", "Trò chơi Giọng nói")
            mline = re.sub(r"\s+V3[0-5]\b", "", mline)
            cleaned_lines.append(mline)
        else:
            cleaned = clean_outside_links_and_code(line)
            cleaned = cleaned.replace("`582` học liệu", "`610` học liệu").replace("`582` bài", "`610` bài")
            cleaned_lines.append(cleaned.rstrip())
    final_text = unicodedata.normalize("NFC", "\n".join(cleaned_lines) + "\n")
    md_path.write_text(final_text, encoding="utf-8")


def main() -> None:
    for p in sorted(THESIS_DIR.glob("*.md")):
        process_file(p)
        print(f"Cleaned {p.name}: {p.stat().st_size} bytes")


if __name__ == "__main__":
    main()
