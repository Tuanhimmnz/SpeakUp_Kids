from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import struct
import unicodedata
from xml.sax.saxutils import escape
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUT_PPTX = ROOT / "docs" / "thesis-report" / "Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx"
OUT_META = ROOT / "docs" / "overnight" / "20261127" / "evidence" / "v32-defense-slides-pptx.json"

EMU_PER_INCH = 914400
SLIDE_CX = int(round(13.333333 * EMU_PER_INCH))  # 12192000
SLIDE_CY = int(round(7.5 * EMU_PER_INCH))       # 6858000


def inch(val: float) -> int:
    return int(round(val * EMU_PER_INCH))


def nfc_xml(text: str) -> str:
    return escape(unicodedata.normalize("NFC", text), {'"': "&quot;", "'": "&apos;"})


def read_png_dimensions(png_bytes: bytes) -> tuple[int, int]:
    if len(png_bytes) < 24 or png_bytes[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("Invalid PNG header")
    width, height = struct.unpack(">II", png_bytes[16:24])
    return max(1, int(width)), max(1, int(height))


class SlideBuilder:
    def __init__(self, slide_num: int, dark_mode: bool = False) -> None:
        self.slide_num = slide_num
        self.dark_mode = dark_mode
        self.next_id = 2
        self.shapes: list[str] = []
        self.image_rels: list[tuple[str, Path]] = []

    def _alloc_id(self) -> int:
        sid = self.next_id
        self.next_id += 1
        return sid

    def add_rect(
        self,
        x: float,
        y: float,
        w: float,
        h: float,
        fill_hex: str,
        border_hex: str | None = None,
        border_pt: float = 1.25,
        rounded: bool = True,
        alpha_pct: int = 100,
    ) -> None:
        sid = self._alloc_id()
        prst = "roundRect" if rounded else "rect"
        adj = '<a:avLst><a:gd name="adj" fmla="val 6500"/></a:avLst>' if rounded else "<a:avLst/>"
        alpha_xml = f'<a:alpha val="{max(0, min(100, alpha_pct)) * 1000}"/>' if alpha_pct < 100 else ""
        ln_xml = (
            f'<a:ln w="{int(round(border_pt * 12700))}"><a:solidFill><a:srgbClr val="{border_hex}"/></a:solidFill></a:ln>'
            if border_hex
            else "<a:ln><a:noFill/></a:ln>"
        )
        self.shapes.append(
            f'<p:sp>'
            f'<p:nvSpPr><p:cNvPr id="{sid}" name="Rect {sid}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>'
            f'<p:spPr>'
            f'<a:xfrm><a:off x="{inch(x)}" y="{inch(y)}"/><a:ext cx="{inch(w)}" cy="{inch(h)}"/></a:xfrm>'
            f'<a:prstGeom prst="{prst}">{adj}</a:prstGeom>'
            f'<a:solidFill><a:srgbClr val="{fill_hex}">{alpha_xml}</a:srgbClr></a:solidFill>'
            f'{ln_xml}'
            f'</p:spPr>'
            f'<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="vi-VN"/></a:p></p:txBody>'
            f'</p:sp>'
        )

    def add_textbox(
        self,
        x: float,
        y: float,
        w: float,
        h: float,
        paragraphs: list[tuple[str, int, str, bool, str]],
        anchor: str = "t",
        pad_in: float = 0.06,
    ) -> None:
        """
        paragraphs: list of (text, font_pt, hex_color, bold, align ['l'|'ctr'|'r'])
        """
        sid = self._alloc_id()
        pad = inch(pad_in)
        p_xml_parts: list[str] = []
        for text, pt_size, color_hex, is_bold, align in paragraphs:
            b_attr = ' b="1"' if is_bold else ' b="0"'
            sz = int(round(pt_size * 100))
            p_xml_parts.append(
                f'<a:p>'
                f'<a:pPr algn="{align}" marL="0" indent="0">'
                f'<a:lnSpc><a:spcPct val="118000"/></a:lnSpc>'
                f'<a:spcAft><a:spcPts val="350"/></a:spcAft>'
                f'</a:pPr>'
                f'<a:r>'
                f'<a:rPr lang="vi-VN" sz="{sz}"{b_attr} dirty="0">'
                f'<a:solidFill><a:srgbClr val="{color_hex}"/></a:solidFill>'
                f'<a:latin typeface="Segoe UI"/><a:ea typeface="Segoe UI"/><a:cs typeface="Segoe UI"/>'
                f'</a:rPr>'
                f'<a:t>{nfc_xml(text)}</a:t>'
                f'</a:r>'
                f'</a:p>'
            )
        self.shapes.append(
            f'<p:sp>'
            f'<p:nvSpPr><p:cNvPr id="{sid}" name="Text {sid}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>'
            f'<p:spPr>'
            f'<a:xfrm><a:off x="{inch(x)}" y="{inch(y)}"/><a:ext cx="{inch(w)}" cy="{inch(h)}"/></a:xfrm>'
            f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln>'
            f'</p:spPr>'
            f'<p:txBody>'
            f'<a:bodyPr wrap="square" lIns="{pad}" tIns="{pad}" rIns="{pad}" bIns="{pad}" anchor="{anchor}"/>'
            f'<a:lstStyle/>'
            f'{"".join(p_xml_parts)}'
            f'</p:txBody>'
            f'</p:sp>'
        )

    def add_card(
        self,
        x: float,
        y: float,
        w: float,
        h: float,
        badge_text: str,
        title: str,
        bullets: list[str],
        accent_hex: str = "0284C7",
        fill_hex: str = "FFFFFF",
        border_hex: str = "CBD5E1",
        title_hex: str = "0F172A",
        body_hex: str = "334155",
        bullet_pt: float = 11.5,
    ) -> None:
        self.add_rect(x, y, w, h, fill_hex=fill_hex, border_hex=border_hex, border_pt=1.35, rounded=True)
        self.add_rect(x + 0.14, y + 0.14, min(w - 0.28, max(1.35, len(badge_text) * 0.088 + 0.3)), 0.30, fill_hex=accent_hex, rounded=True)
        self.add_textbox(
            x + 0.18,
            y + 0.13,
            w - 0.36,
            0.32,
            [(badge_text, 9.5, "FFFFFF", True, "l")],
            anchor="ctr",
            pad_in=0.02,
        )
        paras: list[tuple[str, int, str, bool, str]] = [(title, 14, title_hex, True, "l")]
        for b in bullets:
            paras.append((f"• {b}", int(round(bullet_pt)), body_hex, False, "l"))
        self.add_textbox(x + 0.14, y + 0.48, w - 0.28, h - 0.56, paras, anchor="t", pad_in=0.04)

    def add_table(
        self,
        x: float,
        y: float,
        w: float,
        h: float,
        col_weights: list[float],
        headers: list[str],
        rows: list[list[str]],
        header_fill: str = "0F172A",
        font_pt: int = 10,
    ) -> None:
        sid = self._alloc_id()
        total_w = sum(col_weights)
        col_emus = [int(round(inch(w) * (cw / total_w))) for cw in col_weights]
        row_count = 1 + len(rows)
        row_emu = max(inch(0.32), int(round(inch(h) / max(1, row_count))))
        grid_xml = "".join(f'<a:gridCol w="{cw}"/>' for cw in col_emus)

        def cell_xml(text: str, bg_hex: str, fg_hex: str, bold: bool, align: str = "l") -> str:
            b_attr = ' b="1"' if bold else ' b="0"'
            sz = font_pt * 100
            return (
                f'<a:tc>'
                f'<a:txBody>'
                f'<a:bodyPr lIns="72000" rIns="72000" tIns="45000" bIns="45000" anchor="ctr"/>'
                f'<a:lstStyle/>'
                f'<a:p><a:pPr algn="{align}"/><a:r>'
                f'<a:rPr lang="vi-VN" sz="{sz}"{b_attr} dirty="0">'
                f'<a:solidFill><a:srgbClr val="{fg_hex}"/></a:solidFill>'
                f'<a:latin typeface="Segoe UI"/><a:ea typeface="Segoe UI"/>'
                f'</a:rPr>'
                f'<a:t>{nfc_xml(text)}</a:t>'
                f'</a:r></a:p>'
                f'</a:txBody>'
                f'<a:tcPr>'
                f'<a:lnL w="12700"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:lnL>'
                f'<a:lnR w="12700"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:lnR>'
                f'<a:lnT w="12700"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:lnT>'
                f'<a:lnB w="12700"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:lnB>'
                f'<a:solidFill><a:srgbClr val="{bg_hex}"/></a:solidFill>'
                f'</a:tcPr>'
                f'</a:tc>'
            )

        tr_parts: list[str] = []
        tr_parts.append(
            f'<a:tr h="{row_emu}">'
            + "".join(cell_xml(hdr, header_fill, "FFFFFF", True, "l") for hdr in headers)
            + "</a:tr>"
        )
        for idx, r in enumerate(rows):
            bg = "F8FAFC" if idx % 2 == 0 else "EFF6FF"
            tr_parts.append(
                f'<a:tr h="{row_emu}">'
                + "".join(cell_xml(val, bg, "0F172A", c_idx == 0, "l") for c_idx, val in enumerate(r))
                + "</a:tr>"
            )

        self.shapes.append(
            f'<p:graphicFrame>'
            f'<p:nvGraphicFramePr>'
            f'<p:cNvPr id="{sid}" name="Table {sid}"/>'
            f'<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr>'
            f'<p:nvPr/>'
            f'</p:nvGraphicFramePr>'
            f'<p:xfrm><a:off x="{inch(x)}" y="{inch(y)}"/><a:ext cx="{inch(w)}" cy="{inch(h)}"/></p:xfrm>'
            f'<a:graphic>'
            f'<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">'
            f'<a:tbl>'
            f'<a:tblPr firstRow="1" bandRow="1"/>'
            f'<a:tblGrid>{grid_xml}</a:tblGrid>'
            f'{"".join(tr_parts)}'
            f'</a:tbl>'
            f'</a:graphicData>'
            f'</a:graphic>'
            f'</p:graphicFrame>'
        )

    def add_image(
        self,
        img_path: Path,
        x: float,
        y: float,
        w: float,
        h: float,
        caption: str | None = None,
        frame_fill: str = "0F172A",
        border_hex: str = "38BDF8",
    ) -> None:
        if not img_path.is_file():
            return
        png_bytes = img_path.read_bytes()
        px_w, px_h = read_png_dimensions(png_bytes)
        self.add_rect(x, y, w, h, fill_hex=frame_fill, border_hex=border_hex, border_pt=1.5, rounded=True)

        cap_h = 0.34 if caption else 0.0
        pad = 0.08
        avail_w = max(0.2, w - pad * 2)
        avail_h = max(0.2, h - pad * 2 - cap_h)
        scale = min(avail_w / px_w, avail_h / px_h)
        draw_w = px_w * scale
        draw_h = px_h * scale
        draw_x = x + pad + (avail_w - draw_w) / 2.0
        draw_y = y + pad + (avail_h - draw_h) / 2.0

        rel_id = f"rIdImg{len(self.image_rels) + 1}"
        self.image_rels.append((rel_id, img_path))
        sid = self._alloc_id()
        self.shapes.append(
            f'<p:pic>'
            f'<p:nvPicPr>'
            f'<p:cNvPr id="{sid}" name="{nfc_xml(img_path.name)}"/>'
            f'<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>'
            f'<p:nvPr/>'
            f'</p:nvPicPr>'
            f'<p:blipFill>'
            f'<a:blip r:embed="{rel_id}"/>'
            f'<a:stretch><a:fillRect/></a:stretch>'
            f'</p:blipFill>'
            f'<p:spPr>'
            f'<a:xfrm><a:off x="{inch(draw_x)}" y="{inch(draw_y)}"/><a:ext cx="{inch(draw_w)}" cy="{inch(draw_h)}"/></a:xfrm>'
            f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
            f'</p:spPr>'
            f'</p:pic>'
        )
        if caption:
            self.add_textbox(
                x + 0.10,
                y + h - cap_h - 0.03,
                w - 0.20,
                cap_h,
                [(caption, 9, "E2E8F0", True, "ctr")],
                anchor="ctr",
                pad_in=0.01,
            )

    def add_header_and_footer(
        self,
        kicker: str,
        title: str,
        speaker_point: str,
        accent_hex: str = "0284C7",
    ) -> None:
        bg_hex = "0B1120" if self.dark_mode else "F8FAFC"
        self.add_rect(0, 0, 13.333333, 7.5, fill_hex=bg_hex, rounded=False)
        self.add_rect(0, 0, 13.333333, 0.09, fill_hex=accent_hex, rounded=False)

        title_fg = "F8FAFC" if self.dark_mode else "0F172A"
        kicker_fg = "38BDF8" if self.dark_mode else accent_hex
        self.add_textbox(
            0.52,
            0.18,
            10.8,
            0.30,
            [(kicker.upper(), 10, kicker_fg, True, "l")],
            anchor="ctr",
            pad_in=0.01,
        )
        self.add_textbox(
            0.52,
            0.44,
            11.2,
            0.52,
            [(title, 21, title_fg, True, "l")],
            anchor="ctr",
            pad_in=0.01,
        )
        # Slide badge top-right
        self.add_rect(11.88, 0.24, 0.96, 0.42, fill_hex="1E293B" if not self.dark_mode else "1E3A8A", border_hex=accent_hex, rounded=True)
        self.add_textbox(
            11.88,
            0.24,
            0.96,
            0.42,
            [(f"{self.slide_num:02d} / 15", 10, "FFFFFF", True, "ctr")],
            anchor="ctr",
            pad_in=0.01,
        )
        # Bottom speaker callout strip
        strip_bg = "1E293B" if self.dark_mode else "0F172A"
        self.add_rect(0.50, 6.82, 12.33, 0.50, fill_hex=strip_bg, border_hex=accent_hex, border_pt=1.2, rounded=True)
        self.add_textbox(
            0.66,
            6.84,
            12.02,
            0.46,
            [(f"Điểm nhấn Hội đồng: {speaker_point}", 10, "F8FAFC", True, "l")],
            anchor="ctr",
            pad_in=0.02,
        )

    def to_xml(self) -> str:
        return (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
            '<p:cSld>'
            '<p:spTree>'
            '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
            '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>'
            '<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
            f'{"".join(self.shapes)}'
            '</p:spTree>'
            '</p:cSld>'
            '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>'
            '</p:sld>'
        )


def load_latest_asr_summary() -> dict[str, str]:
    v33_path = ROOT / "docs" / "overnight" / "20261127" / "evidence" / "v33-phowhisper-small-5stage-wiseft.json"
    v32_path = ROOT / "docs" / "overnight" / "20261127" / "evidence" / "v32-wiseft-asr-benchmark.json"
    summary = {
        "pinned_count": "14",
        "row4_name": "phowhisper-base-vi-5stage-v4 (α=0.35)",
        "row4_clean": "90/116 (77.59%)",
        "row4_opus": "90/116 (77.59%)",
        "row4_stage": "40/77 (51.95%) · 211/378 (55.82%, CER 0.1056)",
        "row5_name": "phowhisper-small-vi-5stage-v3 (α=0.50)",
        "row5_clean": "97/116 (83.62%)",
        "row5_opus": "92/116 (79.31%)",
        "row5_stage": "46/77 (59.74%) · 248/378 (65.61%, CER 0.1111)",
    }
    if v32_path.is_file():
        try:
            d32 = json.loads(v32_path.read_text(encoding="utf-8"))
            comp = (d32.get("comparisonSummary") or {}).get("phowhisper-base-vi-5stage-v4")
            alpha_star = (d32.get("wiseFtMethod") or {}).get("selectedAlphaStar")
            if isinstance(comp, dict) and comp.get("devClean116Exact") is not None:
                dc_ex = int(comp["devClean116Exact"])
                do_ex = int(comp["devOpusMic116Exact"])
                ho_ex = int(comp["blindHoldout77Exact"])
                ho_acc = float(comp["blindHoldout77Accuracy"]) * 100.0
                v30_ex4 = int(comp["v30Full378Exact"])
                v30_acc4 = v30_ex4 * 100.0 / 378.0
                st_cer = float(comp["v30Full378Cer"])
                alpha_lbl = f"α={alpha_star:.2f}" if isinstance(alpha_star, (int, float)) else "WiSE-FT"
                summary["row4_name"] = f"phowhisper-base-vi-5stage-v4 ({alpha_lbl})"
                summary["row4_clean"] = f"{dc_ex}/116 ({dc_ex * 100.0 / 116.0:.2f}%)"
                summary["row4_opus"] = f"{do_ex}/116 ({do_ex * 100.0 / 116.0:.2f}%)"
                summary["row4_stage"] = f"{ho_ex}/77 ({ho_acc:.2f}%) · {v30_ex4}/378 ({v30_acc4:.2f}%, CER {st_cer:.4f})"
        except Exception:
            pass
    if v33_path.is_file():
        try:
            d33 = json.loads(v33_path.read_text(encoding="utf-8"))
            comp33 = (d33.get("comparisonSummary") or {}).get("phowhisper-small-vi-5stage-v3")
            alpha33 = (d33.get("wiseFtMethod") or {}).get("selectedAlphaStar")
            if isinstance(comp33, dict) and comp33.get("devClean116Exact") is not None:
                summary["pinned_count"] = str(d33.get("totalPinnedModelsInEnginePy") or 14)
                dc_s = int(comp33["devClean116Exact"])
                do_s = int(comp33["devOpusMic116Exact"])
                ho_ex33 = int(comp33["blindHoldout77Exact"])
                ho_s = float(comp33["blindHoldout77Accuracy"]) * 100.0
                v30_ex = int(comp33["v30Full378Exact"])
                v30_acc = v30_ex * 100.0 / 378.0
                v30_cer = float(comp33["v30Full378Cer"])
                alpha_lbl33 = f"α={alpha33:.2f}" if isinstance(alpha33, (int, float)) else "WiSE-FT"
                summary["row5_name"] = f"phowhisper-small-vi-5stage-v3 ({alpha_lbl33})"
                summary["row5_clean"] = f"{dc_s}/116 ({dc_s * 100.0 / 116.0:.2f}%)"
                summary["row5_opus"] = f"{do_s}/116 ({do_s * 100.0 / 116.0:.2f}%)"
                summary["row5_stage"] = f"{ho_ex33}/77 ({ho_s:.2f}%) · {v30_ex}/378 ({v30_acc:.2f}%, CER {v30_cer:.4f})"
        except Exception:
            pass
    return summary


def resolve_shot_path(fname: str) -> Path:
    candidates = [
        ROOT / ".cache" / "qa" / "v30" / fname,
        ROOT / ".cache" / "qa" / "v32" / fname,
        ROOT / ".cache" / "qa" / "v31" / fname,
        ROOT / "docs" / "overnight" / "20261127" / "screenshots" / fname,
    ]
    for cand in candidates:
        if cand.is_file():
            return cand
    return candidates[0]


def build_15_slides() -> list[SlideBuilder]:
    assets_4d = ROOT / "apps" / "web" / "public" / "assets" / "4d"
    asr = load_latest_asr_summary()
    slides: list[SlideBuilder] = []

    # SLIDE 1: Cover & Ethical Positioning
    s1 = SlideBuilder(1, dark_mode=True)
    s1.add_rect(0, 0, 13.333333, 7.5, fill_hex="0B1120", rounded=False)
    s1.add_rect(0, 0, 13.333333, 0.12, fill_hex="F59E0B", rounded=False)
    s1.add_rect(0.55, 0.45, 5.85, 0.38, fill_hex="1E3A8A", border_hex="38BDF8", rounded=True)
    s1.add_textbox(0.65, 0.45, 5.65, 0.38, [("BẢO VỆ ĐỒ ÁN TỐT NGHIỆP · ĐH ĐẠI NAM · CNTT 17-08 · 2026–2027", 9.8, "F8FAFC", True, "l")], anchor="ctr")
    s1.add_textbox(
        0.55,
        0.96,
        7.35,
        2.50,
        [
            ("SPEAKUP KIDS v3.3.0", 30, "FACC15", True, "l"),
            ("Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ", 16.5, "F8FAFC", True, "l"),
            ("SV: Dương Trọng Tuấn (MSV 1771020715 · Lớp CNTT 17-08) · GVHD: ThS. Lê Tuấn Anh · 13 Tuyến Web · 98 OpenAPI Ops · 27 Mô hình Prisma", 10.8, "94A3B8", False, "l"),
        ],
    )
    s1.add_card(
        0.55,
        3.62,
        7.35,
        2.85,
        badge_text="TUYÊN BỐ ĐỊNH VỊ GIÁO DỤC PHI LÂM SÀNG & LIÊM CHÍNH KHOA HỌC",
        title="Công cụ giáo dục phi lâm sàng — 0 ký hiệu % — Trung thực ranh giới dữ liệu",
        bullets=[
            "KHÔNG chẩn đoán y khoa / rối loạn ngôn ngữ; KHÔNG hiển thị % trên giao diện trẻ (/hoc, /mua-chu) & /phu-huynh; ẩn điểm dưới cổng người lớn.",
            "Chấm âm vị Bắc Bộ wav2vec2-vi-north-pron-v2 (int8 ONNX · 48 âm vị CTC · F1 = 89,86% · khen nhầm 1,59% · P50 = 29,87 ms).",
            "13 tuyến trang thực tế trên :3100 & HTTPS VPS speakup.160-250-133-168.sslip.io (dựng cục bộ 1 lệnh scripts/local-stack.ts).",
            "Phân tách 4 cấp bằng chứng (E-1..E-4); childConsentFieldDataUsed=false; PhoWhisper calibrated=false; G5-01/G5-03 = NOT_VERIFIED.",
        ],
        accent_hex="D97706",
        fill_hex="1E293B",
        border_hex="F59E0B",
        title_hex="FEF08A",
        body_hex="F1F5F9",
        bullet_pt=10.5,
    )
    s1.add_image(
        resolve_shot_path("v30_01_guest_home_4d.png"),
        8.12,
        0.55,
        4.68,
        3.85,
        caption="Giao diện Trang chủ trên :3100 & Lộ trình Ngữ âm 5 Bậc (1440×900)",
    )
    s1.add_image(
        assets_4d / "mascot-chich-celebrate-4d.png",
        8.12,
        4.55,
        2.25,
        1.92,
        caption="Nhân vật đồng hành Chim Chích",
    )
    s1.add_card(
        10.50,
        4.55,
        2.30,
        1.92,
        badge_text="SỐ LIỆU v3.3.0",
        title="Quy mô Kiểm chứng",
        bullets=[
            "2.606 bài 5 Bậc · 3.227 WAV",
            "ONNX F1 = 89,86% (+19,05 pp)",
            "CPU P50: 29,87 / 46,43 ms",
            "454+147+176 Tests · 19/19",
        ],
        accent_hex="0EA5E9",
        fill_hex="1E293B",
        border_hex="38BDF8",
        title_hex="F8FAFC",
        body_hex="E2E8F0",
        bullet_pt=9.6,
    )
    s1.add_rect(0.55, 6.76, 12.25, 0.50, fill_hex="0F172A", border_hex="38BDF8", rounded=True)
    s1.add_textbox(0.72, 6.78, 11.9, 0.46, [("Điểm nhấn Hội đồng: Nền tảng giáo dục phi lâm sàng hợp nhất mô hình chấm âm vị Bắc Bộ ONNX int8 (F1 = 89,86%, P50 = 29,87 ms, McNemar 35:2) với khung bảo vệ dữ liệu trẻ em Việt Nam.", 10, "F8FAFC", True, "l")], anchor="ctr")
    slides.append(s1)

    # SLIDE 2: Problem, /hoc Daily Path & Two-Surface Pedagogy
    s2 = SlideBuilder(2)
    s2.add_header_and_footer(
        "Trang 2 · Đặt vấn đề & Kiến trúc Sư phạm Hai Bề mặt",
        "Bài toán Luyện nói tại Gia đình & Thiết kế Tách bạch Hai Bề mặt Sư phạm",
        "Bề mặt trẻ (/hoc) kết hợp gương khẩu hình cục bộ, 10 mặt cắt thanh đạo, 5 hộp ôn tập Leitner, phản hồi 3 phần (0 %) và chế độ vùng đa ngữ.",
        accent_hex="0284C7",
    )
    s2.add_card(
        0.52,
        1.12,
        4.00,
        5.48,
        badge_text="KHOẢNG TRỐNG THỰC TIỄN",
        title="4 hạn chế khi trẻ thực hành tại nhà",
        bullets=[
            "Nhiều công cụ chỉ dừng ở từ đơn rời rạc, thiếu lộ trình phân bậc từ âm đơn lên cụm từ và truyện kể.",
            "Bộ nhận dạng chữ người lớn tự sửa lỗi nói ngọng hoặc gắn nhãn '85% chuẩn' gây hiểu lầm lâm sàng và làm trẻ e ngại.",
            "Thiếu cơ chế lặp lại ngắt quãng bền vững và thiếu chế độ ưu tiên âm cuối/thanh điệu cho trẻ ở vùng đa ngữ.",
            "Thiếu công cụ để phụ huynh nghe đối chiếu chậm Mẫu → Con và xác nhận các lượt thu chưa rõ một cách an toàn.",
        ],
        accent_hex="DC2626",
    )
    s2.add_card(
        4.68,
        1.12,
        4.00,
        5.48,
        badge_text="THIẾT KẾ HAI BỀ MẶT SPEAKUP KIDS",
        title="Bề mặt Trẻ (/hoc) & Không gian Người lớn",
        bullets=[
            "Bề mặt trẻ: chữ >= 18px, 1 hành động chính, gương khẩu hình trên RAM, vòng ôn từ chưa tròn & 5 hộp Leitner (1/2/4/7/14 ngày).",
            "10 mặt cắt dọc thanh đạo + phản hồi tô màu 3 phần (Âm đầu · Vần & Âm cuối · Thanh điệu) theo nhãn chính tả học đường.",
            "Gióng hàng câu nhiều tiếng Needleman–Wunsch; chế độ Tăng cường Tiếng Việt vùng đa ngữ ưu tiên 6 thanh & âm cuối khép.",
            "Không gian người lớn (/phu-huynh, /workspace/*): khóa cổng người lớn, ghim nhóm âm trọng tâm, phiếu tuần A4 không PII.",
        ],
        accent_hex="0284C7",
    )
    s2.add_image(
        resolve_shot_path("v30_03_practice_mouth_4d.png"),
        8.84,
        1.12,
        3.98,
        5.48,
        caption="Màn hình Luyện nói của trẻ: Gương khẩu hình cục bộ & Phản hồi 0 ký hiệu %",
    )
    slides.append(s2)

    # SLIDE 3: 5-Stage Vietnamese Curriculum (2,606 Approved) & 10 Phoneme Groups
    s3 = SlideBuilder(3)
    s3.add_header_and_footer(
        "Trang 3 · Giáo trình Ngữ âm Tiếng Việt 5 Bậc & 10 Nhóm Âm vị",
        "Giáo trình Tiếng Việt 5 Bậc (2.606 Bài APPROVED) · 3.227 WAV 16 kHz & 504/588 SVG",
        "Kiểm toán nghiêm ngặt 2.606/2.606 bài APPROVED hợp lệ (2.605 bài xác thực âm thanh trực tiếp) phủ 10 nhóm âm vị, 320 bài Bắc–Nam & 56 truyện nhánh.",
        accent_hex="059669",
    )
    s3.add_table(
        0.52,
        1.12,
        7.65,
        3.35,
        col_weights=[1.25, 1.85, 0.95, 2.75],
        headers=["Bậc học", "Đơn vị Ngữ âm", "Số bài", "Trọng tâm Sư phạm & Ví dụ Điển hình"],
        rows=[
            ["STAGE_1", "Khẩu hình & Âm tiết nền", "297", "Khởi động môi lưỡi 30s, luồng hơi & 6 thanh cơ bản (a, cá, lá, nghé non)"],
            ["STAGE_2", "Từ đơn & 10 nhóm đối âm", "598", "Cặp đối lập tối thiểu l/n, tr/ch, s/x, r/d/gi, hỏi/ngã, -n/-ng, -t/-c, -m/-p"],
            ["STAGE_3", "Từ ghép & Từ láy 2–3 tiếng", "841", "Đoàn tàu tách tiếng đồng bộ thời lượng & 320 bài song giọng Bắc – Nam"],
            ["STAGE_4", "Cụm từ & Câu khung 3–8 tiếng", "568", "Nhịp 3 phách câu giao tiếp gia đình, đồng dao & học đường Việt Nam"],
            ["STAGE_5", "Hội thoại & Truyện nhánh", "302", "56 truyện kể làng quê phân nhánh tương tác bằng giọng nói"],
        ],
        header_fill="065F46",
        font_pt=10,
    )
    s3.add_card(
        0.52,
        4.62,
        7.65,
        1.98,
        badge_text="KHO ĐA PHƯƠNG TIỆN BẢN QUYỀN SẠCH & KHO MỞ RỘNG 10.000 MỤC",
        title="Kiểm định cấu trúc RIFF/WAV (WAVE_FORMAT_EXTENSIBLE) & SVG không chữ",
        bullets=[
            "3.227 tệp WAV 16 kHz (gồm 159 WAV CC0-1.0 & 378 WAV giáo trình 5 Bậc chuẩn hóa; invalidCount = 0).",
            "504 tranh SVG cơ sở không chứa thẻ <text> (trên tổng 588 tệp SVG) + 474 ảnh PNG 240×240 di động + 16 PNG chủ đề.",
            "Bộ 100 cặp tối thiểu Bắc Bộ (/quan-tri/thu-mau) + kho mở rộng 10.000 mục ở trạng thái VALIDATED (approved = false).",
        ],
        accent_hex="059669",
        bullet_pt=10.3,
    )
    s3.add_image(
        resolve_shot_path("v30_04_5stage_map_4d.png"),
        8.34,
        1.12,
        4.48,
        5.48,
        caption="Bản đồ Phiêu lưu 5 Bậc Ngữ âm Tiếng Việt trên ứng dụng Web :3100",
    )
    slides.append(s3)

    # SLIDE 4: Overall 4-Tier Architecture, 13 Web Routes, 98 OpenAPI Operations & 27 Prisma Models
    s4 = SlideBuilder(4)
    s4.add_header_and_footer(
        "Trang 4 · Kiến trúc Hệ thống 4 Tầng & Hợp đồng Dữ liệu",
        "Kiến trúc 4 Tầng · 13 Tuyến Web (:3100) · 98 Thao tác OpenAPI 3.0.3 & 27 Mô hình Prisma",
        "Tách biệt Backend NestJS (:4000, 87 đường dẫn / 98 thao tác OpenAPI, 27 mô hình Prisma) với dịch vụ xử lý tiếng nói phi trạng thái (:8001).",
        accent_hex="2563EB",
    )
    s4.add_card(
        0.52,
        1.15,
        3.95,
        2.62,
        badge_text="TẦNG 1 · GIAO DIỆN WEB (:3100) & MOBILE",
        title="Next.js 16.5.1 (13 Tuyến) + Expo RN",
        bullets=[
            "13 tuyến Web: /, /about, /hoc, /library, /mua-chu, /non-la-jump, /phu-huynh, /quan-tri/thu-mau, /voice-lab, /workspace*.",
            "Thu âm WebAudio 16 kHz PCM 17-tap Sinc FIR, cao độ MPM/NSDF, tiền ghi 350 ms.",
            "Dùng chung hợp đồng kiểu tĩnh Zod @speakup/contracts.",
        ],
        accent_hex="2563EB",
        bullet_pt=10.0,
    )
    s4.add_card(
        4.68,
        1.15,
        3.95,
        2.62,
        badge_text="TẦNG 2 · LÕI NGHIỆP VỤ (NESTJS :4000)",
        title="87 Đường dẫn / 98 Thao tác OpenAPI",
        bullets=[
            "7 vai trò RBAC trên 3 không gian người lớn; GET /daily-path ấm < 30 ms không giữ khóa FOR UPDATE.",
            "Giữ phiên F5 bằng cookie HttpOnly speakup_rt (0 khóa Web Storage); khóa 423 sau 5 lần sai.",
            "Truyền phát Range/ETag, rào SVG LRU 512 mục, che Cookie trong log & trần luồng Worker 512 KiB.",
        ],
        accent_hex="4F46E5",
        bullet_pt=10.0,
    )
    s4.add_card(
        8.84,
        1.15,
        3.98,
        2.62,
        badge_text="TẦNG 3 · LƯU TRỮ BỀN VỮNG & HÀNG ĐỢI",
        title="27 Mô hình Prisma · Redis 7 · S3Proxy",
        bullets=[
            "PostgreSQL 17 gồm đúng 27 mô hình Prisma + 1 enum JobStatus (User, ChildProfile, Exercise, VoiceSample...).",
            "Hàng đợi BullMQ chỉ chứa mã định danh kỹ thuật (0 lời trẻ, 0 liên kết âm thanh).",
            "S3Proxy riêng tư + sổ cái xóa JSONL ngoài CSDL (reconcileTombstoneLedgerEntries).",
        ],
        accent_hex="0D9488",
        bullet_pt=10.0,
    )
    s4.add_card(
        0.52,
        3.98,
        6.02,
        2.62,
        badge_text="TẦNG 4A · CHẤM ÂM VỊ ONNX & NHÁNH DỰ PHÒNG (:8001)",
        title="wav2vec2-vi-north-pron-v2 (int8 ONNX) + PhoWhisper",
        bullets=[
            "Bộ chấm chính: wav2vec2-vi-north-pron-v2 ONNX int8 (F1 = 89,86%, P50 = 29,87 ms, 0 phụ thuộc torch lúc chạy).",
            f"Dự phòng chép lời câu mở: {asr['pinned_count']} cấu hình PhoWhisper ghim SHA-256 (promptUsed=false, calibrated=false).",
            "Xử lý phi trạng thái hoàn toàn trên RAM, không kết nối PostgreSQL, 0 chuyển giọng trẻ ra ngoài.",
        ],
        accent_hex="D97706",
        bullet_pt=10.1,
    )
    s4.add_card(
        6.78,
        3.98,
        6.04,
        2.62,
        badge_text="TẦNG 4B · CHỈ MỤC HỌC LIỆU NGƯỜI LỚN ZERO-PII (:8002)",
        title="Tường lửa Cách ly Trẻ em & Bộ Phân loại 6 Đầu Cục bộ",
        bullets=[
            "Tường lửa từ chối cứng mã 422 với mọi trường dữ liệu trẻ em (childZeroCloudTransfer=true).",
            "Bộ phân loại chỉ mục cục bộ vi_10k_brain_v1.npz (6 đầu STE-FP16, 7,16 MiB, 10.493 mẫu, 0,64 ms/truy vấn).",
            "Bộ lọc đầu ra chặn tuyệt đối ký hiệu % và thuật ngữ chẩn đoán y khoa theo Luật 134/2025/QH15.",
        ],
        accent_hex="7C3AED",
        bullet_pt=10.1,
    )
    slides.append(s4)

    # SLIDE 5: 7 RBAC Roles, FOR UPDATE + dataEpoch, F5 HttpOnly Cookie & 6 VN Laws
    s5 = SlideBuilder(5)
    s5.add_header_and_footer(
        "Trang 5 · Phân quyền RBAC, Khóa Tương tranh & Pháp lý Việt Nam",
        "7 Vai trò RBAC, Khóa Bi quan FOR UPDATE, Hàng rào dataEpoch & 6 Đạo luật VN",
        "Thu hồi đồng ý tăng dataEpoch + 1 dưới khóa dòng FOR UPDATE hủy tức thì kết quả worker trả muộn; giữ phiên F5 bằng cookie HttpOnly (0 Web Storage).",
        accent_hex="DC2626",
    )
    s5.add_card(
        0.52,
        1.12,
        5.55,
        5.48,
        badge_text="PHÂN QUYỀN, BẢO MẬT PHIÊN & CHỐNG TRANH CHẤP",
        title="7 Vai trò Hợp đồng · FOR UPDATE · Cookie HttpOnly",
        bullets=[
            "7 mã vai trò RBAC (PARENT, GUARDIAN, SPECIALIST, TEACHER, CONTENT_EDITOR, CONTENT_ADMIN, ADMIN) trên 3 không gian người lớn.",
            "Khôi phục phiên F5 qua cookie HttpOnly speakup_rt (trả 204 êm cho Khách, thu hồi sạch khi Đăng xuất; 0 khóa Web Storage).",
            "Mọi đường ghi & thay đổi đồng thuận khóa dòng ChildProfile FOR UPDATE (trong khi đường đọc GET không giữ khóa dòng).",
            "Thu hồi đồng ý nâng dataEpoch + 1, cắt leaseToken: canFinalizeResult() tự hủy mọi kết quả worker trả muộn trên RAM.",
            "Kiểm chứng tự động bằng 4 kịch bản tranh chấp đồng thời trong privacy-races.json (100% đạt).",
        ],
        accent_hex="DC2626",
        bullet_pt=10.3,
    )
    s5.add_table(
        6.26,
        1.12,
        6.56,
        5.48,
        col_weights=[1.55, 2.50, 2.51],
        headers=["Văn bản Pháp luật", "Yêu cầu Pháp lý Cốt lõi", "Hiện thực Hóa Kỹ thuật (10 GREEN_PASS)"],
        rows=[
            ["Luật 91/2025/QH15", "Bảo vệ DLCN nhạy cảm & trẻ em (Điều 24)", "Hộp kiểm mặc định trống, thu hồi tức thì dataEpoch, xuất JSON"],
            ["NĐ 356/2025/NĐ-CP", "Xóa dữ liệu không khôi phục trái phép", "CleanupTask S3 HEAD 404 + sổ cái xóa JSONL sau pg_restore"],
            ["Luật 102/2016/QH13", "Quyền riêng tư & ý kiến trẻ >= 7 tuổi", "Tham vấn riêng cho nhóm 7–8 tuổi (PUT /children/:id/assent)"],
            ["Luật 24/2018 & 116/2025", "An ninh mạng & bảo vệ trẻ trên mạng", "0 trình theo dõi quảng cáo, che giấu Cookie/khóa bí mật trong log"],
            ["Luật 134/2025/QH15", "Minh bạch hệ thống công nghệ số", "Rào minh bạch kết quả tự động, childZeroCloudTransfer=true, calibrated=false"],
        ],
        header_fill="7F1D1D",
        font_pt=9,
    )
    slides.append(s5)

    # SLIDE 6: Primary ONNX Phoneme-Tone Scorer wav2vec2-vi-north-pron-v2 vs PhoWhisper
    s6 = SlideBuilder(6)
    s6.add_header_and_footer(
        "Trang 6 · Mô hình Chấm Âm vị & 6 Thanh Bắc Bộ ONNX int8",
        "wav2vec2-vi-north-pron-v2 (CTC + GOP + DSP v2.1 + Viterbi F0) Đối sánh PhoWhisper",
        "Đạt F1 = 89,86% trên tập mù (+19,05 pp vượt PhoWhisper 70,81%, McNemar 35 : 2), Accuracy = 88,89%, âm cuối F1 = 92,31%, khen nhầm 1,59% (1/63).",
        accent_hex="0284C7",
    )
    s6.add_card(
        0.52,
        1.12,
        5.55,
        5.48,
        badge_text="KIẾN TRÚC ÂM VỊ & THANH ĐIỆU BẮC BỘ (ONNX INT8 · DSP V2.1)",
        title="48 Âm vị CTC + NorthernToneHead 6 Thanh",
        bullets=[
            "Loại bỏ thiên kiến tự sửa lỗi của bộ giải mã ngôn ngữ BPE; chấm độc lập Âm đầu · Vần/Âm cuối · Thanh điệu.",
            "Đầu 6 thanh NorthernToneHead hợp nhất biểu diễn 2 nửa âm tiết 512-D, cầu nối thanh hầu [ʔ] & 1D-Viterbi F0 5 chiều.",
            "Child-VTLN (bách phân vị F0 thứ 85) + GOP + DSP-Fused LLR v2.1 (tỷ số dải cao 4,3–7,8 kHz, LPC-8 âm cuối khép).",
            "Tập đóng băng mù (804 câu / 20 người đọc): PER = 9,95% (15.575 âm vị), độ chính xác 6 thanh Bắc Bộ = 91,25%.",
            "Kết hợp quy hoạch động Needleman–Wunsch gióng hàng câu dài và chuyển vùng biên sang UNCLEAR cho phụ huynh.",
        ],
        accent_hex="0284C7",
        bullet_pt=10.0,
    )
    s6.add_table(
        6.24,
        1.12,
        6.58,
        3.55,
        col_weights=[2.10, 1.45, 1.53, 1.50],
        headers=["Chỉ số Tập Mù (N=126)", "PhoWhisper v4", "wav2vec2-pron-v2", "Độ lợi / Kiểm định"],
        rows=[
            ["Overall F1 · Accuracy", "70,81% · 62,70%", "89,86% · 88,89%", "+19,05 pp · McNemar 35:2"],
            ["Cặp L/N & TR/CH F1", "87,50% / 66,67%", "100,0% / 100,0%", "Tách rõ /l/-/n/, /tr/-/ch/"],
            ["Âm cuối & Âm xát S/X", "68,09% / 58,82%", "92,31% / 85,71%", "+24,22 pp · +26,89 pp"],
            ["6 Thanh · Adult / VTLN", "67,86% · 73/68%", "81,63% · 91/89%", "+13,77 pp · +20,60 pp VTLN"],
            ["Khen nhầm · CPU P50", "9,52% · 406,8 ms", "1,59% · 29,87 ms", "1/63 (<=15%) · 8,8–13,6×"],
        ],
        header_fill="1E3A8A",
        font_pt=8.7,
    )
    s6.add_card(
        6.24,
        4.82,
        6.58,
        1.78,
        badge_text="CỔNG NGHIỆM THU MÙ · KHÓA BẤT BIẾN TRỌNG SỐ & HIỆU CHUẨN",
        title="Khóa calibration.json 30e483c2… · 0/94 Lệch Mẫu Sạch val_eval",
        bullets=[
            "Tiền xử lý khử xung < 8 ms, lọc hài nguồn 50/60 Hz, cổng Wiener < 4,2 kHz & khử vang lớp học có điều kiện RT60 >= 240 ms.",
            "Chuẩn hóa formant 2D & MAX_F0_HZ=620 Hz giữ 0/94 lệch val_eval gốc; độ bền MÔ PHỎNG (N=94): l/n F1=96,30%, freq_axis_x1.20 +1,94 pp.",
        ],
        accent_hex="4F46E5",
        bullet_pt=9.8,
    )
    slides.append(s6)

    # SLIDE 7: CPU ONNX Latency 29.87ms / 46.43ms, Zero-PyAV 0.341ms & 14 PhoWhisper Models
    s7 = SlideBuilder(7)
    s7.add_header_and_footer(
        "Trang 7 · Tối ưu Độ trễ CPU ONNX & Nhánh Dự phòng PhoWhisper",
        f"ONNX CPU 29,87 ms / 46,43 ms · Zero-PyAV 0,341 ms & PhoWhisper ({asr['pinned_count']} Cấu hình)",
        "Suy luận onnxruntime CPU int8 phi khóa 1,59× (0 phụ thuộc torch, 176/176 test giọng nói + 50/51 test kịch bản) đạt P50 = 29,87 ms & 46,43 ms.",
        accent_hex="D97706",
    )
    s7.add_card(
        0.52,
        1.12,
        5.35,
        5.48,
        badge_text="SUY LUẬN CPU INT8 PHI KHÓA & LÔ CTC 3,4×–3,9×",
        title="29,87 ms (/score) · 46,43 ms (/quick) · G2P LRU 2048",
        bullets=[
            "Đồ thị lượng tử hóa QUInt8 (121,3 MB): /score P50 = 29,87 ms, /quick P50 = 46,43 ms (ngưỡng thời lượng 3,0s cho từ ghép 2 tiếng).",
            "Quy hoạch động tiến CTC theo lô ctc_forward_log_likelihood_batch tăng tốc 3,4×–3,9×; vùng nháp F0 luồng giảm 78,9% RAM đỉnh.",
            "Giải mã Zero-PyAV RIFF PCM 16 kHz trong 0,341 ms (+ WAV 24-bit/float32/32–48 kHz qua lọc FIR Blackman 31-tap nhanh gấp 5,1×).",
            "TimestampPreservingWhisperCollator bảo toàn thẻ <|t_end|> kết hợp tăng cường libopus & nội suy trọng số WiSE-FT.",
            "Kiểm soát rò rỉ văn bản (0 rò rỉ trên 745 mục đánh giá) trên cả hai họ base-vi-5stage-v4 & small-vi-5stage-v3.",
        ],
        accent_hex="D97706",
        bullet_pt=9.9,
    )
    s7.add_table(
        6.04,
        1.12,
        6.78,
        3.45,
        col_weights=[2.15, 1.45, 1.55, 1.63],
        headers=["Mô hình CTranslate2 int8", "Clean Dev 116", "WebM/Opus 116", "5-Bậc 378 / Holdout"],
        rows=[
            ["vinai/PhoWhisper-base (gốc)", "42/116 (36.21%)", "— (cơ sở)", "Holdout 22.08% · CER 1.7290"],
            ["phowhisper-tiny-vi-short", "Khớp từ ngắn", "0/9 khen nhầm dấu", "Holdout 54.00% · P50 258ms"],
            ["phowhisper-base-vi-short-v2", "95/116 (81.90%)", "93/116 (80.17%)", "Holdout 48.05% / 50.65%"],
            [asr["row4_name"], asr["row4_clean"], asr["row4_opus"], asr["row4_stage"]],
            [asr["row5_name"], asr["row5_clean"], asr["row5_opus"], asr["row5_stage"]],
        ],
        header_fill="92400E",
        font_pt=9,
    )
    s7.add_card(
        6.04,
        4.74,
        6.78,
        1.86,
        badge_text="CỔNG CHẤTƯỢNG ÂM THANH & RANH GIỚI HIỆU CHUẨN",
        title="Bác bỏ nhiễu 8/8 · Vòng đệm pronTelemetry (maxlen = 128)",
        bullets=[
            "Silero VAD 1 lượt + cổng RMS/clipping bác bỏ 8/8 mẫu nhiễu (im lặng, quạt gió, hài nguồn 50 Hz, gõ tay, cắt đỉnh).",
            "Nhánh dự phòng PhoWhisper luôn giữ promptUsed=false và calibrated=false, không sinh điểm phần trăm phát âm.",
        ],
        accent_hex="B45309",
        bullet_pt=10.3,
    )
    slides.append(s7)

    # SLIDE 8: Browser 16 kHz PCM FIR Capture & 5 Unified Canvas 2D Voice Games
    s8 = SlideBuilder(8, dark_mode=True)
    s8.add_header_and_footer(
        "Trang 8 · Thu âm Trình duyệt 16 kHz PCM FIR & 5 Trò chơi Giọng nói",
        "Thu âm 16 kHz PCM 17-tap Sinc FIR (+5,67 dB) & 5 Trò chơi Giọng nói trên Canvas 2D",
        "Bảo toàn năng lượng tần số cao 4,0–7,6 kHz cho phụ âm xát/âm cuối; cả 5 trò chơi kiểm tra chặt consentActive và trần <= 20 phút/ngày/nguồn.",
        accent_hex="38BDF8",
    )
    s8.add_card(
        0.52,
        1.12,
        4.45,
        5.48,
        badge_text="ĐƯỜNG ỐNG WEBAUDIO & 5 TRÒ CHƠI CANVAS 60FPS",
        title="16 kHz PCM FIR · Cao độ MPM · Khóa Đồng thuận",
        bullets=[
            "Mở getUserMedia đồng bộ dòng 1 cho mọi vai trò, nhúng 9 phông tĩnh .woff2 tiếng Việt chuẩn WebKit & lọc 17-tap Sinc FIR +5,671 dB (fMP4/AAC/CAF).",
            "Vòng đệm tiền ghi PcmPreRoll 350 ms giữ trọn phụ âm đầu + ước lượng cao độ MPM (NSDF 85–520 Hz, hạ mẫu 2:1 không cấp phát).",
            "/mua-chu nạp thẻ đến hạn từ /review-queue (46,43 ms P50) cập nhật hộp Leitner; /non-la-jump có 5 bộ cặp tối thiểu đơn âm.",
            "G1..G3 hỗ trợ nghe chậm 0,78×, dải giai điệu 6 thanh (G2), nạp trước nhánh truyện (G3) và khóa turnEpoch chống phản hồi trễ.",
            "Chặn mở micro khi !consentActive; áp trần bảo vệ giọng nói phía máy chủ (<= 150 điểm & <= 20 phút/ngày/nguồn).",
        ],
        accent_hex="0EA5E9",
        fill_hex="1E293B",
        border_hex="38BDF8",
        title_hex="F8FAFC",
        body_hex="E2E8F0",
        bullet_pt=9.8,
    )
    s8.add_image(
        resolve_shot_path("v30_06_game_g1_nonla_4d.png"),
        5.15,
        1.12,
        3.75,
        2.64,
        caption="G1: Phi Đội Nón Lá (Phân biệt cặp đối lập tối thiểu)",
    )
    s8.add_image(
        resolve_shot_path("v30_07_game_g2_crystal_4d.png"),
        9.06,
        1.12,
        3.75,
        2.64,
        caption="G2: Vườn Pha Lê 6 Thanh (Dải giai điệu & đường nét F0)",
    )
    s8.add_image(
        resolve_shot_path("v30_08_game_g3_story_4d.png"),
        5.15,
        3.96,
        3.75,
        2.64,
        caption="G3: Truyện Kể Phân Nhánh (Hội thoại tương tác Bậc 3–5)",
    )
    s8.add_image(
        resolve_shot_path("v30_05_games_hub_4d.png"),
        9.06,
        3.96,
        3.75,
        2.64,
        caption="Góc Trò chơi Giọng nói (Chấm trực tiếp ONNX + Dự phòng không mic)",
    )
    slides.append(s8)

    # SLIDE 9: /phu-huynh Qualitative Guardian Dashboard, O(E+S) Recommendations & A4 Printout
    s9 = SlideBuilder(9)
    s9.add_header_and_footer(
        "Trang 9 · Góc Phụ huynh /phu-huynh Định tính & Xếp hạng Gợi ý",
        "Góc Phụ huynh /phu-huynh (0 % · Thẻ 5 Phút Tối Nay · Phiếu A4 0 PII) & Gợi ý O(E + S)",
        "Trang /phu-huynh tải ấm < 30 ms, cam kết 0 ký hiệu %, biểu đồ 7 ngày Asia/Ho_Chi_Minh, thẻ 5 phút tối nay (16 kHz + 0,8×) & phiếu tuần A4 không PII.",
        accent_hex="7C3AED",
    )
    s9.add_card(
        0.52,
        1.12,
        6.00,
        5.48,
        badge_text="GÓC PHỤ HUYNH /PHU-HUYNH & BÁO CÁO 14 NGÀY",
        title="Đồng hành Định tính (0 %) · Duyệt Lượt UNCLEAR 0,8×",
        bullets=[
            "Nhịp đồng hành 7 ngày & báo cáo 14 ngày (/report) duyệt một lượt O(N) theo múi giờ Asia/Ho_Chi_Minh, biểu đồ SVG có <title>/<desc>.",
            "Thẻ 'Gợi ý 5 phút tối nay cùng con' phát mẫu miền Bắc 16 kHz một chạm kèm công tắc chậm 0,8× và ghim 1–3 nhóm âm trọng tâm.",
            "Phiếu tóm tắt tuần khổ A4 không chứa PII; lời dẫn cặp L/N theo khung PCC-S/PCC-D (Ben Phạm & McLeod: rèn chuẩn chính tả, phi bệnh lý).",
            "Khay nghe chậm 0,8× và xác nhận lũy đẳng (idempotent) các lượt thu UNCLEAR mà không hạ hộp Leitner của trẻ.",
            "Hợp nhất qua effectiveObservation() chống cộng trùng; tuyệt đối không dùng văn bản sinh tự do để đánh giá trẻ.",
        ],
        accent_hex="7C3AED",
        bullet_pt=10.3,
    )
    s9.add_card(
        6.72,
        1.12,
        6.10,
        5.48,
        badge_text="GỢI Ý MỘT LƯỢT O(E + S) & BỘ PHÂN LOẠI CHỈ MỤC 6 ĐẦU",
        title="Xếp hạng Bài luyện P95 = 24,16 ms & vi_10k_brain_v1.npz",
        bullets=[
            "Tiền lập chỉ mục phiên luyện bằng bảng băm giúp xếp hạng gợi ý 5 bậc ưu tiên trên kho 10.000 bài đạt P95 = 24,16 ms.",
            "Tệp chỉ mục học liệu cục bộ vi_10k_brain_v1.npz (7,16 MiB, 10.493 mẫu, STE-FP16) phân loại 6 đầu trong 0,64 ms/truy vấn.",
            "Độ chính xác tập kiểm thử truy vấn đạt 100% trên 6 đầu ý định; tổng hợp: intent 100%, tone 99,21%, pair 99,13%, stage 98,59%.",
            "Hỗ trợ lọc thư viện /library nhận diện truy vấn âm cuối (-n/-ng, -t/-c, -m/-p), cặp hỏi/ngã và 6 cặp từ vựng vùng miền.",
            "Hỗ trợ người biên tập tra cứu cặp đối lập tối thiểu chuẩn Unicode NFC hoàn toàn ngoại tuyến, không chạm dữ liệu trẻ.",
        ],
        accent_hex="0D9488",
        bullet_pt=10.4,
    )
    slides.append(s9)

    # SLIDE 10: /workspace/admin Content Studio & /quan-tri/thu-mau Recording Studio
    s10 = SlideBuilder(10, dark_mode=True)
    s10.add_header_and_footer(
        "Trang 10 · Không gian Quản trị /workspace/admin & Phòng Thu Mẫu /quan-tri/thu-mau",
        "Bảng Quản trị Học liệu 5 Bậc (/workspace/admin) & Phòng Thu Mẫu (/quan-tri/thu-mau)",
        "Phân tầng đủ 5 Bậc ưu tiên bài DRAFT mới tạo, truy vấn gộp O(1) theo dataEpoch + AuditEvent, và phòng thu VoiceSample xuất gói 60/20/20.",
        accent_hex="10B981",
    )
    s10.add_card(
        0.52,
        1.12,
        4.60,
        5.48,
        badge_text="BÀN KIỂM DUYỆT HỌC LIỆU & PHÒNG THU MẪU 60/20/20",
        title="Quản trị Truy vấn O(1) & Thu Mẫu Chuẩn 16 kHz",
        bullets=[
            "/quan-tri/thu-mau (VoiceSample): kiểm tra chất lượng tức thời (snrDb, clippingRatio), đối chứng ONNX theo lô & xuất manifest 60/20/20.",
            "Tích hợp kịch bản chuẩn hóa 360 mẫu giọng người lớn phòng thu nguồn mở 16 kHz phủ đều 10 nhóm âm Bắc Bộ (SNR = 36,86 dB, l/n 100%, 0% cắt ngọn).",
            "/workspace/admin: ưu tiên bài DRAFT/mới sửa trải đủ 5 Bậc, phím tắt J/K/Space/X, duyệt lô chỉ nhận bài đủ tư liệu (canApprove).",
            "Tổng hợp hồ sơ bằng 3 truy vấn SQL gộp ($queryRaw) lọc chặt theo c.dataEpoch; nghe lại bản thu no-store ghi vết AuditEvent.",
            "Tab đang chọn đạt độ tương phản >= 8,1:1 trên cả giao diện Sáng và Tối (adult-dark), xuất báo cáo CSV chống chèn công thức.",
        ],
        accent_hex="10B981",
        fill_hex="1E293B",
        border_hex="34D399",
        title_hex="F8FAFC",
        body_hex="E2E8F0",
        bullet_pt=9.9,
    )
    s10.add_image(
        resolve_shot_path("v30_09_admin_overview.png"),
        5.30,
        1.12,
        3.70,
        2.64,
        caption="Tổng quan Hệ thống, Trạng thái Dịch vụ & Phân bố 5 Bậc",
    )
    s10.add_image(
        resolve_shot_path("v30_10_admin_child_360.png"),
        9.12,
        1.12,
        3.70,
        2.64,
        caption="Chi tiết Hồ sơ theo dataEpoch & Phát lại Có Kiểm toán",
    )
    s10.add_image(
        resolve_shot_path("v31_12_admin_dark_mode.png"),
        5.30,
        3.96,
        7.52,
        2.64,
        caption="Không gian Quản trị & Kiểm duyệt Học liệu ở Giao diện Tối (adult-dark) chuẩn WCAG AA",
    )
    slides.append(s10)

    # SLIDE 11: Cross-Platform Mobile App (apps/mobile 147/147 tests, Hermes export & iOS CI)
    s11 = SlideBuilder(11)
    s11.add_header_and_footer(
        "Trang 11 · Ứng dụng Di động Đa nền tảng (apps/mobile)",
        "Ứng dụng Di động Expo / React Native (147/147 Kiểm thử · Hermes) & Quy trình iOS từ Windows",
        "Đạt kiểu tĩnh TS 5.9 & 6.0, 147/147 kiểm thử, xuất sạch bundle Hermes ios/android, vùng chạm >= 48dp (CTA thu âm 64dp) & trần thu 14 giây.",
        accent_hex="0284C7",
    )
    s11.add_card(
        0.52,
        1.12,
        4.30,
        5.48,
        badge_text="BẢO VẬT VÒNG ĐỜI R-11 & 147/147 KIỂM THỬ",
        title="Kiến trúc Mobile Bảo vệ Quyền riêng tư",
        bullets=[
            "withLocalPrivacy.cjs tắt sao lưu đám mây (allowBackup=false), giữ khóa phiên trong RAM, xóa tệp ghi tạm trong khối finally.",
            "Hẹn giờ tự dừng thu an toàn ở 14s; tự khóa ParentGatePrompt (3s nhấn giữ, 0 %) khi xuống nền AppState; khôi phục mic 1 chạm.",
            "Vùng chạm >= 48dp (nút thu chính 64dp), phân loại lỗi HTTP qua proxy ngược, thông báo tiếng Việt điềm tĩnh & ghi chú phương ngữ.",
            "Đồng bộ Lộ trình hôm nay (LESSON, WORD_RAIN, NON_LA_JUMP), bộ đệm bài công khai 0 định danh & khay duyệt UNCLEAR 0,8×.",
            "Sạch kiểu tĩnh TS 5.9.3 & 6.0.3, 147/147 kiểm thử đạt, đóng gói sạch npx expo export cho cả ios & android.",
        ],
        accent_hex="0284C7",
        bullet_pt=10.1,
    )
    s11.add_card(
        4.98,
        1.12,
        4.15,
        5.48,
        badge_text="QUY TRÌNH BIÊN DỊCH IOS TỪ WINDOWS ($0 CHI PHÍ)",
        title="GitHub Actions macOS -> Sideloadly",
        bullets=[
            "Bước 1: Chạy node scripts/prepush-check.mjs --all (0 khóa bí mật, 0 tệp âm thanh) trên Windows trước khi đẩy mã.",
            "Bước 2: Workflow ios-unsigned.yml chạy expo prebuild ios + pod install trên máy chủ macOS của GitHub Actions.",
            "Bước 3: Biên dịch xcodebuild iphoneos với CODE_SIGNING_ALLOWED=NO và đóng gói tạo tác .ipa.",
            "Bước 4: Tải .ipa về máy Windows, ký cục bộ qua Sideloadly bằng tài khoản Apple cá nhân miễn phí (hiệu lực 7 ngày).",
            "Cấu hình kết nối mạng LAN nội bộ theo ADR 0007 & ADR 0008.",
        ],
        accent_hex="4F46E5",
        bullet_pt=10.3,
    )
    s11.add_image(
        resolve_shot_path("v30_02_guest_mobile_390.png"),
        9.30,
        1.12,
        3.52,
        5.48,
        caption="Khung hình Di động 390×844 (0px tràn ngang, vùng chạm >= 48px)",
    )
    slides.append(s11)

    # SLIDE 12: 30-Day Retention (HEAD 404) & External JSONL Tombstone Ledger
    s12 = SlideBuilder(12)
    s12.add_header_and_footer(
        "Trang 12 · Lưu trữ Hạn định 30 Ngày & Phục hồi Chống Hồi sinh Dữ liệu",
        "Lưu trữ Hạn định 30 Ngày (HEAD 404) & Sổ cái Xóa JSONL Chống Hồi sinh Sau pg_restore",
        "Hàng rào chặn đọc quá 30 ngày ngay lúc truy vấn kết hợp đối chiếu sổ cái xóa JSONL ngoài CSDL (reconcileTombstoneLedgerEntries) trước khi mở cổng.",
        accent_hex="0D9488",
    )
    s12.add_card(
        0.52,
        1.15,
        6.00,
        5.42,
        badge_text="THU HỒI QUÁ HẠN & HÀNG RÀO ĐỌC 30 NGÀY",
        title="Khóa Tư vấn pg_try_advisory_xact_lock(4902)",
        bullets=[
            "Bộ lập lịch retention chạy định kỳ lũy đẳng dưới khóa tư vấn 4902 kết hợp khóa dòng ChildProfile FOR UPDATE.",
            "Cưỡng chế hàng rào chặn đọc bản thu quá 30 ngày ngay tại thời điểm truy vấn trên toàn bộ đường đọc, phát âm thanh & báo cáo.",
            "Mỗi CleanupTask thực hiện xóa đối tượng S3, xác minh phản hồi HEAD 404 và hẹn kiểm tra lặp lại sau 60 giây.",
            "Công bố trung thực giới hạn vật lý: HEAD 404 chứng minh xóa ở tầng giao diện lưu trữ/CSDL, không tuyên bố quá mức là xóa từ tính SSD.",
        ],
        accent_hex="0D9488",
        bullet_pt=10.6,
    )
    s12.add_card(
        6.72,
        1.15,
        6.10,
        5.42,
        badge_text="QUY TRÌNH 5 BƯỚC KHÔI PHỤC CÔ LẬP (BACKUP & RESTORE)",
        title="Đối chiếu Sổ cái Xóa JSONL Ngoài CSDL Chính",
        bullets=[
            "1. Cô lập lưu lượng (dừng mở cổng HTTP :4000 và dừng BullMQ Worker), nạp bản pg_dump vào cơ sở dữ liệu cô lập.",
            "2. Đọc sổ cái sự kiện xóa/thu hồi lưu trên tệp JSONL độc lập ngoài bản chụp CSDL (không bị pg_restore ghi đè).",
            "3. Chạy hàm reconcileTombstoneLedgerEntries: nâng dataEpoch, tẩy sạch dữ liệu dẫn xuất và đặt nickname = 'deleted'.",
            "4. Xếp lịch CleanupTask quét đồng bộ S3Proxy đảm bảo mọi khóa âm thanh thuộc kỷ nguyên cũ đều trả về HEAD 404.",
            "5. Kiểm chứng bất biến 0 bản ghi vi phạm (đã diễn tập tự động trong backup-restore.json) trước khi mở lại lưu lượng.",
        ],
        accent_hex="0F766E",
        bullet_pt=10.5,
    )
    slides.append(s12)

    # SLIDE 13: 10 Automated Quality Gates, One-Command Stack & Live HTTPS VPS
    s13 = SlideBuilder(13)
    s13.add_header_and_footer(
        "Trang 13 · Hệ thống 10 Cổng Kiểm định Tự động & Triển khai Thực tế",
        "10 Cổng Kiểm định Tự động · Dựng Máy Một Lệnh & Triển khai HTTPS VPS (13 Tuyến)",
        "Đạt 10/10 cổng tự động (454 Monorepo, 147 Mobile, 176 Speech Python, 19/19 preflight, E2E Chromium & WebKit Retina 3x 0 lỗi) & 8 container healthy trên VPS HTTPS.",
        accent_hex="2563EB",
    )
    s13.add_table(
        0.52,
        1.12,
        7.55,
        3.50,
        col_weights=[0.95, 1.95, 2.35, 2.30],
        headers=["Cấp", "Loại Bằng chứng", "Phạm vi Chứng minh Thực tế", "Giới hạn Không Suy diễn Quá mức"],
        rows=[
            ["E-1", "Kiểm thử bộ giả lập", "Máy trạng thái 10 bước, hạn mức lỗi 20 lượt, xung đột 409", "Không chứng minh độ chính xác mô hình tiếng nói"],
            ["E-2", "Mô hình thật ONNX & ASR", "wav2vec2-pron-v2 ONNX (F1=89,86%) & 14 PhoWhisper int8", "Ngữ liệu bất giao người đọc; không thay trẻ thực địa"],
            ["E-3", "Playwright 13 tuyến & Hermes", "85 mặt cắt E2E (3 khung hình) + gói Hermes ios/android", "Chưa kiểm chứng cuộc gọi phần cứng điện thoại vật lý"],
            ["E-4", "Ngữ liệu trẻ em thực địa", "Kiểm định thực địa giọng trẻ 4–8 tuổi có phê duyệt IRB", "Công bố trung thực: NOT_VERIFIED (G5-01, G5-03)"],
        ],
        header_fill="1E3A8A",
        font_pt=9,
    )
    s13.add_card(
        0.52,
        4.76,
        7.55,
        1.84,
        badge_text="TỔNG HỢP 10 CỔNG KIỂM ĐỊNH & HẠ TẦNG DỰNG MỘT LỆNH",
        title="19/19 Preflight · 454+147+176+50/51 Tests · E2E WebKit Retina 3x",
        bullets=[
            "Một lệnh npx tsx scripts/local-stack.ts dựng trọn cụm :3100/:4000/:8001/:8025/:55432 + 3 tài khoản mẫu @speakup.local.",
            "E2E 13/13 tuyến × 3 khung hình (0 lỗi 404/500/console) · VPS HTTPS 8 container healthy: speakup.160-250-133-168.sslip.io.",
        ],
        accent_hex="2563EB",
        bullet_pt=10.1,
    )
    s13.add_image(
        resolve_shot_path("v31_11_about_and_public_sync.png"),
        8.25,
        1.12,
        4.56,
        5.48,
        caption="Đồng bộ số liệu kiểm định trên trang Giới thiệu (/about) & 13 tuyến trang",
    )
    slides.append(s13)

    # SLIDE 14: 5-Stage Live Demo (6m45s) on :3100 with @speakup.local Accounts
    s14 = SlideBuilder(14)
    s14.add_header_and_footer(
        "Trang 14 · Trình diễn Hệ thống Trực tiếp 5 Chặng Khép Kín (6 Phút 45 Giây)",
        "Kịch bản Trình diễn Trực tiếp trên http://localhost:3100 (Tài khoản @speakup.local)",
        "Trình diễn khép kín 5 luồng nghiệp vụ thật trên :3100 (dự phòng HTTPS VPS) với chấm âm vị ONNX trực tiếp, giữ phiên F5 & hộp thư OTP Mailpit :8025.",
        accent_hex="EA580C",
    )
    s14.add_card(
        0.52,
        1.12,
        6.00,
        5.48,
        badge_text="CHẶNG 1 -> CHẶNG 3 (PHÚT 0:00 -> 4:15 · KHÁCH, PHỤ HUYNH & BÉ HỌC)",
        title="Thử giọng /voice-lab · Giữ phiên F5 · Luyện /hoc & /mua-chu",
        bullets=[
            "Chặng 1 (0:00–1:00 · /, /library, /voice-lab): Nghe đối âm 1,0× / 0,8× giữ cao độ, xem 10 mặt cắt thanh đạo & thu thử trực tiếp.",
            "Chặng 2 (1:00–2:30 · /phu-huynh): Đăng nhập phuhuynh@speakup.local (Bé Minh An), ghim cặp l/n & s/x, nhấn F5 giữ phiên (0 Web Storage).",
            "Chặng 3A (2:30–3:30 · /hoc): Bật gương khẩu hình cục bộ, thu âm từ mục tiêu (~30 ms ONNX), nghe đối chiếu 0,8× & ôn từ chưa tròn.",
            "Chặng 3B (3:30–4:15 · /mua-chu): Bắt thẻ từ rơi trên Canvas 60fps qua /pronunciation-quick (~46 ms) cập nhật trực tiếp hộp Leitner.",
        ],
        accent_hex="EA580C",
        bullet_pt=10.1,
    )
    s14.add_card(
        6.72,
        1.12,
        6.10,
        5.48,
        badge_text="CHẶNG 4 -> CHẶNG 5 (PHÚT 4:15 -> 6:45 · TIẾN BỘ, CHUYÊN VIÊN & QUẢN TRỊ)",
        title="Phiếu A4 0 PII · Chuyên viên · OTP 2 Lớp & Duyệt Học liệu",
        bullets=[
            "Chặng 4 (4:15–5:30 · /phu-huynh & /workspace/specialist): Xem nhịp 7 ngày, phiếu tuần A4 (0 %), đánh giá của chuyengia@speakup.local & tắt/bật đồng ý (dataEpoch + 1).",
            "Chặng 5A (5:30–6:10 · /workspace/admin): Đăng nhập quantri@speakup.local lấy mã OTP 6 số từ Mailpit :8025, kiểm duyệt bài tập 5 Bậc.",
            "Chặng 5B (6:10–6:45 · /quan-tri/thu-mau): Kiểm tra chất lượng mẫu thu 16 kHz (snrDb, clippingRatio), đối chứng ONNX lô & xuất 60/20/20.",
            "Phương án dự phòng: B1 nạp tệp WAV chuẩn qua đường ống ONNX thật khi mic hội trường nhiễu; B2 chuyển mạch sang HTTPS VPS.",
        ],
        accent_hex="0284C7",
        bullet_pt=10.0,
    )
    slides.append(s14)

    # SLIDE 15: Conclusion Highlights, Honest Limitations & Future Work
    s15 = SlideBuilder(15, dark_mode=True)
    s15.add_header_and_footer(
        "Trang 15 · Kết luận Đóng góp, Giới hạn Trung thực & Hướng Phát triển",
        "Tổng kết Đóng góp v3.3.0, Ma trận Giới hạn Trung thực & Lộ trình Nghiên cứu IRB",
        "Hoàn thiện đồng bộ hệ thống v3.3.0 (13 tuyến :3100, 98 OpenAPI / 27 Models, ONNX F1 = 89,86%, 454+147+176 tests) & công bố trung thực giới hạn.",
        accent_hex="F59E0B",
    )
    s15.add_card(
        0.52,
        1.12,
        6.00,
        5.48,
        badge_text="4 ĐÓNG GÓP CỐT LÕI & 4 GIỚI HẠN CÔNG BỐ TRUNG THỰC",
        title="ONNX F1 = 89,86% · 29,87 ms P50 · Liêm chính Học thuật",
        bullets=[
            "Đóng góp: wav2vec2-vi-north-pron-v2 ONNX int8 (F1=89,86%, McNemar 35:2, 29,87ms); 2.606 bài 5 Bậc; khóa dataEpoch + sổ cái xóa JSONL.",
            "1. Ngữ liệu giọng trẻ thực địa (G5-01, G5-03 = NOT_VERIFIED): childConsentFieldDataUsed=false; PhoWhisper giữ calibrated=false.",
            "2. Docker WSL2 cục bộ (BLOCKED): đã vận hành trọn vẹn bằng cụm Windows Portable 1 lệnh + Docker Compose HTTPS trên VPS Linux.",
            "3. Điện thoại vật lý thực địa (PARTIAL, đã xuất sạch Hermes ios/android) & 4. Xóa S3 HEAD 404 là xóa mức giao diện lưu trữ/CSDL.",
        ],
        accent_hex="F59E0B",
        fill_hex="1E293B",
        border_hex="F59E0B",
        title_hex="FEF08A",
        body_hex="F1F5F9",
        bullet_pt=10.1,
    )
    s15.add_card(
        6.72,
        1.12,
        6.10,
        5.48,
        badge_text="HƯỚNG PHÁT TRIỂN TIẾP THEO & LỜI CẢM ƠN",
        title="Lộ trình Nghiên cứu Thực địa Có Phê duyệt IRB",
        bullets=[
            "Đối sánh 13 nguồn (VLSP 2023 VMD SoICT–HUST, LingWav2Vec2, VietSLP); gửi thư xin ngữ liệu trẻ & thu mẫu IRB theo Luật 91/2025/QH15.",
            "Sử dụng trực tiếp gói 60/20/20 từ /quan-tri/thu-mau tái hiệu chuẩn calibration.json theo nhóm tuổi 4–6 / 7–8 và mở rộng G2P Trung – Nam.",
            "Triển khai thử nghiệm đồng hành thực địa qua TestFlight iOS và APK Android ký nội bộ trên đa dạng phần cứng thiết bị.",
            "Em (Dương Trọng Tuấn — MSV 1771020715) xin trân trọng cảm ơn Quý Thầy Cô Hội đồng và GVHD ThS. Lê Tuấn Anh đã lắng nghe!",
            "Em xin phép bắt đầu phần Trình diễn Hệ thống Trực tiếp 5 chặng trên cổng :3100 và kính mong nhận được ý kiến của Hội đồng.",
        ],
        accent_hex="10B981",
        fill_hex="1E293B",
        border_hex="34D399",
        title_hex="A7F3D0",
        body_hex="F8FAFC",
        bullet_pt=10.2,
    )
    slides.append(s15)

    return slides


def write_pptx(slides: list[SlideBuilder], out_path: Path) -> dict[str, object]:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    # Deduplicate embedded PNGs across slides
    media_map: dict[Path, str] = {}
    media_bytes: dict[str, bytes] = {}
    for s in slides:
        for _, img_path in s.image_rels:
            resolved = img_path.resolve()
            if resolved not in media_map:
                media_name = f"image{len(media_map) + 1}.png"
                media_map[resolved] = media_name
                media_bytes[media_name] = resolved.read_bytes()

    slide_overrides = "".join(
        f'<Override PartName="/ppt/slides/slide{i}.xml" '
        f'ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
        for i in range(1, len(slides) + 1)
    )

    content_types_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Default Extension="png" ContentType="image/png"/>'
        '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
        '<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>'
        '<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>'
        '<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>'
        '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
        '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>'
        '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.theme+xml"/>'
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
        '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
        f'{slide_overrides}'
        '</Types>'
    )

    root_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
        '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>'
        '</Relationships>'
    )

    core_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
        'xmlns:dc="http://purl.org/dc/elements/1.1/" '
        'xmlns:dcterms="http://purl.org/dc/terms/" '
        'xmlns:dcmitype="http://purl.org/dc/dcmitype/" '
        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
        '<dc:title>Bộ 15 Trang Trình Chiếu Bảo Vệ Đồ Án Tốt Nghiệp — SpeakUp Kids v3.3.0 (Dương Trọng Tuấn 1771020715)</dc:title>'
        '<dc:creator>SpeakUp Kids Engineering</dc:creator>'
        '<cp:lastModifiedBy>SpeakUp Kids Engineering</cp:lastModifiedBy>'
        f'<dcterms:created xsi:type="dcterms:W3CDTF">{now_iso}</dcterms:created>'
        f'<dcterms:modified xsi:type="dcterms:W3CDTF">{now_iso}</dcterms:modified>'
        '</cp:coreProperties>'
    )

    app_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" '
        'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
        '<Application>SpeakUp Kids OpenXML PPTX Exporter</Application>'
        '<PresentationFormat>Widescreen</PresentationFormat>'
        f'<Slides>{len(slides)}</Slides>'
        '<Notes>0</Notes>'
        '<HiddenSlides>0</HiddenSlides>'
        '</Properties>'
    )

    pres_slide_rels = "".join(
        f'<Relationship Id="rIdSlide{i}" '
        f'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" '
        f'Target="slides/slide{i}.xml"/>'
        for i in range(1, len(slides) + 1)
    )
    pres_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rIdMaster1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>'
        '<Relationship Id="rIdPresProps" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/>'
        '<Relationship Id="rIdViewProps" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/>'
        '<Relationship Id="rIdTheme1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>'
        '<Relationship Id="rIdTableStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/>'
        f'{pres_slide_rels}'
        '</Relationships>'
    )

    sld_id_lst = "".join(
        f'<p:sldId id="{255 + i}" r:id="rIdSlide{i}"/>'
        for i in range(1, len(slides) + 1)
    )
    presentation_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
        'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1">'
        '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdMaster1"/></p:sldMasterIdLst>'
        f'<p:sldIdLst>{sld_id_lst}</p:sldIdLst>'
        f'<p:sldSz cx="{SLIDE_CX}" cy="{SLIDE_CY}"/>'
        '<p:notesSz cx="6858000" cy="9144000"/>'
        '<p:defaultTextStyle><a:defPPr><a:defRPr lang="vi-VN"/></a:defPPr></p:defaultTextStyle>'
        '</p:presentation>'
    )

    pres_props_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<p:presPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
        'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>'
    )
    view_props_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<p:viewPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
        'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>'
    )
    table_styles_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        'def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>'
    )

    slide_master_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
        'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
        '<p:cSld>'
        '<p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>'
        '<p:spTree>'
        '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
        '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>'
        '<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
        '</p:spTree>'
        '</p:cSld>'
        '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" '
        'accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
        '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>'
        '<p:txStyles>'
        '<p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="2800" b="1"/></a:lvl1pPr></p:titleStyle>'
        '<p:bodyStyle><a:lvl1pPr algn="l"><a:defRPr sz="1400"/></a:lvl1pPr></p:bodyStyle>'
        '<p:otherStyle><a:lvl1pPr algn="l"><a:defRPr sz="1200"/></a:lvl1pPr></p:otherStyle>'
        '</p:txStyles>'
        '</p:sldMaster>'
    )
    slide_master_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>'
        '</Relationships>'
    )

    slide_layout_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
        'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">'
        '<p:cSld name="Blank">'
        '<p:spTree>'
        '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
        '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>'
        '<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
        '</p:spTree>'
        '</p:cSld>'
        '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>'
        '</p:sldLayout>'
    )
    slide_layout_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>'
        '</Relationships>'
    )

    theme_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="SpeakUpKidsV32">'
        '<a:themeElements>'
        '<a:clrScheme name="SpeakUpKids">'
        '<a:dk1><a:srgbClr val="0F172A"/></a:dk1>'
        '<a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>'
        '<a:dk2><a:srgbClr val="1E293B"/></a:dk2>'
        '<a:lt2><a:srgbClr val="F8FAFC"/></a:lt2>'
        '<a:accent1><a:srgbClr val="0284C7"/></a:accent1>'
        '<a:accent2><a:srgbClr val="F59E0B"/></a:accent2>'
        '<a:accent3><a:srgbClr val="10B981"/></a:accent3>'
        '<a:accent4><a:srgbClr val="7C3AED"/></a:accent4>'
        '<a:accent5><a:srgbClr val="EA580C"/></a:accent5>'
        '<a:accent6><a:srgbClr val="DC2626"/></a:accent6>'
        '<a:hlink><a:srgbClr val="2563EB"/></a:hlink>'
        '<a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>'
        '</a:clrScheme>'
        '<a:fontScheme name="SpeakUpFonts">'
        '<a:majorFont><a:latin typeface="Segoe UI"/><a:ea typeface="Segoe UI"/><a:cs typeface="Segoe UI"/></a:majorFont>'
        '<a:minorFont><a:latin typeface="Segoe UI"/><a:ea typeface="Segoe UI"/><a:cs typeface="Segoe UI"/></a:minorFont>'
        '</a:fontScheme>'
        '<a:fmtScheme name="SpeakUpFmt">'
        '<a:fillStyleLst>'
        '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
        '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
        '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
        '</a:fillStyleLst>'
        '<a:lnStyleLst>'
        '<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'
        '<a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'
        '<a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'
        '</a:lnStyleLst>'
        '<a:effectStyleLst>'
        '<a:effectStyle><a:effectLst/></a:effectStyle>'
        '<a:effectStyle><a:effectLst/></a:effectStyle>'
        '<a:effectStyle><a:effectLst/></a:effectStyle>'
        '</a:effectStyleLst>'
        '<a:bgFillStyleLst>'
        '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
        '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
        '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
        '</a:bgFillStyleLst>'
        '</a:fmtScheme>'
        '</a:themeElements>'
        '<a:objectDefaults/>'
        '<a:extraClrSchemeLst/>'
        '</a:theme>'
    )

    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml.encode("utf-8"))
        zf.writestr("_rels/.rels", root_rels_xml.encode("utf-8"))
        zf.writestr("docProps/core.xml", core_xml.encode("utf-8"))
        zf.writestr("docProps/app.xml", app_xml.encode("utf-8"))
        zf.writestr("ppt/presentation.xml", presentation_xml.encode("utf-8"))
        zf.writestr("ppt/_rels/presentation.xml.rels", pres_rels_xml.encode("utf-8"))
        zf.writestr("ppt/presProps.xml", pres_props_xml.encode("utf-8"))
        zf.writestr("ppt/viewProps.xml", view_props_xml.encode("utf-8"))
        zf.writestr("ppt/tableStyles.xml", table_styles_xml.encode("utf-8"))
        zf.writestr("ppt/slideMasters/slideMaster1.xml", slide_master_xml.encode("utf-8"))
        zf.writestr("ppt/slideMasters/_rels/slideMaster1.xml.rels", slide_master_rels_xml.encode("utf-8"))
        zf.writestr("ppt/slideLayouts/slideLayout1.xml", slide_layout_xml.encode("utf-8"))
        zf.writestr("ppt/slideLayouts/_rels/slideLayout1.xml.rels", slide_layout_rels_xml.encode("utf-8"))
        zf.writestr("ppt/theme/theme1.xml", theme_xml.encode("utf-8"))

        for media_name, raw in media_bytes.items():
            zf.writestr(f"ppt/media/{media_name}", raw)

        for idx, slide in enumerate(slides, start=1):
            zf.writestr(f"ppt/slides/slide{idx}.xml", slide.to_xml().encode("utf-8"))
            img_rel_xml = "".join(
                f'<Relationship Id="{rid}" '
                f'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" '
                f'Target="../media/{media_map[img_path.resolve()]}"/>'
                for rid, img_path in slide.image_rels
            )
            s_rels = (
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rIdLayout1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'
                f'{img_rel_xml}'
                '</Relationships>'
            )
            zf.writestr(f"ppt/slides/_rels/slide{idx}.xml.rels", s_rels.encode("utf-8"))

    raw_pptx = out_path.read_bytes()
    sha256_hex = hashlib.sha256(raw_pptx).hexdigest()
    return {
        "schemaVersion": 1,
        "version": "v3.3.0",
        "generatedAt": now_iso,
        "outputPath": str(out_path.relative_to(ROOT)).replace("\\", "/"),
        "slideCount": len(slides),
        "embeddedPngCount": len(media_bytes),
        "sizeBytes": len(raw_pptx),
        "sha256": sha256_hex,
    }


def validate_pptx_archive(pptx_path: Path, expected_slides: int = 15) -> None:
    import xml.etree.ElementTree as ET

    with zipfile.ZipFile(pptx_path, "r") as zf:
        names = set(zf.namelist())
        for i in range(1, expected_slides + 1):
            assert f"ppt/slides/slide{i}.xml" in names, f"Missing slide{i}.xml"
            assert f"ppt/slides/_rels/slide{i}.xml.rels" in names, f"Missing slide{i}.xml.rels"
        for name in names:
            if name.endswith(".xml") or name.endswith(".rels"):
                ET.fromstring(zf.read(name))


def main() -> None:
    slides = build_15_slides()
    meta = write_pptx(slides, OUT_PPTX)
    validate_pptx_archive(OUT_PPTX, expected_slides=15)
    OUT_META.parent.mkdir(parents=True, exist_ok=True)
    OUT_META.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(
        f"[export-v32-defense-slides-pptx] OK -> {meta['outputPath']} "
        f"({meta['slideCount']} slides, {meta['embeddedPngCount']} PNGs, {meta['sizeBytes']} bytes, sha256={meta['sha256'][:16]}...)"
    )


if __name__ == "__main__":
    main()
