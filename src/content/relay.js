// Runs in the extension's isolated world at document_start.
// 1) Forwards events from hooks.js to the background worker.
// 2) Scans the page for consent banners, forms and stored data (structure only — never field values,
//    except identifiers you chose to let DataTrace learn, which stay in your browser).
(() => {
  'use strict';
  const EVT = '__datatrace_evt__';
  const isTop = window === window.top;

  const send = m => { try { const p = chrome.runtime.sendMessage(m); if (p && p.catch) p.catch(() => {}); } catch { /* extension reloaded */ } };

  document.addEventListener(EVT, e => {
    try { const m = JSON.parse(e.detail); if (m && m.t) send(m); } catch { /* ignore */ }
  }, true);

  // ---------- forms ----------
  function fieldType(el) {
    const t = (el.type || '').toLowerCase();
    const ac = (el.autocomplete || '').toLowerCase();
    const n = ((el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '')).toLowerCase();
    const all = ac + ' ' + n;
    if (t === 'password') return 'password';
    if (t === 'email' || ac.includes('email') || /e-?mail/.test(n)) return 'email';
    if (t === 'tel' || ac.includes('tel') || /phone|mobile/.test(n)) return 'phone';
    if (/cc-/.test(ac) || /card|cvv|cvc/.test(n)) return 'card';
    if (/bday|birth|dob/.test(all)) return 'dob';
    if (/(^| )name/.test(ac) || /(first|last|full)[-_ ]?name/.test(n)) return 'name';
    if (/address|postal|zip|pin ?code|city|street/.test(all)) return 'address';
    return null;
  }

  function scanForms() {
    const out = [];
    document.querySelectorAll('form').forEach(f => {
      const fields = {};
      f.querySelectorAll('input,select,textarea').forEach(el => { const ft = fieldType(el); if (ft) fields[ft] = (fields[ft] || 0) + 1; });
      if (!Object.keys(fields).length) return;
      let a = null;
      try { a = new URL(f.getAttribute('action') || location.href, location.href); } catch { /* ignore */ }
      out.push({ fields, actionHost: a ? a.hostname : '', insecure: !!a && a.protocol === 'http:', method: (f.method || 'get').toLowerCase() });
    });
    if (!out.length && document.querySelector('input[type=password]')) {
      out.push({ fields: { password: 1 }, actionHost: location.hostname, insecure: location.protocol === 'http:', method: 'js' });
    }
    if (out.length) send({ t: 'forms', forms: out.slice(0, 10), page: location.protocol === 'http:' });
  }

  document.addEventListener('submit', e => {
    try {
      const f = e.target; if (!(f instanceof HTMLFormElement)) return;
      const fields = {};
      f.querySelectorAll('input,select,textarea').forEach(el => { const ft = fieldType(el); if (ft) fields[ft] = 1; });
      let a = null; try { a = new URL(f.getAttribute('action') || location.href, location.href); } catch { /* ignore */ }
      send({ t: 'submit', actionHost: a ? a.hostname : '', insecure: !!a && a.protocol === 'http:', fields });
    } catch { /* ignore */ }
  }, true);

  // Learn identifiers you type (email, phone, name, address) so they can be recognised later in
  // outgoing requests. Passwords are never read. The service worker ignores this if you turn it off.
  document.addEventListener('change', e => {
    try {
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || el.type === 'password') return;
      const v = (el.value || '').trim();
      if (!v || v.length > 120) return;
      const ft = fieldType(el);
      if (ft === 'email' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) send({ t: 'learn', kind: 'email', value: v });
      else if (ft === 'phone' && v.replace(/\D/g, '').length >= 7) send({ t: 'learn', kind: 'phone', value: v });
      else if (ft === 'name' && v.length >= 4) send({ t: 'learn', kind: 'name', value: v });
      else if (ft === 'address' && v.length >= 4) send({ t: 'learn', kind: 'address', value: v });
    } catch { /* ignore */ }
  }, true);

  // ---------- consent banner ----------
  const CMP = {
    'OneTrust': '#onetrust-banner-sdk,#onetrust-consent-sdk', 'Cookiebot': '#CybotCookiebotDialog',
    'Usercentrics': '#usercentrics-root,#usercentrics-cmp-ui', 'TrustArc': '#truste-consent-track,#consent_blackbar',
    'Didomi': '#didomi-host,#didomi-popup', 'Quantcast': '.qc-cmp2-container', 'CookieYes': '.cky-consent-container',
    'Osano': '.osano-cm-window', 'Complianz': '.cmplz-cookiebanner', 'Klaro': '.klaro', 'Iubenda': '#iubenda-cs-banner',
    'Borlabs': '#BorlabsCookieBox', 'Sourcepoint': '[id^=sp_message_container]'
  };
  const visible = el => {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width > 80 && r.height > 30 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05;
  };
  function findBanner() {
    for (const [name, sel] of Object.entries(CMP)) { const el = document.querySelector(sel); if (el && visible(el)) return { el, cmp: name }; }
    const cands = [...document.querySelectorAll('[id*=cookie i],[class*=cookie i],[id*=consent i],[class*=consent i],[id*=gdpr i],[class*=gdpr i],[aria-label*=cookie i],[role=dialog],[role=alertdialog]')].slice(0, 80);
    for (const el of cands) {
      if (!visible(el)) continue;
      const pos = getComputedStyle(el).position;
      if (!['fixed', 'sticky', 'absolute'].includes(pos)) continue;
      const tx = (el.innerText || '').slice(0, 700).toLowerCase();
      if (/cookie|consent|privacy/.test(tx) && /accept|agree|allow|got it|reject|decline|ok\b/.test(tx)) return { el, cmp: null };
    }
    return null;
  }
  const ACCEPT = /^(accept|agree|allow|ok\b|okay|got it|i agree|yes|continue|accept all|allow all|accept cookies|i accept)/i;
  const REJECT = /(reject|decline|deny|refuse|only (necessary|essential)|(necessary|essential) only|disagree|no thanks|continue without|do not (sell|accept))/i;
  const SETTINGS = /(manage|settings|customi[sz]e|preferences|options|more info)/i;

  function scanConsent(final) {
    const b = findBanner();
    let policy = null, cookiePolicy = null;
    for (const a of [...document.querySelectorAll('a[href]')].slice(0, 400)) {
      const tx = (a.textContent || '').trim().toLowerCase();
      if (!policy && /privacy/.test(tx) && tx.length < 60 && /^https?:/i.test(a.href)) policy = a.href;
      if (!cookiePolicy && /cookie (policy|notice|settings)/.test(tx) && /^https?:/i.test(a.href)) cookiePolicy = a.href;
      if (policy && cookiePolicy) break;
    }
    if (!b && !final && !policy) return;
    let hasAccept = false, hasReject = false, hasSettings = false;
    if (b) {
      b.el.querySelectorAll('button,a,[role=button],input[type=button],input[type=submit]').forEach(x => {
        const tx = (x.innerText || x.value || x.getAttribute('aria-label') || '').trim();
        if (!tx || tx.length > 60) return;
        if (REJECT.test(tx)) hasReject = true; else if (ACCEPT.test(tx)) hasAccept = true; else if (SETTINGS.test(tx)) hasSettings = true;
      });
    }
    send({ t: 'consent', banner: !!b, cmp: b ? b.cmp : null, hasAccept, hasReject, hasSettings, policy: policy || cookiePolicy, final: !!final });
  }

  // ---------- stored data ----------
  async function scanStorage() {
    try {
      let lsBytes = 0; const trackKeys = [];
      const re = /^(_ga|_fb|ajs_|amplitude|mp_|optimizely|_hj|hj|intercom|segment|mixpanel|_pk_|__stripe_mid|_gcl|_clck|_uet)/i;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        lsBytes += k.length + (localStorage.getItem(k) || '').length;
        if (re.test(k) && trackKeys.length < 10) trackKeys.push(k);
      }
      let idb = 0;
      if (indexedDB && indexedDB.databases) idb = (await indexedDB.databases()).length;
      send({ t: 'storage', ls: localStorage.length, lsBytes, ss: sessionStorage.length, idb, trackKeys });
    } catch { /* storage blocked */ }
  }

  function run(final) {
    scanForms();
    if (isTop) { scanConsent(final); if (final) scanStorage(); }
  }
  const start = () => { setTimeout(() => run(false), 1800); setTimeout(() => run(true), 7000); };
  if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });
})();
