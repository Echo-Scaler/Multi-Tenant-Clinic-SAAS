'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { RoleGuard } from '@/components/RoleGuard';
import { apiFetch, formatCents } from '@/lib/api';
import { useClinic } from '@/lib/clinic-context';

interface InvoiceItem {
  id: string;
  invoiceNumber: string;
  amountCents: number;
  taxCents: number;
  totalCents: number;
  status: 'DRAFT' | 'ISSUED' | 'PAID' | 'VOID';
  patient: { id: string; fullName: string };
}

interface PatientOption {
  id: string;
  fullName: string;
}

interface InvoicesResponse {
  data: InvoiceItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export default function InvoicesPage() {
  const { activeTenant } = useClinic();
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [patientId, setPatientId] = useState('');
  const [amountDollars, setAmountDollars] = useState('95.00');
  const [taxRatePercent, setTaxRatePercent] = useState('5');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!activeTenant) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '20' });
      if (search.trim()) qs.set('q', search.trim());
      const [invRes, apptRes] = await Promise.all([
        apiFetch<InvoicesResponse>(`/api/v1/invoices?${qs.toString()}`, {
          tenantId: activeTenant.tenantId,
        }),
        apiFetch<{ patients: PatientOption[] }>('/api/v1/appointments?limit=1', {
          tenantId: activeTenant.tenantId,
        }),
      ]);
      setInvoices(invRes.data);
      setTotalPages(invRes.pagination.totalPages);
      setPatients(apptRes.patients);
      if (apptRes.patients[0]) {
        setPatientId((prev) => prev || apptRes.patients[0]!.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load invoices');
    } finally {
      setLoading(false);
    }
  }, [activeTenant, page, search]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreateInvoice(e: FormEvent) {
    e.preventDefault();
    if (!activeTenant) return;
    setError(null);
    setSubmitting(true);
    try {
      const amountCents = Math.round(Number(amountDollars) * 100);
      const taxCents = Math.round(amountCents * (Number(taxRatePercent) / 100));
      await apiFetch('/api/v1/invoices', {
        method: 'POST',
        tenantId: activeTenant.tenantId,
        body: JSON.stringify({ patientId, amountCents, taxCents }),
      });
      setPage(1);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue invoice');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusUpdate(id: string, status: 'PAID' | 'VOID') {
    if (!activeTenant) return;
    setError(null);
    try {
      await apiFetch(`/api/v1/invoices/${id}/status`, {
        method: 'PATCH',
        tenantId: activeTenant.tenantId,
        body: JSON.stringify({ status }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update invoice');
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
          <h1 style={{ margin: 0, fontSize: '1.75rem' }}>Invoices</h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
            Integer-cents accounting with automatic Redis cache invalidation.
          </p>
        </div>
        <input
          type="search"
          aria-label="Search invoices"
          placeholder="Search invoice # or patient..."
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
          className="input"
          style={{ maxWidth: '280px' }}
        />
      </div>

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
          onSubmit={(e) => void handleCreateInvoice(e)}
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
              htmlFor="inv-patient"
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
              id="inv-patient"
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
              htmlFor="inv-amount"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              Subtotal (USD)
            </label>
            <input
              id="inv-amount"
              type="number"
              step="0.01"
              min="1"
              required
              value={amountDollars}
              onChange={(e) => setAmountDollars(e.target.value)}
              className="input tabular-nums"
            />
          </div>
          <div>
            <label
              htmlFor="inv-tax"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              Tax (%)
            </label>
            <input
              id="inv-tax"
              type="number"
              step="0.5"
              min="0"
              max="30"
              required
              value={taxRatePercent}
              onChange={(e) => setTaxRatePercent(e.target.value)}
              className="input tabular-nums"
            />
          </div>
          <button type="submit" disabled={submitting} className="btn btn-primary">
            {submitting ? 'Issuing...' : 'Issue Invoice'}
          </button>
        </form>
      </RoleGuard>

      <div className="bento-card">
        {loading ? (
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>Loading invoices...</p>
        ) : invoices.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
            No invoices match your query. Issue a new invoice above or clear the search filter.
          </p>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Invoice #</th>
                    <th>Patient</th>
                    <th>Subtotal</th>
                    <th>Tax</th>
                    <th>Total</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="tabular-nums" style={{ fontWeight: 700 }}>
                        {inv.invoiceNumber}
                      </td>
                      <td>{inv.patient.fullName}</td>
                      <td className="tabular-nums">{formatCents(inv.amountCents)}</td>
                      <td className="tabular-nums">{formatCents(inv.taxCents)}</td>
                      <td className="tabular-nums" style={{ fontWeight: 700 }}>
                        {formatCents(inv.totalCents)}
                      </td>
                      <td>
                        <span
                          className={
                            inv.status === 'PAID'
                              ? 'badge badge-pro'
                              : inv.status === 'VOID'
                                ? 'badge badge-danger'
                                : 'badge badge-warn'
                          }
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td>
                        <RoleGuard allowed={['OWNER', 'STAFF']}>
                          {inv.status !== 'PAID' && inv.status !== 'VOID' && (
                            <div style={{ display: 'flex', gap: '0.375rem' }}>
                              <button
                                type="button"
                                onClick={() => void handleStatusUpdate(inv.id, 'PAID')}
                                className="btn btn-outline"
                                style={{
                                  minHeight: '34px',
                                  padding: '0.25rem 0.625rem',
                                  fontSize: '0.75rem',
                                }}
                              >
                                Mark Paid
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleStatusUpdate(inv.id, 'VOID')}
                                className="btn btn-danger"
                                style={{
                                  minHeight: '34px',
                                  padding: '0.25rem 0.625rem',
                                  fontSize: '0.75rem',
                                }}
                              >
                                Void
                              </button>
                            </div>
                          )}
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
