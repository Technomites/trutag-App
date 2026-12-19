'use client';
/** X_RoleEdit: new role (no id) or edit/view one role. Permission matrix modules × actions, data scope, review dialog. */
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, isApiError, type ApiError, type ItemResponse } from '@/lib/api';
import { messageOf } from '@/lib/forms';
import { MODULE_ACTIONS, MODULE_LABELS, type Action, type Module, type Permissions } from '@/lib/types';
import {
  Banner, Button, ButtonLink, Card, ConfirmDialog, Dialog, EmptyState, ErrorState, InfoTip, PageHeader, RadioCards, Skeleton, TextInput,
  useToast, useUnsavedChanges,
} from '@/ui';
import { usePageTitle } from '@/lib/usePageTitle';
import { useMe } from '@/ui/shells/DashboardShell';
import { ACTIONS, ACTION_LABELS, MODULES, SCOPE_LABEL, roleSummary, type Role, type Scope } from './types';
import a from './admin.module.css';

const has = (p: Permissions, m: Module, x: Action) => !!p[m]?.includes(x);
const valid = (m: Module, x: Action) => MODULE_ACTIONS[m].includes(x);

/** Keep actions in matrix order; drop empty modules. */
function normalize(p: Permissions): Permissions {
  const out: Permissions = {};
  for (const m of MODULES) {
    const list = MODULE_ACTIONS[m].filter((x) => p[m]?.includes(x));
    if (list.length) out[m] = list;
  }
  return out;
}
function setCell(p: Permissions, m: Module, x: Action, on: boolean): Permissions {
  const cur = new Set(p[m] ?? []);
  if (on) { cur.add(x); if (x !== 'view') cur.add('view'); }
  else if (x === 'view') cur.clear();
  else cur.delete(x);
  return normalize({ ...p, [m]: [...cur] });
}
function changesOf(before: Permissions, after: Permissions) {
  const added: string[] = [], removed: string[] = [];
  for (const m of MODULES) for (const x of MODULE_ACTIONS[m]) {
    const b = has(before, m, x), n = has(after, m, x);
    if (!b && n) added.push(`${MODULE_LABELS[m]} · ${ACTION_LABELS[x]}`);
    if (b && !n) removed.push(`${MODULE_LABELS[m]} · ${ACTION_LABELS[x]}`);
  }
  return { added, removed };
}
/** Tooltips for the matrix column headers. */
const ACTION_TIPS: Record<Action, string> = {
  view: 'Open and look at this area. Without View, the area is hidden from the sidebar.',
  create: 'Add new records here, such as a new product or batch.',
  edit: 'Change existing records here. For tags, this means marking them void.',
  delete: 'Remove records here.',
  approve: 'Mark alerts as checked.',
  export: 'Download this area’s data as a CSV file.',
};

const same = (x: Permissions, y: Permissions) => JSON.stringify(normalize(x)) === JSON.stringify(normalize(y));

interface Values { name: string; description: string; scope: Scope; permissions: Permissions }
const EMPTY: Values = { name: '', description: '', scope: 'all', permissions: {} };

