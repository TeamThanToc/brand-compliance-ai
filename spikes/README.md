# Spikes S1–S8 (throwaway)

Small experiments that answer the questions in `Project_Docs/Architecture.md` §12 before the `docs-v1.0` freeze. This is **not product code**; delete the folder after the results are recorded in the docs.

Only the fictional Nera Finance files are sent to Gemini (ADR-022). Never put real client material here.

## What each spike needs

| Spike | Question | Needs | Script |
|---|---|---|---|
| S1 | 20 MB upload through the Worker to R2, SHA-256 checked by R2, within the Free CPU limit; static assets skip the Worker | Cloudflare account (Free), R2 enabled | `scripts/s1-upload.mjs` |
| S2 | Queue consumer streams R2 → Gemini Files API, three calls, delete; watchdog delayed message; retry delay | Cloudflare + Gemini key | `scripts/s2-score.mjs` |
| S3 | Usable models, time per check, free-tier limits | Gemini key + AI Studio (limits page) | `scripts/s3-gemini.mjs` |
| S4 | Rule extraction from NF-BG v1.0 | Step A: nothing. Step B: Gemini key | `scripts/s4-extract.mjs` |
| S5 | Neon cold start and interactive transactions from a Worker | Cloudflare + Neon (dev project) | `scripts/s5-db.mjs` |
| S6 | A free email sender usable from a Worker | Cloudflare + Brevo account with a verified sender | `scripts/s6-email.mjs` |
| S7 | Files API retention and delete | Gemini key | `scripts/s7-files.mjs` |
| S8 | Better Auth password hashing within the Free CPU limit | Cloudflare | `scripts/s8-hash.mjs` |

## Setup (each person does the sign-ins themselves)

```powershell
cd spikes
npm install
copy .env.example .env          # then fill SPIKE_TOKEN and GEMINI_API_KEY
copy .dev.vars.example .dev.vars # same values, for wrangler dev
```

- **Gemini key:** create one in Google AI Studio and paste it into `.env` and `.dev.vars` yourself. Do not share it in chat.
- **Cloudflare:** `npx wrangler login` (opens the browser), then create the bucket and queue once:
  `npx wrangler r2 bucket create bcai-spikes` and `npx wrangler queues create bcai-spikes-work`,
  then `npx wrangler deploy` and set secrets with `npx wrangler secret put SPIKE_TOKEN` (and `GEMINI_API_KEY`, `DATABASE_URL`, `BREVO_API_KEY`, `BREVO_SENDER`).
- **Neon:** create a project in the console, copy the pooled connection string, then `npx wrangler secret put DATABASE_URL`.

## Running

```powershell
node --env-file=.env scripts/s4-extract.mjs                 # step A, offline
node --env-file=.env scripts/s4-extract.mjs --llm           # step B
node --env-file=.env scripts/s3-gemini.mjs
node --env-file=.env scripts/s7-files.mjs
node --env-file=.env scripts/s1-upload.mjs --base https://bcai-spikes.<account>.workers.dev
node --env-file=.env scripts/s8-hash.mjs   --base https://bcai-spikes.<account>.workers.dev
node --env-file=.env scripts/s2-score.mjs  --base https://bcai-spikes.<account>.workers.dev
node --env-file=.env scripts/s5-db.mjs     --base https://bcai-spikes.<account>.workers.dev --label cold
node --env-file=.env scripts/s6-email.mjs  --base https://bcai-spikes.<account>.workers.dev --to <teammate address>
```

Keep `npx wrangler tail --format json` open during S1, S2 and S8: CPU-limit errors show there. Every script writes its numbers to `results/`.

**Local runs** (`npm run dev`, then `--base http://localhost:8787`) check that the code works, but local mode does not enforce the Free CPU limit, so S1, S2 and S8 only count when run against the deployed Worker.

## Clean-up

`npx wrangler delete`, `npx wrangler r2 bucket delete bcai-spikes` (after emptying it), `npx wrangler queues delete bcai-spikes-work`; delete the Neon spike branch; revoke the spike Gemini key if it was only for this.
