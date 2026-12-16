import React, { useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { CivicReportCard } from '../../components/civic/CivicReportCard';
import { formatRegencyDisplayName, formatRegencyFromSlug } from '../../lib/slugs';
import { projectPublicCase } from '../../lib/visibility';
import { useCore } from '../../store/coreStore';

export function KecamatanFeedPage() {
  const { regency = 'kota-bandung', kecamatan_name = 'cinambo' } = useParams();
  const { state } = useCore();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedJalan = searchParams.get('jalan') || '';

  const kecCases = useMemo(() => {
    return state.cases
      .filter(
        (c) =>
          c.regency_slug === regency &&
          c.kecamatan_slug === kecamatan_name &&
          c.payload.validations.second.publishing_decision === 'auto_publish',
      )
      .map(projectPublicCase)
      .sort((a, b) => b.priority_score - a.priority_score);
  }, [state.cases, regency, kecamatan_name]);

  const firstLoc = kecCases[0]?.location;
  const regencyName =
    formatRegencyDisplayName(firstLoc?.regency, firstLoc?.type) ||
    formatRegencyFromSlug(regency);
  const provName = firstLoc?.provinsi || '';
  const kecName = firstLoc?.kecamatan || kecamatan_name.replace(/-/g, ' ');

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
        <Link to={`/r/${regency}`}>{regencyName}</Link> <span>›</span> <strong>Kecamatan {kecName}</strong>
      </nav>

      <div>
        <h1 style={{ fontSize: 24, fontWeight: 800 }}>Laporan Kecamatan {kecName}</h1>
        <div style={{ fontSize: 13.5, color: 'var(--color-text-secondary)', marginTop: 4 }}>
          Koridor jalan dan insiden tervalidasi di wilayah Kecamatan {kecName}, {[regencyName, provName].filter(Boolean).join(', ')}.
        </div>
      </div>

      {/* Road / Corridor Filter Chips */}
      {roads.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontWeight: 600 }}>Koridor Jalan:</span>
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
          Belum ada laporan terbit di Kecamatan {kecName}. <Link to={`/r/${regency}`}>Kembali ke {regencyName}</Link>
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
