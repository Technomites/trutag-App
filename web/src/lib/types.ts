/** Shared API types (CONTRACT.md). Page agents: add module item types next to their pages or here. */

export type Module = 'overview' | 'products' | 'batches' | 'tags' | 'scans' | 'alerts' | 'users' | 'roles' | 'key_batches' | 'settings' | 'audit';
export type Action = 'view' | 'create' | 'edit' | 'delete' | 'export' | 'approve';
export type Permissions = Partial<Record<Module, Action[]>>;

export const MODULE_LABELS: Record<Module, string> = {
  overview: 'Overview', products: 'Products', batches: 'Batches', tags: 'Tags', scans: 'Scans', alerts: 'Alerts',
  users: 'Users', roles: 'Roles', key_batches: 'Key batches', settings: 'Settings', audit: 'Audit trail',
};

/** Valid actions per module (docs/01 permission matrix). */
export const MODULE_ACTIONS: Record<Module, Action[]> = {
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

/** GET /console/api/me */
export interface ConsoleMe {
  id: number;
  name: string;
  email: string;
  role: string; // 'super_admin'
  status: string;
  last_sign_in_at: string | null;
}

/** GET /api/me */
export interface ClientMe {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  role: { id: number; name: string };
  permissions: Permissions;
  scope: 'all' | 'own';
  client: { id: number; name: string; code: string; theme_color: string | null; logo_url: string | null; backup_allowed?: boolean };
  staff_access: null | { staff_name: string };
  two_factor: boolean;
  open_alerts: number;
}

/** Auth state machine (CONTRACT "Shared sign-in state machine"). */
export type AuthNext = 'code' | 'setup_2fa' | 'recovery_codes' | 'change_password' | 'done' | 'operator_done';
export interface AuthResponse { next: AuthNext; recovery_codes?: string[]; next_path?: string | null }
