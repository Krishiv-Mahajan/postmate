import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildInstantOutboundPayload,
  buildScheduledCampaignPayload,
  getSamvaadConfig,
  getSamvaadProvisioningStatus,
  initiateInstantOutboundCall,
  maskPhoneNumber,
} from "../src/lib/sarvam/samvaad";
import { resetHourlyBudgetForTests } from "../src/lib/sarvam/config";
import { GET as callsStatusGet } from "../src/app/api/calls/status/route";
import { POST as outboundPost } from "../src/app/api/calls/outbound/route";
import { POST as simulatePost } from "../src/app/api/calls/simulate/route";
import { POST as webhookPost } from "../src/app/api/calls/webhook/route";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

function setFullSamvaadEnv() {
  process.env.SAMVAAD_API_KEY = "sk_samvaad_mock_key_123";
  process.env.SAMVAAD_ORG_ID = "org-1";
  process.env.SAMVAAD_WORKSPACE_ID = "ws-1";
  process.env.SAMVAAD_APP_ID = "postmate-interviewer";
  process.env.SAMVAAD_APP_VERSION = "2";
  process.env.SAMVAAD_CONNECTION_ID = "conn-1";
  process.env.SAMVAAD_AGENT_PHONE_NUMBER = "+918040000000";
  process.env.SAMVAAD_WEBHOOK_SECRET = "whsec-mock-secret";
  process.env.SAMVAAD_WEBHOOK_URL = "https://example.com/api/calls/webhook";
}

beforeEach(() => {
  delete process.env.SARVAM_API_KEY;
  delete process.env.SAMVAAD_API_KEY;
  delete process.env.SAMVAAD_ORG_ID;
  delete process.env.SAMVAAD_WORKSPACE_ID;
  delete process.env.SAMVAAD_APP_ID;
  delete process.env.SAMVAAD_CONNECTION_ID;
  delete process.env.SAMVAAD_AGENT_PHONE_NUMBER;
  delete process.env.SAMVAAD_WEBHOOK_SECRET;
  delete process.env.SAMVAAD_WEBHOOK_URL;
  delete process.env.POSTMATE_PUBLIC_DEPLOYMENT;
  delete process.env.POSTMATE_ALLOW_LIVE_PUBLIC;
  resetHourlyBudgetForTests();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
  vi.restoreAllMocks();
});

describe("Samvaad provisioning & outbound safety", () => {
  it("reports setup-required and never calls fetch when provisioning is missing", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;

    const status = getSamvaadProvisioningStatus();
    expect(status.configured).toBe(false);
    expect(status.liveDialingAllowed).toBe(false);
    expect(status.missingFields).toContain("SAMVAAD_API_KEY");

    const res = await initiateInstantOutboundCall({
      userPhoneNumber: "+919876543210",
      optInConfirmed: true,
    });
    expect(res.ok).toBe(false);
    expect(res.status).toBe("setup-required");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requires explicit optInConfirmed=true on POST /api/calls/outbound", async () => {
    const res = await outboundPost(
      new Request("http://localhost/api/calls/outbound", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userPhoneNumber: "+919876543210",
          optInConfirmed: false,
        }),
      })
    );
    expect(res.status).toBe(400);
  });

  it("masks phone numbers and builds documented instant outbound & campaign payloads", () => {
    setFullSamvaadEnv();
    const cfg = getSamvaadConfig();
    expect(maskPhoneNumber("+919876543210")).toBe("•••• 3210");

    const instant = buildInstantOutboundPayload({ cfg, userPhoneNumber: "+919876543210" });
    expect(instant).toEqual({
      app_config: {
        app_id: "postmate-interviewer",
        app_version: 2,
        connection_config: {
          connection_id: "conn-1",
          agent_phone_number: "+918040000000",
        },
      },
      user_config: { user_phone_number: "+919876543210" },
      webhook_config: { url: "https://example.com/api/calls/webhook" },
    });

    const campaign = buildScheduledCampaignPayload({
      cfg,
      callTime: "20:30",
      timezone: "Asia/Kolkata",
      daysOfWeek: ["monday", "wednesday"],
    });
    expect(campaign.allowed_schedule.start_time).toBe("20:30");
    expect(campaign.allowed_schedule.timezone).toBe("Asia/Kolkata");
    expect(campaign.allowed_schedule.days_of_week).toEqual(["monday", "wednesday"]);
  });

  it("calls documented Samvaad instant outbound endpoint only when provisioned", async () => {
    setFullSamvaadEnv();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ attempt_id: "att-42" }), { status: 200 })
    );
    globalThis.fetch = fetchMock;

    const res = await initiateInstantOutboundCall({
      userPhoneNumber: "+919876543210",
      optInConfirmed: true,
    });
    expect(res.ok).toBe(true);
    expect(res.attemptId).toBe("att-42");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://apps.sarvam.ai/api/outbounds/v1/orgs/org-1/workspaces/ws-1/outbounds");
    expect((init.headers as Record<string, string>)["X-API-Key"]).toBe("sk_samvaad_mock_key_123");
  });
});

