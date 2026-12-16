import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { ReactionAuditResult } from '../../types/core';

interface ReactionAuditCalloutProps {
  audit: ReactionAuditResult;
  compact?: boolean;
}

export function ReactionAuditCallout({ audit, compact = false }: ReactionAuditCalloutProps) {
  const isOk = audit.is_substantive;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        borderLeft: `3px solid ${isOk ? 'var(--eg-teal-border)' : 'var(--eg-warning-border)'}`,
        background: isOk ? 'var(--eg-teal-tint)' : 'var(--eg-warning-tint)',
        padding: compact ? '8px 10px' : '10px 14px',
        borderRadius: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontWeight: 600,
          fontSize: 12.5,
          color: isOk ? 'var(--eg-teal-ink)' : 'var(--eg-warning-ink)',
        }}
      >
        {isOk ? (
          <CheckCircle2 size={14} strokeWidth={1.75} />
        ) : (
          <AlertTriangle size={14} strokeWidth={1.75} />
        )}
        <span>AI Reaction Quality Audit: {audit.label}</span>
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>{audit.explanation}</div>
      {!isOk && audit.missing_elements.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
          {audit.missing_elements.map((item) => (
            <span
              key={item}
              className="eg-mono"
              style={{
                fontSize: 11,
                padding: '2px 6px',
                borderRadius: 'var(--radius-inner)',
                background: 'var(--color-background-surface)',
                border: '1px solid var(--eg-warning-border)',
                color: 'var(--eg-warning-ink)',
              }}
            >
              Kurang: {item}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
