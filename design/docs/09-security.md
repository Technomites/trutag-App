# 09 · Security requirements

These are requirements, not suggestions. The prototype shows the UI for them; the protection itself has to be built on the server.

## Must not ship

- **No default credentials in production.** The prototype pre-fills `admin@trutag.com`, `client@trutag.com` and `operator@trutag.com` with password `1234@Find` for demos only. That password also breaks the product’s own rule (12+ characters). Seed accounts must be created with a one-time setup link, not a known password.
- No sample data (users, clients, scans) in production builds.
- No form field pre-filled with a password anywhere.

## Accounts and sign-in

- Passwords: ≥12 chars with upper, lower, number, symbol; reject reused ones (keep a history); hash with Argon2id.
- Lockout: 5 wrong tries → 15-minute pause per account, plus rate limits per IP.
- No account enumeration: forgot-password and sign-in errors look the same for unknown emails.
- Two-factor (TOTP, RFC 6238) is mandatory for all iinovon staff and every Client admin; client Settings can require it for all users. 10 hashed one-time recovery codes.
- Reset links: single use, 30 minutes. Invitations: 7 days; resending invalidates the old link.
- Session cookies: HttpOnly, Secure, SameSite=Lax; rotate on sign-in and privilege change. Client sessions end after the client’s setting (default 8 h). Password change ends all other sessions and sends an email.
- **Temporary passwords** set by a Super Admin must be changed at first sign-in. A Super Admin knows that password, so this step is not optional. An email invite is safer; see open questions.

## Tenancy and permissions

- Every client-side query filters by the session’s `client_id`, enforced in the data layer (e.g. Postgres row-level security), not only in controllers.
- Every permission (module × action) and data scope is checked on the server. Hidden buttons are not protection.
- Nobody can grant access to their own role. The last Client admin can’t be removed, demoted or deactivated.
- No-access attempts are logged.

## iinovon staff access to a client

- "Open dashboard (full access)" creates a short-lived session (suggest ≤1 h) flagged `staff_access`, tied to the staff member.
- While active, the client dashboard shows the staff banner.
- Every action goes to both the console audit and the client’s audit, labelled "iinovon Super Admin".
- Recommended: require a fresh two-factor code before opening, and notify the client admins by email.

## Keys and tags

- NTAG 424 DNA keys are generated and stored in an HSM or cloud KMS, per key batch. They never leave it in plain form and can’t be downloaded from any UI.
- The station receives one tag’s keys per request, over TLS, only for a reserved serial, only with a valid station token **and** a signed-in operator. Every request is logged (`key_request`).
- Station tokens are shown once, stored hashed, and revocable. A revoked station gets nothing.
- Verify endpoint: check CMAC, reject counters ≤ the last seen counter (shown as "Link already used"), show a result once per counter, then redirect to a neutral page so a shared URL proves nothing.

## Audit

- Console audit and client audit are append-only (no update/delete grants; consider hash-chaining rows).
- Log: who, role, action, record, before → after, IP, device, result (done / blocked / failed).
- Exports are logged too.

## Customer pages

- Served only from `verify.iinovontrutag.com`, HTTPS + HSTS, strict CSP, no third-party trackers.
- Warranty and report forms: rate limits, bot protection without hurting accessibility, mobile numbers used only for that purpose (Pakistan PDPA-style consent text).
- Client logo uploads: validate type and size, strip metadata, sanitise SVG or convert it to PNG.
