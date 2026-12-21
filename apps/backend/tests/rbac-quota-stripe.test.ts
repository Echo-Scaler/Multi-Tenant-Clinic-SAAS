import { PlanTier } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { closeRedisClient } from '../src/config/redis.js';
import { getStripeClient, getStripeWebhookSecret } from '../src/config/stripe.js';

describe('RBAC, Quota Enforcement & Idempotent Stripe Webhooks QA', () => {
  const app = createApp();
  let sunriseId = '';
  let sunrisePatientId = '';

  beforeAll(async () => {
    const sunrise = await prisma.tenant.findUniqueOrThrow({ where: { slug: 'sunrise-dental' } });
    sunriseId = sunrise.id;
    const patient = await prisma.patient.findFirstOrThrow({ where: { tenantId: sunriseId } });
    sunrisePatientId = patient.id;
  });

  afterAll(async () => {
    // Restore Sunrise Dental back to FREE with 24 appointments so repeated test runs stay deterministic
    const allAppts = await prisma.appointment.findMany({
      where: { tenantId: sunriseId },
      orderBy: { createdAt: 'asc' },
    });
    if (allAppts.length > 24) {
      const extraIds = allAppts.slice(24).map((a) => a.id);
      await prisma.appointment.deleteMany({ where: { id: { in: extraIds } } });
    }
    await prisma.tenant.update({
      where: { id: sunriseId },
      data: { plan: PlanTier.FREE, appointmentQuota: 25 },
    });
    await prisma.stripeWebhookEvent.deleteMany({
      where: { stripeEventId: { startsWith: 'evt_test_qa_' } },
    });
    await closeRedisClient();
    await prisma.$disconnect();
  });

  it('issues HttpOnly JWT cookies on demo-login and blocks VIEWER from mutations', async () => {
    const viewerAgent = request.agent(app);
    const loginRes = await viewerAgent
      .post('/api/v1/auth/demo-login')
      .send({ persona: 'sunrise_viewer' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.headers['set-cookie']?.some((c: string) => c.includes('HttpOnly'))).toBe(true);
    expect(loginRes.headers['cache-control']).toContain('no-store');

    const createApptRes = await viewerAgent
      .post('/api/v1/appointments')
      .set('X-Tenant-Id', sunriseId)
      .send({
        patientId: sunrisePatientId,
        providerName: 'Dr. Aye Chan',
        reason: 'Unauthorized Booking',
        scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
      });

    expect(createApptRes.status).toBe(403);
    expect(createApptRes.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('blocks STAFF from Stripe checkout upgrade (OWNER only) and rejects invalid Zod input', async () => {
    const staffAgent = request.agent(app);
    await staffAgent.post('/api/v1/auth/demo-login').send({ persona: 'sunrise_staff' });

    const checkoutRes = await staffAgent
      .post('/api/v1/billing/checkout-session')
      .set('X-Tenant-Id', sunriseId);

    expect(checkoutRes.status).toBe(403);
    expect(checkoutRes.body.error.code).toBe('FORBIDDEN_ROLE');

    const badInvoiceRes = await staffAgent
      .post('/api/v1/invoices')
      .set('X-Tenant-Id', sunriseId)
      .send({
        patientId: sunrisePatientId,
        amountCents: -500,
      });

    expect(badInvoiceRes.status).toBe(422);
    expect(badInvoiceRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('enforces 25-appointment FREE quota (402) and unlocks unlimited bookings after idempotent Stripe webhook', async () => {
    const ownerAgent = request.agent(app);
    await ownerAgent.post('/api/v1/auth/demo-login').send({ persona: 'sunrise_owner' });

    // 25th appointment succeeds
    const appt25 = await ownerAgent
      .post('/api/v1/appointments')
      .set('X-Tenant-Id', sunriseId)
      .send({
        patientId: sunrisePatientId,
        providerName: 'Dr. Aye Chan',
        reason: '25th Free Booking',
        scheduledAt: new Date(Date.now() + 7200_000).toISOString(),
      });
    expect(appt25.status).toBe(201);

    // 26th appointment hits FREE quota wall
    const appt26Blocked = await ownerAgent
      .post('/api/v1/appointments')
      .set('X-Tenant-Id', sunriseId)
      .send({
        patientId: sunrisePatientId,
        providerName: 'Dr. Aye Chan',
        reason: '26th Over-Quota Booking',
        scheduledAt: new Date(Date.now() + 10800_000).toISOString(),
      });
    expect(appt26Blocked.status).toBe(402);
    expect(appt26Blocked.body.error.code).toBe('QUOTA_EXCEEDED');

    // Invalid Stripe signature is rejected
    const badSigRes = await request(app)
      .post('/api/v1/billing/webhook')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', 't=123,v1=forged_signature')
      .send(JSON.stringify({ id: 'evt_forged', type: 'checkout.session.completed' }));
    expect(badSigRes.status).toBe(400);
    expect(badSigRes.body.error.code).toBe('INVALID_STRIPE_SIGNATURE');

    // Valid signed Stripe webhook upgrades clinic to PRO
    const stripe = getStripeClient();
    const eventPayload = JSON.stringify({
      id: 'evt_test_qa_upgrade_001',
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_qa_001',
          object: 'checkout.session',
          customer: 'cus_test_qa_001',
          subscription: 'sub_test_qa_001',
          metadata: { tenantId: sunriseId },
        },
      },
    });
    const sig = stripe.webhooks.generateTestHeaderString({
      payload: eventPayload,
      secret: getStripeWebhookSecret(),
    });

    const webhookFirst = await request(app)
      .post('/api/v1/billing/webhook')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', sig)
      .send(eventPayload);
    expect(webhookFirst.status).toBe(200);
    expect(webhookFirst.body.duplicate).toBe(false);
    expect(webhookFirst.body.upgradedTenantId).toBe(sunriseId);

    // Replayed identical webhook returns 200 duplicate=true without re-processing
    const webhookReplay = await request(app)
      .post('/api/v1/billing/webhook')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', sig)
      .send(eventPayload);
    expect(webhookReplay.status).toBe(200);
    expect(webhookReplay.body.duplicate).toBe(true);

    // 26th appointment now succeeds on PRO plan
    const appt26Allowed = await ownerAgent
      .post('/api/v1/appointments')
      .set('X-Tenant-Id', sunriseId)
      .send({
        patientId: sunrisePatientId,
        providerName: 'Dr. Aye Chan',
        reason: '26th PRO Booking',
        scheduledAt: new Date(Date.now() + 14400_000).toISOString(),
      });
    expect(appt26Allowed.status).toBe(201);

    // Stripe subscription.deleted webhook downgrades clinic back to FREE
    const downgradePayload = JSON.stringify({
      id: 'evt_test_qa_downgrade_001',
      object: 'event',
      type: 'customer.subscription.deleted',
      data: {
        object: {
          id: 'sub_test_qa_001',
          customer: 'cus_test_qa_001',
          metadata: { tenantId: sunriseId },
        },
      },
    });
    const downgradeSig = stripe.webhooks.generateTestHeaderString({
      payload: downgradePayload,
      secret: getStripeWebhookSecret(),
    });
    const downgradeRes = await request(app)
      .post('/api/v1/billing/webhook')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', downgradeSig)
      .send(downgradePayload);
    expect(downgradeRes.status).toBe(200);
    const downgradedTenant = await prisma.tenant.findUniqueOrThrow({ where: { id: sunriseId } });
    expect(downgradedTenant.plan).toBe(PlanTier.FREE);
  });

  it('prevents concurrent booking race condition at 24/25 via FOR UPDATE row lock', async () => {
    // Ensure Sunrise is FREE with 24 appointments
    const allAppts = await prisma.appointment.findMany({
      where: { tenantId: sunriseId },
      orderBy: { createdAt: 'asc' },
    });
    if (allAppts.length > 24) {
      await prisma.appointment.deleteMany({
        where: { id: { in: allAppts.slice(24).map((a) => a.id) } },
      });
    }
    await prisma.tenant.update({
      where: { id: sunriseId },
      data: { plan: PlanTier.FREE, appointmentQuota: 25 },
    });

    const ownerAgent = request.agent(app);
    await ownerAgent.post('/api/v1/auth/demo-login').send({ persona: 'sunrise_owner' });

    const payload = {
      patientId: sunrisePatientId,
      providerName: 'Dr. Aye Chan',
      reason: 'Concurrent Race Test',
      scheduledAt: new Date(Date.now() + 18000_000).toISOString(),
    };

    const [resA, resB] = await Promise.all([
      ownerAgent.post('/api/v1/appointments').set('X-Tenant-Id', sunriseId).send(payload),
      ownerAgent.post('/api/v1/appointments').set('X-Tenant-Id', sunriseId).send(payload),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 402]);
  });

  it('blocks cross-tenant appointmentId injection and invalid invoice state transitions', async () => {
    const ownerAgent = request.agent(app);
    await ownerAgent.post('/api/v1/auth/demo-login').send({ persona: 'sunrise_owner' });

    const metro = await prisma.tenant.findUniqueOrThrow({ where: { slug: 'metro-heart' } });
    const metroAppt = await prisma.appointment.findFirstOrThrow({ where: { tenantId: metro.id } });

    const crossTenantInv = await ownerAgent
      .post('/api/v1/invoices')
      .set('X-Tenant-Id', sunriseId)
      .send({
        patientId: sunrisePatientId,
        appointmentId: metroAppt.id,
        amountCents: 5000,
        taxCents: 250,
      });
    expect(crossTenantInv.status).toBe(404);
    expect(crossTenantInv.body.error.code).toBe('APPOINTMENT_NOT_FOUND');

    const paidInv = await prisma.invoice.findFirstOrThrow({
      where: { tenantId: sunriseId, status: 'PAID' },
    });
    const badTransition = await ownerAgent
      .patch(`/api/v1/invoices/${paidInv.id}/status`)
      .set('X-Tenant-Id', sunriseId)
      .send({ status: 'DRAFT' });
    expect(badTransition.status).toBe(409);
    expect(badTransition.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('supports tenant-scoped Patient CRUD with search pagination and RBAC', async () => {
    const ownerAgent = request.agent(app);
    await ownerAgent.post('/api/v1/auth/demo-login').send({ persona: 'sunrise_owner' });

    const created = await ownerAgent.post('/api/v1/patients').set('X-Tenant-Id', sunriseId).send({
      fullName: 'QA Test Patient',
      phone: '+95-9-999-0000',
      email: 'qapatient@example.com',
    });
    expect(created.status).toBe(201);

    const listed = await ownerAgent.get('/api/v1/patients?q=QA+Test').set('X-Tenant-Id', sunriseId);
    expect(listed.status).toBe(200);
    expect(listed.body.data.length).toBe(1);
    expect(listed.body.pagination.total).toBe(1);

    await prisma.patient.delete({ where: { id: created.body.data.id } });
  });
});
