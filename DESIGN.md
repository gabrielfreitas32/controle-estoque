---
name: Controle de Estoque
description: Scan-first stock control for a two-person e-commerce; the scan field is a command bar lit in the mode's colour.
colors:
  ground: "#f5f6fb"
  surface: "#ffffff"
  surface-raised: "#f0f1f7"
  surface-pressed: "#e8eaf3"
  line: "#e3e5ef"
  line-strong: "#d3d6e4"
  ink: "#0e1120"
  ink-muted: "#5c6176"
  ink-faint: "#7a7f95"
  saida-indigo: "#4f46e5"
  saida-indigo-deep: "#4338ca"
  entrada-sky: "#0284c7"
  entrada-sky-deep: "#0369a1"
  success-mint: "#059669"
  error-rose: "#e11d48"
  low-stock-amber: "#b45309"
  ground-dark: "#0a0b10"
  surface-dark: "#12141c"
  surface-raised-dark: "#181b26"
  surface-pressed-dark: "#1f2330"
  line-dark: "rgba(160,170,255,.09)"
  line-strong-dark: "rgba(160,170,255,.16)"
  ink-dark: "#eceef6"
  ink-muted-dark: "#8f94aa"
  ink-faint-dark: "#7d8298"
  saida-indigo-dark: "#7c80ff"
  saida-indigo-deep-dark: "#5b5ff0"
  button-indigo-top-dark: "#5a5ef0"
  button-indigo-bottom-dark: "#4649db"
  entrada-sky-dark: "#38bdf8"
  entrada-sky-deep-dark: "#0ea5e9"
  on-entrada-dark: "#04202e"
  success-mint-dark: "#34d399"
  error-rose-dark: "#fb7185"
  low-stock-amber-dark: "#fbbf24"
  error-fill-top: "#e11d48"
  error-fill-bottom: "#be123c"
  on-accent: "#ffffff"
typography:
  display:
    fontFamily: "Geist, Segoe UI, system-ui, -apple-system, Roboto, Arial, sans-serif"
    fontSize: "72px"
    fontWeight: 650
    lineHeight: 0.85
    letterSpacing: "-0.055em"
    fontFeature: "\"tnum\""
  stat:
    fontFamily: "Geist, Segoe UI, system-ui, -apple-system, Roboto, Arial, sans-serif"
    fontSize: "52px"
    fontWeight: 650
    lineHeight: 1.05
    letterSpacing: "-0.05em"
    fontFeature: "\"tnum\""
  headline:
    fontFamily: "Geist, Segoe UI, system-ui, -apple-system, Roboto, Arial, sans-serif"
    fontSize: "26px"
    fontWeight: 650
    lineHeight: 1.1
    letterSpacing: "-0.035em"
  scan:
    fontFamily: "Geist, Segoe UI, system-ui, -apple-system, Roboto, Arial, sans-serif"
    fontSize: "26px"
    fontWeight: 500
    lineHeight: 1.1
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Geist, Segoe UI, system-ui, -apple-system, Roboto, Arial, sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  section:
    fontFamily: "Geist, Segoe UI, system-ui, -apple-system, Roboto, Arial, sans-serif"
    fontSize: "20px"
    fontWeight: 650
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Geist, Segoe UI, system-ui, -apple-system, Roboto, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "-0.006em"
    fontFeature: "\"tnum\""
  label:
    fontFamily: "Geist, Segoe UI, system-ui, -apple-system, Roboto, Arial, sans-serif"
    fontSize: "12.5px"
    fontWeight: 500
    lineHeight: 1.5
rounded:
  key: "6px"
  tag: "7px"
  control: "10px"
  segment: "12px"
  bar: "15px"
  card: "18px"
  panel: "22px"
  sheet: "24px"
  pill: "99px"
spacing:
  hair: "4px"
  xs: "8px"
  sm: "12px"
  md: "14px"
  lg: "20px"
  xl: "32px"
  gutter-phone: "12px"
