import { buildSeoMeta } from '../lib/seo';
import { LoginPage } from '../pages/auth/AuthPages';

export function meta() {
  return buildSeoMeta({
    title: 'Masuk Portal Instansi & Verifikator',
    description: 'Halaman autentikasi resmi untuk OPD Responder, Verifikator Independen, dan Admin Sistem Eval Grand.',
    noindex: true,
  });
}

export default function AuthLoginRoute() {
  return <LoginPage />;
}
