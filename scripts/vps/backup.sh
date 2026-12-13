#!/usr/bin/env bash
set -euo pipefail

# SpeakUp Kids - VPS PostgreSQL & Voice Samples Backup Script (v1.1.0 / ADR 0014)
# Sao lưu pg_dump nén .sql.gz và kho mẫu giọng quản trị (/app/.local/voice-samples từ volume speakup_voicesamples, nếu khác rỗng)
# vào /opt/speakup/backups với quyền chmod 600, kiểm tra kích thước > 0 và xoay vòng giữ 7 bản gần nhất cho mỗi loại.

SPEAKUP_DIR="${SPEAKUP_DIR:-/opt/speakup}"
ENV_FILE="${SPEAKUP_DIR}/.env"
BACKUP_DIR="${SPEAKUP_DIR}/backups"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

# shellcheck source=scripts/vps/_lib.sh
. "${SCRIPT_DIR}/_lib.sh"

if [ ! -f "${ENV_FILE}" ]; then
  echo "LỖI: Không tìm thấy ${ENV_FILE}." >&2
  exit 1
fi

umask 077
mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

POSTGRES_USER_VAL="$(read_env_var "POSTGRES_USER" "${ENV_FILE}")"
POSTGRES_DB_VAL="$(read_env_var "POSTGRES_DB" "${ENV_FILE}")"
POSTGRES_USER_VAL="${POSTGRES_USER_VAL:-speakup}"
POSTGRES_DB_VAL="${POSTGRES_DB_VAL:-speakup}"

build_speakup_compose_cmd "${REPO_ROOT}" "${ENV_FILE}" 0

TIMESTAMP="$(date -u +"%Y%m%dT%H%M%SZ")"
BACKUP_FILE="${BACKUP_DIR}/speakup-db-${TIMESTAMP}.sql.gz"
TMP_BACKUP="${BACKUP_FILE}.tmp"
VOICE_BACKUP_FILE="${BACKUP_DIR}/speakup-voicesamples-${TIMESTAMP}.tar.gz"
TMP_VOICE_BACKUP="${VOICE_BACKUP_FILE}.tmp"
trap 'rm -f "${TMP_BACKUP}" "${TMP_VOICE_BACKUP}"' EXIT

echo "Đang sao lưu cơ sở dữ liệu '${POSTGRES_DB_VAL}' vào ${BACKUP_FILE}..."
if ! "${COMPOSE_CMD[@]}" \
  exec -T postgres pg_dump -U "${POSTGRES_USER_VAL}" -d "${POSTGRES_DB_VAL}" --clean --if-exists --no-owner --no-privileges \
  | gzip -9 > "${TMP_BACKUP}"; then
  echo "LỖI: Tiến trình sao lưu pg_dump / gzip thất bại!" >&2
  rm -f "${TMP_BACKUP}"
  exit 1
fi

if [ ! -s "${TMP_BACKUP}" ]; then
  echo "LỖI: Tệp sao lưu tạm ${TMP_BACKUP} có kích thước bằng 0!" >&2
  rm -f "${TMP_BACKUP}"
  exit 1
fi

FILE_SIZE="$(stat -c%s "${TMP_BACKUP}" 2>/dev/null || wc -c < "${TMP_BACKUP}")"
if [ "${FILE_SIZE}" -le 64 ]; then
  echo "LỖI: Tệp sao lưu tạm ${TMP_BACKUP} quá nhỏ (${FILE_SIZE} bytes), có thể pg_dump gặp lỗi!" >&2
  rm -f "${TMP_BACKUP}"
  exit 1
fi

chmod 600 "${TMP_BACKUP}"
mv "${TMP_BACKUP}" "${BACKUP_FILE}"

echo "Sao lưu cơ sở dữ liệu thành công: ${BACKUP_FILE} (${FILE_SIZE} bytes)."

