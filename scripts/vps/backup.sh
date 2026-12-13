#!/usr/bin/env bash
set -euo pipefail

# SpeakUp Kids - VPS PostgreSQL Backup Script (ADR 0014)
# Sao lưu pg_dump nén .sql.gz vào /opt/speakup/backups, kiểm tra kích thước > 0 và giữ 7 bản gần nhất.

SPEAKUP_DIR="${SPEAKUP_DIR:-/opt/speakup}"
ENV_FILE="${SPEAKUP_DIR}/.env"
BACKUP_DIR="${SPEAKUP_DIR}/backups"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
COMPOSE_FILE="${REPO_ROOT}/infra/vps/docker-compose.prod.yml"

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
SHARED_PROXY_NETWORK_VAL="${SHARED_PROXY_NETWORK:-$(read_env_var "SHARED_PROXY_NETWORK" "${ENV_FILE}")}"
POSTGRES_USER_VAL="${POSTGRES_USER_VAL:-speakup}"
POSTGRES_DB_VAL="${POSTGRES_DB_VAL:-speakup}"

COMPOSE_CMD=(docker compose -p speakup -f "${COMPOSE_FILE}")
if [ -n "${SHARED_PROXY_NETWORK_VAL}" ]; then
  COMPOSE_CMD+=(-f "${REPO_ROOT}/infra/vps/docker-compose.shared-proxy.yml")
fi
COMPOSE_CMD+=(--env-file "${ENV_FILE}")

TIMESTAMP="$(date -u +"%Y%m%dT%H%M%SZ")"
BACKUP_FILE="${BACKUP_DIR}/speakup-db-${TIMESTAMP}.sql.gz"
TMP_BACKUP="${BACKUP_FILE}.tmp"
trap 'rm -f "${TMP_BACKUP}"' EXIT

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

echo "Sao lưu thành công: ${BACKUP_FILE} (${FILE_SIZE} bytes)."

echo "Đang dọn các bản sao lưu cũ, chỉ giữ lại 7 bản gần nhất..."
idx=0
while IFS=$'\t' read -r -d '' _mtime file_path; do
  idx=$((idx + 1))
  if [ "${idx}" -gt 7 ]; then
    rm -f -- "${file_path}"
  fi
done < <(find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'speakup-*.sql.gz*' ! -name '*.tmp' -printf '%T@\t%p\0' | sort -z -rn)

echo "Danh sách các bản sao lưu hiện có:"
find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'speakup-*.sql.gz*' ! -name '*.tmp' -exec ls -lh -- {} +
