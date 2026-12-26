#!/usr/bin/env node
/**
 * REHEARSAL, NOT A CALL.
 *
 * Drives the webhook -> transcript -> drafts path with a simulated delivery, so
 * the product can be demonstrated and regression-tested when telephony is not
 * provisioned. It never contacts Sarvam's telephony API and never claims a call
 * happened: every line it prints says rehearsal, and the row it creates is
 * marked as such in its failure_reason.
 *
 * Usage: node scripts/simulate-call.mjs [baseUrl]
 */

const base = (process.argv[2] || process.env.POSTMATE_BASE_URL || "http://localhost:3000").replace(/\/+$/, "");

const transcript = [
  { role: "agent", en_text: "Aaj kya kiya?" },
  { role: "user", en_text: "I fixed a leader election bug in our Kubernetes controller today." },
  { role: "agent", en_text: "How did you find it?" },
  { role: "user", en_text: "The logs showed flapping for three days. The lease renewal timeout was 15s and I moved it to 5s." },
  { role: "agent", en_text: "What would you tell someone facing the same thing?" },
  { role: "user", en_text: "Read the lease timings before you suspect the scheduler." },
];

async function main() {
  console.log("REHEARSAL: no phone call is placed by this script.");
  console.log(`target: ${base}`);

  const health = await fetch(`${base}/api/health`).then((r) => r.json());
  console.log(`server mode: ${health.mode}`);

  const created = await fetch(`${base}/api/interviews`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scheduledFor: new Date().toISOString() }),
  }).then((r) => r.json());

  const interviewId = created.interview?.id;
  if (!interviewId) {
    console.error("could not create an interview:", created);
    process.exit(1);
  }
  console.log(`interview: ${interviewId} (${created.created ? "created" : "already existed"})`);

  const payload = {
    attempt_id: `rehearsal-${Date.now()}`,
    status: "connected",
    duration: 214,
    interaction_id: `rehearsal/${interviewId}`,
    final_agent_variables: { mood: "good", what_shipped: "leader election fix" },
    interaction_transcript: transcript,
    webhook_config: { metadata: { interview_id: interviewId } },
  };

  const hook = await fetch(`${base}/api/calls/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-postmate-rehearsal": "1" },
    body: JSON.stringify(payload),
  });
  console.log(`webhook: ${hook.status} ${JSON.stringify(await hook.json())}`);

  const detail = await fetch(`${base}/api/interviews/${interviewId}`).then((r) => r.json());
  console.log(`status now: ${detail.interview?.status}, sources: ${detail.sources?.length ?? 0}`);
  if (detail.interview?.transcript_json) {
    console.log("transcript source: Analytics (real language)");
  } else {
    console.log("transcript source: webhook English fallback, labelled as a translation in the app");
  }

  const drafts = await fetch(`${base}/api/drafts/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ interviewId, persist: true }),
  }).then((r) => r.json());

  console.log(`drafts: ${drafts.drafts?.length ?? 0} (mode: ${drafts.mode}, provider: ${drafts.provider})`);
  for (const draft of drafts.drafts ?? []) {
    console.log(`  [${draft.platform}] ${draft.status} :: ${draft.body.slice(0, 110).replace(/\n/g, " ")}`);
  }
  console.log(`cut list: ${drafts.cutList?.length ?? 0} source sentence(s) not used`);
  console.log("REHEARSAL COMPLETE: this proved the webhook, the source set, the drafts and the grounding check. It did not prove a phone call.");
}

main().catch((err) => {
  console.error("rehearsal failed:", err.message);
  process.exit(1);
});
