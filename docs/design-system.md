# PostMate — Design System

A calm, tactile **creative studio** aesthetic built for reflection and writing—warm paper tones, crisp ink typography, and marigold accents.

## Color Palette

| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--cream` | `#FBF7F0` | Primary app background |
| `--paper` | `#FFFDF9` | Elevated cards, editor surfaces |
| `--cream-deep` | `#F2EBE0` | Subtle borders, inactive pills, journal rails |
| `--navy` | `#16213E` | Primary text, headings, strong CTAs |
| `--navy-soft` | `#2E3A59` | Secondary text, labels, icons |
| `--muted` | `#64708A` | Captions, timestamps, helper copy |
| `--marigold` | `#E89A2C` | Active recording indicator, primary accent, badges |
| `--marigold-deep` | `#C77810` | Accessible accent text & hover states |
| `--marigold-tint` | `#FEF3DE` | Soft highlight backgrounds, demo badge |
| `--sage` | `#2F6F5E` | Live API indicator, groundedness pass |
| `--rust` | `#B44332` | Errors, destructive actions |

Contrast targets WCAG AA (≥4.5:1 for body text, ≥3:1 for large headings and UI controls).

## Typography

- **Display / Headings**: `Fraunces` (editorial serif, warm creative studio feel) via `next/font/google`, fallback `Georgia, serif`.
- **Body / UI**: `Plus Jakarta Sans` (clean, legible humanist sans) via `next/font/google`, fallback `system-ui, sans-serif`.
- **Monospace / Counters**: `JetBrains Mono` for timers, character counts, and API badges.

## Layout & Responsiveness

- **Desktop (≥1024px)**: Top studio header (brand, Live/Demo badge, Journal toggle) + 2-column workspace:
  - Left column (Capture): 3-step 1-minute voice interview, transcript composer, optional handwritten note upload, generate CTA.
  - Right column (Craft): LinkedIn/X draft tabs, editable preview cards, Prism ranking meter, Dictate voice polish, Mayura translation, Bulbul audio player, manual copy/share/SRT export.
- **Mobile (<1024px)**: Single-column flow with sticky bottom tab switcher (`Capture` / `Drafts` / `Journal`).
- **Accessibility**: Semantic landmarks, keyboard-focusable buttons with visible marigold focus rings, `aria-live="polite"` status announcements for recording/transcribing/copying, `aria-pressed` on toggles, and `prefers-reduced-motion` respect.
