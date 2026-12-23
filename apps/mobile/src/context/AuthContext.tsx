import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { marketlyApi } from '@/lib/mobileClient';
import type { BootstrapPayload, UserProfile } from '@/types/marketly';

interface AuthContextValue {
  user: UserProfile | null;
  bootstrap: BootstrapPayload | null;
  loading: boolean;
  dataRevision: number;
  bumpDataRevision: () => void;
  refreshSession: () => Promise<void>;
  signIn: (emailOrPhone: string, password: string) => Promise<UserProfile>;
  signUp: (input: {
    fullName: string;
    email: string;
    phone?: string;
    password: string;
    state: string;
    city: string;
    area?: string;
  }) => Promise<UserProfile>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [dataRevision, setDataRevision] = useState(0);

  const bumpDataRevision = useCallback(() => {
    setDataRevision((n) => n + 1);
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const data = await marketlyApi.bootstrap();
      setBootstrap(data);
      setUser(data.user);
    } catch {
      // Offline / unreachable error is handled per-screen
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const signIn = useCallback(
    async (emailOrPhone: string, password: string) => {
      const res = await marketlyApi.login(emailOrPhone, password);
      setUser(res.user);
      bumpDataRevision();
      await refreshSession();
      return res.user;
    },
    [bumpDataRevision, refreshSession]
  );

  const signUp = useCallback(
    async (input: {
      fullName: string;
      email: string;
      phone?: string;
      password: string;
      state: string;
      city: string;
      area?: string;
    }) => {
      const res = await marketlyApi.register(input);
      setUser(res.user);
      bumpDataRevision();
      await refreshSession();
      return res.user;
    },
    [bumpDataRevision, refreshSession]
  );

  const signOut = useCallback(async () => {
    await marketlyApi.logout();
    setUser(null);
    bumpDataRevision();
    await refreshSession();
  }, [bumpDataRevision, refreshSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        bootstrap,
        loading,
        dataRevision,
        bumpDataRevision,
        refreshSession,
        signIn,
        signUp,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
