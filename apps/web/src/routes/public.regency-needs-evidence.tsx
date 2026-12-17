import { useLoaderData } from 'react-router';
import type { LoaderFunctionArgs, MetaArgs } from 'react-router';
import { ApiError, publicApi } from '../lib/apiClient';
import { buildSeoMeta } from '../lib/seo';
import { formatRegencyFromSlug } from '../lib/slugs';
import { NeedsEvidencePage } from '../pages/public/NeedsEvidencePage';
import type { PublicReport } from '../types/api';

interface RegencyNeedsEvidenceLoaderData {
  regencySlug: string;
  items: PublicReport[];
  error: string | null;
}

export async function loader({
  params,
}: LoaderFunctionArgs): Promise<RegencyNeedsEvidenceLoaderData> {
  const regencySlug = params.regency || '';
  try {
    const res = await publicApi.listNeedsEvidence(
      regencySlug ? { regency: regencySlug } : undefined,
    );
    return { regencySlug, items: res.items, error: null };
  } catch (err) {
    return {
      regencySlug,
      items: [],
      error: err instanceof ApiError ? err.message : 'Gagal memuat antrean butuh bukti wilayah.',
    };
  }
}

export function meta({ params }: MetaArgs) {
  const regencyName = formatRegencyFromSlug(params.regency || '');
  return buildSeoMeta({
    title: `Butuh Bukti Tambahan — ${regencyName}`,
    description: `Antrean laporan warga di ${regencyName} yang membutuhkan kelengkapan bukti lapangan secara anonim sebelum diterbitkan.`,
    type: 'website',
  });
}

export default function PublicRegencyNeedsEvidenceRoute() {
  const { items, error } = useLoaderData<typeof loader>();
  return <NeedsEvidencePage initialItems={items} error={error} />;
}
