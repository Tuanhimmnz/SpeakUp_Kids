#!/usr/bin/env bash
set -euo pipefail

# SpeakUp Kids - VPS Deploy Script (v1.1.0 / ADR 0014)
# Kéo mã nguồn từ kho SpeakUp_Kids (speakup hoặc origin), build image tại chỗ, chạy migration + seed 2.606 bài 5 Bậc,
# kiểm tra wav2vec2-vi-north-pron-v2 ONNX & PhoWhisper fallback trong speakup_models, khởi động dịch vụ và healthcheck.

SPEAKUP_DIR="${SPEAKUP_DIR:-/opt/speakup}"
ENV_FILE="${SPEAKUP_DIR}/.env"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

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

echo "=== [1/7] Cập nhật mã nguồn mới nhất từ Git (speakup / origin: https://github.com/Tuanhimmnz/SpeakUp_Kids.git) ==="
if [ -d .git ]; then
  GIT_REMOTE="${DEPLOY_GIT_REMOTE:-}"
  if [ -z "${GIT_REMOTE}" ]; then
    if git remote get-url speakup >/dev/null 2>&1; then
      GIT_REMOTE="speakup"
    else
      GIT_REMOTE="origin"
    fi
  fi
  echo "Đang kéo nhánh main từ remote '${GIT_REMOTE}' (fast-forward only)..."
  git fetch "${GIT_REMOTE}" main
  git merge --ff-only "${GIT_REMOTE}/main"
fi

SHARED_PROXY_NETWORK_VAL="${SHARED_PROXY_NETWORK:-$(read_env_var "SHARED_PROXY_NETWORK" "${ENV_FILE}")}"
SPEECH_MODEL_VAL="${SPEECH_MODEL:-$(read_env_var "SPEECH_MODEL" "${ENV_FILE}")}"
SPEECH_MODEL_VAL="${SPEECH_MODEL_VAL:-phowhisper-tiny}"
SPEECH_FALLBACK_WHISPER_VAL="${SPEECH_FALLBACK_WHISPER:-$(read_env_var "SPEECH_FALLBACK_WHISPER" "${ENV_FILE}")}"

build_speakup_compose_cmd "${REPO_ROOT}" "${ENV_FILE}" 1
echo "Cấu hình Docker Compose: ${COMPOSE_CMD[*]}"

echo "=== [1.5/7] Kiểm tra kho âm thanh mẫu tiếng Việt CC0-1.0 ==="
if compgen -G "${REPO_ROOT}/apps/web/public/audio/curated-vi/*.wav" >/dev/null; then
  echo "Đã có sẵn tệp WAV âm thanh mẫu trên máy chủ (Docker build cũng chạy npm run audio:sync) -> bỏ qua ghi host bind-mount."
else
  docker run --rm --user "$(id -u):$(id -g)" -v "${REPO_ROOT}:/work" -w /work node:22-bookworm-slim node scripts/sync-curated-vietnamese-audio.ts
fi

echo "=== [2/7] Build Docker image tại chỗ trên VPS ==="
"${COMPOSE_CMD[@]}" build

echo "=== [3/7] Khởi động cơ sở dữ liệu, chạy Prisma Migrate Deploy & Seed 2.606 bài Giáo trình 5 Bậc ==="
"${COMPOSE_CMD[@]}" up -d postgres redis s3proxy
"${COMPOSE_CMD[@]}" run --rm migrate

if compgen -G "${REPO_ROOT}/apps/web/public/audio/curriculum-v30/*.wav" >/dev/null; then
  echo "Đang chạy scripts/seed-v30-5stage-curriculum.ts để nạp đủ 2.606 bài Giáo trình 5 Bậc đã duyệt..."
  "${COMPOSE_CMD[@]}" run --rm --no-deps migrate npx tsx --tsconfig apps/api/tsconfig.json scripts/seed-v30-5stage-curriculum.ts
else
  echo "Ghi chú: Thư mục apps/web/public/audio/curriculum-v30/*.wav chưa có trên host -> giữ bộ bài CURATED_CC0 khởi tạo. Hãy đồng bộ gói WAV 5 Bậc lên VPS rồi chạy lại deploy.sh để nạp đủ 2.606 bài."
fi

echo "=== [4/7] Kiểm tra bộ chấm âm vị ONNX 'wav2vec2-vi-north-pron-v2' và mô hình dự phòng '${SPEECH_MODEL_VAL}' trong speakup_models ==="
"${COMPOSE_CMD[@]}" run --rm --no-deps -u 0 --entrypoint sh speech -c "mkdir -p /models/_hf_home/xet /models/wav2vec2-vi-north-pron-v2 && chown -R 10001:10001 /models || true"

