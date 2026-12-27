# DataTrace – personal data dashboard for Chrome

Shows which websites collect your personal data, which companies receive it, and how you are being tracked.
Everything runs locally. The extension makes no network requests and has no server.

## Install (2 minutes)
1. Unzip this folder.
2. Open `chrome://extensions`, switch on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `datatrace` folder (the one containing `manifest.json`).
4. Pin the DataTrace icon. Browse normally, then open the dashboard from the icon.
5. To preview without browsing: Dashboard > Settings > **Load sample data**.

Needs Chrome 111 or newer (or Edge/Brave).

## What it detects
| Signal | How |
|---|---|
| Personal data leaving the browser (email, phone, name, address, location, IP, device IDs, DOB) | Matches your saved identifiers, parameter names and patterns in URLs and request bodies |
| Hashed identifiers (MD5 / SHA-1 / SHA-256 of your email or phone) | Hashes your saved identifiers and looks for them in requests |
| Passwords and payment cards sent to another company | Parameter names + Luhn check |
| Trackers and who owns them | Built-in list of ~190 domains grouped by company and purpose |
| Cross-site tracking | The "reach matrix": which company appeared on which of your sites |
| Fingerprinting | Canvas, WebGL, audio, fonts, device-property sweeps, WebRTC, battery |
| Sensors and behaviour | Location, camera/mic, clipboard, notifications, third-party keystroke listeners |
| Cookies | Set-Cookie headers + JS cookies, classified (analytics, advertising, session replay...) |
| Consent | Cookie banner detection, missing "reject" button, consent frameworks, Global Privacy Control |
| Security | HTTPS, missing security headers, password forms over HTTP, forms posting to other companies |

## What is shown and what is hidden
Everything is still **collected**, but the dashboard sorts it into three tiers (`src/shared/tiers.js`):
- **Important**: passwords/cards sent out, personal data shared with other companies, precise location, session recording, keystroke listeners, fingerprinting, camera/mic/clipboard, banners with no reject, HTTP sites, the grade, the reach matrix.
- **Good to know**: shown as a summary with details on click (tracker list, cookie counts, security headers, consent details, activity chart, trackers by purpose, blocked count, low-risk IDs, data sent to the site itself, minor events).
- **Noise (hidden)**: storage writes, cookies read by scripts, notification and device-list prompts, battery and device-property sweeps, tag managers, other third-party servers, raw request counts, cookie flags and the cookie-jar page.

## AI assistant (free)
Open **Assistant** in the dashboard and ask things like "is localStorage a problem?" or "why is flipkart.com graded D?". It tries three engines in order:
1. **On-device Chrome AI** (Gemini Nano): free and private. Needs a recent desktop Chrome with about 16 GB RAM and 22 GB free disk. Enable it in Settings > Assistant > Download model.
2. **Gemini free tier**: create a free key at aistudio.google.com/apikey and paste it in Settings > Assistant. The extension asks Google which Flash model your key can use, so you never edit model names. Only site names, company names, grades and finding titles are sent; the Settings page shows the exact text.
3. **Built-in rules**: always available, fully offline.

## What it does about it
Block trackers (per category, per-site allow list) · send Global Privacy Control · delete tracking cookies ·
clear a site's data · stop monitoring a site · export JSON / CSV / HTML report · critical-leak notifications.

## Project layout
```
manifest.json              Manifest V3
src/background.js          service worker: request monitoring, storage, blocking rules, messaging
src/content/hooks.js       runs in the page: observes fingerprinting / sensor / storage APIs
src/content/relay.js       isolated world: forwards events, scans banners, forms, storage
src/shared/detect.js       personal-data detection engine (pure, unit-tested)
src/shared/scoring.js      privacy score, grade, alerts
src/shared/trackers.js     tracker database
src/shared/cookies.js      cookie classifier
src/shared/demo.js         sample data
src/popup/                 toolbar popup
src/shared/tiers.js        what is Important / Good to know / Noise (the single source of truth)
src/dashboard/             full dashboard (Overview, Websites, Companies, Live activity, Device access, Assistant, Settings)
src/dashboard/assistant.js the AI assistant (offline rules, Chrome on-device AI, Gemini free tier)
tests/run.mjs              unit tests: `node tests/run.mjs`
```

## How to explain it in a viva
1. `webRequest` sees every request (URL + body) before it leaves. `detect.js` scans it for personal data.
2. `hooks.js` is injected into the page's own JavaScript context to notice fingerprinting APIs, because extensions cannot see those from outside.
3. Results are stored per website in `chrome.storage.local`; the dashboard reads and renders them live.
4. Blocking uses `declarativeNetRequest` rules generated from the tracker list.

## Known limits (be upfront about these)
- Detection is based on what leaves the browser. Data sent over a WebSocket, or encrypted inside a custom format, can be missed.
- The tracker list is compact (~190 domains). For wider coverage, merge in the DuckDuckGo Tracker Radar or EasyPrivacy lists in `trackers.js`.
- Chrome only exposes request bodies up to a size limit, and only if the extension has host permissions.
- Blocking can break some sites; use "Allow trackers here" from the popup.
- Incognito: enable "Allow in Incognito" on the extensions page if you want it there.
- Canvas "fingerprinting" is flagged when text is drawn then read back; a few legitimate image tools do the same.
