# VELOCIA 26 — Design notes

The look is a **printed athletics programme**: warm paper, navy ink, one track-orange accent,
condensed sports headings and thin rules. No gradients, glows, glass effects or emoji icons.

## Tokens (`src/app/globals.css`, Tailwind v4 `@theme`)

| Token | Value | Use |
| --- | --- | --- |
| `ink` | `#0f2340` | Main text on light, sidebar / header background, primary buttons, active chips |
| `brand` | `#123b68` | Hover for ink, links, "Final" round label |
| `brand-soft` | `#e8eef6` | Selected event tile |
| `accent` | `#e4572e` | One highlight only: "Up next", leader rows, active nav bar, focus ring |
| `accent-soft` | `#fdeee8` | Background behind accent highlights |
| `paper` | `#f6f5f1` | Page background, table heads, break rows |
| `line` | `#e2dfd7` | All borders and dividers |
| `muted` | `#5d6676` | Secondary text |

Green (emerald) means done/reported and red means absent/danger. Gold, silver and bronze
colours appear only on the medal buttons on the prize entry page.

## Type

- **Barlow Condensed** (600/700, `font-display`) for headings, big numbers (points) and the meet name. Usually uppercase.
- **Inter** (`font-sans`) for everything else. Tabular figures are on globally so times and points line up.

## Shapes

- `rounded-md` everywhere. No pills.
- Cards: white with a 1px `line` border and no shadow.
- Emphasis comes from a **left border** (3–4px accent), not from coloured boxes.
- Table heads: paper background, 11px uppercase, wide tracking.

## Rules of thumb

- Only one accent per screen area. If everything is orange, nothing is.
- No emoji as icons. Medal emoji (🥇🥈🥉) may sit next to winners' names because they carry data.
- Motion is limited to small hover shifts. Nothing pulses or animates on scroll.
