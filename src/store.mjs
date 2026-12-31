// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — dual-layer storage bootstrap (22 Rojab 1448 AH).
// UPTIME_BAAS_PROVIDER = coslayer (default, bucket plane) | supabase (Postgres plane).
// Honest degradation: when neither plane is configured the server runs on an
// explicit in-memory plane (ephemeral — said so in the UI, the health endpoint
// and the logs; no fake persistence).
import { createCoslayer, baasProviderFor } from '../vendor/coslayer/coslayer.mjs';

export const COLLECTIONS = [
  'orgs', 'users', 'sessions', 'monitors', 'probe_results', 'incidents',
  'alert_channels', 'alert_deliveries', 'status_pages', 'maintenance_windows',
  'audit_log', 'api_keys',
  // UP-1 enterprise revamp (22 Rojab 1448 AH): monetization + platform admin
  // + status-page subscriber planes.
  'plans', 'subscriptions', 'invoices', 'platform_settings', 'status_subscribers',
];

// ── query builders (shared by every plane; coslayer-compatible shape) ─────────
export const eq = (field, value) => ({ field, op: 'eq', value });
export const gte = (field, value) => ({ field, op: 'gte', value });
export const lt = (field, value) => ({ field, op: 'lt', value });
export const and = (...conds) => ({ and: conds.flat().filter(Boolean) });

