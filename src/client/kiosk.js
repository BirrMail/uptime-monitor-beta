// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — kiosk NOC wall client (22 Rojab 1448 AH).
// Full-screen wall of monitor tiles for a NOC screen. Session-authenticated
// (same-origin cookies); live via the /api/rt SSE stream with an honest
// polling fallback. Handles 401 with a clear sign-in message.
(() => {
  'use strict';
  const rootEl = document.getElementById('kiosk-root');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtMs = (v) => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
  const fmtAgo = (iso) => {
    if (!iso) return 'never';
    const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  };
  const fmtPct = (v) => (v == null ? '—' : `${v}%`);

  let monitors = [];
  let es = null;
  let authed = true;

  function statusOf(m) {
    if (m.paused === true || m.enabled === false) return 'paused';
    if (m.lastOk === true) return 'up';
    if (m.lastOk === false) return 'down';
    return 'unknown';
  }

  function overall() {
    const active = monitors.map(statusOf).filter((s) => s !== 'paused');
    if (!active.length) return 'unknown';
    if (active.includes('down')) return 'down';
    if (active.includes('unknown')) return 'degraded';
    return 'up';
  }

  function tile(m) {
    const st = statusOf(m);
    const label = { up: 'UP', down: 'DOWN', paused: 'PAUSED', unknown: 'WAIT' }[st] ?? st.toUpperCase();
    return `
    <div class="kiosk-tile ${st === 'up' ? 'up' : st === 'down' ? 'down' : ''}">
      <div class="nm" title="${esc(m.name)}">${esc(m.name)}</div>
      <div class="st">${label}</div>
      <div class="kv">${fmtMs(m.lastLatencyMs)} · ${esc(fmtAgo(m.lastAt))}</div>
      <div class="kv">24h ${fmtPct(m.uptime24h)}${m.lastOk === false && m.lastError ? ` · ${esc(String(m.lastError).slice(0, 40))}` : ''}</div>
    </div>`;
  }

  function paint() {
    if (!authed) return;
    const ov = overall();
    const counts = { up: 0, down: 0, paused: 0, unknown: 0 };
    for (const m of monitors) counts[statusOf(m)]++;
    rootEl.innerHTML = `
      <div class="kiosk-topbar">
        <b>NOC wall</b>
        <span class="pill ${ov === 'up' ? 'up' : ov === 'down' ? 'down' : 'unknown'}">${ov.toUpperCase()}</span>
        <span class="kv">${counts.up} up · ${counts.down} down · ${counts.paused} paused · ${counts.unknown} waiting</span>
        <span class="kv" id="kiosk-clock"></span>
        <span class="spacer" style="flex:1"></span>
        <button class="btn ghost sm" id="kiosk-theme" aria-label="Toggle dark mode">theme</button>
        <button class="btn ghost sm" id="kiosk-fs" aria-label="Toggle fullscreen">fullscreen</button>
        <a class="btn ghost sm" href="/" aria-label="Back to dashboard">dashboard</a>
      </div>
      ${monitors.length ? `<div class="kiosk-grid">${monitors.map(tile).join('')}</div>` : '<div class="empty" style="margin:40px auto;max-width:460px"><b>No monitors yet</b><p class="kv">Create monitors in the dashboard and they appear here live.</p></div>'}`;
    const th = document.getElementById('kiosk-theme');
    if (th) th.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem('um-theme', next); } catch { /* private mode */ }
    });
    const fs = document.getElementById('kiosk-fs');
    if (fs) fs.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else document.documentElement.requestFullscreen().catch(() => {});
    });
  }

  function tickClock() {
    const c = document.getElementById('kiosk-clock');
    if (c) c.textContent = new Date().toLocaleTimeString();
  }

  async function load() {
    try {
      const res = await fetch('/api/monitors', { cache: 'no-store', credentials: 'same-origin' });
      if (res.status === 401) {
        authed = false;
        rootEl.innerHTML = `<div class="empty" style="margin:18vh auto;max-width:460px"><b>Sign in required</b><p class="kv">The kiosk wall reads your session cookie. Open the dashboard, sign in, then return here.</p><p style="margin-top:12px"><a class="btn" href="/">Open dashboard</a></p></div>`;
        return;
      }
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      const r = await res.json();
      monitors = r.data ?? [];
      authed = true;
      paint();
    } catch (e) {
      rootEl.innerHTML = `<div class="banner error" style="margin:40px auto;max-width:460px">Cannot reach the server (${esc(e.message)}) — retrying…</div>`;
    }
  }

  function connect() {
    if (es) { try { es.close(); } catch { /* already closed */ } }
    try {
      es = new EventSource('/api/rt');
      es.addEventListener('probe', (ev) => {
        try {
          const p = JSON.parse(ev.data);
          const m = monitors.find((x) => String(x.id) === String(p.monitorId));
          if (m) {
            m.lastOk = p.ok; m.lastLatencyMs = p.latencyMs; m.lastAt = p.at; m.lastStatus = p.status;
            m.lastError = p.ok ? null : (p.error ?? 'failed');
          }
          paint();
        } catch { /* malformed frame ignored */ }
      });
      es.addEventListener('incident', () => { load(); });
      es.onerror = () => { /* EventSource auto-reconnects; poll covers gaps */ };
    } catch { /* SSE unavailable — poll fallback stays honest */ }
  }

  load().then(() => { if (authed) connect(); });
  setInterval(() => { if (authed && !document.hidden) load(); }, 30000);
  setInterval(tickClock, 1000);
  tickClock();
})();
