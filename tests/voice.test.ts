import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchAnalyticsTranscript,
  getVoiceConfig,
  mapCallStatus,
  mapWebhookPayload,
  placeInstantOutboundCall,
  verifyWebhookSignature,
} from "../src/lib/voice/client";
import { createHmac } from "node:crypto";

const originalEnv = { ...process.env };

function configureVoice(): void {
  process.env.VOICE_AGENTS_API_KEY = "sk_voice_test_key_123456";
  process.env.VOICE_ORG_ID = "org_test";
  process.env.VOICE_WORKSPACE_ID = "ws_test";
  process.env.VOICE_APP_ID = "app_test";
  process.env.VOICE_CONNECTION_ID = "conn_test";
  process.env.VOICE_AGENT_NUMBER = "+911111111111";
  process.env.PUBLIC_BASE_URL = "https://postmate.test";
}

beforeEach(() => {
  for (const key of [
    "VOICE_AGENTS_API_KEY",
    "VOICE_ORG_ID",
    "VOICE_WORKSPACE_ID",
    "VOICE_APP_ID",
    "VOICE_CONNECTION_ID",
    "VOICE_AGENT_NUMBER",
    "PUBLIC_BASE_URL",
    "VOICE_WEBHOOK_SECRET",
  ]) {
    delete process.env[key];
  }
});

afterEach(() => {
  process.env = { ...originalEnv };
  vi.restoreAllMocks();
});

describe("getVoiceConfig", () => {
  it("lists every missing variable and refuses to pretend a call is possible", () => {
    const cfg = getVoiceConfig();
    expect(cfg.apiKey).toBeNull();
    expect(cfg.missing).toContain("VOICE_AGENTS_API_KEY");
    expect(cfg.missing).toContain("PUBLIC_BASE_URL");
  });
});

describe("placeInstantOutboundCall", () => {
  it("returns demo mode and no attempt id when telephony is not configured", async () => {
    const result = await placeInstantOutboundCall({
      userPhone: "+917009113925",
      agentVariables: { first_name: "Krishiv" },
      metadata: { interview_id: "i-1" },
    });
    expect(result.mode).toBe("demo");
    expect(result.attemptId).toBeNull();
    expect(result.note).toContain("No call was placed");
  });

  it("posts the documented instant-outbound body and returns the attempt id", async () => {
    configureVoice();
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ attempt_id: "attempt_abc" }), { status: 200 })
    );

    const result = await placeInstantOutboundCall({
      userPhone: "+917009113925",
      agentVariables: { notes_digest: "leader election flapping" },
      metadata: { interview_id: "i-1" },
      initialLanguageName: "Hindi",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result.attemptId).toBe("attempt_abc");
    expect(result.mode).toBe("live");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://apps.sarvam.ai/api/outbounds/v1/orgs/org_test/workspaces/ws_test/outbounds");
    const headers = init.headers as Record<string, string>;
    expect(headers["X-API-Key"]).toBe("sk_voice_test_key_123456");
    const body = JSON.parse(String(init.body));
    expect(body.user_config.user_phone_number).toBe("+917009113925");
    expect(body.webhook_config.url).toBe("https://postmate.test/api/calls/webhook");
    expect(body.webhook_config.metadata.interview_id).toBe("i-1");
    expect(body.app_config.agent_variables.notes_digest).toBe("leader election flapping");
  });

  it("explains an empty balance instead of retrying blindly", async () => {
    configureVoice();
    const fetchImpl = vi.fn(async () => new Response("payment required", { status: 402 }));
    await expect(
      placeInstantOutboundCall({
        userPhone: "+917009113925",
        agentVariables: {},
        metadata: {},
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).rejects.toThrow(/402/);
  });

  it("refuses to invent an attempt id when the response has none", async () => {
    configureVoice();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await expect(
      placeInstantOutboundCall({
        userPhone: "+917009113925",
        agentVariables: {},
        metadata: {},
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).rejects.toThrow(/no attempt_id/);
  });
});

describe("fetchAnalyticsTranscript", () => {
  it("encodes the interaction id and returns original-language turns", async () => {
    configureVoice();
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          interaction_id: "20261007/abc",
          messages: [
            { turn_id: "t1", role: "assistant", content: "Aaj kya kiya?", language_name: "Hindi" },
            { turn_id: "t2", role: "user", content: "Leader election fix kiya.", language_name: "Hindi" },
          ],
        }),
        { status: 200 }
      )
    );

    const result = await fetchAnalyticsTranscript({
      interactionId: "20261007/abc-def",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result.turns).toHaveLength(2);
    expect(result.language).toBe("Hindi");
    const [url] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("transcripts/20261007%2Fabc-def");
  });

  it("treats an empty messages array as 'not ready yet', not as a transcript", async () => {
    configureVoice();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ messages: [] }), { status: 200 }));
    const result = await fetchAnalyticsTranscript({
      interactionId: "20261007/abc",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.turns).toEqual([]);
    expect(result.note).toContain("no messages");
  });
});

describe("verifyWebhookSignature", () => {
  const secret = "whsec_test_secret";
  const body = JSON.stringify({ attempt_id: "a1", status: "connected" });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");

  it("accepts a correct hmac", () => {
    expect(
      verifyWebhookSignature({ rawBody: body, signature, timestamp, secret }).ok
    ).toBe(true);
  });

  it("accepts the sha256= prefix form", () => {
    expect(
      verifyWebhookSignature({ rawBody: body, signature: `sha256=${signature}`, timestamp, secret }).ok
    ).toBe(true);
  });

  it("rejects a tampered body", () => {
    const result = verifyWebhookSignature({
      rawBody: body.replace("connected", "no_answer"),
      signature,
      timestamp,
      secret,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("signature mismatch");
  });

  it("rejects a stale timestamp", () => {
    const old = String(Math.floor(Date.now() / 1000) - 3600);
    const oldSig = createHmac("sha256", secret).update(`${old}.${body}`).digest("hex");
    const result = verifyWebhookSignature({ rawBody: body, signature: oldSig, timestamp: old, secret });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("tolerance");
  });

  it("says plainly that no signature is possible without a secret", () => {
    const result = verifyWebhookSignature({ rawBody: body, signature, timestamp, secret: null });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("no webhook secret");
  });
});

describe("mapWebhookPayload", () => {
  it("reads the documented fields and keeps metadata", () => {
    const payload = mapWebhookPayload({
      attempt_id: "a1",
      status: "no_answer",
      duration: null,
      interaction_id: "20261007/abc",
      failure_reason: "exotel: Phone number is registered under TRAI NDNC",
      final_agent_variables: { mood: "rushed" },
      interaction_transcript: [{ role: "user", en_text: "Haan bolo" }],
      webhook_config: { metadata: { interview_id: "i-1" } },
    });
    expect(payload.status).toBe("no_answer");
    expect(payload.metadata.interview_id).toBe("i-1");
    expect(payload.transcriptTurns[0].text).toBe("Haan bolo");
    expect(payload.failureReason).toContain("NDNC");
  });

  it("maps statuses to the interview states the UI shows", () => {
    expect(mapCallStatus("connected")).toBe("connected");
    expect(mapCallStatus("no_answer")).toBe("no_answer");
    expect(mapCallStatus("busy")).toBe("busy");
    expect(mapCallStatus("weird")).toBe("failed");
  });
});
