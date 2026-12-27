// DataTrace service worker (Manifest V3).
// Observes requests, runs the detection engine, keeps everything in chrome.storage.local.
// Nothing is ever sent anywhere: the extension makes no network requests of its own.

import { etld1, hostOf, now } from './shared/util.js';
import { lookupTracker, domainsFor } from './shared/trackers.js';
import { PII, API_META, DEFAULT_SETTINGS, EMPTY_PROFILE } from './shared/meta.js';
import { buildMatchers, scanRequest } from './shared/detect.js';
import { classifyCookie } from './shared/cookies.js';
import { buildDemo } from './shared/demo.js';

const KEY = { db: 'dt_db', settings: 'dt_settings', profile: 'dt_profile' };
const MAX = { events: 2500, trackers: 150, hosts: 120, cookies: 80, to: 40 };

let db, settings, profile, matchers;
const tabSite = new Map();   // tabId -> registrable domain of the page in that tab
const tabGeo = new Map();    // tabId -> recent coordinates the page received (memory only)
const lastNotify = new Map();
const seenMarks = new Map(); // siteKey -> Set of 'type|domain|third' already logged this visit (memory only)

const ready = (async () => {
  const st = await chrome.storage.local.get([KEY.db, KEY.settings, KEY.profile]);
  db = st[KEY.db] || { v: 1, sites: {}, events: [], blocked: 0, since: now() };
  settings = { ...DEFAULT_SETTINGS, ...(st[KEY.settings] || {}) };
  profile = { ...EMPTY_PROFILE, ...(st[KEY.profile] || {}) };
  matchers = await buildMatchers(profile);
  try {
    const ss = await chrome.storage.session.get('tabSite');
    for (const [k, v] of Object.entries(ss.tabSite || {})) tabSite.set(+k, v);
  } catch { /* session storage unavailable */ }
})();

// ---------- persistence ----------
let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    try { await chrome.storage.local.set({ [KEY.db]: db }); } catch (e) { console.warn('DataTrace save failed', e); }
  }, 1200);
}
const saveTabs = () => { try { chrome.storage.session.set({ tabSite: Object.fromEntries(tabSite) }); } catch { /* ignore */ } };

// ---------- model ----------
function newSite(key) {
  return {
    key, host: key, firstSeen: now(), lastSeen: now(), visits: 0, https: true,
    req: { total: 0, third: 0, blocked: 0 }, trackers: {}, hosts: {}, pii: {}, cookies: {}, fp: {}, storage: null,
    perms: {}, consent: null, headers: null, forms: null, cur: { t: now(), trackers: [], fp: [], pii: [], req: 0, third: 0 }
  };
}
const getSite = key => db.sites[key] || (db.sites[key] = newSite(key));
const isIgnored = key => settings.ignore.includes(key);

function logEvent(site, kind, sev, title, detail, extra = {}) {
  db.events.push({ t: now(), site, kind, sev, title, detail, ...extra });
  if (db.events.length > MAX.events) db.events.splice(0, db.events.length - MAX.events);
}

const badgeLast = new Map();
function badge(tabId, s) {
  if (tabId < 0) return;
  const n = s.cur.trackers.length;
  const redPii = s.cur.pii.some(k => k.endsWith('|1') && (PII[k.split('|')[0]]?.sev || 0) >= 2);
  const color = redPii ? '#D32F4A' : n >= 8 ? '#E5762D' : n > 0 ? '#2F6BFF' : '#12A06B';
  const text = n ? String(n) : '';
  const sig = text + color;
  if (badgeLast.get(tabId) === sig) return;
  badgeLast.set(tabId, sig);
  chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color }).catch(() => {});
}

function notifyCritical(siteKey, title, message) {
  if (!settings.notifyCritical) return;
  const last = lastNotify.get(siteKey) || 0;
  if (now() - last < 5 * 60 * 1000) return;
  lastNotify.set(siteKey, now());
  try {
    const p = chrome.notifications.create({ type: 'basic', iconUrl: 'icons/icon128.png', title, message });
    if (p && p.catch) p.catch(() => {});
  } catch { /* notifications unavailable */ }
}

