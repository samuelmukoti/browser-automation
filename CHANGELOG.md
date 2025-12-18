# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2025-12-18

### Added
- **CLAUDE.md** - Documentation for Claude Code AI assistant integration
- **Helper scripts** for easier Chrome and MCP server startup:
  - `scripts/start-chrome.sh` - Start Chrome with remote debugging
  - `scripts/start-mcp.sh` - Start MCP server
  - `scripts/mcp-google-search.sh` - Example Google search script
- **Playwright integration** - Installed and tested Playwright for headless automation
- **Platform testing completed**:
  - WhatsApp Web: Read messages, send messages (via CDP mouse events)
  - LinkedIn: Profile extraction, activity feed analysis
  - Facebook Ads Manager: Dashboard analysis, audience configuration extraction
  - Google Search: Tested (note: Playwright path blocked by CAPTCHA)

### Changed
- Updated README.md with troubleshooting section for Chrome debugging port
- Improved .gitignore to exclude Chrome profiles, logs, and temporary files
- MCP server no longer auto-starts Chrome - requires manual Chrome startup first

### Fixed
- Chrome singleton lock issue on macOS - documented workaround using separate profile
- CDP click events now use native mouse dispatch for React/virtual DOM apps (WhatsApp)

### Technical Notes
- WhatsApp Web requires CDP native mouse events (`Input.dispatchMouseEvent`) instead of JavaScript `element.click()` due to React virtual DOM
- Google blocks Playwright automated traffic with CAPTCHA - CDP path with logged-in session recommended
- LinkedIn DOM uses `aria-hidden="true"` spans for accessible content extraction

## [0.1.0] - 2025-12-15

### Added
- Initial MCP server implementation with stdio transport
- Chrome DevTools Protocol (CDP) session management
- Playwright session wrapper for deterministic automation
- Human-in-the-loop (HITL) pause/resume state machine
- Safety confirmation tokens for sensitive actions
- JSONL audit logging with redaction
- Core browser tools: `goto`, `snapshot`, `extract`, `act`, `back`, `forward`, `refresh`
- Social platform draft tools: Facebook, LinkedIn, X (Twitter)
- Compliance modes: strict, standard, developer
- Domain allowlist configuration
- Rate limiting support

### Security
- Localhost-only Chrome attachment
- Dry-run mode in strict compliance
- Confirmation flow for publish/send actions
- Basic credential redaction in audit logs
