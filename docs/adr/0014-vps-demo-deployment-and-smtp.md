# 0014. Triển khai bản demo học thuật trên VPS riêng và gửi OTP giao dịch qua SMTP

- **Trạng thái**: Đã chấp nhận (Accepted — theo quyết định `D-21`…`D-26`, người dùng phê duyệt lúc `2026-10-23 19:31`)
- **Ngày**: `2026-10-23`
- **Liên kết**: `AGENTS.md`, [prompt-auth-email-vps.md](../agents/prompt-auth-email-vps.md), [vps-runbook.md](../ops/vps-runbook.md), [docker-compose.prod.yml](../../infra/vps/docker-compose.prod.yml)

---

## 1. Bối cảnh

Theo quy tắc gốc trong `AGENTS.md`, hệ thống ưu tiên chạy cục bộ (`local-first`), không tự ý phát hành ra môi trường công cộng và trước đó quyết định `D-15` chọn không cấu hình SMTP ngoài. Tuy nhiên, vào lúc `2026-10-23 19:31`, người dùng yêu cầu và phê duyệt bộ quyết định `D-21`…`D-26` (ghi nhận tại [prompt-auth-email-vps.md](../agents/prompt-auth-email-vps.md)) nhằm:

1. Triển khai **bản demo học thuật** lên máy chủ VPS riêng của người dùng để phục vụ trình diễn bảo vệ đồ án và kết nối HTTPS ổn định từ thiết bị di động (bao gồm iPhone theo `D-03`).
2. Bật gửi email giao dịch tự động qua **SMTP Gmail App Password** (`hihituannee@gmail.com`) cho các luồng xác thực mã OTP 6 chữ số (hạn 5 phút) và thông báo bảo mật tài khoản.

Cần thiết lập các hàng rào kỹ thuật, mạng và quyền riêng tư nghiêm ngặt để việc triển khai VPS và gửi SMTP không vi phạm nguyên tắc bảo vệ dữ liệu trẻ em của dự án.

---

## 2. Quyết định

### 2.1. Giới hạn phạm vi dữ liệu và cảnh báo bản demo (`D-25`)
- Môi trường VPS chỉ phục vụ **mục đích demo học thuật với dữ liệu tổng hợp hoặc người lớn đóng vai kiểm thử**. Tuyệt đối **không nhập dữ liệu trẻ em thật** và không thu thập giọng nói trẻ em thật trên VPS.
- Khi biến môi trường `APP_ENV=demo` (cùng `NEXT_PUBLIC_APP_ENV=demo`, `EXPO_PUBLIC_APP_ENV=demo`), giao diện web và ứng dụng di động bắt buộc hiển thị banner cảnh báo rõ ràng: `"Bản demo – không nhập dữ liệu trẻ thật"`.

### 2.2. Cô lập mạng, cổng dịch vụ và TLS tự động (`D-25`)
- **Chỉ duy nhất reverse proxy `Caddy`** được phép mở cổng ra ngoài (`PUBLIC_HTTP_PORT`, mặc định `80`; `PUBLIC_HTTPS_PORT`, mặc định `443`, hoặc cổng trống được xác nhận qua `ss -ltnp` trên VPS).
- `Caddy` đảm nhiệm cấp phát và gia hạn chứng chỉ HTTPS Let's Encrypt tự động qua tên miền riêng của người dùng hoặc tên miền động `<ip-gạch-ngang>.sslip.io`, đính kèm các header bảo mật (`Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) và chỉ định tuyến `/v1/*` tới `api:4000`, `/*` tới `web:3000`.
- Toàn bộ dịch vụ thành phần gồm `postgres`, `redis`, `s3proxy`, `api`, `worker`, `web` và `speech` **chỉ giao tiếp trên mạng Docker nội bộ `speakup_internal` hoặc chỉ bind loopback `127.0.0.1` trên máy chủ VPS**. Không dịch vụ nội bộ nào được bind `0.0.0.0` ra giao diện mạng công cộng của VPS.

