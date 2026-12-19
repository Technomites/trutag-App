import { redirect } from 'next/navigation';

/** Settings now live inside My profile. */
export default function SettingsRedirect() {
  redirect('/dashboard/profile/settings');
}
