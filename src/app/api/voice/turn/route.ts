import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizePublicLiveRequest, sanitizeErrorMessage } from "@/lib/sarvam/config";
import { chatText } from "@/lib/sarvam/client";
import { INTERVIEWER_SYSTEM, demoReply, toMessages, type VoiceTurn } from "@/lib/voice/interviewer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Schema = z.object({
  turns: z
    .array(
      z.object({
        role: z.enum(["agent", "user"]),
        text: z.string().trim().min(1).max(2000),
      })
    )
    .min(1),
  notesDigest: z.string().max(2000).nullish(),
});

/** One interviewer turn: what the agent says next, given the conversation so far. */
export async function POST(req: Request) {
  try {
    const auth = authorizePublicLiveRequest(req);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const parsed = Schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid turn." }, { status: 400 });
    }

    const turns = parsed.data.turns as VoiceTurn[];
    const system = parsed.data.notesDigest
      ? `${INTERVIEWER_SYSTEM}\n\nTheir written page said: """${parsed.data.notesDigest.slice(0, 600)}"""`
      : INTERVIEWER_SYSTEM;

    const result = await chatText({ system, messages: toMessages(turns), maxTokens: 160 });
    if (result.mode === "demo") {
      return NextResponse.json({ reply: demoReply(turns), mode: "demo" });
    }
    if (!result.text) {
      return NextResponse.json({ error: "The model returned an empty turn." }, { status: 502 });
    }
    return NextResponse.json({ reply: result.text, mode: "live" });
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err, "The interviewer could not answer.") }, { status: 502 });
  }
}
