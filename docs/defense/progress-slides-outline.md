# Đề Cương 7 Trang Trình Chiếu Kiểm Tra Tiến Độ `50–60%` (Kỳ `11–15/01/2027`)

- **Đề tài**: Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ (**SpeakUp Kids** `v3.3.0`)
- **Sinh viên thực hiện**: Dương Trọng Tuấn — MSV `1771020715` — Lớp `CNTT 17-08` — Khoa CNTT, Trường Đại học Đại Nam
- **Giảng viên hướng dẫn**: ThS. Lê Tuấn Anh
- **Khung trình bày**: **`7` trang chiếu (`16:9`) trong `8 phút`** + **`7 phút` trình diễn trực tiếp** trên hệ thống thật (`http://localhost:3100` & dự phòng `https://speakup.160-250-133-168.sslip.io`)

---

## Tổng Quan Phân Bổ Thời Lượng (`15 Phút` Trọn Gói)

| Phần | Trang chiếu / Hoạt động | Thời lượng | Trọng tâm thông điệp |
|---|---|---|---|
| **Phần 1: Báo cáo trên slide** | Slide 1 → Slide 7 | `08 phút` | Bài toán & hai ưu tiên của GVHD → Công trình liên quan & đối sánh trực diện → Kiến trúc 4 tầng & Giáo trình 5 Bậc → Lõi chấm âm vị Bắc Bộ & theo dõi `l/n` phi bệnh lý → Thực nghiệm độ bền mô phỏng `val_eval` → 10 cổng kiểm định → Ranh giới `NOT_VERIFIED` & kế hoạch tới `22/02/2027`. |
| **Phần 2: Trình diễn trực tiếp** | Demo 5 chặng khép kín ([progress-check-2027-01.md](progress-check-2027-01.md)) | `07 phút` | Thu giọng thật trên `/voice-lab` & `/hoc` (`~30 ms`), chơi `/mua-chu` 60 FPS, xem theo dõi `l/n` trên `/phu-huynh` (`0` `%`, phiếu tuần A4) và hàng rào đồng thuận `dataEpoch`. |

---

## Chi Tiết Nội Dung Từng Trang Chiếu (`Slide 1` – `Slide 7`)

### Slide 1 — Thông Tin Đề Tài, Định Hướng Trọng Tâm & Bức Tranh Tiến Độ (`01 phút`)

- **Nội dung hiển thị trên slide**:
  - Tên đề tài đăng ký, thông tin sinh viên (`Dương Trọng Tuấn — 1771020715 — CNTT 17-08`) và Giảng viên hướng dẫn (`ThS. Lê Tuấn Anh`).
  - **Hai trọng tâm học thuật – thực tiễn**:
    1. Phát hiện và theo dõi tiến bộ các nhóm lỗi phát âm phổ biến ở trẻ 4–8 tuổi miền Bắc (`l/n`, `s/x`, `tr/ch`, `r/d/gi`, `hỏi/ngã`, âm cuối `-n/-ng`, `-t/-c`, `-m/-p`) theo hướng **rèn chuẩn chính tả học đường phi bệnh lý**.
    2. Kế thừa có chọn lọc các công trình xử lý tiếng nói tiếng Việt và âm ngữ học trẻ em, vận hành hoàn toàn nội bộ (`127.0.0.1`) tuân thủ Luật Bảo vệ dữ liệu cá nhân `91/2025/QH15`.
  - **Thanh tiến độ đối chiếu mốc Khoa CNTT (`11–15/01/2027`, yêu cầu `50–60%`)**: Đã hoàn tất vận hành đầu-cuối kiến trúc 4 tầng, mô hình chấm âm vị ONNX `int8`, kho `2.606` bài 5 Bậc và bản thảo 6 chương; giai đoạn tới `22/02/2027` tập trung hoàn thiện chiều sâu học thuật (không dàn trải thêm tính năng).

### Slide 2 — Khảo Sát Công Trình Đi Trước & Bảng Đối Sánh Trực Diện (`01 phút 15 giây`)

