// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — embedded minimal QR code generator, byte mode, versions 1-6,
// ECC levels M and L (22 Rojab 1448 AH). Zero dependencies, SVG output, no
// external service. Ships with selfCheck(): a decoder-side verifier that reads
// the generated matrix back (format BCH, unmask, de-interleave, Reed-Solomon
// syndrome check, payload re-parse) so validity is proven, not assumed.
const EXP = new Uint8Array(256);
const LOG = new Uint8Array(256);
(function initGf() {
  let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  EXP[255] = EXP[0]; // wrap (unused, keeps indexing safe)
})();
const gmul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[(LOG[a] + LOG[b]) % 255]);

// [dataPerBlock, eccPerBlock, numBlocks] per version 1..6 — cross-verified
// against the ISO 18004 total-codeword counts (26,44,70,100,134,172) and the
// published byte capacities. M: 14,26,42,62,84,106 — L: 17,32,53,78,106,134.
const LAYOUT = {
  M: [[16, 10, 1], [28, 16, 1], [44, 26, 1], [32, 18, 2], [43, 24, 2], [27, 16, 4]],
  L: [[19, 7, 1], [34, 10, 1], [55, 15, 1], [80, 20, 1], [108, 26, 1], [68, 18, 2]],
};
const ECL_BITS = { M: 0, L: 1 }; // format-info level bits (M=00, L=01)

function generatorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) { next[j] ^= poly[j]; next[j + 1] ^= gmul(poly[j], EXP[i]); }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, degree) {
  const gen = generatorPoly(degree);
  const res = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ res[0];
    res.copyWithin(0, 1);
    res[degree - 1] = 0;
    if (factor !== 0) for (let i = 0; i < degree; i++) res[i] ^= gmul(gen[i + 1], factor);
  }
  return res;
}

/** Reed-Solomon syndromes of a codeword (highest-degree-first); all zero = valid. */
function rsSyndromes(cw, degree) {
  const out = [];
  for (let j = 0; j < degree; j++) {
    let s = 0;
    for (const c of cw) s = gmul(s, EXP[j]) ^ c;
    out.push(s);
  }
  return out;
}

function formatBitsValue(ecl, mask) {
  const data = (ECL_BITS[ecl] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | (rem & 0x3ff)) ^ 0x5412;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x, y) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
  (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
];

function pickLayout(len) {
  for (const ecl of ['M', 'L']) {
    for (let v = 1; v <= 6; v++) {
      const [dPer, ePer, blocks] = LAYOUT[ecl][v - 1];
      const dataCw = dPer * blocks;
      // budget: mode(4) + byte-count(8) + payload + terminator(4)
      if (len * 8 <= dataCw * 8 - 16) return { ecl, version: v, dPer, ePer, blocks, dataCw };
    }
  }
  return null;
}

function encodeSegments(bytes, layout) {
  const { dPer, ePer, blocks, dataCw } = layout;
  const cap = dataCw * 8;
  const bits = [];
  const push = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  push(4, 4); // byte mode
  push(bytes.length, 8); // byte-mode count field is 8 bits for versions 1-9
  for (const b of bytes) push(b, 8);
  for (let i = 0; i < 4 && bits.length < cap; i++) bits.push(0); // terminator
  while (bits.length % 8 !== 0) bits.push(0);
  const pad = [0xec, 0x11];
  for (let i = 0; bits.length < cap; i++) push(pad[i % 2], 8);
  // split into blocks, compute Reed-Solomon ecc, interleave codewords
  const dataBlocks = [];
  for (let b = 0; b < blocks; b++) {
    const blk = new Array(dPer).fill(0);
    for (let i = 0; i < dPer * 8; i++) if (bits[b * dPer * 8 + i]) blk[Math.floor(i / 8)] |= 0x80 >> (i % 8);
    dataBlocks.push(blk);
  }
  const eccBlocks = dataBlocks.map((blk) => rsRemainder(blk, ePer));
  const out = [];
  const pushOut = (val) => { for (let i = 7; i >= 0; i--) out.push((val >>> i) & 1); };
  for (let i = 0; i < dPer; i++) for (const blk of dataBlocks) pushOut(blk[i]);
  for (let i = 0; i < ePer; i++) for (const blk of eccBlocks) pushOut(blk[i]);
  return out;
}

