# Step 00 — Project Structure & Engineering Requirements (`v2.0.0` Japan Clinic Edition)

## ၁။ နည်းပညာစံနှုန်းများ (Non-Negotiable Engineering Standards)

- **ORM & Migration (Prisma):** Multi-tenant PostgreSQL 16 schema၊ Zero-Downtime Expand-Contract Migrations၊ Composite Indexing (`[tenantId, ...]`) နှင့် `SELECT ... FOR UPDATE` Pessimistic Locking။
- **Japan Healthcare & Tax Compliance:**
  - **Multi-Currency (`JPY` 0-decimal & `USD` cents):** ဂျပန်ယန်း (`¥`) ဒသမမဲ့ တွက်ချက်မှုနှင့် `USD` cents နှစ်မျိုးလုံး ပံ့ပိုးခြင်း။
  - **保険診療 (非課税 0% · 1割/2割/3割負担) vs 自由診療 (消費税 10%/8% 切り捨て):** ဂျပန်ကျန်းမာရေးအာမခံနှင့် အခွန်ဥပဒေအတိုင်း တွက်ချက်ခြင်း။
  - **適格請求書 (インボイス制度):** `登録番号 (T + ဂဏန်း ၁၃ လုံး)` ပါဝင်သော 領収書 兼 診療明細書 PDF Print ထုတ်ပေးခြင်း။
  - **Japanese Patient & Reception Flow:** `診察券番号 (P-0001)`, `フリガナ (全角カタカナ)`, `保険者番号`, `〒郵便番号` Auto-fill, JST Time-Slot Calendar, Double-Booking Lock (`409`) နှင့် ၇ ဆင့် 受付 Status Flow။
- **Security & APPI / 3省2ガイドライン:** Helmet, CORS Allowlist, Argon2id, Native `node:crypto` **RFC 6238 TOTP 2FA** (`AES-256-GCM`), `HttpOnly; SameSite=Lax` JWT Cookies, Redis Refresh Rotation, Owner-only Audit Log UTF-8 BOM CSV Export။
- **Async Background Operations:** Redis Queue + PostgreSQL Outbox fallback ဖြင့် LINE / Email Appointment Reminder Worker။
- **Automated QA Stack:** Vitest + Supertest (Unit/Integration/Concurrency/Japan Domain), Playwright (E2E), Trivy (`0 CRITICAL` Container CVE Scan), Husky + `lint-staged`။

## ၂။ Documentation Index (`docs/` မြန်မာဘာသာ ရှင်းလင်းချက်များ)

- `docs/00_PROJECT_STRUCTURE_AND_REQUIREMENTS.md` — System ဖွဲ့စည်းပုံနှင့် စံနှုန်းများ
- `docs/01_GIT_WORKFLOW_AND_INITIAL_SETUP.md` — Enterprise Gitflow (`main` / `develop` / `feature/*`) နှင့် Monorepo Setup
- `docs/02_DOCKER_SECURITY_AND_PERFORMANCE.md` — Hardened Multi-Stage Alpine Docker (`uid=1001`, `read_only: true`)
- `docs/03_DATABASE_REDIS_AND_TENANT_ISOLATION.md` — PostgreSQL 16 Schema, Redis Cache Versioning & Tenant Isolation
- `docs/04_BACKEND_RBAC_AND_STRIPE_WEBHOOKS.md` — JWT Auth, RBAC, Free Quota Lock & Idempotent Stripe Webhooks
- `docs/05_FRONTEND_NEXTJS_AND_DEMO_MODE.md` — Next.js 15 Standalone UI & One-Click Recruiter Demo
- `docs/06_QA_TESTING_AND_CICD_PIPELINE.md` — Vitest, Playwright E2E, Trivy Scan & GitHub Actions CI/CD
- `docs/07_JAPAN_CLINIC_DOMAIN_JPY_TAX_AND_INSURANCE.md` — ဂျပန် `JPY`, `保険診療` vs `自由診療`, `フリガナ` နှင့် Double-Booking Lock
- `docs/08_TIMESLOT_CALENDAR_I18N_AND_RECEIPT_PRINT.md` — JST Time-Slot Calendar, `日本語/EN` i18n နှင့် `領収書 (適格請求書)` Print
- `docs/09_AUDIT_LOGS_REMINDER_WORKER_AND_TOTP_2FA.md` — APPI Audit CSV Export, Redis LINE Reminder Worker နှင့် TOTP 2FA
