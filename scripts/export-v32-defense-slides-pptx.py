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
    s1.add_textbox(0.65, 0.45, 5.65, 0.38, [("BẢO VỆ ĐỒ ÁN TỐT NGHIỆP · ĐH ĐẠI NAM · CNTT 17-08 · 2026", 9.8, "F8FAFC", True, "l")], anchor="ctr")
    s1.add_textbox(
        0.55,
        0.96,
        7.35,
        2.50,
        [
            ("SPEAKUP KIDS v2.6.0", 30, "FACC15", True, "l"),
            ("Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ", 16.5, "F8FAFC", True, "l"),
            ("SV: Dương Trọng Tuấn (MSV 1771020715 · Lớp CNTT 17-08) · GVHD: ThS. Lê Tuấn Anh · 98 OpenAPI Ops · 27 Prisma Models", 11.2, "94A3B8", False, "l"),
        ],
    )
    s1.add_card(
        0.55,
        3.62,
        7.35,
        2.85,
        badge_text="TUYÊN BỐ ĐỊNH VỊ ĐẠO ĐỨC & KIẾN TRÚC SẢN XUẤT",
        title="Công cụ giáo dục phi lâm sàng — Zero Demo Mode — Trung thực khoa học",
        bullets=[
            "KHÔNG chẩn đoán y khoa / rối loạn ngôn ngữ; KHÔNG hiển thị % trên bề mặt trẻ (/hoc, /mua-chu) & /phu-huynh.",
            "Chấm âm vị chính wav2vec2-vi-north-pron-v2 (int8 ONNX DSP v2.1 + Lô CTC v2.2, F1=0.8986, Khen nhầm 1.59%, P50=29.87ms).",
            "100% bề mặt thật (/hoc · 5 Game G1..G5 · /phu-huynh · /quan-tri/thu-mau · HTTPS speakup.160-250-133-168.sslip.io).",
            "Tách 4 lớp bằng chứng (E-1..E-4); PhoWhisper dự phòng calibrated=false; G5-01/G5-03 = NOT_VERIFIED.",
        ],
        accent_hex="D97706",
        fill_hex="1E293B",
        border_hex="F59E0B",
        title_hex="FEF08A",
        body_hex="F1F5F9",
        bullet_pt=10.8,
    )
    s1.add_image(
        resolve_shot_path("v30_01_guest_home_4d.png"),
        8.12,
        0.55,
        4.68,
        3.85,
        caption="Giao diện Thế giới Quần Đảo 4D & Lộ trình 5 Bậc (1440×900)",
    )
    s1.add_image(
        assets_4d / "mascot-chich-celebrate-4d.png",
        8.12,
        4.55,
        2.25,
        1.92,
        caption="Bạn Chích Bông 4D",
    )
    s1.add_card(
        10.50,
        4.55,
        2.30,
        1.92,
        badge_text="CHỈ SỐ v2.6.0",
        title="Quy mô Hệ thống",
        bullets=[
            "2.606 bài 5 Bậc · 320 Bắc–Nam",
            "ONNX Pron F1=0.8986 (+19.05pp)",
            "CPU P50: 29.87ms · Lô CTC 3.4–3.9×",
            "98 Ops · 376+112+151 Tests · 19/19",
        ],
        accent_hex="0EA5E9",
        fill_hex="1E293B",
        border_hex="38BDF8",
        title_hex="F8FAFC",
        body_hex="E2E8F0",
        bullet_pt=9.6,
    )
    s1.add_rect(0.55, 6.76, 12.25, 0.50, fill_hex="0F172A", border_hex="38BDF8", rounded=True)
    s1.add_textbox(0.72, 6.78, 11.9, 0.46, [("Điểm nhấn Hội đồng: Nền tảng sản xuất thực tế (0 demo mode) hợp nhất bộ chấm âm vị Bắc Bộ ONNX int8 DSP v2.1 F1 = 0.8986 (29.87 ms P50, McNemar 35:2) với khung bảo vệ dữ liệu trẻ em Việt Nam.", 10, "F8FAFC", True, "l")], anchor="ctr")
    slides.append(s1)

    # SLIDE 2: Problem, /hoc Daily Path & Two-Surface Pedagogy
    s2 = SlideBuilder(2)
    s2.add_header_and_footer(
        "Phần 1 · Đặt vấn đề & Lộ trình Sư phạm /hoc",
        "Bài toán Luyện nói tại Nhà, Lộ trình /hoc & Kiến trúc Sư phạm Hai Bề mặt",
        "Lộ trình /hoc kết hợp Gương khẩu hình tại máy, SVG vòm mềm/thanh điệu, vòng Ôn lại từ chưa tròn (+5 XP), Leitner 5 hộp và tô màu 3 phần (0 %).",
        accent_hex="0284C7",
    )
    s2.add_card(
        0.52,
        1.12,
        4.00,
        5.48,
        badge_text="THỰC TRẠNG HIỆN NAY",
        title="4 khoảng trống khi bé luyện ở nhà",
        bullets=[
            "Các ứng dụng phổ thông dừng ở từ đơn rời rạc, thiếu tháp ngữ âm tiếng Việt từ Âm tiết đến Kể chuyện.",
            "ASR subword người lớn tự sửa lỗi nói ngọng hoặc chấm '85% chuẩn', gây hiểu lầm lâm sàng và làm trẻ sợ sai.",
            "Thiếu cơ chế ôn tập ngắt quãng bền vững và thiếu lộ trình riêng cho trẻ học tiếng Việt vùng dân tộc thiểu số.",
            "Thiếu công cụ để phụ huynh nghe đối chiếu Mẫu → Bé và xác nhận các lượt thu chưa rõ một cách an toàn.",
        ],
        accent_hex="DC2626",
    )
    s2.add_card(
        4.68,
        1.12,
        4.00,
        5.48,
        badge_text="GIẢI PHÁP SPEAKUP KIDS v2.6.0",
        title="Lộ trình /hoc & Tách biệt Bề mặt Trẻ – Cha mẹ",
        bullets=[
            "/hoc & /library: nhịp 3 phách cụm từ, nghe đối âm 1 chạm, URL lọc chia sẻ, HocPendingDailyTurnQueue & Ôn từ chưa tròn (+5 XP).",
            "10/10 mặt cắt thanh đạo (gồm c/k/q) + gợi ý đồng hành 10 nhóm/âm cuối/phương ngữ & huấn luyện nhịp câu/truyện Bậc 4–5.",
            "Huấn luyện viên tô màu 3 phần (Âm đầu · Vần & Âm cuối · Thanh điệu) + gióng hàng câu Needleman–Wunsch.",
            "/phu-huynh (0 %): nhịp 7 ngày & giỏ thẻ, Thẻ 5 phút tối nay (nghe mẫu Bắc 16kHz + 0.8×) & phiếu tuần A4 0 PII.",
        ],
        accent_hex="0284C7",
    )
    s2.add_image(
        resolve_shot_path("v30_03_practice_mouth_4d.png"),
        8.84,
        1.12,
        3.98,
        5.48,
        caption="Phòng Khẩu Hình 4D + Gương soi cục bộ & Phản hồi không chấm %",
    )
    slides.append(s2)

    # SLIDE 3: 5-Stage Vietnamese Curriculum (2,606 Approved) & Dual-Dialect
    s3 = SlideBuilder(3)
    s3.add_header_and_footer(
        "Phần 2 · Học liệu Ngữ âm Khoa học Đa Phương Ngữ",
        "Giáo trình Tiếng Việt 5 Bậc (2.606 Bài Hợp lệ 16 kHz) · 10 Nhóm Âm vị & Bắc–Nam",
        "Kiểm toán nghiêm ngặt 2.606/2.606 bài APPROVED hợp lệ (audit-content.ts --strict) phủ 10 nhóm âm vị, 320 bài song giọng Bắc–Nam & 56 truyện nhánh.",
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
            ["STAGE_1", "Khẩu hình & Âm tiết nền", "297", "Khởi động MouthGym 30s, luồng hơi & 6 thanh cơ bản (a, cá, lá, nghé non)"],
            ["STAGE_2", "Từ đơn & 10 nhóm đối âm", "598", "350 cặp đối âm L/N, TR/CH, S/X, R/D/GI, Hỏi/Ngã, -n/-ng, -t/-c, -m/-p"],
            ["STAGE_3", "Từ ghép & Từ láy 2–3 tiếng", "841", "Đoàn tàu tách tiếng Micro-Drill & 320 bài song giọng Bắc – Nam"],
            ["STAGE_4", "Cụm từ & Câu khung 3–8 tiếng", "568", "Nhịp điệu câu lễ phép gia đình, đồng dao & học đường Việt Nam"],
            ["STAGE_5", "Hội thoại & Truyện nhánh", "302", "56 truyện kể làng quê phân nhánh tương tác bằng giọng nói trong G3"],
        ],
        header_fill="065F46",
        font_pt=10,
    )
    s3.add_card(
        0.52,
        4.62,
        7.65,
        1.98,
        badge_text="KHO ĐA PHƯƠNG TIỆN BẢN QUYỀN SẠCH & MỞ RỘNG 10.000 MỤC",
        title="100% tài nguyên kiểm chứng SHA-256 & 16 kHz PCM ngoại tuyến",
        bullets=[
            "2.606/2.606 bài APPROVED đạt kiểm toán 16 kHz WAV (0 lỗi) + 159 WAV CC0-1.0 + 378 WAV chuẩn 5 Bậc.",
            "16 mô hình 4D bespoke (khẩu hình L, N, TR/S, CH/X, 6 thanh điệu, Mascot Chích Bông) + 504 SVG 0 <text> + 474 PNG.",
            "Bộ 100 cặp tối thiểu Bắc Bộ (/quan-tri/thu-mau) + kho mở rộng 10.000 mục tiếng Việt ở trạng thái VALIDATED.",
        ],
        accent_hex="059669",
        bullet_pt=10.4,
    )
    s3.add_image(
        resolve_shot_path("v30_04_5stage_map_4d.png"),
        8.34,
        1.12,
        4.48,
        5.48,
        caption="Bản đồ Quần Đảo Phiêu Lưu 5 Bậc Ngữ Âm 4D trên Trang chủ",
    )
    slides.append(s3)

    # SLIDE 4: Overall 4-Tier Architecture, 98 OpenAPI Operations & 27 Prisma Models
    s4 = SlideBuilder(4)
    s4.add_header_and_footer(
        "Phần 3 · Kiến trúc Hệ thống Sản xuất v2.6.0",
        "Kiến trúc 4 Tầng Zero-Demo · 98 Thao tác OpenAPI & 27 Mô hình Prisma PostgreSQL",
        "Tách biệt hoàn toàn NestJS (:4000, 98 OpenAPI ops, hạn mức theo tài khoản, Range/ETag, báo cáo O(N), thu gọn phiên take:500) với Python Speech (:8001, ONNX phi khóa 1.59×).",
        accent_hex="2563EB",
    )
    s4.add_card(
        0.52,
        1.15,
        3.95,
        2.62,
        badge_text="TẦNG 1 · ĐA BỀ MẶT SẢN XUẤT THẬT",
        title="Next.js 16.5.1 + Expo RN Mobile",
        bullets=[
            "Bề mặt thật: /hoc · /mua-chu · /phu-huynh · /quan-tri/thu-mau · /library · /voice-lab (0 demo mode).",
            "WebAudio DSP 60fps: Lossless 16kHz PCM FIR, MPM/NSDF F0, Pre-Roll 350ms.",
            "Dùng chung 100% hợp đồng Zod @speakup/contracts.",
        ],
        accent_hex="2563EB",
        bullet_pt=10.2,
    )
    s4.add_card(
        4.68,
        1.15,
        3.95,
        2.62,
        badge_text="TẦNG 2 · LÕI NGHIỆP VỤ (NESTJS :4000)",
        title="98 OpenAPI Ops & BullMQ Worker",
        bullets=[
            "98 thao tác OpenAPI (0 demo); hạn mức công bằng theo tài khoản + Range/ETag giới hạn bộ nhớ & báo cáo O(N).",
            "RBAC, FOR UPDATE + dataEpoch, hàng rào đọc 30 ngày, trần MFA 10k, xuất CSV an toàn & giới hạn luồng 512 KiB.",
            "Kiểm định nhị phân RIFF/WAV nghiêm ngặt & truy vấn gộp O(1) SQL Window cho Admin CMS 360°.",
        ],
        accent_hex="4F46E5",
        bullet_pt=10.2,
    )
    s4.add_card(
        8.84,
        1.15,
        3.98,
        2.62,
        badge_text="TẦNG 3 · CƠ SỞ DỮ LIỆU & LƯU TRỮ",
        title="27 Prisma Models · Redis 7 · S3Proxy",
        bullets=[
            "PostgreSQL 17 (27 models + perf_composite_indexes: DailyProgress, ReviewItem, VoiceSample...).",
            "Payload hàng đợi Redis chỉ chứa ID kỹ thuật, 0 PII / 0 URL âm thanh.",
            "S3Proxy riêng tư + Retention 30 ngày (HEAD 404).",
        ],
        accent_hex="0D9488",
        bullet_pt=10.2,
    )
    s4.add_card(
        0.52,
        3.98,
        6.02,
        2.62,
        badge_text="TẦNG 4A · CHẤM ÂM VỊ ONNX & ASR CỤC BỘ (:8001)",
        title="wav2vec2-vi-north-pron-v2 (int8 ONNX) + PhoWhisper Dự phòng",
        bullets=[
            "Chính: wav2vec2-vi-north-pron-v2 ONNX int8 DSP v2.1 (F1=0.8986, P50=29.87ms) hợp nhất 5 Game + /hoc + /voice-lab.",
            f"Dự phòng chép lời: {asr['pinned_count']} mô hình PhoWhisper int8 ghim SHA-256 (promptUsed=false, calibrated=false).",
            "Xử lý Zero-Disk thuần trên RAM, không kết nối CSDL, 0 chuyển giọng trẻ lên đám mây.",
        ],
        accent_hex="D97706",
        bullet_pt=10.2,
    )
    s4.add_card(
        6.78,
        3.98,
        6.04,
        2.62,
        badge_text="TẦNG 4B · TRỢ LÝ AI NGƯỜI LỚN ZERO-PII (:8002)",
        title="ChildDataFirewall -> Gemini Hybrid -> Qwen ONNX -> Brain 10k 6-Head",
        bullets=[
            "Tường lửa chặn cứng 422 AI_FORBIDDEN_INPUT_FIELD với mọi trường dữ liệu trẻ em.",
            "Não bộ cục bộ speakup-vi-10k-brain-v1 (6 đầu: topic, tone, pair, unit, intent, stage; 7.16 MiB).",
            "Gắn nhãn minh bạch 'Do AI tạo · Có thể chưa chính xác' theo Luật TTNT 134/2025/QH15.",
        ],
        accent_hex="7C3AED",
        bullet_pt=10.2,
    )
    slides.append(s4)

    # SLIDE 5: Privacy by Design, FOR UPDATE + dataEpoch & 6 VN Laws
    s5 = SlideBuilder(5)
    s5.add_header_and_footer(
        "Phần 3 · Bảo mật & Pháp lý Việt Nam",
        "Khóa Bi quan FOR UPDATE, Hàng rào dataEpoch & Tuân thủ 6 Đạo luật VN",
        "Ngay mili-giây Phụ huynh bấm Thu hồi đồng ý, dataEpoch tăng +1 dưới khóa dòng FOR UPDATE — mọi upload hoặc kết quả worker đến muộn đều bị hủy tức thì.",
        accent_hex="DC2626",
    )
    s5.add_card(
        0.52,
        1.12,
        5.55,
        5.48,
        badge_text="CƠ CHẾ CHỐNG RACE CONDITION TUYỆT ĐỐI",
        title="Chu trình Khóa Dòng & Kỷ nguyên Dữ liệu",
        bullets=[
            "Mọi giao dịch nhạy cảm (consent, upload, claim, finalize, review, plan, audio proxy) đều chạy SELECT id FROM ChildProfile FOR UPDATE.",
            "Khi thu hồi đồng ý hoặc xóa hồ sơ: dataEpoch := dataEpoch + 1, xóa bản ghi dẫn xuất và phát sinh CleanupTask tăng generation.",
            "Worker trả kết quả muộn kiểm tra canFinalizeResult(child.dataEpoch === attempt.dataEpoch): nếu lệch epoch thì hủy bỏ ngay, 0 ghi DB.",
            "Đồng thuận 2 tầng: Trẻ nhóm tuổi 7–8 bắt buộc có thêm assentGrantedAt bên cạnh đồng thuận chủ động của phụ huynh.",
            "Kiểm chứng tự động bằng 4 kịch bản đua đồng thời thật trong privacy-races.json (100% PASS).",
        ],
        accent_hex="DC2626",
        bullet_pt=10.8,
    )
    s5.add_table(
        6.26,
        1.12,
        6.56,
        5.48,
        col_weights=[1.55, 2.50, 2.51],
        headers=["Văn bản Pháp luật", "Yêu cầu Pháp lý Cốt lõi", "Hiện thực Hóa Kỹ thuật (10 GREEN_PASS)"],
        rows=[
            ["Luật 91/2025/QH15", "Bảo vệ DLCN nhạy cảm & trẻ em (Điều 24)", "Opt-in mặc định trống, thu hồi tức thì dataEpoch, xuất JSON"],
            ["NĐ 356/2025/NĐ-CP", "Xóa dữ liệu không khôi phục trái phép", "CleanupTask S3 HEAD 404 + Tombstone Ledger sau pg_restore"],
            ["Luật 102/2016/QH13", "Quyền riêng tư & ý kiến trẻ >= 7 tuổi", "Cổng ChildAssent riêng cho nhóm 7–8 tuổi (assertChildAssent)"],
            ["Luật 24/2018 & 116/2025", "An ninh mạng & bảo vệ trẻ trên không gian mạng", "0 quảng cáo/xếp hạng, 0 rò rỉ log PII (scanLogTextForSensitiveData)"],
            ["Luật 134/2025/QH15", "Minh bạch hệ thống Trí tuệ Nhân tạo", "Nhãn AI rõ ràng, childZeroCloudTransfer=true, calibrated=false"],
        ],
        header_fill="7F1D1D",
        font_pt=9,
    )
    slides.append(s5)

    # SLIDE 6: Primary ONNX Phoneme-Tone Scorer wav2vec2-vi-north-pron-v2 vs PhoWhisper
    s6 = SlideBuilder(6)
    s6.add_header_and_footer(
        "Phần 4 · Đột phá Chấm Âm vị & 6 Thanh Bắc Bộ ONNX int8 (DSP v2.1)",
        "wav2vec2-vi-north-pron-v2 (CTC + GOP + DSP v2.1 + Viterbi F0) vs PhoWhisper",
        "Đạt F1 = 0.8986 trên tập mù (+19.05 pp vượt PhoWhisper 0.7081, McNemar 35 : 2), Accuracy = 88.89%, L/N & TR/CH F1 = 1.0000, Âm cuối F1 = 0.9231, khen nhầm 1.59% (1/63).",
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
            "Loại bỏ thiên kiến tự sửa lỗi của mô hình ngôn ngữ BPE; chấm độc lập Âm đầu · Vần/Âm cuối · Thanh điệu.",
            "Đầu 6 thanh NorthernToneHead hợp nhất vector 2 nửa âm tiết 512-D, cầu nối thanh hầu [ʔ] & 1D-Viterbi F0 5-D.",
            "Child-VTLN (bách phân vị F0 thứ 85) + GOP + DSP-Fused LLR v2.1 (SBER, đảo dấu locus tròn môi, LPC-8 F3-F2).",
            "Tập đóng băng mù (804 câu / 20 người đọc): PER = 9.95%, độ chính xác 6 thanh Bắc Bộ = 91.25%.",
            "Kết hợp quy hoạch động Needleman–Wunsch căn chỉnh câu dài và chuyển vùng biên sang UNCLEAR cho phụ huynh.",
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
            ["Overall F1 · Accuracy", "0.7081 · 62.70%", "0.8986 · 88.89%", "+19.05 pp · McNemar 35:2"],
            ["Cặp L/N & TR/CH F1", "0.8750 / 0.6667", "1.0000 / 1.0000", "Tách tuyệt đối /l/-/n/, /tr/-/ch/"],
            ["Âm cuối & Âm xát S/X", "0.6809 / 0.5882", "0.9231 / 0.8571", "+24.22 pp · +26.89 pp"],
            ["6 Thanh · Adult / VTLN", "0.6786 · 0.73/0.68", "0.8163 · 0.91/0.89", "+13.77 pp · +20.60 pp VTLN"],
            ["Khen nhầm · CPU P50", "9.52% · 406.8 ms", "1.59% · 29.87 ms", "1/63 (<=15%) · 8.8–13.6×"],
        ],
        header_fill="1E3A8A",
        font_pt=8.7,
    )
    s6.add_card(
        6.24,
        4.82,
        6.58,
        1.78,
        badge_text="CỔNG A/B TẬP MÙ · KHỬ VANG, NHỊP ĐIỆU & HÌNH DẠNG F0 V2.6.0",
        title="Khóa calibration.json 30e483c2… · 0/94 Lệch Mẫu Sạch",
        bullets=[
            "Khử xung <8ms + hài 50/60Hz + Wiener <4.2kHz + khử vang RT60>=240ms + prosody & hình dạng F0 6 thanh <0.15ms (vang 350ms F1=0.8491).",
            "Vùng nháp F0 luồng giảm -78.9% cấp phát đỉnh NumPy (0.0000 Hz lệch); khóa calibration.json & nhãn âm vị học đường.",
        ],
        accent_hex="4F46E5",
        bullet_pt=9.8,
    )
    slides.append(s6)

    # SLIDE 7: CPU ONNX Latency 29.87ms / 46.43ms, Zero-PyAV 0.341ms & 14 PhoWhisper Models
    s7 = SlideBuilder(7)
    s7.add_header_and_footer(
        "Phần 4 · Tối ưu Độ trễ CPU ONNX & Nhánh Dự phòng PhoWhisper",
        f"ONNX CPU 29.87 ms / 46.43 ms · Zero-PyAV 0.341 ms & PhoWhisper ({asr['pinned_count']} Mô hình)",
        "Chạy thuần onnxruntime CPU int8 phi khóa 1.59× (0 PyTorch, 151/151 speech tests + 47/47 script tests) đạt P50 = 29.87 ms (/score) & 46.43 ms (/quick).",
        accent_hex="D97706",
    )
    s7.add_card(
        0.52,
        1.12,
        5.35,
        5.48,
        badge_text="VECTOR HÓA LÔ CTC V2.2 & NHÁNH PHOWHISPER",
        title="29.87 ms (/score) · 46.43 ms (/quick) · Lô CTC 3.4–3.9×",
        bullets=[
            "wav2vec2-vi-north-pron-v2 ONNX int8: /score P50 = 29.87 ms, /quick P50 = 46.43 ms; lô CTC NumPy tăng tốc 3.4×–3.9× (0.0000 lệch điểm).",
            "Zero-PyAV RIFF PCM16k Fast-Path giảm giải mã từ 11.597 ms xuống 0.341 ms (nhanh gấp 34.01×); VAD loại nhiễu 8.4 ms.",
            "Nhánh dự phòng PhoWhisper (SPEECH_FALLBACK_WHISPER=1): cửa sổ Mel 400 frames 104.88 ms, V42 N=420 đạt 58.57%.",
            "TimestampPreservingWhisperCollator + mô phỏng PyAV libopus (28/40 kbps) & đóng băng lm_head (diff = 0.0).",
            "Cổng TranscriptLeakageError (0 rò rỉ trên 745 mục) + WiSE-FT xuyên 2 họ base-v4 & small-v3 trên RTX 3060.",
        ],
        accent_hex="D97706",
        bullet_pt=10.0,
    )
    s7.add_table(
        6.04,
        1.12,
        6.78,
        3.45,
        col_weights=[2.15, 1.45, 1.55, 1.63],
        headers=["Mô hình CTranslate2 int8", "Clean Dev 116", "WebM/Opus 116", "5-Bậc 378 / Holdout"],
        rows=[
            ["vinai/PhoWhisper-base (gốc)", "42/116 (36.21%)", "— (baseline)", "Holdout 22.08% · CER 1.7290"],
            ["phowhisper-tiny-vi-short (V10)", "93 ca V10 PASS", "0/9 FA dấu thanh", "Holdout 54.00% · P50 258ms"],
            ["phowhisper-base-vi-short-v2", "95/116 (81.90%)", "93/116 (80.17%)", "Holdout 48.05% (1p) / 50.65% (V28)"],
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
        badge_text="KIỂM ĐỊNH AN TOÀN CHỐNG ĐOÁN MÒ (ANTI-SPOOFING)",
        title="Bác bỏ nhiễu 8/8 · Cặp âm: 7/7 (base-v4) & 6/7 (small-v3)",
        bullets=[
            "Bác bỏ 8/8 mẫu nhiễu (im lặng, quạt gió, hum 50Hz, gõ tay, âm quá nhỏ, cắt đỉnh).",
            "base-vi-5stage-v4 (:8001) đạt 7/7 (0/7 FA) cặp âm Nón Lá; small-v3 đạt 6/7 (1/7 phương ngữ); calibrated=false.",
        ],
        accent_hex="B45309",
        bullet_pt=10.5,
    )
    slides.append(s7)

    # SLIDE 8: 5 Unified ONNX Voice Games (/mua-chu Adaptive WordRain 2.0, /non-la-jump, G1..G3) & DSP
    s8 = SlideBuilder(8, dark_mode=True)
    s8.add_header_and_footer(
        "Phần 5 · 5 Game Giọng nói Hợp nhất ONNX (/mua-chu WordRain 2.0, /non-la-jump, G1..G3)",
        "Adaptive WordRain 2.0 /mua-chu (46.43 ms ONNX) · DSP Zero-Lag & 5 Game Giọng nói",
        "Cả 5 game hợp nhất trên ONNX wav2vec2-vi-north-pron-v2; /mua-chu nạp thẻ đến hạn & nhóm âm ghim (46.43 ms P50), thu Lossless 16 kHz PCM FIR (+5.67 dB).",
        accent_hex="38BDF8",
    )
    s8.add_card(
        0.52,
        1.12,
        4.45,
        5.48,
        badge_text="ADAPTIVE WORDRAIN 2.0 & DSP TRÊN TRÌNH DUYỆT",
        title="60fps Canvas · Hợp nhất 5 Game ONNX",
        bullets=[
            "G1..G3 nghe chậm 0.78×, dải giai điệu 6 thanh G2 & nạp trước nhánh/PEER G3; /mua-chu & /non-la-jump nghe khởi động 0.8× (46.43 ms).",
            "Trần chống cày điểm máy chủ (<=150 XP & <=20 phút/ngày/nguồn + 60/phút) & Lossless 16 kHz PCM FIR (+5.67 dB dải 4.0–7.6 kHz).",
            "Mở thu tức thì 0 ms sau getUserMedia(), 0 Hz React churn khi nghỉ + biến đổi DOM/SVG qua ref 60fps.",
            "VAD tự dừng theo số âm tiết (350 / 560 / 840 ms) + PcmPreRoll 350 ms không mất phụ âm đầu câu.",
            "McLeod Pitch Method (NSDF 85–520 Hz) chuẩn hóa bán âm + Gương Giọng Nói 1 Chạm (Mẫu → nghỉ 280ms → Bé).",
        ],
        accent_hex="0EA5E9",
        fill_hex="1E293B",
        border_hex="38BDF8",
        title_hex="F8FAFC",
        body_hex="E2E8F0",
        bullet_pt=9.9,
    )
    s8.add_image(
        resolve_shot_path("v30_06_game_g1_nonla_4d.png"),
        5.15,
        1.12,
        3.75,
        2.64,
        caption="G1: Phi Đội Nón Lá 4D (Cặp đối lập & Đà bay)",
    )
    s8.add_image(
        resolve_shot_path("v30_07_game_g2_crystal_4d.png"),
        9.06,
        1.12,
        3.75,
        2.64,
        caption="G2: Vườn Pha Lê 6 Thanh (Đường nét cao độ F0)",
    )
    s8.add_image(
        resolve_shot_path("v30_08_game_g3_story_4d.png"),
        5.15,
        3.96,
        3.75,
        2.64,
        caption="G3: Truyện Kể Tương Tác 4D (Hội thoại Bậc 3–5)",
    )
    s8.add_image(
        resolve_shot_path("v30_05_games_hub_4d.png"),
        9.06,
        3.96,
        3.75,
        2.64,
        caption="Trung tâm 3 Game 4D (VOICE_AI_LIVE + Dự phòng không mic)",
    )
    slides.append(s8)

    # SLIDE 9: /phu-huynh Qualitative Guardian Dashboard, 14-Day Report & 6-Head 10k Brain
    s9 = SlideBuilder(9)
    s9.add_header_and_footer(
        "Phần 6 · Góc Phụ huynh /phu-huynh (0 %) & AI Hỗ trợ Người lớn",
        "Góc Phụ huynh /phu-huynh (Thẻ 5 Phút Tối Nay · Phiếu A4 0 PII) & Não bộ 10k",
        "Trang /phu-huynh cam kết 0 %, biểu đồ 7 ngày Asia/Ho_Chi_Minh, thẻ Gợi ý 5 phút tối nay cùng con, ghim 1–3 nhóm âm & phiếu tuần A4 gấp đôi 0 PII.",
        accent_hex="7C3AED",
    )
    s9.add_card(
        0.52,
        1.12,
        6.00,
        5.48,
        badge_text="GÓC PHỤ HUYNH /PHU-HUYNH & BÁO CÁO /REPORT",
        title="Đồng hành Định tính (0 %) · Gợi ý 5 Phút Tối Nay",
        bullets=[
            "/phu-huynh: nhịp đồng hành 7 ngày & giỏ thẻ nhớ lâu, thẻ 'Gợi ý 5 phút tối nay cùng con' (nghe mẫu Bắc 16kHz + 0.8×) & ghim 1–3 nhóm âm.",
            "Phiếu in tuần A4 gấp đôi hoàn toàn không PII (0 biệt danh trẻ, 0 nhãn dân tộc nhạy cảm) & khử thuật ngữ kỹ thuật liên tuyến.",
            "Khay nghe chậm 0.8× & xác nhận bất biến (idempotent) các lượt thu UNCLEAR mà không hạ hộp Leitner oan của trẻ.",
            "Hợp nhất qua effectiveObservation() chống cộng trùng; gợi ý bài tập 5 mức ưu tiên đạt P95 = 24.16 ms.",
            "Tuyệt đối không dùng LLM sinh nhận xét đánh giá lâm sàng trẻ em.",
        ],
        accent_hex="7C3AED",
        bullet_pt=10.4,
    )
    s9.add_card(
        6.72,
        1.12,
        6.10,
        5.48,
        badge_text="SPEAKUP-VI-10K-BRAIN-V1 (V33.2 6-HEAD STE-FP16 QAT)",
        title="Não bộ Ngôn ngữ Tiếng Việt Cục bộ < 8 MiB",
        bullets=[
            "Đóng gói 10.493 mẫu (10.000 mục mở rộng + 378 bài 5 Bậc V30), 7.511.497 bytes (7.16 MiB, rev 1bbeee2f...).",
            "100.0% cả 6 đầu truy vấn/ý định; tổng hợp: intent 100%, tone 99.21%, pair 99.13%, stage 98.59%, topic 98.38%, unit 97.01%.",
            "STE-FP16 QAT (0.64 ms/truy vấn), testEce = 0.0236–0.0809; mục trần unit itemTestAcc = 89.25% (trần Bayes từ ghép/cụm).",
            "Kết hợp PII Redactor + Safety Output Filter chặn 100% từ khóa y khoa/chẩn đoán trên đầu ra gợi ý.",
            "Hỗ trợ Biên tập viên trong Content Studio sinh nháp bài tập 5 Bậc và gợi ý cặp tối thiểu chuẩn NFC.",
        ],
        accent_hex="0D9488",
        bullet_pt=10.6,
    )
    slides.append(s9)

    # SLIDE 10: /quan-tri/thu-mau Voice Sample Studio & Master Admin CMS 360
    s10 = SlideBuilder(10, dark_mode=True)
    s10.add_header_and_footer(
        "Phần 7 · Phòng Thu Mẫu /quan-tri/thu-mau & Quản trị Hệ thống",
        "Phòng Thu Mẫu Giọng Nghiên cứu (/quan-tri/thu-mau) & Master Admin CMS 360°",
        "Kết hợp quản trị 2.606 bài học & hồ sơ 360° (truy vấn O(1) + AuditEvent) với Phòng Thu Mẫu VoiceSample xuất phân tập 60/20/20 bất giao người đọc.",
        accent_hex="10B981",
    )
    s10.add_card(
        0.52,
        1.12,
        4.60,
        5.48,
        badge_text="VOICE SAMPLE STUDIO & ADMIN CMS 360°",
        title="Thu Mẫu 60/20/20 & Quản trị Truy vấn O(1)",
        bullets=[
            "/quan-tri/thu-mau: Auto-QC 16kHz + tổng hợp 5.000 mẫu + tự chuyển cặp + lọc người đọc + kiểm lô ONNX phiên thu 1 chạm + xuất 60/20/20.",
            "/workspace: phím tắt duyệt hàng đợi J/K/Space/X, lọc bài thiếu tranh/âm thanh 1 chạm & xuất CSV chống chèn công thức an toàn.",
            "Hồ sơ 360° Các Bé trên /workspace/admin: tiến độ 5 Bậc, lịch sử Game và nghe lại bản thu (no-store + AuditEvent).",
            "Loại bỏ N+1 query bằng 3 truy vấn SQL Window ($queryRaw) lọc nghiêm ngặt theo c.dataEpoch hiện hành.",
            "Hỗ trợ đầy đủ giao diện Sáng & Tối (adult-dark) đạt chuẩn tương phản WCAG 2.2 AA.",
        ],
        accent_hex="10B981",
        fill_hex="1E293B",
        border_hex="34D399",
        title_hex="F8FAFC",
        body_hex="E2E8F0",
        bullet_pt=10.0,
    )
    s10.add_image(
        resolve_shot_path("v30_09_admin_overview.png"),
        5.30,
        1.12,
        3.70,
        2.64,
        caption="Tổng quan Hệ thống, Sức khỏe AI & Phân bố 5 Bậc",
    )
    s10.add_image(
        resolve_shot_path("v30_10_admin_child_360.png"),
        9.12,
        1.12,
        3.70,
        2.64,
        caption="Hồ sơ Chi tiết 360° Từng Bé & Nghe lại Bản thu",
    )
    s10.add_image(
        resolve_shot_path("v31_12_admin_dark_mode.png"),
        5.30,
        3.96,
        7.52,
        2.64,
        caption="Giao diện Master Admin CMS Chế độ Tối (adult-dark) chuẩn tương phản WCAG AA",
    )
    slides.append(s10)

    # SLIDE 11: Cross-Platform Mobile App (Android APK 0.4.0 & iOS CI)
    s11 = SlideBuilder(11)
    s11.add_header_and_footer(
        "Phần 8 · Đa nền tảng Thiết bị Di động",
        "Ứng dụng Di động Expo / React Native Đồng bộ Đầy đủ (TS 6.0) & Quy trình iOS CI",
        "Đồng bộ trọn vẹn 5 Game sang Mobile (>= 48dp, G3 storyBranches, bộ đệm bài luyện Zero-PII, khôi phục mic 1 chạm — 112/112 test PASS).",
        accent_hex="0284C7",
    )
    s11.add_card(
        0.52,
        1.12,
        4.30,
        5.48,
        badge_text="BẢO MẬT THIẾT BỊ & ĐỒNG BỘ 112/112 TEST",
        title="Kiến trúc Mobile Privacy-First",
        bullets=[
            "Mọi vùng chạm >= 48dp (hitSlop 4dp); bộ đệm danh mục & bài luyện trẻ em Zero-PII (TTL 24h, 0 childId/token/bản thu).",
            "G3 viên chọn nhánh truyện storyBranches (>=52dp) + khôi phục mic 1 chạm sau ngắt âm thanh/cuộc gọi (xóa tạm R-11).",
            "MobileDailyPathPanel đủ LESSON, WORD_RAIN & NON_LA_JUMP; khay Phụ huynh nghe chậm 0.8× lượt UNCLEAR trên RAM.",
            "Nút Phụ huynh 1 chạm mobile-toggle-ai-grade ẩn mặc định khi bé luyện, đồng nhất thang 10/10 · 5/5 Sao.",
            "APK Android 0.4.0 chạy thật trên AOSP API 36; 112/112 bài kiểm thử Mobile PASS (TS 5.9 & 6.0), 0 cảnh báo expo lint.",
        ],
        accent_hex="0284C7",
        bullet_pt=10.4,
    )
    s11.add_card(
        4.98,
        1.12,
        4.15,
        5.48,
        badge_text="QUY TRÌNH IOS TRÊN WINDOWS ($0 CHI PHÍ)",
        title="GitHub Actions macOS -> Sideloadly",
        bullets=[
            "Bước 1: Chạy npm run check:prepush (0 secret, 0 âm thanh) trên máy Windows trước khi đẩy repo riêng tư.",
            "Bước 2: Workflow ios-unsigned.yml chạy expo prebuild ios + pod install trên macOS runner.",
            "Bước 3: Biên dịch xcodebuild iphoneos với CODE_SIGNING_ALLOWED=NO và đóng gói tạo tác .ipa.",
            "Bước 4: Tải .ipa về Windows, ký cục bộ qua Sideloadly bằng Apple ID cá nhân miễn phí (chu kỳ 7 ngày).",
            "Cấu hình mạng LAN an toàn theo ADR 0007 & ADR 0008.",
        ],
        accent_hex="4F46E5",
        bullet_pt=10.4,
    )
    s11.add_image(
        resolve_shot_path("v30_02_guest_mobile_390.png"),
        9.30,
        1.12,
        3.52,
        5.48,
        caption="Khung hình Di động 390×844 (0px tràn ngang, nút chạm >= 56px)",
    )
    slides.append(s11)

    # SLIDE 12: Retention, Backup & Anti-Resurrection Tombstone Ledger
    s12 = SlideBuilder(12)
    s12.add_header_and_footer(
        "Phần 9 · Vòng đời Lưu trữ & Phục hồi Thảm họa",
        "Lưu trữ Hạn định 30 Ngày (HEAD 404) & Chống Hồi sinh Dữ liệu Sau Restore",
        "Giải quyết bài toán kinh điển của hệ thống bảo vệ trẻ em: khôi phục bản sao lưu CSDL cũ tuyệt đối không làm sống lại hồ sơ trẻ đã xóa.",
        accent_hex="0D9488",
    )
    s12.add_card(
        0.52,
        1.15,
        6.00,
        5.42,
        badge_text="TỰ ĐỘNG DỌN DẸP QUÁ HẠN (AUDIO_RETENTION_DAYS)",
        title="Khóa Tư vấn pg_try_advisory_xact_lock(4902)",
        bullets=[
            "Bộ lập lịch retention chạy định kỳ idempotent kết hợp khóa dòng ChildProfile FOR UPDATE.",
            "Tự động thu hồi âm thanh thô trên S3Proxy + hàng rào đọc 30 ngày toàn diện (getAttempt, audio, reviews, progress, report, admin360).",
            "Mỗi CleanupTask thực hiện DELETE object S3, xác minh phản hồi HEAD 404 và hẹn kiểm tra lặp sau 60 giây.",
            "Công bố trung thực giới hạn vật lý: HEAD 404 chứng minh xóa ở tầng API lưu trữ, không tuyên bố quá mức là xóa từ tính cấp pháp y trên SSD.",
        ],
        accent_hex="0D9488",
        bullet_pt=10.8,
    )
    s12.add_card(
        6.72,
        1.15,
        6.10,
        5.42,
        badge_text="QUY TRÌNH 5 BƯỚC KHÔI PHỤC CÔ LẬP (BACKUP & RESTORE)",
        title="Đối chiếu Sổ cái Tombstone Trước Khi Mở Cổng",
        bullets=[
            "1. Khôi phục bản pg_dump vào môi trường mạng cô lập (chưa bật HTTP API và chưa bật BullMQ Worker).",
            "2. Đối chiếu bảng DeletionTombstone lưu độc lập bền vững ngoài bản chụp chính.",
            "3. Thực thi Post-Restore Reconciliation & Purge: cưỡng bức xóa lại mọi childId / dataEpoch đã ghi nhận thu hồi.",
            "4. Quét đồng bộ S3Proxy đảm bảo mọi khóa âm thanh thuộc kỷ nguyên cũ đều trả về HEAD 404.",
            "5. Kiểm chứng tự động bằng diễn tập thật trong backup-restore.json trước khi mở lưu lượng người dùng.",
        ],
        accent_hex="0F766E",
        bullet_pt=10.8,
    )
    slides.append(s12)

    # SLIDE 13: Verification Strategy (19/19 Gates), 4 Evidence Classes & Live HTTPS VPS
    s13 = SlideBuilder(13)
    s13.add_header_and_footer(
        "Phần 10 · Kiểm thử Định lượng (19/19 Cổng) & Triển khai HTTPS",
        "19/19 Cổng defense-preflight, 10/10 Cổng Bố cục & 4 Lớp Bằng chứng",
        "Đạt 19/19 cổng defense-preflight (gồm PF-19 xác thực SHA-256 ONNX wav2vec2-vi-north-pron-v2 F1=0.8986) và vận hành HTTPS sản xuất trên VPS.",
        accent_hex="2563EB",
    )
    s13.add_table(
        0.52,
        1.12,
        7.55,
        3.50,
        col_weights=[0.95, 1.95, 2.35, 2.30],
        headers=["Lớp", "Tên Bằng chứng", "Phạm vi Chứng minh Thực tế", "Giới hạn Không Suy diễn Quá mức"],
        rows=[
            ["E-1", "fake-provider test", "Máy trạng thái 10 bước, quota lỗi 20 lượt, xung đột 409", "Không chứng minh độ chính xác mô hình AI"],
            ["E-2", "real-model ONNX & ASR", "wav2vec2-pron-v2 ONNX (F1=0.8986) & PhoWhisper int8", "Ngữ liệu mở/bất giao; không thay trẻ thực địa"],
            ["E-3", "Playwright & APK E2E", "/hoc, /mua-chu, /phu-huynh, /quan-tri/thu-mau & APK 0.4.0", "Chưa kiểm chứng ngắt cuộc gọi iPhone vật lý"],
            ["E-4", "child-data benchmark", "Kiểm định lâm sàng giọng trẻ 4–8 tuổi thực địa (IRB)", "Công bố trung thực: NOT_VERIFIED (G5-01, G5-03)"],
        ],
        header_fill="1E3A8A",
        font_pt=9,
    )
    s13.add_card(
        0.52,
        4.76,
        7.55,
        1.84,
        badge_text="TỔNG HỢP CỔNG CHẤT LƯỢNG & TRIỂN KHAI HTTPS SẢN XUẤT",
        title="19/19 Preflight · 376+112+151 Tests · 18/18 E2E Viewports",
        bullets=[
            "19/19 defense-preflight.ts (PF-19 ONNX SHA-256) · 376/376 Monorepo · 112/112 Mobile · 151/151 Python (+47) · 2.606/2.606 bài.",
            "18/18 E2E viewports (9 tuyến, LCP 32.6–528 ms, 0 lỗi console) · Live HTTPS: speakup.160-250-133-168.sslip.io.",
        ],
        accent_hex="2563EB",
        bullet_pt=10.3,
    )
    s13.add_image(
        resolve_shot_path("v31_11_about_and_public_sync.png"),
        8.25,
        1.12,
        4.56,
        5.48,
        caption="Đồng bộ số liệu trực tiếp trên các trang công khai & kiểm định bố cục",
    )
    slides.append(s13)

    # SLIDE 14: Live Demo 7 Minutes on Real Surfaces (Zero Demo Mode)
    s14 = SlideBuilder(14)
    s14.add_header_and_footer(
        "Phần 11 · Trình diễn Hệ thống Trực tiếp (Zero Demo Mode)",
        "Kịch bản Live Demo 7 Phút Xác thực Thật (/hoc · /mua-chu · /phu-huynh · /quan-tri/thu-mau)",
        "Trình diễn 100% trên tài khoản xác thực thật (0 trang /defense-demo) kết nối trực tiếp bộ chấm wav2vec2-vi-north-pron-v2 ONNX int8.",
        accent_hex="EA580C",
    )
    s14.add_card(
        0.52,
        1.12,
        6.00,
        5.48,
        badge_text="PHÚT 0:00 -> 4:15 (BÉ HỌC /HOC & CHƠI /MUA-CHU 60FPS)",
        title="Lộ trình Leitner 5 Hộp, Tô màu 3 Phần & WordRain",
        bullets=[
            "0:00–1:00 (/ & /voice-lab): Thử nhanh 8 nhóm đối âm ONNX (nhãn học đường) + mặt cắt thanh đạo, đăng nhập Phụ huynh thật.",
            "1:00–2:45 (/hoc): Bật Gương khẩu hình tại máy + SVG vòm mềm, nói 'nón lá'/'lón lá' (29.87ms), So sánh 0.8× & Ôn lại từ chưa tròn (+5 XP).",
            "Mở chế độ ETHNIC_MINORITY trên /hoc: minh họa ghi chú tiếng mẹ đẻ vùng cao Zero-PII ('Giữ khẩu hình' âm cuối) + Nghe-Chọn 0.8×.",
            "2:45–4:15 (5 Game G1..G5): /mua-chu & /non-la-jump nghe khởi động 0.8× + bắt chữ (46.43ms), cổng đồng ý & G1..G3.",
        ],
        accent_hex="EA580C",
        bullet_pt=10.2,
    )
    s14.add_card(
        6.72,
        1.12,
        6.10,
        5.48,
        badge_text="PHÚT 4:15 -> 7:00 (/PHU-HUYNH, /QUAN-TRI/THU-MAU & CMS 360°)",
        title="Đồng hành Định tính, Thu Mẫu 60/20/20 & Quản trị",
        bullets=[
            "4:15–5:30 (/phu-huynh): Biểu đồ 7 ngày, Thẻ 5 phút tối nay (nghe mẫu Bắc 16kHz 1 chạm + 0.8×), ghim nhóm âm & Phiếu A4 0 PII (0 %).",
            "Kiểm chứng hàng rào quyền riêng tư: thu hồi đồng ý tăng dataEpoch + 1 & hàng rào đọc 30 ngày chặn tức thì dữ liệu hết hạn.",
            "5:30–7:00 (ADMIN OTP 2FA): Mở /quan-tri/thu-mau lọc cặp chưa thu + nghe mẫu Bắc + kiểm lô ONNX phiên thu 1 chạm & xuất 60/20/20.",
            "Mở /workspace/admin kiểm tra kho 2.606 bài 5 Bậc, hồ sơ 360° bé & AuditEvent.",
            "Dự phòng trực tuyến HTTPS sẵn sàng tại https://speakup.160-250-133-168.sslip.io (cùng phương án âm thanh B1/B2).",
        ],
        accent_hex="0284C7",
        bullet_pt=10.0,
    )
    slides.append(s14)

    # SLIDE 15: Conclusion Highlights, Honest Limitations & Future Work
    s15 = SlideBuilder(15, dark_mode=True)
    s15.add_header_and_footer(
        "Phần 12 · Kết luận Đóng góp & Hướng Phát triển",
        "Tổng kết Đóng góp v2.6.0, Giới hạn Trung thực & Lộ trình Thử nghiệm IRB",
        "Hoàn thành nền tảng sản xuất v2.6.0 (98 OpenAPI / 27 Models, ONNX F1 = 0.8986, Prosody Contour & Story Fluency v2.6.0, 376+112+151 tests), sẵn sàng IRB.",
        accent_hex="F59E0B",
    )
    s15.add_card(
        0.52,
        1.12,
        6.00,
        5.48,
        badge_text="ĐÓNG GÓP CỐT LÕI & 4 GIỚI HẠN CÔNG BỐ TRUNG THỰC",
        title="ONNX F1 = 0.8986 · 29.87 ms P50 · Liêm chính Khoa học",
        bullets=[
            "Đóng góp: wav2vec2-vi-north-pron-v2 ONNX DSP v2.1 + Lô CTC v2.2 (F1=0.8986, McNemar 35:2, 29.87ms) hợp nhất 5 Game + /hoc · /phu-huynh · Mobile.",
            "1. Biên trẻ em thực địa (G5-01, G5-03 = NOT_VERIFIED): childDataUsed=false; hiệu chuẩn trên val_eval bất giao (PhoWhisper calibrated=false).",
            "2. Docker WSL cục bộ (BLOCKED): đã vận hành trọn vẹn bằng Windows Portable thật 100% + Docker Compose HTTPS trên VPS.",
            "3. Thiết bị iOS vật lý (PARTIAL) & 4. Xóa mức API lưu trữ S3 HEAD 404 + Tombstone Ledger (không tuyên bố quá mức là xóa từ tính SSD).",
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
        title="Lộ trình Nghiên cứu IRB Qua /quan-tri/thu-mau",
        bullets=[
            "Phối hợp trường mầm non/tiểu học (gồm vùng dân tộc thiểu số) & chuyên gia âm ngữ thu mẫu giọng trẻ có IRB theo Luật 91/2025/QH15.",
            "Dùng trực tiếp gói 60/20/20 từ /quan-tri/thu-mau tái hiệu chuẩn calibration.json theo nhóm tuổi 4–6 / 7–8 và mở rộng G2P Trung – Nam.",
            "Nâng cấp streaming WebRTC Karaoke từng tiếng cho câu dài Bậc 5 và phát hành thực địa TestFlight iOS / Android.",
            "Em (Dương Trọng Tuấn — MSV 1771020715) xin trân trọng cảm ơn Quý Thầy Cô Hội đồng và GVHD ThS. Lê Tuấn Anh đã lắng nghe!",
            "Em xin phép bắt đầu phần Trình diễn Hệ thống Trực tiếp (Live Demo) và kính mong nhận được câu hỏi phản biện của Hội đồng.",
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
        '<dc:title>Slide Bảo vệ Đồ án Tốt nghiệp — SpeakUp Kids v2.6.0 (15 Slides · Dương Trọng Tuấn 1771020715)</dc:title>'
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
        "version": "v2.6.0",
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
