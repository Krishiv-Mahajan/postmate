import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeIndianMobile } from "../src/lib/calls/phone";
import { POST as outboundPost } from "../src/app/api/calls/outbound/route";

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

beforeEach(() => {
  delete process.env.VOICE_AGENTS_API_KEY;
  delete process.env.DND_LOOKUP_URL;
  delete process.env.POSTMATE_SCHEDULER_ARMED;
  globalThis.fetch = vi.fn();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
  vi.restoreAllMocks();
});

const body = (payload: Record<string, unknown>) =>
  new Request("http://localhost/api/calls/outbound", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

describe("the number a person types", () => {
  it("normalises the ways an Indian mobile gets written", () => {
    expect(normalizeIndianMobile("+919876543210").e164).toBe("+919876543210");
    expect(normalizeIndianMobile("9876543210").e164).toBe("+919876543210");
    expect(normalizeIndianMobile("09876543210").e164).toBe("+919876543210");
    expect(normalizeIndianMobile("91 98765 43210").e164).toBe("+919876543210");
    expect(normalizeIndianMobile("+91 98765-43210").e164).toBe("+919876543210");
  });

  it("refuses anything that is not an Indian mobile", () => {
    expect(normalizeIndianMobile("").ok).toBe(false);
    expect(normalizeIndianMobile("12345").ok).toBe(false);
    expect(normalizeIndianMobile("+14155550123").ok).toBe(false);
    expect(normalizeIndianMobile("1234567890").ok).toBe(false); // does not start 6-9
  });
});

describe("the call entry point", () => {
  it("queues a future call and dials nothing", async () => {
    process.env.POSTMATE_SCHEDULER_ARMED = "true";
    const at = new Date(Date.now() + 30 * 60_000).toISOString();
    const res = await outboundPost(body({ optInConfirmed: true, phone: "+919876543210", scheduledFor: at, dndAcknowledged: true }));
    const json = (await res.json()) as { mode: string; status: string; jobId: string; to: string };
    expect(res.status).toBe(202);
    expect(json.mode).toBe("scheduled");
    expect(json.status).toBe("scheduled");
    expect(json.jobId).toBeTruthy();
    expect(json.to).toBe("+919876543210");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("refuses to queue a call when no tick is armed to fire it", async () => {
    const at = new Date(Date.now() + 30 * 60_000).toISOString();
    const res = await outboundPost(body({ optInConfirmed: true, phone: "+919876543210", scheduledFor: at, dndAcknowledged: true }));
    expect(res.status).toBe(409);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("refuses a number without the do-not-disturb confirmation", async () => {
    const res = await outboundPost(body({ optInConfirmed: true, phone: "+919876543210" }));
    expect(res.status).toBe(400);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("refuses a number that is not an Indian mobile", async () => {
    const res = await outboundPost(body({ optInConfirmed: true, phone: "+14155550123", dndAcknowledged: true }));
    expect(res.status).toBe(400);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("still requires the caller to say the person agreed", async () => {
    const res = await outboundPost(body({ phone: "+919876543210", dndAcknowledged: true }));
    expect(res.status).toBe(400);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
