# BÁO CÁO TIẾN ĐỘ THỰC HIỆN ĐỒ ÁN TỐT NGHIỆP

- **Tên đề tài**: Nghiên cứu và xây dựng hệ thống **SpeakUp Kids** hỗ trợ trẻ em Việt Nam (4–8 tuổi) rèn luyện phát âm và giao tiếp tiếng Việt tại nhà qua trò chơi tương tác giọng nói trực quan, mô hình nhận dạng tiếng nói nội bộ `PhoWhisper` và hệ thống Quản trị Học liệu & Hồ sơ Tổng thể (Hệ thống Quản trị Học liệu & Hồ sơ).
- **Phiên bản kiến trúc hiện hành**: **V42 — Multi-Layer Zero-Lag Architecture (`34.01×` Zero-PyAV PCM16k Decode `0.341 ms` · `104.88 ms` 400-Frame `fast_partial=1` Game Probe · `0 ms` Mic Onset · `0 Hz` Idle React Churn), Target-Blind Octave-Guarded Child-VTLN Normalization (`245–540 Hz → 232 Hz`) + Focused-Syllable `wordLogProbs` 2AFC Fusion (`Child-VTLN` `+10.00 pp` `45.24% → 55.24%` $p = 0.00549$ · Overall `N = 420` `58.57%` `+5.71 pp` $p = 0.01064$), UI De-Clutter (`1.00` màn Góc của Bé · `1.61` màn `/voice-lab` `8` Nhóm Đối Âm · `1.20` màn `/workspace/guardian` · Tách KPI `CONTENT_EDITOR` Zero-PII), Kho Bé `5` Thế Giới & Sổ Nhãn Dán `12` Huy Hiệu Tương Tác, Lossless `16 kHz PCM FIR` Capture, Cross-Family WiSE-FT (`14` Pinned ASR Models), STE-FP16 6-Head Brain & 2.622-Item Dual-Dialect 5-Stage Ecosystem** trên nền tảng ([ADR-0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md), [Nghiên cứu](../overnight/20261127/RESEARCH_V31.md)).
- **Định vị đạo đức & học thuật**: Công cụ giáo dục ngôn ngữ phi lâm sàng tại gia đình (**Không chẩn đoán y khoa · Không điều trị · Không gán nhãn phần trăm phát âm `%`**; dữ liệu trẻ em xử lý nội bộ 100% `zeroThirdPartyCloudTransfer = true`).

---

## 1. Sơ Đồ Tổng Quan Lộ Trình Triển Khai 6 Giai Đoạn

Quá trình thực hiện Đồ án Tốt nghiệp được tổ chức theo mô hình phát triển lặp tăng trưởng dựa trên bằng chứng kiểm chứng (*Evidence-Driven Iterative Engineering*), chia thành **6 giai đoạn (Sprints/Phases)** liên kết chặt chẽ từ nghiên cứu ngữ âm học đến hoàn thiện sản phẩm thực tế và chuẩn bị bảo vệ trước Hội đồng:

```mermaid
flowchart LR
    P1["Giai đoạn 1 (Tuần 1-2) · Khảo sát Ngữ âm & Pháp lý Trẻ em VN"] --> P2["Giai đoạn 2 (Tuần 3-5) · Kiến trúc NestJS, Prisma, BullMQ & dataEpoch"]
    P2 --> P3["Giai đoạn 3 (Tuần 6-8) · Tinh chỉnh PhoWhisper int8 & Căn chỉnh Âm vị"]
    P3 --> P4["Giai đoạn 4 (Tuần 9-10) · Thế giới 4D, Khẩu hình Gương & 3 Game 60fps"]
    P4 --> P5["Giai đoạn 5 (Tuần 11) · Quản trị Học liệu & Hồ sơ & Giáo trình 5 Bậc"]
    P5 --> P6["Giai đoạn 6 (Tuần 12) · Kiểm thử Đa tầng, Thực nghiệm & Bảo vệ"]
```

---

## 2. Nhật Ký Thực Hiện Chi Tiết Theo 6 Giai Đoạn

### 2.1. Giai đoạn 1: Khảo sát Nghiệp vụ, Ngữ âm học Tiếng Việt & Khung Pháp lý Dữ liệu Trẻ em (Tuần 1 – Tuần 2)

- **Mục tiêu trọng tâm**: Xác lập bài toán thực tiễn rèn luyện lời nói tại nhà cho trẻ 4–8 tuổi, chuẩn hóa cơ sở ngữ âm học âm tiết tiếng Việt, xây dựng đặc tả yêu cầu (`R-01` → `R-15`) và thiết lập hàng rào tuân thủ pháp luật Việt Nam giai đoạn 2025–2026.
- **Công việc đã thực hiện**:
 1. Phân tích cấu trúc âm tiết tiếng Việt (`Âm đầu` – `Vần` – `6 Thanh điệu`) dựa trên các công trình ngữ âm học kinh điển của Đoàn Thiện Thuật và phương pháp rèn phát âm bậc mầm non – tiểu học của Nguyễn Thị Ly Kha; xác định **10 nhóm đối lập âm vị** trẻ hay nhầm lẫn (**7 nhóm âm đầu/thanh điệu**: `l/n`, `tr/ch`, `s/x`, `r/d/gi`, `ng/ngh`, `c/k/q`, thanh `hỏi/ngã` và **3 nhóm âm cuối vần**: `-n/-ng`, `-t/-c`, `-m/-p`).
 2. Xây dựng tài liệu [Đề cương triển khai v2](../proposal/SpeakUp_Kids_Proposal_v2.md) và phân rã thành **46 tickets** qua các cổng chất lượng trong [Backlog dự án](../plan/backlog.md).
 3. Đối chiếu toàn diện 6 văn bản pháp luật Việt Nam hiện hành: **Luật Bảo vệ dữ liệu cá nhân số `91/2025/QH15`** (Điều 24 về dữ liệu trẻ em), **Nghị định số `356/2025/NĐ-CP`** (hiệu lực từ `01/01/2026`), **Luật Trẻ em số `102/2016/QH13`** (Điều 21, Điều 54 về ý kiến đồng thuận của trẻ từ đủ 7 tuổi), **Luật An ninh mạng số `24/2018/QH14` & `116/2025/QH15`**, và **Luật Công nghiệp công nghệ số / Trí tuệ nhân tạo số `134/2025/QH15`**.
 4. Hiện thực hóa bộ phân tích âm tiết tiếng Việt tất định `analyzeVietnameseSyllable` và bộ kiểm duyệt học liệu 9 quy tắc `validateContentItem` trong `packages/contracts/src/vietnamese.ts` (chuẩn hóa Unicode `NFC`, cấm đáp án bỏ dấu, chặn danh sách từ cấm `BLOCKLIST_TERMS`).
