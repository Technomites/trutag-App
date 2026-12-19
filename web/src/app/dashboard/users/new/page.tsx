'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type ListResponse } from '@/lib/api';
import { MSG, isEmail, messageOf, useValidation, type Errors } from '@/lib/forms';
import { PASSWORD_MESSAGES, passwordOk, passwordProblem } from '@/lib/password';
import { Banner, Button, ButtonLink, Card, ErrorState, InfoTip, PageHeader, PasswordInput, RadioCards, Skeleton, TextInput, useToast } from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import { BUILTIN_ROLE_TEXT, type User } from '../../_admin/types';
import a from '../../_admin/admin.module.css';

interface RoleOpt { id: number; name: string; description: string | null; locked: boolean | number; grantable?: boolean }

export default function NewUserPage() {
  return (
    <RequirePermission module="users" action="create">
      <NewUser />
    </RequirePermission>
  );
}

interface Values { name: string; email: string; phone: string; role_id: string; password: string; confirm: string }

function NewUser() {
  const router = useRouter();
  const toast = useToast();
  const { isAdmin: iAmAdmin } = useMe();
  const formRef = useRef<HTMLFormElement>(null);
  const [roles, setRoles] = useState<RoleOpt[] | null>(null);
  const [rolesErr, setRolesErr] = useState<string | null>(null);
  const [values, setValues] = useState<Values>({ name: '', email: '', phone: '', role_id: '', password: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const loadRoles = useCallback(() => {
    setRolesErr(null);
    api<ListResponse<User> & { roles?: RoleOpt[] }>('/api/users', { query: { page_size: 1 } })
      .then((r) => {
        const list = r.roles ?? [];
        setRoles(list);
        const ok = (x: RoleOpt) => x.grantable !== false && (!x.locked || iAmAdmin);
        const staff = list.find((x) => x.name === 'Staff' && ok(x)) ?? list.find((x) => !x.locked && ok(x)) ?? list.find(ok);
        setValues((v) => (v.role_id ? v : { ...v, role_id: staff ? String(staff.id) : '' }));
      })
      .catch((e) => setRolesErr(messageOf(e)));
  }, [iAmAdmin]);
  useEffect(() => { loadRoles(); }, [loadRoles]);

  const validate = useCallback((v: Values): Errors => ({
    name: !v.name.trim() ? 'Enter their full name' : undefined,
    email: !v.email.trim() ? MSG.enterEmail : !isEmail(v.email) ? MSG.validEmail : undefined,
    role_id: !v.role_id ? 'Choose a role' : undefined,
    password: !passwordOk(v.password) ? passwordProblem(v.password) : undefined,
    confirm: v.confirm !== v.password ? PASSWORD_MESSAGES.mismatch : undefined,
  }), []);
  const val = useValidation(values, validate, { root: formRef });
  const set = (k: keyof Values) => (x: string) => setValues((v) => ({ ...v, [k]: x }));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!val.submit()) return;
    setBusy(true);
    try {
      const r = await api<{ item: User }>('/api/users', {
        method: 'POST',
        body: { name: values.name.trim(), email: values.email.trim(), phone: values.phone.trim() || undefined, role_id: Number(values.role_id), password: values.password },
      });
      toast(`${r.item.name} can now sign in with ${r.item.email}`);
      router.push(`/dashboard/users/${r.item.id}`);
    } catch (err) {
      if (!val.serverError(err)) setBanner(messageOf(err));
      setBusy(false);
    }
  };

  return (
    <div className={a.page}>
      <PageHeader
        back={{ href: '/dashboard/users', label: 'Users' }}
        title="Add user"
        description="Set their email and password here. Share the password with them; they can change it later from My profile."
      />
      <Card className={a.formCard}>
        <form ref={formRef} className="form" onSubmit={onSubmit} noValidate>
          {banner ? <Banner tone="danger">{banner}</Banner> : null}
          {/* Two fields per row on wide screens (name on its own row); one column on tablets and phones. */}
          <div className="form-grid">
            <TextInput
              fieldClassName="span-all"
              label="Full name"
              hint="Their real name, so the logs show who did what."
              autoComplete="off"
              maxLength={120}
              value={values.name}
              onValueChange={set('name')}
              error={val.errors.name}
            />
            <TextInput
              label="Email"
              type="email"
              hint="They sign in with this email."
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={190}
              value={values.email}
              onValueChange={set('email')}
              error={val.errors.email}
            />
            <TextInput
              label="Phone"
              optional
              type="tel"
              autoComplete="off"
              placeholder="+92 3xx xxxxxxx"
              maxLength={30}
              value={values.phone}
              onValueChange={set('phone')}
              error={val.errors.phone}
            />
            <PasswordInput label="Password" tip="Share it with them yourself; no email is sent. They can change it later in My profile." autoComplete="new-password" showRules value={values.password} onValueChange={set('password')} error={val.errors.password} />
            <PasswordInput label="Confirm password" autoComplete="new-password" value={values.confirm} onValueChange={set('confirm')} error={val.errors.confirm} />
          </div>
          <div>
            <p className="label">Status</p>
            <p className="muted">Active. They can sign in right away. You can deactivate them at any time.</p>
          </div>
          {rolesErr ? (
            <ErrorState title="We couldn’t load the roles." onRetry={loadRoles}>{rolesErr}</ErrorState>
          ) : !roles ? (
            <div aria-busy="true" className="stack-sm">
              <Skeleton height={64} /><Skeleton height={64} /><Skeleton height={64} />
            </div>
          ) : (
            <RadioCards
              legend={<>Role <InfoTip label="Role" tip="Decides what they can see and do. You can change it later from their page." /></>}
              name="role"
              value={values.role_id}
              onValueChange={set('role_id')}
              error={val.errors.role_id}
              hint={iAmAdmin ? undefined : 'Only a Client admin can make someone a Client admin. You can only give roles that don’t go beyond your own access.'}
              options={roles.map((r) => ({
                value: String(r.id),
                title: r.name,
                description: (!!r.locked && !iAmAdmin) || r.grantable === false
                  ? `${BUILTIN_ROLE_TEXT[r.name] ?? r.description ?? 'Custom role'} · You can’t give this role`
                  : BUILTIN_ROLE_TEXT[r.name] ?? r.description ?? 'Custom role',
                disabled: (!!r.locked && !iAmAdmin) || r.grantable === false,
              }))}
            />
          )}
          <div className="form-actions">
            <Button type="submit" variant="primary" icon="plus" loading={busy} loadingText="Creating…">Create user</Button>
            <ButtonLink href="/dashboard/users">Cancel</ButtonLink>
          </div>
        </form>
      </Card>
    </div>
  );
}
