# Đề cương Chi tiết 15 Slides Bảo vệ Đồ án Tốt nghiệp — SpeakUp Kids (`G6-02` · `v2.9.0`)

- **Tên đề tài đăng ký chính thức**: *"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ"* (Hệ thống sản phẩm thực tế: **SpeakUp Kids `v2.9.0`**)
- **Sinh viên thực hiện**: **Dương Trọng Tuấn** — MSV: `1771020715` — Lớp: `CNTT 17-08` — Khoa Công nghệ Thông tin, Trường Đại học Đại Nam
- **Giảng viên hướng dẫn**: **ThS. Lê Tuấn Anh**
- **Triển khai trực tuyến sản xuất (HTTPS)**: https://speakup.160-250-133-168.sslip.io (`0` chế độ demo/sandbox)

Tài liệu này cung cấp cấu trúc **15 slides chuẩn hóa (tỷ lệ Widescreen `16:9`)** cho bài thuyết trình bảo vệ đồ án tốt nghiệp (thời lượng trình bày slide: **12–14 phút**, kết hợp **5–7 phút** trình diễn trực tiếp trên tài khoản xác thực thật theo [demo-runbook.md](demo-runbook.md)), đồng bộ 1:1 với tệp trình chiếu PowerPoint [Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx](../thesis-report/Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx) và cuốn Thuyết minh 6 Chương đóng quyển Word [Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx](../thesis-report/Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx) ([00-TIEN-DO-THUC-HIEN-DU-AN.md](../thesis-report/00-TIEN-DO-THUC-HIEN-DU-AN.md)).

Mọi số liệu, sơ đồ và tuyên bố trên slide đều đối chiếu chính xác với [Đề cương triển khai v2](../proposal/SpeakUp_Kids_Proposal_v2.md), [ADR 0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md), [Thiết kế hệ thống](../architecture/system-design.md), [Báo cáo Đánh giá ONNX `eval-final`](../ai/eval-final.md), [Danh bạ Mô hình `registry.json`](../../models/registry.json), [Báo cáo Benchmark ASR](../ai/benchmark-report.md) và [Ma trận giới hạn](limitations-matrix.md).

---

## Tổng quan Cấu trúc 15 Slides Bài thuyết trình

| Slide | Tiêu đề Slide | Thời lượng | Trọng tâm Cốt lõi |
|---|---|---|---|
| **Slide 1** | Trang bìa Khóa luận, Hệ sinh thái `v2.9.0` & Định vị Đạo đức | 0:45 | Đề tài SV Dương Trọng Tuấn (`1771020715`), phi lâm sàng, `0` `%`, `0` demo mode, ONNX `F1 = 0.8986` |
| **Slide 2** | Bài toán Luyện nói tại Nhà, Lộ trình `/hoc` & Sư phạm Hai Bề mặt | 0:55 | `/hoc` Gương khẩu hình tại máy + SVG vòm mềm/thanh điệu + *Ôn lại từ chưa tròn* (`+5 XP`) + Leitner 5 hộp |
| **Slide 3** | Giáo trình Tiếng Việt 5 Bậc (`2.606` Bài `APPROVED`) & Đa Phương Ngữ | 1:00 | `2.606/2.606` bài `16 kHz` hợp lệ qua 5 Bậc & 10 nhóm âm vị, `320` bài song giọng Bắc–Nam |
| **Slide 4** | Kiến trúc Sản xuất 4 Tầng, `98` OpenAPI Ops & `27` Prisma Models | 1:00 | `/hoc · /mua-chu · /phu-huynh · /quan-tri/thu-mau` ↔ NestJS `:4000` ↔ ONNX/ASR `:8001` ↔ AI `:8002` |
| **Slide 5** | Khóa Bi quan `FOR UPDATE`, Hàng rào `dataEpoch` & 6 Đạo luật VN | 1:00 | Thu hồi đồng ý tức thì chống race condition; `10 GREEN_PASS` Luật `91/2025/QH15`..`134/2025/QH15` |
| **Slide 6** | Bộ Chấm Âm Vị `wav2vec2-vi-north-pron-v2` ONNX (`DSP v2.1` + A/B Gate) vs `PhoWhisper` | 1:10 | CTC `48` âm vị + GOP + DSP v2.1 + cổng A/B mù chống rò rỉ `test`: **`F1 = 0.8986`** (McNemar **`35 : 2`**) |
| **Slide 7** | Độ trễ CPU ONNX `29.87 ms` / `46.43 ms` (`3.4×–3.9×` Lô CTC `v2.2` + G2P LRU `v2.9.0`) & `PhoWhisper` | 1:05 | ONNX phi khóa `1.59×` `0` PyTorch (`161/161` speech + `47/47` script tests), `/score` `29.87 ms`, `/quick` `46.43 ms` |
| **Slide 8** | 5 Game Giọng nói Hợp nhất ONNX (`MPM` `4.0×` · `preservesPitch` · `G1..G5` · `/mua-chu` · `/non-la-jump`) & Chống Cày Điểm | 1:10 | `MPM` không cấp phát `4.0×`, giữ bền `0,78×`/`0,8×`, dải giai điệu `G2`, nạp trước nhánh & `PEER` `G3`, trần `<= 150 XP` & `<= 20m` |
| **Slide 9** | Góc Phụ huynh `/phu-huynh` (`0` `%`), SVG A11y, Nhịp 7 Ngày, Thẻ 5 Phút (`16 kHz` + `0,8×`) & Phiếu A4 0 PII | 0:55 | SVG `<title>`/`<desc>`, nhịp 7 ngày & giỏ thẻ, gợi ý `O(E + S)` `~100×`, *Gợi ý 5 phút tối nay cùng con* (`16 kHz` + `0,8×`), phiếu A4 `0` PII |
| **Slide 10** | Phòng Thu Mẫu Auto-QC `/quan-tri/thu-mau` (`5.000` Mẫu), Kế hoạch 10 Nhóm Âm & Master Admin CMS 360° | 1:00 | Auto-QC `snrDb` + kiểm lô ONNX 1 chạm (`60/20/20`) + kế hoạch 10 nhóm âm, phím tắt `J/K/Space/X` & xuất CSV an toàn `/workspace` |
| **Slide 11** | Ứng dụng Di động Đa nền tảng (TS `6.0` · `>= 48dp` · `142/142` Tests & iOS CI `\$0`) | 0:55 | Phân loại lỗi proxy ngược, thông báo OTP tiếng Việt, ghi chú phương ngữ tối nay, `142/142` PASS |
| **Slide 12** | Lưu trữ Hạn định 30 Ngày (`HEAD 404` + Hàng Rào Đọc) & Chống Hồi sinh Sau Restore | 0:55 | `pg_try_advisory_xact_lock(4902)`, hàng rào đọc 30 ngày toàn diện, `CleanupTask` & `Tombstone Ledger` |
| **Slide 13** | Kiểm thử Định lượng (`19/19` Preflight · `407/407` Tests · `18/18` E2E Viewports) | 0:55 | `PF-01..PF-19`, `18/18` Desktop & Mobile E2E (`LCP 32.6–528 ms`, `0` console error), HTTPS VPS |
| **Slide 14** | Trình diễn Hệ thống Trực tiếp — Live Demo 7 Phút (Zero Demo Mode) | 6:00 | Thực thi trực tiếp trên `/hoc`, `/mua-chu`, `/phu-huynh`, `/quan-tri/thu-mau` & `/workspace/admin` |
| **Slide 15** | Kết luận Đóng góp, Ma trận Giới hạn (`NOT_VERIFIED`) & Lộ trình IRB | 0:55 | Công bố trung thực `G5-01`, `G5-03 = NOT_VERIFIED`, `childDataUsed = false` & lộ trình thu mẫu IRB |

