import { afterEach, describe, expect, it } from "vitest";
import {
  extractSafeUploadMeta,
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
