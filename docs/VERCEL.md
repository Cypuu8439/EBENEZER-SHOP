# Deploy EBENEZER SHOP on Vercel

1. Import repo/zip folder in Vercel (framework: Other, root = project folder).
2. Environment Variables (Production): SESSION_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD, ADMIN_NAME, PAYHOST_API_KEY, PAYHOST_API_SECRET, PAYHOST_PAYMENT_ACCOUNT_ID, PAYHOST_API_BASE=https://pay.payhost.eu.cc
3. Deploy. `vercel.json` routes all traffic to `api/index.js`; static files in `public/` are served by Express.

## Database warning (important)
Local/panel uses SQLite file `data/ebenezer-shop.db` (persistent).
Vercel serverless filesystem is ephemeral: DB defaults to `/tmp/ebenezer-shop.db`, so data can reset on redeploy/cold start.
For permanent Vercel production, connect a persistent database (e.g. Turso/libSQL or Postgres) before relying on it for real shop records. Panel deployment remains persistent.
