# Kế hoạch hoàn thiện & nước rút nộp Đồ án Tốt nghiệp — SpeakUp Kids (Cập nhật V42 · 08/12/2026 · ĐH Đại Nam CNTT K17)

Cập nhật ngày **08/12/2026** (`Asia/Ho_Chi_Minh`) tại mốc **Checkpoint V42** theo lộ trình **Đồ án Tốt nghiệp Sinh viên K17 — Khoa Công nghệ Thông tin — Trường Đại học Đại Nam (`2026–2027`, GVHD: ThS. Lê Tuấn Anh)**: nộp sớm Đề cương góp ý `17h00 10/12/2026` (`15/12/2026` nộp chính thức), kiểm tra tiến độ `50–60%` (`11–15/01/2027`), nộp Khoa kiểm soát chất lượng (`22/02/2027`), và bảo vệ ĐATN (`08/03–06/06/2027`).
Nguồn chuẩn đối chiếu trạng thái kỹ thuật vẫn là [backlog.md](backlog.md) và [traceability.md](../quality/traceability.md); đề cương chuẩn mẫu Khoa CNTT xem tại **[De_cuong_Ho_ten_ma_sv.docx](../proposal/De_cuong_Ho_ten_ma_sv.docx)**, kế hoạch tác chiến đếm ngược từng ngày xem tại **[thesis-submission-master-plan.md](thesis-submission-master-plan.md)**, hướng dẫn viết 6 chương cuốn thuyết minh tại **[thesis-report-chapters-guide.md](../defense/thesis-report-chapters-guide.md)** và toàn văn 6 chương đã biên soạn tại **[00-TIEN-DO-THUC-HIEN-DU-AN.md](../thesis-report/00-TIEN-DO-THUC-HIEN-DU-AN.md)** → **[CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md](../thesis-report/CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md)**. Bộ prompt thực thi nền tảng: [completion-prompts.md](../agents/completion-prompts.md).

---

## 0. Bức tranh hoàn thành tính đến ngày 08/12/2026 (V0 → V42)

