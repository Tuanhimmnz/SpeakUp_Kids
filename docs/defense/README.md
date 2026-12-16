# Gói Tài Liệu Bảo Vệ Đồ Án Tốt Nghiệp — SpeakUp Kids (`v3.2.0`)

Thư mục `docs/defense/` tập hợp toàn bộ tài liệu điều phối buổi bảo vệ Đồ án Tốt nghiệp cho đề tài **"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ"** (hệ thống phần mềm **SpeakUp Kids**, sinh viên thực hiện: **Dương Trọng Tuấn** — MSV `1771020715` — Lớp `CNTT 17-08`, giảng viên hướng dẫn: **ThS. Lê Tuấn Anh**, Khoa Công nghệ thông tin — Trường Đại học Đại Nam).

> [!IMPORTANT]
> **Tuyên bố định vị học thuật và nguyên tắc trình diễn**:
> SpeakUp Kids là nền tảng giáo dục phi lâm sàng hỗ trợ trẻ thực hành phát âm tại gia đình dưới sự đồng hành của người lớn; hệ thống **không phải thiết bị y tế**, **không chẩn đoán rối loạn ngôn ngữ**, **không thay thế chuyên viên âm ngữ** và **không hiển thị tỷ lệ phần trăm phát âm (`%`)** trên giao diện của trẻ và phụ huynh. Toàn bộ phần trình diễn bảo vệ chạy trực tiếp trên hạ tầng thật (PostgreSQL 17, Redis 7, S3Proxy nội bộ, dịch vụ chấm âm vị Bắc Bộ `wav2vec2-vi-north-pron-v2` ONNX `int8` kết hợp `PhoWhisper` tại `:8001`, Backend API `:4000` và ứng dụng Web `:3100`) với giọng thu trực tiếp của người lớn hoặc tệp âm thanh bản quyền mở, **tuyệt đối không sử dụng kết quả chấm giả lập**.

---

## 1. Danh Mục Tài Liệu Trong Gói Bảo Vệ

| STT | Tài liệu | Mục đích sử dụng trong kỳ bảo vệ |
|---:|---|---|
| 1 | [README.md](README.md) *(tài liệu này)* | Tổng quan gói bảo vệ, bản đồ liên kết tài liệu kỹ thuật và danh mục kiểm tra chuẩn bị theo mốc thời gian (`T-7 ngày`, `T-1 ngày`, `T-15 phút`). |
| 2 | [demo-runbook.md](demo-runbook.md) | Kịch bản trình diễn trực tiếp **5–7 phút (5 chặng khép kín)** trên giao diện thực tế `http://localhost:3100` (hoặc máy chủ dự phòng HTTPS) bám sát 5 luồng nghiệp vụ cốt lõi và bộ tài khoản mẫu `@speakup.local`, kèm phương án dự phòng **B1** và **B2**. |
| 3 | [slides-outline.md](slides-outline.md) | Đề cương chi tiết **15 trang trình chiếu (tỷ lệ `16:9`)** trước Hội đồng, đối chiếu đồng bộ với cuốn thuyết minh 6 chương và tệp `docs/thesis-report/Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx`. |
| 4 | [defense-qa.md](defense-qa.md) | Bộ **21 câu hỏi và trả lời chuyên môn** dự kiến từ Hội đồng (ngữ âm tiếng Việt, mô hình chấm âm vị ONNX, gióng hàng âm tiết Needleman–Wunsch, khóa tương tranh `FOR UPDATE` + `dataEpoch`, sổ cái xóa JSONL sau sao lưu, thu âm `16 kHz PCM FIR`, thực nghiệm độ bền mô phỏng `val_eval`, khung phương ngữ `PCC-S`/`PCC-D` và đối sánh ứng dụng) kèm dẫn chứng tệp mã nguồn. |
| 5 | [limitations-matrix.md](limitations-matrix.md) | Bảng phân loại **4 cấp độ bằng chứng (`E-1` → `E-4`)** và ma trận đối chiếu trung thực toàn bộ **15 yêu cầu (`R-01` đến `R-15`)**, chỉ rõ phần đã kiểm chứng, phần đạt một phần và phần giữ trạng thái `NOT_VERIFIED`. |
| 6 | [thesis-report-chapters-guide.md](thesis-report-chapters-guide.md) | Khung cấu trúc 6 chương cuốn Thuyết minh Đồ án Tốt nghiệp đối chiếu đề cương Khoa CNTT kèm **Bảng Số Liệu Chuẩn Hóa** toàn kho mã nguồn. |
| 7 | [progress-check-2027-01.md](progress-check-2027-01.md) | Hồ sơ kiểm tra tiến độ đợt **`50–60%` (kỳ `11–15/01/2027`)** bám sát lộ trình Khoa CNTT Trường ĐH Đại Nam: bảng 4 cột *Đã hoàn thành / Đang hoàn thiện / Chưa kiểm chứng thực địa (`G5-01/G5-03`) / Nội dung xin ý kiến GVHD* và kịch bản demo `7 phút`. |
| 8 | [progress-slides-outline.md](progress-slides-outline.md) | Đề cương **7 trang trình chiếu (`16:9`)** cho buổi kiểm tra tiến độ `11–15/01/2027` (`8 phút` trình bày + `7 phút` demo trực tiếp). |
| 9 | [advisor-meeting-brief.md](advisor-meeting-brief.md) | Bản tóm tắt 1 trang súc tích phục vụ buổi họp báo cáo tiến độ tối thứ Sáu với Giảng viên hướng dẫn **ThS. Lê Tuấn Anh**. |