### 2.3. Cô lập tài nguyên Docker Compose và bảo toàn dữ liệu trên VPS (`D-25`)
- Toàn bộ mã nguồn và cấu hình triển khai đặt tại `/opt/speakup`, tệp môi trường `/opt/speakup/.env` đặt quyền `chmod 600` (các khóa bí mật nội bộ sinh ngẫu nhiên trực tiếp trên VPS bằng `openssl rand -hex 32`, tuyệt đối không in ra màn hình hay lưu trong Git).
- Sử dụng tên project Docker Compose độc lập `name: speakup` và các named volumes riêng biệt (`speakup_pgdata`, `speakup_redisdata`, `speakup_s3data`, `speakup_caddy_data`, `speakup_caddy_config`) để không xung đột với bất kỳ container hoặc dịch vụ nào đang chạy sẵn trên VPS.
- Dịch vụ `migrate` chạy `prisma migrate deploy` trước khi `api` nhận kết nối. Dịch vụ `speech` đặt trong profile tùy chọn (`profiles: ["speech"]`) để chỉ bật khi dung lượng RAM của VPS đáp ứng đủ.
- **Cấm tuyệt đối** các lệnh phá hủy dữ liệu hoặc ảnh hưởng toàn cục trên VPS như `docker compose down -v`, `docker system prune`, hay dừng tiến trình không thuộc project `speakup`. Sao lưu cơ sở dữ liệu hằng ngày qua `pg_dump` nén `.sql.gz` tại `/opt/speakup/backups` và giữ 7 bản gần nhất.

### 2.4. Xác thực OTP Email, SMTP và Nhật ký chuyển phát ẩn danh (`D-21`…`D-24`, `D-26`)
- **SMTP (`D-21`)**: Sử dụng tài khoản Gmail `hihituannee@gmail.com` xác thực bằng **App Password 16 ký tự** (người dùng tự điền vào `SMTP_PASS` trong `.env`, không bao giờ lưu vào repo hay log). Môi trường phát triển cục bộ dùng Mailpit (`.local/`) và kiểm thử tự động dùng `FakeTransport`.
- **Mã OTP (`D-22`, `D-23`)**: Mã OTP gồm 6 chữ số sinh bằng `crypto.randomInt`, thời hạn **5 phút** (`OTP_TTL_SECONDS=300`), dùng 1 lần, tối đa 5 lần nhập sai, thời gian chờ gửi lại 60 giây, tối đa 5 lần gửi/giờ cho mỗi địa chỉ email, gắn chặt với mục đích (`REGISTER_VERIFY`, `LOGIN_2FA`, `PASSWORD_RESET`, `EMAIL_CHANGE`). Trong cơ sở dữ liệu chỉ lưu mã băm `HMAC-SHA256` kèm `salt` riêng và đối chiếu bằng hàm so sánh hằng thời gian (`timingSafeEqual`). Tài khoản `ADMIN` bắt buộc xác thực OTP email mỗi lần đăng nhập.
- **Bootstrap Quản trị viên (`D-24`)**: Tài khoản `ADMIN` đầu tiên (`hihituannee@gmail.com`) được khởi tạo/nâng quyền idempotent qua script đọc `ADMIN_EMAIL` và `ADMIN_BOOTSTRAP_PASSWORD` từ biến môi trường, không in mật khẩu ra màn hình và nhắc xóa biến `ADMIN_BOOTSTRAP_PASSWORD` ngay sau khi hoàn tất.
- **Nhật ký gửi email (`D-26`)**: Bảng `EmailDeliveryLog` chỉ ghi nhận `id`, `purpose`, địa chỉ nhận đã che (`recipientMasked`, ví dụ `h***e@gmail.com`), mã băm địa chỉ nhận (`recipientHash`), trạng thái (`QUEUED`, `SENT`, `FAILED`, `BOUNCED`), `providerMessageId`, `errorCode`, `attempt`, `createdAt`, `sentAt` (lưu giữ 90 ngày). **Tuyệt đối không lưu mã OTP, nội dung email hay địa chỉ email đầy đủ trong nhật ký hoặc log ứng dụng.**

---

## 3. Hệ quả

- **Tích cực**: Cho phép trình diễn hệ thống đầu-cuối qua HTTPS trên tên miền thật hoặc `sslip.io`, giải quyết triệt để yêu cầu HTTPS khi ghi âm trên trình duyệt và thiết bị iOS, đồng thời cung cấp trải nghiệm đăng ký/đăng nhập/khôi phục mật khẩu với OTP email thực tế.
- **Ràng buộc vận hành**: Cần cập nhật mục `## 3. Luật cứng` trong `AGENTS.md` để ghi nhận ngoại lệ có điều kiện theo `D-25` (người dùng đã duyệt lúc `2026-10-23 19:31`) và tuân thủ nghiêm ngặt quy trình trong [vps-runbook.md](../ops/vps-runbook.md).
