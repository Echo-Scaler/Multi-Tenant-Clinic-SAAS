'use client';

import Link from 'next/link';
import { useState } from 'react';
import { RoleGuard } from '@/components/RoleGuard';
import { apiFetch } from '@/lib/api';
import { useClinic } from '@/lib/clinic-context';

export default function BillingPage() {
  const { activeTenant, refreshSession } = useClinic();
  const [upgrading, setUpgrading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleStartUpgrade() {
    if (!activeTenant) return;
    setError(null);
    setMessage(null);
    setUpgrading(true);
    try {
      const checkout = await apiFetch<{ mode: string; url: string; sessionId: string }>(
        '/api/v1/billing/checkout-session',
        {
          method: 'POST',
          tenantId: activeTenant.tenantId,
        },
      );

      if (checkout.mode === 'stripe_live_test' && checkout.url) {
        window.location.href = checkout.url;
        return;
      }

      // Sandbox Test Mode: completes signed Stripe webhook verification end-to-end
      await apiFetch('/api/v1/billing/sandbox-complete', {
        method: 'POST',
        tenantId: activeTenant.tenantId,
      });
      await refreshSession();
      setMessage(
        'Stripe Sandbox Webhook verified! Clinic upgraded to PRO (Unlimited Appointments).',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upgrade failed');
    } finally {
      setUpgrading(false);
    }
  }

  return (
    <RoleGuard
      allowed={['OWNER']}
      fallback={
        <div className="bento-card" data-testid="billing-rbac-lock" style={{ maxWidth: '560px' }}>
          <span className="badge badge-danger">403 · Access Restricted</span>
          <h1 style={{ margin: '0.75rem 0 0.5rem', fontSize: '1.5rem' }}>
            Clinic Owner Role Required
          </h1>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '1.25rem' }}>
            Subscription plans and Stripe billing controls are restricted to Clinic{' '}
            <strong>OWNER</strong> accounts.
          </p>
          <Link href="/dashboard" className="btn btn-outline">
            Return to Overview
          </Link>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.75rem' }}>Plan &amp; Billing</h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
            Stripe Test Sandbox subscription management with idempotent webhook verification.
          </p>
        </div>

        {message && (
          <div
            role="status"
            data-testid="upgrade-success-banner"
            style={{
              padding: '1rem',
              borderRadius: '12px',
              background: 'var(--accent-soft)',
              color: 'var(--accent-primary)',
              fontWeight: 600,
            }}
          >
            {message}
          </div>
        )}

        {error && (
          <div
            role="alert"
            style={{
              padding: '1rem',
              borderRadius: '12px',
              background: 'var(--danger-soft)',
              color: 'var(--danger)',
            }}
          >
            {error}
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '1.25rem',
          }}
        >
          <div className="bento-card">
            <span className="badge badge-free">FREE TIER</span>
            <h2 style={{ margin: '0.75rem 0 0.25rem' }}>$0 / month</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              Up to 25 clinic appointments, multi-tenant isolation, and standard invoicing.
            </p>
            {activeTenant?.plan === 'FREE' && (
              <div style={{ marginTop: '1rem', fontWeight: 700, color: 'var(--warning)' }}>
                Current Active Plan
              </div>
            )}
          </div>

          <div className="bento-card" style={{ borderColor: 'var(--accent-primary)' }}>
            <span className="badge badge-pro">PRO TIER</span>
            <h2 style={{ margin: '0.75rem 0 0.25rem' }}>$49 / month (Sandbox)</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              Unlimited appointments, priority Redis caching, and full Stripe billing audit trail.
            </p>

            {activeTenant?.plan === 'PRO' ? (
              <div style={{ marginTop: '1rem', fontWeight: 700, color: 'var(--accent-primary)' }}>
                PRO Plan Active (Unlimited Bookings)
              </div>
            ) : (
              <RoleGuard
                allowed={['OWNER']}
                fallback={
                  <div
                    data-testid="billing-rbac-lock"
                    style={{
                      marginTop: '1rem',
                      padding: '0.75rem',
                      borderRadius: '10px',
                      background: 'var(--bg-muted)',
                      fontSize: '0.85rem',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Only Clinic <strong>OWNER</strong> accounts can upgrade subscription plans.
                  </div>
                }
              >
                <button
                  type="button"
                  data-testid="upgrade-pro-btn"
                  disabled={upgrading}
                  onClick={() => void handleStartUpgrade()}
                  className="btn btn-primary"
                  style={{ marginTop: '1rem', width: '100%' }}
                >
                  {upgrading
                    ? 'Processing Stripe Test Checkout...'
                    : 'Upgrade to PRO (Test Card 4242)'}
                </button>
              </RoleGuard>
            )}
          </div>
        </div>
      </div>
    </RoleGuard>
  );
}
