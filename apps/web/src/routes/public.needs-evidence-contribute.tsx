import { buildSeoMeta } from '../lib/seo';
import { CitizenActionPage } from '../pages/public/CitizenActionPages';

export function meta() {
  return buildSeoMeta({
    title: 'Kontribusi Bukti Tambahan',
    description:
      'Lengkapi bukti lapangan secara anonim untuk laporan dalam antrean Butuh Bukti Tambahan.',
    noindex: true,
  });
}

export default function PublicNeedsEvidenceContributeRoute() {
  return <CitizenActionPage mode="needs_evidence_contribute" />;
}
