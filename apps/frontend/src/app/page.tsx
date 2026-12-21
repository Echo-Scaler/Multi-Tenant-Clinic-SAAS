import Link from 'next/link';

export default function HomePage() {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '2rem',
      }}
    >
      <div className="bento-card" style={{ maxWidth: '520px', textAlign: 'center' }}>
        <span className="badge badge-pro">Enterprise Multi-Tenant SaaS</span>
        <h1 style={{ margin: '1rem 0 0.5rem', fontSize: '2rem', letterSpacing: '-0.02em' }}>
          ClinicSaaS Platform
        </h1>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
          B2B Multi-Tenant Clinic Appointment &amp; Invoicing platform with strict tenant isolation,
          RBAC, Free-plan quota enforcement, and Stripe Sandbox billing.
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
          <Link href="/login" className="btn btn-primary">
            Open Recruiter Demo &amp; Login
          </Link>
          <Link href="/dashboard" className="btn btn-outline">
            Dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
