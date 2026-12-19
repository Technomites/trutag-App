import type { Metadata } from 'next';
import type { ReactNode } from 'react';

type Props = { params: Promise<{ serial: string }> };

/** Tab title is the tag's serial, straight from the URL (no data needed). */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { serial } = await params;
  let title = serial;
  try { title = decodeURIComponent(serial); } catch { /* keep as-is */ }
  return { title: title || 'Tag' };
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
