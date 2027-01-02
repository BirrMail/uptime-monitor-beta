// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — enterprise server (22 Rojab 1448 AH, UP-1 revamp). Zero-dep node:http.
// Auth (orgs/users/sessions, scrypt, TOTP 2FA), monitors full CRUD, SLA
// percentiles, alert channels (email/webhook+HMAC/telegram/slack/discord/teams),
// incidents with flapping suppression + updates + post-mortems, maintenance
// windows (weekly + one-off), public status pages (SSE live, 90-day bars,
// incident timeline, subscribers), styled SVG badges, public API v1 with scoped
// keys + rate limiting, realtime SSE, audit log, heartbeat dead-man switch
// inbound, kiosk NOC wall, /healthz, /openapi.json. UP-1 adds: account approval
// gating, platform admin plane (env-credentialed, never stored in DB),
// monetization (plans/subscriptions/invoices + Flutterwave checkout + webhook),
// team management, data export, marketing surface, guided onboarding,
// broadcast + feature flags. White-light-first enterprise dashboard from src/ui.mjs.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { dataPlane, eq, and, gte, lt } from './store.mjs';
import { createAuthService, hashPassword, verifyPassword, sha256hex, SESSION_COOKIE, SESSION_TTL_DAYS, roleAtLeast, protectSecret, revealSecret } from './auth.mjs';
import { generateTotpSecret, verifyTotp, otpauthUri } from './totp.mjs';
import { qrSvg } from './qr.mjs';
import { createProbeEngine } from './monitor.mjs';
import { createIncidentEngine } from './incidents.mjs';
import { createAlertRouter } from './alerts.mjs';
import { sendEmail } from './notify.mjs';
import { seedPlans, billingProvider, nextInvoiceNumber, periodWindow, checkMonitorQuota } from './billing.mjs';
import { validateMonitor, validateChannel, validateStatusPage, validateMaintenance, validateApiKey, validateTeamInvite, validateIncidentUpdate, validatePostMortem, validateSubscriber, validatePlan } from './validate.mjs';
import { pinDnsHosts } from './dns-pin.mjs';

// BismiLLAH (23 Rojab 1448 AH): pin the store endpoint(s) ONCE at boot — the
// deployment box's resolver adds seconds per fresh DNS lookup and the store is
// touched on every auth/admin path. Honest, non-fatal, logged.
await pinDnsHosts([
  process.env.UPTIME_COSLAYER_ENDPOINT,
  process.env.UPTIME_PGHOST,
].filter(Boolean), (m) => console.log(`[uptime] ${m}`));

const __dirname = dirname(fileURLToPath(import.meta.url));
const VERSION = '0.7.0';
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const startedAt = Date.now();
const log = (m) => console.log(`[uptime] ${new Date().toISOString()} ${m}`);
// A monitoring box must not die from a stray async rejection — log it honestly
// and keep serving (the per-request try/catch below handles the normal paths).
process.on('unhandledRejection', (e) => log(`unhandled rejection (contained): ${String(e?.stack ?? e).slice(0, 300)}`));

const PROBE_KEEP_DAYS = Number(process.env.UPTIME_RETENTION_DAYS || 30);
const PROBE_KEEP_PER_MONITOR = Number(process.env.UPTIME_PROBE_KEEP_PER_MONITOR || 5000);
const PROBE_CONCURRENCY = Number(process.env.UPTIME_PROBE_CONCURRENCY || 4);
const API_RATE_PER_MIN = Number(process.env.UPTIME_API_RATE || 120);
const SLA_MAX_SAMPLES = Number(process.env.UPTIME_SLA_MAX_SAMPLES || 20000);

// ── static client assets (read once at boot; served as-is) ────────────────────
function readAsset(name) {
  return fs.readFileSync(join(__dirname, 'client', name), 'utf8');
}
const APP_CSS = readAsset('app.css');
const APP_JS = readAsset('app.js');
const STATUS_JS = readAsset('status.js');
const KIOSK_JS = readAsset('kiosk.js');
const MKT_JS = readAsset('marketing.js');
const ADMIN_JS = readAsset('admin.js');
// Docs surfaced on the public site are read from the repository docs/ at boot
// so the page and the file can never disagree (G-U4).
const BADGES_MD = fs.readFileSync(join(__dirname, '..', 'docs', 'BADGES.md'), 'utf8');
// Content-hash asset version: every deploy yields fresh asset URLs (?v=…), so
// edge/browser caches can never serve a stale client against a new server.
const ASSET_V = crypto.createHash('sha256')
  .update(APP_CSS + APP_JS + STATUS_JS + KIOSK_JS + MKT_JS + ADMIN_JS)
  .digest('base64url').slice(0, 12);
const ui = await import('./ui.mjs');

// ── services ──────────────────────────────────────────────────────────────────
const store = await dataPlane(log);
const auth = createAuthService({ store, log });
const alerts = createAlertRouter({ store, log });

// ── platform settings (feature flags + broadcast) — single doc, cached 30s ───
let settingsCache = { at: 0, doc: null };
async function platformSettings(force = false) {
  if (!force && settingsCache.doc && Date.now() - settingsCache.at < 30000) return settingsCache.doc;
  let doc = await store.get('platform_settings', 'platform').catch(() => null);
  if (!doc) {
    doc = await store.insert('platform_settings', {
      id: 'platform', flags: { signupEnabled: true, maintenanceMode: false }, broadcast: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    }).catch(() => ({ id: 'platform', flags: { signupEnabled: true }, broadcast: null }));
  }
  settingsCache = { at: Date.now(), doc };
  return doc;
}
async function savePlatformSettings(patch) {
  const cur = await platformSettings(true);
  const next = await store.update('platform_settings', 'platform', { ...patch, updatedAt: new Date().toISOString() });
  settingsCache = { at: Date.now(), doc: next ?? { ...cur, ...patch } };
  return settingsCache.doc;
}

// ── status-page subscriber emails (G14) — fired by the incident engine hook ──
async function notifyStatusSubscribers(monitor, incident, kind) {
  try {
    if (!monitor?.orgId) return;
    const { data: pages } = await store.list('status_pages', { filter: eq('orgId', String(monitor.orgId)), limit: 50 });
    const smtp = (await import('./notify.mjs')).smtpCredsFromEnv();
    const when = new Date().toISOString();
    for (const page of pages ?? []) {
      const sel = (page.monitorIds ?? []).map(String);
      if (sel.length && !sel.includes(String(monitor.id))) continue;
      const { data: subs } = await store.list('status_subscribers', { filter: and(eq('orgId', String(page.orgId)), eq('slug', String(page.slug))), limit: 1000 });
      for (const sub of subs ?? []) {
        if (!sub.email) continue;
        const subject = kind === 'down'
          ? `[STATUS] ${incident?.monitorName ?? monitor.name} is down — ${page.name}`
          : `[STATUS] ${incident?.monitorName ?? monitor.name} has recovered — ${page.name}`;
        const text = `${incident?.monitorName ?? monitor.name}: ${kind === 'down' ? 'DOWN' : 'RECOVERED'}\nAt: ${when}\nSummary: ${incident?.summary ?? ''}\nLatest update: ${(incident?.updates ?? []).slice(-1)[0]?.body ?? 'n/a'}\n\nLive page: ${process.env.UPTIME_PUBLIC_BASE_URL || ''}/status/${page.slug}\nYou receive this because you subscribed to updates on the ${page.name} status page.\n— Uptime Monitor`;
        await sendEmail({ ...smtp, to: sub.email, subject, text }).catch(() => null);
      }
    }
  } catch (e) { log(`status subscriber notify failed: ${String(e).slice(0, 140)}`); }
}

const incidents = createIncidentEngine({
  store, alerts, log,
  // Every engine-side incident lifecycle event fans out BOTH to the realtime
  // hub (dashboards kiosk walls subscribed over /api/rt get live open/ack/
  // resolve frames) and to the status-page subscriber email hook.
  onIncidentEvent: (m, inc, kind) => {
    hub.publishIncident(String(m.orgId), inc);
    return notifyStatusSubscribers(m, inc, kind);
  },
});

// ── platform admin (env-credentialed, NEVER stored in the database) ──────────
// A separate auth area: stateless HMAC-signed cookie minted only after the
// request credentials match ADMIN_EMAIL / ADMIN_PASSWORD from the environment.
const ADMIN_COOKIE = 'um_admin';
const ADMIN_CONFIGURED = Boolean(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD);
// The HMAC key for the admin cookie is derived ONCE (memoized): the previous
// per-request scryptSync re-derived the same key on every admin call, and on a
// CPU-throttled 128MB box that synchronous KDF stalled the whole event loop
// for seconds at a time — the same class of stall milestone 7 removed from the
// user-auth path. Same parameters, same key, one derivation.
let ADMIN_COOKIE_KEY = null;
function adminCookieKey() {
  if (!ADMIN_COOKIE_KEY) {
    ADMIN_COOKIE_KEY = crypto.scryptSync(process.env.SESSION_SECRET || `uptime-admin-${process.env.ADMIN_EMAIL ?? ''}`, 'uptime-admin-cookie-salt', 32);
  }
  return ADMIN_COOKIE_KEY;
}
function mintAdminToken() {
  const body = Buffer.from(JSON.stringify({ exp: Date.now() + 12 * 3600000, jti: crypto.randomBytes(8).toString('hex') })).toString('base64url');
  const sig = crypto.createHmac('sha256', adminCookieKey()).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function verifyAdminToken(token) {
  if (!token) return false;
  const [body, sig] = String(token).split('.');
  if (!body || !sig) return false;
  const expect = crypto.createHmac('sha256', adminCookieKey()).update(body).digest('base64url');
  const a = Buffer.from(sig); const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try { return Date.now() < (JSON.parse(Buffer.from(body, 'base64url').toString('utf8')).exp ?? 0); } catch { return false; }
}
function adminFromReq(req) { return verifyAdminToken(getCookie(req, ADMIN_COOKIE)); }
function setAdminCookie(res, token) {
  res.setHeader('set-cookie', `${ADMIN_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${12 * 3600}`);
}
function clearAdminCookie(res) {
  res.setHeader('set-cookie', `${ADMIN_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

// ── SSE hub ───────────────────────────────────────────────────────────────────
const hub = {
  clients: new Set(),
  add(c) { this.clients.add(c); },
  remove(c) { this.clients.delete(c); clearInterval(c.hb); try { c.res.end(); } catch { /* gone */ } },
  publishProbe(orgId, monitorId, payload) {
    for (const c of this.clients) {
      if (c.slug) { if ((c.monitorIds ?? []).map(String).includes(String(monitorId))) sseSend(c.res, 'probe', payload); }
      else if (String(c.orgId) === String(orgId)) sseSend(c.res, 'probe', payload);
    }
  },
  publishIncident(orgId, incident) {
    for (const c of this.clients) {
      if (c.slug) { if ((c.monitorIds ?? []).map(String).includes(String(incident.monitorId))) sseSend(c.res, 'incident', incident); }
      else if (String(c.orgId) === String(orgId)) sseSend(c.res, 'incident', incident);
    }
  },
  // Org-level events (track 2-b): approval decisions, suspensions and billing
  // confirmations land live on every signed-in dashboard of that org — the
  // waiting room flips to the dashboard the instant an approval happens.
  publishOrgEvent(orgId, payload) {
    for (const c of this.clients) {
      if (!c.slug && String(c.orgId) === String(orgId)) sseSend(c.res, 'org', payload);
    }
  },
  // Platform-admin realtime (track 2-b): signups, decisions and payments push
  // to every open admin console over its own SSE channel.
  adminClients: new Set(),
  publishAdmin(event, data) {
    for (const c of this.adminClients) sseSend(c.res, event, data);
  },
};
function sseInit(res) {
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.write('retry: 3000\n\n');
}
function sseSend(res, event, data) {
  try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* client gone */ }
}

// ── probe pipeline ────────────────────────────────────────────────────────────
// Rolling-24h stats are heavily read (badges, monitor cards, status pages) and
// invalidated by every probe insert. On a CPU-throttled box a full recompute
// per request caused multi-second latency spikes, so the cache is bounded
// (30s TTL) with a stale-while-recompute refresh: requests always get a value
// immediately, a background job refreshes it at most once per TTL window.
const statsCache = new Map(); // orgId -> { at, map, recomputing? }
function bustStats(orgId) {
  const c = statsCache.get(String(orgId));
  // soft bust: a fresh-enough snapshot is served while the background refresh
  // picks up the just-landed probe; only truly stale entries drop right away
  if (c && Date.now() - c.at > 20000) statsCache.delete(String(orgId));
}
async function stats24h(orgId) {
  const key = String(orgId);
  const c = statsCache.get(key);
  if (c && Date.now() - c.at < 30000) return c.map;
  const since = () => new Date(Date.now() - 86400000).toISOString();
  if (c) {
    if (!c.recomputing) {
      c.recomputing = true;
      store.probeStats(orgId, since())
        .then((map) => statsCache.set(key, { at: Date.now(), map }))
        .catch(() => { const cur = statsCache.get(key); if (cur) cur.at = Date.now(); })
        .finally(() => { const cur = statsCache.get(key); if (cur) cur.recomputing = false; });
    }
    return c.map;
  }
  const map = await store.probeStats(orgId, since()).catch(() => new Map());
  statsCache.set(key, { at: Date.now(), map });
  return map;
}

const engine = createProbeEngine({
  store,
  concurrency: PROBE_CONCURRENCY,
  log,
  onProbe: async (m, r) => {
    await store.insert('probe_results', {
      orgId: String(m.orgId), monitorId: String(m.id), at: r.at, ok: r.ok === true,
      latencyMs: r.latencyMs ?? 0, status: r.status ?? null, error: r.error ?? null,
      attempts: r.attempts ?? 1, meta: r.meta ?? {},
    }).catch((e) => log(`probe_result insert failed: ${String(e).slice(0, 100)}`));
    bustStats(m.orgId);
    hub.publishProbe(m.orgId, m.id, {
      monitorId: String(m.id), at: r.at, ok: r.ok === true, latencyMs: r.latencyMs ?? 0,
      status: r.status ?? null, error: r.error ?? null,
    });
    // BismiLLAH (24 Rojab 1448AH — CPU-starvation fix): a coslayer monitors
    // update re-encodes the whole table on the write path. Writing it on EVERY
    // probe of EVERY monitor (11 monitors × full deflate per cycle) burned the
    // 0.1-vCPU box and starved request handling. The monitor row now writes
    // only when something MATERIAL changed (ok flip, status change, ssl data,
    // error text) or on every 10th probe (latency freshness). The SSE push and
    // the incident engine still receive every result unchanged.
    const PROBE_REFRESH_EVERY = 10;
    const okNow = r.ok === true;
    const statusNow = r.status ?? null;
    const material = (m.lastOk !== okNow) || (m.lastStatus ?? null) !== statusNow
      || (r.meta?.daysLeft != null) || (!okNow && (r.error ?? '') !== (m.lastError ?? ''));
    const probeCount = (Number(m.probeCount) || 0) + 1;
    if (material || probeCount % PROBE_REFRESH_EVERY === 0) {
      const upd = await store.update('monitors', m.id, {
        lastOk: okNow, lastLatencyMs: r.latencyMs ?? 0, lastError: okNow ? null : (r.error ?? 'failed'),
        lastAt: r.at, lastStatus: statusNow, probeCount,
        ssl: r.meta?.daysLeft != null ? { daysLeft: r.meta.daysLeft, expiresAt: r.meta.expiresAt, issuer: r.meta.issuer, subject: r.meta.subject, checkedAt: r.at } : (m.ssl ?? null),
      }).catch(() => null);
      if (upd) engine.setMonitor(upd);
      await incidents.handleResult(upd ?? m, r).catch((e) => log(`incident engine: ${String(e).slice(0, 120)}`));
    } else {
      // incident state machine still needs the result even without a row write
      await incidents.handleResult(m, r).catch((e) => log(`incident engine: ${String(e).slice(0, 120)}`));
    }
  },
});

// ── HTTP helpers ──────────────────────────────────────────────────────────────
function json(res, code, body, headers = {}) {
  const s = JSON.stringify(body);
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(s);
}
function err(res, code, codeStr, message) {
  return json(res, code, { error: { code: codeStr, message: String(message ?? codeStr) } });
}
function html(res, code, body, headers = {}) {
  res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
  res.end(body);
}
/** Raw text response (CSV exports etc. — must NOT be JSON.stringify'd). */
function raw(res, code, body, headers = {}) {
  res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff', ...headers });
  res.end(body);
}
async function readBody(req, cap = 262144) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > cap) throw Object.assign(new Error('request body too large (256KB limit)'), { status: 413, code: 'BODY_TOO_LARGE' });
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error('request body must be valid JSON'), { status: 400, code: 'BAD_JSON' }); }
}
function getCookie(req, name) {
  const h = req.headers.cookie ?? '';
  for (const part of h.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}
function setSessionCookie(res, token, req) {
  const secure = process.env.UPTIME_COOKIE_SECURE === '1' || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('set-cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_DAYS * 86400}${secure ? '; Secure' : ''}`);
}
function clearSessionCookie(res) {
  res.setHeader('set-cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}
async function sessionFromReq(req) {
  const token = getCookie(req, SESSION_COOKIE);
  if (!token) return null;
  return auth.resolveSession(token);
}

// ── rate limiters (in-memory token buckets; honest 429s) ──────────────────────
const authAttempts = new Map();
function authRateLimit(key, limit, windowMs) {
  const now = Date.now();
  const rec = authAttempts.get(key);
  if (!rec || now > rec.resetAt) { authAttempts.set(key, { count: 1, resetAt: now + windowMs }); return true; }
  rec.count++;
  if (rec.count > limit) return false;
  return true;
}
const apiBuckets = new Map();
function takeApiToken(keyId) {
  const now = Date.now();
  let b = apiBuckets.get(String(keyId));
  if (!b) { b = { tokens: API_RATE_PER_MIN, at: now }; apiBuckets.set(String(keyId), b); }
  b.tokens = Math.min(API_RATE_PER_MIN, b.tokens + ((now - b.at) / 60000) * API_RATE_PER_MIN);
  b.at = now;
  if (b.tokens < 1) return Math.ceil((1 - b.tokens) / (API_RATE_PER_MIN / 60000));
  b.tokens -= 1;
  return 0;
}

// memory discipline: the rate-limit maps are pruned on a slow interval so the
// 128MB box never accumulates dead buckets from churned IPs / revoked keys.
const bucketSweeper = setInterval(() => {
  const now = Date.now();
  for (const [k, v] of authAttempts) if (now > v.resetAt) authAttempts.delete(k);
  if (authAttempts.size > 10000) authAttempts.clear(); // hard cap, honest reset
  for (const [k, b] of apiBuckets) if (now - b.at > 600000) apiBuckets.delete(k);
}, 300000);
bucketSweeper.unref?.();

function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name, role: u.role, totpEnabled: u.totp?.enabled === true, createdAt: u.createdAt ?? null, lastLoginAt: u.lastLoginAt ?? null };
}
function publicMonitor(m, user, ring, uptime24h) {
  const showToken = roleAtLeast(user?.role ?? 'viewer', 'admin');
  const base = {
    id: m.id, name: m.name, type: m.type, url: m.url ?? null, host: m.host ?? null, port: m.port ?? null,
    method: m.method ?? null, keyword: m.keyword ?? null, keywordInverted: m.keywordInverted ?? false,
    expectMin: m.expectMin ?? 200, expectMax: m.expectMax ?? 299, intervalSec: m.intervalSec ?? 60,
    timeoutSec: m.timeoutSec ?? 10, maxRetries: m.maxRetries ?? 0, redirectFollow: m.redirectFollow ?? true,
    sslMinDaysLeft: m.sslMinDaysLeft ?? null, domainMinDaysLeft: m.domainMinDaysLeft ?? null,
    jsonPath: m.jsonPath ?? null, jsonExpected: m.jsonExpected ?? null,
    dnsRecordType: m.dnsRecordType ?? null, dnsExpectedValues: m.dnsExpectedValues ?? [],
    graceSec: m.graceSec ?? null, tags: m.tags ?? [], groupName: m.groupName ?? '', slaTargetPct: m.slaTargetPct ?? null,
    paused: m.paused === true, enabled: m.enabled !== false, createdAt: m.createdAt ?? null, updatedAt: m.updatedAt ?? null,
    lastOk: m.lastOk ?? null, lastLatencyMs: m.lastLatencyMs ?? null, lastError: m.lastError ?? null, lastAt: m.lastAt ?? null,
    lastStatus: m.lastStatus ?? null, ssl: m.ssl ?? null, heartbeatLastAt: m.heartbeatLastAt ?? null,
    headers: m.headers && Object.keys(m.headers).length ? m.headers : undefined,
    body: m.body || undefined,
    recent: ring ?? [], uptime24h: uptime24h ?? null,
  };
  if (showToken && m.heartbeatToken) base.heartbeatToken = m.heartbeatToken;
  return base;
}
function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.floor(((p / 100) * (sorted.length - 1)) + 0.5));
  return sorted[idx];
}
function audit(orgId, user, action, entity, entityId, detail = {}) {
  return auth.auditInsert(orgId, user, action, entity, entityId, detail);
}

