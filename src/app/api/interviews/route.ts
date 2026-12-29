import { NextResponse } from "next/server";
import { z } from "zod";
import { createInterview, ensureProfile, listInterviews } from "@/lib/db/repo";
import { scheduleCallJob, voiceStatus } from "@/lib/calls/service";
import { nextOccurrence, formatInZone } from "@/lib/time/next-call";
import { sanitizeErrorMessage } from "@/lib/sarvam/config";
import { hydrateFromRemote } from "@/lib/db/remote";

export const dynamic = "force-dynamic";

const CreateSchema = z.object({
  scheduledFor: z.string().optional(),
  notesPageId: z.string().nullish(),
  notesDigest: z.string().max(2000).nullish(),
  callTimeLocal: z.string().optional(),
});

export async function GET() {
  try {
    return await readInterviews();
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    return NextResponse.json(
      { error: sanitizeErrorMessage(`${e.code ?? e.name}: ${e.message}`) },
      { status: 500 }
    );
  }
}

async function readInterviews() {
  await hydrateFromRemote();
  const profile = ensureProfile();
  const interviews = listInterviews(profile.id, 30);
  return NextResponse.json({
    profile,
    interviews,
    voice: voiceStatus(),
    nextScheduled: interviews.find((i) => i.status === "scheduled") ?? null,
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = CreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid interview request." }, { status: 400 });
    }

    const profile = ensureProfile(
      parsed.data.callTimeLocal ? { call_time_local: parsed.data.callTimeLocal } : undefined
    );

    const scheduledFor =
      parsed.data.scheduledFor ?? nextOccurrence(profile.call_time_local, profile.timezone).toISOString();

    const { interview, created } = createInterview({
      profileId: profile.id,
      scheduledFor,
      notesPageId: parsed.data.notesPageId ?? null,
      notesDigest: parsed.data.notesDigest ?? null,
    });

    const job = created ? scheduleCallJob(interview, scheduledFor) : null;

    return NextResponse.json(
      {
        interview,
        created,
        jobId: job?.id ?? null,
        scheduledForLabel: formatInZone(new Date(scheduledFor), profile.timezone),
        voice: voiceStatus(),
      },
      { status: created ? 201 : 200 }
    );
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err, "Could not schedule the call.") }, { status: 400 });
  }
}
