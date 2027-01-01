// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — input validation and normalization (22 Rojab 1448 AH).
// Honest errors with stable codes; every accepted field is whitelisted and
// bounded so nothing unbounded reaches the store or the probe engine.
import crypto from 'node:crypto';

const MONITOR_TYPES = ['http', 'keyword', 'tcp', 'ssl', 'dns', 'heartbeat', 'domain'];
const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS'];

function str(v, max = 200) { return v === undefined || v === null ? undefined : String(v).slice(0, max); }
function bool(v) { return v === undefined || v === null ? undefined : (v === true || v === 'true' || v === 1 || v === '1'); }
function num(v) { const n = Number(v); return Number.isFinite(n) ? n : undefined; }

function fail(errors, msg) { errors.push(msg); }

export function validateMonitor(input, { partial = false } = {}) {
  const errors = [];
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(input ?? {}, k);
  const req = (k) => !partial || has(k);

  if (req('name') && !String(input.name ?? '').trim()) fail(errors, 'name is required');
  else if (has('name')) out.name = String(input.name).trim().slice(0, 120);

  // partial PATCHes usually omit type — keep it undefined instead of crashing
  const type = has('type') ? String(input.type ?? '').trim().toLowerCase() : (partial ? undefined : 'http');
  if (type !== undefined && !MONITOR_TYPES.includes(type)) fail(errors, `type must be one of ${MONITOR_TYPES.join(', ')}`);
  else if (type !== undefined) out.type = type;
  const t = out.type;

  if (has('url') || (!partial && (t === 'http' || t === 'keyword'))) {
    let url = String(input.url ?? '').trim();
    if (url) {
      if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
      try { const u = new URL(url); if (!['http:', 'https:'].includes(u.protocol)) throw new Error('bad protocol'); url = u.toString(); }
      catch { fail(errors, 'url must be a valid http(s) URL'); url = undefined; }
    }
    if ((!partial && (t === 'http' || t === 'keyword')) && !url) fail(errors, 'url is required for http/keyword monitors');
    if (url) out.url = url.slice(0, 2000);
  }
  if (has('host') || (!partial && ['tcp', 'ssl', 'dns', 'domain'].includes(t))) {
    let host = String(input.host ?? '').trim();
    if (host) host = host.replace(/^[a-z]+:\/\//i, '').split('/')[0].split(':')[0];
    if ((!partial && ['tcp', 'ssl', 'dns', 'domain'].includes(t)) && !host) fail(errors, `host is required for ${t} monitors`);
    if (host) out.host = host.slice(0, 253);
  }
  if (has('port')) {
    const p = num(input.port);
    if (p !== undefined && (p < 1 || p > 65535)) fail(errors, 'port must be 1-65535');
    else if (p !== undefined) out.port = Math.round(p);
  }
  if (has('method')) {
    const meth = String(input.method ?? 'GET').toUpperCase();
    if (!HTTP_METHODS.includes(meth)) fail(errors, `method must be one of ${HTTP_METHODS.join(', ')}`);
    else out.method = meth;
  }
  if (has('headers')) {
    if (input.headers === undefined || input.headers === null || input.headers === '') out.headers = {};
    else if (typeof input.headers === 'string') {
      const parsed = {};
      for (const line of String(input.headers).split('\n')) {
        const idx = line.indexOf(':');
        if (idx > 0) parsed[line.slice(0, idx).trim().slice(0, 100)] = line.slice(idx + 1).trim().slice(0, 500);
      }
      out.headers = parsed;
    } else if (typeof input.headers === 'object' && !Array.isArray(input.headers)) {
      const entries = Object.entries(input.headers).slice(0, 20);
      out.headers = Object.fromEntries(entries.map(([k, v]) => [String(k).slice(0, 100), String(v ?? '').slice(0, 500)]));
    } else fail(errors, 'headers must be an object or "Key: value" lines');
  }
  if (has('body')) out.body = str(input.body, 8192) ?? null;
  if (has('keyword')) out.keyword = str(input.keyword, 500) ?? '';
  if ((!partial && t === 'keyword') && !out.keyword) fail(errors, 'keyword is required for keyword monitors');
  if (has('keywordInverted')) out.keywordInverted = bool(input.keywordInverted) ?? false;
  if (has('expectMin') || has('expectMax')) {
    const min = num(input.expectMin) ?? 200, max = num(input.expectMax) ?? 299;
    if (min < 100 || max > 599 || min > max) fail(errors, 'expected status range must satisfy 100 <= min <= max <= 599');
    else { out.expectMin = Math.round(min); out.expectMax = Math.round(max); }
  }
  if (has('expectedStatus')) {
    // convenience: 200 | '200-299'
    const raw = String(input.expectedStatus ?? '').trim();
    const m = /^(\d{3})(?:\s*-\s*(\d{3}))?$/.exec(raw);
    if (m) { out.expectMin = Number(m[1]); out.expectMax = Number(m[2] ?? m[1]); }
    else if (raw) fail(errors, 'expectedStatus must look like 200 or 200-299');
  }
  if (has('intervalSec')) {
    const n = num(input.intervalSec) ?? 60;
    if (n < 10 || n > 86400) fail(errors, 'intervalSec must be 10-86400');
    else out.intervalSec = Math.round(n);
  }
  if (has('timeoutSec')) {
    const n = num(input.timeoutSec) ?? 10;
    if (n < 1 || n > 60) fail(errors, 'timeoutSec must be 1-60');
    else out.timeoutSec = Math.round(n);
  }
  if (has('maxRetries')) {
    const n = num(input.maxRetries) ?? 0;
    if (n < 0 || n > 3) fail(errors, 'maxRetries must be 0-3');
    else out.maxRetries = Math.round(n);
  }
  if (has('redirectFollow')) out.redirectFollow = bool(input.redirectFollow) ?? true;
  if (has('sslMinDaysLeft')) {
    const n = num(input.sslMinDaysLeft) ?? 21;
    if (n < 1 || n > 365) fail(errors, 'sslMinDaysLeft must be 1-365');
    else out.sslMinDaysLeft = Math.round(n);
  }
  if (has('domainMinDaysLeft')) {
    const n = num(input.domainMinDaysLeft) ?? 30;
    if (n < 1 || n > 365) fail(errors, 'domainMinDaysLeft must be 1-365');
    else out.domainMinDaysLeft = Math.round(n);
  }
  if (has('jsonPath')) {
    const jp = String(input.jsonPath ?? '').trim().slice(0, 120);
    if (jp && !/^[A-Za-z0-9_.\-]+$/.test(jp)) fail(errors, 'jsonPath must be a dot path like data.status (letters, digits, dots, dashes, underscores)');
    else out.jsonPath = jp;
  }
  if (has('jsonExpected')) out.jsonExpected = str(input.jsonExpected, 200) ?? '';
  if (has('dnsRecordType')) {
    const rt = String(input.dnsRecordType ?? 'A').toUpperCase();
    if (!['A', 'AAAA', 'CNAME', 'NS', 'PTR', 'SOA', 'SRV', 'MX', 'TXT'].includes(rt)) fail(errors, 'dnsRecordType not supported');
    else out.dnsRecordType = rt;
  }
  if (has('dnsExpectedValues')) {
    const arr = Array.isArray(input.dnsExpectedValues) ? input.dnsExpectedValues
      : String(input.dnsExpectedValues ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    out.dnsExpectedValues = arr.map((s) => String(s).slice(0, 200)).slice(0, 20);
  }
  if (has('graceSec')) {
    const n = num(input.graceSec) ?? 300;
    if (n < 10 || n > 86400) fail(errors, 'graceSec must be 10-86400');
    else out.graceSec = Math.round(n);
  }
  if (has('tags')) {
    const arr = Array.isArray(input.tags) ? input.tags : String(input.tags ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    out.tags = arr.map((s) => String(s).trim().slice(0, 40)).filter(Boolean).slice(0, 10);
  }
  if (has('groupName')) out.groupName = str(input.groupName, 80) ?? '';
  if (has('slaTargetPct')) {
    const n = num(input.slaTargetPct);
    if (n !== undefined && (n < 0 || n > 100)) fail(errors, 'slaTargetPct must be 0-100');
    else out.slaTargetPct = n === undefined ? null : Math.round(n * 100) / 100;
  }
  if (has('paused')) out.paused = bool(input.paused) ?? false;
  if (has('enabled')) out.enabled = bool(input.enabled) ?? true;

  if (errors.length) return { ok: false, errors };
  if (!partial) {
    if (t === 'tcp' && !out.port) out.port = 80;
    if (t === 'ssl' && !out.port) out.port = 443;
    if (t === 'heartbeat') out.heartbeatToken = `hb_${crypto.randomBytes(16).toString('hex')}`;
    out.expectMin = out.expectMin ?? 200;
    out.expectMax = out.expectMax ?? 299;
    out.intervalSec = out.intervalSec ?? 60;
    out.timeoutSec = out.timeoutSec ?? 10;
    out.maxRetries = out.maxRetries ?? 0;
    out.redirectFollow = out.redirectFollow ?? true;
    out.tags = out.tags ?? [];
    out.groupName = out.groupName ?? '';
    out.paused = out.paused ?? false;
    out.enabled = out.enabled ?? true;
    if (t === 'keyword') out.keyword = out.keyword ?? '';
  }
  return { ok: true, value: out };
}

const CHANNEL_TYPES = ['email', 'webhook', 'telegram', 'slack', 'discord', 'teams'];
export function validateChannel(input, { partial = false } = {}) {
  const errors = [];
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(input ?? {}, k);
  const req = (k) => !partial || has(k);
  if (req('name') && !String(input.name ?? '').trim()) fail(errors, 'name is required');
  else if (has('name')) out.name = String(input.name).trim().slice(0, 80);
  const type = (has('type') ? String(input.type) : (partial ? undefined : undefined))?.toLowerCase();
  if (type !== undefined) {
    if (!CHANNEL_TYPES.includes(type)) fail(errors, `type must be one of ${CHANNEL_TYPES.join(', ')}`);
    else out.type = type;
  }
  const t = out.type;
  if (has('target') || (!partial && t)) {
    const target = String(input.target ?? '').trim();
    if (!target && !partial) fail(errors, 'target is required');
    if (target) {
      if (t === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) fail(errors, 'email channel target must be a valid email');
      if (['webhook', 'slack', 'discord', 'teams'].includes(t) && !/^https?:\/\/.+/i.test(target)) fail(errors, `${t} channel target must be a valid https URL`);
      out.target = target.slice(0, 500);
    }
  }
  if (has('secret')) out.secret = str(input.secret, 200) ?? '';
  if (has('botToken')) out.botToken = str(input.botToken, 200) ?? '';
  if (has('chatId')) out.chatId = str(input.chatId, 100) ?? '';
  if ((!partial && t === 'telegram') && !out.botToken) fail(errors, 'botToken is required for telegram channels');
  if ((!partial && t === 'telegram') && !out.chatId) fail(errors, 'chatId is required for telegram channels');
  for (const k of ['quietStart', 'quietEnd']) {
    if (has(k)) {
      const v = String(input[k] ?? '').trim();
      if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) fail(errors, `${k} must be HH:MM (24h)`);
      else out[k] = v || '';
    }
  }
  if (has('reNotifySec')) {
    // repeat policy (track 2-b): 0 disables; otherwise re-alert an OPEN incident
    // at most this often, per channel, until it resolves.
    const n = num(input.reNotifySec) ?? 0;
    if (n < 0 || n > 86400) fail(errors, 'reNotifySec must be 0-86400 (0 disables re-notification)');
    else out.reNotifySec = Math.round(n);
  }
  if (has('enabled')) out.enabled = bool(input.enabled) ?? true;
  if (errors.length) return { ok: false, errors };
  if (!partial) { out.enabled = out.enabled ?? true; }
  return { ok: true, value: out };
}

export function validateStatusPage(input, { partial = false } = {}) {
  const errors = [];
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(input ?? {}, k);
  if (has('name') || !partial) {
    const name = String(input.name ?? '').trim();
    if (!name) fail(errors, 'name is required');
    else out.name = name.slice(0, 120);
  }
  if (has('slug') || !partial) {
    const slug = String(input.slug ?? (input.name ? input.name : '')).toLowerCase().trim()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    if (!slug) fail(errors, 'slug could not be derived — provide one');
    else if (!/^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/.test(slug)) fail(errors, 'slug must be 3-60 chars: lowercase letters, digits, dashes');
    else out.slug = slug;
  }
  if (has('monitorIds')) {
    const arr = Array.isArray(input.monitorIds) ? input.monitorIds : [];
    out.monitorIds = arr.map((x) => String(x)).slice(0, 200);
  }
  if (has('customMessage')) out.customMessage = String(input.customMessage ?? '').slice(0, 500) ?? '';
  if (errors.length) return { ok: false, errors };
  if (!partial) { out.monitorIds = out.monitorIds ?? []; out.customMessage = out.customMessage ?? ''; }
  return { ok: true, value: out };
}

export function validateMaintenance(input, { partial = false } = {}) {
  const errors = [];
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(input ?? {}, k);
  if (has('name') || !partial) {
    const name = String(input.name ?? '').trim();
    if (!name) fail(errors, 'name is required');
    else out.name = name.slice(0, 120);
  }
  // kind: 'weekly' (recurring weekday window — the classic) or 'once'
  // (explicit start/end ISO datetimes — G15 one-off maintenance).
  const kind = has('kind') ? String(input.kind ?? 'weekly').toLowerCase() : (partial ? undefined : 'weekly');
  if (kind !== undefined && !['weekly', 'once'].includes(kind)) fail(errors, 'kind must be weekly or once');
  else if (kind !== undefined) out.kind = kind;
  const k = out.kind;
  if (has('dayOfWeek') || (!partial && k !== 'once')) {
    const d = Number(input.dayOfWeek);
    if (!Number.isInteger(d) || d < 0 || d > 6) fail(errors, 'dayOfWeek must be 0 (Sunday) to 6 (Saturday)');
    else out.dayOfWeek = d;
  }
  for (const kk of ['startHHMM', 'endHHMM']) {
    if (has(kk) || (!partial && k !== 'once')) {
      const v = String(input[kk] ?? '').trim();
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) fail(errors, `${kk} must be HH:MM (24h)`);
      else out[kk] = v;
    }
  }
  for (const kk of ['startAt', 'endAt']) {
    if (has(kk) || (!partial && k === 'once')) {
      const v = String(input[kk] ?? '').trim();
      const ts = Date.parse(v);
      if (!v || Number.isNaN(ts)) fail(errors, `${kk} must be an ISO datetime`);
      else out[kk] = new Date(ts).toISOString();
    }
  }
  if (!partial && k === 'once' && out.startAt && out.endAt && out.startAt >= out.endAt) fail(errors, 'endAt must be after startAt');
  if (has('monitorIds')) {
    const arr = Array.isArray(input.monitorIds) ? input.monitorIds : [];
    out.monitorIds = arr.map((x) => String(x)).slice(0, 500);
  }
  if (has('note')) out.note = String(input.note ?? '').slice(0, 500) ?? '';
  if (errors.length) return { ok: false, errors };
  if (!partial) { out.monitorIds = out.monitorIds ?? []; out.note = out.note ?? ''; out.kind = out.kind ?? 'weekly'; }
  return { ok: true, value: out };
}

export function validateApiKey(input) {
  const errors = [];
  const SCOPES = ['read:monitors', 'read:status', 'read:incidents'];
  const label = String(input.label ?? '').trim().slice(0, 80);
  let scopes = Array.isArray(input.scopes) ? input.scopes.map(String) : SCOPES;
  if (!scopes.length) scopes = SCOPES;
  const bad = scopes.filter((s) => !SCOPES.includes(s));
  if (bad.length) errors.push(`unknown scopes: ${bad.join(', ')} (allowed: ${SCOPES.join(', ')})`);
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { label, scopes } };
}

