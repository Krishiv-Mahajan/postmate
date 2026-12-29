import { z } from "zod";
import { consumeLiveBudget, getDeploymentGuardStatus, sanitizeErrorMessage } from "./config";
import { getVoiceConfig } from "../voice/client";
import type { CallRecord, CallTurn, SamvaadProvisioningStatus } from "../types";

export interface SamvaadConfig {
  apiKey: string | null;
  baseUrl: string;
  orgId: string | null;
  workspaceId: string | null;
  appId: string | null;
  appVersion: number;
  connectionId: string | null;
  agentPhoneNumber: string | null;
  webhookSecret: string | null;
  webhookUrl: string | null;
}

const PLACEHOLDERS = new Set(["", "your_samvaad_api_key_here", "your_webhook_secret_here", "changeme"]);

function cleanEnv(name: string): string | null {
  const val = (process.env[name] ?? "").trim();
  if (!val || PLACEHOLDERS.has(val.toLowerCase())) return null;
  return val;
}

export function getSamvaadConfig(): SamvaadConfig {
  return {
    apiKey: cleanEnv("SAMVAAD_API_KEY"),
    baseUrl: (process.env.SAMVAAD_BASE_URL || "https://apps.sarvam.ai").replace(/\/+$/, ""),
    orgId: cleanEnv("SAMVAAD_ORG_ID"),
    workspaceId: cleanEnv("SAMVAAD_WORKSPACE_ID"),
    appId: cleanEnv("SAMVAAD_APP_ID"),
    appVersion: Number(process.env.SAMVAAD_APP_VERSION || "1") || 1,
    connectionId: cleanEnv("SAMVAAD_CONNECTION_ID"),
    agentPhoneNumber: cleanEnv("SAMVAAD_AGENT_PHONE_NUMBER"),
    webhookSecret: cleanEnv("SAMVAAD_WEBHOOK_SECRET"),
    webhookUrl: cleanEnv("SAMVAAD_WEBHOOK_URL"),
  };
}

export function getSamvaadProvisioningStatus(): SamvaadProvisioningStatus {
  const cfg = getSamvaadConfig();
  const guard = getDeploymentGuardStatus();

  // The dialing path the app actually uses reads VOICE_*, and SAMVAAD_* is the
  // older set. Report whichever one is complete: health must never say "setup
  // required" while a real call would in fact go through.
  const voice = getVoiceConfig();
  if (voice.missing.length === 0) {
    const unsignedWebhookAllowed = process.env.POSTMATE_ALLOW_UNSIGNED_WEBHOOKS === "true";
    const webhookConfigured = Boolean(voice.webhookSecret) || unsignedWebhookAllowed;
    if (guard.isPublicDeployment && process.env.POSTMATE_ALLOW_LIVE_PUBLIC !== "true") {
      return {
        configured: true,
        missingFields: [],
        webhookConfigured,
        liveDialingAllowed: false,
        reason:
          "Public deployment spending guard: live phone dialing is disabled by default until POSTMATE_ALLOW_LIVE_PUBLIC=true and POSTMATE_ACCESS_TOKEN are configured.",
      };
    }
    return {
      configured: true,
      missingFields: [],
      webhookConfigured,
      liveDialingAllowed: true,
      reason:
        unsignedWebhookAllowed && !voice.webhookSecret
          ? "Voice agent configured from VOICE_* settings. Instant outbound webhooks are unsigned by design, so deliveries are accepted and cross-checked by attempt id and Analytics."
          : "Voice agent configured from VOICE_* settings.",
    };
  }

  const missing: string[] = [];
  if (!cfg.apiKey) missing.push("SAMVAAD_API_KEY");
  if (!cfg.orgId) missing.push("SAMVAAD_ORG_ID");
  if (!cfg.workspaceId) missing.push("SAMVAAD_WORKSPACE_ID");
  if (!cfg.appId) missing.push("SAMVAAD_APP_ID");
  if (!cfg.connectionId) missing.push("SAMVAAD_CONNECTION_ID");
  if (!cfg.agentPhoneNumber) missing.push("SAMVAAD_AGENT_PHONE_NUMBER");
  if (!cfg.webhookSecret) missing.push("SAMVAAD_WEBHOOK_SECRET");
  if (!cfg.webhookUrl) missing.push("SAMVAAD_WEBHOOK_URL");

  const configured = missing.length === 0;
  const webhookConfigured = Boolean(cfg.webhookSecret);

  if (!configured) {
    return {
      configured: false,
      missingFields: missing,
      webhookConfigured,
      liveDialingAllowed: false,
      reason: `Setup required: missing ${missing.join(", ")} on the server. Use Simulated Interview Demo or Browser Fallback safely.`,
    };
  }

  if (guard.isPublicDeployment && process.env.POSTMATE_ALLOW_LIVE_PUBLIC !== "true") {
    return {
      configured: true,
      missingFields: [],
      webhookConfigured,
      liveDialingAllowed: false,
      reason:
        "Public deployment spending guard: live phone dialing is disabled by default until POSTMATE_ALLOW_LIVE_PUBLIC=true and POSTMATE_ACCESS_TOKEN are configured.",
    };
  }

  return {
    configured: true,
    missingFields: [],
    webhookConfigured,
    liveDialingAllowed: true,
    reason: "Samvaad Voice Agent provisioning verified on server.",
  };
}

