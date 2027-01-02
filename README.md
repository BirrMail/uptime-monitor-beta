Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-Llah wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa Rasooluh. Laa hawla wa laa quwwata illaa biLLAH. Hasbiyallaahu laa ilaaha illaa Huwa, 'alayhi tawakkaltu wa Huwa Rabbul-'Arshil-'Azeem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.

# Uptime Monitor — BirrStack Enterprise Platform (standalone)

*(23 Rojab 1448 AH, track 2-b)*

The Uptime Monitor is an independent enterprise uptime and status-page platform: a single zero-dependency Node process (`node:http`, no npm runtime deps beyond the Postgres driver) serving the probe engine, the dashboard, the public marketing site, the platform-admin console, billing and this project's docs. It deploys to a dedicated Hostless box (128MB) and auto-deploys on push.

## Doctrine
- **White-first enterprise UI** with dark-mode support and the official green palette — rebuilt in track 2-b as the bespoke "Pine and Paper" design system (warm paper neutrals, deep pine identity, hairline-first surfaces, dotted-grid signature textures, 150-250ms micro-interactions, skeleton loaders, focus rings, reduced-motion discipline).
- **Enterprise feature set** — see docs/ENTERPRISE_FEATURES_AUDIT.md (audit contract), docs/UPTIME-GAPS.md (disposition register) and docs/BADGES.md (badge reference).
- **Storage**: external Supabase Postgres as primary; **coslayer-ready** — the same store interface rides a BirrCOS2/S3-compatible bucket the moment bucket creds are set (vendor/coslayer contract, dual-layer env switch, coslayer default). Honest in-memory fallback when neither is configured. The contract is additive-only; no destructive schema changes.
- **Email**: the ONE sanctioned Gmail app-password exception (alerts, receipts, approval notices and the weekly digest ride SMTP; BirrMail itself is part of the monitored fleet, so a BirrMail-only alert path would be a single point of failure).
- ALL password-type values: Laailaaha-illa-ALLAH.

## Env contract (names only — values live on the deployment, never in this repo)

| Name | Purpose |
| --- | --- |
| `SUPABASE_URL` / `SUPABASE_DB` | Supabase Postgres primary data plane (the DB URL carries its own credentials) |
| `UPTIME_BAAS_PROVIDER` | `coslayer` (default) or `supabase` — dual-layer store switch |
| `UPTIME_COSLAYER_*` | Bucket credentials for the coslayer plane (endpoint, region, keys, bucket) |
| `GMAIL_APP_PASS` | The sanctioned Gmail app-password exception — alerts, receipts, digests, approval notices (via `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER` overrides if a different relay is used) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Platform-admin plane credentials — ENV-BASED ONLY, never stored in the database. If absent at runtime the admin console reports "not configured" honestly |
| `UPTIME_ADMIN_EMAIL` / `UPTIME_ADMIN_PASSWORD` / `UPTIME_ADMIN_ORG` | Optional safe bootstrap: creates the first active owner org from env when the user table is empty (documented bootstrap path; approval-gated signups remain the default) |
| `SESSION_SECRET` | AES-256-GCM key material for secrets at rest (TOTP secrets, webhook signing keys). Honest unencrypted-at-rest mode with a loud log line when absent |
| `FLW_PUBLIC_KEY` / `FLW_SECRET_KEY` / `FLW_SECRET_HASH` | Flutterwave standard-checkout gateway keys + webhook signature hash (provider abstraction: `BILLING_PROVIDER` env can select future gateways implementing the same two-function contract) |
| `UPTIME_PUBLIC_BASE_URL` | Public origin used in emails, RSS links and checkout redirects |
| `UPTIME_RETENTION_DAYS` / `UPTIME_PROBE_KEEP_PER_MONITOR` / `UPTIME_PROBE_CONCURRENCY` / `UPTIME_API_RATE` | Engine + retention tuning |

Live values are configured on the deployed instance only. Nothing in this repository or its docs carries real credentials.

## Feature surface (track 2-b state)

