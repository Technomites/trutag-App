# 04 · Design tokens

Use `tokens/tokens.css` (CSS variables) or `tokens/tokens.json` (for Tailwind/Style Dictionary). Never hard-code a colour, size or spacing in a component. The live reference is the **Design system** screen in `prototypes/TRUTAG Signal - Admin.html#X_DesignSystem`.

## Colour

| Token | Dark | Light | Use |
|---|---|---|---|
| `--bg` | #0B0204 | #F6F7F4 | Page background |
| `--surface` | #1A1A1A | #FFFFFF | Cards, sidebar, panels, dialogs |
| `--raised` | #232121 | #EEF0EB | Row hover, nested surfaces |
| `--line` | #34302F | #D6D3D3 | Dividers and card edges only (decorative) |
| `--control-border` | #706B6B | #858181 | **New.** Borders of inputs, selects, checkboxes, outline buttons (≥3:1) |
| `--focus` | #66B846 | #3F7A2A | Focus ring (**light value is new**) |
| `--ink` | #F6F7F4 | #141212 | Main text |
| `--muted` | #A9A5A5 | #4A4747 | Secondary text, hints |
| `--brand` | #66B846 | #66B846 | Primary fill, active nav icon. **One primary button per view.** |
| `--brand-hover` | #7FC862 | #7FC862 | Primary hover |
| `--green-text` | #7FC862 | #3F7A2A | Green *text* (success, "Genuine" labels). Never use `--brand` as text on light. |
| `--danger` | #F2645E | #B42F2A | Errors, Not genuine, destructive buttons (outline only, never on a green fill) |
| `--warning` | #E8B13A | #8A5A00 | Link already used, Suspended, staff banner |
| `--on-brand` | #0B0204 | #0B0204 | Text on green |

Customer result headers: Genuine `#66B846`, Not genuine `#F2645E`, Link already used `#E7A43B`, all with black text.

Status pills (users, team, admins): Active = green text, Invited = neutral, Suspended = warning, Locked = danger, Deactivated/Inactive = outline + muted.

All **text** pairs above pass WCAG 2.1 AA (4.5:1) in both themes; this was checked on every screen.

**Two fixes the prototype still needs** (found while writing this handoff):
1. Input, select and checkbox borders use `--line`, which is only 1.3:1 (dark) and 1.5:1 (light) against the card. WCAG 1.4.11 asks 3:1 for the edge that identifies a control. Use `--control-border` for those borders. Keep `--line` for dividers.
2. The focus ring is #66B846 in light theme too, only 2.3:1 on #F6F7F4. Use `--focus` (#3F7A2A in light).

## Typography

Montserrat only, `font-variant-numeric: tabular-nums` everywhere numbers line up.

| Token | Size / line | Weight | Use |
|---|---|---|---|
| hero | 112 / 112 | 300 | Station serial only |
| display | 52 / 56 | 300 | Station state headline, big KPIs |
| h1 | 30 / 36 | 500 | Page title |
| h2 | 22 / 28 | 500 | Section title, wizard step title |
| h3 | 18 / 24 | 600 | Card title |
| body-lg | 16 / 24 | 400 | Customer pages body |
| body | 14 / 21 | 400 | Default UI text, table cells |
| label | 13 / 18 | 500 | Field labels, dense text |
| caption | 12 / 16 | 500 | Hints, timestamps, footers |
| overline | 11 / 14 | 700, 0.12em, uppercase | Table headers, eyebrows |
| button | 13–14 | 700, 0.08em, uppercase | All buttons |

**Normalise the prototype.** It still has a few off-scale sizes (9, 10, 10.5, 12.5, 13.5, 15, 17, 20, 24, 26, 28, 40, 64 px). Map each to the nearest token above. Don’t copy them.

## Spacing

8 px grid with a 4 px half step: `4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64`.
The prototype uses some 6, 10, 14 and 18 px gaps. Round 6→8, 10→12, 14→16, 18→16 or 20.

| Where | Value |
|---|---|
| Page padding (desktop) | 32 |
| Page padding (≤760 px) | 16 |
| Card padding | 20–24 |
| Gap between form fields | 16–20 |
| Gap between label and input | 8 |
| Gap between buttons | 8–12 |
| Section gap | 24–32 |

## Radius, sizes, elevation

- Radius 8 everywhere (buttons, inputs, cards, dialogs, menus). Pills 999. Avatars 50%.
- Control height 40 in dashboards; 48 for primary buttons on sign-in, customer pages and the station. Tap targets on phone layouts ≥ 44.
- Sidebar 256 wide. Dashboard content uses the full width. Forms cap at 560, dialogs at 480.
- No drop shadows on cards; separation comes from `--line` borders and `--surface`. Menus and dialogs get one soft shadow.

## Motion

| What | Duration | Easing |
|---|---|---|
| Hover / pressed | 120 ms | ease-out |
| Menus, dialogs, toasts in/out | 200 ms | cubic-bezier(.2,.7,.2,1) |
| Button spinner | 700 ms linear loop | — |
| List skeleton | ~500 ms on first load | — |

Honour `prefers-reduced-motion`: no movement, spinner slows to 2 s, decorative rings stop.

## Breakpoints

| Name | Width | What changes |
|---|---|---|
| laptop | ≤1240 | Station side panel narrows |
| tablet | ≤900 | Sidebar becomes a top bar; console nav wraps to two lines; KPI grid 4 → 2 columns; two-column forms → one |
| tabletSmall | ≤760 | Page padding 16; tables scroll sideways inside their card (never the page) |
| phone | ≤480 | Single column everywhere; buttons full width in forms |

Rule: at 390, 820 and 1440 px wide no page scrolls sideways. Tested on every screen.

## Themes

Dark is the default. Light is available on every app via the theme button. Use `color-scheme` per theme so native date pickers and scrollbars match. Store the choice per user (dashboards) or per device (customer pages).

## Client branding

One client colour replaces `--brand` on that client’s customer pages only. Compute `--on-brand` as black or white by contrast. The dashboards and the console always use iinovon green.