- **Toàn bộ hạng mục từng chặn ở giai đoạn đầu (23/10/2026), đại tu sản phẩm thực tế 4D & Giáo trình 5 Bậc (V30–V33) và hành trình nâng cấp sâu 10 nhóm âm vị + kho `2.622` bài đa phương ngữ + tinh gọn giao diện đa bề mặt + tối ưu độ trễ đa tầng Zero-Lag & chuẩn hóa thanh đạo thích nghi `F0` (V35–V42) đã hoàn tất**:
  - **Kho Git & Chốt chặn bảo mật (`prepush-check.mjs`)**: Quét tự động `0` finding trên hơn `8.100` tệp toàn kho mã nguồn (chặn tuyệt đối `.env`, khóa `AQ.`/`AIza`, tệp ghi âm cá nhân, bản sao lưu DB và tạo tác nhị phân trái phép).
  - **Build Web, Kiến trúc Frontend Zero-Lag & Cổng định lượng Giao diện Thế giới 4D (`V41–V42`)**: `npm run build:web` đạt `exitCode = 0`; thu âm tức thì `0 ms` ngay sau `getUserMedia()`, VAD tự dừng theo âm tiết (`350 / 560 / 840 ms`), thăm dò Worker lũy tiến `[35..240] ms`, `0 Hz` React telemetry churn khi nghỉ/chấm + biến đổi DOM/SVG `ref` `60fps`; giao diện đạt **`10/10` cổng Chrome Layout (`--strict`)** (`G-L1..G-L10`, `/voice-lab` `1.61` màn, `/workspace/guardian` `1.20` màn, sân khấu luyện nói & sổ nhãn dán của bé `1.00` màn, `22` ảnh chụp E2E Chrome thật), tương phản WCAG 2.2 AA trên cả giao diện Sáng và Tối (`adult-dark`), `0` `!important`, `100%` đồng bộ lớp CSS `ST9-06` và `0px` tràn ngang trên mọi khung hình từ `360×800` đến `1440×900`.
  - **Giáo trình Ngữ âm Khoa học 5 Bậc (`2.622` Bài `APPROVED` / `2.606` Công khai), `3.223` Tệp WAV `16 kHz` Đa giọng Bắc–Nam, Phòng Thử Giọng `8` Nhóm Đối Âm, Kho Bé `5` Thế Giới & Sổ Nhãn Dán `12` Huy Hiệu Tương Tác**:
    - Khai thác sâu từ khung `Curriculum 10k` nâng Giáo trình 5 Bậc lên **`2.622` bài `APPROVED` (`STAGE_1` `364` bài → `STAGE_2` `598` bài → `STAGE_3` `786` bài → `STAGE_4` `572` bài → `STAGE_5` `302` bài)** với **`3.223` tệp WAV `16 kHz` PCM**, **`320` bài song giọng Bắc – Nam**, **`350` cặp đối âm tối thiểu 2 chiều (`Mẫu ↔ Đối`)** và **`56` truyện tương tác rẽ nhánh giọng nói** phủ đủ **10 nhóm đối lập âm vị** (`l/n`, `tr/ch`, `s/x`, `r/d/gi`, `ng/ngh`, `c/k/q`, `hỏi/ngã`, `-n/-ng`, `-t/-c`, `-m/-p`).
    - Căn chỉnh câu đa âm tiết bằng quy hoạch động **Needleman–Wunsch (`analyzeVietnameseUtteranceAlignment`)** kết hợp **Phòng Thử Giọng `/voice-lab` `8` nhóm đối âm + mặt cắt giải phẫu thanh đạo `8` nhóm (`SagittalVocalTractCoach`)**, **Thử nhanh `5` nhóm âm Trang chủ**, **Kho Bé `5` Thế Giới (`4×2`)**, **Sổ Nhãn Dán `12` Huy Hiệu Tuổi Thơ Việt Tương Tác**, **Đoàn tàu tách tiếng `SyllableTrainMicroDrill`**, khởi động môi lưỡi 30 giây **`Mouth Gym 60fps`**, lộ trình thích nghi **`Adaptive Phoneme Mastery`** và công tắc **`DialectMode` 4 chế độ phương ngữ gia đình**.
    - **4 Trò chơi Giọng nói 60fps mặc định `VOICE_AI_LIVE`** kết hợp thu âm **`Lossless 16 kHz PCM FIR` (`17-tap Hann-Windowed Sinc`, phục hồi `+5,67 dB` dải `4,0–7,6 kHz`)**, giải mã **`Zero-PyAV RIFF PCM16k` (`0,341 ms`, nhanh gấp `34,01×`)**, thăm dò **`Fast-Partial 2AFC` cửa sổ Mel động `400` frames (`Engine P50 = 104,88 ms` / `HTTP P50 = 108,42 ms`, nhanh gấp `~7,5×–8,2×`)**, chuẩn hóa thanh đạo thích nghi `F0` (`245–540 Hz → 232 Hz`) + đối âm trọng tâm âm tiết `wordLogProbs` (**nâng miền `Child-VTLN` `+10,00 pp` từ `45,24%` lên `55,24%`, $p = 0,00549$, và nâng toàn tập `N = 420` lên `58,57%`, `+5,71 pp`, $p = 0,01064$, giảm khen nhầm `-5,24 pp`**), **McLeod Pitch Method (`MPM/NSDF 85–560 Hz`)** và **`PcmPreRollRingBuffer` `350 ms`**: **`/non-la-jump` Nón Lá · Nói & Nhảy 60fps** (`0.42× Voice Bullet-Time`), **`G1` Phi Đội Nón Lá 4D**, **`G2` Vườn Pha Lê 6 Thanh** và **`G3` Truyện Kể Đài Sen Rẽ Nhánh**.
  - **Huấn luyện GPU `RTX 3060` cho `14` Mô hình ASR Tiếng Việt (Silero VAD 1-Pass + WiSE-FT Xuyên 2 Họ) & Não bộ 10k 6 Đầu STE-FP16**:
    - Ghim cứng `revision` + `SHA-256` `model.bin` cho **`14` cấu hình ASR cục bộ** trong [engine.py](../../services/speech/engine.py), kết hợp **Single-Pass Asymmetric Silero VAD (`pre-pad 360 ms`, `post-pad 260 ms`, `vad_filter=False`)**, cổng kiểm định chống rò rỉ văn bản `TranscriptLeakageError` (`0` rò rỉ trên hợp `745` câu đánh giá) và nội suy không gian trọng số **WiSE-FT**: **`phowhisper-base-vi-5stage-v4`** ($\alpha^*=0.35$, chạy nóng `:8001`) đạt **`90/116` (`77.59%`, `CER = 0.1049`)** `clean dev`, **`90/116` (`77.59%`, `CER = 0.1246`)** `Opus` mic, **`40/77` (`51.95%`, `CER = 0.2186`)** `holdout` mù, **`211/378` (`55.82%`, `CER = 0.1056`, Bậc 5 `0.0371`)** trên 5 Bậc, `8/8` bác bỏ nhiễu & `7/7` chống chấp nhận sai cặp tối thiểu (`P50 = 432 ms`); **`phowhisper-small-vi-5stage-v3`** ($\alpha^*=0.50$) lập kỷ lục **`97/116` (`83.62%`, `CER = 0.0689`)** `clean dev`, **`92/116` (`79.31%`, `CER = 0.0872`)** `Opus` mic, **`46/77` (`59.74%`, `CER = 0.1732`)** `holdout` mù và **`248/378` (`65.61%`, `CER = 0.1111`)** trên 5 Bậc (`8/8` nhiễu, `6/7` cặp âm).
    - Não bộ 10k cục bộ **`speakup-vi-10k-brain-v1` (6-Head V33.2 STE-FP16 QAT)** (`7.511.497` bytes = `7.16 MiB < 8 MiB`, `revision = 1bbeee2ff4af09da44539cd3966700e6a9bdb78c`, `SHA-256 = 1bbeee2f...92a5a`, `10.493` mẫu chỉ mục đủ `10.000` mục mở rộng + `378` bài 5 Bậc, cả 6 đầu truy vấn/ý định đạt **`100.0%`** [`queryTestAcc = 1.0000`], tổng hợp `intent = 100.0%`, `tone = 99.21%`, `pair = 99.13%`, `stage = 98.59%`, `topic = 98.38%`, `unit = 97.01%`, `testEce = 0.0236–0.0809`, `unit itemTestAcc = 89.25%` trần Bayes, độ trễ **`0.64 ms`**) kết hợp thác AI người lớn 3 tầng Zero-PII (`GeminiHybridGenerator` -> `LocalQwenOnnxGenerator` -> `speakup-vi-10k-brain-v1`, `childZeroCloudTransfer = true`).
  - **Tinh gọn 3 Vai trò Thực tế, Master Admin CMS Tổng 360° (`90` OpenAPI Ops) & Đa nền tảng Web + Mobile**:
    - Tinh gọn sản phẩm quanh **3 vai trò vận hành thực tế (`PARENT`, `CONTENT_EDITOR`, `ADMIN` Master CMS Tổng 360°)** (giữ tương thích alias nội bộ cho kiểm thử hợp đồng), phân tách chặt 4 thẻ KPI phạm vi học liệu cho `CONTENT_EDITOR` (`0` lộ số lượng tài khoản/hồ sơ trẻ), tối ưu `adminListChildren` bằng truy vấn gộp `O(1)` SQL Window an toàn kỷ nguyên `dataEpoch`, bổ sung `6` chỉ mục tổ hợp Prisma V31 và khóa Fail-Closed Sandbox `ADMIN`.
    - Chế độ Phụ huynh đồng hành trực tiếp: **ẩn mặc định bảng kết quả trong lúc bé đang luyện**, phụ huynh bấm 1 chạm mở ngay **thang điểm khích lệ `10/10 điểm · 5/5 Sao`** (`0` `%`, `0` từ chê trách), transcript NFC, gợi ý khẩu hình 4D và trình nghe lại tức thì trên cả Web và Mobile (`53/53` bài kiểm thử Mobile `PASS`, `0` cảnh báo `expo lint`).
    - Tuân thủ đầy đủ **6 văn bản pháp luật Việt Nam** (`91/2025/QH15`, `356/2025/NĐ-CP`, `102/2016/QH13`, `24/2018/QH14`, `116/2025/QH15`, `134/2025/QH15` — `npm run check:vnlaw` `10 GREEN_PASS`).

