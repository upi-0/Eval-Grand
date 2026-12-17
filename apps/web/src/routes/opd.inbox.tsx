import { buildSeoMeta } from '../lib/seo';
import { OpdInboxPage } from '../pages/opd/OpdPages';

export function meta() {
  return buildSeoMeta({
    title: 'Kotak Masuk Tindak Lanjut OPD',
    description: 'Ruang kerja internal OPD Responder untuk memantau dan menindaklanjuti laporan tervalidasi.',
    noindex: true,
  });
}

export default function OpdInboxRoute() {
  return <OpdInboxPage />;
}
