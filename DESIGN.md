---
name: JobVault
description: A vault is an archive. Quiet paper surfaces, one copper, and status shown as file-folder tabs.
colors:
  paper: "#f5f0e8"
  sheet: "#fffdf9"
  margin: "#ede6d6"
  accent-wash: "#e9dfcc"
  ink: "#2c2825"
  ink-muted: "#5f5145"
  rule: "#d4c9b5"
  input-rule: "#8c7b6b"
  copper: "#8a4f1d"
  on-copper: "#ffffff"
  destructive: "#b3261e"
  night: "#1c1917"
  night-sheet: "#292420"
  night-ink: "#f3ece1"
  night-muted: "#b8a896"
  night-rule: "#443b33"
  night-copper: "#d99a5b"
  on-night-copper: "#2c1c0e"
  status-saved: "#e4e9ee"
  status-saved-text: "#34495c"
  status-saved-foot: "#5b6b7a"
  status-applied: "#e1ecf7"
  status-applied-text: "#1b4f82"
  status-applied-foot: "#2b6cb0"
  status-assessment: "#f5edb8"
  status-assessment-text: "#5c4f00"
  status-assessment-foot: "#958000"
  status-interview: "#ece6f8"
  status-interview-text: "#4b3590"
  status-interview-foot: "#6b4fb3"
  status-offer: "#e0f0e1"
  status-offer-text: "#1f5e24"
  status-offer-foot: "#2f7d32"
  status-rejected: "#f8e3e0"
  status-rejected-text: "#8a2a20"
  status-rejected-foot: "#b3382c"
  status-withdrawn: "#e8e8e6"
  status-withdrawn-text: "#484848"
  status-withdrawn-foot: "#777770"
typography:
  headline:
    fontFamily: "Literata Variable, Georgia, serif"
    fontWeight: 600
  body:
    fontFamily: "Instrument Sans Variable, system-ui, sans-serif"
    fontWeight: 400
  label:
    fontFamily: "Instrument Sans Variable, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
rounded:
  md: "0.4rem"
  lg: "0.5rem"
components:
  button-primary:
    backgroundColor: "{colors.copper}"
    textColor: "{colors.on-copper}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    height: "2rem"
  status-tab-saved:
    backgroundColor: "{colors.status-saved}"
    textColor: "{colors.status-saved-text}"
    padding: "0.125rem 0.5rem"
---

# Design System: JobVault

Recorded from `client/src/index.css` and `docs/DECISIONS.md` sections O and AL on 2026-12-26. The code is the source of truth; if
they differ, update this file.

## Overview

**Creative North Star: "Archive"**

A vault is an archive. The interface is quiet so that the records in it stand out: warm paper surfaces, one copper, and
a single memorable element, the status badge drawn as a file-folder tab.

**Key Characteristics:**

- Surfaces separate by tone and a 1px rule, not by shadows.
- Copper is the only accent. The other colours belong to statuses.
- Left-aligned, sentence case, no all-caps labels.
- Light and dark palettes, following the system.

## Colors

### Primary

- **Copper** (#8a4f1d; #d99a5b on dark): primary actions, links, focus rings and the mark.

### Neutral

- **Paper** (#f5f0e8; #1c1917 on dark): the page.
- **Margin** (#ede6d6): sidebar and muted areas. **Sheet** (#fffdf9; #292420 on dark): cards and tables.
- **Ink** (#2c2825) and **muted ink** (#5f5145): text. **Rule** (#d4c9b5): borders.

### Named Rules

**The Status Colour Rule.** Slate, blue, yellow, violet, green, rose and grey mean Saved, Applied, Assessment, Interview,
Offer, Rejected and Withdrawn. They are not used as decoration.

## Typography

**Display:** Literata, for page titles and the wordmark only. **Body and labels:** Instrument Sans, for everything else,
job titles included. Both are self-hosted; there is no font CDN.

## Layout

App pages use a 15rem sidebar from 1024px, a top bar and a bottom bar below that, and a 72rem content frame (96rem for the
tracker and Explore). Touch rows are 44px tall.

## Elevation & Depth

No shadows. Depth is Paper, Margin, then Sheet, with a 1px rule.

## Shapes

8px radius on controls and cards. The status tab has rounded top corners and a flat foot.

## Components

### Buttons

Copper fill with white text, 8px radius, a 3px focus ring. Outline, secondary and ghost variants use the neutrals.

### Status tab (signature component)

Tinted fill, dark text, a 2px foot in the status colour, rounded top corners and a 2px bottom radius. Always an icon and a
label: Bookmark, Send, ClipboardCheck, MessagesSquare, Trophy, CircleSlash and Undo2, from Lucide.

## Do's and Don'ts

### Do:

- **Do** keep text contrast at 4.5:1 or more and control contrast at 3:1 or more, in both themes.
- **Do** pair every status colour with its icon and label.
- **Do** use Lucide icons.

### Don't:

- **Don't** add a second accent colour or a gradient. The logo is the one exception.
- **Don't** use shadows to separate surfaces.
- **Don't** set labels in all capitals.
