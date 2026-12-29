# PostMate

A voice agent calls you at the time you choose, asks what you actually did today, and turns your answer — plus a photographed page of your own handwritten notes — into LinkedIn and X drafts built only from your own words.

Built for the **Sarvam Year-End Hackathon**, Post More Online track, Dec 2026.

The one line: **every word in a draft is traceable to something you said or wrote, and the app shows you the trace.**

---

## What it does

1. **You pick a time.** The schedule lives in PostMate's own database, because instant outbound calls have no `scheduled_for` field: a due row is claimed atomically and then dialled once.
2. **Optionally photograph a page of notes.** Document AI parses it before the call, and the agent gets a short digest plus three questions, so it asks *"you wrote leader election flapping — kya hua tha?"* instead of *"what did you do today?"*.
3. **The agent calls.** Hinglish, 2–5 minutes, one question at a time, no suggestions and no writing during the call. It is collecting, not composing.
4. **The transcript comes back in the language you spoke.** The webhook transcript is English-only by design, so the real transcript is fetched from Analytics with the `interaction_id`.
5. **Drafts are written from a closed source set** — your turns and your page, nothing else — and then **checked in code**: any word or number that is not in the sources fails the draft. A failure is retried once with the offending tokens as feedback, then shown as blocked.
6. **You approve, copy, and post it yourself.** Nothing posts automatically, and the app says why.

## The flow, with the products

| # | Stage | Product | Endpoint |
|---|---|---|---|
| 1 | Profile: languages, platforms, call time | — | — |
| 2 | Photograph a page of notes | Document AI (Sarvam Vision) | `POST /doc-ai/v1/job/parse` |
| 3 | Poll the parse job | — | `GET /doc-ai/v1/job/{id}/status`, `/results` |
| 4 | Page → digest + 3 questions | server-side, deterministic | — |
| 5 | Place the call when due | Voice Agents | `POST /api/outbounds/v1/orgs/{org}/workspaces/{ws}/outbounds` |
| 6 | The conversation | Voice Agents (Saaras ASR + Bulbul TTS) | inside the agent |
| 7 | Outcome arrives | Voice Agents webhook | `POST /api/calls/webhook` |
| 8 | Real transcript, real language | Analytics | `GET /api/analytics/v1/{org}/{ws}/{app}/transcripts/{id}` |
| 9 | Extract stories with quotes | Sarvam 105B | `POST /v2/chat/completions` |
| 10 | Verify: zero insertions, number check, cut list | local code | `POST /api/drafts/verify` |
| 11 | Drafts, then rank | Sarvam 105B, Prism | `/v2/chat/completions`, `/v2/systemone` |
| 12 | Second language | Mayura | `POST /translate` |
| 13 | Spoken preview | Bulbul | `POST /text-to-speech` |
| 14 | Voice edits | Dictate | `POST /v2/dictate` |

## The grounding rule, and what it costs

`source_set = your transcript turns + your parsed page blocks`. Nothing else.

- **Zero insertions.** Every token in a draft must appear in the source set, normalised for case and punctuation. Order does not matter: a moved sentence is grounded, a paraphrased word is not.
- **Numbers are checked separately and verbatim.** An invented metric is the most common hallucination in a "what I did today" post, and the first thing a judge tries.
- **The cut list is the same diff, read the other way.** Source sentences the drafts did not use are shown back to you: *"anything here you want back?"*
- **Every draft carries a source map**, sentence to source id.
- **Two strikes, then blocked.** Never a silent pass, never a model checking its own work.

This has an honest consequence: **a draft can only select, order and trim your own sentences.** That is the promise, not a limitation we hid — the drafting instruction asks for editorial judgement over selection, never for rewriting. If a draft reads like your sentences arranged rather than a fluent essay, that is the rule working.

## What is live, what is blocked, what is demo

