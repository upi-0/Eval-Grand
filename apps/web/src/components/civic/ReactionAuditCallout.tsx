import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react';
import type {
  OfficialResponseItem,
  OpdOfficialResponseItem,
  ResponseAuditStatus,
} from '../../types/api';

export interface ReactionAuditFields {
  audit_status?: ResponseAuditStatus;
  audit_is_substantive?: boolean | null;
  audit_label?: string | null;
  audit_missing_elements?: string[] | null;
  audit_explanation?: string | null;
  auditStatus?: ResponseAuditStatus;
  auditIsSubstantive?: boolean | null;
  auditLabel?: string | null;
  auditMissingElements?: string[] | null;
  auditExplanation?: string | null;
}

interface ReactionAuditCalloutProps {
  response: OfficialResponseItem | OpdOfficialResponseItem | ReactionAuditFields;
  compact?: boolean;
}

export function ReactionAuditCallout({ response, compact = false }: ReactionAuditCalloutProps) {
  const r = response as ReactionAuditFields;
  const audit_status: ResponseAuditStatus = r.audit_status ?? r.auditStatus ?? 'pending';
  const audit_is_substantive = r.audit_is_substantive ?? r.auditIsSubstantive ?? null;
  const audit_label = r.audit_label ?? r.auditLabel ?? null;
  const audit_missing_elements = r.audit_missing_elements ?? r.auditMissingElements ?? [];
  const audit_explanation = r.audit_explanation ?? r.auditExplanation ?? null;

  if (audit_status === 'pending') {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          borderLeft: '3px solid var(--eg-info-border)',
          background: 'var(--eg-info-tint)',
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
            color: 'var(--eg-info-ink)',
          }}
        >
          <Clock size={14} strokeWidth={1.75} />
          <span>AI Reaction Quality Audit: Sedang Diaudit AI (Pending)</span>
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
          {audit_explanation ||
            'Tanggapan instansi telah dicatat dan sedang diaudit secara asinkron oleh AI untuk menilai substansi rencana aksi.'}
        </div>
      </div>
    );
  }

  if (audit_status === 'failed') {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          borderLeft: '3px solid var(--eg-error-border)',
          background: 'var(--eg-error-tint)',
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
            color: 'var(--eg-error-ink)',
          }}
        >
          <XCircle size={14} strokeWidth={1.75} />
          <span>AI Reaction Quality Audit: Audit AI Gagal Diproses</span>
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
          {audit_explanation ||
            'Terjadi kendala saat mengevaluasi tanggapan ini. Tim operator dapat meninjau ulang secara manual.'}
        </div>
      </div>
    );
  }

  const isOk = audit_is_substantive === true;
  const label =
    audit_label ||
    (isOk ? 'Respon Substantif Terverifikasi' : 'Respon Normatif — Butuh Rencana Aksi');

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
        <span>AI Reaction Quality Audit: {label}</span>
      </div>
      {audit_explanation && (
        <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
          {audit_explanation}
        </div>
      )}
      {!isOk && audit_missing_elements.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
          {audit_missing_elements.map((item) => (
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
