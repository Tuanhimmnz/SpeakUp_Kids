# Sổ tay vận hành VPS SpeakUp Kids v1.1.0 — Kiến trúc HTTPS-Only Cô lập Tài nguyên & SMTP (VPS Runbook)

Tài liệu này hướng dẫn chi tiết quy trình chuẩn bị, triển khai, nạp mô hình âm vị `wav2vec2-vi-north-pron-v2` (ONNX `int8`), khởi tạo tài khoản quản trị qua `npm run admin:create`, giám sát sức khỏe, xoay vòng khóa, sao lưu/khôi phục (`PostgreSQL` + `speakup_voicesamples`), quay lui (rollback) và gỡ cài đặt an toàn cho hệ thống **SpeakUp Kids `v1.1.0`** trên máy chủ VPS theo [ADR 0014](../adr/0014-vps-demo-deployment-and-smtp.md), [vps-deploy-20261204.md](vps-deploy-20261204.md) và `AGENTS.md`.

> [!IMPORTANT]
> - Hệ thống `v1.1.0` vận hành ở chế độ **`APP_ENV=production` chuẩn thực tế (`0` chế độ demo/sandbox, `0` tài khoản `demo.*@example.test`)**. Trên môi trường kiểm thử học thuật trước khi có phê duyệt Hội đồng Đạo đức (IRB), chỉ sử dụng tài khoản người lớn thật hoặc dữ liệu kiểm thử được phép; tuyệt đối **không thu thập trái phép dữ liệu trẻ em thực địa**.
> - Không bao giờ dán mật khẩu `ADMIN`, Gmail App Password hay nội dung `/opt/speakup/.env` vào khung chat, log, issue hoặc Git commit.
> - Tuyệt đối không chạy `docker compose down -v` hoặc `docker system prune` trên VPS dùng chung để bảo toàn dữ liệu và các dịch vụ đồng cư trú (`nginx`, `reading-practice-web`, `tg-relay`).

---

## 1. Kiến trúc VPS Dùng Chung `160.250.133.168`, Khóa SSH và Kho GitHub `SpeakUp_Kids`

### 1.1. Khóa SSH truy cập VPS (`.local/ssh/speakup_vps_ed25519.pub`)
Khóa SSH dành riêng cho triển khai được tạo cục bộ tại `.local/ssh/` (đã được `.gitignore` và `scripts/prepush-check.mjs` loại trừ):

```bash
mkdir -p .local/ssh
ssh-keygen -t ed25519 -C "speakup-vps-deploy" -f .local/ssh/speakup_vps_ed25519 -N ""
```

- Sao chép nội dung tệp public key `.local/ssh/speakup_vps_ed25519.pub` vào `~/.ssh/authorized_keys` trên VPS.
- Kiểm tra kết nối SSH từ máy cục bộ:
  ```bash
  ssh -i .local/ssh/speakup_vps_ed25519 <user>@160.250.133.168
  ```

### 1.2. Kho mã nguồn `SpeakUp_Kids` và GitHub Deploy Key (Read-Only)
Kho mã nguồn chính thức của dự án đặt tại **`https://github.com/Tuanhimmnz/SpeakUp_Kids.git`**. Để VPS kéo mã nguồn an toàn (quyền chỉ đọc `read-only`):

1. Nếu dùng kho riêng tư, tạo cặp khóa deploy trên VPS:
   ```bash
   ssh-keygen -t ed25519 -C "speakup-vps-github-ro" -f ~/.ssh/id_ed25519_speakup_repo -N ""
   cat ~/.ssh/id_ed25519_speakup_repo.pub
   ```
   Thêm khóa này vào **GitHub (`Tuanhimmnz/SpeakUp_Kids`) → Settings → Deploy keys → Add deploy key** (không tích *Allow write access*) và khai báo `~/.ssh/config`:
   ```text
   Host github.com
     IdentityFile ~/.ssh/id_ed25519_speakup_repo
     IdentitiesOnly yes
   ```
