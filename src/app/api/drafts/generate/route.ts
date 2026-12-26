import { NextResponse } from "next/server";
import { z } from "zod";
import { clearDraftsForInterview, getInterview, insertDraft } from "@/lib/db/repo";
import { buildSourcesForInterview } from "@/lib/grounding/sources";
import { generateGroundedDrafts } from "@/lib/drafts/generate";
import { sanitizeErrorMessage } from "@/lib/sarvam/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Schema = z.object({
  interviewId: z.string(),
  persist: z.boolean().default(true),
});

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = Schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
    }

    const interview = getInterview(parsed.data.interviewId);
    if (!interview) return NextResponse.json({ error: "Interview not found." }, { status: 404 });

    const sources = buildSourcesForInterview(interview);
    const result = await generateGroundedDrafts({ sources });

    if (parsed.data.persist) {
      const replaced = clearDraftsForInterview(interview.id);
      for (const draft of result.drafts) {
        insertDraft({
          interviewId: interview.id,
          platform: draft.platform,
          body: draft.body,
          sourceMapJson: JSON.stringify(draft.verify.sourceMap),
          diffJson: JSON.stringify({
            inserted: draft.verify.inserted,
            numbers: draft.verify.numbers,
            stats: draft.verify.stats,
          }),
          cutListJson: JSON.stringify(draft.verify.unused),
          verifyStatus: draft.status,
        });
      }
    }

    return NextResponse.json({
      interviewId: interview.id,
      mode: result.mode,
      provider: result.provider,
      stories: result.stories,
      drafts: result.drafts.map((d) => ({
        platform: d.platform,
        title: d.title,
        body: d.body,
        status: d.status,
        attempts: d.attempts,
        inserted: d.verify.inserted,
        numbers: d.verify.numbers,
        sourceMap: d.verify.sourceMap,
        characters: d.body.length,
      })),
      replacedPreviousDrafts: parsed.data.persist ? true : false,
      cutList: result.cutList,
      warnings: result.warnings,
      labelled: result.mode === "live" ? "live model" : "demo mode: no model called",
    });
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err, "Draft generation failed.") }, { status: 502 });
  }
}
