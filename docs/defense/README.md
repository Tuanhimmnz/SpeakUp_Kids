# Gói Tài liệu Bảo vệ Đồ án Tốt nghiệp — SpeakUp Kids (`G6-02` · `v2.6.0`)

Chào mừng Hội đồng Chấm Đồ án Tốt nghiệp, Giảng viên Hướng dẫn và Người phản biện. Thư mục `docs/defense/` tập hợp toàn bộ tài liệu điều phối buổi bảo vệ cho hệ thống **SpeakUp Kids (`v2.6.0`) — Nền tảng luyện nói tương tác và theo dõi tiến bộ tiếng Việt 5 Bậc tại gia đình tích hợp bộ chấm âm vị Bắc Bộ `wav2vec2-vi-north-pron-v2` (`int8` ONNX phi khóa), `PhoWhisper` dự phòng, 5 Trò chơi Giọng nói `60fps` và Quản trị tổng 360°**.

> [!IMPORTANT]
> **Tuyên bố định vị và trung thực học thuật**:
> SpeakUp Kids là công cụ giáo dục phi lâm sàng hỗ trợ tổ chức việc luyện nói tại nhà dưới sự đồng hành của người lớn, **không phải thiết bị y tế**, **không chẩn đoán rối loạn ngôn ngữ**, **không điều trị** và **không hiển thị phần trăm phát âm đúng (`%`) trên bề mặt trẻ**. Toàn bộ buổi demo bảo vệ chạy trên hạ tầng thật (PostgreSQL 17, Redis 7, S3Proxy riêng tư, FastAPI `Silero VAD + PhoWhisper` cục bộ `:8001` và Hybrid AI Zero-PII `:8002`) với giọng nói người lớn hoặc tệp âm thanh bản quyền mở, **tuyệt đối không dùng AI giả lập (fake/mock transcript) để trình diễn**.

---

## 1. Danh mục Tài liệu & Tạo tác Đóng gói trong Gói Bảo vệ

| STT | Tài liệu / Tạo tác | Mục đích sử dụng trong buổi bảo vệ |
|---|---|---|
| 1 | [README.md](README.md) *(tài liệu này)* | Tổng quan gói bảo vệ `v2.6.0`, bản đồ liên kết tài liệu cốt lõi và Checklist chuẩn bị theo mốc thời gian (`T-7 ngày`, `T-1 ngày`, `T-15 phút`). |
| 2 | [demo-runbook.md](demo-runbook.md) | Kịch bản demo trực tiếp **5–7 phút (8 bước khép kín)** bao phủ Giáo trình 5 Bậc, Phòng Khẩu Hình 4D, 3 Game 4D `VOICE_AI_LIVE` (`G1 · G2 · G3`), hàng rào `dataEpoch`, `/voice-lab` và Master Admin CMS Tổng 360°, kèm Phương án dự phòng **B1** & **B2**. |
| 3 | [slides-outline.md](slides-outline.md) | Đề cương chi tiết **15 slides (Widescreen `16:9`)** thuyết trình trước Hội đồng, đồng bộ 1:1 với tệp trình chiếu `docs/thesis-report/Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx`. |
| 4 | [defense-qa.md](defense-qa.md) | Bộ **câu hỏi phản biện chuyên sâu** dự kiến từ Hội đồng (đạo đức sản phẩm, gióng hàng âm tiết NFC Needleman–Wunsch, khóa `FOR UPDATE` + `dataEpoch`, chống hồi sinh sau `pg_restore`, tinh chỉnh GPU `PhoWhisper` + Silero VAD 1-pass, đường ống DSP `MPM/NSDF`, 3 Game 4D, truy vấn `O(1)` Admin CMS 360° và cơ chế ẩn mặc định kết quả khi bé đang luyện) kèm dẫn chứng mã nguồn. |
| 5 | [limitations-matrix.md](limitations-matrix.md) | Bảng đối chiếu minh bạch toàn bộ **15 yêu cầu (`R-01` đến `R-15`)** và **4 loại bằng chứng (`E-1` → `E-4`)**, chỉ rõ phần nào `VERIFIED_LOCAL`, phần nào `PARTIAL`, phần nào `BLOCKED` và phần nào `NOT_VERIFIED`. |
| 6 | [thesis-report-chapters-guide.md](thesis-report-chapters-guide.md) | Khung đề cương chi tiết **6 chương cuốn Thuyết minh Đồ án** kèm **Bảng Số liệu Vàng** nhất quán toàn kho mã, liên kết tới toàn văn 6 chương tại [00-TIEN-DO-THUC-HIEN-DU-AN.md](../thesis-report/00-TIEN-DO-THUC-HIEN-DU-AN.md) và bản đóng quyển Word `docs/thesis-report/Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx`. |

---

## 2. Tài liệu Kỹ thuật & Bằng chứng Nền tảng Liên quan

