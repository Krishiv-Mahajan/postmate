import { z } from "zod";
import { consumeLiveBudget, getSarvamConfig, sanitizeErrorMessage } from "./config";
import { chunkTextForTranslation, extractGroundingTerms } from "../text-utils";
import type { ApiMode, DraftVariant, Platform, PrismRanking, TonePreset } from "../types";

export interface TranscribeResult {
  mode: ApiMode;
  transcript: string;
  languageCode: string;
  requestId?: string;
  provider: string;
}

export interface GenerateResult {
  mode: ApiMode;
  drafts: DraftVariant[];
  provider: string;
  warning?: string;
}

export interface TranslateResult {
  mode: ApiMode;
  translatedText: string;
  chunksUsed: number;
  provider: string;
}

export interface TtsResult {
  mode: ApiMode;
  audioBase64: string | null;
  mimeType: string;
  provider: string;
  note?: string;
}

export interface DictateResult {
  mode: ApiMode;
  editedText: string;
  instructionSummary?: string;
  provider: string;
}

export interface RankResult {
  mode: ApiMode;
  rankings: PrismRanking[];
  provider: string;
}

export interface OcrResult {
  mode: ApiMode;
  markdown: string;
  jobId?: string;
  status: "completed" | "queued" | "demo";
  provider: string;
  note?: string;
}

const UPSTREAM_TIMEOUT_MS = 25_000;

function assertLiveBudget(): void {
  const budget = consumeLiveBudget();
  if (!budget.ok) {
    throw new Error(
      `Hourly live Sarvam request budget reached (${budget.used}/${budget.limit}). Retry later or switch to Demo Mode.`
    );
  }
}

async function sarvamFetch(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, {
    ...init,
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
}

const LlmDraftSchema = z.object({
  linkedin: z.array(
    z.object({
      title: z.string(),
      content: z.string(),
      hashtags: z.array(z.string()).default([]),
      groundingNotes: z.array(z.string()).default([]),
    })
  ).min(1),
  x: z.array(
    z.object({
      title: z.string(),
      content: z.string(),
      hashtags: z.array(z.string()).default([]),
      groundingNotes: z.array(z.string()).default([]),
    })
  ).min(1),
});

/**
 * Strips prompt prefixes like "1. What I Built:" while preserving the user's exact words and code-mix.
 */
function cleanPromptLines(transcript: string): string[] {
  return transcript
    .split(/\n+/)
    .map((line) =>
      line
        .replace(/^\d+\.\s*[^:]+:\s*/i, "")
        .replace(/^(Interviewer|You|Agent|User):\s*/i, "")
        .trim()
    )
    .filter(Boolean);
}

/**
 * Picks complete sentences fitting within maxChars so X drafts never truncate mid-thought.
 */
function fitCompleteSentences(candidates: string[], maxChars = 270): string {
  const flat = candidates
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  if (!flat) return "Shipped a small, real improvement today.";
  if (flat.length <= maxChars) return flat;

  const sentences = flat
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  let built = "";
  for (const s of sentences) {
    const next = built ? `${built} ${s}` : s;
    if (next.length <= maxChars) {
      built = next;
    } else {
      break;
    }
  }
  if (built) return built;

  // Single long sentence: trim cleanly at a word boundary without ellipsis if possible, or clean clause
  const words = flat.split(" ");
  let out = "";
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length <= maxChars - 1) out = next;
    else break;
  }
  return out ? `${out}.` : flat.slice(0, maxChars);
}

