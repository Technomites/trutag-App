// Tenant-scoped data access for the client realm. Every SQL string MUST contain the token {{client}},
// which becomes the session's client_id (an integer, inlined safely). A query without it throws, so a
// handler can't forget the tenant filter. Example:
//   const db = scoped(req);
//   await db.q('SELECT * FROM product WHERE client_id = {{client}} AND id = ?', [id]);
import { q as rawQ, one as rawOne } from '../db.js';

function bind(clientId, sql) {
  const id = Number(clientId);
  if (!Number.isInteger(id) || id <= 0) throw new Error('scoped(): no client in session');
  if (!sql.includes('{{client}}')) throw new Error(`scoped(): query has no {{client}} filter: ${sql.slice(0, 80)}`);
  return sql.replaceAll('{{client}}', String(id));
}

export function scoped(req, runner = { q: rawQ, one: rawOne }) {
  return {
    clientId: req.clientId,
    q: (sql, args = []) => runner.q(bind(req.clientId, sql), args),
    one: (sql, args = []) => runner.one(bind(req.clientId, sql), args),
  };
}
