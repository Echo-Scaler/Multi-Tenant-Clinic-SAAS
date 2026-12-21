import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/config/prisma.js';
import {
  closeRedisClient,
  getOrSetTenantCache,
  invalidateTenantCache,
  tenantCacheKey,
} from '../src/config/redis.js';
import { requireTenantContext } from '../src/middlewares/tenantIsolation.js';
import { errorHandler } from '../src/utils/errors.js';

describe('Multi-Tenant Isolation & Redis Cache QA', () => {
  const testApp = express();
  testApp.use(express.json());
  // Inject authenticated user from header only inside isolated unit/integration test harness
  testApp.use((req, _res, next) => {
    const userId = req.header('x-test-user-id');
    if (userId) {
      req.authUser = { userId, email: 'test@demo', fullName: 'Test User' };
    }
    next();
  });
  testApp.get('/api/v1/patients', requireTenantContext, async (req, res, next) => {
    try {
      const patients = await prisma.patient.findMany({
        where: { tenantId: req.tenantContext!.tenantId },
        select: { id: true, fullName: true, tenantId: true },
      });
      res.json({ data: patients });
    } catch (err) {
      next(err);
    }
  });
  testApp.use(errorHandler);

  let sunriseId = '';
  let metroId = '';
  let sunriseStaffUserId = '';
  let metroOwnerUserId = '';

  beforeAll(async () => {
    const sunrise = await prisma.tenant.findUniqueOrThrow({ where: { slug: 'sunrise-dental' } });
    const metro = await prisma.tenant.findUniqueOrThrow({ where: { slug: 'metro-heart' } });
    const staff = await prisma.user.findUniqueOrThrow({
      where: { email: 'staff@sunrisedental.demo' },
    });
    const metroOwner = await prisma.user.findUniqueOrThrow({
      where: { email: 'owner@metroheart.demo' },
    });

    sunriseId = sunrise.id;
    metroId = metro.id;
    sunriseStaffUserId = staff.id;
    metroOwnerUserId = metroOwner.id;
  });

  afterAll(async () => {
    await closeRedisClient();
    await prisma.$disconnect();
  });

  it('blocks Clinic A staff from reading Clinic B patients (403 IDOR defense)', async () => {
    const res = await request(testApp)
      .get('/api/v1/patients')
      .set('x-test-user-id', sunriseStaffUserId)
      .set('x-tenant-id', metroId);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('TENANT_ACCESS_DENIED');
  });

  it('rejects requests missing X-Tenant-Id header with 400', async () => {
    const res = await request(testApp)
      .get('/api/v1/patients')
      .set('x-test-user-id', sunriseStaffUserId);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('TENANT_HEADER_REQUIRED');
  });

  it('returns only Clinic A patients for Clinic A staff and never Clinic B records', async () => {
    const res = await request(testApp)
      .get('/api/v1/patients')
      .set('x-test-user-id', sunriseStaffUserId)
      .set('x-tenant-id', sunriseId);

    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    for (const patient of res.body.data as Array<{ tenantId: string; fullName: string }>) {
      expect(patient.tenantId).toBe(sunriseId);
      expect(patient.fullName).not.toBe('U Ba Maung');
    }
  });

  it('isolates Redis cache entries by tenant namespace and invalidates selectively', async () => {
    expect(tenantCacheKey(sunriseId, 'summary')).not.toBe(tenantCacheKey(metroId, 'summary'));

    const firstA = await getOrSetTenantCache(sunriseId, 'summary', 60, async () => ({
      clinic: 'sunrise',
      count: 24,
    }));
    const firstB = await getOrSetTenantCache(metroId, 'summary', 60, async () => ({
      clinic: 'metro',
      count: 1,
    }));

    expect(firstA.cacheHit).toBe(false);
    expect(firstB.cacheHit).toBe(false);

    const secondA = await getOrSetTenantCache(sunriseId, 'summary', 60, async () => ({
      clinic: 'sunrise',
      count: 999,
    }));
    expect(secondA.cacheHit).toBe(true);
    expect(secondA.data.count).toBe(24);

    await invalidateTenantCache(sunriseId, 'summary');

    const afterInvalidateA = await getOrSetTenantCache(sunriseId, 'summary', 60, async () => ({
      clinic: 'sunrise',
      count: 25,
    }));
    const stillCachedB = await getOrSetTenantCache(metroId, 'summary', 60, async () => ({
      clinic: 'metro',
      count: 999,
    }));

    expect(afterInvalidateA.cacheHit).toBe(false);
    expect(afterInvalidateA.data.count).toBe(25);
    expect(stillCachedB.cacheHit).toBe(true);
    expect(stillCachedB.data.count).toBe(1);
    expect(metroOwnerUserId).toBeTruthy();
  });
});
