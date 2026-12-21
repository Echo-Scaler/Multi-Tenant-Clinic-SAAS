import type { NextFunction, Request, Response } from 'express';
import type { Role } from '@prisma/client';
import { AppError } from '../utils/errors.js';

export function requireRole(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const role = req.tenantContext?.role;
    if (!role) {
      next(new AppError(403, 'TENANT_CONTEXT_MISSING', 'Tenant role context is required'));
      return;
    }

    if (!allowedRoles.includes(role)) {
      next(
        new AppError(403, 'FORBIDDEN_ROLE', `Role ${role} is not permitted to perform this action`),
      );
      return;
    }

    next();
  };
}
