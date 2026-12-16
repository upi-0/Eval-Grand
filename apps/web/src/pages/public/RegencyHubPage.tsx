import React, { useMemo } from 'react';
import { Link, NavLink, useParams, useSearchParams } from 'react-router';
import { CivicReportCard } from '../../components/civic/CivicReportCard';
import { formatRegencyDisplayName, formatRegencyFromSlug } from '../../lib/slugs';
import { projectPublicCase } from '../../lib/visibility';
import { useCore } from '../../store/coreStore';

export function RegencyHubPage() {
  const { regency = 'kota-bandung' } = useParams();
  const { state } = useCore();
  const [searchParams, setSearchParams] = useSearchParams();

  const statusFilter = searchParams.get('status') || '';
  const sortMode = searchParams.get('sort') || 'priority';

  const regencyCases = useMemo(() => {
    return state.cases
      .filter(
        (c) =>
          c.regency_slug === regency &&
          c.payload.validations.second.publishing_decision === 'auto_publish',
      )
      .map(projectPublicCase);
  }, [state.cases, regency]);

  const firstLoc = regencyCases[0]?.location;
  const regencyDisplayName =
    formatRegencyDisplayName(firstLoc?.regency, firstLoc?.type) ||
    formatRegencyFromSlug(regency);
  const provinceMeta = firstLoc?.provinsi || '';
  const regencyTypeMeta = firstLoc?.type || (regency.startsWith('kabupaten-') ? 'KABUPATEN' : regency.startsWith('kota-') ? 'KOTA' : null);

  const needsEvidenceCount = useMemo(
    () =>
      state.cases.filter(
        (c) =>
          c.regency_slug === regency &&
          c.payload.validations.second.publishing_decision === 'needs_more_evidence',
      ).length,
    [state.cases, regency],
  );

  const kecamatans = useMemo(() => {
    const map = new Map<string, { slug: string; name: string; count: number; overdue: number }>();
    for (const c of regencyCases) {
      const name = c.location.kecamatan || 'Umum';
      if (!map.has(c.kecamatan_slug)) {
        map.set(c.kecamatan_slug, { slug: c.kecamatan_slug, name, count: 0, overdue: 0 });
      }
      const entry = map.get(c.kecamatan_slug)!;
      entry.count += 1;
      if (c.sla_status === 'overdue' || c.sla_status === 'disputed') entry.overdue += 1;
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [regencyCases]);

  const filtered = useMemo(() => {
    const list = regencyCases.filter((c) => {
      if (statusFilter && c.sla_status !== statusFilter) return false;
      return true;
    });
    if (sortMode === 'sla_due') {
      return [...list].sort(
        (a, b) => new Date(a.sla_deadline_at).getTime() - new Date(b.sla_deadline_at).getTime(),
      );
    }
    if (sortMode === 'newest') {
      return [...list].sort((a, b) => b.date.localeCompare(a.date));
    }
    return [...list].sort((a, b) => b.priority_score - a.priority_score);
  }, [regencyCases, statusFilter, sortMode]);

  const overdueCount = regencyCases.filter((c) => c.sla_status === 'overdue' || c.sla_status === 'disputed').length;
  const resolvedCount = regencyCases.filter((c) => c.sla_status === 'resolved').length;
  const normativeCount = regencyCases.filter((c) => c.sla_status === 'normative').length;

  return (
    <div className="eg-container" style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
        <Link to="/">Beranda</Link> <span>›</span> <strong>{regencyDisplayName}</strong>
      </nav>

      {/* Header & Flush Hairline KPI Strip */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            {regencyTypeMeta && (
              <span
                className="eg-mono"
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: 'var(--radius-inner)',
                  background: 'var(--color-accent-muted)',
                  color: 'var(--color-text-accent)',
                  letterSpacing: '0.04em',
                }}
              >
                {regencyTypeMeta}
              </span>
            )}
            {provinceMeta && (
              <span style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                Provinsi {provinceMeta}
              </span>
            )}
          </div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>Hub Akuntabilitas {regencyDisplayName}</h1>
          <div style={{ fontSize: 13.5, color: 'var(--color-text-secondary)', marginTop: 4 }}>
            Pantauan tervalidasi tingkat kabupaten/kota berdasarkan prioritas risiko dan kepatuhan SLA instansi.
          </div>
        </div>

        <div className="eg-kpi-strip">
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Laporan Terbit</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700 }}>{regencyCases.length}</div>
          </div>
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Overdue / Disanggah</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-error-ink)' }}>
              {overdueCount}
            </div>
          </div>
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Flag Respon Normatif</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-warning-ink)' }}>
              {normativeCount}
            </div>
          </div>
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Selesai Terverifikasi</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-success-ink)' }}>
              {resolvedCount}
            </div>
          </div>
        </div>

        {/* Regency-Scoped Sub-Nav Tabs */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', borderBottom: '1px solid var(--color-border)', paddingBottom: 8 }}>
          <NavLink to={`/r/${regency}`} end style={tabStyle}>
            Laporan Prioritas ({regencyCases.length})
          </NavLink>
          <NavLink to={`/r/${regency}/needs-evidence`} style={tabStyle}>
            Butuh Bukti ({needsEvidenceCount})
          </NavLink>
          <NavLink to={`/r/${regency}/scorecard`} style={tabStyle}>
            Scorecard SLA
          </NavLink>
          <NavLink to={`/r/${regency}/audit-log`} style={tabStyle}>
            Audit Log
          </NavLink>
        </div>
      </div>

      {/* Kecamatan Directory (Flush Hairline Strip) */}
      {kecamatans.length > 0 && (
        <section
          style={{
            paddingBottom: 14,
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--color-text-secondary)' }}>
            Direktori Kecamatan ({kecamatans.length})
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {kecamatans.map((k) => (
              <Link
                key={k.slug}
                to={`/r/${regency}/${k.slug}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 10px',
                  borderRadius: 'var(--radius-inner)',
                  border: '1px solid var(--color-border)',
                  background: 'transparent',
                  color: 'var(--color-text-primary)',
                  fontSize: 13,
                  fontWeight: 500,
                  textDecoration: 'none',
                }}
              >
                <span>{k.name}</span>
                <span className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
                  {k.count}
                </span>
                {k.overdue > 0 && (
                  <span
                    title={`${k.overdue} laporan overdue`}
                    style={{ width: 6, height: 6, borderRadius: 9999, background: 'var(--color-error)' }}
                  />
                )}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Filter & Sort Toolbar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="eg-select"
            style={{ width: 'auto' }}
            value={statusFilter}
            aria-label="Filter status SLA"
            onChange={(e) => {
              const next = new URLSearchParams(searchParams);
              if (e.target.value) next.set('status', e.target.value);
              else next.delete('status');
              setSearchParams(next);
            }}
          >
            <option value="">Semua Status SLA</option>
            <option value="overdue">Overdue / Unanswered</option>
            <option value="normative">Respon Normatif</option>
            <option value="on_track">On Track</option>
            <option value="resolved">Selesai</option>
            <option value="disputed">Disanggah</option>
          </select>

          <select
            className="eg-select"
            style={{ width: 'auto' }}
            value={sortMode}
            aria-label="Urutkan laporan"
            onChange={(e) => {
              const next = new URLSearchParams(searchParams);
              next.set('sort', e.target.value);
              setSearchParams(next);
            }}
          >
            <option value="priority">Urutkan: Prioritas AI (Default)</option>
            <option value="sla_due">Urutkan: Tenggat SLA Terdekat</option>
            <option value="newest">Urutkan: Tanggal Kejadian Terbaru</option>
          </select>
        </div>

        <span className="eg-mono" style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
          Menampilkan {filtered.length} laporan
        </span>
      </div>

      {/* StackOverflow-Style Flush Feed */}
      {filtered.length === 0 ? (
        <div
          style={{
            padding: '28px 0',
            borderTop: '1px solid var(--color-border)',
            borderBottom: '1px solid var(--color-border)',
            textAlign: 'center',
            color: 'var(--color-text-secondary)',
          }}
        >
          Belum ada laporan dengan filter tersebut di {regencyDisplayName}.
        </div>
      ) : (
        <div className="eg-ledger-list">
          {filtered.map((item) => (
            <CivicReportCard key={item.report_id} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}

function tabStyle({ isActive }: { isActive: boolean }): React.CSSProperties {
  return {
    padding: '6px 12px',
    borderRadius: 'var(--radius-inner)',
    fontSize: 13,
    fontWeight: 600,
    color: isActive ? 'var(--color-text-accent)' : 'var(--color-text-secondary)',
    background: isActive ? 'var(--color-accent-muted)' : 'transparent',
    textDecoration: 'none',
  };
}
