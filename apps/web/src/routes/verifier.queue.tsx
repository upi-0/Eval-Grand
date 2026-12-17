import { buildSeoMeta } from '../lib/seo';
import { VerifierQueuePage } from '../pages/verifier/VerifierPages';

export function meta() {
  return buildSeoMeta({
    title: 'Antrean Moderasi Verifikator',
    description: 'Antrean Tiered Confidence Gate untuk peninjauan laporan sensitif dan confidence abu-abu.',
    noindex: true,
  });
}

export default function VerifierQueueRoute() {
  return <VerifierQueuePage />;
}
