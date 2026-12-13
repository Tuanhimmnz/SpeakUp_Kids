# Đề cương Chi tiết 15 Slides Bảo vệ Đồ án Tốt nghiệp — SpeakUp Kids (`G6-02` · V42)

Tài liệu này cung cấp cấu trúc **15 slides chuẩn hóa (tỷ lệ Widescreen `16:9`)** cho bài thuyết trình bảo vệ đồ án tốt nghiệp (thời lượng trình bày slide: **12–14 phút**, kết hợp **5–7 phút** trình diễn trực tiếp theo [demo-runbook.md](demo-runbook.md)), đồng bộ 1:1 với tệp trình chiếu PowerPoint đã xuất bản tự động tại `docs/thesis-report/Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx` và cuốn Thuyết minh 6 Chương tại [00-TIEN-DO-THUC-HIEN-DU-AN.md](../thesis-report/00-TIEN-DO-THUC-HIEN-DU-AN.md).

Mọi số liệu, sơ đồ và tuyên bố trên slide đều đối chiếu chính xác với [Đề cương triển khai v2](../proposal/SpeakUp_Kids_Proposal_v2.md), [ADR 0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md), [Thiết kế hệ thống](../architecture/system-design.md), [Báo cáo Benchmark ASR](../ai/benchmark-report.md) và [Ma trận giới hạn](limitations-matrix.md).

---

## Tổng quan Cấu trúc 15 Slides Bài thuyết trình

| Slide | Tiêu đề Slide | Thời lượng | Trọng tâm Cốt lõi |
|---|---|---|---|
| **Slide 1** | Trang bìa, Hệ sinh thái 4D & Tuyên bố định vị đạo đức | 0:45 | Định vị công cụ giáo dục phi lâm sàng, `0` `%` trên bề mặt trẻ, pipeline thật 100% |
| **Slide 2** | Bài toán luyện nói tại nhà & Kiến trúc Sư phạm Hai Bề mặt | 0:55 | Kho Bé 5 Thế Giới, Sổ nhãn dán 12 huy hiệu tương tác; điểm AI ẩn mặc định khi bé luyện |
| **Slide 3** | Giáo trình Tiếng Việt 5 Bậc (`2.622` Bài `APPROVED`) & Đa Phương Ngữ | 1:00 | Lộ trình `STAGE_1..STAGE_5` (`2.606` công khai), `3.223` WAV `16kHz`, `320` song giọng Bắc–Nam, `56` truyện nhánh |
| **Slide 4** | Kiến trúc Tổng thể 4 Tầng & `90` Thao tác Hợp đồng OpenAPI | 1:00 | Tách biệt Node.js (`:4000`) ↔ Python ASR (`:8001`, `promptUsed: false`) ↔ Hybrid AI (`:8002`) |
| **Slide 5** | Khóa Bi quan `FOR UPDATE`, Hàng rào `dataEpoch` & 6 Đạo luật VN | 1:00 | Thu hồi đồng ý tức thì chống race condition; tuân thủ Luật `91/2025/QH15`..`134/2025/QH15` |
| **Slide 6** | Vòng đời Phiên, Needleman–Wunsch & Đối chiếu `wordLogProbs` V42 | 1:00 | `Child-VTLN` (`245–540 Hz → 232 Hz`) + `wordLogProbs`: `+10.00 pp` Child-VTLN (`55.24%`), Overall `58.57%` (`N=420`) |
| **Slide 7** | Zero-PyAV `0.341 ms`, Fast-Partial `104.88 ms` & GPU `PhoWhisper` | 1:15 | Giải mã nhanh gấp `34.01×`, cửa sổ Mel động `400` frames `< 110 ms` + `14` mô hình WiSE-FT |
| **Slide 8** | Kiến trúc Zero-Lag, DSP `MPM/NSDF` 60fps & 3 Game Giọng nói 4D | 1:10 | `0 ms` mic onset, `0 Hz` idle React churn, `Lossless 16 kHz PCM FIR` (`+5.67 dB`), `PcmPreRoll` `350ms` |
| **Slide 9** | Báo cáo 14 Ngày (`/report`), Gợi ý Có lý do & Não bộ 10k 6 Đầu | 0:55 | Tử số/mẫu số `Asia/Ho_Chi_Minh`, `effectiveObservation`, `vi_10k_brain_v1` `< 8 MiB` |
| **Slide 10** | Tinh gọn 3 Vai trò & Master Admin CMS Tổng 360° (Truy vấn `O(1)`) | 1:00 | Quản trị tổng hợp tài khoản, học liệu 5 Bậc, hồ sơ 360° bé + `AudioAccessAudit` + Dark Mode |
| **Slide 11** | Ứng dụng Di động Đa nền tảng (Expo RN Parity & iOS CI `\$0`) | 0:55 | Đồng bộ 5 Bậc + 3 Game `VOICE_AI_LIVE` + Song giọng Bắc–Nam, `53/53` test PASS |
| **Slide 12** | Lưu trữ Hạn định 30 Ngày (`HEAD 404`) & Chống Hồi sinh Sau Restore | 0:55 | `pg_try_advisory_xact_lock`, `CleanupTask` và đối chiếu `Tombstone Ledger` |
| **Slide 13** | Chiến lược Kiểm thử Định lượng (`19/19` Cổng) & 4 Lớp Bằng chứng | 0:55 | Tách bạch `E-1..E-4`, `10/10` Chrome Layout `--strict`, `defense-preflight` |
| **Slide 14** | Trình diễn Hệ thống Trực tiếp — Live Demo 8 Bước (`6p45s`) | 6:00 | Thực thi trực tiếp theo [demo-runbook.md](demo-runbook.md) + dự phòng B1/B2 |
| **Slide 15** | Ma trận Giới hạn Trung thực (`NOT_VERIFIED`) & Hướng Phát triển | 0:55 | Công bố trung thực `G5-01`, `G5-03 = NOT_VERIFIED` và lộ trình thử nghiệm có IRB |