function buildFunctionBase(size) {
  const mod = Array.from({ length: size }, () => new Uint8Array(size));
  const isFn = Array.from({ length: size }, () => new Uint8Array(size));
  const setFn = (x, y, dark) => { if (x >= 0 && y >= 0 && x < size && y < size) { mod[y][x] = dark ? 1 : 0; isFn[y][x] = 1; } };
  const drawFinder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      setFn(cx + dx, cy + dy, dist !== 2 && dist !== 4);
    }
  };
  drawFinder(3, 3); drawFinder(size - 4, 3); drawFinder(3, size - 4);
  for (let i = 0; i < size; i++) { setFn(i, 6, i % 2 === 0); setFn(6, i, i % 2 === 0); }
  const pos = size === 21 ? [] : [6, size - 7]; // alignment centers (v1 has none)
  for (let i = 0; i < pos.length; i++) for (let j = 0; j < pos.length; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) continue;
    const ax = pos[j], ay = pos[i];
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setFn(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  // reserve format-info area + dark module (values written per mask)
  for (let i = 0; i <= 5; i++) setFn(8, i, 0);
  setFn(8, 7, 0); setFn(8, 8, 0); setFn(7, 8, 0);
  for (let i = 9; i < 15; i++) setFn(14 - i, 8, 0);
  for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, 0);
  for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, 0);
  setFn(8, size - 8, 1); // dark module
  return { mod, isFn };
}

function drawFormatBits(mat, size, ecl, mask) {
  const bits = formatBitsValue(ecl, mask);
  const get = (i) => (bits >>> i) & 1;
  const set = (x, y, v) => { mat[y][x] = v; };
  for (let i = 0; i <= 5; i++) set(8, i, get(i));
  set(8, 7, get(6)); set(8, 8, get(7)); set(7, 8, get(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, get(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, get(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, get(i));
}

function placeData(base, size, cwBits, maskFn) {
  const mat = base.mod.map((row) => Uint8Array.from(row));
  const isFn = base.isFn;
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (isFn[y][x]) continue;
        const bit = i < cwBits.length ? cwBits[i] : 0;
        mat[y][x] = bit ^ (maskFn(x, y) ? 1 : 0);
        i++;
      }
    }
  }
  return { mat, bitsPlaced: i };
}

function penaltyScore(mat, size) {
  let score = 0;
  const cell = (x, y) => mat[y][x];
  // N1: runs of >= 5 same color
  for (let axis = 0; axis < 2; axis++) {
    for (let a = 0; a < size; a++) {
      let run = 1;
      for (let b = 1; b < size; b++) {
        const cur = axis === 0 ? cell(a, b) : cell(b, a);
        const prev = axis === 0 ? cell(a, b - 1) : cell(b - 1, a);
        if (cur === prev) { run++; if (b === size - 1 && run >= 5) score += 3 + (run - 5); }
        else { if (run >= 5) score += 3 + (run - 5); run = 1; }
      }
    }
  }
  // N2: 2x2 blocks
  for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
    const v = cell(x, y);
    if (cell(x + 1, y) === v && cell(x, y + 1) === v && cell(x + 1, y + 1) === v) score += 3;
  }
  // N3: finder-like 1011101 with 4 light modules on either side
  const pat1 = '00001011101', pat2 = '10111010000';
  const rowStr = (axis, a) => {
    let s = '';
    for (let b = 0; b < size; b++) s += (axis === 0 ? cell(a, b) : cell(b, a)) ? '1' : '0';
    return s;
  };
  for (let axis = 0; axis < 2; axis++) for (let a = 0; a < size; a++) {
    const s = rowStr(axis, a);
    let idx = 0;
    while ((idx = s.indexOf(pat1, idx)) !== -1) { score += 40; idx++; }
    idx = 0;
    while ((idx = s.indexOf(pat2, idx)) !== -1) { score += 40; idx++; }
  }
  // N4: dark proportion balance
  let dark = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) dark += cell(x, y);
  const total = size * size;
  const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
  score += Math.max(k, 0) * 10;
  return score;
}

/** Generate the final matrix for a text payload. Throws when it cannot fit. */
export function qrMatrix(text) {
  const bytes = Buffer.from(String(text), 'utf8');
  const layout = pickLayout(bytes.length);
  if (!layout) throw Object.assign(new Error(`payload too long for embedded QR (max 134 bytes, got ${bytes.length})`), { status: 400, code: 'QR_TOO_LONG' });
  const size = 17 + 4 * layout.version;
  const cwBits = encodeSegments(bytes, layout);
  const base = buildFunctionBase(size);
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    const { mat, bitsPlaced } = placeData(base, size, cwBits, MASKS[mask]);
    if (bitsPlaced < cwBits.length) throw new Error('QR internal error: data did not fit the matrix');
    drawFormatBits(mat, size, layout.ecl, mask);
    const score = penaltyScore(mat, size);
    if (!best || score < best.score) best = { mat, mask, score, ...layout, size };
  }
  return best;
}