function buildDemoDrafts(transcript: string, tone: TonePreset, handwrittenNote?: string): DraftVariant[] {
  // Prefer user's own spoken lines if this is a two-way call transcript
  const rawLines = transcript.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const userOnly = rawLines
    .filter((l) => /^You:\s*/i.test(l))
    .map((l) => l.replace(/^You:\s*/i, "").trim())
    .filter(Boolean);

  const cleanedLines = userOnly.length > 0 ? userOnly : cleanPromptLines(transcript);
  const noteLines = handwrittenNote ? cleanPromptLines(handwrittenNote) : [];
  const allLines = [...cleanedLines, ...noteLines];

  const first = allLines[0] ?? "Aaj kuch real build aur test kiya.";
  const second = allLines[1] ?? "";
  const third = allLines[2] ?? "";
  const combined = allLines.join(" ");

  const terms = extractGroundingTerms(combined, 4);
  const tags =
    terms.length > 0
      ? terms
          .slice(0, 3)
          .map((t) => `#${t.replace(/[^a-zA-Z0-9]/g, "")}`)
          .filter((t) => t.length > 2)
      : ["#BuildInPublic", "#SarvamAI"];

  const opener =
    tone === "hinglish-authentic"
      ? "Build log:"
      : tone === "reflective"
        ? "Today's reflection:"
        : "Shipped today:";

  const linkedinMain = [
    opener,
    "",
    first,
    second ? `\n${second}` : "",
    third ? `\n${third}` : "",
    "",
    tags.join(" "),
  ]
    .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
    .join("\n");

  const linkedinAlt = [
    tone === "hinglish-authentic" ? "Quick field note:" : "Key points from today:",
    "",
    `• ${first}`,
    second ? `• ${second}` : "",
    third ? `• ${third}` : "",
    "",
    tags.slice(0, 2).join(" "),
  ]
    .filter(Boolean)
    .join("\n");

  const xShort = fitCompleteSentences([first, third || second], 270);
  const xAlt = fitCompleteSentences([third || second || first, second && third ? first : ""], 270);

  const grounding =
    terms.length > 0
      ? [`Preserves transcript terms: ${terms.join(", ")}`]
      : ["Grounded verbatim in your reflection."];

  return [
    {
      id: "li-1",
      platform: "linkedin",
      title: "Story + Takeaway",
      content: linkedinMain,
      hashtags: tags,
      groundingNotes: grounding,
      characterCount: linkedinMain.length,
    },
    {
      id: "li-2",
      platform: "linkedin",
      title: "Compact Bullets",
      content: linkedinAlt,
      hashtags: tags.slice(0, 2),
      groundingNotes: grounding,
      characterCount: linkedinAlt.length,
    },
    {
      id: "x-1",
      platform: "x",
      title: "Direct Insight",
      content: xShort,
      hashtags: [],
      groundingNotes: grounding,
      characterCount: xShort.length,
    },
    {
      id: "x-2",
      platform: "x",
      title: "Constraint → Lesson",
      content: xAlt,
      hashtags: [],
      groundingNotes: grounding,
      characterCount: xAlt.length,
    },
  ];
}