---

## Chi tiết Nội dung Từng Slide

### Slide 1: Trang bìa, Hệ sinh thái 4D & Tuyên bố Định vị Đạo đức
- **Nội dung chính**:
  - Tên đề tài: **SpeakUp Kids — Hệ thống Hỗ trợ Luyện nói Tiếng Việt 5 Bậc tại Nhà tích hợp Mô hình PhoWhisper Cục bộ, Trò chơi Tương tác Giọng nói 4D và Quản trị Tổng 360°**.
  - Khung tuyên bố đạo đức ngay trang đầu:
    - **Không chẩn đoán y khoa / rối loạn ngôn ngữ**; **không tuyên bố hiệu quả điều trị**.
    - **Không chấm phần trăm phát âm đúng (`%`)** trên bề mặt trẻ; bảng kết quả AI ẩn mặc định khi bé đang luyện.
    - Toàn bộ hệ thống vận hành trên pipeline thật 100%, giữ nguyên `calibrated = false` và phân tách minh bạch 4 lớp bằng chứng (`E-1` → `E-4`).
- **Hình/Bảng minh họa**: Ảnh chụp Trang chủ Thế giới Quần Đảo 4D (`v30_01_guest_home_4d.png`) và Mascot Chích Bông 4D.

---

### Slide 2: Bài toán Luyện nói tại Nhà & Kiến trúc Sư phạm Hai Bề mặt
- **Nội dung chính**:
  - **Hạn chế của các công cụ hiện có**: Dừng ở từ đơn rời rạc thiếu chiều sâu ngữ âm; lạm dụng điểm `%` từ ASR người lớn gây hiểu lầm lâm sàng; thiếu công cụ nghe đối chiếu Mẫu → Bé và quản trị học liệu tập trung.
  - **Giải pháp Hai Bề mặt của SpeakUp Kids**:
    - Bề mặt Trẻ (`?view=child`): **Kho Bé 5 Thế Giới** (`4×2` gọn `1.00` màn hình), Bản đồ 5 Đảo 4D, Phòng Khẩu hình sinh học có Gương soi camera cục bộ, 3 Game giọng nói 4D và **Sổ Nhãn Dán 12 Huy Hiệu Tuổi Thơ Việt Tương Tác** hoàn toàn không hiển thị `%` hay từ ngữ chê trách.
    - Chế độ Phụ huynh đồng hành 1 chạm: ẩn mặc định kết quả trong lúc bé nói; khi phụ huynh bấm kiểm tra mới mở dải sao vàng khích lệ (`10/10 điểm · 5/5 Sao`), gióng hàng âm tiết và trình phát nghe lại.
