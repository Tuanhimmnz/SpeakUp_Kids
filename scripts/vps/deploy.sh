#!/usr/bin/env bash
set -euo pipefail

# SpeakUp Kids - VPS Deploy Script (ADR 0014)
# Kéo mã nguồn mới qua deploy key read-only, build image tại chỗ, chạy migration,
# khởi động dịch vụ, kiểm tra sức khỏe và bootstrap tài khoản ADMIN nếu có yêu cầu.

SPEAKUP_DIR="${SPEAKUP_DIR:-/opt/speakup}"
ENV_FILE="${SPEAKUP_DIR}/.env"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
COMPOSE_FILE="${REPO_ROOT}/infra/vps/docker-compose.prod.yml"

# shellcheck source=scripts/vps/_lib.sh
. "${SCRIPT_DIR}/_lib.sh"

if [ ! -f "${ENV_FILE}" ]; then
  echo "LỖI: Không tìm thấy ${ENV_FILE}. Hãy chạy 'bash scripts/vps/bootstrap.sh' trước." >&2
  exit 1
fi

chmod 600 "${ENV_FILE}"

check_required_key() {
  local key="$1"
  local val
  val="$(read_env_var "${key}" "${ENV_FILE}")"
  if [ -z "${val}" ] || [ "${val}" = "CHANGE_ME" ]; then
    echo "LỖI: Biến ${key} trong ${ENV_FILE} chưa được cấu hình." >&2
    exit 1
  fi
}

check_required_key "DEMO_DOMAIN"
check_required_key "POSTGRES_PASSWORD"
check_required_key "REDIS_PASSWORD"
check_required_key "S3_SECRET_KEY"
check_required_key "JWT_SECRET"
check_required_key "OTP_HMAC_SECRET"
check_required_key "SMTP_PASS"

cd "${REPO_ROOT}"

echo "=== [1/7] Cập nhật mã nguồn mới nhất từ Git (fast-forward only) ==="
if [ -d .git ]; then
  git fetch origin main
  git merge --ff-only origin/main
fi

SHARED_PROXY_NETWORK_VAL="${SHARED_PROXY_NETWORK:-$(read_env_var "SHARED_PROXY_NETWORK" "${ENV_FILE}")}"
SPEECH_MODEL_VAL="${SPEECH_MODEL:-$(read_env_var "SPEECH_MODEL" "${ENV_FILE}")}"
SPEECH_MODEL_VAL="${SPEECH_MODEL_VAL:-phowhisper-tiny}"
AI_FEATURES_ENABLED_VAL="${AI_FEATURES_ENABLED:-$(read_env_var "AI_FEATURES_ENABLED" "${ENV_FILE}")}"

COMPOSE_CMD=(docker compose -p speakup -f "${COMPOSE_FILE}")
if [ -n "${SHARED_PROXY_NETWORK_VAL}" ]; then
  # VPS dùng chung: proxy khác đã giữ 80/443, SpeakUp không chạy Caddy riêng.
  COMPOSE_CMD+=(-f "${REPO_ROOT}/infra/vps/docker-compose.shared-proxy.yml")
fi
COMPOSE_CMD+=(--env-file "${ENV_FILE}")
case "${AI_FEATURES_ENABLED_VAL,,}" in
  1|true|yes|on)
    COMPOSE_CMD+=(--profile ai)
    ;;
esac
if [ "${ENABLE_SPEECH_PROFILE:-0}" = "1" ]; then
  echo "Ghi chú: dịch vụ speech đã được bật mặc định trong docker-compose.prod.yml, bỏ qua cờ cũ ENABLE_SPEECH_PROFILE."
fi

echo "=== [1.5/7] Kiểm tra kho âm thanh mẫu tiếng Việt CC0-1.0 ==="
if compgen -G "${REPO_ROOT}/apps/web/public/audio/curated-vi/*.wav" >/dev/null; then
  echo "Đã có sẵn tệp WAV âm thanh mẫu trên máy chủ (Docker build cũng chạy npm run audio:sync) -> bỏ qua ghi host bind-mount."
else
  docker run --rm --user "$(id -u):$(id -g)" -v "${REPO_ROOT}:/work" -w /work node:22-bookworm-slim node scripts/sync-curated-vietnamese-audio.ts
fi

echo "=== [2/7] Build Docker image tại chỗ trên VPS ==="
"${COMPOSE_CMD[@]}" build

echo "=== [3/7] Khởi động cơ sở dữ liệu và chạy Prisma Migrate Deploy ==="
"${COMPOSE_CMD[@]}" up -d postgres redis s3proxy
"${COMPOSE_CMD[@]}" run --rm migrate

