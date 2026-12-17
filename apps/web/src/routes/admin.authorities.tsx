import { buildSeoMeta } from '../lib/seo';
import { AdminAuthoritiesPage } from '../pages/admin/AdminPages';

export function meta() {
  return buildSeoMeta({
    title: 'Konsol Admin — Instansi & Akun OPD',
    description: 'Manajemen instansi dan reset kredensial akun OPD Responder Eval Grand.',
    noindex: true,
  });
}

export default function AdminAuthoritiesRoute() {
  return <AdminAuthoritiesPage />;
}
