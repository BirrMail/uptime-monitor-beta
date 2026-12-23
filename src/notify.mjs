// Uptime Monitor — alert delivery (14 Rojab 1448 AH). BismiLLAH.
// Email alerts ride the Gmail app password (the owner's ONLY email-provider
// exception: BirrMail itself is a monitored service, so a BirrMail-only alert
// path would be a single point of failure). Webhooks are raw fetch.
import tls from 'node:tls';

function b64(s) { return Buffer.from(s).toString('base64'); }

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
      const env = (globalThis).__env || process.env;
      const user = env.UPTIME_GMAIL_USER;
      const pass = (env.UPTIME_GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
      if (!user || !pass) return { channel: channel.id, ok: false, at, error: 'UPTIME_GMAIL_* env missing (honest skip)' };
      await sendEmail({ user, pass, from: user, to: channel.target, subject: alert.subject, text: alert.text });
      return { channel: channel.id, ok: true, at, via: 'gmail-smtp' };
    }
    if (channel.type === 'webhook') {
      const res = await fetch(channel.target, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(alert),
        signal: AbortSignal.timeout(15000),
      });
      return { channel: channel.id, ok: res.ok, at, status: res.status };
    }
    return { channel: channel.id, ok: false, at, error: `unknown channel type ${channel.type}` };
  } catch (e) {
    return { channel: channel.id, ok: false, at, error: String(e).slice(0, 160) };
  }
}
