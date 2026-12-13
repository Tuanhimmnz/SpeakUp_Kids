# BÀN GIAO TỔNG KẾT MỐC 13:00 (`HANDOFF_1300`) — SPEAKUP KIDS V32–V33

- **Thời điểm bàn giao**: `28/11/2026` — Khung giờ `12:40–12:55+07:00` (`Asia/Ho_Chi_Minh`, sát mốc `deadline_at = 13:00:00+07:00`).
- **Nhánh làm việc Git**: `overnight/20261127-v30-overhaul` (giữ nguyên nhánh `main` và `0` thay đổi trên `package.json` / `package-lock.json` / `docs/source/source-manifest.json` / `docs/evidence/*.json` lịch sử).
- **Định vị đạo đức & học thuật bất biến**: Công cụ giáo dục ngôn ngữ phi lâm sàng tại gia đình (**Không chẩn đoán y khoa · Không điều trị · Không hiển thị phần trăm phát âm `%`**; dữ liệu trẻ em xử lý nội bộ 100% `childZeroCloudTransfer = true`, `calibrated = false`, `childDataUsed = false`, `G5-01` & `G5-03 = NOT_VERIFIED`).

---

## 1. Tóm Tắt Đột Phá Tự Huấn Luyện & Nâng Cấp Chuyên Sâu (`V32 → V33`)

### 1.1. Nội suy Không gian Trọng số `WiSE-FT` Xuyên 2 Họ Kiến trúc `PhoWhisper` (`14` Mô hình Ghim `SHA-256`)
Thực thi phương pháp **Weight-Space Ensembling for Fine-Tuning (`WiSE-FT`, Wortsman et al., ICML 2022)** theo công thức $W(\alpha) = (1-\alpha)W_0 + \alpha W_{\text{ft}}$ trên GPU `NVIDIA GeForce RTX 3060 Laptop GPU` với kiểm chứng tự động `transcriptLeakageCount = 0` đối với hợp `745` câu đánh giá cấm (`devClean116 ∪ devOpusMic116 ∪ blindHoldout77 ∪ v30Full378`) và khóa cứng `decoder.embed_tokens` + `proj_out.weight` (`lmHeadMaxAbsDiff = 0.0`):

| Mô hình cục bộ (`CTranslate2 int8`) | `model.bin` SHA-256 | `devClean116` | `devOpusMic116` | `blindHoldout77` | Giáo trình 5 Bậc `v30Full378` | Nhiễu / Cặp âm (`P50`) |
|---|---|---|---|---|---|---|
| `phowhisper-base-vi-short-v2` (V28 + 1-Pass VAD) | `54b53bcd...7dd2c93` | `94/116` (`81.03%`) | **`93/116` (`80.17%`)** | `37/77` (`48.05%`) | `205/378` (`54.23%`, `CER = 0.1148`) | `8/8` · **`7/7`** (`429 ms`) |
| `phowhisper-base-vi-5stage-v3` (V31 5 Bậc) | `bb37d6e0...b74af127` | `87/116` (`75.00%`) | `86/116` (`74.14%`) | `36/77` (`46.75%`) | `192/378` (`50.79%`, `CER = 0.1113`) | `8/8` · **`7/7`** (`439 ms`) |
| **`phowhisper-base-vi-5stage-v4` (V32 WiSE-FT $\alpha^*=0.35$ — Runtime `:8001`)** | **`275f9ae8...7bb448`** | **`90/116` (`77.59%`, `CER = 0.1049`)** | **`90/116` (`77.59%`, `CER = 0.1246`, `-44.3%` CER)** | **`40/77` (`51.95%`, `CER = 0.2186`)** | **`211/378` (`55.82%`, `CER = 0.1056`, B5 `0.0371`)** | **`8/8` · `7/7` (`432 ms`)** |
| `phowhisper-small-vi-short-v2` (V28 + 1-Pass VAD) | `34dfd541...959e01` | `85/116` (`73.28%`) | `82/116` (`70.69%`) | `45/77` (`58.44%`) | `223/378` (`58.99%`, `CER = 0.0956`) | `8/8` · `6/7` (`~1250 ms`) |
| **`phowhisper-small-vi-5stage-v3` (V33 WiSE-FT $\alpha^*=0.50$ — Đỉnh Độ Chính Xác)** | **`5cf1d226...4d8ac9`** | **`97/116` (`83.62%`, `CER = 0.0689`)** | **`92/116` (`79.31%`, `CER = 0.0872`, `-61.1%` CER)** | **`46/77` (`59.74%`, `CER = 0.1732`)** | **`248/378` (`65.61%`, `CER = 0.1111`, `+37` bài)** | **`8/8` · `6/7` (`~1250 ms`)** |

