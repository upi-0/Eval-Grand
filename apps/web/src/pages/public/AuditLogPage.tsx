import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Pause, Play, ShieldCheck } from 'lucide-react';
import { ApiError, adminApi, publicApi, verifierApi } from '../../lib/apiClient';
import { formatRegencyFromSlug } from '../../lib/slugs';
import type { AuditLogItem, VerifierAuditLogItem } from '../../types/api';

const POLL_INTERVAL_MS = 3000;
const NEW_ROW_HIGHLIGHT_MS = 2000;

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

export function AuditLogPage({
  includeInternal = false,
  consoleScope = 'verifier',
}: {
  includeInternal?: boolean;
  consoleScope?: 'verifier' | 'admin';
}) {
  const { regency } = useParams();
  const pageLimit = includeInternal ? 150 : 100;

  const [rows, setRows] = useState<NormalizedAuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(() => new Set());
  const [actionFilter, setActionFilter] = useState('');

  const latestCursorRef = useRef<{ since: string; afterId: string } | null>(null);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const highlightTimersRef = useRef<number[]>([]);
  const wasPausedRef = useRef(false);

  const clearHighlightTimers = useCallback(() => {
    for (const id of highlightTimersRef.current) {
      window.clearTimeout(id);
    }
    highlightTimersRef.current = [];
  }, []);

  const fetchAuditBatch = useCallback(
    (cursor: { since: string; afterId: string } | null, signal?: AbortSignal) => {
      const incrementalParams = cursor
        ? { since: cursor.since, after_id: cursor.afterId }
        : {};
      if (includeInternal) {
        const api = consoleScope === 'admin' ? adminApi : verifierApi;
        return api
          .listFullAuditLog({ limit: pageLimit, ...incrementalParams }, { signal })
          .then((res) => res.items.map(normalizeVerifierRow));
      }
      return publicApi
        .listAuditLog({ regency, limit: pageLimit, ...incrementalParams }, { signal })
        .then((res) => res.items.map(normalizePublicRow));
    },
    [includeInternal, consoleScope, pageLimit, regency],
  );

  // Initial load on route/scope change
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    clearHighlightTimers();
    latestCursorRef.current = null;
    knownIdsRef.current = new Set();
    setHighlightedIds(new Set());
    setLoading(true);
    setError(null);
    setPollError(null);

    fetchAuditBatch(null, controller.signal)
      .then((normalized) => {
        if (cancelled) return;
        setRows(normalized);
        knownIdsRef.current = new Set(normalized.map((item) => item.id));
        if (normalized.length > 0) {
          latestCursorRef.current = {
            since: normalized[0].occurred_at,
            afterId: normalized[0].id,
          };
        }
      })
      .catch((err) => {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setError(err instanceof ApiError ? err.message : 'Gagal memuat catatan audit log.');
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      clearHighlightTimers();
    };
  }, [fetchAuditBatch, clearHighlightTimers]);

  // Sequential 3-second incremental polling with tab visibility pause/resume
  useEffect(() => {
    if (loading || isPaused) {
      if (isPaused) {
        wasPausedRef.current = true;
      }
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;
    let activeController: AbortController | null = null;

    const clearTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = () => {
      if (cancelled || document.hidden) return;
      clearTimer();
      timerId = window.setTimeout(() => {
        void runPoll();
      }, POLL_INTERVAL_MS);
    };

    const runPoll = async () => {
      if (cancelled || document.hidden) return;
      clearTimer();
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;

      try {
        const incoming = await fetchAuditBatch(latestCursorRef.current, controller.signal);
        if (cancelled) return;

        setPollError(null);
        setError(null);

        if (incoming.length > 0) {
          const brandNew = incoming.filter((item) => !knownIdsRef.current.has(item.id));
          if (brandNew.length > 0) {
            const idsToHighlight = brandNew.map((item) => item.id);
            latestCursorRef.current = {
              since: brandNew[0].occurred_at,
              afterId: brandNew[0].id,
            };

            setRows((prev) => {
              const existingIds = new Set(prev.map((item) => item.id));
              const dedupedNew = brandNew.filter((item) => !existingIds.has(item.id));
              if (dedupedNew.length === 0) return prev;
              const merged = [...dedupedNew, ...prev].slice(0, pageLimit);
              knownIdsRef.current = new Set(merged.map((item) => item.id));
              return merged;
            });

            for (const id of idsToHighlight) {
              knownIdsRef.current.add(id);
            }

            setHighlightedIds((prev) => {
              const next = new Set(prev);
              for (const id of idsToHighlight) next.add(id);
              return next;
            });
            const removeTimer = window.setTimeout(() => {
              setHighlightedIds((prev) => {
                const next = new Set(prev);
                for (const id of idsToHighlight) next.delete(id);
                return next;
              });
            }, NEW_ROW_HIGHLIGHT_MS);
            highlightTimersRef.current.push(removeTimer);
          }
        }
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setPollError(
          err instanceof ApiError
            ? `Gagal memperbarui log (${err.message}). Mencoba lagi dalam 3 detik…`
            : 'Koneksi pembaruan terganggu. Mencoba lagi dalam 3 detik…',
        );
      } finally {
        if (!cancelled) {
          scheduleNext();
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearTimer();
        activeController?.abort();
      } else {
        void runPoll();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (wasPausedRef.current) {
      wasPausedRef.current = false;
      void runPoll();
    } else {
      scheduleNext();
    }

    return () => {
      cancelled = true;
      clearTimer();
      activeController?.abort();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [loading, isPaused, fetchAuditBatch, pageLimit]);

  const logs = useMemo(() => {
    if (!actionFilter) return rows;
    return rows.filter((entry) => entry.action === actionFilter);
  }, [rows, actionFilter]);

  return (
    <div
      className={includeInternal ? undefined : 'eg-container'}
      style={
        includeInternal
          ? { maxWidth: 1280, display: 'flex', flexDirection: 'column', gap: 20 }
          : { display: 'flex', flexDirection: 'column', gap: 18 }
      }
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
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: includeInternal ? 6 : 0 }}>
          {includeInternal && (
            <>
              <div className="eg-dual-bar" aria-hidden="true">
                <span className="eg-dual-bar-teal" />
                <span className="eg-dual-bar-amber" />
              </div>
              <div
                className="eg-mono"
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  color: 'var(--eg-teal-ink)',
                }}
              >
                {consoleScope === 'admin'
                  ? 'KONSOL ADMIN · LOG TATA KELOLA'
                  : 'KONSOL VERIFIKATOR · LOG TATA KELOLA'}
              </div>
            </>
          )}
          <h1
            style={
              includeInternal
                ? { fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.2 }
                : { fontSize: 24, fontWeight: 800 }
            }
          >
            {includeInternal ? 'Governance & Internal Audit Log' : 'Immutable Public Audit Log'}
          </h1>
          <div
            style={{
              fontSize: includeInternal ? 13.5 : 13,
              color: 'var(--color-text-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              marginTop: includeInternal ? 0 : 4,
            }}
          >
            <ShieldCheck size={14} strokeWidth={1.75} />
            Catatan bersifat append-only (tidak dapat diubah atau dihapus). Seluruh PII telah
            disamarkan.
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '5px 10px',
              borderRadius: 'var(--radius-element)',
              border: '1px solid var(--color-border)',
              background: 'var(--color-background-muted)',
              fontSize: 12,
              color: 'var(--color-text-secondary)',
            }}
            aria-live="polite"
          >
            <span className={`eg-live-dot${isPaused ? ' is-paused' : ''}`} aria-hidden="true" />
            <span className="eg-mono" style={{ fontWeight: 600 }}>
              {isPaused ? 'Dijeda' : 'Live 3s'}
            </span>
            <button
              type="button"
              onClick={() => setIsPaused((prev) => !prev)}
              aria-label={isPaused ? 'Lanjutkan pembaruan otomatis' : 'Jeda pembaruan otomatis'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                marginLeft: 4,
                padding: '2px 7px',
                borderRadius: 'var(--radius-inner)',
                border: '1px solid var(--color-border)',
                background: 'var(--color-background-surface)',
                color: 'var(--color-text-primary)',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isPaused ? <Play size={11} strokeWidth={2} /> : <Pause size={11} strokeWidth={2} />}
              {isPaused ? 'Lanjutkan' : 'Jeda'}
            </button>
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
      </div>

      {pollError && !error && (
        <div
          role="status"
          style={{
            padding: '7px 12px',
            borderRadius: 'var(--radius-element)',
            background: 'var(--color-background-muted)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text-secondary)',
            fontSize: 12,
          }}
        >
          {pollError}
        </div>
      )}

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
                  <tr
                    key={entry.id}
                    className={highlightedIds.has(entry.id) ? 'eg-audit-row-new' : undefined}
                  >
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
