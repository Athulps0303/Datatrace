import { etld1, hostOf, esc, ago } from '../shared/util.js';
import { computeScore, deriveAlerts } from '../shared/scoring.js';
import { CATEGORIES, GRADE_COLORS, DEFAULT_SETTINGS, API_META } from '../shared/meta.js';
import { HIDDEN_APIS, visibleTrackers } from '../shared/tiers.js';

const app = document.getElementById('app');
let tab, key, db, settings;

async function load() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  key = tab && /^https?:/.test(tab.url || '') ? etld1(hostOf(tab.url)) : null;
  const st = await chrome.storage.local.get(['dt_db', 'dt_settings']);
  db = st.dt_db || { sites: {} };
  settings = { ...DEFAULT_SETTINGS, ...(st.dt_settings || {}) };
  applyTheme();
  render();
}

function applyTheme() {
  if (settings.theme === 'dark' || settings.theme === 'light') document.documentElement.dataset.theme = settings.theme;
}

const setSettings = async patch => {
  settings = { ...settings, ...patch };
  await chrome.storage.local.set({ dt_settings: settings });
  render();
};

function ring(score, color) {
  const r = 26, c = 2 * Math.PI * r, off = c * (1 - score / 100);
  return `<div class="ring"><svg viewBox="0 0 62 62"><circle cx="31" cy="31" r="${r}" fill="none" stroke="var(--line)" stroke-width="6"/><circle cx="31" cy="31" r="${r}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/></svg><b>${score}</b></div>`;
}

function lead(s, alerts) {
  const nT = new Set(visibleTrackers(s).map(([, t]) => t.company)).size;
  const shared = alerts.filter(a => a.kind === 'pii').length;
  if (!nT && !shared) return 'No trackers seen on this site so far.';
  const t = `${nT} ${nT === 1 ? 'company is' : 'companies are'} tracking you here.`;
  return shared ? `${t} ${shared} kind${shared > 1 ? 's' : ''} of your personal data ${shared > 1 ? 'were' : 'was'} passed on.` : `${t} No personal data was seen going to them.`;
}

function render() {
  if (!key) {
    app.innerHTML = `<div class="empty"><h1>Nothing to inspect here</h1><p>DataTrace works on regular web pages. Open a website, then click the icon again.</p><button class="btn primary" id="open">Open dashboard</button></div>`;
    document.getElementById('open').onclick = openDash;
    return;
  }
  const s = db.sites[key];
  if (!s) {
    app.innerHTML = `<div class="top"><div class="site"><h1>${esc(key)}</h1><p>${settings.ignore.includes(key) ? 'Monitoring is off for this site' : 'Nothing recorded yet. Reload the page to start.'}</p></div></div>${footer()}`;
    bind(); return;
  }
  const { score, grade } = computeScore(s);
  const alerts = deriveAlerts(s);
  const byCo = {};
  for (const [, t] of visibleTrackers(s)) { const c = byCo[t.company] ||= { company: t.company, category: t.category, n: 0, blocked: 0 }; c.n += t.n; c.blocked += t.blocked || 0; }
  const trackers = Object.values(byCo).sort((a, b) => b.n - a.n).map(c => [c.company, c]);
  const fp = Object.keys(s.fp).filter(a => API_META[a]?.group === 'Fingerprinting' && !HIDDEN_APIS.has(a)).length;
  const tc = Object.values(s.cookies).filter(c => c.tracking).length;
  const allowed = settings.allowlist.includes(key);

  app.innerHTML = `
    <div class="top">
      <div class="site"><h1>${esc(key)}</h1><p>${s.visits} visit${s.visits === 1 ? '' : 's'} · last ${ago(s.lastSeen)}</p></div>
      ${ring(score, GRADE_COLORS[grade])}
    </div>
    <p class="lead">${lead(s, alerts)}</p>
    <div class="stats">
      <div><b class="num">${trackers.length}</b><span>trackers</span></div>
      <div><b class="num">${s.req.blocked}</b><span>blocked</span></div>
      <div><b class="num">${fp}</b><span>fingerprint methods</span></div>
      <div><b class="num">${tc}</b><span>tracking cookies</span></div>
    </div>
    ${alerts.length ? `<section><h2>Worth knowing</h2>${alerts.slice(0, 3).map(a => `<div class="alert"><span class="dot" style="background:${a.sev >= 4 ? 'var(--bad)' : a.sev === 3 ? 'var(--warn)' : 'var(--ink-3)'}"></span><div>${esc(a.title)}${a.detail ? `<small>${esc(a.detail)}</small>` : ''}</div></div>`).join('')}</section>` : ''}
    ${trackers.length ? `<section><h2>Companies seen on this site</h2>${trackers.slice(0, 5).map(([d, t]) => `<div class="tr"><i style="background:${CATEGORIES[t.category]?.color || 'var(--ink-3)'}"></i><span>${esc(t.company)}</span><em>${esc(t.category)}${t.blocked ? ' · blocked' : ''}</em></div>`).join('')}${trackers.length > 5 ? `<div class="muted" style="font-size:12px;padding-top:2px">and ${trackers.length - 5} more in the dashboard</div>` : ''}</section>` : ''}
    <section>
      <div class="ctl"><div>Block trackers<small>On every site, until you allow one</small></div><label class="switch"><input type="checkbox" id="block" ${settings.blockTrackers ? 'checked' : ''} aria-label="Block trackers"><span></span></label></div>
      ${settings.blockTrackers ? `<div class="ctl"><div>Allow trackers on ${esc(key)}<small>Use this if the site stops working</small></div><label class="switch"><input type="checkbox" id="allow" ${allowed ? 'checked' : ''} aria-label="Allow trackers on this site"><span></span></label></div>` : ''}
      <div class="ctl"><div>Pause monitoring<small>Stop recording on all sites</small></div><label class="switch"><input type="checkbox" id="pause" ${settings.paused ? 'checked' : ''} aria-label="Pause monitoring"><span></span></label></div>
    </section>
    ${footer()}`;
  bind();
}

const footer = () => `<div class="foot"><button class="btn primary" id="open">Open dashboard</button>${key ? '<button class="btn" id="site">Site details</button>' : ''}</div>`;

function bind() {
  const $ = id => document.getElementById(id);
  if ($('open')) $('open').onclick = openDash;
  if ($('site')) $('site').onclick = () => openDash('#site=' + encodeURIComponent(key));
  if ($('block')) $('block').onchange = e => setSettings({ blockTrackers: e.target.checked });
  if ($('pause')) $('pause').onchange = e => setSettings({ paused: e.target.checked });
  if ($('allow')) $('allow').onchange = e => setSettings({ allowlist: e.target.checked ? [...new Set([...settings.allowlist, key])] : settings.allowlist.filter(x => x !== key) });
}

function openDash(hash) {
  const url = chrome.runtime.getURL('src/dashboard/dashboard.html') + (typeof hash === 'string' ? hash : '');
  chrome.tabs.create({ url });
  window.close();
}

chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch.dt_db || ch.dt_settings)) load(); });
load();