---

## 1. Hiện trạng đối chiếu Backlog (`46` Tickets `G0–G9` + Chuỗi Đại tu `V30–V42`)

| Nhóm trạng thái | Các hạng mục trong [backlog.md](backlog.md) | Ý nghĩa khi nộp Đồ án |
|---|---|---|
| **DONE / VERIFIED_LOCAL (`37/46` + mở rộng V30–V42)** | `G0-01..03, G0-05`, `G1-02..06`, `G2-01..03`, `G3-01`, `G4-01..04`, `G6-01..03`, `G7-01..07`, `G8-01, G8-03`, `G9-01..08` + `RV-01..RV-14` + `V30–V42` | Đã có đầy đủ mã nguồn, bài kiểm thử tự động (`19/19` cổng `verify-checkpoint.mjs`), `22` ảnh chụp E2E Chrome thật, Đề cương ĐH Đại Nam K17, cuốn Đồ án Word `.docx`, bộ Slide `.pptx` 15 trang và tệp bằng chứng JSON bất biến. |
| **PARTIAL — Giới hạn môi trường / dữ liệu công bố trung thực (`9/46`)** | `G0-04` (mic vật lý thiết bị thật), `G1-01` & `G5-02` (Docker WSL VHDX cục bộ `BLOCKED`, thay bằng Windows Portable thật + VPS Compose), `G3-02` & `G3-03` (cắm iPhone/Android vật lý thực tế), `G5-01` & `G5-03` (dữ liệu giọng trẻ em thật có IRB/consent `NOT_VERIFIED`), `G8-02` (10k bài chờ duyệt giọng người cho từng mục sinh máy), `G8-04` (tầng neural chạy có fallback tất định) | Được tổng hợp minh bạch tại [limitations-matrix.md](../defense/limitations-matrix.md) — điểm cộng lớn về đạo đức khoa học và trung thực kỹ thuật trước Hội đồng. |

