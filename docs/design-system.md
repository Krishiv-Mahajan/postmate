# PostMate — Editorial Design System (Call-First Redesign)

A restrained, mobile-first **personal editorial assistant**—warm paper surfaces, crisp ink typography, generous whitespace, and progressive disclosure.

## Layout Principles

1. **One Primary Action per View**:
   - Home centers on the **Next Scheduled Call** card with a single primary CTA (e.g., *Run Simulated Call* when unprovisioned, or *Start Scheduled Interview* when opted-in and provisioned) plus clear status (**Setup Required** / **Simulated Demo** / **Live Configured**).
2. **No Wall of Controls**:
   - Advanced tools (**Mayura Translation**, **Bulbul Audio**, **Prism Ranking**, **Dictate Voice Polish**, **Document AI Note**, **Browser Mic Fallback**) live inside clean collapsible/tabbed disclosures inside the **Focused Editor**—never cluttering the home screen.
3. **No Fake Stats**:
   - Call history shows real recorded/simulated call status (`scheduled`, `simulated`, `setup-required`, `connected`, `failed`) and timestamps—no fabricated streaks, follower counts, or engagement graphs.
4. **Navigation Structure (Mobile-First)**:
   - **Call** (Next Scheduled Call hero, Opt-in Phone Schedule setup, Call History)
   - **Transcript** (Two-way adaptive conversation turns between Interviewer & You, plus optional Browser Fallback)
   - **Inbox** (Post Inbox of grounded LinkedIn/X drafts + Focused Editor with progressive disclosure)

## Palette & Typography

- **Cream Paper** `#FBF7F0` / **Elevated Card** `#FFFDF9` / **Border** `#E4D8C7`
- **Deep Navy Ink** `#16213E` / **Muted Slate** `#5D6880`
- **Marigold Accent** `#E89A2C` (accessible text `#B86C08`)
- **Sage** `#2F6F5E` (connected / grounded) & **Rust** `#B44332` (error / setup required)
- **Fonts**: `Fraunces` (editorial headings), `Plus Jakarta Sans` (clean UI), `JetBrains Mono` (timestamps, status badges, char counts).
