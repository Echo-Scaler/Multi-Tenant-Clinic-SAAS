'use client';

import { type FormEvent, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { useClinic } from '@/lib/clinic-context';

export default function SecurityTwoFactorPage() {
  const { user, refreshSession } = useClinic();
  const [setupSecret, setSetupSecret] = useState<string | null>(null);
  const [otpauthUri, setOtpauthUri] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleStartSetup() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ data: { secret: string; otpauthUri: string } }>(
        '/api/v1/auth/2fa/setup',
        { method: 'POST' },
      );
      setSetupSecret(res.data.secret);
      setOtpauthUri(res.data.otpauthUri);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start 2FA setup');
    } finally {
      setBusy(false);
    }
  }

  async function handleEnable(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/v1/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      setCode('');
      setSetupSecret(null);
      setOtpauthUri(null);
      await refreshSession();
      setMessage('2段階認証 (TOTP 2FA) has been enabled on your account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid TOTP code');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/v1/auth/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      setCode('');
      await refreshSession();
      setMessage('2FA has been disabled on your account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid TOTP code');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: '680px', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.75rem' }}>
          Security &amp; TOTP 2FA · セキュリティ設定
        </h1>
        <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
          3省2ガイドライン recommended Multi-Factor Authentication (RFC 6238 TOTP · AES-256-GCM
          encrypted secret).
        </p>
      </div>

      {message && (
        <div
          role="status"
          style={{
            padding: '0.875rem',
            borderRadius: '10px',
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
            padding: '0.875rem',
            borderRadius: '10px',
            background: 'var(--danger-soft)',
            color: 'var(--danger)',
          }}
        >
          {error}
        </div>
      )}

      <div className="bento-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <strong>Authenticator App (TOTP 2FA)</strong>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              Account: {user?.email}
            </div>
          </div>
          <span className={user?.totpEnabled ? 'badge badge-pro' : 'badge badge-warn'}>
            {user?.totpEnabled ? 'ENABLED · 有効' : 'DISABLED · 無効'}
          </span>
        </div>

        {!user?.totpEnabled && !setupSecret && (
          <button
            type="button"
            data-testid="setup-2fa-btn"
            disabled={busy}
            onClick={() => void handleStartSetup()}
            className="btn btn-primary"
            style={{ marginTop: '1.25rem' }}
          >
            Generate Authenticator Key (2段階認証を設定)
          </button>
        )}

        {setupSecret && (
          <form
            onSubmit={(e) => void handleEnable(e)}
            style={{
              marginTop: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.875rem',
            }}
          >
            <div
              style={{
                padding: '0.875rem',
                borderRadius: '10px',
                background: 'var(--bg-muted)',
                fontSize: '0.84rem',
                wordBreak: 'break-all',
              }}
            >
              <div>
                <strong>Base32 Secret Key:</strong>{' '}
                <code data-testid="totp-secret">{setupSecret}</code>
              </div>
              {otpauthUri && (
                <div
                  style={{ marginTop: '0.35rem', color: 'var(--text-muted)', fontSize: '0.76rem' }}
                >
                  {otpauthUri}
                </div>
              )}
            </div>
            <div>
              <label
                htmlFor="enable-totp-code"
                style={{
                  display: 'block',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  marginBottom: '0.35rem',
                }}
              >
                Enter 6-Digit Code from Authenticator App
              </label>
              <input
                id="enable-totp-code"
                required
                pattern="\d{6}"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="input tabular-nums"
                placeholder="000000"
              />
            </div>
            <button type="submit" disabled={busy} className="btn btn-primary">
              Verify &amp; Activate 2FA
            </button>
          </form>
        )}

        {user?.totpEnabled && (
          <form
            onSubmit={(e) => void handleDisable(e)}
            style={{
              marginTop: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.875rem',
            }}
          >
            <div>
              <label
                htmlFor="disable-totp-code"
                style={{
                  display: 'block',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  marginBottom: '0.35rem',
                }}
              >
                Confirm 6-Digit Code to Disable 2FA
              </label>
              <input
                id="disable-totp-code"
                required
                pattern="\d{6}"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="input tabular-nums"
                placeholder="000000"
              />
            </div>
            <button type="submit" disabled={busy} className="btn btn-danger">
              Disable 2FA
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