---

## Chi tiết Nội dung Từng Slide

### Slide 1: Trang bìa Khóa luận, Hệ sinh thái `v2.9.0` & Tuyên bố Định vị Đạo đức
- **Nội dung chính**:
  - Đề tài Đồ án Tốt nghiệp Đại học: **"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ"** (Nền tảng **SpeakUp Kids `v2.9.0`**).
  - Sinh viên thực hiện: **Dương Trọng Tuấn** (MSV `1771020715`, Lớp `CNTT 17-08`, Khoa CNTT — Trường Đại học Đại Nam) · GVHD: **ThS. Lê Tuấn Anh**.
  - Khung tuyên bố đạo đức bất biến ngay trang đầu:
    - **Không chẩn đoán y khoa / rối loạn ngôn ngữ**; **không tuyên bố hiệu quả điều trị lâm sàng**.
    - **Không hiển thị phần trăm phát âm đúng (`%`)** trên bề mặt trẻ và trang `/phu-huynh`; kết quả AI ẩn mặc định khi bé đang luyện.
    - Vận hành **100% kiến trúc sản xuất thật (`0` demo mode, `0` `/defense-demo`)**, hợp nhất bộ chấm âm vị chính **`wav2vec2-vi-north-pron-v2` (`int8` ONNX · `DSP v2.1`, `F1 = 0.8986`, `Accuracy = 88.89%`, `falsePraiseRate = 1.59%`, `P50 = 29.87 ms`)** cho toàn bộ 5 trò chơi giọng nói + `/hoc` + `/voice-lab` kèm `PhoWhisper` dự phòng (`calibrated = false`), phân tách minh bạch 4 lớp bằng chứng (`E-1` → `E-4`, `childConsentFieldDataUsed = false`).
- **Hình/Bảng minh họa**: Ảnh chụp Trang chủ Thế giới Quần Đảo 4D (`v30_01_guest_home_4d.png`) và Mascot Chích Bông 4D.

---

