// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — platform admin console (22 Rojab 1448 AH, UP-1 G1).
// A SEPARATE auth area: credentials come from ADMIN_EMAIL / ADMIN_PASSWORD env
// and are never stored in the database; the session is a stateless signed
// cookie. Manages approvals, orgs, users, monitors, incidents, subscriptions,
// plans, feature flags, broadcast and the platform-wide audit log.
(() => {
  'use strict';
  const rootEl = document.getElementById('admin-root');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtAgo = (iso) => {
    if (!iso) return '—';
    const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  };

  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch(path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(j?.error?.message ?? `request failed (${res.status})`), { status: res.status, code: j?.error?.code });
    return j;
  }

  const TABS = [
    ['overview', 'Overview'], ['approvals', 'Approvals'], ['orgs', 'Organizations'], ['users', 'Users'],
    ['monitors', 'Monitors'], ['incidents', 'Incidents'], ['billing', 'Subscriptions'], ['invoices', 'Invoices'], ['plans', 'Plans'],
    ['flags', 'Flags'], ['broadcast', 'Broadcast'], ['audit', 'Audit log'], ['health', 'System health'],
  ];

  let tab = 'overview';
  let orgQuery = '';

  // ── login ──────────────────────────────────────────────────────────────────
  function paintLogin(configured) {
    if (!configured) {
      rootEl.innerHTML = `<div class="pending-wrap"><div class="pending-card">
        <div class="pending-icon">A</div>
        <h2>Platform admin is not configured</h2>
        <p class="kv">Set the <code class="inline">ADMIN_EMAIL</code> and <code class="inline">ADMIN_PASSWORD</code> environment variables on the deployment to enable this console. Credentials are read from the environment only — they are never stored in the database.</p>
        <p class="auth-links"><a href="/">Back to homepage</a></p>
      </div></div>`;
      return;
    }
    rootEl.innerHTML = `<div class="pending-wrap"><div class="auth-card">
      <div class="logo"><span class="mark">A</span> Platform Admin</div>
      <h2 class="auth-title">Platform administration</h2>
      <p class="auth-sub">Separate administration area — app users sign in at <a href="/app">/app</a>. Credentials come from the deployment environment and are never stored in the database.</p>
      <form id="admin-login">
        <label for="a-email">Admin email</label><input id="a-email" type="email" required autocomplete="username">
        <label for="a-pass">Admin password</label><input id="a-pass" type="password" required autocomplete="current-password">
        <div class="form-error" id="a-err" role="alert" hidden></div>
        <div class="form-actions"><button class="btn" type="submit" id="a-go">Sign in</button></div>
      </form>
      <p class="auth-links"><a href="/">Back to homepage</a></p>
    </div></div>`;
    document.getElementById('admin-login').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('a-err');
      errEl.hidden = true;
      const btn = document.getElementById('a-go');
      btn.disabled = true;
      try {
        await api('/admin/session', { method: 'POST', body: { email: document.getElementById('a-email').value, password: document.getElementById('a-pass').value } });
        boot();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      } finally { btn.disabled = false; }
    });
  }

  // ── dashboard shell ────────────────────────────────────────────────────────
  async function paintDashboard() {
    rootEl.innerHTML = `<div class="admin-wrap">
      <div class="admin-head">
        <span class="tag">Platform Admin</span>
        <b style="flex:1;font-size:16px;letter-spacing:-.02em">Uptime Monitor — global management</b>
        <button class="btn ghost sm" id="ad-logout">Sign out</button>
        <button class="btn ghost sm" id="ad-theme" title="Toggle dark mode">theme</button>
      </div>
      <div class="admin-tabs">${TABS.map(([id, label]) => `<button data-tab="${id}" class="${tab === id ? 'active' : ''}">${esc(label)}</button>`).join('')}</div>
      <div id="ad-body"><p class="kv">loading…</p></div>
    </div>`;
    document.getElementById('ad-logout').addEventListener('click', async () => {
      try { await api('/admin/session', { method: 'DELETE' }); } catch { /* cookie cleared anyway */ }
      paintLogin(true);
    });
    document.getElementById('ad-theme').addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem('um-theme', next); } catch { /* private mode */ }
    });
    rootEl.querySelectorAll('.admin-tabs button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; paintDashboard(); }));
    await paintTab();
  }

  async function paintTab() {
    const body = document.getElementById('ad-body');
    if (!body) return;
    try {
      if (tab === 'overview') await paintOverview(body);
      else if (tab === 'approvals') await paintApprovals(body);
      else if (tab === 'orgs') await paintOrgs(body);
      else if (tab === 'users') await paintUsers(body);
      else if (tab === 'monitors') await paintMonitors(body);
      else if (tab === 'incidents') await paintIncidents(body);
      else if (tab === 'billing') await paintBilling(body);
      else if (tab === 'invoices') await paintInvoices(body);
      else if (tab === 'plans') await paintPlans(body);
      else if (tab === 'flags') await paintFlags(body);
      else if (tab === 'broadcast') await paintBroadcast(body);
      else if (tab === 'audit') await paintAudit(body);
      else if (tab === 'health') await paintHealth(body);
    } catch (e) {
      if (e.status === 401) return paintLogin(true);
      body.innerHTML = `<div class="banner error">${esc(e.message)}</div>`;
    }
  }

  const stat = (n, l, cls = '') => `<div class="stat ${cls}"><div class="n">${esc(n)}</div><div class="l">${esc(l)}</div></div>`;
  const approvalChip = (a) => ({ active: '<span class="pill resolved">active</span>', pending: '<span class="chip amber">pending</span>', rejected: '<span class="chip red">rejected</span>', suspended: '<span class="chip red">suspended</span>' }[a] ?? `<span class="chip">${esc(a)}</span>`);

  async function paintOverview(body) {
    const o = await api('/api/admin/overview');
    body.innerHTML = `
      <div class="stat-grid">
        ${stat(`${o.orgs.total}`, 'organizations', o.orgs.pending ? 'bad' : 'good')}
        ${stat(`${o.orgs.pending}`, 'pending approval', o.orgs.pending ? 'bad' : '')}
        ${stat(`${o.users.total}`, 'users')}
        ${stat(`${o.monitors.total}`, 'monitors')}
        ${stat(`${o.monitors.scheduled}`, 'probes scheduled', 'good')}
        ${stat(`${o.incidents.open}`, 'open incidents', o.incidents.open ? 'bad' : 'good')}
        ${stat(o.billing.mrr, 'MRR (USD)')}
        ${stat(`${o.billing.activeSubscriptions}`, 'active subscriptions')}
      </div>
      <div class="card"><h3>Plan mix</h3><p class="kv">${Object.entries(o.billing.byPlan ?? {}).map(([k, v]) => `${esc(k)}: ${v}`).join(' · ') || 'no active subscriptions yet'}</p></div>
      <div class="card"><h3>Quick actions</h3>
        <div class="row-actions">
          <button class="btn sm" data-go="approvals">Review ${o.orgs.pending} pending org${o.orgs.pending === 1 ? '' : 's'}</button>
          <button class="btn ghost sm" data-go="broadcast">Broadcast a banner</button>
          <button class="btn ghost sm" data-go="flags">Feature flags</button>
        </div>
      </div>`;
    body.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.go; paintDashboard(); }));
  }

  async function paintApprovals(body) {
    const r = await api('/api/admin/orgs');
    const pending = (r.data ?? []).filter((o) => o.approval === 'pending');
    body.innerHTML = pending.length ? `<div class="table-wrap"><table>
      <thead><tr><th>org</th><th>owner</th><th>requested</th><th></th></tr></thead>
      <tbody>${pending.map((o) => `<tr>
        <td><b>${esc(o.name)}</b><div class="kv">${o.monitors} monitors · ${o.id.slice(0, 10)}…</div></td>
        <td class="kv">${esc(o.ownerEmail ?? '—')}</td>
        <td class="kv">${esc(fmtAgo(o.createdAt))}</td>
        <td><div class="row-actions">
          <button class="btn sm" data-act="approve" data-id="${esc(o.id)}">Approve</button>
          <button class="btn danger sm" data-act="reject" data-id="${esc(o.id)}">Reject</button>
        </div></td>
      </tr>`).join('')}</tbody></table></div>` : '<div class="empty"><b>No pending approvals</b><p class="kv">New organizations will queue here for approval before they can use the platform.</p></div>';
    wireOrgActions(body);
  }

  async function paintOrgs(body) {
    const r = await api(`/api/admin/orgs?q=${encodeURIComponent(orgQuery)}`);
    body.innerHTML = `
      <div style="display:flex;gap:8px;margin-bottom:12px"><input id="org-q" type="search" placeholder="Search org or owner email" value="${esc(orgQuery)}" style="max-width:280px"><button class="btn ghost sm" id="org-q-go">Search</button></div>
      <div class="table-wrap"><table>
      <thead><tr><th>org</th><th>owner</th><th>state</th><th>plan</th><th>monitors</th><th>created</th><th></th></tr></thead>
      <tbody>${(r.data ?? []).map((o) => `<tr>
        <td><b>${esc(o.name)}</b><div class="kv mono">${esc(o.id)}</div></td>
        <td class="kv">${esc(o.ownerEmail ?? '—')}</td>
        <td>${approvalChip(o.approval)}${o.onboarded ? ' <span class="chip green">onboarded</span>' : ''}</td>
        <td class="kv">${esc(o.subscription ? `${o.subscription.planName} (${o.subscription.status})` : o.plan ?? '—')}</td>
        <td class="kv">${o.monitors}</td>
        <td class="kv">${esc(fmtAgo(o.createdAt))}</td>
        <td><div class="row-actions">
          ${o.approval !== 'active' ? `<button class="btn sm" data-act="approve" data-id="${esc(o.id)}">Approve</button>` : ''}
          ${o.approval === 'active' ? `<button class="btn ghost sm" data-act="suspend" data-id="${esc(o.id)}">Suspend</button>` : ''}
          ${o.approval !== 'rejected' ? `<button class="btn ghost sm" data-act="reject" data-id="${esc(o.id)}">Reject</button>` : ''}
          <button class="btn ghost sm" data-act="delete" data-id="${esc(o.id)}">Delete</button>
        </div></td>
      </tr>`).join('')}</tbody></table></div>`;
    document.getElementById('org-q-go').addEventListener('click', () => { orgQuery = document.getElementById('org-q').value; paintTab(); });
    wireOrgActions(body);
  }

  function wireOrgActions(scope) {
    scope.querySelectorAll('[data-act]').forEach((btn) => btn.addEventListener('click', async () => {
      const act = btn.dataset.act;
      const id = btn.dataset.id;
      if (act === 'delete' && !confirm('Delete this organization, its users and revoke all sessions? Monitors remain for audit.')) return;
      try {
        await api(`/api/admin/orgs/${encodeURIComponent(id)}/${act}`, { method: 'POST' });
        paintTab();
      } catch (e) { alert(e.message); }
    }));
  }

  async function paintUsers(body) {
    const r = await api('/api/admin/users');
    body.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>user</th><th>org</th><th>role</th><th>state</th><th>2FA</th><th>last login</th><th></th></tr></thead>
      <tbody>${(r.data ?? []).map((u) => `<tr>
        <td><b>${esc(u.email)}</b><div class="kv">${esc(u.name || '—')}</div></td>
        <td class="kv">${esc(u.orgName ?? u.orgId ?? '—')}</td>
        <td><span class="chip">${esc(u.role)}</span></td>
        <td>${u.status === 'suspended' ? '<span class="chip red">suspended</span>' : '<span class="chip green">active</span>'}</td>
        <td class="kv">${u.totp ? 'enabled' : '—'}</td>
        <td class="kv">${esc(fmtAgo(u.lastLoginAt))}</td>
        <td><div class="row-actions">
          ${u.status === 'active' ? `<button class="btn ghost sm" data-act="suspend" data-id="${esc(u.id)}">Suspend</button>` : `<button class="btn sm" data-act="activate" data-id="${esc(u.id)}">Activate</button>`}
          <button class="btn ghost sm" data-act="reset-password" data-id="${esc(u.id)}" title="Reset to the standard access phrase and revoke sessions">Reset password</button>
        </div></td>
      </tr>`).join('')}</tbody></table></div>`;
    body.querySelectorAll('[data-act]').forEach((btn) => btn.addEventListener('click', async () => {
      const act = btn.dataset.act;
      const id = btn.dataset.id;
      if (act === 'reset-password' && !confirm(`Reset this user's password to the standard platform access phrase and revoke all their sessions?`)) return;
      try { await api(`/api/admin/users/${encodeURIComponent(id)}/${act}`, { method: 'POST' }); paintTab(); }
      catch (e) { alert(e.message); }
    }));
  }

  async function paintMonitors(body) {
    const r = await api('/api/admin/monitors');
    body.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>monitor</th><th>org</th><th>type</th><th>state</th><th>latency</th><th>checked</th></tr></thead>
      <tbody>${(r.data ?? []).map((m) => `<tr>
        <td><b>${esc(m.name)}</b></td>
        <td class="kv">${esc(m.orgName ?? m.orgId)}</td>
        <td><span class="chip">${esc(m.type)}</span></td>
        <td><span class="pill ${esc(m.status === 'up' ? 'up' : m.status === 'down' ? 'down' : 'pause')}">${esc(m.status)}</span></td>
        <td class="kv">${m.lastLatencyMs != null ? `${m.lastLatencyMs} ms` : '—'}</td>
        <td class="kv">${esc(fmtAgo(m.lastAt))}</td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  async function paintIncidents(body) {
    const r = await api('/api/admin/incidents?limit=100');
    body.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>monitor</th><th>state</th><th>opened</th><th>duration</th><th>cause</th></tr></thead>
      <tbody>${(r.data ?? []).map((i) => `<tr>
        <td><b>${esc(i.monitorName)}</b></td>
        <td><span class="pill ${esc(i.status)}">${esc(i.status)}</span></td>
        <td class="kv">${esc(fmtAgo(i.openedAt))}</td>
        <td class="kv">${i.durationSec ? `${i.durationSec}s` : i.resolvedAt ? '—' : 'ongoing'}</td>
        <td class="kv">${esc(String(i.cause ?? '').slice(0, 70))}</td>
      </tr>`).join('') || '<tr><td colspan="5" class="kv">No incidents platform-wide.</td></tr>'}</tbody></table></div>`;
  }

  async function paintBilling(body) {
    const r = await api('/api/admin/subscriptions');
    body.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>org</th><th>plan</th><th>state</th><th>amount</th><th>period end</th><th>renew</th></tr></thead>
      <tbody>${(r.data ?? []).map((s) => `<tr>
        <td><b>${esc(s.orgName ?? s.orgId)}</b></td>
        <td>${esc(s.planName ?? s.planId)}${s.pendingPlanName ? ` <span class="chip amber">→ ${esc(s.pendingPlanName)} at period end</span>` : ''}</td>
        <td><span class="chip ${s.status === 'active' ? 'green' : s.status === 'past_due' ? 'amber' : ''}">${esc(s.status)}</span></td>
        <td class="kv">${s.amount ?? 0} ${esc(s.currency ?? 'USD')}</td>
        <td class="kv">${esc(String(s.periodEnd ?? '—').slice(0, 10))}</td>
        <td class="kv">${s.autoRenew === false ? 'off' : 'on'}</td>
      </tr>`).join('') || '<tr><td colspan="6" class="kv">No subscriptions yet.</td></tr>'}</tbody></table></div>`;
  }

  async function paintInvoices(body) {
    // Track 2-b: platform-wide invoice ledger.
    const r = await api('/api/admin/invoices?limit=300');
    const rows = r.data ?? [];
    body.innerHTML = rows.length ? `<div class="table-wrap scroll"><table>
      <thead><tr><th>number</th><th>org</th><th>plan</th><th>amount</th><th>status</th><th>kind</th><th>created</th><th>paid</th></tr></thead>
      <tbody>${rows.map((i) => `<tr>
        <td class="mono">#${esc(i.number)}</td>
        <td>${esc(i.orgName ?? i.orgId ?? '—')}</td>
        <td>${esc(i.planName ?? '')}</td>
        <td class="kv">${esc(i.amount ?? 0)} ${esc(i.currency ?? 'USD')}</td>
        <td><span class="chip ${i.status === 'paid' ? 'green' : i.status === 'due' ? 'amber' : 'red'}">${esc(i.status)}</span></td>
        <td><span class="chip">${esc(i.kind ?? 'subscription')}</span></td>
        <td class="kv">${esc(fmtAgo(i.createdAt))}</td>
        <td class="kv">${i.paidAt ? esc(fmtAgo(i.paidAt)) : '—'}</td>
      </tr>`).join('')}</tbody></table></div>` : '<div class="empty"><b>No invoices yet</b><p class="kv">Paid and renewal invoices appear here as they are raised.</p></div>';
  }

  async function paintHealth(body) {
    // Track 2-b: honest system health for the operator.
    const h = await api('/api/admin/health');
    body.innerHTML = `
      <div class="stat-grid">
        ${stat(h.status, 'platform status', h.status === 'ok' ? 'good' : 'bad')}
        ${stat(`v${esc(h.version)}`, 'engine version')}
        ${stat(`${Math.round((h.uptimeSec ?? 0) / 3600)}h`, 'process uptime')}
        ${stat(`${h.engine?.scheduled ?? 0}`, 'probes scheduled', 'good')}
        ${stat(`${h.plans ?? 0}`, 'plans in catalog')}
      </div>
      <div class="card"><h3>Storage plane</h3><p class="kv">provider <b>${esc(h.store?.provider ?? '?')}</b>${h.store?.memory ? ' (in-memory, ephemeral)' : ''} · reachable <b>${h.store?.reachable ? 'yes' : 'no'}</b>${h.store?.error ? ` · error: ${esc(h.store.error)}` : ''}</p></div>
      <div class="card"><h3>Integrations</h3><p class="kv">billing gateway <b>${esc(h.billing?.provider ?? '?')}</b> ${h.billing?.configured ? '(configured)' : '(not configured — free tier only)'} · mail <b>${h.mail?.configured ? 'configured' : 'not configured'}</b> · probe retention ${esc(h.engine?.probeKeepDays ?? '?')} days · concurrency ${esc(h.engine?.concurrency ?? '?')}</p></div>
      <div class="card"><h3>Environment contract</h3><p class="kv">Credentials live in the deployment environment only. Expected names: <code class="inline">ADMIN_EMAIL</code>, <code class="inline">ADMIN_PASSWORD</code>, <code class="inline">SESSION_SECRET</code>, <code class="inline">SUPABASE_URL</code>, <code class="inline">SUPABASE_DB</code>, <code class="inline">UPTIME_BAAS_PROVIDER</code>, <code class="inline">UPTIME_COSLAYER_*</code>, <code class="inline">GMAIL_APP_PASS</code>, <code class="inline">FLW_PUBLIC_KEY</code>, <code class="inline">FLW_SECRET_KEY</code>, <code class="inline">FLW_SECRET_HASH</code>, <code class="inline">UPTIME_PUBLIC_BASE_URL</code>. Values are never stored in the database or printed here.</p></div>`;
  }

  async function paintPlans(body) {
    const r = await api('/api/admin/plans');
    body.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <p class="kv">Four tiers are seeded by default; prices, limits, feature lists and visibility are all editable. Custom tiers can be added and deleted (while unused).</p>
      <button class="btn sm" id="plan-new">Add plan</button>
    </div>
    <div class="grid">${(r.data ?? []).map((p) => `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center"><h3>${esc(p.name)}</h3><span class="chip ${p.enabled === false ? 'red' : 'green'}">${p.enabled === false ? 'hidden' : 'visible'}</span></div>
        <p class="kv mono" style="margin:0">${esc(p.id)}</p>
        <div class="form-row">
          <div><label>Price monthly</label><input data-f="priceMonthly" data-id="${esc(p.id)}" value="${esc(p.priceMonthly)}"></div>
          <div><label>Max monitors</label><input data-f="maxMonitors" data-id="${esc(p.id)}" value="${esc(p.maxMonitors)}"></div>
        </div>
        <div class="form-row">
          <div><label>Min interval (sec)</label><input data-f="minIntervalSec" data-id="${esc(p.id)}" value="${esc(p.minIntervalSec)}"></div>
          <div><label>Currency</label><input data-f="currency" data-id="${esc(p.id)}" value="${esc(p.currency)}"></div>
        </div>
        <label>Features (pipe-separated)</label><textarea data-f="features" data-id="${esc(p.id)}">${esc((p.features ?? []).join(' | '))}</textarea>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-f="enabled" data-id="${esc(p.id)}" ${p.enabled !== false ? 'checked' : ''} style="width:auto"> Visible on pricing</label>
        <div class="form-actions">
          ${String(p.id).startsWith('plan_free') ? '' : `<button class="btn danger sm" data-del="${esc(p.id)}">Delete</button>`}
          <button class="btn sm" data-save="${esc(p.id)}">Save plan</button>
        </div>
      </div>`).join('')}</div>`;
    body.querySelector('#plan-new').addEventListener('click', async () => {
      const name = prompt('Plan name (e.g. Scale)');
      if (!name) return;
      const price = Number(prompt('Price monthly (USD)', '49') ?? '49');
      const maxMonitors = Number(prompt('Max monitors', '150') ?? '150');
      try {
        await api('/api/admin/plans', { method: 'POST', body: { name, priceMonthly: price, maxMonitors, minIntervalSec: 30, currency: 'USD', features: ['Custom tier'], sortOrder: 5, enabled: true } });
        paintTab();
      } catch (e) { alert(e.message); }
    });
    body.querySelectorAll('[data-del]').forEach((btn) => btn.addEventListener('click', async () => {
      if (!confirm('Delete this plan? Only possible while no active subscription uses it.')) return;
      try { await api(`/api/admin/plans/${encodeURIComponent(btn.dataset.del)}`, { method: 'DELETE' }); paintTab(); }
      catch (e) { alert(e.message); }
    }));
    body.querySelectorAll('[data-save]').forEach((btn) => btn.addEventListener('click', async () => {
      const id = btn.dataset.save;
      const get = (f) => body.querySelector(`[data-f="${f}"][data-id="${id}"]`);
      const bodyOut = {
        priceMonthly: Number(get('priceMonthly').value),
        maxMonitors: Number(get('maxMonitors').value),
        minIntervalSec: Number(get('minIntervalSec').value),
        currency: get('currency').value,
        features: get('features').value.split('|').map((s) => s.trim()).filter(Boolean),
        enabled: get('enabled').checked,
      };
      try { await api(`/api/admin/plans/${encodeURIComponent(id)}`, { method: 'PATCH', body: bodyOut }); alert('Plan saved'); paintTab(); }
      catch (e) { alert(e.message); }
    }));
  }

  async function paintFlags(body) {
    const r = await api('/api/admin/flags');
    const f = r.flags ?? {};
    body.innerHTML = `<div class="card">
      <h3>Feature flags</h3>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="fl-signup" ${f.signupEnabled !== false ? 'checked' : ''} style="width:auto"> Public signups enabled</label>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="fl-maint" ${f.maintenanceMode === true ? 'checked' : ''} style="width:auto"> Maintenance mode flag (informational)</label>
      <div class="form-actions"><button class="btn sm" id="fl-save">Save flags</button></div>
    </div>`;
    document.getElementById('fl-save').addEventListener('click', async () => {
      try {
        await api('/api/admin/flags', { method: 'POST', body: { signupEnabled: document.getElementById('fl-signup').checked, maintenanceMode: document.getElementById('fl-maint').checked } });
        alert('Flags saved');
      } catch (e) { alert(e.message); }
    });
  }

  async function paintBroadcast(body) {
    const r = await api('/api/admin/broadcast');
    const b = r.broadcast;
    body.innerHTML = `<div class="card">
      <h3>Broadcast banner</h3>
      <p class="kv">Shows a dismissible banner inside every signed-in dashboard. Clear it to remove.</p>
      ${b ? `<div class="banner ${b.level === 'critical' ? 'error' : b.level === 'warn' ? 'warn' : 'info'}"><b>${esc(b.level)}:</b> ${esc(b.message)} <span class="kv">(${esc(fmtAgo(b.at))})</span></div>` : '<p class="kv">No active broadcast.</p>'}
      <label>Message</label><textarea id="bc-msg" maxlength="300" placeholder="Scheduled maintenance tonight 02:00-03:00 UTC"></textarea>
      <label>Level</label><select id="bc-level" style="max-width:200px"><option value="info">info</option><option value="warn">warn</option><option value="critical">critical</option></select>
      <div class="form-actions">
        ${b ? '<button class="btn ghost sm" id="bc-clear">Clear broadcast</button>' : ''}
        <button class="btn sm" id="bc-set">Publish banner</button>
      </div>
    </div>`;
    document.getElementById('bc-set').addEventListener('click', async () => {
      const msg = document.getElementById('bc-msg').value.trim();
      if (!msg) return alert('Message required');
      try { await api('/api/admin/broadcast', { method: 'POST', body: { message: msg, level: document.getElementById('bc-level').value } }); paintTab(); }
      catch (e) { alert(e.message); }
    });
    const clearBtn = document.getElementById('bc-clear');
    if (clearBtn) clearBtn.addEventListener('click', async () => {
      try { await api('/api/admin/broadcast', { method: 'POST', body: { message: '' } }); paintTab(); }
      catch (e) { alert(e.message); }
    });
  }

  async function paintAudit(body) {
    const r = await api('/api/admin/audit?limit=150');
    body.innerHTML = `<div class="table-wrap scroll"><table>
      <thead><tr><th>when</th><th>actor</th><th>action</th><th>entity</th><th>detail</th></tr></thead>
      <tbody>${(r.data ?? []).map((a) => `<tr>
        <td class="kv" style="white-space:nowrap">${esc(fmtAgo(a.at))}</td>
        <td class="kv">${esc(a.actorEmail ?? 'system')}</td>
        <td><code class="inline">${esc(a.action)}</code></td>
        <td class="kv">${esc(a.entity)}${a.entityId ? ` · ${esc(String(a.entityId).slice(0, 12))}` : ''}</td>
        <td class="kv mono" style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(JSON.stringify(a.detail ?? {})).slice(0, 90)}</td>
      </tr>`).join('') || '<tr><td colspan="5" class="kv">Audit log is empty.</td></tr>'}</tbody></table></div>`;
  }

  async function boot() {
    document.title = 'Platform Admin — Uptime Monitor';
    const configured = rootEl.dataset.configured === '1';
    if (!configured) return paintLogin(false);
    try {
      await api('/api/admin/overview');
      paintDashboard();
      connectAdminStream();
    } catch (e) {
      paintLogin(true);
    }
  }
  // Track 2-b realtime: signups, decisions and payments refresh the console
  // live. The approvals tab reloads on org events; billing refreshes on
  // invoice events.
  function connectAdminStream() {
    try {
      const es = new EventSource('/api/admin/rt');
      es.addEventListener('org', () => { if (['approvals', 'orgs', 'overview'].includes(tab)) paintTab(); });
      es.addEventListener('billing', () => { if (['invoices', 'billing', 'overview'].includes(tab)) paintTab(); });
    } catch { /* SSE unavailable — tabs still refresh manually */ }
  }
  boot();
})();