describe("Samvaad call-completion webhook & simulated interview pipeline", () => {
  it("rejects webhook calls when SAMVAAD_WEBHOOK_SECRET is missing (503) or mismatched (401)", async () => {
    const missing = await webhookPost(
      new Request("http://localhost/api/calls/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attempt_id: "a1" }),
      })
    );
    expect(missing.status).toBe(503);

    process.env.SAMVAAD_WEBHOOK_SECRET = "whsec-mock-secret";
    const badAuth = await webhookPost(
      new Request("http://localhost/api/calls/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-samvaad-webhook-secret": "wrong",
        },
        body: JSON.stringify({ attempt_id: "a1" }),
      })
    );
    expect(badAuth.status).toBe(401);
  });

  it("processes verified Samvaad webhook transcript into non-truncated X and LinkedIn drafts", async () => {
    process.env.SAMVAAD_WEBHOOK_SECRET = "whsec-mock-secret";

    const res = await webhookPost(
      new Request("http://localhost/api/calls/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-samvaad-webhook-secret": "whsec-mock-secret",
        },
        body: JSON.stringify({
          attempt_id: "att-webhook-99",
          status: "completed",
          connectivity_status: "connected",
          duration: 64.5,
          interaction_id: "int-99",
          interaction_transcript: [
            { role: "agent", en_text: "Aaj kya build kiya?" },
            { role: "user", en_text: "Aaj maine Postgres expression index add kiya aur query time 900ms se 18ms aa gaya." },
            { role: "agent", en_text: "Ek takeaway?" },
            { role: "user", en_text: "Always read EXPLAIN before rewriting the architecture." },
          ],
        }),
      })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.callRecord.status).toBe("connected");
    expect(json.drafts).toHaveLength(4);

    const xDrafts = json.drafts.filter((d: { platform: string }) => d.platform === "x");
    expect(xDrafts.length).toBe(2);
    for (const xd of xDrafts) {
      expect(xd.content.length).toBeLessThanOrEqual(270);
      expect(xd.content.endsWith("…")).toBe(false);
    }

    const statusRes = await callsStatusGet();
    const statusJson = await statusRes.json();
    expect(statusJson.recentCalls.some((c: { attemptId?: string }) => c.attemptId === "att-webhook-99")).toBe(true);
  });

  it("supports adaptive two-way simulated interview turns and completion", async () => {
    const turnRes = await simulatePost(
      new Request("http://localhost/api/calls/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "turn",
          turns: [
            { role: "agent", text: "Aaj kya build kiya?" },
            { role: "user", text: "Aaj maine Samvaad webhook adapter test kiya." },
          ],
        }),
      })
    );
    expect(turnRes.status).toBe(200);
    const turnJson = await turnRes.json();
    expect(turnJson.reply).toContain("Samvaad webhook adapter");

    const completeRes = await simulatePost(
      new Request("http://localhost/api/calls/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "complete",
          languageCode: "hi-IN",
          tone: "hinglish-authentic",
        }),
      })
    );
    expect(completeRes.status).toBe(200);
    const completeJson = await completeRes.json();
    expect(completeJson.callRecord.status).toBe("simulated");
    expect(completeJson.drafts).toHaveLength(4);
    for (const xd of completeJson.drafts.filter((d: { platform: string }) => d.platform === "x")) {
      expect(xd.content.length).toBeLessThanOrEqual(270);
      expect(xd.content.endsWith("…")).toBe(false);
    }
  });
});
