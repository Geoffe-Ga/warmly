---
version: alpha
name: Warmly
description: A private, journal-like interface for a relationship journaling PWA, in the look the owner chose in epic #154. By day a pink-tinted paper canvas with deep warm ink, a wine-coral action colour and a plum second colour; when the device asks for a dim screen, the evening theme: deep rose-brown paper with pale ink and a lighter wine. Headings are set in Instrument Serif with a wavy coral underline under the page heading; everything else is Instrument Sans at a large 18px body size, both shipped with the app. Buttons are pressed paper with a solid lip that collapses when pressed; cards and tiles are borderless blush tints with soft corners. Every text and control pairing is held to WCAG 2.2 AA by a unit test, every control is at least 44px tall, and nothing depends on colour or motion alone.

colors:
  coral: "#e35d7a"
  blush: "#fde4e8"
  soft-pink: "#f7a7b5"
  paper: "#fff7f8"
  ink: "#2e2a2b"
  surface: "#ffffff"
  ink-muted: "#5c5356"
  coral-text: "#a8324e"
  coral-strong: "#a8324e"
  on-strong: "#ffffff"
  border-strong: "#a8687a"
  focus: "#a8324e"
  plum: "#6d3b63"
  plum-surface: "#ecdbe8"
  card: "#fef0f2"
  lip-primary: "#681f30"
  lip-danger: "#640e1b"
  scrim: "#2e2a2b"
  danger: "#a1172c"
  danger-surface: "#fde8ea"
  success: "#1f6b45"
  success-surface: "#e6f4ec"
  warning: "#7a5200"
  warning-surface: "#fdf1d8"

colors-evening:
  coral: "#e35d7a"
  blush: "#3d2a31"
  soft-pink: "#8a5565"
  paper: "#221b1e"
  ink: "#f7ebee"
  surface: "#2d2428"
  ink-muted: "#d3c0c6"
  coral-text: "#f08ca2"
  coral-strong: "#f08ca2"
  on-strong: "#221b1e"
  border-strong: "#b78796"
  focus: "#f08ca2"
  plum: "#e3b5da"
  plum-surface: "#49303f"
  card: "#36272d"
  lip-primary: "#955764"
  lip-danger: "#9e5c54"
  scrim: "#0d0a0b"
  danger: "#ff9488"
  danger-surface: "#47232a"
  success: "#86d3a7"
  success-surface: "#1f3529"
  warning: "#e8bd62"
  warning-surface: "#3b3018"

typography:
  heading:
    fontFamily: "Instrument Serif, Iowan Old Style, Palatino Linotype, Georgia, serif"
    fontSize: 2.5rem
    fontWeight: 400
    lineHeight: 1.3
    letterSpacing: 0
  title:
    fontFamily: "Instrument Serif, Iowan Old Style, Palatino Linotype, Georgia, serif"
    fontSize: 1.625rem
    fontWeight: 400
    lineHeight: 1.25
    letterSpacing: 0
  subtitle:
    fontFamily: "Instrument Serif, Iowan Old Style, Palatino Linotype, Georgia, serif"
    fontSize: 1.375rem
    fontWeight: 400
    lineHeight: 1.25
    letterSpacing: 0
  body:
    fontFamily: "Instrument Sans, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: 1.125rem
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: 0
  label:
    fontFamily: "Instrument Sans, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: 1.125rem
    fontWeight: 600
    lineHeight: 1.6
    letterSpacing: 0
  small:
    fontFamily: "Instrument Sans, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: 1rem
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: 0
  small-strong:
    fontFamily: "Instrument Sans, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: 1rem
    fontWeight: 600
    lineHeight: 1.6
    letterSpacing: 0
  recovery-key:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: 1.375rem
    fontWeight: 700
    lineHeight: 1.6
    letterSpacing: 0.05em

rounded:
  sm: 0.25rem
  md: 0.75rem
  lg: 1.125rem

spacing:
  xs: 0.25rem
  sm: 0.5rem
  md: 1rem
  lg: 1.5rem
  xl: 2rem

components:
  page-heading:
    backgroundColor: transparent
    textColor: "{colors.ink}"
    typography: "{typography.heading}"
    textDecoration: "underline wavy {colors.coral} 2px"
    underlineOffset: 0.22em
  date-label:
    backgroundColor: transparent
    textColor: "{colors.plum}"
    typography: "{typography.small}"
  app-header:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.coral-text}"
    typography: "{typography.body}"
  nav-link:
    backgroundColor: transparent
    textColor: "{colors.coral-text}"
    typography: "{typography.body}"
    height: 2.75rem
  nav-link-current:
    backgroundColor: transparent
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    height: 2.75rem
  button-primary:
    backgroundColor: "{colors.coral-strong}"
    textColor: "{colors.on-strong}"
    borderColor: "{colors.coral-strong}"
    lip: "3px solid {colors.lip-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: 0.5rem 1.5rem
    height: 2.75rem
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    borderColor: "{colors.border-strong}"
    lip: "3px solid {colors.border-strong}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: 0.5rem 1.5rem
    height: 2.75rem
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-strong}"
    borderColor: "{colors.danger}"
    lip: "3px solid {colors.lip-danger}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: 0.5rem 1.5rem
    height: 2.75rem
  button-pressed:
    lip: none
    offset: 3px down
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: 0.5rem 1.5rem
    height: 2.75rem
  button-disabled:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink-muted}"
    borderColor: "{colors.border-strong}"
    border: 2px dashed
    lip: none
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: 0.5rem 1.5rem
    height: 2.75rem
  text-input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    borderColor: "{colors.border-strong}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: 0.5rem 1rem
    height: 2.75rem
  text-input-invalid:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    borderColor: "{colors.danger}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: 0.5rem 1rem
    height: 2.75rem
  text-area:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    borderColor: "{colors.border-strong}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: 0.5rem 1rem
    height: 8rem
  choice:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    borderColor: "{colors.border-strong}"
    lip: "3px solid {colors.border-strong}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: 0.25rem 1rem
    height: 2.75rem
  choice-selected:
    backgroundColor: "{colors.blush}"
    textColor: "{colors.ink}"
    borderColor: "{colors.border-strong}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: 0.25rem 1rem
    height: 2.75rem
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    border: none
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: 1.5rem
  action-link:
    backgroundColor: "{colors.blush}"
    textColor: "{colors.ink}"
    border: none
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: 1rem
    height: 2.75rem
  banner-info:
    backgroundColor: "{colors.blush}"
    textColor: "{colors.ink}"
    borderColor: "{colors.border-strong}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: 1rem
  banner-success:
    backgroundColor: "{colors.success-surface}"
    textColor: "{colors.ink}"
    borderColor: "{colors.success}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: 1rem
  banner-warning:
    backgroundColor: "{colors.warning-surface}"
    textColor: "{colors.ink}"
    borderColor: "{colors.warning}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: 1rem
  banner-error:
    backgroundColor: "{colors.danger-surface}"
    textColor: "{colors.ink}"
    borderColor: "{colors.danger}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: 1rem
  recovery-key:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    borderColor: "{colors.border-strong}"
    border: 2px dashed
    typography: "{typography.recovery-key}"
    rounded: "{rounded.md}"
    padding: 1rem
  dialog:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    borderColor: "{colors.border-strong}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: 1.5rem
    width: 28rem
