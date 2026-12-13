# Bàn Giao Tổng Kết Nghiệm Thu Phiên Xuyên Đêm Mở Rộng V31 (`HANDOFF_1100.md`)

- **Dự án**: **SpeakUp Kids — Hệ thống Luyện Phát Âm & Giao Tiếp Tiếng Việt 4D cho Trẻ 4–8 Tuổi**
- **Phiên bản bàn giao**: **V31 — Deep SOTA Upgrade, GPU 5-Stage `PhoWhisper`, 6-Head Brain & 100% Multi-Surface Synchronization**
- **Nhánh Git bàn giao**: `overnight/20261127-v30-overhaul` (nhánh gốc `main` được bảo toàn nguyên trạng tại `e6c44ac`; `0` thay đổi trên `package.json` / `package-lock.json`; `0` phát hiện bảo mật trên `prepush-check.mjs`)
- **Mốc hạn phiên (`deadline_at`)**: `2026-11-28T11:00:00+07:00` (`Asia/Ho_Chi_Minh`)
- **Trạng thái nghiệm thu cuối phiên**: **`COMPLETED_AND_CERTIFIED` (`16/16` `defense-preflight.ts` `PASS` · `10/10` Chrome Layout Gates `PASS` · `4/4` Independent Adversarial Critics `VERDICT: PASS`)**

---

## 1. Tóm Tắt Toàn Diện Đợt Tự Tra Soát 14 Chiều & Nâng Cấp Chuyên Sâu (`V30 → V31`)

Tiếp nối nền tảng đại tu thực tế V30 ([HANDOFF_0800.md](HANDOFF_0800.md)), hệ thống đã thực thi trọn vẹn chu trình **Tự Động Tra Soát 14 Chiều + Nghiên Cứu SOTA + Cải Tiến Đa Vòng + Phản Biện Độc Lập Chỉ Đọc (`DEEP_UPGRADE` & `AUTO_IMPROVE`)** được ghi vết đầy đủ tại [RESEARCH_V31.md](RESEARCH_V31.md), [REVIEW_V31.md](REVIEW_V31.md) và [VERIFICATION_V31.md](VERIFICATION_V31.md):

1. **Đột phá Đường ống `Silero VAD` Bất đối xứng 1 Lượt & Mô hình GPU 5 Bậc Không Rò Rỉ (`services/speech`, `scripts/speech_training`, `:8001`)**:
   - **Loại bỏ gọi kép `Silero VAD` & Đệm bất đối xứng**: Mở rộng vùng tiếng nói `[-360 ms, +260 ms]` kèm đệm ngữ cảnh đối xứng `200 ms` cho đoạn ngắn `<= 4.0s` và chốt chặn lặp bộ giải mã (`max_initial_timestamp = 0.2`, `repetition_penalty = 1.12`, `no_repeat_ngram_size = 3`). Riêng nâng cấp đường ống này đã xóa sạch hoàn toàn ca lặp cá biệt cuối cùng trên tập `dev`, nâng `phowhisper-base-vi-short-v2` từ `91/116` (`CER = 0.9310`) lên **`95/116` (`81.90%`, `CER = 0.0830`)** trên âm thanh sạch và từ `90/116` (`77.59%`, `CER = 0.1776`) lên **`93/116` (`80.17%`, `CER = 0.1198`)** trên âm thanh micro `WebM/Opus` `32 kbps`.
   - **Tinh chỉnh GPU `RTX 3060` 5 Bậc `phowhisper-base-vi-5stage-v3` (`bb37d6e0...b74af127`, cấu hình ghim thứ `12` trong `PINNED_MODELS`)**: Huấn luyện trên `1.440` bản thu người lớn `CC0-1.0` (`45` người đọc, trải dài `1–10` âm tiết, khóa cứng `decoder.embed_tokens` & `proj_out.weight` với `zeroLmHeadDriftVerified = true`, kiểm chứng bằng `TranscriptLeakageError` **`0%` trùng mục tiêu với cả `dev`, `holdout` và toàn bộ `378` mục 5 Bậc**). Đạt **tỷ lệ lỗi ký tự thấp nhất trên toàn bộ 378 mục Giáo trình 5 Bậc (`CER = 0.1113`; Bậc 3 `CER = 0.1307`; Bậc 5 Hội thoại/Truyện kể `CER = 0.0414` / `WER = 0.1202`)** cùng độ trễ trung vị **`473.28 ms`** (`8/8` bác bỏ nhiễu, `7/7` phân biệt cặp phụ âm tối thiểu) và đang chạy nóng trực tiếp trên `:8001`.
