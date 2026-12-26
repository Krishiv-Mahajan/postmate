import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizePublicLiveRequest, sanitizeErrorMessage } from "@/lib/sarvam/config";
import { rankDraftsWithPrism } from "@/lib/sarvam/client";

const RankRequestSchema = z.object({
  transcript: z.string().min(1),
  drafts: z.array(
    z.object({
      id: z.string(),
      platform: z.enum(["linkedin", "x"]),
      title: z.string(),
      content: z.string(),
      hashtags: z.array(z.string()).default([]),
      groundingNotes: z.array(z.string()).default([]),
      characterCount: z.number(),
    })
  ).min(1),
});

export async function POST(req: Request) {
  try {
    const auth = authorizePublicLiveRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const body = await req.json();
    const parsed = RankRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid ranking request." },
        { status: 400 }
      );
    }

    const result = await rankDraftsWithPrism(parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "Draft ranking failed.") },
      { status: 502 }
    );
  }
}
