import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dictateEdit,
  generateDrafts,
  parseHandwrittenDocument,
  rankDraftsWithPrism,
  synthesizeSpeech,
  transcribeAudio,
  translateText,
} from "../src/lib/sarvam/client";
import {
  getDeploymentGuardStatus,
  getSarvamConfig,
  resetHourlyBudgetForTests,
} from "../src/lib/sarvam/config";
import { POST as generatePost } from "../src/app/api/generate/route";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

beforeEach(() => {
  process.env.SARVAM_API_KEY = "sk_test_mock_upstream_123456";
  delete process.env.POSTMATE_PUBLIC_DEPLOYMENT;
  delete process.env.POSTMATE_ALLOW_LIVE_PUBLIC;
  delete process.env.POSTMATE_ACCESS_TOKEN;
  delete process.env.POSTMATE_MAX_LIVE_REQUESTS_PER_HOUR;
  delete process.env.VERCEL;
  resetHourlyBudgetForTests();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
  vi.restoreAllMocks();
});

describe("Mocked Sarvam upstream API contracts (7 adapters)", () => {
  it("Saaras STT sends multipart FormData with saaras:v4 and codemix", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          request_id: "req-1",
          transcript: "Aaj maine Postgres index add kiya.",
          language_code: "hi-IN",
        }),
        { status: 200 }
      )
    );
    globalThis.fetch = fetchMock;

    const file = new File(["audio-bytes"], "clip.webm", { type: "audio/webm" });
    const res = await transcribeAudio(file, "hi-IN");

    expect(res.mode).toBe("live");
    expect(res.transcript).toBe("Aaj maine Postgres index add kiya.");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.sarvam.ai/speech-to-text");
    expect((init.headers as Record<string, string>)["api-subscription-key"]).toBe(
      "sk_test_mock_upstream_123456"
    );
    const body = init.body as FormData;
    expect(body.get("model")).toBe("saaras:v4");
    expect(body.get("mode")).toBe("codemix");
    expect(body.get("language_code")).toBe("hi-IN");
  });

  it("Sarvam 105B calls /v2/chat/completions with reasoning_effort=none and parses JSON drafts", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  linkedin: [
                    {
                      title: "Grounded Log",
                      content: "Aaj Postgres index add kiya, latency 900ms se 18ms hui.",
                      hashtags: ["#Postgres"],
                      groundingNotes: ["Uses 900ms -> 18ms from transcript."],
                    },
                  ],
                  x: [
                    {
                      title: "Short",
                      content: "Postgres expression index: 900ms -> 18ms.",
                      hashtags: [],
                      groundingNotes: ["Uses 900ms -> 18ms."],
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200 }
      )
    );
    globalThis.fetch = fetchMock;

    const res = await generateDrafts({
      transcript: "Aaj Postgres index add kiya, latency 900ms se 18ms hui.",
      tone: "hinglish-authentic",
      languageCode: "hi-IN",
    });

    expect(res.mode).toBe("live");
    expect(res.drafts).toHaveLength(2);
    expect(res.drafts[0].platform).toBe("linkedin");
    expect(res.drafts[1].platform).toBe("x");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.sarvam.ai/v2/chat/completions");
    const payload = JSON.parse(String(init.body));
    expect(payload.model).toBe("sarvam-105b");
    expect(payload.reasoning_effort).toBe("none");
  });

  it("Mayura Translate calls /translate and chunks text >900 chars", async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ translated_text: "अनुवादित पाठ" }), { status: 200 })
    );
    globalThis.fetch = fetchMock;

    const longText = "Aaj maine PostMate build kiya. ".repeat(45);
    const res = await translateText({
      text: longText,
      sourceLanguageCode: "auto",
      targetLanguageCode: "hi-IN",
      mode: "code-mixed",
      outputScript: "native",
    });

    expect(res.mode).toBe("live");
    expect(res.chunksUsed).toBeGreaterThan(1);
    expect(fetchMock).toHaveBeenCalledTimes(res.chunksUsed);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.sarvam.ai/translate");
    const payload = JSON.parse(String(init.body));
    expect(payload.model).toBe("mayura:v1");
    expect(payload.mode).toBe("code-mixed");
  });

  it("Bulbul TTS calls /text-to-speech and extracts base64 WAV audio", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ request_id: "tts-1", audios: ["UklGRg=="] }), {
        status: 200,
      })
    );
    globalThis.fetch = fetchMock;

    const res = await synthesizeSpeech({ text: "Namaste builders!", languageCode: "en-IN" });
    expect(res.mode).toBe("live");
    expect(res.audioBase64).toBe("UklGRg==");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.sarvam.ai/text-to-speech");
    const payload = JSON.parse(String(init.body));
    expect(payload.model).toBe("bulbul:v4-flash");
    expect(payload.speaker).toBe("simran_en_customer");
  });

  it("Dictate calls /v2/dictate with dictate-v1, style, and output_rules", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ text: "Polished Hinglish draft." }), { status: 200 })
    );
    globalThis.fetch = fetchMock;

    const file = new File(["audio"], "edit.webm", { type: "audio/webm" });
    const res = await dictateEdit({
      file,
      currentDraft: "Original draft.",
      languageCode: "hi-IN",
    });

    expect(res.mode).toBe("live");
    expect(res.editedText).toBe("Polished Hinglish draft.");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.sarvam.ai/v2/dictate");
    const form = init.body as FormData;
    expect(form.get("model")).toBe("dictate-v1");
    expect(form.get("style")).toBe('{"preset":"clean"}');
  });

  it("Sarvam Prism calls /v2/systemone with criteria (not levels) and parses noul/score/choice", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: "sarvam-prism",
          answers: {
            grounded: { noul: 0.91, confidence: 0.91 },
            best_platform: { top_option: "x", confidence: 0.87 },
            hook_quality: { type: "score", score: 3.5, confidence: 0.85 },
          },
          usage: { input_tokens: 100, output_tokens: 0 },
        }),
        { status: 200 }
      )
    );
    globalThis.fetch = fetchMock;

    const res = await rankDraftsWithPrism({
      transcript: "Postgres index cut latency from 900ms to 18ms.",
      drafts: [
        {
          id: "x-1",
          platform: "x",
          title: "Direct",
          content: "Postgres index cut latency from 900ms to 18ms.",
          hashtags: [],
          groundingNotes: [],
          characterCount: 46,
        },
      ],
    });

    expect(res.mode).toBe("live");
    expect(res.rankings[0].groundedProbability).toBe(0.91);
    expect(res.rankings[0].recommendedPlatform).toBe("x");
    expect(res.rankings[0].hookScore).toBe(0.9);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.sarvam.ai/v2/systemone");
    const payload = JSON.parse(String(init.body));
    expect(payload.questions.hook_quality.criteria).toEqual([
      "weak",
      "fair",
      "good",
      "strong",
      "crisp",
    ]);
  });

  it("Document AI calls /doc-ai/v1/job/parse with content_type=handwritten and output_format=md", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ job_id: "job-9", markdown: "# Notebook\n- Point 1" }), {
        status: 200,
      })
    );
    globalThis.fetch = fetchMock;

    const note = new File(["img"], "notes.png", { type: "image/png" });
    const res = await parseHandwrittenDocument({ file: note, languageCode: "en-IN" });

    expect(res.mode).toBe("live");
    expect(res.status).toBe("completed");
    expect(res.markdown).toContain("# Notebook");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.sarvam.ai/doc-ai/v1/job/parse");
    const form = init.body as FormData;
    expect(form.get("content_type")).toBe("handwritten");
    expect(form.get("output_format")).toBe("md");
  });

  it("redacts upstream error messages containing key patterns", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response("Unauthorized api-subscription-key: sk_test_mock_upstream_123456", {
        status: 401,
      })
    );

    await expect(
      synthesizeSpeech({ text: "Test", languageCode: "en-IN" })
    ).rejects.toThrow(/\[redacted\]/);
  });
});

