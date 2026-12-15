# Kế hoạch hoàn thiện & nước rút nộp Đồ án Tốt nghiệp — SpeakUp Kids (Cập nhật v2.7.0 · 16/12/2026 · ĐH Đại Nam CNTT K17)

Cập nhật ngày **16/12/2026** (`Asia/Ho_Chi_Minh`) tại mốc **`v2.7.0`** theo lộ trình **Đồ án Tốt nghiệp Sinh viên K17 — Khoa Công nghệ Thông tin — Trường Đại học Đại Nam (`2026–2027`, GVHD: ThS. Lê Tuấn Anh)**: hoàn tất nộp Đề cương (`10–15/12/2026`), kiểm tra tiến độ (`11–15/01/2027`), nộp Khoa kiểm soát chất lượng (`22/02/2027`), và bảo vệ ĐATN (`08/03–06/06/2027`).
Nguồn chuẩn đối chiếu trạng thái kỹ thuật là [backlog.md](backlog.md) và [traceability.md](../quality/traceability.md); đề cương chuẩn mẫu Khoa CNTT lưu tại `docs/proposal/De_cuong_Ho_ten_ma_sv.docx`, kế hoạch tác chiến đếm ngược từng ngày tại **[thesis-submission-master-plan.md](thesis-submission-master-plan.md)**, hướng dẫn viết 6 chương cuốn thuyết minh tại **[thesis-report-chapters-guide.md](../defense/thesis-report-chapters-guide.md)** và toàn văn 6 chương đã đồng bộ `v2.7.0` tại **[00-TIEN-DO-THUC-HIEN-DU-AN.md](../thesis-report/00-TIEN-DO-THUC-HIEN-DU-AN.md)** → **[CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md](../thesis-report/CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md)**. Bộ prompt thực thi nền tảng: `docs/agents/completion-prompts.md`.

---

## 0. Bức tranh hoàn thành tính đến ngày 16/12/2026 (`V0 → V42 → v2.7.0`)

