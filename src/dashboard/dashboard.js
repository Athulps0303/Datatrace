import { etld1, esc, ago } from '../shared/util.js';
import { PII, CATEGORIES, API_META, SEVERITY, GRADE_COLORS, DEFAULT_SETTINGS, EMPTY_PROFILE } from '../shared/meta.js';
import { computeScore, deriveAlerts, thirdPartyRecipients, gradeFor } from '../shared/scoring.js';
import { classifyCookie } from '../shared/cookies.js';
import { maskValue } from '../shared/detect.js';
import { ring, hbar, donut, stackedBars, reachMatrix } from './charts.js';
import { download, toCSV, reportHTML } from './report.js';
import { HIDDEN_APIS, HIDDEN_CATEGORIES, MINOR_PII, visibleTrackers } from '../shared/tiers.js';
import { lookupTracker } from '../shared/trackers.js';
import { AI_KEY, DEFAULT_AI, SUGGESTIONS, ask, activeEngine, chromeStatus, downloadChromeModel, testGemini, systemPrompt, renderMd, ENGINE_LABEL } from './assistant.js';

const $ = s => document.querySelector(s);
const DAY = 86400000;
const RANGES = { '24h': [1, 'the last 24 hours'], '7d': [7, 'the last 7 days'], '30d': [30, 'the last 30 days'], all: [Infinity, 'everything recorded'] };
const NAV = [['overview', 'Overview'], ['sites', 'Websites'], ['companies', 'Companies'], ['activity', 'Live activity'], ['device', 'Device access'], ['assistant', 'Assistant'], ['settings', 'Settings']];
const SEV_COLOR = ['', 'var(--ink-3)', '#D9A21B', 'var(--warn)', 'var(--bad)'];

const S = {
  db: { sites: {}, events: [], blocked: 0 }, settings: { ...DEFAULT_SETTINGS }, profile: { ...EMPTY_PROFILE },
  route: 'overview', range: '30d', siteKey: null, tab: 'summary', q: '', filter: 'all', sort: 'score',
  actFilter: 'all', actQ: '', actLimit: 150, actMinor: false, coQ: '', dismissed: false, chat: [], chatBusy: false, ai: { ...DEFAULT_AI }
};
let LIST = [];

// ---------- data ----------
async function load() {
  const st = await chrome.storage.local.get(['dt_db', 'dt_settings', 'dt_profile', AI_KEY]);
  S.ai = { ...DEFAULT_AI, ...(st[AI_KEY] || {}) };
  S.db = st.dt_db || { sites: {}, events: [], blocked: 0 };
  S.settings = { ...DEFAULT_SETTINGS, ...(st.dt_settings || {}) };
  S.profile = { ...EMPTY_PROFILE, ...(st.dt_profile || {}) };
  const t = S.settings.theme;
  if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  await render();
}
const ui = (t, extra = {}) => chrome.runtime.sendMessage({ t, ...extra });
const setSettings = async patch => { S.settings = { ...S.settings, ...patch }; await chrome.storage.local.set({ dt_settings: S.settings }); await load(); };
const cutoff = () => { const d = RANGES[S.range][0]; return d === Infinity ? 0 : Date.now() - d * DAY; };

function buildList() {
  const cut = cutoff();
  return Object.values(S.db.sites).filter(s => s.lastSeen >= cut && !S.settings.ignore.includes(s.key))
    .map(s => ({ s, sc: computeScore(s), alerts: deriveAlerts(s) }));
}

function companyIndex(L) {
  const m = new Map();
  for (const { s } of L) for (const [dom, t] of visibleTrackers(s)) {
    let c = m.get(t.company);
    if (!c) m.set(t.company, c = { company: t.company, cats: new Set(), sites: new Set(), n: 0, blocked: 0, domains: new Set(), sent: {} });
    c.cats.add(t.category); c.sites.add(s.key); c.n += t.n; c.blocked += t.blocked || 0; c.domains.add(dom);
    for (const [ty, k] of Object.entries(t.sent || {})) c.sent[ty] = (c.sent[ty] || 0) + k;
  }
  return m;
}

// ---------- small renderers ----------
const catColor = c => CATEGORIES[c]?.color || 'var(--ink-3)';
const catChip = c => `<span class="chip"><i style="--c:${catColor(c)}"></i>${esc(c)}</span>`;
const piiChip = (t, third) => `<span class="chip ${third && PII[t].sev >= 4 ? 'sev-4' : third && PII[t].sev >= 2 ? 'sev-3' : ''}"><i style="--c:${PII[t].color}"></i>${esc(PII[t].label)}</span>`;
const gradeBadge = g => `<span class="grade" style="--g:${GRADE_COLORS[g]}">${g}</span>`;
const plural = (n, a, b = a + 's') => n === 1 ? a : b;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2400); }

const hiddenEvent = e => (e.api && HIDDEN_APIS.has(e.api)) || (e.kind === 'tracker' && e.domain && HIDDEN_CATEGORIES.has(lookupTracker(e.domain)?.category));

function consentLabel(s) {
  const c = s.consent;
  if (c?.banner) return c.hasReject ? 'Banner with reject' : c.darkPattern ? '<span class="no">Banner, no reject</span>' : 'Banner';
  return visibleTrackers(s).length ? '<span class="no">No banner</span>' : '<span class="muted">Not needed</span>';
}

function attn(a, site) {
  return `<div class="attn"><span class="sev" style="background:${SEV_COLOR[a.sev]}" title="${SEVERITY[a.sev]}"></span>
    <div class="body"><b>${esc(a.title)}</b>${a.detail ? `<small>${esc(a.detail)}</small>` : ''}</div>
    ${site ? `<button class="linkbtn" data-site="${esc(site)}">${esc(site)}</button>` : ''}</div>`;
}

// ---------- views ----------
function emptyState() {
  return `<div class="empty"><h3>Nothing recorded yet</h3><p>DataTrace starts watching as you browse. Open a few websites, then come back, or load sample data to see how the dashboard looks.</p>
    <button class="btn primary" data-act="seed">Load sample data</button></div>`;
}

