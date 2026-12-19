import type { Metadata } from 'next';
import { HelpGuide } from './HelpGuide';

export const metadata: Metadata = { title: 'Help guide' };

/** Super Admin help guide (/console/help). The (app) layout wraps it in the console shell. */
export default function ConsoleHelpPage() {
  return <HelpGuide />;
}
