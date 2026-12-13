#!/usr/bin/env bash
set -euo pipefail

# SpeakUp Kids - VPS Healthcheck Script (ADR 0014)
# Kiểm tra trạng thái container thuộc project 'speakup', endpoint nội bộ và HTTPS công khai.

SPEAKUP_DIR="${SPEAKUP_DIR:-/opt/speakup}"
ENV_FILE="${SPEAKUP_DIR}/.env"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
COMPOSE_FILE="${REPO_ROOT}/infra/vps/docker-compose.prod.yml"

# shellcheck source=scripts/vps/_lib.sh
. "${SCRIPT_DIR}/_lib.sh"

if [ ! -f "${ENV_FILE}" ]; then
  echo "LỖI: Không tìm thấy ${ENV_FILE}." >&2
  exit 1
fi

DEMO_DOMAIN_VAL="$(read_env_var "DEMO_DOMAIN" "${ENV_FILE}")"
PUBLIC_HTTPS_PORT_VAL="$(read_env_var "PUBLIC_HTTPS_PORT" "${ENV_FILE}")"
PUBLIC_HTTPS_PORT_VAL="${PUBLIC_HTTPS_PORT_VAL:-443}"
SHARED_PROXY_NETWORK_VAL="${SHARED_PROXY_NETWORK:-$(read_env_var "SHARED_PROXY_NETWORK" "${ENV_FILE}")}"
SPEECH_MODEL_VAL="${SPEECH_MODEL:-$(read_env_var "SPEECH_MODEL" "${ENV_FILE}")}"
SPEECH_MODEL_VAL="${SPEECH_MODEL_VAL:-phowhisper-tiny}"
LOCAL_WEB_URL="$(resolve_web_health_url "${ENV_FILE}")"

COMPOSE_ARGS=(-p speakup -f "${COMPOSE_FILE}")
if [ -n "${SHARED_PROXY_NETWORK_VAL}" ]; then
  COMPOSE_ARGS+=(-f "${REPO_ROOT}/infra/vps/docker-compose.shared-proxy.yml")
fi

echo "=== [1/5] Trạng thái các container thuộc project 'speakup' ==="
docker compose "${COMPOSE_ARGS[@]}" --env-file "${ENV_FILE}" ps -a

CONTAINER_ROWS="$(docker ps -a --filter "label=com.docker.compose.project=speakup" --format '{{.ID}}|{{.Names}}|{{.Label "com.docker.compose.service"}}|{{.Status}}')"
if [ -z "${CONTAINER_ROWS}" ]; then
  echo "LỖI: Không tìm thấy container nào thuộc project 'speakup'." >&2
  exit 1
fi

while IFS='|' read -r cid cname cservice cstatus; do
  [ -z "${cid}" ] && continue
  INSPECT_STATE="$(docker inspect -f '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}|{{.State.ExitCode}}' "${cid}")"
  IFS='|' read -r state_status health_status exit_code <<< "${INSPECT_STATE}"

  if [ "${cservice}" = "migrate" ]; then
    if [ "${state_status}" != "exited" ] || [ "${exit_code}" != "0" ]; then
      echo "LỖI: Container one-shot '${cname}' (${cservice}) không hoàn tất sạch: status='${cstatus}', state='${state_status}', exitCode=${exit_code}." >&2
      exit 1
    fi
    continue
  fi

  if [ "${health_status}" = "unhealthy" ] || echo "${cstatus}" | grep -qi "unhealthy"; then
    echo "LỖI: Container '${cname}' (${cservice}) đang ở trạng thái unhealthy (${cstatus})." >&2
    exit 1
  fi

  if [ "${state_status}" != "running" ]; then
    echo "LỖI: Container '${cname}' (${cservice}) không ở trạng thái running: status='${cstatus}', state='${state_status}', exitCode=${exit_code}." >&2
    exit 1
  fi
done <<< "${CONTAINER_ROWS}"

echo "=== [2/5] Kiểm tra dịch vụ nhận dạng giọng nói nội bộ (http://127.0.0.1:8001/ready, model kỳ vọng: ${SPEECH_MODEL_VAL}) ==="
SPEECH_READY=""
SPEECH_OK=0
for _ in $(seq 1 15); do
  if SPEECH_READY="$(curl -fsS --max-time 5 http://127.0.0.1:8001/ready 2>/dev/null)" \
    && echo "${SPEECH_READY}" | grep -Eq '"ready"[[:space:]]*:[[:space:]]*true|"status"[[:space:]]*:[[:space:]]*"ready"' \
    && echo "${SPEECH_READY}" | tr -d '[:space:]' | grep -Fq "\"model\":\"${SPEECH_MODEL_VAL}\""; then
    SPEECH_OK=1
    break
  fi
  sleep 2