// ── in-memory plane (honest fallback; filter semantics mirror the coslayer) ──
function cmpVal(a, b) {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = String(a); const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}
function likeToRegex(pattern) {
  let out = '';
  for (const ch of String(pattern)) {
    if (ch === '%') out += '.*';
    else if (ch === '_') out += '.';
    else out += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`, 'i');
}
export function matchFilter(doc, f) {
  if (!f || typeof f !== 'object') return true;
  if (Array.isArray(f.and)) return f.and.every((x) => matchFilter(doc, x));
  if (Array.isArray(f.or)) return f.or.some((x) => matchFilter(doc, x));
  const dv = doc[String(f.field ?? '')];
  const op = String(f.op ?? 'eq');
  const v = f.value;
  const sw = (s) => String(s ?? '');
  switch (op) {
    case 'eq': return dv === v || (dv !== null && dv !== undefined && sw(dv) === sw(v));
    case 'neq': case 'ne': return !(dv === v || (dv !== null && dv !== undefined && sw(dv) === sw(v)));
    case 'lt': return cmpVal(dv, v) < 0;
    case 'lte': return cmpVal(dv, v) <= 0;
    case 'gt': return cmpVal(dv, v) > 0;
    case 'gte': return cmpVal(dv, v) >= 0;
    case 'in': return Array.isArray(v) ? v.some((x) => dv === x || sw(dv) === sw(x)) : dv === v;
    case 'nin': return !(Array.isArray(v) ? v.some((x) => dv === x || sw(dv) === sw(x)) : dv === v);
    case 'like': return likeToRegex(String(v)).test(sw(dv));
    case 'search': case 'contains': return sw(dv).toLowerCase().includes(String(v).toLowerCase());
    case 'is': return v === null ? (dv === null || dv === undefined) : dv === v;
    case 'between': return Array.isArray(v) && v.length === 2 ? cmpVal(dv, v[0]) >= 0 && cmpVal(dv, v[1]) <= 0 : dv === v;
    default: throw Object.assign(new Error(`unsupported filter op: ${op}`), { status: 400, code: 'BAD_FILTER' });
  }
}

let memSeq = 0;
export function memoryPlane() {
  const cols = new Map();
  const mem = (c) => { if (!cols.has(c)) cols.set(c, []); return cols.get(c); };
  // Hard per-collection RAM caps — the 128MB box must never see unbounded arrays.
  const CAPS = { probe_results: 20000, audit_log: 5000, alert_deliveries: 2000 };
  function capPush(col, row) {
    const d = mem(col);
    d.unshift(row);
    const cap = CAPS[col];
    if (cap && d.length > cap) d.length = cap;
  }
  return {
    __memory: true,
    kind: 'memory',
    async list(c, o = {}) {
      let d = mem(c).filter((x) => matchFilter(x, o.filter));
      if (o.sort) {
        const parts = String(o.sort).split(',').map((p) => { const [f, dir] = p.split(':'); return { f, desc: (dir ?? '').trim() === 'desc' }; });
        d.sort((a, b) => { for (const s of parts) { const cv = cmpVal(a[s.f], b[s.f]); if (cv !== 0) return s.desc ? -cv : cv; } return 0; });
      }
      const offset = Math.max(Number(o.offset) || 0, 0);
      const limit = Math.min(Math.max(Number(o.limit) || 100, 1), 10000);
      return { data: d.slice(offset, offset + limit), total: d.length };
    },
    async get(c, id) { return mem(c).find((x) => x.id === id) ?? null; },
    async insert(c, doc) {
      const row = { ...doc, id: doc.id || ('mx' + (++memSeq).toString(36) + Date.now().toString(36)) };
      capPush(c, row);
      return row;
    },
    async update(c, id, patch) {
      const row = mem(c).find((x) => x.id === id);
      if (row) Object.assign(row, patch, { id: row.id, createdAt: row.createdAt });
      return row ?? null;
    },
    async delete(c, id) {
      const d = mem(c);
      const i = d.findIndex((x) => x.id === id);
      if (i >= 0) d.splice(i, 1);
      return { ok: true };
    },
    async slaSamples(monitorId, sinceIso, max = 20000) {
      const d = mem('probe_results').filter((x) => x.monitorId === String(monitorId) && (x.at ?? '') >= sinceIso);
      d.sort((a, b) => (a.at < b.at ? 1 : -1));
      return d.slice(0, max).map((x) => ({ ok: !!x.ok, latencyMs: x.latencyMs ?? null, at: x.at, error: x.error ?? null }));
    },
    async probeStats(orgId, sinceIso) {
      const out = new Map();
      for (const x of mem('probe_results')) {
        if (x.orgId !== orgId || (x.at ?? '') < sinceIso) continue;
        const s = out.get(x.monitorId) ?? { total: 0, ok: 0 };
        s.total++; if (x.ok) s.ok++;
        out.set(x.monitorId, s);
      }
      return out;
    },
  };
}

// ── normalize any plane to one contract: get/insert/update return the raw doc ──
function normalizePlane(plane, providerName) {
  const unwrap = (d) => (d && typeof d === 'object' && 'document' in d && d.document && typeof d.document === 'object' ? d.document : d);
  const out = { ...plane, __provider: providerName, kind: providerName };
  out.get = async (col, id) => {
    try { return unwrap(await plane.get(col, id)); }
    catch (e) { if (e && (e.code === 'NOT_FOUND' || e.status === 404)) return null; throw e; }
  };
  out.insert = async (col, doc) => unwrap(await plane.insert(col, doc));
  out.update = async (col, id, patch) => {
    try { return unwrap(await plane.update(col, id, patch)); }
    catch (e) { if (e && (e.code === 'NOT_FOUND' || e.status === 404)) return null; throw e; }
  };
  out.delete = async (col, id) => { await plane.delete(col, id); return { ok: true }; };
  return out;
}

// ── generic retention purge for planes without SQL (memory + coslayer bucket) ──
function genericPurgeRetention(plane, log) {
  return async function purgeRetention({ probeKeepDays = 30, probeKeepPerMonitor = 5000, deliveryKeepDays = 30, auditKeepDays = 365 } = {}) {
    const probeCutoff = new Date(Date.now() - probeKeepDays * 86400000).toISOString();
    const delCutoff = new Date(Date.now() - deliveryKeepDays * 86400000).toISOString();
    const auditCutoff = new Date(Date.now() - auditKeepDays * 86400000).toISOString();
    let removed = 0;
    // age purge: probe_results, alert_deliveries, audit_log, expired sessions.
    // Deleting while listing shifts the window, so each pass rescans offset 0
    // with a hard iteration cap (no infinite loops even if deletes fail).
    for (const [col, field, cutoff] of [['probe_results', 'at', probeCutoff], ['alert_deliveries', 'at', delCutoff], ['audit_log', 'at', auditCutoff]]) {
      for (let pass = 0; pass < 200; pass++) {
        const page = (await plane.list(col, { filter: lt(field, cutoff), limit: 200, offset: 0 })).data ?? [];
        if (!page.length) break;
        for (const d of page) { await plane.delete(col, d.id).catch(() => {}); removed++; }
      }
    }
    const expired = (await plane.list('sessions', { filter: lt('expiresAt', new Date().toISOString()), limit: 500 })).data ?? [];
    for (const s of expired) { await plane.delete('sessions', s.id).catch(() => {}); removed++; }
    // per-monitor cap: keep the newest probeKeepPerMonitor probe results
    const { data: monitors } = await plane.list('monitors', { limit: 1000 });
    for (const m of monitors ?? []) {
      const over = (await plane.list('probe_results', { filter: eq('monitorId', String(m.id)), sort: 'at:desc', limit: 1000, offset: probeKeepPerMonitor })).data ?? [];
      for (const d of over) { await plane.delete('probe_results', d.id).catch(() => {}); removed++; }
    }
    if (removed > 0) log(`retention purge: removed ${removed} old documents (honest housekeeping)`);
    return { removed };
  };
}

/** The ONE storage entry point. Never throws — degrades honestly to memory. */
export async function dataPlane(log = (m) => console.log(`[uptime] ${m}`)) {
  const provider = String(process.env.UPTIME_BAAS_PROVIDER || 'coslayer').trim().toLowerCase();
  if (provider === 'supabase') {
    try {
      const { pgPlane } = await import('./pgstore.mjs');
      const raw = await pgPlane({ log });
      log('data plane: SUPABASE Postgres (schema ensured)');
      return normalizePlane(raw, 'supabase');
    } catch (e) {
      log(`data plane: supabase requested but unavailable (${String(e?.message ?? e).slice(0, 160)}) — falling back to HONEST in-memory plane`);
      return normalizePlane(memoryPlane(), 'memory');
    }
  }
  // coslayer default: baasProviderFor wires the bucket plane when UPTIME_COSLAYER_*
  // env creds exist; otherwise it hands back the honest in-memory fallback.
  const plane = baasProviderFor('UPTIME', {
    name: 'uptime',
    collections: COLLECTIONS,
    usersCol: 'uptime_users',
    fallback: () => memoryPlane(),
  });
  const isMemory = plane?.__memory === true;
  const wrapped = normalizePlane(plane, isMemory ? 'memory' : 'coslayer');
  if (isMemory) log('data plane: coslayer env unconfigured — HONEST in-memory plane (ephemeral until bucket creds are set)');
  else log(`data plane: coslayer bucket (${plane.bucket})`);
  wrapped.purgeRetention = wrapped.purgeRetention ?? genericPurgeRetention(plane, log);
  // Bind the generic helpers with the plane captured in closure — calling them
  // bare would misalign the arguments (plane vs monitorId) on the bucket plane.
  if (!wrapped.slaSamples) wrapped.slaSamples = (monitorId, sinceIso, max = 20000) => slaSamplesGeneric(plane, monitorId, sinceIso, max);
  if (!wrapped.probeStats) wrapped.probeStats = (orgId, sinceIso) => probeStatsGeneric(plane, orgId, sinceIso);
  return wrapped;
}

async function slaSamplesGeneric(plane, monitorId, sinceIso, max = 20000) {
  const out = [];
  let offset = 0;
  for (;;) {
    const page = (await plane.list('probe_results', {
      filter: and(eq('monitorId', String(monitorId)), gte('at', sinceIso)),
      sort: 'at:desc', limit: 1000, offset,
    })).data ?? [];
    for (const d of page) out.push({ ok: !!d.ok, latencyMs: d.latencyMs ?? null, at: d.at, error: d.error ?? null });
    if (page.length < 1000 || out.length >= max) break;
    offset += 1000;
  }
  return out.slice(0, max);
}

async function probeStatsGeneric(plane, orgId, sinceIso) {
  const out = new Map();
  let offset = 0;
  for (;;) {
    const page = (await plane.list('probe_results', { filter: and(eq('orgId', orgId), gte('at', sinceIso)), limit: 1000, offset })).data ?? [];
    for (const d of page) {
      const s = out.get(String(d.monitorId)) ?? { total: 0, ok: 0 };
      s.total++; if (d.ok) s.ok++;
      out.set(String(d.monitorId), s);
    }
    if (page.length < 1000 || out.size > 500) break;
    offset += 1000;
  }
  return out;
}
