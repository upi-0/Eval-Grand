import { useLoaderData } from 'react-router';
import type { LoaderFunctionArgs, MetaArgs } from 'react-router';
import { ApiError, publicApi } from '../lib/apiClient';
import { buildSeoMeta } from '../lib/seo';
import { formatRegencyFromSlug } from '../lib/slugs';
import { ScorecardPage } from '../pages/public/ScorecardPages';
import type { ScorecardAuthority } from '../types/api';

interface RegencyScorecardLoaderData {
  regencySlug: string;
  items: ScorecardAuthority[];
  error: string | null;
}

export async function loader({ params }: LoaderFunctionArgs): Promise<RegencyScorecardLoaderData> {
  const regencySlug = params.regency || '';
  try {
    const res = await publicApi.listScorecardAuthorities(
      regencySlug ? { regency: regencySlug } : undefined,
    );
    return { regencySlug, items: res.items, error: null };
  } catch (err) {
    return {
      regencySlug,
      items: [],
      error: err instanceof ApiError ? err.message : 'Gagal memuat scorecard wilayah.',
    };
  }
}

export function meta({ params }: MetaArgs) {
  const regencyName = formatRegencyFromSlug(params.regency || '');
  return buildSeoMeta({
    title: `Public SLA Scorecard — ${regencyName}`,
    description: `Kinerja kepatuhan SLA, respon substantif, dan flag respon normatif instansi Pemda & APH di wilayah ${regencyName}.`,
    type: 'website',
  });
}

export default function PublicRegencyScorecardRoute() {
  const { items, error } = useLoaderData<typeof loader>();
  return <ScorecardPage initialRows={items} error={error} />;
}
