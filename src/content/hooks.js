// Runs inside the page (MAIN world) at document_start.
// It wraps browser APIs that are commonly used to fingerprint or profile people and
// reports *that* they were called and by which script host — never the data itself.
// Behaviour of the page is not changed: every wrapper calls the original function.
(() => {
  'use strict';
  if (window.__datatraceHooked) return;
  try { Object.defineProperty(window, '__datatraceHooked', { value: true }); } catch { return; }

  const EVT = '__datatrace_evt__';
  const pageHost = location.hostname;
  const queue = new Map();
  let timer = null;

  const emit = obj => { try { document.dispatchEvent(new CustomEvent(EVT, { detail: JSON.stringify(obj) })); } catch { /* ignore */ } };

  // The first http(s) script URL on the stack is the code that made the call.
  function callerHost() {
    try {
      const lines = (new Error().stack || '').split('\n');
      for (const ln of lines) {
        const m = ln.match(/https?:\/\/([^/:\s)]+)/);
        if (m) return m[1].toLowerCase();
      }
    } catch { /* ignore */ }
    return pageHost;
  }

  function flush() {
    timer = null;
    if (!queue.size) return;
    const items = [...queue.values()];
    queue.clear();
    emit({ t: 'fp', items });
  }

  function report(api, meta, n = 1) {
    const host = callerHost();
    const k = api + '|' + host;
    const e = queue.get(k) || { api, host, n: 0 };
    e.n += n;
    if (meta && !e.meta) e.meta = String(meta).slice(0, 80);
    queue.set(k, e);
    if (!timer) timer = setTimeout(flush, 1500);
  }
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  // Count cheaply; only capture a stack at the first call and then every `every` calls.
  const counts = {};
  function sampled(api, every, meta) {
    const c = counts[api] = (counts[api] || 0) + 1;
    if (c === 1 || c % every === 0) report(api, meta, c === 1 ? 1 : every);
  }

  function wrap(obj, name, make) {
    try {
      const d = Object.getOwnPropertyDescriptor(obj, name);
      if (!d || typeof d.value !== 'function') return;
      const orig = d.value, w = make(orig);
      try { Object.defineProperty(w, 'name', { value: orig.name }); w.toString = () => Function.prototype.toString.call(orig); } catch { /* ignore */ }
      Object.defineProperty(obj, name, { ...d, value: w });
    } catch { /* ignore */ }
  }
  function wrapGetter(obj, name, cb) {
    try {
      const d = Object.getOwnPropertyDescriptor(obj, name);
      if (!d || !d.get) return;
      const og = d.get;
      Object.defineProperty(obj, name, { ...d, get() { try { cb(name); } catch { /* ignore */ } return og.call(this); } });
    } catch { /* ignore */ }
  }

  // ---- Canvas: only counts as fingerprinting when text was drawn and then read back ----
  const textCanvases = new WeakSet();
  const C2D = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
  if (C2D) {
    for (const n of ['fillText', 'strokeText']) wrap(C2D, n, o => function () { try { textCanvases.add(this.canvas); } catch { /* ignore */ } return o.apply(this, arguments); });
    wrap(C2D, 'getImageData', o => function () { try { if (textCanvases.has(this.canvas)) report('canvas'); } catch { /* ignore */ } return o.apply(this, arguments); });
    wrap(C2D, 'measureText', o => function () { try { const c = counts.fontMeasure = (counts.fontMeasure || 0) + 1; if (c === 40) report('fonts'); } catch { /* ignore */ } return o.apply(this, arguments); });
  }
  const HC = window.HTMLCanvasElement && HTMLCanvasElement.prototype;
  if (HC) for (const n of ['toDataURL', 'toBlob']) wrap(HC, n, o => function () { try { if (textCanvases.has(this)) report('canvas'); } catch { /* ignore */ } return o.apply(this, arguments); });
  if (document.fonts && window.FontFaceSet) wrap(FontFaceSet.prototype, 'check', o => function () { try { const c = counts.fontCheck = (counts.fontCheck || 0) + 1; if (c === 30) report('fonts'); } catch { /* ignore */ } return o.apply(this, arguments); });

  // ---- WebGL: reading the unmasked GPU vendor/renderer ----
  for (const name of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
    const P = window[name] && window[name].prototype;
    if (!P) continue;
    wrap(P, 'getParameter', o => function (p) { try { if (p === 0x9245 || p === 0x9246) report('webgl'); } catch { /* ignore */ } return o.apply(this, arguments); });
    wrap(P, 'getExtension', o => function (n) { try { if (n === 'WEBGL_debug_renderer_info') report('webgl'); } catch { /* ignore */ } return o.apply(this, arguments); });
  }

  // ---- Audio ----
  if (window.OfflineAudioContext) wrap(OfflineAudioContext.prototype, 'startRendering', o => function () { try { report('audio'); } catch { /* ignore */ } return o.apply(this, arguments); });

  // ---- Reading many device properties in one page load ----
  const probed = new Set();
  const probe = n => { if (!probed.has(n)) { probed.add(n); if (probed.size === 6) report('navprobe'); } };
  ['hardwareConcurrency', 'deviceMemory', 'languages', 'platform', 'plugins', 'maxTouchPoints', 'userAgentData', 'connection'].forEach(n => wrapGetter(Navigator.prototype, n, probe));
  ['colorDepth', 'pixelDepth', 'availWidth', 'availHeight'].forEach(n => wrapGetter(Screen.prototype, n, probe));
  if (window.NavigatorUAData) wrap(NavigatorUAData.prototype, 'getHighEntropyValues', o => function () { try { report('navprobe'); } catch { /* ignore */ } return o.apply(this, arguments); });
  wrap(Navigator.prototype, 'getBattery', o => function () { try { report('battery'); } catch { /* ignore */ } return o.apply(this, arguments); });
  wrapGetter(Navigator.prototype, 'globalPrivacyControl', () => emit({ t: 'gpc' }));

  // ---- WebRTC (local/public IP discovery) ----
  if (window.RTCPeerConnection) wrap(RTCPeerConnection.prototype, 'createDataChannel', o => function () { try { report('webrtc'); } catch { /* ignore */ } return o.apply(this, arguments); });

  // ---- Geolocation: report the request, the outcome, and the coordinates (kept in memory only) ----
  if (window.Geolocation) {
    const hookGeo = name => wrap(Geolocation.prototype, name, o => function (ok, err, opts) {
      report('geolocation');
      const ok2 = typeof ok === 'function' ? function (pos) {
        try { emit({ t: 'perm', perm: 'geolocation', result: 'granted' }); emit({ t: 'geo', lat: pos.coords.latitude, lng: pos.coords.longitude }); } catch { /* ignore */ }
        return ok.apply(this, arguments);
      } : ok;
      // Always observe the error path, even if the page passed no error handler (behaviour is unchanged).
      const err2 = function (e) {
        try { if (e && e.code === 1) emit({ t: 'perm', perm: 'geolocation', result: 'denied' }); } catch { /* ignore */ }
        if (typeof err === 'function') return err.apply(this, arguments);
      };
      return o.call(this, ok2, err2, opts);
    });
    hookGeo('getCurrentPosition'); hookGeo('watchPosition');
  }

  // ---- Camera / microphone / device list ----
  if (window.MediaDevices) {
    const M = MediaDevices.prototype;
    wrap(M, 'getUserMedia', o => function (c) { try { report('camera_mic', c && (c.video && c.audio ? 'camera and microphone' : c.video ? 'camera' : 'microphone')); } catch { /* ignore */ } return o.apply(this, arguments); });
    wrap(M, 'getDisplayMedia', o => function () { try { report('camera_mic', 'screen sharing'); } catch { /* ignore */ } return o.apply(this, arguments); });
    wrap(M, 'enumerateDevices', o => function () { try { report('device_enum'); } catch { /* ignore */ } return o.apply(this, arguments); });
  }

  // ---- Clipboard & notifications ----
  if (window.Clipboard) for (const n of ['readText', 'read']) wrap(Clipboard.prototype, n, o => function () { try { report('clipboard'); } catch { /* ignore */ } return o.apply(this, arguments); });
  if (window.Notification) wrap(Notification, 'requestPermission', o => function () { try { report('notifications'); } catch { /* ignore */ } return o.apply(this, arguments); });

  // ---- Browser storage ----
  if (window.Storage) wrap(Storage.prototype, 'setItem', o => function (k) {
    try { const which = this === window.localStorage ? 'ls' : this === window.sessionStorage ? 'ss' : null; if (which) sampled(which, 25, k); } catch { /* ignore */ }
    return o.apply(this, arguments);
  });
  if (window.IDBFactory) wrap(IDBFactory.prototype, 'open', o => function (name) { try { report('idb', name); } catch { /* ignore */ } return o.apply(this, arguments); });

  // ---- document.cookie: who writes cookies with JS, and who reads them ----
  try {
    const cd = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
    if (cd && cd.get && cd.set) {
      Object.defineProperty(Document.prototype, 'cookie', {
        configurable: true, enumerable: cd.enumerable,
        get() { try { sampled('cookie_read', 50); } catch { /* ignore */ } return cd.get.call(this); },
        set(v) { try { report('cookie_js', String(v).split('=')[0].trim()); } catch { /* ignore */ } return cd.set.call(this, v); }
      });
    }
  } catch { /* ignore */ }

  // ---- Key listeners (the background worker ignores the ones from the site itself) ----
  const KEY_EVENTS = new Set(['keydown', 'keyup', 'keypress', 'input', 'beforeinput']);
  wrap(EventTarget.prototype, 'addEventListener', o => function (type) {
    try { if (KEY_EVENTS.has(type)) sampled('keystroke', 50); } catch { /* ignore */ }
    return o.apply(this, arguments);
  });

  // ---- Which consent frameworks exist on the page ----
  addEventListener('load', () => setTimeout(() => {
    try {
      const w = window, c = [];
      if (typeof w.__tcfapi === 'function') c.push('IAB TCF');
      if (typeof w.__uspapi === 'function') c.push('IAB US Privacy');
      if (typeof w.__gpp === 'function') c.push('IAB GPP');
      if (w.OneTrust || w.Optanon) c.push('OneTrust');
      if (w.Cookiebot) c.push('Cookiebot');
      if (w.UC_UI || w.usercentrics) c.push('Usercentrics');
      if (w.Didomi) c.push('Didomi');
      if (w.googlefc) c.push('Google Funding Choices');
      if (w.cookieyes || w._ckyConsent) c.push('CookieYes');
      if (c.length) emit({ t: 'cmp', cmps: c });
    } catch { /* ignore */ }
  }, 1500));
})();
