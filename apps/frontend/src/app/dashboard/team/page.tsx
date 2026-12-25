'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { RoleGuard } from '@/components/RoleGuard';
import { apiFetch } from '@/lib/api';
import { type Role, useClinic } from '@/lib/clinic-context';

interface TeamMember {
  id: string;
  userId: string;
  email: string;
  fullName: string;
  role: Role;
}

export default function TeamPage() {
  const { activeTenant, user } = useClinic();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    if (!activeTenant || activeTenant.role !== 'OWNER') return;
    setLoading(true);
    try {
      const res = await apiFetch<{ data: TeamMember[] }>('/api/v1/tenants/members', {
        tenantId: activeTenant.tenantId,
      });
      setMembers(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load team members');
    } finally {
      setLoading(false);
    }
  }, [activeTenant]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  async function handleRoleChange(memberId: string, role: Role) {
    if (!activeTenant) return;
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/v1/tenants/members/${memberId}/role`, {
        method: 'PATCH',
        tenantId: activeTenant.tenantId,
        body: JSON.stringify({ role }),
      });
      setMessage(`Updated member role to ${role}.`);
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update role');
    }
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
            Team role administration is restricted to Clinic <strong>OWNER</strong> accounts.
          </p>
          <Link href="/dashboard" className="btn btn-outline">
            Return to Overview
          </Link>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.75rem' }}>Team &amp; Roles</h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-secondary)' }}>
            Manage clinic member permissions for <strong>{activeTenant?.tenantName}</strong>.
          </p>
        </div>

        {message && (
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
            {message}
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

        <div className="bento-card">
          {loading ? (
            <p style={{ color: 'var(--text-secondary)', margin: 0 }}>Loading clinic members...</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Email</th>
                    <th>Current Role</th>
                    <th>Change Role</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.id}>
                      <td style={{ fontWeight: 600 }}>
                        {m.fullName} {m.userId === user?.id ? '(You)' : ''}
                      </td>
                      <td>{m.email}</td>
                      <td>
                        <span
                          className={m.role === 'OWNER' ? 'badge badge-pro' : 'badge badge-free'}
                        >
                          {m.role}
                        </span>
                      </td>
                      <td>
                        <select
                          aria-label={`Role for ${m.fullName}`}
                          value={m.role}
                          onChange={(e) => void handleRoleChange(m.id, e.target.value as Role)}
                          className="input"
                          style={{ width: 'auto', minHeight: '36px', padding: '0.25rem 0.625rem' }}
                        >
                          <option value="OWNER">OWNER</option>
                          <option value="STAFF">STAFF</option>
                          <option value="VIEWER">VIEWER</option>
                        </select>
                      </td>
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
