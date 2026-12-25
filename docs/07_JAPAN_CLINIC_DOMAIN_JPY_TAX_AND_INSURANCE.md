# Step 07 — ဂျပန်ဆေးခန်း Domain Logic (JPY, 消費税, 保険診療 vs 自由診療, フリガナ နှင့် Double-Booking Lock)

ဤအဆင့် (`feat/step-07-japan-domain-jpy-insurance`) တွင် ဂျပန်နိုင်ငံရှိ လက်တွေ့ Clinic / 歯科・内科 SaaS စနစ်များတွင် မဖြစ်မနေ လိုအပ်သော ငွေကြေး၊ အခွန်၊ ကျန်းမာရေးအာမခံ တွက်ချက်မှု၊ လူနာမှတ်ပုံတင်နှင့် ဆရာဝန်အချိန်ဇယား ထပ်နေမှု ကာကွယ်ရေး (Double-Booking Prevention) တို့ကို **Zero-Downtime Expand-Contract Schema Migration** ပုံစံဖြင့် တည်ဆောက်ထားပါသည်။

---

## ၁။ Expand-Contract Database Schema ပြောင်းလဲမှုများ (`schema.prisma`)

ရှိပြီးသား `USD` clinics (**Sunrise Dental**, **Metro Heart**) များ လုံးဝ မပျက်စီးစေဘဲ ဂျပန် `JPY` clinic (**さくら東京クリニック**) နှင့် တွဲဖက်အလုပ်လုပ်နိုင်ရန် အောက်ပါ Field နှင့် Model အသစ်များကို ထပ်တိုးခဲ့ပါသည်—

1. **Tenant (ဆေးခန်း အဖွဲ့အစည်း):**
   - `currency`: `"JPY"` သို့မဟုတ် `"USD"` (Stripe API minor-unit စံနှုန်းအတိုင်း `JPY` သည် zero-decimal integer `1 = ¥1` ဖြစ်ပြီး `USD` သည် `100 = $1.00` ဖြစ်သည်)။
   - `qualifiedInvoiceNumber`: ဂျပန် **適格請求書発行事業者登録番号 (インボイス制度)** နံပါတ် (`^T\d{13}$` — ဥပမာ `T1234567890123`)။
   - `timezone`: `"Asia/Tokyo"` (`JST +09:00`)။

2. **Patient (ဂျပန်လူနာ မှတ်တမ်း):**
   - `patientCode` (`診察券番号`): ဆေးခန်းတစ်ခုချင်းစီအလိုက် `@@unique([tenantId, patientCode])` ဖြင့် `P-0001`, `P-0002` အလိုအလျောက် ထုတ်ပေးသည်။
   - `furigana` (`フリガナ`): 全角カタカナ (`/^[ァ-ヶー\s　]+$/`) စစ်ဆေးပြီး `@@index([tenantId, furigana])` composite index ဖြင့် ဂျပန်အမည် အသံထွက်အလိုက် လျင်မြန်စွာ ရှာဖွေ/စီစဉ်နိုင်သည်။
   - `insurerNumber` (`保険者番号` — ဂဏန်း ၈ လုံး) နှင့် `copayRatePercent` (`負担割合` — `10%` 1割, `20%` 2割, `30%` 3割, သို့မဟုတ် `100%` 自費)။
   - `postalCode` (`〒100-0001`) နှင့် `address` (`東京都千代田区...`)။

3. **Appointment (၇ ဆင့် ဂျပန်ဆေးခန်း 受付 Flow နှင့် 診察室):**
   - `roomName` (`診察室1`, `診察室2`) နှင့် `durationMinutes` (`15`, `30`, `45`, `60` မိနစ်)။
   - `AppointmentStatus`:
     - `SCHEDULED` (`予約済` — ကြိုတင်ချိန်းဆိုပြီး)
     - `CHECKED_IN` (`受付済` — ကောင်တာရောက်ရှိပြီး)
     - `IN_CONSULTATION` (`診察中` — ဆရာဝန် စမ်းသပ်နေဆဲ)
     - `AWAITING_PAYMENT` (`会計待ち` — ငွေရှင်းရန် စောင့်ဆိုင်းဆဲ)
     - `COMPLETED` (`完了` — ပြီးစီး)
     - `CANCELLED` (`キャンセル`) / `NO_SHOW` (`無断キャンセル`)

---

## ၂။ 保険診療 (အာမခံ) vs 自由診療 (ကိုယ်ပိုင်ငွေ) အခွန်တွက်ချက်ပုံ (`calculateClinicBilling`)