- **Sản phẩm bàn giao**: [SpeakUp_Kids_Proposal_v2.md](../proposal/SpeakUp_Kids_Proposal_v2.md), [backlog.md](../plan/backlog.md), gói hợp đồng dùng chung `@speakup/contracts`.

### 2.2. Giai đoạn 2: Kiến trúc Nền tảng NestJS / Prisma / PostgreSQL / BullMQ & Bảo mật Dữ liệu Trẻ em (Tuần 3 – Tuần 5)

- **Mục tiêu trọng tâm**: Xây dựng hạ tầng Backend chịu lỗi cao, kiểm soát tương tranh chặt chẽ khi phụ huynh cấp/rút đồng ý thu âm và đảm bảo luồng xử lý âm thanh không mất mát dữ liệu.
- **Công việc đã thực hiện**:
 1. Thiết kế kiến trúc Modular Monorepo kết hợp Microservice xử lý tín hiệu độc lập ([Thiết kế hệ thống](../architecture/system-design.md)): Backend `apps/api` (NestJS `11.2.7` + Prisma `6.19.3` + PostgreSQL `17` + Redis BullMQ `5.81.5` + S3Proxy nội bộ), Web `apps/web` (Next.js `16.4.2` + React `19.2.3`) và Mobile `apps/mobile` (Expo / React Native).
 2. Xây dựng mô hình dữ liệu quan hệ gồm **22 bảng/model Prisma** (`apps/api/prisma/schema.prisma`) với máy trạng thái 10 bước `JobStatus` của `PracticeAttempt` (`PENDING_UPLOAD` → `QUEUED` → `PROCESSING` → `COMPLETED` / `REJECTED` / `FAILED` / `TIMED_OUT` / `CANCELLED` / `EXPIRED`).
 3. Hiện thực hóa mẫu **Transactional Outbox / Reconcile** (`platform.upload()` + `platform.dispatch()`) kết hợp khóa tư vấn `pg_advisory_xact_lock(4901)` chống tràn hàng đợi và `Idempotency-Key` chống tạo trùng lượt thu khi mạng chập chờn.
 4. Triển khai hàng rào quyền riêng tư cấp giao dịch cơ sở dữ liệu ([ADR-0009](../adr/0009-audit-retention-and-child-assent.md)): khóa dòng bi quan `SELECT ... FOR UPDATE` trên `ChildProfile`, tăng kỷ nguyên dữ liệu `dataEpoch = dataEpoch + 1` ngay khi thu hồi đồng ý để vô hiệu hóa tức thì mọi worker đang chạy, đồng thuận hai tầng cho trẻ `7–8` tuổi (`PUT /v1/children/:id/assent`), giới hạn lưu trữ âm thanh thô **30 ngày**, nhật ký kiểm toán ẩn danh **90 ngày** và cơ chế đối chiếu **Sổ cái Tombstone** chống hồi sinh dữ liệu sau `pg_restore` ([Chính sách sao lưu & lưu trữ](../architecture/backup-retention.md)).
 5. Bổ sung xác thực đa nhân tố OTP qua Email / TOTP (`AES-256-GCM`), xoay vòng `RefreshSession` theo `familyId`, lưu JWT thuần trong bộ nhớ RAM trình duyệt (`session-store.ts`) và hạ tầng chạy độc lập trên Windows Portable không phụ thuộc Docker Desktop.
- **Sản phẩm bàn giao**: `apps/api/src/platform.ts`, `apps/api/src/security.ts`, `apps/api/src/lifecycle.ts`, `scripts/portable-infra.ts`.

### 2.3. Giai đoạn 3: Tích hợp Dịch vụ `PhoWhisper` ASR Nội bộ & Chấm Âm vị Đa âm tiết (Tuần 6 – Tuần 8)

