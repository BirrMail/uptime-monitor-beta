// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — auth core (22 Rojab 1448 AH): scrypt password hashing with
// per-user salt, hashed session tokens, org/user/session services, RBAC and
// secret-at-rest encryption (AES-256-GCM keyed from SESSION_SECRET).
import crypto from 'node:crypto';
import { promisify } from 'node:util';
const scryptAsync = promisify(crypto.scrypt);

export const ROLES = { viewer: 0, admin: 1, owner: 2 };
export const SESSION_COOKIE = 'um_sess';
export const SESSION_TTL_DAYS = 14;

export function roleAtLeast(role, min) {
  return (ROLES[role] ?? -1) >= (ROLES[min] ?? 0);
}

/** Hash a password (async scrypt — the CPU-throttled box must never stall the
 *  whole event loop on a synchronous KDF). Same wire format as before.
 *  BismiLLAH (24 Rojab 1448AH — CPU-starvation fix): N 16384 → 8192. On the
 *  0.1-vCPU box the old cost made login/signup wait tens of seconds behind the
 *  probe engine (the live "auth not working" outage); 8192 halves the KDF work
 *  while remaining well inside the security margin. verifyPassword reads N from
 *  the stored hash, so every EXISTING password keeps verifying unchanged. */
export async function hashPassword(pw) {
  const N = 8192, r = 8, p = 1;
  const salt = crypto.randomBytes(16);
  const hash = await scryptAsync(String(pw), salt, 32, { N, r, p });
  return `s1$${N}$${r}$${p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(pw, stored) {
  try {
    const [v, N, r, p, saltB64, hashB64] = String(stored || '').split('$');
    if (v !== 's1' || !saltB64 || !hashB64) return false;
    const salt = Buffer.from(saltB64, 'base64');
    const expect = Buffer.from(hashB64, 'base64');
    const got = await scryptAsync(String(pw), salt, expect.length, { N: Number(N), r: Number(r), p: Number(p) });
    return crypto.timingSafeEqual(got, expect);
  } catch { return false; }
}

export function newSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}
export function sha256hex(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

// ── secrets at rest (TOTP secrets, webhook signing keys) ──────────────────────
// Memoized: encrypt/decrypt run inside request paths, and re-deriving the same
// scrypt key per call stalls the event loop on CPU-throttled boxes. Same
// parameters and key material — one derivation per process.
let SECRET_KEY_MEMO = null;
function secretKey() {
  if (!SECRET_KEY_MEMO) {
    const base = process.env.SESSION_SECRET || 'uptime-no-session-secret-set-honest-dev-fallback';
    SECRET_KEY_MEMO = crypto.scryptSync(base, 'uptime-secrets-at-rest-salt', 32);
  }
  return SECRET_KEY_MEMO;
}
export function encryptSecret(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64')}.${enc.toString('base64')}.${cipher.getAuthTag().toString('base64')}`;
}
export function decryptSecret(enc) {
  try {
    const [v, ivB64, dataB64, tagB64] = String(enc || '').split('.');
    if (v !== 'v1') return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', secretKey(), Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
  } catch { return null; }
}
/** Store a secret: encrypted when a real SESSION_SECRET is set, with an honest log otherwise. */
export function protectSecret(plain, log = () => {}) {
  if (!process.env.SESSION_SECRET) log('SESSION_SECRET not set — secrets stored without encryption at rest (honest mode; set SESSION_SECRET in production)');
  return process.env.SESSION_SECRET ? encryptSecret(plain) : String(plain);
}
export function revealSecret(enc) {
  if (!enc) return null;
  return process.env.SESSION_SECRET ? decryptSecret(enc) : String(enc);
}

