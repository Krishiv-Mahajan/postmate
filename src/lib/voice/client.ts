import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isRealSecret, sanitizeErrorMessage } from "../sarvam/config";

export interface VoiceAgentConfig {
  apiKey: string | null;
  outboundBaseUrl: string;
  analyticsBaseUrl: string;
  orgId: string | null;
  workspaceId: string | null;
  appId: string | null;
  appVersion: number;
  connectionId: string | null;
  agentNumber: string | null;
  publicBaseUrl: string | null;
  webhookSecret: string | null;
  missing: string[];
}

const OUTBOUND_TIMEOUT_MS = 20_000;
const ANALYTICS_TIMEOUT_MS = 15_000;

export function getVoiceConfig(): VoiceAgentConfig {
  const apiKey = isRealSecret(process.env.VOICE_AGENTS_API_KEY);
  const orgId = process.env.VOICE_ORG_ID?.trim() || null;
  const workspaceId = process.env.VOICE_WORKSPACE_ID?.trim() || null;
  const appId = process.env.VOICE_APP_ID?.trim() || null;
  const connectionId = process.env.VOICE_CONNECTION_ID?.trim() || null;
  const agentNumber = process.env.VOICE_AGENT_NUMBER?.trim() || null;
  const publicBaseUrl = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, "") || null;

  const missing: string[] = [];
  if (!apiKey) missing.push("VOICE_AGENTS_API_KEY");
  if (!orgId) missing.push("VOICE_ORG_ID");
  if (!workspaceId) missing.push("VOICE_WORKSPACE_ID");
  if (!appId) missing.push("VOICE_APP_ID");
  if (!connectionId) missing.push("VOICE_CONNECTION_ID");
  if (!agentNumber) missing.push("VOICE_AGENT_NUMBER");
  if (!publicBaseUrl) missing.push("PUBLIC_BASE_URL");

  const version = Number(process.env.VOICE_APP_VERSION ?? "1");

  return {
    apiKey,
    outboundBaseUrl: (process.env.VOICE_OUTBOUND_BASE_URL || "https://apps.sarvam.ai/api/outbounds").replace(/\/+$/, ""),
    analyticsBaseUrl: (process.env.VOICE_ANALYTICS_BASE_URL || "https://apps.sarvam.ai/api/analytics").replace(/\/+$/, ""),
    orgId,
    workspaceId,
    appId,
    appVersion: Number.isFinite(version) && version > 0 ? version : 1,
    connectionId,
    agentNumber,
    publicBaseUrl,
    webhookSecret: isRealSecret(process.env.VOICE_WEBHOOK_SECRET ?? process.env.SAMVAAD_WEBHOOK_SECRET),
    missing,
  };
}

export function isVoiceConfigured(cfg = getVoiceConfig()): boolean {
  return cfg.missing.length === 0;
}

export interface PlaceCallParams {
  userPhone: string;
  agentVariables: Record<string, string>;
  metadata: Record<string, string>;
  initialLanguageName?: string;
  initialBotMessage?: string;
  fetchImpl?: typeof fetch;
}

export interface PlaceCallResult {
  mode: "live" | "demo";
  attemptId: string | null;
  httpStatus: number | null;
  ms: number;
  note?: string;
}

/**
 * Instant outbound. The docs state the call is placed right away and there is no
 * `scheduled_for` field, which is exactly why the schedule lives in our own
 * `jobs` table and this is only ever called once a row is due.
 */
