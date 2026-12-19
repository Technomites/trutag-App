# 02 · Screen inventory

Every screen in the four prototypes, with its screenshot. Open the prototype at `prototypes/<file>#<Screen ID>` to click through it.
**89 screens** in total. Screens named “Flow · …”, “Email · …”, “… · loading/empty/error” and “Phone · …” are reference states, not separate routes.

## 1. Super Admin console (iinovon staff)

Prototype: `prototypes/TRUTAG Signal - Super Admin.html` · 11 screens

| # | Screen ID | Name | What it does | Screenshot |
|---|---|---|---|---|
| 1 | `X_SA_Login` | Console · sign in | Email + password for iinovon staff. Wrong password shows inline error; 5 wrong in a row pauses sign-in 15 min. | [desktop](../screens/1-super-admin/01-SA_Login.png) |
| 2 | `X_SA_Code` | Console · sign-in code | 6-digit authenticator code (always required for staff). Way back to sign-in; lost-phone note. | [desktop](../screens/1-super-admin/02-SA_Code.png) |
| 3 | `X_SA_Overview` | Console overview | 4 KPIs (clients, tags, taps, open alerts), filterable client health table, encoding summary. | [desktop](../screens/1-super-admin/03-SA_Overview.png) |
| 4 | `X_Clients` | Clients | All clients with code, products, batches, tags, taps, users. Search + filters. Row menu: theme & admins, open dashboard, edit, delete. | [desktop](../screens/1-super-admin/04-Clients.png) |
| 5 | `X_NewClient` | New client | 4-step onboarding wizard: Brand → Theme (logo, colour, live preview, Skip) → Client admin → Review. Nothing is created before the last step. | [desktop](../screens/1-super-admin/05-NewClient.png) |
| 6 | `X_SA_Client` | Client · theme and admins | One client: counts, Theme (logo + colour with unsaved-changes guard), Client admins (invite, resend), Open dashboard with full access, edit/delete. | [desktop](../screens/1-super-admin/06-SA_Client.png) |
| 7 | `X_Stations` | Stations | Encoding stations (PCs) with status; key requests log. Add or revoke a station. | [desktop](../screens/1-super-admin/07-Stations.png) |
| 8 | `X_AddStation` | Add station | Name + location, then a one-time station token is shown once. | [desktop](../screens/1-super-admin/08-AddStation.png) |
| 9 | `X_SA_Team` | iinovon team | iinovon staff (Super Admin / Operator). Add with temporary password, edit, activate/deactivate, send reset, delete. Filters. | [desktop](../screens/1-super-admin/09-SA_Team.png) |
| 10 | `X_SA_Audit` | Console audit trail | Read-only log of every console action, with Person/Action/Area/date filters and CSV export. | [desktop](../screens/1-super-admin/10-SA_Audit.png) |
| 11 | `X_SA_Profile` | My profile and password | Own details and change password on one page, inside the console layout. | [desktop](../screens/1-super-admin/11-SA_Profile.png) |

## 2. Client admin dashboard (each brand)

Prototype: `prototypes/TRUTAG Signal - Admin.html` · 60 screens

