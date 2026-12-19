# 11 · Open questions and known gaps

Decide these before or during build. Each one changes what the developer writes.

## Decisions needed from iinovon

| # | Question | Why it matters | Current prototype |
|---|---|---|---|
| 1 | What does “4 taps since 12 Dec” on the Genuine page mean to a customer? | A customer may read it as “4 other people checked this, so it may be second-hand”. | Shows total taps; client can hide it in Settings |
| 2 | Teammates: temporary password or email invite? | With a temporary password the Super Admin knows the new person’s password. | Temporary password, must change at first sign-in |
| 3 | Should client admins be notified when iinovon opens their dashboard? | Trust in “full access”. | Banner + audit only |
| 4 | Can a client admin be removed from the console (not only invited/resent)? | Offboarding. | Not designed |
| 5 | Which warranty fields are required? | Data quality vs. completion rate. | Name + mobile required; city, date, shop optional |
| 6 | What should the station tell the operator to do when the connection drops mid-tag? | The tag may be half-written. | “Set the tag aside”, retry |
| 7 | Difference between *Suspended* and *Deactivated* users? | Both block sign-in. | Suspended = temporary, can be lifted; Deactivated = left the company |
| 8 | Final SVG of the iinovon TRUTAG logo | Prototype uses a redrawn SVG. | Redrawn |
| 9 | Session length for console staff | Not set. | Suggest 8 h + re-auth for sensitive actions |
| 10 | Can a Super Admin pause a client (status Paused)? | Shown as a filter value only. | Not designed |

## Not built in the prototype (must be built for real)

- File downloads: CSV/PDF exports, Export batch log, recovery codes Download/Print, tap history download. The artifact viewer blocks downloads, so these show a toast.
- Import products from spreadsheet.
- Alert emails (each Not genuine tap, daily summary at 9:00 Pakistan time).
- Real reader integration (PC/SC) and NTAG 424 DNA personalisation on the station.
- Real charts/period data on overviews.

## Accessibility fixes to make in the build

- Control borders to `--control-border` (≥3:1). The prototype uses `--line` (1.3–1.5:1).
- Light-theme focus ring to #3F7A2A. The prototype uses #66B846 (2.3:1).

## Prototype-only behaviour to drop

- Pre-filled demo credentials and passwords.
- The “☰” prototype navigator (top-left) and screen-jump menu.
- Sample data and fixed dates (16 Dec 2026).