- **Nội dung hiển thị trên slide**:
  - **Ba trụ cột nghiên cứu đi trước (`13` nguồn xác thực)**:
    - *Phát hiện phát âm sai tiếng Việt*: Kỳ thi **VLSP 2023 VMD** (tập giọng trẻ 5–7 tuổi của SoICT–HUST & Hội Tâm lý – Giáo dục học Việt Nam + tập người lớn 6 thanh), **Huu et al. (Interspeech 2023)**, **LingWav2Vec2 (Nguyen & Tran, Interspeech 2024)** (`F1 = 50,28% / 59,68%` → lý giải vì sao cần vùng an toàn `UNCLEAR` cho phụ huynh nghe lại).
    - *Chuẩn lĩnh hội âm vị trẻ Bắc Bộ*: **Ben Phạm & Sharynne McLeod (2016, 2019)** (`N = 195` trẻ miền Bắc) và **McLeod et al. (2023)** với cặp chỉ số **`PCC-S`** (chuẩn chính tả trường học) vs **`PCC-D`** (chấp nhận phương ngữ cộng đồng).
    - *Thích nghi giọng trẻ ít tài nguyên*: Chuẩn hóa thanh đạo **VTLN (Lee & Rose, 1998)**, chuẩn hóa $F_0$ (**Yeung et al., ICASSP 2021**) và **LPC Augment (Johnson et al., ICASSP 2022)**.
  - **Bảng đối sánh tóm tắt 4 công cụ thực tế**:
    - **Speech Blubs / Duolingo ABC / Khan Academy Kids**: Chưa hỗ trợ tiếng Việt và hệ 6 thanh điệu; xử lý đám mây hoặc chỉ tương tác chạm.
    - **VietSLP / VSA** (TS. Giang T. Pham & TS. Ben Phạm): Bộ công cụ đánh giá lâm sàng chuẩn hóa cho chuyên viên thực hiện thủ công, không phải phần mềm tự luyện tương tác hằng ngày tại nhà.
    - **SpeakUp Kids**: Chấm âm vị + 6 thanh Bắc Bộ nội bộ `< 50 ms`, Giáo trình 5 Bậc `2.606` bài + Leitner 5 hộp, đồng hành gia đình phi lâm sàng (`0` `%`).

### Slide 3 — Kiến Trúc Hệ Thống 4 Tầng & Kho Giáo Trình 5 Bậc Đã Vận Hành (`01 phút 15 giây`)

- **Nội dung hiển thị trên slide**:
  - Sơ đồ kiến trúc 4 tầng chạy thật:
    1. **Hợp đồng dùng chung (`@speakup/contracts`)**: TypeScript + Zod, chuẩn hóa âm tiết `NFC`, đặc tả `OpenAPI 3.0.3` (`87` đường dẫn / `98` thao tác, `0` đường dẫn giả lập).
    2. **Giao diện đa nền tảng**: Web Next.js `16.5.1` (`13` tuyến trang trên `:3100` & HTTPS VPS, `0px` tràn ngang tới `360×740` zoom `200%`) + Di động Expo SDK `57` (`apps/mobile`).
    3. **Dịch vụ nghiệp vụ & Bảo vệ quyền riêng tư (`apps/api :4000`)**: NestJS 11, PostgreSQL 17 (`27` bảng), Redis 7 / BullMQ, S3Proxy nội bộ; khóa dòng `SELECT ... FOR UPDATE` + kỷ nguyên `dataEpoch`, cookie `HttpOnly` (`0` khóa Web Storage), sổ cái xóa JSONL sau khôi phục sao lưu.
    4. **Dịch vụ xử lý tiếng nói nội bộ (`services/speech :8001`)**: FastAPI + `onnxruntime` CPU `int8` (`wav2vec2-vi-north-pron-v2`) + nhánh dự phòng `PhoWhisper CTranslate2 int8`.
  - **Kho Giáo trình Ngữ âm 5 Bậc (Tháp Van Riper & Bowen)**: **`2.606 / 2.606` bài `APPROVED`** (`297` Bậc 1 · `598` Bậc 2 · `841` Bậc 3 · `568` Bậc 4 · `302` Bậc 5), `3.227` tệp WAV `16 kHz`, `504` tranh SVG cơ sở không chữ.

