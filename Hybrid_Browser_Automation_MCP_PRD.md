# PRD: Hybrid Local Browser Automation MCP (Bun + TypeScript)

## 1. Summary

Build a **hybrid MCP-based browser automation system** that enables an AI assistant to operate a user’s **local Chrome** (including existing logged-in sessions) with **human-in-the-loop (HITL)** handoffs for login/MFA and sensitive actions. The system must also support a **repeatable, test-friendly automation path** for deterministic workflows.

**Primary targets (initial):**
- Facebook: read messages, read feed/posts, draft & publish posts
- LinkedIn: browse feed, search, draft & publish posts (with strict safety/compliance gates)
- X (Twitter): browse/search, draft & publish posts, DMs (with strict safety/compliance gates)

---

## 2. Problem Statement

Users want an AI agent that can:
1) Use their **already-logged-in local browser** to complete real workflows without re-authentication friction.
2) Seamlessly pause when the site requires login/MFA or a CAPTCHA, prompting the user to take over.
3) Resume automation after the user finishes the required manual step.
4) Provide safe controls to reduce accidental posting, messaging, or data misuse.

---

## 3. Goals

### G1 — Local, logged-in Chrome control
- Attach to a running local Chrome session and automate navigation & interactions.

### G2 — Human-in-the-loop handoffs
- Detect authentication/MFA interstitials.
- Pause automation and notify the user to take over.
- Resume after user confirmation, with state validation.

### G3 — Hybrid automation for reliability
- Use DevTools-driven control for live sessions (best for “already logged in”).
- Use Playwright-driven control for repeatable workflows, regression checks, and “fresh profile” runs.

### G4 — Safety, compliance, and transparency
- Require explicit confirmations for destructive actions (posting, sending DMs, accepting requests, etc.).
- Maintain audit logs of actions performed.
- Allow domain allowlists and scoped permissions.

### G5 — Extensible “tooling” surface (MCP)
- Expose stable, high-level tools to the AI assistant (and to developers) via MCP.

---

## 4. Non-Goals (Initial Release)

- Circumventing MFA, CAPTCHAs, or anti-bot protections.
- Mass scraping, bulk outreach, or high-volume automation.
- “Always-on” autonomous operation without explicit user governance.
- Guaranteeing platform policy compliance for every workflow; instead, provide guardrails and user-controlled modes.

---

## 5. Personas

1) **Founder/Operator**: wants to post updates and respond to messages faster.
2) **Marketing Assistant**: drafts posts and queues content with approvals.
3) **Developer/Builder**: wants programmable tools and stable interfaces for new automations.

---

## 6. Key Use Cases

### UC1 — Facebook: Read and respond to messages
- Open Facebook Messages
- Summarize unread threads
- Draft replies (user approves)
- Send replies

### UC2 — Facebook: Create and publish post
- Open Page/profile composer
- Draft post content
- (Optional) attach media
- Preview
- User confirms publish
- Publish

### UC3 — LinkedIn: Draft a post from browsing feed
- Browse feed
- Extract 3–5 themes
- Draft post
- User confirms publish
- Publish (or schedule if supported by workflow)

### UC4 — X: Read feed + draft tweet/thread
- Browse timeline / search
- Draft tweet/thread
- User confirms post
- Publish

### UC5 — Login/MFA interstitial
- Agent navigates to site
- Detects login required / MFA prompt
- Pauses and asks user to complete auth
- Resumes after user confirmation and validation

---

## 7. Proposed Tech Stack

### Runtime & Language
- **Bun** (runtime)
- **TypeScript**

### MCP Components (Hybrid)
1) **Chrome DevTools MCP** (`chrome-devtools-mcp`)
   - Attach to *running local Chrome* (preferred for logged-in sessions)
   - DevTools visibility: DOM/CSS, network, console, JS execution, performance, screenshots

2) **Playwright MCP**
   - Deterministic automation using Playwright
   - Preferred for repeatable flows, smoke tests, and fallback when DevTools UI is unstable

### Optional “AI-native” layer (later)
- Stagehand-style “act/extract/observe” DSL (only if needed after MVP)

---

## 8. Architecture

### 8.1 High-Level Diagram (Conceptual)

AI Assistant (MCP Client)
   ├── connects to: Chrome DevTools MCP (local live session)
   ├── connects to: Playwright MCP (repeatable automation)
   └── connects to: Browser Orchestrator MCP (custom, Bun/TS)
           ├── Policy & Safety layer (allowlists, confirmations)
           ├── HITL handoff manager (pause/resume)
           ├── Tool router (choose DevTools vs Playwright)
           └── Audit log + telemetry

### 8.2 Why a custom “Browser Orchestrator MCP”?
Even if the client can connect to multiple MCP servers, an orchestrator provides:
- One stable tool surface for your assistant
- Centralized safety policies
- A consistent HITL interface
- Unified logging and debugging

---

## 9. Functional Requirements

### FR1 — Session management
- Start/attach to local Chrome session (DevTools path)
- Start Playwright session (headed/headless), optionally with persistent storage state

### FR2 — Navigation and page control
- Navigate to URL
- Back/forward/refresh
- Switch tabs/windows
- Wait for selectors / network idle / DOM stable

### FR3 — Extraction
- Extract visible text and structured page snapshots
- Extract specific content: posts, timestamps, thread lists, unread counts
- Summarize extracted content

### FR4 — Actions
- Click, type, scroll
- Compose posts and messages
- Upload media (local file picker flow should trigger HITL if required)
- Confirm and publish

