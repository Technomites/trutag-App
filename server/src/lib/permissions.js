// Client permission matrix (design/docs/01-product-and-roles.md).
import { q } from '../db.js';

export const MODULE_ACTIONS = {
  overview: ['view', 'export'],
  products: ['view', 'create', 'edit', 'delete', 'export'],
  batches: ['view', 'create', 'edit', 'delete', 'export'],
  tags: ['view', 'edit', 'export'],
  scans: ['view', 'export'],
  alerts: ['view', 'approve', 'export'],
  users: ['view', 'create', 'edit', 'delete', 'export'],
  roles: ['view', 'create', 'edit', 'delete'],
  key_batches: ['view', 'create', 'export'],
  settings: ['view', 'edit'],
  audit: ['view', 'export'],
};
export const MODULES = Object.keys(MODULE_ACTIONS);
export const MODULE_LABELS = {
  overview: 'Overview', products: 'Products', batches: 'Batches', tags: 'Tags', scans: 'Scans', alerts: 'Alerts',
  users: 'Users', roles: 'Roles', key_batches: 'Key batches', settings: 'Settings', audit: 'Audit trail',
};

export const ALL = Object.fromEntries(MODULES.map((m) => [m, [...MODULE_ACTIONS[m]]]));

export const BUILTIN_ROLES = [
  { name: 'Client admin', description: 'Everything in this dashboard. Manages users, roles and key batches.', locked: 1, permissions: ALL },
  {
    name: 'Manager', description: 'Products, batches, tags, scans, alerts, users and settings. Can view roles.', locked: 0,
    permissions: {
      overview: ['view', 'export'], products: [...MODULE_ACTIONS.products], batches: [...MODULE_ACTIONS.batches],
      tags: [...MODULE_ACTIONS.tags], scans: [...MODULE_ACTIONS.scans], alerts: [...MODULE_ACTIONS.alerts],
      users: [...MODULE_ACTIONS.users], roles: ['view'], settings: ['view', 'edit'],
    },
  },
  {
    name: 'Staff', description: 'Overview, products, batches, tags, scans and alerts. Edits products and creates batches.', locked: 0,
    permissions: {
      overview: ['view'], products: ['view', 'edit'], batches: ['view', 'create'], tags: ['view'], scans: ['view'], alerts: ['view', 'approve'],
    },
  },
  {
    name: 'Read-only', description: 'Views overview, products, batches, tags, scans and alerts.', locked: 0,
    permissions: { overview: ['view'], products: ['view'], batches: ['view'], tags: ['view'], scans: ['view'], alerts: ['view'] },
  },
];

/** Keep only valid module/action pairs. Any module with an action also gets 'view'. */
export function cleanPermissions(input) {
  const out = {};
  for (const m of MODULES) {
    const acts = Array.isArray(input?.[m]) ? input[m].filter((a) => MODULE_ACTIONS[m].includes(a)) : [];
    if (acts.length && !acts.includes('view')) acts.unshift('view');
    if (acts.length) out[m] = [...new Set(acts)];
  }
  return out;
}

export async function savePermissions(runQ, role_id, perms) {
  await runQ('DELETE FROM role_permission WHERE role_id = ?', [role_id]);
  const rows = [];
  for (const [m, acts] of Object.entries(perms)) for (const a of acts) rows.push([role_id, m, a]);
  if (rows.length) await runQ('INSERT INTO role_permission (role_id, module, action) VALUES ?', [rows]);
}

/** Creates the four built-in roles for a new client. Returns { 'Client admin': id, ... }. */
export async function createBuiltinRoles(runQ, client_id) {
  const ids = {};
  for (const r of BUILTIN_ROLES) {
    const res = await runQ('INSERT INTO role (client_id, name, description, builtin, locked, scope) VALUES (?,?,?,1,?,\'all\')', [client_id, r.name, r.description, r.locked]);
    ids[r.name] = res.insertId;
    await savePermissions(runQ, res.insertId, r.permissions);
  }
  return ids;
}

export async function loadPermissions(role_id) {
  const rows = await q('SELECT module, action FROM role_permission WHERE role_id = ?', [role_id]);
  const out = {};
  for (const r of rows) (out[r.module] ??= []).push(r.action);
  return out;
}

export const has = (perms, module, action = 'view') => !!perms?.[module]?.includes(action);