### Slide 4 — Lõi Chấm Âm Vị Bắc Bộ `wav2vec2-vi-north-pron-v2` & Theo Dõi Cặp `l/n` (`01 phút 30 giây`)

- **Nội dung hiển thị trên slide**:
  - **Cấu trúc đường ống thu – chấm âm vị trực tiếp**:
    - Trình duyệt thu `16 kHz PCM WAV` qua bộ lọc `17-tap Sinc FIR` (bảo toàn thêm `+5,671 dB` dải cao `4,0–7,6 kHz` cho âm xát `s/x`, `tr/ch` và âm cuối so với `Opus 32 kbps`).
    - Đầu CTC `48` âm vị Bắc Bộ (tách 10 âm cuối không bật hơi) + đầu `NorthernToneHead` 6 thanh + quỹ đạo `1D-Viterbi F0` + điểm đối thủ **`Forced-Alignment GOP + DSP-Fused Competitor LLR`**.
  - **Kết quả trên tập kiểm thử đóng băng mù (`test.jsonl` `804` câu & `test_eval.jsonl` `126` ca)**:
    - `PER = 9,95%`, `Tone Acc = 91,25%`; phát hiện lỗi phát âm đạt **`F1 = 89,86%`** (vượt `PhoWhisper` `+19,05` điểm phần trăm, thắng kiểm định cặp McNemar `35 : 2`), tỷ lệ khen nhầm **`falsePraiseRate = 1,59%`** (`1/63` ca), độ trễ trung vị **`P50 = 29,87 ms`**.
  - **Luồng sư phạm rèn cặp `l/n` trên `/hoc` và `/phu-huynh`**:
    - Trẻ nhìn gương khẩu hình RAM + mặt cắt lưỡi, nhận phản hồi màu 3 phần âm tiết (`0` `%`); thẻ từ chưa tròn tự động vào vòng củng cố cuối buổi và hộp Leitner.
    - Phụ huynh nghe đối chiếu chậm `0,8×`, xem thẻ theo dõi tuần `L/N` và phiếu in A4 diễn đạt theo khung **`PCC-S`/`PCC-D`** (rèn chuẩn chính tả học đường, tôn trọng phương ngữ gia đình, không gán nhãn rối loạn).

### Slide 5 — Thực Nghiệm Độ Bền Mô Phỏng Cao Độ & Formant Trên Tập Xác Thực `val_eval` (`01 phút 15 giây`)

- **Nội dung hiển thị trên slide**:
  - **Mục tiêu khoa học**: Đánh giá độ nhạy của bộ chấm trước đặc trưng đường thanh đạo ngắn (formant cao) và tần số cơ bản $F_0$ cao khi chưa thu thập giọng trẻ thực địa.
  - **Thiết kế thực nghiệm nghiêm ngặt**:
    - Chạy hoàn toàn trên **`.local/data/manifests/val_eval.jsonl` (`N = 94`, `108` âm tiết; mốc gốc `F1 = 86,87%`, `Tone Acc = 90,74%`, `0/94` lệch phán quyết giữa `v3.0.0` và `v3.1.0`)** — **tuyệt đối không chạm tập `test.jsonl` / `test_eval.jsonl`** ([child-robustness-v31.md](../ai/experiments/child-robustness-v31.md)).
    - Cải tiến tiền xử lý an toàn (`MAX_F0_HZ = 620 Hz` + chuẩn hóa bao hình formant cepstral 2 chiều): cặp **`l/n` giữ vững `F1 = 96,30%` với `0,00%` khen nhầm** trên mọi biến thể formant/trục tần số (`86,67%` ở `+6` nửa cung); biến thể `formant_x1.20` tăng **`+1,49` điểm phần trăm** (`78,85%`) và `freq_axis_x1.20` tăng **`+1,94` điểm phần trăm** (`79,61%`; trên `adult_clean` `N = 54` tăng **`+2,00 pp` lên `86,21%`**), tỷ lệ khen nhầm luôn **`<= 12,77% < 15%`**.
  - **Tuyên bố minh bạch bắt buộc**: Đóng nhãn rõ **DỮ LIỆU MÔ PHỎNG TRÊN TẬP XÁC THỰC NGƯỜI LỚN (`childConsentFieldDataUsed = false`)** — không đồng nhất với dữ liệu giọng trẻ thực địa.

