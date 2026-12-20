'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Profile, UserRole } from '@/lib/types';

export interface DemoAccountOption {
  id: string;
  fullName: string;
  email: string;
  roleLabel: string;
  accountType: 'individual' | 'business';
  role: UserRole;
}

interface AuthContextValue {
  user: Profile | null;
  loading: boolean;
  backend: 'supabase' | 'postgres' | 'local-sandbox';
  demoAccounts: DemoAccountOption[];
  unreadAlerts: number;
  conversationCount: number;
  refreshSession: () => Promise<void>;
  switchDemoAccount: (userId: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [backend, setBackend] = useState<'supabase' | 'postgres' | 'local-sandbox'>('local-sandbox');
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountOption[]>([]);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [conversationCount, setConversationCount] = useState(0);

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/session', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setUser(data.user ?? null);
      setBackend(data.backend ?? 'local-sandbox');
      setDemoAccounts(data.demoAccounts ?? []);
      setUnreadAlerts(data.unreadAlerts ?? 0);
      setConversationCount(data.conversationCount ?? 0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const switchDemoAccount = useCallback(
    async (userId: string) => {
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'demo_switch', userId }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Could not switch account.');
      }
      await refreshSession();
    },
    [refreshSession]
  );

  const logout = useCallback(async () => {
    await fetch('/api/auth/session', { method: 'DELETE' });
    await refreshSession();
  }, [refreshSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        backend,
        demoAccounts,
        unreadAlerts,
        conversationCount,
        refreshSession,
        switchDemoAccount,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
