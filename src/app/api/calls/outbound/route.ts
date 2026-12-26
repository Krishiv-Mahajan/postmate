import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizePublicLiveRequest, sanitizeErrorMessage } from "@/lib/sarvam/config";
import { initiateInstantOutboundCall, maskPhoneNumber } from "@/lib/sarvam/samvaad";

const OutboundSchema = z.object({
  userPhoneNumber: z
    .string()
    .trim()
    .regex(/^\+?[1-9]\d{7,14}$/, "Enter a valid phone number with country code (e.g. +919876543210)."),
  optInConfirmed: z.boolean().refine((v) => v === true, {
    message: "Explicit opt-in consent is required before scheduling a call.",
  }),
});

export async function POST(req: Request) {
  try {
    const auth = authorizePublicLiveRequest(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await req.json();
    const parsed = OutboundSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid outbound call request." },
        { status: 400 }
      );
    }

    const result = await initiateInstantOutboundCall(parsed.data);
    return NextResponse.json({
      ...result,
      phoneMasked: maskPhoneNumber(parsed.data.userPhoneNumber),
    });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err, "Could not initiate outbound call.") },
      { status: 502 }
    );
  }
}
