## Hybrid Local Browser Automation MCP (Bun + TypeScript)

MCP server that automates a **local, already-logged-in Chrome** (via the Chrome DevTools Protocol) with **human-in-the-loop (HITL)** pause/resume and **safety confirmations** for sensitive actions. Includes an optional Playwright path for deterministic runs.

### Prereqs

- Bun installed
- Chrome started with remote debugging enabled (keeps your existing profile/session):
  - macOS example:
    - `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --remote-debugging-port=9222 --user-data-dir="$HOME/Library/Application Support/Google/Chrome"`

### Run

- `bun run start`

This server speaks MCP over **stdio**.

### Smoke test (no browser required)

- `bun test`
- `bash scripts/mcp-smoke.sh`

### DevTools demo (requires Chrome)

- Start Chrome with remote debugging (see “Prereqs” above)
- `bash scripts/mcp-devtools-demo.sh`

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
