# Sarvam AI API Matrix

Verified against official documentation (`https://docs.sarvam.ai/`) on December 26, 2026.

| Feature | Product / Model | Official Endpoint | Status in PostMate | Notes & Limits |
| :--- | :--- | :--- | :--- | :--- |
| Code-mixed transcription | Saaras (`saaras:v4`) | `POST https://api.sarvam.ai/speech-to-text` | **Integrated (Core)** | Multipart `file`, `model=saaras:v4`, `mode=codemix`, optional `language_code`. Synchronous REST accepts ≤30s audio; PostMate segments the 1-minute interview into 3 × ≤20s prompts so every clip stays safely within the limit. |
| Fact-grounded draft generation | Sarvam 105B (`sarvam-105b`) | `POST https://api.sarvam.ai/v2/chat/completions` | **Integrated (Core)** | OpenAI-compatible JSON. Uses `reasoning_effort: "none"` for fast, structured LinkedIn & X JSON outputs grounded strictly in the user's transcript. |
| Translation & Hinglish register | Mayura (`mayura:v1`) | `POST https://api.sarvam.ai/translate` | **Integrated (Core)** | JSON payload (`input`, `source_language_code`, `target_language_code`, `model`, `mode`, `output_script`). Max 1,000 chars per request; PostMate chunks longer drafts at paragraph/sentence boundaries (≤900 chars). |
| Spoken draft preview | Bulbul (`bulbul:v4-flash` / `bulbul:v3`) | `POST https://api.sarvam.ai/text-to-speech` | **Integrated (Core)** | Returns JSON `{ request_id, audios: [base64Wav] }`. Default persona voice `simran_en_customer` (`bulbul:v4-flash`) or `shubh` (`bulbul:v3`). |
| Voice editing & polish | Dictate (`dictate-v1`) | `POST https://api.sarvam.ai/v2/dictate` | **Integrated (Bonus)** | Multipart `file`, `model=dictate-v1`, `mode=transcribe`, `style` JSON string, optional `vocabulary` JSON array. Converts spoken edit instructions into polished text. |
| Draft ranking & scoring | Prism (`sarvam-prism`) | `POST https://api.sarvam.ai/v2/systemone` | **Integrated (Bonus)** | Decisions API returning calibrated probabilities (`noul`, `choice`, `score`) with `output_tokens: 0`. Scores hook clarity, groundedness, Hinglish naturalness, and platform fit. |
| Handwritten note intake | Document AI (`doc-ai/v1/job/parse`) | `POST https://api.sarvam.ai/doc-ai/v1/job/parse` | **Integrated (Bonus)** | Multipart `file`, `language`, `content_type=handwritten` (or `mixed`), `output_format=md`. Async job-based API; adapter returns parsed markdown when immediately available or surfaces job status cleanly. |
| Voice Agents (interviewer calls) | Samvaad / Voice Agents | `https://apps.sarvam.ai/api/app-authoring/v1/orgs/{org_id}/workspaces/{workspace_id}/deployments` | **Deferred (Documented)** | Requires org/workspace provisioning, agent authoring config, and telephony/real-time SDK credentials. PostMate avoids outbound calls and live agent deployment to keep the hackathon app zero-cost and self-contained. |
| Content Studio (captioned clip) | Content Studio | No public REST API verified in docs | **Not integrated as API** | Content Studio is documented as a web-based dashboard tool for video dubbing, voice cloning, and audio production. PostMate does **not** fake a Content Studio integration; it offers a transparent **Local Caption/SRT Export** generated client-side from your draft text. |

## Authentication

All `api.sarvam.ai` requests send:

```http
api-subscription-key: <SARVAM_API_KEY>
```

Never send this header from browser code.

## Demo Mode Contract

When `SARVAM_API_KEY` is missing or empty on the server:
- Every API adapter returns `{ mode: "demo", provider: "demo-fallback", ... }`.
- Demo outputs are deterministic and clearly labeled in the UI with a **"Demo Mode"** badge.
- Users can still test the entire UI workflow, recording, editing, ranking, translation, SRT export, and local journal without spending credits or exposing keys.
- In browser demo mode for Bulbul TTS, if no live WAV is returned, the UI clearly offers optional Web Speech API playback labeled **"Browser preview voice (demo)"**.
