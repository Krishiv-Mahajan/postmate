import {
  applyCallOutcome,
  applyTranscript,
  beginDial,
  claimDueJobs,
  createJob,
  ensureProfile,
  finishJob,
  getInterview,
  insertApiCall,
  recordDial,
  recordDialFailure,
  recordWebhookDelivery,
  releaseJob,
  revertDial,
  type InterviewRow,
  type InterviewStatus,
} from "../db/repo";
import { getDb, nowIso } from "../db/index";
import { checkDnd } from "./phone";
import {
  getVoiceConfig,
  isVoiceConfigured,
  placeInstantOutboundCall,
  fetchAnalyticsTranscript,
  mapCallStatus,
  mapWebhookPayload,
  sha256,
  verifyWebhookSignature,
  type TranscriptTurn,
} from "../voice/client";
import { sanitizeErrorMessage } from "../sarvam/config";

export interface DialResult {
  ok: boolean;
  mode: "live" | "demo";
  status: InterviewStatus;
  attemptId: string | null;
  httpStatus: number;
  note?: string;
  error?: string;
}

export function spendLimitPaise(): number {
  const parsed = Number(process.env.CALL_SPEND_LIMIT_PAISE ?? "1500");
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 1500;
}

export function recordedSpendPaise(): number {
  const row = getDb().prepare("SELECT COALESCE(SUM(cost_paise),0) AS total FROM api_calls").get() as unknown as { total: number };
  return Number(row?.total ?? 0);
}

/**
 * Places exactly one call for one interview row.
 *
 * Order matters: the spend guard runs before the dial, and the status
 * transition to 'dialing' is a conditional UPDATE, so a duplicate click, a
 * duplicate job, or two scheduler ticks can never produce two calls.
 */
export async function dialInterview(params: {
  interviewId: string;
  fetchImpl?: typeof fetch;
  botMessage?: string;
}): Promise<DialResult> {
  const interview = getInterview(params.interviewId);
  if (!interview) {
    return { ok: false, mode: "demo", status: "failed", attemptId: null, httpStatus: 404, error: "Interview not found." };
  }
  if (interview.status !== "scheduled") {
    return {
      ok: false,
      mode: "demo",
      status: interview.status,
      attemptId: interview.attempt_id,
      httpStatus: 409,
      error: `Interview is already ${interview.status}; no second call was placed.`,
    };
  }

  const spend = recordedSpendPaise();
  if (spend >= spendLimitPaise()) {
    return {
      ok: false,
      mode: "demo",
      status: interview.status,
      attemptId: null,
      httpStatus: 402,
      error: `Spend guard: ${spend} paise already recorded against a limit of ${spendLimitPaise()}. Raise CALL_SPEND_LIMIT_PAISE deliberately.`,
    };
  }

  const profile = ensureProfile();
  const targetPhone = interview.call_to_e164 ?? profile.phone_e164;

  // DND is our responsibility, not the carrier's. A blocked number never dials;
  // an unchecked one only dials because a person confirmed the number by hand.
  const dnd = await checkDnd(targetPhone, params.fetchImpl);
  if (dnd.status === "blocked") {
    return {
      ok: false,
      mode: "demo",
      status: interview.status,
      attemptId: null,
      httpStatus: 409,
      error: dnd.note,
    };
  }

  if (!beginDial(interview.id)) {
    const current = getInterview(interview.id);
    return {
      ok: false,
      mode: "demo",
      status: current?.status ?? "dialing",
      attemptId: current?.attempt_id ?? null,
      httpStatus: 409,
      error: "Another dial already claimed this interview; refusing to place a duplicate call.",
    };
  }

  const askAbout = readAskAbout(interview.notes_page_id);
  const agentVariables: Record<string, string> = {
    first_name: profile.name.split(" ")[0] || profile.name,
    language_pref: "Hinglish",
    notes_digest: interview.notes_digest ?? "",
    ask_about: askAbout.length ? askAbout.join(" | ") : "What did you actually work on today?",
  };

  const started = Date.now();
  try {
    const result = await placeInstantOutboundCall({
      userPhone: targetPhone,
      agentVariables,
      metadata: { interview_id: interview.id },
      initialLanguageName: "Hindi",
      initialBotMessage:
        params.botMessage ??
        `Hi ${agentVariables.first_name}, main PostMate ka AI assistant hoon. Do minute hain? Aaj kya kiya, bata do.`,
      fetchImpl: params.fetchImpl,
    });

    if (result.mode === "demo" || !result.attemptId) {
      revertDial(interview.id, result.note ?? "Telephony not configured.");
      insertApiCall({ product: "voice.outbound", ok: false, ms: Date.now() - started, note: "demo mode: not dialled" });
      return {
        ok: false,
        mode: "demo",
        status: "scheduled",
        attemptId: null,
        httpStatus: 202,
        note: result.note,
      };
    }

    recordDial(interview.id, result.attemptId);
    insertApiCall({ product: "voice.outbound", ok: true, ms: Date.now() - started, note: `attempt ${result.attemptId}` });
    return { ok: true, mode: "live", status: "dialing", attemptId: result.attemptId, httpStatus: 200 };
  } catch (err) {
    const message = sanitizeErrorMessage(err, "Call could not be placed");
    recordDialFailure(interview.id, message);
    insertApiCall({ product: "voice.outbound", ok: false, ms: Date.now() - started, note: message });
    return { ok: false, mode: "demo", status: "failed", attemptId: null, httpStatus: 502, error: message };
  }
}

