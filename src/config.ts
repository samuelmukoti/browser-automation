export type ComplianceMode = "strict" | "standard" | "developer";

export type Config = {
  complianceMode: ComplianceMode;
  dryRun: boolean;
  allowlistHosts: string[] | null;
  logsDir: string;
  rateLimitMs: number;
  defaultChromeUrl: string;
  pauseOnLoginDetection: boolean;
};

function parseBool(v: string | undefined, defaultValue: boolean): boolean {
  if (v === undefined) return defaultValue;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const complianceModeRaw = (env.COMPLIANCE_MODE ?? "strict").toLowerCase();
  const complianceMode: ComplianceMode =
    complianceModeRaw === "developer" || complianceModeRaw === "standard" || complianceModeRaw === "strict"
      ? complianceModeRaw
      : "strict";

  const allowlistRaw = env.DOMAIN_ALLOWLIST?.trim();
  const allowlistHosts =
    allowlistRaw && allowlistRaw.length > 0
      ? allowlistRaw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : null;

  const logsDir = env.LOGS_DIR?.trim() || "logs";
  const rateLimitMs = Number(env.RATE_LIMIT_MS ?? "200");
  const defaultChromeUrl = env.CHROME_URL?.trim() || "http://127.0.0.1:9222";

  return {
    complianceMode,
    dryRun: parseBool(env.DRY_RUN, complianceMode === "strict"),
    allowlistHosts,
    logsDir,
    rateLimitMs: Number.isFinite(rateLimitMs) ? Math.max(0, rateLimitMs) : 200,
    defaultChromeUrl,
    pauseOnLoginDetection: parseBool(env.PAUSE_ON_LOGIN_DETECTION, true),
  };
}

