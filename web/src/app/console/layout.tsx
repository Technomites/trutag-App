import type { Metadata } from 'next';
import type { ReactNode } from 'react';

/** Tab titles for the whole Super Admin console (sign-in and reset included): "<Page> · iinovon Console". */
export const metadata: Metadata = {
  title: { absolute: 'iinovon Console', template: '%s · iinovon Console' },
  robots: { index: false, follow: false },
};

export default function ConsoleLayout({ children }: { children: ReactNode }) {
  return children;
}
