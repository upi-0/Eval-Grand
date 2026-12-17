import { useLoaderData } from 'react-router';
import type { LoaderFunctionArgs, MetaArgs } from 'react-router';
import { ApiError, publicApi } from '../lib/apiClient';
import { buildSeoMeta } from '../lib/seo';
import { formatRegencyFromSlug } from '../lib/slugs';
import { RegencyHubPage } from '../pages/public/RegencyHubPage';
import type {
  KecamatanListItem,
  PublicReport,
  RegencyDetailResponse,
} from '../types/api';

interface RegencyLoaderData {
  regencySlug: string;
  regencyDetail: RegencyDetailResponse | null;
  kecamatans: KecamatanListItem[];
  reports: PublicReport[];
  needsEvidenceCount: number;
  notFound: boolean;
  error: string | null;
}

export async function loader({ params }: LoaderFunctionArgs): Promise<RegencyLoaderData> {
  const regencySlug = params.regency || 'kota-bandung';

  const [detailRes, kecRes, reportsRes, needsRes] = await Promise.allSettled([
    publicApi.getRegency(regencySlug),
    publicApi.listKecamatans(regencySlug),
    publicApi.listReports({ regency: regencySlug, limit: 50 }),
    publicApi.listNeedsEvidence({ regency: regencySlug }),
  ]);

  if (
    detailRes.status === 'rejected' &&
    detailRes.reason instanceof ApiError &&
    detailRes.reason.status === 404
  ) {
    return {
      regencySlug,
      regencyDetail: null,
      kecamatans: [],
      reports: [],
      needsEvidenceCount: 0,
      notFound: true,
      error: null,
    };
  }

  const errors: string[] = [];
  const regencyDetail =
    detailRes.status === 'fulfilled'
      ? detailRes.value
      : (errors.push(
          detailRes.reason instanceof ApiError
            ? detailRes.reason.message
            : 'Gagal memuat detail wilayah',
        ),
        null);

  const kecamatans = kecRes.status === 'fulfilled' ? kecRes.value.items : [];
  const reports =
    reportsRes.status === 'fulfilled'
      ? reportsRes.value.items
      : (errors.push(
          reportsRes.reason instanceof ApiError
            ? reportsRes.reason.message
            : 'Gagal memuat daftar laporan wilayah',
        ),
        []);
  const needsEvidenceCount = needsRes.status === 'fulfilled' ? needsRes.value.total : 0;

  return {
    regencySlug,
    regencyDetail,
    kecamatans,
    reports,
    needsEvidenceCount,
    notFound: false,
    error: errors.length > 0 ? errors[0] : null,
  };
}

export function meta({ data, params }: MetaArgs) {
  const loaderData = data as RegencyLoaderData | undefined;
  const regencySlug = loaderData?.regencySlug || params.regency || '';
  const displayName =
    loaderData?.regencyDetail?.regency.display_name || formatRegencyFromSlug(regencySlug);
  const count = loaderData?.reports.length;

  return buildSeoMeta({
    title: `Hub Akuntabilitas ${displayName}`,
    description:
      count != null
        ? `${count} laporan warga tervalidasi di ${displayName}. Pantau kepatuhan SLA instansi, direktori kecamatan, dan audit kualitas tanggapan Pemda.`
        : `Pantauan laporan warga tervalidasi dan kepatuhan SLA instansi di wilayah ${displayName}.`,
    type: 'website',
  });
}

export default function PublicRegencyRoute() {
  const { regencyDetail, kecamatans, reports, needsEvidenceCount, notFound, error } =
    useLoaderData<typeof loader>();
  return (
    <RegencyHubPage
      regencyDetail={regencyDetail}
      kecamatans={kecamatans}
      reports={reports}
      needsEvidenceCount={needsEvidenceCount}
      notFound={notFound}
      error={error}
    />
  );
}