echo "Đang kiểm tra dữ liệu mẫu giọng quản trị trong volume speakup_voicesamples (/app/.local/voice-samples)..."
if docker volume inspect speakup_voicesamples >/dev/null 2>&1; then
  VOICE_SAMPLE_COUNT="0"
  if docker ps --format '{{.Names}}' | grep -qx 'speakup-api-1'; then
    VOICE_SAMPLE_COUNT="$(docker exec speakup-api-1 sh -c 'find /app/.local/voice-samples -mindepth 1 -type f 2>/dev/null | wc -l' | tr -d '[:space:]')"
  elif docker image inspect speakup-app:prod >/dev/null 2>&1; then
    VOICE_SAMPLE_COUNT="$(docker run --rm -v speakup_voicesamples:/app/.local/voice-samples:ro speakup-app:prod sh -c 'find /app/.local/voice-samples -mindepth 1 -type f 2>/dev/null | wc -l' | tr -d '[:space:]')"
  fi

  if [ "${VOICE_SAMPLE_COUNT:-0}" -gt 0 ]; then
    echo "Phát hiện ${VOICE_SAMPLE_COUNT} tệp trong /app/.local/voice-samples -> đang đóng gói ${VOICE_BACKUP_FILE}..."
    if docker ps --format '{{.Names}}' | grep -qx 'speakup-api-1'; then
      docker exec speakup-api-1 tar -C /app/.local/voice-samples -czf - . > "${TMP_VOICE_BACKUP}"
    else
      docker run --rm -v speakup_voicesamples:/app/.local/voice-samples:ro speakup-app:prod \
        tar -C /app/.local/voice-samples -czf - . > "${TMP_VOICE_BACKUP}"
    fi

    if [ ! -s "${TMP_VOICE_BACKUP}" ]; then
      echo "LỖI: Tệp sao lưu mẫu giọng tạm ${TMP_VOICE_BACKUP} rỗng!" >&2
      rm -f "${TMP_VOICE_BACKUP}"
      exit 1
    fi

    VOICE_FILE_SIZE="$(stat -c%s "${TMP_VOICE_BACKUP}" 2>/dev/null || wc -c < "${TMP_VOICE_BACKUP}")"
    chmod 600 "${TMP_VOICE_BACKUP}"
    mv "${TMP_VOICE_BACKUP}" "${VOICE_BACKUP_FILE}"
    echo "Sao lưu mẫu giọng thành công: ${VOICE_BACKUP_FILE} (${VOICE_FILE_SIZE} bytes)."

    idx_voice=0
    while IFS=$'\t' read -r -d '' _mtime vs_path; do
      idx_voice=$((idx_voice + 1))
      if [ "${idx_voice}" -gt 7 ]; then
        rm -f -- "${vs_path}"
      fi
    done < <(find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'speakup-voicesamples-*.tar.gz*' ! -name '*.tmp' -printf '%T@\t%p\0' | sort -z -rn)
  else
    echo "Volume speakup_voicesamples hiện chưa có tệp mẫu giọng -> bỏ qua đóng gói tar.gz."
  fi
else
  echo "Chưa khởi tạo volume speakup_voicesamples -> bỏ qua sao lưu mẫu giọng."
fi

echo "Đang dọn các bản sao lưu DB cũ, chỉ giữ lại 7 bản gần nhất..."
idx=0
while IFS=$'\t' read -r -d '' _mtime file_path; do
  idx=$((idx + 1))
  if [ "${idx}" -gt 7 ]; then
    rm -f -- "${file_path}"
  fi
done < <(find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'speakup-*.sql.gz*' ! -name '*.tmp' -printf '%T@\t%p\0' | sort -z -rn)

echo "Danh sách các bản sao lưu hiện có:"
find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name 'speakup-*.sql.gz*' -o -name 'speakup-voicesamples-*.tar.gz*' \) ! -name '*.tmp' -exec ls -lh -- {} +