| # | Screen ID | Name | What it does | Screenshot |
|---|---|---|---|---|
| 1 | `X_Login` | Sign in | Brand user sign-in. Prefilled demo credentials. | [desktop](../screens/2-client-admin/01-Login.png) |
| 2 | `X_LoginError` | Sign in · wrong password | Wrong password state with tries left. | [desktop](../screens/2-client-admin/02-LoginError.png) |
| 3 | `X_LoginLoading` | Sign in · checking | Button busy state while checking. | [desktop](../screens/2-client-admin/03-LoginLoading.png) |
| 4 | `X_LoginLocked` | Sign in · paused after 5 tries | Sign-in paused 15 minutes after 5 wrong tries; reset link offered. | [desktop](../screens/2-client-admin/04-LoginLocked.png) |
| 5 | `X_TwoFactor` | Sign-in code | 6-digit code step. | [desktop](../screens/2-client-admin/05-TwoFactor.png) |
| 6 | `X_Forgot` | Forgot password | Request a reset link (no account enumeration). | [desktop](../screens/2-client-admin/06-Forgot.png) |
| 7 | `X_ForgotSent` | Forgot password · check your email | Neutral “check your email” confirmation. | [desktop](../screens/2-client-admin/07-ForgotSent.png) |
| 8 | `X_Reset` | Reset password · new password | New password with live rule checklist. | [desktop](../screens/2-client-admin/08-Reset.png) |
| 9 | `X_ResetDone` | Reset password · done | Password changed; other sessions signed out. | [desktop](../screens/2-client-admin/09-ResetDone.png) |
| 10 | `X_ResetExpired` | Reset password · link expired | Link older than 30 min or already used; send a new one. | [desktop](../screens/2-client-admin/10-ResetExpired.png) |
| 11 | `X_SetPassword` | Invitation · set your password | Invitation step 1: choose password. | [desktop](../screens/2-client-admin/11-SetPassword.png) |
| 12 | `X_TwoFactorSetup` | Set up two-factor sign-in | Invitation step 2: scan QR, enter code. | [desktop](../screens/2-client-admin/12-TwoFactorSetup.png) |
| 13 | `X_Recovery` | Recovery codes | Invitation step 3: 10 one-time recovery codes; must confirm saved. | [desktop](../screens/2-client-admin/13-Recovery.png) |
| 14 | `X_SessionExpired` | Session expired | Signed out after session limit; sign in again. | [desktop](../screens/2-client-admin/14-SessionExpired.png) |
| 15 | `X_SignedOut` | Signed out | Signed-out confirmation. | [desktop](../screens/2-client-admin/15-SignedOut.png) |
| 16 | `X_Flow_Auth` | Flow · sign-in and reset | Flow diagram: sign-in, lockout and reset paths. | [desktop](../screens/2-client-admin/16-Flow_Auth.png) |
| 17 | `X_M_Login` | Phone · sign in | Phone layout of sign-in. | [desktop](../screens/2-client-admin/17-M_Login.png) |
| 18 | `X_M_Code` | Phone · sign-in code | Phone sign-in code. | [desktop](../screens/2-client-admin/18-M_Code.png) |
| 19 | `X_M_Forgot` | Phone · forgot password | Phone forgot password. | [desktop](../screens/2-client-admin/19-M_Forgot.png) |
| 20 | `X_M_ForgotSent` | Phone · check your email | Phone check-your-email. | [desktop](../screens/2-client-admin/20-M_ForgotSent.png) |
| 21 | `X_M_Reset` | Phone · new password | Phone new password. | [desktop](../screens/2-client-admin/21-M_Reset.png) |
| 22 | `X_M_ResetDone` | Phone · password changed | Phone password changed. | [desktop](../screens/2-client-admin/22-M_ResetDone.png) |
| 23 | `X_M_ResetExpired` | Phone · link expired | Phone link expired. | [desktop](../screens/2-client-admin/23-M_ResetExpired.png) |
| 24 | `X_M_Profile` | Phone · my profile | Phone my profile. | [desktop](../screens/2-client-admin/24-M_Profile.png) |
| 25 | `X_Email_Reset` | Email · password reset | Email template: password reset. | [desktop](../screens/2-client-admin/25-Email_Reset.png) |
| 26 | `X_Email_Changed` | Email · password changed | Email template: password changed. | [desktop](../screens/2-client-admin/26-Email_Changed.png) |
| 27 | `X_Email_Invite` | Email · invitation | Email template: invitation (7-day link). | [desktop](../screens/2-client-admin/27-Email_Invite.png) |
| 28 | `X_Overview` | Signal · Overview | Client home: period switch, KPIs, “Needs a look” alerts, live taps, New batch. | [desktop](../screens/2-client-admin/28-Overview.png) |
| 29 | `X_Products` | Products | Product list with tags/taps; row menu edit, duplicate, delete. | [desktop](../screens/2-client-admin/29-Products.png) |
| 30 | `X_ProductEdit` | Edit product | Create/edit product: name, SKU, GTIN, category, URL, custom details; delete only when it has no tags. | [desktop](../screens/2-client-admin/30-ProductEdit.png) |
| 31 | `X_Batches` | Signal · Batches | Batches list + inline New batch form (product, code, qty, prefix, date, serial range preview). | [desktop](../screens/2-client-admin/31-Batches.png) |
| 32 | `X_Tags` | Tags | Every encoded tag; filters; open tag. | [desktop](../screens/2-client-admin/32-Tags.png) |
| 33 | `X_TagDetail` | Tag IIN-000001 | One tag: UID, batch, taps with counter and result, warranty, void tag. | [desktop](../screens/2-client-admin/33-TagDetail.png) |
| 34 | `X_Scans` | Scans | Every tap, newest first; filters; CSV. | [desktop](../screens/2-client-admin/34-Scans.png) |
| 35 | `X_Alerts` | Alerts | Open/checked alerts (Not genuine, link reused); mark checked singly or in bulk. | [desktop](../screens/2-client-admin/35-Alerts.png) |
| 36 | `X_Users` | Users | Users table: sort, filter, bulk actions, row menu (role, suspend, reset, sign out, deactivate). | [desktop](../screens/2-client-admin/36-Users.png) |
| 37 | `X_AddUser` | Invite user | Invite: name, email, optional phone, role. Admin never sets a password. | [desktop](../screens/2-client-admin/37-AddUser.png) |
| 38 | `X_UserDetail` | User detail | Profile, role, status, sign-in history, sessions, password history. | [desktop](../screens/2-client-admin/38-UserDetail.png) |
| 39 | `X_UsersLoading` | Users · loading | Skeleton state. | [desktop](../screens/2-client-admin/39-UsersLoading.png) |
| 40 | `X_UsersEmpty` | Users · empty | Empty state with invite CTA. | [desktop](../screens/2-client-admin/40-UsersEmpty.png) |
| 41 | `X_UsersError` | Users · error | Load error with retry. | [desktop](../screens/2-client-admin/41-UsersError.png) |
| 42 | `X_Flow_Invite` | Flow · user invitation | Flow diagram: invitation lifecycle. | [desktop](../screens/2-client-admin/42-Flow_Invite.png) |
| 43 | `X_Roles` | Roles | Roles list; built-in and custom roles; who has each. | [desktop](../screens/2-client-admin/43-Roles.png) |
| 44 | `X_RoleEdit` | Role · edit permissions | Permission matrix (module × action), data scope, review dialog on save. | [desktop](../screens/2-client-admin/44-RoleEdit.png) |
| 45 | `X_Flow_Role` | Flow · role creation | Flow diagram: role creation. | [desktop](../screens/2-client-admin/45-Flow_Role.png) |
| 46 | `X_NoAccess` | No access | What a user sees opening a page their role can’t; attempt is logged. | [desktop](../screens/2-client-admin/46-NoAccess.png) |
| 47 | `X_Audit` | Audit trail | Client audit trail with filters and change drawer (before/after). | [desktop](../screens/2-client-admin/47-Audit.png) |
| 48 | `X_AuditLoading` | Audit trail · loading | Skeleton state. | [desktop](../screens/2-client-admin/48-AuditLoading.png) |
| 49 | `X_AuditError` | Audit trail · error | Load error with retry. | [desktop](../screens/2-client-admin/49-AuditError.png) |
| 50 | `X_Profile` | My profile | My profile: name, email (change needs confirmation), phone. | [desktop](../screens/2-client-admin/50-Profile.png) |
| 51 | `X_ChangePassword` | My profile · change password | Current + new password with rules. | [desktop](../screens/2-client-admin/51-ChangePassword.png) |
| 52 | `X_Security` | My profile · security | Two-factor status, move to new phone, recovery codes, sessions. | [desktop](../screens/2-client-admin/52-Security.png) |
| 53 | `X_Flow_Password` | Flow · password change | Flow diagram: password change. | [desktop](../screens/2-client-admin/53-Flow_Password.png) |
| 54 | `X_DesignSystem` | Design system | Live design system: tokens, type, every component and state. | [desktop](../screens/2-client-admin/54-DesignSystem.png) |
| 55 | `X_KeyBatches` | Key batches | Key batches (one per production run, up to 10,000 tags). | [desktop](../screens/2-client-admin/55-KeyBatches.png) |
| 56 | `X_NewKeyBatch` | New key batch | Key batch code (2–12 letters/digits) + label type (NTAG 424 DNA plain / TagTamper). | [desktop](../screens/2-client-admin/56-NewKeyBatch.png) |
| 57 | `X_Settings` | Settings | Branding (read-only, set by iinovon), verify page options, alert emails, sign-in policy. Save bar with unsaved guard. | [desktop](../screens/2-client-admin/57-Settings.png) |
| 58 | `X_NotFound` | Not found | 404 with ways out. | [desktop](../screens/2-client-admin/58-NotFound.png) |
| 59 | `X_EmptyProducts` | Products · empty | First-run empty products state. | [desktop](../screens/2-client-admin/59-EmptyProducts.png) |
| 60 | `X_AdminPhone` | Overview · phone | Overview on a phone. | [desktop](../screens/2-client-admin/60-AdminPhone.png) |

