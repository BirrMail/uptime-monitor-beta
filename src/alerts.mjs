// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — alert routing (22 Rojab 1448 AH): fan an alert out to every
// enabled channel of the org, honor per-channel quiet hours (with an honest
// skip record), and write a delivery log row for every attempt — success,
// failure, or skip.
import { eq } from './store.mjs';
import { deliver } from './notify.mjs';

function targetOf(m) {
  if (m.type === 'tcp') return `tcp://${m.host}:${m.port}`;
  if (m.type === 'ssl') return `ssl://${m.host}:${m.port || 443}`;
  if (m.type === 'dns') return `dns:${m.dnsRecordType || 'A'}/${m.host}`;
  if (m.type === 'heartbeat') return `heartbeat (grace ${m.graceSec ?? 300}s)`;
  if (m.type === 'domain') return `domain ${m.host} (RDAP)`;
  return String(m.url || m.host || '');
}

function inQuietHours(channel, now = new Date()) {
  const qs = String(channel.quietStart ?? ''), qe = String(channel.quietEnd ?? '');
  if (!/^\d{1,2}:\d{2}$/.test(qs) || !/^\d{1,2}:\d{2}$/.test(qe)) return false;
  const [sh, sm] = qs.split(':').map(Number);
  const [eh, em] = qe.split(':').map(Number);
  const mins = now.getHours() * 60 + now.getMinutes();
  const s = sh * 60 + sm, e = eh * 60 + em;
  if (s <= e) return mins >= s && mins <= e;
  return mins >= s || mins <= e; // overnight quiet window
}

function alertPayload(m, incident, kind) {
  const when = new Date().toISOString();
  if (kind === 'down') {
    return {
      event: 'monitor.down',
      subject: `[DOWN] ${m.name}`,
      text: `${m.name} is DOWN.\nAt: ${when}\nCause: ${incident?.cause || incident?.summary || 'check failed'}\nTarget: ${m.type} ${targetOf(m)}\nIncident: ${incident?.id ?? 'n/a'}\n— Uptime Monitor`,
    };
  }
  if (kind === 'recovery') {
    return {
      event: 'monitor.recovery',
      subject: `[RECOVERED] ${m.name}`,
      text: `${m.name} has RECOVERED.\nAt: ${when}\nDowntime: ${incident?.durationSec ? `${incident.durationSec}s` : 'measured'}\nTarget: ${m.type} ${targetOf(m)}\nIncident: ${incident?.id ?? 'n/a'}\n— Uptime Monitor`,
    };
  }
  return {
    event: 'test',
    subject: `[TEST] Uptime Monitor — ${m.name ?? 'channel check'}`,
    text: `This is a TEST alert sent at ${when}. If you can read this, the channel works.\n— Uptime Monitor`,
  };
}

export function createAlertRouter({ store, log = () => {} } = {}) {
  async function channelsFor(orgId) {
    const { data } = await store.list('alert_channels', { filter: eq('orgId', String(orgId)), limit: 100 });
    return data ?? [];
  }

  async function recordDelivery(orgId, channel, m, incident, kind, rec) {
    await store.insert('alert_deliveries', {
      orgId: String(orgId), channelId: String(channel.id), channelName: channel.name, channelType: channel.type,
      monitorId: m ? String(m.id) : null, incidentId: incident?.id ? String(incident.id) : null,
      kind, at: new Date().toISOString(),
      ok: rec.ok === true, skipped: rec.skipped ?? null, error: rec.error ?? null, status: rec.status ?? null,
    }).catch((e) => log(`delivery log insert failed: ${String(e).slice(0, 100)}`));
  }

  async function deliverForMonitor(m, incident, kind) {
    const out = [];
    for (const channel of await channelsFor(m.orgId)) {
      if (channel.enabled === false) continue;
      const payload = alertPayload(m, incident, kind);
      let rec;
      if (kind !== 'test' && inQuietHours(channel)) {
        rec = { ok: true, skipped: 'quiet_hours' };
      } else {
        const res = await deliver(channel, payload);
        rec = { ok: res.ok === true, error: res.error ?? null, status: res.status ?? null };
      }
      await recordDelivery(m.orgId, channel, m, incident, kind, rec);
      out.push({ channelId: channel.id, channelName: channel.name, ...rec });
    }
    return out;
  }

  // Repeat policy (track 2-b): while an incident stays OPEN, channels with a
  // reNotifySec > 0 re-send the down alert at most once per interval. The
  // per-channel last-alert time rides on the incident doc (alertLog) so it
  // survives restarts and stays honest across the fan-out.
  async function reNotifyIfDue(m, incident) {
    if (!incident || incident.status === 'resolved') return [];
    const log = new Map((incident.alertLog ?? []).map((e) => [String(e.channelId), e.at]));
    const out = [];
    let changed = false;
    for (const channel of await channelsFor(m.orgId)) {
      if (channel.enabled === false) continue;
      const every = clampSec(channel.reNotifySec);
      if (!every) continue;
      const last = log.get(String(channel.id));
      const due = !last || Date.now() - Date.parse(last) >= every * 1000;
      if (!due) continue;
      const payload = alertPayload(m, incident, 'down');
      let rec;
      if (inQuietHours(channel)) {
        rec = { ok: true, skipped: 'quiet_hours' };
      } else {
        const res = await deliver(channel, payload);
        rec = { ok: res.ok === true, error: res.error ?? null, status: res.status ?? null };
      }
      await recordDelivery(m.orgId, channel, m, incident, 'renotify', rec);
      log.set(String(channel.id), new Date().toISOString());
      changed = true;
      out.push({ channelId: channel.id, channelName: channel.name, ...rec });
    }
    if (changed) {
      await store.update('incidents', incident.id, { alertLog: [...log.entries()].map(([channelId, at]) => ({ channelId, at })) }).catch(() => {});
    }
    return out;
  }

  const clampSec = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), 86400) : 0; };

  async function testChannel(channel) {
    const res = await deliver(channel, alertPayload({ name: channel.name }, null, 'test'));
    const rec = { ok: res.ok === true, error: res.error ?? null, status: res.status ?? null };
    await recordDelivery(channel.orgId, channel, null, null, 'test', rec);
    await store.update('alert_channels', channel.id, { lastTestAt: new Date().toISOString(), lastTestOk: rec.ok });
    return rec;
  }

  return { deliverForMonitor, reNotifyIfDue, testChannel, inQuietHours };
}
