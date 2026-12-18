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
  LogIn,
  LogOut,
  MapPin,
  Menu,
  Radar,
  Scale,
  ScrollText,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../../store/authStore';
import type { UserRole } from '../../types/api';
import { BrandLogo } from '../civic/BrandLogo';
import { getWorkspaceMeta, SessionMenu } from './SessionMenu';

const PUBLIC_NAV_ITEMS: SidebarNavItem[] = [
  {
    to: '/r/kota-bandung',
    label: 'Wilayah Pilot',
    icon: <MapPin size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />,
  },
  {
    to: '/needs-evidence',
    label: 'Butuh Bukti',
    icon: <FileSearch size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />,
  },
  {
    to: '/scorecard',
    label: 'Scorecard SLA',
    icon: <Activity size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />,
  },
  {
    to: '/audit-log',
    label: 'Audit Log',
    icon: <ScrollText size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />,
  },
];

const OPD_NAV_ITEMS: SidebarNavItem[] = [
  {
    to: '/opd',
    label: 'Kotak Masuk',
    icon: <Inbox size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />,
    end: true,
  },
  {
    to: '/opd/sla',
    label: 'Monitor SLA',
    icon: <Activity size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />,
  },
];

interface MobileTopbarDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  drawerId: string;
  ariaLabel: string;
  navAriaLabel: string;
  ribbonClassName: string;
  homeTo: string;
  sectionLabel: string;
  navItems: SidebarNavItem[];
  showPublicLink?: boolean;
  showWorkspaceLink?: boolean;
}

