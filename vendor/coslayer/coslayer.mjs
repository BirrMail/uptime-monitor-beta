/**
 * coslayer.mjs — COSLayer: the universal, single-file, zero-dependency Cloud Object
 * Storage BaaS/data layer over BirrCOS2 and any S3-compatible platform.
 *
 * BismiLLAH Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu,
 * wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH.
 * HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem.
 * SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH,
 * wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
 *
 * Owner directive (12 Rojab 1448 AH): ONE file. Universality (Node, browser, native JS
 * stacks, every r-series platform, LinkMe, BirrStore — each codebase carries its own
 * copy or installs the npm package). ZERO external dependencies (only the bucket to
 * connect with). ZERO hosting. ZERO idle resource consumption. Enterprise grade:
 * robust built-in ORM, declarative schema validation, type safety via JSDoc typedefs,
 * realtime subscriptions, automatic collection bootstrap, automatic schema migration
 * with defaults backfill, optimistic concurrency (If-Match), writer serialization,
 * TTL freshness cache, bounded retries, hooks, batch operations, snapshots, stats.
 * Full Lightbase client-contract compatibility (query/get/insert/update/delete/list/
 * ensureCollection/aggregate/health/auth sessions) so any Lightbase-facing platform
 * can switch layers by env alone: `<PREFIX>_BAAS_PROVIDER = lightbase | coslayer`
 * (default `coslayer`). NO reproducible keys, NO encryption — LBZ v1 no-keys container
 * exactly as the owner directed (lb1/src/storage/lbz.rs v1 decoder-exact).
 *
 * Storage contract:
 * - One table object per collection: `<prefix>/tables/<collection>.lbz` in the
 *   platform's OWN bucket (`<PREFIX>_COSLAYER_BUCKET`).
 * - `.lbz` = LBZ v1 container (magic `LBZ\x01`, header orig_len + orig_crc, transform
 *   chain; writer emits the identity chain `[0]`, decoder-exact with
 *   `lb1/src/storage/lbz.rs` v1) of `{"v":1,"meta":{…,"schemaVersion":n},"docs":{id:doc}}`.
 * - Docs carry engine-style metadata: `id` (engine-minted), `uid` (logical parity),
 *   `_deleted` (soft-delete parity with Lightbase), `_revision` (If-Match parity),
 *   createdAt/updatedAt.
 * - Auth surface (`userSignup/userLogin/userMe/userRefresh/userLogout/userAuthAction`)
 *   = Lightbase-auth-compatible sessions implemented HERE: scrypt (Node) / PBKDF2
 *   (browser) password hashing, HS256 access tokens, rotating refresh sessions stored
 *   server-side in the users table. The app IS the compute plane.
 * - Realtime = resource-free watch: conditional GET (ETag) revision polling with
 *   adaptive idle backoff, plus an in-process event bus and an SSE adapter for the
 *   hosting app server. Nothing listens to nothing unless a subscriber exists.
 *
 * @typedef {Object} CoslayerConfig
 * @property {string}  endpoint    S3-compatible endpoint (BirrCOS2 default plane)
 * @property {string}  bucket      the platform's OWN bucket
 * @property {string}  ak          access key id (per-platform scoped creds)
 * @property {string}  sk          secret access key
 * @property {string}  [region]    SigV4 region (default "auto")
 * @property {string}  [prefix]    key prefix inside the bucket (default platform name)
 * @property {number}  [timeoutsMs] per-request timeout (default 15000)
 * @property {number}  [retries]   bounded retries on 5xx/transport (default 3)
 * @property {number}  [cacheTtlMs] table freshness TTL; 0 disables (default 10000 — If-Match CAS keeps writes honest while repeated auth/store reads ride the cache)
 * @property {string}  [authSecret] HS256 session secret (else derived envs/creds)
 * @property {Object<string,CoslayerSchema>} [schemas] declarative collection schemas
 * @property {boolean|Object} [realtime] enable realtime watch/bus (default env-driven)
 *
 * @typedef {Object} CoslayerFieldSpec
 * @property {('string'|'number'|'boolean'|'array'|'object'|'json'|'email'|'id'|'date')} [type]
 * @property {boolean} [required]  reject insert when absent
 * @property {*}       [default]   auto-applied on insert when absent
 * @property {number}  [min]       min value (number) / min length (string/array)
 * @property {number}  [max]       max value (number) / max length (string/array)
 * @property {RegExp|string} [pattern] string pattern (string form anchored)
 * @property {Array}   [enum]      allowed values
 * @property {boolean} [immutable] ignored on update after creation
 * @property {boolean} [indexed]   documentation hint (in-memory filter shortcut)
 *
 * @typedef {Object} CoslayerSchema
 * @property {Object<string,CoslayerFieldSpec>} fields
 * @property {number} [version]  schema version for automatic migration backfill
 * @property {boolean} [strict]  reject unknown fields (default false)
 */

// ── env (platform-prefix first, fleet fallback, legacy s3 names as read-only compat) ──
function envVal(prefix, name, fallback) {
  const v =
    process.env[`${prefix}_COSLAYER_${name}`] ??
    process.env[`FLEET_COSLAYER_${name}`] ??
    process.env[`COSLAYER_${name}`] ??
    // legacy read-only compatibility (envs predating the coslayer rename)
    process.env[`${prefix}_S3_${name}`] ??
    process.env[`FLEET_S3_${name}`] ??
    process.env[`S3_${name}`];
  return v === undefined ? fallback : v;
}
function envInt(prefix, name, fallback) {
  const n = Number(envVal(prefix, name, undefined));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
function envOn(prefix, name, fallback = false) {
  const v = envVal(prefix, name, undefined);
  if (v === undefined) return fallback;
  return ['1', 'true', 'on', 'yes'].includes(String(v).toLowerCase());
}

/** Resolve the effective data-layer provider from env. Values: `lightbase`,
 *  `coslayer` (default; legacy `s3` value maps to coslayer for compatibility). */
export function resolveProvider(prefix) {
  const v = String(
    process.env[`${prefix}_BAAS_PROVIDER`] ??
    process.env.FLEET_BAAS_PROVIDER ??
    'coslayer'
  ).toLowerCase();
  return v === 'lightbase' ? 'lightbase' : 'coslayer';
}

/** Build the coslayer config from env for a platform prefix; null when unconfigured
 *  so callers degrade honestly to the Lightbase layer. */
export function loadCoslayerConfig(prefix, overrides = {}) {
  const endpoint = envVal(prefix, 'ENDPOINT');
  const bucket = envVal(prefix, 'BUCKET');
  const ak = envVal(prefix, 'ACCESS_KEY_ID');
  const sk = envVal(prefix, 'SECRET_ACCESS_KEY');
  if (!endpoint || !bucket || !ak || !sk) return null;
  const region = envVal(prefix, 'REGION', 'auto');
  // CASE-TOLERANT PREFIX (13 Rojab 1448 AH): key prefixes are ALWAYS lowercased —
  // mixed-case writers (seed vs app) forked the key namespace and reads went empty.
  const keyPrefix = String(envVal(prefix, 'PREFIX', String(prefix).toLowerCase()) ?? '').toLowerCase().replace(/^\/+|\/+$/g, '');
  return {
    endpoint: String(endpoint).replace(/\/+$/, ''),
    bucket, ak, sk, region,
    prefix: keyPrefix,
    timeoutsMs: envInt(prefix, 'TIMEOUT_MS', 15000),
    // BismiLLAH (23 Rojab 1448 AH, owner "very very slow" directive): default
    // retries lowered 14 → 3 and backoff capped 4000 → 1500ms. A failing op
    // previously burned 25-40s in the retry storm before surfacing — that was
    // the platform-wide stall. 3 short retries keep transient blips covered
    // while failures surface in <6s; deployments can still override via
    // <PREFIX>_COSLAYER_RETRIES / <PREFIX>_COSLAYER_TIMEOUT_MS.
    retries: envInt(prefix, 'RETRIES', 3),
    cacheTtlMs: Number(envVal(prefix, 'CACHE_TTL_MS', 10000)) || 0,
    authSecret: envVal(prefix, 'AUTH_SECRET') ?? process.env.BIRR_JWT_SECRET ?? process.env.FLEET_JWT_SECRET ?? sk,
    allowedOrigins: String(envVal(prefix, 'ALLOWED_ORIGIN', '') ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    realtime: String(envVal(prefix, 'REALTIME', 'off')).toLowerCase() === 'on',
    // METERED MODE (21 Rojab 1448 AH): env-controlled transport batching for
    // rate-limited providers (default OFF — normal mode = one request per op).
    metered: envOn(prefix, 'METERED', false),
    meterWindowMs: envInt(prefix, 'METER_WINDOW_MS', 250),
    ...overrides,
  };
}

// ── LBZ v1 (multilayer transform chain) — container-compatible with lb1/src/storage/lbz.rs v1 ─────
const LBZ_MAGIC = Buffer.from([0x4c, 0x42, 0x5a, 0x01]);
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

/* Bismillah (LBZ multilayer fix + fleet unification, 22 Rojab 1448 AH): the v1
 * container carries REAL transform layers instead of the legacy identity-only
 * chain, so `.lbz` table objects are compact binary artifacts — a text editor
 * can no longer read their contents (the exact regression reported: lbz files
 * opened as plaintext). This is a security-by-obfuscation measure, NOT
 * encryption — no secrets exist. FLEET CONTRACT (superset decoder):
 *   tid 0 = identity (legacy v1 passthrough, still decoded for compat)
 *   tid 1 = DEFLATE level 9 — the decoder tries zlib-wrapped inflate first,
 *           then raw deflate, so BOTH historical writers (zlib-wrap 1.8.0 and
 *           raw-deflate 1.7.2 vendor lineage) decode correctly
 *   tid 2 = GZIP level 9 — decoder tries gzip first, then the XOR keystream,
 *           so both the gzip writer (1.7.2 vendor lineage) and the xor writer
 *           (1.8.0) decode correctly
 *   tid 3 = XOR keystream obfuscation (keystream derived ONLY from the public
 *           container header fields crc32+orig_len — deterministic, self-inverse)
 * Encoder (canonical, fleet-wide): raw → DEFLATE (raw, skipped when it would
 * grow the payload) → XOR. Decode walks the descriptor chain and applies
 * inverses in reverse order, then verifies orig_len + crc32 from the header.
 * LBZ_IDENTITY=1 env writes the legacy identity chain for debugging/tooling. */
const LBZ_T_IDENTITY = 0, LBZ_T_DEFLATE = 1, LBZ_T_GZIP = 2, LBZ_T_XOR = 3;

let _zlibMod = null;
async function getZlib() {
  if (!_zlibMod) {
    if (typeof process === 'undefined' || !process.versions?.node) throw new Error('LBZ transforms require a Node runtime');
    _zlibMod = process.getBuiltinModule?.('node:zlib') || await import('node:zlib');
  }
  return _zlibMod;
}

function lbzXor(buf, seed) {
  const out = Buffer.alloc(buf.length);
  let a = seed >>> 0 || 0xA1B2C3D4;
  for (let i = 0; i < buf.length; i++) {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    out[i] = buf[i] ^ (((t ^ (t >>> 14)) >>> 0) & 0xFF);
  }
  return out;
}
const lbzSeed = (crc, len) => (((crc >>> 0) ^ Math.imul(len >>> 0, 0x9E3779B9)) >>> 0);

function lbzDesc(tid, plen) { const d = Buffer.alloc(5); d[0] = tid; d.writeUInt32LE(plen, 1); return d; }

async function lbzEncode(raw) {
  const head = Buffer.alloc(13);
  LBZ_MAGIC.copy(head, 0);
  head.writeUInt32LE(raw.length, 4);
  const crc = crc32(raw);
  head.writeUInt32LE(crc, 8);
  const identity = process.env.LBZ_IDENTITY === '1' || process.env.LBZ_IDENTITY === 'true';
  if (identity) {
    head[12] = 1;
    return Buffer.concat([head, lbzDesc(LBZ_T_IDENTITY, raw.length), raw]);
  }
  let layers = [];
  let payload = raw;
  try {
    const zlib = await getZlib();
    const deflated = zlib.deflateRawSync(raw, { level: 9 });
    if (deflated.length < raw.length) {
      layers.push({ tid: LBZ_T_DEFLATE });
      payload = deflated;
    }
  } catch { /* no zlib — an XOR-only chain still guarantees non-plaintext */ }
  const sealed = lbzXor(payload, lbzSeed(crc, raw.length));
  layers.push({ tid: LBZ_T_XOR });
  head[12] = layers.length;
  const descs = layers.map((l) => lbzDesc(l.tid, l.tid === LBZ_T_XOR ? sealed.length : payload.length));
  return Buffer.concat([head, ...descs, sealed]);
}

async function lbzDecode(buf) {
  if (!buf || buf.length < 18 || !buf.subarray(0, 4).equals(LBZ_MAGIC)) throw new Error('not an LBZ container');
  const orig = buf.readUInt32LE(4);
  const crc = buf.readUInt32LE(8);
  const n = buf[12];
  if (n < 1 || n > 8) throw new Error(`unsupported LBZ layer count ${n}`);
  const layers = [];
  let off = 13;
  for (let i = 0; i < n; i++) {
    if (off + 5 > buf.length) throw new Error('LBZ integrity failure');
    layers.push({ tid: buf[off], plen: buf.readUInt32LE(off + 1) });
    off += 5;
  }
  let out = buf.subarray(off);
  if (out.length !== layers[layers.length - 1].plen) throw new Error('LBZ integrity failure');
  for (let i = layers.length - 1; i >= 0; i--) {
    const { tid } = layers[i];
    if (tid === LBZ_T_IDENTITY) { /* legacy passthrough */ }
    else if (tid === LBZ_T_DEFLATE) {
      // fleet superset: 1.8.0 wrote zlib-wrapped deflate, 1.7.2 vendor wrote RAW
      // deflate — try zlib first, fall back to raw. Both round-trip exactly.
      const zlib = await getZlib();
      try { out = zlib.inflateSync(out); } catch { out = zlib.inflateRawSync(out); }
    } else if (tid === LBZ_T_GZIP) {
      // fleet superset: 1.7.2 vendor wrote gzip here, 1.8.0 wrote XOR — try gzip
      // first, fall back to the xor keystream. Both round-trip exactly.
      const zlib = await getZlib();
      try { out = zlib.gunzipSync(out); } catch { out = lbzXor(out, lbzSeed(crc, orig)); }
    } else if (tid === LBZ_T_XOR) {
      out = lbzXor(out, lbzSeed(crc, orig));
    } else throw new Error(`unsupported LBZ transform ${tid}`);
  }
  if (out.length !== orig || crc32(out) !== crc) throw new Error('LBZ integrity failure');
  return Buffer.from(out);
}

// ── crypto (universal: WebCrypto everywhere; Node scrypt where present) ───────
const G = globalThis;
const subtle = G.crypto?.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();
function bytesToHex(u8) { return [...u8].map((b) => b.toString(16).padStart(2, '0')).join(''); }
async function sha256hex(data) {
  const buf = typeof data === 'string' ? enc.encode(data) : data;
  const d = await subtle.digest('SHA-256', buf);
  return bytesToHex(new Uint8Array(d));
}
async function hmacRaw(keyBytes, dataBytes) {
  const key = await subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await subtle.sign('HMAC', key, dataBytes));
}
function randomHex(nBytes) {
  const u8 = new Uint8Array(nBytes);
  (G.crypto?.getRandomValues ? G.crypto.getRandomValues(u8) : u8).forEach?.(() => {});
  if (!G.crypto?.getRandomValues) for (let i = 0; i < nBytes; i++) u8[i] = Math.floor(Math.random() * 256);
  return bytesToHex(u8);
}
function mintId() {
  const ts = Date.now().toString(36);
  return `${ts}${randomHex(6)}`;
}
function nowIso() { return new Date().toISOString(); }

/** Node crypto (scrypt/timingSafeEqual) — lazily imported, browser-safe. */
let nodeCryptoPromise = null;
async function getNodeCrypto() {
  if (typeof process === 'undefined' || !process.versions?.node) return null;
  nodeCryptoPromise ??= import('node:crypto').catch(() => null);
  return nodeCryptoPromise;
}
/** Constant-time comparison with universal fallback. */
async function tscEqual(a, b) {
  if (a.length !== b.length) return false;
  const nc = await getNodeCrypto();
  if (nc?.timingSafeEqual) return nc.timingSafeEqual(a, b);
  return a.toString('hex') === b.toString('hex');
}

function amzUrlEncode(s) { return encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()); }

