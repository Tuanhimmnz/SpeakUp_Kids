# Báo Cáo Kiểm Chứng Đa Tầng & Nghiệm Thu Chéo V31 (`VERIFICATION_V31.md`)

- **Phiên bản kiểm định**: **SpeakUp Kids V31 — Deep SOTA Upgrade & Multi-Surface Synchronization**
- **Thời điểm thực hiện**: `2026-11-28T02:32+07:00` (`Asia/Ho_Chi_Minh`)
- **Nhánh Git làm việc**: `overnight/20261127-v30-overhaul` (`0` thay đổi trên `package.json` / `package-lock.json`, `0` phát hiện bảo mật trên `prepush-check.mjs`)

---

## 1. Tổng Hợp Kết Quả 4 Vòng Phản Biện Độc Lập Chỉ Đọc (`Independent Adversarial Critics`)

Mỗi miền nâng cấp của V31 đều được kiểm toán độc lập bởi một tác nhân `research` chỉ đọc riêng biệt (không tự chấm bài của chính mình):

| Tác nhân Critic Độc lập | Phạm vi mã nguồn & bằng chứng kiểm toán | Kết quả Vòng 1 | Xử lý Khắc phục Vòng 2 | Kết luận Cuối |
|---|---|---|---|---|
| **`Critic-V31-Mobile-Security-DB`** (`17d9ed63`) | `apps/api/**`, `packages/contracts/**`, `apps/mobile/**`, `infra/vps/**`, `scripts/vps/**` | Phát hiện ghi đè nhầm bản cũ trên `platform.ts`/`next.config.mjs` & đua dọn dẹp `voiceTurnSeqRef` trên Mobile | Khôi phục sạch từ `HEAD` (`65fea61`), áp đúng các hunk V31 phẫu thuật, bổ sung `voiceTurnSeqRef` + `stopSoloMetering()` + khóa thanh lọc khi đang chơi | **`VERDICT: PASS` (`0 P0/P1/P2`)** |
| **`Critic-V31-DSP-Games-Child`** (`7b2f1402`) | `apps/web/app/components/speech-games/**`, `child-practice-view.tsx`, `adventure-map-view.tsx`, `child.css`, `games.css` | Phát hiện lấy mẫu PCM trên `rAF` lệch pha WASAPI & thiếu nhả chắn vọng `releasePlaybackMute` khi nghe Gương `Mẫu → Bé` | Chuyển thu PCM sang Audio Thread `ScriptProcessorNode(2048,1,1) -> zeroGain(0)` + `PcmPreRollRingBuffer` `350 ms`, thêm `releasePlaybackMute(260)` & khử `NaN/Infinity` | **`VERDICT: PASS` (`0 P0/P1/P2`)** |
| **`Critic-V31-Web-Surfaces-DarkMode`** (`a3720530`) | `/library`, `/voice-lab`, `/defense-demo`, `/about`, `admin-console.tsx`, `guardian-dashboard.tsx`, `adult.css`, `pages.css` | Phát hiện thiếu đồng bộ biến tối `adult-dark` tức thời trên `AdminConsole` & cần thu gọn ngăn kéo lọc để đạt `G-L4` | Bổ sung `MutationObserver` theo dõi `html[data-theme="adult-dark"]`, tinh chỉnh ngăn kéo `<details>` và độ rộng cột bảng quản trị 360° không cắt chữ | **`VERDICT: PASS` (`0 P0/P1/P2`)** |
| **`Critic-V31-ML-Speech`** (`562b68a4`) | `services/speech/**`, `services/ai/**`, `scripts/speech_training/**`, [v31-gpu-asr-and-brain-report.json](evidence/v31-gpu-asr-and-brain-report.json) | Kiểm chứng mã băm 12 mô hình ASR, `TranscriptLeakageError` `0%` rò rỉ trên `378` mục V30, `8/8` chặn nhiễu, não 6 đầu `< 8 MiB` & tường lửa Zero-PII `422` | Đồng bộ tên mảng trọng số `stage_w1..stage_b2` trong mô tả JSON khớp tuyệt đối tạo tác `.npz` | **`VERDICT: PASS` (`0 P0/P1/P2`)** |

---

## 2. Bảng Kết Quả Kiểm Thử Tự Động Toàn Kho Mã (Automated Verification Matrix)