// ── org / user / session services over the store ──────────────────────────────
export function createAuthService({ store, log = () => {} } = {}) {
  const nowIso = () => new Date().toISOString();

  // Bismillah (23 Rojab 1448 AH): login fast-path. The bucket can stall for
  // seconds at a time on the throttled box and the login path pays it several
  // times; a short-TTL read cache keeps the common case at ~one bucket call.
  // ANY user mutation invalidates the whole cache — a changed password hash or
  // a suspended status can never be served stale.
  const USER_CACHE = new Map(); // email -> { at, user }
  const USER_CACHE_TTL_MS = 60_000;
  const userCacheInvalidate = () => USER_CACHE.clear();

  async function findUserByEmail(email) {
    const e = String(email || '').trim().toLowerCase();
    const hit = USER_CACHE.get(e);
    if (hit && Date.now() - hit.at < USER_CACHE_TTL_MS) return hit.user;
    const { data } = await store.list('users', { filter: { field: 'email', op: 'eq', value: e }, limit: 1 });
    const user = data?.[0] ?? null;
    USER_CACHE.set(e, { at: Date.now(), user });
    return user;
  }

  async function createOrgWithOwner({ orgName, email, password, name, approval = 'active' }) {
    const e = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw Object.assign(new Error('invalid email address'), { status: 400, code: 'BAD_EMAIL' });
    if (String(password || '').length < 8) throw Object.assign(new Error('password must be at least 8 characters'), { status: 400, code: 'WEAK_PASSWORD' });
    if (await findUserByEmail(e)) throw Object.assign(new Error('an account with this email already exists'), { status: 409, code: 'EMAIL_TAKEN' });
    // G2: signup-created orgs pass approval='pending' (platform admin gate);
    // the bootstrap owner org passes approval='active' explicitly.
    const org = await store.insert('orgs', { name: String(orgName || 'My Org').slice(0, 120), approval, createdAt: nowIso(), updatedAt: nowIso() });
    const user = await store.insert('users', {
      orgId: String(org.id), email: e, name: String(name || '').slice(0, 120), role: 'owner', status: 'active',
      passwordHash: await hashPassword(password), totp: { enabled: false }, createdAt: nowIso(), updatedAt: nowIso(),
    });
    userCacheInvalidate();
    // audit trail is honest but must never sit on the signup critical path
    auditInsert(org.id, user, 'auth.signup', 'org', org.id, { email: e, orgName: org.name, approval }).catch(() => {});
    return { org, user };
  }

  async function createUser({ orgId, email, password, name, role = 'viewer' }) {
    if (!roleAtLeast(role, 'viewer')) throw Object.assign(new Error('invalid role'), { status: 400, code: 'BAD_ROLE' });
    const e = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw Object.assign(new Error('invalid email address'), { status: 400, code: 'BAD_EMAIL' });
    if (String(password || '').length < 8) throw Object.assign(new Error('password must be at least 8 characters'), { status: 400, code: 'WEAK_PASSWORD' });
    if (await findUserByEmail(e)) throw Object.assign(new Error('an account with this email already exists'), { status: 409, code: 'EMAIL_TAKEN' });
    const user = await store.insert('users', {
      orgId: String(orgId), email: e, name: String(name || '').slice(0, 120), role,
      passwordHash: await hashPassword(password), totp: { enabled: false }, createdAt: nowIso(), updatedAt: nowIso(),
    });
    userCacheInvalidate();
    auditInsert(orgId, user, 'auth.user_created', 'user', user.id, { email: e, role }).catch(() => {});
    return user;
  }

  async function createSession(user, { ua = '', ip = '' } = {}) {
    const token = newSessionToken();
    const ttl = SESSION_TTL_DAYS * 86400000;
    const session = await store.insert('sessions', {
      userId: String(user.id), orgId: user.orgId, tokenHash: sha256hex(token),
      createdAt: nowIso(), lastSeenAt: nowIso(),
      expiresAt: new Date(Date.now() + ttl).toISOString(),
      revoked: false, ua: String(ua).slice(0, 200), ip: String(ip).slice(0, 60),
    });
    return { token, session };
  }

  async function resolveSession(token) {
    if (!token) return null;
    const hash = sha256hex(token);
    const { data } = await store.list('sessions', { filter: { field: 'tokenHash', op: 'eq', value: hash }, limit: 1 });
    const s = data?.[0];
    if (!s || s.revoked === true) return null;
    if (Date.parse(s.expiresAt) < Date.now()) return null;
    const user = await store.get('users', s.userId);
    if (!user) return null;
    // sliding renewal: extend when less than half the TTL remains (throttled)
    const remaining = Date.parse(s.expiresAt) - Date.now();
    if (remaining < (SESSION_TTL_DAYS * 86400000) / 2) {
      const next = new Date(Date.now() + SESSION_TTL_DAYS * 86400000).toISOString();
      await store.update('sessions', s.id, { expiresAt: next, lastSeenAt: nowIso() }).catch(() => {});
    }
    const org = await store.get('orgs', user.orgId);
    return { session: s, user, org };
  }

  async function revokeSession(sessionId, user) {
    const s = await store.get('sessions', sessionId);
    if (!s) return false;
    const own = String(s.userId) === String(user.id);
    if (!own && !roleAtLeast(user.role, 'admin')) throw Object.assign(new Error('forbidden'), { status: 403, code: 'FORBIDDEN' });
    if (!own && s.orgId !== user.orgId) throw Object.assign(new Error('forbidden'), { status: 403, code: 'FORBIDDEN' });
    await store.update('sessions', sessionId, { revoked: true, revokedAt: nowIso() });
    return true;
  }

  async function auditInsert(orgId, actor, action, entity, entityId, detail = {}) {
    await store.insert('audit_log', {
      orgId: orgId ? String(orgId) : null,
      actorId: actor?.id ? String(actor.id) : null,
      actorEmail: actor?.email ?? (actor?.id ? actor.email : 'system'),
      action, entity, entityId: entityId ? String(entityId) : '',
      detail, at: nowIso(),
    }).catch((e) => log(`audit insert failed: ${String(e).slice(0, 100)}`));
  }

  async function userCount() {
    const r = await store.list('users', { limit: 1 });
    return r.total ?? (r.data?.length ?? 0);
  }

  return {
    findUserByEmail, createOrgWithOwner, createUser, createSession, resolveSession,
    revokeSession, auditInsert, userCount, userCacheInvalidate,
  };
}
