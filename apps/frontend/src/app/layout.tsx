import type { ReactNode } from 'react';
import { ClinicProvider } from '@/lib/clinic-context';
import './globals.css';

export const metadata = {
  title: 'ClinicSaaS — Multi-Tenant Clinic Management',
  description: 'B2B Multi-Tenant Clinic Appointment & Invoicing SaaS',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ClinicProvider>{children}</ClinicProvider>
      </body>
    </html>
  );
}
