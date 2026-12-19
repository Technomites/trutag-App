'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, downloadCsv, type ListResponse } from '@/lib/api';
import { messageOf, useValidation } from '@/lib/forms';
import { fmtDateTime, fmtNumber, fmtTime, isoDay } from '@/lib/format';
import { useList } from '@/lib/useList';
import {
  Banner, Button, ButtonLink, ConfirmDialog, DataTable, DateInput, Dialog, EmptyState, Icon, PageHeader, Pagination, RowMenu, Select,
  StatusPill, TabPanel, Tabs, TextInput, Toolbar, countLine, useToast, type Column,
} from '@/ui';
import { useResource } from '../_components/useResource';
import { CONSOLE_API, type KeyRequest, type Station, type Teammate } from '../_components/types';
import s from '../_components/console.module.css';

export default function StationsPage() {
  const [tab, setTab] = useState('stations');
  return (
    <div className={s.page}>
      <PageHeader
        title="Stations"
        description="A station PC holds no keys. It signs in with its token plus an operator’s password and code, then asks for one tag’s keys at a time."
        actions={<ButtonLink variant="primary" href="/console/stations/new" icon="plus">Add station</ButtonLink>}
      />
      <Tabs
        label="Stations sections"
        value={tab}
        onValueChange={setTab}
        items={[{ id: 'stations', label: 'Stations' }, { id: 'key-requests', label: 'Key requests' }]}
      />
      <TabPanel id="stations" active={tab === 'stations'}><StationsTab /></TabPanel>
      <TabPanel id="key-requests" active={tab === 'key-requests'}><KeyRequestsTab /></TabPanel>
    </div>
  );
}

function stationStatus(st: Station) {
  if (st.status === 'revoked') return <StatusPill status="revoked" />;
  if (!st.last_seen_at) return <StatusPill status="pending" tone="neutral">Waiting</StatusPill>;
  return <StatusPill status="active" />;
}