// ── UP-1 enterprise additions (22 Rojab 1448 AH) ───────────────────────────

export function validateTeamInvite(input) {
  const errors = [];
  const email = String(input.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(errors, 'email must be a valid address');
  const role = String(input.role ?? 'viewer').toLowerCase();
  if (!['viewer', 'admin'].includes(role)) fail(errors, 'role must be viewer or admin (owner is not assignable)');
  const password = String(input.password ?? '');
  if (password.length < 8) fail(errors, 'password must be at least 8 characters');
  const name = String(input.name ?? '').trim().slice(0, 120);
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { email, role, password, name } };
}

export function validateIncidentUpdate(input) {
  const errors = [];
  const body = String(input.body ?? '').trim();
  if (!body) fail(errors, 'body is required');
  const status = String(input.status ?? 'investigating').toLowerCase();
  if (!['investigating', 'identified', 'monitoring', 'resolved'].includes(status)) {
    fail(errors, 'status must be investigating, identified, monitoring or resolved');
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { body: body.slice(0, 2000), status } };
}

export function validatePostMortem(input) {
  const errors = [];
  const out = {};
  const rootCause = String(input.rootCause ?? '').trim();
  if (!rootCause) fail(errors, 'rootCause is required');
  else out.rootCause = rootCause.slice(0, 4000);
  out.remediation = String(input.remediation ?? '').trim().slice(0, 4000) || '';
  out.summary = String(input.summary ?? '').trim().slice(0, 300) || '';
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: out };
}

