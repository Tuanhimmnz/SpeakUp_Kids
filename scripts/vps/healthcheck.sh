#!/usr/bin/env bash
set -euo pipefail

# SpeakUp Kids - VPS Healthcheck Script (v1.1.0 / ADR 0014)
# Kiểm tra trạng thái container thuộc project 'speakup', endpoint nội bộ (hỗ trợ cả loopback lẫn https-only docker exec),
# trạng thái pronReady (wav2vec2-vi-north-pron-v2 ONNX) và HTTPS công khai https://${DEMO_DOMAIN}/v1/health.

SPEAKUP_DIR="${SPEAKUP_DIR:-/opt/speakup}"
ENV_FILE="${SPEAKUP_DIR}/.env"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

# shellcheck source=scripts/vps/_lib.sh
. "${SCRIPT_DIR}/_lib.sh"

if [ ! -f "${ENV_FILE}" ]; then
  echo "LỖI: Không tìm thấy ${ENV_FILE}." >&2
  exit 1
fi

DEMO_DOMAIN_VAL="$(read_env_var "DEMO_DOMAIN" "${ENV_FILE}")"
PUBLIC_HTTPS_PORT_VAL="$(read_env_var "PUBLIC_HTTPS_PORT" "${ENV_FILE}")"
PUBLIC_HTTPS_PORT_VAL="${PUBLIC_HTTPS_PORT_VAL:-443}"
SPEECH_MODEL_VAL="${SPEECH_MODEL:-$(read_env_var "SPEECH_MODEL" "${ENV_FILE}")}"
SPEECH_MODEL_VAL="${SPEECH_MODEL_VAL:-phowhisper-tiny}"
SPEECH_FALLBACK_WHISPER_VAL="${SPEECH_FALLBACK_WHISPER:-$(read_env_var "SPEECH_FALLBACK_WHISPER" "${ENV_FILE}")}"
LOCAL_WEB_URL="$(resolve_web_health_url "${ENV_FILE}")"

build_speakup_compose_cmd "${REPO_ROOT}" "${ENV_FILE}" 1

echo "=== [1/5] Trạng thái các container thuộc project 'speakup' ==="
"${COMPOSE_CMD[@]}" ps -a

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

SPEECH_UNEXPOSED=0
if is_container_loopback_unexposed "speakup-speech-1" "8001" "${ENV_FILE}"; then
  SPEECH_UNEXPOSED=1
fi

echo "=== [2/5] Kiểm tra dịch vụ Speech & Pronunciation Scorer (model fallback: ${SPEECH_MODEL_VAL}, https-only exec=${SPEECH_UNEXPOSED}) ==="
SPEECH_READY=""
SPEECH_OK=0
for _ in $(seq 1 15); do
  if [ "${SPEECH_UNEXPOSED}" -eq 1 ]; then
    SPEECH_READY="$(docker exec speakup-speech-1 python -B -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8001/ready', timeout=5).read().decode('utf-8'))" 2>/dev/null || true)"
  else
    SPEECH_READY="$(curl -fsS --max-time 5 http://127.0.0.1:8001/ready 2>/dev/null || true)"
  fi

  if [ -n "${SPEECH_READY}" ] \
    && echo "${SPEECH_READY}" | grep -Eq '"ready"[[:space:]]*:[[:space:]]*true|"status"[[:space:]]*:[[:space:]]*"ready"' \
    && echo "${SPEECH_READY}" | tr -d '[:space:]' | grep -Fq "\"model\":\"${SPEECH_MODEL_VAL}\""; then
    SPEECH_OK=1
    break
  fi
  sleep 2
done
if [ "${SPEECH_OK}" -ne 1 ]; then
  echo "LỖI: Dịch vụ speech (/ready) chưa sẵn sàng sau 30 giây. Phản hồi cuối: ${SPEECH_READY:-<không phản hồi>}" >&2
  exit 1
fi
echo "Phản hồi speech /ready: ${SPEECH_READY}"

COMPACT_SPEECH_READY="$(echo "${SPEECH_READY}" | tr -d '[:space:]')"
if echo "${COMPACT_SPEECH_READY}" | grep -Fq '"pronReady":true'; then
  echo "Kiểm tra pronReady: true (wav2vec2-vi-north-pron-v2 ONNX sẵn sàng)."
elif echo "${COMPACT_SPEECH_READY}" | grep -Fq '"pronReady":false'; then
  if is_truthy_flag "${SPEECH_FALLBACK_WHISPER_VAL}"; then
    echo "CẢNH BÁO: pronReady=false nhưng SPEECH_FALLBACK_WHISPER=1 đang được bật tường minh."
  else
    echo "LỖI: Dịch vụ speech báo pronReady=false (thiếu bộ chấm ONNX wav2vec2-vi-north-pron-v2 trong /models/wav2vec2-vi-north-pron-v2)." >&2
    exit 1
  fi
