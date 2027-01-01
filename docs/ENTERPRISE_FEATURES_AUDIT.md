Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.

# Enterprise Feature Audit — Uptime Monitor vs. Leading Platforms

*(22 Rojab 1448 AH)*

This audit compares the Uptime Monitor platform against five leading enterprise uptime and status-page platforms, documents their collective feature sets, and produces the prioritized gap list this build implements. It is the working contract for the UP-1 enterprise revamp: every gap closed in code references a row in this document.

## 1. Platforms audited

Six platforms were reviewed for their public, enterprise-facing feature sets:

| Platform | Positioning | Notes for this audit |
| --- | --- | --- |
| Better Stack (Better Uptime) | Enterprise incident management + uptime | Strongest incident/post-mortem and on-call story; polished public status pages with subscribers. |
| UptimeRobot | Volume prosumer/pro SMB | Broad monitor-type matrix, generous free tier, plans with monitor limits. |
| StatusCake | Enterprise + SMB monitoring | Deep check types (including transaction/domain/SSL alerts), teams, page speed, maintenance windows. |
| Pingdom (Solarwinds) | Classic enterprise synthetics | Transaction checks, view-sharing/public status, rigorous SLA/Uptime reports. |
| Checkly | API/browser monitoring for DevOps | Code-first checks, private locations, alert channels matrix, CLI/terraform. |
| Instatus | Status-page-first competitor | Fastest status page UX, subscriber management, component groups, incident templates. |

## 2. Collective feature set (what the leaders ship)

### 2.1 Monitoring core
- HTTP(S) checks: status ranges, headers, bodies, follow/no-follow redirects, per-region probes.
- Keyword/content assertions (present / absent) on response bodies.
- TCP/port checks; ping/ICMP; DNS record checks.
- SSL certificate expiry monitoring with lead-time alerts (e.g. 30/14/7 days).
- Heartbeat (dead-man switch) monitors for cron jobs with grace periods.
- Multi-step / transaction checks (Pingdom, Checkly browser checks).
- Check intervals from 30s (UptimeRobot free 5m) down to 10s on paid tiers; private probe locations (Checkly, StatusCake).

### 2.2 Incident lifecycle and alerting
- Automatic incident opening on failure threshold, auto-resolution on recovery, flapping suppression.
- Alert channels: email, webhooks (HMAC-signed), SMS, voice, push (mobile), Slack, Discord, Microsoft Teams, Telegram, PagerDuty/Opsgenie integrations, Zapier.
- Per-channel quiet hours, alert grouping, reminder/re-notify escalation policies.
- On-call schedules and escalations (Better Stack, Pingdom advanced).
- Alert delivery logs with honest success/failure records.

### 2.3 Status pages
- Public status pages on custom domains with per-component status.
- Overall banner states: operational / degraded / partial outage / major outage / maintenance.
- 90-day (and longer) uptime bars per component with hover detail.
- Incident timeline with timestamped updates (investigating / identified / monitoring / resolved).
- Scheduled maintenance windows displayed with countdowns; maintenance suppressed from uptime math.
- Subscriber updates: email/Webhook/RSS subscribe-to-updates with double opt-in.
- Historic uptime percentages (24h/7d/90d) per component.
- Theme-aware pages (light/dark), custom logo/branding.

### 2.4 Reporting and SLA
- Uptime % per day/week/month; p50/p90/p99 latency percentiles.
- SLA reports with targets per monitor and export (CSV/PDF).
- Response-time charts; performance degradation thresholds.

### 2.5 Teamwork, access, and governance
- Multi-user teams with roles (owner/admin/member/read-only) and invitations.
- SSO (SAML/OIDC) on enterprise tiers; 2FA on accounts.
- Audit logs of who changed what.
- Account approval / invitation governance on private instances.

### 2.6 Platform surface
- Public REST API with scoped API keys and rate limits; webhooks outbound.
- Status badges (SVG) embeddable, multiple styles.
- Maintenance windows (recurring and one-off).
- Monetization: plan tiers with monitor/interval limits, billing per month, invoices/receipts, self-serve checkout.
- Marketing site with live-demo widgets and pricing.

## 3. Current state of Uptime Monitor (verified against source, 22 Rojab 1448 AH)

