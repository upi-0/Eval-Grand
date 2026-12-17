import { useLoaderData } from 'react-router';
import { ApiError, publicApi } from '../lib/apiClient';
import { buildSeoMeta } from '../lib/seo';
import { NeedsEvidencePage } from '../pages/public/NeedsEvidencePage';
import type { PublicReport } from '../types/api';

interface NeedsEvidenceLoaderData {
  items: PublicReport[];
  error: string | null;
}

export async function loader(): Promise<NeedsEvidenceLoaderData> {
  try {
    const res = await publicApi.listNeedsEvidence();
    return { items: res.items, error: null };
  } catch (err) {
    return {
      items: [],
      error: err instanceof ApiError ? err.message : 'Gagal memuat antrean butuh bukti.',
    };
  }
}

export function meta() {
  return buildSeoMeta({
    title: 'Antrean Butuh Bukti Tambahan',
    description:
      'Bantu lengkapi informasi lokasi, waktu, atau bukti lapangan secara anonim agar laporan warga dapat diterbitkan secara terverifikasi.',
    type: 'website',
  });
}

export default function PublicNeedsEvidenceRoute() {
  const { items, error } = useLoaderData<typeof loader>();
  return <NeedsEvidencePage initialItems={items} error={error} />;
}
