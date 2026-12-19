import { redirect } from 'next/navigation';

export default function NewRoleRedirect() {
  redirect('/dashboard/users/roles/new');
}
