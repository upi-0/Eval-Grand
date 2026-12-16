import { useMemo } from 'react';
import { Link, useParams } from 'react-router';
import { NeedsEvidenceClusterCard } from '../../components/civic/NeedsEvidenceClusterCard';
import { formatRegencyFromSlug } from '../../lib/slugs';
import { projectPublicCase } from '../../lib/visibility';
import { useCore } from '../../store/coreStore';

export function NeedsEvidencePage() {
  const { regency } = useParams();
  const { state } = useCore();

  const items = useMemo(() => {
    return state.cases
      .filter((c) => {
        if (c.payload.validations.second.publishing_decision !== 'needs_more_evidence') return false;
        if (regency && c.regency_slug !== regency) return false;
        return true;
      })
      .map(projectPublicCase);
  }, [state.cases, regency]);

  return (
    <div className="eg-container" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
        <Link to="/">Beranda</Link>
        {regency && (
          <>
            {' '}<span>›</span> <Link to={`/r/${regency}`}>{formatRegencyFromSlug(regency)}</Link>
          </>
        )}{' '}
        <span>›</span> <strong>Butuh Bukti Tambahan</strong>
      </nav>

      <div>
        <h1 style={{ fontSize: 24, fontWeight: 800 }}>
          Antrean Anonim &ldquo;Butuh Bukti Tambahan&rdquo;
        </h1>
        <p style={{ margin: '6px 0 0', fontSize: 13.5, color: 'var(--color-text-secondary)', maxWidth: '72ch' }}>
          Laporan di bawah ini ditahan oleh Tiered Confidence Gate karena informasi lokasi, tanggal, atau bukti
          pendukung belum mencukupi untuk diterbitkan sebagai thread resmi. Bantu lengkapi fakta lapangan secara anonim.
        </p>
      </div>

      {items.length === 0 ? (
        <div
          style={{
            padding: '28px 0',
            borderTop: '1px solid var(--color-border)',
            borderBottom: '1px solid var(--color-border)',
            textAlign: 'center',
            color: 'var(--color-text-secondary)',
          }}
        >
          Belum ada laporan yang membutuhkan bukti tambahan untuk wilayah ini saat ini.
        </div>
      ) : (
        <div className="eg-ledger-list">
          {items.map((item) => (
            <NeedsEvidenceClusterCard key={item.report_id} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
