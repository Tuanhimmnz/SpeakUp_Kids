#!/usr/bin/env bash
set -euo pipefail

# SpeakUp Kids - Nhập bí mật trực tiếp trên VPS (ADR 0014).
# - Gmail App Password: nhập ẩn, ghi vào /opt/speakup/.env (chmod 600), không in ra màn hình.
# - Mật khẩu ADMIN: nhập ẩn, chỉ truyền qua biến môi trường cho bootstrap-admin, KHÔNG ghi xuống đĩa.
# - Kiểm tra kết nối SMTP (chỉ in OK hoặc mã lỗi, không in secret).

SPEAKUP_DIR="${SPEAKUP_DIR:-/opt/speakup}"
ENV_FILE="${SPEAKUP_DIR}/.env"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
cd "${REPO_ROOT}"

# shellcheck source=scripts/vps/_lib.sh
. "${SCRIPT_DIR}/_lib.sh"

[ -f "${ENV_FILE}" ] || { echo "LỖI: chưa có ${ENV_FILE}. Chạy bootstrap.sh trước." >&2; exit 1; }
chmod 600 "${ENV_FILE}"

SHARED_NET="${SHARED_PROXY_NETWORK:-$(read_env_var "SHARED_PROXY_NETWORK" "${ENV_FILE}")}"
COMPOSE=(docker compose -p speakup -f infra/vps/docker-compose.prod.yml)
[ -n "${SHARED_NET}" ] && COMPOSE+=(-f infra/vps/docker-compose.shared-proxy.yml)
COMPOSE+=(--env-file "${ENV_FILE}")

connect_shared_proxy() {
  [ -n "${SHARED_NET}" ] || return 0
  for c in speakup-api-1 speakup-web-1; do
    docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$c" | grep -qw "${SHARED_NET}" \
      || docker network connect "${SHARED_NET}" "$c"
  done
}

wait_api_healthy() {
  for _ in $(seq 1 40); do
    curl -fsS --max-time 3 http://127.0.0.1:4000/v1/health >/dev/null 2>&1 && return 0
    sleep 3
  done
  echo "LỖI: API chưa healthy sau 120 s." >&2
  return 1
}

echo "=== [1/3] Gmail App Password (16 ký tự, gõ sẽ không hiện; Enter để giữ nguyên) ==="
read -rsp "SMTP_PASS: " SMTP_IN; echo
SMTP_IN="${SMTP_IN// /}"
if [ -n "${SMTP_IN}" ]; then
  if ! [[ "${SMTP_IN}" =~ ^[A-Za-z0-9]{16}$ ]]; then
    unset SMTP_IN
    echo "LỖI: App Password phải gồm đúng 16 chữ/số (bỏ khoảng trắng). Không ghi gì." >&2
    exit 1
  fi
  if grep -q "^SMTP_PASS=" "${ENV_FILE}"; then
    sed -i "s|^SMTP_PASS=.*|SMTP_PASS=${SMTP_IN}|" "${ENV_FILE}"
  else
    printf 'SMTP_PASS=%s\n' "${SMTP_IN}" >> "${ENV_FILE}"
  fi
  echo "Đã lưu SMTP_PASS vào ${ENV_FILE} (ẩn giá trị)."
fi
unset SMTP_IN

echo "Khởi động lại api và worker để nhận cấu hình mới..."
"${COMPOSE[@]}" up -d --force-recreate api worker >/dev/null
connect_shared_proxy
wait_api_healthy

echo "=== [2/3] Kiểm tra đăng nhập SMTP Gmail ==="
"${COMPOSE[@]}" exec -T api node -e '
const nodemailer = require("nodemailer");
const t = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT), secure: process.env.SMTP_SECURE === "true", auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
t.verify().then(() => { console.log("SMTP OK: đăng nhập Gmail thành công"); process.exit(0); })
 .catch(e => { console.log("SMTP FAIL:", e.code || "", e.responseCode || ""); process.exit(1); });
' || echo "Gợi ý: EAUTH/535 = sai App Password hoặc chưa bật Xác minh 2 bước; ETIMEDOUT = thử SMTP_PORT=587, SMTP_SECURE=false."

echo "=== [3/3] Tạo/cập nhật tài khoản ADMIN (mật khẩu gõ sẽ không hiện; Enter để bỏ qua) ==="
echo "Yêu cầu mật khẩu: đủ mạnh theo chính sách của hệ thống. Mật khẩu KHÔNG được ghi xuống đĩa."
read -rsp "Mật khẩu ADMIN mới: " ADMIN_IN; echo
if [ -n "${ADMIN_IN}" ]; then
  read -rsp "Nhập lại: " ADMIN_IN2; echo
  if [ "${ADMIN_IN}" != "${ADMIN_IN2}" ]; then
    unset ADMIN_IN ADMIN_IN2
    echo "LỖI: hai lần nhập không khớp." >&2
    exit 1
  fi
  unset ADMIN_IN2
  ADMIN_BOOTSTRAP_PASSWORD="${ADMIN_IN}" "${COMPOSE[@]}" exec -T -e ADMIN_BOOTSTRAP_PASSWORD api \
    npx tsx --tsconfig apps/api/tsconfig.json scripts/bootstrap-admin.ts
  unset ADMIN_IN
fi

echo "=== XONG. Mở https://$(grep "^DEMO_DOMAIN=" "${ENV_FILE}" | cut -d'=' -f2-) để đăng nhập. ==="
