# TRUTAG Signal · implementation contract

This file is the single agreement between the backend (`server/`), the web app (`web/`) and the
desktop Encoding Station (`station/`). Design source of truth: `design/docs/*.md`, `design/tokens.css`,
and the prototypes in `../TRUTAG-Signal-developer-handoff/TRUTAG-Signal-handoff/prototypes/`
(screenshots in `.../screens/`). If code and this file disagree, fix the code.

## Stack and ports

| Part | Tech | Port |
|---|---|---|
| MySQL 8 (private dev instance, `npm run db`) | `server/db/data`, db `trutag_signal` | 3308 |
| API | Node 22+ (ESM, plain JS), Express 5, mysql2/promise, zod | 4200 |
| Web | Next.js 16 App Router, TypeScript, React 19, no CSS framework (CSS vars from tokens) | 3100 |
| Station | Electron desktop app (Windows first), plain HTML/CSS/JS renderer | — |
| Shared | `packages/ntag424` (CommonJS-free ESM, pure Node crypto): AES-CMAC, SUN/SDM, key diversification, NTAG 424 DNA APDUs | — |

Web routes (one Next app, three front ends):

| Front end | Path prefix | API prefix the browser calls (Next rewrites to API) |
|---|---|---|
| Super Admin console | `/console/...` | `/console/api/...` |
| Client dashboard | `/dashboard/...` (+ auth pages under `/` e.g. `/login`) | `/api/...` |
| Customer pages | `/t/[keyBatch]`, `/r/[token]`, `/warranty`, `/report`, `/sent`, `/report-sent`, `/help`, `/tap-again` | `/public/api/...` |

The station calls the API directly at its configured base URL (default `http://localhost:4200`) under `/station/api/...`.

## Conventions (all realms)

- JSON in/out. Timestamps are ISO-8601 UTC strings (`"2026-12-16T09:59:00.000Z"`). The UI formats them as `16 Dec 2026, 14:59` in `Asia/Karachi`.
- IDs are integers (`id`). Tag serials are strings like `IIN-000001`.
- Errors: HTTP status + `{ "error": { "code": "snake_case", "message": "<exact copy from design/docs/06>", "field": "optional_field_name" } }`.
  - 400 `validation` (with `field`), 401 `unauthenticated` / `session_expired`, 403 `no_access` / `station_revoked` / `blocked`, 404 `not_found`, 409 `conflict` (with `field` when about one field), 410 `gone`, 423 `locked`, 429 `rate_limited`, 500 `server_error`.
- Lists: query `?q=&page=1&page_size=25&sort=<field>&dir=asc|desc&<filter>=<value>&from=YYYY-MM-DD&to=YYYY-MM-DD`.
  Response `{ "items": [...], "total": 123, "page": 1, "page_size": 25 }`. `?format=csv` returns `text/csv` with a download filename and writes an "Exported …" audit entry.
- Writes return the saved object (`{ "item": {...} }`) or `{ "ok": true }`, and always write the right audit table.
- Cookie realms (console, client) require header `X-Requested-With: trutag` on every non-GET request (CSRF guard). The web `api()` helper always sends it.
- Cookies: HttpOnly, SameSite=Lax, Secure when `NODE_ENV=production`, path `/`.
  - `ts_console` staff session, `ts_console_pending` sign-in in progress.
  - `ts_client` client session, `ts_client_pending` sign-in/invitation in progress.
- Rate limits on every auth endpoint and on public forms.

## Shared sign-in state machine (console and client)

Every auth response that is not an error returns `{ "next": <step>, ... }`:

| `next` | Meaning | Front end shows |
|---|---|---|
| `code` | Password OK, enter 6-digit TOTP (or a recovery code) | code screen |
| `setup_2fa` | Two-factor required but not set up yet | QR setup screen (GET `/auth/2fa-setup`) |
| `recovery_codes` | Response also has `recovery_codes: string[10]`; user must tick "stored" then POST `/auth/recovery-ack` | recovery codes screen |
| `change_password` | Temporary password must be changed (staff) — session is restricted to `POST /auth/change-password` | new password screen |
| `done` | Session cookie set | go to home (or `?next=`) |
| `operator_done` | Console only: an Operator finished setting their password/two-factor. No session is created. | "You’re set up. Sign in at the encoding station." + back to sign-in |

