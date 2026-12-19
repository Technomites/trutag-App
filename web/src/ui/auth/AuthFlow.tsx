'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, isApiError, safeNext, saveBlob, type ApiError } from '@/lib/api';
import { isEmail, MSG, focusFirstInvalid, messageOf } from '@/lib/forms';
import { fmtTime } from '@/lib/format';
import { PASSWORD_MESSAGES, passwordOk, passwordProblem } from '@/lib/password';
import type { AuthNext, AuthResponse } from '@/lib/types';
import { Button, ButtonLink, Spinner } from '../Button';
import { Banner } from '../Feedback';
import { Checkbox, CodeInput, PasswordInput, TextInput } from '../Field';
import { Logo } from '../Logo';
import { ThemeToggle } from '../Nav';
import { useToast } from '../Toast';
import s from './auth.module.css';

/* ------------------------------------------------------------- Layout */

const WAVES = Array.from({ length: 10 }, (_, i) => {
  const r = 60 + i * 40;
  return { d: `M${450 - r} 600 A${r} ${r} 0 0 1 ${450 + r} 600`, o: (0.25 - i * 0.022).toFixed(2), delay: `${(i * 0.08).toFixed(2)}s` };
});

/** Split sign-in layout: brand hero left (hidden ≤900), form panel right with theme toggle and footer. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className={s.split}>
      <section className={s.hero} aria-label="TRUTAG">
        <Logo width={86} />
        <div className={s.heroBody}>
          <p className={s.eyebrow}>TRUTAG · Signal</p>
          <p className={s.headline}>Tap the tag.<br />Know it&apos;s <em>real.</em></p>
          <p className={s.heroText}>Results only ever come from <strong>verify.iinovontrutag.com</strong>. If a tag opens any other address, the tag is fake.</p>
        </div>
        <svg className={s.waves} viewBox="0 0 900 600" aria-hidden="true" focusable="false">
          {WAVES.map((w, i) => <path key={i} className={s.wave} d={w.d} style={{ opacity: w.o, animationDelay: w.delay }} />)}
        </svg>
      </section>
      <div className={s.panel}>
        <div className={s.panelTop}>
          <span className={s.panelLogo}><Logo width={86} /></span>
          <span />
          <ThemeToggle />
        </div>
        <main id="main" className={s.formWrap}>{children}</main>
        <footer className={s.foot}>
          <nav aria-label="Legal">
            <a href="https://www.iinovontrutag.com/contact">Contact</a>
            <a href="https://www.iinovontrutag.com/privacy">Privacy</a>
          </nav>
          <span>© 2026 iinovon</span>
        </footer>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ AuthFlow */

export interface AuthFlowProps {
  realm: 'console' | 'client';
  apiBase: '/console/api' | '/api';
  /** Sign-in heading ("Sign in" / "iinovon console"). */
  title: string;
  /** Line under the heading. */
  subtitle?: ReactNode;
  /** Where to go after `done` when there's no ?next. */
  homePath: string;
  /** Client: "/forgot" (shows "Forgot password?" by the password label and on the locked screen). */
  forgotHref?: string;
  /** Console: note under the form instead of a link. */
  forgotNote?: ReactNode;
  /** Note under the Continue button ("New here? Your admin sends you an invitation email."). */
  footerNote?: ReactNode;
  /** `?next=` value (validated: must stay inside the realm). */
  next?: string | null;
  /** `?expired=1`: show the session-expired banner. */
  expired?: boolean;
  /** Invitation path: starts at two-factor setup, steps shown as "Step 2 of 3", "Step 3 of 3". */
  invitation?: boolean;
}

type Step = 'checking' | 'sign_in' | 'locked' | 'code' | 'setup_2fa' | 'recovery_codes' | 'change_password' | 'operator_done' | 'redirecting';

interface Session { signed_in: boolean; restricted?: string | null; pending_step?: string | null; expired?: boolean }
interface Setup { secret: string; otpauth_url: string; qr_data_url: string }

