import { useLoaderData } from 'react-router';
import type { LoaderFunctionArgs, MetaArgs } from 'react-router';
import { ApiError, publicApi } from '../lib/apiClient';
import { buildSeoMeta } from '../lib/seo';
import { formatRegencyFromSlug } from '../lib/slugs';
import { KecamatanFeedPage } from '../pages/public/KecamatanFeedPage';
import type { KecamatanReportsResponse } from '../types/api';

interface KecamatanLoaderData {
  regencySlug: string;
  kecamatanSlug: string;
  data: KecamatanReportsResponse | null;
  notFound: boolean;
  error: string | null;
}

export async function loader({ params }: LoaderFunctionArgs): Promise<KecamatanLoaderData> {
  const regencySlug = params.regency || 'kota-bandung';
  const kecamatanSlug = params.kecamatan_name || '';

  try {
    const data = await publicApi.getKecamatanReports(regencySlug, kecamatanSlug);
    return {
      regencySlug,
      kecamatanSlug,
      data,
      notFound: false,
      error: null,
    };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return {
        regencySlug,
        kecamatanSlug,
        data: null,
        notFound: true,
        error: null,
      };
    }
    return {
      regencySlug,
      kecamatanSlug,
      data: null,
      notFound: false,
      error: err instanceof ApiError ? err.message : 'Gagal memuat laporan kecamatan.',
    };
  }
}

export function meta({ data, params }: MetaArgs) {
  const loaderData = data as KecamatanLoaderData | undefined;
  const regencyName =
    loaderData?.data?.regency.display_name ||
    formatRegencyFromSlug(loaderData?.regencySlug || params.regency || '');
  const kecName =
    loaderData?.data?.kecamatan.name ||
    (loaderData?.kecamatanSlug || params.kecamatan_name || '').replace(/-/g, ' ');

  return buildSeoMeta({
    title: `Laporan Kecamatan ${kecName} — ${regencyName}`,
    description: `Daftar insiden tervalidasi, koridor jalan, dan status SLA instansi di Kecamatan ${kecName}, ${regencyName}.`,
    type: 'website',
  });
}

export default function PublicKecamatanRoute() {
  const { data, notFound, error } = useLoaderData<typeof loader>();
  return <KecamatanFeedPage initialData={data} notFound={notFound} error={error} />;
}
