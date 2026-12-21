import { Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { requireAuth } from '../../middlewares/auth.js';
import { requireRole } from '../../middlewares/rbac.js';
import { requireTenantContext } from '../../middlewares/tenantIsolation.js';
import { AppError } from '../../utils/errors.js';

const router = Router();

router.use(requireAuth, requireTenantContext);

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().max(100).optional(),
});

const patientInputSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(5).max(40),
  email: z.string().trim().email().max(254).optional().or(z.literal('')),
  notes: z.string().trim().max(500).optional(),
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
              { fullName: { contains: q, mode: 'insensitive' as const } },
              { phone: { contains: q, mode: 'insensitive' as const } },
              { email: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [patients, total] = await Promise.all([
      prisma.patient.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.patient.count({ where: whereClause }),
    ]);

    res.status(200).json({
      data: patients,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRole(Role.OWNER, Role.STAFF), async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const input = patientInputSchema.parse(req.body);

    const patient = await prisma.patient.create({
      data: {
        tenantId: ctx.tenantId,
        fullName: input.fullName,
        phone: input.phone,
        email: input.email ? input.email.toLowerCase() : null,
        notes: input.notes ?? null,
      },
    });

    await prisma.auditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: 'PATIENT_CREATED',
        resourceType: 'Patient',
        resourceId: patient.id,
        ipAddress: req.ip ?? null,
      },
    });

    res.status(201).json({ data: patient });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', requireRole(Role.OWNER, Role.STAFF), async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const id = String(req.params.id);
    const input = patientInputSchema.partial().parse(req.body);

    const existing = await prisma.patient.findFirst({
      where: { id, tenantId: ctx.tenantId },
    });
    if (!existing) {
      throw new AppError(404, 'PATIENT_NOT_FOUND', 'Patient not found in this clinic');
    }

    const updated = await prisma.patient.update({
      where: { id: existing.id },
      data: {
        ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.email !== undefined ? { email: input.email || null } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
    });

    res.status(200).json({ data: updated });
  } catch (err) {
    next(err);
  }
});

export { router as patientsRouter };
