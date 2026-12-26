import { after, NextResponse } from "next/server";
import { fetchAndStoreTranscript, handleWebhookDelivery } from "@/lib/calls/service";
import { sanitizeErrorMessage } from "@/lib/sarvam/config";

export const runtime = "nodejs";

/**
 * Returns 2xx fast and does the transcript work after the response: a webhook
 * that times out gets retried, and retries are how you end up with duplicates.
 */
export async function POST(req: Request) {
  let rawBody = "";
  try {
    rawBody = await req.text();
    const outcome = handleWebhookDelivery({
      rawBody,
      signature: req.headers.get("sarvam-signature"),
      timestamp: req.headers.get("sarvam-timestamp"),
    });

    if (outcome.httpStatus === 200 && outcome.needsTranscript && outcome.interviewId) {
      const interviewId = outcome.interviewId;
      const interactionId = outcome.needsTranscript;
      const work = async () => {
        await fetchAndStoreTranscript({ interviewId, interactionId });
      };
      try {
        after(work);
      } catch {
        // Outside a request scope (tests): do the work inline instead of dropping it.
        await work();
      }
    }

    return NextResponse.json(outcome.body, { status: outcome.httpStatus });
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err, "Webhook handling failed.") }, { status: 500 });
  }
}
