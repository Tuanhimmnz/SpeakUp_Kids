# Kế Hoạch Tổng Thể Nước Rút Nộp Đồ Án, Mở Rộng Hoàn Thiện & Bảo Vệ Hội Đồng — SpeakUp Kids (V33 Master Plan)

- **Ngày cập nhật**: `28/11/2026` (`Asia/Ho_Chi_Minh`)
- **Phiên bản hệ thống**: **Checkpoint V33** (kế thừa đại tu sản phẩm thực tế 4D & Giáo trình 5 Bậc V30 + chuỗi nâng cấp GPU `RTX 3060` WiSE-FT 14 mô hình ASR, Não bộ 6 đầu `STE-FP16 QAT`, DSP `MPM/NSDF`, Truy vấn `O(1)`, cuốn Word `.docx` và bộ `15` Slides `.pptx` V31–V33)
- **Mục tiêu cốt lõi**: Đảm bảo sinh viên có đầy đủ **(1) Hệ thống phần mềm đa nền tảng Web + Mobile chạy thực tế mượt mà 100%**, **(2) Cuốn Thuyết minh Đồ án 6 Chương Word `.docx` & Bộ `15` Slides PowerPoint `.pptx` sẵn sàng nộp/trình chiếu**, **(3) Công cụ tự kiểm tra `1 lệnh` `17/17 PASS` trước giờ nộp/bảo vệ**, và **(4) Lộ trình mở rộng rõ ràng cho cả giai đoạn bảo vệ lẫn hướng phát triển sau tốt nghiệp**.

---

## 1. Kiến trúc & Giá trị Đóng góp Nổi bật của Đồ án (Điểm nhấn ăn điểm Hội đồng)

```mermaid
flowchart TB
  subgraph Client["1. Tầng Trải Nghiệm Đa Bề Mặt 4D (Web Next.js + Mobile Expo RN)"]
    ChildUI["Góc của Bé 4D: Quần đảo 5 Bậc, Phòng Khẩu hình + Gương soi cục bộ, 3 Game 4D VOICE_AI_LIVE (G1, G2, G3)"]
    ParentToggle["Nút Phụ huynh 1 chạm (ẩn mặc định khi bé nói): Điểm khích lệ 10/10 · 5/5 Sao + Gương giọng nói Mẫu -> Bé"]
    AdultWS["Master Admin CMS Tổng 360 (/workspace/admin) & Góc Gia đình (/workspace/guardian) Light + adult-dark"]
    VoiceLab["Phòng Thử Giọng 5 Bậc (/voice-lab) & Trung tâm Bảo vệ (/defense-demo)"]
  end

  subgraph CoreAPI["2. Tầng Nghiệp vụ 90 OpenAPI Operations & Hàng rào Quyền riêng tư (NestJS :4000)"]
    AuthRBAC["3 Vai trò Thực tế (PARENT, CONTENT_EDITOR, ADMIN 360) + OTP/TOTP 2FA + Fail-Closed Sandbox"]
    EpochFence["SELECT FOR UPDATE + dataEpoch + Truy vấn gộp O(1) an toàn kỷ nguyên + Tombstone Ledger"]
    EvalNFC["Căn chỉnh đa âm tiết Needleman-Wunsch (Unicode NFC giữ 6 thanh điệu, calibrated=false)"]
  end

  subgraph DataQueue["3. Tầng Lưu trữ & Điều phối Nội bộ (127.0.0.1)"]
    PG["PostgreSQL 17 (582 bài APPROVED phủ 5 Bậc + 10.000 mục VALIDATED + 6 Composite Indexes)"]
    RedisQ["Redis 7 + BullMQ Worker (concurrency=1, backpressure 429 QUEUE_BUSY / VOICE_TURN_BUSY)"]
    S3Priv["S3Proxy Riêng tư (Retention 30 ngày + CleanupTask HEAD 404)"]
  end

  subgraph LocalAI["4. Tầng AI Âm thanh & Ngôn ngữ Tách biệt Zero-PII"]
    SpeechASR["FastAPI Speech (:8001): Silero VAD 1-pass + 14 mô hình PhoWhisper WiSE-FT ghim SHA-256 (int8)"]
    AdultAI["FastAPI Hybrid AI (:8002): ChildDataFirewall -> Gemini Hybrid / Qwen ONNX / vi_10k_brain_v1 (6-Head STE-FP16)"]
  end

  Client --> CoreAPI
  CoreAPI --> DataQueue
  DataQueue --> SpeechASR
  CoreAPI --> SpeechASR
  CoreAPI --> AdultAI
```