Endpoints (prefix `/console/api` for staff, `/api` for client users):

| Method | Path | Body → Response |
|---|---|---|
| POST | `/auth/sign-in` | `{email,password}` → `{next}`. Wrong: 401 `{code:"invalid_credentials", message:"That email and password don’t match.", tries_left?}` (`tries_left` only from the 3rd wrong try). Locked: 423 `{code:"locked", locked_until}`. Same response shape for unknown emails. |
| POST | `/auth/code` | `{code}` or `{recovery_code}` → `{next}`. Wrong: 400 field `code` "That code didn’t work. Codes change every 30 seconds, so use the newest one." |
| GET | `/auth/2fa-setup` | → `{secret, otpauth_url, qr_data_url}` (pending only) |
| POST | `/auth/2fa-setup` | `{code}` → `{next:"recovery_codes", recovery_codes:[10]}` |
| POST | `/auth/recovery-ack` | `{}` → `{next}` |
| POST | `/auth/change-password` | `{new_password}` → `{next:"done"}` (temporary password step) |
| POST | `/auth/sign-out` | → `{ok}` |
| GET | `/auth/session` | → `{signed_in:boolean, pending_step?}` (never 401) |

Client only: `POST /api/auth/forgot {email}` → always 202 `{ok:true}`; `GET /api/auth/reset/:token` → `{ok}` or 410; `POST /api/auth/reset {token,new_password}` → `{ok}`;
`GET /api/auth/invitation/:token` → `{name,email,client_name}` or 410; `POST /api/auth/invitation/:token/accept {password}` → `{next:"setup_2fa"}` (sets pending cookie).

Password rule (server and UI): ≥12 chars, upper, lower, number, symbol; not one of the last 5. Messages per docs/06.
Lockout: 5 wrong in a row → 15 min (`locked_until`). Argon2id hashes (Node `crypto.argon2`).

## Permissions

Modules: `overview, products, batches, tags, scans, alerts, users, roles, key_batches, settings, audit`.
Actions: `view, create, edit, delete, export, approve` (only the ones listed in design/docs/01 are valid per module).
Shape everywhere: `{ "products": ["view","create","edit"], ... }`. Scope: `"all" | "own"`.

## Console API (`/console/api`, staff with role `super_admin`)

`GET /me` → `{ id, name, email, role, status, last_sign_in_at }`; `PATCH /me {name}`; `POST /me/password {current_password,new_password}`.

| Method | Path | Notes |
|---|---|---|
| GET | `/overview` | `{kpis:{clients,tags,taps,open_alerts}, clients:[{id,name,code,status,tags,taps_7d,not_genuine_7d,open_alerts,last_tap_at}], encoding:{tags_today,tags_7d,set_aside_7d,stations_active}}` |
| GET | `/overview/clients` | list of the Overview client rows (same shape as `overview.clients`); filters `status, tags_min, taps_min` (7 days)`, open_alerts_min`; sort `name, status, tags, taps_7d, open_alerts, admin, last_tap_at` |
| GET | `/clients` | list; items `{id,name,code,website,status,theme_color,logo_url,products,batches,tags,taps,users,open_alerts,created_at}`; filters `status, tags_min, taps_min, users_min, open_alerts_min`; sort `name, code, products, batches, tags, taps, users, open_alerts, created_at` |
| POST | `/clients` | `{name,code,website?,theme_color?,logo_data_url?,admin:{name,email}}` → `{item}`; audits "Client onboarded" + "Client admin invited" |
| GET | `/clients/:id` | `{item, counts:{products,batches,tags,taps,users}, admins:[{id,name,email,status,invited_at,last_sign_in_at}]}` |
| PATCH | `/clients/:id` | `{name?,code?,website?,status?}`; 409 field `code` when the code changes and the client has tags |
| DELETE | `/clients/:id` | body `{confirm_name}`; 409 if it has tags |
| PUT | `/clients/:id/theme` | `{theme_color, logo_data_url|null}` (PNG/JPG/SVG ≤ 512 KB; SVG sanitised) |
| POST | `/clients/:id/admins` | `{name,email}` invite; `POST /clients/:id/admins/:uid/resend` |
| POST | `/clients/:id/staff-session` | → `{url:"/dashboard"}` and sets `ts_client` cookie flagged staff_access (1 h) |
| GET/POST | `/stations` | POST `{name,location}` → `{item, token}` (token shown once, `stn_` + 40 chars from `[A-Za-z0-9_-]`) |
| PATCH | `/stations/:id` | `{name,location}`; `POST /stations/:id/revoke` |
| GET | `/stations/key-requests` | list `{id,at,station_name,operator_name,client_name,key_batch_code,serial,uid,result}` |
| GET/POST | `/team` | POST `{name,email,role,temp_password}` |
| PATCH/DELETE | `/team/:id` | `{name,email,role}`; self rules per docs/03 F5 |
| POST | `/team/:id/activate` `/deactivate` `/send-reset` `/reset-2fa` | |
| GET | `/audit` | `{id,at,staff_name,action,area,detail,ip,device}`; filters `staff_id, action, area, from, to`; csv |

