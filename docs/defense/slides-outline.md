# Đề Cương Chi Tiết 15 Trang Trình Chiếu Bảo Vệ Đồ Án Tốt Nghiệp — SpeakUp Kids (`v3.2.0`)

- **Tên đề tài đăng ký chính thức**: *"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ"* (Hệ thống phần mềm: **SpeakUp Kids `v3.2.0`**)
- **Sinh viên thực hiện**: **Dương Trọng Tuấn** — MSV: `1771020715` — Lớp: `CNTT 17-08` — Khoa Công nghệ thông tin, Trường Đại học Đại Nam
- **Giảng viên hướng dẫn**: **ThS. Lê Tuấn Anh**
- **Địa chỉ triển khai trực tuyến (HTTPS)**: https://speakup.160-250-133-168.sslip.io (cụm cục bộ một lệnh trên `http://localhost:3100`)

Tài liệu này quy định cấu trúc **15 trang trình chiếu chuẩn hóa (tỷ lệ màn hình rộng `16:9`)** cho buổi bảo vệ Đồ án Tốt nghiệp (thời lượng trình bày lý thuyết và thực nghiệm: **12–14 phút**, kết hợp **6–7 phút** trình diễn trực tiếp trên hệ thống thật theo [demo-runbook.md](demo-runbook.md)), đồng bộ trực tiếp với bộ 6 chương thuyết minh ([00-TIEN-DO-THUC-HIEN-DU-AN.md](../thesis-report/00-TIEN-DO-THUC-HIEN-DU-AN.md) đến [CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md](../thesis-report/CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md)) và tệp trình chiếu `docs/thesis-report/Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx`.

Mọi con số kỹ thuật và khẳng định học thuật trên trang chiếu đều đối chiếu với [Đề cương triển khai phiên bản 2](../proposal/SpeakUp_Kids_Proposal_v2.md), [Thiết kế hệ thống](../architecture/system-design.md), [Báo cáo đánh giá `eval-final`](../ai/eval-final.md), [Danh bạ mô hình `registry.json`](../../models/registry.json), [Báo cáo kiểm toán học liệu `content-audit.json`](../data/content-audit.json) và [Ma trận giới hạn](limitations-matrix.md).

---

## 1. Tổng Quan Cấu Trúc 15 Trang Trình Chiếu

| Trang | Tiêu đề trang chiếu | Thời lượng | Trọng tâm cốt lõi |
|---|---|---:|---|
| **Trang 1** | Trang bìa đồ án, mục tiêu đề tài & định vị đạo đức phi lâm sàng | 0:45 | SV Dương Trọng Tuấn (`1771020715`), công cụ giáo dục phi lâm sàng, `0` ký hiệu `%`, `childConsentFieldDataUsed = false` |
| **Trang 2** | Bài toán luyện nói tại gia đình & kiến trúc sư phạm hai bề mặt | 0:55 | Tách bạch giao diện trẻ (`/hoc`, gương khẩu hình cục bộ, 5 hộp Leitner) và không gian người lớn (`/phu-huynh`) |
| **Trang 3** | Giáo trình Ngữ âm Tiếng Việt 5 Bậc (`2.606` bài `APPROVED`) & 10 nhóm âm vị | 1:00 | Phân bổ `297 / 598 / 841 / 568 / 302`, `3.227` tệp WAV `16 kHz`, `504` tranh SVG cơ sở (`588` tổng SVG), `320` bài Bắc – Nam |
| **Trang 4** | Kiến trúc hệ thống 4 tầng, `13` tuyến Web, `98` thao tác OpenAPI & `27` mô hình Prisma | 1:00 | Next.js `:3100` + Expo RN ↔ NestJS `:4000` (`87` đường dẫn / `98` thao tác) ↔ PostgreSQL/Redis/S3 ↔ Speech `:8001` |
| **Trang 5** | Phân quyền 7 vai trò RBAC, khóa bi quan `FOR UPDATE`, `dataEpoch` & 6 đạo luật Việt Nam | 1:00 | Thu hồi đồng ý tức thời, khôi phục phiên `F5` qua cookie `HttpOnly` (`0` khóa Web Storage), `10/10` tiêu chí pháp lý |
| **Trang 6** | Mô hình chấm âm vị Bắc Bộ `wav2vec2-vi-north-pron-v2` ONNX đối sánh `PhoWhisper` | 1:10 | CTC `48` âm vị + `NorthernToneHead` + `1D-Viterbi F0` + `Child-VTLN` + `GOP/LLR`: `F1 = 89,86%` vs `70,81%`, McNemar `35 : 2` |
| **Trang 7** | Tối ưu độ trễ suy luận CPU `int8` (`29,87 ms` / `46,43 ms`) & tiền xử lý micro thực tế | 1:05 | Suy luận phi khóa `0` phụ thuộc `torch`, lô CTC `3,4×–3,9×`, `Zero-PyAV` `0,341 ms`, `falsePraiseRate = 1,59%` |
| **Trang 8** | Thu âm trình duyệt `16 kHz PCM FIR` & 5 trò chơi tương tác giọng nói trên Canvas 2D | 1:05 | Lọc `17-tap Sinc` (`+5,671 dB` dải cao), cao độ `MPM 85–520 Hz`, `/mua-chu` · `/non-la-jump` · `G1..G3`, trần `<= 20` phút/ngày |
| **Trang 9** | Góc Phụ huynh `/phu-huynh` định tính (`0` `%`), gợi ý `O(E + S)` & phiếu in A4 không PII | 0:55 | Nhịp đồng hành 7 ngày `Asia/Ho_Chi_Minh`, thẻ 5 phút tối nay (`16 kHz` + `0,8×`), duyệt lượt `UNCLEAR`, phiếu tuần A4 |
| **Trang 10** | Bảng quản trị `/workspace/admin`, bàn biên tập học liệu & phòng thu mẫu `/quan-tri/thu-mau` | 1:00 | Truy vấn gộp `O(1)` theo `dataEpoch`, phát âm thanh `no-store` ghi `AuditEvent`, kiểm chất lượng `VoiceSample` & xuất `60/20/20` |
| **Trang 11** | Ứng dụng di động đa nền tảng (`apps/mobile` · `147/147` kiểm thử) & quy trình iOS từ Windows | 0:55 | Expo SDK 57, kiểu tĩnh TS 5.9 & 6.0, vùng chạm `>= 48dp` (nút thu `64dp`), trần thu `14s`, xóa tệp tạm `finally`, bundle Hermes |
| **Trang 12** | Lưu trữ hạn định 30 ngày (`HEAD 404`) & sổ cái xóa JSONL chống hồi sinh sau `pg_restore` | 0:50 | Khóa tư vấn `4902`, hàng rào chặn đọc quá hạn 30 ngày ngay lúc truy vấn, `reconcileTombstoneLedgerEntries` trên tệp JSONL |
| **Trang 13** | Hệ thống 10 cổng kiểm định tự động, một lệnh dựng máy & triển khai HTTPS VPS | 0:55 | `444` test Monorepo, `147` Mobile, `176` Speech Python, `50/51` Script Python, `14/14` (`19/19`) preflight, E2E `13/13` tuyến |
| **Trang 14** | Trình diễn trực tiếp 5 chặng khép kín (6 phút 45 giây) trên hệ thống thật `:3100` | 6:45 | Thực thi trực tiếp 5 luồng nghiệp vụ với bộ tài khoản mẫu `@speakup.local` và hộp thư OTP Mailpit `:8025` |
| **Trang 15** | Kết luận đóng góp, ma trận giới hạn trung thực (`NOT_VERIFIED`) & hướng phát triển IRB | 0:55 | Công bố rõ `G5-01`, `G5-03 = NOT_VERIFIED`, `childConsentFieldDataUsed = false` và lộ trình nghiên cứu thực địa có IRB |

