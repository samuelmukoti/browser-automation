import type { ToolDefinition } from "../mcp/server.js";
import type { Config } from "../config.js";
import type { AuditLogger } from "../audit.js";
import type { HITL, ExpectedState } from "../hitl.js";
import type { Safety, SafetyActionType } from "../safety.js";
import { ChromeCdpSession, type ActStep } from "../chrome/cdp.js";
import { PlaywrightSession } from "../playwright/session.js";

type ToolContext = {
  config: Config;
  audit: AuditLogger;
  hitl: HITL;
  safety: Safety;
};

type Strategy = "devtools" | "playwright";

type Draft = {
  id: string;
  platform: "facebook" | "linkedin" | "x";
  text: string;
  mediaPaths: string[];
  createdAt: string;
};

function asObject(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Expected object arguments");
  return v as Record<string, unknown>;
}

function asString(v: unknown, key: string): string {
  if (typeof v !== "string" || v.length === 0) throw new Error(`Missing or invalid ${key}`);
  return v;
}

function asOptionalString(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

function asBoolean(v: unknown, key: string): boolean {
  if (typeof v !== "boolean") throw new Error(`Missing or invalid ${key}`);
  return v;
}

function asOptionalNumber(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function asStringArray(v: unknown, key: string): string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) throw new Error(`Invalid ${key}`);
  return v as string[];
}

function parseStrategy(v: unknown): Strategy | null {
  if (v === undefined) return null;
  if (v === "devtools" || v === "playwright") return v;
  throw new Error("Invalid strategy");
}

function parseActionType(v: unknown): SafetyActionType {
  if (v === "publish_post" || v === "send_message" || v === "follow_connect" || v === "change_settings" || v === "upload_media")
    return v;
  throw new Error("Invalid actionType");
}

function ensureAllowed(config: Config, url: string) {
  if (!config.allowlistHosts || config.allowlistHosts.length === 0) return;
  const u = new URL(url);
  const host = u.hostname.toLowerCase();
  const ok = config.allowlistHosts.some((h) => host === h.toLowerCase() || host.endsWith(`.${h.toLowerCase()}`));
  if (!ok) throw new Error(`Domain not in allowlist: ${u.hostname}`);
}

function ensureLocalOnly(url: string) {
  const u = new URL(url);
  const host = u.hostname.toLowerCase();
  if (host !== "127.0.0.1" && host !== "localhost") throw new Error("Chrome URL must be localhost (127.0.0.1/localhost)");
}

async function detectLoginHeuristic(extract: (q: string) => Promise<unknown>): Promise<boolean> {
  const url = String((await extract("js:location.href")) ?? "");
  if (/(\/login\b|\/checkpoint\b|\/mfa\b)/i.test(url)) return true;
  const hasPassword = Boolean(await extract('js:!!document.querySelector("input[type=password]")'));
  return hasPassword;
}

function toolText(text: string) {
  return { content: [{ type: "text", text }] } as const;
}

function toolJson(json: unknown) {
  return { content: [{ type: "text", text: JSON.stringify(json, null, 2) }] } as const;
}

