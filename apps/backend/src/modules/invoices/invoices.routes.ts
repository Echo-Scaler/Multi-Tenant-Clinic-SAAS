import { CareType, InvoiceStatus, PaymentMethod, Role } from '@prisma/client';
import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import {
  bumpTenantCacheVersion,
  getOrSetTenantCache,
  getTenantCacheVersion,
  invalidateTenantCache,
} from '../../config/redis.js';
import { requireAuth } from '../../middlewares/auth.js';
import { requireRole } from '../../middlewares/rbac.js';
import { requireTenantContext } from '../../middlewares/tenantIsolation.js';
import { AppError } from '../../utils/errors.js';

const router = Router();

router.use(requireAuth, requireTenantContext);

const ALLOWED_TRANSITIONS: Record<InvoiceStatus, InvoiceStatus[]> = {
  [InvoiceStatus.DRAFT]: [InvoiceStatus.ISSUED, InvoiceStatus.VOID],
  [InvoiceStatus.ISSUED]: [InvoiceStatus.PAID, InvoiceStatus.VOID],
  [InvoiceStatus.PAID]: [],
  [InvoiceStatus.VOID]: [],
};

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().max(100).optional(),
});

const createInvoiceSchema = z
  .object({
    patientId: z.string().min(1),
    appointmentId: z.string().min(1).optional(),
    careType: z.nativeEnum(CareType).default(CareType.SELF_PAY),
    grossAmount: z.number().int().positive().max(100_000_000).optional(),
    copayRatePercent: z
      .number()
      .int()
      .refine((v) => [10, 20, 30, 100].includes(v))
      .optional(),
    taxRatePercent: z
      .number()
      .int()
      .refine((v) => [0, 8, 10].includes(v))
      .optional(),
    amountCents: z.number().int().positive().max(100_000_000).optional(),
    taxCents: z.number().int().min(0).max(50_000_000).optional(),
    paymentMethod: z.nativeEnum(PaymentMethod).optional(),
  })
  .refine((data) => data.grossAmount !== undefined || data.amountCents !== undefined, {
    message: 'Either grossAmount or amountCents must be provided',
  });

const updateInvoiceStatusSchema = z.object({
  status: z.nativeEnum(InvoiceStatus),
  paymentMethod: z.nativeEnum(PaymentMethod).optional(),
});

export function calculateClinicBilling(params: {
  careType: CareType;
  grossAmount?: number;
  copayRatePercent?: number;
  taxRatePercent?: number;
  amountCents?: number;
  taxCents?: number;
  patientDefaultCopay: number;
}) {
  if (params.grossAmount !== undefined) {
    if (params.careType === CareType.INSURANCE) {
      // Japanese Health Insurance (保険診療): Tax-exempt (非課税 0%), patient pays 10% / 20% / 30% co-pay
      const copay = params.copayRatePercent ?? params.patientDefaultCopay ?? 30;
      const subtotal = Math.round((params.grossAmount * copay) / 100);
      return {
        careType: CareType.INSURANCE,
        grossAmount: params.grossAmount,
        copayRatePercent: copay,
        taxRatePercent: 0,
        amountCents: subtotal,
        taxCents: 0,
        totalCents: subtotal,
      };
    }

    // Self-Pay (自由診療): 100% patient burden + Japanese Consumption Tax (floor 切り捨て rounding)
    const taxRate = params.taxRatePercent ?? 10;
    const subtotal = params.grossAmount;
    const tax = Math.floor((subtotal * taxRate) / 100);
    return {
      careType: CareType.SELF_PAY,
      grossAmount: params.grossAmount,
      copayRatePercent: 100,
      taxRatePercent: taxRate,
      amountCents: subtotal,
      taxCents: tax,
      totalCents: subtotal + tax,
    };
  }

  const subtotal = params.amountCents!;
  const tax = params.taxCents ?? 0;
  const inferredRate = subtotal > 0 && tax > 0 ? Math.round((tax / subtotal) * 100) : 0;
  return {
    careType: params.careType,
    grossAmount: subtotal,
    copayRatePercent: 100,
    taxRatePercent: [0, 8, 10].includes(inferredRate) ? inferredRate : 10,
    amountCents: subtotal,
    taxCents: tax,
    totalCents: subtotal + tax,
  };
}