export function RoleEditor({ id }: { id?: string }) {
  const isNew = !id;
  const router = useRouter();
  const toast = useToast();
  const { can, me, isAdmin } = useMe();
  const formRef = useRef<HTMLFormElement>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [loadErr, setLoadErr] = useState<ApiError | null>(null);
  const [values, setValues] = useState<Values>(EMPTY);
  const [initial, setInitial] = useState<Values>(EMPTY);
  const [tried, setTried] = useState(false);
  const [nameServerErr, setNameServerErr] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: 'danger' | 'warning'; title?: string; text: string } | null>(null);
  const [review, setReview] = useState(false);
  const [del, setDel] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  usePageTitle(isNew ? null : role?.name);

  const load = useCallback(async () => {
    if (isNew) return;
    setLoadErr(null);
    try {
      const r = await api<ItemResponse<Role>>(`/api/roles/${encodeURIComponent(id!)}`);
      const v: Values = { name: r.item.name, description: r.item.description ?? '', scope: r.item.scope, permissions: normalize(r.item.permissions ?? {}) };
      setRole(r.item); setValues(v); setInitial(v);
    } catch (e) { setLoadErr(e as ApiError); }
  }, [id, isNew]);
  useEffect(() => { void load(); }, [load]);

  const readOnly = !!role?.locked || (isNew ? !can('roles', 'create') : !can('roles', 'edit'));
  const dirty = !readOnly && (values.name !== initial.name || values.description !== initial.description || values.scope !== initial.scope || !same(values.permissions, initial.permissions));
  const { confirmLeave } = useUnsavedChanges(dirty && !saving && !saved);

  const nameErr = (tried && !values.name.trim() ? 'Name the role' : tried && values.name.trim().length > 40 ? 'Name the role' : undefined) || nameServerErr || undefined;
  const p = values.permissions;
  // Only a Client admin can hand out access they don't have themselves (the server enforces it too).
  const grantable = (m: Module, x: Action) => isAdmin || can(m, x) || has(initial.permissions, m, x);
  const clamp = (next: Permissions) => {
    const out: Permissions = {};
    for (const m of MODULES) { const list = (next[m] ?? []).filter((x) => grantable(m, x)); if (list.length) out[m] = list; }
    return normalize(out);
  };
  const setPerms = (next: Permissions) => setValues((v) => ({ ...v, permissions: clamp(next) }));
  const scopeLocked = !isAdmin && me.scope === 'own' && initial.scope !== 'all';
  const summary = useMemo(() => roleSummary(p, values.scope), [p, values.scope]);
  const diff = useMemo(() => changesOf(initial.permissions, p), [initial.permissions, p]);

  const toggleRow = (m: Module, on: boolean) => setPerms(normalize({ ...p, [m]: on ? [...MODULE_ACTIONS[m]] : [] }));
  const toggleCol = (x: Action, on: boolean) => {
    let next = { ...p };
    for (const m of MODULES) {
      if (!valid(m, x)) continue;
      if (x === 'view' && !on) next = { ...next, [m]: [] };
      else next = setCell(next, m, x, on);
    }
    setPerms(normalize(next));
  };

  const onReview = (e: FormEvent) => {
    e.preventDefault();
    setTried(true); setBanner(null);
    if (!values.name.trim() || values.name.trim().length > 40) {
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    if (!Object.keys(normalize(p)).length) { setBanner({ tone: 'warning', text: 'Tick at least one permission.' }); return; }
    if (role?.mine && (diff.added.length || (values.scope === 'all' && initial.scope === 'own'))) {
      setBanner({ tone: 'danger', title: 'You can’t add access to your own role.', text: 'You have this role yourself. Ask another admin to make this change, so nobody can give themselves more access.' });
      return;
    }
    setReview(true);
  };

  const save = async () => {
    setSaving(true); setNameServerErr(null);
    const body = { name: values.name.trim(), description: values.description.trim() || null, scope: values.scope, permissions: normalize(p) };
    try {
      if (isNew) await api('/api/roles', { method: 'POST', body });
      else await api(`/api/roles/${role!.id}`, { method: 'PATCH', body: role!.builtin ? { ...body, name: undefined } : body });
      setSaved(true);
      setReview(false);
      toast(`Role “${body.name}” ${isNew ? 'created' : 'saved'}`);
      router.push('/dashboard/users/roles');
    } catch (err) {
      setReview(false);
      setSaving(false);
      if (isApiError(err) && err.field === 'name') { setNameServerErr(err.message); requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()); }
      else if (isApiError(err) && err.status === 403) setBanner({ tone: 'danger', title: 'This change was blocked.', text: `${err.message} The attempt is recorded in the audit trail.` });
      else setBanner({ tone: 'danger', text: messageOf(err) });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  if (loadErr) {
    if (loadErr.status === 404) {
      return (
        <div className={a.page}>
          <PageHeader back={{ href: '/dashboard/users/roles', label: 'Roles' }} title="Role not found" />
          <section className="card">
            <EmptyState title="We couldn’t find this role" icon="search" action={<ButtonLink variant="primary" href="/dashboard/users/roles">Back to roles</ButtonLink>}>
              It may have been deleted, or the link is wrong.
            </EmptyState>
          </section>
        </div>
      );
    }
    return (
      <div className={a.page}>
        <PageHeader back={{ href: '/dashboard/users/roles', label: 'Roles' }} title="Role" />
        <ErrorState title="We couldn’t load this role." onRetry={() => void load()}>{loadErr.message}</ErrorState>
      </div>
    );
  }
  if (!isNew && !role) {
    return (
      <div className={a.page} aria-busy="true">
        <Skeleton width="30%" height={36} /><Skeleton height={160} /><Skeleton height={420} />
      </div>
    );
  }

  const users = role?.users_count ?? 0;
  const subtitle = isNew
    ? 'Name it, choose what it can see, then tick what it can do.'
    : `${users} ${users === 1 ? 'person has' : 'people have'} this role. Changes apply the next time a page loads.`;

  return (
    <div className={a.page}>
      <PageHeader back={{ href: '/dashboard/users/roles', label: 'Roles' }} title={isNew ? 'New role' : role!.name} description={subtitle} />
      {role?.locked ? (
        <Banner tone="info" title="Client admin always has every permission.">It can’t be reduced, renamed or deleted, so this client always has someone who can fix access.</Banner>
      ) : readOnly ? (
        <Banner tone="info">Your role can view roles but not change them.</Banner>
      ) : role?.mine ? (
        <Banner tone="warning">You have this role yourself. You can remove access, but nobody can add access to their own role.</Banner>
      ) : !isAdmin ? (
        <Banner tone="info">You can only give permissions your own role has. Greyed-out boxes need a Client admin.</Banner>
      ) : null}
      {banner ? <Banner tone={banner.tone} title={banner.title}>{banner.text}</Banner> : null}

      <form ref={formRef} onSubmit={onReview} noValidate className={`stack-lg ${a.roleForm}`}>
        <Card>
          <div className="stack">
            <div className="form-grid">
              <TextInput
                label="Role name"
                maxLength={40}
                value={values.name}
                disabled={readOnly || !!role?.builtin}
                hint={role?.builtin && !role.locked ? 'Built-in roles keep their name.' : undefined}
                onValueChange={(x) => { setValues((v) => ({ ...v, name: x })); setNameServerErr(null); }}
                error={nameErr}
              />
              <TextInput
                label="Description"
                optional
                maxLength={255}
                placeholder="Who is this role for?"
                value={values.description}
                disabled={readOnly}
                onValueChange={(x) => setValues((v) => ({ ...v, description: x }))}
              />
            </div>
            <RadioCards
              legend={<>Data this role can see <InfoTip label="Data this role can see" tip="Limits which records people with this role see: everything, or only what they created." /></>}
              name="scope"
              value={values.scope}
              onValueChange={(x) => setValues((v) => ({ ...v, scope: x as Scope }))}
              options={[
                { value: 'all', title: SCOPE_LABEL.all, description: scopeLocked ? 'Your own role only sees records you created, so you can’t give more.' : 'Every product, batch, tag and scan of this client.', disabled: readOnly || scopeLocked },
                { value: 'own', title: SCOPE_LABEL.own, description: 'Their own products and batches.', disabled: readOnly },
              ]}
            />
          </div>
        </Card>

        <Card title="Permissions" help="Tick what this role can do in each area. Hover a column name to see what it allows." action={<span className={a.note}>Ticking Create, Edit, Delete, Approve or Export also ticks View. — means the action doesn’t exist for that area.</span>}>
          <div className={a.matrixWrap}>
            <table className={a.matrix}>
              <caption className="visually-hidden">Permissions: areas by actions</caption>
              <thead>
                <tr>
                  <th scope="col">Area</th>
                  {ACTIONS.map((x) => {
                    const mods = MODULES.filter((m) => valid(m, x));
                    const on = mods.filter((m) => has(p, m, x)).length;
                    return (
                      <th scope="col" key={x}>
                        <label className={a.colHead} data-tip={ACTION_TIPS[x]}>
                          <MatrixBox
                            checked={on === mods.length && mods.length > 0}
                            indeterminate={on > 0 && on < mods.length}
                            disabled={readOnly}
                            label={`${ACTION_LABELS[x]} for every area`}
                            onChange={(v) => toggleCol(x, v)}
                          />
                          <span aria-hidden="true">{ACTION_LABELS[x]}</span>
                        </label>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {MODULES.map((m) => {
                  const on = (p[m] ?? []).length;
                  const total = MODULE_ACTIONS[m].length;
                  return (
                    <tr key={m}>
                      <th scope="row">
                        <label className={a.rowHead}>
                          <MatrixBox
                            checked={on === total}
                            indeterminate={on > 0 && on < total}
                            disabled={readOnly}
                            label={`Every action on ${MODULE_LABELS[m]}`}
                            onChange={(v) => toggleRow(m, v)}
                          />
                          <span>
                            {MODULE_LABELS[m]}
                            {m === 'audit' ? <span className={a.userEmail} style={{ display: 'block' }} data-tip="The audit trail can’t be edited or deleted by anyone, so it stays a true record.">Read-only for everyone</span> : null}
                          </span>
                        </label>
                      </th>
                      {ACTIONS.map((x) => (
                        <td key={x}>
                          {valid(m, x) ? (
                            <label className={a.cellBox}>
                              <MatrixBox
                                checked={has(p, m, x)}
                                disabled={readOnly || !grantable(m, x)}
                                title={!readOnly && !grantable(m, x) ? 'Your own role doesn’t have this, so you can’t give it.' : undefined}
                                label={`${MODULE_LABELS[m]}: ${ACTION_LABELS[x]}`}
                                onChange={(v) => setPerms(setCell(p, m, x, v))}
                              />
                            </label>
                          ) : (
                            <span className={a.na}><span aria-hidden="true">—</span><span className="visually-hidden">Not available</span></span>
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <div className={a.grid2}>
          <Card title="What this role can do">
            <ul className={a.bullets} aria-live="polite">{summary.map((l) => <li key={l}>{l}</li>)}</ul>
          </Card>
          <Card title="Sidebar for this role" help="Preview of the menu people with this role will see.">
            <p className={a.note} style={{ marginBottom: 'var(--space-3)' }}>Areas without View are hidden. Opening one by link shows the “No access” page.</p>
            <ul className={a.sidebarList}>
              {MODULES.map((m) => {
                const v = has(p, m, 'view');
                return (
                  <li key={m}>
                    <span className={`${a.dot} ${v ? '' : a.dotOff}`} aria-hidden="true" />
                    <span className={v ? undefined : a.off}>{MODULE_LABELS[m]}</span>
                    {v ? null : <span className={a.hiddenTag}>hidden</span>}
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>

        <div className="form-actions">
          {readOnly ? (
            <ButtonLink href="/dashboard/users/roles">Back to roles</ButtonLink>
          ) : (
            <>
              <Button type="submit" variant="primary">Review and save</Button>
              <Button onClick={() => { if (confirmLeave()) { setSaved(true); router.push('/dashboard/users/roles'); } }}>Cancel</Button>
              {!isNew && !role?.builtin && !role?.locked && can('roles', 'delete') ? (
                <Button
                  variant="danger"
                  icon="trash"
                  onClick={() => setDel(true)}
                  disabled={users > 0}
                  data-tip={users > 0 ? 'People still have this role. Give them another role first.' : 'Removes this role for good. Nobody has it.'}
                >
                  Delete role
                </Button>
              ) : null}
            </>
          )}
        </div>
      </form>

      <Dialog
        open={review}
        onClose={saving ? () => {} : () => setReview(false)}
        title={`${isNew ? 'Create' : 'Save'} “${values.name.trim()}”?`}
        description={`Check what this role will be able to do${!isNew && users ? ` — it changes access for ${users} ${users === 1 ? 'person' : 'people'}` : ''}:`}
        wide
        footer={
          <>
            <Button onClick={() => setReview(false)} disabled={saving}>Back to editing</Button>
            <Button variant="primary" onClick={() => void save()} loading={saving} loadingText="Saving…" data-autofocus>{isNew ? 'Create role' : 'Save role'}</Button>
          </>
        }
      >
        <ul className={a.bullets}>{summary.map((l) => <li key={l}>{l}</li>)}</ul>
        {!isNew && (diff.added.length || diff.removed.length || values.scope !== initial.scope) ? (
          <div className="stack-sm">
            <h3 className={a.subhead}>What changes</h3>
            <ul className={a.bullets}>
              {diff.added.map((x) => <li key={`a${x}`}><span className="green">Adds</span> {x}</li>)}
              {diff.removed.map((x) => <li key={`r${x}`}><span className="danger">Removes</span> {x}</li>)}
              {values.scope !== initial.scope ? <li>Data they see: {SCOPE_LABEL[initial.scope]} → {SCOPE_LABEL[values.scope]}</li> : null}
            </ul>
          </div>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={del}
        onClose={() => setDel(false)}
        title={`Delete the “${role?.name ?? ''}” role?`}
        confirmLabel="Delete role"
        busyLabel="Deleting…"
        onConfirm={async () => {
          await api(`/api/roles/${role!.id}`, { method: 'DELETE' });
          setSaved(true);
          toast(`Role “${role!.name}” deleted`);
          router.push('/dashboard/users/roles');
        }}
      >
        {users ? `${users} ${users === 1 ? 'person has' : 'people have'} this role. Give them another role first, then delete it.` : 'Nobody has it, so nobody loses access. This can’t be undone.'}
      </ConfirmDialog>
    </div>
  );
}

function MatrixBox({ checked, indeterminate, disabled, label, title, onChange }: {
  checked: boolean; indeterminate?: boolean; disabled?: boolean; label: string; title?: string; onChange: (v: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!indeterminate; }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      className={a.box}
      checked={checked}
      disabled={disabled}
      aria-label={label}
      data-tip={title}
      aria-checked={indeterminate ? 'mixed' : checked}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}
