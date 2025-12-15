import { mkdirSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "./config.js";

export type AuditEvent = {
  ts: string;
  runId: string;
  type: "tool_call" | "tool_result" | "tool_error" | "hitl_pause" | "hitl_resume" | "safety_confirm";
  name: string;
  data?: unknown;
};

export type AuditLogger = {
  runId: string;
  log: (event: Omit<AuditEvent, "ts" | "runId">) => void;
  exportPath: () => string;
  redact: (value: unknown) => unknown;
};

function nowIso() {
  return new Date().toISOString();
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return JSON.stringify({ error: "unserializable" });
  }
}

function generateRunId(): string {
  return crypto.randomUUID();
}

const SENSITIVE_KEYS = new Set([
  "password",
  "passcode",
  "otp",
  "token",
  "authorization",
  "cookie",
  "cookies",
  "set-cookie",
  "session",
  "secret",
]);

export function createAuditLogger(config: Config): AuditLogger {
  const runId = generateRunId();
  mkdirSync(config.logsDir, { recursive: true });
  const path = join(config.logsDir, `${runId}.jsonl`);

  const redact = (value: unknown): unknown => {
    if (value === null || value === undefined) return value;
    if (typeof value === "string") {
      if (value.length > 800) return `${value.slice(0, 800)}…(truncated)`;
      return value;
    }
    if (typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(redact);
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) out[k] = "[redacted]";
      else if (k.toLowerCase() === "text" && typeof v === "string") out[k] = v.length > 200 ? `${v.slice(0, 200)}…` : v;
      else out[k] = redact(v);
    }
    return out;
  };

  const log: AuditLogger["log"] = (event) => {
    const line = safeJson({ ts: nowIso(), runId, ...event });
    appendFileSync(path, `${line}\n`);
  };

  return { runId, log, exportPath: () => path, redact };
}

