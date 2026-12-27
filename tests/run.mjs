// Run with: node tests/run.mjs   (Node 18+)
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { md5, etld1, luhn } from '../src/shared/util.js';
import { buildMatchers, scanRequest } from '../src/shared/detect.js';
import { lookupTracker } from '../src/shared/trackers.js';
import { computeScore, deriveAlerts } from '../src/shared/scoring.js';
import { classifyCookie } from '../src/shared/cookies.js';

let passed = 0;
const t = async (name, fn) => { await fn(); passed++; console.log('  ok  ' + name); };

await t('md5 matches node crypto', () => {
  for (const s of ['', 'a', 'hello world', 'aditya@example.com', 'x'.repeat(200), 'ünïcödé ✓']) {
    assert.equal(md5(s), createHash('md5').update(s).digest('hex'));
  }
});

await t('etld1 handles multi-part suffixes', () => {
  assert.equal(etld1('www.flipkart.com'), 'flipkart.com');
  assert.equal(etld1('a.b.iiitv.ac.in'), 'iiitv.ac.in');
  assert.equal(etld1('shop.example.co.uk'), 'example.co.uk');
  assert.equal(etld1('127.0.0.1'), '127.0.0.1');
});

await t('luhn', () => { assert.ok(luhn('4242424242424242')); assert.ok(!luhn('4242424242424241')); });

await t('tracker lookup matches parent domains', () => {
  assert.equal(lookupTracker('www.google-analytics.com').company, 'Google');
  assert.equal(lookupTracker('alb.reddit.com').category, 'Advertising');
  assert.equal(lookupTracker('static.hotjar.com').category, 'Session replay');
  assert.equal(lookupTracker('www.example.com'), null);
});

const profile = { emails: ['aditya@example.com'], phones: ['+91 98765 43210'], names: ['Aditya Varma'], cities: ['Hyderabad'], postals: ['500081'] };
const matchers = await buildMatchers(profile);

await t('finds saved email in a URL', () => {
  const f = scanRequest({ url: 'https://px.example.net/c?e=aditya%40example.com&x=1', third: true, matchers });
  assert.ok(f.some(x => x.type === 'email' && x.how === 'url'));
  assert.ok(!JSON.stringify(f).includes('aditya@example.com'), 'raw value must never be stored');
});

await t('finds SHA-256 hashed email', () => {
  const h = createHash('sha256').update('aditya@example.com').digest('hex');
  const f = scanRequest({ url: `https://alb.reddit.com/rp.gif?hem=${h}`, third: true, matchers });
  assert.ok(f.some(x => x.type === 'email_hashed'));
});

await t('finds MD5 hashed email in a POST body', () => {
  const h = md5('aditya@example.com');
  const f = scanRequest({ url: 'https://t.example.net/collect', method: 'POST', body: { text: JSON.stringify({ user: { id: h } }) }, third: true, matchers });
  assert.ok(f.some(x => x.type === 'email_hashed' && x.how === 'body'));
});

await t('finds address pieces from form data', () => {
  const f = scanRequest({ url: 'https://www.flipkart.com/api/addr', method: 'POST', body: { form: { city: ['Hyderabad'], pincode: ['500081'] } }, third: false, matchers });
  assert.ok(f.some(x => x.type === 'address'));
});

await t('links permission location to outgoing coordinates', () => {
  const geo = [{ lat: 17.3911, lng: 78.3441 }];
  const f = scanRequest({ url: 'https://1.rome.api.flipkart.com/x?lat=17.391&lng=78.344', third: false, matchers, geo });
  const loc = f.find(x => x.type === 'location');
  assert.ok(loc); assert.equal(loc.how, 'permission'); assert.equal(loc.sample, '~17.39, 78.34');
});

await t('detects lat/lng by name without the permission hook', () => {
  const f = scanRequest({ url: 'https://api.example.com/near?latitude=12.97194&longitude=77.59369', third: true, matchers });
  assert.ok(f.some(x => x.type === 'location'));
});

await t('ignores low-precision coordinates and plain pages', () => {
  assert.equal(scanRequest({ url: 'https://example.com/map?lat=12&lng=77', third: true, matchers }).length, 0);
  assert.equal(scanRequest({ url: 'https://example.com/index.html', third: false, matchers }).length, 0);
});

await t('flags card numbers (Luhn) and passwords sent to a third party', () => {
  const f = scanRequest({ url: 'https://evil.example/log', method: 'POST', body: { form: { cardnumber: ['4242 4242 4242 4242'], password: ['hunter2'] } }, third: true, matchers: { values: [], hashes: [] } });
  assert.ok(f.some(x => x.type === 'card' && x.sample === '•••• 4242'));
  assert.ok(f.some(x => x.type === 'password' && x.sample === '••••••••'));
});

await t('does not flag random long numbers as cards', () => {
  const f = scanRequest({ url: 'https://a.example/t?ts=1700000000000000', third: true, matchers: { values: [], hashes: [] } });
  assert.ok(!f.some(x => x.type === 'card'));
});

