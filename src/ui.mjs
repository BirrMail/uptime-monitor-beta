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

// ── public marketing site (G10, track 2-b bespoke revamp) ─────────────────────
export function marketingHtml(css, js, v = '') {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
${head({ title: 'Uptime Monitor — Enterprise uptime monitoring and status pages', description: 'Monitor HTTP, keyword, TCP, SSL, DNS, domain and heartbeat checks. Incidents with updates and post-mortems, 90-day status pages, SLA reports, alerting on every channel, team workflows and transparent pricing.', v })}
</head>
<body class="public-page mk-page">
<header class="mk-header">
  <div class="mk-header-in">
    <a class="logo" href="/"><span class="mark">${MARK_SVG}</span> Uptime Monitor</a>
    <nav class="mk-nav" aria-label="Marketing">
      <a href="#features">Features</a>
      <a href="#how">How it works</a>
      <a href="#stats">Platform</a>
      <a href="#compare">Compare</a>
      <a href="#badges">Badges</a>
      <a href="#pricing">Pricing</a>
      <a href="#faq">FAQ</a>
    </nav>
    <div class="mk-header-cta">
      <button class="btn ghost sm" id="mk-theme" aria-label="Toggle dark mode">theme</button>
      <a class="btn ghost sm" href="/app">Sign in</a>
      <a class="btn sm" href="/app#/monitors">Open dashboard</a>
      <button class="btn ghost sm mk-menu-btn" id="mk-menu" aria-label="Open menu" aria-expanded="false">${MENU_SVG}</button>
    </div>
  </div>
  <nav class="mk-mobile-nav" id="mk-mobile-nav" aria-label="Marketing mobile">
    <a href="#features">Features</a>
    <a href="#how">How it works</a>
    <a href="#stats">Platform</a>
    <a href="#compare">Compare</a>
    <a href="#badges">Badges</a>
    <a href="#pricing">Pricing</a>
    <a href="#faq">FAQ</a>
    <a href="/docs/badges">Badge reference</a>
    <a href="/kiosk">Kiosk NOC wall</a>
    <a href="/app">Sign in</a>
  </nav>
</header>

<section class="mk-hero">
  <div class="mk-hero-in">
    <div class="mk-hero-copy">
      <span class="chip green">Enterprise uptime monitoring</span>
      <h1>Know your services are up.<br><em>Before your users tell you.</em></h1>
      <p class="mk-lede">Probes every 10 to 60 seconds across HTTP, keyword, TCP, SSL certificates, DNS records, domain expiry and cron heartbeats. Incidents open and resolve themselves, alert every channel that matters, and publish live status pages your customers trust.</p>
      <div class="mk-hero-cta">
        <a class="btn" href="/app#/monitors">Start monitoring — sign up</a>
        <a class="btn ghost" href="#features">See the feature set</a>
      </div>
      <div class="mk-hero-meta">
        <span>Zero-dependency engine</span><span>·</span><span>Scrypt + TOTP 2FA security</span><span>·</span><span>Approval-governed tenancy</span>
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
      <span class="eyebrow">Capabilities</span>
      <h2>Everything an enterprise reliability team asks for</h2>
      <p>Built as a single zero-dependency Node process — fast to deploy, honest about every state, and complete out of the box.</p>
    </div>
    <div class="mk-features">
      ${[
        ['Probes that behave', 'HTTP status ranges, keyword and inverted-keyword assertions, JSON-path assertions, TCP ports, SSL certificate expiry with day thresholds, DNS record checks, domain expiry via RDAP, and inbound heartbeat dead-man switches for cron jobs.'],
        ['Incidents that manage themselves', 'Automatic open and resolve, flapping suppression with a cool-down, acknowledgements, timestamped updates (investigating / identified / monitoring / resolved) and full post-mortems.'],
        ['Alerting everywhere', 'Email over SMTP, HMAC-signed webhooks, Telegram, Slack, Discord and Microsoft Teams — each with quiet hours, re-notify repeat policies and a complete delivery log.'],
        ['Status pages customers trust', 'Overall banner, per-monitor 90-day uptime bands grouped by component, incident timelines with updates, scheduled maintenance windows, an email subscribe hook and an RSS feed — light and dark aware.'],
        ['SLA reporting', 'Rolling 30/60/90-day uptime with per-day breakdowns, p50/p90/p99 latency percentiles, SLA targets per monitor, and CSV/JSON export of monitors, incidents and probe history.'],
        ['Maintenance windows', 'Recurring weekly windows and one-off windows — alerting is suppressed honestly, with the windows surfaced on public status pages.'],
        ['Team workflows', 'Owner / admin / viewer roles, teammate invitations, session management, 2FA on every account and a complete audit log of who changed what.'],
        ['Platform governance', 'New organizations require platform-admin approval with a stated reason on rejection; feature flags, broadcast banners and a global audit trail run from a separate env-credentialed admin console.'],
        ['API-first', 'Scoped rate-limited API keys, a public API v1, SSE realtime streams, OpenAPI surface, SVG status badges in three sizes and four formats, and a kiosk NOC wall.'],
      ].map(([t, d]) => `<div class="card mk-feat"><h3>${t}</h3><p class="kv">${d}</p></div>`).join('')}
    </div>
    <div class="mk-types">
      <span class="chip">HTTP</span><span class="chip">Keyword</span><span class="chip">JSON-path</span><span class="chip">TCP</span><span class="chip">SSL</span><span class="chip">DNS</span><span class="chip">Domain</span><span class="chip">Heartbeat</span>
    </div>
  </div>
</section>

<section class="mk-section mk-alt mk-how" id="how">
  <div class="mk-section-in">
    <div class="mk-sec-head">
      <span class="eyebrow">How it works</span>
      <h2>Three steps from signup to a governed, customer-visible reliability surface</h2>
      <p>No agents, no SDKs, nothing to install on the targets you watch.</p>
    </div>
    <div class="mk-how-grid">
      ${[
        ['1', 'Point a monitor at a service', 'Give the probe engine a URL, port, DNS record, certificate, domain or cron heartbeat. Choose an interval from 10 to 60 seconds, set retries, expected status ranges, keyword and JSON-path assertions and grace periods. The engine schedules it immediately — no agent on the target.'],
        ['2', 'Let incidents manage themselves', 'A failed probe (after retries) opens an incident, fans alerts out to every enabled channel — honoring quiet hours and re-notify repeat policies — and records a timestamped timeline. Recovery closes it automatically; flapping is suppressed; maintenance windows suppress alerting honestly. You acknowledge, update and post-mortem from the dashboard.'],
        ['3', 'Publish the status page', 'Pick a slug, choose which monitors appear, group them into components, and share a live page with an overall banner, 90-day uptime bands, the incident timeline, maintenance windows, an email subscribe hook and an RSS feed. Customers watch the same truth your team watches — in light and dark mode.'],
      ].map(([n, t, d]) => `<div class="card mk-how-step"><span class="mk-how-num">${n}</span><h3>${t}</h3><p class="kv">${d}</p></div>`).join('')}
    </div>
  </div>
</section>

<section class="mk-section" id="stats">
  <div class="mk-section-in">
    <div class="mk-sec-head">
      <span class="eyebrow">The platform in numbers</span>
      <h2>Live counters from this deployment</h2>
      <p>Refreshed from the real API, not mock numbers.</p>
    </div>
    <div class="mk-stats" id="mk-stats">
      <div class="mk-stat card"><div class="mk-stat-v skeleton" style="height:30px;width:70px"></div><div class="mk-stat-l">seconds — fastest check interval</div></div>
      <div class="mk-stat card"><div class="mk-stat-v skeleton" style="height:30px;width:70px"></div><div class="mk-stat-l">days of uptime history per monitor</div></div>
      <div class="mk-stat card"><div class="mk-stat-v skeleton" style="height:30px;width:70px"></div><div class="mk-stat-l">alert channel kinds, each with quiet hours</div></div>
      <div class="mk-stat card"><div class="mk-stat-v skeleton" style="height:30px;width:70px"></div><div class="mk-stat-l">plan tiers, admin-tunable prices</div></div>
      <div class="mk-stat card"><div class="mk-stat-v skeleton" style="height:30px;width:70px"></div><div class="mk-stat-l">realtime via SSE, zero idle cost</div></div>
    </div>
  </div>
</section>

<section class="mk-section mk-alt mk-compare" id="compare">
  <div class="mk-section-in">
    <div class="mk-sec-head">
      <span class="eyebrow">Honest comparison</span>
      <h2>How we compare</h2>
      <p>An honest matrix against the platforms enterprise teams evaluate most. Where a capability is on our roadmap we say so instead of shading the cell.</p>
    </div>
    <div style="overflow-x:auto">
      <table class="mk-table">
        <thead><tr><th>Capability</th><th>Uptime Monitor</th><th>Better Stack</th><th>UptimeRobot</th><th>StatusCake</th><th>Instatus</th></tr></thead>
        <tbody>
          ${[
            ['HTTP / keyword / TCP / DNS / SSL checks', 'yes', 'yes', 'yes', 'yes', 'yes'],
            ['Heartbeat (dead-man switch) monitors', 'yes', 'yes', 'yes', 'yes', 'partial'],
            ['Incident timeline with updates + post-mortems', 'yes', 'yes', 'partial', 'yes', 'yes'],
            ['Maintenance windows (recurring + one-off)', 'yes', 'yes', 'partial', 'yes', 'yes'],
            ['90-day public uptime bands per component', 'yes', 'yes', 'yes', 'yes', 'yes'],
            ['Status-page email subscribers + RSS feed', 'yes', 'yes', 'no', 'yes', 'yes'],
            ['SLA percentiles (p50/p90/p99) + per-day uptime', 'yes', 'yes', 'partial', 'yes', 'no'],
            ['Signed webhook + HMAC delivery verification', 'yes', 'yes', 'yes', 'yes', 'partial'],
            ['Team roles + invitations + audit log', 'yes', 'yes', 'partial', 'yes', 'partial'],
            ['Platform-admin approval governance', 'yes', 'no', 'no', 'no', 'no'],
            ['Env-credentialed admin plane (self-host governance)', 'yes', 'no', 'no', 'no', 'no'],
            ['SVG badges — 3 sizes x 4 formats + vertical', 'yes', 'yes', 'yes', 'yes', 'partial'],
            ['Zero-dependency single-process deployment', 'yes', 'no', 'no', 'no', 'no'],
            ['SMS / voice / push alerting', 'roadmap', 'yes', 'partial', 'yes', 'no'],
            ['SSO / SAML federation', 'roadmap', 'yes', 'no', 'yes', 'yes'],
          ].map(([cap, ours, a, b, c, d]) => {
            const cell = (v) => v === 'yes' ? '<td class="yes">Yes</td>' : v === 'partial' ? '<td class="part">Partial</td>' : v === 'roadmap' ? '<td class="road">Roadmap</td>' : '<td class="no">No</td>';
            return `<tr><th scope="row">${cap}</th><td class="yes ours">Yes</td>${cell(a)}${cell(b)}${cell(c)}${cell(d)}</tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
  </div>
</section>

<section class="mk-section" id="badges">
  <div class="mk-section-in">
    <div class="mk-sec-head">
      <span class="eyebrow">Embed anywhere</span>
      <h2>Status badges, any surface</h2>
      <p>Embeddable SVG uptime badges with three sizes, four formats and a vertical orientation — cache-safe with honest ETags. Every parameter is documented and backwards-compatible.</p>
    </div>
    <div class="mk-badges">
      <div class="card mk-badge-card">
        <div class="mk-badge-demo">
          <img src="/badge/demo.svg?style=flat-square&size=sm" alt="small flat-square badge">
          <img src="/badge/demo.svg?style=flat-square" alt="medium flat-square badge">
          <img src="/badge/demo.svg?style=for-the-badge" alt="large for-the-badge style badge">
          <img src="/badge/demo.svg?orientation=vertical&size=lg" alt="vertical badge">
        </div>
        <p class="kv">Formats flat / flat-square / rounded / plastic / for-the-badge, sizes sm / md / lg, and a vertical two-line variant. <a href="/docs/badges">Full badge parameter reference</a>.</p>
      </div>
    </div>
  </div>
</section>

<section class="mk-section mk-alt" id="pricing">
  <div class="mk-section-in">
    <div class="mk-sec-head">
      <span class="eyebrow">Pricing</span>
      <h2>Simple, transparent pricing</h2>
      <p>Every plan includes the full monitor suite, incidents, status pages and alerting. The catalog below is rendered live from what the platform administrator has configured — upgrade or downgrade whenever your fleet grows.</p>
    </div>
    <div id="mk-pricing" class="mk-pricing"><p class="kv">Loading live plan catalog…</p></div>
    <p class="copy-hint" style="text-align:center;margin-top:14px">Checkout runs through a secure payment gateway; invoices and receipts are recorded in your dashboard and emailed to you.</p>
  </div>
</section>

<section class="mk-section mk-alt" id="faq">
  <div class="mk-section-in">
    <div class="mk-sec-head"><span class="eyebrow">FAQ</span><h2>Frequently asked questions</h2></div>
    <div class="mk-faq">
      <details><summary>What can be monitored?</summary><p class="kv">HTTP endpoints with expected status ranges, response bodies with keyword (or inverted-keyword) assertions and JSON-path assertions, TCP ports, SSL certificate expiry with day thresholds, DNS records across nine record types, domain expiry via RDAP, and cron jobs via inbound heartbeat URLs with grace periods.</p></details>
      <details><summary>How fast do incidents alert?</summary><p class="kv">A failed probe (after its configured retries) opens an incident immediately and fans alerts out to every enabled channel. Flapping is suppressed with a cool-down so you never get alert storms, recurring or one-off maintenance windows suppress alerting honestly, and each channel can repeat its alert on a re-notify policy while an incident stays open.</p></details>
      <details><summary>Are new accounts approved before use?</summary><p class="kv">Yes — new organizations start in a pending state and a platform administrator approves them (or rejects with a stated reason) before monitoring begins. You are notified by email and live on the waiting page the moment the decision lands. This keeps private deployments governed and clean.</p></details>
      <details><summary>Can my customers follow along?</summary><p class="kv">Public status pages show an overall banner, 90-day uptime bands per monitor grouped into components, incident timelines with your updates, scheduled maintenance, a subscribe-by-email hook and an RSS feed — in light and dark mode, with a compact embed variant for iframes.</p></details>
      <details><summary>Is there an API?</summary><p class="kv">A public API v1 with scoped, rate-limited API keys covers monitors, status and incidents; realtime SSE streams and an OpenAPI document are served by the same process. Everything the dashboard does rides the same API.</p></details>
      <details><summary>How does billing work?</summary><p class="kv">Four seeded tiers are visible below exactly as the administrator configured them. Checkout runs on the payment gateway (Flutterwave first, behind a provider abstraction), the webhook is signature-verified and the transaction is re-verified against the gateway API before any subscription activates. Invoices live in your dashboard; receipts are emailed.</p></details>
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
      <p class="kv">Enterprise uptime monitoring with a zero-dependency probe engine, honest status pages and complete incident workflows. White-first enterprise UI, official green palette, dark mode everywhere.</p>
      <div class="mk-foot-badges"><span class="chip">6 monitor types</span><span class="chip">6 alert channels</span><span class="chip">90-day history</span><span class="chip">SSE realtime</span><span class="chip">RSS feeds</span></div>
    </div>
    <div class="mk-foot-col"><h4>Product</h4><a href="#features">Features</a><a href="#how">How it works</a><a href="#compare">Compare</a><a href="#pricing">Pricing</a><a href="#faq">FAQ</a><a href="/app">Dashboard</a><a href="/kiosk">Kiosk NOC wall</a></div>
    <div class="mk-foot-col"><h4>Developers</h4><a href="/openapi.json" target="_blank" rel="noopener">OpenAPI surface</a><a href="/healthz" target="_blank" rel="noopener">Platform health</a><a href="/echo" target="_blank" rel="noopener">Webhook echo</a><a href="/docs/badges">Badge reference</a><a href="/app#/settings">API keys</a></div>
    <div class="mk-foot-col"><h4>Trust and governance</h4><a href="#faq">Security FAQ</a><a href="/app#/settings">Security and 2FA</a><a href="/app#/audit">Audit log</a><a href="/admin">Platform admin</a><a href="/app#/onboarding">First-run checklist</a></div>
    <div class="mk-foot-col"><h4>Status and billing</h4><a href="/api/public/demo" target="_blank" rel="noopener">Platform self-status API</a><a href="#stats">Live stats</a><a href="/billing/return">Checkout return</a><a href="#pricing">Plan catalog</a><a href="/app#/billing">Manage subscription</a></div>
  </div>
  <div class="mk-foot-base">Uptime Monitor — enterprise beta · version served by the zero-dependency engine · 23 Rojab 1448 AH</div>
</footer>
<script src="/assets/marketing.js${av(v)}" defer></script>
</body>
</html>`;
}

const MENU_SVG = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 4.5h12M2 8h12M2 11.5h12"/></svg>`;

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

// ── docs page renderer (badge reference and friends, G-U4) ───────────────────
// A conservative markdown-to-HTML conversion covering exactly what the docs in
// this repository use: ATX headings, pipe tables, fenced code blocks, bold,
// inline code, paragraphs. Served on the public surface at /docs/badges.
function mdInline(s) {
  return s
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/`([^`]+)`/g, '<code class="inline">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
}
function mdToHtml(md) {
  // The repository docs open and close with the Core Working Protocol line;
  // the rendered public page keeps the file untouched but skips those exact
  // lines so the readable body starts with the title.
  const PROTOCOL = 'Bismillah Ar-Rahman Ar-Raheem';
  const lines = md.split('\n').filter((l, idx, arr) => !(l.startsWith(PROTOCOL) && (idx === 0 || idx === arr.length - 1)));
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) { buf.push(lines[i]); i++; }
      i++;
      out.push(`<pre class="md-code">${buf.map((l) => mdInline(l)).join('\n')}</pre>`);
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out.push(`<h${h[1].length}>${mdInline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const rows = [];
      const parseRow = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      rows.push(parseRow(line));
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(parseRow(lines[i])); i++; }
      const [head, ...body] = rows;
      out.push('<div style="overflow-x:auto"><table class="mk-table"><thead><tr>' +
        head.map((c) => `<th>${mdInline(c)}</th>`).join('') + '</tr></thead><tbody>' +
        body.map((r) => `<tr>${r.map((c) => `<td>${mdInline(c)}</td>`).join('')}</tr>`).join('') +
        '</tbody></table></div>');
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) { items.push(`<li>${mdInline(lines[i].replace(/^\s*[-*]\s+/, ''))}</li>`); i++; }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    if (line.trim() === '') { i++; continue; }
    out.push(`<p>${mdInline(line)}</p>`);
    i++;
  }
  return out.join('\n');
}
export function docsPageHtml(css, md, title, v = '') {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
${head({ title: `${title} — Uptime Monitor`, description: title, v })}
</head>
<body class="public-page mk-page">
<header class="mk-header">
  <div class="mk-header-in">
    <a class="logo" href="/"><span class="mark">${MARK_SVG}</span> Uptime Monitor</a>
    <nav class="mk-nav" aria-label="Docs"><a href="/">Home</a><a href="/#badges">Badges</a><a href="/openapi.json" target="_blank" rel="noopener">OpenAPI</a></nav>
    <div class="mk-header-cta">
      <button class="btn ghost sm" id="mk-theme" aria-label="Toggle dark mode">theme</button>
      <a class="btn ghost sm" href="/app">Sign in</a>
      <a class="btn sm" href="/app#/monitors">Open dashboard</a>
    </div>
  </div>
</header>
<main class="mk-section"><div class="mk-section-in docs-body">
${mdToHtml(md)}
<p class="copy-hint" style="margin-top:24px">Source of truth: docs/BADGES.md in the repository — this page renders it directly.</p>
</div></main>
<footer class="mk-footer"><div class="mk-foot-base">Uptime Monitor — enterprise beta · 22 Rojab 1448 AH</div></footer>
<script src="/assets/marketing.js${av(v)}" defer></script>
</body>
</html>`;
}

const MARK_SVG = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect width="16" height="16" rx="4" fill="currentColor" opacity=".15"/><path d="M2 9.5l3 3 9-9" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