- **Mục tiêu trọng tâm**: Xây dựng đường ống nhận dạng tiếng nói tiếng Việt chạy nội bộ 100% tại `127.0.0.1:8001` (Zero-Disk, Zero-Cloud), khắc phục triệt để nhược điểm của mô hình ASR đa dụng trên câu ngắn thu qua microphone trình duyệt và xây dựng thuật toán căn chỉnh âm vị đa âm tiết.
- **Công việc đã thực hiện**:
 1. Hiện thực hóa `services/speech` (FastAPI + luồng giải mã nhanh **Zero-PyAV RIFF PCM `16 kHz` `P50 = 0.341 ms` nhanh gấp `34.01×` `PyAV` `11.597 ms`** + chuẩn hóa thanh đạo thích nghi cao độ mù mục tiêu **`245–540 Hz → 232 Hz` bandlimited sinc** + cổng `Silero VAD` ONNX 1 lượt bất đối xứng `360ms/260ms` + cửa sổ Mel động **`400` frames `P50 = 104.88 ms`** cho thăm dò game `fast_partial=1` + `faster-whisper` CTranslate2 `int8`), giữ toàn bộ tệp âm thanh trẻ em trong RAM (`MultiPartParser` không ghi `/tmp`), cưỡng chế `promptUsed = false` để chống ảo giác theo mồi (*prompt-induced hallucination*), và ghim cứng mã băm `revision` 40-hex + `SHA-256` `model.bin` cho **14 cấu hình mô hình** trong `PINNED_MODELS`.
 2. Thực hiện tinh chỉnh chuyên sâu trên GPU `RTX 3060` (`scripts/speech_training/train_vietnamese_whisper.py`) qua 3 đột phá kỹ thuật ([Báo cáo Benchmark ASR](../ai/benchmark-report.md)):
 - **Bảo toàn dấu thời gian đóng (`TimestampPreservingWhisperCollator`, trần `448` tokens)**: Khắc phục căn bản lỗi lặp đuôi vô tận (`"ofin. ofin."`) trên từ đơn 1–2 âm tiết sau khi cắt khoảng lặng VAD, giảm `5.6x` lỗi ký tự `CER` trên tập `holdout` mù (từ `1.7290` của `phowhisper-base` gốc xuống `0.3087`).
 - **Tăng cường âm học mô phỏng micro trình duyệt (`PyAV libopus` `28/40 kbps` + biến thiên tốc độ `0.93x–1.07x` + nhiễu phòng `SNR 22–35 dB`) & Đường ống Silero VAD 1 lượt**: Nâng `phowhisper-base-vi-short-v2` (`76.4 MB` int8, `childDataUsed = false`) lên **`95/116` (`81.90%`)** trên `clean dev` và **`93/116` (`80.17%`, `CER = 0.1198`)** trên micro `WebM/Opus` `32 kbps`.
 - **Nội suy không gian trọng số `WiSE-FT` xuyên 2 họ mô hình (`transcriptLeakageCount = 0` trên `745` mục đánh giá cấm, `lmHeadMaxAbsDiff = 0.0`)**: Tạo ra **`phowhisper-base-vi-5stage-v4`** ($\alpha^* = 0.35$, chạy trực tiếp trên `:8001`, đạt `90/116 = 77.59%` clean & Opus, **`40/77` [`51.95%`, `CER = 0.2186`]** `holdout` mù, **`211/378` [`55.82%`, `CER = 0.1056`, Bậc 5 `0.0371`]** trên 5 Bậc, `8/8` nhiễu, `7/7` cặp âm, `P50 = 432 ms`) và **`phowhisper-small-vi-5stage-v3`** ($\alpha^* = 0.50$, đạt đỉnh **`97/116` [`83.62%`, `CER = 0.0689`]** clean, **`92/116` [`79.31%`, `CER = 0.0872`]** Opus, **`46/77` [`59.74%`, `CER = 0.1732`]** `holdout` mù và **`248/378` [`65.61%`, `CER = 0.1111`]** trên 5 Bậc, `8/8` nhiễu, `6/7` cặp âm).
 3. Xây dựng thuật toán quy hoạch động **Needleman–Wunsch cấp âm tiết** `analyzeVietnameseUtteranceAlignment` (`packages/contracts/src/vietnamese.ts`) kết hợp tầng **Hợp nhất 2AFC Trọng tâm Âm tiết `wordLogProbs`** (`0.75 * focusWordMargin + 0.25 * rawMeanMargin` + chốt chặn khen nhầm tiên nghiệm BPE trong `apps/api/src/ln-contrast-fusion.ts`): nâng độ chính xác trên miền giọng trẻ mô phỏng **`Child-VTLN + Opus 32 kbps` (`N = 210`)** thêm **`+10.00 pp`** (`45.24% → 55.24%`, McNemar $p = 0.00549$) và toàn tập **`N = 420`** lên **`58.57%` (`+5.71 pp`**, $p = 0.01064$, giảm khen nhầm `-5.24 pp` xuống `32.38%`), tự động chỉ định mẹo khẩu hình trực quan tương ứng với cặp âm nhầm lẫn vừa phát hiện.
 4. Xây dựng dịch vụ `services/ai` (`127.0.0.1:8002`) gồm não bộ chỉ mục cục bộ 6 đầu `speakup-vi-10k-brain-v1` `STE-FP16 QAT` (`7.511.497` bytes = `7.16 MiB`, `revision = 1bbeee2ff4af09da44539cd3966700e6a9bdb78c`, độ trễ `0.64 ms/truy vấn`, đạt **`100.0%` trên cả 6 đầu truy vấn/ý định** [`queryTestAcc = 1.0000`], độ chính xác tổng hợp `intent = 100.0%`, `tone = 99.21%`, `pair = 99.13%`, `stage = 98.59%`, `topic = 98.38%`, `unit = 97.01%`, `testEce = 0.0236–0.0809`, riêng `unit itemTestAcc = 89.25%` do trần Bayes lý thuyết giữa từ ghép `WORD` và cụm `PHRASE`) cùng thác trợ lý sư phạm 3 tầng Zero-PII cho người lớn ([ADR-0011](../adr/0011-local-ai-boundaries.md)).