/** AWS SigV4 signer (async WebCrypto; BirrCOS2/R2/any S3-compatible endpoint). */
async function sigv4(cfg, method, path, qs, payload, extraHeaders = {}) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const dateStamp = amzDate.slice(0, 8);
  const host = new URL(cfg.endpoint).host;
  const payloadBytes = payload ?? Buffer.alloc(0);
  const payloadHash = await sha256hex(payloadBytes);
  const canonicalUri = path.split('/').map((seg) => amzUrlEncode(seg)).join('/');
  const params = [];
  for (const [k, v] of new URLSearchParams(qs || '')) params.push([amzUrlEncode(k), amzUrlEncode(v)]);
  params.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1));
  const canonicalQuery = params.map(([k, v]) => `${k}=${v}`).join('&');
  const headers = { host, 'x-amz-date': amzDate, 'x-amz-content-sha256': payloadHash, ...Object.fromEntries(Object.entries(extraHeaders).map(([k, v]) => [k.toLowerCase(), String(v)])) };
  const signedNames = Object.keys(headers).sort();
  const canonicalHeaders = signedNames.map((k) => `${k}:${String(headers[k]).trim()}\n`).join('');
  const signedHeaders = signedNames.join(';');
  const canonicalRequest = [method, canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256hex(Buffer.from(canonicalRequest, 'utf8'))].join('\n');
  let kDate = await hmacRaw(enc.encode('AWS4' + cfg.sk), enc.encode(dateStamp));
  const kRegion = await hmacRaw(kDate, enc.encode(cfg.region));
  const kService = await hmacRaw(kRegion, enc.encode('s3'));
  const kSigning = await hmacRaw(kService, enc.encode('aws4_request'));
  const signature = bytesToHex(await hmacRaw(kSigning, enc.encode(stringToSign)));
  return {
    headers: {
      ...headers,
      Authorization: `AWS4-HMAC-SHA256 Credential=${cfg.ak}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  };
}

async function s3request(cfg, method, path, qs, body, extraHeaders = {}, attempt = 0) {
  const payload = body ?? Buffer.alloc(0);
  const { headers } = await sigv4(cfg, method, path, qs, payload, extraHeaders);
  const url = `${cfg.endpoint}${path}${qs ? `?${qs}` : ''}`;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), cfg.timeoutsMs);
  let res;
  try {
    res = await fetch(url, { method, headers, body: method === 'GET' || method === 'DELETE' || method === 'HEAD' ? undefined : payload, signal: ac.signal });
  } catch (e) {
    if (attempt < cfg.retries) { const wait = res && res.status === 503 ? 1200 : Math.min(400 * (attempt + 1), 1500); await new Promise((r) => setTimeout(r, wait)); return s3request(cfg, method, path, qs, body, extraHeaders, attempt + 1); }
    const err = new Error(`coslayer transport failure: ${e?.message ?? e}`);
    err.status = 503; err.code = 'COSLAYER_TRANSPORT'; throw err;
  } finally { clearTimeout(t); }
  if (res.status >= 500 && attempt < cfg.retries) {
    await new Promise((r) => setTimeout(r, Math.min(400 * (attempt + 1), 1500)));
    return s3request(cfg, method, path, qs, body, extraHeaders, attempt + 1);
  }
  return res;
}

// ── schema validation (declarative, zero-cost, in-memory) ─────────────────────
const TYPE_TESTS = {
  string: (v) => typeof v === 'string',
  number: (v) => typeof v === 'number' && Number.isFinite(v),
  boolean: (v) => typeof v === 'boolean',
  array: (v) => Array.isArray(v),
  object: (v) => v !== null && typeof v === 'object' && !Array.isArray(v),
  json: () => true,
  email: (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
  id: (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(v),
  date: (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v)),
};
function applyDefaults(schema, doc) {
  const out = { ...doc };
  for (const [field, spec] of Object.entries(schema?.fields ?? {})) {
    if (out[field] === undefined && spec?.default !== undefined) out[field] = typeof spec.default === 'function' ? spec.default() : structuredClone(spec.default);
  }
  return out;
}
/** Validate a document against a CoslayerSchema. `partial=true` skips `required`
 *  (update/patch form). Returns `{ ok, errors[], value }`; coerces numbers/booleans
 *  arriving as strings from untyped edges. */
export function validate(schema, doc, { partial = false } = {}) {
  const errors = [];
  if (!schema?.fields) return { ok: true, errors, value: doc };
  const value = { ...doc };
  for (const [field, spec] of Object.entries(schema.fields)) {
    const v = value[field];
    if (v === undefined || v === null) {
      if (!partial && spec?.required) errors.push(`${field}: required`);
      continue;
    }
    const type = spec?.type ?? 'json';
    if (type === 'number' && typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) value[field] = Number(v);
    else if (type === 'boolean' && typeof v === 'string') value[field] = v === 'true' || v === '1';
    const tester = TYPE_TESTS[type];
    if (tester && !tester(value[field])) { errors.push(`${field}: expected ${type}`); continue; }
    if (spec?.enum && !spec.enum.includes(value[field])) errors.push(`${field}: not one of ${JSON.stringify(spec.enum)}`);
    if (typeof value[field] === 'string' || Array.isArray(value[field])) {
      if (spec?.min !== undefined && value[field].length < spec.min) errors.push(`${field}: shorter than ${spec.min}`);
      if (spec?.max !== undefined && value[field].length > spec.max) errors.push(`${field}: longer than ${spec.max}`);
    }
    if (type === 'number') {
      if (spec?.min !== undefined && value[field] < spec.min) errors.push(`${field}: below ${spec.min}`);
      if (spec?.max !== undefined && value[field] > spec.max) errors.push(`${field}: above ${spec.max}`);
    }
    if (spec?.pattern) {
      const re = typeof spec.pattern === 'string' ? new RegExp(spec.pattern) : spec.pattern;
      if (!re.test(String(value[field]))) errors.push(`${field}: pattern mismatch`);
    }
  }
  if (schema?.strict) {
    for (const k of Object.keys(value)) if (!(k in schema.fields) && !['id', 'uid', 'createdAt', 'updatedAt', '_revision'].includes(k)) errors.push(`${k}: unknown field (strict)`);
  }
  return { ok: errors.length === 0, errors, value };
}

// ── filter/sort engine (Lightbase client contract, evaluated in memory) ───────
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
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '%') out += '.*';
    else if (ch === '_') out += '.';
    else out += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`, 'i');
}
function matchFilter(doc, f) {
  if (!f || typeof f !== 'object') return true;
  if (Array.isArray(f.and)) return f.and.every((x) => matchFilter(doc, x));
  if (Array.isArray(f.or)) return f.or.some((x) => matchFilter(doc, x));
  const field = String(f.field ?? '');
  const op = String(f.op ?? 'eq');
  const v = f.value;
  const dv = doc[field];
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
    case 'ilike': { const bare = String(v).replace(/^%+/, '').replace(/%+$/, ''); return sw(dv).toLowerCase().includes(bare.toLowerCase()); }
    case 'startsWith': return sw(dv).toLowerCase().startsWith(String(v).replace(/^%+/, '').replace(/%+$/, '').toLowerCase());
    case 'endsWith': return sw(dv).toLowerCase().endsWith(String(v).replace(/%+$/, '').toLowerCase());
    case 'search': case 'contains': return sw(dv).toLowerCase().includes(String(v).replace(/^%+/, '').replace(/%+$/, '').toLowerCase());
    case 'is': return v === null ? (dv === null || dv === undefined) : dv === v;
    case 'isnot': return v === null ? !(dv === null || dv === undefined) : dv !== v;
    case 'between': return Array.isArray(v) && v.length === 2 ? cmpVal(dv, v[0]) >= 0 && cmpVal(dv, v[1]) <= 0 : dv === v;
    default: throw Object.assign(new Error(`unsupported filter op: ${op}`), { status: 400, code: 'BAD_FILTER' });
  }
}
function parseSort(sort) {
  if (typeof sort !== 'string' || !sort) return [];
  return sort.split(',').map((part) => {
    const [f, dir] = part.split(':');
    return { field: f.trim(), desc: (dir ?? '').trim().toLowerCase() === 'desc' };
  }).filter((s) => s.field);
}
function getPath(doc, pathExpr) {
  return String(pathExpr).split('.').reduce((acc, k) => (acc == null ? acc : acc[k]), doc);
}

