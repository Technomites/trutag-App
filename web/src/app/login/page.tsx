import { redirect } from 'next/navigation';

type SP = Promise<Record<string, string | string[] | undefined>>;

/** Old client sign-in address: the sign-in page now lives at /admin. Keeps ?next= and ?expired=. */
export default async function OldClientLogin({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) for (const x of Array.isArray(v) ? v : v == null ? [] : [v]) q.append(k, x);
  const s = q.toString();
  redirect(s ? `/admin?${s}` : '/admin');
}
