/**
 * COSLayer Universal Seed Helper — seed-helper.mjs (13 Rojab 1448 AH)
 *
 * BismiLLAH Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-Llah wahdaHu lasharikalaHu,
 * wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH.
 *
 * ONE professional, universal seeder for ANY platform over coslayer (r1/r2/r5 apps,
 * LinkMe, BirrStore, uptime, or an external developer's own project). The owner's
 * doctrine: platforms seed their OWN canonical data through coslayer — never lightbase,
 * never invented fluff — with dedupe intelligence so re-runs never duplicate and any
 * seed volume stays fast.
 *
 * Design (protocol-safe: only the store's public API; no secrets touched):
 *   - plan = { collections: [{ name, keyField?, docs: [...] }], users?: [...] }
 *   - ONE existing-keys read per collection, then a pure diff in memory
 *   - only the delta is written (insert by id where given; batch otherwise)
 *   - idempotent: re-running a fully applied plan returns skips for every doc
 *   - returns a per-collection report { ensured, inserted, skipped, failed }
 *
 * Usage (any Node ≥18 process with coslayer env configured):
 *   import { createCoslayer, seedBucket } from 'coslayer';
 *   const store = createCoslayer({ prefix: 'MUSLIMJAMBITE' });
 *   const report = await seedBucket(store, {
 *     collections: [
 *       { name: 'mj_courses', keyField: 'slug', docs: [{ slug: 'aqeedah', title: '…' }, …] },
 *     ],
 *   });
 *   console.log(report); // { collections: { mj_courses: { ensured: 1, inserted: 6, skipped: 0, failed: 0 } } }
 */

/** Resolve a doc's natural dedupe key: keyField → id → uid → _key → null. */
function docKey(doc, keyField) {
  if (keyField && doc?.[keyField] !== undefined && doc?.[keyField] !== null && doc?.[keyField] !== '') {
    return String(doc[keyField]);
  }
  for (const k of ['id', 'uid', '_key']) {
    if (doc?.[k] !== undefined && doc?.[k] !== null && doc?.[k] !== '') return String(doc[k]);
  }
  return null;
}

/** Load every doc of one collection and index it by natural key. Empty/missing
 *  collections resolve to an empty index (dedupe-safe first run). */
async function existingKeyIndex(store, name, keyField) {
  const index = new Map();
  let rows = [];
  try {
    rows = await store.list(name, { limit: 1000000 });
    if (!Array.isArray(rows)) rows = rows?.data ?? [];
  } catch {
    try {
      rows = (await store.query(name, { limit: 1000000 }))?.data ?? [];
    } catch { rows = []; }
  }
  for (const d of rows) {
    const k = docKey(d, keyField);
    if (k) index.set(k, d);
    if (d?.id) index.set(String(d.id), d);
  }
  return index;
}

/**
 * Seed one platform's bucket from a plan. Idempotent, dedupe-intelligent, batched.
 * @param {object} store  the coslayer store (createCoslayer / baasProviderFor result)
 * @param {object} plan   { collections: [{ name, keyField?, docs }], users?: [{ email, password, name }] }
 * @param {object} opts   { log = () => {}, batchSize = 200 }
 */
export async function seedBucket(store, plan, opts = {}) {
  if (!store || typeof store.insert !== 'function') {
    throw Object.assign(new Error('seedBucket: a coslayer store is required'), { status: 400, code: 'COSLAYER_SEED_STORE' });
  }
  const log = opts.log ?? (() => {});
  const report = {};
  const collections = Array.isArray(plan?.collections) ? plan.collections : [];
  for (const c of collections) {
    const name = String(c?.name ?? '');
    const docs = Array.isArray(c?.docs) ? c.docs : [];
    const keyField = c?.keyField ?? c?.key ?? null;
    if (!name || docs.length === 0) continue;
    let ensured = 0;
    try { await store.ensureCollection?.(name); ensured = 1; } catch { /* collections are virtual; ignore */ }
    const index = await existingKeyIndex(store, name, keyField);
    let inserted = 0, skipped = 0, failed = 0;
    const pending = [];
    for (const d of docs) {
      const k = docKey(d, keyField);
      if (k && index.has(k)) { skipped++; continue; }
      if (k) index.set(k, d); // in-plan duplicate protection
      pending.push(d);
    }
    for (let i = 0; i < pending.length; i += opts.batchSize ?? 200) {
      const chunk = pending.slice(i, i + (opts.batchSize ?? 200));
      try {
        if (typeof store.batch === 'function' && chunk.length > 1) {
          await store.batch(chunk.map((d) => ({ op: 'insert', collection: name, doc: d })));
          inserted += chunk.length;
        } else {
          for (const d of chunk) { await store.insert(name, d); inserted++; }
        }
      } catch (e) {
        // fall back to per-doc inserts so one bad doc never blocks the wave
        for (const d of chunk) {
          try { await store.insert(name, d); inserted++; }
          catch { failed++; }
        }
      }
    }
    report[name] = { ensured, inserted, skipped, failed, total: docs.length };
    log(`seedBucket ${name}: inserted=${inserted} skipped=${skipped} failed=${failed} (of ${docs.length})`);
  }
  // auth users (optional): signup with dedupe on email
  const users = Array.isArray(plan?.users) ? plan.users : [];
  let usersCreated = 0, usersSkipped = 0;
  for (const u of users) {
    try {
      await store.userSignup({ email: u.email, password: u.password, name: u.name ?? '' });
      usersCreated++;
    } catch (e) {
      if (String(e?.message).toLowerCase().includes('exist')) usersSkipped++;
      else try { await store.userLogin({ email: u.email, password: u.password }); usersSkipped++; } catch { usersSkipped++; }
    }
  }
  if (users.length) {
    report.__users = { created: usersCreated, skipped: usersSkipped, total: users.length };
    log(`seedBucket users: created=${usersCreated} skipped=${usersSkipped}`);
  }
  return report;
}

/** Convenience: load a plan from a JSON file (works for external developers too). */
export async function seedBucketFromFile(store, file, opts = {}) {
  const fs = await import('node:fs');
  const plan = JSON.parse(fs.readFileSync(String(file), 'utf8'));
  return seedBucket(store, plan, opts);
}

export default seedBucket;
