# Step 09 — ဂျပန် APPI / 3省2ガイドライン Audit Log CSV Export, Redis LINE Reminder Worker နှင့် RFC 6238 TOTP 2FA

ဤအဆင့် (`feat/step-09-audit-worker-and-totp-2fa`) တွင် ဂျပန်နိုင်ငံ ဆေးဘက်ဆိုင်ရာ အချက်အလက် လုံခြုံရေး စံနှုန်းများဖြစ်သည့် **個人情報保護法 (APPI)** နှင့် **医療情報システムの安全管理に関するガイドライン (3省2ガイドライン)** တို့နှင့်အညီ Enterprise Security နှင့် Background Operations များကို တည်ဆောက်ထားပါသည်။

---

## ၁။ Zero-CVE Native RFC 6238 TOTP 2FA (`apps/backend/src/utils/totp.ts`)

1. **Supply-Chain Security အရ Native `node:crypto` အသုံးပြုခြင်း:**
   - ပြင်ပ third-party TOTP npm package များမသုံးဘဲ Node.js ၏ built-in `crypto.createHmac('sha1', ...)` နှင့် RFC 6238 (30-second time step, 6-digit dynamic truncation) ကို တိုက်ရိုက် တည်ဆောက်ထားသောကြောင့် Google Authenticator, Microsoft Authenticator, Authy တို့နှင့် 100% ချိတ်ဆက်နိုင်ပြီး Trivy scan တွင် `0 CRITICAL` ကို ထိန်းသိမ်းထားသည်။
2. **AES-256-GCM Secret Encryption & Constant-Time Check:**
   - User ၏ Base32 TOTP secret ကို Database တွင် plain-text မသိမ်းဘဲ `AES-256-GCM` (`iv:authTag:ciphertext`) ဖြင့် Encrypt လုပ်သိမ်းဆည်းထားပြီး Code တိုက်ဆိုင်စစ်ဆေးရာတွင် `crypto.timingSafeEqual` ကို သုံးထားသည်။
3. **Login Challenge Flow:**
   - `2FA` ဖွင့်ထားသော အကောင့်များသည် Email/Password မှန်ကန်သည့်တိုင် `HttpOnly` session cookie ချက်ချင်း မရရှိသေးဘဲ ၅ မိနစ်သက်တမ်းရှိ `challengeToken` သာ ရရှိမည်ဖြစ်ပြီး `/api/v1/auth/2fa/verify-login` တွင် ဂဏန်း ၆ လုံး မှန်ကန်မှသာ Session စတင်ပေးသည်။

---

## ၂။ Redis LINE / Email Reminder Queue & Background Worker (`reminderWorker.ts`)

ဂျပန်ဆေးခန်းများတွင် 無断キャンセル (No-Show) လျှော့ချရန် လူနာများထံ LINE Official Account သို့မဟုတ် Email ဖြင့် ကြိုတင်သတိပေးစာ (`【さくら東京クリニック】ご予約リマインド...`) ပေးပို့သည့် စနစ်ကို **Transactional Outbox + Redis Queue** ပုံစံဖြင့် တည်ဆောက်ထားသည်—

1. `enqueueUpcomingReminders`: လာမည့် ၇၂ နာရီအတွင်း `SCHEDULED` ဖြစ်နေသော ချိန်းဆိုမှုများကို ရှာဖွေပြီး `ReminderJob` (`appointmentId @unique` — duplicate မပို့မိစေရန် idempotent ဖြစ်သည်) သိမ်းဆည်းကာ Redis `queue:clinic:reminders` (`LPUSH`) သို့ ထည့်သွင်းသည်။
2. `processPendingReminderBatch`: Redis `RPOP` (သို့မဟုတ် Redis ခေတ္တပြတ်တောက်ပါက PostgreSQL `PENDING` fallback) မှ Job များကို ထုတ်ယူပေးပို့ပြီး `SENT` အဖြစ် မှတ်တမ်းတင်ကာ အမှားတက်ပါက `attempts < 3` အထိ Retry ပြန်လုပ်ပေးသည်။
3. `server.ts` တွင် `SIGTERM` / `SIGINT` ရရှိပါက `stopReminderWorker()` ဖြင့် Graceful Shutdown ပြုလုပ်ပေးသည်။