function overview() {
  const L = LIST;
  const welcome = location.hash === '#welcome' && !S.dismissed
    ? `<div class="welcome"><div><b>DataTrace is on.</b><p>Browse as usual. This page fills in as sites load. Pin the icon in your toolbar for a per-site summary.</p></div><button class="btn" data-act="dismiss">Got it</button></div>` : '';
  if (!L.length) return welcome + emptyState();

  const comp = companyIndex(L);
  const sharing = L.filter(x => x.alerts.some(a => a.kind === 'pii'));
  const avg = Math.round(L.reduce((a, x) => a + x.sc.score, 0) / L.length), g = gradeFor(avg);
  const label = RANGES[S.range][1], n = L.length;
  const line = comp.size
    ? `In ${label}, ${n} ${plural(n, 'site')} showed you to ${comp.size} ${plural(comp.size, 'company', 'companies')}. ${sharing.length ? `${sharing.length} of them passed personal data on to other companies.` : 'None of them passed on personal data that we could see.'}`
    : `In ${label} you visited ${n} ${plural(n, 'site')} and we saw no known trackers.`;

  // ---- A: important
  const sharedTypes = x => Object.keys(x.s.pii).filter(t => !MINOR_PII.has(t) && PII[t].sev >= 2 && thirdPartyRecipients(x.s, t).length);
  const trackerDomains = new Set(L.flatMap(x => visibleTrackers(x.s).map(([d]) => d)));
  const shares = L.reduce((a, x) => a + sharedTypes(x).length, 0);
  const fpSites = L.filter(x => Object.keys(x.s.fp).some(a => API_META[a]?.group === 'Fingerprinting' && !HIDDEN_APIS.has(a))).length;
  const noReject = L.filter(x => x.s.consent?.darkPattern).length;

  const rows = [...comp.values()].sort((a, b) => b.sites.size - a.sites.size || b.n - a.n).slice(0, 10)
    .map(c => ({ label: c.company, color: catColor([...c.cats][0]), sites: c.sites, count: c.sites.size }));
  const cols = [...L].sort((a, b) => b.s.lastSeen - a.s.lastSeen).slice(0, 14).map(x => ({ key: x.s.key, label: x.s.key }));
  const usedCats = [...new Set([...comp.values()].flatMap(c => [...c.cats]))];
  const alerts = L.flatMap(x => x.alerts.map(a => ({ ...a, site: x.s.key }))).filter(a => a.sev >= 2).sort((a, b) => b.sev - a.sev).slice(0, 6);

  const types = {};
  for (const x of L) for (const t of sharedTypes(x)) types[t] = (types[t] || 0) + 1;
  const typeRows = Object.entries(types).sort((a, b) => b[1] - a[1]);
  const maxSites = Math.max(1, ...typeRows.map(r => r[1]));

  // ---- B: good to know
  const minor = {};
  for (const x of L) for (const t of Object.keys(x.s.pii)) if (MINOR_PII.has(t)) minor[t] = (minor[t] || 0) + 1;
  const firstParty = L.reduce((a, x) => a + Object.keys(x.s.pii).filter(t => !MINOR_PII.has(t) && !thirdPartyRecipients(x.s, t).length).length, 0);
  const blocked = L.reduce((a, x) => a + (x.s.req.blocked || 0), 0);

  const hourly = S.range === '24h', nb = hourly ? 24 : Math.min(30, RANGES[S.range][0] === Infinity ? 30 : RANGES[S.range][0]), step = hourly ? 3600000 : DAY;
  const end = Math.ceil(Date.now() / step) * step;
  const buckets = Array.from({ length: nb }, (_, i) => { const t = end - (nb - i) * step; return { t, label: hourly ? new Date(t).getHours() + ':00' : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), v: [0, 0, 0] }; });
  for (const e of S.db.events) { if (hiddenEvent(e)) continue; const i = Math.floor((e.t - (end - nb * step)) / step); if (i >= 0 && i < nb) buckets[i].v[Math.max(0, Math.min(3, e.sev) - 1)]++; }

  const catCount = {};
  for (const { s } of L) for (const [, t] of visibleTrackers(s)) catCount[t.category] = (catCount[t.category] || 0) + 1;
  const donutItems = Object.entries(catCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v, color: catColor(k) }));

  return `${welcome}
  <section class="hero"><h1>${esc(line)}</h1>
    <div class="hero-score">${ring(avg, GRADE_COLORS[g], 104, 10)}<div><b style="font:600 18px var(--serif)">Average grade ${g}</b><small>Across ${n} ${plural(n, 'site')}. Lower grades mean more tracking.</small></div></div></section>
  <section class="kpis k4" aria-label="Key numbers">
    <div class="kpi"><b>${trackerDomains.size}</b><span>trackers contacted</span></div>
    <div class="kpi"><b>${shares}</b><span>kinds of personal data shared</span></div>
    <div class="kpi"><b>${fpSites}</b><span>${plural(fpSites, 'site')} fingerprinting you</span></div>
    <div class="kpi"><b>${noReject}</b><span>banners with no reject</span></div>
  </section>
  ${rows.length ? `<section class="card" style="margin-top:18px"><h3>Who followed you from site to site</h3>
    <p class="sub">Each dot is a company that loaded code on one of your recent sites. The same company in many columns can connect your visits into one profile.</p>
    <div class="matrix-wrap">${reachMatrix(rows, cols)}</div>
    <div class="legend">${usedCats.map(c => `<span><i style="background:${catColor(c)}"></i>${esc(c)}</span>`).join('')}</div></section>` : ''}
  <div class="grid2">
    <section class="card"><h3>Needs your attention</h3><p class="sub">The most serious things seen, across all sites.</p>
      ${alerts.length ? alerts.map(a => attn(a, a.site)).join('') : '<p class="muted">Nothing serious in this period.</p>'}</section>
    <section class="card"><h3>Personal data shared with other companies</h3><p class="sub">Number of sites that passed each kind of data on.</p>
      <div class="rows">${typeRows.length ? typeRows.map(([t, v]) => `<div class="rowline"><span class="t">${esc(PII[t].label)}</span>${hbar(v / maxSites * 100, 'var(--warn)')}<span class="num muted">${v} ${plural(v, 'site')}</span></div>`).join('') : '<p class="muted">Nothing personal was seen going to other companies.</p>'}</div></section>
  </div>
  <details class="card fold-card"><summary><b>More detail</b><span class="muted">Activity over time, trackers by purpose, low-risk items, protection</span></summary>
    <div class="grid2" style="margin-top:6px">
      <div><h3>Activity over time</h3><p class="sub">Things worth noting, by ${hourly ? 'hour' : 'day'}. Darker means more serious.</p>${stackedBars(buckets, ['#9AA7BD', '#E0A42B', '#D32F4A'])}</div>
      <div><h3>Trackers by purpose</h3><p class="sub">What the companies on your sites are doing.</p>
        ${donutItems.length ? `<div class="donut-row">${donut(donutItems)}<div class="donut-key">${donutItems.map(d => `<div><i style="background:${d.color}"></i><span>${esc(d.label)}</span><span>${d.value}</span></div>`).join('')}</div></div>` : '<p class="muted">No trackers seen.</p>'}</div>
    </div>
    <dl class="kv" style="margin-top:12px">
      <dt>Low-risk identifiers</dt><dd>${Object.keys(minor).length ? Object.entries(minor).map(([t, c]) => `${esc(PII[t].label)} on ${c} ${plural(c, 'site')}`).join(' · ') : 'None seen'}</dd>
      <dt>Sent to the sites themselves</dt><dd>${firstParty} ${plural(firstParty, 'kind')} of data went to the site you were using. That is expected.</dd>
      <dt>Protection</dt><dd>${blocked} ${plural(blocked, 'request')} blocked by DataTrace</dd></dl>
  </details>`;
}