components:
  button-primary:
    backgroundColor: "{colors.saida-indigo}"
    textColor: "{colors.on-accent}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  button-primary-dark:
    backgroundColor: "{colors.button-indigo-top-dark}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  button-ghost:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  button-ghost-hover:
    backgroundColor: "{colors.surface-pressed}"
  button-destructive:
    backgroundColor: "{colors.error-fill-top}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 12px"
  scan-field:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.scan}"
    rounded: "{rounded.bar}"
    padding: "5px 5px 5px 4px"
  command-bar:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.panel}"
    padding: "7px"
  segmented-control:
    backgroundColor: "{colors.surface-raised}"
    rounded: "{rounded.bar}"
    padding: "3px"
  result-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "18px 20px"
  result-card-error:
    backgroundColor: "{colors.error-fill-top}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.panel}"
    padding: "18px 20px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.card}"
    padding: "20px"
  nav-item:
    textColor: "{colors.ink-muted}"
    padding: "8px 10px"
  nav-item-active:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.ink}"
  tag-low-stock:
    textColor: "{colors.low-stock-amber}"
    rounded: "{rounded.tag}"
    padding: "2px 8px"
  dialog:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "24px"
---

# Design System: Controle de Estoque

## Overview

**Creative North Star: "The Lit Command Bar"**

A scan-first work tool in the language of modern technical products (Linear, Vercel, Raycast). The scan field is a command bar lit in the colour of the active mode, and everything else on the screen steps back so that the mode, the product name and the balance after the scan read from arm's length at the packing table. It deliberately refuses the grey admin dashboard with a coloured stripe per card.

The world is one cool, neighbouring colour family: indigo means Saída, sky blue means Entrada, and three status colours (mint, rose, amber) each own exactly one meaning. The ground is a blue-tinted graphite in dark and a cool white in light; surfaces sit on it with a 1px edge and a 1px inner top highlight, and a soft radial glow of the mode colour washes the top of the content area. Geist, with tabular figures everywhere, carries all text.

Both themes are first-class. One owner works in dark, the other in light, so every token is defined twice and neither theme is derived from the other at runtime. Motion is short and only where it informs; nothing ever delays the next scan.

**Key Characteristics:**
- Mode is colour: indigo Saída, sky-blue Entrada, carried by the segmented control, the scan-field ring, the top glow and the session tape deltas.
- Status colours are single-purpose: mint = success, rose = error, amber = low stock (and offline).
- Light and dark are equal citizens, each with its own full token set.
- Hairline edges plus inner top highlight instead of heavy shadows; one lifted layer for the command bar and the result card.
- Geist throughout, tabular numerals, tight negative tracking on large numbers.
- The balance after a scan is the largest type on the screen.

## Colors

A cool, closely related family of indigo and sky blue on graphite or cool white, with three status hues that never double as decoration.

### Primary
- **Saída Indigo** (`saida-indigo`; dark `saida-indigo-dark`): the Saída mode colour and the app's default accent. Lights the segmented thumb, the scan-field ring, focus outlines, caret, checkbox accents, active nav icons and outgoing deltas (−1) in the session tape and history.
- **Saída Indigo Deep** (`saida-indigo-deep`; dark `button-indigo-top-dark` → `button-indigo-bottom-dark`): the lower stop of primary button gradients. In dark mode buttons use their own darker pair (`--btn-a`/`--btn-b`) rather than the brighter text indigo, so white button text meets WCAG AA.

### Secondary
- **Entrada Sky** (`entrada-sky`; dark `entrada-sky-dark`, with dark text `on-entrada-dark` on its fill): the Entrada mode colour. When Bipar is in Entrada mode it replaces indigo on the thumb, ring and top glow, and marks incoming deltas (+1). Indigo and sky together also form the only data gradient (stock-value bars, ranking bars, daily chart).

