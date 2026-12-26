import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizePublicLiveRequest, sanitizeErrorMessage } from "@/lib/sarvam/config";
import { generateDrafts } from "@/lib/sarvam/client";

const GenerateRequestSchema = z.object({
  transcript: z.string().trim().min(10, "Please record or enter at least a short reflection (10+ characters).").max(6000),
  tone: z.enum(["hinglish-authentic", "crisp-builder", "reflective"]).default("hinglish-authentic"),
  languageCode: z.string().default("hi-IN"),
  handwrittenNote: z.string().max(4000).optional(),
});

export async function POST(req: Request) {
  try {
    const auth = authorizePublicLiveRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const body = await req.json();
    const parsed = GenerateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid generation request." },
        { status: 400 }
      );
    }

    const result = await generateDrafts(parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "Draft generation failed.") },
      { status: 502 }
    );
  }
}
