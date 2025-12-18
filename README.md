## Hybrid Local Browser Automation MCP (Bun + TypeScript)

MCP server that automates a **local, already-logged-in Chrome** (via the Chrome DevTools Protocol) with **human-in-the-loop (HITL)** pause/resume and **safety confirmations** for sensitive actions. Includes an optional Playwright path for deterministic runs.

### Tested Platforms

| Platform | Status | Notes |
|----------|--------|-------|
| WhatsApp Web | ✅ Working | Read/send messages via CDP mouse events |
| LinkedIn | ✅ Working | Profile extraction, activity feeds |
| Facebook Ads Manager | ✅ Working | Dashboard analysis, audience config |
| Google Search | ⚠️ Partial | CDP works; Playwright blocked by CAPTCHA |

### Prereqs

- Bun installed
- Chrome installed

### Quick Start

**Step 1: Start Chrome with remote debugging**

```bash
# Use the helper script
bash scripts/start-chrome.sh

# Or manually (macOS - uses your existing profile with logged-in sessions)
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --remote-debugging-port=9222 \
  --user-data-dir="$HOME/Library/Application Support/Google/Chrome"
```

**Step 2: Run the MCP server** (in another terminal)

```bash
bun run start:server
```

This server speaks MCP over **stdio**.

### Commands

```bash
# Start Chrome with remote debugging
bash scripts/start-chrome.sh

# Run MCP server (requires Chrome already running)
bun run start:server

# Development mode with watch
bun run dev

# Run tests (no browser required)
bun test
```

### Configure

Environment variables:

- `CHROME_URL` (default `http://127.0.0.1:9222`)
- `DOMAIN_ALLOWLIST` (comma-separated hosts, e.g. `facebook.com,linkedin.com,x.com,twitter.com`)
- `COMPLIANCE_MODE` = `strict` (default) | `standard` | `developer`
- `DRY_RUN` = `true|false` (defaults to `true` in `strict`)
- `LOGS_DIR` (default `logs`)
- `RATE_LIMIT_MS` (default `200`)
- `PAUSE_ON_LOGIN_DETECTION` = `true|false` (default `true`)

### Core tools

- `session.attachChrome` — attach to Chrome (localhost only)
- `session.startPlaywright` — optional Playwright session
- `browser.goto`, `browser.snapshot`, `browser.extract`, `browser.act`, `browser.back`, `browser.forward`, `browser.refresh`
- `hitl.pause`, `hitl.resume`
- `safety.confirm` — create/approve confirmation tokens
- `audit.export` — returns the JSONL audit log path for the run

### Safety confirmation flow (publish/send)

1) Call `*.publish` without `confirmationToken` → returns `needsConfirmation` and a token.
2) Get explicit user approval in your client UI.
3) Call `safety.confirm({ token, approved: true })`.
4) Call `*.publish({ confirmationToken: token })` to proceed.

### Logs

Each run writes `logs/<runId>.jsonl` with tool calls/results and HITL/safety events (with basic redaction).

### Troubleshooting (Chrome debugging port)

If Chrome remote debugging isn't available:

- Make sure Chrome is started with `--remote-debugging-port=9222`
- Fully quit Chrome (Cmd+Q) first if it's already running; macOS may ignore the flag otherwise
- Check that the port is accessible: `curl http://127.0.0.1:9222/json/version`

### Version

Current version: **0.2.0** - See [CHANGELOG.md](CHANGELOG.md) for details.