### Tertiary (status, single meaning each)
- **Success Mint** (`success-mint`; dark `success-mint-dark`): a successful scan's status line and icon, the Online dot, confirmation messages, positive ranking variation. Nothing else.
- **Error Rose** (`error-rose`; dark `error-rose-dark`): errors, refused offline scans, zero stock, destructive menu items. Nothing else.
- **Fixed Rose Fill** (`error-fill-top` → `error-fill-bottom`): the error result card and the destructive button use this same gradient in both themes, with white text, so an error is identical and unmissable for both owners.
- **Low-Stock Amber** (`low-stock-amber`; dark `low-stock-amber-dark`): low-stock tags, alerts and balances; also the offline state of the network pill, scanner indicator and offline queue.

### Neutral
- **Cool Paper / Graphite Ground** (`ground` / `ground-dark`): page background, scan-field well, inner input wells in the command bar.
- **Surface** (`surface` / `surface-dark`): cards, tables, command bar, result card, dialogs.
- **Raised and Pressed Surface** (`surface-raised`, `surface-pressed` and dark pair): ghost buttons, segmented track, active nav item, table header tint, hover states.
- **Line and Strong Line** (`line`, `line-strong`; dark versions are translucent periwinkle at 9% and 16%): 1px edges on every surface, input strokes, table rules.
- **Ink, Muted Ink, Faint Ink** (`ink`, `ink-muted`, `ink-faint` and dark pair): primary text, labels and secondary data, timestamps and placeholders.

### Named Rules
**The Mode Is Colour Rule.** Indigo always means Saída and sky blue always means Entrada. Never use either to mean anything that contradicts direction of stock movement.

**The One Meaning Rule.** Mint only for success, rose only for error, amber only for low stock (and its sibling, offline). A status colour never decorates.

**The Twin Themes Rule.** Every colour is defined for light (bare `:root`) and dark (`prefers-color-scheme: dark` and `[data-theme="dark"]`). A new token is not done until both values exist and both pass contrast.

**The Fixed Rose Rule.** The error result card and destructive button use the fixed rose gradient (`error-fill-top` → `error-fill-bottom`) with white text in both themes; it is the only colour that does not change with the theme.

## Typography

**Display Font:** Geist (self-hosted Latin subset, variable 100–900, with Segoe UI / system-ui fallback)
**Body Font:** Geist
**Label/Mono Font:** Geist (no mono; `kbd` keys use Geist 600 11px)

**Character:** One technical sans at every size, made to feel like a product rather than a form by heavy-ish weights (600–650) and negative tracking that tightens as size grows. Tabular figures are on globally (`font-feature-settings: "tnum"`) so balances and deltas never jitter between scans.

### Hierarchy
- **Display** (650, 72px; 104px at ≥1100px; 56px on phones; line-height 0.85, −0.055em): the balance after a scan. The biggest thing on screen.
- **Stat** (650, 52px value / 48px KPI; 42/38px on phones; −0.05em): stock value at cost and ranking KPIs. List-card balances use the same treatment at 34px (28px in history).
- **Headline** (650, 26px, 1.1, −0.035em): page title in the sticky top bar; 25px on phones. Login brand title runs 44/32px in the same style.
- **Scan** (500, 26px, 1.1, −0.01em; 22px on phones): the text typed or scanned into the command bar.
- **Title** (600, 24px, 1.2, −0.025em; 28px desktop, 19px phone): product name in the result card.
- **Section** (650, 20px) and h3 (600, 15px): section headings inside screens.
- **Body** (400, 15px, 1.5, −0.006em): default text; tables run 13.5px.
- **Label** (500, 12.5px): field labels, notes, secondary data, table headers (12px). Sentence case, never uppercase.

### Named Rules
**The Balance Is Biggest Rule.** After a scan, the balance number outranks every other element in size; the product name is second.

**The Tabular Rule.** Every number is rendered with tabular figures; never turn `tnum` off.

## Layout

Desktop is a two-column app shell: a quiet 236px sidebar (identity, Ctrl K product search, nav, account at the bottom) and a content area capped at 1200px with 32px side padding and a sticky page-title bar. At ≥1100px Bipar splits into a scan column and a 400px sticky session column (session tape, then recent movements).

