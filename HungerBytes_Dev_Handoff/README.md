# HungerBytes: Developer Handoff

Everything needed to build the HungerBytes screens in code (Next.js + Tailwind CSS v4 suggested), taken from the Figma file *HungerBytes* (pages: **Mealplan Users App** and **Staff: Counter, Kitchen, Admin**).

**Where the numbers come from**
- **Read directly from Figma:** colours, text styles, and the Button, Chip and Dish row components, plus the S3 menu screen layout. These are exact.
- **Measured from the exported screens:** the other screens' padding and spacing. Exports are 1×, so these are accurate to about ±2 px. Check them in Dev Mode if something looks off.

## What's in this pack

| Path | What it is |
|---|---|
| `tokens/hungerbytes.tokens.json` | All design tokens in the standard DTCG format (works with Style Dictionary or Tokens Studio) |
| `styles/globals.css` | Drop-in `app/globals.css` for Tailwind v4: every token as a Tailwind class, plus screen/card helpers |
| `components/fonts.ts` | Loads Space Grotesk and Inter with `next/font` |
| `components/Button.tsx`, `Chip.tsx`, `DishRow.tsx` | The three shared Figma components as React components |
| `screens/*.png` | All 16 screens at design size, for visual reference |

## Quick start

1. Copy `styles/globals.css` to `app/globals.css`.
2. Copy `components/` into your project.
3. In `app/layout.tsx`:
   ```tsx
   import "./globals.css";
   import { spaceGrotesk, inter } from "@/components/fonts";
   export default function RootLayout({ children }: { children: React.ReactNode }) {
     return <html lang="en" className={`${spaceGrotesk.variable} ${inter.variable}`}><body>{children}</body></html>;
   }
   ```
4. Use the tokens as classes: `bg-app`, `text-ink`, `text-muted`, `border-line`, `rounded-card`, `text-screen font-display font-bold`, `<Button variant="primary">`.

## 1. Colours

| Figma variable | Hex | Tailwind class | Used for |
|---|---|---|---|
| bg/app | `#FBF8F2` | `bg-app` | Page background (cream) |
| bg/surface | `#FFFFFF` | `bg-surface` | Cards, inputs, outlined buttons |
| bg/disabled | `#F1ECE3` | `bg-disabled` | Sold-out rows |
| text/primary | `#1E2B26` | `text-ink`, `bg-ink` | Main text; Primary button fill |
| text/muted | `#6A7570` | `text-muted` | Captions, helper text |
| text/on-dark | `#FFFFFF` | `text-on-dark` | Text on dark or green buttons |
| border/default | `#ECE4D6` | `border-line` | Card borders, dividers |
| border/strong | `#8A8273` | `border-line-strong` | Secondary button outline, input border |
| brand/orange | `#D9651E` | `text-brand` | "Bytes" in the logo and the notification icon **only** |
| status/good | `#256B4D` | `text-good`, `bg-good` | Added ✓, Paid, Food held, +20 |
| status/good-tint | `#E7F0E9` | `bg-good-tint` | Good chip background |
| status/warn | `#9C4515` | `text-warn`, `border-warn` | Errors, Remove, Cancel, Sold out |
| status/warn-tint | `#FBE9DD` | `bg-warn-tint` | Warn chip and error banner background |
| accent/blue | `#2B63C6` | `text-info` | Links, info chip |
| food/plate | `#F3E2C7` | `bg-plate` | Dish thumbnail tile |

**Contrast (WCAG 2.2, calculated):** all text pairs pass AA (4.5:1). Lowest is text/muted on bg/app at **4.51:1**, so don't lighten muted text or put it on bg/disabled. brand/orange on cream is only **3.40:1**, so never use it for body text. The button outline (border/strong) is 3.80:1, which passes the 3:1 rule for UI parts.

## 2. Typography

Two fonts, both free on Google Fonts: **Space Grotesk** for headings and numbers, **Inter** for everything else. All styles use 125% line height and 0 letter spacing.

| Figma text style | Font | Size | Tailwind | Where |
|---|---|---|---|---|
| Display/PIN | Space Grotesk Bold | 54 | `font-display font-bold text-pin` | PIN on S5, PIN field on C1 |
| Heading/Number | Space Grotesk Bold | 34 | `font-display font-bold text-number` | Balance (S2), queue count (S7) |
| Heading/Screen | Space Grotesk Bold | 22 | `font-display font-bold text-screen` | Screen titles ("Today's menu") |
| Heading/Bar | Space Grotesk Bold | 18 | `font-display font-bold text-bar` | Desktop/tablet header titles |
| Body/Strong | Inter Semi Bold | 15 | `text-body font-semibold` | Dish names, row labels |
| Body/Regular | Inter Regular | 15 | `text-body` | Body text, prices in summaries |
| Label/Button | Inter Bold | 15 | `text-body font-bold` | All button labels |
| Caption | Inter Regular | 13 | `text-caption` | Helper text, prices under dish names, chips (Semi Bold) |

The PIN is shown in groups of three and two, "482 19". Render it as two spans with a space, and keep the stored value as 5 digits.

## 3. Components

### Button (variants: Primary, Secondary, Green, Danger, Tertiary)
- Padding **12 × 16**, radius **13**, label Inter Bold 15, content centred. Height 44 (46 with border).
- Main bottom buttons on phone screens are **full width (350)** at the bottom of the screen.

