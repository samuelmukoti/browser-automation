import { describe, expect, test } from "bun:test";
import { createSafety } from "../src/safety.js";

describe("Safety", () => {
  test("request/confirm/requireApproved", () => {
    const safety = createSafety({
      complianceMode: "standard",
      dryRun: false,
      allowlistHosts: null,
      logsDir: "logs",
      rateLimitMs: 0,
      defaultChromeUrl: "http://127.0.0.1:9222",
      pauseOnLoginDetection: true,
    });

    const rec = safety.request("publish_post", "Publish something");
    expect(rec.approved).toBe(null);
    expect(() => safety.requireApproved(rec.token, "publish_post")).toThrow();
    safety.confirm(rec.token, true);
    expect(() => safety.requireApproved(rec.token, "publish_post")).not.toThrow();
    expect(() => safety.requireApproved(rec.token, "send_message")).toThrow();
  });
});