Already implemented and verified in this codebase at audit time:
- Monitor types: http, keyword, tcp, ssl, dns, heartbeat (probe engine with retries, jitter, bounded concurrency, ring buffers).
- Incidents: auto-open/auto-resolve, flapping cool-down suppression, acknowledge, per-monitor dedup.
- Maintenance windows: recurring weekly, alert suppression honored in incident engine.
- Alert channels: email (SMTP), webhook (HMAC-SHA256 signed), telegram; quiet hours; delivery log.
- Status pages: public slug pages, SSE live stream, overall banner, per-monitor bars (30 buckets).
- SLA reports: rolling uptime, per-day breakdown, p50/p90/p99.
- Auth: orgs/users/sessions, scrypt hashes, TOTP 2FA, session management, RBAC (viewer/admin/owner).
- API keys (scoped, rate-limited), public API v1, OpenAPI surface, SSE realtime, kiosk NOC wall, SVG badge, audit log, retention purge, heartbeat dead-man switch, dual-layer store (coslayer bucket default, Supabase optional, honest memory fallback).

## 4. Prioritized gap list (what the leaders have that we did not)

Priority scale: P0 = blocks enterprise adoption; P1 = table stakes for enterprise; P2 = competitive polish.

| # | Gap | Priority | Source platforms | Disposition in this revamp |
| --- | --- | --- | --- | --- |
| G1 | Platform admin plane: separate admin auth (ENV-credentialed), approval queue for new orgs/users, users/orgs/monitors/incidents overview, feature flags, global audit log, broadcast | P0 | (private-instance governance; StatusCake teams, Better Stack org mgmt) | Implemented: `/admin` surface, `ADMIN_EMAIL`/`ADMIN_PASSWORD` env, platform settings collection. |
| G2 | Account approval: new orgs/users start pending; platform admin approves/rejects before platform use | P0 | (governance expectation on private deployments) | Implemented: org/user approval states enforced at the API layer. |
| G3 | Monetization: plan tiers, per-org subscription, secure checkout, invoices/receipts, upgrade/downgrade, renewal hook, admin plan customization | P0 | UptimeRobot, StatusCake, Pingdom, Better Stack | Implemented: 4 seeded tiers, provider-interface billing module, Flutterwave checkout + signature-verified webhook, invoice records. |
| G4 | Incident updates timeline + post-mortems (root cause, resolution notes) on incidents | P1 | Better Stack, Instatus, Pingdom | Implemented: incident updates list + post-mortem field surfaced on status pages and dashboard. |
| G5 | Status page depth: 90-day uptime bars, incident timeline with updates, maintenance windows shown, subscribe-to-updates hook | P1 | Better Stack, Instatus, StatusCake, Pingdom | Implemented in the status page revamp. |
| G6 | Status badge styles and sizes (flat/rounded/plastic, sm/md/lg), cache-safe URLs | P1 | UptimeRobot, Better Stack | Implemented on `/badge`. |
| G7 | Team management: invite members, change roles, remove users | P1 | Better Stack, StatusCake, Pingdom | Implemented: `/api/team` + dashboard UI. |
| G8 | Export: monitors, incidents, probe history (CSV/JSON) | P1 | Pingdom, StatusCake | Implemented: `/api/export/*`. |
| G9 | More alert channel kinds: Slack, Discord, Microsoft Teams, generic JSON webhook already covered | P2 | Better Stack, Checkly, UptimeRobot | Implemented: slack/discord/teams channel types (webhook-format adapters) alongside email/webhook/telegram. |
| G10 | Marketing site: hero, features grid, live-demo status widget, pricing, FAQ, CTA, rich header/footer | P1 | All six | Implemented: public marketing pages. |
| G11 | Onboarding: guided first-run flow (first monitor, alert channel, status page) | P2 | Better Stack, Checkly | Implemented in the dashboard client. |
| G12 | SSL expiry alerting polish: dedicated certificate alert channel hook remains as monitor-driven incident; surfaced in UI with days-left | P2 | UptimeRobot, StatusCake | SSL monitors alert via existing incident pipeline (threshold already configurable); days-left surfaced on cards/detail. |
| G13 | Feature flags (kill-switches for subsystems) admin-managed | P2 | (platform governance) | Implemented in platform settings. |
| G14 | Status-page subscribers with confirmation and notification on incident open/resolve | P2 | Better Stack, Instatus | Implemented: subscriber store + hook wired into incident engine events. |
| G15 | One-off maintenance windows (in addition to recurring weekly) | P2 | StatusCake, Better Stack | Implemented: window kind `once` with explicit start/end ISO times. |