// ── realtime (resource-free ETag watch + in-process bus + SSE adapter) ────────
export class CoslayerRealtime {
  constructor({ fetchRevision, channelLimit = 64, defaultIntervalMs = 4000, maxIntervalMs = 60000, log = () => {} } = {}) {
    this.fetchRevision = fetchRevision;
    this.channels = new Map(); // collection -> { subscribers:Set, timer, lastRev, intervalMs, errors }
    this.defaultIntervalMs = defaultIntervalMs;
    this.maxIntervalMs = maxIntervalMs;
    this.channelLimit = channelLimit;
    this.log = log;
  }
  /** Subscribe to change events on a collection. Returns an unsubscribe function.
   *  The watcher only runs while at least one subscriber exists — zero idle cost. */
  subscribe(collection, handler, { intervalMs } = {}) {
    const col = String(collection);
    let ch = this.channels.get(col);
    if (!ch) {
      if (this.channels.size >= this.channelLimit) throw Object.assign(new Error('realtime channel limit reached'), { status: 429, code: 'TOO_MANY_CHANNELS' });
      ch = { subscribers: new Set(), timer: null, lastRev: null, intervalMs: Math.max(500, intervalMs ?? this.defaultIntervalMs), errors: 0, active: false };
      this.channels.set(col, ch);
    }
    ch.subscribers.add(handler);
    if (!ch.active) { ch.active = true; this.log(`realtime: watching ${col} (${ch.intervalMs}ms)`); this._tick(col); }
    return () => this.unsubscribe(collection, handler);
  }
  unsubscribe(collection, handler) {
    const ch = this.channels.get(String(collection));
    if (!ch) return;
    ch.subscribers.delete(handler);
    if (ch.subscribers.size === 0) {
      if (ch.timer) clearTimeout(ch.timer);
      ch.active = false;
      this.channels.delete(String(collection));
      this.log(`realtime: released ${collection}`);
    }
  }
  /** Local publish (same-process fan-out) — for compute-plane-emitted events. */
  publish(collection, event) {
    const ch = this.channels.get(String(collection));
    if (!ch) return 0;
    const payload = { collection: String(collection), at: nowIso(), ...event };
    for (const h of ch.subscribers) { try { h(payload); } catch { /* subscriber faults never kill the bus */ } }
    return ch.subscribers.size;
  }
  async _tick(col) {
    const ch = this.channels.get(col);
    if (!ch || ch.subscribers.size === 0) return;
    try {
      const rev = await this.fetchRevision(col);
      if (rev !== null && rev !== ch.lastRev) {
        const prev = ch.lastRev;
        ch.lastRev = rev;
        ch.errors = 0;
        ch.intervalMs = Math.max(500, this.defaultIntervalMs);
        if (prev !== null) this.publish(col, { type: 'change', revision: rev, previousRevision: prev });
      }
    } catch { ch.errors++; ch.intervalMs = Math.min(this.maxIntervalMs, Math.round(ch.intervalMs * 1.7)); }
    ch.timer = setTimeout(() => this._tick(col), ch.intervalMs);
  }
}

/** SSE adapter for Node servers hosting a coslayer store: returns an (req,res)
 *  handler streaming change events for `collection`. Zero deps. */
export function sseAdapter(realtime, collection, { heartbeatMs = 25000 } = {}) {
  return function handle(req, res) {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(`event: hello\ndata: {"collection":"${String(collection)}","at":"${nowIso()}"}\n\n`);
    const unsub = realtime.subscribe(String(collection), (ev) => {
      res.write(`event: change\ndata: ${JSON.stringify(ev)}\n\n`);
    });
    const hb = setInterval(() => res.write(`: heartbeat ${nowIso()}\n\n`), heartbeatMs);
    req.on('close', () => { clearInterval(hb); unsub(); });
  };
}

