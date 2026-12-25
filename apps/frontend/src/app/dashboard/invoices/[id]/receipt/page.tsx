'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { apiFetch, formatCents, formatDateTime } from '@/lib/api';
import { useClinic } from '@/lib/clinic-context';

interface ReceiptDetail {
  id: string;
  invoiceNumber: string;
  careType: 'INSURANCE' | 'SELF_PAY';
  grossAmount: number | null;
  copayRatePercent: number;
  taxRatePercent: number;
  amountCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  paymentMethod: string | null;
  status: string;
  issuedAt: string | null;
  paidAt: string | null;
  createdAt: string;
  patient: {
    patientCode: string | null;
    fullName: string;
    furigana: string | null;
    insurerNumber: string | null;
  };
  tenant: {
    name: string;
    currency: string;
    qualifiedInvoiceNumber: string | null;
  };
  appointment: {
    providerName: string;
    roomName: string;
    reason: string;
    scheduledAt: string;
  } | null;
}

export default function QualifiedReceiptPage() {
  const params = useParams<{ id: string }>();
  const { activeTenant } = useClinic();
  const [receipt, setReceipt] = useState<ReceiptDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeTenant || !params.id) return;
    let cancelled = false;
    apiFetch<{ data: ReceiptDetail }>(`/api/v1/invoices/${params.id}`, {
      tenantId: activeTenant.tenantId,
    })
      .then((res) => {
        if (!cancelled) setReceipt(res.data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Receipt not found');
      });
    return () => {
      cancelled = true;
    };
  }, [activeTenant, params.id]);

  if (error) {
    return (
      <div className="bento-card" role="alert">
        {error}
      </div>
    );
  }

  if (!receipt) {
    return <div className="bento-card">Loading receipt (領収書を作成中)...</div>;
  }

  return (
    <div
      style={{
        maxWidth: '720px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '1.25rem',
      }}
    >
      <div
        className="no-print"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
      >
        <Link href="/dashboard/invoices" className="btn btn-outline">
          ← Back to Invoices
        </Link>
        <button
          type="button"
          data-testid="print-receipt-btn"
          onClick={() => window.print()}
          className="btn btn-primary"
        >
          印刷 / Save PDF (領収書)
        </button>
      </div>

      <article
        data-testid="qualified-receipt-card"
        className="bento-card"
        style={{ padding: '2.25rem', border: '1px solid #0f172a' }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            borderBottom: '2px solid #0f172a',
            paddingBottom: '1rem',
          }}
        >
          <div>
            <div
              style={{
                fontSize: '0.78rem',
                fontWeight: 700,
                letterSpacing: '0.1em',
                color: 'var(--text-secondary)',
              }}
            >
              領収書 兼 診療明細書 (適格簡易請求書)
            </div>
            <h1 style={{ margin: '0.25rem 0 0', fontSize: '1.75rem' }}>領 収 書 / RECEIPT</h1>
          </div>
          <div style={{ textAlign: 'right', fontSize: '0.84rem' }} className="tabular-nums">
            <div>
              <strong>No.</strong> {receipt.invoiceNumber}
            </div>
            <div>
              <strong>発行日 (JST):</strong>{' '}
              {formatDateTime(receipt.issuedAt ?? receipt.createdAt, 'ja')}
            </div>
            <div>
              <strong>状態:</strong> {receipt.status}
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '1.5rem',
            marginTop: '1.25rem',
          }}
        >
          <div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              患者様氏名 (Patient)
            </div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.2rem' }}>
              {receipt.patient.fullName} 様
            </div>
            {receipt.patient.furigana && (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                {receipt.patient.furigana}
              </div>
            )}
            <div className="tabular-nums" style={{ fontSize: '0.82rem', marginTop: '0.35rem' }}>
              診察券番号: {receipt.patient.patientCode ?? '—'}
              {receipt.patient.insurerNumber
                ? ` · 保険者番号: ${receipt.patient.insurerNumber}`
                : ''}
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>{receipt.tenant.name}</div>
            {receipt.tenant.qualifiedInvoiceNumber && (
              <div
                data-testid="qualified-reg-number"
                className="tabular-nums"
                style={{ fontSize: '0.84rem', fontWeight: 700, marginTop: '0.25rem' }}
              >
                登録番号: {receipt.tenant.qualifiedInvoiceNumber}
              </div>
            )}
            <div
              style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}
            >
              決済方法: {receipt.paymentMethod ?? '窓口未決済'}
            </div>
          </div>
        </div>

        <div
          style={{
            margin: '1.5rem 0',
            padding: '1.125rem 1.5rem',
            background: 'var(--bg-muted)',
            borderRadius: '12px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span style={{ fontWeight: 700, fontSize: '1.05rem' }}>領収金額合計 (Total Amount)</span>
          <span className="tabular-nums" style={{ fontSize: '1.85rem', fontWeight: 900 }}>
            {formatCents(receipt.totalCents, receipt.currency)}
          </span>
        </div>

        <table>
          <thead>
            <tr>
              <th>項目 / 診療内容</th>
              <th>診療区分</th>
              <th>金額 (税抜 / 負担額)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                {receipt.appointment?.reason ?? '外来診療費 (Clinical Consultation)'}
                {receipt.appointment && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    担当: {receipt.appointment.providerName} ({receipt.appointment.roomName})
                  </div>
                )}
              </td>
              <td>
                {receipt.careType === 'INSURANCE'
                  ? `保険診療 (${receipt.copayRatePercent / 10}割負担 · 非課税)`
                  : `自由診療 (課税 ${receipt.taxRatePercent}%)`}
              </td>
              <td className="tabular-nums" style={{ fontWeight: 700 }}>
                {formatCents(receipt.amountCents, receipt.currency)}
              </td>
            </tr>
          </tbody>
        </table>

        <div
          className="tabular-nums"
          style={{
            marginTop: '1.25rem',
            paddingTop: '1rem',
            borderTop: '1px solid var(--border-hairline)',
            fontSize: '0.86rem',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: '0.3rem',
          }}
        >
          {receipt.careType === 'INSURANCE' ? (
            <>
              <div>
                診療費総額 (100%):{' '}
                {formatCents(receipt.grossAmount ?? receipt.amountCents, receipt.currency)}
              </div>
              <div>
                非課税対象 ({receipt.copayRatePercent}% 窓口負担):{' '}
                {formatCents(receipt.amountCents, receipt.currency)}
              </div>
              <div>消費税額 (非課税): {formatCents(0, receipt.currency)}</div>
            </>
          ) : (
            <>
              <div>
                {receipt.taxRatePercent}%対象 (税抜):{' '}
                {formatCents(receipt.amountCents, receipt.currency)}
              </div>
              <div>
                内消費税額 ({receipt.taxRatePercent}%):{' '}
                {formatCents(receipt.taxCents, receipt.currency)}
              </div>
            </>
          )}
        </div>
      </article>
    </div>
  );
}
