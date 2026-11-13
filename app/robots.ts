import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site';

/** Public pages are indexable; the API, internal tools and account data never are. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/item-lab', '/admin'] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
