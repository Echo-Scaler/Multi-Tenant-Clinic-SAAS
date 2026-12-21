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

export default function InvoicesPage() {
  const { activeTenant } = useClinic();
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [patientId, setPatientId] = useState('');
  const [amountDollars, setAmountDollars] = useState('95.00');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!activeTenant) return;
    setLoading(true);
    try {
      const [invRes, apptRes] = await Promise.all([
        apiFetch<{ data: InvoiceItem[] }>('/api/v1/invoices', { tenantId: activeTenant.tenantId }),
        apiFetch<{ patients: PatientOption[] }>('/api/v1/appointments', {
          tenantId: activeTenant.tenantId,
        }),
      ]);
      setInvoices(invRes.data);
      setPatients(apptRes.patients);
      if (apptRes.patients[0]) {
        setPatientId((prev) => prev || apptRes.patients[0]!.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load invoices');
    } finally {
      setLoading(false);
    }
  }, [activeTenant]);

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
      const taxCents = Math.round(amountCents * 0.05);
      await apiFetch('/api/v1/invoices', {
        method: 'POST',
        tenantId: activeTenant.tenantId,
        body: JSON.stringify({ patientId, amountCents, taxCents }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue invoice');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMarkPaid(id: string) {
    if (!activeTenant) return;
    await apiFetch(`/api/v1/invoices/${id}/status`, {
      method: 'PATCH',
      tenantId: activeTenant.tenantId,
      body: JSON.stringify({ status: 'PAID' }),
    });
    await loadData();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.75rem' }}>Invoices</h1>
        <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
          Integer-cents accounting with automatic Redis cache invalidation.
        </p>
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
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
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
              Amount (USD)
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
          <button type="submit" disabled={submitting} className="btn btn-primary">
            {submitting ? 'Issuing...' : 'Issue Invoice'}
          </button>
        </form>
      </RoleGuard>

      <div className="bento-card">
        {loading ? (
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>Loading invoices...</p>
        ) : (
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
                        className={inv.status === 'PAID' ? 'badge badge-pro' : 'badge badge-warn'}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td>
                      <RoleGuard allowed={['OWNER', 'STAFF']}>
                        {inv.status !== 'PAID' && inv.status !== 'VOID' && (
                          <button
                            type="button"
                            onClick={() => void handleMarkPaid(inv.id)}
                            className="btn btn-outline"
                            style={{
                              minHeight: '34px',
                              padding: '0.25rem 0.625rem',
                              fontSize: '0.75rem',
                            }}
                          >
                            Mark Paid
                          </button>
                        )}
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