---

## ၃။ APPI / 3省2ガイドライン Audit Log Viewer & UTF-8 BOM CSV Export (`audit.routes.ts`)

1. **Owner-Only Access Control:** `/api/v1/audit-logs` နှင့် `/dashboard/audit-logs` ကို ဆေးခန်းပိုင်ရှင် (`OWNER`) တစ်ဦးတည်းသာ ကြည့်ရှု/Export ထုတ်ခွင့်ရှိသည်။
2. **Excel 文字化け ကာကွယ်သော UTF-8 BOM (`\uFEFF`) နှင့် CSV Injection Defense:**
   - ဂျပန်ရုံးသုံး Microsoft Excel တွင် UTF-8 CSV ဖိုင်ဖွင့်ရာ၌ ဂျပန်စာလုံးများ ပျက်ခြင်း (文字化け) မဖြစ်စေရန် `\uFEFF` BOM byte ကို ရှေ့ဆုံးမှ ထည့်သွင်းပေးထားသည်။
   - Cell တန်ဖိုးများ `=`, `+`, `-`, `@` ဖြင့် စတင်နေပါက `'` prefix ခံပေးခြင်းဖြင့် OWASP CSV Formula Injection ရန်မှ ကာကွယ်ထားသည်။

---

## ၄။ Full-Stack QA စမ်းသပ်မှုရလဒ်များနှင့် ဖြေရှင်းခဲ့သော Error များ (Troubleshooting Log)

1. **Playwright E2E Double-Booking Slot Collision (`409 TIME_SLOT_CONFLICT`):**
   - **ဖြစ်ပွားပုံ:** `clinic-saas.spec.ts` Test 3 တွင် 25 ခုမြောက် Appointment (`Dr. Aye Chan`) ကို Book လုပ်ပြီး ၁ စက္ကန့်အတွင်း Stripe `PRO` သို့ Upgrade လုပ်ကာ 26 ခုမြောက် Appointment ကို တူညီသော ဆရာဝန် (`Dr. Aye Chan`) နှင့် တူညီသော အချိန် (`defaultScheduledLocal`) ဖြင့် ထပ်မံ Book လုပ်ရာ Step 07 ၏ Double-Booking Lock က `409 TIME_SLOT_CONFLICT` ဖြင့် မှန်ကန်စွာ တားဆီးခဲ့သည်။
   - **ဖြေရှင်းချက် (`fix/e2e-slot-conflict-and-ci-seed`):** E2E test တွင် တူညီသော ဆရာဝန်/အချိန်ထပ်ပါက Conflict Alert ပြသကြောင်း ဦးစွာ စစ်ဆေးပြီးနောက်၊ ဒုတိယဆရာဝန် (`Dr. Thura`) သို့ ပြောင်းလဲ Book လုပ်ခြင်းဖြင့် Double-Booking Guard နှင့် PRO Quota Unlock နှစ်ခုလုံးကို E2E အဆင့်ထိ အတည်ပြုနိုင်ခဲ့သည် (`4/4 passed`)။
2. **Hardened Production Container Seed (`node dist/seed.js`):**
   - Trivy CVE ကာကွယ်ရန် Production runner image မှ `npm`/`npx` ကို ဖယ်ရှားထားသောကြောင့် `src/seed.ts` ကို `dist/seed.js` အဖြစ် Compile ထည့်သွင်းပေးခဲ့ရာ CI/CD Docker Compose stack အတွင်း `docker compose exec -T backend node dist/seed.js` ဖြင့် DevDependencies မလိုဘဲ တိုက်ရိုက် Seed လုပ်နိုင်ခဲ့သည်။