export async function transcribeAudio(
  file: File,
  languageCode?: string
): Promise<TranscribeResult> {
  const cfg = getSarvamConfig();
  if (!cfg.apiKey) {
    return {
      mode: "demo",
      transcript:
        "Demo mode transcript (no live key active). Aaj maine voice clip record kiya aur PostMate flow test kiya — configure SARVAM_API_KEY in .env.local for live Saaras v4 code-mixed transcription.",
      languageCode: languageCode || "hi-IN",
      provider: "demo-fallback (saaras:v4 contract)",
    };
  }

  assertLiveBudget();
  const form = new FormData();
  form.append("file", file, file.name || "recording.webm");
  form.append("model", cfg.sttModel);
  form.append("mode", "codemix");
  if (languageCode && languageCode !== "auto") {
    form.append("language_code", languageCode);
  }

  const res = await sarvamFetch(`${cfg.baseUrl}/speech-to-text`, {
    method: "POST",
    headers: { "api-subscription-key": cfg.apiKey },
    body: form,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Saaras STT error (${res.status}): ${sanitizeErrorMessage(text, "Transcription failed")}`);
  }

  const data = (await res.json()) as {
    transcript?: string;
    language_code?: string;
    request_id?: string;
  };

  return {
    mode: "live",
    transcript: (data.transcript ?? "").trim(),
    languageCode: data.language_code ?? languageCode ?? "hi-IN",
    requestId: data.request_id,
    provider: cfg.sttModel,
  };
}

/**
 * One chat turn with the configured 105B model. Used by the browser interview,
 * where the agent has to answer what was just said rather than fill a template.
 */
export async function chatText(params: {
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  temperature?: number;
  maxTokens?: number;
}): Promise<{ mode: "live" | "demo"; text: string }> {
  const cfg = getSarvamConfig();
  if (!cfg.apiKey) {
    return { mode: "demo", text: "" };
  }
  assertLiveBudget();
  const res = await sarvamFetch(`${cfg.baseUrl}/v2/chat/completions`, {
    method: "POST",
    headers: {
      "api-subscription-key": cfg.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: cfg.llmModel,
      messages: [{ role: "system", content: params.system }, ...params.messages],
      temperature: params.temperature ?? 0.4,
      max_tokens: params.maxTokens ?? 220,
      reasoning_effort: "none",
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Chat completion failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = json.choices?.[0]?.message?.content?.trim() ?? "";
  return { mode: "live", text };
}

export async function generateDrafts(params: {
  transcript: string;
  tone: TonePreset;
  languageCode: string;
  handwrittenNote?: string;
}): Promise<GenerateResult> {
  const cfg = getSarvamConfig();
  const { transcript, tone, languageCode, handwrittenNote } = params;

  if (!cfg.apiKey) {
    return {
      mode: "demo",
      drafts: buildDemoDrafts(transcript, tone, handwrittenNote),
      provider: "demo-fallback (sarvam-105b contract)",
    };
  }

  assertLiveBudget();
  const systemPrompt = [
    "You are PostMate, a fact-grounded writing studio for builders and learners.",
    "STRICT RULES:",
    "1. Use ONLY facts, metrics, tools, and reflections explicitly present in the user's transcript or note. NEVER invent numbers, users, praise, or fake outcomes.",
    "2. Preserve the user's original Hinglish / code-mixed phrases and voice rather than rewriting into stiff corporate English.",
    "3. Keep posts concise, warm, authentic, and human.",
    "4. X posts MUST be <= 270 characters each.",
    "5. Return ONLY valid JSON with shape:",
    '{"linkedin":[{"title":"...","content":"...","hashtags":["#..."],"groundingNotes":["..."]}],"x":[{"title":"...","content":"...","hashtags":[],"groundingNotes":["..."]}]}',
    "Produce 2 LinkedIn variants and 2 X variants.",
  ].join("\n");

  const userContent = [
    `Tone preset: ${tone}`,
    `Primary language hint: ${languageCode}`,
    `Spoken transcript:\n"""\n${transcript.trim()}\n"""`,
    handwrittenNote?.trim()
      ? `Attached handwritten note (OCR):\n"""\n${handwrittenNote.trim()}\n"""`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const res = await sarvamFetch(`${cfg.baseUrl}/v2/chat/completions`, {
    method: "POST",
    headers: {
      "api-subscription-key": cfg.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: cfg.llmModel,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userContent },
      ],
      temperature: 0.35,
      max_tokens: 1400,
      reasoning_effort: "none",
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Sarvam 105B error (${res.status}): ${sanitizeErrorMessage(text, "Draft generation failed")}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const raw = data.choices?.[0]?.message?.content?.trim() ?? "";
  const jsonText = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();

  try {
    const parsed = LlmDraftSchema.parse(JSON.parse(jsonText));
    const drafts: DraftVariant[] = [
      ...parsed.linkedin.map((d, i) => ({
        id: `li-${i + 1}`,
        platform: "linkedin" as Platform,
        title: d.title,
        content: d.content.trim(),
        hashtags: d.hashtags,
        groundingNotes: d.groundingNotes,
        characterCount: d.content.trim().length,
      })),
      ...parsed.x.map((d, i) => ({
        id: `x-${i + 1}`,
        platform: "x" as Platform,
        title: d.title,
        content: d.content.trim(),
        hashtags: d.hashtags,
        groundingNotes: d.groundingNotes,
        characterCount: d.content.trim().length,
      })),
    ];
    return { mode: "live", drafts, provider: cfg.llmModel };
  } catch {
    return {
      mode: "live",
      drafts: buildDemoDrafts(transcript, tone, handwrittenNote),
      provider: `${cfg.llmModel} (structured fallback)`,
      warning: "Model returned non-JSON output; applied grounded local formatter instead.",
    };
  }
}

export async function translateText(params: {
  text: string;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  mode?: "formal" | "classic-colloquial" | "modern-colloquial" | "code-mixed";
  outputScript?: "native" | "roman";
}): Promise<TranslateResult> {
  const cfg = getSarvamConfig();
  const chunks = chunkTextForTranslation(params.text, 900);
  if (chunks.length === 0) {
    return { mode: cfg.apiKey ? "live" : "demo", translatedText: "", chunksUsed: 0, provider: cfg.translateModel };
  }

  if (!cfg.apiKey) {
    const label = `${params.targetLanguageCode}${params.mode ? ` · ${params.mode}` : ""}`;
    return {
      mode: "demo",
      translatedText: `[Demo Mayura ${label} (${params.outputScript || "native"})]\n${params.text.trim()}`,
      chunksUsed: chunks.length,
      provider: "demo-fallback (mayura:v1 contract)",
    };
  }

  assertLiveBudget();
  const translatedChunks: string[] = [];
  for (const chunk of chunks) {
    const res = await sarvamFetch(`${cfg.baseUrl}/translate`, {
      method: "POST",
      headers: {
        "api-subscription-key": cfg.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        input: chunk,
        source_language_code: params.sourceLanguageCode || "auto",
        target_language_code: params.targetLanguageCode,
        model: cfg.translateModel,
        mode: params.mode || "modern-colloquial",
        output_script: params.outputScript || "native",
        numerals_format: "international",
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Mayura error (${res.status}): ${sanitizeErrorMessage(errText, "Translation failed")}`);
    }

    const data = (await res.json()) as { translated_text?: string };
    translatedChunks.push((data.translated_text ?? "").trim());
  }

  return {
    mode: "live",
    translatedText: translatedChunks.join("\n\n"),
    chunksUsed: chunks.length,
    provider: cfg.translateModel,
  };
}

