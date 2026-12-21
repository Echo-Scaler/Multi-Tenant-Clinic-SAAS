# Step 00 — Project Structure & Engineering Requirements

## ၁။ နည်းပညာစံနှုန်းများ (Non-Negotiable Engineering Standards)

- **ORM & Migration (Prisma):** Multi-tenant PostgreSQL 16 schema၊ Composite Indexing (`[tenantId, ...]`) နှင့် Migration history ထိန်းသိမ်းခြင်း။
- **Schema Validation (Zod):** Frontend Form နှင့် Backend API Payload/Env နှစ်ဖက်လုံးတွင် Strict Validation။
- **Security Hardening:** Helmet, CORS Allowlist, Argon2id Password Hashing, `HttpOnly; SameSite=Lax` JWT Cookies, Tenant Isolation (`404` anti-enumeration), RBAC (`OWNER`, `STAFF`, `VIEWER`)။
- **Structured Logging (Pino):** Request နှင့် Error များကို JSON format ဖြင့် မှတ်တမ်းတင်ခြင်း။
- **Automated QA Stack:** Vitest + Supertest (Unit/Integration/Security), Playwright (E2E), Trivy (Container CVE Scan), Husky + lint-staged (Pre-commit Gate)။

## ၂။ Monorepo Folder Structure

- `apps/backend` — Express + TypeScript + Prisma + Redis + Stripe Sandbox API
- `apps/frontend` — Next.js App Router (`output: 'standalone'`) + TypeScript + Playwright
- `docs/` — Step 00 မှ Step 06 အထိ မြန်မာဘာသာ မှတ်တမ်းများ
- `.github/workflows/` — `develop` နှင့် `main` အတွက် CI/CD Pipeline
