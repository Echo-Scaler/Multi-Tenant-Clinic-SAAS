'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { RoleGuard } from '@/components/RoleGuard';
import { API_BASE_URL, apiFetch, formatDateTime } from '@/lib/api';
import { useClinic } from '@/lib/clinic-context';
import { useLocale } from '@/lib/i18n';

interface AuditLogEntry {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string;
  ipAddress: string | null;
  createdAt: string;
  user: { email: string; fullName: string } | null;
}

interface ReminderJobEntry {
  id: string;
  channel: 'LINE' | 'EMAIL';
  status: 'PENDING' | 'SENT' | 'FAILED';
  messagePreview: string;
  sentAt: string | null;
}

export default function AuditLogsPage() {
  const { activeTenant } = useClinic();
  const { locale } = useLocale();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [reminders, setReminders] = useState<ReminderJobEntry[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [dispatching, setDispatching] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAuditData = useCallback(async () => {
    if (!activeTenant || activeTenant.role !== 'OWNER') return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '30' });
      if (actionFilter.trim()) qs.set('action', actionFilter.trim());
      const [auditRes, remRes] = await Promise.all([
        apiFetch<{ data: AuditLogEntry[] }>(`/api/v1/audit-logs?${qs.toString()}`, {
          tenantId: activeTenant.tenantId,
        }),
        apiFetch<{ data: ReminderJobEntry[] }>('/api/v1/reminders', {
          tenantId: activeTenant.tenantId,
        }),
      ]);
      setLogs(auditRes.data);
      setReminders(remRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit trail');
    } finally {
      setLoading(false);
    }
  }, [activeTenant, actionFilter]);

  useEffect(() => {
    void loadAuditData();
  }, [loadAuditData]);

  async function handleDispatchReminders(channel: 'LINE' | 'EMAIL') {
    if (!activeTenant) return;
    setDispatching(true);
    setStatusMsg(null);
    setError(null);
    try {
      const res = await apiFetch<{ data: { enqueued: number; sent: number; channel: string } }>(
        '/api/v1/reminders/dispatch',
        {
          method: 'POST',
          tenantId: activeTenant.tenantId,
          body: JSON.stringify({ channel }),
        },
      );
      setStatusMsg(
        `${res.data.channel} リマインド通知送信完了: Enqueued ${res.data.enqueued}, Delivered ${res.data.sent}.`,
      );
      await loadAuditData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reminder dispatch failed');
    } finally {
      setDispatching(false);
    }
  }

  async function handleDownloadCsv() {
    if (!activeTenant) return;
    const res = await fetch(`${API_BASE_URL}/api/v1/audit-logs/export.csv`, {
      credentials: 'include',
      headers: {
        'X-Tenant-Id': activeTenant.tenantId,
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    if (!res.ok) {
      setError('CSV export failed');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-logs-${activeTenant.tenantSlug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <RoleGuard
      allowed={['OWNER']}
      fallback={
        <div className="bento-card" style={{ maxWidth: '560px' }}>
          <span className="badge badge-danger">403 · Access Restricted</span>
          <h1 style={{ margin: '0.75rem 0 0.5rem', fontSize: '1.5rem' }}>
            Clinic Owner Role Required
          </h1>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '1.25rem' }}>
            APPI &amp; 3省2ガイドライン Audit Logs are restricted to Clinic <strong>OWNER</strong>{' '}
            accounts.
          </p>
          <Link href="/dashboard" className="btn btn-outline">
            Return to Overview
          </Link>
        </div>
      }
    >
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
            <h1 style={{ margin: 0, fontSize: '1.75rem' }}>
              Audit Logs &amp; LINE Reminders · 監査ログ
            </h1>
            <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
              個人情報保護法 (APPI) &amp; 3省2ガイドライン compliant audit trail + Redis reminder
              queue.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              data-testid="dispatch-line-reminders-btn"
              disabled={dispatching}
              onClick={() => void handleDispatchReminders('LINE')}
              className="btn btn-primary"
            >
              LINE リマインド一括送信
            </button>
            <button
              type="button"
              data-testid="export-audit-csv-btn"
              onClick={() => void handleDownloadCsv()}
              className="btn btn-outline"
            >
              CSV出力 (UTF-8 BOM)
            </button>
          </div>
        </div>

        {statusMsg && (
          <div
            role="status"
            data-testid="reminder-status-banner"
            style={{
              padding: '0.875rem',
              borderRadius: '10px',
              background: 'var(--accent-soft)',
              color: 'var(--accent-primary)',
              fontWeight: 600,
            }}
          >
            {statusMsg}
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

        {reminders.length > 0 && (
          <div className="bento-card">
            <h2 style={{ margin: '0 0 0.75rem', fontSize: '1.1rem' }}>
              Recent LINE / Email Reminder Jobs (Redis Queue)
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {reminders.slice(0, 5).map((job) => (
                <div
                  key={job.id}
                  style={{
                    padding: '0.625rem 0.875rem',
                    borderRadius: '8px',
                    background: 'var(--bg-muted)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '1rem',
                    fontSize: '0.84rem',
                  }}
                >
                  <span>{job.messagePreview}</span>
                  <span className={job.status === 'SENT' ? 'badge badge-pro' : 'badge badge-warn'}>
                    {job.channel} · {job.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bento-card">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '1rem',
              gap: '1rem',
              flexWrap: 'wrap',
            }}
          >
            <strong>Tamper-Evident Security &amp; Clinical Access Trail</strong>
            <input
              type="search"
              aria-label="Filter audit action"
              placeholder="Filter action (e.g. INVOICE_CREATED)..."
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="input"
              style={{ maxWidth: '280px' }}
            />
          </div>

          {loading ? (
            <p style={{ color: 'var(--text-secondary)', margin: 0 }}>Loading audit logs...</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Timestamp (JST)</th>
                    <th>Action</th>
                    <th>Resource</th>
                    <th>Actor</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td className="tabular-nums">{formatDateTime(log.createdAt, locale)}</td>
                      <td>
                        <span className="badge badge-free">{log.action}</span>
                      </td>
                      <td className="tabular-nums">
                        {log.resourceType} · <code>{log.resourceId.slice(0, 10)}</code>
                      </td>
                      <td>{log.user?.fullName ?? 'System / Stripe Webhook'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </RoleGuard>
  );
}
