import React from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router';
import {
  Activity,
  ClipboardCheck,
  FileSearch,
  Inbox,
  LogIn,
  Scale,
  ScrollText,
  ShieldCheck,
} from 'lucide-react';
import { useCore } from '../../store/coreStore';
import type { UserRole } from '../../types/core';
import { BrandLogo } from '../civic/BrandLogo';
import { DemoToolbar } from './DemoToolbar';

export function PublicShell() {
  const { state } = useCore();
  const isDark = state.appearance === 'dark';

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <div className="eg-ribbon-public" />
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 200,
          background: 'var(--color-background-surface)',
          borderBottom: '1px solid var(--color-border)',
        }}
      >
        <div
          className="eg-container"
          style={{
            minHeight: 62,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            flexWrap: 'wrap',
            paddingTop: 8,
            paddingBottom: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 24, flexWrap: 'wrap' }}>
            <Link to="/" style={{ textDecoration: 'none' }}>
              <BrandLogo inverted={isDark} height={28} />
            </Link>
            <nav aria-label="Navigasi Publik" style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              <NavLink to="/r/kota-bandung" style={navLinkStyle}>
                Wilayah Pilot
              </NavLink>
              <NavLink to="/needs-evidence" style={navLinkStyle}>
                Butuh Bukti
              </NavLink>
              <NavLink to="/scorecard" style={navLinkStyle}>
                Scorecard SLA
              </NavLink>
              <NavLink to="/audit-log" style={navLinkStyle}>
                Audit Log
              </NavLink>
            </nav>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Link
              to="/login"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 12.5,
                fontWeight: 600,
                color: 'var(--color-text-secondary)',
              }}
            >
              <LogIn size={14} strokeWidth={1.75} />
              Masuk Instansi
            </Link>
            <DemoToolbar inverted={false} />
          </div>
        </div>
      </header>

      <main style={{ flex: 1, padding: '24px 0 48px' }}>
        <Outlet />
      </main>

      <footer
        style={{
          borderTop: '1px solid var(--color-border)',
          background: 'var(--color-background-surface)',
          padding: '20px 0',
          fontSize: 12.5,
          color: 'var(--color-text-secondary)',
        }}
      >
        <div
          className="eg-container"
          style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 }}
        >
          <div>
            <strong>Eval Grand</strong> — Forum Akuntabilitas Publik Independen · Anti-<em>No Viral No Justice</em> &amp; Anti-<em>Trial by Social Media</em>.
          </div>
          <div style={{ display: 'flex', gap: 14 }}>
            <Link to="/scorecard">Scorecard SLA</Link>
            <Link to="/audit-log">Immutable Audit Log</Link>
            <Link to="/login">Portal OPD / Verifikator</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function OpdShell() {
  const { state } = useCore();
  const isDark = state.appearance === 'dark';

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <div className="eg-ribbon-opd" />
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 200,
          background: 'var(--color-background-surface)',
          borderBottom: '1px solid var(--color-border)',
        }}
      >
        <div
          className="eg-container-wide"
          style={{
            minHeight: 56,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            flexWrap: 'wrap',
            paddingTop: 6,
            paddingBottom: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <Link to="/opd" style={{ textDecoration: 'none' }}>
              <BrandLogo inverted={isDark} height={26} />
            </Link>
            <span
              className="eg-mono"
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: '3px 8px',
                borderRadius: 'var(--radius-inner)',
                background: 'var(--eg-teal-tint)',
                color: 'var(--eg-teal-ink)',
                border: '1px solid var(--eg-teal-border)',
              }}
            >
              OPD RESPONDER
            </span>
            <nav aria-label="Navigasi OPD" style={{ display: 'flex', gap: 4 }}>
              <NavLink to="/opd" end style={navLinkStyle}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Inbox size={14} strokeWidth={1.75} /> Kotak Masuk
                </span>
              </NavLink>
              <NavLink to="/opd/sla" style={navLinkStyle}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Activity size={14} strokeWidth={1.75} /> Monitor SLA
                </span>
              </NavLink>
            </nav>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Link to="/" style={{ fontSize: 12.5, fontWeight: 500 }}>
              Lihat Versi Publik →
            </Link>
            <DemoToolbar />
          </div>
        </div>
      </header>

      <div
        style={{
          background: 'var(--color-background-muted)',
          borderBottom: '1px solid var(--color-border)',
          padding: '6px 0',
          fontSize: 12,
          color: 'var(--color-text-secondary)',
        }}
      >
        <div className="eg-container-wide" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <span>
            Instansi Aktif: <strong style={{ color: 'var(--color-text-primary)' }}>{state.session.authorityName || 'Semua OPD Pilot'}</strong>
          </span>
          <span>
            Tata Kelola Independen: OPD tidak dapat menghapus atau menyembunyikan laporan warga. Setiap respon diaudit AI &amp; tercatat di Audit Log.
          </span>
        </div>
      </div>

      <main style={{ flex: 1, padding: '20px 0 44px' }}>
        <Outlet />
      </main>
    </div>
  );
}

