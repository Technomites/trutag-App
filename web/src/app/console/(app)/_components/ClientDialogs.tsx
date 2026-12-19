'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { messageOf, useValidation } from '@/lib/forms';
import { fmtNumber, plural } from '@/lib/format';
import { Banner, Button, ConfirmDialog, Dialog, Select, TextInput, TypedConfirmDialog, useToast } from '@/ui';
import { CONSOLE_API, type ClientRow, type ClientStatus } from './types';
import { useIndustryOptions } from './useIndustries';
import s from './console.module.css';

export const CODE_RE = /^[A-Za-z]{2,4}$/;
export const clientCodeError = (code: string) => (!code.trim() ? 'Enter a client code' : !CODE_RE.test(code.trim()) ? 'Use 2–4 letters' : undefined);

interface EditValues { name: string; code: string; website: string; industry: string; status: ClientStatus }

/** "Edit name and code" dialog (X_Clients / X_SA_Client). */
export function EditClientDialog({ client, open, onClose, onSaved }: {
  client: ClientRow | null; open: boolean; onClose: () => void; onSaved: (c: ClientRow) => void;
}) {
  const toast = useToast();
  const root = useRef<HTMLFormElement>(null);
  const [v, setV] = useState<EditValues>({ name: '', code: '', website: '', industry: '', status: 'active' });
  const industries = useIndustryOptions();
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const val = useValidation(v, (x: EditValues) => ({
    name: !x.name.trim() ? 'Enter the brand name' : undefined,
    code: clientCodeError(x.code),
  }), { root });

  useEffect(() => {
    if (open && client) {
      setV({ name: client.name, code: client.code, website: client.website || '', industry: client.industry_id ? String(client.industry_id) : '', status: client.status });
      setBanner(null);
      val.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, client]);

  if (!client) return null;
  const locked = client.tags > 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!val.submit()) return;
    const body: Record<string, string | number | null> = {};
    if (v.name.trim() !== client.name) body.name = v.name.trim();
    if (!locked && v.code.trim().toUpperCase() !== client.code) body.code = v.code.trim().toUpperCase();
    if ((v.website.trim() || null) !== (client.website || null)) body.website = v.website.trim() || null;
    if (v.status !== client.status) body.status = v.status;
    const industryId = v.industry ? Number(v.industry) : null;
    if (industryId !== (client.industry_id ?? null)) body.industry_id = industryId;
    if (!Object.keys(body).length) { toast('Nothing changed'); onClose(); return; }
    setBusy(true); setBanner(null);
    try {
      const res = await api<{ item: ClientRow }>(`${CONSOLE_API}/clients/${client.id}`, { method: 'PATCH', body });
      toast('Client saved');
      onSaved(res.item);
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
      title={`Edit ${client.name}`}
      description={locked
        ? `The client code is printed inside ${plural(client.tags, 'tag')} already, so it can’t change. You can rename the brand.`
        : 'No tags use this code yet, so both can change.'}
    >
      <form ref={root} className={s.dialogForm} onSubmit={submit} noValidate>
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        <TextInput label="Brand name" value={v.name} maxLength={120} autoComplete="off" error={val.errors.name}
          onValueChange={(x) => setV((o) => ({ ...o, name: x }))} data-autofocus />
        <TextInput label="Client code" tip="Printed into every tag serial, so it locks as soon as the first tag is encoded." value={v.code} maxLength={4} autoComplete="off" disabled={locked}
          hint={locked ? `Locked: ${fmtNumber(client.tags)} tags carry this code.` : '2–4 letters. Starts every serial, like IIN-000001.'}
          error={val.errors.code} onValueChange={(x) => setV((o) => ({ ...o, code: x.toUpperCase() }))} />
        <TextInput label="Website" optional value={v.website} placeholder="https://" autoComplete="off" inputMode="url" error={val.errors.website}
          onValueChange={(x) => setV((o) => ({ ...o, website: x }))} />
        <Select label="Industry" optional tip="Used to group and filter clients. It doesn’t change what the client sees." value={v.industry} error={val.errors.industry_id} placeholder="No industry"
          hint="Manage this list on the Industries page." options={industries.options}
          onValueChange={(x) => setV((o) => ({ ...o, industry: x }))} />
        <Select label="Status" tip="Pause a client to stop new encoding for them without deleting anything." value={v.status} error={val.errors.status}
          hint="Paused clients keep their data. Stations can’t encode their batches."
          options={[{ value: 'active', label: 'Active' }, { value: 'paused', label: 'Paused' }]}
          onValueChange={(x) => setV((o) => ({ ...o, status: x as ClientStatus }))} />
        <div className="form-actions" style={{ justifyContent: 'flex-end' }}>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" type="submit" loading={busy} loadingText="Saving…">Save client</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Delete client: blocked while it has tags; otherwise typed-name confirm. 409 from the server shows its reason. */
export function DeleteClientDialog({ client, open, onClose, onDeleted }: {
  client: ClientRow | null; open: boolean; onClose: () => void; onDeleted: () => void;
}) {
  const toast = useToast();
  if (!client) return null;
  if (client.tags > 0) {
    return (
      <Dialog
        open={open}
        onClose={onClose}
        title={`${client.name} can’t be deleted`}
        description={`${plural(client.tags, 'tag')} carry this client’s code. Customers who tap them would see an error, so a client with tags stays.`}
        footer={<Button variant="primary" onClick={onClose} data-autofocus>OK</Button>}
      />
    );
  }
  return (
    <TypedConfirmDialog
      open={open}
      onClose={onClose}
      expected={client.name}
      inputLabel="Type the brand name to confirm"
      title={`Delete ${client.name}?`}
      confirmLabel="Delete client"
      busyLabel="Deleting…"
      onConfirm={async () => {
        await api(`${CONSOLE_API}/clients/${client.id}`, { method: 'DELETE', body: { confirm_name: client.name } });
        toast(`${client.name} deleted`);
        onDeleted();
      }}
    >
      Its products, empty batches and key batches go too, and its users lose access to it. No tags exist, so customers notice nothing. This can’t be undone.
    </TypedConfirmDialog>
  );
}

/** Pause or reactivate a client (Actions menu). Pausing keeps all data; reactivating undoes it. */
export function ClientStatusDialog({ client, onClose, onSaved }: {
  client: ClientRow | null; onClose: () => void; onSaved: (c: ClientRow) => void;
}) {
  const toast = useToast();
  const pausing = client?.status === 'active';
  return (
    <ConfirmDialog
      open={!!client}
      onClose={onClose}
      danger={pausing}
      title={client ? `${pausing ? 'Pause' : 'Reactivate'} ${client.name}?` : ''}
      confirmLabel={pausing ? 'Pause client' : 'Reactivate client'}
      busyLabel={pausing ? 'Pausing…' : 'Reactivating…'}
      onConfirm={async () => {
        if (!client) return;
        const res = await api<{ item: ClientRow }>(`${CONSOLE_API}/clients/${client.id}`, { method: 'PATCH', body: { status: pausing ? 'paused' : 'active' } });
        toast(pausing ? `${client.name} paused` : `${client.name} is active again`);
        onSaved(res.item);
      }}
    >
      {pausing
        ? 'Its users can’t sign in to their dashboard and stations can’t encode its batches. Nothing is deleted, and tags already out there still verify. You can reactivate it at any time.'
        : 'Its users can sign in again and stations can encode its batches again.'}
    </ConfirmDialog>
  );
}

/** POST staff-session, then go to the client dashboard (full access, 1 hour, logged). */
export async function openClientDashboard(id: number): Promise<void> {
  const res = await api<{ url: string }>(`${CONSOLE_API}/clients/${id}/staff-session`, { method: 'POST', body: {} });
  const url = res?.url && res.url.startsWith('/') && !res.url.startsWith('//') ? res.url : '/dashboard';
  window.location.assign(url);
}
