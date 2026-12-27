// Tiny SVG chart helpers. No libraries: extension pages cannot load remote scripts.
import { esc } from '../shared/util.js';

export function ring(score, color, size = 96, stroke = 9) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, off = c * (1 - score / 100), m = size / 2;
  return `<div class="ring" style="width:${size}px;height:${size}px"><svg viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle cx="${m}" cy="${m}" r="${r}" fill="none" stroke="var(--line)" stroke-width="${stroke}"/>
    <circle cx="${m}" cy="${m}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/></svg>
    <b style="font-size:${Math.round(size * .32)}px">${score}</b></div>`;
}

/** Horizontal share bar as HTML. */
export const hbar = (pct, color) => `<span class="hbar"><span style="width:${Math.max(2, Math.min(100, pct))}%;background:${color}"></span></span>`;

export function donut(items, size = 150) {
  const total = items.reduce((a, i) => a + i.value, 0) || 1;
  const r = 52, c = 2 * Math.PI * r;
  let acc = 0;
  const segs = items.map(i => {
    const len = (i.value / total) * c;
    const s = `<circle cx="75" cy="75" r="${r}" fill="none" stroke="${i.color}" stroke-width="22" stroke-dasharray="${len.toFixed(2)} ${(c - len).toFixed(2)}" stroke-dashoffset="${(-acc).toFixed(2)}"><title>${esc(i.label)}: ${i.value}</title></circle>`;
    acc += len; return s;
  }).join('');
  return `<svg viewBox="0 0 150 150" width="${size}" height="${size}" role="img" aria-label="Trackers by category" style="transform:rotate(-90deg)">${segs}</svg>`;
}

/** Stacked bars. buckets: [{label, v:[low, medium, high]}] */
export function stackedBars(buckets, colors, h = 150) {
  const W = 560, pad = 22, bw = Math.max(8, Math.floor((W - 10) / buckets.length) - 6);
  const max = Math.max(1, ...buckets.map(b => b.v.reduce((a, c) => a + c, 0)));
  const bars = buckets.map((b, i) => {
    const x = 6 + i * (bw + 6); let y = h - pad;
    const total = b.v.reduce((a, c) => a + c, 0);
    const rects = b.v.map((val, k) => {
      const hh = (val / max) * (h - pad - 8); y -= hh;
      return hh > 0 ? `<rect x="${x}" y="${y.toFixed(1)}" width="${bw}" height="${hh.toFixed(1)}" fill="${colors[k]}" rx="2"/>` : '';
    }).join('');
    const lab = (i % Math.ceil(buckets.length / 7) === 0) ? `<text x="${x + bw / 2}" y="${h - 6}" text-anchor="middle" class="ax">${esc(b.label)}</text>` : '';
    return `<g><title>${esc(b.label)}: ${total} event${total === 1 ? '' : 's'}</title>${rects}${lab}</g>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${h}" width="100%" role="img" aria-label="Events per day">${bars}</svg>`;
}

/**
 * Reach matrix: which companies were seen on which of your sites.
 * rows: [{label, color, sites:Set, count}]  cols: [{key, label}]
 */
export function reachMatrix(rows, cols) {
  const cell = cols.length > 10 ? 40 : 52, labelW = 190, head = 112, rowH = 34;
  const W = labelW + cols.length * cell + 80, H = head + rows.length * rowH + 8;
  const stripes = rows.map((r, i) => i % 2 === 0 ? `<rect x="0" y="${head + i * rowH}" width="${W}" height="${rowH}" class="mx-stripe"/>` : '').join('');
  const heads = cols.map((c, j) => {
    const x = labelW + j * cell + cell / 2;
    return `<g class="mx-col" data-site="${esc(c.key)}" tabindex="0" role="button" aria-label="Open ${esc(c.key)}"><title>${esc(c.key)}</title><text transform="translate(${x + 4},${head - 8}) rotate(-52)" class="mx-head">${esc(c.label.length > 17 ? c.label.slice(0, 16) + '…' : c.label)}</text></g>`;
  }).join('');
  const body = rows.map((r, i) => {
    const y = head + i * rowH + rowH / 2;
    const dots = cols.map((c, j) => {
      const x = labelW + j * cell + cell / 2;
      return r.sites.has(c.key)
        ? `<circle cx="${x}" cy="${y}" r="9" fill="${r.color}"><title>${esc(r.label)} on ${esc(c.key)}</title></circle>`
        : `<circle cx="${x}" cy="${y}" r="2.5" class="mx-empty"/>`;
    }).join('');
    const lab = r.label.length > 22 ? r.label.slice(0, 21) + '…' : r.label;
    return `<g><text x="12" y="${y + 4}" class="mx-label">${esc(lab)}</text><text x="${labelW - 12}" y="${y + 4}" text-anchor="end" class="mx-count">${r.count}/${cols.length}</text>${dots}</g>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Which companies tracked you on which sites">${stripes}${heads}${body}</svg>`;
}
