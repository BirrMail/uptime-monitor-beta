// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — public status page client (22 Rojab 1448 AH).
// Serves /status/<slug>: honest live status rendered from the public JSON
// endpoint, kept live by the public SSE stream. No auth, no secrets.
(() => {
  'use strict';
  const rootEl = document.getElementById('status-root');
  const slug = decodeURIComponent((location.pathname.replace(/^\/status\//, '') || '').split('/')[0]);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtMs = (v) => (v == null ? '' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
  const fmtAgo = (iso) => {
    if (!iso) return 'never';
    const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  };

  let payload = null;
  let es = null;

  function buckets(recent) {
    const src = Array.isArray(recent) ? recent : [];
    const out = [];
    for (let i = 0; i < 30 - src.length; i++) out.push('<i class="empty"></i>');
    for (const b of src) out.push(b === 'up' ? '<i></i>' : '<i class="bad"></i>');
    return `<div class="buckets" aria-hidden="true">${out.join('')}</div>`;
  }

  function paint() {
    if (!payload) return;
    const { page, overall, monitors, at } = payload;
    const bannerText = {
      operational: 'All systems operational',
      outage: 'Active outage — some systems are down',
      degraded: 'Degraded — at least one system is down or unstable',
      unknown: 'Status unknown — probes have not run yet',
    }[overall] ?? overall;
    rootEl.innerHTML = `
    <div class="status-wrap">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px">
        <h1 style="font-size:22px;flex:1">${esc(page.name)}</h1>
        <button class="btn ghost sm" id="theme-toggle" aria-label="Toggle dark mode">theme</button>
      </div>
      ${page.message ? `<p class="kv" style="margin:0 0 14px">${esc(page.message)}</p>` : ''}
      <div class="status-banner ${esc(overall)}" role="status">${esc(bannerText)}</div>
      <div class="card" style="padding:6px 16px">
        ${monitors.length ? monitors.map((m) => `
          <div class="status-mon">
            <div class="name">${esc(m.name)}<div class="kv" style="font-weight:400">${esc(m.type)}${m.status === 'paused' ? ' · paused' : ''}</div></div>
            ${buckets(m.buckets)}
            <div class="kv" style="min-width:120px;text-align:right">${m.lastLatencyMs != null ? fmtMs(m.lastLatencyMs) : '—'} · ${esc(fmtAgo(m.lastAt))}</div>
          </div>`).join('') : '<p class="kv" style="padding:16px 0">No monitors are attached to this status page yet.</p>'}
      </div>
      <p class="status-foot">live via SSE · updated ${esc(fmtAgo(at))} · powered by <a href="/">Uptime Monitor</a></p>
    </div>`;
    document.title = `${page.name} — Status`;
    const tb = document.getElementById('theme-toggle');
    if (tb) tb.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem('um-theme', next); } catch { /* private mode */ }
    });
  }

  async function refresh() {
    try {
      const res = await fetch(`/status/${encodeURIComponent(slug)}/api`, { cache: 'no-store' });
      if (!res.ok) {
        rootEl.innerHTML = `<div class="status-wrap"><div class="banner error">This status page does not exist (or was removed). <a href="/">Go to the dashboard</a></div></div>`;
        return false;
      }
      payload = await res.json();
      paint();
      return true;
    } catch {
      rootEl.innerHTML = `<div class="status-wrap"><div class="banner error">Status temporarily unavailable — retrying…</div></div>`;
      return false;
    }
  }

  function connect() {
    if (es) { try { es.close(); } catch { /* already closed */ } }
    try {
      es = new EventSource(`/status/${encodeURIComponent(slug)}/rt`);
      es.addEventListener('snapshot', (ev) => {
        try { payload = JSON.parse(ev.data); paint(); } catch { /* malformed frame ignored */ }
      });
      es.addEventListener('probe', () => { refresh(); });
      es.addEventListener('incident', () => { refresh(); });
    } catch { /* SSE unavailable — the 30s poll below keeps the page honest */ }
  }

  if (!slug) {
    rootEl.innerHTML = `<div class="status-wrap"><div class="banner error">No status page slug given.</div></div>`;
  } else {
    refresh().then((ok) => { if (ok) connect(); });
    setInterval(refresh, 30000); // honest fallback when SSE is blocked
  }
})();
