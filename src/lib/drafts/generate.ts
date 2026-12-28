import { z } from "zod";
import { getSarvamConfig, sanitizeErrorMessage } from "../sarvam/config";
import { splitSentences, verifyDraft, type GroundingSource, type UnusedSpan, type VerifyResult } from "../grounding/verify";

/**
 * Two passes, deliberately:
 *   1. extract stories, with a verbatim quote and the source ids they came from
 *   2. write drafts from one story at a time
 * One pass does both jobs and drifts into summarising. Two passes keep the
 * "every word traces back" constraint honest, and each draft is then checked in
 * code rather than trusted.
 */

export interface Story {
  title: string;
  summary: string;
  quote: string;
  sourceIds: string[];
}

export interface GeneratedDraft {
  platform: "linkedin" | "x";
  title: string;
  body: string;
  verify: VerifyResult;
  status: "ok" | "blocked";
  attempts: number;
  storyIndex: number;
}

export interface GenerateDraftsResult {
  mode: "live" | "demo";
  provider: string;
  stories: Story[];
  drafts: GeneratedDraft[];
  cutList: UnusedSpan[];
  warnings: string[];
}

const LLM_TIMEOUT_MS = 30_000;

// Deliberately tolerant: a strict schema here rejects a whole story because the
// model left out a title, which throws away good extraction. Missing fields are
// filled from what is present, never invented.
const StorySchema = z.object({
  stories: z
    .array(
      z.object({
        title: z.string().nullish(),
        summary: z.string().nullish(),
        quote: z.string().nullish(),
        source_ids: z.array(z.string()).nullish(),
      })
    )
    .min(1),
});

const DraftSchema = z.object({
  linkedin: z.array(z.object({ title: z.string().nullish(), content: z.string() })).default([]),
  x: z.array(z.object({ title: z.string().nullish(), content: z.string() })).default([]),
});

function sourceBlock(sources: GroundingSource[]): string {
  return sources
    .map((s) => `[${s.id}]${s.lang ? ` (${s.lang})` : ""} ${s.text}`)
    .join("\n");
}

function renderSourcesForPrompt(sources: GroundingSource[], maxChars = 6000): string {
  const block = sourceBlock(sources);
  return block.length <= maxChars ? block : `${block.slice(0, maxChars)}\n[truncated]`;
}

