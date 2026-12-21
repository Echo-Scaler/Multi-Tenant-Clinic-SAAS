# Step 01 — Enterprise Gitflow & Monorepo Initial Setup

## ၁။ လုပ်ဆောင်ခဲ့သော အဆင့်များ

1. `main` branch ကို `.gitignore` baseline ဖြင့် စတင်တည်ဆောက်ခဲ့သည် (`chore(release): initial production main baseline`)။
2. `main` မှ `develop` branch ခွဲထုတ်ပြီး Step 01 အတွက် `chore/step-01-monorepo-init` branch ကို ဖန်တီးခဲ့သည်။
3. Root `package.json` တွင် npm workspaces (`apps/backend`, `apps/frontend`), `tsconfig.base.json`, ESLint 9 flat config နှင့် Prettier တို့ကို ချိတ်ဆက်ခဲ့သည်။
4. `apps/backend` (`/health` Express + Pino bootstrap) နှင့် `apps/frontend` (`output: 'standalone'` + `/api/health` Next.js 15 bootstrap) တို့ကို စတင်တည်ဆောက်ခဲ့သည်။
5. `.husky/pre-commit` hook ဖြင့် commit တင်တိုင်း `lint-staged` နှင့် `npm run typecheck` အလိုအလျောက် စစ်ဆေးစေခဲ့သည်။

## ၂။ တွေ့ကြုံခဲ့သော Error နှင့် ဖြေရှင်းချက် (Troubleshooting Log)

- **Error (TS5110):** `apps/backend/tsconfig.json` တွင် `"module": "CommonJS"` နှင့် `"moduleResolution": "NodeNext"` တွဲသုံးမိရာ `npm run typecheck` တွင် `error TS5110: Option 'module' must be set to 'NodeNext' when option 'moduleResolution' is set to 'NodeNext'` တက်ခဲ့သည်။
- **Solution (`fix(tsconfig): ...`):** `apps/backend/tsconfig.json` တွင် `"module": "NodeNext"` သို့ ပြောင်းလဲသတ်မှတ်ပြီး `npm run typecheck` နှင့် `npm run lint` 0 errors ဖြင့် ပြန်လည်အောင်မြင်ခဲ့သည်။
- **Windows PowerShell ExecutionPolicy:** Host ပေါ်တွင် `npm.ps1` script execution ပိတ်ထားသဖြင့် `npm.cmd` ကို တိုက်ရိုက်ခေါ်၍ workspace install/verify ပြုလုပ်ခဲ့သည်။

## ၃။ Step 01 QA Verification Summary

- `npm run typecheck`: Pass (Backend & Frontend 0 errors)
- `npm run lint`: Pass (0 errors)
- Husky `.husky/pre-commit` configured and verified.
