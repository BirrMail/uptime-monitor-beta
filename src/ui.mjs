// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — HTML shells (22 Rojab 1448 AH, UP-1): dashboard, public
// status pages, kiosk NOC wall, the public marketing site, the platform admin
// console and the billing return page. The heavy lifting (CSS + client JS)
// lives in src/client/* and is served as static assets; these shells mount the
// roots and boot the theme before first paint.
const THEME_BOOT = `(function(){try{var t=localStorage.getItem('um-theme');document.documentElement.dataset.theme=(t==='dark'||t==='light')?t:'light';}catch(e){document.documentElement.dataset.theme='light';}})();`;

const FAVICON = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='3' fill='%23166534'/%3E%3Cpath d='M3 8.5l3 3 7-7' stroke='%23fff' stroke-width='2' fill='none'/%3E%3C/svg%3E`;

// Asset cache-busting: shells append ?v=<content-hash> (ASSET_V from the
// server) so edge and browser caches can never pair a stale client with a
// fresh server after a deploy.
function av(v) { return v ? `?v=${encodeURIComponent(String(v))}` : ''; }

function head({ title, description = 'Enterprise uptime monitoring: probes, incidents, SLA, status pages.', extra = '', v = '' }) {
  const VER = av(v);
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="stylesheet" href="/assets/app.css${av(v)}">
<script>${THEME_BOOT}</script>
<link rel="icon" href="${FAVICON}">${extra}`;
}

export function appHtml(css, js, v = '') {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
${head({ title: 'Uptime Monitor — Dashboard', v })}
</head>
<body>
<div id="app" aria-live="polite"></div>
<div id="toasts" class="toasts" aria-live="assertive"></div>
<div id="overlay-root"></div>
<script src="/assets/app.js${av(v)}" defer></script>
</body>
</html>`;
}

export function statusPageHtml(css, js, v = '') {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
${head({ title: 'Status — Uptime Monitor', v })}
</head>
<body class="public-page">
<div id="status-root"></div>
<script src="/assets/status.js${av(v)}" defer></script>
</body>
</html>`;
}

