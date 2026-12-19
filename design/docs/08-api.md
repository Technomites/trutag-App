# 08 · API (proposed)

REST over HTTPS, JSON. These endpoints cover every action in the prototypes. Three separate auth realms: **console** (staff), **client** (client users), **station** (station token + operator session). Customer pages need no auth.

Conventions: list endpoints take `?q=&filter[x]=&from=&to=&sort=&page=`; errors return `{ "error": { "code": "...", "field": "...", "message": "<exact copy from 06>" } }`; every write returns the saved object and writes an audit entry.

## Console (`/console/api`, staff only)

| Method | Path | Does |
|---|---|---|
| POST | /auth/sign-in | email + password → needs_code |
| POST | /auth/code | TOTP → session |
| POST | /auth/sign-out | |
| GET | /overview | KPIs + client health rows |
| GET / POST | /clients | list / create (brand, code, website, theme, first client admin) |
| GET / PATCH / DELETE | /clients/:id | detail / edit name+code / delete (blocked if tags) |
| PUT | /clients/:id/theme | colour + logo (multipart) |
| GET / POST | /clients/:id/admins | list / invite client admin |
| POST | /clients/:id/admins/:uid/resend | resend invitation |
| POST | /clients/:id/staff-session | open dashboard with full access → short-lived client session flagged `staff_access` |
| GET / POST | /stations | list / add (returns token **once**) |
| PATCH / POST | /stations/:id, /stations/:id/revoke | rename / revoke |
| GET | /stations/key-requests | log |
| GET / POST | /team | list / add (temporary password, must change) |
| PATCH / DELETE | /team/:id | edit / delete |
| POST | /team/:id/activate, /deactivate, /send-reset | |
| GET | /audit | console audit, filters, `?format=csv` |
| GET / PATCH | /me | profile |
| POST | /me/password | change password |

## Client (`/api`, client users; scoped to the session’s client)

| Method | Path | Does |
|---|---|---|
| POST | /auth/sign-in, /auth/code, /auth/sign-out | |
| POST | /auth/forgot | always 202, same response for unknown emails |
| POST | /auth/reset | token + new password |
| GET / POST | /auth/invitation/:token, /auth/invitation/:token/accept | set password → TOTP setup → recovery codes |
| GET | /overview?period=7d|30d|90d | |
| GET / POST | /products | |
| GET / PATCH / DELETE | /products/:id | delete blocked with tags/batches |
| POST | /products/:id/duplicate | |
| GET / POST | /batches | |
| PATCH / DELETE | /batches/:id | delete only if nothing encoded |
| GET | /tags, /tags/:serial, /tags/:serial/taps | |
| POST | /tags/:serial/void | |
| GET | /scans | `?format=csv` |
| GET | /alerts | |
| POST | /alerts/check | ids[] |
| GET / POST | /users | list / invite |
| GET / PATCH | /users/:id | role, status |
| POST | /users/:id/resend, /cancel-invite, /force-reset, /sign-out-all, /suspend, /unlock, /deactivate, /reactivate | |
| DELETE | /users/:id | |
| GET / POST | /roles | |
| PATCH / DELETE | /roles/:id | permissions, scope; locked/built-in rules |
| GET / POST | /key-batches | |
| GET | /audit, /audit/:id | `?format=csv` |
| GET / PATCH | /settings | branding fields read-only here |
| GET / PATCH | /me; POST /me/password; GET /me/sessions; DELETE /me/sessions/others; POST /me/2fa/move; POST /me/recovery-codes | |

## Station (`/station/api`)

| Method | Path | Does |
|---|---|---|
| POST | /connect | station token → station identity (stored on the PC) |
| POST | /sign-in | operator email + password + code (+ station token) |
| GET | /batches | open batches of **all** clients, each with client name |
| POST | /runs | load batch + how many → run |
| POST | /runs/:id/next | reserve next serial |
| POST | /runs/:id/keys | one tag’s keys for the reserved serial (logged as key_request) |
| POST | /runs/:id/result | saved / set_aside with UID and step reached |
| POST | /runs/:id/finish | |

The station app talks to the USB reader locally (PC/SC). Keys arrive per tag over TLS, are used once, and are wiped from memory after the tag is locked.

## Customer (`verify.iinovontrutag.com`)

| Method | Path | Does |
|---|---|---|
| GET | /t/:keyBatch?picc=…&cmac=… | the tap link: verify SUN/CMAC, counter > last → render result once, then redirect to a neutral URL |
| POST | /warranty | tag + form |
| POST | /report | form |
| GET | /help | static |
