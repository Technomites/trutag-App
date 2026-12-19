'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, isApiError, type ApiError } from '@/lib/api';
import { messageOf, useValidation } from '@/lib/forms';
import { PASSWORD_MESSAGES, passwordOk, passwordProblem } from '@/lib/password';
import { Banner, Button, ButtonLink, EmptyState, Logo, PasswordInput, Skeleton } from '@/ui';
import s from '../../(app)/_components/console.module.css';

const GONE = 'This link has expired or was already used. Ask another Super Admin to send a new one.';

interface Values { new_password: string; confirm: string }

/** Staff password reset / first-time setup link: /console/reset/<token> (works once, for 30 minutes). */
export default function ConsoleResetPage() {
  const params = useParams<{ token: string }>();
  const token = String(params?.token || '');
  const root = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'gone' | 'error' | 'done'>('loading');
  const [who, setWho] = useState<{ name: string; email: string } | null>(null);
  const [loadErr, setLoadErr] = useState<ApiError | null>(null);
  const [v, setV] = useState<Values>({ new_password: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const val = useValidation(v, (x: Values) => ({
    new_password: !passwordOk(x.new_password) ? passwordProblem(x.new_password) : undefined,
    confirm: !x.confirm ? 'Type the new password again' : x.confirm !== x.new_password ? PASSWORD_MESSAGES.mismatch : undefined,
  }), { root });

  useEffect(() => {
    let alive = true;
    setState('loading');
    api<{ ok: boolean; name: string; email: string }>(`/console/api/reset/${encodeURIComponent(token)}`, { redirectOn401: false })
      .then((r) => { if (alive) { setWho({ name: r.name, email: r.email }); setState('ready'); } })
      .catch((e) => {
        if (!alive) return;
        if (isApiError(e) && (e.status === 410 || e.status === 404)) setState('gone');
        else { setLoadErr(e as ApiError); setState('error'); }
      });
    return () => { alive = false; };
  }, [token, tick]);

  useEffect(() => { if (state === 'done' || state === 'gone') heading.current?.focus(); }, [state]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!val.submit()) return;
    setBusy(true); setBanner(null);
    try {
      await api('/console/api/reset', { method: 'POST', body: { token, new_password: v.new_password }, redirectOn401: false });
      setState('done');
    } catch (err) {
      if (isApiError(err) && err.status === 410) { setState('gone'); return; }
      if (!val.serverError(err)) setBanner(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={s.solo}>
      <div className={`card ${s.soloCard}`}>
        <Logo width={120} label="iinovon TRUTAG" />
        <p className="overline green">iinovon console</p>

        {state === 'loading' ? (
          <div className="stack" aria-busy="true">
            <h1>Set your password</h1>
            <Skeleton height={40} />
            <Skeleton height={40} />
          </div>
        ) : null}

        {state === 'error' ? (
          <div role="alert" className="stack">
            <h1>Set your password</h1>
            <Banner tone="danger">{loadErr?.message || 'We couldn’t check this link.'}</Banner>
            <div className="form-actions"><Button icon="refresh" onClick={() => setTick((t) => t + 1)}>Retry</Button></div>
          </div>
        ) : null}

        {state === 'gone' ? (
          <div className="stack">
            <h1 ref={heading} tabIndex={-1}>This link no longer works</h1>
            <EmptyState title="Link expired or used" icon="alert" tone="warning" as="h2"
              action={<ButtonLink href="/super-admin">Go to sign in</ButtonLink>}>
              {GONE}
            </EmptyState>
          </div>
        ) : null}

        {state === 'done' ? (
          <div className="stack">
            <h1 ref={heading} tabIndex={-1}>Password set</h1>
            <Banner tone="success">Sign in with your email and new password.</Banner>
            <ButtonLink variant="primary" href="/super-admin" block>Go to sign in</ButtonLink>
          </div>
        ) : null}

        {state === 'ready' ? (
          <form ref={root} className="stack" onSubmit={submit} noValidate>
            <h1>Set your password</h1>
            <p className="muted">
              {who ? <>For <strong>{who.name}</strong> ({who.email}). </> : null}
              This link works once, for 30 minutes.
            </p>
            {/* Username field for password managers. */}
            <input type="email" name="username" autoComplete="username" value={who?.email ?? ''} readOnly hidden />
            {banner ? <Banner tone="danger">{banner}</Banner> : null}
            <PasswordInput label="New password" value={v.new_password} showRules autoComplete="new-password" required hint="Can’t be one you’ve used recently on this account."
              error={val.errors.new_password} onValueChange={(x) => setV((o) => ({ ...o, new_password: x }))} />
            <PasswordInput label="Confirm new password" value={v.confirm} autoComplete="new-password" required
              error={val.errors.confirm} onValueChange={(x) => setV((o) => ({ ...o, confirm: x }))} />
            <Button variant="primary" type="submit" size="lg" block loading={busy} loadingText="Saving…">Set password</Button>
            <p className="caption muted">
              Other devices signed in to this account are signed out. <Link href="/super-admin">Back to sign in</Link>
            </p>
          </form>
        ) : null}
      </div>
    </main>
  );
}
