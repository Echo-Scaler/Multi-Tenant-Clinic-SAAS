# B2B Multi-Tenant Clinic Appointment & Invoicing SaaS (`v2.0.0` Japan Edition)

Production-grade multi-tenant healthcare clinic SaaS engineered for **Japan & Global B2B teams**, built with **Next.js 15 (App Router, `standalone`)**, **TypeScript**, **Node.js (Express)**, **Prisma ORM**, **PostgreSQL 16**, **Redis 7**, **Stripe Test Sandbox**, **Docker (Multi-stage Alpine, Non-root, Read-only FS)**, **Vitest/Supertest**, **Playwright**, and **GitHub Actions CI/CD**.

## Key Capabilities (`v2.0.0`)

- **Strict Multi-Tenant Isolation & Per-Clinic RBAC:** Shared-schema `tenantId` isolation with composite indexes, pessimistic `SELECT ... FOR UPDATE` locks, Organization Switcher, and `OWNER` / `STAFF` / `VIEWER` access control.
- **Japan Clinic Billing & Qualified Invoice (`インボイス制度`):**
  - Zero-decimal `JPY (¥)` & `USD ($)` multi-currency engine.
  - **保険診療 (Health Insurance):** Tax-exempt (`非課税 0%`) with `1割 / 2割 / 3割` patient co-pay calculation.
  - **自由診療 (Self-Pay):** `10% / 8%` Japanese Consumption Tax (`切り捨て` floor rounding).
  - Printable **領収書 兼 診療明細書 (適格簡易請求書)** with `登録番号: T1234567890123` and reception payment methods (`現金`, `クレジットカード`, `PayPay`, `Stripe`).
- **Japanese Patient Registry & JST Time-Slot Calendar:**
  - Sequential `診察券番号 (P-0001)`, Katakana `フリガナ` validation & search, `保険者番号`, and `〒郵便番号` address auto-fill.
  - 30-minute Doctor Time-Slot Calendar (`Asia/Tokyo` JST), transactional double-booking conflict protection (`409 TIME_SLOT_CONFLICT`), and 7-stage Japanese reception status flow (`予約済 → 受付済 → 診察中 → 会計待ち → 完了`).
  - Instant `EN | 日本語` bilingual UI switcher + 5 One-Click Recruiter Demo personas (including **さくら東京クリニック**).
- **APPI / 3省2ガイドライン Security & Async Operations:**
  - Argon2id + `HttpOnly; SameSite=Lax` JWT cookies + Redis refresh rotation + native `node:crypto` **RFC 6238 TOTP 2FA** (`AES-256-GCM` encrypted secrets).
  - Owner-only Audit Log Viewer with Excel-safe **UTF-8 BOM CSV export** and CSV-injection protection.
  - Redis-queued LINE / Email appointment reminder background worker.

## Burmese Engineering Documentation (`docs/`)

Complete step-by-step Burmese architectural guides (`00` through `09`) are located in [`docs/`](./docs/).
