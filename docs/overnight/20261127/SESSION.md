# Phiên Làm Việc Xuyên Đêm V30 — SpeakUp Kids (`SESSION.md`)

- **Session ID**: `overnight-20261127-v30`
- **Múi giờ làm việc**: `Asia/Ho_Chi_Minh` (`UTC+07:00`)
- **Thời điểm bắt đầu (`started_at`)**: `2026-11-27T21:12:31+07:00`
- **Mốc hạn bàn giao ban đầu**: `2026-11-28T08:00:00+07:00` (đã đạt mốc checkpoint V30 tại commit `65fea61` lúc `23:10+07:00`)
- **Mốc hạn bàn giao mới theo lệnh trực tiếp của người dùng (`deadline_at`)**: **`2026-11-28T11:00:00+07:00`** (vận hành liên tục chế độ `DEEP_UPGRADE` + `AUTO_IMPROVE` tự tra soát đa vòng theo `Prompt_review_nang_cap_du_an_AI.md` & `Prompt_Antigravity_Do_an_Xuyen_dem`)
- **Các mốc kiểm soát phạm vi mới**:
  - `D-90m` (Ngừng mở tính năng mới): `2026-11-28T09:30:00+07:00`
  - `D-45m` (Ngừng tích hợp thay đổi lớn): `2026-11-28T10:15:00+07:00`
  - `D-30m` (Đóng băng code, kiểm chứng bản cuối & xuất `HANDOFF_1100.md`): `2026-11-28T10:30:00+07:00`

## 1. Repository & Git Baseline

- **Thư mục gốc dự án**: `c:\Users\linzi\Downloads\DoAnTN`
- **Nhánh gốc bảo toàn**: `main` (`HEAD` trước phiên: `e6c44ac205e03f9781d244a4261e9e55940ffd92`)
- **Nhánh bàn giao của phiên**: `overnight/20261127-v30-overhaul`
- **Commit bảo toàn toàn bộ thay đổi V16–V29 có sẵn của người dùng**: `c83b03e17fa37ec7635165cb9f8d9dbd677c2411` (`0` secret findings qua `node scripts/prepush-check.mjs`)
- **Cách hoàn tác an toàn**: `git checkout c83b03e17fa37ec7635165cb9f8d9dbd677c2411` (khôi phục nguyên trạng V29 trước khi chạy V30 mà không mất bất kỳ file nào của người dùng).

## 2. Hạ tầng & Dịch vụ Đang Hoạt động (`VERIFIED`)

| Thành phần | Cổng / Địa chỉ | Tiến trình / Cấu hình | Trạng thái |
|---|---|---|---|
| PostgreSQL 17 Portable | `127.0.0.1:55432` | `npm run infra:portable` | `RUNNING` |
| Redis Portable | `127.0.0.1:16379` | `npm run infra:portable` | `RUNNING` |
| S3Proxy Riêng tư | `127.0.0.1:4569` | `npm run infra:portable` | `RUNNING` |
| Mailpit Local SMTP/Web | `127.0.0.1:1025` / `:8025` | `npx tsx scripts/dev-mailpit.ts` | `RUNNING` |
| Speech ASR (`PhoWhisper` V31 5-Stage) | `http://127.0.0.1:8001` | `phowhisper-base-vi-5stage-v3` (`warm=true`, 1-pass asymmetric VAD) | `RUNNING (200 OK)` |
| Hybrid Zero-PII 6-Head AI | `http://127.0.0.1:8002` | `speakup-vi-10k-brain-v1` (6-Head `00e24d3e...`) + `gemini-3.5-flash-lite` | `RUNNING (200 OK)` |
| NestJS V31 API + Worker + Next.js V31 Web | `:4000` / `:3000` | Đang chạy ấm toàn bộ (`16/16` `defense-preflight.ts` `PASS`, `10/10` Layout Gates `PASS`) | `RUNNING (200 OK)` |

## 3. Công cụ Điều phối Đa Agent Có Thật Trong Phiên

- **Orchestrator**: Điều phối chung, nắm quyền độc quyền `schema.prisma`, `packages/contracts`, `scripts/export-contracts.ts` và sổ việc `docs/overnight/20261127/`.
- **Subagent `image-generator` (3 luồng song song)**: Dựng 16 tài nguyên thiết kế 4D đồng bộ tại `apps/web/public/assets/4d/`.
- **Subagent `self` (Workers chuyên biệt)**: Chia lát cắt độc lập cho Kho Audio 5 Bậc, 3 Game Giọng nói Canvas 60fps, Giao diện Học 4D, Master Admin CMS 360° và Báo cáo Đồ án 6 Chương.
- **Subagent `browser` & `research`**: Kiểm thử E2E trực tiếp trên Google Chrome thật và thẩm định độc lập trước khi đóng task `DONE`.
