# Sổ tay vận hành VPS bản Demo Học thuật và SMTP (VPS Runbook)

Tài liệu này hướng dẫn chi tiết quy trình chuẩn bị, triển khai, giám sát, xoay vòng khóa, sao lưu/khôi phục, quay lui (rollback) và gỡ cài đặt an toàn cho bản demo học thuật **SpeakUp Kids** trên máy chủ VPS riêng của người dùng theo [ADR 0014](../adr/0014-vps-demo-deployment-and-smtp.md) và `AGENTS.md`.

> [!IMPORTANT]
> - Môi trường VPS chỉ phục vụ **demo học thuật với dữ liệu tổng hợp hoặc người lớn kiểm thử**. Tuyệt đối **không nhập dữ liệu trẻ em thật**.
> - Không bao giờ dán mật khẩu `ADMIN`, Gmail App Password hay nội dung `/opt/speakup/.env` vào khung chat, log, issue hoặc Git commit.
> - Tuyệt đối không chạy `docker compose down -v` hoặc `docker system prune` trên VPS để bảo toàn dữ liệu và các dịch vụ khác đang chạy chung máy chủ.

---

## 1. Chuẩn bị VPS, khóa SSH và GitHub Deploy Key

### 1.1. Khóa SSH truy cập VPS (`.local/ssh/speakup_vps_ed25519.pub`)
Khóa SSH dành riêng cho triển khai được tạo cục bộ tại `.local/ssh/` (đã được `.gitignore` loại trừ):

```bash
mkdir -p .local/ssh
ssh-keygen -t ed25519 -C "speakup-vps-deploy" -f .local/ssh/speakup_vps_ed25519 -N ""
```

- Sao chép nội dung tệp public key `.local/ssh/speakup_vps_ed25519.pub` và thêm vào `~/.ssh/authorized_keys` của tài khoản quản trị trên VPS.
- Kiểm tra kết nối SSH từ máy cục bộ:
  ```bash
  ssh -i .local/ssh/speakup_vps_ed25519 <user>@<vps-ip>
  ```

### 1.2. GitHub Deploy Key (Read-Only) trên VPS
Để VPS kéo mã nguồn từ kho lưu trữ riêng tư `Tuanhimmnz/DoAn` mà không cần tài khoản cá nhân:

1. Trên VPS, tạo cặp khóa dành riêng cho GitHub:
   ```bash
   ssh-keygen -t ed25519 -C "speakup-vps-github-ro" -f ~/.ssh/id_ed25519_speakup_repo -N ""
   cat ~/.ssh/id_ed25519_speakup_repo.pub
   ```
2. Mở kho lưu trữ trên GitHub → **Settings** → **Deploy keys** → **Add deploy key**:
   - Đặt tên: `SpeakUp VPS Read-Only`
   - Dán nội dung `~/.ssh/id_ed25519_speakup_repo.pub`
   - **Không** tích vào *Allow write access* (chỉ giữ quyền đọc `read-only`).
3. Cấu hình `~/.ssh/config` trên VPS để Git tự chọn khóa này:
   ```text
   Host github.com
     IdentityFile ~/.ssh/id_ed25519_speakup_repo
     IdentitiesOnly yes
   ```
4. Tải mã nguồn về `/opt/speakup`:
   ```bash
   sudo mkdir -p /opt/speakup
   sudo chown -R "$USER":"$USER" /opt/speakup
   git clone git@github.com:Tuanhimmnz/DoAn.git /opt/speakup
   ```

### 1.3. Tên miền HTTPS (`DEMO_DOMAIN`)
- Nếu đã có tên miền riêng: trỏ bản ghi DNS `A` về địa chỉ IPv4 của VPS.
- Nếu chưa có tên miền: dùng dịch vụ phản hồi DNS miễn phí `sslip.io` theo định dạng `<ip-gạch-ngang>.sslip.io` (ví dụ IP `203.0.113.10` → `203-0-113-10.sslip.io`). `Caddy` sẽ tự động xin chứng chỉ HTTPS Let's Encrypt cho tên miền này.

### 1.4. VPS dùng chung đã có reverse proxy giữ cổng 80/443

