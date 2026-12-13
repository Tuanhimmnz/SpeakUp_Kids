# Sổ Quyết Định Kiến Trúc & Giả Định Đã Xác Minh (`DECISIONS.md`)

## Quyết định `DEC-V30-01`: Tinh gọn mô hình 3 Vai trò & Trao toàn quyền Quản trị Hồ sơ 360° cho Master `ADMIN` CMS
- **Trạng thái**: `APPROVED_BY_USER` (xem [ADR 0017](../../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md)).
- **Nội dung**: Gỡ bỏ các vai trò `SPECIALIST`, `SUPERVISOR` và `AUDITOR` khỏi luồng giao diện người dùng và đăng nhập nhanh; tập trung vào đúng 3 vai trò thực tế gồm `PARENT` (Phụ huynh & Bé), `CONTENT_EDITOR` (Biên tập Học liệu 5 Bậc & Media 4D) và `ADMIN` (Master Admin CMS Tổng quản lý toàn bộ tài khoản, toàn bộ hồ sơ 360° các bé, bản ghi âm, lộ trình học và vận hành hệ thống). Mọi truy cập quản trị của `ADMIN` vào dữ liệu trẻ đều ghi vết kiểm toán `SystemAuditEvent` và `AuditEvent`.

## Quyết định `DEC-V30-02`: Mặc định Chế độ Nhận diện Giọng nói Thật (`VOICE_AI_LIVE`) cho cả 3 Game 4D
- **Trạng thái**: `APPROVED_BY_USER`.
- **Nội dung**: Chuyển chế độ mặc định khi mở Game từ `ADULT_CONFIRM` sang `VOICE_AI_LIVE` (kết hợp WebAudio đo biên độ/cao độ `F0` 60fps + tự ngắt câu gửi `POST /v1/children/:id/game-voice-turn` chạy `phowhisper-base-vi-short-v2` nội bộ). Giữ chế độ `SOLO_EFFORT` và `ADULT_CONFIRM` làm tùy chọn phụ trợ khi thiết bị không có micro.

## Quyết định `DEC-V30-03`: Cô lập Thư mục Audio 5 Bậc & Thiết kế 4D để Bảo toàn Cổng Kiểm tra Tự động
- **Trạng thái**: `VERIFIED`.
- **Nội dung**:
  - Đặt bộ `>500` file `.wav` của lộ trình 5 Bậc tại `apps/web/public/audio/curriculum-v30/` (được `.gitignore` bảo vệ theo quy tắc `*.wav` nên không vi phạm `prepush-check.mjs`, đồng thời giữ nguyên đúng `159` file trong `curated-vi/` cho cổng `PF-03`).
  - Đặt bộ `16` ảnh thiết kế 4D mới tại `apps/web/public/assets/4d/*.png` (tách biệt với `illustrations/` để bảo toàn bộ đếm `504 SVG / 474 PNG` của `PF-03`).