- **Sản phẩm bàn giao**: `services/speech/`, `services/ai/`, `packages/contracts/src/vietnamese.ts`, [benchmark-report.md](../ai/benchmark-report.md).

### 2.4. Giai đoạn 4: Thiết kế Thế giới trực quan, Phòng Khẩu Hình & Engine 3 Game Giọng Nói Canvas 60fps (Tuần 9 – Tuần 10)

- **Mục tiêu trọng tâm**: Xóa bỏ hoàn toàn cảm giác "bản mẫu kỹ thuật khô khan", kiến tạo trải nghiệm thế giới quần đảo trực quan sống động cho trẻ nhỏ, tách bạch bề mặt tập trung của bé với bề mặt chấm khích lệ của phụ huynh, và đưa nhận dạng giọng nói `PhoWhisper` thời gian thực vào điều khiển trực tiếp 3 trò chơi tương tác giọng nói ở tốc độ 60 khung hình/giây ([ADR-0016](../adr/0016-visual-language-speakup-pop.md), [ADR-0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md)).
- **Công việc đã thực hiện**:
 1. Thiết kế đồng bộ **16 tài nguyên đồ họa trực quan Tactile Diorama** tại `apps/web/public/assets/4d/` (quần đảo tổng quan, 5 hòn đảo đại diện 5 Bậc học, 3 tư thế linh vật Chim Chích trực quan, 4 mô hình giải phẫu khẩu hình lưỡi – môi – luồng hơi trực quan, và 3 phông nền sân khấu trò chơi trực quan) kết hợp bộ **55 biểu tượng vector `PopIcon`** (`0` emoji thô) và kiến trúc **8 module CSS miền** (`apps/web/app/styles/*.css`).
 2. Xây dựng **Phòng Hướng dẫn Khẩu hình & Gương soi Cục bộ** trong `ChildPracticeView` (`apps/web/app/_ui/child-practice-view.tsx`): hiển thị trực quan vị trí đặt đầu lưỡi, độ mở môi, hướng luồng hơi theo từng cặp âm (`DEFAULT_ARTICULATORY_CUES_BY_PAIR`), kết hợp luồng camera gương soi cục bộ trên trình duyệt (không ghi hình, không tải lên máy chủ) để bé tự quan sát miệng mình cạnh mẫu trực quan, cùng thanh thẻ âm tiết Karaoke sáng màu theo kết quả căn chỉnh từng tiếng.
 3. Thiết kế **Bảng Chấm Khích lệ Tức thì 1 Chạm cho Phụ huynh** (`child.practice.toggle-ai-grade`): ẩn mặc định trong lúc bé đang nói (`parentGradeOpen = false`) để bé giữ trọn sự tập trung 1 nhiệm vụ trên `1.00` màn hình; khi phụ huynh bấm mở, hiển thị thang sao khích lệ (`10/10 điểm · 5/5 Sao` đến `5/10 điểm nỗ lực · 2/5 Sao`, tuyệt đối không dùng `%`), câu chữ AI nghe được, mẹo chỉnh âm và trình phát `<audio controls>` nghe lại bản thu ngay lập tức.
 4. Xây dựng bộ thu âm điều khiển trò chơi thời gian thực **`VoiceTurnRecorder`** (`apps/web/app/components/speech-games/voice-turn-recorder.ts`): khử hoàn toàn khoảng mù `1000 ms` cũ bằng khoảng chắn chống vọng siêu ngắn `ANTI_ECHO_MUTE_MS = 180 ms` kết hợp vòng đệm tròn tiền ghi **`PcmPreRollRingBuffer` `350 ms`** trên `ScriptProcessorNode` (không bao giờ cắt mất phụ âm đầu tiếng Việt), trích xuất năng lượng `RMS` và tần số cơ bản `F0` bằng **McLeod Pitch Method (`MPM/NSDF 85–520 Hz`)** chuẩn hóa bán âm ở `60fps`, tự động ngắt câu khi kết thúc hơi nói (`620 ms` cho từ đơn, `850 ms` cho cụm từ/câu) và gửi thẳng về `POST /v1/children/:id/game-voice-turn`.
 5. Hiện thực hóa **3 Trò chơi Giọng nói trực quan trên HTML5 Canvas 60fps** chạy mặc định ở chế độ **`VOICE_AI_LIVE`**:
 - **`G1` — Phi Đội Nón Lá trực quan** (`sky-nonla-canvas.tsx`): Độ cao tàu bay Nón Lá phản hồi trực tiếp theo năng lượng hơi nói & cao độ `F0`; phát âm chuẩn cặp tối thiểu phóng tia sao vàng và pháo hoa 38 hạt vượt đảo mây parallax.
 - **`G2` — Vườn Pha Lê 6 Thanh Điệu** (`tone-crystal-canvas.tsx`): Nội suy đường ray cao độ chuẩn $F_0(u)$ của cả 6 thanh tiếng Việt (`evaluateSingleToneHeight`), vẽ vệt giọng nói thời gian thực của bé lướt gom kim cương pha lê trên khu vườn trực quan.
 - **`G3` — Truyện Kể Tương Tác trực quan** (`story-quest-stage.tsx`): Sân khấu làng quê đom đóm trực quan, nơi Chim Chích đặt câu hỏi tình huống (`dialoguePrompt`) và bé đóng vai nói trọn cụm từ/câu trên dải thẻ âm tiết Karaoke để mở cổng thần kỳ.
