import { beforeEach, describe, expect, it } from "vitest";
import { POST as examplePost } from "../src/app/api/demo/example/route";
import { EXAMPLE_SLOT } from "../src/lib/demo/example-slot";
import { POST as verifyPost } from "../src/app/api/drafts/verify/route";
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

  it("fails a sentence that invents a number, against the example's own sources", async () => {
    const example = (await (await examplePost()).json()) as { interviewId: string };

    const honest = await verifyPost(
      new Request("http://localhost/api/drafts/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          interviewId: example.interviewId,
          drafts: [{ platform: "linkedin", body: "Aaj maine PostMate pe kaam kiya." }],
        }),
      })
    );
    const honestJson = (await honest.json()) as { allGrounded: boolean };
    expect(honestJson.allGrounded).toBe(true);

    const invented = await verifyPost(
      new Request("http://localhost/api/drafts/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          interviewId: example.interviewId,
          drafts: [{ platform: "linkedin", body: "Aaj maine deploy pipeline 40% faster kar diya." }],
        }),
      })
    );
    const inventedJson = (await invented.json()) as {
      allGrounded: boolean;
      results: Array<{ ok: boolean; inserted: Array<{ token: string }>; numbers: string[] }>;
    };
    expect(inventedJson.allGrounded).toBe(false);
    expect(inventedJson.results[0].ok).toBe(false);
    expect(inventedJson.results[0].numbers).toContain("40");
    expect(inventedJson.results[0].inserted.map((i) => i.token)).toContain("faster");
  });
});

describe("worked example on an instance that has never seen its page", () => {
  it("restores the page and reports all nine sources", async () => {
    const created = (await (await examplePost()).json()) as { interviewId: string; sources: number };
    expect(created.sources).toBe(9);

    const db = getDb();
    const row = db.prepare("SELECT notes_page_id FROM interviews WHERE scheduled_for = ?").get(EXAMPLE_SLOT) as {
      notes_page_id: string;
    };
    // Simulate what a cold instance looks like: the interview hydrated from the
    // durable store, the page row it points at never did.
    db.prepare("DELETE FROM note_pages WHERE id = ?").run(row.notes_page_id);

    const repaired = (await (await examplePost()).json()) as { sources: number; note: string };
    expect(repaired.sources).toBe(9);
    expect(repaired.note).toContain("restored");
  });
});