// ---------- requests ----------
function extractBody(rb) {
  if (!rb) return null;
  if (rb.formData) return { form: rb.formData };
  if (rb.raw) {
    const dec = new TextDecoder('utf-8', { fatal: false });
    let text = '';
    for (const part of rb.raw) if (part.bytes) text += dec.decode(new Uint8Array(part.bytes).slice(0, 16384));
    return { text: text.slice(0, 16384) };
  }
  return null;
}

async function siteForTab(tabId) {
  if (tabSite.has(tabId)) return tabSite.get(tabId);
  try {
    const tab = await chrome.tabs.get(tabId);
    const key = etld1(hostOf(tab.url || ''));
    if (key && /^https?:/.test(tab.url || '')) { tabSite.set(tabId, key); return key; }
  } catch { /* tab closed */ }
  return null;
}

function recordHost(s, host, type) {
  const d = etld1(host);
  let h = s.hosts[d];
  if (!h) { if (Object.keys(s.hosts).length >= MAX.hosts) return; h = s.hosts[d] = { n: 0, types: {} }; }
  h.n++; h.types[type] = (h.types[type] || 0) + 1;
}

function recordTracker(s, host, tr) {
  let t = s.trackers[tr.domain];
  if (!t) {
    if (Object.keys(s.trackers).length >= MAX.trackers) return;
    t = s.trackers[tr.domain] = { company: tr.company, category: tr.category, n: 0, blocked: 0, first: now(), last: now() };
    const sev = tr.category === 'Session replay' || tr.category === 'Fingerprinting' ? 2 : 1;
    logEvent(s.key, 'tracker', sev, `${tr.company} tracker contacted`, `${host} · ${tr.category}`, { domain: tr.domain, company: tr.company });
  }
  t.n++; t.last = now();
  if (!s.cur.trackers.includes(tr.domain)) s.cur.trackers.push(tr.domain);
}

function recordPII(s, f, reqHost, third, tr) {
  const meta = PII[f.type]; if (!meta) return;
  const dom = etld1(reqHost);
  let p = s.pii[f.type];
  if (!p) p = s.pii[f.type] = { n: 0, first: now(), last: now(), via: {}, fields: {}, to: {}, sample: f.sample };
  p.n++; p.last = now(); p.sample = f.sample;
  p.via[f.how] = (p.via[f.how] || 0) + 1;
  if (f.field && Object.keys(p.fields).length < 20) p.fields[f.field] = (p.fields[f.field] || 0) + 1;
  let to = p.to[dom];
  if (!to) { if (Object.keys(p.to).length >= MAX.to) return; to = p.to[dom] = { n: 0, third, company: tr ? tr.company : null, host: reqHost, first: now() }; }
  to.n++; to.last = now();
  if (tr && s.trackers[tr.domain]) { const st = s.trackers[tr.domain].sent ||= {}; st[f.type] = (st[f.type] || 0) + 1; }

  const mark = `${f.type}|${dom}|${third ? 1 : 0}`;
  const cur = `${f.type}|${third ? 1 : 0}`;
  if (!s.cur.pii.includes(cur)) s.cur.pii.push(cur);
  let seen = seenMarks.get(s.key);
  if (!seen) seenMarks.set(s.key, seen = new Set());
  if (seen.has(mark)) return;
  seen.add(mark);
  const sev = Math.min(4, meta.sev + (third && meta.sev >= 2 ? 1 : 0));
  const who = to.company ? `${to.company} (${dom})` : dom;
  const how = f.how === 'permission' ? 'via browser permission' : f.how === 'body' ? 'in the request body' : 'in the URL';
  logEvent(s.key, 'pii', sev, `${meta.label} ${third ? 'shared with ' + who : 'sent to the site'}`, `${f.sample} · ${how}${f.field ? ' · field ' + f.field : ''}`, { type: f.type, domain: dom, third, company: to.company });
  if (third && meta.sev >= 4) notifyCritical(s.key, `${meta.label} sent to a third party`, `${s.key} sent your ${meta.label.toLowerCase()} to ${dom}.`);
}

