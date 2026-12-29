import { describe, expect, it } from "vitest";
import { groundedRatio, summarizeInbox } from "../src/lib/inbox";

const draft = (status: string, verify_status: string) => ({ status, verify_status });

describe("inbox counters", () => {
  it("counts waiting and grounded over the same list", () => {
    const inbox = Array.from({ length: 17 }, () => draft("draft", "ok"));
    const summary = summarizeInbox(inbox);
    expect(summary.waiting).toBe(17);
    expect(summary.grounded).toBe(17);
    expect(groundedRatio(summary)).toBe("17 / 17");
  });

  it("never reports more grounded than waiting, whatever the inbox holds", () => {
    const inbox = [
      ...Array.from({ length: 12 }, () => draft("draft", "ok")),
      ...Array.from({ length: 5 }, () => draft("draft", "failed")),
      ...Array.from({ length: 4 }, () => draft("scheduled", "ok")),
    ];
    const summary = summarizeInbox(inbox);
    expect(summary.waiting).toBe(21);
    expect(summary.grounded).toBe(16);
    expect(summary.grounded).toBeLessThanOrEqual(summary.waiting);
    expect(groundedRatio(summary)).toBe("16 / 21");
  });

  it("leaves discarded drafts out of both numbers", () => {
    const inbox = [draft("draft", "ok"), draft("discarded", "ok"), draft("discarded", "failed")];
    const summary = summarizeInbox(inbox);
    expect(summary.waiting).toBe(1);
    expect(summary.grounded).toBe(1);
    expect(summary.discarded).toBe(2);
    expect(groundedRatio(summary)).toBe("1 / 1");
  });

  it("shows a dash rather than 0 / 0 on an empty inbox", () => {
    expect(groundedRatio(summarizeInbox([]))).toBe("—");
  });
});
