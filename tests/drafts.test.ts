import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDeterministicDrafts, generateGroundedDrafts } from "../src/lib/drafts/generate";
import type { GroundingSource } from "../src/lib/grounding/verify";

const sources: GroundingSource[] = [
  {
    id: "turn#t2",
    kind: "turn",
    label: "Call, turn 1",
    text: "Aaj maine Kubernetes controller ka leader election bug fix kiya. Lease renewal timeout 15s se 5s kiya tha.",
    lang: "Hindi",
  },
  {
    id: "block#b1",
    kind: "block",
    label: "Handwritten page",
    text: "Logs dekhe, flapping 3 din se ho rahi thi.",
  },
];

const originalKey = process.env.SARVAM_API_KEY;

beforeEach(() => {
  delete process.env.SARVAM_API_KEY;
});

afterEach(() => {
  if (originalKey === undefined) delete process.env.SARVAM_API_KEY;
  else process.env.SARVAM_API_KEY = originalKey;
  vi.restoreAllMocks();
});

describe("demo generation", () => {
  it("assembles drafts from the person's own sentences so the check genuinely passes", async () => {
    const result = await generateGroundedDrafts({ sources });
    expect(result.mode).toBe("demo");
    expect(result.drafts.length).toBeGreaterThan(0);
    for (const draft of result.drafts) {
      expect(draft.status).toBe("ok");
      expect(draft.verify.inserted).toEqual([]);
    }
  });

  it("says there is nothing to draft from when there are no sources", async () => {
    const result = await generateGroundedDrafts({ sources: [] });
    expect(result.drafts).toEqual([]);
    expect(result.warnings[0]).toContain("No sources");
  });

  it("never invents a draft when a source is a single short fragment", () => {
    const drafts = buildDeterministicDrafts([{ id: "x", kind: "turn", text: "Short." }]);
    expect(drafts).toEqual([]);
  });
});

describe("live generation", () => {
  it("extracts a story, writes drafts, and marks an invented word as blocked", async () => {
    process.env.SARVAM_API_KEY = "sk_test_mock_upstream_123456";

    const storyJson = JSON.stringify({
      stories: [{ title: "Leader election fix", summary: "fixed it", quote: "leader election bug fix", source_ids: ["turn#t2"] }],
    });
    const draftsJson = JSON.stringify({
      linkedin: [
        { title: "one", content: "Aaj maine Kubernetes controller ka leader election bug fix kiya." },
        { title: "two", content: "Aaj maine Kubernetes controller ka leader election bug brilliantly fix kiya." },
      ],
      x: [{ title: "three", content: "Lease renewal timeout 15s se 5s kiya tha." }],
    });

    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: storyJson } }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: draftsJson } }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: draftsJson } }] }), { status: 200 }));

    const result = await generateGroundedDrafts({ sources, fetchImpl: fetchImpl as unknown as typeof fetch });

    expect(result.mode).toBe("live");
    expect(result.stories).toHaveLength(1);
    const blocked = result.drafts.filter((d) => d.status === "blocked");
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked[0].verify.inserted.map((i) => i.token)).toContain("brilliantly");
    const ok = result.drafts.filter((d) => d.status === "ok");
    expect(ok.length).toBeGreaterThan(0);
  });

  it("survives a model response with missing fields instead of discarding the story", async () => {
    process.env.SARVAM_API_KEY = "sk_test_mock_upstream_123456";
    const storyJson = JSON.stringify({ stories: [{ summary: "leader election bug fix" }] });
    const draftsJson = JSON.stringify({ linkedin: [{ content: "Aaj maine Kubernetes controller ka leader election bug fix kiya." }], x: [] });

    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: storyJson } }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: draftsJson } }] }), { status: 200 }));

    const result = await generateGroundedDrafts({ sources, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result.stories).toHaveLength(1);
    expect(result.stories[0].title.length).toBeGreaterThan(0);
    expect(result.drafts[0].status).toBe("ok");
  });
});