---

## 2. Nội Dung Chi Tiết Từng Trang Trình Chiếu

### Trang 1: Trang Bìa Đồ Án, Mục Tiêu Đề Tài & Định Vị Đạo Đức Phi Lâm Sàng
- **Nội dung trình bày**:
  - Tên đề tài Đồ án Tốt nghiệp: **"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ"** (hệ thống **SpeakUp Kids `v3.2.0`**).
  - Sinh viên thực hiện: **Dương Trọng Tuấn** (MSV `1771020715`, Lớp `CNTT 17-08`, Khoa CNTT — Trường Đại học Đại Nam) · Giảng viên hướng dẫn: **ThS. Lê Tuấn Anh**.
  - Ba nguyên tắc đạo đức xuyên suốt kiến trúc phần mềm:
    1. **Định vị giáo dục phi lâm sàng**: Hỗ trợ trẻ 4–8 tuổi thực hành phát âm tiếng Việt tại gia đình cùng người lớn; không chẩn đoán y khoa và không thay thế chuyên viên âm ngữ.
    2. **Phản hồi sư phạm khích lệ**: Tuyệt đối **không hiển thị tỷ lệ phần trăm phát âm (`%`)** trên giao diện của trẻ và phụ huynh; kết quả chi tiết luôn ẩn dưới cổng xác nhận người lớn khi trẻ đang luyện.
    3. **Liêm chính dữ liệu nghiên cứu**: Không thu thập hay dùng giọng trẻ em thực địa chưa có phê duyệt đạo đức (`childConsentFieldDataUsed = false`); vận hành 100% trên đường ống xử lý tín hiệu thật (`0` tuyến chấm giả lập).
- **Minh họa trên trang chiếu**: Sơ đồ định vị sản phẩm và ảnh giao diện Trang chủ trên cổng `:3100`.

---

