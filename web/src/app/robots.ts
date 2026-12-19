import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/r/', '/t/', '/console', '/dashboard', '/super-admin', '/admin'],
    },
  };
}
