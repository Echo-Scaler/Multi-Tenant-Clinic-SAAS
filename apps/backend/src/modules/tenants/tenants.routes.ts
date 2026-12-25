import { AppointmentStatus, Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { requireAuth } from '../../middlewares/auth.js';
import { requireRole } from '../../middlewares/rbac.js';
import { requireTenantContext } from '../../middlewares/tenantIsolation.js';
import { AppError } from '../../utils/errors.js';

const router = Router();

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const memberships = await prisma.tenantMember.findMany({
      where: { userId: req.authUser!.userId },
      include: { tenant: true },
      orderBy: { createdAt: 'asc' },
    });

    res.status(200).json({
      data: memberships.map((m) => ({
        tenantId: m.tenantId,
        tenantSlug: m.tenant.slug,
        tenantName: m.tenant.name,
        plan: m.tenant.plan,
        appointmentQuota: m.tenant.appointmentQuota,
        currency: m.tenant.currency,
        qualifiedInvoiceNumber: m.tenant.qualifiedInvoiceNumber,
        timezone: m.tenant.timezone,
        role: m.role,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/current', requireTenantContext, async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const [appointmentCount, patientCount, invoiceCount] = await Promise.all([
      prisma.appointment.count({
        where: { tenantId: ctx.tenantId, status: { not: AppointmentStatus.CANCELLED } },
      }),
      prisma.patient.count({ where: { tenantId: ctx.tenantId } }),
      prisma.invoice.count({ where: { tenantId: ctx.tenantId } }),
    ]);

    res.status(200).json({
      data: {
        ...ctx,
        usage: {
          appointmentCount,
          patientCount,
          invoiceCount,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/members', requireTenantContext, async (req, res, next) => {
  try {
    const members = await prisma.tenantMember.findMany({
      where: { tenantId: req.tenantContext!.tenantId },
      include: {
        user: {
          select: { id: true, email: true, fullName: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    res.status(200).json({
      data: members.map((m) => ({
        id: m.id,
        userId: m.userId,
        email: m.user.email,
        fullName: m.user.fullName,
        role: m.role,
        createdAt: m.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

const updateRoleSchema = z.object({
  role: z.nativeEnum(Role),
});

router.patch(
  '/members/:memberId/role',
  requireTenantContext,
  requireRole(Role.OWNER),
  async (req, res, next) => {
    try {
      const { role } = updateRoleSchema.parse(req.body);
      const memberId = String(req.params.memberId);
      const tenantId = req.tenantContext!.tenantId;

      const existing = await prisma.tenantMember.findFirst({
        where: { id: memberId, tenantId },
      });

      if (!existing) {
        throw new AppError(404, 'MEMBER_NOT_FOUND', 'Clinic member not found');
      }

      if (existing.role === Role.OWNER && role !== Role.OWNER) {
        const ownerCount = await prisma.tenantMember.count({
          where: { tenantId, role: Role.OWNER },
        });
        if (ownerCount <= 1) {
          throw new AppError(409, 'LAST_OWNER_PROTECTED', 'Cannot demote the last Clinic Owner');
        }
      }

      const updated = await prisma.tenantMember.update({
        where: { id: existing.id },
        data: { role },
      });

      res.status(200).json({ data: updated });
    } catch (err) {
      next(err);
    }
  },
);

const updateSettingsSchema = z.object({
  qualifiedInvoiceNumber: z
    .string()
    .trim()
    .regex(/^T\d{13}$/, 'Qualified Invoice Number (登録番号) must be T followed by 13 digits')
    .nullable()
    .optional(),
  currency: z.enum(['JPY', 'USD']).optional(),
});

router.patch('/settings', requireTenantContext, requireRole(Role.OWNER), async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const input = updateSettingsSchema.parse(req.body);
    const updated = await prisma.tenant.update({
      where: { id: ctx.tenantId },
      data: {
        ...(input.qualifiedInvoiceNumber !== undefined
          ? { qualifiedInvoiceNumber: input.qualifiedInvoiceNumber }
          : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
      },
    });
    res.status(200).json({ data: updated });
  } catch (err) {
    next(err);
  }
});

export { router as tenantsRouter };