### Slide 6 — Mười Cổng Kiểm Định Tự Động & Chuyển Sang Demo Trực Tiếp `7 Phút` (`00 phút 45 giây`)

- **Nội dung hiển thị trên slide**:
  - Bảng trạng thái **`10/10` cổng kiểm định xanh (`EXIT = 0`)**: TypeScript Monorepo & Mobile, Unit/Integration Tests (**`454` Monorepo + `147` Mobile + `176` Speech Python + `50/51` Script Python**), Kiểm toán pháp lý Việt Nam (`10 GREEN_PASS`), Kiểm toán học liệu (`2.606/2.606`), Toàn vẹn tài liệu (`validate:docs`), `defense-preflight` (`14/14`) và `prepush-check` (`0` cảnh báo) cùng bộ E2E Playwright Chromium & WebKit Retina `390×844 @ 3x` (`Flow 1..7`, kiểm chứng `9` phông tĩnh `.woff2` tiếng Việt và kích hoạt micro đồng bộ mọi vai trò) phủ `13/13` tuyến trang và bộ `360` mẫu giọng chuẩn 10 nhóm âm Bắc Bộ (`SNR = 36,86 dB`).
  - Sơ đồ 5 chặng demo trực tiếp `7 phút` ngay sau slide: `/voice-lab` (`l/n`, âm cuối) → `/hoc` (`F5` cookie `HttpOnly`, gương RAM, `0,8×`, Leitner) → `/mua-chu` (60 FPS) → `/phu-huynh` (`0` `%`, phiếu tuần A4, `dataEpoch`) → `/workspace/specialist` & `/quan-tri/thu-mau`.

### Slide 7 — Ranh Giới Trung Thực (`NOT_VERIFIED`), Kế Hoạch Tới `22/02/2027` & Xin Ý Kiến GVHD (`01 phút`)

- **Nội dung hiển thị trên slide**:
  - **Ranh giới trung thực công bố rõ**:
    - `G5-01 = NOT_VERIFIED`: Chưa thu âm trẻ em thực địa (`childConsentFieldDataUsed = false`); đã chuẩn bị sẵn thư xin quyền nghiên cứu tập `VLSP 2023 VMD` (gửi BTC VLSP / SoICT–HUST) và đề cương phối hợp trường mầm non qua `/quan-tri/thu-mau`.
    - `G5-03 = NOT_VERIFIED`: Chưa đánh giá độc lập cùng chuyên viên âm ngữ bên ngoài.
    - `R-11 = PARTIAL`: Kiểm chứng trên trình duyệt di động & kiểm thử đơn vị Expo, chưa đo diện rộng trên thiết bị điện thoại vật lý.
  - **Lộ trình hoàn thiện tới hạn nộp `22/02/2027`**: Tiếp thu góp ý đợt kiểm tra tiến độ → hiệu đính sâu Chương 1, 2, 5 → rà soát 10 cổng & E2E → kết xuất quyển `.docx` và slide bảo vệ `.pptx` nộp Khoa đúng hạn.
  - **Ba câu hỏi xin ý kiến Hội đồng kiểm tra tiến độ & Giảng viên hướng dẫn**: (1) Trọng tâm kịch bản demo 7 phút; (2) Cách trình bày khung `PCC-S`/`PCC-D` cho phương ngữ `l/n` Bắc Bộ; (3) Mức chi tiết bảng thực nghiệm mô phỏng độ bền ở Chương 5.