### 5 Đóng góp Kỹ thuật & Học thuật Cốt lõi để Nhấn mạnh khi Nộp bài:
1. **Khắc phục căn bản hiện tượng lặp đuôi câu ngắn & suy giảm âm học micro trình duyệt tiếng Việt (`services/speech`, `scripts/speech_training`)**:
   - Phát hiện các mô hình `PhoWhisper` gốc mất token đóng dấu thời gian `<|t_end|>` sau khi cắt khoảng lặng bằng `Silero VAD` (gây lặp `"ofin. ofin."`, đội `CER` lên `1.73`).
   - Thiết kế **`TimestampPreservingWhisperCollator`** kết hợp tăng cường âm học **`PyAV libopus` (`WebM/Opus` `28/40 kbps`)**, đường ống **Silero VAD 1 lượt bất đối xứng (`360ms/260ms`)** và nội suy không gian trọng số **WiSE-FT** xuyên 2 họ mô hình trên GPU `RTX 3060` (`14` cấu hình ghim `SHA-256`, `0` rò rỉ văn bản trên `745` câu đánh giá cấm, `lmHeadMaxAbsDiff = 0.0`): **`phowhisper-base-vi-5stage-v4`** ($\alpha^*=0.35$, chạy trực tiếp trên `:8001`) đạt **`90/116` (`77.59%`, `CER = 0.1049`)** `clean dev`, **`90/116` (`77.59%`, `CER = 0.1246`)** `Opus` mic, **`40/77` (`51.95%`, `CER = 0.2186`)** `holdout` mù, **`211/378` (`55.82%`, `CER = 0.1056`, Bậc 5 `0.0371`)** trên 5 Bậc, `8/8` bác bỏ nhiễu & `7/7` cặp âm (`P50 = 432 ms`); còn **`phowhisper-small-vi-5stage-v3`** ($\alpha^*=0.50$) lập đỉnh **`97/116` (`83.62%`, `CER = 0.0689`)** `clean dev`, **`92/116` (`79.31%`, `CER = 0.0872`)** `Opus` mic, **`46/77` (`59.74%`, `CER = 0.1732`)** `holdout` mù và **`248/378` (`65.61%`, `CER = 0.1111`)** trên 5 Bậc (`8/8` nhiễu, `6/7` cặp âm).
2. **Thiết kế Hai Bề mặt Sư phạm An toàn Tâm lý Trẻ em (Web & Mobile đồng nhất)**:
   - Khi bé đang luyện nói: ẩn 100% kết quả chấm chi tiết để bé không bị phân tâm hay áp lực; mọi lượt hợp lệ đều nhận lời khích lệ ấm áp, không đồng hồ đếm giây, không ký hiệu `%`.
   - Khi phụ huynh giám sát chủ động bấm nút kiểm tra (`1` chạm ở chế độ đồng hành người lớn): hiển thị ngay **dải 5 sao vàng + điểm khích lệ thang 10 (`10/10 điểm · 5/5 Sao`)** cho bé xem cùng, kèm transcript NFC đã lọc an toàn, gợi ý chỉnh khẩu hình âm vị tiếng Việt và trình phát nghe lại bản thu.
3. **Kiến trúc Quyền riêng tư Theo Thiết kế (`Privacy by Design`) Tuân thủ 6 Đạo luật Việt Nam (`2025–2026`)**:
   - Khóa bi quan `SELECT ... FOR UPDATE` + hàng rào `dataEpoch` chặn tuyệt đối mọi upload/worker đến muộn sau mili-giây thu hồi đồng ý; đồng thuận 2 tầng cho trẻ `7–8` tuổi; đối chiếu **Tombstone Ledger** chống hồi sinh dữ liệu đã xóa sau `pg_restore`.
