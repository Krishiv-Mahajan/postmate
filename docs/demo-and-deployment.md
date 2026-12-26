# PostMate — Demo Script & Deployment Guide

## 1. Two-Minute Hackathon Demo Script

1. **Show Mode Transparency (0:00–0:20)**
   - Point out the top badge (**Demo Mode** vs **Local Live Mode**) and onboarding banner.
   - Explain that PostMate runs end-to-end in Demo Mode with zero key spending, and switches to live Sarvam APIs only when `SARVAM_API_KEY` is configured locally on the server.
2. **1-Minute Voice Interview or Mic-Free Sample (0:20–0:55)**
   - Either record one 20-second Hinglish answer (`Saaras v4` `mode: "codemix"`, safely under the 30s REST limit) or click **Try: Hinglish** to load the synthetic 3-part reflection.
   - Optionally upload a notebook photo/PDF via **Document AI** (`doc-ai/v1/job/parse`).
3. **Fact-Grounded Drafts & Prism Ranking (0:55–1:25)**
   - Click **Generate Grounded Drafts** (`Sarvam 105B`) to produce 2 LinkedIn + 2 X drafts preserving the user's exact facts and Hinglish phrasing.
   - Click **Rank (Prism)** (`sarvam-prism` Decisions API) to view groundedness probability, hook score, Hinglish naturalness, and platform fit.
   - Optionally polish the active draft by voice via **Dictate Voice Edit** (`dictate-v1`).
4. **Mayura Translation, Bulbul Preview & Local Journal (1:25–2:00)**
   - Translate the active draft with **Mayura** (`mayura:v1`, `code-mixed` or `modern-colloquial`, auto-chunked ≤900 chars).
   - Click **Listen (Bulbul)** (`bulbul:v4-flash` WAV in Live Mode; labeled browser Web Speech preview in Demo Mode).
   - Click **Copy**, **Share Manually**, or **.SRT Captions** (honest client-side caption export), then **Save** to the private `localStorage` **Draft Journal**.

---

## 2. Local Live Mode (Recommended for Hackathon Judging)

1. Copy `.env.example` to `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
2. Set your server-side key in `.env.local`:
   ```env
   SARVAM_API_KEY=your_actual_key_here
   POSTMATE_MAX_LIVE_REQUESTS_PER_HOUR=60
   ```
3. Build and run locally on port `3100`:
   ```bash
   npm run build && npm run start -- -p 3100
   ```

---

## 3. Public Deployment Spending & Access Guard

To prevent uncontrolled API credit spending if PostMate is ever deployed publicly (Vercel, Railway, Render, Fly, or `POSTMATE_PUBLIC_DEPLOYMENT=true`):

- **Default Behavior:** Live Sarvam API calls are **denied by default** on public deployments, even if `SARVAM_API_KEY` is present in environment variables. The app safely falls back to **Demo Mode** and `/api/health` reports `deploymentGuard.liveAllowed = false`.
- **Enabling Public Live Mode (Only When Protected):**
  1. Set `POSTMATE_PUBLIC_DEPLOYMENT=true`
  2. Set `POSTMATE_ALLOW_LIVE_PUBLIC=true`
  3. Set a strong `POSTMATE_ACCESS_TOKEN=...`
  4. Set `POSTMATE_MAX_LIVE_REQUESTS_PER_HOUR=60` (or lower)
  5. Clients must send `x-postmate-access-token: <token>` on every `POST /api/*` request; missing/invalid tokens receive `401 Unauthorized`.

## 4. Honest Limitations

- **Voice Agents (Samvaad):** Deferred (requires org/workspace provisioning and telephony/SDK setup).
- **Content Studio:** No public REST endpoint verified in `docs.sarvam.ai`; `.srt` captions are generated client-side.
- **No Auto-Posting:** PostMate never calls LinkedIn or X APIs; sharing is strictly manual.