## 3. Customer pages (after a tap)

Prototype: `prototypes/TRUTAG Signal - Public pages.html` · 9 screens

| # | Screen ID | Name | What it does | Screenshot |
|---|---|---|---|---|
| 1 | `X_Verify_Genuine` | Verify · Genuine | Result: Genuine. Product facts, tap count, Register warranty, Report. | [desktop](../screens/3-customer-pages/01-Verify_Genuine.png) · [phone](../screens/3-customer-pages/01-Verify_Genuine-phone.png) |
| 2 | `X_Verify_NotGenuine` | Verify · Not genuine | Result: Not genuine. What to do now, Report. | [desktop](../screens/3-customer-pages/02-Verify_NotGenuine.png) · [phone](../screens/3-customer-pages/02-Verify_NotGenuine-phone.png) |
| 3 | `X_Verify_Reused` | Verify · Link already used | Result: link already used (copied link). Tap the tag itself. | [desktop](../screens/3-customer-pages/03-Verify_Reused.png) · [phone](../screens/3-customer-pages/03-Verify_Reused-phone.png) |
| 4 | `X_Verify_TapAgain` | Verify · Tap again | Neutral page when a result link is reopened. | [desktop](../screens/3-customer-pages/04-Verify_TapAgain.png) · [phone](../screens/3-customer-pages/04-Verify_TapAgain-phone.png) |
| 5 | `X_Warranty` | Register warranty | Warranty form: name, mobile (03xx), optional city, date, shop. | [desktop](../screens/3-customer-pages/05-Warranty.png) · [phone](../screens/3-customer-pages/05-Warranty-phone.png) |
| 6 | `X_Report` | Report a problem | Report: reason, where found, optional mobile. | [desktop](../screens/3-customer-pages/06-Report.png) · [phone](../screens/3-customer-pages/06-Report-phone.png) |
| 7 | `X_Sent` | Warranty registered | Warranty registered confirmation. | [desktop](../screens/3-customer-pages/07-Sent.png) · [phone](../screens/3-customer-pages/07-Sent-phone.png) |
| 8 | `X_ReportSent` | Report sent | Report sent confirmation. | [desktop](../screens/3-customer-pages/08-ReportSent.png) · [phone](../screens/3-customer-pages/08-ReportSent-phone.png) |
| 9 | `X_Help` | How to check a product | How to check a product + what results mean. Back to the result. | [desktop](../screens/3-customer-pages/09-Help.png) · [phone](../screens/3-customer-pages/09-Help-phone.png) |

