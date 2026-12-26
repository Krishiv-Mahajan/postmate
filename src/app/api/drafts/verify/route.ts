import { NextResponse } from "next/server";
import { z } from "zod";
import { getInterview, insertDraft } from "@/lib/db/repo";
import { buildSourcesForInterview } from "@/lib/grounding/sources";
import { verifyDraft } from "@/lib/grounding/verify";
import { sanitizeErrorMessage } from "@/lib/sarvam/config";

export const runtime = "nodejs";

const VerifySchema = z.object({
  interviewId: z.string(),
  persist: z.boolean().default(false),
  drafts: z
    .array(
      z.object({
        platform: z.enum(["linkedin", "x"]),
        body: z.string().min(1),
        language: z.string().optional(),
        mode: z.string().optional(),
      })
    )
    .min(1),
});

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = VerifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid verify request." }, { status: 400 });
    }

    const interview = getInterview(parsed.data.interviewId);
    if (!interview) {
      return NextResponse.json({ error: "Interview not found." }, { status: 404 });
    }

    const sources = buildSourcesForInterview(interview);
    if (sources.length === 0) {
      return NextResponse.json(
        {
          error: "No sources for this interview yet: no transcript and no parsed page. There is nothing a draft could be grounded in.",
          sources: 0,
        },
        { status: 409 }
      );
    }

    const siblings = parsed.data.drafts.map((d) => d.body);
    const results = parsed.data.drafts.map((draft) => {
      const result = verifyDraft({
        draftText: draft.body,
        sources,
        siblingDrafts: siblings.filter((text) => text !== draft.body),
      });
      if (parsed.data.persist) {
        insertDraft({
          interviewId: interview.id,
          platform: draft.platform,
          body: draft.body,
          language: draft.language,
          mode: draft.mode,
          sourceMapJson: JSON.stringify(result.sourceMap),
          diffJson: JSON.stringify({ inserted: result.inserted, numbers: result.numbers, stats: result.stats }),
          cutListJson: JSON.stringify(result.unused),
          verifyStatus: result.ok ? "ok" : "failed",
        });
      }
      return { platform: draft.platform, ...result };
    });

    return NextResponse.json({
      interviewId: interview.id,
      sourceCount: sources.length,
      allGrounded: results.every((r) => r.ok),
      results,
    });
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err, "Verification failed.") }, { status: 502 });
  }
}
