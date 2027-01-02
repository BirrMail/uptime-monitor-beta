/**
 * dns-pin.mjs — BismiLLAH (23 Rojab 1448 AH): boot-time self DNS pinning for
 * the deployment box's store endpoints.
 *
 * WHY: cold S3 ops from the deployment region measured 3-6s while the same ops
 * from other networks take <1s — the dominant cost is per-request DNS
 * resolution of the bucket endpoint on hosts whose resolver is slow. The fix
 * resolves each configured endpoint host ONCE at boot and pins it into
 * node:dns.lookup for the process lifetime, so fetch/undici never re-resolves
 * (keep-alive connections then reuse one fast path). Honest logging; failures
 * to pin are non-fatal and never fake success.
 *
 * Usage (server entry, before any store op):
 *   await pinDnsHosts([process.env.X_COSLAYER_ENDPOINT, process.env.Y]);
 */
import dns from 'node:dns';

const pinned = [];

function hostOf(value) {
  const v = String(value ?? '').trim();
  if (!v) return null;
  try {
    return new URL(v.includes('://') ? v : `https://${v}`).hostname || null;
  } catch {
    return /^[a-z0-9.-]+$/i.test(v) ? v.toLowerCase() : null;
  }
}

export async function pinDnsHosts(values, log = (m) => console.log(m)) {
  const hosts = [...new Set((values ?? []).map(hostOf).filter(Boolean))];
  const orig = dns.lookup.bind(dns);
  for (const host of hosts) {
    if (pinned.includes(host)) continue;
    try {
      const addrs = await dns.promises.lookup(host, { all: true });
      const ip = addrs.find((a) => a.family === 4)?.address ?? addrs[0]?.address;
      if (!ip) { log(`dns-pin: no address for ${host} — skipped`); continue; }
      dns.lookup = function pinnedLookup(hostname, opts, cb) {
        if (hostname === host) {
          if (typeof opts === 'function') { cb = opts; opts = {}; }
          opts = opts || {};
          if (opts.all) { process.nextTick(() => cb(null, [{ address: ip, family: ip.includes(':') ? 6 : 4 }])); return; }
          process.nextTick(() => cb(null, ip, ip.includes(':') ? 6 : 4));
          return;
        }
        return orig(hostname, opts, cb);
      };
      pinned.push(host);
      log(`dns-pin: ${host} -> ${ip} (pinned for this process)`);
    } catch (e) {
      log(`dns-pin: resolve failed for ${host} (honest skip): ${String(e?.message ?? e).slice(0, 120)}`);
    }
  }
  return pinned;
}
