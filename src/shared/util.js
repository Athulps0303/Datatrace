// Small pure helpers shared by the service worker, popup and dashboard.

const MULTI_PART = new Set([
  'co.uk','org.uk','ac.uk','gov.uk','com.au','net.au','org.au','edu.au','co.in','ac.in','gov.in','nic.in',
  'org.in','net.in','edu.in','res.in','co.jp','ne.jp','or.jp','ac.jp','com.br','com.cn','com.hk','com.sg',
  'com.my','com.tr','com.mx','com.ar','co.nz','co.za','co.kr','or.kr','com.tw','com.pk','com.bd','com.ng',
  'com.eg','com.sa','com.ua','co.id','com.vn','com.ph','co.th','com.pe','com.co'
]);

export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}

/** Registrable domain, e.g. "www.flipkart.com" -> "flipkart.com", "a.b.co.uk" -> "b.co.uk". */
export function etld1(host) {
  if (!host) return '';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return host;
  const p = host.split('.');
  if (p.length <= 2) return host;
  const last2 = p.slice(-2).join('.');
  return MULTI_PART.has(last2) ? p.slice(-3).join('.') : last2;
}

export const now = () => Date.now();
export const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function ago(ts, ref = Date.now()) {
  if (!ts) return 'never';
  const s = Math.max(0, Math.round((ref - ts) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60); if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60); if (h < 24) return h + ' h ago';
  const d = Math.round(h / 24); if (d < 30) return d + ' d ago';
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function luhn(digits) {
  let sum = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n; alt = !alt;
  }
  return sum % 10 === 0;
}

export async function shaHex(alg, str) {
  const buf = await crypto.subtle.digest(alg, new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Compact MD5 (hex). Used only to recognise hashed identifiers in outgoing requests. */
export function md5(input) {
  const bytes = new TextEncoder().encode(input);
  const S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,
             4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  const K = new Int32Array(64);
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
  const len = bytes.length;
  const n = (((len + 8) >>> 6) + 1) * 16;
  const buf = new Int32Array(n);
  for (let i = 0; i < len; i++) buf[i >> 2] |= bytes[i] << ((i % 4) * 8);
  buf[len >> 2] |= 0x80 << ((len % 4) * 8);
  buf[n - 2] = (len * 8) | 0;
  let a0 = 0x67452301 | 0, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476 | 0;
  for (let o = 0; o < n; o += 16) {
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
      else { F = C ^ (B | ~D); g = (7 * i) & 15; }
      F = (F + A + K[i] + buf[o + g]) | 0;
      A = D; D = C; C = B;
      B = (B + ((F << S[i]) | (F >>> (32 - S[i])))) | 0;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  const hex = w => { let s = ''; for (let i = 0; i < 4; i++) s += ((w >>> (i * 8)) & 255).toString(16).padStart(2, '0'); return s; };
  return hex(a0) + hex(b0) + hex(c0) + hex(d0);
}
