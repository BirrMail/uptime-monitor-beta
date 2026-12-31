// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — billing plane (22 Rojab 1448 AH). G3 of the enterprise audit.
// A small provider interface so any payment gateway can be added: a provider
// implements createPayment(...) and verifyTransaction(...) and registers under
// its name. Flutterwave ships first (env: FLW_PUBLIC_KEY / FLW_SECRET_KEY /
// FLW_SECRET_HASH); plan catalog seeding (4 tiers) and invoice numbering also
// live here. Honest results only — no fake payment states.
import { eq } from './store.mjs';

// ── plan catalog ──────────────────────────────────────────────────────────────
export const DEFAULT_PLANS = [
  {
    id: 'plan_free', name: 'Free', priceMonthly: 0, currency: 'USD', maxMonitors: 10,
    minIntervalSec: 60, sortOrder: 1, enabled: true,
    features: ['10 monitors', '60s check interval', '1 status page', 'Email + webhook alerts', '90-day probe retention', 'Community support'],
  },
  {
    id: 'plan_starter', name: 'Starter', priceMonthly: 9, currency: 'USD', maxMonitors: 25,
    minIntervalSec: 60, sortOrder: 2, enabled: true,
    features: ['25 monitors', '60s check interval', '3 status pages', 'All alert channels', 'SLA targets + reports', 'API access', 'Email support'],
  },
  {
    id: 'plan_growth', name: 'Growth', priceMonthly: 29, currency: 'USD', maxMonitors: 75,
    minIntervalSec: 30, sortOrder: 3, enabled: true,
    features: ['75 monitors', '30s check interval', '10 status pages', 'Team seats + roles', 'Post-mortems + incident updates', 'Data export', 'Priority support'],
  },
  {
    id: 'plan_enterprise', name: 'Enterprise', priceMonthly: 99, currency: 'USD', maxMonitors: 300,
    minIntervalSec: 10, sortOrder: 4, enabled: true,
    features: ['300 monitors', '10s check interval', 'Unlimited status pages', 'Audit log + approvals', 'Heartbeat + SSL + DNS suite', 'Dedicated support channel'],
  },
];

/** Seed the 4 default tiers once (idempotent — never overwrites admin edits). */
export async function seedPlans(store, log = () => {}) {
  for (const plan of DEFAULT_PLANS) {
    try {
      const existing = await store.get('plans', plan.id);
      if (existing) continue;
      await store.insert('plans', { ...plan, seededAt: new Date().toISOString() });
    } catch (e) { log(`plan seed ${plan.id} failed: ${String(e?.message ?? e).slice(0, 120)}`); }
  }
  log('billing: plan catalog ensured (4 tiers)');
}

// ── invoice numbering ─────────────────────────────────────────────────────────
export async function nextInvoiceNumber(store) {
  const { data } = await store.list('invoices', { sort: 'number:desc', limit: 1 });
  const last = data?.[0]?.number;
  const seq = typeof last === 'number' ? last + 1 : (Number(String(last ?? '').replace(/\D/g, '')) || 0) + 1;
  return seq;
}

// ── provider interface ────────────────────────────────────────────────────────
// createPayment({ txRef, amount, currency, redirectUrl, customer: {email,name},
//   title, description }) -> { ok, link?, error?, raw? }
// verifyTransaction(transactionId) -> { ok, status, amount, currency, txRef, raw? }

export function flutterwaveProvider({ log = () => {} } = {}) {
  const secret = process.env.FLW_SECRET_KEY || '';
  const baseUrl = 'https://api.flutterwave.com';
  async function call(path, { method = 'GET', body } = {}) {
    if (!secret) throw Object.assign(new Error('FLW_SECRET_KEY env missing — billing provider not configured'), { status: 503, code: 'BILLING_NOT_CONFIGURED' });
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    const j = await res.json().catch(() => ({}));
    return { http: res.status, json: j };
  }
  return {
    name: 'flutterwave',
    configured: () => Boolean(secret),
    async createPayment(p) {
      try {
        const { http, json } = await call('/v3/payments', {
          method: 'POST',
          body: {
            tx_ref: p.txRef,
            amount: p.amount,
            currency: p.currency || 'USD',
            redirect_url: p.redirectUrl,
            payment_options: 'card,banktransfer,ussd',
            customer: p.customer ?? {},
            customizations: { title: p.title ?? 'Uptime Monitor', description: p.description ?? 'Subscription payment' },
          },
        });
        const link = json?.data?.link;
        if (json?.status === 'success' && link) return { ok: true, link, raw: { http } };
        log(`flutterwave createPayment failed: ${String(json?.message ?? json).slice(0, 160)}`);
        return { ok: false, error: String(json?.message ?? `gateway responded ${http}`).slice(0, 200) };
      } catch (e) {
        return { ok: false, error: String(e?.message ?? e).slice(0, 200) };
      }
    },
    async verifyTransaction(transactionId) {
      try {
        const { http, json } = await call(`/v3/transactions/${encodeURIComponent(String(transactionId))}/verify`);
        const d = json?.data;
        if (json?.status === 'success' && d) {
          return { ok: true, status: d.status, amount: Number(d.amount), currency: d.currency, txRef: d.tx_ref, customerEmail: d.customer?.email ?? null, raw: { flwRef: d.flw_ref } };
        }
        return { ok: false, error: String(json?.message ?? `gateway responded ${http}`).slice(0, 200) };
      } catch (e) {
        return { ok: false, error: String(e?.message ?? e).slice(0, 200) };
      }
    },
  };
}

/** Registry: BILLING_PROVIDER env chooses the gateway (default flutterwave). */
export function billingProvider(log = () => {}) {
  const name = String(process.env.BILLING_PROVIDER || 'flutterwave').toLowerCase();
  if (name === 'flutterwave') return flutterwaveProvider({ log });
  // Future gateways implement the same two-function contract and register here.
  return flutterwaveProvider({ log });
}

/** Subscription period helper: monthly periods. */
export function periodWindow(fromIso) {
  const start = fromIso ? new Date(fromIso) : new Date();
  const end = new Date(start.getTime() + 30 * 86400000);
  return { periodStart: start.toISOString(), periodEnd: end.toISOString() };
}

/** Whether an org may create another monitor under its active plan (G3). */
export async function checkMonitorQuota(store, org) {
  // Legacy orgs (created before monetization, no subscription doc) are not
  // limited — honest grandfathering, no regression for existing monitors.
  if (!org) return { ok: true };
  const { data } = await store.list('subscriptions', { filter: eq('orgId', String(org.id)), limit: 10 });
  const sub = (data ?? []).find((s) => s.status === 'active');
  if (!sub) return { ok: true, legacy: true };
  const plan = await store.get('plans', sub.planId);
  if (!plan) return { ok: true };
  const { data: mons } = await store.list('monitors', { filter: eq('orgId', String(org.id)), limit: 10000 });
  const count = (mons ?? []).filter((m) => m.paused !== true).length;
  if (count >= plan.maxMonitors) {
    return { ok: false, limit: plan.maxMonitors, plan: plan.name, code: 'PLAN_LIMIT', error: `plan ${plan.name} allows ${plan.maxMonitors} monitors — upgrade to add more` };
  }
  return { ok: true, limit: plan.maxMonitors, plan: plan.name };
}
