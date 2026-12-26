import { NextResponse } from "next/server";
import { authorizePublicLiveRequest, extractSafeUploadMeta, sanitizeErrorMessage } from "@/lib/sarvam/config";
import { transcribeAudio } from "@/lib/sarvam/client";

export async function POST(req: Request) {
  try {
    const auth = authorizePublicLiveRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const form = await req.formData();
    const file = form.get("file");
    const languageCode = String(form.get("languageCode") ?? "hi-IN");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing audio file." }, { status: 400 });
    }

    const check = extractSafeUploadMeta(file, 10 * 1024 * 1024);
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }

    const result = await transcribeAudio(file, languageCode);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "Transcription failed.") },
      { status: 502 }
    );
  }
}
