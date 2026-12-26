/**
 * The grounding contract.
 *
 * Every word a draft shows must exist in the source set: the call transcript
 * turns plus the parsed handwritten page blocks. Nothing else may enter a
 * draft. This file is the enforcement, not a prompt instruction, because a
 * model asked to check its own work is the exact failure the product exists to
 * prevent.
 *
 * One diff, two readings:
 *   - `inserted`: tokens in the draft that the sources never said  -> must be empty
 *   - `unused`:   source sentences the drafts never used            -> the cut list
 */

export type SourceKind = "turn" | "block";

export interface GroundingSource {
  id: string;
  kind: SourceKind;
  text: string;
  label?: string;
  lang?: string;
}

export interface InsertedToken {
  token: string;
  extra: number;
}

export interface UnusedSpan {
  sourceId: string;
  label?: string;
  text: string;
  coverage: number;
}

export interface SentenceAttribution {
  sentence: string;
  sourceIds: string[];
  coverage: number;
}

export interface VerifyResult {
  ok: boolean;
  inserted: InsertedToken[];
  numbers: string[];
  unused: UnusedSpan[];
  sourceMap: SentenceAttribution[];
  stats: {
    draftTokens: number;
    matchedTokens: number;
    sourceTokens: number;
  };
}

const APOSTROPHES = /[\u2018\u2019\u02bc]/g;

export function tokenize(text: string): string[] {
  return (text.normalize("NFKC").toLowerCase().replace(APOSTROPHES, "").match(/[\p{L}\p{N}]+/gu) ?? []).filter(Boolean);
}

