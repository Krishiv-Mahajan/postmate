import { getSarvamConfig, sanitizeErrorMessage } from "../sarvam/config";

/**
 * Document AI Parse is a job you poll, not a response body.
 *
 *   POST /doc-ai/v1/job/parse      -> { job_id, status: "pending", run_id }
 *   GET  /doc-ai/v1/job/{id}/status
 *   GET  /doc-ai/v1/job/{id}/results   (gzipped even when you don't ask)
 *
 * The earlier adapter read `markdown` off the POST response, which is never
 * there, so live handwriting always came back empty. This module is the fix.
 */

export interface ParseBlock {
  blockId: string;
  pageNum: number;
  text: string;
  layoutTag: string;
  readingOrder: number;
}

export type ParseStatus = "pending" | "processing" | "completed" | "partially_completed" | "failed" | "rejected" | "demo";

export interface ParseResult {
  mode: "live" | "demo";
  jobId: string | null;
  status: ParseStatus;
  blocks: ParseBlock[];
  text: string;
  warnings: string[];
  note?: string;
}

const PARSE_TIMEOUT_MS = 30_000;
const TERMINAL = new Set(["completed", "partially_completed", "failed", "rejected"]);

function parseBaseUrl(): string {
  return (process.env.SARVAM_API_BASE_URL || "https://api.sarvam.ai").replace(/\/+$/, "");
}

export async function createParseJob(params: {
  file: File;
  language: string;
  contentType: "handwritten" | "mixed" | "printed";
  idempotencyKey: string;
  fetchImpl?: typeof fetch;
}): Promise<ParseResult> {
  const cfg = getSarvamConfig();
  if (!cfg.apiKey) {
    return {
      mode: "demo",
      jobId: null,
      status: "demo",
      blocks: [],
      text: "",
      warnings: [],
      note: "No SARVAM_API_KEY: Document AI was not called. The page is stored as unparsed and nothing was invented in its place.",
    };
  }

  const form = new FormData();
  form.append("file", params.file, params.file.name || "page.jpg");
  form.append("language", params.language);
  form.append("content_type", params.contentType);
  form.append("output_format", "json");

  const doFetch = params.fetchImpl ?? fetch;
  const res = await doFetch(`${parseBaseUrl()}/doc-ai/v1/job/parse`, {
    method: "POST",
    headers: {
      "api-subscription-key": cfg.apiKey,
      "Idempotency-Key": params.idempotencyKey,
    },
    body: form,
    signal: AbortSignal.timeout(PARSE_TIMEOUT_MS),
  });

  const raw = await res.text().catch(() => "");
  if (!res.ok) {
    const hint = sanitizeErrorMessage(raw, "Document AI rejected the page");
    const explained = raw.includes("TEXT_LAYOUT_REQUIRES_DIGITAL_TEXT")
      ? "That page has no digital text layer for this content_type; try content_type=mixed or a photo of the page."
      : raw.includes("MODEL_INVALID")
        ? "Model id must be sarvam-vision-v1, not sarvam-vision."
        : hint;
    throw new Error(`Document AI parse failed (${res.status}): ${explained}`);
  }

  let jobId: string | null = null;
  let status: ParseStatus = "pending";
  try {
    const json = JSON.parse(raw) as { job_id?: string; status?: string };
    jobId = json.job_id ?? null;
    if (json.status && TERMINAL.has(json.status)) status = json.status as ParseStatus;
  } catch {
    jobId = null;
  }

  if (!jobId) {
    throw new Error("Document AI accepted the request but returned no job_id; treating the page as unparsed.");
  }

  return { mode: "live", jobId, status, blocks: [], text: "", warnings: [] };
}

