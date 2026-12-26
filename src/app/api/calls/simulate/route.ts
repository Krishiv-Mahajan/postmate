import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizePublicLiveRequest, sanitizeErrorMessage } from "@/lib/sarvam/config";
import { generateDrafts } from "@/lib/sarvam/client";
import {
  formatTurnsToTranscript,
  generateAdaptiveFollowUp,
  recordSessionCall,
} from "@/lib/sarvam/samvaad";
import { SYNTHETIC_CALL_TURNS, type CallRecord } from "@/lib/types";

const SimulateSchema = z.object({
  action: z.enum(["turn", "complete"]),
  turns: z
    .array(
      z.object({
        role: z.enum(["agent", "user"]),
        text: z.string(),
      })
    )
    .optional(),
  languageCode: z.string().default("hi-IN"),
  tone: z.enum(["hinglish-authentic", "crisp-builder", "reflective"]).default("hinglish-authentic"),
  handwrittenNote: z.string().max(4000).optional(),
});

export async function POST(req: Request) {
  try {
    const auth = authorizePublicLiveRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await req.json();
    const parsed = SimulateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid simulation request." },
        { status: 400 }
      );
    }

    const turns = parsed.data.turns && parsed.data.turns.length > 0 ? parsed.data.turns : SYNTHETIC_CALL_TURNS;

    if (parsed.data.action === "turn") {
      const followUp = generateAdaptiveFollowUp(parsed.data.turns ?? []);
      return NextResponse.json({
        ok: true,
        mode: "simulated",
        reply: followUp.reply,
        done: followUp.done,
      });
    }

    const transcriptText = formatTurnsToTranscript(turns);
    const generated = await generateDrafts({
      transcript: transcriptText,
      tone: parsed.data.tone,
      languageCode: parsed.data.languageCode,
      handwrittenNote: parsed.data.handwrittenNote,
    });

    const callRecord: CallRecord = {
      id: `sim-${Date.now()}`,
      createdAt: new Date().toISOString(),
      scheduledFor: new Date().toISOString(),
      status: "simulated",
      mode: "simulated",
      languageCode: parsed.data.languageCode,
      durationSeconds: 78,
      turns,
      transcriptText,
    };
    recordSessionCall(callRecord);

    return NextResponse.json({
      ok: true,
      callRecord,
      drafts: generated.drafts,
      draftMode: generated.mode,
      provider: generated.provider,
    });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "Simulated interview failed.") },
      { status: 502 }
    );
  }
}
