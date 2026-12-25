'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { DemoLoginButtons } from '@/components/DemoLoginButtons';
import { useClinic } from '@/lib/clinic-context';

export default function LoginPage() {
  const { login, verifyTwoFactorLogin } = useClinic();
  const router = useRouter();
  const [email, setEmail] = useState('owner@sakuratokyo.demo');
  const [password, setPassword] = useState('DemoClinic!2026');
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (challengeToken) {
        await verifyTwoFactorLogin(challengeToken, totpCode);
        router.push('/dashboard');
        router.refresh();
        return;
      }

      const result = await login(email, password);
      if (result.requiresTwoFactor && result.challengeToken) {
        setChallengeToken(result.challengeToken);
        return;
      }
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
          Production B2B SaaS Portfolio · Japan Edition v2.0
        </span>
        <h1
          style={{
            fontSize: 'clamp(2rem, 3.5vw, 2.85rem)',
            lineHeight: 1.18,
            letterSpacing: '-0.025em',
            margin: '0.75rem 0 1rem',
          }}
        >
          Multi-Tenant Clinic Operations, Built for Japan &amp; Global Teams.
        </h1>
        <p style={{ color: 'var(--text-secondary)', maxWidth: '54ch', marginBottom: '1.75rem' }}>
          JPY zero-decimal billing, 保険診療 (3割負担・非課税) &amp; 自由診療 (消費税10%),
          適格請求書 (インボイス制度), JST Time-Slot Calendar, APPI Audit CSV, LINE Reminders &amp;
          TOTP 2FA.
        </p>

        <div className="bento-card">
          <DemoLoginButtons />
        </div>
      </section>

      <section className="bento-card">
        <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.375rem' }}>
          {challengeToken ? '2段階認証 (TOTP 2FA Verification)' : 'Sign In With Credentials'}
        </h2>
        <p style={{ margin: '0 0 1.5rem', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
          {challengeToken
            ? 'Enter the 6-digit code from Google Authenticator / Authy.'
            : 'Protected by Argon2id, RFC 6238 TOTP 2FA & Redis rate limiting.'}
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
          {!challengeToken ? (
            <>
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
            </>
          ) : (
            <div>
              <label
                htmlFor="totp-code"
                style={{
                  display: 'block',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  marginBottom: '0.375rem',
                }}
              >
                6-Digit Authenticator Code
              </label>
              <input
                id="totp-code"
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="input tabular-nums"
                placeholder="123456"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="btn btn-primary"
            style={{ marginTop: '0.5rem' }}
          >
            {submitting ? 'Verifying...' : challengeToken ? 'Verify 2FA & Sign In' : 'Sign In'}
          </button>

          {challengeToken && (
            <button
              type="button"
              onClick={() => {
                setChallengeToken(null);
                setTotpCode('');
              }}
              className="btn btn-outline"
            >
              Back to Email Login
            </button>
          )}
        </form>
      </section>
    </main>
  );
}
