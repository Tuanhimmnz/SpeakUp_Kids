from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import struct
import subprocess
import unicodedata

from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Inches, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[1]

# Main 6 chapters in academic order, followed by Progress Report as Appendix A
CHAPTER_RENDER_ORDER = [
    ("CHUONG-1-TONG-QUAN-DE-TAI.md", "1"),
    ("CHUONG-2-CO-SO-LY-THUYET-NGU-AM-VA-PHOWHISPER.md", "2"),
    ("CHUONG-3-PHAN-TICH-THIET-KE-HE-THONG-VA-GAME-4D.md", "3"),
    ("CHUONG-4-HIEN-THUC-HOA-SAN-PHAM-VA-ADMIN-CMS.md", "4"),
    ("CHUONG-5-THUC-NGHIEM-KIEM-THU-VA-DANH-GIA.md", "5"),
    ("CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md", "6"),
    ("00-TIEN-DO-THUC-HIEN-DU-AN.md", "PL"),
]

CHAPTER_FILES = [name for name, _ in CHAPTER_RENDER_ORDER]

SCREENSHOT_FIGURES = [
    ("v30_01_guest_home_4d.png", "Giao diện Trang chủ SpeakUp Kids (1440×900) với thông điệp đời thường, thẻ nghe & thử ngay cặp âm 'Nón lá — Lá non' và 1 nút hành động chính."),
    ("v30_02_guest_mobile_390.png", "Giao diện đáp ứng trên điện thoại di động (390×844) đạt 10/10 cổng bố cục tự động, vùng chạm chuẩn và không tràn ngang (0px)."),
    ("v30_03_practice_mouth_4d.png", "Màn hình Luyện nói tập trung của trẻ (từ mục tiêu cỡ lớn, nút thu âm trung tâm, ẩn điểm số phán xét) kèm hướng dẫn khẩu hình & gương soi cục bộ."),
    ("v30_04_5stage_map_4d.png", "Bản đồ Phiêu lưu 5 Chặng học với linh vật Chim Chích đồng hành và thanh điều hướng tinh gọn cho trẻ mầm non."),
    ("v30_05_games_hub_4d.png", "Góc Trò chơi Luyện nói mặc định chế độ máy nghe bé nói trực tiếp qua bộ chấm âm vị ONNX và mô hình PhoWhisper nội bộ."),
    ("v30_06_game_g1_nonla_4d.png", "Trò chơi G1: Phi Đội Nón Lá L/N với hai đám mây hệ quả tự nhiên, chấm đối chiếu cặp tối thiểu mù và hướng dẫn đặt đầu lưỡi."),
    ("v35_14_g1_l0_listening.png", "Bậc L0 Đôi tai Nón Lá: trẻ nghe và chạm chọn 1 trong 2 đám mây tranh lớn (micro tắt hoàn toàn) để rèn phân biệt thính giác trước khi nói."),
    ("v30_07_game_g2_crystal_4d.png", "Trò chơi G2: Vườn Pha Lê 6 Thanh Điệu vẽ đường nét cao độ F0 theo chuẩn bán âm thích nghi người nói (MPM/NSDF)."),
    ("v30_08_game_g3_story_4d.png", "Trò chơi G3: Truyện Kể Tương Tác (chế độ nhịp điệu không chữ dành cho trẻ mầm non tiền đọc viết 4–6 tuổi)."),
    ("v39_18_g3_branching_story.png", "Trò chơi G3: Truyện Kể Phân Nhánh Làng Quê cho trẻ 7–8 tuổi lựa chọn cốt truyện trực tiếp bằng giọng nói."),
    ("v37_15_nonla_runner_arcade.png", "Chế độ Nói & Nhảy Vượt Cọc (Fast-Partial 2AFC + 0.42x Voice Bullet-Time) phản hồi nhảy tức thời khi trẻ đang phát âm."),
    ("v37_16_diverse_library.png", "Kho Giọng Mẫu 2.606 bài 30 chủ đề hỗ trợ song giọng Bắc – Nam (320 bài) và đối chiếu 10 nhóm âm vị tiếng Việt."),
    ("v39_17_mouth_gym_60fps.png", "Mô-đun Khởi động môi lưỡi 30 giây 60fps (Chong chóng tre · Chuông mũi ngân êm · Đồi sóng sáu thanh)."),
    ("v40_19_syllable_train_drill.png", "Mô-đun Đoàn Tàu Tách Tiếng (SyllableTrainMicroDrill) bóc tách từng toa âm tiết kèm đường cong 6 thanh điệu và ghép nhịp karaoke 0.82x."),
    ("v35_13_guardian_ln_card.png", "Trang Phụ huynh: tùy chọn Giọng gia đình, thẻ tiến bộ L/N tuần này và nút In / Lưu PDF Tóm tắt tuần chuẩn A4."),
    ("v40_20_guardian_phoneme_matrix_10.png", "Ma trận 10 nhóm âm vị tiếng Việt & Ghim trọng tâm luyện hôm nay 1 chạm trên trang Phụ huynh (1.20 màn hình)."),
    ("v30_09_admin_overview.png", "Bảng Quản trị Hệ thống & Học liệu (2.606 bài luyện đã duyệt) hiển thị trạng thái trực tuyến của dịch vụ chấm phát âm và trợ lý cục bộ."),
    ("v30_10_admin_child_360.png", "Hồ sơ chi tiết của trẻ trên trang quản trị với thống kê cặp âm, lịch sử phiên luyện và trình nghe đối chiếu bản thu."),
    ("v31_11_about_and_public_sync.png", "Trang Giới thiệu Sản phẩm 7 chương (/about) đồng bộ số liệu học liệu 5 Bậc, ranh giới phi lâm sàng và tham chiếu 6 đạo luật Việt Nam."),
    ("v31_12_admin_dark_mode.png", "Giao diện Quản trị Hệ thống & Học liệu ở chế độ tối (adult-dark) đạt chuẩn tương phản WCAG 2.2 AA."),
    ("v41_21_voicelab_8group_minimal.png", "Phòng Thử Giọng Nón Lá Đa Nhóm (/voice-lab, 1.61 màn hình) bao phủ 8 nhóm đối lập âm vị tiếng Việt kèm mặt cắt giải phẫu thanh đạo 8 nhóm."),
    ("v41_22_sticker_book_interactive.png", "Kho Bé 5 Thế Giới & Sổ Nhãn Dán 12 Huy Hiệu Tuổi Thơ Việt Tương Tác (1.00 màn hình) mở thẻ kể chuyện văn hóa Việt Nam theo số phiên hoàn thành."),
]

LATEX_REPLACEMENTS = [
    (r"\\approx", "≈"),
    (r"\\leq", "≤"),
    (r"\\le\b", "≤"),
    (r"\\geq", "≥"),
    (r"\\ge\b", "≥"),
    (r"\\neq", "≠"),
    (r"\\in\b", "∈"),
    (r"\\times", "×"),
    (r"\\cdot", "·"),
    (r"\\pm", "±"),
    (r"\\rightarrow", "→"),
    (r"\\to\b", "→"),
    (r"\\leftarrow", "←"),
    (r"\\leftrightarrow", "↔"),
    (r"\\Rightarrow", "⇒"),
    (r"\\sum", "∑"),
    (r"\\prod", "∏"),
    (r"\\log_2", "log₂"),
    (r"\\log_\{10\}", "log₁₀"),
    (r"\\tau", "τ"),
    (r"\\Delta", "Δ"),
    (r"\\alpha\^\*", "α*"),
    (r"\\alpha", "α"),
    (r"\\beta", "β"),
    (r"\\gamma", "γ"),
    (r"\\lambda", "λ"),
    (r"\\mu", "μ"),
    (r"\\sigma", "σ"),
    (r"\\tilde\{f\}_0", "f̃₀"),
    (r"F_\{0,\\text\{median\}\}", "F₀,median"),
    (r"f_0", "f₀"),
    (r"F_0", "F₀"),
    (r"F_1", "F₁"),
    (r"F_2", "F₂"),
    (r"F_3", "F₃"),
    (r"_\{([^}]*)\}", r"_\1"),
    (r"\\text\{([^}]*)\}", r"\1"),
    (r"\\mathrm\{([^}]*)\}", r"\1"),
    (r"\\mathbf\{([^}]*)\}", r"\1"),
    (r"\\frac\{([^}]*)\}\{([^}]*)\}", r"(\1) / (\2)"),
]