export function createOrchestratorTools(ctx: ToolContext): ToolDefinition[] {
  let chrome: ChromeCdpSession | null = null;
  let chromeTarget: { id: string; title: string; url: string } | null = null;
  let playwright: PlaywrightSession | null = null;
  const drafts = new Map<string, Draft>();

  const choose = (strategy: Strategy | null): Strategy => strategy ?? (chrome ? "devtools" : "playwright");

  const requireNotPaused = () => {
    if (ctx.hitl.isPaused()) {
      const p = ctx.hitl.current();
      throw new Error(`Paused: ${p?.reason ?? "awaiting user"}`);
    }
  };

  const withAudit =
    (name: string, fn: (args: Record<string, unknown>) => Promise<unknown>) =>
    async (args: unknown) => {
      const a = asObject(args);
      ctx.audit.log({ type: "tool_call", name, data: ctx.audit.redact(a) });
      try {
        const result = await fn(a);
        ctx.audit.log({ type: "tool_result", name, data: ctx.audit.redact(result) });
        return toolJson(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        ctx.audit.log({ type: "tool_error", name, data: { message } });
        return { content: [{ type: "text", text: message }], isError: true };
      }
    };

  const requireSession = (strategy: Strategy) => {
    if (strategy === "devtools") {
      if (!chrome) throw new Error("Chrome not attached; call session.attachChrome");
      return { kind: "devtools" as const, session: chrome };
    }
    if (!playwright) throw new Error("Playwright not started; call session.startPlaywright");
    return { kind: "playwright" as const, session: playwright };
  };

  const tools: ToolDefinition[] = [
    {
      name: "session.attachChrome",
      description: "Attach to a running local Chrome via the remote debugging protocol.",
      inputSchema: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["autoConnect", "browserUrl"] },
          browserUrl: { type: "string" },
          target: { type: "string", enum: ["newTab", "existing"] },
          url: { type: "string" },
        },
      },
      handler: withAudit("session.attachChrome", async (args) => {
        requireNotPaused();
        const mode = asOptionalString(args.mode) ?? "autoConnect";
        const browserUrl = mode === "browserUrl" ? asString(args.browserUrl, "browserUrl") : ctx.config.defaultChromeUrl;
        ensureLocalOnly(browserUrl);
        const target = (asOptionalString(args.target) as "newTab" | "existing" | undefined) ?? "newTab";
        const url = asOptionalString(args.url) ?? "about:blank";
        const attached = await ChromeCdpSession.attach({ browserUrl, target, url });
        chrome?.close();
        chrome = attached.session;
        chromeTarget = { id: attached.target.id, title: attached.target.title, url: attached.target.url };
        return { ok: true, target: chromeTarget };
      }),
    },
    {
      name: "session.startPlaywright",
      description: "Start a Playwright session (repeatable automation path).",
      inputSchema: {
        type: "object",
        properties: {
          headless: { type: "boolean" },
          persistentProfile: { type: "string" },
        },
        required: ["headless"],
      },
      handler: withAudit("session.startPlaywright", async (args) => {
        requireNotPaused();
        const headless = asBoolean(args.headless, "headless");
        const persistentProfile = asOptionalString(args.persistentProfile);
        playwright = await PlaywrightSession.start({ headless, persistentProfile });
        return { ok: true };
      }),
    },
    {
      name: "browser.goto",
      description: "Navigate to a URL using the selected strategy.",
      inputSchema: {
        type: "object",
        properties: { url: { type: "string" }, strategy: { type: "string", enum: ["devtools", "playwright"] } },
        required: ["url"],
      },
      handler: withAudit("browser.goto", async (args) => {
        requireNotPaused();
        const url = asString(args.url, "url");
        ensureAllowed(ctx.config, url);
        const strategy = choose(parseStrategy(args.strategy));
        const s = requireSession(strategy);
        const res = await s.session.goto(url);
        if (ctx.config.pauseOnLoginDetection) {
          const isLogin = await detectLoginHeuristic((q) => s.session.extract(q as string));
          if (isLogin) {
            const pause = ctx.hitl.pause("Login/MFA likely required. Complete the flow in the browser, then resume.", {
              type: "url_includes",
              value: url,
            });
            ctx.audit.log({ type: "hitl_pause", name: "auto", data: pause });
            return { ...res, paused: true, hitl: pause };
          }
        }
        return { ...res, strategy };
      }),
    },
    {
      name: "browser.refresh",
      description: "Reload the current page.",
      inputSchema: { type: "object", properties: { strategy: { type: "string", enum: ["devtools", "playwright"] } } },
      handler: withAudit("browser.refresh", async (args) => {
        requireNotPaused();
        const strategy = choose(parseStrategy(args.strategy));
        const s = requireSession(strategy);
        await (s.session as any).reload();
        return { ok: true, strategy };
      }),
    },
    {
      name: "browser.back",
      description: "Navigate back in history.",
      inputSchema: { type: "object", properties: { strategy: { type: "string", enum: ["devtools", "playwright"] } } },
      handler: withAudit("browser.back", async (args) => {
        requireNotPaused();
        const strategy = choose(parseStrategy(args.strategy));
        const s = requireSession(strategy);
        const ok = await (s.session as any).back();
        return { ok, strategy };
      }),
    },
    {
      name: "browser.forward",
      description: "Navigate forward in history.",
      inputSchema: { type: "object", properties: { strategy: { type: "string", enum: ["devtools", "playwright"] } } },
      handler: withAudit("browser.forward", async (args) => {
        requireNotPaused();
        const strategy = choose(parseStrategy(args.strategy));
        const s = requireSession(strategy);
        const ok = await (s.session as any).forward();
        return { ok, strategy };
      }),
    },
    {
      name: "browser.snapshot",
      description: "Capture a lightweight page snapshot (URL, title, visible text).",
      inputSchema: {
        type: "object",
        properties: { strategy: { type: "string", enum: ["devtools", "playwright"] } },
      },
      handler: withAudit("browser.snapshot", async (args) => {
        requireNotPaused();
        const strategy = choose(parseStrategy(args.strategy));
        const s = requireSession(strategy);
        return { strategy, ...(await s.session.snapshot()) };
      }),
    },
    {
      name: "browser.extract",
      description: "Extract content via css: selector, js: expression, or a raw CSS selector.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          format: { type: "string", enum: ["text", "json"] },
          strategy: { type: "string", enum: ["devtools", "playwright"] },
        },
        required: ["query"],
      },
      handler: withAudit("browser.extract", async (args) => {
        requireNotPaused();
        const query = asString(args.query, "query");
        const format = asOptionalString(args.format) ?? "text";
        const strategy = choose(parseStrategy(args.strategy));
        const s = requireSession(strategy);
        const value = await s.session.extract(query);
        if (format === "json") return { strategy, value };
        return { strategy, text: value === null || value === undefined ? "" : String(value) };
      }),
    },
    {
      name: "browser.act",
      description: "Run a sequence of browser actions (click/type/scroll/wait).",
      inputSchema: {
        type: "object",
        properties: {
          steps: { type: "array" },
          strategy: { type: "string", enum: ["devtools", "playwright"] },
        },
        required: ["steps"],
      },
      handler: withAudit("browser.act", async (args) => {
        requireNotPaused();
        const steps = args.steps;
        if (!Array.isArray(steps)) throw new Error("steps must be an array");
        const parsed = steps as ActStep[];
        const strategy = choose(parseStrategy(args.strategy));
        const s = requireSession(strategy);
        const results = await s.session.act(parsed, ctx.config.rateLimitMs);
        return { strategy, results };
      }),
    },
    {
      name: "hitl.pause",
      description: "Pause automation and request the user to take over.",
      inputSchema: {
        type: "object",
        properties: {
          reason: { type: "string" },
          expected: { type: "object" },
        },
        required: ["reason"],
      },
      handler: withAudit("hitl.pause", async (args) => {
        const reason = asString(args.reason, "reason");
        const expected = (args.expected ?? undefined) as ExpectedState | undefined;
        const pause = ctx.hitl.pause(reason, expected);
        ctx.audit.log({ type: "hitl_pause", name: "manual", data: pause });
        return { paused: true, hitl: pause };
      }),
    },
    {
      name: "hitl.resume",
      description: "Resume automation after the user completes a manual step.",
      inputSchema: { type: "object", properties: { token: { type: "string" } }, required: ["token"] },
      handler: withAudit("hitl.resume", async (args) => {
        const token = asString(args.token, "token");
        const prior = ctx.hitl.current();
        const res = ctx.hitl.resume(token);
        ctx.audit.log({ type: "hitl_resume", name: "resume", data: res });
        if (!("resumed" in res) || res.resumed !== true) throw new Error("Failed to resume");
        if (prior?.expected) {
          const strategy: Strategy = chrome ? "devtools" : playwright ? "playwright" : "devtools";
          const s = chrome || playwright ? requireSession(strategy) : null;
          if (s) {
            const ok =
              prior.expected.type === "url_includes"
                ? String(await s.session.extract("js:location.href")).includes(prior.expected.value)
                : prior.expected.type === "selector_present"
                  ? Boolean(await s.session.extract(`js:!!document.querySelector(${JSON.stringify(prior.expected.value)})`))
                  : true;
            if (!ok) {
              const pause = ctx.hitl.pause("Expected state not met after resume. Complete the step, then resume again.", prior.expected);
              ctx.audit.log({ type: "hitl_pause", name: "validate", data: pause });
              return { resumed: false, paused: true, hitl: pause };
            }
          }
        }
        return { resumed: true };
      }),
    },
    {
      name: "safety.confirm",
      description: "Create or confirm a safety confirmation token for sensitive actions.",
      inputSchema: {
        type: "object",
        properties: {
          token: { type: "string" },
          actionType: { type: "string" },
          summary: { type: "string" },
          approved: { type: "boolean" },
        },
      },
      handler: withAudit("safety.confirm", async (args) => {
        const token = asOptionalString(args.token);
        if (!token) {
          const actionType = parseActionType(asString(args.actionType, "actionType"));
          const summary = asString(args.summary, "summary");
          const rec = ctx.safety.request(actionType, summary);
          return { status: "needs_user_confirmation", ...rec };
        }
        const approved = args.approved === undefined ? null : asBoolean(args.approved, "approved");
        if (approved === null) {
          const rec = ctx.safety.get(token);
          if (!rec) throw new Error("Unknown token");
          return { status: "existing", ...rec };
        }
        const rec = ctx.safety.confirm(token, approved);
        if (!rec) throw new Error("Unknown token");
        ctx.audit.log({ type: "safety_confirm", name: rec.actionType, data: { token: rec.token, approved: rec.approved } });
        return { status: "confirmed", ...rec };
      }),
    },
    {
      name: "audit.export",
      description: "Return the audit log file path for this run.",
      inputSchema: { type: "object", properties: { runId: { type: "string" } } },
      handler: withAudit("audit.export", async () => {
        return { runId: ctx.audit.runId, path: ctx.audit.exportPath() };
      }),
    },
    {
      name: "facebook.post.draft",
      description: "Create a draft Facebook post (no publishing).",
      inputSchema: {
        type: "object",
        properties: { text: { type: "string" }, mediaPaths: { type: "array", items: { type: "string" } } },
        required: ["text"],
      },
      handler: withAudit("facebook.post.draft", async (args) => {
        const text = asString(args.text, "text");
        const mediaPaths = asStringArray(args.mediaPaths, "mediaPaths");
        const draft: Draft = { id: crypto.randomUUID(), platform: "facebook", text, mediaPaths, createdAt: new Date().toISOString() };
        drafts.set(draft.id, draft);
        return { ok: true, draftId: draft.id, dryRun: ctx.safety.dryRun };
      }),
    },
    {
      name: "facebook.post.publish",
      description: "Publish a drafted Facebook post (requires safety confirmation).",
      inputSchema: {
        type: "object",
        properties: { draftId: { type: "string" }, confirmationToken: { type: "string" }, strategy: { type: "string", enum: ["devtools", "playwright"] } },
        required: ["draftId"],
      },
      handler: withAudit("facebook.post.publish", async (args) => {
        requireNotPaused();
        if (ctx.safety.complianceMode === "strict" || ctx.safety.dryRun) {
          return { ok: false, blocked: true, reason: "Dry-run/Strict mode blocks publishing." };
        }
        const draftId = asString(args.draftId, "draftId");
        const draft = drafts.get(draftId);
        if (!draft || draft.platform !== "facebook") throw new Error("Unknown draftId");
        const token = asOptionalString(args.confirmationToken);
        if (!token) {
          const rec = ctx.safety.request("publish_post", `Publish Facebook post: ${draft.text.slice(0, 80)}`);
          return { ok: false, needsConfirmation: true, confirmationToken: rec.token, summary: rec.summary };
        }
        ctx.safety.requireApproved(token, "publish_post");
        const strategy = choose(parseStrategy(args.strategy) ?? "devtools");
        const s = requireSession(strategy);
        ensureAllowed(ctx.config, "https://www.facebook.com/");
        await s.session.goto("https://www.facebook.com/");
        const acted = await s.session.act(
          [
            { type: "waitForTimeout", timeoutMs: 1000 },
            { type: "click", selector: '[role="textbox"]', timeoutMs: 10_000 },
            { type: "type", selector: '[role="textbox"]', text: draft.text },
          ],
          ctx.config.rateLimitMs,
        );
        if (acted.some((r) => !r.ok)) {
          const pause = ctx.hitl.pause("Open the Facebook post composer manually, then resume to publish.", {
            type: "selector_present",
            value: '[role="textbox"]',
          });
          ctx.audit.log({ type: "hitl_pause", name: "composer", data: pause });
          return { ok: false, paused: true, acted, hitl: pause };
        }
        if (draft.mediaPaths.length > 0) {
          const pause = ctx.hitl.pause("Attach media manually in the composer, then resume to publish.", {
            type: "custom",
            value: "media_attached",
          });
          ctx.audit.log({ type: "hitl_pause", name: "media", data: pause });
          return { ok: false, paused: true, acted, hitl: pause };
        }
        const post = await s.session.act(
          [{ type: "click", selector: '[aria-label="Post"], [role="button"][aria-label="Post"]', timeoutMs: 10_000 }],
          ctx.config.rateLimitMs,
        );
        return { ok: true, acted, post };
      }),
    },
    {
      name: "linkedin.post.draft",
      description: "Create a draft LinkedIn post (no publishing).",
      inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      handler: withAudit("linkedin.post.draft", async (args) => {
        const text = asString(args.text, "text");
        const draft: Draft = { id: crypto.randomUUID(), platform: "linkedin", text, mediaPaths: [], createdAt: new Date().toISOString() };
        drafts.set(draft.id, draft);
        return { ok: true, draftId: draft.id, dryRun: ctx.safety.dryRun };
      }),
    },
    {
      name: "linkedin.post.publish",
      description: "Publish a drafted LinkedIn post (requires safety confirmation; strict by default).",
      inputSchema: {
        type: "object",
        properties: { draftId: { type: "string" }, confirmationToken: { type: "string" }, strategy: { type: "string", enum: ["devtools", "playwright"] } },
        required: ["draftId"],
      },
      handler: withAudit("linkedin.post.publish", async (args) => {
        requireNotPaused();
        if (ctx.safety.complianceMode !== "developer") {
          return { ok: false, blocked: true, reason: "LinkedIn publishing is blocked unless COMPLIANCE_MODE=developer." };
        }
        const draftId = asString(args.draftId, "draftId");
        const draft = drafts.get(draftId);
        if (!draft || draft.platform !== "linkedin") throw new Error("Unknown draftId");
        const token = asOptionalString(args.confirmationToken);
        if (!token) {
          const rec = ctx.safety.request("publish_post", `Publish LinkedIn post: ${draft.text.slice(0, 80)}`);
          return { ok: false, needsConfirmation: true, confirmationToken: rec.token, summary: rec.summary };
        }
        ctx.safety.requireApproved(token, "publish_post");
        const strategy = choose(parseStrategy(args.strategy) ?? "devtools");
        const s = requireSession(strategy);
        ensureAllowed(ctx.config, "https://www.linkedin.com/feed/");
        await s.session.goto("https://www.linkedin.com/feed/");
        const acted = await s.session.act(
          [
            { type: "click", selector: 'button[aria-label="Start a post"]', timeoutMs: 10_000 },
            { type: "waitForTimeout", timeoutMs: 800 },
            { type: "click", selector: '[role="textbox"]', timeoutMs: 10_000 },
            { type: "type", selector: '[role="textbox"]', text: draft.text },
            { type: "click", selector: 'button[aria-label="Post"]', timeoutMs: 10_000 },
          ],
          ctx.config.rateLimitMs,
        );
        if (acted.some((r) => !r.ok)) {
          const pause = ctx.hitl.pause("LinkedIn UI steps failed; complete posting manually, then resume.", {
            type: "url_includes",
            value: "linkedin.com",
          });
          ctx.audit.log({ type: "hitl_pause", name: "linkedin", data: pause });
          return { ok: false, paused: true, acted, hitl: pause };
        }
        return { ok: true, acted };
      }),
    },
    {
      name: "x.post.draft",
      description: "Create a draft X post (no publishing).",
      inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      handler: withAudit("x.post.draft", async (args) => {
        const text = asString(args.text, "text");
        const draft: Draft = { id: crypto.randomUUID(), platform: "x", text, mediaPaths: [], createdAt: new Date().toISOString() };
        drafts.set(draft.id, draft);
        return { ok: true, draftId: draft.id, dryRun: ctx.safety.dryRun };
      }),
    },
    {
      name: "x.post.publish",
      description: "Publish a drafted X post (requires safety confirmation).",
      inputSchema: {
        type: "object",
        properties: { draftId: { type: "string" }, confirmationToken: { type: "string" }, strategy: { type: "string", enum: ["devtools", "playwright"] } },
        required: ["draftId"],
      },
      handler: withAudit("x.post.publish", async (args) => {
        requireNotPaused();
        if (ctx.safety.complianceMode === "strict" || ctx.safety.dryRun) {
          return { ok: false, blocked: true, reason: "Dry-run/Strict mode blocks publishing." };
        }
        const draftId = asString(args.draftId, "draftId");
        const draft = drafts.get(draftId);
        if (!draft || draft.platform !== "x") throw new Error("Unknown draftId");
        const token = asOptionalString(args.confirmationToken);
        if (!token) {
          const rec = ctx.safety.request("publish_post", `Publish X post: ${draft.text.slice(0, 80)}`);
          return { ok: false, needsConfirmation: true, confirmationToken: rec.token, summary: rec.summary };
        }
        ctx.safety.requireApproved(token, "publish_post");
        const strategy = choose(parseStrategy(args.strategy) ?? "devtools");
        const s = requireSession(strategy);
        ensureAllowed(ctx.config, "https://x.com/home");
        await s.session.goto("https://x.com/compose/tweet");
        const acted = await s.session.act(
          [
            { type: "waitForTimeout", timeoutMs: 1000 },
            { type: "click", selector: '[data-testid="tweetTextarea_0"], [role="textbox"]', timeoutMs: 10_000 },
            { type: "type", selector: '[data-testid="tweetTextarea_0"], [role="textbox"]', text: draft.text },
            { type: "click", selector: '[data-testid="tweetButtonInline"]', timeoutMs: 10_000 },
          ],
          ctx.config.rateLimitMs,
        );
        if (acted.some((r) => !r.ok)) {
          const pause = ctx.hitl.pause("X UI steps failed; complete posting manually, then resume.", {
            type: "url_includes",
            value: "x.com",
          });
          ctx.audit.log({ type: "hitl_pause", name: "x", data: pause });
          return { ok: false, paused: true, acted, hitl: pause };
        }
        return { ok: true, acted };
      }),
    },
  ];

  return tools;
}
