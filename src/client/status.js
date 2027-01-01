// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — public status page client (23 Rojab 1448 AH, track 2-b revamp).
// Serves /status/<slug>: overall banner with live freshness, per-monitor 90-day
// uptime bands grouped into components, incident timeline with updates and
// post-mortems, maintenance windows, an email subscribe hook and an RSS feed.
// Live via the public SSE stream. No auth, no secrets, honest data.
(() => {
  'use strict';
  const rootEl = document.getElementById('status-root');
  const slug = decodeURIComponent((location.pathname.replace(/^\/status\//, '') || '').split('/')[0]);
  // ?embed=1 renders a compact, chrome-less variant for iframe embedding: the
  // page header row (title, theme toggle, powered-by) is hidden and paddings
  // tighten. Data, live SSE and dark-mode awareness are unchanged.
  const EMBED = new URLSearchParams(location.search).get('embed') === '1';
  if (EMBED && document.body) document.body.classList.add('embed-mode');
  if (EMBED) document.addEventListener('DOMContentLoaded', () => document.body.classList.add('embed-mode'));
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
  const fmtDur = (sec) => {
    if (sec == null) return '—';
    if (sec < 60) return `${sec}s`;
    if (sec < 3600) return `${Math.floor(sec / 60)}m ${sec % 60}s`;
    if (sec < 86400) return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
    return `${Math.floor(sec / 86400)}d ${Math.floor((sec % 86400) / 3600)}h`;
  };
  const fmtDay = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  let payload = null;
  let es = null;
  let subscribed = false;

  function bars90(perDay) {
    const byDate = new Map((perDay ?? []).map((d) => [d.date, d.uptimePct]));
    const cells = [];
    const today = new Date();
    for (let i = 89; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86400000).toISOString().slice(0, 10);
      const pct = byDate.get(d);
      let cls = 'empty';
      if (pct != null) cls = pct >= 99.9 ? 'u100' : pct >= 99 ? 'u99' : pct >= 95 ? 'u95' : 'bad';
      const label = pct == null ? `${fmtDay(d)}: no data` : `${fmtDay(d)}: ${pct}% uptime`;
      cells.push(`<i class="${cls}" title="${esc(label)}"></i>`);
    }
    return `<div class="buckets tall bars90" role="img" aria-label="90-day uptime">${cells.join('')}</div>`;
  }

  function uptimeText(perDay, days) {
    const src = (perDay ?? []).slice(-days);
    if (!src.length) return null;
    let total = 0; let w = 0;
    for (const d of src) { if (d.uptimePct != null) { total += d.uptimePct; w++; } }
    return w ? `${Math.round((total / w) * 1000) / 1000}%` : null;
  }

  function incidentHtml(inc) {
    const cls = inc.status === 'open' ? 'open' : inc.status === 'resolved' ? 'resolved' : '';
    const updates = (inc.updates ?? []).map((u) => `
      <div class="inc-upd">
        <b>${esc(u.status)}</b> <span class="kv">${esc(fmtAgo(u.at))}${u.author ? ` · ${esc(u.author)}` : ''}</span>
        <p style="margin:4px 0 0;font-size:13px">${esc(u.body)}</p>
      </div>`).join('');
    const pm = inc.postMortem ? `
      <details style="margin-top:10px"><summary class="kv" style="cursor:pointer;font-weight:700">Post-mortem</summary>
        ${inc.postMortem.summary ? `<p class="kv" style="margin:8px 0 0">${esc(inc.postMortem.summary)}</p>` : ''}
        <p class="kv" style="margin:6px 0 0"><b>Root cause:</b> ${esc(inc.postMortem.rootCause)}</p>
        ${inc.postMortem.remediation ? `<p class="kv" style="margin:6px 0 0"><b>Remediation:</b> ${esc(inc.postMortem.remediation)}</p>` : ''}
      </details>` : '';
    return `<div class="inc-item ${cls}">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <span class="pill ${esc(inc.status)}">${esc(inc.status)}</span>
        <b>${esc(inc.monitorName)}</b>
        <span class="kv">${esc(fmtAgo(inc.openedAt))}${inc.resolvedAt ? ` — resolved ${esc(fmtAgo(inc.resolvedAt))} (lasted ${esc(fmtDur(inc.durationSec))})` : ' — ongoing'}</span>
      </div>
      <p class="kv" style="margin:6px 0 0;font-size:13px">${esc(inc.summary)}</p>
      ${updates}${pm}
    </div>`;
  }

  // Component grouping (track 2-b): monitors sharing a groupName render under a
  // group heading; ungrouped monitors render under "Components".
  function groupedMonitors(monitors) {
    const groups = new Map();
    for (const m of monitors) {
      const g = (m.groupName && String(m.groupName).trim()) || 'Components';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(m);
    }
    const single = groups.size === 1 && groups.has('Components');
    return [...groups.entries()].map(([name, mons]) => `
      ${single ? '' : `<div class="status-group-h">${esc(name)}</div>`}
      ${mons.map((m) => `
      <div class="status-mon">
        <div class="name">${esc(m.name)}
          <div class="kv" style="font-weight:400">${esc(m.type)}${m.status === 'paused' ? ' · paused' : ''}</div>
          <div class="kv" style="font-weight:600">90d ${esc(uptimeText(m.perDay90, 90) ?? '—')} · 30d ${esc(uptimeText(m.perDay90, 30) ?? '—')} · 7d ${esc(uptimeText(m.perDay90, 7) ?? '—')}</div>
        </div>
        ${bars90(m.perDay90)}
        <div class="kv" style="min-width:130px;text-align:right">${m.lastLatencyMs != null ? esc(fmtMs(m.lastLatencyMs)) : '—'} · ${esc(fmtAgo(m.lastAt))}</div>
      </div>`).join('')}`).join('');
  }

  function paint() {
    if (!payload) return;
    const { page, overall, monitors, incidents, maintenance, at } = payload;
    const bannerText = {
      operational: 'All systems operational',
      outage: 'Active outage — some systems are down',
      degraded: 'Degraded — at least one system is down or unstable',
      unknown: 'Status unknown — probes have not run yet',
    }[overall] ?? overall;
    const incList = (incidents ?? []);
    const maintList = (maintenance ?? []);
    const freshness = `updated ${esc(fmtAgo(at))} · live`;
    rootEl.innerHTML = `
    <div class="status-wrap">
      ${EMBED ? '' : `<div class="status-top">
        <h1>${esc(page.name)}</h1>
        <a class="btn ghost sm" href="/status/${encodeURIComponent(slug)}/feed.xml" title="RSS feed of incidents">rss</a>
        <button class="btn ghost sm" id="theme-toggle" aria-label="Toggle dark mode">theme</button>
        <a class="btn ghost sm" href="/">Powered by Uptime Monitor</a>
      </div>`}
      ${page.message ? `<p class="kv" style="margin:0 0 14px;font-size:13.5px">${esc(page.message)}</p>` : ''}
      <div class="status-banner ${esc(overall)}" role="status">
        <span class="dot"></span>
        <span>${esc(bannerText)}</span>
        <span class="sub">${freshness}</span>
      </div>

      <div class="card" style="padding:6px 18px;margin-bottom:14px">
        ${monitors.length ? groupedMonitors(monitors) : '<p class="kv" style="padding:16px 0">No monitors are attached to this status page yet.</p>'}
      </div>

      ${maintList.length ? `<div class="card" style="margin-bottom:14px">
        <h3>Scheduled maintenance</h3>
        ${maintList.map((w) => `<div class="maint-item">
          <b>${esc(w.name)}</b> <span class="chip">${esc(w.kind === 'once' ? 'one-off' : 'weekly')}</span>
          <div class="kv" style="margin-top:4px">${w.kind === 'once'
            ? `${esc(new Date(w.startAt).toLocaleString())} → ${esc(new Date(w.endAt).toLocaleString())}`
            : `every ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][Number(w.dayOfWeek) ?? 0]} ${esc(w.startHHMM)}–${esc(w.endHHMM)}`}
            ${w.note ? ` — ${esc(w.note)}` : ''}</div>
        </div>`).join('')}
      </div>` : ''}

      <div class="card" style="margin-bottom:14px">
        <h3>Incident history <span class="kv" style="font-weight:400">— last 30 days</span></h3>
        ${incList.length ? incList.map(incidentHtml).join('') : '<p class="kv" style="margin:0">No incidents in the last 30 days.</p>'}
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Subscribe to updates</h3>
        <p class="kv" style="margin:0 0 10px">Get an email when a monitor on this page goes down or recovers — or follow the <a href="/status/${encodeURIComponent(slug)}/feed.xml">RSS feed</a>.</p>
        ${subscribed ? '<div class="banner info" style="margin:0">Subscribed — watch your inbox for status updates.</div>' : `
        <form id="sub-form" class="sub-box">
          <input id="sub-email" type="email" required placeholder="you@company.com" aria-label="Email address">
          <button class="btn" type="submit" id="sub-go">Subscribe</button>
        </form>
        <div class="form-error" id="sub-err" role="alert" hidden></div>`}
      </div>

      <p class="status-foot">live via SSE · ${esc(fmtAgo(at))} since refresh${EMBED ? ' · embed mode' : ''}</p>
    </div>`;
    document.title = `${page.name} — Status`;
    const tb = document.getElementById('theme-toggle');
    if (tb) tb.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem('um-theme', next); } catch { /* private mode */ }
    });
    const subForm = document.getElementById('sub-form');
    if (subForm) {
      subForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('sub-err');
        errEl.hidden = true;
        const btn = document.getElementById('sub-go');
        btn.disabled = true;
        try {
          const res = await fetch(`/status/${encodeURIComponent(slug)}/subscribe`, {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email: document.getElementById('sub-email').value }),
          });
          const j = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(j?.error?.message ?? `subscribe failed (${res.status})`);
          subscribed = true;
          paint();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
        } finally { btn.disabled = false; }
      });
    }
  }

  async function refresh() {
    try {
      const res = await fetch(`/status/${encodeURIComponent(slug)}/api`, { cache: 'no-store' });
      if (!res.ok) {
        rootEl.innerHTML = `<div class="status-wrap"><div class="banner error">This status page does not exist (or was removed). <a href="/">Go to the homepage</a></div></div>`;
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