const FILTERS = { all: 'All sites', shared: 'Shared personal data', fingerprint: 'Fingerprinting', noconsent: 'No consent banner', insecure: 'Not encrypted', clean: 'Grade A or B' };
const SORTS = { score: 'Lowest score first', trackers: 'Most trackers', recent: 'Most recent', visits: 'Most visited', az: 'A to Z' };

function sites() {
  let L = LIST.slice();
  const q = S.q.trim().toLowerCase();
  if (q) L = L.filter(x => x.s.key.includes(q) || visibleTrackers(x.s).some(([, t]) => t.company.toLowerCase().includes(q)));
  const shared = x => Object.keys(x.s.pii).filter(t => !MINOR_PII.has(t) && thirdPartyRecipients(x.s, t).length);
  const f = {
    shared: x => x.alerts.some(a => a.kind === 'pii'),
    fingerprint: x => Object.keys(x.s.fp).some(a => API_META[a]?.group === 'Fingerprinting' && !HIDDEN_APIS.has(a)),
    noconsent: x => visibleTrackers(x.s).length && !x.s.consent?.banner,
    insecure: x => x.s.https === false, clean: x => x.sc.grade === 'A' || x.sc.grade === 'B'
  }[S.filter];
  if (f) L = L.filter(f);
  L.sort({
    score: (a, b) => a.sc.score - b.sc.score, trackers: (a, b) => visibleTrackers(b.s).length - visibleTrackers(a.s).length,
    recent: (a, b) => b.s.lastSeen - a.s.lastSeen, visits: (a, b) => b.s.visits - a.s.visits, az: (a, b) => a.s.key.localeCompare(b.s.key)
  }[S.sort]);
  const opt = (o, cur) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${v}</option>`).join('');
  const body = L.map(x => {
    const { s, sc } = x;
    const types = shared(x).sort((a, b) => PII[b].sev - PII[a].sev);
    const rec = [...new Set(types.flatMap(t => thirdPartyRecipients(s, t).map(r => r.company || r.domain)))];
    return `<tr class="row" data-site="${esc(s.key)}">
      <td class="site"><b>${esc(s.key)}</b><small>${s.visits} ${plural(s.visits, 'visit')}</small></td>
      <td><div class="scorecell">${gradeBadge(sc.grade)}${sc.score}</div></td>
      <td class="num">${visibleTrackers(s).length}</td>
      <td><div class="chips">${types.slice(0, 4).map(t => piiChip(t, true)).join('') || '<span class="muted">None shared</span>'}${types.length > 4 ? `<span class="muted">+${types.length - 4}</span>` : ''}</div></td>
      <td>${rec.length ? esc(rec.slice(0, 2).join(', ')) + (rec.length > 2 ? ` +${rec.length - 2}` : '') : '<span class="muted">Nobody</span>'}</td>
      <td>${consentLabel(s)}</td><td class="muted">${ago(s.lastSeen)}</td></tr>`;
  }).join('');
  return `<div class="tools"><input type="search" id="q" placeholder="Search sites or companies" value="${esc(S.q)}" aria-label="Search">
      <select id="f-filter" aria-label="Filter">${opt(FILTERS, S.filter)}</select><select id="f-sort" aria-label="Sort">${opt(SORTS, S.sort)}</select></div>
    ${L.length ? `<div class="more"><table class="tbl"><thead><tr><th>Website</th><th>Score</th><th>Trackers</th><th>Personal data shared</th><th>Shared with</th><th>Consent</th><th>Last seen</th></tr></thead><tbody>${body}</tbody></table></div>` : (LIST.length ? '<div class="empty"><p>No sites match that filter.</p></div>' : emptyState())}`;
}

function companies() {
  const idx = [...companyIndex(LIST).values()].sort((a, b) => b.sites.size - a.sites.size || b.n - a.n);
  const q = S.coQ.trim().toLowerCase();
  const list = q ? idx.filter(c => c.company.toLowerCase().includes(q) || [...c.domains].some(d => d.includes(q))) : idx;
  const N = LIST.length || 1;
  return `<div class="tools"><input type="search" id="coq" placeholder="Search companies or domains" value="${esc(S.coQ)}" aria-label="Search companies"></div>
  ${list.length ? list.map(c => {
    const first = [...c.cats][0];
    return `<details class="card co"><summary><span><b>${esc(c.company)}</b><br><span class="muted" style="font-size:12px">${[...c.domains].slice(0, 2).map(esc).join(', ')}${c.domains.size > 2 ? ' …' : ''}</span></span>
      <span class="chips">${[...c.cats].map(catChip).join('')}</span>
      <span>${hbar(c.sites.size / N * 100, catColor(first))}<small class="muted num">On ${c.sites.size} of ${LIST.length} sites</small></span>
      </summary>
      <div class="inner"><p class="muted" style="font-size:13px">${esc(CATEGORIES[first]?.blurb || '')}</p>
        <h4 style="margin:10px 0 6px;font-size:13px">Seen on</h4><div class="chips">${[...c.sites].map(k => `<button class="chip" data-site="${esc(k)}" style="cursor:pointer">${esc(k)}</button>`).join('')}</div>
        <h4 style="margin:14px 0 6px;font-size:13px">Personal data it received</h4><div class="chips">${Object.keys(c.sent).length ? Object.keys(c.sent).map(t => piiChip(t, true)).join('') : '<span class="muted">None that we could see</span>'}</div>
        ${c.blocked ? `<p class="muted" style="font-size:13px;margin-top:12px">${c.blocked} requests to this company were blocked.</p>` : ''}</div></details>`;
  }).join('') : (LIST.length ? '<div class="empty"><p>No companies match.</p></div>' : emptyState())}`;
}

const ACT = { all: 'Everything', pii: 'Personal data', tracker: 'Trackers', fingerprint: 'Fingerprinting', sensor: 'Sensors', security: 'Security and consent', blocked: 'Blocked' };
const ACT_KINDS = { all: null, pii: ['pii', 'form'], tracker: ['tracker'], fingerprint: ['fingerprint'], sensor: ['sensor', 'permission'], security: ['security', 'consent'], blocked: ['blocked'] };

function activity() {
  const cut = cutoff(), kinds = ACT_KINDS[S.actFilter], q = S.actQ.trim().toLowerCase();
  let ev = S.db.events.filter(e => e.t >= cut && !S.settings.ignore.includes(e.site) && !hiddenEvent(e) && (S.actMinor || e.sev >= 2) && (!kinds || kinds.includes(e.kind)) && (!q || (e.site + ' ' + e.title + ' ' + (e.detail || '')).toLowerCase().includes(q))).sort((a, b) => b.t - a.t);
  const total = ev.length; ev = ev.slice(0, S.actLimit);
  let day = '', html = '';
  for (const e of ev) {
    const d = new Date(e.t), lab = d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    if (lab !== day) { if (day) html += '</div>'; html += `<div class="feed-day">${lab}</div><div>`; day = lab; }
    html += `<div class="ev"><time>${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time><span class="dot" style="background:${SEV_COLOR[e.sev] || SEV_COLOR[1]}" title="${SEVERITY[e.sev] || ''}"></span>
      <div><b>${esc(e.title)}</b><small>${esc(e.detail || '')}</small></div><button class="linkbtn" data-site="${esc(e.site)}">${esc(e.site)}</button></div>`;
  }
  if (day) html += '</div>';
  return `<div class="tools"><input type="search" id="actq" placeholder="Search activity" value="${esc(S.actQ)}" aria-label="Search activity">
    <select id="f-act" aria-label="Type">${Object.entries(ACT).map(([k, v]) => `<option value="${k}" ${k === S.actFilter ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <label class="chk"><input type="checkbox" id="actminor" ${S.actMinor ? 'checked' : ''}> Include minor events</label><span class="muted" style="align-self:center;font-size:13px">Updates live · ${total} ${plural(total, 'event')}</span></div>
    ${html || '<div class="empty"><p>No activity matches.</p></div>'}
    ${total > S.actLimit ? `<p style="text-align:center;margin-top:16px"><button class="btn" data-act="more">Show more</button></p>` : ''}`;
}

function device() {
  if (!LIST.length) return emptyState();
  const groups = ['Fingerprinting', 'Sensors', 'Behaviour'];
  const permRows = LIST.flatMap(({ s }) => Object.entries(s.perms || {}).map(([p, v]) => ({ site: s.key, p, v })));
  const sections = groups.map(gname => {
    const apis = Object.entries(API_META).filter(([api, m]) => m.group === gname && !HIDDEN_APIS.has(api));
    const cards = apis.map(([api, m]) => {
      const using = LIST.filter(x => x.s.fp[api]);
      if (!using.length) return '';
      return `<section class="card dev"><h3>${esc(m.label)}</h3><p>${esc(m.desc)}</p>
        <div class="chips">${using.slice(0, 8).map(x => `<button class="chip" data-site="${esc(x.s.key)}" style="cursor:pointer">${esc(x.s.key)}</button>`).join('')}${using.length > 8 ? `<span class="muted">+${using.length - 8}</span>` : ''}</div>
        <p class="muted" style="margin:10px 0 0;font-size:12px">By ${[...new Set(using.flatMap(x => Object.keys(x.s.fp[api].by || {})))].slice(0, 4).map(esc).join(', ') || 'the site'}</p></section>`;
    }).join('');
    return cards ? `<h3 class="sec-title">${gname}</h3><div class="cards">${cards}</div>` : '';
  }).join('');
  const perms = permRows.length
    ? `<h3 class="sec-title">Permissions you were asked for</h3><table class="tbl"><thead><tr><th>Site</th><th>Permission</th><th>Result</th><th>Last</th></tr></thead><tbody>${permRows.map(r => `<tr class="row" data-site="${esc(r.site)}"><td>${esc(r.site)}</td><td>${esc(r.p)}</td><td class="${r.v.result === 'granted' ? 'no' : 'ok'}">${esc(r.v.result)}</td><td class="muted">${ago(r.v.last)}</td></tr>`).join('')}</tbody></table>`
    : '';
  return (sections + perms) || '<div class="empty"><p>No device or sensor access seen yet.</p></div>';
}

async function assistantView() {
  const eng = await activeEngine(S.ai);
  const msgs = S.chat.map(m => m.role === 'user'
    ? `<div class="msg me"><p>${esc(m.text)}</p></div>`
    : `<div class="msg bot">${renderMd(m.text)}${m.note ? `<small class="muted">${esc(m.note)}</small>` : ''}<small class="muted eng">${esc(ENGINE_LABEL[m.engine] || '')}</small></div>`).join('');
  const intro = `<div class="msg bot">${renderMd("I help you tell what is **important** from what is **noise**. Ask about a site you visited, a company, or any item, for example \"is localStorage a problem?\". Or tap a suggestion below.")}</div>`;
  return `<div class="chat">
    <div class="chat-head"><div><b>Ask about your data</b><small class="muted">Using: ${esc(ENGINE_LABEL[eng])}</small></div><button class="btn sm" data-nav="settings">Assistant settings</button></div>
    <div class="chat-log" id="chat-log">${msgs || intro}${S.chatBusy ? '<div class="msg bot"><p class="muted">Thinking…</p></div>' : ''}</div>
    <div class="chips sugg">${SUGGESTIONS.map(q => `<button class="chip" data-act="suggest" data-q="${esc(q)}" style="cursor:pointer">${esc(q)}</button>`).join('')}</div>
    <form class="chat-in" id="chat-form"><input id="chat-q" class="field" placeholder="Ask anything about your privacy data" autocomplete="off" aria-label="Your question"><button class="btn primary" type="submit" ${S.chatBusy ? 'disabled' : ''}>Send</button>${S.chat.length ? '<button class="btn" type="button" data-act="chat-clear">Clear</button>' : ''}</form></div>`;
}

async function sendChat(q) {
  q = String(q || '').trim(); if (!q || S.chatBusy) return;
  const history = S.chat.slice();
  S.chat.push({ role: 'user', text: q }); S.chatBusy = true; await render();
  try { const r = await ask(q, history, LIST, S.ai); S.chat.push({ role: 'bot', text: r.text, engine: r.engine, note: r.note }); }
  catch (e) { S.chat.push({ role: 'bot', text: 'Sorry, something went wrong: ' + String(e.message || e).slice(0, 100), engine: 'offline' }); }
  S.chatBusy = false; await render();
}

function settingsView() {
  const st = S.settings, p = S.profile;
  const sw = (key, on) => `<label class="switch"><input type="checkbox" data-set="${key}" ${on ? 'checked' : ''} aria-label="${esc(key)}"><span></span></label>`;
  const idLists = [['emails', 'Email'], ['phones', 'Phone'], ['names', 'Name'], ['addresses', 'Address'], ['postals', 'Postal code'], ['cities', 'City'], ['dobs', 'Date of birth']];
  const ids = idLists.flatMap(([k, lab]) => (p[k] || []).map((v, i) => `<div class="idrow"><span class="chip">${lab}</span><span class="mono">${esc(maskValue(k === 'emails' ? 'email' : k === 'phones' ? 'phone' : 'name', v))}</span><button class="btn sm" data-act="rm-id" data-k="${k}" data-i="${i}">Remove</button></div>`)).join('');
  return `<div class="set">
  <section class="card"><h3>Protection</h3><p class="sub">DataTrace can also act, not just watch.</p>
    <div class="srow"><div><b>Block trackers</b><small>Stops requests to known ad, analytics and profiling companies before they leave your browser. A few sites may break; allow them per site from the toolbar popup.</small></div>${sw('blockTrackers', st.blockTrackers)}</div>
    <div class="catgrid" aria-label="Categories to block">${Object.keys(CATEGORIES).filter(c => c !== 'Tag manager').map(c => `<label><input type="checkbox" data-cat="${esc(c)}" ${st.blockCategories.includes(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}<label><input type="checkbox" data-cat="Tag manager" ${st.blockCategories.includes('Tag manager') ? 'checked' : ''}> Tag managers (may break sites)</label></div>
    <div class="srow"><div><b>Send Global Privacy Control</b><small>Tells every site you do not want your data sold or shared (the Sec-GPC header). Legally binding in several regions.</small></div>${sw('sendGPC', st.sendGPC)}</div>
    ${st.allowlist.length ? `<div class="srow"><div><b>Allowed sites</b><small>Trackers are not blocked here.</small><div class="chips" style="margin-top:6px">${st.allowlist.map(k => `<button class="chip" data-act="rm-allow" data-k="${esc(k)}" title="Remove">${esc(k)} ✕</button>`).join('')}</div></div></div>` : ''}</section>
  <section class="card"><h3>Monitoring</h3>
    <div class="srow"><div><b>Pause monitoring</b><small>Stops recording and blocking everywhere.</small></div>${sw('paused', st.paused)}</div>
    <div class="srow"><div><b>Alert me about critical leaks</b><small>A desktop notification when a password or card number goes to another company.</small></div>${sw('notifyCritical', st.notifyCritical)}</div>
    <div class="srow"><div><b>Keep history for</b><small>Older sites are removed automatically.</small></div><select class="field" data-set="retentionDays">${[7, 30, 90, 365].map(d => `<option value="${d}" ${st.retentionDays === d ? 'selected' : ''}>${d} days</option>`).join('')}</select></div>
    ${st.ignore.length ? `<div class="srow"><div><b>Sites not monitored</b><div class="chips" style="margin-top:6px">${st.ignore.map(k => `<button class="chip" data-act="rm-ignore" data-k="${esc(k)}" title="Monitor again">${esc(k)} ✕</button>`).join('')}</div></div></div>` : ''}</section>
  <section class="card"><h3>My identifiers</h3><p class="sub">DataTrace looks for these (and their MD5, SHA-1 and SHA-256 hashes) inside outgoing requests. They stay in this browser and are never uploaded.</p>
    <div class="srow"><div><b>Learn from forms I fill in</b><small>Picks up emails, phone numbers, names and addresses you type. Passwords are never read.</small></div>${sw('autoLearn', st.autoLearn)}</div>
    ${ids || '<p class="muted" style="margin:8px 0">Nothing saved yet.</p>'}
    <div class="addrow"><select class="field" id="id-kind">${idLists.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><input class="field" id="id-val" placeholder="Value to look for" autocomplete="off"><button class="btn primary" data-act="add-id">Add</button></div>
    ${ids ? '<div class="actions"><button class="btn danger sm" data-act="forget-ids">Forget all identifiers</button></div>' : ''}</section>
  <section class="card"><h3>Assistant</h3><p class="sub">Explains what is important and what is noise. It always works offline; the options below make it smarter.</p>
    <div class="srow"><div><b>Engine</b><small>Auto tries Chrome's on-device AI first, then Gemini if you added a key, otherwise the built-in rules.</small></div>
      <select class="field" id="ai-provider">${[['auto', 'Auto'], ['chrome', 'On-device Chrome AI'], ['gemini', 'Gemini free tier'], ['offline', 'Built-in rules only']].map(([v, l]) => `<option value="${v}" ${S.ai.provider === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="srow"><div><b>On-device model</b><small id="chrome-status">Checking…</small></div><button class="btn" data-act="dl-model">Download model</button></div>
    <div class="srow"><div><b>Gemini API key</b><small>Optional. Create a free key at aistudio.google.com/apikey. It stays in this browser. Only site names, company names, grades and finding titles are sent, never emails, locations, passwords or page content.${S.ai.geminiKey ? ` Connected${S.ai.geminiModel ? ' using ' + esc(S.ai.geminiModel) : ''}.` : ''}</small></div></div>
    <div class="addrow"><input class="field" id="ai-key" type="password" placeholder="${S.ai.geminiKey ? 'Key saved (enter a new one to replace)' : 'Paste your Gemini API key'}" autocomplete="off"><button class="btn primary" data-act="save-key">Save and test</button>${S.ai.geminiKey ? '<button class="btn" data-act="clear-key">Remove</button>' : ''}</div>
    <details class="fold" style="margin-top:12px"><summary>Preview exactly what a cloud engine would receive</summary><pre class="preview">${esc(systemPrompt(LIST, 40))}</pre></details></section>
  <section class="card"><h3>Appearance</h3><div class="srow"><div><b>Theme</b></div><select class="field" data-set="theme">${[['auto', 'Match system'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<option value="${v}" ${st.theme === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></section>
  <section class="card"><h3>Your data</h3><p class="sub" id="bytes">Calculating size…</p>
    <div class="actions"><button class="btn" data-act="export-json">Export JSON</button><button class="btn" data-act="export-csv">Export CSV</button><button class="btn" data-act="export-report">Download report</button>
      <button class="btn" data-act="seed">Load sample data</button><button class="btn" data-act="del-tracking">Delete tracking cookies</button><button class="btn danger" data-act="clear-all">Delete everything</button></div></section>
  <section class="card"><h3>How your privacy is handled</h3><p class="muted" style="margin:0">DataTrace makes no network requests of its own and has no account, server or analytics. Detection runs inside your browser and only masked samples (for example <span class="mono">Hyd•••</span>) are logged. Delete all data at any time above.</p></section></div>`;
}

const VIEWS = { overview, sites, companies, activity, device, assistant: assistantView, settings: settingsView };

// ---------- drawer ----------
function drawerTabs() { return [['summary', 'Summary'], ['data', 'Data'], ['trackers', 'Trackers'], ['cookies', 'Cookies'], ['device', 'Device'], ['security', 'Security']]; }

function renderDrawer() {
  const d = $('#drawer'), scrim = $('#scrim');
  const s = S.siteKey && S.db.sites[S.siteKey];
  d.classList.toggle('open', !!S.siteKey); scrim.classList.toggle('on', !!S.siteKey);
  d.setAttribute('aria-hidden', S.siteKey ? 'false' : 'true');
  if (!S.siteKey) return;
  if (!s) { d.innerHTML = `<div class="d-head"><div><h2>${esc(S.siteKey)}</h2><p>No data recorded for this site yet.</p></div><button class="x" data-act="close" aria-label="Close">×</button></div>`; return; }
  const sc = computeScore(s), alerts = deriveAlerts(s);
  const tab = { summary: dSummary, data: dData, trackers: dTrackers, cookies: dCookies, device: dDevice, security: dSecurity }[S.tab];
  d.innerHTML = `<div class="d-head">${ring(sc.score, GRADE_COLORS[sc.grade], 64, 7)}<div><h2>${esc(s.key)}</h2><p>${s.visits} ${plural(s.visits, 'visit')} · first seen ${ago(s.firstSeen)} · last ${ago(s.lastSeen)}</p></div><button class="x" data-act="close" aria-label="Close">×</button></div>
    <div class="tabs" role="tablist">${drawerTabs().map(([k, l]) => `<button class="tab ${k === S.tab ? 'on' : ''}" role="tab" data-tab="${k}">${l}</button>`).join('')}</div>
    <div class="d-body">${tab(s, sc, alerts)}</div>`;
}

const missingHeaders = h => h ? ['csp', 'hsts', 'xcto', 'xfo'].filter(k => !h[k]).length : null;

function dSummary(s, sc, alerts) {
  const allowed = S.settings.allowlist.includes(s.key);
  const vt = visibleTrackers(s), cookies = Object.values(s.cookies || {}), trackingC = cookies.filter(c => c.tracking).length;
  const miss = missingHeaders(s.headers), blocked = s.req.blocked || 0;
  return `<h4>What stood out</h4>${alerts.length ? alerts.map(a => attn(a)).join('') : '<p class="muted">Nothing notable recorded.</p>'}
  <h4>At a glance</h4><dl class="kv"><dt>Tracking companies</dt><dd>${new Set(vt.map(([, t]) => t.company)).size}</dd>
    <dt>Cookies</dt><dd>${cookies.length} total, ${trackingC} recognised as tracking</dd>
    ${miss !== null ? `<dt>Security</dt><dd>${miss === 0 ? 'All 4 key protections present' : `${miss} of 4 key protections missing`}</dd>` : ''}
    ${blocked ? `<dt>Blocked</dt><dd>${blocked} ${plural(blocked, 'request')}</dd>` : ''}</dl>
  <h4>Why the score is ${sc.score}</h4>${sc.factors.map(f => `<div class="factor"><div>${esc(f.label)}<small>${esc(f.detail)}</small></div><span class="d ${f.delta > 0 ? 'pos' : ''}">${f.delta > 0 ? '+' : ''}${f.delta}</span></div>`).join('') || '<p class="muted">No deductions.</p>'}
  <h4>Actions</h4><div class="actions">
    <button class="btn primary" data-act="ask-site">Ask the assistant</button>
    <button class="btn" data-act="clear-site">Clear cookies and site data</button>
    ${S.settings.blockTrackers ? `<button class="btn" data-act="toggle-allow">${allowed ? 'Block trackers here again' : 'Allow trackers here'}</button>` : ''}
    <button class="btn" data-act="ignore-site">Stop monitoring</button><button class="btn danger" data-act="delete-site">Delete records</button>
    ${s.consent?.policy ? `<a class="btn" href="${esc(s.consent.policy)}" target="_blank" rel="noopener noreferrer">Privacy policy</a>` : ''}</div>`;
}

function piiBox(s, [t, r]) {
  const via = { url: 'In the web address', body: 'In the request body', permission: 'From a browser permission you granted' };
  return `<div class="piibox"><header><span>${piiChip(t, thirdPartyRecipients(s, t).length > 0)} <span class="mono">${esc(r.sample || '')}</span></span><span class="muted num">${ago(r.last)}</span></header>
    <dl class="kv"><dt>How it was found</dt><dd>${Object.keys(r.via).map(v => via[v] || v).join(', ')}</dd>${Object.keys(r.fields || {}).length ? `<dt>Field names</dt><dd class="mono">${Object.keys(r.fields).map(esc).join(', ')}</dd>` : ''}</dl>
    <table class="mini"><thead><tr><th>Sent to</th><th>Who</th></tr></thead><tbody>${Object.entries(r.to).map(([dom, v]) => `<tr><td>${esc(dom)}</td><td>${v.third ? `<span class="no">Another company${v.company ? ' · ' + esc(v.company) : ''}</span>` : 'This site'}</td></tr>`).join('')}</tbody></table></div>`;
}

function dData(s) {
  const all = Object.entries(s.pii);
  if (!all.length) return '<p class="muted">No personal data was seen leaving the browser on this site. Save your email, phone or address under Settings, My identifiers, so DataTrace can recognise them.</p>';
  const third = all.filter(([t]) => !MINOR_PII.has(t) && thirdPartyRecipients(s, t).length).sort((a, b) => PII[b[0]].sev - PII[a[0]].sev);
  const minor = all.filter(([t]) => MINOR_PII.has(t));
  const first = all.filter(([t]) => !MINOR_PII.has(t) && !thirdPartyRecipients(s, t).length);
  return `<h4>Shared with other companies</h4>${third.length ? third.map(x => piiBox(s, x)).join('') : '<p class="muted">Nothing personal was seen going to other companies.</p>'}
    ${minor.length ? `<details class="fold"><summary>Low-risk identifiers (${minor.length})<span class="muted">tracking ID, IP address, device ID</span></summary>${minor.map(x => piiBox(s, x)).join('')}</details>` : ''}
    ${first.length ? `<details class="fold"><summary>Sent to this site itself (${first.length})<span class="muted">expected</span></summary>${first.map(x => piiBox(s, x)).join('')}</details>` : ''}`;
}

function dTrackers(s) {
  const t = visibleTrackers(s).sort((a, b) => b[1].n - a[1].n);
  if (!t.length) return '<p class="muted">No known trackers were contacted.</p>';
  return `<table class="mini"><thead><tr><th>Company</th><th>Purpose</th><th>Received</th></tr></thead><tbody>${t.map(([d, x]) => `<tr><td><b>${esc(x.company)}</b><br><span class="muted">${esc(d)}</span>${x.blocked ? '<br><span class="ok">Blocked</span>' : ''}</td><td>${catChip(x.category)}</td><td>${Object.keys(x.sent || {}).map(k => piiChip(k, true)).join(' ') || '<span class="muted">Nothing seen</span>'}</td></tr>`).join('')}</tbody></table>`;
}

function dCookies(s) {
  const c = Object.values(s.cookies || {}).sort((a, b) => (b.tracking - a.tracking) || a.domain.localeCompare(b.domain));
  if (!c.length) return '<p class="muted">No cookies were recorded for this site.</p>';
  const tr = c.filter(x => x.tracking).length;
  return `<p class="muted" style="margin-top:0">${c.length} cookies, ${tr} recognised as tracking.</p><table class="mini"><thead><tr><th>Cookie</th><th>Purpose</th><th>Set by</th></tr></thead><tbody>${c.map(x => `<tr><td class="mono">${esc(x.name.slice(0, 28))}</td><td>${x.tracking ? catChip(x.cat) : '<span class="muted">Unclassified</span>'}</td><td>${x.third ? 'Another company' : 'This site'}</td></tr>`).join('')}</tbody></table>`;
}

function dDevice(s) {
  const f = Object.entries(s.fp || {}).filter(([a]) => API_META[a] && !HIDDEN_APIS.has(a)).sort((a, b) => API_META[b[0]].sev - API_META[a[0]].sev);
  return `${f.length ? f.map(([api, r]) => `<div class="factor"><div><b>${esc(API_META[api].label)}</b><small>${esc(API_META[api].desc)}</small><small>By ${Object.keys(r.by || {}).map(esc).join(', ') || 'the site'}${r.meta ? ' · ' + esc(r.meta) : ''}</small></div></div>`).join('') : '<p class="muted">No fingerprinting or sensor use worth flagging.</p>'}
  ${Object.keys(s.perms || {}).length ? `<h4>Permissions</h4>${Object.entries(s.perms).map(([p, v]) => `<div class="factor"><div>${esc(p)}</div><span class="${v.result === 'granted' ? 'no' : 'ok'}">${esc(v.result)}</span></div>`).join('')}` : ''}`;
}

function dSecurity(s) {
  const h = s.headers, c = s.consent, f = s.forms, miss = missingHeaders(h);
  const yn = v => v ? '<span class="ok">Present</span>' : '<span class="no">Missing</span>';
  return `<h4>Connection</h4><dl class="kv"><dt>Encryption</dt><dd>${s.https === false ? '<span class="no">Not encrypted (HTTP)</span>' : '<span class="ok">HTTPS</span>'}</dd>
    ${h ? `<dt>Protections</dt><dd>${4 - miss} of 4 present</dd>` : ''}</dl>
    ${h ? `<details class="fold"><summary>Protection details<span class="muted">headers</span></summary><dl class="kv"><dt>Content-Security-Policy</dt><dd>${yn(h.csp)}</dd><dt>Strict-Transport-Security</dt><dd>${yn(h.hsts)}</dd><dt>X-Content-Type-Options</dt><dd>${yn(h.xcto)}</dd><dt>Clickjacking protection</dt><dd>${yn(h.xfo)}</dd><dt>Referrer-Policy</dt><dd>${h.referrer ? esc(h.referrer) : '<span class="muted">Not set</span>'}</dd><dt>Permissions-Policy</dt><dd>${yn(h.permissions)}</dd></dl></details>` : ''}
  <h4>Consent</h4><dl class="kv"><dt>Cookie banner</dt><dd>${c?.banner ? 'Detected' + (c.cmp ? ' (' + esc(c.cmp) + ')' : '') : 'Not detected'}</dd>
    ${c?.banner ? `<dt>One-click reject</dt><dd>${c.hasReject ? '<span class="ok">Yes</span>' : '<span class="no">No</span>'}</dd>` : ''}
    <dt>Global Privacy Control</dt><dd>${S.settings.sendGPC ? 'You send it' : 'Not sent'}${c?.gpcChecked ? ' · this site checks for it' : ''}</dd></dl>
  ${f ? `<h4>Forms</h4><dl class="kv"><dt>Collects</dt><dd>${Object.keys(f.fields).map(k => piiChip(k, false)).join(' ') || '—'}</dd>${f.insecure || f.pageHttp ? '<dt>Submission</dt><dd><span class="no">Over HTTP</span></dd>' : ''}${f.thirdParty.length ? `<dt>Posts to</dt><dd>${f.thirdParty.map(esc).join(', ')}</dd>` : ''}</dl>` : ''}`;
}

// ---------- chrome around the view ----------
function renderNav() {
  const hot = LIST.filter(x => x.alerts.some(a => a.sev >= 3)).length;
  $('#nav').innerHTML = NAV.map(([k, l]) => `<button class="nav-item ${k === S.route ? 'active' : ''}" data-nav="${k}" ${k === S.route ? 'aria-current="page"' : ''}>${l}${k === 'sites' && hot ? `<span class="n">${hot}</span>` : ''}</button>`).join('');
  const st = S.settings;
  $('#status').className = 'status' + (st.paused ? ' off' : '');
  $('#status').innerHTML = `<i></i>${st.paused ? 'Paused' : st.blockTrackers ? 'Watching and blocking' : 'Watching'}`;
  $('#range').style.display = S.route === 'assistant' || S.route === 'settings' ? 'none' : '';
  $('#range').innerHTML = Object.keys(RANGES).map(k => `<button class="${k === S.range ? 'on' : ''}" data-range="${k}">${{ '24h': '24 hours', '7d': '7 days', '30d': '30 days', all: 'All' }[k]}</button>`).join('');
}

let rendering = false, again = false;
async function render() {
  if (rendering) { again = true; return; }
  rendering = true;
  try {
    LIST = buildList();
    renderNav();
    const view = $('#view'), ae = document.activeElement;
    const fid = ae && ae.id && view.contains(ae) ? ae.id : null, pos = fid && ae.selectionStart != null ? ae.selectionStart : null;
    const html = await VIEWS[S.route]();
    view.innerHTML = html;
    if (fid) { const el = document.getElementById(fid); if (el) { el.focus(); if (pos != null) try { el.setSelectionRange(pos, pos); } catch { /* not a text field */ } } }
    $('#title').textContent = NAV.find(n => n[0] === S.route)[1];
    renderDrawer();
    if (S.route === 'assistant') { const lg = $('#chat-log'); if (lg) lg.scrollTop = lg.scrollHeight; }
    if (S.route === 'settings') chromeStatus().then(st => { const el = $('#chrome-status'); if (el) el.textContent = { available: 'Ready. Runs on your computer, nothing is sent anywhere.', downloadable: 'Supported. Click Download (a few GB, one time).', downloading: 'Downloading…', unavailable: 'Not supported on this computer (it needs about 16 GB RAM and 22 GB free disk).', missing: 'Not available in this browser. Chrome 138 or newer on desktop is required.' }[st] || st; });
    if (S.route === 'settings') chrome.storage.local.getBytesInUse(null).then(b => { const el = $('#bytes'); if (el) el.textContent = `Using ${(b / 1048576).toFixed(2)} MB on this computer. ${Object.keys(S.db.sites).length} sites, ${S.db.events.length} events.`; });
  } finally { rendering = false; if (again) { again = false; render(); } }
}

function parseHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('site=')) { S.siteKey = h.slice(5); S.tab = 'summary'; }
  else if (VIEWS[h]) { S.route = h; S.siteKey = null; }
}

// ---------- events ----------
const typing = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' && a.type !== 'checkbox' || a.tagName === 'TEXTAREA'); };
let pending = false;
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local') return;
  if (typing() && S.route !== 'sites' && S.route !== 'activity' && S.route !== 'companies' && S.route !== 'cookies') { pending = true; return; }
  clearTimeout(onChange.t); onChange.t = setTimeout(load, 500);
});
const onChange = () => {};
addEventListener('focusout', () => { if (pending) { pending = false; setTimeout(load, 100); } });
addEventListener('hashchange', () => { parseHash(); render(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.siteKey) { S.siteKey = null; renderDrawer(); } if (e.key === 'Enter' && e.target.closest?.('.mx-col')) openSite(e.target.closest('.mx-col').dataset.site); });

function openSite(key) { S.siteKey = key; S.tab = 'summary'; renderDrawer(); }

document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'q') S.q = e.target.value; else if (id === 'coq') S.coQ = e.target.value; else if (id === 'actq') { S.actQ = e.target.value; S.actLimit = 150; } else return;
  render();
});