async function onRequest(d) {
  if (d.tabId < 0) return;
  await ready;
  if (settings.paused) return;
  const reqHost = hostOf(d.url);
  const isMain = d.type === 'main_frame';
  let key;
  if (isMain) {
    key = etld1(reqHost);
    tabSite.set(d.tabId, key); saveTabs();
    tabGeo.delete(d.tabId);
    if (isIgnored(key)) return;
    const s = getSite(key);
    s.visits++; s.lastSeen = now(); s.host = reqHost; s.https = d.url.startsWith('https:');
    s.cur = { t: now(), trackers: [], fp: [], pii: [], req: 0, third: 0 };
    seenMarks.set(key, new Set());
    if (!s.https && s.visits === 1) logEvent(key, 'security', 3, 'Page loaded without encryption', d.url.slice(0, 80));
    badge(d.tabId, s);
    if (!/^(POST|PUT)$/i.test(d.method)) { save(); return; }
  } else {
    key = await siteForTab(d.tabId);
  }
  if (!key || isIgnored(key)) return;
  const s = getSite(key);
  s.lastSeen = now();
  const third = etld1(reqHost) !== key;
  if (!isMain) {
    s.req.total++; s.cur.req++;
    if (third) { s.req.third++; s.cur.third++; recordHost(s, reqHost, d.type); }
  }
  const tr = third ? lookupTracker(reqHost) : null;
  if (tr) recordTracker(s, reqHost, tr);

  const skipBody = ['image', 'stylesheet', 'font', 'media'].includes(d.type);
  const body = skipBody ? null : extractBody(d.requestBody);
  const findings = scanRequest({ url: d.url, body, method: d.method, third, matchers, geo: tabGeo.get(d.tabId) || [] });
  for (const f of findings) {
    // A password posted over plain HTTP is critical even to the site itself.
    if (f.type === 'password' && !third && !d.url.startsWith('https:')) logEvent(key, 'security', 4, 'Password sent over HTTP', reqHost);
    // Passwords/cards to the site's own server are normal; only record them when they leave the site.
    if ((f.type === 'password' || f.type === 'card') && !third) continue;
    recordPII(s, f, reqHost, third, tr);
  }
  badge(d.tabId, s);
  save();
}

chrome.webRequest.onBeforeRequest.addListener(d => { onRequest(d).catch(e => console.warn('DataTrace', e)); },
  { urls: ['http://*/*', 'https://*/*'] }, ['requestBody']);

function recordCookie(s, key, reqHost, raw) {
  for (const line of String(raw).split('\n')) {
    const parts = line.split(';').map(x => x.trim());
    const nv = parts.shift(); if (!nv) continue;
    const i = nv.indexOf('='); const name = i > 0 ? nv.slice(0, i) : nv; if (!name) continue;
    const A = {};
    for (const a of parts) { const j = a.indexOf('='); A[(j > 0 ? a.slice(0, j) : a).toLowerCase()] = j > 0 ? a.slice(j + 1) : true; }
    const domain = String(A.domain && A.domain !== true ? A.domain : reqHost).replace(/^\./, '').toLowerCase();
    const id = domain + '|' + name;
    if (!s.cookies[id] && Object.keys(s.cookies).length >= MAX.cookies) continue;
    const cl = classifyCookie({ name, domain });
    let days = null, session = true;
    if (A['max-age'] && !isNaN(+A['max-age'])) { session = false; days = Math.round(+A['max-age'] / 86400); }
    else if (A.expires) { const t = Date.parse(A.expires); if (!isNaN(t)) { session = false; days = Math.round((t - now()) / 86400000); } }
    const c = s.cookies[id] || (s.cookies[id] = { name, domain, first: now(), n: 0 });
    Object.assign(c, {
      third: etld1(domain) !== key, tracking: cl.tracking, cat: cl.cat, company: cl.company,
      secure: !!A.secure, httpOnly: !!A.httponly, sameSite: A.samesite ? String(A.samesite).toLowerCase() : null,
      session, days, src: 'http', last: now()
    });
    c.n++;
  }
}

