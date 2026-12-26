# Sarvam AI API Matrix (Call-First Pivot)

Verified against `https://docs.sarvam.ai/` on December 26, 2026.

| Capability | Product / Model | Official Endpoint | Implementation Status | Live-Tested? |
| :--- | :--- | :--- | :--- | :--- |
| Instant outbound phone call | Voice Agents / Samvaad | `POST https://apps.sarvam.ai/api/outbounds/v1/orgs/{org_id}/workspaces/{workspace_id}/outbounds` | **Implemented (Guarded)** — Requires `SAMVAAD_API_KEY`, org/workspace/app/connection/phone IDs, explicit opt-in, and local or token-guarded live mode. Shows **Setup Required** when unprovisioned. | Not live-tested (no credentials / outbound calls prohibited until owner approves) |
| Scheduled calling window | Voice Agents / Samvaad Campaigns | `POST https://apps.sarvam.ai/api/scheduling/v1/orgs/{org_id}/workspaces/{workspace_id}/campaigns` | **Implemented (Contract + Helper)** — Bounded 1-user `allowed_schedule` builder ready for provisioned workspaces. | Not live-tested |
| Call-completion result & transcript | Samvaad Webhook | `POST /api/calls/webhook` (receives `attempt_id`, `connectivity_status`, `interaction_transcript`) | **Implemented (Verified Contract)** — Validates `SAMVAAD_WEBHOOK_SECRET`, correlates `attempt_id`, formats two-way transcript, triggers grounded draft pipeline. | Tested via synthetic fixture & mocked contract tests |
| Fact-grounded post drafts | Sarvam 105B (`sarvam-105b`) | `POST https://api.sarvam.ai/v2/chat/completions` | **Implemented** — Converts two-way call transcript into LinkedIn & X drafts preserving Hinglish & facts. | Demo + mocked upstream tests |
| Optional browser voice fallback | Saaras (`saaras:v4`) | `POST https://api.sarvam.ai/speech-to-text` | **Implemented** — Optional browser mic/audio fallback (`mode: codemix`, ≤30s). | Demo + mocked upstream tests |
| Colloquial / code-mixed translation | Mayura (`mayura:v1`) | `POST https://api.sarvam.ai/translate` | **Implemented** — Auto-chunked ≤900 chars, 11 Indian languages. | Demo + mocked upstream tests |
| Spoken draft preview | Bulbul (`bulbul:v4-flash`) | `POST https://api.sarvam.ai/text-to-speech` | **Implemented** — WAV audio in live mode; labeled Web Speech preview in demo mode. | Demo + mocked upstream tests |
| Voice draft polish | Dictate (`dictate-v1`) | `POST https://api.sarvam.ai/v2/dictate` | **Implemented** — Optional voice edit instructions in Focused Editor. | Demo + mocked upstream tests |
| Draft quality & fit ranking | Prism (`sarvam-prism`) | `POST https://api.sarvam.ai/v2/systemone` | **Implemented** — Uses `noul`, `choice`, `score` (`criteria`). | Demo + mocked upstream tests |
| Handwritten note intake | Document AI (`doc-ai/v1/job/parse`) | `POST https://api.sarvam.ai/doc-ai/v1/job/parse` | **Implemented** — Optional notebook photo/PDF attachment. | Demo + mocked upstream tests |
| Captioned video clip | Content Studio | No public REST API verified in docs | **Not integrated as API** — Transparent client-side `.srt` caption export only. | Local unit tested |

## Required Owner Provisioning for Live Phone Calling

To switch PostMate from **Setup Required / Simulated Demo** to **Live Samvaad Calling**, the account owner must configure in `.env.local`:

```env
SAMVAAD_API_KEY=...
SAMVAAD_ORG_ID=...
SAMVAAD_WORKSPACE_ID=...
SAMVAAD_APP_ID=...
SAMVAAD_APP_VERSION=1
SAMVAAD_CONNECTION_ID=...
SAMVAAD_AGENT_PHONE_NUMBER=+91...
SAMVAAD_WEBHOOK_SECRET=...
SAMVAAD_WEBHOOK_URL=https://<your-verified-https-callback>/api/calls/webhook
```
