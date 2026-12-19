/** Console API shapes (CONTRACT "Console API" + server/src/routes/console.js). */

export const CONSOLE_API = '/console/api';

export type ClientStatus = 'active' | 'paused';

export interface ClientRow {
  id: number;
  name: string;
  code: string;
  website: string | null;
  industry_id: number | null;
  industry_name: string | null;
  backup_allowed: boolean;
  status: ClientStatus;
  theme_color: string;
  logo_url: string | null;
  products: number;
  batches: number;
  tags: number;
  taps: number;
  users: number;
  open_alerts?: number;
  created_at: string;
}

export interface Industry {
  id: number;
  name: string;
  description: string | null;
  clients: number;
  created_at: string;
}

export type BackupKind = 'manual' | 'scheduled' | 'pre_restore' | 'uploaded' | 'client_export';
export interface BackupRow {
  id: number;
  kind: BackupKind;
  status: 'running' | 'done' | 'failed';
  file_name: string | null;
  size_bytes: number | null;
  table_count: number | null;
  row_count: number | null;
  note: string | null;
  error: string | null;
  created_at: string;
  finished_at: string | null;
  restored_at: string | null;
  created_by_name: string | null;
  created_by_user_name?: string | null;
  client_id?: number | null;
  client_name?: string | null;
  has_file: boolean;
}
export interface BackupSchedule {
  enabled: boolean;
  frequency: 'daily' | 'weekly';
  weekday: number;
  time_pk: string;
  keep_last: number;
  /** Folder on the server computer that also gets a copy of every new backup; null = off. */
  copy_dir: string | null;
  last_run_at: string | null;
  next_run_at: string | null;
}

export interface ClientAdmin {
  id: number;
  name: string;
  email: string;
  status: string;
  invited_at: string | null;
  invite_expires_at?: string | null;
  last_sign_in_at: string | null;
}

export interface ClientDetail {
  item: ClientRow;
  counts: { products: number; batches: number; tags: number; taps: number; users: number };
  admins: ClientAdmin[];
}

export interface OverviewClient {
  id: number;
  name: string;
  code: string;
  status: ClientStatus;
  theme_color?: string;
  tags: number;
  taps_7d: number;
  not_genuine_7d: number;
  open_alerts: number;
  last_tap_at: string | null;
  admin_name?: string | null;
  admin_status?: string | null;
}

export interface Overview {
  kpis: { clients: number; tags: number; taps: number; open_alerts: number };
  clients: OverviewClient[];
  encoding: {
    tags_today: number;
    tags_7d: number;
    set_aside_7d: number;
    stations_active: number;
    last_encoded?: { serial: string; at: string } | null;
    stations?: Array<{ id: number; name: string; last_seen_at: string | null }>;
  };
}

export interface Station {
  id: number;
  name: string;
  location: string;
  status: 'active' | 'revoked';
  last_seen_at: string | null;
  token_hint?: string | null;
  token_saved?: boolean | number | null;
  created_at: string;
  revoked_at?: string | null;
  created_by_name?: string | null;
  revoked_by_name?: string | null;
  last_operator_name?: string | null;
  tags?: number;
}

export interface KeyRequest {
  id: number;
  at: string;
  station_id?: number | null;
  station_name: string | null;
  staff_id?: number | null;
  operator_name: string | null;
  client_id?: number | null;
  client_name: string | null;
  key_batch_code: string | null;
  serial: string | null;
  uid: string | null;
  result: string;
  reason?: string | null;
}

export type StaffRole = 'super_admin' | 'operator';

export interface Teammate {
  id: number;
  name: string;
  email: string;
  role: StaffRole;
  status: 'active' | 'inactive';
  last_sign_in_at: string | null;
  created_at: string;
  must_change_password?: boolean;
  two_factor?: boolean;
  locked_until?: string | null;
  is_self?: boolean;
}

export const ROLE_LABEL: Record<StaffRole, string> = { super_admin: 'Super Admin', operator: 'Operator' };
export const ROLE_CAN_DO: Record<StaffRole, string> = {
  super_admin: 'Onboard clients, set themes, open any dashboard',
  operator: 'Sign in at encoding stations',
};

export interface AuditEntry {
  id: number;
  at: string;
  staff_id?: number | null;
  staff_name: string;
  action: string;
  area: string;
  detail: string | null;
  target_type?: string | null;
  target_id?: string | number | null;
  ip: string | null;
  device: string | null;
}

export interface AuditFilters {
  people: Array<{ id: number; name: string }>;
  actions: string[];
  areas: string[];
}

export interface Me {
  id: number;
  name: string;
  email: string;
  role: StaffRole;
  status: string;
  last_sign_in_at: string | null;
  two_factor?: boolean;
  other_sessions?: number;
}

export const DEFAULT_THEME = '#66B846';
