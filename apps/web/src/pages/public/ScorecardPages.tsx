import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Building2, Search } from 'lucide-react';
import { CivicReportCard } from '../../components/civic/CivicReportCard';
import { ApiError, publicApi } from '../../lib/apiClient';
import { formatRegencyFromSlug } from '../../lib/slugs';
import type { PublicReport, ScorecardAuthority } from '../../types/api';

export interface ScorecardPageProps {
  initialRows?: ScorecardAuthority[];
  error?: string | null;
}

export function ScorecardPage({ initialRows = [], error = null }: ScorecardPageProps) {
  const { regency } = useParams();
  const [q, setQ] = useState('');
  const [sortBy, setSortBy] = useState<'total' | 'substantive' | 'overdue'>('total');

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    const list = initialRows.filter((row) => {
      if (regency && row.regency_slugs.length > 0 && !row.regency_slugs.includes(regency)) {
        return false;
      }
      if (query && !row.authority_name.toLowerCase().includes(query)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'substantive') return b.substantive_rate - a.substantive_rate;
      if (sortBy === 'overdue') return b.overdue_count - a.overdue_count;
      return b.total_cases - a.total_cases;
    });
  }, [initialRows, regency, q, sortBy]);

  return (
    <div className="eg-container" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
        <Link to="/">Beranda</Link>
        {regency && (
          <>
            {' '}
            <span>›</span> <Link to={`/r/${regency}`}>{formatRegencyFromSlug(regency)}</Link>
          </>
        )}{' '}
        <span>›</span> <strong>Public SLA Scorecard</strong>
      </nav>

      {error && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-element)',
            background: 'var(--eg-warning-tint)',
            border: '1px solid var(--eg-warning-border)',
            color: 'var(--eg-warning-ink)',
            fontSize: 13,
          }}
        >
          Gagal memuat data scorecard: {error}
        </div>
      )}

      <div>
        <h1 style={{ fontSize: 24, fontWeight: 800 }}>Public SLA Scorecard &amp; Kinerja Instansi</h1>
        <p style={{ margin: '6px 0 0', fontSize: 13.5, color: 'var(--color-text-secondary)' }}>
          Perbandingan transparansi tindak lanjut OPD dan APH berdasarkan respon substantif, flag
          respon normatif, dan keterlambatan SLA.
        </p>
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 10,
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: 420 }}>
          <Search
            size={15}
            strokeWidth={1.75}
            style={{
              position: 'absolute',
              left: 11,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--color-text-muted)',
            }}
          />
          <input
            type="search"
            className="eg-input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nama instansi (mis. BPBD, DSDABM, Polrestabes)..."
            style={{ paddingLeft: 34 }}
          />
        </div>
        <select
          className="eg-select"
          style={{ width: 'auto' }}
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          aria-label="Urutkan scorecard"
        >
          <option value="total">Urutkan: Total Kasus Terbanyak</option>
          <option value="substantive">Urutkan: Respon Substantif Tertinggi</option>
          <option value="overdue">Urutkan: Overdue SLA Terbanyak</option>
        </select>
      </div>

      <div className="eg-table-wrap">
        <table className="eg-table">
          <thead>
            <tr>
              <th>Instansi (OPD / APH)</th>
              <th>Total Kasus</th>
              <th>Substantif (%)</th>
              <th>Respon Normatif</th>
              <th>Overdue SLA</th>
              <th>Median Respon</th>
              <th>Proporsi Kinerja</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => {
              const subPct = Math.round(
                (row.substantive_count / Math.max(1, row.total_cases)) * 100,
              );
              const normPct = Math.round(
                (row.normative_count / Math.max(1, row.total_cases)) * 100,
              );
              const overPct = Math.round(
                (row.overdue_count / Math.max(1, row.total_cases)) * 100,
              );
              return (
                <tr key={row.authority_slug}>
                  <td>
                    <Link
                      to={`/scorecard/${row.authority_slug}`}
                      style={{
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <Building2 size={14} strokeWidth={1.75} />
                      {row.authority_name}
                    </Link>
                  </td>
                  <td className="eg-mono" style={{ fontWeight: 600 }}>
                    {row.total_cases}
                  </td>
                  <td className="eg-mono" style={{ color: 'var(--eg-teal-ink)', fontWeight: 600 }}>
                    {Math.round(row.substantive_rate)}%
                  </td>
                  <td
                    className="eg-mono"
                    style={{
                      color:
                        row.normative_count > 0
                          ? 'var(--eg-warning-ink)'
                          : 'var(--color-text-secondary)',
                    }}
                  >
                    {row.normative_count}
                  </td>
                  <td
                    className="eg-mono"
                    style={{
                      color:
                        row.overdue_count > 0
                          ? 'var(--eg-error-ink)'
                          : 'var(--color-text-secondary)',
                      fontWeight: row.overdue_count > 0 ? 700 : 400,
                    }}
                  >
                    {row.overdue_count}
                  </td>
                  <td className="eg-mono">
                    {row.median_response_hours != null ? `${row.median_response_hours} jam` : '—'}
                  </td>
                  <td>
                    <div
                      title={`Substantif ${subPct}% · Normatif ${normPct}% · Overdue ${overPct}%`}
                      style={{
                        width: 110,
                        height: 8,
                        borderRadius: 9999,
                        background: 'var(--color-background-muted)',
                        overflow: 'hidden',
                        display: 'flex',
                      }}
                    >
                      <div style={{ width: `${subPct}%`, background: 'var(--color-success)' }} />
                      <div style={{ width: `${normPct}%`, background: 'var(--color-warning)' }} />
                      <div style={{ width: `${overPct}%`, background: 'var(--color-error)' }} />
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-secondary)' }}
                >
                  Tidak ada instansi yang cocok dengan pencarian.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export interface AuthorityProfilePageProps {
  authority?: ScorecardAuthority | null;
  notFound?: boolean;
  error?: string | null;
}

export function AuthorityProfilePage({
  authority = null,
  notFound = false,
  error = null,
}: AuthorityProfilePageProps) {
  const { authority_slug = '' } = useParams();
  const [assignedCases, setAssignedCases] = useState<PublicReport[]>([]);
  const [loadingCases, setLoadingCases] = useState(true);
  const [casesError, setCasesError] = useState<string | null>(null);

  useEffect(() => {
    if (!authority_slug || notFound) {
      setLoadingCases(false);
      return;
    }
    let cancelled = false;
    setLoadingCases(true);
    setCasesError(null);

    publicApi
      .listReports({ authority: authority_slug, limit: 100 })
      .then((res) => {
        if (!cancelled) {
          const matching = res.items.filter((r) =>
            r.authorities.some((a) => a.slug === authority_slug),
          );
          setAssignedCases([...matching].sort((a, b) => b.priority_score - a.priority_score));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setCasesError(
            err instanceof ApiError
              ? err.message
              : 'Gagal memuat daftar laporan publik untuk instansi ini.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingCases(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authority_slug, notFound]);

  if (notFound) {
    return (
      <div className="eg-container" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
          <Link to="/">Beranda</Link> <span>›</span> <Link to="/scorecard">Scorecard SLA</Link>{' '}
          <span>›</span> <strong>{authority_slug}</strong>
        </nav>
        <div
          style={{
            padding: '28px 0',
            borderTop: '1px solid var(--color-border)',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <h1 style={{ fontSize: 22, fontWeight: 700 }}>Instansi Tidak Ditemukan</h1>
          <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
            Profil scorecard untuk <code>{authority_slug}</code> tidak tersedia.
          </p>
          <div>
            <Link to="/scorecard" style={{ fontWeight: 600, fontSize: 13.5 }}>
              Kembali ke Public SLA Scorecard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="eg-container" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
        <Link to="/">Beranda</Link> <span>›</span> <Link to="/scorecard">Scorecard SLA</Link>{' '}
        <span>›</span> <strong>{authority?.authority_name || authority_slug}</strong>
      </nav>

      {error && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-element)',
            background: 'var(--eg-warning-tint)',
            border: '1px solid var(--eg-warning-border)',
            color: 'var(--eg-warning-ink)',
            fontSize: 13,
          }}
        >
          Gagal memuat profil scorecard: {error}
        </div>
      )}

      <div>
        <h1 style={{ fontSize: 24, fontWeight: 800 }}>
          {authority?.authority_name || authority_slug}
        </h1>
        <div style={{ fontSize: 13.5, color: 'var(--color-text-secondary)' }}>
          Profil akuntabilitas publik dan daftar laporan warga yang dirutekan ke instansi ini.
        </div>
      </div>

      {authority && (
        <div className="eg-kpi-strip">
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              Total Kasus Tertuju
            </div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700 }}>
              {authority.total_cases}
            </div>
          </div>
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              Respon Substantif
            </div>
            <div
              className="eg-mono"
              style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-teal-ink)' }}
            >
              {Math.round(authority.substantive_rate)}%
            </div>
          </div>
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Flag Normatif</div>
            <div
              className="eg-mono"
              style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-warning-ink)' }}
            >
              {authority.normative_count}
            </div>
          </div>
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Overdue SLA</div>
            <div
              className="eg-mono"
              style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-error-ink)' }}
            >
              {authority.overdue_count}
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ fontSize: 17, fontWeight: 700 }}>
          Daftar Kasus Publik ({loadingCases ? '…' : assignedCases.length})
        </h2>

        {casesError && (
          <div style={{ fontSize: 13, color: 'var(--eg-error-ink)' }}>{casesError}</div>
        )}

        {loadingCases ? (
          <div
            className="eg-mono"
            style={{
              padding: '20px 0',
              borderTop: '1px solid var(--color-border)',
              color: 'var(--color-text-muted)',
              fontSize: 12.5,
            }}
          >
            Memuat daftar laporan instansi...
          </div>
        ) : assignedCases.length === 0 ? (
          <div
            style={{
              padding: '24px 0',
              borderTop: '1px solid var(--color-border)',
              borderBottom: '1px solid var(--color-border)',
              textAlign: 'center',
              color: 'var(--color-text-secondary)',
            }}
          >
            Belum ada laporan publik terbit yang dirutekan ke instansi ini.
          </div>
        ) : (
          <div className="eg-ledger-list">
            {assignedCases.map((item) => (
              <CivicReportCard key={item.report_id} item={item} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
