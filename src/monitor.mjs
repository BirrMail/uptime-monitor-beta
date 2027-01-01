// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — enterprise probe engine (22 Rojab 1448 AH).
// Per-monitor scheduler with jitter, bounded concurrency, retries, ring buffers
// of the last results per monitor (memory discipline for the 128MB box), and
// checks: http, keyword, tcp, ssl-expiry, dns records, heartbeat (inbound
// dead-man switch with a miss watcher). No unbounded arrays anywhere.
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';

const clamp = (v, lo, hi) => Math.min(Math.max(Number(v) || lo, lo), hi);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RING_MAX = 40;

export function createProbeEngine({ store, log = () => {}, onProbe, concurrency = 4, hbCheckMs = 20000 } = {}) {
  const timers = new Map();     // monitorId -> timeout handle
  const live = new Map();       // monitorId -> monitor doc (kept fresh via setMonitor)
  const ring = new Map();       // monitorId -> [{ at, ok, latencyMs, status }]
  const busy = new Set();
  const hbMissed = new Set();   // heartbeat monitors currently flagged as missed
  let hbTimer = null;
  const MAXC = clamp(concurrency, 1, 16);
  let active = 0;
  const waiters = [];
  const acquire = () => (active < MAXC ? (active++, Promise.resolve()) : new Promise((res) => waiters.push(res)));
  const release = () => { const w = waiters.shift(); if (w) w(); else active = Math.max(0, active - 1); };

  function pushRing(id, r) {
    const arr = ring.get(id) ?? [];
    arr.push({ at: r.at, ok: r.ok === true, latencyMs: r.latencyMs ?? 0, status: r.status ?? null });
    if (arr.length > RING_MAX) arr.shift();
    ring.set(id, arr);
  }

  // ── individual checks ─────────────────────────────────────────────────────────
  async function runCheck(m, started = Date.now()) {
    const r = { monitorId: String(m.id), at: new Date().toISOString(), ok: false, latencyMs: 0, error: null, status: null, attempts: 1, meta: {} };
    const timeoutMs = clamp(m.timeoutSec ?? 10, 1, 60) * 1000;
    try {
      if (m.type === 'http' || m.type === 'keyword' || !m.type) {
        const ac = new AbortController();
        const t = setTimeout(() => ac.abort(), timeoutMs);
        let res;
        try {
          res = await fetch(m.url, {
            method: String(m.method || 'GET'),
            headers: m.headers && Object.keys(m.headers).length ? m.headers : undefined,
            body: ['POST', 'PUT'].includes(String(m.method)) && m.body ? String(m.body).slice(0, 8192) : undefined,
            redirect: m.redirectFollow === false ? 'manual' : 'follow',
            signal: ac.signal,
          });
        } finally { clearTimeout(t); }
        r.status = res.status;
        r.latencyMs = Date.now() - started;
        const min = Number(m.expectMin ?? 200), max = Number(m.expectMax ?? 299);
        let ok = res.status >= min && res.status <= max;
        if (!ok) r.error = `status ${res.status} outside expected ${min}-${max}`;
        if (ok && (m.keyword || m.type === 'keyword')) {
          const text = await res.text();
          const found = text.includes(String(m.keyword));
          ok = m.keywordInverted ? !found : found;
          if (!ok) r.error = m.keywordInverted ? `keyword "${m.keyword}" found in body (inverted match)` : `keyword "${m.keyword}" not found in body`;
          else if (m.jsonPath) ok = jsonPathAssert(text, m, r);
        } else if (ok && m.jsonPath) {
          const text = await res.text();
          ok = jsonPathAssert(text, m, r);
        }
        r.ok = ok;
      } else if (m.type === 'tcp') {
        r.latencyMs = await new Promise((resolve) => {
          const s = net.connect(Number(m.port), m.host, () => { s.destroy(); resolve(Date.now() - started); });
          s.setTimeout(timeoutMs, () => { s.destroy(); resolve(-1); });
          s.on('error', () => resolve(-1));
        });
        r.ok = r.latencyMs >= 0;
        if (!r.ok) r.error = `tcp connect failed (${m.host}:${m.port})`;
      } else if (m.type === 'ssl') {
        await new Promise((resolve, reject) => {
          const s = tls.connect({ host: m.host, port: Number(m.port) || 443, servername: m.host, rejectUnauthorized: false }, () => {
            try {
              const c = s.getPeerCertificate();
              const daysLeft = Math.ceil((new Date(c.valid_to).getTime() - Date.now()) / 86400000);
              r.meta = {
                daysLeft,
                expiresAt: new Date(c.valid_to).toISOString(),
                issuer: c.issuer?.O || c.issuer?.CN || 'unknown',
                subject: c.subject?.CN || m.host,
              };
              s.destroy();
              resolve();
            } catch (e) { s.destroy(); reject(e); }
          });
          s.setTimeout(timeoutMs, () => { s.destroy(); reject(new Error('ssl connect timeout')); });
          s.on('error', reject);
        });
        r.latencyMs = Date.now() - started;
        const minDays = clamp(m.sslMinDaysLeft ?? 21, 1, 365);
        r.ok = r.meta.daysLeft >= minDays;
        if (!r.ok) r.error = `certificate expires in ${r.meta.daysLeft} days (minimum ${minDays})`;
      } else if (m.type === 'domain') {
        // Domain expiry radar (track 2-b): RDAP over HTTPS (rdap.org redirector
        // routes to the authoritative registry RDAP server). No whois socket,
        // no dependencies — an honest expiry check with a day threshold.
        const ac = new AbortController();
        const t = setTimeout(() => ac.abort(), timeoutMs);
        let j;
        try {
          const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(String(m.host).toLowerCase())}`, {
            headers: { accept: 'application/rdap+json, application/json' }, signal: ac.signal,
          });
          if (!res.ok) throw new Error(`RDAP answered ${res.status}`);
          j = await res.json();
        } finally { clearTimeout(t); }
        r.latencyMs = Date.now() - started;
        const expEvent = (j.events ?? []).find((e) => String(e.eventAction ?? '').toLowerCase() === 'expiration');
        if (!expEvent?.eventDate) throw new Error('RDAP response carried no expiration event');
        const daysLeft = Math.ceil((Date.parse(expEvent.eventDate) - Date.now()) / 86400000);
        const registrar = (j.entities ?? []).find((e) => (e.roles ?? []).includes('registrar'))?.vcardArray?.[1]?.find((f) => f?.[0] === 'fn')?.[3] ?? 'unknown';
        r.meta = { daysLeft, expiresAt: new Date(expEvent.eventDate).toISOString(), registrar: String(registrar).slice(0, 120) };
        const minDays = clamp(m.domainMinDaysLeft ?? 30, 1, 365);
        r.ok = daysLeft >= minDays;
        if (!r.ok) r.error = `domain expires in ${daysLeft} days (minimum ${minDays})`;
      } else if (m.type === 'dns') {
        const type = String(m.dnsRecordType || 'A').toUpperCase();
        const resolver = new dns.Resolver();
        resolver.setTimeout(clamp(timeoutMs, 1000, 30000));
        const startedDns = Date.now();
        const records = await new Promise((resolve, reject) => {
          const done = (err, recs) => { err ? reject(err) : resolve(recs); };
          if (type === 'A') resolver.resolve4(m.host, done);
          else if (type === 'AAAA') resolver.resolve6(m.host, done);
          else if (type === 'CNAME') resolver.resolveCname(m.host, done);
          else if (type === 'NS') resolver.resolveNs(m.host, done);
          else if (type === 'PTR') resolver.resolvePtr(m.host, done);
          else if (type === 'SOA') resolver.resolveSoa(m.host, done);
          else if (type === 'SRV') resolver.resolveSrv(m.host, done);
          else if (type === 'MX') resolver.resolveMx(m.host, done);
          else if (type === 'TXT') resolver.resolveTxt(m.host, done);
          else { reject(new Error(`unsupported dns record type ${type}`)); }
        });
        resolver.cancel();
        r.latencyMs = Date.now() - startedDns;
        const flat = (Array.isArray(records) ? records : [records]).map((x) =>
          typeof x === 'string' ? x : Array.isArray(x) ? x.map(String).join('') : Object.entries(x ?? {}).map(([k, v]) => `${k}:${v}`).join(' '),
        );
        r.meta.records = flat.slice(0, 10);
        const expected = (Array.isArray(m.dnsExpectedValues) ? m.dnsExpectedValues : []).filter(Boolean).map(String);
        const hit = expected.length === 0 || expected.some((e) => flat.some((rec) => rec.toLowerCase().includes(e.toLowerCase())));
        r.ok = flat.length > 0 && hit;
        if (!r.ok) r.error = expected.length ? `dns ${type} records did not match expected values` : `dns ${type} returned no records for ${m.host}`;
      } else {
        throw new Error(`unsupported monitor type: ${m.type}`);
      }
    } catch (e) {
      r.ok = false;
      r.error = String(e?.cause?.message ?? e?.message ?? e).slice(0, 200);
      r.latencyMs = Date.now() - started;
    }
    return r;
  }

  // JSON-path assertion (track 2-b): resolve a dot path (e.g. status.state or
  // items.0.name) inside the response body JSON and compare against the
  // expected substring. Honest failure when the body is not JSON or the path
  // does not resolve.
  function jsonPathAssert(text, m, r) {
    let doc;
    try { doc = JSON.parse(text.slice(0, 131072)); } catch {
      const brace = text.indexOf('{'); const bracket = text.indexOf('[');
      const at = brace === -1 ? bracket : bracket === -1 ? brace : Math.min(brace, bracket);
      try { doc = JSON.parse(text.slice(at, at + 131072)); } catch { r.error = 'jsonPath assertion: response body is not JSON'; return false; }
    }
    let cur = doc;
    for (const seg of String(m.jsonPath).split('.').filter(Boolean)) {
      if (cur == null || !(seg in Object(cur))) { r.error = `jsonPath "${m.jsonPath}" did not resolve (missing "${seg}")`; return false; }
      cur = cur[seg];
    }
    const got = cur == null ? '' : String(cur);
    if (m.jsonExpected) {
      if (!got.toLowerCase().includes(String(m.jsonExpected).toLowerCase())) {
        r.error = `jsonPath "${m.jsonPath}" = "${got.slice(0, 80)}" does not contain "${m.jsonExpected}"`;
        return false;
      }
      return true;
    }
    if (got === '' || got === 'undefined') { r.error = `jsonPath "${m.jsonPath}" resolved to an empty value`; return false; }
    return true;
  }

  async function probeWithRetries(m) {
    const maxRetries = clamp(m.maxRetries ?? 0, 0, 3);
    const attempts = 1 + maxRetries;
    let last = null;
    for (let i = 0; i < attempts; i++) {
      if (i > 0) await sleep(2000);
      last = await runCheck(m);
      last.attempts = i + 1;
      if (last.ok) break;
    }
    return last;
  }

  // ── scheduling ────────────────────────────────────────────────────────────────
  function unschedule(id) {
    const t = timers.get(String(id));
    if (t) { clearTimeout(t); timers.delete(String(id)); }
  }
  function schedule(m, { first = false } = {}) {
    unschedule(m.id);
    if (m.type === 'heartbeat' || m.paused === true || m.enabled === false) return;
    const iv = clamp(m.intervalSec ?? 60, 10, 86400) * 1000;
    // First probe of a NEWLY scheduled monitor runs within seconds so the UI
    // shows a real status instead of an indefinite "unknown". Steady-state
    // keeps the interval + jittered fan-out (first applies once per schedule
    // cycle — setMonitor updates never restart the fast path because the id
    // is already live).
    const delay = first
      ? Math.min(iv, 1500 + Math.floor(Math.random() * 1500))
      : iv + Math.floor(Math.random() * Math.min(iv, 15000));
    const t = setTimeout(() => { tick(m); schedule(m); }, delay);
    t.unref?.();
    timers.set(String(m.id), t);
  }

  async function tick(m) {
    const key = String(m.id);
    const cur = live.get(key) ?? m;
    if (cur.paused === true || cur.enabled === false || cur.type === 'heartbeat') return;
    if (busy.has(key)) return;
    busy.add(key);
    await acquire();
    try {
      const r = await probeWithRetries(cur);
      pushRing(key, r);
      if (onProbe) await onProbe(cur, r);
    } catch (e) {
      log(`probe ${key} failed: ${String(e).slice(0, 140)}`);
    } finally {
      release();
      busy.delete(key);
    }
  }

  // ── heartbeat (dead-man switch) watcher ───────────────────────────────────────
  function checkHeartbeats() {
    const now = Date.now();
    for (const m of live.values()) {
      if (m.type !== 'heartbeat' || m.paused === true || m.enabled === false) continue;
      const key = String(m.id);
      const graceMs = clamp(m.graceSec ?? 300, 10, 86400) * 1000;
      const last = m.heartbeatLastAt ? Date.parse(m.heartbeatLastAt) : 0;
      const since = m.createdAt ? Date.parse(m.createdAt) : now;
      const missed = last ? now - last > graceMs : now - since > graceMs;
      if (missed && !hbMissed.has(key)) {
        hbMissed.add(key);
        const r = {
          monitorId: key, at: new Date().toISOString(), ok: false, latencyMs: 0, status: null, attempts: 1,
          error: `heartbeat missed for ${Math.round((now - (last || since)) / 1000)}s (grace ${graceMs / 1000}s)`,
          meta: { kind: 'heartbeat-missed' },
        };
        pushRing(key, r);
        Promise.resolve(onProbe?.(live.get(key) ?? m, r)).catch(() => {});
      }
    }
  }

  /** Inbound heartbeat: clear the missed flag and emit a synthetic OK result. */
  function markHeartbeat(m) {
    const key = String(m.id);
    hbMissed.delete(key);
    const r = { monitorId: key, at: new Date().toISOString(), ok: true, latencyMs: 0, status: null, attempts: 1, meta: { kind: 'heartbeat-inbound' } };
    pushRing(key, r);
    Promise.resolve(onProbe?.(live.get(key) ?? m, r)).catch(() => {});
  }

  return {
    setMonitor(m) {
      const key = String(m.id);
      const isNew = !live.has(key);
      live.set(key, m);
      schedule(m, { first: isNew });
    },
    remove(id) { live.delete(String(id)); unschedule(id); ring.delete(String(id)); hbMissed.delete(String(id)); },
    getRing(id) { return (ring.get(String(id)) ?? []).slice(); },
    markHeartbeat,
    async probeOnce(m) { return runCheck(m); },
    start() { hbTimer = setInterval(checkHeartbeats, hbCheckMs); hbTimer.unref?.(); log(`engine started (concurrency ${MAXC}, heartbeat watcher ${hbCheckMs}ms)`); },
    stop() { for (const t of timers.values()) clearTimeout(t); timers.clear(); if (hbTimer) clearInterval(hbTimer); },
    scheduledCount() { return timers.size; },
  };
}
