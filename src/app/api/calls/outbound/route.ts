import { NextResponse } from "next/server";
import { z } from "zod";
import { createInterview, ensureProfile, getInterview } from "@/lib/db/repo";
import { dialInterview, scheduleCallJob } from "@/lib/calls/service";
import { normalizeIndianMobile } from "@/lib/calls/phone";
import { sanitizeErrorMessage } from "@/lib/sarvam/config";

const OutboundSchema = z.object({
  // A call rings someone's phone. That is never a side effect of a page load or
  // a retry: the caller has to say, in the request, that the person agreed.
  optInConfirmed: z.literal(true),
  // The number the person typed. Omitted means the profile's own number.
  phone: z.string().max(24).optional(),
  // Optional. A time in the future queues the call instead of placing it now.
  scheduledFor: z.string().max(64).optional(),
  // TRAI scrubbing is our responsibility, so an unchecked number needs this.
  dndAcknowledged: z.boolean().optional(),
  interviewId: z.string().optional(),
  notesPageId: z.string().nullish(),
  notesDigest: z.string().max(2000).nullish(),
});

/** A scheduled time has to be far enough out to be a schedule, not a race. */
const SCHEDULE_FLOOR_MS = 60_000;

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = OutboundSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid call request." }, { status: 400 });
    }

    let callTo: string | null = null;
    if (parsed.data.phone) {
      const normalized = normalizeIndianMobile(parsed.data.phone);
      if (!normalized.ok) return NextResponse.json({ error: normalized.error }, { status: 400 });
      callTo = normalized.e164 ?? null;
      if (!parsed.data.dndAcknowledged) {
        return NextResponse.json(
          {
            error:
              "Confirm the number is yours or the person agreed to the call, and that it is not on the do-not-disturb list.",
          },
          { status: 400 }
        );
      }
    }

    const when = parsed.data.scheduledFor ? new Date(parsed.data.scheduledFor) : null;
    if (when && Number.isNaN(when.getTime())) {
      return NextResponse.json({ error: "That is not a valid time." }, { status: 400 });
    }
    const scheduled = Boolean(when && when.getTime() > Date.now() + SCHEDULE_FLOOR_MS);

    const profile = ensureProfile();
    const interviewId =
      parsed.data.interviewId ??
      createInterview({
        profileId: profile.id,
        scheduledFor: (scheduled && when ? when : new Date()).toISOString(),
        notesPageId: parsed.data.notesPageId ?? null,
        notesDigest: parsed.data.notesDigest ?? null,
        callTo,
      }).interview.id;

    if (scheduled && when && process.env.POSTMATE_SCHEDULER_ARMED !== "true") {
      return NextResponse.json(
        {
          error:
            "Scheduling is off on this deployment: nothing would fire the call. Set POSTMATE_SCHEDULER_ARMED=true once the five-minute tick is installed, or call now.",
        },
        { status: 409 }
      );
    }

    if (scheduled && when) {
      const job = scheduleCallJob(getInterview(interviewId)!, when.toISOString());
      return NextResponse.json(
        {
          mode: "scheduled",
          status: "scheduled",
          interviewId,
          scheduledFor: when.toISOString(),
          jobId: job.id,
          to: callTo,
          // Nothing has been dialled yet. The UI must not show a confirmed call.
          note: "Queued. No call has been placed; it goes out at that time.",
        },
        { status: 202 }
      );
    }

    const result = await dialInterview({ interviewId });
    const interview = getInterview(interviewId);

    return NextResponse.json(
      {
        ...result,
        interviewId,
        to: callTo ?? profile.phone_e164,
        interview,
        labelled: result.mode === "live" ? "live call" : "demo mode: no call was placed",
      },
      { status: result.httpStatus }
    );
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err, "Call request failed.") }, { status: 502 });
  }
}
