# Step 08 — 時間帯予約カレンダー (JST Time-Slot Calendar), 日本語/English i18n နှင့် 領収書 (適格請求書) PDF Print

ဤအဆင့် (`feat/step-08-calendar-i18n-and-receipt`) တွင် ဂျပန်ဆေးခန်း Reception ဝန်ထမ်းများ နေ့စဉ်လက်တွေ့ အသုံးပြုသော **時間帯予約枠 (Doctor Time-Slot Calendar)**၊ **日本語 / English ဘာသာစကား ၂ မျိုး ပြောင်းလဲမှု**၊ **〒郵便番号 လိပ်စာ အလိုအလျောက်ဖြည့်သွင်းမှု** နှင့် **インボイス制度 ကိုက်ညီသော 領収書 (Receipt) PDF Print** တို့ကို တည်ဆောက်ထားပါသည်။

---

## ၁။ 日本語 / English Bilingual Context နှင့် JST / JPY Formatter (`src/lib/i18n.tsx`, `src/lib/api.ts`)

1. **Zero-Bloat `LocaleProvider`:**
   - Top header တွင် `EN | 日本語` ခလုတ် (`data-testid="locale-ja"`) ထည့်သွင်းထားပြီး နှိပ်လိုက်သည်နှင့် Sidebar menu များ (`ダッシュボード`, `患者台帳`, `予約・受付カレンダー`, `会計・領収書`, `監査ログ`) နှင့် အချိန်ဖော်ပြချက်များကို `ja-JP` (`Asia/Tokyo` JST `UTC+9`) သို့ ချက်ချင်း ပြောင်းလဲပေးသည်။
2. **Multi-Currency Formatting (`formatCents`):**
   - `currency === 'JPY'` ဖြစ်ပါက ဒသမမပါသော ဂျပန်ယန်း (`￥3,000`, `￥16,500`) အဖြစ် `Intl.NumberFormat('ja-JP')` ဖြင့် ပြသပြီး `USD` ဆေးခန်းများအတွက် `$126.00` အဖြစ် အလိုအလျောက် ခွဲခြားပြသသည်။
3. **〒郵便番号 Auto-Fill (`lookupJapanesePostalCode`):**
   - လူနာမှတ်ပုံတင်ရာတွင် `100-0001` ရိုက်ထည့်လိုက်ရုံဖြင့် `東京都千代田区千代田` (Offline Dictionary + ZipCloud API fallback) ကို 住所 အကွက်ထဲသို့ အလိုအလျောက် ဖြည့်ပေးသည်။

---

## ၂။ 時間帯予約カレンダー (30-Min Doctor Slot Grid) နှင့် ၇ ဆင့် 受付 Flow

`apps/frontend/src/app/dashboard/appointments/page.tsx` တွင်—

- **List View (`一覧表示`)** နှင့် **Time-Slot Calendar (`時間帯予約枠 JST`)** ၂ မျိုး ပြောင်းကြည့်နိုင်သည်။
- Calendar view တွင် မနက် `09:00` မှ ညနေ `17:00` အထိ မိနစ် ၃၀ စီ ခွဲထားသော ဆရာဝန်အလိုက် ဇယားကွက် (`○ 空き` vs 予約済 လူနာအမည် + 診察室) ကို ပြသပြီး၊ `○ 空き` အကွက်ကို နှိပ်လိုက်ရုံဖြင့် အပေါ်ရှိ Booking Form တွင် ဆရာဝန်နှင့် အချိန်ကို အလိုအလျောက် ဖြည့်ပေးသည်။
- ဂျပန်ဆေးခန်း Reception လုပ်ငန်းစဉ်အတိုင်း `予約済 (Scheduled)` → `受付 Check In` → `診察中 Consult` → `会計待 Billing` → `完了 Complete` အဆင့်ဆင့် ခလုတ်တစ်ချက်ဖြင့် ပြောင်းလဲနိုင်သည်။

---

## ၃။ 領収書 兼 診療明細書 (適格簡易請求書 / Qualified Invoice Receipt Print)

`apps/frontend/src/app/dashboard/invoices/[id]/receipt/page.tsx` တွင် ဂျပန်နိုင်ငံ အောက်တိုဘာ ၂၀၂၃ မှစတင်ကျင့်သုံးသော **インボイス制度 (Qualified Invoice System)** စံနှုန်းအတိုင်း—

1. **適格請求書発行事業者登録番号 (`登録番号: T1234567890123`)**
2. **患者様氏名 (`山田 太郎 様`)၊ フリガナ နှင့် 診察券番号 (`P-0001`)**
3. **税率別内訳 (အခွန်နှုန်းအလိုက် ခွဲခြားဖော်ပြချက်):**
   - `保険診療` ဖြစ်ပါက `診療費総額 (100%)`, `非課税対象 (30% 窓口負担)`, `消費税額: ￥0`
   - `自由診療` ဖြစ်ပါက `10%対象 (税抜)` နှင့် `内消費税額 (10%)`
4. `@media print` CSS (`globals.css`) ဖြင့် Sidebar နှင့် Header များကို အလိုအလျောက် ဖျောက်ပေးပြီး **印刷 / Save PDF (`window.print()`)** ဖြင့် စာရွက်ထုတ်ခြင်း သို့မဟုတ် PDF သိမ်းဆည်းခြင်း ပြုလုပ်နိုင်သည်။
