import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import { closeRedisClient } from '../src/config/redis.js';
import { generateTotpCode } from '../src/utils/totp.js';

describe('Japan Clinic Edition v2.0 (JPY, Insurance/Tax, Slot Lock, TOTP 2FA, LINE Worker & APPI CSV)', () => {
  const app = createApp();
  let sakuraId = '';
  let createdPatientId = '';
  let createdAppointmentId = '';
  const createdInvoiceIds: string[] = [];

  beforeAll(async () => {
    const sakura = await prisma.tenant.findUniqueOrThrow({ where: { slug: 'sakura-tokyo' } });
    sakuraId = sakura.id;
  });

  afterAll(async () => {
    if (createdInvoiceIds.length > 0) {
      await prisma.invoice.deleteMany({ where: { id: { in: createdInvoiceIds } } });
    }
    if (createdAppointmentId) {
      await prisma.reminderJob.deleteMany({ where: { appointmentId: createdAppointmentId } });
      await prisma.appointment.deleteMany({ where: { id: createdAppointmentId } });
    }
    if (createdPatientId) {
      await prisma.patient.deleteMany({ where: { id: createdPatientId } });
    }
    await prisma.user.update({
      where: { email: 'owner@sakuratokyo.demo' },
      data: { totpEnabled: false, totpSecretEncrypted: null },
    });
    await closeRedisClient();
    await prisma.$disconnect();
  });

  it('registers Japanese patient with auto patientCode, Katakana furigana & rejects invalid kana', async () => {
    const agent = request.agent(app);
    const loginRes = await agent.post('/api/v1/auth/demo-login').send({ persona: 'sakura_owner' });
    expect(loginRes.status).toBe(200);
    const sakuraMembership = loginRes.body.memberships.find(
      (m: { tenantSlug: string }) => m.tenantSlug === 'sakura-tokyo',
    );
    expect(sakuraMembership.currency).toBe('JPY');
    expect(sakuraMembership.qualifiedInvoiceNumber).toBe('T1234567890123');

    // Reject non-Katakana furigana
    const badKana = await agent.post('/api/v1/patients').set('X-Tenant-Id', sakuraId).send({
      fullName: '高橋 健太',
      furigana: 'takahashi kenta',
      phone: '090-1111-2222',
    });
    expect(badKana.status).toBe(422);

    // Valid Katakana + 8-digit insurer number + 30% co-pay
    const goodPatient = await agent.post('/api/v1/patients').set('X-Tenant-Id', sakuraId).send({
      fullName: '高橋 健太',
      furigana: 'タカハシ ケンタ',
      phone: '090-1111-2222',
      insurerNumber: '06139999',
      copayRatePercent: 30,
      postalCode: '100-0001',
      address: '東京都千代田区千代田1-2',
    });
    expect(goodPatient.status).toBe(201);
    expect(goodPatient.body.data.patientCode).toMatch(/^P-\d{4}$/);
    createdPatientId = goodPatient.body.data.id;

    // Furigana search works
    const searchRes = await agent
      .get(`/api/v1/patients?q=${encodeURIComponent('タカハシ')}`)
      .set('X-Tenant-Id', sakuraId);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.some((p: { id: string }) => p.id === createdPatientId)).toBe(true);
  });

  it('prevents doctor double-booking (409 TIME_SLOT_CONFLICT) and progresses 7-stage reception statuses', async () => {
    const agent = request.agent(app);
    await agent.post('/api/v1/auth/demo-login').send({ persona: 'sakura_owner' });

    const slotIso = new Date(Date.now() + 36 * 3600_000).toISOString();

    const firstBooking = await agent
      .post('/api/v1/appointments')
      .set('X-Tenant-Id', sakuraId)
      .send({
        patientId: createdPatientId,
        providerName: '佐藤 健一 医師',
        roomName: '診察室1',
        reason: '定期健診',
        scheduledAt: slotIso,
        durationMinutes: 30,
      });
    expect(firstBooking.status).toBe(201);
    createdAppointmentId = firstBooking.body.data.id;

    // Overlapping booking (+15 min into a 30-min slot) for same doctor must return 409
    const overlapIso = new Date(new Date(slotIso).getTime() + 15 * 60_000).toISOString();
    const conflictRes = await agent.post('/api/v1/appointments').set('X-Tenant-Id', sakuraId).send({
      patientId: createdPatientId,
      providerName: '佐藤 健一 医師',
      roomName: '診察室1',
      reason: '重複予約テスト',
      scheduledAt: overlapIso,
      durationMinutes: 30,
    });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe('TIME_SLOT_CONFLICT');

    // Dispatch LINE reminder for upcoming scheduled appointment before progressing status
    const reminderRes = await agent
      .post('/api/v1/reminders/dispatch')
      .set('X-Tenant-Id', sakuraId)
      .send({ channel: 'LINE' });
    expect(reminderRes.status).toBe(200);
    expect(reminderRes.body.data.sent).toBeGreaterThanOrEqual(1);

    // Progress Japanese reception flow: SCHEDULED -> CHECKED_IN -> IN_CONSULTATION -> AWAITING_PAYMENT -> COMPLETED
    for (const nextStatus of [
      'CHECKED_IN',
      'IN_CONSULTATION',
      'AWAITING_PAYMENT',
      'COMPLETED',
    ] as const) {
      const stepRes = await agent
        .patch(`/api/v1/appointments/${createdAppointmentId}/status`)
        .set('X-Tenant-Id', sakuraId)
        .send({ status: nextStatus });
      expect(stepRes.status).toBe(200);
      expect(stepRes.body.data.status).toBe(nextStatus);
    }
  });

  it('calculates JPY 保険診療 (30% tax-exempt) vs 自由診療 (10% floor tax), PayPay payment & Qualified Receipt', async () => {
    const agent = request.agent(app);
    await agent.post('/api/v1/auth/demo-login').send({ persona: 'sakura_owner' });

    // 1. Insurance care (保険診療): ¥10,000 gross * 30% = ¥3,000 subtotal, ¥0 tax
    const insInv = await agent.post('/api/v1/invoices').set('X-Tenant-Id', sakuraId).send({
      patientId: createdPatientId,
      appointmentId: createdAppointmentId,
      careType: 'INSURANCE',
      grossAmount: 10000,
      copayRatePercent: 30,
    });
    expect(insInv.status).toBe(201);
    expect(insInv.body.data.currency).toBe('JPY');
    expect(insInv.body.data.amountCents).toBe(3000);
    expect(insInv.body.data.taxCents).toBe(0);
    expect(insInv.body.data.totalCents).toBe(3000);
    createdInvoiceIds.push(insInv.body.data.id);

    // 2. Self-pay care (自由診療): ¥9,999 gross + 10% floor (切り捨て ¥999) = ¥10,998
    const selfInv = await agent.post('/api/v1/invoices').set('X-Tenant-Id', sakuraId).send({
      patientId: createdPatientId,
      careType: 'SELF_PAY',
      grossAmount: 9999,
      taxRatePercent: 10,
    });
    expect(selfInv.status).toBe(201);
    expect(selfInv.body.data.amountCents).toBe(9999);
    expect(selfInv.body.data.taxCents).toBe(999);
    expect(selfInv.body.data.totalCents).toBe(10998);
    createdInvoiceIds.push(selfInv.body.data.id);

    // Pay at reception via PayPay
    const paidRes = await agent
      .patch(`/api/v1/invoices/${selfInv.body.data.id}/status`)
      .set('X-Tenant-Id', sakuraId)
      .send({ status: 'PAID', paymentMethod: 'PAYPAY' });
    expect(paidRes.status).toBe(200);
    expect(paidRes.body.data.paymentMethod).toBe('PAYPAY');

    // Fetch Qualified Receipt detail
    const receiptRes = await agent
      .get(`/api/v1/invoices/${selfInv.body.data.id}`)
      .set('X-Tenant-Id', sakuraId);
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.body.data.tenant.qualifiedInvoiceNumber).toBe('T1234567890123');
  });

  it('enforces RFC 6238 TOTP 2FA login challenge and exports UTF-8 BOM APPI Audit CSV (OWNER only)', async () => {
    const ownerAgent = request.agent(app);
    await ownerAgent.post('/api/v1/auth/demo-login').send({ persona: 'sakura_owner' });

    // Setup 2FA
    const setupRes = await ownerAgent.post('/api/v1/auth/2fa/setup');
    expect(setupRes.status).toBe(200);
    const secret = setupRes.body.data.secret as string;
    expect(setupRes.body.data.otpauthUri).toContain('otpauth://totp/');

    // Enable 2FA with valid RFC 6238 6-digit code
    const validCode = generateTotpCode(secret);
    const enableRes = await ownerAgent.post('/api/v1/auth/2fa/enable').send({ code: validCode });
    expect(enableRes.status).toBe(200);
    expect(enableRes.body.data.totpEnabled).toBe(true);

    // Password login now requires 2FA challenge before issuing cookies
    const freshAgent = request.agent(app);
    const challengeLogin = await freshAgent.post('/api/v1/auth/login').send({
      email: 'owner@sakuratokyo.demo',
      password: 'DemoClinic!2026',
    });
    expect(challengeLogin.status).toBe(200);
    expect(challengeLogin.body.requiresTwoFactor).toBe(true);
    expect(challengeLogin.headers['set-cookie']).toBeUndefined();

    // Invalid TOTP code rejected
    const badVerify = await freshAgent.post('/api/v1/auth/2fa/verify-login').send({
      challengeToken: challengeLogin.body.challengeToken,
      code: '000000',
    });
    if (validCode !== '000000') {
      expect(badVerify.status).toBe(401);
    }

    // Valid TOTP code issues HttpOnly session cookies
    const goodVerify = await freshAgent.post('/api/v1/auth/2fa/verify-login').send({
      challengeToken: challengeLogin.body.challengeToken,
      code: generateTotpCode(secret),
    });
    expect(goodVerify.status).toBe(200);
    expect(goodVerify.headers['set-cookie']?.some((c: string) => c.includes('HttpOnly'))).toBe(
      true,
    );

    // Export APPI Audit Log CSV with UTF-8 BOM
    const csvRes = await freshAgent
      .get('/api/v1/audit-logs/export.csv')
      .set('X-Tenant-Id', sakuraId);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text.charCodeAt(0)).toBe(0xfeff);
    expect(csvRes.text).toContain('Timestamp_UTC,Action,ResourceType');

    // Disable 2FA cleanly
    const disableRes = await freshAgent
      .post('/api/v1/auth/2fa/disable')
      .send({ code: generateTotpCode(secret) });
    expect(disableRes.status).toBe(200);
    expect(disableRes.body.data.totpEnabled).toBe(false);
  });
});
