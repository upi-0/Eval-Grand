import { Link, useParams } from 'react-router';
import { NeedsEvidenceClusterCard } from '../../components/civic/NeedsEvidenceClusterCard';
import { formatRegencyFromSlug } from '../../lib/slugs';
import type { PublicReport } from '../../types/api';

export interface NeedsEvidencePageProps {
  initialItems?: PublicReport[];
  error?: string | null;
}

export function NeedsEvidencePage({
  initialItems = [],
  error = null,
}: NeedsEvidencePageProps) {
  const { regency } = useParams();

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
        <span>›</span> <strong>Butuh Bukti Tambahan</strong>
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
          Gagal memuat antrean butuh bukti: {error}
        </div>
      )}

      <div>
        <h1 style={{ fontSize: 24, fontWeight: 800 }}>
          Antrean Anonim &ldquo;Butuh Bukti Tambahan&rdquo;
        </h1>
        <p
          style={{
            margin: '6px 0 0',
            fontSize: 13.5,
            color: 'var(--color-text-secondary)',
            maxWidth: '72ch',
          }}
        >
          Laporan di bawah ini ditahan oleh Tiered Confidence Gate karena informasi lokasi, tanggal,
          atau bukti pendukung belum mencukupi untuk diterbitkan sebagai thread resmi. Bantu
          lengkapi fakta lapangan secara anonim.
        </p>
      </div>

      {initialItems.length === 0 ? (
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
          {initialItems.map((item) => (
            <NeedsEvidenceClusterCard key={item.report_id} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
