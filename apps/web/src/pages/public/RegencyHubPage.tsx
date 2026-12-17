import React, { useMemo } from 'react';
import { Link, NavLink, useParams, useSearchParams } from 'react-router';
import { CivicReportCard } from '../../components/civic/CivicReportCard';
import {
  formatRegencyDisplayName,
  formatRegencyFromSlug,
  normalizeKecamatanSlug,
} from '../../lib/slugs';
import type {
  KecamatanListItem,
  PublicReport,
  RegencyDetailResponse,
} from '../../types/api';

export interface RegencyHubPageProps {
  regencyDetail?: RegencyDetailResponse | null;
  kecamatans?: KecamatanListItem[];
  reports?: PublicReport[];
  needsEvidenceCount?: number;
  notFound?: boolean;
  error?: string | null;
}

export function RegencyHubPage({
  regencyDetail = null,
  kecamatans: initialKecamatans = [],
  reports = [],
  needsEvidenceCount = 0,
  notFound = false,
  error = null,
}: RegencyHubPageProps) {
  const { regency = 'kota-bandung' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const statusFilter = searchParams.get('status') || '';
  const sortMode = searchParams.get('sort') || 'priority';

  const firstLoc = reports[0]?.location;
  const regencyDisplayName =
    regencyDetail?.regency.display_name ||
    firstLoc?.regency_display ||
    formatRegencyDisplayName(firstLoc?.regency, firstLoc?.type) ||
    formatRegencyFromSlug(regency);
  const provinceMeta = firstLoc?.provinsi || '';
  const regencyTypeMeta =
    regencyDetail?.regency.regency_type ||
    firstLoc?.type ||
    (regency.startsWith('kabupaten-')
      ? 'KABUPATEN'
      : regency.startsWith('kota-')
        ? 'KOTA'
        : null);

  const kecamatans = useMemo(() => {
    const overdueByKec = new Map<string, number>();
    for (const c of reports) {
      const kecSlug = c.location.kecamatan_slug || normalizeKecamatanSlug(c.location.kecamatan);
      if (c.sla_status === 'overdue' || c.sla_status === 'disputed') {
        overdueByKec.set(kecSlug, (overdueByKec.get(kecSlug) ?? 0) + 1);
      }
    }

    if (initialKecamatans.length > 0) {
      return [...initialKecamatans]
        .map((k) => ({
          slug: k.slug,
          name: k.name,
          count: k.publishedCount,
          overdue: overdueByKec.get(k.slug) ?? 0,
        }))
        .sort((a, b) => b.count - a.count);
    }

    const map = new Map<string, { slug: string; name: string; count: number; overdue: number }>();
    for (const c of reports) {
      const name = c.location.kecamatan || 'Umum';
      const slug = c.location.kecamatan_slug || normalizeKecamatanSlug(name);
      if (!map.has(slug)) {
        map.set(slug, { slug, name, count: 0, overdue: 0 });
      }
      const entry = map.get(slug)!;
      entry.count += 1;
      if (c.sla_status === 'overdue' || c.sla_status === 'disputed') entry.overdue += 1;
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [initialKecamatans, reports]);

  const filtered = useMemo(() => {
    const list = reports.filter((c) => {
      if (statusFilter && c.sla_status !== statusFilter) return false;
      return true;
    });
    if (sortMode === 'sla_due') {
      return [...list].sort((a, b) => {
        const aTime = a.sla_deadline_at ? new Date(a.sla_deadline_at).getTime() : Number.MAX_SAFE_INTEGER;
        const bTime = b.sla_deadline_at ? new Date(b.sla_deadline_at).getTime() : Number.MAX_SAFE_INTEGER;
        return aTime - bTime;
      });
    }
    if (sortMode === 'newest') {
      return [...list].sort((a, b) =>
        (b.incident_date || b.created_at).localeCompare(a.incident_date || a.created_at),
      );
    }
    return [...list].sort((a, b) => b.priority_score - a.priority_score);
  }, [reports, statusFilter, sortMode]);

  const overdueCount = reports.filter(
    (c) => c.sla_status === 'overdue' || c.sla_status === 'disputed',
  ).length;
  const resolvedCount = reports.filter((c) => c.sla_status === 'resolved').length;
  const normativeCount = reports.filter((c) => c.sla_status === 'normative').length;

  if (notFound) {
    return (
      <div className="eg-container" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
          <Link to="/">Beranda</Link> <span>›</span> <strong>{formatRegencyFromSlug(regency)}</strong>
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
          <h1 style={{ fontSize: 22, fontWeight: 700 }}>Wilayah Tidak Ditemukan</h1>
          <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
            Wilayah <code>{regency}</code> belum terdaftar dalam cakupan Eval Grand.
          </p>
          <div>
            <Link to="/" style={{ fontWeight: 600, fontSize: 13.5 }}>
              Kembali ke Beranda
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="eg-container" style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
        <Link to="/">Beranda</Link> <span>›</span> <strong>{regencyDisplayName}</strong>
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
          Sebagian data wilayah gagal dimuat: {error}
        </div>
      )}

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
            Pantauan tervalidasi tingkat kabupaten/kota berdasarkan prioritas risiko dan kepatuhan
            SLA instansi.
          </div>
        </div>

        <div className="eg-kpi-strip">
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Laporan Terbit</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700 }}>
              {reports.length}
            </div>
          </div>
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              Overdue / Disanggah
            </div>
            <div
              className="eg-mono"
              style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-error-ink)' }}
            >
              {overdueCount}
            </div>
          </div>
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              Flag Respon Normatif
            </div>
            <div
              className="eg-mono"
              style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-warning-ink)' }}
            >
              {normativeCount}
            </div>
          </div>
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              Selesai Terverifikasi
            </div>
            <div
              className="eg-mono"
              style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-success-ink)' }}
            >
              {resolvedCount}
            </div>
          </div>
        </div>

        {/* Regency-Scoped Sub-Nav Tabs */}
        <div
          style={{
            display: 'flex',
            gap: 6,
            flexWrap: 'wrap',
            borderBottom: '1px solid var(--color-border)',
            paddingBottom: 8,
          }}
        >
          <NavLink to={`/r/${regency}`} end style={tabStyle}>
            Laporan Prioritas ({reports.length})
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
          <div
            style={{
              fontSize: 11.5,
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: 'var(--color-text-secondary)',
            }}
          >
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
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 9999,
                      background: 'var(--color-error)',
                    }}
                  />
                )}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Filter & Sort Toolbar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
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