document.addEventListener('change', async e => {
  const t = e.target, id = t.id;
  if (id === 'f-filter') S.filter = t.value; else if (id === 'f-sort') S.sort = t.value; else if (id === 'f-act') { S.actFilter = t.value; S.actLimit = 150; } else if (id === 'actminor') S.actMinor = t.checked;
  else if (id === 'ai-provider') { S.ai = { ...S.ai, provider: t.value }; await chrome.storage.local.set({ [AI_KEY]: S.ai }); return render(); }
  else if (t.dataset.set) { const k = t.dataset.set; return setSettings({ [k]: t.type === 'checkbox' ? t.checked : k === 'retentionDays' ? +t.value : t.value }); }
  else if (t.dataset.cat) { const set = new Set(S.settings.blockCategories); t.checked ? set.add(t.dataset.cat) : set.delete(t.dataset.cat); await setSettings({ blockCategories: [...set] }); return; }
  else return;
  render();
});

document.addEventListener('submit', e => {
  if (e.target.id === 'chat-form') { e.preventDefault(); const i = $('#chat-q'); const q = i.value; i.value = ''; sendChat(q); }
});

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act],[data-nav],[data-site],[data-tab],[data-range]');
  if (!el) { if (e.target.id === 'scrim') { S.siteKey = null; renderDrawer(); } return; }
  const d = el.dataset;
  if (d.act) return act(d.act, el);
  if (d.nav) { location.hash = d.nav; return; }
  if (d.range) { S.range = d.range; return render(); }
  if (d.tab) { S.tab = d.tab; return renderDrawer(); }
  if (d.site) return openSite(d.site);
});
$('#scrim').addEventListener('click', () => { S.siteKey = null; renderDrawer(); });