4. **Giáo trình 5 Bậc (`582` Bài `APPROVED`), Kho `10.000` Học liệu & Thác AI Người lớn 3 Tầng Zero-PII (`services/ai`)**:
   - Bộ phân tích âm tiết tiếng Việt (`23` phụ âm đầu ngữ âm / `27` chữ ghép âm đầu chính tả, `6` thanh điệu, các cặp tối thiểu `l/n`, `tr/ch`, `s/x`, `r/d/gi`, `hỏi/ngã`), `378` WAV `16 kHz` 5 Bậc + `159` WAV `CC0-1.0`, `504` tranh SVG hình học không chứa chữ, não bộ cục bộ 6 đầu **`speakup-vi-10k-brain-v1` (V33.2 STE-FP16 QAT, `7.511.497` bytes = `7.16 MiB < 8 MiB`, `revision = 1bbeee2ff4af09da44539cd3966700e6a9bdb78c`, `100.0%` trên cả 6 đầu truy vấn/ý định [`queryTestAcc = 1.0000`], tổng hợp `intent = 100.0%`, `tone = 99.21%`, `pair = 99.13%`, `stage = 98.59%`, `topic = 98.38%`, `unit = 97.01%`, `testEce = 0.0236–0.0809`, `unit itemTestAcc = 89.25%`, độ trễ `0.64 ms/truy vấn`)** và tầng Gemini Hybrid có tường lửa chặn cứng 100% dữ liệu trẻ em (`childZeroCloudTransfer = true`).
5. **Kiểm chứng Thực nghiệm Đa tầng Nghiêm ngặt**:
   - `19/19` cổng `verify-checkpoint.mjs`, `10/10` cổng Chrome Layout (`--strict`, `85` mặt cắt), **`17/17` cổng `defense-preflight.ts`**, **`90` OpenAPI operations** tự sinh từ Zod, bản đóng quyển Word `docs/thesis-report/Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx`, bộ `15` Slides `docs/thesis-report/Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx` và phân tách minh bạch 4 lớp bằng chứng (`E-1`..`E-4`).

---

## 2. Lịch Trình Chi Tiết Đếm Ngược Đến Hạn Nộp Đồ Án & Ngày Bảo Vệ

| Mốc thời gian | Trọng tâm công việc | Đầu ra cụ thể (Deliverables) | Lệnh / Công cụ kiểm tra |
|---|---|---|---|
| **Giai đoạn 1 (`T-10` đến `T-5 ngày`)** — *Chốt số liệu & Hoàn thiện Bản thảo Thuyết minh* | Rà soát toàn bộ Chương 1 → Chương 6 của cuốn Đồ án theo khung chuẩn; chèn các sơ đồ kiến trúc, bảng benchmark V10–V33, ma trận pháp lý 6 đạo luật VN và ảnh chụp giao diện thực tế (`1440×900` & `390×844`). | Bản thảo hoàn chỉnh cuốn Thuyết minh Đồ án (`.docx` / `.pdf`) + Phụ lục Đặc tả `SpeakUp_Kids_Proposal_v2.docx`. | Đối chiếu số liệu với [thesis-report-chapters-guide.md](../defense/thesis-report-chapters-guide.md) và [benchmark-report.md](../ai/benchmark-report.md). |
| **Giai đoạn 2 (`T-4` đến `T-2 ngày`)** — *Đóng gói Mã nguồn, Slide & Video Dự phòng* | Xuất bản bộ **15 slides** Widescreen `16:9` (`.pptx`); quay 1 video không cắt ghép (`6–7 phút`) chạy thật 8 bước làm phương án dự phòng **B2**; kiểm tra gói mã nguồn sạch bí mật trước khi nén nộp Khoa. | 1. Bộ 15 Slides thuyết trình (`Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx`).<br>2. Video demo dự phòng B2.<br>3. Gói mã nguồn sạch `.zip` (không chứa `.env`, `.local`, `.cache`, `node_modules`). | `node scripts/verify-checkpoint.mjs`<br>`npm run check:prepush` (`0` finding) |
| **Giai đoạn 3 (`T-1 ngày` — Hạn nộp & Tổng duyệt)** — *Nộp Hồ sơ & Diễn tập Bấm giờ* | Nộp cuốn thuyết minh + mã nguồn lên hệ thống của Trường/Khoa; diễn tập thuyết trình khớp đồng hồ (`12–14 phút` slide + `6 phút` live demo); ôn kỹ **16 câu hỏi phản biện** của Hội đồng. | Xác nhận nộp bài thành công; kịch bản nói trôi chảy dưới 20 phút tổng cộng; thiết bị Android (hoặc trình duyệt 2 cửa sổ Phụ huynh / Quản trị) sẵn sàng. | `npx tsx scripts/defense-preflight.ts`<br>Ôn tập [defense-qa.md](../defense/defense-qa.md) |
| **Giai đoạn 4 (`T-15 phút` Ngày Bảo vệ)** — *Khởi động Ấm & Trình diễn Hội đồng* | Khởi chạy cụm dịch vụ local theo đúng thứ tự; chạy preflight xác nhận `warm: true` trên `:8001` & `READY` trên `:8002`; mở sẵn `/`, `/voice-lab`, `/defense-demo`, `/workspace/guardian` và `/workspace/admin`. | Toàn bộ dịch vụ `200 OK`, mô hình ASR đã nạp vào RAM, sẵn sàng thu micro trực tiếp 3 Game 4D trước Hội đồng. | `npx tsx scripts/defense-preflight.ts` (`17/17 PASS`) |