### Slide 2: Bài toán Luyện nói tại Nhà, Lộ trình `/hoc` & Kiến trúc Sư phạm Hai Bề mặt
- **Nội dung chính**:
  - **Hạn chế của các công cụ hiện có**: Dừng ở từ đơn rời rạc thiếu tháp ngữ âm; lạm dụng điểm `%` từ ASR subword người lớn gây hiểu lầm lâm sàng và tự sửa lỗi nói ngọng; thiếu công cụ ôn tập ngắt quãng và nghe đối chiếu Mẫu → Bé.
  - **Giải pháp Thực tế của SpeakUp Kids `v2.9.0`**:
    - **Hội tụ Chính tả Học đường, Bộ Khớp 10 Nhóm Âm, Bộ Lọc Tước Ký Tự Ẩn & Lộ trình `/hoc`**: Đồng bộ chuẩn hóa chính tả tiếng Việt dùng chung, hội tụ nguồn đơn định dạng nhãn âm vị học đường (`formatVietnameseG2pUnitDisplay` song hành 1-đối-1 cùng `format_vietnamese_g2p_unit_display` & bộ đệm `@lru_cache(2048)` CTC G2P), hợp đồng nhịp điệu có định kiểu `PronunciationProsodySummarySchema`, bộ khớp thuần 10 nhóm âm vị `matchesCanonicalPhonemeGroup10`, bộ lọc tước ký tự ẩn định dạng/điều hướng `stripInvisibleFormatChars` chặn lách từ cấm bề mặt trẻ, gợi ý đồng hành âm vị đủ 10 nhóm + âm cuối + phương ngữ/tiếng mẹ đẻ & huấn luyện nhịp đồng đọc câu/truyện Bậc `4–5` (`phonological-hints.ts`) xuyên suốt `/` (nghe chậm `0,8×` thử nhanh trang chủ giữ bền `preservesPitch`), `/hoc`, `/voice-lab`, `/library` (trình nghe đối âm `Mẫu ↔ Đối` 1 chạm & URL lọc chia sẻ), bảng kế hoạch `PracticePlanPanel` 10 nhóm âm, đoàn tàu tách tiếng `SyllableTrainDrill` đồng bộ thời lượng âm thanh, khởi tạo `OnboardingWizard` đủ 10 nhóm âm & Mobile; nhịp 3 phách cụm từ *Nhịp mở · Nhịp nối · Nhịp ngân*, nạp trước âm thanh dự đoán `preloadAudioUrls`, nút 1 chạm rèn tai `hoc.listen-select.compare-pair`, hàng đợi RAM `HocPendingDailyTurnQueue`, mặc định tiền đọc viết cho trẻ `4–6` tuổi, hỗ trợ `WAI-ARIA aria-live` & phím tắt bàn phím, **Gương khẩu hình tại máy RAM-only**, **mặt cắt dọc thanh đạo đủ `10/10` nhóm âm (gồm `c/k/q`)**, **`Mouth Gym` chuẩn hóa cao độ trượt**, vòng mini cuối bài ***Ôn lại từ chưa tròn* (`+5 XP`)**, **Gương phản chiếu thính giác giọng tự thân** (`Nghe lại giọng con` & `So sánh chậm 0,8× (Mẫu → Con)`), **3 nhiệm vụ nhỏ mỗi ngày**, *Giỏ thẻ nhớ lâu* **Leitner 5 Hộp (`1/2/4/7/14` ngày)**, **Chuỗi ngày Nhân văn (`Humane Streak`)**, hỗ trợ **`NORTH_STANDARD`** và **`ETHNIC_MINORITY`** kèm **Ghi chú hỗ trợ tiếng mẹ đẻ vùng cao Zero-PII**, cùng phản hồi tô màu **3 phần âm tiết (`Âm đầu · Vần & Âm cuối · Thanh điệu`)**.
    - **Bề mặt Trẻ & Góc Phụ huynh `/phu-huynh` tách biệt**: Kho Bé 5 Thế Giới, Phòng Khẩu hình có Gương soi camera cục bộ và Sổ Nhãn Dán 12 Huy Hiệu Tuổi Thơ Việt hoàn toàn `0` `%` và `0` từ chê trách; phụ huynh đồng hành định tính trên `/phu-huynh`.
- **Hình/Bảng minh họa**: Ảnh chụp Phòng Khẩu Hình 4D (`v30_03_practice_mouth_4d.png`).

---

### Slide 3: Giáo trình Tiếng Việt 5 Bậc (`2.606` Bài `APPROVED` Hợp lệ `16 kHz`) & Đa Phương Ngữ
- **Nội dung chính**:
  - Phân tầng ngữ âm học tiếng Việt qua **5 Bậc khoa học** đạt kiểm toán nghiêm ngặt **`2.606 / 2.606` bài `APPROVED` hợp lệ** (`npx tsx scripts/audit-content.ts --strict`, [content-audit.json](../data/content-audit.json), `invalidCount = 0`) phủ **10 nhóm âm vị** (`l/n`, `tr/ch`, `s/x`, `r/d/gi`, `hỏi/ngã`, `ng/ngh`, `c/k/q`, `-n/-ng`, `-t/-c`, `-m/-p`):
    1. `STAGE_1_ARTICULATION` (`297` bài): Khẩu hình, luồng hơi & âm tiết nền (+ Khởi động môi lưỡi `MouthGym 30s`).
    2. `STAGE_2_SYLLABLE_TONE` (`598` bài): Từ đơn, thanh điệu & `350` cặp đối âm tối thiểu 2 chiều.
    3. `STAGE_3_WORD_POSITION` (`841` bài): Từ ghép & từ láy 2–3 tiếng đa vị trí (+ **`320` bài song giọng Bắc – Nam** & Đoàn tàu tách tiếng `SyllableTrainMicroDrill`).
    4. `STAGE_4_PHRASE_CARRIER` (`568` bài): Cụm từ & câu khung giao tiếp 3–8 tiếng.
    5. `STAGE_5_DIALOGUE_STORY` (`302` bài): Hội thoại & `56` truyện kể làng quê phân nhánh tương tác bằng giọng nói.
  - Kho đa phương tiện bản quyền sạch: **`159` tệp WAV `CC0-1.0`**, trọn bộ âm mẫu `16 kHz PCM WAV`, **`16` mô hình 4D PNG**, **`504` tranh SVG không chứa thẻ `<text>`**, **`474` PNG di động**, bộ `100` cặp tối thiểu miền Bắc và kho mở rộng **`10.000` mục `VALIDATED`**.
- **Hình/Bảng minh họa**: Bảng phân bố 5 Bậc và ảnh Bản đồ Quần Đảo 5 Bậc 4D (`v30_04_5stage_map_4d.png`).

---

