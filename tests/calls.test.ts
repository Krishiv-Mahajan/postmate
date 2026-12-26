import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { resetDbForTests } from "../src/lib/db/index";
import {
  beginDial,
  claimDueJobs,
  createInterview,
  createJob,
  ensureProfile,
  getInterview,
  recordDial,
} from "../src/lib/db/repo";
import { dialInterview, handleWebhookDelivery, runSchedulerTick } from "../src/lib/calls/service";
import { nextOccurrence } from "../src/lib/time/next-call";
import { flattenBlocks } from "../src/lib/notes/parse";

const VOICE_ENV = [
  "VOICE_AGENTS_API_KEY",
  "VOICE_ORG_ID",
  "VOICE_WORKSPACE_ID",
  "VOICE_APP_ID",
  "VOICE_CONNECTION_ID",
  "VOICE_AGENT_NUMBER",
  "PUBLIC_BASE_URL",
  "VOICE_WEBHOOK_SECRET",
  "SARVAM_API_KEY",
];

function clearVoiceEnv(): void {
  for (const key of VOICE_ENV) delete process.env[key];
}

function configureVoice(): void {
  process.env.VOICE_AGENTS_API_KEY = "sk_voice_test_key_123456";
  process.env.VOICE_ORG_ID = "org_test";
  process.env.VOICE_WORKSPACE_ID = "ws_test";
  process.env.VOICE_APP_ID = "app_test";
  process.env.VOICE_CONNECTION_ID = "conn_test";
  process.env.VOICE_AGENT_NUMBER = "+911111111111";
  process.env.PUBLIC_BASE_URL = "https://postmate.test";
}

function seedInterview(): string {
  const profile = ensureProfile({ phone_e164: "+917009113925" });
  const { interview } = createInterview({
    profileId: profile.id,
    scheduledFor: new Date().toISOString(),
  });
  return interview.id;
}

beforeEach(() => {
  process.env.POSTMATE_DB_PATH = path.join(os.tmpdir(), `postmate-test-${randomUUID()}.db`);
  process.env.POSTMATE_ALLOW_UNSIGNED_WEBHOOKS = "true";
  resetDbForTests();
  clearVoiceEnv();
});

afterEach(() => {
  resetDbForTests();
  vi.restoreAllMocks();
});

describe("schedule storage", () => {
  it("creates one interview per profile and slot, not two", () => {
    const profile = ensureProfile();
    const slot = "2026-12-27T15:30:00.000Z";
    const first = createInterview({ profileId: profile.id, scheduledFor: slot });
    const second = createInterview({ profileId: profile.id, scheduledFor: slot });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.interview.id).toBe(first.interview.id);
  });

  it("claims each due job exactly once", () => {
    const due = new Date(Date.now() - 60_000).toISOString();
    createJob({ kind: "call_scheduler", runAt: due, payload: { interviewId: "a" } });
    createJob({ kind: "call_scheduler", runAt: due, payload: { interviewId: "b" } });

    const firstPass = claimDueJobs(new Date().toISOString(), 10);
    const secondPass = claimDueJobs(new Date().toISOString(), 10);
    expect(firstPass).toHaveLength(2);
    expect(secondPass).toHaveLength(0);
  });

  it("does not claim a job that is not due yet", () => {
    createJob({ kind: "call_scheduler", runAt: new Date(Date.now() + 600_000).toISOString() });
    expect(claimDueJobs(new Date().toISOString(), 10)).toHaveLength(0);
  });

  it("lets a call leave 'scheduled' only once", () => {
    const id = seedInterview();
    expect(beginDial(id)).toBe(true);
    expect(beginDial(id)).toBe(false);
  });
});

describe("dialInterview", () => {
  it("refuses a second dial for the same interview", async () => {
    configureVoice();
    const id = seedInterview();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ attempt_id: "attempt_1" }), { status: 200 }));

    const first = await dialInterview({ interviewId: id, fetchImpl: fetchImpl as unknown as typeof fetch });
    const second = await dialInterview({ interviewId: id, fetchImpl: fetchImpl as unknown as typeof fetch });

    expect(first.ok).toBe(true);
    expect(first.status).toBe("dialing");
    expect(second.ok).toBe(false);
    expect(second.httpStatus).toBe(409);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("reports demo mode honestly and leaves the row scheduled when telephony is missing", async () => {
    const id = seedInterview();
    const result = await dialInterview({ interviewId: id });
    expect(result.mode).toBe("demo");
    expect(result.httpStatus).toBe(202);
    expect(result.attemptId).toBeNull();
    expect(result.note).toContain("No call was placed");
    expect(getInterview(id)?.status).toBe("scheduled");
  });

  it("stops dialling when the spend guard is reached", async () => {
    configureVoice();
    process.env.CALL_SPEND_LIMIT_PAISE = "1";
    const { insertApiCall } = await import("../src/lib/db/repo");
    insertApiCall({ product: "test", ok: true, ms: 1, costPaise: 500 });
    const id = seedInterview();
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const result = await dialInterview({ interviewId: id, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result.httpStatus).toBe(402);
    expect(fetchImpl).not.toHaveBeenCalled();
    delete process.env.CALL_SPEND_LIMIT_PAISE;
  });
});