export function maskPhoneNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "••••";
  return `•••• ${digits.slice(-4)}`;
}

export function buildInstantOutboundPayload(params: {
  cfg: SamvaadConfig;
  userPhoneNumber: string;
}) {
  return {
    app_config: {
      app_id: params.cfg.appId!,
      app_version: params.cfg.appVersion,
      connection_config: {
        connection_id: params.cfg.connectionId!,
        agent_phone_number: params.cfg.agentPhoneNumber!,
      },
    },
    user_config: {
      user_phone_number: params.userPhoneNumber,
    },
    webhook_config: params.cfg.webhookUrl
      ? {
          url: params.cfg.webhookUrl,
        }
      : null,
  };
}

export function buildScheduledCampaignPayload(params: {
  cfg: SamvaadConfig;
  callTime: string;
  timezone: string;
  daysOfWeek: string[];
}) {
  const now = new Date();
  const end = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const [hh, mm] = params.callTime.split(":").map(Number);
  const startMin = (Number.isFinite(hh) ? hh : 20) * 60 + (Number.isFinite(mm) ? mm : 30);
  const endMin = Math.min(23 * 60 + 55, startMin + 30);
  const fmt = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

  return {
    name: "PostMate Evening Reflection (1-User Schedule)",
    app_config: {
      app_id: params.cfg.appId!,
      app_version: params.cfg.appVersion,
      connection_id: params.cfg.connectionId!,
      phone_number_ids: [params.cfg.agentPhoneNumber!],
    },
    start_timestamp: now.toISOString(),
    end_timestamp: end.toISOString(),
    allowed_schedule: {
      days_of_week: params.daysOfWeek.length > 0 ? params.daysOfWeek : ["monday", "tuesday", "wednesday", "thursday", "friday"],
      start_time: fmt(startMin),
      end_time: fmt(endMin),
      timezone: params.timezone || "Asia/Kolkata",
    },
    description: "Bounded single-user evening reflection interview.",
  };
}

export interface OutboundCallResponse {
  ok: boolean;
  mode: "live" | "setup-required";
  attemptId?: string;
  status: "scheduled" | "setup-required";
  missingFields?: string[];
  message: string;
}