### Slide 4: Kiến trúc Sản xuất 4 Tầng (`v2.9.0`), `98` Thao tác OpenAPI & `27` Mô hình Prisma
- **Nội dung chính**:
  - **Tầng 1 (Web Next.js `16.5.1` + Mobile Expo SDK 57 TS `6.0` · `>= 48dp`)**: Dùng chung hợp đồng `@speakup/contracts`; tách gói `5` điểm `next/dynamic` an toàn SSR; cung cấp các bề mặt sản xuất thật `/hoc`, `/mua-chu`, `/non-la-jump`, `/phu-huynh`, `/quan-tri/thu-mau`, `/library`, `/voice-lab`, `/about`, `/workspace` (`0` trang demo giả lập).
  - **Tầng 2 (NestJS `:4000` + BullMQ Worker)**: Bao phủ **`98` thao tác OpenAPI 3.0.3** ([openapi.json](../contracts/generated/openapi.json), `0` route demo/sandbox) tự sinh từ Zod; bộ đệm danh mục bài học `O(1)` TTL `30s`, hỗ trợ tiêu đề `WAVE_FORMAT_EXTENSIBLE` (`0xFFFE`), rào chống chèn mã SVG & bộ đệm LRU `512` mục tài nguyên công khai, che giấu `Cookie`/`Set-Cookie` & khóa bí mật trong nhật ký `log-scanner.ts`, hạn mức công bằng theo tài khoản chống lỗi `429` mạng NAT dùng chung, truyền phát âm thanh phân mảnh `Range`/`ETag` giới hạn bộ nhớ, báo cáo tiến bộ một lượt `O(N)`, gợi ý bài học một lượt `O(E + S)` (`~50×–150×` nhanh hơn) & nhận diện truy vấn lọc âm cuối/cặp `hỏi–ngã`/từ vùng miền, thu gọn định kỳ có biên `pruneExpiredAuthArtifacts` (`take: 500`), quét thu hồi chủ động bộ đệm hạn mức qua nửa đêm `Asia/Ho_Chi_Minh` `sweepStaleVnDayDailyPathCaches`, lọc sạch ký tự xuống dòng tiêu đề thư SMTP `sanitizeMailHeaderField`, hạn ngạch `consumeQuota` thu hồi xô hết hạn `O(1)` (`maxKeys = 10.000`), trần `consumedMfaTokens <= 10.000`, bảng kế hoạch `PracticePlanPanel` đủ 10 nhóm âm, đếm ngược OTP `60s` `AdultAuthPanel`, phím tắt duyệt hàng đợi `J/K/Space/X` & xuất CSV chống chèn công thức trên `/workspace`, telemetry bộ nhớ Worker không PII, khởi tạo quản trị viên qua CLI `npm run admin:create`; khóa tạm tài khoản `423 ACCOUNT_LOCKED`, kiểm định biên subchunk `RIFF/WAV` chống fuzz, hàng rào đọc quá hạn `30` ngày toàn diện, trần đọc luồng Worker `512 KiB`, sở hữu 100% RBAC, `FOR UPDATE + dataEpoch`, Leitner 5 hộp & Needleman–Wunsch.
  - **Tầng 3 (PostgreSQL 17 `27` Prisma Models + Redis 7 + S3Proxy)**: **`27` bảng/mô hình dữ liệu quan hệ** (+ migration `perf_composite_indexes`, gồm cả `DailyProgress`, `ReviewItem`, `VoiceSample`, `DatasetRelease`, `DeletionTombstone`); payload hàng đợi Redis `0` PII / `0` URL lưu trữ.
  - **Tầng 4 (Python Speech `:8001` & Hybrid AI `:8002`)**: `:8001` chạy ngoại tuyến 100% bộ chấm âm vị chính **`wav2vec2-vi-north-pron-v2` (`int8` ONNX phi khóa `1.59×` · Bộ đệm `@lru_cache(2048)` CTC G2P · Vòng đệm đo lường `/ready` `maxlen = 128` · Giải mã WAV đa định dạng `5.1×` · `DSP v2.1` + Khử vang Lớp học, Nhịp điệu Câu nói & Hình dạng `F0` 6 Thanh `v2.9.0`, `503 MODEL_BUSY`, `0` PyTorch runtime)** hợp nhất cho cả 5 trò chơi giọng nói + `/hoc` + `/voice-lab` kèm `PhoWhisper` (`14` mô hình ghim SHA-256, `promptUsed: false`) dự phòng; `:8002` có tường lửa `ChildDataFirewall` (`childZeroCloudTransfer = true`).

---

### Slide 5: Khóa Bi quan `FOR UPDATE`, Hàng rào `dataEpoch` & 6 Đạo luật Việt Nam
- **Nội dung chính**:
  - Mọi giao dịch trên hồ sơ trẻ đều khóa dòng `SELECT id FROM "ChildProfile" WHERE id = $1::uuid FOR UPDATE`.
  - Thu hồi đồng ý tăng `dataEpoch` đơn điệu (`+1`), chặn tức thì mọi upload đang bay hoặc worker trả kết quả muộn (`canFinalizeResult`), đồng thời kích hoạt `CleanupTask` ([privacy-races.json](../evidence/privacy-races.json)).
  - Đối chiếu trực tiếp **6 văn bản pháp luật (`10 GREEN_PASS`, `0 RED_FIX_NOW`)**: Luật BVDLCN `91/2025/QH15` (Điều 24), Nghị định `356/2025/NĐ-CP`, Luật Trẻ em `102/2016/QH13` (đồng thuận riêng trẻ `7–8` tuổi), Luật An ninh mạng `24/2018/QH14` & `116/2025/QH15`, và Luật CNCNS/TTNT `134/2025/QH15`.

---

