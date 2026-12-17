import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  KeyRound,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { ApiError, adminApi } from '../../lib/apiClient';
import type {
  AdminAuthorityWithUsers,
  AdminPasswordResetResponse,
  AdminResponderUser,
} from '../../types/api';

interface ResetTarget {
  authorityName: string;
  user: AdminResponderUser;
}

export function AdminAuthoritiesPage() {
  const [authorities, setAuthorities] = useState<AdminAuthorityWithUsers[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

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

  const filteredAuthorities = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return authorities;
    return authorities.filter((auth) => {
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
  }, [authorities, search]);

  const totalResponders = useMemo(
    () => authorities.reduce((acc, a) => acc + a.responders.length, 0),
    [authorities],
  );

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
    <div className="eg-container-wide" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>Manajemen Instansi &amp; Akun OPD</h1>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            Kelola kredensial akun <strong>OPD_RESPONDER</strong> untuk setiap instansi. Setiap reset
            kata sandi mencabut sesi aktif pengguna dan dicatat di Audit Log.
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative' }}>
            <Search
              size={14}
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
              style={{ paddingLeft: 30, minWidth: 240 }}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari instansi, slug, atau email..."
              aria-label="Cari instansi atau akun OPD"
            />
          </div>
          <Button
            label={loading ? 'Memuat...' : 'Muat Ulang'}
            variant="secondary"
            size="sm"
            disabled={loading}
            onClick={() => void loadAuthorities()}
          />
        </div>
      </div>

      {/* KPI Summary */}
      <div className="eg-kpi-grid">
        <div className="eg-surface" style={{ padding: '12px 14px' }}>
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Total Instansi</div>
          <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700 }}>
            {authorities.length}
          </div>
        </div>
        <div className="eg-surface" style={{ padding: '12px 14px' }}>
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Instansi Aktif</div>
          <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-teal-ink)' }}>
            {authorities.filter((a) => a.is_active).length}
          </div>
        </div>
        <div className="eg-surface" style={{ padding: '12px 14px' }}>
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Akun OPD Responder</div>
          <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700 }}>
            {totalResponders}
          </div>
        </div>
      </div>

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
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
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
            <X size={15} />
          </button>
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
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
          }}
        >
          <AlertTriangle size={16} strokeWidth={1.75} />
          <span>{error}</span>
        </div>
      )}

      {loading && authorities.length === 0 ? (
        <div className="eg-surface" style={{ padding: 24, textAlign: 'center', color: 'var(--color-text-secondary)' }}>
          Memuat daftar instansi dan akun OPD Responder...
        </div>
      ) : filteredAuthorities.length === 0 ? (
        <div className="eg-surface" style={{ padding: 24, textAlign: 'center', color: 'var(--color-text-secondary)' }}>
          Tidak ada instansi yang cocok dengan pencarian Anda.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {filteredAuthorities.map((auth) => (
            <section
              key={auth.id}
              className="eg-surface"
              style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Building2 size={16} strokeWidth={1.75} style={{ color: 'var(--color-text-accent)' }} />
                    <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>{auth.name}</h2>
                    <span
                      className="eg-mono"
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        padding: '2px 7px',
                        borderRadius: 'var(--radius-inner)',
                        background: auth.is_active ? 'var(--eg-success-tint)' : 'var(--color-background-muted)',
                        color: auth.is_active ? 'var(--eg-success-ink)' : 'var(--color-text-secondary)',
                        border: `1px solid ${auth.is_active ? 'var(--eg-success-border)' : 'var(--color-border)'}`,
                      }}
                    >
                      {auth.is_active ? 'AKTIF' : 'NONAKTIF'}
                    </span>
                  </div>
                  <div className="eg-mono" style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 3 }}>
                    slug: {auth.slug} · tipe: {auth.authority_type}
                  </div>
                </div>
                <span className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
                  {auth.responders.length} akun responder
                </span>
              </div>

              {auth.responders.length === 0 ? (
                <div
                  className="eg-surface-muted"
                  style={{ padding: '10px 12px', fontSize: 12.5, color: 'var(--color-text-secondary)' }}
                >
                  Belum ada akun OPD_RESPONDER terdaftar untuk instansi ini.
                </div>
              ) : (
                <div className="eg-table-wrap">
                  <table className="eg-table eg-table-compact">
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
                      {auth.responders.map((u) => (
                        <tr key={u.id}>
                          <td style={{ fontWeight: 600, fontSize: 13 }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <UserCheck size={14} strokeWidth={1.75} style={{ color: 'var(--eg-teal-ink)' }} />
                              {u.display_label}
                            </span>
                          </td>
                          <td className="eg-mono" style={{ fontSize: 12 }}>
                            {u.email}
                          </td>
                          <td>
                            <span
                              className="eg-mono"
                              style={{
                                fontSize: 11,
                                fontWeight: 600,
                                color: u.is_active ? 'var(--eg-success-ink)' : 'var(--color-text-muted)',
                              }}
                            >
                              {u.is_active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </td>
                          <td className="eg-mono" style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                            {u.last_login_at
                              ? new Date(u.last_login_at).toLocaleString('id-ID')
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
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {/* Password Reset Modal */}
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
            background: 'rgba(11, 18, 32, 0.7)',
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
              boxShadow: 'var(--shadow-high)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <h2
                id="admin-reset-modal-title"
                style={{ fontSize: 17, fontWeight: 800, margin: 0, display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <KeyRound size={17} strokeWidth={1.75} />
                Reset Kata Sandi Akun OPD
              </h2>
              <button
                type="button"
                onClick={closeResetModal}
                aria-label="Tutup dialog"
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--color-text-secondary)',
                  cursor: 'pointer',
                  padding: 4,
                  display: 'inline-flex',
                }}
              >
                <X size={18} />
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
              <Button label="Batal" variant="ghost" size="sm" disabled={submitting} onClick={closeResetModal} />
              <Button
                label={submitting ? 'Mereset...' : 'Reset Kata Sandi & Cabut Sesi'}
                variant="primary"
                size="sm"
                type="submit"
                disabled={submitting}
              />
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