- **Toàn bộ quá trình chuyển đổi từ bản mẫu học thuật sang hệ thống sản xuất thực tế `v2.7.0` (`0` chế độ demo/sandbox, `98` OpenAPI 3.0.3 operations, `27` Prisma models + `perf_composite_indexes`, Next.js `16.5.1`) đã hoàn tất và vận hành trực tuyến**:
  - **Gỡ bỏ hoàn toàn Demo Mode, Cứng hóa Bảo mật Nhị phân `RIFF/WAV` & Hàng rào Lưu trữ 30 Ngày (`npm run admin:create`, `423 ACCOUNT_LOCKED`, `prepush-check.mjs`, Next.js `16.5.1`)**: Xóa bỏ hoàn toàn trang demo cũ, các tài khoản `demo.*@example.test`, hàm `demoSandboxLogin`, `/v1/auth/demo-login` và toàn bộ biến `ALLOW_DEMO_*`; khởi tạo quản trị viên tương tác không lưu mật khẩu xuống đĩa qua `npm run admin:create` (`scripts/admin-create.ts`); bổ sung kiểm tra biên subchunk & thời lượng `RIFF/WAV` chống fuzz trên API/Web/audit, khóa tạm tài khoản CSDL sau 5 lần sai trong 15 phút (`423 ACCOUNT_LOCKED`), hàng rào chặn đọc quá hạn `30` ngày toàn diện (`getAttempt`, `streamAttemptAudio`, `reviews`, `legacyProgress`, `progressReport`, `adminChildDetail360`), trần đọc luồng Worker `512 KiB`, chốt chặn đồng thời `503 SPEECH_UNAVAILABLE` (`MODEL_BUSY`), bộ đệm danh mục bài học `O(1)` TTL `30s`, hạn mức công bằng theo tài khoản chống lỗi `429` mạng NAT dùng chung, truyền phát âm thanh phân mảnh `Range`/`ETag` giới hạn bộ nhớ, báo cáo tiến bộ một lượt `O(N)`, gợi ý bài học một lượt `O(E + S)` nhanh gấp `50×–150×`, lọc thư viện nhận diện âm cuối/cặp `hỏi–ngã`/từ vùng miền, thu hồi xô hết hạn `O(1)` (`maxKeys = 10.000`), trần `consumedMfaTokens <= 10.000`, thu gọn định kỳ có biên `pruneExpiredAuthArtifacts` (`take: 500`) và telemetry bộ nhớ Worker chuẩn hóa mã tương quan không PII.
  - **Bộ Chấm Phát Âm Âm Vị & 6 Thanh Điệu Tiếng Việt Miền Bắc Hợp Nhất `wav2vec2-vi-north-pron-v2` (`int8` ONNX · `DSP v2.1` + Vector Hóa Lô CTC `v2.2` + Tiền Xử Lý Micro Không Méo `v2.7.0`) + Chuẩn Hóa Chính Tả Tiếng Việt Dùng Chung**:
    - Bộ chấm chính **`wav2vec2-vi-north-pron-v2`** ([registry.json](../../models/registry.json), [eval-final.md](../ai/eval-final.md), `onnxruntime` CPU `int8`, `0` phụ thuộc PyTorch runtime, **`155/155` Python speech unit tests + `47/47` Python script tests**) vận hành đồng nhất trên toàn bộ **5 Trò chơi Giọng nói** (`G1`, `G2`, `G3`, `/mua-chu` Adaptive WordRain 2.0, `/non-la-jump`), `/hoc` và `/voice-lab`: đồng bộ chuẩn hóa chính tả tiếng Việt dùng chung (`òa/oà`, `ủy/uỷ`, `óe/oé`, `khỏe/khoẻ`, `thúy/thuý`, `quý/qúy`, `gía/giá`, `xoài/xòai`, `khuỷu/khủyu`, phân biệt `"gì"` vs `"gi"` và giữ nguyên chính tả hiển thị gốc), tích hợp G2P **`48` âm vị miền Bắc**, đầu phân loại **`6` thanh điệu miền Bắc (`NorthernToneHead`)** hợp nhất quỹ đạo `1D-Viterbi F0` 5 chiều, chuẩn hóa `Child-VTLN`, **Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1**, quy hoạch động tiến CTC theo lô **`ctc_forward_log_likelihood_batch`** (**tăng tốc `3,4×–3,9×`**) và suy luận ONNX phi khóa song song `1,59×` cùng chuỗi chống nhiễu âm học thực tế **`condition_browser_mic_16k` (`v2.7.0`)** (khử xung nhấp nút `< 8 ms` + lọc lược hài nguồn xung SMPS `50/60 Hz` bậc `1..5×` + cổng phổ Wiener nhiễu quạt `< 4,2 kHz` + HPF `70 Hz` bậc 2 + AGC mềm + Limiter `1 dB` + `trim_silence_16k` sau `decode_audio`, giữ nguyên telemetry thô [ADR 0002](../adr/0002-transcript-evaluation-and-privacy-fence.md) & `0/94` sai khác `0,000000` trên mẫu sạch `val_eval`, phục hồi giọng nhỏ + xung lên `F1 = 0,8687`, nhiễu nguồn SMPS lên `0,8687`, nhiễu quạt `18 dB` lên `0,8317`, đồng thời bổ sung liftering khử đuôi vang lớp học có điều kiện `RT60_est >= 240 ms` phục hồi vang `350 ms` từ `0,7788 → 0,8491`, hồ đệm nháp `F0` theo luồng giảm `78,9%` cấp phát đỉnh NumPy, giải mã nhanh WAV đa định dạng `24-bit PCM` / `32-bit IEEE float` / `32–48 kHz` FIR Blackman `31-tap` không qua PyAV nhanh gấp `5,1×`, đo nhịp điệu câu nói `< 0,15 ms` `compute_utterance_prosody` và gắn nhãn hình dạng đường nét `F0` 6 thanh theo âm tiết không đổi phán quyết `syllableContourShapes`). Cổng phát hành mù đơn lần giữ nguyên bất biến `calibration.json` (`SHA-256 = 30e483c2...`) & `tone_classifier.onnx` (`SHA-256 = 8190cd7a...`, `calibrated = true` trên `val_eval_speaker_and_family_disjoint`, `childConsentFieldDataUsed = false`) và toàn bộ kết quả tập `test` đóng băng mù: **`PER = 9,95%`**, **6 thanh miền Bắc `91,25%`**, **`overallMispronunciationF1 = 89,86%`** (`+19,05 pp`, McNemar **`35 : 2`**), **`overallAccuracy = 88,89%`**, **`lnMinimalPairF1 = 100,00%`**, **`trChMinimalPairF1 = 100,00%`**, **`finalCodaF1 = 92,31%`**, **`sxMinimalPairF1 = 85,71%`**, **`toneMinimalPairF1 = 81,63%`**, **`adultCleanF1 = 90,67%`**, **`childVtlnF1 = 88,89%`**, **`falsePraiseRate = 1,59%` (`1/63`)**, độ trễ CPU `int8` **`P50 = 29,87 ms`** (`P95 = 42,55 ms` trên `/pronunciation/score`) và **`P50 = 46,43 ms`** (`P95 = 51,45 ms` trên `/pronunciation/quick`).
    - Giữ trọn họ **`14` cấu hình `PhoWhisper` ghim `SHA-256`** (dẫn đầu bởi **`phowhisper-base-vi-5stage-v4`** tại [engine.py](../../services/speech/engine.py)) làm nhánh chép lời tự do dự phòng (`SPEECH_FALLBACK_WHISPER=1`) cùng não bộ cục bộ 6 đầu **`speakup-vi-10k-brain-v1` (`STE-FP16 QAT`, `0,64 ms/truy vấn`)** và thác AI 3 tầng Zero-PII.
  - **Lộ Trình Học Hằng Ngày `/hoc` (`v2.7.0`), 5 Game Giọng Nói Hợp Nhất (`G1..G5`), Góc Phụ Huynh `/phu-huynh`, Phòng Thu Mẫu `/quan-tri/thu-mau` & Đồng Bộ Mobile TS `6.0`**:
    - **`/hoc` (Gương Khẩu Hình RAM-Only, SVG Lưỡi/Vòm Mềm/Môi, Vòng *Ôn Lại Từ Chưa Tròn* & Leitner 5 Hộp)**: Tích hợp *Gương khẩu hình tại máy — không lưu/gửi hình* (chỉ xử lý trên RAM), SVG mặt cắt dọc phân biệt rõ âm tắc miệng `-p/-t/-c` (đóng vòm mềm) với âm mũi `-m/-n/-ng` (mở vòm mềm) cùng đường lượn thanh `hỏi` (`Cả → Cà… a↑`) & thanh `ngã` gãy (`Sữa → Sựa-á`), vòng mini cuối bài ***Ôn lại từ chưa tròn* (`+5 XP`)**, `Nghe lại giọng con` & `So sánh chậm 0,8× (Mẫu → Con)`, 3 nhiệm vụ nhỏ mỗi ngày, vòng mục tiêu ngày (`DailyProgress`), Chuỗi ngày Nhân văn (`Humane Streak` + `streakFreezes`), *Giỏ thẻ nhớ lâu* **5 Hộp Leitner (`1 / 2 / 4 / 7 / 14` ngày, `ReviewItem`)**, bộ trộn 8 lượt `70/20/10` và phản hồi tô màu 3 phần âm tiết (**Âm đầu · Vần & Âm cuối · Thanh điệu**).
    - **Chế độ `ETHNIC_MINORITY` & Ghi chú L1 Vùng cao Zero-PII**: Ưu tiên **6 Thanh điệu & Âm cuối**, Bước 1 Nghe-Chọn (`LISTEN_SELECT`) tốc độ `0,8×`, 4 gói ghi chú tiếng mẹ đẻ vùng cao không lưu PII (*Chung vùng cao phía Bắc*, *Tày – Nùng*, *Thái – Mường*, *H'Mông – Dao* kèm mẹo *"Giữ khẩu hình"* khép âm cuối & cử chỉ tay 6 thanh điệu).
    - **5 Trò chơi Giọng nói Hợp nhất (`G1..G5`) & Trần Chống Cày điểm**: `/mua-chu` (Adaptive `WordRain 2.0` `60fps`), `/non-la-jump` (bổ sung cổng đồng ý thu âm + 5 bộ bài cặp tối thiểu đơn âm) và bộ trò chơi 4D `G1/G2/G3`, đi kèm trần chống cày điểm phía máy chủ (`<= 150 XP` & `<= 20 phút`/ngày/nguồn + giới hạn `60 req/phút`).
    - **`/phu-huynh` (`0` `%`), `/quan-tri/thu-mau` (`VoiceSample`), Trợ năng Web & Mobile Parity**: Biểu đồ `DailyProgress` 7 ngày (`recentDays` theo `Asia/Ho_Chi_Minh`), thẻ ***Gợi ý 5 phút tối nay cùng con*** tích hợp **nghe giọng mẫu miền Bắc `16 kHz` 1 chạm + công tắc chậm `0,8×`**, **ghim 1 chạm `1–3` nhóm âm trọng tâm**, nghe chậm `0,8×` lượt thu `UNCLEAR`, **phiếu in tuần A4 gấp đôi không chứa PII** (`0` biệt danh trẻ, `0` nhãn dân tộc nhạy cảm); hội tụ nguồn đơn nhãn âm vị chính tả học đường (`formatVietnameseG2pUnitDisplay`) cùng gợi ý đồng hành 10 nhóm + âm cuối + phương ngữ/tiếng mẹ đẻ cùng huấn luyện nhịp đồng đọc câu/truyện Bậc `4–5` (`buildParentProsodyAndPacingTip`), hoàn thiện `10/10` mặt cắt dọc thanh đạo (gồm `c/k/q`), nhịp 3 phách cụm từ, `Mouth Gym` chuẩn hóa cao độ trượt, dải giai điệu mục tiêu 6 thanh trên `G2`, nạp trước nhánh truyện, phát chậm `0,78×` & đối thoại `PEER` trên `G1..G3`, trình nghe đối âm `Mẫu ↔ Đối` & URL lọc chia sẻ trên `/library`, nghe khởi động `0,8×` trên `/mua-chu` & `/non-la-jump`, hàng đợi RAM `HocPendingDailyTurnQueue`, mặc định tiền đọc viết `4–6` tuổi, `WAI-ARIA aria-live`, phím tắt & `5` điểm tách gói `next/dynamic`; `/phu-huynh` có thẻ *Nhịp đồng hành 7 ngày & Giỏ thẻ nhớ lâu*; `/quan-tri/thu-mau` & `/workspace` có phím tắt duyệt hàng đợi `J/K/Space/X`, kiểm lô ONNX phiên thu 1 chạm, lọc bài thiếu học liệu đa phương tiện & xuất CSV chống chèn công thức; đoàn tàu tách tiếng `SyllableTrainDrill` đồng bộ thời lượng âm thanh, khởi tạo `OnboardingWizard` đủ 10 nhóm âm, ưu tiên âm cuối & nạp trước trên `AdventureMapView` / `LnListeningRound`; ứng dụng di động `apps/mobile` đồng bộ TypeScript `6.0`, chuẩn chạm `>= 48dp`, khóa chặt cổng phụ huynh `ParentGatePrompt` trong phiên trẻ & tự khóa khi xuống nền `AppState`, đồng bộ đồng hành 10 nhóm âm/phương ngữ, viên chọn nhánh truyện `G3` `storyBranches`, bộ đệm danh mục & bộ bài luyện trẻ em công khai không dữ liệu định danh `offline-catalog-cache.ts`, khôi phục micro 1 chạm sau ngắt âm thanh, phát chậm `0,78×`/`0,8×`, **`MobileTonightPlanCard`**, đủ 5 trò chơi giọng nói gồm *Nhảy Nón Lá* `NON_LA_JUMP`, duyệt lượt `UNCLEAR` `0,8×` & **`MobilePendingDailyTurnQueue`** (**`122/122` mobile tests**, **`388/388` monorepo tests**, **`18/18` khung nhìn E2E Desktop & Mobile qua 9 tuyến**, `LCP 33,5–172 ms`, `0` lỗi console).
  - **Kiểm toán Học liệu `2.606 / 2.606` (`audit-content.ts --strict`), E2E Playwright (`e2e/run-e2e.ts`), GitHub `SpeakUp_Kids` & VPS HTTPS**:
    - Kho học liệu 5 Bậc đạt **`2.606 / 2.606` bài hợp lệ (`invalidCount = 0`)** trên [content-audit.json](../data/content-audit.json); bộ kiểm thử E2E Playwright `e2e/run-e2e.ts` kiểm chứng đầu-cuối xác thực OTP thật, `/hoc`, `/mua-chu`, `/phu-huynh` và `/quan-tri/thu-mau`; kho mã nguồn chính thức đặt tại `https://github.com/Tuanhimmnz/SpeakUp_Kids.git` và vận hành trực tuyến qua HTTPS cô lập tài nguyên tại **`https://speakup.160-250-133-168.sslip.io`** ([vps-runbook.md](../ops/vps-runbook.md)).
    - Tuân thủ đầy đủ **6 văn bản pháp luật Việt Nam** (`91/2025/QH15`, `356/2025/NĐ-CP`, `102/2016/QH13`, `24/2018/QH14`, `116/2025/QH15`, `134/2025/QH15` — `npm run check:vnlaw` `10 GREEN_PASS`).

---

## 1. Hiện trạng đối chiếu Backlog (`46` Tickets `G0–G9` + Chuỗi Đại tu `V30–v2.7.0`)

| Nhóm trạng thái | Các hạng mục trong [backlog.md](backlog.md) | Ý nghĩa khi nộp Đồ án |
|---|---|---|
| **DONE / VERIFIED (`37/46` + mở rộng `V30–v2.7.0`)** | `G0-01..03, G0-05`, `G1-02..06`, `G2-01..03`, `G3-01`, `G4-01..04`, `G6-01..03`, `G7-01..07`, `G8-01, G8-03`, `G9-01..08` + `RV-01..RV-14` + `V30–V42` + `v1.0.0–v2.7.0` | Đã có đầy đủ mã nguồn sản xuất (`0` demo mode), `98` OpenAPI operations, `27` Prisma models, bộ chấm `wav2vec2-vi-north-pron-v2` ONNX `int8` (`F1 = 0,8986`, lô CTC `3,4×–3,9×`, Mic DSP `condition_browser_mic_16k`, `155/155` test Python giọng nói + `47/47` test kịch bản Python), `388/388` test Monorepo, `122/122` test Mobile, `18/18` E2E viewports, cuốn Đồ án 6 chương, bộ Slide `.pptx` 15 trang và triển khai HTTPS VPS thực tế. |
| **PARTIAL — Giới hạn môi trường / dữ liệu công bố trung thực (`9/46`)** | `G0-04` (mic vật lý thiết bị thật), `G1-01` & `G5-02` (Docker WSL VHDX cục bộ `BLOCKED`, thay bằng Windows Portable thật + VPS Compose `160.250.133.168`), `G3-02` & `G3-03` (cắm iPhone/Android vật lý thực tế), `G5-01` & `G5-03` (dữ liệu giọng trẻ em thực địa có IRB/consent `NOT_VERIFIED` — đã trang bị sẵn `/quan-tri/thu-mau`), `G8-02` (10k bài chờ duyệt giọng người cho từng mục sinh máy), `G8-04` (tầng neural chạy có fallback tất định) | Được tổng hợp minh bạch tại [limitations-matrix.md](../defense/limitations-matrix.md) — khẳng định đạo đức nghiên cứu và trung thực khoa học trước Hội đồng. |

---

## 2. Thế nào là "Đủ điều kiện Nộp Đồ án & Sẵn sàng Bảo vệ Xuất sắc"

1. **Mọi yêu cầu `R-01`…`R-15` có truy vết khép kín** tới mã nguồn, bài test tự động và tệp bằng chứng trong [traceability.md](../quality/traceability.md), tách bạch nghiêm ngặt **4 loại bằng chứng** (`E-1 fake-provider`, `E-2 real-model adult/disjoint val_eval benchmark`, `E-3 browser/mobile live E2E`, `E-4 child-data field clinical benchmark = NOT_VERIFIED`).
2. **Hợp đồng `98` OpenAPI operations, `27` Prisma models, `audit-content.ts --strict` (`2.606 / 2.606`), `validate:docs`, `check:vnlaw` và `check:prepush` đều xanh `100%`**.
3. **Bộ hồ sơ nộp Đồ án & Bảo vệ hoàn chỉnh 100%**:
   - Cuốn Thuyết minh Đồ án 6 Chương đóng quyển Word OpenXML (`docs/thesis-report/Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx`) kèm bản Markdown gốc ([00-TIEN-DO-THUC-HIEN-DU-AN.md](../thesis-report/00-TIEN-DO-THUC-HIEN-DU-AN.md)) và Đề cương Khoa CNTT (`docs/proposal/De_cuong_Ho_ten_ma_sv.docx`),
   - Bộ **15 Slides trình chiếu PowerPoint 16:9** (`docs/thesis-report/Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx`) đồng bộ với đề cương [slides-outline.md](../defense/slides-outline.md),
   - Kịch bản Trình diễn Bảo vệ trực tiếp 7 phút sử dụng tài khoản xác thực thực tế (`npm run admin:create` & tài khoản Phụ huynh đã xác minh) xuyên suốt `/hoc`, `/mua-chu`, `/phu-huynh`, `/voice-lab`, `/quan-tri/thu-mau` và `/workspace/admin` ([demo-runbook.md](../defense/demo-runbook.md), [defense-qa.md](../defense/defense-qa.md)).

---

## 3. Lộ trình tổng thể từ Khởi tạo đến Nộp Đồ án & Bảo vệ (`V0 → v2.7.0`)

| Giai đoạn | Mốc | Task backlog | Kết quả bàn giao | Cổng nghiệm thu (Exit Gate) |
|---|---|---|---|---|
| **P0** Nền tảng, Hợp đồng & Bảo mật | Hoàn tất `v2.7.0` | `G0-01..05`, [ADR 0007](../adr/0007-github-private-ios-ci.md), [ADR 0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md) | Monorepo chuẩn, hợp đồng Zod/OpenAPI **`98` ops**, **`27` Prisma models** (+ `perf_composite_indexes`), Next.js `16.5.1`, `0` demo endpoints, `npm run admin:create` | `validate:docs` & `check:prepush` `0` finding |
| **P1** Đa nền tảng Mobile | Hoàn tất `v2.7.0` | `G3-01..03`, [ADR 0008](../adr/0008-ios-lan-networking.md) | APK Android `0.4.0`, `ios-unsigned.yml`, đồng bộ `Lộ trình hôm nay`, 10 nhóm âm vị, 5 Bậc, 4 chế độ phương ngữ, 3 Game 4D `VOICE_AI_LIVE` & điểm AI ẩn mặc định | `test:mobile` `122/122` PASS + TS `6.0` + `expo lint` `0` warning |
| **P2** Học liệu 5 Bậc, Leitner & `/hoc` | Hoàn tất `v2.7.0` | `G4-04, G8-01..03`, `V30–v2.7.0` | `2.606 / 2.606` bài `APPROVED` kiểm định WAV `16 kHz`, `/hoc` (Gương khẩu hình tại máy, SVG vòm mềm/thanh điệu, *Ôn lại từ chưa tròn* `+5 XP`, Leitner 5 hộp), 5 Game giọng nói hợp nhất (`<= 150 XP` & `<= 20m`/ngày/nguồn) | `audit-content.ts --strict` `0` lỗi; `audio:verify` `159/159` PASS |
| **P3** Quyền riêng tư, `/phu-huynh` & `/quan-tri/thu-mau` | Hoàn tất `v2.7.0` | `G1-02..03, G2-02, G7-04..07`, `V31–v2.7.0` | `FOR UPDATE` + `dataEpoch`, `/phu-huynh` định tính `0` `%` (biểu đồ 7 ngày `Asia/Ho_Chi_Minh`, thẻ *Gợi ý 5 phút tối nay cùng con*, phiếu A4 gấp đôi không PII), `/quan-tri/thu-mau` Auto-QC + xuất `60/20/20` | `check:vnlaw` `10 GREEN_PASS`; backup drill PASS |
| **P4** `wav2vec2-vi-north-pron-v2` ONNX & `PhoWhisper` | Hoàn tất `v2.7.0` (`G5-01`, `G5-03` giữ `PARTIAL`) | `G5-01, G8-04, RV-13..14`, `V31–v2.7.0` | Bộ chấm chính `wav2vec2-vi-north-pron-v2` (`int8` ONNX · `DSP v2.1` + lô CTC `v2.2` `3,4×–3,9×`, cổng A/B mù chống rò rỉ `test`, `F1 = 89,86%`, `PER = 9,95%`, `Tone = 91,25%`, `L/N & TR/CH F1 = 100%`, `Âm cuối F1 = 92,31%`, `Khen nhầm = 1,59%`, **`P50 = 29,87 ms` / `46,43 ms`**) + `phowhisper-base-vi-5stage-v4` fallback | `0` PyTorch runtime, `155/155` Python speech tests (`+ 47/47` script tests), `0` rò rỉ PII |
| **P5** Thuyết minh 6 Chương, Slide & VPS HTTPS | Hoàn tất `v2.7.0` | `G6-01, G6-02` | Đề cương ĐH Đại Nam K17, 6 chương thuyết minh đồng bộ `v2.7.0` (`98` ops / `27` models), 15 slides `.pptx`, `18/18` E2E viewports (`LCP 33,5–172 ms`), VPS `https://speakup.160-250-133-168.sslip.io` | `validate:docs` `0` lỗi + `healthcheck.sh` PASS |
| **P6** Diễn tập & Bảo vệ | Ngày `T-0` | `G6-03` | Đăng nhập xác thực thật, trình diễn trực tiếp `/`, `/hoc`, `/mua-chu`, `/phu-huynh`, `/voice-lab`, `/quan-tri/thu-mau`, `/workspace/admin` | Demo `7 phút` trôi chảy + trả lời phản biện |

```mermaid
flowchart LR
  P0["P0 Hợp đồng 98 OpenAPI Ops & 27 Models"] --> P1["P1 Mobile Android/iOS Parity"]
  P0 --> P2["P2 Giáo trình 2.606 Bài + /hoc Leitner & /mua-chu"]
  P2 --> P3["P3 Consent Epoch + /phu-huynh + /quan-tri/thu-mau"]
  P1 --> P3
  P3 --> P4["P4 wav2vec2-vi-north-pron-v2 ONNX + PhoWhisper"]
  P4 --> P5["P5 Thuyết minh 6 Chương + PPTX 15 Slides + VPS HTTPS"]
  P5 --> P6["P6 Diễn tập & Bảo Vệ Hội Đồng"]
```

---

## 4. Quy trình iOS trên Windows qua GitHub Actions (`\$0` Chi phí)

```mermaid
flowchart LR
  A["Windows: kiểm tra check:prepush + push SpeakUp_Kids"] --> B["GitHub Actions macOS runner"]
  B --> C["expo prebuild ios + pod install"]
  C --> D["xcodebuild iphoneos, CODE_SIGNING_ALLOWED=NO"]
  D --> E["Đóng gói Payload thành .ipa, upload-artifact"]
  E --> F["Windows tải artifact .ipa"]
  F --> G["Sideloadly + Apple ID cá nhân miễn phí"]
  G --> H["iPhone: Developer Mode, Trust chứng chỉ 7 ngày"]
  H --> I["Checklist R-11 bằng giọng người lớn"]
```

Chi tiết cấu hình mạng LAN an toàn (`mkcert` HTTPS khuyến nghị vs HTTP LAN dự phòng) xem tại [ADR 0007](../adr/0007-github-private-ios-ci.md), [ADR 0008](../adr/0008-ios-lan-networking.md) và [ios-runbook.md](../ios-runbook.md).

---

## 5. Các quyết định dành cho Sinh viên khi Nộp bài & Sau Bảo vệ

> [!IMPORTANT]
> **Ba điểm cần lưu ý khi đóng gói nộp Khoa / Bộ môn**:
> 1. **Tuyệt đối chạy `npm run check:prepush` và `npm run validate:docs` trước khi nén `.zip` nộp mã nguồn hoặc đẩy Git**: không bao giờ chép `.env`, `.local/`, `.cache/` hay tệp ghi âm cá nhân vào gói mã nguồn nộp trên LMS.
> 2. **Giữ nguyên tính trung thực học thuật của các bộ dữ liệu đánh giá**: khi trình bày Chương 2 và Chương 5, phân biệt rõ bộ chấm âm vị chính **`wav2vec2-vi-north-pron-v2`** (được hiệu chuẩn ngưỡng `calibrated = true` trên tập kiểm định bất giao người nói & họ từ `val_eval`, `childConsentFieldDataUsed = false`) với mô hình chép lời dự phòng **`phowhisper-base-vi-5stage-v4`**, đồng thời tuyên bố rõ kiểm định lâm sàng trên ngữ liệu giọng trẻ em thực địa (`G5-01`, `G5-03`) vẫn ở trạng thái `NOT_VERIFIED` cho đến khi có phê duyệt Hội đồng Đạo đức (IRB) — được hỗ trợ trực tiếp bởi công cụ `/quan-tri/thu-mau`.
> 3. **Vận hành thực tế không dùng tài khoản Demo**: chuẩn bị sẵn tài khoản `ADMIN` tạo qua `npm run admin:create` và tài khoản Phụ huynh đã xác minh email trên máy trạm bảo vệ cũng như trên máy chủ dự phòng `https://speakup.160-250-133-168.sslip.io`.

---

## 6. Quản trị rủi ro ngày Nộp bài & Ngày Bảo vệ

| Rủi ro | Biện pháp phòng ngừa đã trang bị sẵn trong dự án |
|---|---|
| Microphone hội trường bị nhiễu hoặc mất driver | Bấm chọn ngay trong **bộ thẻ đối âm 8 nhóm âm vị tiếng Việt** trên `/voice-lab` hoặc chuyển sang chế độ xác nhận phụ huynh — vẫn đi qua 100% pipeline âm học thật. |
| Hội đồng hỏi sâu về khác biệt giữa `wav2vec2-vi-north-pron-v2` và `PhoWhisper` | Trình bày kiến trúc `Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1 + 6-class NorthernToneHead` (`F1 = 89,86%`, `PER = 9,95%`, `Tone = 91,25%`, `L/N & TR/CH F1 = 100%`, `Âm cuối F1 = 92,31%`, `Khen nhầm = 1,59%`, McNemar `35 : 2`, **`P50 = 29,87 ms` (`score`) / `46,43 ms` (`quick`)** CPU `int8`) đối sánh trực tiếp với giải mã tự do `PhoWhisper` và phản hồi 3 phần âm tiết trên `/hoc`. |
| Máy tính cá nhân gặp sự cố phần cứng sát giờ bảo vệ | Chuyển ngay sang bản triển khai trực tuyến HTTPS cô lập tài nguyên tại **`https://speakup.160-250-133-168.sslip.io`** ([vps-runbook.md](../ops/vps-runbook.md)). |
| Lệch số liệu giữa thuyết minh 6 chương và kho mã | Đối chiếu thống nhất **`98` OpenAPI operations**, **`27` Prisma models**, **`2.606` bài 5 Bậc hợp lệ** qua `npm run validate:docs` và `npx tsx scripts/audit-content.ts --strict`. |