### Slide 6: Bộ Chấm Âm Vị `wav2vec2-vi-north-pron-v2` (`int8` ONNX · `DSP v2.1`) Đối sánh Trực tiếp `PhoWhisper`
- **Nội dung chính**:
  - **Kiến trúc Âm học – Âm vị Bắc Bộ ([eval-final.md](../ai/eval-final.md), [registry.json](../../models/registry.json))**: Khắc phục thiên kiến tự sửa lỗi của mô hình ngôn ngữ BPE bằng bộ phân tích G2P **`48` âm vị CTC miền Bắc**, đầu phân loại 6 thanh **`NorthernToneHead`** hợp nhất quỹ đạo **`1D-Viterbi F0` 5 chiều** (`mean, slope, curvature, min_pos, glottal_drop`), chuẩn hóa thanh đạo mù mục tiêu **`Child-VTLN`** (bách phân vị thứ `85` của $F_0$ hữu thanh) và chấm **`Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1`** (cầu nối thanh hầu `[ʔ]` cho thanh `ngã`, `SBER 4.3–7.8 kHz` cho `s/x`, đảo dấu locus âm cuối trên nguyên âm tròn môi sau & `LPC-8 F3-F2 velar pinch` cho `-p/-t/-c/-m/-n/-ng`) cùng quy hoạch động `analyzeVietnameseUtteranceAlignment` (Needleman–Wunsch).
  - **Kết quả kiểm thử giữ lại đóng băng mù (`804` câu `test.jsonl` / `20` người đọc độc lập & `126` ca `test_eval.jsonl` bất giao người nói & họ từ)**:
    - Độ lỗi âm vị **`PER = 9.95%`** (`0.0995` trên `15.575` âm vị) và độ chính xác 6 thanh Bắc Bộ **`Tone Acc = 91.25%`** (`5.152` âm tiết).
    - Phát hiện phát âm sai tổng thể **`overallMispronunciationF1 = 0.8986`** (**`+19.05 pp`** vượt `PhoWhisper` `0.7081`, **`overallAccuracy = 88.89%`** vs `62.70%`, kiểm định cặp **McNemar `35` thắng : `2` thua**).
    - Chi tiết từng nhóm âm vị & miền giọng: **`l/n F1 = 1.0000`**, **`tr/ch F1 = 1.0000`**, **`final_coda F1 = 0.9231`** (`+24.22 pp` vs `0.6809` Whisper), **`s/x F1 = 0.8571`** (`+26.89 pp`), **`tone F1 = 0.8163`** (`+13.77 pp`), **`adult_clean F1 = 0.9067`** (`+17.25 pp`), **`child_vtln F1 = 0.8889`** (`+20.60 pp`).
    - Kiểm soát an toàn sư phạm, Bộ đệm `@lru_cache(2048)` CTC G2P, Vòng đệm Đo lường `/ready` `maxlen = 128`, Giải mã WAV Đa Định Dạng `5.1×`, Khử vang Lớp học, Nhịp điệu Câu nói & Hình dạng Đường nét `F0` 6 Thanh `v2.9.0` & Cổng Phát hành Mù: giải mã nhanh WAV `24-bit` / `float32` / `32–48 kHz` FIR Blackman `31-tap` không qua PyAV (`5.1×`) cùng chuỗi `condition_browser_mic_16k` (khử xung `< 8 ms` + lọc hài nguồn SMPS `50/60 Hz` `1..5×` + cổng Wiener nhiễu quạt `< 4.2 kHz` + liftering khử đuôi vang lớp học có điều kiện `RT60_est >= 240 ms` + hồ đệm nháp `F0` luồng `-78.9%` RAM + đo nhịp điệu câu nói `< 0.15 ms` `compute_utterance_prosody` & nhãn hình dạng `F0` 6 thanh không đổi phán quyết `syllableContourShapes` + HPF `70 Hz` + AGC mềm + Limiter `1 dB`) giữ tuyệt đối `0/94` sai khác `0.000000` trên mẫu sạch `val` & `val_eval` đồng thời phục hồi giọng nhỏ + xung & nhiễu nguồn SMPS lên `F1 = 0.8687`, nhiễu quạt `18 dB` lên `F1 = 0.8317` và vang lớp học `350 ms` từ `0.7788 → 0.8491`; tỷ lệ khen nhầm **`falsePraiseRate = 1.59% <= 15%`** (`1/63` ca); cổng phát hành mù giữ nguyên `calibration.json` (`SHA-256 = 30e483c2...`) & `tone_classifier.onnx` (`SHA-256 = 8190cd7a...`).

---

### Slide 7: Tối ưu Độ trễ CPU ONNX (`29.87 ms` / `46.43 ms` · Tăng tốc Lô CTC `v2.2` `3.4×–3.9×` · ONNX Phi Khóa `1.59×`), `Zero-PyAV 0.341 ms` & `PhoWhisper`
- **Nội dung chính**:
  - **Suy luận ONNX Runtime CPU `int8` phi khóa & Vector hóa Lô CTC `v2.2` (`0` phụ thuộc PyTorch lúc chạy, `161/161` Python speech unit tests + `47/47` Python script tests)**:
    - **`POST /pronunciation/score`** (phân tích đầy đủ 3 phần âm tiết + gợi ý khẩu hình): **`P50 = 29.87 ms`** (`P95 = 42.55 ms`).
    - **`POST /pronunciation/quick`** (`<= 1.5s`, bắt 3 thẻ từ rơi `/mua-chu`): **`P50 = 46.43 ms`** (`P95 = 51.45 ms`), kết hợp hàm tiến CTC theo lô `ctc_forward_log_likelihood_batch` và cắt tỉa ứng viên Tầng 1 (`Levenshtein <= 2`) giúp **tăng tốc `3.4×–3.9×`** dưới tải đa ứng viên (`0.0000` sai lệch điểm số).
  - **Giải mã âm thanh trên RAM & Nhánh Dự phòng Giải mã Tự do `PhoWhisper` (`14` mô hình ghim SHA-256)**:
    - Luồng **`Zero-PyAV RIFF PCM 16 kHz`** giải mã trong **`P50 = 0.341 ms`** (`34.01×` nhanh hơn PyAV); cổng `Silero VAD` 1 lượt từ chối nhiễu trong `8.4 ms`.
    - Duy trì `14` mô hình `PhoWhisper` WiSE-FT (`phowhisper-base-vi-5stage-v4` $\alpha^*=0.35$ đạt `77.59%` clean/Opus, `7/7` cặp âm, và `phowhisper-small-vi-5stage-v3` $\alpha^*=0.50$ đạt `83.62%` clean / `65.61%` 5 Bậc; thực nghiệm tách biến V42 `N = 420` đạt `58.57%`, [v42-latency-and-recognition-benchmark.json](../overnight/20261208/v42-latency-and-recognition-benchmark.json)) cho câu kể chuyện mở với `SPEECH_FALLBACK_WHISPER=1` và `calibrated = false`.

---

