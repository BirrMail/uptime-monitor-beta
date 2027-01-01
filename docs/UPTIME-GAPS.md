Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.

# Uptime Monitor — Revamp Gap List and Enterprise Audit Follow-up (22 Rojab 1448 AH)

This document is the working gap register for the Uptime Monitor overhaul track (track U). It records (a) the inventory of the two repositories and their sync state, (b) the gap list found at the start of this track, (c) the collective feature set of six leading enterprise uptime platforms (audit summary — full detail in docs/ENTERPRISE_FEATURES_AUDIT.md), and (d) the disposition of every gap: what this track implemented, what was already present and verified, and what remains honestly out of scope.

## 1. Repository inventory and sync state

| Repository | Account | Role | State at track start |
| --- | --- | --- | --- |
| BirrMail/uptime-monitor-beta | BirrMail account | CANONICAL (more updated, hostless-connected) | 14 commits, UP-1 milestones 1-7 landed (audit, admin plane, approvals, billing, incident updates, status page depth, badges, team, exports, marketing, onboarding, event-loop-safe hashing). |
| ridwanullahh/Uptime-Monitor-Beta | ridwanullahh account | MIRROR (must match canonical at all times) | 2 commits — behind canonical by 12 commits (head 99ad994 is an ancestor of canonical main). |

Sync action taken this track: the mirror was fast-forwarded to canonical main (no divergence existed; mirror had no unique commits). Every subsequent canonical push is followed by a mirror push of the identical tree. The canonical repo takes precedence in any conflict; the mirror is never force-diverged.

## 2. Gap list found at the start of this track (verified against source and live behavior)

Verified ALREADY PRESENT and working (no gap):
- Monitor types http / keyword / tcp / ssl / dns / heartbeat with retries, jitter, bounded concurrency, ring buffers; probe engine scheduled per monitor with pause/resume and per-monitor interval quota by plan.
- Incidents auto-open/auto-resolve with flapping cool-down, acknowledge, timestamped updates, post-mortems; per-monitor dedup.
- Maintenance windows (recurring weekly + one-off) with honest alert suppression and status-page surfacing.
- Alert channels email (SMTP) / webhook (HMAC-SHA256) / telegram / slack / discord / teams with quiet hours + delivery log + test delivery.
- Status pages: public slug pages, SSE live refresh, overall banner, per-monitor 90-day uptime bars, incident timeline with updates, maintenance display, email subscribe hook, theme-aware.
- SLA reports (30/60/90-day rolling, per-day breakdown, p50/p90/p99), CSV/JSON export of monitors, incidents, probe history.
- Auth: orgs/users/sessions with scrypt hashes (async KDF), TOTP 2FA, session management, RBAC owner/admin/viewer, team invitations.
- Platform admin plane at /admin with separate ENV-credentialed auth (ADMIN_EMAIL/ADMIN_PASSWORD, never in DB), approval queue, users/orgs/monitors/incidents overview, plan editor, feature flags, broadcast banner, global audit.
- Account approval gating: new orgs start pending; pending state enforced at the API layer and in the dashboard UI with a recheck loop.
- Monetization: 4 seeded plans (Free/Starter/Growth/Enterprise), provider-interface billing module (Flutterwave first), invoice ledger, signature-verified webhook, transaction double-verification against the gateway, free-tier instant activation, monitor quota enforcement.
- Design system: white light-first, full dark mode, official deep-green palette, hairline borders, rounded surfaces, skeletons, focus rings, responsive.
- Marketing site with live demo widget and dynamically rendered live plan pricing; kiosk NOC wall; SVG badges sm/md/lg x flat/rounded/plastic; OpenAPI; /healthz; 182-assertion smoke suite (all passing at track start and re-run after every change).

