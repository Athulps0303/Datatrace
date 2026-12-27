// Builds realistic sample data so the dashboard can be shown without browsing first.
// Triggered from Settings > "Load demo data". All values are invented.

import { lookupTracker } from './trackers.js';
import { PII, API_META } from './meta.js';

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

export function buildDemo() {
  const R = rng(7);
  const now = Date.now(), H = 3600000, D = 24 * H;
  const db = { v: 1, sites: {}, events: [], blocked: 41, since: now - 12 * D };
  const ev = (site, t, kind, sev, title, detail, extra = {}) => db.events.push({ t, site, kind, sev, title, detail, ...extra });

  function site(key, o) {
    const last = now - (o.ago ?? R() * 3 * D);
    const s = {
      key, host: 'www.' + key, firstSeen: last - (o.age ?? 6) * D, lastSeen: last, visits: o.visits ?? 1 + Math.floor(R() * 14), https: o.https !== false,
      req: { total: o.req ?? 80 + Math.floor(R() * 300), third: 0, blocked: o.blocked ?? 0 }, trackers: {}, hosts: {}, pii: {}, cookies: {}, fp: {}, storage: o.storage || null,
      perms: o.perms || {}, consent: o.consent ?? null, headers: o.headers ?? { https: o.https !== false, csp: false, hsts: true, xcto: true, xfo: false, referrer: null, permissions: false },
      forms: o.forms ?? null, cur: { t: last, trackers: [], fp: [], pii: [], req: 0, third: 0 }
    };
    const tev = (offset) => last - offset * H * (0.2 + R());
    for (const dom of o.trackers || []) {
      const tr = lookupTracker(dom); if (!tr) continue;
      const n = 2 + Math.floor(R() * 30);
      s.trackers[tr.domain] = { company: tr.company, category: tr.category, n, blocked: o.blocked ? Math.floor(R() * 4) : 0, first: s.firstSeen, last };
      s.hosts[tr.domain] = { n, types: { script: 1, image: n - 1 } };
      s.req.third += n;
      ev(key, tev(30), 'tracker', tr.category === 'Session replay' ? 2 : 1, `${tr.company} tracker contacted`, `${tr.domain} · ${tr.category}`, { domain: tr.domain, company: tr.company });
    }
    for (const [type, spec] of Object.entries(o.pii || {})) {
      const to = {};
      for (const [dom, third] of spec.to) {
        const tr = lookupTracker(dom);
        to[dom.split('.').slice(-2).join('.')] = { n: 1 + Math.floor(R() * 5), third, company: tr ? tr.company : null, host: dom, first: s.firstSeen, last };
        const sev = Math.min(4, PII[type].sev + (third && PII[type].sev >= 2 ? 1 : 0));
        ev(key, tev(40), 'pii', sev, `${PII[type].label} ${third ? 'shared with ' + (tr ? tr.company : dom) : 'sent to the site'}`, `${spec.sample} · ${spec.via === 'permission' ? 'via browser permission' : 'in the URL'}`, { type, domain: dom, third, company: tr ? tr.company : null });
      }
      s.pii[type] = { n: 3 + Math.floor(R() * 12), first: s.firstSeen, last, via: { [spec.via || 'url']: 3 }, fields: spec.fields || {}, to, sample: spec.sample };
    }
    for (const [api, by] of Object.entries(o.fp || {})) {
      const m = API_META[api];
      s.fp[api] = { n: 4 + Math.floor(R() * 40), first: s.firstSeen, last, by, third: Object.keys(by).some(h => h !== key), meta: m.group === 'Sensors' && api === 'camera_mic' ? 'camera' : undefined };
      if (m.sev >= 2 && m.group !== 'Storage') ev(key, tev(50), m.group === 'Sensors' ? 'sensor' : 'fingerprint', m.sev, m.label, `by ${Object.keys(by)[0]}`, { api });
    }
    for (const c of o.cookies || []) s.cookies[c.domain + '|' + c.name] = { n: 1, first: s.firstSeen, last, secure: true, httpOnly: false, sameSite: 'lax', session: false, days: 390, src: 'http', ...c };
    if (s.consent && s.consent.darkPattern) ev(key, tev(20), 'consent', 2, 'Cookie banner has no one-click reject', key);
    if (o.blocked) ev(key, tev(10), 'blocked', 1, 'Blocked ' + (Object.values(s.trackers)[0]?.company || 'tracker'), 'by DataTrace');
    if (s.https === false) ev(key, tev(5), 'security', 4, 'Password form on an unencrypted page', key);
    db.sites[key] = s;
  }

  const ck = (name, domain, third, cat, company, days = 390) => ({ name, domain, third, tracking: cat !== 'Unclassified', cat, company, days });
  const good = { https: true, csp: true, hsts: true, xcto: true, xfo: true, referrer: 'strict-origin', permissions: true };

  site('flipkart.com', {
    ago: 22 * H, visits: 12, trackers: ['googletagmanager.com', 'google-analytics.com', 'doubleclick.net', 'facebook.net', 'criteo.com', 'clevertap.com', 'adnxs.com', 'hotjar.com'],
    pii: { address: { to: [['www.flipkart.com', false]], sample: 'Hyd•••', fields: { city: 2, pincode: 2, addressLine1: 1 } }, location: { to: [['1.rome.api.flipkart.com', false]], sample: '~17.39, 78.34', via: 'permission', fields: { 'lat/lng': 3 } }, email: { to: [['www.flipkart.com', false]], sample: 'e•••@mail.com', fields: { email: 1 } } },
    fp: { navprobe: { 'flipkart.com': 2 }, webgl: { 'flipkart.com': 1 }, ls: { 'flipkart.com': 40 }, cookie_js: { 'flipkart.com': 6 } },
    perms: { geolocation: { result: 'granted', n: 2, last: now - 22 * H } },
    consent: { banner: false, cmps: [], darkPattern: false, policy: 'https://www.flipkart.com/pages/privacypolicy', t: now },
    cookies: [ck('_ga', 'flipkart.com', false, 'Analytics', 'Google'), ck('_fbp', 'flipkart.com', false, 'Advertising', 'Meta', 90), ck('IDE', 'doubleclick.net', true, 'Advertising', 'Google'), ck('SN', 'flipkart.com', false, 'Unclassified', null, 0)],
    headers: { https: true, csp: false, hsts: true, xcto: true, xfo: false, referrer: null, permissions: false },
    storage: { ls: 38, lsBytes: 52000, ss: 6, idb: 2, trackKeys: ['_ga', 'clevertap_id'] }
  });
  site('booking.com', {
    ago: 3 * 60000, visits: 5, blocked: 6, trackers: ['google-analytics.com', 'googletagmanager.com', 'doubleclick.net', 'bat.bing.com', 'alb.reddit.com', 'criteo.com', 'adnxs.com', 'pubmatic.com', 'scorecardresearch.com'],
    pii: { email_hashed: { to: [['alb.reddit.com', true], ['bat.bing.com', true]], sample: '9f86d081…', fields: { hem: 2 } }, identifier: { to: [['doubleclick.net', true]], sample: 'GA1.2.•••', fields: { cid: 3 } } },
    fp: { canvas: { 'criteo.net': 2 }, fonts: { 'booking.com': 1 }, navprobe: { 'doubleclick.net': 1 }, cookie_read3: { 'googletagmanager.com': 30 }, ls: { 'booking.com': 20 } },
    consent: { banner: true, cmp: 'OneTrust', cmps: ['OneTrust', 'IAB TCF'], hasAccept: true, hasReject: true, hasSettings: true, darkPattern: false, policy: 'https://www.booking.com/content/privacy.html', t: now },
    cookies: [ck('_gcl_au', 'booking.com', false, 'Advertising', 'Google', 90), ck('MUID', 'bing.com', true, 'Advertising', 'Microsoft'), ck('_rdt_uuid', 'reddit.com', true, 'Advertising', 'Reddit', 90)],
    headers: { https: true, csp: true, hsts: true, xcto: true, xfo: true, referrer: 'origin', permissions: false }
  });
  site('makemytrip.com', {
    ago: 4 * 60000, visits: 3, trackers: ['hotjar.com', 'google-analytics.com', 'googletagmanager.com', 'facebook.net', 'appsflyer.com', 'moengage.com', 'doubleclick.net'],
    pii: { ip: { to: [['metrics.makemytrip.com', false]], sample: '103.21.•••.•••', fields: { ip_addr: 2 } } },
    fp: { keystroke: { 'hotjar.com': 14 }, canvas: { 'moengage.com': 1 }, webgl: { 'moengage.com': 1 }, cookie_read3: { 'googletagmanager.com': 22 } },
    consent: { banner: false, cmps: [], darkPattern: false, policy: 'https://www.makemytrip.com/privacy-policy', t: now },
    cookies: [ck('_hjSessionUser', 'makemytrip.com', false, 'Session replay', 'Hotjar'), ck('_ga', 'makemytrip.com', false, 'Analytics', 'Google')],
    headers: { https: true, csp: false, hsts: false, xcto: true, xfo: false }
  });
  site('google.com', {
    ago: 39 * 60000, visits: 14, trackers: [], pii: { email: { to: [['accounts.google.com', false]], sample: '2•••@iiitvadodara.ac.in', fields: { email: 2 } } },
    fp: { geolocation: { 'google.com': 1 }, webgl: { 'google.com': 1 } }, perms: { geolocation: { result: 'granted', n: 1, last: now - 39 * 60000 } },
    consent: { banner: false, cmps: [], darkPattern: false, t: now }, headers: good
  });
  site('amrita.edu', {
    ago: 60000, visits: 1, trackers: ['google-analytics.com', 'googletagmanager.com', 'clarity.ms', 'facebook.net'],
    fp: { navprobe: { 'amrita.edu': 1 } }, consent: { banner: true, cmp: null, hasAccept: true, hasReject: false, hasSettings: false, darkPattern: true, policy: 'https://www.amrita.edu/privacy', t: now },
    cookies: [ck('_clck', 'amrita.edu', false, 'Session replay', 'Microsoft', 365), ck('_ga', 'amrita.edu', false, 'Analytics', 'Google')], headers: { https: true, csp: false, hsts: false, xcto: false, xfo: false }
  });
  site('timesofindia.com', {
    ago: 2 * D, visits: 6, blocked: 14, trackers: ['googletagmanager.com', 'google-analytics.com', 'doubleclick.net', 'googlesyndication.com', 'taboola.com', 'outbrain.com', 'adnxs.com', 'rubiconproject.com', 'pubmatic.com', 'openx.net', 'criteo.com', 'scorecardresearch.com', 'comscore.com', 'quantserve.com', 'facebook.net', 'bluekai.com', 'demdex.net', 'agkn.com'],
    pii: { identifier: { to: [['demdex.net', true], ['agkn.com', true]], sample: '1234•••', fields: { uid: 5 } }, ip: { to: [['adnxs.com', true]], sample: '103.21.•••.•••', fields: { ip: 3 } } },
    fp: { canvas: { 'pubmatic.com': 3 }, audio: { 'rubiconproject.com': 1 }, fonts: { 'pubmatic.com': 1 }, navprobe: { 'doubleclick.net': 1 }, webrtc: { 'adnxs.com': 1 }, cookie_read3: { 'googletagmanager.com': 60 } },
    consent: { banner: true, cmp: 'Didomi', hasAccept: true, hasReject: false, hasSettings: true, darkPattern: true, policy: 'https://timesofindia.com/privacy', t: now },
    cookies: [ck('IDE', 'doubleclick.net', true, 'Advertising', 'Google'), ck('uuid2', 'adnxs.com', true, 'Advertising', 'Xandr'), ck('_fbp', 'timesofindia.com', false, 'Advertising', 'Meta', 90), ck('KRTBCOOKIE_', 'pubmatic.com', true, 'Advertising', 'PubMatic'), ck('TapAd_', 'tapad.com', true, 'Data broker', 'Tapad')],
    headers: { https: true, csp: false, hsts: false, xcto: false, xfo: false }
  });
  site('bargain-bazaar.example', {
    ago: 5 * H, visits: 2, https: false, trackers: ['google-analytics.com', 'facebook.net', 'hotjar.com', 'online-metrix.net'],
    pii: { card: { to: [['online-metrix.net', true]], sample: '•••• 4242', via: 'body', fields: { cardnumber: 1 } }, password: { to: [['hotjar.com', true]], sample: '••••••••', via: 'body', fields: { password: 1 } }, email: { to: [['hotjar.com', true]], sample: 'a•••@mail.com', fields: { email: 2 } } },
    fp: { canvas: { 'online-metrix.net': 2 }, keystroke: { 'hotjar.com': 22 }, fonts: { 'online-metrix.net': 1 }, webrtc: { 'online-metrix.net': 1 } },
    consent: { banner: false, cmps: [], darkPattern: false, t: now }, forms: { count: 1, fields: { email: 1, password: 1, card: 1 }, insecure: true, thirdParty: [], pageHttp: true },
    headers: { https: false, csp: false, hsts: false, xcto: false, xfo: false }
  });
  site('youtube.com', {
    ago: 26 * H, visits: 20, trackers: ['doubleclick.net', 'googlesyndication.com', 'google-analytics.com'], fp: { webgl: { 'youtube.com': 2 }, navprobe: { 'youtube.com': 1 } },
    consent: { banner: true, cmp: null, cmps: ['IAB TCF'], hasAccept: true, hasReject: true, hasSettings: true, darkPattern: false, t: now }, headers: { https: true, csp: true, hsts: true, xcto: true, xfo: false },
    cookies: [ck('IDE', 'doubleclick.net', true, 'Advertising', 'Google')]
  });
  site('amazon.in', { ago: 22 * H, visits: 9, trackers: ['amazon-adsystem.com'], fp: { ls: { 'amazon.in': 30 } }, consent: { banner: false, cmps: [], t: now }, headers: { https: true, csp: true, hsts: true, xcto: true, xfo: true } });
  site('whatsapp.com', { ago: 22 * H, visits: 4, trackers: ['facebook.net'], consent: { banner: false, cmps: [], t: now }, headers: good });
  site('github.com', { ago: 22 * H, visits: 18, trackers: [], consent: { banner: false, cmps: [], t: now }, headers: good });
  site('claude.ai', { ago: 22 * H, visits: 30, trackers: [], consent: { banner: false, cmps: [], t: now }, headers: good });

  db.events.sort((a, b) => a.t - b.t);
  return db;
}