| Tầng kiểm định | Lệnh thực thi kiểm chứng | Chỉ số định lượng đạt được | Trạng thái |
|---|---|---|---|
| **1. Hợp đồng OpenAPI & Tài liệu** | `npm run contracts:export` & `npx tsx scripts/validate-docs.ts` | **`90` OpenAPI operations**, `46` tickets, `15` yêu cầu `R-01..R-15`, `5` biểu đồ tuần tự, **`1.090+` liên kết nội bộ hợp lệ** | **`PASS`** |
| **2. Kiểm tra Kiểu tĩnh TypeScript** | `npm run typecheck` & `npm run typecheck:mobile` | `0` lỗi kiểu tĩnh trên toàn bộ `@speakup/contracts`, `@speakup/api`, `@speakup/web`, `@speakup/mobile` | **`PASS`** |
| **3. Kiểm thử Đơn vị & Tích hợp Monorepo** | `npm test` | Xanh 100% toàn bộ bài test hợp đồng ngữ âm NFC, Needleman–Wunsch, khóa dòng PostgreSQL `FOR UPDATE` + `dataEpoch`, bảo mật V31 (`v31-security-and-contracts.test.ts`), DSP `MPM/NSDF` (`v31-mpm-pitch-and-viseme.test.ts`, `54/54` Web tests) | **`PASS`** |
| **4. Kiểm thử Ứng dụng Di động V31** | `npm run test:mobile` & `npx expo lint` (`apps/mobile`) | **`50/50` bài kiểm thử Mobile `PASS`** (bao gồm `v31-mobile-parity.test.ts`), `0` lỗi / `0` cảnh báo lint | **`PASS`** |
| **5. Kiểm thử Dịch vụ Python (ASR, AI 6-Head & Huấn luyện)** | `unittest discover` trên `services/speech`, `services/ai`, `scripts/speech_training` | **`63/63` Speech tests + `25/25` AI 6-Head tests + `22` Training/Firewall tests = `110` tests `OK` (`0` lỗi)** | **`PASS`** |
| **6. Đo Định lượng Bố cục Google Chrome** | `npx tsx artifacts/layout-v16-20261105/layout-gates.ts --mode=after --strict` | **`10/10` cổng `G-L1..G-L10 PASS`** trên `81` mặt cắt (`maxOverflowPx = 0px`, `overlapCount = 0`, `minContrast = 5.22:1`, `touchViolations = 0`, `consoleErrors = 0`) | **`PASS`** |
| **7. Kiểm thử E2E Đa Bề mặt & 15 Lượt Giọng Nói Thật** | `npx tsx scripts/verify-v31-full-sync-e2e.ts` | **`8` tuyến × `5` khung nhìn (`360..1440`) × `Light` + `adult-dark`**, `camera=(self)` hợp lệ, chặn xóa 3 hồ sơ mẫu, **`15/15` lượt giọng nói thật qua `phowhisper-base-vi-5stage-v3` trong `429–492 ms`** ([v31-full-sync-e2e-report.json](evidence/v31-full-sync-e2e-report.json)) | **`PASS`** |
| **8. Kiểm toán Pháp luật VN & Bảo mật Git** | `npm run check:vnlaw` & `node scripts/prepush-check.mjs` | **`10 GREEN_PASS`, `1 GRAY_NA`, `0 RED_FIX_NOW`** trên 6 đạo luật VN; `0` phát hiện lộ khóa bí mật hoặc tệp âm thanh trên hơn `8.000` tệp | **`PASS`** |
| **9. Cuốn Thuyết minh Word `.docx` & Tiền kiểm Bảo vệ** | `python scripts/export-v31-thesis-docx.py` & `npx tsx scripts/defense-preflight.ts` | Xuất bản `Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx` (`7` chương/tiến độ, `102` tiêu đề, `18` bảng, `10` ảnh chụp Chrome thật; dung lượng & SHA-256 tại [v31-thesis-docx-manifest.json](evidence/v31-thesis-docx-manifest.json)) & **`16/16` cổng `PF-01..PF-16 PASS`** ([v31-defense-preflight-report.json](evidence/v31-defense-preflight-report.json)) | **`PASS`** |

---

## 3. Tóm Tắt Đột Phá Thực Nghiệm GPU `RTX 3060` & Não Bộ 10k 6 Đầu (`V31`)

1. **Đường ống `Silero VAD` Bất đối xứng 1 Lượt (`vad_pre_pad_ms = 360 ms`, `vad_post_pad_ms = 260 ms` + `200 ms` context pad)**:
   - Xóa sổ hoàn toàn hiện tượng lặp đuôi cá biệt cuối cùng trên tập `dev`, nâng `phowhisper-base-vi-short-v2` từ `91/116` (`CER = 0.9310`) lên **`95/116` (`81.90%`, `CER = 0.0830`)** trên âm thanh sạch và từ `90/116` (`77.59%`, `CER = 0.1776`) lên **`93/116` (`80.17%`, `CER = 0.1198`)** trên âm thanh micro `WebM/Opus` `32 kbps`, đồng thời giảm `CER` trên `holdout` mù xuống **`0.2326`**.
2. **Mô hình Chuyên biệt 5 Bậc Không Rò Rỉ `phowhisper-base-vi-5stage-v3` (`bb37d6e0...b74af127`)**:
   - Tinh chỉnh trên `1.440` mẫu người lớn `CC0-1.0` (`45` người nói, `1–10` âm tiết, `childDataUsed = false`, `0%` trùng mục tiêu với `dev`, `holdout` và toàn bộ `378` bài 5 Bậc, `0` trôi đầu ngôn ngữ `embed_tokens`/`proj_out`), đạt **`CER = 0.1113` thấp nhất trên toàn bộ 378 mục 5 Bậc** (`Stage 3 CER = 0.1307`, `Stage 5 CER = 0.0414`), độ trễ trung vị **`473.28 ms`** (`-39.3%`), `8/8` bác bỏ nhiễu và `7/7` phân biệt cặp tối thiểu.
3. **Não bộ Ngôn ngữ Cục bộ 6 Đầu `vi_10k_brain_v1.npz` (`00e24d3e...be82e1`, `6.68 MiB < 8 MiB`)**:
   - Chỉ mục trọn vẹn `10.493` mục (`10.000` kho mở rộng + `378` mục 5 Bậc), độ trễ `1.09 ms/truy vấn`, đạt `intent = 100.0%`, `stage = 98.34%` (`100.0%` truy vấn), `tone = 99.25%`, `pair = 99.17%`, `topic = 98.46%`.
4. **Ranh giới Trung thực Học thuật Bất biến**: Giữ nguyên `calibrated = false`, `recognitionConfidence = null`, `childDataUsed = false`, và công bố minh bạch hai cổng dữ liệu giọng trẻ thực địa `G5-01` & `G5-03 = NOT_VERIFIED`.