export function kioskHtml(css, js, v = '') {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
${head({ title: 'Kiosk — Uptime Monitor', v })}
</head>
<body class="kiosk-page">
<div id="kiosk-root"></div>
<script src="/assets/kiosk.js${av(v)}" defer></script>
</body>
</html>`;
}

// ── public marketing site (G10) ───────────────────────────────────────────────
export function marketingHtml(css, js, v = '') {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
${head({ title: 'Uptime Monitor — Enterprise uptime and status pages', description: 'Monitor HTTP, keyword, TCP, SSL, DNS and heartbeat checks. Incidents with updates and post-mortems, 90-day status pages, SLA reports, alerting everywhere, team workflows and transparent pricing.', v })}
</head>
<body class="public-page mk-page">
<header class="mk-header">
  <div class="mk-header-in">
    <a class="logo" href="/"><span class="mark">${MARK_SVG}</span> Uptime Monitor</a>
    <nav class="mk-nav" aria-label="Marketing">
      <a href="#features">Features</a>
      <a href="#pricing">Pricing</a>
      <a href="#faq">FAQ</a>
      <a href="/kiosk" rel="noopener">Kiosk</a>
    </nav>
    <div class="mk-header-cta">
      <button class="btn ghost sm" id="mk-theme" aria-label="Toggle dark mode">theme</button>
      <a class="btn ghost sm" href="/app">Sign in</a>
      <a class="btn sm" href="/app#/monitors">Open dashboard</a>
    </div>
  </div>
</header>

<section class="mk-hero">
  <div class="mk-hero-in">
    <div class="mk-hero-copy">
      <span class="chip green">Enterprise uptime monitoring</span>
      <h1>Know your services are up.<br>Before your users tell you.</h1>
      <p class="mk-lede">Probes every 10-60 seconds across HTTP, keyword, TCP, SSL certificates, DNS records and cron heartbeats. Incidents open and resolve themselves, alert every channel that matters, and publish live status pages your customers trust.</p>
      <div class="mk-hero-cta">
        <a class="btn" href="/app#/monitors">Start monitoring — sign up</a>
        <a class="btn ghost" href="#features">See the feature set</a>
      </div>
      <div class="mk-hero-meta">
        <span>Zero-dependency engine</span><span>·</span><span>Scrypt + TOTP 2FA security</span><span>·</span><span>White-first enterprise UI</span>
      </div>
    </div>
    <div class="mk-hero-demo">
      <div class="card mk-demo-card">
        <div class="mk-demo-head"><b>Live platform status</b><span class="conn-dot" id="mk-demo-dot"></span></div>
        <div id="mk-demo" class="mk-demo-body"><p class="kv">Connecting to the live probe engine…</p></div>
        <p class="copy-hint" style="margin-top:10px">This widget reads the real /api/public/demo endpoint — no mock data.</p>
      </div>
    </div>
  </div>
</section>

<section class="mk-section" id="features">
  <div class="mk-section-in">
    <div class="mk-sec-head">
      <h2>Everything an enterprise reliability team asks for</h2>
      <p>Built as a single zero-dependency Node process — fast to deploy, honest about every state, and complete out of the box.</p>
    </div>
    <div class="mk-features">
      ${[
        ['Probes that behave', 'HTTP status ranges, keyword and inverted-keyword assertions, TCP ports, SSL certificate expiry with day thresholds, DNS record checks (A to TXT), and inbound heartbeat dead-man switches for cron jobs.'],
        ['Incidents that manage themselves', 'Automatic open and resolve, flapping suppression with a cool-down, acknowledgements, timestamped updates (investigating / identified / monitoring / resolved) and full post-mortems.'],
        ['Alerting everywhere', 'Email over SMTP, HMAC-signed webhooks, Telegram, Slack, Discord and Microsoft Teams — each with quiet hours and a complete delivery log.'],
        ['Status pages customers trust', 'Overall banner, per-monitor 90-day uptime bars, incident timelines with updates, scheduled maintenance windows, and an email subscribe hook — all light/dark aware.'],
        ['SLA reporting', 'Rolling 30/60/90-day uptime with per-day breakdowns, p50/p90/p99 latency percentiles, SLA targets per monitor, and CSV/JSON export of monitors, incidents and probe history.'],
        ['Maintenance windows', 'Recurring weekly windows and one-off windows — alerting is suppressed honestly, with the windows surfaced on public status pages.'],
        ['Team workflows', 'Owner / admin / viewer roles, teammate invitations, session management, 2FA on every account and a complete audit log of who changed what.'],
        ['Platform governance', 'New organizations require platform-admin approval; feature flags, broadcast banners and a global audit trail run from a separate env-credentialed admin console.'],
        ['API-first', 'Scoped rate-limited API keys, a public API v1, SSE realtime streams, OpenAPI surface, SVG status badges in three sizes and three styles, and a kiosk NOC wall.'],
      ].map(([t, d]) => `<div class="card mk-feat"><h3>${t}</h3><p class="kv">${d}</p></div>`).join('')}
    </div>
    <div class="mk-types">
      <span class="chip">HTTP</span><span class="chip">Keyword</span><span class="chip">TCP</span><span class="chip">SSL</span><span class="chip">DNS</span><span class="chip">Heartbeat</span>
    </div>
  </div>
</section>

<section class="mk-section mk-alt" id="pricing">
  <div class="mk-section-in">
    <div class="mk-sec-head">
      <h2>Simple, transparent pricing</h2>
      <p>Every plan includes the full monitor suite, incidents, status pages and alerting. Upgrade or downgrade whenever your fleet grows.</p>
    </div>
    <div id="mk-pricing" class="mk-pricing"><p class="kv">Loading live plan catalog…</p></div>
    <p class="copy-hint" style="text-align:center;margin-top:12px">Checkout runs through a secure payment gateway; invoices and receipts are recorded in your dashboard.</p>
  </div>
</section>

<section class="mk-section" id="faq">
  <div class="mk-section-in">
    <div class="mk-sec-head"><h2>Frequently asked questions</h2></div>
    <div class="mk-faq">
      <details><summary>What can be monitored?</summary><p class="kv">HTTP endpoints with expected status ranges, response bodies with keyword (or inverted-keyword) assertions, TCP ports, SSL certificate expiry with day thresholds, DNS records across nine record types, and cron jobs via inbound heartbeat URLs with grace periods.</p></details>
      <details><summary>How fast do incidents alert?</summary><p class="kv">A failed probe (after its configured retries) opens an incident immediately and fans alerts out to every enabled channel. Flapping is suppressed with a cool-down so you never get alert storms, and recurring or one-off maintenance windows suppress alerting honestly.</p></details>
      <details><summary>Are new accounts approved before use?</summary><p class="kv">Yes — new organizations start in a pending state and a platform administrator approves them before monitoring begins. This keeps private deployments governed and clean.</p></details>
      <details><summary>Can my customers follow along?</summary><p class="kv">Public status pages show an overall banner, 90-day uptime bars per monitor, incident timelines with your updates, scheduled maintenance, and a subscribe-by-email hook — in light and dark mode.</p></details>
      <details><summary>Is there an API?</summary><p class="kv">A public API v1 with scoped, rate-limited API keys covers monitors, status and incidents; realtime SSE streams and an OpenAPI document are served by the same process. Everything the dashboard does rides the same API.</p></details>
      <details><summary>How is my data protected?</summary><p class="kv">Passwords use scrypt with per-user salts, sessions are hashed tokens, TOTP secrets and webhook signing keys are encrypted at rest, and the audit log records every mutation. Payment details never touch this platform — checkout happens on the gateway.</p></details>
    </div>
  </div>
</section>

<section class="mk-cta">
  <div class="mk-section-in">
    <h2>Ship reliability, not apologies.</h2>
    <p>Create your organization, get platform approval, and have your first monitor probing within seconds.</p>
    <a class="btn" href="/app#/monitors">Create your first monitor</a>
  </div>
</section>

<footer class="mk-footer">
  <div class="mk-footer-in">
    <div class="mk-foot-brand">
      <a class="logo" href="/"><span class="mark">${MARK_SVG}</span> Uptime Monitor</a>
      <p class="kv">Enterprise uptime monitoring with a zero-dependency probe engine, honest status pages and complete incident workflows.</p>
    </div>
    <div class="mk-foot-col"><h4>Product</h4><a href="#features">Features</a><a href="#pricing">Pricing</a><a href="/app">Dashboard</a><a href="/kiosk">Kiosk wall</a></div>
    <div class="mk-foot-col"><h4>Developers</h4><a href="/openapi.json" target="_blank" rel="noopener">OpenAPI surface</a><a href="/healthz" target="_blank" rel="noopener">Platform health</a><a href="/echo" target="_blank" rel="noopener">Webhook echo</a></div>
    <div class="mk-foot-col"><h4>Trust</h4><a href="#faq">FAQ</a><a href="/app#/settings">Security and 2FA</a><a href="/admin">Platform admin</a></div>
  </div>
  <div class="mk-foot-base">Uptime Monitor — enterprise beta · version served by the zero-dependency engine</div>
</footer>
<script src="/assets/marketing.js${av(v)}" defer></script>
</body>
</html>`;
}