export async function getParseStatus(jobId: string, fetchImpl?: typeof fetch): Promise<ParseStatus> {
  const cfg = getSarvamConfig();
  if (!cfg.apiKey) return "demo";
  const doFetch = fetchImpl ?? fetch;
  const res = await doFetch(`${parseBaseUrl()}/doc-ai/v1/job/${jobId}/status`, {
    method: "GET",
    headers: { "api-subscription-key": cfg.apiKey },
    signal: AbortSignal.timeout(PARSE_TIMEOUT_MS),
  });
  if (!res.ok) {
    const raw = await res.text().catch(() => "");
    throw new Error(`Document AI status failed (${res.status}): ${sanitizeErrorMessage(raw, "Status check failed")}`);
  }
  const json = (await res.json().catch(() => ({}))) as { status?: string };
  const status = json.status ?? "pending";
  return (TERMINAL.has(status) ? status : status === "processing" ? "processing" : "pending") as ParseStatus;
}

interface RawBlock {
  block_id?: string;
  text?: string;
  layout_tag?: string;
  reading_order?: number;
  page_num?: number;
}

export function flattenBlocks(payload: unknown): ParseBlock[] {
  const blocks: ParseBlock[] = [];
  const body = (payload ?? {}) as { documents?: Array<{ pages?: Array<{ page_num?: number; blocks?: RawBlock[] }> }> };
  for (const doc of body.documents ?? []) {
    for (const page of doc.pages ?? []) {
      for (const block of page.blocks ?? []) {
        const text = (block.text ?? "").trim();
        if (!text) continue;
        blocks.push({
          blockId: block.block_id ?? `block-${blocks.length + 1}`,
          pageNum: block.page_num ?? page.page_num ?? 1,
          text,
          layoutTag: block.layout_tag ?? "text",
          readingOrder: block.reading_order ?? blocks.length,
        });
      }
    }
  }
  return blocks.sort((a, b) => a.pageNum - b.pageNum || a.readingOrder - b.readingOrder);
}

export async function getParseResults(jobId: string, fetchImpl?: typeof fetch): Promise<ParseResult> {
  const cfg = getSarvamConfig();
  if (!cfg.apiKey) {
    return { mode: "demo", jobId, status: "demo", blocks: [], text: "", warnings: [] };
  }
  const doFetch = fetchImpl ?? fetch;
  const res = await doFetch(`${parseBaseUrl()}/doc-ai/v1/job/${jobId}/results`, {
    method: "GET",
    headers: { "api-subscription-key": cfg.apiKey, "Accept-Encoding": "gzip" },
    signal: AbortSignal.timeout(PARSE_TIMEOUT_MS),
  });
  if (!res.ok) {
    const raw = await res.text().catch(() => "");
    throw new Error(`Document AI results failed (${res.status}): ${sanitizeErrorMessage(raw, "Results fetch failed")}`);
  }
  const json = (await res.json().catch(() => ({}))) as { status?: string };
  const blocks = flattenBlocks(json);
  const warnings: string[] = [];
  if (blocks.length === 0) {
    warnings.push("Parse finished but returned no text blocks. Check the photo (glare, crop, angle) before trusting an empty page.");
  }
  return {
    mode: "live",
    jobId,
    status: (json.status ?? "completed") as ParseStatus,
    blocks,
    text: blocks.map((b) => b.text).join("\n"),
    warnings,
  };
}

/**
 * Bounded polling for the route that waits inline. The background path uses the
 * jobs table instead: results are kept only 8 days and a retry loop is more
 * reliable than one long request.
 */
export async function pollParseJob(params: {
  jobId: string;
  attempts?: number;
  intervalMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}): Promise<ParseResult> {
  const attempts = params.attempts ?? 6;
  const intervalMs = params.intervalMs ?? 1500;
  const sleep = params.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  for (let i = 0; i < attempts; i += 1) {
    const status = await getParseStatus(params.jobId, params.fetchImpl);
    if (status === "completed" || status === "partially_completed") {
      const results = await getParseResults(params.jobId, params.fetchImpl);
      return { ...results, status };
    }
    if (status === "failed" || status === "rejected") {
      return {
        mode: "live",
        jobId: params.jobId,
        status,
        blocks: [],
        text: "",
        warnings: [`Document AI finished with status ${status}; nothing was extracted.`],
      };
    }
    if (i < attempts - 1) await sleep(intervalMs);
  }

  return {
    mode: "live",
    jobId: params.jobId,
    status: "processing",
    blocks: [],
    text: "",
    warnings: ["Parse is still running; the page is stored and will fill in when the job finishes."],
  };
}
