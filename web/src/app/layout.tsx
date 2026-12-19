import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@fontsource/montserrat/latin-300.css';
import '@fontsource/montserrat/latin-400.css';
import '@fontsource/montserrat/latin-500.css';
import '@fontsource/montserrat/latin-600.css';
import '@fontsource/montserrat/latin-700.css';
import './globals.css';
import { THEME_SCRIPT } from '@/lib/theme';
import { ToastProvider } from '@/ui/Toast';
import { TooltipLayer } from '@/ui/Tooltip';

export const metadata: Metadata = {
  title: { default: 'TRUTAG Signal', template: '%s · TRUTAG Signal' },
  description: 'Secure NFC product authentication by iinovon.',
  applicationName: 'TRUTAG Signal',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  colorScheme: 'dark light',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0B0204' },
    { media: '(prefers-color-scheme: light)', color: '#F6F7F4' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        {/* Sets data-theme from localStorage / cookie before first paint (no flash). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <ToastProvider>{children}<TooltipLayer /></ToastProvider>
      </body>
    </html>
  );
}
