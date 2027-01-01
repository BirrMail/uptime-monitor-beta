BISMILLAH AR-RAHMAN AR-RAHEEM. Ash-hadu an laa ilaaha illa-Llah wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. Hasbiyallaahu laa ilaaha illaa Huwa, 'alayhi tawakkaltu wa Huwa Rabbul-'Arshil-'Azeem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.

# Uptime Monitor — 50x Enterprise Build (14 Rojab 1448 AH)
## Core Working Protocol first, nothing before and nothing after

## What landed
- **src/server.mjs** — the zero-dep enterprise server: the REST API (monitors CRUD, incidents, channels, deliveries), the probe engine loop, alert rules, the public status surface, and the dashboard (white light mode FIRST, dark mode support, official green palette, responsive).
- **src/notify.mjs** — alert delivery: email via the Gmail app password (the owner's ONLY email-provider exception — BirrMail is itself a monitored service) + webhooks (raw fetch, 15s budget).
- **src/monitor.mjs** — the probe engine extended: per-monitor add/remove, the onProbe pipeline (probe_results → incidents → alert_deliveries), http/tcp/ssl/keyword checks.
- **src/store.mjs** — the dual plane: the coslayer bucket plane (UPTIME_COSLAYER_* envs, collections ensured by the vendor) DEFAULT + the honest in-memory fallback so the server boots before the bucket connects; the supabase plane stays the documented alternative (UPTIME_SUPABASE_* envs wire into the same seam).

## Envs (all inside the app, none harvested)
- UPTIME_COSLAYER_ENDPOINT / UPTIME_COSLAYER_BUCKET / UPTIME_COSLAYER_AK / UPTIME_COSLAYER_SK — the platform bucket (ready; connect when the box lands).
- UPTIME_GMAIL_USER / UPTIME_GMAIL_APP_PASSWORD — alert email only (the exception documented above).
- Supabase (alternative plane): host, port, db, user and password all live in the SUPABASE_DB env on the deployment (values never recorded in this repository).

## Battle tested
- Boot: /health 200 · monitor created via POST /api/monitors (201) · the list serves it · the engine schedules it. The full box battle happens on the dedicated 256MB hostless box when it is provisioned (the slot currently serves LinkMe by owner directive).

AlhamduLILLAH, ASTAGFIRULLAH, ASTAGFIRULLAH, ALHAMDULILLAH.
