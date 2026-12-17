---
name: Drewsbracket
description: Office pools for friend groups — the break-room sheet, done right.
colors:
  ink: "#1a1f1c"
  ink-muted: "#56605a"
  desk: "#edf0ea"
  paper: "#ffffff"
  paper-shade: "#f4f6f1"
  rule: "#cdd6c8"
  rule-strong: "#9fb09a"
  field-border: "#7f8c7c"
  ledger: "#1f5c3d"
  ledger-deep: "#174830"
  ledger-tint: "#e3eee5"
  stamp: "#c1352b"
  hl-yellow: "#fff04a"
  hl-pink: "#ffb3d1"
  hl-green: "#b9f18a"
  hl-blue: "#a8dcff"
  hl-orange: "#ffc27a"
  hl-violet: "#d7c2ff"
typography:
  display:
    fontFamily: "League Gothic, Impact, 'Arial Narrow', sans-serif"
    fontSize: "clamp(2rem, 6vw, 3.25rem)"
    fontWeight: 400
    lineHeight: 0.95
    letterSpacing: "0.01em"
  headline:
    fontFamily: "League Gothic, Impact, 'Arial Narrow', sans-serif"
    fontSize: "1.75rem"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0.02em"
  title:
    fontFamily: "Libre Franklin, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "Libre Franklin, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Libre Franklin, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.06em"
  numeral:
    fontFamily: "League Gothic, Impact, 'Arial Narrow', sans-serif"
    fontSize: "2.5rem"
    fontWeight: 400
    lineHeight: 1
    fontFeature: "tnum"
rounded:
  sm: "2px"
  md: "4px"
  lg: "4px"
  xl: "6px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "40px"
components:
  button-primary:
    backgroundColor: "{colors.ledger}"
    textColor: "{colors.paper}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "44px (36px from md)"
  button-primary-hover:
    backgroundColor: "{colors.ledger-deep}"
  button-outline:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "44px (36px from md)"
  sheet:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.md}"
    padding: "24px"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "44px (36px from md)"
  stamp:
    textColor: "{colors.stamp}"
    typography: "{typography.headline}"
    rounded: "{rounded.sm}"
  highlight-you:
    backgroundColor: "{colors.hl-yellow}"
    textColor: "{colors.ink}"
---

# Design System: Drewsbracket

## Overview

**Creative North Star: "The Break-Room Sheet"**

Every pool this app runs already exists on paper somewhere: the photocopied squares grid taped to the break-room wall, the Sunday pick sheet, the printed bracket. Drewsbracket is that sheet, done right. Surfaces are white sheets resting on a pale engineering-pad desk, ruled with hairline green-grey lines, headed in the condensed American gothic of the sports page, marked up the way people actually mark a pool sheet: a highlighter over your own name, a red rubber stamp when the numbers lock or the game goes final.

The system is flat, ruled, and printed rather than soft, glassy, and floating. Density is honest: grids and standings are tables, not stacks of cards. Color is rare and meaningful. Ledger green is the one action color. Highlighter colors mark people and outcomes. Stamp red marks finality and busts. Everything else is ink on paper.

