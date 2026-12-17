import { useLoaderData } from 'react-router';
import type { MetaArgs } from 'react-router';
import { ApiError, publicApi } from '../lib/apiClient';
import { buildSeoMeta } from '../lib/seo';
import { LandingPage } from '../pages/public/LandingPage';
import type { OverviewResponse, RegencyListItem } from '../types/api';

interface LandingLoaderData {
  overview: OverviewResponse | null;
  regencies: RegencyListItem[];
  error: string | null;
}

export async function loader(): Promise<LandingLoaderData> {
  const [overviewRes, regenciesRes] = await Promise.allSettled([
    publicApi.getOverview(),
    publicApi.listRegencies(),
  ]);

  const errors: string[] = [];
  const overview =
    overviewRes.status === 'fulfilled'
      ? overviewRes.value
      : (errors.push(
          overviewRes.reason instanceof ApiError
            ? overviewRes.reason.message
            : 'Gagal memuat ringkasan publik',
        ),
        null);

  const regencies =
    regenciesRes.status === 'fulfilled'
      ? regenciesRes.value.items
      : (errors.push(
          regenciesRes.reason instanceof ApiError
            ? regenciesRes.reason.message
            : 'Gagal memuat daftar wilayah',
        ),
        []);

  return {
    overview,
    regencies,
    error: errors.length > 0 ? errors[0] : null,
  };
}

export function meta({ data }: MetaArgs) {
  const loaderData = data as LandingLoaderData | undefined;
  const activeCount = loaderData?.overview?.stats.publishedTotal;
  const description =
    activeCount != null
      ? `Pantau ${activeCount} laporan warga tervalidasi berdasarkan skor risiko dan bukti lapangan, lengkap dengan Public SLA Clock dan audit kualitas respon AI.`
      : 'Platform akuntabilitas publik independen — prioritas laporan berdasarkan risiko & bukti, redaksi PII otomatis, dan audit substansi respon instansi.';

  return buildSeoMeta({
    title: 'Eval Grand — Platform Akuntabilitas Publik Independen',
    description,
    type: 'website',
  });
}

export default function PublicLandingRoute() {
  const { overview, regencies, error } = useLoaderData<typeof loader>();
  return (
    <LandingPage
      initialOverview={overview}
      initialRegencies={regencies}
      initialError={error}
    />
  );
}
