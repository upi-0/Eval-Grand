import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  KeyRound,
  Radar,
  RefreshCw,
  Search,
  Send,
  Tag,
  Terminal,
  UserCheck,
  X,
} from 'lucide-react';
import { ApiError, adminApi } from '../../lib/apiClient';
import type {
  AdminAuthorityWithUsers,
  AdminCrawlerTriggerItem,
  AdminPasswordResetResponse,
  AdminResponderUser,
  CrawlerTarget,
} from '../../types/api';

type AuthorityAccountFilter = 'all' | 'with_accounts' | 'without_accounts';

interface ResetTarget {
  authorityName: string;
  user: AdminResponderUser;
}

const MAX_CRAWLER_TAGS = 30;
const VALID_TAG_PATTERN = /^[\p{L}\p{N}._-]+$/u;

function formatDateTimeId(iso: string): string {
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function normalizeAndAppendTags(
  existing: string[],
  rawInput: string,
): { nextTags: string[]; error: string | null } {
  const rawTokens = rawInput
    .split(/[,\n\r;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (rawTokens.length === 0) {
    return { nextTags: existing, error: null };
  }

  const nextTags = [...existing];
  const seenLower = new Set(existing.map((t) => t.toLowerCase()));
  const invalidTokens: string[] = [];
  let exceededLimit = false;

  for (const token of rawTokens) {
    const cleaned = token.replace(/^#+/, '').trim();
    if (!cleaned) continue;

    if (!VALID_TAG_PATTERN.test(cleaned)) {
      invalidTokens.push(token);
      continue;
    }

    const lower = cleaned.toLowerCase();
    if (seenLower.has(lower)) {
      continue;
    }

    if (nextTags.length >= MAX_CRAWLER_TAGS) {
      exceededLimit = true;
      break;
    }

    seenLower.add(lower);
    nextTags.push(cleaned);
  }

  if (invalidTokens.length > 0) {
    return {
      nextTags,
      error: `Tag tidak valid (${invalidTokens.slice(0, 3).join(', ')}). Gunakan huruf, angka, titik, garis bawah, atau tanda hubung tanpa spasi.`,
    };
  }

  if (exceededLimit) {
    return {
      nextTags,
      error: `Maksimal ${MAX_CRAWLER_TAGS} tag per pemicuan crawler.`,
    };
  }

  return { nextTags, error: null };
}

// ============================================================================
// Page 1: Instansi & Akun OPD (/admin)
// ============================================================================

export function AdminAuthoritiesPage() {
  const [authorities, setAuthorities] = useState<AdminAuthorityWithUsers[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState<AuthorityAccountFilter>('all');

  const [resetTarget, setResetTarget] = useState<ResetTarget | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [reason, setReason] = useState('Reset password operasional oleh Admin');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [successResult, setSuccessResult] = useState<AdminPasswordResetResponse | null>(null);

  const loadAuthorities = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listAuthorities();
      setAuthorities(res.items);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Gagal memuat daftar instansi dan akun OPD Responder.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAuthorities();
  }, [loadAuthorities]);

  useEffect(() => {
    if (!resetTarget) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        setResetTarget(null);
        setNewPassword('');
        setModalError(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [resetTarget, submitting]);

  const stats = useMemo(() => {
    let activeCount = 0;
    let responderCount = 0;
    let withoutAccountCount = 0;

    for (const auth of authorities) {
      if (auth.is_active) activeCount += 1;
      responderCount += auth.responders.length;
      if (auth.responders.length === 0) withoutAccountCount += 1;
    }

    return {
      total: authorities.length,
      active: activeCount,
      responders: responderCount,
      withAccounts: authorities.length - withoutAccountCount,
      withoutAccounts: withoutAccountCount,
    };
  }, [authorities]);

  const filteredAuthorities = useMemo(() => {
    const q = search.trim().toLowerCase();
    return authorities.filter((auth) => {
      if (accountFilter === 'with_accounts' && auth.responders.length === 0) {
        return false;
      }
      if (accountFilter === 'without_accounts' && auth.responders.length > 0) {
        return false;
      }
      if (!q) return true;

      const authMatch =
        auth.name.toLowerCase().includes(q) ||
        auth.slug.toLowerCase().includes(q) ||
        auth.authority_type.toLowerCase().includes(q);
      const userMatch = auth.responders.some(
        (u) =>
          u.email.toLowerCase().includes(q) || u.display_label.toLowerCase().includes(q),
      );
      return authMatch || userMatch;
    });
  }, [authorities, search, accountFilter]);

  const filteredResponderCount = useMemo(
    () => filteredAuthorities.reduce((acc, a) => acc + a.responders.length, 0),
    [filteredAuthorities],
  );

  const hasActiveFilters = search.trim().length > 0 || accountFilter !== 'all';

  const resetFilters = () => {
    setSearch('');
    setAccountFilter('all');
  };

  const openResetModal = (authorityName: string, user: AdminResponderUser) => {
    setResetTarget({ authorityName, user });
    setNewPassword('');
    setReason('Reset password operasional oleh Admin');
    setModalError(null);
  };

  const closeResetModal = () => {
    if (submitting) return;
    setResetTarget(null);
    setNewPassword('');
    setModalError(null);
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setModalError(null);

    if (newPassword.length < 8) {
      setModalError('Kata sandi baru minimal 8 karakter.');
      return;
    }

    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5) {
      setModalError('Alasan reset kata sandi minimal 5 karakter (dicatat di Audit Log).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await adminApi.resetUserPassword(resetTarget.user.id, {
        password: newPassword,
        reason: trimmedReason,
      });
      setSuccessResult(res);
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      setModalError(
        err instanceof ApiError ? err.message : 'Gagal mereset kata sandi akun.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 1280, display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Editorial Masthead */}
      <header
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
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
            KONSOL ADMIN · DIREKTORI INSTANSI
          </div>
          <h1 style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.2 }}>
            Instansi &amp; Akun OPD
          </h1>
          <p
            style={{
              margin: 0,
              fontSize: 13.5,
              color: 'var(--color-text-secondary)',
              maxWidth: '68ch',
            }}
          >
            Kelola kredensial akun <strong>OPD_RESPONDER</strong> untuk setiap instansi terdaftar.
            Setiap reset kata sandi mencabut sesi aktif pengguna dan dicatat di Audit Log.
          </p>
        </div>

        <Button
          label={loading ? 'Memuat...' : 'Muat Ulang'}
          variant="secondary"
          size="sm"
          isDisabled={loading}
          onClick={() => void loadAuthorities()}
        />
      </header>

      {/* Flush 4-Cell Hairline KPI Strip */}
      <section aria-label="Ringkasan Direktori Instansi" className="eg-kpi-strip-4">
        <div className="eg-kpi-cell">
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontWeight: 500 }}>
            Total Instansi
          </div>
          <div className="eg-mono" style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>
            {loading && authorities.length === 0 ? '—' : stats.total}
          </div>
        </div>
        <div className="eg-kpi-cell">
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontWeight: 500 }}>
            Instansi Aktif
          </div>
          <div
            className="eg-mono"
            style={{ fontSize: 24, fontWeight: 700, marginTop: 4, color: 'var(--eg-teal-ink)' }}
          >
            {loading && authorities.length === 0 ? '—' : stats.active}
          </div>
        </div>
        <div className="eg-kpi-cell">
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontWeight: 500 }}>
            Akun OPD Responder
          </div>
          <div className="eg-mono" style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>
            {loading && authorities.length === 0 ? '—' : stats.responders}
          </div>
        </div>
        <div className="eg-kpi-cell">
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontWeight: 500 }}>
            Instansi Tanpa Akun
          </div>
          <div
            className="eg-mono"
            style={{
              fontSize: 24,
              fontWeight: 700,
              marginTop: 4,
              color:
                stats.withoutAccounts > 0
                  ? 'var(--color-text-warning)'
                  : 'var(--color-text-primary)',
            }}
          >
            {loading && authorities.length === 0 ? '—' : stats.withoutAccounts}
          </div>
        </div>
      </section>

      {/* Inline Success Banner */}
      {successResult && (
        <div
          role="status"
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-element)',
            background: 'var(--eg-success-tint)',
            border: '1px solid var(--eg-success-border)',
            color: 'var(--eg-success-ink)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            fontSize: 13,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />
            <span>
              Kata sandi untuk <strong className="eg-mono">{successResult.email}</strong> berhasil
              direset. <strong>{successResult.revoked_sessions}</strong> sesi aktif telah dicabut.
            </span>
          </span>
          <button
            type="button"
            onClick={() => setSuccessResult(null)}
            aria-label="Tutup notifikasi"
            style={{
              background: 'none',
              border: 'none',
              color: 'inherit',
              cursor: 'pointer',
              padding: 4,
              display: 'inline-flex',
            }}
          >
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Inline Error Banner with Retry */}
      {error && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-element)',
            background: 'var(--eg-error-tint)',
            border: '1px solid var(--eg-error-border)',
            color: 'var(--eg-error-ink)',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            fontSize: 13,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </span>
          <Button
            label="Coba Lagi"
            variant="secondary"
            size="sm"
            isDisabled={loading}
            onClick={() => void loadAuthorities()}
          />
        </div>
      )}

      {/* Flush Filter Toolbar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, flex: 1 }}>
          <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 380 }}>
            <Search
              size={15}
              strokeWidth={1.75}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--color-text-muted)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="search"
              className="eg-input"
              style={{ paddingLeft: 32 }}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari instansi, slug, label, atau email..."
              aria-label="Cari instansi, slug, label, atau email"
            />
          </div>

          <div className="eg-segmented-tabs" role="group" aria-label="Filter kepemilikan akun">
            <button
              type="button"
              className="eg-segmented-tab"
              aria-pressed={accountFilter === 'all'}
              onClick={() => setAccountFilter('all')}
            >
              <span>Semua</span>
              <span className="eg-mono" style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                {stats.total}
              </span>
            </button>
            <button
              type="button"
              className="eg-segmented-tab"
              aria-pressed={accountFilter === 'with_accounts'}
              onClick={() => setAccountFilter('with_accounts')}
            >
              <span>Dengan Akun</span>
              <span className="eg-mono" style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                {stats.withAccounts}
              </span>
            </button>
            <button
              type="button"
              className="eg-segmented-tab"
              aria-pressed={accountFilter === 'without_accounts'}
              onClick={() => setAccountFilter('without_accounts')}
            >
              <span>Tanpa Akun</span>
              <span className="eg-mono" style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                {stats.withoutAccounts}
              </span>
            </button>
          </div>
        </div>

        <div className="eg-mono" style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
          {loading && authorities.length === 0
            ? 'Memuat direktori...'
            : `${filteredAuthorities.length} / ${authorities.length} instansi · ${filteredResponderCount} akun`}
        </div>
      </div>

      {/* Single Unified Flush Grouped Ledger Table */}
      <div className="eg-table-wrap">
        <table className="eg-table eg-table-compact eg-table-fixed" style={{ minWidth: 820 }}>
          <colgroup>
            <col style={{ width: '30%' }} />
            <col style={{ width: '26%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '19%' }} />
            <col style={{ width: '14%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>Label Akun</th>
              <th>Email</th>
              <th>Status</th>
              <th>Login Terakhir</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading && authorities.length === 0 ? (
              <>
                {[0, 1].map((groupIdx) => (
                  <React.Fragment key={groupIdx}>
                    <tr className="eg-table-group-row">
                      <td colSpan={5}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16 }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '55%' }}>
                            <span className="eg-skeleton-bar" style={{ width: '62%', height: 14 }} />
                            <span className="eg-skeleton-bar" style={{ width: '40%', height: 10 }} />
                          </div>
                          <span className="eg-skeleton-bar" style={{ width: 96, height: 11 }} />
                        </div>
                      </td>
                    </tr>
                    {[0, 1].map((rowIdx) => (
                      <tr key={rowIdx}>
                        <td>
                          <span className="eg-skeleton-bar" style={{ width: '75%' }} />
                        </td>
                        <td>
                          <span className="eg-skeleton-bar" style={{ width: '85%' }} />
                        </td>
                        <td>
                          <span className="eg-skeleton-bar" style={{ width: '60%' }} />
                        </td>
                        <td>
                          <span className="eg-skeleton-bar" style={{ width: '70%' }} />
                        </td>
                        <td>
                          <span className="eg-skeleton-bar" style={{ width: '80%', height: 24 }} />
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </>
            ) : filteredAuthorities.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: '32px 16px', textAlign: 'center' }}>
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 10,
                      color: 'var(--color-text-secondary)',
                    }}
                  >
                    <Building2 size={22} strokeWidth={1.75} style={{ color: 'var(--color-text-muted)' }} />
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--color-text-primary)' }}>
                      {hasActiveFilters
                        ? 'Tidak ada instansi yang sesuai dengan filter saat ini.'
                        : 'Belum ada instansi terdaftar di sistem.'}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
                      {hasActiveFilters
                        ? 'Ubah kata kunci pencarian atau tampilkan semua instansi untuk melihat direktori lengkap.'
                        : 'Data instansi akan muncul setelah sinkronisasi direktori OPD selesai.'}
                    </div>
                    {hasActiveFilters && (
                      <div style={{ marginTop: 2 }}>
                        <Button
                          label="Reset Filter"
                          variant="secondary"
                          size="sm"
                          onClick={resetFilters}
                        />
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              filteredAuthorities.map((auth) => (
                <React.Fragment key={auth.id}>
                  {/* Authority Group Header Band */}
                  <tr className="eg-table-group-row">
                    <td colSpan={5}>
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <Building2
                              size={15}
                              strokeWidth={1.75}
                              style={{ color: 'var(--color-text-accent)', flexShrink: 0 }}
                            />
                            <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--color-text-primary)' }}>
                              {auth.name}
                            </span>
                            <span
                              className="eg-mono"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                fontSize: 11,
                                fontWeight: 600,
                                color: auth.is_active
                                  ? 'var(--eg-success-ink)'
                                  : 'var(--color-text-muted)',
                              }}
                            >
                              <span
                                aria-hidden="true"
                                style={{
                                  width: 6,
                                  height: 6,
                                  borderRadius: '50%',
                                  background: auth.is_active
                                    ? 'var(--color-success)'
                                    : 'var(--color-text-muted)',
                                }}
                              />
                              {auth.is_active ? 'AKTIF' : 'NONAKTIF'}
                            </span>
                          </div>
                          <div className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
                            {auth.slug} · {auth.authority_type}
                          </div>
                        </div>

                        <span className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
                          {auth.responders.length} akun responder
                        </span>
                      </div>
                    </td>
                  </tr>

                  {/* Responder Rows (or Quiet Full-Span Empty Sub-Row) */}
                  {auth.responders.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        style={{
                          color: 'var(--color-text-muted)',
                          fontSize: 12.5,
                          fontStyle: 'italic',
                          paddingLeft: 32,
                        }}
                      >
                        Belum ada akun OPD_RESPONDER terdaftar untuk instansi ini.
                      </td>
                    </tr>
                  ) : (
                    auth.responders.map((u) => (
                      <tr key={u.id}>
                        <td
                          style={{
                            fontWeight: 600,
                            fontSize: 13,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={u.display_label}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, maxWidth: '100%' }}>
                            <UserCheck
                              size={14}
                              strokeWidth={1.75}
                              style={{ color: 'var(--eg-teal-ink)', flexShrink: 0 }}
                            />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {u.display_label}
                            </span>
                          </span>
                        </td>
                        <td
                          className="eg-mono"
                          style={{
                            fontSize: 12,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={u.email}
                        >
                          {u.email}
                        </td>
                        <td>
                          <span
                            className="eg-mono"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: u.is_active
                                ? 'var(--eg-success-ink)'
                                : 'var(--color-text-muted)',
                            }}
                          >
                            <span
                              aria-hidden="true"
                              style={{
                                width: 6,
                                height: 6,
                                borderRadius: '50%',
                                background: u.is_active
                                  ? 'var(--color-success)'
                                  : 'var(--color-text-muted)',
                              }}
                            />
                            {u.is_active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        <td
                          className="eg-mono"
                          style={{
                            fontSize: 12,
                            color: 'var(--color-text-secondary)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {u.last_login_at
                            ? formatDateTimeId(u.last_login_at)
                            : 'Belum pernah login'}
                        </td>
                        <td>
                          <Button
                            label="Reset Password"
                            variant="secondary"
                            size="sm"
                            onClick={() => openResetModal(auth.name, u)}
                          />
                        </td>
                      </tr>
                    ))
                  )}
                </React.Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Accessible Password Reset Modal */}
      {resetTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-reset-modal-title"
          onClick={closeResetModal}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(11, 18, 32, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleResetSubmit}
            className="eg-surface"
            style={{
              width: '100%',
              maxWidth: 460,
              padding: 22,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              borderRadius: 'var(--radius-page)',
              boxShadow: 'var(--shadow-high)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <h2
                id="admin-reset-modal-title"
                style={{
                  fontSize: 17,
                  fontWeight: 800,
                  margin: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 7,
                }}
              >
                <KeyRound size={17} strokeWidth={1.75} />
                Reset Kata Sandi Akun OPD
              </h2>
              <button
                type="button"
                onClick={closeResetModal}
                aria-label="Tutup dialog"
                disabled={submitting}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--color-text-secondary)',
                  cursor: submitting ? 'not-allowed' : 'pointer',
                  padding: 4,
                  display: 'inline-flex',
                }}
              >
                <X size={18} strokeWidth={1.75} />
              </button>
            </div>

            <div className="eg-surface-muted" style={{ padding: '10px 12px', fontSize: 12.5 }}>
              <div style={{ fontWeight: 700 }}>{resetTarget.user.display_label}</div>
              <div className="eg-mono" style={{ color: 'var(--color-text-secondary)', fontSize: 12 }}>
                {resetTarget.user.email}
              </div>
              <div style={{ color: 'var(--color-text-muted)', fontSize: 11.5, marginTop: 2 }}>
                {resetTarget.authorityName}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="admin-new-password" style={{ fontSize: 12.5, fontWeight: 600 }}>
                Kata Sandi Baru (minimal 8 karakter)
              </label>
              <input
                id="admin-new-password"
                type="password"
                className="eg-input"
                autoComplete="new-password"
                autoFocus
                required
                minLength={8}
                disabled={submitting}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Masukkan kata sandi baru minimal 8 karakter"
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="admin-reset-reason" style={{ fontSize: 12.5, fontWeight: 600 }}>
                Alasan Reset untuk Audit Log (minimal 5 karakter)
              </label>
              <textarea
                id="admin-reset-reason"
                className="eg-textarea"
                required
                minLength={5}
                disabled={submitting}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                style={{ minHeight: 72 }}
              />
            </div>

            {modalError && (
              <div
                role="alert"
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-element)',
                  background: 'var(--eg-error-tint)',
                  border: '1px solid var(--eg-error-border)',
                  color: 'var(--eg-error-ink)',
                  fontSize: 12.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <AlertTriangle size={14} strokeWidth={1.75} style={{ flexShrink: 0 }} />
                <span>{modalError}</span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button label="Batal" variant="ghost" size="sm" isDisabled={submitting} onClick={closeResetModal} />
              <Button
                label={submitting ? 'Mereset...' : 'Reset Kata Sandi & Cabut Sesi'}
                variant="primary"
                size="sm"
                type="submit"
                isDisabled={submitting}
              />
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Page 2: Crawler Manager (/admin/crawler)
// ============================================================================

export function AdminCrawlerPage() {
  const [target, setTarget] = useState<CrawlerTarget>('instagram.com');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [tagValidationError, setTagValidationError] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastTriggered, setLastTriggered] = useState<AdminCrawlerTriggerItem | null>(null);

  const [history, setHistory] = useState<AdminCrawlerTriggerItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const tagInputRef = useRef<HTMLInputElement>(null);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await adminApi.listCrawlerHistory({ limit: 25 });
      setHistory(res.items);
    } catch (err) {
      setHistoryError(
        err instanceof ApiError
          ? err.message
          : 'Gagal memuat riwayat pemicuan crawler.',
      );
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const commitDraftTokens = (raw: string) => {
    const { nextTags, error } = normalizeAndAppendTags(tags, raw);
    setTags(nextTags);
    setTagValidationError(error);
    setTagDraft('');
    return { nextTags, error };
  };

  const handleTagKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',' || event.key === ';') {
      event.preventDefault();
      if (tagDraft.trim()) {
        commitDraftTokens(tagDraft);
      }
      return;
    }

    if (event.key === 'Backspace' && tagDraft === '' && tags.length > 0) {
      event.preventDefault();
      setTags((prev) => prev.slice(0, -1));
      setTagValidationError(null);
    }
  };

  const handleTagPaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text');
    if (/[,\n\r;]/.test(pasted)) {
      event.preventDefault();
      commitDraftTokens(`${tagDraft},${pasted}`);
    }
  };

  const removeTag = (tagToRemove: string) => {
    setTags((prev) => prev.filter((t) => t !== tagToRemove));
    setTagValidationError(null);
  };

  const clearAllTags = () => {
    setTags([]);
    setTagDraft('');
    setTagValidationError(null);
    tagInputRef.current?.focus();
  };

  // Preview includes committed tags plus any currently valid draft tokens
  const previewTags = useMemo(() => {
    if (!tagDraft.trim()) return tags;
    return normalizeAndAppendTags(tags, tagDraft).nextTags;
  }, [tags, tagDraft]);

  const payloadPreview = useMemo(
    () =>
      JSON.stringify(
        {
          target,
          tags: previewTags,
        },
        null,
        2,
      ),
    [target, previewTags],
  );

  const canSubmit = !submitting && previewTags.length > 0 && previewTags.length <= MAX_CRAWLER_TAGS;

  const handleTriggerSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitError(null);

    let effectiveTags = tags;
    if (tagDraft.trim()) {
      const committed = commitDraftTokens(tagDraft);
      effectiveTags = committed.nextTags;
      if (committed.error) {
        return;
      }
    }

    if (effectiveTags.length === 0) {
      setTagValidationError('Tambahkan minimal 1 tag sebelum menjalankan crawler.');
      return;
    }

    setSubmitting(true);
    try {
      const trimmedNote = note.trim();
      const res = await adminApi.triggerCrawler({
        target,
        tags: effectiveTags,
        ...(trimmedNote ? { note: trimmedNote } : {}),
      });
      setLastTriggered(res.trigger);
      setHistory((prev) => [res.trigger, ...prev.filter((item) => item.id !== res.trigger.id)]);
      setTags([]);
      setTagDraft('');
      setNote('');
      setTagValidationError(null);
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : 'Gagal mengirim tugas crawler ke RabbitMQ. Periksa koneksi antrean.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 1280, display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Editorial Masthead */}
      <header style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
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
          KONSOL ADMIN · PIPELINE OSINT
        </div>
        <h1 style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.2 }}>
          Crawler Manager
        </h1>
        <p
          style={{
            margin: 0,
            fontSize: 13.5,
            color: 'var(--color-text-secondary)',
            maxWidth: '70ch',
          }}
        >
          Kirim perintah pengumpulan unggahan OSINT ke RabbitMQ (<code className="eg-mono">exchange: crawler</code>{' '}
          · <code className="eg-mono">routing_key: gather</code>). Setiap pemicuan dicatat di{' '}
          <code className="eg-mono">core.audit_logs</code> sebagai log internal.
        </p>
      </header>

      {/* Two-Column Hairline Workbench Split */}
      <div className="eg-admin-split">
        {/* Left Primary Column — Trigger Dispatch Form */}
        <form onSubmit={handleTriggerSubmit} className="eg-admin-split-primary">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <h2 style={{ fontSize: 16, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Radar size={16} strokeWidth={1.75} style={{ color: 'var(--color-text-accent)' }} />
              Konfigurasi Pemicuan Crawler
            </h2>
            <span className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
              AMQP · Direct Gather
            </span>
          </div>

          {/* Target Platform Selector */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label htmlFor="crawler-target-select" style={{ fontSize: 13, fontWeight: 600 }}>
              Target Platform
            </label>
            <select
              id="crawler-target-select"
              className="eg-select"
              value={target}
              disabled={submitting}
              onChange={(e) => setTarget(e.target.value as CrawlerTarget)}
            >
              <option value="instagram.com">instagram.com — Scraper aktif terdaftar</option>
            </select>
            <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
              Hanya target dengan modul scraper terdaftar di <code className="eg-mono">services/crawler</code>{' '}
              yang dapat dipicu.
            </div>
          </div>

          {/* Interactive Tag / Hashtag Chip Input */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <label htmlFor="crawler-tag-input" style={{ fontSize: 13, fontWeight: 600 }}>
                Daftar Tag / Hashtag Target
              </label>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                <span className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-secondary)' }}>
                  {tags.length} / {MAX_CRAWLER_TAGS} tag
                </span>
                {tags.length > 0 && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={clearAllTags}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      fontSize: 12,
                      color: 'var(--eg-error-ink)',
                      cursor: submitting ? 'not-allowed' : 'pointer',
                      fontWeight: 500,
                    }}
                  >
                    Hapus Semua
                  </button>
                )}
              </div>
            </div>

            <div
              className="eg-tag-input-box"
              onClick={() => tagInputRef.current?.focus()}
            >
              {tags.map((tag) => (
                <span key={tag} className="eg-tag-chip">
                  <span>{tag}</span>
                  <button
                    type="button"
                    className="eg-tag-chip-remove"
                    disabled={submitting}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeTag(tag);
                    }}
                    aria-label={`Hapus tag ${tag}`}
                  >
                    <X size={12} strokeWidth={1.75} />
                  </button>
                </span>
              ))}
              <input
                ref={tagInputRef}
                id="crawler-tag-input"
                type="text"
                disabled={submitting}
                value={tagDraft}
                onChange={(e) => {
                  const value = e.target.value;
                  if (/[,\n\r;]/.test(value)) {
                    commitDraftTokens(value);
                  } else {
                    setTagDraft(value);
                    if (tagValidationError) setTagValidationError(null);
                  }
                }}
                onKeyDown={handleTagKeyDown}
                onPaste={handleTagPaste}
                onBlur={() => {
                  if (tagDraft.trim()) {
                    commitDraftTokens(tagDraft);
                  }
                }}
                placeholder={
                  tags.length === 0
                    ? 'Ketik tag lalu tekan Enter atau koma (contoh: bandung, jalanrusak)...'
                    : 'Tambah tag lain...'
                }
                style={{
                  flex: '1 1 180px',
                  minWidth: 140,
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  color: 'var(--color-text-primary)',
                  fontFamily: 'var(--eg-font-mono)',
                  fontSize: 13,
                  padding: '3px 2px',
                }}
              />
            </div>

            <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
              Tekan <kbd className="eg-mono">Enter</kbd> atau koma (<kbd className="eg-mono">,</kbd>),
              atau tempel daftar dipisahkan koma/baris baru. Awalan <code className="eg-mono">#</code>{' '}
              dihapus otomatis dan duplikat dibersihkan.
            </div>

            {tagValidationError && (
              <div
                role="alert"
                style={{
                  fontSize: 12.5,
                  color: 'var(--eg-error-ink)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <AlertTriangle size={14} strokeWidth={1.75} style={{ flexShrink: 0 }} />
                <span>{tagValidationError}</span>
              </div>
            )}
          </div>

          {/* Optional Operational Note */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label htmlFor="crawler-note-input" style={{ fontSize: 13, fontWeight: 600 }}>
                Catatan Operasional (Opsional)
              </label>
              <span className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
                {note.length} / 200
              </span>
            </div>
            <input
              id="crawler-note-input"
              type="text"
              className="eg-input"
              maxLength={200}
              disabled={submitting}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Contoh: Pemantauan banjir susulan wilayah Bandung Timur"
            />
          </div>

          {/* Live AMQP JSON Payload Preview */}
          <div
            style={{
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-element)',
              background: 'var(--color-background-muted)',
              overflow: 'hidden',
            }}
          >
            <div
              className="eg-mono"
              style={{
                padding: '7px 12px',
                borderBottom: '1px solid var(--color-border)',
                fontSize: 11.5,
                color: 'var(--color-text-secondary)',
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Terminal size={13} strokeWidth={1.75} />
                <span>PRATINJAU PAYLOAD AMQP</span>
              </span>
              <span>exchange: crawler · routing_key: gather</span>
            </div>
            <pre
              className="eg-mono"
              style={{
                margin: 0,
                padding: '12px 14px',
                fontSize: 12.5,
                lineHeight: 1.55,
                color: 'var(--color-text-primary)',
                overflowX: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {payloadPreview}
            </pre>
          </div>

          {/* Inline Success Banner */}
          {lastTriggered && (
            <div
              role="status"
              style={{
                padding: '10px 14px',
                borderRadius: 'var(--radius-element)',
                background: 'var(--eg-success-tint)',
                border: '1px solid var(--eg-success-border)',
                color: 'var(--eg-success-ink)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: 10,
                fontSize: 13,
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'flex-start', gap: 8 }}>
                <CheckCircle2 size={16} strokeWidth={1.75} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  Perintah crawler berhasil dikirim ke antrean{' '}
                  <strong className="eg-mono">
                    {lastTriggered.exchange}/{lastTriggered.routing_key}
                  </strong>{' '}
                  untuk <strong>{lastTriggered.tags.length} tag</strong> ({lastTriggered.target}).
                </span>
              </span>
              <button
                type="button"
                onClick={() => setLastTriggered(null)}
                aria-label="Tutup notifikasi sukses"
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'inherit',
                  cursor: 'pointer',
                  padding: 4,
                  display: 'inline-flex',
                }}
              >
                <X size={15} strokeWidth={1.75} />
              </button>
            </div>
          )}

          {/* Inline Error Banner */}
          {submitError && (
            <div
              role="alert"
              style={{
                padding: '10px 14px',
                borderRadius: 'var(--radius-element)',
                background: 'var(--eg-error-tint)',
                border: '1px solid var(--eg-error-border)',
                color: 'var(--eg-error-ink)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                fontSize: 13,
              }}
            >
              <AlertTriangle size={16} strokeWidth={1.75} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{submitError}</span>
            </div>
          )}

          {/* Submit Row with Disabled Reason Hint */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
            <Button
              label={submitting ? 'Mengirim ke RabbitMQ...' : 'Jalankan Crawler'}
              variant="primary"
              size="md"
              type="submit"
              isDisabled={!canSubmit}
            />
            {previewTags.length === 0 ? (
              <span
                style={{
                  fontSize: 12.5,
                  color: 'var(--color-text-muted)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Send size={13} strokeWidth={1.75} />
                Tambahkan minimal 1 tag untuk mengaktifkan tombol Jalankan Crawler.
              </span>
            ) : (
              <span className="eg-mono" style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                Siap kirim {previewTags.length} tag ke {target}
              </span>
            )}
          </div>
        </form>

        {/* Right Rail — Recent Trigger History */}
        <section aria-label="Riwayat Pemicuan Crawler" className="eg-admin-split-rail">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <div>
              <h2 style={{ fontSize: 16, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <Clock size={16} strokeWidth={1.75} style={{ color: 'var(--color-text-accent)' }} />
                Riwayat Pemicuan
              </h2>
              <div className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-muted)', marginTop: 2 }}>
                {historyLoading && history.length === 0
                  ? 'Memuat riwayat...'
                  : `${history.length} catatan terakhir (CRAWLER_TRIGGERED)`}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void loadHistory()}
              disabled={historyLoading}
              aria-label="Muat ulang riwayat pemicuan crawler"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 10px',
                background: 'var(--color-background-surface)',
                color: 'var(--color-text-primary)',
                border: '1px solid var(--color-border-control)',
                borderRadius: 'var(--radius-element)',
                fontSize: 12,
                fontWeight: 500,
                cursor: historyLoading ? 'not-allowed' : 'pointer',
              }}
            >
              <RefreshCw size={13} strokeWidth={1.75} />
              <span>{historyLoading ? 'Memuat...' : 'Segarkan'}</span>
            </button>
          </div>

          {historyError && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-element)',
                background: 'var(--eg-error-tint)',
                border: '1px solid var(--eg-error-border)',
                color: 'var(--eg-error-ink)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                fontSize: 12.5,
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={14} strokeWidth={1.75} style={{ flexShrink: 0 }} />
                <span>{historyError}</span>
              </span>
              <div>
                <Button
                  label="Coba Lagi"
                  variant="secondary"
                  size="sm"
                  isDisabled={historyLoading}
                  onClick={() => void loadHistory()}
                />
              </div>
            </div>
          )}

          {historyLoading && history.length === 0 ? (
            <div className="eg-ledger-list">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="eg-ledger-row"
                  style={{ padding: '14px 4px', display: 'flex', flexDirection: 'column', gap: 8 }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                    <span className="eg-skeleton-bar" style={{ width: '42%', height: 12 }} />
                    <span className="eg-skeleton-bar" style={{ width: '28%', height: 11 }} />
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <span className="eg-skeleton-bar" style={{ width: 72, height: 20 }} />
                    <span className="eg-skeleton-bar" style={{ width: 88, height: 20 }} />
                    <span className="eg-skeleton-bar" style={{ width: 64, height: 20 }} />
                  </div>
                  <span className="eg-skeleton-bar" style={{ width: '78%', height: 11 }} />
                </div>
              ))}
            </div>
          ) : history.length === 0 ? (
            <div
              style={{
                borderTop: '1px solid var(--color-border)',
                borderBottom: '1px solid var(--color-border)',
                padding: '28px 12px',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8,
                color: 'var(--color-text-secondary)',
              }}
            >
              <Tag size={20} strokeWidth={1.75} style={{ color: 'var(--color-text-muted)' }} />
              <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--color-text-primary)' }}>
                Belum ada riwayat pemicuan crawler.
              </div>
              <div style={{ fontSize: 12.5, maxWidth: '38ch' }}>
                Tambahkan tag di panel kiri lalu klik <strong>Jalankan Crawler</strong> untuk
                mengirim tugas pertama ke antrean RabbitMQ.
              </div>
            </div>
          ) : (
            <div className="eg-ledger-list">
              {history.map((item) => (
                <article
                  key={item.id}
                  className="eg-ledger-row"
                  style={{
                    padding: '13px 4px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      alignItems: 'baseline',
                      gap: 8,
                    }}
                  >
                    <span
                      className="eg-mono"
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: 'var(--eg-teal-ink)',
                      }}
                    >
                      {item.target}
                    </span>
                    <time
                      dateTime={item.triggered_at}
                      className="eg-mono"
                      style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}
                    >
                      {formatDateTimeId(item.triggered_at)}
                    </time>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {item.tags.map((tag) => (
                      <span key={`${item.id}-${tag}`} className="eg-tag-chip">
                        {tag}
                      </span>
                    ))}
                  </div>

                  {item.note && (
                    <div style={{ fontSize: 12.5, color: 'var(--color-text-primary)', lineHeight: 1.45 }}>
                      {item.note}
                    </div>
                  )}

                  <div
                    className="eg-mono"
                    style={{
                      fontSize: 11,
                      color: 'var(--color-text-muted)',
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      gap: 6,
                    }}
                  >
                    <span>Oleh: {item.triggered_by}</span>
                    <span>
                      {item.exchange} / {item.routing_key}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