2. Tải mã nguồn về `/opt/speakup` (kịch bản [deploy.sh](../../scripts/vps/deploy.sh) hỗ trợ tự động kéo từ remote `speakup` hoặc `origin`):
   ```bash
   sudo mkdir -p /opt/speakup
   sudo chown -R "$USER":"$USER" /opt/speakup
   git clone https://github.com/Tuanhimmnz/SpeakUp_Kids.git /opt/speakup
   ```

### 1.3. Kiến trúc Cô lập `HTTPS-Only (:443)` + Trần Tài nguyên trên VPS Dùng Chung (`160.250.133.168`)

Trên máy chủ dùng chung **`160.250.133.168` (`2 vCPU` / `3.8 GiB RAM`)**, cổng `80/tcp` và `127.0.0.1:8000` đang do các dịch vụ khác (`nginx`, `reading-practice-web`, `tg-relay`) nắm giữ. Để **không chạm vào bất kỳ dịch vụ hiện hữu nào**, SpeakUp Kids triển khai theo kiến trúc ghép 3 tệp Compose chuẩn thông qua [\_lib.sh](../../scripts/vps/_lib.sh):

1. **[docker-compose.prod.yml](../../infra/vps/docker-compose.prod.yml)**: Khai báo cụm dịch vụ trong mạng riêng `speakup_internal` và các volume tiền tố `speakup_` (`speakup_pgdata`, `speakup_redisdata`, `speakup_s3data`, `speakup_models`, `speakup_voicesamples`, `speakup_caddy_data`, `speakup_caddy_config`).
2. **[docker-compose.https-only.yml](../../infra/vps/docker-compose.https-only.yml)** (`HTTPS_ONLY_MODE=true`, hoặc tự động kích hoạt khi cổng `80` trên host đã bị `nginx` ngoài SpeakUp chiếm giữ và `SHARED_PROXY_NETWORK` để trống):
   - `Caddy` chỉ mở duy nhất cổng **`443:443`** dùng cấu hình [Caddyfile.https-only](../../infra/vps/Caddyfile.https-only) (xin và tự gia hạn chứng chỉ Let's Encrypt cho **`speakup.160-250-133-168.sslip.io`** qua giao thức **TLS-ALPN-01** trên cổng `443`, tắt HTTP redirect `:80`).
   - Toàn bộ cổng loopback host (`55432`, `56379`, `4569`, `4000`, `3000`, `8001`, `8002`) được xóa sạch (`ports: !reset []`), triệt tiêu hoàn toàn nguy cơ xung đột cổng với ứng dụng khác trên cùng máy chủ.
3. **[docker-compose.resources.yml](../../infra/vps/docker-compose.resources.yml)** (`RESOURCE_LIMITS_MODE=true`, bật mặc định trừ khi đặt tường minh `false`):
   - Áp trần cứng `mem_limit` và `cpus` cho từng container (`speech: 896m / 1.5 vCPU`, `api: 512m`, `worker: 384m`, `web: 384m`, `postgres: 320m`, `ai: 320m / 0.5 vCPU`, `s3proxy: 256m`, `redis: 128m`, `caddy: 128m`; tổng tiêu thụ thực đo lúc chạy `~1.0–1.5 GiB`), kết hợp tệp `/swapfile-speakup` `2 GiB` (`vm.swappiness=10`) làm lưới an toàn chống OOM-killer cho toàn máy.

*(Ghi chú: Trong trường hợp triển khai trên một VPS khác đã có sẵn container Caddy chung giữ cả hai cổng `80/443`, có thể đặt `HTTPS_ONLY_MODE=false`, khai báo `SHARED_PROXY_NETWORK=<ten-mang-proxy>` để nạp [docker-compose.shared-proxy.yml](../../infra/vps/docker-compose.shared-proxy.yml) và nối đoạn [Caddyfile.shared-snippet](../../infra/vps/Caddyfile.shared-snippet) vào Caddy chung).*

---

## 2. Cấu hình Gmail App Password 16 ký tự (Xác thực Email OTP & 2FA)

Hệ thống ở chế độ `APP_ENV=production` bật bắt buộc `EMAIL_VERIFICATION_REQUIRED=true`, `ADMIN_FORCE_EMAIL_OTP=true` và `LEGACY_PASSWORD_AUTH=false`, sử dụng hộp thư gửi `tuannee24@gmail.com` (`SMTP_USER`, `MAIL_FROM`) để gửi mã OTP 6 chữ số (hạn 5 phút).

1. Đăng nhập tài khoản Google của hộp thư gửi → `https://myaccount.google.com/security` → bật **Xác minh 2 bước (2-Step Verification)**.
2. Mở `https://myaccount.google.com/apppasswords` → tạo mật khẩu ứng dụng tên `SpeakUp Kids SMTP`.
3. Sao chép mã **16 ký tự chữ/số liền nhau** (bỏ khoảng trắng) để nhập vào `SMTP_PASS` (có thể nhập ẩn an toàn bằng `bash scripts/vps/set-secrets.sh`).
4. Nếu nhà mạng VPS chặn cổng `465` (`SMTPS`), đổi sang `SMTP_PORT=587` và `SMTP_SECURE=false`.

---

## 3. Khởi tạo `/opt/speakup/.env` và Nạp Mô hình Âm vị `wav2vec2-vi-north-pron-v2`

### 3.1. Chạy `bootstrap.sh` khởi tạo môi trường
```bash
cd /opt/speakup
bash scripts/vps/bootstrap.sh
```
Kịch bản [bootstrap.sh](../../scripts/vps/bootstrap.sh) sẽ kiểm tra RAM/đĩa, kiểm tra cổng `:80` đang mở (`ss -ltnp`), thử kết nối SMTP, sao chép mẫu [.env.production.example](../../infra/vps/.env.production.example) sang `/opt/speakup/.env` (`chmod 600`) với `APP_ENV=production`, `HTTPS_ONLY_MODE=true`, `RESOURCE_LIMITS_MODE=true`, và tự sinh ngẫu nhiên 5 khóa nội bộ (`POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `S3_SECRET_KEY`, `JWT_SECRET`, `OTP_HMAC_SECRET`) bằng `openssl rand -hex 32` không in ra màn hình.

Mở `/opt/speakup/.env` trực tiếp trên VPS (`nano /opt/speakup/.env`) để kiểm tra các thông số chính:
```dotenv
APP_ENV=production
NEXT_PUBLIC_APP_ENV=production
EXPO_PUBLIC_APP_ENV=production
DEMO_DOMAIN=speakup.160-250-133-168.sslip.io
HTTPS_ONLY_MODE=true
RESOURCE_LIMITS_MODE=true
EMAIL_VERIFICATION_REQUIRED=true
ADMIN_FORCE_EMAIL_OTP=true
LEGACY_PASSWORD_AUTH=false
SPEECH_PRON_THREADS=2
SPEECH_PRON_INT8=1
SPEECH_MODEL=phowhisper-base-vi-5stage-v4
```
Sau đó chạy `bash scripts/vps/set-secrets.sh` (hoặc điền trong `nano`) để lưu `SMTP_PASS` 16 ký tự.

### 3.2. Nạp bộ chấm phát âm chính `wav2vec2-vi-north-pron-v2` (ONNX `int8`) vào `speakup_models`

Dịch vụ `speech` (`speakup-speech-1`) sử dụng bộ chấm âm vị & 6 thanh điệu miền Bắc **`wav2vec2-vi-north-pron-v2`** chạy trên `onnxruntime` CPU `int8` (`SPEECH_PRON_INT8=1`, `SPEECH_PRON_THREADS=2`, không phụ thuộc PyTorch lúc vận hành), kết hợp mô hình `PhoWhisper` (`phowhisper-base-vi-5stage-v4` hoặc `phowhisper-tiny`) làm nhánh chép lời tự do dự phòng:

1. Sao chép thư mục tạo tác đã huấn luyện và hiệu chuẩn `wav2vec2-vi-north-pron-v2` (gồm `wav2vec2_phoneme_tone.int8.onnx`, `tone_classifier.onnx`, `vocab.json`, `calibration.json` — khớp mã băm SHA-256 trong `models/registry.json`) lên VPS và nạp vào Docker volume `speakup_models` tại đường dẫn `/models/wav2vec2-vi-north-pron-v2/`:
   ```bash
   docker volume create speakup_models
   docker run --rm -v speakup_models:/models -v /opt/speakup-upload/wav2vec2-vi-north-pron-v2:/src:ro \
     alpine:3.20 sh -c "mkdir -p /models/wav2vec2-vi-north-pron-v2 && cp -f /src/* /models/wav2vec2-vi-north-pron-v2/ && chown -R 10001:10001 /models"
   ```
2. Nếu đặt `SPEECH_MODEL=phowhisper-base-vi-5stage-v4`, nạp thêm thư mục snapshot CTranslate2 đã ghim mã băm (`revision 275f9ae8d22ce5ddf152de1f3ca2141d54ac6d99`) vào `/models` (hoặc giữ `SPEECH_MODEL=phowhisper-tiny` khi khởi tạo máy mới để `deploy.sh` tự nạp bản công khai ghim SHA-256 một lần).

---

## 4. Triển khai (`deploy.sh`) & Khởi tạo Tài khoản `ADMIN` (`npm run admin:create`)

### 4.1. Thực thi triển khai
```bash
cd /opt/speakup
bash scripts/vps/deploy.sh
```

Quy trình 7 bước tự động bên trong [deploy.sh](../../scripts/vps/deploy.sh):
1. Kéo mã nguồn mới nhất từ nhánh `main` của remote `speakup` hoặc `origin` (`https://github.com/Tuanhimmnz/SpeakUp_Kids.git`, `--ff-only`).
2. Tự động ghép bộ tệp Compose (`docker-compose.prod.yml` + `docker-compose.https-only.yml` + `docker-compose.resources.yml`), đồng bộ 159 tệp WAV `CC0-1.0` và build Docker image tại chỗ.
3. Khởi động `postgres`, `redis`, `s3proxy`, chạy `migrate` (`prisma migrate deploy` + `seed.ts`) và chạy `scripts/seed-v30-5stage-curriculum.ts` để nạp đủ **`2.606` bài tập Giáo trình 5 Bậc đã duyệt** (nếu đã đồng bộ gói WAV 5 Bậc trên máy chủ).
4. Kiểm chứng trực tiếp các tệp ONNX trong `/models/wav2vec2-vi-north-pron-v2/` (`PronunciationScorer` nạp sạch không lỗi) cùng mô hình dự phòng `SPEECH_MODEL` trong `speakup_models` với `SPEECH_ALLOW_MODEL_DOWNLOAD=0`.
5. Khởi động toàn bộ dịch vụ thường trực (`api` gắn volume `speakup_voicesamples` tại `/app/.local/voice-samples`, `worker`, `web`, `speech`, `caddy` trên `:443`).
6. Kiểm tra khởi tạo quản trị viên (`ADMIN_BOOTSTRAP_PASSWORD` nếu đặt tạm một lần, hoặc hướng dẫn dùng CLI tương tác `npm run admin:create`).
7. Gọi [healthcheck.sh](../../scripts/vps/healthcheck.sh) xác nhận toàn bộ hệ thống xanh `100%`.

### 4.2. Tạo tài khoản Quản trị viên & Dọn tài khoản mẫu di sản (`npm run admin:create`)

Hệ thống `v1.1.0` đã gỡ bỏ hoàn toàn `ALLOW_DEMO_SANDBOX_LOGIN` và endpoint `/v1/auth/demo-login`. Để khởi tạo hoặc nâng quyền tài khoản `ADMIN` thực tế (nhập mật khẩu ẩn trực tiếp qua TTY, kiểm tra độ mạnh `>= 12` ký tự, tự động bật `emailOtpEnabled = true`, ghi `SystemAuditEvent` và **không lưu mật khẩu xuống đĩa**):

```bash
docker exec -it speakup-api-1 npm run admin:create
```

- Nếu nâng cấp từ cơ sở dữ liệu phiên bản cũ từng chứa các tài khoản mẫu `demo.*@example.test`, truyền thêm cờ `--purge-demo` để xóa sạch toàn bộ tài khoản mẫu và hồ sơ trẻ tổng hợp cũ trong cùng một giao dịch an toàn:
  ```bash
  docker exec -it speakup-api-1 npm run admin:create -- --purge-demo
  ```
- Để kiểm toán độc lập toàn bộ kho học liệu 5 Bậc và tệp WAV `16 kHz` (`2.606 / 2.606` bài hợp lệ):
  ```bash
  docker exec -T speakup-api-1 npx tsx scripts/audit-content.ts --strict
  ```

---

## 5. Kiểm tra sức khỏe hệ thống (`healthcheck.sh`)

Chạy bất kỳ lúc nào trên VPS:

```bash
cd /opt/speakup
bash scripts/vps/healthcheck.sh
```

Khi vận hành ở chế độ `HTTPS-Only` (các cổng `8001`, `4000`, `3000` không mở ra host loopback), [healthcheck.sh](../../scripts/vps/healthcheck.sh) tự động chuyển sang thăm dò nội bộ qua `docker exec`:
1. Kiểm tra toàn bộ container thuộc project `speakup` đều `running` / `healthy` (và `migrate` thoát với `exitCode = 0`).
2. Thăm dò `speakup-speech-1` (`http://127.0.0.1:8001/ready` qua `docker exec speakup-speech-1 ...`), xác nhận cả mô hình dự phòng lẫn cờ **`pronReady: true`** của bộ chấm âm vị ONNX `wav2vec2-vi-north-pron-v2`.
3. Thăm dò `speakup-api-1` (`/v1/health` và `/voice-lab/ready` qua `docker exec speakup-api-1 ...`).
4. Thăm dò `speakup-web-1` (`http://127.0.0.1:3000/` qua `docker exec speakup-web-1 ...`).
5. Kiểm tra HTTPS công khai đầu-cuối qua Caddy TLS-ALPN: `https://speakup.160-250-133-168.sslip.io/v1/health`.

---

## 6. Xem log dịch vụ & Nhật ký Email (`EmailDeliveryLog`)

- Xem log thời gian thực của cụm dịch vụ:
  ```bash
  cd /opt/speakup
  docker compose -p speakup --env-file /opt/speakup/.env \
    -f infra/vps/docker-compose.prod.yml \
    -f infra/vps/docker-compose.https-only.yml \
    -f infra/vps/docker-compose.resources.yml logs -f --tail=100 api worker speech caddy
  ```
- **Tra cứu Nhật ký email OTP (`EmailDeliveryLog`)**: Hệ thống chỉ lưu địa chỉ đã che (`h***e@gmail.com`) và mã trạng thái (`QUEUED`, `SENT`, `FAILED`, `BOUNCED`), tuyệt đối không lưu mã OTP trong cơ sở dữ liệu hay log. Đăng nhập `/workspace/admin` bằng tài khoản `ADMIN` (xác thực OTP 2FA) → mở mục **Nhật ký email** để đối soát.

---

## 7. Xoay vòng Gmail App Password hoặc Khóa bí mật (`set-secrets.sh`)

Khi cần thay mới Gmail App Password hoặc đặt lại mật khẩu quản trị viên mà không dừng cơ sở dữ liệu:

```bash
cd /opt/speakup
bash scripts/vps/set-secrets.sh
```

Kịch bản [set-secrets.sh](../../scripts/vps/set-secrets.sh) đọc ẩn `SMTP_PASS` (kiểm tra đúng 16 ký tự chữ/số), tự động chạy lại `api` + `worker` với đúng bộ tệp Compose (`https-only` + `resources`), chờ `/v1/health` sẵn sàng qua `docker exec speakup-api-1`, và thực hiện `nodemailer.verify()` xác nhận đăng nhập Gmail thành công mà không in bất kỳ bí mật nào ra màn hình.

---

## 8. Sao lưu (`PostgreSQL` + `speakup_voicesamples`) & Khôi phục Cô lập (`backup.sh` / `restore.sh`)

### 8.1. Sao lưu hằng ngày (`backup.sh`)
```bash
cd /opt/speakup
bash scripts/vps/backup.sh
```
- **Cơ sở dữ liệu PostgreSQL**: Xuất `pg_dump` nén sang `/opt/speakup/backups/speakup-db-<timestamp>.sql.gz` (`chmod 600`), kiểm tra kích thước hợp lệ và xoay vòng giữ **7 bản gần nhất**.
- **Kho mẫu thu âm nghiên cứu (`/quan-tri/thu-mau`, volume `speakup_voicesamples`)**: Nếu thư mục `/app/.local/voice-samples` khác rỗng, [backup.sh](../../scripts/vps/backup.sh) tự động đóng gói thêm `/opt/speakup/backups/speakup-voicesamples-<timestamp>.tar.gz` với quyền `chmod 600` và xoay vòng giữ **7 bản gần nhất**.
- Lịch `cron` tự động lúc `03:00` sáng hằng ngày (tùy chọn):
  ```cron
  0 3 * * * /usr/bin/env bash /opt/speakup/scripts/vps/backup.sh >> /opt/speakup/backups/backup.log 2>&1
  ```

### 8.2. Khôi phục cô lập chống hồi sinh dữ liệu đã xóa (`restore.sh`)
Tuyệt đối không nạp thẳng bản sao lưu vào DB đang mở lưu lượng. Luôn dùng [restore.sh](../../scripts/vps/restore.sh) để tự động tạm dừng `api` và `worker`, khôi phục vào DB cô lập `speakup_restore_staging`, đối chiếu Sổ cái xóa (`tombstone-ledger.jsonl`) theo [backup-retention.md](../architecture/backup-retention.md), hoán đổi nguyên tử rồi mới mở lại dịch vụ:

```bash
cd /opt/speakup
bash scripts/vps/restore.sh /opt/speakup/backups/speakup-db-<timestamp>.sql.gz \
  --tombstones /opt/speakup/backups/tombstone-ledger.jsonl \
  --confirm-restore
```

---

## 9. Quay lui phiên bản trước (Rollback) & Gỡ cài đặt an toàn (Safe Uninstall)

### 9.1. Quay lui khi phát sinh sự cố
```bash
bash /opt/speakup/scripts/vps/backup.sh
cd /opt/speakup
git log --oneline -n 5
git checkout <commit-sha-on-dinh>
docker compose -p speakup --env-file /opt/speakup/.env \
  -f infra/vps/docker-compose.prod.yml \
  -f infra/vps/docker-compose.https-only.yml \
  -f infra/vps/docker-compose.resources.yml up -d --build api worker web speech caddy
bash scripts/vps/healthcheck.sh
```

### 9.2. Gỡ cài đặt an toàn trên VPS dùng chung
Để dừng hẳn cụm dịch vụ SpeakUp Kids mà **không ảnh hưởng `nginx`, `reading-practice-web`, `tg-relay` hay bất kỳ container nào khác trên `160.250.133.168`**:

1. Sao lưu lần cuối:
   ```bash
   bash /opt/speakup/scripts/vps/backup.sh
   ```
2. Dừng và gỡ container thuộc riêng project `speakup` (giữ nguyên các volume dữ liệu):
   ```bash
   docker compose -p speakup --env-file /opt/speakup/.env \
     -f /opt/speakup/infra/vps/docker-compose.prod.yml \
     -f /opt/speakup/infra/vps/docker-compose.https-only.yml \
     -f /opt/speakup/infra/vps/docker-compose.resources.yml down
   ```
3. *(Chỉ thực hiện khi chủ sở hữu VPS xác nhận xóa vĩnh viễn toàn bộ dữ liệu SpeakUp Kids)* Xóa đích danh từng volume mang tiền tố `speakup_` (tuyệt đối không dùng `docker volume prune` hay `docker system prune`):
   ```bash
   docker volume rm speakup_pgdata speakup_redisdata speakup_s3data speakup_models speakup_voicesamples speakup_caddy_data speakup_caddy_config
   ```
