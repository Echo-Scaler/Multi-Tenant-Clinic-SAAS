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
  pagination: { page: number; limit: number; total: number; totalPages: number };
  quota: {
    plan: 'FREE' | 'PRO';
    used: number;
    limit: number | null;
  };
}

function defaultScheduledLocal(): string {
  const dt = new Date(Date.now() + 26 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export default function AppointmentsPage() {
  const { activeTenant } = useClinic();
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [quota, setQuota] = useState<AppointmentsResponse['quota'] | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [patientId, setPatientId] = useState('');
  const [providerName, setProviderName] = useState('Dr. Aye Chan');
  const [reason, setReason] = useState('');
  const [scheduledLocal, setScheduledLocal] = useState(defaultScheduledLocal);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAppointments = useCallback(async () => {
    if (!activeTenant) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '20' });
      if (search.trim()) qs.set('q', search.trim());
      const res = await apiFetch<AppointmentsResponse>(`/api/v1/appointments?${qs.toString()}`, {
        tenantId: activeTenant.tenantId,
      });
      setAppointments(res.data);
      setPatients(res.patients);
      setQuota(res.quota);
      setTotalPages(res.pagination.totalPages);
      if (res.patients[0]) {
        setPatientId((prev) => prev || res.patients[0]!.id);
      }
      setQuotaExceeded(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load appointments');
    } finally {
      setLoading(false);
    }
  }, [activeTenant, page, search]);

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
          scheduledAt: new Date(scheduledLocal).toISOString(),
        }),
      });
      setReason('');
      setPage(1);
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
    setError(null);
    try {
      await apiFetch(`/api/v1/appointments/${id}/status`, {
        method: 'PATCH',
        tenantId: activeTenant.tenantId,
        body: JSON.stringify({ status }),
      });
      await loadAppointments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    }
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
              ? `Active Usage: ${quota.used}${quota.limit ? ` / ${quota.limit} (FREE · Cancelled excluded)` : ' (PRO Unlimited)'}`
              : 'Loading schedule...'}
          </p>
        </div>
        <input
          type="search"
          aria-label="Search appointments"
          placeholder="Search patient, doctor, or reason..."
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
          className="input"
          style={{ maxWidth: '280px' }}
        />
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
            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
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
          <div>
            <label
              htmlFor="appt-time"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              Date &amp; Time
            </label>
            <input
              id="appt-time"
              type="datetime-local"
              required
              value={scheduledLocal}
              onChange={(e) => setScheduledLocal(e.target.value)}
              className="input tabular-nums"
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
        ) : appointments.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
            No appointments found. Book a new appointment above or clear your search filter.
          </p>
        ) : (
          <>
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
                            appt.status === 'COMPLETED'
                              ? 'badge badge-pro'
                              : appt.status === 'CANCELLED'
                                ? 'badge badge-danger'
                                : 'badge badge-free'
                          }
                        >
                          {appt.status}
                        </span>
                      </td>
                      <td>
                        <RoleGuard allowed={['OWNER', 'STAFF']}>
                          <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
                            {appt.status === 'SCHEDULED' && (
                              <button
                                type="button"
                                onClick={() => void handleStatusChange(appt.id, 'CHECKED_IN')}
                                className="btn btn-outline"
                                style={{
                                  minHeight: '34px',
                                  padding: '0.25rem 0.625rem',
                                  fontSize: '0.75rem',
                                }}
                              >
                                Check In
                              </button>
                            )}
                            {(appt.status === 'SCHEDULED' || appt.status === 'CHECKED_IN') && (
                              <>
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
                                <button
                                  type="button"
                                  onClick={() => void handleStatusChange(appt.id, 'CANCELLED')}
                                  className="btn btn-danger"
                                  style={{
                                    minHeight: '34px',
                                    padding: '0.25rem 0.625rem',
                                    fontSize: '0.75rem',
                                  }}
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                          </div>
                        </RoleGuard>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginTop: '1rem',
              }}
            >
              <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                Page <strong className="tabular-nums">{page}</strong> of{' '}
                <strong className="tabular-nums">{totalPages}</strong>
              </span>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="btn btn-outline"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="btn btn-outline"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
