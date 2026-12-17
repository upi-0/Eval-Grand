import type { MetaArgs } from 'react-router';
import { buildSeoMeta } from '../lib/seo';
import { formatRegencyFromSlug } from '../lib/slugs';
import { AuditLogPage } from '../pages/public/AuditLogPage';

export function meta({ params }: MetaArgs) {
  const regencyName = formatRegencyFromSlug(params.regency || '');
  return buildSeoMeta({
    title: `Immutable Public Audit Log — ${regencyName}`,
    description: `Catatan kronologis append-only keputusan publikasi, tindak lanjut instansi, dan eskalasi SLA untuk wilayah ${regencyName}.`,
    type: 'website',
  });
}

export default function PublicRegencyAuditLogRoute() {
  return <AuditLogPage />;
}
