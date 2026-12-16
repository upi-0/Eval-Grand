import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowRight, MapPin, Search, ShieldCheck } from 'lucide-react';
import { CategoryPill } from '../../components/civic/CategoryPill';
import { CivicReportCard } from '../../components/civic/CivicReportCard';
import { formatRegencyDisplayName } from '../../lib/slugs';
import { projectPublicCase } from '../../lib/visibility';
import { useCore } from '../../store/coreStore';
import type { IncidentCategory } from '../../types/core';

const CATEGORIES: IncidentCategory[] = [
  'Banjir',
  'Bencana Alam',
  'Kerusakan Infrastruktur',
  'Kecelakaan',
  'Kriminalitas',
  'Sosial',
  'Lingkungan',
];

export function LandingPage() {
  const { state, scorecardRows } = useCore();
  const [searchParams, setSearchParams] = useSearchParams();
  const q = (searchParams.get('q') || '').trim().toLowerCase();
  const selectedCategory = searchParams.get('category') || '';

  const publishedCases = useMemo(() => {
    return state.cases
      .filter((c) => c.payload.validations.second.publishing_decision === 'auto_publish')
      .map(projectPublicCase)
      .sort((a, b) => b.priority_score - a.priority_score);
  }, [state.cases]);

  const regencies = useMemo(() => {
    const map = new Map<string, { slug: string; name: string; provinsi: string; count: number; overdue: number }>();
    for (const c of publishedCases) {
      if (!c.regency_slug || c.regency_slug === 'lainnya') continue;
      const name = formatRegencyDisplayName(c.location.regency, c.location.type);
      if (!name) continue;
      if (!map.has(c.regency_slug)) {
        map.set(c.regency_slug, {
          slug: c.regency_slug,
          name,
          provinsi: c.location.provinsi || '',
          count: 0,
          overdue: 0,
        });
      }
      const entry = map.get(c.regency_slug)!;
      entry.count += 1;
      if (c.sla_status === 'overdue' || c.sla_status === 'disputed') entry.overdue += 1;
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.slug === 'kota-bandung') return -1;
      if (b.slug === 'kota-bandung') return 1;
      return b.count - a.count;
    });
  }, [publishedCases]);

  const filteredFeed = useMemo(() => {
    return publishedCases.filter((item) => {
      if (selectedCategory && !item.category.includes(selectedCategory as IncidentCategory)) {
        return false;
      }
      if (q) {
        const regencyName = formatRegencyDisplayName(item.location.regency, item.location.type);
        const hay = `${item.context} ${regencyName} ${item.location.provinsi} ${item.location.kecamatan} ${item.location.jalan}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [publishedCases, q, selectedCategory]);

  const overdueCount = publishedCases.filter((c) => c.sla_status === 'overdue' || c.sla_status === 'disputed').length;
  const avgSubstantive =
    scorecardRows.length > 0
      ? Math.round(scorecardRows.reduce((acc, r) => acc + r.substantive_rate, 0) / scorecardRows.length)
      : 0;

  return (
    <div className="eg-container" style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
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
            Eval Grand memvalidasi keluhan warga dari media sosial dengan AI Decision Model (Jev 1.14), menyamarkan
            identitas pribadi (PII), dan mengaudit kecepatan serta substansi tindak lanjut Pemda dan APH secara terbuka.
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
              <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--color-text-secondary)' }}>
                Wilayah Kabupaten / Kota Aktif
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {regencies.map((reg) => (
                  <Link
                    key={reg.slug}
                    to={`/r/${reg.slug}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 7,
                      padding: '6px 10px',
                      borderRadius: 'var(--radius-inner)',
                      border: `1px solid ${reg.slug === 'kota-bandung' ? 'var(--color-accent)' : 'var(--color-border)'}`,
                      background: reg.slug === 'kota-bandung' ? 'var(--color-accent-muted)' : 'transparent',
                      color: 'var(--color-text-primary)',
                      fontSize: 13,
                      fontWeight: 600,
                      textDecoration: 'none',
                    }}
                  >
                    <MapPin size={13} strokeWidth={1.75} />
                    <span>{reg.name}</span>
                    {reg.slug === 'kota-bandung' && (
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
                    <span className="eg-mono" style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                      ({reg.count})
                    </span>
                  </Link>
                ))}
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
            <h2 style={{ fontSize: 14, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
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
                {publishedCases.length}
              </div>
            </div>
            <div className="eg-kpi-cell">
              <div style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>SLA Overdue</div>
              <div className="eg-mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--eg-error-ink)' }}>
                {overdueCount}
              </div>
            </div>
            <div className="eg-kpi-cell">
              <div style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>Substantif</div>
              <div className="eg-mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--eg-teal-ink)' }}>
                {avgSubstantive}%
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--color-text-secondary)' }}>
              3 Laporan Prioritas Tertinggi
            </div>
            <div className="eg-ledger-list">
              {publishedCases.slice(0, 3).map((item) => (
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
              Diurutkan berdasarkan skor urgensi &amp; kelengkapan bukti — metrik like disembunyikan secara permanen.
            </div>
          </div>
          <Link
            to="/r/kota-bandung"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 600, fontSize: 13 }}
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
        </div>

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
            {filteredFeed.slice(0, 10).map((item) => (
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
            <span className="eg-mono" style={{ fontSize: 12, color: 'var(--eg-teal-ink)', fontWeight: 600 }}>
              01 / ANTI-NO VIRAL NO JUSTICE
            </span>
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>Prioritas Berbasis Risiko</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.55 }}>
              Laporan warga dengan 2 likes tentang lubang jalan berbahaya tetap naik ke urutan teratas karena skor
              dihitung dari urgensi keselamatan (65%) dan kelengkapan bukti (35%).
            </p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="eg-mono" style={{ fontSize: 12, color: 'var(--eg-teal-ink)', fontWeight: 600 }}>
              02 / ANTI-TRIAL BY SOCIAL MEDIA
            </span>
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>Redaksi PII &amp; Gate Berjenjang</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.55 }}>
              Identitas pelapor dan warga disamarkan otomatis. Kasus sensitif hukum wajib melalui Verifikator
              Independen dan dilindungi prinsip <em>Due Process of Law</em>.
            </p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="eg-mono" style={{ fontSize: 12, color: 'var(--eg-teal-ink)', fontWeight: 600 }}>
              03 / AUDIT REAKSI PEMERINTAH
            </span>
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>Public SLA &amp; Proof-of-Action</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.55 }}>
              Balasan normatif/template ditandai AI sehingga timer SLA tetap berjalan hingga instansi melampirkan
              rencana aksi nyata atau bukti penyelesaian yang dapat disanggah warga.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
