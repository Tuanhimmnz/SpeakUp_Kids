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
    ("v30_01_guest_home_4d.png", "Giao diện Trang chủ SpeakUp Kids trên cổng :3100 (1440×900) với thẻ nghe & thử ngay cặp đối âm 'Nón lá — Lá non' và một hành động chính rõ ràng."),
    ("v30_02_guest_mobile_390.png", "Giao diện đáp ứng trên khung hình di động (390×844) đạt chuẩn vùng chạm >= 48px và không tràn ngang (0px)."),
    ("v30_03_practice_mouth_4d.png", "Màn hình Luyện nói tập trung của trẻ (từ mục tiêu cỡ lớn, nút thu âm trung tâm, ẩn điểm số dưới cổng người lớn) kèm hướng dẫn khẩu hình và gương soi cục bộ."),
    ("v30_04_5stage_map_4d.png", "Bản đồ Phiêu lưu 5 Bậc ngữ âm với linh vật Chim Chích đồng hành và thanh điều hướng tinh gọn cho trẻ nhỏ."),
    ("v30_05_games_hub_4d.png", "Góc Trò chơi Luyện nói hợp nhất bộ chấm âm vị Bắc Bộ wav2vec2-vi-north-pron-v2 ONNX int8 kèm chế độ xác nhận phụ huynh không cần micro."),
    ("v30_06_game_g1_nonla_4d.png", "Trò chơi G1: Phi Đội Nón Lá L/N với hai đám mây hệ quả tự nhiên, chấm đối chiếu cặp tối thiểu và hướng dẫn đặt đầu lưỡi."),
    ("v35_14_g1_l0_listening.png", "Bậc L0 Đôi tai Nón Lá: trẻ nghe mẫu chậm và chạm chọn 1 trong 2 tranh lớn (micro tắt hoàn toàn) để rèn phân biệt thính giác trước khi nói."),
    ("v30_07_game_g2_crystal_4d.png", "Trò chơi G2: Vườn Pha Lê 6 Thanh Điệu vẽ dải giai điệu mục tiêu và đường nét cao độ F0 theo chuẩn bán âm thích nghi người nói (MPM/NSDF)."),
    ("v30_08_game_g3_story_4d.png", "Trò chơi G3: Truyện Kể Tương Tác ở chế độ nhịp điệu không chữ dành cho trẻ mầm non tiền đọc viết 4–6 tuổi."),
    ("v39_18_g3_branching_story.png", "Trò chơi G3: Truyện Kể Phân Nhánh Làng Quê cho trẻ 7–8 tuổi lựa chọn nhánh cốt truyện trực tiếp bằng giọng nói."),
    ("v37_15_nonla_runner_arcade.png", "Trò chơi Nón Lá Vượt Đồng (/non-la-jump) tích hợp cổng kiểm tra đồng thuận thu âm, nghe mẫu khởi động 0,8× và 5 bộ cặp tối thiểu đơn âm."),
    ("v37_16_diverse_library.png", "Thư viện Học liệu (/library) phục vụ 2.606 bài luyện đã duyệt qua 30 chủ đề, hỗ trợ song giọng Bắc – Nam (320 bài) và đối chiếu 10 nhóm âm vị."),
    ("v39_17_mouth_gym_60fps.png", "Mô-đun Khởi động môi lưỡi 30 giây trên Canvas 60fps (Chong chóng tre · Chuông mũi ngân êm · Đồi sóng sáu thanh chuẩn hóa cao độ trượt)."),
    ("v40_19_syllable_train_drill.png", "Mô-đun Đoàn Tàu Tách Tiếng bóc tách từng toa âm tiết kèm đường cong 6 thanh điệu và đồng bộ bước ghép theo thời lượng tệp âm thanh."),
    ("v35_13_guardian_ln_card.png", "Góc Phụ huynh (/phu-huynh): tùy chọn phương ngữ gia đình, nhịp đồng hành 7 ngày và nút in Phiếu tóm tắt tuần khổ A4 không chứa thông tin định danh."),
    ("v40_20_guardian_phoneme_matrix_10.png", "Bản đồ 10 nhóm âm vị tiếng Việt (0 ký hiệu %) và nút ghim 1–3 nhóm âm trọng tâm trên Góc Phụ huynh."),
    ("v30_09_admin_overview.png", "Bảng Quản trị Hệ thống & Học liệu (/workspace/admin) quản lý kho 2.606 bài luyện 5 Bậc, ưu tiên bài nháp mới tạo và giám sát trạng thái dịch vụ."),
    ("v30_10_admin_child_360.png", "Tổng hợp hồ sơ theo kỷ nguyên dataEpoch trên trang quản trị với luồng phát lại bản thu no-store có ghi nhật ký AuditEvent bất biến."),
    ("v31_11_about_and_public_sync.png", "Trang Giới thiệu (/about) công bố định vị giáo dục phi lâm sàng, số liệu Giáo trình 5 Bậc và khung tuân thủ 6 văn bản pháp luật Việt Nam."),
    ("v31_12_admin_dark_mode.png", "Không gian Quản trị & Kiểm duyệt Học liệu ở giao diện tối (adult-dark) đạt chuẩn tương phản WCAG AA."),
    ("v41_21_voicelab_8group_minimal.png", "Phòng Thử Giọng (/voice-lab) đối chiếu trực tiếp các cặp tối thiểu tiếng Việt kèm mô hình mặt cắt dọc thanh đạo 10 nhóm âm vị."),
    ("v41_22_sticker_book_interactive.png", "Sổ Nhãn Dán 12 Huy Hiệu Tuổi Thơ Việt sắp xếp huy hiệu đã mở lên trước nhằm khích lệ thói quen luyện nói không gây áp lực điểm số."),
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
        "Tôi xin cam đoan cuốn thuyết minh Đồ án Tốt nghiệp với đề tài \"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ\" (hệ thống phần mềm SpeakUp Kids v3.3.0) là kết quả nghiên cứu, phân tích thiết kế và lập trình trung thực của cá nhân tôi (Dương Trọng Tuấn — MSV 1771020715, Lớp CNTT 17-08, Khoa Công nghệ thông tin — Trường Đại học Đại Nam) dưới sự hướng dẫn khoa học của ThS. Lê Tuấn Anh.",
        "Hệ thống tuân thủ nghiêm ngặt Luật Trẻ em số 102/2016/QH13, Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 và Nghị định số 356/2025/NĐ-CP: tuyệt đối không thu thập trái phép hay sử dụng giọng nói trẻ em thực địa chưa qua phê duyệt đạo đức để huấn luyện mô hình (childConsentFieldDataUsed = false, childDataUsed = false). Mọi chỉ số thực nghiệm đều phân tách minh bạch giữa kiểm chứng kỹ thuật trên tập dữ liệu bất giao người đọc (VERIFIED_LOCAL) và kiểm định thực địa trên trẻ em (G5-01, G5-03 = NOT_VERIFIED; nhánh PhoWhisper giữ calibrated = false).",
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
        "Em xin bày tỏ lòng biết ơn chân thành tới Quý Thầy Cô trong Khoa Công nghệ thông tin — Trường Đại học Đại Nam đã truyền đạt nền tảng kiến thức quý báu suốt quá trình học tập tại trường. Đặc biệt, em xin gửi lời cảm ơn sâu sắc tới Giảng viên hướng dẫn ThS. Lê Tuấn Anh đã tận tình định hướng phương pháp nghiên cứu, góp ý chuyên môn và rà soát tính trung thực học thuật để đồ án được hoàn thiện trọn vẹn.",
    )

    doc.add_page_break()

    # 4. Vietnamese & English Abstracts + Abbreviations
    doc.add_heading("TÓM TẮT ĐỒ ÁN", level=1)
    vi_abs = doc.add_paragraph()
    vi_abs.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    vi_abs.paragraph_format.first_line_indent = Cm(0.75)
    append_formatted_runs(
        vi_abs,
        "Đồ án nghiên cứu và xây dựng hệ thống **SpeakUp Kids (v3.3.0)** nhằm hiện thực hóa đề tài *\"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ\"*. Nền tảng được định vị là công cụ giáo dục phi lâm sàng hỗ trợ trẻ từ 4 đến 8 tuổi thực hành phát âm tiếng Việt tại gia đình dưới sự đồng hành của người lớn, tuyệt đối không hiển thị tỷ lệ phần trăm phát âm (`%`) và ẩn kết quả chi tiết dưới cổng xác nhận người lớn khi trẻ đang tập. Kiến trúc phần mềm gồm bốn tầng: ứng dụng Web Next.js `16.5.1` phục vụ **13 tuyến trang thực tế** trên cổng `:3100` (khôi phục phiên qua `F5` bằng cookie `HttpOnly` với `0` khóa Web Storage) cùng ứng dụng di động Expo React Native; tầng nghiệp vụ NestJS `:4000` triển khai **OpenAPI 3.0.3** (`87` đường dẫn / `98` thao tác) kiểm soát **7 mã vai trò hợp đồng RBAC** trên **3 không gian người lớn**; tầng dữ liệu PostgreSQL 17 gồm **27 mô hình Prisma** kết hợp khóa dòng bi quan `SELECT ... FOR UPDATE` trên các giao dịch ghi, hàng rào kỷ nguyên `dataEpoch`, chặn đọc âm thanh quá hạn `30` ngày và sổ cái xóa JSONL độc lập (`reconcileTombstoneLedgerEntries`) chống hồi sinh dữ liệu sau `pg_restore`; và tầng xử lý tiếng nói phi trạng thái `:8001` tích hợp mô hình chấm âm vị Bắc Bộ **`wav2vec2-vi-north-pron-v2`** (`int8` ONNX, `48` âm vị CTC, đầu 6 thanh `NorthernToneHead`, quỹ đạo `1D-Viterbi F0`, chuẩn hóa `Child-VTLN` và tỷ số hợp lý đối thủ `GOP + DSP-Fused Competitor LLR v2.1`) song hành cùng 14 cấu hình `PhoWhisper` ghim `SHA-256` dự phòng (`calibrated = false`). Hệ thống phục vụ **2.606 bài luyện đã duyệt** qua 5 Bậc ngữ âm và 10 nhóm âm vị (`3.227` tệp WAV `16 kHz`, `504` tranh SVG cơ sở trên `588` tổng SVG, `474` ảnh PNG), kết hợp lộ trình `/hoc` 5 hộp ôn tập Leitner, 5 trò chơi tương tác giọng nói thu `16 kHz PCM FIR`, Góc Phụ huynh `/phu-huynh` in phiếu tuần A4 không chứa thông tin định danh và Phòng thu mẫu `/quan-tri/thu-mau` xuất gói `60/20/20`. Trên tập kiểm thử đóng băng mù, mô hình đạt `PER = 9,95%`, độ chính xác 6 thanh `91,25%` (`804` câu `test.jsonl`), `F1 = 89,86%` (`+19,05` điểm phần trăm so với `PhoWhisper`, McNemar `35 : 2`), tỷ lệ khen nhầm `1,59%` và độ trễ CPU `P50 = 29,87 ms` (`/score`) / `46,43 ms` (`/quick`); toàn kho vượt qua `454` kiểm thử Monorepo, `147` kiểm thử Mobile, `176` kiểm thử giọng nói Python, `50/51` kiểm thử kịch bản Python, `85/85` mặt cắt E2E trình duyệt, dựng máy một lệnh `scripts/local-stack.ts` và vận hành trực tuyến tại https://speakup.160-250-133-168.sslip.io.",
    )

    doc.add_heading("ABSTRACT", level=1)
    en_abs = doc.add_paragraph()
    en_abs.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    en_abs.paragraph_format.first_line_indent = Cm(0.75)
    append_formatted_runs(
        en_abs,
        "**SpeakUp Kids (v3.3.0)** is a privacy-preserving, cross-platform non-clinical Vietnamese speech practice and progress tracking platform designed for children aged 4–8 experiencing language development challenges under adult supervision. The platform enforces strict pedagogical and privacy guardrails: zero percentage pronunciation scores (`%`) on child and guardian views, adult-gated detailed results, zero Web Storage tokens (`HttpOnly` cookie session restoration across page reloads), pessimistic row locking (`SELECT ... FOR UPDATE`) paired with monotonic `dataEpoch` fencing on consent mutations, a 30-day audio read/retention barrier, and an external JSONL tombstone ledger (`reconcileTombstoneLedgerEntries`) preventing post-restore data resurrection across **27 Prisma PostgreSQL models** and **98 OpenAPI 3.0.3 operations** (`87` paths, **7 contract RBAC roles** across **3 adult workspaces**). Across **13 Next.js 16.5.1 web routes** on port `:3100` and an Expo React Native mobile client, the system delivers a 5-stage Vietnamese phonological curriculum (**2,606 verified approved exercises**, **3,227 16 kHz WAV files**, **504 base SVGs** out of **588 total SVGs**, **474 mobile PNGs**) covering 10 phoneme contrast groups, a daily learning path (`/hoc`) with 5-box Leitner spaced repetition and 10 sagittal vocal-tract diagrams, five 60fps Canvas voice games using browser-side `16 kHz PCM 17-tap Sinc FIR` capture, a qualitative guardian dashboard (`/phu-huynh`) with PII-free A4 weekly printouts, and an IRB-ready `60/20/20` speaker-disjoint recording studio (`/quan-tri/thu-mau`). Its primary scorer, **`wav2vec2-vi-north-pron-v2`** (`int8` ONNX, `48` Northern CTC phonemes, 6-class `NorthernToneHead` with `1D-Viterbi F0`, `Child-VTLN`, and `Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1`, zero runtime PyTorch imports), achieves **PER = 9.95%** and **91.25% tone accuracy** on `804` blind held-out utterances, and **overallMispronunciationF1 = 89.86%** (+19.05 percentage points over `PhoWhisper`, McNemar **35 : 2**, **falsePraiseRate = 1.59%**) on `126` speaker- and family-disjoint evaluation cases at **P50 = 29.87 ms** (`/score`) and **46.43 ms** (`/quick`), while maintaining `childConsentFieldDataUsed = false` and `G5-01 / G5-03 = NOT_VERIFIED`.",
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
        ["RBAC", "Role-Based Access Control", "Kiểm soát truy cập theo 7 vai trò hợp đồng trên 3 không gian người lớn"],
        ["BVDLCN", "Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15", "Khung pháp lý bảo vệ dữ liệu nhạy cảm của trẻ em tại Việt Nam"],
    ]
    render_table(doc, abbr_rows)

    doc.add_page_break()

    # 5. Clean Academic Table of Contents Overview (No raw .md filenames!)
    doc.add_heading("MỤC LỤC TỔNG QUÁT CUỐN THUYẾT MINH", level=1)
    toc_rows = [
        ["Chương / Phần", "Nội dung trình bày trọng tâm"],
        ["Chương 1", "Tổng quan về đề tài: đặt vấn đề, mục tiêu và 15 yêu cầu R-01..R-15, định vị giáo dục phi lâm sàng, phương pháp thực hiện (1.3) và đóng góp chính"],
        ["Chương 2", "Cơ sở lý thuyết, ngữ âm Tiếng Việt (48 âm vị Bắc Bộ, chính tả học đường, Giáo trình 5 Bậc), mô hình chấm âm vị wav2vec2-vi-north-pron-v2 ONNX int8 đối sánh PhoWhisper, kiểm soát tương tranh dữ liệu trẻ em theo 6 đạo luật Việt Nam và công nghệ xây dựng hệ thống (2.4)"],
        ["Chương 3", "Phân tích và thiết kế hệ thống: phân tích yêu cầu 7 vai trò RBAC trên 3 không gian người lớn (3.1), mô hình hóa biểu đồ Use Case (3.2.1), Activity (3.2.2) và Sequence (3.2.3), kiến trúc 4 tầng 98 thao tác OpenAPI 3.0.3, 27 mô hình Prisma + sổ cái xóa JSONL và thiết kế giao diện 13 tuyến Web (3.3.3)"],
        ["Chương 4", "Hiện thực hóa hệ thống đa nền tảng: kiểm toán Giáo trình 5 Bậc 2.606 bài APPROVED (3.227 WAV 16 kHz, 504/588 SVG), dịch vụ chấm âm vị ONNX (:8001) & thu âm WebAudio 16 kHz PCM FIR, 13 tuyến Web trên cổng :3100, ứng dụng di động Expo RN, dựng máy một lệnh và triển khai HTTPS VPS"],
        ["Chương 5", "Thực nghiệm, kiểm thử và đánh giá kết quả: 10 cổng kiểm định tự động & 4 cấp độ bằng chứng E-1..E-4, kết quả tập mù wav2vec2-vi-north-pron-v2 (PER 9,95%, Tone 91,25%, F1 89,86%, McNemar 35:2, khen nhầm 1,59%, P50 29,87/46,43 ms), thực nghiệm độ bền mô phỏng trên val_eval (N = 94) & bộ 360 mẫu giọng chuẩn 10 nhóm Bắc Bộ, kiểm thử 454 Monorepo + 147 Mobile + 176 Speech Python + 50/51 Script Python + E2E Chromium & WebKit Retina iPhone"],
        ["Chương 6", "Kết luận và hướng phát triển: tổng kết kết quả đạt được so với đề cương, hạn chế thực tế và ranh giới liêm chính học thuật (G5-01, G5-03 = NOT_VERIFIED), hướng nghiên cứu thực địa có phê duyệt IRB và mức độ sẵn sàng vận hành 5 luồng nghiệp vụ"],
        ["Phụ lục A", "Báo cáo tổng hợp tiến độ thực hiện đồ án theo lộ trình học vụ Khoa CNTT — Trường Đại học Đại Nam và bảng đối chiếu hoàn thành R-01..R-15"],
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

    doc.add_heading("4.5. Minh họa giao diện thực tế của hệ thống trên trình duyệt", level=2)
    intro = doc.add_paragraph()
    intro.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    intro.paragraph_format.first_line_indent = Cm(0.75)
    append_formatted_runs(
        intro,
        "Các hình chụp giao diện dưới đây được ghi nhận trực tiếp từ trình duyệt Chromium khi hệ thống vận hành đồng bộ dịch vụ chấm âm vị wav2vec2-vi-north-pron-v2 ONNX int8 cùng nhánh dự phòng PhoWhisper (:8001), Backend API (:4000, 98 thao tác OpenAPI 3.0.3 trên 27 mô hình Prisma) và ứng dụng Web 13 tuyến trang (:3100).",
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
        "version": "v3.3.0",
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