function StationsTab() {
  const toast = useToast();
  const list = useList<Station>(`${CONSOLE_API}/stations`, { sort: 'created_at', dir: 'desc', filters: { status: '' } });
  const [renaming, setRenaming] = useState<Station | null>(null);
  const [revoking, setRevoking] = useState<Station | null>(null);
  const [deleting, setDeleting] = useState<Station | null>(null);
  const [rekeying, setRekeying] = useState<Station | null>(null);
  const [fresh, setFresh] = useState<{ station: Station; token: string } | null>(null);
  const [shown, setShown] = useState<Record<number, string>>({});

  // Full token from the server (each fetch is audited). Older stations have no saved token: offer a new one.
  const fullToken = async (st: Station): Promise<string | null> => {
    if (!st.token_saved) { setRekeying(st); return null; }
    try {
      return (await api<{ token: string }>(`${CONSOLE_API}/stations/${st.id}/token`)).token;
    } catch (err) {
      toast(messageOf(err));
      return null;
    }
  };

  const columns: Column<Station>[] = [
    {
      key: 'name', header: 'Station', sortable: true,
      render: (st) => (
        <span className={s.who}>
          <span className={s.whoName}>{st.name}</span>
          {st.token_hint ? (
            <span className={`${s.whoSub} ${s.tokenLine}`}>
              <span className="mono">Token {shown[st.id] ?? `${st.token_hint}…`}</span>
              {st.status !== 'revoked' ? (
                <>
                  <button type="button" className={s.copyInline}
                    aria-label={shown[st.id] ? `Hide token for ${st.name}` : `Show full token for ${st.name}`}
                    data-tip={shown[st.id] ? 'Hide the token' : 'Show the full token'}
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (shown[st.id]) { setShown((o) => { const n = { ...o }; delete n[st.id]; return n; }); return; }
                      const t = await fullToken(st);
                      if (t) setShown((o) => ({ ...o, [st.id]: t }));
                    }}>
                    <Icon name="eye" size={14} />
                  </button>
                  <button type="button" className={s.copyInline} aria-label={`Copy token for ${st.name}`} data-tip="Copy the full token"
                    onClick={async (e) => {
                      e.stopPropagation();
                      const t = shown[st.id] ?? await fullToken(st);
                      if (t) await copyText(t, 'Token copied', toast);
                    }}>
                    <Icon name="copy" size={14} />
                  </button>
                </>
              ) : null}
            </span>
          ) : null}
        </span>
      ),
    },
    { key: 'location', header: 'Where', className: s.wrap },
    { key: 'status', header: 'Status', sortable: true, help: 'Waiting means the station hasn’t signed in yet. Revoked stations can’t get keys.', render: stationStatus },
    { key: 'last_seen_at', header: 'Last seen', sortable: true, help: 'The last time this station contacted the server (Pakistan time).', nowrap: true, render: (st) => (st.last_seen_at ? fmtDateTime(st.last_seen_at) : 'Never') },
    { key: 'last_operator_name', header: 'Last operator', help: 'The operator who most recently started an encoding run here.', render: (st) => st.last_operator_name || '—' },
    { key: 'tags', header: 'Tags', help: 'Tags encoded at this station, all time and all clients.', align: 'right', className: 'num', render: (st) => fmtNumber(st.tags ?? 0) },
  ];

  return (
    <>
      <DataTable
        caption="Stations"
        columns={columns}
        rows={list.items}
        rowKey={(st) => st.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.retry}
        errorTitle="We couldn’t load stations."
        filtered={list.filtered}
        onClearFilters={list.clearAll}
        sort={list.sort}
        onSortChange={list.setSort}
        empty={
          <EmptyState title="No stations yet" action={<ButtonLink href="/console/stations/new">Add your first station</ButtonLink>}>
            Add the PC that encodes tags. You get a one-time token to enter on it.
          </EmptyState>
        }
        rowMenu={(st) => (
          <RowMenu
            label={`Actions for ${st.name}`}
            items={[
              { label: 'Rename or move', icon: 'edit', tip: 'Change the station’s name or location.', onSelect: () => setRenaming(st), disabled: st.status === 'revoked', reason: st.status === 'revoked' ? 'Revoked stations can’t change.' : undefined },
              {
                label: 'New token', icon: 'key', tip: 'Make a new sign-in token for this station and show it in full, with a Copy button. The old token stops working.',
                disabled: st.status === 'revoked', reason: st.status === 'revoked' ? 'Revoked stations can’t get a token.' : undefined, onSelect: () => setRekeying(st),
              },
              {
                label: 'Revoke station', icon: 'ban', danger: true, tip: 'Stop this station encoding for good. Its tags stay valid. You confirm first.',
                disabled: st.status === 'revoked', reason: st.status === 'revoked' ? 'Already revoked.' : undefined, onSelect: () => setRevoking(st),
              },
              {
                label: 'Delete station', icon: 'trash', danger: true, onSelect: () => setDeleting(st),
                tip: 'Removes a station added by mistake. A station that has encoded tags can only be revoked.',
                disabled: (st.tags ?? 0) > 0,
                reason: (st.tags ?? 0) > 0 ? 'It has encoded tags, so it stays in the records. Revoke it instead.' : undefined,
              },
            ]}
          />
        )}
        toolbar={
          <Toolbar
            search={{ value: list.q, onChange: list.setQ, placeholder: 'Station or place', label: 'Search stations' }}
            activeCount={list.activeCount}
            onClearAll={list.clearAll}
            count={list.loading && !list.items.length ? undefined : countLine(list.total, list.allTotal, list.filtered, ['station', 'stations'])}
            filters={
              <Select label="Status" value={list.filters.status || ''} onValueChange={(v) => list.setFilter('status', v)} placeholder="Any"
                options={[{ value: 'active', label: 'Active' }, { value: 'revoked', label: 'Revoked' }]} />
            }
          />
        }
        footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="stations" />}
      />

      <RenameStationDialog station={renaming} onClose={() => setRenaming(null)} onSaved={() => list.reload()} />
      <ConfirmDialog
        open={!!rekeying}
        onClose={() => setRekeying(null)}
        title={`New token for ${rekeying?.name ?? 'station'}?`}
        confirmLabel="Make new token"
        busyLabel="Making token…"
        onConfirm={async () => {
          if (!rekeying) return;
          const res = await api<{ item: Station; token: string }>(`${CONSOLE_API}/stations/${rekeying.id}/new-token`, { method: 'POST', body: {} });
          setFresh({ station: res.item, token: res.token });
          list.reload();
        }}
      >
        The full token is shown next, with a Copy button. The old token stops working at once, and anyone signed in on this station is signed out. On the station, choose “Use a different station token” and paste the new one.
      </ConfirmDialog>
      <TokenDialog fresh={fresh} onClose={() => setFresh(null)} />
      <ConfirmDialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        title={`Revoke ${revoking?.name ?? 'station'}?`}
        confirmLabel="Revoke station"
        busyLabel="Revoking…"
        onConfirm={async () => {
          if (!revoking) return;
          await api(`${CONSOLE_API}/stations/${revoking.id}/revoke`, { method: 'POST', body: {} });
          toast(`${revoking.name} revoked. It can no longer get keys`);
          list.reload();
        }}
      >
        It can no longer ask for keys, and anyone signed in on it is signed out at once. To use this PC again, add it as a new station.
      </ConfirmDialog>
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name ?? 'station'}?`}
        confirmLabel="Delete station"
        busyLabel="Deleting…"
        onConfirm={async () => {
          if (!deleting) return;
          await api(`${CONSOLE_API}/stations/${deleting.id}`, { method: 'DELETE' });
          toast(`${deleting.name} deleted`);
          list.reload();
        }}
      >
        It’s removed from the list and its token stops working at once. Only a station that never encoded a tag or asked for keys can be deleted; otherwise revoke it.
      </ConfirmDialog>
    </>
  );
}

async function copyText(text: string, done: string, toast: (m: string) => void) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast('Select the text and copy it');
  }
}

function TokenDialog({ fresh, onClose }: { fresh: { station: Station; token: string } | null; onClose: () => void }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  useEffect(() => { setCopied(false); }, [fresh]);
  return (
    <Dialog open={!!fresh} onClose={onClose} title={`New token for ${fresh?.station.name ?? 'station'}`}
      description="Shown only now. iinovon keeps just a fingerprint of it, so copy it before you close this.">
      <div className={s.dialogForm}>
        <code className={`${s.token} mono`} aria-label="Station token">{fresh?.token}</code>
        <div className="form-actions">
          <Button icon={copied ? 'check' : 'copy'} onClick={async () => {
            if (!fresh) return;
            try { await navigator.clipboard.writeText(fresh.token); setCopied(true); toast('Token copied'); }
            catch { toast('Select the token and copy it'); }
          }}>{copied ? 'Copied' : 'Copy token'}</Button>
          <Button variant="primary" onClick={onClose}>Done</Button>
        </div>
      </div>
    </Dialog>
  );
}

function RenameStationDialog({ station, onClose, onSaved }: { station: Station | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const root = useRef<HTMLFormElement>(null);
  const [v, setV] = useState({ name: '', location: '' });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const val = useValidation(v, (x: { name: string; location: string }) => ({
    name: !x.name.trim() ? 'Name the station' : undefined,
    location: !x.location.trim() ? 'Say where the station is' : undefined,
  }), { root });

  useEffect(() => {
    if (station) { setV({ name: station.name, location: station.location }); setBanner(null); val.reset(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [station]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!station || !val.submit()) return;
    setBusy(true); setBanner(null);
    try {
      await api(`${CONSOLE_API}/stations/${station.id}`, { method: 'PATCH', body: { name: v.name.trim(), location: v.location.trim() } });
      toast(`Station saved: ${v.name.trim()}`);
      onSaved();
      onClose();
    } catch (err) {
      if (!val.serverError(err)) setBanner(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!station} onClose={busy ? () => {} : onClose} title="Rename station" description="Shown in the key-request log and to operators at sign-in.">
      <form ref={root} className={s.dialogForm} onSubmit={submit} noValidate>
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        <TextInput label="Station name" value={v.name} maxLength={120} autoComplete="off" error={val.errors.name}
          onValueChange={(x) => setV((o) => ({ ...o, name: x }))} data-autofocus />
        <TextInput label="Where it is" tip="Where the PC physically is, so the team can find it. Shown in the station list." value={v.location} maxLength={190} autoComplete="off" error={val.errors.location}
          onValueChange={(x) => setV((o) => ({ ...o, location: x }))} />
        <div className="form-actions">
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" type="submit" loading={busy} loadingText="Saving…">Save station</Button>
        </div>
      </form>
    </Dialog>
  );
}

const RESULT_LABEL: Record<string, string> = { released: 'Issued', refused: 'Refused' };

function KeyRequestsTab() {
  const toast = useToast();
  const list = useList<KeyRequest>(`${CONSOLE_API}/stations/key-requests`, {
    sort: 'at', dir: 'desc', filters: { station_id: '', staff_id: '', result: '', from: '', to: '' },
  });
  const stations = useResource<ListResponse<Station>>(`${CONSOLE_API}/stations?page_size=200&sort=name&dir=asc`);
  const team = useResource<ListResponse<Teammate>>(`${CONSOLE_API}/team?page_size=200&sort=name&dir=asc`);
  const [exporting, setExporting] = useState(false);
  const today = isoDay();

  const columns: Column<KeyRequest>[] = [
    {
      key: 'at', header: 'Time', sortable: true, nowrap: true,
      render: (r) => (isoDay(r.at) === today ? <span className="num">{fmtTime(r.at)}</span> : fmtDateTime(r.at)),
    },
    { key: 'station_name', header: 'Station', render: (r) => r.station_name || '—' },
    { key: 'operator_name', header: 'Operator', render: (r) => r.operator_name || '—' },
    {
      key: 'client', header: 'Client · key batch', help: 'The client whose tag was being encoded, and the key batch its keys came from.',
      render: (r) => (
        <span className={s.who}>
          <span>{r.client_name || '—'}</span>
          {r.key_batch_code ? <span className={`${s.whoSub} mono`}>{r.key_batch_code}</span> : null}
        </span>
      ),
    },
    { key: 'serial', header: 'Serial', className: 'mono nowrap', render: (r) => r.serial || '—' },
    { key: 'uid', header: 'UID', help: 'The chip’s unique ID, read from the tag during encoding.', className: 'mono', render: (r) => r.uid || '—' },
    {
      key: 'result', header: 'Result', help: 'Issued means keys were sent to the station; refused means they weren’t, with the reason.',
      render: (r) => (
        <span className={s.who}>
          <StatusPill status={r.result} tone={r.result === 'released' ? 'green' : 'danger'}>{RESULT_LABEL[r.result] || r.result}</StatusPill>
          {r.reason ? <span className={s.whoSub}>{r.reason}</span> : null}
        </span>
      ),
    },
  ];

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadCsv(`${CONSOLE_API}/stations/key-requests`, list.query, 'key-requests.csv');
      toast(`${fmtNumber(list.total)} key requests exported. The export itself is logged`);
    } catch (e) {
      toast(messageOf(e));
    } finally {
      setExporting(false);
    }
  };

  const f = list.filters;
  return (
    <DataTable
      caption="Key requests"
      columns={columns}
      rows={list.items}
      rowKey={(r) => r.id}
      loading={list.loading}
      error={list.error}
      onRetry={list.retry}
      errorTitle="We couldn’t load key requests."
      filtered={list.filtered}
      onClearFilters={list.clearAll}
      sort={list.sort}
      onSortChange={list.setSort}
      empty={
        <EmptyState title="No key requests yet" icon="key">
          Each time a station encodes a tag it asks for that tag’s keys. Every request shows here.
        </EmptyState>
      }
      toolbar={
        <Toolbar
          search={{ value: list.q, onChange: list.setQ, placeholder: 'Serial or UID', label: 'Search key requests' }}
          activeCount={list.activeCount}
          onClearAll={list.clearAll}
          count={list.loading && !list.items.length ? undefined : countLine(list.total, list.allTotal, list.filtered, ['request', 'requests'])}
          actions={<Button icon="download" data-tip="Downloads the requests matching your filters (up to 50,000). The export is logged." onClick={exportCsv} loading={exporting} loadingText="Exporting…" disabled={!list.total}>Export CSV</Button>}
          filters={
            <>
              <Select label="Station" value={f.station_id || ''} onValueChange={(v) => list.setFilter('station_id', v)} placeholder="Any"
                options={(stations.data?.items ?? []).map((x) => ({ value: String(x.id), label: x.name }))} />
              <Select label="Operator" value={f.staff_id || ''} onValueChange={(v) => list.setFilter('staff_id', v)} placeholder="Any"
                options={(team.data?.items ?? []).map((x) => ({ value: String(x.id), label: x.name }))} />
              <Select label="Result" value={f.result || ''} onValueChange={(v) => list.setFilter('result', v)} placeholder="Any"
                options={[{ value: 'released', label: 'Issued' }, { value: 'refused', label: 'Refused' }]} />
              <DateInput label="Date, from" value={f.from || ''} max={f.to || undefined} onValueChange={(v) => list.setFilter('from', v)} />
              <DateInput label="Date, to" value={f.to || ''} min={f.from || undefined} onValueChange={(v) => list.setFilter('to', v)} />
            </>
          }
        />
      }
      footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="requests" />}
    />
  );
}
