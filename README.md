# PostMate

> A call-first personal editorial assistant powered by **Sarvam AI** (Year-End Hackathon 2026).

Instead of staring at a blank form, PostMate's AI interviewer **calls your phone in the evening** (via Sarvam Voice Agents / Samvaad), has an adaptive two-way Hinglish/English conversation about what you actually built or learned, and turns the call transcript into fact-grounded **LinkedIn** and **X** drafts ready for your review.

## Core Architecture & Honest Implementation Status

| Component | Status | Live-Tested? |
| :--- | :--- | :--- |
| **Samvaad Voice Agents** (`POST /api/outbounds/v1/.../outbounds`, `POST /api/calls/webhook`) | **Implemented (Guarded)** — Shows **Setup Required** when `SAMVAAD_*` provisioning is missing; supports **Simulated Evening Call** + **Browser Mic Fallback** without placing real calls. | Mocked & synthetic fixture tested; not live-dialed (no credentials / outbound calls prohibited without owner approval) |
| **Sarvam 105B** (`sarvam-105b`) | **Implemented** — Fact-grounded LinkedIn & X drafts preserving Hinglish. | Demo + mocked upstream contract tested |
| **Saaras** (`saaras:v4`) | **Implemented** — Optional browser mic fallback (`mode: codemix`). | Demo + mocked upstream contract tested |
| **Mayura** (`mayura:v1`) | **Implemented** — Chunked translation (≤900 chars) in `code-mixed`, `modern-colloquial`, or `formal`. | Demo + mocked upstream contract tested |
| **Bulbul** (`bulbul:v4-flash`) | **Implemented** — Spoken WAV preview in Live Mode; labeled Web Speech preview in Demo Mode. | Demo + mocked upstream contract tested |
| **Dictate** (`dictate-v1`) | **Implemented** — Voice edit polish inside Focused Editor. | Demo + mocked upstream contract tested |
| **Prism** (`sarvam-prism`) | **Implemented** — Groundedness, hook, and platform fit scoring. | Demo + mocked upstream contract tested |
| **Document AI** (`doc-ai/v1/job/parse`) | **Implemented** — Optional handwritten notebook photo/PDF attachment. | Demo + mocked upstream contract tested |
| **Content Studio** | **Not integrated as API** — No public REST endpoint in docs; local `.srt` caption export only. | Local unit tested |

## Getting Started

```bash
npm install
cp .env.example .env.local   # Optional: configure keys locally; Demo/Simulated Mode works with zero keys
npm run dev                  # Or: npm run build && npm run start -- -p 3100
```

## Quality Checks

```bash
npm test        # Vitest unit, mocked upstream contract, Samvaad outbound/webhook & pipeline tests
npm run typecheck
npm run lint
npm run build
```

## Documentation

- [`docs/architecture.md`](docs/architecture.md)
- [`docs/api-matrix.md`](docs/api-matrix.md)
- [`docs/design-system.md`](docs/design-system.md)
- [`docs/demo-and-deployment.md`](docs/demo-and-deployment.md)
