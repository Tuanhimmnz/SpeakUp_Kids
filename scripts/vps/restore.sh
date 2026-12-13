#!/usr/bin/env bash
set -euo pipefail
umask 077

# SpeakUp Kids - Safe Isolated PostgreSQL Restore & Tombstone Reconciliation Script (ADR 0014 & Backup-Retention §3.2)
# Nghiêm cấm mở cổng API/Worker trước khi đối chiếu Sổ cái Tombstone (tombstone-ledger.jsonl),
# chạy AUDIO_RETENTION_DAYS và dọn sạch toàn bộ object S3 mồ côi (CleanupTask).

SPEAKUP_DIR="${SPEAKUP_DIR:-/opt/speakup}"
ENV_FILE="${SPEAKUP_DIR}/.env"
TOMBSTONE_LEDGER="${TOMBSTONE_LEDGER_PATH:-${SPEAKUP_DIR}/backups/tombstone-ledger.jsonl}"
EXPLICIT_TOMBSTONES=0
BACKUP_ARCHIVE=""
CONFIRMED_RESTORE=0

ALLOW_EMPTY_LEDGER=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    --tombstones)
      if [ "$#" -lt 2 ]; then
        echo "LỖI: Cờ --tombstones yêu cầu đường dẫn tệp JSONL." >&2
        exit 1
      fi
      TOMBSTONE_LEDGER="$2"
      EXPLICIT_TOMBSTONES=1
      shift 2
      ;;
    --confirm-restore)
      CONFIRMED_RESTORE=1
      shift
      ;;
    --allow-empty-tombstone-ledger)
      ALLOW_EMPTY_LEDGER=1
      shift
      ;;
    -h|--help)
      echo "Cách dùng: bash scripts/vps/restore.sh /opt/speakup/backups/speakup-db-<timestamp>.sql.gz --confirm-restore [--tombstones <path>] [--allow-empty-tombstone-ledger]" >&2
      exit 0
      ;;
    -*)
      echo "LỖI: Tham số không hợp lệ: $1" >&2
      exit 1
      ;;
    *)
      if [ -z "${BACKUP_ARCHIVE}" ]; then
        BACKUP_ARCHIVE="$1"
        shift
      else
        echo "LỖI: Chỉ được chỉ định đúng một tệp sao lưu: $1" >&2
        exit 1
      fi
      ;;
  esac
done

if [ -z "${BACKUP_ARCHIVE}" ]; then
  echo "Cách dùng: bash scripts/vps/restore.sh /opt/speakup/backups/speakup-db-<timestamp>.sql.gz [--tombstones <path>] [--confirm-restore]" >&2
  exit 1
fi

if [ ! -f "${BACKUP_ARCHIVE}" ] || [ ! -s "${BACKUP_ARCHIVE}" ]; then
  echo "LỖI: Không tìm thấy hoặc tệp sao lưu rỗng: ${BACKUP_ARCHIVE}" >&2
  exit 1
fi

if [ "${CONFIRMED_RESTORE}" -ne 1 ]; then
  echo "LỖI: Phải truyền tường minh --confirm-restore để xác nhận dừng dịch vụ và ghi đè cơ sở dữ liệu." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
COMPOSE_FILE="${REPO_ROOT}/infra/vps/docker-compose.prod.yml"

# shellcheck source=scripts/vps/_lib.sh
. "${SCRIPT_DIR}/_lib.sh"

if [ ! -f "${ENV_FILE}" ]; then
  echo "LỖI: Không tìm thấy ${ENV_FILE}." >&2
  exit 1
fi

if [ "${EXPLICIT_TOMBSTONES}" -eq 0 ]; then
  ENV_TOMBSTONE_PATH="$(read_env_var "TOMBSTONE_LEDGER_PATH" "${ENV_FILE}" || true)"
  if [ -n "${ENV_TOMBSTONE_PATH}" ]; then
    TOMBSTONE_LEDGER="${ENV_TOMBSTONE_PATH}"
  fi
fi

if [ ! -f "${TOMBSTONE_LEDGER}" ] && [ "${ALLOW_EMPTY_LEDGER}" -ne 1 ]; then
  echo "LỖI: Không tìm thấy Sổ cái Tombstone (${TOMBSTONE_LEDGER}). Để tránh khôi phục nhầm dữ liệu trẻ đã xóa (VNL-PDP-05), hãy cung cấp --tombstones <path> hợp lệ hoặc xác nhận --allow-empty-tombstone-ledger." >&2
  exit 1
fi

POSTGRES_USER_VAL="$(read_env_var "POSTGRES_USER" "${ENV_FILE}")"
POSTGRES_DB_VAL="$(read_env_var "POSTGRES_DB" "${ENV_FILE}")"
SHARED_PROXY_NETWORK_VAL="${SHARED_PROXY_NETWORK:-$(read_env_var "SHARED_PROXY_NETWORK" "${ENV_FILE}")}"
POSTGRES_USER_VAL="${POSTGRES_USER_VAL:-speakup}"
POSTGRES_DB_VAL="${POSTGRES_DB_VAL:-speakup}"
if [[ ! "${POSTGRES_USER_VAL}" =~ ^[a-zA-Z_][a-zA-Z0-9_]{0,40}$ ]] || [[ ! "${POSTGRES_DB_VAL}" =~ ^[a-zA-Z_][a-zA-Z0-9_]{0,40}$ ]]; then
  echo "LỖI: Tên POSTGRES_USER hoặc POSTGRES_DB không hợp lệ." >&2
  exit 1