export async function initiateInstantOutboundCall(params: {
  userPhoneNumber: string;
  optInConfirmed: boolean;
}): Promise<OutboundCallResponse> {
  if (!params.optInConfirmed) {
    throw new Error("Explicit opt-in consent is required before scheduling or placing a call.");
  }

  const prov = getSamvaadProvisioningStatus();
  if (!prov.liveDialingAllowed) {
    return {
      ok: false,
      mode: "setup-required",
      status: "setup-required",
      missingFields: prov.missingFields,
      message: prov.reason,
    };
  }

  const budget = consumeLiveBudget();
  if (!budget.ok) {
    throw new Error(`Hourly live request budget reached (${budget.used}/${budget.limit}).`);
  }

  const cfg = getSamvaadConfig();
  const payload = buildInstantOutboundPayload({ cfg, userPhoneNumber: params.userPhoneNumber });
  const url = `${cfg.baseUrl}/api/outbounds/v1/orgs/${cfg.orgId}/workspaces/${cfg.workspaceId}/outbounds`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "X-API-Key": cfg.apiKey!,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Samvaad outbound error (${res.status}): ${sanitizeErrorMessage(errText, "Failed to schedule call")}`);
  }

  const data = (await res.json()) as { attempt_id?: string };
  return {
    ok: true,
    mode: "live",
    attemptId: data.attempt_id ?? `attempt-${Date.now()}`,
    status: "scheduled",
    message: "Outbound call accepted by Samvaad.",
  };
}

export const SamvaadWebhookSchema = z.object({
  attempt_id: z.string().min(1),
  status: z.string().default("completed"),
  connectivity_status: z.enum(["connected", "no_answer", "busy", "failed"]).default("connected"),
  failure_reason: z.string().nullable().optional(),
  duration: z.number().optional(),
  interaction_id: z.string().nullable().optional(),
  interaction_transcript: z
    .array(
      z.object({
        role: z.enum(["agent", "user"]),
        en_text: z.string(),
      })
    )
    .nullable()
    .optional(),
});

export function formatTurnsToTranscript(turns: CallTurn[]): string {
  return turns
    .map((t) => `${t.role === "agent" ? "Interviewer" : "You"}: ${t.text.trim()}`)
    .join("\n");
}

export function normalizeWebhookToCallRecord(
  raw: z.infer<typeof SamvaadWebhookSchema>,
  languageCode = "hi-IN"
): CallRecord {
  const turns: CallTurn[] = (raw.interaction_transcript ?? []).map((t) => ({
    role: t.role,
    text: t.en_text.trim(),
  }));

  return {
    id: `call-${raw.attempt_id}`,
    attemptId: raw.attempt_id,
    createdAt: new Date().toISOString(),
    scheduledFor: new Date().toISOString(),
    status: raw.connectivity_status,
    mode: "live",
    languageCode,
    durationSeconds: raw.duration,
    turns,
    transcriptText: formatTurnsToTranscript(turns),
    failureReason: raw.failure_reason ?? undefined,
  };
}

// In-memory store for recent webhook/simulated call results in the running server session
const sessionCallRecords: CallRecord[] = [];

export function recordSessionCall(record: CallRecord): void {
  const idx = sessionCallRecords.findIndex((c) => c.id === record.id);
  if (idx >= 0) {
    sessionCallRecords[idx] = record;
  } else {
    sessionCallRecords.unshift(record);
    if (sessionCallRecords.length > 25) sessionCallRecords.pop();
  }
}

export function listSessionCalls(): CallRecord[] {
  return [...sessionCallRecords];
}

export function generateAdaptiveFollowUp(turns: CallTurn[]): { reply: string; done: boolean } {
  const userTurns = turns.filter((t) => t.role === "user");
  const lastUser = userTurns[userTurns.length - 1]?.text.trim() ?? "";

  if (userTurns.length === 0) {
    return {
      reply: "Evening! PostMate calling for your 2-minute check-in. Aaj actually kya build, debug, ya learn kiya?",
      done: false,
    };
  }
  if (userTurns.length === 1) {
    const snippet = lastUser.length > 60 ? `${lastUser.slice(0, 57)}…` : lastUser;
    return {
      reply: `Got it ("${snippet}"). Ismein sabse tricky constraint ya surprise kya tha?`,
      done: false,
    };
  }
  if (userTurns.length === 2) {
    return {
      reply: "Nice insight. Dusre builders ke liye ek seedha, practical takeaway kya rakhoge?",
      done: false,
    };
  }
  return {
    reply: "Perfect, wrapping up! Turning our conversation into grounded LinkedIn and X drafts in your Post Inbox now.",
    done: true,
  };
}
