// The single source of truth for what is shown prominently (A), summarised (B) or
// collected but hidden as noise (C). The dashboard filters with these sets and the
// assistant explains them.

export const TIER = {
  A: { label: 'Important', blurb: 'Shown prominently. These affect your privacy or safety directly.' },
  B: { label: 'Good to know', blurb: 'Shown as a summary, with details one click away.' },
  C: { label: 'Noise', blurb: 'Still collected in the background, but hidden from the dashboard.' }
};

// ---- what the UI hides (tier C) ----
export const HIDDEN_APIS = new Set(['ls', 'ss', 'idb', 'cookie_js', 'cookie_read3', 'notifications', 'device_enum', 'battery', 'navprobe']);
export const HIDDEN_CATEGORIES = new Set(['Tag manager']);
/** Low-risk identifiers: summarised under "minor identifiers" rather than flagged (tier B). */
export const MINOR_PII = new Set(['identifier', 'ip', 'device_id']);

export const isVisibleApi = api => !HIDDEN_APIS.has(api);
export const visibleTrackers = site => Object.entries(site.trackers || {}).filter(([, t]) => !HIDDEN_CATEGORIES.has(t.category));

// ---- catalog (used by the assistant) ----  aka = words people might use when asking.
export const CATALOG = [
  // A: important
  { id: 'secret_leak', tier: 'A', label: 'Password or card number sent to another company', aka: ['password', 'card', 'credit', 'cvv'], why: 'Passwords and card numbers should only ever go to the site you are paying or signing in to. If another company receives them, it is either a serious bug or a skimming attack.' },
  { id: 'pii_shared', tier: 'A', label: 'Personal data shared with a third party', aka: ['email', 'phone', 'name', 'address', 'birthday', 'dob', 'hashed', 'shared', 'third party', 'third-party'], why: 'Your identity details went to a company other than the site you are on. That is how profiles about you are built and sold.' },
  { id: 'location', tier: 'A', label: 'Precise location sent out', aka: ['location', 'gps', 'coordinates', 'latitude'], why: 'Exact coordinates reveal where you live and work.' },
  { id: 'session_replay', tier: 'A', label: 'Session recording', aka: ['session', 'replay', 'recording', 'hotjar', 'clarity', 'fullstory', 'heatmap'], why: 'Your clicks, scrolling and sometimes typing are recorded so staff can replay your visit.' },
  { id: 'keystroke', tier: 'A', label: 'Third-party script listening to your typing', aka: ['keystroke', 'typing', 'keylogger', 'keyboard'], why: 'A script from another company can see what you type, including form fields.' },
  { id: 'fingerprint', tier: 'A', label: 'Fingerprinting (canvas, audio, fonts, graphics card, WebRTC)', aka: ['fingerprint', 'canvas', 'audio', 'fonts', 'webgl', 'webrtc', 'gpu'], why: 'Identifies your device without cookies, so clearing cookies or using a private window does not help.' },
  { id: 'sensors', tier: 'A', label: 'Camera, microphone, clipboard or location requests', aka: ['camera', 'microphone', 'mic', 'clipboard', 'permission', 'sensor'], why: 'These reach into your physical surroundings or what you copied. A site should have a clear reason to ask.' },
  { id: 'no_reject', tier: 'A', label: 'Cookie banner with no one-click reject', aka: ['banner', 'consent', 'reject', 'dark pattern', 'cookie banner'], why: 'Accepting is easy but refusing is hard. Regulators treat this as a dark pattern.' },
  { id: 'http', tier: 'A', label: 'Site not encrypted, or password form over HTTP', aka: ['http', 'https', 'encrypted', 'encryption', 'insecure', 'ssl'], why: 'Anyone on the same network can read what you send, including passwords.' },
  { id: 'grade', tier: 'A', label: 'Privacy grade (A to F) and why', aka: ['grade', 'score', 'rating'], why: 'One number that summarises the site, with every deduction explained.' },
  { id: 'reach', tier: 'A', label: 'Reach matrix: which companies follow you across sites', aka: ['matrix', 'follow', 'across sites', 'cross-site', 'reach'], why: 'The same company on many of your sites can stitch your visits into one profile.' },
  // B: good to know
  { id: 'tracker_list', tier: 'B', label: 'Tracker list per site, grouped by company', aka: ['tracker', 'trackers', 'companies'], why: 'Useful context, but a long list on its own does not mean harm. Shown as a count, with details on click.' },
  { id: 'cookies', tier: 'B', label: 'Cookie counts (total and tracking)', aka: ['cookie', 'cookies'], why: 'Cookies are normal. Only the number recognised as tracking matters, so that is all we summarise.' },
  { id: 'headers', tier: 'B', label: 'Missing security headers', aka: ['header', 'headers', 'csp', 'hsts'], why: 'They show how carefully a site is built, but they do not reveal tracking. Shown as one line.' },
  { id: 'consent_details', tier: 'B', label: 'Consent details (banner tool, Global Privacy Control)', aka: ['gpc', 'global privacy control', 'cmp', 'onetrust'], why: 'Helpful if you want to dig into how consent was handled.' },
  { id: 'activity_chart', tier: 'B', label: 'Activity over time chart', aka: ['activity', 'chart', 'timeline'], why: 'Shows when things happened. Interesting, rarely actionable.' },
  { id: 'category_donut', tier: 'B', label: 'Trackers by purpose', aka: ['purpose', 'donut', 'category'], why: 'A breakdown of what trackers do. Context, not a warning.' },
  { id: 'blocked', tier: 'B', label: 'Requests blocked', aka: ['blocked', 'blocking'], why: 'Shows DataTrace working. No action needed.' },
  { id: 'minor_ids', tier: 'B', label: 'Tracking ID, IP address, device ID', aka: ['tracking id', 'ip', 'ip address', 'device id', 'identifier', 'ad id'], why: 'Almost every site sends these, and on their own they are low risk. They are listed under minor identifiers.' },
  { id: 'first_party_pii', tier: 'B', label: 'Personal data sent to the site itself', aka: ['first party', 'first-party', 'checkout', 'own site'], why: 'If you typed your address into a shop, the shop receiving it is expected. Only data going to other companies is a concern.' },
  { id: 'minor_events', tier: 'B', label: 'Low-severity events in Live activity', aka: ['minor events', 'low severity', 'live activity'], why: 'A tracker merely being contacted is routine. These are hidden unless you switch on minor events.' },
  { id: 'header_details', tier: 'B', label: 'Referrer-Policy and Permissions-Policy details', aka: ['referrer', 'permissions policy'], why: 'Fine print inside the security summary.' },
  // C: noise
  { id: 'storage_writes', tier: 'C', label: 'localStorage, sessionStorage, IndexedDB and script-set cookie writes', aka: ['localstorage', 'sessionstorage', 'indexeddb', 'storage'], why: 'Nearly every modern site stores settings this way. It is not tracking by itself.' },
  { id: 'cookie_reads', tier: 'C', label: 'Cookies read by third-party scripts', aka: ['cookie read', 'read cookies'], why: 'Extremely common and already covered by the tracker findings.' },
  { id: 'minor_prompts', tier: 'C', label: 'Notification prompts and device-list lookups', aka: ['notification', 'notifications', 'device list', 'enumerate'], why: 'Annoying but harmless unless you click Allow. The real risks (camera, mic, location) are shown separately.' },
  { id: 'weak_fingerprint', tier: 'C', label: 'Battery status and device property sweeps', aka: ['battery', 'device property', 'navigator', 'hardware concurrency'], why: 'Weak signals that legitimate sites use for layout and performance. Strong fingerprinting is flagged separately.' },
  { id: 'tag_managers', tier: 'C', label: 'Tag managers', aka: ['tag manager', 'gtm', 'googletagmanager'], why: 'They only load other trackers, and those trackers are already listed.' },
  { id: 'other_hosts', tier: 'C', label: 'Other third-party servers (CDNs, fonts)', aka: ['cdn', 'third-party servers', 'other servers', 'fonts'], why: 'Mostly content delivery. If one of them were a tracker it would already be listed.' },
  { id: 'request_counts', tier: 'C', label: 'Raw request counts', aka: ['requests', 'request count'], why: 'A busy site makes hundreds of requests. The number says little about privacy.' },
  { id: 'cookie_jar', tier: 'C', label: 'Cookie flags and the browser-wide cookie list', aka: ['secure flag', 'httponly', 'samesite', 'cookie jar', 'cookie flags'], why: 'Technical details for developers. The tracking-cookie count is enough for most people.' }
];

export function findItems(text) {
  const t = String(text).toLowerCase();
  return CATALOG.map(it => ({ it, score: (t.includes(it.label.toLowerCase()) ? 5 : 0) + it.aka.filter(a => t.includes(a)).length }))
    .filter(x => x.score > 0).sort((a, b) => b.score - a.score).map(x => x.it);
}
