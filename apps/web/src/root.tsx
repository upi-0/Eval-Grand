import React from 'react';
import {
  isRouteErrorResponse,
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from 'react-router';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import './styles/eval-grand.css';
import { Theme } from '@astryxdesign/core/theme';
import { defaultThemeSlug, themes } from './astryx-themes';
import { AuthProvider, useAuth } from './store/authStore';

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" data-eg-appearance="light">
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <link rel="icon" type="image/svg+xml" href="/brand/logo-mark.svg" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap"
          rel="stylesheet"
        />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

function ThemedOutlet() {
  const { appearance } = useAuth();
  return (
    <Theme theme={themes[defaultThemeSlug]} mode={appearance}>
      <Outlet />
    </Theme>
  );
}

export default function Root() {
  return (
    <AuthProvider>
      <ThemedOutlet />
    </AuthProvider>
  );
}

export function ErrorBoundary({ error }: { error: unknown }) {
  let status = 500;
  let title = 'Terjadi Kesalahan Sistem';
  let message = 'Maaf, halaman tidak dapat dimuat saat ini. Silakan coba beberapa saat lagi.';

  if (isRouteErrorResponse(error)) {
    status = error.status;
    title =
      error.status === 404
        ? 'Halaman Tidak Ditemukan'
        : error.status === 403
          ? 'Akses Ditolak'
          : `Kesalahan ${error.status}`;
    message = typeof error.data === 'string' && error.data.trim() ? error.data : error.statusText;
  } else if (error instanceof Error) {
    message = error.message;
  }

  return (
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      <div
        className="eg-container"
        style={{
          minHeight: '70vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          justifyContent: 'center',
          gap: 12,
          paddingTop: 48,
          paddingBottom: 48,
        }}
      >
        <span
          className="eg-mono"
          style={{
            fontSize: 12,
            fontWeight: 700,
            padding: '3px 8px',
            background: 'var(--eg-error-tint)',
            color: 'var(--eg-error-ink)',
            border: '1px solid var(--eg-error-border)',
          }}
        >
          HTTP {status}
        </span>
        <h1 className="eg-heading" style={{ fontSize: 26, fontWeight: 800, margin: 0 }}>
          {title}
        </h1>
        <p style={{ margin: 0, maxWidth: 560, color: 'var(--color-text-secondary)', fontSize: 14 }}>
          {message}
        </p>
        <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
          <Link
            to="/"
            style={{
              padding: '8px 14px',
              background: 'var(--color-accent)',
              color: 'var(--color-on-accent)',
              borderRadius: 'var(--radius-element)',
              fontSize: 13,
              fontWeight: 600,
              textDecoration: 'none',
            }}
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    </Theme>
  );
}