async function call105B(params: {
  system: string;
  user: string;
  fetchImpl?: typeof fetch;
  maxTokens?: number;
}): Promise<string> {
  const cfg = getSarvamConfig();
  if (!cfg.apiKey) throw new Error("No SARVAM_API_KEY.");
  const doFetch = params.fetchImpl ?? fetch;
  const res = await doFetch(`${cfg.baseUrl}/v2/chat/completions`, {
    method: "POST",
    headers: { "api-subscription-key": cfg.apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: cfg.llmModel,
      messages: [
        { role: "system", content: params.system },
        { role: "user", content: params.user },
      ],
      temperature: 0.1,
      reasoning_effort: "none",
      max_tokens: params.maxTokens ?? 1200,
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Sarvam 105B error (${res.status}): ${sanitizeErrorMessage(text, "Generation failed")}`);
  }

  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const raw = data.choices?.[0]?.message?.content?.trim() ?? "";
  return raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
}

export async function extractStories(params: {
  sources: GroundingSource[];
  fetchImpl?: typeof fetch;
}): Promise<Story[]> {
  const system = [
    "You extract stories from a person's own words so they can be turned into a post.",
    "RULES:",
    "1. Use only facts, numbers, tools and outcomes present in the SOURCES. Never add anything.",
    "2. quote must be copied verbatim from one source line.",
    "3. source_ids must list the ids of the source lines the story came from.",
    "4. Return JSON only: {\"stories\":[{\"title\":\"...\",\"summary\":\"...\",\"quote\":\"...\",\"source_ids\":[\"...\"]}]}",
    "5. At most 3 stories, most concrete first.",
  ].join("\n");

  const raw = await call105B({
    system,
    user: `SOURCES:\n${renderSourcesForPrompt(params.sources)}`,
    fetchImpl: params.fetchImpl,
  });

  const parsed = StorySchema.parse(JSON.parse(raw));
  return parsed.stories.map((story, index) => {
    const summary = (story.summary ?? story.quote ?? "").trim();
    return {
      title: (story.title ?? (summary.slice(0, 60) || `Story ${index + 1}`)).trim(),
      summary,
      quote: (story.quote ?? "").trim(),
      sourceIds: story.source_ids ?? [],
    };
  });
}

async function writeDraftsForStory(params: {
  story: Story;
  sources: GroundingSource[];
  feedback?: string;
  fetchImpl?: typeof fetch;
}): Promise<Array<{ platform: "linkedin" | "x"; title: string; content: string }>> {
  // The zero-insertion rule has a consequence worth stating plainly: a draft can
  // only select, order and trim the person's own sentences. Asking for "polish"
  // produces words the sources never contained, which is exactly what the check
  // rejects. So the instruction asks for editorial judgement over selection,
  // never for rewriting.
  const system = [
    "You arrange a person's own sentences into short social drafts.",
    "RULES:",
    "1. You may only SELECT, REORDER and TRIM sentences and words that appear in SOURCES. Never add a word that is not there.",
    "2. Do not add connectives, framing, greetings, conclusions, hashtags, emoji or hype. No invented metrics, names or outcomes.",
    "3. Keep the person's code-mixed Hinglish exactly as written. Do not translate or paraphrase.",
    "4. Lead with the most concrete sentence. As short as the facts allow, no word-count target.",
    "5. Return JSON only: {\"linkedin\":[{\"title\":\"...\",\"content\":\"...\"}],\"x\":[{\"title\":\"...\",\"content\":\"...\"}]}",
    "6. Two linkedin drafts and two x drafts, each a different selection.",
  ].join("\n");

  const user = [
    `SOURCES:\n${renderSourcesForPrompt(params.sources)}`,
    `STORY:\n${JSON.stringify(params.story)}`,
    params.feedback ? `PREVIOUS ATTEMPT WAS REJECTED:\n${params.feedback}\nRewrite using only words that appear in SOURCES.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const raw = await call105B({ system, user, fetchImpl: params.fetchImpl });
  const parsed = DraftSchema.parse(JSON.parse(raw));
  return [
    ...parsed.linkedin.slice(0, 2).map((d) => ({ platform: "linkedin" as const, title: d.title ?? "LinkedIn draft", content: d.content.trim() })),
    ...parsed.x.slice(0, 2).map((d) => ({ platform: "x" as const, title: d.title ?? "X draft", content: d.content.trim() })),
  ].filter((d) => d.content.length > 0);
}

/**
 * Demo mode is not a fake model: it assembles drafts from the person's own
 * sentences, verbatim, so the grounding check genuinely passes and the UI can be
 * demonstrated with no key. Every demo screen says so.
 */
export function buildDeterministicDrafts(sources: GroundingSource[]): Array<{ platform: "linkedin" | "x"; title: string; content: string }> {
  const sentences = sources.flatMap((source) => splitSentences(source.text)).filter((s) => s.length > 12);
  if (sentences.length === 0) return [];

  // Prefer the sentences that carry the most information, then put the chosen
  // ones back in the order they were said. Nothing is rewritten or truncated
  // mid-word: every character here came from the source set, which is what keeps
  // the grounding check honest in demo mode too.
  const byLength = [...sentences].sort((a, b) => b.length - a.length);
  const picked = byLength.slice(0, Math.min(3, sentences.length));
  const ordered = sentences.filter((sentence) => picked.includes(sentence));

  const linkedin = ordered.join(" ");
  const linkedinAlt = ordered.slice(1).join(" ") || linkedin;

  const xParts: string[] = [];
  for (const sentence of byLength) {
    if (xParts.length === 0) {
      xParts.push(sentence);
      continue;
    }
    const candidate = [...xParts, sentence].join(" ");
    if (candidate.length > 250) continue;
    xParts.push(sentence);
    if (candidate.length >= 120) break;
  }
  const x = xParts.join(" ");
  const xLater = ordered.find((sentence) => !xParts.includes(sentence)) ?? x;

  return [
    { platform: "linkedin", title: "Your words, in order", content: linkedin },
    { platform: "linkedin", title: "The short version", content: linkedinAlt },
    { platform: "x", title: "One line", content: x },
    { platform: "x", title: "One line, later detail", content: xLater },
  ];
}

export async function generateGroundedDrafts(params: {
  sources: GroundingSource[];
  fetchImpl?: typeof fetch;
}): Promise<GenerateDraftsResult> {
  const cfg = getSarvamConfig();
  const warnings: string[] = [];

  if (params.sources.length === 0) {
    return {
      mode: "demo",
      provider: "none",
      stories: [],
      drafts: [],
      cutList: [],
      warnings: ["No sources: no transcript and no parsed page, so there is nothing a draft could be built from."],
    };
  }

  if (!cfg.apiKey) {
    const raw = buildDeterministicDrafts(params.sources);
    const drafts: GeneratedDraft[] = raw.map((draft, index) => {
      const verify = verifyDraft({ draftText: draft.content, sources: params.sources, siblingDrafts: raw.filter((d) => d !== draft).map((d) => d.content) });
      return {
        platform: draft.platform,
        title: draft.title,
        body: draft.content,
        verify,
        status: verify.ok ? "ok" : "blocked",
        attempts: 1,
        storyIndex: index,
      };
    });
    return {
      mode: "demo",
      provider: "demo: drafts assembled from your own sentences, no model called",
      stories: [],
      drafts,
      cutList: drafts[0]?.verify.unused ?? [],
      warnings,
    };
  }

  let stories: Story[] = [];
  try {
    stories = await extractStories({ sources: params.sources, fetchImpl: params.fetchImpl });
  } catch (err) {
    warnings.push(`Story extraction failed: ${sanitizeErrorMessage(err, "unknown error")}. Drafts were built from your own sentences instead.`);
  }

  const drafts: GeneratedDraft[] = [];

  if (stories.length > 0) {
    for (const [index, story] of stories.entries()) {
      let feedback: string | undefined;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          const written = await writeDraftsForStory({
            story,
            sources: params.sources,
            feedback,
            fetchImpl: params.fetchImpl,
          });
          for (const draft of written) {
            const verify = verifyDraft({
              draftText: draft.content,
              sources: params.sources,
              siblingDrafts: written.filter((d) => d !== draft).map((d) => d.content),
            });
            drafts.push({
              platform: draft.platform,
              title: draft.title,
              body: draft.content,
              verify,
              status: verify.ok ? "ok" : "blocked",
              attempts: attempt,
              storyIndex: index,
            });
          }
          const rejected = written.length
            ? drafts.filter((d) => d.storyIndex === index && !d.verify.ok)
            : [];
          if (rejected.length === 0) break;
          feedback = rejected
            .flatMap((d) => [...d.verify.inserted.map((i) => i.token), ...d.verify.numbers])
            .slice(0, 25)
            .join(", ");
        } catch (err) {
          warnings.push(`Draft pass ${attempt} for story ${index + 1} failed: ${sanitizeErrorMessage(err, "unknown error")}`);
        }
      }
    }
  }

  if (drafts.length === 0) {
    const raw = buildDeterministicDrafts(params.sources);
    for (const [index, draft] of raw.entries()) {
      const verify = verifyDraft({ draftText: draft.content, sources: params.sources });
      drafts.push({
        platform: draft.platform,
        title: draft.title,
        body: draft.content,
        verify,
        status: verify.ok ? "ok" : "blocked",
        attempts: 1,
        storyIndex: index,
      });
    }
    warnings.push("No model drafts survived; these are assembled verbatim from your own sentences.");
  }

  // A model asked for four drafts sometimes returns two, or only LinkedIn. Top up
  // from the person's own sentences so the inbox always has an X option, and
  // never leave a platform empty because the model felt like it.
  const platforms = new Set(drafts.filter((d) => d.status === "ok").map((d) => d.platform));
  if (drafts.length > 0 && (platforms.size < 2 || drafts.length < 3)) {
    for (const fallback of buildDeterministicDrafts(params.sources)) {
      if (drafts.length >= 4) break;
      const duplicate = drafts.some(
        (d) => d.body.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() === fallback.content.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
      );
      if (duplicate) continue;
      const verify = verifyDraft({ draftText: fallback.content, sources: params.sources });
      drafts.push({
        platform: fallback.platform,
        title: fallback.title,
        body: fallback.content,
        verify,
        status: verify.ok ? "ok" : "blocked",
        attempts: 1,
        storyIndex: 0,
      });
    }
  }

  // A model asked for four drafts often returns the same sentences rearranged.
  // Near-duplicates are noise in an inbox, so identical bodies collapse and the
  // set is capped. Nothing is dropped that differs.
  const seen = new Set<string>();
  const unique: GeneratedDraft[] = [];
  for (const draft of drafts) {
    const key = draft.body.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(draft);
    if (unique.length >= 6) break;
  }

  return {
    mode: "live",
    provider: cfg.llmModel,
    stories,
    drafts: unique,
    cutList: unique[0]?.verify.unused ?? [],
    warnings,
  };
}
