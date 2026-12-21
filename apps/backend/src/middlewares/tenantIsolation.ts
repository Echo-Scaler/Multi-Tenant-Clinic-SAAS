import type { NextFunction, Request, Response } from 'express';
import type { PlanTier, Role } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { AppError } from '../utils/errors.js';

export interface TenantContext {
  userId: string;
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  role: Role;
  plan: PlanTier;
  appointmentQuota: number;
}

declare module 'express-serve-static-core' {
  interface Request {
    authUser?: {
      userId: string;
      email: string;
      fullName: string;
    };
    tenantContext?: TenantContext;
  }
}

export async function requireTenantContext(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = req.authUser?.userId;
    if (!userId) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    }

    const requestedTenantId = req.header('x-tenant-id')?.trim();
    if (!requestedTenantId) {
      throw new AppError(400, 'TENANT_HEADER_REQUIRED', 'X-Tenant-Id header is required');
    }

    const membership = await prisma.tenantMember.findUnique({
      where: {
        tenantId_userId: {
          tenantId: requestedTenantId,
          userId,
        },
      },
      include: {
        tenant: true,
      },
    });

    if (!membership) {
      // Anti-enumeration: deny cross-tenant access deterministically
      throw new AppError(403, 'TENANT_ACCESS_DENIED', 'Access denied for the requested clinic');
    }

    req.tenantContext = {
      userId,
      tenantId: membership.tenantId,
      tenantSlug: membership.tenant.slug,
      tenantName: membership.tenant.name,
      role: membership.role,
      plan: membership.tenant.plan,
      appointmentQuota: membership.tenant.appointmentQuota,
    };

    next();
  } catch (err) {
    next(err);
  }
}
