import { esc, ago } from '../shared/util.js';
import { PII, GRADE_COLORS } from '../shared/meta.js';
import { thirdPartyRecipients } from '../shared/scoring.js';
import { MINOR_PII, visibleTrackers } from '../shared/tiers.js';

export function download(name, text, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const csvCell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

export function toCSV(list) {
  const head = ['site', 'score', 'grade', 'visits', 'last_seen', 'trackers', 'companies', 'personal_data_shared_with_third_parties', 'fingerprinting_methods', 'consent_banner', 'reject_button', 'https'];
  const rows = list.map(({ s, sc }) => {
    const shared = Object.keys(s.pii).filter(t => !MINOR_PII.has(t) && thirdPartyRecipients(s, t).length).map(t => PII[t]?.label || t);
    const companies = [...new Set(visibleTrackers(s).map(([, t]) => t.company))];
    const fp = Object.keys(s.fp).filter(a => ['canvas', 'webgl', 'audio', 'fonts', 'webrtc'].includes(a));
    return [s.key, sc.score, sc.grade, s.visits, new Date(s.lastSeen).toISOString(), visibleTrackers(s).length, companies.join('; '), shared.join('; '), fp.join('; '),
      s.consent?.banner ? 'yes' : 'no', s.consent?.banner ? (s.consent.hasReject ? 'yes' : 'no') : '', s.https === false ? 'no' : 'yes'];
  });
  return [head, ...rows].map(r => r.map(csvCell).join(',')).join('\n');
}

export function reportHTML(list, summary) {
  const rows = list.sort((a, b) => a.sc.score - b.sc.score).map(({ s, sc, alerts }) => `
    <tr><td><b>${esc(s.key)}</b><br><small>${ago(s.lastSeen)} · ${s.visits} visit${s.visits === 1 ? '' : 's'}</small></td>
    <td><span class="g" style="background:${GRADE_COLORS[sc.grade]}">${sc.grade}</span> ${sc.score}</td>
    <td>${visibleTrackers(s).length}</td>
    <td>${alerts.slice(0, 4).map(a => `<div>• ${esc(a.title)}</div>`).join('') || '<span class="m">Nothing notable</span>'}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>DataTrace privacy report</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:900px;margin:40px auto;padding:0 20px;color:#16213a}h1{font:600 30px Georgia,serif;margin:0 0 4px}
.m,small{color:#6b778c}table{border-collapse:collapse;width:100%;margin-top:20px}td,th{border-top:1px solid #dce1ea;padding:10px 8px;text-align:left;vertical-align:top}
.g{display:inline-block;color:#fff;border-radius:6px;padding:0 8px;font-weight:700}.k{display:flex;gap:28px;margin-top:18px}.k b{font:600 26px Georgia,serif;display:block}</style>
<h1>Privacy report</h1><p class="m">Generated ${new Date().toLocaleString()} by DataTrace. Based on activity recorded in this browser only.</p>
<div class="k">${summary.map(([v, l]) => `<div><b>${esc(v)}</b>${esc(l)}</div>`).join('')}</div>
<table><tr><th>Website</th><th>Score</th><th>Trackers</th><th>What stood out</th></tr>${rows}</table></html>`;
}