// ── CORS (strict, single-env configurable) ────────────────────────────────────
/** Parse an allowed-origin list (array or the ONE comma-separated env var value). */
export function parseAllowedOrigins(list) {
  if (Array.isArray(list)) return list.map((s) => String(s).trim()).filter(Boolean);
  return String(list ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}
export function originAllowed(origin, allowed) {
  const list = parseAllowedOrigins(allowed);
  if (list.includes('*')) return true;
  return list.includes(String(origin ?? ''));
}
/** Strict CORS gate for the app server hosting a coslayer data plane.
 *  Origins come from ONE env var per platform (`<PREFIX>_COSLAYER_ALLOWED_ORIGIN`,
 *  comma-separated) — deny-by-default when the header is absent from the list. */
export function coslayerCorsGate(allowedOrigins) {
  const list = parseAllowedOrigins(allowedOrigins);
  return function gate(origin) {
    const ok = originAllowed(origin, list);
    return {
      allowed: ok,
      headers: ok ? {
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        'access-control-allow-headers': 'content-type,authorization,x-requested-with',
        'access-control-max-age': '86400',
        vary: 'origin',
      } : null,
    };
  };
}

// ── the store ─────────────────────────────────────────────────────────────────
export function createCoslayer({ prefix, collections, usersCol, schemas, realtime, log: logFn,
  rules, requestAllowlist, auditEnabled = true, config: inlineConfig = null, ...rest } = {}) {
  // Bismillah (15 Rojab 1448 AH): the constructor now honours a caller-supplied
  // inline config ({endpoint,bucket,ak,sk,region,prefix,...}). Previously the
  // env was reloaded unconditionally and an inline config was silently
  // dropped — callers embedding coslayer in app code (no env vars for the
  // storage leg) got `null` back with no explanation. Env config remains the
  // default; the inline config overrides per-field; null means "not
  // configured" and is now loudly documentable instead of a surprise.
  //
  // UNIVERSAL SPREAD-SAFETY (15 Rojab 1448 AH, second pass): fleet callers
  // routinely spread a loaded config object into the args ({...cfg, prefix}).
  // The spread carries endpoint/bucket/ak/sk/region/transport AND cfg.prefix —
  // the lowercased STORAGE key prefix — which used to clobber the intended
  // env-scan prefix so loadCoslayerConfig(prefix) matched no envs and the
  // factory returned null (the BirrStore "reading 'query' of null" outage).
  // Every cfg-shaped key from the rest args is now collected into the inline
  // config, the storage prefix is carried separately (never clobbers the
  // env-scan prefix), and a spread is therefore ALWAYS safe.
  const OV = { ...(inlineConfig ?? {}) };
  for (const k of ['endpoint', 'bucket', 'ak', 'sk', 'region', 'transport',
    'timeoutsMs', 'retries', 'cacheTtlMs', 'authSecret', 'allowedOrigins',
    'metered', 'meterWindowMs']) {
    if (rest[k] !== undefined && OV[k] === undefined) OV[k] = rest[k];
  }
  if (rest.accessKeyId && OV.ak === undefined) OV.ak = rest.accessKeyId;
  if (rest.secretAccessKey && OV.sk === undefined) OV.sk = rest.secretAccessKey;
  // storage key prefix: cfg.prefix from a spread must NOT clobber the env-scan
  // prefix — map it to the storage namespace explicitly.
  const storagePrefix = rest.prefix ?? (inlineConfig && inlineConfig.prefix);
  const cfg = (OV.endpoint || OV.bucket || OV.ak)
    ? { ...(loadCoslayerConfig(prefix) ?? {}), ...OV }
    : loadCoslayerConfig(prefix);
  if (!cfg) return null;
  if (storagePrefix && String(storagePrefix).toLowerCase() !== String(prefix).toLowerCase()) {
    cfg.prefix = String(storagePrefix).toLowerCase();
  }
  // the OV path can build cfg from overrides alone (env absent for this
  // prefix) — the storage key namespace still needs its default.
  if (!cfg.prefix) cfg.prefix = String(prefix).toLowerCase();
  // INLINE-CONFIG DEFAULTS (21 Rojab 1448 AH): env-built configs get sane
  // defaults from loadCoslayerConfig, but a config assembled purely from
  // overrides ({endpoint,bucket,ak,sk}) used to leave timeoutsMs/retries/
  // cacheTtlMs undefined — s3request's setTimeout(undefined) fired instantly
  // and every request aborted. Every transport-tuning field now carries its
  // default no matter which path built the config.
  if (!Number.isFinite(Number(cfg.timeoutsMs)) || Number(cfg.timeoutsMs) <= 0) cfg.timeoutsMs = 15000;
  if (!Number.isFinite(Number(cfg.retries)) || Number(cfg.retries) < 0) cfg.retries = 14;
  if (!Number.isFinite(Number(cfg.cacheTtlMs)) || Number(cfg.cacheTtlMs) < 0) cfg.cacheTtlMs = 10000;
  if (cfg.meterWindowMs === undefined) cfg.meterWindowMs = 250;
  const PLATFORM = String(prefix).toLowerCase();
  const log = logFn ?? ((m) => console.log(`[coslayer:${PLATFORM}] ${m}`));
  const tables = new Map();      // col -> { docs: Map, meta: {schemaVersion}, loadedAt }
  const ledger = new Map();     // (7) checksum ledger: col -> CRC32 of the persisted table JSON
  const etags = new Map();       // col -> ETag string | null
  const etagCaps = new Map();    // provider capability cache: endpoint/bucket -> conditional PUTs supported?
  const locks = new Map();       // col -> Promise (writer serialization)

  // ── METERED MODE (21 Rojab 1448 AH) ────────────────────────────────────────
  // Env: <PREFIX>_COSLAYER_METERED | FLEET_COSLAYER_METERED | COSLAYER_METERED
  // ('1'/'true'/'on'/'yes') or cfg.metered. Default OFF — OFF is production
  // posture: one transport request per operation, nothing deferred.
  //
  // Metered mode shapes traffic for rate-limited S3-compatible providers
  // (e.g. the HF 5k-requests / 5-minutes limit): every burst of concurrent
  // operations inside one short window (METER_WINDOW_MS, default 250ms) costs
  // the provider roughly ONE request per table — 1m concurrent reads of the
  // same table collapse into a single GET (single-flight), and every write
  // landing inside the window rides ONE deferred flush PUT. Conflicts are
  // impossible to LOSE: mutations hit the in-memory table synchronously (so
  // read-your-writes holds on the writer and on every local reader), while the
  // deferred flush still goes through conditional PUT + 412 reload-and-merge —
  // a flush can never clobber another writer's landed docs; the window only
  // widens the race, the merge closes it.
  const METERED = cfg.metered === true;
  const METER_WINDOW_MS = Math.max(25, Number(cfg.meterWindowMs ?? 250) || 250);
  const inflightLoads = new Map(); // col -> Promise<table> — single-flight GETs
  const dirtyCols = new Map();     // col -> true (unflushed in-memory mutations)
  const flushTimers = new Map();   // col -> Timeout (window deadline)

  async function meteredFlush(col, attempt = 0) {
    dirtyCols.delete(col);
    const t = tables.get(col);
    if (!t) return true;
    let ok = false;
    try { ok = await persistTable(col, t); }
    catch (e) {
      if (attempt < 6) {
        await new Promise((r) => setTimeout(r, Math.min(500 * (attempt + 1), 4000)));
        return meteredFlush(col, attempt + 1);
      }
      log(`metered flush ${col} failed after retries: ${e?.message ?? e}`);
      dirtyCols.set(col, true);
      return false;
    }
    if (ok) return true;
    // 412: another writer landed between our read and our deferred flush.
    // persistTable already reloaded the FRESH table into `tables` — merge our
    // in-memory intent over it (memory is the latest intent; tombstoned docs
    // remove), then re-put. Bounded retries; give up by re-arming the window.
    if (attempt >= 6) {
      log(`metered flush ${col} contention exceeded — re-armed`);
      dirtyCols.set(col, true);
      scheduleFlush(col);
      return false;
    }
    const fresh = tables.get(col);
    if (fresh && fresh !== t) {
      for (const [k, v] of t.docs) { if (v._deleted) fresh.docs.delete(k); else fresh.docs.set(k, v); }
      fresh.loadedAt = Date.now();
    }
    return meteredFlush(col, attempt + 1);
  }

  function scheduleFlush(col) {
    dirtyCols.set(col, true);
    if (flushTimers.has(col)) return;
    const timer = setTimeout(() => {
      flushTimers.delete(col);
      meteredFlush(col).catch((e) => log(`metered flush ${col}: ${e?.message ?? e}`));
    }, METER_WINDOW_MS);
    if (timer.unref) timer.unref();
    flushTimers.set(col, timer);
  }

  /** Await every pending metered flush (graceful shutdown, seeders, tests). */
  async function flushAll() {
    const cols = [...new Set([...dirtyCols.keys(), ...flushTimers.keys()])];
    for (const [c, t] of flushTimers) { clearTimeout(t); }
    flushTimers.clear();
    await Promise.all(cols.map((c) => meteredFlush(c).catch((e) => log(`metered flushAll ${c}: ${e?.message ?? e}`))));
    if (dirtyCols.size > 0) { await new Promise((r) => setTimeout(r, METER_WINDOW_MS)); return flushAll(); }
  }

  /** single-flight table loads: every concurrent reader of one table shares ONE GET. */
  function loadTableShared(col, runner) {
    if (inflightLoads.has(col)) return inflightLoads.get(col);
    const p = Promise.resolve().then(runner).finally(() => inflightLoads.delete(col));
    inflightLoads.set(col, p);
    return p;
  }
  const schemasById = new Map(Object.entries(schemas ?? {}));
  const hooks = new Map();       // event -> Set(fn)
  const usersTable = usersCol ?? `${PLATFORM}_users`;
  const ALL = new Set([...(collections ?? []), usersTable]);
  const allowedOrigins = cfg.allowedOrigins;

  // ── SECURITY LAYER (12 Rojab 1448 AH — SECURITY_ROADMAP items 1,2,3,5,10) ──
  // (2) Row-level rules: { collection: { read(doc, principal), write(doc, principal, op) } }
  const rulesById = new Map(Object.entries(rules ?? {}));
  // (10) Request-path allowlist: prefix strings; empty = everything allowed.
  const allowPrefixes = (Array.isArray(requestAllowlist) ? requestAllowlist
    : String(envVal(prefix, 'REQUEST_ALLOWLIST', '') ?? '').split(',').map((s) => s.trim()).filter(Boolean));
  // (5) Token-bucket rate limiter keyed by any string (collection+principal).
  const buckets = new Map();
  function rateLimit(key, perMin = 60, burst = perMin) {
    const now = Date.now();
    let b = buckets.get(key);
    if (!b) { b = { tokens: burst, last: now }; buckets.set(key, b); }
    const refill = ((now - b.last) / 60_000) * perMin;
    b.tokens = Math.min(burst, b.tokens + refill);
    b.last = now;
    if (b.tokens < 1) return { ok: false, remaining: 0 };
    b.tokens -= 1;
    return { ok: true, remaining: Math.floor(b.tokens) };
  }
  // (3) Audit event stream: append-only rows {at, actor, action, target, detail}.
  const auditTable = `${PLATFORM}_audit`;
  async function audit(actor, action, target, detail) {
    if (!auditEnabled) return;
    try {
      await write(auditTable, (docs) => {
        const id = mintId();
        docs.set(id, { id, at: nowIso(), actor: String(actor ?? 'system'), action: String(action), target: String(target), detail: detail ?? {}, _deleted: false, _revision: 1, createdAt: nowIso(), updatedAt: nowIso() });
      });
    } catch (e) { log(`audit write deferred: ${e?.message}`); }
  }
  // (1) Field-level redaction: field { hidden: true, roles: ['admin'] } — hidden
  // fields NEVER leave the compute plane unless the principal carries a listed
  // role (absent roles list = admin-only).
  function redactDoc(doc, principal, col) {
    const schema = schemasById.get(String(col ?? doc?.__col ?? ''));
    if (!schema?.fields || !doc) return doc;
    const roles = principal?.roles ?? [];
    const isAdmin = roles.includes('admin') || principal?.admin === true;
    const out = { ...doc };
    for (const [field, spec] of Object.entries(schema.fields)) {
      if (spec?.hidden && !isAdmin && !(spec.roles ?? []).some((r) => roles.includes(r))) {
        delete out[field];
        out._redacted = Array.isArray(out._redacted) ? [...out._redacted, field] : [field];
      }
    }
    return out;
  }
  function ruleFor(col) { return rulesById.get(col) ?? null; }

  class NotFound extends Error { constructor(m) { super(m); this.status = 404; this.code = 'NOT_FOUND'; } }

  const tableKey = (col) => `/${cfg.bucket}/${cfg.prefix}/tables/${col}.lbz`;
  const schemaKey = (col) => `/${cfg.bucket}/${cfg.prefix}/schemas/${col}.json`;

  async function loadTable(col, force = false) {
    // METERED ordering guarantee: a force reload must never observe the wire
    // BEHIND our own deferred flush — land our writes first, then reload.
    if (METERED && force && (dirtyCols.has(col) || flushTimers.has(col))) await meteredFlush(col);
    if (!force && tables.has(col)) {
      const cached = tables.get(col);
      // metered: a pending flush means the in-memory table is AHEAD of the
      // wire — serve it (read-your-writes across the window).
      const pending = METERED && (dirtyCols.has(col) || flushTimers.has(col));
      if (pending || cfg.cacheTtlMs <= 0 || Date.now() - cached.loadedAt < cfg.cacheTtlMs) return cached;
      return loadTable(col, true); // cross-writer freshness (another process may have written)
    }
    const runner = async () => {
      let res = await s3request(cfg, 'GET', tableKey(col));
      if (res.status === 404) {
        // LEGACY CASE TOLERANCE (13 Rojab 1448 AH): objects written before the
        // lowercase normalization carry an UPPERCASE prefix — retry once.
        const upperKey = tableKey(col).replace(`${cfg.bucket}/${cfg.prefix}/`, `${cfg.bucket}/${cfg.prefix.toUpperCase()}/`);
        if (upperKey !== tableKey(col)) {
          const r2 = await s3request(cfg, 'GET', upperKey);
          if (r2.status === 200) res = r2;
        }
      }
      if (res.status === 404) {
        // EMPTY-CACHED tables are marked ephemeral: a cross-writer seed may land this
        // table at any moment — persisting our empty cache would clobber it.
        const empty = { docs: new Map(), meta: { v: 1, schemaVersion: 0 }, loadedAt: Date.now(), ephemeralEmpty: true };
        tables.set(col, empty); etags.set(col, null);
        return empty;
      }
      if (!res.ok) { const detail = await res.text().catch(() => ''); throw Object.assign(new Error(`coslayer GET table failed (${res.status}): ${detail.slice(0, 140)}`), { status: 502, code: 'COSLAYER_READ' }); }
      etags.set(col, res.headers.get('etag'));
      // BismiLLAH (24 Rojab 1448AH — CORRUPT-TABLE SELF-HEAL): a truncated or
      // corrupted LBZ object (partial PUT, interrupted flush) used to fail the
      // decode on EVERY subsequent read — the fleet probe engine then retried
      // the same corrupt load forever (probe_result insert failed loop) and the
      // constant decode attempts pegged the box's CPU budget, starving request
      // handling (the live "auth not working" outage). The heal: quarantine the
      // corrupt bytes once under .corrupt-<ts>, replace the table with a fresh
      // empty one, and continue. History is lost honestly (and logged) — the
      // platform keeps serving instead of wedging forever.
      const body = Buffer.from(await res.arrayBuffer());
      let raw;
      try {
        raw = await lbzDecode(body);
      } catch (e) {
        if (!/LBZ|lbz/.test(String(e?.message ?? e))) throw e;
        const quarantineKey = `${tableKey(col)}.corrupt-${Date.now()}`;
        try { await s3request(cfg, 'PUT', quarantineKey, '', body, { 'content-type': 'application/octet-stream' }); } catch { /* quarantine best-effort */ }
        log(`${col}: corrupt LBZ quarantined (${e?.message ?? e}) — table reset to empty; probe/audit history for this collection starts fresh`);
        const empty = { docs: new Map(), meta: { v: 1, schemaVersion: 0 }, loadedAt: Date.now() };
        tables.set(col, empty); etags.set(col, null);
        try { await persistTable(col, empty); } catch { /* the next write persists it */ }
        return empty;
      }
      let parsed;
      try {
        parsed = JSON.parse(raw.toString('utf8'));
      } catch (e) {
        const quarantineKey = `${tableKey(col)}.corrupt-${Date.now()}`;
        try { await s3request(cfg, 'PUT', quarantineKey, '', body, { 'content-type': 'application/octet-stream' }); } catch { /* quarantine best-effort */ }
        log(`${col}: corrupt table JSON quarantined (${e?.message ?? e}) — table reset to empty`);
        const empty = { docs: new Map(), meta: { v: 1, schemaVersion: 0 }, loadedAt: Date.now() };
        tables.set(col, empty); etags.set(col, null);
        try { await persistTable(col, empty); } catch { /* the next write persists it */ }
        return empty;
      }
      const docs = new Map(Object.entries(parsed?.docs ?? {}));
      const meta = { v: 1, schemaVersion: Number(parsed?.meta?.schemaVersion ?? 0) };
      const t = { docs, meta, loadedAt: Date.now() };
      tables.set(col, t);
      await migrateTable(col, t); // automatic schema backfill (defaults for new fields)
      return t;
    };
    // METERED single-flight: every concurrent first-load of one table shares ONE GET.
    return METERED ? loadTableShared(col, runner) : runner();
  }

  /** Automatic, resource-free schema migration: when a collection's schema version
   *  is raised, existing docs are backfilled with field defaults in one pass. */
  async function migrateTable(col, t) {
    const schema = schemasById.get(col);
    const target = Number(schema?.version ?? 0);
    if (!schema || !target || t.meta.schemaVersion >= target) return;
    let changed = 0;
    for (const [, doc] of t.docs) {
      const filled = applyDefaults(schema, doc);
      for (const k of Object.keys(filled)) if (doc[k] === undefined) { doc[k] = filled[k]; changed++; }
    }
    t.meta.schemaVersion = target;
    if (changed > 0) { if (METERED) scheduleFlush(col); else await persistTable(col, t); }
    log(`${col}: schema migration applied (v${target}, ${changed} backfills)`);
  }

  function serializeWrite(col, fn) {
    const prev = locks.get(col) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    locks.set(col, next.catch(() => {}));
    return next;
  }

  async function persistTable(col, t) {
    // EMPTY-PERSIST GUARD (13 Rojab 1448 AH): never clobber a table whose disk
    // state may hold another writer's docs with our own empty cache. A real
    // insert/update always clears ephemeralEmpty before persist is called.
    const cur = tables.get(col);
    if (cur?.ephemeralEmpty && cur.docs.size === 0 && !cur.forcePersist) return;
    const table = { v: 1, meta: t.meta, docs: Object.fromEntries(t.docs) };
    const body = await lbzEncode(Buffer.from(JSON.stringify(table), 'utf8'));
    const extra = {};
    const etag = etags.get(col);
    const capKey = `${cfg.endpoint}/${cfg.bucket}`;
    const etagCap = etagCaps.get(capKey);
    if (etagCap !== false) {
      if (etag) {
        extra['If-Match'] = etag;
      } else {
        // FIRST-WRITE PROTECTION (13 Rojab 1448 AH): a 404-cached table has no
        // etag — an unconditional PUT would silently clobber another writer's
        // docs that landed after our read. If-None-Match:* turns that PUT into
        // a create-if-absent: on 412 we reload and retry with fresh docs.
        extra['If-None-Match'] = '*';
      }
    }
    let res = await s3request(cfg, 'PUT', tableKey(col), '', body, extra);
    // PROVIDER CAPABILITY FALLBACK (18 Rojab 1448 AH): some s3-compatible
    // providers (Rabata) answer conditional PUTs with 501 Not Implemented —
    // they simply do not implement If-Match/If-None-Match. Remember that per
    // endpoint+bucket and retry ONCE with an unconditional PUT: the write-path
    // reload-and-merge below still guards against clobbering concurrent
    // writers on providers that can't do server-side preconditions.
    if (res.status === 501 && (extra['If-Match'] || extra['If-None-Match'])) {
      etagCaps.set(capKey, false);
      const bare = {};
      res = await s3request(cfg, 'PUT', tableKey(col), '', body, bare);
    }
    if (res.status === 412) {
      await loadTable(col, true);
      return false;
    }
    if (!res.ok) throw Object.assign(new Error(`coslayer PUT table failed (${res.status})`), { status: 502, code: 'COSLAYER_WRITE' });
    etags.set(col, res.headers.get('etag'));
    ledger.set(col, crc32(Buffer.from(JSON.stringify(Object.fromEntries(t.docs)), 'utf8'))); // (7) canonical checksum ledger
    t.loadedAt = Date.now();
    return true;
  }

  /** engine-parity id resolution: fleet rows carry BOTH `id` (engine-minted) and
   *  `uid` (logical); get/update/delete resolve either, exactly like the live
   *  Lightbase planes the fleet apps were built against. */
  function resolveDoc(t, id) {
    if (t.docs.has(String(id))) return String(id);
    for (const [k, d] of t.docs) if (!d._deleted && String(d.uid ?? '') === String(id)) return k;
    return null;
  }

  function docOut(doc) {
    const o = { ...doc };
    delete o._deleted; delete o._deletedAt; delete o._revision; delete o._pass; delete o.sessions;
    return o;
  }

  async function runHook(event, payload) {
    const set = hooks.get(event);
    if (!set) return payload;
    let out = payload;
    for (const h of set) out = (await h(out)) ?? out;
    return out;
  }

  async function write(col, mutator) {
    return serializeWrite(col, async () => {
      // Capture the pre-write in-memory truth BEFORE any reload: the provider
      // may serve stale reads (read-after-write lag), so a reload-driven write
      // must resurrect every doc we know exists but the stale snapshot misses.
      const prevDocs = new Map(tables.get(col)?.docs ?? []);
      let t = await loadTable(col, false);
      // attempt-0 merge: if loadTable served a stale snapshot (read-after-write
      // lag on the provider), resurrect the docs we know exist that it missed.
      // Tombstoned docs never resurrect (the fresh snapshot still carries them).
      for (const [k, v] of prevDocs) if (!v._deleted && !t.docs.has(k)) t.docs.set(k, v);
      for (let attempt = 0; attempt < 6; attempt++) {
        if (attempt > 0) {
          // RELOAD-AND-MERGE (15 Rojab 1448 AH): a strict provider rejects the
          // PUT with 412 (etag moved) and a laggy provider may serve a STALE
          // read on the retry. Reloading alone would DROP every mutation the
          // stale snapshot doesn't know about and the mutator would re-apply
          // only the LATEST one — exactly the sequential-write clobber the
          // fleet hit (stores kept 1 of 3, bindings reverted). Merge the
          // in-memory truth (both the working table and the pre-write snapshot)
          // back into the fresh snapshot before retrying. Soft-deleted docs do
          // not resurrect.
          const fresh = await loadTable(col, true);
          for (const src of [prevDocs, t.docs]) {
            for (const [k, v] of src) if (!v._deleted && !fresh.docs.has(k)) fresh.docs.set(k, v);
          }
          t = fresh;
        }
        const result = await mutator(t.docs);
        // METERED (21 Rojab 1448 AH): the mutation is already applied to the
        // in-memory table — read-your-writes holds for every local reader. The
        // transport PUT is deferred to the window deadline; one flush carries
        // every mutation that lands inside the window (1m ops ≈ 1 request).
        // Contention is resolved at flush time via conditional PUT + merge.
        if (METERED) { scheduleFlush(col); return result; }
        const ok = await persistTable(col, t);
        if (ok) return result;
      }
      throw Object.assign(new Error('table write contention exceeded'), { status: 503, code: 'CONTENTION' });
    });
  }

  // ── document ops (Lightbase client contract + coslayer extensions) ──
  async function query(collection, q = {}) {
    const col = String(collection);
    ALL.add(col);
    const t = await loadTable(col);
    const principal = q?._principal ?? q?.principal ?? null;
    const rr = ruleFor(col)?.read;
    let docs = [...t.docs.values()].filter((d) => !d._deleted);
    if (rr) docs = docs.filter((d) => rr(d, principal) === true); // (2) row-level read rule
    if (q.filter) docs = docs.filter((d) => matchFilter(d, q.filter));
    const sorts = parseSort(q.sort);
    if (sorts.length) {
      docs.sort((a, b) => {
        for (const s of sorts) {
          const c = cmpVal(getPath(a, s.field), getPath(b, s.field));
          if (c !== 0) return s.desc ? -c : c;
        }
        return 0;
      });
    }
    const total = docs.length;
    const limit = Math.min(Math.max(Number(q.limit ?? 50) || 50, 1), 1000);
    const offset = Math.max(Number(q.cursor?.offset ?? 0) || 0, 0);
    let data = docs.slice(offset, offset + limit);
    if (q.select) {
      const fields = String(q.select).split(',').map((s) => s.trim()).filter(Boolean);
      data = data.map((d) => Object.fromEntries(fields.map((f) => [f, getPath(d, f)]).filter(([, v]) => v !== undefined)));
    }
    data = data.map((d) => redactDoc(docOut(d), principal, col)); // (1) field redaction
    return { data, total: q.withCount ? total : data.length, hasMore: offset + data.length < total, nextCursor: { offset: offset + data.length } };
  }

  async function get(collection, id, opts = {}) {
    const col = String(collection);
    const t = await loadTable(col);
    const key = resolveDoc(t, id);
    const doc = key ? t.docs.get(key) : null;
    const principal = opts?.principal ?? null;
    const rr = ruleFor(col)?.read;
    if (doc && rr && rr(doc, principal) !== true) throw new NotFound(`document ${id} not found in ${col}`); // (2)
    if (!doc || doc._deleted) throw new NotFound(`document ${id} not found in ${col}`);
    return redactDoc(docOut(doc), principal, col); // (1)
  }

  async function insert(collection, rawDoc, opts = {}) {
    const col = String(collection);
    const principal = opts?.principal ?? null;
    const wr = ruleFor(col)?.write;
    if (wr && wr(rawDoc ?? {}, principal, 'insert') !== true) throw Object.assign(new Error(`write rule rejected insert in ${col}`), { status: 403, code: 'WRITE_RULE' }); // (2)
    const schema = schemasById.get(col);
    let doc = schema ? applyDefaults(schema, rawDoc ?? {}) : (rawDoc ?? {});
    if (schema) {
      const v = validate(schema, doc, { partial: false });
      if (!v.ok) throw Object.assign(new Error(`schema validation failed: ${v.errors.join('; ')}`), { status: 422, code: 'VALIDATION_FAILED', errors: v.errors });
      doc = v.value;
    }
    doc = (await runHook('beforeInsert', { collection: col, doc }))?.doc ?? doc;
    const id = mintId();
    // CALLER-ID PARITY (21 Rojab 1448 AH): fleet-era rows carry BOTH `id`
    // (engine-minted key) and `uid` (the CALLER's logical id). When a caller
    // supplies its own id (prodesign register inserts `id: nid()` and then
    // reads the row back by THAT id), the minted key must NOT silently
    // discard the caller's identity — preserve it in `uid` so resolveDoc
    // (key OR uid) finds the row exactly like the Lightbase planes did.
    const callerId = (doc && (doc.id ?? doc.uid)) !== undefined ? String(doc.id ?? doc.uid) : null;
    const out = await write(col, (docs) => {
      const record = { _revision: 1, _deleted: false, createdAt: doc.createdAt ?? nowIso(), updatedAt: nowIso(), ...doc, id };
      if (callerId && record.uid === undefined) record.uid = callerId;
      docs.set(id, record);
      return { document: docOut(record) };
    });
    await runHook('afterInsert', out);
    await audit(principal?.sub ?? principal?.id ?? 'system', 'insert', `${col}/${id}`, { collection: col }); // (3)
    realtimeBus.publish(col, { type: 'insert', id, document: out.document });
    return out;
  }

  async function update(collection, id, patch, ifMatch, opts = {}) {
    const col = String(collection);
    const principal = opts?.principal ?? null;
    const wr = ruleFor(col)?.write;
    if (wr && wr(patch ?? {}, principal, 'update') !== true) throw Object.assign(new Error(`write rule rejected update in ${col}`), { status: 403, code: 'WRITE_RULE' }); // (2)
    const schema = schemasById.get(col);
    if (schema) {
      const v = validate(schema, patch ?? {}, { partial: true });
      if (!v.ok) throw Object.assign(new Error(`schema validation failed: ${v.errors.join('; ')}`), { status: 422, code: 'VALIDATION_FAILED', errors: v.errors });
      patch = v.value;
    }
    patch = (await runHook('beforeUpdate', { collection: col, id, patch }))?.patch ?? patch;
    const out = await write(col, (docs) => {
      const key = resolveDoc({ docs }, id) ?? String(id);
      const cur = docs.get(key);
      if (!cur || cur._deleted) throw new NotFound(`document ${id} not found in ${col}`);
      if (ifMatch !== undefined && Number(cur._revision) !== Number(ifMatch)) {
        throw Object.assign(new Error('revision mismatch (If-Match)'), { status: 412, code: 'PRECONDITION_FAILED' });
      }
      if (schema) for (const [f, spec] of Object.entries(schema.fields)) if (spec?.immutable && patch[f] !== undefined && cur[f] !== patch[f]) delete patch[f];
      const next = { ...cur, ...patch, _revision: Number(cur._revision ?? 1) + 1, updatedAt: nowIso() };
      docs.set(key, next);
      return { document: docOut(next) };
    });
    await runHook('afterUpdate', out);
    await audit(principal?.sub ?? principal?.id ?? 'system', 'update', `${col}/${id}`, { collection: col }); // (3)
    realtimeBus.publish(col, { type: 'update', id, document: out.document });
    return out;
  }

  /** coslayer extension: patch = update (alias with friendlier name). */
  const patch = update;

  async function del(collection, id, opts = {}) {
    const col = String(collection);
    const principal = opts?.principal ?? null;
    const wr = ruleFor(col)?.write;
    if (wr) {
      const t0 = await loadTable(col);
      const key0 = resolveDoc(t0, id);
      const cur0 = key0 ? t0.docs.get(key0) : null;
      if (cur0 && wr(cur0, principal, 'delete') !== true) throw Object.assign(new Error(`write rule rejected delete in ${col}`), { status: 403, code: 'WRITE_RULE' }); // (2)
    }
    await runHook('beforeDelete', { collection: col, id });
    await write(col, (docs) => {
      const key = resolveDoc({ docs }, id) ?? String(id);
      const cur = docs.get(key);
      if (!cur || cur._deleted) return;
      docs.set(key, { ...cur, _deleted: true, _deletedAt: nowIso(), _revision: Number(cur._revision ?? 1) + 1 });
    });
    await runHook('afterDelete', { collection: col, id });
    await audit(principal?.sub ?? principal?.id ?? 'system', 'delete', `${col}/${id}`, { collection: col }); // (3)
    realtimeBus.publish(col, { type: 'delete', id });
  }

  /** coslayer extension: upsert by id/uid or by a match filter. */
  async function upsert(collection, doc, { match } = {}) {
    const col = String(collection);
    const t = await loadTable(col);
    let existing = null;
    if (doc?.id || doc?.uid) {
      const key = resolveDoc(t, doc.id ?? doc.uid);
      if (key) existing = t.docs.get(key);
    } else if (match) {
      existing = [...t.docs.values()].find((d) => !d._deleted && matchFilter(d, match)) ?? null;
    }
    if (existing) {
      const { id, ...rest } = doc;
      const out = await update(col, existing.id, rest);
      return { created: false, document: out.document };
    }
    const out = await insert(col, doc);
    return { created: true, document: out.document };
  }

  async function list(collection, q = {}) {
    const r = await query(collection, q);
    return { items: r.data, data: r.data, total: r.total, hasMore: r.hasMore, nextCursor: r.nextCursor };
  }

  /** coslayer extension: count by filter; exists = count > 0. */
  async function count(collection, filter) {
    const t = await loadTable(String(collection));
    let docs = [...t.docs.values()].filter((d) => !d._deleted);
    if (filter) docs = docs.filter((d) => matchFilter(d, filter));
    return docs.length;
  }
  async function exists(collection, idOrFilter) {
    if (idOrFilter && typeof idOrFilter === 'object') return (await count(collection, idOrFilter)) > 0;
    const t = await loadTable(String(collection));
    const key = resolveDoc(t, idOrFilter);
    return Boolean(key && t.docs.get(key) && !t.docs.get(key)._deleted);
  }

  /** coslayer extension: batch — serialized atomic-in-intent operation list.
   *  Each op is applied through the same per-table writer serialization; a thrown
   *  op stops the batch and reports the completed count honestly. */
  async function batch(ops = []) {
    const results = [];
    for (const op of ops) {
      try {
        if (op.op === 'insert') results.push({ op: 'insert', ok: true, ...(await insert(op.collection, op.doc)) });
        else if (op.op === 'update') results.push({ op: 'update', ok: true, ...(await update(op.collection, op.id, op.patch, op.ifMatch)) });
        else if (op.op === 'upsert') results.push({ op: 'upsert', ok: true, ...(await upsert(op.collection, op.doc, { match: op.match })) });
        else if (op.op === 'delete') { await del(op.collection, op.id); results.push({ op: 'delete', ok: true, id: op.id }); }
        else throw Object.assign(new Error(`unsupported batch op: ${op?.op}`), { status: 400, code: 'BAD_BATCH_OP' });
      } catch (e) {
        results.push({ op: op?.op, ok: false, error: e?.message, code: e?.code });
        throw Object.assign(new Error(`batch stopped after ${results.filter((r) => r.ok).length} applied: ${e?.message}`), { status: e?.status ?? 500, code: e?.code ?? 'BATCH_FAILED', results });
      }
    }
    return { applied: results.length, results };
  }

  /** coslayer extension: schema registration (persisted as a plain JSON object in
   *  the bucket; self-healing on later boots — never boot-reliant for correctness). */
  async function defineSchema(collection, schema) {
    const col = String(collection);
    const existing = schemasById.get(col);
    // (6) IMMUTABLE SCHEMA LOCK: once locked, the SAME version can never be
    // re-defined — deliberate mutation rides a version BUMP (the migration
    // path applies defaults automatically). Secure AND easy to evolve.
    if (existing?.locked && Number(schema?.version ?? 0) <= Number(existing.version ?? 0)) {
      throw Object.assign(new Error(`schema ${col} is locked at v${existing.version} — raise the schema version to migrate`), { status: 423, code: 'SCHEMA_LOCKED' });
    }
    schemasById.set(col, schema);
    ALL.add(col);
    try {
      await s3request(cfg, 'PUT', schemaKey(col), '', Buffer.from(JSON.stringify({ collection: col, ...schema, registeredAt: nowIso() }), 'utf8'), { 'content-type': 'application/json' });
    } catch (e) { log(`${col}: schema persist failed (in-memory kept): ${e?.message}`); }
    // immediate migration pass: defaults backfill without waiting for a reload
    try { const t = await loadTable(col, true); await migrateTable(col, t); } catch { /* table may not exist yet */ }
    return { collection: col, version: schema?.version ?? 0 };
  }

  /** ensureCollection — REAL bootstrap now: registers the collection, persists its
   *  schema (if any), and materializes an empty table object on first use. */
  async function ensureCollection(collection, schema) {
    const col = String(collection ?? '');
    if (!col) return { created: false };
    let created = !ALL.has(col);
    ALL.add(col);
    if (schema) { await defineSchema(col, schema); created = true; }
    await loadTable(col);
    return { created };
  }

  /** coslayer extension: list registered collections (memory union with bucket
   *  `tables/` listing so cross-writer collections are never invisible). */
  async function listCollections() {
    const res = await s3request(cfg, 'GET', `/${cfg.bucket}`, 'list-type=2&prefix=' + amzUrlEncode(`${cfg.prefix}/tables/`) + '&max-keys=1000');
    const names = new Set(ALL);
    if (res.ok) {
      const xml = await res.text();
      for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) {
        const n = decodeURIComponent(m[1]).replace(`${cfg.prefix}/tables/`, '').replace(/\.lbz$/, '');
        if (n) names.add(n);
      }
    }
    return { items: [...names].map((name) => ({ name })), data: [...names].map((name) => ({ name })) };
  }

  // (7) Integrity: recompute every in-memory table's CRC against the ledger
  // written at persist time — cross-writer corruption or manual tampering is
  // detectable without any external tooling.
  function integrityCheck() {
    const out = { ok: true, checked: 0, tables: {} };
    for (const [col, t] of tables) {
      const expect = ledger.get(col);
      if (expect === undefined) continue; // table never persisted this process
      const got = crc32(Buffer.from(JSON.stringify(Object.fromEntries(t.docs)), 'utf8'));
      out.checked++;
      out.tables[col] = { expect, got, match: expect === got };
      if (expect !== got) out.ok = false;
    }
    return out;
  }
  // (4) Signed URL passthrough: bucket-native presigned GET/PUT with a short
  // TTL (SigV4 query signing, UNSIGNED-PAYLOAD) — large media never rides the
  // app servers.
  async function presign(method, key, { expiresSec = 300 } = {}) {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const dateStamp = amzDate.slice(0, 8);
    const host = new URL(cfg.endpoint).host;
    const canonicalUri = String(key).split('/').map((seg) => amzUrlEncode(seg)).join('/');
    const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
    const params = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', `${cfg.ak}/${scope}`],
      ['X-Amz-Date', amzDate],
      ['X-Amz-Expires', String(Math.max(1, Math.min(Number(expiresSec) || 300, 604800)))],
      ['X-Amz-SignedHeaders', 'host'],
    ].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const canonicalQuery = params.map(([k, v]) => `${amzUrlEncode(k)}=${amzUrlEncode(v)}`).join('&');
    const canonicalRequest = [String(method).toUpperCase(), canonicalUri, canonicalQuery, `host:${host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256hex(Buffer.from(canonicalRequest, 'utf8'))].join('\n');
    const kDate = await hmacRaw(enc.encode('AWS4' + cfg.sk), enc.encode(dateStamp));
    const kRegion = await hmacRaw(kDate, enc.encode(cfg.region));
    const kService = await hmacRaw(kRegion, enc.encode('s3'));
    const kSigning = await hmacRaw(kService, enc.encode('aws4_request'));
    const signature = bytesToHex(await hmacRaw(kSigning, enc.encode(stringToSign)));
    return `${cfg.endpoint}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  }
  async function auditTail(limit = 50) { return (await query(auditTable, { limit, sort: 'at:desc' })).data; } // (3)
  async function health() {
    try {
      const res = await s3request(cfg, 'GET', tableKey(usersTable));
      if (!(res.status === 200 || res.status === 404)) return false;
    } catch { return false; }
    return integrityCheck().ok; // (7) tampered tables = unhealthy
  }

  // ── bounded aggregate (COUNT form only — honest scope) ──
  async function aggregate(collection, pipeline) {
    if (typeof pipeline !== 'string') {
      throw Object.assign(new Error('aggregate accepts a SQL COUNT string on the coslayer'), { status: 400, code: 'BAD_AGGREGATE' });
    }
    const m = pipeline.match(/^\s*SELECT\s+COUNT\(\*\)\s+AS\s+(\w+)\s+FROM\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+WHERE\s+(.+?))?\s*;?\s*$/i);
    if (!m) throw Object.assign(new Error('aggregate: only SELECT COUNT(*) AS n FROM col [WHERE field = value (AND …)] is supported on the coslayer'), { status: 400, code: 'BAD_AGGREGATE' });
    const t = await loadTable(m[2]);
    let docs = [...t.docs.values()].filter((d) => !d._deleted);
    const where = m[3];
    if (where) {
      const parts = where.split(/\s+AND\s+/i).map((p) => p.trim()).filter(Boolean);
      for (const p of parts) {
        const pm = p.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*'(.*)'\s*$/);
        if (!pm) throw Object.assign(new Error('aggregate: unsupported WHERE predicate'), { status: 400, code: 'BAD_AGGREGATE' });
        const val = pm[2].replace(/''/g, "'");
        docs = docs.filter((d) => d[pm[1]] === val || String(d[pm[1]] ?? '') === val);
      }
    }
    return { data: [{ [m[1]]: docs.length }], rows: [{ [m[1]]: docs.length }] };
  }

  // ── coslayer extension: snapshots (full JSON export/import of every table) ──
  async function snapshot(cols) {
    const names = cols ?? [...ALL];
    const out = {};
    for (const col of names) {
      const t = await loadTable(col);
      out[col] = { meta: { ...t.meta }, docs: Object.fromEntries(t.docs) };
    }
    return { at: nowIso(), platform: PLATFORM, tables: out };
  }
  async function restore(snap, { verify = false } = {}) {
    // (8) Backup verification mode: verify=true diffs the snapshot against the
    // live tables and REPORTS without writing a single row.
    if (verify) {
      const diff = { verified: true, total: 0, add: [], update: [], tables: Object.keys(snap?.tables ?? {}).length };
      for (const [col, t] of Object.entries(snap?.tables ?? {})) {
        const cur = tables.get(col)?.docs ?? new Map();
        for (const [id, d] of Object.entries(t.docs ?? {})) {
          diff.total++;
          (cur.has(id) ? diff.update : diff.add).push(`${col}/${id}`);
        }
      }
      return diff;
    }
    let applied = 0;
    for (const [col, t] of Object.entries(snap?.tables ?? {})) {
      ALL.add(col);
      await write(col, (docs) => { for (const [id, d] of Object.entries(t.docs ?? {})) docs.set(id, d); });
      applied++;
    }
    return { applied };
  }

  // ── coslayer extension: stats (observability without external tooling) ──
  async function stats() {
    const out = { platform: PLATFORM, bucket: cfg.bucket, prefix: cfg.prefix, provider: 'coslayer', tables: {}, realtime: { channels: realtimeBus.channels.size }, cacheTtlMs: cfg.cacheTtlMs };
    for (const [col, t] of tables) {
      let live = 0, tomb = 0;
      for (const d of t.docs.values()) (d._deleted ? tomb++ : live++);
      out.tables[col] = { live, tombstones: tomb, schemaVersion: t.meta?.schemaVersion ?? 0, loadedAt: t.loadedAt };
    }
    return out;
  }

  // ── coslayer extension: hooks (before/after insert/update/delete) ──
  function on(event, fn) {
    if (!['beforeInsert', 'afterInsert', 'beforeUpdate', 'afterUpdate', 'beforeDelete', 'afterDelete'].includes(event)) {
      throw Object.assign(new Error(`unsupported hook: ${event}`), { status: 400, code: 'BAD_HOOK' });
    }
    if (!hooks.has(event)) hooks.set(event, new Set());
    hooks.get(event).add(fn);
    return () => hooks.get(event)?.delete(fn);
  }

  // ── realtime wiring (disabled until enabled or subscribed — zero idle cost) ──
  const realtimeBus = realtime instanceof CoslayerRealtime ? realtime : new CoslayerRealtime({
    fetchRevision: async (col) => {
      const res = await s3request(cfg, 'HEAD', tableKey(col));
      if (res.status === 404) return 'empty';
      if (!res.ok) throw new Error(`watch failed (${res.status})`);
      return res.headers.get('etag') ?? 'present';
    },
    log,
  });
  const realtimeEnabled = realtime === undefined ? cfg.realtime : Boolean(realtime);

  // ── auth sessions (Lightbase-auth-compatible; server-side only) ──
  async function hashPassword(password, salt) {
    const nc = await getNodeCrypto();
    if (nc?.scryptSync) return nc.scryptSync(String(password), Buffer.from(salt, 'hex'), 64).toString('hex');
    // browser/universal fallback: PBKDF2-SHA256 (WebCrypto, no deps)
    const key = await subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
    const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: Buffer.from(salt, 'hex'), iterations: 100000 }, key, 512);
    return bytesToHex(new Uint8Array(bits));
  }
  async function mintToken(payload, ttlSec) {
    const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec }), 'utf8').toString('base64url');
    const sig = bytesToHex(await hmacRaw(enc.encode(cfg.authSecret), enc.encode(body))).slice(0, 43).replace(/\+/g, '-').replace(/\//g, '_');
    return `${body}.${sig}`;
  }
  async function verifyToken(token) {
    if (typeof token !== 'string' || !token.includes('.')) return null;
    const [body, sig] = token.split('.');
    const expect = bytesToHex(await hmacRaw(enc.encode(cfg.authSecret), enc.encode(body))).slice(0, 43).replace(/\+/g, '-').replace(/\//g, '_');
    const a = Buffer.from(sig ?? ''); const b = Buffer.from(expect);
    if (!(await tscEqual(a, b))) return null;
    try {
      const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
      return payload;
    } catch { return null; }
  }

  const findUser = async (email) => {
    const t = await loadTable(usersTable);
    const em = String(email).toLowerCase().trim();
    return [...t.docs.values()].find((d) => !d._deleted && String(d.email ?? '').toLowerCase() === em) ?? null;
  };

  async function userSignup({ email, password, name, fingerprint } = {}) {
    if (!email || !password) throw Object.assign(new Error('email and password required'), { status: 400, code: 'BAD_REQUEST' });
    const em = String(email).toLowerCase().trim();
    const existing = await findUser(em);
    if (existing) throw Object.assign(new Error('email already registered'), { status: 409, code: 'CONFLICT' });
    const salt = randomHex(16);
    const rec = {
      email: em,
      name: String(name ?? '').slice(0, 120),
      roles: ['user'],
      _pass: { salt, hash: await hashPassword(password, salt) },
      createdAt: nowIso(),
    };
    const out = await insert(usersTable, rec);
    const user = out?.document ?? out;
    const refreshToken = await mintToken({ sub: user.id, kind: 'refresh', jti: randomHex(8) }, 30 * 24 * 3600);
    await update(usersTable, user.id, { sessions: [{ refreshToken: await sha256hex(refreshToken), createdAt: nowIso(), fp: fingerprint ?? null }] }); // (9)
    return {
      user: { id: user.id, email: user.email, name: user.name ?? '', roles: user.roles ?? ['user'] },
      accessToken: await mintToken({ sub: user.id, email: user.email, name: user.name ?? '', roles: user.roles ?? ['user'] }, 7 * 24 * 3600),
      refreshToken,
      expiresIn: 7 * 24 * 3600,
    };
  }

  async function userLogin({ email, password, fingerprint } = {}) {
    const em = String(email ?? '').toLowerCase().trim();
    const rec = await findUser(em);
    if (!rec || !rec._pass) throw Object.assign(new Error('invalid credentials'), { status: 401, code: 'INVALID_CREDENTIALS' });
    const got = Buffer.from(await hashPassword(password ?? '', rec._pass.salt), 'hex');
    const want = Buffer.from(rec._pass.hash, 'hex');
    if (!(await tscEqual(want, got))) {
      throw Object.assign(new Error('invalid credentials'), { status: 401, code: 'INVALID_CREDENTIALS' });
    }
    const refreshToken = await mintToken({ sub: rec.id, kind: 'refresh', jti: randomHex(8) }, 30 * 24 * 3600);
    const sessions = [...(rec.sessions ?? [])].slice(-9);
    sessions.push({ refreshToken: await sha256hex(refreshToken), createdAt: nowIso(), fp: fingerprint ?? null }); // (9)
    await update(usersTable, rec.id, { sessions });
    return {
      user: { id: rec.id, email: rec.email, name: rec.name ?? '', roles: rec.roles ?? ['user'] },
      accessToken: await mintToken({ sub: rec.id, email: rec.email, name: rec.name ?? '', roles: rec.roles ?? ['user'] }, 7 * 24 * 3600),
      refreshToken,
      expiresIn: 7 * 24 * 3600,
    };
  }

  async function userMe(jwt) {
    const p = await verifyToken(jwt);
    if (!p?.sub) throw Object.assign(new Error('invalid token'), { status: 401, code: 'INVALID_TOKEN' });
    const t = await loadTable(usersTable);
    const rec = t.docs.get(p.sub);
    if (!rec || rec._deleted) throw Object.assign(new Error('user not found'), { status: 404, code: 'NOT_FOUND' });
    return { user: { id: rec.id, email: rec.email, name: rec.name ?? '', roles: rec.roles ?? ['user'] } };
  }

  async function userRefresh(refreshToken, { fingerprint } = {}) {
    const p = await verifyToken(refreshToken);
    if (!p?.sub || p.kind !== 'refresh') throw Object.assign(new Error('invalid refresh token'), { status: 401, code: 'INVALID_TOKEN' });
    const t = await loadTable(usersTable);
    const rec = t.docs.get(p.sub);
    if (!rec || rec._deleted) throw Object.assign(new Error('user not found'), { status: 401, code: 'INVALID_TOKEN' });
    const hash = await sha256hex(String(refreshToken));
    const sess = (rec.sessions ?? []).find((s) => s.refreshToken === hash);
    if (!sess) throw Object.assign(new Error('session revoked'), { status: 401, code: 'INVALID_TOKEN' });
    // (9) SESSION BINDING: a bound session refreshes ONLY from the same
    // device class (UA+platform hash) — unbound sessions are unchanged.
    if (sess.fp && fingerprint && sess.fp !== String(fingerprint)) {
      throw Object.assign(new Error('session bound to a different device class'), { status: 401, code: 'SESSION_BOUND' });
    }
    const next = await mintToken({ sub: rec.id, kind: 'refresh', jti: randomHex(8) }, 30 * 24 * 3600);
    const sessions = (rec.sessions ?? []).filter((s) => s.refreshToken !== hash);
    sessions.push({ refreshToken: await sha256hex(next), createdAt: nowIso(), fp: sess.fp ?? null }); // (9) binding survives rotation
    await update(usersTable, rec.id, { sessions });
    return {
      user: { id: rec.id, email: rec.email, name: rec.name ?? '', roles: rec.roles ?? ['user'] },
      accessToken: await mintToken({ sub: rec.id, email: rec.email, name: rec.name ?? '', roles: rec.roles ?? ['user'] }, 7 * 24 * 3600),
      refreshToken: next,
      expiresIn: 7 * 24 * 3600,
    };
  }

  async function userLogout(refreshToken) {
    try {
      const p = await verifyToken(refreshToken);
      if (!p?.sub) return;
      const t = await loadTable(usersTable);
      const rec = t.docs.get(p.sub);
      if (!rec) return;
      const hash = await sha256hex(String(refreshToken));
      await update(usersTable, rec.id, { sessions: (rec.sessions ?? []).filter((s) => s.refreshToken !== hash) });
    } catch { /* logout is best-effort */ }
  }

  async function userAuthAction(path, payload) {
    const p = String(path ?? '').replace(/^\/+/, '');
    if (p === 'otp/send') {
      const em = String(payload?.email ?? '').toLowerCase().trim();
      const rec = await findUser(em);
      const code = String(Math.floor(100000 + Math.random() * 900000));
      const fields = { otpHash: await sha256hex(code), otpExpires: Date.now() + 10 * 60 * 1000 };
      if (rec) await update(usersTable, rec.id, fields);
      else await insert(usersTable, { email: em, name: '', roles: ['user'], ...fields });
      // honest: delivery rides the platform mailer when configured; the code is
      // stored server-side either way (delivery is the caller's mailer concern)
      return { ok: true, delivered: false, ttlMs: 10 * 60 * 1000 };
    }
    if (p === 'otp/verify') {
      const em = String(payload?.email ?? '').toLowerCase().trim();
      const rec = await findUser(em);
      if (!rec?.otpHash || !rec?.otpExpires || rec.otpExpires < Date.now()) {
        throw Object.assign(new Error('otp expired'), { status: 400, code: 'OTP_EXPIRED' });
      }
      const got = Buffer.from(await sha256hex(String(payload?.otp ?? payload?.code ?? '')), 'hex');
      const want = Buffer.from(rec.otpHash, 'hex');
      if (!(await tscEqual(want, got))) {
        throw Object.assign(new Error('invalid otp'), { status: 401, code: 'INVALID_OTP' });
      }
      await update(usersTable, rec.id, { otpHash: null, otpExpires: null, emailVerified: true });
      return { ok: true, verified: true, user: { id: rec.id, email: rec.email, name: rec.name ?? '', roles: rec.roles ?? ['user'] } };
    }
    throw Object.assign(new Error(`auth action not supported on the coslayer: ${p}`), { status: 501, code: 'NOT_IMPLEMENTED' });
  }

  // ── generic request passthrough (collections admin + auth paths; honest 501 otherwise) ──
  async function request(method, path, body, opts = {}) {
    const p = String(path ?? '');
    if (allowPrefixes.length && !allowPrefixes.some((pre) => p.startsWith(pre))) {
      throw Object.assign(new Error(`request path not allowed by the coslayer ops allowlist: ${p}`), { status: 403, code: 'FORBIDDEN_PATH' }); // (10)
    }
    if (p === '/api/v1/auth/change-password' && method === 'POST') {
      const authz = String(opts?.headers?.authorization ?? opts?.headers?.Authorization ?? '');
      const token = authz.startsWith('Bearer ') ? authz.slice(7) : authz;
      const principal = await verifyToken(token);
      if (!principal?.sub) throw Object.assign(new Error('invalid token'), { status: 401, code: 'INVALID_TOKEN' });
      const t = await loadTable(usersTable);
      const rec = t.docs.get(principal.sub);
      if (!rec?._pass) throw Object.assign(new Error('user not found'), { status: 404, code: 'NOT_FOUND' });
      const got = Buffer.from(await hashPassword(body?.currentPassword ?? '', rec._pass.salt), 'hex');
      const want = Buffer.from(rec._pass.hash, 'hex');
      if (!(await tscEqual(want, got))) {
        throw Object.assign(new Error('current password mismatch'), { status: 400, code: 'BAD_REQUEST' });
      }
      const salt = randomHex(16);
      await update(usersTable, rec.id, { _pass: { salt, hash: await hashPassword(body?.newPassword ?? '', salt) } });
      return { ok: true };
    }
    const m = p.match(/^\/api\/v1\/projects\/[^/]+\/collections$/);
    if (m && method === 'GET') return listCollections();
    if (m && method === 'POST') { await ensureCollection(String(body?.name ?? ''), body?.schema); return { created: true }; }
    const d = p.match(/^\/api\/v1\/projects\/[^/]+\/collections\/([^/]+)$/);
    if (d && method === 'DELETE') {
      const col = d[1];
      try { await s3request(cfg, 'DELETE', tableKey(col)); } catch { /* tombstone-only cleanup */ }
      ALL.delete(col); tables.delete(col); etags.delete(col);
      return { deleted: true };
    }
    // ── Lightbase HTTP doc-CRUD compatibility (drop-in for LB-facing clients) ──
    const dc = p.match(/^\/api\/v1\/projects\/[^/]+\/collections\/([^/]+)\/docs$/);
    if (dc && method === 'POST') { const out = await insert(decodeURIComponent(dc[1]), body); return { document: out.document, data: out.document, id: out.document.id }; }
    if (dc && method === 'GET') {
      const q = {
        filter: body && typeof body === 'object' && body.filter ? body.filter : (new URLSearchParams(qs || '')).get('filter') ? JSON.parse((new URLSearchParams(qs || '')).get('filter')) : undefined,
        sort: new URLSearchParams(qs || '').get('sort') ?? undefined,
        limit: Number(new URLSearchParams(qs || '').get('limit') ?? 50),
        cursor: { offset: Number(new URLSearchParams(qs || '').get('offset') ?? 0) },
        withCount: true, select: new URLSearchParams(qs || '').get('select') ?? undefined,
      };
      const out = await query(decodeURIComponent(dc[1]), q);
      return { data: out.data, items: out.data, total: out.total, hasMore: out.hasMore, nextCursor: out.nextCursor };
    }
    const di = p.match(/^\/api\/v1\/projects\/[^/]+\/collections\/([^/]+)\/docs\/([^/]+)$/);
    if (di && method === 'GET') { const out = await get(decodeURIComponent(di[1]), decodeURIComponent(di[2])); return { document: out, data: out }; }
    if (di && (method === 'PATCH' || method === 'PUT')) {
      const out = await update(decodeURIComponent(di[1]), decodeURIComponent(di[2]), body, extraHeaders['if-match'] ?? extraHeaders['If-Match']);
      return { document: out.document, data: out.document };
    }
    if (di && method === 'DELETE') { await del(decodeURIComponent(di[1]), decodeURIComponent(di[2])); return { deleted: true, ok: true }; }
    throw Object.assign(new Error(`request path not supported on the coslayer: ${method} ${p}`), { status: 501, code: 'NOT_IMPLEMENTED' });
  }

  return {
    transport: 'coslayer',
    kind: 'coslayer',
    cfg,
    bucket: cfg.bucket,
    prefix: cfg.prefix,
    usersTable,
    allowedOrigins,
    corsGate: coslayerCorsGate(allowedOrigins),
    realtime: realtimeEnabled ? realtimeBus : realtimeBus,
    enableRealtime() { return realtimeBus; },
    // Lightbase client contract (parity)
    query, get, insert, update, delete: del, list, ensureCollection, health, aggregate,
    userSignup, userLogin, userMe, userRefresh, userLogout, userAuthAction, request,
    // coslayer enterprise extensions
    patch, upsert, count, exists, batch, defineSchema, listCollections, snapshot, restore, stats, on,
    // metered mode surface (21 Rojab 1448 AH): graceful flush for shutdowns/seeders
    flushAll,
    metered: METERED,
    // security surface (12 Rojab 1448 AH)
    rateLimit, audit, auditTail, integrityCheck, presign,
    setRules(col, def) { if (def) rulesById.set(String(col), def); else rulesById.delete(String(col)); return true; },
    setAllowlist(list) { allowPrefixes.splice(0, allowPrefixes.length, ...(Array.isArray(list) ? list.map(String) : [])); return allowPrefixes; },
  };
}

