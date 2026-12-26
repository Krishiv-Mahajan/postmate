import { NextResponse } from "next/server";
import { getSamvaadProvisioningStatus, listSessionCalls } from "@/lib/sarvam/samvaad";

export async function GET() {
  return NextResponse.json({
    ok: true,
    samvaad: getSamvaadProvisioningStatus(),
    recentCalls: listSessionCalls(),
  });
}
