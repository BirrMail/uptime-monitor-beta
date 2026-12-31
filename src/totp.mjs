// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — TOTP two-factor auth, RFC 6238 via node:crypto (22 Rojab 1448 AH).
// HMAC-SHA1 over a 30s step, 6 digits, base32 secret (RFC 4648), verification
// window of +/- 1 step. No external services.
import crypto from 'node:crypto';

const B32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf) {
  let bits = 0; let value = 0; let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += B32_ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s) {
  const clean = String(s).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0; let value = 0; const out = [];
  for (const ch of clean) {
    const idx = B32_ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

function hotp(secretB32, counter) {
  const key = base32Decode(secretB32);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const mac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(bin % 1_000_000).padStart(6, '0');
}

export function totpCode(secretB32, { now = Date.now(), period = 30 } = {}) {
  return hotp(secretB32, Math.floor(now / 1000 / period));
}

export function verifyTotp(secretB32, code, { now = Date.now(), period = 30, window = 1 } = {}) {
  if (!secretB32 || !/^\d{6}$/.test(String(code ?? '').trim())) return false;
  const step = Math.floor(now / 1000 / period);
  for (let w = -window; w <= window; w++) {
    if (hotp(secretB32, step + w) === String(code).trim()) return true;
  }
  return false;
}

export function otpauthUri({ label, issuer = 'Uptime Monitor', secret }) {
  const enc = encodeURIComponent;
  // Minimal URI: algorithm/digits/period are omitted because SHA1 / 6 digits /
  // 30s period are the otpauth spec defaults that every authenticator applies.
  // Keeping the URI under 134 bytes lets the embedded zero-dep QR generator
  // (versions 1-6, ECC L) cover realistic email labels; longer labels still
  // degrade honestly (the secret is shown as text next to the QR).
  return `otpauth://totp/${enc(issuer)}:${enc(label)}?secret=${secret}&issuer=${enc(issuer)}`;
}