if "${COMPOSE_CMD[@]}" run --rm --no-deps \
  -e SPEECH_PRON_THREADS=2 \
  -e SPEECH_PRON_INT8=1 \
  speech python -c "import pathlib; from app import load_pronunciation_scorer; d = pathlib.Path('/models/wav2vec2-vi-north-pron-v2'); assert ((d / 'wav2vec2_phoneme_tone.int8.onnx').is_file() or (d / 'wav2vec2_phoneme_tone.onnx').is_file()) and (d / 'tone_classifier.onnx').is_file() and (d / 'vocab.json').is_file(), 'MISSING_ONNX_FILES'; scorer = load_pronunciation_scorer(); assert scorer is not None, 'SCORER_LOAD_NONE'"; then
  echo "Volume speakup_models đã nạp sạch bộ chấm âm vị & 6 thanh miền Bắc '/models/wav2vec2-vi-north-pron-v2/' (PronunciationScorer ONNX sẵn sàng)."
else
  if is_truthy_flag "${SPEECH_FALLBACK_WHISPER_VAL}"; then
    echo "CẢNH BÁO: Chưa có đủ tệp ONNX trong /models/wav2vec2-vi-north-pron-v2/, đang chạy chế độ dự phòng SPEECH_FALLBACK_WHISPER=1."
  else
    echo "LỖI: Không tìm thấy hoặc không nạp được bộ chấm âm vị chính '/models/wav2vec2-vi-north-pron-v2/' (wav2vec2_phoneme_tone.int8.onnx, tone_classifier.onnx, vocab.json, calibration.json) trong volume speakup_models." >&2
    echo "Hãy sao chép thư mục artifacts wav2vec2-vi-north-pron-v2 vào volume speakup_models (/models/wav2vec2-vi-north-pron-v2, chown 10001:10001) trước khi chạy lại deploy.sh." >&2
    exit 1
  fi
fi

if "${COMPOSE_CMD[@]}" run --rm --no-deps \
  -e SPEECH_MODEL="${SPEECH_MODEL_VAL}" \
  -e SPEECH_ALLOW_MODEL_DOWNLOAD=0 \
  -e SPEECH_WARMUP=0 \
  speech python -c "from app import load_engine; engine = load_engine(); engine.verify_local_ready()"; then
  echo "Volume speakup_models đã có sẵn model dự phòng CTranslate2 '${SPEECH_MODEL_VAL}' hợp lệ khớp SHA-256."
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
      echo "LỖI: Model '${SPEECH_MODEL_VAL}' (ví dụ phowhisper-base-vi-5stage-v4) chưa có sẵn hoặc không khớp mã băm SHA-256 ghim cứng trong PINNED_MODELS trên volume speakup_models (/models)." >&2
      echo "Hãy nạp sẵn thư mục weights CTranslate2 hợp lệ vào volume speakup_models trước khi chạy lại deploy.sh." >&2
      exit 1
      ;;
  esac
fi

echo "=== [5/7] Khởi động toàn bộ dịch vụ thường trực (api, worker, web, speech, caddy) ==="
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

echo "=== [6/7] Kiểm tra khởi tạo tài khoản quản trị viên (npm run admin:create / bootstrap-admin.ts) ==="
ADMIN_PASS_VAL="$(read_env_var "ADMIN_BOOTSTRAP_PASSWORD" "${ENV_FILE}")"
if [ -n "${ADMIN_PASS_VAL}" ]; then
  echo "Phát hiện ADMIN_BOOTSTRAP_PASSWORD đã đặt -> đang chạy scripts/bootstrap-admin.ts một lần (không lưu trong container env)..."
  ADMIN_BOOTSTRAP_PASSWORD="${ADMIN_PASS_VAL}" "${COMPOSE_CMD[@]}" exec -T -e ADMIN_BOOTSTRAP_PASSWORD api npx tsx --tsconfig apps/api/tsconfig.json scripts/bootstrap-admin.ts
  unset ADMIN_PASS_VAL
  echo "------------------------------------------------------------------"
  echo "QUAN TRỌNG: Đã khởi tạo/cập nhật tài khoản ADMIN thành công."
  echo "Hãy mở ${ENV_FILE} và XÓA giá trị của ADMIN_BOOTSTRAP_PASSWORD ngay bây giờ!"
  echo "Khi cần tạo/nâng quyền ADMIN tương tác về sau, dùng: docker exec -it speakup-api-1 npm run admin:create"
  echo "------------------------------------------------------------------"
else
  echo "ADMIN_BOOTSTRAP_PASSWORD đang để trống -> để tạo hoặc nâng quyền tài khoản ADMIN tương tác (không lưu mật khẩu xuống đĩa), hãy chạy:"
  echo "  docker exec -it speakup-api-1 npm run admin:create"
  echo "  (hoặc dùng: bash scripts/vps/set-secrets.sh / scripts/bootstrap-admin.ts)"
fi

echo "=== [7/7] Chạy kiểm tra sức khỏe hệ thống (healthcheck.sh) ==="
bash "${SCRIPT_DIR}/healthcheck.sh"
