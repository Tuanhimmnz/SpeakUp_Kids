# Ma Trận Tự Tra Soát 14 Chiều & Nâng Cấp Sâu V31 (`REVIEW_V31.md`)

- **Chế độ vận hành**: `DEEP_UPGRADE` + `AUTO_IMPROVE` (tự rà soát toàn diện 14 chiều kỹ thuật, sửa triệt để và thẩm định chéo độc lập đến mốc `11:00+07:00`).
- **Phạm vi kiểm toán**: Toàn bộ kho mã Monorepo (`packages/contracts`, `apps/api`, `apps/worker`, `apps/web`, `apps/mobile`, `services/speech`, `services/ai`, `infra/vps`, `scripts/`, `docs/thesis-report/`).

---

## 1. Bảng Đánh Giá Sức Khỏe Hệ Thống Theo 14 Chiều Kỹ Thuật

| # | Chiều Đánh Giá | Hiện Trạng Cuối V30 | Nâng Cấp Trọng Tâm Ở V31 | Mục Tiêu Kiểm Chứng |
|---|---|---|---|---|
| 1 | **Kiến trúc & Đồng bộ Hợp đồng** | `90` OpenAPI operations; còn lệch nhỏ ở `confusionPair` hỏi/ngã và thông điệp `G3` `ADULT_CONFIRM_HOLD` | Chuẩn hóa `@speakup/contracts`, đồng bộ 100% giữa API, Web, Mobile và AI 6-head | `contracts:export` + `typecheck` = `0` lỗi |
| 2 | **Độ chính xác ASR Tiếng Việt Đa Bậc** | V28 `short-v2` chỉ huấn luyện 1–3 âm tiết; chạy `Silero VAD` lặp 2 lần; thiếu đệm cuối câu cho `-p/-t/-c` | Huấn luyện GPU **`phowhisper-base-vi-5stage-v3`** (`1–10` âm tiết, `0%` rò rỉ transcript, đóng băng `embed_tokens`/`proj_out`), VAD đơn 1 lượt `360ms/260ms` + đệm `200ms` | Vượt V28 trên cả tập `dev`, `holdout` và 5 bậc V30 |
| 3 | **Não bộ Ngôn ngữ Cục bộ Zero-PII** | `vi_10k_brain_v1.npz` (5 đầu dự đoán) chưa nạp `330/378` mục học liệu Bậc 3–5 của V30 | Nâng cấp **`vi_10k_brain` lên 6 đầu dự đoán** (thêm `stage` head + ý định `curriculum_5stage`) & nạp đủ `378/378` mục 5 bậc | `services/ai` unit tests `PASS` + SHA-256 ghim cứng |
| 4 | **Xử lý Tín hiệu Âm thanh (WebAudio DSP)** | Tự tương quan cơ bản dễ tụt quãng tám trên giọng trẻ; cắt `MediaRecorder` định kỳ dễ hụt phụ âm đầu | Tích hợp **McLeod Pitch Method (`MPM/NSDF`)**, chuẩn hóa bán âm thích nghi người nói, **Pre-Roll Ring Buffer `350ms`** & khẩu hình động 3 dải tần | Unit test DSP `MPM` + `60fps` Canvas mượt |
| 5 | **Trò chơi Tương tác Giọng nói 4D** | 3 Game 4D hoạt động nhưng thiếu nút nghe đối chiếu mẫu–bé trực tiếp trên sân khấu | Bổ sung **Gương Thính Giác 1 Chạm (`Nghe Mẫu → Giọng Bé`)**, khóa chống chồng chéo thu âm và đồng bộ thông điệp khen ngợi `G3` | E2E Live Voice-Turn `PASS` cả 3 game `G1/G2/G3` |
| 6 | **Giao diện Web, Dark-Mode & Đáp ứng** | Một số trang phụ (`/defense-demo`, `/about`, `/library`, `/voice-lab`) còn mang số liệu V28/V29 hoặc thiếu tương phản `adult-dark` | Đồng bộ toàn bộ 8 tuyến Web lên chuẩn V31 (3 vai trò, 5 bậc, 3 game 4D), hoàn thiện bảng màu `adult-dark` và bỏ emoji thô | `0` `!important`, `1` `:root`, `100%` `ST9-06` class parity |
| 7 | **Ngân sách Bố cục Chrome (`Layout Gates`)** | Đạt `8/10` cổng (`G-L3` lệch `3px` ở `child-overview @1024`; `G-L4` vượt chiều cao ở `ws-admin-overview @1440`) | Tinh chỉnh mật độ bố cục khu vực Bé (`child.css`, `games.css`) và Bảng điều khiển Admin (`adult.css`) không cắt bớt tính năng | **`10/10` Chrome Layout Gates (`--strict`) `PASS`** |
| 8 | **Đồng bộ Ứng dụng Di động (`apps/mobile`)** | Mobile còn hiển thị 5 vai trò cũ, 2 game, chế độ mặc định `ADULT_CONFIRM` và thiếu bộ lọc 5 bậc | Đồng bộ toàn diện **Mobile V31**: mặc định `VOICE_AI_LIVE`, đủ 3 game (`G1/G2/G3`), 3 vai trò Sandbox, lọc 5 bậc, gợi ý khẩu hình & thẻ căn chỉnh âm tiết | `typecheck:mobile` + `test:mobile` `100% PASS` |
| 9 | **Hiệu năng Cơ sở Dữ liệu & Truy vấn** | `adminListChildren` sinh truy vấn lặp `N+1` theo từng hồ sơ trẻ; thiếu chỉ mục kết hợp cho lọc `curriculumStage` | Chuyển sang **gộp lô `O(1)` (3 truy vấn `groupBy`/`COUNT FILTER`)** và triển khai migration `20261127235000_v31_composite_indexes` (6 chỉ mục mới) | `prisma migrate deploy` = `0` + API tests `PASS` |
| 10 | **Bảo mật, Phân quyền & Chính sách Trình duyệt** | `Permissions-Policy: camera=()` chặn webcam Gương Khẩu Hình 4D; `demoSandboxLogin('ADMIN')` chưa khóa IP nội bộ; thu âm lớn chưa từ chối sớm khi cổng bận | Mở `camera=(self)` cùng nguồn; khóa `ADMIN` sandbox về loopback IP; bảo vệ cả 3 hồ sơ bé mẫu (`2222..2224`); kiểm tra `isGameVoiceTurnBusy()` trước khi đọc `4 MB` | Kiểm thử phân quyền & bảo mật `PASS` |
| 11 | **Hạ tầng Triển khai Thực tế (`VPS / Docker`)** | `Caddyfile` thiếu định tuyến tĩnh `/audio/curriculum-v30/*` và `/assets/4d/*`; `restore.sh` gọi nhầm tên hàm đọc biến môi trường | Cập nhật `Caddyfile`, `Caddyfile.shared-snippet`, `docker-compose.prod.yml` (`ALLOW_DEMO_SANDBOX_LOGIN:-false`), `Dockerfile.api` và sửa `restore.sh` | Đối chiếu cấu hình triển khai sạch `100%` |
| 12 | **Đạo đức Dữ liệu & Pháp lý Việt Nam** | `10 GREEN_PASS`, `1 GRAY_NA`, `0 RED_FIX_NOW` | Giữ vững `childDataUsed = false`, `calibrated = false`, ẩn điểm AI mặc định dưới cổng phụ huynh, `0` ký tự `%` hay từ ngữ lâm sàng trên bề mặt trẻ | `npm run check:vnlaw` = `0 RED / 0 YELLOW` |
| 13 | **Cổng Kiểm định Tự động Trước Giờ Bảo vệ** | `defense-preflight.ts` kiểm tra 12 cổng thế hệ V29 (chưa quét 16 ảnh 4D, 378 WAV V30, 7 chương thuyết minh, `.docx` hay `/workspace/admin`) | Nâng cấp `scripts/defense-preflight.ts` lên **V31 (`16/16` cổng kiểm định toàn diện)** | `npx tsx scripts/defense-preflight.ts` = **`16/16 PASS`** |
| 14 | **Hồ sơ Thuyết minh Đồ án Tốt nghiệp** | Đã có 7 tệp Markdown thuyết minh (`1.158` dòng) nhưng chưa xuất tệp Microsoft Word `.docx` đóng quyển kèm ảnh chụp thực tế | Cập nhật số liệu thực nghiệm V31 vào các chương và biên dịch tự động **`Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx`** nhúng 10 ảnh chụp Chrome thật | Tệp `.docx` hoàn chỉnh + `validate:docs` `PASS` |