- **Hình/Bảng minh họa**: Ảnh chụp Phòng Khẩu Hình 4D (`v30_03_practice_mouth_4d.png`).

---

### Slide 3: Giáo trình Tiếng Việt 5 Bậc (`2.622` Bài `APPROVED` / `2.606` Công khai) & Đa Phương Ngữ
- **Nội dung chính**:
  - Phân tầng ngữ âm học tiếng Việt qua **5 Bậc khoa học** (`2.606` bài công khai phủ đều 30 chủ đề + `16` bài chuẩn kiểm chứng CMS = **`2.622` bài `APPROVED`**):
    1. `STAGE_1` (`364` bài): Khẩu hình, luồng hơi & âm tiết nền (+ Khởi động môi lưỡi `MouthGym 30s`).
    2. `STAGE_2` (`598` bài): Từ đơn & `350` cặp đối âm tối thiểu 2 chiều phủ **10 nhóm âm vị** (`l/n`, `tr/ch`, `s/x`, `r/d/gi`, `hỏi/ngã`, `ng/ngh`, `c/k/q`, `-n/-ng`, `-t/-c`, `-m/-p`).
    3. `STAGE_3` (`786` bài): Từ ghép & từ láy 2–3 tiếng đa vị trí (+ `320` bài song giọng Bắc – Nam & Đoàn tàu tách tiếng `SyllableTrainMicroDrill`).
    4. `STAGE_4` (`572` bài): Cụm từ & câu khung giao tiếp 3–8 tiếng.
    5. `STAGE_5` (`302` bài): Hội thoại & `56` truyện kể làng quê phân nhánh tương tác bằng giọng nói.
  - Kho đa phương tiện bản quyền sạch: **`3.223` tệp WAV `16 kHz`** (`159` WAV `CC0-1.0` + `378` WAV V30 + `2.536` WAV mở rộng V39–V40 + gói L/N & V37), **`16` mô hình 4D PNG**, **`548+` tranh SVG không chứa thẻ `<text>`**, cùng kho mở rộng **`10.000` mục `VALIDATED`**.
- **Hình/Bảng minh họa**: Bảng phân bố 5 Bậc và ảnh Bản đồ Quần Đảo 5 Bậc 4D (`v30_04_5stage_map_4d.png`).

---

### Slide 4: Kiến trúc Tổng thể 4 Tầng & `90` Thao tác Hợp đồng OpenAPI
- **Nội dung chính**:
  - **Tầng 1 (Web Next.js 16 + Mobile Expo SDK 57)**: Dùng chung hợp đồng `@speakup/contracts`.
  - **Tầng 2 (NestJS `:4000` + BullMQ Worker)**: Bao phủ **`90` thao tác OpenAPI** tự sinh từ Zod; sở hữu 100% RBAC, `FOR UPDATE + dataEpoch`, snapshot phiên, đánh giá NFC & Needleman–Wunsch.
  - **Tầng 3 (PostgreSQL 17 + Redis 7 + S3Proxy)**: `6` chỉ mục tổ hợp V31; payload hàng đợi Redis không chứa lời trẻ hay URL lưu trữ.
  - **Tầng 4 (Python Speech `:8001` & Hybrid AI `:8002`)**: Dịch vụ Speech chạy hoàn toàn ngoại tuyến, không kết nối DB và luôn đặt `promptUsed: false`; dịch vụ AI người lớn có tường lửa `ChildDataFirewall` (`childZeroCloudTransfer = true`).

---

### Slide 5: Khóa Bi quan `FOR UPDATE`, Hàng rào `dataEpoch` & 6 Đạo luật Việt Nam
- **Nội dung chính**:
  - Mọi giao dịch trên hồ sơ trẻ đều khóa dòng `SELECT id FROM "ChildProfile" WHERE id = $1::uuid FOR UPDATE`.
  - Thu hồi đồng ý tăng `dataEpoch` đơn điệu (`+1`), chặn mọi upload đang bay hoặc worker trả kết quả muộn (`canFinalizeResult`), đồng thời kích hoạt `CleanupTask`.
  - Đối chiếu trực tiếp **6 văn bản pháp luật (`10 GREEN_PASS`)**: Luật BVDLCN `91/2025/QH15`, Nghị định `356/2025/NĐ-CP`, Luật Trẻ em `102/2016/QH13` (đồng thuận trẻ `7–8` tuổi), Luật An ninh mạng `24/2018/QH14` & `116/2025/QH15`, và Luật CNCNS/TTNT `134/2025/QH15`.

