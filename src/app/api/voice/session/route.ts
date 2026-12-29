import { NextResponse } from "next/server";
import { z } from "zod";
import { applyCallOutcome, applyTranscript, createInterview, ensureProfile } from "@/lib/db/repo";
import { buildSourcesForInterview } from "@/lib/grounding/sources";
import { durationSeconds, transcriptJson, type VoiceTurn } from "@/lib/voice/interviewer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Schema = z.object({
  turns: z
    .array(
      z.object({
        role: z.enum(["agent", "user"]),
        text: z.string().trim().min(1).max(4000),
      })
    )
    .min(2),
  language: z.string().default("hi-IN"),
  notesPageId: z.string().nullish(),
  notesDigest: z.string().max(2000).nullish(),
});

/**
 * Turn a finished browser conversation into an interview row, so the transcript
 * flows into the same source builder, grounding check and drafts as a phone call
 * would. `transcript_source: "browser"` is what the app shows to say where the
 * words came from; nothing here pretends a phone rang.
 */
export async function POST(req: Request) {
  try {
    const parsed = Schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid session." }, { status: 400 });
    }
    const turns = parsed.data.turns as VoiceTurn[];
    if (!turns.some((turn) => turn.role === "user")) {
      return NextResponse.json({ error: "Nothing was said yet: the transcript has no turns from you." }, { status: 400 });
    }

    const profile = ensureProfile();
    const { interview } = createInterview({
      profileId: profile.id,
      scheduledFor: new Date().toISOString(),
      notesPageId: parsed.data.notesPageId ?? null,
      notesDigest: parsed.data.notesDigest ?? null,
    });

    applyCallOutcome({
      interviewId: interview.id,
      status: "done",
      durationS: durationSeconds(turns),
      interactionId: null,
      failureReason: null,
      webhookPayloadJson: JSON.stringify({ source: "browser", turns: turns.length }),
      finalVariablesJson: null,
    });
    applyTranscript({
      interviewId: interview.id,
      transcriptJson: transcriptJson(turns),
      language: parsed.data.language,
      source: "browser",
    });

    const stored = { ...interview, transcript_json: transcriptJson(turns) };
    const sources = buildSourcesForInterview(stored);

    return NextResponse.json({
      interviewId: interview.id,
      turns: turns.length,
      sources: sources.length,
      note: "Saved as a browser interview. No phone was involved; the transcript is what you said into the microphone.",
    });
  } catch (err) {
    const e = err as Error;
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
