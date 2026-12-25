'use client';

import { ShieldCheck, Sparkles, UserCheck, Eye } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { type DemoPersona, useClinic } from '@/lib/clinic-context';

const DEMO_CARDS: Array<{
  persona: DemoPersona;
  title: string;
  clinic: string;
  badge: string;
  description: string;
  icon: 'owner' | 'staff' | 'viewer' | 'pro';
}> = [
  {
    persona: 'sakura_owner',
    title: 'さくら東京クリニック — 院長 (Japan Edition)',
    clinic: 'JPY · インボイス登録済 (T1234567890123)',
    badge: 'JP PRO',
    description: 'JPY 0-decimal, 保険診療(3割・非課税) / 自由診療(10%), フリガナ & 領収書 PDF.',
    icon: 'pro',
  },
  {
    persona: 'sunrise_owner',
    title: 'Sunrise Dental — Owner',
    clinic: 'FREE Plan (24/25 Quota)',
    badge: 'OWNER',
    description: 'Full access: test the 25-booking quota wall & upgrade via Stripe Sandbox.',
    icon: 'owner',
  },
  {
    persona: 'sunrise_staff',
    title: 'Sunrise Dental — Staff',
    clinic: 'FREE Plan',
    badge: 'STAFF',
    description: 'Can manage appointments & invoices; blocked from Billing upgrades.',
    icon: 'staff',
  },
  {
    persona: 'sunrise_viewer',
    title: 'Sunrise Dental — Auditor',
    clinic: 'FREE Plan',
    badge: 'VIEWER',
    description: 'Strict read-only mode: all create/edit/billing controls locked.',
    icon: 'viewer',
  },
  {
    persona: 'metro_owner',
    title: 'Metro Heart — Owner',
    clinic: 'PRO Plan (Unlimited)',
    badge: 'PRO OWNER',
    description: 'Separate tenant DB scope to verify zero cross-clinic data leaks.',
    icon: 'pro',
  },
];

export function DemoLoginButtons() {
  const { demoLogin } = useClinic();
  const router = useRouter();
  const [busyPersona, setBusyPersona] = useState<DemoPersona | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleDemo(persona: DemoPersona) {
    setError(null);
    setBusyPersona(persona);
    try {
      await demoLogin(persona);
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setBusyPersona(null);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span
          style={{
            fontSize: '0.75rem',
            fontWeight: 700,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            color: 'var(--accent-primary)',
          }}
        >
          Recruiter One-Click Demo Mode
        </span>
        <span className="badge badge-pro">No Password Needed</span>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            padding: '0.75rem',
            borderRadius: '10px',
            background: 'var(--danger-soft)',
            color: 'var(--danger)',
            fontSize: '0.875rem',
          }}
        >
          {error}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '0.625rem' }}>
        {DEMO_CARDS.map((card) => {
          const isBusy = busyPersona === card.persona;
          return (
            <button
              key={card.persona}
              type="button"
              data-testid={`demo-${card.persona}`}
              disabled={busyPersona !== null}
              onClick={() => void handleDemo(card.persona)}
              className="btn btn-outline"
              style={{
                justifyContent: 'space-between',
                textAlign: 'left',
                padding: '0.875rem 1rem',
                height: 'auto',
                background: '#ffffff',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
                <span style={{ color: 'var(--accent-primary)', marginTop: '2px' }}>
                  {card.icon === 'owner' && <ShieldCheck size={18} />}
                  {card.icon === 'staff' && <UserCheck size={18} />}
                  {card.icon === 'viewer' && <Eye size={18} />}
                  {card.icon === 'pro' && <Sparkles size={18} />}
                </span>
                <div>
                  <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                    {isBusy ? 'Signing in...' : card.title}
                  </div>
                  <div
                    style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 400 }}
                  >
                    {card.description}
                  </div>
                </div>
              </div>
              <span className={card.icon === 'pro' ? 'badge badge-pro' : 'badge badge-free'}>
                {card.badge}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