---

### Slide 6: Vòng đời Phiên, Needleman–Wunsch & Đối chiếu Trọng tâm Âm tiết `wordLogProbs` (`V42`)
- **Nội dung chính**:
  - Máy trạng thái 10 bước của `PracticeAttempt` tách bạch hoàn toàn lỗi kỹ thuật (`NO_SPEECH`, `TOO_QUIET`, `CLIPPED`, hạn mức 20 lượt riêng) khỏi `maxAttempts = 3` lượt hợp lệ của trẻ; bảo vệ chống gửi trùng bằng `Idempotency-Key` + SHA-256.
  - Thuật toán quy hoạch động **`analyzeVietnameseUtteranceAlignment`** chuẩn hóa Unicode `NFC`, tách từng tiếng thành `(Âm đầu, Vần, Thanh điệu 1..6)` kết hợp đối chiếu mù `POST /v1/contrast-scores` (`0/32` thưởng nhầm trên `56` mẫu `L/N`).
  - **Đột phá V42 trên tập `N = 420` mẫu 10 nhóm âm vị (`210 Adult Clean` + `210 Child-VTLN`)**: Chuẩn hóa thanh đạo thích nghi cao độ mù mục tiêu (`245–540 Hz → 232 Hz` bandlimited sinc) + hợp nhất `wordLogProbs` (`0.75 * focusWordMargin + 0.25 * rawMeanMargin` + BPE Lexical-Prior Guard) nâng miền **`Child-VTLN` thêm `+10.00 pp` (`45.24% → 55.24%`, `n10 = 37 vs n01 = 16`, McNemar $p = 0.00549$; Free-Decode `+10.48 pp`, $p = 2.74 \times 10^{-5}$)** và nâng **Toàn tập `N = 420` lên `58.57%` (`246/420`, `+5.71 pp`, `n10 = 53 vs n01 = 29`, $p = 0.01064$, giảm khen nhầm `-5.24 pp` xuống `32.38%`)**.

---

### Slide 7: Giải mã `Zero-PyAV 0.341 ms`, `Fast-Partial 104.88 ms` & Tinh chỉnh GPU `PhoWhisper` (`14` Mô hình)
- **Nội dung chính**:
  - **Tối ưu độ trễ đa tầng V42 trên `:8001`**: Luồng **`Zero-PyAV RIFF PCM 16 kHz`** giảm P50 giải mã từ `11.597 ms` xuống **`0.341 ms` (`34.01×` nhanh hơn)**; cửa sổ Mel động **`400` frames cho `fast_partial=1`** giảm độ trễ thăm dò nhảy game giữa hơi nói xuống **`104.88 ms` Engine P50 (`108.42 ms` HTTP P50, nhanh gấp `~7.5×–8.2×`, `0` thưởng nhầm)**; chấm đầy đủ `3.000` frames không tải giảm xuống **`487.33 ms` (`-35.75 ms`)** và chép lời đoạn ngắn `<= 5s` đạt **`400.13 ms`**.
  - Khắc phục hiện tượng lặp đuôi câu ngắn (`CER = 1.73` trên bản gốc) bằng **`TimestampPreservingWhisperCollator`** + mô phỏng codec micro trình duyệt `PyAV libopus` (`28/40 kbps`) + đóng băng `embed_tokens`/`proj_out` (`lm_head_max_abs_diff = 0.0`) và cổng `TranscriptLeakageError` (`0` rò rỉ văn bản trên `745` mục đánh giá).
  - Nâng cấp **Single-Pass Asymmetric Silero VAD (`360 ms` pre-pad / `260 ms` post-pad, `vad_filter=False`)** kết hợp nội suy không gian trọng số **WiSE-FT** xuyên 2 họ mô hình trên GPU `RTX 3060`:
    - `phowhisper-base-vi-short-v2`: đạt **`94–95/116` (`81.90%`, `CER = 0.0830`)** trên `clean dev` và **`93/116` (`80.17%`, `CER = 0.1198`)** trên `WebM/Opus` mic.
    - **`phowhisper-base-vi-5stage-v4` (WiSE-FT $\alpha^*=0.35$, chạy trực tiếp `:8001`)**: đạt **`90/116` (`77.59%`, `CER = 0.1049`)** `clean dev`, **`90/116` (`77.59%`, `CER = 0.1246`)** `Opus` mic, **`40/77` (`51.95%`, `CER = 0.2186`)** `holdout` mù, **`211/378` (`55.82%`, `CER = 0.1056`, Bậc 5 `0.0371`)** trên 5 Bậc, bác bỏ **`8/8`** nhiễu & **`7/7`** chống giả mạo cặp tối thiểu (`P50 = 432 ms`).
    - **`phowhisper-small-vi-5stage-v3` (WiSE-FT $\alpha^*=0.50$, mô hình thứ `14`)**: lập đỉnh **`97/116` (`83.62%`, `CER = 0.0689`)** `clean dev`, **`92/116` (`79.31%`, `CER = 0.0872`)** `Opus` mic, **`46/77` (`59.74%`, `CER = 0.1732`)** `holdout` mù và **`248/378` (`65.61%`, `CER = 0.1111`)** trên Giáo trình 5 Bậc (`8/8` nhiễu, `6/7` cặp âm).

