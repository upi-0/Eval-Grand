import { useLoaderData } from 'react-router';
import type { LoaderFunctionArgs, MetaArgs } from 'react-router';
import { ApiError, publicApi } from '../lib/apiClient';
import { buildSeoMeta } from '../lib/seo';
import { formatRegencyDisplayName } from '../lib/slugs';
import { ReportThreadPage } from '../pages/public/ReportThreadPage';
import type { PublicReport } from '../types/api';

interface ReportThreadLoaderData {
  reportId: string;
  report: PublicReport | null;
  notFound: boolean;
  error: string | null;
}

export async function loader({ params }: LoaderFunctionArgs): Promise<ReportThreadLoaderData> {
  const reportId = params.report_id || '';
  if (!reportId) {
    return { reportId, report: null, notFound: true, error: null };
  }

  try {
    const res = await publicApi.getReport(reportId);
    return {
      reportId,
      report: res.report,
      notFound: false,
      error: null,
    };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return {
        reportId,
        report: null,
        notFound: true,
        error: null,
      };
    }
    return {
      reportId,
      report: null,
      notFound: false,
      error: err instanceof ApiError ? err.message : 'Gagal memuat detail laporan.',
    };
  }
}

export function meta({ data, params }: MetaArgs) {
  const loaderData = data as ReportThreadLoaderData | undefined;
  const report = loaderData?.report;

  if (!report) {
    return buildSeoMeta({
      title: `Laporan ${params.report_id || ''}`.trim(),
      description:
        'Detail laporan warga tervalidasi, Public SLA Clock, dan linimasa tindak lanjut instansi di Eval Grand.',
      type: 'article',
    });
  }

  const primaryCategory = report.categories[0] || 'Laporan Publik';
  const regencyLabel =
    report.location.regency_display ||
    formatRegencyDisplayName(report.location.regency, report.location.type) ||
    report.location.provinsi;
  const locationPart = [report.location.jalan, report.location.kecamatan, regencyLabel]
    .filter(Boolean)
    .slice(0, 2)
    .join(', ');

  const title = locationPart
    ? `${primaryCategory} — ${locationPart} (${report.public_id})`
    : `${primaryCategory} (${report.public_id})`;
  const description = report.context.replace(/\s+/g, ' ').trim().slice(0, 200);
  const image = report.frame_media_urls[0] || null;

  return buildSeoMeta({
    title,
    description,
    image,
    type: 'article',
  });
}

export default function PublicReportThreadRoute() {
  const { report, notFound, error } = useLoaderData<typeof loader>();
  return <ReportThreadPage initialReport={report} notFound={notFound} error={error} />;
}
