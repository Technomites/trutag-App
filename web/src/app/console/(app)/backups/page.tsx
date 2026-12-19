'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, canPickSaveLocation, downloadFile, isApiError, pickSaveFile, saveErrorMessage, stampedName, type ListResponse, type SaveFileType } from '@/lib/api';
import { focusFirstInvalid, messageOf } from '@/lib/forms';
import { fmtDateTime, fmtNumber } from '@/lib/format';
import { useList } from '@/lib/useList';
import {
  Banner, Button, Checkbox, ConfirmDialog, DataTable, EmptyState, PageHeader, Pagination, RowMenu, Select, StatusPill, TextInput,
  Toolbar, TypedConfirmDialog, countLine, useToast, type Column,
} from '@/ui';
import { CONSOLE_API, type BackupKind, type BackupRow, type BackupSchedule } from '../_components/types';
import s from '../_components/console.module.css';

const KIND_LABEL: Record<BackupKind, string> = {
  manual: 'Manual', scheduled: 'Scheduled', pre_restore: 'Safety copy', uploaded: 'Uploaded', client_export: 'Client download',
};
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const fmtBytes = (n: number | null | undefined) => {
  if (!n) return '—';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v < 10 && i ? v.toFixed(1) : Math.round(v)} ${u[i]}`;
};

type ListWithSchedule = ListResponse<BackupRow> & { schedule: BackupSchedule };

const BACKUP_FILE: SaveFileType = { description: 'TRUTAG backup (.json.gz)', accept: { 'application/gzip': ['.json.gz'] } };
/** Suggested name in the Save dialog: trutag-backup-YYYYMMDD-HHMM.json.gz (this computer's time). */
const suggestedName = () => stampedName('trutag-backup', '.json.gz');
const saveProblem = (e: unknown) => saveErrorMessage(e) + (isApiError(e) ? '' : ' Or use Download in the table.');

export default function BackupsPage() {
  const toast = useToast();
  const list = useList<BackupRow>(`${CONSOLE_API}/backups`, { sort: 'created_at', dir: 'desc', filters: { kind: '' } });
  const [schedule, setSchedule] = useState<BackupSchedule | null>(null);
  const [taking, setTaking] = useState(false);
  const [takingStep, setTakingStep] = useState('Backing up…');
  // Chrome and Edge can ask where to save; other browsers save to their downloads folder. Read after mount (no SSR mismatch).
  const [canPick, setCanPick] = useState(true);
  useEffect(() => setCanPick(canPickSaveLocation()), []);
  const [uploading, setUploading] = useState(false);
  const [restoring, setRestoring] = useState<BackupRow | null>(null);
  const [deleting, setDeleting] = useState<BackupRow | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // The schedule comes with the list response; one small request loads it.
  const [scheduleErr, setScheduleErr] = useState<string | null>(null);
  const [scheduleTick, setScheduleTick] = useState(0);
  useEffect(() => {
    setScheduleErr(null);
    api<ListWithSchedule>(`${CONSOLE_API}/backups?page_size=1`).then((r) => setSchedule(r.schedule)).catch((e) => setScheduleErr(messageOf(e)));
  }, [scheduleTick]);

  // Asks where to save first (Chrome, Edge), then takes the backup on the server and writes it there.
  // The server keeps its copy too, so the history and Restore keep working.
  const takeNow = async () => {
    if (taking) return;
    const target = await pickSaveFile(suggestedName(), BACKUP_FILE); // first, while the click still counts
    if (target === 'cancelled') return;
    setTaking(true);
    setTakingStep('Backing up…');
    let item: BackupRow | null = null;
    try {
      item = (await api<{ item: BackupRow }>(`${CONSOLE_API}/backups`, { method: 'POST', body: {} })).item;
      list.reload();
      setTakingStep('Saving…');
      const path = `${CONSOLE_API}/backups/${item.id}/download`;
      const summary = `${fmtNumber(item.row_count ?? 0)} rows, ${fmtBytes(item.size_bytes)}`;
      const warn = item.error ? ` ${item.error}` : '';
      if (target === 'unsupported') {
        await downloadFile(path, {}, item.file_name || suggestedName());
        toast(`Backup taken (${summary}). Your browser saved it to its downloads folder.${warn}`, { duration: 6000 });
      } else {
        await downloadFile(path, {}, item.file_name || suggestedName(), target);
        toast(`Backup saved to ${target.name} (${summary}).${warn}`, { duration: warn ? 6000 : undefined });
      }
    } catch (e) {
      toast(item ? `The backup is kept on the server, but it wasn’t saved to your computer. ${saveProblem(e)}` : messageOf(e), { duration: 6000 });
    } finally { setTaking(false); }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const r = await api<{ item: BackupRow }>(`${CONSOLE_API}/backups/upload`, { method: 'POST', body: file, query: { name: file.name } });
      toast(`${file.name} uploaded. Choose Restore on it to bring its data back`);
      list.reload();
      setRestoring(r.item);
    } catch (e) { toast(messageOf(e)); } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const download = async (b: BackupRow) => {
    const name = b.file_name || 'backup.json.gz';
    const target = await pickSaveFile(name, BACKUP_FILE); // first, while the click still counts
    if (target === 'cancelled') return;
    try {
      await downloadFile(`${CONSOLE_API}/backups/${b.id}/download`, {}, name, target === 'unsupported' ? undefined : target);
      if (target !== 'unsupported') toast(`Backup saved to ${target.name}`);
    } catch (e) { toast(saveProblem(e)); }
  };

  const columns: Column<BackupRow>[] = [
    { key: 'created_at', header: 'When', sortable: true, nowrap: true, render: (b) => fmtDateTime(b.created_at) },
    {
      key: 'kind', header: 'Type', help: 'Safety copies are taken automatically before a restore. Client downloads are a log only, with no file here.',
      render: (b) => (
        <span className={s.who}>
          <span>{KIND_LABEL[b.kind]}{b.kind === 'client_export' && b.client_name ? ` · ${b.client_name}` : ''}</span>
          {b.note ? <span className={s.whoSub}>{b.note}</span> : null}
          {b.restored_at ? <span className={s.whoSub}>Restored {fmtDateTime(b.restored_at)}</span> : null}
        </span>
      ),
    },
    { key: 'by', header: 'By', render: (b) => b.created_by_user_name || b.created_by_name || (b.kind === 'scheduled' ? 'Schedule' : '—') },
    { key: 'row_count', header: 'Rows', help: 'How many database records the backup contains.', align: 'right', className: 'num', render: (b) => (b.row_count == null ? '—' : fmtNumber(b.row_count)) },
    { key: 'size_bytes', header: 'Size', help: 'Size of the compressed backup file on the server.', sortable: true, align: 'right', className: 'num', render: (b) => fmtBytes(b.size_bytes) },
    {
      key: 'status', header: 'Status',
      render: (b) => (b.status === 'done' ? (b.error
        ? <span className={s.who}><StatusPill status="done" tone="green">Done</StatusPill><span className={s.whoSub} data-tip="The backup is safe on the server. Only the extra copy to the folder in Automatic backups failed.">{b.error}</span></span>
        : <StatusPill status="done" tone="green">Done</StatusPill>)
        : b.status === 'failed' ? <span className={s.who}><StatusPill status="failed" tone="danger">Failed</StatusPill>{b.error ? <span className={s.whoSub}>{b.error}</span> : null}</span>
          : <StatusPill status="running" tone="neutral">Running</StatusPill>),
    },
  ];

  return (
    <div className={s.page}>
      <PageHeader
        title="Backups"
        description="Copies of the whole database. Take one now, download it, restore it, or let the schedule take them for you."
        actions={
          <>
            <input ref={fileRef} type="file" accept=".gz,application/gzip" hidden onChange={(e) => void upload(e.target.files?.[0])} />
            <Button icon="upload" data-tip="Upload a .json.gz backup file from your computer. Nothing changes until you restore it." onClick={() => fileRef.current?.click()} loading={uploading} loadingText="Uploading…">Import backup</Button>
            <Button variant="primary" icon="download" data-tip={canPick
              ? 'Asks where to save the file first, then takes a full copy of the database. The server keeps a copy too, for Restore.'
              : 'Takes a full copy of the database. Your browser saves it to its downloads folder (Chrome and Edge ask where). The server keeps a copy too.'}
              onClick={() => void takeNow()} loading={taking} loadingText={takingStep}>Back up now</Button>
          </>
        }
      />
      <Banner tone="warning" title="Keep backup files safe.">
        A full backup holds every client’s data, including password hashes and encrypted tag keys. Restoring one only works with the same
        KMS_MASTER_KEY and SECRETS_KEY in the server’s .env file.
      </Banner>

      <ScheduleCard schedule={schedule} loadError={scheduleErr} onRetry={() => setScheduleTick((t) => t + 1)} onSaved={setSchedule} />

      <DataTable
        caption="Backup history"
        columns={columns}
        rows={list.items}
        rowKey={(b) => b.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.retry}
        errorTitle="We couldn’t load the backups."
        filtered={list.filtered}
        onClearFilters={list.clearAll}
        sort={list.sort}
        onSortChange={list.setSort}
        empty={
          <EmptyState title="No backups yet" action={<Button variant="primary" onClick={() => void takeNow()} loading={taking} loadingText={takingStep}>Back up now</Button>}>
            Take your first backup, or turn on the schedule above.
          </EmptyState>
        }
        rowMenu={(b) => (b.kind === 'client_export' ? null : (
          <RowMenu
            label={`Actions for backup ${b.id}`}
            items={[
              { label: 'Download', icon: 'download', tip: 'Save this backup file to your computer. Chrome and Edge ask where to save it.', disabled: !b.has_file, reason: !b.has_file ? (b.status === 'failed' ? 'This backup failed, so there is no file.' : 'Still running. Wait for it to finish.') : undefined, onSelect: () => void download(b) },
              { label: 'Restore this backup', icon: 'restore', danger: true, tip: 'Replace the whole database with this backup. A safety copy is taken first.', disabled: !b.has_file, reason: !b.has_file ? (b.status === 'failed' ? 'This backup failed, so there is no file.' : 'Still running. Wait for it to finish.') : undefined, onSelect: () => setRestoring(b) },
              { label: 'Delete backup', icon: 'trash', danger: true, tip: 'Remove this backup and its file. You confirm first.', onSelect: () => setDeleting(b) },
            ]}
          />
        ))}
        toolbar={
          <Toolbar
            activeCount={list.activeCount}
            onClearAll={list.clearAll}
            count={list.loading && !list.items.length ? undefined : countLine(list.total, list.allTotal, list.filtered, ['entry', 'entries'])}
            filters={
              <Select label="Type" value={list.filters.kind || ''} onValueChange={(v) => list.setFilter('kind', v)} placeholder="Any"
                options={(Object.keys(KIND_LABEL) as BackupKind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
            }
          />
        }
        footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="entries" />}
      />

      <TypedConfirmDialog
        open={!!restoring}
        onClose={() => setRestoring(null)}
        expected="RESTORE"
        inputLabel="Type RESTORE to confirm"
        title="Restore this backup?"
        confirmLabel="Restore database"
        busyLabel="Restoring…"
        onConfirm={async () => {
          if (!restoring) return;
          await api(`${CONSOLE_API}/backups/${restoring.id}/restore`, { method: 'POST', body: { confirm: 'RESTORE' } });
          window.location.assign('/super-admin');
        }}
      >
        All clients, products, tags, users and settings go back to how they were on {restoring ? fmtDateTime(restoring.created_at) : ''}.
        A safety copy of today’s data is taken first, so you can undo this. The audit trails keep their full history. Everyone, you included, is signed out.
      </TypedConfirmDialog>

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete this backup?"
        confirmLabel="Delete backup"
        busyLabel="Deleting…"
        onConfirm={async () => {
          if (!deleting) return;
          await api(`${CONSOLE_API}/backups/${deleting.id}`, { method: 'DELETE' });
          toast('Backup deleted');
          list.reload();
        }}
      >
        The file is removed from the server and can’t be restored any more. Download it first if you want to keep a copy.
      </ConfirmDialog>
    </div>
  );
}

function ScheduleCard({ schedule, loadError, onRetry, onSaved }: {
  schedule: BackupSchedule | null; loadError: string | null; onRetry: () => void; onSaved: (s: BackupSchedule) => void;
}) {
  const toast = useToast();
  const [v, setV] = useState({ enabled: false, frequency: 'daily', weekday: '1', time_pk: '02:00', keep_last: '14', copy_dir: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copyDirErr, setCopyDirErr] = useState<string | null>(null);

  useEffect(() => {
    if (schedule) setV({ enabled: schedule.enabled, frequency: schedule.frequency, weekday: String(schedule.weekday), time_pk: schedule.time_pk, keep_last: String(schedule.keep_last), copy_dir: schedule.copy_dir ?? '' });
  }, [schedule]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!schedule) return;
    setBusy(true); setErr(null); setCopyDirErr(null);
    try {
      const r = await api<{ schedule: BackupSchedule }>(`${CONSOLE_API}/backups/schedule`, {
        method: 'PUT', body: { ...v, weekday: Number(v.weekday), keep_last: Number(v.keep_last) },
      });
      onSaved(r.schedule);
      toast(r.schedule.enabled ? `Schedule saved. Next backup ${fmtDateTime(r.schedule.next_run_at)}` : r.schedule.copy_dir ? 'Saved. Automatic backups are off' : 'Automatic backups are off');
    } catch (e2) {
      if (isApiError(e2) && e2.field === 'copy_dir') {
        setCopyDirErr(e2.message);
        focusFirstInvalid();
      } else setErr(messageOf(e2));
    } finally { setBusy(false); }
  };

  return (
    <form className="card stack" onSubmit={save} noValidate aria-labelledby="sch-h">
      <div className={s.sectionHead}>
        <h2 id="sch-h">Automatic backups</h2>
        {schedule?.enabled && schedule.next_run_at ? <span className="caption muted">Next: {fmtDateTime(schedule.next_run_at)}</span> : null}
      </div>
      {loadError ? (
        <Banner tone="danger" title="We couldn’t load the schedule.">
          {loadError} <button type="button" className="link-button" onClick={onRetry}>Try again</button>
        </Banner>
      ) : null}
      {err ? <Banner tone="danger">{err}</Banner> : null}
      <Checkbox switch label="Take backups on a schedule" data-tip="When on, the server takes a full backup automatically at the time below." checked={v.enabled} onCheckedChange={(x) => setV((o) => ({ ...o, enabled: x }))}
        description={schedule?.last_run_at ? `Last scheduled backup ${fmtDateTime(schedule.last_run_at)}.` : 'Runs inside the API server, so it has to be running at that time.'} />
      <div className={`form-grid ${s.scheduleGrid}`}>
        <Select label="How often" value={v.frequency} disabled={!v.enabled} onValueChange={(x) => setV((o) => ({ ...o, frequency: x }))}
          options={[{ value: 'daily', label: 'Every day' }, { value: 'weekly', label: 'Every week' }]} />
        {v.frequency === 'weekly' ? (
          <Select label="Day" value={v.weekday} disabled={!v.enabled} onValueChange={(x) => setV((o) => ({ ...o, weekday: x }))}
            options={DAYS.map((d, i) => ({ value: String(i), label: d }))} />
        ) : null}
        <TextInput label="Time (Pakistan)" tip="When the backup runs, in Pakistan time. Pick a quiet hour, like 02:00." type="time" value={v.time_pk} disabled={!v.enabled} onValueChange={(x) => setV((o) => ({ ...o, time_pk: x }))} />
        <TextInput label="Keep the last" tip="How many scheduled backups to keep (1–365). Manual and uploaded backups aren’t deleted." type="number" min={1} max={365} inputMode="numeric" value={v.keep_last} disabled={!v.enabled}
          hint="Older scheduled backups are deleted." onValueChange={(x) => setV((o) => ({ ...o, keep_last: x.replace(/\D/g, '') }))} />
      </div>
      <TextInput label="Also save a copy to this folder" optional spellCheck={false} autoComplete="off"
        tip="Every new backup, manual or scheduled, is also copied here. TRUTAG never deletes files in this folder."
        hint="A folder on the computer running the TRUTAG server, like D:\Backups\TRUTAG. Leave empty to keep backups on the server only."
        value={v.copy_dir} error={copyDirErr} onValueChange={(x) => { setV((o) => ({ ...o, copy_dir: x })); setCopyDirErr(null); }} />
      <div className="form-actions">
        <Button variant="primary" type="submit" loading={busy} loadingText="Saving…" disabled={!schedule}
          data-tip={!schedule ? 'Available once the current schedule has loaded.' : undefined}>Save schedule</Button>
      </div>
    </form>
  );
}
