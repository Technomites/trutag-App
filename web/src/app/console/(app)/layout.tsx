import type { ReactNode } from 'react';
import { ConsoleShell } from '@/ui/shells/ConsoleShell';

export default function ConsoleAppLayout({ children }: { children: ReactNode }) {
  return <ConsoleShell>{children}</ConsoleShell>;
}
