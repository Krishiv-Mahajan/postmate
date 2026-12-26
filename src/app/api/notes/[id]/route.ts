import { NextResponse } from "next/server";
import { getNotePage, updateNotePage } from "@/lib/db/repo";
import { getParseResults, getParseStatus } from "@/lib/notes/parse";
import { buildNotesDigest } from "@/lib/grounding/digest";
import { sanitizeErrorMessage } from "@/lib/sarvam/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Poll one page. This is the whole point: Parse is a job, not a response body. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const note = getNotePage(id);
  if (!note) return NextResponse.json({ error: "Page not found." }, { status: 404 });

  if (!note.parse_job_id || note.parse_status === "completed" || note.parse_status === "failed") {
    return NextResponse.json({ note, askAbout: JSON.parse(note.ask_about_json || "[]") });
  }

  try {
    const status = await getParseStatus(note.parse_job_id);
    if (status === "completed" || status === "partially_completed") {
      const result = await getParseResults(note.parse_job_id);
      const digest = buildNotesDigest(result.text);
      updateNotePage(note.id, {
        parse_status: status,
        blocks_json: JSON.stringify(result.blocks),
        extracted_text: result.text,
        digest: digest.digest,
        ask_about_json: JSON.stringify(digest.askAbout),
        warnings_json: JSON.stringify(result.warnings),
      });
      return NextResponse.json({ note: getNotePage(note.id), digest, askAbout: digest.askAbout });
    }

    updateNotePage(note.id, { parse_status: status });
    return NextResponse.json({ note: getNotePage(note.id), parseStatus: status });
  } catch (err) {
    const message = sanitizeErrorMessage(err, "Could not check that page.");
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