---

### Slide 8: Kiến trúc Frontend Zero-Lag, DSP `MPM/NSDF` 60fps & 3 Game Giọng nói 4D (`G1 · G2 · G3`)
- **Nội dung chính**:
  - Đường ống xử lý tín hiệu & giao diện Zero-Lag trực tiếp trên trình duyệt (`V40–V42`):
    - **Mở thu Micro tức thì `0 ms`** sau `getUserMedia()` (HTTP chạy ngầm song song + UI `'UPLOADING'` `< 16 ms`), VAD tự dừng theo số âm tiết (`350 / 560 / 840 ms`), thăm dò Worker lũy tiến `[35..240] ms` và **`0 Hz` React telemetry churn khi nghỉ/chấm** (`60fps` DOM/SVG `ref` trên `NonLaRunnerArcade` & `MouthGymWarmup`).
    - **`Lossless 16 kHz PCM WAV (17-tap Hann-Windowed Sinc FIR, +5.67 dB dải 4.0–7.6 kHz)`** chống răng cưa trực tiếp trên WebAudio (dự phòng `Opus 96 kbps`), bảo toàn phổ tần số cao cho phụ âm xát & âm cuối.
    - **McLeod Pitch Method (`NSDF 85–520 Hz`)** nội suy parabol + chuẩn hóa bán âm thích nghi người nói (`12·log2(f0 / f0_median)`).
    - **`PcmPreRollRingBuffer` `350 ms`** giữ trọn phụ âm bật hơi đầu câu + bộ đệm âm mẫu LRU `18` mục tự nhường băng thông khi thu/tải + nút **Gương giọng nói 1 chạm (`Mẫu → nghỉ 280ms → Bé`)**.
  - **3 Trò chơi 4D `VOICE_AI_LIVE` (chấm tức thì trên RAM, không lưu âm thanh thô lâu dài)**:
    - `G1` **Phi Đội Nón Lá 4D** (buồng lái tròn Nón Lá 4D & cổng mây cặp đối lập `nón lá ↔ lá non`).
    - `G2` **Vườn Pha Lê 6 Thanh** (vẽ dải lượn F0 theo từng âm tiết và thắp sáng tinh thể 6 dấu thanh).
    - `G3` **Truyện Kể Tương Tác 4D** (đối thoại câu hoàn chỉnh Bậc 3–5 mở khóa phân cảnh làng quê Việt Nam).

---

