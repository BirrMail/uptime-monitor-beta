// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — end-to-end smoke test (22 Rojab 1448 AH).
// Boots a FRESH local instance on a scratch port (honest in-memory plane, no
// creds needed) and walks the real surface with fetch: signup, login, monitor
// lifecycle, probe assertions, SLA, webhook channel + test delivery, status
// page (public HTML + JSON), badge SVG, OpenAPI, health, 2FA enable + login
// challenge, heartbeat dead-man switch, incidents + ack, maintenance, audit,
// API keys + v1 endpoints, SSE hello, sessions. Exits non-zero on any failure.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { totpCode } from '../src/totp.mjs';
import { selfCheck } from '../src/qr.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const PORT = Number(process.env.SMOKE_PORT || 3107);
const BASE = `http://127.0.0.1:${PORT}`;
const STARTED = Date.now();

// ── micro test harness ────────────────────────────────────────────────────────
let pass = 0;
const failures = [];
function ok(cond, label, detail = '') {
  if (cond) { pass++; console.log(`  PASS  ${label}`); }
  else { failures.push(label); console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`); }
}
function section(name) { console.log(`\n== ${name}`); }
async function waitFor(fn, { timeoutMs = 30000, everyMs = 800, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    let v = null; let err = null;
    try { v = await fn(); } catch (e) { err = e; }
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`timeout waiting for ${label}${err ? ` (last error: ${String(err).slice(0, 120)})` : ''}`);
    await new Promise((r) => setTimeout(r, everyMs));
  }
}
async function jfetch(path, { method = 'GET', body, cookie, auth } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  if (auth) headers.authorization = auth;
  const res = await fetch(`${BASE}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
  let json = null;
  try { json = await res.json(); } catch { /* html or empty */ }
  return { res, json, status: res.status };
}

// ── boot a fresh instance ─────────────────────────────────────────────────────
const child = spawn('node', [join(ROOT, 'src/server.mjs')], {
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', UPTIME_SEED_DEMO: '', ADMIN_EMAIL: 'platform-admin@smoke.test', ADMIN_PASSWORD: 'Bismillah-admin-1', FLW_SECRET_HASH: 'smoke-webhook-hash' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const serverLog = [];
child.stdout.on('data', (d) => serverLog.push(String(d)));
child.stderr.on('data', (d) => serverLog.push(String(d)));
child.on('exit', (code, sig) => serverLog.push(`\n[smoke] server exited code=${code} sig=${sig}\n`));

async function shutdown() {
  try { child.kill('SIGTERM'); } catch { /* already gone */ }
  await new Promise((r) => setTimeout(r, 400));
  try { child.kill('SIGKILL'); } catch { /* already gone */ }
}
process.on('exit', () => { try { child.kill('SIGKILL'); } catch { /* noop */ } });

const tail = (n = 25) => serverLog.join('').split('\n').slice(-n).join('\n');

try {
  section('boot + health');
  await waitFor(async () => {
    try { const { json } = await jfetch('/healthz'); return json?.status === 'ok' ? json : null; } catch { return null; }
  }, { timeoutMs: 15000, label: '/healthz ok' });
  {
    const { json } = await jfetch('/healthz');
    ok(json.status === 'ok', '/healthz returns ok');
    ok(json.store?.memory === true && json.store?.provider === 'memory', 'store plane honestly reports memory', JSON.stringify(json.store));
    ok(typeof json.uptimeSec === 'number' && typeof json.version === 'string', 'health carries version + uptime');
  }

  section('static surfaces');
  {
    const idx = await fetch(`${BASE}/`);
    const html = await idx.text();
    ok(idx.status === 200, 'GET / serves the marketing page');
    ok(html.includes('mk-hero') && html.includes('/assets/marketing.js'), 'marketing page mounts hero + marketing.js');
    const appx = await fetch(`${BASE}/app`);
    const appHtml = await appx.text();
    ok(appx.status === 200 && appHtml.includes('/assets/app.js') && appHtml.includes('/assets/app.css'), 'GET /app serves the dashboard shell');
    for (const asset of ['/assets/app.css', '/assets/app.js', '/assets/status.js', '/assets/kiosk.js', '/assets/marketing.js', '/assets/admin.js']) {
      const r = await fetch(`${BASE}${asset}`);
      ok(r.status === 200, `GET ${asset} → 200`, `got ${r.status}`);
    }
    const appJs = await (await fetch(`${BASE}/assets/app.js`)).text();
    ok(appJs.length > 100000, 'app.js is the full client (not a stub)', `${appJs.length} bytes`);
    const kiosk = await fetch(`${BASE}/kiosk`);
    ok(kiosk.status === 200 && (await kiosk.text()).includes('kiosk-root'), 'GET /kiosk serves the NOC wall shell');
    const oa = await jfetch('/openapi.json');
    ok(oa.status === 200 && oa.json.paths && oa.json.paths['/api/monitors'], '/openapi.json lists real paths');
    const plansPublic = await jfetch('/api/public/plans');
    ok(plansPublic.status === 200 && (plansPublic.json.data ?? []).length === 4, 'public plans catalog seeded with 4 tiers');
    const demo = await jfetch('/api/public/demo');
    ok(demo.status === 200 && ['operational', 'degraded', 'outage'].includes(demo.json.overall), 'public demo widget endpoint honest');
  }

  section('auth: signup, bad login, login');
  const EMAIL = `smoke-${Date.now()}@example.com`;
  const PASSWORD = 'Bismillah-smoke-1';
  let cookie = '';
  let adminCookie = '';
  {
    const bad = await jfetch('/auth/login', { method: 'POST', body: { email: EMAIL, password: 'wrong-password' } });
    ok(bad.status === 401 && bad.json?.error?.code === 'BAD_CREDENTIALS', 'wrong password → 401 BAD_CREDENTIALS');
    const su = await fetch(`${BASE}/auth/signup`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orgName: 'Smoke Org', name: 'Smoke Owner', email: EMAIL, password: PASSWORD }),
    });
    ok(su.status === 201, 'signup creates org + owner (201)', `got ${su.status}`);
    const setCookie = su.headers.getSetCookie?.() ?? [];
    cookie = (setCookie.find((c) => c.startsWith('um_sess=')) ?? '').split(';')[0];
    ok(cookie.startsWith('um_sess='), 'signup sets the session cookie');
    const weak = await jfetch('/auth/signup', { method: 'POST', body: { orgName: 'X', email: `x${Date.now()}@e.com`, password: 'short' } });
    ok(weak.status === 400 && weak.json?.error?.code === 'WEAK_PASSWORD', 'weak password honestly rejected');
    const me = await jfetch('/auth/me', { cookie });
    ok(me.status === 200 && me.json.user.email === EMAIL.toLowerCase(), '/auth/me resolves the session');
    ok(me.json.user.role === 'owner' && me.json.org?.name === 'Smoke Org', 'owner role + org present');
    ok(me.json.org?.approval === 'pending', 'G2: new org starts pending platform approval');

    section('G2 approval gate: platform admin approves');
    const gated = await jfetch('/api/monitors', { method: 'POST', cookie, body: { name: 'x', type: 'http', url: `${BASE}/healthz` } });
    ok(gated.status === 403 && gated.json?.error?.code === 'ORG_NOT_ACTIVE', 'pending org cannot use the platform API');
    const adminPage = await fetch(`${BASE}/admin`);
    ok(adminPage.status === 200 && (await adminPage.text()).includes('admin-root'), 'GET /admin serves the platform admin console');
    const adminAlias = await fetch(`${BASE}/platform-admin`);
    ok(adminAlias.status === 200 && (await adminAlias.text()).includes('admin-root'), '2-b: GET /platform-admin alias serves the same console');
    const adminBad = await jfetch('/admin/session', { method: 'POST', body: { email: 'platform-admin@smoke.test', password: 'wrong' } });
    ok(adminBad.status === 401, 'admin login rejects wrong credentials');
    const adminNoDb = await jfetch('/api/admin/overview');
    ok(adminNoDb.status === 401, 'admin API requires the admin session');
    const adminOk = await fetch(`${BASE}/admin/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'platform-admin@smoke.test', password: 'Bismillah-admin-1' }) });
    ok(adminOk.status === 200, 'admin login with env credentials succeeds');
    adminCookie = (adminOk.headers.getSetCookie?.() ?? []).find((c) => c.startsWith('um_admin='))?.split(';')[0] ?? '';
    ok(adminCookie.startsWith('um_admin='), 'admin session cookie minted');
    const pendingList = await jfetch('/api/admin/orgs', { cookie: adminCookie });
    const pendingOrg = (pendingList.json?.data ?? []).find((o) => o.approval === 'pending' && o.ownerEmail === EMAIL.toLowerCase());
    ok(!!pendingOrg, 'pending org appears in the admin approval list');
    const approve = await jfetch(`/api/admin/orgs/${pendingOrg.id}/approve`, { method: 'POST', cookie: adminCookie });
    ok(approve.status === 200 && approve.json.org?.approval === 'active', 'org approved by platform admin');
    const meAfter = await jfetch('/auth/me', { cookie });
    ok(meAfter.json.org?.approval === 'active', '/auth/me reflects approval');
  }

  section('monitors: create http monitor against /healthz');
  let monitorId = '';
  {
    const badVal = await jfetch('/api/monitors', { method: 'POST', cookie, body: { name: 'bad', type: 'carrier-pigeon' } });
    ok(badVal.status === 400 && badVal.json?.error?.code === 'VALIDATION', 'invalid monitor type → 400 VALIDATION');
    const noAuth = await jfetch('/api/monitors', { method: 'POST', body: { name: 'nope' } });
    ok(noAuth.status === 401, 'monitors API requires a session');
    const mk = await jfetch('/api/monitors', { method: 'POST', cookie, body: { name: 'Self Health', type: 'http', url: `${BASE}/healthz`, intervalSec: 10, tags: ['smoke'], slaTargetPct: 99 } });
    ok(mk.status === 201 && mk.json.id, 'http monitor created (201)');
    monitorId = mk.json.id;
    ok(mk.json.intervalSec === 10 && mk.json.expectMin === 200 && mk.json.expectMax === 299, 'defaults + interval persisted');
    ok(!('heartbeatToken' in mk.json), 'http monitor exposes no heartbeat token');
    const list = await jfetch('/api/monitors', { cookie });
    ok(list.json.data.some((m) => m.id === monitorId), 'monitor appears in the list');
  }

  section('probe cycle: result recorded, lastOk set');
  {
    const detail = await waitFor(async () => {
      const { json, status } = await jfetch(`/api/monitors/${monitorId}`, { cookie });
      if (status !== 200) return null;
      if (!json.probes?.length) return null;
      return json;
    }, { timeoutMs: 30000, label: 'first probe result' });
    const p = detail.probes[0];
    ok(p.ok === true, `probe result ok=true (status ${p.status}, ${p.latencyMs}ms)`, JSON.stringify(p).slice(0, 160));
    ok(detail.monitor.lastOk === true && detail.monitor.lastAt, 'monitor.lastOk + lastAt recorded');
    ok(detail.monitor.recent.some((r) => r.ok), 'ring buffer carries the probe');
    const probes = await jfetch(`/api/monitors/${monitorId}/probes`, { cookie });
    ok(probes.status === 200 && probes.json.data.length >= 1, '/probes endpoint serves persisted results');
    // 404 monitor → down probe → incident (kept as its own flow later? done here for honesty)
  }

  section('sla');
  {
    const sla = await jfetch(`/api/monitors/${monitorId}/sla?days=30`, { cookie });
    ok(sla.status === 200 && sla.json.monitorId === monitorId, 'sla endpoint returns the monitor');
    ok(sla.json.total >= 1 && sla.json.uptimePct === 100, `sla uptime 100% over ${sla.json.total} sample(s)`);
    ok(sla.json.p50 != null && sla.json.p90 != null && sla.json.p99 != null, `percentiles present (p50=${sla.json.p50}ms p90=${sla.json.p90}ms p99=${sla.json.p99}ms)`);
    ok(Array.isArray(sla.json.perDay) && sla.json.perDay.length >= 1, 'per-day breakdown present');
    ok(sla.json.target === 99 && sla.json.targetMet === true, 'sla target evaluated');
    const sla90 = await jfetch(`/api/monitors/${monitorId}/sla?days=90`, { cookie });
    ok(sla90.json.days === 90, 'days=90 honored');
    const slaBad = await jfetch(`/api/monitors/${monitorId}/sla?days=7`, { cookie });
    ok(slaBad.json.days === 30, 'unsupported days falls back to 30');
  }

  section('webhook channel + echo test delivery');
  {
    const echo = await fetch(`${BASE}/echo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ping: 'pong' }) });
    const echoBody = await echo.json();
    ok(echo.status === 200 && echoBody.echo === true && echoBody.body.includes('pong'), '/echo debug route reflects method + body');
    const ch = await jfetch('/api/channels', { method: 'POST', cookie, body: { name: 'Smoke webhook', type: 'webhook', target: `${BASE}/echo`, secret: 'smoke-hmac-secret' } });
    ok(ch.status === 201 && ch.json.id, 'webhook channel created');
    ok(ch.json.secret === undefined, 'channel secret never echoed back');
    const t = await jfetch(`/api/channels/${ch.json.id}/test`, { method: 'POST', cookie });
    ok(t.status === 200 && t.json.ok === true && t.json.status === 200, `test alert delivered (status ${t.json.status})`, JSON.stringify(t.json));
    const deliveries = await waitFor(async () => {
      const d = await jfetch(`/api/deliveries?channelId=${ch.json.id}`, { cookie });
      const row = (d.json?.data ?? []).find((x) => x.kind === 'test' && x.ok === true);
      return row ?? null;
    }, { timeoutMs: 10000, label: 'delivery log row' });
    ok(!!deliveries, 'test delivery logged in alert_deliveries');
    const badType = await jfetch('/api/channels', { method: 'POST', cookie, body: { name: 'x', type: 'sms' } });
    ok(badType.status === 400, 'unknown channel type rejected');
    const noSecret = await jfetch('/api/channels', { method: 'POST', cookie, body: { name: 'x', type: 'telegram' } });
    ok(noSecret.status === 400 && String(noSecret.json?.error?.message).includes('botToken'), 'telegram channel requires botToken');
  }

  section('status page (editor + public surface)');
  const SLUG = `smoke-${Date.now().toString(36)}`;
  {
    const sp = await jfetch('/api/status-pages', { method: 'POST', cookie, body: { name: 'Smoke Status', slug: SLUG, customMessage: 'Smoke test page', monitorIds: [monitorId] } });
    ok(sp.status === 201 && sp.json.slug === SLUG, 'status page created');
    const dup = await jfetch('/api/status-pages', { method: 'POST', cookie, body: { name: 'Dup', slug: SLUG } });
    ok(dup.status === 409 && dup.json?.error?.code === 'SLUG_TAKEN', 'duplicate slug → 409 SLUG_TAKEN');
    const pub = await fetch(`${BASE}/status/${SLUG}`);
    const pubHtml = await pub.text();
    ok(pub.status === 200 && pubHtml.includes('status-root') && pubHtml.includes('/assets/status.js'), 'public status page HTML served');
    const api = await jfetch(`/status/${SLUG}/api`);
    ok(api.status === 200 && api.json.overall === 'operational', 'public JSON reports overall=operational', JSON.stringify(api.json).slice(0, 160));
    ok(api.json.monitors?.length === 1 && api.json.monitors[0].buckets.includes('up'), 'public JSON carries monitor buckets with up');
    ok(api.json.page.name === 'Smoke Status' && api.json.page.message === 'Smoke test page', 'page name + custom message present');
    const missing = await jfetch('/status/definitely-not-a-page/api');
    ok(missing.status === 404, 'unknown slug → 404');
  }

  section('badge svg');
  {
    const badge = await fetch(`${BASE}/badge/${monitorId}.svg`);
    const svg = await badge.text();
    ok(badge.status === 200 && (badge.headers.get('content-type') ?? '').includes('image/svg+xml'), 'badge served as image/svg+xml');
    ok(svg.startsWith('<svg') && svg.includes('Self Health'), 'badge SVG carries monitor name');
    const gone = await fetch(`${BASE}/badge/does-not-exist.svg`);
    ok(gone.status === 200 && (await gone.text()).includes('not found'), 'unknown monitor badge degrades honestly');
  }

  section('public API v1 (scoped keys + rate limiting)');
  {
    const k = await jfetch('/api/keys', { method: 'POST', cookie, body: { label: 'Smoke key', scopes: ['read:monitors', 'read:status', 'read:incidents'] } });
    ok(k.status === 201 && String(k.json.key).startsWith('sk_'), 'API key minted (sk_ prefix, shown once)');
    const key = k.json.key;
    const v1m = await jfetch('/api/v1/monitors', { auth: `Bearer ${key}` });
    ok(v1m.status === 200 && v1m.json.data?.length >= 1, 'v1 monitors list works with the key');
    const v1d = await jfetch(`/api/v1/monitors/${monitorId}`, { auth: `Bearer ${key}` });
    ok(v1d.status === 200 && v1d.json.recent?.length >= 1, 'v1 monitor detail carries the ring');
    const v1s = await jfetch('/api/v1/status', { auth: `Bearer ${key}` });
    ok(v1s.status === 200 && v1s.json.overall === 'operational', 'v1 overall status = operational');
    const v1i = await jfetch('/api/v1/incidents', { auth: `Bearer ${key}` });
    ok(v1i.status === 200 && Array.isArray(v1i.json.data), 'v1 incidents list works');
    const noAuth = await jfetch('/api/v1/monitors');
    ok(noAuth.status === 401, 'v1 without key → 401');
    const badKey = await jfetch('/api/v1/monitors', { auth: 'Bearer sk_totally-fake' });
    ok(badKey.status === 401, 'v1 with unknown key → 401');
    const scoped = await jfetch('/api/keys', { method: 'POST', cookie, body: { label: 'Narrow key', scopes: ['read:status'] } });
    const narrow = await jfetch('/api/v1/monitors', { auth: `Bearer ${scoped.json.key}` });
    ok(narrow.status === 403 && narrow.json?.error?.code === 'FORBIDDEN_SCOPE', 'scope enforcement: read:status key cannot read monitors');
    const keys = await jfetch('/api/keys', { cookie });
    ok(keys.json.data.every((x) => !x.keyHash), 'key list never leaks keyHash');
  }

  section('heartbeat dead-man switch');
  {
    const mk = await jfetch('/api/monitors', { method: 'POST', cookie, body: { name: 'Cron heartbeat', type: 'heartbeat', graceSec: 120, intervalSec: 10 } });
    ok(mk.status === 201 && mk.json.heartbeatToken?.startsWith('hb_'), 'heartbeat monitor created with token');
    const token = mk.json.heartbeatToken;
    const hbId = mk.json.id;
    const beat = await fetch(`${BASE}/heartbeat/${token}`, { method: 'POST' });
    const beatJson = await beat.json();
    ok(beat.status === 202 && beatJson.ok === true, 'POST /heartbeat/<token> → 202');
    const det = await waitFor(async () => {
      const d = await jfetch(`/api/monitors/${hbId}`, { cookie });
      const hasInbound = (d.json?.probes ?? []).some((p) => p.kind === 'heartbeat-inbound' && p.ok);
      return d.json?.monitor?.heartbeatLastAt && hasInbound ? d.json : null;
    }, { timeoutMs: 10000, label: 'heartbeat probe recorded' });
    ok(!!det, 'heartbeat recorded: probe row + heartbeatLastAt');
    const unknown = await fetch(`${BASE}/heartbeat/hb_unknown`, { method: 'POST' });
    ok(unknown.status === 404, 'unknown heartbeat token → 404');
    await jfetch(`/api/monitors/${hbId}`, { method: 'DELETE', cookie });
  }

  section('incident lifecycle (down monitor → incident → ack → recovery)');
  {
    const mk = await jfetch('/api/monitors', { method: 'POST', cookie, body: { name: 'Broken API', type: 'http', url: `${BASE}/definitely-down-404`, intervalSec: 10 } });
    const downId = mk.json.id;
    const inc = await waitFor(async () => {
      const r = await jfetch('/api/incidents?status=open', { cookie });
      return (r.json?.data ?? []).find((x) => x.monitorId === downId && x.status === 'open') ?? null;
    }, { timeoutMs: 40000, label: 'incident opens for 404 monitor' });
    ok(!!inc, 'incident opened with honest cause', inc ? inc.cause : 'never opened');
    ok(String(inc.summary).includes('DOWN'), 'incident summary explains the outage');
    const acked = await jfetch(`/api/incidents/${inc.id}/ack`, { method: 'POST', cookie });
    ok(acked.status === 200 && acked.json.status === 'acknowledged' && acked.json.ackBy === EMAIL.toLowerCase(), 'incident acknowledged');
    const reAck = await jfetch(`/api/incidents/${inc.id}/ack`, { method: 'POST', cookie });
    ok(reAck.status === 200, 're-ack of an acknowledged (open) incident is idempotent');
    // the monitor heals: point it back at /healthz and the next probe resolves the incident
    const heal = await jfetch(`/api/monitors/${downId}`, { method: 'PATCH', cookie, body: { url: `${BASE}/healthz` } });
    ok(heal.status === 200 && heal.json.url.endsWith('/healthz'), 'monitor URL patched to the healthy route');
    const resolved = await waitFor(async () => {
      const r = await jfetch(`/api/incidents?monitorId=${downId}`, { cookie });
      const i = (r.json?.data ?? [])[0];
      return i && i.status === 'resolved' ? i : null;
    }, { timeoutMs: 40000, label: 'recovery resolves the incident' });
    ok(!!resolved && resolved.durationSec >= 1, `recovery resolved the incident (downtime ${resolved?.durationSec}s)`);
    const okProbes = await jfetch(`/api/monitors/${downId}/probes`, { cookie });
    ok(okProbes.json.data.some((p) => p.ok === false && p.status === 404), 'failed probe recorded with status 404');
    ok(okProbes.json.data.some((p) => p.ok === true && p.status === 200), 'recovery probe recorded with status 200');
    await jfetch(`/api/monitors/${downId}`, { method: 'DELETE', cookie });
  }

  section('monitor edit / pause / delete + maintenance windows');
  {
    const pa = await jfetch(`/api/monitors/${monitorId}`, { method: 'PATCH', cookie, body: { paused: true, groupName: 'smoke-group' } });
    ok(pa.status === 200 && pa.json.paused === true, 'monitor paused via PATCH');
    const list = await jfetch('/api/monitors?group=smoke-group', { cookie });
    ok(list.json.data.length === 1, 'group filter works');
    await jfetch(`/api/monitors/${monitorId}`, { method: 'PATCH', cookie, body: { paused: false } });
    const tags = await jfetch('/api/monitors?tag=smoke', { cookie });
    ok(tags.json.data.length === 1, 'tag filter works');
    const mw = await jfetch('/api/maintenance', { method: 'POST', cookie, body: { name: 'Smoke window', dayOfWeek: 0, startHHMM: '02:00', endHHMM: '04:00', monitorIds: [monitorId] } });
    ok(mw.status === 201, 'maintenance window created');
    const badMw = await jfetch('/api/maintenance', { method: 'POST', cookie, body: { name: 'Bad', dayOfWeek: 9, startHHMM: '02:00', endHHMM: '04:00' } });
    ok(badMw.status === 400, 'bad dayOfWeek rejected');
    const mwList = await jfetch('/api/maintenance', { cookie });
    ok(mwList.json.data.some((w) => w.id === mw.json.id), 'window listed');
    const mwDel = await jfetch(`/api/maintenance/${mw.json.id}`, { method: 'DELETE', cookie });
    ok(mwDel.status === 200, 'window deleted');
  }

  section('audit log');
  {
    const a = await jfetch('/api/audit?limit=200', { cookie });
    ok(a.status === 200 && Array.isArray(a.json.data) && a.json.data.length >= 5, `audit log has ${a.json.data?.length ?? 0} entries`);
    const actions = new Set((a.json.data ?? []).map((x) => x.action));
    ok(actions.has('monitor.created') && actions.has('channel.tested') && actions.has('status_page.created'), 'audit captures monitor/channel/status-page actions');
    ok((a.json.data ?? []).every((x) => x.actorEmail), 'audit rows carry the actor');
  }

  section('2FA: setup, enable, login challenge, disable');
  {
    const setup = await jfetch('/auth/2fa/setup', { method: 'POST', cookie });
    ok(setup.status === 200 && /^[A-Z2-7]{16,}$/.test(setup.json.secret), '2FA setup returns a base32 secret');
    ok(String(setup.json.otpauthUri).startsWith('otpauth://totp/'), 'otpauth URI provided');
    ok(String(setup.json.qrSvg ?? '').startsWith('<svg'), 'QR SVG generated server-side');
    const qrCheck = selfCheck(setup.json.otpauthUri);
    ok(qrCheck.ok === true, `embedded QR is decoder-verifiable (${qrCheck.version ? `v${qrCheck.version}` : ''} ${qrCheck.ecl ?? ''}, ${qrCheck.len ?? setup.json.otpauthUri.length}B payload)`, (qrCheck.failures ?? []).join('; '));
    const code = totpCode(setup.json.secret);
    const enable = await jfetch('/auth/2fa/enable', { method: 'POST', cookie, body: { code } });
    ok(enable.status === 200 && enable.json.ok === true, `2FA enabled with TOTP code ${code}`);
    const me = await jfetch('/auth/me', { cookie });
    ok(me.json.user.totpEnabled === true, '/auth/me reports totpEnabled');
    await jfetch('/auth/logout', { method: 'POST', cookie });
    const noOtp = await jfetch('/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
    ok(noOtp.status === 401 && noOtp.json?.error?.code === 'OTP_REQUIRED', 'login without otp → OTP_REQUIRED');
    const badOtp = await jfetch('/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD, otp: '000000' } });
    ok(badOtp.status === 401 && badOtp.json?.error?.code === 'BAD_OTP', 'wrong otp → BAD_OTP');
    const code2 = totpCode(setup.json.secret);
    const goodOtp = await fetch(`${BASE}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD, otp: code2 }),
    });
    ok(goodOtp.status === 200, `login with fresh TOTP code succeeds (tolerance covers boundary flips: ${code2})`);
    const setCookie2 = goodOtp.headers.getSetCookie?.() ?? [];
    cookie = (setCookie2.find((c) => c.startsWith('um_sess=')) ?? '').split(';')[0];
    const disable = await jfetch('/auth/2fa/disable', { method: 'POST', cookie, body: { code: totpCode(setup.json.secret) } });
    ok(disable.status === 200, '2FA disabled again with a valid code');
    const me2 = await jfetch('/auth/me', { cookie });
    ok(me2.json.user.totpEnabled === false, 'totpEnabled cleared');
  }

  section('password change + sessions');
  {
    const wrongCur = await jfetch('/auth/password', { method: 'POST', cookie, body: { current: 'nope-wrong', next: 'Another-pass-9' } });
    ok(wrongCur.status === 401, 'password change verifies current password');
    const okPw = await jfetch('/auth/password', { method: 'POST', cookie, body: { current: PASSWORD, next: `${PASSWORD}-next` } });
    ok(okPw.status === 200, 'password change succeeds');
    const relog = await jfetch('/auth/login', { method: 'POST', body: { email: EMAIL, password: `${PASSWORD}-next` } });
    ok(relog.status === 200, 'login with the new password works');
    const sc2 = relog.res.headers.getSetCookie?.() ?? [];
    cookie = (sc2.find((c) => c.startsWith('um_sess=')) ?? '').split(';')[0];
    const sess = await jfetch('/auth/sessions', { cookie });
    ok(sess.status === 200 && sess.json.data.length >= 2, `session list shows ${sess.json.data?.length ?? 0} sessions`);
    const other = sess.json.data.find((s) => !s.current);
    if (other) {
      const rev = await jfetch(`/auth/sessions/${other.id}`, { method: 'DELETE', cookie });
      ok(rev.status === 200, 'other session revoked');
    }
    const sessAfter = await jfetch('/auth/sessions', { cookie });
    ok((sessAfter.json.data ?? []).every((s) => s.current), 'only the current session remains');
  }

  section('SSE realtime hello');
  {
    const gotHello = await waitFor(async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      try {
        const res = await fetch(`${BASE}/api/rt`, { headers: { cookie }, signal: ctrl.signal });
        const reader = res.body.getReader();
        const { value } = await reader.read();
        const text = new TextDecoder().decode(value ?? new Uint8Array());
        return text.includes('event: hello') ? text : null;
      } catch { return null; }
      finally { clearTimeout(timer); ctrl.abort(); }
    }, { timeoutMs: 10000, label: 'SSE hello frame' });
    ok(!!gotHello, '/api/rt streams an hello event for the org');
    const noSess = await fetch(`${BASE}/api/rt`);
    ok(noSess.status === 401, '/api/rt without session → 401');
  }

  section('UP-1: team management (G7)');
  {
    const noAuth = await jfetch('/api/team');
    ok(noAuth.status === 401, 'team API requires a session');
    const inv = await jfetch('/api/team', { method: 'POST', cookie, body: { email: `crew-${Date.now()}@example.com`, password: 'Bismillah-crew-1', name: 'Crew Member', role: 'viewer' } });
    ok(inv.status === 201 && inv.json.role === 'viewer', 'teammate invited');
    const team = await jfetch('/api/team', { cookie });
    ok(team.json.data.length === 2, 'team list carries owner + invitee');
    const member = team.json.data.find((u) => u.role === 'viewer');
    const roleUp = await jfetch(`/api/team/${member.id}`, { method: 'PATCH', cookie, body: { role: 'admin' } });
    ok(roleUp.status === 200 && roleUp.json.role === 'admin', 'role changed to admin');
    const badRole = await jfetch(`/api/team/${member.id}`, { method: 'PATCH', cookie, body: { role: 'owner' } });
    ok(badRole.status === 400, 'owner role not assignable via team API');
    const removed = await jfetch(`/api/team/${member.id}`, { method: 'DELETE', cookie });
    ok(removed.status === 200, 'teammate removed');
  }

  section('UP-1: incident updates + post-mortem (G4)');
  {
    const mk = await jfetch('/api/monitors', { method: 'POST', cookie, body: { name: 'Postmortem target', type: 'http', url: `${BASE}/definitely-down-404`, intervalSec: 10 } });
    const downId = mk.json.id;
    const inc = await waitFor(async () => {
      const r = await jfetch('/api/incidents?status=open', { cookie });
      return (r.json?.data ?? []).find((x) => x.monitorId === downId) ?? null;
    }, { timeoutMs: 40000, label: 'incident for post-mortem' });
    ok(!!inc, 'incident opened for the post-mortem flow');
    const badUpd = await jfetch(`/api/incidents/${inc.id}/updates`, { method: 'POST', cookie, body: { status: 'wat', body: '' } });
    ok(badUpd.status === 400, 'invalid update status rejected');
    const upd = await jfetch(`/api/incidents/${inc.id}/updates`, { method: 'POST', cookie, body: { status: 'identified', body: 'Bad deploy identified; rolling back.' } });
    ok(upd.status === 200 && (upd.json.updates ?? []).length === 1, 'incident update posted');
    const resolvedUpd = await jfetch(`/api/incidents/${inc.id}/updates`, { method: 'POST', cookie, body: { status: 'resolved', body: 'Rollback complete, error rates normal.' } });
    ok(resolvedUpd.status === 200 && resolvedUpd.json.status === 'resolved' && resolvedUpd.json.resolvedAt, 'resolved update resolves the incident');
    const pm = await jfetch(`/api/incidents/${inc.id}/postmortem`, { method: 'PATCH', cookie, body: { summary: 'Bad deploy', rootCause: 'Unguarded config change', remediation: 'Added deploy checklist + canary' } });
    ok(pm.status === 200 && pm.json.postMortem?.rootCause === 'Unguarded config change', 'post-mortem saved');
    await jfetch(`/api/monitors/${downId}`, { method: 'DELETE', cookie });
  }

  section('UP-1: billing — plans, free activation, invoices (G3)');
  {
    const noAuth = await jfetch('/api/billing');
    ok(noAuth.status === 401, 'billing API requires a session');
    const bl = await jfetch('/api/billing', { cookie });
    ok(bl.status === 200 && (bl.json.plans ?? []).length >= 4, 'billing endpoint lists the plan catalog');
    ok(bl.json.billingConfigured === false, 'billing honestly reports gateway not configured in smoke env');
    const free = (bl.json.plans ?? []).find((p) => Number(p.priceMonthly) === 0);
    ok(!!free, 'free tier exists in the catalog');
    const act = await jfetch('/api/billing/checkout', { method: 'POST', cookie, body: { planId: free.id } });
    ok(act.status === 200 && act.json.activated === true, 'free tier activates without a gateway');
    ok(act.json.invoice?.status === 'paid' && Number(act.json.invoice.amount) === 0, 'honest zero-cost invoice recorded');
    const bl2 = await jfetch('/api/billing', { cookie });
    ok(bl2.json.subscription?.status === 'active' && bl2.json.subscription?.planId === free.id, 'subscription active on the free plan');
    ok((bl2.json.invoices ?? []).length >= 1, 'invoice listed in billing view');
    const cancel = await jfetch('/api/billing/cancel', { method: 'POST', cookie });
    ok(cancel.status === 200, 'cancel (auto-renew off) honored');
    const starterPlan = (bl2.json.plans ?? []).find((p) => p.id === 'plan_starter');
    const paidCheckout = await jfetch('/api/billing/checkout', { method: 'POST', cookie, body: { planId: starterPlan.id } });
    ok(paidCheckout.status === 502 && paidCheckout.json?.error?.code === 'GATEWAY_ERROR', '2-b: paid checkout initiation honestly reports the unconfigured gateway (502 GATEWAY_ERROR)', `got ${paidCheckout.status} ${paidCheckout.json?.error?.code}`);
    const bl3 = await jfetch('/api/billing', { cookie });
    const failedInv = (bl3.json.invoices ?? []).find((i) => i.planId === starterPlan.id && i.status === 'failed');
    ok(!!failedInv && String(failedInv.error ?? '').length > 0, '2-b: failed checkout recorded as an honest failed invoice with the gateway error');
    const whNoSig = await jfetch('/billing/webhook', { method: 'POST', body: { event: 'x', data: {} } });
    ok(whNoSig.status === 401, 'billing webhook rejects unsigned requests');
    const whWrongSig = await fetch(`${BASE}/billing/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'verif-hash': 'totally-wrong-hash' }, body: JSON.stringify({ event: 'charge.completed', data: { tx_ref: 'x', id: 1 } }) });
    ok(whWrongSig.status === 401, '2-b: billing webhook rejects a wrong signature');
    // Correct signature + unknown tx_ref is honestly ignored (no state change).
    const whUnk = await fetch(`${BASE}/billing/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'verif-hash': 'smoke-webhook-hash' }, body: JSON.stringify({ event: 'charge.completed', data: { tx_ref: 'unknown-tx-ref', id: 12345 } }) });
    const whUnkJson = await whUnk.json().catch(() => ({}));
    ok(whUnk.status === 200 && whUnkJson.ok === true && whUnkJson.ignored === 'unknown tx_ref', '2-b: webhook with correct signature + unknown tx_ref is ignored honestly');
    // Correct signature + the failed invoice's tx_ref: double-verification runs
    // against the gateway (unconfigured here) and the invoice stays failed.
    const whVerify = await fetch(`${BASE}/billing/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'verif-hash': 'smoke-webhook-hash' }, body: JSON.stringify({ event: 'charge.completed', data: { tx_ref: failedInv.txRef, id: 999888 } }) });
    ok(whVerify.status === 200, '2-b: signed webhook accepted');
    const bl4 = await jfetch('/api/billing', { cookie });
    const stillFailed = (bl4.json.invoices ?? []).find((i) => i.id === failedInv.id);
    ok(stillFailed?.status === 'failed', '2-b: transaction double-verification against the gateway keeps the invoice honestly failed without a gateway');
  }

  section('UP-1: export (G8)');
  {
    const mons = await fetch(`${BASE}/api/export/monitors.csv`, { headers: { cookie } });
    const monsCsv = await mons.text();
    ok(mons.status === 200 && (mons.headers.get('content-disposition') ?? '').includes('attachment'), 'monitors CSV export served as attachment');
    ok(monsCsv.includes('name,type,target'), 'monitors CSV header present');
    const incs = await fetch(`${BASE}/api/export/incidents.json`, { headers: { cookie } });
    const incsJson = await incs.json();
    ok(incs.status === 200 && Array.isArray(incsJson.data), 'incidents JSON export served');
    const incsCsv = await fetch(`${BASE}/api/export/incidents.csv`, { headers: { cookie } });
    ok(incsCsv.status === 200, 'incidents CSV export served');
    const probes = await fetch(`${BASE}/api/export/monitors/${monitorId}/probes.csv`, { headers: { cookie } });
    const probesText = await probes.text();
    ok(probes.status === 200 && probesText.startsWith('at,ok,latencyMs'), 'probe history CSV export served', `${probes.status} ${probesText.slice(0, 80)}`);
  }

  section('UP-1: status page v2 + subscribers (G5, G14)');
  {
    const sub = await fetch(`${BASE}/status/${SLUG}/subscribe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'follower@example.com' }) });
    const subJson = await sub.json().catch(() => ({}));
    ok(sub.status === 201 && subJson.ok === true, 'status subscriber accepted', `${sub.status} ${JSON.stringify(subJson).slice(0, 120)}`);
    const subDup = await fetch(`${BASE}/status/${SLUG}/subscribe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'follower@example.com' }) });
    const dupJson = await subDup.json().catch(() => ({}));
    ok(subDup.status === 200 && dupJson.already === true, 'duplicate subscribe is idempotent', `${subDup.status} ${JSON.stringify(dupJson).slice(0, 120)}`);
    const subBad = await fetch(`${BASE}/status/${SLUG}/subscribe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'not-an-email' }) });
    ok(subBad.status === 400, 'invalid subscriber email rejected');
    const rss = await fetch(`${BASE}/status/${SLUG}/feed.xml`);
    const rssText = await rss.text();
    ok(rss.status === 200 && (rss.headers.get('content-type') ?? '').includes('application/rss+xml') && rssText.includes('<rss version="2.0"'), '2-b: status page RSS feed served');
    const api = await jfetch(`/status/${SLUG}/api`);
    ok(Array.isArray(api.json.incidents) && Array.isArray(api.json.maintenance), 'public payload carries incidents + maintenance arrays');
    ok(api.json.monitors.every((m) => Array.isArray(m.perDay90)), 'public payload carries 90-day uptime bars');
  }

  section('UP-1: badge styles/sizes (G6)');
  {
    const flat = await fetch(`${BASE}/badge/${monitorId}.svg?style=flat&size=sm`);
    const flatSvg = await flat.text();
    ok(flat.status === 200 && flatSvg.includes('height="18"') && !flatSvg.includes('linearGradient'), 'flat sm badge served without gradient');
    const plastic = await fetch(`${BASE}/badge/${monitorId}.svg?style=plastic&size=lg`);
    const plasticSvg = await plastic.text();
    ok(plastic.status === 200 && plasticSvg.includes('height="30"') && plasticSvg.includes('stroke="rgba(0,0,0,.35)"'), 'plastic lg badge served with gloss stroke');
    const flatSquare = await fetch(`${BASE}/badge/${monitorId}.svg?style=flat-square`);
    const flatSquareSvg = await flatSquare.text();
    ok(flatSquare.status === 200 && flatSquareSvg.includes('rx="0"') && !flatSquareSvg.includes('linearGradient'), '2-b: flat-square badge is sharp and unglossed');
    const ftb = await fetch(`${BASE}/badge/${monitorId}.svg?style=for-the-badge`);
    const ftbSvg = await ftb.text();
    ok(ftb.status === 200 && ftbSvg.includes('height="28"') && ftbSvg.includes('font-weight="800"') && ftbSvg.includes('letter-spacing="1"'), '2-b: for-the-badge format is tall, bold, uppercase-tracked');
    const etag = plastic.headers.get('etag');
    ok(!!etag, 'badge carries an ETag');
    const revalidate = await fetch(`${BASE}/badge/${monitorId}.svg?style=plastic&size=lg`, { headers: { 'if-none-match': etag } });
    ok(revalidate.status === 304, 'badge revalidates with If-None-Match → 304');
  }

  section('UP-1: one-off maintenance windows (G15)');
  {
    const start = new Date(Date.now() - 3600000).toISOString();
    const end = new Date(Date.now() + 3600000).toISOString();
    const once = await jfetch('/api/maintenance', { method: 'POST', cookie, body: { name: 'Smoke once window', kind: 'once', startAt: start, endAt: end } });
    ok(once.status === 201 && once.json.kind === 'once', 'one-off maintenance window created');
    const badOnce = await jfetch('/api/maintenance', { method: 'POST', cookie, body: { name: 'Bad once', kind: 'once', startAt: end, endAt: start } });
    ok(badOnce.status === 400, 'one-off window with end before start rejected');
    const onceDel = await jfetch(`/api/maintenance/${once.json.id}`, { method: 'DELETE', cookie });
    ok(onceDel.status === 200, 'one-off window deleted');
  }

  section('UP-1: platform admin management surface (G1)');
  {
    const ov = await jfetch('/api/admin/overview', { cookie: adminCookie });
    ok(ov.status === 200 && ov.json.orgs?.total >= 1 && typeof ov.json.billing?.mrr === 'number', 'admin overview counts orgs + billing');
    const users = await jfetch('/api/admin/users', { cookie: adminCookie });
    ok(users.status === 200 && (users.json.data ?? []).length >= 1, 'admin user list works');
    const mons = await jfetch('/api/admin/monitors', { cookie: adminCookie });
    ok(mons.status === 200 && (mons.json.data ?? []).length >= 1, 'admin monitor list works');
    const incs = await jfetch('/api/admin/incidents', { cookie: adminCookie });
    ok(incs.status === 200 && Array.isArray(incs.json.data), 'admin incident list works');
    const subs = await jfetch('/api/admin/subscriptions', { cookie: adminCookie });
    ok(subs.status === 200 && Array.isArray(subs.json.data), 'admin subscription list works');
    const plans = await jfetch('/api/admin/plans', { cookie: adminCookie });
    const growth = (plans.json.data ?? []).find((p) => p.id === 'plan_growth');
    const planEdit = await jfetch(`/api/admin/plans/${growth.id}`, { method: 'PATCH', cookie: adminCookie, body: { priceMonthly: 31 } });
    ok(planEdit.status === 200 && planEdit.json.priceMonthly === 31, 'admin plan customization works');
    await jfetch(`/api/admin/plans/${growth.id}`, { method: 'PATCH', cookie: adminCookie, body: { priceMonthly: 29 } });
    const flags = await jfetch('/api/admin/flags', { method: 'POST', cookie: adminCookie, body: { signupEnabled: false } });
    ok(flags.status === 200 && flags.json.flags?.signupEnabled === false, 'signup feature flag toggled off');
    const flagsBack = await jfetch('/api/admin/flags', { method: 'POST', cookie: adminCookie, body: { signupEnabled: true } });
    ok(flagsBack.json.flags?.signupEnabled === true, 'signup feature flag restored');
    const bc = await jfetch('/api/admin/broadcast', { method: 'POST', cookie: adminCookie, body: { message: 'Smoke broadcast', level: 'warn' } });
    ok(bc.status === 200 && bc.json.broadcast?.message === 'Smoke broadcast', 'broadcast banner published');
    const meBc = await jfetch('/auth/me', { cookie });
    ok(meBc.json.broadcast?.message === 'Smoke broadcast', '/auth/me carries the broadcast to the app');
    const bcClear = await jfetch('/api/admin/broadcast', { method: 'POST', cookie: adminCookie, body: { message: '' } });
    ok(bcClear.status === 200 && bcClear.json.broadcast === null, 'broadcast cleared');
    const audit = await jfetch('/api/admin/audit', { cookie: adminCookie });
    ok(audit.status === 200 && (audit.json.data ?? []).length >= 10, 'platform-wide audit readable');
    const adminActions = new Set((audit.json.data ?? []).map((x) => x.action));
    ok(adminActions.has('admin.flags_updated') && adminActions.has('admin.broadcast_set'), 'admin actions audited');
    // suspend a THROWAWAY user (never the session owner — that would revoke our cookie)
    const throwaway = await jfetch('/api/team', { method: 'POST', cookie, body: { email: `susp-${Date.now()}@example.com`, password: 'Bismillah-tmp-1', role: 'viewer' } });
    ok(throwaway.status === 201, 'throwaway user created for the suspend test');
    const susp = await jfetch(`/api/admin/users/${throwaway.json.id}/suspend`, { method: 'POST', cookie: adminCookie });
    ok(susp.status === 200 && susp.json.user?.status === 'suspended', 'user suspend works from the admin surface');
    const react = await jfetch(`/api/admin/users/${throwaway.json.id}/activate`, { method: 'POST', cookie: adminCookie });
    ok(react.status === 200, 'user reactivate works');
  }

  section('2-b: JSON-path monitor assertion against /healthz');
  {
    const mk = await jfetch('/api/monitors', { method: 'POST', cookie, body: { name: 'JSON assertion', type: 'http', url: `${BASE}/healthz`, intervalSec: 10, jsonPath: 'status', jsonExpected: 'ok' } });
    ok(mk.status === 201 && mk.json.jsonPath === 'status', '2-b: jsonPath monitor created');
    const jpId = mk.json.id;
    const det = await waitFor(async () => {
      const d = await jfetch(`/api/monitors/${jpId}`, { cookie });
      return d.json?.probes?.length ? d.json : null;
    }, { timeoutMs: 30000, label: 'jsonPath probe result' });
    ok(det.monitor.lastOk === true, `2-b: jsonPath assertion passed (${det.probes[0]?.latencyMs}ms)`);
    const bad = await jfetch('/api/monitors', { method: 'POST', cookie, body: { name: 'bad jsonpath', type: 'http', url: `${BASE}/healthz`, jsonPath: 'status; DROP' } });
    ok(bad.status === 400, '2-b: invalid jsonPath rejected');
    const domNoHost = await jfetch('/api/monitors', { method: 'POST', cookie, body: { name: 'domain', type: 'domain' } });
    ok(domNoHost.status === 400 && String(domNoHost.json?.error?.message).includes('host'), '2-b: domain monitor requires a host');
    const domOk = await jfetch('/api/monitors', { method: 'POST', cookie, body: { name: 'Domain expiry', type: 'domain', host: 'example.com', domainMinDaysLeft: 5, intervalSec: 60 } });
    ok(domOk.status === 201 && domOk.json.type === 'domain' && domOk.json.domainMinDaysLeft === 5, '2-b: domain expiry monitor accepted (RDAP radar)');
    await jfetch(`/api/monitors/${domOk.json.id}`, { method: 'DELETE', cookie });
    await jfetch(`/api/monitors/${jpId}`, { method: 'DELETE', cookie });
  }

  section('2-b: channel repeat policy (re-notify)');
  {
    const ch = await jfetch('/api/channels', { method: 'POST', cookie, body: { name: 'Repeat webhook', type: 'webhook', target: `${BASE}/echo`, reNotifySec: 900 } });
    ok(ch.status === 201 && ch.json.reNotifySec === 900, '2-b: channel created with 900s re-notify policy');
    const badRe = await jfetch('/api/channels', { method: 'POST', cookie, body: { name: 'bad repeat', type: 'webhook', target: `${BASE}/echo`, reNotifySec: 90000 } });
    ok(badRe.status === 400, '2-b: reNotifySec above 86400 rejected');
    await jfetch(`/api/channels/${ch.json.id}`, { method: 'DELETE', cookie });
  }

  section('2-b: weekly digest toggle');
  {
    const on = await jfetch('/api/org/digest', { method: 'POST', cookie, body: { enabled: true } });
    ok(on.status === 200 && on.json.digestWeekly === true, '2-b: weekly digest enabled');
    const get = await jfetch('/api/org/digest', { cookie });
    ok(get.status === 200 && get.json.digestWeekly === true, '2-b: digest state readable');
    const off = await jfetch('/api/org/digest', { method: 'POST', cookie, body: { enabled: false } });
    ok(off.json.digestWeekly === false, '2-b: weekly digest disabled again');
  }

  section('2-b: reject with reason + password reset + admin ledger/health/plan CRUD');
  {
    // second org: signed up, approved, then rejected with a stated reason
    const EMAIL2 = `smoke2-${Date.now()}@example.com`;
    const su2 = await jfetch('/auth/signup', { method: 'POST', body: { orgName: 'Reject Org', name: 'Second Owner', email: EMAIL2, password: 'Bismillah-smoke-2' } });
    ok(su2.status === 201, '2-b: second org created (pending)');
    const cookie2 = (su2.res.headers.getSetCookie?.() ?? []).find((c) => c.startsWith('um_sess='))?.split(';')[0] ?? '';
    const adminList2 = await jfetch('/api/admin/orgs', { cookie: adminCookie });
    const org2 = (adminList2.json?.data ?? []).find((o) => o.ownerEmail === EMAIL2);
    ok(!!org2, '2-b: second org appears for the admin');
    const rej = await jfetch(`/api/admin/orgs/${org2.id}/reject`, { method: 'POST', cookie: adminCookie, body: { reason: 'Incomplete organization profile' } });
    ok(rej.status === 200 && rej.json.org?.approval === 'rejected' && rej.json.org?.rejectionReason === 'Incomplete organization profile', '2-b: reject stores the stated reason');
    const relog = await jfetch('/auth/login', { method: 'POST', body: { email: EMAIL2, password: 'Bismillah-smoke-2' } });
    ok(relog.status === 403 && relog.json?.error?.code === 'ORG_REJECTED' && String(relog.json?.error?.message).includes('Incomplete organization profile'), '2-b: rejected org login honestly carries the stated reason');
    // admin ledger + health + realtime
    const invs = await jfetch('/api/admin/invoices', { cookie: adminCookie });
    ok(invs.status === 200 && Array.isArray(invs.json.data), '2-b: admin invoice ledger readable');
    const health = await jfetch('/api/admin/health', { cookie: adminCookie });
    ok(health.status === 200 && health.json.status === 'ok' && typeof health.json.engine?.scheduled === 'number', '2-b: admin system health reports engine + store');
    const adminRt = await waitFor(async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      try {
        const res = await fetch(`${BASE}/api/admin/rt`, { headers: { cookie: adminCookie }, signal: ctrl.signal });
        const reader = res.body.getReader();
        const { value } = await reader.read();
        const text = new TextDecoder().decode(value ?? new Uint8Array());
        return text.includes('event: hello') && text.includes('platform-admin') ? text : null;
      } catch { return null; }
      finally { clearTimeout(timer); ctrl.abort(); }
    }, { timeoutMs: 10000, label: 'admin SSE hello frame' });
    ok(!!adminRt, '2-b: /api/admin/rt streams the admin realtime hello');
    const adminRtNoAuth = await fetch(`${BASE}/api/admin/rt`);
    ok(adminRtNoAuth.status === 401, '2-b: admin realtime requires the admin session');
    // plan CRUD
    const created = await jfetch('/api/admin/plans', { method: 'POST', cookie: adminCookie, body: { name: 'Smoke Scale', priceMonthly: 41, maxMonitors: 120, minIntervalSec: 30, currency: 'USD', features: ['custom'], sortOrder: 9, enabled: false } });
    ok(created.status === 201 && created.json.id?.startsWith('plan_'), '2-b: admin creates a custom plan (201)');
    const patched = await jfetch(`/api/admin/plans/${created.json.id}`, { method: 'PATCH', cookie: adminCookie, body: { priceMonthly: 39 } });
    ok(patched.status === 200 && patched.json.priceMonthly === 39, '2-b: custom plan patched');
    const del = await jfetch(`/api/admin/plans/${created.json.id}`, { method: 'DELETE', cookie: adminCookie });
    ok(del.status === 200 && del.json.deleted === true, '2-b: unused custom plan deleted');
    // reset password on a throwaway user
    const throwaway2 = await jfetch('/api/team', { method: 'POST', cookie, body: { email: `reset-${Date.now()}@example.com`, password: 'Bismillah-tmp-2', role: 'viewer' } });
    ok(throwaway2.status === 201, '2-b: throwaway user created for the reset test');
    const rp = await jfetch(`/api/admin/users/${throwaway2.json.id}/reset-password`, { method: 'POST', cookie: adminCookie });
    ok(rp.status === 200 && rp.json.reset === true, '2-b: admin reset-password works (standard phrase, sessions revoked)');
  }

  section('2-b: downgrade guards');
  {
    const bl = await jfetch('/api/billing', { cookie });
    const starter = (bl.json.plans ?? []).find((p) => p.id === 'plan_starter');
    const noSub = await jfetch('/api/billing/downgrade', { method: 'POST', cookie, body: { planId: starter.id } });
    ok(noSub.status === 400 && ['NO_SUBSCRIPTION', 'NOT_A_DOWNGRADE'].includes(noSub.json?.error?.code), '2-b: downgrade honestly guarded (no cheaper target from the free tier)', noSub.json?.error?.code);
    const notDown = await jfetch('/api/billing/downgrade', { method: 'POST', cookie, body: { planId: 'plan_does_not_exist' } });
    ok(notDown.status === 404, '2-b: downgrade to an unknown plan 404s');
  }


  section('status page patch + delete, channel delete, monitor delete');
  {
    const sps = await jfetch('/api/status-pages', { cookie });
    const sp = sps.json.data[0];
    const patched = await jfetch(`/api/status-pages/${sp.id}`, { method: 'PATCH', cookie, body: { customMessage: 'Updated message' } });
    ok(patched.status === 200 && patched.json.customMessage === 'Updated message', 'status page patched');
    const del = await jfetch(`/api/status-pages/${sp.id}`, { method: 'DELETE', cookie });
    ok(del.status === 200, 'status page deleted');
    const gone = await jfetch(`/status/${SLUG}/api`);
    ok(gone.status === 404, 'public page gone after delete');
    const chs = await jfetch('/api/channels', { cookie });
    const ch = chs.json.data[0];
    const chPatch = await jfetch(`/api/channels/${ch.id}`, { method: 'PATCH', cookie, body: { name: 'Renamed webhook' } });
    ok(chPatch.status === 200 && chPatch.json.name === 'Renamed webhook', 'channel renamed');
    const chDel = await jfetch(`/api/channels/${ch.id}`, { method: 'DELETE', cookie });
    ok(chDel.status === 200, 'channel deleted');
    const monDel = await jfetch(`/api/monitors/${monitorId}`, { method: 'DELETE', cookie });
    ok(monDel.status === 200, 'monitor deleted');
    const empty = await jfetch('/api/monitors', { cookie });
    ok(empty.json.data.length === 0, 'monitor list empty after delete');
  }

  section('honest 404s + method handling');
  {
    const nf = await jfetch('/api/definitely-not-a-route', { cookie });
    ok(nf.status === 404 && nf.json?.error?.code === 'NOT_FOUND', 'unknown /api route → 404 NOT_FOUND');
    const html404 = await fetch(`${BASE}/definitely-not-a-page`);
    ok(html404.status === 404, 'unknown page → 404');
    const badJson = await fetch(`${BASE}/api/monitors`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: '{not-json' });
    ok(badJson.status === 400, 'malformed JSON body → 400');
    const badHeartbeat = await fetch(`${BASE}/heartbeat/x`, { method: 'DELETE' });
    ok(badHeartbeat.status === 405, 'heartbeat rejects DELETE with 405');
  }
} catch (e) {
  failures.push(`UNEXPECTED: ${e.message}`);
  console.log(`\n  UNEXPECTED FAILURE: ${e.stack ?? e}`);
  console.log(`\n── server log tail ──\n${tail(40)}`);
} finally {
  await shutdown();
}

console.log(`\n════════════════════════════════════════`);
console.log(`SMOKE RESULT: ${pass} passed, ${failures.length} failed (${Math.round((Date.now() - STARTED) / 1000)}s)`);
if (failures.length) {
  console.log('FAILED:');
  for (const f of failures) console.log(`  - ${f}`);
  console.log(`\n── server log tail ──\n${tail(30)}`);
  process.exit(1);
}
console.log('ALL ASSERTIONS PASSED');
process.exit(0);
