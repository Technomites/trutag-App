'use client';
/* Live design system (mirrors X_DesignSystem). Doubles as the visual test for every component and state. */
import { useMemo, useState, type ReactNode } from 'react';
import { fmtDateTime, fmtNumber, relative } from '@/lib/format';
import { generateTempPassword } from '@/lib/password';
import {
  Avatar, Badge, Banner, Button, ButtonLink, Card, Checkbox, CodeInput, ColorInput, ConfirmDialog, DataTable, DateInput, Dialog, Drawer,
  EmptyState, ErrorState, ICON_NAMES, Icon, IconButton, KeyValue, KpiCard, Logo, LogoUpload, NoAccess, NoResults, PageHeader,
  Pagination, PasswordInput, RadioCards, RowMenu, STATUS_PILLS, SaveBar, SearchInput, Segmented, Select, Skeleton, Spinner, StatusPill,
  TabPanel, Tabs, TextInput, Textarea, ThemeToggle, Toolbar, TypedConfirmDialog, WizardSteps, countLine, useToast, useUnsavedChanges,
  type Column, type RowKey,
} from '@/ui';

const COLORS: Array<[string, string]> = [
  ['--brand', 'Brand green · primary fills'], ['--brand-hover', 'Green hover'], ['--green-text', 'Green text'], ['--bg', 'Background'],
  ['--surface', 'Surface · cards'], ['--raised', 'Raised · hover'], ['--line', 'Line · dividers'], ['--control-border', 'Control border'],
  ['--ink', 'Ink · main text'], ['--muted', 'Muted · secondary'], ['--danger', 'Danger'], ['--warning', 'Warning'], ['--focus', 'Focus ring'],
  ['--on-brand', 'Text on green'],
];
const SPACES = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16];

interface Person { id: number; name: string; email: string; role: string; status: string; last: string | null }
const PEOPLE: Person[] = [
  { id: 1, name: 'Huzaifa Rizwan', email: 'huzaifa@iinovon.com', role: 'Client admin', status: 'active', last: '2026-12-16T09:59:00Z' },
  { id: 2, name: 'Sana Malik', email: 'sana.malik@iinovon.com', role: 'Staff', status: 'invited', last: null },
  { id: 3, name: 'Bilal Ahmed', email: 'bilal@iinovon.com', role: 'Manager', status: 'suspended', last: '2026-12-10T05:12:00Z' },
  { id: 4, name: 'Ayesha Khan', email: 'ayesha@iinovon.com', role: 'Read-only', status: 'locked', last: '2026-12-15T11:40:00Z' },
  { id: 5, name: 'Omar Farooq', email: 'omar@iinovon.com', role: 'Staff', status: 'deactivated', last: '2026-11-02T08:00:00Z' },
];

function Section({ id, title, intro, children }: { id: string; title: string; intro?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="stack-lg" style={{ paddingBlock: 'var(--space-8)', borderTop: '1px solid var(--line)' }}>
      <div className="stack-sm">
        <h2 id={`${id}-h`}>{title}</h2>
        {intro ? <p className="muted">{intro}</p> : null}
      </div>
      {children}
    </section>
  );
}
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 160px) minmax(0, 1fr)', gap: 'var(--space-4)', alignItems: 'start' }} className="ds-row">
      <p className="label muted" style={{ paddingTop: 'var(--space-2)' }}>{label}</p>
      <div className="row" style={{ alignItems: 'flex-start' }}>{children}</div>
    </div>
  );
}

