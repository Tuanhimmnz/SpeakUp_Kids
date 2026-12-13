# Kiểm Kê Kiến Trúc, Yêu Cầu & Manifest Đọc Mã Nguồn (`AUDIT.md`)

Cập nhật lúc: `2026-11-27T21:16:00+07:00` (`Asia/Ho_Chi_Minh`).

## 1. Xác nhận Đề tài & Yêu cầu Thực tế

- **Tên đề tài (`VERIFIED`)**: **SpeakUp Kids** — Hệ thống giáo dục hỗ trợ trẻ em Việt Nam (`4–8` tuổi) luyện phát âm và giao tiếp tiếng Việt tại nhà qua trò chơi tương tác giọng nói 4D và trí tuệ nhân tạo nội bộ, có sự đồng hành của Phụ huynh và hệ thống Quản trị Học liệu & Hồ sơ Tổng thể (Master Admin CMS).
- **Stack kỹ thuật (`VERIFIED`)**:
  - Frontend Web: Next.js `16.4.2`, React `19.2.3`, TypeScript `5.9.3`, CSS Modules miền (`apps/web/app/styles/*.css`).
  - Mobile: Expo / React Native (`apps/mobile`).
  - Backend: NestJS `11.2.7`, Prisma `6.19.3`, PostgreSQL `17`, Redis + BullMQ `5.81.5`, S3Proxy nội bộ.
  - AI & Xử lý Tiếng nói Python: FastAPI `services/speech` (`faster-whisper` CTranslate2 + `Silero VAD` + mô hình tinh chỉnh GPU `phowhisper-base-vi-short-v2`) và `services/ai` (`speakup-vi-10k-brain-v1` v28 + `Qwen2.5-0.5B` ONNX + `Gemini Hybrid` Zero-PII).

## 2. Phát hiện Lỗi & Khoảng cách Nghiệp vụ (`VERIFIED` / `OBSERVED`)

1. **`GAP-01` (`VERIFIED` — P0)**: Trò chơi trong `apps/web/app/components/speech-games/hub.tsx:77` đặt mặc định `ADULT_CONFIRM` làm tắt hoàn toàn micro (`hub.tsx:497`); chế độ `SOLO_EFFORT` (`hub.tsx:525-552`) chỉ đọc biên độ dB thô mà không ghi âm gửi `PhoWhisper` ASR; khoảng mù sau phát mẫu `CALIBRATION_DURATION_MS = 1000` (`packages/contracts/src/speech-games.ts:17`) làm mất chữ đầu tiên bé nói; sân khấu `flight-scene.tsx` là SVG tĩnh chưa có gameplay tương tác.
2. **`GAP-02` (`VERIFIED` — P0)**: Dữ liệu bài học `APPROVED` hiện chỉ có `188` mục chủ yếu là danh từ đơn 1 âm tiết (`apps/api/src/seed.ts`); thiếu cấu trúc phân bậc Âm ngữ trị liệu 5 cấp (Khẩu hình -> Đánh vần/Cặp tối thiểu 6 thanh -> Từ đơn/ghép/láy -> Cụm từ & Câu khung giao tiếp -> Hội thoại/Truyện kể), thiếu hướng dẫn vị trí lưỡi/môi và thiếu âm thanh mẫu chuẩn cho câu dài/hội thoại.
3. **`GAP-03` (`OBSERVED` — P1)**: Giao diện trang chủ (`apps/web/app/_ui/landing-showcase.tsx`), `/about` và khu vực người dùng hiển thị dày đặc thuật ngữ kỹ thuật nội bộ (`Zero-PII`, `CC0-1.0`, `78 OpenAPI`, `FOR UPDATE`), đồ họa phẳng thiếu chiều sâu 4D và các màn hình chưa liên kết xoay quanh bậc học hiện tại của bé.
4. **`GAP-04` (`VERIFIED` — P1)**: Phân quyền trong `apps/api/src/security.ts:32-40` và `apps/api/src/platform.ts:855-904` tách rời 7 vai trò cũ (`SPECIALIST`, `SUPERVISOR`, `AUDITOR`) trong khi `ADMIN` bị chặn `403/404` không xem hoặc quản lý được danh sách/chi tiết hồ sơ các bé, bản thu âm và lộ trình học.
5. **`GAP-05` (`VERIFIED` — P1)**: Thư mục báo cáo mới dừng ở đề cương hướng dẫn (`docs/defense/thesis-report-chapters-guide.md`), chưa có bản thảo hoàn chỉnh 6 Chương Báo cáo Đồ án Tốt nghiệp cập nhật đồng bộ với kiến trúc V30.

## 3. Manifest Đọc Kiểm Kê Mã Nguồn Chính

