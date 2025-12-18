#!/usr/bin/env bash
set -euo pipefail

# Starts Chrome in remote debugging mode (if not already running), then starts the MCP server.
#
# Env:
# - CHROME_URL (default http://127.0.0.1:9222)
# - CHROME_USER_DATA_DIR (default ./.chrome-profile)
# - CHROME_BIN (optional explicit Chrome binary path)
# - START_CHROME (default 1; set 0 to skip auto-launch)
# - START_CHROME_ONLY (default 0; set 1 to only start Chrome and exit)
# - CHROME_LAUNCH_MODE (macOS: open|direct; default open)
# - CHROME_CLEAN_SINGLETON (default 1; remove Singleton* from CHROME_USER_DATA_DIR before launch)
# - CHROME_PORT_AUTO (default 1; if requested port is busy, pick the next free port)

CHROME_URL="${CHROME_URL:-http://127.0.0.1:9222}"
START_CHROME="${START_CHROME:-1}"
START_CHROME_ONLY="${START_CHROME_ONLY:-0}"
CHROME_LAUNCH_MODE="${CHROME_LAUNCH_MODE:-open}"
CHROME_CLEAN_SINGLETON="${CHROME_CLEAN_SINGLETON:-1}"
CHROME_PORT_AUTO="${CHROME_PORT_AUTO:-1}"
export CHROME_URL

host="$(python3 - <<'PY'
import os, urllib.parse
u=urllib.parse.urlparse(os.environ["CHROME_URL"])
print(u.hostname or "")
PY
)"

port="$(python3 - <<'PY'
import os, urllib.parse
u=urllib.parse.urlparse(os.environ["CHROME_URL"])
print(u.port or 9222)
PY
)"

if [[ "$host" != "127.0.0.1" && "$host" != "localhost" ]]; then
  echo "Refusing to launch Chrome: CHROME_URL must be localhost/127.0.0.1 (got: $CHROME_URL)" >&2
  exit 1
fi

chrome_up() {
  curl -sS --max-time 1 "http://127.0.0.1:${port}/json/version" >/dev/null 2>&1
}

looks_like_chrome_debug() {
  local p="$1"
  curl -sS --max-time 0.5 "http://127.0.0.1:${p}/json/version" 2>/dev/null \
    | python3 - <<'PY' 2>/dev/null
import json, sys
try:
  data=json.load(sys.stdin)
  b=str(data.get("Browser",""))
  sys.exit(0 if (b.startswith("Chrome/") or b.startswith("Chromium/")) else 1)
except Exception:
  sys.exit(1)
PY
}

find_existing_chrome_port() {
  local start="$1"
  local end="$2"
  for p in $(seq "$start" "$end"); do
    if looks_like_chrome_debug "$p"; then
      echo "$p"
      return 0
    fi
  done
  return 1
}

port_free() {
  python3 - "$1" <<'PY' >/dev/null 2>&1
import socket, sys
port=int(sys.argv[1])
s=socket.socket(socket.AF_INET, socket.SOCK_STREAM)
s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
try:
  s.bind(("127.0.0.1", port))
finally:
  s.close()
PY
}

pick_free_port() {
  local start="$1"
  for p in $(seq "$start" $((start+50))); do
    if port_free "$p"; then
      echo "$p"
      return 0
    fi
  done
  return 1
}

if chrome_up; then
  echo "Chrome remote debugging already available at ${CHROME_URL}" >&2
