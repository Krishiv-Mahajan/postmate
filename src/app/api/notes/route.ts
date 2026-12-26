import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { createNotePage, createJob, ensureProfile, getNotePage, updateNotePage } from "@/lib/db/repo";
import { createParseJob, pollParseJob } from "@/lib/notes/parse";
import { buildNotesDigest } from "@/lib/grounding/digest";
import { extractSafeUploadMeta, sanitizeErrorMessage } from "@/lib/sarvam/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CONTENT_TYPES = new Set(["handwritten", "mixed", "printed"]);

export async function POST(req: Request) {
  let noteId: string | null = null;
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing image or PDF of the page." }, { status: 400 });
    }
    const check = extractSafeUploadMeta(file, 10 * 1024 * 1024);
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }

    const language = String(form.get("language") ?? "hi-IN");
    const contentTypeRaw = String(form.get("contentType") ?? "handwritten");
    const contentType = (CONTENT_TYPES.has(contentTypeRaw) ? contentTypeRaw : "handwritten") as
      | "handwritten"
      | "mixed"
      | "printed";
    const wait = String(form.get("wait") ?? "") === "1";

    const profile = ensureProfile();
    const note = createNotePage({
      profileId: profile.id,
      fileName: file.name || "page.jpg",
      language,
      contentType,
      idempotencyKey: randomUUID(),
    });
    noteId = note.id;

    const job = await createParseJob({
      file,
      language,
      contentType,
      idempotencyKey: note.idempotency_key as string,
    });

    if (job.status === "demo" || !job.jobId) {
      updateNotePage(note.id, {
        parse_status: "demo",
        warnings_json: JSON.stringify([job.note ?? "Document AI not called: no key."]),
      });
      return NextResponse.json(
        {
          note: getNotePage(note.id),
          parse: { mode: "demo", note: job.note },
          labelled: "demo mode: the page was stored but not parsed",
        },
        { status: 202 }
      );
    }

    updateNotePage(note.id, { parse_job_id: job.jobId, parse_status: job.status });

    if (wait) {
      const result = await pollParseJob({ jobId: job.jobId, attempts: 5, intervalMs: 1200 });
      const digest = buildNotesDigest(result.text);
      updateNotePage(note.id, {
        parse_status: result.status,
        blocks_json: JSON.stringify(result.blocks),
        extracted_text: result.text,
        digest: digest.digest,
        ask_about_json: JSON.stringify(digest.askAbout),
        warnings_json: JSON.stringify(result.warnings),
      });
      return NextResponse.json({
        note: getNotePage(note.id),
        parse: {
          mode: result.mode,
          jobId: result.jobId,
          status: result.status,
          blocks: result.blocks.length,
          characters: result.text.length,
          warnings: result.warnings,
        },
        digest,
      });
    }

    createJob({
      kind: "parse_poll",
      runAt: new Date(Date.now() + 3000).toISOString(),
      payload: { notePageId: note.id },
    });

    return NextResponse.json(
      {
        note: getNotePage(note.id),
        parse: { mode: job.mode, jobId: job.jobId, status: job.status },
        next: `Poll GET /api/notes/${note.id}`,
      },
      { status: 202 }
    );
  } catch (err) {
    const message = sanitizeErrorMessage(err, "Could not read that page.");
    if (noteId) {
      updateNotePage(noteId, { parse_status: "failed", warnings_json: JSON.stringify([message]) });
    }
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
