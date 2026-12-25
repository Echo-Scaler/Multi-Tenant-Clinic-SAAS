import { AppointmentStatus, ReminderChannel, ReminderStatus } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { getRedisClient } from '../config/redis.js';
import { logger } from '../utils/logger.js';

const REMINDER_QUEUE_KEY = 'queue:clinic:reminders';
let workerTimer: NodeJS.Timeout | null = null;

function formatJstLabel(date: Date): string {
  return date.toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export async function enqueueUpcomingReminders(params: {
  tenantId: string;
  tenantName: string;
  channel: ReminderChannel;
}): Promise<number> {
  const now = new Date();
  const horizon = new Date(now.getTime() + 72 * 3600_000);

  const upcoming = await prisma.appointment.findMany({
    where: {
      tenantId: params.tenantId,
      status: AppointmentStatus.SCHEDULED,
      scheduledAt: { gte: now, lte: horizon },
    },
    include: {
      patient: { select: { fullName: true } },
      reminderJob: true,
    },
    take: 50,
  });

  const redis = getRedisClient();
  let enqueued = 0;

  for (const appt of upcoming) {
    if (appt.reminderJob?.status === ReminderStatus.SENT) {
      continue;
    }

    const jstTime = formatJstLabel(appt.scheduledAt);
    const messagePreview = `【${params.tenantName}】ご予約リマインド (${params.channel}): ${appt.patient.fullName}様 ${jstTime} (${appt.providerName} / ${appt.roomName})`;

    const job = await prisma.reminderJob.upsert({
      where: { appointmentId: appt.id },
      update: {
        channel: params.channel,
        status: ReminderStatus.PENDING,
        messagePreview,
      },
      create: {
        tenantId: params.tenantId,
        appointmentId: appt.id,
        channel: params.channel,
        status: ReminderStatus.PENDING,
        messagePreview,
        scheduledFor: appt.scheduledAt,
      },
    });

    try {
      if (redis.status === 'wait') {
        await redis.connect();
      }
      await redis.lpush(REMINDER_QUEUE_KEY, job.id);
    } catch {
      // DB PENDING outbox scan below handles delivery even if Redis queue push fails
    }
    enqueued += 1;
  }

  return enqueued;
}

export async function processPendingReminderBatch(maxBatch = 25): Promise<number> {
  const redis = getRedisClient();
  const jobIds = new Set<string>();

  try {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    for (let i = 0; i < maxBatch; i += 1) {
      const popped = await redis.rpop(REMINDER_QUEUE_KEY);
      if (!popped) break;
      jobIds.add(popped);
    }
  } catch {
    // Fallback to DB PENDING scan
  }

  const pendingJobs = await prisma.reminderJob.findMany({
    where:
      jobIds.size > 0
        ? { id: { in: Array.from(jobIds) }, status: ReminderStatus.PENDING }
        : { status: ReminderStatus.PENDING, attempts: { lt: 3 } },
    take: maxBatch,
  });

  let sentCount = 0;
  for (const job of pendingJobs) {
    try {
      await prisma.$transaction([
        prisma.reminderJob.update({
          where: { id: job.id },
          data: {
            status: ReminderStatus.SENT,
            sentAt: new Date(),
            attempts: { increment: 1 },
            lastError: null,
          },
        }),
        prisma.auditLog.create({
          data: {
            tenantId: job.tenantId,
            action: `REMINDER_${job.channel}_SENT`,
            resourceType: 'ReminderJob',
            resourceId: job.id,
            metadata: { appointmentId: job.appointmentId, channel: job.channel },
          },
        }),
      ]);
      sentCount += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown worker error';
      logger.error({ jobId: job.id, err: msg }, 'Reminder delivery failed');
      await prisma.reminderJob.update({
        where: { id: job.id },
        data: {
          status: job.attempts + 1 >= 3 ? ReminderStatus.FAILED : ReminderStatus.PENDING,
          attempts: { increment: 1 },
          lastError: msg,
        },
      });
    }
  }

  return sentCount;
}

export function startReminderWorker(): void {
  if (workerTimer || process.env.NODE_ENV === 'test') return;
  workerTimer = setInterval(() => {
    void processPendingReminderBatch(10);
  }, 15_000);
}

export function stopReminderWorker(): void {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