---

## 2. Thế nào là "Đủ điều kiện Nộp Đồ án & Sẵn sàng Bảo vệ Xuất sắc"

1. **Mọi yêu cầu `R-01`…`R-15` có truy vết khép kín** tới mã nguồn, bài test tự động và tệp bằng chứng trong [traceability.md](../quality/traceability.md), tách bạch nghiêm ngặt **4 loại bằng chứng** (`E-1 fake-provider`, `E-2 real-model adult CC0 smoke/benchmark`, `E-3 native emulator`, `E-4 child-data benchmark = NOT_VERIFIED`).
2. **Toàn bộ `19/19` cổng kiểm chứng tự động (`node scripts/verify-checkpoint.mjs`), `10/10` cổng Chrome Layout (`--strict`, `85` mặt cắt) và `18/18` cổng `defense-preflight.ts` đều xanh `100%`**.
3. **Bộ hồ sơ nộp Đồ án & Bảo vệ hoàn chỉnh 100%**:
   - Cuốn Thuyết minh Đồ án 6 Chương đóng quyển Word OpenXML (`docs/thesis-report/Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx`) kèm bản Markdown gốc ([00-TIEN-DO-THUC-HIEN-DU-AN.md](../thesis-report/00-TIEN-DO-THUC-HIEN-DU-AN.md)) và Đề cương v2 (`artifacts/proposal/SpeakUp_Kids_Proposal_v2.docx`),
   - Bộ **15 Slides trình chiếu PowerPoint 16:9** (`docs/thesis-report/Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx`) đồng bộ 1:1 với đề cương [slides-outline.md](../defense/slides-outline.md),
   - Kịch bản Live Demo 8 bước (5–7 phút) + phương án dự phòng B1/B2 ([demo-runbook.md](../defense/demo-runbook.md)), Trung tâm Điều hành `/defense-demo` và bộ câu hỏi phản biện chuyên sâu ([defense-qa.md](../defense/defense-qa.md)).

---

## 3. Lộ trình tổng thể từ Khởi tạo đến Nộp Đồ án & Bảo vệ (V0 → V42)

