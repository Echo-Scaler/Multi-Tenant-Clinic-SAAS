# Antigravity AI Instructions — B2B Multi-Tenant Clinic SaaS

ဤဖိုင်သည် `docs/00` မှ `docs/06` အထိ မြန်မာဘာသာ Specification များနှင့် Enterprise Gitflow (`main` / `develop` / `feature/*`) စည်းမျဉ်းများကို စုစည်းထားသော Master Reference ဖြစ်ပါသည်။

- `main`: Production Release Branch (Step 01 မှ Step 06 အထိ အားလုံး ပြီးစီးပြီး QA Pass ဖြစ်မှ `develop` မှ `--no-ff` ဖြင့် Merge လုပ်မည်)။
- `develop`: Primary Integration Branch (Step တိုင်း၏ Feature Branch များကို CI/QA Pass ဖြစ်ပြီးမှ `--no-ff` ဖြင့် Merge လုပ်မည်)။
- Merged Feature Branches: History ခြေရာခံနိုင်ရန် Branch တိုင်းကို ဖျက်ပစ်ခြင်းမပြုဘဲ ထိန်းသိမ်းထားမည်။
