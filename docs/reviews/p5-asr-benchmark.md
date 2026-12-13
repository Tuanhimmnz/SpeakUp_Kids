# Rà soát Giai đoạn P5 — Đánh giá Thực nghiệm 2 Cấu hình ASR (`G5-01`)

- **Ngày thực hiện**: `2026-10-23`
- **Phạm vi**: `G5-01` (Khóa mã băm SHA-256 và revision 40-hex của 2 mô hình `faster-whisper` `tiny` và `base`, bộ tính WER/CER tiếng Việt giữ dấu NFC, và thực nghiệm đối sánh 2 cấu hình trên CPU `int8`).
- **Hình thức rà soát**: Tự rà soát tuần tự (Sequential Self-Review) kèm unit test (`test_audio.py`, `test_benchmark.py`) và chạy thực nghiệm `benchmark_eval.py`.

---

## 1. Checklist rà soát P5

| Hạng mục kiểm tra | Trạng thái | Bằng chứng |
|---|---|---|
| Khóa revision 40-hex và `model.bin` SHA-256 trong `services/speech/engine.py`, từ chối khi sai lệch (`MODEL_REVISION_MISMATCH`) | **PASS** | [engine.py](../../services/speech/engine.py), [test_audio.py](../../services/speech/test_audio.py) (13/13 PASS) |
| Unit test chuẩn hóa tiếng Việt NFC giữ dấu thanh (`"con meo" != "con mèo"`), tính WER/CER và phân loại `TARGET_MATCHED` / `NEEDS_REVIEW` / `RECORD_AGAIN` | **PASS** | [test_benchmark.py](../../scripts/test_benchmark.py) (4/4 PASS) |
| Thực nghiệm 2 cấu hình `faster-whisper` (`tiny` `int8` CPU vs `base` `int8` CPU) đo `coldLoadMs`, `warmupMs`, `decodeMs`, `inferenceMs`, `totalMs` (P50/P95) | **PASS** | [benchmark_eval.py](../../scripts/benchmark_eval.py), [asr-benchmark.json](../evidence/asr-benchmark.json) |
| Báo cáo phân tích kết quả thực nghiệm và kiểm chứng bản quyền tập dữ liệu/mô hình | **PASS** | [benchmark-report.md](../ai/benchmark-report.md), [dataset-license.md](../research/dataset-license.md) |

---

## 2. Kết luận

- Phần khung đánh giá kỹ thuật và đối sánh 2 cấu hình `faster-whisper` (`tiny` vs `base` `int8` CPU) trên tập mẫu người lớn có bản quyền đã hoàn tất và có số liệu thực tế trong [asr-benchmark.json](../evidence/asr-benchmark.json).
- Theo đúng khối `QUYẾT ĐỊNH ĐÃ CHỐT` và quy tắc đạo đức trong `AGENTS.md`, trạng thái tổng thể của `G5-01` trong backlog được giữ là **`PARTIAL`** (với `childBenchmarkStatus: "NOT_VERIFIED_NO_CHILD_CONSENT_DATASET"`, tuyệt đối không gọi kết quả trên mẫu người lớn là độ chính xác nhận dạng giọng trẻ em tiếng Việt).