chrome.webRequest.onHeadersReceived.addListener(d => {
  (async () => {
    if (d.tabId < 0) return;
    await ready;
    if (settings.paused) return;
    const key = d.type === 'main_frame' ? etld1(hostOf(d.url)) : tabSite.get(d.tabId);
    if (!key || isIgnored(key)) return;
    const s = getSite(key);
    const hs = d.responseHeaders || [];
    if (d.type === 'main_frame') {
      const g = n => { const h = hs.find(x => x.name.toLowerCase() === n); return h ? h.value : null; };
      const csp = g('content-security-policy');
      s.headers = {
        https: d.url.startsWith('https:'), csp: !!csp, hsts: !!g('strict-transport-security'), xcto: !!g('x-content-type-options'),
        xfo: !!g('x-frame-options') || /frame-ancestors/i.test(csp || ''), referrer: g('referrer-policy'), permissions: !!g('permissions-policy'), t: now()
      };
    }
    const reqHost = hostOf(d.url);
    for (const h of hs) if (h.name.toLowerCase() === 'set-cookie' && h.value) recordCookie(s, key, reqHost, h.value);
    save();
  })().catch(() => {});
}, { urls: ['http://*/*', 'https://*/*'] }, ['responseHeaders', 'extraHeaders']);

chrome.webRequest.onErrorOccurred.addListener(d => {
  if (d.error !== 'net::ERR_BLOCKED_BY_CLIENT' || d.tabId < 0) return;
  (async () => {
    await ready;
    const key = tabSite.get(d.tabId); if (!key) return;
    const s = getSite(key);
    s.req.blocked++; db.blocked = (db.blocked || 0) + 1;
    const tr = lookupTracker(hostOf(d.url));
    if (tr) {
      const t = s.trackers[tr.domain] || (s.trackers[tr.domain] = { company: tr.company, category: tr.category, n: 0, blocked: 0, first: now(), last: now() });
      if (!t.blocked) logEvent(key, 'blocked', 1, `Blocked ${tr.company}`, `${tr.domain} · ${tr.category}`, { domain: tr.domain, company: tr.company });
      t.blocked++;
    }
    save();
  })().catch(() => {});
}, { urls: ['http://*/*', 'https://*/*'] });

