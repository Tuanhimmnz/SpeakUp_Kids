from datetime import datetime, timezone
import hashlib
import io
import json
from pathlib import Path
import re
import unicodedata
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[1]
W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
ET.register_namespace("w", W_NS)


def _w(tag: str) -> str:
    return f"{{{W_NS}}}{tag}"


def parse_markdown_blocks(markdown_text: str) -> list[dict]:
    normalized = unicodedata.normalize("NFC", markdown_text)
    lines = normalized.splitlines()
    blocks: list[dict] = []
    i = 0
    n = len(lines)

    while i < n:
        line = lines[i].strip()
        if not line:
            i += 1
            continue

        heading_match = re.match(r"^(#{1,3})\s+(.*)$", line)
        if heading_match:
            level = len(heading_match.group(1))
            blocks.append({"type": "heading", "level": level, "text": heading_match.group(2).strip()})
            i += 1
            continue

        if line.startswith("|") and line.endswith("|"):
            table_lines = []
            while i < n and lines[i].strip().startswith("|") and lines[i].strip().endswith("|"):
                table_lines.append(lines[i].strip())
                i += 1
            rows: list[list[str]] = []
            for idx, tline in enumerate(table_lines):
                cells = [c.strip() for c in tline.strip("|").split("|")]
                if idx == 1 and all(re.fullmatch(r"[-:\s]+", c) for c in cells):
                    continue
                rows.append(cells)
            if rows:
                blocks.append({"type": "table", "rows": rows})
            continue

        list_match = re.match(r"^[-*]\s+(.*)$", line)
        if list_match:
            blocks.append({"type": "list_item", "text": list_match.group(1).strip()})
            i += 1
            continue

        para_lines = [line]
        i += 1
        while i < n:
            peek = lines[i].strip()
            if (
                not peek
                or re.match(r"^(#{1,3})\s+", peek)
                or (peek.startswith("|") and peek.endswith("|"))
                or re.match(r"^[-*]\s+", peek)
            ):
                break
            para_lines.append(peek)
            i += 1
        blocks.append({"type": "paragraph", "text": " ".join(para_lines)})

    return blocks


def _append_paragraph(body: ET.Element, text: str, style: str | None = None, bold: bool = False) -> ET.Element:
    p = ET.SubElement(body, _w("p"))
    if style:
        pPr = ET.SubElement(p, _w("pPr"))
        ET.SubElement(pPr, _w("pStyle"), {_w("val"): style})
    r = ET.SubElement(p, _w("r"))
    if bold:
        rPr = ET.SubElement(r, _w("rPr"))
        ET.SubElement(rPr, _w("b"))
    t = ET.SubElement(r, _w("t"))
    t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
    t.text = unicodedata.normalize("NFC", text)
    return p


def _append_table(body: ET.Element, rows: list[list[str]]) -> ET.Element:
    tbl = ET.SubElement(body, _w("tbl"))
    tblPr = ET.SubElement(tbl, _w("tblPr"))
    ET.SubElement(tblPr, _w("tblW"), {_w("w"): "5000", _w("type"): "pct"})
    borders = ET.SubElement(tblPr, _w("tblBorders"))
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        ET.SubElement(
            borders,
            _w(edge),
            {_w("val"): "single", _w("sz"): "4", _w("space"): "0", _w("color"): "888888"},
        )

    for row_idx, row in enumerate(rows):
        tr = ET.SubElement(tbl, _w("tr"))
        for cell_text in row:
            tc = ET.SubElement(tr, _w("tc"))
            tcPr = ET.SubElement(tc, _w("tcPr"))
            ET.SubElement(tcPr, _w("tcW"), {_w("w"): "0", _w("type"): "auto"})
            p = ET.SubElement(tc, _w("p"))
            r = ET.SubElement(p, _w("r"))
            if row_idx == 0:
                rPr = ET.SubElement(r, _w("rPr"))
                ET.SubElement(rPr, _w("b"))
            t = ET.SubElement(r, _w("t"))
            t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
            t.text = unicodedata.normalize("NFC", cell_text)
    return tbl


def build_document_xml(blocks: list[dict]) -> bytes:
    document = ET.Element(_w("document"))
    body = ET.SubElement(document, _w("body"))

    for block in blocks:
        btype = block["type"]
        if btype == "heading":
            level = block["level"]
            style = f"Heading{level}"
            _append_paragraph(body, block["text"], style=style, bold=True)
        elif btype == "table":
            _append_table(body, block["rows"])
        elif btype == "list_item":
            _append_paragraph(body, "• " + block["text"], style="ListParagraph")
        else:
            _append_paragraph(body, block["text"], style="Normal")

    sectPr = ET.SubElement(body, _w("sectPr"))
    ET.SubElement(sectPr, _w("pgSz"), {_w("w"): "11906", _w("h"): "16838"})
    ET.SubElement(
        sectPr,
        _w("pgMar"),
        {
            _w("top"): "1440",
            _w("right"): "1440",
            _w("bottom"): "1440",
            _w("left"): "1440",
            _w("header"): "708",
            _w("footer"): "708",
            _w("gutter"): "0",
        },
    )
    return ET.tostring(document, encoding="utf-8", xml_declaration=True)