async function act(name, el) {
  const key = S.siteKey;
  switch (name) {
    case 'close': S.siteKey = null; renderDrawer(); return;
    case 'dismiss': S.dismissed = true; history.replaceState(null, '', '#overview'); return render();
    case 'more': S.actLimit += 150; return render();
    case 'seed': await ui('ui:seedDemo'); toast('Sample data loaded'); return load();
    case 'clear-all': if (confirm('Delete all recorded history? Your settings are kept.')) { await ui('ui:clearAll'); toast('History deleted'); load(); } return;
    case 'delete-site': if (confirm(`Delete everything recorded about ${key}?`)) { await ui('ui:deleteSite', { key }); S.siteKey = null; toast('Records deleted'); load(); } return;
    case 'ignore-site': await ui('ui:deleteSite', { key }); S.siteKey = null; return setSettings({ ignore: [...new Set([...S.settings.ignore, key])] }).then(() => toast('No longer monitored'));
    case 'clear-site': if (confirm(`Remove cookies and stored data for ${key}? You will be signed out of it.`)) { const r = await ui('ui:clearSiteData', { key }); toast(`Cleared ${r?.removed ?? 0} cookies and stored data`); } return;
    case 'toggle-allow': { const a = S.settings.allowlist; return setSettings({ allowlist: a.includes(key) ? a.filter(x => x !== key) : [...a, key] }); }
    case 'rm-allow': return setSettings({ allowlist: S.settings.allowlist.filter(x => x !== el.dataset.k) });
    case 'rm-ignore': return setSettings({ ignore: S.settings.ignore.filter(x => x !== el.dataset.k) });
    case 'add-id': {
      const v = $('#id-val').value.trim(), k = $('#id-kind').value; if (v.length < 3) return toast('Enter a value of at least 3 characters');
      const p = { ...S.profile, [k]: [v, ...(S.profile[k] || [])].slice(0, 6) }; await chrome.storage.local.set({ dt_profile: p }); toast('Saved'); return load();
    }
    case 'rm-id': { const p = { ...S.profile }; p[el.dataset.k] = p[el.dataset.k].filter((_, i) => i !== +el.dataset.i); await chrome.storage.local.set({ dt_profile: p }); return load(); }
    case 'forget-ids': await ui('ui:forgetProfile'); toast('Identifiers removed'); return load();
    case 'ask-site': { const k = S.siteKey; S.siteKey = null; location.hash = 'assistant'; return sendChat(`Why does ${k} have this grade and what matters most there?`); }
    case 'suggest': return sendChat(el.dataset.q);
    case 'chat-clear': S.chat = []; return render();
    case 'dl-model': { const b = el; b.disabled = true; try { await downloadChromeModel(p => { const st = $('#chrome-status'); if (st) st.textContent = `Downloading… ${Math.round(p * 100)}%`; }); toast('On-device model ready'); } catch (err) { toast('Could not download: ' + String(err.message || err).slice(0, 70)); } b.disabled = false; return render(); }
    case 'save-key': {
      const key = ($('#ai-key').value || '').trim(); if (!key) return toast('Paste a key first');
      if (!confirm('To answer, DataTrace will send your question plus a short summary of your findings (site names, company names, grades, finding titles) to Google. It never sends emails, locations, passwords or page content. Continue?')) return;
      try { toast('Testing…'); const model = await testGemini(key); S.ai = { ...S.ai, geminiKey: key, geminiModel: model, geminiConsent: true, provider: S.ai.provider === 'offline' ? 'auto' : S.ai.provider }; await chrome.storage.local.set({ [AI_KEY]: S.ai }); toast('Connected using ' + model); }
      catch (err) { toast(String(err.message || err).slice(0, 90)); } return render();
    }
    case 'clear-key': S.ai = { ...S.ai, geminiKey: '', geminiModel: '', geminiConsent: false }; await chrome.storage.local.set({ [AI_KEY]: S.ai }); toast('Key removed'); return render();
    case 'del-cookie': await chrome.cookies.remove({ url: (el.dataset.secure === '1' ? 'https://' : 'http://') + el.dataset.domain.replace(/^\./, '') + el.dataset.path, name: el.dataset.name, storeId: el.dataset.store }); return render();
    case 'del-tracking': {
      if (!confirm('Delete every cookie recognised as tracking? Some sites may sign you out.')) return;
      let n = 0;
      for (const c of await chrome.cookies.getAll({})) if (classifyCookie({ name: c.name, domain: c.domain }).tracking) { await chrome.cookies.remove({ url: (c.secure ? 'https://' : 'http://') + c.domain.replace(/^\./, '') + c.path, name: c.name, storeId: c.storeId }).catch(() => {}); n++; }
      toast(`Deleted ${n} tracking cookies`); return render();
    }
    case 'export-json': download('datatrace-export.json', JSON.stringify({ exported: new Date().toISOString(), sites: S.db.sites, events: S.db.events }, null, 2), 'application/json'); return;
    case 'export-csv': download('datatrace-sites.csv', toCSV(buildAll()), 'text/csv'); return;
    case 'export-report': {
      const L = buildAll(), comp = companyIndex(L);
      download('datatrace-report.html', reportHTML(L, [[L.length, 'sites'], [comp.size, 'companies'], [L.filter(x => x.alerts.some(a => a.kind === 'pii')).length, 'shared personal data'], [S.db.blocked || 0, 'requests blocked']]), 'text/html'); return;
    }
  }
}
const buildAll = () => Object.values(S.db.sites).map(s => ({ s, sc: computeScore(s), alerts: deriveAlerts(s) }));

parseHash();
load();
