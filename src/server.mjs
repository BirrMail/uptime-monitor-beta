// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — enterprise server (22 Rojab 1448 AH). Zero-dep node:http.
// Auth (orgs/users/sessions, scrypt, TOTP 2FA), monitors full CRUD, SLA
// percentiles, alert channels (email/webhook+HMAC/telegram), incidents with
// flapping suppression, maintenance windows, public status pages (SSE live),
// SVG badges, public API v1 with scoped keys + rate limiting, realtime SSE,
// audit log, heartbeat dead-man switch inbound, kiosk NOC wall, /healthz,
// /openapi.json. White-light-first enterprise dashboard served from src/ui.mjs.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { dataPlane, eq, and, gte } from './store.mjs';
import { createAuthService, hashPassword, verifyPassword, sha256hex, SESSION_COOKIE, SESSION_TTL_DAYS, roleAtLeast, protectSecret, revealSecret } from './auth.mjs';
import { generateTotpSecret, verifyTotp, otpauthUri } from './totp.mjs';
import { qrSvg } from './qr.mjs';
import { createProbeEngine } from './monitor.mjs';
import { createIncidentEngine } from './incidents.mjs';
import { createAlertRouter } from './alerts.mjs';
import { validateMonitor, validateChannel, validateStatusPage, validateMaintenance, validateApiKey } from './validate.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const VERSION = '0.6.0';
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
const ui = await import('./ui.mjs');