router.get('/', async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const { page, limit, q } = listQuerySchema.parse(req.query);
    const skip = (page - 1) * limit;
    const cacheVer = await getTenantCacheVersion(ctx.tenantId, 'invoices');
    const cacheResource = `invoices:list:v${cacheVer}:p${page}:l${limit}:q${q ?? ''}`;

    const { data, cacheHit } = await getOrSetTenantCache(
      ctx.tenantId,
      cacheResource,
      30,
      async () => {
        const whereClause = {
          tenantId: ctx.tenantId,
          ...(q
            ? {
                OR: [
                  { invoiceNumber: { contains: q, mode: 'insensitive' as const } },
                  { patient: { fullName: { contains: q, mode: 'insensitive' as const } } },
                  { patient: { furigana: { contains: q, mode: 'insensitive' as const } } },
                  { patient: { patientCode: { contains: q, mode: 'insensitive' as const } } },
                ],
              }
            : {}),
        };

        const [invoices, totalFiltered, groupedTotals] = await Promise.all([
          prisma.invoice.findMany({
            where: whereClause,
            include: {
              patient: {
                select: { id: true, patientCode: true, fullName: true, furigana: true },
              },
            },
            orderBy: { createdAt: 'desc' },
            skip,
            take: limit,
          }),
          prisma.invoice.count({ where: whereClause }),
          prisma.invoice.groupBy({
            by: ['status'],
            where: { tenantId: ctx.tenantId },
            _sum: { totalCents: true },
          }),
        ]);

        let paidTotalCents = 0;
        let outstandingCents = 0;
        for (const row of groupedTotals) {
          const sum = row._sum.totalCents ?? 0;
          if (row.status === InvoiceStatus.PAID) {
            paidTotalCents += sum;
          } else if (row.status === InvoiceStatus.ISSUED || row.status === InvoiceStatus.DRAFT) {
            outstandingCents += sum;
          }
        }

        return {
          invoices,
          pagination: {
            page,
            limit,
            total: totalFiltered,
            totalPages: Math.max(1, Math.ceil(totalFiltered / limit)),
          },
          summary: {
            paidTotalCents,
            outstandingCents,
            currency: ctx.currency,
          },
        };
      },
    );

    res.setHeader('X-Cache', cacheHit ? 'HIT' : 'MISS');
    res.status(200).json({
      data: data.invoices,
      pagination: data.pagination,
      summary: data.summary,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const id = String(req.params.id);
    const invoice = await prisma.invoice.findFirst({
      where: { id, tenantId: ctx.tenantId },
      include: {
        patient: {
          select: {
            id: true,
            patientCode: true,
            fullName: true,
            furigana: true,
            insurerNumber: true,
            copayRatePercent: true,
          },
        },
        tenant: {
          select: {
            id: true,
            name: true,
            currency: true,
            qualifiedInvoiceNumber: true,
            timezone: true,
          },
        },
        appointment: {
          select: {
            id: true,
            providerName: true,
            roomName: true,
            reason: true,
            scheduledAt: true,
          },
        },
      },
    });

    if (!invoice) {
      throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
    }

    res.status(200).json({ data: invoice });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRole(Role.OWNER, Role.STAFF), async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const input = createInvoiceSchema.parse(req.body);

    const patient = await prisma.patient.findFirst({
      where: { id: input.patientId, tenantId: ctx.tenantId },
    });
    if (!patient) {
      throw new AppError(404, 'PATIENT_NOT_FOUND', 'Patient not found in this clinic');
    }

    if (input.appointmentId) {
      const appt = await prisma.appointment.findFirst({
        where: { id: input.appointmentId, tenantId: ctx.tenantId },
      });
      if (!appt) {
        throw new AppError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found in this clinic');
      }
    }

    const calc = calculateClinicBilling({
      careType: input.careType,
      grossAmount: input.grossAmount,
      copayRatePercent: input.copayRatePercent,
      taxRatePercent: input.taxRatePercent,
      amountCents: input.amountCents,
      taxCents: input.taxCents,
      patientDefaultCopay: patient.copayRatePercent,
    });

    const invoiceNumber = `INV-${ctx.tenantSlug.slice(0, 2).toUpperCase()}-${crypto.randomInt(10000, 99999)}`;

    const invoice = await prisma.invoice.create({
      data: {
        tenantId: ctx.tenantId,
        patientId: patient.id,
        appointmentId: input.appointmentId ?? null,
        invoiceNumber,
        careType: calc.careType,
        grossAmount: calc.grossAmount,
        copayRatePercent: calc.copayRatePercent,
        taxRatePercent: calc.taxRatePercent,
        amountCents: calc.amountCents,
        taxCents: calc.taxCents,
        totalCents: calc.totalCents,
        currency: ctx.currency,
        paymentMethod: input.paymentMethod ?? null,
        status: InvoiceStatus.ISSUED,
        issuedAt: new Date(),
      },
      include: {
        patient: { select: { id: true, patientCode: true, fullName: true, furigana: true } },
      },
    });

    await prisma.auditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: 'INVOICE_CREATED',
        resourceType: 'Invoice',
        resourceId: invoice.id,
        metadata: {
          careType: calc.careType,
          totalCents: calc.totalCents,
          currency: ctx.currency,
        },
        ipAddress: req.ip ?? null,
      },
    });

    await bumpTenantCacheVersion(ctx.tenantId, 'invoices');
    await invalidateTenantCache(ctx.tenantId, 'dashboard:summary');
    res.status(201).json({ data: invoice });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/status', requireRole(Role.OWNER, Role.STAFF), async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const id = String(req.params.id);
    const { status, paymentMethod } = updateInvoiceStatusSchema.parse(req.body);

    const existing = await prisma.invoice.findFirst({
      where: { id, tenantId: ctx.tenantId },
    });
    if (!existing) {
      throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
    }

    const allowedNext = ALLOWED_TRANSITIONS[existing.status];
    if (!allowedNext.includes(status)) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Cannot transition invoice from ${existing.status} to ${status}`,
      );
    }

    const resolvedMethod =
      status === InvoiceStatus.PAID
        ? (paymentMethod ?? existing.paymentMethod ?? PaymentMethod.CASH)
        : existing.paymentMethod;

    const updated = await prisma.invoice.update({
      where: { id: existing.id },
      data: {
        status,
        paymentMethod: resolvedMethod,
        issuedAt:
          status === InvoiceStatus.ISSUED && !existing.issuedAt ? new Date() : existing.issuedAt,
        paidAt: status === InvoiceStatus.PAID ? new Date() : existing.paidAt,
      },
      include: {
        patient: { select: { id: true, patientCode: true, fullName: true, furigana: true } },
      },
    });

    await prisma.auditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: `INVOICE_${status}`,
        resourceType: 'Invoice',
        resourceId: updated.id,
        metadata: { paymentMethod: resolvedMethod },
        ipAddress: req.ip ?? null,
      },
    });

    await bumpTenantCacheVersion(ctx.tenantId, 'invoices');
    await invalidateTenantCache(ctx.tenantId, 'dashboard:summary');
    res.status(200).json({ data: updated });
  } catch (err) {
    next(err);
  }
});

export { router as invoicesRouter };
