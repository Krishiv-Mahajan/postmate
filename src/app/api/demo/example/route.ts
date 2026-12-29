import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { mirrorInterview } from "@/lib/db/remote";
import {
  applyCallOutcome,
  applyTranscript,
  clearDraftsForInterview,
  createInterview,
  createNotePage,
  ensureProfile,
  getInterview,
  getNotePage,
  insertDraft,
  listInterviews,
  updateNotePage,
} from "@/lib/db/repo";
import { buildNotesDigest } from "@/lib/grounding/digest";
import { buildSourcesForInterview } from "@/lib/grounding/sources";
import { generateGroundedDrafts } from "@/lib/drafts/generate";
import { EXAMPLE_SLOT } from "@/lib/demo/example-slot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A worked example, for a judge with no phone and no key.
 *
 * It writes one sample interview into the database: a transcript, a page of
 * notes, and the drafts the real pipeline makes from them. Every step after the
 * sample data is the production path: the same source builder, the same drafting
 * call, the same zero-insertion check. Nothing here dials, and the row says
 * `transcript_source: "sample"` so the app can say where it came from.
 *
 * The slot is fixed (see lib/demo/example-slot), so the example is created once
 * per database rather than once per click.
 */

const TURNS = [
  { turnId: "1", role: "agent", text: "Namaste. Aaj ka din kaisa raha?" },
  {
    turnId: "2",
    role: "user",
    text: "Aaj maine PostMate pe kaam kiya. Yeh ek voice agent hai jo raat ko call karta hai aur poochta hai ki din mein kya kiya.",
  },
  { turnId: "3", role: "agent", text: "Achha. Aur usme aaj sabse zyada time kis cheez mein gaya?" },
  {
    turnId: "4",
    role: "user",
    text: "Sabse zyada time grounding check mein gaya. Har draft ka har word transcript se match hona chahiye, warna draft block ho jata hai.",
  },
  { turnId: "5", role: "agent", text: "Koi bug mila jo yaad rahe?" },
  {
    turnId: "6",
    role: "user",
    text: "Haan, leader election ka bug mila. Heartbeat 400 millisecond tha, isliye do nodes ek saath leader ban rahe the.",
  },
  { turnId: "7", role: "agent", text: "Aur shaam ko kya kiya?" },
  {
    turnId: "8",
    role: "user",
    text: "Shaam ko README likha, taaki koi bhi clone karke chala sake. Do command aur bas.",
  },
  { turnId: "9", role: "agent", text: "Kuch aur jo main miss kar raha hoon?" },
  {
    turnId: "10",
    role: "user",
    text: "Ek demo video record kiya, pandrah second ka, jisme asli call chalti hui dikhti hai.",
  },
];

const BLOCKS = [
  { blockId: "p1-b1", pageNum: 1, text: "postmate - call ke baad post", layoutTag: "heading" },
  { blockId: "p1-b2", pageNum: 1, text: "grounding: har word transcript se", layoutTag: "text" },
  { blockId: "p1-b3", pageNum: 1, text: "leader election flapping - heartbeat 400ms", layoutTag: "text" },
  { blockId: "p1-b4", pageNum: 1, text: "kal: demo video + README", layoutTag: "text" },
];

export async function POST() {
  try {
    const profile = ensureProfile();
    const already = listInterviews(profile.id, 200).find((i) => i.scheduled_for === EXAMPLE_SLOT);
    // A page row lives in this instance's SQLite unless it was mirrored, so an
    // interview that came back from the durable store can point at a page this
    // instance has never seen. That is the difference between five sources and
    // nine, and the judge opens this screen first.
    const pageMissing = !already?.notes_page_id || !getNotePage(already.notes_page_id);
    if (already?.transcript_json && !pageMissing) {
      return NextResponse.json({
        interviewId: already.id,
        created: false,
        drafts: 0,
        note: "The worked example is already in this database.",
      });
    }

    const pageText = BLOCKS.map((block) => block.text).join(". ");
    const digest = buildNotesDigest(pageText);

    let notesPageId = pageMissing ? null : (already?.notes_page_id ?? null);
    if (!notesPageId) {
      const page = createNotePage({
        profileId: profile.id,
        fileName: "sample-page.jpg",
        language: "hi-IN",
        contentType: "handwritten",
        idempotencyKey: "worked-example-page",
      });
      updateNotePage(page.id, {
        parse_status: "completed",
        blocks_json: JSON.stringify(BLOCKS),
        extracted_text: pageText,
        digest: digest.digest,
        ask_about_json: JSON.stringify(digest.askAbout),
        warnings_json: JSON.stringify(["Sample page written for this example, not a photographed page."]),
      });
      notesPageId = page.id;
    }

    if (already) {
      // Repair the link, then report the example as it now stands.
      getDb()
        .prepare("UPDATE interviews SET notes_page_id = ?, notes_digest = ? WHERE id = ?")
        .run(notesPageId, digest.digest, already.id);
      mirrorInterview(already.id);
      const repaired = getInterview(already.id);
      const repairedSources = repaired ? buildSourcesForInterview(repaired) : [];
      return NextResponse.json({
        interviewId: already.id,
        created: false,
        sources: repairedSources.length,
        drafts: 0,
        note: "The worked example's page was missing on this instance and has been restored.",
      });
    }

    const { interview } = createInterview({
      profileId: profile.id,
      scheduledFor: EXAMPLE_SLOT,
      notesPageId,
      notesDigest: digest.digest,
    });

    applyCallOutcome({
      interviewId: interview.id,
      status: "done",
      durationS: 214,
      interactionId: null,
      failureReason: null,
      webhookPayloadJson: JSON.stringify({ sample: true }),
      finalVariablesJson: null,
    });
    applyTranscript({
      interviewId: interview.id,
      transcriptJson: JSON.stringify(TURNS),
      language: "hi-IN",
      source: "sample",
    });

    const fresh = getInterview(interview.id);
    if (!fresh) return NextResponse.json({ error: "Could not create the example." }, { status: 500 });

    const sources = buildSourcesForInterview(fresh);
    const result = await generateGroundedDrafts({ sources });

    clearDraftsForInterview(interview.id);
    for (const draft of result.drafts) {
      insertDraft({
        interviewId: interview.id,
        platform: draft.platform,
        body: draft.body,
        mode: result.mode,
        sourceMapJson: JSON.stringify(draft.verify.sourceMap),
        diffJson: JSON.stringify({
          inserted: draft.verify.inserted,
          numbers: draft.verify.numbers,
          stats: draft.verify.stats,
        }),
        cutListJson: JSON.stringify(draft.verify.unused),
        verifyStatus: draft.status,
      });
    }

    return NextResponse.json({
      interviewId: interview.id,
      created: true,
      sources: sources.length,
      drafts: result.drafts.length,
      grounded: result.drafts.filter((d) => d.status === "ok").length,
      mode: result.mode,
      note: "Sample transcript and page. No call was placed; every step after the sample data is the real pipeline.",
    });
  } catch (err) {
    const e = err as Error;
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
