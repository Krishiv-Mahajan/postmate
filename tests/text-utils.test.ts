import { describe, expect, it } from "vitest";
import {
  chunkTextForTranslation,
  extractGroundingTerms,
  generateSrtFromText,
} from "../src/lib/text-utils";

describe("chunkTextForTranslation", () => {
  it("returns empty array for blank input", () => {
    expect(chunkTextForTranslation("   \n  ")).toEqual([]);
  });

  it("keeps short text in a single chunk", () => {
    const input = "Aaj maine PostMate build kiya.";
    expect(chunkTextForTranslation(input, 900)).toEqual([input]);
  });

  it("splits long multi-paragraph text within maxChars", () => {
    const para = "Sentence one is grounded in real logs. ".repeat(18).trim();
    const input = `${para}\n\n${para}`;
    const chunks = chunkTextForTranslation(input, 500);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(500);
    }
  });
});

describe("generateSrtFromText", () => {
  it("generates numbered SRT cues with timestamps", () => {
    const srt = generateSrtFromText("One two three four five six seven eight nine ten eleven", 5);
    expect(srt).toContain("1\n00:00:00,000 -->");
    expect(srt).toContain("One two three four five");
    expect(srt).toContain("\n2\n");
  });

  it("returns empty string for empty text", () => {
    expect(generateSrtFromText("   ")).toBe("");
  });
});

describe("extractGroundingTerms", () => {
  it("extracts meaningful non-stopword terms", () => {
    const terms = extractGroundingTerms(
      "Aaj maine Postgres index add kiya aur latency 900ms se 18ms aa gayi.",
      4
    );
    expect(terms).toContain("Postgres");
    expect(terms).toContain("index");
    expect(terms).toContain("latency");
  });
});
