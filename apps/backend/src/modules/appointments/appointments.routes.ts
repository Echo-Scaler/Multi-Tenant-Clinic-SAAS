import { AppointmentStatus, PlanTier, Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { invalidateTenantCache } from '../../config/redis.js';
import { requireAuth } from '../../middlewares/auth.js';
import { requireRole } from '../../middlewares/rbac.js';
import { requireTenantContext } from '../../middlewares/tenantIsolation.js';
import { AppError } from '../../utils/errors.js';

const router = Router();

router.use(requireAuth, requireTenantContext);

const ALLOWED_APPOINTMENT_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  [AppointmentStatus.SCHEDULED]: [
    AppointmentStatus.CHECKED_IN,
    AppointmentStatus.COMPLETED,
    AppointmentStatus.CANCELLED,
  ],
  [AppointmentStatus.CHECKED_IN]: [AppointmentStatus.COMPLETED, AppointmentStatus.CANCELLED],
  [AppointmentStatus.COMPLETED]: [],
  [AppointmentStatus.CANCELLED]: [],
};

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().max(100).optional(),
});

const createAppointmentSchema = z.object({
  patientId: z.string().min(1),
  providerName: z.string().trim().min(2).max(120),
  reason: z.string().trim().min(2).max(240),
  scheduledAt: z.string().datetime(),
});

const updateStatusSchema = z.object({
  status: z.nativeEnum(AppointmentStatus),
});

router.get('/', async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const { page, limit, q } = listQuerySchema.parse(req.query);
    const skip = (page - 1) * limit;

    const whereClause = {
      tenantId: ctx.tenantId,
      ...(q
        ? {
            OR: [
              { reason: { contains: q, mode: 'insensitive' as const } },
              { providerName: { contains: q, mode: 'insensitive' as const } },
              { patient: { fullName: { contains: q, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };

    const [appointments, totalFiltered, totalUsed, patients] = await Promise.all([
      prisma.appointment.findMany({
        where: whereClause,
        include: { patient: { select: { id: true, fullName: true, phone: true } } },
        orderBy: { scheduledAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.appointment.count({ where: whereClause }),
      prisma.appointment.count({
        where: { tenantId: ctx.tenantId, status: { not: AppointmentStatus.CANCELLED } },
      }),
      prisma.patient.findMany({
        where: { tenantId: ctx.tenantId },
        select: { id: true, fullName: true, phone: true },
        orderBy: { fullName: 'asc' },
        take: 100,
      }),
    ]);

    res.status(200).json({
      data: appointments,
      patients,
      pagination: {
        page,
        limit,
        total: totalFiltered,
        totalPages: Math.max(1, Math.ceil(totalFiltered / limit)),
      },
      quota: {
        plan: ctx.plan,
        used: totalUsed,
        limit: ctx.plan === PlanTier.PRO ? null : ctx.appointmentQuota,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRole(Role.OWNER, Role.STAFF), async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const input = createAppointmentSchema.parse(req.body);

    const created = await prisma.$transaction(async (tx) => {
      // Acquire exclusive row-level lock on Tenant so concurrent bookings cannot bypass FREE quota
      await tx.$executeRaw`SELECT id FROM "Tenant" WHERE id = ${ctx.tenantId} FOR UPDATE`;

      const patient = await tx.patient.findFirst({
        where: { id: input.patientId, tenantId: ctx.tenantId },
      });

      if (!patient) {
        throw new AppError(404, 'PATIENT_NOT_FOUND', 'Patient not found in this clinic');
      }

      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: ctx.tenantId },
      });

      if (tenant.plan === PlanTier.FREE) {
        const count = await tx.appointment.count({
          where: { tenantId: ctx.tenantId, status: { not: AppointmentStatus.CANCELLED } },
        });
        if (count >= tenant.appointmentQuota) {
          throw new AppError(
            402,
            'QUOTA_EXCEEDED',
            `Free plan limit of ${tenant.appointmentQuota} appointments reached. Upgrade to PRO for unlimited bookings.`,
            { used: count, limit: tenant.appointmentQuota },
          );
        }
      }

      const appointment = await tx.appointment.create({
        data: {
          tenantId: ctx.tenantId,
          patientId: patient.id,
          providerName: input.providerName,
          reason: input.reason,
          scheduledAt: new Date(input.scheduledAt),
        },
        include: { patient: { select: { id: true, fullName: true, phone: true } } },
      });

      await tx.auditLog.create({
        data: {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          action: 'APPOINTMENT_CREATED',
          resourceType: 'Appointment',
          resourceId: appointment.id,
          ipAddress: req.ip ?? null,
        },
      });

      return appointment;
    });

    await invalidateTenantCache(ctx.tenantId, 'dashboard:summary');
    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/status', requireRole(Role.OWNER, Role.STAFF), async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const id = String(req.params.id);
    const { status } = updateStatusSchema.parse(req.body);

    const existing = await prisma.appointment.findFirst({
      where: { id, tenantId: ctx.tenantId },
    });
    if (!existing) {
      throw new AppError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found');
    }

    const allowedNext = ALLOWED_APPOINTMENT_TRANSITIONS[existing.status];
    if (!allowedNext.includes(status)) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Cannot transition appointment from ${existing.status} to ${status}`,
      );
    }

    const updated = await prisma.appointment.update({
      where: { id: existing.id },
      data: { status },
      include: { patient: { select: { id: true, fullName: true, phone: true } } },
    });

    await prisma.auditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: `APPOINTMENT_${status}`,
        resourceType: 'Appointment',
        resourceId: updated.id,
        ipAddress: req.ip ?? null,
      },
    });

    await invalidateTenantCache(ctx.tenantId, 'dashboard:summary');
    res.status(200).json({ data: updated });
  } catch (err) {
    next(err);
  }
});

export { router as appointmentsRouter };
