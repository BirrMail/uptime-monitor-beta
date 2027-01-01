// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — incident engine (22 Rojab 1448 AH): opens incidents on
// failure transitions, resolves on recovery, suppresses flapping (no re-open
// alarm within the cool-down), dedups alerts while an incident is open, and
// suppresses both during recurring weekly maintenance windows.
import { eq, and } from './store.mjs';

const FLAP_COOLDOWN_SEC = 300;

function parseHHMM(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const h = Number(m[1]), mm = Number(m[2]);
  if (h > 23 || mm > 59) return null;
  return [h, mm];
}

export function createIncidentEngine({ store, alerts, log = () => {}, onIncidentEvent = null } = {}) {
  const state = new Map(); // monitorId -> { openId, lastResolvedAt, consecFail }
  const winCache = new Map(); // orgId -> { at, windows }

  function stateFor(key) {
    let s = state.get(key);
    if (!s) { s = { openId: null, lastResolvedAt: 0, consecFail: 0 }; state.set(key, s); }
    return s;
  }

  async function isUnderMaintenance(orgId, monitorId, now = new Date()) {
    if (!orgId) return false;
    let cache = winCache.get(String(orgId));
    if (!cache || Date.now() - cache.at > 60000) {
      const out = await store.list('maintenance_windows', { filter: eq('orgId', String(orgId)), limit: 200 }).catch(() => ({ data: [] }));
      cache = { at: Date.now(), windows: out.data ?? [] };
      winCache.set(String(orgId), cache);
    }
    const minutes = now.getHours() * 60 + now.getMinutes();
    const dow = now.getDay();
    const nowIso = now.toISOString();
    return (cache.windows ?? []).some((w) => {
      const ids = Array.isArray(w.monitorIds) ? w.monitorIds.map(String) : [];
      if (ids.length && !ids.includes(String(monitorId))) return false;
      // one-off windows (G15): explicit start/end ISO datetimes
      if (w.kind === 'once') {
        const s = w.startAt ? Date.parse(w.startAt) : null;
        const e = w.endAt ? Date.parse(w.endAt) : null;
        if (s == null || e == null) return false;
        return now.getTime() >= s && now.getTime() <= e;
      }
      if (Number(w.dayOfWeek) !== dow) return false;
      const s = parseHHMM(w.startHHMM), e = parseHHMM(w.endHHMM);
      if (!s || !e) return false;
      const sm = s[0] * 60 + s[1], em = e[0] * 60 + e[1];
      if (sm <= em) return minutes >= sm && minutes <= em;
      return minutes >= sm || minutes <= em; // overnight window
    });
  }

  async function handleResult(m, r) {
    const key = String(m.id);
    const s = stateFor(key);
    if (r.ok) {
      s.consecFail = 0;
      if (s.openId) {
        const inc = await store.get('incidents', s.openId);
        s.openId = null;
        if (inc && inc.status !== 'resolved') {
          const resolvedAt = r.at;
          const durationSec = Math.max(1, Math.round((Date.parse(resolvedAt) - Date.parse(inc.openedAt)) / 1000));
          const updated = await store.update('incidents', inc.id, { status: 'resolved', resolvedAt, durationSec });
          s.lastResolvedAt = Date.now();
          log(`incident resolved: ${m.name} after ${durationSec}s`);
          const maint = await isUnderMaintenance(m.orgId, key);
          if (!maint) await alerts?.deliverForMonitor(m, updated ?? { ...inc, status: 'resolved', resolvedAt, durationSec }, 'recovery');
          Promise.resolve(onIncidentEvent?.(m, updated ?? inc, 'recovery')).catch((e) => log(`incident event hook: ${String(e).slice(0, 120)}`));
        }
      }
      return;
    }
    // failure path
    s.consecFail++;
    if (s.openId) {
      // dedup: incident already open, no repeat alerting by default — but the
      // per-channel re-notify repeat policy (track 2-b) may re-send on its own
      // schedule while the incident stays open.
      const inc = await store.get('incidents', s.openId).catch(() => null);
      if (inc && inc.status !== 'resolved') await alerts?.reNotifyIfDue?.(m, inc);
      return;
    }
    if (await isUnderMaintenance(m.orgId, key)) { log(`maintenance window: alerting suppressed for ${m.name}`); return; }
    const now = Date.now();
    if (s.lastResolvedAt && now - s.lastResolvedAt < FLAP_COOLDOWN_SEC * 1000) {
      // flapping: re-open the last incident WITHOUT re-alerting (cool-down)
      const { data } = await store.list('incidents', { filter: and(eq('monitorId', key), eq('status', 'resolved')), sort: 'openedAt:desc', limit: 1 });
      const last = data?.[0];
      if (last) {
        const flapCount = (last.flapCount ?? 0) + 1;
        await store.update('incidents', last.id, {
          status: 'open', reopenedAt: r.at, flapCount,
          summary: `${m.name} is DOWN (flap #${flapCount}) — ${r.error}`,
        });
        s.openId = String(last.id);
        log(`flap suppression: re-opened incident for ${m.name} (no re-alert within ${FLAP_COOLDOWN_SEC}s)`);
        return;
      }
    }
    const inc = await store.insert('incidents', {
      orgId: String(m.orgId), monitorId: key, monitorName: m.name, monitorType: m.type,
      status: 'open', openedAt: r.at, summary: `${m.name} is DOWN — ${r.error}`, cause: r.error,
      flapCount: 0, latencyMs: r.latencyMs ?? null, updates: [], postMortem: null,
    });
    s.openId = String(inc.id);
    log(`incident opened: ${m.name} — ${r.error}`);
    await alerts?.deliverForMonitor(m, inc, 'down');
    Promise.resolve(onIncidentEvent?.(m, inc, 'down')).catch((e) => log(`incident event hook: ${String(e).slice(0, 120)}`));
  }

  async function ack(incidentId, user) {
    const inc = await store.get('incidents', incidentId);
    if (!inc) throw Object.assign(new Error('incident not found'), { status: 404, code: 'NOT_FOUND' });
    if (inc.status === 'resolved') throw Object.assign(new Error('incident already resolved'), { status: 400, code: 'ALREADY_RESOLVED' });
    return store.update('incidents', incidentId, {
      status: 'acknowledged', ackAt: new Date().toISOString(), ackBy: user?.email ?? 'unknown',
    });
  }

  async function resolveForDeletedMonitor(monitorId, monitorName, orgId) {
    const key = String(monitorId);
    const s = state.get(key);
    if (s?.openId) {
      const inc = await store.get('incidents', s.openId);
      if (inc && inc.status !== 'resolved') {
        await store.update('incidents', inc.id, {
          status: 'resolved', resolvedAt: new Date().toISOString(),
          cause: `${monitorName ?? 'monitor'} deleted — incident auto-resolved`,
        });
      }
      s.openId = null;
    }
    state.delete(key);
  }

  /** Timestamped status-page update (G4): investigating/identified/monitoring/resolved. */
  async function addUpdate(incidentId, { body, status }, author) {
    const inc = await store.get('incidents', incidentId);
    if (!inc) throw Object.assign(new Error('incident not found'), { status: 404, code: 'NOT_FOUND' });
    const updates = Array.isArray(inc.updates) ? inc.updates.slice(-49) : [];
    const entry = { at: new Date().toISOString(), body: String(body).slice(0, 2000), status: String(status || 'investigating'), author: author?.email ?? 'system' };
    updates.push(entry);
    const patch = { updates };
    if (status === 'resolved' && inc.status !== 'resolved') {
      patch.status = 'resolved';
      patch.resolvedAt = entry.at;
      patch.durationSec = Math.max(1, Math.round((Date.parse(entry.at) - Date.parse(inc.openedAt)) / 1000));
    }
    const updated = await store.update('incidents', incidentId, patch);
    if (patch.status === 'resolved') {
      const m = { id: inc.monitorId, orgId: inc.orgId, name: inc.monitorName, type: inc.monitorType };
      const st = state.get(String(inc.monitorId));
      if (st && st.openId === String(incidentId)) st.openId = null;
      Promise.resolve(onIncidentEvent?.(m, updated, 'recovery')).catch(() => {});
    }
    return updated;
  }

  return { handleResult, ack, isUnderMaintenance, resolveForDeletedMonitor, addUpdate };
}