const TIMED_OUT = 'Your sign-in timed out. Start again.';

/** One sign-in flow for both realms, driven by the CONTRACT `next` state machine. */
export function AuthFlow(props: AuthFlowProps) {
  const { realm, apiBase, title, subtitle, homePath, forgotHref, forgotNote, footerNote, next, expired, invitation } = props;
  const toast = useToast();
  const headRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const [step, setStep] = useState<Step>('checking');
  const [notice, setNotice] = useState<{ tone: 'info' | 'danger' | 'warning'; title?: string; text: string } | null>(
    expired ? { tone: 'info', title: 'You were signed out.', text: 'For security, sessions end after a set time. Sign in again to carry on.' } : null,
  );
  const [busy, setBusy] = useState(false);

  // Sign-in
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signErr, setSignErr] = useState<{ email?: string; password?: string }>({});
  const [signTried, setSignTried] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const [nextPath, setNextPath] = useState<string | null>(null);

  // Code
  const [code, setCode] = useState('');
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const [useRecovery, setUseRecovery] = useState(false);
  const [recovery, setRecovery] = useState('');

  // Setup
  const [setup, setSetup] = useState<Setup | null>(null);
  const [setupErr, setSetupErr] = useState<ApiError | null>(null);

  // Recovery codes
  const [codes, setCodes] = useState<string[]>([]);
  const [stored, setStored] = useState(false);
  const [storedErr, setStoredErr] = useState<string | null>(null);

  // Change password
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [pwTried, setPwTried] = useState(false);
  const [pwServerErr, setPwServerErr] = useState<string | null>(null);

  const prefix = realm === 'console' ? '/console' : '/dashboard';
  const goHome = useCallback((serverNext?: string | null) => {
    setStep('redirecting');
    window.location.assign(safeNext(serverNext || next || nextPath, homePath, prefix));
  }, [next, nextPath, homePath, prefix]);

  const restart = useCallback((n: typeof notice = null) => {
    setNotice(n);
    setCode(''); setCodeErr(null); setRecovery(''); setUseRecovery(false);
    setPassword(''); setSignErr({}); setSignTried(false);
    setStep('sign_in');
  }, []);

  /** Handles any `{ next }` response. */
  const handle = useCallback((r: AuthResponse) => {
    if (r.next_path) setNextPath(r.next_path);
    const n: AuthNext = r.next;
    setNotice(null);
    if (n === 'done') return goHome(r.next_path);
    if (n === 'recovery_codes') { setCodes(r.recovery_codes || []); setStored(false); setStoredErr(null); }
    if (n === 'code') { setCode(''); setCodeErr(null); setUseRecovery(false); }
    if (n === 'change_password') { setPw1(''); setPw2(''); setPwTried(false); setPwServerErr(null); }
    setStep(n);
  }, [goHome]);

  /** Common error handling for steps after the password. Returns true when handled. */
  const commonError = useCallback((e: unknown): boolean => {
    if (isApiError(e) && e.status === 401) { restart({ tone: 'warning', text: e.message || TIMED_OUT }); return true; }
    if (isApiError(e) && (e.status === 429 || e.status === 403)) { setNotice({ tone: 'danger', text: e.message }); return true; }
    return false;
  }, [restart]);

  // Initial session check.
  useEffect(() => {
    let alive = true;
    api<Session>(`${apiBase}/auth/session`, { redirectOn401: false })
      .then((ses) => {
        if (!alive) return;
        if (ses.signed_in && !ses.restricted) return goHome();
        if (ses.restricted === 'change_password') return setStep('change_password');
        if (ses.pending_step === 'code') return setStep('code');
        if (ses.pending_step === 'setup_2fa') return setStep('setup_2fa');
        setStep('sign_in');
      })
      .catch(() => { if (alive) setStep('sign_in'); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase]);

  // Load the QR when the setup step opens.
  useEffect(() => {
    if (step !== 'setup_2fa') return;
    setSetup(null); setSetupErr(null); setCode(''); setCodeErr(null);
    api<Setup>(`${apiBase}/auth/2fa-setup`, { redirectOn401: false })
      .then(setSetup)
      .catch((e) => { if (!commonError(e)) setSetupErr(e as ApiError); });
  }, [step, apiBase, commonError]);

  // Move focus to the heading on each new step (not on first load).
  useEffect(() => {
    if (step === 'checking' || step === 'redirecting') return;
    if (firstRender.current) { firstRender.current = false; return; }
    headRef.current?.focus();
  }, [step]);

  /* ---------- sign in ---------- */
  const validateSignIn = (em = email, pw = password) => {
    const e: { email?: string; password?: string } = {};
    if (!em.trim()) e.email = MSG.enterEmail; else if (!isEmail(em)) e.email = MSG.validEmail;
    if (!pw) e.password = MSG.enterPassword;
    return e;
  };
  const onSignIn = async (ev: FormEvent) => {
    ev.preventDefault();
    setSignTried(true);
    const e = validateSignIn();
    setSignErr(e);
    if (e.email || e.password) { focusFirstInvalid(ev.currentTarget as HTMLElement); return; }
    setBusy(true); setNotice(null);
    try {
      const r = await api<AuthResponse>(`${apiBase}/auth/sign-in`, { method: 'POST', body: { email: email.trim(), password, next: next || undefined }, redirectOn401: false });
      setPassword('');
      handle(r);
    } catch (err) {
      if (isApiError(err) && err.code === 'locked') {
        setLockedUntil(typeof err.extra.locked_until === 'string' ? err.extra.locked_until : null);
        setPassword('');
        setStep('locked');
      } else if (isApiError(err) && err.code === 'invalid_credentials') {
        const left = typeof err.extra.tries_left === 'number' ? err.extra.tries_left : null;
        setNotice({
          tone: 'danger',
          title: 'Email or password is wrong.',
          text: left !== null ? `${left} ${left === 1 ? 'try' : 'tries'} left before sign-in pauses for 15 minutes.` : 'Check both and try again.',
        });
        setPassword('');
        setTimeout(() => document.querySelector<HTMLInputElement>('input[name="password"]')?.focus(), 0);
      } else if (isApiError(err) && err.field && (err.field === 'email' || err.field === 'password')) {
        setSignErr({ [err.field]: err.message });
        focusFirstInvalid();
      } else {
        setNotice({ tone: 'danger', text: messageOf(err) });
      }
    } finally {
      setBusy(false);
    }
  };

  /* ---------- code ---------- */
  const onCode = async (ev: FormEvent) => {
    ev.preventDefault();
    if (useRecovery) {
      if (!recovery.trim()) { setCodeErr('Enter a recovery code'); focusFirstInvalid(); return; }
    } else if (code.length !== 6) { setCodeErr(MSG.enterCode); focusFirstInvalid(); return; }
    setBusy(true); setCodeErr(null); setNotice(null);
    try {
      const body = useRecovery ? { recovery_code: recovery.trim() } : { code };
      handle(await api<AuthResponse>(`${apiBase}/auth/code`, { method: 'POST', body, redirectOn401: false }));
    } catch (err) {
      if (commonError(err)) return;
      if (isApiError(err) && err.field) { setCodeErr(err.message); if (!useRecovery) setCode(''); focusFirstInvalid(); }
      else setNotice({ tone: 'danger', text: messageOf(err) });
    } finally { setBusy(false); }
  };

  /* ---------- 2FA setup ---------- */
  const onSetup = async (ev: FormEvent) => {
    ev.preventDefault();
    if (code.length !== 6) { setCodeErr(MSG.enterCode); focusFirstInvalid(); return; }
    setBusy(true); setCodeErr(null); setNotice(null);
    try {
      handle(await api<AuthResponse>(`${apiBase}/auth/2fa-setup`, { method: 'POST', body: { code }, redirectOn401: false }));
    } catch (err) {
      if (commonError(err)) return;
      if (isApiError(err) && err.field) { setCodeErr(err.message); setCode(''); focusFirstInvalid(); }
      else setNotice({ tone: 'danger', text: messageOf(err) });
    } finally { setBusy(false); }
  };

  /* ---------- recovery codes ---------- */
  const codesText = () => `TRUTAG recovery codes${realm === 'console' ? ' (iinovon console)' : ''}\nEach code signs you in once.\n\n${codes.join('\n')}\n`;
  const download = () => saveBlob(new Blob([codesText()], { type: 'text/plain' }), 'trutag-recovery-codes.txt');
  const copy = async () => {
    try { await navigator.clipboard.writeText(codes.join('\n')); toast('Codes copied'); }
    catch { toast('Couldn’t copy. Select the codes and copy them instead.'); }
  };
  const onAck = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!stored) { setStoredErr(MSG.storedCodes); focusFirstInvalid(); return; }
    setBusy(true); setNotice(null);
    try {
      handle(await api<AuthResponse>(`${apiBase}/auth/recovery-ack`, { method: 'POST', body: { stored: true }, redirectOn401: false }));
    } catch (err) {
      if (commonError(err)) return;
      if (isApiError(err) && err.field === 'stored') setStoredErr(err.message);
      else setNotice({ tone: 'danger', text: messageOf(err) });
    } finally { setBusy(false); }
  };

  /* ---------- change password ---------- */
  const pwErrors = () => ({
    pw1: !passwordOk(pw1) ? passwordProblem(pw1) : pwServerErr || undefined,
    pw2: pw1 && pw2 !== pw1 ? PASSWORD_MESSAGES.mismatch : undefined,
  });
  const onChangePw = async (ev: FormEvent) => {
    ev.preventDefault();
    setPwTried(true);
    setPwServerErr(null);
    const e = { pw1: !passwordOk(pw1) ? passwordProblem(pw1) : undefined, pw2: pw2 !== pw1 ? PASSWORD_MESSAGES.mismatch : undefined };
    if (e.pw1 || e.pw2) { focusFirstInvalid(); return; }
    setBusy(true); setNotice(null);
    try {
      handle(await api<AuthResponse>(`${apiBase}/auth/change-password`, { method: 'POST', body: { new_password: pw1 }, redirectOn401: false }));
    } catch (err) {
      if (commonError(err)) return;
      if (isApiError(err) && err.field) { setPwServerErr(err.message); focusFirstInvalid(); }
      else setNotice({ tone: 'danger', text: messageOf(err) });
    } finally { setBusy(false); }
  };

  /* ---------- render ---------- */
  const banner = notice ? <Banner tone={notice.tone} title={notice.title}>{notice.text}</Banner> : null;
  const heading = (t: ReactNode, sub?: ReactNode, eyebrow?: string) => (
    <div className={s.head}>
      {eyebrow ? <p className="overline green">{eyebrow}</p> : null}
      <h1 ref={headRef} tabIndex={-1} className={s.title}>{t}</h1>
      {sub ? <p className={s.sub}>{sub}</p> : null}
    </div>
  );
  const continueLabel = realm === 'console' ? 'Continue' : 'Go to dashboard';
  const liveSignErr = signErr;

  let body: ReactNode;
  switch (step) {
    case 'checking':
    case 'redirecting':
      body = <div className={s.checking} aria-busy="true"><Spinner size="lg" label={step === 'redirecting' ? 'Signing you in' : 'Loading'} /></div>;
      break;

    case 'sign_in':
      body = (
        <>
          {heading(expired && notice?.title === 'You were signed out.' ? 'Sign in again' : title, subtitle)}
          {banner}
          <form className={s.form} onSubmit={onSignIn} noValidate>
            <TextInput
              label="Email"
              type="email"
              name="email"
              autoComplete="username"
              inputMode="email"
              autoCapitalize="off"
              spellCheck={false}
              size="lg"
              value={email}
              onValueChange={(v) => { setEmail(v); if (signTried) setSignErr(validateSignIn(v, password)); }}
              error={liveSignErr.email}
            />
            <PasswordInput
              label="Password"
              name="password"
              autoComplete="current-password"
              size="lg"
              value={password}
              onValueChange={(v) => { setPassword(v); if (signTried) setSignErr(validateSignIn(email, v)); }}
              error={liveSignErr.password}
              labelAction={forgotHref ? <Link href={forgotHref} className="label">Forgot password?</Link> : undefined}
            />
            <Button type="submit" variant="primary" size="lg" block loading={busy} loadingText="Checking…">Continue</Button>
          </form>
          {footerNote ? <p className={s.note}>{footerNote}</p> : null}
          {forgotNote ? <p className={s.note}>{forgotNote}</p> : null}
        </>
      );
      break;

    case 'locked':
      body = (
        <>
          {heading('Sign-in paused for 15 minutes', <>Someone entered the wrong password 5 times for this email. To keep the account safe, sign-in is paused until <strong>{lockedUntil ? fmtTime(lockedUntil, { seconds: false }) : 'later'}</strong>.</>)}
          {realm === 'client' ? (
            <>
              <p>If it was you, you can reset your password now and sign in straight away.</p>
              <div className={s.form}>
                {forgotHref ? <ButtonLink href={forgotHref} variant="primary" size="lg" block>Reset password</ButtonLink> : null}
                <div><Button variant="text" onClick={() => restart()}>Back to sign in</Button></div>
              </div>
            </>
          ) : (
            <>
              <p>If it was you, wait until then, or ask another Super Admin to reset your password from iinovon team.</p>
              <div><Button variant="text" onClick={() => restart()}>Back to sign in</Button></div>
            </>
          )}
        </>
      );
      break;

    case 'code':
      body = (
        <>
          {heading('Sign-in code', useRecovery
            ? 'Enter one of the recovery codes you saved when you set up two-factor sign-in. Each code works once.'
            : realm === 'console'
              ? 'Open your authenticator app and enter the 6-digit code for the iinovon console.'
              : <>Open your authenticator app and enter the 6-digit code for <strong>TRUTAG{email ? ` (${email.trim()})` : ''}</strong>.</>)}
          {banner}
          <form className={s.form} onSubmit={onCode} noValidate>
            {useRecovery ? (
              <TextInput
                label="Recovery code"
                size="lg"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="XXXX-XXXX"
                value={recovery}
                onValueChange={(v) => { setRecovery(v); setCodeErr(null); }}
                error={codeErr}
                data-autofocus
              />
            ) : (
              <CodeInput label="Code" value={code} onValueChange={(v) => { setCode(v); setCodeErr(null); }} error={codeErr} />
            )}
            <Button type="submit" variant="primary" size="lg" block loading={busy} loadingText="Checking…">Sign in</Button>
          </form>
          <div className={s.links}>
            <Button variant="text" onClick={() => { setUseRecovery((u) => !u); setCodeErr(null); }}>
              {useRecovery ? 'Use the code from my app instead' : 'Use a recovery code instead'}
            </Button>
            <Button variant="text" onClick={() => restart()}>Back to sign in</Button>
          </div>
          <p className={s.note}>
            {realm === 'console'
              ? 'Lost your phone? Another Super Admin can reset your two-factor sign-in.'
              : 'Lost your phone? Use a recovery code, or ask your admin to reset your two-factor sign-in.'}
          </p>
        </>
      );
      break;

    case 'setup_2fa':
      body = (
        <>
          {heading('Set up two-factor sign-in', 'Your account needs a code from your phone each time you sign in. This takes a minute.', invitation ? 'Step 2 of 3' : 'Step 1 of 2')}
          {banner}
          <ol className={s.steps}>
            <li>Install Google Authenticator or Microsoft Authenticator.</li>
            <li>In the app, tap <strong>+</strong> and scan this code.</li>
          </ol>
          {setupErr ? (
            <Banner tone="danger" actions={<Button onClick={() => { setStep('checking'); setTimeout(() => setStep('setup_2fa'), 0); }}>Retry</Button>}>{setupErr.message}</Banner>
          ) : (
            <div className={s.qrRow}>
              {setup ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className={s.qr} src={setup.qr_data_url} alt="QR code for your authenticator app" width={176} height={176} />
              ) : (
                <div className={s.qrBox} aria-busy="true"><Spinner label="Loading QR code" /></div>
              )}
              {setup ? (
                <p className={s.secret}>
                  Can’t scan? Enter this key instead:
                  <code>{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
                </p>
              ) : null}
            </div>
          )}
          <form className={s.form} onSubmit={onSetup} noValidate>
            <CodeInput label="3. Enter the 6-digit code the app shows" value={code} onValueChange={(v) => { setCode(v); setCodeErr(null); }} error={codeErr} />
            <Button type="submit" variant="primary" size="lg" block loading={busy} loadingText="Turning on…" disabled={!setup}>Turn on two-factor sign-in</Button>
          </form>
        </>
      );
      break;

    case 'recovery_codes':
      body = (
        <>
          {heading('Save your recovery codes', 'If you lose your phone, each of these codes signs you in once. They won’t be shown again.', invitation ? 'Step 3 of 3' : 'Step 2 of 2')}
          {banner}
          <ul className={s.codes} aria-label="Recovery codes">
            {codes.map((c) => <li key={c}>{c}</li>)}
          </ul>
          <div className={s.codeActions}>
            <Button icon="download" onClick={download}>Download</Button>
            <Button icon="print" onClick={() => window.print()}>Print</Button>
            <Button icon="copy" onClick={() => void copy()}>Copy</Button>
          </div>
          <form className={s.form} onSubmit={onAck} noValidate>
            <Checkbox
              label="I’ve stored these somewhere safe, away from my phone."
              checked={stored}
              onCheckedChange={(v) => { setStored(v); if (v) setStoredErr(null); }}
              error={storedErr}
            />
            <Button type="submit" variant="primary" size="lg" block loading={busy} loadingText="Finishing…">{continueLabel}</Button>
          </form>
        </>
      );
      break;

    case 'change_password': {
      const e = pwTried ? pwErrors() : { pw1: pwServerErr || undefined, pw2: undefined };
      body = (
        <>
          {heading('Choose your own password', 'You signed in with a temporary password. Choose a new one to carry on.')}
          {banner}
          <form className={s.form} onSubmit={onChangePw} noValidate>
            <PasswordInput label="New password" showRules autoComplete="new-password" size="lg" hint="Can’t be one you’ve used recently on this account." value={pw1} onValueChange={(v) => { setPw1(v); setPwServerErr(null); }} error={e.pw1} />
            <PasswordInput label="Confirm password" autoComplete="new-password" size="lg" value={pw2} onValueChange={setPw2} error={e.pw2} />
            <Button type="submit" variant="primary" size="lg" block loading={busy} loadingText="Saving…">Save password</Button>
          </form>
          <div><Button variant="text" onClick={() => restart()}>Back to sign in</Button></div>
        </>
      );
      break;
    }

    case 'operator_done':
      body = (
        <>
          {heading('You’re set up', 'Sign in at the encoding station with this email, your password and a code from your authenticator app.')}
          <div><Button variant="text" onClick={() => restart()}>Back to sign-in</Button></div>
        </>
      );
      break;
  }

  return <AuthLayout>{body}</AuthLayout>;
}