| Variant | Fill | Text | Border | Example |
|---|---|---|---|---|
| Primary | text/primary | on-dark | – | Confirm order, See today's menu, Add |
| Secondary | surface | text/primary | 1.5 border/strong | Edit order, Back (Esc), Walk-up order (F2) |
| Green | status/good | on-dark | – | Added ✓, In order, +20 |
| Danger | surface | status/warn | 1.5 status/warn | Remove, Yes, cancel order |
| Tertiary | none | status/warn | – | "Cancel order" text link on S5 |

### Chip (tones: Good, Warn, Info)
- Height **26**, padding **5 × 10**, radius **14** (pill), Inter Semi Bold 13.
- Good = good-tint background with good text. Warn = warn-tint with warn text. Info = white with blue text.
- Sits at the top right of screen headers: balance, "Food held ✓", "Counter busy", "Found ✓", "Paid ✓", "Staff: Ben", "Not on Meal Plan".

### Dish row
- Horizontal, **75** tall, padding **10**, gap **10**, radius **14**, white fill with **1.5** border/default, items centred vertically.
- Contents: plate thumbnail (about 44 × 54, food/plate background), then name (Body/Strong) over price (Caption, muted), then the action button at the right.
- Sold-out rows: bg/disabled fill.

### Card
- White, 1.5 border/default, radius 14, padding about 16. Used for the balance card, order summary, PIN card and settings rows. Class: `.card`.

## 4. Screen layouts

### Phone screens: S1–S8, S5b (`.screen-phone`)
- Design size **390 × 844**, content width **350**.
- Vertical stack, padding **16 top / 20 sides / 28 bottom**, **12** between blocks.
- Order from the top: header row (title left, chip right, space-between) → muted subtitle → cards or dish rows → flexible spacer → main button pinned to the bottom.
- The S3 frame (read from Figma): status bar 19 → header 28 → subtitle → 5 dish rows (350 × 75) → spacer → button 350 × 44.
- S5: PIN card about 350 × 130, PIN centred in Display/PIN; summary card under it; Edit (Secondary) and Cancel (Tertiary) at the bottom.
- S5b: bottom sheet, white, top corners rounded, padding 20, title (Heading/Screen), body (Body, muted), "Keep my order" (Primary) above "Yes, cancel order" (Danger). Overlay dims the page behind it.
- S7: queue card about 350 × 205; the count is a large blue Space Grotesk Bold numeral (about 80 px, not a saved text style), with "About 5 min" under it.
- S8 is the phone's own lock-screen notification. Build it as a web push or SMS, not a screen.

### Counter desktop: C1–C5 (`.screen-desk`)
- Design size **1100 × 580** (the existing Hallmark desktop in a browser). Padding **36**, content width **1028**.
- Header bar: logo/title left, "Staff: Ben" chip right, 1 px border/default divider under it with about 20 px space.
- C1: PIN input about 460 × 116, 2 px border/strong, radius 14, PIN in Display/PIN, then "Find order ↵" (Primary). Walk-up (F2) and Find by name (F3) as Secondary buttons at the bottom left.
- C2: two cards side by side (student; balance), gap 12, then the full-width items card. Back (Esc) Secondary at the bottom left, and Charge (Primary) filling the rest of the row.
- C4: dish tiles in a **3-column grid**, gap 12, each about 334 × 76. Summary bar full width. Three bottom buttons in equal thirds.
- C5: error banner uses warn-tint fill with a 1.5 status/warn border, title Body/Strong in warn, body Caption.
- **Keyboard:** Enter = main action, Esc = back, F2 walk-up, F3 find by name. The PIN field must have autofocus when C1 loads.

### Kitchen and admin: K1, A1 (`.screen-tablet`)
- Design size **620 × 640**. Padding **36**, rows stacked with gap **12**.
- K1 row: name left; count (blue, Body/Strong), "+20" (Green) and "Sold out" (Secondary) right. Sold-out row uses bg/disabled with an "Undo" button.
- A1 row: label left, value right (Body). "Export timing log (CSV)" (Secondary) and "Save" (Primary) share the bottom row equally.

## 5. Fixes from the heuristic evaluation to build in

The exported screens are the version **before** the heuristic-evaluation fixes. Build these changes rather than copying the PNGs exactly (Report, Table 6):

1. Back arrow at the top left of S3, S4, S6, S7, keeping the cart.
2. The balance chip always reads "GH₵ X left" once food is added; no chip on S2.
3. The S8 alert says "Come within 15 min: food held until HH:MM".
4. C3 has "Reprint coupon (F5)" and a printer status line.
5. C4 payment is a two-option toggle (Cash / Mobile money) with a selected state; Charge names the method; each item in the summary has a ×.
6. S6 shows removed items greyed with "Removed · Undo"; labels match S3 (Add / Added ✓).
7. S3 disables Add on unaffordable items, with "Not enough balance" under the price (`DishRow state="unaffordable"`).
8. S2's "Today" list comes from the same menu data as S3; banku is on the menu; sold-out items are left off S2.
9. S5 says "Charged to your Meal Plan at the counter".

`DishRow.tsx` already includes fixes 6 (labels), 7 and the sold-out tag (finding 16).

## 6. Accessibility checklist

- Tap targets at least 44 × 44 (all buttons are 44+).
- Don't show status with colour alone: chips and errors always have words ("Sold out", "Paid ✓").
- Errors: announce banners with `role="alert"`. The C1 PIN field uses `inputMode="numeric"`, `maxLength={5}` and autofocus.
- Respect `prefers-reduced-motion` for the "come now" and sheet animations.
