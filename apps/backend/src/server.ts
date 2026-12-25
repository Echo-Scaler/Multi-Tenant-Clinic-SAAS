import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { prisma } from './config/prisma.js';
import { closeRedisClient } from './config/redis.js';
import { logger } from './utils/logger.js';
import { startReminderWorker, stopReminderWorker } from './workers/reminderWorker.js';

const env = loadEnv();
const app = createApp();
startReminderWorker();

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Clinic SaaS backend listening');
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Graceful shutdown initiated');
  stopReminderWorker();
  server.close(async () => {
    await closeRedisClient();
    await prisma.$disconnect();
    logger.info('Backend connections closed cleanly');
    process.exit(0);
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

export { app };