## 5. Track 2-b additions (23 Rojab 1448 AH)

Track 2-b re-benchmarked the same platform set (UptimeRobot, Better Stack, Checkly, Pingdom, Statuspage/Instatus), rebuilt every visual surface on the bespoke "Pine and Paper" design system, and closed the remaining genuinely-missing gaps. Rows below extend section 4's register; full dispositions live in docs/UPTIME-GAPS.md section 3.

| # | Gap | Priority | Source platforms | Disposition in track 2-b |
| --- | --- | --- | --- | --- |
| G16 | Alert re-notify/escalation repeat policies (re-alert while an incident stays open) | P1 | Better Stack, StatusCake, Pingdom | Implemented: per-channel reNotifySec, quiet hours honored, per-incident alert log persisted, deliveries recorded as kind "renotify". |
| G17 | Domain expiry monitoring (whois/RDAP radar) | P1 | UptimeRobot, StatusCake | Implemented: `domain` monitor type over RDAP (HTTPS), day thresholds, registrar metadata, honest errors. |
| G18 | JSON-path body assertions on HTTP checks | P2 | Checkly, Pingdom | Implemented: optional dot-path assertion with expected-substring mode on http/keyword monitors. |
| G19 | Weekly executive digest / scheduled reporting | P2 | Pingdom, Better Stack | Implemented: opt-in per-org Monday digest email (fleet state, per-monitor 24h uptime, 7-day incidents, plan). |
| G20 | Rejection reason + realtime approval notifications | P1 | (private-instance governance) | Implemented: admin reject stores a stated reason surfaced on the waiting room + login error; owner emailed; live SSE to both the org and a new admin realtime channel. |
| G21 | Admin invoice ledger, system health, user password reset, custom plan tiers | P1 | StatusCake org mgmt, self-host norms | Implemented on the platform-admin console (incl. a realtime console refresh channel). |
| G22 | Downgrade scheduling + emailed receipts | P1 | UptimeRobot, Pingdom | Implemented: downgrade-at-period-end (pendingPlanId consumed by the renewal sweep, undoable), receipt email per paid invoice. |
| G23 | Badge formats flat-square + for-the-badge | P2 | shields.io conventions | Implemented beside flat/rounded/plastic + vertical; legacy URLs unchanged; docs/BADGES.md is the reference. |
| G24 | Status page component grouping + RSS feed | P2 | Instatus, Better Stack | Implemented: group headings from monitor groups; RSS 2.0 per page; 90d/30d/7d uptime columns. |
| G25 | Bespoke design system distinct from the previous template look | P0 | (quality bar: Linear/Vercel/Better Stack) | Implemented: "Pine and Paper" tokens, hairline-first surfaces, dotted-grid textures, eyebrow labels, micro-interactions, skeletons, a11y focus rings, reduced-motion, light/dark parity across every surface. |
| G26 | Guided onboarding with alert-email verification and embed step | P2 | Better Stack, Checkly | Implemented: labeled four-step wizard with live progress, test-alert delivery, copyable iframe embed snippet. |

## 6. Out of scope for this revamp (honest remainder)

- SSO/SAML/OIDC federation — requires an IdP and secrets pipeline beyond this box; documented as a future enterprise tier.
- Mobile push/SMS/voice alerting — needs third-party carriers; webhook + telegram + email + Slack/Discord/Teams cover the alert surface.
- Multi-region probe locations — the single-box probe engine keeps one vantage; the monitor engine's design tolerates a future probe-worker fleet.
- Browser/transaction (multi-step) checks — requires headless browser fleet; listed as roadmap.
- Custom domains for status pages — TLS termination sits on the host platform; slug pages are served now.
- PDF SLA exports — CSV/JSON export ships; PDF is roadmap.

Every P0 and P1 gap in section 4 is implemented in this revamp; P2 items are implemented where they fit the zero-dependency discipline and the existing store layer. The honest remainders above are documented rather than faked.

Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