function readAskAbout(notesPageId: string | null): string[] {
  if (!notesPageId) return [];
  const row = getDb().prepare("SELECT ask_about_json FROM note_pages WHERE id = ?").get(notesPageId) as unknown as
    | { ask_about_json: string }
    | undefined;
  if (!row) return [];
  try {
    const parsed = JSON.parse(row.ask_about_json);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export interface WebhookOutcome {
  httpStatus: number;
  body: Record<string, unknown>;
  interviewId?: string;
  needsTranscript?: string | null;
}

/**
 * A webhook is a notification, not trusted content: without a configured secret
 * nothing about the delivery is authenticated, so the transcript is fetched with
 * our own key and matched against the attempt id we recorded when we dialled.
 */
export function handleWebhookDelivery(params: {
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
  nowMs?: number;
}): WebhookOutcome {
  const cfg = getVoiceConfig();
  let verification = "unverified:no-secret-configured";

  // Instant outbound documents no signature, so an unsigned delivery is accepted
  // only when the operator says so explicitly; the attempt id and the Analytics
  // cross-check are what make it trustworthy. Otherwise: refuse.
  const allowUnsigned = process.env.POSTMATE_ALLOW_UNSIGNED_WEBHOOKS === "true";
  if (!cfg.webhookSecret && !allowUnsigned) {
    return {
      httpStatus: 503,
      body: {
        error:
          "No webhook secret configured (VOICE_WEBHOOK_SECRET or SAMVAAD_WEBHOOK_SECRET). Refusing unsigned deliveries; set POSTMATE_ALLOW_UNSIGNED_WEBHOOKS=true only if you accept the attempt-id and Analytics cross-check instead.",
      },
    };
  }

  if (cfg.webhookSecret) {
    const check = verifyWebhookSignature({
      rawBody: params.rawBody,
      signature: params.signature,
      timestamp: params.timestamp,
      secret: cfg.webhookSecret,
      nowMs: params.nowMs,
    });
    if (!check.ok) {
      return { httpStatus: 401, body: { error: `Signature rejected: ${check.reason}` } };
    }
    verification = "hmac";
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(params.rawBody);
  } catch {
    return { httpStatus: 400, body: { error: "Body is not JSON." } };
  }

  const payload = mapWebhookPayload(parsed);
  const interviewId = payload.metadata?.interview_id ?? null;
  if (!interviewId) {
    return {
      httpStatus: 400,
      body: { error: "webhook_config.metadata.interview_id is missing; cannot match this delivery to an interview." },
    };
  }

  const interview = getInterview(interviewId);
  if (!interview) {
    return { httpStatus: 404, body: { error: `No interview ${interviewId} on this server.` } };
  }

  if (interview.attempt_id && payload.attemptId && interview.attempt_id !== payload.attemptId) {
    return {
      httpStatus: 409,
      body: { error: "attempt_id does not match the call we placed for this interview." },
      interviewId,
    };
  }

  const fresh = recordWebhookDelivery({
    interviewId,
    attemptId: payload.attemptId,
    status: payload.status,
    verification,
    rawSha256: sha256(params.rawBody),
  });
  if (!fresh) {
    return { httpStatus: 200, body: { ok: true, duplicate: true }, interviewId };
  }

  const status = mapCallStatus(payload.status);
  applyCallOutcome({
    interviewId,
    status,
    durationS: payload.durationS,
    interactionId: payload.interactionId,
    failureReason: payload.failureReason,
    webhookPayloadJson: params.rawBody,
    finalVariablesJson: payload.finalVariables ? JSON.stringify(payload.finalVariables) : null,
  });

  return { httpStatus: 200, body: { ok: true, status, verification }, interviewId, needsTranscript: payload.interactionId };
}

export interface TranscriptFetchResult {
  ok: boolean;
  turns: TranscriptTurn[];
  language: string | null;
  note?: string;
}

export async function fetchAndStoreTranscript(params: {
  interviewId: string;
  interactionId: string;
  fetchImpl?: typeof fetch;
  attempts?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<TranscriptFetchResult> {
  const attempts = params.attempts ?? 3;
  const sleep = params.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const started = Date.now();

  for (let i = 0; i < attempts; i += 1) {
    try {
      const result = await fetchAnalyticsTranscript({ interactionId: params.interactionId, fetchImpl: params.fetchImpl });
      if (result.turns.length > 0) {
        applyTranscript({
          interviewId: params.interviewId,
          transcriptJson: JSON.stringify(result.turns),
          language: result.language,
          source: "analytics",
        });
        insertApiCall({
          product: "voice.analytics.transcript",
          ok: true,
          ms: Date.now() - started,
          note: `${result.turns.length} turns`,
        });
        return { ok: true, turns: result.turns, language: result.language };
      }
      if (i < attempts - 1) await sleep(2000 * (i + 1));
    } catch (err) {
      if (i === attempts - 1) {
        const message = sanitizeErrorMessage(err, "Transcript fetch failed");
        insertApiCall({ product: "voice.analytics.transcript", ok: false, ms: Date.now() - started, note: message });
        return { ok: false, turns: [], language: null, note: message };
      }
      await sleep(2000 * (i + 1));
    }
  }

  insertApiCall({ product: "voice.analytics.transcript", ok: false, ms: Date.now() - started, note: "no messages yet" });
  return {
    ok: false,
    turns: [],
    language: null,
    note: "Analytics had no messages for this interaction yet; the webhook payload still holds the English fallback.",
  };
}

export interface TickResult {
  claimed: number;
  dialled: Array<{ interviewId: string; ok: boolean; status: string; note?: string }>;
  failed: Array<{ jobId: string; error: string }>;
}

/** One scheduler pass: claim due jobs atomically, then act on each exactly once. */
export async function runSchedulerTick(
  params: { now?: string; limit?: number; fetchImpl?: typeof fetch } = {}
): Promise<TickResult> {
  const now = params.now ?? nowIso();
  const jobs = claimDueJobs(now, params.limit ?? 5);
  const result: TickResult = { claimed: jobs.length, dialled: [], failed: [] };

  for (const job of jobs) {
    try {
      const payload = JSON.parse(job.payload_json || "{}") as { interviewId?: string };
      if (job.kind === "call_scheduler" && payload.interviewId) {
        const dial = await dialInterview({ interviewId: payload.interviewId, fetchImpl: params.fetchImpl });
        result.dialled.push({
          interviewId: payload.interviewId,
          ok: dial.ok,
          status: dial.status,
          note: dial.note ?? dial.error,
        });
        if (dial.ok || dial.httpStatus === 202 || dial.httpStatus === 409) finishJob(job.id);
        else releaseJob(job.id, dial.error ?? "dial failed");
      } else {
        finishJob(job.id);
      }
    } catch (err) {
      const message = sanitizeErrorMessage(err, "Scheduler job failed");
      releaseJob(job.id, message);
      result.failed.push({ jobId: job.id, error: message });
    }
  }

  return result;
}

/** Queue the daily call. Returns the job so the UI can show "next call". */
export function scheduleCallJob(interview: InterviewRow, runAt: string): { id: string } {
  const job = createJob({ kind: "call_scheduler", runAt, payload: { interviewId: interview.id } });
  return { id: job.id };
}

export function voiceStatus(): { configured: boolean; missing: string[] } {
  const cfg = getVoiceConfig();
  return { configured: isVoiceConfigured(cfg), missing: cfg.missing };
}