else
  existing="$(find_existing_chrome_port 9222 9272 || true)"
  if [[ -n "${existing}" ]]; then
    port="${existing}"
    CHROME_URL="http://127.0.0.1:${port}"
    export CHROME_URL
    echo "Found existing Chrome remote debugging at ${CHROME_URL}" >&2
  fi

  if chrome_up; then
    if [[ "${START_CHROME_ONLY}" == "1" ]]; then
      echo "Chrome remote debugging is up at ${CHROME_URL}" >&2
      exit 0
    fi
    exec bun run src/server.ts
  fi

  if ! port_free "${port}"; then
    if [[ "${CHROME_PORT_AUTO}" == "1" ]]; then
      new_port="$(pick_free_port "${port}" || true)"
      if [[ -n "${new_port}" ]]; then
        echo "Requested port ${port} is busy; using ${new_port} instead." >&2
        port="${new_port}"
        CHROME_URL="http://127.0.0.1:${port}"
        export CHROME_URL
      else
        echo "Requested port ${port} is busy and no free port found." >&2
        exit 1
      fi
    else
      echo "Requested port ${port} is busy. Set CHROME_PORT_AUTO=1 or choose a different CHROME_URL." >&2
      exit 1
    fi
  fi

  if [[ "$START_CHROME" == "0" ]]; then
    echo "Chrome remote debugging not available at ${CHROME_URL} and START_CHROME=0; start Chrome manually." >&2
    exit 1
  fi

  user_data_dir="${CHROME_USER_DATA_DIR:-$PWD/.chrome-profile}"
  mkdir -p "$user_data_dir"
  log_file="${CHROME_LAUNCH_LOG:-$PWD/chrome-launch.log}"
  chrome_pid=""

  if [[ "${CHROME_CLEAN_SINGLETON}" == "1" ]]; then
    rm -f \
      "${user_data_dir}/SingletonLock" \
      "${user_data_dir}/SingletonSocket" \
      "${user_data_dir}/SingletonCookie" \
      >/dev/null 2>&1 || true
  fi

  echo "Launching Chrome with remote debugging on ${CHROME_URL}" >&2
  echo "Using user data dir: ${user_data_dir}" >&2
  echo "Chrome launch log: ${log_file}" >&2

  # macOS
  if [[ "$(uname -s)" == "Darwin" ]]; then
    if [[ "${CHROME_LAUNCH_MODE}" == "direct" ]]; then
      bin="${CHROME_BIN:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
      if [[ ! -x "$bin" ]]; then
        echo "Chrome binary not found/executable: $bin (set CHROME_BIN or use CHROME_LAUNCH_MODE=open)" >&2
        exit 1
      fi
      "$bin" \
          --remote-debugging-address=127.0.0.1 \
          --remote-debugging-port="${port}" \
          --user-data-dir="${user_data_dir}" \
          --no-first-run \
          --no-default-browser-check \
          --disable-crash-reporter \
          --enable-logging \
          --v=1 \
          >"${log_file}" 2>&1 &
      chrome_pid=$!
    else
      # Prefer `open -na` on macOS: it can start a new app instance even if Chrome is already running.
      : > "${log_file}" || true
      open -na "Google Chrome" --args \
          --remote-debugging-address=127.0.0.1 \
          --remote-debugging-port="${port}" \
          --user-data-dir="${user_data_dir}" \
          --no-first-run \
          --no-default-browser-check \
          --disable-crash-reporter \
          --enable-logging \
          --v=1 \
          >"${log_file}" 2>&1 &
      # `open` exits quickly; we can only wait on the port.
    fi
  else
    # Linux (best-effort)
    bin="${CHROME_BIN:-google-chrome}"
    command -v "$bin" >/dev/null 2>&1 || bin="chromium"
    "$bin" \
      --remote-debugging-address=127.0.0.1 \
      --remote-debugging-port="${port}" \
      --user-data-dir="${user_data_dir}" \
      --no-first-run \
      --no-default-browser-check \
      --enable-logging \
      --v=1 \
      >"${log_file}" 2>&1 &
    chrome_pid=$!
  fi

  # Wait for Chrome to come up
  for _ in {1..240}; do
    if chrome_up; then
      break
    fi
    if [[ -n "${chrome_pid}" ]]; then
      if ! kill -0 "${chrome_pid}" >/dev/null 2>&1; then
        echo "Chrome process exited early (pid ${chrome_pid})." >&2
        if [[ -f "${log_file}" ]]; then
          echo "--- chrome-launch.log (tail) ---" >&2
          tail -n 60 "${log_file}" >&2 || true
          echo "--------------------------------" >&2
        fi
        exit 1
      fi
    fi
    sleep 0.25
  done

  if ! chrome_up; then
    echo "Chrome did not start remote debugging at ${CHROME_URL}." >&2
    if [[ -f "${log_file}" ]]; then
      echo "--- chrome-launch.log (tail) ---" >&2
      tail -n 60 "${log_file}" >&2 || true
      echo "--------------------------------" >&2
    fi
    if [[ -f "${log_file}" ]] && rg -q "Opening in existing browser session" "${log_file}" 2>/dev/null; then
      echo "It looks like Chrome is already running; macOS will ignore the remote-debugging flags in that case." >&2
      echo "Quit Chrome completely (Cmd+Q), then rerun. If you want to keep your main session, set CHROME_USER_DATA_DIR to a separate directory." >&2
    fi
    echo "Try starting Chrome manually with: --remote-debugging-port=${port}" >&2
    exit 1
  fi
fi

if [[ "${START_CHROME_ONLY}" == "1" ]]; then
  echo "Chrome remote debugging is up at ${CHROME_URL}" >&2
  exit 0
fi

exec bun run src/server.ts