export function VerifierShell() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <div className="eg-ribbon-verifier" />
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 200,
          background: '#141D33',
          color: '#EEF3FA',
          borderBottom: '1px solid #263659',
        }}
      >
        <div
          className="eg-container-wide"
          style={{
            minHeight: 56,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            flexWrap: 'wrap',
            paddingTop: 6,
            paddingBottom: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <Link to="/verifier" style={{ textDecoration: 'none' }}>
              <BrandLogo inverted height={26} />
            </Link>
            <span
              className="eg-mono"
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: '3px 8px',
                borderRadius: 'var(--radius-inner)',
                background: 'rgba(232, 185, 49, 0.16)',
                color: '#F2C94C',
                border: '1px solid rgba(232, 185, 49, 0.45)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <ShieldCheck size={12} strokeWidth={1.75} />
              OPERATOR INDEPENDEN · AUDIT AKTIF
            </span>
            <nav aria-label="Navigasi Verifikator" style={{ display: 'flex', gap: 4 }}>
              <NavLink to="/verifier" end style={darkNavLinkStyle}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <FileSearch size={14} strokeWidth={1.75} /> Antrean Gate
                </span>
              </NavLink>
              <NavLink to="/verifier/contributions" style={darkNavLinkStyle}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <ClipboardCheck size={14} strokeWidth={1.75} /> Kontribusi &amp; Sanggahan
                </span>
              </NavLink>
              <NavLink to="/verifier/audit" style={darkNavLinkStyle}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <ScrollText size={14} strokeWidth={1.75} /> Log Tata Kelola
                </span>
              </NavLink>
            </nav>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Link to="/" style={{ fontSize: 12.5, color: '#9FB0CA' }}>
              Forum Publik →
            </Link>
            <DemoToolbar inverted />
          </div>
        </div>
      </header>

      <main style={{ flex: 1, padding: '20px 0 44px' }}>
        <Outlet />
      </main>
    </div>
  );
}

export function RequireRole({
  allowed,
  children,
}: {
  allowed: UserRole[];
  children: React.ReactNode;
}) {
  const { state } = useCore();
  const location = useLocation();

  if (state.session.role === 'PUBLIC') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  if (!allowed.includes(state.session.role)) {
    return <Navigate to="/403" replace />;
  }
  return <>{children}</>;
}

function navLinkStyle({ isActive }: { isActive: boolean }): React.CSSProperties {
  return {
    padding: '6px 10px',
    borderRadius: 'var(--radius-element)',
    fontSize: 13,
    fontWeight: isActive ? 600 : 500,
    color: isActive ? 'var(--color-text-accent)' : 'var(--color-text-secondary)',
    background: isActive ? 'var(--color-accent-muted)' : 'transparent',
    textDecoration: 'none',
  };
}

function darkNavLinkStyle({ isActive }: { isActive: boolean }): React.CSSProperties {
  return {
    padding: '6px 10px',
    borderRadius: 'var(--radius-element)',
    fontSize: 13,
    fontWeight: isActive ? 600 : 500,
    color: isActive ? '#F2C94C' : '#C6D2E6',
    background: isActive ? 'rgba(255,255,255,0.1)' : 'transparent',
    textDecoration: 'none',
  };
}

export function GovernanceNoticeIcon() {
  return <Scale size={14} strokeWidth={1.75} />;
}
