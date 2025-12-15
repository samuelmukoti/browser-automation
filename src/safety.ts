import type { ComplianceMode, Config } from "./config.js";

export type SafetyActionType =
  | "publish_post"
  | "send_message"
  | "follow_connect"
  | "change_settings"
  | "upload_media";

export type ConfirmationRecord = {
  token: string;
  actionType: SafetyActionType;
  summary: string;
  approved: boolean | null;
  createdAt: string;
};

export type Safety = {
  complianceMode: ComplianceMode;
  dryRun: boolean;
  request: (actionType: SafetyActionType, summary: string) => ConfirmationRecord;
  confirm: (token: string, approved: boolean) => ConfirmationRecord | null;
  get: (token: string) => ConfirmationRecord | null;
  requireApproved: (token: string, actionType?: SafetyActionType) => void;
};

export function createSafety(config: Config): Safety {
  const confirmations = new Map<string, ConfirmationRecord>();

  const request: Safety["request"] = (actionType, summary) => {
    const rec: ConfirmationRecord = {
      token: crypto.randomUUID(),
      actionType,
      summary,
      approved: null,
      createdAt: new Date().toISOString(),
    };
    confirmations.set(rec.token, rec);
    return rec;
  };

  const confirm: Safety["confirm"] = (token, approved) => {
    const rec = confirmations.get(token);
    if (!rec) return null;
    rec.approved = approved;
    confirmations.set(token, rec);
    return rec;
  };

  const get: Safety["get"] = (token) => confirmations.get(token) ?? null;

  const requireApproved: Safety["requireApproved"] = (token, actionType) => {
    const rec = confirmations.get(token);
    if (!rec) throw new Error("Missing confirmation token");
    if (actionType && rec.actionType !== actionType) throw new Error("Confirmation token type mismatch");
    if (rec.approved !== true) throw new Error("Action not approved");
  };

  return {
    complianceMode: config.complianceMode,
    dryRun: config.dryRun,
    request,
    confirm,
    get,
    requireApproved,
  };
}