---

## 3. Kế Hoạch Mở Rộng Kỹ Thuật Đã Thực Thi Xuyên Suốt V29 → V33 (Sẵn sàng Ngay cho Buổi Bảo vệ)

Để hệ thống đạt độ chín cao nhất khi nộp bài, chuỗi nâng cấp V29–V33 hoàn thiện đồng bộ trên nền hợp đồng **`90` OpenAPI operations** và `0` thay đổi trên các tệp khóa:

1. **Chuẩn hóa Hợp đồng Chấm điểm Khích lệ & Căn chỉnh Đa âm tiết Needleman–Wunsch (`@speakup/contracts`)**:
   - Đưa thuật toán chấm điểm khích lệ thang 10 / 5 sao (`computeEncouragingAiScore`), bộ làm sạch văn bản (`sanitizeObservedTranscriptForCompanion`) và căn chỉnh câu 5 Bậc (`analyzeVietnameseUtteranceAlignment`) dùng chung cho cả Web lẫn Mobile (`0` `%`, `0` từ cấm trên mọi nhánh đầu vào).
2. **Đồng bộ Toàn diện Ứng dụng Di động (`apps/mobile` — `50/50` bài kiểm thử `PASS`)**:
   - Giữ nguyên tuyệt đối luồng `?view=child` và cơ chế xóa tệp âm thanh tạm ngay lập tức (`R-11`, khóa tuần tự `voiceTurnSeqRef`); đồng bộ cả 3 Game 4D `G1/G2/G3` ở chế độ `VOICE_AI_LIVE`, bộ lọc 5 Bậc và nút ẩn mặc định `mobile-toggle-ai-grade` hiển thị điểm khích lệ `10/10 điểm · 5/5 Sao`.
3. **Nâng cấp Trung tâm Điều hành Bảo vệ `/defense-demo`, Phòng Thử Giọng `/voice-lab` & Master Admin CMS 360° (`apps/web`, `apps/api`)**:
   - `/defense-demo` đo trực tiếp trạng thái thời gian thực của cả **API (`:4000/v1/health`)** lẫn **Speech ASR (`:4000/voice-lab/ready` -> `phowhisper-base-vi-5stage-v4` đang ấm)**, `/voice-lab` bao phủ 14 mẫu chuẩn 5 Bậc, và `/workspace/admin` tối ưu truy vấn gộp `O(1)` an toàn kỷ nguyên `dataEpoch` trên cả chủ đề Sáng và `adult-dark`.
