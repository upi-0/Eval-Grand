import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { Button } from '@astryxdesign/core/Button';
import { AlertTriangle, Lock, Mail, ShieldAlert } from 'lucide-react';
import { BrandLogo } from '../../components/civic/BrandLogo';
import { ApiError } from '../../lib/apiClient';
import { useAuth } from '../../store/authStore';
import type { UserRole } from '../../types/api';

function getRoleHomePath(role: UserRole): string {
  switch (role) {
    case 'OPD_RESPONDER':
      return '/opd';
    case 'VERIFIER':
      return '/verifier';
    case 'ADMIN':
      return '/admin';
    default:
      return '/';
  }
}

function getSafeNextPath(nextParam: string | null): string | null {
  if (!nextParam) return null;
  if (!nextParam.startsWith('/') || nextParam.startsWith('//')) return null;
  if (nextParam === '/login' || nextParam.startsWith('/login?') || nextParam === '/logout') {
    return null;
  }
  return nextParam;
}

export function LoginPage() {
  const { user, status, appearance, login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const safeNext = getSafeNextPath(searchParams.get('next'));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (status === 'authenticated' && user) {
    return <Navigate to={safeNext || getRoleHomePath(user.role)} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Email dan kata sandi wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      const authenticatedUser = await login(trimmedEmail, password);
      navigate(safeNext || getRoleHomePath(authenticatedUser.role), { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Gagal masuk ke sistem. Periksa koneksi Anda dan coba lagi.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div className="eg-surface" style={{ width: '100%', maxWidth: 440, overflow: 'hidden' }}>
        <div className="eg-ribbon-public" />
        <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Link to="/" style={{ textDecoration: 'none' }}>
            <BrandLogo inverted={appearance === 'dark'} height={34} />
          </Link>

          <div>
            <h1 style={{ fontSize: 20, fontWeight: 800 }}>Masuk Portal Instansi &amp; Verifikator</h1>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--color-text-secondary)' }}>
              Gunakan akun resmi OPD Responder, Verifikator Independen, atau Admin Sistem. Warga tidak
              memerlukan akun untuk memantau laporan publik atau mengirim bukti tambahan.
            </p>
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label
                htmlFor="login-email"
                style={{ fontSize: 12.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}
              >
                <Mail size={13} strokeWidth={1.75} />
                Email Instansi
              </label>
              <input
                id="login-email"
                type="email"
                className="eg-input"
                autoComplete="email"
                required
                disabled={submitting || status === 'loading'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@instansi.go.id"
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label
                htmlFor="login-password"
                style={{ fontSize: 12.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}
              >
                <Lock size={13} strokeWidth={1.75} />
                Kata Sandi
              </label>
              <input
                id="login-password"
                type="password"
                className="eg-input"
                autoComplete="current-password"
                required
                disabled={submitting || status === 'loading'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan kata sandi"
              />
            </div>

            {error && (
              <div
                role="alert"
                style={{
                  padding: '9px 12px',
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
                <AlertTriangle size={15} strokeWidth={1.75} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            <Button
              label={submitting ? 'Memverifikasi Kredensial...' : 'Masuk ke Portal'}
              variant="primary"
              size="md"
              type="submit"
              disabled={submitting || status === 'loading'}
            />
          </form>

          <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 12, fontSize: 12.5 }}>
            <Link to="/">← Kembali ke Forum Akuntabilitas Publik</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LogoutPage() {
  const { logout } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    void logout().finally(() => {
      if (active) {
        navigate('/', { replace: true });
      }
    });
    return () => {
      active = false;
    };
  }, [logout, navigate]);

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        minHeight: '60vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        fontSize: 13.5,
        color: 'var(--color-text-secondary)',
      }}
    >
      <div className="eg-mono" style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
        LOGOUT
      </div>
      <div>Mengakhiri sesi akun dan mengarahkan ke Forum Publik...</div>
    </div>
  );
}

export function ForbiddenPage() {
  const { user, role } = useAuth();
  const navigate = useNavigate();

  const actorLabel = user?.display_label || 'Publik (Warga)';

  const primaryAction = (() => {
    switch (role) {
      case 'OPD_RESPONDER':
        return { label: 'Ke Kotak Masuk OPD', to: '/opd' };
      case 'VERIFIER':
        return { label: 'Ke Konsol Verifikator', to: '/verifier' };
      case 'ADMIN':
        return { label: 'Ke Konsol Admin', to: '/admin' };
      default:
        return { label: 'Masuk Portal Instansi', to: '/login' };
    }
  })();

  return (
    <div className="eg-container" style={{ maxWidth: 560, paddingTop: 48 }}>
      <div className="eg-surface" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--eg-error-ink)', fontWeight: 700 }}>
          <ShieldAlert size={20} strokeWidth={1.75} />
          <span>403 — Batas Kewenangan Tata Kelola (RBAC)</span>
        </div>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--color-text-secondary)', lineHeight: 1.55 }}>
          Peran aktif Anda saat ini adalah <strong>{actorLabel}</strong>{' '}
          (<span className="eg-mono">{role}</span>). Demi mencegah konflik kepentingan, setiap peran
          (<strong>OPD Responder</strong>, <strong>Verifikator Independen</strong>, dan{' '}
          <strong>Admin Sistem</strong>) hanya dapat mengakses ruang kerja sesuai kewenangannya.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            label={primaryAction.label}
            variant="primary"
            size="sm"
            onClick={() => navigate(primaryAction.to)}
          />
          <Button label="Ke Forum Publik" variant="secondary" size="sm" onClick={() => navigate('/')} />
        </div>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  const { user, role } = useAuth();

  return (
    <div className="eg-container" style={{ maxWidth: 520, paddingTop: 48 }}>
      <div className="eg-surface" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h1 style={{ fontSize: 20, fontWeight: 800 }}>404 — Halaman Tidak Ditemukan</h1>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--color-text-secondary)' }}>
          Tautan yang Anda buka tidak tersedia di portal Eval Grand.
        </p>
        <div style={{ display: 'flex', gap: 12, fontSize: 13, fontWeight: 600, flexWrap: 'wrap' }}>
          <Link to="/">Beranda (/)</Link>
          <Link to="/r/kota-bandung">Pilot Kota Bandung (/r/kota-bandung)</Link>
          {user && role !== 'PUBLIC' && (
            <Link to={getRoleHomePath(role)}>Kembali ke Ruang Kerja ({role})</Link>
          )}
        </div>
      </div>
    </div>
  );
}
