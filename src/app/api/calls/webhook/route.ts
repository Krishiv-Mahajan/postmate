import { NextResponse } from "next/server";
import { sanitizeErrorMessage } from "@/lib/sarvam/config";
import { generateDrafts } from "@/lib/sarvam/client";
import {
  getSamvaadConfig,
  normalizeWebhookToCallRecord,
  recordSessionCall,
  SamvaadWebhookSchema,
} from "@/lib/sarvam/samvaad";

export async function POST(req: Request) {
  try {
    const cfg = getSamvaadConfig();
    if (!cfg.webhookSecret) {
      return NextResponse.json(
        {
          error: "Webhook verification is not configured on the server (missing SAMVAAD_WEBHOOK_SECRET).",
          status: "setup-required",
        },
        { status: 503 }
      );
    }

    const provided =
      req.headers.get("x-samvaad-webhook-secret")?.trim() ||
      req.headers.get("x-postmate-webhook-secret")?.trim();
    if (provided !== cfg.webhookSecret) {
      return NextResponse.json({ error: "Invalid webhook signature/secret." }, { status: 401 });
    }

    const body = await req.json();
    const parsed = SamvaadWebhookSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid Samvaad webhook payload." },
        { status: 400 }
      );
    }

    const callRecord = normalizeWebhookToCallRecord(parsed.data);
    recordSessionCall(callRecord);

    if (callRecord.status !== "connected" || callRecord.transcriptText.trim().length < 10) {
      return NextResponse.json({
        ok: true,
        callRecord,
        drafts: [],
      });
    }

    const generated = await generateDrafts({
      transcript: callRecord.transcriptText,
      tone: "hinglish-authentic",
      languageCode: callRecord.languageCode,
    });

    return NextResponse.json({
      ok: true,
      callRecord,
      drafts: generated.drafts,
      draftMode: generated.mode,
      provider: generated.provider,
    });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "Webhook processing failed.") },
      { status: 502 }
    );
  }
}