else
  if docker exec speakup-speech-1 python -B -c "import os, pathlib; d = pathlib.Path(os.getenv('SPEECH_PRON_MODEL_DIR') or '/models/wav2vec2-vi-north-pron-v2'); ok = ((d / 'wav2vec2_phoneme_tone.int8.onnx').is_file() or (d / 'wav2vec2_phoneme_tone.onnx').is_file()) and (d / 'tone_classifier.onnx').is_file(); raise SystemExit(0 if ok else 1)" >/dev/null 2>&1; then
    echo "Kiểm tra pronReady (xác thực ONNX trong speakup-speech-1): true."
  elif is_truthy_flag "${SPEECH_FALLBACK_WHISPER_VAL}"; then
    echo "CẢNH BÁO: Chưa nạp ONNX wav2vec2-vi-north-pron-v2, đang dùng SPEECH_FALLBACK_WHISPER=1."
  else
    echo "LỖI: Không tìm thấy ONNX wav2vec2-vi-north-pron-v2 trong speakup-speech-1 (/models/wav2vec2-vi-north-pron-v2)." >&2
    exit 1
  fi
fi

API_UNEXPOSED=0
if is_container_loopback_unexposed "speakup-api-1" "4000" "${ENV_FILE}"; then
  API_UNEXPOSED=1
fi

echo "=== [3/5] Kiểm tra API nội bộ (/v1/health & /voice-lab/ready, https-only exec=${API_UNEXPOSED}) ==="
LOCAL_HEALTH=""
LOCAL_API_OK=0
for _ in $(seq 1 12); do
  if [ "${API_UNEXPOSED}" -eq 1 ]; then
    LOCAL_HEALTH="$(docker exec speakup-api-1 curl -fsS --max-time 5 http://127.0.0.1:4000/v1/health 2>/dev/null || true)"
  else
    LOCAL_HEALTH="$(curl -fsS --max-time 5 http://127.0.0.1:4000/v1/health 2>/dev/null || true)"
  fi
  if [ -n "${LOCAL_HEALTH}" ] && echo "${LOCAL_HEALTH}" | grep -q '"status":"ok"'; then
    LOCAL_API_OK=1
    break
  fi
  sleep 3
done
if [ "${LOCAL_API_OK}" -ne 1 ]; then
  echo "LỖI: API nội bộ (/v1/health) chưa sẵn sàng sau 36 giây. Phản hồi cuối: ${LOCAL_HEALTH:-<không phản hồi>}" >&2
  exit 1
fi
echo "Phản hồi API /v1/health: ${LOCAL_HEALTH}"

VOICE_LAB_READY=""
VOICE_LAB_OK=0
for _ in $(seq 1 8); do
  if [ "${API_UNEXPOSED}" -eq 1 ]; then
    VOICE_LAB_READY="$(docker exec speakup-api-1 curl -fsS --max-time 5 http://127.0.0.1:4000/voice-lab/ready 2>/dev/null || true)"
  else
    VOICE_LAB_READY="$(curl -fsS --max-time 5 http://127.0.0.1:4000/voice-lab/ready 2>/dev/null || true)"
  fi
  if [ -n "${VOICE_LAB_READY}" ] && echo "${VOICE_LAB_READY}" | grep -Eq '"ready"[[:space:]]*:[[:space:]]*true'; then
    VOICE_LAB_OK=1
    break
  fi
  sleep 2
done
if [ "${VOICE_LAB_OK}" -ne 1 ]; then
  echo "LỖI: Endpoint phòng thử giọng nội bộ (/voice-lab/ready) chưa sẵn sàng. Phản hồi cuối: ${VOICE_LAB_READY:-<không phản hồi>}" >&2
  exit 1
fi
echo "Phản hồi /voice-lab/ready: ${VOICE_LAB_READY}"

WEB_UNEXPOSED=0
if is_container_loopback_unexposed "speakup-web-1" "3000" "${ENV_FILE}"; then
  WEB_UNEXPOSED=1
fi

echo "=== [4/5] Kiểm tra giao diện Web nội bộ (https-only exec=${WEB_UNEXPOSED}, target=${LOCAL_WEB_URL}) ==="
WEB_OK=0
for _ in $(seq 1 12); do
  if [ "${WEB_UNEXPOSED}" -eq 1 ]; then
    if docker exec speakup-web-1 curl -fsS --max-time 5 http://127.0.0.1:3000/ >/dev/null 2>&1; then
      WEB_OK=1
      break
    fi
  else
    if curl -fsS --max-time 5 "${LOCAL_WEB_URL}" >/dev/null 2>&1; then
      WEB_OK=1
      break
    fi
  fi
  sleep 3
done
if [ "${WEB_OK}" -ne 1 ]; then
  echo "LỖI: Dịch vụ web nội bộ không phản hồi HTTP 200 sau 36 giây." >&2
  exit 1
fi
echo "Giao diện Web nội bộ: OK"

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
