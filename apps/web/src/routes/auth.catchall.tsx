import { buildSeoMeta } from '../lib/seo';
import { NotFoundPage } from '../pages/auth/AuthPages';

export function meta() {
  return buildSeoMeta({
    title: '404 — Halaman Tidak Ditemukan',
    description: 'Halaman yang Anda cari tidak ditemukan di portal Eval Grand.',
    noindex: true,
  });
}

export default function AuthCatchallRoute() {
  return <NotFoundPage />;
}