- Bằng chứng JSON tái lập: [v32-wiseft-asr-benchmark.json](evidence/v32-wiseft-asr-benchmark.json), [v33-phowhisper-small-5stage-wiseft.json](evidence/v33-phowhisper-small-5stage-wiseft.json) và kiểm định Bootstrap `2.000` lần lặp ($p < 10^{-6}$) tại [v33-statistical-bootstrap-and-confusion.json](evidence/v33-statistical-bootstrap-and-confusion.json).

### 1.2. Não Bộ Ngôn Ngữ Cục Bộ 10k 6 Đầu `STE-FP16 QAT` (`services/ai`)
- Nâng cấp `services/ai/train_vi_10k_brain.py` và `services/ai/vi_10k_brain.py` với huấn luyện nhận biết lượng tử **Straight-Through Estimator (`float16 -> float32`)**, đặc trưng hình thái phân tách khung truy vấn/học liệu (`meta:frame=item`, `meta:ictok`, `meta:ilen`) và sai số hiệu chuẩn 10 dải (`testEce`):
  - Tạo tác: `services/ai/models/vi_10k_brain_v1.npz` (`7.511.497` bytes = **`7.16 MiB < 8 MiB`**), `BRAIN_REVISION = "1bbeee2ff4af09da44539cd3966700e6a9bdb78c"`, `SHA-256 = "1bbeee2ff4af09da44539cd3966700e6a9bdb78c58bb85f82f4761ed73b92a5a"`.
  - **Đạt `100.0%` (`queryTestAcc = 1.0000`) trên toàn bộ 6 đầu truy vấn/ý định**; độ chính xác kiểm thử tổng hợp (`testAcc`) đạt: `intent = 100.0%` (`Macro-F1 = 1.0000`, `ECE = 0.0809`), `tone = 99.21%` (`ECE = 0.0389`), `pair = 99.13%` (`ECE = 0.0453`), `stage = 98.59%` (`ECE = 0.0348`), `topic = 98.38%` (`ECE = 0.0626`), `unit = 97.01%` (`ECE = 0.0236`, tổng thể `testEce = 0.0236–0.0809`; riêng trên mục học liệu trần `unit itemTestAcc = 89.25%` do trần Bayes lý thuyết giữa từ ghép `WORD` và cụm `PHRASE`), độ trễ suy luận **`0.64 ms/truy vấn`** ([v33-brain-ste-fp16-qat-report.json](evidence/v33-brain-ste-fp16-qat-report.json)).