fi
STAGING_DB="${POSTGRES_DB_VAL}_restore_staging"

COMPOSE_CMD=(docker compose -p speakup -f "${COMPOSE_FILE}")
if [ -n "${SHARED_PROXY_NETWORK_VAL}" ]; then
  COMPOSE_CMD+=(-f "${REPO_ROOT}/infra/vps/docker-compose.shared-proxy.yml")
fi
COMPOSE_CMD+=(--env-file "${ENV_FILE}")

echo "=== [1/6] Tạm dừng api và worker để cô lập hoàn toàn lưu lượng trong lúc khôi phục (confirmed=${CONFIRMED_RESTORE}) ==="
"${COMPOSE_CMD[@]}" stop api worker

echo "=== [2/6] Nạp bản sao lưu vào cơ sở dữ liệu cô lập '${STAGING_DB}' (ON_ERROR_STOP=1) ==="
"${COMPOSE_CMD[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER_VAL}" -d postgres \
  -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${STAGING_DB}' AND pid <> pg_backend_pid();" \
  -c "DROP DATABASE IF EXISTS \"${STAGING_DB}\";" \
  -c "CREATE DATABASE \"${STAGING_DB}\";"

gunzip -c "${BACKUP_ARCHIVE}" | "${COMPOSE_CMD[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER_VAL}" -d "${STAGING_DB}" >/dev/null

echo "=== [3/6] Đối chiếu Sổ cái Tombstone (${TOMBSTONE_LEDGER}) & chạy Retention/Cleanup trên '${STAGING_DB}' ==="
{
  if [ -f "${TOMBSTONE_LEDGER}" ]; then
    cat "${TOMBSTONE_LEDGER}"
  fi
} | STAGING_DB_NAME="${STAGING_DB}" "${COMPOSE_CMD[@]}" run --rm -T --no-deps \
  -e STAGING_DB_NAME \
  api npx tsx --tsconfig apps/api/tsconfig.json -e '
import { readFileSync } from "node:fs";
import { Prisma, PrismaClient } from "@prisma/client";
import { Platform, reconcileTombstoneLedgerEntries } from "./apps/api/src/platform.js";

const ledgerStdin = readFileSync(0, "utf8");
const baseUrl = new URL(process.env.DATABASE_URL!);
baseUrl.pathname = "/" + process.env.STAGING_DB_NAME!;
process.env.DATABASE_URL = baseUrl.toString();

const prisma = new PrismaClient();
await prisma.$connect();
try {
  await reconcileTombstoneLedgerEntries(prisma, ledgerStdin);
} finally {
  await prisma.$disconnect();
}

const platform = new Platform();
await platform.init();
try {
  for (let pass = 0; pass < 50; pass += 1) {
    const retention = await platform.runRetention(new Date());
    await platform.dispatch(new Date());
    const pendingCleanup = await platform.db.cleanupTask.count({ where: { completedAt: null } });
    if (retention.scrubbedAttempts === 0 && pendingCleanup === 0) {
      break;
    }
  }
  const zombieLeaks = await platform.db.practiceAttempt.count({
    where: {
      child: { OR: [{ consentActive: false }, { deletedAt: { not: null } }] },
      OR: [{ objectKey: { not: null } }, { NOT: { speech: { equals: Prisma.DbNull } } }, { NOT: { evaluation: { equals: Prisma.DbNull } } }],
    },
  });
  const remainingCleanup = await platform.db.cleanupTask.count({ where: { completedAt: null } });
  if (zombieLeaks > 0 || remainingCleanup > 0) {
    throw new Error("TOMBSTONE_RECONCILIATION_INCOMPLETE: leaks=" + zombieLeaks + ", pendingCleanup=" + remainingCleanup);
  }
} finally {
  await platform.close();
}
'

echo "=== [4/6] Hoán đổi nguyên tử '${STAGING_DB}' sang '${POSTGRES_DB_VAL}' ==="
OLD_DB="${POSTGRES_DB_VAL}_pre_restore_old"
"${COMPOSE_CMD[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER_VAL}" -d postgres \
  -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('${POSTGRES_DB_VAL}', '${STAGING_DB}', '${OLD_DB}') AND pid <> pg_backend_pid();" \
  -c "DROP DATABASE IF EXISTS \"${OLD_DB}\";" \
  -c "ALTER DATABASE \"${POSTGRES_DB_VAL}\" RENAME TO \"${OLD_DB}\";" \
  -c "ALTER DATABASE \"${STAGING_DB}\" RENAME TO \"${POSTGRES_DB_VAL}\";" \
  -c "DROP DATABASE IF EXISTS \"${OLD_DB}\";"

echo "=== [5/6] Khởi động lại api và worker sau khi đã dọn sạch dữ liệu thu hồi ==="
"${COMPOSE_CMD[@]}" start api worker

echo "=== [6/6] Kiểm tra sức khỏe hệ thống ==="
bash "${SCRIPT_DIR}/healthcheck.sh"
echo "=== RESTORE & TOMBSTONE RECONCILIATION PASS ==="
