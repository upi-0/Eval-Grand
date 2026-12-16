import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, RotateCcw, ShieldAlert } from 'lucide-react';
import type { SlaStatus } from '../../types/core';

interface PublicSLAClockProps {
  status: SlaStatus;
  deadlineIso: string;
  compact?: boolean;
  hideStatusText?: boolean;
}

function formatDurationDelta(deadlineIso: string): { isPast: boolean; label: string } {
  const diffMs = new Date(deadlineIso).getTime() - Date.now();
  const absMin = Math.max(1, Math.round(Math.abs(diffMs) / 60_000));
  const hours = Math.floor(absMin / 60);
  const mins = absMin % 60;
  const formatted = `${hours}j ${String(mins).padStart(2, '0')}m`;
  return {
    isPast: diffMs < 0,
    label: diffMs < 0 ? `+${formatted}` : formatted,
  };
}

export function PublicSLAClock({
  status,
  deadlineIso,
  compact = false,
  hideStatusText = false,
}: PublicSLAClockProps) {
  const delta = formatDurationDelta(deadlineIso);

  const config: Record<
    SlaStatus,
    {
      shortLabel: string;
      statusLabel: string;
      primaryReadout: string;
      ink: string;
      Icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
    }
  > = {
    on_track: {
      shortLabel: `On Track · ${delta.label}`,
      statusLabel: 'On Track',
      primaryReadout: delta.label,
      ink: 'var(--eg-success-ink)',
      Icon: Clock,
    },
    approaching: {
      shortLabel: `Mendekati Batas · ${delta.label}`,
      statusLabel: 'Mendekati Batas',
      primaryReadout: delta.label,
      ink: 'var(--eg-warning-ink)',
      Icon: Clock,
    },
    normative: {
      shortLabel: `Normatif · ${delta.label}`,
      statusLabel: 'Respon Normatif',
      primaryReadout: delta.label,
      ink: 'var(--eg-warning-ink)',
      Icon: AlertTriangle,
    },
    overdue: {
      shortLabel: `Overdue · ${delta.label}`,
      statusLabel: 'Overdue / Unanswered',
      primaryReadout: delta.label,
      ink: 'var(--eg-error-ink)',
      Icon: ShieldAlert,
    },
    resolved: {
      shortLabel: 'Selesai',
      statusLabel: 'Selesai · Terverifikasi',
      primaryReadout: 'SELESAI',
      ink: 'var(--eg-success-ink)',
      Icon: CheckCircle2,
    },
    disputed: {
      shortLabel: `Disanggah · ${delta.label}`,
      statusLabel: 'Disanggah · SLA Dibuka Ulang',
      primaryReadout: delta.label,
      ink: 'var(--eg-error-ink)',
      Icon: RotateCcw,
    },
  };

  const { shortLabel, statusLabel, primaryReadout, ink, Icon } = config[status];

  if (compact) {
    const compactDuration = status === 'resolved' ? 'Selesai' : delta.label;
    return (
      <span
        className="eg-mono"
        title={hideStatusText ? `${statusLabel}${status === 'resolved' ? '' : ` · ${delta.label}`}` : undefined}
        aria-label={`${statusLabel}${status === 'resolved' ? '' : ` ${delta.label}`}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          color: ink,
          fontSize: 11.5,
          fontWeight: 600,
          whiteSpace: 'nowrap',
        }}
      >
        <span
          title={statusLabel}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            flexShrink: 0,
          }}
        >
          <Icon size={13} strokeWidth={1.75} />
        </span>
        <span>{hideStatusText ? compactDuration : shortLabel}</span>
      </span>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div
        className="eg-mono"
        style={{
          fontSize: 24,
          fontWeight: 700,
          lineHeight: 1.15,
          color: ink,
          letterSpacing: '-0.02em',
        }}
      >
        {primaryReadout}
      </div>
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          color: ink,
          fontSize: 12.5,
          fontWeight: 600,
        }}
      >
        <Icon size={14} strokeWidth={1.75} />
        <span>{statusLabel}</span>
      </div>
      {status === 'normative' && (
        <span style={{ fontSize: 11.5, color: 'var(--eg-warning-ink)', marginTop: 2 }}>
          Timer SLA tetap berjalan — balasan instansi belum substantif.
        </span>
      )}
    </div>
  );
}