| Giai đoạn | Mốc | Task backlog | Kết quả bàn giao | Cổng nghiệm thu (Exit Gate) |
|---|---|---|---|---|
| **P0** Nền tảng & Hợp đồng | Hoàn tất | `G0-01..05`, [ADR 0007](../adr/0007-github-private-ios-ci.md), [ADR 0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md) | Monorepo chuẩn, hợp đồng Zod/OpenAPI `90` ops, 6 composite indexes, `prepush-check` | `verify-checkpoint` `19/19` PASS; `0` secret finding |
| **P1** Đa nền tảng Mobile | Hoàn tất local | `G3-01..03`, [ADR 0008](../adr/0008-ios-lan-networking.md) | APK Android `0.4.0`, `ios-unsigned.yml`, đồng bộ 5 Bậc, 4 chế độ phương ngữ, 3 Game 4D `VOICE_AI_LIVE` & điểm AI ẩn mặc định | `test:mobile` `53/53` PASS + `expo lint` `0` warning |
| **P2** Học liệu 5 Bậc, 10k & 4D | Hoàn tất V42 | `G4-04, G8-01..03`, V30–V42 | `2.622` bài `APPROVED` (`2.606` công khai), `3.223` WAV `16kHz`, `320` song giọng Bắc–Nam, `350` đối âm 2 chiều, `56` truyện rẽ nhánh, Kho Bé 5 Thế Giới & Sổ nhãn dán 12 huy hiệu tương tác | `audio:verify` `159/159` PASS; P95 `< 25ms` |
| **P3** Quyền riêng tư & CMS 360° | Hoàn tất V42 | `G1-02..03, G2-02, G7-04..07`, V31–V42 | `FOR UPDATE` + `dataEpoch`, Master Admin CMS 360° `O(1)`, tách KPI `CONTENT_EDITOR` Zero-PII, Ma trận 10 nhóm âm vị + Phiếu in A4 (`1.20` màn) | `check:vnlaw` `10 GREEN_PASS`; backup drill PASS |
| **P4** GPU PhoWhisper, Zero-Lag & Child-VTLN | Hoàn tất local/CC0 (`G5-01`, `G8-04` giữ `PARTIAL`) | `G5-01, G8-04, RV-13..14`, V31–V42 | `14` mô hình `PhoWhisper` WiSE-FT, Zero-PyAV `0,341 ms` (`34,01×`), `Fast-Partial` 400-frame `104,88 ms`, chuẩn hóa `Child-VTLN` `245–540 Hz` + `wordLogProbs` (`Child-VTLN` `+10,00 pp` `55,24%`, Toàn tập `58,57%`), `Lossless 16kHz PCM FIR` (`+5,67 dB`) | `8/8` bác bỏ nhiễu, `0` rò rỉ transcript/PII |
| **P5** Đóng gói Đề cương, Thuyết minh & Slide | Hoàn tất V42 | `G6-01, G6-02` | Đề cương ĐH Đại Nam K17 `.docx`, cuốn Đồ án 6 chương `.docx` (`22` ảnh Chrome E2E), bộ 15 slides `.pptx`, `18/18` cổng `defense-preflight.ts` | `defense-preflight.ts` `18/18` PASS + `validate:docs` `0` lỗi |
| **P6** Diễn tập & Bảo vệ | Ngày `T-0` | `G6-03` | Chạy ấm cụm dịch vụ tại phòng bảo vệ, demo trực tiếp `/`, `/library`, `/voice-lab`, `/defense-demo`, `/workspace/admin` | Demo `6p45s` (8 bước) trôi chảy + trả lời phản biện |

```mermaid
flowchart LR
  P0["P0 Hợp đồng 90 OpenAPI Ops"] --> P1["P1 Mobile Android/iOS Parity"]
  P0 --> P2["P2 Giáo trình 5 Bậc + 16 Đồ họa 4D"]
  P2 --> P3["P3 Consent Epoch + Admin CMS 360"]
  P1 --> P3
  P3 --> P4["P4 GPU PhoWhisper + DSP MPM 4D"]
  P4 --> P5["P5 Xuất bản DOCX 6 Chương + PPTX 15 Slides"]
  P5 --> P6["P6 Diễn tập & Bảo Vệ Hội Đồng"]
```

---

## 4. Quy trình iOS trên Windows qua GitHub Actions (`\$0` Chi phí)

