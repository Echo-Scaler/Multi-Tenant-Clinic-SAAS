'use client';

import Link from 'next/link';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { RoleGuard } from '@/components/RoleGuard';
import { ApiClientError, apiFetch, formatDateTime } from '@/lib/api';
import { useClinic } from '@/lib/clinic-context';

interface PatientOption {
  id: string;
  fullName: string;
  phone: string;
}

interface AppointmentItem {
  id: string;
  providerName: string;
  reason: string;
  scheduledAt: string;
  status: 'SCHEDULED' | 'CHECKED_IN' | 'COMPLETED' | 'CANCELLED';
  patient: PatientOption;
}

interface AppointmentsResponse {
  data: AppointmentItem[];
  patients: PatientOption[];
  quota: {
    plan: 'FREE' | 'PRO';
    used: number;
    limit: number | null;
  };
}

export default function AppointmentsPage() {
  const { activeTenant } = useClinic();
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [quota, setQuota] = useState<AppointmentsResponse['quota'] | null>(null);
  const [patientId, setPatientId] = useState('');
  const [providerName, setProviderName] = useState('Dr. Aye Chan');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAppointments = useCallback(async () => {
    if (!activeTenant) return;
    setLoading(true);
    try {
      const res = await apiFetch<AppointmentsResponse>('/api/v1/appointments', {
        tenantId: activeTenant.tenantId,
      });
      setAppointments(res.data);
      setPatients(res.patients);
      setQuota(res.quota);
      if (res.patients[0]) {
        setPatientId((prev) => prev || res.patients[0]!.id);
      }
      setQuotaExceeded(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load appointments');
    } finally {
      setLoading(false);
    }
  }, [activeTenant]);

  useEffect(() => {
    void loadAppointments();
  }, [loadAppointments]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!activeTenant) return;
    setError(null);
    setQuotaExceeded(false);
    setSubmitting(true);

    try {
      await apiFetch('/api/v1/appointments', {
        method: 'POST',
        tenantId: activeTenant.tenantId,
        body: JSON.stringify({
          patientId,
          providerName,
          reason,
          scheduledAt: new Date(Date.now() + 26 * 3600_000).toISOString(),
        }),
      });
      setReason('');
      await loadAppointments();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 402) {
        setQuotaExceeded(true);
      }
      setError(err instanceof Error ? err.message : 'Could not book appointment');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusChange(id: string, status: AppointmentItem['status']) {
    if (!activeTenant) return;
    await apiFetch(`/api/v1/appointments/${id}/status`, {
      method: 'PATCH',
      tenantId: activeTenant.tenantId,
      body: JSON.stringify({ status }),
    });
    await loadAppointments();
  }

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
          <h1 style={{ margin: 0, fontSize: '1.75rem' }}>Appointments</h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
            {quota
              ? `Usage: ${quota.used}${quota.limit ? ` / ${quota.limit} (FREE)` : ' (PRO Unlimited)'}`
              : 'Loading schedule...'}
          </p>
        </div>
      </div>

      {quotaExceeded && (
        <div
          role="alert"
          data-testid="quota-exceeded-banner"
          className="bento-card"
          style={{
            background: 'var(--warning-soft)',
            borderColor: 'rgba(180, 83, 9, 0.3)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <strong style={{ color: 'var(--warning)' }}>Free Plan Quota Reached (25 / 25)</strong>
            <div style={{ fontSize: '0.875rem', color: 'var(--text-primary)' }}>
              Upgrade to PRO via Stripe Test Checkout to unlock unlimited clinic bookings.
            </div>
          </div>
          <Link href="/dashboard/billing" className="btn btn-primary">
            Upgrade to PRO
          </Link>
        </div>
      )}

      {error && !quotaExceeded && (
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

      <RoleGuard
        allowed={['OWNER', 'STAFF']}
        fallback={
          <div className="bento-card" style={{ background: 'var(--bg-muted)' }}>
            <strong>Read-Only Viewer Mode:</strong> Appointment creation and status edits are locked
            for <code>VIEWER</code> accounts.
          </div>
        }
      >
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="bento-card"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '0.875rem',
            alignItems: 'end',
          }}
        >
          <div>
            <label
              htmlFor="appt-patient"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              Patient
            </label>
            <select
              id="appt-patient"
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              className="input"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="appt-provider"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              Doctor / Provider
            </label>
            <input
              id="appt-provider"
              required
              value={providerName}
              onChange={(e) => setProviderName(e.target.value)}
              className="input"
            />
          </div>
          <div>
            <label
              htmlFor="appt-reason"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              Visit Reason
            </label>
            <input
              id="appt-reason"
              required
              placeholder="e.g. Follow-up Consultation"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="input"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            data-testid="book-appointment-btn"
            className="btn btn-primary"
          >
            {submitting ? 'Booking...' : 'Book Appointment'}
          </button>
        </form>
      </RoleGuard>

      <div className="bento-card">
        {loading ? (
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>Loading appointments...</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Provider</th>
                  <th>Reason</th>
                  <th>Scheduled</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {appointments.map((appt) => (
                  <tr key={appt.id}>
                    <td style={{ fontWeight: 600 }}>{appt.patient.fullName}</td>
                    <td>{appt.providerName}</td>
                    <td>{appt.reason}</td>
                    <td className="tabular-nums">{formatDateTime(appt.scheduledAt)}</td>
                    <td>
                      <span
                        className={
                          appt.status === 'COMPLETED' ? 'badge badge-pro' : 'badge badge-free'
                        }
                      >
                        {appt.status}
                      </span>
                    </td>
                    <td>
                      <RoleGuard allowed={['OWNER', 'STAFF']}>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                          {appt.status === 'SCHEDULED' && (
                            <button
                              type="button"
                              onClick={() => void handleStatusChange(appt.id, 'COMPLETED')}
                              className="btn btn-outline"
                              style={{
                                minHeight: '34px',
                                padding: '0.25rem 0.625rem',
                                fontSize: '0.75rem',
                              }}
                            >
                              Complete
                            </button>
                          )}
                        </div>
                      </RoleGuard>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
