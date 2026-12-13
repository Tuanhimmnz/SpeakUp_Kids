# 0013. Tùy chọn "Ghi nhớ đăng nhập" (Mặc định tắt) và Xoay vòng Refresh Token

- **Trạng thái**: Đã chấp nhận (Accepted — theo quyết định D-13 ngày 23/10/2026)
- **Ngày**: `2026-10-23`
- **Liên kết**: [premium-ux-account-proposal.md](../plan/premium-ux-account-proposal.md), [ui-spec.md](../design/ui-spec.md)

---

## 1. Bối cảnh

Ở các checkpoint trước (`0.3.0` và `0.4.0`), ứng dụng web và mobile chỉ dùng một `accessToken` lưu trong bộ nhớ RAM (`memory-only`) và xóa ngay khi đóng ứng dụng hoặc chuyển nền nhạy cảm. Để đáp ứng yêu cầu quản lý tài khoản đầy đủ (`D-13`, `U2`), cần bổ sung cơ chế phiên đăng nhập có thể kiểm soát theo thiết bị, thu hồi từ xa và tùy chọn "Ghi nhớ đăng nhập" mà vẫn giữ mặc định riêng tư cao nhất theo chuẩn UK ICO Age Appropriate Design Code.

---

## 2. Quyết định

1. **Mặc định tắt ("Ghi nhớ đăng nhập" opt-in)**:
   - Ô chọn `"Ghi nhớ đăng nhập trên máy này"` ở màn hình đăng nhập luôn **mặc định không tích** (`rememberMe = false`).
   - Khi không tích, token chỉ giữ trong bộ nhớ phiên làm việc hiện tại như cũ.
2. **Xoay vòng Refresh Token (`RefreshSession`)**:
   - Khi đăng nhập, máy chủ phát hành `accessToken` ngắn hạn kèm `refreshToken` thuộc một chuỗi (`familyId`), chỉ lưu mã băm SHA-256 (`tokenHash`) trong bảng `RefreshSession` cùng nhãn thiết bị (`deviceLabel`), thời điểm dùng gần nhất (`lastUsedAt`) và trạng thái thu hồi (`revokedAt`).
   - Mỗi lần làm mới (`POST /v1/auth/refresh`), `refreshToken` cũ bị đánh dấu đã sử dụng và cấp `refreshToken` mới trong cùng `familyId`. Nếu phát hiện một `refreshToken` đã dùng bị gửi lại (`REFRESH_REUSED`), toàn bộ chuỗi `familyId` bị thu hồi ngay lập tức.
3. **Thu hồi tức thì qua `tokenVersion` và Khóa tài khoản (`status = LOCKED`)**:
   - Bảng `User` có trường `status` (`ACTIVE` / `LOCKED`) và `tokenVersion`. Khi quản trị viên khóa tài khoản, thu hồi toàn bộ phiên, hoặc khi người dùng đổi mật khẩu, `tokenVersion` tăng lên và mọi `RefreshSession` bị thu hồi, khiến các request tiếp theo bị từ chối ngay (`401`/`423`).