### Trang 2: Bài Toán Luyện Nói Tại Gia Đình & Kiến Trúc Sư Phạm Hai Bề Mặt
- **Nội dung trình bày**:
  - **Khoảng trống thực tiễn**: Việc rèn phát âm tại nhà thường thiếu lộ trình phân bậc từ âm đơn đến hội thoại; nhiều phần mềm dùng bộ nhận dạng chữ người lớn tự động sửa lỗi nói ngọng hoặc gắn điểm `%` gây áp lực tâm lý cho trẻ.
  - **Thiết kế hai bề mặt độc lập của SpeakUp Kids**:
    - **Bề mặt thực hành cho trẻ (`/hoc`, `/mua-chu`, `/non-la-jump`)**: Chữ lớn `>= 18px`, vùng chạm rộng, một hành động chính mỗi màn hình; tích hợp gương soi khẩu hình xử lý cục bộ trên RAM, **10 mặt cắt dọc thanh đạo** (môi – lưỡi – răng – vòm mềm), phản hồi tô màu **3 thành phần âm tiết (`Âm đầu · Vần & Âm cuối · Thanh điệu`)** theo nhãn chính tả học đường (`formatVietnameseG2pUnitDisplay`), gương thính giác nghe đối chiếu chậm `0,8× (Mẫu → Con)`, vòng cuối bài *Ôn lại từ chưa tròn*, **5 hộp ôn tập ngắt quãng Leitner (`1 / 2 / 4 / 7 / 14` ngày)**, chuỗi ngày nhân văn có khiên bảo lưu và chế độ *Tăng cường Tiếng Việt vùng đa ngữ*.
    - **Không gian đồng hành cho người lớn (`/phu-huynh`, `/workspace/*`)**: Quản lý đồng thuận thu âm, ghim nhóm âm trọng tâm, nghe lại lượt thu chưa rõ và điều phối kế hoạch luyện tập giữa phụ huynh với chuyên viên.
- **Minh họa trên trang chiếu**: Giao diện lộ trình `/hoc` và mô hình mặt cắt dọc thanh đạo tiếng Việt.

---

### Trang 3: Giáo Trình Ngữ Âm Tiếng Việt 5 Bậc (`2.606` Bài `APPROVED`) & 10 Nhóm Âm Vị
- **Nội dung trình bày**:
  - Cấu trúc tháp ngữ âm 5 Bậc đạt kiểm toán nghiêm ngặt **`2.606 / 2.606` bài `APPROVED` hợp lệ** (`npx tsx scripts/audit-content.ts --strict`, `invalidCount = 0`, `2.605` bài xác thực âm thanh trực tiếp) bao phủ trọn **10 nhóm đối lập âm vị tiếng Việt** (`l/n`, `tr/ch`, `s/x`, `r/d/gi`, `hỏi/ngã`, `ng/ngh`, `c/k/q`, `-n/-ng`, `-t/-c`, `-m/-p`):
    1. `STAGE_1_ARTICULATION` (**`297` bài**): Khởi động cơ miệng, luồng hơi và âm tiết nền tảng.
    2. `STAGE_2_SYLLABLE_TONE` (**`598` bài**): Từ đơn, 6 thanh điệu và cặp đối lập tối thiểu hai chiều.
    3. `STAGE_3_WORD_POSITION` (**`841` bài**): Từ ghép, từ láy 2–3 tiếng đa vị trí (gồm **`320` bài song giọng Bắc – Nam** và bài tập đoàn tàu tách tiếng).
    4. `STAGE_4_PHRASE_CARRIER` (**`568` bài**): Cụm từ và câu khung giao tiếp 3–8 tiếng theo nhịp 3 phách.
    5. `STAGE_5_DIALOGUE_STORY` (**`302` bài**): Hội thoại giao tiếp và **`56` truyện kể phân nhánh** tương tác bằng giọng nói.
  - Kho học liệu đa phương tiện bản quyền sạch: **`3.227` tệp WAV `16 kHz`** (gồm `159` tệp `CC0-1.0` và `378` tệp giáo trình 5 Bậc chuẩn hóa), **`504` tranh SVG cơ sở không chứa thẻ `<text>`** (trên tổng số **`588` tệp SVG** trong kho tài nguyên), **`474` ảnh PNG `240×240`** cho di động, bộ `100` cặp tối thiểu thu mẫu và kho mở rộng `10.000` mục ở trạng thái `VALIDATED` (`approved = false`).
- **Minh họa trên trang chiếu**: Biểu đồ phân bố `2.606` bài qua 5 Bậc và trang Thư viện `/library`.

---

