import { buildSeoMeta } from '../lib/seo';
import { AuditLogPage } from '../pages/public/AuditLogPage';

export function meta() {
  return buildSeoMeta({
    title: 'Immutable Public Audit Log',
    description:
      'Catatan kronologis append-only seluruh keputusan publikasi, respon instansi, dan eskalasi SLA di Eval Grand.',
    type: 'website',
  });
}

export default function PublicAuditLogRoute() {
  return <AuditLogPage />;
}
