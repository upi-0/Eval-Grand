import { useLoaderData } from 'react-router';
import type { LoaderFunctionArgs, MetaArgs } from 'react-router';
import { ApiError, publicApi } from '../lib/apiClient';
import { buildSeoMeta } from '../lib/seo';
import { AuthorityProfilePage } from '../pages/public/ScorecardPages';
import type { ScorecardAuthority } from '../types/api';

interface AuthorityScorecardLoaderData {
  authoritySlug: string;
  authority: ScorecardAuthority | null;
  notFound: boolean;
  error: string | null;
}

export async function loader({
  params,
}: LoaderFunctionArgs): Promise<AuthorityScorecardLoaderData> {
  const authoritySlug = params.authority_slug || '';
  if (!authoritySlug) {
    return { authoritySlug, authority: null, notFound: true, error: null };
  }

  try {
    const res = await publicApi.getScorecardAuthority(authoritySlug);
    return {
      authoritySlug,
      authority: res.authority,
      notFound: false,
      error: null,
    };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return {
        authoritySlug,
        authority: null,
        notFound: true,
        error: null,
      };
    }
    return {
      authoritySlug,
      authority: null,
      notFound: false,
      error: err instanceof ApiError ? err.message : 'Gagal memuat profil instansi.',
    };
  }
}

export function meta({ data, params }: MetaArgs) {
  const loaderData = data as AuthorityScorecardLoaderData | undefined;
  const auth = loaderData?.authority;
  const name = auth?.authority_name || params.authority_slug || 'Instansi';

  const description = auth
    ? `Profil akuntabilitas ${auth.authority_name}: ${auth.total_cases} kasus tertuju, ${Math.round(auth.substantive_rate)}% respon substantif, ${auth.overdue_count} overdue SLA.`
    : `Profil akuntabilitas publik dan daftar laporan warga yang dirutekan ke ${name}.`;

  return buildSeoMeta({
    title: `Scorecard ${name}`,
    description,
    type: 'website',
  });
}

export default function PublicScorecardAuthorityRoute() {
  const { authority, notFound, error } = useLoaderData<typeof loader>();
  return <AuthorityProfilePage authority={authority} notFound={notFound} error={error} />;
}