---

<!--
The front matter above mirrors the :root block of src/styles.css, which is the
source of truth. tests/frontend/ui/design-md.test.ts fails if a colour, space,
radius or type size here differs from the stylesheet, or if a {token} reference
below names something that is not defined. Change the stylesheet and this file
together. Format: https://github.com/VoltAgent/awesome-design-md
-->

## Overview

Warmly is a private journal for reflecting on one's own relationship, so the interface is built to feel like **good stationery that has been handled**: a pink-tinted paper page (`{colors.paper}` — #fff7f8), deep warm ink (`{colors.ink}` — #2e2a2b), a wine-coral action colour (`{colors.coral-strong}` — #a8324e) and a plum second colour (`{colors.plum}` — #6d3b63). Headings are set in a high-contrast serif with a hand-drawn feel; the rest is a quiet sans. It is calm and single-column, and it **follows the device's light or dark setting** (PRD UI-001 as amended, ADR-0022): the day theme described here, and an evening theme with the same tokens in darker values (see [Evening](#evening)). People write difficult things here; nothing on the page should compete with their words.

The PRD names five brand colours as *references, not guaranteed-accessible text colours*. The brand coral (`{colors.coral}` — #e35d7a) reaches only 3.26:1 on paper, so it never carries text: it draws the wavy underline under a page heading, which is decoration. The system derives darker working variants from it and holds every pairing in use to WCAG 2.2 AA with a unit test (`src/ui/contrast.ts`).

Depth comes from **tint and a pressed-paper edge**, never from soft shadows. Cards and tiles are borderless blush tints with soft corners; controls keep a 2px border with at least 3:1 contrast; buttons stand on a 3px solid lip that collapses when pressed. Every interactive element is at least 44px tall, shows a 3px focus ring, and says in words what colour also signals.

**Key Characteristics:**
- Pink-tinted paper canvas (`{colors.paper}` — #fff7f8) with warm ink text (`{colors.ink}` — #2e2a2b) at 13.43:1.
- One action colour: wine-coral (`{colors.coral-strong}` — #a8324e) for the primary button, links and the focus ring. A second colour, plum (`{colors.plum}`), for small labels such as a date.
- Brand coral (`{colors.coral}`) and soft pink (`{colors.soft-pink}`) are decoration only: the heading underline, the app icon, the browser theme colour, the line above a danger zone.
- Instrument Serif for headings and Instrument Sans for everything else, at a large 18px body (`{typography.body}`). Both ship with the app; nothing is fetched from another host.
- A single 40rem (640px) reading column at every screen width; no breakpoints.
- Borderless tinted cards (`{rounded.lg}`), 2px-bordered controls (`{rounded.md}`), and a solid 3px lip under buttons; no soft shadows and no gradients.
- 44px minimum touch target on every control; a visible 3px focus ring on every control. A heading the app focuses for screen readers draws no ring.
- Status is always stated in words; private content never appears in a banner or on a locked screen (PRD UI-008).

## Direction

The owner chose this look on 2026-12-06 from a page of live samples (epic #154). These ten picks are the adopted direction; this document and `src/styles.css` describe them as built. A pick that is not built yet is described here so that nothing is designed against it, and names the issue that builds it.

| # | Element | Pick | What it is | Status |
|---|---|---|---|---|
| 1 | Typeface | High contrast | Headings in Instrument Serif 400, about 1.2× the size a sans would need; body and controls in Instrument Sans 400 and 600. Latin-subset woff2 files shipped with the app. | Built (#155) |
| 2 | Page headings | Large with a wavy underline | The `h1` at 2.5rem in `{colors.ink}`, underlined wavy in `{colors.coral}`, 2px, offset 0.22em. | Built (#155) |
| 3 | Icons | Hand-drawn | Line icons roughened by one fixed SVG filter (turbulence 0.9, displacement 1.8) with a pale `{colors.plum-surface}` wash. Static, decorative beside visible words. | Built (#156) |
| 4 | Pictures | Letters | A line-drawn envelope with a wine heart seal, a ruled note behind it and a dotted flight path. | Built (#157) |
| 5 | Home screen | Three squares | Home's three actions as three equal square tiles in one row (`minmax(0, 1fr)`), icon above the label, centred. | Built (#158) |
| 6 | Buttons and choices | Pressed paper | A 3px solid lip under each button and choice (primary: `{colors.lip-primary}`; secondary and choices: `{colors.border-strong}`) that collapses on press. | Built (#155) |
| 7 | Cards and depth | Tinted | Cards and tiles borderless on a blush fill (cards `{colors.card}`, blush 55% on surface), corners `{rounded.lg}` (6px rounder than a control). | Built (#155) |
| 8 | Second colour | Plum | `{colors.plum}` for small labels and icons, `{colors.plum-surface}` for washes. | Built (#155) |
| 9 | Motion | Tender | Screens rise over 700ms with a 110ms stagger; picture strokes draw in over 1.8s; the logo heart beats twice after saving. All of it off under `prefers-reduced-motion`. | Built (#159) |
| 10 | Evening | Evening theme | A darker palette that follows the device's `prefers-color-scheme`: paper #221b1e, ink #f7ebee, wine #f08ca2. No switch in the app and nothing stored. | Built (#160) |

All ten are built. What no pick changed: Home shows exactly three primary actions (PRD UX-001), Lock stays one press away (PRD §4.3), every pair meets WCAG 2.2 AA, every control is 44px, nothing is fetched from another host, and colour comes only from tokens.

## Colors

### Brand & Accent
- **Coral** (`{colors.coral}` — #e35d7a): The PRD brand reference. Decoration only: the wavy underline under a page heading, the app icon heart, the browser theme colour. Fails 4.5:1 on paper, so never text or a control.
- **Coral Strong** (`{colors.coral-strong}` — #a8324e): The working action colour. Primary button background and border.
- **Coral Text** (`{colors.coral-text}` — #a8324e): Links. Same value as Coral Strong, named separately so text and fills can diverge later. 6.16:1 on paper, 5.40:1 on blush, 5.87:1 on a card.
- **Soft Pink** (`{colors.soft-pink}` — #f7a7b5): The line above a danger zone. At 1.88:1 on white it is decorative and must never be the only boundary of a control.
- **Focus** (`{colors.focus}` — #a8324e): The focus ring on every control.

### Plum
- **Plum** (`{colors.plum}` — #6d3b63): The second colour. Small labels that sit beside content: the "Last changed" date of a version, the labels of a detail list (a device's "Added"), the kind of a card's part ("Need"). The icons are drawn in it. 8.11:1 on paper, 7.10:1 on blush, 7.72:1 on a card.
- **Plum Surface** (`{colors.plum-surface}` — #ecdbe8): A pale wash: the fill inside the closed shapes of an icon. Plum on it is 6.46:1.

### Surface
- **Paper** (`{colors.paper}` — #fff7f8): The page floor. Warm and faintly pink, deliberately not pure white.
- **Surface** (`{colors.surface}` — #ffffff): Inputs, secondary buttons, choices, the menu panel and dialogs. White lifts what can be written in or pressed off the page.
- **Blush** (`{colors.blush}` — #fde4e8): Action tiles, the neutral banner and the notices under the header. Also the app icon background.
- **Card** (`{colors.card}` — #fef0f2): A card's fill: blush at 55% on surface, written out as a token so its contrast can be checked (a test proves it is that mix).

### Hairlines & Borders
- **Border Strong** (`{colors.border-strong}` — #a8687a): The 2px border on inputs, secondary buttons, choices, dialogs and the recovery key, and the lip under a secondary button or a choice. 4.04:1 on paper, 4.26:1 on white and 3.85:1 on a card, above the 3:1 required for control boundaries.
- **Lip Primary** (`{colors.lip-primary}` — #681f30) and **Lip Danger** (`{colors.lip-danger}` — #640e1b): The lip under a primary and a danger button: each button's own fill mixed 38% of the way toward black. A test proves each is that mix.

### Text
- **Ink** (`{colors.ink}` — #2e2a2b): All body text and every heading. 13.43:1 on paper, 11.77:1 on blush, 12.79:1 on a card.
- **Ink Muted** (`{colors.ink-muted}` — #5c5356): Lead sentences, field hints, disabled button labels. 7.04:1 on paper.
- **On Strong** (`{colors.on-strong}` — #ffffff): Text on the primary (6.50:1) and danger (7.85:1) buttons.

### Semantic
- **Danger** (`{colors.danger}` — #a1172c) on **Danger Surface** (`{colors.danger-surface}` — #fde8ea): Destructive buttons, field errors, invalid input borders, the error banner edge.
- **Success** (`{colors.success}` — #1f6b45) on **Success Surface** (`{colors.success-surface}` — #e6f4ec): The success banner edge and background.
- **Warning** (`{colors.warning}` — #7a5200) on **Warning Surface** (`{colors.warning-surface}` — #fdf1d8): The warning banner edge and background.

Banner body text is always `{colors.ink}`; the semantic colour appears only on the leading edge, where it needs 3:1 rather than 4.5:1.

### Scrim
The dialog backdrop is `{colors.scrim}` (#2e2a2b, the ink's value) at 55% opacity, mixed in CSS from the token. It has a token of its own because the evening theme needs a different one: light ink over a dark page would brighten it, so the evening scrim is a near-black (#0d0a0b) that dims the page.

### Evening
When the device asks for a dark colour scheme, the same tokens take the values under `colors-evening:` in the front matter. They are set in one place, the `:root` block inside `@media screen and (prefers-color-scheme: dark)` in `src/styles.css`, which follows the day block. The app has no switch and stores no choice: the device decides (PRD UI-001 as amended; ADR-0022). Every rule and component is written once, against token names, and is the same in both themes.

The owner picked three values: paper #221b1e, ink #f7ebee and wine #f08ca2. The rest were chosen to sit with them and to pass the same checks as the day theme; none of the three picks needed changing.

| Token | Evening | What changes from day |
|---|---|---|
| `paper` | #221b1e | Deep rose-brown, not black. |
| `surface` | #2d2428 | A little lighter than paper: fields, secondary buttons, the menu and dialogs. |
| `blush`, `card` | #3d2a31, #36272d | Tiles, notices and cards are a slightly lighter, pinker tint than the page. The card is still blush 55% on surface. |
| `ink`, `ink-muted` | #f7ebee, #d3c0c6 | 14.53:1 and 9.75:1 on paper. |
| `coral-text`, `coral-strong`, `focus` | #f08ca2 | Wine is light here: 7.22:1 on paper, 5.70:1 on blush, 6.05:1 on a card. |
| `on-strong` | #221b1e | A button is light wine, so its words are paper-dark, not white: 7.22:1 on primary, 7.92:1 on danger. |
| `lip-primary`, `lip-danger` | #955764, #9e5c54 | Still each fill mixed 38% toward black. |
| `border-strong` | #b78796 | 5.56:1 on paper, 4.96:1 on surface, 4.66:1 on a card, 4.40:1 on blush. |
| `plum`, `plum-surface` | #e3b5da, #49303f | 9.56:1 on paper; 6.69:1 on its own wash. |
| `danger`, `success`, `warning` | #ff9488, #86d3a7, #e8bd62 | Light edges and text on dark washes (#47232a, #1f3529, #3b3018). |
| `coral` | #e35d7a | Unchanged. Still decoration only: the wavy underline. |
| `soft-pink` | #8a5565 | A dimmer line above a danger zone and in the picture's ruled note. |

A unit test checks every pair in `src/ui/contrast.ts` in both themes, and the accessibility sweep runs axe on every screen in both. The pictures, icons and wavy underline take their colours from tokens, so they change with the theme. Printing uses the day values and is black on white (the evening block is for screens only). The browser's bar takes the evening paper colour through a second `theme-color` meta tag; the installed app's manifest has one theme colour, the brand coral.

## Typography

### Font Family
Two faces, both under the SIL Open Font License and both **shipped with the app** (`src/fonts/`, with the licence text beside them). Vite fingerprints the files, the service worker caches them with the app shell, and the Content Security Policy keeps `font-src 'self'`: no font request ever leaves for another host, and the app looks the same offline.

- **Instrument Serif** 400, upright only, for headings (`h1` to `h3`). A high-contrast display serif with a hand-made warmth. It has one weight; headings never ask for bold, so the browser never fakes one. Fallbacks: `"Iowan Old Style", "Palatino Linotype", Georgia, serif`.
- **Instrument Sans** 400 and 600 for everything else: running text, labels, buttons, fields. Fallbacks: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`.

Only the Latin subset is shipped (about 55 KB for the three files, not counted in the script and style budget). Words in another script are drawn in the fallback fonts. Each face uses `font-display: swap`: text shows at once in the fallback and changes face when the file has loaded, so nothing is hidden while it loads. The only other face is the platform monospace (`ui-monospace, "SF Mono", Menlo, Consolas, monospace`), reserved for the recovery key.

### Hierarchy

| Token | Size | Weight | Line Height | Letter Spacing | Use |
|---|---|---|---|---|---|
| `{typography.heading}` | 2.5rem (40px) | 400 serif | 1.3 | 0 | The single `h1` of a screen: `{component.page-heading}` |
| `{typography.title}` | 1.625rem (26px) | 400 serif | 1.25 | 0 | `h2`: card headings, dialog titles |
| `{typography.subtitle}` | 1.375rem (22px) | 400 serif | 1.25 | 0 | `h3`: a heading inside a card or panel |
| `{typography.body}` | 1.125rem (18px) | 400 | 1.6 | 0 | Running text, inputs, navigation links |
| `{typography.label}` | 1.125rem (18px) | 600 | 1.6 | 0 | Buttons, field labels, action tiles |
| `{typography.small}` | 1rem (16px) | 400 | 1.6 | 0 | Field hints, `{component.date-label}` |
| `{typography.small-strong}` | 1rem (16px) | 600 | 1.6 | 0 | Field error messages |
| `{typography.recovery-key}` | 1.375rem (22px) | 700 | 1.6 | 0.05em | The recovery key, monospace |

The serif sizes are about 1.2× what a sans heading would be, because a high-contrast serif reads smaller at the same size. A conversation card in presentation mode is set in body type at 2rem, so it can be read across a table.

### Principles
- **Nothing is smaller than 16px.** "Small" text is the browser default size; body text is larger than default.
- **All sizes are in rem** so the interface follows the user's browser text-size setting and tolerates high zoom (PRD §3.6).
- **Two weights of the sans:** 400 for reading, 600 for controls, labels and emphasis. Headings are the serif at 400. (The monospace recovery key alone is 700.)
- **One `h1` per screen**, and it receives focus after in-app navigation so screen-reader users hear that the screen changed. It is not a control, so it draws no focus ring (nor does any heading focused the same way, such as "About this part").
- All text uses `overflow-wrap: anywhere` (set on `body`), so a word too long for its line breaks and cannot force horizontal scrolling, on a narrow phone, at double text size, in any font. The page heading and its wavy underline wrap with it at 320px and at 200% text. Grid columns that hold text are `minmax(0, 1fr)` and text fields may shrink, for the same reason.

## Layout

### Spacing System
- **Base unit:** 0.25rem (4px).
- **Tokens:** `{spacing.xs}` 4px · `{spacing.sm}` 8px · `{spacing.md}` 16px · `{spacing.lg}` 24px · `{spacing.xl}` 32px.
- **Page padding:** `{spacing.xl}` top and bottom, `{spacing.md}` left and right.
- **Stack gap:** `{spacing.md}` between cards, fields and banners in a screen.
- **Card and dialog padding:** `{spacing.lg}`.
- **Label to control:** `{spacing.xs}`.
- **Button row gap:** `{spacing.sm}`; rows wrap rather than shrink.

### Grid & Container
- **One column, always.** Content sits in a centred column of at most 40rem (640px), a comfortable measure for reading and writing.
- There is no multi-column grid, sidebar or card grid. Screens are a vertical stack.
- The header is a wrapping flex row: app name at the start, secondary navigation at the end.

### Whitespace Philosophy
Generous and even. One thing per row, the same gap between every row. A journal page should feel uncluttered, so resist filling the width on a laptop: the column stays narrow and the paper shows on both sides.

## Elevation & Depth

| Level | Treatment | Use |
|---|---|---|
| Flat | `{colors.paper}`, no border | Page, header, headings, running text |
| Tinted surface | `{colors.card}` or `{colors.blush}`, no border, `{rounded.lg}` | Cards, presentation card, action tiles |
| Control | 2px `{colors.border-strong}` border on `{colors.surface}` | Inputs, choices, secondary buttons, segments |
| Pressed paper | A solid 3px lip under the control, in the colour of its edge | Buttons and choices |
| Filled control | Solid `{colors.coral-strong}` or `{colors.danger}` over a darker lip | Primary and danger buttons |
| Overlay | `{colors.surface}` panel with a border, over the 55% scrim | Confirm dialog, the menu panel (no scrim) |

**No soft shadows.** Hierarchy is carried by tint (paper, card, blush, white) and the control border. The one offset is the button's lip: a hard-edged 3px band drawn under the button (`box-shadow` with no blur), so it is outside the button's box and does not change its size. Pressing a button removes the lip and moves the button down by 3px, as if the paper were pressed flat. A disabled button has no lip and does not move. The only layered element is the confirm dialog, separated from the page by the scrim.

A card has no border, so it is a group of content, never a control: anything inside it that can be pressed or typed in keeps its own 2px border at 3:1 against `{colors.card}` (`src/ui/contrast.ts`).

### Decorative Depth
No gradients, textures or blurs. Three decorations are part of the look: the wavy coral underline under a page heading, the lip under a button, and the hand-drawn icons with their fixed roughening filter and pale wash (see Icons).

## Shapes

### Border Radius Scale

| Token | Value | Use |
|---|---|---|
| `{rounded.sm}` | 0.25rem (4px) | Banners, the focus ring |
| `{rounded.md}` | 0.75rem (12px) | Buttons, inputs, choices, dialogs, the menu panel, the recovery key |
| `{rounded.lg}` | 1.125rem (18px) | Cards, the presentation card, action tiles: 6px rounder than a control |

There are no pills and no circles. Control borders are 2px everywhere; the banner's leading edge is 0.5rem (8px); the button lip is 3px.

### Photography & Illustrations
No photography, stock imagery, avatars, mascots or emoji-as-decoration. The one picture is **Letters** (`Illustration`, `src/ui/illustrations/`): an envelope in `{colors.surface}` with a 2px `{colors.ink}` outline and its flap as a V, sealed with a `{colors.coral-strong}` circle holding a small white heart; a ruled note tucked behind it, tilted 8°, in `{colors.surface}` with a `{colors.border-strong}` edge and three `{colors.soft-pink}` rules; and a dotted `{colors.plum}` path ending in a small heart. It is inline SVG coloured by the stylesheet, so nothing is fetched and `img-src` is unchanged.

- It sits in a full-width band on `{colors.blush}` with `{rounded.lg}` corners: 170px tall where it opens a screen (`lead`), 120px among other content (`column`). The drawing is fitted whole and centred into the band at any width, never cropped, so it cannot cause sideways scrolling.
- Where it is: above the heading on Home and on the sign-in screen, and above the words of an empty list of entries.
- It is decoration: hidden from assistive technology (`aria-hidden="true"`), with no words in it, and the screen says everything without it. Nothing in it shows or suggests another person.
- Its outlines draw in when it appears, and it is otherwise still (see Motion). Each line that draws in is a path of its own (`illustration__draws`).
- In forced colours it is drawn in the system's text colour on the system's background.
- Nothing else may be added: no second picture without a new decision.

## Components

### Headings

**`page-heading`** — The single `h1` of a screen: `{typography.heading}` in `{colors.ink}`, underlined with a 2px wavy line in `{colors.coral}`, 0.22em below the baseline. The underline follows the words onto every line when the heading wraps; it is decoration, and the heading needs nothing but its words. `h2` and `h3` are the same serif at `{typography.title}` and `{typography.subtitle}`, with no underline.

**`date-label`** — A small label that sits beside content rather than being it, in `{colors.plum}` and `{typography.small}`: the "Last changed" line of a version, a detail list's labels, the kind written above a card's part. It is never the only place something is said.

### Top Navigation

**`app-header`** — One row on `{colors.paper}` with no border or background of its own, shown above every screen. Unlocked, it holds, in order: the app name ("Warmly", weight 600) linking home, where sync stands (`sync-status`), then a `{component.button-secondary}` "Lock" and the `menu` button side by side at the far end. On a screen narrower than 30rem the sync line drops to a row of its own under the bar. Locked, it is the app name and "Sign out". Lock is never inside the menu: it is always one press away.

**`menu`** — A `{component.button-secondary}` "Menu" with `aria-expanded`, and while open a panel under the bar: `{colors.surface}`, the standard border and `{rounded.md}`, `{spacing.md}` of padding, as wide as its contents and never wider than the bar. The panel holds the secondary navigation as a list of `nav-link`s (Collections, Settings, Manage Devices, What Warmly is and is not, Privacy and its limits), then a row with "Sync now" and "Sign out". It is in the page only while open. It closes on Escape (focus returns to the button), on a press outside it, when keyboard focus moves on out of it, and when one of its links is followed. Nothing in it moves or animates.

**`nav-link`** — Underlined text link in `{colors.coral-text}`, at least 44px tall. **`nav-link-current`** — the current page (`aria-current="page"`) switches to `{colors.ink}`, weight 600 and a thicker underline, so the state is not carried by colour alone.

### Buttons

All buttons share one shape: at least 44 × 44px, padding `{spacing.sm}` × `{spacing.lg}`, 2px border, `{rounded.md}`, `{typography.label}`, standing on a solid 3px lip (pressed paper). A row of buttons leaves room for the lip under each line when it wraps.

**`button-primary`** — The one main action of a screen. `{colors.coral-strong}` fill, `{colors.on-strong}` text, `{colors.lip-primary}` lip.

**`button-secondary`** — The default. `{colors.surface}` fill, `{colors.ink}` text, `{colors.border-strong}` border and lip.

**`button-danger`** — Destructive actions only (delete, revoke). `{colors.danger}` fill, `{colors.on-strong}` text, `{colors.lip-danger}` lip. Always confirmed with `{component.dialog}`.

**`button-pressed`** — While a button is pressed (`:active`) its lip is gone and it sits 3px lower, where the lip was. Nothing animates: the change is immediate, and it says nothing a person needs to know.

**`button-disabled`** — `{colors.paper}` fill, `{colors.ink-muted}` text, a **dashed** border and no lip; pressing it does not move it. It uses `aria-disabled`, not `disabled`, so it stays focusable and is announced as unavailable. The dashed border signals the state without relying on a faded colour.

**`button-link`** — A link that is a screen's main action wears the button's look: `{component.button-primary}` for the one thing most people came to do ("Write a new entry", "Ask a question", "Carry on with your draft"), `{component.button-secondary}` for the next ("Write about a conversation you had", "Edit this entry"). It is still an `<a>`, with no underline: it goes somewhere. Home's three tiles are not buttons and do not change.

**`back-link`** — The way back from a screen to the one it belongs under ("Back to your journal"), a `nav-link` on a line of its own above the page heading, so it is on screen however long the page is. A screen has at most one, and it is not repeated at the bottom.

**`danger-zone`** — Where a delete button sits: a section at the end of its screen or card, set off by `{spacing.lg}` above and a `{colors.soft-pink}` line, under the short heading "Delete" in body size. It holds the `{component.button-danger}` alone, never in the row with Save. The button still opens the confirmation dialog.

### Cards & Containers

**`card`** — A `<section>` tinted `{colors.card}` with no border, `{rounded.lg}` corners and `{spacing.lg}` padding. An optional `h2` in `{typography.title}` makes it a labelled group. Fields, buttons and choices inside it keep their own border, at 3:1 or more against the tint.

**`action-link`** — The large tiles on the home screen, the journal's list and a collection's cards. A full-width link on `{colors.blush}` with no border, `{rounded.lg}` corners, `{typography.label}` text in `{colors.ink}`, and no underline: the whole tile is the target, and its words name it. On Home they are squares (`action-square`, below). A tile may carry a second line in `{typography.small}` and `{colors.ink-muted}`, such as the piece of an entry that matched a search.

**`action-square`** — Home's three primary actions: three equal tiles in one row (`repeat(3, minmax(0, 1fr))`, `{spacing.sm}` apart), each a `{component.action-link}` with a 32px icon above its label, both centred, in `{typography.small-strong}`. A tile is at least as tall as it is wide and grows if its words need the room; the other two grow with it. "Conversation" may break after "Conver" with a hyphen where a tile is too narrow for it; the link's name is always the plain label (the words that are seen are hidden from assistive technology and a hidden plain copy names the link, so find-in-page may count that label twice). Narrower than 320px of default-size text (a narrow phone at 200% text), the tiles become full-width rows again, icon beside label, with no break inside a word. Nothing else goes on Home.

**`section-links`** — Links to the sections of the page they are on, at the top of Settings (`SectionLinks`). A `nav` named "On this page": that label in `{typography.small-strong}` and `{colors.plum}`, then the links in a wrapping row, `{spacing.lg}` apart, each an ordinary link at least 44px tall. A link moves keyboard focus and the view to its section's heading, which takes focus without drawing a ring, as the page heading does. The section's name goes in the address after `#`, so it is a fixed name from the source and never anything the person wrote. A section that is not on the page has no link.

**`detail-list`** — Short label and value pairs inside a card, such as a device's "Added" date. A two-column `<dl>`: labels in `{colors.plum}` (`{component.date-label}`), values in `{colors.ink}`, with `{spacing.xs}` between rows. The label column is as wide as its longest label, up to half the card, and both columns wrap, so the list never scrolls sideways at large text.

### Inputs & Forms

**`text-input`** — Full width, at least 44px tall, `{colors.surface}` fill, 2px `{colors.border-strong}` border, `{rounded.md}`. Every field has a visible label in `{typography.label}` above it; placeholders are never used as labels. An optional hint in `{typography.small}` and `{colors.ink-muted}` sits between label and control.

**`text-input-invalid`** — The border turns `{colors.danger}` and an error message in `{typography.small-strong}` appears below, linked with `aria-describedby`. The message says what to do next.

**`text-area`** — The journal writing surface. Same styling as `{component.text-input}`, at least 8rem tall, vertically resizable.

**`choice`** — One option in a group where any number, or none, may be picked: a native checkbox and its word inside a 44px-tall outlined pill standing on a `{colors.border-strong}` lip that collapses when pressed, like a button, wrapped in a `fieldset` whose `legend` asks the question. Used for the feelings check-in.

**`choice-selected`** — A ticked option: `{colors.blush}` fill. The tick itself still shows, so the state never depends on colour alone.

**`save-status`** — One line of `{typography.small}` in `{colors.ink-muted}` under a form that saves by itself: "Saving…" while it works, then "Saved on this device". Only the settled message is in the live region, so a screen reader hears it once, not after every pause.

**`offline-notice`** — One line under the header while the device is offline, in `{typography.small}` on `{colors.blush}` with a `{colors.border-strong}` bar: "Offline: your writing is saved on this device." It never shows private text, and it is gone while online.

**`versions`** — Two `{component.card}`s side by side, stacking on a narrow screen, each one whole version of an entry: a "Last changed" `{component.date-label}`, then each question in bold with its answer under it, line breaks kept. Used where the person chooses between two versions. The two are told apart by their headings ("On this device", "On your other device"), never by colour.

**`ai-disclosure`** — A `{component.dialog}` shown every time before anything is sent to an AI provider. Title "Send this to {provider}?"; body says what is sent ("14 journal entries and your question"), that it goes as readable text to a separate company under its own terms, and that using your own key does not mean nothing is kept; a large request also says so and that it costs more. "Don't send" comes first and has focus when the dialog opens, so sending always takes a second, deliberate step; "Send to {provider}" names the provider on the button itself.

**`ai-request`** — What a screen shows about an AI request besides its answer. While waiting: one line, "Waiting for {provider} to answer.", with a `{component.button-secondary}` "Cancel" beside it; cancelling shows nothing further. After a failure: a `{component.banner-error}` labelled "No answer" that says what happened and what to do next in plain sentences naming the provider, then on its own line that nothing written or chosen was lost and that Warmly does not try again by itself, then a `{component.button-secondary}` "Try again". Try again opens `ai-disclosure` again; nothing is sent until the person agrees there. No spinner, countdown or progress bar.

**`cited-answer`** — A Reflect answer inside a `{component.card}`: ordinary paragraphs in `{typography.body}`, never a table. Where the answer rests on the journal a bold bracketed number follows the sentence ("[1]"); it is a link to the person's own entry and its accessible name says which source and which day. Under the prose, a small heading "From your journal" and a numbered list: a link "Your entry from {day}", then the exact words that entry holds, in quotation marks. If the entry has changed since, the words are not shown and the line says so; if it is gone, the line says so and there is no link. Answer text is always shown as text: nothing in it becomes a link, an image or markup. Every answer ends with one `{typography.small}` line in `{colors.ink-muted}` saying that it is an AI's reading, that the quoted words are the person's own, and that anything about feelings is a possibility to check.

**`cited-passage`** — The words a citation pointed to, marked in the entry they come from when the person follows the citation: `{colors.blush}` behind the words with a `{colors.coral-strong}` underline, so the mark does not depend on colour alone. A line above the answers says the words are marked (or that the entry has changed, in which case nothing is marked), and hidden text at the start and end of the mark tells a screen reader where the cited words begin and end. Opening the entry any other way marks nothing.

**`unsupported-notice`** — A strip of the same shape as `offline-notice`, shown on every screen when the browser cannot encrypt or cannot store what is written: fixed words saying Warmly may not work here and which browsers to use, with a link to the help page. A browser that can do both but cannot make the signature that adds a device gets its own fixed words instead: Warmly cannot be set up here. It is an alert, so it is read out when it appears. It never names the browser and never shows private text.

**`update-notice`** — One line under the header when a new version of the app has been downloaded, styled like `offline-notice`, with a `{component.button-secondary}` "Update now" beside it: "A new version of Warmly is ready." It never appears on its own schedule and never reloads the page by itself; pressing the button saves unsaved writing first. A strip of the same shape (`removed-notice`), with an "OK" button, tells the person when reflections were removed because a journal entry they were built from was changed or deleted: a count and fixed words, never which reflection or what it said. Before that happens, the edit screen and the delete confirmation carry a `{typography.small}` line saying how many reflections will be removed and why.

**`card-reading`** — A conversation card's words as they are meant to be said: `{typography.title}` size in `{colors.ink}`, inside a `{component.card}`. Under it, one **`hint`** line in `{colors.ink-muted}` says whose the card is: "Written by you.", or for a card AI drafted, that AI drafted it from entries the person picked, that it can be wrong, and when it is removed.

**`segment`** — One part of an AI-drafted card in learning mode: a full-width button in `{colors.surface}` with a `{colors.border-strong}` border, at least 44px tall. Its kind ("Need", "Request") is written above its words as a `{component.date-label}` (`{typography.small}`, `{colors.plum}`), so the kind is never told by colour alone. When its detail is open the button turns `{colors.blush}` and says so to assistive technology (`aria-expanded`). Parts are listed one under another with `{spacing.md}` between them.

**`segment-detail`** — The panel under an open `segment`, on `{colors.paper}` with a thick `{colors.border-strong}` bar on its leading edge. A heading "About this part" takes focus when it opens. Under "Where it comes from": the person's own words in quotation marks with a link to the entry and the question they were written under, or one plain sentence saying the part is inferred, is a suggested addition, or that its words can no longer be shown. Under "Why this wording may help": the explanation, then a `hint` saying what an I-statement is and is not. Then a `{component.button-secondary}` "Generate more options" and a `{component.button-secondary}` "Close", with a `hint` saying that nothing is sent unless the person agrees. Pressing the first opens `ai-disclosure`; while it waits and if it fails, `ai-request` shows under the buttons. What comes back is a small section "Other ways to say this part": a `hint` saying these are AI suggestions that nothing has checked, then each wording in `card-reading` type with its own `{component.button-secondary}` "Use this wording", and a "Dismiss these suggestions" button. Picking one replaces the part's words and removes the list. Escape closes it, and focus goes back to the part.

**`card-edit`** — The form under a card, in a `{component.card}` headed "Change this card". A card with one part has one `{component.text-input}` "What do you want to say?". A card with several parts has one `{component.text-input}` for each, labelled "Part 1: Appreciation" and so on, under a `hint` saying that nothing checks the words and that emptying a box removes that part; a `{component.button-secondary}` "Rewrite as one text" swaps them for the single field, and "Change the parts one by one" swaps back. For a card AI drafted, a `hint` above says that saving any change makes the card the person's own. Then the kind of card, a `{component.button-primary}` "Save changes" and a `{component.button-danger}` "Delete this card". Nothing in the form marks, corrects or scores what is typed.

**`status-list`** — The summary at the top of Settings, in a `{component.card}` headed "Privacy and status": seven labels in bold, each with a sentence or two under it in `{typography.body}`, `{spacing.md}` apart. Encryption, Connection, Sync, AI provider, Recovery key, Devices, Deleting. No icons and no colour coding: each line says in words where things stand. It never shows anything the person wrote.

**`card-row`** — One card in a collection's list: a `{component.action-link}` showing the card's words and its kind (followed by "Drafted by AI" for a card AI drafted and the person has not changed), and under it two `{component.button-secondary}`s, "Move up" and "Move down". The one that leads nowhere is `{component.button-disabled}`. After a move, a `hint` line says where the card went ("Moved to position 2 of 3."), which is also read out. A row can be dragged onto another row to take its place; the buttons do the same from the keyboard and on touch screens.

**`present-card`** — Presentation mode: one card at a time on a borderless `{colors.card}` panel with `{rounded.lg}` corners and generous padding, text in the body face at 2rem so it can be read from across a table. Below it a `hint` ("Card 1 of 3") and two `{component.button-secondary}`s, "Previous card" and "Next card"; the one that leads nowhere is `{component.button-disabled}`. The two buttons share the row's width and are taller than usual, so either can be pressed with a thumb; the left and right arrow keys do the same, and a `hint` says so. Nothing else is on the panel: no source notes, no timers, no marks for cards already shown.

**`print-sheet`** — What the print screen will print: the collection's name as a heading and its cards as a numbered list at `{typography.title}` size, then a note that paper is not protected by the app, and a `{component.button-primary}` "Print". On paper only the sheet is printed, in black on white whatever the screen colours are: the header, status lines, page heading, note and buttons are left out, and a card is not split across pages where that can be avoided. Card text only.

**`sync-status`** — In the top bar while unlocked: one line in `{typography.small}` and `{colors.ink-muted}` ("All changes saved", "3 changes waiting to sync", "Couldn't sync. Your writing is saved on this device.", "Update Warmly to keep syncing. Your writing is saved on this device.", "Needs your attention"), with a link to the review when something needs the person. It is a state and a count, never private text. The button that runs a sync now is in the `menu`.

### Status Banners

**`banner-info`**, **`banner-success`**, **`banner-warning`**, **`banner-error`** — A tinted block with an 8px coloured leading edge and `{rounded.sm}` corners. Each starts with a bold word label ("Offline:", "Saved:") so the meaning never depends on colour. Errors use `role="alert"`; the others use `role="status"`. Banners carry status wording only, never journal or card text, because they can appear on a locked screen and are read aloud.

### Recovery Key

**`recovery-key`** — The one-time recovery key. A dashed `{colors.border-strong}` box on `{colors.paper}`, set in `{typography.recovery-key}` with wide letter spacing so it is easy to copy by hand. One tap selects the whole key, and long keys wrap rather than scroll.

### Dialog

**`dialog`** — The confirm dialog. A `{colors.surface}` panel up to 28rem wide with a `{colors.border-strong}` border, centred over the scrim. The title is the question ("Delete this entry?"), the body says plainly what will happen, and the confirm button names the action ("Delete entry"), never a bare "OK". Focus is kept inside while it is open.

### Icons

One set of ten line icons (`Icon`, `src/ui/icons/`): journal, reflect, cards, collections, lock, sync, devices, settings, heart, check. Each is drawn on a 24 by 24 grid and shown at 24px, with a 1.75 stroke, round caps and round joins, in `{colors.plum}`. Closed shapes (a book's cover, a lock's body) carry a `{colors.plum-surface}` wash; open ones (sync, check) carry none.

Every icon passes through one SVG filter, defined once in the app shell (`IconFilter`): fractal noise at base frequency 0.9, one octave and a fixed seed, displacing the drawing by 1.8. The seed never changes, so an icon looks the same each time it is shown, and nothing about an icon moves.

- An icon sits before the words of a link or button, `{spacing.sm}` away. It is never shown alone and is never the only sign of a state or an action.
- It is hidden from assistive technology (`aria-hidden="true"`, `focusable="false"`), so the name of a link or button is its words and nothing else.
- Where they are: Home's three actions (journal, reflect, cards), the menu's links (collections, settings, devices, heart, lock), the Lock button (lock), Sync now (sync) and the app's name in the top bar (heart, which beats after a save: see Motion). The check has no place yet.
- On a primary or danger button an icon takes the colour of the button's words and has no wash, because plum would not show there.
- In forced colours (Windows high contrast) an icon is drawn in the system's text colour with no wash.
- An icon is for a handful of fixed places on a screen. Don't put one on every row of a list that grows (entries, cards, devices): each icon is filtered separately, and a long list of them costs time to paint.

## Do's and Don'ts

### Do
- Use a token for every colour. Hex values live only in the two theme blocks of `src/styles.css` (`:root`, and `:root` in the evening query); a test rejects them anywhere else.
- Give a new colour token a value in both themes; a test fails when the evening block misses one.
- Add any new foreground/background pairing to `src/ui/contrast.ts` so the build checks it: 4.5:1 for text, 3:1 for borders and focus rings.
- Use `{colors.coral-text}` or `{colors.coral-strong}` whenever coral must be read or pressed.
- Give every control a 44px minimum height and leave the default focus ring in place.
- Pair every colour signal with words: a label on a banner, a message under an invalid field.
- Keep one `{component.button-primary}` per screen; everything else is `{component.button-secondary}`.
- Build screens from `src/ui/components/`; add a component there (and to the gallery) before styling a one-off.

### Don't
- Don't set text in `{colors.coral}` or `{colors.soft-pink}`. They are decoration.
- Don't add a theme switch, a `data-theme` attribute or a stored choice, and don't write a second `prefers-color-scheme` rule: the evening theme is one block of token values and the device decides.
- Don't write a rule for one theme only. If something reads badly in the evening, change a token value or add a token.
- Don't add soft shadows, gradients or blur. The only offset is the button's solid lip.
- Don't add imagery beyond the pictures and icons the picks name (#156, #157).
- Don't load a font, icon or any asset from another host. Fonts ship in `src/fonts/` with their licence; the Content Security Policy allows `font-src 'self'` only and the app must work offline.
- Don't use a weight of Instrument Sans the app does not ship (400 and 600), or bold or italic Instrument Serif: the browser would fake it.
- Don't use inline styles. The Content Security Policy has no `unsafe-inline`.
- Don't put journal text, card text or any private content in a banner, a page title or anything visible on a locked screen.
- Don't add scores, streaks, badges, progress meters or notification dots. The product has none by design.
- Don't rely on animation to explain a change; move focus and say it in text instead.
- Don't add a border to a card or a tile to make it stand out; tint is their edge. A control inside one keeps its border.

## Responsive Behavior

### Breakpoints
**There are none.** The same single column serves an iPhone-width screen and a laptop. Below 40rem the column fills the width inside `{spacing.md}` gutters; above it, the column is centred and the paper margin grows.

| Width | Behaviour |
|---|---|
| Narrower than 40rem | Column fills the screen; header and button rows wrap onto more lines |
| 40rem and wider | Column fixed at 40rem, centred |

### Touch Targets
- Every button, input, navigation link and action tile is at least 2.75rem (44px) tall; buttons are also at least 44px wide.
- Button rows have an 8px gap, so adjacent targets never touch.
- An action tile's whole surface is the link.

### Collapsing Strategy
- Nothing hides and nothing becomes a hamburger menu. The header and button rows **wrap**.
- Long words and long keys wrap (`overflow-wrap: anywhere`) so the page never scrolls sideways.
- The dialog shrinks to the screen width inside `{spacing.md}` gutters and scrolls internally if it is taller than the screen.
- Because sizes are in rem, raising the browser text size reflows the same layout; no size is locked in pixels.

### Motion
The motion is **Tender**. It is decoration, it carries no meaning, and it exists only inside `@media (prefers-reduced-motion: no-preference)`; under `prefers-reduced-motion: reduce` every animation and transition is also switched off outright.

- **Arrival.** When a screen is shown, its top-level parts (and the parts of its stack) fade in and rise 12px over 700ms, each starting 110ms after the one before, up to five steps. Focus moves to the heading at once; nothing waits for the animation, and a screen reader can read everything from the start.
- **Pictures.** The lines of a picture marked to draw in (`illustration__draws`) are drawn over 1.8s when the picture appears.
- **The heart.** The small heart beside the app's name in the top bar beats twice over 2.2s after a save that succeeds while it is on the page: a draft or an edit saved as it is typed, or a note saved after a conversation. Once per save, never on a timer. The words on the screen ("Saved on this device") are how a person knows; the heart only agrees.
- **How.** Only opacity, transform and a line's dash offset change, so nothing shifts the layout or moves a control under a pointer. Every animation starts from its hidden state and ends as the page is with no animation at all, so content is whole if none runs. Nothing repeats for ever, and nothing moves on scroll. The timings are tokens (`--rise-duration`, `--rise-stagger`, `--rise-distance`, `--draw-duration`, `--beat-duration`).
- A pressed button still moves 3px at once, with no transition.
- Don't add motion beyond these three without a new decision.

## Iteration Guide

1. Change `src/styles.css` first, then this file. `tests/frontend/ui/design-md.test.ts` fails until the two agree.
2. Work on one component at a time and refer to it by its key, for example `{component.card}` or `{component.banner-warning}`.
3. A new state of a component (`-invalid`, `-disabled`, `-current`) is a separate entry under `components:`.
4. Refer to tokens by name in prose and CSS; never write a raw hex value outside the token block.
5. Do not design hover states. Controls have a default, a focus-visible and, where relevant, a disabled or invalid state.
6. For emphasis, reach for weight (600) or a blush surface before a new colour; for a small label beside content, plum.
7. Check every new screen in the component gallery (`/dev/components`, never in a production build) and with the Playwright axe checks in `e2e/`.

## Known Gaps

- **Most screens are not designed yet.** The journal entry, timeline, search, Reflect, conversation card, presentation mode, settings and device management screens are placeholders. Their components will be added here as they are built.
- **No hover styling** is defined; controls rely on the browser's defaults, the pressed-paper lip and the focus ring.
- **Icons are in few places.** Home's actions, the menu's links, Lock and Sync now. No empty state has an icon, and the feeling choices show the browser's own tick.
- **The evening theme has not been looked at on a real phone at night** by a person; it is checked by contrast sums, axe and screenshots.
- **The fallback fonts are not metric-matched** to Instrument Serif and Instrument Sans, so text may shift slightly when a face finishes loading on a first visit.
- **No loading, empty-state or skeleton patterns** exist yet.
- **No tags, mood selectors or conflict-resolution views** exist yet, although the PRD calls for them.
- Accessibility is verified by automated checks only (contrast unit tests, axe-core in Playwright). A manual screen-reader review has not been done and must not be claimed (PRD §3.6).
- The browser theme colour and app icon use the brand coral (and, for the evening bar, the evening paper) directly; they are fixed assets, not tokens consumed by components. The installed app's icon and splash colours do not change with the theme.
