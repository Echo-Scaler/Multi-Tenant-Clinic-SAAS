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

const KATAKANA_REGEX = /^[ァ-ヶー\s\u3000]+$/;
const JP_POSTAL_REGEX = /^\d{3}-?\d{4}$/;
const INSURER_NO_REGEX = /^\d{8}$/;

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().max(100).optional(),
});

const patientInputSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  furigana: z
    .string()
    .trim()
    .max(120)
    .refine((v) => v === '' || KATAKANA_REGEX.test(v), {
      message: 'Furigana must contain full-width Katakana characters (全角カタカナ)',
    })
    .optional(),
  phone: z.string().trim().min(5).max(40),
  email: z.string().trim().email().max(254).optional().or(z.literal('')),
  insurerNumber: z
    .string()
    .trim()
    .refine((v) => v === '' || INSURER_NO_REGEX.test(v), {
      message: 'Japanese insurer number (保険者番号) must be 8 digits',
    })
    .optional(),
  copayRatePercent: z
    .number()
    .int()
    .refine((v) => [10, 20, 30, 100].includes(v), {
      message: 'Co-pay rate (負担割合) must be 10, 20, 30, or 100',
    })
    .default(30),
  postalCode: z
    .string()
    .trim()
    .refine((v) => v === '' || JP_POSTAL_REGEX.test(v), {
      message: 'Postal code must match NNN-NNNN format',
    })
    .optional(),
  address: z.string().trim().max(240).optional(),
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
              { furigana: { contains: q, mode: 'insensitive' as const } },
              { patientCode: { contains: q, mode: 'insensitive' as const } },
              { phone: { contains: q, mode: 'insensitive' as const } },
              { email: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [patients, total] = await Promise.all([
      prisma.patient.findMany({
        where: whereClause,
        orderBy: [{ furigana: 'asc' }, { createdAt: 'desc' }],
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

    const patient = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Tenant" WHERE id = ${ctx.tenantId} FOR UPDATE`;
      const existingCount = await tx.patient.count({ where: { tenantId: ctx.tenantId } });
      const patientCode = `P-${String(existingCount + 1).padStart(4, '0')}`;

      const created = await tx.patient.create({
        data: {
          tenantId: ctx.tenantId,
          patientCode,
          fullName: input.fullName,
          furigana: input.furigana || null,
          phone: input.phone,
          email: input.email ? input.email.toLowerCase() : null,
          insurerNumber: input.insurerNumber || null,
          copayRatePercent: input.copayRatePercent,
          postalCode: input.postalCode || null,
          address: input.address || null,
          notes: input.notes ?? null,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          action: 'PATIENT_CREATED',
          resourceType: 'Patient',
          resourceId: created.id,
          metadata: { patientCode },
          ipAddress: req.ip ?? null,
        },
      });

      return created;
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
        ...(input.furigana !== undefined ? { furigana: input.furigana || null } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.email !== undefined ? { email: input.email || null } : {}),
        ...(input.insurerNumber !== undefined
          ? { insurerNumber: input.insurerNumber || null }
          : {}),
        ...(input.copayRatePercent !== undefined
          ? { copayRatePercent: input.copayRatePercent }
          : {}),
        ...(input.postalCode !== undefined ? { postalCode: input.postalCode || null } : {}),
        ...(input.address !== undefined ? { address: input.address || null } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
    });

    res.status(200).json({ data: updated });
  } catch (err) {
    next(err);
  }
});

export { router as patientsRouter };