### Trang 4: Kiến Trúc Hệ Thống 4 Tầng, `13` Tuyến Web, `98` Thao Tác OpenAPI & `27` Mô Hình Prisma
- **Nội dung trình bày**:
  - **Tầng giao diện khách hàng**: Ứng dụng Web Next.js `16.5.1` phục vụ trên cổng **`:3100`** gồm đúng **`13` tuyến trang thực tế** (`/`, `/about`, `/hoc`, `/library`, `/mua-chu`, `/non-la-jump`, `/phu-huynh`, `/quan-tri/thu-mau`, `/voice-lab`, `/workspace`, `/workspace/admin`, `/workspace/guardian`, `/workspace/specialist`) và ứng dụng di động Expo SDK 57 / React Native 0.86 dùng chung gói hợp đồng `@speakup/contracts`.
  - **Tầng điều phối nghiệp vụ (`apps/api` `:4000` + BullMQ Worker)**: Triển khai **`87` đường dẫn / `98` thao tác `OpenAPI 3.0.3`** xuất trực tiếp từ lược đồ Zod (`0` đường dẫn giả lập); kiểm định cấu trúc nhị phân `RIFF/WAV` (gồm `WAVE_FORMAT_EXTENSIBLE` `0xFFFE`), lọc thẻ nguy hiểm trong SVG kèm bộ đệm LRU `512` mục, truyền phát âm thanh phân mảnh `Range`/`ETag` và che giấu `Cookie`/khóa bí mật trong nhật ký.
  - **Tầng lưu trữ bền vững**: PostgreSQL 17 với đúng **`27` mô hình dữ liệu quan hệ Prisma** (`User`, `ChildProfile`, `ConsentEvent`, `SpecialistAssignment`, `Exercise`, `PracticePlanRevision`, `PracticeSession`, `PracticeAttempt`, `AuditEvent`, `ReviewRevision`, `CleanupTask`, `RefreshSession`, `Invitation`, `PasswordResetCode`, `SystemAuditEvent`, `PracticeSchedule`, `Notification`, `StickerUnlock`, `AiGeneration`, `AiJob`, `OtpChallenge`, `EmailDeliveryLog`, `ContentSampleBatch`, `GameSession`, `DailyProgress`, `ReviewItem`, `VoiceSample`) + `1` kiểu liệt kê `JobStatus`, kết hợp Redis 7 và kho đối tượng S3Proxy riêng tư.
  - **Tầng xử lý tín hiệu tiếng nói (`services/speech` `:8001` & chỉ mục học liệu `:8002`)**: Dịch vụ Python phi trạng thái chạy hoàn toàn trên RAM, không kết nối PostgreSQL, tích hợp bộ chấm âm vị ONNX `int8` và nhánh dự phòng `PhoWhisper` (`promptUsed: false`).
- **Minh họa trên trang chiếu**: Sơ đồ kiến trúc vật lý 4 tầng của nền tảng SpeakUp Kids.

---

### Trang 5: Phân Quyền 7 Vai Trò RBAC, Khóa Bi Quan `FOR UPDATE`, `dataEpoch` & 6 Đạo Luật Việt Nam
- **Nội dung trình bày**:
  - **Mô hình phân quyền và bảo mật phiên**: Hợp đồng bảo mật định nghĩa **7 mã vai trò RBAC** (`PARENT`, `GUARDIAN`, `SPECIALIST`, `TEACHER`, `CONTENT_EDITOR`, `CONTENT_ADMIN`, `ADMIN`) vận hành trên **3 không gian người lớn chính** (Phụ huynh, Chuyên viên được phân công `ACTIVE`, Quản trị & Biên tập); mật khẩu băm `scrypt`, xác thực 2 lớp Email OTP / TOTP cho quản trị viên, khóa tài khoản `423` sau 5 lần sai và khôi phục phiên qua `F5` bằng cookie `HttpOnly` `speakup_rt` (**`0` khóa lưu trong `localStorage` / `sessionStorage`**).
  - **Kiểm soát tương tranh quyền riêng tư**: Các giao dịch ghi và thay đổi đồng thuận khóa dòng `SELECT id FROM "ChildProfile" WHERE id = $1::uuid FOR UPDATE` (trong khi các truy vấn đọc `GET` không giữ khóa dòng để đảm bảo độ trễ thấp `< 30 ms`). Khi thu hồi đồng ý, hệ thống nâng `dataEpoch + 1`, hủy ngay mọi kết quả worker trả về muộn (`canFinalizeResult`) và lập lịch `CleanupTask` xóa tệp âm thanh.
  - **Kiểm toán tuân thủ 6 văn bản pháp luật Việt Nam (`10/10` tiêu chí áp dụng đạt `GREEN_PASS`)**: Luật Bảo vệ dữ liệu cá nhân `91/2025/QH15` (Điều 24), Nghị định `356/2025/NĐ-CP`, Luật Trẻ em `102/2016/QH13` (tham vấn riêng trẻ 7–8 tuổi), Luật An ninh mạng `24/2018/QH14` & `116/2025/QH15` và Luật Công nghiệp công nghệ số `134/2025/QH15`.
- **Minh họa trên trang chiếu**: Biểu đồ tuần tự thu hồi đồng ý chống đua đồng thời (`privacy-races.json`).

---

### Trang 6: Mô Hình Chấm Âm Vị Bắc Bộ `wav2vec2-vi-north-pron-v2` ONNX Đối Sánh `PhoWhisper`
- **Nội dung trình bày**:
  - **Khắc phục hiện tượng tự sửa lỗi nói ngọng của mô hình chép lời subword BPE**: Loại bỏ bộ giải mã ngôn ngữ mức từ; xây dựng bộ chuyển đổi chính tả – âm vị **`48` đơn vị CTC miền Bắc**, đầu phân loại 6 thanh **`NorthernToneHead`** kết hợp hai nửa âm tiết `512` chiều với **5 đặc trưng quỹ đạo `1D-Viterbi F0`**, chuẩn hóa thanh đạo mù mục tiêu **`Child-VTLN`** và chấm tỷ số hợp lý đối thủ **`Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1`** (kèm gióng hàng câu nhiều tiếng Needleman–Wunsch).
  - **Kết quả trên tập kiểm thử đóng băng mù ([eval-final.md](../ai/eval-final.md), [registry.json](../../models/registry.json))**:
    - Trên `804` câu `test.jsonl` (`20` người đọc độc lập): tỷ lệ lỗi âm vị **`PER = 9,95%`** (`15.575` âm vị) và độ chính xác 6 thanh điệu **`Tone Acc = 91,25%`** (`5.152` âm tiết).
    - Trên `126` ca `test_eval.jsonl` bất giao người đọc và bất giao họ từ: **`overallMispronunciationF1 = 89,86%`** (vượt `PhoWhisper` `70,81%` tới **`+19,05` điểm phần trăm**), **`overallAccuracy = 88,89%`** (so với `62,70%`), kiểm định cặp **McNemar thắng `35 : 2`**.
    - Độ chính xác theo từng nhóm lỗi: **`l/n F1 = 100,00%`**, **`tr/ch F1 = 100,00%`**, **`âm cuối khép F1 = 92,31%`** (`+24,22` điểm phần trăm), **`s/x F1 = 85,71%`**, **`thanh điệu F1 = 81,63%`**, **`adult_clean F1 = 90,67%`**, **`child_vtln F1 = 88,89%`**, kiểm soát tỷ lệ khen nhầm **`falsePraiseRate = 1,59% <= 15%`** (`1/63` ca).
