import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizePublicLiveRequest, sanitizeErrorMessage } from "@/lib/sarvam/config";
import { translateText } from "@/lib/sarvam/client";

const TranslateRequestSchema = z.object({
  text: z.string().trim().min(1, "Draft text is required.").max(6000),
  sourceLanguageCode: z.string().default("auto"),
  targetLanguageCode: z.string().min(2),
  mode: z.enum(["formal", "classic-colloquial", "modern-colloquial", "code-mixed"]).default("modern-colloquial"),
  outputScript: z.enum(["native", "roman"]).default("native"),
});

export async function POST(req: Request) {
  try {
    const auth = authorizePublicLiveRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const body = await req.json();
    const parsed = TranslateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid translation request." },
        { status: 400 }
      );
    }

    const result = await translateText(parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "Translation failed.") },
      { status: 502 }
    );
  }
}
