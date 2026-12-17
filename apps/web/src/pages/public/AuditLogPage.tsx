import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ShieldCheck } from 'lucide-react';
import { ApiError, publicApi, verifierApi } from '../../lib/apiClient';
import { formatRegencyFromSlug } from '../../lib/slugs';
import type { AuditLogItem, VerifierAuditLogItem } from '../../types/api';

interface NormalizedAuditRow {
  id: string;
  occurred_at: string;
  actor_role: string;
  actor_label: string;
  action: string;
  report_id: string | null;
  report_public_id: string | null;
  regency_name: string | null;
  reason: string;
}

function normalizePublicRow(entry: AuditLogItem): NormalizedAuditRow {
  return {
    id: entry.id,
    occurred_at: entry.occurred_at,
    actor_role: entry.actor_role,
    actor_label: entry.actor_label,
    action: entry.action,
    report_id: entry.report_id,
    report_public_id: entry.report_public_id ?? null,
    regency_name: entry.regency_name ?? null,
    reason: entry.reason,
  };
}

function normalizeVerifierRow(entry: VerifierAuditLogItem): NormalizedAuditRow {
  return {
    id: entry.id,
    occurred_at: entry.occurredAt,
    actor_role: entry.actorRole,
    actor_label: entry.actorLabel,
    action: entry.action,
    report_id: entry.reportId,
    report_public_id: entry.report_public_id ?? null,
    regency_name: entry.regency_name ?? null,
    reason: entry.reason,
  };
}

export function AuditLogPage({ includeInternal = false }: { includeInternal?: boolean }) {
  const { regency } = useParams();
  const [rows, setRows] = useState<NormalizedAuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const request = includeInternal
      ? verifierApi.listFullAuditLog({ limit: 150 }).then((res) => res.items.map(normalizeVerifierRow))
      : publicApi
          .listAuditLog({ regency, limit: 100 })
          .then((res) => res.items.map(normalizePublicRow));

    request
      .then((normalized) => {
        if (!cancelled) {
          setRows(normalized);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Gagal memuat catatan audit log.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [includeInternal, regency]);

  const logs = useMemo(() => {
    if (!actionFilter) return rows;
    return rows.filter((entry) => entry.action === actionFilter);
  }, [rows, actionFilter]);

  return (
    <div
      className={includeInternal ? 'eg-container-wide' : 'eg-container'}
      style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
    >
      {!includeInternal && (
        <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
          <Link to="/">Beranda</Link>
          {regency && (
            <>
              {' '}
              <span>›</span> <Link to={`/r/${regency}`}>{formatRegencyFromSlug(regency)}</Link>
            </>
          )}{' '}
          <span>›</span> <strong>Immutable Public Audit Log</strong>
        </nav>
      )}

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 800 }}>
            {includeInternal ? 'Governance & Internal Audit Log' : 'Immutable Public Audit Log'}
          </h1>
          <div
            style={{
              fontSize: 13,
              color: 'var(--color-text-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              marginTop: 4,
            }}
          >
            <ShieldCheck size={14} strokeWidth={1.75} />
            Catatan bersifat append-only (tidak dapat diubah atau dihapus). Seluruh PII telah
            disamarkan.
          </div>
        </div>

        <select
          className="eg-select"
          style={{ width: 'auto' }}
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          aria-label="Filter aksi audit"
        >
          <option value="">Semua Aksi Tata Kelola</option>
          <option value="AUTO_PUBLISH">AUTO_PUBLISH</option>
          <option value="VERIFIER_APPROVE">VERIFIER_APPROVE</option>
          <option value="OPD_RESPONSE">OPD_RESPONSE</option>
          <option value="OPD_RESOLVE">OPD_RESOLVE</option>
          <option value="SLA_OVERDUE_ESCALATION">SLA_OVERDUE_ESCALATION</option>
          <option value="SLA_REOPENED_DISPUTE">SLA_REOPENED_DISPUTE</option>
          {includeInternal && <option value="REJECT">REJECT</option>}
        </select>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-element)',
            background: 'var(--eg-error-tint)',
            border: '1px solid var(--eg-error-border)',
            color: 'var(--eg-error-ink)',
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}

      <div className="eg-table-wrap">
        <table className="eg-table eg-table-compact">
          <thead>
            <tr>
              <th>Waktu (WIB)</th>
              <th>Aktor</th>
              <th>Aksi</th>
              <th>ID Kasus</th>
              <th>Wilayah</th>
              <th>Alasan / Keputusan</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td
                  colSpan={6}
                  className="eg-mono"
                  style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-muted)' }}
                >
                  Memuat catatan audit...
                </td>
              </tr>
            ) : logs.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-secondary)' }}
                >
                  Belum ada catatan audit yang cocok dengan filter saat ini.
                </td>
              </tr>
            ) : (
              logs.map((entry) => {
                const reportLinkTarget = entry.report_public_id || entry.report_id;
                return (
                  <tr key={entry.id}>
                    <td
                      className="eg-mono"
                      style={{
                        fontSize: 11.5,
                        whiteSpace: 'nowrap',
                        color: 'var(--color-text-secondary)',
                      }}
                    >
                      {new Date(entry.occurred_at).toLocaleString('id-ID')}
                    </td>
                    <td>
                      <span className="eg-mono" style={{ fontSize: 11.5, fontWeight: 600 }}>
                        {entry.actor_role}
                      </span>
                      <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
                        {entry.actor_label}
                      </div>
                    </td>
                    <td>
                      <span
                        className="eg-mono"
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: '2px 7px',
                          borderRadius: 'var(--radius-inner)',
                          background:
                            entry.action.includes('OVERDUE') || entry.action.includes('REJECT')
                              ? 'var(--eg-error-tint)'
                              : entry.action.includes('APPROVE') || entry.action.includes('RESOLVE')
                                ? 'var(--eg-success-tint)'
                                : 'var(--color-background-muted)',
                          color:
                            entry.action.includes('OVERDUE') || entry.action.includes('REJECT')
                              ? 'var(--eg-error-ink)'
                              : entry.action.includes('APPROVE') || entry.action.includes('RESOLVE')
                                ? 'var(--eg-success-ink)'
                                : 'var(--color-text-primary)',
                        }}
                      >
                        {entry.action}
                      </span>
                    </td>
                    <td className="eg-mono" style={{ fontSize: 12 }}>
                      {reportLinkTarget ? (
                        <Link to={`/reports/${reportLinkTarget}`}>{reportLinkTarget}</Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td style={{ fontSize: 12.5 }}>{entry.regency_name || '—'}</td>
                    <td style={{ fontSize: 12.5, maxWidth: 420 }}>{entry.reason}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
