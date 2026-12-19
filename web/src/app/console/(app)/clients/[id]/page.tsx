'use client';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, isApiError } from '@/lib/api';
import { isEmail, messageOf, useValidation } from '@/lib/forms';
import { PASSWORD_MESSAGES, passwordOk, passwordProblem } from '@/lib/password';
import { fmtDate, fmtDateTime, fmtNumber } from '@/lib/format';
import { usePageTitle } from '@/lib/usePageTitle';
import {
  Banner, Button, ButtonLink, Checkbox, ColorInput, DataTable, Dialog, EmptyState, ErrorState, KpiCard, LogoUpload, PageHeader, RowMenu,
  InfoTip, PasswordInput, Skeleton, StatusPill, TextInput, useToast, type Column,
} from '@/ui';
import { BrandPreview } from '../../_components/brand';
import { ClientStatusDialog, DeleteClientDialog, EditClientDialog, openClientDashboard } from '../../_components/ClientDialogs';
import { LeaveGuard } from '../../_components/LeaveGuard';
import { useResource } from '../../_components/useResource';
import { CONSOLE_API, DEFAULT_THEME, type BackupRow, type ClientAdmin, type ClientDetail, type ClientRow } from '../../_components/types';
import s from '../../_components/console.module.css';

export default function ClientPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params?.id);
  const router = useRouter();
  const toast = useToast();
  const { data, setData, loading, error, reload } = useResource<ClientDetail>(Number.isInteger(id) && id > 0 ? `${CONSOLE_API}/clients/${id}` : null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [statusFor, setStatusFor] = useState<ClientRow | null>(null);
  const [inviting, setInviting] = useState(false);
  const [opening, setOpening] = useState(false);
  const [pwFor, setPwFor] = useState<ClientAdmin | null>(null);

  // ---- theme state
  const client = data?.item ?? null;
  usePageTitle(client?.name ?? (!Number.isInteger(id) || id <= 0 || error?.status === 404 ? 'Client not found' : null));
  const savedColor = (client?.theme_color || DEFAULT_THEME).toUpperCase();
  const savedLogo = client?.logo_url ?? null;
  const [color, setColor] = useState(DEFAULT_THEME);
  const [logo, setLogo] = useState<string | null>(null);
  const [logoTouched, setLogoTouched] = useState(false);
  const [savingTheme, setSavingTheme] = useState(false);
  const [themeErr, setThemeErr] = useState<{ field?: string; message: string } | null>(null);
  const loadedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!client) return;
    const key = `${client.id}:${savedColor}:${savedLogo}`;
    if (loadedFor.current === key) return;
    loadedFor.current = key;
    setColor(savedColor); setLogo(savedLogo); setLogoTouched(false); setThemeErr(null);
  }, [client, savedColor, savedLogo]);

  const dirty = !!client && (color.toUpperCase() !== savedColor || (logoTouched && logo !== savedLogo));
  const discard = () => { setColor(savedColor); setLogo(savedLogo); setLogoTouched(false); setThemeErr(null); };

  const saveTheme = async () => {
    if (!client || !dirty) return;
    setSavingTheme(true); setThemeErr(null);
    try {
      const body: Record<string, string | null> = { theme_color: color.toUpperCase() };
      if (logoTouched && logo !== savedLogo) body.logo_data_url = logo; // data URL, or null = back to the iinovon logo
      const res = await api<{ item: ClientRow }>(`${CONSOLE_API}/clients/${client.id}/theme`, { method: 'PUT', body });
      setData((d) => (d ? { ...d, item: res.item } : d));
      toast(`Theme saved for ${client.name}. Customers see it on their next tap`);
    } catch (e) {
      setThemeErr({ field: isApiError(e) ? e.field : undefined, message: messageOf(e) });
    } finally {
      setSavingTheme(false);
    }
  };

  const openDash = async () => {
    if (!client) return;
    setOpening(true);
    try { await openClientDashboard(client.id); } catch (e) { setOpening(false); toast(messageOf(e)); }
  };

  if (!Number.isInteger(id) || id <= 0 || (error && error.status === 404)) {
    return (
      <div className={s.page}>
        <PageHeader back={{ href: '/console/clients', label: 'Clients' }} title="Client not found" />
        <div className="card">
          <EmptyState title="This client doesn’t exist" icon="info" action={<ButtonLink href="/console/clients">Back to clients</ButtonLink>}>
            It may have been deleted. Open it again from the Clients list.
          </EmptyState>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className={s.page}>
        <PageHeader back={{ href: '/console/clients', label: 'Clients' }} title="Client" />
        <div className="card"><ErrorState title="We couldn’t load this client." onRetry={reload}>{error.message}</ErrorState></div>
      </div>
    );
  }

  const counts = data?.counts;
  const kpi = (n: number | undefined) => (loading && !data ? <Skeleton width={48} height={40} /> : fmtNumber(n ?? 0));

  const adminCols: Column<ClientAdmin>[] = [
    { key: 'name', header: 'Name', className: s.fitCell, render: (a) => <span className={s.whoName}>{a.name}</span> },
    { key: 'email', header: 'Email' },
    { key: 'status', header: 'Status', help: 'Active can sign in. Invited is an old account with no password yet: use Edit login.', render: (a) => <StatusPill status={a.status} /> },
    {
      key: 'last', header: 'Last sign-in', help: 'When they last signed in to the client dashboard (Pakistan time).', nowrap: true,
      render: (a) => (a.last_sign_in_at ? fmtDateTime(a.last_sign_in_at) : <span className="muted">Never</span>),
    },
  ];

  return (
    <div className={s.page}>
      <LeaveGuard dirty={dirty} title="Leave without saving the theme?" onLeave={discard}>
        Your changes to {client?.name ?? 'this client'}’s logo or colour will be lost. Customers keep seeing the saved theme.
      </LeaveGuard>

      {/* Four header buttons: they move below the title once the name and meta line would get narrower than ~28rem. */}
      <div className={s.detailHeader}>
      <PageHeader
        back={{ href: '/console/clients', label: 'Clients' }}
        title={client ? client.name : <Skeleton width={200} height={32} />}
        description={client ? (
          <span className={s.clientMeta}>
            <span className="nowrap">Client code <strong className="mono">{client.code}</strong></span>
            {client.industry_name ? <span className="nowrap">· {client.industry_name}</span> : null}
            <span className="nowrap">· onboarded {fmtDate(client.created_at)}</span>
            <StatusPill status={client.status} tone={client.status === 'active' ? 'green' : 'warning'} />
            {client.website ? <a href={client.website} target="_blank" rel="noopener noreferrer">{client.website.replace(/^https?:\/\//, '')}</a> : null}
          </span>
        ) : undefined}
        actions={client ? (
          <>
            <Button variant="primary" icon="external" data-tip="Signs you in to this client’s dashboard with full access for 1 hour. Everything is logged." onClick={openDash} loading={opening} loadingText="Opening…">Open dashboard</Button>
            {client.status === 'active' ? (
              <Button icon="pause" data-tip="Stops sign-ins and encoding for this client. Nothing is deleted." onClick={() => setStatusFor(client)}>Pause</Button>
            ) : (
              <Button icon="play" data-tip="Lets its users sign in and stations encode again." onClick={() => setStatusFor(client)}>Reactivate</Button>
            )}
            <Button icon="edit" data-tip="Change the brand name, code, website, industry or status." onClick={() => setEditing(true)}>Edit details</Button>
            <Button variant="danger" icon="trash" data-tip="Permanently remove this client. Only possible before any tags are encoded; you type its name to confirm." onClick={() => setDeleting(true)}>Delete</Button>
          </>
        ) : undefined}
      />
      </div>

      <Banner tone="info" title="Full access.">
        Opening the dashboard lets you change anything as this client’s Client admin would. A banner stays on screen and every action goes into the client’s audit trail. The session ends after 1 hour.
      </Banner>

      <div className="kpi-grid">
        <KpiCard label="Products" tip="Products this client has set up in its dashboard." value={kpi(counts?.products)} />
        <KpiCard label="Batches" tip="Production batches created for this client’s products, all time." value={kpi(counts?.batches)} />
        <KpiCard label="Tags" tip="Tags encoded for this client at stations, all time." value={kpi(counts?.tags)} />
        <KpiCard label="Taps" tip="Every phone tap on this client’s tags, all time, including failed checks." value={kpi(counts?.taps)} />
      </div>

      <section className={`card ${s.cq}`} aria-labelledby="theme-h">
        <div className={s.split}>
          <div className={s.section}>
            <h2 id="theme-h">Theme and branding</h2>
            <p className={s.sectionText}>The logo and colour customers see on this client’s verify pages. Only iinovon can change them.</p>
            {client ? <BrandPreview color={color} logo={logo} brandName={client.name} /> : <Skeleton height={240} />}
          </div>
          <div className={s.controls}>
            {client ? (
              <>
                <LogoUpload
                  value={logo}
                  onValueChange={(x) => { setLogo(x); setLogoTouched(true); }}
                  hint="PNG or SVG with a transparent background, up to 512 KB."
                  error={themeErr?.field === 'logo_data_url' ? themeErr.message : null}
                />
                <ColorInput
                  label="Brand colour"
                  value={color}
                  onValueChange={setColor}
                  hint="Used for the result header and buttons. Not genuine and Link already used keep their own colours."
                  error={themeErr?.field === 'theme_color' ? themeErr.message : null}
                />
                <div className="row">
                  <Button
                    data-tip="Resets the colour and logo to the standard iinovon look. Nothing changes until you save."
                    onClick={() => { setColor(DEFAULT_THEME); if (savedLogo !== null || logo !== null) { setLogo(null); setLogoTouched(true); } }}
                    disabled={color.toUpperCase() === DEFAULT_THEME && logo === null}
                  >
                    Use iinovon theme
                  </Button>
                </div>
                {themeErr && !themeErr.field ? <Banner tone="danger">{themeErr.message}</Banner> : null}
                <div className={s.themeFoot}>
                  <Button variant="primary" onClick={saveTheme} disabled={!dirty} loading={savingTheme} loadingText="Saving…">Save theme</Button>
                  {dirty ? <Button onClick={discard} disabled={savingTheme}>Discard</Button> : null}
                  <span role="status" className={`${s.note} ${dirty ? s.noteWarn : ''}`}>
                    {dirty ? 'Unsaved changes. Customers still see the saved theme.' : 'Saved. Customers see this theme on their next tap.'}
                  </span>
                </div>
              </>
            ) : (
              <>
                <Skeleton height={80} />
                <Skeleton height={44} />
              </>
            )}
          </div>
        </div>
      </section>

      <section className={s.section} aria-labelledby="admins-h">
        <div className={s.sectionHead}>
          <h2 id="admins-h">Client admins</h2>
          <Button icon="plus" data-tip="Create a Client admin account with a password you set. Share it with them." onClick={() => setInviting(true)} disabled={!client}>Add client admin</Button>
        </div>
        <p className={s.sectionText}>Client admins run their own dashboard: users, roles, products, batches and key batches. They can’t change the theme.</p>
        <DataTable
          caption="Client admins"
          columns={adminCols}
          rows={data?.admins ?? []}
          rowKey={(a) => a.id}
          rowMenu={(a) => (
            <RowMenu
              label={`Actions for ${a.name}`}
              items={[{ label: 'Edit login', icon: 'key', tip: 'Change their name, sign-in email or password. A new email or password signs them out.', onSelect: () => setPwFor(a) }]}
            />
          )}
          loading={loading}
          error={error}
          onRetry={reload}
          errorTitle="We couldn’t load the client admins."
          skeletonRows={2}
          maxHeight="none"
          empty={
            <EmptyState title="No client admin yet" action={<Button onClick={() => setInviting(true)}>Add client admin</Button>}>
              Add someone at the brand to run this client’s dashboard.
            </EmptyState>
          }
        />
      </section>

      {client ? <ClientBackupCard client={client} onChanged={(c) => setData((d) => (d ? { ...d, item: { ...d.item, ...c } } : d))} /> : null}

      {client ? (
        <>
          <EditClientDialog client={editing ? client : null} open={editing} onClose={() => setEditing(false)}
            onSaved={(c) => setData((d) => (d ? { ...d, item: { ...d.item, ...c } } : d))} />
          <ClientStatusDialog client={statusFor} onClose={() => setStatusFor(null)}
            onSaved={(c) => setData((d) => (d ? { ...d, item: { ...d.item, ...c } } : d))} />
          <DeleteClientDialog client={deleting ? client : null} open={deleting} onClose={() => setDeleting(false)}
            onDeleted={() => router.push('/console/clients')} />
          <AdminDialog clientId={client.id} clientName={client.name} open={inviting} onClose={() => setInviting(false)} onDone={reload} />
          <AdminDialog clientId={client.id} clientName={client.name} admin={pwFor} open={!!pwFor} onClose={() => setPwFor(null)} onDone={reload} />
        </>
      ) : null}
    </div>
  );
}

/** Add a Client admin (name, email, password) or, with `admin`, edit their name, email and/or password. No emails are sent. */
function AdminDialog({ clientId, clientName, admin, open, onClose, onDone }: {
  clientId: number; clientName: string; admin?: ClientAdmin | null; open: boolean; onClose: () => void; onDone: () => void;
}) {
  const toast = useToast();
  const root = useRef<HTMLFormElement>(null);
  const editing = !!admin;
  const [v, setV] = useState({ name: '', email: '', password: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const val = useValidation(v, (x: { name: string; email: string; password: string; confirm: string }) => ({
    name: !x.name.trim() ? 'Enter their full name' : undefined,
    email: !x.email.trim() ? 'Enter their email' : !isEmail(x.email) ? 'Enter a valid email address' : undefined,
    // Editing: the password is optional (empty keeps the current one).
    password: editing && !x.password ? undefined : !passwordOk(x.password) ? passwordProblem(x.password) : undefined,
    confirm: x.confirm !== x.password ? PASSWORD_MESSAGES.mismatch : undefined,
  }), { root });

  useEffect(() => {
    if (open) { setV({ name: admin?.name ?? '', email: admin?.email ?? '', password: '', confirm: '' }); setBanner(null); val.reset(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!val.submit()) return;
    setBusy(true); setBanner(null);
    try {
      if (admin) {
        const body: Record<string, string> = { name: v.name.trim(), email: v.email.trim() };
        if (v.password) body.password = v.password;
        await api(`${CONSOLE_API}/clients/${clientId}/admins/${admin.id}`, { method: 'PATCH', body });
        const newLogin = v.password || v.email.trim().toLowerCase() !== admin.email.toLowerCase();
        toast(newLogin ? `Saved. ${v.name.trim()} now signs in with ${v.email.trim()}${v.password ? ' and the new password' : ''}` : 'Saved');
      } else {
        await api(`${CONSOLE_API}/clients/${clientId}/admins`, { method: 'POST', body: { name: v.name.trim(), email: v.email.trim(), password: v.password } });
        toast(`${v.name.trim()} can now sign in with ${v.email.trim()}`);
      }
      onDone();
      onClose();
    } catch (err) {
      if (!val.serverError(err)) setBanner(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={busy ? () => {} : onClose}
      title={admin ? `Edit login for ${admin.name}` : `Add a client admin for ${clientName}`}
      description={admin
        ? 'Change their name, the email they sign in with, or set a new password. A new email or password signs them out everywhere. No email is sent: tell them yourself.'
        : `They run ${clientName}’s dashboard. No email is sent: share the email and password with them. They can change the password from My profile.`}
    >
      <form ref={root} className={s.dialogForm} onSubmit={submit} noValidate>
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        <TextInput label="Full name" value={v.name} maxLength={120} autoComplete="off" error={val.errors.name}
          onValueChange={(x) => setV((o) => ({ ...o, name: x }))} data-autofocus />
        <TextInput label="Email" type="email" value={v.email} maxLength={190} autoComplete="off" error={val.errors.email}
          tip="They sign in to the client dashboard with this email." onValueChange={(x) => setV((o) => ({ ...o, email: x }))} />
        <PasswordInput label={admin ? 'New password' : 'Password'} optional={editing} showRules={!editing || !!v.password} autoComplete="new-password"
          hint={editing ? 'Leave empty to keep their current password.' : undefined} value={v.password} error={val.errors.password}
          onValueChange={(x) => setV((o) => ({ ...o, password: x }))} />
        {!editing || v.password ? (
          <PasswordInput label={admin ? 'Confirm new password' : 'Confirm password'} autoComplete="new-password" value={v.confirm} error={val.errors.confirm}
            onValueChange={(x) => setV((o) => ({ ...o, confirm: x }))} />
        ) : null}
        <div className="form-actions">
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" type="submit" loading={busy} loadingText="Saving…">{admin ? 'Save' : 'Add client admin'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Super Admin decides whether this client may download a backup of its own data; shows its recent downloads. */
function ClientBackupCard({ client, onChanged }: { client: ClientRow; onChanged: (c: ClientRow) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const history = useResource<{ items: BackupRow[] }>(`${CONSOLE_API}/backups?kind=client_export&client_id=${client.id}&page_size=5`);

  const toggle = async (allowed: boolean) => {
    setBusy(true);
    try {
      const r = await api<{ item: ClientRow }>(`${CONSOLE_API}/clients/${client.id}`, { method: 'PATCH', body: { backup_allowed: allowed } });
      onChanged(r.item);
      toast(allowed ? `${client.name} can now download a backup of its data` : `${client.name} can no longer download backups`);
    } catch (e) {
      toast(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const rows = history.data?.items ?? [];
  return (
    <section className="card stack" aria-labelledby="backup-h">
      <h2 id="backup-h">Data backup</h2>
      <Checkbox
        switch
        label="Allow this client to download a backup of its data"
        description="Its Client admin gets a Data backup section in My profile → Client settings: a ZIP of CSV files with only this client’s data. Passwords, sign-in secrets and tag keys are never included."
        checked={client.backup_allowed}
        data-tip="On: the client can download its own data. Off: the option is hidden. Each change is logged."
        disabled={busy}
        onCheckedChange={(v) => void toggle(v)}
      />
      <div>
        <p className="label">Recent downloads<InfoTip tip="Every data backup this client downloaded, newest first." label="Recent downloads" /></p>
        {history.loading && !history.data ? <Skeleton height={40} /> : rows.length ? (
          <ul className="stack-sm" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {rows.map((r) => (
              <li key={r.id} className="caption">
                {fmtDateTime(r.created_at)} · {r.created_by_user_name || r.created_by_name || 'Unknown'} · {fmtNumber(r.row_count ?? 0)} rows
              </li>
            ))}
          </ul>
        ) : <p className="caption muted">No downloads yet.</p>}
      </div>
    </section>
  );
}
