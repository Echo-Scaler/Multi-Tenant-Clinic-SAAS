import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { closeRedisClient } from '../src/config/redis.js';

describe('API Endpoint & OWASP/HIPAA Security Matrix', () => {
  const app = createApp();
  let sunriseId = '';
  let sakuraId = '';

  beforeAll(async () => {
    const sunrise = await prisma.tenant.findUniqueOrThrow({ where: { slug: 'sunrise-dental' } });
    const sakura = await prisma.tenant.findUniqueOrThrow({ where: { slug: 'sakura-tokyo' } });
    sunriseId = sunrise.id;
    sakuraId = sakura.id;
  });

  afterAll(async () => {
    await closeRedisClient();
    await prisma.$disconnect();
  });

  it('rejects unauthenticated requests (401) and tampered cookies (401) across protected endpoints', async () => {
    const endpoints = [
      '/api/v1/patients',
      '/api/v1/appointments',
      '/api/v1/invoices',
      '/api/v1/audit-logs',
      '/api/v1/audit-logs/export.csv',
      '/api/v1/reminders',
      '/api/v1/tenants/members',
    ];

    for (const path of endpoints) {
      const noAuth = await request(app).get(path).set('x-tenant-id', sunriseId);
      expect(noAuth.status).toBe(401);

      const tampered = await request(app)
        .get(path)
        .set('x-tenant-id', sunriseId)
        .set('Cookie', ['access_token=tampered.jwt.token']);
      expect(tampered.status).toBe(401);
    }
  });

  it('enforces OWASP, HIPAA Cache-Control: no-store, Permissions-Policy, and strict CORS allowlist', async () => {
    const healthRes = await request(app).get('/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(healthRes.headers['permissions-policy']).toBe(
      'camera=(), microphone=(), geolocation=()',
    );

    const apiRes = await request(app)
      .get('/api/v1/patients')
      .set('x-tenant-id', sunriseId)
      .set('Origin', 'http://localhost:3000');
    expect(apiRes.headers['cache-control']).toContain('no-store');
    expect(apiRes.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(apiRes.headers['vary']).toContain('Origin');

    const hostileOriginRes = await request(app)
      .options('/api/v1/patients')
      .set('Origin', 'https://evil-attacker.example')
      .set('Access-Control-Request-Method', 'GET');
    expect(hostileOriginRes.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('returns 400 INVALID_JSON on malformed JSON bodies instead of 500 and 422 on invalid bounds', async () => {
    const agent = request.agent(app);
    const loginRes = await agent.post('/api/v1/auth/demo-login').send({ persona: 'sakura_owner' });
    expect(loginRes.status).toBe(200);

    const badJsonRes = await agent
      .post('/api/v1/patients')
      .set('x-tenant-id', sakuraId)
      .set('Content-Type', 'application/json')
      .send('{"fullName": "Broken JSON');
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.body.error.code).toBe('INVALID_JSON');

    const badBoundsRes = await agent
      .get('/api/v1/patients?page=0&limit=999999')
      .set('x-tenant-id', sakuraId);
    expect(badBoundsRes.status).toBe(422);
    expect(badBoundsRes.body.error.code).toBe('VALIDATION_ERROR');

    const notFoundRes = await agent
      .get('/api/v1/invoices/nonexistent_invoice_id_999')
      .set('x-tenant-id', sakuraId);
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.body.error.code).toBe('INVOICE_NOT_FOUND');
  });

  it('blocks STAFF from OWNER-only Audit CSV/Settings/Billing and neutralizes CSV formula injection', async () => {
    const staffAgent = request.agent(app);
    await staffAgent.post('/api/v1/auth/demo-login').send({ persona: 'sunrise_staff' });

    const auditDenied = await staffAgent
      .get('/api/v1/audit-logs/export.csv')
      .set('x-tenant-id', sunriseId);
    expect(auditDenied.status).toBe(403);

    const settingsDenied = await staffAgent
      .patch('/api/v1/tenants/settings')
      .set('x-tenant-id', sunriseId)
      .send({ currency: 'JPY' });
    expect(settingsDenied.status).toBe(403);

    const billingDenied = await staffAgent
      .post('/api/v1/billing/checkout-session')
      .set('x-tenant-id', sunriseId);
    expect(billingDenied.status).toBe(403);

    const ownerAgent = request.agent(app);
    await ownerAgent.post('/api/v1/auth/demo-login').send({ persona: 'sakura_owner' });

    const injectedPatient = await ownerAgent
      .post('/api/v1/patients')
      .set('x-tenant-id', sakuraId)
      .send({
        fullName: '=CMD("calc")',
        furigana: 'テスト タロウ',
        phone: '090-0000-1111',
      });
    expect(injectedPatient.status).toBe(201);

    const createdId = (injectedPatient.body.data as { id: string }).id;
    // Inject a formula-prefixed AuditLog entry to verify CSV neutralization
    const injectedLog = await prisma.auditLog.create({
      data: {
        tenantId: sakuraId,
        action: '=HYPERLINK("http://evil.example","Click")',
        resourceType: 'Patient',
        resourceId: createdId,
      },
    });

    const csvRes = await ownerAgent
      .get('/api/v1/audit-logs/export.csv')
      .set('x-tenant-id', sakuraId);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text.startsWith('\uFEFF')).toBe(true);
    expect(csvRes.text).toContain(`"'=HYPERLINK(`);

    // Clean up test fixtures
    await prisma.auditLog.deleteMany({
      where: { OR: [{ id: injectedLog.id }, { resourceId: createdId }] },
    });
    await prisma.patient.delete({ where: { id: createdId } });
  });
});
