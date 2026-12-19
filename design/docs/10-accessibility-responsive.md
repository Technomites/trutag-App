# 10 · Accessibility and responsive behaviour

Target: **WCAG 2.1 AA** on all four apps. The prototypes were checked with an automated pass (contrast of every text node in both themes, labels on every field, overflow at 390/820/1440 px) plus manual keyboard checks. Keep them passing.

## Must keep

- Contrast: 4.5:1 for text, 3:1 for large text, control borders and focus rings, in dark **and** light. Use `--green-text` for green text, never `--brand` on light.
- **Not yet met by the prototype:** control borders (use `--control-border`, not `--line`) and the light-theme focus ring (use `--focus` = #3F7A2A). See docs/04.
- Never colour alone: results, statuses and errors always have text and/or an icon.
- Every input has a visible `<label>`. Hints and errors are linked with `aria-describedby`; invalid fields get `aria-invalid="true"`.
- Focus: visible 2 px ring (`:focus-visible`) on every control. Logical order: sidebar → page header actions → content.
- Dialogs: focus moves in, is trapped, Esc closes, focus returns to the trigger. `role="dialog"` + `aria-modal` + labelled title.
- Menus: `role="menu"`, arrow keys, Esc, disabled items stay focusable with their reason readable.
- Tables: `<th scope="col">`, sortable headers are buttons with `aria-sort`.
- Live feedback: toasts `role="status"`; form errors announced; loading uses `aria-busy`.
- Current page `aria-current="page"`; wizard `aria-current="step"`.
- Icon-only buttons have `aria-label`. Decorative SVGs (rings, arcs) are `aria-hidden`.
- Password eye toggle: `aria-pressed`, label "Show password" / "Hide password".
- Code inputs: `inputmode="numeric"`, `autocomplete="one-time-code"`. Sign-in fields: `autocomplete="username"` / `current-password`; new passwords `new-password`.
- Motion: respect `prefers-reduced-motion`.
- Language: `lang="en"`.

## Targets

- Phone layouts (customer pages, dashboards under 760 px): tap targets ≥44×44.
- Desktop dashboards: controls 40 px high (WCAG 2.1 AA has no size rule; 40 matches dense SaaS norms).

## Responsive

| App | Designed for | Behaviour |
|---|---|---|
| Super Admin console | 1280–1920 desktop | ≤900: sidebar becomes a top bar, nav wraps to two lines, KPIs 2 columns, theme and wizard go single column |
| Client dashboard | 1280–1920 desktop, usable on phone | Same as console; tables scroll sideways inside their card; phone examples `X_M_*`, `X_AdminPhone` |
| Customer pages | 360–430 phone | Single column, sticky bottom actions, works at 320; on desktop centred at 390 width |
| Encoding station | 1366–1920 on a factory PC | Side panel narrows ≤1240; not meant for phones |

No page may scroll sideways at 390, 820 or 1440 px.
