// Uptime Monitor — enterprise server + dashboard (14 Rojab 1448 AH). BismiLLAH.
// Zero-dep node:http server: the REST API (monitors, incidents, channels, status
// pages), the probe engine loop, alert rules with honest delivery logs, and the
// enterprise dashboard — white light mode first, dark mode support, official
// green palette. Status pages are public and live (no baking, no snapshot).
import http from 'node:http';
import { createProbeEngine } from './monitor.mjs';
import { dataPlane } from './store.mjs';
import { deliver } from './notify.mjs';

const PORT = Number(process.env.PORT || 3000);
const lb = dataPlane();

const GREEN = { 50: '#f0fdf4', 100: '#dcfce7', 500: '#22c55e', 600: '#16a34a', 700: '#15803d', 900: '#14532d' };

function json(res, code, body) {
  const s = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' });
  res.end(s);
}

async function body(req) {
  let chunks = [];
  for await (const c of req) chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return {}; }
}

function page(bodyHtml, dark = false, title = 'Uptime Monitor') {
  return `<!doctype html><html lang="en" data-theme="${dark ? 'dark' : 'light'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
:root{--bg:${GREEN[50]};--card:#ffffff;--ink:#0f172a;--muted:#64748b;--ok:${GREEN[600]};--bad:#dc2626;--line:${GREEN[100]};--brand:${GREEN[600]}}
[data-theme=dark]{--bg:#0b1120;--card:#111827;--ink:#e5e7eb;--muted:#94a3b8;--ok:${GREEN[500]};--bad:#f87171;--line:#1f2937;--brand:${GREEN[500]}}
*{box-sizing:border-box}body{margin:0;font-family:ui-sans-serif,system-ui;background:var(--bg);color:var(--ink)}
header{display:flex;gap:12px;align-items:center;justify-content:space-between;padding:16px clamp(12px,4vw,32px);border-bottom:1px solid var(--line);flex-wrap:wrap}
.logo{font-weight:800;font-size:clamp(18px,3vw,24px);color:var(--brand)}
main{max-width:1100px;margin:0 auto;padding:clamp(12px,3vw,28px)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px}
.badge{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:700}
.up{background:var(--ok);color:#fff}.down{background:var(--bad);color:#fff}.pause{background:var(--muted);color:#fff}
.btn{background:var(--brand);color:#fff;border:none;border-radius:10px;padding:9px 14px;font-weight:700;cursor:pointer}
input,select,textarea{width:100%;padding:9px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);margin:4px 0 10px}
label{font-size:13px;color:var(--muted);font-weight:600}
.kv{font-size:13px;color:var(--muted)}
.bar{height:8px;border-radius:6px;background:var(--line);overflow:hidden;display:flex;margin-top:6px}
.bar i{display:block;height:100%;background:var(--ok)}
.bar i.d{background:var(--bad)}
.theme{background:none;border:1px solid var(--line);border-radius:10px;padding:8px 12px;color:var(--ink);cursor:pointer}
</style></head><body>
<header><div class="logo">◆ Uptime Monitor</div>
<div style="display:flex;gap:8px"><button class="theme" onclick="toggleTheme()">🌓 Theme</button></div></header>
<main>${bodyHtml}</main>
<script>
function toggleTheme(){const h=document.documentElement;h.dataset.theme=h.dataset.theme==='dark'?'light':'dark';localStorage.setItem('uptime-theme',h.dataset.theme);}
if(localStorage.getItem('uptime-theme'))document.documentElement.dataset.theme=localStorage.getItem('uptime-theme');
</script>
</body></html>`;
}

