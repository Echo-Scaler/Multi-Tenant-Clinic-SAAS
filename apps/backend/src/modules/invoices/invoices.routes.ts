import { InvoiceStatus, Role } from '@prisma/client';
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

const createInvoiceSchema = z.object({
  patientId: z.string().min(1),
  appointmentId: z.string().min(1).optional(),
  amountCents: z.number().int().positive().max(100_000_000),
  taxCents: z.number().int().min(0).max(50_000_000).default(0),
});

const updateInvoiceStatusSchema = z.object({
  status: z.nativeEnum(InvoiceStatus),
});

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
                ],
              }
            : {}),
        };

        const [invoices, totalFiltered, groupedTotals] = await Promise.all([
          prisma.invoice.findMany({
            where: whereClause,
            include: { patient: { select: { id: true, fullName: true } } },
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

    const totalCents = input.amountCents + input.taxCents;
    const invoiceNumber = `INV-${ctx.tenantSlug.slice(0, 2).toUpperCase()}-${crypto.randomInt(10000, 99999)}`;

    const invoice = await prisma.invoice.create({
      data: {
        tenantId: ctx.tenantId,
        patientId: patient.id,
        appointmentId: input.appointmentId ?? null,
        invoiceNumber,
        amountCents: input.amountCents,
        taxCents: input.taxCents,
        totalCents,
        status: InvoiceStatus.ISSUED,
        issuedAt: new Date(),
      },
      include: { patient: { select: { id: true, fullName: true } } },
    });

    await prisma.auditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: 'INVOICE_CREATED',
        resourceType: 'Invoice',
        resourceId: invoice.id,
        metadata: { totalCents },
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
    const { status } = updateInvoiceStatusSchema.parse(req.body);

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

    const updated = await prisma.invoice.update({
      where: { id: existing.id },
      data: {
        status,
        issuedAt:
          status === InvoiceStatus.ISSUED && !existing.issuedAt ? new Date() : existing.issuedAt,
        paidAt: status === InvoiceStatus.PAID ? new Date() : existing.paidAt,
      },
      include: { patient: { select: { id: true, fullName: true } } },
    });

    await bumpTenantCacheVersion(ctx.tenantId, 'invoices');
    await invalidateTenantCache(ctx.tenantId, 'dashboard:summary');
    res.status(200).json({ data: updated });
  } catch (err) {
    next(err);
  }
});

export { router as invoicesRouter };
