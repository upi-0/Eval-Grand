import { buildSeoMeta } from '../lib/seo';
import { VerifierReviewPage } from '../pages/verifier/VerifierPages';

export function meta() {
  return buildSeoMeta({
    title: 'Tinjauan OSINT & Redaksi PII Verifikator',
    description: 'Inspeksi bukti mentah, transkrip OCR, redaksi PII, dan keputusan publikasi verifikator.',
    noindex: true,
  });
}

export default function VerifierReviewRoute() {
  return <VerifierReviewPage />;
}
