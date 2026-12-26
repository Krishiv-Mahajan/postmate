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

const PLACEHOLDER_KEYS = new Set([
  "",
  "your_sarvam_api_key_here",
  "changeme",
  "placeholder",
  "sk-placeholder",
]);

export function getSarvamConfig(): SarvamConfig {
  const rawKey = (process.env.SARVAM_API_KEY ?? "").trim();
  const isRealKey = rawKey.length > 0 && !PLACEHOLDER_KEYS.has(rawKey.toLowerCase());

  return {
    apiKey: isRealKey ? rawKey : null,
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
  // Never echo potential subscription keys or bearer tokens back to clients
  const cleaned = msg
    .replace(/api-subscription-key[:\s=]+[^\s"']+/gi, "api-subscription-key: [redacted]")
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
