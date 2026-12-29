import { getDb } from "../db/index";
import type { InterviewRow } from "../db/repo";
import type { GroundingSource } from "./verify";

interface StoredTurn {
  turnId: string;
  role: "agent" | "user";
  text: string;
  language?: string | null;
}

interface StoredBlock {
  blockId: string;
  pageNum?: number;
  text: string;
  layoutTag?: string;
}

/**
 * The only text a draft may be built from: the transcript turns and the parsed
 * page blocks. Nothing else enters the source set, which is what makes the
 * zero-insertion check meaningful.
 */
export function buildSourcesForInterview(interview: InterviewRow): GroundingSource[] {
  const sources: GroundingSource[] = [];

  if (interview.transcript_json) {
    try {
      const turns = JSON.parse(interview.transcript_json) as StoredTurn[];
      turns
        .filter((turn) => turn.role === "user" && turn.text.trim().length > 0)
        .forEach((turn, index) => {
          sources.push({
            id: `turn#${turn.turnId || index + 1}`,
            kind: "turn",
            label: `Call, turn ${index + 1}`,
            text: turn.text,
            lang: turn.language ?? interview.transcript_language ?? undefined,
          });
        });
    } catch {
      // fall through to the webhook fallback
    }
  }

  // Fallback only: the webhook transcript is English (documented), so it is
  // labelled as such and never presented as the person's own words.
  if (sources.length === 0 && interview.webhook_payload_json) {
    try {
      const payload = JSON.parse(interview.webhook_payload_json) as {
        interaction_transcript?: Array<{ role?: string; en_text?: string }>;
      };
      (payload.interaction_transcript ?? [])
        .filter((turn) => turn.role === "user" && (turn.en_text ?? "").trim().length > 0)
        .forEach((turn, index) => {
          sources.push({
            id: `en-turn#${index + 1}`,
            kind: "turn",
            label: `Call, turn ${index + 1} (English translation)`,
            text: turn.en_text as string,
            lang: "English (translated)",
          });
        });
    } catch {
      // nothing to add
    }
  }

  if (interview.notes_page_id) {
    const row = getDb().prepare("SELECT blocks_json FROM note_pages WHERE id = ?").get(interview.notes_page_id) as unknown as
      | { blocks_json: string }
      | undefined;
    if (row) {
      try {
        const blocks = JSON.parse(row.blocks_json) as StoredBlock[];
        blocks
          .filter((block) => block.text.trim().length > 0)
          .forEach((block) => {
            sources.push({
              id: `block#${block.blockId}`,
              kind: "block",
              label: `Page${block.pageNum && block.pageNum > 1 ? ` ${block.pageNum}` : ""} · ${block.text.trim().slice(0, 42)}${block.text.trim().length > 42 ? "…" : ""}`,
              text: block.text,
            });
          });
      } catch {
        // ignore malformed block json
      }
    }
  }

  return sources;
}
