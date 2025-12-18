# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Hybrid MCP-based browser automation system that enables AI assistants to operate a user's local Chrome (including logged-in sessions) with human-in-the-loop (HITL) handoffs and safety confirmations. Supports two automation paths:
- **Chrome DevTools Protocol (CDP)**: For live, logged-in browser sessions
- **Playwright**: For deterministic, repeatable automation

The server communicates via MCP (Model Context Protocol) over stdio.

## Quick Start

**1. Start Chrome with remote debugging** (required before using MCP):
```bash
# macOS - use your existing profile (keeps logged-in sessions)
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --remote-debugging-port=9222 \
  --user-data-dir="$HOME/Library/Application Support/Google/Chrome"

# Or use the helper script
bash scripts/start-chrome.sh
```

**2. Run MCP server** (in another terminal):
```bash
bun run start:server
```

## Commands

```bash
# Start Chrome with remote debugging (manual step)
bash scripts/start-chrome.sh

# Run MCP server (requires Chrome already running)
bun run start:server

# Development mode with watch
bun run dev

# Run tests (no browser required)
bun test

# Run a single test file
bun test test/safety.test.ts
```

## Architecture

```
src/
├── server.ts          # Entry point - creates MCP server and wires dependencies
├── config.ts          # Environment-based configuration (compliance mode, allowlists)
├── mcp/
│   ├── server.ts      # MCP server implementation (initialize, tools/list, tools/call)
│   └── jsonrpc.ts     # JSON-RPC message parsing (Content-Length framing + fallback)
├── tools/index.ts     # All MCP tool definitions and handlers
├── chrome/cdp.ts      # Chrome DevTools Protocol session (WebSocket-based)
├── playwright/session.ts  # Playwright session wrapper
├── hitl.ts            # Human-in-the-loop pause/resume state machine
├── safety.ts          # Safety confirmation tokens for sensitive actions
└── audit.ts           # JSONL audit logging with redaction
```

### Key Design Patterns

**Dual automation paths**: Both `ChromeCdpSession` and `PlaywrightSession` implement the same interface (`goto`, `snapshot`, `extract`, `act`) so tools can switch strategies via the `strategy` parameter.

**Safety confirmation flow**: Sensitive actions (publish, send) require a two-step confirmation:
1. Call without `confirmationToken` → returns `needsConfirmation: true` with a token
2. User approves via `safety.confirm({ token, approved: true })`
3. Call again with `confirmationToken` to execute

**Compliance modes**: `strict` (default, dry-run only), `standard` (confirmations required), `developer` (expanded access)

## Environment Variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `CHROME_URL` | `http://127.0.0.1:9222` | Chrome debugging endpoint |
| `COMPLIANCE_MODE` | `strict` | `strict` / `standard` / `developer` |
| `DRY_RUN` | `true` (strict) | Block all publishing actions |
| `DOMAIN_ALLOWLIST` | (none) | Comma-separated allowed hosts |
| `RATE_LIMIT_MS` | `200` | Delay between browser actions |
| `PAUSE_ON_LOGIN_DETECTION` | `true` | Auto-pause on login/MFA detection |

## MCP Tools

Core browser tools: `session.attachChrome`, `session.startPlaywright`, `browser.goto`, `browser.snapshot`, `browser.extract`, `browser.act`, `browser.back`, `browser.forward`, `browser.refresh`

HITL/Safety: `hitl.pause`, `hitl.resume`, `safety.confirm`, `audit.export`

Social platform drafting: `facebook.post.draft`, `facebook.post.publish`, `linkedin.post.draft`, `linkedin.post.publish`, `x.post.draft`, `x.post.publish`

## Testing

Tests are in `test/` and use `bun:test`. Most tests mock the browser session and test tool logic in isolation:

```bash
bun test                    # Run all tests
bun test test/hitl.test.ts  # Run specific test file
```
