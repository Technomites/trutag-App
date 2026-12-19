/** Client admin pages (users, roles, audit, settings, profile): API shapes from CONTRACT.md + server/src/routes/client.js. */
import { MODULE_ACTIONS, MODULE_LABELS, type Action, type Module, type Permissions } from '@/lib/types';

export type UserStatus = 'active' | 'invited' | 'suspended' | 'locked' | 'deactivated';

export interface RoleRef { id: number; name: string; locked?: boolean }

export interface User {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  role: RoleRef;
  status: UserStatus;
  last_sign_in_at: string | null;
  invited_at: string | null;
  invite_expires_at?: string | null;
  two_factor: boolean;
  locked_until?: string | null;
  failed_logins?: number;
  created_at?: string | null;
  /** True for the signed-in user. */
  me?: boolean;
}

export interface SignInRow { at: string; result: string; ip: string | null; device: string | null; place?: string | null }
export interface SessionRow {
  id: number;
  device: string | null;
  ip: string | null;
  place: string | null;
  created_at?: string | null;
  last_active_at: string | null;
  expires_at?: string | null;
  staff_access?: boolean;
  current?: boolean;
}
export interface PasswordChangeRow { at: string; by: string | null; how: string | null; ip: string | null; device: string | null }
export interface ActivityRow { id: number; at: string; action: string; module: string; record: string | null; summary: string | null; result: string }

export interface UserDetailResponse {
  item: User & { role: RoleRef & { description?: string | null; scope?: Scope; permissions?: Permissions } };
  sign_ins: SignInRow[];
  sessions: SessionRow[];
  password_changes: PasswordChangeRow[];
  activity?: ActivityRow[];
}

export type Scope = 'all' | 'own';
export const SCOPE_LABEL: Record<Scope, string> = { all: 'All of this client’s data', own: 'Only records they created' };

export interface Role {
  id: number;
  name: string;
  description: string | null;
  builtin: boolean;
  locked: boolean;
  scope: Scope;
  permissions: Permissions;
  users_count: number;
  mine?: boolean;
}

export interface AuditEntry {
  id: number;
  at: string;
  actor_type?: string;
  actor_name: string;
  actor_role_label: string | null;
  action: string;
  module: string;
  record: string | null;
  summary: string | null;
  changes: Array<[string, unknown, unknown]>;
  result: 'done' | 'blocked' | 'failed' | string;
  ip: string | null;
  device: string | null;
}

export interface Settings {
  branding: { theme_color: string | null; logo_url: string | null; support_email: string };
  support_whatsapp?: string | null;
  show_warranty_button: boolean;
  show_tap_count: boolean;
  alert_emails: string[];
  alert_each_not_genuine: boolean;
  daily_summary: boolean;
  require_2fa_all: boolean;
  session_hours: number;
}

/** Matrix columns in prototype order. */
export const ACTIONS: Action[] = ['view', 'create', 'edit', 'delete', 'approve', 'export'];
export const ACTION_LABELS: Record<Action, string> = { view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete', approve: 'Approve', export: 'Export' };
export const MODULES = Object.keys(MODULE_ACTIONS) as Module[];

/** Audit "Area" labels (server writes module keys, plus 'sign-in'). */
export function areaLabel(m: string): string {
  if (m === 'sign-in' || m === 'sign_in') return 'Sign-in';
  return MODULE_LABELS[m as Module] ?? (m ? m.charAt(0).toUpperCase() + m.slice(1).replace(/[_-]/g, ' ') : '—');
}

/** Plain-language lines for "What this role can do" (prototype roleSummary). */
export function roleSummary(perm: Permissions, scope: Scope): string[] {
  const areas = (test: (a: Action[]) => boolean) => MODULES.filter((m) => test(perm[m] || []));
  const see = areas((a) => a.includes('view'));
  if (!see.length) return ['Nothing yet. Tick at least one View.'];
  const out = [`Sees: ${see.map((m) => MODULE_LABELS[m]).join(', ')}.`];
  const verbs: Array<[Action, string]> = [['create', 'Creates'], ['edit', 'Edits'], ['delete', 'Deletes'], ['approve', 'Approves'], ['export', 'Exports']];
  for (const [a, verb] of verbs) {
    const l = areas((x) => x.includes(a));
    if (!l.length) continue;
    out.push(`${verb}: ${l.map((m) => {
      if (a === 'approve' && m === 'alerts') return 'alerts (marks them checked)';
      if (a === 'edit' && m === 'tags') return 'tags (marks them void)';
      return MODULE_LABELS[m].toLowerCase();
    }).join(', ')}.`);
  }
  out.push(`Data: ${SCOPE_LABEL[scope]}.`);
  const hidden = MODULES.filter((m) => !see.includes(m));
  if (hidden.length) out.push(`Hidden from the sidebar: ${hidden.map((m) => MODULE_LABELS[m]).join(', ')}.`);
  return out;
}

/** What each built-in role can do (invite form radio cards). Custom roles fall back to roleSummary. */
export const BUILTIN_ROLE_TEXT: Record<string, string> = {
  'Client admin': 'Everything in this client’s dashboard · Manages users, roles and key batches',
  Manager: 'Products, batches, tags, scans and alerts · Manages users and settings',
  Staff: 'Overview, products, batches, tags, scans and alerts · Edits products and creates batches',
  'Read-only': 'Looks at overview, products, batches, tags, scans and alerts · Can’t change anything',
};

export const STATUS_LABEL: Record<UserStatus, string> = {
  active: 'Active', invited: 'Invited', suspended: 'Suspended', locked: 'Locked', deactivated: 'Deactivated',
};

export const an = (word: string) => (/^[aeiou]/i.test(word) ? 'an ' : 'a ');
