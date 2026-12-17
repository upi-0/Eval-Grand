import React, { useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { CivicReportCard } from '../../components/civic/CivicReportCard';
import { formatRegencyDisplayName, formatRegencyFromSlug } from '../../lib/slugs';
import type { KecamatanReportsResponse } from '../../types/api';

export interface KecamatanFeedPageProps {
  initialData?: KecamatanReportsResponse | null;
  notFound?: boolean;
  error?: string | null;
}

export function KecamatanFeedPage({
  initialData = null,
  notFound = false,
  error = null,
}: KecamatanFeedPageProps) {
  const { regency = 'kota-bandung', kecamatan_name = 'cinambo' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedJalan = searchParams.get('jalan') || '';

  const kecCases = useMemo(() => {
    return [...(initialData?.reports ?? [])].sort((a, b) => b.priority_score - a.priority_score);
  }, [initialData]);

  const firstLoc = kecCases[0]?.location;
  const regencyName =
    initialData?.regency.display_name ||
    firstLoc?.regency_display ||
    formatRegencyDisplayName(firstLoc?.regency, firstLoc?.type) ||
    formatRegencyFromSlug(regency);
  const provName = firstLoc?.provinsi || '';
  const kecName =
    initialData?.kecamatan.name || firstLoc?.kecamatan || kecamatan_name.replace(/-/g, ' ');

  const roads = useMemo(() => {
    const set = new Set<string>();
    kecCases.forEach((c) => {
      if (c.location.jalan) set.add(c.location.jalan);
    });
    return Array.from(set);
  }, [kecCases]);

  const filtered = useMemo(() => {
    if (!selectedJalan) return kecCases;
    return kecCases.filter((c) => c.location.jalan === selectedJalan);
  }, [kecCases, selectedJalan]);

  return (
    <div className="eg-container" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
        <Link to="/">Beranda</Link> <span>›</span>{' '}
        <Link to={`/r/${regency}`}>{regencyName}</Link> <span>›</span>{' '}
        <strong>Kecamatan {kecName}</strong>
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
          Gagal memuat data kecamatan: {error}
        </div>
      )}

      <div>
        <h1 style={{ fontSize: 24, fontWeight: 800 }}>Laporan Kecamatan {kecName}</h1>
        <div style={{ fontSize: 13.5, color: 'var(--color-text-secondary)', marginTop: 4 }}>
          Koridor jalan dan insiden tervalidasi di wilayah Kecamatan {kecName},{' '}
          {[regencyName, provName].filter(Boolean).join(', ')}.
        </div>
      </div>

      {/* Road / Corridor Filter Chips */}
      {roads.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontWeight: 600 }}>
            Koridor Jalan:
          </span>
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete('jalan');
              setSearchParams(next);
            }}
            style={chipStyle(!selectedJalan)}
          >
            Semua Jalan
          </button>
          {roads.map((road) => (
            <button
              key={road}
              type="button"
              onClick={() => {
                const next = new URLSearchParams(searchParams);
                if (selectedJalan === road) next.delete('jalan');
                else next.set('jalan', road);
                setSearchParams(next);
              }}
              style={chipStyle(selectedJalan === road)}
            >
              {road}
            </button>
          ))}
        </div>
      )}

      {notFound || filtered.length === 0 ? (
        <div
          style={{
            padding: '28px 0',
            borderTop: '1px solid var(--color-border)',
            borderBottom: '1px solid var(--color-border)',
            textAlign: 'center',
            color: 'var(--color-text-secondary)',
          }}
        >
          {notFound
            ? `Kecamatan ${kecName} tidak ditemukan di ${regencyName}. `
            : `Belum ada laporan terbit di Kecamatan ${kecName}. `}
          <Link to={`/r/${regency}`}>Kembali ke {regencyName}</Link>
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

function chipStyle(active: boolean): React.CSSProperties {
  return {
    padding: '4px 10px',
    borderRadius: 'var(--radius-inner)',
    border: `1px solid ${active ? 'var(--color-accent)' : 'var(--color-border)'}`,
    background: active ? 'var(--color-accent-muted)' : 'transparent',
    color: active ? 'var(--color-text-accent)' : 'var(--color-text-primary)',
    fontSize: 12.5,
    fontWeight: active ? 600 : 500,
    cursor: 'pointer',
  };
}
