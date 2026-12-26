import { NextResponse } from "next/server";
import { authorizePublicLiveRequest, extractSafeUploadMeta, sanitizeErrorMessage } from "@/lib/sarvam/config";
import { dictateEdit } from "@/lib/sarvam/client";

export async function POST(req: Request) {
  try {
    const auth = authorizePublicLiveRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const form = await req.formData();
    const file = form.get("file");
    const currentDraft = String(form.get("currentDraft") ?? "");
    const languageCode = String(form.get("languageCode") ?? "hi-IN");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing audio clip for voice editing." }, { status: 400 });
    }
    const check = extractSafeUploadMeta(file, 10 * 1024 * 1024);
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }

    const result = await dictateEdit({ file, currentDraft, languageCode });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "Voice edit failed.") },
      { status: 502 }
    );
  }
}