- **Minh họa trên trang chiếu**: Bảng đối sánh trực tiếp `wav2vec2-vi-north-pron-v2` với `PhoWhisper` trên tập `test_eval`.

---

### Trang 7: Tối Ưu Độ Trễ Suy Luận CPU `int8` (`29,87 ms` / `46,43 ms`) & Tiền Xử Lý Micro Thực Tế
- **Nội dung trình bày**:
  - **Đồ thị lượng tử hóa `int8` chạy thuần trên CPU (`0` phụ thuộc `torch` lúc chạy)**:
    - Đường chấm chi tiết `/pronunciation/score`: trung vị **`P50 = 29,87 ms`** (`P95 = 42,55 ms`).
    - Đường chấm phản xạ nhanh `/pronunciation/quick`: trung vị **`P50 = 46,43 ms`** (`P95 = 51,45 ms`), kết hợp quy hoạch động tiến CTC theo lô `ctc_forward_log_likelihood_batch` và cắt tỉa ứng viên giúp **tăng tốc `3,4×–3,9×`**, suy luận song song phi khóa `1,59×` và bộ đệm `@lru_cache(2048)` cho bộ tách âm vị G2P.
  - **Giải mã âm thanh nhanh & Tiền xử lý micro có cổng bảo vệ**:
    - Giải mã trực tiếp `RIFF PCM 16 kHz` không qua PyAV trong **`P50 = 0,341 ms`** (hỗ trợ cả WAV `24-bit`, `float32`, `32–48 kHz` qua bộ lọc FIR Blackman `31-tap`).
    - Chuỗi tiền xử lý `condition_browser_mic_16k` (khử xung nhấp nút `< 8 ms`, lọc hài nguồn `50/60 Hz`, cổng phổ Wiener nhiễu quạt `< 4,2 kHz` và khử đuôi vang lớp học có điều kiện `RT60 >= 240 ms`) giữ **`0/94` sai lệch điểm số trên mẫu sạch `val_eval`** đồng thời phục hồi `F1` trong môi trường vang `350 ms` từ `77,88%` lên `84,91%`.
    - Duy trì **14 cấu hình `PhoWhisper` ghim `SHA-256`** (`phowhisper-base-vi-5stage-v4`, `phowhisper-small-vi-5stage-v3`) làm nhánh dự phòng giải mã tự do với `calibrated = false`.
- **Minh họa trên trang chiếu**: Biểu đồ phân rã độ trễ từ lúc giải mã WAV tới khi trả kết quả âm vị.

---

### Trang 8: Thu Âm Trình Duyệt `16 kHz PCM FIR` & 5 Trò Chơi Tương Tác Giọng Nói Trên Canvas 2D
- **Nội dung trình bày**:
  - **Đường ống thu âm WebAudio bảo toàn phổ tần số cao**:
    - Khắc phục suy hao `-6,78 dB` ở dải `4,0–7,6 kHz` của bộ nén `MediaRecorder WebM/Opus 32 kbps` bằng bộ trích mẫu trực tiếp **`16 kHz PCM WAV` qua lọc thông thấp chống răng cưa `17-tap Hann-Windowed Sinc FIR` (`+5,671 dB` năng lượng dải cao)**, kết hợp vòng đệm tiền ghi **`350 ms`** giữ trọn phụ âm đầu và thuật toán ước lượng cao độ **McLeod Pitch Method (`NSDF 85–520 Hz`)** hạ mẫu `2:1` không cấp phát bộ nhớ trên luồng chính.
  - **Năm trò chơi tương tác giọng nói hợp nhất trên Canvas 2D (`60` khung hình/giây)**:
    - **`/mua-chu` (*Mưa chữ thích ứng*)**: Tải động các thẻ đến hạn ôn tập từ `GET /v1/children/:id/review-queue`, bắt thẻ rơi qua `/pronunciation/quick` và cập nhật trực tiếp hộp Leitner.
    - **`/non-la-jump` (*Nón lá vượt đồng*)** cùng 3 trò chơi luyện hơi thở, đường nét 6 thanh điệu và truyện kể phân nhánh (`G1`, `G2`, `G3`), tất cả đều tích hợp cổng kiểm tra `consentActive`, nghe mẫu chậm `0,78× / 0,8×` và **trần bảo vệ sức khỏe giọng nói phía máy chủ (`<= 150` điểm và `<= 20` phút/ngày/nguồn)**.
