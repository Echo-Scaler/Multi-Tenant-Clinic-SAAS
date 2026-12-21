# Step 06 — Full-Stack QA, Trivy Security Scan & GitHub Actions CI/CD

## ၁။ Automated QA Test Pyramid

1. **Backend Unit, Isolation & Security Suite (`Vitest + Supertest`):**
   - `tests/tenant-isolation.test.ts` (4/4 passed): Cross-tenant IDOR `403 TENANT_ACCESS_DENIED`, missing header `400`, Redis `tenant:{id}:*` cache isolation.
   - `tests/rbac-quota-stripe.test.ts` (3/3 passed): `HttpOnly; SameSite=Lax` JWT cookies, `VIEWER` / `STAFF` RBAC `403`, Zod `422`, `402 QUOTA_EXCEEDED` at 25 bookings, Stripe invalid signature `400`, idempotent webhook replay `200`, and `PRO` unlock.
2. **End-to-End Browser QA (`Playwright Chromium`):**
   - `tests/e2e/clinic-saas.spec.ts` (3/3 passed in 3.8s against live Docker Compose stack):
     - Viewer Demo Persona RBAC UI Lock
     - Clinic Switcher Tenant Isolation (Sunrise Dental <-> Metro Heart)
     - 25-Appointment Free Quota Wall -> Stripe Sandbox Upgrade -> 26th Booking Unlocked
3. **HTTP & Container Security Audits:**
   - `audit-http-security.ps1`: 0 FAIL (`nosniff`, `SAMEORIGIN`, `CSP`, `strict-origin-when-cross-origin`, Hostile Origin CORS rejected).
   - `aquasec/trivy:latest`: 0 CRITICAL vulnerabilities on both `b2b-multi-tenant-backend:latest` and `b2b-multi-tenant-frontend:latest`.

## ၂။ တွေ့ကြုံခဲ့သော Error နှင့် ဖြေရှင်းချက် (Troubleshooting Log)

- **Error 1 — Playwright Strict Mode Locator Violation:** `getByText('Sunrise Dental Clinic')` သည် Sidebar နှင့် Tenant Switcher `<option>` ၂ ခုလုံးကို match ဖြစ်ခဲ့သဖြင့် `getByRole('heading', { name: 'Sunrise Dental Clinic' })` နှင့် `exact: true` link selector သို့ ပြင်ဆင်ခဲ့သည်။
- **Error 2 — Trivy `npm/tar` & `sk_test_` Secret Findings:**
  - `node:22-alpine` runner image ထဲရှိ မလိုအပ်သော `/usr/local/lib/node_modules/npm` ကို ဖယ်ရှားပြီး `apk upgrade --no-cache` run ခဲ့သည်။
  - `env.ts` နှင့် `stripe.ts` ရှိ `sk_test_...` fallback literal ကို ဖယ်ရှားခဲ့ရာ Trivy `--severity CRITICAL --exit-code 1` တွင် 0 findings ဖြင့် အောင်မြင်ခဲ့သည်။

## ၃။ GitHub Actions CI/CD & `v1.0.0` Release

- `.github/workflows/ci-cd.yml` တွင် `develop` နှင့် `main` branch များအတွက် Secret Guard, `npm audit`, Lint, Typecheck, Ephemeral Postgres/Redis Integration Tests နှင့် Docker Trivy Scan pipeline ကို တည်ဆောက်ထားသည်။
- Step 01 မှ Step 06 အထိ feature branch များအားလုံးကို `develop` သို့ `--no-ff` ဖြင့် merge ပြီးနောက် `develop` မှ `main` သို့ `--no-ff` ဖြင့် Final Release `v1.0.0` တင်ခဲ့သည်။
