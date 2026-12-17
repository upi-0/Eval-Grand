import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Building2,
  ChevronDown,
  KeyRound,
  LogIn,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useAuth } from '../../store/authStore';
import type { AuthRole } from '../../types/api';

function getWorkspaceMeta(role: AuthRole): { path: string; label: string; badge: string } {
  switch (role) {
    case 'OPD_RESPONDER':
      return { path: '/opd', label: 'Portal OPD Responder', badge: 'OPD' };
    case 'VERIFIER':
      return { path: '/verifier', label: 'Konsol Verifikator', badge: 'VERIFIER' };
    case 'ADMIN':
      return { path: '/admin', label: 'Konsol Admin Sistem', badge: 'ADMIN' };
  }
}

export function SessionMenu({ inverted = false }: { inverted?: boolean }) {
  const { user, status, appearance, toggleAppearance, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      setMenuOpen(false);
      navigate('/');
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div
      ref={containerRef}
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 8 }}
    >
      <button
        type="button"
        onClick={toggleAppearance}
        aria-label={appearance === 'light' ? 'Aktifkan mode gelap' : 'Aktifkan mode terang'}
        title={appearance === 'light' ? 'Mode Gelap' : 'Mode Terang'}
        style={{
          background: inverted ? 'rgba(255,255,255,0.08)' : 'var(--color-background-muted)',
          color: inverted ? '#EEF3FA' : 'var(--color-text-primary)',
          border: `1px solid ${inverted ? 'rgba(255,255,255,0.18)' : 'var(--color-border)'}`,
          borderRadius: 'var(--radius-element)',
          width: 34,
          height: 34,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
        }}
      >
        {appearance === 'light' ? (
          <Moon size={16} strokeWidth={1.75} />
        ) : (
          <Sun size={16} strokeWidth={1.75} />
        )}
      </button>

      {status === 'authenticated' && user ? (
        <>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            style={{
              background: inverted ? 'rgba(255,255,255,0.08)' : 'var(--color-background-surface)',
              color: inverted ? '#EEF3FA' : 'var(--color-text-primary)',
              border: `1px solid ${inverted ? 'rgba(255,255,255,0.22)' : 'var(--color-border-emphasized)'}`,
              borderRadius: 'var(--radius-element)',
              padding: '5px 10px',
              fontSize: 12.5,
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              cursor: 'pointer',
            }}
          >
            {user.role === 'VERIFIER' ? (
              <ShieldCheck size={14} strokeWidth={1.75} />
            ) : user.role === 'ADMIN' ? (
              <KeyRound size={14} strokeWidth={1.75} />
            ) : (
              <Building2 size={14} strokeWidth={1.75} />
            )}
            <span
              style={{
                maxWidth: 160,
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
                background: inverted ? 'rgba(232, 185, 49, 0.2)' : 'var(--color-accent-muted)',
                color: inverted ? '#F2C94C' : 'var(--color-text-accent)',
              }}
            >
              {getWorkspaceMeta(user.role).badge}
            </span>
            <ChevronDown size={14} strokeWidth={1.75} />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="eg-surface"
              style={{
                position: 'absolute',
                top: 'calc(100% + 6px)',
                right: 0,
                width: 264,
                zIndex: 400,
                boxShadow: 'var(--shadow-med)',
                padding: 10,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                color: 'var(--color-text-primary)',
              }}
            >
              <div style={{ padding: '4px 6px 6px', borderBottom: '1px solid var(--color-border)' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text-primary)' }}>
                  {user.display_label}
                </div>
                <div className="eg-mono" style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
                  {user.email}
                </div>
                {user.authority_name && (
                  <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)', marginTop: 2 }}>
                    {user.authority_name}
                  </div>
                )}
              </div>

              <Link
                to={getWorkspaceMeta(user.role).path}
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                style={menuItemStyle(false)}
              >
                {user.role === 'VERIFIER' ? (
                  <ShieldCheck size={14} strokeWidth={1.75} />
                ) : user.role === 'ADMIN' ? (
                  <KeyRound size={14} strokeWidth={1.75} />
                ) : (
                  <Building2 size={14} strokeWidth={1.75} />
                )}
                <span>{getWorkspaceMeta(user.role).label}</span>
              </Link>

              <button
                type="button"
                role="menuitem"
                disabled={loggingOut}
                onClick={handleLogout}
                style={{
                  ...menuItemStyle(false),
                  color: 'var(--eg-error-ink)',
                }}
              >
                <LogOut size={14} strokeWidth={1.75} />
                <span>{loggingOut ? 'Keluar...' : 'Keluar'}</span>
              </button>
            </div>
          )}
        </>
      ) : (
        <Link
          to="/login"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 11px',
            borderRadius: 'var(--radius-element)',
            border: `1px solid ${inverted ? 'rgba(255,255,255,0.22)' : 'var(--color-border-emphasized)'}`,
            background: inverted ? 'rgba(255,255,255,0.08)' : 'var(--color-background-surface)',
            fontSize: 12.5,
            fontWeight: 600,
            color: inverted ? '#EEF3FA' : 'var(--color-text-primary)',
            textDecoration: 'none',
          }}
        >
          <LogIn size={14} strokeWidth={1.75} />
          Masuk Instansi
        </Link>
      )}
    </div>
  );
}

function menuItemStyle(active: boolean): React.CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    width: '100%',
    textAlign: 'left',
    padding: '7px 10px',
    borderRadius: 'var(--radius-element)',
    border: 'none',
    background: active ? 'var(--color-accent-muted)' : 'transparent',
    color: active ? 'var(--color-text-accent)' : 'var(--color-text-primary)',
    fontSize: 12.5,
    fontWeight: active ? 600 : 500,
    cursor: 'pointer',
    textDecoration: 'none',
  };
}
