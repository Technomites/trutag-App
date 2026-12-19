'use client';
import Link from 'next/link';
import { useMemo } from 'react';
import { fmtDate, fmtDateTime, fmtNumber, fmtTime, plural } from '@/lib/format';
import { useList } from '@/lib/useList';
import {
  ButtonLink, Card, DataTable, EmptyState, ErrorState, KpiCard, PageHeader, Pagination, Select, Skeleton, StatusPill, TextInput, Toolbar, countLine, type Column,
} from '@/ui';
import { Swatch } from '../_components/brand';
import { useResource } from '../_components/useResource';
import { CONSOLE_API, DEFAULT_THEME, type Overview, type OverviewClient } from '../_components/types';
import s from '../_components/console.module.css';

const PAGE = 100;

export default function ConsoleOverviewPage() {
  const { data, loading, error, reload } = useResource<Overview>(`${CONSOLE_API}/overview`);
  // The client health table is its own list so search, filters and sort run on the server.
  const list = useList<OverviewClient>(`${CONSOLE_API}/overview/clients`, {
    pageSize: PAGE, sort: 'name', dir: 'asc', filters: { status: '', open_alerts_min: '' },
  });

  const all = useMemo(() => data?.clients ?? [], [data]);

  const columns: Column<OverviewClient>[] = [
    {
      key: 'name', header: 'Client', sortable: true,
      render: (c) => (
        <span className={s.who}>
          <Link href={`/console/clients/${c.id}`} className={s.whoName}>{c.name}</Link>
          <span className={`${s.whoSub} mono`}>{c.code}</span>
        </span>
      ),
    },
    {
      key: 'theme', header: 'Theme', help: 'Brand colour used on this client’s dashboard and tap pages.', className: s.fitCell,
      render: (c) => {
        const col = (c.theme_color || DEFAULT_THEME).toUpperCase();
        return <span className={s.themeCell}><Swatch color={col} />{col === DEFAULT_THEME ? 'iinovon theme' : col}</span>;
      },
    },
    { key: 'status', header: 'Status', sortable: true, className: s.fitCell, render: (c) => <StatusPill status={c.status} tone={c.status === 'active' ? 'green' : 'warning'} /> },
    { key: 'tags', header: 'Tags', sortable: true, help: 'All tags ever encoded for this client.', align: 'right', className: 'num', render: (c) => fmtNumber(c.tags) },
    {
      key: 'taps_7d', header: 'Taps, 7 days', sortable: true, help: 'Phone taps on this client’s tags in the last 7 days, with not-genuine taps noted.', align: 'right', className: 'num',
      render: (c) => (
        <span className={`${s.who} ${s.whoEnd}`}>
          <span>{fmtNumber(c.taps_7d)}</span>
          {c.not_genuine_7d > 0 ? <span className={`${s.whoSub} danger`}>{fmtNumber(c.not_genuine_7d)} not genuine</span> : null}
        </span>
      ),
    },
    {
      key: 'open_alerts', header: 'Open alerts', sortable: true, help: 'Failed tag checks, such as not genuine or a reused link, that this client hasn’t closed yet.', align: 'right', className: 'num',
      render: (c) => (c.open_alerts > 0 ? <span className="danger">{fmtNumber(c.open_alerts)}</span> : '0'),
    },
    {
      key: 'admin', header: 'Client admin', sortable: true, className: s.fitCell, help: 'The client’s main admin user, who manages their own team.',
      render: (c) => (
        <span className={s.who}>
          <span>{c.admin_name || '—'}</span>
          {c.admin_name && c.admin_status && c.admin_status !== 'active' ? <span className={s.whoSub}><StatusPill status={c.admin_status} /></span> : null}
        </span>
      ),
    },
    {
      // Date over time (like the counts above their notes) so all 8 columns fit the card at 1440px without clipping the last one.
      key: 'last_tap_at', header: 'Last tap', sortable: true, className: s.fitCell, help: 'When anyone last tapped one of this client’s tags (Pakistan time).',
      render: (c) => (c.last_tap_at ? (
        <span className={s.who}>
          <span className="nowrap">{fmtDate(c.last_tap_at)}</span>
          <span className={`${s.whoSub} nowrap`}>{fmtTime(c.last_tap_at, { seconds: false })}</span>
        </span>
      ) : <span className="muted nowrap">No taps yet</span>),
    },
  ];

  const k = data?.kpis;
  const activeClients = all.filter((c) => c.status === 'active').length;
  const kpi = (v: number | undefined) => (loading && !data ? <Skeleton width={56} height={40} /> : fmtNumber(v ?? 0));
  const enc = data?.encoding;
  const stations = enc?.stations ?? [];

  return (
    <div className={s.page}>
      <PageHeader
        title="iinovon console"
        description="Every client on TRUTAG. Onboard new brands, set their theme and run encoding."
        actions={<ButtonLink variant="primary" href="/console/clients/new" icon="plus">Onboard client</ButtonLink>}
      />

      {error && !data ? (
        <div className="card">
          <ErrorState title="We couldn’t load the overview." onRetry={reload}>{error.message}</ErrorState>
        </div>
      ) : (
        <>
          <div className="kpi-grid">
            <KpiCard label="Clients" tip="All brands on TRUTAG, active and paused." sub={data ? `${fmtNumber(activeClients)} active` : 'Brands on TRUTAG'} value={kpi(k?.clients)} />
            <KpiCard label="Tags encoded" tip="Total tags written at encoding stations for all clients, since the start." sub="All clients" value={kpi(k?.tags)} />
            <KpiCard label="Taps" tip="Every time a phone tapped any tag, across all clients, since the start." sub="All time, all clients" value={kpi(k?.taps)} />
            <KpiCard label="Open alerts" tip="Failed tag checks, such as not genuine or a reused link, that clients haven’t closed yet." sub="Across clients" value={kpi(k?.open_alerts)} tone={k && k.open_alerts > 0 ? 'danger' : 'default'} />
          </div>

          <section className={s.section} aria-labelledby="ov-clients">
            <div className={s.sectionHead}>
              <h2 id="ov-clients">Clients</h2>
              <Link href="/console/clients">All clients</Link>
            </div>
            <DataTable
              caption="Client health"
              columns={columns}
              rows={list.items}
              rowKey={(c) => c.id}
              rowHref={(c) => `/console/clients/${c.id}`}
              loading={list.loading}
              error={list.error}
              onRetry={list.retry}
              errorTitle="We couldn’t load clients."
              filtered={list.filtered}
              onClearFilters={list.clearAll}
              sort={list.sort}
              onSortChange={list.setSort}
              maxHeight="none"
              skeletonRows={3}
              empty={
                <EmptyState title="No clients yet" action={<ButtonLink href="/console/clients/new">Onboard client</ButtonLink>}>
                  Onboard the first brand to start encoding tags for it.
                </EmptyState>
              }
              toolbar={
                <Toolbar
                  search={{ value: list.q, onChange: list.setQ, placeholder: 'Client, code or admin', label: 'Search clients' }}
                  activeCount={list.activeCount}
                  onClearAll={list.clearAll}
                  count={list.loading && !list.items.length ? undefined : countLine(list.total, list.allTotal, list.filtered, ['client', 'clients'])}
                  filters={
                    <>
                      <Select label="Status" value={list.filters.status || ''} onValueChange={(v) => list.setFilter('status', v)} placeholder="Any"
                        options={[{ value: 'active', label: 'Active' }, { value: 'paused', label: 'Paused' }]} />
                      <TextInput label="Open alerts, at least" type="number" min={0} inputMode="numeric" placeholder="0"
                        value={list.filters.open_alerts_min || ''} onValueChange={(x) => list.setFilter('open_alerts_min', x.replace(/\D/g, ''))} />
                    </>
                  }
                />
              }
              footer={list.total > PAGE ? <Pagination page={list.page} pageSize={PAGE} total={list.total} onPageChange={list.setPage} noun="clients" /> : undefined}
            />
          </section>

          <Card title="Encoding" help="Tag encoding activity at stations. Today means since midnight, Pakistan time." action={<Link href="/console/stations">Stations</Link>}>
            {!enc ? (
              <div className={s.dl} aria-busy="true">
                {[0, 1, 2, 3].map((i) => <div key={i}><Skeleton width="60%" /></div>)}
              </div>
            ) : (
              <dl className={s.dl}>
                <div>
                  <dt>Stations</dt>
                  <dd>
                    {fmtNumber(enc.stations_active)}
                    {stations.length ? ` · ${stations.slice(0, 3).map((x) => x.name).join(', ')}${stations.length > 3 ? '…' : ''}` : ''}
                  </dd>
                </div>
                <div>
                  <dt>Encoded today</dt>
                  <dd>{plural(enc.tags_today, 'tag')} <span className="muted">· {plural(enc.tags_7d, 'tag')} in 7 days</span></dd>
                </div>
                <div>
                  <dt>Last encoded</dt>
                  <dd>{enc.last_encoded ? `${enc.last_encoded.serial} · ${fmtDateTime(enc.last_encoded.at)}` : 'Nothing yet'}</dd>
                </div>
                <div>
                  <dt>Set aside, 7 days</dt>
                  <dd className={enc.set_aside_7d > 0 ? 'warning' : undefined}>{plural(enc.set_aside_7d, 'tag')}</dd>
                </div>
              </dl>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
