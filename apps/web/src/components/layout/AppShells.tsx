import React, { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import {
  Activity,
  ArrowUpRight,
  Building2,
  ClipboardCheck,
  FileSearch,
  Inbox,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  Radar,
  Scale,
  ScrollText,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { useAuth } from '../../store/authStore';
import type { UserRole } from '../../types/api';
import { BrandLogo } from '../civic/BrandLogo';
import { SessionMenu } from './SessionMenu';

export function PublicShell() {
  const { appearance } = useAuth();
  const isDark = appearance === 'dark';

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
            <nav
              aria-label="Navigasi Publik"
              style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}
            >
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
            <SessionMenu inverted={false} />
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
            <strong>Eval Grand</strong> — Forum Akuntabilitas Publik Independen · Anti-
            <em>No Viral No Justice</em> &amp; Anti-<em>Trial by Social Media</em>.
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
  const { user, appearance } = useAuth();
  const isDark = appearance === 'dark';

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
            <Building2
              size={16}
              strokeWidth={1.75}
              style={{ color: 'var(--eg-teal-ink)' }}
              aria-label="OPD Responder"
            >
              <title>OPD Responder</title>
            </Building2>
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
            <SessionMenu />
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
        <div
          className="eg-container-wide"
          style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}
        >
          <span>
            Instansi Aktif:{' '}
            <strong style={{ color: 'var(--color-text-primary)' }}>
              {user?.authority_name || 'Instansi Terverifikasi'}
            </strong>
          </span>
          <span>
            Tata Kelola Independen: OPD tidak dapat menghapus atau menyembunyikan laporan warga.
            Setiap respon diaudit AI &amp; tercatat di Audit Log.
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
            <ShieldCheck
              size={16}
              strokeWidth={1.75}
              color="#F2C94C"
              aria-label="Operator Independen"
            >
              <title>Operator Independen</title>
            </ShieldCheck>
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
            <SessionMenu inverted />
          </div>
        </div>
      </header>

      <main style={{ flex: 1, padding: '20px 0 44px' }}>
        <Outlet />
      </main>
    </div>
  );
}