*(Loại trừ khỏi đọc từng dòng: `node_modules/`, `.venv/`, `.local/`, `.cache/`, `.next/`, file nhị phân âm thanh/ảnh/trọng số `.bin/.npz` — được kiểm tra bằng công cụ script SHA-256 & đếm file).*

| Đường dẫn | Module | Loại | Trạng thái đọc | Ghi chú kiểm chứng |
|---|---|---|---|---|
| `package.json` | Root | Manifest | `READ_FULL` | Node `>=22`, scripts build/test/verify |
| `.gitignore` | Root | Config | `READ_FULL` | Đã ignore `*.wav`, `.env`, `.local/`, `.cache/` |
| `scripts/prepush-check.mjs` | Ops/Security | Guard | `READ_FULL` | Chặn đuôi `.wav` chưa ignore & quét khóa bí mật (`0` finding) |
| `scripts/verify-checkpoint.mjs` | QA | Gate | `READ_FULL` | 19 cổng kiểm tra tự động toàn kho |
| `scripts/validate-docs.ts` | QA | Gate | `READ_FULL` | Kiểm tra OpenAPI ops & toàn bộ link tương đối trong `docs/` |
| `scripts/vn-law-audit.ts` | Legal/Security | Gate | `READ_FULL` | Quét 10 tiêu chí pháp lý VN & `data-testid` đồng thuận |
| `scripts/defense-preflight.ts` | Ops/Defense | Gate | `READ_FULL` | Kiểm tra `PF-01..PF-12` (media `159/504/474`, SHA-256 model) |
| `scripts/export-contracts.ts` | Contracts | Generator | `READ_FULL` | Xuất JSON Schema & `openapi.json` |
| `apps/api/prisma/schema.prisma` | DB | Schema | `READ_FULL` | Đầy đủ bảng `User`, `ChildProfile`, `Exercise`, `PracticeAttempt`, `GameSession` |
| `packages/contracts/src/index.ts` | Contracts | Source | `READ_FULL` | Toàn bộ Zod schemas API dùng chung |
| `packages/contracts/src/vietnamese.ts` | Contracts | Source | `READ_FULL` | Phân tách âm đầu, vần, 6 thanh điệu NFC |
| `packages/contracts/src/speech-games.ts` | Contracts | Source | `READ_FULL` | State machine & detector của Game |
| `packages/contracts/src/curriculum-10k.ts` | Contracts | Source | `INSPECTED` | Bộ sắp xếp sư phạm & nhóm cặp âm |
| `apps/api/src/security.ts` | API | Auth/RBAC | `READ_FULL` | Bảng quyền vai trò, JWT, TOTP, RateLimiter |
| `apps/api/src/http.ts` | API | Controller | `READ_FULL` | Toàn bộ route `/v1/*` |
| `apps/api/src/http-surface.ts` | API | HTTP/Media | `READ_FULL` | Phục vụ media tĩnh & `/voice-lab/transcribe` |
| `apps/api/src/platform.ts` | API | Core Service | `READ_FULL` | Nghiệp vụ chính (`4217` dòng) |
| `apps/api/src/demo-bootstrap.ts` | API | Demo Seed | `INSPECTED` | Tài khoản mẫu sandbox |
| `apps/web/app/components/speech-games/hub.tsx` | Web Games | UI/Logic | `READ_FULL` | Phát hiện lỗi mặc định `ADULT_CONFIRM` tắt mic |
| `apps/web/app/page.tsx` | Web Child | UI/Logic | `INSPECTED` | Luồng chính của Phụ huynh & Bé |
| `apps/web/app/_ui/child-practice-view.tsx` | Web Child | UI/Logic | `INSPECTED` | Màn luyện nói & ngăn chấm điểm phụ huynh |
| `apps/web/app/_ui/adventure-map-view.tsx` | Web Child | UI | `READ_FULL` | Bản đồ 5 đảo SVG cũ cần nâng cấp lên 5 Bậc 4D |
| `apps/web/app/_ui/landing-showcase.tsx` | Web Guest | UI | `READ_FULL` | Trang chủ khách chứa nhiều thuật ngữ kỹ thuật cần làm sạch |
| `apps/web/app/_ui/adult-workspace-view.tsx` | Web Adult | UI/Logic | `INSPECTED` | Khung điều hướng không gian quản trị |
| `docs/proposal/SpeakUp_Kids_Proposal_v2.md` | Docs | Proposal | `READ_FULL` | Đề cương gốc để đối chiếu `ADR-0017` |
| `docs/handoff.md` & `docs/project-status.md` | Docs | Status | `INSPECTED` | Lịch sử các đợt nâng cấp V0–V29 |