done
if [ "${SPEECH_OK}" -ne 1 ]; then
  echo "LỖI: Dịch vụ speech (http://127.0.0.1:8001/ready) chưa sẵn sàng sau 30 giây. Phản hồi cuối: ${SPEECH_READY:-<không phản hồi>}" >&2
  exit 1
fi
echo "Phản hồi speech /ready: ${SPEECH_READY}"

echo "=== [3/5] Kiểm tra API nội bộ (http://127.0.0.1:4000/v1/health) ==="
LOCAL_HEALTH=""
LOCAL_API_OK=0
for _ in $(seq 1 12); do
  if LOCAL_HEALTH="$(curl -fsS --max-time 5 http://127.0.0.1:4000/v1/health 2>/dev/null)" \
    && echo "${LOCAL_HEALTH}" | grep -q '"status":"ok"'; then
    LOCAL_API_OK=1
    break
  fi
  sleep 3
done
if [ "${LOCAL_API_OK}" -ne 1 ]; then
  echo "LỖI: API nội bộ (http://127.0.0.1:4000/v1/health) chưa sẵn sàng sau 36 giây. Phản hồi cuối: ${LOCAL_HEALTH:-<không phản hồi>}" >&2
  exit 1
fi
echo "Phản hồi nội bộ: ${LOCAL_HEALTH}"

VOICE_LAB_READY=""
VOICE_LAB_OK=0
for _ in $(seq 1 8); do
  if VOICE_LAB_READY="$(curl -fsS --max-time 5 http://127.0.0.1:4000/voice-lab/ready 2>/dev/null)" \
    && echo "${VOICE_LAB_READY}" | grep -Eq '"ready"[[:space:]]*:[[:space:]]*true'; then
    VOICE_LAB_OK=1
    break
  fi
  sleep 2
done
if [ "${VOICE_LAB_OK}" -ne 1 ]; then
  echo "LỖI: Endpoint phòng thử giọng nội bộ (http://127.0.0.1:4000/voice-lab/ready) chưa sẵn sàng. Phản hồi cuối: ${VOICE_LAB_READY:-<không phản hồi>}" >&2
  exit 1
fi
echo "Phản hồi /voice-lab/ready: ${VOICE_LAB_READY}"

echo "=== [4/5] Kiểm tra giao diện Web nội bộ (${LOCAL_WEB_URL}) ==="
WEB_OK=0
for _ in $(seq 1 12); do
  if curl -fsS --max-time 5 "${LOCAL_WEB_URL}" >/dev/null 2>&1; then
    WEB_OK=1
    break
  fi
  sleep 3
done
if [ "${WEB_OK}" -ne 1 ]; then
  echo "LỖI: Dịch vụ web nội bộ (${LOCAL_WEB_URL}) không phản hồi HTTP 200 sau 36 giây." >&2
  exit 1
fi
echo "Giao diện Web nội bộ (${LOCAL_WEB_URL}): OK"

if [ -n "${DEMO_DOMAIN_VAL}" ]; then
  PUBLIC_URL="https://${DEMO_DOMAIN_VAL}/v1/health"
  if [ "${PUBLIC_HTTPS_PORT_VAL}" != "443" ]; then
    PUBLIC_URL="https://${DEMO_DOMAIN_VAL}:${PUBLIC_HTTPS_PORT_VAL}/v1/health"
  fi
  echo "=== [5/5] Kiểm tra HTTPS công khai qua Caddy (${PUBLIC_URL}) ==="
  PUBLIC_HEALTH=""
  PUBLIC_OK=0
  for _ in $(seq 1 12); do
    if PUBLIC_HEALTH="$(curl -fsS --max-time 10 "${PUBLIC_URL}" 2>/dev/null)" \
      && echo "${PUBLIC_HEALTH}" | grep -q '"status":"ok"'; then
      PUBLIC_OK=1
      break
    fi
    sleep 3
  done
  if [ "${PUBLIC_OK}" -ne 1 ]; then
    echo "LỖI: Endpoint HTTPS công khai (${PUBLIC_URL}) chưa phản hồi hợp lệ sau 36 giây. Phản hồi cuối: ${PUBLIC_HEALTH:-<không phản hồi>}" >&2
    exit 1
  fi
  echo "Phản hồi HTTPS: ${PUBLIC_HEALTH}"
else
  echo "CẢNH BÁO: DEMO_DOMAIN chưa được cấu hình trong ${ENV_FILE}, bỏ qua kiểm tra HTTPS công khai."
fi

echo "=== HEALTHCHECK PASS ==="
