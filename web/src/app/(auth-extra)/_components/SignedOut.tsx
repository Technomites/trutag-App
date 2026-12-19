'use client';
/** X_SignedOut: signed-out confirmation. */
import { ButtonLink } from '@/ui';
import { AuthLayout } from '@/ui/auth/AuthFlow';
import { AuthHead, authStyles as s } from './AuthBits';

export function SignedOut() {
  return (
    <AuthLayout>
      <AuthHead icon="check" tone="green" title="You’ve signed out" sub="On a shared computer, close the browser too." />
      <div className={s.form}>
        <ButtonLink href="/admin" variant="primary" size="lg" block>Sign in again</ButtonLink>
      </div>
    </AuthLayout>
  );
}
