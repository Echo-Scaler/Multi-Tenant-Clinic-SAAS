'use client';

import {
  Building2,
  CalendarDays,
  CreditCard,
  FileText,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { type Role, useClinic } from '@/lib/clinic-context';

const NAV_ITEMS: Array<{
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: Role[];
}> = [
  {
    href: '/dashboard',
    label: 'Overview',
    icon: LayoutDashboard,
    roles: ['OWNER', 'STAFF', 'VIEWER'],
  },
  {
    href: '/dashboard/patients',
    label: 'Patients',
    icon: Users,
    roles: ['OWNER', 'STAFF', 'VIEWER'],
  },
  {
    href: '/dashboard/appointments',
    label: 'Appointments',
    icon: CalendarDays,
    roles: ['OWNER', 'STAFF', 'VIEWER'],
  },
  {
    href: '/dashboard/invoices',
    label: 'Invoices',
    icon: FileText,
    roles: ['OWNER', 'STAFF', 'VIEWER'],
  },
  { href: '/dashboard/team', label: 'Team & Roles', icon: ShieldCheck, roles: ['OWNER'] },
  { href: '/dashboard/billing', label: 'Plan & Billing', icon: CreditCard, roles: ['OWNER'] },
];

export function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, memberships, activeTenant, switchTenant, logout, loading } = useClinic();

  async function handleLogout() {
    await logout();
    router.push('/login');
    router.refresh();
  }

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg-canvas)' }}>
      <aside
        style={{
          width: '260px',
          background: 'var(--bg-sidebar)',
          color: '#f8fafc',
          padding: '1.5rem 1rem',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          flexShrink: 0,
        }}
      >
        <div>
          <div
            style={{ padding: '0 0.5rem 1.5rem', borderBottom: '1px solid rgba(255,255,255,0.1)' }}
          >
            <div
              style={{
                fontSize: '0.7rem',
                fontWeight: 700,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: '#5eead4',
              }}
            >
              ClinicSaaS Multi-Tenant
            </div>
            <div style={{ fontSize: '1.125rem', fontWeight: 700, marginTop: '0.25rem' }}>
              {activeTenant?.tenantName ?? 'Loading Clinic...'}
            </div>
            {activeTenant && (
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.625rem' }}>
                <span
                  className={activeTenant.plan === 'PRO' ? 'badge badge-pro' : 'badge badge-warn'}
                >
                  {activeTenant.plan}
                </span>
                <span className="badge badge-free">{activeTenant.role}</span>
              </div>
            )}
          </div>

          <nav
            aria-label="Main Navigation"
            style={{
              marginTop: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.375rem',
            }}
          >
            {NAV_ITEMS.filter(
              (item) => !activeTenant || item.roles.includes(activeTenant.role),
            ).map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    minHeight: '44px',
                    padding: '0.625rem 0.875rem',
                    borderRadius: '10px',
                    textDecoration: 'none',
                    fontSize: '0.9rem',
                    fontWeight: isActive ? 700 : 500,
                    color: isActive ? '#ffffff' : '#cbd5e1',
                    background: isActive ? 'rgba(20, 184, 166, 0.22)' : 'transparent',
                  }}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '1rem' }}>
          {user && (
            <div style={{ padding: '0 0.5rem 0.75rem', fontSize: '0.8rem', color: '#94a3b8' }}>
              <div style={{ color: '#f8fafc', fontWeight: 600 }}>{user.fullName}</div>
              <div>{user.email}</div>
            </div>
          )}
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="btn"
            style={{
              width: '100%',
              justifyContent: 'flex-start',
              background: 'rgba(255,255,255,0.06)',
              color: '#f8fafc',
            }}
          >
            <LogOut size={16} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <header
          style={{
            background: '#ffffff',
            borderBottom: '1px solid var(--border-hairline)',
            padding: '0.875rem 2rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <Building2 size={18} color="var(--accent-primary)" />
            <label
              htmlFor="tenant-switcher"
              style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}
            >
              Active Clinic:
            </label>
            <select
              id="tenant-switcher"
              data-testid="tenant-switcher"
              value={activeTenant?.tenantId ?? ''}
              onChange={(e) => switchTenant(e.target.value)}
              className="input"
              style={{
                width: 'auto',
                minWidth: '230px',
                minHeight: '40px',
                padding: '0.375rem 0.75rem',
              }}
            >
              {memberships.map((m) => (
                <option key={m.tenantId} value={m.tenantId}>
                  {m.tenantName} ({m.plan} · {m.role})
                </option>
              ))}
            </select>
          </div>

          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            {loading ? 'Syncing session...' : 'Tenant Isolation & RBAC Active'}
          </div>
        </header>

        <main
          style={{ flex: 1, padding: '2rem', maxWidth: '1280px', width: '100%', margin: '0 auto' }}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
