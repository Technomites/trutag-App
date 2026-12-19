// Append-only, hash-chained audit trails. Nothing in the app updates or deletes these rows.
import crypto from 'node:crypto';
import { tx } from '../db.js';
import { clientInfo } from './http.js';

const hash = (prev, payload) => crypto.createHash('sha256').update(`${prev || ''}|${JSON.stringify(payload)}`).digest('hex');

/**
 * Console audit (iinovon staff).
 * area: 'sign-in' | 'clients' | 'team' | 'stations' | 'profile'
 */
export async function consoleAudit(req, { staff, action, area, detail = null, target_type = null, target_id = null }) {
  const { ip, device } = req ? clientInfo(req) : { ip: null, device: null };
  const s = staff ?? req?.staff ?? null;
  await tx(async ({ one, q }) => {
    const last = await one('SELECT row_hash FROM console_audit ORDER BY id DESC LIMIT 1 FOR UPDATE');
    const at = new Date();
    const payload = { at: at.toISOString(), staff_id: s?.id ?? null, action, area, detail, target_type, target_id: target_id == null ? null : String(target_id), ip };
    await q(
      `INSERT INTO console_audit (at, staff_id, staff_name, action, area, detail, target_type, target_id, ip, device, prev_hash, row_hash)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [at, s?.id ?? null, s?.name ?? null, action, area, detail, target_type, payload.target_id, ip, device, last?.row_hash ?? null, hash(last?.row_hash, payload)],
    );
  });
}

/**
 * Client audit. `req.actor` is set by the client session middleware:
 *   { type: 'user'|'staff'|'system'|'customer', id, name, role_label }
 * changes: [[field, before, after], ...]
 * When the actor is iinovon staff (full-access session) the entry is mirrored to the console audit
 * (pass mirror: false for station/console actions that already write their own console row).
 */
export async function clientAudit(req, { client_id, action, module, record = null, summary = null, changes = null, result = 'done', actor = null, mirror = true }) {
  const a = actor ?? req?.actor ?? { type: 'system', id: null, name: 'System', role_label: null };
  const cid = client_id ?? req?.clientId;
  const { ip, device } = req ? clientInfo(req) : { ip: null, device: null };
  await tx(async ({ one, q }) => {
    const last = await one('SELECT row_hash FROM audit WHERE client_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE', [cid]);
    const at = new Date();
    const payload = { at: at.toISOString(), client_id: cid, actor: [a.type, a.id], action, module, record, summary, changes, result, ip };
    await q(
      `INSERT INTO audit (client_id, at, actor_type, actor_id, actor_name, actor_role_label, action, module, record, summary, changes, result, ip, device, prev_hash, row_hash)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [cid, at, a.type, a.id ?? null, a.name ?? null, a.role_label ?? null, action, module, record, summary,
        changes ? JSON.stringify(changes) : null, result, ip, device, last?.row_hash ?? null, hash(last?.row_hash, payload)],
    );
  });
  if (a.type === 'staff' && req && mirror) {
    await consoleAudit(req, {
      staff: { id: a.id, name: a.name }, area: 'clients', action: `In client dashboard: ${action}`,
      detail: [req.clientName, record, summary].filter(Boolean).join(' · ').slice(0, 500), target_type: 'client', target_id: cid,
    });
  }
}

/** Build [[field, before, after]] for the fields that changed. labels: { key: 'Label' } */
export function diff(before, after, labels) {
  const out = [];
  for (const [k, label] of Object.entries(labels)) {
    if (!(k in after)) continue;
    const b = before?.[k] ?? null, n = after[k] ?? null;
    if (JSON.stringify(b) !== JSON.stringify(n)) out.push([label, b, n]);
  }
  return out;
}
