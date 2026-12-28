#!/usr/bin/env node
/**
 * End-to-end smoke check for a running PostMate.
 *
 *   node scripts/smoke.mjs https://postmate-rosy.vercel.app
 *   node scripts/smoke.mjs http://localhost:3100
 *
 * Every check asserts the status code and, where it matters, the shape of the
 * body. Nothing here places a call, spends a credit or writes a draft: the
 * refusal paths are checked as refusals, which is the point. Exit code 1 if any
 * check fails, so it can gate a deploy.
 */

const base = (process.argv[2] || "http://localhost:3000").replace(/\/+$/, "");
const results = [];

async function check(name, path, init, expect) {
  const started = Date.now();
  let status = 0;
  let body = null;
  let text = "";
  try {
    const res = await fetch(`${base}${path}`, init);
    status = res.status;
    text = await res.text();
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  } catch (err) {
    results.push({ name, path, ok: false, note: `request failed: ${err.message}`, ms: Date.now() - started });
    return null;
  }
  const ms = Date.now() - started;
  const wantStatus = expect.status;
  let ok = Array.isArray(wantStatus) ? wantStatus.includes(status) : status === wantStatus;
  let note = "";
  if (ok && expect.assert) {
    const problem = expect.assert(body, text);
    if (problem) {
      ok = false;
      note = problem;
    }
  }
  if (!ok && !note) note = text.slice(0, 180).replace(/\s+/g, " ");
  results.push({ name, path, ok, note: ok ? expect.why || "" : note, ms, status });
  return body;
}

const isJson = (b) => b && typeof b === "object";

await check("home page renders", "/", {}, {
  status: 200,
  why: "server-rendered product surface",
  assert: (_b, t) => (t.includes("PostMate") ? null : "page did not contain PostMate"),
});

await check("studio renders", "/studio", {}, {
  status: 200,
  why: "second surface still loads",
  assert: (_b, t) => (t.length > 500 ? null : "studio page looked empty"),
});

const health = await check("health reports mode and storage", "/api/health", {}, {
  status: 200,
  why: "one honest status object for the whole app",
  assert: (b) =>
    !isJson(b)
      ? "not json"
      : b.ok !== true
        ? "ok was not true"
        : !b.mode
          ? "no mode"
          : !b.storage
            ? "no storage field"
            : b.storageError
              ? `storage error: ${b.storageError}`
              : null,
});

const interviews = await check("interviews list loads", "/api/interviews", {}, {
  status: 200,
  why: "profile plus the schedule, from the database",
  assert: (b) =>
    !isJson(b) ? "not json" : !b.profile ? "no profile" : !Array.isArray(b.interviews) ? "interviews not an array" : null,
});

await check("unknown interview is a clean 404", "/api/interviews/does-not-exist", {}, {
  status: 404,
  why: "missing rows say so instead of 500",
});

await check("unknown note page is a clean 404", "/api/notes/does-not-exist", {}, {
  status: 404,
  why: "parse polling on an unknown id",
});

await check("call status loads", "/api/calls/status", {}, {
  status: 200,
  why: "telephony provisioning state",
});

await check("outbound refuses without consent", "/api/calls/outbound", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ interviewId: "does-not-exist" }),
}, {
  status: [400, 404, 409, 503],
  why: "a call rings a real phone, so the route must refuse first",
  assert: (b) => (isJson(b) && b.error ? null : "refusal had no error message"),
});

await check("verify refuses an unknown interview", "/api/drafts/verify", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ interviewId: "does-not-exist", drafts: [{ platform: "linkedin", body: "anything" }] }),
}, {
  status: 404,
  why: "grounding check needs real sources",
});

if (interviews?.interviews?.length) {
  const first = interviews.interviews[0];
  await check(`interview detail (${first.status})`, `/api/interviews/${first.id}`, {}, {
    status: 200,
    why: "transcript, sources and drafts for one row",
  });
}

const width = Math.max(...results.map((r) => r.name.length));
for (const r of results) {
  const mark = r.ok ? "PASS" : "FAIL";
  console.log(`${mark}  ${r.name.padEnd(width)}  ${String(r.status).padStart(3)}  ${r.ms}ms  ${r.note}`);
}
const failed = results.filter((r) => !r.ok);
console.log("");
console.log(`${results.length - failed.length}/${results.length} checks passed against ${base}`);
if (health) {
  console.log(`mode=${health.mode} storage=${health.storage}${health.storageError ? ` error=${health.storageError}` : ""}`);
}
if (failed.length) {
  console.log("Nothing here placed a call or spent a credit. Failures above are status or shape mismatches.");
  process.exit(1);
}