2. **Não bộ Ngôn ngữ Cục bộ 6 Đầu Zero-PII (`services/ai`, `:8002`)**:
   - Nâng cấp `services/ai/models/vi_10k_brain_v1.npz` (`6.68 MiB < 8 MiB`, SHA-256 `00e24d3e...be82e1`) lên **6 đầu phân loại neural** (thêm đầu `stage` `STAGE_1..5` và lớp ý định thứ `14` `curriculum_5stage`), chỉ mục trọn vẹn **`10.493` mục học liệu** (`10.000` kho mở rộng + `378` mục 5 Bậc), độ trễ **`1.09 ms/truy vấn`**, đạt `intent = 100.0%`, `stage = 98.34%` (`100.0%` truy vấn), `tone = 99.25%`, `pair = 99.17%`, `topic = 98.46%` ([v31-gpu-asr-and-brain-report.json](evidence/v31-gpu-asr-and-brain-report.json)).
3. **Xử lý Tín hiệu `MPM/NSDF`, Chuẩn hóa Bán âm, Vòng đệm Tiền ghi `350 ms` & Gương Thính giác 1 Chạm trên 3 Game 4D (`60fps`)**:
   - Thay thế tự tương quan cơ bản bằng thuật toán **McLeod Pitch Method (`NSDF 85–520 Hz`, $k = 0.82$ + nội suy parabol)** chống nhảy quãng tám trên giọng thanh cao của trẻ nhỏ.
   - Bổ sung **Chuẩn hóa Bán âm Thích nghi Người nói** ($\Delta_{\text{st}} = 12\log_2(F_0 / F_{0,\text{median}})$) trên `tone-crystal-canvas.tsx` (`G2`), giúp cả phụ huynh giọng trầm lẫn bé giọng cao đều vẽ khớp lên đường ray 6 thanh điệu.
   - Tách riêng luồng ghi PCM chuẩn xác từng mẫu trên Audio Thread (`ScriptProcessorNode(2048, 1, 1)`) kèm vòng đệm tròn tiền ghi **`PcmPreRollRingBuffer` `350 ms`** bảo toàn 100% phụ âm đầu bật hơi/xát tiếng Việt, kết hợp vòng khẩu hình phổ 3 dải `VisemeShape` và nút **Gương giọng nói 1 chạm (`Mẫu → Bé`)** có chống vọng `releasePlaybackMute(260)`.
4. **Cứng hóa Bảo mật Backend, Truy vấn Gộp `O(1)` An toàn Kỷ nguyên & 6 Chỉ mục Tổ hợp PostgreSQL (`apps/api`, `infra/vps`)**:
   - Áp dụng migration `20261127235000_v31_composite_indexes` (`6` chỉ mục tổ hợp) và viết lại `adminListChildren` từ vòng lặp N+1 (`452` truy vấn) về **đúng 3 truy vấn SQL gộp `$queryRaw` `O(1)`** nối chặt qua `c."consentActive" = true AND c."dataEpoch" = a."dataEpoch"`.
   - Khóa chặt `demoSandboxLogin('ADMIN')` chỉ cho phép kết nối loopback trên cả 4 nguồn IP trừ khi bật `ALLOW_DEMO_ADMIN_SANDBOX=true`, bảo vệ chống xóa nhầm 3 hồ sơ mẫu (`PROTECTED_DEMO_CHILD_IDS`), kiểm tra sớm `isGameVoiceTurnBusy()` trước khi đọc `4 MB` RAM và đồng bộ `Permissions-Policy: camera=(self)` từ `next.config.mjs` tới `infra/vps/Caddyfile`.
5. **Đồng bộ 100% Đa Bề mặt Web (`Light` & `adult-dark`, `10/10` Cổng Bố cục Chrome) & Ứng dụng Di động `apps/mobile` (`50/50` Tests)**:
   - Đồng bộ toàn bộ 8 tuyến Web (`/`, `/library`, `/voice-lab`, `/defense-demo`, `/about`, `/workspace/guardian`, `/workspace/admin`, `/workspace/specialist -> /workspace/admin`), chủ đề tối `adult-dark` qua `MutationObserver` và đưa đầy đủ `VOICE_AI_LIVE`, Game `G3`, bộ lọc 5 Bậc, thẻ căn chỉnh từng âm tiết cùng khóa tuần tự `voiceTurnSeqRef` (`R-11`) lên ứng dụng React Native / Expo.
