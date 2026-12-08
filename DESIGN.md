# DESIGN.md — Langit Petang ("Senja Sungai Terengganu")

## 1. Surface Classification & Direction
- **Kind:** `local/hospitality/services` (Editorial Coastal-Evening Hospitality)
- **Context:** Smartphone-first (`390x844` primary) interactive presentation & command hub for a Marketing cum Supervisor interview at **Langit Petang**, Lot 2777, Kg Teluk Menara, Manir, Kuala Terengganu. Zero WebGL shaders.
- **Core Ergonomic Goal:** Effortless one-handed thumb navigation under 5:00 PM outdoor riverfront lighting, offline-capable as a single HTML file, and print-clean for mobile PDF export.

## 2. Color Tokens (`:root` Only — Zero Raw Hex Downstream)
- `--bg-canvas: #FAF5EE` (glare-free limestone paper for outdoor dusk reading)
- `--bg-surface: #FFFFFF` (crisp card surface)
- `--bg-elevated: #F3E8DA` (warm rattan sand for active surfaces & tabs)
- `--bg-dusk: #1C252C` (deep river dusk for cover header & simulator block; `#FAF5EE` ink > 13:1 contrast)
- `--ink-primary: #181F25` (15.4:1 on canvas)
- `--ink-secondary: #4B555E` (6.9:1 on canvas)
- `--ink-on-dusk: #FAF5EE`
- `--ink-muted-dusk: #C8D1D8`
- `--accent-ember: #B84314` (charcoal grill terracotta, >= 4.9:1 on white/canvas)
- `--accent-ember-soft: #F9E6DC`
- `--accent-river: #175B58` (Sungai Terengganu deep teal, >= 7.8:1 on white/canvas)
- `--accent-river-soft: #E1F0EE`
- `--accent-gold: #946200` (warm lantern brass, >= 5.1:1 on white/canvas)
- `--accent-gold-soft: #FDF3DC`
- `--border-subtle: rgba(24, 31, 37, 0.12)`
- `--border-strong: rgba(24, 31, 37, 0.24)`

## 3. Typography & Hierarchy
- **Families (`<= 2`):**
  - Display / Headings: `'Fraunces', Georgia, 'Times New Roman', serif`
  - UI / Body: `'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`
- **Scale & Constraints:**
  - `<= 3` body sizes below hero (`14px` / `0.875rem`, `15px` / `0.9375rem`, `17px` / `1.0625rem`).
  - Zero `< 13px` text above the fold.
  - `tabular-nums` (`font-variant-numeric: tabular-nums`) on all ratings, review counts, RM values, and percentages.
  - `text-wrap: balance` on display headings; `overflow-wrap: break-word; min-width: 0`.
  - Measure capped around `65ch–75ch` on desktop.

## 4. Layout, Motion & Anti-Slop Floor
- **Opening Fit:** Top sticky borderless control header + dusk-toned opening block bleeding from `y = 0` (`<= 25` words headline, concise thesis, 1 primary CTA button, zero hero KPI strip, zero 50/50 split).
- **Thumb Navigation:** Fixed bottom bar (`height >= 64px` + `env(safe-area-inset-bottom)`) with 5 crisp inline SVG icons + single-word labels (`>= 44px` touch targets).
- **Hard Bans:**
  - Zero decorative badges, pills, chips, or eyebrow/kicker labels.
  - Zero em-dashes in visible UI text (use colons, commas, slashes, or periods).
  - Zero `<br><em>` hero clichés, zero `01/02/03` decorative numbers, zero card-in-card nesting, zero emoji replacing icons.
  - `html, body { overflow-x: clip; }` (never `100vw` or `overflow-x: hidden`).
  - All grids use `minmax(0, 1fr)`.
  - Transitions animate `transform` and `opacity` only (`prefers-reduced-motion: reduce` respected).
  - Instant `:focus-visible` ring (`2px solid var(--accent-ember)`).
- **Print / Mobile PDF (`@media print`):**
  - Hides top bar, bottom nav, interactive controls, and private `Prep` mode sections so exported `Langit_Petang_Pitch_Mobile.pdf` is clean and owner-safe.
