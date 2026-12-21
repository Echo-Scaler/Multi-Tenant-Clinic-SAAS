'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { RoleGuard } from '@/components/RoleGuard';
import { apiFetch } from '@/lib/api';
import { useClinic } from '@/lib/clinic-context';

interface PatientRecord {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  createdAt: string;
}

interface PatientsResponse {
  data: PatientRecord[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export default function PatientsPage() {
  const { activeTenant } = useClinic();
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPatients = useCallback(async () => {
    if (!activeTenant) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '15' });
      if (search.trim()) qs.set('q', search.trim());
      const res = await apiFetch<PatientsResponse>(`/api/v1/patients?${qs.toString()}`, {
        tenantId: activeTenant.tenantId,
      });
      setPatients(res.data);
      setTotalPages(res.pagination.totalPages);
      setTotal(res.pagination.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load patients');
    } finally {
      setLoading(false);
    }
  }, [activeTenant, page, search]);

  useEffect(() => {
    void loadPatients();
  }, [loadPatients]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!activeTenant) return;
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/patients', {
        method: 'POST',
        tenantId: activeTenant.tenantId,
        body: JSON.stringify({ fullName, phone, email }),
      });
      setSuccessMsg(`Registered patient "${fullName}".`);
      setFullName('');
      setPhone('');
      setEmail('');
      setPage(1);
      await loadPatients();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not register patient');
    } finally {
      setSubmitting(false);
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
          <h1 style={{ margin: 0, fontSize: '1.75rem' }}>Patients</h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
            <span className="tabular-nums">{total}</span> patients strictly scoped to{' '}
            <strong>{activeTenant?.tenantName}</strong>.
          </p>
        </div>
        <input
          type="search"
          aria-label="Search patients"
          placeholder="Search name, phone, or email..."
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
          className="input"
          style={{ maxWidth: '280px' }}
        />
      </div>

      {successMsg && (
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
          {successMsg}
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

      <RoleGuard allowed={['OWNER', 'STAFF']}>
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
              htmlFor="pat-name"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              Full Name
            </label>
            <input
              id="pat-name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="input"
              placeholder="e.g. Su Su Aung"
            />
          </div>
          <div>
            <label
              htmlFor="pat-phone"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              Phone
            </label>
            <input
              id="pat-phone"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="input"
              placeholder="+95-9-555-0199"
            />
          </div>
          <div>
            <label
              htmlFor="pat-email"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              Email (Optional)
            </label>
            <input
              id="pat-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input"
              placeholder="patient@example.com"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            data-testid="create-patient-btn"
            className="btn btn-primary"
          >
            {submitting ? 'Saving...' : 'Register Patient'}
          </button>
        </form>
      </RoleGuard>

      <div className="bento-card">
        {loading ? (
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>Loading clinic patients...</p>
        ) : patients.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
            No patients match your filter. Register a new patient above or clear the search query.
          </p>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Patient Name</th>
                    <th>Phone</th>
                    <th>Email</th>
                  </tr>
                </thead>
                <tbody>
                  {patients.map((p) => (
                    <tr key={p.id}>
                      <td style={{ fontWeight: 600 }}>{p.fullName}</td>
                      <td className="tabular-nums">{p.phone}</td>
                      <td>{p.email ?? '—'}</td>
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