export async function placeInstantOutboundCall(params: PlaceCallParams): Promise<PlaceCallResult> {
  const cfg = getVoiceConfig();
  if (!isVoiceConfigured(cfg)) {
    return {
      mode: "demo",
      attemptId: null,
      httpStatus: null,
      ms: 0,
      note: `Telephony not configured (missing: ${cfg.missing.join(", ")}). No call was placed and no attempt id was invented.`,
    };
  }

  const url = `${cfg.outboundBaseUrl}/v1/orgs/${cfg.orgId}/workspaces/${cfg.workspaceId}/outbounds`;
  const body = {
    app_config: {
      app_id: cfg.appId,
      app_version: cfg.appVersion,
      connection_config: {
        connection_id: cfg.connectionId,
        agent_phone_number: cfg.agentNumber,
      },
      agent_variables: params.agentVariables,
      app_overrides: {
        ...(params.initialLanguageName ? { initial_language_name: params.initialLanguageName } : {}),
        ...(params.initialBotMessage ? { initial_bot_message: params.initialBotMessage } : {}),
      },
    },
    user_config: { user_phone_number: params.userPhone },
    webhook_config: {
      url: `${cfg.publicBaseUrl}/api/calls/webhook`,
      metadata: params.metadata,
    },
  };

  const started = Date.now();
  const doFetch = params.fetchImpl ?? fetch;
  const res = await doFetch(url, {
    method: "POST",
    headers: { "X-API-Key": cfg.apiKey as string, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
  });
  const ms = Date.now() - started;
  const text = await res.text().catch(() => "");

  if (!res.ok) {
    const hint =
      res.status === 402
        ? "Balance is empty (402). Retrying will not help until credits are topped up."
        : res.status === 429
          ? `Rate limited (429). Retry-After: ${res.headers.get("retry-after") ?? "not sent"}.`
          : sanitizeErrorMessage(text, "Outbound call request failed");
    throw new Error(`Instant outbound failed (${res.status}): ${hint}`);
  }

  let attemptId: string | null = null;
  try {
    const json = JSON.parse(text) as { attempt_id?: string };
    attemptId = json.attempt_id ?? null;
  } catch {
    attemptId = null;
  }

  if (!attemptId) {
    throw new Error("Instant outbound returned no attempt_id; treating the call as unplaced rather than guessing.");
  }

  return { mode: "live", attemptId, httpStatus: res.status, ms };
}

export interface TranscriptTurn {
  turnId: string;
  role: "agent" | "user";
  text: string;
  language: string | null;
}

export interface TranscriptResult {
  mode: "live" | "demo";
  turns: TranscriptTurn[];
  language: string | null;
  httpStatus: number | null;
  note?: string;
}

/**
 * The webhook transcript is English-only (documented), and this product's whole
 * claim is that it does not rewrite the person. So the transcript that the app
 * shows and grounds against comes from Analytics, in the language actually
 * spoken.
 */
export async function fetchAnalyticsTranscript(params: {
  interactionId: string;
  fetchImpl?: typeof fetch;
}): Promise<TranscriptResult> {
  const cfg = getVoiceConfig();
  if (!cfg.apiKey || !cfg.orgId || !cfg.workspaceId || !cfg.appId) {
    return {
      mode: "demo",
      turns: [],
      language: null,
      httpStatus: null,
      note: `Analytics transcript needs VOICE_AGENTS_API_KEY, VOICE_ORG_ID, VOICE_WORKSPACE_ID and VOICE_APP_ID (missing: ${cfg.missing.join(", ")}).`,
    };
  }

  const encoded = params.interactionId.split("/").map(encodeURIComponent).join("%2F");
  const url = `${cfg.analyticsBaseUrl}/v1/${cfg.orgId}/${cfg.workspaceId}/${cfg.appId}/transcripts/${encoded}`;
  const doFetch = params.fetchImpl ?? fetch;
  const res = await doFetch(url, {
    method: "GET",
    headers: { "X-API-Key": cfg.apiKey },
    signal: AbortSignal.timeout(ANALYTICS_TIMEOUT_MS),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Analytics transcript failed (${res.status}): ${sanitizeErrorMessage(text, "Transcript fetch failed")}`);
  }

  const json = (await res.json().catch(() => ({}))) as {
    messages?: Array<{ turn_id?: string; role?: string; content?: string; language_name?: string }>;
  };
  const messages = json.messages ?? [];

  // Documented behaviour: an unknown interaction id returns 200 with an empty
  // messages array, so the array is the check, not the status code.
  if (messages.length === 0) {
    return {
      mode: "live",
      turns: [],
      language: null,
      httpStatus: res.status,
      note: "Analytics returned no messages yet for this interaction id; the transcript may still be processing.",
    };
  }

  const turns: TranscriptTurn[] = messages.map((m, index) => ({
    turnId: m.turn_id ?? `turn-${index + 1}`,
    role: m.role === "user" ? "user" : "agent",
    text: (m.content ?? "").trim(),
    language: m.language_name ?? null,
  }));

  const language = turns.find((t) => t.role === "user" && t.language)?.language ?? null;
  return { mode: "live", turns, language, httpStatus: res.status };
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/**
 * Saved-webhook HMAC scheme: HMAC-SHA256 over `{timestamp}.{raw body}` with the
 * `whsec_` secret. Instant outbound documents only `url` + `metadata`, so this
 * is used when a secret is configured, and the call is otherwise verified by
 * fetching the transcript with our own key.
 */
export function verifyWebhookSignature(params: {
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
  secret: string | null;
  nowMs?: number;
  toleranceSeconds?: number;
}): { ok: boolean; reason: string } {
  const { rawBody, signature, timestamp, secret } = params;
  const tolerance = params.toleranceSeconds ?? 300;
  const nowMs = params.nowMs ?? Date.now();

  if (!secret) return { ok: false, reason: "no webhook secret configured" };
  if (!signature) return { ok: false, reason: "missing Sarvam-Signature header" };
  if (!timestamp) return { ok: false, reason: "missing Sarvam-Timestamp header" };

  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds)) return { ok: false, reason: "Sarvam-Timestamp is not a number" };
  if (Math.abs(nowMs / 1000 - seconds) > tolerance) {
    return { ok: false, reason: `timestamp outside ${tolerance}s tolerance` };
  }

  const provided = signature.replace(/^sha256=/i, "").trim().toLowerCase();
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  if (provided.length !== expected.length) return { ok: false, reason: "signature length mismatch" };
  const ok = timingSafeEqual(Buffer.from(provided, "utf8"), Buffer.from(expected, "utf8"));
  return ok ? { ok: true, reason: "hmac verified" } : { ok: false, reason: "signature mismatch" };
}

export interface WebhookPayload {
  attemptId: string | null;
  status: string | null;
  durationS: number | null;
  interactionId: string | null;
  failureReason: string | null;
  finalVariables: Record<string, unknown> | null;
  transcriptTurns: Array<{ role: string; text: string }>;
  metadata: Record<string, string>;
}

export function mapWebhookPayload(raw: unknown): WebhookPayload {
  const body = (raw ?? {}) as Record<string, unknown>;
  const webhookConfig = (body.webhook_config ?? {}) as Record<string, unknown>;
  const metadata = (webhookConfig.metadata ?? {}) as Record<string, string>;
  const transcript = Array.isArray(body.interaction_transcript) ? body.interaction_transcript : [];

  return {
    attemptId: typeof body.attempt_id === "string" ? body.attempt_id : null,
    status: typeof body.status === "string" ? body.status : null,
    durationS: typeof body.duration === "number" ? body.duration : null,
    interactionId: typeof body.interaction_id === "string" ? body.interaction_id : null,
    failureReason: typeof body.failure_reason === "string" ? body.failure_reason : null,
    finalVariables: (body.final_agent_variables ?? null) as Record<string, unknown> | null,
    transcriptTurns: transcript.map((turn) => {
      const t = turn as Record<string, unknown>;
      return {
        role: typeof t.role === "string" ? t.role : "unknown",
        text: typeof t.en_text === "string" ? t.en_text : "",
      };
    }),
    metadata,
  };
}

export function mapCallStatus(status: string | null): "connected" | "no_answer" | "busy" | "failed" | "done" {
  switch (status) {
    case "connected":
    case "completed":
    case "done":
      return status === "connected" ? "connected" : "done";
    case "no_answer":
      return "no_answer";
    case "busy":
      return "busy";
    default:
      return "failed";
  }
}