- **Minh họa trên trang chiếu**: Giao diện trò chơi `/mua-chu` và phổ tần đối sánh `16 kHz PCM FIR` với `Opus 32 kbps`.

---

### Trang 9: Góc Phụ Huynh `/phu-huynh` Định Tính (`0` `%`), Gợi Ý `O(E + S)` & Phiếu In A4 Không PII
- **Nội dung trình bày**:
  - **Theo dõi tiến bộ định tính không gây áp lực điểm số**:
    - Biểu đồ nhịp đồng hành 7 ngày và báo cáo 14 ngày (`/report`) tính toán một lượt `O(N)` theo múi giờ **`Asia/Ho_Chi_Minh`**, hợp nhất qua `effectiveObservation()` không cộng trùng, trả `value: null` khi chưa đủ dữ liệu và tích hợp nhãn trợ năng SVG `<title>` / `<desc>`.
    - Thẻ ***Gợi ý 5 phút tối nay cùng con*** phát giọng mẫu miền Bắc `16 kHz` một chạm kèm công tắc chậm `0,8×`; phụ huynh có thể **ghim `1–3` nhóm âm vị trọng tâm** đồng bộ sang `/hoc` và `/mua-chu`, nghe chậm `0,8×` và xác nhận lũy đẳng các lượt thu `UNCLEAR`.
    - Bản in **Phiếu tóm tắt tuần khổ A4 gấp đôi** hoàn toàn không chứa thông tin định danh cá nhân của trẻ (`0` biệt danh, `0` ký hiệu `%`, `0` từ nhạy cảm về nguồn gốc vùng miền).
  - **Thuật toán xếp hạng gợi ý một lượt `O(E + S)`**: Tiền lập chỉ mục phiên luyện bằng bảng băm giúp rút ngắn thời gian xếp hạng trên kho `10.000` bài xuống **`P95 = 24,16 ms`**, đồng thời tích hợp bộ phân loại chỉ mục cục bộ 6 đầu `vi_10k_brain_v1.npz` (`7,16 MiB`, `0,64 ms/truy vấn`) phục vụ tìm kiếm học liệu.
- **Minh họa trên trang chiếu**: Giao diện Góc Phụ huynh `/phu-huynh` và bản xem trước Phiếu tóm tắt tuần A4.

---

### Trang 10: Bảng Quản Trị `/workspace/admin`, Bàn Biên Tập Học Liệu & Phòng Thu Mẫu `/quan-tri/thu-mau`
- **Nội dung trình bày**:
  - **Không gian quản trị và biên tập `/workspace/admin`**:
    - Quản lý người dùng, phân tầng học liệu đủ 5 Bậc (ưu tiên các bài `DRAFT` và bài mới chỉnh sửa để kiểm duyệt nhanh bằng phím tắt `J/K/Space/X`), tiền kiểm 9 quy tắc âm vị Unicode `NFC` và kiểm tra đủ tư liệu tranh/âm thanh trước khi duyệt xuất bản `APPROVED`.
    - Xem hồ sơ tổng hợp bằng truy vấn SQL gộp `O(1)` lọc chặt theo `c."consentActive" = true AND c."dataEpoch" = a."dataEpoch"`, phát lại bản thu qua luồng ủy quyền `Cache-Control: no-store` có ghi nhật ký `AuditEvent` bất biến và xuất báo cáo CSV chống chèn công thức.
  - **Phòng thu mẫu nghiên cứu `/quan-tri/thu-mau` (`VoiceSample`)**:
    - Hỗ trợ thu âm chuẩn `16 kHz mono PCM WAV` trên bộ `100` cặp đối lập tối thiểu với kiểm tra chất lượng tức thời (`snrDb`, `clippingRatio`, `activeSpeechMs`), đối chứng nhất quán âm vị ONNX theo lô phiên thu và xuất tệp kê khai chia tách **bất giao người đọc `60/20/20` (`train / val / test`)** sẵn sàng cho giai đoạn thu mẫu có phê duyệt IRB.
- **Minh họa trên trang chiếu**: Giao diện bàn kiểm duyệt học liệu `/workspace/admin` và phòng thu `/quan-tri/thu-mau`.

---

### Trang 11: Ứng Dụng Di Động Đa Nền Tảng (`apps/mobile` · `147/147` Kiểm Thử) & Quy Trình iOS Từ Windows
- **Nội dung trình bày**:
  - **Đồng bộ kiến trúc và bảo vệ quyền riêng tư cấp hệ điều hành**:
    - Xây dựng trên Expo SDK 57 / React Native 0.86 dùng chung `@speakup/contracts`; plugin `withLocalPrivacy.cjs` tắt sao lưu đám mây tự động (`android:allowBackup="false"`), không thu âm nền và chỉ giữ khóa phiên trong RAM.
    - Đạt kiểm kiểu tĩnh trên cả TypeScript `5.9.3` và `6.0.3`, **`147/147` bài kiểm thử đơn vị đạt**, xuất thành công bundle Hermes cho cả `ios` và `android`; mọi điểm chạm `>= 48dp` (nút thu âm chính `64dp`), phân loại chính xác lỗi HTTP qua proxy ngược, giới hạn thời lượng thu tự động `14s`, khóa chặt `<ParentGatePrompt>` tự đóng khi xuống nền `AppState`, lưu đệm bộ bài công khai không chứa định danh và xóa sạch tệp ghi âm tạm trong khối `finally` (`R-11`).
  - **Quy trình biên dịch iOS không tốn phí từ máy trạm Windows ([ADR-0007](../adr/0007-github-private-ios-ci.md))**: Kiểm tra `prepush-check.mjs` → GitHub Actions macOS biên dịch `xcodebuild CODE_SIGNING_ALLOWED=NO` → đóng gói `.ipa` → ký cục bộ qua Sideloadly.
