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
    download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
    users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
    card: 'M2 8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8zM2 10h20M6 15h4',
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
  // New toast system (track 2-b): icon disc, message, close button and a timed
  // progress hairline. Signature kept — toast(msg, kind, ms) — so every call
  // site keeps working unchanged.
  function toast(msg, kind = 'ok', ms = 4200) {
    const el = document.createElement('div');
    el.className = `toast${kind === 'error' ? ' error' : kind === 'warn' ? ' warn' : ''}`;
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    const glyph = kind === 'ok' ? '\u2713' : '!';
    el.innerHTML = `<span class="t-ico" aria-hidden="true">${glyph}</span><span class="t-msg">${esc(String(msg))}</span><button class="t-x" aria-label="Dismiss notification">\u00D7</button>`;
    el.style.setProperty('--toast-ms', `${ms}ms`); // progress hairline duration (CSS)
    el.querySelector('.t-x').addEventListener('click', () => el.remove());
    toastsEl.appendChild(el);
    setTimeout(() => { el.classList.add('t-out'); setTimeout(() => el.remove(), 260); }, ms);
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
    const detail = m.type === 'tcp' ? `${esc(m.host)}:${esc(m.port)}` : m.type === 'ssl' ? `${esc(m.host)}:${esc(m.port ?? 443)}` : m.type === 'dns' ? `${esc(m.dnsRecordType || 'A')} ${esc(m.host)}` : m.type === 'domain' ? `RDAP ${esc(m.host)}` : m.type === 'heartbeat' ? `grace ${esc(m.graceSec ?? 300)}s` : esc(truncate(m.url || '', 48));
    return `<span class="chip green">${esc(m.type)}</span> <span class="mono kv">${detail}</span>`;
  }
  function emptyState(icon, title, sub, ctaHtml = '') {
    return `<div class="empty"><div class="e-ico" aria-hidden="true">${ico(icon, 22)}</div><b>${esc(title)}</b><p class="kv" style="margin:6px 0 0">${esc(sub)}</p>${ctaHtml}</div>`;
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
      // Org-level events (track 2-b): approval decisions, suspensions and
      // billing confirmations refresh the session live so the waiting room
      // flips the moment the platform admin decides.
      es.addEventListener('org', (ev) => {
        try {
          const evt = JSON.parse(ev.data);
          if (evt.event === 'org.approve' || evt.event === 'org.activate') toast('Organization approved — unlocking your workspace', 'ok', 6000);
          else if (evt.event === 'org.reject') toast('Organization was not approved', 'error', 6000);
          else if (evt.event === 'org.suspend') toast('Organization suspended by the platform operator', 'warn', 6000);
          else if (evt.event === 'billing.subscription_active') toast(`Subscription active — ${evt.plan ?? ''}`, 'ok', 6000);
          recheckPending();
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
      <div class="auth-duo">
        <aside class="auth-side" aria-hidden="true">
          <div class="auth-side-in">
            <div class="logo" style="color:var(--ink)"><span class="mark">${ico('pulse', 14)}</span> Uptime Monitor</div>
            <h2 class="auth-side-h">Every service, watched. Every outage, told.</h2>
            <ul class="auth-side-list">
              <li>Probes every 10 to 60 seconds across HTTP, keyword, TCP, SSL, DNS and heartbeats.</li>
              <li>Incidents open, alert and resolve themselves — with updates and post-mortems.</li>
              <li>90-day public status pages your customers can subscribe to.</li>
              <li>SLA percentiles, team roles, audit log and scoped API keys.</li>
            </ul>
            <p class="auth-side-foot">Scrypt-hashed credentials · TOTP 2FA · signed webhooks</p>
          </div>
        </aside>
        <div class="auth-card">
        <div class="logo" style="margin-bottom:16px"><span class="mark">${ico('pulse', 14)}</span> Uptime Monitor</div>
        <h2 class="auth-title">${authMode === 'signup' ? 'Create your organization' : 'Welcome back'}</h2>
        <p class="auth-sub">${authMode === 'signup' ? 'Set up an organization, invite your team and publish your first status page in minutes. New organizations are reviewed by the platform administrator before monitoring starts.' : 'Sign in to your monitoring workspace.'}</p>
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
        <p class="auth-links"><a href="/">← Back to the homepage</a></p>
        <p class="store-note">${health ? esc(`v${health.version} · store: ${health.store?.provider}${health.store?.memory ? ' (in-memory, ephemeral)' : ''}`) : 'server unreachable — retry shortly'}</p>
        </div>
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
          const r = await api('/auth/signup', { method: 'POST', body: { orgName: f.orgName.value, name: f.name.value, email: f.email.value, password: f.password.value } });
          toast((r.org?.approval ?? 'pending') === 'pending' ? 'Organization created — pending platform admin approval' : 'Organization created — welcome');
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
    { section: 'team', label: 'Team', icon: 'users', grp: 'Organization', adminOnly: true },
    { section: 'billing', label: 'Billing and plans', icon: 'card', grp: 'Organization', adminOnly: true },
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
    const navFoot = S.me?.org ? `
      <div class="nav-foot">
        <div style="font-weight:750;font-size:12.5px;letter-spacing:-.01em">${esc(S.me.org.name ?? 'Organization')}</div>
        <div class="kv" style="margin-top:2px">${esc(S.me.billing?.planName ?? S.me.user?.role ?? '')} · ${esc(S.me.user?.email ?? '')}</div>
      </div>` : '';
    app.innerHTML = `
    <div class="shell">
      <div id="broadcast-root"></div>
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
        <nav class="sidebar" id="sidebar" aria-label="Main">${navHtml}${navFoot}</nav>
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
    team: renderTeam, billing: renderBilling, onboarding: renderOnboarding,
  };
  const TITLES = {
    monitors: ['Monitors', 'probes, status bars and uptime'], monitor: ['Monitor', 'detail, SLA and incidents'],
    incidents: ['Incidents', 'timeline with acknowledge'], channels: ['Alert channels', 'email, webhook, telegram, slack, discord, teams'],
    status: ['Status pages', 'public pages and their editors'], sla: ['SLA reports', 'rolling uptime and latency percentiles'],
    maintenance: ['Maintenance windows', 'recurring and one-off alert suppression'], audit: ['Audit log', 'who changed what, when'],
    settings: ['Settings', 'profile, security, sessions and API keys'],
    team: ['Team', 'invite teammates and manage roles'], billing: ['Billing and plans', 'subscription, checkout and invoices'],
    onboarding: ['Welcome', 'guided setup for your organization'],
  };
  async function render() {
    if (!S.me) { renderAuth(); return; }
    // pending/suspended/rejected organizations are pinned to the waiting room
    // BEFORE any section lookup — 'pending' is intentionally not in SECTIONS.
    if ((S.me.org?.approval ?? 'active') !== 'active') {
      if (S.route.section !== 'pending') { location.hash = '#/pending'; S.route = parseHash(); }
      sseClose();
      document.title = 'Pending approval — Uptime Monitor';
      renderPending();
      return;
    }
    if (S.route.section === 'pending') { location.hash = '#/monitors'; S.route = parseHash(); }
    S.route = parseHash();
    // '#/monitors/<id>' renders the detail section; plain '#/monitors' the grid
    if (S.route.section === 'monitors' && S.route.arg) S.route.section = 'monitor';
    if (S.route.section === 'onboarding' && !isAdmin()) { location.hash = '#/monitors'; S.route = parseHash(); }
    if (!SECTIONS[S.route.section]) { location.hash = '#/monitors'; return; }
    // G11 onboarding: first-run guided setup for newly approved orgs
    if (S.me.org && S.me.org.onboarded !== true && isAdmin() && S.route.section !== 'onboarding') {
      try {
        const r = await api('/api/monitors');
        if (!(r.data ?? []).length && !sessionStorage.getItem('um-onboarded')) { location.hash = '#/onboarding'; S.route = parseHash(); }
        else { S.monitors = r.data ?? []; }
      } catch { /* gate below handles it */ }
    }
    if (!$('#main')) buildShell();
    else {
      // refresh active nav + store chip without rebuilding the whole shell
      const navKey = S.route.section === 'monitor' ? 'monitors' : S.route.section;
      document.querySelectorAll('.nav-item').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#/${navKey}`));
      const chip = $('#store-chip');
      if (chip && S.me.store) chip.textContent = `${S.me.store.provider ?? 'unknown'}${S.me.store.memory ? ' · ephemeral' : ''}`;
    }
    closeSidebar();
    paintBroadcast();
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
          <a class="btn ghost sm" href="/api/export/monitors.csv" download title="Export monitors as CSV">${ico('download', 14)} CSV</a>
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
  const MON_TYPES = ['http', 'keyword', 'tcp', 'ssl', 'dns', 'heartbeat', 'domain'];
  function monitorModal(existing) {
    if (!isAdmin()) { toast('admin role required', 'error'); return; }
    const vals = existing ? {
      name: existing.name ?? '', type: existing.type ?? 'http', url: existing.url ?? '', method: existing.method ?? 'GET',
      headers: existing.headers ? Object.entries(existing.headers).map(([k, v]) => `${k}: ${v}`).join('\n') : '',
      body: existing.body ?? '', expectedStatus: `${existing.expectMin ?? 200}-${existing.expectMax ?? 299}`,
      keyword: existing.keyword ?? '', keywordInverted: !!existing.keywordInverted,
      jsonPath: existing.jsonPath ?? '', jsonExpected: existing.jsonExpected ?? '',
      host: existing.host ?? '', port: existing.port ?? '', sslMinDaysLeft: existing.sslMinDaysLeft ?? 21,
      domainMinDaysLeft: existing.domainMinDaysLeft ?? 30,
      dnsRecordType: existing.dnsRecordType ?? 'A', dnsExpectedValues: (existing.dnsExpectedValues ?? []).join(', '),
      graceSec: existing.graceSec ?? 300, intervalSec: existing.intervalSec ?? 60, timeoutSec: existing.timeoutSec ?? 10,
      maxRetries: existing.maxRetries ?? 0, slaTargetPct: existing.slaTargetPct ?? '', groupName: existing.groupName ?? '',
      tags: (existing.tags ?? []).join(', '), paused: !!existing.paused,
    } : {
      name: '', type: 'http', url: '', method: 'GET', headers: '', body: '', expectedStatus: '200-299',
      keyword: '', keywordInverted: false, jsonPath: '', jsonExpected: '', host: '', port: '', sslMinDaysLeft: 21,
      dnsRecordType: 'A', dnsExpectedValues: '', graceSec: 300, domainMinDaysLeft: 30, intervalSec: 60, timeoutSec: 10,
      maxRetries: 0, slaTargetPct: '', groupName: '', tags: '', paused: false,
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
      ${hs ? `
        <div class="form-row">
          <div><label for="mm-jsonpath">JSON-path assertion (optional)</label><input id="mm-jsonpath" value="${esc(v.jsonPath ?? '')}" placeholder="status.state"></div>
          <div><label for="mm-jsonexp">JSON expected substring (optional)</label><input id="mm-jsonexp" value="${esc(v.jsonExpected ?? '')}" placeholder="ok"></div>
        </div>
        <p class="kv">When set, the response body is parsed as JSON and the dot path must resolve — with an expected substring it must contain it. Pair with /healthz-style JSON APIs.</p>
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
      ${t === 'domain' ? `
        <label for="mm-host">Domain</label><input id="mm-host" value="${esc(v.host)}" placeholder="example.com">
        <label for="mm-domaindays">Alert when the domain expires within (days)</label><input id="mm-domaindays" type="number" min="1" max="365" value="${esc(v.domainMinDaysLeft ?? 30)}">
        <p class="kv">Expiry rides RDAP over HTTPS (registry-authoritative). Works for .com, .net, .org, .dev and every registry that runs RDAP.</p>
      ` : ''}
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
        v.jsonPath = g('mm-jsonpath')?.value ?? ''; v.jsonExpected = g('mm-jsonexp')?.value ?? '';
      }
      if (t === 'keyword') { v.keyword = g('mm-keyword')?.value; v.keywordInverted = g('mm-kwinv')?.checked; }
      if (t === 'tcp' || t === 'ssl' || t === 'dns' || t === 'domain') v.host = g('mm-host')?.value;
      if (t === 'tcp' || t === 'ssl') v.port = g('mm-port')?.value;
      if (t === 'ssl') v.sslMinDaysLeft = g('mm-ssldays')?.value;
      if (t === 'domain') v.domainMinDaysLeft = g('mm-domaindays')?.value;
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
        body.jsonPath = v.jsonPath || ''; body.jsonExpected = v.jsonExpected || '';
        if (t === 'keyword') { body.keyword = v.keyword; body.keywordInverted = v.keywordInverted; }
        if (v.body && ['POST', 'PUT'].includes(String(v.method).toUpperCase())) body.body = v.body;
      }
      if (t === 'tcp' || t === 'ssl' || t === 'dns' || t === 'domain') body.host = v.host;
      if (t === 'tcp' || t === 'ssl') body.port = v.port;
      if (t === 'ssl') body.sslMinDaysLeft = v.sslMinDaysLeft;
      if (t === 'domain') body.domainMinDaysLeft = v.domainMinDaysLeft;
      if (t === 'dns') { body.dnsRecordType = v.dnsRecordType; body.dnsExpectedValues = v.dnsExpectedValues; }
      if (t === 'heartbeat') body.graceSec = v.graceSec;
      const saveBtn = modal.querySelector('#mm-save');
      saveBtn.disabled = true;
      try {
        if (existing) {
          const patch = { ...body };
          if (t !== 'http' && t !== 'keyword') { delete patch.url; delete patch.method; delete patch.headers; delete patch.body; delete patch.expectedStatus; delete patch.jsonPath; delete patch.jsonExpected; }
          if (t !== 'keyword') { delete patch.keyword; delete patch.keywordInverted; }
          if (t !== 'ssl') delete patch.sslMinDaysLeft;
          if (t !== 'domain') delete patch.domainMinDaysLeft;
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
            <a class="btn ghost sm" href="/api/export/monitors/${esc(m.id)}/probes.csv" download>Probe CSV</a>
          </div>
        </div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px">
          <img src="/badge/${esc(m.id)}.svg" alt="uptime badge for ${esc(m.name)}" style="height:20px">
          <img src="/badge/${esc(m.id)}.svg?style=flat-square&size=sm" alt="small flat-square badge" style="height:18px">
          <img src="/badge/${esc(m.id)}.svg?style=for-the-badge" alt="for-the-badge style badge" style="height:28px">
          <img src="/badge/${esc(m.id)}.svg?style=plastic&size=lg" alt="large plastic badge" style="height:30px">
          <img src="/badge/${esc(m.id)}.svg?orientation=vertical&size=lg" alt="vertical badge" style="height:60px">
        </div>
        <p class="copy-hint" style="margin-top:6px">Sizes: ?size=sm|md|lg — styles: ?style=flat|flat-square|rounded|plastic|for-the-badge — orientation=vertical — cache-safe with ETag + max-age 60s. Full reference: /docs/badges.</p>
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
    main.querySelectorAll('[data-upd]').forEach((b) => b.addEventListener('click', () => {
      const inc = S.detail.incidents.find((x) => String(x.id) === b.dataset.upd);
      if (inc) incidentUpdateModal(inc);
    }));
    main.querySelectorAll('[data-pm]').forEach((b) => b.addEventListener('click', () => {
      const inc = S.detail.incidents.find((x) => String(x.id) === b.dataset.pm);
      if (inc) postMortemModal(inc);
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
      ${(inc.updates ?? []).length ? `<div class="kv" style="margin-top:4px">${(inc.updates ?? []).length} update${(inc.updates ?? []).length === 1 ? '' : 's'}${inc.postMortem ? ' · post-mortem written' : ''}</div>` : (inc.postMortem ? '<div class="kv" style="margin-top:4px">post-mortem written</div>' : '')}
      ${isAdmin() ? incidentActionsHtml(inc) : ''}
    </div>`;
  }
  async function renderIncidents() {
    const main = $('#main');
    main.innerHTML = `
      <div class="page-head">
        <div><h2>Incidents</h2><div class="sub">opened on failure, resolved on recovery, flapping suppressed</div></div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <a class="btn ghost sm" href="/api/export/incidents.csv" download>CSV</a>
          <a class="btn ghost sm" href="/api/export/incidents.json" download>JSON</a>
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
    body.querySelectorAll('[data-upd]').forEach((b) => b.addEventListener('click', () => {
      const inc = S.incidents.find((x) => String(x.id) === b.dataset.upd);
      if (inc) incidentUpdateModal(inc);
    }));
    body.querySelectorAll('[data-pm]').forEach((b) => b.addEventListener('click', () => {
      const inc = S.incidents.find((x) => String(x.id) === b.dataset.pm);
      if (inc) postMortemModal(inc);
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
    const v = existing ?? { name: '', type: 'webhook', target: '', secret: '', botToken: '', chatId: '', quietStart: '', quietEnd: '', reNotifySec: 0, enabled: true };
    const { root, close } = openModal(`
      <div class="modal-head"><h3>${existing ? `Edit channel — ${esc(existing.name)}` : 'New alert channel'}</h3><button class="x-btn" aria-label="Close">${ico('x')}</button></div>
      <form id="ch-form">
        <label for="ch-name">Name</label><input id="ch-name" required maxlength="80" value="${esc(v.name)}" placeholder="On-call webhook">
        <label for="ch-type">Type</label><select id="ch-type">
          ${['webhook', 'email', 'slack', 'discord', 'teams', 'telegram'].map((t) => `<option value="${t}" ${v.type === t ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
        <div id="ch-type-fields"></div>
        <div class="form-row">
          <div><label for="ch-qs">Quiet from (HH:MM)</label><input id="ch-qs" type="time" value="${esc(v.quietStart)}"></div>
          <div><label for="ch-qe">Quiet until (HH:MM)</label><input id="ch-qe" type="time" value="${esc(v.quietEnd)}"></div>
        </div>
        <p class="kv">During quiet hours alerts for this channel are skipped (logged honestly as skipped) instead of delivered.</p>
        <div class="form-row">
          <div><label for="ch-renotify">Repeat alert while an incident stays open (seconds)</label><input id="ch-renotify" type="number" min="0" max="86400" value="${esc(v.reNotifySec ?? 0)}"></div>
        </div>
        <p class="kv">Repeat policy (escalation): 0 sends one alert per incident; a value like 900 re-sends the down alert to this channel every 15 minutes until the incident resolves. Quiet hours still apply to repeats.</p>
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
      if (t === 'slack') return `
        <label for="ch-target">Slack incoming webhook URL</label><input id="ch-target" value="${esc(v.target)}" placeholder="https://hooks.slack.com/services/...">
        <p class="kv">Alerts post as formatted Slack messages (subject + body).</p>`;
      if (t === 'discord') return `
        <label for="ch-target">Discord webhook URL</label><input id="ch-target" value="${esc(v.target)}" placeholder="https://discord.com/api/webhooks/...">
        <p class="kv">Alerts post as Discord messages from the Uptime Monitor webhook.</p>`;
      if (t === 'teams') return `
        <label for="ch-target">Microsoft Teams connector URL</label><input id="ch-target" value="${esc(v.target)}" placeholder="https://outlook.office.com/webhook/...">
        <p class="kv">Alerts post as Teams message cards.</p>`;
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
        reNotifySec: Math.max(0, Math.min(86400, Number(g('ch-renotify').value) || 0)),
        enabled: g('ch-enabled').checked,
      };
      if (t === 'webhook') { body.target = g('ch-target').value; body.secret = g('ch-secret').value; }
      if (t === 'email' || t === 'slack' || t === 'discord' || t === 'teams') body.target = g('ch-target').value;
      if (t === 'telegram') { body.botToken = g('ch-bt').value; body.chatId = g('ch-cid').value; body.target = body.chatId; }
      const btn = g('ch-form').querySelector('button[type="submit"]');
      btn.disabled = true;
      const errEl = g('ch-err');
      errEl.hidden = true;
      try {
        if (existing) {
          const patch = { ...body };
          if (t !== 'webhook') delete patch.secret;
          if (t !== 'telegram') { delete patch.botToken; delete patch.chatId; }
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
        const sched = (w.kind === 'once')
          ? `${esc(new Date(w.startAt).toLocaleString())} → ${esc(new Date(w.endAt).toLocaleString())}`
          : `${esc(DAYS[w.dayOfWeek] ?? '?')} ${esc(w.startHHMM)}–${esc(w.endHHMM)}`;
        return `<tr>
          <td><b>${esc(w.name)}</b> <span class="chip">${esc(w.kind === 'once' ? 'one-off' : 'weekly')}</span></td>
          <td class="kv">${sched}</td>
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
    const v = existing ?? { name: '', kind: 'weekly', dayOfWeek: 0, startHHMM: '02:00', endHHMM: '04:00', startAt: '', endAt: '', monitorIds: [] };
    const sel = new Set((v.monitorIds ?? []).map(String));
    const { root, close } = openModal(`
      <div class="modal-head"><h3>${existing ? `Edit window — ${esc(existing.name)}` : 'New maintenance window'}</h3><button class="x-btn" aria-label="Close">${ico('x')}</button></div>
      <form id="mw-form">
        <label for="mw-name">Name</label><input id="mw-name" required maxlength="120" value="${esc(v.name)}" placeholder="Weekly deploys">
        <label for="mw-kind">Kind</label><select id="mw-kind"><option value="weekly" ${v.kind !== 'once' ? 'selected' : ''}>weekly (recurring)</option><option value="once" ${v.kind === 'once' ? 'selected' : ''}>one-off (exact window)</option></select>
        <div id="mw-weekly-fields">
        <div class="form-row">
          <div><label for="mw-day">Day of week</label><select id="mw-day">${DAYS.map((d, i) => `<option value="${i}" ${Number(v.dayOfWeek) === i ? 'selected' : ''}>${d}</option>`).join('')}</select></div>
          <div><label for="mw-start">Start (HH:MM)</label><input id="mw-start" type="time" value="${esc(v.startHHMM)}"></div>
        </div>
        <div class="form-row"><div><label for="mw-end">End (HH:MM)</label><input id="mw-end" type="time" value="${esc(v.endHHMM)}"></div></div>
        </div>
        <div id="mw-once-fields" style="display:none">
        <div class="form-row">
          <div><label for="mw-once-start">Start (local datetime)</label><input id="mw-once-start" type="datetime-local" value="${esc(v.startAt ? new Date(v.startAt).toISOString().slice(0, 16) : '')}"></div>
          <div><label for="mw-once-end">End (local datetime)</label><input id="mw-once-end" type="datetime-local" value="${esc(v.endAt ? new Date(v.endAt).toISOString().slice(0, 16) : '')}"></div>
        </div>
        </div>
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
    const kindSync = () => {
      const once = modal.querySelector('#mw-kind').value === 'once';
      modal.querySelector('#mw-weekly-fields').style.display = once ? 'none' : 'block';
      modal.querySelector('#mw-once-fields').style.display = once ? 'block' : 'none';
    };
    modal.querySelector('#mw-kind').addEventListener('change', kindSync);
    kindSync();
    modal.querySelector('[data-cancel]').addEventListener('click', close);
    modal.querySelector('#mw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const g = (id) => modal.querySelector(`#${id}`);
      const kind = g('mw-kind').value;
      const body = {
        name: g('mw-name').value,
        kind,
        monitorIds: [...modal.querySelectorAll('#mw-monitors input:checked')].map((i) => i.value),
      };
      if (kind === 'once') {
        const s = g('mw-once-start').value; const en = g('mw-once-end').value;
        if (s) body.startAt = new Date(s).toISOString();
        if (en) body.endAt = new Date(en).toISOString();
      } else {
        body.dayOfWeek = Number(g('mw-day').value);
        body.startHHMM = g('mw-start').value;
        body.endHHMM = g('mw-end').value;
      }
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
        ${isAdmin() ? `
        <div class="card">
          <h3>Weekly executive digest</h3>
          <p class="kv">Every Monday morning the owner receives a plain-text summary: fleet state, rolling 24h uptime per monitor, incidents opened and resolved in the last 7 days, and the current plan.</p>
          <div class="form-actions" style="justify-content:flex-start">
            <label style="display:flex;gap:8px;align-items:center;margin:0"><input type="checkbox" id="digest-toggle" style="width:auto"> Email me the weekly digest</label>
          </div>
          <p class="copy-hint" id="digest-state">checking…</p>
        </div>` : ''}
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
    const keyNew = $('#key-new'); if (keyNew) keyNew.addEventListener('click', keyModal);
    const digestToggle = $('#digest-toggle');
    if (digestToggle) {
      api('/api/org/digest').then((r) => {
        digestToggle.checked = r.digestWeekly === true;
        const st = $('#digest-state');
        if (st) st.textContent = r.lastSentAt ? `last digest sent ${fmtAgo(r.lastSentAt)}` : 'no digest sent yet';
      }).catch(() => { const st = $('#digest-state'); if (st) st.textContent = 'digest state unavailable'; });
      digestToggle.addEventListener('change', async () => {
        try {
          const r = await api('/api/org/digest', { method: 'POST', body: { enabled: digestToggle.checked } });
          toast(r.digestWeekly ? 'Weekly digest enabled' : 'Weekly digest disabled');
        } catch (e) { toast(e.message, 'error'); digestToggle.checked = !digestToggle.checked; }
      });
    }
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

  // ═════════════════════════════ BROADCAST (G13) ═══════════════════════════════
  function paintBroadcast() {
    const root = document.getElementById('broadcast-root');
    if (!root) return;
    const b = S.me?.broadcast;
    const dismissed = sessionStorage.getItem('um-bc-dismissed');
    if (!b?.message || dismissed === String(b.at)) { root.innerHTML = ''; return; }
    root.innerHTML = `<div class="banner ${b.level === 'critical' ? 'error' : b.level === 'warn' ? 'warn' : 'info'}" style="margin:0;border-radius:0;display:flex;gap:10px;align-items:center">
      <span style="flex:1"><b>${esc(b.level)}:</b> ${esc(b.message)}</span>
      <button class="btn ghost sm" id="bc-dismiss" aria-label="Dismiss broadcast">Dismiss</button>
    </div>`;
    const d = document.getElementById('bc-dismiss');
    if (d) d.addEventListener('click', () => { sessionStorage.setItem('um-bc-dismissed', String(b.at)); root.innerHTML = ''; });
  }

  // ═════════════════════════════ PENDING APPROVAL (G2) ═════════════════════════
  function renderPending() {
    const approval = S.me?.org?.approval ?? 'pending';
    const reason = S.me?.org?.rejectionReason ?? null;
    const copy = {
      pending: ['Awaiting platform approval', 'Your organization was created and is queued for approval by the platform administrator. Monitoring unlocks the moment it is approved — this page checks automatically, and a live stream notifies it the second the decision lands.'],
      suspended: ['Organization suspended', 'A platform administrator has suspended this organization. Contact the platform operator to restore access.'],
      rejected: ['Organization not approved', 'This organization was not approved for use of the platform. Contact the platform operator for details.'],
    }[approval] ?? ['Awaiting platform approval', 'Your organization is queued for review.'];
    app.innerHTML = `
    <div class="pending-wrap">
      <div class="pending-card">
        <div class="pending-icon">${approval === 'pending' ? '\u2026' : '!'}</div>
        <h2 style="font-size:20px">${esc(copy[0])}</h2>
        <p class="kv" style="margin:10px 0 0">${esc(copy[1])}</p>
        ${reason ? `<div class="banner warn" style="margin-top:14px;text-align:left"><b>Reason:</b> ${esc(reason)}</div>` : ''}
        <div class="kv" style="margin:14px 0;display:grid;gap:2px">
          <span>org <b style="color:var(--ink)">${esc(S.me?.org?.name ?? '—')}</b></span>
          <span>signed in as <b style="color:var(--ink)">${esc(S.me?.user?.email ?? '—')}</b></span>
          <span>state <b style="color:var(--ink)">${esc(approval)}</b></span>
        </div>
        <div class="row-actions" style="justify-content:center">
          <button class="btn ghost sm" id="pend-refresh">Check again</button>
          <button class="btn ghost sm" id="pend-logout">Sign out</button>
        </div>
        <p class="store-note">status auto-refreshes every 20 seconds</p>
      </div>
    </div>`;
    document.getElementById('pend-refresh').addEventListener('click', recheckPending);
    document.getElementById('pend-logout').addEventListener('click', doLogout);
    // Track 2-b: the waiting room rides the same SSE realtime hub — the org
    // event fires the moment the platform admin decides, so the flip is live
    // instead of waiting for the 20s poll.
    sseConnect();
  }
  async function recheckPending() {
    try {
      S.me = await api('/auth/me');
      const approval = S.me.org?.approval ?? 'pending';
      toast(approval === 'active' ? 'Organization approved — welcome aboard' : `Status: ${approval}`, approval === 'active' ? 'ok' : 'warn');
      render();
    } catch (e) { toast(e.message, 'error'); }
  }
  setInterval(() => { if (S.me && (S.me.org?.approval ?? 'active') !== 'active') recheckPending(); }, 20000);

  // ═════════════════════════════ ONBOARDING (G11, track 2-b) ══════════════════
  const ONB_STEPS = ['Monitor', 'Alerts', 'Status page', 'Embed'];
  function onbSteps(done) {
    return `<div class="steps" aria-hidden="true">${ONB_STEPS.map((_, i) => `<span class="${i < done ? 'done' : i === done ? 'now' : ''}"></span>`).join('')}</div>
    <div class="onb-labels" aria-hidden="true">${ONB_STEPS.map((l, i) => `<span class="${i <= done ? 'on' : ''}">${esc(l)}</span>`).join('')}</div>`;
  }
  async function renderOnboarding() {
    const main = $('#main'); if (!main) { location.hash = '#/monitors'; return; }
    const step = S.onbStep ?? 0;
    let monCount = 0;
    try { monCount = ((await api('/api/monitors')).data ?? []).length; } catch { /* handled by gate */ }
    if (monCount > 0 && !S.onbStay) { sessionStorage.setItem('um-onboarded', '1'); }
    main.innerHTML = `
      <div class="card" style="max-width:680px;margin:0 auto;padding:24px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <h2 style="font-size:19px">Welcome to Uptime Monitor</h2>
          <button class="btn ghost sm" id="onb-skip">Skip setup</button>
        </div>
        <p class="kv" style="margin:6px 0 0">Three quick steps: your first monitor, an alert channel, and a public status page. You can do all of this later from the dashboard.</p>
        ${onbSteps(step)}
        <div id="onb-body"></div>
      </div>`;
    document.getElementById('onb-skip').addEventListener('click', finishOnboarding);
    const body = document.getElementById('onb-body');
    if (step === 0) {
      body.innerHTML = `
        <h3 style="margin-top:14px">Step 1 — create your first monitor</h3>
        <label for="ob-name">Monitor name</label><input id="ob-name" placeholder="Payments API" maxlength="120">
        <label for="ob-url">URL to watch</label><input id="ob-url" placeholder="https://api.example.com/health">
        <div class="form-row">
          <div><label for="ob-type">Type</label><select id="ob-type"><option value="http">http</option><option value="keyword">keyword</option><option value="tcp">tcp</option><option value="ssl">ssl</option><option value="dns">dns</option><option value="heartbeat">heartbeat</option></select></div>
          <div><label for="ob-interval">Interval (seconds)</label><input id="ob-interval" type="number" min="10" max="86400" value="60"></div>
        </div>
        <div class="form-error" id="ob-err" role="alert" hidden></div>
        <div class="form-actions"><button class="btn" id="ob-create">Create monitor</button></div>`;
      document.getElementById('ob-create').addEventListener('click', async () => {
        const errEl = document.getElementById('ob-err'); errEl.hidden = true;
        const type = document.getElementById('ob-type').value;
        const bodyOut = { name: document.getElementById('ob-name').value, type, intervalSec: document.getElementById('ob-interval').value };
        if (type === 'http' || type === 'keyword') bodyOut.url = document.getElementById('ob-url').value;
        else bodyOut.host = document.getElementById('ob-url').value;
        try {
          await api('/api/monitors', { method: 'POST', body: bodyOut });
          toast('Monitor created — first probe within seconds');
          S.onbStep = 1; renderOnboarding();
        } catch (e) { errEl.textContent = e.message; errEl.hidden = false; }
      });
    } else if (step === 1) {
      body.innerHTML = `
        <h3 style="margin-top:14px">Step 2 — where should alerts go?</h3>
        <label for="ob-chname">Channel name</label><input id="ob-chname" placeholder="On-call email" maxlength="80">
        <label for="ob-chtype">Type</label><select id="ob-chtype"><option value="email">email</option><option value="webhook">webhook (HMAC-signed)</option><option value="slack">slack</option><option value="discord">discord</option><option value="teams">microsoft teams</option><option value="telegram">telegram</option></select>
        <label for="ob-chtarget">Target</label><input id="ob-chtarget" placeholder="oncall@company.com or https://hooks... ">
        <p class="hint">Webhook payloads are JSON with an optional shared secret; slack/discord/teams ride their native incoming-webhook formats.</p>
        <div class="form-error" id="ob-err" role="alert" hidden></div>
        <div class="form-actions">
          <button class="btn ghost" id="ob-skip2">Do this later</button>
          <button class="btn" id="ob-create2">Create channel</button>
        </div>
        <div id="ob-verify" hidden>
          <div class="banner info" style="margin-top:14px">Channel created. Send a test alert to verify it lands — that is your alert-path proof.</div>
          <div class="form-actions"><button class="btn" id="ob-test">Send test alert now</button></div>
        </div>`;
      const mk = async () => {
        const errEl = document.getElementById('ob-err'); errEl.hidden = true;
        const t = document.getElementById('ob-chtype').value;
        const target = document.getElementById('ob-chtarget').value;
        try {
          const r = await api('/api/channels', { method: 'POST', body: { name: document.getElementById('ob-chname').value, type: t, target } });
          S.onbChannelId = r.id ?? null;
          toast('Alert channel created');
          document.getElementById('ob-verify').hidden = false;
          document.getElementById('ob-create2').disabled = true;
          document.getElementById('ob-skip2').textContent = 'Continue';
        } catch (e) { errEl.textContent = e.message; errEl.hidden = false; }
      };
      document.getElementById('ob-create2').addEventListener('click', mk);
      document.getElementById('ob-skip2').addEventListener('click', () => { S.onbStep = 2; renderOnboarding(); });
      const testBtn = document.getElementById('ob-test');
      if (testBtn) testBtn.addEventListener('click', async () => {
        testBtn.disabled = true;
        try {
          const r = await api(`/api/channels/${encodeURIComponent(S.onbChannelId)}/test`, { method: 'POST' });
          toast(r.ok ? 'Test alert delivered — check the inbox' : `Test failed: ${r.error ?? 'unknown'}`, r.ok ? 'ok' : 'error', 6000);
        } catch (e) { toast(e.message, 'error'); }
        finally { testBtn.disabled = false; }
      });
    } else if (step === 2) {
      body.innerHTML = `
        <h3 style="margin-top:14px">Step 3 — publish a status page</h3>
        <label for="ob-spname">Status page name</label><input id="ob-spname" placeholder="Company Status" maxlength="120">
        <p class="hint">The public URL becomes /status/&lt;your-name&gt; with a live banner, 90-day bands, the incident timeline, maintenance windows, an email subscribe hook and an RSS feed.</p>
        <div class="form-error" id="ob-err" role="alert" hidden></div>
        <div class="form-actions">
          <button class="btn ghost" id="ob-skip3">Do this later</button>
          <button class="btn" id="ob-create3">Publish page</button>
        </div>
        <div id="ob-slugbox" hidden style="margin-top:12px">
          <div class="banner info" style="margin:0">Published. Next: embed the compact variant anywhere.</div>
          <label>Embed snippet (compact iframe variant)</label>
          <textarea id="ob-embed" readonly rows="3" style="font-family:var(--mono);font-size:11.5px"></textarea>
          <div class="form-actions"><button class="btn ghost sm" id="ob-copy-embed">${ico('copy', 13)} Copy embed code</button><button class="btn sm" id="ob-next4">Continue</button></div>
        </div>`;
      const mk = async () => {
        const errEl = document.getElementById('ob-err'); errEl.hidden = true;
        try {
          const r = await api('/api/status-pages', { method: 'POST', body: { name: document.getElementById('ob-spname').value } });
          S.onbSlug = r.slug ?? null;
          toast('Status page published');
          const box = document.getElementById('ob-slugbox');
          box.hidden = false;
          document.getElementById('ob-create3').disabled = true;
          document.getElementById('ob-skip3').textContent = 'Continue';
          const embed = `<iframe src="${origin()}/status/${encodeURIComponent(r.slug ?? '')}?embed=1" style="width:100%;height:420px;border:0;border-radius:12px" title="Status" loading="lazy"></iframe>`;
          document.getElementById('ob-embed').value = embed;
        } catch (e) { errEl.textContent = e.message; errEl.hidden = false; }
      };
      document.getElementById('ob-create3').addEventListener('click', mk);
      document.getElementById('ob-skip3').addEventListener('click', () => { S.onbStep = 3; renderOnboarding(); });
      const copyBtn = document.getElementById('ob-copy-embed');
      if (copyBtn) copyBtn.addEventListener('click', () => copyText(document.getElementById('ob-embed').value, 'Embed code copied'));
      const next4 = document.getElementById('ob-next4');
      if (next4) next4.addEventListener('click', () => { S.onbStep = 3; renderOnboarding(); });
    } else {
      const links = [];
      if (S.onbSlug) links.push(`<a href="/status/${encodeURIComponent(S.onbSlug)}" target="_blank" rel="noopener">Open your status page</a>`);
      body.innerHTML = `
        <div class="banner info" style="margin-top:14px">Setup complete — your organization is ready. The probe engine is already cycling.</div>
        ${links.length ? `<p class="kv" style="margin:10px 0 0">${links.join(' · ')}</p>` : ''}
        <div class="row-actions" style="justify-content:flex-end">
          <button class="btn" id="ob-done">Open dashboard</button>
        </div>`;
      document.getElementById('ob-done').addEventListener('click', finishOnboarding);
    }
  }
  async function finishOnboarding() {
    try { await api('/api/org', { method: 'PATCH', body: { onboarded: true } }); } catch { /* best effort */ }
    sessionStorage.setItem('um-onboarded', '1');
    S.me = await api('/auth/me').catch(() => S.me);
    S.onbStep = 0;
    location.hash = '#/monitors';
    render();
  }

  // ═════════════════════════════ TEAM (G7) ═════════════════════════════════════
  async function renderTeam() {
    const main = $('#main');
    main.innerHTML = `
      <div class="page-head">
        <div><h2>Team</h2><div class="sub">owner, admins and viewers of ${esc(S.me?.org?.name ?? 'your organization')}</div></div>
        <button class="btn" id="tm-invite">${ico('plus', 14)} Invite teammate</button>
      </div>
      <div id="tm-body">${skeleton(2)}</div>`;
    document.getElementById('tm-invite').addEventListener('click', teamInviteModal);
    await paintTeam();
  }
  async function paintTeam() {
    const body = $('#tm-body'); if (!body) return;
    let data = [];
    try { data = (await api('/api/team')).data ?? []; }
    catch (e) { body.innerHTML = errorBanner(e.message); return; }
    body.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>member</th><th>role</th><th>2FA</th><th>last login</th><th></th></tr></thead>
      <tbody>${data.map((u) => `<tr>
        <td><b>${esc(u.email)}</b><div class="kv">${esc(u.name || '—')}${String(u.id) === String(S.me?.user?.id) ? ' · you' : ''}</div></td>
        <td><span class="chip ${u.role === 'owner' ? 'green' : ''}">${esc(u.role)}</span></td>
        <td class="kv">${u.totpEnabled ? 'enabled' : '—'}</td>
        <td class="kv">${esc(fmtAgo(u.lastLoginAt))}</td>
        <td><div class="row-actions">
          ${u.role !== 'owner' && String(u.id) !== String(S.me?.user?.id) ? `
            <select data-role="${esc(u.id)}" aria-label="Change role" style="max-width:120px">
              <option value="viewer" ${u.role === 'viewer' ? 'selected' : ''}>viewer</option>
              <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option>
            </select>
            <button class="btn ghost sm" data-remove="${esc(u.id)}">Remove</button>` : ''}
        </div></td>
      </tr>`).join('')}</tbody></table></div>
      <p class="section-note">Invited members can sign in immediately; their access is governed by this organization's approval state.</p>`;
    body.querySelectorAll('[data-role]').forEach((sel) => sel.addEventListener('change', async () => {
      try { await api(`/api/team/${encodeURIComponent(sel.dataset.role)}`, { method: 'PATCH', body: { role: sel.value } }); toast('Role updated'); }
      catch (e) { toast(e.message, 'error'); paintTeam(); }
    }));
    body.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', async () => {
      const u = data.find((x) => String(x.id) === b.dataset.remove);
      const ok = await confirmDialog({ title: `Remove ${u.email}?`, body: 'Their sessions are revoked immediately and they lose access.', okLabel: 'Remove', danger: true });
      if (!ok) return;
      try { await api(`/api/team/${encodeURIComponent(b.dataset.remove)}`, { method: 'DELETE' }); toast('Member removed'); paintTeam(); }
      catch (e) { toast(e.message, 'error'); }
    }));
  }
  function teamInviteModal() {
    const { root, close } = openModal(`
      <div class="modal-head"><h3>Invite teammate</h3><button class="x-btn" aria-label="Close">${ico('x')}</button></div>
      <form id="ti-form">
        <label for="ti-email">Email</label><input id="ti-email" type="email" required placeholder="teammate@company.com">
        <label for="ti-name">Name (optional)</label><input id="ti-name" maxlength="120">
        <label for="ti-pass">Temporary password (min 8 chars)</label><input id="ti-pass" type="text" required minlength="8" placeholder="they can change it after signing in">
        <label for="ti-role">Role</label><select id="ti-role"><option value="viewer">viewer — read-only</option><option value="admin">admin — can manage monitors, channels, incidents</option></select>
        <div class="form-error" id="ti-err" role="alert" hidden></div>
        <div class="form-actions"><button type="button" class="btn ghost" data-cancel>Cancel</button><button type="submit" class="btn">Add member</button></div>
      </form>`);
    const modal = root.querySelector('.modal');
    modal.querySelector('[data-cancel]').addEventListener('click', close);
    modal.querySelector('#ti-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = modal.querySelector('#ti-err'); errEl.hidden = true;
      try {
        await api('/api/team', { method: 'POST', body: { email: modal.querySelector('#ti-email').value, name: modal.querySelector('#ti-name').value, password: modal.querySelector('#ti-pass').value, role: modal.querySelector('#ti-role').value } });
        toast('Teammate added — share the temporary password securely');
        close(); paintTeam();
      } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
    });
  }

  // ═════════════════════════════ BILLING (G3) ══════════════════════════════════
  async function renderBilling() {
    const main = $('#main');
    main.innerHTML = `
      <div class="page-head">
        <div><h2>Billing and plans</h2><div class="sub">subscription, secure checkout and invoice records</div></div>
        <button class="btn ghost sm" id="bl-refresh">${ico('refresh', 14)}</button>
      </div>
      <div id="bl-body">${skeleton(2)}</div>`;
    document.getElementById('bl-refresh').addEventListener('click', renderBilling);
    const body = $('#bl-body');
    let d;
    try { d = await api('/api/billing'); }
    catch (e) { body.innerHTML = errorBanner(e.message); return; }
    const sub = d.subscription;
    const plans = d.plans ?? [];
    body.innerHTML = `
      <div class="card">
        <h3>Current subscription</h3>
        ${sub ? `<div class="billing-current">
          <div><div class="kv">plan</div><div class="uptime-big" style="font-size:20px">${esc(sub.planName ?? sub.planId)}</div></div>
          <div><div class="kv">status</div><div><span class="chip ${sub.status === 'active' ? 'green' : sub.status === 'past_due' ? 'amber' : ''}">${esc(sub.status)}</span></div></div>
          <div><div class="kv">period ends</div><div><b style="color:var(--ink)">${esc(String(sub.periodEnd ?? '—').slice(0, 10))}</b></div></div>
          <div><div class="kv">auto-renew</div><div><b style="color:var(--ink)">${sub.autoRenew === false ? 'off' : 'on'}</b></div></div>
          ${sub.status === 'active' && sub.autoRenew !== false ? `<div style="flex:1"></div><button class="btn ghost sm" id="bl-cancel">Cancel renewal</button>` : ''}
        </div>` : '<p class="kv">No subscription yet — you are on the free legacy tier with no limits. Choose a plan below to support the platform and unlock higher limits.</p>'}
        ${d.pendingPlan ? `<div class="banner info" style="margin-top:12px">Downgrade to <b>${esc(d.pendingPlan.name ?? '')}</b> is scheduled to take effect ${esc(String(d.pendingEffective ?? '').slice(0, 10) || 'at period end')}. <button class="btn ghost sm" id="bl-undo-downgrade" style="margin-left:8px">Undo</button></div>` : ''}
        ${!d.billingConfigured ? '<div class="banner warn" style="margin-top:12px">Checkout is not configured on this deployment (missing gateway keys in env) — plans can still be viewed and the free tier activated.</div>' : ''}
      </div>
      <div class="grid" style="margin-top:14px">${plans.map((p) => {
        const current = sub && sub.planId === p.id && sub.status === 'active';
        const cheaper = sub && sub.status === 'active' && Number(p.priceMonthly) < Number(sub.amount ?? 0);
        return `<div class="card price-card ${current ? 'featured' : ''}">
          <div style="display:flex;justify-content:space-between;align-items:center"><h3>${esc(p.name)}</h3>${current ? '<span class="chip green">current</span>' : ''}</div>
          <div class="price">${Number(p.priceMonthly) === 0 ? 'Free' : `$${Number(p.priceMonthly)}`}<small>${Number(p.priceMonthly) === 0 ? '' : ' / month'}</small></div>
          <p class="kv" style="margin:0">${esc(p.maxMonitors)} monitors · ${esc(p.minIntervalSec)}s interval</p>
          <ul>${(p.features ?? []).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
          ${current ? '' : cheaper ? `<button class="btn ghost" data-downgrade="${esc(p.id)}" style="margin-top:14px">Schedule downgrade</button><p class="copy-hint" style="margin-top:6px">Takes effect at period end — no charge now.</p>` : `<button class="btn ${Number(p.priceMonthly) === 0 ? 'ghost' : ''}" data-plan="${esc(p.id)}" style="margin-top:14px">${Number(p.priceMonthly) === 0 ? 'Activate free tier' : 'Choose plan'}</button>`}
        </div>`;
      }).join('')}</div>
      <div class="card invoices" style="margin-top:14px">
        <h3>Invoices and receipts</h3>
        ${(d.invoices ?? []).length ? `<div class="table-wrap"><table>
          <thead><tr><th>number</th><th>plan</th><th>amount</th><th>status</th><th>created</th><th>period</th></tr></thead>
          <tbody>${d.invoices.map((i) => `<tr>
            <td class="n">#${esc(i.number)}</td>
            <td>${esc(i.planName ?? '')}</td>
            <td class="kv">${esc(i.amount ?? 0)} ${esc(i.currency ?? 'USD')}</td>
            <td><span class="chip ${i.status === 'paid' ? 'green' : i.status === 'due' ? 'amber' : 'red'}">${esc(i.status)}</span></td>
            <td class="kv">${esc(fmtAgo(i.createdAt))}</td>
            <td class="kv">${esc(String(i.periodStart ?? '').slice(0, 10))} → ${esc(String(i.periodEnd ?? '').slice(0, 10))}</td>
          </tr>`).join('')}</tbody></table></div>` : '<p class="kv">No invoices yet.</p>'}
      </div>`;
    body.querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const r = await api('/api/billing/checkout', { method: 'POST', body: { planId: b.dataset.plan } });
        if (r.activated) {
          toast('Free tier activated');
          renderBilling();
          return;
        }
        if (r.link) {
          toast('Opening secure checkout…');
          window.location.href = r.link;
          return;
        }
        throw new Error('gateway returned no checkout link');
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    const cancelBtn = document.getElementById('bl-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Cancel auto-renewal?', body: 'Service continues until the end of the paid period; the subscription then expires.', okLabel: 'Cancel renewal', danger: true });
      if (!ok) return;
      try { await api('/api/billing/cancel', { method: 'POST' }); toast('Auto-renewal cancelled'); renderBilling(); }
      catch (e) { toast(e.message, 'error'); }
    });
    body.querySelectorAll('[data-downgrade]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const r = await api('/api/billing/downgrade', { method: 'POST', body: { planId: b.dataset.downgrade } });
        toast(`Downgrade scheduled — effective ${String(r.effective ?? '').slice(0, 10) || 'at period end'}`);
        renderBilling();
      } catch (e) { toast(e.message, 'error'); b.disabled = false; }
    }));
    const undoBtn = document.getElementById('bl-undo-downgrade');
    if (undoBtn) undoBtn.addEventListener('click', async () => {
      try { await api('/api/billing/downgrade', { method: 'DELETE' }); toast('Scheduled downgrade cancelled'); renderBilling(); }
      catch (e) { toast(e.message, 'error'); }
    });
  }

  // ═══════════════ INCIDENT UPDATES + POST-MORTEMS (G4) ════════════════════════
  function incidentActionsHtml(inc) {
    if (!isAdmin()) return '';
    return `<div class="row-actions" style="margin-top:8px">
      ${inc.status !== 'resolved' ? `<button class="btn ghost sm" data-ack="${esc(inc.id)}" ${inc.status === 'acknowledged' ? 'disabled' : ''}>${ico('check', 13)} ${inc.status === 'acknowledged' ? 'Acknowledged' : 'Acknowledge'}</button>
      <button class="btn ghost sm" data-upd="${esc(inc.id)}">${ico('pencil', 13)} Post update</button>` : ''}
      <button class="btn ghost sm" data-pm="${esc(inc.id)}">${ico('list', 13)} ${inc.postMortem ? 'Edit post-mortem' : 'Post-mortem'}</button>
    </div>`;
  }
  function incidentUpdateModal(inc) {
    const { root, close } = openModal(`
      <div class="modal-head"><h3>Incident update — ${esc(inc.monitorName ?? '')}</h3><button class="x-btn" aria-label="Close">${ico('x')}</button></div>
      <form id="iu-form">
        <label for="iu-status">Status</label><select id="iu-status">${['investigating', 'identified', 'monitoring', 'resolved'].map((s) => `<option value="${s}" ${inc.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <label for="iu-body">Update body (shown on the public status page timeline)</label><textarea id="iu-body" required maxlength="2000" placeholder="We identified a bad deploy and are rolling back."></textarea>
        <div class="form-error" id="iu-err" role="alert" hidden></div>
        <div class="form-actions"><button type="button" class="btn ghost" data-cancel>Cancel</button><button type="submit" class="btn">Post update</button></div>
      </form>`);
    const modal = root.querySelector('.modal');
    modal.querySelector('[data-cancel]').addEventListener('click', close);
    modal.querySelector('#iu-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = modal.querySelector('#iu-err'); errEl.hidden = true;
      try {
        await api(`/api/incidents/${encodeURIComponent(inc.id)}/updates`, { method: 'POST', body: { status: modal.querySelector('#iu-status').value, body: modal.querySelector('#iu-body').value } });
        toast('Update posted — status pages refresh live');
        close(); render();
      } catch (err) { errEl.textContent = err.message; errEl.hidden = false; }
    });
  }
  function postMortemModal(inc) {
    const pm = inc.postMortem ?? { rootCause: '', remediation: '', summary: '' };
    const { root, close } = openModal(`
      <div class="modal-head"><h3>Post-mortem — ${esc(inc.monitorName ?? '')}</h3><button class="x-btn" aria-label="Close">${ico('x')}</button></div>
      <form id="pm-form">
        <label for="pm-summary">Summary (one line)</label><input id="pm-summary" maxlength="300" value="${esc(pm.summary)}" placeholder="Bad deploy caused 4 minutes of 5xx from the payments API">
        <label for="pm-cause">Root cause</label><textarea id="pm-cause" required maxlength="4000" placeholder="What actually happened, honestly.">${esc(pm.rootCause)}</textarea>
        <label for="pm-rem">Remediation</label><textarea id="pm-rem" maxlength="4000" placeholder="What changed so this does not happen again.">${esc(pm.remediation)}</textarea>
        <div class="form-error" id="pm-err" role="alert" hidden></div>
        <div class="form-actions"><button type="button" class="btn ghost" data-cancel>Cancel</button><button type="submit" class="btn">Save post-mortem</button></div>
      </form>`, { wide: true });
    const modal = root.querySelector('.modal');
    modal.querySelector('[data-cancel]').addEventListener('click', close);
    modal.querySelector('#pm-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = modal.querySelector('#pm-err'); errEl.hidden = true;
      try {
        await api(`/api/incidents/${encodeURIComponent(inc.id)}/postmortem`, { method: 'PATCH', body: { summary: modal.querySelector('#pm-summary').value, rootCause: modal.querySelector('#pm-cause').value, remediation: modal.querySelector('#pm-rem').value } });
        toast('Post-mortem saved');
        close(); render();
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
