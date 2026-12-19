# 06 · Validation, states and copy

## Validation rules

Validate on submit, then live on each field once it has an error. Focus the first invalid field. Messages appear under the field. Keep the exact wording below.

| Field | Rule | Message |
|---|---|---|
| Email (any) | Required, valid format | Enter your email / Enter a valid email address |
| Password (sign-in) | Required | Enter your password |
| New password | ≥12 chars, upper, lower, number, symbol; not one used before | The password doesn’t meet every rule below / Choose a password you haven’t used here |
| Confirm password | Same as new | The two passwords don’t match |
| Current password | Must match | That isn’t your current password |
| 6-digit code | 6 digits, current TOTP window | Enter the 6-digit code / That code didn’t work. Codes change every 30 seconds, so use the newest one. |
| Brand name (client) | Required | Enter the brand name |
| Client code | Required, 2–4 letters, unique | Enter a client code / Use 2–4 letters |
| Teammate name / email | Required; email unique in team | Enter their full name / Someone on the team already uses this email |
| Temporary password | Same rules as new password | Use 12+ characters with upper and lower case, a number and a symbol |
| User invite email | Not already a user | This email already has an account. Open it from the Users list instead |
| Product name | Required, ≤80 | Enter the product name |
| SKU | Required, ≤40, unique per client | Enter the SKU / Another product already uses this SKU |
| Batch code / quantity / prefix / date | All required | Enter a batch code / Enter a quantity / Enter a prefix / Choose a date |
| Role name | Required, ≤40, unique | Name the role / A role with this name already exists |
| Key batch code | Required, 2–12 letters or digits | Enter a key batch code / Use 2–12 letters or digits, no spaces |
| Station name / location | Required | Name the station / Say where the station is |
| Station token | Required, starts with `stn_` | Paste the token from the iinovon console / That isn’t a station token. It starts with stn_ |
| Station “How many” | Empty (= all left) or 1…left | Enter 1 to 9, or leave it empty for all left (number = tags left) |
| Station batch | Required | Choose a batch |
| Recovery codes saved | Must tick | Tick the box once you have saved the codes |
| Warranty name / mobile | Required; mobile 03xx xxxxxxx | Enter your name / Enter your mobile number |
| Report: where found | Required | Tell us where you found it |

## Business rules

| Rule | Value |
|---|---|
| Wrong passwords before pause | 5 in a row → paused 15 minutes; show tries left from the 3rd |
| Reset link | Works once, for 30 minutes |
| Invitation link | 7 days; resending cancels the older link |
| Session length (client) | 8 hours default; Settings: 1 / 8 / 24 hours |
| Recovery codes | 10 one-time codes, shown once |
| Two-factor | Always on for iinovon staff and Client admins; Settings can require it for all client users |
| Key batch size | Up to 10,000 tags |
| Customer result | Shown once per tap counter; reopened link → neutral “Tap again” page |
| Product delete | Blocked while it has tags or batches |
| Batch delete | Only when nothing is encoded |
| Client delete | Blocked while it has tags; typed-name confirm |
| Last Client admin | Can’t be removed, demoted or deactivated |
| Own permissions | Nobody can add access to their own role (blocked + logged) |
| Super Admin self | Can’t deactivate, delete or change own role |

## Screen states (every list and form)

| State | Pattern | Example screen |
|---|---|---|
| Loading | Skeleton rows / button spinner with verb | `X_UsersLoading`, `X_LoginLoading` |
| Empty (first run) | Title + one sentence + primary action | `X_EmptyProducts`, `X_UsersEmpty` |
| No results | “Nothing matches these filters.” + Clear all | Any list with filters |
| Error | What failed + Retry; filters kept | `X_UsersError`, `X_AuditError` |
| Success | Toast; for big steps a confirmation screen | `X_ResetDone`, `X_Sent` |
| Unsaved | Note + Discard + leave guard | `X_Settings`, `X_SA_Client` |
| No access | Explanation + way back; logged | `X_NoAccess` |
| Not found | 404 with ways out | `X_NotFound` |
| Session expired | Sign in again, return to the same page | `X_SessionExpired` |

## Copy rules

- Plain English, sentence case, no jargon. Buttons say the action (“Save theme”, “Deactivate”), never “OK/Submit” for real actions.
- Errors say what to do, not what went wrong in code.
- Dates: `16 Dec 2026, 14:59` (Pakistan time). Numbers with tabular figures.
- Customer pages: short sentences, no blame, always a next step.
- Never confirm whether an email has an account (forgot password, sign-in errors).
- The UI language is English only.

## Emails (templates in the Admin prototype)

| Email | Trigger | Screen |
|---|---|---|
| Invitation | User invited / invitation resent | `X_Email_Invite` |
| Password reset | Forgot password, admin forced reset | `X_Email_Reset` |
| Password changed | Any password change | `X_Email_Changed` |

Not designed yet: alert emails (each Not genuine tap, daily 9:00 summary). Use the same template.