// ---------- messages from content scripts ----------
function handlePage(msg, sender) {
  const tabId = sender.tab && sender.tab.id;
  if (tabId == null || tabId < 0 || settings.paused) return;
  const key = tabSite.get(tabId) || etld1(hostOf(sender.tab.url || ''));
  if (!key || isIgnored(key)) return;
  const s = getSite(key);
  s.lastSeen = now();

  switch (msg.t) {
    case 'fp': {
      for (const it of msg.items || []) {
        let api = it.api;
        const third = etld1(it.host) !== key;
        if (api === 'cookie_read') { if (!third) continue; api = 'cookie_read3'; }
        if (api === 'keystroke' && !third) continue;
        const meta = API_META[api]; if (!meta) continue;
        const r = s.fp[api] || (s.fp[api] = { n: 0, first: now(), last: now(), by: {}, third: false });
        r.n += it.n; r.last = now(); r.third = r.third || third;
        const h = etld1(it.host) || it.host;
        if (Object.keys(r.by).length < 12) r.by[h] = (r.by[h] || 0) + it.n;
        if (it.meta && !r.meta) r.meta = it.meta;
        if (api === 'cookie_js' && it.meta) {
          const id = key + '|' + it.meta;
          if (!s.cookies[id] && Object.keys(s.cookies).length < MAX.cookies) {
            const cl = classifyCookie({ name: it.meta, domain: key });
            s.cookies[id] = { name: it.meta, domain: key, third: false, tracking: cl.tracking, cat: cl.cat, company: cl.company, src: 'js', n: 1, first: now(), last: now(), session: null };
          }
        }
        if (!s.cur.fp.includes(api)) {
          s.cur.fp.push(api);
          if (meta.sev >= 2 && meta.group !== 'Storage') {
            const tr = lookupTracker(it.host);
            logEvent(key, meta.group === 'Sensors' ? 'sensor' : 'fingerprint', meta.sev, meta.label, `by ${it.host}${tr ? ' (' + tr.company + ')' : ''}${it.meta ? ' · ' + it.meta : ''}`, { api, domain: etld1(it.host) });
          }
        }
      }
      break;
    }
    case 'perm': {
      const p = s.perms[msg.perm] || (s.perms[msg.perm] = { n: 0 });
      p.n++; p.result = msg.result; p.last = now();
      logEvent(key, 'permission', 2, `${msg.perm === 'geolocation' ? 'Location' : msg.perm} permission ${msg.result}`, key);
      break;
    }
    case 'geo': {
      const list = tabGeo.get(tabId) || [];
      list.push({ lat: +msg.lat, lng: +msg.lng });
      tabGeo.set(tabId, list.slice(-5));
      break;
    }
    case 'gpc': { s.consent = { ...(s.consent || {}), gpcChecked: true }; break; }
    case 'cmp': { s.consent = { ...(s.consent || {}), cmps: msg.cmps }; break; }
    case 'consent': {
      const old = s.consent || {};
      const banner = !!(old.banner || msg.banner);
      const hasAccept = msg.banner ? msg.hasAccept : old.hasAccept;
      const hasReject = msg.banner ? msg.hasReject : old.hasReject;
      s.consent = {
        ...old, banner, cmp: msg.cmp || old.cmp || null, hasAccept, hasReject, hasSettings: msg.banner ? msg.hasSettings : old.hasSettings,
        darkPattern: banner && !!hasAccept && !hasReject, policy: msg.policy || old.policy || null, t: now()
      };
      if (s.consent.darkPattern && !old.darkPattern) logEvent(key, 'consent', 2, 'Cookie banner has no one-click reject', key);
      break;
    }
    case 'forms': {
      const f = { count: msg.forms.length, fields: {}, insecure: false, thirdParty: [], pageHttp: !!msg.page };
      for (const fm of msg.forms) {
        for (const [k, v] of Object.entries(fm.fields)) f.fields[k] = (f.fields[k] || 0) + v;
        if (fm.insecure) f.insecure = true;
        if (fm.actionHost && etld1(fm.actionHost) !== key && !f.thirdParty.includes(etld1(fm.actionHost))) f.thirdParty.push(etld1(fm.actionHost));
      }
      s.forms = f;
      if (f.fields.password && (f.insecure || f.pageHttp) && !s._pwWarned) {
        s._pwWarned = true;
        logEvent(key, 'security', 4, 'Password form on an unencrypted page', key);
        notifyCritical(key, 'Password form on an unencrypted page', `${key} would send your password without encryption.`);
      }
      break;
    }
    case 'submit': {
      const third = msg.actionHost && etld1(msg.actionHost) !== key;
      if (third && Object.keys(msg.fields || {}).length) logEvent(key, 'form', 3, 'Form submitted to another company', `${msg.actionHost} · ${Object.keys(msg.fields).join(', ')}`, { domain: etld1(msg.actionHost) });
      break;
    }
    case 'storage': {
      s.storage = { ls: msg.ls, lsBytes: msg.lsBytes, ss: msg.ss, idb: msg.idb, trackKeys: msg.trackKeys || [], t: now() };
      break;
    }
    case 'learn': {
      if (!settings.autoLearn) break;
      learn(msg.kind, msg.value);
      break;
    }
  }
  badge(tabId, s); save();
}

async function learn(kind, value) {
  const v = String(value).trim();
  const add = (list, val, cap = 5) => { if (!list.some(x => x.toLowerCase() === val.toLowerCase())) { list.unshift(val); list.length = Math.min(list.length, cap); return true; } return false; };
  let changed = false;
  if (kind === 'email') changed = add(profile.emails, v);
  else if (kind === 'phone') changed = add(profile.phones, v);
  else if (kind === 'name') changed = add(profile.names, v);
  else if (kind === 'address') changed = /^\d{5,6}$/.test(v) ? add(profile.postals, v) : add(profile.addresses, v);
  if (!changed) return;
  matchers = await buildMatchers(profile);
  chrome.storage.local.set({ [KEY.profile]: profile });
}

// ---------- blocking and Global Privacy Control ----------
const BLOCK_TYPES = ['script', 'xmlhttprequest', 'image', 'sub_frame', 'ping', 'other', 'stylesheet', 'font', 'media', 'websocket'];
async function rebuildRules() {
  await ready;
  const rules = [];
  if (settings.blockTrackers && !settings.paused) {
    const domains = domainsFor(settings.blockCategories);
    const condition = { requestDomains: domains, domainType: 'thirdParty', resourceTypes: BLOCK_TYPES };
    if (settings.allowlist.length) condition.excludedInitiatorDomains = settings.allowlist;
    rules.push({ id: 1, priority: 1, action: { type: 'block' }, condition });
  }
  if (settings.sendGPC && !settings.paused) {
    rules.push({
      id: 2, priority: 1,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Sec-GPC', operation: 'set', value: '1' }, { header: 'DNT', operation: 'set', value: '1' }] },
      condition: { resourceTypes: ['main_frame', 'sub_frame', ...BLOCK_TYPES] }
    });
  }
  try { await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [1, 2], addRules: rules }); }
  catch (e) { console.warn('DataTrace rules failed', e); }
}

