'use client';

import Link from 'next/link';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { RoleGuard } from '@/components/RoleGuard';
import { apiFetch, formatCents } from '@/lib/api';
import { useClinic } from '@/lib/clinic-context';
import { useLocale } from '@/lib/i18n';

type CareType = 'INSURANCE' | 'SELF_PAY';
type PaymentMethod = 'CASH' | 'CREDIT_CARD' | 'PAYPAY' | 'STRIPE_ONLINE';

interface InvoiceItem {
  id: string;
  invoiceNumber: string;
  careType: CareType;
  grossAmount: number | null;
  copayRatePercent: number;
  taxRatePercent: number;
  amountCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  paymentMethod: PaymentMethod | null;
  status: 'DRAFT' | 'ISSUED' | 'PAID' | 'VOID';
  patient: { id: string; patientCode?: string | null; fullName: string; furigana?: string | null };
}

interface PatientOption {
  id: string;
  patientCode?: string | null;
  fullName: string;
  copayRatePercent?: number;
}

interface InvoicesResponse {
  data: InvoiceItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  CASH: '現金 (Cash)',
  CREDIT_CARD: 'クレカ (Card)',
  PAYPAY: 'PayPay / QR',
  STRIPE_ONLINE: 'Stripe Online',
};

export default function InvoicesPage() {
  const { activeTenant } = useClinic();
  const { t } = useLocale();
  const isJpy = (activeTenant?.currency ?? 'USD') === 'JPY';

  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [patientId, setPatientId] = useState('');
  const [careType, setCareType] = useState<CareType>('INSURANCE');
  const [grossInput, setGrossInput] = useState('10000');
  const [copayRatePercent, setCopayRatePercent] = useState(30);
  const [taxRatePercent, setTaxRatePercent] = useState(10);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isJpy) {
      setCareType('INSURANCE');
      setGrossInput('10000');
    } else {
      setCareType('SELF_PAY');
      setGrossInput('95.00');
    }
  }, [isJpy, activeTenant?.tenantId]);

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
        setCopayRatePercent(apptRes.patients[0]!.copayRatePercent ?? 30);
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
      const grossMinor = isJpy
        ? Math.round(Number(grossInput))
        : Math.round(Number(grossInput) * 100);

      await apiFetch('/api/v1/invoices', {
        method: 'POST',
        tenantId: activeTenant.tenantId,
        body: JSON.stringify({
          patientId,
          careType,
          grossAmount: grossMinor,
          copayRatePercent: careType === 'INSURANCE' ? copayRatePercent : 100,
          taxRatePercent: careType === 'INSURANCE' ? 0 : taxRatePercent,
        }),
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
        body: JSON.stringify({
          status,
          ...(status === 'PAID' ? { paymentMethod } : {}),
        }),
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
          <h1 style={{ margin: 0, fontSize: '1.75rem' }}>
            Invoices · 会計・領収書 ({activeTenant?.currency ?? 'USD'})
          </h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
            {activeTenant?.qualifiedInvoiceNumber
              ? `適格請求書登録番号: ${activeTenant.qualifiedInvoiceNumber} · 保険診療(非課税) / 自由診療(消費税10%)`
              : 'Integer minor-unit accounting with Redis cache versioning.'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            aria-label="Reception payment method"
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
            className="input"
            style={{ width: 'auto', minHeight: '40px' }}
          >
            <option value="CASH">窓口決済: 現金 (Cash)</option>
            <option value="CREDIT_CARD">窓口決済: クレカ (Card)</option>
            <option value="PAYPAY">窓口決済: PayPay / QR</option>
            <option value="STRIPE_ONLINE">Stripe Online</option>
          </select>
          <input
            type="search"
            aria-label="Search invoices"
            placeholder="Search INV-#, 漢字, フリガナ..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            className="input"
            style={{ width: '240px' }}
          />
        </div>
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
            gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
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
              onChange={(e) => {
                setPatientId(e.target.value);
                const found = patients.find((p) => p.id === e.target.value);
                if (found?.copayRatePercent) setCopayRatePercent(found.copayRatePercent);
              }}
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
              htmlFor="inv-caretype"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              診療区分 (Care Type)
            </label>
            <select
              id="inv-caretype"
              value={careType}
              onChange={(e) => setCareType(e.target.value as CareType)}
              className="input"
            >
              <option value="INSURANCE">{t('careInsurance')}</option>
              <option value="SELF_PAY">{t('careSelfPay')}</option>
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
              {isJpy ? '診療費総額 (JPY ¥)' : 'Gross Amount (USD)'}
            </label>
            <input
              id="inv-amount"
              type="number"
              step={isJpy ? '1' : '0.01'}
              min="1"
              required
              value={grossInput}
              onChange={(e) => setGrossInput(e.target.value)}
              className="input tabular-nums"
            />
          </div>

          {careType === 'INSURANCE' ? (
            <div>
              <label
                htmlFor="inv-copay"
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  marginBottom: '0.375rem',
                }}
              >
                負担割合 (Co-Pay)
              </label>
              <select
                id="inv-copay"
                value={copayRatePercent}
                onChange={(e) => setCopayRatePercent(Number(e.target.value))}
                className="input"
              >
                <option value={30}>3割 (30% · 非課税)</option>
                <option value={20}>2割 (20% · 非課税)</option>
                <option value={10}>1割 (10% · 非課税)</option>
              </select>
            </div>
          ) : (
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
                消費税率 (Tax %)
              </label>
              <select
                id="inv-tax"
                value={taxRatePercent}
                onChange={(e) => setTaxRatePercent(Number(e.target.value))}
                className="input"
              >
                <option value={10}>標準税率 10%</option>
                <option value={8}>軽減税率 8%</option>
                <option value={0}>非課税 0%</option>
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            data-testid="issue-invoice-btn"
            className="btn btn-primary"
          >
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
                    <th>区分</th>
                    <th>請求額 (Subtotal)</th>
                    <th>消費税 (Tax)</th>
                    <th>合計 (Total)</th>
                    <th>Status · 決済</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="tabular-nums" style={{ fontWeight: 700 }}>
                        {inv.invoiceNumber}
                      </td>
                      <td>
                        <div>
                          {inv.patient.patientCode ? `[${inv.patient.patientCode}] ` : ''}
                          {inv.patient.fullName}
                        </div>
                      </td>
                      <td>
                        <span
                          className={
                            inv.careType === 'INSURANCE' ? 'badge badge-pro' : 'badge badge-free'
                          }
                        >
                          {inv.careType === 'INSURANCE'
                            ? `保険 ${inv.copayRatePercent / 10}割`
                            : `自由 ${inv.taxRatePercent}%`}
                        </span>
                      </td>
                      <td className="tabular-nums">{formatCents(inv.amountCents, inv.currency)}</td>
                      <td className="tabular-nums">
                        {inv.careType === 'INSURANCE'
                          ? '非課税'
                          : formatCents(inv.taxCents, inv.currency)}
                      </td>
                      <td className="tabular-nums" style={{ fontWeight: 700 }}>
                        {formatCents(inv.totalCents, inv.currency)}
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
                        {inv.paymentMethod && (
                          <div
                            style={{
                              fontSize: '0.72rem',
                              color: 'var(--text-muted)',
                              marginTop: '0.2rem',
                            }}
                          >
                            {PAYMENT_LABELS[inv.paymentMethod]}
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
                          <Link
                            href={`/dashboard/invoices/${inv.id}/receipt`}
                            data-testid={`receipt-link-${inv.invoiceNumber}`}
                            className="btn btn-outline"
                            style={{
                              minHeight: '32px',
                              padding: '0.2rem 0.55rem',
                              fontSize: '0.74rem',
                            }}
                          >
                            {t('printReceipt')}
                          </Link>
                          <RoleGuard allowed={['OWNER', 'STAFF']}>
                            {inv.status !== 'PAID' && inv.status !== 'VOID' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleStatusUpdate(inv.id, 'PAID')}
                                  className="btn btn-outline"
                                  style={{
                                    minHeight: '32px',
                                    padding: '0.2rem 0.55rem',
                                    fontSize: '0.74rem',
                                  }}
                                >
                                  Mark Paid
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleStatusUpdate(inv.id, 'VOID')}
                                  className="btn btn-danger"
                                  style={{
                                    minHeight: '32px',
                                    padding: '0.2rem 0.55rem',
                                    fontSize: '0.74rem',
                                  }}
                                >
                                  Void
                                </button>
                              </>
                            )}
                          </RoleGuard>
                        </div>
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
