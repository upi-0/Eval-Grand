import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ShieldCheck } from 'lucide-react';
import { formatRegencyFromSlug } from '../../lib/slugs';
import { useCore } from '../../store/coreStore';

export function AuditLogPage({ includeInternal = false }: { includeInternal?: boolean }) {
  const { regency } = useParams();
  const { state } = useCore();
  const [actionFilter, setActionFilter] = useState('');

  const logs = useMemo(() => {
    return state.auditLogs.filter((entry) => {
      if (!includeInternal && entry.internal_only) return false;
      if (regency && entry.regency_slug !== regency) return false;
      if (actionFilter && entry.action !== actionFilter) return false;
      return true;
    });
  }, [state.auditLogs, includeInternal, regency, actionFilter]);

  return (
    <div className={includeInternal ? 'eg-container-wide' : 'eg-container'} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {!includeInternal && (
        <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
          <Link to="/">Beranda</Link>
          {regency && (
            <>
              {' '}<span>›</span> <Link to={`/r/${regency}`}>{formatRegencyFromSlug(regency)}</Link>
            </>
          )}{' '}
          <span>›</span> <strong>Immutable Public Audit Log</strong>
        </nav>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 800 }}>
            {includeInternal ? 'Governance & Internal Audit Log' : 'Immutable Public Audit Log'}
          </h1>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
            <ShieldCheck size={14} strokeWidth={1.75} />
            Catatan bersifat append-only (tidak dapat diubah atau dihapus). Seluruh PII telah disamarkan.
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
            {logs.map((entry) => (
              <tr key={entry.id}>
                <td className="eg-mono" style={{ fontSize: 11.5, whiteSpace: 'nowrap', color: 'var(--color-text-secondary)' }}>
                  {new Date(entry.timestamp).toLocaleString('id-ID')}
                </td>
                <td>
                  <span className="eg-mono" style={{ fontSize: 11.5, fontWeight: 600 }}>
                    {entry.actor_role}
                  </span>
                  <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>{entry.actor_label}</div>
                </td>
                <td>
                  <span
                    className="eg-mono"
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      padding: '2px 7px',
                      borderRadius: 'var(--radius-inner)',
                      background: entry.action.includes('OVERDUE') || entry.action.includes('REJECT')
                        ? 'var(--eg-error-tint)'
                        : entry.action.includes('APPROVE') || entry.action.includes('RESOLVE')
                          ? 'var(--eg-success-tint)'
                          : 'var(--color-background-muted)',
                      color: entry.action.includes('OVERDUE') || entry.action.includes('REJECT')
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
                  <Link to={`/reports/${entry.report_id}`}>{entry.report_id}</Link>
                </td>
                <td style={{ fontSize: 12.5 }}>{entry.regency_name}</td>
                <td style={{ fontSize: 12.5, maxWidth: 420 }}>{entry.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
