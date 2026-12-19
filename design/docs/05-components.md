# 05 · Components

Every component listed here exists in the prototypes. The Design system screen (`TRUTAG Signal - Admin.html#X_DesignSystem`) shows each one with its states. Build these once and reuse them in all four apps.

States column legend: D default · H hover · F focus-visible · P pressed · Dis disabled · L loading · E error · S selected.

## Actions

| Component | Variants | States | Notes |
|---|---|---|---|
| Button | Primary (green fill), Secondary (outline), Danger (red outline, transparent fill), Text link button | D H F P Dis L | Uppercase 13–14/700. Height 40 (48 large). Loading: spinner + verb ("Saving…"), button keeps width, `aria-busy="true"`. Disabled: 45% opacity, `cursor:not-allowed`, plus a reason nearby when it isn’t obvious. Max one primary per view. |
| Icon button | Theme toggle, row menu ⋯, close ✕ | D H F P | 40×40 minimum, `aria-label` required. |
| Row menu | List of actions, danger last | D H F, disabled item with hint | `role="menu"`, arrow keys move, Esc closes and returns focus. Disabled items show why ("Activate them first."). |
| Inline row action | Underlined text button ("Resend invitation") | D H F | Only on the rows that need it. |

## Inputs

| Component | Notes |
|---|---|
| Text / email / tel / number | Border `--control-border` (not `--line`). Label above (13/500), hint below (12, muted), error below in danger with ! icon; `aria-invalid` + `aria-describedby`. Height 40–44. |
| Password | Eye toggle to show/hide on **every** password field (`aria-pressed`, label "Show password"). New-password fields show a live rule checklist: 12+ characters, upper case, lower case, number, symbol. |
| 6-digit code | One field, `inputmode="numeric"`, `autocomplete="one-time-code"`, shows as "000 000", accepts paste with space. |
| Select | Native select styled to match. |
| Date | Native date input; `color-scheme` per theme so the icon isn’t black on dark. |
| Colour | Native colour swatch + hex text field kept in sync; invalid hex shows an error, keeps the old colour. |
| Logo upload | File input (PNG/SVG/JPG) + preview + "Use iinovon logo" reset. |
| Checkbox / radio | 20 px, full row is the hit area. Role picker uses radio *cards* (name + what they can do). |
| Search | Leading magnifier icon, placeholder says what it searches ("Name or email"). |

## Lists and data

| Component | Notes |
|---|---|
| List toolbar | Search + **Filters** button (shows count of active filters) → panel with selects, "at least" numbers, date from/to, Clear all. Count line: "3 of 10 rows". Filters apply instantly. |
| Table | Sticky header (11/700 uppercase), 14 px cells, row hover `--raised`, sortable headers (`aria-sort`), checkbox column for bulk where needed, row menu last column. Long tables scroll sideways inside the card only. |
| Bulk bar | Appears when rows are selected: "2 selected" + actions. |
| Pagination | Previous / Next, disabled at the ends, with a row count. |
| Status pill | Active, Invited, Suspended, Locked, Deactivated, Inactive, Open, Checked, Revoked. Always text + colour, never colour alone. |
| KPI card | Label, sub-label, big number (40/300). 4 per row, 2 on tablet. |
| Empty state | Title, one sentence, primary action ("Add your first product"). |
| No-results state | "Nothing matches these filters." + Clear all. |
| Loading | Skeleton rows on first load (~500 ms); `aria-busy` on the table. |
| Error state | What failed + Retry. Keeps filters. |
| Detail drawer | Audit entry: before → after table, who, IP, device. Esc closes. |
| Permission matrix | Modules × actions checkboxes, column and row "all" toggles, locked role shows read-only. |

## Feedback

| Component | Notes |
|---|---|
| Toast | Bottom centre, 2.6 s; with an action ("Undo", "Make a batch") 6 s. `role="status"`. One at a time. |
| Banner | Info, success, warning, danger. Inline at the top of a form or page, with icon. |
| Confirm dialog | Title as a question, one sentence of consequence, danger button names the action ("Deactivate"), Cancel. Focus trapped, Esc = Cancel. |
| Typed confirm | Deleting a client asks to type its name. |
| Unsaved-changes guard | Save bar or note "Unsaved changes…" + Discard; leaving the page asks first. Used in client Settings and console Theme. |
| Staff banner | Sticky amber bar at the top of a client dashboard opened by iinovon staff, with "Back to console". |

## Navigation and layout

| Component | Notes |
|---|---|
| Sidebar (dashboards) | Logo, context label (client name / "iinovon console"), grouped nav with icons, alert count badge, account button (avatar + name + role) with menu (My profile, Change password, Sign out), theme toggle. Current page: `aria-current="page"`. ≤900 px it becomes a top bar. |
| Page header | Back link (when nested), h1, one-line description, actions right. |
| Tabs | Underline tabs (My profile · Password · Security). |
| Wizard steps | Numbered list; done = ✓ and reopenable; current `aria-current="step"`; future locked until the current step is valid; optional step has Skip. |
| Phone frame | Customer pages are designed at 390 px. |
| Station layout | Top status bar (reader, keys, operator), big state area left, control panel right. |

## Customer pages

| Component | Notes |
|---|---|
| Result header | Full-width colour block (Genuine / Not genuine / Link already used), eyebrow "TRUTAG checked this tag", 52/700 headline, one-line meaning. |
| Product facts | Two-column label/value grid; tap count with "taps since <date>". |
| Bottom actions | Primary + secondary, sticky at the bottom, 52 high. |
| Trust footer | "Real results only come from verify.iinovontrutag.com · How to check". |