// ── org-scoped helpers ────────────────────────────────────────────────────────
async function orgMonitor(authCtx, id) {
  const m = await store.get('monitors', id);
  if (!m || String(m.orgId) !== String(authCtx.user.orgId)) return null;
  return m;
}

// ══════════════════════════════════════════════════════════════════════════════
// request handling
// ══════════════════════════════════════════════════════════════════════════════
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
  const p = url.pathname;
  const ip = (req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket.remoteAddress || '';
  try {
    // ── static assets ──
    const assetHeaders = { 'cache-control': 'public, max-age=86400, immutable' };
    if (p === '/assets/app.css') return res.writeHead(200, { 'content-type': 'text/css; charset=utf-8', ...assetHeaders }).end(APP_CSS);
    if (p === '/assets/app.js') return res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', ...assetHeaders }).end(APP_JS);
    if (p === '/assets/status.js') return res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', ...assetHeaders }).end(STATUS_JS);
    if (p === '/assets/kiosk.js') return res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', ...assetHeaders }).end(KIOSK_JS);
    if (p === '/assets/marketing.js') return res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', ...assetHeaders }).end(MKT_JS);
    if (p === '/assets/admin.js') return res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', ...assetHeaders }).end(ADMIN_JS);

    // ── public, no-auth endpoints ──
    if (p === '/healthz') {
      let storeOk = false; let storeErr = null;
      try { await Promise.race([store.list('orgs', { limit: 1 }), new Promise((_, rej) => setTimeout(() => rej(new Error('store timeout')), 8000))]); storeOk = true; }
      catch (e) { storeErr = String(e?.message ?? e).slice(0, 120); }
      const body = {
        status: storeOk ? 'ok' : 'degraded',
        version: VERSION,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        store: { provider: store.__provider ?? 'unknown', memory: store.__memory === true, reachable: storeOk, error: storeErr },
        engine: { scheduled: engine.scheduledCount(), concurrency: PROBE_CONCURRENCY },
        at: new Date().toISOString(),
      };
      return json(res, storeOk ? 200 : 503, body);
    }
    if (p === '/openapi.json') return json(res, 200, openApiDoc());
    if (p.startsWith('/badge/')) return await handleBadge(req, res, decodeURIComponent(p.slice('/badge/'.length).replace(/\.svg$/, '')), url);
    if (p.startsWith('/heartbeat/')) return await handleHeartbeat(req, res, decodeURIComponent(p.slice('/heartbeat/'.length)));
    if (p === '/echo' || p === '/echo/') return await handleEcho(req, res);
    if (p.startsWith('/status/')) return await handleStatusPage(req, res, url);

    // ── UP-1 public surfaces (marketing data, billing webhook/return) ──
    if (p === '/api/public/plans' && req.method === 'GET') {
      const { data } = await store.list('plans', { limit: 50 });
      const plans = (data ?? []).filter((x) => x.enabled !== false).sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
      return json(res, 200, { data: plans, provider: billingProvider(log).name, billingEnabled: Boolean(process.env.FLW_SECRET_KEY) });
    }
    if (p === '/api/public/demo' && req.method === 'GET') {
      // live demo widget data: the platform's own honest self-status
      let storeOk = true;
      try { await store.list('orgs', { limit: 1 }); } catch { storeOk = false; }
      const { data: openIncs } = await store.list('incidents', { filter: eq('status', 'open'), limit: 200 }).catch(() => ({ data: [] }));
      const services = [
        { name: 'Probe engine', status: engine.scheduledCount() > 0 ? 'up' : 'unknown', detail: `${engine.scheduledCount()} monitors scheduled` },
        { name: 'Storage plane', status: storeOk ? 'up' : 'down', detail: store.__provider ?? 'unknown' },
        { name: 'Incident pipeline', status: (openIncs ?? []).length > 0 ? 'degraded' : 'up', detail: `${(openIncs ?? []).length} open incidents platform-wide` },
      ];
      const overall = services.some((s) => s.status === 'down') ? 'outage' : services.some((s) => s.status === 'degraded') ? 'degraded' : 'operational';
      return json(res, 200, { overall, services, at: new Date().toISOString() });
    }
    if (p === '/billing/webhook' && req.method === 'POST') return await handleBillingWebhook(req, res);
    if (p === '/billing/return' && req.method === 'GET') return html(res, 200, ui.billingReturnHtml(APP_CSS, MKT_JS, ASSET_V));

    // ── platform admin surface (separate auth area: /admin + /platform-admin pages, /api/admin) ──
    if (p === '/platform-admin' || p === '/platform-admin/') return html(res, 200, ui.adminHtml(APP_CSS, ADMIN_JS, ADMIN_CONFIGURED, ASSET_V));
    if (p === '/admin' || p.startsWith('/admin/') || p.startsWith('/api/admin/')) return await handleAdminSurface(req, res, url, ip);

    // ── SSE realtime (session auth) ──
    if (p === '/api/rt' && req.method === 'GET') {
      const s = await sessionFromReq(req);
      if (!s) return err(res, 401, 'UNAUTHORIZED', 'sign in to subscribe to realtime events');
      sseInit(res);
      const client = { res, orgId: String(s.user.orgId), slug: null, monitorIds: null, hb: null };
      hub.add(client);
      sseSend(res, 'hello', { at: new Date().toISOString(), orgId: client.orgId, store: store.__provider });
      client.hb = setInterval(() => { try { res.write(':hb\n\n'); } catch { hub.remove(client); } }, 15000);
      req.on('close', () => hub.remove(client));
      return undefined;
    }

    // ── auth routes ──
    if (p.startsWith('/auth/')) return await handleAuthRoutes(req, res, url, ip);

    // ── public API v1 (Bearer API keys) ──
    if (p.startsWith('/api/v1/')) return await handleV1(req, res, url);

    // ── session-authenticated API ──
    if (p.startsWith('/api/')) {
      const s = await sessionFromReq(req);
      if (!s) return err(res, 401, 'UNAUTHORIZED', 'sign in required');
      return await handleApi(req, res, url, { user: s.user, org: s.org, session: s.session });
    }

    // ── HTML surfaces ──
    if (p === '/' || p === '/index.html') return html(res, 200, ui.marketingHtml(APP_CSS, MKT_JS, ASSET_V));
    if (p === '/app' || p === '/app/' || p === '/index.html') return html(res, 200, ui.appHtml(APP_CSS, APP_JS, ASSET_V));
    if (p === '/kiosk') return html(res, 200, ui.kioskHtml(APP_CSS, KIOSK_JS, ASSET_V));
    if (p === '/docs/badges') return html(res, 200, ui.docsPageHtml(APP_CSS, BADGES_MD, 'Status badge reference', ASSET_V));
    return html(res, 404, ui.notFoundHtml(APP_CSS, ASSET_V));
  } catch (e) {
    const status = e?.status ?? 500;
    const code = e?.code ?? 'SERVER';
    if (!res.headersSent) return err(res, status, code, String(e?.message ?? e).slice(0, 300));
    try { res.end(); } catch { /* socket gone */ }
    return undefined;
  }
});

// ── auth routes ───────────────────────────────────────────────────────────────
async function handleAuthRoutes(req, res, url, ip) {
  const b = ['POST'].includes(req.method) ? await readBody(req) : {};
  const path = url.pathname;

  if (path === '/auth/signup' && req.method === 'POST') {
    if (!authRateLimit(`signup:${ip}`, 5, 3600000)) return err(res, 429, 'RATE_LIMITED', 'too many signups from this address; try later');
    const flags = (await platformSettings()).flags ?? {};
    if (flags.signupEnabled === false) return err(res, 403, 'SIGNUP_DISABLED', 'new signups are temporarily closed by the platform operator');
    const { orgName, name, email, password } = b;
    if (!String(orgName ?? '').trim()) return err(res, 400, 'VALIDATION', 'orgName is required');
    // G2: every new org starts pending — the platform admin approves it before
    // the org can use the platform (sessions are issued so the pending state
    // can be watched honestly from the UI).
    const { org, user } = await auth.createOrgWithOwner({ orgName, name, email, password, approval: 'pending' });
    const { token } = await auth.createSession(user, { ua: req.headers['user-agent'] ?? '', ip });
    setSessionCookie(res, token, req);
    audit(null, { id: null, email: 'platform-watcher' }, 'platform.org_signup', 'org', org.id, { orgName: org.name, email }).catch(() => {});
    // Track 2-b: every open admin console learns about the signup live.
    hub.publishAdmin('org', { event: 'org.signup', orgId: String(org.id), name: org.name, ownerEmail: user.email, at: new Date().toISOString() });
    return json(res, 201, { user: publicUser(user), org: { id: org.id, name: org.name, approval: org.approval ?? 'pending' } });
  }

  if (path === '/auth/login' && req.method === 'POST') {
    if (!authRateLimit(`login:${ip}:${String(b.email ?? '').toLowerCase()}`, 10, 300000)) return err(res, 429, 'RATE_LIMITED', 'too many attempts; wait five minutes');
    const user = await auth.findUserByEmail(b.email);
    if (!user || !(await verifyPassword(b.password, user.passwordHash))) {
      await audit(user?.orgId ?? null, user ?? null, 'auth.login_failed', 'user', user?.id ?? '', { email: String(b.email ?? '').slice(0, 120), ip }).catch(() => {});
      return err(res, 401, 'BAD_CREDENTIALS', 'email or password is incorrect');
    }
    if (user.totp?.enabled === true) {
      const secret = revealSecret(user.totp.secret);
      if (!verifyTotp(secret, b.otp)) {
        if (!b.otp) return json(res, 401, { error: { code: 'OTP_REQUIRED', message: 'two-factor code required' } });
        return err(res, 401, 'BAD_OTP', 'invalid two-factor code');
      }
    }
    if (user.status === 'suspended') return err(res, 403, 'USER_SUSPENDED', 'this account is suspended by the platform operator');
    const orgCheck = await store.get('orgs', user.orgId).catch(() => null);
    if (orgCheck?.approval === 'suspended') return err(res, 403, 'ORG_SUSPENDED', 'this organization is suspended by the platform operator');
    if (orgCheck?.approval === 'rejected') return err(res, 403, 'ORG_REJECTED', `this organization was not approved — contact the platform operator${orgCheck.rejectionReason ? ` (reason: ${orgCheck.rejectionReason})` : ''}`);
    const { token } = await auth.createSession(user, { ua: req.headers['user-agent'] ?? '', ip });
    store.update('users', user.id, { lastLoginAt: new Date().toISOString() }).catch(() => {});
    setSessionCookie(res, token, req);
    audit(user.orgId, user, 'auth.login', 'user', user.id, { ip: ip.slice(0, 60) }).catch(() => {});
    const org = await store.get('orgs', user.orgId);
    return json(res, 200, { user: publicUser(user), org: org ? { id: org.id, name: org.name, approval: org.approval ?? 'active' } : null });
  }

  if (path === '/auth/logout' && req.method === 'POST') {
    const s = await sessionFromReq(req);
    if (s) {
      await store.update('sessions', s.session.id, { revoked: true, revokedAt: new Date().toISOString() }).catch(() => {});
      await audit(s.user.orgId, s.user, 'auth.logout', 'user', s.user.id, {});
    }
    clearSessionCookie(res);
    return json(res, 200, { ok: true });
  }

  // everything below requires a session
  const s = await sessionFromReq(req);
  if (!s) return err(res, 401, 'UNAUTHORIZED', 'sign in required');
  const { user } = s;

  if (path === '/auth/me' && req.method === 'GET') {
    const engineStats = { scheduled: engine.scheduledCount(), concurrency: PROBE_CONCURRENCY };
    const orgDoc = s.org ?? (await store.get('orgs', user.orgId).catch(() => null));
    const settings = await platformSettings();
    let billing = null;
    try {
      const { data: subs } = await store.list('subscriptions', { filter: eq('orgId', String(user.orgId)), limit: 5 });
      const active = (subs ?? []).find((x) => x.status === 'active') ?? (subs ?? []).find((x) => x.status === 'past_due') ?? null;
      if (active) {
        const plan = await store.get('plans', active.planId).catch(() => null);
        billing = { subscriptionId: active.id, status: active.status, planId: active.planId, planName: plan?.name ?? active.planName ?? null, periodEnd: active.periodEnd ?? null, autoRenew: active.autoRenew !== false };
      }
    } catch { /* billing summary is best-effort */ }
    return json(res, 200, {
      user: publicUser(user),
      org: orgDoc ? { id: orgDoc.id, name: orgDoc.name, approval: orgDoc.approval ?? 'active', approvedAt: orgDoc.approvedAt ?? null, rejectionReason: orgDoc.rejectionReason ?? null, onboarded: orgDoc.onboarded === true, plan: orgDoc.plan ?? null } : null,
      billing,
      broadcast: settings.broadcast ?? null,
      flags: { signupEnabled: settings.flags?.signupEnabled !== false },
      store: { provider: store.__provider ?? 'unknown', memory: store.__memory === true },
      server: { version: VERSION, uptimeSec: Math.round((Date.now() - startedAt) / 1000), engine: engineStats },
    });
  }

  if (path === '/auth/password' && req.method === 'POST') {
    if (!(await verifyPassword(b.current, user.passwordHash))) return err(res, 401, 'BAD_CREDENTIALS', 'current password is incorrect');
    if (String(b.next ?? '').length < 8) return err(res, 400, 'WEAK_PASSWORD', 'new password must be at least 8 characters');
    await store.update('users', user.id, { passwordHash: await hashPassword(b.next), updatedAt: new Date().toISOString() });
    auth.userCacheInvalidate();
    await audit(user.orgId, user, 'auth.password_changed', 'user', user.id, {});
    return json(res, 200, { ok: true });
  }

  if (path === '/auth/2fa/setup' && req.method === 'POST') {
    if (user.totp?.enabled === true) return err(res, 400, 'ALREADY_ENABLED', 'two-factor is already enabled');
    const secret = generateTotpSecret();
    const uri = otpauthUri({ label: user.email, issuer: 'Uptime', secret });
    let qr = null;
    try { qr = qrSvg(uri); } catch { qr = null; }
    await store.update('users', user.id, { totp: { ...user.totp, enabled: false, pendingSecret: protectSecret(secret, log) } });
    return json(res, 200, { secret, otpauthUri: uri, qrSvg: qr });
  }

  if (path === '/auth/2fa/enable' && req.method === 'POST') {
    const pending = revealSecret(user.totp?.pendingSecret);
    if (!pending) return err(res, 400, 'NO_SETUP', 'start the 2FA setup first');
    if (!verifyTotp(pending, b.code)) return err(res, 401, 'BAD_OTP', 'invalid code — check the authenticator and try again');
    await store.update('users', user.id, {
      totp: { enabled: true, secret: protectSecret(pending, log), pendingSecret: null, enabledAt: new Date().toISOString() },
    });
    auth.userCacheInvalidate();
    await audit(user.orgId, user, 'auth.2fa_enabled', 'user', user.id, {});
    return json(res, 200, { ok: true });
  }

  if (path === '/auth/2fa/disable' && req.method === 'POST') {
    if (user.totp?.enabled !== true) return err(res, 400, 'NOT_ENABLED', 'two-factor is not enabled');
    const secret = revealSecret(user.totp.secret);
    if (!verifyTotp(secret, b.code)) return err(res, 401, 'BAD_OTP', 'invalid two-factor code');
    await store.update('users', user.id, { totp: { enabled: false, secret: null, pendingSecret: null } });
    auth.userCacheInvalidate();
    await audit(user.orgId, user, 'auth.2fa_disabled', 'user', user.id, {});
    return json(res, 200, { ok: true });
  }

  if (path === '/auth/sessions' && req.method === 'GET') {
    const { data } = await store.list('sessions', { filter: and(eq('userId', String(user.id)), eq('revoked', false)), sort: 'createdAt:desc', limit: 50 });
    return json(res, 200, {
      data: (data ?? []).map((x) => ({
        id: x.id, createdAt: x.createdAt, lastSeenAt: x.lastSeenAt ?? null, expiresAt: x.expiresAt,
        ua: x.ua ?? '', ip: x.ip ?? '', current: x.id === String(s.session.id),
      })),
    });
  }

  if (path.startsWith('/auth/sessions/') && req.method === 'DELETE') {
    const id = decodeURIComponent(path.split('/')[3]);
    const ok = await auth.revokeSession(id, user);
    if (!ok) return err(res, 404, 'NOT_FOUND', 'session not found');
    await audit(user.orgId, user, 'auth.session_revoked', 'session', id, {});
    return json(res, 200, { ok: true });
  }

  return err(res, 404, 'NOT_FOUND', 'route not found');
}