### Slide 8: 5 Trò chơi Giọng nói Hợp nhất ONNX (`/mua-chu` Adaptive WordRain 2.0, `/non-la-jump`, `G1..G3`) & DSP
- **Nội dung chính**:
  - **Sân chơi Phản xạ Giọng nói 60fps `/mua-chu` (Adaptive `WordRain 2.0`)**: Nạp động thẻ đến hạn ôn tập & nhóm âm được phụ huynh ghim từ PostgreSQL (`GET /v1/children/:id/review-queue`), bắt từ rơi `<= 1.5s` qua `/pronunciation/quick` (`P50 = 46.43 ms`), cập nhật trực tiếp hộp Leitner khi nổ sao, tích hợp công tắc tắt chuông, `prefers-reduced-motion` và vòng ôn giỏ thẻ trọng tâm.
  - **Đường ống DSP Trình duyệt Zero-Lag**:
    - **Mở thu Micro tức thì `0 ms`** sau `getUserMedia()`, **`0 Hz` React telemetry churn khi nghỉ/chấm**, và thu **`Lossless 16 kHz PCM WAV (17-tap Hann-Windowed Sinc FIR, +5.67 dB dải 4.0–7.6 kHz)`** bảo toàn phổ tần cao cho phụ âm xát & âm cuối ([v40-pcm16k-vs-opus32k-ablation.json](../overnight/20261208/v40-pcm16k-vs-opus32k-ablation.json)).
    - **`PcmPreRollRingBuffer` `350 ms`** giữ trọn phụ âm đầu + **McLeod Pitch Method (`NSDF 85–520 Hz`)** chuẩn hóa bán âm thích nghi người nói + **Gương giọng nói 1 chạm (`Mẫu → nghỉ 280ms → Bé`)**.
  - **Toàn bộ 5 Trò chơi Giọng nói (`G1..G5`) hợp nhất trên ONNX `wav2vec2-vi-north-pron-v2` & Chống Cày điểm**: `/mua-chu` *Mưa Chữ*, `/non-la-jump` *Nón Lá Vượt Đồng* (tích hợp cổng đồng ý thu âm + 5 bộ bài cặp tối thiểu đơn âm), `G1` **Phi Đội Nón Lá 4D**, `G2` **Vườn Pha Lê 6 Thanh** và `G3` **Truyện Kể Phân Nhánh 4D**, đi kèm **trần chống cày điểm phía máy chủ (`<= 150 XP` & `<= 20 phút`/ngày/nguồn + giới hạn `60 req/phút`)**.

---

### Slide 9: Góc Phụ huynh `/phu-huynh` (`0` `%`), Thẻ 5 Phút Tối Nay, Phiếu A4 Không PII & Não bộ Ngôn ngữ Cục bộ 10k
- **Nội dung chính**:
  - **Góc Phụ huynh Định tính `/phu-huynh` (`0` ký hiệu `%`)**: Biểu đồ **`DailyProgress` 7 ngày (`recentDays` neo theo `Asia/Ho_Chi_Minh`)**, thẻ tổng kết định tính ***Nhịp đồng hành 7 ngày & Giỏ thẻ nhớ lâu***, thẻ hướng dẫn thực hành gia đình ***Gợi ý 5 phút tối nay cùng con*** tích hợp **nghe giọng mẫu miền Bắc `16 kHz` 1 chạm + công tắc chậm `0,8×`**, hộp kiểm đồng ý thu âm chủ động, **ghim 1 chạm `1–3` nhóm âm vị trọng tâm** đồng bộ thẳng sang `/hoc` và `/mua-chu`, **4 bậc thành thạo tiếng Việt** trên lưới 10 nhóm âm vị, khay **nghe chậm `0,8×` & xác nhận bất biến (`idempotent`) các lượt thu `UNCLEAR`**, và bản in **Phiếu Tóm tắt Tuần chuẩn A4 gấp đôi hoàn toàn không chứa PII** (`0` biệt danh trẻ, `0` nhãn dân tộc nhạy cảm).
  - **Báo cáo 14 Ngày (`/report`) & Gợi ý Bài học (`/recommendations`)**: Nhóm ngày chuẩn múi giờ `Asia/Ho_Chi_Minh` trực tiếp trong PostgreSQL, trả `{ numerator, denominator, value: null }` khi mẫu số bằng `0`, hợp nhất qua `effectiveObservation()` không cộng trùng, truy vấn gợi ý `P95 = 24.16 ms`.
  - **Não bộ Ngôn ngữ Cục bộ `speakup-vi-10k-brain-v1` (`7.16 MiB < 8 MiB`, `10.493` mẫu, `0.64 ms/truy vấn`)**: 6 đầu phân loại `STE-FP16 QAT` đạt `100.0%` trên truy vấn/ý định (`queryTestAcc = 1.0000`), phục vụ tìm kiếm ngữ nghĩa & gợi ý biên tập bài học Zero-PII.
- **Hình/Bảng minh họa**: Ảnh chụp Ma trận 10 nhóm âm vị & Phiếu tuần A4 trên Góc Phụ huynh (`v40_20_guardian_phoneme_matrix_10.png`).

---

### Slide 10: Phòng Thu Mẫu Auto-QC `/quan-tri/thu-mau`, Tinh gọn 3 Vai trò & Master Admin CMS Tổng 360°
- **Nội dung chính**:
  - **Phòng Thu Mẫu Giọng Nghiên cứu `/quan-tri/thu-mau` (`VoiceSample` & `DatasetRelease`)**: Hỗ trợ Cộng tác viên & Quản trị viên thu mẫu `16 kHz mono PCM WAV` với tổng hợp thống kê trên **`5.000` bản ghi**, **Auto-QC phòng thu tức thời** (`snrDb`, `clippingRatio`, `activeSpeechMs`), **công tắc tự chuyển cặp kế tiếp**, **bộ lọc người đọc Bước 3 & lọc cặp từ chưa thu âm**, **nút nghe giọng mẫu miền Bắc chuẩn**, **kiểm chứng âm vị ONNX 1 chạm & kiểm tra nhất quán ONNX theo lô phiên thu 1 chạm** (`thu-mau.batch-verify-btn`), thanh theo dõi tiến độ **`X / 100 cặp từ đã thu`**, xác nhận đồng thuận bắt buộc và đóng gói xuất bản bộ dữ liệu chia tách **bất giao người đọc `60/20/20` (`train/val/test`)** sẵn sàng cho tái hiệu chuẩn IRB.
  - **Tinh gọn 3 Vai trò Thực tế (`PARENT`, `CONTENT_EDITOR`, `ADMIN`)** & khởi tạo quản trị viên an toàn qua CLI `npm run admin:create` (kèm Email OTP / TOTP 2FA, `0` tài khoản demo cứng).
  - **Master Admin CMS Tổng 360° (`/workspace/admin`)**: Quản lý tài khoản, kho `2.606` bài 5 Bậc, hồ sơ 360° từng bé bằng **3 truy vấn SQL gộp `$queryRaw` độ phức tạp `O(1)`** lọc chặt theo `dataEpoch`, phát lại âm thanh `no-store` có ghi vết `AuditEvent` bất biến và giao diện Sáng/Tối đạt WCAG 2.2 AA.

