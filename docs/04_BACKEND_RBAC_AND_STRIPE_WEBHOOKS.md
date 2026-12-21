# Step 04 — Backend Auth, RBAC, Free-Plan Quota & Stripe Webhooks

## ၁။ လုံခြုံရေးနှင့် Authentication Architecture

1. **HttpOnly JWT Cookies & Argon2id:** `/api/v1/auth/login` နှင့် `/api/v1/auth/demo-login` တို့သည် `HttpOnly; SameSite=Lax` cookie (`access_token` 15m, `refresh_token` 7d) များ ထုတ်ပေးပြီး Refresh token များကို Redis တွင် allowlist/revoke ထိန်းသိမ်းထားသည်။ Legacy seed hash များကို ပထမဆုံး Login ဝင်ချိန်တွင် Argon2id (`argon2id`) သို့ အလိုအလျောက် upgrade လုပ်ပေးသည်။
2. **RBAC (`OWNER` / `STAFF` / `VIEWER`):** `requireRole(...)` middleware ဖြင့် `VIEWER` ကို read-only အဖြစ် ကန့်သတ်ပြီး `STAFF` ကို Billing upgrade (`/api/v1/billing/checkout-session`) မလုပ်နိုင်ရန် `403 FORBIDDEN_ROLE` ဖြင့် တားဆီးထားသည်။
3. **OWASP & HIPAA Headers:** `helmet` (CSP, HSTS, `nosniff`, `SAMEORIGIN`), allowlisted `CORS` (`credentials: true`, `Vary: Origin`), နှင့် `/api/v1/*` route တိုင်းတွင် `Cache-Control: no-store, no-cache, must-revalidate, private` တို့ကို ထည့်သွင်းထားသည်။

## ၂။ Free-Plan Quota & Idempotent Stripe Webhook Engine

- **25-Appointment Quota (`402 QUOTA_EXCEEDED`):** `POST /api/v1/appointments` သည် Prisma `$transaction` အတွင်း `tenant.plan === 'FREE'` ဖြစ်ပါက `count >= 25` စစ်ဆေးပြီး ကျော်လွန်ပါက `402` ပြန်ပေးသည်။
- **Raw Body Webhook Verification:** `apps/backend/src/app.ts` တွင် `/api/v1/billing/webhook` ကို `express.json()` မတိုင်မီ `express.raw({ type: 'application/json' })` ဖြင့် mount ထားသောကြောင့် `stripe.webhooks.constructEvent` သည် raw `Buffer` ဖြင့် HMAC-SHA256 signature စစ်ဆေးနိုင်သည်။
- **Idempotency:** Redis `NX` lock + `StripeWebhookEvent` (`stripeEventId @unique`) table ကို Prisma `$transaction` ထဲတွင် တွဲသုံးထားသဖြင့် Webhook replay ဖြစ်လာပါက `200 { received: true, duplicate: true }` ပြန်ပေးပြီး နှစ်ခါ upgrade မဖြစ်စေပါ။

## ၃။ Step 04 QA Verification Summary

- `tests/tenant-isolation.test.ts`: 4/4 passed
- `tests/rbac-quota-stripe.test.ts`: 3/3 passed (HttpOnly cookie, RBAC `403`, Zod `422`, `402 QUOTA_EXCEEDED`, Stripe invalid signature `400`, idempotent webhook replay `200`, PRO unlock `201`)