---

## 2. Tài Liệu Kỹ Thuật và Bằng Chứng Liên Quan

- **Đề cương, quyết định kiến trúc và thuật ngữ**: [Đề cương triển khai phiên bản 2](../proposal/SpeakUp_Kids_Proposal_v2.md), [ADR-0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md), [ADR-0018](../adr/0018-contrastive-ln-minimal-pair-scoring.md), [GLOSSARY.md](../../GLOSSARY.md).
- **Kiến trúc, hợp đồng và bảo toàn dữ liệu**: [Thiết kế hệ thống](../architecture/system-design.md), [Định nghĩa chỉ số tiến bộ](../architecture/metrics.md), [Sao lưu, lưu trữ 30 ngày & sổ cái xóa](../architecture/backup-retention.md), [Hợp đồng tích hợp](../contracts/integration.md), [Đặc tả OpenAPI 3.0.3 (`98` thao tác)](../contracts/generated/openapi.json).
- **Chất lượng, thực nghiệm mô hình và kế hoạch**: [Ma trận truy vết `R-01`–`R-15`](../quality/traceability.md), [Tổng quan công trình liên quan (`13` nguồn)](../research/related-work.md), [Hồ sơ xin cấp quyền ngữ liệu VLSP & trường mầm non](../research/data-request-letters.md), [Khảo sát 5 kho ngữ liệu giọng chuẩn nguồn mở](../research/standard-speech-corpora.md), [Thực nghiệm độ bền mô phỏng giọng trẻ `val_eval`](../ai/experiments/child-robustness-v31.md), [Bộ `360` mẫu giọng chuẩn 10 nhóm âm Bắc Bộ](../ai/experiments/external-standard-corpus-v32.md), [Báo cáo đánh giá `eval-final`](../ai/eval-final.md), [Báo cáo thực nghiệm nhận dạng giọng nói](../ai/benchmark-report.md), [Chiến lược kiểm thử](../quality/test-strategy.md), [Backlog dự án](../plan/backlog.md), [Kế hoạch hoàn thiện](../plan/completion-plan.md).
- **Hướng dẫn cài đặt và vận hành**: [README gốc](../../README.md), [Sổ tay vận hành VPS HTTPS](../ops/vps-runbook.md), [Sổ tay Android](../android-runbook.md), [Sổ tay iOS](../ios-runbook.md), [Trạng thái dự án](../project-status.md).