At ≤760px the sidebar becomes a frosted bottom tab bar (blur 20px, saturate 1.7, safe-area aware), the title bar becomes a translucent blurred strip, side padding drops to 12px and content reserves 88px plus safe area at the bottom. Wide tables give way to stacked list cards; secondary table columns hide. Extra destinations move into a bottom sheet ("Mais").

Rhythm is compact and consistent: 14px between stacked blocks, 12px grid gaps in forms, 20px card padding, 8px between controls. Inputs are 16px on phones to prevent iOS zoom.

### Named Rules
**The Phone Scans With The Camera Rule.** The Enter key hint in the scan field is hidden on phones: the USB scanner lives on the desktop, the phone scans with the camera button.

## Elevation & Depth

A hybrid of hairline and tonal layering with very soft shadows. Every surface carries a 1px `line` edge and an inner 1px top highlight (`inset 0 1px 0` white at 90% light / 6% dark) that reads as a lit edge. Only two things lift: the command bar and the result card (`sh-2`); dialogs use `sh-pop` over a blurred backdrop. Dark-mode shadows are deeper and nearly black; light-mode shadows are indigo-tinted.

### Shadow Vocabulary
- **Rest** (`sh-1`: `0 1px 2px rgba(20,24,60,.05)`; dark `rgba(0,0,0,.4)`): cards, tables.
- **Lifted** (`sh-2`: rest plus `0 12px 32px -16px rgba(40,44,120,.22)`; dark `0 16px 40px -20px rgba(0,0,0,.7)`): command bar, result card, stock-value panel.
- **Pop** (`sh-pop`: `0 24px 60px -18px rgba(20,24,60,.35)` plus a 1px ring): dialogs and sheets.
- **Button** (`inset 0 1px 0 rgba(255,255,255,.2), 0 4px 10px -4px rgba(0,0,0,.35)`): gradient buttons and the segmented thumb.

### Named Rules
**The Mode Glow Rule.** The signature is a soft radial glow of the active mode colour at the top of the content area (1100×360 ellipse, 20% light / 40% dark), with a faint sky companion at the top right. It switches to sky when Bipar is in Entrada. Keep it ambient: it is fixed, behind content, never on top of data.

**The Lit Edge Rule.** Surfaces separate by a 1px edge and inner top highlight, not by heavy drop shadows or coloured side stripes.

## Shapes

Soft, nested radii that step down as elements nest: panels 22px (command bar, result card, dialogs), cards and tables 18px, the segmented track and scan well 15px with a 12px thumb, controls 10px, tags 7px, keys 6px, pills fully round. The bottom sheet rounds only its top corners (24px) and carries a 38×5px grabber. Status icons are masked SVG shapes (`--ic-ok`, `--ic-er`, `--ic-pend`, `--ic-desf`, `--ic-alerta`) tinted by the current tone, so one icon set serves both themes. Empty result state is a 1.5px dashed outline with no fill.

## Components