// ── session-authenticated API ─────────────────────────────────────────────────
async function handleApi(req, res, url, ctx) {
  const { user, org } = ctx;
  const orgId = String(user.orgId);
  const p = url.pathname;
  const method = req.method;
  const admin = roleAtLeast(user.role, 'admin');

  // G2 approval gate: pending/suspended/rejected orgs cannot use the platform.
  // Legacy orgs (created before approval existed) are treated as active.
  const orgDoc = org ?? (await store.get('orgs', orgId).catch(() => null));
  if ((orgDoc?.approval ?? 'active') !== 'active') {
    return err(res, 403, 'ORG_NOT_ACTIVE', `organization is ${orgDoc?.approval ?? 'unknown'} — awaiting platform admin approval`);
  }
  if (user.status === 'suspended') return err(res, 403, 'USER_SUSPENDED', 'this account is suspended by the platform operator');

  // ── monitors ──
  if (p === '/api/monitors' && method === 'GET') {
    const group = url.searchParams.get('group');
    const tag = url.searchParams.get('tag');
    const { data } = await store.list('monitors', { filter: eq('orgId', orgId), sort: 'createdAt:desc', limit: 500 });
    const stats = await stats24h(orgId);
    let list = data ?? [];
    if (group) list = list.filter((m) => (m.groupName ?? '') === group);
    if (tag) list = list.filter((m) => (m.tags ?? []).includes(tag));
    return json(res, 200, {
      data: list.map((m) => publicMonitor(m, user, engine.getRing(m.id).slice(-30), (() => { const s = stats.get(String(m.id)); return s && s.total ? Math.round((s.ok / s.total) * 1000) / 10 : null; })())),
    });
  }

  if (p === '/api/monitors' && method === 'POST') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to create monitors');
    const quota = await checkMonitorQuota(store, orgDoc).catch(() => ({ ok: true }));
    if (!quota.ok) return err(res, 402, quota.code ?? 'PLAN_LIMIT', quota.error ?? 'plan monitor limit reached — upgrade your subscription');
    const v = validateMonitor(await readBody(req), { partial: false });
    if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
    const now = new Date().toISOString();
    const saved = await store.insert('monitors', { ...v.value, orgId, createdAt: now, updatedAt: now, lastOk: null, lastLatencyMs: null, lastError: null, lastAt: null, lastStatus: null, ssl: null, heartbeatLastAt: null });
    engine.setMonitor(saved);
    await audit(orgId, user, 'monitor.created', 'monitor', saved.id, { name: saved.name, type: saved.type });
    return json(res, 201, publicMonitor(saved, user, engine.getRing(saved.id), null));
  }

  let mMatch = /^\/api\/monitors\/([^/]+)(\/sla|\/probes)?$/.exec(p);
  if (mMatch) {
    const id = decodeURIComponent(mMatch[1]);
    const sub = mMatch[2] ?? '';
    const m = await orgMonitor(ctx, id);
    if (!m) return err(res, 404, 'NOT_FOUND', 'monitor not found');

    if (!sub && method === 'GET') {
      const [{ data: probes }, { data: incs }, sla] = await Promise.all([
        store.list('probe_results', { filter: and(eq('monitorId', String(m.id)), gte('at', new Date(Date.now() - 86400000).toISOString())), limit: 100 }),
        store.list('incidents', { filter: eq('monitorId', String(m.id)), sort: 'openedAt:desc', limit: 10 }),
        slaFor(m, 30),
      ]);
      return json(res, 200, {
        monitor: publicMonitor(m, user, engine.getRing(m.id), null),
        probes: (probes ?? []).map((x) => ({ at: x.at, ok: x.ok, latencyMs: x.latencyMs, status: x.status ?? null, error: x.error ?? null, attempts: x.attempts ?? 1, kind: x.meta?.kind ?? null })),
        incidents: incs ?? [],
        sla,
      });
    }
    if (!sub && (method === 'PATCH' || method === 'PUT')) {
      if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to edit monitors');
      const v = validateMonitor(await readBody(req), { partial: true });
      if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
      const updated = await store.update('monitors', m.id, { ...v.value, updatedAt: new Date().toISOString() });
      engine.setMonitor(updated);
      await audit(orgId, user, 'monitor.updated', 'monitor', m.id, { fields: Object.keys(v.value) });
      return json(res, 200, publicMonitor(updated, user, engine.getRing(m.id), null));
    }
    if (!sub && method === 'DELETE') {
      if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to delete monitors');
      await incidents.resolveForDeletedMonitor(m.id, m.name, orgId);
      engine.remove(m.id);
      await store.delete('monitors', m.id);
      await audit(orgId, user, 'monitor.deleted', 'monitor', m.id, { name: m.name });
      return json(res, 200, { ok: true });
    }
    if (sub === '/sla' && method === 'GET') {
      const days = [30, 60, 90].includes(Number(url.searchParams.get('days'))) ? Number(url.searchParams.get('days')) : 30;
      return json(res, 200, await slaFor(m, days));
    }
    if (sub === '/probes' && method === 'GET') {
      const limit = Math.min(Number(url.searchParams.get('limit') ?? 100) || 100, 500);
      const { data } = await store.list('probe_results', { filter: eq('monitorId', String(m.id)), limit });
      return json(res, 200, { data: (data ?? []).map((x) => ({ at: x.at, ok: x.ok, latencyMs: x.latencyMs, status: x.status ?? null, error: x.error ?? null, attempts: x.attempts ?? 1, kind: x.meta?.kind ?? null })) });
    }
  }

  // ── incidents ──
  if (p === '/api/incidents' && method === 'GET') {
    const limit = Math.min(Number(url.searchParams.get('limit') ?? 50) || 50, 500);
    const status = url.searchParams.get('status');
    const monitorId = url.searchParams.get('monitorId');
    const conds = [eq('orgId', orgId)];
    if (status) conds.push(eq('status', status));
    if (monitorId) conds.push(eq('monitorId', String(monitorId)));
    const { data } = await store.list('incidents', { filter: conds.length === 1 ? conds[0] : and(...conds), sort: 'openedAt:desc', limit });
    return json(res, 200, { data: data ?? [] });
  }
  const ackMatch = /^\/api\/incidents\/([^/]+)\/ack$/.exec(p);
  if (ackMatch && method === 'POST') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to acknowledge incidents');
    const updated = await incidents.ack(decodeURIComponent(ackMatch[1]), user);
    await audit(orgId, user, 'incident.acknowledged', 'incident', updated.id, {});
    return json(res, 200, updated);
  }

  // ── channels ──
  if (p === '/api/channels' && method === 'GET') {
    const { data } = await store.list('alert_channels', { filter: eq('orgId', orgId), sort: 'createdAt:desc', limit: 100 });
    return json(res, 200, { data: (data ?? []).map((c) => ({ ...c, secret: undefined, botToken: undefined })) });
  }
  if (p === '/api/channels' && method === 'POST') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage channels');
    const v = validateChannel(await readBody(req), { partial: false });
    if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
    const now = new Date().toISOString();
    const saved = await store.insert('alert_channels', { ...v.value, orgId, createdAt: now, updatedAt: now, lastTestAt: null, lastTestOk: null });
    await audit(orgId, user, 'channel.created', 'channel', saved.id, { name: saved.name, type: saved.type });
    return json(res, 201, { ...saved, secret: undefined, botToken: undefined });
  }
  const chMatch = /^\/api\/channels\/([^/]+)(\/test)?$/.exec(p);
  if (chMatch) {
    const id = decodeURIComponent(chMatch[1]);
    const ch = (await store.get('alert_channels', id));
    if (!ch || String(ch.orgId) !== orgId) return err(res, 404, 'NOT_FOUND', 'channel not found');
    if (chMatch[2] === '/test' && method === 'POST') {
      const rec = await alerts.testChannel(ch);
      await audit(orgId, user, 'channel.tested', 'channel', ch.id, { ok: rec.ok, error: rec.error });
      return json(res, 200, { ok: rec.ok, error: rec.error ?? null, status: rec.status ?? null });
    }
    if (!chMatch[2] && (method === 'PATCH' || method === 'PUT')) {
      if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage channels');
      const v = validateChannel(await readBody(req), { partial: true });
      if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
      const updated = await store.update('alert_channels', ch.id, { ...v.value, updatedAt: new Date().toISOString() });
      await audit(orgId, user, 'channel.updated', 'channel', ch.id, { fields: Object.keys(v.value) });
      return json(res, 200, { ...updated, secret: undefined, botToken: undefined });
    }
    if (!chMatch[2] && method === 'DELETE') {
      if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage channels');
      await store.delete('alert_channels', ch.id);
      await audit(orgId, user, 'channel.deleted', 'channel', ch.id, { name: ch.name });
      return json(res, 200, { ok: true });
    }
  }

  // ── delivery log ──
  if (p === '/api/deliveries' && method === 'GET') {
    const limit = Math.min(Number(url.searchParams.get('limit') ?? 50) || 50, 200);
    const channelId = url.searchParams.get('channelId');
    const conds = [eq('orgId', orgId)];
    if (channelId) conds.push(eq('channelId', String(channelId)));
    const { data } = await store.list('alert_deliveries', { filter: conds.length === 1 ? conds[0] : and(...conds), limit });
    return json(res, 200, { data: data ?? [] });
  }

  // ── status pages ──
  if (p === '/api/status-pages' && method === 'GET') {
    const { data } = await store.list('status_pages', { filter: eq('orgId', orgId), sort: 'createdAt:desc', limit: 100 });
    return json(res, 200, { data: data ?? [] });
  }
  if (p === '/api/status-pages' && method === 'POST') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage status pages');
    const v = validateStatusPage(await readBody(req), { partial: false });
    if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
    const taken = await store.list('status_pages', { filter: eq('slug', v.value.slug), limit: 1 });
    if (taken.data?.length) return err(res, 409, 'SLUG_TAKEN', 'that slug is already in use');
    const { data: mons } = await store.list('monitors', { filter: eq('orgId', orgId), limit: 500 });
    const owned = new Set((mons ?? []).map((x) => String(x.id)));
    const ids = (v.value.monitorIds ?? []).filter((x) => owned.has(String(x)));
    const now = new Date().toISOString();
    const saved = await store.insert('status_pages', { ...v.value, monitorIds: ids, orgId, createdAt: now, updatedAt: now });
    await audit(orgId, user, 'status_page.created', 'status_page', saved.id, { slug: saved.slug });
    return json(res, 201, saved);
  }
  const spMatch = /^\/api\/status-pages\/([^/]+)$/.exec(p);
  if (spMatch) {
    const id = decodeURIComponent(spMatch[1]);
    const page = await store.get('status_pages', id);
    if (!page || String(page.orgId) !== orgId) return err(res, 404, 'NOT_FOUND', 'status page not found');
    if (method === 'PATCH' || method === 'PUT') {
      if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage status pages');
      const v = validateStatusPage(await readBody(req), { partial: true });
      if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
      if (v.value.slug && v.value.slug !== page.slug) {
        const taken = await store.list('status_pages', { filter: eq('slug', v.value.slug), limit: 1 });
        if (taken.data?.length && String(taken.data[0].id) !== String(page.id)) return err(res, 409, 'SLUG_TAKEN', 'that slug is already in use');
      }
      if (v.value.monitorIds) {
        const { data: mons } = await store.list('monitors', { filter: eq('orgId', orgId), limit: 500 });
        const owned = new Set((mons ?? []).map((x) => String(x.id)));
        v.value.monitorIds = v.value.monitorIds.filter((x) => owned.has(String(x)));
      }
      const updated = await store.update('status_pages', page.id, { ...v.value, updatedAt: new Date().toISOString() });
      await audit(orgId, user, 'status_page.updated', 'status_page', page.id, { fields: Object.keys(v.value) });
      return json(res, 200, updated);
    }
    if (method === 'DELETE') {
      if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage status pages');
      await store.delete('status_pages', page.id);
      await audit(orgId, user, 'status_page.deleted', 'status_page', page.id, { slug: page.slug });
      return json(res, 200, { ok: true });
    }
  }

  // ── maintenance windows ──
  if (p === '/api/maintenance' && method === 'GET') {
    const { data } = await store.list('maintenance_windows', { filter: eq('orgId', orgId), limit: 200 });
    return json(res, 200, { data: data ?? [] });
  }
  if (p === '/api/maintenance' && method === 'POST') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage maintenance windows');
    const v = validateMaintenance(await readBody(req), { partial: false });
    if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
    const now = new Date().toISOString();
    const saved = await store.insert('maintenance_windows', { ...v.value, orgId, createdAt: now, updatedAt: now });
    await audit(orgId, user, 'maintenance.created', 'maintenance_window', saved.id, { name: saved.name });
    return json(res, 201, saved);
  }
  const mwMatch = /^\/api\/maintenance\/([^/]+)$/.exec(p);
  if (mwMatch) {
    const id = decodeURIComponent(mwMatch[1]);
    const w = await store.get('maintenance_windows', id);
    if (!w || String(w.orgId) !== orgId) return err(res, 404, 'NOT_FOUND', 'maintenance window not found');
    if (method === 'PATCH' || method === 'PUT') {
      if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage maintenance windows');
      const v = validateMaintenance(await readBody(req), { partial: true });
      if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
      const updated = await store.update('maintenance_windows', w.id, { ...v.value, updatedAt: new Date().toISOString() });
      await audit(orgId, user, 'maintenance.updated', 'maintenance_window', w.id, {});
      return json(res, 200, updated);
    }
    if (method === 'DELETE') {
      if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage maintenance windows');
      await store.delete('maintenance_windows', w.id);
      await audit(orgId, user, 'maintenance.deleted', 'maintenance_window', w.id, {});
      return json(res, 200, { ok: true });
    }
  }

  // ── audit log (admin) ──
  if (p === '/api/audit' && method === 'GET') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to view the audit log');
    const limit = Math.min(Number(url.searchParams.get('limit') ?? 100) || 100, 500);
    const { data } = await store.list('audit_log', { filter: eq('orgId', orgId), limit });
    return json(res, 200, { data: data ?? [] });
  }

  // ── API keys ──
  if (p === '/api/keys' && method === 'GET') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage API keys');
    const { data } = await store.list('api_keys', { filter: eq('orgId', orgId), sort: 'createdAt:desc', limit: 100 });
    return json(res, 200, { data: (data ?? []).map(({ keyHash, ...rest }) => rest) });
  }
  if (p === '/api/keys' && method === 'POST') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage API keys');
    const v = validateApiKey(await readBody(req));
    if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
    const key = `sk_${Buffer.from(crypto.randomUUID().replace(/-/g, '')).toString('base64url')}`;
    const now = new Date().toISOString();
    const saved = await store.insert('api_keys', {
      orgId, label: v.value.label, scopes: v.value.scopes, keyHash: sha256hex(key),
      prefix: key.slice(0, 11), revoked: false, createdAt: now, updatedAt: now, lastUsedAt: null,
    });
    await audit(orgId, user, 'api_key.created', 'api_key', saved.id, { label: saved.label, scopes: saved.scopes });
    return json(res, 201, { ...saved, key, keyHash: undefined });
  }
  const keyMatch = /^\/api\/keys\/([^/]+)$/.exec(p);
  if (keyMatch && method === 'DELETE') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage API keys');
    const id = decodeURIComponent(keyMatch[1]);
    const k = await store.get('api_keys', id);
    if (!k || String(k.orgId) !== orgId) return err(res, 404, 'NOT_FOUND', 'API key not found');
    await store.update('api_keys', id, { revoked: true, revokedAt: new Date().toISOString() });
    await audit(orgId, user, 'api_key.revoked', 'api_key', id, { label: k.label });
    return json(res, 200, { ok: true });
  }

  // ── org self-service (onboarding + profile) ──
  if (p === '/api/org' && (method === 'PATCH' || method === 'PUT')) {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to update the organization');
    const v = await readBody(req);
    const patch = { updatedAt: new Date().toISOString() };
    if (typeof v.name === 'string' && v.name.trim()) patch.name = String(v.name).trim().slice(0, 120);
    if (v.onboarded === true) patch.onboarded = true;
    const updated = await store.update('orgs', orgId, patch);
    await audit(orgId, user, 'org.updated', 'org', orgId, { fields: Object.keys(patch) });
    return json(res, 200, { ok: true, org: { id: orgId, name: updated?.name, onboarded: updated?.onboarded === true } });
  }

  // ── team management (G7) ──
  if (p === '/api/team' && method === 'GET') {
    const { data } = await store.list('users', { filter: eq('orgId', orgId), limit: 200 });
    return json(res, 200, { data: (data ?? []).map(publicUser) });
  }
  if (p === '/api/team' && method === 'POST') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to invite teammates');
    const v = validateTeamInvite(await readBody(req));
    if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
    const created = await auth.createUser({ orgId, email: v.value.email, password: v.value.password, name: v.value.name, role: v.value.role });
    await audit(orgId, user, 'team.member_added', 'user', created.id, { email: v.value.email, role: v.value.role });
    return json(res, 201, publicUser(created));
  }
  const teamMatch = /^\/api\/team\/([^/]+)$/.exec(p);
  if (teamMatch) {
    const id = decodeURIComponent(teamMatch[1]);
    const target = await store.get('users', id);
    if (!target || String(target.orgId) !== orgId) return err(res, 404, 'NOT_FOUND', 'team member not found');
    if (method === 'PATCH') {
      if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to change roles');
      const v = await readBody(req);
      const role = String(v.role ?? '').toLowerCase();
      if (!['viewer', 'admin'].includes(role)) return err(res, 400, 'VALIDATION', 'role must be viewer or admin');
      if (String(target.id) === String(user.id)) return err(res, 400, 'VALIDATION', 'cannot change your own role');
      if (target.role === 'owner') return err(res, 400, 'VALIDATION', 'the owner role cannot be changed here');
      const updated = await store.update('users', id, { role, updatedAt: new Date().toISOString() });
      auth.userCacheInvalidate();
      await audit(orgId, user, 'team.role_changed', 'user', id, { role });
      return json(res, 200, publicUser(updated));
    }
    if (method === 'DELETE') {
      if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to remove teammates');
      if (String(target.id) === String(user.id)) return err(res, 400, 'VALIDATION', 'cannot remove yourself');
      if (target.role === 'owner') return err(res, 400, 'VALIDATION', 'the owner cannot be removed');
      const { data: sess } = await store.list('sessions', { filter: and(eq('userId', String(id)), eq('revoked', false)), limit: 100 });
      for (const s of sess ?? []) await store.update('sessions', s.id, { revoked: true, revokedAt: new Date().toISOString() }).catch(() => {});
      await store.delete('users', id);
      await audit(orgId, user, 'team.member_removed', 'user', id, { email: target.email });
      return json(res, 200, { ok: true });
    }
  }

  // ── incident updates + post-mortems (G4) ──
  const incUpdMatch = /^\/api\/incidents\/([^/]+)\/updates$/.exec(p);
  if (incUpdMatch && method === 'POST') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to post incident updates');
    const v = validateIncidentUpdate(await readBody(req));
    if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
    const updated = await incidents.addUpdate(decodeURIComponent(incUpdMatch[1]), v.value, user);
    await audit(orgId, user, 'incident.update_posted', 'incident', updated.id, { status: v.value.status });
    return json(res, 200, updated);
  }
  const pmMatch = /^\/api\/incidents\/([^/]+)\/postmortem$/.exec(p);
  if (pmMatch && (method === 'PATCH' || method === 'PUT')) {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to write post-mortems');
    const incId = decodeURIComponent(pmMatch[1]);
    const inc = await store.get('incidents', incId);
    if (!inc || String(inc.orgId) !== orgId) return err(res, 404, 'NOT_FOUND', 'incident not found');
    const v = validatePostMortem(await readBody(req));
    if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
    const pm = { ...v.value, author: user.email, at: new Date().toISOString() };
    const updated = await store.update('incidents', incId, { postMortem: pm });
    await audit(orgId, user, 'incident.postmortem_saved', 'incident', incId, { summary: v.value.summary });
    return json(res, 200, updated);
  }

  // ── billing: subscription, checkout, invoices (G3) ──
  if (p === '/api/billing' && method === 'GET') {
    const { data: subs } = await store.list('subscriptions', { filter: eq('orgId', orgId), limit: 10 });
    const current = (subs ?? []).find((x) => x.status === 'active') ?? (subs ?? []).find((x) => x.status === 'past_due') ?? (subs ?? []).sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))[0] ?? null;
    const plan = current ? await store.get('plans', current.planId).catch(() => null) : null;
    const { data: invs } = await store.list('invoices', { filter: eq('orgId', orgId), sort: 'number:desc', limit: 50 });
    const { data: allPlans } = await store.list('plans', { limit: 50 });
    return json(res, 200, {
      subscription: current ? { ...current, customerEmail: current.customerEmail ?? user.email } : null,
      plan: plan ?? null,
      pendingPlan: current?.pendingPlanId ? (await store.get('plans', current.pendingPlanId).catch(() => null)) ?? { id: current.pendingPlanId, name: current.pendingPlanName ?? null } : null,
      pendingEffective: current?.pendingPlanId ? (current.periodEnd ?? null) : null,
      plans: (allPlans ?? []).filter((x) => x.enabled !== false).sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99)),
      invoices: (invs ?? []).map(({ customer, ...rest }) => rest),
      provider: billingProvider(log).name,
      billingConfigured: Boolean(process.env.FLW_SECRET_KEY),
    });
  }
  if (p === '/api/billing/checkout' && method === 'POST') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage billing');
    const v = await readBody(req);
    const plan = await store.get('plans', String(v.planId ?? ''));
    if (!plan || plan.enabled === false) return err(res, 404, 'NOT_FOUND', 'plan not found');
    const { data: subs } = await store.list('subscriptions', { filter: eq('orgId', orgId), limit: 10 });
    const current = (subs ?? []).find((x) => x.status === 'active');
    if (current && String(current.planId) === String(plan.id) && current.periodEnd && Date.parse(current.periodEnd) > Date.now() + 86400000) {
      return err(res, 400, 'ALREADY_SUBSCRIBED', `already on ${plan.name} until ${current.periodEnd}`);
    }
    const now = new Date().toISOString();
    const win = current?.periodEnd && Date.parse(current.periodEnd) > Date.now() ? periodWindow(current.periodEnd) : periodWindow(null);
    if (Number(plan.priceMonthly) === 0) {
      // Free tier: activate immediately, honest zero-cost invoice record.
      const inv = await store.insert('invoices', {
        orgId, number: await nextInvoiceNumber(store), planId: plan.id, planName: plan.name,
        amount: 0, currency: plan.currency ?? 'USD', status: 'paid', provider: 'none',
        txRef: `free-${Date.now()}`, createdAt: now, paidAt: now, ...win, customerEmail: user.email,
      });
      const sub = current
        ? await store.update('subscriptions', current.id, { planId: plan.id, planName: plan.name, status: 'active', amount: 0, currency: plan.currency ?? 'USD', ...win, autoRenew: false, updatedAt: now })
        : await store.insert('subscriptions', { orgId, planId: plan.id, planName: plan.name, status: 'active', amount: 0, currency: plan.currency ?? 'USD', ...win, autoRenew: false, customerEmail: user.email, createdAt: now, updatedAt: now });
      await store.update('orgs', orgId, { plan: plan.id, updatedAt: now }).catch(() => {});
      await audit(orgId, user, 'billing.activated_free', 'subscription', sub.id, { plan: plan.name, invoice: inv.number });
      return json(res, 200, { ok: true, activated: true, subscription: sub, invoice: inv });
    }
    const invoice = await store.insert('invoices', {
      orgId, number: await nextInvoiceNumber(store), planId: plan.id, planName: plan.name,
      amount: plan.priceMonthly, currency: plan.currency ?? 'USD', status: 'due', provider: billingProvider(log).name,
      txRef: `inv_${plan.id}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`, createdAt: now,
      periodStart: win.periodStart, periodEnd: win.periodEnd, customerEmail: user.email,
    });
    const provider = billingProvider(log);
    const origin = process.env.UPTIME_PUBLIC_BASE_URL?.replace(/\/$/, '') || `${req.headers['x-forwarded-proto'] === 'http' ? 'http' : 'https'}://${req.headers.host ?? ''}`;
    const pay = await provider.createPayment({
      txRef: invoice.txRef, amount: invoice.amount, currency: invoice.currency,
      redirectUrl: `${origin}/billing/return`, customer: { email: invoice.customerEmail, name: orgDoc?.name ?? orgId },
      title: `Uptime Monitor — ${plan.name}`, description: `Monthly subscription (${plan.name})`,
    });
    if (!pay.ok) {
      await store.update('invoices', invoice.id, { status: 'failed', error: pay.error, updatedAt: now });
      await audit(orgId, user, 'billing.checkout_failed', 'invoice', invoice.id, { error: pay.error });
      return err(res, 502, 'GATEWAY_ERROR', pay.error ?? 'payment gateway did not return a checkout link');
    }
    await store.update('invoices', invoice.id, { link: pay.link, updatedAt: now });
    await audit(orgId, user, 'billing.checkout_started', 'invoice', invoice.id, { plan: plan.name, number: invoice.number });
    return json(res, 200, { ok: true, link: pay.link, invoice: { id: invoice.id, number: invoice.number, amount: invoice.amount, currency: invoice.currency } });
  }
  if (p === '/api/billing/cancel' && method === 'POST') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage billing');
    const { data: subs } = await store.list('subscriptions', { filter: eq('orgId', orgId), limit: 10 });
    const current = (subs ?? []).find((x) => x.status === 'active');
    if (!current) return err(res, 400, 'NO_SUBSCRIPTION', 'no active subscription to cancel');
    const updated = await store.update('subscriptions', current.id, { autoRenew: false, pendingPlanId: null, cancelledAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    await audit(orgId, user, 'billing.cancelled', 'subscription', current.id, { note: 'auto-renew disabled; service continues until period end' });
    return json(res, 200, { ok: true, subscription: updated });
  }
  // Downgrade-at-period-end (track 2-b): schedules a cheaper plan to take
  // effect when the current period ends — the renewal sweep raises the
  // renewal invoice for the pending plan instead of the current one. Upgrades
  // stay immediate through checkout. Honest: nothing changes until the period
  // actually ends, and the pending change is visible in /api/billing.
  if (p === '/api/billing/downgrade' && method === 'POST') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage billing');
    const body = await readBody(req).catch(() => ({}));
    const target = await store.get('plans', String(body?.planId ?? ''));
    if (!target || target.enabled === false) return err(res, 404, 'NOT_FOUND', 'plan not found or disabled');
    const { data: subs } = await store.list('subscriptions', { filter: eq('orgId', orgId), limit: 10 });
    const current = (subs ?? []).find((x) => x.status === 'active');
    if (!current) return err(res, 400, 'NO_SUBSCRIPTION', 'no active subscription to downgrade');
    if (current.planId === target.id) return err(res, 400, 'SAME_PLAN', 'subscription is already on that plan');
    if (Number(target.priceMonthly) > Number(current.amount ?? 0)) {
      return err(res, 400, 'NOT_A_DOWNGRADE', 'the target plan costs more — use checkout to upgrade instead');
    }
    const updated = await store.update('subscriptions', current.id, { pendingPlanId: target.id, pendingPlanName: target.name, updatedAt: new Date().toISOString() });
    await audit(orgId, user, 'billing.downgrade_scheduled', 'subscription', current.id, { from: current.planName, to: target.name, effective: current.periodEnd });
    return json(res, 200, { ok: true, subscription: updated, effective: current.periodEnd });
  }
  if (p === '/api/billing/downgrade' && method === 'DELETE') {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to manage billing');
    const { data: subs } = await store.list('subscriptions', { filter: eq('orgId', orgId), limit: 10 });
    const current = (subs ?? []).find((x) => x.status === 'active');
    if (!current || !current.pendingPlanId) return err(res, 400, 'NO_PENDING_CHANGE', 'no scheduled downgrade to cancel');
    const updated = await store.update('subscriptions', current.id, { pendingPlanId: null, pendingPlanName: null, updatedAt: new Date().toISOString() });
    await audit(orgId, user, 'billing.downgrade_cancelled', 'subscription', current.id, {});
    return json(res, 200, { ok: true, subscription: updated });
  }
  // Weekly executive digest opt-in (track 2-b): owner/admin toggle stored on
  // the org doc; the scheduler below emails a Monday-morning summary.
  if (p === '/api/org/digest' && (method === 'POST' || method === 'PATCH')) {
    if (!admin) return err(res, 403, 'FORBIDDEN', 'admin role required to change org settings');
    const body = await readBody(req).catch(() => ({}));
    const enabled = body?.enabled === true;
    const updated = await store.update('orgs', orgId, { digestWeekly: enabled, digestUpdatedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    await audit(orgId, user, 'org.digest_toggled', 'org', orgId, { enabled });
    return json(res, 200, { ok: true, digestWeekly: updated?.digestWeekly === true });
  }
  if (p === '/api/org/digest' && method === 'GET') {
    const orgDoc = await store.get('orgs', orgId);
    return json(res, 200, { digestWeekly: orgDoc?.digestWeekly === true, lastSentAt: orgDoc?.digestLastSentAt ?? null });
  }

  // ── data export (G8) ──
  if (p.startsWith('/api/export/') && method === 'GET') {
    const kind = p.slice('/api/export/'.length);
    const csvHeaders = { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="uptime-${kind.replace(/[^a-z]/gi, '-')}-${new Date().toISOString().slice(0, 10)}.csv"` };
    const csvOf = (rows, cols) => [cols.join(','), ...rows.map((r) => cols.map((c) => `"${String(r[c] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
    if (kind === 'monitors.csv') {
      const { data } = await store.list('monitors', { filter: eq('orgId', orgId), limit: 1000 });
      const rows = (data ?? []).map((m) => ({ id: m.id, name: m.name, type: m.type, target: m.url ?? (m.host ? `${m.host}:${m.port ?? ''}` : ''), intervalSec: m.intervalSec, paused: m.paused === true, lastOk: m.lastOk, uptime24h: m.uptime24h ?? '', createdAt: m.createdAt }));
      return raw(res, 200, csvOf(rows, ['id', 'name', 'type', 'target', 'intervalSec', 'paused', 'lastOk', 'uptime24h', 'createdAt']), { ...csvHeaders, 'content-type': 'text/csv; charset=utf-8' });
    }
    if (kind === 'incidents.csv') {
      const { data } = await store.list('incidents', { filter: eq('orgId', orgId), sort: 'openedAt:desc', limit: 1000 });
      const rows = (data ?? []).map((i) => ({ id: i.id, monitorName: i.monitorName, status: i.status, openedAt: i.openedAt, resolvedAt: i.resolvedAt ?? '', durationSec: i.durationSec ?? '', cause: i.cause ?? '', flapCount: i.flapCount ?? 0 }));
      return raw(res, 200, csvOf(rows, ['id', 'monitorName', 'status', 'openedAt', 'resolvedAt', 'durationSec', 'cause', 'flapCount']), { ...csvHeaders, 'content-type': 'text/csv; charset=utf-8' });
    }
    if (kind === 'incidents.json') {
      const { data } = await store.list('incidents', { filter: eq('orgId', orgId), sort: 'openedAt:desc', limit: 1000 });
      return json(res, 200, { exportedAt: new Date().toISOString(), orgId, data: data ?? [] }, { 'content-disposition': `attachment; filename="uptime-incidents-${new Date().toISOString().slice(0, 10)}.json"` });
    }
    const probesMatch = /^monitors\/([^/]+)\/probes\.csv$/.exec(kind);
    if (probesMatch) {
      const m = await orgMonitor(ctx, decodeURIComponent(probesMatch[1]));
      if (!m) return err(res, 404, 'NOT_FOUND', 'monitor not found');
      const samples = await (store.slaSamples ? store.slaSamples(String(m.id), new Date(Date.now() - 90 * 86400000).toISOString(), 20000) : []);
      const csv = ['at,ok,latencyMs,error', ...samples.map((s) => `${s.at},${s.ok},${s.latencyMs ?? ''},"${String(s.error ?? '').replace(/"/g, '""')}"`)].join('\n');
      return raw(res, 200, csv, { ...csvHeaders, 'content-disposition': `attachment; filename="uptime-probes-${m.name.replace(/[^a-z0-9]+/gi, '-')}.csv"` });
    }
    return err(res, 404, 'NOT_FOUND', 'unknown export kind');
  }

  return err(res, 404, 'NOT_FOUND', 'route not found');
}

// ── SLA computation ───────────────────────────────────────────────────────────
async function slaFor(m, days) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const samples = await (store.slaSamples
    ? store.slaSamples(String(m.id), since, SLA_MAX_SAMPLES)
    : (async () => {
      const out = [];
      let offset = 0;
      for (;;) {
        const page = (await store.list('probe_results', { filter: and(eq('monitorId', String(m.id)), gte('at', since)), sort: 'at:desc', limit: 1000, offset })).data ?? [];
        for (const d of page) out.push({ ok: d.ok === true, latencyMs: d.latencyMs ?? null, at: d.at });
        if (page.length < 1000 || out.length >= SLA_MAX_SAMPLES) break;
        offset += 1000;
      }
      return out.slice(0, SLA_MAX_SAMPLES);
    })());
  const total = samples.length;
  const okCount = samples.filter((s) => s.ok).length;
  const latencies = samples.filter((s) => s.ok && s.latencyMs != null && s.latencyMs >= 0).map((s) => s.latencyMs).sort((a, b) => a - b);
  const perDay = new Map();
  for (const s of samples) {
    const day = String(s.at).slice(0, 10);
    const rec = perDay.get(day) ?? { total: 0, ok: 0 };
    rec.total++; if (s.ok) rec.ok++;
    perDay.set(day, rec);
  }
  const uptimePct = total ? Math.round((okCount / total) * 10000) / 100 : null;
  const target = m.slaTargetPct ?? null;
  return {
    monitorId: String(m.id), name: m.name, days,
    total, okCount, failedCount: total - okCount,
    uptimePct, target, targetMet: target != null && uptimePct != null ? uptimePct >= target : null,
    p50: percentile(latencies, 50), p90: percentile(latencies, 90), p99: percentile(latencies, 99),
    perDay: Array.from(perDay.entries()).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, v]) => ({ date, ...v, uptimePct: v.total ? Math.round((v.ok / v.total) * 10000) / 100 : null })),
    samplesCapped: total >= SLA_MAX_SAMPLES,
  };
}

