import Stripe from 'stripe';

let stripeInstance: Stripe | null = null;

export function getStripeClient(): Stripe {
  if (!stripeInstance) {
    const key = process.env.STRIPE_SECRET_KEY ?? 'sk_test_placeholder_or_real_sandbox_key';
    stripeInstance = new Stripe(key);
  }
  return stripeInstance;
}

export function isLiveStripeKey(): boolean {
  const key = process.env.STRIPE_SECRET_KEY ?? '';
  return key.startsWith('sk_test_') && !key.includes('placeholder');
}

export function getStripeWebhookSecret(): string {
  return process.env.STRIPE_WEBHOOK_SECRET ?? 'whsec_test_sandbox_webhook_secret_min_24_chars';
}
