import { buildSeoMeta } from '../lib/seo';
import { ForbiddenPage } from '../pages/auth/AuthPages';

export function meta() {
  return buildSeoMeta({
    title: '403 — Akses Ditolak',
    description: 'Batas kewenangan tata kelola peran (RBAC) Eval Grand.',
    noindex: true,
  });
}

export default function AuthForbiddenRoute() {
  return <ForbiddenPage />;
}