// ── public API v1 ─────────────────────────────────────────────────────────────
async function handleV1(req, res, url) {
  const m = /^Bearer\s+(sk_[A-Za-z0-9_-]+)$/.exec(String(req.headers.authorization ?? ''));
  if (!m) return err(res, 401, 'UNAUTHORIZED', 'provide an API key as: Authorization: Bearer sk_...');
  const hash = sha256hex(m[1]);
  const { data } = await store.list('api_keys', { filter: and(eq('keyHash', hash), eq('revoked', false)), limit: 1 });
  const key = data?.[0];
  if (!key) return err(res, 401, 'UNAUTHORIZED', 'API key not found or revoked');
  const retryAfter = takeApiToken(key.id);
  if (retryAfter > 0) return json(res, 429, { error: { code: 'RATE_LIMITED', message: `rate limit exceeded (limit ${API_RATE_PER_MIN}/min)` } }, { 'retry-after': String(retryAfter) });
  const lastUsed = key.lastUsedAt ? Date.parse(key.lastUsedAt) : 0;
  if (Date.now() - lastUsed > 60000) await store.update('api_keys', key.id, { lastUsedAt: new Date().toISOString() }).catch(() => {});
  const orgId = String(key.orgId);
  const scopes = key.scopes ?? [];
  const need = (scope) => {
    if (!scopes.includes(scope)) throw Object.assign(new Error(`API key missing required scope: ${scope}`), { status: 403, code: 'FORBIDDEN_SCOPE' });
  };
  const p = url.pathname;
  try {
    if (p === '/api/v1/monitors' && req.method === 'GET') {
      need('read:monitors');
      const { data } = await store.list('monitors', { filter: eq('orgId', orgId), sort: 'createdAt:desc', limit: 500 });
      const stats = await stats24h(orgId);
      return json(res, 200, {
        data: (data ?? []).map((mo) => ({
          id: mo.id, name: mo.name, type: mo.type, groupName: mo.groupName ?? '', tags: mo.tags ?? [],
          status: mo.paused === true || mo.enabled === false ? 'paused' : (mo.lastOk === true ? 'up' : mo.lastOk === false ? 'down' : 'unknown'),
          lastOk: mo.lastOk ?? null, lastLatencyMs: mo.lastLatencyMs ?? null, lastAt: mo.lastAt ?? null,
          uptime24h: (() => { const s = stats.get(String(mo.id)); return s && s.total ? Math.round((s.ok / s.total) * 1000) / 10 : null; })(),
        })),
      });
    }
    const vmMatch = /^\/api\/v1\/monitors\/([^/]+)$/.exec(p);
    if (vmMatch && req.method === 'GET') {
      need('read:monitors');
      const mo = await store.get('monitors', decodeURIComponent(vmMatch[1]));
      if (!mo || String(mo.orgId) !== orgId) return err(res, 404, 'NOT_FOUND', 'monitor not found');
      return json(res, 200, {
        id: mo.id, name: mo.name, type: mo.type, groupName: mo.groupName ?? '', tags: mo.tags ?? [],
        status: mo.paused === true || mo.enabled === false ? 'paused' : (mo.lastOk === true ? 'up' : mo.lastOk === false ? 'down' : 'unknown'),
        lastOk: mo.lastOk ?? null, lastLatencyMs: mo.lastLatencyMs ?? null, lastAt: mo.lastAt ?? null, lastError: mo.lastError ?? null,
        recent: engine.getRing(mo.id).slice(-30),
      });
    }
    if (p === '/api/v1/status' && req.method === 'GET') {
      need('read:status');
      const { data } = await store.list('monitors', { filter: eq('orgId', orgId), limit: 500 });
      const stats = await stats24h(orgId);
      const monitors = (data ?? []).map((mo) => ({
        id: mo.id, name: mo.name, type: mo.type,
        status: mo.paused === true || mo.enabled === false ? 'paused' : (mo.lastOk === true ? 'up' : mo.lastOk === false ? 'down' : 'unknown'),
        lastLatencyMs: mo.lastLatencyMs ?? null,
        uptime24h: (() => { const s = stats.get(String(mo.id)); return s && s.total ? Math.round((s.ok / s.total) * 1000) / 10 : null; })(),
      }));
      const active = monitors.filter((x) => x.status !== 'paused');
      const overall = active.length === 0 ? 'unknown' : active.some((x) => x.status === 'down') ? 'outage' : active.every((x) => x.status === 'up') ? 'operational' : 'degraded';
      return json(res, 200, { overall, monitors, at: new Date().toISOString() });
    }
    if (p === '/api/v1/incidents' && req.method === 'GET') {
      need('read:incidents');
      const limit = Math.min(Number(url.searchParams.get('limit') ?? 50) || 50, 200);
      const { data } = await store.list('incidents', { filter: eq('orgId', orgId), sort: 'openedAt:desc', limit });
      return json(res, 200, { data: data ?? [] });
    }
    return err(res, 404, 'NOT_FOUND', 'route not found');
  } catch (e) {
    if (e?.code === 'FORBIDDEN_SCOPE') return err(res, 403, 'FORBIDDEN_SCOPE', e.message);
    throw e;
  }
}

