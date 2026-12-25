'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { RoleGuard } from '@/components/RoleGuard';
import { apiFetch } from '@/lib/api';
import { useClinic } from '@/lib/clinic-context';
import { lookupJapanesePostalCode } from '@/lib/i18n';

interface PatientRecord {
  id: string;
  patientCode: string | null;
  fullName: string;
  furigana: string | null;
  phone: string;
  email: string | null;
  insurerNumber: string | null;
  copayRatePercent: number;
  postalCode: string | null;
  address: string | null;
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
  const [furigana, setFurigana] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [insurerNumber, setInsurerNumber] = useState('');
  const [copayRatePercent, setCopayRatePercent] = useState(30);
  const [postalCode, setPostalCode] = useState('');
  const [address, setAddress] = useState('');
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

  async function handlePostalChange(nextPostal: string) {
    setPostalCode(nextPostal);
    const digits = nextPostal.replace(/[^0-9]/g, '');
    if (digits.length === 7) {
      const found = await lookupJapanesePostalCode(digits);
      if (found && !address) {
        setAddress(found);
      }
    }
  }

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
        body: JSON.stringify({
          fullName,
          furigana: furigana || undefined,
          phone,
          email,
          insurerNumber: insurerNumber || undefined,
          copayRatePercent,
          postalCode: postalCode || undefined,
          address: address || undefined,
        }),
      });
      setSuccessMsg(`Registered patient "${fullName}".`);
      setFullName('');
      setFurigana('');
      setPhone('');
      setEmail('');
      setInsurerNumber('');
      setPostalCode('');
      setAddress('');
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
          <h1 style={{ margin: 0, fontSize: '1.75rem' }}>Patients · 患者台帳</h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
            <span className="tabular-nums">{total}</span> patients strictly scoped to{' '}
            <strong>{activeTenant?.tenantName}</strong> (診察券番号・フリガナ・保険証対応).
          </p>
        </div>
        <input
          type="search"
          aria-label="Search patients"
          placeholder="Search 漢字, フリガナ, P-0001, phone..."
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
          className="input"
          style={{ maxWidth: '300px' }}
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
            gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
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
              placeholder="山田 太郎 / Su Su Aung"
            />
          </div>
          <div>
            <label
              htmlFor="pat-furigana"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              フリガナ (Katakana)
            </label>
            <input
              id="pat-furigana"
              value={furigana}
              onChange={(e) => setFurigana(e.target.value)}
              className="input"
              placeholder="ヤマダ タロウ"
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
              placeholder="090-1234-5678"
            />
          </div>
          <div>
            <label
              htmlFor="pat-copay"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              負担割合 (Insurance Co-Pay)
            </label>
            <select
              id="pat-copay"
              value={copayRatePercent}
              onChange={(e) => setCopayRatePercent(Number(e.target.value))}
              className="input"
            >
              <option value={30}>3割負担 (30% · 一般保険)</option>
              <option value={20}>2割負担 (20% · 高齢・未就学)</option>
              <option value={10}>1割負担 (10% · 後期高齢)</option>
              <option value={100}>自費 100% (自由診療)</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="pat-insurer"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              保険者番号 (8 Digits)
            </label>
            <input
              id="pat-insurer"
              value={insurerNumber}
              onChange={(e) => setInsurerNumber(e.target.value)}
              className="input tabular-nums"
              placeholder="06130012"
              maxLength={8}
            />
          </div>
          <div>
            <label
              htmlFor="pat-postal"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              〒郵便番号 (Auto-fill)
            </label>
            <input
              id="pat-postal"
              value={postalCode}
              onChange={(e) => void handlePostalChange(e.target.value)}
              className="input tabular-nums"
              placeholder="100-0001"
            />
          </div>
          <div>
            <label
              htmlFor="pat-address"
              style={{
                display: 'block',
                fontSize: '0.8rem',
                fontWeight: 600,
                marginBottom: '0.375rem',
              }}
            >
              住所 / Address
            </label>
            <input
              id="pat-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="input"
              placeholder="東京都千代田区..."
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
                    <th>診察券番号</th>
                    <th>Patient Name / フリガナ</th>
                    <th>負担割合 · 保険者番号</th>
                    <th>Phone</th>
                    <th>住所 / Email</th>
                  </tr>
                </thead>
                <tbody>
                  {patients.map((p) => (
                    <tr key={p.id}>
                      <td className="tabular-nums">
                        <span className="badge badge-free">{p.patientCode ?? '—'}</span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{p.fullName}</div>
                        {p.furigana && (
                          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                            {p.furigana}
                          </div>
                        )}
                      </td>
                      <td className="tabular-nums">
                        <span
                          className={
                            p.copayRatePercent < 100 ? 'badge badge-pro' : 'badge badge-warn'
                          }
                        >
                          {p.copayRatePercent === 100
                            ? '自費 100%'
                            : `${p.copayRatePercent / 10}割 (${p.copayRatePercent}%)`}
                        </span>
                        {p.insurerNumber && (
                          <div
                            style={{
                              fontSize: '0.75rem',
                              color: 'var(--text-muted)',
                              marginTop: '0.2rem',
                            }}
                          >
                            No. {p.insurerNumber}
                          </div>
                        )}
                      </td>
                      <td className="tabular-nums">{p.phone}</td>
                      <td style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                        {p.postalCode ? `〒${p.postalCode} ` : ''}
                        {p.address ?? p.email ?? '—'}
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
