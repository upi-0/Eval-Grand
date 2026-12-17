import { buildSeoMeta } from '../lib/seo';
import { CitizenActionPage } from '../pages/public/CitizenActionPages';

export function meta() {
  return buildSeoMeta({
    title: 'Sanggah Penyelesaian',
    description:
      'Ajukan sanggahan terstruktur disertai bukti foto lapangan jika kondisi belum tertangani.',
    noindex: true,
  });
}

export default function PublicReportDisputeRoute() {
  return <CitizenActionPage mode="dispute" />;
}