VPS `160.30.136.28` đã có Caddy của dự án `groupguard-vn` giữ cổng 80/443, và `127.0.0.1:3000` cũng đã bị chiếm. Vì vậy SpeakUp chạy ở **chế độ proxy chung**:

1. Trong `/opt/speakup/.env` đặt:
   ```dotenv
   DEMO_DOMAIN=speakup.160-30-136-28.sslip.io
   SHARED_PROXY_NETWORK=groupguard-vn_default
   WEB_LOOPBACK_PORT=3100
   ```
2. `deploy.sh` tự nạp [docker-compose.shared-proxy.yml](../../infra/vps/docker-compose.shared-proxy.yml), nên không chạy Caddy riêng. Script cũng gắn `speakup-api-1` và `speakup-web-1` vào mạng proxy chung, không đặt alias để không trùng tên dịch vụ `api` của dự án khác.
3. Chỉ một lần đầu: nối khối site [Caddyfile.shared-snippet](../../infra/vps/Caddyfile.shared-snippet) vào cuối `/opt/groupguard/deploy/Caddyfile.example`:
   - sao lưu file trước khi nối;
   - nối bằng `>>` để giữ inode của file bind-mount;
   - kiểm tra rồi nạp lại cấu hình:
     ```bash
     docker exec groupguard-vn-caddy-1 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
     docker exec groupguard-vn-caddy-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
     ```
4. Phải gắn lại mạng khi:
   - dự án `groupguard` chạy `compose down` làm mạng `groupguard-vn_default` bị xóa rồi tạo lại; hoặc
   - `speakup-api-1`/`speakup-web-1` bị tạo lại ngoài `deploy.sh`.

   Khi đó chạy lại `bash scripts/vps/deploy.sh`, hoặc `docker network connect groupguard-vn_default <container>`.
5. Khi chưa có GitHub deploy key, có thể chép mã nguồn bằng `git archive HEAD` rồi `scp` lên `/opt/speakup`. `deploy.sh` bỏ qua bước `git fetch` khi không có thư mục `.git`.


---

## 2. Tạo Gmail App Password 16 ký tự

Hệ thống dùng hộp thư **gửi** `tuannee24@gmail.com` (`SMTP_USER`, `MAIL_FROM`) qua SMTP để gửi mã OTP 6 chữ số (hạn 5 phút) tới **mọi** tài khoản. `hihituannee@gmail.com` chỉ là email của tài khoản ADMIN (người nhận), không dùng để gửi.

1. Đăng nhập tài khoản Google `tuannee24@gmail.com` → truy cập `https://myaccount.google.com/security`. App Password phải tạo từ đúng hộp thư gửi này; tạo ở tài khoản khác sẽ bị `EAUTH 535`.
2. Đảm bảo mục **Xác minh 2 bước (2-Step Verification)** đang ở trạng thái **Bật**.
3. Truy cập `https://myaccount.google.com/apppasswords`:
   - Nhập tên ứng dụng: `SpeakUp Kids SMTP`
   - Nhấn **Tạo (Create)**.
4. Google hiển thị mã **16 ký tự** (chia thành 4 cụm). Hãy sao chép mã này và **bỏ toàn bộ khoảng trắng** khi điền vào biến `SMTP_PASS`.
5. Nếu VPS chặn cổng `465` (SMTPS), có thể chuyển sang cổng `587` (`SMTP_PORT=587`, `SMTP_SECURE=false`). Kiểm tra nhanh trên VPS bằng lệnh:
   ```bash
   nc -vz smtp.gmail.com 465
   ```

---

## 3. Khởi tạo và điền `/opt/speakup/.env`

