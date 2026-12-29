# PostMate — design system

A restrained product surface: near-black paper, warm off-white ink, one accent
(ochre) used only where it carries meaning — the live state, the primary action,
the grounded verdict. No gradients as decoration, no glass, no glow. Hierarchy
comes from type size, weight and hairline rules; panels group a task, they do not
decorate one.

## Layout

- **Desktop (≥1024px):** a 252px left rail (brand, Home / Interviews / Inbox /
  Journal, live-demo status, link to `/studio`) and a content column capped at
  920px. A laptop gets a product, not a phone column in the middle of the screen.
- **Mobile:** compact top bar (brand, mode) and a bottom tab bar with icons and
  labels, safe-area padded. Same four places, never a fifth.
- **One primary action per view.** Home: start a call. Interviews: write drafts.
  Call: talk. Everything else is a quiet button.

## Type

| Role | Font | Size |
|---|---|---|
| Page title | Fraunces | 26px, tracking −0.015em |
| Big number (next call time) | Fraunces | 30px |
| Draft body (what you would post) | Fraunces | 15.5px / 1.7 |
| UI text | Plus Jakarta Sans | 13–13.5px |
| Labels, statuses, counts | JetBrains Mono | 9–10px, uppercase, 0.14em |

Mono is for machine facts (times, counts, ids, status). Prose is never mono.

## Colour

- Page `#08090b`, panel `#0e1013`, raised `#14171c`, hairline `#1e2127`
- Ink `#eceef1`, secondary `#b9bec6`, muted `#7b828c`
- Accent ochre `#d8a25a` (primary action, live dot, selected state)
- Sage `#7fb894` grounded · Rust `#d97066` failed, missing, not grounded

Token names (`cream`, `paper`, `navy`, `marigold`, …) are kept from the first
build so `/studio` inherits the same palette without a rewrite.

## Components

- `.panel` — 1px hairline, 12px radius, flat fill. Rows inside are separated by
  hairlines, not by cards inside cards.
- `.btn` / `.btn-primary` / `.btn-quiet` / `.btn-danger` — 36px tall, 8px radius.
  Only one primary button is visible at a time.
- `.chip` — mono, uppercase, pill. `chip-ok` grounded, `chip-bad` failed,
  `chip-accent` scheduled.
- `.field` — inputs and textareas, hairline that strengthens on focus.

## Motion

React Bits, three pieces, each carrying meaning:

- **SignalOrb** (`/call`) — a WebGL orb whose state is the call's state:
  idle, listening, thinking, speaking.
- **StatusMark** (check any sentence) — a spring-drawn ring that settles into a
  check when grounded and a cross when not.
- **CountUp** (Home) — the inbox counters tick once, on load.

Nothing else animates on its own except the live dot and the orb. Page changes
are 180ms. `prefers-reduced-motion` turns the ambient motion off.

## What the UI will not do

- No fabricated streaks, follower counts or engagement graphs. Counts come from
  the same list the screen shows.
- No control that pretends. Without telephony the Home screen says so and names
  the missing variables; without a key every model screen says demo.
- No draft without its source map, and no "grounded" badge the check did not
  earn.