---

## 2. Danh Mục Chi Tiết Các Hạng Mục Đã Khắc Phục & Nâng Cấp Trong V31

### Nhóm A — Bảo mật, Cơ sở Dữ liệu & Hạ tầng (`apps/api`, `packages/contracts`, `infra/vps`)
- **`SEC-01` (`apps/api/src/platform.ts`, `apps/api/src/http-surface.ts`)**: Giới hạn đăng nhập nhanh `ADMIN` Sandbox chỉ chấp nhận địa chỉ loopback (`127.0.0.1`, `::1`, `localhost`) trừ khi bật tường minh cờ `ALLOW_DEMO_ADMIN_SANDBOX=true`; mở rộng danh sách bảo vệ chống xóa nhầm `PROTECTED_DEMO_CHILD_IDS` cho cả 3 bé mẫu (`Bé Mèo`, `Bé Sóc Nâu`, `Bé Hải Đăng`).
- **`SEC-02` (`apps/web/next.config.mjs`, `infra/vps/Caddyfile`, `infra/vps/Caddyfile.shared-snippet`)**: Đổi `Permissions-Policy` từ `camera=()` sang `camera=(self)` để cho phép Gương Khẩu Hình 4D truy cập camera nội bộ khi phụ huynh bật, đồng thời giữ nguyên `geolocation=(), payment=(), usb=()`.
- **`DB-01` & `DB-02` (`apps/api/src/platform.ts`, `apps/api/prisma/schema.prisma`)**: Thay vòng lặp truy vấn lẻ trong `adminListChildren` bằng truy vấn gộp lô `O(1)` và bổ sung 6 chỉ mục kết hợp (`ChildProfile`, `Exercise`, `PracticeSession`, `PracticeAttempt`, `GameSession`).
- **`DB-03` & `DB-04` (`apps/api/src/platform.ts`, `apps/api/src/http-surface.ts`)**: Tách bước kiểm tra tệp âm thanh trên đĩa ra ngoài giao dịch `$transaction` khi duyệt hàng loạt học liệu; bổ sung chốt `isGameVoiceTurnBusy()` trả `429` ngay trước khi bộ phân tích luồng đọc `4 MB` dữ liệu âm thanh.
- **`OPS-01` & `OPS-02` (`infra/vps/*`, `scripts/vps/restore.sh`)**: Bổ sung định tuyến `/audio/curriculum-v30/*` và `/assets/4d/*` trên Caddy, đặt mặc định an toàn `ALLOW_DEMO_SANDBOX_LOGIN:-false` trên môi trường VPS công khai, sửa lỗi gọi hàm `read_env_var` trong `restore.sh` và chuẩn hóa đường dẫn `AI_SERVICE_URL` cho `adminOverview`.
- **`BUG-01` & `BUG-02` (`packages/contracts/src/vietnamese.ts`, `packages/contracts/src/speech-games.ts`, `scripts/seed-v30-5stage-curriculum.ts`)**: Khôi phục gán nhãn cặp nhầm `hỏi/ngã`, đồng bộ câu chúc mừng riêng cho `G3` ở chế độ xác nhận phụ huynh và chuẩn hóa mã huy hiệu `sticker-01..06` khi nạp dữ liệu mẫu.

