// Uptime Monitor — dual-layer storage bootstrap (12 Rojab 1448 AH). BismiLLAH.
// coslayer (bucket) DEFAULT; supabase alternative. ONE env decides:
// UPTIME_BAAS_PROVIDER = coslayer | supabase (default coslayer).
// The coslayer side is READY — set UPTIME_COSLAYER_* bucket creds and it runs.
import { createCoslayer, baasProviderFor } from '../vendor/coslayer/coslayer.mjs';
export function dataPlane() {
  return baasProviderFor('UPTIME', {
    coslayerArgs: { collections: ['monitors', 'probe_results', 'incidents', 'alert_channels', 'alert_deliveries', 'status_pages', 'maintenance_windows', 'audit_log', 'api_keys'], usersCol: 'uptime_users' },
    fallback: () => {
      // Honest degradation: an in-memory plane so the server boots before the
      // bucket/supabase creds land (the data is ephemeral until then — no baking).
      const cols = new Map();
      const mem = (c) => { if (!cols.has(c)) cols.set(c, []); return cols.get(c); };
      let n = 0;
      return {
        __memory: true,
        async list(c, o = {}) { const d = mem(c); return { data: d.slice(o.offset || 0, (o.offset || 0) + (o.limit || 100)), total: d.length }; },
        async get(c, id) { return mem(c).find((x) => x.id === id) ?? null; },
        async insert(c, doc) { const row = { ...doc, id: doc.id || 'mx' + (++n).toString(36) + Date.now().toString(36) }; mem(c).unshift(row); return row; },
        async update(c, id, patch) { const row = mem(c).find((x) => x.id === id); if (row) Object.assign(row, patch); return row; },
        async delete(c, id) { const d = mem(c); const i = d.findIndex((x) => x.id === id); if (i >= 0) d.splice(i, 1); return { ok: true }; },
      };
    },
  });
}
