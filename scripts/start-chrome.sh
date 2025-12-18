#!/usr/bin/env bash
set -euo pipefail

# Starts Chrome with remote debugging enabled.
# This must be run before starting the MCP server.
#
# Env:
# - CHROME_PORT (default 9222)
# - CHROME_USER_DATA_DIR (default: your existing Chrome profile)
# - CHROME_BIN (optional explicit Chrome binary path)

CHROME_PORT="${CHROME_PORT:-9222}"

# Default to the user's existing Chrome profile (preserves logged-in sessions)
if [[ "$(uname -s)" == "Darwin" ]]; then
  DEFAULT_USER_DATA_DIR="$HOME/Library/Application Support/Google/Chrome"
else
  DEFAULT_USER_DATA_DIR="$HOME/.config/google-chrome"
fi
CHROME_USER_DATA_DIR="${CHROME_USER_DATA_DIR:-$DEFAULT_USER_DATA_DIR}"

chrome_up() {
  curl -sS --max-time 1 "http://127.0.0.1:${CHROME_PORT}/json/version" >/dev/null 2>&1
}

if chrome_up; then
  echo "Chrome remote debugging already available at http://127.0.0.1:${CHROME_PORT}" >&2
  echo "Ready for MCP server connection." >&2
  exit 0
fi

echo "Starting Chrome with remote debugging on port ${CHROME_PORT}..." >&2
echo "Using profile: ${CHROME_USER_DATA_DIR}" >&2

if [[ "$(uname -s)" == "Darwin" ]]; then
  bin="${CHROME_BIN:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
  if [[ ! -x "$bin" ]]; then
    echo "Chrome binary not found: $bin" >&2
    echo "Set CHROME_BIN to your Chrome executable path." >&2
    exit 1
  fi

  # Use exec to replace this shell with Chrome (keeps it in foreground)
  exec "$bin" \
    --remote-debugging-port="${CHROME_PORT}" \
    --user-data-dir="${CHROME_USER_DATA_DIR}" \
    --no-first-run \
    --no-default-browser-check
else
  # Linux
  bin="${CHROME_BIN:-google-chrome}"
  command -v "$bin" >/dev/null 2>&1 || bin="chromium"

  exec "$bin" \
    --remote-debugging-port="${CHROME_PORT}" \
    --user-data-dir="${CHROME_USER_DATA_DIR}" \
    --no-first-run \
    --no-default-browser-check
fi