export function extractNumbers(text: string): string[] {
  return text.normalize("NFKC").match(/\d+(?:[.,]\d+)*/g) ?? [];
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function countTokens(tokens: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  return counts;
}

export function buildSourceCorpus(sources: GroundingSource[]): {
  tokens: string[];
  counts: Map<string, number>;
  numbers: Set<string>;
  perSource: Map<string, { tokens: string[]; counts: Map<string, number> }>;
} {
  const perSource = new Map<string, { tokens: string[]; counts: Map<string, number> }>();
  const numbers = new Set<string>();
  const allTokens: string[] = [];
  for (const source of sources) {
    const tokens = tokenize(source.text);
    perSource.set(source.id, { tokens, counts: countTokens(tokens) });
    allTokens.push(...tokens);
    for (const n of extractNumbers(source.text)) numbers.add(n);
  }
  return { tokens: allTokens, counts: countTokens(allTokens), numbers, perSource };
}

/**
 * Order-independent token check. A draft that moves a sentence earlier than it
 * appeared in the transcript is still fully grounded; only words the sources
 * never contained count as insertions.
 */
export function findInsertions(draftTokens: string[], sourceCounts: Map<string, number>): InsertedToken[] {
  const draftCounts = countTokens(draftTokens);
  const inserted: InsertedToken[] = [];
  for (const [token, count] of draftCounts) {
    const available = sourceCounts.get(token) ?? 0;
    if (count > available) inserted.push({ token, extra: count - available });
  }
  return inserted.sort((a, b) => b.extra - a.extra || a.token.localeCompare(b.token));
}

export function attributeSentences(
  draftText: string,
  sources: GroundingSource[],
  corpus = buildSourceCorpus(sources)
): SentenceAttribution[] {
  return splitSentences(draftText).map((sentence) => {
    const tokens = tokenize(sentence);
    if (tokens.length === 0) return { sentence, sourceIds: [], coverage: 1 };
    const remaining = countTokens(tokens);
    let matched = 0;
    const sourceIds: string[] = [];
    // Greedy: take the sources that cover the most of this sentence first.
    const ranked = sources
      .map((source) => {
        const counts = corpus.perSource.get(source.id)?.counts ?? new Map<string, number>();
        let hits = 0;
        for (const [token, need] of remaining) {
          hits += Math.min(need, counts.get(token) ?? 0);
        }
        return { source, hits };
      })
      .sort((a, b) => b.hits - a.hits);

    for (const candidate of ranked) {
      if (candidate.hits === 0) continue;
      const counts = corpus.perSource.get(candidate.source.id)?.counts ?? new Map<string, number>();
      let used = 0;
      for (const [token, need] of remaining) {
        const take = Math.min(need, counts.get(token) ?? 0);
        if (take > 0) {
          remaining.set(token, need - take);
          used += take;
        }
      }
      if (used > 0) {
        matched += used;
        sourceIds.push(candidate.source.id);
      }
      if (matched >= tokens.length) break;
    }
    return { sentence, sourceIds, coverage: Number((matched / tokens.length).toFixed(3)) };
  });
}

/**
 * The cut list: source sentences the drafts did not use. `coverage` is the
 * share of that sentence's words that made it into any draft.
 */
export function findUnusedSpans(
  sources: GroundingSource[],
  draftTexts: string[],
  threshold = 0.5
): UnusedSpan[] {
  const usedCounts = countTokens(draftTexts.flatMap((text) => tokenize(text)));
  const unused: UnusedSpan[] = [];
  for (const source of sources) {
    for (const sentence of splitSentences(source.text)) {
      const tokens = tokenize(sentence);
      if (tokens.length < 3) continue;
      let matched = 0;
      for (const token of tokens) {
        const available = usedCounts.get(token) ?? 0;
        if (available > 0) {
          usedCounts.set(token, available - 1);
          matched += 1;
        }
      }
      const coverage = Number((matched / tokens.length).toFixed(3));
      if (coverage < threshold) {
        unused.push({ sourceId: source.id, label: source.label, text: sentence, coverage });
      }
    }
  }
  return unused.sort((a, b) => a.coverage - b.coverage);
}

export function verifyDraft(params: {
  draftText: string;
  sources: GroundingSource[];
  unusedThreshold?: number;
  siblingDrafts?: string[];
}): VerifyResult {
  const { draftText, sources, unusedThreshold = 0.5, siblingDrafts = [] } = params;
  const corpus = buildSourceCorpus(sources);
  const draftTokens = tokenize(draftText);
  const inserted = findInsertions(draftTokens, corpus.counts);

  // Numbers are checked separately and verbatim: an invented metric is the most
  // common hallucination in a "what I did today" post, and the one a judge tries.
  const numbers = extractNumbers(draftText).filter((n) => !corpus.numbers.has(n));

  const sourceMap = attributeSentences(draftText, sources, corpus);
  const unused = findUnusedSpans(sources, [draftText, ...siblingDrafts], unusedThreshold);
  const matchedTokens = draftTokens.length - inserted.reduce((sum, item) => sum + item.extra, 0);

  return {
    ok: inserted.length === 0 && numbers.length === 0,
    inserted,
    numbers,
    unused,
    sourceMap,
    stats: {
      draftTokens: draftTokens.length,
      matchedTokens,
      sourceTokens: corpus.tokens.length,
    },
  };
}

export interface VerifyAttempt {
  body: string;
  status: "ok" | "blocked";
  attempts: number;
  last: VerifyResult;
  history: VerifyResult[];
}

/**
 * Two strikes, then blocked. A draft that fails twice is shown as blocked with
 * the offending tokens, never silently passed and never quietly rewritten by a
 * model.
 */
export async function verifyWithRetry(params: {
  sources: GroundingSource[];
  generate: (attempt: number, previous: VerifyResult | null) => Promise<string>;
  maxAttempts?: number;
  unusedThreshold?: number;
}): Promise<VerifyAttempt> {
  const maxAttempts = params.maxAttempts ?? 2;
  const history: VerifyResult[] = [];
  let previous: VerifyResult | null = null;
  let body = "";

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    body = await params.generate(attempt, previous);
    const result = verifyDraft({
      draftText: body,
      sources: params.sources,
      unusedThreshold: params.unusedThreshold,
    });
    history.push(result);
    if (result.ok) {
      return { body, status: "ok", attempts: attempt, last: result, history };
    }
    previous = result;
  }

  return { body, status: "blocked", attempts: maxAttempts, last: history[history.length - 1], history };
}
