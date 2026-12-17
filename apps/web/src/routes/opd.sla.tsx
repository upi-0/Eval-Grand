import { buildSeoMeta } from '../lib/seo';
import { OpdSlaPage } from '../pages/opd/OpdPages';

export function meta() {
  return buildSeoMeta({
    title: 'Monitor SLA & Eskalasi OPD',
    description: 'Pemantauan kepatuhan SLA, kasus aktif, dan log eskalasi instansi.',
    noindex: true,
  });
}

export default function OpdSlaRoute() {
  return <OpdSlaPage />;
}
