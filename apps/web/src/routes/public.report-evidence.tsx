import { buildSeoMeta } from '../lib/seo';
import { CitizenActionPage } from '../pages/public/CitizenActionPages';

export function meta() {
  return buildSeoMeta({
    title: 'Tambah Bukti Lapangan',
    description: 'Kirimkan bukti lapangan tambahan secara anonim untuk validasi verifikator independen.',
    noindex: true,
  });
}

export default function PublicReportEvidenceRoute() {
  return <CitizenActionPage mode="evidence" />;
}
