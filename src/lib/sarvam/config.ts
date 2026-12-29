export interface SarvamConfig {
  apiKey: string | null;
  baseUrl: string;
  sttModel: string;
  llmModel: string;
  translateModel: string;
  ttsModel: string;
  ttsSpeaker: string;
  dictateModel: string;
  prismModel: string;
}

export interface DeploymentGuardStatus {
  isPublicDeployment: boolean;
  liveAllowed: boolean;
  accessControlConfigured: boolean;
  hourlyBudgetLimit: number;
  hourlyBudgetUsed: number;
  reason: string;
}

const PLACEHOLDER_KEYS = new Set([
  "",
  "your_sarvam_api_key_here",
  "your_access_token_here",
  "changeme",
  "placeholder",
  "sk-placeholder",
]);

export function isRealSecret(raw: string | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || PLACEHOLDER_KEYS.has(trimmed.toLowerCase())) return null;
  return trimmed;
}

export function isPublicDeployment(): boolean {
  return (
    process.env.POSTMATE_PUBLIC_DEPLOYMENT === "true" ||
    process.env.VERCEL === "1" ||
    process.env.RAILWAY_ENVIRONMENT !== undefined ||
    process.env.RENDER === "true" ||
    process.env.FLY_APP_NAME !== undefined
  );
}

export function getHourlyBudgetLimit(): number {
  // A public deployment spends the owner's credits for whoever presses a button,
  // so its default ceiling is lower than a local run's.
  const fallback = isPublicDeployment() ? 20 : 60;
  const parsed = Number(process.env.POSTMATE_MAX_LIVE_REQUESTS_PER_HOUR ?? String(fallback));
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

// In-memory hourly live-call counter to prevent accidental credit burn.
let budgetWindowStart = Date.now();
let budgetCount = 0;

export function resetHourlyBudgetForTests(): void {
  budgetWindowStart = Date.now();
  budgetCount = 0;
}

export function consumeLiveBudget(): { ok: true; used: number; limit: number } | { ok: false; used: number; limit: number } {
  const limit = getHourlyBudgetLimit();
  const now = Date.now();
  if (now - budgetWindowStart >= 3_600_000) {
    budgetWindowStart = now;
    budgetCount = 0;
  }
  if (budgetCount >= limit) {
    return { ok: false, used: budgetCount, limit };
  }
  budgetCount += 1;
  return { ok: true, used: budgetCount, limit };
}

export function getDeploymentGuardStatus(): DeploymentGuardStatus {
  const rawKey = isRealSecret(process.env.SARVAM_API_KEY);
  const publicEnv = isPublicDeployment();
  const allowPublicLive = process.env.POSTMATE_ALLOW_LIVE_PUBLIC === "true";
  const accessToken = isRealSecret(process.env.POSTMATE_ACCESS_TOKEN);
  const limit = getHourlyBudgetLimit();

  if (!rawKey) {
    return {
      isPublicDeployment: publicEnv,
      liveAllowed: false,
      accessControlConfigured: Boolean(accessToken),
      hourlyBudgetLimit: limit,
      hourlyBudgetUsed: budgetCount,
      reason: "No SARVAM_API_KEY configured; running in Demo Mode.",
    };
  }

  if (publicEnv && !allowPublicLive) {
    return {
      isPublicDeployment: true,
      liveAllowed: false,
      accessControlConfigured: Boolean(accessToken),
      hourlyBudgetLimit: limit,
      hourlyBudgetUsed: budgetCount,
      reason:
        "Public deployment detected: live Sarvam API calls stay off until POSTMATE_ALLOW_LIVE_PUBLIC=true. The hourly budget guard applies when they are on.",
    };
  }

  return {
    isPublicDeployment: publicEnv,
    liveAllowed: true,
    accessControlConfigured: Boolean(accessToken),
    hourlyBudgetLimit: limit,
    hourlyBudgetUsed: budgetCount,
    reason: publicEnv
      ? accessToken
        ? "Public live mode enabled with an access token and the hourly budget guard."
        : `Public live mode enabled with the hourly budget guard only (${limit}/hour). No access token is set, so anyone with the link can spend those calls.`
      : "Local live mode enabled via server-side SARVAM_API_KEY.",
  };
}

export function authorizePublicLiveRequest(req: Request): { ok: true } | { ok: false; status: number; error: string } {
  const guard = getDeploymentGuardStatus();
  if (!guard.liveAllowed) {
    return { ok: true }; // Demo mode does not spend credits
  }
  if (guard.isPublicDeployment) {
    // The token is optional: when it is set, only callers holding it get through.
    // When it is not, the hourly budget guard is the only thing bounding spend,
    // which is a deliberate choice for a judged demo, not an oversight.
    const expected = isRealSecret(process.env.POSTMATE_ACCESS_TOKEN);
    if (expected) {
      const provided = req.headers.get("x-postmate-access-token")?.trim();
      if (provided !== expected) {
        return {
          ok: false,
          status: 401,
          error: "Public live mode requires a valid x-postmate-access-token header.",
        };
      }
    }
  }
  return { ok: true };
}

export function getSarvamConfig(): SarvamConfig {
  const guard = getDeploymentGuardStatus();
  const rawKey = guard.liveAllowed ? isRealSecret(process.env.SARVAM_API_KEY) : null;

  return {
    apiKey: rawKey,
    baseUrl: (process.env.SARVAM_API_BASE_URL || "https://api.sarvam.ai").replace(/\/+$/, ""),
    sttModel: process.env.SARVAM_STT_MODEL || "saaras:v4",
    llmModel: process.env.SARVAM_LLM_MODEL || "sarvam-105b",
    translateModel: process.env.SARVAM_TRANSLATE_MODEL || "mayura:v1",
    ttsModel: process.env.SARVAM_TTS_MODEL || "bulbul:v4-flash",
    ttsSpeaker: process.env.SARVAM_TTS_SPEAKER || "simran_en_customer",
    dictateModel: process.env.SARVAM_DICTATE_MODEL || "dictate-v1",
    prismModel: process.env.SARVAM_PRISM_MODEL || "sarvam-prism",
  };
}

export function isLiveMode(): boolean {
  return getSarvamConfig().apiKey !== null;
}

export function sanitizeErrorMessage(err: unknown, fallback = "Request failed. Please try again."): string {
  const msg = err instanceof Error ? err.message : typeof err === "string" ? err : fallback;
  const cleaned = msg
    .replace(/api-subscription-key[:\s=]+[^\s"']+/gi, "api-subscription-key: [redacted]")
    .replace(/x-postmate-access-token[:\s=]+[^\s"']+/gi, "x-postmate-access-token: [redacted]")
    .replace(/Bearer\s+[^\s"']+/gi, "Bearer [redacted]")
    .replace(/sk_[A-Za-z0-9_-]{12,}/g, "[redacted]");
  return cleaned.length > 260 ? `${cleaned.slice(0, 260)}…` : cleaned;
}

export function extractSafeUploadMeta(file: File, maxBytes = 10 * 1024 * 1024): { ok: true } | { ok: false; error: string } {
  if (!file || file.size === 0) {
    return { ok: false, error: "Uploaded file is empty." };
  }
  if (file.size > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    return { ok: false, error: `File exceeds the ${mb} MB limit.` };
  }
  return { ok: true };
}
