# B2B Multi-Tenant Clinic Appointment & Invoicing SaaS

Production-grade multi-tenant SaaS built with **Next.js (App Router, standalone)**, **TypeScript**, **Node.js (Express)**, **Prisma ORM**, **PostgreSQL 16**, **Redis 7**, **Stripe Test Sandbox**, **Docker (Multi-stage Alpine, Non-root, Read-only FS)**, **Vitest/Supertest**, **Playwright**, and **GitHub Actions CI/CD**.

## Architecture

- **Frontend (`apps/frontend`)**: Next.js 15 App Router (`output: 'standalone'`), Tailwind CSS, Zod, One-Click Recruiter Demo Mode, RBAC-aware UI controls, and Stripe Test Checkout.
- **Backend (`apps/backend`)**: Express + TypeScript, Zod env/payload validation, Argon2id + HttpOnly JWT cookies, strict Tenant Isolation + RBAC (`OWNER` / `STAFF` / `VIEWER`), Free-plan 25-appointment quota enforcement, Redis caching & rate limiting, and idempotent Stripe Webhook verification.
- **Infrastructure**: Hardened multi-stage Alpine containers (`<120MB` backend, `<130MB` frontend), private `backend_private_net` for PostgreSQL 16 & Redis 7, and automated Trivy CVE scanning.

## Documentation

Step-by-step Burmese engineering documentation is available in [`docs/`](./docs/).
