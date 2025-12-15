import { describe, expect, test } from "bun:test";
import { createHITL } from "../src/hitl.js";

describe("HITL", () => {
  test("pause/resume happy path", () => {
    const hitl = createHITL();
    expect(hitl.isPaused()).toBe(false);
    const pause = hitl.pause("login", { type: "url_includes", value: "example.com" });
    expect(hitl.isPaused()).toBe(true);
    expect(pause.token.length).toBeGreaterThan(10);
    const resumed = hitl.resume(pause.token);
    expect(resumed).toEqual({ resumed: true });
    expect(hitl.isPaused()).toBe(false);
  });

  test("pause is idempotent while paused", () => {
    const hitl = createHITL();
    const p1 = hitl.pause("first");
    const p2 = hitl.pause("second");
    expect(p2.token).toBe(p1.token);
    expect(p2.reason).toBe("first");
  });

  test("resume rejects invalid token", () => {
    const hitl = createHITL();
    const pause = hitl.pause("login");
    const bad = hitl.resume("not-a-real-token");
    expect(bad).toEqual({ resumed: false, error: "Invalid token" });
    expect(hitl.isPaused()).toBe(true);
    expect(hitl.resume(pause.token)).toEqual({ resumed: true });
  });
});