1. Chạy kịch bản [bootstrap.sh](../../scripts/vps/bootstrap.sh) trên VPS:
   ```bash
   cd /opt/speakup
   bash scripts/vps/bootstrap.sh
   ```
   Kịch bản này sẽ:
   - Kiểm tra hệ điều hành, RAM, dung lượng đĩa trống và danh sách cổng đang mở (`ss -ltnp`).
   - Kiểm tra kết nối mạng tới `smtp.gmail.com:465` (hoặc `587`).
   - Tạo `/opt/speakup/.env` (từ mẫu [.env.production.example](../../infra/vps/.env.production.example)) với quyền `chmod 600`.
   - Tự sinh ngẫu nhiên 5 khóa bí mật nội bộ (`POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `S3_SECRET_KEY`, `JWT_SECRET`, `OTP_HMAC_SECRET`) bằng `openssl rand -hex 32` mà không in giá trị ra màn hình.

2. Người dùng tự mở tệp `/opt/speakup/.env` trực tiếp trên VPS (`nano /opt/speakup/.env`) và điền 3 giá trị sau:
   ```dotenv
   DEMO_DOMAIN=203-0-113-10.sslip.io       # Thay bằng tên miền hoặc <ip-gach-ngang>.sslip.io của VPS
   SMTP_PASS=xxxxxxxxxxxxxxxx              # App Password Gmail 16 ký tự liền nhau
   ADMIN_BOOTSTRAP_PASSWORD=YourStrongPass # Mật khẩu khởi tạo cho hihituannee@gmail.com (xóa sau khi deploy lần đầu)
   ```

---

## 4. Triển khai (`deploy.sh`)

Chạy kịch bản [deploy.sh](../../scripts/vps/deploy.sh) từ thư mục `/opt/speakup`:

```bash
cd /opt/speakup
bash scripts/vps/deploy.sh
```

Dịch vụ nhận dạng giọng nói tiếng Việt nội bộ (`speech`, hỗ trợ `SPEECH_MODEL=phowhisper-small`, `phowhisper-tiny-vi-short`, `phowhisper-base`, `phowhisper-tiny`, `base` hoặc `tiny`) đã được bật mặc định trong `docker-compose.prod.yml`; cả `deploy.sh` lẫn bước build Docker tự động đồng bộ và kiểm chứng SHA-256 cho **159 tệp âm thanh mẫu `CC0-1.0`** bên trong container `node:22-bookworm-slim` (không cần cài Node.js trên máy chủ host).
- **Khởi tạo mới (`fresh-clone`)**: `.env.production.example` đặt mặc định `SPEECH_MODEL=phowhisper-tiny` để bất kỳ bản clone mới nào cũng có thể tự nạp trọng số công khai đã ghim mã băm.
- **Triển khai cấu hình tinh chỉnh hiệu năng cao nhất (`phowhisper-tiny-vi-short`)**: Sao chép thư mục snapshot đã ghim SHA-256 (`models--speakup--PhoWhisper-tiny-vi-short-ct2/snapshots/c239db364cc96bba0edcc2875506c41baa067827`) vào Docker volume `speakup_models` (`chown -R 10001:10001 /models`), đặt `SPEECH_MODEL=phowhisper-tiny-vi-short` trong `/opt/speakup/.env`, rồi chạy:

```bash
cd /opt/speakup
bash scripts/vps/deploy.sh
```

> **Lưu ý về tài khoản Demo Sandbox (`ALLOW_DEMO_SANDBOX_LOGIN`) và dọn dữ liệu di sản**:
> - Trên VPS demo (`APP_ENV=demo`), đặt `ALLOW_DEMO_SANDBOX_LOGIN=true` trong `/opt/speakup/.env` để bật nút đăng nhập nhanh vai trò mẫu qua `POST /v1/auth/demo-login` mà **không** cần biến `NEXT_PUBLIC_DEMO_SANDBOX_PASSWORD` ở phía trình duyệt.
> - Để kiểm tra và hạ cấp các bài tập catalog cũ thiếu media người thật cùng khóa tài khoản `demo.admin@example.test` (luôn chạy `DRY_RUN` trước khi `--apply`):
>   ```bash
>   docker exec speakup-api-1 npx tsx --tsconfig apps/api/tsconfig.json scripts/remediate-legacy-demo-and-catalog.ts
>   docker exec speakup-api-1 npx tsx --tsconfig apps/api/tsconfig.json scripts/remediate-legacy-demo-and-catalog.ts --apply
>   ```

Quy trình bên trong `deploy.sh`:
1. Kéo mã nguồn mới nhất từ nhánh `main` (`git fetch` + `git merge --ff-only`).
2. Build Docker image tại chỗ theo [docker-compose.prod.yml](../../infra/vps/docker-compose.prod.yml) và [Caddyfile](../../infra/vps/Caddyfile).
3. Khởi động `postgres`, `redis`, `s3proxy` và chạy container `migrate` (`prisma migrate deploy` + `seed.ts`) trước khi `api` nhận request.
4. Khởi động `api`, `worker`, `web`, `caddy`.
5. Nếu phát hiện `ADMIN_BOOTSTRAP_PASSWORD` khác rỗng, tự động chạy `scripts/bootstrap-admin.ts` để khởi tạo/nâng quyền `ADMIN` cho `hihituannee@gmail.com`, sau đó **nhắc người dùng xóa biến `ADMIN_BOOTSTRAP_PASSWORD` khỏi `/opt/speakup/.env`**.
6. Gọi [healthcheck.sh](../../scripts/vps/healthcheck.sh) để xác nhận toàn bộ dịch vụ hoạt động.

---

## 5. Kiểm tra sức khỏe hệ thống (`healthcheck.sh`)

Có thể chạy bất kỳ lúc nào trên VPS:

```bash
cd /opt/speakup
bash scripts/vps/healthcheck.sh
```

Kịch bản kiểm tra 5 bước:
1. Trạng thái các container trong project `speakup` (`docker compose -p speakup ... ps`).
2. Phản hồi từ cổng loopback nội bộ API: `http://127.0.0.1:4000/v1/health` trả về `{"status":"ok","schemaVersion":1}`.
3. Trạng thái sẵn sàng của dịch vụ Speech ASR nội bộ (`http://127.0.0.1:8001/ready` bên trong container `speech`, `status: "ready"`).
4. Phản hồi cầu nối Phòng Thử Giọng nội bộ: `http://127.0.0.1:4000/voice-lab/ready` trả về `{"ready":true}`.
5. Phản hồi HTTPS công khai qua `Caddy`: `https://${DEMO_DOMAIN}/v1/health` và `https://${DEMO_DOMAIN}/voice-lab/ready`.

---

## 6. Xem log dịch vụ (`docker compose logs`)

- Xem log toàn bộ project `speakup` theo thời gian thực:
  ```bash
  docker compose -p speakup -f /opt/speakup/infra/vps/docker-compose.prod.yml --env-file /opt/speakup/.env logs -f --tail=100
  ```
- Xem riêng log của `api`, `worker` hoặc `caddy`:
  ```bash
  docker compose -p speakup -f /opt/speakup/infra/vps/docker-compose.prod.yml --env-file /opt/speakup/.env logs -f api worker caddy
  ```

---

## 7. Xem Nhật ký email (`EmailDeliveryLog`)

Theo quyết định `D-26`, hệ thống ghi nhận trạng thái gửi email vào bảng `EmailDeliveryLog` với địa chỉ người nhận đã che (`h***e@gmail.com`) và **không bao giờ lưu mã OTP hay nội dung email**.

1. **Qua giao diện Web quản trị**:
   - Đăng nhập bằng tài khoản `ADMIN` (`hihituannee@gmail.com` + xác thực OTP 2FA).
   - Mở mục **Admin → Nhật ký email**.
   - Lọc theo **Trạng thái** (`QUEUED`, `SENT`, `FAILED`, `BOUNCED`), **Mục đích** (`REGISTER_VERIFY`, `LOGIN_2FA`, `PASSWORD_RESET`, `EMAIL_CHANGE`) hoặc khoảng ngày.
2. **Qua dòng lệnh trên VPS**:
   ```bash
   docker compose -p speakup -f /opt/speakup/infra/vps/docker-compose.prod.yml --env-file /opt/speakup/.env logs api | grep -i "mail"
   ```
3. **Chẩn đoán mã lỗi SMTP thường gặp**:
   - `EAUTH` / `535`: Sai `SMTP_PASS` (kiểm tra lại App Password 16 ký tự không có dấu cách).
   - `ETIMEDOUT` / `ECONNREFUSED`: VPS chặn cổng `465`; thử chuyển sang `SMTP_PORT=587` và `SMTP_SECURE=false` hoặc mở cổng outbound trên tường lửa nhà cung cấp.
   - `550`: Địa chỉ email người nhận không tồn tại.

---

## 8. Xoay vòng / Đổi Gmail App Password hoặc Khóa bí mật

Khi cần thay đổi Gmail App Password (hoặc xoay vòng `JWT_SECRET` / `OTP_HMAC_SECRET`):

1. Truy cập `https://myaccount.google.com/apppasswords`, thu hồi App Password cũ và tạo mã 16 ký tự mới.
2. Trên VPS, cập nhật giá trị `SMTP_PASS` trong `/opt/speakup/.env` (`chmod 600 /opt/speakup/.env`).
3. Khởi động lại `api` và `worker` để nhận biến môi trường mới mà không làm gián đoạn cơ sở dữ liệu:
   ```bash
   docker compose -p speakup -f /opt/speakup/infra/vps/docker-compose.prod.yml --env-file /opt/speakup/.env up -d --force-recreate api worker
   ```

---

## 9. Sao lưu & Khôi phục dữ liệu (`backup.sh`)

### 9.1. Sao lưu thủ công hoặc tự động hằng ngày
Chạy kịch bản [backup.sh](../../scripts/vps/backup.sh):

```bash
cd /opt/speakup
bash scripts/vps/backup.sh
```

- File nén `.sql.gz` được lưu tại `/opt/speakup/backups/speakup-db-<timestamp>.sql.gz` với quyền `chmod 600`.
- Kịch bản tự động kiểm tra kích thước file `> 0` và chỉ giữ lại **7 bản sao lưu gần nhất**.
- Để đặt lịch tự động lúc `03:00` sáng hằng ngày (tùy chọn cho chủ VPS):
  ```cron
  0 3 * * * /usr/bin/env bash /opt/speakup/scripts/vps/backup.sh >> /opt/speakup/backups/backup.log 2>&1
  ```

### 9.2. Khôi phục cô lập chống hồi sinh dữ liệu đã xóa (`restore.sh`)
Tuyệt đối **không** giải nén thẳng bản sao lưu vào cơ sở dữ liệu đang mở cổng HTTP/Worker. Luôn dùng kịch bản [restore.sh](../../scripts/vps/restore.sh) để tự động dừng `api`/`worker`, nạp bản sao lưu, đối chiếu sổ cái xóa ngoài cơ sở dữ liệu (`TOMBSTONE_LEDGER_PATH`, chống hồi sinh hồ sơ trẻ đã thu hồi/xóa theo [backup-retention.md](../architecture/backup-retention.md)), rồi mới mở lại dịch vụ:

```bash
cd /opt/speakup
bash scripts/vps/restore.sh /opt/speakup/backups/speakup-db-<timestamp>.sql.gz \
  --tombstones /opt/speakup/backups/tombstone-ledger.jsonl \
  --confirm-restore
```

---

## 10. Quay lui phiên bản trước (Rollback)

Nếu bản triển khai mới phát sinh lỗi:

1. Sao lưu nhanh cơ sở dữ liệu hiện tại:
   ```bash
   bash /opt/speakup/scripts/vps/backup.sh
   ```
2. Đưa mã nguồn về commit ổn định liền trước và build lại các container ứng dụng:
   ```bash
   cd /opt/speakup
   git log --oneline -n 5
   git checkout <commit-sha-on-dinh>
   docker compose -p speakup -f infra/vps/docker-compose.prod.yml --env-file /opt/speakup/.env up -d --build api worker web caddy
   bash scripts/vps/healthcheck.sh
   ```

---

## 11. Gỡ cài đặt an toàn (Safe Uninstall)

Khi kết thúc đợt bảo vệ đồ án và muốn dừng hoặc gỡ bản demo trên VPS mà **không ảnh hưởng bất kỳ ứng dụng nào khác trên cùng máy chủ**:

1. Tạo một bản sao lưu cuối cùng:
   ```bash
   bash /opt/speakup/scripts/vps/backup.sh
   ```
2. Dừng và gỡ các container thuộc đúng project `speakup` (giữ nguyên volume dữ liệu):
   ```bash
   docker compose -p speakup -f /opt/speakup/infra/vps/docker-compose.prod.yml --env-file /opt/speakup/.env down
   ```
3. *(Chỉ khi chủ sở hữu VPS muốn xóa hẳn dữ liệu demo của riêng SpeakUp Kids)* Xóa đích danh từng volume có tiền tố `speakup_` (tuyệt đối không dùng `docker volume prune` hay `docker system prune`):
   ```bash
   docker volume rm speakup_pgdata speakup_redisdata speakup_s3data speakup_models speakup_caddy_data speakup_caddy_config
   ```