await t('generic email is only flagged when sent to a third party', () => {
  const m = { values: [], hashes: [] };
  assert.equal(scanRequest({ url: 'https://shop.example/s?q=jo@mail.com', third: false, matchers: m }).length, 0);
  assert.ok(scanRequest({ url: 'https://px.example/s?q=jo@mail.com', third: true, matchers: m }).some(x => x.type === 'email'));
});

await t('whole-word matching: short name inside another word is ignored', () => {
  const m = { values: [{ type: 'name', needle: 'adit', raw: 'Adit', strict: true }], hashes: [] };
  assert.equal(scanRequest({ url: 'https://x.example/?q=additional', third: true, matchers: m }).length, 0);
  assert.equal(scanRequest({ url: 'https://x.example/?q=Adit', third: true, matchers: m }).length, 1);
});

await t('cookie classifier', () => {
  assert.equal(classifyCookie({ name: '_ga', domain: '.shop.com' }).cat, 'Analytics');
  assert.equal(classifyCookie({ name: 'sid', domain: 'shop.com' }).tracking, false);
  assert.equal(classifyCookie({ name: 'x', domain: '.doubleclick.net' }).cat, 'Advertising');
});

await t('score drops with trackers, fingerprinting and shared PII; alerts are ordered', () => {
  const clean = { trackers: {}, fp: {}, pii: {}, cookies: {}, https: true, headers: { https: true, csp: true, hsts: true, xcto: true, xfo: true } };
  assert.equal(computeScore(clean).grade, 'A');
  const bad = {
    https: true,
    trackers: { 'hotjar.com': { company: 'Hotjar', category: 'Session replay' }, 'criteo.com': { company: 'Criteo', category: 'Advertising' } },
    fp: { canvas: { by: { 'x.com': 3 } } },
    pii: { email_hashed: { to: { 'reddit.com': { third: true, company: 'Reddit', n: 1 } } }, card: { to: { 'evil.example': { third: true, n: 1 } } } },
    cookies: {}, consent: null, req: {}
  };
  const s = computeScore(bad);
  assert.ok(s.score < 40 && s.grade === 'F', 'got ' + s.score);
  const alerts = deriveAlerts(bad);
  assert.equal(alerts[0].sev, 4);
  assert.ok(alerts.some(a => a.kind === 'fingerprint'));
});

console.log(`\n${passed} tests passed`);

// ---- tiers and assistant ----
const { visibleTrackers, CATALOG, findItems } = await import('../src/shared/tiers.js');
const { offlineAnswer, renderMd, summarizeSites, systemPrompt } = await import('../src/dashboard/assistant.js');
const { buildDemo } = await import('../src/shared/demo.js');

await t('tag managers are hidden from visible trackers and from the score', () => {
  const withGtm = { trackers: { 'googletagmanager.com': { company: 'Google', category: 'Tag manager' } }, fp: {}, pii: {}, cookies: {}, https: true };
  assert.equal(visibleTrackers(withGtm).length, 0);
  assert.equal(computeScore(withGtm).score, 100);
});
await t('hidden fingerprint signals (battery, navprobe) do not lower the score', () => {
  const s = { trackers: {}, fp: { battery: { by: {} }, navprobe: { by: {} }, ls: { by: {} } }, pii: {}, cookies: {}, https: true };
  assert.equal(computeScore(s).score, 100);
  assert.equal(deriveAlerts(s).length, 0);
});
await t('catalog covers all three tiers and finds items by keyword', () => {
  assert.ok(['A', 'B', 'C'].every(k => CATALOG.some(c => c.tier === k)));
  assert.equal(findItems('is localStorage a problem?')[0].tier, 'C');
  assert.equal(findItems('what about my password')[0].tier, 'A');
});

const demo = buildDemo();
const list = Object.values(demo.sites).map(s => ({ s, sc: computeScore(s), alerts: deriveAlerts(s) }));
await t('offline assistant sorts items into tiers', () => {
  assert.match(offlineAnswer('is localStorage a problem?', list), /noise/i);
  assert.match(offlineAnswer('what is noise and what is important?', list), /Important[\s\S]*Noise/);
  assert.match(offlineAnswer('list everything by tier', list), /1\. /);
});
await t('offline assistant explains the worst site and a named site', () => {
  assert.match(offlineAnswer('why is my worst site graded so low?', list), /bargain-bazaar\.example/);
  assert.match(offlineAnswer('explain flipkart.com', list), /flipkart\.com.*grade/);
});
await t('assistant context contains names and counts but never masked samples or raw values', () => {
  const p = systemPrompt(list);
  assert.ok(p.includes('bargain-bazaar.example'));
  for (const bad of ['•••', '4242', 'aditya@', 'Hyd']) assert.ok(!p.includes(bad), 'leaked ' + bad);
  assert.ok(summarizeSites(list, 3).length === 3);
});
await t('markdown renderer escapes HTML', () => {
  const h = renderMd('**hi** <img src=x onerror=alert(1)>\n- a\n- b');
  assert.ok(!h.includes('<img') && h.includes('<b>hi</b>') && h.includes('<li>a</li>'));
});
console.log(`\n${passed} tests passed (with tiers and assistant)`);