export function validateSubscriber(input) {
  const errors = [];
  const email = String(input.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(errors, 'a valid email is required to subscribe');
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { email } };
}

export function validatePlan(input, { partial = false } = {}) {
  const errors = [];
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(input ?? {}, k);
  if (has('name') || !partial) {
    const name = String(input.name ?? '').trim();
    if (!name) fail(errors, 'name is required');
    else out.name = name.slice(0, 80);
  }
  if (has('priceMonthly')) {
    const n = Number(input.priceMonthly);
    if (!Number.isFinite(n) || n < 0 || n > 1000000) fail(errors, 'priceMonthly must be a number >= 0');
    else out.priceMonthly = Math.round(n * 100) / 100;
  }
  if (has('currency')) {
    const c = String(input.currency ?? 'USD').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(c)) fail(errors, 'currency must be a 3-letter ISO code');
    else out.currency = c;
  }
  if (has('maxMonitors')) {
    const n = Number(input.maxMonitors);
    if (!Number.isInteger(n) || n < 1 || n > 100000) fail(errors, 'maxMonitors must be a positive integer');
    else out.maxMonitors = n;
  }
  if (has('minIntervalSec')) {
    const n = Number(input.minIntervalSec);
    if (!Number.isInteger(n) || n < 10 || n > 86400) fail(errors, 'minIntervalSec must be 10-86400');
    else out.minIntervalSec = n;
  }
  if (has('features')) {
    const arr = Array.isArray(input.features) ? input.features : String(input.features ?? '').split('|');
    out.features = arr.map((s) => String(s).trim().slice(0, 120)).filter(Boolean).slice(0, 12);
  }
  if (has('enabled')) out.enabled = bool(input.enabled) ?? true;
  if (has('sortOrder')) {
    const n = Number(input.sortOrder);
    if (!Number.isInteger(n)) fail(errors, 'sortOrder must be an integer');
    else out.sortOrder = n;
  }
  if (errors.length) return { ok: false, errors };
  if (!partial) {
    out.priceMonthly = out.priceMonthly ?? 0;
    out.currency = out.currency ?? 'USD';
    out.maxMonitors = out.maxMonitors ?? 10;
    out.minIntervalSec = out.minIntervalSec ?? 60;
    out.features = out.features ?? [];
    out.enabled = out.enabled ?? true;
  }
  return { ok: true, value: out };
}
