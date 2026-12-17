import { Link } from 'react-router';
import { Building2, MapPin, Scale } from 'lucide-react';
import { formatRegencyDisplayName } from '../../lib/slugs';
import type { PublicReport } from '../../types/api';
import { CategoryPill } from './CategoryPill';
import { PIIRedactedText } from './PIIRedactedText';
import { PublicSLAClock } from './PublicSLAClock';

interface CivicReportCardProps {
  item: PublicReport;
  compact?: boolean;
}

export function CivicReportCard({ item, compact = false }: CivicReportCardProps) {
  const isOverdue = item.sla_status === 'overdue' || item.sla_status === 'disputed';
  const isNormative = item.sla_status === 'normative';
  const isHighPriority = item.priority_score >= 0.78;
  const isSensitive = item.sensitivity_tier === 'sensitive_legal';

  const leftEdgeColor =
    isOverdue || isHighPriority
      ? 'var(--color-error)'
      : isNormative
        ? 'var(--color-warning)'
        : isSensitive
          ? 'var(--color-info)'
          : 'transparent';

  const regencyLabel =
    item.location.regency_display ||
    formatRegencyDisplayName(item.location.regency, item.location.type);
  const primaryCategory = item.categories[0] || 'Lainnya';
  const headline = item.location.jalan
    ? `${primaryCategory} — ${item.location.jalan}, ${item.location.kecamatan || regencyLabel || item.location.provinsi}`
    : `${primaryCategory} — ${item.location.kecamatan || regencyLabel || item.location.provinsi}`;

  const insetAccent = leftEdgeColor !== 'transparent' ? `inset 3px 0 0 ${leftEdgeColor}` : undefined;

  if (compact) {
    return (
      <article
        className="eg-ledger-row"
        style={{
          boxShadow: insetAccent,
          padding: '12px 10px 12px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span
            className="eg-mono"
            style={{
              fontSize: 13,
              fontWeight: 700,
              color: isHighPriority ? 'var(--eg-error-ink)' : 'var(--color-text-accent)',
            }}
          >
            {item.priority_score.toFixed(2)}{' '}
            <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--color-text-muted)' }}>
              prioritas
            </span>
          </span>
          <PublicSLAClock
            status={item.sla_status}
            deadlineIso={item.sla_deadline_at}
            compact
            hideStatusText
          />
        </div>

        <Link
          to={`/reports/${item.report_id}`}
          style={{
            color: 'var(--color-text-primary)',
            fontWeight: 700,
            fontSize: 13.5,
            lineHeight: 1.35,
            textDecoration: 'none',
          }}
        >
          {headline}
        </Link>

        <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', lineHeight: 1.45 }}>
          <PIIRedactedText text={item.context} clampLines={2} />
        </div>
      </article>
    );
  }

  return (
    <article
      className="eg-ledger-row eg-post-summary"
      style={{
        boxShadow: insetAccent,
      }}
    >
      {/* Left StackOverflow-style Stats Column */}
      <div className="eg-post-stats">
        <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: 5 }}>
          <span
            className="eg-mono"
            style={{
              fontSize: 16,
              fontWeight: 700,
              color: isHighPriority ? 'var(--eg-error-ink)' : 'var(--color-text-primary)',
            }}
          >
            {item.priority_score.toFixed(2)}
          </span>
          <span style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>prioritas</span>
        </div>

        <PublicSLAClock
          status={item.sla_status}
          deadlineIso={item.sla_deadline_at}
          compact
          hideStatusText
        />

        <div className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
          {item.official_responses.length} tanggapan
        </div>
      </div>

      {/* Right Summary Column */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Link
            to={`/reports/${item.report_id}`}
            className="eg-heading"
            style={{
              fontSize: 15.5,
              fontWeight: 700,
              lineHeight: 1.35,
              color: 'var(--color-text-accent)',
            }}
          >
            {headline}
          </Link>
          {isSensitive && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 11,
                fontWeight: 600,
                color: 'var(--eg-info-ink)',
              }}
            >
              <Scale size={12} strokeWidth={1.75} />
              Due Process
            </span>
          )}
        </div>

        <div style={{ fontSize: 13.5, lineHeight: 1.55, color: 'var(--color-text-secondary)' }}>
          <PIIRedactedText text={item.context} clampLines={2} />
        </div>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            marginTop: 2,
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            {item.categories.slice(0, 3).map((cat) => (
              <CategoryPill key={cat} category={cat} />
            ))}
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 10,
              fontSize: 12,
              color: 'var(--color-text-muted)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <MapPin size={12} strokeWidth={1.75} />
              {[item.location.kecamatan, regencyLabel || item.location.provinsi]
                .filter(Boolean)
                .join(', ') || 'Wilayah Pilot'}
            </span>
            {item.authorities[0] && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  maxWidth: 240,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={item.authorities[0].name}
              >
                <Building2 size={12} strokeWidth={1.75} />
                {item.authorities[0].name}
              </span>
            )}
            <span className="eg-mono">{item.incident_date || '—'}</span>
          </div>
        </div>
      </div>
    </article>
  );
}