This world explicitly replaces the previous stock look (emerald-500/orange-500 on #fafafa, Geist, soft rounded cards, gradient washes, border-left stat tiles), which the owner rejected as looking AI-generated.

**Key Characteristics:**
- White sheets on a pale green desk; hairline rules instead of shadows and nested cards
- League Gothic display and numerals, Libre Franklin for everything you read or tap (both descend from Morris Fuller Benton's American gothics)
- A ledger-green binding strip across the top of every page, like the glued edge of a pad
- Highlighter marks for "you" and winners; red stamps for LOCKED / FINAL / BUST
- 44px touch targets and 4.5:1 text contrast everywhere

## Colors

Ink on white paper, one ledger green for action, a highlighter cup for marking people and outcomes, and a single stamp red.

### Primary
- **Ledger Green**: the only action color, used for primary buttons, links, focus rings, the pad binding strip, and "won" outcomes. It's the green of accounting ledgers and green-bar printer paper, not a SaaS mint.
- **Ledger Deep**: hover and pressed states on ledger surfaces.
- **Ledger Tint**: selected rows, the *Accepting entries* step on the status strip, and "go to next week" prompts. Tabs don't use it; the active tab is an underline.

### Secondary
- **Stamp Red**: rubber-stamp ink. It marks LOCKED, FINAL, BUST, live-game dots, destructive actions, and busted scores. It never decorates.

### Tertiary
- **Highlighter Cup**: yellow, pink, green, blue, orange and violet, always used as a *fill behind ink*, never as text color. Yellow means **you**: your squares, your row, your name. The other colors distinguish winning rounds or score types on a grid. "Final" outcomes add a stamp-red ring (a marker circle) so the meaning never rests on color alone.

### Neutral
- **Ink**: all primary text and headings.
- **Ink Muted**: secondary text, metadata, captions. It passes 4.5:1 on paper, desk, and shade.
- **Desk**: the page ground everything rests on.
- **Paper**: sheets, inputs, dialogs.
- **Paper Shade**: grid header cells, table header rows, quiet wells.
- **Rule**: hairline dividers and sheet edges. **Rule Strong**: grid lines and emphasized rules.
- **Field Border**: input and control outlines (3:1 against paper).

### Named Rules
**The One Green Rule.** Ledger green is for actions, wins, and "open / go" states (e.g. the *Accepting entries* tag). If a green thing can't be clicked, isn't a win, and isn't open for entries, it should be ink. Counts that need attention (pending join requests) are ink dots, not green or red.

**The Highlighter Rule.** Highlighter colors are fills behind ink. Never use them for text, borders, or backgrounds of whole regions. Yellow is reserved for the viewer.

**The Stamp Rule.** Stamp red appears only for finality and failure: locked, final, bust, destructive, live, and errors. Use at most one stamp per viewport region.

## Typography

**Display Font:** League Gothic (with Impact, Arial Narrow fallback)
**Body Font:** Libre Franklin (with system-ui fallback)

**Character:** The sports-page pairing. The tall condensed gothic shouts pool names, scores, and grid digits like a headline and a scoreboard. Franklin carries the reading and tapping with a sturdy newspaper warmth. Both come from the same American gothic family tree, so they feel related rather than assembled.

### Hierarchy
- **Display** (League Gothic 400, clamp(2rem, 6vw, 3.25rem), 0.95): pool names on public pages and the page title in the dashboard. Uppercase not required, since the face is already condensed and loud.
- **Headline** (League Gothic 400, 1.75rem, 1): section heads on sheets ("The Grid", "Standings"), and stamps.
- **Numeral** (League Gothic 400, tabular): scores, grid axis digits, standings points. Numbers are the headline of a pool.
- **Title** (Libre Franklin 700, 1rem, 1.3): card titles, list-item names, team abbreviations.
- **Body** (Libre Franklin 400, 1rem, 1.5): all reading copy, max 70ch.
- **Label** (Libre Franklin 600, 0.75rem, +0.06em, uppercase): column headers, field labels on ruled forms, status kickers. Use sparingly: one kicker per sheet, not over every block.

### Named Rules
**The Twelve Pixel Floor.** No text renders below 12px. Dense grids earn density through initials and truncation, not microscopic type.

**The Numbers Are Headlines Rule.** Scores and points are set in League Gothic with tabular figures, never in a monospace costume.

## Layout

Sheets on a desk. The page ground is Desk; content sits on white sheets with a 1px Rule edge and 4px corners. Sheets are never nested inside other sheets. Inside a sheet, subdivide with hairline rules and ruled tables rather than inner cards. Max content width is 80rem (`max-w-7xl`) for dashboards. Public pool pages use `PublicShell` widths: 56rem for forms (join), 64rem by default (squares), and 80rem for brackets. Side gutter is 16px on phones and 24–32px from `sm` up. Spacing rhythm is 4/8/16/24/40, with more space above a section head than below it.

Every page begins with the **pad binding**: a 6px ledger-green strip at the very top, then the masthead (wordmark, and on public pages the pool name in Display). Public pool pages lead with the viewer's own position whenever the page knows who they are.

## Elevation & Depth

Paper-flat. Depth comes from paper resting on a desk, not from floating layers.

### Shadow Vocabulary
- **Sheet rest** (`box-shadow: 0 1px 0 rgb(26 31 28 / 0.04), 0 1px 3px rgb(26 31 28 / 0.06)`): the default sheet. It's barely there, so the sheet reads as paper lying on the desk.
- **Lifted** (`box-shadow: 0 8px 24px -8px rgb(26 31 28 / 0.25)`): menus, popovers, and dialogs only.

### Named Rules
**The No Floating Rule.** Nothing rests above the page except transient layers (menus, dialogs, toasts). Cards don't hover-lift.

## Shapes

Printed, squared-off forms: 4px corners on sheets, buttons, and inputs, 2px on tags and stamps, and fully rectangular grid cells. No pills except true toggles. Rules are 1px hairlines; the one heavy rule is the double rule under a masthead (like a form header). Stamps are bordered rectangles, rotated -2° to -4°.

## Components

### Buttons
- **Shape:** squared (4px). Heights are 44px on phones and 36px from `md` up (default). `sm` is 36px on phones and 32px from `md`. Icon buttons follow the same split.
- **Primary:** Ledger Green fill, white Libre Franklin 600 text.
- **Outline:** Paper fill, Field Border outline, ink text; hover fills Paper Shade.
- **Ghost:** ink text, hover fills Paper Shade.
- **Destructive:** Stamp Red fill, white text.
- **Focus:** 2px Ledger Green outline, offset 2px. Inputs instead shift their border to Ledger and add a 3px Ledger halo at 25%.

### Tags (badges)
- **Style:** 2px corners, Label typography, Paper Shade fill with ink text by default; outline variant uses Rule Strong.
- Status words that mean *finality* (Locked, Final) use the Stamp component instead of a tag.

### Stamp (signature)
League Gothic uppercase in Stamp Red with a 3px double border in the same red (3px is the minimum for a visible double rule). It's rotated slightly with multiply blending so it reads as ink pressed onto the sheet. Used for NUMBERS LOCKED, FINAL, LOCKED, BUST, and WINNER.

### Highlight (signature)
- **`.hl`**: an inline marker stroke behind body-size ink text, full height, with soft ends. Yellow for the viewer; `hl-green` / `hl-pink` for forward / reverse winners in score lists.
- **`.hl-swipe`**: for display-size names (result heroes). It swipes across the lower 52% of the letters with slanted, chisel-tip ends. Use it with `hl-green` for winners and `hl-pink` for reverse winners.
- `box-decoration-break: clone` keeps both right across line wraps.

### Tabs
Underlined, like a ruled form header. The list sits on a hairline Rule. The active tab is ink with a 3px Ledger underline; inactive tabs are Ink Muted. The list is 48px tall on phones and 40px from `md` up.

### Pool status tags
One vocabulary everywhere (`PoolStatusTag`): plain words with a small square in front, like a cell of the grid. It has no box, because it sits next to outline buttons and a box is what says "press me".
- **Setting up:** dashed empty square, muted words.
- **Accepting entries:** ledger square.
- **In progress:** ink square.
- **Finished:** rule-grey square, muted words.

The status strip on the pool page does box its current step: there the box says "you are here" on a line of four.

Pending join requests show as a stamp-red count dot.

### Cards / Sheets
- **Corner Style:** 4px.
- **Background:** Paper on Desk.
- **Shadow Strategy:** Sheet rest.
- **Border:** 1px Rule.
- **Internal Padding:** 24px (16px on phones).

### Inputs / Fields
- **Style:** Paper fill, 1px Field Border, 4px corners, 44px tall, 16px text so iOS doesn't zoom on focus.
- **Focus:** Ledger Green border plus a 2px ledger outline.
- **Error:** Stamp Red border with a message below naming the fix.
- Every field has a visible label; placeholders are examples, not labels.
- **Dropdowns:** always `components/ui/select`, never a plain `<select>`, whose list the browser draws in its own style. The list is a paper sheet that drops under its field, the picked row is Ledger Tint with a check, and rows are 44px tall on phones.

### Toasts
Light only. Plain paper slips (Rule border, Lifted shadow); the icon carries the tone, Stamp Red for errors and Ledger for success. No colored fills or side borders.

### Navigation
The masthead sits on paper beneath the pad binding. The logo (grid mark, name in heavy condensed capitals, ledger marker swipe) is drawn, not typeset: use `Wordmark`, sized by height (28px on phones, 32px up; `lg` on the sign-in card), and `GridMark` where only the mark fits. Never stretch, recolor, re-letter or crop it, and never set the name in League Gothic as a stand-in. Nav links are Libre Franklin 600. The active link has a 3px ledger underline rule; inactive links are Ink Muted. On phones the nav moves into the menu sheet.

### Squares Grid (signature)
A ruled sheet: 1px Rule Strong gaps, League Gothic axis digits on Paper Shade headers, and team names printed along the axes. Claimed cells are paper with ink names (12px floor). Open cells are Paper Shade with the muted grid number.

Winning marks come from one table (`MARKS` in `square-cell.tsx`), and the legend draws its swatches from the same table:
- **Forward win:** Highlighter Green.
- **Reverse win:** Highlighter Pink plus a folded corner.
- **Won both ways:** split diagonally green/pink.
- **Final score:** a hand-drawn Stamp Red marker ellipse around the name.
- **NFL playoff rounds:** orange (wild card), green (divisional), blue (conference), pink (Super Bowl half), violet circled (Super Bowl).
- **March Madness rounds:** blue, orange, green, pink, violet, violet circled.

The squares a viewer looks up get Highlighter Yellow plus a 2px ink inset outline, which stays even on winning squares.

### Result hero (signature)
Once a pool is final, the result leads the page on its own sheet. It shows a small "Final winner" label, the winner's name in Display at up to 5rem with `.hl-swipe`, a FINAL stamp, and the score line in numerals.

### Share card (signature)
The link-preview image (1200×630) that group texts show. It is a sheet on the desk under the pad binding: a ledger kicker (the pool type) and the logo over a double rule, the pool name in Display, one status (a FINAL / NUMBERS LOCKED stamp or an OPEN TO JOIN ledger tag) with a plain detail line, and a motif of the pool's own artifact (squares corner, Desperation scoring ladder, bracket, or the grid mark for invites). It carries only facts the linked page shows a signed-out visitor. Built in `lib/og/share-card.tsx`.

## Do's and Don'ts

### Do:
- **Do** set pool names, scores, and grid digits in League Gothic, and everything else in Libre Franklin.
- **Do** mark the viewer with the yellow highlight and outcomes with the other highlighter fills behind ink.
- **Do** use the Stamp for LOCKED / FINAL / BUST instead of a green or purple badge.
- **Do** keep text at 12px or above, and touch targets at 44px or above on phones.
- **Do** separate content with hairline rules and ruled tables inside one sheet.

### Don't:
- **Don't** nest cards inside cards or stack same-size stat tiles as page structure.
- **Don't** use colored `border-left` accents, gradient washes, or gradient text.
- **Don't** reach for raw Tailwind palette classes (`bg-purple-100`, `text-emerald-700`); use the named tokens.
- **Don't** convey a state by color alone; pair it with a ring, icon, label, or stamp.
- **Don't** use pill-shaped badges or soft floating shadows on cards.
- **Don't** disable pinch-zoom.
