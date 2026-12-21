'use client';

import type { ReactNode } from 'react';
import { type Role, useClinic } from '@/lib/clinic-context';

interface RoleGuardProps {
  allowed: Role[];
  children: ReactNode;
  fallback?: ReactNode;
}

export function RoleGuard({ allowed, children, fallback = null }: RoleGuardProps) {
  const { activeTenant } = useClinic();
  if (!activeTenant || !allowed.includes(activeTenant.role)) {
    return <>{fallback}</>;
  }
  return <>{children}</>;
}