// ── services ──────────────────────────────────────────────────────────────────
const store = await dataPlane(log);
const auth = createAuthService({ store, log });
const alerts = createAlertRouter({ store, log });
const incidents = createIncidentEngine({ store, alerts, log });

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
const statsCache = new Map(); // orgId -> { at, map }
function bustStats(orgId) { statsCache.delete(String(orgId)); }
async function stats24h(orgId) {
  const key = String(orgId);
  const c = statsCache.get(key);
  if (c && Date.now() - c.at < 30000) return c.map;
  const since = new Date(Date.now() - 86400000).toISOString();
  const map = await store.probeStats(orgId, since).catch(() => new Map());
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
    const upd = await store.update('monitors', m.id, {
      lastOk: r.ok === true, lastLatencyMs: r.latencyMs ?? 0, lastError: r.ok ? null : (r.error ?? 'failed'),
      lastAt: r.at, lastStatus: r.status ?? null,
      ssl: r.meta?.daysLeft != null ? { daysLeft: r.meta.daysLeft, expiresAt: r.meta.expiresAt, issuer: r.meta.issuer, subject: r.meta.subject, checkedAt: r.at } : (m.ssl ?? null),
    }).catch(() => null);
    if (upd) engine.setMonitor(upd);
    await incidents.handleResult(upd ?? m, r).catch((e) => log(`incident engine: ${String(e).slice(0, 120)}`));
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
    sslMinDaysLeft: m.sslMinDaysLeft ?? null, dnsRecordType: m.dnsRecordType ?? null, dnsExpectedValues: m.dnsExpectedValues ?? [],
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
    if (p === '/assets/app.css') return res.writeHead(200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'no-cache' }).end(APP_CSS);
    if (p === '/assets/app.js') return res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-cache' }).end(APP_JS);
    if (p === '/assets/status.js') return res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-cache' }).end(STATUS_JS);
    if (p === '/assets/kiosk.js') return res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-cache' }).end(KIOSK_JS);

    // ── public, no-auth endpoints ──
    if (p === '/healthz') {
      let storeOk = false; let storeErr = null;
      try { await Promise.race([store.list('orgs', { limit: 1 }), new Promise((_, rej) => setTimeout(() => rej(new Error('store timeout')), 3000))]); storeOk = true; }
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
    if (p.startsWith('/badge/')) return await handleBadge(req, res, decodeURIComponent(p.slice('/badge/'.length).replace(/\.svg$/, '')));
    if (p.startsWith('/heartbeat/')) return await handleHeartbeat(req, res, decodeURIComponent(p.slice('/heartbeat/'.length)));
    if (p === '/echo' || p === '/echo/') return await handleEcho(req, res);
    if (p.startsWith('/status/')) return await handleStatusPage(req, res, url);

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
    if (p === '/' || p === '/index.html') return html(res, 200, ui.appHtml(APP_CSS, APP_JS));
    if (p === '/kiosk') return html(res, 200, ui.kioskHtml(APP_CSS, KIOSK_JS));
    return html(res, 404, ui.notFoundHtml(APP_CSS));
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
    const { orgName, name, email, password } = b;
    if (!String(orgName ?? '').trim()) return err(res, 400, 'VALIDATION', 'orgName is required');
    const { org, user } = await auth.createOrgWithOwner({ orgName, name, email, password });
    const { token } = await auth.createSession(user, { ua: req.headers['user-agent'] ?? '', ip });
    setSessionCookie(res, token, req);
    return json(res, 201, { user: publicUser(user), org: { id: org.id, name: org.name } });
  }

  if (path === '/auth/login' && req.method === 'POST') {
    if (!authRateLimit(`login:${ip}:${String(b.email ?? '').toLowerCase()}`, 10, 300000)) return err(res, 429, 'RATE_LIMITED', 'too many attempts; wait five minutes');
    const user = await auth.findUserByEmail(b.email);
    if (!user || !verifyPassword(b.password, user.passwordHash)) {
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
    const { token } = await auth.createSession(user, { ua: req.headers['user-agent'] ?? '', ip });
    await store.update('users', user.id, { lastLoginAt: new Date().toISOString() }).catch(() => {});
    setSessionCookie(res, token, req);
    await audit(user.orgId, user, 'auth.login', 'user', user.id, { ip: ip.slice(0, 60) });
    const org = await store.get('orgs', user.orgId);
    return json(res, 200, { user: publicUser(user), org: org ? { id: org.id, name: org.name } : null });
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
    return json(res, 200, {
      user: publicUser(user),
      org: s.org ? { id: s.org.id, name: s.org.name } : null,
      store: { provider: store.__provider ?? 'unknown', memory: store.__memory === true },
      server: { version: VERSION, uptimeSec: Math.round((Date.now() - startedAt) / 1000), engine: engineStats },
    });
  }

  if (path === '/auth/password' && req.method === 'POST') {
    if (!verifyPassword(b.current, user.passwordHash)) return err(res, 401, 'BAD_CREDENTIALS', 'current password is incorrect');
    if (String(b.next ?? '').length < 8) return err(res, 400, 'WEAK_PASSWORD', 'new password must be at least 8 characters');
    await store.update('users', user.id, { passwordHash: hashPassword(b.next), updatedAt: new Date().toISOString() });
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
    await audit(user.orgId, user, 'auth.2fa_enabled', 'user', user.id, {});
    return json(res, 200, { ok: true });
  }

  if (path === '/auth/2fa/disable' && req.method === 'POST') {
    if (user.totp?.enabled !== true) return err(res, 400, 'NOT_ENABLED', 'two-factor is not enabled');
    const secret = revealSecret(user.totp.secret);
    if (!verifyTotp(secret, b.code)) return err(res, 401, 'BAD_OTP', 'invalid two-factor code');
    await store.update('users', user.id, { totp: { enabled: false, secret: null, pendingSecret: null } });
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
    const v = validateMonitor(await readBody(req), { partial: false });
    if (!v.ok) return err(res, 400, 'VALIDATION', v.errors.join('; '));
    const now = new Date().toISOString();
    const doc = { ...v.value, orgId, createdAt: now, updatedAt: now, lastOk: null, lastLatencyMs: null, lastError: null, lastAt: null, lastStatus: null, ssl: null, heartbeatLastAt: null };
    const saved = await store.insert('monitors', doc);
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

// ── public status page surface ────────────────────────────────────────────────
async function statusPagePayload(slug, orgIdFilter = null) {
  const { data: pages } = await store.list('status_pages', { filter: eq('slug', String(slug)), limit: 1 });
  const page = pages?.[0];
  if (!page) return null;
  if (orgIdFilter && String(page.orgId) !== String(orgIdFilter)) return null;
  const { data: mons } = await store.list('monitors', { filter: eq('orgId', String(page.orgId)), limit: 500 });
  const ids = new Set((page.monitorIds ?? []).map(String));
  const selected = (mons ?? []).filter((mo) => ids.size === 0 ? true : ids.has(String(mo.id)));
  const monitors = selected.map((mo) => {
    const ring = engine.getRing(mo.id).slice(-30);
    const status = mo.paused === true || mo.enabled === false ? 'paused' : (mo.lastOk === true ? 'up' : mo.lastOk === false ? 'down' : 'unknown');
    return {
      id: mo.id, name: mo.name, type: mo.type, groupName: mo.groupName ?? '', status,
      lastLatencyMs: mo.lastLatencyMs ?? null, lastAt: mo.lastAt ?? null,
      buckets: ring.map((r) => (r.ok ? 'up' : 'down')),
    };
  });
  const active = monitors.filter((x) => x.status !== 'paused');
  const overall = active.length === 0 ? 'unknown' : active.some((x) => x.status === 'down') ? 'outage' : active.every((x) => x.status === 'up') ? 'operational' : 'degraded';
  return {
    page: { name: page.name, slug: page.slug, message: page.customMessage ?? '' },
    overall, monitors, at: new Date().toISOString(),
  };
}

async function handleStatusPage(req, res, url) {
  const rest = url.pathname.slice('/status/'.length);
  const [slug, sub] = rest.split('/');
  if (!slug) return html(res, 404, ui.notFoundHtml(APP_CSS));
  if (sub === 'api' && req.method === 'GET') {
    const payload = await statusPagePayload(decodeURIComponent(slug));
    if (!payload) return err(res, 404, 'NOT_FOUND', 'status page not found');
    return json(res, 200, payload);
  }
  if (sub === 'rt' && req.method === 'GET') {
    const payload = await statusPagePayload(decodeURIComponent(slug));
    if (!payload) return err(res, 404, 'NOT_FOUND', 'status page not found');
    sseInit(res);
    const client = { res, orgId: String(payload.page.orgId ?? ''), slug: decodeURIComponent(slug), monitorIds: payload.monitors.map((x) => x.id), hb: null };
    hub.add(client);
    sseSend(res, 'snapshot', payload);
    client.hb = setInterval(() => { try { res.write(':hb\n\n'); } catch { hub.remove(client); } }, 15000);
    req.on('close', () => hub.remove(client));
    return undefined;
  }
  if (!sub && req.method === 'GET') {
    const payload = await statusPagePayload(decodeURIComponent(slug));
    if (!payload) return html(res, 404, ui.notFoundHtml(APP_CSS));
    return html(res, 200, ui.statusPageHtml(APP_CSS, STATUS_JS));
  }
  return err(res, 404, 'NOT_FOUND', 'route not found');
}

// ── badge SVG ─────────────────────────────────────────────────────────────────
async function handleBadge(req, res, monitorId) {
  const m = await store.get('monitors', monitorId);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let label = 'monitor', value = 'unknown', color = '#64748b';
  if (!m) { label = 'uptime'; value = 'not found'; }
  else {
    label = m.name;
    if (m.paused === true || m.enabled === false) { value = 'paused'; color = '#64748b'; }
    else if (m.lastOk === true) { value = 'up'; color = '#16a34a'; }
    else if (m.lastOk === false) { value = 'down'; color = '#dc2626'; }
    const stats = await stats24h(m.orgId).catch(() => new Map());
    const s = stats.get(String(m.id));
    if (s && s.total) value += ` ${Math.round((s.ok / s.total) * 1000) / 10}%`;
    label = label.slice(0, 24);
  }
  const labelW = 8 + label.length * 6.4;
  const valueW = 8 + value.length * 6.4;
  const width = Math.ceil(labelW + valueW);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${esc(label)}: ${esc(value)}">` +
    `<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>` +
    `<clipPath id="r"><rect width="${width}" height="20" rx="3" fill="#fff"/></clipPath>` +
    `<g clip-path="url(#r)"><rect width="${labelW}" height="20" fill="#14532d"/><rect x="${labelW}" width="${valueW}" height="20" fill="${color}"/><rect width="${width}" height="20" fill="url(#s)"/></g>` +
    `<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">` +
    `<text x="${labelW / 2}" y="14">${esc(label)}</text><text x="${labelW + valueW / 2}" y="14">${esc(value)}</text></g></svg>`;
  res.writeHead(200, { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'public, max-age=60', 'x-content-type-options': 'nosniff' });
  res.end(svg);
}

// ── heartbeat inbound (dead-man switch) ───────────────────────────────────────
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
      });
      log(`bootstrap: admin owner created for org "${org.name}" (${user.email}) from UPTIME_ADMIN_* env`);
    }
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

server.listen(PORT, HOST, () => {
  log(`listening on http://${HOST}:${PORT} (v${VERSION}, node ${process.version})`);
  log(`memory budget: ${JSON.stringify(process.memoryUsage().rss)} rss`);
  engine.start(); // heartbeat dead-man watcher (timers tick independently)
  bootstrap();
});
