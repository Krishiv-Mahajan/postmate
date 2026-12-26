import { NextResponse } from "next/server";
import { requireSchedulerToken } from "@/lib/api/guard";
import { runSchedulerTick } from "@/lib/calls/service";
import { sanitizeErrorMessage } from "@/lib/sarvam/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function tick(req: Request) {
  const guard = requireSchedulerToken(req);
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  try {
    const result = await runSchedulerTick();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err, "Scheduler tick failed.") }, { status: 500 });
  }
}

export async function POST(req: Request) {
  return tick(req);
}

export async function GET(req: Request) {
  return tick(req);
}
