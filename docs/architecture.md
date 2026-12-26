# PostMate — Call-First Architecture & Design

PostMate is a **call-first personal editorial assistant** powered by **Sarvam AI**. Instead of asking you to stare at a blank form or record clips manually, PostMate's AI interviewer **calls your phone in the evening**, has an adaptive two-way Hinglish/English conversation about what you actually built or learned today, and turns the call transcript into fact-grounded **LinkedIn** and **X** drafts ready for your review.

## Core User Journey

1. **Opt-In & Schedule**: You explicitly opt in to evening interview calls, choose your preferred call time, timezone (default `Asia/Kolkata`), and spoken language (`en-IN`, `hi-IN`, etc.). Bounded to a single user schedule.
2. **Adaptive Two-Way Phone Interview (Samvaad)**:
   - **Live Configured Mode**: When Sarvam Voice Agents (`SAMVAAD_API_KEY`, org, workspace, app, telephony connection, agent phone, and webhook secret) are provisioned on the server and public-spending guards allow it, PostMate dispatches an instant outbound call (`POST /api/outbounds/v1/.../outbounds`) or scheduled campaign (`POST /api/scheduling/v1/.../campaigns`).
   - **Setup Required**: When `SAMVAAD_*` provisioning is incomplete, PostMate clearly displays **Setup Required** with the exact missing server variables—never faking live phone calls.
   - **Simulated Interview Demo & Browser Fallback**: Users can run an unmistakable **Simulated Evening Call** (two-way adaptive interview using synthetic or interactive turns) or an optional **Browser Voice/Text Fallback** (using Saaras `saaras:v4` / text input) without placing any phone call.
3. **Call-Completion & Draft Pipeline**:
   - Samvaad posts the call result (`connectivity_status`, `duration`, `interaction_transcript`) to `POST /api/calls/webhook` (verified by `SAMVAAD_WEBHOOK_SECRET`).
   - PostMate feeds the two-way transcript into **Sarvam 105B** (`POST /api/generate`) to produce fact-grounded LinkedIn and X drafts preserving original code-mix.
4. **Post Inbox & Focused Editor**:
   - Clean, restrained mobile-first editorial workspace: **Next Scheduled Call**, **Call History & Status**, **Conversation Transcript**, **Post Inbox**, and a **Focused Editor** with progressive disclosure for **Mayura** translation, **Bulbul** audio preview, **Prism** ranking, **Dictate** voice edits, manual copy/share, and local `.srt` export.

## Privacy, Consent & Spending Safeguards

- **No Unauthenticated Dialing**: Outbound call endpoints require server-side Samvaad provisioning, explicit user opt-in (`optInConfirmed: true`), and public-deployment access control (`x-postmate-access-token` when hosted).
- **No Unsolicited Calls or Phone Storage Leaks**: Phone numbers are masked in UI/logs (last 4 digits only) and never sent to external services when Samvaad provisioning is absent or in demo/simulated mode.
- **No Auto-Posting**: Manual copy and share intents only.
- **Local-First Durability**: Call schedules, history, transcripts, and draft inbox persist locally in `localStorage` (plus server-side in-memory call-attempt store for webhook correlation during the active session), requiring zero paid cloud databases.
