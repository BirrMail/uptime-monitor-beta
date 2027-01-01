Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.

# Uptime Monitor — Revamp Gap List and Enterprise Audit Follow-up (updated 23 Rojab 1448 AH, track 2-b)

This document is the working gap register for the Uptime Monitor overhaul tracks (track U = UP-1, track 2-b = the complete bespoke UI/UX revamp + feature gap closure + billing + platform admin + approval flow). It records (a) the inventory of the repositories and their sync state, (b) the gap list found at the start of each track, (c) the collective feature set of six leading enterprise uptime platforms (audit summary — full detail in docs/ENTERPRISE_FEATURES_AUDIT.md), and (d) the disposition of every gap: what each track implemented, what was already present and verified, and what remains honestly out of scope.

## 1. Repository inventory and sync state

| Repository | Account | Role | State |
| --- | --- | --- | --- |
| BirrMail/uptime-monitor-beta | BirrMail account | CANONICAL (hostless-connected, auto-deploys on push) | UP-1 milestones 1-7 landed, then track 2-b milestones 1-6 (design system, marketing revamp, status page + badges + admin revamp, feature gap closure, onboarding + billing depth, docs + verification). Every 2-b push kept the smoke suite green (182 assertions at track start, 217 at track end). |
| ridwanullahh/Uptime-Mirror (Uptime-Monitor-Beta) | ridwanullahh account | MIRROR (must match canonical at all times) | Synced to canonical main at the end of track 2-b (identical tree; canonical takes precedence in any conflict; the mirror is never force-diverged). |

## 2. Gap list found at the start of track U (verified against source and live behavior)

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
- Marketing site with live demo widget and dynamically rendered live plan pricing; kiosk NOC wall; SVG badges sm/md/lg x flat/rounded/plastic; OpenAPI; /healthz; smoke suite (all passing at track start and re-run after every change).

Gaps FOUND and FIXED by track U (UP-1):
- G-U1: Marketing page lacked a "How it works" section, stats strip and comparison table. Status: IMPLEMENTED.
- G-U2: Badge endpoint lacked a vertical orientation variant and had no user-visible parameter documentation. Status: IMPLEMENTED (vertical orientation + reference).
- G-U3: Marketing header/footer thin. Status: ENRICHED.
- G-U4: No badge documentation surface. Status: ADDED (marketing "Badges" section + docs/BADGES.md reference table).
- G-U5: Flutterwave API egress answered by an anti-abuse challenge page in some ranges — checkout surfaced an honest GATEWAY_ERROR but with no diagnostic hint. Status: IMPROVED (error mapping recognizes challenge responses; no fake success ever shown).
- G-U6: Status page freshness communication thin. Status: POLISHED.

## 3. Track 2-b: benchmark audit and new gap register (23 Rojab 1448 AH)

Track 2-b re-benchmarked the platform against five leading platforms — UptimeRobot, Better Stack, Checkly, Pingdom and Statuspage/Instatus — and against the current codebase, then rebuilt the entire visual surface and closed the genuinely missing high-value features. Every item below is verified by the extended smoke suite (217 assertions).

### 3.1 UI/UX complete bespoke revamp (scope A)
- G-2b-A1: The entire visual surface shared one generic template look; the task demanded a distinct identity at Linear/Vercel/Better Stack quality. Status: REBUILT — the "Pine and Paper" design system: new token set (warm paper neutrals, deep pine green, 16px radii, hairline-first shadows), gradient brand hairline on every sticky header, dotted-grid signature textures (hero, auth side panel, CTA, waiting room), eyebrow section labels, redesigned buttons/inputs/tables/chips/pills/banners, skeleton loaders, focus-visible rings, 150-250ms micro-interactions, reduced-motion discipline, light/dark parity. Surfaces: dashboard shell + sidebar + org footer, all dashboard views, auth (two-panel with brand side panel), waiting room, onboarding wizard, marketing site, public status pages, kiosk wall, platform-admin console, docs pages, billing return, 404.

### 3.2 Marketing (scope B)
- G-2b-B1: No mobile menu (nav simply hid on small screens). Status: FIXED — hamburger toggle with aria-expanded and auto-close.
- G-2b-B2: Footer lacked depth. Status: FIVE-column mega footer with brand column and product/developers/trust/billing sections.
- G-2b-B3: Pricing must render dynamically from admin-configured plans (4 seeded defaults, admin-customizable prices and per-plan feature access/visibility). Status: VERIFIED + REFINED copy (the live catalog already rode /api/public/plans; the pricing section now states this explicitly and the FAQ documents it).

### 3.3 Public status page (scope C)
- G-2b-C1: Monitors rendered as one flat list. Status: COMPONENT GROUPS — monitors sharing a group render under group headings.
- G-2b-C2: Bands lacked tiers and multi-window uptime. Status: 90-day bands with u100/u99/u95 color tiers plus 90d/30d/7d percentages per monitor.
- G-2b-C3: No RSS. Status: RSS 2.0 feed per page at /status/<slug>/feed.xml (incident history).
- G-2b-C4: Freshness only shown in the footer. Status: banner carries a live freshness sub-line; ?embed=1 compact variant preserved end-to-end.

### 3.4 Status badges (scope D)
- G-2b-D1: Formats were flat/rounded/plastic only. Status: ADDED flat-square (sharp, unglossed, shields convention) and for-the-badge (tall, uppercase, letter-spaced showpiece) beside the legacy trio — every old URL renders exactly as before. Sizes sm/md/lg and the vertical orientation all compose with the new formats. docs/BADGES.md rewritten as the full parameter reference; dashboard badge preview and marketing demo updated.

