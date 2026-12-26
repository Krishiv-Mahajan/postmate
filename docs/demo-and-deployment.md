# PostMate — Demo Script & Deployment Guide

## 1. Two-Minute Hackathon Demo Script (Call-First)

1. **Call Home & Honest Status (0:00–0:25)**
   - Open PostMate on the **Call** tab. Point out the **Next Evening Interview** hero card and its honest status badge (**Setup Required for Real Phone** / **Simulated Demo** vs **Samvaad Provisioned**).
   - Expand **Opt-in Phone Setup & Samvaad Provisioning Status** to show the bounded single-user schedule (time, timezone, language, explicit opt-in consent) and exact server-only env vars required for live dialing.
2. **Run Simulated Evening Call (0:25–1:05)**
   - Click **Run Simulated Evening Call** (or switch to **Transcript** to have an interactive two-way adaptive conversation with optional **Browser Mic Fallback**).
   - Show the two-way Hinglish conversation turns (`Interviewer` ↔ `You`) and explain that in live Samvaad mode, `POST /api/calls/webhook` receives the exact `interaction_transcript` payload.
3. **Post Inbox & Focused Editor (1:05–2:00)**
   - Inspect the generated LinkedIn & X drafts in **Post Inbox**—grounded strictly in the call transcript, preserving Hinglish, with complete X drafts (`<= 270` chars, no mid-sentence truncation).
   - Expand **Refinement Tools** to demonstrate **Prism** ranking, **Mayura** translation, **Bulbul** spoken preview, **Dictate** voice edit, **Document AI** note attachment, and manual **Copy / Share / .SRT** export.

---

## 2. Owner Provisioning for Live Phone Calling (Local Only)

Never commit `.env.local`. To enable live Sarvam Voice Agents (Samvaad) calls locally:

```env
SARVAM_API_KEY=...
SAMVAAD_API_KEY=...
SAMVAAD_ORG_ID=...
SAMVAAD_WORKSPACE_ID=...
SAMVAAD_APP_ID=...
SAMVAAD_APP_VERSION=1
SAMVAAD_CONNECTION_ID=...
SAMVAAD_AGENT_PHONE_NUMBER=+91...
SAMVAAD_WEBHOOK_SECRET=...
SAMVAAD_WEBHOOK_URL=https://<your-verified-https-tunnel>/api/calls/webhook
POSTMATE_MAX_LIVE_REQUESTS_PER_HOUR=60
```

## 3. Public Deployment Spending & Access Guard

On hosted platforms (`VERCEL=1`, `RAILWAY_ENVIRONMENT`, `RENDER=true`, `FLY_APP_NAME`, or `POSTMATE_PUBLIC_DEPLOYMENT=true`):
- **Live Sarvam & Samvaad API calls are DENIED by default** so a public URL cannot drain your credits or place calls.
- To intentionally enable live mode on a public deployment, you must configure:
  1. `POSTMATE_ALLOW_LIVE_PUBLIC=true`
  2. `POSTMATE_ACCESS_TOKEN=<strong-secret>` (clients must pass `x-postmate-access-token`)
  3. `POSTMATE_MAX_LIVE_REQUESTS_PER_HOUR=60` (or lower)
