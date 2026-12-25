import { Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { requireAuth } from '../../middlewares/auth.js';
import { requireRole } from '../../middlewares/rbac.js';
import { requireTenantContext } from '../../middlewares/tenantIsolation.js';

const router = Router();

router.use(requireAuth, requireTenantContext, requireRole(Role.OWNER));

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  action: z.string().trim().max(80).optional(),
});

function escapeCsvCell(raw: string): string {
  // Neutralize CSV formula injection (=, +, -, @, tab, CR) per OWASP CSV export security guidelines
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

router.get('/', async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const { page, limit, action } = querySchema.parse(req.query);
    const skip = (page - 1) * limit;

    const whereClause = {
      tenantId: ctx.tenantId,
      ...(action ? { action: { contains: action, mode: 'insensitive' as const } } : {}),
    };

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where: whereClause,
        include: {
          user: { select: { id: true, email: true, fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.auditLog.count({ where: whereClause }),
    ]);

    res.status(200).json({
      data: logs,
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

router.get('/export.csv', async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const logs = await prisma.auditLog.findMany({
      where: { tenantId: ctx.tenantId },
      include: { user: { select: { email: true, fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });

    const header = [
      'Timestamp_UTC',
      'Action',
      'ResourceType',
      'ResourceId',
      'ActorEmail',
      'ActorName',
      'IPAddress',
      'Metadata',
    ].join(',');

    const rows = logs.map((l) =>
      [
        escapeCsvCell(l.createdAt.toISOString()),
        escapeCsvCell(l.action),
        escapeCsvCell(l.resourceType),
        escapeCsvCell(l.resourceId),
        escapeCsvCell(l.user?.email ?? 'system'),
        escapeCsvCell(l.user?.fullName ?? 'System / Webhook'),
        escapeCsvCell(l.ipAddress ?? ''),
        escapeCsvCell(l.metadata ? JSON.stringify(l.metadata) : ''),
      ].join(','),
    );

    // Prepend UTF-8 BOM (\uFEFF) so Microsoft Excel in Japan displays Kanji/Kana without mojibake
    const csvContent = `\uFEFF${header}\n${rows.join('\n')}\n`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="audit-logs-${ctx.tenantSlug}.csv"`);
    res.status(200).send(csvContent);
  } catch (err) {
    next(err);
  }
});

export { router as auditRouter };