4. **Công cụ Kiểm tra Sẵn sàng 17 Cổng Trước Giờ Nộp & Bảo vệ (`scripts/defense-preflight.ts`)**:
   - Kiểm tra tự động **17 hạng mục cốt lõi (`PF-01..PF-17`)** gồm tài liệu gốc, Đề cương DOCX v2, `159` WAV `CC0` + `378` WAV `16 kHz` + `16` PNG 4D, SHA-256 của **14 mô hình ASR** (`base-vi-5stage-v4`, `small-vi-5stage-v3`, `base-vi-5stage-v3`, `base-vi-short-v2`) & `vi_10k_brain_v1.npz` STE-FP16, `90` OpenAPI ops, `check:vnlaw`, `check:prepush`, cuốn Word `.docx` 6 chương, bộ `15` Slides `.pptx` và toàn bộ các cổng HTTP live trong một lệnh duy nhất.

---

## 4. Quy Trình Đóng Gói Mã Nguồn Sạch Khi Nộp Bài Cho Khoa / Hội Đồng

Khi tạo tệp nén mã nguồn (`.zip`) đính kèm hồ sơ nộp Đồ án Tốt nghiệp, thực hiện đúng 3 bước sau:

```powershell
# Bước 1: Mở PowerShell tại thư mục gốc của dự án (<repo-root>), xuất lại DOCX v2 (nếu vừa giải nén sạch) và chạy 19 cổng kiểm chứng + an toàn bí mật
Set-Location "<repo-root>"
.\.venv\Scripts\python.exe scripts/export_proposal_docx.py
node scripts/verify-checkpoint.mjs
npm run check:prepush

# Bước 2: Kiểm tra danh sách tệp hợp lệ của Git (hoặc chạy preflight ngoại tuyến --offline trên bản nén)
# (Tự động loại bỏ 100% .env, node_modules, .venv, .local, .cache, .next)
npx tsx scripts/defense-preflight.ts --offline
git status --short
```

> [!CAUTION]
> **Không bao giờ nén trực tiếp toàn bộ thư mục gốc bằng chuột phải -> Send to Compressed folder** khi bên trong còn chứa `.env` (có khóa API cá nhân), `.local/portable` (chứa dữ liệu DB cục bộ), `.venv` hoặc `.cache` (hàng GB trọng số mô hình). Chỉ đóng gói các tệp mã nguồn, tài liệu `docs/`, `scripts/` và tạo tác kiểm chứng hợp lệ đã vượt qua `npm run check:prepush` (`0` finding).

---

## 5. Lộ Trình Phát Triển Mở Rộng Sau Khi Nộp Đồ Án (Hướng Phát triển Tương lai — Chương 6 Thuyết minh)

Phần này dùng trực tiếp cho mục **"Hướng phát triển của đề tài"** ở cuối cuốn Đồ án và Slide 15:

1. **Hợp tác thu thập & hiệu chuẩn Bộ dữ liệu Giọng trẻ em Tiếng Việt có Thẩm định Đạo đức (`G5-01`, `G5-03` — `R-14`)**:
   - Phối hợp với trường mầm non/tiểu học và chuyên gia âm ngữ dưới sự đồng ý bằng văn bản của phụ huynh theo Điều 24 Luật BVDLCN `91/2025/QH15` để xây dựng tập đánh giá phân tầng theo độ tuổi (`4–6`, `7–8`) và phương ngữ Bắc – Trung – Nam, từ đó hiệu chuẩn xác suất (`Platt scaling` / `isotonic calibration`) trước khi mở cờ `calibrated = true`.
2. **Tối ưu Hóa Hạ tầng Sản xuất & Bảo mật Chuỗi Cung ứng (Nhánh hậu nghiệm thu)**:
   - Nâng cấp bản vá `next` / `eslint-config-next` trên nhánh riêng, bổ sung chỉ mục tổ hợp (`Composite Indexes`) trong `schema.prisma` cho truy vấn hàng triệu lượt luyện, và biên dịch sẵn `dist/main.js` kết hợp mã hóa sao lưu đám mây bằng KMS.
3. **Mở rộng Hệ sinh thái Trò chơi Ngữ âm & Cài đặt Thực địa iOS**:
   - Bổ sung thêm các trò chơi tương tác hơi thở / nhịp điệu thanh điệu tiếng Việt (6 thanh) không lưu âm thanh thô, và ký phát hành nội bộ TestFlight cho thiết bị iPad/iPhone của chuyên viên đồng hành.
