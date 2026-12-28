import { beforeEach, describe, expect, it } from "vitest";
import { EXAMPLE_SLOT, POST as examplePost } from "../src/app/api/demo/example/route";
import { getDb } from "../src/lib/db";
import { listDrafts } from "../src/lib/db/repo";

// The example is created once per database by design, so each test starts by
// clearing the row it would otherwise reuse.
beforeEach(() => {
  const db = getDb();
  db.prepare("DELETE FROM drafts WHERE interview_id IN (SELECT id FROM interviews WHERE scheduled_for = ?)").run(EXAMPLE_SLOT);
  db.prepare("DELETE FROM interviews WHERE scheduled_for = ?").run(EXAMPLE_SLOT);
});

/**
 * The worked example is the demo path for a judge with no phone and no key, so
 * it has to do the real thing: sources from a transcript and a page, drafts
 * built by the production pipeline, and a grounding check that actually ran.
 */
describe("POST /api/demo/example", () => {
  it("creates a sample interview whose drafts are grounded in its own sources", async () => {
    const res = await examplePost();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      interviewId: string;
      created: boolean;
      sources: number;
      drafts: number;
      grounded: number;
    };

    expect(json.interviewId).toBeTruthy();
    expect(json.sources).toBeGreaterThan(4);
    expect(json.drafts).toBeGreaterThan(0);
    expect(json.grounded).toBe(json.drafts);

    const drafts = listDrafts(json.interviewId);
    expect(drafts.length).toBe(json.drafts);
    for (const draft of drafts) {
      expect(draft.verify_status).toBe("ok");
      const map = JSON.parse(draft.source_map_json) as Array<{ sentence: string; sourceIds: string[] }>;
      expect(map.length).toBeGreaterThan(0);
      for (const entry of map) {
        expect(entry.sentence.length).toBeGreaterThan(0);
        expect(entry.sourceIds.length).toBeGreaterThan(0);
        for (const id of entry.sourceIds) {
          expect(id.startsWith("turn#") || id.startsWith("block#")).toBe(true);
        }
      }
      expect(draft.body.length).toBeGreaterThan(60);
    }
  });

  it("is idempotent: a second call reuses the same example", async () => {
    const first = (await (await examplePost()).json()) as { interviewId: string };
    const second = await examplePost();
    const json = (await second.json()) as { interviewId: string; created: boolean };
    expect(json.interviewId).toBe(first.interviewId);
    expect(json.created).toBe(false);
  });
});
