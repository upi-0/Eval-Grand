import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowRight, MapPin, Search, ShieldCheck } from 'lucide-react';
import { CategoryPill } from '../../components/civic/CategoryPill';
import { CivicReportCard } from '../../components/civic/CivicReportCard';
import { ApiError, publicApi } from '../../lib/apiClient';
import { formatRegencyDisplayName } from '../../lib/slugs';
import type {
  IncidentCategory,
  OverviewResponse,
  PublicReport,
  RegencyListItem,
} from '../../types/api';

const CATEGORIES: IncidentCategory[] = [
  'Banjir',
  'Bencana Alam',
  'Kerusakan Infrastruktur',
  'Kecelakaan',
  'Kriminalitas',
  'Sosial',
  'Lingkungan',
];

export interface LandingPageProps {
  initialOverview?: OverviewResponse | null;
  initialRegencies?: RegencyListItem[];
  initialError?: string | null;
}

export function LandingPage({
  initialOverview = null,
  initialRegencies = [],
  initialError = null,
}: LandingPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const q = (searchParams.get('q') || '').trim().toLowerCase();
  const selectedCategory = searchParams.get('category') || '';

  const [expandedReports, setExpandedReports] = useState<PublicReport[] | null>(null);
  const [loadingReports, setLoadingReports] = useState(false);
  const [reportsError, setReportsError] = useState<string | null>(null);

  const isFiltering = Boolean(q || selectedCategory);

  useEffect(() => {
    if (!isFiltering || expandedReports !== null) return;
    let cancelled = false;
    setLoadingReports(true);
    setReportsError(null);

    publicApi
      .listReports({ limit: 100 })
      .then((res) => {
        if (!cancelled) {
          setExpandedReports(res.items);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setReportsError(
            err instanceof ApiError
              ? err.message
              : 'Gagal memuat daftar laporan lengkap untuk pencarian.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingReports(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isFiltering, expandedReports]);

  const topReports = useMemo(() => {
    return [...(initialOverview?.top_reports ?? [])].sort(
      (a, b) => b.priority_score - a.priority_score,
    );
  }, [initialOverview]);

  const activeFeedSource = useMemo(() => {
    if (isFiltering && expandedReports !== null) {
      return [...expandedReports].sort((a, b) => b.priority_score - a.priority_score);
    }
    return topReports;
  }, [isFiltering, expandedReports, topReports]);

  const regencies = useMemo(() => {
    return [...initialRegencies].sort((a, b) => {
      if (a.slug === 'kota-bandung' || a.is_pilot !== b.is_pilot) {
        if (a.slug === 'kota-bandung') return -1;
        if (b.slug === 'kota-bandung') return 1;
        if (a.is_pilot !== b.is_pilot) return a.is_pilot ? -1 : 1;
      }
      return b.published_count - a.published_count;
    });
  }, [initialRegencies]);

  const filteredFeed = useMemo(() => {
    return activeFeedSource.filter((item) => {
      if (selectedCategory && !item.categories.includes(selectedCategory as IncidentCategory)) {
        return false;
      }
      if (q) {
        const regencyName =
          item.location.regency_display ||
          formatRegencyDisplayName(item.location.regency, item.location.type);
        const hay =
          `${item.context} ${regencyName} ${item.location.provinsi} ${item.location.kecamatan} ${item.location.jalan}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeFeedSource, q, selectedCategory]);

  const publishedTotal = initialOverview?.stats.publishedTotal ?? topReports.length;
  const overdueTotal =
    initialOverview?.stats.overdueTotal ??
    topReports.filter((c) => c.sla_status === 'overdue' || c.sla_status === 'disputed').length;
  const resolvedTotal =
    initialOverview?.stats.resolvedTotal ??
    topReports.filter((c) => c.sla_status === 'resolved').length;

  return (
    <div className="eg-container" style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
      {initialError && (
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
          Sebagian data awal gagal dimuat dari server API: {initialError}
        </div>
      )}

      {/* Asymmetric 7/5 Editorial Civic Hero with 1px Vertical Divider */}
      <section className="eg-hero-grid">
        <div className="eg-hero-left">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              className="eg-mono"
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                letterSpacing: '0.05em',
                color: 'var(--eg-teal-ink)',
                textTransform: 'uppercase',
              }}
            >
              Platform Akuntabilitas Publik Independen
            </span>
          </div>

          <h1
            style={{
              fontSize: 'clamp(28px, 3.4vw, 38px)',
              fontWeight: 800,
              lineHeight: 1.12,
              letterSpacing: '-0.025em',
            }}
          >
            Prioritas Berdasarkan Risiko &amp; Bukti — Bukan Viralitas Media Sosial.
          </h1>

          <p className="eg-prose" style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
            Eval Grand memvalidasi keluhan warga dari media sosial dengan AI Decision Model (Jev
            1.14), menyamarkan identitas pribadi (PII), dan mengaudit kecepatan serta substansi
            tindak lanjut Pemda dan APH secara terbuka.
          </p>

          {/* Search & Pilot Province Selector (Hairline-Structured — Zero Floating Card) */}
          <div
            style={{
              paddingTop: 14,
              borderTop: '1px solid var(--color-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ position: 'relative' }}>
              <Search
                size={16}
                strokeWidth={1.75}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--color-text-muted)',
                }}
              />
              <input
                type="search"
                className="eg-input"
                value={searchParams.get('q') || ''}
                onChange={(e) => {
                  const next = new URLSearchParams(searchParams);
                  if (e.target.value) next.set('q', e.target.value);
                  else next.delete('q');
                  setSearchParams(next);
                }}
                placeholder="Cari laporan berdasarkan jalan, kecamatan, kota/kabupaten, atau ringkasan kejadian..."
                style={{ paddingLeft: 36 }}
                aria-label="Cari laporan publik"
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  color: 'var(--color-text-secondary)',
                }}
              >
                Wilayah Kabupaten / Kota Aktif
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {regencies.map((reg) => {
                  const isPilot = reg.is_pilot || reg.slug === 'kota-bandung';
                  return (
                    <Link
                      key={reg.slug}
                      to={`/r/${reg.slug}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 7,
                        padding: '6px 10px',
                        borderRadius: 'var(--radius-inner)',
                        border: `1px solid ${isPilot ? 'var(--color-accent)' : 'var(--color-border)'}`,
                        background: isPilot ? 'var(--color-accent-muted)' : 'transparent',
                        color: 'var(--color-text-primary)',
                        fontSize: 13,
                        fontWeight: 600,
                        textDecoration: 'none',
                      }}
                    >
                      <MapPin size={13} strokeWidth={1.75} />
                      <span>{reg.display_name || reg.name}</span>
                      {isPilot && (
                        <span
                          className="eg-mono"
                          style={{
                            fontSize: 10,
                            padding: '1px 5px',
                            borderRadius: 'var(--radius-inner)',
                            background: 'var(--color-accent)',
                            color: 'var(--color-on-accent)',
                          }}
                        >
                          PILOT
                        </span>
                      )}
                      <span
                        className="eg-mono"
                        style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}
                      >
                        ({reg.published_count})
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 16,
                paddingTop: 10,
                borderTop: '1px solid var(--color-border)',
                fontSize: 12.5,
                fontWeight: 600,
              }}
            >
              <Link to="/scorecard">Scorecard SLA Instansi →</Link>
              <Link to="/needs-evidence">Antrean Butuh Bukti →</Link>
              <Link to="/audit-log">Immutable Audit Log →</Link>
            </div>
          </div>
        </div>

        {/* Right Column: Proof-First Live Civic Pulse (Flat Ledger) */}
        <aside className="eg-hero-right">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2
              style={{
                fontSize: 14,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Denyut Akuntabilitas Langsung
            </h2>
            <span
              className="eg-mono"
              style={{
                fontSize: 11,
                color: 'var(--eg-teal-ink)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontWeight: 600,
              }}
            >
              <ShieldCheck size={13} strokeWidth={1.75} />
              PRIORITY_SCORE
            </span>
          </div>

          <div className="eg-kpi-strip-3">
            <div className="eg-kpi-cell">
              <div style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>Laporan Aktif</div>
              <div className="eg-mono" style={{ fontSize: 20, fontWeight: 700 }}>
                {publishedTotal}
              </div>
            </div>
            <div className="eg-kpi-cell">
              <div style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>SLA Overdue</div>
              <div
                className="eg-mono"
                style={{ fontSize: 20, fontWeight: 700, color: 'var(--eg-error-ink)' }}
              >
                {overdueTotal}
              </div>
            </div>
            <div className="eg-kpi-cell">
              <div style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>Selesai</div>
              <div
                className="eg-mono"
                style={{ fontSize: 20, fontWeight: 700, color: 'var(--eg-teal-ink)' }}
              >
                {resolvedTotal}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                color: 'var(--color-text-secondary)',
              }}
            >
              3 Laporan Prioritas Tertinggi
            </div>
            <div className="eg-ledger-list">
              {topReports.slice(0, 3).map((item) => (
                <CivicReportCard key={item.report_id} item={item} compact />
              ))}
            </div>
          </div>
        </aside>
      </section>

      {/* Active Priority Feed (StackOverflow-Style Flush Ledger) */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 700 }}>Feed Laporan Tervalidasi</h2>
            <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
              Diurutkan berdasarkan skor urgensi &amp; kelengkapan bukti — metrik like disembunyikan
              secara permanen.
            </div>
          </div>
          <Link
            to="/r/kota-bandung"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontWeight: 600,
              fontSize: 13,
            }}
          >
            Buka Hub Kota Bandung <ArrowRight size={14} strokeWidth={1.75} />
          </Link>
        </div>

        {/* Category Filter Strip */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete('category');
              setSearchParams(next);
            }}
            style={{
              padding: '4px 10px',
              borderRadius: 'var(--radius-inner)',
              border: `1px solid ${!selectedCategory ? 'var(--color-accent)' : 'var(--color-border)'}`,
              background: !selectedCategory ? 'var(--color-accent-muted)' : 'transparent',
              color: !selectedCategory ? 'var(--color-text-accent)' : 'var(--color-text-secondary)',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Semua Kategori
          </button>
          {CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  if (active) next.delete('category');
                  else next.set('category', cat);
                  setSearchParams(next);
                }}
                style={{
                  padding: '3px 8px',
                  border: `1px solid ${active ? 'var(--color-accent)' : 'var(--color-border)'}`,
                  borderRadius: 'var(--radius-inner)',
                  background: active ? 'var(--color-accent-muted)' : 'transparent',
                  cursor: 'pointer',
                }}
              >
                <CategoryPill category={cat} />
              </button>
            );
          })}
          {loadingReports && (
            <span className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
              Memuat indeks laporan...
            </span>
          )}
        </div>

        {reportsError && (
          <div style={{ fontSize: 12.5, color: 'var(--eg-warning-ink)' }}>{reportsError}</div>
        )}

        {filteredFeed.length === 0 ? (
          <div
            style={{
              padding: '24px 0',
              borderTop: '1px solid var(--color-border)',
              borderBottom: '1px solid var(--color-border)',
              textAlign: 'center',
              color: 'var(--color-text-secondary)',
            }}
          >
            Tidak ada laporan tervalidasi yang cocok dengan filter saat ini.
          </div>
        ) : (
          <div className="eg-ledger-list">
            {filteredFeed.slice(0, isFiltering ? 25 : 10).map((item) => (
              <CivicReportCard key={item.report_id} item={item} />
            ))}
          </div>
        )}
      </section>

      {/* 3-Pillar Hairline Safeguard Strip */}
      <section
        style={{
          borderTop: '1px solid var(--color-border)',
          paddingTop: 24,
        }}
      >
        <div className="eg-3col-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span
              className="eg-mono"
              style={{ fontSize: 12, color: 'var(--eg-teal-ink)', fontWeight: 600 }}
            >
              01 / ANTI-NO VIRAL NO JUSTICE
            </span>
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>Prioritas Berbasis Risiko</h3>
            <p
              style={{
                margin: 0,
                fontSize: 13,
                color: 'var(--color-text-secondary)',
                lineHeight: 1.55,
              }}
            >
              Laporan warga dengan 2 likes tentang lubang jalan berbahaya tetap naik ke urutan
              teratas karena skor dihitung dari urgensi keselamatan (65%) dan kelengkapan bukti
              (35%).
            </p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span
              className="eg-mono"
              style={{ fontSize: 12, color: 'var(--eg-teal-ink)', fontWeight: 600 }}
            >
              02 / ANTI-TRIAL BY SOCIAL MEDIA
            </span>
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>Redaksi PII &amp; Gate Berjenjang</h3>
            <p
              style={{
                margin: 0,
                fontSize: 13,
                color: 'var(--color-text-secondary)',
                lineHeight: 1.55,
              }}
            >
              Identitas pelapor dan warga disamarkan otomatis. Kasus sensitif hukum wajib melalui
              Verifikator Independen dan dilindungi prinsip <em>Due Process of Law</em>.
            </p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span
              className="eg-mono"
              style={{ fontSize: 12, color: 'var(--eg-teal-ink)', fontWeight: 600 }}
            >
              03 / AUDIT REAKSI PEMERINTAH
            </span>
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>Public SLA &amp; Proof-of-Action</h3>
            <p
              style={{
                margin: 0,
                fontSize: 13,
                color: 'var(--color-text-secondary)',
                lineHeight: 1.55,
              }}
            >
              Balasan normatif/template ditandai AI sehingga timer SLA tetap berjalan hingga
              instansi melampirkan rencana aksi nyata atau bukti penyelesaian yang dapat disanggah
              warga.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
