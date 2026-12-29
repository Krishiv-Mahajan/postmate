/**
 * One reading of the post inbox.
 *
 * Home used to print two numbers that came from two different lists: "drafts
 * waiting" counted the whole inbox, while the grounded figure divided by the
 * drafts of whichever interview happened to be selected. On an instance with
 * more than one interview that read as nonsense, e.g. 17 grounded out of 12.
 * Both numbers now come from this single pass over the same list, so the pair
 * can never contradict itself again.
 */
export interface InboxDraftLike {
  status: string;
  verify_status: string;
}

export interface InboxSummary {
  /** Drafts still in the inbox: everything not discarded. */
  waiting: number;
  /** Of those, the ones the grounding check passed. */
  grounded: number;
  /** Drafts the person threw away; counted nowhere but here. */
  discarded: number;
}

export function summarizeInbox(drafts: InboxDraftLike[]): InboxSummary {
  const kept = drafts.filter((draft) => draft.status !== "discarded");
  return {
    waiting: kept.length,
    grounded: kept.filter((draft) => draft.verify_status === "ok").length,
    discarded: drafts.length - kept.length,
  };
}

export function groundedRatio(summary: InboxSummary): string {
  return summary.waiting ? `${summary.grounded} / ${summary.waiting}` : "—";
}