def _content_types_xml() -> bytes:
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        '<Override PartName="/word/styles.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
        "</Types>"
    ).encode("utf-8")


def _root_rels_xml() -> bytes:
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>'
        "</Relationships>"
    ).encode("utf-8")


def _document_rels_xml() -> bytes:
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
        'Target="styles.xml"/>'
        "</Relationships>"
    ).encode("utf-8")


def _styles_xml() -> bytes:
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:styles xmlns:w="{W_NS}">'
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal">'
        '<w:name w:val="Normal"/>'
        '<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr>'
        "</w:style>"
        '<w:style w:type="paragraph" w:styleId="Heading1">'
        '<w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>'
        '<w:rPr><w:b/><w:sz w:val="32"/></w:rPr>'
        "</w:style>"
        '<w:style w:type="paragraph" w:styleId="Heading2">'
        '<w:name w:val="heading 2"/><w:basedOn w:val="Normal"/>'
        '<w:rPr><w:b/><w:sz w:val="28"/></w:rPr>'
        "</w:style>"
        '<w:style w:type="paragraph" w:styleId="Heading3">'
        '<w:name w:val="heading 3"/><w:basedOn w:val="Normal"/>'
        '<w:rPr><w:b/><w:sz w:val="26"/></w:rPr>'
        "</w:style>"
        '<w:style w:type="paragraph" w:styleId="ListParagraph">'
        '<w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/>'
        "</w:style>"
        "</w:styles>"
    ).encode("utf-8")


def _write_deterministic_zip(entries: list[tuple[str, bytes]]) -> bytes:
    buf = io.BytesIO()
    fixed_time = (2026, 10, 23, 0, 0, 0)
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for arcname, data in entries:
            info = zipfile.ZipInfo(filename=arcname, date_time=fixed_time)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, data)
    return buf.getvalue()


def export_proposal_docx(
    out_dir: Path | None = None,
    evidence_path: Path | None = None,
) -> dict:
    proposal_md_path = ROOT / "docs" / "proposal" / "SpeakUp_Kids_Proposal_v2.md"
    source_manifest_path = ROOT / "docs" / "source" / "source-manifest.json"
    source_manifest = json.loads(source_manifest_path.read_text(encoding="utf-8"))
    original_docx_path = ROOT / source_manifest["source"]
    original_sha256 = hashlib.sha256(original_docx_path.read_bytes()).hexdigest()
    if original_sha256 != source_manifest["sha256"]:
        raise ValueError("ORIGINAL_SOURCE_DOCX_MODIFIED")

    md_text = proposal_md_path.read_text(encoding="utf-8")
    md_sha256 = hashlib.sha256(proposal_md_path.read_bytes()).hexdigest()
    blocks = parse_markdown_blocks(md_text)
    doc_xml = build_document_xml(blocks)

    docx_bytes = _write_deterministic_zip(
        [
            ("[Content_Types].xml", _content_types_xml()),
            ("_rels/.rels", _root_rels_xml()),
            ("word/_rels/document.xml.rels", _document_rels_xml()),
            ("word/styles.xml", _styles_xml()),
            ("word/document.xml", doc_xml),
        ]
    )
    docx_sha256 = hashlib.sha256(docx_bytes).hexdigest()

    resolved_out_dir = out_dir if out_dir is not None else (ROOT / "artifacts" / "proposal")
    resolved_out_dir.mkdir(parents=True, exist_ok=True)
    out_docx_path = resolved_out_dir / "SpeakUp_Kids_Proposal_v2.docx"
    out_docx_path.write_bytes(docx_bytes)

    sha_sums_path = resolved_out_dir / "SHA256SUMS.txt"
    sha_sums_path.write_text(f"{docx_sha256}  SpeakUp_Kids_Proposal_v2.docx\n", encoding="utf-8")

    headings_count = sum(1 for b in blocks if b["type"] == "heading")
    tables_count = sum(1 for b in blocks if b["type"] == "table")
    paragraphs_count = sum(1 for b in blocks if b["type"] in {"paragraph", "list_item"})

    evidence = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "task": "G6-02",
        "sourceMarkdown": "docs/proposal/SpeakUp_Kids_Proposal_v2.md",
        "sourceMarkdownSha256": md_sha256,
        "outputDocx": "artifacts/proposal/SpeakUp_Kids_Proposal_v2.docx",
        "docxSha256": docx_sha256,
        "docxSizeBytes": len(docx_bytes),
        "sha256SumsPath": "artifacts/proposal/SHA256SUMS.txt",
        "originalSourceDocx": source_manifest["source"],
        "originalSourceDocxSha256": original_sha256,
        "originalSourceUnchanged": original_sha256 == source_manifest["sha256"],
        "structure": {
            "headings": headings_count,
            "tables": tables_count,
            "paragraphs": paragraphs_count,
            "unicodeNormalization": "NFC",
        },
    }
    resolved_evidence_path = (
        evidence_path
        if evidence_path is not None
        else (ROOT / "docs" / "evidence" / "proposal-docx-v2.json")
    )
    resolved_evidence_path.parent.mkdir(parents=True, exist_ok=True)
    resolved_evidence_path.write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding="utf-8")
    return evidence


if __name__ == "__main__":
    result = export_proposal_docx()
    print(json.dumps(result, ensure_ascii=False, indent=2))
