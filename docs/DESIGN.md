# Docs site design system

The docs follow the same flat language as the diaspore site: neutral ground, colour inside the
bubbles. The theme lives in `.vitepress/theme/` (`custom.css`, `components/`, `shiki/`).

## Colour

The page is Paper, Ink and greys. Lavender appears only in the bubble mark (nav logo, favicon,
the release dot), the home page mark print, the halftone dots the pointer touches, the small
bubble beside the active sidebar item, and the tip callout's marker.

Two exceptions:

- **Log samples** keep Plip's own level colours (info, success, warn, error, debug), because they
  show what Plip really prints. Only the level tag and JSON tokens are coloured; text stays muted.
- **Coral marks danger.** It is used for non-text marks only (a filled square on danger callouts,
  an outlined square on warning callouts), never as text colour.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--p-paper` | `#F5F4F0` | `#161615` | Page ground, nav, sidebar |
| `--p-card` | `#FFFFFF` | `#1D1D1B` | The one raised surface: code, callouts, menus |
| `--p-line` | `#E6E3DC` | `#2B2A27` | Every border and rule |
| `--p-ink` | `#1A1A18` | `#ECEBE5` | Headings, links, primary button (dark body text is one step softer, `#DEDCD4`) |
| `--p-muted` | `#6A675E` | `#A6A398` | Secondary text, sidebar items |
| `--p-faint` | `#868278` | `#7F7C72` | Labels, anchors, decoration |
| `--p-fail` | `#F26B5E` | `#FF9E8A` | Danger and warning marks (non-text) |
| `--p-bubble` | `#C98BFF` | same | The mark |
| `--p-code-accent` | `#6A32C9` | `#D2ADFF` | Strings and numbers in code |

The mark print takes its hue from the mark's gradient (`#9FD8FF` top left, `#C98BFF`,
`#FF9EC7` bottom right), shaded toward `#2A1066` on the dark side and white toward the light.

Light is the default; the dark theme swaps tokens only and follows the system until picked.

## Surfaces

- Two levels: paper and card. A card never sits inside a card.
- Square corners everywhere (`border-radius: 0`). Only bubbles are round, and they are drawn
  (canvas, SVG, or a `50%` dot), never boxed.
- No shadows. Cards are `1px solid var(--p-line)` on `var(--p-card)`.
- Grids draw only the lines between their items, never an outer frame.

## Type

- Geist for everything, Geist Mono for code and data, both self-hosted (`theme/fonts`, OFL).
- Headings semibold, tracking `-0.02em` to `-0.035em`, tight leading. Sentence case. No eyebrow
  labels above headings.
- Code uses the `plip-light` / `plip-dark` Shiki themes: Ink text, keywords muted, strings and
  numbers in `--p-code-accent`, comments faint italic.
- The search shortcut is plain faint mono text inside the one search box: never a box per key.

## Links and controls

- Links are Ink with a 1px `line` underline that darkens to Ink on hover.
- Buttons: solid Ink (primary) or 1px Ink outline (secondary), square, 46px on the home page.
- Focus: a 2px Ink outline, offset 2px. Selection: Ink ground, Paper text.

## Home page

- Hero: halftone headline (`HalftoneTitle`, touching Ink dots; dots near the pointer swell into
  lavender bubbles), then the release link (pulsing dot, version, "What changed in 3.0", arrow; no
  box), the lede, Get started and the install line. The art (`MarkPrint`) is the three-bubble mark
  as a halftone print on the paper: hex-lattice dots shaded like spheres, the highlight arc in white
  dots. Dots breathe, the bubbles bob, the pointer pushes dots aside, a click sends a ripple.
- Sections share one grid: heading and lead on the left (sticky on wide screens), content on the
  right. One call shows in a single window: file bar, the code, then the output with a
  Terminal / JSON switch (both real 3.0 output; JSON stays one record per line and scrolls).
  Features are four cells with a real call and its output, split by inner rules only. Then the
  measured benchmark bars, doc entry rows, and the closing halftone beside a single-bubble print.
- Benchmark numbers come from one measured run; update them together with the method line.

## Motion

- `cubic-bezier(0.16, 1, 0.3, 1)` for every transition.
- Canvas art pauses off screen. With `prefers-reduced-motion` the mark print holds still (the
  pointer and a click still respond) and the halftone headline does not react.