## 4. Encoding station (iinovon operators)

Prototype: `prototypes/TRUTAG Signal - Encoding station.html` · 9 screens

| # | Screen ID | Name | What it does | Screenshot |
|---|---|---|---|---|
| 1 | `X_St_SignIn` | Station · sign in | Operator email, password, 6-digit code. Station token already on this PC. | [desktop](../screens/4-encoding-station/01-St_SignIn.png) |
| 2 | `X_St_Revoked` | Station · revoked | Station turned off by iinovon; paste a new station token. | [desktop](../screens/4-encoding-station/02-St_Revoked.png) |
| 3 | `X_St_Idle` | Station · no batch | Choose client · batch, how many, reader. Load batch. | [desktop](../screens/4-encoding-station/03-St_Idle.png) |
| 4 | `X_St_Ready` | Station · ready | Next serial, 6 encoding steps, counters. Start / Finish batch. | [desktop](../screens/4-encoding-station/04-St_Ready.png) |
| 5 | `X_St_Encoding` | Station · encoding | Tag in progress; step progress; Pause after this tag. | [desktop](../screens/4-encoding-station/05-St_Encoding.png) |
| 6 | `X_St_Saved` | Station · saved | Tag saved; next serial. | [desktop](../screens/4-encoding-station/06-St_Saved.png) |
| 7 | `X_St_SetAside` | Station · set aside | Tag rejected (not blank etc.); serial kept for next tag. | [desktop](../screens/4-encoding-station/07-St_SetAside.png) |
| 8 | `X_St_ReaderLost` | Station · reader not found | Reader unplugged; set tag aside, plug in, Try again. | [desktop](../screens/4-encoding-station/08-St_ReaderLost.png) |
| 9 | `X_St_Offline` | Station · connection lost | Server unreachable; nothing encoded without the server; retry. | [desktop](../screens/4-encoding-station/09-St_Offline.png) |

