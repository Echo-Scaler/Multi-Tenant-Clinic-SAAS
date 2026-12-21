# Step 02 — Docker Security Hardening & Performance Tuning

## ၁။ လုပ်ဆောင်ခဲ့သော Infrastructure Hardening များ

1. **Multi-Stage Alpine Builds:**
   - `apps/backend/Dockerfile`: `builder` -> `prod-deps` (`npm ci --omit=dev --workspace=@clinic-saas/backend`) -> `runner` (`node:22-alpine`) အဆင့် ၃ ဆင့်ဖြင့် devDependencies နှင့် Frontend packages များ မပါဝင်စေဘဲ minimal runner တည်ဆောက်ခဲ့သည်။
   - `apps/frontend/Dockerfile`: Next.js `output: 'standalone'` ကို အသုံးပြုပြီး `.next/standalone` နှင့် `.next/static` များကိုသာ runner ထဲသို့ ကူးယူခဲ့သည်။
2. **Non-Root & Read-Only Filesystem:**
   - `backend` တွင် `apiuser` (`uid=1001`)၊ `frontend` တွင် `nextjs` (`uid=1001`) non-root user များဖြင့် run ထားသည်။
   - `docker-compose.yml` နှင့် `docker-compose.prod.yml` တွင် `read_only: true`, `tmpfs: [/tmp]`, `security_opt: [no-new-privileges:true]`, `cap_drop: [ALL]`, `mem_limit: 512m`, `pids_limit: 128` တို့ဖြင့် Hardening လုပ်ထားသည်။
   - `touch /app/test` စမ်းသပ်ရာတွင် `Read-only file system` ဖြင့် ကာကွယ်ထားကြောင်း အတည်ပြုနိုင်ခဲ့သည်။
3. **Private Network & Tuned PostgreSQL / Redis:**
   - `postgres:16-alpine` (`shared_buffers=256MB`, `effective_cache_size=512MB`, `work_mem=8MB`, `max_connections=150`) နှင့် `redis:7-alpine` (`--requirepass`, `--maxmemory 128mb`, `--maxmemory-policy allkeys-lru`, `--appendonly yes`) တို့ကို `backend_private_net (internal: true)` ထဲတွင် သီးသန့်ခွဲထားသည်။

## ၂။ တွေ့ကြုံခဲ့သော Error နှင့် ဖြေရှင်းချက် (Troubleshooting Log)

- **Error 1 — Frontend Healthcheck IPv6 Connection Refused:** `wget http://localhost:3000/api/health` သည် Alpine container ထဲတွင် `[::1]:3000` (IPv6) သို့ ချိတ်ဆက်ရာ Next.js `HOSTNAME="0.0.0.0"` (IPv4) နှင့် မကိုက်ညီဘဲ `unhealthy` ဖြစ်ခဲ့သည်။
  - **Solution (`fix(docker): ...`):** Dockerfile `HEALTHCHECK` များကို `http://127.0.0.1:3000/api/health` နှင့် `http://127.0.0.1:4000/health` သို့ ပြောင်းလဲခဲ့ရာ container ၄ လုံးလုံး `(healthy)` ဖြစ်လာခဲ့သည်။
- **Error 2 — Root `npm prune --omit=dev` Image Bloat (702MB):** Monorepo root တွင် `npm prune --omit=dev` run ရာတွင် Frontend ၏ `next`/`react` packages များပါ backend image ထဲ ဝင်လာခဲ့သည်။
  - **Solution:** `apps/backend/Dockerfile` တွင် သီးသန့် `prod-deps` stage (`npm ci --omit=dev --workspace=@clinic-saas/backend --ignore-scripts`) ခွဲထုတ်ခဲ့ရာ image content size ကို 702MB မှ 255MB သို့ ပြန်လည်လျှော့ချနိုင်ခဲ့သည်။