- **Đề cương, ADR và Từ điển thuật ngữ**: [Đề cương triển khai v2](../proposal/SpeakUp_Kids_Proposal_v2.md), [ADR 0017 — CMS 360°, 5 Bậc & 3 Game 4D](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md), [GLOSSARY.md](../../GLOSSARY.md).
- **Kiến trúc và Hợp đồng**: [Thiết kế hệ thống](../architecture/system-design.md), [Định nghĩa Metrics & Gợi ý](../architecture/metrics.md), [Lưu trữ, Sao lưu & Chống hồi sinh](../architecture/backup-retention.md), [Hợp đồng tích hợp](../contracts/integration.md), [OpenAPI 98 operations](../contracts/generated/openapi.json).
- **Chất lượng, Thực nghiệm AI và Kế hoạch**: [Truy vết yêu cầu `R-01`–`R-15`](../quality/traceability.md), [Báo cáo Đánh giá ONNX `eval-final`](../ai/eval-final.md), [Báo cáo Benchmark ASR & GPU](../ai/benchmark-report.md), [Chiến lược kiểm thử](../quality/test-strategy.md), [Quy trình khả dụng người lớn](../quality/adult-usability-protocol.md), [Backlog trạng thái chuẩn](../plan/backlog.md), [Kế hoạch hoàn thiện `v2.6.0`](../plan/completion-plan.md).
- **Hướng dẫn vận hành**: [README gốc](../../README.md), [Sổ tay Android](../android-runbook.md), [Sổ tay Chuyên viên](../specialist-runbook.md), [Sổ tay Gợi ý bài luyện](../recommendations-runbook.md), [Trạng thái dự án](../project-status.md).

---

## 3. Checklist Chuẩn bị Trước Buổi Bảo vệ

### 3.1. Mốc `T-7 ngày` (Một tuần trước ngày bảo vệ)
- [ ] **Ký lại ứng dụng iOS (`.ipa`) trong hạn 7 ngày của Apple ID miễn phí**:
  - Do chứng chỉ phát triển miễn phí của Apple (Free Personal Team qua Sideloadly) hết hạn sau đúng **7 ngày**, thực hiện ký lại bản dựng `.ipa` từ GitHub Actions lên iPhone kiểm thử trong vòng 24–48 giờ trước buổi bảo vệ (xem [ADR 0007](../adr/0007-github-private-ios-ci.md)).
- [ ] **Kiểm tra bản dựng Android APK (`0.4.0`)**:
  - Cài đặt sạch `artifacts/android/SpeakUp-Kids-0.4.0-local-demo.apk` lên thiết bị Android / Emulator `SpeakUp_API36`, đối chiếu mã băm SHA-256 trong [android-build.json](../evidence/android-build.json).
- [ ] **Kiểm tra tệp Word `.docx`, Slide `.pptx` và phương án dự phòng B1/B2**:
  - Mở kiểm tra bố cục in của `docs/thesis-report/Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx` và trình chiếu thử toàn màn hình `docs/thesis-report/Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx`.

### 3.2. Mốc `T-1 ngày` (Một ngày trước buổi bảo vệ)
- [ ] **Chạy kiểm chứng tổng thể toàn kho mã (`376` Monorepo · `112` Mobile · `151` Speech Python · `2.606` Bài)**:
  ```powershell
  npm test
  npm run test:mobile
  npx tsx scripts/audit-content.ts --strict
  npm run validate:docs
  npm run check:prepush
  ```
- [ ] **Kiểm tra dung lượng đĩa và bộ nhớ đệm mô hình ASR cục bộ**:
  - Đảm bảo ổ đĩa còn trống `>= 15 GB` và các mô hình `PhoWhisper` ghim SHA-256 cùng tạo tác 6 đầu `services/ai/models/vi_10k_brain_v1.npz` đã sẵn sàng ngoại tuyến hoàn toàn.

### 3.3. Mốc `T-15 phút` (Tại phòng bảo vệ trước khi lên bục)
- [ ] **Bật hạ tầng Portable và các tiến trình cốt lõi theo đúng thứ tự**:
  1. Hạ tầng lưu trữ & hàng đợi (`PostgreSQL 55432`, `Redis 16379`, `S3Proxy 4569`): `npm run infra:portable`
  2. Dịch vụ Mailpit OTP nội bộ (`127.0.0.1:1025` SMTP / `127.0.0.1:8025` Web): `npx tsx scripts/dev-mailpit.ts`
  3. Dịch vụ Speech ASR Python (`127.0.0.1:8001`, Silero VAD 1-pass + `14` mô hình `PhoWhisper` WiSE-FT ghim SHA-256 + `SPEECH_VAD_OFF_FALLBACK=1`): `$env:SPEECH_MODEL='phowhisper-base-vi-5stage-v4'; $env:SPEECH_VAD_OFF_FALLBACK='1'; .\.venv\Scripts\python.exe -m uvicorn app:app --app-dir services/speech --host 127.0.0.1 --port 8001`
  4. Dịch vụ Trợ lý AI Người lớn Zero-PII (`127.0.0.1:8002`, Gemini Hybrid + `speakup-vi-10k-brain-v1` 6 đầu STE-FP16): `.\.venv\Scripts\python.exe -m uvicorn app:app --app-dir services/ai --host 127.0.0.1 --port 8002`
  5. Backend NestJS API (`127.0.0.1:4000`, `98` OpenAPI operations, `0` demo mode): `npm run dev:api`
  6. Node Queue Worker (`concurrency = 1`): `npm run dev:worker`
  7. Giao diện Web Production (`http://localhost:3000`, bao gồm `/`, `/hoc`, `/mua-chu`, `/phu-huynh`, `/quan-tri/thu-mau`, `/library`, `/voice-lab`, `/about`, `/workspace`): `npm run start:web`
- [ ] **Chạy kiểm tra tự động toàn bộ `19/19` cổng sẵn sàng ngay tại bàn bảo vệ (`< 10 giây`)**:
  ```powershell
  npx tsx scripts/defense-preflight.ts
  ```
- [ ] **Khởi động nóng mô hình (Warm-up Inference)**:
  - Gửi 1 lượt thử mẫu ngay trên `/voice-lab` trước giờ gọi tên để `faster-whisper` nạp ấm trọng số vào RAM (`warm: true`, độ trễ P50 `~432 ms`).
