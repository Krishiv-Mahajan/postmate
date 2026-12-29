# PostMate — design system

Ink on paper. Warm paper, near-black ink, hairline rules, square corners. No
gradients, no glass, no glow, no filled tiles: a panel is a rule around a group
of things, filled with the paper's own colour one shade lighter so the page
texture stops at its edge. One accent (ochre) marks only what carries meaning —
the live state, the selected row, the grounded verdict. The primary action is
ink on paper, because a product that shouts in colour reads as a template.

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
| UI text | Plus Jakarta Sans | 12.5–13.5px |
| Labels and statuses | Plus Jakarta Sans | 10.5px, uppercase, 0.09em |
| Numbers, times, ids | JetBrains Mono | 0.95em, tabular |

Mono is for machine facts only. If it is a name or a field, it is sans.

## Colour

- Page `#f5f3ee`, panel `#fbfaf7`, hover `#ece8df`, hairline `#dbd5c8`
- Ink `#15161a`, secondary `#3f434b`, muted `#7a7d84`
- Accent ochre `#9c5f16` — the one colour that means something
- Sage `#2c6a4b` grounded · Rust `#9c3a2c` failed, missing, not grounded

Token names (`cream`, `paper`, `navy`, `marigold`, …) are kept from the first
build so `/studio` inherits the palette without a rewrite.

## Components

- `.panel` — 1px hairline, 2px radius, paper fill. Rows inside are separated by
  hairlines, not by cards inside cards.
- `.btn` / `.btn-primary` / `.btn-quiet` / `.btn-danger` — 34px tall, 2px radius.
  The primary button is ink; only one is visible at a time.
- `.chip` — sans, uppercase, square. `chip-ok` grounded, `chip-bad` failed,
  `chip-accent` scheduled.
- `.field` — inputs and textareas, paper fill, hairline that strengthens on focus.

## Motion

React Bits, three pieces, each carrying meaning:

- **ShapeGrid** (app shell) — a dot grid behind everything, at the contrast of
  graph paper. It reacts to the pointer by tinting one cell ochre. It is paper
  texture, not a hero effect.
- **StatusMark** (check any sentence) — a spring-drawn ring that settles into a
  check when grounded and a cross when not.
- **CountUp** (Home) — the inbox counters tick once, on load.

Nothing else animates on its own except the live dot. Page changes are 180ms.
`prefers-reduced-motion` turns the ambient motion off.

## What the UI will not do

- No gradients, no glow, no glass — anywhere.
- No fabricated streaks, follower counts or engagement graphs. Counts come from
  the same list the screen shows.
- No control that pretends. Without telephony the Home screen says so and names
  the missing variables; without a key every model screen says demo.
- No draft without its source map, and no "grounded" badge the check did not
  earn.
