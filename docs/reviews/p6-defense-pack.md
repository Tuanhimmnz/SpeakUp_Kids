# Rà soát Giai đoạn P6 — Đồng bộ Tài liệu, Xuất Đề cương DOCX v2 & Bộ Hồ sơ Bảo vệ (`G6-01`, `G6-02`)

- **Ngày thực hiện**: `2026-10-23`
- **Phạm vi**: `G6-01` (Đồng bộ ma trận truy vết `R-01`..`R-15`, `backlog.md`, `project-status.md`, `handoff.md`, `.scratch/speakup/issues/G*.md`) và `G6-02` (Xuất `artifacts/proposal/SpeakUp_Kids_Proposal_v2.docx` kèm kiểm tra tự động và hoàn thiện gói tài liệu bảo vệ `docs/defense/`).
- **Hình thức rà soát**: Tự rà soát tuần tự (Sequential Self-Review) kèm kiểm tra cấu trúc tự động (`validate:docs`, `test_docx_export.py`, `verify-checkpoint.mjs`, `check:prepush`).

---

## 1. Checklist rà soát P6

| Hạng mục kiểm tra | Trạng thái | Bằng chứng |
|---|---|---|
| Xuất file `artifacts/proposal/SpeakUp_Kids_Proposal_v2.docx` có đủ 14 chương mục, 3 bảng OpenXML `<w:tbl>`, `R-01`..`R-15` tiếng Việt NFC và giữ nguyên tuyệt đối SHA-256 của file DOCX gốc | **PASS** | [export_proposal_docx.py](../../scripts/export_proposal_docx.py), [test_docx_export.py](../../scripts/test_docx_export.py) (2/2 PASS), [proposal-docx-v2.json](../evidence/proposal-docx-v2.json) |
| Bộ 5 tài liệu bảo vệ đồ án trong `docs/defense/` (README, kịch bản demo 5–7 phút + phương án B1/B2, đề cương 14 slides, 12 câu hỏi phản biện Q&A, ma trận giới hạn trung thực) | **PASS** | [README.md](../defense/README.md), [demo-runbook.md](../defense/demo-runbook.md), [slides-outline.md](../defense/slides-outline.md), [defense-qa.md](../defense/defense-qa.md), [limitations-matrix.md](../defense/limitations-matrix.md) |
| Đồng bộ trạng thái 27 ticket giữa `docs/plan/backlog.md` và `.scratch/speakup/issues/G*.md` | **PASS** | `npm run validate:docs` (`exitCode: 0`) |
| Kiểm tra cổng an toàn `verify-checkpoint.mjs` và `check:prepush` | **PASS** | [verification-2026-10-23.json](../evidence/verification-2026-10-23.json) |

---

## 2. Kết luận

- `G6-01` và `G6-02` đạt trạng thái **`VERIFIED_LOCAL`**. Toàn bộ tài liệu, bằng chứng thực nghiệm và gói bảo vệ đồ án đã đồng bộ, trung thực và sẵn sàng cho buổi bảo vệ.
