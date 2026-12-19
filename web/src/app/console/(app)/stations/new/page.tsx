'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { messageOf, useValidation } from '@/lib/forms';
import { Banner, Button, ButtonLink, PageHeader, TextInput, useToast } from '@/ui';
import { LeaveGuard } from '../../_components/LeaveGuard';
import { CONSOLE_API, type Station } from '../../_components/types';
import s from '../../_components/console.module.css';

export default function AddStationPage() {
  const router = useRouter();
  const toast = useToast();
  const root = useRef<HTMLFormElement>(null);
  const [v, setV] = useState({ name: '', location: '' });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [result, setResult] = useState<{ station: Station; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const doneHeading = useRef<HTMLHeadingElement>(null);
  const val = useValidation(v, (x: { name: string; location: string }) => ({
    name: !x.name.trim() ? 'Name the station' : undefined,
    location: !x.location.trim() ? 'Say where the station is' : undefined,
  }), { root });

  useEffect(() => { if (result) doneHeading.current?.focus(); }, [result]);

  // The token is shown once: warn before leaving while it is on screen and not yet copied.
  useEffect(() => {
    if (!result || copied) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [result, copied]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!val.submit()) return;
    setBusy(true); setBanner(null);
    try {
      const res = await api<{ item: Station; token: string }>(`${CONSOLE_API}/stations`, {
        method: 'POST', body: { name: v.name.trim(), location: v.location.trim() },
      });
      setResult({ station: res.item, token: res.token });
    } catch (err) {
      if (!val.serverError(err)) setBanner(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.token);
      setCopied(true);
      toast('Token copied');
    } catch {
      toast('Select the token and copy it');
    }
  };

  const done = () => {
    toast('Station added. It shows as Waiting until it first signs in');
    router.push('/console/stations');
  };

  return (
    <div className={s.page}>
      <LeaveGuard dirty={!!result && !copied} title="Leave without copying the token?">
        The token is shown only once. Without it the station can’t sign in, and you’d have to revoke it and add it again.
      </LeaveGuard>
      <PageHeader
        back={{ href: '/console/stations', label: 'Stations' }}
        title="Add station"
        description="A PC that encodes tags. It holds no keys and asks for one tag’s keys at a time."
      />

      {!result ? (
        <form ref={root} className={`card ${s.formWide}`} onSubmit={submit} noValidate>
          {banner ? <Banner tone="danger">{banner}</Banner> : null}
          <div className="form-grid">
            <TextInput label="Station name" tip="A name operators will recognise, like the line or room it sits in." value={v.name} maxLength={120} autoComplete="off" placeholder="Packing line 2" required
              error={val.errors.name} onValueChange={(x) => setV((o) => ({ ...o, name: x }))} />
            <TextInput label="Where it is" tip="Where the PC physically is, so the team can find it. Shown in the station list." value={v.location} maxLength={190} autoComplete="off" placeholder="Factory, Lahore" required
              error={val.errors.location} onValueChange={(x) => setV((o) => ({ ...o, location: x }))} />
          </div>
          <div className="form-actions">
            <Button variant="primary" type="submit" data-tip="Creates the station and shows its sign-in token once." loading={busy} loadingText="Adding…">Add station</Button>
            <ButtonLink href="/console/stations">Cancel</ButtonLink>
          </div>
        </form>
      ) : (
        <section className={`card ${s.formNarrow}`} aria-labelledby="tok-h">
          <h2 id="tok-h" ref={doneHeading} tabIndex={-1}>Station added. Set it up with this token</h2>
          <p className="muted">
            Enter it once on {result.station.name}. It is shown only now. If it is lost, revoke the station and add it again.
          </p>
          <Banner tone="warning" title="Shown once.">Copy it now. iinovon stores only a fingerprint of it, so nobody can show it again.</Banner>
          <code className={`${s.token} mono`} aria-label="Station token">{result.token}</code>
          <div className="form-actions">
            <Button icon={copied ? 'check' : 'copy'} onClick={copy}>{copied ? 'Copied' : 'Copy token'}</Button>
            <Button variant="primary" onClick={done}>Done</Button>
          </div>
        </section>
      )}
    </div>
  );
}
