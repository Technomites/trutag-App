import type { MetadataRoute } from 'next';

/** Web app manifest: name and icons used when the site is added to a phone's home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'TRUTAG Signal',
    short_name: 'TRUTAG',
    description: 'Secure NFC product authentication by iinovon.',
    start_url: '/help',
    display: 'standalone',
    background_color: '#0B0204',
    theme_color: '#0B0204',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
