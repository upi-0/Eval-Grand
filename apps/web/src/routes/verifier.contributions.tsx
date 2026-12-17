import { buildSeoMeta } from '../lib/seo';
import { VerifierContributionsPage } from '../pages/verifier/VerifierPages';

export function meta() {
  return buildSeoMeta({
    title: 'Moderasi Kontribusi & Sanggahan Warga',
    description: 'Konsol verifikator untuk meninjau tambahan bukti dan sanggahan penyelesaian dari warga.',
    noindex: true,
  });
}

export default function VerifierContributionsRoute() {
  return <VerifierContributionsPage />;
}