---

## 3. Danh Mục Kiểm Tra Chuẩn Bị Trước Buổi Bảo Vệ

### 3.1. Mốc `T-7 ngày` (Một tuần trước ngày bảo vệ)

- [ ] **Kiểm tra gói ứng dụng di động `apps/mobile` (`ios` & `android`)**:
  - Chạy kiểm tra đóng gói Hermes sạch qua `npx --prefix apps/mobile expo export --output-dir ../../.local/mobile-export --clear`. Nếu mang theo thiết bị iPhone kiểm thử sử dụng chứng chỉ cá nhân miễn phí (hiệu lực 7 ngày theo [ADR-0007](../adr/0007-github-private-ios-ci.md)), thực hiện ký lại qua Sideloadly trong vòng 24–48 giờ trước buổi bảo vệ.
- [ ] **Kiểm tra quyển thuyết minh Word `.docx`, bộ trang chiếu `.pptx` và máy chủ HTTPS dự phòng**:
  - Rà soát bản in của `docs/thesis-report/Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx`, trình chiếu thử toàn màn hình `docs/thesis-report/Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx` và kiểm tra kết nối tới `https://speakup.160-250-133-168.sslip.io`.

### 3.2. Mốc `T-1 ngày` (Một ngày trước buổi bảo vệ — Chạy đủ 10 cổng kiểm định)

- [ ] **Thực thi trọn vẹn 10 cổng kiểm định tự động toàn kho mã**:
  ```powershell
  npm run typecheck
  npm run typecheck:mobile
  npm test
  npm run test:mobile
  .\.venv\Scripts\python.exe -m unittest discover -s services/speech -p "test_*.py"
  npm run check:vnlaw
  npx tsx scripts/audit-content.ts --strict
  npm run validate:docs
  npx tsx scripts/defense-preflight.ts --offline --no-write
  node scripts/prepush-check.mjs --all
  ```
- [ ] **Xác nhận trọng số mô hình ngoại tuyến**:
  - Đảm bảo thư mục `.cache/models/wav2vec2-vi-north-pron-v2/` (khớp mã băm trong `models/registry.json`), các mô hình `PhoWhisper` ghim `SHA-256` và tệp chỉ mục `services/ai/models/vi_10k_brain_v1.npz` sẵn sàng trên ổ cứng máy tính xách tay mang đi bảo vệ.

### 3.3. Mốc `T-15 phút` (Tại phòng bảo vệ trước khi lên trình bày)

- [ ] **Khởi động toàn bộ hệ thống cục bộ bằng một lệnh duy nhất**:
  ```powershell
  npx tsx scripts/local-stack.ts
  ```
  *(Kịch bản này tự động bật PostgreSQL `:55432`, Redis `:56379`, S3Proxy `:4569`, hộp thư OTP Mailpit `:1025` / `http://127.0.0.1:8025`, dịch vụ chấm âm vị ONNX `wav2vec2-vi-north-pron-v2` tại `127.0.0.1:8001`, Backend API tại `127.0.0.1:4000`, tiến trình Worker, ứng dụng Web sản xuất tại **`http://localhost:3100`** bao phủ đủ 13 tuyến trang và khởi tạo 3 tài khoản mẫu `@speakup.local` ghi thông tin tại `.local/demo-accounts.md`).*
- [ ] **Chạy kiểm tra tự động sẵn sàng trực tuyến (`defense-preflight`)**:
  ```powershell
  npx tsx scripts/defense-preflight.ts --no-write
  ```
- [ ] **Làm ấm đường ống thu âm và chấm âm vị**:
  - Mở `http://localhost:3100/voice-lab`, bấm nghe mẫu `1,0× / 0,8×` và thu thử 1 lượt giọng thật để xác nhận microphone hội trường hoạt động tốt và dịch vụ `:8001/ready` báo `pronReady: true` (độ trễ chấm trung vị `~30 ms`).