### 3.5 Enterprise feature gap closure (scope E) — benchmark-driven
- G-2b-E1: No alert re-notify/escalation repeat policy (Better Stack/StatusCake have reminder loops). Status: IMPLEMENTED — per-channel reNotifySec (0-86400): while an incident stays open, due channels re-receive the down alert on their own schedule; quiet hours still apply; the per-channel last-alert log persists on the incident (survives restarts); deliveries logged as kind "renotify".
- G-2b-E2: No domain expiry monitors (UptimeRobot/StatusCake ship domain/whois radar). Status: IMPLEMENTED — new `domain` monitor type riding RDAP over HTTPS (registry-authoritative; no whois sockets, no dependencies), with day thresholds, registrar metadata surfaced on probes, and honest errors when a registry carries no expiration event.
- G-2b-E3: No JSON-path assertions (Checkly/Pingdom assert on API bodies). Status: IMPLEMENTED — optional dot-path assertion on http/keyword monitors resolving into the parsed body, with an expected-substring mode and honest errors (body not JSON / path missing / mismatch).
- G-2b-E4: No weekly executive reporting (Pingdom/Better Stack deliver scheduled reports). Status: IMPLEMENTED — opt-in per-org weekly digest emailed Mondays: fleet state, per-monitor rolling 24h uptime, 7-day incident counts, current plan; honest skip when SMTP is unconfigured.
- G-2b-E5: Approval flow lacked teeth (no rejection reason, no live notifications). Status: IMPLEMENTED — admin reject carries a stated reason stored on the org, surfaced on the waiting room and in the ORG_REJECTED login error; owner emailed on approve/reject/suspend/activate (best-effort); both parties get realtime SSE — a new /api/admin/rt channel for every open console plus org events on the existing hub (the waiting room flips instantly without waiting for its 20s poll).
- G-2b-E6: Admin plane thin spots: no invoice ledger view, no system health view, no password reset, no custom plan tiers. Status: IMPLEMENTED — invoices tab (platform-wide ledger), health tab (store reachability, engine detail, gateway/mail configuration, env-name contract — values never displayed), user reset-password (standard platform access phrase, all sessions revoked, never logged), full plans CRUD (custom tiers creatable/deletable while unused; the 4 seeded defaults remain admin-editable prices + feature flags).
- G-2b-E7: Billing lacked downgrade semantics and receipts (UptimeRobot/Pingdom offer scheduled plan changes; receipts are table stakes). Status: IMPLEMENTED — downgrade-at-period-end via pendingPlanId (consumed by the renewal sweep so the next period bills the cheaper tier), undoable, with the pending change visible in /api/billing and the admin subscriptions view; upgrades remain checkout-immediate; paid invoices trigger a best-effort plain-text receipt email and the ledger stays the source of truth.
- G-2b-E8: Onboarding was a bare 3-step form. Status: IMPLEMENTED — labeled four-step wizard (Monitor, Alerts, Status page, Embed) with live progress bar, in-place test-alert delivery to verify the alert email path, and a one-click copyable compact iframe embed snippet.
- G-2b-E9: Auth screens were plain centered forms. Status: REBUILT — two-panel layout with a brand narrative panel (dotted texture, feature checklist) beside the form, distinct signin/signup headings, inline OTP reveal.

Already present and verified against the benchmark set (no work needed): per-monitor intervals, retry policies (0-3 attempts), until-healthy recovery semantics (auto-resolve + flapping cool-down), SSL/certificate expiry monitoring with lead-time alerts, cron/heartbeat dead-man switches, maintenance windows (recurring + one-off), monitor groups/tags with filters, webhook+Slack+Discord+Teams+Telegram+Email channels, SLA SLO thresholds per monitor (slaTargetPct with pass/fail evaluation), API keys with scopes, 2FA/TOTP, 90-day status history, incident post-mortems, audit log, OpenAPI, rate limiting.

Honest remainders (documented, not faked — carried forward from the enterprise audit):
- SSO/SAML/OIDC federation (needs an IdP + secrets pipeline beyond this box).
- Mobile push/SMS/voice alerting (needs carriers; email+webhook+telegram+slack+discord+teams cover the surface).
- Multi-region probe fleet (single-vantage engine; design tolerates a future worker fleet).
- Browser/transaction (multi-step) checks (needs a headless-browser fleet).
- Custom TLS domains for status pages (TLS termination sits with the host platform).
- PDF SLA export (CSV/JSON ship; PDF is roadmap).

## 4. Verification (track 2-b)

- Full smoke suite re-run after every code change and before every push: 217 assertions passing (up from 182 at track start). New coverage: admin approval gate (pre-existing), plans CRUD (create/patch/delete), badge sizes and the flat-square/for-the-badge formats with ETag revalidation, checkout initiation (honest 502 GATEWAY_ERROR + failed invoice), webhook signature matrix (unsigned, wrong hash, correct hash + unknown tx_ref, correct hash + double-verification), upgrade/downgrade guards (NOT_A_DOWNGRADE from the free tier, unknown plan 404, downgrade-at-period-end recorded), JSON-path probe, domain monitor validation, re-notify policy validation, digest toggle, reject-with-reason end-to-end (including the login error carrying the reason), admin invoice ledger + health + SSE hello + reset-password, and the /platform-admin alias.
- Deployment: the API backend serves the frontend from the same zero-dependency process on the alpharidwanullah Hostless 128MB box (auto-deploys on push). Guardrail honored: nothing frontend-only is deployed anywhere else.
- Live verification after the final push: the public homepage, dashboard shell, status page and admin console HTML were fetched from the live URL and checked for the new design-system markers.

Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
