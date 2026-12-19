# 07 · Data model (proposed)

The prototypes hold sample data in memory. This model is derived from every field the screens show and every rule they enforce. Names are suggestions; types are for PostgreSQL. Every client-owned table has `client_id` and every query must filter by it.

## iinovon side

**staff** — iinovon team
`id · name · email (unique) · role (super_admin | operator) · status (active | inactive) · password_hash · must_change_password · totp_secret (encrypted) · recovery_codes (hashed) · failed_logins · locked_until · last_sign_in_at · created_at · created_by`

**client** — one brand
`id · name · code (2–4 letters, unique, upper) · website · status (active | paused) · theme_color (hex) · theme_logo_url · support_whatsapp · created_at · created_by (staff)`

**station** — an encoding PC
`id · name · location · token_hash · status (active | revoked) · last_seen_at · created_by · revoked_at · revoked_by`

**key_request** — every request for one tag’s keys
`id · station_id · staff_id (operator) · client_id · key_batch_id · serial · uid · result · created_at · ip`

**console_audit** — append-only
`id · at · staff_id · action · area (sign-in | clients | team | stations | profile) · detail · target_type · target_id · ip · device`

## Client side

**user** — a client user
`id · client_id · name · email (unique per client) · phone · role_id · status (invited | active | suspended | locked | deactivated) · password_hash · password_history (last N hashes) · totp_secret · recovery_codes · failed_logins · locked_until · last_sign_in_at · invited_by · invited_at · invite_expires_at · created_at`

**session** — `id · user_id | staff_id · device · place · ip · created_at · last_active_at · expires_at · staff_access (bool)`

**role** — `id · client_id · name (unique per client) · description · builtin · locked · scope (all | own)`
**role_permission** — `role_id · module · action` (modules and actions in 01-product-and-roles.md)

**product** — `id · client_id · name (≤80) · sku (≤40, unique per client) · gtin · category · url · created_by · created_at`
**product_detail** — `product_id · label · value · position` (shown to customers)

**batch** — `id · client_id · product_id · code · quantity · serial_prefix · serial_from · serial_to · made_on · key_batch_id · created_by · created_at`

**key_batch** — `id · client_id · code (2–12, in every tag link) · label_type (ntag424_plain | ntag424_tagtamper) · capacity (10,000) · used · status · created_by · created_at`. Key material lives in an HSM/KMS, never in this table.

**tag** — `id · client_id · batch_id · serial (e.g. IIN-000001) · uid · status (active | void | set_aside) · encoded_at · encoded_by (staff) · station_id · last_counter · first_tap_at · taps`

**scan** — every tap
`id · client_id · tag_id (null if unknown) · at · counter · result (genuine | not_genuine | link_used) · reason · key_batch_code · ip · user_agent · country/city (coarse)`

**alert** — `id · client_id · scan_id · type (not_genuine | link_used) · status (open | checked) · checked_by · checked_at`

**warranty** — `id · client_id · tag_id · name · mobile · city · bought_on · shop · created_at`
**report** — `id · client_id · tag_id (nullable) · scan_id · reason · where_found · mobile · created_at · status`

**client_settings** — `client_id · show_warranty_button · show_tap_count · alert_emails[] · alert_each_not_genuine · daily_summary · require_2fa_all · session_hours (1 | 8 | 24)`

**audit** — client audit, append-only
`id · client_id · at · actor_type (user | staff) · actor_id · actor_role_label · action · module · record · summary · changes (jsonb: [[field, before, after]]) · result (done | blocked | failed) · ip · device`

## Relationships

```
client 1─* user, role, product, batch, key_batch, tag, scan, alert, warranty, report, audit
product 1─* batch 1─* tag 1─* scan
key_batch 1─* batch
station 1─* key_request
staff 1─* console_audit, key_request
```