## Client API (`/api`, client users; everything scoped to the session's client_id)

`GET /api/me` → `{ id, name, email, phone, role:{id,name}, permissions, scope, client:{id,name,code,theme_color,logo_url}, staff_access:null|{staff_name}, two_factor:boolean, open_alerts }`.

| Method | Path | Notes |
|---|---|---|
| GET | `/overview?period=7d|30d|90d` | `{kpis:{tags_in_use,batches,taps,genuine,not_genuine,link_used,last_not_genuine_at}, needs_a_look:{count,summary}, live:[scan rows]}` |
| GET/POST | `/products` | item `{id,name,sku,gtin,category,url,details:[{label,value}],tags,taps,batches,created_at}` |
| GET/PATCH/DELETE | `/products/:id` | delete 409 when tags/batches; `POST /products/:id/duplicate` |
| GET/POST | `/batches` | `{product_id,code,quantity,serial_prefix,made_on,key_batch_id}` → item `{id,product_id,product_name,code,quantity,serial_prefix,serial_from,serial_to,made_on,encoded,key_batch_code,created_at}` |
| PATCH/DELETE | `/batches/:id` | delete only if nothing encoded |
| GET | `/tags`, `/tags/:serial`, `/tags/:serial/taps` | tag `{serial,uid,status,batch_code,product_name,encoded_at,taps,first_tap_at,last_tap_at,warranty|null}` |
| POST | `/tags/:serial/void` | |
| GET | `/scans` | `{id,at,serial|null,product_name|null,counter,result,reason,key_batch_code,city,country}` filters `result, batch_id, from, to`; csv |
| GET | `/alerts` | `?status=open|checked`; `{id,at,type,status,serial,product_name,reason,checked_by_name,checked_at}`; `POST /alerts/check {ids}` |
| GET/POST | `/users` | item `{id,name,email,phone,role:{id,name},status,last_sign_in_at,invited_at,two_factor}`; POST `{name,email,phone?,role_id}` |
| GET/PATCH/DELETE | `/users/:id` | detail adds `sign_ins:[...], sessions:[...], password_changes:[...]`; PATCH `{role_id?, name?, phone?}` |
| POST | `/users/:id/{resend,cancel-invite,force-reset,sign-out-all,suspend,unlock,deactivate,reactivate}` | bulk: `POST /users/bulk {action, ids}` |
| GET/POST | `/roles` | item `{id,name,description,builtin,locked,scope,permissions,users_count}` |
| PATCH/DELETE | `/roles/:id` | locked/built-in/own-role rules |
| GET/POST | `/key-batches` | `{code,label_type:"ntag424_plain"|"ntag424_tagtamper"}` → item `{id,code,label_type,capacity,used,status,created_at,created_by_name}` |
| GET | `/audit`, `/audit/:id` | `{id,at,actor_name,actor_role_label,action,module,record,summary,changes:[[field,before,after]],result,ip,device}`; csv |
| GET/PATCH | `/settings` | `{branding:{theme_color,logo_url,support_email}, show_warranty_button, show_tap_count, alert_emails:[], alert_each_not_genuine, daily_summary, require_2fa_all, session_hours}` |
| PATCH | `/me` | `{name, phone}`; `POST /me/password {current_password,new_password}` |
| GET | `/me/sessions`, `DELETE /me/sessions/others`, `POST /me/recovery-codes` (→ new 10), `POST /me/2fa/move` (→ setup data, confirm with `POST /me/2fa/move/confirm {code}`) | |
| POST | `/no-access {module}` | front end calls it when showing No access; writes audit result `blocked` |

