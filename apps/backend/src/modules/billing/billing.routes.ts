import { PlanTier, Role } from '@prisma/client';
import { Router } from 'express';
import crypto from 'node:crypto';
import type Stripe from 'stripe';
import { prisma } from '../../config/prisma.js';
import { getRedisClient, invalidateTenantCache } from '../../config/redis.js';
import { getStripeClient, getStripeWebhookSecret, isLiveStripeKey } from '../../config/stripe.js';
import { requireAuth } from '../../middlewares/auth.js';
import { requireRole } from '../../middlewares/rbac.js';
import { requireTenantContext } from '../../middlewares/tenantIsolation.js';
import { AppError } from '../../utils/errors.js';

const router = Router();

async function processStripeEvent(
  event: Stripe.Event,
): Promise<{ duplicate: boolean; upgradedTenantId: string | null }> {
  const redis = getRedisClient();
  const lockKey = `stripe:evt:${event.id}`;

  try {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    const acquired = await redis.set(lockKey, '1', 'EX', 60, 'NX');
    if (!acquired) {
      return { duplicate: true, upgradedTenantId: null };
    }
  } catch {
    // DB unique constraint below guarantees idempotency even if Redis is unavailable
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.stripeWebhookEvent.findUnique({
      where: { stripeEventId: event.id },
    });

    if (existing) {
      return { duplicate: true, upgradedTenantId: null };
    }

    let upgradedTenantId: string | null = null;

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const tenantId = session.metadata?.tenantId;
      const targetTenant = tenantId
        ? await tx.tenant.findUnique({ where: { id: tenantId } })
        : null;
      if (targetTenant) {
        await tx.tenant.update({
          where: { id: targetTenant.id },
          data: {
            plan: PlanTier.PRO,
            stripeCustomerId:
              typeof session.customer === 'string'
                ? session.customer
                : `cus_test_${targetTenant.id}`,
            stripeSubscriptionId:
              typeof session.subscription === 'string'
                ? session.subscription
                : `sub_test_${targetTenant.id}`,
          },
        });
        upgradedTenantId = targetTenant.id;
        await tx.auditLog.create({
          data: {
            tenantId: targetTenant.id,
            action: 'PLAN_UPGRADED_PRO',
            resourceType: 'Tenant',
            resourceId: targetTenant.id,
            metadata: { stripeEventId: event.id },
          },
        });
      }
    } else if (
      event.type === 'customer.subscription.deleted' ||
      event.type === 'invoice.payment_failed'
    ) {
      const subObj = event.data.object as {
        customer?: string | null;
        metadata?: { tenantId?: string };
      };
      const customerId = typeof subObj.customer === 'string' ? subObj.customer : null;
      const targetTenant = subObj.metadata?.tenantId
        ? await tx.tenant.findUnique({ where: { id: subObj.metadata.tenantId } })
        : customerId
          ? await tx.tenant.findFirst({ where: { stripeCustomerId: customerId } })
          : null;

      if (targetTenant) {
        await tx.tenant.update({
          where: { id: targetTenant.id },
          data: { plan: PlanTier.FREE },
        });
        upgradedTenantId = targetTenant.id;
        await tx.auditLog.create({
          data: {
            tenantId: targetTenant.id,
            action: 'PLAN_DOWNGRADED_FREE',
            resourceType: 'Tenant',
            resourceId: targetTenant.id,
            metadata: { stripeEventId: event.id, reason: event.type },
          },
        });
      }
    }

    await tx.stripeWebhookEvent.create({
      data: {
        stripeEventId: event.id,
        eventType: event.type,
        tenantId: upgradedTenantId,
      },
    });

    return { duplicate: false, upgradedTenantId };
  });
}

// IMPORTANT: Webhook route expects express.raw({ type: 'application/json' }) mounted in app.ts BEFORE express.json()
router.post('/webhook', async (req, res, next) => {
  try {
    const signature = req.header('stripe-signature');
    if (!signature) {
      throw new AppError(400, 'MISSING_STRIPE_SIGNATURE', 'stripe-signature header is required');
    }

    const rawBody = req.body;
    if (!Buffer.isBuffer(rawBody)) {
      throw new AppError(400, 'RAW_BODY_REQUIRED', 'Webhook handler requires raw Buffer payload');
    }

    const stripe = getStripeClient();
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, getStripeWebhookSecret());
    } catch {
      throw new AppError(400, 'INVALID_STRIPE_SIGNATURE', 'Invalid Stripe webhook signature');
    }

    const result = await processStripeEvent(event);
    if (result.upgradedTenantId) {
      await invalidateTenantCache(result.upgradedTenantId, 'dashboard:summary', 'invoices:list');
    }

    res.status(200).json({ received: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/checkout-session',
  requireAuth,
  requireTenantContext,
  requireRole(Role.OWNER),
  async (req, res, next) => {
    try {
      const ctx = req.tenantContext!;
      const origin = process.env.CORS_ORIGIN?.split(',')[0]?.trim() || 'http://localhost:3000';

      if (isLiveStripeKey()) {
        const stripe = getStripeClient();
        const session = await stripe.checkout.sessions.create({
          mode: 'subscription',
          line_items: [
            {
              price: process.env.STRIPE_PRO_PRICE_ID ?? 'price_test_clinic_pro_monthly',
              quantity: 1,
            },
          ],
          metadata: { tenantId: ctx.tenantId },
          success_url: `${origin}/dashboard/billing?status=success`,
          cancel_url: `${origin}/dashboard/billing?status=cancelled`,
        });
        res.status(200).json({ mode: 'stripe_live_test', url: session.url, sessionId: session.id });
        return;
      }

      const sandboxSessionId = `cs_test_${crypto.randomBytes(12).toString('hex')}`;
      res.status(200).json({
        mode: 'stripe_sandbox_simulator',
        sessionId: sandboxSessionId,
        url: `${origin}/dashboard/billing?sandbox_session=${sandboxSessionId}`,
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/sandbox-complete',
  requireAuth,
  requireTenantContext,
  requireRole(Role.OWNER),
  async (req, res, next) => {
    try {
      if (process.env.DEMO_MODE_ENABLED !== 'true' && isLiveStripeKey()) {
        throw new AppError(403, 'SANDBOX_DISABLED', 'Sandbox simulator is disabled in live mode');
      }

      const ctx = req.tenantContext!;
      const stripe = getStripeClient();
      const eventPayload = JSON.stringify({
        id: `evt_test_${crypto.randomBytes(10).toString('hex')}`,
        object: 'event',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: `cs_test_${crypto.randomBytes(8).toString('hex')}`,
            object: 'checkout.session',
            customer: `cus_test_${ctx.tenantId}`,
            subscription: `sub_test_${ctx.tenantId}`,
            metadata: { tenantId: ctx.tenantId },
          },
        },
      });

      // Sign with real Stripe HMAC-SHA256 test header and verify through constructEvent
      const signature = stripe.webhooks.generateTestHeaderString({
        payload: eventPayload,
        secret: getStripeWebhookSecret(),
      });
      const verifiedEvent = stripe.webhooks.constructEvent(
        eventPayload,
        signature,
        getStripeWebhookSecret(),
      );

      const result = await processStripeEvent(verifiedEvent);
      if (result.upgradedTenantId) {
        await invalidateTenantCache(result.upgradedTenantId, 'dashboard:summary', 'invoices:list');
      }

      res.status(200).json({ upgraded: true, plan: PlanTier.PRO, ...result });
    } catch (err) {
      next(err);
    }
  },
);

export { router as billingRouter };
