import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { createAuditLogger } from "../src/audit.js";

describe("Audit", () => {
  test("redacts sensitive keys", () => {
    const logsDir = ".tmp-tests/logs";
    const audit = createAuditLogger({
      complianceMode: "strict",
      dryRun: true,
      allowlistHosts: null,
      logsDir,
      rateLimitMs: 0,
      defaultChromeUrl: "http://127.0.0.1:9222",
      pauseOnLoginDetection: true,
    });

    const redacted = audit.redact({ password: "secret", token: "abc", nested: { cookie: "c" }, ok: true }) as any;
    expect(redacted.password).toBe("[redacted]");
    expect(redacted.token).toBe("[redacted]");
    expect(redacted.nested.cookie).toBe("[redacted]");
    expect(redacted.ok).toBe(true);

    audit.log({ type: "tool_call", name: "x", data: { password: "secret" } });
    expect(audit.exportPath().includes(logsDir)).toBe(true);

    rmSync(".tmp-tests", { recursive: true, force: true });
  });
});

