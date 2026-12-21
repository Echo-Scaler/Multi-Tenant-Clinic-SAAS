'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { DemoLoginButtons } from '@/components/DemoLoginButtons';
import { useClinic } from '@/lib/clinic-context';

export default function LoginPage() {
  const { login } = useClinic();
  const router = useRouter();
  const [email, setEmail] = useState('owner@sunrisedental.demo');
  const [password, setPassword] = useState('DemoClinic!2026');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
        alignItems: 'center',
        gap: '2.5rem',
        maxWidth: '1120px',
        margin: '0 auto',
        padding: '2.5rem 1.5rem',
      }}
    >
      <section>
        <span
          style={{
            fontSize: '0.75rem',
            fontWeight: 700,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: 'var(--accent-primary)',
          }}
        >
          Production B2B SaaS Portfolio
        </span>
        <h1
          style={{
            fontSize: 'clamp(2rem, 3.5vw, 3rem)',
            lineHeight: 1.15,
            letterSpacing: '-0.025em',
            margin: '0.75rem 0 1rem',
          }}
        >
          Multi-Tenant Clinic Operations, Isolated by Design.
        </h1>
        <p style={{ color: 'var(--text-secondary)', maxWidth: '52ch', marginBottom: '2rem' }}>
          Experience strict PostgreSQL tenant scoping, HttpOnly JWT sessions, role-based access
          control, Free-plan quota enforcement, and idempotent Stripe webhook upgrades.
        </p>

        <div className="bento-card">
          <DemoLoginButtons />
        </div>
      </section>

      <section className="bento-card">
        <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.375rem' }}>Sign In With Credentials</h2>
        <p style={{ margin: '0 0 1.5rem', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
          Standard email/password login protected by Argon2id &amp; Redis rate limiting.
        </p>

        {error && (
          <div
            role="alert"
            style={{
              padding: '0.75rem',
              borderRadius: '10px',
              background: 'var(--danger-soft)',
              color: 'var(--danger)',
              fontSize: '0.875rem',
              marginBottom: '1rem',
            }}
          >
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => void handleSubmit(e)}
          style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}
        >
          <div>
            <label
              htmlFor="email"
              style={{
                display: 'block',
                fontSize: '0.85rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              Clinic Email
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              style={{
                display: 'block',
                fontSize: '0.85rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn btn-primary"
            style={{ marginTop: '0.5rem' }}
          >
            {submitting ? 'Authenticating...' : 'Sign In'}
          </button>
        </form>
      </section>
    </main>
  );
}
