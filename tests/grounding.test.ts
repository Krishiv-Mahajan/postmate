import { describe, expect, it } from "vitest";
import { verifyDraft, verifyWithRetry, tokenize } from "../src/lib/grounding/verify";
import { buildNotesDigest } from "../src/lib/grounding/digest";

const sources = [
  {
    id: "call#t1",
    kind: "turn" as const,
    label: "Call turn 2",
    text: "Aaj maine Kubernetes controller ka leader election bug fix kiya. Flapping ho rahi thi kyunki lease renewal timeout chhota tha.",
  },
  {
    id: "page#b1",
    kind: "block" as const,
    label: "Handwritten page",
    text: "Leader election flapping. Lease renewal 15s se 5s ho gaya tha.",
  },
];

describe("verifyDraft", () => {
  it("passes a draft that copies source words", () => {
    const result = verifyDraft({
      draftText: "Aaj maine Kubernetes controller ka leader election bug fix kiya. Flapping ho rahi thi kyunki lease renewal timeout chhota tha.",
      sources,
    });
    expect(result.ok).toBe(true);
    expect(result.inserted).toEqual([]);
    expect(result.numbers).toEqual([]);
  });

  it("fails with the offending word when the draft adds one", () => {
    const result = verifyDraft({
      draftText: "Aaj maine Kubernetes controller ka leader election bug brilliantly fix kiya.",
      sources,
    });
    expect(result.ok).toBe(false);
    expect(result.inserted.map((i) => i.token)).toContain("brilliantly");
  });

  it("fails when a number was never said", () => {
    const result = verifyDraft({
      draftText: "Aaj maine Kubernetes controller ka leader election bug fix kiya. Flapping 40 percent kam hui.",
      sources,
    });
    expect(result.ok).toBe(false);
    expect(result.numbers).toContain("40");
  });

  it("passes a moved sentence: reordering is not insertion", () => {
    const result = verifyDraft({
      draftText: "Lease renewal 15s se 5s ho gaya tha. Aaj maine Kubernetes controller ka leader election bug fix kiya.",
      sources,
    });
    expect(result.ok).toBe(true);
  });

  it("fails a paraphrase that invents words", () => {
    const result = verifyDraft({
      draftText: "Today I resolved a critical Kubernetes bug that improved reliability.",
      sources,
    });
    expect(result.ok).toBe(false);
    expect(result.inserted.length).toBeGreaterThan(0);
  });

  it("puts unused source sentences on the cut list", () => {
    const result = verifyDraft({
      draftText: "Aaj maine Kubernetes controller ka leader election bug fix kiya.",
      sources,
    });
    expect(result.ok).toBe(true);
    expect(result.unused.some((span) => span.text.includes("Flapping ho rahi thi"))).toBe(true);
  });

  it("maps each draft sentence to its source", () => {
    const result = verifyDraft({
      draftText: "Aaj maine Kubernetes controller ka leader election bug fix kiya.",
      sources,
    });
    expect(result.sourceMap[0].sourceIds).toContain("call#t1");
    expect(result.sourceMap[0].coverage).toBe(1);
  });
});

describe("verifyWithRetry", () => {
  it("returns ok on the first grounded attempt", async () => {
    const attempt = await verifyWithRetry({
      sources,
      generate: async () => "Aaj maine Kubernetes controller ka leader election bug fix kiya.",
    });
    expect(attempt.status).toBe("ok");
    expect(attempt.attempts).toBe(1);
  });

  it("blocks after two failed attempts and keeps the evidence", async () => {
    let calls = 0;
    const attempt = await verifyWithRetry({
      sources,
      generate: async () => {
        calls += 1;
        return `Attempt ${calls} invented a 42 percent improvement.`;
      },
    });
    expect(calls).toBe(2);
    expect(attempt.status).toBe("blocked");
    expect(attempt.last.numbers.length).toBeGreaterThan(0);
  });

  it("recovers on the second attempt when the model stops inserting", async () => {
    let calls = 0;
    const attempt = await verifyWithRetry({
      sources,
      generate: async () => {
        calls += 1;
        return calls === 1
          ? "Aaj maine Kubernetes controller ka leader election bug spectacularly fix kiya."
          : "Aaj maine Kubernetes controller ka leader election bug fix kiya.";
      },
    });
    expect(attempt.status).toBe("ok");
    expect(attempt.attempts).toBe(2);
  });
});

describe("tokenize", () => {
  it("folds case, strips punctuation, keeps code-mixed words whole", () => {
    expect(tokenize("Kubernetes, leader-election flapping! 15s.")).toEqual([
      "kubernetes",
      "leader",
      "election",
      "flapping",
      "15s",
    ]);
  });
});

describe("buildNotesDigest", () => {
  it("keeps the digest under the limit and derives three questions", () => {
    const page = [
      "Leader election flapping in the Kubernetes controller.",
      "Lease renewal was 15s and I moved it to 5s.",
      "Also the Sarvam hackathon deadline is close.",
    ].join(" ");
    const digest = buildNotesDigest(page, 120);
    expect(digest.characters).toBeLessThanOrEqual(120);
    expect(digest.askAbout).toHaveLength(3);
    expect(digest.digest.length).toBeGreaterThan(0);
  });

  it("falls back to generic questions for an empty page", () => {
    const digest = buildNotesDigest("   ");
    expect(digest.digest).toBe("");
    expect(digest.askAbout[0]).toContain("work on today");
  });
});