- **Sản phẩm bàn giao**: `apps/web/public/assets/4d/`, `apps/web/app/components/speech-games/*`, `apps/web/app/_ui/child-practice-view.tsx`, `apps/web/app/_ui/adventure-map-view.tsx`.

### 2.5. Giai đoạn 5: Xây dựng Hệ thống Quản trị Học liệu & Hồ sơ & Giáo trình Khoa học 5 Bậc (Tuần 11)

- **Mục tiêu trọng tâm**: Giải quyết triệt để sự phân mảnh của mô hình 7 vai trò cũ (khiến quản trị viên bị chặn `403/404` không quản lý được hồ sơ và lịch sử thu âm của trẻ) và nâng cấp kho bài học từ từ đơn rời rạc lên lộ trình Âm ngữ học 5 Bậc hoàn chỉnh ([Quyết định kiến trúc](../overnight/20261127/DECISIONS.md)).
- **Công việc đã thực hiện**:
 1. **Tinh gọn mô hình sản phẩm về 3 Vai trò Thực tế**:
 - **Gia đình & Bé (`PARENT`)**: Đồng hành luyện nói 5 Bậc, chơi 3 Trò chơi Giọng nói, xem nhật ký tiến bộ và quản lý đồng ý dữ liệu của con.
 - **Biên tập Học liệu (`CONTENT_EDITOR`)**: Biên soạn bài tập theo 5 Bậc, gắn cặp âm vị, mẹo khẩu hình trực quan, kiểm tra giọng mẫu và gửi duyệt.
 - **Quản trị viên Tổng (`ADMIN` — Hệ thống Quản trị Học liệu & Hồ sơ)**: Được cấp quyền quản trị toàn cục có kiểm toán (`CHILD_ADMIN_ALL` + `ACCOUNT_ADMIN` + `CONTENT_APPROVE` + `AUDIT_READ_SYSTEM` + `OPS_METRICS_READ`), hợp nhất quản lý trên `/workspace/admin`.
 2. **Mở rộng Hợp đồng Tích hợp lên `90` OpenAPI Operations** ([Hợp đồng tích hợp](../contracts/integration.md), [openapi.json](../contracts/generated/openapi.json)): bổ sung trọn bộ cụm API quản trị hồ sơ chi tiết của trẻ (`GET/POST /v1/admin/children`, `GET/PUT/DELETE /v1/admin/children/:id`, `PUT /v1/admin/children/:id/plan`, `GET /v1/admin/children/:id/attempts/:attemptId/audio`), cập nhật hồ sơ bé (`PUT /v1/children/:id/profile`), duyệt hàng loạt học liệu (`POST /v1/admin/exercises/bulk-status`) và chấm lượt nói trực tiếp trong game (`POST /v1/children/:id/game-voice-turn`). Mọi thao tác xem hồ sơ hoặc phát lại bản thu của `ADMIN` đều kiểm tra `consentActive` và ghi vết bất biến vào `SystemAuditEvent` / `AuditEvent`.
 3. **Chuẩn hóa Giáo trình Ngữ âm Khoa học 5 Bậc (`CURRICULUM_STAGES`)**:
 - `STAGE_1_ARTICULATION` (Khẩu hình, Lưỡi & Luồng hơi) → `STAGE_2_SYLLABLE_TONE` (Đánh vần & Cặp tối thiểu 6 Thanh điệu) → `STAGE_3_WORD_POSITION` (Từ đơn, Từ ghép & Từ láy đa vị trí) → `STAGE_4_PHRASE_CARRIER` (Cụm từ & Câu khung giao tiếp 3–8 âm tiết) → `STAGE_5_DIALOGUE_STORY` (Hội thoại tình huống & Kể chuyện tương tác 4–10 âm tiết), kết hợp kho `159` tệp giọng mẫu chuẩn `CC0-1.0`, pipeline âm thanh `16 kHz PCM WAV`, `504` tranh SVG không chữ, `474` ảnh PNG di động và kho mở rộng `10.000` mục học liệu tiếng Việt đã kiểm định quy tắc âm vị.
- **Sản phẩm bàn giao**: `apps/api/src/http.ts`, `apps/web/app/_ui/admin-console.tsx`, `docs/contracts/generated/openapi.json`.

### 2.6. Giai đoạn 6: Kiểm thử Tự động Đa tầng, Đánh giá Thực nghiệm & Chuẩn bị Bảo vệ Đồ án (Tuần 12)