chrome.storage.onChanged.addListener(async (ch, area) => {
  if (area !== 'local') return;
  if (ch[KEY.settings]) { await ready; settings = { ...DEFAULT_SETTINGS, ...(ch[KEY.settings].newValue || {}) }; rebuildRules(); }
  if (ch[KEY.profile]) { await ready; profile = { ...EMPTY_PROFILE, ...(ch[KEY.profile].newValue || {}) }; matchers = await buildMatchers(profile); }
});

// ---------- messages from the popup and dashboard ----------
const isUi = sender => sender.id === chrome.runtime.id && (sender.url || '').startsWith(chrome.runtime.getURL(''));

async function clearSiteData(key) {
  const s = db.sites[key];
  const hosts = new Set([key, 'www.' + key]); if (s && s.host) hosts.add(s.host);
  let removed = 0;
  for (const c of await chrome.cookies.getAll({ domain: key })) {
    const url = (c.secure ? 'https://' : 'http://') + c.domain.replace(/^\./, '') + c.path;
    await chrome.cookies.remove({ url, name: c.name, storeId: c.storeId }).catch(() => {}); removed++;
  }
  const origins = [...hosts].flatMap(h => ['https://' + h, 'http://' + h]);
  await chrome.browsingData.remove({ origins }, { localStorage: true, indexedDB: true, cacheStorage: true, serviceWorkers: true }).catch(() => {});
  return removed;
}

async function handleUi(msg) {
  await ready;
  switch (msg.t) {
    case 'ui:deleteSite': delete db.sites[msg.key]; db.events = db.events.filter(e => e.site !== msg.key); break;
    case 'ui:clearAll': db = { v: 1, sites: {}, events: [], blocked: 0, since: now() }; tabGeo.clear(); badgeLast.clear(); break;
    case 'ui:clearSiteData': return { removed: await clearSiteData(msg.key) };
    case 'ui:seedDemo': db = buildDemo(); break;
    case 'ui:purge': purge(); break;
    case 'ui:forgetProfile': profile = { ...EMPTY_PROFILE }; matchers = await buildMatchers(profile); await chrome.storage.local.set({ [KEY.profile]: profile }); break;
    case 'ui:rebuild': await rebuildRules(); break;
  }
  await chrome.storage.local.set({ [KEY.db]: db });
  return { ok: true };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    await ready;
    if (msg && typeof msg.t === 'string' && msg.t.startsWith('ui:')) {
      if (!isUi(sender)) return sendResponse({ error: 'forbidden' });
      return sendResponse(await handleUi(msg));
    }
    handlePage(msg, sender);
    sendResponse({ ok: true });
  })().catch(e => { console.warn('DataTrace', e); try { sendResponse({ error: String(e) }); } catch { /* ignore */ } });
  return true;
});

// ---------- housekeeping ----------
function purge() {
  const cutoff = now() - settings.retentionDays * 86400000;
  for (const [k, s] of Object.entries(db.sites)) if (s.lastSeen < cutoff) delete db.sites[k];
  db.events = db.events.filter(e => e.t >= cutoff && db.sites[e.site]);
}

chrome.tabs.onRemoved.addListener(id => { tabSite.delete(id); tabGeo.delete(id); badgeLast.delete(id); saveTabs(); });

chrome.runtime.onInstalled.addListener(async details => {
  await ready;
  chrome.alarms.create('purge', { periodInMinutes: 60 * 12 });
  await chrome.storage.local.set({ [KEY.settings]: settings });
  await rebuildRules();
  if (details.reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('src/dashboard/dashboard.html#welcome') });
});
chrome.runtime.onStartup.addListener(() => rebuildRules());
chrome.alarms.onAlarm.addListener(async a => { if (a.name === 'purge') { await ready; purge(); save(); } });
chrome.runtime.onSuspend.addListener(() => { chrome.storage.local.set({ [KEY.db]: db }); });
