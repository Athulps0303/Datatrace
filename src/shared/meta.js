// Labels, severities and colours used everywhere. One place to change wording.

export const SEVERITY = ['', 'Low', 'Medium', 'High', 'Critical'];

/** Types of personal data we can recognise leaving the browser. */
export const PII = {
  email:        { label: 'Email address',    sev: 2, color: '#2F6BFF' },
  email_hashed: { label: 'Email (hashed)',   sev: 2, color: '#6B5BE6' },
  phone:        { label: 'Phone number',     sev: 3, color: '#0E9F8E' },
  phone_hashed: { label: 'Phone (hashed)',   sev: 3, color: '#1AA6C0' },
  name:         { label: 'Name',             sev: 2, color: '#D18A1F' },
  address:      { label: 'Address',          sev: 3, color: '#C2479A' },
  location:     { label: 'Precise location', sev: 3, color: '#E5532D' },
  ip:           { label: 'IP address',       sev: 1, color: '#7B8798' },
  device_id:    { label: 'Device or ad ID',  sev: 1, color: '#8A63D2' },
  identifier:   { label: 'Tracking ID',      sev: 1, color: '#97A3B4' },
  dob:          { label: 'Date of birth',    sev: 3, color: '#B0771C' },
  card:         { label: 'Payment card',     sev: 4, color: '#C8153F' },
  password:     { label: 'Password',         sev: 4, color: '#A3122F' }
};

export const CATEGORIES = {
  'Advertising':    { color: '#E5532D', blurb: 'Builds an interest profile to target ads at you.' },
  'Analytics':      { color: '#2F6BFF', blurb: 'Measures what you click, read and where you came from.' },
  'Session replay': { color: '#C8153F', blurb: 'Records your clicks, scrolling and sometimes typing.' },
  'Fingerprinting': { color: '#8A63D2', blurb: 'Identifies your device without needing cookies.' },
  'Social':         { color: '#1AA6C0', blurb: 'Social widgets that can see you on other sites.' },
  'Data broker':    { color: '#B0771C', blurb: 'Links and resells identity data across sites.' },
  'Customer data':  { color: '#0E9F8E', blurb: 'Combines your activity into a profile for marketing.' },
  'Tag manager':    { color: '#7B8798', blurb: 'Loads other trackers on the site’s behalf.' }
};

/** Browser features that pages can use to profile or sense you. */
export const API_META = {
  canvas:       { label: 'Canvas fingerprinting',    group: 'Fingerprinting', sev: 3, desc: 'Draws hidden text and reads the pixels back to build a signature of your device.' },
  webgl:        { label: 'Graphics card probing',    group: 'Fingerprinting', sev: 2, desc: 'Reads your GPU model and driver through WebGL.' },
  audio:        { label: 'Audio fingerprinting',     group: 'Fingerprinting', sev: 3, desc: 'Renders a silent sound and measures tiny differences in your audio stack.' },
  fonts:        { label: 'Font enumeration',         group: 'Fingerprinting', sev: 3, desc: 'Measures dozens of fonts to learn which ones you have installed.' },
  navprobe:     { label: 'Device property sweep',    group: 'Fingerprinting', sev: 2, desc: 'Reads many hardware and browser details (cores, memory, screen, languages) in one go.' },
  webrtc:       { label: 'WebRTC network probe',     group: 'Fingerprinting', sev: 2, desc: 'Can reveal your local and public IP address, even behind a VPN.' },
  battery:      { label: 'Battery status',           group: 'Fingerprinting', sev: 2, desc: 'Reads battery level and charging state, which can help identify you.' },
  geolocation:  { label: 'Location request',         group: 'Sensors',        sev: 3, desc: 'Asked for your GPS or network location.' },
  camera_mic:   { label: 'Camera or microphone',     group: 'Sensors',        sev: 4, desc: 'Asked to use your camera, microphone or screen.' },
  device_enum:  { label: 'Device list',              group: 'Sensors',        sev: 2, desc: 'Listed your cameras, microphones and speakers.' },
  clipboard:    { label: 'Clipboard read',           group: 'Sensors',        sev: 3, desc: 'Tried to read what you last copied.' },
  notifications:{ label: 'Notification prompt',      group: 'Sensors',        sev: 1, desc: 'Asked permission to send you notifications.' },
  keystroke:    { label: 'Third-party keystroke listener', group: 'Behaviour', sev: 3, desc: 'A script from another company is listening to what you type.' },
  cookie_read3: { label: 'Cookies read by third-party script', group: 'Behaviour', sev: 2, desc: 'A script from another company reads this site’s cookies.' },
  ls:           { label: 'localStorage writes',      group: 'Storage',        sev: 1, desc: 'Saved data in the browser’s long-lived storage.' },
  ss:           { label: 'sessionStorage writes',    group: 'Storage',        sev: 1, desc: 'Saved data for this tab session.' },
  idb:          { label: 'IndexedDB databases',      group: 'Storage',        sev: 1, desc: 'Opened a local database in your browser.' },
  cookie_js:    { label: 'Cookies set by scripts',   group: 'Storage',        sev: 1, desc: 'Cookies written with JavaScript rather than by the server.' }
};

export const DEFAULT_SETTINGS = {
  paused: false,
  blockTrackers: false,
  blockCategories: ['Advertising', 'Analytics', 'Session replay', 'Fingerprinting', 'Data broker', 'Social', 'Customer data'],
  allowlist: [],
  ignore: [],
  sendGPC: true,
  autoLearn: true,
  notifyCritical: true,
  retentionDays: 90,
  theme: 'auto'
};

export const EMPTY_PROFILE = { emails: [], phones: [], names: [], addresses: [], cities: [], postals: [], dobs: [] };

export const GRADE_COLORS = { A: '#12A06B', B: '#6BAA2A', C: '#D9A21B', D: '#E5762D', F: '#D32F4A' };
