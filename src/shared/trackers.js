// Built-in tracker list, grouped by company and category.
// It is intentionally compact. For wider coverage, extend GROUPS or merge in the
// DuckDuckGo Tracker Radar / EasyPrivacy lists (see README).

const GROUPS = {
  'Google': {
    'Analytics': ['google-analytics.com', 'analytics.google.com', 'app-measurement.com', 'ssl.google-analytics.com'],
    'Advertising': ['doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'adservice.google.com', '2mdn.net', 'admob.com', 'googleads.g.doubleclick.net'],
    'Tag manager': ['googletagmanager.com', 'googletagservices.com']
  },
  'Meta': {
    'Advertising': ['facebook.net', 'pixel.facebook.com', 'an.facebook.com']
  },
  'Microsoft': {
    'Advertising': ['bat.bing.com', 'c.bing.com', 'ads.microsoft.com'],
    'Session replay': ['clarity.ms']
  },
  'LinkedIn': { 'Advertising': ['px.ads.linkedin.com', 'snap.licdn.com', 'ads.linkedin.com'] },
  'Amazon': { 'Advertising': ['amazon-adsystem.com', 'assoc-amazon.com'] },
  'X (Twitter)': {
    'Advertising': ['ads-twitter.com', 'static.ads-twitter.com', 'ads-api.twitter.com'],
    'Social': ['platform.twitter.com', 'syndication.twitter.com']
  },
  'TikTok': { 'Advertising': ['analytics.tiktok.com', 'business-api.tiktok.com', 'ads.tiktok.com'] },
  'Snap': { 'Advertising': ['sc-static.net', 'tr.snapchat.com', 'snapads.com'] },
  'Pinterest': { 'Advertising': ['ct.pinterest.com', 'analytics.pinterest.com', 'log.pinterest.com'] },
  'Reddit': { 'Advertising': ['alb.reddit.com', 'events.reddit.com', 'pixel-config.reddit.com'] },
  'Adobe': {
    'Analytics': ['omtrdc.net', '2o7.net', 'demdex.net'],
    'Advertising': ['everesttech.net'],
    'Tag manager': ['adobedtm.com']
  },
  'Oracle': {
    'Data broker': ['bluekai.com', 'addthis.com'],
    'Advertising': ['moatads.com']
  },
  'Salesforce': { 'Data broker': ['krxd.net'], 'Customer data': ['pardot.com', 'exacttarget.com'] },
  'LiveRamp': { 'Data broker': ['rlcdn.com', 'liveramp.com', 'pippio.com'] },
  'Neustar': { 'Data broker': ['agkn.com'] },
  'Lotame': { 'Data broker': ['crwdcntrl.net', 'lotame.com'] },
  'eXelate (Nielsen)': { 'Data broker': ['exelator.com'] },
  'Eyeota': { 'Data broker': ['eyeota.net'] },
  'Tapad': { 'Data broker': ['tapad.com'] },
  'ID5': { 'Data broker': ['id5-sync.com'] },
  'Permutive': { 'Data broker': ['permutive.com'] },
  'Criteo': { 'Advertising': ['criteo.com', 'criteo.net'] },
  'Taboola': { 'Advertising': ['taboola.com', 'taboolasyndication.com'] },
  'Outbrain': { 'Advertising': ['outbrain.com', 'zemanta.com'] },
  'Xandr': { 'Advertising': ['adnxs.com', 'adnxs-simple.com'] },
  'Magnite': { 'Advertising': ['rubiconproject.com', 'magnite.com'] },
  'PubMatic': { 'Advertising': ['pubmatic.com'] },
  'OpenX': { 'Advertising': ['openx.net', 'openx.com'] },
  'Index Exchange': { 'Advertising': ['casalemedia.com', 'indexww.com'] },
  'The Trade Desk': { 'Advertising': ['adsrvr.org'] },
  'Other ad networks': {
    'Advertising': ['bidswitch.net', '3lift.com', 'sharethrough.com', 'smartadserver.com', 'media.net', 'yieldmo.com',
      'teads.tv', 'adform.net', 'mathtag.com', 'serving-sys.com', 'revcontent.com', 'mgid.com', 'adroll.com',
      'sovrn.com', 'lijit.com', 'contextweb.com', 'adhigh.net', 'smaato.net', 'inmobi.com', 'unity3d.com']
  },
  'Comscore': { 'Analytics': ['scorecardresearch.com'] },
  'Nielsen': { 'Analytics': ['imrworldwide.com'] },
  'Quantcast': { 'Analytics': ['quantserve.com', 'quantcount.com'] },
  'Integral Ad Science': { 'Analytics': ['adsafeprotected.com'] },
  'DoubleVerify': { 'Analytics': ['doubleverify.com'] },
  'Hotjar': { 'Session replay': ['hotjar.com', 'hotjar.io'] },
  'FullStory': { 'Session replay': ['fullstory.com'] },
  'LogRocket': { 'Session replay': ['logrocket.com', 'lr-ingest.io', 'logr-ingest.com'] },
  'Mouseflow': { 'Session replay': ['mouseflow.com'] },
  'Smartlook': { 'Session replay': ['smartlook.com', 'smartlook.cloud'] },
  'Lucky Orange': { 'Session replay': ['luckyorange.com', 'luckyorange.net'] },
  'Crazy Egg': { 'Session replay': ['crazyegg.com'] },
  'Inspectlet': { 'Session replay': ['inspectlet.com'] },
  'Contentsquare': { 'Session replay': ['contentsquare.net', 'contentsquare.com'] },
  'Mixpanel': { 'Analytics': ['mixpanel.com', 'mxpnl.com'] },
  'Amplitude': { 'Analytics': ['amplitude.com'] },
  'Segment': { 'Customer data': ['segment.io', 'segment.com'] },
  'Heap': { 'Analytics': ['heap.io', 'heapanalytics.com'] },
  'New Relic': { 'Analytics': ['newrelic.com', 'nr-data.net'] },
  'Optimizely': { 'Analytics': ['optimizely.com'] },
  'VWO': { 'Analytics': ['visualwebsiteoptimizer.com', 'vwo.com'] },
  'Chartbeat': { 'Analytics': ['chartbeat.com', 'chartbeat.net'] },
  'Parse.ly': { 'Analytics': ['parsely.com', 'parse.ly'] },
  'Yandex': { 'Analytics': ['mc.yandex.ru', 'mc.yandex.com'] },
  'HubSpot': { 'Customer data': ['hs-analytics.net', 'hsadspixel.net', 'hs-banner.com', 'hs-scripts.com', 'hsforms.com', 'usemessages.com'] },
  'Marketo': { 'Customer data': ['marketo.net', 'mktoresp.com'] },
  'Intercom': { 'Customer data': ['intercom.io', 'intercomcdn.com'] },
  'CleverTap': { 'Customer data': ['clevertap.com', 'clevertap-prod.com', 'wzrkt.com'] },
  'MoEngage': { 'Customer data': ['moengage.com'] },
  'WebEngage': { 'Customer data': ['webengage.com', 'webengage.co'] },
  'Netcore': { 'Customer data': ['netcoresmartech.com', 'netcore.in', 'smartechclient.com'] },
  'Braze': { 'Customer data': ['braze.com', 'appboy.com'] },
  'OneSignal': { 'Customer data': ['onesignal.com'] },
  'Branch': { 'Analytics': ['branch.io', 'app.link'] },
  'AppsFlyer': { 'Analytics': ['appsflyer.com', 'onelink.me'] },
  'Adjust': { 'Analytics': ['adjust.com', 'adjust.io'] },
  'Kochava': { 'Analytics': ['kochava.com'] },
  'Singular': { 'Analytics': ['singular.net'] },
  'Fingerprint': { 'Fingerprinting': ['fingerprint.com', 'fpjs.io', 'fpcdn.io', 'fingerprintjs.com'] },
  'LexisNexis (ThreatMetrix)': { 'Fingerprinting': ['online-metrix.net', 'threatmetrix.com'] },
  'TransUnion (iovation)': { 'Fingerprinting': ['iovation.com', 'iesnare.com'] },
  'DataDome': { 'Fingerprinting': ['datadome.co'] },
  'HUMAN (PerimeterX)': { 'Fingerprinting': ['perimeterx.net', 'px-cdn.net', 'px-cloud.net', 'px-client.net'] },
  'Arkose Labs': { 'Fingerprinting': ['arkoselabs.com'] },
  'Forter': { 'Fingerprinting': ['forter.com'] },
  'Sift': { 'Fingerprinting': ['sift.com', 'siftscience.com'] },
  'Riskified': { 'Fingerprinting': ['riskified.com'] },
  'Signifyd': { 'Fingerprinting': ['signifyd.com'] },
  'ShareThis': { 'Social': ['sharethis.com'] },
  'AddToAny': { 'Social': ['addtoany.com'] },
  'Disqus': { 'Social': ['disqus.com', 'disquscdn.com'] }
};

const MAP = new Map();
for (const [company, cats] of Object.entries(GROUPS)) {
  for (const [category, domains] of Object.entries(cats)) {
    for (const domain of domains) MAP.set(domain, { domain, company, category });
  }
}

export const TRACKER_COUNT = MAP.size;

/** Look a hostname up against the list, matching parent domains too. Returns {domain, company, category} or null. */
export function lookupTracker(host) {
  if (!host) return null;
  const labels = host.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const hit = MAP.get(labels.slice(i).join('.'));
    if (hit) return hit;
  }
  return null;
}

/** All tracker domains in the given categories (used to build blocking rules). */
export function domainsFor(categories) {
  const set = new Set(categories);
  return [...MAP.values()].filter(t => set.has(t.category)).map(t => t.domain);
}