### Slide 9: Báo cáo 14 Ngày (`/report`), Gợi ý Có lý do & Não bộ 10k 6 Đầu
- **Nội dung chính**:
  - Báo cáo `/report` tính toán tử số/mẫu số theo múi giờ `Asia/Ho_Chi_Minh` (hỗ trợ biên DST 23h/25h), trả `value: null` khi mẫu số bằng `0` và hợp nhất qua `effectiveObservation()` không cộng trùng.
  - Gợi ý cá nhân hóa `practice-recommendation-v1` xếp hạng 5 mức ưu tiên (`PINNED` → `PRACTICE_AGAIN` → `PLAN` → `COLD_START` → `MAINTAIN`, `P95 = 24.16 ms`).
  - Tạo tác cục bộ **`speakup-vi-10k-brain-v1` (6-Head V33.2 STE-FP16 QAT, `7.511.497` bytes = `7.16 MiB < 8 MiB`, `revision = 1bbeee2ff4af09da44539cd3966700e6a9bdb78c`, `10.493` mẫu)**: cả 6 đầu truy vấn/ý định đạt **`100.0%`** (`queryTestAcc = 1.0000`), độ chính xác tổng hợp `intent = 100.0%` (`ECE = 0.0809`), `tone = 99.21%` (`ECE = 0.0389`), `pair = 99.13%` (`ECE = 0.0453`), `stage = 98.59%` (`ECE = 0.0348`), `topic = 98.38%` (`ECE = 0.0626`), `unit = 97.01%` (`ECE = 0.0236`; `unit itemTestAcc = 89.25%` trần Bayes), độ trễ **`0.64 ms/truy vấn`** phục vụ tìm kiếm ngữ nghĩa & gợi ý soạn bài Zero-PII.

---

### Slide 10: Tinh gọn 3 Vai trò & Master Admin CMS Tổng 360° (Truy vấn `O(1)`)
- **Nội dung chính**:
  - Tinh gọn kiến trúc vận hành thực tế quanh **3 vai trò (`PARENT`, `CONTENT_EDITOR`, `ADMIN` Master CMS Tổng 360°)** theo [ADR 0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md).
  - **Master Admin CMS Tổng 360° (`/workspace/admin`)**: quản lý vòng đời tài khoản, kho học liệu 5 Bậc, hàng đợi duyệt bài, giám sát `speechFunnel` và **Hồ sơ Chi tiết 360° Từng Bé** (tiến độ 5 Bậc, lịch sử game 4D, giao bài tuần và nghe lại bản thu qua proxy `no-store` có ghi nhận `AudioAccessAudit` bất biến); phân tách chặt **4 thẻ KPI phạm vi học liệu cho `CONTENT_EDITOR`** (`0` lộ số lượng tài khoản hay hồ sơ trẻ).
  - Loại bỏ hoàn toàn truy vấn `N+1` bằng **3 truy vấn SQL Window (`$queryRaw`) độ phức tạp `O(1)`** lọc nghiêm ngặt theo `dataEpoch`, kèm giao diện Sáng & Tối (`adult-dark`) đạt chuẩn tương phản WCAG AA.

---

### Slide 11: Ứng dụng Di động Đa nền tảng (Expo RN Parity & iOS CI `\$0`)
- **Nội dung chính**:
  - Xây dựng trên Expo SDK 57 / React Native 0.86 dùng chung `@speakup/contracts`, bảo vệ quyền riêng tư qua `withLocalPrivacy.cjs` (`allowBackup = false`, memory-only token).
  - Đồng bộ V42 đầy đủ: chọn lộ trình 5 Bậc, song giọng Bắc – Nam, chơi cả 3 Game `G1/G2/G3` ở chế độ `VOICE_AI_LIVE`, xóa sạch tệp ghi âm tạm trong khối `finally` bằng khóa tuần tự `voiceTurnSeqRef` (`53/53` bài kiểm thử Mobile `PASS`, `0` cảnh báo `expo lint`).
  - Quy trình phát triển iOS trên máy Windows với chi phí `\$0`: `check:prepush` → GitHub Actions macOS (`xcodebuild CODE_SIGNING_ALLOWED=NO`) → `.ipa` → ký cục bộ Sideloadly.

---

### Slide 12: Lưu trữ Hạn định 30 Ngày (`HEAD 404`) & Chống Hồi sinh Sau Restore
- **Nội dung chính**:
  - Bộ lập lịch retention dùng khóa tư vấn `pg_try_advisory_xact_lock(4902)` + `ChildProfile FOR UPDATE` tự động dọn audio quá hạn `AUDIO_RETENTION_DAYS` (`30` ngày) và xác minh `HEAD 404` kèm kiểm tra lặp sau 60 giây.
  - Quy trình khôi phục cơ sở dữ liệu cô lập bắt buộc chạy bước **Post-Restore Reconciliation & Purge** đối chiếu với **Tombstone Ledger** trước khi mở lưu lượng HTTP/Worker (`backup-restore.json` `PASS`).