function MobileTopbarDrawer({
  isOpen,
  onClose,
  drawerId,
  ariaLabel,
  navAriaLabel,
  ribbonClassName,
  homeTo,
  sectionLabel,
  navItems,
  showPublicLink = false,
  showWorkspaceLink = false,
}: MobileTopbarDrawerProps) {
  const { user, status, appearance, logout } = useAuth();
  const isDark = appearance === 'dark';
  const location = useLocation();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    onClose();
  }, [location.pathname, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      onClose();
      navigate('/');
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <>
      <div
        className={`eg-mobile-drawer-backdrop${isOpen ? ' is-open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        id={drawerId}
        aria-label={ariaLabel}
        className={`eg-mobile-drawer${isOpen ? ' is-open' : ''}`}
      >
        <div className={ribbonClassName} />

        {/* Drawer Brand Header */}
        <div
          style={{
            padding: '14px 14px 14px 16px',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <Link
            to={homeTo}
            onClick={onClose}
            style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}
          >
            <BrandLogo inverted={isDark} height={24} />
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup menu navigasi"
            style={{
              width: 32,
              height: 32,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--color-background-muted)',
              color: 'var(--color-text-primary)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-element)',
              cursor: 'pointer',
            }}
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        {/* Vertical Navigation Rail */}
        <nav
          aria-label={navAriaLabel}
          style={{
            padding: '14px 0',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          <div
            style={{
              padding: '0 16px 6px',
              fontSize: 10.5,
              fontWeight: 600,
              letterSpacing: '0.07em',
              color: 'var(--color-text-muted)',
              textTransform: 'uppercase',
            }}
          >
            {sectionLabel}
          </div>
          {navItems.map((item) => {
            const overrideActive = item.isActiveOverride?.(location.pathname) ?? false;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onClose}
                className={({ isActive }) =>
                  `eg-admin-sidebar-link${isActive || overrideActive ? ' is-active' : ''}`
                }
              >
                {item.icon}
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom-Anchored Drawer Footer */}
        <div
          style={{
            marginTop: 'auto',
            borderTop: '1px solid var(--color-border)',
            padding: '14px 14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {showPublicLink && (
            <Link to="/" onClick={onClose} className="eg-admin-sidebar-action">
              <span>Lihat Versi Publik →</span>
              <ArrowUpRight size={14} strokeWidth={1.75} style={{ color: 'var(--color-text-muted)' }} />
            </Link>
          )}

          {status === 'authenticated' && user ? (
            <div
              style={{
                marginTop: 4,
                paddingTop: 10,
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
                      color: 'var(--color-text-primary)',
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
                      background: 'var(--color-accent-muted)',
                      color: 'var(--color-text-accent)',
                      flexShrink: 0,
                    }}
                  >
                    {getWorkspaceMeta(user.role).badge}
                  </span>
                </div>
                <span
                  className="eg-mono"
                  style={{
                    fontSize: 11.5,
                    color: 'var(--color-text-muted)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {user.email}
                </span>
                {user.authority_name && (
                  <span
                    style={{
                      fontSize: 11.5,
                      color: 'var(--color-text-secondary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {user.authority_name}
                  </span>
                )}
              </div>

              {showWorkspaceLink && (
                <Link
                  to={getWorkspaceMeta(user.role).path}
                  onClick={onClose}
                  className="eg-admin-sidebar-action"
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    {user.role === 'VERIFIER' ? (
                      <ShieldCheck size={14} strokeWidth={1.75} />
                    ) : user.role === 'ADMIN' ? (
                      <KeyRound size={14} strokeWidth={1.75} />
                    ) : (
                      <Building2 size={14} strokeWidth={1.75} />
                    )}
                    <span>{getWorkspaceMeta(user.role).label}</span>
                  </span>
                  <ArrowUpRight size={14} strokeWidth={1.75} style={{ color: 'var(--color-text-muted)' }} />
                </Link>
              )}

              <button
                type="button"
                disabled={loggingOut}
                onClick={handleLogout}
                className="eg-admin-sidebar-action"
                style={{
                  color: 'var(--eg-error-ink)',
                  borderBottomColor: 'var(--eg-error-border)',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <LogOut size={14} strokeWidth={1.75} />
                  <span>{loggingOut ? 'Keluar...' : 'Keluar'}</span>
                </span>
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              onClick={onClose}
              className="eg-admin-sidebar-action"
              style={{
                marginTop: 4,
                fontWeight: 600,
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <LogIn size={14} strokeWidth={1.75} />
                <span>Masuk Instansi</span>
              </span>
              <ArrowUpRight size={14} strokeWidth={1.75} style={{ color: 'var(--color-text-muted)' }} />
            </Link>
          )}
        </div>
      </aside>
    </>
  );
}

export function PublicShell() {
  const { appearance } = useAuth();
  const isDark = appearance === 'dark';
  const [drawerOpen, setDrawerOpen] = useState(false);
  const closeDrawer = React.useCallback(() => setDrawerOpen(false), []);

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
            minHeight: 58,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            paddingTop: 8,
            paddingBottom: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
            <button
              type="button"
              className="eg-topbar-mobile-toggle"
              onClick={() => setDrawerOpen((prev) => !prev)}
              aria-label={drawerOpen ? 'Tutup menu navigasi publik' : 'Buka menu navigasi publik'}
              aria-expanded={drawerOpen}
              aria-controls="public-mobile-sidebar"
            >
              {drawerOpen ? <X size={18} strokeWidth={1.75} /> : <Menu size={18} strokeWidth={1.75} />}
            </button>
            <Link to="/" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
              <BrandLogo inverted={isDark} height={26} />
            </Link>
            <nav aria-label="Navigasi Publik" className="eg-topbar-desktop-nav" style={{ marginLeft: 10 }}>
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

          <div className="eg-topbar-desktop-actions">
            <SessionMenu inverted={false} />
          </div>
        </div>
      </header>

      <MobileTopbarDrawer
        isOpen={drawerOpen}
        onClose={closeDrawer}
        drawerId="public-mobile-sidebar"
        ariaLabel="Sidebar Navigasi Publik"
        navAriaLabel="Navigasi Publik Mobile"
        ribbonClassName="eg-ribbon-public"
        homeTo="/"
        sectionLabel="Navigasi Publik"
        navItems={PUBLIC_NAV_ITEMS}
        showWorkspaceLink
      />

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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const closeDrawer = React.useCallback(() => setDrawerOpen(false), []);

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
            paddingTop: 6,
            paddingBottom: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <button
              type="button"
              className="eg-topbar-mobile-toggle"
              onClick={() => setDrawerOpen((prev) => !prev)}
              aria-label={drawerOpen ? 'Tutup menu navigasi OPD' : 'Buka menu navigasi OPD'}
              aria-expanded={drawerOpen}
              aria-controls="opd-mobile-sidebar"
            >
              {drawerOpen ? <X size={18} strokeWidth={1.75} /> : <Menu size={18} strokeWidth={1.75} />}
            </button>
            <Link to="/opd" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
              <BrandLogo inverted={isDark} height={26} />
            </Link>
            <Building2
              size={16}
              strokeWidth={1.75}
              style={{ color: 'var(--eg-teal-ink)', flexShrink: 0 }}
              aria-label="OPD Responder"
            >
              <title>OPD Responder</title>
            </Building2>
            <nav aria-label="Navigasi OPD" className="eg-topbar-desktop-nav">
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

          <div className="eg-topbar-desktop-actions" style={{ gap: 12 }}>
            <Link to="/" style={{ fontSize: 12.5, fontWeight: 500 }}>
              Lihat Versi Publik →
            </Link>
            <SessionMenu />
          </div>
        </div>
      </header>

      <MobileTopbarDrawer
        isOpen={drawerOpen}
        onClose={closeDrawer}
        drawerId="opd-mobile-sidebar"
        ariaLabel="Sidebar Navigasi OPD"
        navAriaLabel="Navigasi OPD Mobile"
        ribbonClassName="eg-ribbon-opd"
        homeTo="/opd"
        sectionLabel="Portal OPD"
        navItems={OPD_NAV_ITEMS}
        showPublicLink
      />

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

interface SidebarNavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  end?: boolean;
  isActiveOverride?: (pathname: string) => boolean;
}

interface SidebarConsoleShellProps {
  homeTo: string;
  sidebarId: string;
  sidebarAriaLabel: string;
  navAriaLabel: string;
  mobileMenuName: string;
  sectionLabel: string;
  navItems: SidebarNavItem[];
}

function SidebarConsoleShell({
  homeTo,
  sidebarId,
  sidebarAriaLabel,
  navAriaLabel,
  mobileMenuName,
  sectionLabel,
  navItems,
}: SidebarConsoleShellProps) {
  const { user, appearance, logout } = useAuth();
  const isDark = appearance === 'dark';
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
              aria-label={
                drawerOpen
                  ? `Tutup menu navigasi ${mobileMenuName}`
                  : `Buka menu navigasi ${mobileMenuName}`
              }
              aria-expanded={drawerOpen}
              aria-controls={sidebarId}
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
            <Link to={homeTo} style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
              <BrandLogo inverted height={22} />
            </Link>
          </div>
        </div>
      </header>

      {/* Mobile Drawer Backdrop */}
      <div
        className={`eg-admin-drawer-backdrop${drawerOpen ? ' is-open' : ''}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />

      {/* Dedicated Left Sidebar (>= 1024px fixed 248px; < 1024px slide-over drawer) */}
      <aside
        id={sidebarId}
        aria-label={sidebarAriaLabel}
        className={`eg-admin-sidebar${drawerOpen ? ' is-open' : ''}`}
      >
        <div className="eg-ribbon-verifier" />

        {/* Brand */}
        <div
          style={{
            padding: '18px 16px 16px',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <Link to={homeTo} style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
            <BrandLogo inverted={isDark} height={24} />
          </Link>
        </div>

        {/* Vertical Navigation Rail */}
        <nav
          aria-label={navAriaLabel}
          style={{
            padding: '14px 0',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          <div
            style={{
              padding: '0 16px 6px',
              fontSize: 10.5,
              fontWeight: 600,
              letterSpacing: '0.07em',
              color: 'var(--color-text-muted)',
              textTransform: 'uppercase',
            }}
          >
            {sectionLabel}
          </div>
          {navItems.map((item) => {
            const overrideActive = item.isActiveOverride?.(location.pathname) ?? false;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `eg-admin-sidebar-link${isActive || overrideActive ? ' is-active' : ''}`
                }
              >
                {item.icon}
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom-Anchored Sidebar Footer */}
        <div
          style={{
            marginTop: 'auto',
            borderTop: '1px solid var(--color-border)',
            padding: '14px 14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <Link to="/" className="eg-admin-sidebar-action">
            <span>Forum Publik →</span>
            <ArrowUpRight size={14} strokeWidth={1.75} style={{ color: 'var(--color-text-muted)' }} />
          </Link>

          {user && (
            <div
              style={{
                marginTop: 4,
                paddingTop: 10,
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
                      color: 'var(--color-text-accent)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {user.display_label}
                  </span>
                </div>
                <span
                  className="eg-mono"
                  style={{
                    fontSize: 11.5,
                    color: 'var(--color-text-muted)',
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
                  color: 'var(--eg-error-ink)',
                  borderBottomColor: 'var(--eg-error-border)',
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

const VERIFIER_NAV_ITEMS: SidebarNavItem[] = [
  {
    to: '/verifier',
    label: 'Antrean Gate',
    icon: <FileSearch size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />,
    end: true,
    isActiveOverride: (pathname) => pathname.startsWith('/verifier/review/'),
  },
  {
    to: '/verifier/contributions',
    label: 'Kontribusi & Sanggahan',
    icon: <ClipboardCheck size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />,
  },
  {
    to: '/verifier/audit',
    label: 'Log Tata Kelola',
    icon: <ScrollText size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />,
  },
];

const ADMIN_NAV_ITEMS: SidebarNavItem[] = [
  {
    to: '/admin',
    label: 'Instansi & Akun OPD',
    icon: <Building2 size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />,
    end: true,
  },
  {
    to: '/admin/crawler',
    label: 'Crawler Manager',
    icon: <Radar size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />,
  },
  {
    to: '/admin/audit',
    label: 'Log Tata Kelola',
    icon: <ScrollText size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />,
  },
];

export function VerifierShell() {
  return (
    <SidebarConsoleShell
      homeTo="/verifier"
      sidebarId="verifier-sidebar-nav"
      sidebarAriaLabel="Sidebar Konsol Verifikator"
      navAriaLabel="Navigasi Verifikator"
      mobileMenuName="verifikator"
      sectionLabel="Operasional"
      navItems={VERIFIER_NAV_ITEMS}
    />
  );
}

export function AdminShell() {
  return (
    <SidebarConsoleShell
      homeTo="/admin"
      sidebarId="admin-sidebar-nav"
      sidebarAriaLabel="Sidebar Konsol Admin"
      navAriaLabel="Navigasi Admin"
      mobileMenuName="admin"
      sectionLabel="Operasional"
      navItems={ADMIN_NAV_ITEMS}
    />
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

export function GovernanceNoticeIcon() {
  return <Scale size={14} strokeWidth={1.75} />;
}
