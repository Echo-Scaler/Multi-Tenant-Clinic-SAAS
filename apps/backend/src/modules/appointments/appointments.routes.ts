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
    AppointmentStatus.IN_CONSULTATION,
    AppointmentStatus.COMPLETED,
    AppointmentStatus.CANCELLED,
    AppointmentStatus.NO_SHOW,
  ],
  [AppointmentStatus.CHECKED_IN]: [
    AppointmentStatus.IN_CONSULTATION,
    AppointmentStatus.AWAITING_PAYMENT,
    AppointmentStatus.COMPLETED,
    AppointmentStatus.CANCELLED,
  ],
  [AppointmentStatus.IN_CONSULTATION]: [
    AppointmentStatus.AWAITING_PAYMENT,
    AppointmentStatus.COMPLETED,
  ],
  [AppointmentStatus.AWAITING_PAYMENT]: [AppointmentStatus.COMPLETED],
  [AppointmentStatus.COMPLETED]: [],
  [AppointmentStatus.CANCELLED]: [],
  [AppointmentStatus.NO_SHOW]: [],
};

const ACTIVE_SLOT_STATUSES: AppointmentStatus[] = [
  AppointmentStatus.SCHEDULED,
  AppointmentStatus.CHECKED_IN,
  AppointmentStatus.IN_CONSULTATION,
];

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

const createAppointmentSchema = z.object({
  patientId: z.string().min(1),
  providerName: z.string().trim().min(2).max(120),
  roomName: z.string().trim().min(1).max(60).default('診察室1'),
  reason: z.string().trim().min(2).max(240),
  scheduledAt: z.string().datetime(),
  durationMinutes: z
    .number()
    .int()
    .refine((v) => [15, 30, 45, 60].includes(v), {
      message: 'Duration must be 15, 30, 45, or 60 minutes',
    })
    .default(30),
});

const updateStatusSchema = z.object({
  status: z.nativeEnum(AppointmentStatus),
});

router.get('/', async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const { page, limit, q, date } = listQuerySchema.parse(req.query);
    const skip = (page - 1) * limit;

    let dateFilter: { gte: Date; lt: Date } | undefined;
    if (date) {
      // Interpret YYYY-MM-DD in JST (+09:00) for clinic daily calendar grid
      const startJst = new Date(`${date}T00:00:00+09:00`);
      const endJst = new Date(startJst.getTime() + 24 * 3600_000);
      dateFilter = { gte: startJst, lt: endJst };
    }

    const whereClause = {
      tenantId: ctx.tenantId,
      ...(dateFilter ? { scheduledAt: dateFilter } : {}),
      ...(q
        ? {
            OR: [
              { reason: { contains: q, mode: 'insensitive' as const } },
              { providerName: { contains: q, mode: 'insensitive' as const } },
              { roomName: { contains: q, mode: 'insensitive' as const } },
              { patient: { fullName: { contains: q, mode: 'insensitive' as const } } },
              { patient: { furigana: { contains: q, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };

    const [appointments, totalFiltered, totalUsed, patients] = await Promise.all([
      prisma.appointment.findMany({
        where: whereClause,
        include: {
          patient: {
            select: {
              id: true,
              patientCode: true,
              fullName: true,
              furigana: true,
              phone: true,
              copayRatePercent: true,
            },
          },
        },
        orderBy: { scheduledAt: date ? 'asc' : 'desc' },
        skip,
        take: limit,
      }),
      prisma.appointment.count({ where: whereClause }),
      prisma.appointment.count({
        where: { tenantId: ctx.tenantId, status: { not: AppointmentStatus.CANCELLED } },
      }),
      prisma.patient.findMany({
        where: { tenantId: ctx.tenantId },
        select: {
          id: true,
          patientCode: true,
          fullName: true,
          furigana: true,
          phone: true,
          copayRatePercent: true,
        },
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
    const newStart = new Date(input.scheduledAt);
    const newEnd = new Date(newStart.getTime() + input.durationMinutes * 60_000);

    const created = await prisma.$transaction(async (tx) => {
      // Pessimistic tenant lock prevents both FREE quota races and concurrent double-booking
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

      // Check overlapping active slot for same provider within +/- 2 hours window
      const windowStart = new Date(newStart.getTime() - 2 * 3600_000);
      const windowEnd = new Date(newEnd.getTime() + 2 * 3600_000);
      const nearbyActive = await tx.appointment.findMany({
        where: {
          tenantId: ctx.tenantId,
          providerName: input.providerName,
          status: { in: ACTIVE_SLOT_STATUSES },
          scheduledAt: { gte: windowStart, lte: windowEnd },
        },
        select: { id: true, scheduledAt: true, durationMinutes: true, providerName: true },
      });

      const conflict = nearbyActive.find((existing) => {
        const existingStart = existing.scheduledAt.getTime();
        const existingEnd = existingStart + existing.durationMinutes * 60_000;
        return existingStart < newEnd.getTime() && existingEnd > newStart.getTime();
      });

      if (conflict) {
        throw new AppError(
          409,
          'TIME_SLOT_CONFLICT',
          `${input.providerName} already has an active appointment during this time slot.`,
          { conflictingAppointmentId: conflict.id },
        );
      }

      const appointment = await tx.appointment.create({
        data: {
          tenantId: ctx.tenantId,
          patientId: patient.id,
          providerName: input.providerName,
          roomName: input.roomName,
          reason: input.reason,
          scheduledAt: newStart,
          durationMinutes: input.durationMinutes,
        },
        include: {
          patient: {
            select: {
              id: true,
              patientCode: true,
              fullName: true,
              furigana: true,
              phone: true,
              copayRatePercent: true,
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          action: 'APPOINTMENT_CREATED',
          resourceType: 'Appointment',
          resourceId: appointment.id,
          metadata: { providerName: input.providerName, roomName: input.roomName },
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
      include: {
        patient: {
          select: {
            id: true,
            patientCode: true,
            fullName: true,
            furigana: true,
            phone: true,
            copayRatePercent: true,
          },
        },
      },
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
