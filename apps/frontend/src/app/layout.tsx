import type { ReactNode } from 'react';
import { ClinicProvider } from '@/lib/clinic-context';
import { LocaleProvider } from '@/lib/i18n';
import './globals.css';

export const metadata = {
  title: 'ClinicSaaS — Multi-Tenant Clinic Management (Japan Edition)',
  description: 'B2B Multi-Tenant Clinic Appointment, Health Insurance & Qualified Invoicing SaaS',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <LocaleProvider>
          <ClinicProvider>{children}</ClinicProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
