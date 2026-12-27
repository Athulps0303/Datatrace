// Finds personal data inside outgoing requests. Pure functions, no browser APIs,
// so it can be unit-tested in Node (see tests/run.mjs).
//
// Three signals are combined:
//  1. Your own saved identifiers (email, phone, name, address...) and their
//     MD5 / SHA-1 / SHA-256 hashes, matched against URLs and request bodies.
//  2. Parameter names that almost always carry personal data (lat, email, dob...).
//  3. Patterns: email addresses, card numbers (Luhn-checked), IP addresses.

import { md5, shaHex, luhn } from './util.js';

const MAX_HAY = 24000;

function safeDecode(s) {
  try { return decodeURIComponent(String(s).replace(/\+/g, ' ')); } catch { return String(s); }
}

/** Mask a value so the real data is never stored in the log. */
export function maskValue(type, v) {
  v = String(v);
  switch (type) {
    case 'email': { const [u, d] = v.split('@'); return (u ? u[0] : '') + '•••' + (d ? '@' + d : ''); }
    case 'email_hashed':
    case 'phone_hashed': return v.slice(0, 8) + '…';
    case 'password': return '••••••••';
    case 'card': return '•••• ' + v.replace(/\D/g, '').slice(-4);
    case 'phone': return '•••' + v.replace(/\D/g, '').slice(-3);
    case 'ip': return v.includes(':') ? v.split(':').slice(0, 2).join(':') + ':•••' : v.split('.').slice(0, 2).join('.') + '.•••.•••';
    case 'location': return v; // already rounded by the caller
    default: return v.length <= 3 ? '•••' : v.slice(0, 3) + '•••';
  }
}

const digitsOnly = s => String(s).replace(/\D/g, '');

/** Build lookup structures from the user's saved identifiers. Hashing is async, matching is sync. */
export async function buildMatchers(profile = {}) {
  const values = [], hashes = [];
  const add = (type, raw, min = 4, strict = false) => {
    raw = String(raw || '').trim();
    if (raw.length >= min) values.push({ type, needle: raw.toLowerCase(), raw, strict });
  };
  const addHashes = async (type, norm) => {
    if (!norm) return;
    hashes.push({ type, hash: md5(norm) });
    hashes.push({ type, hash: await shaHex('SHA-1', norm) });
    hashes.push({ type, hash: await shaHex('SHA-256', norm) });
  };
  for (const e of profile.emails || []) { add('email', e, 5); await addHashes('email_hashed', String(e).trim().toLowerCase()); }
  for (const p of profile.phones || []) {
    const d = digitsOnly(p);
    if (d.length >= 7) {
      add('phone', d, 7);
      if (d.length > 10) add('phone', d.slice(-10), 10);
      await addHashes('phone_hashed', d);
      if (d.length > 10) await addHashes('phone_hashed', d.slice(-10));
    }
  }
  for (const n of profile.names || []) add('name', n, 4, true);
  for (const a of profile.addresses || []) add('address', a, 5, true);
  for (const c of profile.cities || []) add('address', c, 4, true);
  for (const z of profile.postals || []) add('address', z, 5, true);
  for (const d of profile.dobs || []) add('dob', d, 6);
  return { values, hashes };
}

// ---------- parameter parsing ----------

function flatten(o, pre, out, depth = 0) {
  if (out.length > 300 || depth > 5) return;
  if (Array.isArray(o)) { o.slice(0, 50).forEach(v => flatten(v, pre, out, depth + 1)); return; }
  if (o && typeof o === 'object') {
    for (const k of Object.keys(o).slice(0, 100)) flatten(o[k], pre ? pre + '.' + k : k, out, depth + 1);
    return;
  }
  if (o !== null && o !== undefined) out.push([pre.split('.').pop(), String(o)]);
}

function collect(url, body) {
  const pairs = [];  // [key, value, src]
  let urlHay = safeDecode(url).slice(0, MAX_HAY).toLowerCase();
  let bodyHay = '';
  try {
    const u = new URL(url);
    u.searchParams.forEach((v, k) => pairs.push([k, v, 'url']));
    if (u.hash.includes('=')) new URLSearchParams(u.hash.slice(1)).forEach((v, k) => pairs.push([k, v, 'url']));
  } catch { /* not a URL */ }

  if (body && body.form) {
    const parts = [];
    for (const [k, vals] of Object.entries(body.form)) for (const v of vals) { pairs.push([k, String(v), 'body']); parts.push(String(v)); }
    bodyHay = parts.join(' ');
  } else if (body && body.text) {
    const t = body.text.slice(0, MAX_HAY);
    bodyHay = safeDecode(t);
    const trimmed = t.trim();
    if (trimmed[0] === '{' || trimmed[0] === '[') {
      try { const out = []; flatten(JSON.parse(trimmed), '', out); out.forEach(([k, v]) => pairs.push([k, v, 'body'])); } catch { /* not JSON */ }
    } else if (t.includes('=')) {
      try { new URLSearchParams(t).forEach((v, k) => pairs.push([k, v, 'body'])); } catch { /* ignore */ }
    }
  }
  return { pairs, urlHay, bodyHay: bodyHay.toLowerCase() };
}

