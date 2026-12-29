import { NextResponse } from "next/server";
import { hydrateFromRemote } from "@/lib/db/remote";
import { getInterview, listDrafts, getNotePage } from "@/lib/db/repo";
import { buildSourcesForInterview } from "@/lib/grounding/sources";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  await hydrateFromRemote();
  const { id } = await ctx.params;
  const interview = getInterview(id);
  if (!interview) {
    return NextResponse.json({ error: "Interview not found." }, { status: 404 });
  }

  const sources = buildSourcesForInterview(interview);
  const notePage = interview.notes_page_id ? getNotePage(interview.notes_page_id) : null;

  return NextResponse.json({
    interview,
    drafts: listDrafts(interview.id),
    sources: sources.map((s) => ({ id: s.id, kind: s.kind, label: s.label, lang: s.lang, characters: s.text.length })),
    notePage: notePage
      ? {
          id: notePage.id,
          parseStatus: notePage.parse_status,
          digest: notePage.digest,
          askAbout: JSON.parse(notePage.ask_about_json || "[]"),
          characters: (notePage.extracted_text ?? "").length,
        }
      : null,
  });
}