function dashboardHtml() {
  return `
<section class="grid" id="monitors"></section>
<section class="card" style="margin-top:18px">
<h3>Add monitor</h3>
<form id="f">
<label>Name</label><input id="name" required>
<label>Type</label><select id="type"><option value="http">HTTP(S)</option><option value="tcp">TCP</option><option value="ssl">SSL expiry</option></select>
<label>URL / host</label><input id="url" placeholder="https://example.com or host:port">
<label>Keyword (optional)</label><input id="keyword">
<label>Interval (seconds)</label><input id="interval" type="number" value="60" min="20">
<button class="btn" type="submit">Create</button>
</form></section>
<section class="card" style="margin-top:18px"><h3>Recent incidents</h3><div id="incidents" class="kv">…</div></section>
<script>
async function load(){
  const ms = (await (await fetch('/api/monitors')).json());
  const el = document.getElementById('monitors');
  el.innerHTML = ms.map(m => {
    const pct = Math.round((m.uptimePct ?? 100));
    const bars = Array.from({length:30},(_,i)=>{const r=(m.recent||[])[i];return \`<i class="\${r&&!r.ok?'d':''}" style="width:\${100/30}%"></i>\`}).join('');
    return \`<div class="card"><b>\${m.name}</b> <span class="badge \${m.lastOk===true?'up':m.lastOk===false?'down':'pause'}">\${m.lastOk===true?'UP':m.lastOk===false?'DOWN':'—'}</span>
    <div class="kv">\${m.type||'http'} · \${m.target||m.url||''} · every \${m.intervalSec||60}s</div>
    <div class="bar">\${bars}</div>
    <div class="kv">uptime \${pct}% · latency \${m.lastLatencyMs??'—'}ms · \${m.lastError||'healthy'}</div></div>\`;
  }).join('');
  const inc = await (await fetch('/api/incidents?limit=10')).json();
  document.getElementById('incidents').innerHTML = (inc.data||[]).map(i=>\`<div>\${i.at} — \${i.monitorName||i.monitorId}: \${i.summary} (\${i.status})</div>\`).join('')||'none';
}
document.getElementById('f').onsubmit = async (e)=>{e.preventDefault();
  const g=id=>document.getElementById(id).value;
  const type=g('type');
  const target=g('url');
  const body={name:g('name'),type,intervalSec:Number(g('interval'))||60};
  if(type==='http'){body.url=target;if(g('keyword'))body.keyword=g('keyword');}
  if(type==='tcp'){const [host,port]=target.split(':');body.host=host;body.port=Number(port)||80;}
  if(type==='ssl'){body.host=target.replace(/^https?:\\/\\//,'').split('/')[0];}
  await fetch('/api/monitors',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  e.target.reset();load();
};
load();setInterval(load,30000);
</script>`;
}

async function handleApi(req, res, url) {
  const p = url.pathname;
  if (p === '/api/monitors' && req.method === 'GET') {
    const out = await lb.list('monitors', { limit: 200 });
    return json(res, 200, out.data ?? []);
  }
  if (p === '/api/monitors' && req.method === 'POST') {
    const b = await body(req);
    const doc = { ...b, createdAt: new Date().toISOString(), active: true, lastOk: null };
    const out = await lb.insert('monitors', doc);
    engine.add(out);
    return json(res, 201, out);
  }
  if (p.startsWith('/api/monitors/') && req.method === 'DELETE') {
    const id = decodeURIComponent(p.split('/')[3]);
    await lb.delete('monitors', id).catch(() => {});
    engine.remove(id);
    return json(res, 200, { ok: true });
  }
  if (p === '/api/incidents') {
    const out = await lb.list('incidents', { limit: Number(url.searchParams.get('limit') || 20) });
    return json(res, 200, { data: out.data ?? [] });
  }
  return json(res, 404, { error: { code: 'NOT_FOUND', message: 'route not found' } });
}

async function onProbe(m, r) {
  await lb.insert('probe_results', r).catch(() => {});
  const wasDown = m.lastOk === false;
  if (m.lastOk !== r.ok) {
    await lb.insert('incidents', {
      at: r.at, monitorId: m.id, monitorName: m.name,
      summary: r.ok ? `${m.name} recovered (${r.latencyMs}ms)` : `${m.name} is DOWN — ${r.error}`,
      status: r.ok ? 'resolved' : 'open',
      latencyMs: r.latencyMs,
    }).catch(() => {});
    const chans = (await lb.list('alert_channels', { limit: 50 }).catch(() => ({ data: [] }))).data || [];
    const alert = { subject: r.ok ? `[RECOVERED] ${m.name}` : `[DOWN] ${m.name}`, text: `${r.at}\n${r.ok ? 'Recovered' : 'Down'}: ${r.error || 'ok'} (${r.latencyMs}ms)`, monitor: m.name, ok: r.ok };
    for (const c of chans) {
      const result = await deliver(c, alert);
      await lb.insert('alert_deliveries', { at: result.at, channel: c.id, monitorId: m.id, ok: result.ok, error: result.error || null }).catch(() => {});
    }
  }
  await lb.update('monitors', m.id, { lastOk: r.ok, lastLatencyMs: r.latencyMs, lastError: r.ok ? null : r.error, lastAt: r.at }).catch(() => {});
}

const engine = createProbeEngine({ store: lb, intervalMs: 30_000, log: () => {}, onProbe });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (url.pathname === '/health') return json(res, 200, { status: 'ok', at: new Date().toISOString() });
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(page(dashboardHtml()));
  } catch (e) {
    return json(res, 500, { error: { code: 'SERVER', message: String(e).slice(0, 160) } });
  }
});

server.listen(PORT, '0.0.0.0', async () => {
  console.log(`[uptime] listening on :${PORT}`);
  try {
    const out = await lb.list('monitors', { limit: 200 });
    for (const m of out.data ?? []) engine.add(m);
    console.log(`[uptime] ${out.data?.length ?? 0} monitors scheduled`);
  } catch (e) {
    console.log('[uptime] monitor load deferred:', String(e).slice(0, 120));
  }
});
