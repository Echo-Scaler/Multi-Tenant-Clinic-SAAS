'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiFetch, formatCents } from '@/lib/api';
import { useClinic } from '@/lib/clinic-context';

interface TenantUsageResponse {
  data: {
    tenantId: string;
    tenantName: string;
    plan: 'FREE' | 'PRO';
    role: 'OWNER' | 'STAFF' | 'VIEWER';
    appointmentQuota: number;
    usage: {
      appointmentCount: number;
      patientCount: number;
      invoiceCount: number;
    };
  };
}

interface InvoiceSummaryResponse {
  summary: {
    paidTotalCents: number;
    outstandingCents: number;
  };
}

export default function DashboardOverviewPage() {
  const { activeTenant } = useClinic();
  const [usage, setUsage] = useState<TenantUsageResponse['data'] | null>(null);
  const [invoiceSummary, setInvoiceSummary] = useState<InvoiceSummaryResponse['summary'] | null>(
    null,
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!activeTenant) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      try {
        const [tenantRes, invRes] = await Promise.all([
          apiFetch<TenantUsageResponse>('/api/v1/tenants/current', {
            tenantId: activeTenant?.tenantId,
          }),
          apiFetch<InvoiceSummaryResponse>('/api/v1/invoices', {
            tenantId: activeTenant?.tenantId,
          }),
        ]);
        if (!cancelled) {
          setUsage(tenantRes.data);
          setInvoiceSummary(invRes.summary);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [activeTenant]);

  if (!activeTenant || loading || !usage) {
    return (
      <div className="bento-card">
        <p style={{ color: 'var(--text-secondary)', margin: 0 }}>Loading clinic telemetry...</p>
      </div>
    );
  }

  const quotaRatio =
    usage.plan === 'PRO'
      ? 100
      : Math.min(100, Math.round((usage.usage.appointmentCount / usage.appointmentQuota) * 100));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '1rem',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '1.75rem', letterSpacing: '-0.02em' }}>
            {usage.tenantName}
          </h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
            Signed in with <strong>{usage.role}</strong> permissions on the{' '}
            <strong>{usage.plan}</strong> tier.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.75rem' }}>
          <Link href="/dashboard/appointments" className="btn btn-primary">
            Manage Appointments
          </Link>
          <Link href="/dashboard/invoices" className="btn btn-outline">
            View Invoices
          </Link>
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '1rem',
        }}
      >
        <div className="bento-card">
          <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)' }}>
            APPOINTMENT QUOTA
          </div>
          <div
            className="tabular-nums"
            style={{ fontSize: '1.875rem', fontWeight: 800, margin: '0.5rem 0' }}
          >
            {usage.plan === 'PRO'
              ? `${usage.usage.appointmentCount} / ∞`
              : `${usage.usage.appointmentCount} / ${usage.appointmentQuota}`}
          </div>
          <div
            style={{
              height: '8px',
              background: 'var(--bg-muted)',
              borderRadius: '999px',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${quotaRatio}%`,
                background:
                  usage.plan === 'FREE' && usage.usage.appointmentCount >= usage.appointmentQuota
                    ? 'var(--danger)'
                    : 'var(--accent-primary)',
              }}
            />
          </div>
        </div>

        <div className="bento-card">
          <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)' }}>
            COLLECTED REVENUE
          </div>
          <div
            className="tabular-nums"
            style={{ fontSize: '1.875rem', fontWeight: 800, margin: '0.5rem 0' }}
          >
            {formatCents(invoiceSummary?.paidTotalCents ?? 0, activeTenant.currency ?? 'USD')}
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Integer cents ledger · Redis cached
          </div>
        </div>

        <div className="bento-card">
          <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)' }}>
            OUTSTANDING INVOICES
          </div>
          <div
            className="tabular-nums"
            style={{ fontSize: '1.875rem', fontWeight: 800, margin: '0.5rem 0' }}
          >
            {formatCents(invoiceSummary?.outstandingCents ?? 0, activeTenant.currency ?? 'USD')}
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Across {usage.usage.invoiceCount} clinic invoices
          </div>
        </div>

        <div className="bento-card">
          <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)' }}>
            ACTIVE PATIENTS
          </div>
          <div
            className="tabular-nums"
            style={{ fontSize: '1.875rem', fontWeight: 800, margin: '0.5rem 0' }}
          >
            {usage.usage.patientCount}
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Scoped strictly to {usage.tenantName}
          </div>
        </div>
      </div>
    </div>
  );
}