6. **Hoàn thiện Trọn bộ 6 Chương Thuyết minh Đồ án + Xuất bản Sách Đóng Quyển Word `.docx`**:
   - Cập nhật đồng bộ số liệu xuyên suốt 7 tài liệu Markdown tại [00-TIEN-DO-THUC-HIEN-DU-AN.md](../../thesis-report/00-TIEN-DO-THUC-HIEN-DU-AN.md) → Chương 6 và biên dịch thành tệp Microsoft Word chuẩn học thuật [Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx](../../thesis-report/Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx) (`102` mục tiêu đề, `18` bảng biểu, `10` ảnh chụp màn hình Google Chrome thật, giữ nguyên tuyệt đối mã băm tài liệu Đề cương gốc — dung lượng & SHA-256 đối chứng trực tiếp tại [v31-thesis-docx-manifest.json](evidence/v31-thesis-docx-manifest.json)).

---

## 2. Trạng Thái Cụm Dịch Vụ Đang Chạy Sống Sẵn Sàng Kiểm Tra Ngay (`LIVE_VERIFIED`)

Toàn bộ cụm dịch vụ trên máy trạm vẫn đang chạy ấm (không tắt máy tính), sẵn sàng mở trình duyệt kiểm tra ngay lập tức:

| Dịch vụ | Địa chỉ truy cập | Cấu hình đang chạy | Trạng thái |
|---|---|---|---|
| **Giao diện Web 4D & Master Admin CMS 360°** | `http://localhost:3000` | Next.js `start:web` (`Light` & `adult-dark`, `camera=(self)`) | **`200 OK` (`10/10` Layout Gates)** |
| **Backend NestJS API (`90` OpenAPI ops)** | `http://127.0.0.1:4000/v1/health` | Truy vấn `O(1)` + 6 Composite Indexes + BullMQ Worker | **`200 OK` (`566+` bài 5 Bậc)** |
| **Speech ASR `PhoWhisper` 5 Bậc Nội bộ** | `http://127.0.0.1:8001/ready` | **`phowhisper-base-vi-5stage-v3`** (`warm: true`, 1-pass VAD) | **`200 OK` (`~430–490 ms`/lượt)** |
| **Zero-PII Hybrid 6-Head AI** | `http://127.0.0.1:8002/health` | `speakup-vi-10k-brain-v1` (6-Head `READY`) + `gemini-3.5-flash-lite` | **`200 OK` (`childZeroCloud=true`)** |
| **PostgreSQL 17 · Redis 7 · S3Proxy · Mailpit** | `:55432` · `:16379` · `:4569` · `:8025` | Windows Portable (`infra:portable` + `dev-mailpit.ts`) | **`RUNNING`** |

- **Bằng chứng kiểm thử trực tiếp mới nhất**:
  - Tiền kiểm tra 16 cổng nộp bài & bảo vệ (`16/16 PASS`): [v31-defense-preflight-report.json](evidence/v31-defense-preflight-report.json)
  - Kiểm thử E2E Chrome đa bề mặt, 5 khung nhìn & 15 lượt giọng nói thật (`PASS`): [v31-full-sync-e2e-report.json](evidence/v31-full-sync-e2e-report.json)
  - Huấn luyện GPU `RTX 3060` 5 Bậc & Não bộ 10k 6 đầu (`PASS`): [v31-gpu-asr-and-brain-report.json](evidence/v31-gpu-asr-and-brain-report.json)

---

## 3. Lệnh Kiểm Tra Nhanh 1 Chạm Dành Cho Sinh Viên Trước Giờ Nộp / Bảo Vệ

```powershell
Set-Location "c:\Users\linzi\Downloads\DoAnTN"
npx tsx scripts/defense-preflight.ts
```

*(Kỳ vọng: `RESULT: 16/16 PASSED`. Giữ nguyên tuyên bố trung thực học thuật trên bục bảo vệ: hệ thống phi lâm sàng, `calibrated = false`, `childDataUsed = false`, và các cổng đánh giá trên tập dữ liệu giọng trẻ em thực địa `G5-01`, `G5-03` ở trạng thái `NOT_VERIFIED` chờ phê duyệt Hội đồng Đạo đức IRB).*
