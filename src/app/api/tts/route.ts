import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizePublicLiveRequest, sanitizeErrorMessage } from "@/lib/sarvam/config";
import { synthesizeSpeech } from "@/lib/sarvam/client";

const TtsRequestSchema = z.object({
  text: z.string().trim().min(1, "Draft text is required.").max(2500),
  languageCode: z.string().default("en-IN"),
  speaker: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const auth = authorizePublicLiveRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const body = await req.json();
    const parsed = TtsRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid TTS request." },
        { status: 400 }
      );
    }

    const result = await synthesizeSpeech(parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "Audio preview failed.") },
      { status: 502 }
    );
  }
}