// ── badge SVG (G6): sizes sm/md/lg, styles flat/rounded/plastic, cache-safe ─────
const BADGE_COLORS = { up: '#16a34a', down: '#dc2626', paused: '#64748b', unknown: '#64748b' };
async function handleBadge(req, res, monitorId, url) {
  // Formats (track 2-b): flat / flat-square / rounded / plastic / for-the-badge.
  // flat, rounded and plastic keep their exact legacy rendering (backwards
  // compatible with every existing embed); flat-square is the sharp-cornered
  // shields convention; for-the-badge is the tall uppercase showpiece format.
  const style = ['flat', 'rounded', 'plastic', 'flat-square', 'for-the-badge'].includes(q2s(url, 'style')) ? q2s(url, 'style') : 'rounded';
  const size = ['sm', 'md', 'lg'].includes(q2s(url, 'size')) ? q2s(url, 'size') : 'md';
  const labelOverride = q2s(url, 'label');
  const m = await store.get('monitors', monitorId);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let label = 'monitor', value = 'unknown', color = '#64748b', state = 'unknown';
  if (!m) { label = 'uptime'; value = 'not found'; }
  else {
    label = labelOverride ? String(labelOverride).slice(0, 24) : m.name;
    if (m.paused === true || m.enabled === false) { value = 'paused'; color = BADGE_COLORS.paused; state = 'paused'; }
    else if (m.lastOk === true) { value = 'up'; color = BADGE_COLORS.up; state = 'up'; }
    else if (m.lastOk === false) { value = 'down'; color = BADGE_COLORS.down; state = 'down'; }
    const stats = await stats24h(m.orgId).catch(() => new Map());
    const s = stats.get(String(m.id));
    if (s && s.total) value += ` ${Math.round((s.ok / s.total) * 1000) / 10}%`;
    label = label.slice(0, 24);
  }
  const upright = style === 'for-the-badge';
  if (upright) { label = label.toUpperCase().slice(0, 24); value = value.toUpperCase().slice(0, 28); }
  const dims = { sm: { h: 18, fs: 10, ch: 5.6, pad: 6, rx: 2 }, md: { h: 20, fs: 11, ch: 6.4, pad: 8, rx: 3 }, lg: { h: 30, fs: 15, ch: 8.6, pad: 12, rx: 5 } }[size];
  if (upright) {
    dims.h = { sm: 24, md: 28, lg: 42 }[size];
    dims.fs = { sm: 10, md: 11, lg: 16 }[size];
    dims.ch = { sm: 7, md: 8, lg: 11 }[size];
    dims.pad = { sm: 12, md: 15, lg: 22 }[size];
    dims.rx = { sm: 4, md: 5, lg: 7 }[size];
  }
  const radius = (style === 'flat' || style === 'flat-square') ? 0 : dims.rx;
  const gradient = (style === 'flat' || style === 'flat-square')
    ? ''
    : `<linearGradient id="g" x2="0" y2="100%"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset="1" stop-opacity=".06"/></linearGradient>`;
  // orientation=vertical stacks the label band above the value band (G-U2);
  // horizontal keeps the classic side-by-side layout. Both share sizing math.
  const vertical = q2s(url, 'orientation') === 'vertical' || style === 'vertical';
  const weight = upright ? '800' : '600';
  const tracking = upright ? ` letter-spacing="1"` : '';
  let svg;
  if (vertical) {
    const labelW = Math.ceil(dims.pad * 2 + label.length * dims.ch);
    const valueW = Math.ceil(dims.pad * 2 + value.length * dims.ch);
    const width = Math.max(labelW, valueW);
    const bandH = dims.h;
    const height = bandH * 2;
    const gloss = style === 'plastic'
      ? `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="${radius}" fill="none" stroke="rgba(0,0,0,.35)"/>`
      : '';
    const overlay = (style === 'flat' || style === 'flat-square') ? '' : `<rect width="${width}" height="${height}" rx="${radius}" fill="url(#g)"/>`;
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" role="img" aria-label="${esc(label)}: ${esc(value)}">` +
      gradient +
      `<clipPath id="r"><rect width="${width}" height="${height}" rx="${radius}"/></clipPath>` +
      `<g clip-path="url(#r)"><rect width="${width}" height="${bandH}" fill="#14532d"/><rect y="${bandH}" width="${width}" height="${bandH}" fill="${color}"/>${overlay}</g>` +
      gloss +
      `<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="${dims.fs}" font-weight="${weight}"${tracking}>` +
      `<text x="${width / 2}" y="${(bandH / 2 + dims.fs * 0.36).toFixed(1)}">${esc(label)}</text>` +
      `<text x="${width / 2}" y="${(bandH + bandH / 2 + dims.fs * 0.36).toFixed(1)}">${esc(value)}</text></g></svg>`;
  } else {
    const labelW = Math.ceil(dims.pad + label.length * dims.ch);
    const valueW = Math.ceil(dims.pad + value.length * dims.ch);
    const width = labelW + valueW;
    const height = dims.h;
    const gloss = style === 'plastic'
      ? `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="${radius}" fill="none" stroke="rgba(0,0,0,.35)"/>`
      : '';
    const overlay = (style === 'flat' || style === 'flat-square') ? '' : `<rect width="${width}" height="${height}" rx="${radius}" fill="url(#g)"/>`;
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" role="img" aria-label="${esc(label)}: ${esc(value)}">` +
      gradient +
      `<clipPath id="r"><rect width="${width}" height="${height}" rx="${radius}"/></clipPath>` +
      `<g clip-path="url(#r)"><rect width="${labelW}" height="${height}" fill="#14532d"/><rect x="${labelW}" width="${valueW}" height="${height}" fill="${color}"/>${overlay}</g>` +
      gloss +
      `<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="${dims.fs}" font-weight="${weight}"${tracking}>` +
      `<text x="${labelW / 2}" y="${(height / 2 + dims.fs * 0.36).toFixed(1)}">${esc(label)}</text><text x="${labelW + valueW / 2}" y="${(height / 2 + dims.fs * 0.36).toFixed(1)}">${esc(value)}</text></g></svg>`;
  }
  // cache-safe: bounded max-age + honest ETag over exactly the rendered state
  const etag = `W/"${sha256hex(`${monitorId}|${state}|${value}|${style}|${size}|${vertical ? 'v' : 'h'}|${labelOverride ?? ''}`).slice(0, 20)}"`;
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, { etag }); return res.end(); }
  res.writeHead(200, { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'public, max-age=60, stale-while-revalidate=300', etag, 'x-content-type-options': 'nosniff' });
  res.end(svg);
}

// Query helper kept tiny: url.searchParams.get with a safe default.
function q2s(url, key) { const v = url.searchParams.get(key); return v === null ? '' : String(v); }

// ── heartbeat inbound (dead-man switch) ─────────────────────────────────────
async function handleHeartbeat(req, res, token) {
  if (req.method !== 'POST' && req.method !== 'GET') return err(res, 405, 'METHOD_NOT_ALLOWED', 'POST the heartbeat to this URL');
  const { data } = await store.list('monitors', { filter: and(eq('heartbeatToken', String(token)), eq('type', 'heartbeat')), limit: 1 });
  const m = data?.[0];
  if (!m) return err(res, 404, 'NOT_FOUND', 'unknown heartbeat token');
  const at = new Date().toISOString();
  const updated = await store.update('monitors', m.id, { heartbeatLastAt: at });
  engine.setMonitor(updated ?? m);
  engine.markHeartbeat(updated ?? m);
  await store.insert('probe_results', {
    orgId: String(m.orgId), monitorId: String(m.id), at, ok: true, latencyMs: 0,
    status: null, error: null, attempts: 1, meta: { kind: 'heartbeat-inbound' },
  }).catch(() => {});
  bustStats(m.orgId);
  hub.publishProbe(m.orgId, m.id, { monitorId: String(m.id), at, ok: true, latencyMs: 0, status: null, error: null });
  return json(res, 202, { ok: true, at, monitor: m.name });
}

