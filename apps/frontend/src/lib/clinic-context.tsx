'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from './api';

export type Role = 'OWNER' | 'STAFF' | 'VIEWER';
export type PlanTier = 'FREE' | 'PRO';
export type DemoPersona =
  'sunrise_owner' | 'sunrise_staff' | 'sunrise_viewer' | 'metro_owner' | 'sakura_owner';

export interface TenantMembership {
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  plan: PlanTier;
  appointmentQuota: number;
  currency?: string;
  qualifiedInvoiceNumber?: string | null;
  timezone?: string;
  role: Role;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  totpEnabled?: boolean;
}

export interface LoginResult {
  requiresTwoFactor?: boolean;
  challengeToken?: string;
}

interface ClinicContextValue {
  user: AuthUser | null;
  memberships: TenantMembership[];
  activeTenant: TenantMembership | null;
  loading: boolean;
  switchTenant: (tenantId: string) => void;
  demoLogin: (persona: DemoPersona) => Promise<void>;
  login: (email: string, password: string) => Promise<LoginResult>;
  verifyTwoFactorLogin: (challengeToken: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const ClinicContext = createContext<ClinicContextValue | null>(null);
const ACTIVE_TENANT_STORAGE_KEY = 'clinic_active_tenant_id';

export function ClinicProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [memberships, setMemberships] = useState<TenantMembership[]>([]);
  const [activeTenantId, setActiveTenantId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const syncActiveTenant = useCallback((list: TenantMembership[], preferredId?: string | null) => {
    const stored =
      preferredId ??
      (typeof window !== 'undefined'
        ? window.localStorage.getItem(ACTIVE_TENANT_STORAGE_KEY)
        : null);
    const match = list.find((m) => m.tenantId === stored) ?? list[0] ?? null;
    if (match) {
      setActiveTenantId(match.tenantId);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(ACTIVE_TENANT_STORAGE_KEY, match.tenantId);
      }
    } else {
      setActiveTenantId(null);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUser; memberships: TenantMembership[] }>(
        '/api/v1/auth/me',
      );
      setUser(res.user);
      setMemberships(res.memberships);
      syncActiveTenant(res.memberships);
    } catch {
      setUser(null);
      setMemberships([]);
      setActiveTenantId(null);
    } finally {
      setLoading(false);
    }
  }, [syncActiveTenant]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const switchTenant = useCallback(
    (tenantId: string) => {
      if (memberships.some((m) => m.tenantId === tenantId)) {
        setActiveTenantId(tenantId);
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(ACTIVE_TENANT_STORAGE_KEY, tenantId);
        }
      }
    },
    [memberships],
  );

  const demoLogin = useCallback(
    async (persona: DemoPersona) => {
      const res = await apiFetch<{
        user: AuthUser;
        activeTenantId: string | null;
        memberships: TenantMembership[];
      }>('/api/v1/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ persona }),
      });
      setUser(res.user);
      setMemberships(res.memberships);
      syncActiveTenant(res.memberships, res.activeTenantId);
    },
    [syncActiveTenant],
  );

  const login = useCallback(
    async (email: string, password: string): Promise<LoginResult> => {
      const res = await apiFetch<{
        requiresTwoFactor?: boolean;
        challengeToken?: string;
        user?: AuthUser;
        memberships?: TenantMembership[];
      }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });

      if (res.requiresTwoFactor && res.challengeToken) {
        return { requiresTwoFactor: true, challengeToken: res.challengeToken };
      }

      if (res.user && res.memberships) {
        setUser(res.user);
        setMemberships(res.memberships);
        syncActiveTenant(res.memberships);
      }
      return { requiresTwoFactor: false };
    },
    [syncActiveTenant],
  );

  const verifyTwoFactorLogin = useCallback(
    async (challengeToken: string, code: string) => {
      const res = await apiFetch<{ user: AuthUser; memberships: TenantMembership[] }>(
        '/api/v1/auth/2fa/verify-login',
        {
          method: 'POST',
          body: JSON.stringify({ challengeToken, code }),
        },
      );
      setUser(res.user);
      setMemberships(res.memberships);
      syncActiveTenant(res.memberships);
    },
    [syncActiveTenant],
  );

  const logout = useCallback(async () => {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    setUser(null);
    setMemberships([]);
    setActiveTenantId(null);
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(ACTIVE_TENANT_STORAGE_KEY);
    }
  }, []);

  const activeTenant = memberships.find((m) => m.tenantId === activeTenantId) ?? null;

  return (
    <ClinicContext.Provider
      value={{
        user,
        memberships,
        activeTenant,
        loading,
        switchTenant,
        demoLogin,
        login,
        verifyTwoFactorLogin,
        logout,
        refreshSession,
      }}
    >
      {children}
    </ClinicContext.Provider>
  );
}

export function useClinic() {
  const ctx = useContext(ClinicContext);
  if (!ctx) {
    throw new Error('useClinic must be used within ClinicProvider');
  }
  return ctx;
}