### 1.3. Giao Diện 4D Canvas (`G1/G2`), Sách Đóng Quyển Word `.docx` & Bộ `15` Slides PowerPoint `.pptx`
- Tinh chỉnh huy hiệu tròn Buồng lái Nón Lá 4D trên `G1` (`sky-nonla-canvas.tsx`) không trùng tàu SVG cũ và giữ nguyên tỷ lệ `880 / 230` không xén nhãn `Tiếng 1 / Tiếng 2` trên `G2` (`tone-crystal-canvas.tsx`, `speech-games.css`), đạt **`10/10` cổng Chrome Layout `--strict`** (`85` mặt cắt, `0` lỗi console/từ cấm) và **`15/15` lượt giọng nói 5 Bậc trực tiếp (`429–471 ms`)** ([v31-full-sync-e2e-report.json](evidence/v31-full-sync-e2e-report.json)).
- Đồng bộ toàn bộ 6 chương thuyết minh, xuất bản lại cuốn Word [Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx](../../thesis-report/Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx) (`5.812.640` bytes = `5.676 KB` / `5,54 MiB`, `SHA-256 = c36572f52a322effe18df43868741fb8edbefa42bed65f709e6a311668cf1e11`, [v31-thesis-docx-manifest.json](evidence/v31-thesis-docx-manifest.json)) và bộ **15 Slides Widescreen `16:9`** [Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx](../../thesis-report/Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx) (`7.450.999` bytes = `7.276 KB` / `7,11 MiB`, `SHA-256 = 7d2a39bb0223117700111ab58489367cfaefce7077289eb46e6ac5bfd31454ed`, [v32-defense-slides-pptx.json](evidence/v32-defense-slides-pptx.json)).

---

## 2. Kết Quả Chuỗi Cổng Kiểm Chứng Toàn Kho Mã

1. **`node scripts/verify-checkpoint.mjs`**: **`19/19` cổng kiểm chứng `PASS` (`exitCode === 0`)** (`npm test`, `test:mobile` `50/50`, `test:prepush`, `typecheck`, `typecheck:mobile`, `expo lint`, `contracts:export` `90` ops, `audio:verify` `159/159`, `check:vnlaw` `10 GREEN_PASS`, `validate:docs`, `build:web`, `63/63` Speech Python tests, `25/25` AI Python tests, `5/5` DOCX/PPTX/Bootstrap tests, APK verification & `check:prepush`).
2. **`npx tsx artifacts/layout-v16-20261105/layout-gates.ts --mode=after --strict`**: **`10/10` cổng `PASS`** (`consoleErrors = 0`, `pageErrors = 0`, `externalReqs = 0`, `termViolations = 0`, `maxOverflowPx = 0px`, `minContrast = 5.22:1`).
3. **`npx tsx scripts/defense-preflight.ts`**: **`17/17` cổng `PASS` (`full-live`)** ([v33-defense-preflight-report.json](evidence/v33-defense-preflight-report.json)).
4. **Thẩm định Chéo 2 Critic Độc lập Chỉ đọc (`Round 3`)**: **`0` phát hiện mở (`P0 = 0, P1 = 0, P2 = 0, P3 = 0`)**.

---

## 3. Trạng Thái Cụm Dịch Vụ Đang Chạy Nóng Sẵn Sàng Trải Nghiệm Ngay

| Dịch vụ | Cổng nội bộ | Trạng thái | Cấu hình đang nạp |
|---|---|---|---|
| **Web Production (Next.js 16)** | `http://127.0.0.1:3000` | `200 OK` | `/`, `/library`, `/voice-lab`, `/defense-demo`, `/about`, `/workspace/guardian`, `/workspace/admin` (`camera=(self)`) |
| **Backend API (NestJS 11)** | `http://127.0.0.1:4000` | `200 OK` | `90` OpenAPI operations, `APP_ENV=demo`, `ALLOW_DEMO_SANDBOX_LOGIN=true` + `dev:worker` |
| **Speech ASR (FastAPI + CT2 int8)** | `http://127.0.0.1:8001` | `200 OK` (`warm: true`) | `SPEECH_MODEL=phowhisper-base-vi-5stage-v4` ($\alpha^*=0.35$, `P50 = 432 ms`, `calibrated: false`) |
| **Zero-PII AI (FastAPI + 6-Head Brain)** | `http://127.0.0.1:8002` | `200 OK` (`READY`) | `speakup-vi-10k-brain-v1` (`1bbeee2f...`, STE-FP16 `7.16 MiB`, `childZeroCloudTransfer: true`) |
| **PostgreSQL 17 · Redis 7 · S3Proxy · Mailpit** | `55432 · 16379 · 4569 · 8025` | `LISTENING` | `566` bài `APPROVED` công khai phủ đủ 5 Bậc + `10.000` mục `VALIDATED` + `6` Composite Indexes |