---

### Slide 13: Chiến lược Kiểm thử Định lượng (`19/19` Cổng) & 4 Lớp Bằng chứng
- **Nội dung chính**:
  - Phân tách nghiêm ngặt **4 lớp bằng chứng (`E-1` `fake-provider`, `E-2` `real-model adult CC0`, `E-3` `native emulator APK 0.4.0`, `E-4` `child-data benchmark = NOT_VERIFIED`)**.
  - Hệ thống cổng kiểm định tự động toàn diện: **`19/19` cổng `verify-checkpoint.mjs`**, **`10/10` cổng Chrome Layout (`--strict`, `22` ảnh chụp E2E Chrome thật)**, **`18/18` cổng `defense-preflight.ts`**, `198+` test Monorepo, `60+` test Web, `53/53` test Mobile và `110+` test Python (`0` skip).

---

### Slide 14: Trình diễn Hệ thống Trực tiếp — Live Demo 8 Bước (`6p45s`)
- **Nội dung chính**:
  - Trình diễn trực tiếp 8 bước khép kín trên cụm dịch vụ đang chạy ấm:
    1. Thử nhanh 5 nhóm âm đối lập trên Trang chủ, tạo hồ sơ biệt danh 5 Bậc & bật đồng thuận thu âm (`dataEpoch = 1`).
    2. Duyệt Kho Giọng Mẫu `2.606` bài 5 Bậc (`/library`), bật thử song giọng `Giọng Bắc / Giọng Nam` & nghe mẫu `0.8x` / `1.0x`.
    3. Thu âm thật tại Phòng Khẩu Hình 4D -> bấm nút Phụ huynh 1 chạm mở điểm khích lệ `10/10 · 5/5 Sao` & nghe lại.
    4. Kiểm chứng Phòng Thử Giọng `/voice-lab` **8 nhóm đối âm tiếng Việt** + mặt cắt thanh đạo 8 nhóm (`1.61` màn), thu âm `Lossless 16 kHz PCM FIR` & gióng hàng từng âm tiết Needleman–Wunsch.
    5. Khám phá **Kho Bé 5 Thế Giới**, chơi trực tiếp 3 Game 4D `VOICE_AI_LIVE` (`G1`, `G2`, `G3`), bấm **Gương giọng nói `Mẫu → Bé`** & mở **Sổ Nhãn Dán 12 Huy Hiệu Tuổi Thơ Việt Tương Tác**.
    6. Xem Báo cáo 14 ngày (`/report`) & thu hồi đồng ý ngay khi job đang chạy (hàng rào `dataEpoch`).
    7. Content Studio soạn bài 5 Bậc với trợ lý AI Zero-PII (não bộ 10k 6 đầu).
    8. Master Admin CMS Tổng 360° (`/workspace/admin`) xem hồ sơ 360° bé, duyệt bài & nghe lại có kiểm toán.

---

### Slide 15: Ma trận Giới hạn Trung thực (`NOT_VERIFIED`) & Hướng Phát triển
- **Nội dung chính**:
  - Công bố chủ động 4 giới hạn trung thực ([limitations-matrix.md](limitations-matrix.md)):
    1. `G5-01`, `G5-03 = NOT_VERIFIED`: chưa benchmark trên giọng trẻ em 4–8 tuổi khi chưa có hội đồng đạo đức (IRB); giữ `calibrated = false`.
    2. Docker WSL cục bộ `BLOCKED` (thay bằng Windows Portable thật 100% + VPS Compose).
    3. Thiết bị iPhone / micro vật lý thực địa ở mức `PARTIAL`.
    4. S3 `HEAD 404` là xóa mức API lưu trữ, không tuyên bố quá mức là xóa từ tính cấp pháp y trên SSD.
  - Hướng phát triển: hợp tác thu thập & hiệu chuẩn giọng trẻ 3 miền có IRB theo Điều 24 Luật `91/2025/QH15`, duyệt giọng người cho toàn bộ kho `10.000` mục và phát hành thực địa TestFlight / Android sản xuất.