- **Mục tiêu trọng tâm**: Kiểm chứng định lượng toàn bộ các bất biến kiến trúc, hiệu năng, giao diện, pháp lý Việt Nam và biên soạn bộ hồ sơ thuyết minh Đồ án Tốt nghiệp chuẩn học thuật.
- **Công việc đã thực hiện**:
 1. Vận hành chuỗi cổng kiểm định tự động toàn kho mã: `scripts/validate-docs.ts` (đối chiếu `90` OpenAPI operations và toàn bộ liên kết tài liệu), `scripts/vn-law-audit.ts` (`10 GREEN_PASS`, `1 GRAY_NA`, `0 RED_FIX_NOW`), `scripts/defense-preflight.ts` (`18/18` cổng `PF-01..PF-18`), `scripts/verify-checkpoint.mjs` (`19` cổng kiểm tra) và `scripts/prepush-check.mjs` (quét khóa bí mật & chặn tệp âm thanh lọt lên Git).
 2. Thực hiện kiểm thử tương tranh khóa dòng PostgreSQL (`postgres-concurrency-lock.test.ts`), kiểm thử phân tách quyền RBAC & Hệ thống Quản trị Học liệu & Hồ sơ, kiểm thử bố cục đa khung nhìn trên Google Chrome thật (`1440×900`, `1024×768`, `390×844` — `85` mặt cắt, `maxOverflowPx = 0px`, `minContrast >= 5.22:1` vượt chuẩn WCAG AA) và kiểm thử E2E luồng giọng nói thật qua `PhoWhisper`.
 3. Hoàn thiện trọn bộ **7 tài liệu Báo cáo Tiến độ & Thuyết minh Đồ án Tốt nghiệp 6 Chương** (kèm cuốn Word `.docx` đóng quyển và bộ `15` Slides PowerPoint `.pptx`) tại `docs/thesis-report/`, đồng bộ 100% với mã nguồn và kịch bản bảo vệ trực tiếp 7 phút trên `/defense-demo`.
 4. **Chuẩn hóa Hệ thống Thiết kế Trẻ em (`V41` De-Clutter), Kiến trúc Zero-Lag (`V42`) & Triển khai Thực tế trên VPS Đám mây Dùng chung**: Nâng cấp toàn diện giao diện theo chuẩn *Duolingo ABC / Khan Academy Kids* (`1.00` màn hình cho Sân khấu luyện nói và **Sổ Nhãn Dán 12 Huy Hiệu Tuổi Thơ Việt Tương Tác**, **Kho Bé 5 Thế Giới** hợp nhất lưới `4×2`, **Phòng Thử Giọng `/voice-lab` 8 nhóm đối âm + mặt cắt thanh đạo 8 nhóm** gọn `1.61` màn, **Thử nhanh 5 nhóm âm Trang chủ**, `/workspace/guardian` gọn `1.20` màn, tách riêng 4 thẻ KPI học liệu cho `CONTENT_EDITOR` không lộ số liệu hồ sơ trẻ, thu âm tức thì `0 ms` sau `getUserMedia()`, thăm dò Worker lũy tiến `[35..240] ms`, `0 Hz` React telemetry churn khi nghỉ/chấm, đạt `10/10` cổng Chrome Layout Gates trên `85` mặt cắt cùng **`22` ảnh chụp E2E Google Chrome thật**) và từng triển khai kiểm chứng trực tuyến cô lập qua HTTPS Let's Encrypt tại `https://speakup.160-250-133-168.sslip.io` ([Báo cáo triển khai VPS](../ops/vps-deploy-20261204.md)).
- **Sản phẩm bàn giao**: Bộ báo cáo 6 chương tại `docs/thesis-report/`, [limitations-matrix.md](../defense/limitations-matrix.md), [demo-runbook.md](../defense/demo-runbook.md).

---

## 3. Bảng Tổng Hợp Các Cột Mốc & Sản Phẩm Bàn Giao Chính

| Giai đoạn | Thời gian | Cột mốc kỹ thuật đạt được | Tạo tác & Dẫn chứng tiêu biểu | Trạng thái |
|---|---|---|---|---|
| **Giai đoạn 1** | Tuần 1–2 | Đặc tả 15 yêu cầu `R-01..R-15`, bộ phân tích âm tiết NFC 9 quy tắc, khung tuân thủ 6 đạo luật VN | [SpeakUp_Kids_Proposal_v2.md](../proposal/SpeakUp_Kids_Proposal_v2.md), `packages/contracts/src/vietnamese.ts` | Hoàn thành (`100%`) |
| **Giai đoạn 2** | Tuần 3–5 | Backend NestJS + Prisma 22 models, Outbox BullMQ, khóa `FOR UPDATE` + `dataEpoch`, lưu trữ 30 ngày & Tombstone Ledger | [system-design.md](../architecture/system-design.md), [backup-retention.md](../architecture/backup-retention.md), `apps/api/src/platform.ts` | Hoàn thành (`100%`) |
| **Giai đoạn 3** | Tuần 6–8 | Dịch vụ `services/speech` Zero-Disk, tinh chỉnh GPU `phowhisper-base-vi-short-v2`, căn chỉnh Needleman–Wunsch đa âm tiết, AI 3 tầng Zero-PII | [benchmark-report.md](../ai/benchmark-report.md), `services/speech/engine.py`, `services/ai/` | Hoàn thành (`100%`) |
| **Giai đoạn 4** | Tuần 9–10 | Bộ 16 thiết kế trực quan, Phòng Khẩu hình + Gương soi cục bộ, `VoiceTurnRecorder` (`RMS` + `F0`), 3 Trò chơi Giọng nói Canvas 60fps mặc định `VOICE_AI_LIVE` | [ADR-0016](../adr/0016-visual-language-speakup-pop.md), [ADR-0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md), `apps/web/app/components/speech-games/` | Hoàn thành (`100%`) |
| **Giai đoạn 5** | Tuần 11 | Tinh gọn 3 vai trò (`PARENT`, `CONTENT_EDITOR`, `ADMIN`), Hệ thống Quản trị Học liệu & Hồ sơ, `90` OpenAPI operations, Giáo trình Khoa học 5 Bậc | [integration.md](../contracts/integration.md), [openapi.json](../contracts/generated/openapi.json), `apps/web/app/_ui/admin-console.tsx` | Hoàn thành (`100%`) |
| **Giai đoạn 6** | Tuần 12 | Kiểm thử tự động đa tầng, kiểm toán pháp lý `10 GREEN_PASS`, hoàn chỉnh cuốn Thuyết minh 6 Chương & kịch bản bảo vệ 7 phút | `./CHUONG-1-TONG-QUAN-DE-TAI.md` → `./CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md` | Hoàn thành (`100%`) |

---

