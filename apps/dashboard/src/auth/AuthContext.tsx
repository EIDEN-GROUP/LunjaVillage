import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { LoginResponse, Permission, SessionUser } from '@lunja/contracts';
import { api, setUnauthorizedHandler } from '../lib/api';

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  login: (email: string, password: string, totp?: string) => Promise<{ mfaRequired: true; challengeToken: string } | { mfaRequired: false }>;
  verifyMfa: (challengeToken: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  can: (permission: Permission | Permission[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await api<{ user: SessionUser }>('/auth/me', { skipAuthRedirect: true });
      setUser(res.user);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await api<{ user: SessionUser }>('/auth/me', { skipAuthRedirect: true });
        if (alive) setUser(res.user);
      } catch {
        if (alive) setUser(null);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser((prev) => (prev ? null : prev));
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = useCallback(async (email: string, password: string, totp?: string) => {
    const res = await api<LoginResponse>('/auth/login', {
      method: 'POST',
      body: { email, password, ...(totp ? { totp } : {}) },
      skipAuthRedirect: true,
    });
    if (res.mfaRequired) return { mfaRequired: true as const, challengeToken: res.challengeToken };
    setUser(res.user);
    return { mfaRequired: false as const };
  }, []);

  const verifyMfa = useCallback(async (challengeToken: string, code: string) => {
    const res = await api<LoginResponse>('/auth/mfa/verify', {
      method: 'POST',
      body: { challengeToken, code },
      skipAuthRedirect: true,
    });
    if (!res.mfaRequired) setUser(res.user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST', skipAuthRedirect: true });
    } catch {
      /* clearing the local session is what matters */
    }
    setUser(null);
  }, []);

  const can = useCallback(
    (permission: Permission | Permission[]) => {
      if (!user) return false;
      const needed = Array.isArray(permission) ? permission : [permission];
      return needed.some((p) => user.permissions.includes(p));
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, login, verifyMfa, logout, refresh, can }),
    [user, loading, login, verifyMfa, logout, refresh, can],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Convenience hook for components that only need the signed-in user (never null inside the shell). */
export function useSessionUser(): SessionUser {
  const { user } = useAuth();
  if (!user) throw new Error('No authenticated user');
  return user;
}