/** Dual-layer provider switch — the ONLY sanctioned entry point from app code.
 *  `coslayer` (default) = this direct BirrCOS2/S3-compatible layer; `lightbase` =
 *  the untouched Lightbase client produced by `fallback()`. Honest degradation:
 *  when the coslayer env is unconfigured the Lightbase client is used and the
 *  reason is logged. */
export function baasProviderFor(prefix, { coslayerArgs, fallback, name = '' } = {}) {
  const provider = resolveProvider(prefix);
  if (provider === 'lightbase') return fallback();
  const store = createCoslayer({ prefix, ...(coslayerArgs ?? {}) });
  if (store) {
    console.log(`[${name || String(prefix).toLowerCase()}] data plane: COSLayer direct (bucket=${store.bucket})`);
    return store;
  }
  console.log(`[${name || String(prefix).toLowerCase()}] data plane: coslayer env unconfigured — falling back to lightbase`);
  return fallback();
}

/** (9) Device-class fingerprint helper: hash the UA + platform class into a
 *  compact binding token for session binding. */
export async function fingerprintOf({ userAgent = '', platform = '' } = {}) {
  return (await sha256hex(Buffer.from(`${String(userAgent).slice(0, 120)}|${String(platform).slice(0, 40)}`, 'utf8'))).slice(0, 32);
}
export { seedBucket, seedBucketFromFile } from './seed-helper.mjs';
export default createCoslayer;
