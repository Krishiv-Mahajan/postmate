import { afterEach, describe, expect, it } from "vitest";
import {
  authorizePublicLiveRequest,
  extractSafeUploadMeta,
  getDeploymentGuardStatus,
  getSarvamConfig,
  isLiveMode,
  sanitizeErrorMessage,
} from "../src/lib/sarvam/config";

const originalKey = process.env.SARVAM_API_KEY;

afterEach(() => {
  if (originalKey === undefined) {
    delete process.env.SARVAM_API_KEY;
  } else {
    process.env.SARVAM_API_KEY = originalKey;
  }
});

describe("getSarvamConfig", () => {
  it("treats placeholder keys as demo mode (null apiKey)", () => {
    process.env.SARVAM_API_KEY = "your_sarvam_api_key_here";
    expect(getSarvamConfig().apiKey).toBeNull();
    expect(isLiveMode()).toBe(false);
  });

  it("recognizes a non-placeholder key as live mode", () => {
    process.env.SARVAM_API_KEY = "sk_test_synthetic_non_real_123456";
    expect(getSarvamConfig().apiKey).toBe("sk_test_synthetic_non_real_123456");
    expect(isLiveMode()).toBe(true);
  });
});

describe("sanitizeErrorMessage", () => {
  it("redacts api-subscription-key and bearer tokens", () => {
    const msg = sanitizeErrorMessage(
      new Error("Failed with api-subscription-key: secret123 and Bearer tok999")
    );
    expect(msg).not.toContain("secret123");
    expect(msg).not.toContain("tok999");
    expect(msg).toContain("[redacted]");
  });
});

describe("extractSafeUploadMeta", () => {
  it("rejects empty files and oversized files", () => {
    const empty = new File([], "empty.webm", { type: "audio/webm" });
    expect(extractSafeUploadMeta(empty)).toEqual({
      ok: false,
      error: "Uploaded file is empty.",
    });

    const tiny = new File(["abc"], "clip.webm", { type: "audio/webm" });
    expect(extractSafeUploadMeta(tiny, 2)).toEqual({
      ok: false,
      error: "File exceeds the 0 MB limit.",
    });
    expect(extractSafeUploadMeta(tiny, 1024)).toEqual({ ok: true });
  });
});

describe("deployment guard on a public host", () => {
  const saved = {
    vercel: process.env.VERCEL,
    allow: process.env.POSTMATE_ALLOW_LIVE_PUBLIC,
    token: process.env.POSTMATE_ACCESS_TOKEN,
    key: process.env.SARVAM_API_KEY,
  };

  const restore = () => {
    for (const [name, value] of [
      ["VERCEL", saved.vercel],
      ["POSTMATE_ALLOW_LIVE_PUBLIC", saved.allow],
      ["POSTMATE_ACCESS_TOKEN", saved.token],
      ["SARVAM_API_KEY", saved.key],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };

  it("keeps live off on a public host until the allow flag is set", () => {
    process.env.VERCEL = "1";
    process.env.SARVAM_API_KEY = "sk_test_synthetic_non_real_123456";
    delete process.env.POSTMATE_ALLOW_LIVE_PUBLIC;
    expect(getDeploymentGuardStatus().liveAllowed).toBe(false);
    expect(getDeploymentGuardStatus().isPublicDeployment).toBe(true);
    restore();
  });

  it("allows live on a public host with the allow flag and no access token, under the hourly cap", () => {
    process.env.VERCEL = "1";
    process.env.SARVAM_API_KEY = "sk_test_synthetic_non_real_123456";
    process.env.POSTMATE_ALLOW_LIVE_PUBLIC = "true";
    delete process.env.POSTMATE_ACCESS_TOKEN;
    delete process.env.POSTMATE_MAX_LIVE_REQUESTS_PER_HOUR;
    const guard = getDeploymentGuardStatus();
    expect(guard.liveAllowed).toBe(true);
    expect(guard.hourlyBudgetLimit).toBe(20);

    const req = new Request("http://localhost/api/generate", { method: "POST" });
    expect(authorizePublicLiveRequest(req).ok).toBe(true);
    restore();
  });

  it("requires the header when an access token is configured", () => {
    process.env.VERCEL = "1";
    process.env.SARVAM_API_KEY = "sk_test_synthetic_non_real_123456";
    process.env.POSTMATE_ALLOW_LIVE_PUBLIC = "true";
    process.env.POSTMATE_ACCESS_TOKEN = "token_abc_123456";
    const bare = new Request("http://localhost/api/generate", { method: "POST" });
    expect(authorizePublicLiveRequest(bare).ok).toBe(false);
    const withHeader = new Request("http://localhost/api/generate", {
      method: "POST",
      headers: { "x-postmate-access-token": "token_abc_123456" },
    });
    expect(authorizePublicLiveRequest(withHeader).ok).toBe(true);
    restore();
  });
});