export default function DesignSystemPage() {
  const toast = useToast();
  // forms
  const [text, setText] = useState('');
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [sel, setSel] = useState('');
  const [date, setDate] = useState('');
  const [chk, setChk] = useState(true);
  const [sw, setSw] = useState(false);
  const [role, setRole] = useState('manager');
  const [color, setColor] = useState('#66B846');
  const [logo, setLogo] = useState<string | null>(null);
  const [period, setPeriod] = useState<'7d' | '30d' | '90d'>('30d');
  const [loadingBtn, setLoadingBtn] = useState(false);
  // dialogs
  const [dlg, setDlg] = useState<null | 'dialog' | 'confirm' | 'typed' | 'drawer'>(null);
  // table
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({ key: 'name', dir: 'asc' });
  const [selected, setSelected] = useState<RowKey[]>([]);
  const [page, setPage] = useState(1);
  const [tableState, setTableState] = useState<'data' | 'loading' | 'empty' | 'error'>('data');
  // nav
  const [tab, setTab] = useState('profile');
  const [step, setStep] = useState(1);
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty);

  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const list = PEOPLE.filter((p) => (!ql || p.name.toLowerCase().includes(ql) || p.email.includes(ql)) && (!status || p.status === status));
    return [...list].sort((a, b) => String(a[sort.key as keyof Person] ?? '').localeCompare(String(b[sort.key as keyof Person] ?? '')) * (sort.dir === 'asc' ? 1 : -1));
  }, [q, status, sort]);
  const filtered = !!q.trim() || !!status;

  const columns: Column<Person>[] = [
    { key: 'name', header: 'Name', sortable: true, render: (p) => <div><strong style={{ fontWeight: 600 }}>{p.name}</strong><div className="caption muted">{p.email}</div></div> },
    { key: 'role', header: 'Role', sortable: true },
    { key: 'status', header: 'Status', render: (p) => <StatusPill status={p.status} /> },
    { key: 'last', header: 'Last sign-in', sortable: true, nowrap: true, render: (p) => (p.last ? fmtDateTime(p.last) : '—') },
  ];

  return (
    <>
      <PageHeader
        eyebrow="TRUTAG · Signal"
        title="Design system"
        description="Every colour, size and component used in the three web front ends, with their states. Switch the theme to check both."
        actions={<ThemeToggle />}
      />
      <nav aria-label="Sections" className="row" style={{ marginBottom: 'var(--space-4)' }}>
        {['colour', 'type', 'spacing', 'buttons', 'icons', 'forms', 'feedback', 'data', 'navigation'].map((s) => (
          <ButtonLink key={s} href={`#${s}`}>{s}</ButtonLink>
        ))}
      </nav>

      <Section id="colour" title="Colour" intro="Brand green is for actions and “genuine”. Green text uses --green-text. Every text pair passes WCAG AA in both themes.">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 'var(--space-3)' }}>
          {COLORS.map(([v, label]) => (
            <div key={v} className="card-flush" style={{ display: 'flex' }}>
              <span style={{ width: 'var(--space-12)', background: `var(${v})`, borderRight: '1px solid var(--line)' }} aria-hidden="true" />
              <div style={{ padding: 'var(--space-3)' }}><p className="label">{label}</p><code className="caption muted">{v}</code></div>
            </div>
          ))}
        </div>
        <div className="row">
          {(['--result-genuine', '--result-not-genuine', '--result-link-used'] as const).map((v, i) => (
            <span key={v} style={{ background: `var(${v})`, color: 'var(--on-brand)', padding: 'var(--space-2) var(--space-4)', borderRadius: 'var(--radius)', fontWeight: 700 }}>
              {['Genuine', 'Not genuine', 'Link already used'][i]}
            </span>
          ))}
        </div>
      </Section>

      <Section id="type" title="Type" intro="Montserrat only. Weights 300, 400, 500, 600, 700. Tabular numbers everywhere.">
        <p style={{ fontSize: 'var(--fs-display)', lineHeight: 'var(--lh-display)', fontWeight: 300 }}>IIN-000002</p>
        <p className="caption muted">Display · 52 / 300</p>
        <h1>Page title</h1><p className="caption muted">H1 · 30 / 500</p>
        <h2>Section heading</h2><p className="caption muted">H2 · 22 / 500</p>
        <h3>Card heading</h3><p className="caption muted">H3 · 18 / 600</p>
        <p className="body-lg">Body text for forms and customer pages. <span className="caption muted">Body-lg · 16</span></p>
        <p>Table and secondary body text. <span className="caption muted">Body · 14</span></p>
        <p className="label">Labels, hints and captions. <span className="caption muted">Label · 13 / 500</span></p>
        <p className="caption">Caption · 12 / 500 — {fmtDateTime('2026-12-16T09:59:00Z')} · {relative(Date.now() - 180000)} · {fmtNumber(1234567)}</p>
        <p className="overline muted">Table header · button label</p>
      </Section>

      <Section id="spacing" title="Spacing and shape" intro="8-point grid with a 4 px half step. Radius 8 for buttons, inputs and cards; 999 for pills. Minimum touch target 44 × 44.">
        <div className="row" style={{ alignItems: 'flex-end' }}>
          {SPACES.map((n) => (
            <div key={n} className="stack-sm" style={{ alignItems: 'center' }}>
              <span style={{ width: `var(--space-${n})`, height: 'var(--space-4)', background: 'var(--brand)', borderRadius: 2 }} aria-hidden="true" />
              <span className="caption muted">{n * 4}</span>
            </div>
          ))}
        </div>
        <div className="row">
          <span className="card" style={{ padding: 'var(--space-3)' }}>8 · cards, inputs</span>
          <StatusPill tone="outline">999 · pills</StatusPill>
          <Avatar name="Huzaifa Rizwan" />
          <Badge label="3 open alerts">3</Badge>
          <Logo />
        </div>
      </Section>

      <Section id="buttons" title="Buttons" intro="One primary action per view. Caps, bold. Loading keeps the width and shows a spinner with a verb.">
        <Row label="Primary">
          <Button variant="primary">Save</Button>
          <Button variant="primary" icon="plus">New batch</Button>
          <Button variant="primary" loading={loadingBtn} loadingText="Saving…" onClick={() => { setLoadingBtn(true); setTimeout(() => setLoadingBtn(false), 1500); }}>Click to load</Button>
          <Button variant="primary" loading loadingText="Saving…">Save</Button>
          <Button variant="primary" disabled>Disabled</Button>
        </Row>
        <Row label="Secondary">
          <Button>Cancel</Button><Button icon="download">Export CSV</Button><Button disabled>Disabled</Button>
        </Row>
        <Row label="Danger">
          <Button variant="danger">Delete user</Button><Button variant="danger" loading loadingText="Deleting…">Delete</Button>
        </Row>
        <Row label="Text / link">
          <Button variant="text">Forgot password?</Button><Button variant="text">Resend invitation</Button>
        </Row>
        <Row label="Large (48)">
          <Button variant="primary" size="lg">Continue</Button><Button size="lg">Back</Button>
        </Row>
        <Row label="Icon buttons">
          <IconButton icon="more" label="More actions" /><IconButton icon="close" label="Close" /><ThemeToggle /><IconButton icon="close" label="Close" ghost />
        </Row>
        <Row label="Spinner"><Spinner /><Spinner size="lg" label="Loading" /></Row>
      </Section>

      <Section id="icons" title="Icons" intro="Inline SVG, 1.7 stroke, decorative unless labelled.">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 'var(--space-2)' }}>
          {ICON_NAMES.map((n) => (
            <div key={n} className="row" style={{ gap: 'var(--space-2)' }}><Icon name={n} /><span className="caption muted">{n}</span></div>
          ))}
        </div>
      </Section>

      <Section id="forms" title="Forms" intro="Labels always visible above the field. Validated on submit, then live; errors sit under the field and name the fix.">
        <div className="form-grid">
          <TextInput label="Text input" placeholder="Placeholder" value={text} onValueChange={setText} hint="Hint text under the field." />
          <TextInput label="Error" type="email" value="huzaifa@" readOnly={false} onChange={() => {}} error="Enter a valid email address" />
          <TextInput label="Disabled" value="Can’t edit" disabled onChange={() => {}} />
          <TextInput label="Phone" type="tel" optional placeholder="03xx xxxxxxx" value="" onChange={() => {}} />
          <PasswordInput label="Password with rules" showRules value={pw} onValueChange={setPw} hint="Try typing a password." />
          <div className="stack-sm">
            <PasswordInput label="Password" value="" onChange={() => {}} autoComplete="off" />
            <Button variant="text" onClick={() => { const p = generateTempPassword(); setPw(p); toast('Temporary password generated'); }}>Generate temporary password</Button>
          </div>
          <CodeInput label="6-digit code" value={code} onValueChange={setCode} hint="Paste “123 456” to test." />
          <Select label="Select" placeholder="Choose a role" value={sel} onValueChange={setSel} options={[{ value: 'admin', label: 'Client admin' }, { value: 'manager', label: 'Manager' }, { value: 'staff', label: 'Staff' }]} />
          <DateInput label="Date" value={date} onValueChange={setDate} />
          <SearchInput label="Search users" placeholder="Name or email" value={text} onValueChange={setText} />
          <Textarea label="Textarea" optional value={text} onValueChange={setText} />
          <div className="stack">
            <Checkbox label="Checkbox" description="Description under the label." checked={chk} onCheckedChange={setChk} />
            <Checkbox label="Switch" switch checked={sw} onCheckedChange={setSw} />
            <Checkbox label="Disabled" checked={false} disabled onCheckedChange={() => {}} />
            <Checkbox label="With error" checked={false} onCheckedChange={() => {}} error="Tick the box once you have saved the codes" />
          </div>
        </div>
        <RadioCards
          legend="Role (radio cards)"
          name="ds-role"
          value={role}
          onValueChange={setRole}
          options={[
            { value: 'manager', title: 'Manager', description: 'Products, batches, tags, users and settings.' },
            { value: 'readonly', title: 'Read-only', description: 'Sees everything, changes nothing.' },
            { value: 'locked', title: 'Client admin', description: 'Locked role.', disabled: true },
          ]}
        />
        <div className="form-grid">
          <ColorInput label="Brand colour" value={color} onValueChange={setColor} hint="Type an invalid hex to see the error." />
          <LogoUpload value={logo} onValueChange={setLogo} />
        </div>
        <Row label="Segmented">
          <Segmented label="Period" value={period} onValueChange={setPeriod} options={[{ value: '7d', label: '7 days' }, { value: '30d', label: '30 days' }, { value: '90d', label: '90 days' }]} />
        </Row>
      </Section>

      <Section id="feedback" title="Feedback" intro="Toasts confirm, banners explain, dialogs ask before anything that can’t be undone.">
        <div className="stack">
          <Banner tone="danger" title="Email or password is wrong.">3 tries left before sign-in pauses for 15 minutes.</Banner>
          <Banner tone="info" title="Invitation sent.">It works until 23 Dec 2026.</Banner>
          <Banner tone="warning" title="Suspended.">They can’t sign in until an admin reactivates them.</Banner>
          <Banner tone="success" title="Password changed.">You’re signed out on your other devices.</Banner>
        </div>
        <Row label="Toast">
          <Button onClick={() => toast('Product saved')}>Show toast</Button>
          <Button onClick={() => toast('2 alerts marked as checked', { action: { label: 'Undo', onClick: () => toast('Undone') } })}>Toast with action</Button>
        </Row>
        <Row label="Dialogs">
          <Button onClick={() => setDlg('dialog')}>Dialog</Button>
          <Button onClick={() => setDlg('confirm')}>Confirm dialog</Button>
          <Button variant="danger" onClick={() => setDlg('typed')}>Typed confirm</Button>
          <Button onClick={() => setDlg('drawer')}>Drawer</Button>
        </Row>
        <Row label="Status pills">
          {Object.keys(STATUS_PILLS).map((k) => <StatusPill key={k} status={k} />)}
        </Row>
        <div className="grid-2">
          <Card><EmptyState title="It’s only you so far" action={<Button variant="primary" icon="plus">Invite user</Button>}>Invite the people who will manage clients.</EmptyState></Card>
          <Card><NoResults onClear={() => toast('Filters cleared')} /></Card>
          <Card><ErrorState title="We couldn’t load users." onRetry={() => toast('Retrying')} /></Card>
          <Card>
            <div className="stack" aria-busy="true"><Skeleton width="60%" /><Skeleton /><Skeleton width="80%" /><Skeleton width="40%" /></div>
          </Card>
        </div>
        <Card><NoAccess roleName="Staff" moduleLabel="Key batches" /></Card>
      </Section>

      <Section id="data" title="Data" intro="Tables: caps headers, 14 px rows, sortable headers, bulk bar, row actions last (every action a visible icon button, danger last). Toolbar search and filter counts while filtering.">
        <div className="kpi-grid">
          <KpiCard label="Tags in use" sub="1 batch, all tapped" value="10" />
          <KpiCard label="Taps" sub="23 genuine" value="26" />
          <KpiCard label="Not genuine" sub="12 Dec 2026, 15:40" value="3" tone="danger" />
          <KpiCard label="Open alerts" sub="Across clients" value="3" tone="danger" />
        </div>
        <Row label="Table state">
          <Segmented label="Table state" value={tableState} onValueChange={setTableState} options={[{ value: 'data', label: 'Data' }, { value: 'loading', label: 'Loading' }, { value: 'empty', label: 'Empty' }, { value: 'error', label: 'Error' }]} />
        </Row>
        <DataTable<Person>
          caption="Users (sample)"
          columns={columns}
          rows={tableState === 'data' ? rows : []}
          rowKey={(p) => p.id}
          loading={tableState === 'loading'}
          error={tableState === 'error' ? 'Check your connection, then try again. Your filters are kept.' : null}
          errorTitle="We couldn’t load users."
          onRetry={() => setTableState('data')}
          filtered={tableState === 'data' && filtered}
          onClearFilters={() => { setQ(''); setStatus(''); }}
          empty={<EmptyState title="It’s only you so far" action={<Button variant="primary">Invite user</Button>}>Invite the people who will manage this brand.</EmptyState>}
          sort={sort}
          onSortChange={(key, dir) => setSort({ key, dir })}
          selectable
          selected={selected}
          onSelectedChange={setSelected}
          rowLabel={(p) => `Select ${p.name}`}
          bulkActions={<><Button onClick={() => toast(`${selected.length} suspended`)}>Suspend</Button><Button icon="download">Export selected</Button></>}
          rowMenu={(p) => (
            <RowMenu
              label={`Actions for ${p.name}`}
              items={[
                { label: 'Change role', icon: 'roles', tip: 'Pick a different role for this person.', onSelect: () => toast('Change role') },
                { label: 'Force password reset', icon: 'key', tip: 'Emails them a link to set a new password.', onSelect: () => toast('Reset sent') },
                { label: 'Reactivate', icon: 'refresh', tip: 'Lets them sign in again.', disabled: p.status !== 'deactivated', reason: p.status !== 'deactivated' ? 'They are already active.' : undefined },
                { label: 'Delete user', icon: 'trash', danger: true, tip: 'Removes them after you confirm.', onSelect: () => setDlg('confirm') },
              ]}
            />
          )}
          toolbar={
            <Toolbar
              search={{ value: q, onChange: setQ, placeholder: 'Name or email' }}
              filters={<Select label="Status" placeholder="All statuses" value={status} onValueChange={setStatus} options={['active', 'invited', 'suspended', 'locked', 'deactivated'].map((v) => ({ value: v, label: STATUS_PILLS[v][0] }))} />}
              activeCount={status ? 1 : 0}
              onClearAll={() => { setStatus(''); setQ(''); }}
              count={countLine(rows.length, PEOPLE.length, filtered)}
              actions={<Button icon="download">Export CSV</Button>}
            />
          }
          footer={<Pagination page={page} pageSize={2} total={rows.length} onPageChange={setPage} />}
        />
        <Card title="Key / value">
          <KeyValue items={[['Role', 'Admin'], ['Clients', 'All clients'], ['Last sign-in', fmtDateTime('2026-12-16T09:59:00Z')]]} />
        </Card>
      </Section>

      <Section id="navigation" title="Navigation" intro="Sidebar on desktop (top bar under 900 px), tabs inside a page, steps in wizards.">
        <Tabs label="Profile sections" value={tab} onValueChange={setTab} items={[{ id: 'profile', label: 'Profile' }, { id: 'password', label: 'Password' }, { id: 'security', label: 'Security' }]} />
        <TabPanel id="profile" active={tab === 'profile'}><p className="muted">Profile tab content.</p></TabPanel>
        <TabPanel id="password" active={tab === 'password'}><p className="muted">Password tab content.</p></TabPanel>
        <TabPanel id="security" active={tab === 'security'}><p className="muted">Security tab content.</p></TabPanel>
        <div className="grid-2">
          <div className="stack">
            <WizardSteps steps={[{ id: 'brand', label: 'Brand' }, { id: 'theme', label: 'Theme', optional: true }, { id: 'admin', label: 'Client admin' }]} current={step} onStepClick={setStep} />
            <div className="row"><Button onClick={() => setStep((s) => Math.max(0, s - 1))}>Back</Button><Button variant="primary" onClick={() => setStep((s) => Math.min(2, s + 1))}>Next</Button></div>
          </div>
          <div className="stack">
            <PageHeader
              back={{ href: '/dashboard/users', label: 'Users' }}
              title="Sana Malik"
              description="Staff · invited 12 Dec 2026"
              actions={
                <>
                  <Button icon="mail" data-tip="Sends the invitation email again.">Resend invitation</Button>
                  <Button icon="key" data-tip="Emails them a link to set a new password.">Force password reset</Button>
                  <Button icon="refresh" aria-disabled data-tip="They are already active.">Activate</Button>
                  <Button variant="danger" icon="trash" onClick={() => setDlg('confirm')} data-tip="Removes them after you confirm.">Delete user</Button>
                </>
              }
            />
            <p className="muted">Every action stays visible: secondary buttons in the header, danger last and red. Disabled actions give the reason in their tooltip.</p>
          </div>
        </div>
        <Row label="Unsaved guard">
          <Checkbox label="Pretend this form has changes (then click a nav link)" checked={dirty} onCheckedChange={setDirty} />
          <SaveBar dirty={dirty} onSave={() => { setDirty(false); toast('Theme saved'); }} onDiscard={() => setDirty(false)} saveLabel="Save theme" note="Unsaved changes. Customers will still see the saved theme." />
        </Row>
      </Section>

      <Dialog open={dlg === 'dialog'} onClose={() => setDlg(null)} title="Add station" description="Name the PC and say where it is." footer={<><Button onClick={() => setDlg(null)}>Cancel</Button><Button variant="primary" onClick={() => setDlg(null)}>Add station</Button></>}>
        <TextInput label="Station name" value="" onChange={() => {}} data-autofocus />
      </Dialog>
      <ConfirmDialog open={dlg === 'confirm'} onClose={() => setDlg(null)} title="Revoke Office PC?" confirmLabel="Revoke station" busyLabel="Revoking…" onConfirm={() => new Promise((r) => setTimeout(r, 900))}>
        It can no longer ask for keys. To use this PC again, add it as a new station.
      </ConfirmDialog>
      <TypedConfirmDialog open={dlg === 'typed'} onClose={() => setDlg(null)} title="Delete iinovon?" expected="iinovon" confirmLabel="Delete client" busyLabel="Deleting…" onConfirm={() => toast('Client deleted')}>
        This removes the client and its users. It can’t be undone.
      </TypedConfirmDialog>
      <Drawer open={dlg === 'drawer'} onClose={() => setDlg(null)} title="Settings changed" description="16 Dec 2026, 11:05 · Huzaifa Rizwan">
        <KeyValue items={[['Field', 'Brand colour'], ['Before', '#66B846'], ['After', '#1F4FD8'], ['IP', '203.0.113.4'], ['Device', 'Chrome on Windows']]} />
      </Drawer>
    </>
  );
}