---

### Slide 11: Ứng dụng Di động Đa nền tảng (Expo RN Parity & iOS CI `\$0`)
- **Nội dung chính**:
  - Xây dựng trên Expo SDK 57 / React Native 0.86 dùng chung `@speakup/contracts`, bảo vệ quyền riêng tư cấp hệ điều hành qua `withLocalPrivacy.cjs` (`allowBackup = false`, JWT chỉ giữ trong RAM).
  - Đồng bộ chuẩn TypeScript `5.9` & `6.0`, mục tiêu chạm `>= 48dp` (`hitSlop: 4dp`), phân loại mã lỗi HTTP qua proxy ngược không trả JSON, thông báo tiếng Việt điềm tĩnh OTP/xác thực/tải tệp, ghi chú phương ngữ tối nay `dialectNoteVi`, đếm ngược `60s` gửi lại OTP & lọc dán mã `OtpCodeInput`, khóa chặt cổng phụ huynh `ParentGatePrompt` kèm tiến độ đọc màn hình `accessibilityValue` (`0` `%`) trong phiên trẻ & tự khóa khi xuống nền `AppState`, sắp xếp nhãn dán đã mở lên trước `StickerAlbumCard`, đồng bộ khích lệ nhịp truyện `G3`, đồng bộ đồng hành 10 nhóm âm/phương ngữ, viên chọn nhánh truyện tương tác `storyBranches` trên `G3` (`>= 52dp`), bộ đệm danh mục bài chơi & bộ bài luyện công khai không dữ liệu định danh `offline-catalog-cache.ts` (`TTL 24h`), khôi phục micro 1 chạm sau ngắt cuộc gọi/âm thanh (`recoverAfterAudioInterruption`), nhãn âm vị học đường `formatVietnameseG2pUnitDisplay`, thẻ **`Lộ trình hôm nay` (`MobileDailyPathPanel` đủ `LESSON | WORD_RAIN | NON_LA_JUMP`, tốc độ thật `0,78×`/`0,8×`, vòng *Ôn lại từ chưa tròn* `+5` hạt nắng & bắt chữ/vượt chướng ngại giọng nói)**, khay Phụ huynh duyệt lượt `UNCLEAR` chậm `0,8×` trực tuyến trên RAM, thẻ **`MobileTonightPlanCard` (phát 10 cặp mẫu Bắc `16 kHz` 1 chạm + `0,8×`)**, hàng đợi lượt học chỉ giữ trên RAM chống đua **`MobilePendingDailyTurnQueue`**, 10 nhóm âm vị, lộ trình 5 Bậc, song giọng Bắc – Nam, cả 3 Game `G1/G2/G3` ở chế độ `VOICE_AI_LIVE`, xóa sạch tệp ghi âm tạm trong khối `finally` bằng khóa tuần tự `voiceTurnSeqRef` (**`142/142` bài kiểm thử Mobile `PASS`**, `0` cảnh báo `expo lint`).
  - Quy trình phát triển iOS trên máy Windows với chi phí `\$0` ([ADR 0007](../adr/0007-github-private-ios-ci.md)): `npm run check:prepush` → GitHub Actions macOS (`xcodebuild CODE_SIGNING_ALLOWED=NO`) → `.ipa` → ký cục bộ Sideloadly.

---

### Slide 12: Lưu trữ Hạn định 30 Ngày (`HEAD 404`) & Chống Hồi sinh Sau Restore
- **Nội dung chính**:
  - Bộ lập lịch retention dùng khóa tư vấn `pg_try_advisory_xact_lock(4902)` + `ChildProfile FOR UPDATE` tự động thu hồi âm thanh quá hạn `AUDIO_RETENTION_DAYS` (`30` ngày) và xác minh `HEAD 404` kèm kiểm tra lặp sau 60 giây, kết hợp **hàng rào chặn đọc quá hạn 30 ngày ngay lúc truy vấn** trên toàn bộ `getAttempt`, `streamAttemptAudio`, `reviews`, `legacyProgress`, `progressReport` và `adminChildDetail360`.
  - Quy trình sao lưu bao gồm kho mẫu `speakup_voicesamples`; khi khôi phục cơ sở dữ liệu cô lập bắt buộc chạy bước **Post-Restore Reconciliation & Purge** đối chiếu với **Tombstone Ledger (`DeletionTombstone`)** trước khi mở lưu lượng HTTP/Worker ([backup-retention.md](../architecture/backup-retention.md)).

---

