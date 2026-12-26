import { NextResponse } from "next/server";
import { z } from "zod";
import { createInterview, ensureProfile, getInterview } from "@/lib/db/repo";
import { dialInterview } from "@/lib/calls/service";
import { sanitizeErrorMessage } from "@/lib/sarvam/config";

const OutboundSchema = z.object({
  // A call rings someone's phone. That is never a side effect of a page load or
  // a retry: the caller has to say, in the request, that the person agreed.
  optInConfirmed: z.literal(true),
  interviewId: z.string().optional(),
  scheduledFor: z.string().optional(),
  notesPageId: z.string().nullish(),
  notesDigest: z.string().max(2000).nullish(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = OutboundSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid call request." }, { status: 400 });
    }

    const profile = ensureProfile();
    let interviewId = parsed.data.interviewId ?? null;

    if (!interviewId) {
      const scheduledFor = parsed.data.scheduledFor ?? new Date().toISOString();
      const { interview } = createInterview({
        profileId: profile.id,
        scheduledFor,
        notesPageId: parsed.data.notesPageId ?? null,
        notesDigest: parsed.data.notesDigest ?? null,
      });
      interviewId = interview.id;
    }

    const result = await dialInterview({ interviewId });
    const interview = getInterview(interviewId);

    return NextResponse.json(
      {
        ...result,
        interviewId,
        interview,
        labelled: result.mode === "live" ? "live call" : "demo mode: no call was placed",
      },
      { status: result.httpStatus }
    );
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err, "Call request failed.") }, { status: 502 });
  }
}
