import { PII, API_META } from './meta.js';
import { HIDDEN_APIS, visibleTrackers } from './tiers.js';

export function gradeFor(score) {
  return score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';
}

const SEC_HEADERS = [['csp', 'Content-Security-Policy'], ['hsts', 'Strict-Transport-Security'], ['xcto', 'X-Content-Type-Options'], ['xfo', 'Clickjacking protection']];

/** Does this site send this PII type to another company? Returns the list of third-party recipients. */
export function thirdPartyRecipients(site, type) {
  const rec = site.pii?.[type];
  if (!rec) return [];
  return Object.entries(rec.to || {}).filter(([, v]) => v.third).map(([dom, v]) => ({ domain: dom, company: v.company, n: v.n }));
}

/** Score from 0 to 100 plus the list of reasons, so the number is never a black box. */
export function computeScore(site) {
  const factors = [];
  let score = 100;
  const add = (label, delta, detail) => { if (delta) { score += delta; factors.push({ label, delta, detail }); } };

  const trackers = visibleTrackers(site);
  const nT = trackers.length;
  if (nT) add(`${nT} tracker${nT > 1 ? 's' : ''} contacted`, -Math.min(30, Math.round(nT * 2.5)), 'Third-party companies that load ads, analytics or profiling code.');
  if (trackers.some(([, t]) => t.category === 'Session replay')) add('Session recording', -10, 'Records your clicks, scrolling and possibly what you type.');

  const fpApis = Object.keys(site.fp || {}).filter(a => API_META[a]?.group === 'Fingerprinting' && !HIDDEN_APIS.has(a));
  if (fpApis.length) add(`Device fingerprinting (${fpApis.length} technique${fpApis.length > 1 ? 's' : ''})`, -Math.min(24, fpApis.length * 8), 'Identifies your device without cookies.');
  if (site.fp?.keystroke) add('Third-party keystroke listener', -6, 'Another company can see what you type.');

  let shared = 0; const critical = [];
  for (const [type, rec] of Object.entries(site.pii || {})) {
    const sev = PII[type]?.sev || 1;
    const third = Object.values(rec.to || {}).some(v => v.third);
    if (third && sev >= 4) critical.push(type);
    else if (third && sev >= 2) shared += sev * 3;
  }
  if (critical.length) add('Sensitive data sent to third parties', -35, critical.map(t => PII[t].label).join(', ') + ' left for another company.');
  if (shared) add('Personal data shared with third parties', -Math.min(30, shared), 'Identifiers or location sent to other companies.');

  const trackingCookies = Object.values(site.cookies || {}).filter(c => c.tracking).length;
  if (trackingCookies) add(`${trackingCookies} tracking cookie${trackingCookies > 1 ? 's' : ''}`, -Math.min(10, trackingCookies), 'Cookies used to recognise you across visits or sites.');

  if (nT && !site.consent?.banner) add('No consent request seen', -6, 'Trackers ran and no cookie banner or consent tool was detected.');
  if (site.consent?.darkPattern) add('Hard-to-refuse consent banner', -3, 'Accepting takes one click, but there is no one-click reject.');
  if (site.https === false) add('Not encrypted (HTTP)', -15, 'Anyone on your network can read what you send.');
  if (site.headers?.https) {
    const missing = SEC_HEADERS.filter(([k]) => !site.headers[k]).length;
    if (missing) add(`${missing} security header${missing > 1 ? 's' : ''} missing`, -Math.min(8, missing * 2), 'Weaker protection against injected scripts and clickjacking.');
  }
  const blocked = site.req?.blocked || 0;
  if (blocked) add(`${blocked} request${blocked > 1 ? 's' : ''} blocked`, Math.min(15, blocked), 'DataTrace stopped these before they left your browser.');

  score = Math.max(0, Math.min(100, Math.round(score)));
  return { score, grade: gradeFor(score), factors };
}

/** Plain-language alerts for a site, worst first. */
export function deriveAlerts(site) {
  const out = [];
  const A = (sev, kind, title, detail) => out.push({ sev, kind, title, detail });

  for (const [type, rec] of Object.entries(site.pii || {})) {
    const meta = PII[type];
    const third = thirdPartyRecipients(site, type);
    if (third.length && meta.sev >= 4) {
      A(4, 'pii', `${meta.label} sent to ${third[0].domain}`, 'A third party received this. Check you are on the real site before entering it.');
    } else if (third.length && meta.sev >= 2) {
      const who = third.slice(0, 2).map(t => t.company || t.domain).join(' and ');
      A(3, 'pii', `${meta.label} shared with ${who}`, rec.via?.permission ? 'Your location came from the browser permission you granted.' : 'Sent in a request to a company other than this site.');
    }
  }
  if (site.https === false) A(4, 'security', 'Connection is not encrypted', 'This site uses HTTP. Do not enter passwords or card details.');
  if (site.forms?.insecure && site.forms?.fields?.password) A(4, 'security', 'Password form submits over HTTP', 'The password would travel unencrypted.');
  if (site.fp?.camera_mic) A(3, 'sensor', 'Asked for camera or microphone', site.fp.camera_mic.meta || '');
  const replay = visibleTrackers(site).filter(([, t]) => t.category === 'Session replay');
  if (replay.length) A(3, 'tracker', `Session recording by ${replay.map(([, t]) => t.company).join(', ')}`, 'Your clicks and scrolling are recorded and may be replayed by staff.');
  if (site.fp?.keystroke) A(3, 'behaviour', 'Third-party script listens to your typing', Object.keys(site.fp.keystroke.by || {}).slice(0, 3).join(', '));
  const fp = Object.keys(site.fp || {}).filter(a => API_META[a]?.group === 'Fingerprinting' && !HIDDEN_APIS.has(a));
  if (fp.length >= 2) A(3, 'fingerprint', `Fingerprinting: ${fp.map(a => API_META[a].label.toLowerCase()).slice(0, 3).join(', ')}`, 'This can recognise your device even if you clear cookies.');
  else if (fp.length === 1) A(2, 'fingerprint', API_META[fp[0]].label, API_META[fp[0]].desc);
  if (site.consent?.darkPattern) A(2, 'consent', 'Cookie banner has no one-click reject', 'Accepting is easy, refusing needs extra steps.');
  const nT = visibleTrackers(site).length;
  if (nT >= 3 && !site.consent?.banner) A(2, 'consent', `${nT} trackers ran with no consent request`, 'No cookie banner or consent tool was detected.');
  if (site.fp?.clipboard) A(2, 'sensor', 'Tried to read your clipboard', '');
  return out.sort((a, b) => b.sev - a.sev);
}
