import { isRealSecret } from "../sarvam/config";

/**
 * Cron and internal endpoints are not public API. When SCHEDULER_TOKEN is set the
 * caller must present it; when it is not set (local dev, demo) the route stays
 * open so the app works out of the box, and the health endpoint says so.
 */
export function requireSchedulerToken(req: Request): { ok: true } | { ok: false; status: number; error: string } {
  const expected = isRealSecret(process.env.SCHEDULER_TOKEN);
  if (!expected) return { ok: true };
  const provided = req.headers.get("x-postmate-scheduler-token")?.trim();
  if (provided !== expected) {
    return { ok: false, status: 401, error: "Scheduler token missing or wrong." };
  }
  return { ok: true };
}

export function isSchedulerProtected(): boolean {
  return isRealSecret(process.env.SCHEDULER_TOKEN) !== null;
}
