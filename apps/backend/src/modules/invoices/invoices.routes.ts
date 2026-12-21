import { InvoiceStatus, Role } from '@prisma/client';
import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { getOrSetTenantCache, invalidateTenantCache } from '../../config/redis.js';
import { requireAuth } from '../../middlewares/auth.js';
import { requireRole } from '../../middlewares/rbac.js';
import { requireTenantContext } from '../../middlewares/tenantIsolation.js';
import { AppError } from '../../utils/errors.js';

const router = Router();

router.use(requireAuth, requireTenantContext);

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
    const { data, cacheHit } = await getOrSetTenantCache(
      ctx.tenantId,
      'invoices:list',
      30,
      async () => {
        const invoices = await prisma.invoice.findMany({
          where: { tenantId: ctx.tenantId },
          include: { patient: { select: { id: true, fullName: true } } },
          orderBy: { createdAt: 'desc' },
          take: 100,
        });

        const paidTotalCents = invoices
          .filter((i) => i.status === InvoiceStatus.PAID)
          .reduce((acc, i) => acc + i.totalCents, 0);

        const outstandingCents = invoices
          .filter((i) => i.status === InvoiceStatus.ISSUED || i.status === InvoiceStatus.DRAFT)
          .reduce((acc, i) => acc + i.totalCents, 0);

        return {
          invoices,
          summary: {
            paidTotalCents,
            outstandingCents,
          },
        };
      },
    );

    res.setHeader('X-Cache', cacheHit ? 'HIT' : 'MISS');
    res.status(200).json({ data: data.invoices, summary: data.summary });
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

    await invalidateTenantCache(ctx.tenantId, 'invoices:list', 'dashboard:summary');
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

    await invalidateTenantCache(ctx.tenantId, 'invoices:list', 'dashboard:summary');
    res.status(200).json({ data: updated });
  } catch (err) {
    next(err);
  }
});

export { router as invoicesRouter };
