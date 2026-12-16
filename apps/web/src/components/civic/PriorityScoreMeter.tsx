import { ShieldCheck } from 'lucide-react';
import type { SecondValidatePriorityScores } from '../../types/core';

interface PriorityScoreMeterProps {
  score: number;
  breakdown?: SecondValidatePriorityScores;
  compact?: boolean;
}

export function PriorityScoreMeter({ score, breakdown, compact = false }: PriorityScoreMeterProps) {
  const pct = Math.round(Math.max(0, Math.min(1, score)) * 100);
  const urgency = breakdown?.urgency_impact ?? score;
  const evidence = breakdown?.evidence_completeness ?? score;
  const isCritical = score >= 0.78;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 4 : 8 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: 6 }}>
          <span
            className="eg-mono"
            style={{
              fontWeight: 700,
              fontSize: compact ? 15 : 26,
              lineHeight: 1.1,
              color: isCritical ? 'var(--eg-error-ink)' : 'var(--color-text-accent)',
            }}
          >
            {score.toFixed(2)}
          </span>
          <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
            Skor Prioritas
          </span>
        </div>
        {!compact && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 11.5,
              color: 'var(--eg-teal-ink)',
              fontWeight: 600,
            }}
          >
            <ShieldCheck size={13} strokeWidth={1.75} />
            Non-Viral
          </span>
        )}
      </div>

      {/* Sharp dual-segment bar: Urgency (65%) + Evidence (35%) */}
      <div
        aria-label={`Skor prioritas ${pct} persen`}
        style={{
          width: compact ? 104 : '100%',
          height: compact ? 4 : 4,
          borderRadius: 0,
          background: 'var(--color-background-muted)',
          overflow: 'hidden',
          display: 'flex',
        }}
      >
        <div
          style={{
            width: `${Math.round(urgency * 65)}%`,
            background: isCritical ? 'var(--color-error)' : 'var(--color-accent)',
          }}
        />
        <div
          style={{
            width: `${Math.round(evidence * 35)}%`,
            background: 'var(--eg-teal-raw)',
          }}
        />
      </div>

      {!compact && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--color-text-secondary)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Urgensi &amp; Dampak (65%)</span>
            <span className="eg-mono" style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>
              {urgency.toFixed(2)}
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Kelengkapan Bukti (35%)</span>
            <span className="eg-mono" style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>
              {evidence.toFixed(2)}
            </span>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--color-text-muted)', marginTop: 2 }}>
            Dihitung oleh Decision Model (Jev 1.14) tanpa metrik like/viralitas.
          </div>
        </div>
      )}
    </div>
  );
}
