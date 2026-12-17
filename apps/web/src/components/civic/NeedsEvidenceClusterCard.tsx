import { useNavigate } from 'react-router';
import { Button } from '@astryxdesign/core/Button';
import { FileQuestion, MapPin } from 'lucide-react';
import { formatRegencyDisplayName } from '../../lib/slugs';
import type { PublicReport } from '../../types/api';
import { CategoryPill } from './CategoryPill';

export function NeedsEvidenceClusterCard({ item }: { item: PublicReport }) {
  const navigate = useNavigate();
  const regencyLabel =
    item.location.regency_display ||
    formatRegencyDisplayName(item.location.regency, item.location.type);

  return (
    <article
      className="eg-ledger-row"
      style={{
        boxShadow: 'inset 3px 0 0 var(--color-warning)',
        padding: '16px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12.5,
            color: 'var(--color-text-secondary)',
          }}
        >
          <MapPin size={14} strokeWidth={1.75} />
          <strong style={{ color: 'var(--color-text-primary)' }}>
            {regencyLabel || item.location.provinsi || 'Lokasi Belum Terkonfirmasi'}
          </strong>
          {item.location.kecamatan && <span>› {item.location.kecamatan}</span>}
        </div>
        <span
          className="eg-mono"
          style={{
            fontSize: 11.5,
            color: 'var(--eg-warning-ink)',
            fontWeight: 600,
          }}
        >
          Antrean Anonim · Butuh Bukti
        </span>
      </div>

      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: 'var(--color-text-primary)' }}>
        {item.context}
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <span
          style={{
            fontSize: 12,
            color: 'var(--color-text-secondary)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <FileQuestion size={13} strokeWidth={1.75} />
          Bukti dibutuhkan:
        </span>
        {(item.missing_evidence_hints || []).map((hint, idx) => (
          <span
            key={hint}
            className="eg-mono"
            style={{ fontSize: 12, color: 'var(--color-text-primary)', fontWeight: 500 }}
          >
            {idx > 0 && (
              <span style={{ color: 'var(--color-text-muted)', marginRight: 8 }}>·</span>
            )}
            {hint}
          </span>
        ))}
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          paddingTop: 4,
        }}
      >
        <div style={{ display: 'flex', gap: 10 }}>
          {item.categories.slice(0, 2).map((cat) => (
            <CategoryPill key={cat} category={cat} />
          ))}
        </div>
        <Button
          label="Kontribusi Bukti"
          variant="primary"
          size="sm"
          onClick={() => navigate(`/needs-evidence/${item.report_id}/contribute`)}
        />
      </div>
    </article>
  );
}