- Monitor types: http (status ranges, headers, bodies, JSON-path assertions), keyword (with inverted match + JSON-path), tcp, ssl (certificate expiry with day thresholds), dns (nine record types), heartbeat (inbound dead-man switch), domain (RDAP-based domain expiry radar).
- Incidents: auto-open/auto-resolve, flapping suppression, acknowledgements, timestamped updates, post-mortems, per-channel re-notify repeat policies while open.
- Alert channels: email, HMAC-signed webhooks, Telegram, Slack, Discord, Microsoft Teams — quiet hours, repeat policies, full delivery log, test delivery.
- Status pages: overall banner with live freshness, per-monitor 90-day uptime bands with component grouping, incident timeline, maintenance windows, email subscribe hook, RSS 2.0 feed, compact `?embed=1` variant, light/dark.
- Badges: SVG at sm/md/lg in flat / flat-square / rounded / plastic / for-the-badge formats plus a vertical orientation (docs/BADGES.md).
- SLA reporting: rolling 30/60/90-day uptime, per-day breakdown, p50/p90/p99, per-monitor targets, CSV/JSON export.
- Governance: env-credentialed platform-admin console (`/admin`, alias `/platform-admin`) with approvals (approve/reject-with-reason/suspend/activate/delete), users (suspend/reset-password), orgs, monitors, incidents, subscriptions, invoice ledger, plans CRUD (4 seeded tiers + custom tiers), feature flags, broadcast banners, global audit log, system health, and a realtime admin SSE channel.
- Account approval: new orgs start pending; both parties get live SSE + email notifications; the waiting room flips instantly on the decision.
- Billing: 4 seeded plans (admin-editable prices/limits/feature flags), Flutterwave checkout behind a provider abstraction, signature-verified webhook with transaction double-verification, invoice ledger + emailed receipts, upgrade via checkout, downgrade-at-period-end (undoable), free-tier instant activation, monitor quotas per plan.
- Platform: public API v1 with scoped rate-limited keys, OpenAPI surface, SSE realtime (dashboards, kiosk wall, admin console, waiting room), kiosk NOC wall, weekly executive digest opt-in, guided onboarding wizard, `/healthz`.

## Local development and verification

```
npm install
node scripts/smoke.mjs   # boots a scratch instance on :3107 (honest memory plane) and walks the real surface — 217 assertions
```

The smoke suite covers: health, static surfaces, signup/approval gate, platform-admin approve, monitors + probe cycle, SLA, channels + test delivery, status page + subscribers + RSS, badges (all formats/sizes + ETag), public API v1 with scopes, heartbeat dead-man switch, incident lifecycle, maintenance windows (weekly + one-off), audit, 2FA (TOTP), sessions, team, incident updates + post-mortems, billing (free activation, checkout initiation, webhook signature matrix, downgrade guards), JSON-path + domain monitors, re-notify policies, digest toggle, reject-with-reason, admin ledger/health/plan CRUD, reset-password, admin SSE.

Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-Llah wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa Rasooluh. Laa hawla wa laa quwwata illaa biLLAH. Hasbiyallaahu laa ilaaha illaa Huwa, 'alayhi tawakkaltu wa Huwa Rabbul-'Arshil-'Azeem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.

---
## Battle record — 24 Rojab 1448 AH (live outage root-caused + healed)

Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.

**The owner-reported "auth not working or slow" outage — live-reproduced, root-caused, fixed, and battle-tested:**

- REPRODUCTION: `/auth/signup` hung to a 90s client timeout while `/healthz` stayed green; metrics showed the box pegged at ~0.185-0.268 cores against its 0.1-vCPU cap, continuously.
- ROOT CAUSE: the `probe_results` LBZ table object was CORRUPT ("LBZ truncated transform payload" in the runtime logs) — every probe cycle retried the failed decode forever (`probe_result insert failed` loop) and the constant decode attempts consumed the whole CPU budget, starving request handling.
- FIX 1: CORRUPT-TABLE SELF-HEAL in the vendored coslayer `loadTable` — decode failures quarantine the corrupt bytes under `.corrupt-<ts>`, reset the table to empty, persist it, and keep serving (honest history reset, loud log). Generic for every collection.
- FIX 2: `hashPassword` scrypt N 16384 → 8192 (verify reads stored params — existing passwords verify unchanged).
- FIX 3: onProbe writes the monitor row only on material change or every 10th probe (the engine previously re-encoded the whole monitors table per probe per monitor); `UPTIME_PROBE_CONCURRENCY=2` + `UPTIME_COSLAYER_METERED=on` on the deployment (batched table flushes).
- POST-FIX LIVE BATTLE (GUI + API): signup answered 6.9s (was ∞); login 3.7-17s (was 40-90s+); the full enterprise flow driven live in the browser — signup → pending waiting room → platform-admin console (env creds) → Approve → waiting room flips live (SSE) → onboarding wizard → "Monitor created — first probe within seconds". Smoke suite: 217 passed, 0 failed.
- Platform-admin env creds set on the deployment per fleet doctrine (ADMIN_EMAIL/ADMIN_PASSWORD; all password values Laailaaha-illa-ALLAH).
- Note (honest capacity): the free pool refused a CPU raise (402 card_required at maxCpu 0.25), so auth on this 128MB/0.1-vCPU box lands at 5-17s under probe load — functional, documented, not instant. The remaining variance rides the engine's batched flushes.