// ── public status page surface (G5: 90-day bars, incident timeline, maintenance, subscribers) ──
const statusCache = new Map(); // slug -> { at, payload }
async function statusPagePayload(slug, orgIdFilter = null) {
  const key = String(slug);
  // page existence is ALWAYS checked fresh (a deleted page must stop serving
  // immediately); the cache only covers the heavier payload assembly below.
  const { data: pages } = await store.list('status_pages', { filter: eq('slug', String(slug)), limit: 1 });
  const page = pages?.[0];
  if (!page) { statusCache.delete(key); return null; }
  if (orgIdFilter && String(page.orgId) !== String(orgIdFilter)) return null;
  const c = statusCache.get(key);
  if (c && Date.now() - c.at < 15000 && c.updatedAt === String(page.updatedAt ?? '')) return c.payload;
  const orgIdStr = String(page.orgId);
  const { data: mons } = await store.list('monitors', { filter: eq('orgId', orgIdStr), limit: 500 });
  const ids = new Set((page.monitorIds ?? []).map(String));
  const selected = (mons ?? []).filter((mo) => ids.size === 0 ? true : ids.has(String(mo.id)));
  const since90 = new Date(Date.now() - 90 * 86400000).toISOString();
  const { data: allIncidents } = await store.list('incidents', { filter: eq('orgId', orgIdStr), sort: 'openedAt:desc', limit: 100 }).catch(() => ({ data: [] }));
  const { data: windows } = await store.list('maintenance_windows', { filter: eq('orgId', orgIdStr), limit: 100 }).catch(() => ({ data: [] }));
  const selectedIds = new Set(selected.map((mo) => String(mo.id)));
  const incidents = (allIncidents ?? [])
    .filter((i) => selectedIds.has(String(i.monitorId)))
    .filter((i) => Date.parse(i.openedAt ?? 0) > Date.now() - 30 * 86400000)
    .slice(0, 40)
    .map((i) => ({
      id: i.id, monitorId: i.monitorId, monitorName: i.monitorName, status: i.status,
      openedAt: i.openedAt, resolvedAt: i.resolvedAt ?? null, durationSec: i.durationSec ?? null,
      summary: i.summary ?? '', cause: i.cause ?? '', flapCount: i.flapCount ?? 0,
      updates: (Array.isArray(i.updates) ? i.updates : []).slice(-20),
      postMortem: i.postMortem ? { summary: i.postMortem.summary ?? '', rootCause: i.postMortem.rootCause ?? '', remediation: i.postMortem.remediation ?? '' } : null,
    }));
  const nowMs = Date.now();
  const maintenance = (windows ?? []).filter((w) => {
    const rel = Array.isArray(w.monitorIds) && w.monitorIds.length ? w.monitorIds.some((x) => selectedIds.has(String(x))) : true;
    if (!rel) return false;
    if (w.kind === 'once') return w.endAt ? Date.parse(w.endAt) > nowMs - 7 * 86400000 : true;
    return true; // recurring weekly windows always relevant
  }).slice(0, 20).map((w) => ({ id: w.id, name: w.name, kind: w.kind ?? 'weekly', dayOfWeek: w.dayOfWeek ?? null, startHHMM: w.startHHMM ?? null, endHHMM: w.endHHMM ?? null, startAt: w.startAt ?? null, endAt: w.endAt ?? null, note: w.note ?? '' }));
  const monitors = [];
  for (const mo of selected) {
    const ring = engine.getRing(mo.id).slice(-30);
    const status = mo.paused === true || mo.enabled === false ? 'paused' : (mo.lastOk === true ? 'up' : mo.lastOk === false ? 'down' : 'unknown');
    let perDay90 = [];
    try {
      const sla = await slaFor(mo, 90);
      perDay90 = (sla.perDay ?? []).map((d) => ({ date: d.date, uptimePct: d.uptimePct }));
    } catch { /* honest empty bars */ }
    monitors.push({
      id: mo.id, name: mo.name, type: mo.type, groupName: mo.groupName ?? '', status,
      lastLatencyMs: mo.lastLatencyMs ?? null, lastAt: mo.lastAt ?? null,
      buckets: ring.map((r) => (r.ok ? 'up' : 'down')),
      perDay90,
    });
  }
  const active = monitors.filter((x) => x.status !== 'paused');
  const overall = active.length === 0 ? 'unknown' : active.some((x) => x.status === 'down') ? 'outage' : active.every((x) => x.status === 'up') ? 'operational' : 'degraded';
  const payload = {
    page: { name: page.name, slug: page.slug, message: page.customMessage ?? '', orgName: (await store.get('orgs', orgIdStr).catch(() => null))?.name ?? '' },
    overall, monitors, incidents, maintenance, at: new Date().toISOString(),
  };
  statusCache.set(key, { at: Date.now(), updatedAt: String(page.updatedAt ?? ''), payload });
  if (statusCache.size > 50) statusCache.delete(statusCache.keys().next().value);
  return payload;
}

