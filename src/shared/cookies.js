import { lookupTracker } from './trackers.js';

// Well-known tracking cookie names -> [category, company]
const NAME_RULES = [
  [/^(_ga|_gid|_gat|__utm[a-z]|_gac_|_dc_gtm)/i, 'Analytics', 'Google'],
  [/^(_gcl_|__gads|__gpi|IDE$|DSID$|test_cookie$)/i, 'Advertising', 'Google'],
  [/^(_fbp|_fbc|fr$)/i, 'Advertising', 'Meta'],
  [/^(_uetsid|_uetvid|MUID$|ANONCHK|SRM_B)/i, 'Advertising', 'Microsoft'],
  [/^(_clck|_clsk|CLID$)/i, 'Session replay', 'Microsoft'],
  [/^(_hjSession|_hjSessionUser|_hjid|_hjAbsoluteSessionInProgress|_hjFirstSeen)/i, 'Session replay', 'Hotjar'],
  [/^(ajs_|amplitude_|mp_[a-f0-9]|mixpanel)/i, 'Analytics', null],
  [/^(__hstc|__hssc|__hssrc|hubspotutk|_hsq)/i, 'Customer data', 'HubSpot'],
  [/^(_ym_|_ymab)/i, 'Analytics', 'Yandex'],
  [/^(_pin_unauth|_pinterest_)/i, 'Advertising', 'Pinterest'],
  [/^(_ttp|_tt_|ttwid)/i, 'Advertising', 'TikTok'],
  [/^(_scid|sc_at|_sctr)/i, 'Advertising', 'Snap'],
  [/^_rdt_uuid/i, 'Advertising', 'Reddit'],
  [/^(personalization_id|guest_id)/i, 'Advertising', 'X (Twitter)'],
  [/^(cto_|uuid2$|anj$|IDSYNC|_cc_id)/i, 'Advertising', null],
  [/^(AMCV_|AMCVS_|s_cc$|s_sq$|s_vi$|s_fid$|demdex)/i, 'Analytics', 'Adobe'],
  [/^(_li_|li_sugr|lidc|bcookie|UserMatchHistory)/i, 'Advertising', 'LinkedIn'],
  [/^(_cq_|_lr_|_pk_)/i, 'Analytics', null]
];

/**
 * Classify a cookie. `domain` may start with a dot.
 * Returns { cat, company, tracking } — cat is a tracker category or 'Unclassified'.
 */
export function classifyCookie({ name, domain }) {
  const host = String(domain || '').replace(/^\./, '').toLowerCase();
  const tr = lookupTracker(host);
  for (const [re, cat, co] of NAME_RULES) {
    if (re.test(name || '')) return { cat, company: co || (tr && tr.company) || null, tracking: true };
  }
  if (tr) return { cat: tr.category, company: tr.company, tracking: true };
  return { cat: 'Unclassified', company: null, tracking: false };
}