- **Minh họa trên trang chiếu**: Sơ đồ quy trình biên dịch di động và giao diện thực hành trên `apps/mobile`.

---

### Trang 12: Lưu Trữ Hạn Định 30 Ngày (`HEAD 404`) & Sổ Cái Xóa JSONL Chống Hồi Sinh Sau `pg_restore`
- **Nội dung trình bày**:
  - **Thu hồi tự động và hàng rào chặn đọc quá hạn 30 ngày**:
    - Bộ lập lịch sử dụng khóa tư vấn `pg_try_advisory_xact_lock(4902)` kết hợp khóa dòng `ChildProfile FOR UPDATE` để thu hồi các bản thu quá `AUDIO_RETENTION_DAYS` (`30` ngày) và kiểm tra `HEAD 404` lặp lại sau 60 giây.
    - Song song đó, hệ thống cưỡng chế **hàng rào chặn đọc quá hạn 30 ngày ngay tại thời điểm truy vấn** trên toàn bộ các đường đọc lượt luyện, phát âm thanh, hiệu đính và báo cáo.
  - **Chống hồi sinh dữ liệu đã xóa sau khi khôi phục bản sao lưu ([backup-retention.md](../architecture/backup-retention.md))**:
    - Sau khi nạp bản sao lưu vào cơ sở dữ liệu cô lập, quản trị viên bắt buộc chạy bước đối chiếu với **sổ cái sự kiện xóa lưu trên tệp JSONL độc lập ngoài bản chụp CSDL** thông qua hàm `reconcileTombstoneLedgerEntries`: mọi hồ sơ có sự kiện thu hồi hoặc xóa mới hơn bản sao lưu đều được nâng `dataEpoch`, tẩy sạch dữ liệu dẫn xuất và kích hoạt `CleanupTask` xóa đối tượng S3 trước khi mở cổng HTTP.
- **Minh họa trên trang chiếu**: Lưu đồ quy trình khôi phục cô lập và đối chiếu sổ cái xóa JSONL.

---

### Trang 13: Hệ Thống 10 Cổng Kiểm Định Tự Động, Một Lệnh Dựng Máy & Triển Khai HTTPS VPS
- **Nội dung trình bày**:
  - **Phân tách minh bạch 4 cấp độ bằng chứng**: `E-1` (kiểm thử máy trạng thái với bộ cung cấp giả lập), `E-2` (thực nghiệm mô hình thật trên tập bất giao người đọc), `E-3` (kiểm thử đầu-cuối trình duyệt Playwright & đóng gói di động Hermes), `E-4` (kiểm định giọng trẻ thực địa = `NOT_VERIFIED`).
  - **Kết quả thực thi thực tế toàn bộ các cổng chất lượng**:
    - Kiểm kiểu tĩnh `typecheck` & `typecheck:mobile`: **`0` lỗi**.
    - Kiểm thử tự động: **`444/444` bài Monorepo** (`73` contracts + `182` API + `189` Web), **`147/147` bài Mobile**, **`176/176` bài giọng nói Python**, **`50/51` bài kịch bản Python** (`1` bài bỏ qua có chủ đích vì môi trường chạy không nạp `torch`), kèm thực nghiệm độ bền mô phỏng giọng trẻ trên `val_eval.jsonl` ([child-robustness-v31.md](../ai/experiments/child-robustness-v31.md)) và bộ `360` mẫu giọng chuẩn 10 nhóm âm Bắc Bộ ([external-standard-corpus-v32.md](../ai/experiments/external-standard-corpus-v32.md)).
    - Kiểm toán học liệu, tài liệu, pháp lý & bảo mật: **`2.606/2.606` bài hợp lệ**, `validate:docs` (`0` liên kết gãy, `98` thao tác OpenAPI), `check:vnlaw` (`10` `GREEN_PASS`), `defense-preflight` (**`14/14` ngoại tuyến, `19/19` trực tuyến**), `prepush-check.mjs --all` (`0` phát hiện), cùng E2E Playwright phủ đủ **`13/13` tuyến Web × 3 khung hình**.
  - **Triển khai thực tế**: Dựng trọn cụm cục bộ bằng một lệnh `npx tsx scripts/local-stack.ts` và vận hành trực tuyến HTTPS 8 container `healthy` tại **https://speakup.160-250-133-168.sslip.io**.
- **Minh họa trên trang chiếu**: Bảng tổng hợp kết quả 10 cổng kiểm định tự động và trạng thái VPS HTTPS.

