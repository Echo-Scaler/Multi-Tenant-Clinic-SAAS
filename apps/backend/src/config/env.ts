import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev_access_secret_min_32_characters_long'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev_refresh_secret_min_32_characters_long'),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  DEMO_MODE_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  STRIPE_SECRET_KEY: z.string().default('sk_test_placeholder_or_real_sandbox_key'),
  STRIPE_WEBHOOK_SECRET: z.string().default('whsec_test_sandbox_webhook_secret_min_24_chars'),
  STRIPE_PRO_PRICE_ID: z.string().default('price_test_clinic_pro_monthly'),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(): AppEnv {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
  }
  return parsed.data;
}
