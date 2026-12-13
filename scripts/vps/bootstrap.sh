#!/usr/bin/env bash
set -euo pipefail

# SpeakUp Kids - VPS Bootstrap Script (v1.1.0 / ADR 0014)
# Kiểm tra môi trường VPS, cổng lắng nghe, kết nối SMTP và khởi tạo /opt/speakup/.env chuẩn production.
# Tuyệt đối KHÔNG dừng hay ghi đè dịch vụ đang chạy sẵn trên VPS, KHÔNG in secret ra màn hình.

SPEAKUP_DIR="${SPEAKUP_DIR:-/opt/speakup}"
BACKUP_DIR="${SPEAKUP_DIR}/backups"
ENV_FILE="${SPEAKUP_DIR}/.env"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
EXAMPLE_ENV="${REPO_ROOT}/infra/vps/.env.production.example"

# shellcheck source=scripts/vps/_lib.sh
. "${SCRIPT_DIR}/_lib.sh"

echo "=== [1/5] Kiểm tra thông tin Hệ điều hành, RAM và Dung lượng đĩa ==="
if [ -f /etc/os-release ]; then
  . /etc/os-release
  echo "OS: ${PRETTY_NAME:-Unknown}"
else
  uname -a
fi

echo "--- Bộ nhớ RAM ---"
free -h || true

echo "--- Dung lượng đĩa ---"
df -h / || true

echo "=== [2/5] Kiểm tra các cổng đang lắng nghe (ss -ltnp) ==="
if command -v ss >/dev/null 2>&1; then
  ss -ltnp || true
  if is_foreign_port80_bound; then
    echo "Ghi chú: Phát hiện cổng 80 đang do dịch vụ khác trên host nắm giữ -> khuyến nghị HTTPS_ONLY_MODE=true (chỉ mở :443 qua Caddy TLS-ALPN)."
  fi
else
  echo "Cảnh báo: không tìm thấy lệnh ss."
fi

echo "=== [3/5] Kiểm tra kết nối mạng tới SMTP Gmail (465 / 587) ==="
if command -v nc >/dev/null 2>&1; then
  if nc -vz -w 5 smtp.gmail.com 465 2>&1; then
    echo "Kết nối smtp.gmail.com:465 (SMTPS) THÀNH CÔNG."
  elif nc -vz -w 5 smtp.gmail.com 587 2>&1; then
    echo "Cổng 465 bị chặn nhưng cổng 587 (STARTTLS) MỞ. Hãy đặt SMTP_PORT=587 và SMTP_SECURE=false trong ${ENV_FILE}."
  else
    echo "CẢNH BÁO: Không thể kết nối smtp.gmail.com qua cổng 465 hoặc 587. Nhà cung cấp VPS có thể đang chặn cổng SMTP ra ngoài."
  fi
else
  echo "Cảnh báo: chưa cài netcat (nc); bỏ qua bước kiểm thử cổng SMTP."
fi

echo "=== [4/5] Tạo thư mục ${SPEAKUP_DIR} và ${BACKUP_DIR} ==="
mkdir -p "${SPEAKUP_DIR}" "${BACKUP_DIR}"
chmod 750 "${SPEAKUP_DIR}" "${BACKUP_DIR}"

echo "=== [5/5] Khởi tạo tệp cấu hình ${ENV_FILE} (chmod 600, không in secret) ==="
if [ ! -f "${ENV_FILE}" ]; then
  if [ -f "${EXAMPLE_ENV}" ]; then
    cp "${EXAMPLE_ENV}" "${ENV_FILE}"
  else
    cat > "${ENV_FILE}" <<'EOF'
APP_ENV=production
NEXT_PUBLIC_APP_ENV=production
EXPO_PUBLIC_APP_ENV=production
DEMO_DOMAIN=
PUBLIC_HTTP_PORT=80
PUBLIC_HTTPS_PORT=443
HTTPS_ONLY_MODE=true
RESOURCE_LIMITS_MODE=true
POSTGRES_USER=speakup
POSTGRES_DB=speakup
POSTGRES_PASSWORD=CHANGE_ME
REDIS_PASSWORD=CHANGE_ME
S3_BUCKET=speakup-private
S3_ACCESS_KEY=speakup-local
S3_SECRET_KEY=CHANGE_ME
JWT_SECRET=
OTP_HMAC_SECRET=
OTP_TTL_SECONDS=300
EMAIL_VERIFICATION_REQUIRED=true
ADMIN_FORCE_EMAIL_OTP=true
LEGACY_PASSWORD_AUTH=false
ADMIN_EMAIL=hihituannee@gmail.com
ADMIN_BOOTSTRAP_PASSWORD=
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=tuannee24@gmail.com
SMTP_PASS=
MAIL_FROM="SpeakUp Kids <tuannee24@gmail.com>"
SPEECH_PRON_THREADS=2
SPEECH_PRON_INT8=1
SPEECH_MODEL=phowhisper-tiny
SPEECH_ALLOW_MODEL_DOWNLOAD=0
EOF
  fi
fi

chmod 600 "${ENV_FILE}"

set_secret_if_placeholder() {
  local key="$1"
  local current_val=""
  if grep -qE "^${key}=" "${ENV_FILE}"; then
    current_val="$(read_env_var "${key}" "${ENV_FILE}")"
  fi
  if [ -z "${current_val}" ] || [ "${current_val}" = "CHANGE_ME" ]; then
    local generated
    generated="$(openssl rand -hex 32)"
    if grep -qE "^${key}=" "${ENV_FILE}"; then
      sed -i "s|^${key}=.*|${key}=${generated}|" "${ENV_FILE}"
    else
      printf '%s=%s\n' "${key}" "${generated}" >> "${ENV_FILE}"
    fi
    echo "Đã tự sinh ngẫu nhiên ${key} trong ${ENV_FILE} (đã ẩn giá trị)."
  else
    echo "${key}: đã đặt sẵn, giữ nguyên."
  fi
}

set_secret_if_placeholder "POSTGRES_PASSWORD"
set_secret_if_placeholder "REDIS_PASSWORD"
set_secret_if_placeholder "S3_SECRET_KEY"
set_secret_if_placeholder "JWT_SECRET"
set_secret_if_placeholder "OTP_HMAC_SECRET"

chmod 600 "${ENV_FILE}"

echo ""
echo "=================================================================="
echo "HOÀN TẤT BOOTSTRAP CƠ BẢN (v1.1.0 - PRODUCTION MODE, ZERO DEMO)!"
echo "Bước tiếp theo (người dùng tự thực hiện, KHÔNG gửi secret vào chat):"
echo "  1. Mở ${ENV_FILE} bằng trình soạn thảo trên VPS (ví dụ: nano ${ENV_FILE})"
echo "  2. Điền DEMO_DOMAIN (ví dụ: speakup.160-250-133-168.sslip.io hoặc tên miền riêng)"
echo "     và kiểm tra HTTPS_ONLY_MODE=true / RESOURCE_LIMITS_MODE=true trên VPS dùng chung"
echo "  3. Điền SMTP_PASS (Gmail App Password 16 ký tự, không khoảng trắng)"
echo "  4. Nạp bộ chấm âm vị ONNX wav2vec2-vi-north-pron-v2 vào volume speakup_models (/models/wav2vec2-vi-north-pron-v2)"
echo "  5. Chạy: bash scripts/vps/deploy.sh"
echo "  6. Tạo tài khoản ADMIN tương tác: docker exec -it speakup-api-1 npm run admin:create"
echo "=================================================================="
