import hashlib
import json
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

source = Path(sys.argv[1])
output = Path(sys.argv[2])
output.mkdir(parents=True, exist_ok=True)
namespaces = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
blocks = []
tables = 0
with zipfile.ZipFile(source) as archive:
    document = ET.fromstring(archive.read("word/document.xml"))
    body = document.find("w:body", namespaces)
    for index, element in enumerate(body, 1):
        if element.tag.endswith("}tbl"):
            tables += 1
            rows = []
            for row in element.findall("w:tr", namespaces):
                cells = []
                for cell in row.findall("w:tc", namespaces):
                    cells.append(" / ".join("".join(part.itertext()) for part in cell.findall(".//w:t", namespaces)))
                rows.append(" | ".join(cells))
            blocks.append(f"[B{index:04d} TABLE {tables}]\n" + "\n".join(rows))
        elif element.tag.endswith("}p"):
            text = "".join(part.text or "" for part in element.iter() if part.tag.endswith("}t"))
            if text.strip():
                blocks.append(f"[B{index:04d}] {text}")
    extra = []
    for name in archive.namelist():
        if name.startswith("word/") and any(marker in name for marker in ("header", "footer", "footnotes", "endnotes", "comments", "diagrams/data")) and name.endswith(".xml"):
            root = ET.fromstring(archive.read(name))
            text = " | ".join(part.text or "" for part in root.iter() if part.tag.endswith("}t"))
            extra.append(f"[{name}] {text}")
    media = []
    for name in archive.namelist():
        if name.startswith("word/media/") and not name.endswith("/"):
            target = output / "media" / Path(name).name
            target.parent.mkdir(exist_ok=True)
            target.write_bytes(archive.read(name))
            media.append(str(target.relative_to(output)))
    manifest = {"source": str(source.resolve()), "sha256": hashlib.sha256(source.read_bytes()).hexdigest(), "body_blocks": len(body), "nonempty_extracted_blocks": len(blocks), "tables": tables, "media": media, "drawing_count": len(document.findall(".//w:drawing", namespaces)), "extra_xml": extra, "limit": "XML extraction has no verified page numbers; embedded images require separate visual inspection."}
(output / "proposal-extracted.md").write_text("# Source extraction\n\n" + "\n\n".join(blocks + extra) + "\n", encoding="utf-8")
(output / "source-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(manifest, ensure_ascii=True, indent=2))
