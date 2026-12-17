import { buildSeoMeta } from '../lib/seo';
import { LogoutPage } from '../pages/auth/AuthPages';

export function meta() {
  return buildSeoMeta({
    title: 'Keluar Sesi',
    description: 'Mengakhiri sesi aktif di portal Eval Grand.',
    noindex: true,
  });
}

export default function AuthLogoutRoute() {
  return <LogoutPage />;
}