Server returns 403 `no_access` for any module/action the role lacks, and writes a `blocked` audit row.

## Station API (`/station/api`)

Every call except `/connect` needs header `X-Station-Token: stn_...`. Revoked/unknown → 403 `station_revoked`.
After sign-in, also `Authorization: Bearer <operator_session>` (8 h).

| Method | Path | Body → Response |
|---|---|---|
| POST | `/connect` | `{token}` → `{station:{id,name,location}}`; 400 field token "That isn’t a station token. It starts with stn_" |
| POST | `/sign-in` | `{email,password,code}` → `{session_token, operator:{id,name,email}}` (role operator or super_admin, active) |
| POST | `/sign-out` | |
| GET | `/batches` | `{items:[{id,client_id,client_name,client_code,code,product_name,quantity,encoded,left,serial_prefix,next_serial,key_batch_code}]}` (open = left > 0, client active) |
| POST | `/runs` | `{batch_id, how_many|null}` → `{run:{id,batch_id,client_name,batch_code,product_name,key_batch_code,planned,saved,set_aside,left,next_serial,serial_from,serial_to}}` |
| POST | `/runs/:id/next` | → `{serial}` (reserved for this run) |
| POST | `/runs/:id/keys` | `{serial, uid}` (uid 14 hex) → `{keys:{k0,k1,k2,k3,k4}, sdm:{base_url, key_batch_code}}` hex strings. Logged in `key_request`. |
| POST | `/runs/:id/result` | `{serial, uid, outcome:"saved"|"set_aside", step:1..6, reason?}` → `{run}` |
| POST | `/runs/:id/finish` | → `{run, log:[{serial,uid,outcome,step,reason,at}]}` |

Tag link format written to the tag: `<VERIFY_BASE_URL>/t/<KEYBATCH>?picc=<32 hex>&cmac=<16 hex>` (SDM mirroring, PICC data encrypted with k1 = key batch meta-read key, CMAC with SDM file-read key k2 = diversified by UID).

## Key management

- `server/src/lib/kms.js` is the only module that touches key material. Each key batch has a random 16-byte root key, stored **wrapped** (AES-256-GCM) by the KMS master key (`KMS_MASTER_KEY` env, 32 bytes hex) — swap for AWS KMS/CloudHSM in production with the same interface: `createBatchKey() → wrapped`, `deriveTagKeys(wrapped, uid) → {k0..k4}`, `metaReadKey(wrapped)`.
- Per-tag keys are derived (AES-CMAC KDF, NXP AN10922 style) from the root key and the tag UID; k1 (SDM meta read) is per key batch so the server can decrypt PICC data before knowing the UID.

## Customer API (`/public/api`, no auth)

| Method | Path | Body → Response |
|---|---|---|
| POST | `/verify` | `{key_batch, picc, cmac, user_agent?}` → `{view_token}` (scan stored, alert opened when not genuine / link used) |
| GET | `/result/:view_token` | first call → `{result:"genuine"|"not_genuine"|"link_used", at, client:{name,theme_color,logo_url,support_whatsapp}|null, product:{name,sku,details:[{label,value}]}|null, tag:{serial,batch_code,taps,first_tap_at}|null, settings:{show_warranty_button,show_tap_count}, form_token}`; any later call → 410 `{code:"tap_again"}` |
| POST | `/warranty` | `{form_token,name,mobile,city?,bought_on?,shop?,consent:true}` |
| POST | `/report` | `{form_token?,reason,where_found,mobile?}` |
| GET | `/logo/:client_id` | image bytes |

Flow: tag → `GET /t/:kb?picc&cmac` (Next route handler) → `POST /public/api/verify` → `303 /r/<view_token>` → page fetches `/public/api/result/:token` once (keeps it in sessionStorage for Back from Help/forms) → reload shows the neutral Tap again page.