def clean_math_expr(expr: str) -> str:
    out = expr.strip().replace("`", "")
    out = re.sub(r"\\begin\{cases\}", "{\n  ", out)
    out = re.sub(r"\\end\{cases\}", "\n}", out)
    out = re.sub(r"\\\\\[[^\]]*\]", "\n  ", out)
    out = re.sub(r"\\\\", "\n  ", out)
    out = out.replace("&", " : ")
    out = re.sub(r"\\texttt\{([^}]*)\}", r"\1", out)
    out = out.replace(r"\_", "_")
    out = out.replace(r"\land", " và ")
    out = out.replace(r"\subseteq", "⊆")
    out = out.replace(r"\quad", "  ")
    out = out.replace(r"\qquad", "    ")
    out = out.replace(r"\,", " ")
    for pattern, repl in LATEX_REPLACEMENTS:
        out = re.sub(pattern, repl, out)
    out = re.sub(r"\\[a-zA-Z]+", "", out)
    out = re.sub(r"[{}]", "", out)
    return unicodedata.normalize("NFC", out.strip())


def set_cell_shading(cell, hex_color: str) -> None:
    shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_color}"/>')
    cell._tc.get_or_add_tcPr().append(shading)


def set_cell_margins(cell, top_dxa: int = 90, bottom_dxa: int = 90, left_dxa: int = 130, right_dxa: int = 130) -> None:
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = OxmlElement("w:tcMar")
    for side, val in (("top", top_dxa), ("bottom", bottom_dxa), ("left", left_dxa), ("right", right_dxa)):
        node = OxmlElement(f"w:{side}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tcMar.append(node)
    tcPr.append(tcMar)


def style_paragraph_box(paragraph, fill_hex: str, border_hex: str) -> None:
    pPr = paragraph._p.get_or_add_pPr()
    shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{fill_hex}"/>')
    pBdr = parse_xml(
        f'<w:pBdr {nsdecls("w")}>'
        f'<w:left w:val="single" w:sz="18" w:space="8" w:color="{border_hex}"/>'
        f'<w:top w:val="single" w:sz="4" w:space="4" w:color="CBD5E1"/>'
        f'<w:right w:val="single" w:sz="4" w:space="4" w:color="CBD5E1"/>'
        f'<w:bottom w:val="single" w:sz="4" w:space="4" w:color="CBD5E1"/>'
        f"</w:pBdr>"
    )
    pPr.append(shd)
    pPr.append(pBdr)


def add_page_number_footer(section) -> None:
    section.different_first_page_header_footer = True
    footer = section.footer
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    r1 = p.add_run("Đồ án Tốt nghiệp Đại học — Hệ thống SpeakUp Kids   |   Trang ")
    r1.font.name = "Times New Roman"
    r1.font.size = Pt(10)
    r1.font.color.rgb = RGBColor(0x47, 0x55, 0x69)

    fldSimple = OxmlElement("w:fldSimple")
    fldSimple.set(qn("w:instr"), "PAGE")
    p._p.append(fldSimple)


def configure_styles(doc: Document) -> None:
    for section in doc.sections:
        section.page_width = Cm(21.0)
        section.page_height = Cm(29.7)
        section.top_margin = Cm(2.0)
        section.bottom_margin = Cm(2.0)
        section.left_margin = Cm(3.0)
        section.right_margin = Cm(1.5)
        add_page_number_footer(section)

    normal = doc.styles["Normal"]
    normal.font.name = "Times New Roman"
    normal.font.size = Pt(13)
    normal.font.color.rgb = RGBColor(0x0F, 0x17, 0x2A)
    normal.paragraph_format.line_spacing = 1.35
    normal.paragraph_format.space_after = Pt(6)

    for level, size_pt, color_rgb, space_before, space_after in (
        (1, 16, RGBColor(0x0F, 0x29, 0x4A), 14, 8),
        (2, 14, RGBColor(0x1E, 0x3A, 0x5F), 12, 6),
        (3, 13, RGBColor(0x1E, 0x40, 0xAF), 10, 4),
        (4, 13, RGBColor(0x33, 0x41, 0x55), 8, 4),
    ):
        style = doc.styles[f"Heading {level}"]
        style.font.name = "Times New Roman"
        style.font.size = Pt(size_pt)
        style.font.bold = True
        style.font.italic = level == 4
        style.font.color.rgb = color_rgb
        style.paragraph_format.space_before = Pt(space_before)
        style.paragraph_format.space_after = Pt(space_after)
        style.paragraph_format.keep_with_next = True


OUTER_TOKEN_RE = re.compile(
    r"(\*\*(?:`[^`]*`|\$[^$\n]+\$|\*(?!\*)|[^*`$])+\*\*|`[^`]+`|\$[^$\n]+\$|\[[^\]]+\]\([^)]+\)|\*(?:`[^`]*`|\$[^$\n]+\$|[^*\n`$])+\*)"
)


def _add_plain_run(
    paragraph,
    content: str,
    *,
    bold: bool,
    italic: bool,
    color: RGBColor | None,
) -> None:
    cleaned = content.replace("`", "")
    if not cleaned:
        return
    r = paragraph.add_run(unicodedata.normalize("NFC", cleaned))
    r.font.name = "Times New Roman"
    if bold:
        r.bold = True
    if italic:
        r.italic = True
    if color is not None:
        r.font.color.rgb = color


def append_formatted_runs(
    paragraph,
    text: str,
    base_bold: bool = False,
    base_color: RGBColor | None = None,
    base_italic: bool = False,
) -> None:
    normalized = unicodedata.normalize("NFC", text)
    pos = 0
    for match in OUTER_TOKEN_RE.finditer(normalized):
        if match.start() > pos:
            _add_plain_run(
                paragraph,
                normalized[pos : match.start()],
                bold=base_bold,
                italic=base_italic,
                color=base_color,
            )

        token = match.group(0)
        if token.startswith("**") and token.endswith("**") and len(token) >= 4:
            append_formatted_runs(
                paragraph,
                token[2:-2],
                base_bold=True,
                base_color=base_color,
                base_italic=base_italic,
            )
        elif token.startswith("`") and token.endswith("`") and len(token) >= 2:
            code_txt = token[1:-1].replace("`", "")
            r = paragraph.add_run(unicodedata.normalize("NFC", code_txt))
            r.font.name = "Consolas"
            r.font.size = Pt(10.5)
            r.font.color.rgb = base_color if base_color is not None else RGBColor(0x0F, 0x4C, 0x81)
            if base_bold:
                r.bold = True
            if base_italic:
                r.italic = True
        elif token.startswith("$") and token.endswith("$") and len(token) >= 2:
            r = paragraph.add_run(clean_math_expr(token[1:-1]).replace("`", ""))
            r.font.name = "Cambria Math"
            r.italic = True
            if base_bold:
                r.bold = True
            if base_color is not None:
                r.font.color.rgb = base_color
        elif token.startswith("[") and "](" in token and token.endswith(")"):
            label = token[1 : token.index("](")]
            append_formatted_runs(
                paragraph,
                label,
                base_bold=base_bold,
                base_color=base_color if base_color is not None else RGBColor(0x1D, 0x4E, 0xD8),
                base_italic=base_italic,
            )
        elif token.startswith("*") and token.endswith("*") and len(token) >= 2:
            append_formatted_runs(
                paragraph,
                token[1:-1],
                base_bold=base_bold,
                base_color=base_color,
                base_italic=True,
            )
        pos = match.end()

    if pos < len(normalized):
        _add_plain_run(
            paragraph,
            normalized[pos:],
            bold=base_bold,
            italic=base_italic,
            color=base_color,
        )


def parse_markdown_blocks(markdown_text: str) -> list[dict]:
    normalized = unicodedata.normalize("NFC", markdown_text)
    lines = normalized.splitlines()
    blocks: list[dict] = []
    i = 0
    n = len(lines)

    while i < n:
        raw_line = lines[i]
        stripped = raw_line.strip()

        if not stripped or re.fullmatch(r"---+", stripped):
            i += 1
            continue

        if stripped.startswith("```"):
            lang = stripped[3:].strip().lower()
            i += 1
            code_lines: list[str] = []
            while i < n and not lines[i].strip().startswith("```"):
                code_lines.append(lines[i])
                i += 1
            if i < n:
                i += 1
            blocks.append({"type": "code", "lang": lang, "text": "\n".join(code_lines).rstrip()})
            continue

        if stripped.startswith("$$"):
            if stripped.endswith("$$") and len(stripped) > 4:
                blocks.append({"type": "math", "text": stripped[2:-2].strip()})
                i += 1
                continue
            first_part = stripped[2:].strip()
            math_lines: list[str] = [first_part] if first_part else []
            i += 1
            while i < n:
                cur = lines[i].strip()
                if cur == "$$":
                    i += 1
                    break
                if cur.endswith("$$"):
                    tail = cur[:-2].strip()
                    if tail:
                        math_lines.append(tail)
                    i += 1
                    break
                if cur.startswith("$$"):
                    tail = cur[2:].strip()
                    if tail:
                        math_lines.append(tail)
                    i += 1
                    break
                math_lines.append(cur)
                i += 1
            blocks.append({"type": "math", "text": " ".join(math_lines)})
            continue

        heading_match = re.match(r"^(#{1,4})\s+(.*)$", stripped)
        if heading_match:
            blocks.append(
                {
                    "type": "heading",
                    "level": len(heading_match.group(1)),
                    "text": heading_match.group(2).strip(),
                }
            )
            i += 1
            continue

        if stripped.startswith("|") and stripped.endswith("|"):
            table_lines: list[str] = []
            while i < n and lines[i].strip().startswith("|") and lines[i].strip().endswith("|"):
                table_lines.append(lines[i].strip())
                i += 1
            rows: list[list[str]] = []
            for idx, tline in enumerate(table_lines):
                cells = [c.strip().replace("<br>", "\n").replace("<br/>", "\n") for c in tline.strip("|").split("|")]
                if idx == 1 and all(re.fullmatch(r"[-:\s]+", c) for c in cells):
                    continue
                rows.append(cells)
            if rows:
                blocks.append({"type": "table", "rows": rows})
            continue

        if stripped.startswith(">"):
            quote_lines: list[str] = []
            while i < n and lines[i].strip().startswith(">"):
                qtext = re.sub(r"^>\s*", "", lines[i].strip())
                qtext = re.sub(r"^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*", "", qtext)
                if qtext:
                    quote_lines.append(qtext)
                i += 1
            if quote_lines:
                blocks.append({"type": "quote", "text": " ".join(quote_lines)})
            continue

        bullet_match = re.match(r"^[-*]\s+(.*)$", stripped)
        if bullet_match:
            blocks.append({"type": "bullet", "text": bullet_match.group(1).strip()})
            i += 1
            continue

        num_match = re.match(r"^(\d+\.)\s+(.*)$", stripped)
        if num_match:
            blocks.append(
                {
                    "type": "numbered",
                    "prefix": num_match.group(1),
                    "text": num_match.group(2).strip(),
                }
            )
            i += 1
            continue

        para_lines = [stripped]
        i += 1
        while i < n:
            peek = lines[i].strip()
            if (
                not peek
                or re.fullmatch(r"---+", peek)
                or peek.startswith("```")
                or peek.startswith("$$")
                or re.match(r"^(#{1,4})\s+", peek)
                or (peek.startswith("|") and peek.endswith("|"))
                or peek.startswith(">")
                or re.match(r"^[-*]\s+", peek)
                or re.match(r"^\d+\.\s+", peek)
            ):
                break
            para_lines.append(peek)
            i += 1
        blocks.append({"type": "paragraph", "text": " ".join(para_lines)})

    return blocks


def read_png_dimensions(png_path: Path) -> tuple[int, int]:
    raw = png_path.read_bytes()
    if len(raw) < 24 or raw[:8] != b"\x89PNG\r\n\x1a\n":
        return (1200, 700)
    w, h = struct.unpack(">II", raw[16:24])
    return (max(w, 1), max(h, 1))


def add_scaled_picture(doc: Document, png_path: Path, caption: str, max_w_in: float = 5.8, max_h_in: float = 6.6) -> None:
    px_w, px_h = read_png_dimensions(png_path)
    aspect = px_w / px_h
    width_in = max_w_in
    height_in = width_in / aspect
    if height_in > max_h_in:
        height_in = max_h_in
        width_in = height_in * aspect

    pic_p = doc.add_paragraph()
    pic_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pic_p.paragraph_format.space_before = Pt(6)
    pic_p.paragraph_format.space_after = Pt(3)
    pic_p.paragraph_format.keep_with_next = True
    run = pic_p.add_run()
    run.add_picture(str(png_path), width=Inches(width_in))

    cap_p = doc.add_paragraph()
    cap_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    cap_p.paragraph_format.space_after = Pt(10)
    r_cap = cap_p.add_run(unicodedata.normalize("NFC", caption.replace("`", "")))
    r_cap.font.name = "Times New Roman"
    r_cap.italic = True
    r_cap.font.size = Pt(11.5)
    r_cap.font.color.rgb = RGBColor(0x33, 0x41, 0x55)


def render_all_mermaid_diagrams(chapter_blocks_list: list[tuple[str, str, list[dict]]]) -> dict[str, Path]:
    cache_dir = ROOT / ".cache" / "thesis-diagrams"
    cache_dir.mkdir(parents=True, exist_ok=True)
    pending_items: list[dict] = []
    diagram_map: dict[str, Path] = {}

    for chapter_name, _, blocks in chapter_blocks_list:
        for b_idx, block in enumerate(blocks):
            if block["type"] == "code" and block["lang"] == "mermaid":
                key = f"{chapter_name}:{b_idx}"
                digest = hashlib.sha256(block["text"].encode("utf-8")).hexdigest()[:16]
                out_png = cache_dir / f"mmd_{digest}.png"
                diagram_map[key] = out_png
                if not out_png.is_file() or out_png.stat().st_size < 1024:
                    pending_items.append(
                        {
                            "id": key,
                            "code": block["text"],
                            "outPath": str(out_png),
                        }
                    )

    if pending_items:
        spec_path = cache_dir / "render-spec.json"
        res_path = cache_dir / "render-result.json"
        spec_path.write_text(
            json.dumps(
                {
                    "cacheDir": str(cache_dir),
                    "resultPath": str(res_path),
                    "items": pending_items,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )
        renderer = ROOT / "scripts" / "thesis" / "render-mermaid.mjs"
        proc = subprocess.run(
            ["node", str(renderer), str(spec_path)],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"Mermaid PNG rendering failed:\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}")

    return diagram_map


def infer_mermaid_caption(code_text: str, last_heading: str, chap_prefix: str, fig_num: int) -> str:
    clean_heading = re.sub(r"^\d+(?:\.\d+)*\.?\s*", "", last_heading).replace("`", "").strip()
    first_line = code_text.strip().splitlines()[0].strip() if code_text.strip() else ""
    kind = "Sơ đồ kiến trúc"
    if first_line.startswith("sequenceDiagram"):
        kind = "Biểu đồ tuần tự"
    elif first_line.startswith("erDiagram"):
        kind = "Lược đồ thực thể liên kết (ERD)"
    elif first_line.startswith("stateDiagram"):
        kind = "Biểu đồ máy trạng thái"
    elif first_line.startswith("flowchart") or first_line.startswith("graph"):
        kind = "Sơ đồ luồng"
    if clean_heading:
        return f"Hình {chap_prefix}.{fig_num} — {kind}: {clean_heading}."
    return f"Hình {chap_prefix}.{fig_num} — {kind} minh họa trong thuyết minh."


def add_cover_and_frontmatter(doc: Document) -> None:
    # 1. Framed University Cover Page
    frame_tbl = doc.add_table(rows=1, cols=1)
    frame_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    cell = frame_tbl.rows[0].cells[0]
    set_cell_margins(cell, top_dxa=360, bottom_dxa=360, left_dxa=320, right_dxa=320)
    tcPr = cell._tc.get_or_add_tcPr()
    tcBorders = parse_xml(
        f'<w:tcBorders {nsdecls("w")}>'
        f'<w:top w:val="double" w:sz="12" w:space="4" w:color="0F294A"/>'
        f'<w:left w:val="double" w:sz="12" w:space="4" w:color="0F294A"/>'
        f'<w:bottom w:val="double" w:sz="12" w:space="4" w:color="0F294A"/>'
        f'<w:right w:val="double" w:sz="12" w:space="4" w:color="0F294A"/>'
        f"</w:tcBorders>"
    )
    tcPr.append(tcBorders)

    p_top = cell.paragraphs[0]
    p_top.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_top.paragraph_format.space_after = Pt(4)
    r_ministry = p_top.add_run(
        "BỘ GIÁO DỤC VÀ ĐÀO TẠO\n"
        "TRƯỜNG ĐẠI HỌC ĐẠI NAM\n"
        "KHOA CÔNG NGHỆ THÔNG TIN"
    )
    r_ministry.font.name = "Times New Roman"
    r_ministry.bold = True
    r_ministry.font.size = Pt(15)
    r_ministry.font.color.rgb = RGBColor(0x0F, 0x29, 0x4A)

    p_line = cell.add_paragraph()
    p_line.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_line.paragraph_format.space_after = Pt(36)
    r_line = p_line.add_run("─────────────────────── ✦ ───────────────────────")
    r_line.font.name = "Times New Roman"
    r_line.font.size = Pt(11)
    r_line.font.color.rgb = RGBColor(0x1E, 0x3A, 0x5F)

    p_student_top = cell.add_paragraph()
    p_student_top.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_student_top.paragraph_format.space_after = Pt(28)
    r_st_top = p_student_top.add_run("DƯƠNG TRỌNG TUẤN")
    r_st_top.font.name = "Times New Roman"
    r_st_top.bold = True
    r_st_top.font.size = Pt(14)

    p_kind = cell.add_paragraph()
    p_kind.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_kind.paragraph_format.space_after = Pt(18)
    r_kind = p_kind.add_run("ĐỒ ÁN TỐT NGHIỆP ĐẠI HỌC\nNGÀNH CÔNG NGHỆ THÔNG TIN")
    r_kind.font.name = "Times New Roman"
    r_kind.bold = True
    r_kind.font.size = Pt(16)
    r_kind.font.color.rgb = RGBColor(0x0F, 0x29, 0x4A)

    p_title = cell.add_paragraph()
    p_title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_title.paragraph_format.line_spacing = 1.4
    p_title.paragraph_format.space_before = Pt(14)
    p_title.paragraph_format.space_after = Pt(42)
    r_title = p_title.add_run(
        "XÂY DỰNG NỀN TẢNG LUYỆN NÓI TƯƠNG TÁC\n"
        "VÀ THEO DÕI TIẾN BỘ CHO TRẺ GẶP KHÓ KHĂN\n"
        "TRONG PHÁT TRIỂN NGÔN NGỮ"
    )
    r_title.font.name = "Times New Roman"
    r_title.bold = True
    r_title.font.size = Pt(15)
    r_title.font.color.rgb = RGBColor(0x0F, 0x29, 0x4A)

    p_info = cell.add_paragraph()
    p_info.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p_info.paragraph_format.left_indent = Cm(2.2)
    p_info.paragraph_format.line_spacing = 1.5
    p_info.paragraph_format.space_after = Pt(54)
    append_formatted_runs(
        p_info,
        "**Giảng viên hướng dẫn:**   ThS. Lê Tuấn Anh\n"
        "**Sinh viên thực hiện:**     Dương Trọng Tuấn\n"
        "**Mã số sinh viên:**           1771020715\n"
        "**Lớp / Khóa đào tạo:**     CNTT 17-08 — Khóa 17 (2023–2027)",
    )

    p_city = cell.add_paragraph()
    p_city.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_city.paragraph_format.space_after = Pt(6)
    r_city = p_city.add_run("HÀ NỘI — NĂM 2026")
    r_city.font.name = "Times New Roman"
    r_city.bold = True
    r_city.font.size = Pt(12.5)
    r_city.font.color.rgb = RGBColor(0x0F, 0x29, 0x4A)

    doc.add_page_break()

    # 2. Advisor & Reviewer Evaluation Sheet
    doc.add_heading("PHIẾU NHẬN XÉT CỦA GIẢNG VIÊN HƯỚNG DẪN VÀ GIẢNG VIÊN PHẢN BIỆN", level=1)
    eval_rows = [
        ["Hạng mục đánh giá", "Nội dung nhận xét và chữ ký xác nhận"],
        [
            "1. Nhận xét của Giảng viên hướng dẫn",
            "Tinh thần, thái độ làm việc và mức độ hoàn thành mục tiêu đề tài:\n\n\n\n"
            "Điểm đề nghị: .................... / 10\n"
            "Ngày ...... tháng ...... năm 2026 — Chữ ký Giảng viên hướng dẫn:",
        ],
        [
            "2. Nhận xét của Giảng viên phản biện",
            "Giá trị khoa học, tính thực tiễn của sản phẩm và chất lượng cuốn thuyết minh:\n\n\n\n"
            "Điểm đề nghị: .................... / 10\n"
            "Ngày ...... tháng ...... năm 2026 — Chữ ký Giảng viên phản biện:",
        ],
    ]
    render_table(doc, eval_rows)

    doc.add_page_break()

    # 3. Pledge & Acknowledgements
    doc.add_heading("LỜI CAM ĐOAN", level=1)
    pledge_items = [
        "Tôi xin cam đoan cuốn thuyết minh Đồ án Tốt nghiệp với đề tài \"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ\" (hệ thống sản phẩm SpeakUp Kids v2.9.0) là kết quả nghiên cứu, phân tích thiết kế và lập trình trung thực của cá nhân tôi (Dương Trọng Tuấn — MSV 1771020715, Lớp CNTT 17-08) dưới sự hướng dẫn khoa học của ThS. Lê Tuấn Anh.",
        "Hệ thống tuân thủ nghiêm ngặt Luật Trẻ em số 102/2016/QH13, Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 và Nghị định số 356/2025/NĐ-CP: tuyệt đối không thu thập trái phép hay sử dụng giọng nói trẻ em thật chưa qua phê duyệt đạo đức để huấn luyện mô hình (childConsentFieldDataUsed = false, childDataUsed = false). Mọi chỉ số thực nghiệm đều phân tách minh bạch giữa kiểm chứng kỹ thuật trên tập dữ liệu bất giao người nói (VERIFIED_LOCAL) và kiểm định lâm sàng thực địa trên trẻ em (G5-01, G5-03 = NOT_VERIFIED; nhánh PhoWhisper giữ calibrated = false).",
    ]
    for item in pledge_items:
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        p.paragraph_format.first_line_indent = Cm(0.75)
        append_formatted_runs(p, item)

    doc.add_heading("LỜI CẢM ƠN", level=1)
    thanks_p = doc.add_paragraph()
    thanks_p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    thanks_p.paragraph_format.first_line_indent = Cm(0.75)
    append_formatted_runs(
        thanks_p,
        "Em xin bày tỏ lòng biết ơn chân thành tới Quý Thầy Cô trong Khoa Công nghệ Thông tin đã truyền đạt nền tảng kiến thức quý báu suốt quá trình học tập tại trường. Đặc biệt, em xin gửi lời cảm ơn sâu sắc tới Giảng viên hướng dẫn đã tận tình định hướng phương pháp nghiên cứu, góp ý chuyên môn và rà soát tính trung thực học thuật để đồ án được hoàn thiện trọn vẹn.",
    )

    doc.add_page_break()

    # 4. Vietnamese & English Abstracts + Abbreviations
    doc.add_heading("TÓM TẮT ĐỒ ÁN", level=1)
    vi_abs = doc.add_paragraph()
    vi_abs.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    vi_abs.paragraph_format.first_line_indent = Cm(0.75)
    append_formatted_runs(
        vi_abs,
        "Đồ án nghiên cứu và xây dựng **SpeakUp Kids (v2.9.0)** — nền tảng đa bề mặt chuẩn sản xuất (Web Next.js 16.5.1 không chế độ demo với tách gói SSR-safe `next/dynamic`, hỗ trợ WAI-ARIA `aria-live`, phím tắt, nạp trước âm thanh dự đoán, giữ bền tốc độ nghe chậm `0,78×`/`0,8×` & bảo toàn cao độ `preservesPitch` qua `onloadedmetadata`, bảng lộ trình bài học `PracticePlanPanel` đủ `10` nhóm âm vị, cắt khoảng trắng địa chỉ thư điện tử & đếm ngược gửi lại OTP `60` giây trên `AdultAuthPanel`, ước lượng cao độ `MPM` luồng chính không cấp phát tăng tốc `4,0×`, công tắc nghe chậm `0,8×` dùng thử nhanh trên trang chủ, và ứng dụng di động React Native / Expo đồng bộ TypeScript 6.0, mục tiêu chạm chuẩn trợ năng `>= 48dp`, phân loại mã lỗi HTTP qua proxy ngược không trả JSON, thông báo tiếng Việt điềm tĩnh cho OTP/xác thực/tải tệp, ghi chú phương ngữ gia đình `dialectNoteVi` trên kế hoạch tối nay, đếm ngược gửi lại OTP `60` giây & làm sạch mã dán, trợ năng tiến trình nhấn giữ `ParentGatePrompt` + xếp nhãn dán đã mở lên trước trên `StickerAlbumCard`, khóa cổng phụ huynh `ParentGatePrompt` chặt chẽ trong phiên trẻ em & tự khóa lại khi xuống nền `AppState`, đồng bộ gợi ý đồng hành 10 nhóm âm/phương ngữ cho người lớn, bộ đệm danh mục & bộ bài luyện trẻ em công khai ngoại tuyến không dữ liệu định danh `offline-catalog-cache.ts`, viên chọn nhánh truyện tương tác `storyBranches` & lời khích lệ nhịp câu trên `G3`, khôi phục micro 1 chạm sau ngắt cuộc gọi/âm thanh hệ điều hành `recoverAfterAudioInterruption`, hàng đợi RAM chống đua `MobilePendingDailyTurnQueue`, thẻ `MobileTonightPlanCard` phát mẫu Bắc `16 kHz` 1 chạm + `0,8×`, vòng *Ôn lại từ chưa tròn*, bắt chữ giọng nói `WORD_RAIN`, game thứ 5 *Nhảy Nón Lá* `NON_LA_JUMP`, phát chậm `0,78×` trên `G1..G3` cùng nghe chậm `0,8×/1,0×` lượt thu chưa rõ trên Mobile, bao phủ **98 thao tác OpenAPI 3.0.3** trên **27 mô hình dữ liệu Prisma PostgreSQL (+ perf_composite_indexes, bộ đệm danh mục `O(1)` TTL 30s, hỗ trợ `WAVE_FORMAT_EXTENSIBLE` `0xFFFE`, rào chống chèn mã SVG & bộ đệm LRU `512` mục tài nguyên công khai, che giấu `Cookie`/`Set-Cookie` & khóa bí mật trong nhật ký, thu hồi chủ động bộ đệm hạn mức ngày Việt Nam qua nửa đêm `Asia/Ho_Chi_Minh`, làm sạch ký tự điều khiển `CR/LF` tiêu đề SMTP, báo cáo tiến bộ một lượt `O(N)`, gợi ý bài học một lượt `O(E + S)` nhanh gấp `50×–150×`, thu gọn định kỳ có biên `pruneExpiredAuthArtifacts` `take: 500` & truyền phát âm thanh phân mảnh `Range`/`ETag` giới hạn bộ nhớ)**, đạt **407/407 bài kiểm thử Monorepo**, **142/142 bài kiểm thử Mobile**, **161/161 bài kiểm thử Python giọng nói (+ 47/47 bài kiểm thử kịch bản Python)** và **18/18 khung nhìn E2E Desktop & Mobile**, vận hành trực tuyến qua HTTPS tại https://speakup.160-250-133-168.sslip.io) hỗ trợ trẻ em Việt Nam từ 4 đến 8 tuổi rèn luyện phát âm và giao tiếp tiếng Việt tại gia đình. Hệ thống chuẩn hóa chính tả tiếng Việt dùng chung (`òa/oà`, `ủy/uỷ`, `óe/oé`, `khỏe/khoẻ`, `thúy/thuý`, `quý/qúy`, `gía/giá`, `xoài/xòai`, `khuỷu/khủyu`, phân biệt rạch ròi `\"gì\"` và `\"gi\"`), hội tụ định dạng nhãn âm vị G2P chuẩn chính tả học đường (`formatVietnameseG2pUnitDisplay` song hành 1-đối-1 cùng `format_vietnamese_g2p_unit_display` và bộ đệm `@lru_cache(2048)` CTC trong `g2p_north.py`, hợp đồng nhịp điệu có định kiểu `PronunciationProsodySummarySchema`), tước bỏ ký tự ẩn độ rộng không & gạch nối mềm chống vượt rào từ cấm bề mặt trẻ (`stripInvisibleFormatChars`), bộ khớp thuần 10 nhóm âm vị chuẩn tắc `matchesCanonicalPhonemeGroup10` cùng gợi ý đồng hành âm vị đủ 10 nhóm + âm cuối + phương ngữ/tiếng mẹ đẻ và huấn luyện nhịp đồng đọc câu/truyện Bậc 4–5 (`buildParentProsodyAndPacingTip`) từ nguồn duy nhất `@speakup/contracts` xuyên suốt `g2p_north.py`, API (nhận diện truy vấn lọc âm cuối, cặp `hỏi/ngã` & 6 cặp từ vùng miền), `/hoc`, `/voice-lab`, `/library` (nghe đối âm `Mẫu ↔ Đối` 1 chạm & đồng bộ URL chia sẻ bộ lọc), `OnboardingWizard` 10 nhóm âm, `AdventureMapView`, `SyllableTrainDrill` đồng bộ thời lượng âm thanh và Mobile; tích hợp giáo trình ngữ âm 5 bậc gồm **2.606 / 2.606 bài luyện đã duyệt hợp lệ 16 kHz** phủ **10 nhóm đối lập âm vị** (**320 bài song giọng Bắc – Nam**, **350 cặp đối âm hai chiều**, **56 truyện kể phân nhánh**), lộ trình học hằng ngày **/hoc** (mặc định không chữ cho trẻ 4–6 tuổi, nhịp 3 phách cụm từ *Nhịp mở · Nhịp nối · Nhịp ngân*, nút nghe đối chiếu cặp âm 1 chạm, hàng đợi RAM `HocPendingDailyTurnQueue`, **Gương khẩu hình tại máy RAM-only**, **SVG giải phẫu mặt cắt dọc đủ 10/10 nhóm âm gồm `c/k/q`**, **Mouth Gym chuẩn hóa cao độ trượt 12 khung**, vòng cuối bài **Ôn lại từ chưa tròn (+5 XP)**, **Gương giọng tự thân 0,8×**, **3 nhiệm vụ nhỏ mỗi ngày**, *Giỏ thẻ nhớ lâu* **Leitner 5 hộp (1/2/4/7/14 ngày)**, **Chuỗi ngày Nhân văn**, **Ghi chú hỗ trợ tiếng mẹ đẻ vùng cao Zero-PII** và phản hồi tô màu 3 phần âm tiết **Âm đầu · Vần & Âm cuối · Thanh điệu**). Trọng tâm xử lý tiếng nói là bộ chấm âm vị và 6 thanh điệu Bắc Bộ **wav2vec2-vi-north-pron-v2 (int8 ONNX phi khóa song song 1,59× + Bộ Đệm `@lru_cache(2048)` CTC G2P + Vòng Đệm Đo Độ Trễ `pronTelemetry` `P50/P95` & `MODEL_BUSY` (`maxlen = 128`) Trên `GET /ready` + Giải mã Nhanh WAV Đa Định Dạng `24-bit PCM` / `32-bit IEEE float` / `32–48 kHz` FIR Blackman 31-tap Không Qua PyAV Nhanh Gấp `5,1×` + CTC Forced Alignment + GOP + DSP-Fused Competitor LLR v2.1 + Vector Hóa Lô CTC v2.2 tăng tốc 3,4×–3,9× + Tiền xử lý Chống Nhiễu, Khử Vang Lớp Học, Đo Nhịp Điệu & Hình Dạng Đường Nét F0 6 Thanh `v2.3.0–v2.9.0` [khử xung `< 8 ms` + lọc lược hài nguồn xung `50/60 Hz` bậc `1..5×` + cổng phổ Wiener nhiễu quạt `< 4,2 kHz` + liftering khử đuôi vang lớp học có điều kiện `RT60_est >= 240 ms` + vùng đệm nháp FFT/tự tương quan F0 theo luồng giảm `78,9%` cấp phát đỉnh NumPy + đo nhịp điệu câu nói `< 0,15 ms` `compute_utterance_prosody` kèm gắn nhãn hình dạng đường nét F0 6 thanh không đổi phán quyết `syllableContourShapes` + HPF 70 Hz + AGC mềm + Limiter 1 dB, giữ tuyệt đối `0/94` sai khác & `0,000000` lệch mẫu/biên/F0 trên `val` & `val_eval` sạch, phục hồi `F1` giọng nhỏ + xung lên `0,8687`, nhiễu nguồn SMPS lên `0,8687`, nhiễu quạt `18 dB` lên `0,8317` và vang lớp học `RT60 = 350 ms` từ `0,7788 → 0,8491`] + 1D Viterbi F0 + Child-VTLN, 0 PyTorch runtime)** được bảo vệ bởi cổng nghiệm thu mù đơn lần chống rò rỉ tập test (giữ nguyên `calibration.json` SHA-256 `30e483c2…` & `tone_classifier.onnx` `8190cd7a…`) và hợp nhất trên toàn bộ **5 Trò chơi Giọng nói (G1..G5, có nghe chậm `0,78×`/`0,8×`, dải giai điệu 6 thanh mục tiêu trên `G2`, nạp trước nhánh truyện & gợi mở đối thoại PEER trên `G3`) + /hoc + /voice-lab**, đạt trên tập kiểm thử đóng băng mù **PER = 9,95%**, **độ chính xác 6 thanh = 91,25%**, **overallMispronunciationF1 = 0,8986 (+19,05 điểm phần trăm so với PhoWhisper 0,7081, McNemar thắng 35 : 2, Accuracy = 88,89%, l/n F1 = 1,0000, tr/ch F1 = 1,0000, âm cuối F1 = 0,9231, s/x F1 = 0,8571, thanh điệu F1 = 0,8163, Adult Clean F1 = 0,9067, Child-VTLN F1 = 0,8889)** với tỷ lệ khen nhầm chỉ **1,59% (1/63, ≤ 15%)** và độ trễ CPU **P50 = 29,87 ms (/pronunciation/score)** cùng **46,43 ms (/pronunciation/quick)**, kết hợp hạn mức công bằng theo tài khoản chống nghẽn NAT dùng chung, khóa tài khoản `423 ACCOUNT_LOCKED` thu hồi xô `O(1)` (`maxKeys = 10.000`), hàng rào đọc hết hạn 30 ngày, phím tắt duyệt hàng đợi `J/K/Space/X` & xuất CSV chống chèn công thức trên `/workspace`, góc phụ huynh định tính **/phu-huynh** (0 %, biểu đồ SVG trợ năng `<title>`/`<desc>`, tổng kết *Nhịp đồng hành 7 ngày & Giỏ thẻ nhớ lâu*, thẻ *Gợi ý 5 phút tối nay cùng con* nghe mẫu Bắc `16 kHz` 1 chạm + `0,8×`, phiếu tuần A4 0 PII kèm tiêu đề ngữ cảnh bậc học/phương ngữ) và phòng thu mẫu **/quan-tri/thu-mau** (Auto-QC 16 kHz PCM, tổng hợp 5.000 mẫu, tự chuyển cặp, lọc người đọc, tự kiểm nhất quán ONNX theo lô phiên thu 1 chạm, xuất 60/20/20 bất giao người nói).",
    )

    doc.add_heading("ABSTRACT", level=1)
    en_abs = doc.add_paragraph()
    en_abs.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    en_abs.paragraph_format.first_line_indent = Cm(0.75)
    append_formatted_runs(
        en_abs,
        "**SpeakUp Kids (v2.9.0)** is a privacy-preserving, production-grade cross-platform Vietnamese speech practice and progress tracking platform for children aged 4–8 experiencing language development challenges (deployed live over HTTPS at https://speakup.160-250-133-168.sslip.io with zero demo/sandbox routes, **98 OpenAPI 3.0.3 operations**, **27 Prisma PostgreSQL models**, **407/407 monorepo tests**, **142/142 mobile tests**, **161/161 Python speech unit tests (+ 47/47 Python script tests)**, and **18/18 Desktop & Mobile E2E viewports** with LCP 29.3–528 ms and 0 console errors). The platform unifies Vietnamese orthography canonicalization (`òa/oà`, `ủy/uỷ`, `khỏe/khoẻ`, `quý/qúy`, `gía/giá`, `xoài/xòai`, `khuỷu/khủyu`, keeping `\"gì\"` vs `\"gi\"` distinct), single-source school-orthography G2P unit display (`formatVietnameseG2pUnitDisplay` mirrored 1-to-1 by Python `format_vietnamese_g2p_unit_display` with `@lru_cache(2048)` CTC tokenizers and typed `PronunciationProsodySummarySchema`), zero-width/soft-hyphen-hardened child-surface guardrails (`stripInvisibleFormatChars`), pure 10-group phonological matching (`matchesCanonicalPhonemeGroup10`), 10-group + final-coda + home-dialect / `ETHNIC_MINORITY` L1 phonological companion hints, and Stage 4–5 phrase/story parent prosody coaching (`buildParentProsodyAndPacingTip`) across `@speakup/contracts`, `g2p_north.py`, API, `/` (`0.8×` Guest Quick-Try slow-listen toggle & group preload), `/hoc`, `/voice-lab`, `/library` (1-tap `Mẫu ↔ Đối` contrast player & URL-synced shareable filters), 10-group `PracticePlanPanel`, 10-group `OnboardingWizard`, audio-duration-synced `SyllableTrainDrill`, and Mobile; combines a 5-stage phonological curriculum (**2,606 verified 16 kHz approved exercises** across 10 phoneme contrast groups, **320 North–South dual-dialect items**, **350 minimal-pair contrasts**, **56 branching stories**), and delivers a daily learning path (**/hoc**) featuring age `4–6` pre-reader defaults, a 3-beat visual phrase rhythm cue, predictive audio preloading, 1-tap minimal-pair ear-training comparison, RAM-only `HocPendingDailyTurnQueue`, an **on-device RAM-only camera Mouth Mirror**, **10/10 sagittal vocal-tract SVGs (incl. `c/k/q` velar & labiovelar presets)**, **pitch-normalized Mouth Gym**, an end-of-lesson **Mistake-Repair mini-round (+5 XP)**, **0.8× Self-Voice Auditory Mirroring**, **5-box Leitner spaced repetition**, zero-PII **Regional L1 Support Notes**, and a 3-part syllable coach (**Initial · Rhyme & Coda · Tone**). Its core speech engine, **wav2vec2-vi-north-pron-v2 (lock-free int8 ONNX 1.59× 2-worker concurrency + `@lru_cache(2048)` CTC G2P + Bounded `maxlen=128` Rolling `pronTelemetry` P50/P95 & `MODEL_BUSY` Ring on `GET /ready` + Zero-PyAV Multi-Format `24-bit PCM` / `32-bit IEEE float` / `32–48 kHz` 31-tap Blackman-FIR WAV Fast-Path `5.1×` speedup + CTC Forced Alignment + GOP + DSP-Fused Competitor LLR v2.1 + v2.2 Batched NumPy CTC Forward 3.4×–3.9× speedup + v2.3.0–v2.9.0 Acoustic, Classroom Dereverb, `< 0.15 ms` Utterance Prosody & Per-Syllable 6-Tone F0 Contour Shape DSP [`< 8 ms` click despiker + stationary `1..5×` `50/60 Hz` SMPS hum comb cancellation + `< 4.2 kHz` Wiener fan-noise floor gate + conditional classroom late-reverb envelope liftering `RT60_est >= 240 ms` + thread-local radix-2 FFT/autocorrelation F0 scratch pool `-78.9%` peak heap + additive `compute_utterance_prosody` & `syllableContourShapes` + 70 Hz HPF + soft-knee upward AGC + 1 dB limiter, preserving ADR 0002 raw telemetry & exact `0/94` `0.000000` `val`/`val_eval` clean/F0 parity while recovering quiet+click `F1 = 0.8687`, SMPS hum `F1 = 0.8687`, `18 dB` fan noise `F1 = 0.8317`, and `RT60 = 350 ms` classroom reverb `F1 = 0.7788 → 0.8491`], 0 PyTorch runtime imports)**, enforces a strict single-blind held-out ship gate keeping `calibration.json` (`30e483c2…`) & `tone_classifier.onnx` (`8190cd7a…`) unchanged and unifies all **5 Voice Games (G1..G5, with `4.0×` faster zero-allocation main-thread MPM pitch estimation, `onloadedmetadata`-persisted `0.78×`/`0.8×` `preservesPitch` slow prompts, `G2` 6-tone target melody guide ribbon, and `G3` predictive branch preloading & PEER dialogic expansion)**, **/hoc**, and **/voice-lab**, achieving held-out **PER = 9.95%**, **Northern 6-tone accuracy = 91.25%**, and **overallMispronunciationF1 = 0.8986 (+19.05 pp over PhoWhisper 0.7081, McNemar 35 : 2, overallAccuracy = 88.89%; l/n F1 = 1.0000, tr/ch F1 = 1.0000, final_coda F1 = 0.9231, s/x F1 = 0.8571, tone F1 = 0.8163, adult_clean F1 = 0.9067, child_vtln F1 = 0.8889)** with **falsePraiseRate = 1.59% (1/63, ≤ 15%)** at **P50 = 29.87 ms** (/pronunciation/score) and **46.43 ms** (/pronunciation/quick). v2.9.0 adds `WAVE_FORMAT_EXTENSIBLE` (`0xFFFE`) WAV support, hardened SVG XSS sniffing & a 512-entry asset LRU cache, `Cookie`/secret log redaction, 10-group `PracticePlanPanel`, `AdultAuthPanel` trimmed email & 60s resend cooldown, and Mobile reverse-proxy status classification + complete Vietnamese OTP/auth messages + dialect-aware Tonight Plan.",
    )

    doc.add_heading("DANH MỤC TỪ VIẾT TẮT VÀ THUẬT NGỮ", level=2)
    abbr_rows = [
        ["Từ viết tắt", "Thuật ngữ đầy đủ", "Giải nghĩa tiếng Việt trong đồ án"],
        ["CTC / GOP", "Connectionist Temporal Classification / Goodness of Pronunciation", "Phân loại thời gian liên kết & Đo độ chuẩn phát âm mức âm vị"],
        ["ONNX", "Open Neural Network Exchange", "Đồ thị suy luận mạng nơ-ron lượng tử hóa int8 chạy trực tiếp trên CPU"],
        ["LLR", "Log-Likelihood Ratio", "Tỷ số hợp lý logarit đối sánh âm vị mục tiêu và âm vị đối thủ"],
        ["ASR", "Automatic Speech Recognition", "Nhận dạng tiếng nói tự động (nhánh dự phòng PhoWhisper)"],
        ["PER / CER / WER", "Phoneme / Character / Word Error Rate", "Tỷ lệ lỗi âm vị / ký tự / từ có giữ dấu tiếng Việt"],
        ["MPM / NSDF", "McLeod Pitch Method / Normalized Square Difference", "Phương pháp ước lượng tần số cơ bản F0 chống nhảy quãng tám"],
        ["VAD", "Voice Activity Detection", "Phát hiện khoảng có tiếng nói (Silero VAD)"],
        ["WiSE-FT", "Weight-Space Ensembling for Fine-Tuning", "Nội suy không gian trọng số giữa mô hình gốc và mô hình tinh chỉnh"],
        ["VTLN", "Vocal-Tract Length Normalization", "Chuẩn hóa chiều dài đường thanh đạo thích nghi giọng cao"],
        ["FIR", "Finite Impulse Response", "Bộ lọc đáp ứng xung hữu hạn chống răng cưa 16 kHz PCM"],
        ["RBAC", "Role-Based Access Control", "Kiểm soát truy cập dựa trên vai trò (Phụ huynh, Biên tập Học liệu, Quản trị)"],
        ["BVDLCN", "Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15", "Khung pháp lý bảo vệ dữ liệu nhạy cảm của trẻ em tại Việt Nam"],
    ]
    render_table(doc, abbr_rows)

    doc.add_page_break()

    # 5. Clean Academic Table of Contents Overview (No raw .md filenames!)
    doc.add_heading("MỤC LỤC TỔNG QUÁT CUỐN THUYẾT MINH", level=1)
    toc_rows = [
        ["Chương / Phần", "Nội dung trình bày trọng tâm"],
        ["Chương 1", "Tổng quan đề tài nghiên cứu, khảo sát nghiệp vụ, tháp ngữ âm 5 bậc và định vị nền tảng phi lâm sàng"],
        ["Chương 2", "Cơ sở lý thuyết ngữ âm học tiếng Việt (48 âm vị Bắc Bộ, chính tả học đường dùng chung + phản chiếu Python 1-đối-1 & bộ đệm LRU 2048 CTC, rào chống ký tự ẩn bề mặt trẻ, bộ khớp 10 nhóm âm vị + gợi ý đồng hành L1/phương ngữ & nhịp câu/truyện Bậc 4–5), ước lượng cao độ MPM không cấp phát tăng tốc 4,0×, mô hình wav2vec2-vi-north-pron-v2 ONNX int8 phi khóa (pronTelemetry GET /ready + Giải mã WAV đa định dạng 24-bit/float32/32–48kHz FIR Blackman 5,1× + CTC Forced Alignment + GOP + DSP-Fused LLR v2.1 + Lô CTC v2.2 + Khử vang lớp học, Nhịp điệu câu nói & Hình dạng F0 6 thanh v2.9.0 + Vùng nháp F0 luồng -78,9% RAM + 1D Viterbi F0 + Child-VTLN) và nhánh PhoWhisper"],
        ["Chương 3", "Phân tích, thiết kế kiến trúc sản xuất 4 tầng (98 OpenAPI operations, 27 mô hình Prisma PostgreSQL + bộ đệm O(1) TTL 30s + WAVE_FORMAT_EXTENSIBLE 0xFFFE + bộ đệm tài nguyên LRU 512 mục + che giấu Cookie/khóa bí mật nhật ký + thu hồi hạn mức qua nửa đêm Asia/Ho_Chi_Minh + làm sạch tiêu đề SMTP + báo cáo O(N) + gợi ý O(E+S) + thu gọn phiên/OTP take:500 + Range/ETag), lộ trình /hoc, 5 Game Giọng nói Hợp nhất ONNX (G1..G5 + dải giai điệu 6 thanh G2 + nạp trước nhánh truyện & PEER G3 + trần XP), hạn mức công bằng theo tài khoản & rào đọc 30 ngày"],
        ["Chương 4", "Hiện thực hóa các bề mặt sản phẩm thực tế: / (nghe chậm 0,8× dùng thử nhanh), /hoc, /voice-lab & /library (10/10 mặt cắt thanh đạo, giữ bền tốc độ chậm preservesPitch onloadedmetadata, bảng lộ trình 10 nhóm âm, đoàn tàu tách tiếng đồng bộ thời lượng, khởi tạo 10 nhóm âm, nhịp 3 phách cụm từ, nghe đối âm Mẫu ↔ Đối & đồng bộ URL bộ lọc), 5 Game Giọng nói, /phu-huynh (SVG trợ năng <title>/<desc>, nhịp 7 ngày, mẫu Bắc 16 kHz + 0,8×, phiếu A4 0 PII kèm tiêu đề ngữ cảnh), Mobile (142/142, >= 48dp, phân loại lỗi proxy ngược, thông báo OTP tiếng Việt, ghi chú phương ngữ tối nay, đếm ngược OTP 60s & làm sạch mã dán, khóa ParentGatePrompt phiên trẻ, nhãn dán mở trước, G3 storyBranches, bộ đệm bài luyện Zero-PII & khôi phục mic 1 chạm) & /quan-tri/thu-mau + /workspace (phím tắt J/K/Space/X, kiểm lô ONNX 1 chạm, xuất CSV an toàn)"],
        ["Chương 5", "Thực nghiệm kiểm thử 6 tầng (407/407 Monorepo, 142/142 Mobile, 161/161 Python giọng nói + 47/47 kịch bản, 18/18 E2E viewports), cổng A/B tập mù & đối sánh wav2vec2-vi-north-pron-v2 (F1 = 0,8986, McNemar 35 : 2, Khen nhầm 1,59%, P50 = 29,87 ms) với PhoWhisper"],
        ["Chương 6", "Kết luận, giới hạn trung thực (NOT_VERIFIED), lộ trình IRB, kịch bản bảo vệ trực tiếp 7 phút (cục bộ & HTTPS VPS) và bộ câu hỏi phản biện"],
        ["Phụ lục A", "Báo cáo tổng hợp tiến độ thực hiện đồ án theo 6 giai đoạn và bảng đối chiếu hoàn thành 15 yêu cầu cốt lõi"],
    ]
    render_table(doc, toc_rows)


def render_table(doc: Document, rows: list[list[str]]) -> None:
    if not rows:
        return
    num_cols = max(len(r) for r in rows)
    table = doc.add_table(rows=len(rows), cols=num_cols)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.style = "Table Grid"

    for r_idx, row_data in enumerate(rows):
        row_cells = table.rows[r_idx].cells
        is_header = r_idx == 0
        bg_hex = "1E3A5F" if is_header else ("F8FAFC" if r_idx % 2 == 1 else "FFFFFF")
        text_color = RGBColor(0xFF, 0xFF, 0xFF) if is_header else RGBColor(0x0F, 0x17, 0x2A)
        for c_idx in range(num_cols):
            cell = row_cells[c_idx]
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            set_cell_shading(cell, bg_hex)
            set_cell_margins(cell, top_dxa=80, bottom_dxa=80, left_dxa=110, right_dxa=110)
            val = row_data[c_idx] if c_idx < len(row_data) else ""
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = Pt(2)
            p.paragraph_format.space_after = Pt(2)
            p.paragraph_format.line_spacing = 1.18
            append_formatted_runs(p, val, base_bold=is_header, base_color=text_color)

    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(4)


def render_screenshots_gallery(doc: Document, start_fig_index: int) -> int:
    qa_dir = ROOT / ".cache" / "qa" / "v30"
    available = [(qa_dir / fname, caption) for fname, caption in SCREENSHOT_FIGURES if (qa_dir / fname).exists()]
    if not available:
        return 0

    doc.add_heading("4.8. Minh Họa Giao Diện Thực Tế Của Hệ Thống Trên Trình Duyệt Google Chrome", level=2)
    intro = doc.add_paragraph()
    intro.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    intro.paragraph_format.first_line_indent = Cm(0.75)
    append_formatted_runs(
        intro,
        "Các hình chụp giao diện dưới đây được ghi nhận trực tiếp từ trình duyệt Google Chrome khi hệ thống vận hành đồng bộ đầy đủ bộ chấm âm vị wav2vec2-vi-north-pron-v2 ONNX int8, mô hình PhoWhisper nội bộ, dịch vụ chỉ mục ngôn ngữ cục bộ, Backend API (98 OpenAPI operations, 27 Prisma models) và ứng dụng Web.",
    )

    embedded = 0
    for idx, (img_path, caption) in enumerate(available, start=start_fig_index):
        add_scaled_picture(doc, img_path, f"Hình 4.{idx} — {caption}", max_w_in=5.7, max_h_in=6.2)
        embedded += 1

    return embedded


def export_v31_thesis_docx() -> dict:
    source_manifest = json.loads((ROOT / "docs" / "source" / "source-manifest.json").read_text(encoding="utf-8"))
    original_docx_path = ROOT / source_manifest["source"]
    original_sha256 = hashlib.sha256(original_docx_path.read_bytes()).hexdigest()
    if original_sha256 != source_manifest["sha256"]:
        raise ValueError("ORIGINAL_SOURCE_DOCX_MODIFIED")

    doc = Document()
    configure_styles(doc)
    add_cover_and_frontmatter(doc)

    thesis_dir = ROOT / "docs" / "thesis-report"
    chapter_blocks_list: list[tuple[str, str, list[dict]]] = []
    chapter_digests: list[dict] = []

    for chapter_name, chap_prefix in CHAPTER_RENDER_ORDER:
        chapter_path = thesis_dir / chapter_name
        md_bytes = chapter_path.read_bytes()
        md_sha256 = hashlib.sha256(md_bytes).hexdigest()
        md_text = md_bytes.decode("utf-8")
        blocks = parse_markdown_blocks(md_text)
        chapter_blocks_list.append((chapter_name, chap_prefix, blocks))
        chapter_digests.append(
            {
                "file": f"docs/thesis-report/{chapter_name}",
                "sha256": md_sha256,
                "bytes": len(md_bytes),
                "blocks": len(blocks),
            }
        )

    mermaid_png_map = render_all_mermaid_diagrams(chapter_blocks_list)

    total_headings = 0
    total_tables = 0
    total_paragraphs = 0
    total_code_blocks = 0
    total_mermaid_diagrams = 0
    total_images = 0

    for chapter_name, chap_prefix, blocks in chapter_blocks_list:
        doc.add_page_break()
        fig_counter = 0
        last_heading = ""

        for b_idx, block in enumerate(blocks):
            btype = block["type"]
            if btype == "heading":
                level = min(max(block["level"], 1), 4)
                heading_text = block["text"]
                if chapter_name == "00-TIEN-DO-THUC-HIEN-DU-AN.md" and level == 1:
                    heading_text = "PHỤ LỤC A: BÁO CÁO TIẾN ĐỘ THỰC HIỆN ĐỒ ÁN TỐT NGHIỆP"
                last_heading = heading_text
                h = doc.add_heading(level=level)
                append_formatted_runs(h, heading_text, base_bold=True)
                total_headings += 1
            elif btype == "table":
                render_table(doc, block["rows"])
                total_tables += 1
            elif btype == "quote":
                qp = doc.add_paragraph()
                qp.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
                qp.paragraph_format.left_indent = Cm(0.5)
                qp.paragraph_format.right_indent = Cm(0.3)
                style_paragraph_box(qp, "F8FAFC", "2563EB")
                append_formatted_runs(qp, block["text"])
                total_paragraphs += 1
            elif btype == "code":
                lang = block["lang"] or "code"
                if lang == "mermaid":
                    fig_counter += 1
                    png_path = mermaid_png_map[f"{chapter_name}:{b_idx}"]
                    caption = infer_mermaid_caption(block["text"], last_heading, chap_prefix, fig_counter)
                    add_scaled_picture(doc, png_path, caption, max_w_in=5.8, max_h_in=6.6)
                    total_mermaid_diagrams += 1
                    total_images += 1
                else:
                    label_p = doc.add_paragraph()
                    label_p.paragraph_format.space_before = Pt(4)
                    label_p.paragraph_format.space_after = Pt(1)
                    label_p.paragraph_format.keep_with_next = True
                    r_lbl = label_p.add_run(f"Đoạn cấu hình / mã kỹ thuật ({lang})")
                    r_lbl.font.name = "Times New Roman"
                    r_lbl.bold = True
                    r_lbl.italic = True
                    r_lbl.font.size = Pt(10.5)
                    r_lbl.font.color.rgb = RGBColor(0x47, 0x55, 0x69)

                    cp = doc.add_paragraph()
                    cp.paragraph_format.line_spacing = 1.12
                    style_paragraph_box(cp, "F1F5F9", "64748B")
                    rc = cp.add_run(unicodedata.normalize("NFC", block["text"].replace("`", "")))
                    rc.font.name = "Consolas"
                    rc.font.size = Pt(9.5)
                    rc.font.color.rgb = RGBColor(0x0F, 0x17, 0x2A)
                    total_code_blocks += 1
            elif btype == "math":
                mp = doc.add_paragraph()
                mp.alignment = WD_ALIGN_PARAGRAPH.CENTER
                mp.paragraph_format.space_before = Pt(6)
                mp.paragraph_format.space_after = Pt(6)
                rm = mp.add_run(clean_math_expr(block["text"]))
                rm.font.name = "Cambria Math"
                rm.italic = True
                rm.bold = True
                rm.font.size = Pt(12.5)
                rm.font.color.rgb = RGBColor(0x0F, 0x29, 0x4A)
                total_paragraphs += 1
            elif btype == "bullet":
                bp = doc.add_paragraph()
                bp.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
                bp.paragraph_format.left_indent = Cm(0.6)
                bp.paragraph_format.first_line_indent = Cm(-0.35)
                append_formatted_runs(bp, "•  " + block["text"])
                total_paragraphs += 1
            elif btype == "numbered":
                np_p = doc.add_paragraph()
                np_p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
                np_p.paragraph_format.left_indent = Cm(0.65)
                np_p.paragraph_format.first_line_indent = Cm(-0.45)
                append_formatted_runs(np_p, f"**{block['prefix']}** {block['text']}")
                total_paragraphs += 1
            else:
                pp = doc.add_paragraph()
                pp.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
                pp.paragraph_format.first_line_indent = Cm(1.0)
                append_formatted_runs(pp, block["text"])
                total_paragraphs += 1

        if chapter_name == "CHUONG-4-HIEN-THUC-HOA-SAN-PHAM-VA-ADMIN-CMS.md":
            total_images += render_screenshots_gallery(doc, start_fig_index=fig_counter + 1)

    out_docx = thesis_dir / "Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx"
    doc.save(str(out_docx))
    docx_bytes = out_docx.read_bytes()
    docx_sha256 = hashlib.sha256(docx_bytes).hexdigest()

    artifact_copy = ROOT / "artifacts" / "thesis-report" / "Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx"
    artifact_copy.parent.mkdir(parents=True, exist_ok=True)
    artifact_copy.write_bytes(docx_bytes)

    manifest = {
        "schemaVersion": 1,
        "version": "v2.9.0",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "outputDocx": "docs/thesis-report/Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx",
        "docxSha256": docx_sha256,
        "docxSizeBytes": len(docx_bytes),
        "originalProposalDocxUnchanged": original_sha256 == source_manifest["sha256"],
        "originalProposalDocxSha256": original_sha256,
        "chapters": chapter_digests,
        "structure": {
            "chaptersIncluded": len(CHAPTER_FILES),
            "headings": total_headings,
            "tables": total_tables,
            "paragraphs": total_paragraphs,
            "mermaidDiagramsRendered": total_mermaid_diagrams,
            "codeAndMermaidBlocks": total_code_blocks + total_mermaid_diagrams,
            "embeddedScreenshots": total_images,
        },
    }
    evidence_path = ROOT / "docs" / "overnight" / "20261127" / "evidence" / "v31-thesis-docx-manifest.json"
    evidence_path.parent.mkdir(parents=True, exist_ok=True)
    evidence_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifest


if __name__ == "__main__":
    report = export_v31_thesis_docx()
    print(json.dumps(report, ensure_ascii=False, indent=2))
