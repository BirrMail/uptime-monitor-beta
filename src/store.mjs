// Uptime Monitor — dual-layer storage bootstrap (12 Rojab 1448 AH). BismiLLAH.
// coslayer (bucket) DEFAULT; supabase alternative. ONE env decides:
// UPTIME_BAAS_PROVIDER = coslayer | supabase (default coslayer).
// The coslayer side is READY — set UPTIME_COSLAYER_* bucket creds and it runs.
import { createCoslayer, baasProviderFor } from '../vendor/coslayer/coslayer.mjs';
export function dataPlane() {
  return baasProviderFor('UPTIME', {
    coslayerArgs: { collections: ['monitors', 'probe_results', 'incidents', 'alert_channels', 'alert_deliveries', 'status_pages', 'maintenance_windows', 'audit_log', 'api_keys'], usersCol: 'uptime_users' },
    fallback: () => null, // supabase plane wires here (given instance creds) — documented, not yet wired
  });
}