## 4. Bảng Quản Trị Rủi Ro Kỹ Thuật & Cách Khắc Phục Triệt Để

| Mã rủi ro | Vấn đề / Điểm nghẽn phát sinh trong quá trình làm đồ án | Nguyên nhân gốc rễ (Root Cause) | Giải pháp kỹ thuật đã triển khai | Cổng kiểm chứng |
|---|---|---|---|---|
| **RR-01** | Mô hình `PhoWhisper` gốc sinh lặp đuôi vô tận (`"ofin. ofin."`) trên từ đơn 1–2 âm tiết | Bộ giải mã mất token thời gian đóng `<\|t_end\|>` khi đoạn âm thanh sau cắt VAD ngắn `0.5s–1.2s` | Thiết kế `TimestampPreservingWhisperCollator` (trần `448` tokens) khi tinh chỉnh GPU, giảm `5.6x` `CER` trên `holdout` | [benchmark-report.md](../ai/benchmark-report.md) (Mục 3C) |
| **RR-02** | Giảm độ chính xác nhận dạng khi thu qua micro trình duyệt thực tế so với WAV phòng thu | `MediaRecorder` nén `WebM/Opus` (`32–48 kbps`) kèm tạp âm phòng làm mờ phổ tần cao của phụ âm xát `s/x`, `tr/ch` | Huấn luyện tăng cường âm học qua `PyAV libopus` thật + nhiễu `SNR 22–35 dB` tạo mô hình `phowhisper-base-vi-short-v2` (`77.59%` Opus mic) | `services/speech/engine.py` (`PINNED_MODELS`) |
| **RR-03** | Trò chơi giọng nói ở phiên bản đầu bị tắt micro mặc định hoặc cắt mất phụ âm đầu khi bé nói | Chế độ cũ mặc định `ADULT_CONFIRM` và khoảng hiệu chuẩn `CALIBRATION_DURATION_MS = 1000 ms` tạo vùng mù ngay sau tiếng đọc mẫu | Chuyển mặc định sang `VOICE_AI_LIVE`, xây dựng `VoiceTurnRecorder` với chắn chống vọng `180 ms`, đo `F0` 60fps & tự ngắt câu `620/850 ms` | [AUDIT.md](../overnight/20261127/AUDIT.md) (`GAP-01`) |
| **RR-04** | Đua đồng thời khi Phụ huynh bấm "Thu hồi đồng ý" đúng lúc Worker vừa chạy xong ASR | Worker xử lý âm thanh ngoài giao dịch DB có thể ghi đè transcript cũ vào hồ sơ đã rút đồng ý | Bắt buộc khóa dòng `SELECT ... FOR UPDATE` trên `ChildProfile`, tăng `dataEpoch + 1` và kiểm tra khớp `leaseToken` trước khi `finalize()` | `apps/api/test/postgres-concurrency-lock.test.ts` |
| **RR-05** | Quản trị viên tổng (`ADMIN`) bị chặn `403/404` không quản lý được hồ sơ và lịch sử thu âm của trẻ | Mô hình 7 vai trò cũ tách rời quá mức khiến thiếu một trung tâm quản trị toàn diện vận hành thực tế | Tinh gọn về 3 vai trò sản phẩm (`PARENT`, `CONTENT_EDITOR`, `ADMIN`), cấp `CHILD_ADMIN_ALL` kèm ghi vết bắt buộc `SystemAuditEvent` & `AuditEvent` | [ADR-0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md) |
| **RR-06** | Nguy cơ hiểu lầm lâm sàng hoặc thiếu hụt tập dữ liệu giọng trẻ em có giấy phép đạo đức | Mô hình ASR huấn luyện trên giọng người lớn không phản ánh thanh quản trẻ 4–8 tuổi; tự thu giọng trẻ khi chưa có IRB là vi phạm đạo đức | Giữ `calibrated: false`, `recognitionConfidence: null`, không hiển thị `%` phát âm, công bố minh bạch `G5-01` / `G5-03 = NOT_VERIFIED` | [limitations-matrix.md](../defense/limitations-matrix.md) |

---

## 5. Bảng Số Liệu Định Lượng Toàn Kho Mã Nguồn (Quantitative Repo Metrics)