describe("Public deployment spending & access guard", () => {
  it("disables live mode by default in public deployments", () => {
    process.env.POSTMATE_PUBLIC_DEPLOYMENT = "true";
    const guard = getDeploymentGuardStatus();
    expect(guard.isPublicDeployment).toBe(true);
    expect(guard.liveAllowed).toBe(false);
    expect(getSarvamConfig().apiKey).toBeNull();
  });

  it("requires x-postmate-access-token when public live mode is explicitly enabled", async () => {
    process.env.POSTMATE_PUBLIC_DEPLOYMENT = "true";
    process.env.POSTMATE_ALLOW_LIVE_PUBLIC = "true";
    process.env.POSTMATE_ACCESS_TOKEN = "team-secret-token";

    const denied = await generatePost(
      new Request("http://localhost/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: "Aaj maine Postgres index add kiya aur latency drop hui.",
        }),
      })
    );
    expect(denied.status).toBe(401);
  });

  it("enforces hourly live request budget cap", async () => {
    process.env.POSTMATE_MAX_LIVE_REQUESTS_PER_HOUR = "1";
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ audios: ["UklGRg=="] }), { status: 200 })
    );

    const first = await synthesizeSpeech({ text: "One", languageCode: "en-IN" });
    expect(first.mode).toBe("live");

    await expect(
      synthesizeSpeech({ text: "Two", languageCode: "en-IN" })
    ).rejects.toThrow(/Hourly live Sarvam request budget reached/);
  });
});
