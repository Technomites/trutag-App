import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { ProfileTabs } from './ProfileTabs';

// Child pages set their own titles: re-state the root template so they keep the suffix.
export const metadata: Metadata = { title: { default: 'My profile', template: '%s · TRUTAG Signal' } };

export default function ProfileLayout({ children }: { children: ReactNode }) {
  return <ProfileTabs>{children}</ProfileTabs>;
}