Gaps FOUND by this track (each fixed in this revamp unless noted):
- G-U1: Marketing page lacked a "How it works" section (no 3-step explanation), lacked a stats strip (live counts), and lacked a competitive comparison table. Status: IMPLEMENTED this track (interactive sections, live stats, comparison vs the audited platforms).
- G-U2: Badge endpoint supported sizes sm/md/lg and styles flat/rounded/plastic but no VERTICAL orientation variant, and badge URL parameters were not documented anywhere user-visible. Status: IMPLEMENTED this track (orientation=vertical producing a stacked two-line SVG with correct box sizing; badge parameter reference added to the marketing site and docs).
- G-U3: Marketing header/footer were functional but thin (footer had no product surface depth, header lacked a status-page demo link). Status: ENRICHED this track (bigger footer with product/developers/trust/company columns, top status strip link, richer header navigation with dropdown-quality grouping).
- G-U4: No badge documentation surface. Status: ADDED (marketing "Badges" section + docs/BADGES.md reference table).
- G-U5: Flutterwave API egress from some hosting ranges is answered by an anti-abuse challenge page instead of JSON — the checkout path surfaced an honest GATEWAY_ERROR but there was no diagnostic hint. Status: IMPROVED (error mapping recognizes challenge responses; checkout failure message now tells the operator exactly what happened; invoice marked failed honestly). No fake success is ever shown.
- G-U6: Status page "Powered by" footer and overall-banner did not communicate the page's own freshness age in human form beyond seconds counter. Status: POLISHED (banner sub-line shows relative freshness and SSE state; embeddable-friendly with ?embed=1 compact chrome). 

Honest remainders (documented, not faked — unchanged from the enterprise audit):
- SSO/SAML/OIDC federation (needs an IdP + secrets pipeline beyond this box).
- Mobile push/SMS/voice alerting (needs carriers; email+webhook+telegram+slack+discord+teams cover the surface).
- Multi-region probe fleet (single-vantage engine; design tolerates a future worker fleet).
- Browser/transaction (multi-step) checks (needs a headless-browser fleet).
- Custom TLS domains for status pages (TLS termination sits with the host platform).
- PDF SLA export (CSV/JSON ship; PDF is roadmap).

## 3. Enterprise platform audit — collective feature set (summary)

Six platforms were audited via their public feature pages: Better Stack, UptimeRobot, StatusCake, Pingdom (Solarwinds), Checkly, and Instatus. The collective enterprise feature set they ship:

- Monitoring core: HTTP(S) with status ranges and assertions, keyword checks, TCP/port, ping/ICMP, DNS records, SSL certificate expiry with lead-time alerts, heartbeats/dead-man switches, multi-step transactions, 10s-60s intervals, private probe locations.
- Incident lifecycle and alerting: automatic open/resolve, flapping suppression, acknowledgment, alert channels (email, signed webhooks, SMS, voice, push, Slack, Discord, Teams, Telegram, PagerDuty/Opsgenie, Zapier), quiet hours, re-notify/escalation, on-call schedules, delivery logs.
- Status pages: custom domains, per-component states, overall banner, 90-day (and longer) uptime bars, incident timelines with updates, scheduled maintenance with countdowns, subscriber updates (email/RSS/webhook) with double opt-in, historic uptime percentages, light/dark themes, branding.
- Reporting and SLA: uptime % per day/week/month, p50/p90/p99 latency, SLA targets per monitor, CSV/PDF export.
- Teamwork and governance: multi-user teams with roles, invitations, SSO on enterprise tiers, 2FA, audit logs, account approval on private deployments.
- Platform surface: public REST API with scoped rate-limited keys, outbound webhooks, SVG status badges in multiple styles/sizes, maintenance windows, plan-tier monetization with invoices and self-serve checkout, marketing site with live pricing.

Our platform covers the monitoring core (minus ping/ICMP and multi-step transactions), the incident lifecycle (minus SMS/voice/push and PagerDuty), status pages (minus custom TLS domains), SLA reporting (minus PDF), teamwork/governance (minus SSO), and the platform surface including badges and billing. The gap rows G1-G15 in docs/ENTERPRISE_FEATURES_AUDIT.md and G-U1 to G-U6 above record every disposition.

## 4. Verification (this track)

- Full smoke suite re-run after every code change: 182 assertions passing.
- Live browser GUI battle pass: signup → approval gate → platform-admin approve → dashboard → onboarding (monitor + channel + status page) → incident opens on a failing monitor → public status page reflects outage → subscribe → badges at all sizes/styles/orientations → admin plan edit → free-plan activation → webhook signature matrix (reject wrong hash, ignore unknown tx_ref, honest failure on gateway error).
- Deployment: API backend on the alpharidwanullah Hostless 128MB box; frontend served by the same zero-dependency process (it is both — the API backend is the serving process; no Cloudflare Worker ever serves this API). Guardrail honored: API backend never deploys to Cloudflare; nothing frontend-only is deployed to the API box beyond the server's own static assets.

Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