### Buttons
Tactile and confident; a gentle vertical gradient with a lit top edge.
- **Shape:** gently rounded (10px).
- **Primary:** indigo gradient (`--btn-a` → `--btn-b`), white 600 text, 10px 16px padding. In the Bipar screen the same button follows the mode colour.
- **Hover / Active / Focus:** brightness 1.08 on hover, scale 0.97 on press (100ms), 2px indigo focus outline with 2px offset.
- **Ghost:** raised surface with a 1px inset `line-strong` ring, ink text; hover goes to the pressed surface.
- **Destructive:** fixed rose gradient (#e11d48 → #be123c) with white text in both themes.
- **Sizes:** mini (6px 12px, 13px) for row actions; full-width (12px) in dialogs and sheets.

### Command Bar (signature)
The Bipar and Inventário scan surface: a 22px panel holding the segmented mode selector, the label row with the scanner status indicator, the scan well (ground colour, 1px strong-line ring) with a 26px input, the Enter key hint and a 48px camera button, then quantity and order fields. On focus the well's ring becomes 1.5px mode colour plus a 5px soft mode halo. The order field has an inline "Limpar" button that appears only when text is present.

### Segmented Control
Entrada | Saída on a raised 15px track; a 12px gradient thumb in the mode colour slides between halves (200ms, ease-out `cubic-bezier(.23,1,.32,1)`). Active label takes the mode's on-colour (white, or dark ink on sky in dark mode). The ranking period selector is the quiet sibling: raised track, active segment is a plain surface tile.

### Result Card
The answer to every scan: product name (title), info line, optional low-stock tag, and on the right the balance (display) with its label and delta ("38 → 37"). A radial wash of the status tone in the top-right corner. States: empty (dashed, no fill), ok (mint tone), pending/offline (amber), undone (muted), kit (component list), error (full fixed-rose fill, white text, white button). Each scan triggers only the 140ms flash (3px rise + fade-in); no other animation.

### Cards / Containers
- **Corner Style:** 18px (cards, tables, list cards); 22px for the lifted panels.
- **Background:** surface with 1px line edge and inner top highlight.
- **Shadow Strategy:** rest (`sh-1`); lifted only for command bar, result card and stock-value panel.
- **Internal Padding:** 20px; list cards 13px 16px.
- Low/zero list cards tint their edge 38% toward amber/rose; nothing else changes colour.

### Inputs / Fields
- **Style:** surface fill, 1px strong-line stroke, 10px radius, 10px 12px padding; labels 12.5px muted above.
- **Focus:** border turns indigo with a 4px soft indigo halo (120ms).
- **Error:** shown in feedback strips below (`fb.er`: rose 12% tint, rose text, masked icon), not by recolouring the field.

### Navigation
- **Desktop:** sidebar items 14px/500 muted, 9px radius; hover shows raised surface; active item gets raised surface, a 1px ring with lit top edge, and an indigo icon.
- **Phone:** frosted bottom tab bar, icon over 11px label, min 48px tall; active item thickens its icon stroke instead of filling a background. Bottom sheet "Mais" lists the remaining destinations at 16px.

### Status Pill and Indicators
The Online pill and scanner indicator are a small dot with a 3px soft halo: mint when online/active, amber when offline/inactive.

### Dialogs and Sheet
22px dialogs on surface with `sh-pop` and a 4px blurred dark backdrop; enter in 220ms (10px rise, 0.98 scale, fade). The phone bottom sheet slides up in 280ms on `cubic-bezier(.32,.72,0,1)`. All motion is disabled under `prefers-reduced-motion`.

## Do's and Don'ts

### Do:
- **Do** colour by mode: indigo for Saída, sky blue for Entrada, on the thumb, the scan ring, the top glow and movement deltas.
- **Do** define every new colour token for both light and dark, and check both themes before shipping.
- **Do** use the darker `--btn-a`/`--btn-b` pair behind white button text so it meets AA in dark mode.
- **Do** keep the error result card and destructive button on the fixed rose gradient (#e11d48 → #be123c) in both themes.
- **Do** make the balance the largest element after a scan, with tabular figures.
- **Do** keep motion to the established durations: 140ms scan flash, 200ms segmented slide (ease-out), 220ms dialogs, 280ms bottom sheet, 100–150ms hover/press.
- **Do** hide the Enter key hint on phones; the phone scans with the camera.
- **Do** separate surfaces with a 1px edge and inner top highlight.

### Don't:
- **Don't** use mint, rose or amber for anything but success, error and low stock (amber also covers offline).
- **Don't** add animation to scan results beyond the 140ms flash; nothing may delay the next scan.
- **Don't** treat one theme as the afterthought of the other.
- **Don't** build grey admin cards with a coloured stripe per card.
- **Don't** put the store's own brand in this tool; its identity stays neutral ("Controle de Estoque").
- **Don't** use uppercase eyebrow labels or kickers above headings.