ဂျပန်နိုင်ငံ ကျန်းမာရေးနှင့် အခွန်ဥပဒေ (国税庁 消費税法) အရ `apps/backend/src/modules/invoices/invoices.routes.ts` တွင် အောက်ပါအတိုင်း တိကျစွာ တွက်ချက်ထားပါသည်—

| ကုသမှုအမျိုးအစား (`CareType`)     | အခွန်နှုန်း (`消費税`)       | လူနာပေးချေရမည့် ပမာဏ တွက်ချက်ပုံ                                                                          | ဥပမာ (`診療費総額 = ¥10,000`)                                     |
| :--------------------------- | :---------------------- | :------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------- |
| **`INSURANCE` (`保険診療`)** | **非課税 (`0%`)**       | `Math.round(grossAmount * copayRatePercent / 100)`                                                | 3割負担 (`30%`) → Subtotal `¥3,000` + Tax `¥0` = **`¥3,000`**     |
| **`SELF_PAY` (`自由診療`)**  | **課税 (`10%` သို့ `8%`)** | `subtotal = grossAmount`၊ `tax = Math.floor(subtotal * taxRate / 100)` (**切り捨て** ဒသမဖြတ်ချစနစ်) | 自費 (`100%`) → Subtotal `¥10,000` + Tax `¥1,000` = **`¥11,000`** |

ထို့အပြင် ဆေးခန်းကောင်တာတွင် ငွေရှင်းသည့် နည်းလမ်း (`PaymentMethod`: `CASH` 現金, `CREDIT_CARD` クレカ, `PAYPAY` QR決済, `STRIPE_ONLINE`) ကို `Invoice` နှင့် `AuditLog` နှစ်ခုလုံးတွင် မှတ်တမ်းတင်ပေးသည်။

---

## ၃။ Pessimistic Locking ဖြင့် Double-Booking ကာကွယ်ခြင်း (`409 TIME_SLOT_CONFLICT`)

လူနာ ၂ ဦးအတွက် တူညီသော ဆရာဝန် (`providerName`) နှင့် တူညီသော အချိန်အပိုင်းအခြား (`scheduledAt` မှ `scheduledAt + durationMinutes`) ကို တစ်ပြိုင်နက် Book လုပ်မိခြင်း မဖြစ်စေရန်—

1. `prisma.$transaction` အတွင်း `SELECT id FROM "Tenant" WHERE id = $1 FOR UPDATE` ဖြင့် Clinic row lock ကို ဦးစွာ ရယူသည်။
2. Active ဖြစ်နေသော (`SCHEDULED`, `CHECKED_IN`, `IN_CONSULTATION`) ချိန်းဆိုမှုများနှင့် အချိန်ထပ်မထပ် (`existingStart < newEnd && existingEnd > newStart`) စစ်ဆေးသည်။
3. အချိန်ထပ်နေပါက `409 TIME_SLOT_CONFLICT` ဖြင့် ချက်ချင်း ပယ်ချပေးပြီး (`COMPLETED` သို့မဟုတ် `CANCELLED` ဖြစ်ပြီးသော အချိန်ဟောင်းများကိုမူ ပြန်လည်နေရာချခွင့်ပြုသည်)။

---

## ၄။ တွေ့ကြုံခဲ့သော ပြဿနာနှင့် ဖြေရှင်းချက် (Troubleshooting Note)

- **Prisma Non-Interactive Migration Warning:** `Patient` table တွင် ရှိပြီးသား row များ၌ `patientCode` (`NULL`) ရှိနေချိန် `@@unique([tenantId, patientCode])` ထည့်ရာတွင် `prisma migrate dev` က interactive confirmation တောင်းခံခဲ့သည်။
- **ဖြေရှင်းချက်:** PostgreSQL တွင် `UNIQUE` index သည် `NULL` တန်ဖိုးများကို duplicate အဖြစ် မသတ်မှတ်သောကြောင့် `prisma migrate diff --from-schema-datasource ... --to-schema-datamodel ... --script` ဖြင့် non-destructive SQL migration ထုတ်ပြီး `prisma migrate deploy` ဖြင့် Data လုံးဝ မဆုံးရှုံးဘဲ အောင်မြင်စွာ Apply လုပ်နိုင်ခဲ့သည်။
- **ESLint `no-irregular-whitespace` (全角スペース `　`):** Katakana Regex တွင် ဂျပန် Full-width space `　` ကို တိုက်ရိုက်ရေးရာ ESLint က irregular whitespace အဖြစ် တားမြစ်ခဲ့သဖြင့် Unicode escape `\u3000` (`/^[ァ-ヶー\s\u3000]+$/`) ဖြင့် ပြောင်းလဲဖြေရှင်းခဲ့သည်။
