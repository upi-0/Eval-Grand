import { useLoaderData } from 'react-router';
import { ApiError, publicApi } from '../lib/apiClient';
import { buildSeoMeta } from '../lib/seo';
import { ScorecardPage } from '../pages/public/ScorecardPages';
import type { ScorecardAuthority } from '../types/api';

interface ScorecardLoaderData {
  items: ScorecardAuthority[];
  error: string | null;
}

export async function loader(): Promise<ScorecardLoaderData> {
  try {
    const res = await publicApi.listScorecardAuthorities();
    return { items: res.items, error: null };
  } catch (err) {
    return {
      items: [],
      error: err instanceof ApiError ? err.message : 'Gagal memuat data scorecard instansi.',
    };
  }
}

export function meta() {
  return buildSeoMeta({
    title: 'Public SLA Scorecard & Kinerja Instansi',
    description:
      'Peringkat transparansi tindak lanjut OPD dan APH berdasarkan persentase respon substantif, flag normatif, dan keterlambatan SLA.',
    type: 'website',
  });
}

export default function PublicScorecardRoute() {
  const { items, error } = useLoaderData<typeof loader>();
  return <ScorecardPage initialRows={items} error={error} />;
}