| Nhóm chỉ số | Hạng mục đo lường | Giá trị định lượng xác thực | Ghi chú đối chứng |
|---|---|---|---|
| **Kiến trúc & API** | Tổng số OpenAPI HTTP Operations | **`90` operations** | Kiểm tra tự động bởi `scripts/validate-docs.ts` trên [openapi.json](../contracts/generated/openapi.json) |
| **Kiến trúc & API** | Số bảng / model & chỉ mục PostgreSQL | **`22` models + `1` enum (`JobStatus`) + `6` chỉ mục tổ hợp** | `apps/api/prisma/schema.prisma`, truy vấn gộp `adminListChildren` `O(1)` bảo toàn `dataEpoch` |
| **Kiến trúc & API** | Mô hình vai trò vận hành thực tế | **`3` vai trò sản phẩm chính (`PARENT`, `CONTENT_EDITOR`, `ADMIN`)** | Giữ tương thích ngược alias nội bộ trong `apps/api/src/security.ts` + khóa Fail-Closed Sandbox |
| **Ngữ âm & Học liệu** | Cấu trúc bậc thang giáo trình đang hoạt động | **`2.622` bài `APPROVED` (`2.606` bài công khai cho bé phủ đủ `5` Bậc: `364 / 598 / 786 / 572 / 302`) × `10` nhóm đối lập âm vị** | `packages/contracts/src/vietnamese.ts` (`CURRICULUM_STAGE_META`), `320` bài song giọng Bắc – Nam, `350` cặp đối âm 2 chiều, `56` truyện kể phân nhánh |
| **Ngữ âm & Học liệu** | Học liệu & Tài nguyên đa phương tiện | **`3.223` WAV `16 kHz` (`159` WAV `CC0-1.0` + `378` WAV 5 Bậc + `2.536` WAV mở rộng V39–V40 + gói L/N & V37) + kho `10.000` mục + `548+` SVG + `474` PNG + `16` thiết kế trực quan** | `apps/web/public/assets/4d/`, `npm run audio:verify`, `PF-03` & `PF-09` |
| **AI & Tiếng nói** | Số cấu hình ASR ghim cứng mã băm `SHA-256` | **`14` mô hình (`PINNED_MODELS`)**: WiSE-FT `phowhisper-base-vi-5stage-v4` ($\alpha^*=0.35$) & `phowhisper-small-vi-5stage-v3` ($\alpha^*=0.50$) | `base-v4` đạt `90/116` (`77.59%`) clean & Opus, `40/77` (`51.95%`) holdout, `211/378` (`55.82%`, `CER = 0.1056`, B5 `0.0371`), `8/8` nhiễu, `7/7` cặp âm (`P50 = 432 ms`); `small-v3` đạt đỉnh `97/116` (`83.62%`) clean, `92/116` (`79.31%`) Opus, `46/77` (`59.74%`) holdout & `248/378` (`65.61%`, `CER = 0.1111`) (`8/8` nhiễu, `6/7` cặp âm) |
| **AI & Tiếng nói** | Não bộ ngôn ngữ tiếng Việt 6 đầu cục bộ | **`vi_10k_brain_v1.npz` (`7.511.497` bytes = `7.16 MiB`, STE-FP16 QAT, `10.493` mục chỉ mục phủ đủ `378` mục 5 Bậc)** | `revision = 1bbeee2ff4af09da44539cd3966700e6a9bdb78c`, `SHA-256 = 1bbeee2f...92a5a`, `0.64 ms/query`, cả 6 đầu truy vấn/ý định đạt `100.0%` (`queryTestAcc = 1.0000`), tổng hợp `intent = 100.0%`, `tone = 99.21%`, `pair = 99.13%`, `stage = 98.59%`, `topic = 98.38%`, `unit = 97.01%` (`testEce = 0.0236–0.0809`; `unit itemTestAcc = 89.25%` trần Bayes) |
| **Trò chơi Giọng nói & Mobile** | Engine Trò chơi Giọng nói Zero-Lag & Ứng dụng Di động | **`3` Trò chơi Giọng nói Canvas `60fps` (`G1` + `Nói & Nhảy 0.42x Bullet-Time`, `G2`, `G3` Phân nhánh) + `MouthGym 30s` trên Web & Mobile (`53/53` tests)** | Zero-PyAV `0.341 ms` (`34.01×`), `Fast-Partial` 400-frame `104.88 ms`, `Child-VTLN` `245–540 Hz` + `wordLogProbs` (`55.24%` Child-VTLN `+10.00 pp`, `58.57%` Overall), `0 ms` mic onset, `0 Hz` idle React churn |
| **Bố cục & Pháp lý** | Kiểm định Chrome Layout, Preflight & Luật VN | **`10/10` cổng Chrome Layout (`85` mặt cắt · `22` ảnh chụp E2E Chrome thật) · `18/18` `defense-preflight.ts` · `10 GREEN_PASS` Luật VN** | `scripts/defense-preflight.ts`, `scripts/vn-law-audit.ts`, cuốn Word `.docx` & bộ `15` Slides `.pptx` |
| **Biên trung thực** | Đánh giá trên tập dữ liệu giọng trẻ thực địa | **`NOT_VERIFIED` (`G5-01`, `G5-03`)** | Giữ `calibrated = false`, `childDataUsed = false`, chờ phê duyệt Hội đồng Đạo đức (IRB) |

---

## 6. Danh Mục 6 Chương Cuốn Thuyết Minh Đồ Án Tốt Nghiệp

1. [Chương 1 — Tổng quan Đề tài Nghiên cứu và Định vị Sản phẩm](./CHUONG-1-TONG-QUAN-DE-TAI.md)
2. [Chương 2 — Cơ sở Lý thuyết về Ngữ âm học Tiếng Việt, Nhận dạng Tiếng nói PhoWhisper và Căn chỉnh Âm tiết](./CHUONG-2-CO-SO-LY-THUYET-NGU-AM-VA-PHOWHISPER.md)
3. [Chương 3 — Phân tích, Thiết kế Hệ thống, Bảo mật Dữ liệu Trẻ em và Cơ chế Trò chơi Tương tác Giọng nói](./CHUONG-3-PHAN-TICH-THIET-KE-HE-THONG-VA-GAME-4D.md)
4. [Chương 4 — Hiện thực hóa Sản phẩm Đa nền tảng, Giáo trình 5 Bậc và Hệ thống Quản trị Học liệu & Hồ sơ](./CHUONG-4-HIEN-THUC-HOA-SAN-PHAM-VA-ADMIN-CMS.md)
5. [Chương 5 — Thực nghiệm, Kiểm thử Đa tầng và Đánh giá Kết quả](./CHUONG-5-THUC-NGHIEM-KIEM-THU-VA-DANH-GIA.md)
6. [Chương 6 — Kết luận, Kịch bản Trình diễn Bảo vệ 7 Phút và Bộ Câu hỏi Phản biện](./CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md)