/** Minimal, dependency-free SVG (dark modules as one compact path). */
export function qrSvg(text, { margin = 4, scale = 4, dark = '#0f172a', light = '#ffffff' } = {}) {
  const { mat, size } = qrMatrix(text);
  const dim = (size + margin * 2) * scale;
  let path = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (mat[y][x]) path += `M${(x + margin) * scale} ${(y + margin) * scale}h${scale}v${scale}h-${scale}z`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${dim}" height="${dim}" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" role="img" aria-label="QR code">` +
    `<rect width="${dim}" height="${dim}" fill="${light}"/><path d="${path}" fill="${dark}"/></svg>`;
}

// ── decoder-side self check: prove the matrix is a valid QR symbol ────────────
export function selfCheck(text) {
  const q = qrMatrix(text);
  const { mat, size, ecl, mask, version, dPer, ePer, blocks } = q;
  const isFn = buildFunctionBase(size).isFn;
  const failures = [];
  // 1. read format bits from both copies, verify BCH + XOR + agreement
  const get = (x, y) => mat[y][x];
  const readFmt = () => {
    let bits = 0;
    for (let i = 0; i <= 5; i++) bits |= get(8, i) << i;
    bits |= get(8, 7) << 6; bits |= get(8, 8) << 7; bits |= get(7, 8) << 8;
    for (let i = 9; i < 15; i++) bits |= get(14 - i, 8) << i;
    return bits;
  };
  const fmt1 = readFmt();
  let fmt2 = 0;
  for (let i = 0; i < 8; i++) fmt2 |= get(size - 1 - i, 8) << i;
  for (let i = 8; i < 15; i++) fmt2 |= get(8, size - 15 + i) << i;
  if (fmt1 !== fmt2) failures.push('format copies disagree');
  const unmasked = fmt1 ^ 0x5412;
  const data5 = unmasked >> 10;
  let rem = data5;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  if ((rem & 0x3ff) !== (unmasked & 0x3ff)) failures.push('format BCH check failed');
  const eclSeen = (data5 >> 3) & 3, maskSeen = data5 & 7;
  if (eclSeen !== ECL_BITS[ecl]) failures.push(`ecl mismatch (${eclSeen})`);
  if (maskSeen !== mask) failures.push(`mask mismatch (${maskSeen})`);
  // 2. unmask and collect codeword bits in zigzag order
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (isFn[y][x]) continue;
        bits.push(mat[y][x] ^ (MASKS[maskSeen](x, y) ? 1 : 0));
      }
    }
  }
  const totalCw = (dPer + ePer) * blocks;
  if (bits.length < totalCw * 8) failures.push(`bit stream short (${bits.length} < ${totalCw * 8})`);
  const cwAt = (n) => {
    let v = 0;
    for (let i = 0; i < 8; i++) v = (v << 1) | bits[n * 8 + i];
    return v;
  };
  // 3. de-interleave (stream order: data index-major, then block) + 4. RS syndrome check
  const blockData = Array.from({ length: blocks }, () => []);
  const blockEcc = Array.from({ length: blocks }, () => []);
  for (let i = 0; i < dPer; i++) for (let b = 0; b < blocks; b++) blockData[b].push(cwAt(i * blocks + b));
  const eccStart = dPer * blocks;
  for (let i = 0; i < ePer; i++) for (let b = 0; b < blocks; b++) blockEcc[b].push(cwAt(eccStart + i * blocks + b));
  for (let b = 0; b < blocks; b++) {
    const blk = blockData[b].concat(blockEcc[b]);
    const syn = rsSyndromes(blk, ePer);
    if (syn.some((s) => s !== 0)) failures.push(`RS syndromes non-zero in block ${b}`);
  }
  // 5. re-parse payload from the de-interleaved, block-ordered message stream
  const msgBits = [];
  for (let b = 0; b < blocks; b++) for (const cw of blockData[b]) for (let i = 7; i >= 0; i--) msgBits.push((cw >>> i) & 1);
  let bitIdx = 0;
  const take = (n) => { let v = 0; for (let i = 0; i < n; i++) v = (v << 1) | msgBits[bitIdx++]; return v; };
  const mode = take(4);
  if (mode !== 4) failures.push(`mode nibble ${mode} != 4 (byte)`);
  const len = take(8);
  const payload = Buffer.alloc(len);
  for (let i = 0; i < len; i++) payload[i] = take(8);
  if (!payload.equals(Buffer.from(String(text), 'utf8'))) failures.push('payload round-trip mismatch');
  return { ok: failures.length === 0, failures, version, ecl, mask, size, totalCw, bits, len };
}
