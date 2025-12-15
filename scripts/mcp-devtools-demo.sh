#!/usr/bin/env bash
set -euo pipefail

# Requires Chrome running with remote debugging:
#   --remote-debugging-port=9222
#
# Optional:
#   DEMO_URL=https://example.com CHROME_URL=http://127.0.0.1:9222 bash scripts/mcp-devtools-demo.sh

DEMO_URL="${DEMO_URL:-https://example.com}"

send() {
  local json="$1"
  local len
  len="$(printf %s "$json" | wc -c | tr -d ' ')"
  printf "Content-Length: %s\r\n\r\n%s" "$len" "$json"
}

{
  send '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"devtools-demo","version":"0.0.0"}}}'
  send '{"jsonrpc":"2.0","method":"notifications/initialized","params":{}}'
  send '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"session.attachChrome","arguments":{"mode":"autoConnect","target":"newTab","url":"about:blank"}}}'
  send "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"browser.goto\",\"arguments\":{\"strategy\":\"devtools\",\"url\":\"${DEMO_URL}\"}}}"
  send '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"browser.snapshot","arguments":{"strategy":"devtools"}}}'
  send '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"audit.export","arguments":{}}}'
} | bun run src/server.ts

