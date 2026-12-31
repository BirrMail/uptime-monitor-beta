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
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', UPTIME_SEED_DEMO: '' },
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
    ok(idx.status === 200, 'GET / serves the dashboard shell');
    ok(html.includes('/assets/app.js') && html.includes('/assets/app.css'), 'shell mounts app.js + app.css');
    for (const asset of ['/assets/app.css', '/assets/app.js', '/assets/status.js', '/assets/kiosk.js']) {
      const r = await fetch(`${BASE}${asset}`);
      ok(r.status === 200, `GET ${asset} → 200`, `got ${r.status}`);
    }
    const appJs = await (await fetch(`${BASE}/assets/app.js`)).text();
    ok(appJs.length > 20000, 'app.js is the full client (not a stub)', `${appJs.length} bytes`);
    const kiosk = await fetch(`${BASE}/kiosk`);
    ok(kiosk.status === 200 && (await kiosk.text()).includes('kiosk-root'), 'GET /kiosk serves the NOC wall shell');
    const oa = await jfetch('/openapi.json');
    ok(oa.status === 200 && oa.json.paths && oa.json.paths['/api/monitors'], '/openapi.json lists real paths');
  }

  section('auth: signup, bad login, login');
  const EMAIL = `smoke-${Date.now()}@example.com`;
  const PASSWORD = 'Bismillah-smoke-1';
  let cookie = '';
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
