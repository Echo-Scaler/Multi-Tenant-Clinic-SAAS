# Step 03 — Multi-Tenant PostgreSQL Schema, Redis Isolation & QA

## ၁။ Database Schema & Composite Indexing

- `apps/backend/prisma/schema.prisma` တွင် `User`, `Tenant`, `TenantMember`, `Patient`, `Appointment`, `Invoice`, `AuditLog`, `StripeWebhookEvent` model များကို တည်ဆောက်ခဲ့သည်။
- **Composite Indexes:** Query performance မြန်ဆန်စေရန် `Appointment([tenantId, scheduledAt], [tenantId, status])`, `Invoice([tenantId, status, createdAt])`, `Patient([tenantId, createdAt])`, `TenantMember(@@unique([tenantId, userId]))` တို့ကို ထည့်သွင်းထားသည်။
- **Cents-Based Accounting:** Floating-point precision error မဖြစ်စေရန် Invoice ငွေပမာဏများကို `amountCents`, `taxCents`, `totalCents` integer cents များဖြင့် သိမ်းဆည်းထားသည်။

## ၂။ Redis Caching, Rate-Limiting & Tenant Isolation

- `getOrSetTenantCache` နှင့် `invalidateTenantCache` တို့တွင် `tenant:{tenantId}:{resource}` namespace key format ကို သုံးထားသဖြင့် Clinic A cache နှင့် Clinic B cache လုံးဝ မရောထွေးပါ။
- `requireTenantContext` middleware သည် `X-Tenant-Id` နှင့် `TenantMember` table ကို စစ်ဆေးပြီး ခွင့်ပြုချက်မရှိသော cross-tenant request များကို `403 TENANT_ACCESS_DENIED` ဖြင့် ပိတ်ဆို့သည်။
- `prisma/seed.ts` ဖြင့် **Sunrise Dental Clinic** (`FREE`, 24/25 appointments) နှင့် **Metro Heart Specialist** (`PRO`, unlimited) တို့ကို seed လုပ်ခဲ့သည်။

## ၃။ တွေ့ကြုံခဲ့သော Error နှင့် ဖြေရှင်းချက် (Troubleshooting Log)

- **Error 1 — `EAI_AGAIN binaries.prisma.sh` inside `backend_private_net`:** `backend_private_net` သည် `internal: true` ဖြစ်သောကြောင့် internet egress မရှိဘဲ Alpine container ထဲတွင် Prisma schema engine download မလုပ်နိုင်ခဲ့ပါ။
  - **Solution:** `bridge` network ပေါ်တွင် `prisma generate` ဖြင့် `linux-musl-openssl-3.0.x` binary များကို cache လုပ်ပြီးမှ `backend_private_net` ပေါ်တွင် `prisma migrate dev` ကို run ခဲ့သည်။
- **Error 2 — `@esbuild/win32-x64` vs `@esbuild/linux-x64`:** Windows host ၏ `node_modules` ကို Linux Alpine container ထဲ mount ရာတွင် `tsx`/`vitest` native esbuild binary မကိုက်ညီခဲ့ပါ။
  - **Solution:** Linux test container အတွက် သီးသန့် Docker named volume (`clinic_linux_nm:/workspace/node_modules`) ကို အသုံးပြုခဲ့ရာ `prisma:seed` နှင့် `tenant-isolation.test.ts` (4/4 tests) အောင်မြင်စွာ run နိုင်ခဲ့သည်။
