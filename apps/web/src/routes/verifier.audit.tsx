import { buildSeoMeta } from '../lib/seo';
import { AuditLogPage } from '../pages/public/AuditLogPage';

export function meta() {
  return buildSeoMeta({
    title: 'Log Tata Kelola & Audit Internal',
    description: 'Log audit lengkap (termasuk catatan internal) untuk pengawasan Verifikator Independen.',
    noindex: true,
  });
}

export default function VerifierAuditRoute() {
  return <AuditLogPage includeInternal />;
}
