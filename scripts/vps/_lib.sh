#!/usr/bin/env bash
# SpeakUp Kids - Shared shell helpers for VPS scripts (ADR 0014)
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
