#!/usr/bin/env bash
set -euo pipefail

# Runs a Google search via the MCP server (DevTools strategy) and extracts the first 5 organic result titles + URLs.
#
# Usage:
#   QUERY="Healthy Smoothies" bash scripts/mcp-google-search.sh
#
# Notes:
# - Requires Chrome remote debugging reachable at CHROME_URL (default http://127.0.0.1:9222).
# - `bun run start` will auto-launch Chrome unless START_CHROME=0.

QUERY="${QUERY:-Healthy Smoothies}"
export QUERY

# Favor deterministic local launch for this demo.
export CHROME_LAUNCH_MODE="${CHROME_LAUNCH_MODE:-direct}"
export CHROME_PORT_AUTO="${CHROME_PORT_AUTO:-1}"
export CHROME_USER_DATA_DIR="${CHROME_USER_DATA_DIR:-$PWD/.chrome-profile-google}"
ENCODED_QUERY="$(python3 - <<'PY'
import os, urllib.parse
print(urllib.parse.quote_plus(os.environ["QUERY"]))
PY
)"

send() {
  local json="$1"
  local len
  len="$(printf %s "$json" | wc -c | tr -d ' ')"
  printf "Content-Length: %s\r\n\r\n%s" "$len" "$json"
}

SEARCH_URL="https://www.google.com/search?q=${ENCODED_QUERY}"

{
  send '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"google-search-demo","version":"0.0.0"}}}'
  send '{"jsonrpc":"2.0","method":"notifications/initialized","params":{}}'
  send '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"session.attachChrome","arguments":{"mode":"autoConnect","target":"newTab","url":"about:blank"}}}'
  send "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"browser.goto\",\"arguments\":{\"strategy\":\"devtools\",\"url\":\"${SEARCH_URL}\"}}}"
  # Best-effort click consent buttons if present (ignore failures).
  send '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"browser.act","arguments":{"strategy":"devtools","steps":[{"type":"click","selector":"#L2AGLb","timeoutMs":1500},{"type":"click","selector":"#W0wltc","timeoutMs":1500},{"type":"waitForSelector","selector":"#search a h3","timeoutMs":15000}]}}}'
  # Extract top 5 result titles + URLs.
  send "{\"jsonrpc\":\"2.0\",\"id\":5,\"method\":\"tools/call\",\"params\":{\"name\":\"browser.extract\",\"arguments\":{\"strategy\":\"devtools\",\"format\":\"json\",\"query\":\"js:(() => Array.from(document.querySelectorAll('#search a h3')).slice(0,5).map(h3 => ({ title: h3.innerText, url: h3.closest('a')?.href })))()\"}}}"
} | bun run start
