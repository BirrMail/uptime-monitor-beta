// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — alert delivery (22 Rojab 1448 AH). Email rides SMTP
// (SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS, defaulting to the sanctioned Gmail
// app-password exception — BirrMail is itself a monitored service, so a
// BirrMail-only alert path would be a single point of failure). Webhooks carry
// an HMAC-SHA256 signature; Telegram rides the Bot API; Slack, Discord and
// Microsoft Teams ride their native incoming-webhook formats (G9). Honest
// results only.
import tls from 'node:tls';
import crypto from 'node:crypto';

function b64(s) { return Buffer.from(s).toString('base64'); }

export function smtpCredsFromEnv() {
  const env = process.env;
  const host = env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(env.SMTP_PORT || 465);
  const user = env.SMTP_USER || env.GMAIL_USER || env.UPTIME_GMAIL_USER || '';
  const pass = (env.SMTP_PASS || env.GMAIL_APP_PASS || env.UPTIME_GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  return { host, port, user, pass };
}

/** Minimal SMTP-over-TLS sender (zero-dep). */
export async function sendEmail({ host = 'smtp.gmail.com', port = 465, user, pass, from, to, subject, text }) {
  return new Promise((resolve, reject) => {
    const sock = tls.connect({ host, port, servername: host }, () => {});
    let step = 0;
    const cmds = [
      `EHLO uptime.local`,
      `AUTH LOGIN`,
      b64(user),
      b64(pass),
      `MAIL FROM:<${from}>`,
      `RCPT TO:<${to}>`,
      `DATA`,
      [
        `From: Uptime Monitor <${from}>`,
        `To: <${to}>`,
        `Subject: ${subject}`,
        `Content-Type: text/plain; charset=utf-8`,
        ``,
        text,
      ].join('\r\n') + '\r\n.',
      `QUIT`,
    ];
    let buf = '';
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      if (!/\r?\n\d{3} /.test(buf.slice(-6))) return;
      const code = Number(buf.trim().slice(0, 3));
      buf = '';
      if (code >= 500) { sock.destroy(); return reject(new Error(`smtp ${code}`)); }
      if (step < cmds.length) { sock.write(cmds[step] + '\r\n'); step += 1; return; }
      sock.end();
      resolve(true);
    });
    sock.on('error', reject);
    sock.setTimeout(20000, () => { sock.destroy(); reject(new Error('smtp timeout')); });
    if (sock.writable && step === 0 && !sock.pending) { sock.write(cmds[0] + '\r\n'); step = 1; }
    sock.on('connect', () => { if (step === 0) { sock.write(cmds[0] + '\r\n'); step = 1; } });
  });
}

/** Deliver an alert through a channel. Returns the honest delivery result. */
export async function deliver(channel, alert) {
  const at = new Date().toISOString();
  try {
    if (channel.type === 'email') {
      const { host, port, user, pass } = smtpCredsFromEnv();
      if (!user || !pass) return { channel: channel.id, ok: false, at, error: 'SMTP_USER/SMTP_PASS (or GMAIL_APP_PASS) env missing — honest skip' };
      await sendEmail({ host, port, user, pass, from: user, to: channel.target, subject: alert.subject, text: alert.text });
      return { channel: channel.id, ok: true, at, via: `${host}:${port}` };
    }
    if (channel.type === 'webhook') {
      const body = JSON.stringify({ ...alert, channel: channel.name, at });
      const headers = { 'content-type': 'application/json', 'x-uptime-event': alert.event ?? 'test' };
      if (channel.secret) {
        const sig = crypto.createHmac('sha256', String(channel.secret)).update(body).digest('hex');
        headers['x-uptime-signature'] = `sha256=${sig}`;
      }
      const res = await fetch(channel.target, { method: 'POST', headers, body, signal: AbortSignal.timeout(15000) });
      return { channel: channel.id, ok: res.ok, at, status: res.status, error: res.ok ? null : `webhook responded ${res.status}` };
    }
    if (channel.type === 'slack') {
      const res = await fetch(channel.target, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: `*${alert.subject}*\n${alert.text}`.slice(0, 3900) }),
        signal: AbortSignal.timeout(15000),
      });
      const txt = await res.text().catch(() => '');
      return { channel: channel.id, ok: res.ok, at, status: res.status, error: res.ok ? null : `slack responded ${res.status} ${txt.slice(0, 120)}` };
    }
    if (channel.type === 'discord') {
      const res = await fetch(channel.target, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'Uptime Monitor', content: `**${alert.subject}**\n${alert.text}`.slice(0, 1900) }),
        signal: AbortSignal.timeout(15000),
      });
      return { channel: channel.id, ok: res.ok, at, status: res.status, error: res.ok ? null : `discord responded ${res.status}` };
    }
    if (channel.type === 'teams') {
      const res = await fetch(channel.target, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: `**${alert.subject}**<br>${String(alert.text).replace(/\n/g, '<br>')}`.slice(0, 6000) }),
        signal: AbortSignal.timeout(15000),
      });
      return { channel: channel.id, ok: res.ok, at, status: res.status, error: res.ok ? null : `teams responded ${res.status}` };
    }
    if (channel.type === 'telegram') {
      const token = channel.botToken;
      const chatId = channel.chatId || channel.target;
      if (!token || !chatId) return { channel: channel.id, ok: false, at, error: 'telegram channel missing botToken or chatId' };
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: `${alert.subject}\n${alert.text}`.slice(0, 4000) }),
        signal: AbortSignal.timeout(15000),
      });
      const ok = res.ok;
      const j = await res.json().catch(() => ({}));
      return { channel: channel.id, ok, at, status: res.status, error: ok ? null : String(j?.description ?? `telegram responded ${res.status}`).slice(0, 160) };
    }
    return { channel: channel.id, ok: false, at, error: `unknown channel type ${channel.type}` };
  } catch (e) {
    return { channel: channel.id, ok: false, at, error: String(e?.message ?? e).slice(0, 160) };
  }
}
