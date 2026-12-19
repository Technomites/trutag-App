# 03 · User flows

Each flow lists the steps as built in the prototype, with click counts, then the rules the implementation must keep. Screen IDs refer to `02-screens.md`.

## Super Admin

### F1 · Sign in (console)
`X_SA_Login` → `X_SA_Code` → `X_SA_Overview` · 2 clicks
- Two-factor is always on for staff. There is no "remember this device" for staff.
- 5 wrong passwords in a row → sign-in for that email pauses 15 minutes. Show tries left from the 3rd wrong try.
- No self-service reset. "Forgot your password?" tells them another Super Admin sends the reset link from iinovon team.
- Lost phone: another Super Admin resets their two-factor.

### F2 · Onboard a client
`X_SA_Overview` → Onboard client → `X_NewClient` (Brand → Theme → Client admin → Review) → Create → `X_SA_Client` · 5 clicks
- Step 1 Brand: brand name (required), client code (2–4 letters, unique, upper-cased), website (optional).
- Step 2 Theme: logo upload (PNG/SVG/JPG), colour picker + hex field kept in sync, live preview of a customer result page. **Skip, use iinovon theme** jumps to step 3 with defaults.
- Step 3 Client admin: full name + email (required). They get an invitation email (7-day link) and set their own password and two-factor.
- Step 4 Review: summary; steps above can be reopened from the step list.
- Nothing is saved until **Create**. After create: audit entries "Client onboarded" and "Client admin invited", toast, land on the client page.

### F3 · Change a client’s theme
`X_Clients` → client name → `X_SA_Client` → edit logo/colour → Save theme · 3 clicks
- Save is disabled until something changes. When changed: note reads "Unsaved changes. Customers still see the saved theme." and Discard appears.
- Leaving the page with unsaved changes opens a confirm dialog ("Leave without saving").
- Saving writes "Theme changed" (old → new colour) to the console audit and applies on the customer’s next tap.

### F4 · Open a client’s dashboard (full access)
Clients row menu → Open dashboard (full access) · 2 clicks
- Opens the client dashboard with a sticky amber **staff banner**: who they are, full access, everything is logged, "Back to console".
- Every action in that session is written to **both** the console audit and the client’s own audit trail, with the actor marked "iinovon Super Admin".

### F5 · Manage the iinovon team
`X_SA_Team` → Add teammate → dialog → Add · 3 clicks
- Fields: full name, email (unique in team), role (Operator / Super Admin), temporary password (pre-generated, 12+ chars with upper, lower, number, symbol). **They must change it at first sign-in.**
- Row menu: Edit · Send password reset (not for self or inactive) · Deactivate/Activate (confirm) · Delete (confirm). A Super Admin can’t deactivate, delete or change the role of themselves.
- Deactivated: signed out at once, can’t sign in to console or station.

### F6 · Read the console audit trail
`X_SA_Audit` → Filters → choose · 3 clicks
- Columns: When, Who, Action, Area, Detail, IP. Filters: Person (built from real names), Action, Area, Date range. Entries can’t be edited or deleted. Exporting is itself logged.

## Client admin

### F7 · Sign in / invitation / reset
- Sign in: email + password → code (if two-factor on) → Overview. Required two-factor for Client admin; Settings can require it for everyone.
- Invitation: email link (7 days; resending cancels the older link) → set password → set up authenticator (QR + code) → save 10 recovery codes (must tick "stored") → dashboard. Status is *Invited* until all three steps are done.
- Forgot password: always shows the same "check your email" message (no account enumeration). Reset link works once, for 30 minutes. After reset, all other sessions end and a "password changed" email is sent.
- Session ends after 8 hours by default (Settings: 1 / 8 / 24 hours).

### F8 · New product → its batch
`X_Products` → New product → fill → Create → toast **Make a batch** → `X_Batches` with form open and product preselected → Create batch · 3 clicks
- Product: name (≤80, required), SKU (≤40, required, unique per client), GTIN, category, product URL, custom details (label/value rows).
- A product with tags or batches can’t be deleted: Delete opens a dialog explaining why. Duplicate makes a copy that needs its own SKU ("Another product already uses this SKU").
- Batch: product, batch code, quantity, serial prefix, made-on date; the serial range preview updates live (e.g. IIN-000011 to IIN-000060).

### F9 · Create a key batch
`X_KeyBatches` → New key batch → code + label type → Create · 2 clicks
- Code: 2–12 letters or digits, goes into every tag’s link. Label type: NTAG 424 DNA plain label, or NTAG 424 DNA TagTamper seal loop. Up to 10,000 tags per key batch.
- Keys are generated on the server and never leave it. The encoding station requests one tag’s keys at a time; iinovon logs every request.

### F10 · Invite a user and set their role
`X_Users` → Invite user → name, email, optional phone, role → Send · 3 clicks
- The admin never types or sees a password. Email already in use → "This email already has an account. Open it from the Users list instead".
- Row menu (depends on status): Change role · Resend invitation · Cancel invitation · Force password reset · Sign out of all devices · Suspend · Unlock now · Deactivate · Reactivate · Delete user. Bulk: Resend invitation, Sign out everywhere.
- Nobody can add access to their own role; the attempt is blocked and logged.
- Roles: New role → name (unique, ≤40), permission matrix, data scope → Save → review dialog of what changes for whom.

### F11 · Alerts and audit
Overview banner "Needs a look" → `X_Alerts` → Mark checked · 2 clicks
- Alerts: Not genuine taps and reused links. Open / Checked tabs, filters, bulk mark checked.
- Audit trail: every create/edit/delete/sign-in, with a drawer showing before → after values.

## Operator (encoding station)

### F12 · Start a session
`X_St_SignIn` (email, password, 6-digit code) → `X_St_Idle` → choose **client · batch**, how many (empty = all left), reader → Load batch → `X_St_Ready` · 2 clicks
- The PC must hold a valid station token. If iinovon revoked it: `X_St_Revoked` → paste new token (starts with `stn_`) → Connect station → sign-in.
- Batch options always show the **client name first** so an operator can’t encode the wrong client’s tags.

### F13 · Encode tags
Start → put one tag on the reader → 6 steps: Read UID → Write link → Signed link → Change keys → Lock → Test read → saved → next serial.
- During a tag, only "Pause after this tag" is available; other controls unlock when the tag is saved.
- **Set aside**: a tag that isn’t blank or fails a step is rejected; nothing on it was changed; its serial is kept for the next tag.
- **Reader lost**: encoding stops; set aside the tag on the reader; plug in; Try again.
- **Connection lost**: nothing is encoded without the server; retry.
- Finish batch → summary; session log shows every serial with saved / set aside.

## Customer

### F14 · Tap and read the result
Tap tag → result page (`X_Verify_Genuine` / `X_Verify_NotGenuine` / `X_Verify_Reused`) · 0 clicks
- A result is shown **once** per tap counter. Reopening the same link shows the neutral `X_Verify_TapAgain` page.
- Not genuine: a link no TRUTAG tag made, or a failed CMAC. Link already used: counter not higher than the last one seen.
- Footer on every page: "Real results only come from verify.iinovontrutag.com".

### F15 · Register warranty / report
Genuine → Register warranty → form → submit → `X_Sent` · 2 clicks. Report → reason, where found, optional mobile → `X_ReportSent` · 2 clicks.
- Mobile number format 03xx xxxxxxx (Pakistan). Only used for this warranty.
- How to check (`X_Help`) has a Back link to the result the customer came from.
