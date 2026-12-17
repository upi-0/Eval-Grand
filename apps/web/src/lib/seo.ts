import type { MetaDescriptor } from 'react-router';

export interface SeoMetaOptions {
  title: string;
  description: string;
  url?: string;
  image?: string | null;
  type?: 'website' | 'article';
  noindex?: boolean;
}

const SITE_NAME = 'Eval Grand';
const DEFAULT_DESCRIPTION =
  'Forum Akuntabilitas Publik Independen — pelacakan SLA instansi, audit kualitas respon AI, dan keterbukaan bukti lapangan.';

export function buildSeoMeta(options: SeoMetaOptions): MetaDescriptor[] {
  const fullTitle = options.title.includes(SITE_NAME)
    ? options.title
    : `${options.title} — ${SITE_NAME}`;
  const description = (options.description || DEFAULT_DESCRIPTION).trim().slice(0, 300);

  const tags: MetaDescriptor[] = [
    { title: fullTitle },
    { name: 'description', content: description },
    { property: 'og:site_name', content: SITE_NAME },
    { property: 'og:type', content: options.type || 'website' },
    { property: 'og:title', content: fullTitle },
    { property: 'og:description', content: description },
    { name: 'twitter:card', content: options.image ? 'summary_large_image' : 'summary' },
    { name: 'twitter:title', content: fullTitle },
    { name: 'twitter:description', content: description },
  ];

  if (options.url) {
    tags.push({ property: 'og:url', content: options.url });
  }

  if (options.image) {
    tags.push({ property: 'og:image', content: options.image });
    tags.push({ name: 'twitter:image', content: options.image });
  }

  if (options.noindex) {
    tags.push({ name: 'robots', content: 'noindex, nofollow' });
  }

  return tags;
}