### Nhóm B — Trí tuệ Nhân tạo GPU (`services/speech`, `services/ai`, `scripts/speech_training`)
- **`ASR-01..05`**: Chốt chặn không trùng lặp văn bản giữa các tập dữ liệu (`enforce_transcript_disjointness`), loại bỏ chạy lặp `Silero VAD` 2 lần, bổ sung đệm bất đối xứng `360ms/260ms` + `200ms` cuối câu cho phụ âm tắc cuối, tinh chỉnh tham số chống lặp từ của bộ giải mã và huấn luyện mô hình GPU **`phowhisper-base-vi-5stage-v3`** bao phủ trọn vẹn `1–10` âm tiết.
- **`BRAIN-01..02`**: Mở rộng `vi_10k_brain` lên 6 đầu phân loại (thêm đầu dự đoán bậc lộ trình `stage`) và nạp đầy đủ `378` mục học liệu 5 bậc V30.

### Nhóm C — Xử lý Tín hiệu WebAudio, Trò chơi 4D, Giao diện Web & Ứng dụng Mobile
- **`DSP-01..04` (`apps/web/app/components/speech-games/*`)**: Triển khai thuật toán cao độ `MPM/NSDF` (`85–520 Hz`), chuẩn hóa bán âm thích nghi người nói cho Game `G2`, bộ đệm vòng `350ms` không mất phụ âm đầu và phân tích khẩu hình động 3 dải tần kết hợp **Gương Thính Giác 1 Chạm (`Nghe Mẫu → Giọng Bé`)**.
- **`WEB-01..15` & `LAYOUT-G3/G4` (`apps/web/app/*`)**: Đồng bộ số liệu V31 trên toàn bộ 8 tuyến Web, hoàn thiện chế độ tối `adult-dark`, sửa liên kết lọc 5 bậc `/library?stage=...`, thêm nút nghe thử giọng mẫu trong bảng học liệu Admin CMS và nén gọn chiều cao màn hình đầu để đạt tuyệt đối **`10/10` cổng Chrome Layout (`--strict`)**.
- **`MOB-01..03` (`apps/mobile/*`)**: Đưa ứng dụng di động đạt tương đương tính năng V31 với Web (mặc định `VOICE_AI_LIVE`, đủ 3 game `G1/G2/G3`, 3 vai trò Sandbox, lọc 5 bậc, gợi ý khẩu hình và thẻ căn chỉnh từng âm tiết).
