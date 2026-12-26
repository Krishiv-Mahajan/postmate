# PostMate — Architecture & Design

PostMate is a **voice-first posting journal** built for the **Sarvam Year-End Hackathon (Dec 25–30, 2026)**. Turn a 1-minute spoken reflection about real work or learning—naturally code-mixed in English/Hinglish—into fact-grounded, short **LinkedIn** and **X** drafts, translate them with Mayura, listen with Bulbul, rank variants with Prism, polish by voice with Dictate, and optionally pull in handwritten notes via Document AI.

No auto-posting. Outbound calls are placed by the server and gated on telephony being configured (see README). Storage is SQLite on one box, not `localStorage`, because a call is placed by the server and lands on a webhook later. Sarvam API keys stay strictly on the server.

## Core Principles

1. **Fact-Grounded First**: Generated drafts only reference facts, metrics, tools, and reflections present in the user's transcript or attached handwritten note.
2. **Code-Mix Native**: Preserves natural Hinglish / English phrasing instead of flattening it into stiff corporate prose.
3. **Human-in-the-Loop**: Manual edit, copy, and share only—never posts to LinkedIn or X automatically.
4. **Honest Demo Mode**: When `SARVAM_API_KEY` is absent on the server, every route clearly returns `mode: "demo"` with deterministic synthetic outputs and visible UI badges. No fake live claims.
5. **Zero-Leak Secrets**: API keys are read only inside Next.js App Router server route handlers (`process.env.SARVAM_API_KEY`). Client code never sees keys or calls `api.sarvam.ai` directly.

## System Architecture

```text
Browser (Next.js App Router UI — Warm Cream / Navy / Marigold)
├── Voice Interview Studio (MediaRecorder, ≤25s auto-segmented for Saaras REST limit)
├── Handwriting Intake (image/PDF upload → Document AI parse)
├── Draft Editor & Preview (LinkedIn / X cards, Hinglish preservation, Dictate voice edit)
├── Quality & Ranking Panel (Sarvam Prism probability scoring)
├── Translation & Audio Bar (Mayura colloquial/code-mixed + Bulbul WAV preview)
├── Export / Share Tools (Manual copy, share intents, local caption/SRT export)
└── Local Draft Journal (localStorage persistence, search, status filter, CRUD)
            │
            ▼  (same-origin JSON / multipart)
Next.js Server Route Handlers (/api/**)
├── GET  /api/health          → Configured mode status (live vs demo, no key leak)
├── POST /api/transcribe      → Saaras v4 STT (mode: codemix)
├── POST /api/generate        → Sarvam 105B (/v2/chat/completions)
├── POST /api/translate       → Mayura v1 (/translate, auto-chunked ≤900 chars)
├── POST /api/tts             → Bulbul v4-flash / v3 (/text-to-speech)
├── POST /api/dictate         → Dictate v1 (/v2/dictate, voice editing)
├── POST /api/rank            → Sarvam Prism (/v2/systemone, Decisions API)
└── POST /api/ocr             → Document AI (/doc-ai/v1/job/parse, handwriting)
```

## Milestone Plan

1. **M1 — Design & Foundation**: Docs (`architecture.md`, `api-matrix.md`, `design-system.md`), Next.js TypeScript + Tailwind scaffold, env validation, unit test setup, health endpoint, landing/studio shell.
2. **M2 — Capture-to-Draft Core**: 1-minute 3-prompt voice interview recorder (segmented ≤25s clips for Saaras REST compatibility), synthetic mic-free test transcript loader, Saaras adapter, Sarvam 105B grounded LinkedIn/X draft generator, editable preview & copy/share.
3. **M3 — Translation, Audio & Local Journal**: Mayura translation (English, Hindi, Hinglish/code-mixed, Tamil, Marathi, Bengali, etc.) with chunking, Bulbul spoken preview audio player, `localStorage` draft journal with search/edit/delete/export.
4. **M4 — Bonus Sarvam Integrations, Polish & Verification**: Dictate voice editing, Prism variant ranking, Document AI handwritten note intake, local caption/SRT export, responsive/a11y polish, unit & integration tests, secret scan, browser verification, README.

## Privacy & Security

- `.env.local` and all secret files are gitignored; `.env.example` contains placeholders only.
- Server validates upload MIME types and file sizes (audio ≤10 MB, documents/images ≤10 MB).
- Errors returned to the client strip upstream credentials and internal stack traces.
- Pre-push secret scanning checks staged/committed files for API key patterns.
