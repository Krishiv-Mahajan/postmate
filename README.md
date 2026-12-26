# PostMate

> A voice-first posting journal for the **Sarvam Year-End Hackathon (Dec 25–30, 2026)**.

Turn a 1-minute spoken reflection about your real work or learning—naturally code-mixed in English and Hinglish—into fact-grounded, short **LinkedIn** and **X** drafts, translate across Indian languages, listen before sharing, rank variants, and keep a private local draft journal.

## Features & Verified Sarvam AI Integrations

- **1-Minute Voice Interview (Saaras `saaras:v4`)**: 3 × 20s prompt segments keep every recording safely inside Saaras's 30s synchronous REST limit while preserving Hinglish (`mode: "codemix"`). Includes mic-free synthetic sample loaders.
- **Fact-Grounded Drafts (`sarvam-105b`)**: Generates 2 LinkedIn + 2 X drafts anchored strictly in your transcript and optional notes—zero invented metrics or corporate hype.
- **Colloquial & Code-Mixed Translation (`mayura:v1`)**: Translates drafts across 11 Indian languages in `code-mixed`, `modern-colloquial`, or `formal` style (native or Roman script), auto-chunked under Mayura's 1,000-character limit.
- **Spoken Draft Preview (`bulbul:v4-flash`)**: Listen to your draft or translation via Bulbul TTS WAV output (with a clearly labeled browser Web Speech preview in Demo Mode).
- **Voice Editing (`dictate-v1`)**: Record a short spoken instruction to polish the selected draft via `/v2/dictate`.
- **Variant Ranking (`sarvam-prism`)**: Evaluates factual groundedness, hook clarity, Hinglish naturalness, and LinkedIn vs. X fit via `/v2/systemone`.
- **Handwritten Note Intake (`doc-ai/v1/job/parse`)**: Upload a photo or PDF of handwritten notes to merge into your reflection.
- **Local Draft Journal & `.srt` Caption Export**: Private `localStorage` journal with search, status filters, JSON export, and client-side `.srt` caption download.

### Honest Scope Notes
- **Voice Agents (Samvaad)** are documented in [`docs/api-matrix.md`](docs/api-matrix.md) as deferred so PostMate makes zero outbound calls and requires no telephony/org provisioning.
- **Content Studio** has no public REST endpoint in Sarvam docs; `.srt` captions are generated locally in the browser and labeled accordingly.
- **No Auto-Posting**: Copy and manual share intents only.

## Getting Started

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment (optional)

PostMate works out of the box in **Demo Mode** without any API key. To enable live Sarvam AI calls:

```bash
cp .env.example .env.local
# Edit .env.local and set SARVAM_API_KEY=...
```

Never commit `.env.local` or expose `SARVAM_API_KEY` to client code.

### 3. Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Quality Checks

```bash
npm test        # Vitest unit & route handler tests
npm run typecheck
npm run lint
npm run build
```

## Documentation

- [`docs/architecture.md`](docs/architecture.md)
- [`docs/api-matrix.md`](docs/api-matrix.md)
- [`docs/design-system.md`](docs/design-system.md)
- [`docs/demo-and-deployment.md`](docs/demo-and-deployment.md) — 2-minute demo script, local live mode, and public deployment spending guard