---

### Trang 14: Trình Diễn Trực Tiếp 5 Chặng Khép Kín (6 Phút 45 Giây) Trên Hệ Thống Thật `:3100`
- **Nội dung trình bày** *(thao tác trực tiếp theo [demo-runbook.md](demo-runbook.md) trên `http://localhost:3100` hoặc HTTPS VPS với bộ tài khoản mẫu `@speakup.local`)*:
  1. **Chặng 1 (`0:00–1:00`) — Khám phá nhanh cho khách & Phòng thử giọng `/voice-lab`**: Nghe mẫu đối âm `1,0× / 0,8×` giữ nguyên cao độ trên `/` và `/library`, quan sát mặt cắt thanh đạo và thu thử 1 lượt trên `/voice-lab`.
  2. **Chặng 2 (`1:00–2:30`) — Phụ huynh đăng nhập, kiểm tra hồ sơ & giữ phiên qua `F5`**: Đăng nhập `phuhuynh@speakup.local` trên `/phu-huynh`, xác nhận hồ sơ `Bé Minh An` đã cấp đồng thuận, ghim nhóm âm `l/n` & `s/x`, nhấn `F5` chứng minh giữ phiên qua cookie `HttpOnly` (`0` khóa Web Storage).
  3. **Chặng 3 (`2:30–4:15`) — Luyện nói trực tiếp trên `/hoc` & trò chơi `/mua-chu`**: Thu âm trực tiếp từ mục tiêu, xem phản hồi 3 phần âm tiết (`~30 ms`), nghe đối chiếu chậm `0,8× (Mẫu → Con)`, kiểm tra giỏ thẻ Leitner và bắt thẻ từ rơi bằng giọng nói trên `/mua-chu`.
  4. **Chặng 4 (`4:15–5:30`) — Theo dõi tiến bộ, chuyên viên đánh giá & hàng rào thu hồi đồng ý**: Xem nhịp 7 ngày và phiếu tuần A4 không PII trên `/phu-huynh`, kiểm tra ghi chú của `chuyengia@speakup.local` trên `/workspace/specialist` và thử tắt/bật đồng thuận (`dataEpoch + 1`).
  5. **Chặng 5 (`5:30–6:45`) — Quản trị viên xác thực OTP 2 lớp, duyệt học liệu & phòng thu mẫu**: Đăng nhập `quantri@speakup.local` nhận mã 6 số từ Mailpit `http://127.0.0.1:8025`, duyệt bài tập 5 Bậc trên `/workspace/admin` và kiểm tra Auto-QC trên `/quan-tri/thu-mau`.
- **Minh họa trên trang chiếu**: Sơ đồ 5 chặng trình diễn khép kín từ vai Khách đến Quản trị viên.

---

### Trang 15: Kết Luận Đóng Góp, Ma Trận Giới Hạn Trung Thực (`NOT_VERIFIED`) & Hướng Phát Triển IRB
- **Nội dung trình bày**:
  - **Bốn đóng góp kỹ thuật đã kiểm chứng**: (1) Bộ chấm âm vị & 6 thanh Bắc Bộ `wav2vec2-vi-north-pron-v2` ONNX `int8` (`F1 = 89,86%`, `falsePraiseRate = 1,59%`, `P50 = 29,87 ms`); (2) Giáo trình Ngữ âm 5 Bậc `2.606` bài `APPROVED` kết hợp lộ trình `/hoc` Leitner 5 hộp và 5 trò chơi tương tác giọng nói; (3) Kiến trúc bảo vệ dữ liệu trẻ em `FOR UPDATE` + `dataEpoch` + hàng rào đọc 30 ngày + sổ cái xóa JSONL tuân thủ 6 đạo luật Việt Nam; (4) Hệ sinh thái đa nền tảng Web `:3100` (`13` tuyến) + Mobile (`147` kiểm thử) + dựng máy một lệnh & VPS HTTPS.
  - **Công bố trung thực 4 giới hạn hiện tại ([limitations-matrix.md](limitations-matrix.md))**:
    1. Kiểm định thực địa trên giọng nói trẻ em 4–8 tuổi giữ **`G5-01`, `G5-03 = NOT_VERIFIED`** (`childConsentFieldDataUsed = false`).
    2. Docker Desktop/WSL2 trên máy phát triển (`BLOCKED`) đã được thay bằng cụm Windows Portable thật và Docker Compose trên VPS Linux.
    3. Kiểm thử phần cứng điện thoại vật lý/iPhone thực địa ở mức `PARTIAL` (đã xác nhận qua `147` test và xuất bundle Hermes `ios`/`android`).
    4. Xóa đối tượng S3 `HEAD 404` là xóa ở tầng giao diện lưu trữ và CSDL, không tuyên bố quá mức là xóa từ tính phần cứng SSD.
  - **Hướng phát triển**: Phối hợp cơ sở giáo dục và chuyên gia âm ngữ xin phê duyệt Hội đồng Đạo đức (IRB) để thu thập ngữ liệu trẻ em qua `/quan-tri/thu-mau`, tái hiệu chuẩn `calibration.json` theo nhóm tuổi và mở rộng bộ âm vị phương ngữ Trung – Nam.
