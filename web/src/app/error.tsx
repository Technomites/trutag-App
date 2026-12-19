'use client';
// Root error boundary (inside the root layout). Customer pages get the phone look; sign-in and other pages a plain one.
// Console and dashboard panels have their own in-shell error.tsx.
import { usePathname } from 'next/navigation';
import { PlainError, PublicError } from './_errors/ErrorViews';

const CUSTOMER = /^\/(r|report|report-sent|sent|warranty|help|tap-again)(\/|$)/;

export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  const path = usePathname() || '';
  return (
    <>
      <title>Something went wrong · TRUTAG Signal</title>
      {CUSTOMER.test(path) ? <PublicError error={error} retry={retry} /> : <PlainError error={error} retry={retry} />}
    </>
  );
}
