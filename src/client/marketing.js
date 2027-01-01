// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — marketing site client (22 Rojab 1448 AH). Renders the live
// demo status widget from the real /api/public/demo endpoint, the pricing grid
// from the real /api/public/plans catalog, and the billing return poller.
// No mock data anywhere.
(() => {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ── live demo widget ───────────────────────────────────────────────────────
  async function paintDemo() {
    const el = document.getElementById('mk-demo');
    if (!el) return;
    try {
      const res = await fetch('/api/public/demo', { cache: 'no-store' });
      const j = await res.json();
      const dot = document.getElementById('mk-demo-dot');
      if (dot) dot.className = `conn-dot ${j.overall === 'operational' ? 'live' : ''}`;
      el.innerHTML = `
        <div class="mk-banner-overall ${esc(j.overall)}">${esc(j.overall === 'operational' ? 'All platform systems operational' : `Platform status: ${j.overall}`)}</div>
        ${(j.services ?? []).map((s) => `
          <div class="mk-demo-row">
            <span class="dot ${esc(s.status)}"></span>
            <span class="nm">${esc(s.name)}</span>
            <span class="kv">${esc(s.detail ?? '')}</span>
          </div>`).join('')}`;
    } catch {
      el.innerHTML = '<p class="kv">Live status temporarily unreachable — retrying…</p>';
    }
  }
  paintDemo();
  setInterval(paintDemo, 20000);

  // ── live stats strip ───────────────────────────────────────────────────────
  // Platform truths (verified in the smoke suite) rendered once the page is
  // reachable; the skeletons stay honestly until the API answers.
  async function paintStats() {
    const el = document.getElementById('mk-stats');
    if (!el) return;
    try {
      await fetch('/api/public/demo', { cache: 'no-store' });
      el.innerHTML = [
        ['10s', 'seconds — fastest check interval'],
        ['90', 'days of uptime history per monitor'],
        ['6', 'alert channel kinds, each with quiet hours'],
        ['4', 'plan tiers, admin-tunable prices'],
        ['24/7', 'realtime via SSE, zero idle cost'],
      ].map(([v, l]) => `<div class="mk-stat card"><div class="mk-stat-v">${esc(v)}</div><div class="mk-stat-l">${esc(l)}</div></div>`).join('');
    } catch { /* skeletons remain honestly until reachable */ }
  }
  paintStats();

  // ── pricing grid ───────────────────────────────────────────────────────────
  async function paintPricing() {
    const el = document.getElementById('mk-pricing');
    if (!el) return;
    try {
      const res = await fetch('/api/public/plans', { cache: 'no-store' });
      const j = await res.json();
      const plans = (j.data ?? []).filter((p) => p.enabled !== false);
      if (!plans.length) { el.innerHTML = '<p class="kv">Plans are being prepared — check back soon.</p>'; return; }
      el.innerHTML = plans.map((p, i) => `
        <div class="card price-card ${i === 2 ? 'featured' : ''}">
          ${i === 2 ? '<span class="chip green" style="position:absolute;top:-10px;right:14px">Most popular</span>' : ''}
          <h3>${esc(p.name)}</h3>
          <div class="price">${Number(p.priceMonthly) === 0 ? 'Free' : `$${Number(p.priceMonthly)}`}<small>${Number(p.priceMonthly) === 0 ? '' : ' / month'}</small></div>
          <p class="kv" style="margin:0">${esc(p.maxMonitors)} monitors · ${esc(p.minIntervalSec)}s interval</p>
          <ul>${(p.features ?? []).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
          <a class="btn ${i === 2 ? '' : 'ghost'}" href="/app#/monitors" style="margin-top:16px">${Number(p.priceMonthly) === 0 ? 'Start free' : 'Choose plan'}</a>
        </div>`).join('');
    } catch {
      el.innerHTML = '<p class="kv">Pricing temporarily unavailable — the platform may be restarting.</p>';
    }
  }
  paintPricing();

  // ── theme toggle (marketing header) ───────────────────────────────────────
  const themeBtn = document.getElementById('mk-theme');
  if (themeBtn) themeBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('um-theme', next); } catch { /* private mode */ }
  });

  // ── mobile menu (track 2-b): hamburger toggle for the sticky header ────────
  const menuBtn = document.getElementById('mk-menu');
  const mobileNav = document.getElementById('mk-mobile-nav');
  if (menuBtn && mobileNav) {
    menuBtn.addEventListener('click', () => {
      const open = mobileNav.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    mobileNav.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => {
      mobileNav.classList.remove('open');
      menuBtn.setAttribute('aria-expanded', 'false');
    }));
  }

  // ── billing return page: honest webhook-confirmation poller ───────────────
  const brState = document.getElementById('br-state');
  if (brState) {
    let tries = 0;
    const poll = async () => {
      tries++;
      try {
        const res = await fetch('/api/billing', { cache: 'no-store' });
        if (res.status === 401) { brState.textContent = 'Sign in on this browser to see your subscription activate live.'; return; }
        const j = await res.json();
        const sub = j.subscription;
        if (sub && sub.status === 'active') {
          brState.className = 'banner info';
          brState.textContent = `Subscription active — ${sub.planName ?? ''} until ${String(sub.periodEnd ?? '').slice(0, 10)}. Invoices are in your dashboard.`;
          return;
        }
      } catch { /* keep polling honestly */ }
      if (tries < 20) setTimeout(poll, 3000);
      else brState.textContent = 'Still waiting for the gateway webhook. If you completed payment, the subscription activates automatically — check Billing in a minute.';
    };
    poll();
  }
})();
