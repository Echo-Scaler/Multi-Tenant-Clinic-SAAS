import { ReminderChannel, Role } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { requireAuth } from '../../middlewares/auth.js';
import { requireRole } from '../../middlewares/rbac.js';
import { requireTenantContext } from '../../middlewares/tenantIsolation.js';
import {
  enqueueUpcomingReminders,
  processPendingReminderBatch,
} from '../../workers/reminderWorker.js';

const router = Router();

router.use(requireAuth, requireTenantContext);

const dispatchSchema = z.object({
  channel: z.nativeEnum(ReminderChannel).default(ReminderChannel.LINE),
});

router.get('/', async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const jobs = await prisma.reminderJob.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { updatedAt: 'desc' },
      take: 30,
    });
    res.status(200).json({ data: jobs });
  } catch (err) {
    next(err);
  }
});

router.post('/dispatch', requireRole(Role.OWNER, Role.STAFF), async (req, res, next) => {
  try {
    const ctx = req.tenantContext!;
    const { channel } = dispatchSchema.parse(req.body ?? {});

    const enqueued = await enqueueUpcomingReminders({
      tenantId: ctx.tenantId,
      tenantName: ctx.tenantName,
      channel,
    });
    const sent = await processPendingReminderBatch(50);

    res.status(200).json({
      data: {
        channel,
        enqueued,
        sent,
      },
    });
  } catch (err) {
    next(err);
  }
});

export { router as remindersRouter };
