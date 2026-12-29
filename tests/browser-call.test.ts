import { beforeEach, describe, expect, it } from "vitest";
import { POST as sessionPost } from "../src/app/api/voice/session/route";
import { POST as turnPost } from "../src/app/api/voice/turn/route";
import { getInterview, listDrafts } from "../src/lib/db/repo";
import { buildSourcesForInterview } from "../src/lib/grounding/sources";
import { durationSeconds, openingQuestion } from "../src/lib/voice/interviewer";

const originalKey = process.env.SARVAM_API_KEY;

beforeEach(() => {
  // The browser-call tests run in demo mode: no model calls, deterministic reply.
  delete process.env.SARVAM_API_KEY;
});

if (originalKey !== undefined) process.env.SARVAM_API_KEY = originalKey;

describe("browser call", () => {
  it("opens with the written page when there is one", () => {
    expect(openingQuestion("leader election flapping. heartbeat 400ms")).toContain("leader election flapping");
    expect(openingQuestion(null)).toContain("Aaj ka din");
  });

  it("estimates a duration from what was actually said", () => {
    expect(durationSeconds([{ role: "user", text: "a b c d e f g h i j" }])).toBe(30);
    const long = "word ".repeat(200);
    expect(durationSeconds([{ role: "user", text: long }])).toBeGreaterThan(60);
  });

  it("answers a turn in demo mode without calling a model", async () => {
    const res = await turnPost(
      new Request("http://localhost/api/voice/turn", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ turns: [{ role: "user", text: "Aaj maine PostMate pe kaam kiya." }] }),
      })
    );
    const json = (await res.json()) as { reply: string; mode: string };
    expect(res.status).toBe(200);
    expect(json.mode).toBe("demo");
    expect(json.reply.length).toBeGreaterThan(10);
  });

  it("stores a finished browser conversation as an interview the draft pipeline can read", async () => {
    const turns = [
      { role: "agent" as const, text: "Aaj ka din kaisa raha?" },
      { role: "user" as const, text: "Aaj maine PostMate ka browser call banaya, mic se." },
      { role: "agent" as const, text: "Aur usme kya mushkil thi?" },
      { role: "user" as const, text: "MediaRecorder ka permission flow samajhna." },
    ];
    const res = await sessionPost(
      new Request("http://localhost/api/voice/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ turns, language: "hi-IN" }),
      })
    );
    const json = (await res.json()) as { interviewId: string; sources: number };
    expect(res.status).toBe(200);
    expect(json.interviewId).toBeTruthy();

    const stored = getInterview(json.interviewId);
    expect(stored?.transcript_source).toBe("browser");
    expect(stored?.status).toBe("done");
    expect(stored?.duration_s).toBeGreaterThan(0);

    const sources = buildSourcesForInterview(stored!);
    // Only the person's turns become sources, exactly like a phone transcript.
    expect(sources.length).toBe(2);
    expect(sources[0].text).toContain("browser call banaya");
    expect(listDrafts(json.interviewId)).toHaveLength(0);
  });

  it("refuses a session where the person never spoke", async () => {
    const res = await sessionPost(
      new Request("http://localhost/api/voice/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ turns: [{ role: "agent", text: "hello?" }, { role: "agent", text: "hello?" }] }),
      })
    );
    expect(res.status).toBe(400);
  });
});

describe("durable mirror", () => {
  it("is a no-op when no Postgres store is configured", async () => {
    const { remoteEnabled, hydrateFromRemote, mirrorInterview } = await import("../src/lib/db/remote");
    expect(remoteEnabled()).toBe(false);
    await expect(hydrateFromRemote(true)).resolves.toBeUndefined();
    expect(() => mirrorInterview("does-not-exist")).not.toThrow();
  });
});
