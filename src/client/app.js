// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — enterprise dashboard client (22 Rojab 1448 AH).
// Vanilla JS, zero frameworks, zero dependencies. Hash router, SSE realtime,
// command palette, toasts, white-light-first theming with a persisted dark
// mode and the official green palette. Every screen talks to the real API
// routes served by src/server.mjs — nothing here is mocked.
(() => {
  'use strict';

  // ── tiny dom + format helpers ────────────────────────────────────────────────
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, el = document) => el.querySelector(sel);
  const app = document.getElementById('app');
  const overlayRoot = document.getElementById('overlay-root');
  const toastsEl = document.getElementById('toasts');

  const fmtMs = (v) => (v == null ? '—' : v >= 10000 ? `${(v / 1000).toFixed(1)} s` : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
  const fmtPct = (v) => (v == null ? '—' : `${v}%`);
  const fmtDt = (iso) => (iso ? new Date(iso).toLocaleString() : '—');
  function fmtAgo(iso) {
    if (!iso) return '—';
    const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  }
  function fmtDur(sec) {
    if (sec == null) return '—';
    if (sec < 60) return `${sec}s`;
    if (sec < 3600) return `${Math.floor(sec / 60)}m ${sec % 60}s`;
    return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
  }
  const truncate = (s, n = 60) => { const v = String(s ?? ''); return v.length > n ? `${v.slice(0, n - 1)}…` : v; };

  // ── svg icons (stroke, currentColor; no emoji anywhere) ─────────────────────
  const ICONS = {
    pulse: 'M3 12h4l3-8 4 16 3-8h4',
    alert: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01',
    bell: 'M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
    globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z',
    chart: 'M3 3v18h18M7 15l4-6 4 3 5-8',
    wrench: 'M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7z',
    list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
    gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.06-.4.1-.8.1-1.2z',
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 1v3M12 20v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M1 12h3M20 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
    moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
    search: 'M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM21 21l-4.3-4.3',
    plus: 'M12 5v14M5 12h14',
    logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
    pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
    play: 'M6 4l14 8-14 8V4z',
    pencil: 'M17 3l4 4L7 21H3v-4L17 3z',
    trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
    copy: 'M9 9h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
    check: 'M20 6 9 17l-5-5',
    x: 'M18 6 6 18M6 6l12 12',
    clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 6v6l4 2',
    lock: 'M5 11h14a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM7 11V7a5 5 0 0 1 10 0v4',
    key: 'M21 2l-2 2m-8.5 8.5a4.5 4.5 0 1 1-6.4 6.4 4.5 4.5 0 0 1 6.4-6.4zM15 9l6-6M18 6l-3 3',
    menu: 'M3 6h18M3 12h18M3 18h18',
    external: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3',
    refresh: 'M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6',
    heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 1 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z',
    plug: 'M9 3v6M15 3v6M6 9h12v3a6 6 0 0 1-12 0V9zM12 18v3',
  };
  const ico = (name, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name] || ''}"/></svg>`;

  // ── app state ────────────────────────────────────────────────────────────────
  const S = {
    me: null,            // { user, org, store, server }
    monitors: [],
    incidents: [],
    monFilter: { q: '', tag: '', group: '' },
    incFilter: 'all',
    slaDays: 30,
    sse: null,
    sseLive: false,
    route: { section: 'monitors', arg: '' },
    monSearch: '',
  };
  const isAdmin = () => !!S.me && ['admin', 'owner'].includes(S.me.user.role);
  const origin = () => location.origin;

  // ── api helper (honest errors) ───────────────────────────────────────────────
  async function api(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch(path, {
        method,
        credentials: 'same-origin',
        headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw Object.assign(new Error('network error — is the server reachable?'), { code: 'NETWORK', status: 0 });
    }
    let body2 = null;
    try { body2 = await res.json(); } catch { /* non-json */ }
    if (!res.ok) {
      const e = Object.assign(new Error(body2?.error?.message || `${res.status} ${res.statusText}`), { code: body2?.error?.code || 'HTTP_ERROR', status: res.status });
      if (res.status === 401 && S.me && !path.startsWith('/auth/login')) { sessionExpired(); }
      throw e;
    }
    return body2;
  }
  function sessionExpired() {
    if (!S.me) return;
    sseClose();
    S.me = null;
    toast('Session expired — sign in again', 'warn');
    render();
  }

  // ── toasts ───────────────────────────────────────────────────────────────────
  function toast(msg, kind = 'ok', ms = 4200) {
    const el = document.createElement('div');
    el.className = `toast${kind === 'error' ? ' error' : kind === 'warn' ? ' warn' : ''}`;
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    el.textContent = String(msg);
    toastsEl.appendChild(el);
    setTimeout(() => el.remove(), ms);
  }

  // ── theme ────────────────────────────────────────────────────────────────────
  const theme = () => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  function toggleTheme() {
    const next = theme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('um-theme', next); } catch { /* private mode */ }
    const b = $('#theme-btn'); if (b) b.innerHTML = ico(next === 'dark' ? 'sun' : 'moon');
    toast(`${next === 'dark' ? 'Dark' : 'Light'} mode on`, 'ok', 1600);
  }

  // ── clipboard ────────────────────────────────────────────────────────────────
  async function copyText(text, label = 'Copied to clipboard') {
    try {
      await navigator.clipboard.writeText(String(text));
      toast(label);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = String(text);
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
      toast(ok ? label : 'Copy failed — select the text manually', ok ? 'ok' : 'error');
    }
  }

  // ── modal plumbing ───────────────────────────────────────────────────────────
  function openModal(innerHtml, { wide = false } = {}) {
    const root = document.createElement('div');
    root.className = 'overlay';
    root.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${innerHtml}</div>`;
    const close = () => { root.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
    document.addEventListener('keydown', onKey);
    overlayRoot.appendChild(root);
    const x = $('.x-btn', root); if (x) x.addEventListener('click', close);
    return { root, close };
  }
  function confirmDialog({ title = 'Are you sure?', body = '', okLabel = 'Confirm', danger = false }) {
    return new Promise((resolve) => {
      const { root, close } = openModal(`
        <div class="modal-head"><h3>${esc(title)}</h3><button class="x-btn" aria-label="Close">${ico('x')}</button></div>
        <p class="kv" style="margin:8px 0 0">${esc(body)}</p>
        <div class="form-actions">
          <button class="btn ghost" data-no>Cancel</button>
          <button class="btn${danger ? ' danger' : ''}" data-yes>${esc(okLabel)}</button>
        </div>`);
      let done = false;
      const finish = (v) => { if (!done) { done = true; close(); resolve(v); } };
      $('[data-no]', root).addEventListener('click', () => finish(false));
      $('[data-yes]', root).addEventListener('click', () => finish(true));
    });
  }

  // ── shared render fragments ──────────────────────────────────────────────────
  function statusOf(m) {
    if (m.paused === true || m.enabled === false) return 'paused';
    if (m.lastOk === true) return 'up';
    if (m.lastOk === false) return 'down';
    return 'unknown';
  }
  function pill(status) {
    const label = { up: 'UP', down: 'DOWN', paused: 'PAUSED', unknown: 'UNKNOWN' }[status] ?? String(status).toUpperCase();
    return `<span class="pill ${esc(status)}">${label}</span>`;
  }
  function bucketsHtml(recent, count = 30) {
    const items = [];
    const src = Array.isArray(recent) ? recent.slice(-count) : [];
    for (let i = 0; i < count - src.length; i++) items.push('<i class="empty" title="no data yet"></i>');
    for (const r of src) items.push(`<i class="${r.ok ? '' : 'bad'}" title="${esc(fmtAgo(r.at))} — ${r.ok ? `ok ${fmtMs(r.latencyMs)}` : esc(truncate(r.error || 'failed', 80))}"></i>`);
    return `<div class="buckets" aria-hidden="true">${items.join('')}</div>`;
  }
  function sparkSvg(probes) {
    const pts = (Array.isArray(probes) ? probes : [])
      .filter((p) => p && p.ok && Number(p.latencyMs) >= 0)
      .slice(0, 100)
      .reverse();
    if (pts.length < 2) {
      return `<svg class="spark" viewBox="0 0 300 46" preserveAspectRatio="none" role="img" aria-label="latency sparkline (not enough samples yet)"><line x1="0" y1="45" x2="300" y2="45" stroke="var(--line-strong)" stroke-width="1"/><text x="8" y="28" fill="var(--muted)" font-size="11">collecting samples…</text></svg>`;
    }
    const max = Math.max(...pts.map((p) => p.latencyMs), 1);
    const step = 300 / (pts.length - 1);
    const poly = pts.map((p, i) => `${(i * step).toFixed(1)},${(44 - (p.latencyMs / max) * 40).toFixed(1)}`).join(' ');
    return `<svg class="spark" viewBox="0 0 300 46" preserveAspectRatio="none" role="img" aria-label="latency sparkline, newest right"><polyline points="${poly}" fill="none" stroke="var(--brand-2)" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function tagChips(tags) {
    return (tags ?? []).length ? `<div class="tag-list">${tags.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>` : '';
  }
  function typeChip(m) {
    const detail = m.type === 'tcp' ? `${esc(m.host)}:${esc(m.port)}` : m.type === 'ssl' ? `${esc(m.host)}:${esc(m.port ?? 443)}` : m.type === 'dns' ? `${esc(m.dnsRecordType || 'A')} ${esc(m.host)}` : m.type === 'heartbeat' ? `grace ${esc(m.graceSec ?? 300)}s` : esc(truncate(m.url || '', 48));
    return `<span class="chip green">${esc(m.type)}</span> <span class="mono kv">${detail}</span>`;
  }
  function emptyState(icon, title, sub, ctaHtml = '') {
    return `<div class="empty"><div style="opacity:.6;margin-bottom:6px">${ico(icon, 26)}</div><b>${esc(title)}</b><p class="kv" style="margin:6px 0 0">${esc(sub)}</p>${ctaHtml}</div>`;
  }
  function skeleton(n = 3) { return Array.from({ length: n }, () => '<div class="skeleton"></div>').join(''); }
  function errorBanner(msg, retryHash) {
    return `<div class="banner error" role="alert">${esc(msg)} ${retryHash ? `<a href="${esc(retryHash)}" style="color:inherit;text-decoration:underline">retry</a>` : ''}</div>`;
  }

  // ── SSE realtime ─────────────────────────────────────────────────────────────
  function sseConnect() {
    if (S.sse) return;
    try {
      const es = new EventSource('/api/rt');
      S.sse = es;
      es.addEventListener('hello', () => { S.sseLive = true; paintConn(); });
      es.onopen = () => { S.sseLive = true; paintConn(); };
      es.onerror = () => { S.sseLive = false; paintConn(); };
      es.addEventListener('probe', (ev) => {
        try { applyProbe(JSON.parse(ev.data)); } catch { /* malformed frame ignored */ }
      });
      es.addEventListener('incident', (ev) => {
        try {
          const inc = JSON.parse(ev.data);
          applyIncident(inc);
          if (inc.status === 'resolved') toast(`Recovered: ${inc.monitorName}`, 'ok');
          else if (inc.status === 'open') toast(`Incident: ${inc.summary || inc.monitorName}`, 'error', 6000);
        } catch { /* malformed frame ignored */ }
      });
    } catch { /* EventSource unavailable — polling fallback still works */ }
  }
  function sseClose() {
    if (S.sse) { try { S.sse.close(); } catch { /* already gone */ } }
    S.sse = null; S.sseLive = false;
  }
  function paintConn() {
    const d = $('#conn-dot');
    if (d) { d.classList.toggle('live', S.sseLive); d.title = S.sseLive ? 'realtime connected' : 'realtime offline — polling fallback'; }
  }
  function applyProbe(p) {
    const patch = (m) => {
      if (String(m.id) !== String(p.monitorId)) return m;
      const recent = [...(m.recent ?? []), { at: p.at, ok: p.ok, latencyMs: p.latencyMs, status: p.status }].slice(-30);
      return { ...m, lastOk: p.ok, lastLatencyMs: p.latencyMs, lastAt: p.at, lastStatus: p.status, lastError: p.ok ? null : (p.error ?? 'failed'), recent };
    };
    S.monitors = S.monitors.map(patch);
    if (S.detail && String(S.detail.monitor.id) === String(p.monitorId)) {
      S.detail.monitor = patch(S.detail.monitor);
      if (Array.isArray(S.detail.probes)) S.detail.probes.unshift({ at: p.at, ok: p.ok, latencyMs: p.latencyMs, status: p.status, error: p.error ?? null, attempts: 1 });
    }
    liveRefresh();
  }
  function applyIncident(inc) {
    S.incidents = [inc, ...S.incidents.filter((x) => String(x.id) !== String(inc.id))].slice(0, 200);
    if (S.detail && String(S.detail.monitor.id) === String(inc.monitorId)) {
      S.detail.incidents = [inc, ...(S.detail.incidents ?? []).filter((x) => String(x.id) !== String(inc.id))].slice(0, 20);
    }
    liveRefresh();
  }
  let livePending = false;
  function liveRefresh() {
    if (livePending) return;
    livePending = true;
    setTimeout(() => {
      livePending = false;
      const sec = S.route.section;
      if (!['monitors', 'monitor', 'incidents'].includes(sec)) return;
      if (overlayRoot.childElementCount > 0) return; // never disturb an open modal
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT') && !ae.closest('.header')) return;
      render();
    }, 350);
  }

  // ── router ───────────────────────────────────────────────────────────────────
  function parseHash() {
    const raw = (location.hash || '#/monitors').replace(/^#\/?/, '');
    const [section, arg] = raw.split('/');
    return { section: section || 'monitors', arg: arg ? decodeURIComponent(arg) : '' };
  }
  window.addEventListener('hashchange', () => { S.route = parseHash(); render(); });

  // ── auth screen ──────────────────────────────────────────────────────────────
  let authMode = 'login';
  let authNeedsOtp = false;
  async function renderAuth() {
    sseClose();
    document.title = 'Sign in — Uptime Monitor';
    let health = null;
    try { health = await fetch('/healthz').then((r) => r.json()); } catch { /* offline */ }
    app.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card">
        <div class="logo" style="margin-bottom:14px"><span class="mark">${ico('pulse', 14)}</span> Uptime Monitor</div>
        <div class="auth-tabs" role="tablist">
          <button role="tab" aria-selected="${authMode === 'login'}" class="${authMode === 'login' ? 'active' : ''}" data-mode="login">Sign in</button>
          <button role="tab" aria-selected="${authMode === 'signup'}" class="${authMode === 'signup' ? 'active' : ''}" data-mode="signup">Create org</button>
        </div>
        <form id="auth-form" novalidate>
          ${authMode === 'signup' ? `<label for="f-org">Organization name</label><input id="f-org" name="orgName" autocomplete="organization" required maxlength="120" placeholder="Acme Reliability">
          <label for="f-name">Your name</label><input id="f-name" name="name" autocomplete="name" maxlength="120" placeholder="Ada Lovelace">` : ''}
          <label for="f-email">Email</label><input id="f-email" name="email" type="email" autocomplete="email" required placeholder="you@company.com">
          <label for="f-pass">Password</label><input id="f-pass" name="password" type="password" autocomplete="${authMode === 'signup' ? 'new-password' : 'current-password'}" required minlength="8" placeholder="at least 8 characters">
          <div id="otp-wrap" style="display:${authNeedsOtp ? 'block' : 'none'}">
            <label for="f-otp">Two-factor code</label><input id="f-otp" name="otp" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="6-digit code">
          </div>
          <div class="form-error" id="auth-err" role="alert" hidden></div>
          <div class="form-actions"><button class="btn" type="submit" id="auth-go">${authMode === 'signup' ? 'Create organization' : 'Sign in'}</button></div>
        </form>
        <p class="store-note">${health ? esc(`v${health.version} · store: ${health.store?.provider}${health.store?.memory ? ' (in-memory, ephemeral)' : ''}`) : 'server unreachable — retry shortly'}</p>
      </div>
    </div>`;
    app.querySelectorAll('.auth-tabs button').forEach((b) => b.addEventListener('click', () => {
      authMode = b.dataset.mode; authNeedsOtp = false; renderAuth();
    }));
    $('#auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const errEl = $('#auth-err');
      errEl.hidden = true;
      const btn = $('#auth-go');
      btn.disabled = true;
      try {
        if (authMode === 'signup') {
          await api('/auth/signup', { method: 'POST', body: { orgName: f.orgName.value, name: f.name.value, email: f.email.value, password: f.password.value } });
          toast('Organization created — welcome');
        } else {
          await api('/auth/login', { method: 'POST', body: { email: f.email.value, password: f.password.value, otp: authNeedsOtp ? f.otp.value : undefined } });
        }
        S.me = await api('/auth/me');
        authNeedsOtp = false;
        toast(`Signed in as ${S.me.user.email}`);
        location.hash = '#/monitors';
        S.route = parseHash();
        render();
        sseConnect();
      } catch (err) {
        if (err.code === 'OTP_REQUIRED') {
          authNeedsOtp = true;
          errEl.textContent = 'This account has two-factor enabled — enter the 6-digit code from your authenticator.';
          errEl.hidden = false;
          $('#otp-wrap').style.display = 'block';
          const o = $('#f-otp'); if (o) o.focus();
        } else {
          errEl.textContent = err.message;
          errEl.hidden = false;
        }
      } finally { btn.disabled = false; }
    });
  }

  // ── app shell ────────────────────────────────────────────────────────────────
  const NAV = [
    { section: 'monitors', label: 'Monitors', icon: 'pulse', grp: 'Monitoring' },
    { section: 'incidents', label: 'Incidents', icon: 'alert', grp: 'Monitoring' },
    { section: 'sla', label: 'SLA reports', icon: 'chart', grp: 'Monitoring' },
    { section: 'channels', label: 'Alert channels', icon: 'bell', grp: 'Alerting' },
    { section: 'maintenance', label: 'Maintenance', icon: 'wrench', grp: 'Alerting' },
    { section: 'status', label: 'Status pages', icon: 'globe', grp: 'Publishing' },
    { section: 'audit', label: 'Audit log', icon: 'list', grp: 'Admin', adminOnly: true },
    { section: 'settings', label: 'Settings', icon: 'gear', grp: 'Account' },
  ];
  function buildShell() {
    const store = S.me.store ?? {};
    const navHtml = (() => {
      let out = ''; let grp = '';
      for (const item of NAV) {
        if (item.adminOnly && !isAdmin()) continue;
        if (item.grp !== grp) { grp = item.grp; out += `<div class="nav-section">${esc(grp)}</div>`; }
        out += `<a class="nav-item${S.route.section === item.section ? ' active' : ''}" href="#/${item.section}"><span class="ico">${ico(item.icon)}</span>${esc(item.label)}</a>`;
      }
      out += `<a class="nav-item" href="/kiosk" target="_blank" rel="noopener"><span class="ico">${ico('grid')}</span>Kiosk wall</a>`;
      return out;
    })();
    app.innerHTML = `
    <div class="shell">
      <header class="header">
        <button class="btn ghost sm menu-btn" id="menu-btn" aria-label="Toggle navigation">${ico('menu')}</button>
        <a class="logo" href="#/monitors"><span class="mark">${ico('pulse', 14)}</span> Uptime Monitor</a>
        <span class="spacer"></span>
        <span class="store-chip${store.memory ? ' warn' : ''}" id="store-chip" title="storage plane — honest degradation is documented in ENV.example">${esc(store.provider ?? 'unknown')}${store.memory ? ' · ephemeral' : ''}</span>
        <span class="conn-dot" id="conn-dot" title="realtime: idle"></span>
        <button class="btn ghost sm" id="palette-btn" title="Command palette (Ctrl/Cmd+K)" aria-label="Open command palette">${ico('search', 14)} Ctrl K</button>
        <button class="btn ghost sm" id="theme-btn" aria-label="Toggle dark mode" title="Toggle dark mode">${ico(theme() === 'dark' ? 'sun' : 'moon')}</button>
        <button class="btn ghost sm" id="logout-btn" aria-label="Sign out" title="Sign out">${ico('logout', 14)}</button>
      </header>
      <div class="frame">
        <nav class="sidebar" id="sidebar" aria-label="Main">${navHtml}</nav>
        <main class="main" id="main" tabindex="-1"></main>
      </div>
    </div>`;
    $('#theme-btn').addEventListener('click', toggleTheme);
    $('#logout-btn').addEventListener('click', doLogout);
    $('#palette-btn').addEventListener('click', openPalette);
    $('#menu-btn').addEventListener('click', toggleSidebar);
    paintConn();
  }
  function toggleSidebar() {
    const sb = $('#sidebar');
    if (!sb) return;
    const open = sb.classList.toggle('open');
    let scrim = $('.scrim');
    if (open) {
      if (!scrim) { scrim = document.createElement('div'); scrim.className = 'scrim'; document.querySelector('.shell').appendChild(scrim); scrim.addEventListener('click', toggleSidebar); }
    } else if (scrim) scrim.remove();
  }
  function closeSidebar() {
    const sb = $('#sidebar'); const scrim = $('.scrim');
    if (sb) sb.classList.remove('open');
    if (scrim) scrim.remove();
  }
  async function doLogout() {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* cookie cleared anyway */ }
    sseClose();
    S.me = null;
    toast('Signed out');
    render();
  }

  // ── section render entry ─────────────────────────────────────────────────────
  const SECTIONS = {
    monitors: renderMonitors, monitor: renderMonitorDetail, incidents: renderIncidents,
    channels: renderChannels, status: renderStatusPages, sla: renderSla,
    maintenance: renderMaintenance, audit: renderAudit, settings: renderSettings,
  };
  const TITLES = {
    monitors: ['Monitors', 'probes, status bars and uptime'], monitor: ['Monitor', 'detail, SLA and incidents'],
    incidents: ['Incidents', 'timeline with acknowledge'], channels: ['Alert channels', 'email, webhook (HMAC-signed), telegram'],
    status: ['Status pages', 'public pages and their editors'], sla: ['SLA reports', 'rolling uptime and latency percentiles'],
    maintenance: ['Maintenance windows', 'recurring weekly alert suppression'], audit: ['Audit log', 'who changed what, when'],
    settings: ['Settings', 'profile, security, sessions and API keys'],
  };
  function render() {
    if (!S.me) { renderAuth(); return; }
    S.route = parseHash();
    // '#/monitors/<id>' renders the detail section; plain '#/monitors' the grid
    if (S.route.section === 'monitors' && S.route.arg) S.route.section = 'monitor';
    if (!SECTIONS[S.route.section]) { location.hash = '#/monitors'; return; }
    if (!$('#main')) buildShell();
    else {
      // refresh active nav + store chip without rebuilding the whole shell
      const navKey = S.route.section === 'monitor' ? 'monitors' : S.route.section;
      document.querySelectorAll('.nav-item').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#/${navKey}`));
      const chip = $('#store-chip');
      if (chip && S.me.store) chip.textContent = `${S.me.store.provider ?? 'unknown'}${S.me.store.memory ? ' · ephemeral' : ''}`;
    }
    closeSidebar();
    const [title, sub] = TITLES[S.route.section] ?? ['Uptime Monitor', ''];
    document.title = `${title} — Uptime Monitor`;
    SECTIONS[S.route.section]();
  }

  // ══════════════════════════════ MONITORS ═════════════════════════════════════
  async function renderMonitors() {
    const main = $('#main');
    main.innerHTML = `
      <div class="page-head">
        <div><h2>Monitors</h2><div class="sub" id="mon-sub">loading…</div></div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <button class="btn ghost sm" id="mon-refresh" title="Refresh">${ico('refresh', 14)}</button>
          ${isAdmin() ? `<button class="btn" id="mon-new">${ico('plus', 14)} New monitor</button>` : ''}
        </div>
      </div>
      <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap">
        <input id="mon-q" type="search" placeholder="Search name, url, tag" style="max-width:260px" value="${esc(S.monFilter.q)}" aria-label="Search monitors">
        <select id="mon-tag" aria-label="Filter by tag" style="max-width:160px"><option value="">all tags</option></select>
        <select id="mon-group" aria-label="Filter by group" style="max-width:160px"><option value="">all groups</option></select>
      </div>
      <div id="mon-body">${skeleton(4)}</div>`;
    $('#mon-refresh').addEventListener('click', () => loadMonitors().then(renderMonitors));
    const newBtn = $('#mon-new');
    if (newBtn) newBtn.addEventListener('click', () => monitorModal(null));
    $('#mon-q').addEventListener('input', (e) => { S.monFilter.q = e.target.value; paintMonitorGrid(); });
    $('#mon-tag').addEventListener('change', (e) => { S.monFilter.tag = e.target.value; paintMonitorGrid(); });
    $('#mon-group').addEventListener('change', (e) => { S.monFilter.group = e.target.value; paintMonitorGrid(); });
    await loadMonitors();
    const tagSel = $('#mon-tag'); const grpSel = $('#mon-group');
    const tags = [...new Set(S.monitors.flatMap((m) => m.tags ?? []))].sort();
    const groups = [...new Set(S.monitors.map((m) => m.groupName ?? '').filter(Boolean))].sort();
    for (const t of tags) { const o = document.createElement('option'); o.value = t; o.textContent = t; tagSel.appendChild(o); }
    for (const g of groups) { const o = document.createElement('option'); o.value = g; o.textContent = g; grpSel.appendChild(o); }
    tagSel.value = S.monFilter.tag; grpSel.value = S.monFilter.group;
    paintMonitorGrid();
  }
  async function loadMonitors() {
    try {
      const r = await api('/api/monitors');
      S.monitors = r.data ?? [];
    } catch (e) { if (e.status !== 401) toast(`Failed to load monitors: ${e.message}`, 'error'); }
  }
  function filteredMonitors() {
    const q = S.monFilter.q.trim().toLowerCase();
    return S.monitors.filter((m) => {
      if (S.monFilter.tag && !(m.tags ?? []).includes(S.monFilter.tag)) return false;
      if (S.monFilter.group && (m.groupName ?? '') !== S.monFilter.group) return false;
      if (q) {
        const hay = `${m.name} ${m.url ?? ''} ${m.host ?? ''} ${(m.tags ?? []).join(' ')} ${m.groupName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }
  function monitorCard(m) {
    const st = statusOf(m);
    const target = m.type === 'tcp' || m.type === 'ssl' ? `${m.host}:${m.port}` : m.type === 'dns' ? `${m.dnsRecordType || 'A'} ${m.host}` : m.type === 'heartbeat' ? 'dead-man switch' : m.url || '';
    return `
    <div class="card" data-id="${esc(m.id)}" style="cursor:pointer" tabindex="0" role="link" aria-label="Open monitor ${esc(m.name)}">
      <div style="display:flex;align-items:center;gap:8px;justify-content:space-between">
        <b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.name)}</b>
        ${pill(st)}
      </div>
      <div style="margin-top:4px">${typeChip(m)}</div>
      ${bucketsHtml(m.recent)}
      <div style="display:flex;justify-content:space-between;gap:8px;margin-top:6px" class="kv">
        <span>uptime 24h <b style="color:var(--ink)">${fmtPct(m.uptime24h)}</b></span>
        <span>${m.paused ? '' : `p95 now ${fmtMs(m.lastLatencyMs)}`}</span>
      </div>
      <div class="kv" style="margin-top:2px">${m.lastAt ? `checked ${esc(fmtAgo(m.lastAt))}${m.lastOk ? '' : ` — ${esc(truncate(m.lastError, 60))}`}` : 'first probe scheduled…'}</div>
      ${tagChips(m.tags)}
      ${isAdmin() ? `<div class="row-actions" style="margin-top:10px">
        <button class="btn ghost sm" data-act="edit">${ico('pencil', 13)} Edit</button>
        <button class="btn ghost sm" data-act="pause">${ico(m.paused ? 'play' : 'pause', 13)} ${m.paused ? 'Resume' : 'Pause'}</button>
        <button class="btn ghost sm" data-act="del">${ico('trash', 13)} Delete</button>
      </div>` : ''}
    </div>`;
  }
  function paintMonitorGrid() {
    const body = $('#mon-body'); if (!body) return;
    const list = filteredMonitors();
    $('#mon-sub').textContent = `${S.monitors.length} monitor${S.monitors.length === 1 ? '' : 's'} · ${S.sseLive ? 'live' : 'polling'}`;
    if (!S.monitors.length) {
      body.innerHTML = emptyState('pulse', 'No monitors yet', isAdmin() ? 'Create your first monitor and the probe engine will start within seconds.' : 'Ask an admin to create the first monitor.',
        isAdmin() ? '<button class="btn" style="margin-top:12px" id="empty-new">Create monitor</button>' : '');
      const b = $('#empty-new'); if (b) b.addEventListener('click', () => monitorModal(null));
      return;
    }
    if (!list.length) { body.innerHTML = emptyState('search', 'Nothing matches', 'Adjust the search, tag or group filters.'); return; }
    body.innerHTML = `<div class="grid">${list.map(monitorCard).join('')}</div>`;
    body.querySelectorAll('.card').forEach((card) => {
      const m = S.monitors.find((x) => String(x.id) === card.dataset.id);
      card.addEventListener('click', () => { location.hash = `#/monitors/${encodeURIComponent(m.id)}`; });
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter') location.hash = `#/monitors/${encodeURIComponent(m.id)}`; });
      card.querySelectorAll('[data-act]').forEach((btn) => btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const act = btn.dataset.act;
        if (act === 'edit') monitorModal(m);
        if (act === 'pause') {
          try { await api(`/api/monitors/${encodeURIComponent(m.id)}`, { method: 'PATCH', body: { paused: !m.paused } }); toast(m.paused ? 'Monitor resumed' : 'Monitor paused'); await loadMonitors(); paintMonitorGrid(); }
          catch (err) { toast(err.message, 'error'); }
        }
        if (act === 'del') {
          const ok = await confirmDialog({ title: `Delete ${m.name}?`, body: 'The monitor, its scheduling and any open incident are removed. Probe history stays for retention.', okLabel: 'Delete', danger: true });
          if (!ok) return;
          try { await api(`/api/monitors/${encodeURIComponent(m.id)}`, { method: 'DELETE' }); toast('Monitor deleted'); await loadMonitors(); paintMonitorGrid(); }
          catch (err) { toast(err.message, 'error'); }
        }
      }));
    });
  }

  // ── monitor create/edit modal (all six types) ────────────────────────────────
  const MON_TYPES = ['http', 'keyword', 'tcp', 'ssl', 'dns', 'heartbeat'];
  function monitorModal(existing) {
    if (!isAdmin()) { toast('admin role required', 'error'); return; }
    const vals = existing ? {
      name: existing.name ?? '', type: existing.type ?? 'http', url: existing.url ?? '', method: existing.method ?? 'GET',
      headers: existing.headers ? Object.entries(existing.headers).map(([k, v]) => `${k}: ${v}`).join('\n') : '',
      body: existing.body ?? '', expectedStatus: `${existing.expectMin ?? 200}-${existing.expectMax ?? 299}`,
      keyword: existing.keyword ?? '', keywordInverted: !!existing.keywordInverted,
      host: existing.host ?? '', port: existing.port ?? '', sslMinDaysLeft: existing.sslMinDaysLeft ?? 21,
      dnsRecordType: existing.dnsRecordType ?? 'A', dnsExpectedValues: (existing.dnsExpectedValues ?? []).join(', '),
      graceSec: existing.graceSec ?? 300, intervalSec: existing.intervalSec ?? 60, timeoutSec: existing.timeoutSec ?? 10,
      maxRetries: existing.maxRetries ?? 0, slaTargetPct: existing.slaTargetPct ?? '', groupName: existing.groupName ?? '',
      tags: (existing.tags ?? []).join(', '), paused: !!existing.paused,
    } : {
      name: '', type: 'http', url: '', method: 'GET', headers: '', body: '', expectedStatus: '200-299',
      keyword: '', keywordInverted: false, host: '', port: '', sslMinDaysLeft: 21, dnsRecordType: 'A',
      dnsExpectedValues: '', graceSec: 300, intervalSec: 60, timeoutSec: 10, maxRetries: 0, slaTargetPct: '',
      groupName: '', tags: '', paused: false,
    };
    const { root, close } = openModal('', { wide: true });
    function typeFields(t, v) {
      const hs = t === 'http' || t === 'keyword';
      return `
      ${hs || t === '' ? `
        <label for="mm-url">URL</label><input id="mm-url" value="${esc(v.url)}" placeholder="https://api.example.com/health">
        <div class="form-row">
          <div><label for="mm-method">Method</label><select id="mm-method">${['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS'].map((x) => `<option ${v.method === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
          <div><label for="mm-exp">Expected status</label><input id="mm-exp" value="${esc(v.expectedStatus)}" placeholder="200-299"></div>
        </div>
        <label for="mm-headers">Headers (one per line, Key: value)</label><textarea id="mm-headers" placeholder="Authorization: Bearer ...">${esc(v.headers)}</textarea>
        ${['POST', 'PUT'].includes(String(v.method).toUpperCase()) ? `<label for="mm-body">Request body</label><textarea id="mm-body">${esc(v.body)}</textarea>` : ''}
      ` : ''}
      ${t === 'keyword' ? `
        <label for="mm-keyword">Keyword to find in body</label><input id="mm-keyword" value="${esc(v.keyword)}" placeholder="healthy">
        <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="mm-kwinv" style="width:auto" ${v.keywordInverted ? 'checked' : ''}> Invert match (down when keyword IS present)</label>
      ` : ''}
      ${t === 'tcp' ? `
        <div class="form-row">
          <div><label for="mm-host">Host</label><input id="mm-host" value="${esc(v.host)}" placeholder="db.example.com"></div>
          <div><label for="mm-port">Port</label><input id="mm-port" type="number" min="1" max="65535" value="${esc(v.port)}" placeholder="5432"></div>
        </div>` : ''}
      ${t === 'ssl' ? `
        <div class="form-row">
          <div><label for="mm-host">Host</label><input id="mm-host" value="${esc(v.host)}" placeholder="example.com"></div>
          <div><label for="mm-port">Port</label><input id="mm-port" type="number" min="1" max="65535" value="${esc(v.port || 443)}"></div>
        </div>
        <label for="mm-ssldays">Alert when certificate expires within (days)</label><input id="mm-ssldays" type="number" min="1" max="365" value="${esc(v.sslMinDaysLeft)}">` : ''}
      ${t === 'dns' ? `
        <label for="mm-host">Domain</label><input id="mm-host" value="${esc(v.host)}" placeholder="example.com">
        <div class="form-row">
          <div><label for="mm-dnstype">Record type</label><select id="mm-dnstype">${['A', 'AAAA', 'CNAME', 'NS', 'PTR', 'SOA', 'SRV', 'MX', 'TXT'].map((x) => `<option ${v.dnsRecordType === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
          <div><label for="mm-dnsexp">Expected values (comma-separated, optional)</label><input id="mm-dnsexp" value="${esc(v.dnsExpectedValues)}" placeholder="1.2.3.4"></div>
        </div>` : ''}
      ${t === 'heartbeat' ? `
        <label for="mm-grace">Grace period before the monitor is considered DOWN (seconds)</label><input id="mm-grace" type="number" min="10" max="86400" value="${esc(v.graceSec)}">
        ${existing?.heartbeatToken ? `<p class="kv">Token: <code class="inline">${esc(existing.heartbeatToken)}</code> <button class="btn ghost sm" data-copy-token>${ico('copy', 12)}</button></p>
        <p class="kv">Point your cron at <code class="inline">POST ${esc(origin())}/heartbeat/${esc(existing.heartbeatToken)}</code></p>` : '<p class="kv">A push token is generated when the monitor is created.</p>'}` : ''}
      `;
    }
    function formHtml(v) {
      return `
      <div class="modal-head"><h3>${existing ? `Edit monitor — ${esc(existing.name)}` : 'New monitor'}</h3><button class="x-btn" aria-label="Close">${ico('x')}</button></div>
      <form id="mm-form">
        <label for="mm-name">Name</label><input id="mm-name" required maxlength="120" value="${esc(v.name)}" placeholder="Payments API">
        <label for="mm-type">Type</label><select id="mm-type">${MON_TYPES.map((t) => `<option value="${t}" ${v.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <div id="mm-type-fields">${typeFields(v.type, v)}</div>
        <div class="form-row">
          <div><label for="mm-interval">Interval (seconds, 10-86400)</label><input id="mm-interval" type="number" min="10" max="86400" value="${esc(v.intervalSec)}"></div>
          <div><label for="mm-timeout">Timeout (seconds, 1-60)</label><input id="mm-timeout" type="number" min="1" max="60" value="${esc(v.timeoutSec)}"></div>
        </div>
        <div class="form-row">
          <div><label for="mm-retries">Retries on failure (0-3)</label><input id="mm-retries" type="number" min="0" max="3" value="${esc(v.maxRetries)}"></div>
          <div><label for="mm-sla">SLA target % (optional)</label><input id="mm-sla" type="number" min="0" max="100" step="0.01" value="${esc(v.slaTargetPct)}" placeholder="99.9"></div>
        </div>
        <div class="form-row">
          <div><label for="mm-group">Group</label><input id="mm-group" maxlength="80" value="${esc(v.groupName)}" placeholder="production"></div>
          <div><label for="mm-tags">Tags (comma-separated)</label><input id="mm-tags" value="${esc(v.tags)}" placeholder="api, critical"></div>
        </div>
        <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="mm-paused" style="width:auto" ${v.paused ? 'checked' : ''}> Paused (do not probe)</label>
        <div class="form-error" id="mm-err" role="alert" hidden></div>
        <div class="form-actions">
          <button type="button" class="btn ghost" data-cancel>Cancel</button>
          <button type="submit" class="btn" id="mm-save">${existing ? 'Save changes' : 'Create monitor'}</button>
        </div>
      </form>`;
    }
    root.querySelector('.modal').innerHTML = formHtml(vals);
    const modal = root.querySelector('.modal');
    const capture = () => {
      const g = (id) => modal.querySelector(`#${id}`);
      const v = { ...vals };
      v.name = g('mm-name')?.value ?? v.name;
      v.type = g('mm-type')?.value ?? v.type;
      v.intervalSec = g('mm-interval')?.value; v.timeoutSec = g('mm-timeout')?.value;
      v.maxRetries = g('mm-retries')?.value; v.slaTargetPct = g('mm-sla')?.value;
      v.groupName = g('mm-group')?.value; v.tags = g('mm-tags')?.value; v.paused = g('mm-paused')?.checked;
      const t = v.type;
      if (t === 'http' || t === 'keyword') {
        v.url = g('mm-url')?.value; v.method = g('mm-method')?.value; v.expectedStatus = g('mm-exp')?.value;
        v.headers = g('mm-headers')?.value; const b = g('mm-body'); if (b) v.body = b.value;
      }
      if (t === 'keyword') { v.keyword = g('mm-keyword')?.value; v.keywordInverted = g('mm-kwinv')?.checked; }
      if (t === 'tcp' || t === 'ssl' || t === 'dns') v.host = g('mm-host')?.value;
      if (t === 'tcp' || t === 'ssl') v.port = g('mm-port')?.value;
      if (t === 'ssl') v.sslMinDaysLeft = g('mm-ssldays')?.value;
      if (t === 'dns') { v.dnsRecordType = g('mm-dnstype')?.value; v.dnsExpectedValues = g('mm-dnsexp')?.value; }
      if (t === 'heartbeat') v.graceSec = g('mm-grace')?.value;
      return v;
    };
    modal.querySelector('#mm-type').addEventListener('change', () => {
      const v = capture();
      modal.querySelector('#mm-type-fields').innerHTML = typeFields(v.type, v);
      const ct = modal.querySelector('[data-copy-token]');
      if (ct) ct.addEventListener('click', () => copyText(existing?.heartbeatToken ?? '', 'Heartbeat token copied'));
    });
    const ct0 = modal.querySelector('[data-copy-token]');
    if (ct0) ct0.addEventListener('click', () => copyText(existing?.heartbeatToken ?? '', 'Heartbeat token copied'));
    modal.querySelector('[data-cancel]').addEventListener('click', close);
    modal.querySelector('#mm-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = capture();
      const errEl = modal.querySelector('#mm-err');
      errEl.hidden = true;
      const body = { name: v.name, type: v.type, intervalSec: v.intervalSec, timeoutSec: v.timeoutSec, maxRetries: v.maxRetries, slaTargetPct: v.slaTargetPct, groupName: v.groupName, tags: v.tags, paused: v.paused };
      const t = v.type;
      if (t === 'http' || t === 'keyword') {
        body.url = v.url; body.method = v.method; body.headers = v.headers; body.expectedStatus = v.expectedStatus;
        if (t === 'keyword') { body.keyword = v.keyword; body.keywordInverted = v.keywordInverted; }
        if (v.body && ['POST', 'PUT'].includes(String(v.method).toUpperCase())) body.body = v.body;
      }
      if (t === 'tcp' || t === 'ssl' || t === 'dns') body.host = v.host;
      if (t === 'tcp' || t === 'ssl') body.port = v.port;
      if (t === 'ssl') body.sslMinDaysLeft = v.sslMinDaysLeft;
      if (t === 'dns') { body.dnsRecordType = v.dnsRecordType; body.dnsExpectedValues = v.dnsExpectedValues; }
      if (t === 'heartbeat') body.graceSec = v.graceSec;
      const saveBtn = modal.querySelector('#mm-save');
      saveBtn.disabled = true;
      try {
        if (existing) {
          const patch = { ...body };
          if (t !== 'http' && t !== 'keyword') { delete patch.url; delete patch.method; delete patch.headers; delete patch.body; delete patch.expectedStatus; }
          if (t !== 'keyword') { delete patch.keyword; delete patch.keywordInverted; }
          if (t !== 'ssl') delete patch.sslMinDaysLeft;
          if (t !== 'dns') { delete patch.dnsRecordType; delete patch.dnsExpectedValues; }
          if (t !== 'heartbeat') delete patch.graceSec;
          if (t === 'tcp') delete patch.sslMinDaysLeft;
          await api(`/api/monitors/${encodeURIComponent(existing.id)}`, { method: 'PATCH', body: patch });
          toast('Monitor saved');
        } else {
          await api('/api/monitors', { method: 'POST', body });
          toast('Monitor created — first probe within seconds');
        }
        close();
        await loadMonitors();
        if (S.route.section === 'monitors') paintMonitorGrid();
        if (S.route.section === 'monitor' && existing) renderMonitorDetail(existing.id);
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      } finally { saveBtn.disabled = false; }
    });
    modal.querySelector('#mm-name').focus();
  }

  // ══════════════════════════ MONITOR DETAIL ═══════════════════════════════════
  async function renderMonitorDetail(id) {
    const main = $('#main');
    const key = id ?? S.route.arg;
    main.innerHTML = `<a href="#/monitors" class="kv">← back to monitors</a><div class="page-head" style="margin-top:8px"><h2>Monitor</h2></div>${skeleton(3)}`;
    if (!key) { location.hash = '#/monitors'; return; }
    let d;
    try { d = await api(`/api/monitors/${encodeURIComponent(key)}`); }
    catch (e) {
      main.innerHTML = `<a href="#/monitors" class="kv">← back to monitors</a>${errorBanner(e.message, '#/monitors')}`;
      return;
    }
    S.detail = d;
    const m = d.monitor;
    paintMonitorDetail();
  }
  function paintMonitorDetail() {
    const main = $('#main');
    const d = S.detail;
    const m = d.monitor;
    const st = statusOf(m);
    const sla = d.sla ?? {};
    const target = m.type === 'tcp' || m.type === 'ssl' ? `${m.host}:${m.port}` : m.type === 'dns' ? `${m.dnsRecordType || 'A'} ${m.host}` : m.type === 'heartbeat' ? `heartbeat · grace ${m.graceSec ?? 300}s` : m.url || '';
    main.innerHTML = `
      <a href="#/monitors" class="kv">← back to monitors</a>
      <div class="page-head" style="margin-top:8px">
        <div>
          <h2 style="display:flex;gap:10px;align-items:center">${esc(m.name)} ${pill(st)}</h2>
          <div class="sub" style="margin-top:4px">${typeChip(m)} ${m.paused ? '<span class="chip">paused</span>' : ''}</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn ghost sm" data-act="refresh" title="Refresh">${ico('refresh', 14)}</button>
          ${isAdmin() ? `
            <button class="btn ghost sm" data-act="pause">${ico(m.paused ? 'play' : 'pause', 14)} ${m.paused ? 'Resume' : 'Pause'}</button>
            <button class="btn ghost sm" data-act="edit">${ico('pencil', 14)} Edit</button>
            <button class="btn ghost sm" data-act="del">${ico('trash', 14)} Delete</button>` : ''}
        </div>
      </div>
      <div class="card">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;align-items:center">
          <div class="kv">public badge — embed anywhere</div>
          <div class="row-actions">
            <button class="btn ghost sm" data-act="copy-badge">${ico('copy', 13)} Copy badge markdown</button>
            <a class="btn ghost sm" href="${esc(origin())}/badge/${esc(m.id)}.svg" target="_blank" rel="noopener">${ico('external', 13)} Open SVG</a>
          </div>
        </div>
        <img src="/badge/${esc(m.id)}.svg" alt="uptime badge for ${esc(m.name)}" style="margin-top:8px;height:20px" width="200">
      </div>
      <div class="card">
        ${bucketsHtml(m.recent)}
        <div style="display:flex;gap:18px;flex-wrap:wrap;margin-top:10px">
          <div><div class="kv">uptime 24h</div><div class="uptime-big ${m.uptime24h == null ? '' : m.uptime24h >= 99 ? 'good' : m.uptime24h < 95 ? 'bad' : ''}">${fmtPct(m.uptime24h)}</div></div>
          <div><div class="kv">last latency</div><div class="uptime-big">${fmtMs(m.lastLatencyMs)}</div></div>
          <div><div class="kv">last check</div><div class="uptime-big" style="font-size:16px;line-height:2">${esc(fmtAgo(m.lastAt))}</div></div>
          ${m.lastStatus ? `<div><div class="kv">last status</div><div class="uptime-big" style="font-size:16px;line-height:2">${esc(m.lastStatus)}</div></div>` : ''}
          ${m.ssl?.daysLeft != null ? `<div><div class="kv">TLS days left</div><div class="uptime-big ${m.ssl.daysLeft <= 21 ? 'bad' : 'good'}">${esc(m.ssl.daysLeft)}</div></div>` : ''}
        </div>
        ${m.lastOk === false && m.lastError ? `<div class="banner error" style="margin-top:10px">last failure: ${esc(m.lastError)}</div>` : ''}
      </div>
      <div class="card"><h3>Latency (ok probes, newest right)</h3>${sparkSvg(d.probes)}</div>
      <div class="card">
        <h3>SLA — last ${esc(sla.days ?? 30)} days</h3>
        <div class="sla-days" role="group" aria-label="SLA window">
          ${[30, 60, 90].map((n) => `<button data-days="${n}" class="${Number(sla.days ?? 30) === n ? 'active' : ''}">${n}d</button>`).join('')}
        </div>
        <div style="display:flex;gap:18px;flex-wrap:wrap;align-items:baseline">
          <div class="uptime-big ${sla.uptimePct == null ? '' : sla.uptimePct >= 99 ? 'good' : sla.uptimePct < 95 ? 'bad' : ''}">${fmtPct(sla.uptimePct)}</div>
          <span class="kv">${sla.total ?? 0} samples · ${sla.okCount ?? 0} ok / ${sla.failedCount ?? 0} failed${sla.target != null ? ` · target ${sla.target}% ${sla.targetMet ? 'met' : 'missed'}` : ''}${sla.samplesCapped ? ' · sample cap reached' : ''}</span>
        </div>
        <div style="display:flex;gap:16px;margin-top:8px;flex-wrap:wrap" class="kv">
          <span>p50 <b style="color:var(--ink)">${fmtMs(sla.p50)}</b></span>
          <span>p90 <b style="color:var(--ink)">${fmtMs(sla.p90)}</b></span>
          <span>p99 <b style="color:var(--ink)">${fmtMs(sla.p99)}</b></span>
        </div>
        ${(sla.perDay ?? []).length ? `<div class="table-wrap scroll" style="margin-top:12px"><table><thead><tr><th>day</th><th>probes</th><th>ok</th><th>uptime</th></tr></thead><tbody>
          ${sla.perDay.slice().reverse().map((r) => `<tr><td>${esc(r.date)}</td><td>${r.total}</td><td>${r.ok}</td><td>${r.uptimePct == null ? '—' : `${r.uptimePct}%`}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="kv" style="margin-top:8px">No probe history in this window yet.</p>'}
      </div>
      ${m.ssl?.expiresAt ? `<div class="card"><h3>TLS certificate</h3>
        <div class="kv">subject <b style="color:var(--ink)">${esc(m.ssl.subject ?? '—')}</b> · issuer ${esc(m.ssl.issuer ?? '—')} · expires ${esc(fmtDt(m.ssl.expiresAt))} (${esc(m.ssl.daysLeft)} days left) · checked ${esc(fmtAgo(m.ssl.checkedAt))}</div>
      </div>` : ''}
      ${m.type === 'heartbeat' ? `<div class="card"><h3>Dead-man switch</h3>
        <p class="kv">POST (or GET) to this URL at least every ${esc(m.graceSec ?? 300)} seconds. Silence beyond the grace period opens an incident.</p>
        ${isAdmin() && m.heartbeatToken ? `<p style="margin:8px 0 2px"><code class="inline">curl -X POST ${esc(origin())}/heartbeat/${esc(m.heartbeatToken)}</code> <button class="btn ghost sm" data-act="copy-curl">${ico('copy', 12)}</button></p>` : ''}
        <p class="kv" style="margin-top:6px">last beat: ${esc(fmtAgo(m.heartbeatLastAt))}</p>
      </div>` : ''}
      <div class="card">
        <h3>Incidents (${(d.incidents ?? []).length})</h3>
        <div id="det-incidents">${(d.incidents ?? []).length ? d.incidents.map(incidentRow).join('') : '<p class="kv">No incidents recorded for this monitor.</p>'}</div>
      </div>
      <div class="card">
        <h3>Recent probes (persisted, newest first)</h3>
        ${(d.probes ?? []).length ? `<div class="table-wrap scroll"><table><thead><tr><th>when</th><th>result</th><th>latency</th><th>status</th><th>detail</th></tr></thead><tbody>
          ${d.probes.map((p) => `<tr><td>${esc(fmtAgo(p.at))}</td><td>${p.ok ? `<span class="pill up">OK</span>` : `<span class="pill down">FAIL</span>`}</td><td>${fmtMs(p.latencyMs)}</td><td>${p.status ?? '—'}</td><td class="mono">${esc(truncate(p.error ?? p.kind ?? '', 70))}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="kv">No probes persisted yet.</p>'}
      </div>`;
    main.querySelectorAll('[data-days]').forEach((b) => b.addEventListener('click', async () => {
      try {
        const r = await api(`/api/monitors/${encodeURIComponent(m.id)}/sla?days=${b.dataset.days}`);
        d.sla = r; paintMonitorDetail();
      } catch (e) { toast(e.message, 'error'); }
    }));
    const act = async (name) => {
      if (name === 'refresh') return renderMonitorDetail(m.id);
      if (name === 'edit') return monitorModal(m);
      if (name === 'pause') {
        try { await api(`/api/monitors/${encodeURIComponent(m.id)}`, { method: 'PATCH', body: { paused: !m.paused } }); toast(m.paused ? 'Resumed' : 'Paused'); return renderMonitorDetail(m.id); }
        catch (e) { return toast(e.message, 'error'); }
      }
      if (name === 'del') {
        const ok = await confirmDialog({ title: `Delete ${m.name}?`, body: 'Scheduling stops and open incidents are resolved. This cannot be undone.', okLabel: 'Delete', danger: true });
        if (!ok) return;
        try { await api(`/api/monitors/${encodeURIComponent(m.id)}`, { method: 'DELETE' }); toast('Monitor deleted'); location.hash = '#/monitors'; }
        catch (e) { toast(e.message, 'error'); }
        return;
      }
      if (name === 'copy-badge') {
        return copyText(`[![${m.name}](${origin()}/badge/${m.id}.svg)](${origin()}/status)`, 'Badge markdown copied');
      }
      if (name === 'copy-curl') return copyText(`curl -X POST ${origin()}/heartbeat/${m.heartbeatToken}`, 'curl command copied');
    };
    main.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));
    main.querySelectorAll('[data-ack]').forEach((b) => b.addEventListener('click', async () => {
      try {
        const upd = await api(`/api/incidents/${encodeURIComponent(b.dataset.ack)}/ack`, { method: 'POST' });
        Object.assign(S.detail.incidents.find((x) => String(x.id) === String(upd.id)) ?? {}, upd);
        paintMonitorDetail();
        toast('Incident acknowledged');
      } catch (e) { toast(e.message, 'error'); }
    }));
  }

  // ═════════════════════════════ INCIDENTS ═════════════════════════════════════
  function incidentRow(inc) {
    return `
    <div class="card" style="margin:0 0 10px;border-left:4px solid ${inc.status === 'open' ? 'var(--bad)' : inc.status === 'acknowledged' ? 'var(--warn)' : 'var(--brand)'}">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
        <b>${esc(inc.monitorName ?? 'monitor')}</b>
        <span style="display:flex;gap:6px;align-items:center">
          ${(inc.flapCount ?? 0) > 0 ? `<span class="chip">flap x${inc.flapCount}</span>` : ''}
          <span class="pill ${esc(inc.status)}">${esc(inc.status)}</span>
        </span>
      </div>
      <div class="kv" style="margin-top:4px">${esc(inc.summary ?? '')}</div>
      ${inc.cause ? `<div class="mono kv" style="margin-top:2px">${esc(truncate(inc.cause, 140))}</div>` : ''}
      <div class="kv" style="margin-top:6px;display:flex;gap:14px;flex-wrap:wrap">
        <span>opened ${esc(fmtDt(inc.openedAt))}</span>
        ${inc.resolvedAt ? `<span>resolved ${esc(fmtAgo(inc.resolvedAt))} · lasted ${esc(fmtDur(inc.durationSec))}</span>` : ''}
        ${inc.ackBy ? `<span>acked by ${esc(inc.ackBy)}</span>` : ''}
      </div>
      ${inc.status !== 'resolved' && isAdmin() ? `<div class="row-actions" style="margin-top:8px"><button class="btn ghost sm" data-ack="${esc(inc.id)}" ${inc.status === 'acknowledged' ? 'disabled' : ''}>${ico('check', 13)} ${inc.status === 'acknowledged' ? 'Acknowledged' : 'Acknowledge'}</button></div>` : ''}
    </div>`;
  }
  async function renderIncidents() {
    const main = $('#main');
    main.innerHTML = `
      <div class="page-head">
        <div><h2>Incidents</h2><div class="sub">opened on failure, resolved on recovery, flapping suppressed</div></div>
        <div style="display:flex;gap:8px;align-items:center">
          <select id="inc-filter" aria-label="Filter incidents by status" style="max-width:180px">
            ${['all', 'open', 'acknowledged', 'resolved'].map((s) => `<option value="${s}" ${S.incFilter === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
          <button class="btn ghost sm" id="inc-refresh" title="Refresh">${ico('refresh', 14)}</button>
        </div>
      </div>
      <div id="inc-body">${skeleton(2)}</div>`;
    $('#inc-filter').addEventListener('change', (e) => { S.incFilter = e.target.value; paintIncidents(); });
    $('#inc-refresh').addEventListener('click', () => loadIncidents().then(paintIncidents));
    await loadIncidents();
    paintIncidents();
  }
  async function loadIncidents() {
    try {
      const q = S.incFilter === 'all' ? '' : `?status=${encodeURIComponent(S.incFilter)}`;
      const r = await api(`/api/incidents${q}`);
      S.incidents = r.data ?? [];
    } catch (e) { if (e.status !== 401) toast(`Failed to load incidents: ${e.message}`, 'error'); }
  }
  function paintIncidents() {
    const body = $('#inc-body'); if (!body) return;
    const list = S.incidents.filter((i) => S.incFilter === 'all' || i.status === S.incFilter);
    if (!list.length) { body.innerHTML = emptyState('alert', 'No incidents', S.incFilter === 'all' ? 'Nothing has gone down yet — long may it last.' : `No ${S.incFilter} incidents right now.`); return; }
    body.innerHTML = list.map(incidentRow).join('');
    body.querySelectorAll('[data-ack]').forEach((b) => b.addEventListener('click', async () => {
      try {
        const upd = await api(`/api/incidents/${encodeURIComponent(b.dataset.ack)}/ack`, { method: 'POST' });
        Object.assign(S.incidents.find((x) => String(x.id) === String(upd.id)) ?? {}, upd);
        paintIncidents();
        toast('Incident acknowledged');
      } catch (e) { toast(e.message, 'error'); }
    }));
  }

  // ═════════════════════════════ CHANNELS ══════════════════════════════════════
  async function renderChannels() {
    const main = $('#main');
    main.innerHTML = `
      <div class="page-head">
        <div><h2>Alert channels</h2><div class="sub">every alert fans out to all enabled channels; quiet hours are honored</div></div>
        ${isAdmin() ? `<button class="btn" id="ch-new">${ico('plus', 14)} New channel</button>` : ''}
      </div>
      <div id="ch-body">${skeleton(2)}</div>`;
    const nb = $('#ch-new'); if (nb) nb.addEventListener('click', () => channelModal(null));
    await paintChannels();
  }
  async function paintChannels() {
    const body = $('#ch-body'); if (!body) return;
    let data = [];
    try { data = (await api('/api/channels')).data ?? []; }
    catch (e) { body.innerHTML = errorBanner(e.message); return; }
    if (!data.length) {
      body.innerHTML = emptyState('bell', 'No alert channels yet', isAdmin() ? 'Add a webhook, email or telegram channel so incidents reach the on-call.' : 'Ask an admin to configure alert channels.',
        isAdmin() ? '<button class="btn" style="margin-top:12px" id="ch-empty-new">Add channel</button>' : '');
      const b = $('#ch-empty-new'); if (b) b.addEventListener('click', () => channelModal(null));
      return;
    }
    body.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>name</th><th>type</th><th>target</th><th>quiet hours</th><th>last test</th><th></th></tr></thead>
      <tbody>${data.map((c) => `<tr>
        <td><b>${esc(c.name)}</b>${c.enabled === false ? ' <span class="chip">disabled</span>' : ''}</td>
        <td><span class="chip green">${esc(c.type)}</span></td>
        <td class="mono">${esc(truncate(c.type === 'telegram' ? (c.chatId || c.target) : c.target, 44))}</td>
        <td class="kv">${c.quietStart && c.quietEnd ? `${esc(c.quietStart)} – ${esc(c.quietEnd)}` : '—'}</td>
        <td class="kv">${c.lastTestAt ? `${esc(fmtAgo(c.lastTestAt))} · ${c.lastTestOk ? '<span class="pill up">OK</span>' : '<span class="pill down">FAIL</span>'}` : 'never'}</td>
        <td><div class="row-actions">
          <button class="btn ghost sm" data-t="${esc(c.id)}" title="Send test alert">Test</button>
          ${isAdmin() ? `<button class="btn ghost sm" data-e="${esc(c.id)}">${ico('pencil', 13)}</button>
          <button class="btn ghost sm" data-d="${esc(c.id)}" title="Delete">${ico('trash', 13)}</button>` : ''}
        </div></td>
      </tr>`).join('')}</tbody></table></div>
      <p class="section-note">Delivery attempts (success, failure and quiet-hours skips) are logged — see Settings → delivery log.</p>`;
    body.querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', async () => {
      const c = data.find((x) => String(x.id) === b.dataset.t);
      b.disabled = true;
      try {
        const r = await api(`/api/channels/${encodeURIComponent(c.id)}/test`, { method: 'POST' });
        toast(r.ok ? `Test alert delivered via ${c.name}` : `Test failed: ${r.error ?? 'unknown'}`, r.ok ? 'ok' : 'error', 6000);
        paintChannels();
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    body.querySelectorAll('[data-e]').forEach((b) => b.addEventListener('click', () => {
      const c = data.find((x) => String(x.id) === b.dataset.e);
      channelModal(c);
    }));
    body.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', async () => {
      const c = data.find((x) => String(x.id) === b.dataset.d);
      const ok = await confirmDialog({ title: `Delete channel ${c.name}?`, body: 'Incidents will no longer fan out to this channel.', okLabel: 'Delete', danger: true });
      if (!ok) return;
      try { await api(`/api/channels/${encodeURIComponent(c.id)}`, { method: 'DELETE' }); toast('Channel deleted'); paintChannels(); }
      catch (e) { toast(e.message, 'error'); }
    }));
  }
  function channelModal(existing) {
    if (!isAdmin()) { toast('admin role required', 'error'); return; }
    const v = existing ?? { name: '', type: 'webhook', target: '', secret: '', botToken: '', chatId: '', quietStart: '', quietEnd: '', enabled: true };
    const { root, close } = openModal(`
      <div class="modal-head"><h3>${existing ? `Edit channel — ${esc(existing.name)}` : 'New alert channel'}</h3><button class="x-btn" aria-label="Close">${ico('x')}</button></div>
      <form id="ch-form">
        <label for="ch-name">Name</label><input id="ch-name" required maxlength="80" value="${esc(v.name)}" placeholder="On-call webhook">
        <label for="ch-type">Type</label><select id="ch-type">
          ${['webhook', 'email', 'telegram'].map((t) => `<option value="${t}" ${v.type === t ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
        <div id="ch-type-fields"></div>
        <div class="form-row">
          <div><label for="ch-qs">Quiet from (HH:MM)</label><input id="ch-qs" type="time" value="${esc(v.quietStart)}"></div>
          <div><label for="ch-qe">Quiet until (HH:MM)</label><input id="ch-qe" type="time" value="${esc(v.quietEnd)}"></div>
        </div>
        <p class="kv">During quiet hours alerts for this channel are skipped (logged honestly as skipped) instead of delivered.</p>
        <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="ch-enabled" style="width:auto" ${v.enabled !== false ? 'checked' : ''}> Enabled</label>
        <div class="form-error" id="ch-err" role="alert" hidden></div>
        <div class="form-actions">
          <button type="button" class="btn ghost" data-cancel>Cancel</button>
          <button type="submit" class="btn">${existing ? 'Save changes' : 'Create channel'}</button>
        </div>
      </form>`);
    const modal = root.querySelector('.modal');
    const typeFields = (t) => {
      if (t === 'webhook') return `
        <label for="ch-target">Webhook URL (POST, JSON payload)</label><input id="ch-target" value="${esc(v.target)}" placeholder="https://hooks.example.com/uptime">
        <label for="ch-secret">HMAC secret (optional — signs x-uptime-signature)</label><input id="ch-secret" value="${esc(v.secret)}" placeholder="shared secret">`;
      if (t === 'email') return `
        <label for="ch-target">Recipient email</label><input id="ch-target" type="email" value="${esc(v.target)}" placeholder="oncall@example.com">
        <p class="kv">Delivery rides the instance SMTP settings (SMTP_HOST/SMTP_USER/SMTP_PASS — see ENV.example). Without creds, email alerts are honestly skipped and logged.</p>`;
      return `
        <label for="ch-bt">Bot token</label><input id="ch-bt" value="${esc(v.botToken)}" placeholder="123456:ABC-DEF...">
        <label for="ch-cid">Chat ID</label><input id="ch-cid" value="${esc(v.chatId)}" placeholder="-1001234567890">`;
    };
    const tf = modal.querySelector('#ch-type-fields');
    tf.innerHTML = typeFields(modal.querySelector('#ch-type').value);
    modal.querySelector('#ch-type').addEventListener('change', (e) => { tf.innerHTML = typeFields(e.target.value); });
    modal.querySelector('[data-cancel]').addEventListener('click', close);
    modal.querySelector('#ch-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const g = (id) => modal.querySelector(`#${id}`);
      const t = g('ch-type').value;
      const body = {
        name: g('ch-name').value, type: t,
        quietStart: g('ch-qs').value, quietEnd: g('ch-qe').value,
        enabled: g('ch-enabled').checked,
      };
      if (t === 'webhook') { body.target = g('ch-target').value; body.secret = g('ch-secret').value; }
      if (t === 'email') body.target = g('ch-target').value;
      if (t === 'telegram') { body.botToken = g('ch-bt').value; body.chatId = g('ch-cid').value; body.target = body.chatId; }
      const btn = g('ch-form').querySelector('button[type="submit"]');
      btn.disabled = true;
      const errEl = g('ch-err');
      errEl.hidden = true;
      try {
        if (existing) {
          const patch = { ...body };
          if (t !== 'webhook') delete patch.secret;
          if (t !== 'telegram') { delete patch.botToken; }
          await api(`/api/channels/${encodeURIComponent(existing.id)}`, { method: 'PATCH', body: patch });
          toast('Channel saved');
        } else {
          await api('/api/channels', { method: 'POST', body });
          toast('Channel created');
        }
        close();
        paintChannels();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      } finally { btn.disabled = false; }
    });
  }

  // ═════════════════════════════ STATUS PAGES ══════════════════════════════════
  async function renderStatusPages() {
    const main = $('#main');
    main.innerHTML = `
      <div class="page-head">
        <div><h2>Status pages</h2><div class="sub">public pages at /status/&lt;slug&gt; with live SSE updates</div></div>
        ${isAdmin() ? `<button class="btn" id="sp-new">${ico('plus', 14)} New status page</button>` : ''}
      </div>
      <div id="sp-body">${skeleton(2)}</div>`;
    const nb = $('#sp-new'); if (nb) nb.addEventListener('click', () => statusPageModal(null));
    await paintStatusPages();
  }
  async function paintStatusPages() {
    const body = $('#sp-body'); if (!body) return;
    let data = [];
    try { data = (await api('/api/status-pages')).data ?? []; }
    catch (e) { body.innerHTML = errorBanner(e.message); return; }
    if (!data.length) {
      body.innerHTML = emptyState('globe', 'No status pages yet', isAdmin() ? 'Publish a public page that shows live monitor status at /status/your-slug.' : 'Ask an admin to publish a status page.',
        isAdmin() ? '<button class="btn" style="margin-top:12px" id="sp-empty-new">Create status page</button>' : '');
      const b = $('#sp-empty-new'); if (b) b.addEventListener('click', () => statusPageModal(null));
      return;
    }
    body.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>name</th><th>public url</th><th>monitors</th><th>message</th><th>updated</th><th></th></tr></thead>
      <tbody>${data.map((p) => `<tr>
        <td><b>${esc(p.name)}</b></td>
        <td><a href="${esc(origin())}/status/${esc(p.slug)}" target="_blank" rel="noopener" class="mono">/status/${esc(p.slug)} ${ico('external', 12)}</a></td>
        <td class="kv">${(p.monitorIds ?? []).length ? `${p.monitorIds.length} selected` : 'all monitors'}</td>
        <td class="kv">${esc(truncate(p.customMessage ?? '', 40))}</td>
        <td class="kv">${esc(fmtAgo(p.updatedAt))}</td>
        <td><div class="row-actions">
          <button class="btn ghost sm" data-copy="${esc(p.slug)}">${ico('copy', 13)}</button>
          ${isAdmin() ? `<button class="btn ghost sm" data-e="${esc(p.id)}">${ico('pencil', 13)}</button>
          <button class="btn ghost sm" data-d="${esc(p.id)}">${ico('trash', 13)}</button>` : ''}
        </div></td>
      </tr>`).join('')}</tbody></table></div>`;
    body.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => copyText(`${origin()}/status/${b.dataset.copy}`, 'Public link copied')));
    body.querySelectorAll('[data-e]').forEach((b) => b.addEventListener('click', async () => {
      const p = data.find((x) => String(x.id) === b.dataset.e);
      await loadMonitors();
      statusPageModal(p);
    }));
    body.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', async () => {
      const p = data.find((x) => String(x.id) === b.dataset.d);
      const ok = await confirmDialog({ title: `Delete status page "${p.name}"?`, body: `The public URL /status/${p.slug} will stop resolving.`, okLabel: 'Delete', danger: true });
      if (!ok) return;
      try { await api(`/api/status-pages/${encodeURIComponent(p.id)}`, { method: 'DELETE' }); toast('Status page deleted'); paintStatusPages(); }
      catch (e) { toast(e.message, 'error'); }
    }));
  }
  async function statusPageModal(existing) {
    if (!isAdmin()) { toast('admin role required', 'error'); return; }
    if (!S.monitors.length) await loadMonitors();
    const v = existing ?? { name: '', slug: '', customMessage: '', monitorIds: [] };
    const sel = new Set((v.monitorIds ?? []).map(String));
    const { root, close } = openModal(`
      <div class="modal-head"><h3>${existing ? `Edit status page — ${esc(existing.name)}` : 'New status page'}</h3><button class="x-btn" aria-label="Close">${ico('x')}</button></div>
      <form id="sp-form">
        <label for="sp-name">Name</label><input id="sp-name" required maxlength="120" value="${esc(v.name)}" placeholder="Acme Public Status">
        <label for="sp-slug">Slug (public URL part)</label><input id="sp-slug" maxlength="60" value="${esc(v.slug)}" placeholder="acme" pattern="[a-z0-9][a-z0-9-]*">
        <label for="sp-msg">Custom message (optional)</label><textarea id="sp-msg" maxlength="500" placeholder="All systems operational. Questions? status@example.com">${esc(v.customMessage)}</textarea>
        <label>Monitors to show (none selected = every monitor)</label>
        <div class="checks" id="sp-monitors">
          ${S.monitors.length ? S.monitors.map((m) => `<label><input type="checkbox" value="${esc(m.id)}" ${sel.has(String(m.id)) ? 'checked' : ''}> ${esc(m.name)}</label>`).join('') : '<span class="kv">No monitors exist yet.</span>'}
        </div>
        <div class="form-error" id="sp-err" role="alert" hidden></div>
        <div class="form-actions">
          <button type="button" class="btn ghost" data-cancel>Cancel</button>
          <button type="submit" class="btn">${existing ? 'Save changes' : 'Publish page'}</button>
        </div>
      </form>`);
    const modal = root.querySelector('.modal');
    modal.querySelector('[data-cancel]').addEventListener('click', close);
    modal.querySelector('#sp-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const g = (id) => modal.querySelector(`#${id}`);
      const body = {
        name: g('sp-name').value,
        slug: g('sp-slug').value,
        customMessage: g('sp-msg').value,
        monitorIds: [...modal.querySelectorAll('#sp-monitors input:checked')].map((i) => i.value),
      };
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      const errEl = g('sp-err');
      errEl.hidden = true;
      try {
        if (existing) { await api(`/api/status-pages/${encodeURIComponent(existing.id)}`, { method: 'PATCH', body }); toast('Status page saved'); }
        else { await api('/api/status-pages', { method: 'POST', body }); toast('Status page published'); }
        close();
        paintStatusPages();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      } finally { btn.disabled = false; }
    });
  }

  // ═════════════════════════════ SLA REPORTS ═══════════════════════════════════
  async function renderSla() {
    const main = $('#main');
    main.innerHTML = `
      <div class="page-head">
        <div><h2>SLA reports</h2><div class="sub">rolling uptime and latency percentiles computed from persisted probes</div></div>
        <div class="sla-days" style="margin:0" role="group" aria-label="SLA window">
          ${[30, 60, 90].map((n) => `<button data-days="${n}" class="${S.slaDays === n ? 'active' : ''}">${n}d</button>`).join('')}
        </div>
      </div>
      <div id="sla-body">${skeleton(2)}</div>`;
    main.querySelectorAll('[data-days]').forEach((b) => b.addEventListener('click', () => { S.slaDays = Number(b.dataset.days); renderSla(); }));
    const body = $('#sla-body');
    await loadMonitors();
    if (!S.monitors.length) { body.innerHTML = emptyState('chart', 'Nothing to report', 'Create monitors first — SLA rows appear as probes accumulate.'); return; }
    const rows = [];
    for (const m of S.monitors) {
      try { rows.push({ m, sla: await api(`/api/monitors/${encodeURIComponent(m.id)}/sla?days=${S.slaDays}`) }); }
      catch (e) { rows.push({ m, sla: null, err: e.message }); }
    }
    body.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>monitor</th><th>uptime</th><th>target</th><th>p50</th><th>p90</th><th>p99</th><th>samples</th><th></th></tr></thead>
      <tbody>${rows.map(({ m, sla, err }) => {
        const up = sla?.uptimePct;
        const met = sla?.targetMet;
        return `<tr>
          <td><a href="#/monitors/${encodeURIComponent(m.id)}"><b>${esc(m.name)}</b></a> <span class="chip">${esc(m.type)}</span></td>
          <td><span class="uptime-big" style="font-size:16px;color:${up == null ? 'var(--muted)' : up >= 99 ? 'var(--brand)' : up < 95 ? 'var(--bad)' : 'var(--warn)'}">${fmtPct(up)}</span></td>
          <td class="kv">${sla?.target != null ? `${sla.target}%` : '—'}</td>
          <td>${fmtMs(sla?.p50)}</td><td>${fmtMs(sla?.p90)}</td><td>${fmtMs(sla?.p99)}</td>
          <td class="kv">${sla ? `${sla.total}${sla.samplesCapped ? '+' : ''}` : '—'}</td>
          <td>${err ? `<span class="chip" title="${esc(err)}">error</span>` : met === true ? '<span class="pill up">MET</span>' : met === false ? '<span class="pill down">MISSED</span>' : ''}</td>
        </tr>`;
      }).join('')}</tbody></table></div>
      <p class="section-note">Percentiles are computed over ok probes only; the sample cap (20,000 per monitor) is surfaced per row when hit.</p>`;
  }

  // ═════════════════════════════ MAINTENANCE ═══════════════════════════════════
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  async function renderMaintenance() {
    const main = $('#main');
    main.innerHTML = `
      <div class="page-head">
        <div><h2>Maintenance windows</h2><div class="sub">recurring weekly windows suppress incidents and alerting</div></div>
        ${isAdmin() ? `<button class="btn" id="mw-new">${ico('plus', 14)} New window</button>` : ''}
      </div>
      <div id="mw-body">${skeleton(2)}</div>`;
    const nb = $('#mw-new'); if (nb) nb.addEventListener('click', () => maintenanceModal(null));
    await paintMaintenance();
  }
  async function paintMaintenance() {
    const body = $('#mw-body'); if (!body) return;
    let data = [];
    try { data = (await api('/api/maintenance')).data ?? []; }
    catch (e) { body.innerHTML = errorBanner(e.message); return; }
    if (!data.length) {
      body.innerHTML = emptyState('wrench', 'No maintenance windows', isAdmin() ? 'Schedule recurring work (e.g. Sundays 02:00-04:00) so deploys do not page anyone.' : 'Ask an admin to schedule maintenance windows.');
      return;
    }
    await loadMonitors();
    body.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>name</th><th>schedule</th><th>scope</th><th></th></tr></thead>
      <tbody>${data.map((w) => {
        const names = (w.monitorIds ?? []).map((id) => S.monitors.find((m) => String(m.id) === String(id))?.name ?? id);
        return `<tr>
          <td><b>${esc(w.name)}</b></td>
          <td class="kv">${esc(DAYS[w.dayOfWeek] ?? '?')} ${esc(w.startHHMM)}–${esc(w.endHHMM)}</td>
          <td class="kv">${names.length ? names.map((n) => `<span class="chip">${esc(truncate(n, 24))}</span>`).join(' ') : 'all monitors'}</td>
          <td><div class="row-actions">
            ${isAdmin() ? `<button class="btn ghost sm" data-e="${esc(w.id)}">${ico('pencil', 13)}</button>
            <button class="btn ghost sm" data-d="${esc(w.id)}">${ico('trash', 13)}</button>` : ''}
          </div></td>
        </tr>`;
      }).join('')}</tbody></table></div>`;
    body.querySelectorAll('[data-e]').forEach((b) => b.addEventListener('click', () => {
      maintenanceModal(data.find((x) => String(x.id) === b.dataset.e));
    }));
    body.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', async () => {
      const w = data.find((x) => String(x.id) === b.dataset.d);
      const ok = await confirmDialog({ title: `Delete window "${w.name}"?`, body: 'Alerting during this window will no longer be suppressed.', okLabel: 'Delete', danger: true });
      if (!ok) return;
      try { await api(`/api/maintenance/${encodeURIComponent(w.id)}`, { method: 'DELETE' }); toast('Window deleted'); paintMaintenance(); }
      catch (e) { toast(e.message, 'error'); }
    }));
  }
  async function maintenanceModal(existing) {
    if (!isAdmin()) { toast('admin role required', 'error'); return; }
    if (!S.monitors.length) await loadMonitors();
    const v = existing ?? { name: '', dayOfWeek: 0, startHHMM: '02:00', endHHMM: '04:00', monitorIds: [] };
    const sel = new Set((v.monitorIds ?? []).map(String));
    const { root, close } = openModal(`
      <div class="modal-head"><h3>${existing ? `Edit window — ${esc(existing.name)}` : 'New maintenance window'}</h3><button class="x-btn" aria-label="Close">${ico('x')}</button></div>
      <form id="mw-form">
        <label for="mw-name">Name</label><input id="mw-name" required maxlength="120" value="${esc(v.name)}" placeholder="Weekly deploys">
        <div class="form-row">
          <div><label for="mw-day">Day of week</label><select id="mw-day">${DAYS.map((d, i) => `<option value="${i}" ${Number(v.dayOfWeek) === i ? 'selected' : ''}>${d}</option>`).join('')}</select></div>
          <div><label for="mw-start">Start (HH:MM)</label><input id="mw-start" type="time" value="${esc(v.startHHMM)}"></div>
        </div>
        <div class="form-row"><div><label for="mw-end">End (HH:MM)</label><input id="mw-end" type="time" value="${esc(v.endHHMM)}"></div></div>
        <label>Limit to monitors (none selected = every monitor)</label>
        <div class="checks" id="mw-monitors">
          ${S.monitors.length ? S.monitors.map((m) => `<label><input type="checkbox" value="${esc(m.id)}" ${sel.has(String(m.id)) ? 'checked' : ''}> ${esc(m.name)}</label>`).join('') : '<span class="kv">No monitors exist yet.</span>'}
        </div>
        <div class="form-error" id="mw-err" role="alert" hidden></div>
        <div class="form-actions">
          <button type="button" class="btn ghost" data-cancel>Cancel</button>
          <button type="submit" class="btn">${existing ? 'Save changes' : 'Create window'}</button>
        </div>
      </form>`);
    const modal = root.querySelector('.modal');
    modal.querySelector('[data-cancel]').addEventListener('click', close);
    modal.querySelector('#mw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const g = (id) => modal.querySelector(`#${id}`);
      const body = {
        name: g('mw-name').value,
        dayOfWeek: Number(g('mw-day').value),
        startHHMM: g('mw-start').value,
        endHHMM: g('mw-end').value,
        monitorIds: [...modal.querySelectorAll('#mw-monitors input:checked')].map((i) => i.value),
      };
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      const errEl = g('mw-err');
      errEl.hidden = true;
      try {
        if (existing) { await api(`/api/maintenance/${encodeURIComponent(existing.id)}`, { method: 'PATCH', body }); toast('Window saved'); }
        else { await api('/api/maintenance', { method: 'POST', body }); toast('Window created'); }
        close();
        paintMaintenance();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      } finally { btn.disabled = false; }
    });
  }

  // ═════════════════════════════ AUDIT LOG ═════════════════════════════════════
  async function renderAudit() {
    const main = $('#main');
    main.innerHTML = `
      <div class="page-head">
        <div><h2>Audit log</h2><div class="sub">append-only record of security-relevant actions</div></div>
        <button class="btn ghost sm" id="au-refresh">${ico('refresh', 14)} Refresh</button>
      </div>
      <div id="au-body">${skeleton(2)}</div>`;
    $('#au-refresh').addEventListener('click', paintAudit);
    await paintAudit();
  }
  async function paintAudit() {
    const body = $('#au-body'); if (!body) return;
    let data = [];
    try { data = (await api('/api/audit?limit=200')).data ?? []; }
    catch (e) { body.innerHTML = errorBanner(e.message); return; }
    if (!data.length) { body.innerHTML = emptyState('list', 'Audit log is empty', 'Actions (logins, monitor changes, key creation...) will appear here.'); return; }
    body.innerHTML = `<div class="table-wrap scroll"><table>
      <thead><tr><th>when</th><th>actor</th><th>action</th><th>entity</th><th>detail</th></tr></thead>
      <tbody>${data.map((a) => `<tr>
        <td class="kv" style="white-space:nowrap">${esc(fmtAgo(a.at))}</td>
        <td class="kv">${esc(a.actorEmail ?? 'system')}</td>
        <td class="mono">${esc(a.action)}</td>
        <td class="kv">${esc(a.entity)}${a.entityId ? ` <span class="mono kv">(${esc(truncate(a.entityId, 14))})</span>` : ''}</td>
        <td class="mono kv">${esc(JSON.stringify(a.detail ?? {}).slice(0, 90))}</td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  // ═════════════════════════════ SETTINGS ══════════════════════════════════════
  async function renderSettings() {
    const main = $('#main');
    const u = S.me.user;
    main.innerHTML = `
      <div class="page-head"><div><h2>Settings</h2><div class="sub">profile, security, sessions and API keys</div></div></div>
      ${S.me.store?.memory ? `<div class="banner info">Honest mode: the storage plane is <b>in-memory</b> — data is ephemeral and survives only until restart. Configure bucket or Postgres creds (see ENV.example) for persistence.</div>` : ''}
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(320px,1fr))">
        <div class="card">
          <h3>Profile</h3>
          <div class="kv" style="display:grid;gap:4px">
            <span>name <b style="color:var(--ink)">${esc(u.name || '—')}</b></span>
            <span>email <b style="color:var(--ink)">${esc(u.email)}</b></span>
            <span>role <b style="color:var(--ink)">${esc(u.role)}</b></span>
            <span>org <b style="color:var(--ink)">${esc(S.me.org?.name ?? '—')}</b></span>
            <span>2FA <b style="color:var(--ink)">${u.totpEnabled ? 'enabled' : 'disabled'}</b></span>
          </div>
          <h3 style="margin-top:14px">Server</h3>
          <div class="kv" style="display:grid;gap:4px">
            <span>version <b style="color:var(--ink)">${esc(S.me.server?.version ?? '?')}</b></span>
            <span>store <b style="color:var(--ink)">${esc(S.me.store?.provider ?? '?')}</b></span>
            <span>probes scheduled <b style="color:var(--ink)">${esc(S.me.server?.engine?.scheduled ?? 0)}</b> · concurrency ${esc(S.me.server?.engine?.concurrency ?? '?')}</span>
            <span>server uptime ${esc(fmtDur(S.me.server?.uptimeSec))}</span>
          </div>
          <p class="copy-hint" style="margin-top:10px">Full machine-readable surface: <a href="/openapi.json" target="_blank" rel="noopener">/openapi.json</a></p>
        </div>
        <div class="card">
          <h3>Change password</h3>
          <form id="pw-form">
            <label for="pw-cur">Current password</label><input id="pw-cur" type="password" autocomplete="current-password" required>
            <label for="pw-next">New password (min 8 chars)</label><input id="pw-next" type="password" autocomplete="new-password" required minlength="8">
            <div class="form-error" id="pw-err" role="alert" hidden></div>
            <div class="form-actions"><button class="btn sm" type="submit">Update password</button></div>
          </form>
        </div>
        <div class="card">
          <h3>Two-factor authentication</h3>
          <p class="kv">${u.totpEnabled ? 'TOTP is enabled on this account. Disabling requires a valid code.' : 'Add a second factor (RFC 6238 TOTP) — any authenticator app works.'}</p>
          <div class="form-actions" style="justify-content:flex-start">
            ${u.totpEnabled ? '<button class="btn danger sm" id="tfa-disable">Disable 2FA</button>' : '<button class="btn sm" id="tfa-setup">Set up 2FA</button>'}
          </div>
        </div>
        <div class="card">
          <h3>Active sessions</h3>
          <div id="sess-body" class="kv">loading…</div>
        </div>
        ${isAdmin() ? `
        <div class="card" style="grid-column:1/-1">
          <h3>API keys</h3>
          <p class="section-note">Scoped keys for the rate-limited public API v1 (Authorization: Bearer sk_...). The full key is shown exactly once.</p>
          <div class="form-actions" style="justify-content:flex-start;margin:0 0 10px"><button class="btn sm" id="key-new">${ico('plus', 14)} New API key</button></div>
          <div id="keys-body" class="kv">loading…</div>
        </div>
        <div class="card" style="grid-column:1/-1">
          <h3>Alert delivery log</h3>
          <div id="del-body" class="kv">loading…</div>
        </div>` : ''}
      </div>`;
    $('#pw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('#pw-err');
      errEl.hidden = true;
      const cur = $('#pw-cur').value; const next = $('#pw-next').value;
      if (next.length < 8) { errEl.textContent = 'new password must be at least 8 characters'; errEl.hidden = false; return; }
      try {
        await api('/auth/password', { method: 'POST', body: { current: cur, next } });
        toast('Password updated');
        $('#pw-form').reset();
      } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
    });
    const tfaBtn = $('#tfa-setup'); if (tfaBtn) tfaBtn.addEventListener('click', twoFaSetupModal);
    const tfaDis = $('#tfa-disable'); if (tfaDis) tfaDis.addEventListener('click', twoFaDisableModal);
    paintSessions();
    if (isAdmin()) { paintKeys(); paintDeliveries(); }
  }
  async function paintSessions() {
    const body = $('#sess-body'); if (!body) return;
    try {
      const r = await api('/auth/sessions');
      const rows = r.data ?? [];
      if (!rows.length) { body.innerHTML = 'No active sessions.'; return; }
      body.innerHTML = `<div class="table-wrap"><table>
        <thead><tr><th>created</th><th>seen</th><th>client</th><th></th></tr></thead>
        <tbody>${rows.map((s) => `<tr>
          <td class="kv">${esc(fmtAgo(s.createdAt))}</td>
          <td class="kv">${esc(fmtAgo(s.lastSeenAt))}</td>
          <td class="kv mono">${esc(truncate(s.ua || 'unknown', 36))}${s.ip ? ` · ${esc(s.ip)}` : ''}${s.current ? ' <span class="chip green">this device</span>' : ''}</td>
          <td><button class="btn ghost sm" data-revoke="${esc(s.id)}" title="Revoke session">${ico('x', 13)}</button></td>
        </tr>`).join('')}</tbody></table></div>`;
      body.querySelectorAll('[data-revoke]').forEach((b) => b.addEventListener('click', async () => {
        try {
          await api(`/auth/sessions/${encodeURIComponent(b.dataset.revoke)}`, { method: 'DELETE' });
          toast('Session revoked');
          paintSessions();
        } catch (e) { toast(e.message, 'error'); }
      }));
    } catch (e) { body.textContent = e.message; }
  }
  async function paintKeys() {
    const body = $('#keys-body'); if (!body) return;
    try {
      const r = await api('/api/keys');
      const rows = (r.data ?? []).filter((k) => !k.revoked);
      if (!rows.length) { body.innerHTML = '<p class="kv">No API keys yet.</p>'; return; }
      body.innerHTML = `<div class="table-wrap"><table>
        <thead><tr><th>label</th><th>prefix</th><th>scopes</th><th>created</th><th>last used</th><th></th></tr></thead>
        <tbody>${rows.map((k) => `<tr>
          <td><b>${esc(k.label || 'unlabeled')}</b></td>
          <td class="mono">${esc(k.prefix)}…</td>
          <td>${(k.scopes ?? []).map((s) => `<span class="chip">${esc(s)}</span>`).join(' ')}</td>
          <td class="kv">${esc(fmtAgo(k.createdAt))}</td>
          <td class="kv">${k.lastUsedAt ? esc(fmtAgo(k.lastUsedAt)) : 'never'}</td>
          <td><button class="btn ghost sm" data-revoke="${esc(k.id)}">${ico('trash', 13)} Revoke</button></td>
        </tr>`).join('')}</tbody></table></div>`;
      body.querySelectorAll('[data-revoke]').forEach((b) => b.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: 'Revoke API key?', body: 'Integrations using this key will start receiving 401s immediately.', okLabel: 'Revoke', danger: true });
        if (!ok) return;
        try { await api(`/api/keys/${encodeURIComponent(b.dataset.revoke)}`, { method: 'DELETE' }); toast('API key revoked'); paintKeys(); }
        catch (e) { toast(e.message, 'error'); }
      }));
    } catch (e) { body.textContent = e.message; }
  }
  function keyModal() {
    const { root, close } = openModal(`
      <div class="modal-head"><h3>New API key</h3><button class="x-btn" aria-label="Close">${ico('x')}</button></div>
      <form id="key-form">
        <label for="key-label">Label</label><input id="key-label" required maxlength="80" placeholder="CI pipeline">
        <label>Scopes</label>
        <div class="checks">
          <label><input type="checkbox" name="scope" value="read:monitors" checked> read:monitors</label>
          <label><input type="checkbox" name="scope" value="read:status" checked> read:status</label>
          <label><input type="checkbox" name="scope" value="read:incidents" checked> read:incidents</label>
        </div>
        <div class="form-error" id="key-err" role="alert" hidden></div>
        <div class="form-actions"><button type="button" class="btn ghost" data-cancel>Cancel</button><button type="submit" class="btn">Create key</button></div>
      </form>
      <div id="key-result" hidden>
        <p class="kv">Copy the key now — it is <b>not</b> stored in plaintext and will not be shown again.</p>
        <p><code class="inline" id="key-value" style="font-size:13px"></code> <button class="btn ghost sm" id="key-copy">${ico('copy', 13)} Copy</button></p>
        <div class="form-actions"><button class="btn" data-done>Done</button></div>
      </div>`);
    const modal = root.querySelector('.modal');
    modal.querySelector('[data-cancel]').addEventListener('click', close);
    modal.querySelector('#key-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const scopes = [...modal.querySelectorAll('input[name="scope"]:checked')].map((i) => i.value);
      const errEl = modal.querySelector('#key-err');
      errEl.hidden = true;
      try {
        const r = await api('/api/keys', { method: 'POST', body: { label: modal.querySelector('#key-label').value, scopes } });
        modal.querySelector('#key-form').hidden = true;
        const res = modal.querySelector('#key-result');
        res.hidden = false;
        modal.querySelector('#key-value').textContent = r.key;
        modal.querySelector('#key-copy').addEventListener('click', () => copyText(r.key, 'API key copied'));
        modal.querySelector('[data-done]').addEventListener('click', () => { close(); paintKeys(); });
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      }
    });
  }
  async function paintDeliveries() {
    const body = $('#del-body'); if (!body) return;
    try {
      const r = await api('/api/deliveries?limit=30');
      const rows = r.data ?? [];
      if (!rows.length) { body.innerHTML = '<p class="kv">No alert deliveries logged yet.</p>'; return; }
      body.innerHTML = `<div class="table-wrap scroll"><table>
        <thead><tr><th>when</th><th>channel</th><th>kind</th><th>result</th><th>detail</th></tr></thead>
        <tbody>${rows.map((d) => `<tr>
          <td class="kv">${esc(fmtAgo(d.at))}</td>
          <td><b>${esc(d.channelName ?? d.channelId ?? '')}</b> <span class="chip">${esc(d.channelType ?? '')}</span></td>
          <td class="kv">${esc(d.kind)}</td>
          <td>${d.skipped ? `<span class="chip">skipped (${esc(d.skipped)})</span>` : d.ok ? '<span class="pill up">OK</span>' : '<span class="pill down">FAIL</span>'}</td>
          <td class="mono kv">${esc(truncate(d.error ?? '', 60))}</td>
        </tr>`).join('')}</tbody></table></div>`;
    } catch (e) { body.textContent = e.message; }
  }
  async function twoFaSetupModal() {
    const { root, close } = openModal(`
      <div class="modal-head"><h3>Set up two-factor auth</h3><button class="x-btn" aria-label="Close">${ico('x')}</button></div>
      <div id="tfa-body"><p class="kv">Generating secret…</p></div>`);
    const body = root.querySelector('#tfa-body');
    try {
      const r = await api('/auth/2fa/setup', { method: 'POST' });
      body.innerHTML = `
        <p class="kv">1. Scan this QR with your authenticator app (or paste the secret manually).</p>
        <div class="qr-box" id="tfa-qr">${r.qrSvg ?? `<p class="kv">QR unavailable — use the secret below.</p>`}</div>
        <p class="kv">Secret: <code class="inline">${esc(r.secret)}</code> <button class="btn ghost sm" id="tfa-copy">${ico('copy', 12)}</button></p>
        <p class="kv mono" style="word-break:break-all">${esc(r.otpauthUri)}</p>
        <form id="tfa-form">
          <label for="tfa-code">2. Enter the current 6-digit code</label>
          <input id="tfa-code" inputmode="numeric" maxlength="6" required placeholder="123456" style="max-width:160px">
          <div class="form-error" id="tfa-err" role="alert" hidden></div>
          <div class="form-actions"><button type="button" class="btn ghost" data-cancel>Cancel</button><button type="submit" class="btn">Enable 2FA</button></div>
        </form>`;
      root.querySelector('#tfa-copy').addEventListener('click', () => copyText(r.secret, 'Secret copied'));
      root.querySelector('[data-cancel]').addEventListener('click', close);
      root.querySelector('#tfa-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = root.querySelector('#tfa-err');
        errEl.hidden = true;
        try {
          await api('/auth/2fa/enable', { method: 'POST', body: { code: root.querySelector('#tfa-code').value } });
          S.me.user.totpEnabled = true;
          toast('Two-factor enabled');
          close();
          renderSettings();
        } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
      });
    } catch (err) { body.innerHTML = errorBanner(err.message); }
  }
  async function twoFaDisableModal() {
    const { root, close } = openModal(`
      <div class="modal-head"><h3>Disable two-factor auth</h3><button class="x-btn" aria-label="Close">${ico('x')}</button></div>
      <form id="tfad-form">
        <p class="kv">Confirm with a current code from your authenticator.</p>
        <label for="tfad-code">Code</label>
        <input id="tfad-code" inputmode="numeric" maxlength="6" required placeholder="123456" style="max-width:160px">
        <div class="form-error" id="tfad-err" role="alert" hidden></div>
        <div class="form-actions"><button type="button" class="btn ghost" data-cancel>Cancel</button><button type="submit" class="btn danger">Disable 2FA</button></div>
      </form>`);
    root.querySelector('[data-cancel]').addEventListener('click', close);
    root.querySelector('#tfad-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = root.querySelector('#tfad-err');
      errEl.hidden = true;
      try {
        await api('/auth/2fa/disable', { method: 'POST', body: { code: root.querySelector('#tfad-code').value } });
        S.me.user.totpEnabled = false;
        toast('Two-factor disabled');
        close();
        renderSettings();
      } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
    });
  }

  // ═════════════════════════════ COMMAND PALETTE ═══════════════════════════════
  function paletteItems() {
    const nav = NAV.filter((n) => !n.adminOnly || isAdmin()).map((n) => ({
      label: `Go to ${n.label}`, hint: 'navigate', run: () => { location.hash = `#/${n.section}`; },
    }));
    const actions = [
      { label: 'Toggle dark / light mode', hint: 'theme', run: toggleTheme },
      { label: 'Open kiosk NOC wall', hint: 'new tab', run: () => window.open('/kiosk', '_blank', 'noopener') },
      { label: 'View OpenAPI surface', hint: 'new tab', run: () => window.open('/openapi.json', '_blank', 'noopener') },
      { label: 'Sign out', hint: 'account', run: doLogout },
    ];
    if (isAdmin()) {
      actions.unshift(
        { label: 'New monitor', hint: 'create', run: () => monitorModal(null) },
        { label: 'New alert channel', hint: 'create', run: () => channelModal(null) },
        { label: 'New status page', hint: 'create', run: async () => { await loadMonitors(); statusPageModal(null); } },
        { label: 'New maintenance window', hint: 'create', run: async () => { await loadMonitors(); maintenanceModal(null); } },
        { label: 'New API key', hint: 'create', run: () => { location.hash = '#/settings'; render(); setTimeout(keyModal, 60); } },
      );
    }
    const mons = S.monitors.slice(0, 20).map((m) => ({
      label: `Monitor: ${m.name}`, hint: statusOf(m), run: () => { location.hash = `#/monitors/${encodeURIComponent(m.id)}`; },
    }));
    return [...nav, ...mons, ...actions];
  }
  function openPalette() {
    if (!S.me) return;
    const items = paletteItems();
    let sel = 0;
    let filtered = items;
    const root = document.createElement('div');
    root.className = 'palette';
    root.innerHTML = `
      <div class="palette-box" role="dialog" aria-modal="true" aria-label="Command palette">
        <input type="text" placeholder="Type a command or monitor name…" aria-label="Command palette search">
        <div class="palette-list" role="listbox"></div>
      </div>`;
    const close = () => { root.remove(); document.removeEventListener('keydown', onKey, true); };
    const paintList = () => {
      const list = root.querySelector('.palette-list');
      list.innerHTML = filtered.length
        ? filtered.map((it, i) => `<div class="palette-item${i === sel ? ' sel' : ''}" role="option" data-i="${i}"><span>${esc(it.label)}</span><span class="hint">${esc(it.hint)}</span></div>`).join('')
        : '<div class="palette-item"><span class="hint">no matches</span></div>';
      list.querySelectorAll('.palette-item[data-i]').forEach((el) => el.addEventListener('click', () => runItem(Number(el.dataset.i))));
      const s = list.querySelector('.sel'); if (s) s.scrollIntoView({ block: 'nearest' });
    };
    const runItem = (i) => { const it = filtered[i]; if (!it) return; close(); it.run(); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(filtered.length - 1, sel + 1); paintList(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); paintList(); }
      else if (e.key === 'Enter') { e.preventDefault(); runItem(sel); }
    };
    root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
    document.addEventListener('keydown', onKey, true);
    const input = root.querySelector('input');
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      filtered = q ? items.filter((it) => it.label.toLowerCase().includes(q) || it.hint.toLowerCase().includes(q)) : items;
      sel = 0; paintList();
    });
    overlayRoot.appendChild(root);
    paintList();
    input.focus();
  }
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
  });

  // ── poll fallback when SSE is offline (honest degradation) ───────────────────
  setInterval(async () => {
    if (!S.me || S.sseLive) return;
    const sec = S.route.section;
    if (sec === 'monitors') { await loadMonitors(); paintMonitorGrid(); }
    else if (sec === 'incidents') { await loadIncidents(); paintIncidents(); }
    else if (sec === 'monitor' && S.detail) {
      try { S.detail = await api(`/api/monitors/${encodeURIComponent(S.detail.monitor.id)}`); paintMonitorDetail(); } catch { /* transient */ }
    }
  }, 30000);
  // refresh relative timestamps once a minute
  setInterval(() => {
    if (!S.me) return;
    const sec = S.route.section;
    if (['monitors', 'incidents'].includes(sec) && overlayRoot.childElementCount === 0) {
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
      if (sec === 'monitors') paintMonitorGrid(); else paintIncidents();
    }
  }, 60000);

  // ── boot ─────────────────────────────────────────────────────────────────────
  async function boot() {
    app.innerHTML = `<div class="auth-wrap"><div class="auth-card"><div class="logo"><span class="mark">${ico('pulse', 14)}</span> Uptime Monitor</div><p class="kv" style="margin-top:10px">Starting…</p></div></div>`;
    try {
      S.me = await api('/auth/me');
      render();
      sseConnect();
    } catch {
      S.me = null;
      renderAuth();
    }
  }
  boot();
})();
