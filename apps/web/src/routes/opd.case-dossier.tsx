import { buildSeoMeta } from '../lib/seo';
import { OpdCaseDossierPage } from '../pages/opd/OpdPages';

export function meta() {
  return buildSeoMeta({
    title: 'Dossier Operasional Kasus OPD',
    description: 'Detail dossier operasional, transkrip OCR, dan composer tanggapan resmi OPD.',
    noindex: true,
  });
}

export default function OpdCaseDossierRoute() {
  return <OpdCaseDossierPage />;
}
