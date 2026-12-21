# Step 05 — Next.js Standalone UI, RBAC Controls & Recruiter Demo Mode

## ၁။ Frontend Architecture & Design System

1. **Precision Tactile Bento (2026 UI/UX):** `apps/frontend/src/app/globals.css` တွင် Semantic CSS tokens (`--bg-canvas`, `--accent-primary`, `tabular-nums`, `:focus-visible`, `prefers-reduced-motion`) ကို သုံးထားပြီး Dashboard KPI, Appointments, Invoices နှင့် Billing pages များကို တည်ဆောက်ထားသည်။
2. **Edge Auth Protection (`src/middleware.ts`):** `access_token` cookie မရှိဘဲ `/dashboard/*` သို့ ဝင်ရောက်ပါက `/login` သို့ redirect လုပ်ပေးသည်။
3. **One-Click Recruiter Demo Mode (`DemoLoginButtons.tsx`):** Password ရိုက်ထည့်စရာမလိုဘဲ `Sunrise Dental (Owner/Staff/Viewer)` နှင့် `Metro Heart (PRO Owner)` persona ၄ မျိုးကို ခလုတ်တစ်ချက်နှိပ်ရုံဖြင့် စမ်းသပ်နိုင်သည်။
4. **RBAC-Aware UI & Clinic Switcher (`RoleGuard.tsx`, `DashboardShell.tsx`):**
   - `VIEWER` role တွင် Create/Edit ခလုတ်များကို ပိတ်ထားပြီး read-only notice ပြသထားသည်။
   - `STAFF` role တွင် Billing upgrade ခလုတ်ကို `OWNER` only lock ပြသထားသည်။
   - Header ရှိ `Active Clinic` switcher ဖြင့် multi-clinic user များသည် clinic တစ်ခုမှ တစ်ခုသို့ ချက်ချင်းပြောင်းလဲကြည့်ရှုနိုင်သည်။
   - `appointments/page.tsx` တွင် Free Quota 25/25 ပြည့်ပါက `402 Quota Reached` upgrade banner ပေါ်လာပြီး `billing/page.tsx` မှ Stripe Test Checkout ဖြင့် `PRO` သို့ upgrade လုပ်နိုင်သည်။

## ၂။ Step 05 QA Verification Summary

- `npm run lint`: Pass (0 errors)
- `npm run typecheck`: Pass (0 errors)
- `npm run build` (`next build` standalone): Pass
