'use client';

import Link from 'next/link';
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { RoleGuard } from '@/components/RoleGuard';
import { ApiClientError, apiFetch, formatDateTime } from '@/lib/api';
import { useClinic } from '@/lib/clinic-context';
import { useLocale } from '@/lib/i18n';

interface PatientOption {
  id: string;
  patientCode?: string | null;
  fullName: string;
  furigana?: string | null;
  phone: string;
}

type AppointmentStatus =
  | 'SCHEDULED'
  | 'CHECKED_IN'
  | 'IN_CONSULTATION'
  | 'AWAITING_PAYMENT'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW';

interface AppointmentItem {
  id: string;
  providerName: string;
  roomName: string;
  reason: string;
  scheduledAt: string;
  durationMinutes: number;
  status: AppointmentStatus;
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

const STATUS_LABELS: Record<AppointmentStatus, string> = {
  SCHEDULED: '予約済 · SCHEDULED',
  CHECKED_IN: '受付済 · CHECKED_IN',
  IN_CONSULTATION: '診察中 · CONSULTING',
  AWAITING_PAYMENT: '会計待 · BILLING',
  COMPLETED: '完了 · COMPLETED',
  CANCELLED: '取消 · CANCELLED',
  NO_SHOW: '無断キャンセル · NO_SHOW',
};

const TIME_SLOTS = [
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '11:30',
  '13:00',
  '13:30',
  '14:00',
  '14:30',
  '15:00',
  '15:30',
  '16:00',
  '16:30',
  '17:00',
];

function defaultScheduledLocal(): string {
  const dt = new Date(Date.now() + 26 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

function todayJstDateString(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
}

export default function AppointmentsPage() {
  const { activeTenant } = useClinic();
  const { locale, t } = useLocale();
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [calendarDate, setCalendarDate] = useState(todayJstDateString);
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [quota, setQuota] = useState<AppointmentsResponse['quota'] | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [patientId, setPatientId] = useState('');
  const [providerName, setProviderName] = useState('Dr. Aye Chan');
  const [roomName, setRoomName] = useState('診察室1');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [reason, setReason] = useState('');
  const [scheduledLocal, setScheduledLocal] = useState(defaultScheduledLocal);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (activeTenant?.currency === 'JPY') {
      setProviderName('佐藤 健一 医師');
    } else {
      setProviderName('Dr. Aye Chan');
    }
  }, [activeTenant?.tenantId, activeTenant?.currency]);

  const loadAppointments = useCallback(async () => {
    if (!activeTenant) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: viewMode === 'calendar' ? '1' : String(page),
        limit: viewMode === 'calendar' ? '100' : '20',
      });
      if (search.trim()) qs.set('q', search.trim());
      if (viewMode === 'calendar') qs.set('date', calendarDate);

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
  }, [activeTenant, page, search, viewMode, calendarDate]);

  useEffect(() => {
    void loadAppointments();
  }, [loadAppointments]);

  const doctorsForCalendar = useMemo(() => {
    const set = new Set<string>([providerName]);
    if (activeTenant?.currency === 'JPY') {
      set.add('佐藤 健一 医師');
      set.add('鈴木 美咲 医師');
    }
    for (const a of appointments) set.add(a.providerName);
    return Array.from(set);
  }, [appointments, providerName, activeTenant?.currency]);

  function selectSlotFromCalendar(doc: string, hhmm: string) {
    setProviderName(doc);
    setScheduledLocal(`${calendarDate}T${hhmm}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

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
          roomName,
          reason,
          durationMinutes,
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

  async function handleStatusChange(id: string, status: AppointmentStatus) {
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
          <h1 style={{ margin: 0, fontSize: '1.75rem' }}>Appointments · 予約・受付</h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
            {quota
              ? `Active Usage: ${quota.used}${quota.limit ? ` / ${quota.limit} (FREE)` : ' (PRO Unlimited)'} · Double-booking protection active`
              : 'Loading schedule...'}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            data-testid="view-list-btn"
            onClick={() => setViewMode('list')}
            className={viewMode === 'list' ? 'btn btn-primary' : 'btn btn-outline'}
          >
            {t('viewList')}
          </button>
          <button
            type="button"
            data-testid="view-calendar-btn"
            onClick={() => setViewMode('calendar')}
            className={viewMode === 'calendar' ? 'btn btn-primary' : 'btn btn-outline'}
          >
            {t('viewCalendar')}
          </button>
          <input
            type="search"
            aria-label="Search appointments"
            placeholder="Search patient, doctor, room..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            className="input"
            style={{ width: '230px' }}
          />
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
            gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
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
                  {p.patientCode ? `[${p.patientCode}] ` : ''}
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
              Doctor / 担当医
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
              htmlFor="appt-room"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              診察室 / Room
            </label>
            <select
              id="appt-room"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              className="input"
            >
              <option value="診察室1">診察室1</option>
              <option value="診察室2">診察室2</option>
              <option value="処置・歯科ユニットA">処置・歯科ユニットA</option>
            </select>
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
              placeholder="内科初診 / Consultation"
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
          <div>
            <label
              htmlFor="appt-duration"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              枠 (Duration)
            </label>
            <select
              id="appt-duration"
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="input"
            >
              <option value={15}>15 min</option>
              <option value={30}>30 min</option>
              <option value={45}>45 min</option>
              <option value={60}>60 min</option>
            </select>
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

      {viewMode === 'calendar' && (
        <div className="bento-card" data-testid="timeslot-calendar">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '1rem',
              flexWrap: 'wrap',
              gap: '0.75rem',
            }}
          >
            <div>
              <strong>時間帯予約カレンダー (30-Min Doctor Slots · Asia/Tokyo JST)</strong>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Click any open <code>○ 空き</code> cell to pre-fill the booking form above.
              </div>
            </div>
            <input
              type="date"
              aria-label="Calendar date"
              value={calendarDate}
              onChange={(e) => setCalendarDate(e.target.value)}
              className="input tabular-nums"
              style={{ width: 'auto' }}
            />
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>JST Time</th>
                  {doctorsForCalendar.map((doc) => (
                    <th key={doc}>{doc}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {TIME_SLOTS.map((slot) => {
                  const slotStartMs = new Date(`${calendarDate}T${slot}:00+09:00`).getTime();
                  const slotEndMs = slotStartMs + 30 * 60_000;
                  return (
                    <tr key={slot}>
                      <td className="tabular-nums" style={{ fontWeight: 700, width: '90px' }}>
                        {slot}
                      </td>
                      {doctorsForCalendar.map((doc) => {
                        const match = appointments.find((a) => {
                          if (a.providerName !== doc) return false;
                          if (a.status === 'CANCELLED' || a.status === 'NO_SHOW') return false;
                          const aStart = new Date(a.scheduledAt).getTime();
                          const aEnd = aStart + (a.durationMinutes || 30) * 60_000;
                          return aStart < slotEndMs && aEnd > slotStartMs;
                        });

                        return (
                          <td key={doc}>
                            {match ? (
                              <div
                                style={{
                                  padding: '0.35rem 0.6rem',
                                  borderRadius: '8px',
                                  background: 'var(--bg-muted)',
                                  fontSize: '0.78rem',
                                }}
                              >
                                <strong>{match.patient.fullName}</strong> ({match.roomName})
                                <div style={{ color: 'var(--text-muted)' }}>{match.status}</div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => selectSlotFromCalendar(doc, slot)}
                                className="btn btn-outline"
                                style={{
                                  minHeight: '32px',
                                  padding: '0.2rem 0.6rem',
                                  fontSize: '0.75rem',
                                  color: 'var(--accent-primary)',
                                }}
                              >
                                ○ 空き ({slot})
                              </button>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="bento-card">
        {loading ? (
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>Loading appointments...</p>
        ) : appointments.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
            No appointments found for this view. Book a slot above or clear filters.
          </p>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Doctor · 診察室</th>
                    <th>Reason</th>
                    <th>Scheduled (JST)</th>
                    <th>Status</th>
                    <th>Reception Flow</th>
                  </tr>
                </thead>
                <tbody>
                  {appointments.map((appt) => (
                    <tr key={appt.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {appt.patient.patientCode ? `[${appt.patient.patientCode}] ` : ''}
                          {appt.patient.fullName}
                        </div>
                        {appt.patient.furigana && (
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            {appt.patient.furigana}
                          </div>
                        )}
                      </td>
                      <td>
                        <div>{appt.providerName}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {appt.roomName} ({appt.durationMinutes}m)
                        </div>
                      </td>
                      <td>{appt.reason}</td>
                      <td className="tabular-nums">{formatDateTime(appt.scheduledAt, locale)}</td>
                      <td>
                        <span
                          className={
                            appt.status === 'COMPLETED'
                              ? 'badge badge-pro'
                              : appt.status === 'CANCELLED' || appt.status === 'NO_SHOW'
                                ? 'badge badge-danger'
                                : appt.status === 'AWAITING_PAYMENT'
                                  ? 'badge badge-warn'
                                  : 'badge badge-free'
                          }
                        >
                          {STATUS_LABELS[appt.status] ?? appt.status}
                        </span>
                      </td>
                      <td>
                        <RoleGuard allowed={['OWNER', 'STAFF']}>
                          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                            {appt.status === 'SCHEDULED' && (
                              <button
                                type="button"
                                onClick={() => void handleStatusChange(appt.id, 'CHECKED_IN')}
                                className="btn btn-outline"
                                style={{
                                  minHeight: '32px',
                                  padding: '0.2rem 0.55rem',
                                  fontSize: '0.74rem',
                                }}
                              >
                                受付 Check In
                              </button>
                            )}
                            {appt.status === 'CHECKED_IN' && (
                              <button
                                type="button"
                                onClick={() => void handleStatusChange(appt.id, 'IN_CONSULTATION')}
                                className="btn btn-outline"
                                style={{
                                  minHeight: '32px',
                                  padding: '0.2rem 0.55rem',
                                  fontSize: '0.74rem',
                                }}
                              >
                                診察中 Consult
                              </button>
                            )}
                            {appt.status === 'IN_CONSULTATION' && (
                              <button
                                type="button"
                                onClick={() => void handleStatusChange(appt.id, 'AWAITING_PAYMENT')}
                                className="btn btn-outline"
                                style={{
                                  minHeight: '32px',
                                  padding: '0.2rem 0.55rem',
                                  fontSize: '0.74rem',
                                }}
                              >
                                会計待 Billing
                              </button>
                            )}
                            {[
                              'SCHEDULED',
                              'CHECKED_IN',
                              'IN_CONSULTATION',
                              'AWAITING_PAYMENT',
                            ].includes(appt.status) && (
                              <button
                                type="button"
                                onClick={() => void handleStatusChange(appt.id, 'COMPLETED')}
                                className="btn btn-outline"
                                style={{
                                  minHeight: '32px',
                                  padding: '0.2rem 0.55rem',
                                  fontSize: '0.74rem',
                                }}
                              >
                                完了 Complete
                              </button>
                            )}
                            {(appt.status === 'SCHEDULED' || appt.status === 'CHECKED_IN') && (
                              <button
                                type="button"
                                onClick={() => void handleStatusChange(appt.id, 'CANCELLED')}
                                className="btn btn-danger"
                                style={{
                                  minHeight: '32px',
                                  padding: '0.2rem 0.55rem',
                                  fontSize: '0.74rem',
                                }}
                              >
                                Cancel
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
            {viewMode === 'list' && (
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
            )}
          </>
        )}
      </div>
    </div>
  );
}
