import { describe, expect, test } from "bun:test";
import { createOrchestratorTools } from "../src/tools/index.js";
import { createAuditLogger } from "../src/audit.js";
import { createHITL } from "../src/hitl.js";
import { createSafety } from "../src/safety.js";

function findTool(tools: any[], name: string) {
  const t = tools.find((x) => x.name === name);
  if (!t) throw new Error(`Missing tool ${name}`);
  return t;
}

describe("Orchestrator tools", () => {
  test("draft + strict blocks publish without needing sessions", async () => {
    const config = {
      complianceMode: "strict" as const,
      dryRun: true,
      allowlistHosts: ["facebook.com"],
      logsDir: ".tmp-tests/logs",
      rateLimitMs: 0,
      defaultChromeUrl: "http://127.0.0.1:9222",
      pauseOnLoginDetection: true,
    };
    const audit = createAuditLogger(config);
    const tools = createOrchestratorTools({ config, audit, hitl: createHITL(), safety: createSafety(config) });

    const draftRes = await findTool(tools, "facebook.post.draft").handler({ text: "hello" });
    const draftJson = JSON.parse(draftRes.content[0].text);
    expect(draftJson.ok).toBe(true);
    expect(typeof draftJson.draftId).toBe("string");

    const pubRes = await findTool(tools, "facebook.post.publish").handler({ draftId: draftJson.draftId });
    const pubJson = JSON.parse(pubRes.content[0].text);
    expect(pubJson.blocked).toBe(true);
  });

  test("browser.goto errors if no session", async () => {
    const config = {
      complianceMode: "standard" as const,
      dryRun: false,
      allowlistHosts: ["example.com"],
      logsDir: ".tmp-tests/logs",
      rateLimitMs: 0,
      defaultChromeUrl: "http://127.0.0.1:9222",
      pauseOnLoginDetection: true,
    };
    const audit = createAuditLogger(config);
    const tools = createOrchestratorTools({ config, audit, hitl: createHITL(), safety: createSafety(config) });
    const res = await findTool(tools, "browser.goto").handler({ url: "https://example.com" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("Playwright not started");
  });
});