export function AdminShell() {
  const { user, appearance, toggleAppearance, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Close mobile drawer automatically on route change
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  // Close mobile drawer on Escape key
  useEffect(() => {
    if (!drawerOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [drawerOpen]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      navigate('/');
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="eg-admin-shell">
      {/* Mobile / Tablet Compact Dark Header (< 1024px) */}
      <header className="eg-admin-mobile-bar">
        <div className="eg-ribbon-verifier" />
        <div
          style={{
            minHeight: 52,
            padding: '6px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              onClick={() => setDrawerOpen((prev) => !prev)}
              aria-label={drawerOpen ? 'Tutup menu navigasi admin' : 'Buka menu navigasi admin'}
              aria-expanded={drawerOpen}
              aria-controls="admin-sidebar-nav"
              style={{
                width: 36,
                height: 36,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'rgba(255,255,255,0.08)',
                color: '#EEF3FA',
                border: '1px solid #233352',
                borderRadius: 'var(--radius-element)',
                cursor: 'pointer',
              }}
            >
              {drawerOpen ? <X size={18} strokeWidth={1.75} /> : <Menu size={18} strokeWidth={1.75} />}
            </button>
            <Link to="/admin" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
              <BrandLogo inverted height={22} />
            </Link>
          </div>
          <span
            className="eg-mono"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 11,
              fontWeight: 600,
              color: '#64C3C1',
              letterSpacing: '0.04em',
            }}
          >
            <KeyRound size={12} strokeWidth={1.75} />
            ADMIN SISTEM
          </span>
        </div>
      </header>

      {/* Mobile Drawer Backdrop */}
      <div
        className={`eg-admin-drawer-backdrop${drawerOpen ? ' is-open' : ''}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />

      {/* Dedicated Left Dark Sidebar (>= 1024px fixed 248px; < 1024px slide-over drawer) */}
      <aside
        id="admin-sidebar-nav"
        aria-label="Sidebar Konsol Admin"
        className={`eg-admin-sidebar${drawerOpen ? ' is-open' : ''}`}
      >
        <div className="eg-ribbon-verifier" />

        {/* Brand & Admin Zone Signifier */}
        <div
          style={{
            padding: '18px 16px 16px',
            borderBottom: '1px solid #233352',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <Link to="/admin" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
            <BrandLogo inverted height={24} />
          </Link>
          <div
            className="eg-mono"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: '0.06em',
              color: '#64C3C1',
            }}
          >
            <KeyRound size={13} strokeWidth={1.75} />
            <span>ADMIN SISTEM</span>
          </div>
        </div>

        {/* Vertical Navigation Rail */}
        <nav
          aria-label="Navigasi Admin"
          style={{
            padding: '14px 0',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          <div
            className="eg-mono"
            style={{
              padding: '0 16px 6px',
              fontSize: 10.5,
              fontWeight: 600,
              letterSpacing: '0.07em',
              color: '#8395B2',
              textTransform: 'uppercase',
            }}
          >
            Operasional
          </div>
          <NavLink to="/admin" end className="eg-admin-sidebar-link">
            <Building2 size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />
            <span>Instansi &amp; Akun OPD</span>
          </NavLink>
          <NavLink to="/admin/crawler" className="eg-admin-sidebar-link">
            <Radar size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />
            <span>Crawler Manager</span>
          </NavLink>
        </nav>

        {/* Bottom-Anchored Sidebar Footer */}
        <div
          style={{
            marginTop: 'auto',
            borderTop: '1px solid #233352',
            padding: '14px 14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <Link to="/" className="eg-admin-sidebar-action">
            <span>Forum Publik →</span>
            <ArrowUpRight size={14} strokeWidth={1.75} style={{ color: '#8395B2' }} />
          </Link>

          <button
            type="button"
            onClick={toggleAppearance}
            className="eg-admin-sidebar-action"
            aria-label={appearance === 'light' ? 'Aktifkan mode gelap' : 'Aktifkan mode terang'}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              {appearance === 'light' ? (
                <Moon size={14} strokeWidth={1.75} />
              ) : (
                <Sun size={14} strokeWidth={1.75} />
              )}
              <span>{appearance === 'light' ? 'Mode Gelap' : 'Mode Terang'}</span>
            </span>
          </button>

          {user && (
            <div
              style={{
                marginTop: 4,
                paddingTop: 10,
                borderTop: '1px solid #233352',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: '#EEF3FA',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {user.display_label}
                  </span>
                  <span
                    className="eg-mono"
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      padding: '1px 5px',
                      borderRadius: 'var(--radius-inner)',
                      background: 'rgba(232, 185, 49, 0.2)',
                      color: '#F2C94C',
                      flexShrink: 0,
                    }}
                  >
                    ADMIN
                  </span>
                </div>
                <span
                  className="eg-mono"
                  style={{
                    fontSize: 11.5,
                    color: '#8395B2',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {user.email}
                </span>
              </div>

              <button
                type="button"
                disabled={loggingOut}
                onClick={handleLogout}
                className="eg-admin-sidebar-action"
                style={{
                  color: '#F6828C',
                  borderColor: 'rgba(246, 130, 140, 0.3)',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <LogOut size={14} strokeWidth={1.75} />
                  <span>{loggingOut ? 'Keluar...' : 'Keluar'}</span>
                </span>
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="eg-admin-main">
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
  const { user, status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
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
          gap: 10,
          color: 'var(--color-text-secondary)',
          fontSize: 13.5,
        }}
      >
        <div className="eg-mono" style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
          AUTH CHECK
        </div>
        <div>Memverifikasi sesi akun...</div>
      </div>
    );
  }

  if (status === 'anonymous' || !user) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }

  if (!allowed.includes(user.role)) {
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
