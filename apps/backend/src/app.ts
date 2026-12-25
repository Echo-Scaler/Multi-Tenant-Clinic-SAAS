import cookieParser from 'cookie-parser';
import express from 'express';
import { pinoHttp } from 'pino-http';
import { prisma } from './config/prisma.js';
import { getRedisClient } from './config/redis.js';
import { createRateLimiter } from './middlewares/rateLimiter.js';
import {
  noStoreHipaaCache,
  permissionsPolicyHeader,
  securityHelmet,
  strictCors,
} from './middlewares/security.js';
import { appointmentsRouter } from './modules/appointments/appointments.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { billingRouter } from './modules/billing/billing.routes.js';
import { invoicesRouter } from './modules/invoices/invoices.routes.js';
import { patientsRouter } from './modules/patients/patients.routes.js';
import { remindersRouter } from './modules/reminders/reminders.routes.js';
import { tenantsRouter } from './modules/tenants/tenants.routes.js';
import { errorHandler } from './utils/errors.js';
import { logger } from './utils/logger.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(securityHelmet());
  app.use(permissionsPolicyHeader);
  app.use(strictCors());
  app.use(cookieParser());

  if (process.env.NODE_ENV !== 'test') {
    app.use(pinoHttp({ logger }));
  }

  app.get('/health', async (_req, res) => {
    let dbHealthy = false;
    let redisHealthy = false;

    try {
      await prisma.$queryRaw`SELECT 1`;
      dbHealthy = true;
    } catch {
      dbHealthy = false;
    }

    try {
      const redis = getRedisClient();
      if (redis.status === 'wait') {
        await redis.connect();
      }
      const pong = await redis.ping();
      redisHealthy = pong === 'PONG';
    } catch {
      redisHealthy = false;
    }

    const status = dbHealthy && redisHealthy ? 200 : 503;
    res.status(status).json({
      status: status === 200 ? 'ok' : 'degraded',
      service: 'clinic-backend',
      dependencies: { postgres: dbHealthy, redis: redisHealthy },
      timestamp: new Date().toISOString(),
    });
  });

  // Raw body MUST be parsed BEFORE express.json() for Stripe HMAC signature verification
  app.use('/api/v1/billing/webhook', express.raw({ type: 'application/json' }));
  app.use(express.json({ limit: '1mb' }));

  const apiRateLimit = createRateLimiter({
    keyPrefix: 'api',
    windowSeconds: 60,
    maxRequests: 180,
  });

  app.use('/api/v1', noStoreHipaaCache, apiRateLimit);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/tenants', tenantsRouter);
  app.use('/api/v1/patients', patientsRouter);
  app.use('/api/v1/appointments', appointmentsRouter);
  app.use('/api/v1/invoices', invoicesRouter);
  app.use('/api/v1/billing', billingRouter);
  app.use('/api/v1/audit-logs', auditRouter);
  app.use('/api/v1/reminders', remindersRouter);

  app.use(errorHandler);
  return app;
}