### FR5 — HITL handoffs
- `pause_for_user(reason, expected_state)`
- Resume via explicit user “Resume” action
- Validate state after resume (e.g., “logged in” marker, URL pattern, or element presence)

### FR6 — Safety gates
- Confirmations required for:
  - Posting to Facebook/LinkedIn/X
  - Sending DMs/messages
  - Following/connecting, accepting invites, or changing account settings
- “Dry-run mode” where the agent only drafts and never publishes.

### FR7 — Audit logging
- Log every:
  - navigation
  - extraction
  - action (click/type/post/send)
  - HITL pause/resume
- Store logs locally with timestamps and redaction rules.

---

## 10. Non-Functional Requirements

### NFR1 — Security
- Local-only by default (no remote debugging port exposed beyond localhost)
- Explicit user permission prompts for DevTools attach
- Redact sensitive content from logs where possible (tokens, cookies, credentials)

### NFR2 — Reliability
- Retries with backoff for flaky UI conditions
- Fallback between DevTools and Playwright paths when a workflow fails
- Deterministic selectors (prefer accessibility roles / stable attributes)

### NFR3 — Observability
- Capture console errors and network failures (especially on DevTools path)
- Optional screenshots on failures
- Correlate logs per “task run” id

### NFR4 — Performance
- Reasonable latency for interactive use (target: < 2s between tool calls in normal conditions)
- Avoid heavy page reload loops

---

## 11. Compliance & Risk Notes

- Some platforms restrict automated activity or automated data collection in their terms/policies.
- The system must include:
  - **User consent**
  - **explicit confirmations**
  - **rate limiting**
  - **scope controls**
- Provide a “Compliance Mode” toggle:
  - **Strict**: only drafting/summarizing; never publish/send automatically
  - **Standard**: publish/send with explicit user confirmation
  - **Developer**: expanded tooling for debugging and test environments

---

## 12. Tooling Design (MCP Tool Surface)

The orchestrator MCP should expose “task-level” tools that internally route to DevTools or Playwright.

### 12.1 Core tools (examples)
- `session.attachChrome({ mode: "autoConnect" | "browserUrl", browserUrl? })`
- `session.startPlaywright({ headless: boolean, persistentProfile?: string })`
- `browser.goto({ url })`
- `browser.snapshot({ strategy: "devtools" | "playwright" })`
- `browser.extract({ query, format: "text" | "json" })`
- `browser.act({ steps: Step[] })`
- `hitl.pause({ reason, expected: ExpectedState })`
- `hitl.resume({ token })`
- `safety.confirm({ actionType, summary })`
- `audit.export({ runId })`

### 12.2 Social “capability modules” (examples)
- `facebook.inbox.listUnreadThreads()`
- `facebook.inbox.readThread({ threadId })`
- `facebook.inbox.draftReply({ threadId, text })`
- `facebook.inbox.sendReply({ threadId, text })`  (requires `safety.confirm`)
- `facebook.post.draft({ text, mediaPaths? })`
- `facebook.post.publish({ draftId })`  (requires `safety.confirm`)

Same pattern for `linkedin.*` and `x.*`.

---

## 13. UX / Interaction Model

### A) Assistant-driven with checkpoints
1) User: “Post this update to LinkedIn”
2) Agent: drafts + shows preview + asks for approval
3) User: “Approve”
4) Agent: publishes (or pauses if login required)
5) Agent: returns success + audit summary

### B) HITL login
1) Agent navigates → detects login
2) Agent pauses with instructions
3) User logs in manually
4) User clicks “Resume”
5) Agent validates logged-in state and continues

---

## 14. Milestones

### M1 — MVP (Hybrid foundation)
- Connect to Chrome DevTools MCP and run basic navigation/extraction/actions
- Connect to Playwright MCP and run a basic deterministic flow
- Implement orchestrator MCP in Bun/TS with:
  - safety confirmations
  - HITL pause/resume
  - audit logs

### M2 — Social MVP modules
- Facebook: list unread threads, read thread, draft reply, send reply (with confirm)
- X: draft post, publish (with confirm)
- LinkedIn: draft post, publish (with confirm + strict mode default)

### M3 — Robustness & Observability
- Better login detection heuristics
- Automatic fallback between DevTools and Playwright
- Failure capture (screenshots, console, network errors)

### M4 — Extensibility
- “Workflow templates” (YAML/JSON) for common tasks
- Plugin system for new sites/modules

---

## 15. Acceptance Criteria (MVP)

- A user can run a task that:
  - attaches to local Chrome,
  - navigates to a site,
  - pauses for login if needed,
  - resumes and completes a read-only extraction.
- A user can draft a post and the system requires confirmation before publishing.
- The system produces an audit log file per run.
- The same workflow can be executed via Playwright MCP in a deterministic test profile.

---

## 16. Open Questions (to finalize scope)

1) Should the orchestrator run as the **only MCP server** your assistant talks to (recommended), or will the assistant connect to multiple servers directly?
2) For LinkedIn/Facebook/X: do you want **Strict mode** as the default for all “write” actions?
3) Do you want scheduling/queuing (post later) in v1, or only immediate publish with confirmation?

---

## 17. References
- Chrome DevTools MCP: https://github.com/ChromeDevTools/chrome-devtools-mcp
- Playwright MCP (Microsoft): https://github.com/microsoft/playwright-mcp
- MCP spec: https://modelcontextprotocol.io/specification/


Developed by Melivo Global Solutions

Samuel Mukoti <sam@melivo.com>
