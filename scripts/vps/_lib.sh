#!/usr/bin/env bash
# SpeakUp Kids - Shared shell helpers for VPS scripts (v1.1.0 / ADR 0014)
# Pure LF (\n) line endings required. Never echo secret values to stdout/stderr.

read_env_var() {
  local key="$1"
  local env_file="$2"
  if [ -z "${key}" ] || [ ! -f "${env_file}" ]; then
    return 0
  fi
  local raw=""
  raw="$(grep -E "^${key}=" "${env_file}" | head -n 1 | cut -d= -f2- || true)"
  raw="${raw%$'\r'}"
  local len="${#raw}"
  if [ "${len}" -ge 2 ]; then
    local first="${raw:0:1}"
    local last="${raw: -1}"
    if { [ "${first}" = '"' ] && [ "${last}" = '"' ]; } || { [ "${first}" = "'" ] && [ "${last}" = "'" ]; }; then
      raw="${raw:1:$((len - 2))}"
    else
      raw="${raw%% #*}"
      raw="${raw%"${raw##*[![:space:]]}"}"
    fi
  fi
  printf '%s' "${raw}"
}

resolve_web_health_url() {
  local env_file="${1:-}"
  local shared_net="${SHARED_PROXY_NETWORK:-}"
  if [ -z "${shared_net}" ] && [ -n "${env_file}" ] && [ -f "${env_file}" ]; then
    shared_net="$(read_env_var "SHARED_PROXY_NETWORK" "${env_file}")"
  fi

  local web_port="${WEB_LOOPBACK_PORT:-}"
  if [ -z "${web_port}" ] && [ -n "${env_file}" ] && [ -f "${env_file}" ]; then
    web_port="$(read_env_var "WEB_LOOPBACK_PORT" "${env_file}")"
  fi

  if [ -z "${web_port}" ]; then
    if [ -n "${shared_net}" ]; then
      web_port="3100"
    else
      web_port="3000"
    fi
  fi

  printf 'http://127.0.0.1:%s/' "${web_port}"
}

is_truthy_flag() {
  local val="${1:-}"
  case "${val,,}" in
    1|true|yes|on)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

is_falsy_flag() {
  local val="${1:-}"
  case "${val,,}" in
    0|false|no|off)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

is_foreign_port80_bound() {
  if command -v docker >/dev/null 2>&1; then
    if docker ps --filter "label=com.docker.compose.project=speakup" --filter "label=com.docker.compose.service=caddy" --format '{{.Ports}}' 2>/dev/null | grep -Eq '(:|\])80->80/tcp'; then
      return 1
    fi
  fi
  if command -v ss >/dev/null 2>&1; then
    if ss -ltnH '( sport = :80 )' 2>/dev/null | grep -q .; then
      return 0
    fi
    if ss -ltn 2>/dev/null | grep -Eq '[:.]80[[:space:]]'; then
      return 0
    fi
  fi
  return 1
}

should_enable_https_only_mode() {
  local env_file="${1:-}"
  local shared_net="${SHARED_PROXY_NETWORK:-}"
  if [ -z "${shared_net}" ] && [ -n "${env_file}" ] && [ -f "${env_file}" ]; then
    shared_net="$(read_env_var "SHARED_PROXY_NETWORK" "${env_file}")"
  fi
  if [ -n "${shared_net}" ]; then
    return 1
  fi

  local https_only="${HTTPS_ONLY_MODE:-}"
  if [ -z "${https_only}" ] && [ -n "${env_file}" ] && [ -f "${env_file}" ]; then
    https_only="$(read_env_var "HTTPS_ONLY_MODE" "${env_file}")"
  fi

  if is_falsy_flag "${https_only}"; then
    return 1
  fi
  if is_truthy_flag "${https_only}"; then
    return 0
  fi
  if is_foreign_port80_bound; then
    return 0
  fi
  return 1
}

should_enable_resource_limits_mode() {
  local env_file="${1:-}"
  local res_mode="${RESOURCE_LIMITS_MODE:-}"
  if [ -z "${res_mode}" ] && [ -n "${env_file}" ] && [ -f "${env_file}" ]; then
    res_mode="$(read_env_var "RESOURCE_LIMITS_MODE" "${env_file}")"
  fi
  if is_falsy_flag "${res_mode}"; then
    return 1
  fi
  return 0
}

build_speakup_compose_cmd() {
  local repo_root="$1"
  local env_file="$2"
  local include_profiles="${3:-1}"

  COMPOSE_CMD=(docker compose -p speakup -f "${repo_root}/infra/vps/docker-compose.prod.yml")

  local shared_net="${SHARED_PROXY_NETWORK:-}"
  if [ -z "${shared_net}" ] && [ -n "${env_file}" ] && [ -f "${env_file}" ]; then
    shared_net="$(read_env_var "SHARED_PROXY_NETWORK" "${env_file}")"
  fi

  if [ -n "${shared_net}" ]; then
    COMPOSE_CMD+=(-f "${repo_root}/infra/vps/docker-compose.shared-proxy.yml")
  elif should_enable_https_only_mode "${env_file}"; then
    COMPOSE_CMD+=(-f "${repo_root}/infra/vps/docker-compose.https-only.yml")
  fi

  if should_enable_resource_limits_mode "${env_file}"; then
    COMPOSE_CMD+=(-f "${repo_root}/infra/vps/docker-compose.resources.yml")
  fi

  COMPOSE_CMD+=(--env-file "${env_file}")

  if [ "${include_profiles}" = "1" ]; then
    local ai_val="${AI_FEATURES_ENABLED:-}"
    if [ -z "${ai_val}" ] && [ -n "${env_file}" ] && [ -f "${env_file}" ]; then
      ai_val="$(read_env_var "AI_FEATURES_ENABLED" "${env_file}")"
    fi
    if is_truthy_flag "${ai_val}"; then
      COMPOSE_CMD+=(--profile ai)
    fi
  fi
}

is_container_loopback_unexposed() {
  local container_name="$1"
  local internal_port="$2"
  local env_file="${3:-}"
  if should_enable_https_only_mode "${env_file}"; then
    return 0
  fi
  if command -v docker >/dev/null 2>&1; then
    local mapped=""
    mapped="$(docker port "${container_name}" "${internal_port}/tcp" 2>/dev/null || true)"
    if [ -z "${mapped}" ]; then
      return 0
    fi
  fi
  return 1
}

probe_speech_ready_json() {
  local env_file="${1:-}"
  if is_container_loopback_unexposed "speakup-speech-1" "8001" "${env_file}"; then
    docker exec speakup-speech-1 python -B -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8001/ready', timeout=5).read().decode('utf-8'))" 2>/dev/null
  else
    curl -fsS --max-time 5 http://127.0.0.1:8001/ready 2>/dev/null
  fi
}

probe_api_endpoint() {
  local path="$1"
  local env_file="${2:-}"
  if is_container_loopback_unexposed "speakup-api-1" "4000" "${env_file}"; then
    docker exec speakup-api-1 curl -fsS --max-time 5 "http://127.0.0.1:4000${path}" 2>/dev/null
  else
    curl -fsS --max-time 5 "http://127.0.0.1:4000${path}" 2>/dev/null
  fi
}

probe_web_root() {
  local env_file="${1:-}"
  if is_container_loopback_unexposed "speakup-web-1" "3000" "${env_file}"; then
    docker exec speakup-web-1 curl -fsS --max-time 5 http://127.0.0.1:3000/ >/dev/null 2>&1
  else
    local web_url
    web_url="$(resolve_web_health_url "${env_file}")"
    curl -fsS --max-time 5 "${web_url}" >/dev/null 2>&1
  fi
}
