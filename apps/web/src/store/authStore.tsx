import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ApiError, authApi } from '../lib/apiClient';
import type { AuthUser, UserRole } from '../types/api';

const APPEARANCE_STORAGE_KEY = 'eval_grand_appearance_v1';

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous';
export type AppearanceMode = 'light' | 'dark';

export interface AuthContextValue {
  user: AuthUser | null;
  role: UserRole;
  status: AuthStatus;
  appearance: AppearanceMode;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<AuthUser | null>;
  setAppearance: (mode: AppearanceMode) => void;
  toggleAppearance: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  // Always initialize to 'light' so SSR HTML matches initial client hydration
  const [appearance, setAppearanceState] = useState<AppearanceMode>('light');

  // Hydrate persisted appearance preference on client only
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') {
        setAppearanceState(saved);
      }
    } catch {
      // Ignore storage errors (private mode, etc.)
    }
  }, []);

  // Sync data-eg-appearance attribute on <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-eg-appearance', appearance);
    try {
      window.localStorage.setItem(APPEARANCE_STORAGE_KEY, appearance);
    } catch {
      // Ignore storage errors
    }
  }, [appearance]);

  const refreshSession = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const res = await authApi.me();
      setUser(res.user);
      setStatus('authenticated');
      return res.user;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        setStatus('anonymous');
        return null;
      }
      // On transient network error, treat as anonymous so UI remains usable
      setUser(null);
      setStatus('anonymous');
      return null;
    }
  }, []);

  // Hydrate auth session on client mount
  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = useCallback(async (email: string, password: string): Promise<AuthUser> => {
    const res = await authApi.login(email, password);
    setUser(res.user);
    setStatus('authenticated');
    return res.user;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await authApi.logout();
    } catch {
      // Even if session is already expired/revoked on server, clear client state
    } finally {
      setUser(null);
      setStatus('anonymous');
    }
  }, []);

  const setAppearance = useCallback((mode: AppearanceMode) => {
    setAppearanceState(mode);
  }, []);

  const toggleAppearance = useCallback(() => {
    setAppearanceState((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const role: UserRole = user?.role ?? 'PUBLIC';

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      role,
      status,
      appearance,
      login,
      logout,
      refreshSession,
      setAppearance,
      toggleAppearance,
    }),
    [user, role, status, appearance, login, logout, refreshSession, setAppearance, toggleAppearance],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