export async function synthesizeSpeech(params: {
  text: string;
  languageCode: string;
  speaker?: string;
}): Promise<TtsResult> {
  const cfg = getSarvamConfig();
  if (!cfg.apiKey) {
    return {
      mode: "demo",
      audioBase64: null,
      mimeType: "audio/wav",
      provider: "demo-fallback (bulbul contract)",
      note: "Demo Mode: playing browser Web Speech preview instead of Bulbul API.",
    };
  }

  assertLiveBudget();
  const trimmed = params.text.trim().slice(0, 1500);
  const res = await sarvamFetch(`${cfg.baseUrl}/text-to-speech`, {
    method: "POST",
    headers: {
      "api-subscription-key": cfg.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text: trimmed,
      language_code: params.languageCode || "en-IN",
      model: cfg.ttsModel,
      speaker: params.speaker || cfg.ttsSpeaker,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Bulbul TTS error (${res.status}): ${sanitizeErrorMessage(errText, "Speech synthesis failed")}`);
  }

  const data = (await res.json()) as { audios?: string[] };
  const audioBase64 = data.audios?.[0] ?? null;

  return {
    mode: "live",
    audioBase64,
    mimeType: "audio/wav",
    provider: cfg.ttsModel,
  };
}

export async function dictateEdit(params: {
  file: File;
  currentDraft: string;
  languageCode?: string;
}): Promise<DictateResult> {
  const cfg = getSarvamConfig();
  if (!cfg.apiKey) {
    return {
      mode: "demo",
      editedText: `${params.currentDraft.trim()}\n\n[Demo Dictate note: configure SARVAM_API_KEY locally to apply live Dictate v1 spoken edits.]`,
      instructionSummary: "Demo mode placeholder edit",
      provider: "demo-fallback (dictate-v1 contract)",
    };
  }

  assertLiveBudget();
  const form = new FormData();
  form.append("file", params.file, params.file.name || "edit.webm");
  form.append("model", cfg.dictateModel);
  form.append("mode", "transcribe");
  form.append("style", JSON.stringify({ preset: "clean" }));
  if (params.languageCode && params.languageCode !== "auto") {
    form.append("language_code", params.languageCode);
  }
  form.append(
    "output_rules",
    `Apply the speaker's spoken note/edit cleanly to this draft without inventing facts:\n${params.currentDraft.slice(0, 1200)}`
  );

  const res = await sarvamFetch(`${cfg.baseUrl}/v2/dictate`, {
    method: "POST",
    headers: { "api-subscription-key": cfg.apiKey },
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Dictate error (${res.status}): ${sanitizeErrorMessage(errText, "Voice editing failed")}`);
  }

  const data = (await res.json()) as { text?: string; transcript?: string };
  const output = (data.text ?? data.transcript ?? "").trim();

  return {
    mode: "live",
    editedText: output || params.currentDraft,
    provider: cfg.dictateModel,
  };
}

export function computeHeuristicRanking(draft: DraftVariant, transcript: string): PrismRanking {
  const transcriptWords = new Set(
    transcript
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4)
  );
  const draftWords = draft.content
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4);

  const overlapCount = draftWords.filter((w) => transcriptWords.has(w)).length;
  const grounded = draftWords.length > 0 ? Math.min(0.96, 0.55 + (overlapCount / draftWords.length) * 0.45) : 0.6;
  const idealLen = draft.platform === "x" ? draft.content.length <= 270 && draft.content.length >= 80 : draft.content.length >= 120 && draft.content.length <= 900;
  const hookScore = idealLen ? 0.84 : 0.68;
  const hasHinglish = /\b(aaj|maine|kya|aur|nahi|chhota|seedha|wala|karna|mila)\b/i.test(draft.content);
  const hinglishNaturalness = hasHinglish ? 0.88 : 0.78;
  const recommendedPlatform: Platform = draft.content.length <= 270 ? "x" : "linkedin";
  const confidence = Number(((grounded + hookScore) / 2).toFixed(2));

  return {
    draftId: draft.id,
    platform: draft.platform,
    hookScore: Number(hookScore.toFixed(2)),
    groundedProbability: Number(grounded.toFixed(2)),
    hinglishNaturalness: Number(hinglishNaturalness.toFixed(2)),
    recommendedPlatform,
    confidence,
    summary:
      grounded >= 0.75
        ? "Strong transcript overlap and clean length for platform."
        : "Review wording against transcript to tighten factual grounding.",
  };
}

export async function rankDraftsWithPrism(params: {
  transcript: string;
  drafts: DraftVariant[];
}): Promise<RankResult> {
  const cfg = getSarvamConfig();
  if (!cfg.apiKey) {
    return {
      mode: "demo",
      rankings: params.drafts.map((d) => computeHeuristicRanking(d, params.transcript)),
      provider: "demo-fallback (sarvam-prism heuristic)",
    };
  }

  assertLiveBudget();
  const rankings: PrismRanking[] = [];
  for (const draft of params.drafts) {
    const res = await sarvamFetch(`${cfg.baseUrl}/v2/systemone`, {
      method: "POST",
      headers: {
        "api-subscription-key": cfg.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: cfg.prismModel,
        state: JSON.stringify({
          source_transcript: params.transcript.slice(0, 1500),
          draft_platform: draft.platform,
          draft_text: draft.content.slice(0, 1500),
        }),
        questions: {
          grounded: {
            type: "noul",
            instructions: "Does the draft stay strictly faithful to facts in source_transcript without inventing metrics or events?",
          },
          best_platform: {
            type: "choice",
            instructions: "Which platform fits this draft length and style best?",
            // The API wants a criteria map, not an options array: a 422 says
            // "questions.<name>.choice.criteria: Field required".
            criteria: {
              linkedin: "professional narrative, a few sentences",
              x: "short and specific, one idea",
              neither: "reads wrong for both",
            },
          },
          hook_quality: {
            type: "score",
            instructions: "Rate clarity and naturalness of the opening hook from weak to crisp.",
            criteria: ["weak", "fair", "good", "strong", "crisp"],
          },
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Prism API error (${res.status}): ${sanitizeErrorMessage(errText, "Ranking failed")}`);
    }

    const data = (await res.json()) as {
      answers?: {
        grounded?: { noul?: number; confidence?: number };
        best_platform?: { top_option?: string; confidence?: number };
        hook_quality?: { score?: number; confidence?: number };
      };
    };

    const groundedProb = data.answers?.grounded?.noul ?? 0.75;
    // Prism score is 0-indexed over the 5 criteria (0..4)
    const expectedIdx = data.answers?.hook_quality?.score ?? 3;
    const hookScore = Math.max(0.2, Math.min(1, (expectedIdx + 1) / 5));
    const rec = data.answers?.best_platform?.top_option === "x" ? "x" : "linkedin";
    const conf = data.answers?.best_platform?.confidence ?? groundedProb;

    rankings.push({
      draftId: draft.id,
      platform: draft.platform,
      hookScore: Number(hookScore.toFixed(2)),
      groundedProbability: Number(groundedProb.toFixed(2)),
      hinglishNaturalness: Number(Math.min(0.95, (hookScore + groundedProb) / 2).toFixed(2)),
      recommendedPlatform: rec,
      confidence: Number(conf.toFixed(2)),
      summary:
        groundedProb >= 0.75
          ? `Prism rates factual grounding at ${Math.round(groundedProb * 100)}%.`
          : `Prism suggests reviewing claims (${Math.round(groundedProb * 100)}% grounded).`,
    });
  }

  return { mode: "live", rankings, provider: cfg.prismModel };
}

export async function parseHandwrittenDocument(params: {
  file: File;
  languageCode: string;
  contentType?: "handwritten" | "mixed" | "printed";
}): Promise<OcrResult> {
  const cfg = getSarvamConfig();
  if (!cfg.apiKey) {
    return {
      mode: "demo",
      status: "demo",
      markdown: `### Demo Handwritten Note (${params.file.name})\n- Today's sketch: keep voice interview to 3 short prompts.\n- Configure SARVAM_API_KEY in .env.local for live Document AI parsing.`,
      provider: "demo-fallback (doc-ai/v1/job/parse contract)",
      note: "Demo mode returned a sample note instead of calling Document AI.",
    };
  }

  assertLiveBudget();
  const form = new FormData();
  form.append("file", params.file, params.file.name || "note.png");
  form.append("language", params.languageCode || "en-IN");
  form.append("content_type", params.contentType || "handwritten");
  form.append("output_format", "md");

  const res = await sarvamFetch(`${cfg.baseUrl}/doc-ai/v1/job/parse`, {
    method: "POST",
    headers: { "api-subscription-key": cfg.apiKey },
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Document AI error (${res.status}): ${sanitizeErrorMessage(errText, "Document parsing failed")}`);
  }

  const data = (await res.json()) as {
    markdown?: string;
    content?: string;
    job_id?: string;
    status?: string;
  };

  const md = (data.markdown ?? data.content ?? "").trim();
  if (md) {
    return {
      mode: "live",
      status: "completed",
      markdown: md,
      jobId: data.job_id,
      provider: "doc-ai/v1/job/parse",
    };
  }

  return {
    mode: "live",
    status: "queued",
    markdown: "",
    jobId: data.job_id,
    provider: "doc-ai/v1/job/parse",
    note: `Document AI accepted job${data.job_id ? ` (${data.job_id})` : ""} with status "${data.status ?? "queued"}". Paste extracted notes or check job status in your Sarvam dashboard.`,
  };
}