// ── platform admin console (G1) ───────────────────────────────────────────────
export function adminHtml(css, js, configured = true, v = '') {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
${head({ title: 'Platform Admin — Uptime Monitor', description: 'Separate platform administration area.', v })}
</head>
<body class="public-page admin-page">
<div id="admin-root" data-configured="${configured ? '1' : '0'}"></div>
<script src="/assets/admin.js${av(v)}" defer></script>
</body>
</html>`;
}

// ── billing checkout return page (G3) ────────────────────────────────────────
export function billingReturnHtml(css, js, v = '') {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
${head({ title: 'Payment received — Uptime Monitor', v })}
</head>
<body class="public-page">
<main class="auth-wrap">
  <div class="auth-card" style="max-width:460px">
    <div class="logo" style="margin-bottom:12px"><span class="mark">${MARK_SVG}</span> Uptime Monitor</div>
    <h2 style="font-size:20px;margin-bottom:6px">Payment submitted</h2>
    <p class="kv" id="br-msg">Verifying with the payment gateway… your subscription activates the moment the signed webhook confirms the transaction. This page checks automatically.</p>
    <div id="br-state" class="banner info" style="margin-top:14px">waiting for webhook confirmation…</div>
    <div class="form-actions"><a class="btn ghost" href="/app#/billing">Go to billing</a></div>
  </div>
</main>
<script src="/assets/marketing.js${av(v)}" defer></script>
</body>
</html>`;
}

export function notFoundHtml(css, v = '') {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
${head({ title: 'Not found — Uptime Monitor', v })}
</head>
<body class="public-page">
<main class="nf">
  <h1>404</h1>
  <p>That page does not exist on this Uptime Monitor instance.</p>
  <p><a class="btn" href="/">Go to the homepage</a> <a class="btn ghost" href="/app">Open the dashboard</a></p>
</main>
</body>
</html>`;
}

const MARK_SVG = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect width="16" height="16" rx="4" fill="currentColor" opacity=".15"/><path d="M2 9.5l3 3 9-9" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
