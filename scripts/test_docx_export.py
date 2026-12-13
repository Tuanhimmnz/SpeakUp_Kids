import hashlib
import importlib.util
import json
from pathlib import Path
import struct
import tempfile
import unicodedata
import unittest
import xml.etree.ElementTree as ET
import zipfile

from export_proposal_docx import export_proposal_docx, parse_markdown_blocks

ROOT = Path(__file__).resolve().parents[1]
W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
P_NS = "http://schemas.openxmlformats.org/presentationml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"


class DocxExportTests(unittest.TestCase):
    def test_parse_markdown_blocks_extracts_headings_tables_and_paragraphs(self):
        md_text = (ROOT / "docs" / "proposal" / "SpeakUp_Kids_Proposal_v2.md").read_text(encoding="utf-8")
        blocks = parse_markdown_blocks(md_text)
        headings = [b for b in blocks if b["type"] == "heading"]
        tables = [b for b in blocks if b["type"] == "table"]
        paragraphs = [b for b in blocks if b["type"] == "paragraph"]
        self.assertGreaterEqual(len(headings), 14)
        self.assertEqual(len(tables), 3)
        self.assertGreater(len(paragraphs), 20)

    def test_export_proposal_docx_creates_valid_openxml_and_preserves_source(self):
        source_manifest = json.loads(
            (ROOT / "docs" / "source" / "source-manifest.json").read_text(encoding="utf-8")
        )
        source_docx = ROOT / source_manifest["source"]
        source_sha_before = hashlib.sha256(source_docx.read_bytes()).hexdigest()
        self.assertEqual(source_sha_before, source_manifest["sha256"])

        temp_base = ROOT / ".cache" / "test-docx-export"
        temp_base.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=temp_base) as tmp_dir:
            tmp_root = Path(tmp_dir)
            out_dir = tmp_root / "proposal"
            evidence_file = tmp_root / "proposal-docx-v2.json"
            evidence = export_proposal_docx(out_dir=out_dir, evidence_path=evidence_file)
            output_docx = out_dir / "SpeakUp_Kids_Proposal_v2.docx"
            sha_sums_file = out_dir / "SHA256SUMS.txt"

            self.assertTrue(output_docx.is_file())
            self.assertTrue(sha_sums_file.is_file())
            self.assertTrue(evidence_file.is_file())

            actual_sha = hashlib.sha256(output_docx.read_bytes()).hexdigest()
            self.assertEqual(evidence["docxSha256"], actual_sha)
            self.assertIn(actual_sha, sha_sums_file.read_text(encoding="utf-8"))

            with zipfile.ZipFile(output_docx, "r") as archive:
                names = set(archive.namelist())
                self.assertIn("[Content_Types].xml", names)
                self.assertIn("_rels/.rels", names)
                self.assertIn("word/document.xml", names)
                self.assertIn("word/styles.xml", names)
                doc_xml = archive.read("word/document.xml").decode("utf-8")

        root_elem = ET.fromstring(doc_xml)
        tbl_elems = root_elem.findall(f".//{{{W_NS}}}tbl")
        self.assertEqual(len(tbl_elems), 3)

        all_text = "".join(t.text or "" for t in root_elem.findall(f".//{{{W_NS}}}t"))
        self.assertTrue(unicodedata.is_normalized("NFC", all_text))
        for idx in range(1, 16):
            req_id = f"R-{idx:02d}"
            self.assertIn(req_id, all_text)

        source_sha_after = hashlib.sha256(source_docx.read_bytes()).hexdigest()
        self.assertEqual(source_sha_after, source_manifest["sha256"])

    def test_exported_v31_thesis_docx_matches_manifest_and_preserves_nfc_chapters(self):
        thesis_docx = ROOT / "docs" / "thesis-report" / "Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx"
        manifest_path = ROOT / "docs" / "overnight" / "20261127" / "evidence" / "v31-thesis-docx-manifest.json"
        self.assertTrue(thesis_docx.is_file())
        self.assertTrue(manifest_path.is_file())

        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        docx_bytes = thesis_docx.read_bytes()
        self.assertEqual(len(docx_bytes), manifest["docxSizeBytes"])
        self.assertEqual(hashlib.sha256(docx_bytes).hexdigest(), manifest["docxSha256"])
        self.assertTrue(manifest["originalProposalDocxUnchanged"])
        self.assertEqual(len(manifest["chapters"]), 7)
        for ch in manifest["chapters"]:
            ch_path = ROOT / ch["file"]
            self.assertTrue(ch_path.is_file(), ch["file"])
            self.assertEqual(hashlib.sha256(ch_path.read_bytes()).hexdigest(), ch["sha256"], ch["file"])

        with zipfile.ZipFile(thesis_docx, "r") as zf:
            names = zf.namelist()
            self.assertIn("word/document.xml", names)
            media_pngs = [n for n in names if n.startswith("word/media/") and n.endswith(".png")]
            self.assertGreaterEqual(len(media_pngs), 15, f"Expected >= 15 embedded PNG diagrams/screenshots, got {len(media_pngs)}")
            root_elem = ET.fromstring(zf.read("word/document.xml"))
            all_text = "".join(t.text or "" for t in root_elem.findall(f".//{{{W_NS}}}t"))
            self.assertTrue(unicodedata.is_normalized("NFC", all_text))
            self.assertNotIn("`", all_text, "Leftover raw markdown backticks found in exported DOCX")
            self.assertNotIn("flowchart LR", all_text, "Raw Mermaid flowchart source leaked into exported DOCX")
            self.assertNotIn("sequenceDiagram", all_text, "Raw Mermaid sequenceDiagram source leaked into exported DOCX")
            self.assertIn("phowhisper-base-vi-5stage-v4", all_text)
            self.assertIn("phowhisper-small-vi-5stage-v3", all_text)
            self.assertIn("NOT_VERIFIED", all_text)

    def test_export_defense_slides_pptx_creates_valid_16x9_15slide_openxml_with_zero_distortion(self):
        pptx_script = ROOT / "scripts" / "export-v32-defense-slides-pptx.py"
        spec = importlib.util.spec_from_file_location("export_v32_pptx", pptx_script)
        self.assertIsNotNone(spec)
        mod = importlib.util.module_from_spec(spec)
        assert spec.loader is not None
        spec.loader.exec_module(mod)

        temp_base = ROOT / ".cache" / "test-docx-export"
        temp_base.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=temp_base) as tmp_dir:
            out_pptx = Path(tmp_dir) / "test-slides.pptx"
            slides = mod.build_15_slides()
            self.assertEqual(len(slides), 15)
            meta = mod.write_pptx(slides, out_pptx)
            mod.validate_pptx_archive(out_pptx, expected_slides=15)
            self.assertEqual(meta["slideCount"], 15)
            self.assertGreaterEqual(meta["embeddedPngCount"], 10)

            slide_texts: list[str] = []
            with zipfile.ZipFile(out_pptx, "r") as zf:
                pres_root = ET.fromstring(zf.read("ppt/presentation.xml"))
                sld_sz = pres_root.find(f"{{{P_NS}}}sldSz")
                self.assertIsNotNone(sld_sz)
                assert sld_sz is not None
                self.assertEqual(sld_sz.attrib.get("cx"), "12192000")
                self.assertEqual(sld_sz.attrib.get("cy"), "6858000")

                for idx in range(1, 16):
                    s_root = ET.fromstring(zf.read(f"ppt/slides/slide{idx}.xml"))
                    rels_root = ET.fromstring(zf.read(f"ppt/slides/_rels/slide{idx}.xml.rels"))
                    rel_targets = {
                        rel.attrib["Id"]: rel.attrib["Target"]
                        for rel in rels_root.findall(f"{{{REL_NS}}}Relationship")
                    }
                    slide_texts.extend(t.text or "" for t in s_root.findall(f".//{{{A_NS}}}t"))
                    for pic in s_root.findall(f".//{{{P_NS}}}pic"):
                        locks = pic.find(f".//{{{A_NS}}}picLocks")
                        self.assertIsNotNone(locks)
                        assert locks is not None
                        self.assertEqual(locks.attrib.get("noChangeAspect"), "1")
                        blip = pic.find(f".//{{{A_NS}}}blip")
                        ext = pic.find(f".//{{{P_NS}}}spPr/{{{A_NS}}}xfrm/{{{A_NS}}}ext")
                        assert blip is not None and ext is not None
                        rid = blip.attrib[f"{{{R_NS}}}embed"]
                        media_rel = rel_targets[rid].replace("../", "ppt/")
                        png_raw = zf.read(media_rel)
                        px_w, px_h = struct.unpack(">II", png_raw[16:24])
                        cx = int(ext.attrib["cx"])
                        cy = int(ext.attrib["cy"])
                        ratio_diff = abs((cx / cy) - (px_w / px_h)) / (px_w / px_h)
                        self.assertLess(ratio_diff, 0.002, f"Slide {idx} image {media_rel} distorted: {ratio_diff}")

            joined = " ".join(slide_texts)
            self.assertTrue(unicodedata.is_normalized("NFC", joined))
            self.assertIn("calibrated=false", joined)
            self.assertIn("NOT_VERIFIED", joined)
            self.assertIn("91/2025/QH15", joined)
            self.assertIn("Needleman–Wunsch", joined)

    def test_v33_statistical_significance_bootstrap_and_ethical_flags(self):
        stats_script = ROOT / "scripts" / "evaluate_v33_statistical_significance.py"
        spec = importlib.util.spec_from_file_location("eval_v33_stats", stats_script)
        self.assertIsNotNone(spec)
        mod = importlib.util.module_from_spec(spec)
        assert spec.loader is not None
        spec.loader.exec_module(mod)

        lo_w, hi_w = mod.wilson_95_ci(90, 116)
        lo_b, hi_b = mod.bootstrap_binomial_ci(90, 116, resamples=500, seed=42)
        self.assertGreater(lo_w, 0.68)
        self.assertLess(hi_w, 0.86)
        self.assertGreater(lo_b, 0.68)
        self.assertLess(hi_b, 0.86)
        p_val = mod.two_proportion_two_sided_pvalue(90, 116, 42, 116)
        self.assertGreater(p_val, 0.0)
        self.assertLess(p_val, 1e-6)

        mcn = mod.exact_mcnemar_two_sided_pvalue([1] * 48 + [0] * 10, [0] * 48 + [0] * 10)
        self.assertEqual(mcn["n10CandOnlyCorrect"], 48)
        self.assertEqual(mcn["n01BaseOnlyCorrect"], 0)
        self.assertGreater(mcn["exactMcNemarTwoSidedPValue"], 0.0)
        self.assertLess(mcn["exactMcNemarTwoSidedPValue"], 1e-12)

        stats_json_path = ROOT / "docs" / "overnight" / "20261127" / "evidence" / "v33-statistical-bootstrap-and-confusion.json"
        if stats_json_path.is_file():
            stats_json = json.loads(stats_json_path.read_text(encoding="utf-8"))
            self.assertFalse(stats_json["calibrated"])
            self.assertFalse(stats_json["childDataUsed"])
            self.assertEqual(stats_json["g501Status"], "NOT_VERIFIED")
            self.assertEqual(stats_json["g503Status"], "NOT_VERIFIED")
            for m_name, m_suites in stats_json["asrConfidenceIntervals"].items():
                for s_key in ("devClean116", "devOpusMic116", "blindHoldout77", "v30Full378"):
                    s_row = m_suites[s_key]
                    if s_row["meanCerNormalized"] > 0:
                        self.assertLess(s_row["cerBootstrap2000Ci95"][0], s_row["cerBootstrap2000Ci95"][1], f"{m_name}/{s_key}")
                pair_cm = stats_json["asrPhonologicalPairConfusionMatrices"][m_name]
                exact_sum = sum(int(b["EXACT_MATCH"]) for b in pair_cm.values())
                self.assertEqual(exact_sum, m_suites["v30Full378"]["exactCount"], f"{m_name} pair exact sum")
            for p_test in stats_json["pairedStatisticalSignificanceTests"]:
                c_mod = p_test["candidateModel"]
                b_mod = p_test["baselineModel"]
                for s_key in ("devClean116", "devOpusMic116", "blindHoldout77", "v30Full378"):
                    self.assertEqual(
                        p_test[s_key]["candidateExactCount"],
                        stats_json["asrConfidenceIntervals"][c_mod][s_key]["exactCount"],
                        f"paired cand mismatch {c_mod}/{s_key}",
                    )
                    self.assertEqual(
                        p_test[s_key]["baselineExactCount"],
                        stats_json["asrConfidenceIntervals"][b_mod][s_key]["exactCount"],
                        f"paired base mismatch {b_mod}/{s_key}",
                    )
            for m_name, st_map in stats_json["v30StageProgressionMatrix"].items():
                for st_key, st_row in st_map.items():
                    self.assertGreater(st_row["totalCount"], 0, f"{m_name}/{st_key}")
                    if st_row["meanCerNormalized"] > 0:
                        self.assertLess(st_row["cerBootstrap2000Ci95"][0], st_row["cerBootstrap2000Ci95"][1], f"{m_name}/{st_key}")
            for h_name, cm_info in stats_json["localBrain6HeadSummary"]["heldOutTestConfusionMatrices"].items():
                mat_sum = sum(sum(r) for r in cm_info["matrix"])
                self.assertEqual(mat_sum, cm_info["sampleCount"], h_name)

    def test_export_dainam_de_cuong_docx_preserves_locked_title_and_dialect_scope(self):
        dainam_script = ROOT / "scripts" / "export_dainam_de_cuong_docx.py"
        if not dainam_script.is_file():
            self.skipTest("Optional local proposal exporter not present in public repo clone")
        spec = importlib.util.spec_from_file_location("export_dainam_de_cuong", dainam_script)
        self.assertIsNotNone(spec)
        mod = importlib.util.module_from_spec(spec)
        assert spec.loader is not None
        spec.loader.exec_module(mod)

        submission_docx = ROOT / "docs" / "proposal" / "De_cuong_Duong_Trong_Tuan_1771020715.docx"
        self.assertTrue(submission_docx.is_file())

        temp_base = ROOT / ".cache" / "test-docx-export"
        temp_base.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=temp_base) as tmp_dir:
            out_docx = Path(tmp_dir) / "De_cuong_Duong_Trong_Tuan_1771020715.docx"
            meta = mod.build_dainam_de_cuong_docx(out_docx)
            self.assertTrue(out_docx.is_file())
            self.assertEqual(
                meta["topicTitle"],
                "Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ",
            )
            with zipfile.ZipFile(out_docx, "r") as zf:
                root_elem = ET.fromstring(zf.read("word/document.xml"))
                paras = [
                    "".join(t.text or "" for t in p.findall(f".//{{{W_NS}}}t")).strip()
                    for p in root_elem.findall(f".//{{{W_NS}}}p")
                ]

        full_text = "\n".join(p for p in paras if p)
        self.assertTrue(unicodedata.is_normalized("NFC", full_text))
        self.assertIn("Dương Trọng Tuấn", full_text)
        self.assertIn("1771020715", full_text)
        self.assertIn("CNTT 17-08", full_text)
        self.assertIn("Xóm Thịnh Sơn 2, Xã Đô Lương, Tỉnh Nghệ An", full_text)
        self.assertIn("ThS. Lê Tuấn Anh", full_text)
        title_lines = [p for p in paras if p.startswith("Tên đề tài:")]
        self.assertEqual(
            title_lines,
            [
                "Tên đề tài: Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ "
                "cho trẻ gặp khó khăn trong phát triển ngôn ngữ"
            ],
        )
        self.assertNotIn("SpeakUp Kids", title_lines[0])
        self.assertIn("SpeakUp Kids", full_text)
        self.assertIn("giọng Bắc chuẩn", full_text)
        self.assertIn("giọng Nam phổ thông", full_text)
        self.assertIn("giọng miền Trung", full_text)
        self.assertIn("hơi khó nghe", full_text)

    def test_export_de_cuong_mau_khoa_v2_follows_new_template_and_font_rules(self):
        v2_script = ROOT / "scripts" / "export_de_cuong_mau_khoa_v2.py"
        if not v2_script.is_file():
            self.skipTest("Optional local proposal exporter not present in public repo clone")
        spec = importlib.util.spec_from_file_location("export_de_cuong_v2", v2_script)
        self.assertIsNotNone(spec)
        mod = importlib.util.module_from_spec(spec)
        assert spec.loader is not None
        spec.loader.exec_module(mod)

        temp_base = ROOT / ".cache" / "test-docx-export"
        temp_base.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=temp_base) as tmp_dir:
            out_docx = Path(tmp_dir) / "De_cuong_v2.docx"
            mod.build(out_docx)
            with zipfile.ZipFile(out_docx, "r") as zf:
                root_elem = ET.fromstring(zf.read("word/document.xml"))

        body = root_elem.find(f"{{{W_NS}}}body")
        assert body is not None
        paras = [
            "".join(t.text or "" for t in p.findall(f".//{{{W_NS}}}t")).strip()
            for p in root_elem.findall(f".//{{{W_NS}}}p")
        ]
        full_text = "\n".join(p for p in paras if p)
        self.assertTrue(unicodedata.is_normalized("NFC", full_text))
        # Tên đề tài đúng như đăng ký, thông tin sinh viên đầy đủ
        self.assertIn(
            "Tên đề tài tiếng Việt: Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ "
            "cho trẻ gặp khó khăn trong phát triển ngôn ngữ",
            paras,
        )
        for needle in ("Dương Trọng Tuấn", "1771020715", "CNTT 17-08", "ThS. Lê Tuấn Anh", "miền Bắc"):
            self.assertIn(needle, full_text)
        # Không còn chỗ trống [..] của mẫu, không ký hiệu ô vuông font Segoe UI Symbol
        self.assertNotIn("[", full_text)
        self.assertNotIn("☐", full_text)
        # Bố cục chỉ đến cấp x.x.x
        import re as _re

        self.assertTrue(any(_re.match(r"^\d\.\d\.\d\. ", p) for p in paras))
        self.assertFalse(any(_re.match(r"^\d\.\d\.\d\.\d", p) for p in paras))
        # Mọi run có chữ: Times New Roman; trong bảng 12pt (sz=24), ngoài bảng không nhỏ hơn 13pt
        tables = body.findall(f".//{{{W_NS}}}tbl")
        table_runs = {id(r) for tbl in tables for r in tbl.iter(f"{{{W_NS}}}r")}
        for run in body.iter(f"{{{W_NS}}}r"):
            text = "".join(t.text or "" for t in run.findall(f"{{{W_NS}}}t"))
            if not text.strip():
                continue
            rpr = run.find(f"{{{W_NS}}}rPr")
            self.assertIsNotNone(rpr, text)
            rfonts = rpr.find(f"{{{W_NS}}}rFonts")
            self.assertIsNotNone(rfonts, text)
            self.assertEqual(rfonts.get(f"{{{W_NS}}}ascii"), "Times New Roman", text)
            sz = rpr.find(f"{{{W_NS}}}sz")
            if id(run) in table_runs:
                self.assertIsNotNone(sz, text)
                self.assertEqual(sz.get(f"{{{W_NS}}}val"), "24", text)
            elif sz is not None:
                self.assertGreaterEqual(int(sz.get(f"{{{W_NS}}}val")), 26, text)


if __name__ == "__main__":
    unittest.main()