echo "=== [4/7] Kiểm tra model giọng nói '${SPEECH_MODEL_VAL}' đã ghim cứng trong volume speakup_models ==="
"${COMPOSE_CMD[@]}" run --rm --no-deps -u 0 --entrypoint sh speech -c "mkdir -p /models/_hf_home/xet && chown -R 10001:10001 /models || true"
if "${COMPOSE_CMD[@]}" run --rm --no-deps \
  -e SPEECH_MODEL="${SPEECH_MODEL_VAL}" \
  -e SPEECH_ALLOW_MODEL_DOWNLOAD=0 \
  -e SPEECH_WARMUP=0 \
  speech python -c "from app import load_engine; engine = load_engine(); engine.verify_local_ready()"; then
  echo "Volume speakup_models đã có sẵn model CTranslate2 '${SPEECH_MODEL_VAL}' hợp lệ khớp SHA-256."
else
  case "${SPEECH_MODEL_VAL}" in
    phowhisper-tiny|phowhisper-base|phowhisper-small|tiny|base)
      echo "Volume speakup_models chưa có '${SPEECH_MODEL_VAL}' -> tải/chuyển đổi CTranslate2 một lần duy nhất (ghim cứng revision 40-hex + SHA-256) và chạy warmup..."
      "${COMPOSE_CMD[@]}" run --rm --no-deps \
        -e SPEECH_MODEL="${SPEECH_MODEL_VAL}" \
        -e SPEECH_ALLOW_MODEL_DOWNLOAD=1 \
        -e SPEECH_WARMUP=1 \
        speech python -c "from app import load_engine; engine = load_engine(); engine.verify_local_ready()"
      ;;
    *)
      echo "LỖI: Model '${SPEECH_MODEL_VAL}' (ví dụ checkpoint fine-tune cục bộ phowhisper-tiny-vi-short) chưa có sẵn hoặc không khớp mã băm SHA-256 ghim cứng trong PINNED_MODELS trên volume speakup_models (/models)." >&2
      echo "Hãy nạp sẵn thư mục weights CTranslate2 hợp lệ vào volume speakup_models trước khi chạy lại deploy.sh." >&2
      exit 1
      ;;
  esac
fi

echo "=== [5/7] Khởi động toàn bộ dịch vụ thường trực (api, worker, web, speech với SPEECH_MODEL=${SPEECH_MODEL_VAL} & SPEECH_ALLOW_MODEL_DOWNLOAD=0, caddy) ==="
mkdir -p "${SPEAKUP_DIR}/backups"
chmod 700 "${SPEAKUP_DIR}/backups"
SPEECH_MODEL="${SPEECH_MODEL_VAL}" SPEECH_ALLOW_MODEL_DOWNLOAD=0 "${COMPOSE_CMD[@]}" up -d

if [ -n "${SHARED_PROXY_NETWORK_VAL}" ]; then
  echo "Gắn speakup-api-1, speakup-web-1 vào mạng proxy chung ${SHARED_PROXY_NETWORK_VAL} (không alias)..."
  for container in speakup-api-1 speakup-web-1; do
    if ! docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "${container}" | grep -qw "${SHARED_PROXY_NETWORK_VAL}"; then
      docker network connect "${SHARED_PROXY_NETWORK_VAL}" "${container}"
    fi
  done
fi

echo "=== [6/7] Kiểm tra tài khoản quản trị viên đầu tiên (bootstrap-admin) ==="
ADMIN_PASS_VAL="$(read_env_var "ADMIN_BOOTSTRAP_PASSWORD" "${ENV_FILE}")"
if [ -n "${ADMIN_PASS_VAL}" ]; then
  echo "Phát hiện ADMIN_BOOTSTRAP_PASSWORD đã đặt -> đang chạy scripts/bootstrap-admin.ts một lần (không lưu trong container env)..."
  ADMIN_BOOTSTRAP_PASSWORD="${ADMIN_PASS_VAL}" "${COMPOSE_CMD[@]}" exec -T -e ADMIN_BOOTSTRAP_PASSWORD api npx tsx --tsconfig apps/api/tsconfig.json scripts/bootstrap-admin.ts
  unset ADMIN_PASS_VAL
  echo "------------------------------------------------------------------"
  echo "QUAN TRỌNG: Đã khởi tạo/cập nhật tài khoản ADMIN thành công."
  echo "Hãy mở ${ENV_FILE} và XÓA giá trị của ADMIN_BOOTSTRAP_PASSWORD ngay bây giờ!"
  echo "------------------------------------------------------------------"
else
  echo "ADMIN_BOOTSTRAP_PASSWORD đang để trống -> bỏ qua bước bootstrap-admin."
fi

echo "=== [7/7] Chạy kiểm tra sức khỏe hệ thống (healthcheck.sh) ==="
bash "${SCRIPT_DIR}/healthcheck.sh"
