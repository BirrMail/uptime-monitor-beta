// Uptime Monitor — enterprise probe engine core (12 Rojab 1448 AH). BismiLLAH.
// Zero-dep scheduler + HTTP/TCP/SSL/keyword checks + alert rules. The storage
// plane rides the coslayer store (bucket) with the Supabase plane as the
// alternative; switching is ONE env (UPTIME_BAAS_PROVIDER).
export function createProbeEngine({ store, intervalMs = 60_000, log = () => {}, onProbe } = {}) {
  const timers = new Map();
  async function probe(m) {
    const started = Date.now();
    const r = { monitorId: m.id, at: new Date().toISOString(), ok: false, latencyMs: 0, error: null, status: null };
    try {
      if (m.type === 'http' || !m.type) {
        const ac = new AbortController();
        const t = setTimeout(() => ac.abort(), m.timeoutMs ?? 10_000);
        const res = await fetch(m.url, { signal: ac.signal, redirect: 'follow' });
        clearTimeout(t);
        r.status = res.status;
        r.latencyMs = Date.now() - started;
        const okStatus = !m.expectedStatus || res.status === m.expectedStatus;
        let ok = res.status >= 200 && res.status < 400 && okStatus;
        if (ok && m.keyword) {
          const body = await res.text();
          ok = m.keywordInverted ? !body.includes(m.keyword) : body.includes(m.keyword);
        }
        r.ok = ok;
        if (!ok) r.error = `status ${res.status}${m.keyword ? ' or keyword mismatch' : ''}`;
      } else if (m.type === 'tcp') {
        const net = await import('node:net');
        r.latencyMs = await new Promise((resolve) => {
          const s = net.connect(m.port, m.host, () => { s.end(); resolve(Date.now() - started); });
          s.setTimeout(m.timeoutMs ?? 8000, () => { s.destroy(); resolve(-1); });
          s.on('error', () => resolve(-1));
        });
        r.ok = r.latencyMs >= 0;
        if (!r.ok) r.error = 'tcp connect failed';
      } else if (m.type === 'ssl') {
        const tls = await import('node:tls');
        const days = await new Promise((resolve, reject) => {
          const s = tls.connect({ host: m.host, port: 443, servername: m.host, rejectUnauthorized: false }, () => {
            const c = s.getPeerCertificate();
            s.end();
            resolve(Math.ceil((new Date(c.valid_to) - Date.now()) / 86400_000));
          });
          s.on('error', reject);
          s.setTimeout(m.timeoutMs ?? 8000, () => { s.destroy(); reject(new Error('ssl timeout')); });
        });
        r.ok = days >= (m.minDaysLeft ?? 21);
        r.latencyMs = Date.now() - started;
        r.daysLeft = days;
        if (!r.ok) r.error = `certificate expires in ${days} days`;
      } else throw new Error(`unsupported monitor type: ${m.type}`);
    } catch (e) { r.error = e?.message ?? String(e); }
    return r;
  }
  const live = new Map(); // id -> monitor (added via add(); runOnce() merges from the store)
  async function runOnce() {
    const { data: monitors } = await store.list('monitors', { limit: 1000 });
    const seen = new Set();
    const results = [];
    for (const m of monitors ?? []) {
      seen.add(String(m.id));
      const r = await probe(m);
      results.push(r);
      if (onProbe) await onProbe(m, r).catch(() => {});
    }
    for (const m of live.values()) {
      if (seen.has(String(m.id))) continue;
      const r = await probe(m);
      results.push(r);
      if (onProbe) await onProbe(m, r).catch(() => {});
    }
    return results;
  }
  function add(m) { live.set(String(m.id), m); }
  function remove(id) { live.delete(String(id)); }
  function start() { const t = setInterval(() => runOnce().catch((e) => log(`probe loop: ${e.message}`)), intervalMs); timers.set('main', t); log(`engine started (${intervalMs}ms cadence)`); }
  function stop() { for (const t of timers.values()) clearInterval(t); timers.clear(); }
  return { probe, runOnce, start, stop, add, remove };
}