### Slide 13: Kiểm thử Định lượng (`19/19` Cổng `defense-preflight`), 4 Lớp Bằng chứng & HTTPS Sản xuất
- **Nội dung chính**:
  - Phân tách nghiêm ngặt **4 lớp bằng chứng (`E-1` `fake-provider`, `E-2` `real-model open/disjoint benchmark`, `E-3` `browser & Android APK 0.4.0 live E2E`, `E-4` `clinical child-speech field benchmark = NOT_VERIFIED`)**.
  - Hệ thống cổng kiểm định tự động xanh 100%: **`19/19` cổng `scripts/defense-preflight.ts`** (bao gồm `PF-06` `98` OpenAPI / `46` tickets và **`PF-19`** xác thực SHA-256 trọn bộ đồ thị ONNX `wav2vec2-vi-north-pron-v2` & `F1 = 0.8986`), **`407/407` bài kiểm thử Monorepo**, **`142/142` bài kiểm thử Mobile**, **`161/161` bài kiểm thử đơn vị Python ONNX/DSP (+ `47/47` bài kiểm thử kịch bản Python)**, **`18/18` khung nhìn E2E Desktop & Mobile qua 9 tuyến (`LCP 32.6–528 ms`, `0` lỗi console)**, **`10/10` cổng Chrome Layout (`--strict`)** và kiểm toán `2.606/2.606` bài `audit-content.ts --strict`.
  - Triển khai sản xuất HTTPS cô lập tài nguyên trực tuyến tại **https://speakup.160-250-133-168.sslip.io** ([vps-runbook.md](../ops/vps-runbook.md)).

---

### Slide 14: Trình diễn Hệ thống Trực tiếp — Live Demo 7 Phút (Xác thực Thật · Zero Demo Mode)
- **Nội dung chính**:
  - Trình diễn trực tiếp khép kín trên cụm dịch vụ sản xuất thật (cục bộ hoặc trực tuyến tại https://speakup.160-250-133-168.sslip.io, tuyệt đối không dùng trang `/defense-demo` hay dữ liệu giả lập):
    1. **Trang chủ `/` & `/voice-lab` (`0:00–1:00`)**: Thử nhanh 8 nhóm đối âm tiếng Việt + mặt cắt thanh đạo `SagittalVocalTractCoach`, đăng nhập tài khoản Phụ huynh xác thực thật tại `/workspace`.
    2. **Lộ trình Học Hằng ngày `/hoc` (`1:00–2:45`)**: Xem 3 Micro-Quests, *Giỏ thẻ nhớ lâu* **Leitner 5 Hộp** & **Humane Streak**; thu âm thật *"nón lá"* vs *"lón lá"* xem tô màu **3 phần `Âm đầu · Vần & Âm cuối · Thanh điệu`** (`29.87 ms` ONNX) & bấm **`So sánh chậm 0,8× (Mẫu → Con)`**; mở ghi chú tiếng mẹ đẻ vùng cao Zero-PII (`ETHNIC_MINORITY`).
    3. **Adaptive `WordRain 2.0` `/mua-chu` & 5 Game Giọng nói (`2:45–4:15`)**: Chơi trực tiếp *Mưa chữ* nạp thẻ đến hạn & nhóm âm ghim (`/pronunciation/quick` `46.43 ms`, vòng ôn giỏ thẻ), lướt `/non-la-jump` + `G1/G2/G3` và mở Sổ Nhãn Dán 12 Huy Hiệu.
    4. **Góc Phụ huynh `/phu-huynh` (`4:15–5:30`)**: Bấm **ghim `1–3` nhóm âm trọng tâm**, nghe chậm `0,8×` & xác nhận bất biến lượt thu `UNCLEAR`, xem 4 bậc thành thạo, Phiếu Tóm tắt Tuần A4 (`0` `%`) và thử thu hồi đồng ý (`dataEpoch + 1`).
    5. **Quản trị `ADMIN` (OTP 2FA), `/quan-tri/thu-mau` & CMS 360° (`5:30–7:00`)**: Thu mẫu `VoiceSample` `16 kHz WAV` xem **Auto-QC tức thời** (`snrDb`, `clippingRatio`, `activeSpeechMs`) + kiểm chứng ONNX 1 chạm + tiến độ **`X / 100 cặp từ đã thu`**, xuất gói `60/20/20` bất giao người đọc và kiểm tra `/workspace/admin`.

---

### Slide 15: Kết luận Đóng góp, Ma trận Giới hạn Trung thực (`NOT_VERIFIED`) & Lộ trình IRB
- **Nội dung chính**:
  - Công bố chủ động 4 giới hạn trung thực ([limitations-matrix.md](limitations-matrix.md)):
    1. **Biên dữ liệu trẻ em thực địa (`G5-01`, `G5-03 = NOT_VERIFIED`)**: Tuân thủ pháp luật & đạo đức nghiên cứu (`childConsentFieldDataUsed = false`); `wav2vec2-vi-north-pron-v2` được hiệu chuẩn trên tập giữ lại bất giao người đọc `val_eval`, còn nhánh `PhoWhisper` giữ `calibrated = false`.
    2. **Docker WSL cục bộ (`BLOCKED`)**: Đã thay thế hoàn chỉnh bằng hạ tầng Windows Portable thật 100% và Docker Compose HTTPS trên máy chủ VPS sản xuất.
    3. **Thiết bị vật lý iOS / Bluetooth thực địa (`PARTIAL`)**: Đã kiểm chứng APK Android `0.4.0` trên AOSP API 36 & CI `.ipa`.
    4. **Giới hạn xóa vật lý ổ cứng (`PARTIAL`)**: S3 `HEAD 404` + `Tombstone Ledger` chứng minh xóa triệt để mức API/CSDL, không tuyên bố quá mức là xóa từ tính cấp pháp y trên SSD.
  - **Hướng phát triển**: Phối hợp trường mầm non/tiểu học (bao gồm vùng dân tộc thiểu số) & chuyên gia âm ngữ triển khai thu mẫu giọng trẻ có phê duyệt Hội đồng Đạo đức (IRB) theo Điều 24 Luật `91/2025/QH15` ngay trên `/quan-tri/thu-mau`, tái hiệu chuẩn `calibration.json` theo lứa tuổi và mở rộng G2P phương ngữ Trung – Nam.
