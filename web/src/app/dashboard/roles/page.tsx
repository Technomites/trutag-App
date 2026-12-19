import { redirect } from 'next/navigation';

/** Roles now live under Users. */
export default function RolesRedirect() {
  redirect('/dashboard/users/roles');
}