describe("webhook", () => {
  it("accepts a known delivery once and ignores the repeat", () => {
    const id = seedInterview();
    recordDial(id, "attempt_1");
    const rawBody = JSON.stringify({
      attempt_id: "attempt_1",
      status: "connected",
      duration: 214,
      interaction_id: "20261226/abc",
      webhook_config: { metadata: { interview_id: id } },
    });

    const first = handleWebhookDelivery({ rawBody, signature: null, timestamp: null });
    const second = handleWebhookDelivery({ rawBody, signature: null, timestamp: null });

    expect(first.httpStatus).toBe(200);
    expect(second.body.duplicate).toBe(true);
    const row = getInterview(id);
    expect(row?.status).toBe("connected");
    expect(row?.duration_s).toBe(214);
    expect(row?.interaction_id).toBe("20261226/abc");
  });

  it("rejects a delivery for an interview it never created", () => {
    const rawBody = JSON.stringify({
      attempt_id: "attempt_x",
      status: "connected",
      webhook_config: { metadata: { interview_id: "not-mine" } },
    });
    const result = handleWebhookDelivery({ rawBody, signature: null, timestamp: null });
    expect(result.httpStatus).toBe(404);
  });

  it("rejects an attempt id that does not match the call we placed", () => {
    const id = seedInterview();
    recordDial(id, "attempt_ours");
    const rawBody = JSON.stringify({
      attempt_id: "attempt_someone_else",
      status: "connected",
      webhook_config: { metadata: { interview_id: id } },
    });
    const result = handleWebhookDelivery({ rawBody, signature: null, timestamp: null });
    expect(result.httpStatus).toBe(409);
  });

  it("requires a valid signature when a secret is configured", () => {
    process.env.VOICE_WEBHOOK_SECRET = "whsec_test";
    const id = seedInterview();
    const rawBody = JSON.stringify({
      attempt_id: "attempt_1",
      status: "no_answer",
      webhook_config: { metadata: { interview_id: id } },
    });
    const unsigned = handleWebhookDelivery({ rawBody, signature: null, timestamp: null });
    expect(unsigned.httpStatus).toBe(401);
    expect(String(unsigned.body.error)).toContain("Signature rejected");
  });
});

describe("runSchedulerTick", () => {
  it("dials each due interview once, even across two ticks", async () => {
    configureVoice();
    const id = seedInterview();
    createJob({ kind: "call_scheduler", runAt: new Date(Date.now() - 1000).toISOString(), payload: { interviewId: id } });
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ attempt_id: "attempt_tick" }), { status: 200 }));

    const first = await runSchedulerTick({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const second = await runSchedulerTick({ fetchImpl: fetchImpl as unknown as typeof fetch });

    expect(first.claimed).toBe(1);
    expect(first.dialled[0].ok).toBe(true);
    expect(second.claimed).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("nextOccurrence", () => {
  it("resolves 21:00 Asia/Kolkata to 15:30 UTC the same day", () => {
    const next = nextOccurrence("21:00", "Asia/Kolkata", new Date("2026-12-26T10:00:00Z"));
    expect(next.toISOString()).toBe("2026-12-26T15:30:00.000Z");
  });

  it("rolls to the next day once the time has passed", () => {
    const next = nextOccurrence("21:00", "Asia/Kolkata", new Date("2026-12-26T16:00:00Z"));
    expect(next.toISOString()).toBe("2026-12-27T15:30:00.000Z");
  });

  it("rejects a malformed clock instead of guessing", () => {
    expect(() => nextOccurrence("9pm", "Asia/Kolkata")).toThrow(/HH:MM/);
  });
});

describe("flattenBlocks", () => {
  it("rebuilds the page in reading order across pages", () => {
    const blocks = flattenBlocks({
      documents: [
        {
          pages: [
            {
              page_num: 2,
              blocks: [{ block_id: "b2", text: "second page", layout_tag: "text", reading_order: 1 }],
            },
            {
              page_num: 1,
              blocks: [
                { block_id: "b1b", text: "line two", layout_tag: "text", reading_order: 2 },
                { block_id: "b1a", text: "line one", layout_tag: "title", reading_order: 1 },
              ],
            },
          ],
        },
      ],
    });
    expect(blocks.map((b) => b.text)).toEqual(["line one", "line two", "second page"]);
  });
});