async function handleStatusPage(req, res, url) {
  const rest = url.pathname.slice('/status/'.length);
  const [slug, sub] = rest.split('/');
  if (!slug) return html(res, 404, ui.notFoundHtml(APP_CSS, ASSET_V));
  if (sub === 'api' && req.method === 'GET') {
    const payload = await statusPagePayload(decodeURIComponent(slug));
    if (!payload) return err(res, 404, 'NOT_FOUND', 'status page not found');
    return json(res, 200, payload);
  }
  if (sub === 'subscribe' && req.method === 'POST') {
    const payload = await statusPagePayload(decodeURIComponent(slug));
    if (!payload) return err(res, 404, 'NOT_FOUND', 'status page not found');
    let body = {};
    try { body = await readBody(req, 4096); } catch { return err(res, 400, 'BAD_JSON', 'request body must be valid JSON'); }
    const v = validateSubscriber(body);
    if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
    const orgIdStr = String(payload.page.orgId ?? '');
    const page = (await store.list('status_pages', { filter: eq('slug', String(slug)), limit: 1 })).data?.[0];
    const { data: existing } = await store.list('status_subscribers', { filter: and(eq('slug', String(slug)), eq('email', v.value.email)), limit: 1 });
    if (existing?.length) return json(res, 200, { ok: true, already: true });
    await store.insert('status_subscribers', {
      orgId: orgIdStr || String(page?.orgId ?? ''), slug: String(slug), email: v.value.email,
      confirmedAt: null, createdAt: new Date().toISOString(),
    });
    return json(res, 201, { ok: true, message: 'subscribed — you will receive status updates for this page' });
  }
  if (sub === 'feed.xml' && req.method === 'GET') {
    // RSS 2.0 feed of the page's incident history (track 2-b): subscribers can
    // follow incidents in any reader; honest and read-only, no auth.
    const payload = await statusPagePayload(decodeURIComponent(slug));
    if (!payload) return err(res, 404, 'NOT_FOUND', 'status page not found');
    const escXml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const base = String(process.env.UPTIME_PUBLIC_BASE_URL || '').replace(/\/$/, '');
    const items = (payload.incidents ?? []).slice(0, 40).map((i) => `    <item>
      <title>${escXml(`${i.monitorName} ${i.status === 'resolved' ? 'recovered' : 'is down'}`)}</title>
      <description>${escXml(i.summary ?? '')}</description>
      <pubDate>${new Date(i.openedAt || Date.now()).toUTCString()}</pubDate>
      <guid isPermaLink="false">${escXml(`incident-${i.id}`)}</guid>
    </item>`).join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>${escXml(payload.page.name)} — status</title>
  <link>${escXml(base || '')}/status/${escXml(slug)}</link>
  <description>Incident history for the ${escXml(payload.page.name)} status page.</description>
  <language>en</language>
  <ttl>10</ttl>
${items}
</channel></rss>`;
    return raw(res, 200, xml, { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=60' });
  }
  if (sub === 'rt' && req.method === 'GET') {
    const payload = await statusPagePayload(decodeURIComponent(slug));
    if (!payload) return err(res, 404, 'NOT_FOUND', 'status page not found');
    sseInit(res);
    const client = { res, orgId: '', slug: decodeURIComponent(slug), monitorIds: payload.monitors.map((x) => x.id), hb: null };
    hub.add(client);
    sseSend(res, 'snapshot', payload);
    client.hb = setInterval(() => { try { res.write(':hb\n\n'); } catch { hub.remove(client); } }, 15000);
    req.on('close', () => hub.remove(client));
    return undefined;
  }
  if (!sub && req.method === 'GET') {
    const payload = await statusPagePayload(decodeURIComponent(slug));
    if (!payload) return html(res, 404, ui.notFoundHtml(APP_CSS, ASSET_V));
    return html(res, 200, ui.statusPageHtml(APP_CSS, STATUS_JS, ASSET_V));
  }
  return err(res, 404, 'NOT_FOUND', 'route not found');
}

// ── /echo debug endpoint (used by the smoke test and webhook integration) ─────
async function handleEcho(req, res) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  return json(res, 200, {
    echo: true, method: req.method, at: new Date().toISOString(),
    headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : String(v)])),
    body: raw.slice(0, 4096),
  });
}

// ── platform admin surface + API (G1: separate auth area, env-credentialed) ────────
async function handleAdminSurface(req, res, url, ip) {
  const p = url.pathname;
  if (p === '/admin' || p === '/admin/' || p === '/admin/login') {
    return html(res, 200, ui.adminHtml(APP_CSS, ADMIN_JS, ADMIN_CONFIGURED, ASSET_V));
  }
  if (p === '/admin/session' && req.method === 'POST') {
    if (!ADMIN_CONFIGURED) return err(res, 503, 'ADMIN_NOT_CONFIGURED', 'ADMIN_EMAIL / ADMIN_PASSWORD env not set on this deployment');
    if (!authRateLimit(`admin-login:${ip}`, 8, 300000)) return err(res, 429, 'RATE_LIMITED', 'too many attempts; wait five minutes');
    const b = await readBody(req);
    const emailOk = String(b.email ?? '').trim().toLowerCase() === String(process.env.ADMIN_EMAIL).trim().toLowerCase();
    const passOk = typeof b.password === 'string' && b.password === process.env.ADMIN_PASSWORD;
    if (!emailOk || !passOk) {
      await audit(null, null, 'admin.login_failed', 'admin', '', { ip: ip.slice(0, 60) }).catch(() => {});
      return err(res, 401, 'BAD_CREDENTIALS', 'platform admin credentials are incorrect');
    }
    setAdminCookie(res, mintAdminToken());
    await audit(null, null, 'admin.login', 'admin', '', { ip: ip.slice(0, 60) }).catch(() => {});
    return json(res, 200, { ok: true });
  }
  if (p === '/admin/session' && req.method === 'DELETE') {
    clearAdminCookie(res);
    return json(res, 200, { ok: true });
  }
  if (p.startsWith('/api/admin/')) {
    if (!adminFromReq(req)) return err(res, 401, 'UNAUTHORIZED', 'platform admin session required');
    // Realtime admin channel (track 2-b): signups, decisions and payments push
    // to every open admin console — approvals refresh themselves live.
    if (p === '/api/admin/rt' && req.method === 'GET') {
      sseInit(res);
      const client = { res };
      hub.adminClients.add(client);
      sseSend(res, 'hello', { at: new Date().toISOString(), role: 'platform-admin' });
      const hb = setInterval(() => { try { res.write(':hb\n\n'); } catch { hub.adminClients.delete(client); } }, 15000);
      req.on('close', () => { clearInterval(hb); hub.adminClients.delete(client); });
      return undefined;
    }
    return await handleAdminApi(req, res, url);
  }
  return err(res, 404, 'NOT_FOUND', 'route not found');
}

async function handleAdminApi(req, res, url) {
  const p = url.pathname;
  const method = req.method;
  const q = url.searchParams;
  const adminAudit = (action, entity, entityId, detail = {}) => audit(null, { id: null, email: 'platform-admin' }, action, entity, entityId, detail).catch(() => {});

  if (p === '/api/admin/overview' && method === 'GET') {
    const [orgs, users, mons, incs, subs, invs, subsPending] = await Promise.all([
      store.list('orgs', { limit: 1000 }),
      store.list('users', { limit: 1000 }),
      store.list('monitors', { limit: 1000 }),
      store.list('incidents', { filter: eq('status', 'open'), limit: 500 }),
      store.list('subscriptions', { limit: 1000 }),
      store.list('invoices', { limit: 2000 }),
      store.list('orgs', { filter: eq('approval', 'pending'), limit: 1000 }),
    ]);
    const orgsD = orgs.data ?? []; const usersD = users.data ?? []; const monsD = mons.data ?? []; const subsD = subs.data ?? []; const invsD = invs.data ?? [];
    const byPlan = {};
    for (const s of subsD) if (s.status === 'active') byPlan[s.planName ?? s.planId] = (byPlan[s.planName ?? s.planId] ?? 0) + 1;
    const mrr = subsD.filter((s) => s.status === 'active').reduce((acc, s) => acc + Number(s.amount ?? 0), 0);
    return json(res, 200, {
      orgs: { total: orgsD.length, pending: (subsPending.data ?? []).length, suspended: orgsD.filter((o) => o.approval === 'suspended').length },
      users: { total: usersD.length, suspended: usersD.filter((u) => u.status === 'suspended').length },
      monitors: { total: monsD.length, paused: monsD.filter((m) => m.paused === true).length, scheduled: engine.scheduledCount() },
      incidents: { open: (incs.data ?? []).length },
      billing: { activeSubscriptions: subsD.filter((s) => s.status === 'active').length, byPlan, mrr, invoices: invsD.length, paid: invsD.filter((i) => i.status === 'paid').length },
      broadcast: (await platformSettings()).broadcast ?? null,
      flags: (await platformSettings()).flags ?? {},
      at: new Date().toISOString(),
    });
  }

  if (p === '/api/admin/orgs' && method === 'GET') {
    const qq = String(q.get('q') ?? '').toLowerCase();
    const { data } = await store.list('orgs', { sort: 'createdAt:desc', limit: 1000 });
    let out = data ?? [];
    const { data: users } = await store.list('users', { limit: 1000 });
    const ownerByOrg = new Map();
    for (const u of users ?? []) { if (u.role === 'owner') ownerByOrg.set(String(u.orgId), u); }
    if (!ownerByOrg.size) for (const u of users ?? []) { if (!ownerByOrg.has(String(u.orgId))) ownerByOrg.set(String(u.orgId), u); }
    const { data: mons } = await store.list('monitors', { limit: 1000 });
    const { data: subs } = await store.list('subscriptions', { limit: 1000 });
    const monCount = new Map(); const activeSub = new Map();
    for (const m of mons ?? []) monCount.set(String(m.orgId), (monCount.get(String(m.orgId)) ?? 0) + 1);
    for (const s of subs ?? []) if (s.status === 'active') activeSub.set(String(s.orgId), s);
    if (qq) out = out.filter((o) => String(o.name ?? '').toLowerCase().includes(qq) || String(ownerByOrg.get(String(o.id))?.email ?? '').toLowerCase().includes(qq));
    return json(res, 200, {
      data: out.map((o) => ({
        id: o.id, name: o.name, approval: o.approval ?? 'active', plan: o.plan ?? null,
        createdAt: o.createdAt ?? null, approvedAt: o.approvedAt ?? null, onboarded: o.onboarded === true,
        ownerEmail: ownerByOrg.get(String(o.id))?.email ?? null, monitors: monCount.get(String(o.id)) ?? 0,
        subscription: activeSub.get(String(o.id)) ? { status: activeSub.get(String(o.id)).status, planName: activeSub.get(String(o.id)).planName, periodEnd: activeSub.get(String(o.id)).periodEnd } : null,
      })),
    });
  }
  const orgActMatch = /^\/api\/admin\/orgs\/([^/]+)\/(approve|reject|suspend|activate|delete)$/.exec(p);
  if (orgActMatch && method === 'POST') {
    const id = decodeURIComponent(orgActMatch[1]);
    const action = orgActMatch[2];
    const org = await store.get('orgs', id);
    if (!org) return err(res, 404, 'NOT_FOUND', 'organization not found');
    if (action === 'delete') {
      const { data: users } = await store.list('users', { filter: eq('orgId', String(id)), limit: 200 });
      for (const u of users ?? []) {
        const { data: sess } = await store.list('sessions', { filter: eq('userId', String(u.id)), limit: 100 });
        for (const s of sess ?? []) await store.update('sessions', s.id, { revoked: true }).catch(() => {});
        await store.delete('users', u.id).catch(() => {});
      }
      await store.delete('orgs', id);
      await adminAudit('admin.org_deleted', 'org', id, { name: org.name });
      hub.publishAdmin('org', { event: 'org.deleted', orgId: String(id), name: org.name, at: new Date().toISOString() });
      return json(res, 200, { ok: true, deleted: true });
    }
    const body = ['approve', 'reject', 'suspend', 'activate'].includes(action) ? await readBody(req).catch(() => ({})) : {};
    const reason = String(body?.reason ?? '').trim().slice(0, 500) || null;
    const next = { approve: 'active', activate: 'active', reject: 'rejected', suspend: 'suspended' }[action];
    const patch = { approval: next, updatedAt: new Date().toISOString() };
    if (next === 'active') { patch.approvedAt = new Date().toISOString(); patch.rejectedAt = null; patch.suspendedAt = null; patch.rejectionReason = null; }
    if (next === 'rejected') { patch.rejectedAt = new Date().toISOString(); patch.rejectionReason = reason; }
    if (next === 'suspended') patch.suspendedAt = new Date().toISOString();
    const updated = await store.update('orgs', id, patch);
    if (next !== 'active') {
      // suspension/rejection takes effect immediately: revoke live sessions
      const { data: users } = await store.list('users', { filter: eq('orgId', String(id)), limit: 200 });
      for (const u of users ?? []) {
        const { data: sess } = await store.list('sessions', { filter: eq('userId', String(u.id)), limit: 100 });
        for (const s of sess ?? []) await store.update('sessions', s.id, { revoked: true, revokedAt: new Date().toISOString() }).catch(() => {});
      }
    }
    // Notify BOTH parties live (track 2-b): the org's dashboards get an org
    // event (the waiting room flips instantly) and every open admin console
    // gets the decision mirrored; the owner is emailed best-effort.
    hub.publishOrgEvent(id, { event: `org.${action}`, approval: next, reason, orgName: updated?.name ?? org.name, at: new Date().toISOString() });
    hub.publishAdmin('org', { event: `org.${action}`, orgId: String(id), name: updated?.name ?? org.name, approval: next, at: new Date().toISOString() });
    const owner = (await store.list('users', { filter: and(eq('orgId', String(id)), eq('role', 'owner')), limit: 1 })).data?.[0];
    if (owner?.email) {
      const smtp = (await import('./notify.mjs')).smtpCredsFromEnv();
      const lines = {
        approve: `Good news — your organization "${org.name}" was approved on Uptime Monitor. Sign in and create your first monitor: ${process.env.UPTIME_PUBLIC_BASE_URL || ''}/app`,
        activate: `Your organization "${org.name}" was re-activated on Uptime Monitor. Sign in to continue: ${process.env.UPTIME_PUBLIC_BASE_URL || ''}/app`,
        reject: `Your organization "${org.name}" was not approved on Uptime Monitor.${reason ? `\nReason: ${reason}` : ''}\nContact the platform operator if you believe this is a mistake.`,
        suspend: `Your organization "${org.name}" was suspended by the platform operator.${reason ? `\nReason: ${reason}` : ''}\nContact the platform operator to restore access.`,
      }[action];
      if (lines && smtp.user && smtp.pass) {
        sendEmail({ ...smtp, to: owner.email, subject: `[Uptime Monitor] Organization ${next} — ${org.name}`, text: `${lines}\n\n— Uptime Monitor platform administration` }).catch(() => {});
      }
    }
    await adminAudit(`admin.org_${action}`, 'org', id, { name: org.name, approval: next, reason });
    return json(res, 200, { ok: true, org: { id: updated?.id, name: updated?.name, approval: updated?.approval, rejectionReason: updated?.rejectionReason ?? null } });
  }

  if (p === '/api/admin/users' && method === 'GET') {
    const qq = String(q.get('q') ?? '').toLowerCase();
    const { data } = await store.list('users', { sort: 'createdAt:desc', limit: 1000 });
    const { data: orgs } = await store.list('orgs', { limit: 1000 });
    const orgName = new Map((orgs ?? []).map((o) => [String(o.id), o.name]));
    let out = (data ?? []).map((u) => ({ id: u.id, email: u.email, name: u.name ?? '', role: u.role, status: u.status ?? 'active', orgId: u.orgId, orgName: orgName.get(String(u.orgId)) ?? null, createdAt: u.createdAt ?? null, lastLoginAt: u.lastLoginAt ?? null, totp: u.totp?.enabled === true }));
    if (qq) out = out.filter((u) => String(u.email).toLowerCase().includes(qq) || String(u.orgName ?? '').toLowerCase().includes(qq));
    return json(res, 200, { data: out });
  }
  const userActMatch = /^\/api\/admin\/users\/([^/]+)\/(suspend|activate|approve|reset-password)$/.exec(p);
  if (userActMatch && method === 'POST') {
    const id = decodeURIComponent(userActMatch[1]);
    const action = userActMatch[2];
    const u = await store.get('users', id);
    if (!u) return err(res, 404, 'NOT_FOUND', 'user not found');
    if (action === 'reset-password') {
      // Track 2-b: platform-admin password reset. The new password comes from
      // the request body when provided; otherwise the standard reset value is
      // used. It is hashed immediately and never logged, echoed or stored in
      // plaintext anywhere; all existing sessions of the user are revoked.
      const b = await readBody(req).catch(() => ({}));
      const pw = String(b?.password ?? 'Laailaaha-illa-ALLAH');
      if (pw.length < 8) return err(res, 400, 'WEAK_PASSWORD', 'password must be at least 8 characters');
      await store.update('users', id, { passwordHash: await hashPassword(pw), updatedAt: new Date().toISOString() });
      auth.userCacheInvalidate();
      const { data: sess } = await store.list('sessions', { filter: eq('userId', String(id)), limit: 200 });
      for (const s of sess ?? []) await store.update('sessions', s.id, { revoked: true, revokedAt: new Date().toISOString() }).catch(() => {});
      await adminAudit('admin.user_password_reset', 'user', id, { email: u.email, sessionsRevoked: (sess ?? []).length });
      return json(res, 200, { ok: true, reset: true, sessionsRevoked: (sess ?? []).length });
    }
    const next = action === 'suspend' ? 'suspended' : 'active';
    const updated = await store.update('users', id, { status: next, updatedAt: new Date().toISOString() });
    auth.userCacheInvalidate();
    if (next === 'suspended') {
      const { data: sess } = await store.list('sessions', { filter: eq('userId', String(id)), limit: 100 });
      for (const s of sess ?? []) await store.update('sessions', s.id, { revoked: true, revokedAt: new Date().toISOString() }).catch(() => {});
    }
    await adminAudit(`admin.user_${action}`, 'user', id, { email: u.email, status: next });
    return json(res, 200, { ok: true, user: { id: updated?.id, email: updated?.email, status: updated?.status ?? 'active' } });
  }

  if (p === '/api/admin/invoices' && method === 'GET') {
    // Track 2-b: platform-wide invoice ledger for the admin console.
    const limit = Math.min(Number(q.get('limit') ?? 200) || 200, 1000);
    const { data } = await store.list('invoices', { sort: 'createdAt:desc', limit });
    const { data: orgs } = await store.list('orgs', { limit: 1000 });
    const orgName = new Map((orgs ?? []).map((o) => [String(o.id), o.name]));
    return json(res, 200, { data: (data ?? []).map((i) => ({ ...i, orgName: orgName.get(String(i.orgId)) ?? null })) });
  }

  if (p === '/api/admin/health' && method === 'GET') {
    // Track 2-b: system health view — same honest internals as /healthz plus
    // engine detail and the plan catalog size.
    let storeOk = false; let storeErr = null;
    try { await Promise.race([store.list('orgs', { limit: 1 }), new Promise((_, rej) => setTimeout(() => rej(new Error('store timeout')), 8000))]); storeOk = true; }
    catch (e) { storeErr = String(e?.message ?? e).slice(0, 120); }
    const { data: plans } = await store.list('plans', { limit: 50 }).catch(() => ({ data: [] }));
    return json(res, 200, {
      status: storeOk ? 'ok' : 'degraded',
      version: VERSION,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      store: { provider: store.__provider ?? 'unknown', memory: store.__memory === true, reachable: storeOk, error: storeErr },
      engine: { scheduled: engine.scheduledCount(), concurrency: PROBE_CONCURRENCY, probeKeepDays: PROBE_KEEP_DAYS },
      billing: { provider: billingProvider(log).name, configured: Boolean(process.env.FLW_SECRET_KEY) },
      mail: { configured: Boolean(process.env.GMAIL_APP_PASS || process.env.SMTP_PASS) },
      plans: (plans ?? []).length,
      at: new Date().toISOString(),
    });
  }

  if (p === '/api/admin/monitors' && method === 'GET') {
    const { data } = await store.list('monitors', { sort: 'createdAt:desc', limit: 1000 });
    const { data: orgs } = await store.list('orgs', { limit: 1000 });
    const orgName = new Map((orgs ?? []).map((o) => [String(o.id), o.name]));
    return json(res, 200, {
      data: (data ?? []).map((m) => ({
        id: m.id, name: m.name, type: m.type, orgId: m.orgId, orgName: orgName.get(String(m.orgId)) ?? null,
        status: m.paused === true || m.enabled === false ? 'paused' : (m.lastOk === true ? 'up' : m.lastOk === false ? 'down' : 'unknown'),
        lastOk: m.lastOk ?? null, lastLatencyMs: m.lastLatencyMs ?? null, lastAt: m.lastAt ?? null, intervalSec: m.intervalSec ?? 60,
      })),
    });
  }

  if (p === '/api/admin/incidents' && method === 'GET') {
    const limit = Math.min(Number(q.get('limit') ?? 100) || 100, 500);
    const { data } = await store.list('incidents', { sort: 'openedAt:desc', limit });
    return json(res, 200, { data: data ?? [] });
  }

  if (p === '/api/admin/subscriptions' && method === 'GET') {
    const { data } = await store.list('subscriptions', { sort: 'updatedAt:desc', limit: 1000 });
    const { data: orgs } = await store.list('orgs', { limit: 1000 });
    const orgName = new Map((orgs ?? []).map((o) => [String(o.id), o.name]));
    return json(res, 200, { data: (data ?? []).map((s) => ({ ...s, orgName: orgName.get(String(s.orgId)) ?? null })) });
  }

  if (p === '/api/admin/plans' && method === 'GET') {
    const { data } = await store.list('plans', { limit: 50 });
    return json(res, 200, { data: (data ?? []).sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99)) });
  }
  if (p === '/api/admin/plans' && method === 'POST') {
    // Track 2-b: full plans CRUD — admins can add custom tiers beside the 4
    // seeded defaults (and delete ones no active subscription uses).
    const v = validatePlan(await readBody(req));
    if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
    const id = `plan_${crypto.randomBytes(6).toString('hex')}`;
    const created = await store.insert('plans', { id, ...v.value, seededAt: null, createdAt: new Date().toISOString() });
    await adminAudit('admin.plan_created', 'plan', id, { name: v.value.name });
    return json(res, 201, created);
  }
  const planMatch = /^\/api\/admin\/plans\/([^/]+)$/.exec(p);
  if (planMatch && (method === 'PATCH' || method === 'PUT')) {
    const id = decodeURIComponent(planMatch[1]);
    const plan = await store.get('plans', id);
    if (!plan) return err(res, 404, 'NOT_FOUND', 'plan not found');
    const v = validatePlan(await readBody(req), { partial: true });
    if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
    const updated = await store.update('plans', id, { ...v.value, updatedAt: new Date().toISOString() });
    await adminAudit('admin.plan_updated', 'plan', id, { fields: Object.keys(v.value) });
    return json(res, 200, updated);
  }
  if (planMatch && method === 'DELETE') {
    const id = decodeURIComponent(planMatch[1]);
    const plan = await store.get('plans', id);
    if (!plan) return err(res, 404, 'NOT_FOUND', 'plan not found');
    const { data: subs } = await store.list('subscriptions', { filter: eq('planId', id), limit: 500 });
    if ((subs ?? []).some((s) => s.status === 'active')) {
      return err(res, 409, 'PLAN_IN_USE', 'an active subscription uses this plan — move those orgs first or disable the plan instead');
    }
    await store.delete('plans', id);
    await adminAudit('admin.plan_deleted', 'plan', id, { name: plan.name });
    return json(res, 200, { ok: true, deleted: true });
  }

  if (p === '/api/admin/audit' && method === 'GET') {
    const limit = Math.min(Number(q.get('limit') ?? 150) || 150, 500);
    const { data } = await store.list('audit_log', { sort: 'at:desc', limit });
    return json(res, 200, { data: data ?? [] });
  }

  if (p === '/api/admin/broadcast' && method === 'GET') {
    const s = await platformSettings(true);
    return json(res, 200, { broadcast: s.broadcast ?? null, flags: s.flags ?? {} });
  }
  if (p === '/api/admin/broadcast' && method === 'POST') {
    const b = await readBody(req);
    const message = String(b.message ?? '').trim().slice(0, 300);
    const level = ['info', 'warn', 'critical'].includes(String(b.level)) ? String(b.level) : 'info';
    const broadcast = message ? { message, level, at: new Date().toISOString() } : null;
    const s = await savePlatformSettings({ broadcast });
    await adminAudit(broadcast ? 'admin.broadcast_set' : 'admin.broadcast_cleared', 'platform', 'platform', {});
    return json(res, 200, { ok: true, broadcast: s.broadcast ?? null });
  }

  if (p === '/api/admin/flags' && method === 'GET') {
    const s = await platformSettings(true);
    return json(res, 200, { flags: s.flags ?? {} });
  }
  if (p === '/api/admin/flags' && method === 'POST') {
    const b = await readBody(req);
    const cur = (await platformSettings(true)).flags ?? {};
    const flags = { ...cur };
    for (const k of ['signupEnabled', 'maintenanceMode']) if (k in b) flags[k] = b[k] === true;
    const s = await savePlatformSettings({ flags });
    await adminAudit('admin.flags_updated', 'platform', 'platform', { flags });
    return json(res, 200, { ok: true, flags: s.flags ?? {} });
  }

  return err(res, 404, 'NOT_FOUND', 'route not found');
}

// ── billing webhook (G3): signature-hash verified, then transaction re-verified ──
async function handleBillingWebhook(req, res) {
  const expected = process.env.FLW_SECRET_HASH || '';
  const received = String(req.headers['verif-hash'] ?? '');
  if (!expected || received !== expected) {
    log('billing webhook: signature mismatch or FLW_SECRET_HASH not configured — rejected');
    return err(res, 401, 'BAD_SIGNATURE', 'webhook signature verification failed');
  }
  let body;
  try { body = await readBody(req, 131072); } catch (e) { return err(res, 400, 'BAD_JSON', 'invalid webhook payload'); }
  const event = String(body?.['event'] ?? body?.event ?? '');
  const data = body?.data ?? {};
  const txRef = String(data.tx_ref ?? '');
  const txId = data.id;
  log(`billing webhook: event=${event} txRef=${txRef.slice(0, 40)}`);
  if (!txRef || !txId) return json(res, 200, { ok: true, ignored: 'missing tx_ref/id' });
  const { data: invs } = await store.list('invoices', { filter: eq('txRef', txRef), limit: 1 });
  const invoice = invs?.[0];
  if (!invoice) return json(res, 200, { ok: true, ignored: 'unknown tx_ref' });
  if (invoice.status === 'paid') return json(res, 200, { ok: true, already: true });
  const provider = billingProvider(log);
  const verdict = await provider.verifyTransaction(txId);
  if (!verdict.ok || verdict.status !== 'successful') {
    await store.update('invoices', invoice.id, { status: 'failed', error: verdict.error ?? `status ${verdict.status}`, providerTxId: String(txId), updatedAt: new Date().toISOString() });
    return json(res, 200, { ok: true, verified: false });
  }
  if (verdict.amount != null && Number(verdict.amount) < Number(invoice.amount)) {
    await store.update('invoices', invoice.id, { status: 'failed', error: `amount mismatch (${verdict.amount} < ${invoice.amount})`, providerTxId: String(txId), updatedAt: new Date().toISOString() });
    return err(res, 400, 'AMOUNT_MISMATCH', 'paid amount is less than the invoice amount');
  }
  const now = new Date().toISOString();
  const plan = await store.get('plans', invoice.planId).catch(() => null);
  const { data: subs } = await store.list('subscriptions', { filter: eq('orgId', String(invoice.orgId)), limit: 10 });
  const current = (subs ?? []).find((x) => x.status === 'active' || x.status === 'past_due');
  const win = current?.periodEnd && Date.parse(current.periodEnd) > Date.now() && current.planId === invoice.planId
    ? periodWindow(current.periodEnd)  // renewal: extend from the current period end
    : periodWindow(null);
  const subPatch = {
    planId: invoice.planId, planName: invoice.planName ?? plan?.name ?? '', status: 'active',
    amount: invoice.amount, currency: invoice.currency, ...win, autoRenew: true,
    lastInvoiceId: invoice.id, lastPaidAt: now, updatedAt: now,
  };
  const sub = current
    ? await store.update('subscriptions', current.id, subPatch)
    : await store.insert('subscriptions', { orgId: String(invoice.orgId), customerEmail: invoice.customerEmail ?? '', createdAt: now, ...subPatch });
  await store.update('invoices', invoice.id, {
    status: 'paid', paidAt: now, providerTxId: String(txId), providerRef: verdict.raw?.flwRef ?? null,
    periodStart: win.periodStart, periodEnd: win.periodEnd, updatedAt: now,
  });
  await store.update('orgs', String(invoice.orgId), { plan: invoice.planId, updatedAt: now }).catch(() => {});
  await audit(String(invoice.orgId), null, 'billing.payment_confirmed', 'invoice', invoice.id, { number: invoice.number, amount: invoice.amount, currency: invoice.currency, provider: provider.name }).catch(() => {});
  hub.publishIncident(String(invoice.orgId), { kind: 'billing', event: 'subscription.active', plan: sub.planName, periodEnd: sub.periodEnd });
  hub.publishOrgEvent(String(invoice.orgId), { event: 'billing.subscription_active', plan: sub.planName, periodEnd: sub.periodEnd, at: now });
  hub.publishAdmin('billing', { event: 'invoice.paid', invoice: invoice.number, amount: invoice.amount, currency: invoice.currency, plan: sub.planName, at: now });
  // Receipt email (track 2-b): a plain-text receipt goes to the invoice email
  // best-effort — the ledger is the source of truth, the email is a courtesy.
  if (invoice.customerEmail) {
    const smtp = (await import('./notify.mjs')).smtpCredsFromEnv();
    if (smtp.user && smtp.pass) {
      sendEmail({
        ...smtp, to: invoice.customerEmail,
        subject: `[Receipt] Invoice #${invoice.number} — ${invoice.amount} ${invoice.currency} — ${sub.planName}`,
        text: `Thank you — your payment was received.\n\nInvoice: #${invoice.number}\nPlan: ${sub.planName}\nAmount: ${invoice.amount} ${invoice.currency}\nPeriod: ${String(win.periodStart).slice(0, 10)} to ${String(win.periodEnd).slice(0, 10)}\nGateway: ${provider.name}\nTransaction: ${txId}\n\nThe invoice lives in your dashboard under Billing.\n— Uptime Monitor`,
      }).catch(() => {});
    }
  }
  log(`billing webhook: invoice ${invoice.number} paid — subscription active for org ${invoice.orgId}`);
  return json(res, 200, { ok: true, verified: true, invoice: invoice.number });
}