```mermaid
flowchart LR
  A["Windows: kiểm tra check:prepush + push private repo"] --> B["GitHub Actions macOS runner"]
  B --> C["expo prebuild ios + pod install"]
  C --> D["xcodebuild iphoneos, CODE_SIGNING_ALLOWED=NO"]
  D --> E["Đóng gói Payload thành .ipa, upload-artifact"]
  E --> F["Windows tải artifact .ipa"]
  F --> G["Sideloadly + Apple ID cá nhân miễn phí"]
  G --> H["iPhone: Developer Mode, Trust chứng chỉ 7 ngày"]
  H --> I["Checklist R-11 bằng giọng người lớn"]
```

Chi tiết cấu hình mạng LAN an toàn (`mkcert` HTTPS khuyến nghị vs HTTP LAN dự phòng demo) xem tại [ADR 0007](../adr/0007-github-private-ios-ci.md), [ADR 0008](../adr/0008-ios-lan-networking.md) và [ios-runbook.md](../ios-runbook.md).

---

## 5. Các quyết định dành cho Sinh viên khi Nộp bài & Sau Bảo vệ

> [!IMPORTANT]
> **Ba điểm cần lưu ý khi đóng gói nộp Khoa / Bộ môn**:
> 1. **Tuyệt đối chạy `npm run check:prepush` trước khi nén `.zip` nộp mã nguồn hoặc đẩy Git**: không bao giờ chép `.env`, `.local/`, `.cache/` hay tệp ghi âm cá nhân vào gói mã nguồn nộp trên LMS.
> 2. **Giữ nguyên tính trung thực của 4 loại bằng chứng**: khi trình bày Chương 5 (Thực nghiệm), trích dẫn đúng số liệu ngữ liệu người lớn bản quyền mở (`phowhisper-tiny-vi-short` ở V10, `phowhisper-base-vi-short-v2`, `phowhisper-base-vi-5stage-v3`/`v4` và `phowhisper-small-vi-5stage-v3` ở V28–V33) và tuyên bố rõ `child-data benchmark` (`G5-01`) cùng `child pilot` (`G5-03`) đang ở trạng thái `NOT_VERIFIED` để tuân thủ Luật BVDLCN `91/2025/QH15`.
> 3. **Nhánh nâng cấp hậu nghiệm thu (Post-Submission Branch)**: toàn bộ `6` chỉ mục tổ hợp Prisma V31 đã được tích hợp ổn định; sau khi nộp xong khóa mã hiện tại, có thể tách nhánh riêng để nâng cấp chuỗi gói `next` / `eslint-config-next` và triển khai thu thập ngữ liệu giọng trẻ có hội đồng đạo đức (IRB).

---

## 6. Quản trị rủi ro ngày Nộp bài & Ngày Bảo vệ

| Rủi ro | Biện pháp phòng ngừa đã trang bị sẵn trong dự án |
|---|---|
| Microphone hội trường bị nhiễu hoặc mất driver | Bấm chọn ngay trong **bộ thẻ đối âm 8 nhóm âm vị tiếng Việt** trên `/voice-lab` hoặc chạy Phương án **B1** ([demo-runbook.md](../defense/demo-runbook.md)) — vẫn đi qua 100% pipeline `Silero VAD + PhoWhisper` thật. |
| Hội đồng hỏi sâu về khác biệt giữa điểm khích lệ cho bé và chấm điểm lâm sàng | Trình diễn nút ẩn mặc định `Phụ huynh bấm xem AI chấm mấy điểm & Nghe lại` + nút `Gương giọng nói Mẫu → Bé` + giải thích theo [defense-qa.md](../defense/defense-qa.md). |
| Máy tính vừa khởi động lại trước giờ bảo vệ làm tắt tiến trình nền | Chạy theo thứ tự tiến trình ở [defense/README.md](../defense/README.md) và xác nhận xanh 100% bằng `npx tsx scripts/defense-preflight.ts` trong `< 10 giây`. |
| Lệch số liệu giữa cuốn thuyết minh `.docx`, slide `.pptx` và kho mã | Tra cứu duy nhất **Bảng Số liệu Vàng** trong [thesis-report-chapters-guide.md](../defense/thesis-report-chapters-guide.md) và [benchmark-report.md](../ai/benchmark-report.md). |
