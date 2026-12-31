// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — Supabase/Postgres data plane (22 Rojab 1448 AH).
// Real `pg` driver. Auto-creates the full enterprise schema on first boot
// (CREATE TABLE IF NOT EXISTS): um_orgs, um_users, um_sessions, um_monitors,
// um_probe_results, um_incidents, um_alert_channels, um_alert_deliveries,
// um_status_pages, um_maintenance_windows, um_audit_log, um_api_keys.
// Documents ride a JSONB column; hot columns (org_id, monitor_id, at, ok,
// token_hash, slug, status) are mirrored for indexed SQL access.
// UPTIME_BAAS_PROVIDER=supabase activates this plane; the given Supabase host
// is currently UNREACHABLE (documented in README) — coslayer stays the default.
import crypto from 'node:crypto';
import pg from 'pg';

const TABLES = {
  orgs: 'um_orgs', users: 'um_users', sessions: 'um_sessions', monitors: 'um_monitors',
  probe_results: 'um_probe_results', incidents: 'um_incidents', alert_channels: 'um_alert_channels',
  alert_deliveries: 'um_alert_deliveries', status_pages: 'um_status_pages',
  maintenance_windows: 'um_maintenance_windows', audit_log: 'um_audit_log', api_keys: 'um_api_keys',
  // UP-1 enterprise revamp (22 Rojab 1448 AH)
  plans: 'um_plans', subscriptions: 'um_subscriptions', invoices: 'um_invoices',
  platform_settings: 'um_platform_settings', status_subscribers: 'um_status_subscribers',
};

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS um_orgs (
    id TEXT PRIMARY KEY, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS um_users (
    id TEXT PRIMARY KEY, org_id TEXT, email TEXT NOT NULL, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE UNIQUE INDEX IF NOT EXISTS um_users_email_uniq ON um_users (lower(email))`,
  `CREATE INDEX IF NOT EXISTS um_users_org_idx ON um_users (org_id)`,
  `CREATE TABLE IF NOT EXISTS um_sessions (
    id TEXT PRIMARY KEY, user_id TEXT, org_id TEXT, token_hash TEXT UNIQUE,
    expires_at TIMESTAMPTZ, revoked BOOLEAN NOT NULL DEFAULT FALSE,
    doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS um_sessions_user_idx ON um_sessions (user_id)`,
  `CREATE TABLE IF NOT EXISTS um_monitors (
    id TEXT PRIMARY KEY, org_id TEXT, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS um_monitors_org_idx ON um_monitors (org_id)`,
  `CREATE TABLE IF NOT EXISTS um_probe_results (
    id TEXT PRIMARY KEY, org_id TEXT, monitor_id TEXT NOT NULL, at TIMESTAMPTZ NOT NULL,
    ok BOOLEAN NOT NULL, latency_ms INTEGER, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS um_probe_monitor_at_idx ON um_probe_results (monitor_id, at DESC)`,
  `CREATE INDEX IF NOT EXISTS um_probe_org_at_idx ON um_probe_results (org_id, at DESC)`,
  `CREATE INDEX IF NOT EXISTS um_probe_at_idx ON um_probe_results (at)`,
  `CREATE TABLE IF NOT EXISTS um_incidents (
    id TEXT PRIMARY KEY, org_id TEXT, monitor_id TEXT, status TEXT NOT NULL DEFAULT 'open',
    opened_at TIMESTAMPTZ, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS um_incidents_org_idx ON um_incidents (org_id, opened_at DESC)`,
  `CREATE INDEX IF NOT EXISTS um_incidents_status_idx ON um_incidents (status)`,
  `CREATE TABLE IF NOT EXISTS um_alert_channels (
    id TEXT PRIMARY KEY, org_id TEXT, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS um_alert_channels_org_idx ON um_alert_channels (org_id)`,
  `CREATE TABLE IF NOT EXISTS um_alert_deliveries (
    id TEXT PRIMARY KEY, org_id TEXT, channel_id TEXT, at TIMESTAMPTZ,
    doc JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS um_alert_deliveries_org_idx ON um_alert_deliveries (org_id, at DESC)`,
  `CREATE TABLE IF NOT EXISTS um_status_pages (
    id TEXT PRIMARY KEY, org_id TEXT, slug TEXT UNIQUE, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS um_maintenance_windows (
    id TEXT PRIMARY KEY, org_id TEXT, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS um_maintenance_org_idx ON um_maintenance_windows (org_id)`,
  `CREATE TABLE IF NOT EXISTS um_audit_log (
    id TEXT PRIMARY KEY, org_id TEXT, at TIMESTAMPTZ, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS um_audit_org_at_idx ON um_audit_log (org_id, at DESC)`,
  `CREATE TABLE IF NOT EXISTS um_api_keys (
    id TEXT PRIMARY KEY, org_id TEXT, key_hash TEXT UNIQUE, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS um_api_keys_org_idx ON um_api_keys (org_id)`,
  // UP-1 enterprise revamp (22 Rojab 1448 AH): monetization + platform planes
  `CREATE TABLE IF NOT EXISTS um_plans (
    id TEXT PRIMARY KEY, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS um_subscriptions (
    id TEXT PRIMARY KEY, org_id TEXT, status TEXT, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS um_subscriptions_org_idx ON um_subscriptions (org_id)`,
  `CREATE TABLE IF NOT EXISTS um_invoices (
    id TEXT PRIMARY KEY, org_id TEXT, status TEXT, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS um_invoices_org_idx ON um_invoices (org_id)`,
  `CREATE TABLE IF NOT EXISTS um_platform_settings (
    id TEXT PRIMARY KEY, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS um_status_subscribers (
    id TEXT PRIMARY KEY, org_id TEXT, doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS um_status_subscribers_org_idx ON um_status_subscribers (org_id)`,
];

function pgConfigFromEnv() {
  const url =
    process.env.UPTIME_PGURL ||
    (/^(postgres|postgresql):\/\//i.test(process.env.SUPABASE_DB || '') ? process.env.SUPABASE_DB : '') ||
    (/^(postgres|postgresql):\/\//i.test(process.env.SUPABASE_URL || '') ? process.env.SUPABASE_URL : '');
  if (url) return { connectionString: url, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 15000, query_timeout: 30000, max: 2 };
  const host = process.env.UPTIME_PGHOST || '';
  if (!host) return null;
  return {
    host,
    port: Number(process.env.UPTIME_PGPORT || 5432),
    database: process.env.UPTIME_PGDATABASE || 'postgres',
    user: process.env.UPTIME_PGUSER || 'postgres',
    password: process.env.UPTIME_PGPASSWORD || '',
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
    query_timeout: 30000,
    max: 2,
  };
}

const mintId = () => crypto.randomUUID();

export async function pgPlane({ log = (m) => console.log(`[pgstore] ${m}`) } = {}) {
  const cfg = pgConfigFromEnv();
  if (!cfg) throw new Error('no UPTIME_PG* / SUPABASE_DB connection env configured');
  const client = new pg.Client(cfg);
  await client.connect(); // throws honestly when the host is unreachable
  log(`pg connected (host=${cfg.host || 'connection-string'}) — ensuring schema`);
  for (const stmt of SCHEMA) await client.query(stmt);
  log(`schema ensured (${SCHEMA.length} statements + indexes)`);

  const t = (col) => TABLES[col] ?? `um_${String(col).replace(/[^a-z_]/g, '')}`;
  // mirror columns per collection: [column -> doc field]
  const MIRRORS = {
    users: { email: (d) => String(d.email ?? '').toLowerCase() },
    sessions: { token_hash: (d) => d.tokenHash ?? null, expires_at: (d) => (d.expiresAt ? new Date(d.expiresAt) : null), revoked: (d) => d.revoked === true },
    probe_results: { monitor_id: (d) => d.monitorId ?? null, at: (d) => (d.at ? new Date(d.at) : new Date()), ok: (d) => d.ok === true, latency_ms: (d) => (Number.isFinite(Number(d.latencyMs)) ? Math.round(Number(d.latencyMs)) : null) },
    incidents: { monitor_id: (d) => d.monitorId ?? null, status: (d) => d.status ?? 'open', opened_at: (d) => (d.openedAt ? new Date(d.openedAt) : null) },
    status_pages: { slug: (d) => d.slug ?? null },
    audit_log: { at: (d) => (d.at ? new Date(d.at) : new Date()) },
    alert_deliveries: { channel_id: (d) => d.channelId ?? null, at: (d) => (d.at ? new Date(d.at) : new Date()) },
    api_keys: { key_hash: (d) => d.keyHash ?? null },
  };

  function mirrorSet(col, doc) {
    const spec = MIRRORS[col];
    if (!spec) return { cols: [], vals: [] };
    const cols = []; const vals = [];
    for (const [column, fn] of Object.entries(spec)) { cols.push(column); vals.push(fn(doc)); }
    return { cols, vals };
  }

  async function list(col, o = {}) {
    const table = t(col);
    const conds = []; const params = [];
    if (o.filter) {
      const flat = Array.isArray(o.filter?.and) ? o.filter.and : [o.filter];
      const orgEq = flat.find((f) => f?.field === 'orgId' && f?.op === 'eq');
      if (orgEq) { params.push(String(orgEq.value)); conds.push(`org_id = $${params.length}`); }
      const atGte = flat.find((f) => f?.field === 'at' && (f?.op === 'gte' || f?.op === 'gt'));
      if (atGte) { params.push(new Date(atGte.value)); conds.push(`at >= $${params.length}`); }
      const atLt = flat.find((f) => f?.field === 'at' && (f?.op === 'lt' || f?.op === 'lte'));
      if (atLt) { params.push(new Date(atLt.value)); conds.push(`at < $${params.length}`); }
      const monEq = flat.find((f) => f?.field === 'monitorId' && f?.op === 'eq');
      if (monEq) { params.push(String(monEq.value)); conds.push(`monitor_id = $${params.length}`); }
      const chanEq = flat.find((f) => f?.field === 'channelId' && f?.op === 'eq');
      if (chanEq) { params.push(String(chanEq.value)); conds.push(`channel_id = $${params.length}`); }
      const tokEq = flat.find((f) => f?.field === 'tokenHash' && f?.op === 'eq');
      if (tokEq) { params.push(String(tokEq.value)); conds.push(`token_hash = $${params.length}`); }
      const keyEq = flat.find((f) => f?.field === 'keyHash' && f?.op === 'eq');
      if (keyEq) { params.push(String(keyEq.value)); conds.push(`key_hash = $${params.length}`); }
      const slugEq = flat.find((f) => f?.field === 'slug' && f?.op === 'eq');
      if (slugEq) { params.push(String(slugEq.value)); conds.push(`slug = $${params.length}`); }
      const revEq = flat.find((f) => f?.field === 'revoked' && f?.op === 'eq');
      if (revEq) { params.push(revEq.value === true); conds.push(`revoked = $${params.length}`); }
      const userEq = flat.find((f) => f?.field === 'userId' && f?.op === 'eq');
      if (userEq) { params.push(String(userEq.value)); conds.push(`user_id = $${params.length}`); }
      const statusEq = flat.find((f) => f?.field === 'status' && f?.op === 'eq');
      if (statusEq) { params.push(String(statusEq.value)); conds.push(`status = $${params.length}`); }
      const emailEq = flat.find((f) => f?.field === 'email' && f?.op === 'eq');
      if (emailEq) { params.push(String(emailEq.value).toLowerCase()); conds.push(`lower(email) = $${params.length}`); }
    }
    const sortField = String(o.sort ?? '').split(',')[0]?.split(':')[0]?.trim() || '';
    let orderBy = 'created_at';
    if ((col === 'probe_results' || col === 'audit_log' || col === 'alert_deliveries') && (sortField === 'at' || sortField === '')) orderBy = 'at';
    if (col === 'incidents' && (sortField === 'openedAt' || sortField === '')) orderBy = 'opened_at';
    const dir = String(o.sort ?? '').includes('asc') ? 'ASC' : 'DESC';
    const limit = Math.min(Math.max(Number(o.limit) || 100, 1), 10000);
    const offset = Math.max(Number(o.offset) || 0, 0);
    params.push(limit); const limitIdx = params.length;
    params.push(offset); const offsetIdx = params.length;
    const where = conds.length ? ` WHERE ${conds.join(' AND ')}` : '';
    const q = `SELECT id, doc FROM ${table}${where} ORDER BY ${orderBy} ${dir} LIMIT $${limitIdx} OFFSET $${offsetIdx}`;
    const r = await client.query(q, params);
    const data = r.rows.map((row) => ({ ...(row.doc ?? {}), id: row.id }));
    // honest post-filter for the remaining filter fields the SQL pass did not cover
    let filtered = data;
    if (o.filter) {
      const covered = new Set(['orgId', 'at', 'monitorId', 'channelId', 'tokenHash', 'keyHash', 'slug', 'revoked', 'email', 'userId', 'status', 'openedAt']);
      const rest = (Array.isArray(o.filter?.and) ? o.filter.and : [o.filter]).filter((f) => f && !covered.has(String(f.field)));
      if (rest.length) filtered = data.filter((d) => rest.every((f) => matchSmall(d, f)));
    }
    return { data: filtered, total: filtered.length };
  }

  function matchSmall(doc, f) {
    const dv = doc[String(f.field ?? '')];
    const v = f.value; const op = String(f.op ?? 'eq');
    if (op === 'eq') return dv === v || String(dv ?? '') === String(v ?? '');
    if (op === 'neq' || op === 'ne') return !(dv === v || String(dv ?? '') === String(v ?? ''));
    if (op === 'gte') return String(dv ?? '') >= String(v ?? '');
    if (op === 'lt') return String(dv ?? '') < String(v ?? '');
    return true;
  }

  async function get(col, id) {
    const r = await client.query(`SELECT doc FROM ${t(col)} WHERE id = $1`, [String(id)]);
    if (!r.rows.length) return null;
    return { ...(r.rows[0].doc ?? {}), id: String(id) };
  }

  async function insert(col, doc0) {
    const id = String(doc0.id || mintId());
    const doc = { ...doc0, id };
    const org = doc.orgId ?? null;
    const { cols, vals } = mirrorSet(col, doc);
    const table = t(col);
    if (cols.length) {
      const colSql = ['id', 'org_id', 'doc', ...cols].join(', ');
      const ph = ['$1', '$2', '$3::jsonb', ...cols.map((_, i) => `$${4 + i}`)].join(', ');
      await client.query(`INSERT INTO ${table} (${colSql}) VALUES (${ph}) ON CONFLICT (id) DO NOTHING`, [id, org, JSON.stringify(doc), ...vals]);
    } else {
      await client.query(`INSERT INTO ${table} (id, org_id, doc) VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO NOTHING`, [id, org, JSON.stringify(doc)]);
    }
    return doc;
  }

  async function update(col, id, patch) {
    const cur = await get(col, id);
    if (!cur) return null;
    const doc = { ...cur, ...patch, id: String(id) };
    const { cols, vals } = mirrorSet(col, doc);
    const table = t(col);
    if (cols.length) {
      const sets = ['doc = $3::jsonb', ...cols.map((c, i) => `${c} = $${4 + i}`)].join(', ');
      await client.query(`UPDATE ${table} SET ${sets}, updated_at = now() WHERE id = $1`, [String(id), JSON.stringify(doc), ...vals]);
    } else {
      await client.query(`UPDATE ${table} SET doc = $2::jsonb, updated_at = now() WHERE id = $1`, [String(id), JSON.stringify(doc)]);
    }
    return doc;
  }

  async function del(col, id) {
    await client.query(`DELETE FROM ${t(col)} WHERE id = $1`, [String(id)]);
    return { ok: true };
  }

  async function slaSamples(monitorId, sinceIso, max = 20000) {
    const r = await client.query(
      `SELECT ok, latency_ms, at, doc FROM um_probe_results WHERE monitor_id = $1 AND at >= $2 ORDER BY at DESC LIMIT $3`,
      [String(monitorId), new Date(sinceIso), Math.min(max, 50000)],
    );
    return r.rows.map((row) => ({ ok: row.ok === true, latencyMs: row.latency_ms, at: row.at instanceof Date ? row.at.toISOString() : row.at, error: row.doc?.error ?? null }));
  }

  async function probeStats(orgId, sinceIso) {
    const r = await client.query(
      `SELECT monitor_id, COUNT(*)::int AS total, SUM(CASE WHEN ok THEN 1 ELSE 0 END)::int AS ok
       FROM um_probe_results WHERE org_id = $1 AND at >= $2 GROUP BY monitor_id`,
      [String(orgId), new Date(sinceIso)],
    );
    const out = new Map();
    for (const row of r.rows) out.set(String(row.monitor_id), { total: row.total, ok: row.ok });
    return out;
  }

  async function purgeRetention({ probeKeepDays = 30, probeKeepPerMonitor = 5000, deliveryKeepDays = 30, auditKeepDays = 365 } = {}) {
    let removed = 0;
    const r1 = await client.query(`DELETE FROM um_probe_results WHERE at < now() - ($1 || ' days')::interval`, [String(probeKeepDays)]);
    removed += r1.rowCount;
    const r2 = await client.query(`DELETE FROM um_alert_deliveries WHERE at < now() - ($1 || ' days')::interval`, [String(deliveryKeepDays)]);
    removed += r2.rowCount;
    const r3 = await client.query(`DELETE FROM um_audit_log WHERE at < now() - ($1 || ' days')::interval`, [String(auditKeepDays)]);
    removed += r3.rowCount;
    const r4 = await client.query(`DELETE FROM um_sessions WHERE expires_at < now() OR revoked = TRUE`);
    removed += r4.rowCount;
    const mons = await client.query(`SELECT id FROM um_monitors`);
    for (const m of mons.rows) {
      const r5 = await client.query(
        `DELETE FROM um_probe_results p USING (
           SELECT id FROM um_probe_results WHERE monitor_id = $1 ORDER BY at DESC OFFSET $2
         ) d WHERE p.id = d.id`,
        [String(m.id), probeKeepPerMonitor],
      );
      removed += r5.rowCount;
    }
    if (removed > 0) log(`retention purge: removed ${removed} rows`);
    return { removed };
  }

  async function health() {
    const r = await client.query(`SELECT 1 AS ok`);
    return r.rows[0]?.ok === 1;
  }

  return {
    kind: 'supabase', transport: 'pg', purgeRetention, slaSamples, probeStats, health,
    list, get, insert, update, delete: del,
  };
}