Dated 26 Dec 2026, and enforced in the UI (one badge, driven by the server's own health):

| State | Meaning |
|---|---|
| **live** | A real Sarvam request with a real key. Verified on 26 Dec: `sarvam-105b` chat completions, 105B story extraction and drafting, Document AI parse (create → poll → results), Prism ranking (`/v2/systemone`), and the grounding check on the result. |
| **blocked** | The outbound call path is implemented and refuses to pretend. Without `VOICE_AGENTS_*` it returns demo mode, puts the interview back to `scheduled`, and the home screen names the missing variables. |
| **demo mode** | No key. Every model screen says demo, drafts are assembled from your own sentences (so the grounding check genuinely passes), and nothing is labelled live. |

Nothing in this repo calls a recording a phone call, or a mock a live run.

## Architecture, briefly

- **Next.js 15 App Router**, TypeScript strict, Tailwind 4, Vitest. 81 tests.
- **SQLite through Node's built-in `node:sqlite`** — no native build, no paid database. One box with a disk (Railway/Render/Fly free tier with a volume, or a laptop). The call is placed by a server process and lands on a webhook minutes later, so the schedule cannot live in `localStorage`. Swapping to Postgres is one file: `src/lib/db/index.ts`.
- **Duplicate-call prevention, two independent layers.** `BEGIN IMMEDIATE` plus a guarded `UPDATE` claims a due job exactly once; a call can only leave `scheduled` through a single conditional `UPDATE`; and one interview per (profile, scheduled slot) by unique key. Tested with two scheduler ticks in a row: one dial.
- **A call needs explicit consent in the request.** `POST /api/calls/outbound` refuses without `optInConfirmed: true`, because a call rings a real phone.
- **The webhook is a notification, not trusted content.** Unsigned deliveries are refused with 503 unless `POSTMATE_ALLOW_UNSIGNED_WEBHOOKS=true` is set deliberately; with a secret, HMAC-SHA256 over `{timestamp}.{raw body}` and a timestamp tolerance are enforced. Without a secret the delivery is cross-checked by fetching the transcript with our own key and matching the `attempt_id` we recorded when dialling. Repeats are ignored by attempt + status + body hash. It returns fast and does the transcript work after the response.
- **Spend guard.** `api_calls` records every call's cost; `CALL_SPEND_LIMIT_PAISE` refuses new dials over the limit.
- **Keys never reach the client.** Every Sarvam call is a route handler.

## Two surfaces

- `/` is the product: Home, Interviews, Post Inbox, Journal.
- `/studio` is the original single-page studio from the first build (recorder, translate, dictate, rank, simulated evening call). It is kept because it still holds controls the four-area app does not show yet, and it labels its own simulated state plainly.

## Run it

**Prerequisites:** Node 22.13 or newer and npm. The database is SQLite through Node's built-in `node:sqlite`, so there is nothing to install, no service to start and no Docker. Tested on Node 22.24.

```bash
git clone https://github.com/Krishiv-Mahajan/postmate
cd postmate
npm install
cp .env.example .env.local     # every value in it can stay blank
npm run dev                    # http://localhost:3000
```

That is the whole setup. With no key at all the app starts in demo mode: the badge says demo, drafts are assembled from your own sentences, and the grounding check still runs for real. Put one line in `.env.local` to go live:

```
SARVAM_API_KEY=sk_...
```

Restart, and `GET /api/health` reports `mode: "live"`, the model names it will use, and its storage state. A key is the only thing standing between demo and live for the model routes; telephony is separate and optional (see below).

### First two minutes, in order

1. **Home** — the badge says demo or live, and the telephony line names the variables that are missing. Nothing pretends.
2. **Interviews** — schedule a call a few minutes out. The row goes into SQLite, not `localStorage`, because the call is placed by a server process and lands on a webhook minutes later.
3. **Post Inbox** — upload a photo of handwriting. Without a key the parse says demo; with one it creates a Document AI job and polls it.
4. **Journal** — once an interview has a transcript, drafts appear with their source map and the cut list.

### Rehearse the whole loop with no phone

```bash
npm run build && PORT=3100 npm start     # in one shell
npm run demo:rehearsal -- http://localhost:3100
```

`scripts/simulate-call.mjs` posts a simulated webhook delivery to a scheduled interview, then runs the real source set, the real drafting and the real grounding check. Every line it prints says `REHEARSAL`, it never contacts Sarvam telephony, and it ends by stating what it did not prove. The transcript it creates is the webhook's English one, which the app labels as a translation — which is exactly why the Analytics transcript is mandatory for the real thing.

### Telephony (optional)

Dialling needs the seven `VOICE_*` variables in `.env.example` and a public `PUBLIC_BASE_URL`, because the call is placed by the server and the outcome arrives at `/api/calls/webhook`. Without them every call route refuses in the open: `/api/calls/outbound` returns demo mode, the interview goes back to `scheduled`, and the home screen lists what is missing. Nothing rings.

Protect `/api/scheduler/tick` with `SCHEDULER_TOKEN` and hit it every minute (Vercel cron on a paid plan, cron-job.org, or a Railway/Fly scheduled task). It claims due rows atomically; two ticks in a row still produce one call.

### Live mode on a public host

A hosted deployment runs in demo mode until one variable is set: `POSTMATE_ALLOW_LIVE_PUBLIC=true`, alongside `SARVAM_API_KEY`. The hourly cap (`POSTMATE_MAX_LIVE_REQUESTS_PER_HOUR`, default 20 on a public host, 60 locally) is what bounds spend, because anyone with the link can press the buttons. Set `POSTMATE_ACCESS_TOKEN` as well and every live request must carry an `x-postmate-access-token` header; leave it unset for a judged demo where the link is the only credential. `GET /api/health` states which of those is in force, and the reason string spells it out.

### Storage: SQLite on the box, Postgres for the parts a visitor would miss

The working store is SQLite (`node:sqlite`), one file, no service. On a host with a real disk that is the whole story.

On a host without one, interviews, their drafts and uploaded pages are also mirrored to Postgres, so they survive the serverless instance recycling that wipes `/tmp`. The mirror is additive: SQLite stays the store every read path uses, rows come back from Postgres into SQLite on demand, and with no `DATABASE_URL` configured the mirror is a no-op. `GET /api/health` reports `durableStore: "postgres"` or `"none"`, so you can see which one you have.

### Storage on a host without a disk

The DB path is `POSTMATE_DB_PATH`, default `.data/postmate.db`. If that path cannot be created — Vercel's serverless root is read-only and reports it as `ENOENT` — the app falls back to `/tmp` on that host, keeps working, and says so: `/api/health` returns `storage: "ephemeral"` and the home screen states that entries reset when the server restarts. Any host with a real disk (Railway, Render, Fly with a volume, or your laptop) reports `storage: "disk"` and keeps everything.

### Checks

```bash
npm run typecheck && npm test && npm run build     # 81 tests, tsc, production build
npm run smoke -- http://localhost:3000             # or any deployed URL
```

`scripts/smoke.mjs` walks the running app end to end: both pages, health, the interviews list, a clean 404 for unknown ids, the call-status route, and the refusal paths (outbound without consent, verify without sources). It places no call and spends no credit, and exits non-zero so it can gate a deploy. Last run: 10/10 locally, 9/9 against the deployed demo.

## Endpoints

```
GET  /api/health                 mode, models, storage, deployment guard
GET  /api/interviews             list + profile + telephony status
POST /api/interviews             schedule the next call (timezone-aware)
GET  /api/interviews/:id         transcript, sources, drafts
POST /api/notes                  upload a page -> parse job (wait=1 polls inline)
GET  /api/notes/:id              poll the parse job
POST /api/calls/outbound         place one call, exactly once
POST /api/calls/webhook          call outcome (signature-checked when configured)
POST /api/calls/simulate         rehearsal delivery, labelled simulated
GET  /api/calls/status           telephony provisioning state
POST|GET /api/scheduler/tick     claim due calls; protect with SCHEDULER_TOKEN
POST /api/drafts/generate        stories -> drafts -> verification
POST /api/drafts/verify          check any draft against the sources
GET  /api/drafts                 recent drafts across interviews
POST /api/generate|translate|tts|dictate|rank|transcribe|ocr   model routes
```

## Limits we hit, and how we handled them

- **Instant outbound has no scheduled time.** The schedule is ours: `jobs.run_at`, an atomic claim, then the call.
- **The webhook transcript is English.** Analytics is the source for anything the user reads; the webhook is status only.
- **Document AI is a job, not a response.** Create → poll → results, with `Idempotency-Key` so a retry does not create a second job. Results are kept 8 days, so the text is copied into our database immediately.
- **Parse takes one language per job** and has no documented code-mixed OCR mode. Our own test page came back with one Latin line losing its last word and the Devanagari line reading `आज कआ काम` for `आज का काम`. So the README says it rather than claiming clean bilingual OCR.
- **Saaras REST caps at 30s**, Mayura at 1,000 characters, Bulbul at 2,500: chunked by sentence and rejoined.
- **Bulbul returns no timings**, which is why captions would need Saaras word timings. That is the first thing we cut.

## What we did not build

Auto-posting (Instagram's API needs a Business account, LinkedIn has no future-dated post — the share sheet is the honest answer) · dubbing and captioned clips · the weekly recap (it is on the cut list and the Journal says so) · a voice-note editor in the new UI (the Dictate route exists and is wired, the screen is not built).

## The 90 second demo

| Time | On screen | What it proves |
|---|---|---|
| 0:00–0:08 | "PostMate phones you at 9pm, asks what you actually did, and writes the post from your own words." | the product in one breath |
| 0:08–0:22 | A real handwritten page goes in. Blocks appear beside the page, layout tags visible. | Sarvam Vision reads handwriting |
| 0:22–0:42 | The call, playing live: the agent asks about the thing on the page. Him answering. | the page changed the interview |
| 0:42–0:55 | The interview row flips to connected: duration, transcript turns, language tag. | a real call, not a recording |
| 0:55–1:15 | Drafts, with a hovered sentence highlighting its source turn, then the cut list. | grounding is checkable |
| 1:15–1:30 | Spoken preview, Roman Hindi beside it, then Copy with "nothing is posted for you". | the last mile is honest |

On-screen caption throughout: **live call, date, attempt id** — or, when telephony is not approved, **browser/terminal session, same agent, telephony pending**.

## Rehearsing without telephony

```bash
npm run build && PORT=3100 npm start      # in one shell
npm run demo:rehearsal -- http://localhost:3100
```

`scripts/simulate-call.mjs` posts a simulated webhook delivery to a scheduled interview, then runs the real source set, the real drafting and the real grounding check. It prints `REHEARSAL` on every line, never contacts Sarvam telephony, and ends by saying what it did not prove. The interview it creates uses the webhook's English transcript, which the app labels as a translation — so the rehearsal also shows why the Analytics transcript is mandatory for the real thing.

## Quality

```bash
npm run typecheck && npm test && npm run build
```

## Scheduled calls

The call entry point takes a number and an optional time. With no time it dials
immediately through Sarvam's instant-outbound API. With a time it writes a row
and a `call_scheduler` job, and the UI shows the call as queued, never as placed,
until an attempt id comes back.

Something has to fire the due job. the workflow in `docs/call-scheduler.yml` runs
every five minutes and POSTs to `/api/scheduler/tick`; copy it to
`.github/workflows/call-scheduler.yml` to switch it on. Set `SCHEDULER_TOKEN` on
the deployment and add the same value to the repository as the secret
`POSTMATE_SCHEDULER_TOKEN`; with the secret unset the route is open and will dial
whatever is due.

Two honest caveats. GitHub's schedule drifts: a call set for 21:00 can go out a
few minutes late, and GitHub disables schedules on repositories with no activity
for 60 days. And the do-not-disturb check needs a lookup provider in
`DND_LOOKUP_URL`; without one the app records the registry as unchecked and only
dials a number a person confirmed by hand.