// ---------- key-name rules ----------

const HEX = /^([a-f0-9]{32}|[a-f0-9]{40}|[a-f0-9]{64})$/i;
const KEY_RULES = [
  // [regex, type, value test, needs: 'any' | 'third' | 'submit']
  [/^(e[-_]?mail|email[-_]?address|user[-_]?email|customer[-_]?email)$/i, 'email', v => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'submit'],
  [/^(em|hem|ud\[em\]|hashed[-_]?email|email[-_]?(hash|sha256|md5|sha1)|sha256[-_]?email|e[-_]?mail[-_]?hash|hashed[-_]?em)$/i, 'email_hashed', v => HEX.test(v), 'any'],
  [/^(phone|mobile|tel|telephone|phone[-_]?number|msisdn|contact[-_]?number)$/i, 'phone', v => digitsOnly(v).length >= 7, 'submit'],
  [/^(first[-_]?name|last[-_]?name|full[-_]?name|fname|lname|given[-_]?name|family[-_]?name|customer[-_]?name)$/i, 'name', v => v.length > 1 && !/^\d+$/.test(v), 'submit'],
  [/^(address([-_]?line)?[-_]?\d?|street([-_]?address)?|addr|city|town|zip|zipcode|zip[-_]?code|postal([-_]?code)?|pincode|pin[-_]?code|post[-_]?code|shipping[-_]?address|billing[-_]?address)$/i, 'address', v => v.length > 1, 'submit'],
  [/^(dob|birth[-_]?date|birthday|date[-_]?of[-_]?birth|birthdate)$/i, 'dob', v => v.length >= 6, 'submit'],
  [/^(pass(word)?|passwd|pwd|user[-_]?pass(word)?|new[-_]?password)$/i, 'password', v => v.length > 0, 'submit'],
  [/^(ip|ip[-_]?addr(ess)?|ipaddr|client[-_]?ip|user[-_]?ip|remote[-_]?ip|ipv4|ipv6)$/i, 'ip', v => /^(\d{1,3}\.){3}\d{1,3}$/.test(v) || /^[0-9a-f:]{6,}$/i.test(v), 'any'],
  [/(^|[-_.])(idfa|gaid|aaid|adid|advertising[-_]?id|ad[-_]?id|android[-_]?id|device[-_]?id|deviceid|idfv|imei|udid)([-_.]|$)/i, 'device_id', v => v.length >= 8, 'any'],
  [/^(uid|user[-_]?id|userid|visitor[-_]?id|client[-_]?id|cid|anon(ymous)?[-_]?id|ajs[-_]?anonymous[-_]?id|_?fbp|_ga|distinct[-_]?id|tracking[-_]?id|cookie[-_]?id|ga[-_]?client|uuid)$/i, 'identifier', v => v.length >= 8, 'third']
];

const LAT = /^(lat|latitude|user[-_]?lat|geo[-_]?lat|device[-_]?lat)$/i;
const LNG = /^(lng|lon|long|longitude|user[-_]?(lng|lon)|geo[-_]?(lng|lon)|device[-_]?(lng|lon))$/i;
const LL = /^(ll|latlng|latlon|coords?|coordinates?|geo|geolocation|location|loc|position)$/i;
const PRECISE = /^-?\d{1,3}\.\d{3,}$/;
const CARD_KEY = /(card|cc|ccnum|pan|number|cardnumber)/i;

function fmtLoc(lat, lng) { return '~' + (+lat).toFixed(2) + ', ' + (+lng).toFixed(2); }

function contains(hay, needle, strict) {
  if (!needle) return false;
  if (!strict) return hay.includes(needle);
  const i = hay.indexOf(needle);
  if (i < 0) return false;
  // whole-word match so a short name doesn't match inside another word
  const re = new RegExp('(^|[^a-z0-9])' + needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)', 'i');
  return re.test(hay);
}

