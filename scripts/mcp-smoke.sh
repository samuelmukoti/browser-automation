#!/usr/bin/env bash
set -euo pipefail

send() {
  local json="$1"
  local len
  len="$(printf %s "$json" | wc -c | tr -d ' ')"
  printf "Content-Length: %s\r\n\r\n%s" "$len" "$json"
}

{
  send '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke","version":"0.0.0"}}}'
  send '{"jsonrpc":"2.0","method":"notifications/initialized","params":{}}'
  send '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
  send '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"facebook.post.draft","arguments":{"text":"hello from smoke"}}}'
  send '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"audit.export","arguments":{}}}'
} | bun run src/server.ts