// ── OpenAPI surface (honest, generated from the real routes) ──────────────────
function openApiDoc() {
  const j = (summary, auth, extra = {}) => ({ summary, 'x-auth': auth, ...extra });
  return {
    openapi: '3.0.3',
    info: { title: 'Uptime Monitor API', version: VERSION, description: 'Enterprise uptime monitoring — honest surface of every route this build serves.' },
    servers: [{ url: '/' }],
    paths: {
      '/healthz': { get: j('Self health incl. store reachability', 'public') },
      '/openapi.json': { get: j('This document', 'public') },
      '/auth/signup': { post: j('Create org + owner, sets session cookie', 'public') },
      '/auth/login': { post: j('Login (otp field required when 2FA is enabled)', 'public') },
      '/auth/logout': { post: j('Revoke current session', 'session') },
      '/auth/me': { get: j('Current user, org, storage plane, server info', 'session') },
      '/auth/password': { post: j('Change own password', 'session') },
      '/auth/2fa/setup': { post: j('Generate TOTP secret + otpauth URI + QR SVG', 'session') },
      '/auth/2fa/enable': { post: j('Confirm 2FA with a code', 'session') },
      '/auth/2fa/disable': { post: j('Disable 2FA with a code', 'session') },
      '/auth/sessions': { get: j('List own sessions', 'session') },
      '/auth/sessions/{id}': { delete: j('Revoke a session (own, or any in org for admins)', 'session') },
      '/api/monitors': {
        get: j('List monitors (org-scoped; ?group=&tag=)', 'session'),
        post: j('Create monitor (admin)', 'session'),
      },
      '/api/monitors/{id}': {
        get: j('Monitor detail: probes, incidents, 30d SLA', 'session'),
        patch: j('Update monitor (admin)', 'session'),
        delete: j('Delete monitor (admin)', 'session'),
      },
      '/api/monitors/{id}/sla': { get: j('Uptime % + p50/p90/p99 over ?days=30|60|90', 'session') },
      '/api/monitors/{id}/probes': { get: j('Recent persisted probe results', 'session') },
      '/api/incidents': { get: j('Incidents (?status=&monitorId=&limit=)', 'session') },
      '/api/incidents/{id}/ack': { post: j('Acknowledge incident (admin)', 'session') },
      '/api/channels': { get: j('List alert channels', 'session'), post: j('Create channel (admin)', 'session') },
      '/api/channels/{id}': { patch: j('Update channel (admin)', 'session'), delete: j('Delete channel (admin)', 'session') },
      '/api/channels/{id}/test': { post: j('Send a test alert through the channel', 'session') },
      '/api/deliveries': { get: j('Alert delivery log (?channelId=&limit=)', 'session') },
      '/api/status-pages': { get: j('List status pages', 'session'), post: j('Create status page (admin)', 'session') },
      '/api/status-pages/{id}': { patch: j('Update status page (admin)', 'session'), delete: j('Delete status page (admin)', 'session') },
      '/status/{slug}': { get: j('Public live status page (HTML)', 'public') },
      '/status/{slug}/api': { get: j('Public status page JSON', 'public') },
      '/status/{slug}/rt': { get: j('Public SSE stream for the status page', 'public') },
      '/api/maintenance': { get: j('List maintenance windows', 'session'), post: j('Create weekly maintenance window (admin)', 'session') },
      '/api/maintenance/{id}': { patch: j('Update window (admin)', 'session'), delete: j('Delete window (admin)', 'session') },
      '/api/audit': { get: j('Audit log (admin)', 'session') },
      '/api/keys': { get: j('List API keys (admin)', 'session'), post: j('Create API key — the full key is returned once (admin)', 'session') },
      '/api/keys/{id}': { delete: j('Revoke API key (admin)', 'session') },
      '/api/rt': { get: j('SSE: probe results + incidents for the org', 'session') },
      '/api/v1/monitors': { get: j('Public API v1: monitors (scope read:monitors)', 'api-key') },
      '/api/v1/monitors/{id}': { get: j('Public API v1: monitor detail (read:monitors)', 'api-key') },
      '/api/v1/status': { get: j('Public API v1: overall status (read:status)', 'api-key') },
      '/api/v1/incidents': { get: j('Public API v1: incidents (read:incidents)', 'api-key') },
      '/badge/{monitorId}.svg': { get: j('Public SVG uptime badge', 'public') },
      '/heartbeat/{token}': { post: j('Inbound heartbeat (dead-man switch)', 'public') },
      '/echo': { post: j('Debug echo — returns method/headers/body (webhook receiver for tests)', 'public') },
      '/kiosk': { get: j('Full-screen NOC wall (HTML, session)', 'session') },
      '/api/org': { patch: j('Update own org (name, onboarded flag) (admin)', 'session') },
      '/api/team': { get: j('List org team members', 'session'), post: j('Invite a team member (admin)', 'session') },
      '/api/team/{id}': { patch: j('Change member role (admin)', 'session'), delete: j('Remove team member (admin)', 'session') },
      '/api/incidents/{id}/updates': { post: j('Post a status-page incident update (admin)', 'session') },
      '/api/incidents/{id}/postmortem': { patch: j('Save incident post-mortem (admin)', 'session') },
      '/api/billing': { get: j('Subscription, plan catalog and invoices', 'session') },
      '/api/billing/checkout': { post: j('Start checkout for a plan (admin) — returns gateway link', 'session') },
      '/api/billing/cancel': { post: j('Cancel auto-renewal (admin)', 'session') },
      '/api/export/monitors.csv': { get: j('Export monitors as CSV', 'session') },
      '/api/export/incidents.csv': { get: j('Export incidents as CSV', 'session') },
      '/api/export/incidents.json': { get: j('Export incidents as JSON', 'session') },
      '/api/export/monitors/{id}/probes.csv': { get: j('Export 90-day probe history as CSV', 'session') },
      '/api/public/plans': { get: j('Public plan catalog (marketing/pricing)', 'public') },
      '/api/public/demo': { get: j('Live platform self-status for the marketing demo widget', 'public') },
      '/billing/webhook': { post: j('Payment gateway webhook (signature-hash verified)', 'public') },
      '/billing/return': { get: j('Checkout return page', 'public') },
      '/status/{slug}/subscribe': { post: j('Subscribe an email to status updates', 'public') },
      '/admin': { get: j('Platform admin dashboard (separate env-credentialed auth area)', 'admin') },
      '/admin/session': { post: j('Platform admin sign-in (ADMIN_EMAIL/ADMIN_PASSWORD env)', 'public') },
      '/api/admin/overview': { get: j('Platform-wide counts (admin)', 'admin') },
      '/api/admin/orgs': { get: j('All orgs with approval state (admin)', 'admin') },
      '/api/admin/orgs/{id}/{action}': { post: j('approve|reject|suspend|activate|delete an org (admin)', 'admin') },
      '/api/admin/users': { get: j('All users (admin)', 'admin') },
      '/api/admin/users/{id}/{action}': { post: j('suspend|activate a user (admin)', 'admin') },
      '/api/admin/monitors': { get: j('All monitors across orgs (admin)', 'admin') },
      '/api/admin/incidents': { get: j('All incidents across orgs (admin)', 'admin') },
      '/api/admin/subscriptions': { get: j('All subscriptions (admin)', 'admin') },
      '/api/admin/plans': { get: j('Plan catalog (admin)', 'admin') },
      '/api/admin/plans/{id}': { patch: j('Customize a plan (admin)', 'admin') },
      '/api/admin/audit': { get: j('Platform-wide audit log (admin)', 'admin') },
      '/api/admin/broadcast': { get: j('Current broadcast (admin)', 'admin'), post: j('Set/clear broadcast banner (admin)', 'admin') },
      '/api/admin/flags': { get: j('Feature flags (admin)', 'admin'), post: j('Toggle feature flags (admin)', 'admin') },
    },
  };
}

// ── bootstrap + retention ─────────────────────────────────────────────────────
async function bootstrap() {
  try {
    if ((await auth.userCount()) === 0 && process.env.UPTIME_ADMIN_EMAIL && process.env.UPTIME_ADMIN_PASSWORD) {
      const { org, user } = await auth.createOrgWithOwner({
        orgName: process.env.UPTIME_ADMIN_ORG || 'Owner Org',
        email: process.env.UPTIME_ADMIN_EMAIL,
        password: process.env.UPTIME_ADMIN_PASSWORD,
        name: 'Owner',
        approval: 'active',
      });
      log(`bootstrap: admin owner created for org "${org.name}" (${user.email}) from UPTIME_ADMIN_* env`);
    }
    // Legacy orgs (pre-approval era) are grandfathered as active — no regression.
    {
      const { data: legacy } = await store.list('orgs', { limit: 1000 });
      for (const o of legacy ?? []) {
        if (!('approval' in o)) await store.update('orgs', o.id, { approval: 'active', approvedAt: o.approvedAt ?? new Date().toISOString() }).catch(() => {});
      }
    }
    await seedPlans(store, log);
    if (process.env.UPTIME_SEED_DEMO === '1') {
      const { data: orgs } = await store.list('orgs', { limit: 1 });
      const org = orgs?.[0];
      if (org) {
        const { data: existing } = await store.list('monitors', { filter: eq('orgId', String(org.id)), limit: 1 });
        if (!existing?.length) {
          const now = new Date().toISOString();
          const seeds = [
            { name: 'Albir Mail', type: 'http', url: 'https://mail.albir.top', intervalSec: 60 },
            { name: 'BirrMail API', type: 'http', url: 'https://birrmail-api.hostless.app/health', intervalSec: 60, expectMin: 200, expectMax: 299 },
            { name: 'AIRouter Fleet', type: 'http', url: 'https://airouter-fleet-pair.pages.dev', intervalSec: 60 },
          ];
          for (const s of seeds) {
            const saved = await store.insert('monitors', { ...s, orgId: String(org.id), createdAt: now, updatedAt: now, tags: ['seed'], enabled: true, paused: false, lastOk: null });
            engine.setMonitor(saved);
          }
          log(`bootstrap: seeded ${seeds.length} demo monitors into org "${org.name}" (UPTIME_SEED_DEMO=1)`);
        }
      }
    }
    const { data: mons } = await store.list('monitors', { limit: 1000 });
    for (const m of mons ?? []) engine.setMonitor(m);
    log(`bootstrap: ${mons?.length ?? 0} monitors scheduled`);
  } catch (e) {
    log(`bootstrap deferred: ${String(e).slice(0, 140)}`);
  }
}

const purgeTimer = setInterval(() => {
  store.purgeRetention?.({
    probeKeepDays: PROBE_KEEP_DAYS,
    probeKeepPerMonitor: PROBE_KEEP_PER_MONITOR,
    deliveryKeepDays: PROBE_KEEP_DAYS,
    auditKeepDays: 365,
  }).catch((e) => log(`retention purge failed: ${String(e).slice(0, 120)}`));
}, 600000);
purgeTimer.unref?.();

// ── auto-renewal + past-due sweep (G3): honest states, no silent service cuts ──
const renewalTimer = setInterval(() => {
  (async () => {
    const now = Date.now();
    const { data: subs } = await store.list('subscriptions', { limit: 1000 });
    for (const s of subs ?? []) {
      const end = s.periodEnd ? Date.parse(s.periodEnd) : 0;
      if (!end) continue;
      if (s.status === 'active' && s.autoRenew !== false && end - now < 48 * 3600000 && end > now) {
        // renewal due within 48h: raise a renewal invoice (kind renewal) with a fresh link.
        // A scheduled downgrade (pendingPlanId, track 2-b) takes effect here:
        // the renewal invoice is raised for the PENDING plan and the pending
        // marker is consumed, so the next period bills the cheaper tier.
        const targetPlan = (s.pendingPlanId ? await store.get('plans', s.pendingPlanId).catch(() => null) : null)
          ?? await store.get('plans', s.planId).catch(() => null);
        const plan = targetPlan;
        if (!plan || Number(plan.priceMonthly ?? 0) === 0) continue;
        if (s.pendingPlanId && s.pendingPlanId !== s.planId) {
          await store.update('subscriptions', s.id, { planId: plan.id, planName: plan.name, pendingPlanId: null, pendingPlanName: null, updatedAt: new Date().toISOString() }).catch(() => {});
          log(`billing: scheduled downgrade applied for org ${s.orgId} — next period bills ${plan.name}`);
        }
        const { data: dup } = await store.list('invoices', { filter: and(eq('orgId', String(s.orgId)), eq('status', 'due')), limit: 20 }).catch(() => ({ data: [] }));
        if ((dup ?? []).some((i) => i.planId === s.planId && i.kind === 'renewal')) continue;
        const invoice = await store.insert('invoices', {
          orgId: String(s.orgId), number: await nextInvoiceNumber(store), planId: plan.id, planName: plan.name,
          amount: plan.priceMonthly, currency: plan.currency ?? 'USD', status: 'due', kind: 'renewal',
          provider: billingProvider(log).name, txRef: `renew_${plan.id}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
          createdAt: new Date().toISOString(), periodStart: s.periodStart ?? new Date(now).toISOString(), periodEnd: s.periodEnd,
          customerEmail: s.customerEmail ?? '',
        });
        const origin = process.env.UPTIME_PUBLIC_BASE_URL?.replace(/\/$/, '') || '';
        const pay = await billingProvider(log).createPayment({
          txRef: invoice.txRef, amount: invoice.amount, currency: invoice.currency,
          redirectUrl: origin ? `${origin}/billing/return` : undefined, customer: { email: invoice.customerEmail },
          title: `Uptime Monitor — ${plan.name} renewal`, description: 'Monthly renewal',
        }).catch((e) => ({ ok: false, error: String(e?.message ?? e).slice(0, 160) }));
        await store.update('invoices', invoice.id, { link: pay.link ?? null, error: pay.error ?? null, updatedAt: new Date().toISOString() });
        log(`billing: renewal invoice ${invoice.number} raised for org ${s.orgId} (link ${pay.ok ? 'created' : 'failed'})`);
      }
      if (s.status === 'active' && end < now) {
        await store.update('subscriptions', s.id, { status: s.autoRenew === false ? 'expired' : 'past_due', updatedAt: new Date().toISOString() });
        log(`billing: subscription for org ${s.orgId} is ${s.autoRenew === false ? 'expired' : 'past_due'} (period ended ${s.periodEnd})`);
      }
    }
  })().catch((e) => log(`renewal sweep failed: ${String(e).slice(0, 140)}`));
}, 6 * 3600000);
renewalTimer.unref?.();

// ── weekly executive digest (track 2-b): opt-in Monday summary per org ────────
// Orgs that flip the toggle in Settings receive a plain-text digest every
// Monday: monitor fleet state, rolling 24h uptime per monitor, incidents
// opened/resolved in the last 7 days, and the current plan. Honest data from
// the store only; best-effort email (no SMTP configured = skipped with a log).
const digestTimer = setInterval(() => {
  (async () => {
    const now = new Date();
    if (now.getDay() !== 1) return; // Mondays only
    const { data: orgs } = await store.list('orgs', { filter: eq('digestWeekly', true), limit: 1000 }).catch(() => ({ data: [] }));
    const smtp = (await import('./notify.mjs')).smtpCredsFromEnv();
    if (!smtp.user || !smtp.pass) return;
    for (const o of orgs ?? []) {
      const last = o.digestLastSentAt ? Date.parse(o.digestLastSentAt) : 0;
      if (Date.now() - last < 6 * 86400000) continue;
      try {
        const { data: mons } = await store.list('monitors', { filter: eq('orgId', String(o.id)), limit: 500 });
        const { data: incs } = await store.list('incidents', { filter: eq('orgId', String(o.id)), sort: 'openedAt:desc', limit: 200 });
        const since = Date.now() - 7 * 86400000;
        const recent = (incs ?? []).filter((i) => Date.parse(i.openedAt ?? 0) >= since);
        const stats = await stats24h(o.id).catch(() => new Map());
        const rows = (mons ?? []).map((m) => {
          const s = stats.get(String(m.id));
          const pct = s && s.total ? Math.round((s.ok / s.total) * 1000) / 10 : null;
          return `${m.paused === true ? '[paused] ' : ''}${m.name}: ${m.lastOk === true ? 'up' : m.lastOk === false ? 'DOWN' : 'unknown'}${pct != null ? ` — ${pct}% (24h)` : ''}`;
        });
        const owner = (await store.list('users', { filter: and(eq('orgId', String(o.id)), eq('role', 'owner')), limit: 1 })).data?.[0];
        const activeSub = (await store.list('subscriptions', { filter: and(eq('orgId', String(o.id)), eq('status', 'active')), limit: 1 })).data?.[0];
        if (!owner?.email) continue;
        const text = [
          `Weekly reliability digest for "${o.name}" — week of ${String(now).slice(0, 10)}`,
          '',
          `Monitors: ${(mons ?? []).length} total, ${(mons ?? []).filter((m) => m.lastOk === false).length} down right now`,
          ...(rows.length ? ['', 'Per-monitor rolling 24h uptime:', ...rows] : []),
          '',
          `Incidents last 7 days: ${recent.length} opened, ${recent.filter((i) => i.status === 'resolved').length} resolved`,
          ...(recent.slice(0, 10).map((i) => `  - ${i.monitorName}: ${i.status} since ${String(i.openedAt).slice(0, 16).replace('T', ' ')} — ${String(i.cause ?? i.summary ?? '').slice(0, 90)}`)),
          '',
          `Plan: ${activeSub?.planName ?? o.plan ?? 'none'}`,
          '',
          `Manage digests in Settings: ${process.env.UPTIME_PUBLIC_BASE_URL || ''}/app#/settings`,
          '— Uptime Monitor',
        ].join('\n');
        await sendEmail({ ...smtp, to: owner.email, subject: `[Digest] Weekly reliability summary — ${o.name}`, text });
        await store.update('orgs', o.id, { digestLastSentAt: new Date().toISOString() }).catch(() => {});
        log(`digest: weekly summary emailed to ${owner.email} for org ${o.id}`);
      } catch (e) { log(`digest for org ${o.id} failed: ${String(e).slice(0, 140)}`); }
    }
  })().catch((e) => log(`digest sweep failed: ${String(e).slice(0, 140)}`));
}, 6 * 3600000);
digestTimer.unref?.();

server.listen(PORT, HOST, () => {
  log(`listening on http://${HOST}:${PORT} (v${VERSION}, node ${process.version})`);
  log(`memory budget: ${JSON.stringify(process.memoryUsage().rss)} rss`);
  engine.start(); // heartbeat dead-man watcher (timers tick independently)
  bootstrap();
});
