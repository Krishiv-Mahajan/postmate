import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as healthGet } from "../src/app/api/health/route";
import { POST as generatePost } from "../src/app/api/generate/route";
import { POST as translatePost } from "../src/app/api/translate/route";
import { POST as ttsPost } from "../src/app/api/tts/route";
import { POST as rankPost } from "../src/app/api/rank/route";
import { POST as transcribePost } from "../src/app/api/transcribe/route";
import { POST as dictatePost } from "../src/app/api/dictate/route";
import { POST as ocrPost } from "../src/app/api/ocr/route";

const originalKey = process.env.SARVAM_API_KEY;

beforeEach(() => {
  delete process.env.SARVAM_API_KEY;
});

afterEach(() => {
  if (originalKey === undefined) {
    delete process.env.SARVAM_API_KEY;
  } else {
    process.env.SARVAM_API_KEY = originalKey;
  }
});

describe("PostMate API routes (demo mode)", () => {
  it("GET /api/health reports demo mode without leaking secrets", async () => {
    const res = await healthGet();
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.mode).toBe("demo");
    expect(json.features.saaras).toBe(true);
  });

  it("POST /api/generate validates short transcripts and generates grounded demo drafts", async () => {
    const badRes = await generatePost(
      new Request("http://localhost/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: "short" }),
      })
    );
    expect(badRes.status).toBe(400);

    const okRes = await generatePost(
      new Request("http://localhost/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: "Aaj maine Postgres index add kiya aur query time 900ms se 18ms ho gaya.",
          tone: "hinglish-authentic",
          languageCode: "hi-IN",
        }),
      })
    );
    const json = await okRes.json();
    expect(okRes.status).toBe(200);
    expect(json.mode).toBe("demo");
    expect(json.drafts).toHaveLength(4);
    expect(json.drafts.some((d: { platform: string }) => d.platform === "linkedin")).toBe(true);
    expect(json.drafts.some((d: { platform: string }) => d.platform === "x")).toBe(true);
  });

  it("POST /api/translate returns chunked demo translation", async () => {
    const res = await translatePost(
      new Request("http://localhost/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "Shipped voice chunking today.",
          targetLanguageCode: "hi-IN",
          mode: "code-mixed",
          outputScript: "native",
        }),
      })
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.mode).toBe("demo");
    expect(json.chunksUsed).toBe(1);
    expect(json.translatedText).toContain("Shipped voice chunking today.");
  });

  it("POST /api/tts returns demo fallback note when no key is set", async () => {
    const res = await ttsPost(
      new Request("http://localhost/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Hello builders!", languageCode: "en-IN" }),
      })
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.mode).toBe("demo");
    expect(json.audioBase64).toBeNull();
  });

  it("POST /api/rank returns heuristic Prism rankings in demo mode", async () => {
    const res = await rankPost(
      new Request("http://localhost/api/rank", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: "Aaj maine Postgres index add kiya aur latency drop hui.",
          drafts: [
            {
              id: "x-1",
              platform: "x",
              title: "Direct",
              content: "Aaj maine Postgres index add kiya aur latency drop hui.",
              hashtags: [],
              groundingNotes: [],
              characterCount: 57,
            },
          ],
        }),
      })
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.mode).toBe("demo");
    expect(json.rankings).toHaveLength(1);
    expect(json.rankings[0].groundedProbability).toBeGreaterThan(0.5);
  });

  it("POST /api/transcribe, /api/dictate, and /api/ocr handle synthetic multipart files in demo mode", async () => {
    const audioFile = new File(["synthetic-audio"], "clip.webm", { type: "audio/webm" });

    const sttForm = new FormData();
    sttForm.append("file", audioFile);
    sttForm.append("languageCode", "hi-IN");
    const sttRes = await transcribePost(
      new Request("http://localhost/api/transcribe", { method: "POST", body: sttForm })
    );
    expect(sttRes.status).toBe(200);
    expect((await sttRes.json()).mode).toBe("demo");

    const dictateForm = new FormData();
    dictateForm.append("file", audioFile);
    dictateForm.append("currentDraft", "Draft text");
    const dictateRes = await dictatePost(
      new Request("http://localhost/api/dictate", { method: "POST", body: dictateForm })
    );
    expect(dictateRes.status).toBe(200);
    expect((await dictateRes.json()).mode).toBe("demo");

    const noteFile = new File(["synthetic-image"], "note.png", { type: "image/png" });
    const ocrForm = new FormData();
    ocrForm.append("file", noteFile);
    ocrForm.append("languageCode", "en-IN");
    const ocrRes = await ocrPost(
      new Request("http://localhost/api/ocr", { method: "POST", body: ocrForm })
    );
    expect(ocrRes.status).toBe(200);
    expect((await ocrRes.json()).mode).toBe("demo");
  });
});