/**
 * Scan one request.
 * @param {object} r { url, body:{form|text}, method, third, matchers, geo:[{lat,lng}], insecure }
 * @returns {Array<{type, how, field, sample}>}  how = 'url' | 'body' | 'permission'
 */
export function scanRequest(r) {
  const { url, body = null, method = 'GET', third = false, matchers = { values: [], hashes: [] }, geo = [] } = r;
  const { pairs, urlHay, bodyHay } = collect(url, body);
  const out = [];
  const seen = new Set();
  const push = (type, how, field, sample) => {
    const k = type + '|' + (field || '');
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ type, how, field: field || null, sample });
  };
  const isSubmit = /^(POST|PUT|PATCH)$/i.test(method);
  const fieldFor = needle => { const p = pairs.find(([, v]) => v.toLowerCase().includes(needle)); return p ? p[0] : null; };

  // 1) the user's own identifiers
  for (const m of matchers.values) {
    const inUrl = contains(urlHay, m.needle, m.strict);
    const inBody = !inUrl && bodyHay && contains(bodyHay, m.needle, m.strict);
    if (inUrl || inBody) push(m.type, inUrl ? 'url' : 'body', fieldFor(m.needle), maskValue(m.type, m.raw));
  }
  // 2) hashed identifiers
  for (const h of matchers.hashes) {
    if (urlHay.includes(h.hash)) push(h.type, 'url', fieldFor(h.hash), maskValue(h.type, h.hash));
    else if (bodyHay && bodyHay.includes(h.hash)) push(h.type, 'body', fieldFor(h.hash), maskValue(h.type, h.hash));
  }
  // 3) precise coordinates the page received from the Geolocation API
  for (const g of geo) {
    const a = g.lat.toFixed(3), b = g.lng.toFixed(3);
    const ta = (Math.trunc(g.lat * 1000) / 1000).toString(), tb = (Math.trunc(g.lng * 1000) / 1000).toString();
    const test = hay => (hay.includes(a) || hay.includes(ta)) && (hay.includes(b) || hay.includes(tb));
    if (test(urlHay)) push('location', 'permission', 'lat/lng', fmtLoc(g.lat, g.lng));
    else if (bodyHay && test(bodyHay)) push('location', 'permission', 'lat/lng', fmtLoc(g.lat, g.lng));
  }
  // 4) parameter names
  let lat = null, lng = null;
  for (const [k, v] of pairs) {
    if (!v || v.length > 400) continue;
    if (LAT.test(k) && PRECISE.test(v) && Math.abs(+v) <= 90) { lat = v; continue; }
    if (LNG.test(k) && PRECISE.test(v) && Math.abs(+v) <= 180) { lng = v; continue; }
    if (LL.test(k)) {
      const m = v.match(/^(-?\d{1,3}\.\d{3,})[,; ]+(-?\d{1,3}\.\d{3,})$/);
      if (m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180) { push('location', 'url', k, fmtLoc(m[1], m[2])); continue; }
    }
    for (const [re, type, test, needs] of KEY_RULES) {
      if (!re.test(k)) continue;
      if (needs === 'third' && !third) break;
      if (needs === 'submit' && !third && !isSubmit) break;
      if (!test(v)) break;
      const src = pairs.find(p => p[0] === k && p[1] === v)?.[2] || 'url';
      push(type, src, k, maskValue(type, v));
      break;
    }
    // payment cards: long digit strings that pass Luhn under a card-like key, or formatted 4-4-4-4
    const d = digitsOnly(v);
    if (d.length >= 13 && d.length <= 19 && luhn(d) && (CARD_KEY.test(k) || /^\d{4}([ -]\d{4}){2,3}\d{0,4}$/.test(v.trim()))) {
      push('card', isSubmit ? 'body' : 'url', k, maskValue('card', v));
    }
  }
  if (lat !== null && lng !== null) push('location', 'url', 'lat/lng', fmtLoc(lat, lng));
  else if (lat !== null || lng !== null) push('location', 'url', lat !== null ? 'lat' : 'lng', '~' + (+(lat ?? lng)).toFixed(2));

  // 5) email addresses nobody told us about, but only when sent to another company
  if (third && !out.some(f => f.type === 'email')) {
    const m = (urlHay + ' ' + bodyHay).match(/[a-z0-9._%+-]{2,}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/i);
    if (m) push('email', urlHay.includes(m[0]) ? 'url' : 'body', fieldFor(m[0]), maskValue('email', m[0]));
  }
  return out;
}
