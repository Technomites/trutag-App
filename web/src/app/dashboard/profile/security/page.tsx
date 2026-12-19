import { redirect } from 'next/navigation';

/** Old address: everything is on My profile now. */
export default function Page() {
  redirect('/dashboard/profile');
}
