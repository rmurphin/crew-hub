// MPNW Crew Hub: where the crew goes each day, and what the job needs.
// Data comes from the company tracker (Google Sheet) through a crew-safe feed: no costs, notes or pay.
import TOPO_MAP from './topo.svg';
import TOPO_FILL from './topo-fill.svg';
// Set at build time: the sheet's feed in the published app, sample data.json in the preview.
const DATA_URL = __FEED__;
const VERSION = '1.0';

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const keyOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return keyOf(d); };
const today = () => keyOf(new Date());
const mondayOf = k => { const d = fromKey(k); return addDays(k, -((d.getDay() + 6) % 7)); };
const sundayOf = k => addDays(k, -fromKey(k).getDay());  // the calendar's weeks start on Sunday (payroll weeks stay Mon-Sun)
const fmtDay = (k, o) => fromKey(k).toLocaleDateString('en-US', o);
// Company holidays: no work, shown on every calendar in their own striped style so nobody mistakes one for a job.
// A holiday on a Saturday is off the Friday before; on a Sunday, the Monday after.
const HOLI = {};
function holidays(y) {
  if (HOLI[y]) return HOLI[y];
  const nth = (m, wd, n) => { const d = new Date(y, m, 1); d.setDate(1 + (wd - d.getDay() + 7) % 7 + (n - 1) * 7); return d; };
  const last = (m, wd) => { const d = new Date(y, m + 1, 0); d.setDate(d.getDate() - (d.getDay() - wd + 7) % 7); return d; };
  const obs = d => { const w = d.getDay(); if (w === 6) d.setDate(d.getDate() - 1); else if (w === 0) d.setDate(d.getDate() + 1); return d; };
  const tg = nth(10, 4, 4), fri = new Date(tg); fri.setDate(tg.getDate() + 1);
  const list = [[obs(new Date(y, 0, 1)), "New Year's Day"], [last(4, 1), 'Memorial Day'], [obs(new Date(y, 6, 4)), 'Independence Day'], [nth(8, 1, 1), 'Labor Day'],
    [tg, 'Thanksgiving'], [fri, 'Day after Thanksgiving'], [obs(new Date(y, 11, 25)), 'Christmas Day']];
  return (HOLI[y] = Object.fromEntries(list.map(([d, n]) => [keyOf(d), n])));
}
// New Year's on a Saturday is observed Friday Dec 31 of the year before, so look one year ahead too.
const holiday = k => { const y = +k.slice(0, 4); return holidays(y)[k] || holidays(y + 1)[k] || ''; };
const HSHORT = { "New Year's Day": "New Year's", 'Independence Day': 'July 4th', 'Day after Thanksgiving': 'Holiday', 'Christmas Day': 'Christmas' };
const nextHoliday = (k = today(), within = 30) => { for (let i = 0; i <= within; i++) { const d = addDays(k, i), n = holiday(d); if (n) return { d, n, in: i }; } return null; };
const first = n => String(n || '').split(' ')[0];
const time12 = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${(h % 12) || 12}:${pad(m || 0)} ${h < 12 ? 'AM' : 'PM'}`; };
// Demo link (?demo): made-up company data, changes stay on the screen only, and it never touches a real sign-in or saved schedule.
const DEMO = new URLSearchParams(location.search).has('demo'), DEMO_SKIP = ['key', 'me', 'data', 'changed'];
const store = {
  get(k) { if (DEMO && DEMO_SKIP.includes(k)) return null; try { return JSON.parse(localStorage.getItem((DEMO ? 'hub.demo.' : 'hub.') + k)); } catch (e) { return null; } },
  set(k, v) { if (DEMO && DEMO_SKIP.includes(k)) return; try { localStorage.setItem((DEMO ? 'hub.demo.' : 'hub.') + k, JSON.stringify(v)); } catch (e) {} }
};
// Appearance: Auto follows the phone or computer; Light and Dark override it on the fly (each device keeps its own choice).
const THEME_RULES = [];
function applyTheme(mode) {
  if (!THEME_RULES.length) for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; }
    for (const r of rules) if (r.media && /prefers-color-scheme/.test(r.media.mediaText)) THEME_RULES.push([r, r.media.mediaText, /dark/.test(r.media.mediaText) ? 'dark' : 'light']); }
  const forced = mode === 'dark' || mode === 'light';
  for (const [r, orig, kind] of THEME_RULES) r.media.mediaText = forced ? (kind === mode ? 'all' : 'not all') : orig;
  document.documentElement.style.colorScheme = forced ? mode : ''; document.documentElement.dataset.theme = forced ? mode : 'auto';
}
applyTheme(store.get('theme'));
// App color: green is the company look. Each person can switch theirs in Settings (kept on that phone or computer);
// ACCENT_DEF sets someone's starting color. Every brand green in the styles is swapped for the same shade in the new hue.
const ACCENT_DEF = { 'Brock Castleberry': 'red' };
// Anyone can pick their app color in Settings (Riley, 2026-12-09). Each is the forest green's shades turned to a new hue; sat scales how colorful.
const ACC = { green: ['Green'], teal: ['Teal', 174], blue: ['Blue', 212], indigo: ['Indigo', 236], purple: ['Purple', 272], pink: ['Pink', 330],
  red: ['Red', 356], orange: ['Orange', 20], gold: ['Gold', 40], graphite: ['Graphite', 212, .16] };
const ACCENTS = Object.fromEntries(Object.entries(ACC).map(([k, v]) => [k, v[0]])), ACC_HUE = Object.fromEntries(Object.entries(ACC).filter(([, v]) => v[1] != null).map(([k, v]) => [k, v[1]]));
const accHex = (hex, a) => hueHex(hex, ACC[a][1], ACC[a][2]);
// Brand greens in the styles (forest green) and the original shade each came from; other colors are made from the original so they keep their look.
const BRAND = new Map(('101811:111714 edf3ee:eef2ee 3cb554:3fb27a 90d09d:9cc4a8 43c15d:4fb576 31693c:3b5e4a 64cb78:5fd08e 2e8b41:2f8a57 245f30:2f5442 0d130e:0e1210 f1f6f2:f3f5f2 ecf3ed:edf2ee e8f0e9:e9efea e3ece5:e4ebe6 dde9e0:dfe7e1 cee3d2:d2dfd6 aad9b4:b3d0bd 9ad4a6:a5c9b1 317c40:3f6e57 2d733b:3a6651 277436:2f6b45 265530:2f4c3c 245c2f:2e5141 21562c:2b4c3c 273f2b:2b3a30 287938:277a4c 1b3520:20302a 17271a:1a241e 162319:18211b 142217:16201b 0e150f:0f1412 3a904b:4a8066 1d4726:253f33 3d9c50:4f8a6c').split(' ').map(p => p.split(':')));
const TRAIL = []; let navIgnore = 0;  // Android back trail, see navPush
const ACC_SEEN = []; let accNow = 'green';
const accentOf = () => (ACCENTS[store.get('accent')] ? store.get('accent') : ACCENT_DEF[S.me] || 'green');
function hueHex(hex, hue, sm = 1) {  // same lightness, new hue, a bit more color so it reads as red rather than brown
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  s = (l < 0.12 || l > 0.86 ? Math.min(0.3, s * 1.4) : Math.min(0.72, s * 2.1)) * sm;
  const k = x => (x + hue / 30) % 12, a = s * Math.min(l, 1 - l), f = x => l - a * Math.max(-1, Math.min(k(x) - 3, 9 - k(x), 1));
  return '#' + [f(0), f(8), f(4)].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}
function swapGreens(v, hue, sm) {
  return v.replace(/#[0-9a-f]{6}\b/gi, h => BRAND.has(h.slice(1).toLowerCase()) ? hueHex('#' + BRAND.get(h.slice(1).toLowerCase()), hue, sm) : h)
    .replace(/rgba?\((\d+),\s*(\d+),\s*(\d+)([^)]*)\)/g, (m, r, g, b, rest) => { const h = '#' + [r, g, b].map(x => (+x).toString(16).padStart(2, '0')).join('');
      if (!BRAND.has(h.slice(1))) return m; const t = hueHex('#' + BRAND.get(h.slice(1)), hue, sm), q = [1, 3, 5].map(i => parseInt(t.slice(i, i + 2), 16));
      return rest ? `rgba(${q.join(', ')}${rest})` : `rgb(${q.join(', ')})`; });
}
function applyAccent(a = accentOf()) {
  if (a === accNow) return; accNow = a;
  if (!ACC_SEEN.length) {
    const walk = rules => { for (const r of rules) { if (r.cssRules) walk(r.cssRules); if (!r.style) continue;
      for (let i = 0; i < r.style.length; i++) { const p = r.style[i], v = r.style.getPropertyValue(p); if (swapGreens(v, 0) !== v) ACC_SEEN.push([r.style, p, v, r.style.getPropertyPriority(p)]); } } };
    for (const sh of document.styleSheets) { try { walk(sh.cssRules); } catch (e) {} }
  }
  for (const [st, p, v, pr] of ACC_SEEN) st.setProperty(p, ACC_HUE[a] == null ? v : swapGreens(v, ACC_HUE[a], ACC[a][2]), pr);
  const m = $('meta[name=theme-color]'); if (m) { m.dataset.c ||= m.content; m.content = ACC_HUE[a] == null ? m.dataset.c : accHex(m.dataset.c, a); }
}
// Inside the Crew Hub Android app, which adds "CrewHubApp/<build>" to the browser name. The app keeps the sign-in for its home screen widgets.
const APP = (/CrewHubApp\/(\d+)/.exec(navigator.userAgent) || [])[1] || '';
const ANDROID = /Android/i.test(navigator.userAgent) || navigator.userAgentData?.platform === 'Android';
const APP_HOME = 'https://localhost/';  // the app's own sign-in and widget screens
const APK_URL = 'https://github.com/rmurphin/crew-hub/raw/main/docs/app/CrewHub.apk';  // opens in Chrome from inside the app
const installed = () => !!APP || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const mapsUrl = a => { a = String(a || '').replace(/\s*\(.*?\)\s*/g, ' ').trim(); return isIOS ? `https://maps.apple.com/?daddr=${encodeURIComponent(a)}` : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(a)}`; };
const linkify = t => esc(t).replace(/(\(?\d{3}\)?[-. ]?\d{3}[-. ]?\d{4})/g, m => `<a href="tel:${m.replace(/\D/g, '')}">${m}</a>`)
  .replace(/([\w.+-]+@[\w-]+\.[\w.]+)/g, m => `<a href="mailto:${m}">${m}</a>`).replace(/\n/g, '<br>');

/* ---------- icons ---------- */
const I = (d, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const NAV = I('<path d="M3 11l18-8-8 18-2-8-8-2z"/>');
const TS_I = I('<rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 8h8M8 12h5"/><circle cx="15.5" cy="16" r="3.2"/><path d="M15.5 14.6v1.5l1 .7"/>', 24);
const HOME_I = I('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>');
// "Go home": directions to the shop, like Navigate on a job (2026-12-17).
const SHOP_ADDR = '3415 SE Grace Ave, Battle Ground, WA 98604';
const goHome = () => `<a class="cbtn ghost gohome" href="${mapsUrl(SHOP_ADDR)}" target="_blank" rel="noopener" title="Directions to the shop, ${esc(SHOP_ADDR)}">${HOME_I}Go home</a>`;
const PIN = I('<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>', 18);
const INFO = I('<path d="M5 4h11l3 3v13H5z"/><path d="M9 10h6M9 14h6M9 18h4"/>');
const GEAR = I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>');
const WARN = I('<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.5v.5"/>', 18);
const L = I('<path d="M15 5l-7 7 7 7"/>'), R = I('<path d="M9 5l7 7-7 7"/>');
const RIGHT = R;  // the right arrow, for screens that use R for something else
const OFFICE = 'Overview';  // the editors-only tab: labor, payroll, time off, vehicles, pay rates
const SEARCH = I('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/>');
const LINK = I('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>', 18);
// Header map (Cascade volcanoes + Columbia River), drawn once and reused by every dark header.
document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><g id="topo-map">${TOPO_MAP}</g></defs></svg>`);
// Landmarks sit at their real positions in km from Mt St Helens (x east, y north). Labels are drawn in screen pixels so they stay crisp.
const MARKS = [
  { n: 'MT ST HELENS', f: '8,363 FT', x: 0, y: 0, main: true }, { n: 'MT ADAMS', f: '12,281 FT', x: 54, y: 0, side: 'adams' },
  { n: 'MT RAINIER', f: '14,411 FT', x: 33, y: 72 }, { n: 'MT HOOD', f: '11,249 FT', x: 38, y: -92 },
  { n: 'VANCOUVER', x: -36, y: -62, town: true }, { n: 'PORTLAND', x: -40, y: -77, town: true }, { n: 'COLUMBIA RIVER', x: 2, y: -71.5, river: true }];
// Where Mt St Helens lands in each header, chosen so labels sit in open space beside the header's own text and buttons.
// Short headers only label the two peaks; the full map (river, towns, Rainier, Hood) shows on the sign-in screen.
const DESK_MAP = { ok: false, loading: false };
function loadDeskMap() {
  if (DESK_MAP.ok || DESK_MAP.loading || !desk()) return DESK_MAP.p; DESK_MAP.loading = true;
  return DESK_MAP.p = fetch('topo-desk.svg').then(r => r.ok ? r.text() : Promise.reject()).then(svg => {
    document.querySelector('#topo-map').insertAdjacentHTML('afterend', `<g id="topo-desk">${svg}</g>`); DESK_MAP.ok = true;
    if (S.data && !S.splashHold) render();
  }).catch(() => { DESK_MAP.loading = false; });
}
const SPOTS = { lab: { x: '46%', y: 30, k: 2.6, adams: 'b', few: 1 }, today: { x: '55%', y: 100, k: 2.6, few: 1 }, bar: { x: '40%', y: 30, k: 2.6, adams: 'b', few: 1 }, job: { x: '47%', y: 24, k: 2.6, adams: 'b', few: 1 }, splash: { x: '50%', y: () => Math.round(innerHeight * .5), k: 2.6, few: 1 }, link: { x: '47%', y: () => Math.round(Math.max(510, innerHeight * .64)), k: 2.6 } };
const TOPO = spot => {
  let { x, k, adams = 'a', few } = SPOTS[spot], y = typeof SPOTS[spot].y === 'function' ? SPOTS[spot].y() : SPOTS[spot].y; const G = '#9cc4a8', W = '#eef2ee';
  // Computers: header bands use the wide map so the lines reach both edges.
  const wide = desk() && spot !== 'link' && DESK_MAP.ok;
  if (spot === 'splash') {  // opening screen: the map covers the whole screen, centered
    const b = wide ? [-440, 420, -200, 210] : [-115, 100, -90, 120], sw = innerWidth, sh = innerHeight;
    k = 1.03 * Math.max(sw / (b[1] - b[0]), sh / (b[3] - b[2])); x = Math.round(sw / 2 - k * (b[0] + b[1]) / 2); y = Math.round(sh / 2 - k * (b[2] + b[3]) / 2);
  } else if (wide) { k = 2.6 * Math.max(1, (innerWidth - 236) / 2000); if (spot === 'bar' || spot === 'job') x = '68%'; }
  const t = (px, py, txt, size, wt, fill, op, end, more = '') => `<text x="${px.toFixed(1)}" y="${py.toFixed(1)}" font-size="${size}" font-weight="${wt}" fill="${fill}" opacity="${op}" letter-spacing=".07em"${end ? ' text-anchor="end"' : ''}${more}>${txt}</text>`;
  const marks = MARKS.filter(m => !few || m.main || m.side).map(m => {
    const px = m.x * k, py = -m.y * k;
    if (m.town) return `<circle cx="${px}" cy="${py}" r="2.2" fill="${W}" opacity=".5"/>` + t(px + 5, py + 3.5, m.n, 9, 700, W, .5);
    if (m.river) return t(px, py, m.n, 9, 650, '#8fb9c7', .65, false, ' font-style="italic"');
    const s = m.main ? 5.5 : 4.2, col = m.main ? G : W, op = m.main ? .9 : .55, side = m.side === 'adams' ? adams : 'r';
    const tri = `<path d="M${px} ${py - s * 1.2}L${px + s} ${py + s * .6}L${px - s} ${py + s * .6}Z" fill="${m.main ? col : 'none'}" stroke="${col}" stroke-width="1.3" opacity="${op}"/>`;
    const [nx, ny, fy, end] = side === 'r' ? [px + s + 5, py + 1, py + 11, false] : side === 'a' ? [px + s, py - s - 15, py - s - 6, true] : [px + s, py + s + 12, py + s + 21, true];
    return tri + t(nx, ny, m.n, m.main ? 10.5 : 9, m.main ? 800 : 750, col, op, end) + t(nx, fy, m.f, m.main ? 8.5 : 8, 600, col, op * .8, end);
  }).join('');
  return `<svg class="topo${wide ? ' wide' : ''}" aria-hidden="true" focusable="false"><g class="tsh"><svg x="${x}" y="${y}" overflow="visible"><g transform="scale(${k})"><use href="#${wide ? 'topo-desk' : 'topo-map'}"/></g>${marks}</svg></g></svg>`;
};
const LOGO = '<div class="logo">MP<i>NW</i><small>CREW HUB</small></div>';

/* ---------- state ---------- */
// Sign-in is a personal link: hub-link?u=CODE. Each person's code lives in Paul's sheet; changing it retires the old link.
// The code stays in the address on purpose, so an iPhone home-screen icon (which keeps its own storage) opens already signed in.
const urlKey = DEMO ? 'demo' : new URLSearchParams(location.search).get('u');
if (urlKey && urlKey !== store.get('key')) { store.set('key', urlKey); store.set('me', null); store.set('data', null); }
const S = { key: urlKey || store.get('key'), bad: false, data: store.get('data'), me: store.get('me'), tab: 'today', week: mondayOf(today()), month: today().slice(0, 8) + '01', sel: today(), mine: true, q: '', jf: store.get('jf') || undefined, job: null, offline: false, changed: new Set(Object.keys(store.get('changed') || {})), glowDone: new Set() };
// Drive time and Shop: paid time that isn't on a job. They sign in like a job but never show in job lists.
const NONJOB = { DRIVE: { id: 'DRIVE', name: 'Drive time', color: '#64748b', nonjob: 'Driving between jobs or to the supplier', status: 'In Progress' },
  SHOP: { id: 'SHOP', name: 'Shop', color: '#8a6d3b', nonjob: 'At the shop: loading, cleaning, prep', status: 'In Progress' } };
// Job not listed: the crew typed a name (kept as the line's part) and the office matches it to a job later.
const NEWJOB = { id: 'NEW', name: 'Job not listed', color: '#c2410c', nonjob: 'Typed in by the crew', status: 'In Progress' };
const NJ_NEW = I('<circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M8 12h8"/>', 18);
// Every job line is Interior or Exterior, and every line has a state (the accountant needs both). Drive time and Shop show –.
const WTS = ['Interior', 'Exterior'], needWT = id => !!id && id !== 'DRIVE' && id !== 'SHOP';
const wtDef = id => { const t = needWT(id) && jobById(id)?.type; return WTS.includes(t) ? t : ''; };  // a job that is only one kind
const lineWT = e => needWT(e.job) ? e.wt || wtDef(e.job) : '–', noWT = e => needWT(e.job) && !lineWT(e);
const stDef = id => (needWT(id) && stateOf(jobById(id)?.address)) || 'WA', lineST = e => e.st || stDef(e.job);
// Overhead job (Type "Overhead"): a place for company costs. Nobody signs in or gets scheduled there, and crew never see it.
const isOH = j => /^overhead$/i.test(String(j?.type || '').trim());
const jobById = id => id === 'NEW' ? NEWJOB : NONJOB[id] || (S.data?.jobs || []).find(j => j.id === id) || (S.data?.doneJobs || []).find(j => j.id === id);
// Sub-jobs: parts of a job people pick when they sign in (BP Church: Regular or T&M). Shop's are set in Pay rates and rules.
const subsOf = id => id === 'SHOP' ? (rules().shopSubs || []) : (jobById(id)?.subs || []);
const lineName = e => (jobById(e.job)?.name || e.job) + (e.sub ? ' · ' + e.sub : '');
const NJ_I = { DRIVE: I('<path d="M5 16V11l2-5h10l2 5v5"/><path d="M3 16h18v3H3z"/><circle cx="7.5" cy="19" r="1.5"/><circle cx="16.5" cy="19" r="1.5"/>', 18), SHOP: I('<path d="M3 10l9-6 9 6v10H3z"/><path d="M9 20v-6h6v6"/>', 18) };
const rowsOn = k => (S.data?.schedule || []).filter(r => r.date === k).sort((a, b) => (a.start || '99').localeCompare(b.start || '99'));
const mineOn = k => rowsOn(k).filter(r => r.crew.includes(S.me) || viewOnly() && r.job);  // a view-only link follows every crew
const cleanAddr = a => String(a || '').replace(/\s*\(.*?\)\s*/g, ' ').trim();
const city = a => { const p = cleanAddr(a).split(','); return p.length > 1 ? p[p.length - 2].trim() : ''; };

// Preview only: the published feed checks the code in the sheet and answers with that person's name, or nothing.
const PREVIEW = __PREVIEW__;
// Which days changed since this phone last saw the schedule. Kept for a day so the "Updated" tag survives app switches.
const rowSig = r => JSON.stringify([r.job, [...r.crew].sort(), r.start, r.notes]);
const daySigs = sched => { const m = {}; for (const r of sched || []) (m[r.date] ||= []).push(rowSig(r)); for (const k in m) m[k] = m[k].sort().join('|'); return m; };
function trackChanges(prev, next) {
  const now = Date.now(), map = Object.fromEntries(Object.entries(store.get('changed') || {}).filter(([d, t]) => now - t < 864e5 && d >= today()));
  const fresh = [];
  if (prev?.schedule) { const a = daySigs(prev.schedule), b = daySigs(next.schedule); for (const d of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[d] !== b[d] && d >= today()) { map[d] = now; fresh.push(d); } }
  store.set('changed', map); S.changed = new Set(Object.keys(map)); return fresh.sort();
}
// Demo dates are stored as "@m+N" (N days after this week's Monday) so the demo always looks current.
function demoDates(d) {
  const mon = mondayOf(today()), fix = v => typeof v === 'string' && /^@m[+-]\d+$/.test(v) ? addDays(mon, +v.slice(2)) : v === '@now' ? new Date().toISOString().slice(0, 16) : v;
  const walk = o => { if (Array.isArray(o)) return o.map(walk); if (o && typeof o === 'object') { for (const k in o) o[k] = walk(o[k]); return o; } return fix(o); };
  return walk(d);
}
// Demo only: made-up sign-in history for the last 9 weeks, relative to today, and the demo person on a job today.
function demoLabor(d) {
  const t = today(), wd0 = fromKey(t).getDay(), me = d.demoUser;
  if (wd0 % 6 && !d.schedule.some(r => r.date === t && r.crew.includes(me))) d.schedule.push({ date: t, job: 'D-101', crew: [me, 'Sam Ortiz'], start: '07:00', notes: '', row: 999 });
  if (d.hours || !d.pay) return;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)];
  const pw = Object.fromEntries(d.jobs.map(j => [j.id, j.pw?.rate || 0])), people = Object.keys(d.pay), out = [], hmS = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  let row = 2, forgot = false;
  const subs = Object.fromEntries(d.jobs.map(j => [j.id, j.subs || []])); subs.SHOP = RULES0.shopSubs;
  const add = (date, who, job, a, b, flag, lunch) => out.push({ row: row++, date, job, sub: subs[job]?.length ? pick(subs[job]) : '', who, in: hmS(a), out: b ? hmS(b) : '', lunch: b && (lunch ?? b - a > 300) ? 30 : 0,
    type: pw[job] ? 'PW' : 'Reg', rate: pw[job] || (date < addDays(mondayOf(t), -28) ? d.pay[who] - 2 : d.pay[who]), note: '', flag: flag || '' });
  for (let n = 63; n >= 1; n--) {
    const date = addDays(t, -n), wd = fromKey(date).getDay(); if (!(wd % 6)) continue;
    for (const who of people) {
      if (rnd() < .12) continue;
      const job = pick(n > 21 ? ['D-098', 'D-098', 'D-101', 'D-103'] : ['D-101', 'D-102', 'D-103', 'D-103']), st = (job === 'D-102' ? 390 : 420) + Math.floor(rnd() * 14) - 8;
      const stop = st + pick(wd === 5 ? [450, 480, 600, 630] : [510, 510, 525, 540, 495, 570, 600]) + Math.floor(rnd() * 12) - 6;
      if (!forgot && who === people[people.length - 1] && n <= 7 && n >= 2) { forgot = true; add(date, who, job, st, 19 * 60, 'auto'); continue; }
      if (rnd() < .22) { const mid = st + pick([150, 180, 210, 240]), other = pick(['D-101', 'D-102', 'D-103'].filter(x => x !== job)); add(date, who, job, st, mid, '', false); add(date, who, 'DRIVE', mid, mid + 25, '', false); add(date, who, other, mid + 25, stop + 20, '', true); continue; }
      if (rnd() < .1) { add(date, who, 'SHOP', st - 45, st - 10, '', false); add(date, who, 'DRIVE', st - 10, st + 15, '', false); add(date, who, job, st + 15, stop, '', true); continue; }
      add(date, who, job, st, stop);
    }
  }
  const now = new Date().getHours() * 60 + new Date().getMinutes();
  if (wd0 % 6 && now > 430 && now < 19 * 60) people.filter(p => p !== me).forEach((who, i) => add(t, who, i ? 'D-103' : 'D-101', 415 + i * 17, 0));
  if (wd0 % 6 && now > 430) { add(t, me, 'D-101', 420, 690, '', false); add(t, me, 'D-103', 715, now > 19 * 60 ? 930 : 0); }  // two jobs today, the second one not scheduled
  const yd = addDays(t, -1) >= mondayOf(t) ? addDays(t, -1) : mondayOf(t);  // a job someone typed in because it isn't in the app yet
  out.push({ row: row++, date: yd, job: 'NEW', sub: 'Camas library', who: people[2], in: '07:00', out: '15:30', lunch: 30, type: 'Reg', rate: d.pay[people[2]], note: '', flag: '' },
    { row: row++, date: yd, job: 'NEW', sub: 'Camas library', who: people[3], in: '07:00', out: '15:30', lunch: 30, type: 'Reg', rate: d.pay[people[3]], note: '', flag: '' });
  d.hours = out;
  // PTO: balances set 8 weeks ago, a sick day each for two people, and a request waiting for the office.
  const wk8 = addDays(mondayOf(t), -56), nextFri = addDays(mondayOf(t), 11);
  d.pto = people.map((who, i) => ({ row: 4000 + i, date: wk8, who, hours: [16, 9.5, 22, 4][i % 4], kind: 'Balance', status: 'Approved', note: 'Balance set in the app', by: 'Alex Rivera' }));
  d.pto.push({ row: 4100, date: addDays(mondayOf(t), -12), who: people[1], hours: 8, kind: 'Used', status: 'Approved', note: 'Sick', by: 'Alex Rivera' },
    { row: 4101, date: addDays(mondayOf(t), -3 - 7 * 2), who: people[2], hours: 4, kind: 'Used', status: 'Approved', note: 'Dentist', by: 'Alex Rivera' },
    { row: 4102, date: addDays(nextFri, -1), who: me, hours: 8, kind: 'Used', status: 'Requested', note: 'Kid has surgery', by: '' },
    { row: 4103, date: nextFri, who: me, hours: 8, kind: 'Used', status: 'Requested', note: 'Kid has surgery', by: '' },
    { row: 4104, date: addDays(mondayOf(t), 15), who: people[3] || people[0], hours: 8, kind: 'Used', status: 'Requested', note: 'Doctor appointment', by: '' });
}
async function load(manual) {
  if (!S.key) return render();
  if (DEMO && S.data) { render(); if (manual) toast('Demo: nothing to refresh. Your changes stay until you close it.'); return; }
  if (CQ().length) { if (S.qBusy) return render();  // already sending; that send refreshes when it's done
    await flushClock(); if (CQ().length) { S.offline = true; render(); if (manual) toast('No signal. Your sign-in is saved on your phone and sends when you have service.'); return; } }
  if (!DEMO && wBusy()) return render();  // changes are still going to the sheet; that send refreshes when it's done
  let fresh = [];
  try {
    const r = await fetch(DEMO ? 'demo.json' : PREVIEW ? DATA_URL : DATA_URL + '?u=' + encodeURIComponent(S.key), { cache: 'no-store' });
    if (!r.ok) throw new Error('http');
    let d = await r.json();
    if (!DEMO && CQ().length) { S.offline = false; setTimeout(() => load(), 50); return render(); }  // tapped again while this was loading: send that first, then refresh
    if (DEMO) { d = demoDates(d); demoLabor(d); demoVehicles(d); demoSales(d); demoCosts(d); }
    if (DEMO && /[?&]view\b/.test(location.search)) { d.demoUser = 'Sharon'; d.viewOnly = true; }
    if (DEMO) { d.me = d.demoUser; d.canEdit = !/[?&]crew\b/.test(location.search); if (!d.canEdit) { d.myHours = (d.hours || []).filter(h => h.who === d.me).map(({ rate, ...h }) => h); d.myPto = (d.pto || []).filter(p => p.who === d.me); delete d.hours; delete d.pay; delete d.pto; } }
    else if (__PREVIEW__) { d.me = (d.mockKeys || {})[S.key] || null; d.canEdit = (d.mockEditors || []).includes(d.me); if (!d.canEdit) { d.myReceipts = (d.receipts || []).filter(r => r.by === d.me); delete d.receipts; } } // preview only: sample data carries test codes
    // A day scheduled on the Overhead job is a shop day: everyone sees it as Shop and signs in to Shop, never to Overhead (2026-12-18).
    { const oh = new Set(['P-00', ...(d.jobs || []).filter(isOH).map(j => j.id)]); (d.schedule || []).forEach(r => { if (oh.has(r.job)) r.job = 'SHOP'; }); }
    if (!d.canEdit && d.jobs) d.jobs = d.jobs.filter(j => !isOH(j));
    if (d.sales) { Object.assign(d, (SQ.length || S.sBusy) && S.data?.bids ? { bids: S.data.bids, cos: S.data.cos, people: S.data.people, propCfg: S.data.propCfg, costs: S.data.costs, costCt: S.data.costCt, chgs: S.data.chgs } : d.sales); delete d.sales; }  // Sales side (office only)
    if (d.bids) d.bids = d.bids.filter(b => b && b.id).map(bidFill);  // bids typed in the sheet or imported may leave fields out
    S.offline = false;
    if (!d.me) { S.bad = true; S.me = S.data = null; store.set('me', null); store.set('data', null); }
    else { S.bad = false; S.me = d.me; fresh = trackChanges(S.data, d); S.data = d; store.set('me', d.me); store.set('data', d); if (!DEMO && !__PREVIEW__) prefsIn(d.prefs); }
  } catch (e) { S.offline = true; }
  render(); loadWeather();
  if (DEMO && S.data && !S.demoHi) { S.demoHi = true; setTimeout(() => toast('Demo company. Tap around and try anything: nothing is saved.'), S.splashHold ? 3200 : 300); }
  if (fresh.length && document.hidden && navigator.setAppBadge) { S.badge = (S.badge || 0) + fresh.length; navigator.setAppBadge(S.badge).catch(() => {}); }
  if (fresh.length) toast('Schedule updated: ' + (fresh.length > 3 ? fresh.length + ' days changed' : fresh.map(d => fmtDay(d, { weekday: 'short', month: 'short', day: 'numeric' })).join(', ')));
  else if (manual) toast(S.offline ? 'No signal. Showing the last schedule.' : 'Schedule is up to date.');
}

/* ---------- pieces ---------- */
// Prevailing wage: the job's public rate from its tracker tab. Nobody's own pay rate is ever in the feed.
const usd = n => '$' + Number(n).toFixed(2);
const DOLLAR = I('<path d="M12 3v18M16.5 7.5c-.8-1.3-2.4-2-4.5-2-2.6 0-4.2 1.3-4.2 3.1 0 4.5 9 2.3 9 6.8 0 1.9-1.8 3.2-4.6 3.2-2.3 0-4-.8-4.9-2.3"/>', 18);
const pwStrip = j => j?.pw ? `<div class="pw">${DOLLAR}<span class="pwk">Prevailing wage</span><b>${usd(j.pw.rate)}<small>/hr</small></b></div>` : '';
const pwPill = j => j?.pw ? '<span class="pill pwp">PW</span>' : '';
// Each person gets a small initial badge in a steady color of their own.
const AV = ['#4f7f68', '#5b7fa8', '#a8834a', '#9a6a5a', '#7a6fa6', '#4f8a87', '#8c6a86', '#6f7f4f'];
const avColor = n => AV[[...String(n)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % AV.length];
const crewChips = (names, skipMe) => names.filter(n => !(skipMe && n === S.me)).map(n => `<span class="chip${n === S.me ? ' me' : ''}"><i class="av" style="background:${avColor(n)}">${esc(first(n)[0] || '')}</i>${esc(first(n))}</span>`).join('');
const updated = () => {
  if (!S.data?.updated) return '';
  const d = new Date(S.data.updated), t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const day = keyOf(d) === today() ? '' : ' ' + d.toLocaleDateString('en-US', { weekday: 'short' });
  return `<div class="upd${S.offline ? ' off' : ''}">${S.offline ? 'Offline: showing schedule from' : 'Updated'}${day} ${t}</div>`;
};
function assignCard(r, label, small) {
  const j = jobById(r.job);
  if (!j) return `<div class="card${small ? ' sm' : ' hero'}"><div class="kick">${label}</div><div class="jn">No work</div>${r.notes ? `<div class="meta">${esc(r.notes)}</div>` : ''}</div>`;
  const others = r.crew.filter(n => n !== S.me);
  return `<div class="card${small ? ' sm' : ' hero'}${!small && r.date === today() ? ' live' : ''}${S.changed.has(r.date) ? ' chg' : ''}" data-date="${r.date}" data-vt="${j.id}">
    <div class="kick">${label}${S.changed.has(r.date) ? '<strong class="ctag">Updated</strong>' : ''}<span class="time">${time12(r.start).replace(/ (AM|PM)$/, '<small>$1</small>')}</span></div>
    <div class="jn">${jdot(j.id)}${esc(r.title || j.name)}</div>
    <div class="meta">${esc(j.gc ? 'GC: ' + j.gc : '')}</div>
    ${j.address ? `<div class="addr">${PIN}<span>${esc(j.address)}</span></div>` : ''}
    ${wxLine(j, r.date)}
    ${pwStrip(j)}
    ${small || NONJOB[j.id] || j.id === 'NEW' ? '' : `<div class="btns">${j.address ? `<a class="btn go" href="${mapsUrl(j.address)}" target="_blank" rel="noopener">${NAV}Navigate</a>` : '<span></span>'}<button class="btn" data-job="${j.id}">${INFO}Job info</button></div>`}
    ${r.date === today() && r.crew.includes(S.me) ? clockRow(r) : ''}
    ${others.length ? `<div class="with">With ${crewChips(others)}</div>` : ''}
    ${r.notes ? `<div class="note">${WARN}<span>${esc(r.notes)}</span></div>` : ''}
    ${small ? `<div class="btns" style="grid-template-columns:1fr"><button class="btn" data-job="${j.id}">${INFO}Job info</button></div>` : ''}
    ${r.date === today() && r.crew.includes(S.me) && !S.rpTop && r.job === (S.leadJob || mineOn(r.date)[0]?.job) ? rpDay(r.date) : ''}
  </div>`;
}

// Scheduled on more than one job that day: one card that lists every stop in time order, each with its own
// time, place, crew and directions. The clock and the report button sit once at the bottom.
function dayCard(rows, label, small) {
  if (rows.length < 2 || rows.some(r => !r.job)) return rows.map(r => assignCard(r, r.signed ? 'Signed in' : label, small)).join('');
  rows = rows.slice().sort((a, b) => mins(a.start) - mins(b.start));
  const d = rows[0].date, isToday = d === today(), open = isToday ? myOpen() : null;
  const stop = r => { const j = jobById(r.job) || { id: r.job, name: r.job }, others = r.crew.filter(n => n !== S.me), on = open && open.job === r.job;
    return `<div class="stop${on ? ' on' : ''}" style="--jc:${jobColor(j.id)}">
      <div class="stt">${time12(r.start).replace(/ (AM|PM)$/, '<small>$1</small>')}</div>
      <div class="stb"><button class="stj" data-job="${esc(j.id)}">${esc(r.title || j.name)}${pwPill(j)}</button>
        ${on ? '<span class="ston"><i class="cdot"></i>Signed in</span>' : ''}
        ${j.address ? `<div class="sta">${esc(cleanAddr(j.address))}</div>` : ''}
        <div class="stm">${others.length ? `With ${esc(others.map(first).join(', '))}` : 'Just you'}${wxMini(j, d)}</div>
        ${r.notes ? `<div class="stn">${esc(r.notes)}</div>` : ''}</div>
      ${j.address && !NONJOB[j.id] && j.id !== 'NEW' ? `<a class="stgo" href="${mapsUrl(j.address)}" target="_blank" rel="noopener" aria-label="Directions to ${esc(j.name)}">${NAV}</a>` : ''}
    </div>`; };
  const lead = rows.find(r => r.job === S.leadJob) || rows[0];
  return `<div class="card multi${small ? ' sm' : ' hero'}${!small && isToday ? ' live' : ''}${S.changed.has(d) ? ' chg' : ''}" data-date="${d}">
    <div class="kick">${label}${S.changed.has(d) ? '<strong class="ctag">Updated</strong>' : ''}<span class="mjn">${rows.length} jobs</span></div>
    <div class="stops">${rows.map(stop).join('')}</div>
    ${isToday && rows.some(r => r.crew.includes(S.me)) ? clockRow(lead) : ''}
    ${isToday && !S.rpTop ? rpDay(d) : ''}
  </div>`;
}

/* ---------- daily report: sent after leaving a job, tied to that day's assignment ---------- */
const CLIP = I('<path d="M9 4h6v3H9z"/><path d="M9 5.5H6.5v15h11v-15H15"/><path d="M9.5 12l2 2 3.5-4"/>', 18);
const ISSUES = ['Weather', 'Waiting on GC', 'Other trades in the way', 'Site access', 'Short on material', 'Equipment', 'Injury or near miss'];
const rpFor = (job, date) => (S.data?.reports || []).find(x => x.job === job && x.date === date);
// Every job you were on that day: scheduled with you, or signed into (Drive time, Shop and Job not listed don't get reports).
function myJobsOn(date) {
  const ids = [...mineOn(date).map(r => r.job), ...hoursAll().filter(e => e.who === S.me && e.date === date).sort((a, b) => mins(a.in) - mins(b.in)).map(e => e.job)];
  return [...new Set(ids)].filter(id => id && !NONJOB[id] && id !== 'NEW' && jobById(id));
}
// One report button for the whole day. With more than one job it covers all of them.
function rpDay(date = today()) {
  const jobs = myJobsOn(date); if (!jobs.length || viewOnly()) return '';
  if (jobs.length === 1) return rpRow({ job: jobs[0], date });
  const sent = jobs.filter(j => rpFor(j, date)), late = new Date().getHours() >= 14, all = sent.length === jobs.length;
  const names = jobs.map(j => jobById(j)?.name || j).join(', ');
  return `<button class="rpr${all ? ' sent' : late ? ' due' : ''}" data-rpnew="${jobs[0]}|${date}">${CLIP}<span><b>${all ? 'Reports sent' : late ? 'Send today\'s report' : 'Daily report'} · ${jobs.length} jobs</b><small>${all ? esc(names) : sent.length ? `${sent.length} of ${jobs.length} sent · ${esc(names)}` : esc(names)}</small></span><em>${all ? 'Edit' : late ? 'Start' : 'Open'}</em></button>`;
}
function rpRow(r) {  // on today's card: send the report, or see who sent it
  const sent = rpFor(r.job, r.date), late = new Date().getHours() >= 14;
  if (viewOnly() && !sent) return '';
  if (sent) return `<button class="rpr sent" data-rpview="${r.job}|${r.date}">${CLIP}<span><b>Report sent</b><small>${esc(first(sent.by))} · ${new Date(sent.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</small></span><em>View</em></button>`;
  return `<button class="rpr${late ? ' due' : ''}" data-rpnew="${r.job}|${r.date}">${CLIP}<span><b>${late ? 'Send today\'s report' : 'Daily report'}</b><small>${late ? 'Before you leave the site' : 'Fill it out when you wrap up'}</small></span><em>${late ? 'Start' : 'Open'}</em></button>`;
}
function rpState(job, date) {
  const r = rowsOn(date).find(x => x.job === job), x = rpFor(job, date), j = jobById(job) || { scope: [] };
  const signed = hoursAll().filter(e => e.job === job && e.date === date).map(e => e.who);
  const st = { job, date, edit: !!x, crew: x ? [...x.crew] : [...new Set([...(r?.crew || []), ...signed, S.me])], scope: {}, issues: x ? [...x.issues] : [], issueNote: x?.issueNote || '', notes: x?.notes || '', need: x?.need || '', busy: false, err: '' };
  for (const p of x?.progress || []) { const i = (j.scope || []).findIndex(s => (s.scope || s.product) === p.scope && (!p.area || s.area === p.area)); if (i >= 0) st.scope[i] = p.status; }
  return st;
}
// The report covers every job you were on that day; each job is its own tab and is saved as its own report.
function rpNew(job, date) {
  const mine = myJobsOn(date), jobs = mine.includes(job) ? mine : [job];
  S.rpd = { date, jobs, by: Object.fromEntries(jobs.map(j => [j, rpState(j, date)])), cur: job };
  S.rp = S.rpd.by[job]; drawRp();
}
const rpFilled = st => !!(st.notes.trim() || Object.keys(st.scope).length);
function drawRp() {
  const v = S.rp, j = jobById(v.job) || { scope: [] }, w = wxFor(j, v.date), crew = S.data?.crew || [];
  const lines = (j.scope || []).map((s, i) => ({ ...s, i })), areas = [];
  for (const s of lines) { const g = areas[areas.length - 1]; if (g && g.area === s.area) g.items.push(s); else areas.push({ area: s.area, items: [s] }); }
  const st = (i, val, l) => `<button data-rpst="${i}|${val}" aria-pressed="${(v.scope[i] || '') === val}">${l}</button>`;
  showSheet(`<div class="ov" data-act="rpclose"><div class="sheet ed rp" role="dialog" aria-modal="true" aria-labelledby="rpH">
    <div class="sh"><h2 id="rpH">${v.edit && S.rpd.jobs.length < 2 ? 'Edit daily report' : 'Daily report'}</h2><button class="done" data-act="rpclose">Cancel</button></div>
    ${S.rpd.jobs.length > 1 ? `<p class="hint rph">You were on ${S.rpd.jobs.length} jobs ${v.date === today() ? 'today' : 'that day'}. Fill in each one. Send covers all of them.</p><div class="rptabs" role="tablist">${S.rpd.jobs.map(id => { const st = S.rpd.by[id];
      return `<button role="tab" data-rptab="${id}" aria-selected="${id === v.job}">${jdot(id)}<span>${esc(jobById(id)?.name || id)}</span>${rpFilled(st) ? '<i class="rpok">✓</i>' : ''}</button>`; }).join('')}</div>` : ''}
    <div class="rpj">${jdot(j.id)}<span><b>${esc(j.name || v.job)}</b><small>${fmtDay(v.date, { weekday: 'long', month: 'short', day: 'numeric' })}${w ? ` · ${w.hi}°/${w.lo}° · ${w.pop}% rain` : ''}</small></span></div>
    <div class="fl">Crew on site<div class="pick">${crew.map(c => `<button data-rpcrew="${esc(c.name)}" aria-pressed="${v.crew.includes(c.name)}">${esc(first(c.name))}</button>`).join('')}</div></div>
    ${areas.length ? `<div class="fl">Where you're at<div class="rps">${areas.map(g => `<div class="rpa">${esc(g.area)}</div>${g.items.map(s => `<div class="rpl"><span>${esc(s.scope || s.product)}${s.scope && s.product ? `<small>${esc(String(s.product).replace(/\s*\(.*?\)\s*/g, ' ').trim())}</small>` : ''}</span><span class="seg3">${st(s.i, '', 'Not yet')}${st(s.i, 'prog', 'Started')}${st(s.i, 'done', 'Done')}</span></div>`).join('')}`).join('')}</div></div>` : ''}
    <label class="fl">What got done<textarea data-rpf="notes" rows="3" placeholder="Where you left off, anything the next crew should know">${esc(v.notes)}</textarea></label>
    <div class="fl">Anything slow you down?<div class="pick sm">${ISSUES.map(x => `<button data-rpiss="${esc(x)}" aria-pressed="${v.issues.includes(x)}"${x.startsWith('Injury') ? ' class="warn"' : ''}>${esc(x)}</button>`).join('')}</div></div>
    ${v.issues.length ? `<label class="fl">What happened<textarea data-rpf="issueNote" rows="2" placeholder="${v.issues.some(x => x.startsWith('Injury')) ? 'Who, what happened, and if anyone needs to follow up' : 'How long, and what it held up'}">${esc(v.issueNote)}</textarea></label>` : ''}
    <label class="fl">Need for tomorrow<textarea data-rpf="need" rows="2" placeholder="Materials, tools, a lift, more hands">${esc(v.need)}</textarea></label>
    ${v.err ? `<p class="ferr" role="alert">${esc(v.err)}</p>` : ''}
    <div class="btns one"><button class="btn go" data-act="rpsend"${v.busy ? ' disabled' : ''}>${v.busy ? 'Sending…' : S.rpd.jobs.length > 1 ? `Send ${S.rpd.jobs.length} reports` : v.edit ? 'Save changes' : 'Send report'}</button></div>
    <p class="empty" style="margin:2px 0 0;font-size:13px;text-align:center">Shows on the job page for Riley, Paul and the crew.</p>
  </div></div>`);
}
async function rpSend() {
  const D = S.rpd;
  for (const id of D.jobs) { const st = D.by[id], nm = D.jobs.length > 1 ? ` for ${jobById(id)?.name || id}` : '';
    const err = !rpFilled(st) ? `Mark where you're at or write what got done${nm}.` : !st.crew.length ? `Tick who was on site${nm}.` : '';
    if (err) { S.rp = st; D.cur = id; st.err = err; return drawRp(); } }
  const v = S.rp; v.busy = true; v.err = ''; drawRp();
  const done = [];
  try {
    for (const id of D.jobs) {
      const st = D.by[id], j = jobById(id) || { scope: [] };
      const rep = { job: id, date: st.date, by: S.me, at: new Date().toISOString(), crew: st.crew, notes: st.notes.trim(), need: st.need.trim(), issues: st.issues, issueNote: st.issueNote.trim(),
        progress: Object.entries(st.scope).filter(([, s]) => s).map(([i, s]) => ({ area: j.scope[i]?.area || '', scope: j.scope[i]?.scope || j.scope[i]?.product, status: s })) };
      const was = rpFor(id, st.date); if (was) { rep.by = was.by; }
      if (__PREVIEW__ || DEMO) S.data.reports = [...(S.data.reports || []).filter(x => !(x.job === id && x.date === st.date)), rep];
      else {
        const res = await fetch(DATA_URL, { method: 'POST', body: JSON.stringify({ u: S.key, action: 'report', item: rep }) }).then(r => r.json());
        if (!res.ok) throw new Error((D.jobs.length > 1 ? (jobById(id)?.name || id) + ': ' : '') + (res.error || 'Could not send.'));
      }
      done.push(id);
    }
    const edit = D.jobs.every(id => D.by[id].edit), n = D.jobs.length; S.rp = null; S.rpd = null; closeSheet();
    if (__PREVIEW__ || DEMO) render(); else await load();
    toast(edit ? (n > 1 ? 'Reports updated.' : 'Report updated.') : n > 1 ? `${n} reports sent. Thanks.` : 'Report sent. Thanks.');
  } catch (e) {
    D.jobs = D.jobs.filter(id => !done.includes(id)); if (!D.jobs.includes(D.cur)) { D.cur = D.jobs[0]; S.rp = D.by[D.cur]; }
    S.rp.busy = false; v.busy = false; S.rp.err = (S.offline || !navigator.onLine ? 'No signal. Nothing was sent. Try again when you have service, your answers are still here.' : e.message) + (done.length ? ` (${done.length} sent already)` : ''); drawRp();
  }
}
function rpView(job, date) {
  const x = rpFor(job, date), j = jobById(job) || {};
  if (!x) return;
  showSheet(`<div class="ov" data-act="close"><div class="sheet pg ed rp" role="dialog" aria-modal="true" aria-labelledby="rvH">
    <div class="sh"><h2 id="rvH">Daily report</h2><button class="done" data-act="close">Done</button></div>
    ${rpBody(x, j)}
    ${x.by === S.me || canEdit() ? `<div class="btns one"><button class="btn" data-rpnew="${x.job}|${x.date}">${PENCIL}Edit report</button></div>` : ''}
  </div></div>`);
}
function rpBody(x, j) {
  const lab = { prog: 'Started', done: 'Done' };
  return `<div class="rpj">${jdot(j.id || x.job)}<span><b>${esc(j.name || x.job)}</b><small>${fmtDay(x.date, { weekday: 'long', month: 'short', day: 'numeric' })} · sent by ${esc(first(x.by))} at ${new Date(x.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</small></span></div>
    <div class="rvb">
      <div class="rvk">Crew</div><div>${crewChips(x.crew)}</div>
      ${x.progress?.length ? `<div class="rvk">Progress</div><div class="rvp">${x.progress.map(p => `<span class="tag${p.status === 'done' ? ' ok' : ''}">${esc(p.area ? p.area + ': ' : '')}<b>${esc(p.scope)}</b> · ${lab[p.status]}</span>`).join('')}</div>` : ''}
      ${x.notes ? `<div class="rvk">What got done</div><div class="rvt">${esc(x.notes)}</div>` : ''}
      ${x.issues?.length ? `<div class="rvk">Held up by</div><div><div class="rvp">${x.issues.map(s => `<span class="tag tbd">${esc(s)}</span>`).join('')}</div>${x.issueNote ? `<div class="rvt" style="margin-top:6px">${esc(x.issueNote)}</div>` : ''}</div>` : ''}
      ${x.need ? `<div class="rvk">Need tomorrow</div><div class="rvt">${esc(x.need)}</div>` : ''}
    </div>`;
}
// Every daily report in one place (Riley, 2026-12-09), in tabs (2026-12-10): this week and this month (each can step
// back in time), by job and by person. Opening a report and tapping Done comes back to the same tab.
const rpNote = x => esc(x.notes || (x.progress || []).map(p => p.scope).join(', '));
const rpTag = x => x.issues?.length ? `<span class="tag tbd">${esc(x.issues[0])}${x.issues.length > 1 ? ' +' + (x.issues.length - 1) : ''}</span>` : '';
const rpJob = x => `<b class="rpjn">${jdot(x.job)}${esc(jobById(x.job)?.name || x.job)}</b>`;
// show: 'date' (by job), 'job' (by week or month: job name, who sent it), 'jobdate' (by person: job name and date)
function rpItem(x, show = 'date') {
  const day = fmtDay(x.date, { weekday: 'short', month: 'short', day: 'numeric' });
  const left = show === 'job' ? `<span class="d rpw">${esc(first(x.by))}<small>${fmtDay(x.date, { weekday: 'short' })}</small></span>` : `<span class="d">${day}<small>${esc(show === 'jobdate' ? '' : first(x.by))}</small></span>`;
  return `<button class="rpi" data-rpview="${x.job}|${x.date}" data-rpback="1"${show === 'jobdate' ? ` data-rpby="${esc(x.by)}"` : ''}>${left}
    <span class="s">${show === 'date' ? rpNote(x) : rpJob(x) + `<span class="rpnt">${rpNote(x)}</span>`}</span>${rpTag(x)}</button>`;
}
const rpNewest = l => l.sort((a, b) => b.date.localeCompare(a.date) || String(a.by).localeCompare(String(b.by)));
function rpGroups(key = 'job') {
  const by = {};
  for (const x of S.data?.reports || []) (by[x[key]] ||= []).push(x);
  return Object.entries(by).map(([k, l]) => [k, rpNewest(l)]).sort((a, b) => b[1][0].date.localeCompare(a[1][0].date));
}
function rpAllBtn() {
  const g = rpGroups(), n = g.reduce((t, x) => t + x[1].length, 0);
  return `<button class="rbtn rpab" data-act="rpall">${CLIP}<span><b>Daily reports</b><small>${n ? `${n} report${n > 1 ? 's' : ''} on ${g.length} job${g.length > 1 ? 's' : ''} · latest ${fmtDay(g[0][1][0].date, { weekday: 'short', month: 'short', day: 'numeric' })}` : 'No reports yet'}</small></span></button>`;
}
const shortDay = k => fmtDay(k, { month: 'short', day: 'numeric' });
// Computer: a week or month of reports as one sortable table (newest first).
function rpTable(key, list) {
  return dTable(key, [['date', 'Date', 'nw'], ['by', 'Crew', 'nw'], ['job', 'Job'], ['note', 'What got done'], ['iss', 'Issues', 'nw']], list.map(x => ({ a: `data-rpview="${x.job}|${x.date}" data-rpback="1"`,
    c: { date: fmtDay(x.date, { weekday: 'short', month: 'short', day: 'numeric' }), by: `<span class="dnm"><span class="av" style="background:${avColor(x.by)}">${esc(String(x.by || '?')[0])}</span>${esc(first(x.by))}</span>`, job: rpJob(x), note: `<span class="rpdn">${rpNote(x)}</span>`, iss: rpTag(x) || '<span class="mu">–</span>' },
    v: { date: x.date, by: x.by || '', job: jobById(x.job)?.name || x.job, note: rpNote(x), iss: (x.issues || []).join(',') } })), ['date', 'desc'], 'No reports.');
}
function rpWeekTab(all) {
  const a = S.rpW ||= sundayOf(today()), b = addDays(a, 6), cur = a === sundayOf(today());
  const list = all.filter(x => x.date >= a && x.date <= b), days = [...new Set(list.map(x => x.date))].sort().reverse();
  const range = `${shortDay(a)} – ${a.slice(5, 7) === b.slice(5, 7) ? fromKey(b).getDate() : shortDay(b)}`;
  return `<div class="rpnav"><button class="icb" data-rpnav="w|-1" aria-label="Previous week">${L}</button><b>${cur ? 'This week' : a === addDays(sundayOf(today()), -7) ? 'Last week' : 'Week of ' + shortDay(a)}<small>${range} · ${list.length || 'no'} report${list.length === 1 ? '' : 's'}</small></b><button class="icb" data-rpnav="w|1" aria-label="Next week"${cur ? ' disabled' : ''}>${RIGHT}</button></div>
    ${days.length && desk() ? rpTable('rpw', list) : days.length ? days.map(d => `<div class="sec">${fmtDay(d, { weekday: 'long', month: 'short', day: 'numeric' })}${d === today() ? ' · Today' : ''}</div><div class="card rpls">${list.filter(x => x.date === d).map(x => rpItem(x, 'job')).join('')}</div>`).join('')
      : `<p class="empty">No reports ${cur ? 'yet this week' : 'that week'}.</p>`}`;
}
function rpMonthTab(all) {
  const m = S.rpM ||= today().slice(0, 8) + '01', cur = m === today().slice(0, 8) + '01';
  const list = all.filter(x => x.date.slice(0, 7) === m.slice(0, 7)), wks = [...new Set(list.map(x => sundayOf(x.date)))].sort().reverse();
  return `<div class="rpnav"><button class="icb" data-rpnav="m|-1" aria-label="Previous month">${L}</button><b>${fmtDay(m, { month: 'long', year: 'numeric' })}<small>${cur ? 'This month · ' : ''}${list.length || 'no'} report${list.length === 1 ? '' : 's'}</small></b><button class="icb" data-rpnav="m|1" aria-label="Next month"${cur ? ' disabled' : ''}>${RIGHT}</button></div>
    ${wks.length && desk() ? rpTable('rpm', list) : wks.length ? wks.map(w => { const l = list.filter(x => sundayOf(x.date) === w);
      return `<div class="sec">${w === sundayOf(today()) ? 'This week' : 'Week of ' + shortDay(w)} · ${l.length}</div><div class="card rpls">${l.map(x => rpItem(x, 'jobdate')).join('')}</div>`; }).join('')
      : `<p class="empty">No reports ${cur ? 'yet this month' : 'that month'}.</p>`}`;
}
function rpGroupTab(key) {
  const g = rpGroups(key), open = key === 'job' ? S.rpOpen : S.rpOpenBy;
  return g.map(([k, l], i) => { const head = key === 'job' ? `${jdot(k)}<span class="rgn"><b>${esc(jobById(k)?.name || k)}</b>` : `<i class="av" style="background:${avColor(k)}">${esc(k[0] || '')}</i><span class="rgn"><b>${esc(k)}</b>`;
    return `<details class="rpg"${(open ? open === k : i === 0) ? ' open' : ''}><summary>${head}<small>${l.length} report${l.length > 1 ? 's' : ''} · latest ${fmtDay(l[0].date, { weekday: 'short', month: 'short', day: 'numeric' })}</small></span><i class="rgc" aria-hidden="true">${RIGHT}</i></summary>
      <div class="card rpls">${l.map(x => rpItem(x, key === 'job' ? 'date' : 'jobdate')).join('')}</div></details>`; }).join('');
}
function reportsAll() {
  S.rpBack = false; S.dRe = reportsAll;
  const all = rpNewest([...(S.data?.reports || [])]);
  showSheet(`<div class="ov" data-act="close"><div class="sheet pg ed rpall" role="dialog" aria-modal="true" aria-labelledby="raH">
    <div class="sh"><h2 id="raH">Daily reports</h2><button class="done" data-act="close">Done</button></div>
    ${all.length ? ptabs('rpa', [['week', 'Week', rpWeekTab(all)], ['month', 'Month', rpMonthTab(all)], ['job', 'By job', rpGroupTab('job')], ['by', 'By person', rpGroupTab('by')]])
      : '<p class="empty">No daily reports yet. Crew send one from Today after they leave a job.</p>'}
  </div></div>`);
}
function rpSection(j) {  // job page: recent reports, newest first
  const list = rpNewest((S.data?.reports || []).filter(x => x.job === j.id)).slice(0, 6);
  if (!list.length) return '';
  return `<div class="sec">Daily reports</div><div class="card rpls">${list.map(x => rpItem(x).replace(' data-rpback="1"', '')).join('')}</div>`;
}

/* ---------- hours: crew sign in and out of today's job; editors see labor cost and fix anything in the app ---------- */
// Each sign-in is one row on the sheet's Hours tab. The rate is saved on the row when it's made (the job's prevailing
// wage, or the person's own pay rate), so changing a rate later never rewrites past months.
const CLOCK = I('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9.5 2.5h5"/>', 18);
const CLOUD_OFF = I('<path d="M2 2l20 20M5.8 8.2A5 5 0 0 0 6.5 18H17M21.5 15.4A4 4 0 0 0 18 10h-.6A7 7 0 0 0 9.6 5.4"/>', 15);
const BELL = I('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>', 18);

/* ---------- sign-out reminder (phones using the website, mainly iPhones) ----------
   Turned on per phone. Around 5 PM the office's reminder job pushes "Don't forget to sign out" to phones whose
   person is still signed in. iPhones only allow this once the hub is on the home screen and opened from there. */
const VAPID = () => S.data?.pushPub || '';  // set up by the office's reminder job; empty until then
const pushOK = () => !APP && !!VAPID() && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushOnNow = () => !!store.get('push') && pushOK() && Notification.permission === 'granted';
const pushAsk = () => !APP && !desk() && !DEMO && !!VAPID() && (isIOS || ANDROID) && !pushOnNow();
const b64u = s => { const b = atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function pushSet(on) {
  if (S.pushBusy) return; S.pushBusy = true; if ($('.sheet')) settings();
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (on) {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error(isIOS ? 'Notifications are off for MPNW Crew. Turn them on in iPhone Settings, Notifications, MPNW Crew.' : 'Notifications are blocked for the hub. Allow them in your browser settings.');
      sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID()) });
    }
    if (sub) {
      const res = await fetch(DATA_URL, { method: 'POST', body: JSON.stringify({ u: S.key, action: 'push', op: on ? 'on' : 'off', sub: sub.toJSON(), device: isIOS ? 'iPhone' : ANDROID ? 'Android' : 'Computer' }) }).then(r => r.json());
      if (!res.ok) throw new Error(res.error || 'Could not save. Try again.');
      if (!on) await sub.unsubscribe().catch(() => {});
    }
    store.set('push', on ? sub.endpoint : null); buzz();
    toast(on ? "Reminder on. If you're still signed in at 5 PM, you'll get a nudge." : 'Reminder off.');
  } catch (e) { toast(e.message || 'Could not turn on the reminder.'); }
  S.pushBusy = false; if ($('.sheet')) settings(); else render();
}
function pushCard() {
  if (!pushAsk()) return '';
  return `<button class="rbtn" data-act="pushask">${BELL}<span><b>Sign-out reminder</b><small>Get a nudge at 5 PM if you're still signed in.</small></span></button>`;
}
function pushSection() {
  if (APP || DEMO || !VAPID() || viewOnly()) return '';
  const head = '<div class="sec">Sign-out reminder</div>', can = pushOK() && (!isIOS || installed());
  if (!can) return isIOS ? head + `<p class="empty" style="margin:0 0 4px;font-size:14px">Get a nudge at 5 PM if you're still signed in. On iPhone this works once the hub is on your home screen: follow the steps below, open MPNW Crew from the new icon, then turn it on here.</p>` : '';
  const on = pushOnNow(), blocked = Notification.permission === 'denied';
  return head + `<p class="empty" style="margin:0 0 4px;font-size:14px">${on ? "On. If you're still signed in at 5 PM, this phone gets a nudge." : blocked ? (isIOS ? 'Notifications are off for MPNW Crew. Turn them on in iPhone Settings, Notifications, MPNW Crew, then come back here.' : 'Notifications are blocked for the hub in this browser. Allow them, then come back here.') : "Get a nudge at 5 PM if you're still signed in. Nothing comes if you've already signed out."}</p>
    <button class="btn${on ? '' : ' go'}" data-act="${on ? 'pushoff' : 'pushon'}"${S.pushBusy ? ' disabled' : ''}>${S.pushBusy ? 'One moment…' : on ? 'Turn off' : 'Turn on the reminder'}</button>`;
}
const RULES0 = { ot: true, lunch: 30, lunchOver: 5, close: '19:00', burden: 0, shopSubs: ['Shop work', 'Office work', 'Social media'], ptoCarry: 40, salary: ['Paul Murphin'] };
const rules = () => ({ ...RULES0, ...(S.data?.laborRules || {}) });
// Salaried people still sign in (hours kept for records) but are left off the payroll report.
const onSalary = n => (rules().salary || []).includes(n);
const hoursAll = () => canEdit() ? (S.data?.hours || []) : (S.data?.myHours || []);
const mins = t => { const [h, m] = String(t || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const nowHM = () => { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const spanM = e => Math.max(0, (e.out ? mins(e.out) : mins(nowHM())) - mins(e.in));
const worked = e => e.out ? Math.max(0, spanM(e) - (+e.lunch || 0)) / 60 : 0;
const hrs = h => String(Math.round(h * 10) / 10), hrs2 = h => (Math.round(h * 100) / 100).toFixed(2);
const hrsL = h => hrs(h) + (Math.abs(h - 1) < .001 ? ' hr' : ' hrs');
const dur = m => (m >= 60 ? Math.floor(m / 60) + 'h ' : '') + (m % 60) + 'm';
const money0 = n => '$' + Math.round(+n || 0).toLocaleString('en-US');
const myOpen = () => hoursAll().find(e => e.who === S.me && !e.out && e.date === today());
const rateFor = (who, job) => { const j = jobById(job); return j?.pw ? { type: 'PW', rate: j.pw.rate } : { type: 'Reg', rate: +(S.data?.pay || {})[who] || 0 }; };
// Overtime (when on): past 40 hours in a Mon-Sun week, paid at 1.5x. No daily overtime.
function otSplit(list) {
  const on = rules().ot, out = new Map(), by = {};
  for (const e of list) if (e.out) (by[e.who] ||= []).push(e);
  for (const k in by) {
    let wk = '', wkReg = 0;
    for (const e of by[k].sort((a, b) => a.date.localeCompare(b.date) || mins(a.in) - mins(b.in))) {
      const h = worked(e), w = mondayOf(e.date);
      if (w !== wk) { wk = w; wkReg = 0; }
      const reg = on ? Math.min(h, Math.max(0, 40 - wkReg)) : h;
      wkReg += reg; out.set(e, { reg, ot: h - reg });
    }
  }
  return out;
}
const costOf = (e, s) => s ? (s.reg + s.ot * 1.5) * (+e.rate || 0) * (1 + (+rules().burden || 0) / 100) : 0;
const needsLook = e => e.flag === 'auto' || (!e.out && e.date < today());
// Hours worked so far in a person's Mon-Sun week, counting today's open entry up to now.
function weekSoFar(who, list = hoursAll(), d = today()) {
  const w = mondayOf(d), end = addDays(w, 6);
  return list.filter(e => e.who === who && e.date >= w && e.date <= end).reduce((t, e) => t + (e.out ? worked(e) : e.date === today() ? spanM(e) / 60 : 0), 0);
}
// Overtime off: the time an open entry reaches 40 hrs for the week (the day's lunch comes out first when it applies).
// Same math as the sheet script, which signs the person out at that time.
function capAt(e, list = hoursAll()) {
  const r = rules(); if (r.ot) return '';
  const w = mondayOf(e.date), end = addDays(w, 6), mine = list.filter(h => h.who === e.who && h.out && h !== e);
  const left = 2400 - mine.filter(h => h.date >= w && h.date <= end).reduce((t, h) => t + worked(h) * 60, 0);
  if (left <= 0) return e.in;
  const day = mine.filter(h => h.date === e.date);
  let m = mins(e.in) + left; if (!day.some(h => +h.lunch > 0) && day.reduce((n, h) => n + spanM(h), 0) + left > r.lunchOver * 60) m += r.lunch;
  return m >= 1440 ? '' : pad(Math.floor(m / 60)) + ':' + pad(Math.round(m % 60));
}
const hmLeft = h => { const m = Math.max(0, Math.round(h * 60)); return (m >= 60 ? Math.floor(m / 60) + 'h ' : '') + (m % 60) + 'm'; };

// On today's job card (the first one, if there are several) and on the "not scheduled" card: the person's clock.
// Signing in or switching jobs always goes through a confirm sheet where the job can be changed.
function clockRow(r) {
  if (viewOnly()) return '';
  const lead = S.leadJob || mineOn(today()).find(x => x.job)?.job;  // the card on top of Today holds the clock
  if (r && lead && lead !== r.job) return '';
  const def = r?.job || '', all = hoursAll().filter(e => e.who === S.me && e.date === today()), open = all.find(e => !e.out), done = all.filter(e => e.out);
  const capOn = !rules().ot, wkH = capOn ? weekSoFar(S.me) : 0, full = capOn && !open && wkH >= 39.99;
  if (open) { const here = !def || open.job === def, cap = capOn && capAt(open), past = cap && nowHM() >= cap;
    const capw = cap && mins(cap) - mins(nowHM()) <= 240 ? `<p class="capw">${WARN}<span>${past ? `<b>You've reached 40 hrs this week.</b> Overtime is off. You're signed out at ${time12(cap)}.` : `Overtime is off. At 40 hrs this week you'll be signed out automatically, at <b>${time12(cap)}</b>.`}</span></p>` : '';
    return `<div class="clk on"><i class="cdot" aria-hidden="true"></i><span><b>On the clock${here && !open.sub ? '' : ' at ' + esc(here ? open.sub : lineName(open))}</b><small>Since ${time12(open.in)} · <span data-tick="${open.in}">${dur(spanM(open))}</span>${here && def ? '' : ''}</small></span>
      ${capw}${qTag()}${all.length > 1 ? dayRecap(all) : ''}<span class="cbtns"><button class="cbtn ghost" data-act="cswitch">Switch job</button>${goHome()}<button class="cbtn${S.outArm ? ' arm' : ''}" data-clock="out|${open.job}">${S.outArm ? 'Tap to confirm' : 'Sign out'}</button></span></div>`; }
  if (done.length) {
    const h = done.reduce((t, e) => t + worked(e), 0), l = done.reduce((t, e) => t + (+e.lunch || 0), 0);
    return `<div class="clk done">${CLOCK}<span><b>Signed out · ${hrsL(h)}</b><small>${time12(done[0].in)} – ${time12(done[done.length - 1].out)}${l ? ` · ${l}m lunch` : ''}</small></span>
      ${full ? '' : `<button class="cbtn ghost" data-csign="${esc(def)}">Sign in again</button>`}${full ? capFull() : ''}${qTag()}${dayRecap(done)}</div>`;
  }
  if (full) return `<div class="clk cap">${WARN}<span><b>40 hrs reached this week</b><small>Overtime is off, so you can't sign in again until Monday. Talk to the office if you need more hours.</small></span></div>`;
  return `<button class="clk go" data-csign="${esc(def)}">${CLOCK}<span><b>Sign in</b><small>${capOn && wkH >= 32 ? `${hmLeft(40 - wkH)} left this week before 40 hrs` : def ? 'Tap to start your clock' : 'Pick the job you are at'}</small></span><em>${time12(nowHM())}</em></button>`;
}
const capFull = () => `<p class="capw">${WARN}<span><b>40 hrs reached this week.</b> Overtime is off, so you can't sign in again until Monday.</span></p>`;
// Every stop today, in order: where, when, how long.
function dayRecap(list) {
  return `<ol class="crec">${list.slice().sort((a, b) => mins(a.in) - mins(b.in)).map(e => `<li style="--jc:${jobColor(e.job)}"><i class="jsw"></i><span><b>${esc(lineName(e))}</b><small>${time12(e.in)} – ${e.out ? time12(e.out) : 'now'}${e.lunch ? ` · ${e.lunch}m lunch` : ''}</small></span><em>${e.out ? hm(worked(e)) : `<span data-tick="${e.in}">${dur(spanM(e))}</span>`}</em></li>`).join('')}</ol>`;
}
// The confirm sheet. Scheduled jobs come first; any other open job can be picked if plans changed.
function signSheet(mode, def) {
  const open = myOpen(), sched = mineOn(today()).filter(x => x.job).map(x => x.job);
  const f = S.sf = S.sf && S.sf.mode === mode ? S.sf : { mode, job: mode === 'switch' ? '' : (def || sched[0] || ''), sub: '', wt: '', st: '', note: '', q: '', at: '', busy: false };
  const keep = id => id !== open?.job || subsOf(id).length > 1;  // switching parts of the same job is a switch too
  const jobs = (S.data.jobs || []).filter(j => !isOH(j) && (j.status !== 'Complete' || sched.includes(j.id) || j.id === f.job));
  const q = f.q.trim().toLowerCase(), hit = j => !q || [j.name, j.id, j.address, j.gc].some(x => String(x || '').toLowerCase().includes(q));
  const mineJ = jobs.filter(j => sched.includes(j.id) && keep(j.id)), others = jobs.filter(j => !sched.includes(j.id) && keep(j.id) && hit(j))
    .sort((a, b) => (a.status === 'In Progress' ? 0 : 1) - (b.status === 'In Progress' ? 0 : 1) || a.name.localeCompare(b.name));
  const partsOf = id => subsOf(id).filter(x => !(open && open.job === id && open.sub === x));
  const wtChips = id => id === f.job && needWT(id) ? `<div class="sbc sbw" style="--jc:${jobColor(id)}"><span class="sbq">Interior or exterior?</span><span class="sbwr" role="radiogroup" aria-label="Interior or exterior">${WTS.map(x => `<button class="sbj" role="radio" aria-checked="${x === f.wt}" data-pickwt="${x}">${x}</button>`).join('')}</span><span class="sbst" role="radiogroup" aria-label="State"><small>State</small>${['WA', 'OR'].map(x => `<button role="radio" aria-checked="${x === (f.st || stDef(id))}" data-pickst="${x}">${x}</button>`).join('')}</span></div>` : '';
  const chips = id => { const l = id === f.job ? partsOf(id) : []; return (l.length ? `<div class="sbc" role="radiogroup" aria-label="Which part" style="--jc:${jobColor(id)}"><span class="sbq">Which part?</span>${l.map(x => `<button class="sbj" role="radio" aria-checked="${x === f.sub}" data-picksub="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : '') + wtChips(id); };
  const opt = j => `<button class="sjo" role="radio" aria-checked="${j.id === f.job}" data-pickjob="${esc(j.id)}" style="--jc:${jobColor(j.id)}"><i class="sjr"></i><span><b>${esc(j.name)}</b><small>${[city(j.address), j.gc].filter(Boolean).map(esc).join(' · ')}</small></span>${j.pw ? '<span class="pill pwp">PW</span>' : ''}</button>${chips(j.id)}`;
  const j = jobById(f.job), now = nowHM(), at = f.at && f.at < now ? f.at : '', t = time12(at || now), late = at && mins(now) - mins(at) > 0;
  const subs = j ? partsOf(j.id) : [], needName = f.job === 'NEW' && String(f.newName || '').trim().length < 2, needW = needWT(f.job) && !WTS.includes(f.wt);
  const needSub = (subs.length && !subs.includes(f.sub)) || needName || needW;
  const min = mode === 'switch' && open ? open.in : '04:00';
  showSheet(`<div class="ov" data-act="sclose2"><div class="sheet ed sgn" role="dialog" aria-modal="true" aria-labelledby="sgH">
    <div class="sh"><h2 id="sgH">${mode === 'switch' ? 'Switch job' : 'Sign in'}</h2><button class="done" data-act="sclose2">Cancel</button></div>
    ${mode === 'switch' && open ? `<p class="sgnow">${CLOCK}<span>You'll be signed out of <b>${esc(lineName(open))}</b> at ${t} and signed in to the job you pick.</span></p>` : ''}
    ${mineJ.length ? `<div class="sec sgs">${mode === 'switch' ? 'Also on your schedule today' : 'On your schedule today'}</div><div class="sjl" role="radiogroup" aria-label="Scheduled jobs">${mineJ.map(opt).join('')}</div>` : ''}
    <div class="sec sgs">Not on a job</div><div class="sjl njl" role="radiogroup" aria-label="Drive time or shop">${Object.values(NONJOB).filter(x => keep(x.id)).map(x => `<button class="sjo" role="radio" aria-checked="${x.id === f.job}" data-pickjob="${x.id}" style="--jc:${x.color}"><i class="sjr"></i><span><b>${x.name}</b><small>${x.nonjob}</small></span><span class="njic" style="color:${x.color}">${NJ_I[x.id]}</span></button>${chips(x.id)}`).join('')}</div>
    <div class="sec sgs">${mineJ.length ? 'Somewhere else?' : 'Which job are you at?'}</div>
    ${jobs.length > 6 ? `<label class="sgq">${SEARCH}<input data-sq2 value="${esc(f.q)}" placeholder="Search jobs" autocomplete="off" aria-label="Search jobs"></label>` : ''}
    <div class="sjl" role="radiogroup" aria-label="Other jobs">${others.map(opt).join('') || '<p class="empty">No other jobs match.</p>'}</div>
    ${keep('NEW') ? `<div class="sjl njl"><button class="sjo" role="radio" aria-checked="${f.job === 'NEW'}" data-pickjob="NEW" style="--jc:${NEWJOB.color}"><i class="sjr"></i><span><b>Job not listed?</b><small>Type its name. The office adds it to the app.</small></span><span class="njic" style="color:${NEWJOB.color}">${NJ_NEW}</span></button>${f.job === 'NEW' ? `<label class="fl njn">What's the job called?<input data-snew value="${esc(f.newName || '')}" placeholder="Like: Camas library, Suite 340" maxlength="60" autocomplete="off"></label>${wtChips('NEW')}` : ''}</div>` : ''}
    <div class="f2"><label class="fl">${mode === 'switch' ? 'Switched at' : 'Started at'}<input class="tin sgt" data-tpick="sign" data-tmin="${min}" data-tmax="${now}" value="${t}" inputmode="${TOUCH ? 'none' : 'text'}" autocomplete="off" aria-haspopup="listbox"></label>
      <div class="sgtn">${at ? `<b>${Math.round(mins(now) - mins(at))} min earlier than now.</b> The office sees you set it.<button class="sgnw" data-act="cnow">Use now</button>` : 'Started earlier and forgot to tap? Change the time.'}</div></div>
    ${(() => { if (rules().ot) return ''; const left = 40 - weekSoFar(S.me); return left < 10 ? `<p class="hint warnh">${WARN}<span>You have <b>${hmLeft(left)}</b> left this week before 40 hrs. Overtime is off, so the app signs you out when you reach 40.</span></p>` : ''; })()}
    <label class="fl">Note for the office (optional)<input data-sn value="${esc(f.note)}" placeholder="Like: GC moved us to the Camas job" autocomplete="off" maxlength="200"></label>
    <div class="sgsum">${j ? `<span style="--jc:${jobColor(j.id)}"><i class="jsw"></i><b>${f.job === 'NEW' ? 'Not listed' + (String(f.newName || '').trim() ? ': ' + esc(f.newName.trim()) : '') : esc(j.name)}${subs.includes(f.sub) ? ' · ' + esc(f.sub) : ''}${needWT(f.job) && f.wt ? ' · ' + f.wt : ''}</b></span><small>${f.job === 'NEW' ? 'The office matches it to a job · regular pay for now' : j.nonjob ? 'Not a job · regular pay' : j.pw ? 'Prevailing wage job' : 'Regular pay'} · ${t}${late ? ' (set by you)' : ''}${sched.length && !sched.includes(j.id) ? ' · not on your schedule' : ''}</small>` : '<small>Pick a job above.</small>'}${j && needSub ? `<small class="sbn">${needName ? 'Type the job name above.' : subs.length && !subs.includes(f.sub) ? 'Pick which part you are on.' : 'Pick Interior or Exterior.'}</small>` : ''}</div>
    <div class="btns one"><button class="btn go" data-act="csave"${!j || needSub || f.busy ? ' disabled' : ''}>${f.busy ? 'Saving…' : mode === 'switch' ? `Switch at ${t}` : `Sign in at ${t}`}</button></div>
  </div></div>`);
}
// Put the sheet's reply (this person's lines for today) straight into the app, so signing in needs one trip, not two.
function applyClock(res) {
  const k = canEdit() ? 'hours' : 'myHours', list = S.data[k] || [];
  if (res.removed) for (const h of list) if (h.row > res.removed) h.row--;
  if (res.today) S.data[k] = list.filter(h => !(h.who === S.me && h.date === today())).concat(res.today);
  store.set('data', S.data);
}
async function clock(op, job, note, at, sub, wt, st) {
  if (S.clockBusy) return;
  const sw = op === 'in' && myOpen();
  if (op === 'out' && S.outArm !== job) { S.outArm = job; clearTimeout(S.outArmT); S.outArmT = setTimeout(() => { S.outArm = null; render(); }, 3500); buzz(); return render(); }
  S.outArm = null; S.clockBusy = true;
  const tap = nowHM(), body = { u: S.key, action: 'clock', op, job, sub: sub || '', wt: wt || '', st: st || '', date: today(), time: at || tap, at: at || '', note: note || '' };
  try {
    const live = !(__PREVIEW__ || DEMO);
    // Instant: the tap shows right away (worked out on the phone with the sheet's rules) and sends in the background,
    // oldest first. With no signal it simply waits on the phone until there is some.
    if (live) { queueClock(body, tap, true); return; }
    const res = previewClock(body);
    if (!res.ok) throw new Error(res.error || 'Could not save.');
    if (!(__PREVIEW__ || DEMO)) { if (res.today) applyClock(res); else await load(); }  // an older sheet script doesn't send today's lines
    render(); soonLoad(20000);  // the sheet's reply has today's lines; a full refresh follows quietly
    buzz();
    const e = res.entry;
    S.sf = null; if ($('#sheet .sgn')) closeSheet();
    toast(res.removed && op === 'out' ? 'Signed out right away, so that sign-in was removed.' : e?.flag === 'cap40' ? `Signed out at 40 hrs, ${time12(e.out)}. Overtime is off.` : op === 'in' ? `${sw ? 'Switched to ' + lineName({ job, sub }) : 'Signed in'} at ${time12(body.time)}.` : `Signed out. ${hrsL(e ? worked(e) : 0)} today${e?.lunch ? ` after a ${e.lunch} min lunch` : ''}.`);
  } catch (err) { toast(err.message); }
  finally { S.clockBusy = false; }
}
/* Offline sign in/out. With no signal the tap is saved on the phone (clockQ) and shown right away, worked out with the
   same rules as the sheet. It sends, oldest first, as soon as there's signal: when the app opens, comes back online, or
   every 30 seconds while something waits. The sheet counts it at the time it was tapped and ignores repeats. */
const CQ = () => store.get('clockQ') || [];
const OFFLINE = new Error('offline');
async function postT(body, ms = 12000) {  // a weak signal that never answers counts as no signal
  if (viewOnly() && body.action !== 'prefs') return { ok: false, error: VIEW_MSG };
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try { return await fetch(DATA_URL, { method: 'POST', body: JSON.stringify(body), signal: ac.signal }).then(r => r.json()); }
  catch (e) { throw OFFLINE; } finally { clearTimeout(t); }
}
function queueClock(body, tap, instant) {
  if (viewOnly()) return toast(VIEW_MSG);
  const sw = body.op === 'in' && myOpen();
  const res = previewClock(body);  // this phone's copy of the sheet's rules
  if (!res.ok) return toast(res.error);
  if (res.entry) { res.entry.q = 1; if (body.op === 'in') res.entry.row = -Date.now(); }
  // An older sheet script reads "at" but not "tap", so a sign-in still lands at the time it was tapped.
  store.set('clockQ', [...CQ(), { ...body, q: 1, tap, qt: Date.now(), at: body.at || (body.op === 'in' ? body.time : '') }]);
  store.set('data', S.data); buzz();
  S.sf = null; if ($('#sheet .sgn')) closeSheet();
  render();
  const what = body.op === 'in' ? (myOpen() && myOpen() !== res.entry ? 'Switched' : 'Signed in') : 'Signed out';
  const e = res.entry;
  if (instant && navigator.onLine && !S.offline) toast(res.removed && body.op === 'out' ? 'Signed out right away, so that sign-in was removed.' : e?.flag === 'cap40' ? `Signed out at 40 hrs, ${time12(e.out)}. Overtime is off.`
    : body.op === 'in' ? `${sw ? 'Switched to ' + lineName({ job: body.job, sub: body.sub }) : 'Signed in'} at ${time12(body.time)}.` : `Signed out. ${hrsL(e ? worked(e) : 0)} today${e?.lunch ? ` after a ${e.lunch} min lunch` : ''}.`);
  else toast(navigator.onLine && !S.offline ? `${what} at ${time12(body.time)}. Saved on your phone, sending now.` : `No signal. ${what} at ${time12(body.time)}, saved on your phone. It sends when you have service.`);
  if (navigator.onLine) setTimeout(() => load(), instant ? 0 : 300);
}
async function flushClock() {
  if (S.qBusy || DEMO || __PREVIEW__ || !CQ().length) return;
  S.qBusy = true; let sent = 0, bad = 0, lastOp = '', late = S.offline || CQ().some(it => !it.qt || Date.now() - it.qt > 15e3);
  try {
    while (CQ().length) {
      const it = CQ()[0]; let res;
      try { res = await postT(it); } catch { break; }  // still no signal: try again later
      if (!res.ok && res.busy) break;
      if (!res.ok) { bad++; toast(`Your ${it.op === 'in' ? 'sign-in' : 'sign-out'} from ${time12(it.time)} didn't save: ${res.error}`); }
      store.set('clockQ', CQ().slice(1)); sent++; lastOp = it.op;
    }
  } finally { S.qBusy = false; }
  if (sent && !bad && !CQ().length && late) toast(sent > 1 ? 'Signal is back. Your saved sign-ins and sign-outs were sent.' : `Signal is back. Your saved ${lastOp === 'in' ? 'sign-in' : 'sign-out'} was sent.`);
  return sent;
}
const qWait = () => CQ().length && (S.offline || !navigator.onLine || CQ().some(it => !it.qt || Date.now() - it.qt > 15e3));  // a normal tap sends in a second or two, so no note for that
const qTag = () => qWait() ? `<p class="qtag">${CLOUD_OFF}<span>Saved on your phone. It sends when you have signal.</span></p>` : '';
function previewClock(b) {  // preview only: what the sheet script does
  const list = S.data[canEdit() ? 'hours' : 'myHours'] ||= [], r = rules();
  const close = (e, t) => {  // lunch once per day, like the sheet script
    e.out = t; e.lunch = 0; const day = list.filter(h => h.who === e.who && h.date === e.date && h.out && h !== e);
    if (day.reduce((n, h) => n + spanM(h), spanM(e)) > r.lunchOver * 60 && !day.some(h => h.lunch > 0)) e.lunch = r.lunch;
    return e; };
  const open = list.find(e => e.who === S.me && !e.out && e.date === b.date), cap = open && !r.ot && capAt(open, list);
  const shut = t => { if (cap && t > cap) { close(open, cap); open.flag = 'cap40'; return open; } return close(open, t); };
  const drop = () => { list.splice(list.indexOf(open), 1); return { ok: true, removed: true }; };
  if (b.op === 'out') { if (!open) return { ok: false, error: 'You are not signed in.' }; if (mins(b.time) <= mins(open.in)) return drop(); return { ok: true, entry: shut(b.time) }; }
  if (open && mins(b.time) <= mins(open.in)) drop(); else if (open) shut(b.time);
  if (!r.ot && weekSoFar(S.me, list) >= 39.99) return { ok: false, error: "You've reached 40 hrs this week and overtime is off. Talk to the office." };
  const set = b.at ? 'set:' + nowHM() : '';
  const e = { row: 2000 + list.length, date: b.date, job: b.job, sub: b.sub || '', wt: needWT(b.job) ? b.wt : '', st: b.st || stDef(b.job), who: S.me, in: b.time, out: '', lunch: 0, ...rateFor(S.me, b.job), note: b.note || '', flag: set };
  list.push(e); return { ok: true, entry: e };
}
setInterval(() => document.querySelectorAll('[data-tick]').forEach(el => { el.textContent = dur(Math.max(0, mins(nowHM()) - mins(el.dataset.tick))); }), 20e3);

/* Labor tab (Can edit only): a month of hours and cost, regular vs prevailing, by job and person, plus payroll weeks. */
const C_REG = '#2f7be0', C_PW = '#22a861';
// The Office page looks at one week (Mon-Sun, like payroll) by default; switch to a month to see the bigger picture.
const lper = () => store.get('lper') === 'month' ? 'month' : 'week';
function lRange() {
  if (lper() === 'week') {
    const a = S.lweek ||= mondayOf(today()), b = addDays(a, 6), cur = a === mondayOf(today());
    const span = `${fmtDay(a, { month: 'short', day: 'numeric' })} – ${fmtDay(b, a.slice(5, 7) === b.slice(5, 7) ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}`;
    return { a, b, cur, unit: 'week', title: cur ? 'This week' : span, sub: cur ? span : 'Week of ' + span, name: cur ? 'this week' : 'week of ' + span };
  }
  const a = S.lmonth ||= today().slice(0, 8) + '01', f = fromKey(a), b = keyOf(new Date(f.getFullYear(), f.getMonth() + 1, 0)), cur = a.slice(0, 7) === today().slice(0, 7);
  return { a, b, cur, unit: 'month', title: f.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }), sub: cur ? 'This month' : '', name: f.toLocaleDateString('en-US', { month: 'long' }) };
}
const inL = (d, R) => d >= R.a && d <= R.b;
const lperSeg = () => `<div class="seg2 lper" role="group" aria-label="Show a week or a month">${[['week', 'Week'], ['month', 'Month']].map(([v, l]) => `<button data-lper="${v}" aria-pressed="${lper() === v}">${l}</button>`).join('')}</div>`;
// Pages with several sections show them as tabs instead of one long scroll (Riley, 2026-12-09).
// tabs: [id, label, html, badge]. Empty tabs are left out; the picked tab is remembered per page while the app is open.
const PTAB = Object.assign({}, store.get('ptab'));
function ptabs(key, tabs) {
  tabs = tabs.filter(t => t && String(t[2] || '').trim());
  if (!tabs.length) return '';
  const cur = tabs.some(t => t[0] === PTAB[key]) ? PTAB[key] : tabs[0][0];
  return `<div class="ptabs" role="tablist">${tabs.map(([id, l, , n]) => `<button role="tab" data-ptab="${key}|${id}" aria-selected="${id === cur}">${l}${n ? `<span class="ptn">${n}</span>` : ''}</button>`).join('')}</div>
  ${tabs.map(([id, , h]) => `<div class="ptp" role="tabpanel" data-ptp="${key}|${id}"${id === cur ? '' : ' hidden'}>${h}</div>`).join('')}`;
}
function laborScreen() {
  const R = lRange(), all = S.data.hours || [], split = otSplit(all);
  const list = all.filter(e => inL(e.date, R)), t = { Reg: { h: 0, c: 0 }, PW: { h: 0, c: 0 } }, jobs = {}, ppl = {};
  let ot = 0;
  for (const e of list) {
    const s = split.get(e), h = worked(e), c = costOf(e, s), k = e.type === 'PW' ? 'PW' : 'Reg';
    t[k].h += h; t[k].c += c; ot += s?.ot || 0;
    const J = jobs[e.job] ||= { h: 0, c: 0 }; J.h += h; J.c += c;
    const P = ppl[e.who] ||= { h: 0, c: 0, ot: 0, pw: 0 }; P.h += h; P.c += c; P.ot += s?.ot || 0; if (k === 'PW') P.pw += h;
  }
  const H = t.Reg.h + t.PW.h, Ct = t.Reg.c + t.PW.c, fix = all.filter(needsLook), live = all.filter(e => !e.out && e.date === today());
  const wk0 = mondayOf(today()), near = [...new Set(all.filter(e => e.date >= wk0).map(e => e.who))].map(n => [n, weekSoFar(n, all)]).filter(x => x[1] >= 32).sort((a, b) => b[1] - a[1]);
  const nearTxt = h => h >= 40 ? (rules().ot ? `+${hm(h - 40)} OT` : '40 reached') : `${hm(40 - h)} left`;
  const thisMonth = R.cur, mName = R.name, weeks = [];
  if (R.unit === 'week') { for (let i = 5; i >= 0; i--) { const w = addDays(R.a, -7 * i); if (w <= today()) weeks.push(w); } }  // the 6 weeks up to this one
  else for (let w = mondayOf(R.a); w <= R.b; w = addDays(w, 7)) if (w <= today()) weeks.push(w);
  const payList = `<div class="card">${weeks.length ? weeks.slice().reverse().map(w => { const end = addDays(w, 6), ready = addDays(w, 7);
      return `<button class="lr" data-tsweek="${w}"><span class="ln">${CLIP}<span>${fmtDay(w, { month: 'short', day: 'numeric' })} – ${fmtDay(end, { month: 'short', day: 'numeric' })}<small>${ready <= today() ? 'Ready ' + fmtDay(ready, { weekday: 'short', month: 'short', day: 'numeric' }) + ', 6 AM' : 'This week, so far'}</small></span></span><em>${(() => { const pp = weekPeople(w), k = pp.filter(x => reviewed(w, x)).length; return pp.length && k === pp.length ? 'Reviewed' : ready <= today() ? `Review ${k}/${pp.length}` : 'Preview'; })()}</em></button>`; }).join('') : '<div class="empty">No payroll weeks yet.</div>'}</div>`;
  const nearSub = rules().ot ? 'Overtime starts at 40' : 'Overtime is off. They are signed out at 40';
  if (desk()) return laborDesk({ R, t, H, Ct, ot, fix, live, thisMonth, mName, weeks, jobs, ppl, near, nearTxt, nearSub });
  const row = (attrs, icon, name, sub, h, c, col) => `<button class="lr lrw" ${attrs}><span class="ln">${icon}<span><b class="lnn">${name}</b><small>${hrsL(h)}${sub ? ' · ' + sub : ''}</small></span></span><span class="lc">${money0(c)}</span>${Ct ? `<i class="lsh"><i style="width:${Math.max(2, Math.round(c / Ct * 100))}%;background:${col || 'var(--green2)'}"></i></i>` : ''}</button>`;
  $('#app').innerHTML = `<header class="band">${TOPO('bar')}<div class="w"><div class="top">${LOGO}<span class="tbtns"><button class="icb" data-act="lrates" aria-label="Pay rates and rules" title="Pay rates and rules">${DOLLAR}</button><button class="icb" data-act="settings" aria-label="Settings">${GEAR}</button></span></div>
    <div class="wk"><button data-act="lprev" aria-label="Previous ${R.unit}">${L}</button><b>${R.title}<br>${thisMonth ? `<span class="mt">${R.sub}</span>` : `<button class="jt" data-act="lnow">Back to this ${R.unit}</button>`}</b><button data-act="lnext" aria-label="Next ${R.unit}"${thisMonth ? ' disabled' : ''}>${RIGHT}</button></div></div></header>
  <main class="w lab"><div class="col">${lperSeg()}
    <div class="card ltot"><div class="kick">Labor cost · ${mName}${thisMonth ? ' so far' : ''}</div>
      <div class="ctot"><b>${money(Ct)}</b><span>${hrsL(H)}${ot ? ` · ${hrs(ot)} OT` : ''}</span></div>
      ${H ? `<div class="cbar"><i style="flex:${t.Reg.c || .001};background:${C_REG}"></i><i style="flex:${t.PW.c || .001};background:${C_PW}"></i></div>` : ''}
      <div class="lsp"><div><i style="background:${C_REG}"></i><span>Regular</span><b>${money0(t.Reg.c)}</b><small>${hrsL(t.Reg.h)}</small></div><div><i style="background:${C_PW}"></i><span>Prevailing wage</span><b>${money0(t.PW.c)}</b><small>${hrsL(t.PW.h)}</small></div></div>
      ${rules().burden ? `<p class="lnote">Includes a ${rules().burden}% markup for payroll taxes and insurance.</p>` : ''}${salesOn() ? `<button class="lnk cgo" data-cx="costs">All costs, not just labor ›</button>` : ''}</div>
    ${(() => { const todoN = notListed().length + fix.length + (near.length ? 1 : 0), ptoN = ptoGroups(ptoPending()).length;
      const todo = `    ${nlLabor()}
    ${fix.length ? `<div class="sec">Needs a look</div><div class="card lfix">${fix.map(e => `<button class="lr warn" data-tsfix="${esc(e.who)}|${e.date}"><span class="ln">${WARN}<span>${esc(first(e.who))} · ${fmtDay(e.date, { weekday: 'short', month: 'short', day: 'numeric' })}<small>${e.flag === 'auto' ? `Forgot to sign out. Closed at ${time12(e.out)}.` : 'Still signed in from an earlier day.'} ${esc(jobById(e.job)?.name || e.job)}</small></span></span><em>Fix</em></button>`).join('')}</div>` : ''}
    ${near.length ? `<div class="sec">Close to 40 hrs this week${rules().ot ? '' : ' · overtime off'}</div><div class="card lnear">${near.map(([n, h]) => `<button class="lr${h >= 40 ? ' warn' : ''}" data-tsfix="${esc(n)}|${today()}"><span class="ln"><i class="av" style="background:${avColor(n)}">${esc(n[0])}</i><span>${esc(first(n))}<small>${hm(h)} this week${h >= 40 && !rules().ot ? ' · signed out at 40' : ''}</small></span></span><em>${nearTxt(h)}</em></button>`).join('')}</div>` : ''}
    ${thisMonth && live.length ? `<div class="sec">On the clock now</div><div class="card">${live.map(e => `<button class="lr" data-tsfix="${esc(e.who)}|${e.date}"><span class="ln"><i class="av" style="background:${avColor(e.who)}">${esc(e.who[0])}</i><span>${esc(first(e.who))}<small>${jdot(e.job)}${esc(jobById(e.job)?.name || e.job)} · since ${time12(e.in)}</small></span></span><span class="lh live"><i class="cdot"></i><span data-tick="${e.in}">${dur(spanM(e))}</span></span></button>`).join('')}</div>` : ''}`;
      return ptabs('ov', [
        ['todo', 'To do', todo.trim() || `<div class="card calm"><div class="empty" style="margin:0">Nothing needs you right now.</div></div>`, todoN],
        ['jobs', 'Jobs', `<div class="card">${Object.keys(jobs).length ? Object.entries(jobs).sort((a, b) => b[1].c - a[1].c).map(([id, v]) => { const j = jobById(id);
      return row(`data-lsheet="job|${id}"`, jdot(id).replace('class="sw"', 'class="sw big"'), esc(j?.name || id), j?.pw ? `<span class="pwt">PW ${usd(j.pw.rate)}/hr</span>` : id === 'NEW' ? 'Needs matching' : j?.nonjob ? 'Not a job' : 'Regular', v.h, v.c, jobColor(id)); }).join('') : `<div class="empty">No hours yet this ${R.unit}.</div>`}</div>`],
        ['people', 'People', `<div class="card">${Object.keys(ppl).length ? Object.entries(ppl).sort((a, b) => b[1].h - a[1].h).map(([n, v]) =>
      row(`data-tsp="${esc(n)}"`, `<i class="av" style="background:${avColor(n)}">${esc(n[0])}</i>`, esc(n), [(S.data.pay || {})[n] ? usd(S.data.pay[n]) + '/hr' : 'No pay rate yet', v.ot ? `<span class="ott">${hrs(v.ot)} OT</span>` : v.pw && hrs(v.pw) + ' PW'].filter(Boolean).join(' · '), v.h, v.c, avColor(n))).join('') : `<div class="empty">No hours yet this ${R.unit}.</div>`}</div>
    ${ptoLabor()}`, ptoN],
        ['pay', 'Payroll', `<div class="sec">Payroll reports</div>${payList}<button class="btn lrb" data-act="lrates">${DOLLAR}Pay rates and rules</button>`],
        ['veh', 'Vehicles', vehLabor() || '<div class="card"><div class="empty">No vehicles yet.</div></div>']]); })()}
  </div></main>`;
}
// Computer layout: a toolbar of actions, one row of totals, then tables you can scan and click.
function laborDesk({ R, t, H, Ct, ot, fix, live, thisMonth, mName, weeks, jobs, ppl, near, nearTxt, nearSub }) {
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0, pay = S.data.pay || {};
  const kpi = (l, v, sub, c) => `<div class="dk"><span>${c ? `<i style="background:${c}"></i>` : ''}${l}</span><b>${v}</b><small>${sub}</small></div>`;
  const jobRows = Object.entries(jobs).sort((a, b) => b[1].c - a[1].c).map(([id, v]) => { const j = jobById(id);
    return `<tr data-lsheet="job|${esc(id)}"><td><span class="dj">${jdot(id)}<b>${esc(j?.name || id)}</b><small>${id === 'NEW' ? 'Needs matching' : j?.nonjob ? 'Not a job' : esc(id)}</small></span></td><td>${j?.pw ? `<span class="pill pwp">PW ${usd(j.pw.rate)}</span>` : '<span class="dmute">Regular</span>'}</td><td class="n">${hrs(v.h)}</td><td class="n"><b>${money0(v.c)}</b></td><td class="n dbar"><i style="width:${pct(v.c, Ct)}%;background:${jobColor(id)}"></i></td></tr>`; }).join('');
  const pplRows = Object.entries(ppl).sort((a, b) => b[1].h - a[1].h).map(([n, v]) =>
    `<tr data-tsp="${esc(n)}"><td><span class="dj"><i class="av" style="background:${avColor(n)}">${esc(n[0])}</i><b>${esc(n)}</b></span></td><td class="n dmute">${pay[n] ? usd(pay[n]) : '—'}</td><td class="n">${hrs(v.h)}</td><td class="n">${v.pw ? hrs(v.pw) : '–'}</td><td class="n">${v.ot ? `<span class="dot">${hrs(v.ot)}</span>` : '–'}</td><td class="n"><b>${money0(v.c)}</b></td></tr>`).join('');
  const weeksRows = weeks.slice().reverse().map(w => { const end = addDays(w, 6), ready = addDays(w, 7), done = ready <= today();
    return `<tr data-tsweek="${w}"><td><b>${fmtDay(w, { month: 'short', day: 'numeric' })} – ${fmtDay(end, { month: 'short', day: 'numeric' })}</b></td><td class="dmute">${done ? 'Ready ' + fmtDay(ready, { weekday: 'short', month: 'short', day: 'numeric' }) : 'This week, so far'}</td><td class="n"><span class="dlink">${(() => { const pp = weekPeople(w), k = pp.filter(x => reviewed(w, x)).length; return pp.length && k === pp.length ? 'Reviewed · open' : done ? `Review ${k}/${pp.length}` : 'Preview'; })()}</span></td></tr>`; }).join('');
  $('#app').innerHTML = `<header class="band dlh">${TOPO('lab')}<div class="w"><div class="dtool">
      <div class="dmn"><button class="icb" data-act="lprev" aria-label="Previous ${R.unit}">${L}</button><button class="icb" data-act="lnext" aria-label="Next ${R.unit}"${thisMonth ? ' disabled' : ''}>${RIGHT}</button>
        <h1>${R.title}</h1>${thisMonth ? `<span class="mt">${R.sub}</span>` : `<button class="jt" data-act="lnow">Back to this ${R.unit}</button>`}</div>
      <div class="dact">${lperSeg()}<button class="dbtn" data-act="rpall">${CLIP}Reports</button><button class="dbtn" data-act="lrates">${DOLLAR}Pay rates</button><button class="dbtn" data-act="hadd">${PLUS}Add hours</button>${dEditBtns('ov')}<button class="icb" data-act="settings" aria-label="Settings">${GEAR}</button></div></div></div></header>
  <main class="w dlab">${dGrid('ov', { okpi: `<section class="dkpi"><div class="dk big"><span>Labor cost · ${mName}${thisMonth ? ' so far' : ''}</span><b>${money(Ct)}</b>${salesOn() ? `<button class="lnk cgo" data-cx="costs">All costs, not just labor ›</button>` : ''}${H ? `<div class="cbar"><i style="flex:${t.Reg.c || .001};background:${C_REG}"></i><i style="flex:${t.PW.c || .001};background:${C_PW}"></i></div>` : ''}</div>
      ${kpi('Regular', money0(t.Reg.c), hrsL(t.Reg.h), C_REG)}${kpi('Prevailing wage', money0(t.PW.c), hrsL(t.PW.h), C_PW)}${kpi('Hours', hrs(H), Object.keys(ppl).length + ' people')}${kpi('Overtime', hrs(ot), ot ? 'over 40 hrs a week' : 'none yet')}</section>`,
    nl: nlLabor(true),
    fix: `${fix.length ? `<section class="dpan warn"><h2>${WARN}Needs a look <span>${fix.length}</span></h2>${fix.map(e => `<button class="drow" data-tsfix="${esc(e.who)}|${e.date}"><b>${esc(first(e.who))}</b><span>${fmtDay(e.date, { weekday: 'short', month: 'short', day: 'numeric' })} · ${e.flag === 'auto' ? `forgot to sign out, closed ${time12(e.out)}` : 'still signed in'}</span><em>Fix</em></button>`).join('')}</section>` : ''}`,
    near: `${near.length ? `<section class="dpan dnear"><h2>Close to 40 hrs <span>${near.length}</span></h2><p class="dsub">${nearSub}.</p>${near.map(([n, h]) => `<button class="drow" data-tsfix="${esc(n)}|${today()}"><i class="av" style="background:${avColor(n)}">${esc(n[0])}</i><b>${esc(first(n))}</b><span>${hm(h)} this week</span><em class="${h >= 40 ? 'over' : ''}">${nearTxt(h)}</em></button>`).join('')}</section>` : ''}`,
    live: `<section class="dpan"><h2>On the clock now <span>${thisMonth ? live.length : 0}</span></h2>${thisMonth && live.length ? live.map(e => `<button class="drow" data-tsfix="${esc(e.who)}|${e.date}"><i class="av" style="background:${avColor(e.who)}">${esc(e.who[0])}</i><b>${esc(first(e.who))}</b><span>${jdot(e.job)}${esc(jobById(e.job)?.name || e.job)}</span><em class="live"><i class="cdot"></i><span data-tick="${e.in}">${dur(spanM(e))}</span></em></button>`).join('') : '<p class="dempty">Nobody is signed in right now.</p>'}</section>`,
    pto: ptoLabor(true),
    veh: vehLabor(true),
    pay: `<section class="dpan"><h2>Payroll reports</h2>${weeksRows ? `<table class="dtab"><tbody>${weeksRows}</tbody></table>` : '<p class="dempty">No payroll weeks yet.</p>'}</section>`,
    byjob: `<section class="dpan"><h2>By job</h2>${jobRows ? `<table class="dtab"><thead><tr><th>Job</th><th>Pay</th><th class="n">Hours</th><th class="n">Cost</th><th class="n">Share</th></tr></thead><tbody>${jobRows}</tbody></table>` : `<p class="dempty">No hours yet this ${R.unit}.</p>`}</section>`,
    byperson: `<section class="dpan"><h2>By person</h2>${pplRows ? `<table class="dtab"><thead><tr><th>Person</th><th class="n">Rate</th><th class="n">Hours</th><th class="n">PW hrs</th><th class="n">OT</th><th class="n">Cost</th></tr></thead><tbody>${pplRows}</tbody></table>` : `<p class="dempty">No hours yet this ${R.unit}.</p>`}</section>` }, [['okpi', 'byjob', 'byperson'], ['nl', 'fix', 'near', 'live', 'pto', 'veh', 'pay']], [62, 38])}</main>`;
}
// A list of entries for one job or one person this month, each one tappable to fix.
function laborList(kind, key) {
  S.lsheet = kind + '|' + key;
  const R = lRange(), split = otSplit(S.data.hours || []), list = (S.data.hours || []).filter(e => inL(e.date, R) && e[kind] === key).sort((a, b) => b.date.localeCompare(a.date) || mins(b.in) - mins(a.in));
  const title = kind === 'job' ? (jobById(key)?.name || key) : key, tot = list.reduce((t, e) => t + worked(e), 0), cost = list.reduce((t, e) => t + costOf(e, split.get(e)), 0);
  showSheet(`<div class="ov" data-act="lclose"><div class="sheet pg ed lpop" role="dialog" aria-modal="true" aria-labelledby="lH">
    <div class="sh"><h2 id="lH">${kind === 'job' ? jdot(key) : ''}${esc(title)}</h2><button class="done" data-act="lclose">Done</button></div>
    <p class="sub">${R.unit === 'week' ? R.sub : R.title} · ${hrsL(tot)} · ${money(cost)}</p>
    <div class="card hl">${list.map(e => { const s = split.get(e);
      return `<button class="he${needsLook(e) ? ' warn' : ''}" data-hrow="${e.row}"><span class="hd">${fmtDay(e.date, { weekday: 'short' })}<b>${+e.date.slice(8)}</b></span>
        <span class="hm"><b>${kind === 'job' ? esc(first(e.who)) + (e.sub ? ' · ' + esc(e.sub) : '') : esc(lineName(e))}</b><small>${time12(e.in)} – ${e.out ? time12(e.out) : 'still in'}${e.lunch ? ` · ${e.lunch}m lunch` : ''}${e.type === 'PW' ? ' · PW' : ''}${e.flag === 'auto' ? ' · auto sign-out' : ''}</small></span>
        <span class="hh">${e.out ? hrs(worked(e)) : '—'}${s?.ot ? `<small>${hrs(s.ot)} OT</small>` : ''}</span></button>`; }).join('') || '<div class="empty">Nothing this month.</div>'}</div>
    <div class="btns one"><button class="btn" data-act="hadd">${PLUS}Add hours${kind === 'who' ? ' for ' + esc(first(key)) : ''}</button></div>
  </div></div>`);
}
// Add or fix one entry. Everything is editable here, so nobody has to open the sheet.
function hoursForm(e) {
  const pre = S.lsheet ? S.lsheet.split('|') : [], r = rules();
  const v = e ? { ...e, wt: needWT(e.job) ? lineWT(e) : '', st: lineST(e), lunch: String(e.lunch || 0), rate: e.rate ? (+e.rate).toFixed(2) : '' }
    : { who: pre[0] === 'who' || pre[0] === 'ts' ? pre[1] : '', job: pre[0] === 'job' ? pre[1] : '', sub: '', date: S.hdate || today(), in: '07:00', out: '15:30', lunch: String(r.lunch), type: 'Reg', rate: '', note: '' };
  if (!e && v.job) Object.assign(v, rateFor(v.who, v.job), { rate: String(rateFor(v.who, v.job).rate || ''), wt: wtDef(v.job), st: stDef(v.job) });
  if (!e && !v.job) v.st = 'WA';
  S.hf = { row: e?.row || null, v, del: false, busy: false, err: '', back: S.lsheet };
  drawHours();
}
function drawHours() {
  const f = S.hf, v = f.v, crew = (S.data.crew || []), jobs = (S.data.jobs || []).filter(j => !isOH(j) || j.id === v.job);
  const opt = (val, l, sel) => `<option value="${esc(val)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
  const fake = { ...v, lunch: +v.lunch || 0 }, h = v.out ? worked(fake) : 0;
  const cost = (+v.rate || 0) * h, was = f.row && (S.data.hours || []).find(e => e.row === f.row);
  showSheet(`<div class="ov" data-act="hclose"><div class="sheet ed lpop" role="dialog" aria-modal="true" aria-labelledby="hH">
    <div class="sh"><h2 id="hH">${f.row ? 'Fix hours' : 'Add hours'}</h2><button class="done" data-act="hclose">Cancel</button></div>
    ${was && needsLook(was) ? `<p class="hint warnh">${WARN}<span>${was.flag === 'auto' ? `${esc(first(was.who))} forgot to sign out, so the app closed it at ${time12(was.out)}. Set the real sign-out time.` : `${esc(first(was.who))} is still signed in from ${fmtDay(was.date, { weekday: 'long' })}. Set the real sign-out time.`}</span></p>` : ''}
    <div class="f2"><label class="fl">Person<select data-hf="who">${opt('', 'Pick', !v.who)}${crew.map(c => opt(c.name, c.name, c.name === v.who)).join('')}</select></label>
      <label class="fl">Date<input type="date" data-hf="date" value="${v.date}" max="${today()}"></label></div>
    <label class="fl">Job<select data-hf="job">${opt('', 'Pick a job', !v.job)}${v.job === 'NEW' ? opt('NEW', 'Not listed: ' + (v.sub || '?'), true) : ''}${Object.values(NONJOB).map(j => opt(j.id, j.name, j.id === v.job)).join('')}${jobs.map(j => opt(j.id, `${j.id} · ${j.name}${j.pw ? ' (PW)' : ''}`, j.id === v.job)).join('')}</select></label>
    ${subsOf(v.job).length || v.sub ? `<label class="fl">Part of the job<select data-hf="sub">${opt('', 'None', !v.sub)}${[...new Set([...subsOf(v.job), v.sub].filter(Boolean))].map(x => opt(x, x, x === v.sub)).join('')}</select></label>` : ''}
    <div class="f2 hwst">${needWT(v.job) ? `<div class="fl">Interior or exterior<div class="seg2" role="group" aria-label="Interior or exterior">${WTS.map(x => `<button data-hwt="${x}" aria-pressed="${x === v.wt}">${x}</button>`).join('')}</div></div>` : `<div class="fl">Interior or exterior<div class="hwn">– (not a job)</div></div>`}
      <label class="fl">State<select data-hf="st">${[...new Set(['WA', 'OR', v.st].filter(Boolean))].map(x => opt(x, x, x === v.st)).join('')}</select></label></div>
    <div class="f2"><label class="fl">Signed in<input type="time" data-hf="in" value="${v.in}"></label>
      <label class="fl">Signed out<input type="time" data-hf="out" value="${v.out}"></label></div>
    <div class="fl">Pay<div class="seg2" role="group" aria-label="Pay type"><button data-htype="Reg" aria-pressed="${v.type !== 'PW'}">Regular</button><button data-htype="PW" aria-pressed="${v.type === 'PW'}">Prevailing wage</button></div></div>
    <div class="f2"><label class="fl">Rate<span class="amt"><i>$</i><input data-hf="rate" inputmode="decimal" value="${esc(v.rate)}" placeholder="0.00" autocomplete="off"><i class="u">/hr</i></span></label>
      <label class="fl">Unpaid lunch<select data-hf="lunch">${[0, 15, 30, 45, 60].map(m => opt(String(m), m ? m + ' min' : 'None', String(m) === String(v.lunch))).join('')}</select></label></div>
    <label class="fl">Note<input data-hf="note" value="${esc(v.note || '')}" placeholder="Optional, like drive time or a call-back" autocomplete="off"></label>
    <div class="hsum"><span>${v.out ? `<b>${hrsL(h)}</b> worked` : 'Still signed in'}</span><span>${v.out && v.rate ? `<b>${money(cost)}</b> at straight time` : ''}</span></div>
    ${f.err ? `<p class="ferr" role="alert">${esc(f.err)}</p>` : ''}
    <div class="btns ${f.row ? '' : 'one'}"><button class="btn go" data-act="hsave"${f.busy ? ' disabled' : ''}>${f.busy ? 'Saving…' : 'Save hours'}</button>${f.row ? `<button class="btn del" data-act="hdel"${f.busy ? ' disabled' : ''}>${f.del ? 'Tap again to delete' : 'Delete'}</button>` : ''}</div>
  </div></div>`);
}
function hoursCheck(v, strict) {
  if (!v.who) return 'Pick who worked.';
  if (!v.job) return 'Pick the job.';
  if (strict && needWT(v.job) && !WTS.includes(v.wt)) return 'Pick Interior or Exterior.';
  if (!v.date || v.date > today()) return 'Pick the day they worked.';
  if (!v.in) return 'Set the sign-in time.';
  if (v.out && mins(v.out) <= mins(v.in)) return 'Sign-out has to be after sign-in.';
  if (!v.out && v.date < today()) return 'Set the sign-out time.';
  const r = String(v.rate).replace(/[$,\s]/g, ''); if (r !== '' && !(+r >= 0)) return 'Rate should be a number, like 29.50.'; v.rate = r;
  return '';
}
// Undo: every hours fix shows a toast with Undo for a few seconds. Undo puts the line back the way it was and saves that.
const hSnap = e => Object.fromEntries(['who', 'job', 'sub', 'wt', 'st', 'date', 'in', 'out', 'lunch', 'type', 'rate', 'note', 'flag'].map(k => [k, e[k]]));
const hRedraw = () => { if (S.ts && $('#sheet .tsw')) timesheet(); else { render(); if (S.lsheet && $('#sheet .lpop')) { const [k, v] = S.lsheet.split('|'); laborList(k, v); } } };
function hUndoEdit(e, before, msg) { toast(msg, { label: 'Undo', fn: () => { if (e.gone) return; Object.assign(e, before, { src: '' }); hoursPut(e); hRedraw(); toast('Change undone.'); } }); }
function hUndoAdd(line, msg) { toast(msg, { label: 'Undo', fn: () => { if (line.gone) return; hoursDel(line); hRedraw(); toast('Line removed.'); } }); }
function hUndoDel(e, msg) { const copy = hSnap(e); toast(msg, { label: 'Undo', fn: () => { const line = { ...copy, row: 0, tmp: 'u' + Date.now() }; (S.data.hours ||= []).push(line); hoursPut(line); hRedraw(); toast('Line put back.'); } }); }
function hoursSave(del) {
  const f = S.hf; f.err = del ? '' : hoursCheck(f.v, true); if (f.err) return drawHours();
  const it = { ...f.v, lunch: +f.v.lunch || 0, rate: +f.v.rate || 0, flag: '' };
  const e = f.row && (S.data.hours || []).find(x => x.row === f.row);
  let undo;
  if (del) { if (e) { hoursDel(e); undo = () => hUndoDel(e, 'Deleted.'); } }
  else if (e) { const before = hSnap(e); e.sv ||= { who: e.who, date: e.date }; Object.assign(e, it, { src: '' }); hoursPut(e); undo = () => hUndoEdit(e, before, 'Hours saved.'); }
  else { const line = { ...it, row: 0, tmp: 'n' + Date.now() }; (S.data.hours ||= []).push(line); hoursPut(line); undo = () => hUndoAdd(line, 'Hours saved.'); }
  S.hf = null; render(); backTo(f.back);
  buzz(); if (undo) undo(); else toast(del ? 'Deleted.' : 'Hours saved.');
}
function previewHours(b) {
  const list = S.data.hours ||= [], i = list.findIndex(e => e.row === b.row);
  if (i >= 0) unreviewLocal(list[i].who, list[i].date); if (b.item) unreviewLocal(b.item.who, b.item.date);
  if (b.queued) return { ok: true, entry: b.op === 'add' ? { ...b.item, row: 3000 + list.length + Math.floor(Math.random() * 1000) } : null };  // timesheet lines are already updated in the list
  if (b.op === 'delete') { if (i >= 0) list.splice(i, 1); return { ok: true }; }
  if (i >= 0) Object.assign(list[i], b.item); else list.push({ ...b.item, row: 3000 + list.length });
  return { ok: true };
}
// Pay rates (per person), prevailing wage (per job) and the rules, all in one place.
function ratesForm() {
  const r = rules(), pay = S.data.pay || {};
  S.rf = S.rf || { pay: Object.fromEntries((S.data.crew || []).map(c => [c.name, pay[c.name] ? (+pay[c.name]).toFixed(2) : ''])),
    ...Object.fromEntries(Object.entries(r).map(([k, x]) => [k, Array.isArray(x) ? x.join(', ') : String(x)])), salary: [...(r.salary || [])], err: '', busy: false };
  const f = S.rf, opt = (val, l, sel) => `<option value="${esc(val)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
  const money_in = (k, key, v) => `<span class="amt sm"><i>$</i><input data-rf="${k}|${esc(key)}" inputmode="decimal" value="${esc(v)}" placeholder="—" autocomplete="off"><i class="u">/hr</i></span>`;
  showSheet(`<div class="ov" data-act="rclose"><div class="sheet ${desk() ? 'pg ed rtp' : 'ed lpop'}" role="dialog" aria-modal="true" aria-labelledby="rH">
    <div class="sh"><h2 id="rH">Pay rates and rules</h2><button class="done" data-act="rclose">Cancel</button></div>
    <p class="sub">Only you and others with Can edit see this. New rates apply to new sign-ins; past hours keep the rate they were saved with.</p>
    ${desk() ? '<div class="dcols rcols"><div class="dc1">' : ''}
    <div class="sec" style="margin-top:6px">Regular pay, per person</div>
    <div class="card rl">${(S.data.crew || []).map(c => `<label class="rr"><i class="av" style="background:${avColor(c.name)}">${esc(c.name[0])}</i><span>${esc(c.name)}<small>${esc(c.role || '')}</small></span>${money_in('pay', c.name, f.pay[c.name])}</label>`).join('')}</div>
    <p class="lnote">Prevailing wage comes from each job's Job info page. Whoever signs into that job gets its rate.</p>
    ${desk() ? '</div><div class="dc1">' : ''}
    <div class="sec">Rules</div>
    <div class="card rl">
      <div class="rr"><span>Overtime<small>${f.ot === 'true' ? 'Over 40 hrs in a week (Mon–Sun) is paid at 1.5×' : 'Off: nobody can go past 40 hrs a week. Crews get a heads-up near 40 and are signed out at 40.'}</small></span><div class="seg2 mini" role="group" aria-label="Overtime"><button data-rfot="1" aria-pressed="${f.ot === 'true'}">On</button><button data-rfot="0" aria-pressed="${f.ot !== 'true'}">Off</button></div></div>
      <label class="rr"><span>Unpaid lunch<small>Taken out at sign-out on shifts over ${esc(f.lunchOver)} hrs</small></span><select data-rf="lunch|">${[0, 15, 30, 45, 60].map(m => opt(String(m), m ? m + ' min' : 'None', String(m) === f.lunch)).join('')}</select></label>
      <label class="rr"><span>Auto sign-out<small>Closes forgotten clocks and flags them for you</small></span><input type="time" data-rf="close|" value="${esc(f.close)}"></label>
      <div class="rr rsal"><span>On salary<small>Hours are still tracked for records, but they're left off the payroll report</small></span><div class="pick">${(S.data.crew || []).map(c => `<button data-rfsal="${esc(c.name)}" aria-pressed="${f.salary.includes(c.name)}">${esc(first(c.name))}</button>`).join('')}</div></div>
      <label class="rr"><span>Shop sign-in options<small>Separate with commas. Crew pick one when they sign in to Shop.</small></span><input class="rsub" data-rf="shopSubs|" value="${esc(f.shopSubs)}" autocomplete="off"></label>
      <label class="rr"><span>PTO carry-over<small>Unused PTO that carries into the new year. Washington requires at least 40</small></span><span class="amt sm"><input data-rf="ptoCarry|" inputmode="decimal" value="${esc(f.ptoCarry)}" autocomplete="off"><i class="u">hrs</i></span></label>
      <label class="rr"><span>Cost markup<small>Payroll taxes, workers comp. 0 = wages only</small></span><span class="amt sm"><input data-rf="burden|" inputmode="decimal" value="${esc(f.burden)}" autocomplete="off"><i class="u">%</i></span></label>
    </div>
    ${desk() ? '</div></div>' : ''}
    ${f.err ? `<p class="ferr" role="alert">${esc(f.err)}</p>` : ''}
    <div class="btns one"><button class="btn go" data-act="rsave"${f.busy ? ' disabled' : ''}>${f.busy ? 'Saving…' : 'Save'}</button></div>
  </div></div>`);
}
async function ratesSave() {
  const f = S.rf, num = x => String(x || '').replace(/[$,%\s]/g, '');
  for (const [k, x] of [...Object.entries(f.pay), ['burden', f.burden]]) if (num(x) !== '' && !(+num(x) >= 0)) { f.err = 'Rates should be numbers, like 29.50.'; return ratesForm(); }
  const item = { pay: Object.fromEntries(Object.entries(f.pay).map(([k, x]) => [k, +num(x) || 0])),
    rules: { ot: f.ot === 'true', lunch: +f.lunch || 0, lunchOver: +f.lunchOver || 5, close: f.close || '19:00', burden: +num(f.burden) || 0, shopSubs: String(f.shopSubs || '').split(/\s*,\s*/).filter(Boolean), ptoCarry: Math.max(0, +num(f.ptoCarry) || 0), salary: f.salary.slice() } };
  f.busy = true; ratesForm();
  try {
    const body = { u: S.key, action: 'rates', item };
    const res = quick(body, previewRates);
    if (!res.ok) throw new Error(res.error || 'Could not save.');
    S.rf = null; closeSheet(); render(); buzz(); toast('Rates saved.');
  } catch (err) { f.busy = false; f.err = err.message; ratesForm(); }
}
function previewRates(b) {
  S.data.pay = b.item.pay; S.data.laborRules = b.item.rules;
  return { ok: true };
}
// Weekly payroll report (Mon-Sun): a summary of everyone, then one page per person with each day's clock-ins,
// the same fields as the Connecteam timesheet export. Prevailing wage lines show the job's address and wage.
const hm = h => { const m = Math.round(h * 60); return Math.floor(m / 60) + ':' + pad(m % 60); };
const stateOf = a => (cleanAddr(a).match(/,\s*([A-Z]{2})\b(?:\s+\d{5})?\s*$/) || [])[1] || '';
function payReport(w) {
  const end = addDays(w, 6), all = S.data.hours || [], split = otSplit(all), list = all.filter(e => e.date >= w && e.date <= end && e.out);
  const ppl = {}, blank = () => ({ work: 0, brk: 0, reg: 0, ot: 0, pw: 0, gross: 0, pto: 0, rows: [] });
  for (const p of (S.data.pto || []).filter(p => p.kind === 'Used' && p.status === 'Approved' && p.date >= w && p.date <= end)) { const P = ppl[p.who] ||= blank(); P.pto += p.hours; P.gross += p.hours * weekRateOf(p.who, w).rate; }
  for (const e of list) {
    const s = split.get(e), P = ppl[e.who] ||= blank();
    P.work += spanM(e) / 60; P.brk += (+e.lunch || 0) / 60; P.reg += s.reg; P.ot += s.ot; if (e.type === 'PW') P.pw += s.reg + s.ot;
    P.gross += (s.reg + s.ot * 1.5) * (+e.rate || 0); P.rows.push(e);
  }
  const sal = Object.keys(ppl).filter(onSalary).sort(), names = Object.keys(ppl).filter(n => !onSalary(n)).sort();
  const range = `${fmtDay(w, { month: 'short', day: 'numeric' })} – ${fmtDay(end, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  const open = all.filter(e => e.date >= w && e.date <= end && needsLook(e) && !onSalary(e.who)).length, miss = list.filter(e => noWT(e) && !onSalary(e.who)).length;
  S.payTitle = `MPNW Payroll ${fmtDay(w, { month: 'short', day: 'numeric' })} - ${fmtDay(end, { month: 'short', day: 'numeric', year: 'numeric' }).replace(',', '')}`;
  const person = n => { const p = ppl[n], paid = p.reg + p.ot;
    const stat = [[hm(p.work), 'Work hours'], [hm(p.pto), 'PTO (paid)'], [hm(paid + p.pto), 'Total paid hours'], [hm(p.reg), 'Regular'], [hm(p.ot), 'Overtime'], [hm(p.brk), 'Unpaid breaks'], [hm(p.pw), 'Prevailing wage']];
    const days = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(w, i)).filter((d, i) => i < 5 || p.rows.some(e => e.date === d) || ptoUsedOn(n, d).length);  // Mon-Fri, plus a weekend day only if worked
    const body = days.map(d => { const rs = p.rows.filter(e => e.date === d).sort((a, b) => mins(a.in) - mins(b.in)), dl = fmtDay(d, { weekday: 'short' }) + ' ' + (+d.slice(5, 7)) + '/' + (+d.slice(8)), off = ptoUsedOn(n, d);
      if (!rs.length && !off.length) return `<tr class="nd"><td class="dy">${dl}</td><td colspan="10">No hours</td></tr>`;
      const tot = rs.reduce((t, e) => t + worked(e), 0) + off.reduce((t, x) => t + x.hours, 0), span = rs.length + off.length;
      const ptoRows = off.map((x, i) => `<tr class="jr ptor${i + rs.length ? ' cont' : ''}" style="--jc:#0e9f8a">${i + rs.length ? '' : `<td class="dy" rowspan="${span}">${dl}</td>`}<td class="jcell"><i class="jsw"></i>PTO<small>Paid sick leave</small></td><td class="n">–</td><td class="n">–</td><td class="n">${hm(x.hours)}</td>${i + rs.length ? '' : `<td class="n dtot" rowspan="${span}">${hm(tot)}</td>`}<td class="c">No</td><td class="c">–</td><td class="c st">WA</td><td class="ad">–</td><td class="ad">${esc(x.note || '') || '–'}</td></tr>`).join('');
      return rs.map((e, i) => { const j = jobById(e.job) || {}, pw = e.type === 'PW';
        return `<tr class="jr${i ? ' cont' : ''}" style="--jc:${jobColor(e.job)}">${i ? '' : `<td class="dy" rowspan="${span}">${dl}</td>`}<td class="jcell"><i class="jsw"></i>${esc(j.name || e.job)}${e.sub ? ` · ${esc(e.sub)}` : ''}</td><td class="n">${time12(e.in)}</td><td class="n">${time12(e.out)}</td><td class="n">${hm(spanM(e) / 60)}${e.lunch ? `<small>−${e.lunch}m lunch</small>` : ''}</td>${i ? '' : `<td class="n dtot" rowspan="${span}">${hm(tot)}</td>`}
          <td class="c">${pw ? `<b>Yes</b><small>${usd(e.rate)}/hr</small>` : 'No'}</td><td class="c">${esc(lineWT(e))}</td><td class="c st">${esc(lineST(e))}</td><td class="ad">${pw ? esc(cleanAddr(j.address)) || '–' : '–'}</td><td class="ad">${esc(e.note || '') || '–'}${e.flag === 'auto' ? ' (auto sign-out)' : ''}</td></tr>`; }).join('') + ptoRows; }).join('');
    return `<section class="prp"><div class="prh"><div><b>${esc(n)}</b><span>Timesheet · ${(() => { const wr = weekRateOf(n, w); return wr.rate ? usd(wr.rate) + '/hr regular' : 'no pay rate set'; })()}</span></div><div class="prr"><b>${range}</b><span>MP Northwest</span></div></div>
      <div class="prst">${stat.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>
      <div class="prk">${[...new Set(p.rows.map(e => e.job + '\u0000' + (e.sub || '')))].map(k => { const [id, sub] = k.split('\u0000'); return `<span style="--jc:${jobColor(id)}"><i class="jsw"></i>${esc(lineName({ job: id, sub }))} <b>${hm(p.rows.filter(e => e.job === id && (e.sub || '') === sub).reduce((t, e) => t + worked(e), 0))}</b></span>`; }).join('')}</div>
      <div class="prw"><table class="prt prd"><thead><tr><th class="dy">Day</th><th class="jh">Job</th><th class="n">Clock in</th><th class="n">Clock out</th><th class="n">Total</th><th class="n">Day total</th><th class="c">Prevailing</th><th class="c">Job type</th><th class="c st">State</th><th class="ad">Address</th><th class="ad">Manager notes</th></tr></thead><tbody>${body}</tbody></table></div></section>`; };
  const T = names.reduce((t, n) => { for (const k of ['reg', 'ot', 'pw', 'brk', 'gross', 'pto']) t[k] += ppl[n][k]; return t; }, { reg: 0, ot: 0, pw: 0, brk: 0, gross: 0, pto: 0 });
  showSheet(`<div class="ov" data-act="close"><div class="sheet pg ed lpop payw" role="dialog" aria-modal="true" aria-labelledby="pH">
    <div class="sh"><h2 id="pH">${S.fromTs ? `<button class="shb" data-act="tsback" aria-label="Back to timesheets">${L}</button>` : ''}Payroll report</h2><button class="done" data-act="${S.fromTs ? 'tsclose' : 'close'}">Done</button></div>
    ${(() => { const left = names.filter(x => !reviewed(w, x)); return left.length ? `<p class="hint warnh">${WARN}<span>Not reviewed yet: ${left.map(x => esc(first(x))).join(', ')}. <button class="sgnw" data-act="${S.fromTs ? 'tsback' : 'tsopen'}">Review in timesheets</button></span></p>` : `<p class="hint okh">${CHECK}<span>Everyone is reviewed. Save the PDF and send it.</span></p>`; })()}
    ${open ? `<p class="hint warnh">${WARN}<span>${open} entr${open > 1 ? 'ies need' : 'y needs'} a look this week before you send it. Fix ${open > 1 ? 'them' : 'it'} in timesheets.</span></p>` : ''}
    ${sal.length ? `<p class="hint salh">${sal.map(n => esc(first(n))).join(' and ')} ${sal.length > 1 ? 'are' : 'is'} on salary, so their hours are left off this report. Change it in Pay rates and rules.</p>` : ''}
    ${miss ? `<p class="hint warnh">${WARN}<span>${miss} line${miss > 1 ? "s don't" : " doesn't"} say Interior or Exterior. Pick ${miss > 1 ? 'them' : 'it'} in timesheets so the accountant has it.</span></p>` : ''}
    <div class="payrep">
      <section class="prp"><div class="prh"><div><b>MP Northwest</b><span>Payroll summary</span></div><div class="prr"><b>${range}</b><span>${names.length} employee${names.length === 1 ? '' : 's'}</span></div></div>
      <div class="prw"><table class="prt"><thead><tr><th>Employee</th><th>Regular</th><th>Overtime</th><th>PTO</th><th>Total paid</th><th>Unpaid breaks</th><th>PW hrs</th><th>Gross est.</th></tr></thead>
      <tbody>${names.map(n => { const p = ppl[n]; return `<tr><td>${esc(n)}</td><td>${hm(p.reg)}</td><td>${hm(p.ot)}</td><td>${p.pto ? hm(p.pto) : '–'}</td><td><b>${hm(p.reg + p.ot + p.pto)}</b></td><td>${hm(p.brk)}</td><td>${p.pw ? hm(p.pw) : '–'}</td><td>${money(p.gross)}</td></tr>`; }).join('')}</tbody>
      <tfoot><tr><td>Total</td><td>${hm(T.reg)}</td><td>${hm(T.ot)}</td><td>${T.pto ? hm(T.pto) : '–'}</td><td><b>${hm(T.reg + T.ot + T.pto)}</b></td><td>${hm(T.brk)}</td><td>${T.pw ? hm(T.pw) : '–'}</td><td><b>${money(T.gross)}</b></td></tr></tfoot></table></div>
      <p class="prf">Hours as h:mm. Overtime is over 40 hrs in the week, paid at 1.5×. Prevailing wage lines show the job's wage and address. PTO is paid sick leave at the regular rate and doesn't count toward overtime. Gross is an estimate before taxes and deductions.</p></section>
      ${names.map(person).join('')}
    </div>
    <div class="btns one"><button class="btn go" data-act="pprint">${CLIP}Save as PDF</button></div>
    <p class="empty" style="margin:2px 0 0;font-size:13px;text-align:center">One page for the summary, then one per person.</p>
  </div></div>`);
}
/* ---------- PTO (Washington paid sick leave): 1 hr for every 40 hrs worked ----------
   Everyone sees their balance and asks for time off; people with Can edit approve, add time off and set balances. */
const PLANE = I('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M9 15l2 2 4-4"/>', 18);
const ptoAll = () => (canEdit() ? S.data?.pto : S.data?.myPto) || [];
const hrsH = h => (Math.round(h * 10) / 10).toString() + (Math.abs(h - 1) < .001 ? ' hr' : ' hrs');
// Same math as the sheet script: the last set balance, plus hours worked after it / 40, minus approved time off after it, carry-over cap each new year.
function ptoCalc(who) {
  const mine = ptoAll().filter(p => p.who === who), set = mine.filter(p => p.kind === 'Balance').sort((a, b) => a.date.localeCompare(b.date) || a.row - b.row).pop();
  const from = set?.date || '', ev = [];
  let bal = set ? +set.hours : 0, earned = 0, used = 0;
  for (const h of hoursAll()) if (h.who === who && h.out && h.date > from) ev.push([h.date, worked(h) / 40]);
  for (const p of mine) if (p.kind === 'Used' && p.status === 'Approved' && p.date > from) ev.push([p.date, -p.hours]);
  ev.sort((a, b) => a[0].localeCompare(b[0]));
  let yr = (from || ev[0]?.[0] || '').slice(0, 4); const cap = +(rules().ptoCarry ?? 40);
  for (const [d, x] of ev) { if (d.slice(0, 4) !== yr) { yr = d.slice(0, 4); bal = Math.min(bal, cap); } bal += x; if (x > 0) earned += x; else used -= x; }
  if (yr && yr < today().slice(0, 4)) bal = Math.min(bal, cap);
  return { bal, earned, used, since: from, pending: mine.filter(p => p.kind === 'Used' && p.status === 'Requested').reduce((t, p) => t + p.hours, 0) };
}
// The sheet's numbers when it sent them (it sees every hour, the crew's phones only see three weeks); the demo works them out here.
const ptoBal = who => (DEMO || __PREVIEW__) ? ptoCalc(who) : (canEdit() ? S.data?.ptoBal?.[who] : who === S.me && S.data?.myPtoBal) || ptoCalc(who);
const ptoPending = () => canEdit() ? (S.data?.pto || []).filter(p => p.kind === 'Used' && p.status === 'Requested').sort((a, b) => a.date.localeCompare(b.date)) : [];
const ptoUsedOn = (who, d) => ptoAll().filter(p => p.who === who && p.date === d && p.kind === 'Used' && p.status === 'Approved');
// Requests in a row (same person, back-to-back days, same note) show as one.
function ptoGroups(list) {
  const out = [];
  for (const p of list.slice().sort((a, b) => a.who.localeCompare(b.who) || a.date.localeCompare(b.date))) {
    const g = out[out.length - 1], last = g?.rows[g.rows.length - 1];
    if (g && g.who === p.who && g.status === p.status && g.note === p.note && (addDays(last.date, 1) === p.date || (addDays(last.date, 3) === p.date && fromKey(last.date).getDay() === 5))) g.rows.push(p);
    else out.push({ who: p.who, status: p.status, note: p.note, rows: [p] });
  }
  return out.map(g => ({ ...g, from: g.rows[0].date, to: g.rows[g.rows.length - 1].date, hours: g.rows.reduce((t, p) => t + p.hours, 0) }));
}
const ptoRange = g => g.from === g.to ? fmtDay(g.from, { weekday: 'short', month: 'short', day: 'numeric' }) : `${fmtDay(g.from, { weekday: 'short', month: 'short', day: 'numeric' })} – ${fmtDay(g.to, { weekday: 'short', month: 'short', day: 'numeric' })}`;
const ptoStat = s => `<span class="pts ${s === 'Approved' ? 'ok' : s === 'Denied' ? 'no' : 'wait'}">${s === 'Requested' ? 'Waiting' : s}</span>`;
// Today screen: everyone's own balance and a way to ask for time off.
function ptoCard() {
  const b = ptoBal(S.me); if (!b) return '';
  return `<button class="rbtn ptc" data-act="ptome">${PLANE}<span><b>Time off · ${hrsH(Math.max(0, b.bal))} PTO</b><small>${b.pending ? `${hrsH(b.pending)} waiting for approval` : 'Ask for a day off, see what you have'}</small></span></button>`;
}
async function ptoPost(body, msg) {
  const res = quick({ u: S.key, action: 'pto', ...body }, previewPto);
  if (!res.ok) throw new Error(res.error || 'Could not save.');
  buzz(); if (msg) toast(msg);
}
function previewPto(b) {
  const list = S.data[canEdit() ? 'pto' : 'myPto'] ||= [], row = () => 5000 + Math.floor(Math.random() * 1e5);
  if (b.op === 'request' || b.op === 'add') { let d = b.from; const to = b.to && b.to > b.from ? b.to : b.from;
    for (let n = 0; d <= to && n < 31; n++, d = addDays(b.from, n)) if (fromKey(d).getDay() % 6 || d === b.from) list.push({ row: row(), date: d, who: b.op === 'add' ? b.who : S.me, hours: +b.hours, kind: 'Used', status: b.op === 'add' ? 'Approved' : 'Requested', note: b.note || '', by: b.op === 'add' ? S.me : '' }); }
  else if (b.op === 'setbal') list.push({ row: row(), date: today(), who: b.who, hours: +b.hours, kind: 'Balance', status: 'Approved', note: 'Balance set in the app', by: S.me });
  else for (const x of b.rows || []) { const k = list.findIndex(p => p.row === x.row); if (k < 0) continue; if (b.op === 'cancel' || b.op === 'delete') list.splice(k, 1); else { list[k].status = b.op === 'approve' ? 'Approved' : 'Denied'; list[k].by = S.me; } }
  return { ok: true };
}
// One person's time off: the balance, how it's earned, and their requests. For the crew it's their own; editors open anyone's.
function ptoSheet(who = S.me) {
  const P = S.pt = S.pt && S.pt.who === who ? S.pt : { who, ask: false, from: addDays(today(), 1), to: '', hours: '8', note: '', setv: '', add: false, busy: false, err: '', del: null };
  const ed = canEdit(), mine = who === S.me, b = ptoBal(who) || { bal: 0, earned: 0, used: 0, pending: 0 };
  const list = ptoGroups(ptoAll().filter(p => p.who === who && p.kind === 'Used' && p.date >= addDays(today(), -120))).sort((a, b) => b.from.localeCompare(a.from));
  const opt = (v, l, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
  const form = P.ask || P.add ? `<div class="card ptf"><div class="sec" style="margin-top:0">${P.add ? `Add time off for ${esc(first(who))}` : 'Ask for time off'}</div>
      <div class="f2"><label class="fl">First day<input type="date" data-pt="from" value="${P.from}"${P.add ? '' : ` min="${today()}"`}></label><label class="fl">Last day<input type="date" data-pt="to" value="${P.to}" min="${P.from}" placeholder="Same day"></label></div>
      <div class="f2"><label class="fl">Hours each day<select data-pt="hours">${['2', '4', '6', '8', '10'].map(h => opt(h, h + ' hrs', h === P.hours)).join('')}</select></label><div class="ptn">${(() => { const n = ptoDays(P.from, P.to).length; return n ? `<b>${hrsH(n * +P.hours)}</b> over ${n} work day${n > 1 ? 's' : ''}${n * +P.hours > b.bal + .001 ? `<small class="warnt">More than ${mine ? 'you have' : 'they have'} (${hrsH(Math.max(0, b.bal))})</small>` : ''}` : ''; })()}</div></div>
      <label class="fl">Note${P.add ? '' : ' for the office'} (optional)<input data-pt="note" value="${esc(P.note)}" placeholder="${P.add ? 'Like: sick day' : 'Like: doctor appointment'}" maxlength="200" autocomplete="off"></label>
      ${P.err ? `<p class="ferr" role="alert">${esc(P.err)}</p>` : ''}
      <div class="btns"><button class="btn go" data-act="ptsend"${P.busy ? ' disabled' : ''}>${P.busy ? 'Saving…' : P.add ? 'Add time off' : 'Send request'}</button><button class="btn" data-act="ptcancelform">Cancel</button></div></div>` : '';
  showSheet(`<div class="ov" data-act="ptclose"><div class="sheet ed lpop" role="dialog" aria-modal="true" aria-labelledby="ptH">
    <div class="sh"><h2 id="ptH">${!mine && S.ptBack ? `<button class="shb" data-act="ptback" aria-label="Back to everyone">${L}</button>` : ''}${mine ? 'Time off' : esc(who)}</h2><button class="done" data-act="ptclose">Done</button></div>
    <div class="pth"><div><b>${hrsH(Math.max(0, b.bal))}</b><span>PTO available${b.pending ? ` · ${hrsH(b.pending)} waiting` : ''}</span></div>${PLANE}</div>
    <p class="sub ptx">Earned at 1 hr for every 40 hrs worked (Washington paid sick leave). ${b.since ? `Since the balance was set on ${fmtDay(b.since, { month: 'short', day: 'numeric' })}: ` : ''}${hrsH(b.earned)} earned, ${hrsH(b.used)} used.${+(rules().ptoCarry ?? 40) ? ` Up to ${rules().ptoCarry ?? 40} hrs carry over to the new year.` : ''}</p>
    ${form || `<div class="btns ${ed ? '' : 'one'}">${mine || !ed ? '<button class="btn go" data-act="ptask">' + PLUS + 'Ask for time off</button>' : `<button class="btn go" data-act="ptadd">${PLUS}Add time off</button>`}${ed ? `<label class="btn ptset"><span>Set balance</span><span class="amt sm"><input data-ptset inputmode="decimal" value="${esc(P.setv)}" placeholder="${(Math.round(b.bal * 100) / 100).toFixed(2)}" aria-label="New balance in hours" autocomplete="off"><i class="u">hrs</i></span></label>` : ''}</div>`}
    ${ed && P.setv !== '' ? `<div class="btns one"><button class="btn go" data-act="ptsetsave"${P.busy ? ' disabled' : ''}>Set ${esc(first(who))}'s balance to ${hrsH(+P.setv || 0)} as of today</button></div>` : ''}
    <div class="sec">${mine ? 'Your time off' : 'Time off'}</div>
    <div class="card ptl">${list.length ? list.map(g => { const k = g.rows.map(r => r.row).join(','), can = (ed) || (mine && g.status === 'Requested');
      return `<div class="ptr"><span class="ptd">${ptoRange(g)}<small>${hrsH(g.hours)}${g.note ? ' · ' + esc(g.note) : ''}</small></span>${ptoStat(g.status)}${ed && g.status === 'Requested' ? `<button class="pbtn ok" data-ptok="${k}">Approve</button><button class="pbtn" data-ptno="${k}">Deny</button>` : ''}${can && !(ed && g.status === 'Requested') ? `<button class="tlx${P.del === k ? ' arm' : ''}" data-ptdel="${k}" aria-label="${mine && !ed ? 'Cancel this request' : 'Delete'}">${P.del === k ? (mine && !ed ? 'Cancel it?' : 'Delete?') : TRASH}</button>` : ''}</div>`; }).join('') : `<div class="empty">No time off yet.</div>`}</div>
  </div></div>`);
}
const ptoDays = (a, b) => { const out = []; if (!a) return out; const to = b && b > a ? b : a; for (let d = a, n = 0; d <= to && n < 31; n++, d = addDays(a, n)) if (fromKey(d).getDay() % 6 || d === a) out.push(d); return out; };
async function ptoSend() {
  const P = S.pt; P.err = !P.from ? 'Pick the first day.' : ptoDays(P.from, P.to).length > 15 ? 'That is more than 3 weeks. Split it into smaller requests.' : '';
  if (P.err) return ptoSheet(P.who);
  P.busy = true; ptoSheet(P.who);
  try { await ptoPost({ op: P.add ? 'add' : 'request', who: P.who, from: P.from, to: P.to, hours: +P.hours, note: P.note.trim() }, P.add ? 'Time off added.' : 'Sent. The office will approve it.');
    Object.assign(P, { ask: false, add: false, busy: false, note: '', to: '' }); ptoSheet(P.who); render(); }
  catch (err) { P.busy = false; P.err = err.message; ptoSheet(P.who); }
}
async function ptoDecide(keys, op) {
  const want = String(keys).split(',').map(Number), rows = ptoAll().filter(p => want.includes(p.row)).map(p => ({ row: p.row, who: p.who, date: p.date }));
  S.pt && (S.pt.del = null);
  try { await ptoPost({ op, rows }, op === 'approve' ? 'Approved.' : op === 'deny' ? 'Denied.' : op === 'cancel' ? 'Request cancelled.' : 'Deleted.'); }
  catch (err) { toast(err.message); }
  if (S.pt && $('#sheet .ptl') && !$('#sheet .ptall')) ptoSheet(S.pt.who); else if ($('#sheet .ptall')) ptoAdmin(); render();
}
// Editors: everyone's balance, and requests waiting.
function ptoAdmin() {
  S.pt = null; S.ptBack = true;
  const pend = ptoGroups(ptoPending()), crew = (S.data.crew || []).map(c => c.name);
  showSheet(`<div class="ov" data-act="ptclose"><div class="sheet pg ed lpop ptall" role="dialog" aria-modal="true" aria-labelledby="paH">
    <div class="sh"><h2 id="paH">Time off</h2><button class="done" data-act="ptclose">Done</button></div>
    <p class="sub">Everyone earns 1 hr of PTO for every 40 hrs worked (Washington paid sick leave). Tap a person to set their balance or add time off.</p>
    ${pend.length ? `<div class="sec">Waiting for you <span class="ptcount">${pend.length}</span></div><div class="card ptl">${pend.map(ptoReqRow).join('')}</div>` : ''}
    <div class="sec">PTO balances</div>
    <div class="card">${crew.map(n => { const b = ptoBal(n) || { bal: 0, pending: 0 }; return `<button class="lr" data-ptwho="${esc(n)}"><span class="ln"><i class="av" style="background:${avColor(n)}">${esc(n[0])}</i><span>${esc(n)}<small>${b.since ? 'Set ' + fmtDay(b.since, { month: 'short', day: 'numeric' }) : 'Balance not set yet'}${b.pending ? ` · ${hrsH(b.pending)} waiting` : ''}</small></span></span><span class="lh">${hrs(Math.max(0, b.bal))}<small>hrs</small></span></button>`; }).join('')}</div>
  </div></div>`);
}
const ptoReqRow = g => { const k = g.rows.map(r => r.row).join(','), b = ptoBal(g.who);
  return `<div class="ptr"><i class="av" style="background:${avColor(g.who)}">${esc(g.who[0])}</i><span class="ptd"><b>${esc(first(g.who))}</b> · ${ptoRange(g)}<small>${hrsH(g.hours)}${g.note ? ' · ' + esc(g.note) : ''}${b && g.hours > b.bal + .001 ? ` · <span class="warnt">has ${hrsH(Math.max(0, b.bal))}</span>` : ''}</small></span><button class="pbtn ok" data-ptok="${k}">Approve</button><button class="pbtn" data-ptno="${k}">Deny</button></div>`; };
// Labor page: requests waiting, and the way in to everyone's balances.
function ptoLabor(deskMode) {
  const pend = ptoGroups(ptoPending());
  if (deskMode) return `<section class="dpan${pend.length ? ' dpto' : ''}"><h2>Time off${pend.length ? ` <span>${pend.length}</span>` : ''}</h2>${pend.length ? `<div class="ptl">${pend.map(ptoReqRow).join('')}</div>` : '<p class="dempty">No requests waiting.</p>'}<button class="drow" data-act="ptadmin">${PLANE}<b>PTO balances</b><span>Set balances, add time off</span></button></section>`;
  return `<div class="sec">Time off${pend.length ? ` · ${pend.length} waiting` : ''}</div><div class="card">${pend.length ? `<div class="ptl">${pend.map(ptoReqRow).join('')}</div>` : ''}<button class="lr" data-act="ptadmin"><span class="ln">${PLANE}<span>PTO balances<small>Everyone's hours, set balances, add time off</small></span></span></button></div>`;
}
// Live timesheet for one person and one week: the payroll report's page, to date, where every line can be fixed.
// Tap a line to change it, + on a day to add one, arrows for other weeks, the names along the top for other people.
/* ---------- Job not listed: lines wait under the name the crew typed until an editor matches them ---------- */
const notListed = () => { const g = {}; for (const e of S.data?.hours || []) if (e.job === 'NEW') (g[(e.sub || '').trim().toLowerCase()] ||= []).push(e); return Object.values(g).map(l => ({ name: l[0].sub || 'No name', lines: l })); };
function nlSheet(name) {
  const grp = notListed().find(g => g.name.toLowerCase() === String(name).toLowerCase()); if (!grp) { S.nl = null; closeSheet(); return render(); }
  S.nl = { name: grp.name, q: S.nl?.name === grp.name ? S.nl.q : '' };
  const q = S.nl.q.trim().toLowerCase(), days = [...new Set(grp.lines.map(e => e.date))].sort();
  const jobs = (S.data.jobs || []).filter(j => !isOH(j)).filter(j => !q || [j.name, j.id, j.address, j.gc].some(x => String(x || '').toLowerCase().includes(q)))
    .sort((a, b) => (a.status === 'In Progress' ? 0 : a.status === 'Complete' ? 2 : 1) - (b.status === 'In Progress' ? 0 : b.status === 'Complete' ? 2 : 1) || a.name.localeCompare(b.name));
  showSheet(`<div class="ov" data-act="nlclose"><div class="sheet ed sgn nls" role="dialog" aria-modal="true" aria-labelledby="nlH">
    <div class="sh"><h2 id="nlH">Job not listed</h2><button class="done" data-act="nlclose">Close</button></div>
    <div class="nlh"><span class="njic">${NJ_NEW}</span><div><b>“${esc(grp.name)}”</b><small>${esc(nameList(grp.lines))} signed in here · ${days.map(d => fmtDay(d, { weekday: 'short', month: 'short', day: 'numeric' })).join(', ')} · ${hrsL(grp.lines.reduce((t, e) => t + worked(e), 0))}</small></div></div>
    <button class="btn go nlnew" data-act="nlnew">${PLUS}Make it a new job</button>
    <div class="sec sgs">Or it's a job that's already in the app</div>
    <label class="sgq">${SEARCH}<input data-nlq value="${esc(S.nl.q)}" placeholder="Search jobs" autocomplete="off" aria-label="Search jobs"></label>
    <div class="sjl">${jobs.map(j => `<button class="sjo" data-nlpick="${esc(j.id)}" style="--jc:${jobColor(j.id)}"><i class="sjr"></i><span><b>${esc(j.name)}</b><small>${[j.id, city(j.address), j.status === 'Complete' ? 'Complete' : ''].filter(Boolean).map(esc).join(' · ')}</small></span>${j.pw ? '<span class="pill pwp">PW</span>' : ''}</button>`).join('') || '<p class="empty">No jobs match.</p>'}</div>
    <p class="tsn">Their hours move to the job you pick. A prevailing wage job switches those lines to its wage.</p>
  </div></div>`);
}
function nlMatch(name, id) {
  const grp = notListed().find(g => g.name.toLowerCase() === String(name).toLowerCase()), j = jobById(id); if (!grp || !j) return;
  const ss = subsOf(id);
  for (const e of grp.lines) {
    e.sv ||= { who: e.who, date: e.date };
    const r = j.pw ? { type: 'PW', rate: j.pw.rate } : { type: 'Reg', rate: e.type === 'Reg' && +e.rate ? +e.rate : rateFor(e.who, id).rate };
    Object.assign(e, r, { job: id, sub: ss.length === 1 ? ss[0] : '', note: [e.note, `Signed in as "${grp.name}"`].filter(Boolean).join(' · ').slice(0, 300), src: '' });
    hoursPut(e);
  }
  S.nl = null; closeSheet(); render(); buzz();
  toast(`${grp.lines.length} line${grp.lines.length > 1 ? 's' : ''} moved to ${j.name}.${ss.length > 1 ? ' Pick the part in Timesheets.' : ''}`);
}
// Labor page: jobs the crew typed in, waiting to be matched.
function nlLabor(deskMode) {
  const items = notListed(); if (!items.length) return '';
  return deskMode ? `<section class="dpan warn"><h2>${NJ_NEW}Jobs not listed <span>${items.length}</span></h2>${items.map(g => `<button class="drow dchk" data-nlmatch="${esc(g.name)}"><span class="dct"><b>“${esc(g.name)}”</b><small>${esc(nameList(g.lines))} signed in · match it to a job</small></span><em>Match</em></button>`).join('')}</section>`
    : `<div class="sec">Jobs not listed</div><div class="card lfix">${items.map(g => `<button class="lr warn" data-nlmatch="${esc(g.name)}"><span class="ln">${NJ_NEW}<span>“${esc(g.name)}”<small>${esc(nameList(g.lines))} signed in · match it to a job</small></span></span><em>Match</em></button>`).join('')}</div>`;
}
function tsPeople() {
  const set = new Set((S.data.crew || []).map(c => c.name));
  for (const e of S.data.hours || []) set.add(e.who);
  return [...set].filter(Boolean).sort((a, b) => a.localeCompare(b));
}
function timesheet(who, w) {
  const T = S.ts ||= {}; if (who) { if (who !== T.who) T.drafts = []; T.who = who; } if (w) { T.w = w; T.drafts = []; }
  T.w ||= mondayOf(today()); T.drafts ||= [];
  if (!T.who) return tsWeek();
  S.lsheet = 'ts|' + T.who;
  const n = T.who, wk = T.w, end = addDays(wk, 6), now = mondayOf(today()) === wk, all = S.data.hours || [], split = otSplit(all), jobs = S.data.jobs || [];
  const rows = all.filter(e => e.who === n && e.date >= wk && e.date <= end);
  const p = { work: 0, brk: 0, reg: 0, ot: 0, pw: 0, gross: 0 };
  for (const e of rows) { if (!e.out) continue; const s = split.get(e); p.work += spanM(e) / 60; p.brk += (+e.lunch || 0) / 60; p.reg += s.reg; p.ot += s.ot; if (e.type === 'PW') p.pw += s.reg + s.ot; p.gross += (s.reg + s.ot * 1.5) * (+e.rate || 0); }
  const offs = ptoAll().filter(x => x.who === n && x.kind === 'Used' && x.status === 'Approved' && x.date >= wk && x.date <= end), ptoH = offs.reduce((t, x) => t + x.hours, 0);
  p.gross += ptoH * weekRateOf(n, wk).rate;
  const look = rows.filter(needsLook).length;
  const range = `${fmtDay(wk, { month: 'short', day: 'numeric' })} – ${fmtDay(end, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  const stat = [[hm(p.reg), 'Regular'], [hm(p.ot), 'Overtime'], [hm(p.reg + p.ot + ptoH), ptoH ? `Total paid, with ${hm(ptoH)} PTO` : 'Total paid'], [hm(p.brk), 'Unpaid breaks'], [hm(p.pw), 'Prevailing wage'], [money0(p.gross), 'Gross est.']];
  const days = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(wk, i)).filter((d, i) => i < 5 || rows.some(e => e.date === d) || T.drafts.some(x => x.date === d) || offs.some(x => x.date === d));
  const opt = (val, l, sel) => `<option value="${esc(val)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
  // One editable line. Saved lines save each change as it's made; a new line saves once it has a job.
  const line = (e, key) => { const j = jobById(e.job) || {}, open = !e.out, bad = (e.row || e.tmp) && needsLook(e), h = e.out ? worked(e) : 0, s = (e.row || e.tmp) && split.get(e);
    return `<div class="tl${bad ? ' bad' : ''}${(e.row || e.tmp) ? '' : ' new'}" style="--jc:${e.job ? jobColor(e.job) : 'var(--line)'}">
      <label class="tlj"><span class="tlk">Job</span><select data-tl="${key}|job" aria-label="Job">${(e.row || e.tmp) ? '' : opt('', 'Pick a job', !e.job)}${e.job === 'NEW' ? opt('NEW', 'Not listed: ' + (e.sub || '?'), true) : ''}${Object.values(NONJOB).map(x => opt(x.id, x.name, x.id === e.job)).join('')}${jobs.map(x => opt(x.id, x.name, x.id === e.job)).join('')}</select>${(subsOf(e.job).length || e.sub) && e.job !== 'NEW' ? `<select class="tls" data-tl="${key}|sub" aria-label="Part of the job">${opt('', 'Pick part', !e.sub)}${[...new Set([...subsOf(e.job), e.sub].filter(Boolean))].map(x => opt(x, x, x === e.sub)).join('')}</select>` : ''}</label>
      <label><span class="tlk">In</span><input class="tin" data-tl="${key}|in" data-tpick value="${time12(e.in)}" placeholder="7:00 AM" inputmode="${TOUCH ? 'none' : 'text'}" autocomplete="off" aria-label="Signed in" aria-haspopup="listbox"></label>
      <label><span class="tlk">Out</span><input class="tin" data-tl="${key}|out" data-tpick value="${time12(e.out)}" placeholder="${(e.row || e.tmp) && !e.out ? 'Still in' : '3:30 PM'}" inputmode="${TOUCH ? 'none' : 'text'}" autocomplete="off" aria-label="Signed out" aria-haspopup="listbox"></label>
      <label><span class="tlk">Lunch</span><select data-tl="${key}|lunch" aria-label="Unpaid lunch">${[0, 15, 30, 45, 60].map(m => opt(String(m), m ? m + 'm' : 'None', +m === (+e.lunch || 0))).join('')}</select></label>
      <div class="tlt"><span class="tlk">Total</span>${open && (e.row || e.tmp) ? `<span class="tson"><i class="cdot"></i><span data-tick="${e.in}">${dur(spanM(e))}</span></span>` : `<b>${e.out ? hm(h) : '–'}</b>`}${s?.ot ? `<small>${hm(s.ot)} OT</small>` : ''}</div>
      <label class="tlp"><span class="tlk">${e.type === 'PW' ? 'PW rate' : 'Rate'}</span><span class="amt sm"><i>$</i><input data-tl="${key}|rate" inputmode="decimal" value="${e.rate ? (+e.rate).toFixed(2) : ''}" placeholder="0.00" aria-label="Rate per hour" autocomplete="off"></span></label>
      <label class="tln"><span class="tlk">Note</span><input data-tl="${key}|note" value="${esc(e.note || '')}" placeholder="${bad ? (e.flag === 'auto' ? 'Forgot to sign out. Closed at 7 PM.' : 'Still signed in. Set the sign-out.') : 'Add a note'}" autocomplete="off" aria-label="Manager note"></label>
      <button class="tlx${T.del === key ? ' arm' : ''}" data-tldel="${key}" aria-label="${T.del === key ? 'Tap again to delete' : 'Delete this line'}" title="Delete">${T.del === key ? 'Delete?' : TRASH}</button>
      <div class="tlm">${e.job ? `<span class="tlws">${needWT(e.job) ? `<select data-tl="${key}|wt" class="${lineWT(e) ? '' : 'need'}" aria-label="Interior or exterior">${lineWT(e) ? '' : opt('', 'Interior or exterior?', true)}${WTS.map(x => opt(x, x, x === lineWT(e))).join('')}</select>` : '<em>– not a job</em>'}<select data-tl="${key}|st" aria-label="State">${[...new Set(['WA', 'OR', lineST(e)])].map(x => opt(x, x, x === lineST(e))).join('')}</select></span>` : ''}<span>${[String(e.flag || '').startsWith('set:') && `Time set by ${first(e.who)}, tapped at ${time12(e.flag.slice(4))}`, e.flag === 'cap40' && 'Signed out at 40 hrs (overtime is off)', matchNote(e), e.type === 'PW' && cleanAddr(j.address)].filter(Boolean).map(esc).join(' · ')}</span>${copyBtn(e, key)}</div></div>`; };
  const body = days.map(d => { const rs = rows.filter(e => e.date === d).sort((a, b) => mins(a.in) - mins(b.in)), dr = T.drafts.filter(x => x.date === d), tot = rs.reduce((t, e) => t + worked(e), 0), fut = d > today();
    return `<section class="tday${fut ? ' fut' : ''}"><div class="tdh"><b>${fmtDay(d, { weekday: 'short' })} <span>${+d.slice(5, 7)}/${+d.slice(8)}</span></b>
      <em>${rs.length ? (tot || rs.every(e => e.out) ? hm(tot) : 'On the clock') : offs.some(x => x.date === d) ? 'Time off' : fut ? '' : d === today() ? 'Not signed in yet' : 'No hours'}</em>${fut ? '' : `<button class="tsadd" data-tladd="${d}" aria-label="Add hours on ${fmtDay(d, { weekday: 'long' })}">${PLUS}</button>`}</div>
      ${rs.map(e => line(e, lineKey(e))).join('')}${dr.map(x => line(x, x.key)).join('')}${offs.filter(x => x.date === d).map(x => `<button class="tpto" data-ptwho="${esc(n)}">${PLANE}<b>PTO · ${hrsH(x.hours)}</b><span>${esc(x.note || 'Paid sick leave')}</span></button>`).join('')}</section>`; }).join('');
  const box = $('#sheet .sheet'), top = box?.scrollTop || 0, foc = document.activeElement?.dataset?.tl;
  T.drawing = true; try { showSheet(`<div class="ov" data-act="tsclose"><div class="sheet pg ed lpop payw tsw" role="dialog" aria-modal="true" aria-labelledby="tH">
    <div class="sh"><h2 id="tH">Timesheets</h2><button class="done" data-act="tsclose">Done</button></div>
    <div class="tsp" role="tablist" aria-label="Person"><button role="tab" aria-selected="false" data-tsw="">${PEOPLE_I}Everyone</button>${tsPeople().map(x => `<button role="tab" aria-selected="${x === n}" data-tsw="${esc(x)}"><i class="av" style="background:${avColor(x)}">${esc(x[0])}</i>${esc(first(x))}</button>`).join('')}</div>
    <div class="wk tswk"><button data-act="tsprev" aria-label="Previous week">${L}</button><b>${range}<br>${now ? '<span class="mt">This week, to date</span>' : '<button class="jt" data-act="tsnow">Back to this week</button>'}</b><button data-act="tsnext" aria-label="Next week"${now ? ' disabled' : ''}>${R}</button></div>
    ${revBar(wk, n)}
    ${look ? `<p class="hint warnh">${WARN}<span>${look} line${look > 1 ? 's need' : ' needs'} a real sign-out time. It's marked in yellow below.</span></p>` : ''}
    <div class="payrep tsr tgw"><div class="tph"><i class="av" style="background:${avColor(n)}">${esc(n[0])}</i><div><b>${esc(n)}</b><span>${now ? 'Live, to date' : range}</span></div>${(() => { const wr = weekRateOf(n, wk); return `<label class="wrt"><span>Regular rate this week${wr.mixed ? '<small>Lines had different rates</small>' : !wr.saved && wr.rate ? '<small>From Pay rates</small>' : ''}</span><span class="amt sm"><i>$</i><input data-wrate="${esc(n)}|${wk}" inputmode="decimal" value="${wr.rate ? wr.rate.toFixed(2) : ''}" placeholder="0.00" autocomplete="off" aria-label="Regular rate this week"><i class="u">/hr</i></span></label>`; })()}<span class="tsv" aria-live="polite">${HQ.pending ? '<span class="tsvs">Saving…</span>' : ''}</span></div>
      <div class="prst tgs">${stat.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>
      <div class="tlh" aria-hidden="true"><span>Job</span><span>In</span><span>Out</span><span>Lunch</span><span>Total</span><span>Rate</span><span>Note</span><span></span></div>
      ${body}</div>
    <p class="tsn">Changes save as you make them. Prevailing wage and the rate come from the job, and you can change a line's rate here.</p>
  </div></div>`); } finally { T.drawing = false; }
  const nb = $('#sheet .sheet'); if (nb && top) nb.scrollTop = top;
  if (foc) $(`[data-tl="${foc}"]`)?.focus();
  if (T.jump) { T.jump = false; $('#sheet .tl.bad')?.scrollIntoView({ block: 'center' }); }
}
// Save one changed field. A new line waits until it has a job, then it's added.
// One box per time: tap it for a list in 15-minute steps, or type it ("7", "730a", "5:30 pm", "17:30").
// A bare hour from 1 to 5 means afternoon, 6 to 11 means morning, which is how a work day runs.
function parseT(v) {
  v = String(v || '').trim().toLowerCase(); if (!v) return '';
  const m = v.replace(/\s+/g, '').match(/^(\d{1,2})(?::?(\d{2}))?(a|am|p|pm)?$/); if (!m) return null;
  let h = +m[1], mi = +(m[2] || 0); if (mi > 59 || h > 23) return null;
  if (m[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (m[3][0] === 'p' ? 12 : 0); }
  else if (h >= 1 && h <= 5) h += 12;
  return pad(h) + ':' + pad(mi);
}
let tPop = null; const TOUCH = matchMedia('(pointer: coarse)').matches;
function tpOpen(inp) {
  tpClose(); const cur = parseT(inp.value) || (inp.dataset.tl?.endsWith('|out') ? '15:30' : '07:00'), list = [];
  const lo = inp.dataset.tmin || '04:00', hi = inp.dataset.tmax || '21:00';
  for (let m = 4 * 60; m <= 21 * 60; m += 15) { const t = pad(Math.floor(m / 60)) + ':' + pad(m % 60); if (t >= lo && t <= hi) list.push(t); }
  if (inp.dataset.tmax && !list.includes(hi)) list.push(hi);
  const near = list.reduce((a, t) => Math.abs(mins(t) - mins(cur)) < Math.abs(mins(a) - mins(cur)) ? t : a, list[0]);
  tPop = document.createElement('div'); tPop.className = 'tpop'; tPop.setAttribute('role', 'listbox');
  tPop.innerHTML = list.map(t => `<button type="button" role="option" data-tval="${t}" aria-selected="${t === near}">${time12(t)}</button>`).join('');
  document.body.appendChild(tPop); tPop._for = inp; tpPlace();
  const sel = tPop.querySelector('[aria-selected=true]'); if (sel) tPop.scrollTop = sel.offsetTop - tPop.clientHeight / 2 + 20;
  tPop.addEventListener('mousedown', e => e.preventDefault());  // keep the box focused while picking
  tPop.addEventListener('click', e => { const b = e.target.closest('[data-tval]'); if (!b) return; inp.value = time12(b.dataset.tval); tpClose(); inp.blur(); if (inp.dataset.tpick === 'sign') { S.sf.at = b.dataset.tval; return signSheet(S.sf.mode); } const [k, f] = inp.dataset.tl.split('|'); tlSave(k, f, b.dataset.tval); });
}
function tpPlace() {
  const inp = tPop._for, r = inp.getBoundingClientRect(), H = Math.min(260, innerHeight - 20), below = innerHeight - r.bottom > H + 8;
  if (!inp.isConnected || r.bottom < 0 || r.top > innerHeight) return tpClose();
  Object.assign(tPop.style, { left: Math.max(8, Math.min(r.left, innerWidth - Math.max(r.width, 130) - 8)) + 'px', top: (below ? r.bottom + 4 : Math.max(10, r.top - H - 4)) + 'px', width: Math.max(r.width, 130) + 'px', maxHeight: H + 'px' });
}
function tpClose() { tPop?.remove(); tPop = null; }
document.addEventListener('focusin', e => { const el = e.target.closest?.('[data-tpick]'); if (el) { el.select(); tpOpen(el); } else if (!e.target.closest?.('.tpop')) tpClose(); });
document.addEventListener('focusout', e => { if (e.target.closest?.('[data-tpick]')) setTimeout(() => { if (tPop && document.activeElement !== tPop._for) tpClose(); }, 0); });
document.addEventListener('keydown', e => { if (e.target.closest?.('[data-tpick]')) { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } else if (e.key === 'Escape') tpClose(); else if (e.key !== 'Tab') tpClose(); } });
document.addEventListener('scroll', e => { if (tPop && e.target !== tPop) tpPlace(); }, true); addEventListener('resize', () => tPop && tpPlace());
// Same job, same day: copy one line's times to everyone else there so the crew matches.
const mates = e => e.row && e.out ? (S.data.hours || []).filter(x => x.date === e.date && x.job === e.job && x.who !== e.who && x.row) : [];
const offBy = e => mates(e).filter(x => x.in !== e.in || (x.out || '') !== e.out || (+x.lunch || 0) !== (+e.lunch || 0));
const nameList = l => { const n = [...new Set(l.map(x => first(x.who)))]; return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0] || ''; };
const matchNote = e => { const m = mates(e); return m.length && !offBy(e).length ? `Same times as ${nameList(m)}` : ''; };
function copyBtn(e, key) {
  const d = offBy(e); if (!d.length) return '';
  const arm = S.ts.copy === String(key), rng = `${time12(e.in)} – ${time12(e.out)}${+e.lunch ? `, ${e.lunch}m lunch` : ''}`;
  return `<button class="tlc${arm ? ' arm' : ''}" data-tlcopy="${key}">${COPY_I}${arm ? `Tap again: ${nameList(d)} get ${rng}` : `Copy these times to ${nameList(d)}`}</button>`;
}
// Timesheet edits show at once and save in the background, one after another in the order they were made,
// so a quick second change can never land before the first. The app refreshes from the sheet once things are quiet.
const HQ = { chain: Promise.resolve(), pending: 0 };
function hqRun(fn) {
  HQ.pending++; tsvShow();
  const p = HQ.chain.then(fn).catch(x => { toast(x.message || 'Could not save. Check your signal.'); HQ.failed = true; })
    .finally(() => { HQ.pending--; tsvShow(); if (!HQ.pending) { if (HQ.failed) { HQ.failed = false; load(); } else soonLoad(); } });
  HQ.chain = p; return p;
}
function tsvShow() { const el = $('.tsv'); if (el) el.innerHTML = HQ.pending ? '<span class="tsvs">Saving…</span>' : `${CHECK}Saved`; clearTimeout(HQ.t); if (!HQ.pending) HQ.t = setTimeout(() => { const x = $('.tsv'); if (x) x.innerHTML = ''; }, 2200); }
let refreshT = 0;
function soonLoad(ms = 12000) {
  if (__PREVIEW__ || DEMO) return;
  clearTimeout(refreshT); refreshT = setTimeout(() => { if (HQ.pending || document.activeElement?.closest?.('[data-tl]') || tPop) return soonLoad(ms); load().then(() => { if (S.ts && $('#sheet .tsw')) timesheet(); }); }, ms);
}
async function hoursPost(body) {
  const res = (__PREVIEW__ || DEMO) ? previewHours(body) : await fetch(DATA_URL, { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());
  if (!res.ok) throw new Error(res.error || 'Could not save.');
  return res;
}
const hItem = e => ({ who: e.who, job: e.job, sub: e.sub || '', wt: needWT(e.job) ? e.wt || '' : '', st: e.st || stDef(e.job), date: e.date, in: e.in, out: e.out || '', lunch: +e.lunch || 0, type: e.type, rate: +e.rate || 0, note: e.note || '', flag: e.flag || '' });
// Save one line as it is now. The sheet checks the row still holds the same person and day before writing.
function hoursPut(e) {
  e.sv ||= { who: e.who, date: e.date }; const ver = e.ver = (e.ver || 0) + 1;
  unreviewLocal(e.sv.who, e.sv.date); unreviewLocal(e.who, e.date);
  return hqRun(async () => {
    if (ver !== e.ver || e.gone) return;  // a newer change to this line is queued; it sends the latest
    const res = await hoursPost({ u: S.key, action: 'hours', queued: 1, op: e.row ? 'update' : 'add', row: e.row || null, who: e.sv.who, date: e.sv.date, item: hItem(e) });
    if (!e.row) { if (res.entry?.row) e.row = res.entry.row; else { await load(); return; } }  // older sheet script: reload to learn the new row
    e.sv = { who: e.who, date: e.date };
  });
}
function hoursDel(e) {
  e.gone = true; const list = S.data.hours || []; list.splice(list.indexOf(e), 1); unreviewLocal(e.who, e.date);
  return hqRun(async () => {
    if (!e.row) return;
    await hoursPost({ u: S.key, action: 'hours', queued: 1, op: 'delete', row: e.row, who: (e.sv || e).who, date: (e.sv || e).date });
    if (!(__PREVIEW__ || DEMO)) for (const h of S.data.hours || []) if (h.row > e.row) h.row--;  // the sheet's rows below moved up one
  });
}
// A person's regular rate for one week: the rate most of that week's regular lines were saved with (what was really
// paid then), or today's rate from Pay rates and rules when there are none yet.
function weekRateOf(who, w) {
  const end = addDays(w, 6), n = {};
  for (const e of S.data.hours || []) if (e.who === who && e.date >= w && e.date <= end && e.type !== 'PW' && +e.rate > 0) n[+e.rate] = (n[+e.rate] || 0) + 1;
  const ks = Object.keys(n).sort((a, b) => n[b] - n[a]);
  return { rate: ks.length ? +ks[0] : +(S.data.pay || {})[who] || 0, mixed: ks.length > 1, saved: ks.length > 0 };
}
// Change it: every regular line that week gets the new rate (prevailing wage lines keep the job's wage).
function weekRateSet(who, w, val) {
  const r = Math.round(+String(val).replace(/[$,\s]/g, '') * 100) / 100;
  if (!(r > 0 && r < 1000)) { toast('Rate should be a number, like 28.00.'); return timesheet(); }
  const end = addDays(w, 6), lines = (S.data.hours || []).filter(e => e.who === who && e.date >= w && e.date <= end && e.type !== 'PW' && +e.rate !== r);
  if (!lines.length) return timesheet();
  for (const e of lines) { e.rate = r; e.src = ''; }
  unreviewLocal(who, w);
  hqRun(async () => {
    const body = { u: S.key, action: 'weekrate', who, week: w, rate: r };
    const res = (__PREVIEW__ || DEMO) ? { ok: true } : await fetch(DATA_URL, { method: 'POST', body: JSON.stringify(body) }).then(x => x.json());
    if (!res.ok) throw new Error(res.error || 'Could not save.');
  });
  toast(`${first(who)}: ${usd(r)}/hr for ${lines.length} regular line${lines.length > 1 ? 's' : ''} this week.`);
  setTimeout(timesheet);
}
const lineKey = e => e.row ? String(e.row) : e.tmp;
const findLine = key => (S.data.hours || []).find(x => lineKey(x) === String(key));
async function tlCopy(key) {
  const T = S.ts, e = findLine(key); if (!e) return;
  if (T.copy !== key) { T.copy = key; clearTimeout(T.ct); T.ct = setTimeout(() => { if (T.copy === key) { T.copy = null; timesheet(); } }, 4000); return timesheet(); }
  T.copy = null; const list = offBy(e);
  for (const x of list) { x.sv ||= { who: x.who, date: x.date }; Object.assign(x, { in: e.in, out: e.out, lunch: +e.lunch || 0, flag: '' }); hoursPut(x); }
  toast(`${nameList(list)} now match${list.length > 1 ? '' : 'es'}: ${time12(e.in)} – ${time12(e.out)}.`); timesheet();
}
function tlSave(key, field, val) {
  const T = S.ts, d = T.drafts.find(x => x.key === key), e = d || findLine(key);
  if (!e) return;
  if (field === 'in' || field === 'out') { const t = parseT(val); if (t === null) { toast('Type a time like 7:30 AM or 330p.'); return timesheet(); } val = t; }
  const v = { who: e.who, job: e.job, sub: e.sub || '', wt: needWT(e.job) ? lineWT(e) : '', st: lineST(e), date: e.date, in: e.in, out: e.out || '', lunch: String(e.lunch || 0), type: e.type, rate: e.rate ? String(e.rate) : '', note: e.note || '', [field]: val };
  if (field === 'job') { const r = rateFor(v.who, v.job); v.type = r.type; v.rate = String(r.rate || ''); const ss = subsOf(v.job); v.sub = ss.length === 1 ? ss[0] : ''; v.wt = wtDef(v.job) || (needWT(v.job) ? v.wt : ''); v.st = stDef(v.job); }
  if (d) { Object.assign(d, v); if (!d.job) return timesheet(); }
  const err = hoursCheck(v); if (err) { toast(err); return timesheet(); }
  const same = !d && ['job', 'sub', 'wt', 'st', 'in', 'out', 'lunch', 'rate', 'note'].every(k => String(k === 'lunch' ? +e.lunch || 0 : k === 'rate' ? +e.rate || 0 : e[k] || '') === String(k === 'lunch' ? +v.lunch || 0 : k === 'rate' ? +v.rate || 0 : v[k] || ''));
  if (same) return;  // nothing changed (the time list and the box both report the same pick)
  const flag = field === 'out' || field === 'in' ? '' : (e.flag || '');
  let line = e;
  const what = `${first(v.who)} · ${fmtDay(v.date, { weekday: 'short', month: 'short', day: 'numeric' })}`;
  if (d) {  // a new line becomes a real one right away; the sheet gives it a row number when it saves
    T.drafts = T.drafts.filter(x => x !== d);
    line = { ...v, lunch: +v.lunch || 0, rate: +v.rate || 0, flag, row: 0, tmp: d.key };
    (S.data.hours ||= []).push(line); hUndoAdd(line, `${what}: line added.`);
  } else { const before = hSnap(e); if (!e.sv) e.sv = { who: e.who, date: e.date }; Object.assign(e, { ...v, lunch: +v.lunch || 0, rate: +v.rate || 0, flag, src: '' }); hUndoEdit(e, before, `${what}: changed.`); }
  hoursPut(line);
  setTimeout(timesheet);  // after the tap or Tab lands, so the next field keeps focus
}
function tlDelete(key) {
  const T = S.ts; if (T.del !== key) { T.del = key; clearTimeout(T.dt); T.dt = setTimeout(() => { if (T.del === key) { T.del = null; timesheet(); } }, 3000); return timesheet(); }
  T.del = null;
  if (String(key).startsWith('d')) { T.drafts = T.drafts.filter(x => x.key !== key); return timesheet(); }
  const e = findLine(key); if (e) { hoursDel(e); hUndoDel(e, 'Line deleted.'); } else toast('Line deleted.'); timesheet();
}
function tlAdd(date) {
  const T = S.ts, r = rules(), same = (S.data.hours || []).filter(e => e.who === T.who).sort((a, b) => b.date.localeCompare(a.date))[0];
  const job = rowsOn(date).find(x => x.job && (x.crew || []).includes(T.who))?.job || same?.job || '';
  const rr = job ? rateFor(T.who, job) : { type: 'Reg', rate: '' };
  T.drafts.push({ key: 'd' + Date.now(), who: T.who, date, job, in: '07:00', out: date < today() ? '15:30' : '', lunch: r.lunch, type: rr.type, rate: rr.rate, note: '' });
  if (job) { const x = T.drafts[T.drafts.length - 1]; return tlSave(x.key, 'job', job); }
  timesheet();
}
// Everyone's week at a glance: a row per person, each day's paid hours, darker the longer the day. Tap a row to open that timesheet.
// Payroll review: check off each person's week, then save the PDF from the same screen.
const weekPeople = wk => [...new Set((S.data.hours || []).filter(e => e.date >= wk && e.date <= addDays(wk, 6)).map(e => e.who))].sort();
const toFix = (wk, n) => (S.data.hours || []).filter(e => e.who === n && e.date >= wk && e.date <= addDays(wk, 6) && needsLook(e)).length;
// Weeks brought over from Connecteam were already paid, so they count as reviewed until someone changes a line.
const imported = (wk, n) => { const l = (S.data.hours || []).filter(e => e.who === n && e.date >= wk && e.date <= addDays(wk, 6)); return l.length > 0 && l.every(e => e.src === 'ct'); };
const reviewed = (wk, n) => !!((S.data.reviews || {})[wk] || {})[n] || imported(wk, n);
function revBar(wk, n) {
  const ppl = weekPeople(wk), done = ppl.filter(x => reviewed(wk, x)).length, all = ppl.length && done === ppl.length;
  const fix = n ? toFix(wk, n) : 0, done1 = n && reviewed(wk, n);
  return `<div class="pqb${all ? ' all' : ''}">${n && ppl.includes(n) ? (fix && !done1 ? `<button class="pqt fix" data-act="tsfixln">${WARN}Fix ${fix} line${fix > 1 ? 's' : ''} first</button>` : `<button class="pqt${done1 ? ' on' : ''}" data-act="tsrev">${CHECK}${done1 ? 'Reviewed' : `Mark ${esc(first(n))} reviewed`}</button>`) : ''}
    <span class="pqp"><b>${done} of ${ppl.length}</b> reviewed for payroll${all ? ' · ready to send' : ''}</span><button class="pqpdf" data-act="tspdf">${CLIP}Payroll PDF</button></div>`;
}
async function setReview(wk, n, on) {
  if (on && toFix(wk, n)) { S.ts.jump = true; toast('Fix the flagged lines first.'); return timesheet(); }
  const body = { u: S.key, action: 'review', week: wk, who: n, on };
  try {
    const res = (__PREVIEW__ || DEMO) ? (() => { const rv = S.data.reviews ||= {}; rv[wk] ||= {}; if (on) rv[wk][n] = new Date().toISOString(); else delete rv[wk][n]; return { ok: true }; })()
      : await fetch(DATA_URL, { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());
    if (!res.ok) throw new Error(res.error || 'Could not save.');
    if (res.reviews) S.data.reviews = res.reviews;
    buzz();
    if (!on) return timesheet();
    const next = weekPeople(wk).find(x => !reviewed(wk, x));  // straight on to the next person still to check
    if (next) { toast(`${first(n)} reviewed. Next: ${first(next)}.`); return timesheet(next); }
    toast('Everyone is reviewed. Payroll is ready.'); S.ts.who = null; return tsWeek();
  } catch (x) { toast(x.message || 'Could not save.'); }
}
const unreviewLocal = (who, date) => { const rv = S.data.reviews, w = date && mondayOf(date); if (rv?.[w]?.[who]) delete rv[w][who]; };
const COPY_I = I('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>', 15);
const TRASH = I('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', 17), CHECK = I('<path d="M5 12.5l4.5 4.5L19 7"/>', 16);
const PEOPLE_I = I('<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.3 3-5 6-5s5.4 1.7 6 5"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14c2.4.1 4 1.6 4.5 4.5"/>', 18);
function tsWeek() {
  const T = S.ts, wk = T.w, end = addDays(wk, 6), now = mondayOf(today()) === wk, all = S.data.hours || [], split = otSplit(all);
  S.lsheet = 'ts|';
  const rows = all.filter(e => e.date >= wk && e.date <= end), ppl = tsPeople();
  const days = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(wk, i)).filter((d, i) => i < 5 || rows.some(e => e.date === d));
  const t = { reg: 0, ot: 0, brk: 0, gross: 0, pw: 0 };
  for (const e of rows) { if (!e.out) continue; const s = split.get(e); t.reg += s.reg; t.ot += s.ot; t.brk += (+e.lunch || 0) / 60; t.gross += (s.reg + s.ot * 1.5) * (+e.rate || 0); if (e.type === 'PW') t.pw += s.reg + s.ot; }
  const look = rows.filter(needsLook).length;
  const range = `${fmtDay(wk, { month: 'short', day: 'numeric' })} – ${fmtDay(end, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  // One clean grid: plain hours in fixed columns, with a reserved second line ("2 jobs", "Fix") so every row lines up.
  const cell = (n, d) => { const rs = rows.filter(e => e.who === n && e.date === d), h = rs.reduce((a, e) => a + worked(e), 0), live = rs.some(e => !e.out && e.date === today()), bad = rs.some(needsLook);
    const cls = ['tgd', d === today() && 'td', d > today() && 'fut', !rs.length && 'none', live && 'live', bad && 'bad'].filter(Boolean).join(' ');
    if (!rs.length) return `<span class="${cls}"><b>${d > today() ? '' : '–'}</b><small></small></span>`;
    return `<span class="${cls}"><b>${live ? `<i class="cdot"></i>${h ? hm(h) : 'In'}` : hm(h)}</b><small>${bad ? 'Fix' : rs.length > 1 ? `${rs.length} jobs` : ''}</small></span>`; };
  const body = ppl.map(n => { const mine = rows.filter(e => e.who === n), tot = mine.reduce((a, e) => a + worked(e), 0), ot = mine.reduce((a, e) => a + (split.get(e)?.ot || 0), 0), iss = mine.filter(needsLook).length;
    const st = iss ? `<small class="tgst wn">${iss} to fix</small>` : reviewed(wk, n) ? `<small class="tgst ok">${CHECK}Reviewed</small>` : mine.length ? '<small class="tgst">To review</small>' : '';
    return `<button class="tgrow" data-tsw="${esc(n)}"><span class="tgp"><i class="av" style="background:${avColor(n)}">${esc(n[0])}</i><b class="tgf">${esc(first(n))}</b><b class="tgfl">${esc(n)}</b>${st}</span>${days.map(d => cell(n, d)).join('')}<span class="tgw"><b>${tot ? hm(tot) : '–'}</b><small>${ot ? `${hm(ot)} OT` : ''}</small></span></button>`; }).join('');
  const stat = [[hm(t.reg), 'Regular'], [hm(t.ot), 'Overtime'], [hm(t.reg + t.ot), 'Total paid'], [hm(t.brk), 'Unpaid breaks'], [hm(t.pw), 'Prevailing wage'], [money0(t.gross), 'Gross est.']];
  showSheet(`<div class="ov" data-act="tsclose"><div class="sheet pg ed lpop payw tsw" role="dialog" aria-modal="true" aria-labelledby="tH">
    <div class="sh"><h2 id="tH">Timesheets</h2><button class="done" data-act="tsclose">Done</button></div>
    <div class="tsp" role="tablist" aria-label="Person"><button role="tab" aria-selected="true" data-tsw="">${PEOPLE_I}Everyone</button>${ppl.map(x => `<button role="tab" aria-selected="false" data-tsw="${esc(x)}"><i class="av" style="background:${avColor(x)}">${esc(x[0])}</i>${esc(first(x))}</button>`).join('')}</div>
    <div class="wk tswk"><button data-act="tsprev" aria-label="Previous week">${L}</button><b>${range}<br>${now ? '<span class="mt">This week, to date</span>' : '<button class="jt" data-act="tsnow">Back to this week</button>'}</b><button data-act="tsnext" aria-label="Next week"${now ? ' disabled' : ''}>${R}</button></div>
    ${revBar(wk)}
    ${look ? `<p class="hint warnh">${WARN}<span>${look} line${look > 1 ? 's need' : ' needs'} a real sign-out time before payroll. Tap the person to fix.</span></p>` : ''}
    <div class="payrep tsr tgw"><div class="prst tgs">${stat.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>
      <div class="tg" style="--n:${days.length}"><div class="tghd"><span class="tgp">Person</span>${days.map(d => `<span class="tgd${d === today() ? ' td' : ''}"><b>${fmtDay(d, { weekday: 'short' })}</b><small>${+d.slice(5, 7)}/${+d.slice(8)}</small></span>`).join('')}<span class="tgw"><b>Week</b><small>paid</small></span></div>${body}</div></div>
    <p class="tsn">Hours are paid time, after lunch. Tap a person to see every line and fix anything.</p>
  </div></div>`);
}
// Timesheets tab: the page behind is a plain header, and the timesheet itself opens as the page on top (same one as before).
function tsScreen() {
  $('#app').innerHTML = desk() ? dBar('Timesheets', {}) : `<header class="band">${TOPO('lab')}<div class="w"><div class="top">${LOGO}</div><div class="hi"><h1>Timesheets</h1></div></div></header>`;
  // Only when nothing is open: a refresh (or the layout switch that printing sets off) must not replace the payroll report or a form.
  if (!$('#sheet .ov:not(.out)')) { S.ts ||= null; timesheet(); }
}
// Ctrl+P on the Timesheets week prints the payroll report for that week, not the screen, then goes back.
addEventListener('beforeprint', () => {
  if (!S.ts || S.ts.who || !$('#sheet .ov:not(.out) .tsw')) return;
  S.fromTs = true; payReport(S.ts.w); const t = document.title; document.title = S.payTitle || t;
  addEventListener('afterprint', () => { document.title = t; S.fromTs = false; timesheet(); }, { once: true });
});
const backTo = b => !b ? closeSheet() : b.startsWith('ts|') ? timesheet() : laborList(...b.split('|'));
/* ---------- screens ---------- */
function linkScreen() {
  if (APP && !DEMO && (!S.key || S.bad)) return location.replace(APP_HOME + (S.bad ? '#bad' : '#signin'));
  $('#tabs').hidden = true;
  const [h, p] = S.bad ? ['This link was replaced', 'Paul set up a new link for you. Ask him to text it, then open the new one.']
    : S.key ? ['Signing you in…', S.offline ? 'Can\'t reach the schedule. Check your signal and try again.' : '']
    : ['Open your personal link', 'Paul texts each person their own link. Open it on your phone and you\'re signed in for good.'];
  $('#app').innerHTML = `<div class="who">${TOPO('link')}<div class="w">${LOGO}<h1>${h}</h1><p>${p}</p>
    ${S.key && S.offline ? '<button class="btn go" data-act="refresh">Try again</button>' : ''}
    ${S.key ? '' : `<div class="lk">${LINK}<span>No link? Text Paul.</span></div>`}</div></div>`;
}
function todayScreen() {
  const pinBtn = canEdit() ? `<button class="icb${S.data?.pinned?.text ? ' on' : ''}" data-act="pinedit" aria-label="Pinned note for the crew" title="Pinned note for the crew">${PUSHPIN}</button>` : '';
  const k = today(), all = rowsOn(k), off = all.find(r => !r.job), open = myOpen();
  // Signed in: the top card is the job you're on. A scheduled job you're on moves to the top; a job that isn't on
  // your schedule (switched, or signed in somewhere else) replaces the scheduled ones.
  let mine = mineOn(k);
  if (open && open.job) {
    const at = mine.find(r => r.job === open.job);
    mine = at ? [at, ...mine.filter(r => r !== at)]
      : [{ date: k, job: open.job, start: open.in, crew: [S.me], notes: '', title: open.job === 'NEW' ? lineName(open) : '', signed: true }];
  }
  S.leadJob = mine.find(r => r.job)?.job || '';
  let next = null;
  for (let i = 1; i <= 21 && !next; i++) { const d = addDays(k, i), m = mineOn(d); if (m.length) next = { d, r: m }; }
  const tmr = addDays(k, 1), tmrRows = mineOn(tmr), evening = new Date().getHours() >= 15 && tmrRows.length;
  S.rpTop = !!evening;
  const todayBlock = mine.length ? dayCard(mine, 'Today', !!evening) : (evening ? '' : rpDay()) + `<div class="card calm${evening ? ' sm' : ' hero'}"><svg class="ctopo" viewBox="-30 -18 60 36" aria-hidden="true"><use href="#topo-map"/></svg><div class="kick">Today</div><div class="jn">${off ? esc(off.notes || 'No work today') : 'Not scheduled today'}</div><div class="empty">${off ? '' : canEdit() ? 'Nothing on the schedule for you today.' : viewOnly() ? 'Nothing on the schedule today.' : 'Nothing on the schedule for you. Check with Riley if that seems wrong.'}</div>${evening ? '' : clockRow(null)}</div>`;
  const tmrLabel = fmtDay(tmr, { weekday: 'short', month: 'short', day: 'numeric' });
  $('#app').innerHTML = desk() ? dBar(`Hi ${esc(first(S.me))}`, { sub: `${fmtDay(k, { weekday: 'long', month: 'long', day: 'numeric' })}${DEMO ? '' : updated()}`, acts: canEdit() ? dEditBtns('home') : '' }) : `<header class="band tall">${TOPO('today')}<div class="w"><div class="top">${LOGO}<span class="tbtns">${pinBtn}<button class="icb" data-act="search" aria-label="Search everything">${SEARCH}</button><button class="icb" data-act="settings" aria-label="Settings">${GEAR}</button></span></div>
    <div class="hi"><h1>Hi ${esc(first(S.me))}</h1><p>${fmtDay(k, { weekday: 'long', month: 'long', day: 'numeric' })}</p>${DEMO ? '<span class="demo-pill">Demo · made-up company</span>' : updated()}</div></div></header>`;
  // After 3 PM the day flips to tomorrow, so today's report prompt moves to the top.
  const colA = evening ? (myOpen() ? clockRow(null) : '') + rpDay() + dayCard(tmrRows, 'Tomorrow · ' + tmrLabel, false) : todayBlock;
  const colB = (evening ? `<div class="sec">Earlier today</div>` + todayBlock
      : tmrRows.length ? `<div class="sec">Tomorrow · ${tmrLabel}</div>` + dayCard(tmrRows, fmtDay(tmr, { weekday: 'long' }), true)
      : next ? `<div class="sec">Next up · ${fmtDay(next.d, { weekday: 'short', month: 'short', day: 'numeric' })}</div>` + dayCard(next.r, fmtDay(next.d, { weekday: 'long' }), true) : '')
    + holCard() + (viewOnly() ? '' : `<button class="rbtn" data-act="radd">${RCPT}<span><b>Add a receipt</b><small>Gas, supplies, food. Type it in, it goes to the office.</small></span></button>` + pushCard() + ptoCard());
  // Two columns on a computer; on a phone the columns just stack. Office people on a computer also see every crew's day.
  if (desk() && canEdit()) { $('#app').innerHTML += deskDash(all, colA, colB); S.rpTop = false; return; }
  const board = desk() && canEdit() ? crewsToday(all) : '';
  $('#app').innerHTML += `<main class="w lift tcols">${pinCard()}<div class="col">${colA}</div><div class="col">${board}${colB}</div></main>`;
  S.rpTop = false;
}
// Today screen: the next company holiday, from three weeks out, so nobody plans a workday on it.
function holCard() {
  const h = nextHoliday(today(), 21); if (!h) return '';
  const when = h.in === 0 ? 'Today' : h.in === 1 ? 'Tomorrow' : fmtDay(h.d, { weekday: 'long', month: 'short', day: 'numeric' }) + ` · in ${h.in} days`;
  return `<div class="rbtn hcard" role="note">${STAR_I}<span><b>${esc(h.n)}</b><small>${when}. Company holiday, no work.</small></span></div>`;
}
// Computer, editors: every job today with who's on it and whether they've signed in.
function crewsToday(all) {
  const jobs = all.filter(r => r.job).sort((a, b) => mins(a.start) - mins(b.start)), hrsT = hoursAll().filter(e => e.date === today());
  const who = (n, job, start) => { const es = hrsT.filter(e => e.who === n && e.job === job), open = es.find(e => !e.out), h = es.reduce((t, e) => t + worked(e), 0);
    const st = open ? `<em class="on"><i class="cdot"></i>${time12(open.in)}</em>` : es.length ? `<em class="done">${hm(h)}</em>` : `<em${mins(nowHM()) > mins(start) + 30 ? ' class="late"' : ''}>Not in</em>`;
    return `<span class="ctw"><i class="av" style="background:${avColor(n)}">${esc(n[0])}</i>${esc(first(n))}${st}</span>`; };
  const ins = new Set(hrsT.filter(e => !e.out).map(e => e.who)).size, crew = new Set(jobs.flatMap(r => r.crew)).size;
  return `<section class="dpan ctd"><h2>Crews today <span>${ins} of ${crew} signed in</span><button class="dlinkb" data-tab="cal">Week</button></h2>
    ${jobs.length ? jobs.map(r => { const j = jobById(r.job) || {};
      return `<button class="ctr" data-job="${esc(r.job)}" style="--jc:${jobColor(r.job)}"><span class="ctj"><b>${esc(j.name || r.job)}</b><small>${time12(r.start)}${j.pw ? ' · PW' : ''}${j.address ? ' · ' + esc(cleanAddr(j.address).split(',').slice(-2, -1)[0]?.trim() || '') : ''}</small></span><span class="ctc">${r.crew.map(n => who(n, r.job, r.start)).join('')}</span></button>`; }).join('') : '<p class="dempty">Nothing on the schedule today.</p>'}</section>`;
}
function daySection(d, rows) {
  return `<section class="day${d === today() ? ' now' : ''}${S.changed.has(d) ? ' chg' : ''}" data-date="${d}"><div class="dh">${fmtDay(d, { weekday: 'long' })}<span>${fmtDay(d, { month: 'short', day: 'numeric' })}</span>${(n => n && d !== today() ? `<small class="dcnt">${n} job${n > 1 ? 's' : ''}</small>` : '')(rows.filter(r => r.job).length)}${S.changed.has(d) ? '<strong class="ctag">Updated</strong>' : ''}${d === today() ? '<em>Today</em>' : ''}</div>
      ${holiday(d) ? `<div class="hday">${STAR_I}<b>${esc(holiday(d))}</b><span>Company holiday · no work</span></div>` : ''}${holiday(d) && !rows.some(r => r.job) ? '' : rows.length ? rows.map(r => r.job ? `<button class="as${canEdit() ? ' ed' : ''}${r.crew.includes(S.me) ? ' me' : ''}" ${canEdit() ? `data-edrow="${esc(JSON.stringify(r))}"` : `data-job="${r.job}"`}><span class="t">${time12(r.start).replace(/ (AM|PM)$/, '<small>$1</small>')}</span><span class="n">${jdot(r.job)}${esc(jobById(r.job)?.name || r.job)}${pwPill(jobById(r.job))}</span><span class="c">${crewChips(r.crew)}${wxMini(jobById(r.job), r.date)}</span>${canEdit() ? `<span class="pen" aria-hidden="true">${PENCIL}</span>` : ''}${r.notes ? `<span class="x">${esc(r.notes)}</span>` : ''}</button>`
        : canEdit() ? `<button class="dn dno" data-edrow="${esc(JSON.stringify(r))}">${esc(r.notes || 'No work')}<span class="pen" aria-hidden="true">${PENCIL}</span></button>` : `<div class="dn">${esc(r.notes || 'No work')}</div>`).join('') : `<div class="dn dcalm"><svg class="ctopo" viewBox="-20 -6 40 12" aria-hidden="true"><use href="#topo-map"/></svg><span>Open day</span></div>`}</section>`;
}
// Each job keeps one color everywhere on the calendar (bars, legend, day list). Mid tones read on light and dark.
// Same list and order as the sheet script, which gives every job its own color once and saves it (Jobs tab, App color).
const PALETTE = ['#22a861', '#2f7be0', '#eba312', '#ec5b37', '#8b5cf6', '#0ea5a5', '#e0418f', '#7fae12', '#b5793a', '#4f6bd8', '#1f4e9c', '#6b7a8f', '#821717', '#824417', '#826717', '#678217', '#3b8217', '#17823b', '#178270', '#176782', '#174482', '#201782', '#551782', '#821770', '#da6262', '#da9462', '#dabc62', '#bcda62', '#8ada62', '#62da8a', '#62dac6', '#62bcda', '#6294da', '#6c62da', '#a862da', '#da62c6', '#914646', '#916546', '#917e46', '#7e9146', '#5f9146', '#46915f', '#469184', '#467e91', '#466591', '#4c4691', '#714691', '#914684'];
const jobColor = id => { const c = jobById(id)?.color; if (c) return c; const ids = [...new Set((S.data?.schedule || []).filter(r => r.job).map(r => r.job))].sort(); const i = ids.indexOf(id); return i < 0 ? '#8a938c' : PALETTE[i % PALETTE.length]; };
function calScreen() {
  const m0 = S.month, first = fromKey(m0), start = sundayOf(m0), mm = m0.slice(0, 7);
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0), weeks = Math.ceil((first.getDay() + lastDay.getDate()) / 7);
  const rowsFor = d => rowsOn(d);  // everyone; your own days get a dot
  const cells = [...Array(weeks * 7)].map((_, i) => {
    const d = addDays(start, i), rows = rowsFor(d), jobs = rows.filter(r => r.job), off = rows.find(r => !r.job), out = d.slice(0, 7) !== mm;
    const hol = holiday(d);
    const cls = ['cd', hol && 'hol', jobs.some(r => r.crew.includes(S.me)) && 'mine', out && 'out', d === today() && 'tdy', d === S.sel && 'sel', off && 'off', S.changed.has(d) && 'chg', (i % 7 === 0 || i % 7 === 6) && 'we', d < today() && 'past'].filter(Boolean).join(' ');
    const label = `${fmtDay(d, { weekday: 'long', month: 'long', day: 'numeric' })}: ${hol ? esc(hol) + ', company holiday. ' : ''}${off ? esc(off.notes || 'off') : jobs.length ? jobs.map(r => esc(jobById(r.job)?.name || r.job)).join(', ') : 'nothing scheduled'}`;
    return `<button class="${cls}" data-day="${d}" aria-label="${label}"${d === S.sel ? ' aria-pressed="true"' : ''}><b>${+d.slice(8)}</b>${hol ? `<span class="hpl" title="${esc(hol)}">${STAR_I}<em>${esc(HSHORT[hol] || hol)}</em></span>` : ''}${hol && off ? '' : off ? '<span class="ofl">Off</span>' : `<span class="bars">${jobs.slice(0, 3).map(r => `<i style="background:${jobColor(r.job)}"></i>`).join('')}${jobs.length > 3 ? `<span class="more">+${jobs.length - 3}</span>` : ''}</span><span class="cn">${jobs.map(r => `<i data-cj="${r.job}" style="--c:${jobColor(r.job)}"><b>${esc(jobById(r.job)?.name || r.job)}</b><s>${esc(r.crew.map(n => String(n).split(' ')[0]).join(', '))}</s></i>`).join('')}</span>`}</button>`;
  }).join('');
  const seen = [...new Set((S.data?.schedule || []).filter(r => r.job && r.date.startsWith(mm)).map(r => r.job))];
  // Weekends are rare: a Sat or Sun column shrinks unless something is scheduled on it this month.
  const weWork = k => [...Array(weeks)].some((_, w) => rowsFor(addDays(start, w * 7 + k)).some(r => r.job)), weW = on => on ? (desk() ? '.6fr' : '1fr') : (desk() ? '.32fr' : '.5fr');
  const dayN = id => new Set((S.data?.schedule || []).filter(r => r.job === id && r.date.startsWith(mm)).map(r => r.date)).size;
  const legend = seen.map(id => `<button class="lg" data-job="${id}"><i style="background:${jobColor(id)}"></i><span class="lgt">${esc(jobById(id)?.name || id)}</span><small class="lgn">${(n => n + (n > 1 ? ' days' : ' day'))(dayN(id))}</small></button>`).join('');
  $('#app').innerHTML = `${desk() ? dBar(first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }), { lead: `${dIcon('mprev', L, 'Previous month')}${dIcon('mnext', RIGHT, 'Next month')}`, sub: mm === today().slice(0, 7) ? 'This month' : '<button class="jt" data-act="mnow">Back to this month</button>' }) : `<header class="band">${TOPO('bar')}<div class="w"><div class="top">${LOGO}<span class="tbtns"><button class="icb" data-act="search" aria-label="Search everything">${SEARCH}</button><button class="icb" data-act="settings" aria-label="Settings">${GEAR}</button></span></div>
    <div class="wk"><button data-act="mprev" aria-label="Previous month">${L}</button><b>${first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}<br>${mm === today().slice(0, 7) ? '<span class="mt">This month</span>' : '<button class="jt" data-act="mnow">Back to this month</button>'}</b><button data-act="mnext" aria-label="Next month">${R}</button></div></div></header>`}
  <main class="w calw" style="--wk:${weeks};--sa:${weW(weWork(6))};--su:${weW(weWork(0))}"><div class="cal"><div class="cw" aria-hidden="true">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(x => `<span>${x}</span>`).join('')}</div><div class="cg">${cells}</div>
    ${legend ? `<p class="mykey"><i></i>Days you're on the schedule</p>` : (canEdit() && dNone('Nothing scheduled this month.', ['data-act="edadd"', 'Add to the schedule'], 'dncal')) || `<p class="empty" style="margin:12px 4px 2px">Nothing scheduled this month.</p>`}</div>
    ${legend && desk() ? `<div class="sec">Jobs this month</div><div class="legend">${legend}</div>` : ''}</main>
  ${weekBoard()}
  ${legend && !desk() ? `<main class="w calw calx"><div class="sec">Jobs this month</div><div class="legend card lgc">${legend}</div></main>` : ''}`;
}
// Under the calendar: the week of the picked day, one section per day (weekends only when something is on).
function weekBoard() {
  const w = sundayOf(S.sel), days = [...Array(7)].map((_, i) => addDays(w, i)), cur = w === sundayOf(today());
  const span = `${fmtDay(days[0], { month: 'short', day: 'numeric' })} – ${fmtDay(days[6], { month: 'short', day: 'numeric' })}`;
  return `<div class="w wkhd"><button class="icb" data-act="wprev" aria-label="Previous week">${L}</button><b>${cur ? 'This week' : 'Week of ' + fmtDay(w, { month: 'short', day: 'numeric' })}<small>${span}</small></b><button class="icb" data-act="wnext" aria-label="Next week">${RIGHT}</button></div>
  <main class="w board wkb">${days.map(d => {
    const rows = rowsOn(d), wkend = [0, 6].includes(fromKey(d).getDay());
    if (wkend && !rows.length) return '';
    const html = daySection(d, rows);
    return d === S.sel ? html.replace('<section class="day', '<section class="day dpk') : html;
  }).join('')}</main>`;
}
function weekScreen() {
  const days = [...Array(7)].map((_, i) => addDays(S.week, i));
  const label = `${fmtDay(days[0], { month: 'short', day: 'numeric' })} – ${fmtDay(days[6], { month: 'short', day: 'numeric' })}`;
  $('#app').innerHTML = `<header class="band">${TOPO('bar')}<div class="w"><div class="top">${LOGO}<span class="tbtns"><button class="icb" data-act="search" aria-label="Search everything">${SEARCH}</button><button class="icb" data-act="settings" aria-label="Settings">${GEAR}</button></span></div>
    <div class="wk"><button data-act="wprev" aria-label="Previous week">${L}</button><b>${S.week === mondayOf(today()) ? 'This week' : label}<br><span style="font-weight:500;font-size:13px;color:#9aa69d">${label}</span></b><button data-act="wnext" aria-label="Next week">${R}</button></div></div></header>
  <main class="w board">${days.map(d => {
    const rows = rowsOn(d), wkend = [0, 6].includes(fromKey(d).getDay());
    if (wkend && !rows.length) return '';
    return daySection(d, rows);
  }).join('')}</main>`;
}
function jobLists() {
  const q = S.q.trim().toLowerCase(), all = (S.data?.jobs || []).filter(j => !q || (j.name + ' ' + j.gc + ' ' + j.address + ' ' + j.id).toLowerCase().includes(q));
  return { on: all.filter(j => j.status === 'In Progress'), up: all.filter(j => j.status !== 'In Progress').sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999')) };
}
function jobsScreen() { $('#app').innerHTML = jobsHTML(); }
function jobsHTML(listOnly) {
  const { on, up } = jobLists();
  const row = j => `<button class="jl${desk() && j.id === S.job ? ' sel' : ''}" data-job="${j.id}"><div class="n">${jdot(j.id)}${esc(j.name)}<span class="jid">${esc(j.id)}</span>${pwPill(j)}</div>
    <div class="m"><span>${esc([j.gc, city(j.address)].filter(Boolean).join(' · '))}${j.start && j.status !== 'In Progress' && j.start >= today() ? ' · starts ' + fmtDay(j.start, { month: 'short', day: 'numeric', year: j.start.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' }) : ''}</span>${canEdit() && jobTotal(j.id) ? `<b class="jt2" title="Labor and receipts">${money0(jobTotal(j.id))}</b>` : ''}</div></button>`;
  const list = `${on.length ? `<div class="sec">In progress <span class="secn">${on.length}</span></div>${on.map(row).join('')}` : ''}${up.length ? `<div class="sec">Coming up <span class="secn">${up.length}</span></div>${up.map(row).join('')}` : ''}${!on.length && !up.length ? '<p class="empty" style="margin-top:20px">No jobs match.</p>' : ''}`;
  if (listOnly) return list;
  return `<header class="band">${TOPO('bar')}<div class="w"><div class="top">${LOGO}<span class="tbtns"><button class="icb" data-act="search" aria-label="Search everything">${SEARCH}</button><button class="icb" data-act="settings" aria-label="Settings">${GEAR}</button></span></div>
    <label class="search">${SEARCH}<input id="q" type="search" placeholder="Search jobs, GCs, cities" value="${esc(S.q)}" autocomplete="off"></label></div></header>
  <main class="w">${rpAllBtn()}${on.length ? `<div class="sec">In progress <span class="secn">${on.length}</span></div>${on.map(row).join('')}` : ''}${up.length ? `<div class="sec">Coming up <span class="secn">${up.length}</span></div>${up.map(row).join('')}` : ''}${!on.length && !up.length ? '<p class="empty" style="margin-top:20px">No jobs match.</p>' : ''}</main>`;
}
// Computer: a compact job list on the left and a job overview built for a wide screen on the right.
const JF = [['all', 'All'], ['on', 'Active'], ['up', 'Upcoming'], ['done', 'Done']];
// Job list sort (computer). Kept per computer. Pinned jobs keep their own drag order.
const JSORT = [['num', 'Job #'], ['name', 'Name'], ['cost', 'Cost so far'], ['hrs', 'Hours worked'], ['next', 'Next on schedule'], ['recent', 'Recent activity'], ['start', 'Start date']];
const jNum = id => { const m = String(id).match(/(\d+)/); return m ? +m[1] : 9999; };
const jNext = id => (S.data.schedule || []).filter(r => r.job === id && r.date >= today()).map(r => r.date).sort()[0] || '';
const jLast = id => [...(S.data.hours || []).filter(e => e.job === id).map(e => e.date), ...(S.data.receipts || []).filter(r => r.job === id).map(r => r.date)].sort().pop() || '';
document.addEventListener('change', e => { const t = e.target; if (!t.matches?.('[data-jsort]')) return; store.set('jsort', t.value); buzz(); const l = $('.jlist'); if (l) { const sc = l.querySelector('.jrows')?.scrollTop; l.innerHTML = deskList(); const r = l.querySelector('.jrows'); if (r) r.scrollTop = sc || 0; } });
function jSort(list) {
  const k = store.get('jsort') || 'start', v = j => k === 'cost' ? -jobTotal(j.id) : k === 'hrs' ? -jobLabor(j.id).h : 0;
  const cmp = { num: (a, b) => jNum(a.id) - jNum(b.id), name: (a, b) => a.name.localeCompare(b.name), cost: (a, b) => v(a) - v(b) || jNum(a.id) - jNum(b.id), hrs: (a, b) => v(a) - v(b) || jNum(a.id) - jNum(b.id),
    next: (a, b) => (jNext(a.id) || '9999').localeCompare(jNext(b.id) || '9999') || jNum(a.id) - jNum(b.id), recent: (a, b) => jLast(b.id).localeCompare(jLast(a.id)) || jNum(a.id) - jNum(b.id),
    start: (a, b) => (a.start || '9999').localeCompare(b.start || '9999') || jNum(a.id) - jNum(b.id) }[k] || null;
  return cmp ? list.slice().sort(cmp) : list;
}
function deskList() {
  const q = S.q.trim().toLowerCase(), f = S.jf || 'all';
  const all = (S.data?.jobs || []).filter(j => !q || (j.name + ' ' + j.gc + ' ' + j.address + ' ' + j.id).toLowerCase().includes(q));
  const pins = f === 'all' ? jPins().map(id => all.find(j => j.id === id)).filter(Boolean) : [], pinned = new Set(pins.map(j => j.id)), rest = all.filter(j => !pinned.has(j.id));
  const grp = { pin: pins, on: jSort(rest.filter(j => j.status === 'In Progress')), up: jSort(rest.filter(j => j.status !== 'In Progress' && j.status !== 'Complete')),
    done: jSort(rest.filter(j => j.status === 'Complete')) };
  const row = j => { const meta = [j.gc, city(j.address)].filter(Boolean).join(' · '), soon = j.start && j.status !== 'In Progress' && j.start >= today() ? fmtDay(j.start, { month: 'short', day: 'numeric' }) : '';
    const pd = f === 'all' && pinned.has(j.id) && !S.q.trim();
    return `<button class="jrow${j.id === S.job ? ' sel' : ''}${pd ? ' jpinned' : ''}" data-job="${j.id}"${pd ? ' draggable="true" title="Drag to reorder your pinned jobs"' : ''}><span class="jn1">${jdot(j.id)}<b>${esc(j.name)}</b><span class="jid">${esc(j.id)}</span>${pwPill(j)}${jPinBtn(j.id)}</span>
      <span class="jn2"><span>${esc(meta)}</span>${sortTag(j) || (canEdit() && jobTotal(j.id) ? `<em>${money(jobTotal(j.id))}</em>` : soon ? `<em>Starts ${soon}</em>` : '')}</span></button>`; };
  const sortTag = j => { const k = store.get('jsort'); if (k === 'hrs') { const h = jobLabor(j.id).h; return h ? `<em>${hrsL(h)}</em>` : ''; } if (k === 'next') { const n = jNext(j.id); return n ? `<em>${n === today() ? 'Today' : fmtDay(n, { month: 'short', day: 'numeric' })}</em>` : ''; }
    if (k === 'recent') { const n = jLast(j.id); return n ? `<em>Last ${fmtDay(n, { month: 'short', day: 'numeric' })}</em>` : ''; } return ''; };
  const sect = (k, label) => grp[k].length && (f === 'all' || f === k) ? `<div class="jgh">${label}<span>${grp[k].length}</span></div>${grp[k].map(row).join('')}` : '';
  const body = (grp.pin.length ? `<div class="jgh"><b class="jghp">${STAR_I}Pinned</b><span>${grp.pin.length}</span></div>${grp.pin.map(row).join('')}` : '') + sect('on', 'In progress') + sect('up', 'Coming up') + sect('done', 'Complete');
  const sk = store.get('jsort') || 'start', jsel = `<label class="jsort">Sort<select data-jsort aria-label="Sort jobs">${JSORT.map(([k, l]) => `<option value="${k}"${k === sk ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
  return `${rpAllBtn()}<div class="jfil" role="group" aria-label="Show">${JF.map(([k, l]) => `<button data-jf="${k}" aria-pressed="${f === k}">${l}</button>`).join('')}</div>${jsel}
    <div class="jrows">${body || (S.q.trim() || f !== 'all' ? dNone(S.q.trim() ? `No jobs match “${esc(S.q.trim())}”.` : `No ${JF.find(x => x[0] === f)[1].toLowerCase()} jobs.`, ['data-act="jfclear"', 'Show all jobs', ''], 'dnl')
      : canEdit() && dNone('No jobs yet.', ['data-act="addpick" data-pick="job"', 'New job'], 'dnl')) || '<p class="empty" style="padding:24px 16px">No jobs match.</p>'}</div>`;
}
function deskPane(j) {
  const site = j.site || {}, k = today(), sched = (S.data.schedule || []).filter(r => r.job === j.id && r.date >= k).sort((a, b) => a.date.localeCompare(b.date) || (a.start || '').localeCompare(b.start || ''));
  const days = [...new Set((S.data.schedule || []).filter(r => r.job === j.id).map(r => r.date))].sort(), done = days.filter(d => d < k).length, on = days.includes(k), next = days.find(d => d > k);
  const f = d => fmtDay(d, { weekday: 'short', month: 'short', day: 'numeric' }), na = v => /^n\/?a\b/i.test(String(v || '').trim()) ? '' : v;
  const tile = (label, big, sub, extra = '') => `<div class="kpi"><span class="kl">${label}</span><b class="kb">${big}</b>${sub ? `<span class="ks">${sub}</span>` : ''}${extra}</div>`;
  const bar = days.length ? `<div class="kbar">${days.length <= 40 ? days.map(d => `<i class="${d < k ? 'dn2' : d === k ? 'now' : ''}"></i>`).join('') : `<i class="dn2" style="flex:${done}"></i><i style="flex:${days.length - done}"></i>`}</div>` : '';
  const prog = !days.length ? tile('Schedule', 'Not scheduled', 'Nothing on the calendar yet')
    : tile('Schedule', on ? `Day ${done + 1} of ${days.length}` : done === days.length ? 'Wrapped up' : done ? `${done} of ${days.length} days` : `Starts ${fmtDay(days[0], { month: 'short', day: 'numeric' })}`,
      next ? `Next: ${f(next)}` : done === days.length ? `Last day ${f(days[days.length - 1])}` : 'Last scheduled day', bar);
  const nr = sched.find(r => r.date >= k), crewT = nr ? tile(nr.date === k ? 'Crew today' : 'Next crew', `<span class="kav">${nr.crew.map(n => `<i class="av" style="background:${avColor(n)}" title="${esc(n)}">${esc(first(n)[0] || '')}</i>`).join('')}</span>`, `${esc(nr.crew.map(first).join(', '))} · ${nr.date === k ? time12(nr.start) : f(nr.date)}`)
    : tile('Crew', '—', 'No one scheduled');
  const w = j.geo ? wxFor(j, k) : null, wxT = w ? tile('Weather today', `${wxIcon(w.code, 22)} ${w.hi}° <small>${w.lo}°</small>`, `${w.pop}% chance of rain`) : tile('Weather', '—', j.geo ? 'Loading' : 'No location yet');
  const recs = recsFor(j.id), cost = canEdit() ? tile('Costs so far', money(jobTotal(j.id)), `<span class="ks2">Labor <b>${money0(jobLabor(j.id).c)}</b></span><span class="ks2">Receipts <b>${money0(rcptTotal(j.id))}</b></span>`) : tile('Your receipts', String(recs.length), recs.length ? money(recs.reduce((t, r) => t + (+r.amount || 0), 0)) : 'None yet');
  const cell = (v, tbd) => v ? `<span class="${tbd || /tbd|confirm/i.test(v) ? 'tbd' : ''}">${esc(v)}</span>` : '<span class="dash">—</span>';
  let lastArea = null;
  const rows = (j.scope || []).map((s, i) => { const head = s.area !== lastArea ? `<tr class="ga"><td colspan="${canEdit() ? 8 : 7}">${esc(s.area || 'General')}</td></tr>` : ''; lastArea = s.area;
    return head + `<tr class="st"><td class="sc"><b>${esc(s.product || '—')}</b>${s.scope ? `<small>${esc(s.scope)}</small>` : ''}</td><td>${cell(na(s.color))}</td><td>${cell(na(s.sheen))}</td><td class="num">${cell(s.coats)}</td>
      <td>${cell(na(s.sqft))}</td><td class="num">${cell(s.gallons ? (/\D/.test(s.gallons) ? s.gallons : s.gallons + ' gal') : '')}</td>${canEdit() ? `<td class="ed"><button class="tpen" data-sidx="${i}" aria-label="Edit this line" title="Edit this line">${PENCIL}</button></td>` : ''}</tr>`; }).join('');
  const scope = `<section class="dcard"><div class="dch"><h3>Scope &amp; products</h3>${canEdit() ? '<button class="addl" data-act="sadd">+ Add line</button>' : ''}</div>
    ${rows ? `<div class="tscroll"><table class="stbl"><thead><tr><th>Product &amp; scope</th><th>Color</th><th>Sheen</th><th class="num">Coats</th><th>Coverage</th><th class="num">Qty</th>${canEdit() ? '<th></th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>`
      : (canEdit() && dNone('No scope lines yet. Add the products, colors and sheens so the crew has them on site.', ['data-act="sadd"', 'Add the first line'])) || '<p class="empty">Scope hasn\'t been entered yet. Check with Riley before starting.</p>'}</section>`;
  const wx5 = j.geo && WX.data[geoKey(j)] ? `<section class="dcard"><div class="dch"><h3>Weather at the site</h3></div><div class="wx5">${[...Array(5)].map((_, n) => { const d = addDays(k, n), x = wxFor(j, d); if (!x) return '';
    return `<div><b>${n ? fmtDay(d, { weekday: 'short' }) : 'Today'}</b>${wxIcon(x.code, 22)}<span>${x.hi}° <i>${x.lo}°</i></span><small>${x.pop}%</small></div>`; }).join('')}</div></section>` : '';
  const siteC = `<section class="dcard"><div class="dch"><h3>Site</h3>${canEdit() ? '<button class="addl" data-act="jedit">Edit</button>' : ''}</div>${siteMap(j)}
    ${j.address ? `<div class="daddr">${PIN}<span>${esc(j.address)}</span></div>` : '<p class="empty">No address yet.</p>'}
    ${Object.keys(site).length ? `<dl class="kv">${[['Contact', site.contact], ['Phone', site.phone], ['Email', site.email], ['Access', site.access]].filter(x => x[1]).map(([a, v]) => `<dt>${a}</dt><dd>${linkify(v)}</dd>`).join('')}</dl>` : ''}</section>`;
  const schedC = `<section class="dcard"><div class="dch"><h3>On the schedule</h3></div>${sched.length ? sched.slice(0, 6).map(r => `<div class="dsr"><span class="dsd">${f(r.date)}<small>${time12(r.start)}</small></span><span class="dsc">${crewChips(r.crew)}</span></div>`).join('') + (sched.length > 6 ? `<p class="empty" style="margin:8px 0 0">+${sched.length - 6} more days</p>` : '') : '<p class="empty">Nothing upcoming.</p>'}</section>`;
  const head = `<div class="jhd"><div class="jht"><h1>${jdot(j.id)}${esc(j.name)}</h1>
      <p>${[j.id, j.gc && 'GC: ' + j.gc, j.type, city(j.address)].filter(Boolean).map(esc).join(' · ')}${j.status === 'In Progress' ? '<span class="pill on">In progress</span>' : j.status ? `<span class="pill">${esc(j.status)}</span>` : ''}${j.pw ? `<span class="pill pwp">PW ${usd(j.pw.rate)}/hr</span>` : ''}</p></div>
    <div class="jha">${j.address ? `<a class="btn go" href="${mapsUrl(j.address)}" target="_blank" rel="noopener">${NAV}Navigate</a>` : ''}${canEdit() ? `<button class="btn" data-act="jedit">${PENCIL}Edit job</button>` : ''}</div></div>
    ${j.crewNotes ? `<div class="note">${WARN}<span>${esc(j.crewNotes)}</span></div>` : ''}
    <div class="kpis">${prog}${crewT}${wxT}${cost}</div>`;
  return { head, scope, rcpt: rcptSection(j), site: siteC, wx: wx5, sched: schedC };
}
function deskJobs() {
  if (!jobById(S.job)) { const all = S.data?.jobs || []; S.job = (all.find(j => j.status === 'In Progress') || all[0])?.id || null; }
  const head = dBar('Jobs', { search: ['q', 'Search jobs, GCs, cities'], acts: `${canEdit() ? `<button class="dbtn" data-act="rpall">${CLIP}Daily reports</button><button class="dbtn pri" data-act="addpick" data-pick="job">${PLUS}New job</button>` : ''}` });
  const j = jobById(S.job);
  // The job list stays on the left; the job itself is split into tabs so nothing scrolls forever.
  let pane = '<p class="empty" style="padding:40px 8px">No jobs yet.</p>';
  if (j) {
    const P = deskPane(j), rp = rpSection(j);
    pane = P.head + ptabs('dj', [
      ['ov', 'Overview', `<div class="djov"><div class="djc">${P.sched}${P.wx}</div><div class="djc">${P.site}</div></div>`],
      ...(subsOf(j.id).length ? [['sub', 'Sub-jobs', subTab(j), subsOf(j.id).length]] : []),
      ['scope', 'Scope', P.scope, (j.scope || []).length],
      ['cost', canEdit() ? 'Costs' : 'Your receipts', canEdit() ? jobCostView(j, true) : P.rcpt],
      ['sched', 'Schedule', schedAll(j)],
      ['rp', 'Reports', rp || '<section class="dcard"><p class="empty">No daily reports for this job yet.</p></section>', (S.data?.reports || []).filter(x => x.job === j.id).length]]);
  }
  $('#app').innerHTML = `${head}<div class="w jgrid djt"><aside class="jlist">${deskList()}</aside><section class="djp" data-jp="${esc(S.job || '')}">${pane}</section></div>`;
}
// Computer job page, Schedule tab: every day on the calendar for the job, coming up first, then what's done.
function schedAll(j) {
  const k = today(), rows = (S.data.schedule || []).filter(r => r.job === j.id).sort((a, b) => a.date.localeCompare(b.date) || (a.start || '').localeCompare(b.start || ''));
  const up = rows.filter(r => r.date >= k), past = rows.filter(r => r.date < k).reverse();
  const hrsOn = d => (S.data.hours || []).filter(e => e.job === j.id && e.date === d).reduce((t, e) => t + worked(e), 0);
  const row = r => `<div class="dsr"><span class="dsd">${fmtDay(r.date, { weekday: 'short', month: 'short', day: 'numeric' })}<small>${time12(r.start)}</small></span><span class="dsc">${crewChips(r.crew)}</span>${canEdit() && r.date <= k && hrsOn(r.date) ? `<em class="dsh">${hrsL(hrsOn(r.date))}</em>` : ''}</div>`;
  return `<div class="djov"><section class="dcard"><div class="dch"><h3>Coming up · ${up.length}</h3></div>${up.length ? up.map(row).join('') : '<p class="empty">Nothing upcoming.</p>'}</section>
    <section class="dcard"><div class="dch"><h3>Done · ${past.length} day${past.length === 1 ? '' : 's'}</h3></div>${past.length ? past.map(row).join('') : '<p class="empty">No days worked yet.</p>'}</section></div>`;
}
function jobScreen() {
  const j = jobById(S.job); if (!j) { S.job = null; return render(); }
  const site = j.site || {}, wk = (S.data.schedule || []).filter(r => r.job === j.id && r.date >= today()).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
  const tag = (l, v) => v ? `<span class="tag${/tbd|confirm/i.test(v) ? ' tbd' : ''}">${l ? l + ' ' : ''}<b>${esc(v)}</b></span>` : '';
  const na = v => /^n\/?a\b/i.test(String(v || '').trim()) ? '' : v;
  const step = s => `<${canEdit() ? `button class="st ed" data-sidx="${j.scope.indexOf(s)}"` : 'div class="st"'}>${canEdit() ? `<span class="pen">${PENCIL}</span>` : ''}${s.scope ? `<div class="s">${esc(s.scope)}</div>` : ''}${s.product ? `<div class="p">${esc(s.product)}</div>` : ''}
    <div class="tags">${tag('Color', na(s.color))}${tag('', na(s.sheen))}${s.coats ? tag('Coats', s.coats) : ''}${tag(/sf\/gal/i.test(s.sqft) ? 'Coverage' : 'Area', na(s.sqft))}${s.gallons ? tag('Qty', /\D/.test(s.gallons) ? s.gallons : s.gallons + ' gal') : ''}</div></${canEdit() ? 'button' : 'div'}>`;
  const groups = []; for (const s of j.scope || []) { const g = groups[groups.length - 1]; if (g && g.area === s.area) g.items.push(s); else groups.push({ area: s.area, items: [s] }); }
  const spec = g => `<div class="sp"><div class="a">${esc(g.area)}</div>${g.items.map(step).join('')}</div>`;
  $('#app').innerHTML = `<header class="band">${TOPO('job')}<div class="w jp"><div class="jtop"><button class="back" data-act="back">${L}Back</button>${canEdit() ? `<button class="edb" data-act="jedit">${PENCIL}Edit job</button>` : ''}</div>
    <h1>${jdot(j.id)}${esc(j.name)}</h1><p>${esc([j.gc && 'GC: ' + j.gc, j.type].filter(Boolean).join(' · '))}${j.status === 'In Progress' ? '<span class="pill on">In progress</span>' : ''}</p></div></header>
  <main class="w jcols"><div class="col">
    <div class="card">${siteMap(j)}${j.address ? `<div class="addr" style="margin:0">${PIN}<span>${esc(j.address)}</span></div><div class="btns" style="grid-template-columns:1fr"><a class="btn go" href="${mapsUrl(j.address)}" target="_blank" rel="noopener">${NAV}Navigate</a></div>` : '<div class="empty">No address yet.</div>'}
      ${pwStrip(j)}
      ${j.crewNotes ? `<div class="note">${WARN}<span>${esc(j.crewNotes)}</span></div>` : ''}</div>
    ${jobProgress(j)}
    ${j.geo && WX.data[geoKey(j)] ? `<div class="sec">Weather at the site</div><div class="card wxd">${[...Array(5)].map((_, n) => { const d = addDays(today(), n), w = wxFor(j, d); if (!w) return '';
      return `<div class="wd"><b>${n ? fmtDay(d, { weekday: 'short' }) : 'Today'}</b>${wxIcon(w.code, 24)}<span>${w.hi}° <i>${w.lo}°</i></span><small>${w.pop}%</small></div>`; }).join('')}</div>` : ''}
    </div><div class="col">
    ${ptabs('job', [
      ['scope', 'Scope', `<div class="sech"><div class="sec">Scope &amp; products</div>${canEdit() ? '<button class="addl" data-act="sadd">+ Add line</button>' : ''}</div><div class="card">${groups.length ? groups.map(spec).join('') : '<div class="empty">Scope hasn\'t been entered yet. Check with Riley before starting.</div>'}</div>`],
      ['sched', 'Schedule', wk.length ? `<div class="card">${wk.map(r => `<div class="sr"><div class="sd">${fmtDay(r.date, { weekday: 'short', month: 'short', day: 'numeric' })}<span>${time12(r.start)}</span></div><div class="c">${crewChips(r.crew)}</div></div>`).join('')}</div>` : '<div class="card"><div class="empty">Nothing on the schedule.</div></div>'],
      ['site', 'Site', `<div class="sech"><div class="sec">Site &amp; contacts</div>${canEdit() ? '<button class="addl" data-act="jedit">Edit</button>' : ''}</div><div class="card">${Object.keys(site).length ? `<dl class="kv">${[['Contact', site.contact], ['Phone', site.phone], ['Email', site.email], ['Access', site.access]].filter(x => x[1]).map(([k, v]) => `<dt>${k}</dt><dd>${linkify(v)}</dd>`).join('')}</dl>` : '<div class="empty">No site contact entered yet.</div>'}</div>`],
      ['rp', 'Reports', rpSection(j)],
      ['cost', 'Costs', rcptSection(j)]])}
  </div></main>`;
}
function settings() {
  showSheet(`<div class="ov" data-act="close"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="stH"><div class="sh"><h2 id="stH">Settings</h2><button class="done" data-act="close">Done</button></div>
    <p class="empty" style="margin:0">Signed in as <b style="color:var(--ink)">${esc(S.me)}</b></p>
    <p class="empty" style="margin:4px 0 0;font-size:14px">Not you, or got a new phone? Ask Paul for your link.</p>
    <button class="btn go" data-act="refresh">Refresh schedule</button>
    ${pushSection()}
    <div class="sec">Appearance</div>
    <div class="seg2 seg3" role="group" aria-label="Appearance">${[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button data-theme-set="${v}" aria-pressed="${(store.get('theme') || 'auto') === v}">${l}</button>`).join('')}</div>

    <p class="empty" style="margin:6px 0 0;font-size:13px">Auto matches your ${desk() ? 'computer' : 'phone'}'s setting. Your look and color only change ${desk() ? 'this computer' : 'this phone'}.</p>
    <div class="sec">App color</div>
    <div class="accg" role="group" aria-label="App color">${Object.entries(ACCENTS).map(([v, l]) => `<button data-accent-set="${v}" aria-pressed="${accentOf() === v}" aria-label="${l}"><i class="accsw" style="background:linear-gradient(135deg,${v === 'green' ? '#3a904b,#1d4726' : accHex('#4a8066', v) + ',' + accHex('#253f33', v)})"></i><span>${l}</span></button>`).join('')}</div>
    ${APP ? `<div class="sec">Home screen widgets</div>
    <p class="empty" style="margin:0 0 4px;font-size:14px">Your day and week on the home screen. Add them, pick when they flip to tomorrow, and turn weather on or off.</p>
    <button class="btn" data-act="widgets">Widgets and app settings</button>${S.appUpd ? '<button class="btn go" data-act="appupd">Update the Crew Hub app</button>' : ''}` : ''}
    ${!APP && ANDROID && !desk() && !DEMO ? `<div class="sec">Android app</div>
    <p class="empty" style="margin:0 0 4px;font-size:14px">Same hub, plus home screen widgets with your day and week. Tap below: your link gets copied, then paste it when the app opens.</p>
    <button class="btn go" data-act="getapp">Get the Android app</button>` : ''}
    ${installed() || (ANDROID && !desk() && !DEMO) ? '' : desk() ? `<div class="sec">Install it on this computer</div>
    <ol><li>In Chrome, click the install icon at the right end of the address bar (or ⋮ menu, <b>Cast, save, and share</b>, <b>Install page as app</b>).</li><li>Open MPNW Crew Hub from the Start menu, taskbar or desktop.</li></ol>` : `<div class="sec">Put this on your home screen</div>
    <ol>${isIOS ? '<li>In Safari, tap the Share button.</li><li>Tap <b>Add to Home Screen</b>, then Add.</li>' : '<li>In Chrome, tap the ⋮ menu.</li><li>Tap <b>Add to Home screen</b> (or Install app).</li>'}<li>Open MPNW Crew from the new icon.</li></ol>`}
    <p class="empty" style="font-size:13px;margin-top:16px">MPNW Crew Hub ${VERSION} · build ${typeof __BUILD__ === 'string' ? __BUILD__.slice(4) : 'preview'}${S.data?.updated ? ' · schedule ' + new Date(S.data.updated).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : ''}</p></div></div>`);
}

/* ---------- weather (Open-Meteo, free, no key). Each job has geo [lat, lng] from the sheet script. ---------- */
const WX_ICONS = {
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  part: '<path d="M8 5.5V4M3.8 9.7H2.5M4.9 6.6l-.9-.9M11.6 6.6l.9-.9"/><path d="M5.6 11.3a3.4 3.4 0 0 1 6-2.6"/><path d="M8 19h9.5a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6 1.2A3 3 0 0 0 8 19z"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.4A3.4 3.4 0 0 0 7 18.5z"/>',
  rain: '<path d="M7 14.5h10.5a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.4A3.4 3.4 0 0 0 7 14.5z"/><path d="M8.5 17.5l-1 2.5M12.5 17.5l-1 2.5M16.5 17.5l-1 2.5"/>',
  snow: '<path d="M7 14.5h10.5a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.4A3.4 3.4 0 0 0 7 14.5z"/><path d="M8.5 18.5h.01M12 20h.01M15.5 18.5h.01"/>',
  fog: '<path d="M4 9h16M6 13h12M4 17h16"/>'
};
const wxKind = c => c <= 1 ? 'sun' : c <= 2 ? 'part' : c === 3 ? 'cloud' : c <= 48 ? 'fog' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow' : 'rain';
const wxIcon = (c, s = 18) => I(WX_ICONS[wxKind(c)], s);
const WX = { data: store.get('wx') || {}, at: store.get('wxAt') || 0 };
const geoKey = j => j?.geo ? j.geo.map(n => (+n).toFixed(2)).join(',') : '';
const wxFor = (j, d) => WX.data[geoKey(j)]?.[d] || null;
const wxLine = (j, d) => {
  const w = wxFor(j, d); if (!w) return '';
  return `<div class="wx">${wxIcon(w.code)}<b>${w.hi}°</b><span>/ ${w.lo}°</span><span class="wxp">${I('<path d="M12 3.5s-5.5 6-5.5 10a5.5 5.5 0 0 0 11 0c0-4-5.5-10-5.5-10z"/>', 13)}${w.pop}%</span></div>`;
};
const wxMini = (j, d) => { const w = wxFor(j, d); return w ? `<span class="wxs">${wxIcon(w.code, 15)}${w.hi}°${w.pop >= 20 ? ` · ${w.pop}%` : ''}</span>` : ''; };
async function loadWeather(force) {
  const jobs = (S.data?.jobs || []).filter(j => j.geo), keys = [...new Set(jobs.map(geoKey))];
  if (!keys.length || (!force && Date.now() - WX.at < 36e5 && keys.every(k => WX.data[k]))) return;
  try {
    let list;
    if (__PREVIEW__) list = keys.map((k, i) => previewForecast(i));
    else {
      const [lat, lng] = [keys.map(k => k.split(',')[0]).join(','), keys.map(k => k.split(',')[1]).join(',')];
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&temperature_unit=fahrenheit&timezone=America%2FLos_Angeles&forecast_days=10`);
      if (!r.ok) throw new Error('wx'); const j = await r.json(); list = Array.isArray(j) ? j : [j];
    }
    keys.forEach((k, i) => { const d = list[i]?.daily; if (!d) return; WX.data[k] = Object.fromEntries(d.time.map((t, n) => [t, { code: d.weather_code[n], hi: Math.round(d.temperature_2m_max[n]), lo: Math.round(d.temperature_2m_min[n]), pop: d.precipitation_probability_max[n] ?? 0 }])); });
    WX.at = Date.now(); store.set('wx', WX.data); store.set('wxAt', WX.at); render();
  } catch (e) { /* no weather is fine; the schedule still works */ }
}
function previewForecast(i) {  // sample forecast so the preview shows real-looking weather
  const time = [...Array(10)].map((_, n) => addDays(today(), n)), seed = [61, 64, 3, 2, 80, 51, 1, 3, 63, 0];
  return { daily: { time, weather_code: time.map((_, n) => seed[(n + i) % 10]), temperature_2m_max: time.map((_, n) => 47 + ((n * 3 + i * 2) % 9)), temperature_2m_min: time.map((_, n) => 36 + ((n * 5 + i) % 10)), precipitation_probability_max: time.map((_, n) => [80, 70, 15, 10, 90, 40, 5, 20, 65, 0][(n + i) % 10]) } };
}

/* ---------- editing the schedule (only for people with "Can edit" on the Crew tab) ---------- */
const TIMES = ['5:00', '5:30', '6:00', '6:30', '7:00', '7:30', '8:00', '8:30', '9:00', '10:00', '11:00', '12:00', '13:00'].map(t => (t.length < 5 ? '0' : '') + t);
const canEdit = () => !!S.data?.canEdit;
// A view-only link (Role "View only" on the Crew tab): sees the schedule, jobs and reports, never signs in or changes anything.
const viewOnly = () => !!S.data?.viewOnly;
const VIEW_MSG = 'This link is view only, so nothing can be changed here.';
// Everything that adds, edits, deletes, signs in or sends. A view-only link doesn't show these, and a tap on one is stopped.
const VIEW_BLOCK = ['addpick', 'jedit', 'fsave', 'sadd', 'radd', 'pinedit', 'fdel', 'svcadd', 'hadd', 'edadd', 'csave', 'addmenu', 'vedit', 'vadd', 'tsfixln', 'rsave', 'rpsend', 'pushask', 'ptsetsave', 'ptsend', 'ptome', 'ptask', 'ptadd', 'pinsave', 'pindel', 'nlnew', 'hsave', 'hdel', 'edsave', 'eddel', 'tsrev', 'widgets'].map(a => `[data-act="${a}"]`).concat('[data-sx="qwon"]', '[data-sx="qlost"]', '[data-sx="jalt"]')
  .concat(['addm', 'addp', 'altadd', 'altdel', 'altedit', 'altok', 'badd', 'bedit', 'bidit', 'cedit', 'chk', 'gcadd', 'gcdel', 'gcwon', 'lostall', 'lwhy', 'merge', 'mkjob', 'nobid', 'padd', 'pass', 'pedit', 'reopen', 'sendall', 'stdedit', 'fsave2'].map(a => `[data-sx="${a}"]`))
  .concat(['add', 'ct', 'ctsave', 'dclear', 'drop', 'dsave', 'fdel', 'fsave', 'line', 'radd', 'chadd', 'ch', 'chsave', 'chdel'].map(a => `[data-cx="${a}"]`))
  .concat(['[data-edrow]', '[data-sidx]', '[data-rrow]', '[data-rpnew]', '[data-tsfix]', '[data-tldel]', '[data-tlcopy]', '[data-tladd]', '[data-ptok]', '[data-ptno]', '[data-ptdel]', '[data-wrate]', '[data-csign]', '[data-nlmatch]', '[data-svc]', '[data-pickjob]', '.fab', '.tplus', '.pen', '.tpen', '.addl', '.edb']).join(',');
window.addEventListener('click', e => { if (!viewOnly()) return; const t = e.target.closest?.(VIEW_BLOCK); if (!t) return; e.preventDefault(); e.stopImmediatePropagation(); toast(VIEW_MSG); }, true);
window.addEventListener('dragstart', e => { if (viewOnly()) e.preventDefault(); }, true);
// Last line of defense: no change leaves this device from a view-only link (layout prefs still sync).
{ const f0 = window.fetch.bind(window);
  window.fetch = (u, o) => { if (viewOnly() && o?.method === 'POST' && String(u) === String(DATA_URL)) { let a = ''; try { a = JSON.parse(o.body).action; } catch {} if (a !== 'prefs') return Promise.resolve(new Response(JSON.stringify({ ok: false, error: VIEW_MSG }), { headers: { 'Content-Type': 'application/json' } })); } return f0(u, o); }; }
const PENCIL = I('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>', 16);
const PUSHPIN = I('<path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 16v5"/>', 18);
// Pinned note: one message from Riley or Paul at the top of everyone's Today page. Nothing shows when it's empty.
function pinCard() {
  const p = S.data?.pinned;
  if (!p?.text) return '';
  const when = p.at ? new Date(p.at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const tag = `<span class="pk">${PUSHPIN}Pinned${p.by ? ' · ' + esc(first(p.by)) : ''}${when ? ' · ' + when : ''}</span>`;
  const body = `${tag}<span class="pt">${esc(p.text)}</span>`;
  return canEdit() ? `<button class="pinc ed" data-act="pinedit" aria-label="Edit the pinned note">${body}<span class="pen" aria-hidden="true">${PENCIL}</span></button>` : `<div class="pinc">${body}</div>`;
}
function pinEditor(err, busy) {
  const cur = S.pinDraft ?? S.data?.pinned?.text ?? '';
  showSheet(`<div class="ov" data-act="pinclose"><div class="sheet ed" role="dialog" aria-modal="true" aria-labelledby="pinH">
    <div class="sh"><h2 id="pinH">Pinned note</h2><button class="done" data-act="pinclose">Cancel</button></div>
    <p class="empty" style="margin:0;font-size:14px">Shows at the top of everyone's Today page until you remove it.</p>
    <label class="fl">Note<textarea id="pinT" rows="4" maxlength="600" placeholder="Safety meeting Friday 6:30 AM at the shop">${esc(cur)}</textarea></label>
    ${err ? `<p class="ferr" role="alert">${esc(err)}</p>` : ''}
    <div class="btns ${S.data?.pinned?.text ? '' : 'one'}"><button class="btn go" data-act="pinsave"${busy ? ' disabled' : ''}>${busy ? 'Saving…' : 'Pin it'}</button>${S.data?.pinned?.text ? `<button class="btn del" data-act="pindel"${busy ? ' disabled' : ''}>Remove</button>` : ''}</div>
  </div></div>`);
  if (!busy) setTimeout(() => $('#pinT')?.focus(), 250);
}
async function pinSave(text) {
  text = String(text || '').trim();
  if (!text && !S.data?.pinned?.text) return pinEditor('Type a note first.');
  S.pinDraft = text; pinEditor('', true);
  const body = { u: S.key, action: 'pin', text };
  try {
    let res;
    res = quick(body, () => { S.data.pinned = text ? { text, by: S.me, at: new Date().toISOString() } : null; return { ok: true }; });
    if (!res.ok) throw new Error(res.error || 'Could not save.');
    S.pinDraft = null; closeSheet(); render(); buzz();
    toast(text ? 'Pinned for the crew.' : 'Pinned note removed.');
  } catch (e) { pinEditor(S.offline || !navigator.onLine ? 'No signal. Nothing was saved, try again when you have service.' : e.message); }
}
const PLUS = I('<path d="M12 5v14M5 12h14"/>', 22);
function editor(src) {  // src: a schedule entry to edit, or { date } to add
  const e = S.ed = { row: src.row || null, from: src.from || src.date, thru: src.thru || '', job: src.job || '', start: src.start || '07:00',
    crew: [...(src.crew || [])], notes: src.notes || '', off: !!src.row && !src.job, expect: src.row ? { date: src.from || src.date, job: src.job || '' } : null, del: false, busy: false, err: '' };
  e.multi = !!e.thru; drawEditor();
}
function drawEditor() {
  const e = S.ed, jobs = (S.data?.jobs || []).filter(j => !isOH(j) || j.id === e.job), crew = S.data?.crew || [];
  const opt = (v, l, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
  showSheet(`<div class="ov" data-act="edclose"><div class="sheet ed" role="dialog" aria-modal="true" aria-labelledby="edH">
    <div class="sh"><h2 id="edH">${e.row ? 'Edit schedule' : 'Add to schedule'}</h2><button class="done" data-act="edclose">Cancel</button></div>
    ${e.note ? `<p class="hint">${e.note}</p>` : ''}${e.row && e.thru && !e.note ? `<p class="hint">This row covers ${fmtDay(e.from, { weekday: 'short', month: 'short', day: 'numeric' })} to ${fmtDay(e.thru, { weekday: 'short', month: 'short', day: 'numeric' })}. Changes apply to every day in it.</p>` : ''}
    <div class="seg2"><button data-edmode="job" aria-pressed="${!e.off}">Job</button><button data-edmode="off" aria-pressed="${e.off}">Day off</button></div>
    <div class="f2"><label class="fl">${e.multi ? 'First day' : 'Date'}<input type="date" data-f="from" value="${e.from}"></label>
      ${e.off ? '' : e.multi ? `<label class="fl">Last day<input type="date" data-f="thru" value="${e.thru}"></label>` : '<span></span>'}</div>
    ${e.off ? '' : `<label class="ck"><input type="checkbox" data-f="multi"${e.multi ? ' checked' : ''}> More than one day <small>(weekdays only)</small></label>
    <label class="fl">Job<select data-f="job">${opt('', 'Pick a job', !e.job)}${jobs.map(j => opt(j.id, `${j.id} · ${j.name}`, j.id === e.job)).join('')}</select></label>
    <label class="fl">Start<select data-f="start">${TIMES.concat(TIMES.includes(e.start) ? [] : [e.start]).map(t => opt(t, time12(t), t === e.start)).join('')}</select></label>
    <div class="fl">Crew<div class="pick">${crew.map(c => `<button data-crew="${esc(c.name)}" aria-pressed="${e.crew.includes(c.name)}">${esc(first(c.name))}</button>`).join('')}</div></div>`}
    <label class="fl">${e.off ? 'Reason' : 'Notes'}<textarea data-f="notes" rows="2" placeholder="${e.off ? 'Thanksgiving, shop closed' : 'Optional'}">${esc(e.notes)}</textarea></label>
    ${e.err ? `<p class="ferr" role="alert">${esc(e.err)}</p>` : ''}
    <div class="btns ${e.row ? '' : 'one'}"><button class="btn go" data-act="edsave"${e.busy ? ' disabled' : ''}>${e.busy ? 'Saving…' : 'Save'}</button>${e.row ? `<button class="btn del" data-act="eddel"${e.busy ? ' disabled' : ''}>${e.del ? 'Tap again to delete' : 'Delete'}</button>` : ''}</div>
    ${e.row && e.job ? `<button class="lnk" data-job="${e.job}" data-act="edclose">Open the job page</button>` : ''}
  </div></div>`);
}
function edCheck() {
  const e = S.ed;
  if (!e.from) return 'Pick a date.';
  if (e.off) return e.notes.trim() ? '' : 'Add a reason for the day off.';
  if (e.multi && (!e.thru || e.thru < e.from)) return 'The last day has to be after the first day.';
  if (!e.job) return 'Pick a job.';
  if (!e.crew.length) return 'Tick at least one person.';
  return '';
}
async function edSave(del) {
  const e = S.ed; e.err = del ? '' : edCheck(); if (e.err) return drawEditor();
  e.busy = true; drawEditor();
  const item = e.off ? { date: e.from, thru: '', job: '', start: '', crew: [], notes: e.notes.trim() }
    : { date: e.from, thru: e.multi ? e.thru : '', job: e.job, start: e.start, crew: e.crew, notes: e.notes.trim() };
  const body = { u: S.key, action: del ? 'delete' : e.row ? 'update' : 'add', row: e.row, expect: e.expect, item };
  try {
    const res = quick(body, previewWrite);
    if (!res.ok) throw new Error(res.error || 'Could not save.');
    S.ed = null; closeSheet(); render(); buzz(); toast(del ? 'Removed from the schedule.' : 'Saved to the schedule.');
  } catch (err) { e.busy = false; e.err = S.offline || !navigator.onLine ? 'No signal. Nothing was saved, try again when you have service.' : err.message; drawEditor(); }
}
function previewWrite(b) {  // preview only: apply the change to the sample data the way the sheet script would
  const sched = S.data.schedule, rows = new Set(sched.map(s => s.row)), it = b.item;
  const strip = r => { for (let i = sched.length - 1; i >= 0; i--) if (sched[i].row === r) sched.splice(i, 1); };
  if (b.action !== 'add') strip(b.row);
  if (b.action === 'delete') return { ok: true };
  const row = b.row || Math.max(1, ...rows) + 1, off = new Set(sched.filter(s => !s.job).map(s => s.date));
  let days = [it.date];
  if (it.job && it.thru > it.date) { days = []; for (let d = it.date; d <= it.thru; d = addDays(d, 1)) { const w = fromKey(d).getDay(); if (w && w < 6 && !off.has(d)) days.push(d); } }
  days.forEach(d => sched.push({ date: d, job: it.job, crew: it.crew, start: it.start, notes: it.notes, row, from: it.date, thru: it.thru }));
  return { ok: true };
}

/* ---------- editing jobs and scope (same "Can edit" people) ---------- */
const STATUSES = ['Not Started', 'In Progress', 'Complete'];
const JOB_FIELDS = [['name', 'Job name'], ['gc', 'GC'], ['address', 'Address', 'area'], ['type', 'Type', 'list', ['Commercial', 'Interior', 'Exterior', 'Interior + Exterior', 'Industrial', 'Overhead']],
  ['status', 'Status', 'select', STATUSES], ['start', 'Start date', 'date'], ['rate', 'Prevailing wage ($/hr)', 'num'], ['subs', 'Sub-jobs (optional)', 'subs'], ['crewNotes', 'Notes for the crew', 'area'],
  ['@', 'Site & contacts'], ['contact', 'Site contact', 'area'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'area'], ['access', 'Site access', 'area']];
const SCOPE_FIELDS = [['area', 'Area', 'list'], ['scope', 'Scope'], ['product', 'Product'], ['color', 'Color'], ['sheen', 'Sheen', 'list', ['Flat', 'Matte', 'Eggshell', 'Satin', 'Semi-Gloss', 'Gloss']],
  ['coats', 'Coats', 'num'], ['sqft', 'Coverage'], ['gallons', 'Qty']];
// The next job number after the highest one used so far, finished jobs included.
const nextJobId = () => { const n = [...(S.data?.jobs || []), ...(S.data?.doneJobs || [])].map(j => +(String(j.id).match(/^P-?(\d+)$/i) || [0, 0])[1]); return 'P-' + pad(Math.max(0, ...n) + 1); };
function jobForm(j) {  // j: a job to edit, or null for a new one
  const s = j?.site || {};
  S.form = { kind: 'job', row: j?.row || null, expect: j ? { id: j.id } : null, del: false, busy: false, err: '',
    v: j ? { id: j.id, name: j.name, gc: j.gc, address: j.address, type: j.type, status: j.status, start: j.start || '', rate: j.pw?.rate ?? '', subs: (j.subs || []).join(', '), crewNotes: j.crewNotes || '',
      contact: s.contact || '', phone: s.phone || '', email: s.email || '', access: s.access || '' }
      : { id: nextJobId(), name: '', gc: '', address: '', type: '', status: 'Not Started', start: '', rate: '', subs: '', crewNotes: '', contact: '', phone: '', email: '', access: '' } };
  drawForm();
}
function scopeForm(j, i) {  // i: index into j.scope, or -1 for a new line
  const s = j.scope[i] || {}, last = j.scope[j.scope.length - 1];
  S.form = { kind: 'scope', job: j.id, row: s.row || null, expect: s.row ? { job: j.id, scope: s.scope || '', product: s.product || '' } : null, del: false, busy: false, err: '',
    v: i >= 0 ? { area: s.area, scope: s.scope, product: s.product, color: s.color, sheen: s.sheen, coats: s.coats, sqft: s.sqft, gallons: s.gallons }
      : { area: last?.area || '', scope: '', product: '', color: '', sheen: '', coats: '', sqft: '', gallons: '' } };
  drawForm();
}
function drawForm() {
  if (S.form.kind === 'rcpt') return drawRcpt();
  if (S.form.kind === 'veh') return drawVeh();
  if (S.form.kind === 'svc') return drawSvc();
  const f = S.form, v = f.v, job = f.kind === 'scope' && jobById(f.job), isJob = f.kind === 'job';
  const areas = job ? [...new Set(job.scope.map(s => s.area).filter(Boolean))] : [];
  const field = ([k, label, type, opts]) => {
    if (k === '@') return `<div class="sec" style="margin:6px 0 -4px">${label}</div>`;
    const val = esc(v[k] ?? ''), list = type === 'list' ? (k === 'area' ? areas : opts) : null;
    const input = type === 'select' ? `<select data-ff="${k}">${opts.map(o => `<option${o === v[k] ? ' selected' : ''}>${o}</option>`).join('')}</select>`
      : type === 'area' ? `<textarea data-ff="${k}" rows="2">${val}</textarea>`
      : `<input data-ff="${k}" value="${val}" ${type === 'date' ? 'type="date"' : type === 'num' ? 'inputmode="decimal"' : type === 'tel' ? 'type="tel"' : 'type="text"'}${list ? ` list="dl-${k}"` : ''} autocomplete="off">${list ? `<datalist id="dl-${k}">${list.map(o => `<option value="${esc(o)}">`).join('')}</datalist>` : ''}`;
    if (type === 'subs') return `<label class="fl">${label}<input data-ff="${k}" value="${val}" type="text" placeholder="Like: Regular, T&M" autocomplete="off"><small class="fh">Separate with commas. The crew picks one when they sign in to this job.</small></label>`;
    return `<label class="fl">${label}${k === 'id' ? input.replace('autocomplete="off"', `autocomplete="off" autocapitalize="characters" placeholder="e.g. ${nextJobId()}"`) : input}</label>`;
  };
  const pairs = isJob ? (f.row ? JOB_FIELDS : [['id', 'Job number']].concat(JOB_FIELDS)) : SCOPE_FIELDS;
  const body = isJob ? pairs.map(field).join('') : `${field(pairs[0])}${field(pairs[1])}${field(pairs[2])}<div class="f2">${field(pairs[3])}${field(pairs[4])}</div><div class="f3">${field(pairs[5])}${field(pairs[6])}${field(pairs[7])}</div>`;
  const title = isJob ? (f.row ? 'Edit job' : 'New job') : f.row ? 'Edit scope line' : 'Add scope line';
  showSheet(`<div class="ov" data-act="fclose"><div class="sheet ed" role="dialog" aria-modal="true" aria-labelledby="fH">
    <div class="sh"><h2 id="fH">${title}</h2><button class="done" data-act="fclose">Cancel</button></div>
    ${isJob && !f.row ? `<p class="sub">Job number is filled in with the next one after ${esc((n => 'P-' + pad(n - 1))(+nextJobId().slice(2)))}. Change it if you need to.</p>` : `<p class="sub">${isJob ? `<b>${esc(v.id)}</b>` : esc(job ? job.id + ' · ' + job.name : '')}</p>`}
    ${body}
    ${isJob && v.status === 'Complete' ? '<p class="hint">Complete jobs drop off the crew\'s Jobs list once they\'re off the schedule.</p>' : ''}
    ${f.err ? `<p class="ferr" role="alert">${esc(f.err)}</p>` : ''}
    <div class="btns ${f.row && !isJob ? '' : 'one'}"><button class="btn go" data-act="fsave"${f.busy ? ' disabled' : ''}>${f.busy ? 'Saving…' : 'Save'}</button>${f.row && !isJob ? `<button class="btn del" data-act="fdel"${f.busy ? ' disabled' : ''}>${f.del ? 'Tap again to delete' : 'Delete'}</button>` : ''}</div>
  </div></div>`);
}
function formCheck() {
  const f = S.form, v = f.v;
  if (f.kind === 'rcpt') return rcptCheck(v) || rcptVehCheck(v, !f.row, f.row);
  if (f.kind === 'veh') return vehCheck(v);
  if (f.kind === 'svc') return svcCheck(v);
  if (f.kind === 'job') {
    if (!f.row) {
      const id = String(v.id).trim().toUpperCase(); v.id = id;
      if (!/^[A-Z]+-\d+$/.test(id)) return 'Type the job number like it is in the tracker, for example P-21.';
      if ((S.data?.jobs || []).some(j => j.id === id)) return id + ' is already on the Jobs tab.';
    }
    if (!String(v.name).trim()) return 'Give the job a name.';
    if (v.rate !== '' && !(+v.rate >= 0)) return 'Prevailing wage should be a number, like 55.64. Leave it blank if it isn\'t prevailing wage.';
  } else if (!String(v.scope).trim() && !String(v.product).trim()) return 'Fill in the scope or the product.';
  return '';
}
async function formSave(del) {
  const f = S.form; f.err = del ? '' : formCheck(); if (f.err) return drawForm();
  f.busy = true; drawForm();
  const item = Object.fromEntries(Object.entries(f.v).map(([k, x]) => [k, typeof x === 'string' ? x.trim() : x]));
  const body = { u: S.key, action: f.kind, op: del ? 'delete' : f.row ? 'update' : 'add', row: f.row, expect: f.expect, job: f.job, item };
  const was = del && f.kind === 'rcpt' ? (S.data.receipts || []).find(r => r.row === f.row) : null;  // who entered it, for Undo
  try {
    const res = quick(body, formPv(f.kind));
    if (!res.ok) throw new Error(res.error || 'Could not save.');
    S.form = null; closeSheet();
    if (f.kind === 'job' && !f.row) S.job = item.id;
    if (f.kind === 'rcpt' && item.vehicle) store.set('veh', item.vehicle);
    render();
    if (f.kind === 'veh' || f.kind === 'svc') { const back = f.kind === 'veh' ? (del ? null : item.name) : S.vw || item.vehicle; if (back && vehBy(back)) vehDetail(back); else vehSheet(); }
    if (f.kind === 'job' && !f.row && S.nlAfter) { const nm = S.nlAfter; S.nlAfter = null; nlMatch(nm, item.id); return; }
    const back = { rcpt: 1, svc: 1, scope: 1, veh: 1 }[f.kind] && del;  // Undo re-adds what was deleted
    buzz(); toast(del ? (f.kind === 'rcpt' ? 'Receipt deleted.' : 'Deleted.') : f.kind === 'rcpt' ? 'Receipt saved.' : f.kind === 'svc' ? 'Service logged.' : 'Saved to the sheet.',
      back ? { label: 'Undo', fn: () => formRestore(f.kind, f.job, was?.by ? { ...item, by: was.by } : item) } : null);
  } catch (err) { f.busy = false; f.err = !navigator.onLine ? 'No signal. Nothing was saved, try again when you have service.' : err.message; drawForm(); }
}
async function formRestore(kind, job, item) {
  const body = { u: S.key, action: kind, op: 'add', job, item, restore: 1 };
  try {
    const res = quick(body, formPv(kind));
    if (!res.ok) throw new Error(res.error || 'Could not put it back.');
    render();
    if (S.vw && (kind === 'svc' || kind === 'veh') && $('#sheet .ov')) vehBy(S.vw) ? vehDetail(S.vw) : vehSheet();
    toast(kind === 'rcpt' ? 'Receipt put back.' : 'Put back.');
  } catch (err) { toast(err.message || 'Could not put it back. Check your signal.'); }
}
const formPv = k => k === 'rcpt' ? previewRcpt : k === 'veh' || k === 'svc' ? previewVeh : previewForm;
function previewForm(b) {  // preview only: apply the change to the sample data the way the sheet script would
  const jobs = S.data.jobs, it = b.item;
  if (b.action === 'job') {
    let j = jobs.find(x => x.id === (b.expect?.id || it.id));
    if (!j) { j = { id: it.id, scope: [], row: jobs.length + 2 }; jobs.push(j); }
    Object.assign(j, { name: it.name, gc: it.gc, address: it.address, type: it.type, status: it.status, start: it.start, crewNotes: it.crewNotes, subs: String(it.subs || '').split(/\s*,\s*/).filter(Boolean), color: j.color || (() => { const used = jobs.filter(x => x !== j && !/^complete/i.test(x.status || '')).map(x => x.color); return PALETTE.find(c => !used.includes(c)) || PALETTE[jobs.length % PALETTE.length]; })(), pw: +it.rate > 0 ? { rate: +it.rate } : null,
      site: Object.fromEntries(['contact', 'phone', 'email', 'access'].filter(k => it[k]).map(k => [k, it[k]])) });
    return { ok: true };
  }
  const j = jobs.find(x => x.id === b.job), i = j.scope.findIndex(s => s.row === b.row);
  if (b.op === 'delete') j.scope.splice(i, 1);
  else if (i >= 0) Object.assign(j.scope[i], it);
  else { const after = j.scope.map(s => s.area).lastIndexOf(it.area); j.scope.splice(after < 0 ? j.scope.length : after + 1, 0, { ...it, row: 900 + Math.round(Math.random() * 99) }); }
  return { ok: true };
}

/* ---------- receipts (typed in; no photos yet) ----------
   Everyone can add receipts. Crew members only ever get their own receipts in the feed;
   job totals and everyone's receipts only reach people with Can edit. */
const CATS = ['Fuel', 'Materials', 'Food', 'Lodging', 'Equipment', 'Other'], CARDS = ['Gas card', 'General card'];
const money = n => '$' + (+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const CAT_COLOR = { Labor: '#5b6b8c', Fuel: '#ec5b37', Materials: '#2f7be0', Food: '#eba312', Lodging: '#8b5cf6', Equipment: '#0ea5a5', Other: '#8a938c' };
const RCPT = I('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>', 18);
const recsFor = id => (canEdit() ? S.data?.receipts : S.data?.myReceipts || []).filter(r => r.job === id).sort((a, b) => b.date.localeCompare(a.date) || b.row - a.row);
const rcptTotal = id => (S.data?.receipts || []).filter(r => r.job === id).reduce((t, r) => t + (+r.amount || 0), 0);
// Labor on a job: every hour line for it (overtime split across each person's whole week), at the rate saved on the line.
let jlCache = null;
// Drive time on a day someone also worked a prevailing wage job counts on that job (split by hours if they had two).
// Returns Map(drive line -> [[job, share], ...]). Drive time with no PW job that day stays company overhead.
function driveTo(all, split) {
  const day = {}, m = new Map();
  for (const e of all) { if (NONJOB[e.job] || !(e.type === 'PW' || jobById(e.job)?.pw)) continue; const s = split.get(e); if (!s) continue;
    const D = day[e.who + '|' + e.date] ||= {}; D[e.job] = (D[e.job] || 0) + s.reg + s.ot; }
  for (const e of all) { if (e.job !== 'DRIVE') continue; const D = day[e.who + '|' + e.date]; if (!D) continue;
    const t = Object.values(D).reduce((a, b) => a + b, 0); if (t > 0) m.set(e, Object.entries(D).map(([j, h]) => [j, h / t])); }
  return m;
}
function jobLabor(id) {
  const all = S.data?.hours || [];
  if (!jlCache || jlCache.src !== all || jlCache.n !== all.length || jlCache.jobs !== S.data?.jobs || jlCache.burden !== rules().burden || jlCache.ot !== rules().ot) {
    const split = otSplit(all), dt = driveTo(all, split), by = {};
    const put = (job, who, h, c, drv) => { const J = by[job] ||= { h: 0, c: 0, ppl: {}, d: { h: 0, c: 0 } }; J.h += h; J.c += c; const P = J.ppl[who] ||= { h: 0, c: 0, dh: 0 }; P.h += h; P.c += c;
      if (drv) { J.d.h += h; J.d.c += c; P.dh += h; } };
    for (const e of all) { const s = split.get(e); if (!s) continue; const c = costOf(e, s), h = s.reg + s.ot, to = dt.get(e);
      if (to) to.forEach(([j, f]) => put(j, e.who, h * f, c * f, true)); else put(e.job, e.who, h, c, false); }
    jlCache = { src: all, n: all.length, jobs: S.data?.jobs, burden: rules().burden, ot: rules().ot, by };
  }
  return jlCache.by[id] || { h: 0, c: 0, ppl: {}, d: { h: 0, c: 0 } };
}
const jobTotal = id => rcptTotal(id) + jobLabor(id).c;
function rcptForm(src) {  // src: a receipt to edit, or { job } to add
  const r = src.row ? src : null, job = src.job || mineOn(today())[0]?.job || '';
  S.form = { kind: 'rcpt', row: r?.row || null, expect: r ? { job: r.job, amount: r.amount, date: r.date } : null, del: false, busy: false, err: '',
    v: r ? { job: r.job, sub: r.sub || '', date: r.date, amount: String(r.amount), card: r.card, cat: r.cat, vendor: r.vendor || '', notes: r.notes || '', vehicle: r.vehicle || '', miles: r.miles ? String(r.miles) : '', gallons: r.gallons ? String(r.gallons) : '' }
      : { job, sub: subsOf(job).length === 1 ? subsOf(job)[0] : '', date: today(), amount: '', card: 'Gas card', cat: 'Fuel', vendor: '', notes: '', vehicle: vehList().some(x => x.name === store.get('veh')) ? store.get('veh') : vehList().length === 1 ? vehList()[0].name : '', miles: '', gallons: '' } };
  drawForm();
}
function drawRcpt() {
  const f = S.form, v = f.v, jobs = (S.data?.jobs || []);
  const opt = (val, l, sel) => `<option value="${esc(val)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
  showSheet(`<div class="ov" data-act="fclose"><div class="sheet ed" role="dialog" aria-modal="true" aria-labelledby="fH">
    <div class="sh"><h2 id="fH">${f.row ? 'Edit receipt' : 'Add a receipt'}</h2><button class="done" data-act="fclose">Cancel</button></div>
    <label class="fl">Job<select data-ff="job">${opt('', 'Pick a job', !v.job)}${jobs.map(j => opt(j.id, `${j.id} · ${j.name}`, j.id === v.job)).join('')}</select></label>
    ${subsOf(v.job).length || v.sub ? `<label class="fl">Part of the job<select data-ff="sub">${opt('', 'Whole job', !v.sub)}${[...new Set([...subsOf(v.job), v.sub].filter(Boolean))].map(x => opt(x, x, x === v.sub)).join('')}</select></label>` : ''}
    <div class="f2"><label class="fl">Amount<span class="amt"><i>$</i><input data-ff="amount" inputmode="decimal" placeholder="0.00" value="${esc(v.amount)}" autocomplete="off"></span></label>
      <label class="fl">Date<input type="date" data-ff="date" value="${v.date}" max="${today()}"></label></div>
    <div class="f2"><label class="fl">Card<select data-ff="card">${CARDS.map(c => opt(c, c, c === v.card)).join('')}</select></label>
      <label class="fl">Category<select data-ff="cat">${CATS.map(c => opt(c, c, c === v.cat)).join('')}</select></label></div>
    ${rcptVehFields(v, !f.row)}
    <label class="fl">Where<input data-ff="vendor" value="${esc(v.vendor)}" placeholder="Chevron, Sherwin-Williams…" autocomplete="off"></label>
    <label class="fl">Note<textarea data-ff="notes" rows="2" placeholder="Optional">${esc(v.notes)}</textarea></label>
    ${f.err ? `<p class="ferr" role="alert">${esc(f.err)}</p>` : ''}
    <div class="btns ${f.row ? '' : 'one'}"><button class="btn go" data-act="fsave"${f.busy ? ' disabled' : ''}>${f.busy ? 'Saving…' : 'Save receipt'}</button>${f.row ? `<button class="btn del" data-act="fdel"${f.busy ? ' disabled' : ''}>${f.del ? 'Tap again to delete' : 'Delete'}</button>` : ''}</div>
  </div></div>`);
}
function rcptCheck(v) {
  if (!v.job) return 'Pick the job this receipt is for.';
  const a = String(v.amount).replace(/[$,\s]/g, ''); if (!/^\d+(\.\d{1,2})?$/.test(a) || !(+a > 0)) return 'Type the amount, like 64.20.';
  v.amount = a;
  if (!v.date || v.date > today()) return 'Pick the date on the receipt.';
  return '';
}
function rcptRow(r, who) {
  const by = who && r.by ? first(r.by) : '';
  return `<button class="rc" data-rrow="${r.row}"><span class="rcd"><small>${fmtDay(r.date, { month: 'short' })}</small>${+String(r.date).slice(8, 10) || ''}</span>
    <span class="rcm"><b>${esc(r.vendor || r.cat)}</b><small>${esc([r.vendor ? r.cat : '', r.card, by].filter(Boolean).join(' · '))}</small></span><span class="rca">${money(r.amount)}</span></button>`;
}
function rcptSection(j) {
  const list = recsFor(j.id), add = `<button class="addl" data-act="radd">+ Add receipt</button>`;
  if (!canEdit()) return `<div class="sech"><div class="sec">Your receipts</div>${add}</div><div class="card rcl">${list.length ? list.map(r => rcptRow(r, false)).join('') : '<div class="empty">Got a gas or supply receipt for this job? Add it here.</div>'}</div>`;
  return jobCostView(j);
}
function previewRcpt(b) {  // preview only: same as the sheet script would do
  const key = canEdit() ? 'receipts' : 'myReceipts', list = S.data[key] = S.data[key] || [], i = list.findIndex(r => r.row === b.row);
  if (b.op === 'delete') { list.splice(i, 1); return { ok: true }; }
  const it = { ...b.item, amount: +b.item.amount, miles: +b.item.miles || 0, gallons: +b.item.gallons || 0, by: i >= 0 ? list[i].by : S.me };
  if (i >= 0) Object.assign(list[i], it); else list.push({ ...it, row: 500 + list.length });
  return { ok: true };
}

/* ---------- vehicles: odometer on every receipt, MPG from fill-ups, a service log and reminders ----------
   Everyone picks the vehicle and types its miles and gallons on each fuel receipt. Editors see the
   numbers per vehicle under Labor > Vehicles and log oil changes, tires, repairs and so on. */
const TRUCK = I('<path d="M2.5 7.5h11v8.5h-11zM13.5 10.5h4.2l3.3 3.2v2.3h-7.5"/><circle cx="6.5" cy="17.2" r="1.9"/><circle cx="17" cy="17.2" r="1.9"/>', 18);
const WRENCH = I('<path d="M14.7 6.3a4.2 4.2 0 0 0-5.2 5.4L3.8 17.4a1.9 1.9 0 0 0 2.8 2.8l5.7-5.7a4.2 4.2 0 0 0 5.4-5.2l-2.6 2.6-2.4-.4-.4-2.4z"/>', 18);
const SVC_TYPES = ['Oil change', 'Tires', 'Brakes', 'Repair', 'Inspection', 'Registration', 'Insurance', 'Other'];
const vehAll = () => S.data?.vehicles || [], vehList = () => vehAll().filter(v => v.active !== false), vehBy = n => vehAll().find(v => v.name === n);
const vSvc = n => (S.data?.service || []).filter(s => s.vehicle === n).sort((a, b) => a.date.localeCompare(b.date) || a.miles - b.miles);
const vFills = n => (S.data?.receipts || []).filter(r => r.vehicle === n && r.cat === 'Fuel' && +r.miles).sort((a, b) => a.date.localeCompare(b.date) || a.miles - b.miles);
const mi = n => Math.round(+n || 0).toLocaleString('en-US') + ' mi';
const dDiff = (a, b) => Math.round((fromKey(b) - fromKey(a)) / 864e5);
function vReads(n) {
  const v = vehBy(n), out = v?.start ? [{ date: '', miles: +v.start }] : [];
  for (const r of (canEdit() ? S.data?.receipts : S.data?.myReceipts) || []) if (r.vehicle === n && +r.miles) out.push({ date: r.date, miles: +r.miles, rrow: r.row });
  for (const s of vSvc(n)) if (+s.miles) out.push({ date: s.date, miles: +s.miles });
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.miles - b.miles);
}
const vLast = (n, upTo, skipRow) => { const v = vehBy(n); let m = upTo ? +v?.start || 0 : Math.max(+v?.last || 0, +v?.start || 0);
  for (const x of vReads(n)) if ((!upTo || x.date <= upTo) && (!skipRow || x.rrow !== skipRow)) m = Math.max(m, x.miles); return m; };
function vStats(n) {
  const v = vehBy(n) || {}, now = today(), miles = vLast(n), reads = vReads(n), fills = vFills(n), svc = vSvc(n);
  const at = d => { let m = null; for (const x of reads) if (x.date <= d) m = x.miles; return m; };
  const legs = []; for (let i = 1; i < fills.length; i++) { const d = fills[i].miles - fills[i - 1].miles, g = +fills[i].gallons; if (d > 0 && g > 0 && d / g < 60) legs.push({ d, g, date: fills[i].date }); }
  const recent = legs.slice(-6), mpg = recent.length ? recent.reduce((t, x) => t + x.d, 0) / recent.reduce((t, x) => t + x.g, 0) : null;
  const a30 = at(addDays(now, -30)), m30 = a30 != null ? miles - a30 : null, mo = now.slice(0, 7), y0 = addDays(now, -365);
  const fuelMo = fills.filter(r => r.date.startsWith(mo)).reduce((t, r) => t + (+r.amount || 0), 0);
  const fuelYr = (S.data?.receipts || []).filter(r => r.vehicle === n && r.cat === 'Fuel' && r.date >= y0).reduce((t, r) => t + (+r.amount || 0), 0);
  const svcYr = svc.filter(s => s.date >= y0).reduce((t, s) => t + (+s.cost || 0), 0);
  const ay = at(y0) ?? reads[0]?.miles, milesYr = ay != null ? miles - ay : 0, cpm = milesYr > 200 ? (fuelYr + svcYr) / milesYr : null;
  const oil = svc.filter(s => s.type === 'Oil change' && +s.miles).at(-1), every = +v.oilEvery || 5000, oilLeft = oil ? +oil.miles + every - miles : null;
  return { v, miles, mpg, legs, m30, fuelMo, fuelYr, svcYr, cpm, oil, every, oilLeft, svc, fills };
}
// What needs a look: oil change due or overdue, registration or insurance due within 30 days.
function vAlerts(n) {
  const st = vStats(n), v = st.v, out = [];
  if (st.oilLeft != null && st.oilLeft <= 500) out.push({ bad: st.oilLeft < 0, t: st.oilLeft < 0 ? `Oil change ${mi(-st.oilLeft)} overdue` : `Oil change due in ${mi(st.oilLeft)}` });
  for (const [k, l] of [['regDue', 'Registration'], ['insDue', 'Insurance']]) if (v[k]) { const d = dDiff(today(), v[k]);
    if (d <= 30) out.push({ bad: d < 0, t: d < 0 ? `${l} expired ${fmtDay(v[k], { month: 'short', day: 'numeric' })}` : d === 0 ? `${l} due today` : `${l} due in ${d} day${d === 1 ? '' : 's'}` }); }
  return out;
}
const vAlertsAll = () => vehList().flatMap(v => vAlerts(v.name).map(a => ({ ...a, name: v.name })));
const vSub = v => [v.details, v.plate].filter(Boolean).join(' · ');

// Labor page card (phone) or panel (computer)
function vehLabor(deskMode) {
  if (!canEdit()) return '';
  const al = vAlertsAll(), list = vehList();
  const rows = al.map(a => `<button class="lr warn" data-veh="${esc(a.name)}"><span class="ln">${WARN}<span>${esc(a.name)}<small>${esc(a.t)}</small></span></span></button>`).join('');
  if (deskMode) return `<section class="dpan${al.length ? ' warn' : ''}"><h2>Vehicles${al.length ? ` <span>${al.length}</span>` : ''}</h2>${al.length ? al.map(a => `<button class="drow" data-veh="${esc(a.name)}">${WARN}<b>${esc(a.name)}</b><span>${esc(a.t)}</span></button>`).join('') : `<p class="dempty">${list.length ? 'Nothing due.' : 'No vehicles yet.'}</p>`}<button class="drow" data-act="vehopen">${TRUCK}<b>All vehicles</b><span>Mileage, MPG, service</span></button></section>`;
  return `<div class="sec">Vehicles${al.length ? ` · ${al.length} need${al.length === 1 ? 's' : ''} a look` : ''}</div><div class="card">${rows}<button class="lr" data-act="vehopen"><span class="ln">${TRUCK}<span>${list.length ? 'All vehicles' : 'Set up your vehicles'}<small>${list.length ? list.map(v => esc(v.name)).join(', ') : 'Mileage, MPG, oil changes, registration'}</small></span></span>${R}</button></div>`;
}

// The Vehicles sheet: one card per vehicle with its numbers
function vehSheet() {
  S.vw = null;
  const list = vehList(), off = vehAll().filter(v => v.active === false);
  const card = v => { const s = vStats(v.name), al = vAlerts(v.name);
    return `<button class="vcard" data-veh="${esc(v.name)}"><span class="vtop"><i class="vic">${TRUCK}</i><span class="vnm"><b>${esc(v.name)}</b><small>${esc(vSub(v)) || 'Tap to see details'}</small></span><span class="vmi">${s.miles ? Math.round(s.miles).toLocaleString('en-US') : '–'}<small>miles</small></span></span>
      <span class="vst"><span><b>${s.mpg ? s.mpg.toFixed(1) : '–'}</b><small>MPG</small></span><span><b>${s.m30 != null ? Math.round(s.m30).toLocaleString('en-US') : '–'}</b><small>Miles, 30 days</small></span><span><b>${money0(s.fuelMo)}</b><small>Fuel this month</small></span></span>
      ${al.length ? `<span class="val">${al.map(a => `<em class="${a.bad ? 'bad' : ''}">${WARN}${esc(a.t)}</em>`).join('')}</span>` : s.oilLeft != null ? `<span class="vok">Next oil change in ${mi(s.oilLeft)}</span>` : ''}</button>`; };
  showSheet(`<div class="ov" data-act="vclose"><div class="sheet pg ed vhs" role="dialog" aria-modal="true" aria-labelledby="vhH">
    <div class="sh"><h2 id="vhH">Vehicles</h2><button class="done" data-act="vclose">Done</button></div>
    <p class="sub">Miles come from receipts. Everyone types the odometer and gallons on fuel receipts, so MPG fills in by itself.</p>
    ${canEdit() ? `<div class="card gasv">${gasPanel()}</div>` : ''}
    ${list.length ? `<div class="vlist">${list.map(card).join('')}</div>` : '<div class="card"><div class="empty">No vehicles yet. Add your trucks and vans, then the crew picks one on every receipt.</div></div>'}
    <div class="btns ${list.length ? '' : 'one'}"><button class="btn go" data-act="vadd">${PLUS}Add a vehicle</button>${list.length ? `<button class="btn" data-act="svcadd">${WRENCH}Log service</button>` : ''}</div>
    ${off.length ? `<div class="sec">Not in use</div><div class="card">${off.map(v => `<button class="lr" data-veh="${esc(v.name)}"><span class="ln">${TRUCK}<span>${esc(v.name)}<small>${mi(vLast(v.name))}</small></span></span>${R}</button>`).join('')}</div>` : ''}
  </div></div>`);
}
// One vehicle: numbers, what's coming up, history
function vehDetail(n) {
  const st = vStats(n), v = st.v; if (!v.name) return vehSheet();
  S.vw = n;
  const tile = (b, s) => `<div class="vt"><b>${b}</b><small>${s}</small></div>`;
  const due = (k, l) => { if (!v[k]) return `<div class="vdue"><span>${l}</span><em class="mute">Add the date</em></div>`; const d = dDiff(today(), v[k]);
    return `<div class="vdue"><span>${l}</span><em class="${d < 0 ? 'bad' : d <= 30 ? 'warn' : ''}">${fmtDay(v[k], { month: 'short', day: 'numeric', year: 'numeric' })}${d < 0 ? ' · expired' : d <= 30 ? ` · ${d} day${d === 1 ? '' : 's'}` : ''}</em></div>`; };
  const oilTxt = st.oil ? (st.oilLeft < 0 ? `<em class="bad">${mi(-st.oilLeft)} overdue</em>` : `<em class="${st.oilLeft <= 500 ? 'warn' : ''}">in ${mi(st.oilLeft)}</em>`) : '<em class="mute">Log the last one</em>';
  const hist = [...st.fills.map(r => ({ date: r.date, miles: +r.miles, k: 'fuel', r })), ...st.svc.map(s => ({ date: s.date, miles: +s.miles, k: 'svc', s }))]
    .sort((a, b) => b.date.localeCompare(a.date) || b.miles - a.miles);
  const legBy = Object.fromEntries(st.legs.map(l => [l.date + '|' + l.d, l]));
  const shown = S.vAll ? hist : hist.slice(0, 12);
  const line = h => { if (h.k === 'svc') { const s = h.s; return `<button class="rc vh" data-svc="${s.row}"><span class="rcd"><small>${fmtDay(s.date, { month: 'short' })}</small>${+s.date.slice(8, 10)}</span><span class="rcm"><b>${WRENCH}${esc(s.type)}</b><small>${esc([mi(s.miles), s.shop].filter(Boolean).join(' · '))}</small></span><span class="rca">${s.cost ? money(s.cost) : ''}</span></button>`; }
    const r = h.r, i = st.fills.indexOf(r), prev = st.fills[i - 1], d = prev ? r.miles - prev.miles : 0, mpg = d > 0 && +r.gallons ? d / r.gallons : 0;
    return `<button class="rc vh" data-rrow="${r.row}"><span class="rcd"><small>${fmtDay(r.date, { month: 'short' })}</small>${+r.date.slice(8, 10)}</span><span class="rcm"><b>${esc(r.vendor || 'Fuel')}</b><small>${esc([mi(r.miles), r.gallons ? (+r.gallons).toFixed(1) + ' gal' : '', mpg && mpg < 60 ? mpg.toFixed(1) + ' MPG' : ''].filter(Boolean).join(' · '))}</small></span><span class="rca">${money(r.amount)}</span></button>`; };
  showSheet(`<div class="ov" data-act="vclose"><div class="sheet pg ed vhs" role="dialog" aria-modal="true" aria-labelledby="vdH">
    <div class="sh"><h2 id="vdH"><button class="shb" data-act="vback" aria-label="All vehicles">${L}</button>${esc(v.name)}</h2><button class="done" data-act="vclose">Done</button></div>
    ${vSub(v) ? `<p class="sub">${esc(vSub(v))}</p>` : ''}
    <div class="vhero"><div><b>${st.miles ? Math.round(st.miles).toLocaleString('en-US') : '–'}</b><span>miles on the odometer</span></div>${TRUCK}</div>
    <div class="vtiles">${tile(st.mpg ? st.mpg.toFixed(1) : '–', 'MPG')}${tile(st.m30 != null ? Math.round(st.m30).toLocaleString('en-US') : '–', 'Miles, 30 days')}${tile(money0(st.fuelMo), 'Fuel this month')}${tile(st.cpm ? '$' + st.cpm.toFixed(2) : '–', 'Per mile, 12 mo')}${tile(money0(st.fuelYr), 'Fuel, 12 mo')}${tile(money0(st.svcYr), 'Service, 12 mo')}</div>
    <div class="sec">Coming up</div>
    <div class="card vdues"><div class="vdue"><span>Oil change <small>every ${mi(st.every)}</small></span>${oilTxt}</div>${due('regDue', 'Registration')}${due('insDue', 'Insurance')}</div>
    <div class="btns"><button class="btn go" data-act="svcadd">${WRENCH}Log service</button><button class="btn" data-act="vedit">${PENCIL}Edit vehicle</button></div>
    <div class="sec">History</div>
    <div class="card rcl">${shown.length ? shown.map(line).join('') : '<div class="empty">Fill-ups and service show up here.</div>'}${hist.length > shown.length ? `<button class="lnk more" data-act="vall">Show all ${hist.length}</button>` : ''}</div>
  </div></div>`);
}
function vehForm(v) {
  S.form = { kind: 'veh', row: v?.row || null, expect: v ? { name: v.name } : null, del: false, busy: false, err: '',
    v: v ? { name: v.name, plate: v.plate || '', details: v.details || '', oilEvery: String(v.oilEvery || 5000), regDue: v.regDue || '', insDue: v.insDue || '', start: v.start ? String(v.start) : '', active: v.active !== false ? 'yes' : 'no', notes: v.notes || '' }
      : { name: '', plate: '', details: '', oilEvery: '5000', regDue: '', insDue: '', start: '', active: 'yes', notes: '' } };
  drawForm();
}
function drawVeh() {
  const f = S.form, v = f.v, inp = (k, l, ph = '', t = 'text', extra = '') => `<label class="fl">${l}<input data-ff="${k}" value="${esc(v[k])}" placeholder="${ph}"${t === 'num' ? ' inputmode="numeric"' : t === 'date' ? ' type="date"' : ''} autocomplete="off"${extra}></label>`;
  showSheet(`<div class="ov" data-act="fclose"><div class="sheet ed" role="dialog" aria-modal="true" aria-labelledby="fH">
    <div class="sh"><h2 id="fH">${f.row ? 'Edit vehicle' : 'Add a vehicle'}</h2><button class="done" data-act="fclose">Cancel</button></div>
    ${inp('name', 'Name', 'Truck 1, White van…')}
    <div class="f2">${inp('details', 'Year, make, model', '2019 Ford F-250')}${inp('plate', 'Plate', 'C12345A')}</div>
    <div class="f2">${inp('start', 'Odometer now', '84210', 'num')}${inp('oilEvery', 'Oil change every (mi)', '5000', 'num')}</div>
    <div class="f2">${inp('regDue', 'Registration due', '', 'date')}${inp('insDue', 'Insurance due', '', 'date')}</div>
    ${f.row ? `<label class="fl">In use<select data-ff="active"><option value="yes"${v.active === 'yes' ? ' selected' : ''}>Yes, the crew can pick it</option><option value="no"${v.active === 'no' ? ' selected' : ''}>No, sold or parked</option></select></label>` : ''}
    <label class="fl">Note<textarea data-ff="notes" rows="2" placeholder="Optional">${esc(v.notes)}</textarea></label>
    ${f.err ? `<p class="ferr" role="alert">${esc(f.err)}</p>` : ''}
    <div class="btns one"><button class="btn go" data-act="fsave"${f.busy ? ' disabled' : ''}>${f.busy ? 'Saving…' : 'Save vehicle'}</button></div>
  </div></div>`);
}
function vehCheck(v) {
  v.name = String(v.name).trim(); if (!v.name) return 'Give the vehicle a name, like Truck 1.';
  if (vehAll().some(x => x.name.toLowerCase() === v.name.toLowerCase() && x.row !== S.form.row)) return 'There is already a vehicle with that name.';
  for (const k of ['start', 'oilEvery']) { v[k] = String(v[k]).replace(/[,\s]/g, ''); if (v[k] && !(+v[k] > 0)) return k === 'start' ? 'Odometer should be a number, like 84210.' : 'Oil change miles should be a number, like 5000.'; }
  return '';
}
function svcForm(src) {
  const s = src.row ? src : null, veh = s?.vehicle || src.vehicle || S.vw || (vehList().length === 1 ? vehList()[0].name : '');
  S.form = { kind: 'svc', row: s?.row || null, expect: s ? { vehicle: s.vehicle, date: s.date } : null, del: false, busy: false, err: '',
    v: s ? { vehicle: s.vehicle, date: s.date, miles: String(s.miles || ''), type: s.type, cost: s.cost ? String(s.cost) : '', shop: s.shop || '', notes: s.notes || '' }
      : { vehicle: veh, date: today(), miles: '', type: 'Oil change', cost: '', shop: '', notes: '' } };
  drawForm();
}
function drawSvc() {
  const f = S.form, v = f.v, opt = (val, l, sel) => `<option value="${esc(val)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
  const last = v.vehicle ? vLast(v.vehicle) : 0;
  showSheet(`<div class="ov" data-act="fclose"><div class="sheet ed" role="dialog" aria-modal="true" aria-labelledby="fH">
    <div class="sh"><h2 id="fH">${f.row ? 'Edit service' : 'Log service'}</h2><button class="done" data-act="fclose">Cancel</button></div>
    <label class="fl">Vehicle<select data-ff="vehicle">${opt('', 'Pick a vehicle', !v.vehicle)}${vehAll().filter(x => x.active !== false || x.name === v.vehicle).map(x => opt(x.name, x.name, x.name === v.vehicle)).join('')}</select></label>
    <div class="f2"><label class="fl">What<select data-ff="type">${SVC_TYPES.map(t => opt(t, t, t === v.type)).join('')}</select></label><label class="fl">Date<input type="date" data-ff="date" value="${v.date}" max="${today()}"></label></div>
    <div class="f2"><label class="fl">Odometer<input data-ff="miles" inputmode="numeric" value="${esc(v.miles)}" placeholder="${last ? Math.round(last) : '84210'}" autocomplete="off">${last ? `<small class="fh">Last reading ${mi(last)}</small>` : ''}</label>
      <label class="fl">Cost<span class="amt"><i>$</i><input data-ff="cost" inputmode="decimal" placeholder="0.00" value="${esc(v.cost)}" autocomplete="off"></span></label></div>
    <label class="fl">Shop<input data-ff="shop" value="${esc(v.shop)}" placeholder="Les Schwab, Jiffy Lube…" autocomplete="off"></label>
    <label class="fl">Note<textarea data-ff="notes" rows="2" placeholder="Optional">${esc(v.notes)}</textarea></label>
    ${f.err ? `<p class="ferr" role="alert">${esc(f.err)}</p>` : ''}
    <div class="btns ${f.row ? '' : 'one'}"><button class="btn go" data-act="fsave"${f.busy ? ' disabled' : ''}>${f.busy ? 'Saving…' : 'Save'}</button>${f.row ? `<button class="btn del" data-act="fdel"${f.busy ? ' disabled' : ''}>${f.del ? 'Tap again to delete' : 'Delete'}</button>` : ''}</div>
  </div></div>`);
}
function svcCheck(v) {
  if (!v.vehicle) return 'Pick the vehicle.';
  if (!v.date || v.date > today()) return 'Pick the date of the service.';
  v.miles = String(v.miles).replace(/[,\s]/g, ''); if (!(+v.miles > 0)) return 'Type the odometer miles, like 84210.';
  v.cost = String(v.cost).replace(/[$,\s]/g, ''); if (v.cost && !(+v.cost >= 0)) return 'Type the cost, like 89.99.';
  return '';
}
// Receipt form: vehicle, odometer and gallons on Fuel receipts only. Required on new fuel receipts once vehicles are set up.
function rcptVehFields(v, isNew) {
  if (v.cat !== 'Fuel') return '';  // vehicle and odometer only on fuel receipts
  const list = vehAll().filter(x => x.active !== false || x.name === v.vehicle); if (!list.length) return '';
  const opt = (val, l, sel) => `<option value="${esc(val)}"${sel ? ' selected' : ''}>${esc(l)}</option>`, last = v.vehicle ? vLast(v.vehicle) : 0;
  return `<div class="f2"><label class="fl">Vehicle<select data-ff="vehicle">${opt('', 'Pick one', !v.vehicle)}${list.map(x => opt(x.name, x.name, x.name === v.vehicle)).join('')}</select></label>
    <label class="fl">Odometer<input data-ff="miles" inputmode="numeric" value="${esc(v.miles)}" placeholder="Miles now" autocomplete="off"></label></div>
    ${last ? `<small class="fh vlast">Last reading for ${esc(v.vehicle)}: ${mi(last)}</small>` : ''}
    ${v.cat === 'Fuel' ? `<label class="fl">Gallons<input data-ff="gallons" inputmode="decimal" value="${esc(v.gallons)}" placeholder="18.4" autocomplete="off"></label>` : ''}`;
}
function rcptVehCheck(v, isNew, row) {
  if (v.cat !== 'Fuel') { v.vehicle = ''; v.miles = ''; v.gallons = ''; return ''; }
  if (!vehList().length || (!isNew && !v.vehicle)) return '';
  if (!v.vehicle) return 'Pick the vehicle you drove.';
  v.miles = String(v.miles || '').replace(/[,\s]/g, ''); if (!/^\d+$/.test(v.miles) || !(+v.miles > 0)) return 'Type the odometer miles, like 84210. It\'s needed to save a receipt.';
  const ve = vehBy(v.vehicle), prev = canEdit() ? vLast(v.vehicle, v.date, row) : isNew && (!ve?.lastDate || v.date >= ve.lastDate) ? +ve?.last || 0 : 0;
  if (prev && +v.miles < prev) return `That's lower than the last reading for ${v.vehicle} (${mi(prev)}). Check the odometer.`;
  if (prev && +v.miles > prev + 5000) return `That's over 5,000 miles since the last reading for ${v.vehicle} (${mi(prev)}). Check the number.`;
  if (v.cat === 'Fuel') { v.gallons = String(v.gallons || '').replace(/[,\s]/g, ''); if (!(+v.gallons > 0 && +v.gallons <= 150)) return 'Type the gallons from the receipt, like 18.4.'; }
  return '';
}
function previewVeh(b) {  // preview only: what the sheet script does
  const it = b.item;
  if (b.action === 'veh') { const list = S.data.vehicles ||= [], x = b.row ? list.find(v => v.row === b.row) : null;
    const nv = { name: it.name, plate: it.plate, details: it.details, oilEvery: +it.oilEvery || 5000, regDue: it.regDue, insDue: it.insDue, start: +it.start || 0, active: it.active !== 'no', notes: it.notes };
    if (x) { const old = x.name; Object.assign(x, nv); if (old !== nv.name) for (const r of [...(S.data.receipts || []), ...(S.data.service || [])]) if (r.vehicle === old) r.vehicle = nv.name; }
    else list.push({ ...nv, row: 700 + list.length, last: nv.start }); return { ok: true }; }
  const list = S.data.service ||= [], i = list.findIndex(s => s.row === b.row);
  if (b.op === 'delete') { list.splice(i, 1); return { ok: true }; }
  const it2 = { vehicle: it.vehicle, date: it.date, miles: +it.miles, type: it.type, cost: +it.cost || 0, shop: it.shop, notes: it.notes };
  if (i >= 0) Object.assign(list[i], it2); else list.push({ ...it2, row: 800 + list.length, by: S.me });
  return { ok: true };
}
// Demo only: three trucks with fill-ups, service and a couple of things coming due.
function demoVehicles(d) {
  if (d.vehicles) return;
  const t = today(), V = [['Truck 1', '2019 Ford F-250', 'C48213K', 84210, 13.8, addDays(t, 140), addDays(t, 61)], ['Truck 2', '2017 Chevy Silverado 2500', 'D11907P', 121530, 12.6, addDays(t, 18), addDays(t, 200)], ['Van', '2021 Ford Transit 250', 'B77420Q', 39880, 16.4, addDays(t, 260), addDays(t, 9)]];
  d.vehicles = V.map(([name, details, plate, start, , regDue, insDue], i) => ({ row: 2 + i, name, details, plate, start: start - 3400, oilEvery: 5000, regDue, insDue, active: true, notes: '' }));
  d.service = []; let row = 900; const who = (d.crew || []).map(c => c.name), recs = d.receipts ||= [];
  V.forEach(([name, , , end, mpg], i) => { let m = end - 3400; const fills = 7 + i;
    for (let k = 0; k < fills; k++) { const date = addDays(t, -((fills - k) * 7) + i), gal = 15 + ((k * 7 + i * 3) % 9), step = Math.round(gal * (mpg + ((k % 3) - 1) * .6)); m += step;
      recs.push({ row: 600 + i * 20 + k, date, job: (d.jobs || [])[k % Math.max(1, (d.jobs || []).length)]?.id || '', amount: Math.round(gal * 4.39 * 100) / 100, cat: 'Fuel', card: 'Gas card', vendor: ['Chevron', 'Shell', 'Costco Gas', 'Arco'][(k + i) % 4], notes: '', by: who[(k + i) % who.length] || '', vehicle: name, miles: m, gallons: gal }); }
    d.vehicles[i].last = m; d.vehicles[i].lastDate = t;
    const when = at => { const f = recs.find(r => r.vehicle === name && r.miles >= at); return f ? addDays(f.date, -1) : addDays(t, -3); };
    const oilAt = i === 1 ? m - 4720 : m - 2100 - i * 400;
    d.service.push({ row: row++, date: when(oilAt), vehicle: name, miles: oilAt, type: 'Oil change', cost: 89.99, shop: 'Jiffy Lube', notes: '', by: d.demoUser });
    if (i === 0) d.service.push({ row: row++, date: when(m - 1300), vehicle: name, miles: m - 1300, type: 'Tires', cost: 1184.6, shop: 'Les Schwab', notes: '4 new, alignment', by: d.demoUser });
    if (i === 2) d.service.push({ row: row++, date: when(m - 2900), vehicle: name, miles: m - 2900, type: 'Brakes', cost: 412.3, shop: 'Les Schwab', notes: 'Front pads and rotors', by: d.demoUser });
  });
}

/* ---------- site map on the job page: a regular street map (OpenStreetMap tiles) with the job pinned ---------- */
function siteMap(j) {
  if (!j.geo) return '';
  const Z = 13, T = 256, lat = +j.geo[0], lng = +j.geo[1], n = 2 ** Z, r = lat * Math.PI / 180;
  const px = (lng + 180) / 360 * n * T, py = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n * T;
  const tiles = [];
  for (let tx = Math.floor((px - 260) / T); tx <= Math.floor((px + 260) / T); tx++)
    for (let ty = Math.floor((py - 90) / T); ty <= Math.floor((py + 90) / T); ty++)
      tiles.push(`<img src="https://tile.openstreetmap.org/${Z}/${tx}/${ty}.png" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'" style="left:${Math.round(tx * T - px)}px;top:${Math.round(ty * T - py)}px">`);
  return `<a class="mmap" href="${mapsUrl(j.address)}" target="_blank" rel="noopener" aria-label="Open ${esc(j.name)} in maps">
    <div class="mtiles">${tiles.join('')}</div><i class="mpin"></i>
    <span class="mlab">${PIN}${esc(city(j.address) || 'Open in maps')}</span><span class="mcred">© OpenStreetMap</span></a>`;
}
const buzz = () => { try { navigator.vibrate?.(9); } catch (e) {} };  // a light tick on Android; iPhones ignore it
/* Loading placeholders: soft shapes where the cards will be, the first time the schedule loads. */
function skeletonScreen() {
  $('#tabs').hidden = false;
  const line = (w, h = 14, mt = 10) => `<div class="sk" style="width:${w};height:${h}px;margin-top:${mt}px"></div>`;
  $('#app').innerHTML = `<header class="band tall">${TOPO('today')}<div class="w"><div class="top">${LOGO}</div>
    <div class="hi"><div class="sk skd" style="width:150px;height:30px"></div><div class="sk skd" style="width:190px;height:14px;margin-top:12px"></div></div></div></header>
  <main class="w lift"><div class="card hero">${line('34%', 11, 0)}${line('62%', 26, 14)}${line('40%')}${line('78%')}<div class="btns" style="margin-top:16px"><div class="sk" style="height:52px;border-radius:16px"></div><div class="sk" style="height:52px;border-radius:16px"></div></div></div>
    <div class="sk" style="width:46%;height:11px;margin:30px 4px 0"></div>
    <div class="card">${line('30%', 11, 0)}${line('55%', 20, 12)}${line('70%')}</div></main>`;
}

/* ---------- search everything: jobs, people, schedule, products and colors, receipts ----------
   Every word typed has to match somewhere in the result (any order, any case). Only searches what this phone
   already has: crew members' receipts are their own, and no costs are added for them. */
const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const words = q => fold(q).split(/[\s,]+/).filter(Boolean);
const hits = (ws, ...fields) => { const t = fold(fields.join(' ')); return ws.every(w => t.includes(w)); };
const mark = (text, ws) => { let out = esc(text); ws.filter(w => w.length > 1).sort((a, b) => b.length - a.length).forEach(w => {
  out = out.replace(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?![^<]*>)', 'gi'), '<mark>$1</mark>'); }); return out; };
const SR_ICONS = { job: I('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>', 18),
  person: I('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>', 18), day: I('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', 18),
  paint: I('<path d="M5 3h12a2 2 0 0 1 2 2v3H3V5a2 2 0 0 1 2-2z"/><path d="M19 6h2v5h-9v3"/><rect x="10" y="14" width="4" height="7" rx="1"/>', 18), rcpt: RCPT };
function searchOpen() {
  S.sq = '';
  showSheet(`<div class="ov" data-act="sclose"><div class="sheet srch" role="dialog" aria-modal="true" aria-label="Search">
    <div class="sbar"><label class="sfield">${SEARCH}<input id="sq" type="search" placeholder="Jobs, people, products, colors…" autocomplete="off" enterkeyhint="search" aria-label="Search everything"></label><button class="done" data-act="sclose">Cancel</button></div>
    <div id="sres" aria-live="polite"></div></div></div>`);
  drawResults(); setTimeout(() => $('#sq')?.focus(), 60);
}
function drawResults() {
  const box = $('#sres'); if (!box) return;
  const q = S.sq || '', ws = words(q), d = S.data || {};
  if (!ws.length) {
    const recent = store.get('recentSearch') || [], rv = recentHTML();
    box.innerHTML = rv + (recent.length ? `<div class="sec">${rv ? 'Recent searches' : 'Recent'}</div><div class="schips">${recent.map(r => `<button data-sq="${esc(r)}">${esc(r)}</button>`).join('')}</div>`
      : rv ? '' : `<p class="shint">Try a job name, a person, a product like ProMar, a color like SW 7006, or a city.</p>`);
    return;
  }
  const groups = [];
  // Jobs
  const jobs = (d.jobs || []).filter(j => hits(ws, j.id, j.name, j.gc, j.address, j.type, j.status, j.crewNotes, j.site?.contact, j.site?.access));
  groups.push(['Jobs', jobs.map(j => ({ icon: 'job', c: jobColor(j.id), t: mark(j.name, ws), s: mark([j.id, j.gc, city(j.address)].filter(Boolean).join(' · '), ws), act: `data-sjob="${j.id}"` }))]);
  // People, with their next assignment
  const people = (d.crew || []).filter(c => hits(ws, c.name, c.role));
  groups.push(['People', people.map(c => { const nx = (d.schedule || []).filter(r => r.job && r.date >= today() && r.crew.includes(c.name)).sort((a, b) => a.date.localeCompare(b.date))[0];
    return { icon: 'person', t: mark(c.name, ws), s: nx ? `Next: ${fmtDay(nx.date, { weekday: 'short', month: 'short', day: 'numeric' })} · ${esc(jobById(nx.job)?.name || nx.job)}` : esc(c.role || 'Nothing scheduled'), act: `data-sperson="${esc(c.name)}"` }; })]);
  // Schedule: two weeks back to two months ahead, one result per row (a range shows once)
  const lo = addDays(today(), -14), hi = addDays(today(), 60), seen = new Set();
  const sched = (d.schedule || []).filter(r => r.date >= lo && r.date <= hi && hits(ws, jobById(r.job)?.name, r.job, r.crew.join(' '), r.notes, fmtDay(r.date, { weekday: 'long', month: 'long', day: 'numeric' }), fmtDay(r.date, { month: 'short', day: 'numeric' }), r.date === today() ? 'today' : r.date === addDays(today(), 1) ? 'tomorrow' : ''))
    .sort((a, b) => (a.date < today()) - (b.date < today()) || (a.date < today() ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)))  // upcoming first, then most recent past
    .filter(r => { const k = (r.row || '') + '|' + (r.row ? '' : r.date); if (seen.has(k)) return false; seen.add(k); return true; });
  groups.push(['Schedule', sched.map(r => ({ icon: 'day', c: r.job ? jobColor(r.job) : '', t: r.job ? mark(jobById(r.job)?.name || r.job, ws) : mark(r.notes || 'Day off', ws),
    s: `${fmtDay(r.date, { weekday: 'short', month: 'short', day: 'numeric' })}${r.thru ? ' – ' + fmtDay(r.thru, { month: 'short', day: 'numeric' }) : ''}${r.job ? ' · ' + mark(r.crew.map(first).join(', '), ws) : ''}`, act: `data-sday="${r.date}"` }))]);
  // Products and colors on scope lines
  const lines = [];
  (d.jobs || []).forEach(j => (j.scope || []).forEach((s, i) => { if (hits(ws, s.product, s.color, s.sheen, s.scope, s.area, j.name)) lines.push({ j, s, i }); }));
  groups.push(['Products and colors', lines.map(({ j, s, i }) => ({ icon: 'paint', t: mark([s.product, s.color].filter(Boolean).join(' · ') || s.scope, ws),
    s: mark([s.scope, s.sheen, j.name].filter(Boolean).join(' · '), ws), act: `data-sjob="${j.id}" data-sline="${i}"` }))]);
  // Receipts: everything for editors, only your own for everyone else
  const recs = (canEdit() ? d.receipts : d.myReceipts) || [];
  groups.push(['Receipts', recs.filter(r => hits(ws, r.vendor, r.cat, r.card, r.notes, r.by, jobById(r.job)?.name, String(r.amount))).sort((a, b) => b.date.localeCompare(a.date))
    .map(r => ({ icon: 'rcpt', t: `${mark(r.vendor || r.cat, ws)} <b class="samt">${money(r.amount)}</b>`, s: mark([fmtDay(r.date, { month: 'short', day: 'numeric' }), jobById(r.job)?.name, r.card, canEdit() && r.by ? first(r.by) : ''].filter(Boolean).join(' · '), ws), act: `data-sjob="${r.job}" data-srcpt="1"` }))]);
  const any = groups.some(([, list]) => list.length);
  box.innerHTML = any ? groups.filter(([, list]) => list.length).map(([name, list]) => { const open = S.sAll === name, shown = open ? list : list.slice(0, 4);
    return `<div class="sec">${name}<span class="scount">${list.length}</span></div><div class="card sres">${shown.map(x => `<button class="sx" ${x.act}><span class="si"${x.c ? ` style="--jc:${x.c}"` : ''}>${SR_ICONS[x.icon]}</span><span class="st2"><b>${x.t}</b><small>${x.s}</small></span></button>`).join('')}
      ${list.length > shown.length ? `<button class="lnk more" data-sall="${name}">Show all ${list.length}</button>` : ''}</div>`; }).join('')
    : `<p class="shint">Nothing matches "${esc(q)}". Check the spelling or try fewer words.</p>`;
}
function searchGo(fn) {  // remember the search, close the sheet, then go
  const q = (S.sq || '').trim();
  if (q) { const r = (store.get('recentSearch') || []).filter(x => fold(x) !== fold(q)); r.unshift(q); store.set('recentSearch', r.slice(0, 6)); }
  if (!$('#sheet .srch') && dsBox()) { dsClose(true); leavePages(); } else closeSheet(); S.sAll = null; fn();
}

/* ---------- feel: page transitions, gestures, compact header, count-up ---------- */
const vtOK = () => !!document.startViewTransition && motionOK.matches;
const clearVT = () => document.querySelectorAll('[style*="view-transition-name"]').forEach(el => { el.style.viewTransitionName = ''; });
const nameJobPage = () => { $('#app header.band') && ($('#app header.band').style.viewTransitionName = 'jobcard'); $('#app .jp h1') && ($('#app .jp h1').style.viewTransitionName = 'jobname'); };
const nameSource = el => { if (!el) return; el.style.viewTransitionName = 'jobcard'; const n = el.querySelector('.jn, .n'); if (n) n.style.viewTransitionName = 'jobname'; };
const sourceFor = id => [...document.querySelectorAll(`#app [data-vt="${id}"], #app .jl[data-job="${id}"], #app .as[data-job="${id}"]`)]
  .find(el => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
// Card-to-page: the tapped card grows into the job page, and Back shrinks it back into place.
function deskOpen(id) {
  const fromTab = S.tab !== 'jobs', swap = !fromTab && S.job !== id; S.tab = 'jobs'; S.job = id; scrollTo(0, 0); render(fromTab ? 'tab' : undefined);
  if (swap) dIn('#app .jgrid .djp');
  $('.jrow.sel')?.scrollIntoView({ block: 'nearest' }); countUp();
}
function openJobFrom(id, src) {
  if (!vtOK() || !src || desk()) return openJob(id);
  clearVT(); nameSource(src);
  const t = document.startViewTransition(() => { S.listY = scrollY; S.job = id; navPush('job'); scrollTo(0, 0); clearVT(); render('vt'); nameJobPage(); });
  t.finished.finally(() => { clearVT(); countUp(); });
}
function closeJobAnimated() {
  if (!vtOK() || S.dragBack) { S.dragBack = false; return closeJob(); }
  const id = S.job; clearVT(); nameJobPage();
  const t = document.startViewTransition(() => { clearVT(); S.job = null; render(); scrollTo(0, S.listY || 0); parallax(); nameSource(sourceFor(id)); });
  t.finished.finally(clearVT);
}
// Count-up for the costs total when a job opens (editors only see it).
function countUp() {
  const el = $('#app .ctot b'); if (!el || !motionOK.matches || el.dataset.counted) return;
  const end = +el.textContent.replace(/[^0-9.]/g, ''); if (!end) return; el.dataset.counted = 1;
  const t0 = performance.now(), dur = 750, f = now => { const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = money(end * e); if (p < 1) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}
// Compact header: once the big header scrolls away, a slim bar with the page title slides in.
function cbarTitle() {
  if (S.job) return jobById(S.job)?.name || '';
  if (S.tab === 'week') return S.week === mondayOf(today()) ? 'This week' : `Week of ${fmtDay(S.week, { month: 'short', day: 'numeric' })}`;
  if (S.tab === 'cal') return fromKey(S.month).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  if (S.tab === 'jobs') return 'Jobs';
  if (S.tab === 'labor') return OFFICE + ' · ' + lRange().title;
  return 'Today · ' + fmtDay(today(), { weekday: 'short', month: 'short', day: 'numeric' });
}
function cbarUpdate() {
  const bar = $('#cbar'), band = $('#app .band'); if (!bar) return;
  const show = !!(band && S.me && S.data && scrollY > band.offsetHeight - bar.offsetHeight - 8);
  bar.classList.toggle('show', show); bar.classList.toggle('job', !!S.job && !(desk() && S.tab === 'jobs'));
}
addEventListener('scroll', () => requestAnimationFrame(cbarUpdate), { passive: true });
/* Gestures. Only finished touches count: a swipe the phone itself takes (system back) cancels the touch, so nothing happens twice. */
let sw = null;
document.addEventListener('touchstart', e => {
  if (e.touches.length !== 1 || $('#sheet').firstChild) return;
  const t = e.touches[0];
  sw = { x: t.clientX, y: t.clientY, t: Date.now(), edge: !!S.job && t.clientX < 28, dx: 0 };
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!sw || !sw.edge) return; const t = e.touches[0]; sw.dx = Math.max(0, t.clientX - sw.x);
  if (sw.dx > 8 && Math.abs(t.clientY - sw.y) < sw.dx) { const a = $('#app'); a.style.transition = 'none'; a.style.transform = `translate3d(${sw.dx}px,0,0)`; a.style.opacity = 1 - Math.min(.35, sw.dx / 900); }
}, { passive: true });
document.addEventListener('touchcancel', () => { if (sw?.edge) { const a = $('#app'); a.style.transition = 'transform .25s ease, opacity .25s ease'; a.style.transform = ''; a.style.opacity = ''; } sw = null; }, { passive: true });
document.addEventListener('touchend', e => {
  if (!sw) return; const t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y, quick = Date.now() - sw.t < 650, s0 = sw; sw = null;
  if (s0.edge) {  // swipe from the left edge on a job page goes back
    const a = $('#app'), go = s0.dx > 90 || (s0.dx > 40 && quick);
    a.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1), opacity .22s ease';
    if (go) { a.style.transform = 'translate3d(100%,0,0)'; a.style.opacity = '0'; setTimeout(() => { a.style.transition = 'none'; a.style.transform = ''; a.style.opacity = ''; S.dragBack = true; $('#app [data-act=back]')?.click(); }, 200); }
    else { a.style.transform = ''; a.style.opacity = ''; }
    return;
  }
  if (!quick || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2 || e.target.closest('.tabbar, .fab, input, select, textarea') || sideScroller(e.target)) return;
  // on Calendar only a swipe across the month grid changes the month; anywhere else moves between tabs (Riley, 2026-12-09)
  if (S.job || !['week', 'cal'].includes(S.tab) || (S.tab === 'cal' && !e.target.closest('.cal'))) return swipeTabs(dx < 0 ? 1 : -1);
  // left/right swipe on Week or Calendar changes the week or month
  if (e.target.closest('.band')) return;
  $(`#app [data-act=${S.tab === 'week' ? 'w' : 'm'}${dx < 0 ? 'next' : 'prev'}]`)?.click();
}, { passive: true });
// Swiping sideways moves to the next page tab (To do, Jobs, People… or Scope, Schedule…), then on to the next bottom tab (Riley, 2026-12-09).
function sideScroller(el) {
  for (; el && el !== document.body; el = el.parentElement) { if (el.scrollWidth > el.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true; }
  return false;
}
function swipeTabs(dir) {
  const pt = [...document.querySelectorAll('#app .ptabs [data-ptab]')], i = pt.findIndex(b => b.getAttribute('aria-selected') === 'true');
  if (pt.length && pt[i + dir]) {
    pt[i + dir].click(); chipInView(pt[i + dir].parentElement);
    const k = pt[i + dir].dataset.ptab, panel = document.querySelector(`[data-ptp="${k}"]`);
    if (panel && motionOK.matches) { panel.classList.remove('ptin', 'ptinl'); void panel.offsetWidth; panel.classList.add(dir > 0 ? 'ptin' : 'ptinl'); }
    const bar = pt[0].parentElement; if (bar.getBoundingClientRect().top < 0) scrollTo({ top: scrollY + bar.getBoundingClientRect().top - 8, behavior: 'auto' });
    return;
  }
  if (S.job) return;
  const tabs = [...document.querySelectorAll('#tabs button[data-tab]:not([hidden])')].map(b => b.dataset.tab), j = tabs.indexOf(S.tab), nx = tabs[j + dir];
  if (j < 0 || !nx) return;
  buzz(); navTab(nx); S.tab = nx; scrollTo(0, 0); render(dir > 0 ? 'next' : 'prev');
}
// Pull a pop-up down to close it (from its top bar, or anywhere once it's scrolled to the top).
let sd = null;
function onSheetMove(e) {
  if (!sd) return; const dy = e.touches[0].clientY - sd.y;
  if (dy <= 0 && !sd.on) return;
  if (!sd.on && dy < 8) return; sd.on = true; e.preventDefault();
  sd.dy = Math.max(0, dy); sd.sheet.style.transition = 'none'; sd.sheet.style.transform = `translate3d(0,${sd.dy}px,0)`;
  sd.ov.style.backgroundColor = `rgba(8,12,10,${(.42 * (1 - Math.min(1, sd.dy / 500))).toFixed(3)})`;
}
document.addEventListener('touchstart', e => {
  const sheet = e.target.closest('.sheet'); if (!sheet || sheet.classList.contains('pg') || e.touches.length !== 1) return;
  const top = e.target.closest('.sh, .sbar') || e.touches[0].clientY - sheet.getBoundingClientRect().top < 34;
  const inScroll = e.target.closest('#sres'), field = e.target.closest('input, textarea, select');
  if (!top && (field || inScroll || sheet.scrollTop > 0)) return;
  sd = { y: e.touches[0].clientY, t: Date.now(), sheet, ov: sheet.parentElement, dy: 0, on: false };
  sd.ov.classList.remove('anim'); sheet.style.animation = 'none';
  document.addEventListener('touchmove', onSheetMove, { passive: false });
}, { passive: true });
const sheetEnd = () => {
  document.removeEventListener('touchmove', onSheetMove, { passive: false });
  if (!sd) return; const s0 = sd; sd = null; if (!s0.on) { s0.sheet.style.animation = ''; return; }
  const fast = s0.dy > 40 && Date.now() - s0.t < 280;
  if (s0.dy > 120 || fast) {
    s0.sheet.style.transition = 'transform .2s ease-in'; s0.sheet.style.transform = 'translate3d(0,100%,0)'; buzz();
    setTimeout(() => s0.ov.querySelector('.sheet .done, .sheet [data-act$="close"]')?.click(), 170);
  } else { s0.sheet.style.transition = 'transform .25s cubic-bezier(.2,.8,.2,1)'; s0.sheet.style.transform = ''; s0.ov.style.backgroundColor = ''; setTimeout(() => { s0.sheet.style.animation = ''; }, 260); }
};
document.addEventListener('touchend', sheetEnd, { passive: true }); document.addEventListener('touchcancel', sheetEnd, { passive: true });
/* Job progress: every scheduled day for this job, done / today / coming up. */
function jobProgress(j) {
  const days = [...new Set((S.data.schedule || []).filter(r => r.job === j.id).map(r => r.date))].sort(); if (!days.length) return '';
  const k = today(), done = days.filter(d => d < k).length, on = days.includes(k), total = days.length, next = days.find(d => d > k);
  const f = d => fmtDay(d, { weekday: 'short', month: 'short', day: 'numeric' });
  const head = on ? `Day ${done + 1} of ${total}` : done === total ? `Wrapped up ${fmtDay(days[total - 1], { month: 'short', day: 'numeric' })}` : done ? `${done} of ${total} days done` : `Starts ${f(days[0])}`;
  const sub = on ? (next ? `Next: ${f(next)}` : 'Last scheduled day') : done === total ? `${total} day${total > 1 ? 's' : ''} on the schedule` : next ? `${done ? 'Next' : total + ' days scheduled'}${done ? ': ' + f(next) : ''}` : '';
  const segs = total <= 40 ? days.map(d => `<i class="${d < k ? 'dn2' : d === k ? 'now' : ''}" title="${f(d)}"></i>`).join('')
    : `<i class="dn2" style="flex:${done}"></i>${on ? '<i class="now"></i>' : ''}<i style="flex:${total - done - (on ? 1 : 0)}"></i>`;
  return `<div class="card prog"><div class="ph"><b>${head}</b><span>${sub}</span></div><div class="pbar">${segs}</div>
    <div class="pends"><span>${fmtDay(days[0], { month: 'short', day: 'numeric' })}</span><span>${fmtDay(days[total - 1], { month: 'short', day: 'numeric' })}</span></div></div>`;
}
const jdot = id => `<i class="sw" style="background:${jobColor(id)}"></i>`;

/* ---------- render & events ---------- */
/* ---------- the Add button: one button, pick what to add ---------- */
const BRIEF = I('<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12.5h18"/>', 18);
const SCHED = I('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h3M8 17h6"/>', 18);
const ADD_ITEMS = [
  ['receipt', RCPT, 'Receipt', 'Gas, supplies, materials'],
  ['job', BRIEF, 'Job', 'A new job and its address'],
  ['sched', SCHED, 'Schedule', 'Crew on a job, or a day off'],
  ['hours', CLOCK, 'Hours', 'Add worked hours for someone'],
  ['pto', PLANE, 'Time off', 'PTO, or set a balance'],
  ['svc', WRENCH, 'Vehicle service', 'Oil change, tires, repairs'],
];
function addMenu(sheet) {
  if (desk() && !sheet) return addPop();
  showSheet(`<div class="ov" data-act="fclose"><div class="sheet ed addm" role="dialog" aria-modal="true" aria-labelledby="amH">
    <div class="sh"><h2 id="amH">Add</h2><button class="done" data-act="fclose">Cancel</button></div>
    <div class="card aml">${(side() === 'sales' ? SALES_ADD : ADD_ITEMS).map(([k, ic, t, sub]) => `<button class="amr" data-act="addpick" data-pick="${k}"><i class="ami">${ic}</i><span><b>${t}</b><small>${sub}</small></span>${R}</button>`).join('')}</div>
  </div></div>`);
}
function addPick(k) {
  ctxClose();
  if (side() === 'sales') return salesAdd(k);
  if (k === 'receipt') return rcptForm({ job: S.job || '' });
  if (k === 'job') return jobForm(null);
  if (k === 'sched') return editor({ date: S.tab === 'cal' ? S.sel : S.tab === 'week' && S.week > today() ? S.week : today() });
  if (k === 'hours') { S.lsheet = null; return hoursForm(null); }
  if (k === 'pto') return ptoAdmin();
  if (k === 'svc') return vehList().length ? svcForm({}) : vehSheet();
}
/* ---------- Computer layout (2026-12-11): every screen gets the same slim toolbar, lists become sortable tables,
   detail pages use two columns, and Add opens a small menu by the button instead of a phone sheet. Phones never reach this code. ---------- */
function dBar(title, o = {}) {
  const crumb = o.crumb ? `<button class="dcr" ${o.crumb[1]}>${esc(o.crumb[0])}</button><span class="dcs" aria-hidden="true">/</span>` : '';
  const srch = o.search ? `<label class="search dsrc">${SEARCH}<input id="${o.search[0]}" type="search" placeholder="${o.search[1]}" value="${esc(S.q)}" autocomplete="off"></label>` : '';
  const ic = !o.lead && !o.crumb ? $(`#tabs [data-tab="${S.tab}"] svg`)?.outerHTML || '' : '';
  return `<header class="band dlh dhd">${TOPO('lab')}<div class="w"><div class="dtool"><div class="dmn">${o.lead || ''}${crumb}<h1>${ic ? `<i class="dhi">${ic}</i>` : ''}${title}</h1>${o.sub ? `<span class="mt">${o.sub}</span>` : ''}</div>
    <div class="dact">${srch}${o.acts || ''}${o.noGear ? '' : `<button class="icb" data-act="settings" aria-label="Settings" title="Settings">${GEAR}</button>`}</div></div></div></header>`;
}
const dIcon = (act, icon, label, extra = '') => `<button class="icb" data-act="${act}" aria-label="${label}" title="${label}"${extra}>${icon}</button>`;
// Sortable table. cols: [key, label, class, sortable?]; rows: { a: row attributes, c: {key: html}, v: {key: sort value} }.
// The picked column and direction are kept per table on this computer.
const SRCH_T = ['bnew', 'bbid', 'bsent', 'bwon', 'blost', 'cos', 'ppl'];
function dTable(key, cols, rows, def, empty = 'Nothing here.') {
  const all = store.get('dsort') || {}, [ck, dir] = all[key] || def || [];
  if (ck) { const m = dir === 'desc' ? -1 : 1; rows = rows.slice().sort((a, b) => { const x = a.v?.[ck], y = b.v?.[ck];
    if (x == null || x === '') return y == null || y === '' ? 0 : 1; if (y == null || y === '') return -1;
    return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true })) * m; }); }
  const th = ([k, l, cls = '', so = true]) => `<th class="${cls}"${so ? ` data-dsort="${key}|${k}" aria-sort="${ck === k ? (dir === 'desc' ? 'descending' : 'ascending') : 'none'}" tabindex="0"` : ''}>${l}${so ? `<i class="dsi" aria-hidden="true">${ck === k ? (dir === 'desc' ? '↓' : '↑') : ''}</i>` : ''}</th>`;
  if (!rows.length) {
    const q = SRCH_T.includes(key) && S.q.trim();
    if (q) return dNone(`Nothing matches “${esc(q)}”.`, ['data-act="sqclear"', 'Clear the search', '']) || `<p class="empty sempty">${empty}</p>`;
    return (Array.isArray(empty) ? dNone(...empty) : null) || `<p class="empty sempty">${Array.isArray(empty) ? empty[0] : empty}</p>`;
  }
  return `<div class="dtw"><table class="dt"><thead><tr>${cols.map(th).join('')}</tr></thead><tbody>${rows.map(r => `<tr ${r.a || ''}${r.a && !/tabindex/.test(r.a) ? ' tabindex="0"' : ''}>${cols.map(([k, , cls = '']) => `<td class="${cls}">${r.c[k] ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function dSort(spec) {
  const [key, k] = spec.split('|'), all = store.get('dsort') || {}, [ck, dir] = all[key] || [];
  all[key] = [k, ck === k && dir !== 'desc' ? 'desc' : 'asc']; store.set('dsort', all);
}
document.addEventListener('click', e => {
  const h = e.target.closest('[data-dsort]'); if (!h || !desk()) return;
  dSort(h.dataset.dsort); if (h.closest('#sheet')) S.dRe?.(); else render();
});
document.addEventListener('keydown', e => {
  if ((e.key !== 'Enter' && e.key !== ' ') || !desk()) return;
  const t = e.target; if (!t.matches?.('.dt tr[tabindex], .dt th[data-dsort]')) return;
  e.preventDefault(); t.click();
});
// Add on a computer: a small menu that opens from the sidebar's Add button.
document.addEventListener('click', e => { S.apOpen = !!(e.target.closest('.fab') && $('#ctx.addpop')); }, true);
function addPop() {
  if (S.apOpen) { S.apOpen = false; return ctxClose(); }
  ctxClose(); const b = $('#app .fab'); if (!b) return addMenu(true);
  document.body.insertAdjacentHTML('beforeend', `<div id="ctx" class="ctx addpop" role="menu" aria-label="Add">${(side() === 'sales' ? SALES_ADD : ADD_ITEMS).map(([k, ic, t, sub]) => `<button role="menuitem" data-act="addpick" data-pick="${k}"><i class="ami">${ic}</i><span><b>${t}</b><small>${sub}</small></span></button>`).join('')}</div>`);
  const m = $('#ctx'), r = b.getBoundingClientRect();
  m.style.left = r.left + 'px'; m.style.minWidth = Math.max(r.width, 280) + 'px'; m.style.top = Math.max(8, r.top - m.offsetHeight - 8) + 'px';
  m.querySelector('button')?.focus();
}
// Name of the tab a page was opened from, for the page's breadcrumb.
const tabName = () => ($(`#tabs [data-tab="${S.tab}"]`)?.title || '').replace(/ ·.*$/, '') || 'Back';
// Computer, office people: Today is a dashboard. Numbers across the top, every crew's day, what needs you, your own day and shortcuts.
function deskDash(all, colA, colB) {
  const k = today(), wk = mondayOf(k), hrsAll = S.data?.hours || [], split = otSplit(hrsAll), wl = hrsAll.filter(e => e.date >= wk && e.date <= addDays(wk, 6));
  const wH = wl.reduce((t, e) => t + worked(e), 0), wC = wl.reduce((t, e) => t + costOf(e, split.get(e)), 0);
  const hT = hrsAll.filter(e => e.date === k), ins = new Set(hT.filter(e => !e.out).map(e => e.who)).size, crewN = new Set(all.filter(r => r.job).flatMap(r => r.crew)).size;
  const lw = addDays(wk, -7), toRev = weekPeople(lw).filter(x => !reviewed(lw, x)), look = hrsAll.filter(needsLook), nl = notListed(), pto = ptoGroups(ptoPending()), veh = vAlertsAll();
  const bids = salesOn() ? S.data.bids.filter(b => bStat(b) === 'bid' && b.due && dDiff(k, b.due) <= 6) : [], inv = salesOn() ? S.data.bids.filter(b => b.stage === 'new') : [];
  const todo = [toRev.length && [CHECK_I, `${toRev.length} ${toRev.length === 1 ? 'person' : 'people'} to review for payroll`, `Week of ${shortDay(lw)} · ${toRev.map(first).join(', ')}`, `data-tsweek="${lw}"`],
    look.length && [WARN, `${look.length} sign-out${look.length === 1 ? '' : 's'} to fix`, 'Forgot to sign out, closed automatically', 'data-act="tsopen"'],
    nl.length && [WARN, `${nl.length} job${nl.length === 1 ? '' : 's'} not listed`, nl.map(g => `“${g.name}”`).join(', '), 'data-tab="labor"'],
    pto.length && [PLANE, `${pto.length} time-off request${pto.length === 1 ? '' : 's'}`, 'Approve or deny', 'data-act="ptadmin"'],
    veh.length && [TRUCK, `${veh.length} vehicle reminder${veh.length === 1 ? '' : 's'}`, veh.map(a => `${a.name}: ${a.t}`).slice(0, 2).join(' · '), 'data-act="vehopen"'],
    inv.length && [MAIL_I, `${inv.length} new bid invite${inv.length === 1 ? '' : 's'}`, 'Bid it or pass', 'data-tab="bids"'],
    bids.length && [BID_I, `${bids.length} bid${bids.length === 1 ? '' : 's'} due this week`, bids.map(b => b.name).slice(0, 2).join(' · '), 'data-tab="bids"']].filter(Boolean);
  const kp = (l, v, sub, act) => `<button class="dk dkb" ${act}><span>${l}</span><b>${v}</b><small>${sub}</small></button>`;
  const quick = [['radd', RCPT, 'Add a receipt'], ['hadd', PLUS, 'Add hours'], ['tsopen', PENCIL, 'Timesheets'], ['rpall', CLIP, 'Daily reports'], ['lrates', DOLLAR, 'Pay rates'], ['vehopen', TRUCK, 'Vehicles']];
  const W = {
    quick: `<section class="dpan dquick"><h2>Quick actions</h2><div class="dqg">${qOrder(quick).map(([a, ic, l]) => `<button class="dq" data-act="${a}"${S.dEdit ? '' : ' draggable="true"'}>${ic}<span>${l}</span></button>`).join('')}</div></section>`,
    kpi: `<section class="dkpi dsk">${kp('On the clock now', `${ins}<small> of ${crewN}</small>`, crewN ? 'scheduled today' : 'nobody scheduled today', 'data-tab="cal"')}${kp('Hours this week', hrs(wH), `${new Set(wl.map(e => e.who)).size} people`, 'data-tab="labor"')}${kp('Labor this week', money0(wC), 'so far', 'data-tab="labor"')}${salesOn() ? kp('Bids due this week', bids.length, `${inv.length} new invite${inv.length === 1 ? '' : 's'}`, 'data-tab="bids"') : ''}</section>`,
    crews: crewsToday(all),
    myday: `<div class="dgb"><div class="sec">My day</div>${colA}</div>`,
    next: `<div class="dgc">${colB.replace(/<button class="rbtn" data-act="radd">[\s\S]*?<\/button>/, '')}</div>`,
    todo: `<section class="dpan dtodo"><h2>Needs your attention <span>${todo.length}</span></h2>${todo.length ? todo.map(([ic, t, sub, a]) => `<button class="drow" ${a}>${ic}<span class="dtt"><b>${esc(t)}</b><small>${esc(sub)}</small></span></button>`).join('') : '<p class="dempty">Nothing waiting. Nice.</p>'}</section>` };
  return `<main class="w dash">${pinCard()}${dGrid('home', W, [['quick', 'kpi', 'crews', 'myday'], ['todo', 'next']], [72, 28])}</main>`;
}
/* Computer pages (Today, Jobs, Overview) are built from boxes in columns. Turn on "Edit layout" in the page header to drag
   boxes to a new spot or column (or move them with arrow keys on the grip) and drag the lines between columns to resize.
   Nothing moves unless Edit layout is on. Each page's layout is kept per person on this computer. */
const DW = { quick: 'Quick actions', kpi: 'Numbers', crews: 'Crews today', myday: 'My day', next: 'Next up', todo: 'Needs your attention',
  list: 'Job list', head: 'Job summary', scope: 'Scope and products', rcpt: 'Receipts', site: 'Site', wx: 'Weather', sched: 'On the schedule',
  okpi: 'Labor totals', nl: 'Jobs not listed', fix: 'Needs a look', near: 'Close to 40 hrs', live: 'On the clock now', pto: 'Time off', veh: 'Vehicles', pay: 'Payroll reports', byjob: 'By job', byperson: 'By person' };
const DWF = new Set(['myday', 'next', 'head']);  // boxes that get a white frame so every column's top box lines up
const GRIP = I('<circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/>', 16);
const LAYOUT_I = I('<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>', 18);
const dKey = (k, pg) => `${k}_${pg}_${S.me || ''}`;
// Pinned jobs: star a job to keep it at the top of the job list. Pins and page layouts follow the person to every computer.
const STAR_I = I('<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>', 15);
const jPins = () => store.get(dKey('jpins', 'all')) || [];
const jPinBtn = id => { const on = jPins().includes(id); return `<span class="jpin${on ? ' on' : ''}" role="button" tabindex="0" data-jpin="${esc(id)}" aria-pressed="${on}" aria-label="${on ? 'Unpin' : 'Pin to top'}" title="${on ? 'Unpin' : 'Pin to the top'}">${STAR_I}</span>`; };
function jPinToggle(id) {
  const p = jPins(), on = p.includes(id), next = on ? p.filter(x => x !== id) : [id, ...p];
  store.set(dKey('jpins', 'all'), next); prefsChanged(); buzz();
  if ($('.jlist')) $('.jlist').innerHTML = deskList(); else render();
  toast(on ? 'Unpinned.' : 'Pinned to the top of the job list.', { label: 'Undo', fn: () => { store.set(dKey('jpins', 'all'), p); prefsChanged(); if ($('.jlist')) $('.jlist').innerHTML = deskList(); else render(); } });
}
document.addEventListener('click', e => { const s = e.target.closest?.('[data-jpin]'); if (!s || S.dEdit) return; e.preventDefault(); e.stopPropagation(); jPinToggle(s.dataset.jpin); }, true);
document.addEventListener('keydown', e => { const s = e.target.closest?.('[data-jpin]'); if (!s || (e.key !== 'Enter' && e.key !== ' ')) return; e.preventDefault(); e.stopPropagation(); jPinToggle(s.dataset.jpin); }, true);
const PREF_PG = ['home', 'jobs', 'ov'];
function prefsOut() {
  const lay = {}, fr = {}; PREF_PG.forEach(pg => { const l = store.get(dKey('dlay', pg)), f = store.get(dKey('dfr', pg)); if (l) lay[pg] = l; if (f) fr[pg] = f; });
  return { t: store.get(dKey('prefsT', 'all')) || 0, lay, fr, pins: jPins(), x: { dq: store.get(dKey('dqord', 'all')) || null, sidew: store.get('sidew') || null, nav: store.get(dKey('navord', 'all')) || null } };
}
// From the server on every refresh: a newer copy (saved on another computer) replaces this one; an older one means this computer has unsent changes.
function prefsIn(p) {
  const mine = store.get(dKey('prefsT', 'all')) || 0;
  if (!p || !(p.t > mine)) { if (mine && (!p || p.t < mine)) prefsSend(); return false; }
  PREF_PG.forEach(pg => { store.set(dKey('dlay', pg), p.lay?.[pg] || null); store.set(dKey('dfr', pg), p.fr?.[pg] || null); });
  store.set(dKey('jpins', 'all'), p.pins || []); store.set(dKey('prefsT', 'all'), p.t);
  if (p.x) { store.set(dKey('dqord', 'all'), p.x.dq || null); store.set('sidew', p.x.sidew || null); sideW(p.x.sidew); store.set(dKey('navord', 'all'), p.x.nav || null); const nv = $('#tabs'); if (nv) navOrder(nv); }
  return true;
}
let prefsTm = 0;
function prefsSend(ms = 1200) {
  clearTimeout(prefsTm); if (DEMO || __PREVIEW__ || !S.key) return;
  prefsTm = setTimeout(() => fetch(DATA_URL, { method: 'POST', body: JSON.stringify({ u: S.key, action: 'prefs', prefs: prefsOut() }) }).then(r => r.json())
    .then(r => { if (r.prefs && prefsIn(r.prefs)) render(); }).catch(() => {}), ms);
}
function prefsChanged() { store.set(dKey('prefsT', 'all'), Date.now()); prefsSend(); }
function dLay(pg, def) {
  const s = store.get(dKey('dlay', pg)), out = def.map(() => []), seen = new Set(), known = new Set(def.flat());
  if (Array.isArray(s)) s.forEach((ids, c) => c < out.length && (ids || []).forEach(id => { if (known.has(id) && !seen.has(id)) { seen.add(id); out[c].push(id); } }));
  def.forEach((ids, c) => ids.forEach(id => { if (!seen.has(id)) { seen.add(id); out[c].push(id); } }));  // new boxes land in their usual spot
  return out;
}
function dFr(pg, fr0) { const s = store.get(dKey('dfr', pg)); return Array.isArray(s) && s.length === fr0.length && s.every(x => x > 0) ? s : fr0; }
const dTmpl = fr => fr.map(f => `minmax(0,${+f.toFixed(3)}fr)`).join(' 16px ');
function dGrid(pg, W, def, fr0) {
  const lay = dLay(pg, def), ed = !!S.dEdit, vis = lay.map(ids => ed || ids.some(id => W[id]));  // an empty column folds away unless you're editing
  const fr = dFr(pg, fr0).map((f, c) => vis[c] ? f : 0), seen = vis.map((v, c) => vis.slice(0, c + 1).some(Boolean));
  const tmpl = fr.map((f, c) => `${c ? (vis[c] && seen[c - 1] ? '16px ' : '0px ') : ''}minmax(0,${+f.toFixed(3)}fr)`).join(' ');
  const box = id => `<div class="dw${DWF.has(id) ? ' dfr' : ''}" data-dw="${id}"${W[id] ? '' : ' hidden'}${ed ? ' draggable="true"' : ''}><button class="dgrip" aria-label="Move ${DW[id] || id} (arrow keys)" title="Drag to move"${ed ? '' : ' tabindex="-1"'}>${GRIP}</button>${W[id] || ''}</div>`;
  return `<div class="dgrd" data-pg="${pg}" style="--dt:${tmpl}">${lay.map((ids, c) => `${c ? `<div class="dsplit" data-i="${c - 1}" role="separator" aria-orientation="vertical" aria-label="Resize the columns (arrow keys)" tabindex="0" title="Drag to resize · double-click to reset"></div>` : ''}<div class="dcol" data-col="${c}">${ids.map(box).join('')}</div>`).join('')}</div>`;
}
const dEditBtns = pg => `${S.dEdit ? `<button class="dbtn" data-act="dlreset" data-pg="${pg}" title="Put this page's boxes back where they started">Reset</button>` : ''}<button class="dbtn${S.dEdit ? ' pri' : ''}" data-act="dedit" aria-pressed="${!!S.dEdit}" title="${S.dEdit ? 'Lock the layout' : 'Move and resize the boxes on this page'}">${S.dEdit ? CHECK_I + 'Done' : LAYOUT_I + 'Edit layout'}</button>`;
function dSave(g = $('#app .dgrd')) {
  if (!g) return; store.set(dKey('dlay', g.dataset.pg), [...g.querySelectorAll(':scope>.dcol')].map(c => [...c.querySelectorAll(':scope>.dw')].map(w => w.dataset.dw))); prefsChanged();
}
let dDrag = null;
document.addEventListener('dragstart', e => {
  const w = e.target.closest?.('.dw'); if (!w || !S.dEdit) return;
  dDrag = w; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', w.dataset.dw);
  setTimeout(() => { w.classList.add('dragging'); w.closest('.dgrd')?.classList.add('dmoving'); });
});
document.addEventListener('dragover', e => {
  if (!dDrag) return; const g = dDrag.closest('.dgrd'); if (!g) return;
  // Any spot on the page counts: the column is picked by where the pointer is across, even in the empty space under a short column.
  let col = e.target.closest?.('.dgrd>.dcol'); if (col && col.parentElement !== g) col = null;
  if (!col) { const cs = [...g.querySelectorAll(':scope>.dcol')].filter(c => c.getBoundingClientRect().width > 0);
    col = cs.find(c => { const r = c.getBoundingClientRect(); return e.clientX >= r.left - 8 && e.clientX <= r.right + 8; }) || cs.reduce((a, c) => Math.abs(c.getBoundingClientRect().left - e.clientX) < Math.abs(a.getBoundingClientRect().left - e.clientX) ? c : a); }
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  const before = [...col.querySelectorAll(':scope>.dw:not(.dragging):not([hidden])')].find(w => { const r = w.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
  if (before) { if (dDrag.nextElementSibling !== before) dFlip(() => col.insertBefore(dDrag, before)); }
  else if (col.lastElementChild !== dDrag) dFlip(() => col.appendChild(dDrag));
});
document.addEventListener('drop', e => { if (dDrag) e.preventDefault(); });
document.addEventListener('dragend', () => {
  if (!dDrag) return; const w = dDrag, g = w.closest('.dgrd'); dDrag = null;
  w.classList.remove('dragging'); g?.classList.remove('dmoving'); dSave(g);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.dEdit && !$('#sheet .ov') && !$('#ctx') && !e.target.closest?.('#dtop')) { S.dEdit = false; render(); } });
// Keyboard: arrows on a grip move its box up/down, or into the next column over.
document.addEventListener('keydown', e => {
  const gp = e.target.closest?.('.dgrip'); if (!gp || !S.dEdit || !/^Arrow/.test(e.key)) return; e.preventDefault();
  const w = gp.closest('.dw'), col = w.parentElement, g = col.parentElement, cols = [...g.querySelectorAll(':scope>.dcol')], ci = cols.indexOf(col);
  const sib = (el, dir) => { let s = el[dir]; while (s && s.hidden) s = s[dir]; return s; };
  dFlip(() => {
    if (e.key === 'ArrowUp' && sib(w, 'previousElementSibling')) col.insertBefore(w, sib(w, 'previousElementSibling'));
    else if (e.key === 'ArrowDown' && sib(w, 'nextElementSibling')) col.insertBefore(sib(w, 'nextElementSibling'), w);
    else if (e.key === 'ArrowLeft' && ci > 0) cols[ci - 1].appendChild(w);
    else if (e.key === 'ArrowRight' && ci < cols.length - 1) cols[ci + 1].appendChild(w);
  });
  gp.focus(); dSave(g);
});
// Boxes glide to their new spots instead of jumping.
function dFlip(change) {
  const ws = [...document.querySelectorAll('#app .dw:not([hidden])')], r0 = new Map(ws.map(w => [w, w.getBoundingClientRect()]));
  change();
  if (!motionOK.matches) return;
  ws.forEach(w => { if (w === dDrag) return; const a = r0.get(w), b = w.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
    if (dx || dy) w.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' }); });
}
// The lines between columns: drag (or arrow keys) to move width from one column to its neighbor. Double-click resets.
let dRs = null;
function dResize(g, i, px) {
  const cols = [...g.querySelectorAll(':scope>.dcol')], w = cols.map(c => c.getBoundingClientRect().width), pair = w[i] + w[i + 1];
  w[i] = Math.max(240, Math.min(pair - 240, px)); w[i + 1] = pair - w[i];
  const fr = w.map(x => x / 10); g.style.setProperty('--dt', dTmpl(fr)); return fr;
}
document.addEventListener('pointerdown', e => { const h = e.target.closest?.('.dsplit'); if (!h || !desk()) return; e.preventDefault(); h.setPointerCapture(e.pointerId);
  dRs = { h, g: h.parentElement, i: +h.dataset.i, fr: null }; h.classList.add('on'); document.body.classList.add('dresizing'); });
document.addEventListener('pointermove', e => { if (!dRs) return; const c = dRs.g.querySelectorAll(':scope>.dcol')[dRs.i]; dRs.fr = dResize(dRs.g, dRs.i, e.clientX - c.getBoundingClientRect().left - 8); });
document.addEventListener('pointerup', () => { if (!dRs) return; const { h, g, fr } = dRs; dRs = null; h.classList.remove('on'); document.body.classList.remove('dresizing'); if (fr) { store.set(dKey('dfr', g.dataset.pg), fr); prefsChanged(); } });
document.addEventListener('dblclick', e => { const h = e.target.closest?.('.dsplit'); if (!h) return; store.set(dKey('dfr', h.parentElement.dataset.pg), null); prefsChanged(); render(); });
document.addEventListener('keydown', e => { const h = e.target.closest?.('.dsplit'); if (!h || !/^Arrow(Left|Right)$/.test(e.key)) return; e.preventDefault();
  const g = h.parentElement, i = +h.dataset.i, c = g.querySelectorAll(':scope>.dcol')[i]; store.set(dKey('dfr', g.dataset.pg), dResize(g, i, c.getBoundingClientRect().width + (e.key === 'ArrowLeft' ? -24 : 24))); prefsChanged(); });
/* ---------- motion: the header map drifts slower than the page, and cards rise into place as they scroll into view ---------- */
const motionOK = matchMedia('(prefers-reduced-motion: no-preference)');
// Computer: a quick fade as new content takes the place of old (switching jobs, page tabs, or one page to another).
function dIn(x) { if (!desk() || !motionOK.matches) return; (typeof x === 'string' ? [...document.querySelectorAll(x)] : x ? [x] : []).forEach(el => { el.classList.remove('dfade'); void el.offsetWidth; el.classList.add('dfade'); setTimeout(() => el.classList.remove('dfade'), 260); }); }
/* Pop-up sheets slide up when they open and down when they close. Redrawing an open sheet (typing, toggles) doesn't replay it. */
/* Pages (timesheets, reports, payroll, time off, vehicles) open as full pages with the tab bar still showing. A pop-up opened from a page
   (fix hours, edit a vehicle) floats over that page, which waits in #pgkeep until the page redraws or everything closes. */
let sheetT = 0;
function pageHead(ov) {
  const sh = ov.querySelector('.sheet>.sh'), h2 = sh?.querySelector('h2'); if (!h2) return;
  const up = h2.querySelector('.shb'), el = up || sh.querySelector('.done'), act = el?.dataset.act || 'close', sx = el?.dataset.sx, t = h2.cloneNode(true);
  t.querySelector('.shb')?.remove(); t.removeAttribute('id');
  const bk = sx ? `data-sx="${sx}"` : `data-act="${act}"`;
  if (desk()) { const h = document.createElement('template'); h.innerHTML = dBar(t.innerHTML, { lead: `<button class="icb" ${bk} aria-label="Back" title="Back (Esc)">${L}</button>`, crumb: S.tab === 'ts' ? null : [tabName(), 'data-act="crumb"'] }); h.content.firstChild.classList.add('pgh'); return ov.prepend(h.content); }
  ov.insertAdjacentHTML('afterbegin', `<header class="band pgh">${TOPO('bar')}<div class="w jp"><div class="jtop"><button class="back" ${sx ? `data-sx="${sx}"` : `data-act="${act}"`}>${L}Back</button></div><h1>${t.innerHTML}</h1></div></header>`);
}
function showSheet(html) {
  clearTimeout(sheetT); const box = $('#sheet'), keep = $('#pgkeep'), was = box.querySelector('.ov:not(.out)');
  const t = document.createElement('template'); t.innerHTML = html; const ovN = t.content.querySelector('.ov'), page = !!ovN?.querySelector('.sheet.pg');
  let fresh = !box.firstChild || !!box.querySelector('.ov.out');
  if (!was && !keep.firstChild && TRAIL[TRAIL.length - 1] !== 'sheet') navPush('sheet');
  if (page) { ovN.classList.add('pg'); if (keep.firstChild || was?.classList.contains('pg')) fresh = false; keep.innerHTML = ''; }
  else if (was?.classList.contains('pg')) { was.classList.remove('anim'); was.inert = true; keep.replaceChildren(was); fresh = true; }
  const keepX = [...box.querySelectorAll('.tsp, .ptabs')].map(e => e.scrollLeft), sig = o => o ? (o.querySelector('.sheet')?.className || '') + '|' + (o.querySelector('.sheet>.sh h2, .sheet')?.textContent || '').slice(0, 60) : '';
  const swapPg = page && was?.classList.contains('pg') && sig(was) !== sig(ovN);
  box.replaceChildren(t.content); if (swapPg) dIn(box.querySelector('.ov .sheet')); if (page) pageHead(box.querySelector('.ov'));
  box.querySelectorAll('.tsp, .ptabs').forEach((e, i) => { e.scrollLeft = keepX[i] || 0; chipInView(e); }); document.documentElement.classList.add('locked');
  const sh = box.querySelector('.sheet'); if (sh) { const bar = sh.querySelector(':scope>.sh'); if (bar) sh.style.setProperty('--shh', bar.offsetHeight + 'px'); sh.addEventListener('scroll', () => sh.classList.toggle('scrolled', sh.scrollTop > 4), { passive: true }); }
  if (fresh && motionOK.matches) box.querySelector('.ov').classList.add('anim');
}
// A sideways chip row (people on Timesheets, page tabs) keeps the picked chip fully on screen.
function chipInView(row) {
  const c = row.querySelector('[aria-selected=true]'); if (!c || row.scrollWidth <= row.clientWidth) return;
  const l = c.offsetLeft - row.offsetLeft, pad = 24;
  if (l - pad < row.scrollLeft) row.scrollLeft = Math.max(0, l - pad);
  else if (l + c.offsetWidth + pad > row.scrollLeft + row.clientWidth) row.scrollLeft = l + c.offsetWidth + pad - row.clientWidth;
}
function closeSheet(now) {
  const box = $('#sheet'), keep = $('#pgkeep'), ov = box.querySelector('.ov'); document.documentElement.classList.remove('locked');
  if (!ov || !motionOK.matches || now) { box.innerHTML = ''; keep.innerHTML = ''; return navSettle(); }
  ov.classList.remove('anim'); ov.classList.add('out'); clearTimeout(sheetT); sheetT = setTimeout(() => { box.innerHTML = ''; keep.innerHTML = ''; }, 220);
  navSettle();
}
// Once a pop-up is closed with its own button (and nothing reopened), its back-button entry is taken off.
let navST = 0; function navSettle() { clearTimeout(navST); navST = setTimeout(() => { if (!openTop() && !$('#pgkeep .ov')) navDrop('sheet'); }, 320); }
// Tapping a tab leaves any open page.
function leavePages() { if (!$('#sheet .ov.pg, #pgkeep .ov')) return false; Object.assign(S, { lsheet: null, ts: null, pt: null, ptBack: false, vw: null, vAll: false, rpBack: false, fromTs: false }); closeSheet(true); return true; }
/* Press feedback: buttons sink a moment after the finger lands, and not at all if the finger is starting a scroll. */
const PRESS = 'button, a.btn, .ov .pick button, label.ck, tr[tabindex], tr[data-lsheet]';
let pressEl = null, pressT = 0, pressXY = null;
const unpress = () => { clearTimeout(pressT); pressEl?.classList.remove('press'); pressEl = null; };
document.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && e.button) return; unpress();
  const el = e.target.closest(PRESS); if (!el || el.disabled) return;
  pressEl = el; pressXY = [e.clientX, e.clientY]; el.classList.toggle('wide', el.offsetWidth > 260); pressT = setTimeout(() => el.classList.add('press'), e.pointerType === 'touch' ? 45 : 0);
}, { passive: true });
document.addEventListener('pointermove', e => { if (pressEl && Math.hypot(e.clientX - pressXY[0], e.clientY - pressXY[1]) > 8) unpress(); }, { passive: true });
['pointerup', 'pointercancel', 'dragstart'].forEach(t => document.addEventListener(t, () => setTimeout(unpress, 90), { passive: true }));
addEventListener('scroll', unpress, { passive: true });
let io = null, rafId = 0;
function parallax() {
  rafId = 0; const band = document.querySelector('.band'); if (!band) return;
  const y = Math.max(0, scrollY), topo = band.querySelector('.topo'), inner = band.querySelector(':scope > .w');
  if (topo) topo.style.transform = y ? `translate3d(0,${(y * .55).toFixed(1)}px,0)` : '';
  if (inner) { const k = Math.min(1, y / (band.offsetHeight * 1.2)); inner.style.transform = y ? `translate3d(0,${(y * .25).toFixed(1)}px,0)` : ''; inner.style.opacity = y ? (1 - k * .8).toFixed(3) : ''; }
}
addEventListener('scroll', () => { if (motionOK.matches && !rafId) rafId = requestAnimationFrame(parallax); }, { passive: true });
// Changed days pulse once, the first time each one comes into view on each page.
function glow(el, delay = 0) {
  if (!el.classList.contains('chg')) return; const k = S.tab + (S.job || '') + ':' + (el.dataset.date || el.dataset.day);
  if (S.glowDone.has(k)) return; S.glowDone.add(k); if (!motionOK.matches) return;
  setTimeout(() => { el.classList.remove('glow'); void el.offsetWidth; el.classList.add('glow'); }, delay);
}
function motion() {
  io?.disconnect();
  if (!motionOK.matches || !('IntersectionObserver' in window)) { document.querySelectorAll('.chg').forEach(el => glow(el)); return; }
  io = new IntersectionObserver(es => {
    es.filter(e => e.isIntersecting).forEach((e, i) => {
      const el = e.target; el.style.transitionDelay = i * 70 + 'ms'; el.classList.add('in'); io.unobserve(el); glow(el, i * 70 + 350);
      el.addEventListener('transitionend', function done(ev) { if (ev.propertyName !== 'transform') return; el.classList.remove('rv', 'in'); el.style.transitionDelay = ''; el.removeEventListener('transitionend', done); });
    });
  }, { rootMargin: '0px 0px -30px 0px' });
  document.querySelectorAll('main .card, main .day, main .jl, main .cal, main .sp, main .legend').forEach(el => {
    if (el.getBoundingClientRect().top > innerHeight - 30) { el.classList.add('rv'); io.observe(el); }
  });
  document.querySelectorAll('.chg:not(.rv)').forEach(el => glow(el, 380));
  parallax();
}
// nav: 'push' (open a job), 'pop' (back), 'tab', 'next' / 'prev' (week or month arrows). Animates the new page in.
let navT = 0;
function render(nav) {
  applyAccent();
  if (S.splashHold) { S.splashDirty = true; return; }  // no redraws while the opening animation plays
  render2(); const fab = canEdit() && S.me && (!S.job || (desk() && S.tab === 'jobs')) && ['today', 'week', 'cal', 'jobs', 'labor', ...SALES_TABS].includes(S.tab) && !!S.data;  // floats over the page on phones too (2026-12-18: out of the tab bar so the tabs space evenly)
  if (fab) $('#app').insertAdjacentHTML('beforeend', `<button class="fab" data-act="addmenu" aria-haspopup="dialog">${PLUS}Add</button>`);
  const a = $('#app'); a.className = '';
  if (fab) a.classList.add('has-fab');
  if (nav && motionOK.matches) { void a.offsetWidth; a.classList.add('nv-' + nav); clearTimeout(navT); navT = setTimeout(() => { a.classList.remove('nv-' + nav); }, 420); }
  if (nav) motion(); else { io?.disconnect(); parallax(); }
  const cbt = $('#cbt'); if (cbt) cbt.textContent = cbarTitle(); cbarUpdate();
  if (nav === 'push') countUp();
  deskAfter(); goShortcut();
}
// Computer layout: wide windows get a sidebar, a week board, a split Jobs view and centered pop-ups.
const deskMQ = matchMedia('(min-width: 960px)'), desk = () => deskMQ.matches;
const setDesk = () => document.documentElement.classList.toggle('desk', desk());
setDesk(); loadDeskMap(); deskMQ.addEventListener?.('change', () => { setDesk(); loadDeskMap(); if (S.data && !S.splashHold) { if (!desk() && S.tab === 'jobs') S.job = null; render(); } });
// Computer: one bar across the top of the window, like a desktop office app: logo, search, settings, who's signed in.
function deskTop() {
  document.documentElement.classList.toggle('dedit', !!S.dEdit && desk() && ['today', 'jobs', 'labor'].includes(S.tab));
  if (!desk()) return $('#dtop')?.remove();
  let t = $('#dtop'); if (!t) { document.body.insertAdjacentHTML('afterbegin', '<header id="dtop"></header>'); t = $('#dtop'); }
  if (!t.querySelector('.dts')) t.innerHTML = `<div class="dtl">${LOGO}</div><div class="dtsw"><label class="dts">${SEARCH}<input id="sq" type="search" placeholder="Search anything" autocomplete="off" aria-label="Search everything"><kbd>/</kbd></label><div id="sres" class="dsdrop" hidden aria-live="polite"></div></div><span class="dtr"></span>`;
  t.querySelector('.dtr').innerHTML = `${DEMO ? '<span class="demo-pill">Demo · made-up company</span>' : ''}${canEdit() ? `<button class="dtb" data-act="pinedit" title="Pinned note for the crew">${PUSHPIN}</button>` : ''}<button class="dtb" data-act="settings" title="Settings">${GEAR}</button><span class="dtu"><span class="av" style="background:${avColor(S.me)}">${esc(inits(S.me))}</span><b>${esc(S.me)}</b></span>`;
}
// Computer: search types right in the top bar; results drop down under it (no pop-up).
const dsBox = () => $('#dtop .dsdrop');
function dsShow() { const b = dsBox(); if (!b) return; b.hidden = false; $('#dtop').classList.add('dson'); drawResults(); }
function dsClose(clear) { const b = dsBox(); if (!b) return; b.hidden = true; $('#dtop').classList.remove('dson'); S.sAll = null; if (clear) { S.sq = ''; const i = $('#dtop #sq'); if (i) { i.value = ''; i.blur(); } } }
function dsFocus() { const i = $('#dtop #sq'); if (!i) return searchOpen(); i.focus(); i.select(); dsShow(); }
document.addEventListener('focusin', e => { if (e.target.id === 'sq' && e.target.closest('#dtop')) { S.sq = e.target.value; dsShow(); } });
document.addEventListener('mousedown', e => { if (dsBox() && !dsBox().hidden && !e.target.closest('#dtop .dtsw')) dsClose(); });
document.addEventListener('keydown', e => { if (e.target.id === 'sq' && e.target.closest('#dtop')) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); dsClose(true); }
  else if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); dsBox()?.querySelector('.sx')?.click(); } } }, true);
function sideBar() {
  deskTop();
  const nav = $('#tabs'); if (!nav.querySelector('.slg')) { nav.insertAdjacentHTML('afterbegin', `<div class="slg" aria-hidden="true">${LOGO}</div>`); nav.insertAdjacentHTML('beforeend', '<div class="sfoot"></div>'); }
  nav.querySelector('.sfoot').innerHTML = `<span class="av" style="background:${avColor(S.me)}">${esc(S.me[0])}</span><span><b>${esc(first(S.me))}</b><small>${DEMO ? 'Demo' : canEdit() ? 'Can edit' : 'Crew'}</small></span>`;
  if (!nav.querySelector('.sgrab')) nav.insertAdjacentHTML('beforeend', '<div class="sgrab" role="separator" aria-orientation="vertical" aria-label="Sidebar width" title="Drag to resize the sidebar · double-click to reset"></div>');
  if (!nav.querySelector('.scol')) nav.querySelector('.slg').insertAdjacentHTML('afterend', `<button class="scol" data-act="slim" aria-label="Collapse the sidebar" title="Collapse the sidebar">${I('<path d="M15 6l-6 6 6 6"/>', 18)}</button>`);
  if (canEdit() && !nav.querySelector('[data-tab=labor]')) nav.querySelector('[data-tab=jobs]').insertAdjacentHTML('afterend', `<button data-tab="labor">${I('<path d="M4 20V4M4 20h16"/><path d="M8.5 16v-4M13 16V8M17.5 16v-6"/>', 24)}${OFFICE}</button>`);
  if (!canEdit()) nav.querySelector('[data-tab=labor]')?.remove();
  // Timesheets: its own tab (2026-12-18), right after Overview. Editors only, like Overview.
  if (canEdit() && !nav.querySelector('[data-tab=ts]')) nav.querySelector('[data-tab=labor]').insertAdjacentHTML('afterend', `<button data-tab="ts">${TS_I}Timesheets</button>`);
  if (!canEdit()) nav.querySelector('[data-tab=ts]')?.remove();
  // Phone, editors: Add floats over the page again (Riley 2026-12-18); the tab bar keeps only even tabs. .tp keeps the gray selected-tab look.
  const tp = canEdit() && !desk(); nav.querySelector('.tplus')?.remove();
  nav.classList.toggle('tp', tp); salesChrome(); navOrder(nav); placePlus(nav);
  nav.style.setProperty('--tn', nav.querySelectorAll('button[data-tab]:not([hidden])').length);
  nav.classList.toggle('t6', !desk() && nav.querySelectorAll('button[data-tab]:not([hidden])').length >= 5);  // five or more tabs on a phone: tighter labels so they all fit
  nav.querySelectorAll('button[data-tab]').forEach(b => { b.title = b.textContent.trim().replace(/\d+$/, ''); });
  // Payroll badge: how many people from last week still need a review.
  const lb = nav.querySelector('[data-tab=labor]');
  if (lb) { const w = addDays(mondayOf(today()), -7), np = S.data ? ptoGroups(ptoPending()).length : 0, n = S.data ? weekPeople(w).filter(x => !reviewed(w, x)).length + np + notListed().length : 0; let bd = lb.querySelector('.nbd');
    if (!n) { bd?.remove(); lb.title = OFFICE; } else { if (!bd) { lb.insertAdjacentHTML('beforeend', '<i class="nbd"></i>'); bd = lb.querySelector('.nbd'); } bd.textContent = n; lb.title = `${OFFICE} · ${n - np ? `${n - np} to review for payroll` : ''}${n - np && np ? ', ' : ''}${np ? `${np} time-off request${np > 1 ? 's' : ''}` : ''}`; } }
}
const setSlim = on => { document.documentElement.classList.toggle('slim', on); const b = $('#tabs .scol'); if (b) { b.title = b.ariaLabel = on ? 'Expand the sidebar' : 'Collapse the sidebar'; } };
setSlim(store.get('slim') ?? innerWidth < 1240);  // narrow computer windows start with the icon-only sidebar
// Installed on a computer: the dark header runs up into the window's title bar.
const wcoMQ = matchMedia('(display-mode: window-controls-overlay)');
const setWco = () => document.documentElement.classList.toggle('wco', wcoMQ.matches);
setWco(); wcoMQ.addEventListener?.('change', setWco);
document.body.insertAdjacentHTML('afterbegin', '<div id="tbar" aria-hidden="true"></div>');
// Keyboard on a computer: / opens search, Escape closes a pop-up.
document.addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  if (e.key === '/' && !typing && !$('#sheet .ov') && S.data) { e.preventDefault(); desk() && $('#dtop #sq') ? dsFocus() : $('#app [data-act=search]')?.click(); }
  else if (e.key === 'Escape' && $('#ctx')) { e.preventDefault(); ctxClose(); }
  else if (e.key === 'Escape' && $('#sheet .ov')) { e.preventDefault(); $('#sheet .sh .done, #sheet [data-act=sclose]')?.click(); }
});
/* ---------- computer extras: drag to reschedule, right-click menus, calendar previews, taskbar shortcuts ---------- */
// One schedule change without opening the editor, with an Undo on the message.
async function schedPost(body, msg, undo) {
  try {
    const b = { u: S.key, ...body };
    const res = quick(b, previewWrite);
    if (!res.ok) throw new Error(res.error || 'Could not save.');
    render(); buzz();
    toast(msg, undo ? { label: 'Undo', fn: () => schedPost(undo, 'Change undone.') } : null);
  } catch (err) { toast(S.offline || !navigator.onLine ? 'No signal. Nothing was saved.' : err.message); }
}
const itemOf = (r, over = {}) => ({ date: r.from || r.date, thru: r.thru || '', job: r.job, start: r.start, crew: [...r.crew], notes: r.notes || '', ...over });
const multiDay = r => !!(r.thru && r.thru !== (r.from || r.date));
const short = d => fmtDay(d, { weekday: 'short', month: 'short', day: 'numeric' });
function moveRow(r, to) {
  const name = jobById(r.job)?.name || r.job;
  if (multiDay(r)) {  // a multi-day row: shift the whole run, but let them check it first
    const delta = Math.round((fromKey(to) - fromKey(r.date)) / 864e5);
    editor(r); S.ed.from = addDays(r.from || r.date, delta); S.ed.thru = addDays(r.thru, delta);
    S.ed.note = `${esc(name)} runs ${short(r.from || r.date)} to ${short(r.thru)}. Moving it shifts every day by ${Math.abs(delta)} day${Math.abs(delta) === 1 ? '' : 's'}. Check the dates and save.`; return drawEditor();
  }
  schedPost({ action: 'update', row: r.row, expect: { date: r.date, job: r.job }, item: itemOf(r, { date: to }) }, `Moved ${name} to ${short(to)}.`,
    { action: 'update', row: r.row, expect: { date: to, job: r.job }, item: itemOf(r) });
}
function addCrew(r, who) {
  if (r.crew.includes(who)) return toast(`${first(who)} is already on it.`);
  const name = jobById(r.job)?.name || r.job;
  if (multiDay(r)) { editor(r); S.ed.crew.push(who); S.ed.note = `${esc(name)} runs ${short(r.from || r.date)} to ${short(r.thru)}. ${esc(first(who))} will be added to every day. Save to confirm.`; return drawEditor(); }
  schedPost({ action: 'update', row: r.row, expect: { date: r.date, job: r.job }, item: itemOf(r, { crew: [...r.crew, who] }) }, `Added ${first(who)} to ${name}, ${short(r.date)}.`,
    { action: 'update', row: r.row, expect: { date: r.date, job: r.job }, item: itemOf(r) });
}
function dupRow(r, d) {
  let nd = addDays(d, 1); while ([0, 6].includes(fromKey(nd).getDay())) nd = addDays(nd, 1);
  schedPost({ action: 'add', item: itemOf(r, { date: nd, thru: '' }) }, `Copied ${jobById(r.job)?.name || r.job} to ${short(nd)}.`);
}
// Computer calendar: a day's full list in a pop-up, and days trimmed to what fits with a "+ more" count.
function daySheet(d) {
  hovHide();
  showSheet(`<div class="ov" data-act="close"><div class="sheet dsheet" role="dialog" aria-modal="true" aria-label="${fmtDay(d, { weekday: 'long', month: 'long', day: 'numeric' })}">
    <div class="sh"><h2>${fmtDay(d, { weekday: 'long', month: 'long', day: 'numeric' })}</h2><button class="done" data-act="close">Done</button></div>
    ${daySection(d, rowsOn(d))}${canEdit() ? `<button class="btn go" data-act="edadd">${PLUS}Add to this day</button>` : ''}</div></div>`);
}
function calFit() {
  if (!desk() || S.tab !== 'cal') return;
  const cal = $('.calw .cal');
  if (cal) { const top = cal.getBoundingClientRect().top + scrollY; const h = Math.max(560, innerHeight - top - 14); cal.style.height = h + 'px';
    const side = $('.calw > .day'); if (side) side.style.maxHeight = cal.style.height; }
  document.querySelectorAll('.cd .cn').forEach(cn => {
    cn.querySelector('.cmore')?.remove(); const chips = [...cn.children]; chips.forEach(c => { c.hidden = false; });
    const cell = cn.closest('.cd'); let shown = chips.length;
    while (shown > 0 && cell.scrollHeight > cell.clientHeight + 1) { chips[--shown].hidden = true; if (shown < chips.length && !cn.querySelector('.cmore')) cn.insertAdjacentHTML('beforeend', '<small class="cmore"></small>'); const m = cn.querySelector('.cmore'); if (m) m.textContent = `+${chips.length - shown} more`; }
  });
}
addEventListener('resize', () => { clearTimeout(calFit.t); calFit.t = setTimeout(calFit, 120); });
function deskAfter() {
  ctxClose(); hovHide(); calFit();
  if (!desk() || !canEdit() || S.tab !== 'cal' || S.job) return;
  const board = $('main.board'); if (!board) return;
  board.querySelectorAll('.as[data-edrow]').forEach(b => { const r = JSON.parse(b.dataset.edrow); if (r.job) b.draggable = true; });
  document.querySelectorAll('.cal .cd[data-day] .cn i[data-cj]').forEach(c => { c.draggable = true; c.title = 'Drag to another day'; });
  board.insertAdjacentHTML('beforebegin', `<div class="w cstrip"><span>Drag a job to another day, or drag a name onto a job</span>${(S.data?.crew || []).map(c => `<span class="chip dc" draggable="true" data-dragcrew="${esc(c.name)}"><i class="av" style="background:${avColor(c.name)}">${esc(first(c.name)[0] || '')}</i>${esc(first(c.name))}</span>`).join('')}</div>`);
}
const dropClear = () => document.querySelectorAll('.dropok').forEach(x => x.classList.remove('dropok'));
document.addEventListener('dragstart', e => {
  let row = e.target.closest?.('.board .as[data-edrow]'), chip = e.target.closest?.('[data-dragcrew]'), mc = e.target.closest?.('.cal .cn i[data-cj]');
  const mr = mc && rowsOn(mc.closest('[data-day]').dataset.day).find(x => x.job === mc.dataset.cj);
  if (mr) { row = mc; S.drag = { kind: 'row', r: mr }; }
  else if (row) S.drag = { kind: 'row', r: JSON.parse(row.dataset.edrow) }; else if (chip) S.drag = { kind: 'crew', who: chip.dataset.dragcrew }; else return;
  e.dataTransfer.effectAllowed = row ? 'move' : 'copy'; e.dataTransfer.setData('text/plain', S.drag.kind); (row || chip).classList.add('dragging'); ctxClose(); hovHide();
});
document.addEventListener('dragover', e => {
  const d = S.drag; if (!d) return; let tgt = null;
  if (d.kind === 'row') { const day = e.target.closest('.board .day[data-date], .cal .cd[data-day]'), dd = day && (day.dataset.date || day.dataset.day); if (day && dd !== d.r.date && !rowsOn(dd).some(x => !x.job)) tgt = day; }
  else { const as = e.target.closest('.board .as[data-edrow]'); if (as && JSON.parse(as.dataset.edrow).job) tgt = as; }
  if (!tgt) { dropClear(); return; }
  e.preventDefault(); e.dataTransfer.dropEffect = d.kind === 'row' ? 'move' : 'copy';
  if (!tgt.classList.contains('dropok')) { dropClear(); tgt.classList.add('dropok'); }
});
document.addEventListener('drop', e => {
  const d = S.drag, tgt = $('.dropok'); if (!d || !tgt) return; e.preventDefault(); dropClear(); S.drag = null;
  if (d.kind === 'row') moveRow(d.r, tgt.dataset.date || tgt.dataset.day); else addCrew(JSON.parse(tgt.dataset.edrow), d.who);
});
document.addEventListener('dragend', () => { S.drag = null; dropClear(); document.querySelectorAll('.dragging').forEach(x => x.classList.remove('dragging')); });

// Right-click menus on jobs and schedule rows
function ctxClose() { $('#ctx')?.remove(); S.ctx = null; }
document.addEventListener('contextmenu', e => {
  if (!desk()) { if (lpFired && Date.now() - lpFired < 900 || e.target.closest?.(LP_SEL)) e.preventDefault(); return; }  // phone: press-and-hold has its own menu
  ctxOpen(e);
});
function ctxOpen(e) {
  if (!S.data || S.dEdit || viewOnly()) return;
  if (ctxOther(e)) return;  // people, bids, GCs and contacts have their own menus
  const el = e.target.closest('[data-edrow], .card[data-vt], .jl[data-job], .jrow[data-job], .lg[data-job], .as[data-job], [data-cj], .jhd, tr[data-lsheet^="job|"]');
  if (!el) return ctxClose();
  let job = null, r = null;
  if (el.dataset.edrow) { r = JSON.parse(el.dataset.edrow); job = r.job; }
  else if (el.dataset.cj) { job = el.dataset.cj; const d = el.closest('[data-day]')?.dataset.day; r = d ? rowsOn(d).find(x => x.job === job) : null; }
  else if (el.classList.contains('jhd')) job = S.job;
  else if (el.dataset.lsheet) job = el.dataset.lsheet.split('|')[1];
  else { job = el.dataset.vt || el.dataset.job; const d = el.dataset.date || el.closest('[data-date]')?.dataset.date; r = d ? rowsOn(d).find(x => x.job === job) : null; }
  const j = jobById(job); if (!j && !r) return ctxClose();
  e.preventDefault(); ctxClose(); S.ctx = { job, r };
  const it = (act, icon, label) => `<button role="menuitem" data-ctx="${act}">${icon}${label}</button>`;
  const items = [j && it('open', INFO, 'Open job'), canEdit() && r && it('edrow', PENCIL, 'Edit schedule'), canEdit() && j && it('edjob', PENCIL, 'Edit job info'),
    j?.address && '<hr>', j?.address && it('nav', NAV, 'Navigate'), j?.address && it('copy', PIN, 'Copy address'),
    canEdit() && r?.job && '<hr>', canEdit() && r?.job && it('dup', PLUS, `Copy to the next workday`),
    j && '<hr>', j && it('rcpt', RCPT, 'Add a receipt'), j && canEdit() && it('hours', CLOCK, 'Add hours'), j && it('pin', STAR_I, jPins().includes(job) ? 'Unpin' : 'Pin to top')].filter(Boolean).join('');
  document.body.insertAdjacentHTML('beforeend', `<div id="ctx" class="ctx" role="menu">${j ? `<div class="ctt">${jdot(job)}${esc(j.name)}</div>` : ''}${items}</div>`);
  ctxPlace(e);
}
function ctxPlace(e) {  // next to the pointer; on a phone, a little above the finger so it isn't hidden under it
  const m = $('#ctx'); if (!m) return; const w = m.offsetWidth, h = m.offsetHeight, y = e.lp ? e.clientY - 24 : e.clientY;
  m.style.left = Math.max(8, Math.min(e.clientX - (e.lp ? w / 2 : 0), innerWidth - w - 8)) + 'px'; m.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
  if (e.lp) m.classList.add('lpm');
}
document.addEventListener('click', e => {
  const b = e.target.closest('#ctx [data-ctx]'); if (!b) { if (!e.target.closest('#ctx')) ctxClose(); return; }
  e.stopPropagation(); const { job, r, run } = S.ctx || {}, j = jobById(job), a = b.dataset.ctx; ctxClose();
  if (a === 'open') openJob(job);
  else if (a === 'edrow') editor(r);
  else if (a === 'edjob') jobForm(j);
  else if (a === 'nav') open(mapsUrl(j.address), '_blank', 'noopener');
  else if (a === 'copy') navigator.clipboard?.writeText(cleanAddr(j.address)).then(() => toast('Address copied.'), () => toast('Could not copy.'));
  else if (a === 'dup') dupRow(r, r.date);
  else if (a === 'rcpt') rcptForm({ job });
  else if (a === 'hours') { S.lsheet = 'job|' + job; hoursForm(); S.hf.back = null; S.lsheet = null; }
  else if (a === 'pin') jPinToggle(job);
  else if (run) run(a);
}, true);
// Right-click on a person, a bid, a GC or a contact: the few things you'd do next, without opening it first.
function ctxShow(e, title, items, run) {
  e.preventDefault(); ctxClose(); S.ctx = { run };
  const it = ([act, icon, label]) => act === '-' ? '<hr>' : `<button role="menuitem" data-ctx="${act}">${icon}${label}</button>`;
  document.body.insertAdjacentHTML('beforeend', `<div id="ctx" class="ctx" role="menu"><div class="ctt">${title}</div>${items.filter(Boolean).map(it).join('')}</div>`);
  ctxPlace(e);
}
function sxRun(x, id, extra = {}) {  // run a Sales button's action from a menu, as if it were clicked
  const b = document.createElement('button'); b.hidden = true; b.dataset.sx = x; if (id) b.dataset.id = id; Object.assign(b.dataset, extra);
  document.body.append(b); b.click(); b.remove();
}
function ctxOther(e) {
  const el = e.target.closest('[data-tsp], [data-tsfix], [data-sx="bid"][data-id], [data-sx="person"][data-id], [data-sx="co"][data-id]'); if (!el) return false;
  const d = el.dataset;
  if (d.tsp || d.tsfix) {
    const who = d.tsp || d.tsfix.split('|')[0], p = (S.data.crew || []).find(c => c.name === who); if (!p || !canEdit()) return false;
    ctxShow(e, `<i class="av" style="background:${avColor(who)}">${esc(who[0])}</i>${esc(who)}`, [['ts', PENCIL, 'Timesheet'], ['hours', CLOCK, `Add hours for ${esc(first(who))}`]],
      a => { if (a === 'ts') { S.ts = null; timesheet(who, mondayOf(today())); } else { S.lsheet = 'who|' + who; hoursForm(); S.hf.back = null; S.lsheet = null; } });
    return true;
  }
  if (d.sx === 'bid') {
    const b = bidBy(d.id); if (!b) return false; const st = b.stage === 'new' ? 'new' : bStat(b), dup = st === 'new' && sameProject(b);
    ctxShow(e, esc(b.name), [['open', INFO, 'Open bid'],
      st === 'new' && ['-'], st === 'new' && (dup ? ['merge', CHECK_I, 'Add to that bid'] : ['bidit', CHECK_I, 'Bid it']), st === 'new' && ['pass', X_I, 'Pass'],
      st === 'bid' && ['-'], st === 'bid' && ['sent', MAIL_I, 'Mark sent'], st === 'bid' && ['nb_gc', X_I, "GC isn't bidding it"], st === 'bid' && ['nb_we', X_I, "We're not bidding it"], st === 'bid' && ['nb_del', TRASH, 'Delete it'],
      st === 'won' && !b.job && ['-'], st === 'won' && !b.job && ['mkjob', PLUS, 'Make it a job'], b.job && ['openjob', INFO, 'Open the job']],
      a => { if (a === 'open') sxRun('bid', b.id); else if (a === 'openjob') sxRun('openjob', b.job); else if (a === 'sent' || a === 'mkjob' || a.startsWith('nb_')) { SAV.bid = b.id; sxRun(a === 'sent' ? 'sendall' : a); } else sxRun(a, b.id); });
    return true;
  }
  if (d.sx === 'person') {
    const p = pBy(d.id); if (!p) return false;
    ctxShow(e, esc(p.name), [['open', INFO, 'Open'], p.phone && ['-'], p.phone && ['call', CALL_I, `Call ${esc(p.phone)}`], p.email && ['mail', MAIL_I, 'Email'], (p.phone || p.email) && ['copy', PIN, 'Copy phone and email']],
      a => { if (a === 'open') sxRun('person', p.id); else if (a === 'call') location.href = 'tel:' + p.phone.replace(/[^\d+]/g, ''); else if (a === 'mail') location.href = 'mailto:' + p.email;
        else navigator.clipboard?.writeText([p.name, p.phone, p.email].filter(Boolean).join('\n')).then(() => toast('Copied.'), () => toast('Could not copy.')); });
    return true;
  }
  const c = coBy(d.id); if (!c) return false;
  ctxShow(e, esc(c.name), [['open', INFO, 'Open'], ['badd', PLUS, `New bid to ${esc(c.name)}`], ['padd', PLUS, 'Add a contact']],
    a => { if (a === 'open') sxRun('co', c.id); else if (a === 'badd') sxRun('badd', null, { co: c.id }); else { SAV.co = c.id; sxRun('padd', null, { co: c.id }); } });
  return true;
}
addEventListener('scroll', () => { ctxClose(); hovHide(); }, { passive: true }); addEventListener('resize', ctxClose); addEventListener('blur', ctxClose);

// Calendar: hover a day to see who's where without clicking
let hovT = 0;
function hovHide() { clearTimeout(hovT); $('#hov')?.remove(); }
document.addEventListener('mouseover', e => {
  if (!desk() || S.drag) return;
  const cell = e.target.closest('.cd[data-day]');
  if (!cell) { if (!e.target.closest('#hov')) hovHide(); return; }
  if ($('#hov')?.dataset.day === cell.dataset.day) return;
  if (S.tab === 'cal' && cell.dataset.day === S.sel && $('.calw > .day')) return hovHide();  // the side panel already shows it
  hovHide(); const d = cell.dataset.day, rows = rowsOn(d); if (!rows.length) return;
  hovT = setTimeout(() => {
    const off = rows.find(r => !r.job);
    const body = off ? `<p class="hn">${esc(off.notes || 'Day off')}</p>` : rows.map(r => { const j = jobById(r.job), w = j && wxFor(j, d);
      return `<div class="hr"><span class="ht">${time12(r.start)}</span><div><b>${jdot(r.job)}${esc(j?.name || r.job)}</b><div class="hc">${esc(r.crew.map(first).join(', '))}${w ? ` · ${w.hi}° · ${w.pop}%` : ''}</div>${r.notes ? `<p class="hn">${esc(r.notes)}</p>` : ''}</div></div>`; }).join('');
    document.body.insertAdjacentHTML('beforeend', `<div id="hov" class="hov" data-day="${d}"><div class="hh">${fmtDay(d, { weekday: 'long', month: 'short', day: 'numeric' })}</div>${body}</div>`);
    const h = $('#hov'), rc = cell.getBoundingClientRect(), w = h.offsetWidth, ht = h.offsetHeight;
    const x = rc.right + 10 + w < innerWidth ? rc.right + 10 : rc.left - w - 10;
    h.style.left = Math.max(8, x) + 'px'; h.style.top = Math.max(8, Math.min(rc.top, innerHeight - ht - 8)) + 'px';
  }, 280);
});

/* ---------- feel, round 2: things that make the app easier to drive (computer first; the phone only gets long-press and buzz) ---------- */
// Recently viewed: the last jobs, bids, GCs and people you opened, shown in the search box before you type (computer).
const recentKey = () => dKey('recent', 'all');
function recentAdd(k, id) { if (!desk() || !id || !S.me) return; const l = (store.get(recentKey()) || []).filter(x => !(x[0] === k && x[1] === id)); l.unshift([k, id]); store.set(recentKey(), l.slice(0, 8)); }
function recentItems() {
  return (store.get(recentKey()) || []).map(([k, id]) => {
    if (k === 'job') { const j = jobById(id); return j && { icon: 'job', c: jobColor(id), t: esc(j.name), s: esc([j.id, j.gc, city(j.address)].filter(Boolean).join(' · ')), act: `data-sjob="${esc(id)}"` }; }
    if (!salesOn()) return null;
    if (k === 'bid') { const b = bidBy(id); return b && { icon: 'bid', t: esc(b.name), s: esc(['Bid', STAT_L[bStat(b)] || '', gcNames(b)].filter(Boolean).join(' · ')), act: `data-srec="bid|${esc(id)}"` }; }
    if (k === 'co') { const c = coBy(id); return c && { icon: 'co', t: esc(c.name), s: esc(['GC', c.city].filter(Boolean).join(' · ')), act: `data-srec="co|${esc(id)}"` }; }
    if (k === 'per') { const p = pBy(id); return p && { icon: 'person', t: esc(p.name), s: esc([p.role, coBy(p.co)?.name].filter(Boolean).join(' · ') || 'Contact'), act: `data-srec="person|${esc(id)}"` }; }
    return null;
  }).filter(Boolean);
}
const recentHTML = () => { const l = desk() ? recentItems() : []; if (!l.length) return '';
  const ic = x => x.icon === 'bid' ? BID_I : x.icon === 'co' ? PPL_I : SR_ICONS[x.icon];
  return `<div class="sec">Recently viewed</div><div class="card sres">${l.map(x => `<button class="sx" ${x.act}><span class="si"${x.c ? ` style="--jc:${x.c}"` : ''}>${ic(x)}</span><span class="st2"><b>${x.t}</b><small>${x.s}</small></span></button>`).join('')}</div>`; };

// Helpful empty spots on a computer: what goes there, and the button that adds one.
function dNone(txt, btn, cls = '') {
  if (!desk()) return null;
  return `<div class="dnone ${cls}"><p>${txt}</p>${btn ? `<button class="btn go dnb" ${btn[0]}>${btn[2] ?? PLUS}${btn[1]}</button>` : ''}</div>`;
}

// Dates you can type in plain words (computer): "tue", "tomorrow", "next fri", "12/18", "dec 18", "+3". The calendar button still opens the picker.
const DOW = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const CAL_I = I('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', 17);
const prettyDay = k => k ? fmtDay(k, { weekday: 'short', month: 'short', day: 'numeric', year: k.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' }) : '';
function parseDay(s, o = {}) {
  s = String(s || '').trim().toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' '); if (!s) return '';
  const t = today(), past = !!(o.max && o.max <= t), ok = k => { const d = fromKey(k); return !isNaN(d) && keyOf(d) === k ? k : null; };
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return ok(s);
  if (/^(today|tod|now)$/.test(s)) return t;
  if (/^(tomorrow|tmrw?|tom)$/.test(s)) return addDays(t, 1);
  if (/^(yesterday|yday|yest)$/.test(s)) return addDays(t, -1);
  let m = s.match(/^(?:in )?([+-]?\d+) ?(d|day|days|w|wk|week|weeks)?( ago)?$/);
  if (m && (m[1][0] === '+' || m[1][0] === '-' || m[2] || /^in /.test(s))) { const n = +m[1] * (/^w/.test(m[2] || '') ? 7 : 1) * (m[3] ? -1 : 1); return addDays(t, n); }
  m = s.match(/^(next |last |this )?([a-z]{3})[a-z]*$/);
  if (m && DOW.includes(m[2])) {
    const want = DOW.indexOf(m[2]), now = fromKey(t).getDay();
    if (m[1] === 'last ' || (!m[1] && past)) { let back = (now - want + 7) % 7; if (m[1] === 'last ' && !back) back = 7; return addDays(t, -back); }
    const fwd = (want - now + 7) % 7; return addDays(t, m[1] === 'next ' ? fwd || 7 : fwd);
  }
  const yr = (mo, d, y) => {
    if (y != null) { y = +y; if (y < 100) y += 2000; return ok(`${y}-${pad(mo)}-${pad(d)}`); }
    const y0 = +t.slice(0, 4), c = [y0 - 1, y0, y0 + 1].map(Y => ok(`${Y}-${pad(mo)}-${pad(d)}`)).filter(Boolean);
    if (!c.length) return null;
    if (past) return c.filter(k => k <= t).pop() || c[0];  // a receipt date: the last time that day came around
    return c.reduce((a, k) => Math.abs(fromKey(k) - fromKey(t)) < Math.abs(fromKey(a) - fromKey(t)) ? k : a);  // otherwise the nearest one
  };
  m = s.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?$/); if (m) return yr(+m[1], +m[2], m[3]);
  m = s.match(/^([a-z]{3})[a-z]* (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/); if (m && MON.includes(m[1])) return yr(MON.indexOf(m[1]) + 1, +m[2], m[3]);
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3})[a-z]*(?: (\d{4}))?$/); if (m && MON.includes(m[2])) return yr(MON.indexOf(m[2]) + 1, +m[1], m[3]);
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?$/);
  if (m) { const d = +m[1], [Y, M] = t.split('-').map(Number), at = mo => { const x = new Date(Y, mo, d); return x.getDate() === d ? keyOf(x) : null; };  // just a day: this month, or the last/next one that has it
    let k = at(M - 1); if (past && (!k || k > t)) k = at(M - 2); else if (!past && (!k || k < addDays(t, -14))) k = at(M) || k; return k; }
  return null;
}
function dtEnhance(inp) {
  if (inp.dataset.dtx || !inp.isConnected) return; inp.dataset.dtx = '1';
  const w = document.createElement('span'); w.className = 'dtx';
  w.innerHTML = `<input type="text" class="dtxi" autocomplete="off" spellcheck="false" placeholder="${inp.placeholder ? esc(inp.placeholder) : 'Type a day, like tue or 12/18'}" title="Type a date in plain words: today, tue, next fri, 12/18, dec 18, +3. Up and down arrows move a day."><button type="button" class="dtpk" tabindex="-1" aria-label="Pick a date" title="Pick a date">${CAL_I}</button>`;
  inp.before(w); w.append(inp); inp.classList.add('dnat'); inp.tabIndex = -1;
  const tx = w.querySelector('.dtxi'); tx.value = prettyDay(inp.value); if (inp.disabled) tx.disabled = true;
  const set = k => {
    if (k === inp.value) { tx.value = prettyDay(k); w.classList.remove('bad'); return; }
    if (k && ((inp.min && k < inp.min) || (inp.max && k > inp.max))) { w.classList.add('bad'); toast(inp.max && k > inp.max ? `That's after ${prettyDay(inp.max)}. Pick an earlier day.` : `That's before ${prettyDay(inp.min)}. Pick a later day.`); return; }
    inp.value = k; tx.value = prettyDay(k); w.classList.remove('bad');
    inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const commit = () => { if (fold(tx.value) === fold(prettyDay(inp.value))) return true; const k = parseDay(tx.value, { max: inp.max, min: inp.min });
    if (k === null) { w.classList.add('bad'); toast('Try a day like tue, tomorrow, 12/18 or dec 18.'); return false; } set(k); return true; };
  tx.addEventListener('keydown', e => {
    if (e.key === 'Enter') { if (!commit()) { e.preventDefault(); e.stopPropagation(); } }
    else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) { e.preventDefault(); const base = parseDay(tx.value, { max: inp.max }) || inp.value || today(); set(addDays(base, e.key === 'ArrowUp' ? 1 : -1)); tx.select(); }
    else if (e.key === 'Escape' && fold(tx.value) !== fold(prettyDay(inp.value))) { e.preventDefault(); e.stopPropagation(); tx.value = prettyDay(inp.value); w.classList.remove('bad'); }
  });
  tx.addEventListener('blur', () => { if (tx.isConnected) commit(); });
  tx.addEventListener('focus', () => setTimeout(() => tx.select(), 0));
  tx.addEventListener('input', () => w.classList.remove('bad'));
  inp.addEventListener('change', () => { if (tx.isConnected && document.activeElement !== tx) tx.value = prettyDay(inp.value); });
  w.querySelector('.dtpk').addEventListener('click', e => { e.preventDefault(); try { inp.showPicker(); } catch { inp.focus(); } });
}
const dtScan = root => { if (desk()) (root.querySelectorAll ? root : document).querySelectorAll('input[type=date]:not([data-dtx])').forEach(dtEnhance); };
new MutationObserver(ms => { if (!desk()) return; for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('input[type=date]')) dtEnhance(n); else if (n.querySelector('input[type=date]')) dtScan(n); } })
  .observe(document.body, { childList: true, subtree: true });

// Instant saves: the change shows (and the form closes) right away, then goes to the sheet in the background, one at a time
// and in order. If the sheet says no, or the signal drops, the screen goes back to how it was and says what didn't save.
const WQ = [];
function quick(body, pv) {
  if (viewOnly()) throw new Error(VIEW_MSG);
  if (__PREVIEW__ || DEMO) return pv(body);
  if (S.offline || !navigator.onLine) throw new Error('No signal. Nothing was saved, try again when you have service.');
  const snap = JSON.stringify(S.data), res = pv(body); if (!res?.ok) return res;
  WQ.push({ body, snap }); store.set('data', S.data); wPump(); return res;
}
async function wPump() {
  if (S.wBusy) return; S.wBusy = true; let net = false, failed = false; tsvShow();
  try {
    while (WQ.length) {
      const it = WQ[0]; let r;
      try { r = await postT(it.body, 25000); } catch { r = { ok: false, error: "No signal. That change didn't save." }; net = true; }
      if (!r.ok) { failed = true; S.data = JSON.parse(it.snap); WQ.length = 0; store.set('data', S.data); render(); toast(r.error || "That change didn't save. Try again."); break; }
      WQ.shift();
    }
  } finally { S.wBusy = false; }
  if (!(failed && net)) load();
}
const wBusy = () => !!(S.wBusy || WQ.length);

// Remember your place per page: page tabs and the job list filter stay as you left them.
const PTAB_KEEP = k => k !== 'job';
function ptabKeep() { store.set('ptab', Object.fromEntries(Object.entries(PTAB).filter(([k]) => PTAB_KEEP(k)))); }

// Drag to reorder: pinned jobs (in the job list) and the Quick actions on the home page.
// Computer sidebar: drag the buttons to put them in your own order (Field and Admin each keep their own buttons).
const navGrp = b => isSalesTab(b.dataset.tab) ? 's' : 'f';
function navOrder(nav) {
  const bs = [...nav.querySelectorAll(':scope > button[data-tab]')];
  bs.forEach(b => { if (desk() && !viewOnly()) b.draggable = true; else b.removeAttribute('draggable'); });
  if (!desk()) return;
  const o = store.get(dKey('navord', 'all')); if (!Array.isArray(o)) return;
  for (const g of ['f', 's']) { const mine = bs.filter(b => navGrp(b) === g); if (mine.length < 2) continue;
    const sorted = mine.slice().sort((a, b) => { const x = o.indexOf(a.dataset.tab), y = o.indexOf(b.dataset.tab); return (x < 0 ? 99 : x) - (y < 0 ? 99 : y); });
    let at = mine[0].previousElementSibling; for (const b of sorted) { at ? at.after(b) : nav.prepend(b); at = b; } }
}
function qOrder(list) { const o = store.get(dKey('dqord', 'all')); if (!Array.isArray(o)) return list; return list.slice().sort((a, b) => { const x = o.indexOf(a[0]), y = o.indexOf(b[0]); return (x < 0 ? 99 : x) - (y < 0 ? 99 : y); }); }
let rDrag = null;
document.addEventListener('dragstart', e => {
  if (S.dEdit || !desk()) return;
  const el = e.target.closest?.('.jrow.jpinned, .dq[data-act], #tabs > button[data-tab]'); if (!el) return;
  rDrag = el; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', el.dataset.job || el.dataset.act || el.dataset.tab);
  setTimeout(() => el.classList.add('rdrag')); hovHide(); ctxClose();
});
document.addEventListener('dragover', e => {
  if (!rDrag) return; const nv = !!rDrag.dataset.tab, sel = nv ? '#tabs > button[data-tab]' : rDrag.classList.contains('dq') ? '.dq[data-act]' : '.jrow.jpinned', box = rDrag.parentElement;
  const over = e.target.closest?.(sel); if (!over && !e.target.closest?.('.dqg, .jrows, #tabs')) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (!over || over === rDrag || over.parentElement !== box || nv && navGrp(over) !== navGrp(rDrag)) return;
  const r = over.getBoundingClientRect(), grid = rDrag.classList.contains('dq'), after = grid ? (e.clientY > r.bottom - 4 || (e.clientY >= r.top && e.clientX > r.left + r.width / 2)) : e.clientY > r.top + r.height / 2;
  const ref = after ? over.nextElementSibling : over; if (ref === rDrag || ref === rDrag.nextElementSibling && !after) return;
  rFlip(box, () => box.insertBefore(rDrag, ref));
});
document.addEventListener('drop', e => { if (rDrag) e.preventDefault(); });
document.addEventListener('dragend', () => {
  if (!rDrag) return; const el = rDrag, box = el.parentElement; rDrag = null; el.classList.remove('rdrag');
  if (el.dataset.tab) { const was = store.get(dKey('navord', 'all')), now = [...box.querySelectorAll(':scope > button[data-tab]')].map(b => b.dataset.tab); if (now.join() === (was || []).join()) return; store.set(dKey('navord', 'all'), now);
    toast('Sidebar reordered.', { label: 'Undo', fn: () => { store.set(dKey('navord', 'all'), was || null); prefsChanged(); location.reload(); } }); }
  else if (el.classList.contains('dq')) { store.set(dKey('dqord', 'all'), [...box.querySelectorAll('.dq[data-act]')].map(b => b.dataset.act)); }
  else { const was = jPins(), now = [...box.querySelectorAll('.jrow.jpinned')].map(b => b.dataset.job); if (now.join() === was.join()) return;
    store.set(dKey('jpins', 'all'), [...now, ...was.filter(id => !now.includes(id))]); toast('Pinned jobs reordered.', { label: 'Undo', fn: () => { store.set(dKey('jpins', 'all'), was); prefsChanged(); if ($('.jlist')) $('.jlist').innerHTML = deskList(); } }); }
  prefsChanged(); buzz();
});
function rFlip(box, change) {
  const els = [...box.children], r0 = new Map(els.map(x => [x, x.getBoundingClientRect()])); change(); if (!motionOK.matches) return;
  els.forEach(x => { if (x === rDrag) return; const a = r0.get(x), b = x.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
    if (dx || dy) x.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' }); });
}

// The sidebar's right edge: drag to make it wider or narrower (drag it far left to fold it to icons). Double-click resets.
let sRs = null;
const SIDE_MIN = 196, SIDE_MAX = 340;
function sideW(px) { const v = px ? Math.round(Math.max(SIDE_MIN, Math.min(SIDE_MAX, px))) : null; document.documentElement.style.setProperty('--sidew', v ? v + 'px' : ''); return v; }
sideW(store.get('sidew'));
document.addEventListener('pointerdown', e => { const h = e.target.closest?.('.sgrab'); if (!h || !desk()) return; e.preventDefault(); h.setPointerCapture(e.pointerId); sRs = { h, x0: e.clientX, slim: document.documentElement.classList.contains('slim') }; h.classList.add('on'); document.body.classList.add('dresizing'); });
document.addEventListener('pointermove', e => {
  if (!sRs) return; const x = e.clientX;
  if (x < 140) { if (!document.documentElement.classList.contains('slim')) { setSlim(true); store.set('slim', true); } return; }
  if (document.documentElement.classList.contains('slim')) { setSlim(false); store.set('slim', false); }
  sRs.w = sideW(x); calFit();
});
document.addEventListener('pointerup', () => { if (!sRs) return; const { h, w } = sRs; sRs = null; h.classList.remove('on'); document.body.classList.remove('dresizing'); if (w) { store.set('sidew', w); prefsChanged(); } calFit(); });
document.addEventListener('dblclick', e => { if (!e.target.closest?.('.sgrab')) return; store.set('sidew', null); sideW(null); setSlim(false); store.set('slim', false); prefsChanged(); calFit(); });

// Phone: press and hold a job, a schedule card or a person for the same menu a right-click gives on a computer.
let lp = null, lpFired = 0;
const LP_SEL = '[data-edrow], .card[data-vt], .jl[data-job], .lg[data-job], .as[data-job], [data-cj], tr[data-lsheet^="job|"], [data-tsp], [data-sx="bid"][data-id], [data-sx="person"][data-id], [data-sx="co"][data-id]';
document.addEventListener('touchstart', e => {
  if (desk() || !S.data || e.touches.length !== 1) return; const el = e.target.closest?.(LP_SEL); if (!el || e.target.closest('input, textarea, select, a[href], #ctx')) return;
  const t = e.touches[0]; clearTimeout(lp?.t);
  lp = { el, x: t.clientX, y: t.clientY, t: setTimeout(() => {
    const ev = { target: el, clientX: lp.x, clientY: lp.y, preventDefault() {}, lp: true };
    ctxOpen(ev); if ($('#ctx')) { lpFired = Date.now(); buzz(); el.classList.remove('press'); }
    lp = null; }, 480) };
}, { passive: true });
document.addEventListener('touchmove', e => { if (!lp) return; const t = e.touches[0]; if (Math.hypot(t.clientX - lp.x, t.clientY - lp.y) > 9) { clearTimeout(lp.t); lp = null; } }, { passive: true });
['touchend', 'touchcancel'].forEach(t => document.addEventListener(t, e => { if (lp) { clearTimeout(lp.t); lp = null; } if (Date.now() - lpFired < 700 && t === 'touchend') e.preventDefault(); }, { passive: false }));
document.addEventListener('click', e => { if (Date.now() - lpFired < 700 && !e.target.closest('#ctx')) { e.preventDefault(); e.stopPropagation(); } }, true);

// Taskbar shortcuts open the app with ?go=…
let GO = new URLSearchParams(location.search).get('go'), DAYQ = new URLSearchParams(location.search).get('day');
// The Android app calls this when a widget day is tapped while the hub is already open.
window.crewOpenDay = d => { DAYQ = d; goShortcut(); };
window.crewGo = g => { GO = g; goShortcut(); };
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.go === 'clock') window.crewGo('clock'); });
function goShortcut() {
  if (DAYQ && S.data && S.me && !S.splashHold) {  // a tap on a home screen widget day
    const d = DAYQ; DAYQ = null; history.replaceState(null, '', location.pathname + (S.key && !DEMO ? '?u=' + encodeURIComponent(S.key) : ''));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    S.job = null;
    if (d === today() || d === addDays(today(), 1)) S.tab = 'today'; else { S.tab = 'cal'; S.month = d.slice(0, 8) + '01'; S.sel = d; }
    render('tab'); scrollTo(0, 0); return;
  }
  if (!GO || !S.data || !S.me || S.splashHold) return; const g = GO; GO = null;
  history.replaceState(null, '', location.pathname);
  if (g === 'receipt') return rcptForm({ job: '' });
  if (g === 'clock') {  // the Sign in / Sign out button on the home screen widget
    S.tab = 'today'; S.job = null; render('tab'); scrollTo(0, 0);
    const open = myOpen();
    if (open) { S.outArm = open.job; clearTimeout(S.outArmT); S.outArmT = setTimeout(() => { S.outArm = null; render(); }, 8000); return render(); }
    if (!rules().ot && weekSoFar(S.me) >= 39.99) return;  // 40 hrs reached: Today says why
    S.sf = null; return signSheet('in', (mineOn(today()).find(x => x.job) || {}).job || '');
  }
  if (g === 'newjob' && canEdit()) { S.tab = 'jobs'; render('tab'); return jobForm(null); }
  if (['week', 'cal', 'jobs', 'today'].includes(g) || g === 'newjob') { S.tab = g === 'newjob' ? 'jobs' : g; S.job = null; render('tab'); }
}
// Opening a job adds a history step, so the phone's own back button or swipe closes it.
function openJob(id) { recentAdd('job', id); if (desk()) return deskOpen(id); S.listY = scrollY; S.job = id; navPush('job'); scrollTo(0, 0); render('push'); }
function closeJob() { S.job = null; render('pop'); scrollTo(0, S.listY || 0); parallax(); }
/* Android back button (Riley, 2026-12-09). The app's WebView steps back through browser history, so tab changes, job pages and pop-ups each add
   an entry and TRAIL remembers what each one undoes. Back closes the top pop-up or page (one level at a time), then the job, then returns to the
   tab before. Tapping Today clears the trail, so on Today with nothing open, back leaves the app as before. Entries left over from things
   closed with their own buttons are skipped. */
function navPush(k) { TRAIL.push(k); history.pushState({ cn: TRAIL.length }, ''); }
function navHome() { if (!TRAIL.length) return; const n = TRAIL.length; TRAIL.length = 0; navIgnore = 1; history.go(-n); }
function navDrop(k) { if (TRAIL[TRAIL.length - 1] !== k) return; TRAIL.pop(); navIgnore = 1; history.back(); }
function openTop() { return $('#sheet .ov:not(.out)'); }
addEventListener('popstate', () => {
  if (navIgnore) { navIgnore = 0; return; }
  if (!TRAIL.length) { if (S.job) closeJobAnimated(); else if (openTop()) closeSheet(); return; }
  const k = TRAIL.pop(), skip = () => TRAIL.length && history.back();
  if (k === 'sheet') {
    if (!openTop()) return skip();
    ($('#sheet .ov:not(.out) .pgh .back') || $('#sheet .ov:not(.out) .sh .done') || $('#sheet .ov:not(.out) [data-act=sclose]') || { click: () => closeSheet() }).click();
    if (openTop()) navPush('sheet');  // stepped back to the page underneath
    return;
  }
  if (openTop()) { leavePages(); if (openTop()) closeSheet(true); }
  if (k === 'job') return S.job ? closeJobAnimated() : skip();
  if (Array.isArray(k)) { if (k[1] === S.tab && !S.job) return skip(); S.tab = k[1]; S.job = null; scrollTo(0, 0); render('tab'); }
});
function navTab(to) { if (to === 'today') navHome(); else if (to !== S.tab || S.job) navPush(['tab', S.tab]); }
function render2() {
  document.documentElement.classList.toggle('vo', viewOnly());
  // The Week tab is now part of Calendar (the week shows under the month): old links and shortcuts land there.
  if (S.tab === 'week') { S.tab = 'cal'; S.sel = S.week === mondayOf(today()) ? today() : S.week; S.month = S.sel.slice(0, 8) + '01'; }
  if (S.key && !S.bad && !S.offline && !S.data) return skeletonScreen();
  if (!S.key || S.bad || !S.me || !S.data) return linkScreen();
  $('#tabs').hidden = false;
  if (isSalesTab(S.tab) !== (side() === 'sales')) S.tab = side() === 'sales' ? 'bids' : 'today';
  sideBar();
  if (desk() && S.tab === 'jobs') { document.querySelectorAll('#tabs button').forEach(b => b.toggleAttribute('aria-current', b.dataset.tab === 'jobs')); return deskJobs(); }
  document.querySelectorAll('#tabs button[data-tab]').forEach(b => b.toggleAttribute('aria-current', false));
  document.querySelectorAll('#tabs button[data-tab]:not([hidden])').forEach((b, i) => { b.toggleAttribute('aria-current', false); if (b.dataset.tab === S.tab) { b.setAttribute('aria-current', 'page'); $('#tabs').style.setProperty('--ti', i); $('#tabs').style.setProperty('--tg', i >= 2 && $('#tabs .tplus') ? '100%' : '0px'); } });
  if (S.job) jobScreen(); else if (S.tab === 'week') weekScreen(); else if (S.tab === 'jobs') jobsScreen(); else if (S.tab === 'cal') calScreen(); else if (S.tab === 'labor' && canEdit()) laborScreen(); else if (S.tab === 'ts' && canEdit()) tsScreen(); else if (isSalesTab(S.tab)) salesScreen(); else todayScreen();
  salesChrome();
}
document.addEventListener('click', e => {
  const b = e.target.closest('button, .ov, tr[data-hrow], tr[data-tsw], tr[data-lsheet], tr[data-tsp], tr[data-payweek], tr[data-tsweek]'); if (!b) return; const d = b.dataset;
  if (b.classList.contains('ov') && e.target !== b) return;
  if (d.act === 'sclose') { closeSheet(); S.sAll = null; return; }
  if (d.ptab) { const k = d.ptab.split('|')[0]; PTAB[k] = d.ptab.split('|')[1]; buzz(); if (PTAB_KEEP(k)) ptabKeep();
    document.querySelectorAll(`[data-ptab^="${k}|"]`).forEach(x => x.setAttribute('aria-selected', x === b));
    document.querySelectorAll(`[data-ptp^="${k}|"]`).forEach(x => { x.hidden = x.dataset.ptp !== d.ptab; if (!x.hidden) { x.querySelectorAll('.rv').forEach(e => e.classList.remove('rv')); dIn(x); } });
    return; }
  if (d.jf) { S.jf = d.jf; store.set('jf', d.jf); $('.jlist').innerHTML = deskList(); return; }

  if (d.accentSet) { buzz(); store.set('accent', d.accentSet); applyAccent(d.accentSet); document.querySelectorAll('[data-accent-set]').forEach(x => x.setAttribute('aria-pressed', x === b)); return; }
  if (d.themeSet) { buzz(); store.set('theme', d.themeSet === 'auto' ? null : d.themeSet); applyTheme(d.themeSet); document.querySelectorAll('[data-theme-set]').forEach(x => x.setAttribute('aria-pressed', x === b)); return; }
  if (d.sq !== undefined) { S.sq = d.sq; $('#sq').value = d.sq; return drawResults(); }
  if (d.sall) { S.sAll = d.sall; return drawResults(); }
  if (d.srec) return searchGo(() => { const [k, id] = d.srec.split('|'); if (side() !== 'sales') setSide('sales'); sxRun(k, id); });
  if (d.sjob) return searchGo(() => { if (S.job !== d.sjob) { S.tab = 'jobs'; openJob(d.sjob); } else render();
    // Products jump to their scope line, receipts to the receipts section.
    const line = d.sline !== undefined ? jobById(d.sjob)?.scope?.[+d.sline] : null;
    if (line || d.srcpt) setTimeout(() => {
      const el = line ? [...document.querySelectorAll('#app .st')].find(x => [line.scope, line.product].filter(Boolean).every(t => x.textContent.includes(t))) : $('#app .rcl');
      if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); glow(el, 250); }
    }, 380); });
  if (d.sday) return searchGo(() => { S.job = null; S.tab = 'cal'; S.month = d.sday.slice(0, 8) + '01'; S.sel = d.sday; render('tab'); scrollTo(0, 0); });
  if (d.sperson) return searchGo(() => { S.job = null; S.tab = 'week'; const nx = (S.data.schedule || []).filter(r => r.job && r.date >= today() && r.crew.includes(d.sperson)).sort((a, b) => a.date.localeCompare(b.date))[0];
    S.week = mondayOf(nx ? nx.date : today()); render('tab'); scrollTo(0, 0); });
  if (d.act === 'fclose') { const k = S.form?.kind; S.form = null; S.nlAfter = null; if ((k === 'veh' || k === 'svc') && S.vw && vehBy(S.vw)) return vehDetail(S.vw); if (k === 'veh' && S.vlist) { S.vlist = false; return vehSheet(); } closeSheet(); return; }
  if (d.clock) { const [op, jb] = d.clock.split('|'); return clock(op, jb); }
  if (d.csign !== undefined) { S.sf = null; return signSheet('in', d.csign); }
  if (d.act === 'cswitch') { S.sf = null; return signSheet('switch'); }
  if (d.pickjob) { if (S.sf.job !== d.pickjob) { S.sf.sub = ''; S.sf.wt = ''; S.sf.st = ''; } S.sf.job = d.pickjob; const one = subsOf(d.pickjob); if (one.length === 1) S.sf.sub = one[0]; signSheet(S.sf.mode); if (d.pickjob === 'NEW') $('[data-snew]')?.focus(); return; }
  if (d.pickwt && S.sf) { S.sf.wt = d.pickwt; return signSheet(S.sf.mode); }
  if (d.pickst && S.sf) { S.sf.st = d.pickst; return signSheet(S.sf.mode); }
  if (d.picksub !== undefined && S.sf) { S.sf.sub = d.picksub; return signSheet(S.sf.mode); }
  if (d.act === 'sclose2') { S.sf = null; return closeSheet(); }
  if (d.act === 'cnow') { S.sf.at = ''; return signSheet(S.sf.mode); }
  if (d.nlmatch) { S.nl = null; return nlSheet(d.nlmatch); }
  if (d.act === 'nlclose') { S.nl = null; return closeSheet(); }
  if (d.nlpick && S.nl) return nlMatch(S.nl.name, d.nlpick);
  if (d.act === 'nlnew' && S.nl) { S.nlAfter = S.nl.name; const nm = S.nl.name; S.nl = null; jobForm(null); S.form.v.name = nm; S.form.v.status = 'In Progress'; S.form.v.id = nextJobId(); return drawForm(); }
  if (d.act === 'csave') { const f = S.sf; if (!f?.job) return; f.busy = true; signSheet(f.mode); return clock('in', f.job, f.note.trim(), f.at && f.at < nowHM() ? f.at : '', f.job === 'NEW' ? String(f.newName || '').trim() : f.sub, needWT(f.job) ? f.wt : '', f.st || stDef(f.job)).finally(() => { if (S.sf) { S.sf.busy = false; signSheet(S.sf.mode); } }); }
  if (d.hrow) { if (!$('#sheet .ov') || !S.lsheet) S.lsheet = null; const e = hoursAll().find(x => x.row === +d.hrow); return e && canEdit() ? hoursForm(e) : undefined; }
  if (d.tsfix) { const i = d.tsfix.lastIndexOf('|'); S.ts = { jump: true }; return timesheet(d.tsfix.slice(0, i), mondayOf(d.tsfix.slice(i + 1))); }
  if (d.tsp) { const R = lRange(), ds = (S.data.hours || []).filter(e => e.who === d.tsp && inL(e.date, R)).map(e => e.date).sort(); S.ts = null; return timesheet(d.tsp, mondayOf(ds.length ? ds[ds.length - 1] : today())); }
  if (d.lsheet) { const i = d.lsheet.indexOf('|'); return laborList(d.lsheet.slice(0, i), d.lsheet.slice(i + 1)); }
  if (d.payweek) return payReport(d.payweek);
  if (d.hwt && S.hf) { S.hf.v.wt = d.hwt; S.hf.err = ''; return drawHours(); }
  if (d.htype && S.hf) { S.hf.v.type = d.htype; const j = jobById(S.hf.v.job); S.hf.v.rate = String(d.htype === 'PW' ? (j?.pw?.rate ?? S.hf.v.rate) : ((S.data.pay || {})[S.hf.v.who] ?? S.hf.v.rate)); return drawHours(); }
  if (d.rfot && S.rf) { S.rf.ot = d.rfot === '1' ? 'true' : 'false'; return ratesForm(); }
  if (d.rfsal && S.rf) { const a = S.rf.salary, i = a.indexOf(d.rfsal); i < 0 ? a.push(d.rfsal) : a.splice(i, 1); return ratesForm(); }
  if (d.hadd) { S.hdate = d.hadd; const r = hoursForm(null); S.hdate = null; return r; }
  if (d.act === 'tsclose') { S.lsheet = null; S.ts = null; closeSheet(); if (S.tab === 'ts') { S.tab = S.tsPrev && S.tsPrev !== 'ts' ? S.tsPrev : 'today'; render('tab'); } return; }
  if (d.act === 'tsrev') return setReview(S.ts.w, S.ts.who, !reviewed(S.ts.w, S.ts.who));
  if (d.tlcopy) return tlCopy(d.tlcopy);
  if (d.act === 'tsfixln') { S.ts.jump = true; return timesheet(); }
  if (d.act === 'tspdf') { S.fromTs = true; return payReport(S.ts.w); }
  if (d.act === 'tsback') { S.fromTs = false; return timesheet(); }
  if (d.tsweek) { S.ts = null; return timesheet(null, d.tsweek); }
  if (d.tladd) return tlAdd(d.tladd);
  if (d.tldel) return tlDelete(d.tldel);
  if (d.tsw !== undefined) { if (!d.tsw) { S.ts.who = null; return tsWeek(); } return timesheet(d.tsw); }
  if (d.act === 'tsprev' || d.act === 'tsnext') return timesheet(null, addDays(S.ts.w, d.act === 'tsprev' ? -7 : 7));
  if (d.act === 'tsnow') return timesheet(null, mondayOf(today()));
  if (d.act === 'tsopen') { S.ts = null; return timesheet(); }
  if (d.act === 'ptome') { S.pt = null; S.ptBack = false; return ptoSheet(S.me); }
  if (d.act === 'ptadmin') return ptoAdmin();
  if (d.act === 'ptback') return ptoAdmin();
  if (d.act === 'ptclose') { S.pt = null; S.ptBack = false; return closeSheet(); }
  if (d.act === 'ptask' || d.act === 'ptadd') { Object.assign(S.pt, { ask: d.act === 'ptask', add: d.act === 'ptadd', err: '', from: d.act === 'ptadd' ? today() : addDays(today(), 1), to: '' }); return ptoSheet(S.pt.who); }
  if (d.act === 'ptcancelform') { Object.assign(S.pt, { ask: false, add: false, err: '' }); return ptoSheet(S.pt.who); }
  if (d.act === 'ptsend') return ptoSend();
  if (d.act === 'ptsetsave') { const P = S.pt, v = +String(P.setv).replace(/[^\d.]/g, ''); if (!(v >= 0)) return; P.busy = true; ptoSheet(P.who);
    return ptoPost({ op: 'setbal', who: P.who, hours: v }, `${first(P.who)}'s balance is ${hrsH(v)}.`).then(() => { P.setv = ''; }).catch(err => toast(err.message)).finally(() => { P.busy = false; ptoSheet(P.who); render(); }); }
  if (d.ptwho) { S.pt = null; return ptoSheet(d.ptwho); }
  if (d.ptok) return ptoDecide(d.ptok, 'approve');
  if (d.ptno) return ptoDecide(d.ptno, 'deny');
  if (d.ptdel) { const P = S.pt; if (P.del !== d.ptdel) { P.del = d.ptdel; clearTimeout(P.dt); P.dt = setTimeout(() => { if (S.pt === P && P.del === d.ptdel) { P.del = null; ptoSheet(P.who); } }, 3000); return ptoSheet(P.who); } return ptoDecide(d.ptdel, canEdit() ? 'delete' : 'cancel'); }
  if (d.act === 'hadd') { if (!$('#sheet .ov')) S.lsheet = null; return hoursForm(null); }
  if (d.act === 'hclose') { const back = S.hf?.back; S.hf = null; return backTo(back); }
  if (d.act === 'hsave') return hoursSave(false);
  if (d.act === 'hdel') { if (S.hf.del) return hoursSave(true); S.hf.del = true; return drawHours(); }
  if (d.act === 'lclose') { S.lsheet = null; return closeSheet(); }
  if (d.act === 'lrates') { S.rf = null; return ratesForm(); }
  if (d.act === 'rclose') { S.rf = null; return closeSheet(); }
  if (d.act === 'rsave') return ratesSave();
  if (d.act === 'pprint') {  // the PDF is saved under the document title, so name it for the week
    const t = document.title; document.title = S.payTitle || t;
    addEventListener('afterprint', () => { document.title = t; }, { once: true });
    return window.print();
  }
  if (d.act === 'lprev' || d.act === 'lnext' || d.act === 'lnow') {
    if (lper() === 'week') S.lweek = d.act === 'lnow' ? mondayOf(today()) : addDays(lRange().a, d.act === 'lprev' ? -7 : 7);
    else { const f = fromKey(lRange().a); if (d.act === 'lnow') S.lmonth = today().slice(0, 8) + '01'; else { f.setMonth(f.getMonth() + (d.act === 'lprev' ? -1 : 1)); S.lmonth = keyOf(f); } }
    return render(d.act === 'lprev' ? 'prev' : d.act === 'lnext' ? 'next' : 'tab'); }
  if (d.lper) { if (d.lper === lper()) return; buzz(); const was = lRange(); store.set('lper', d.lper);  // keep looking at the same stretch of time
    if (d.lper === 'month') S.lmonth = was.a.slice(0, 8) + '01';
    else S.lweek = was.cur ? mondayOf(today()) : mondayOf(was.a) < was.a ? addDays(mondayOf(was.a), 7) : was.a;
    return render('tab'); }
  if (d.sidx !== undefined && jobById(S.job)) return scopeForm(jobById(S.job), +d.sidx);  // tap a scope line to edit it
  if (d.veh) { S.vAll = false; return vehDetail(d.veh); }
  if (d.svc) return svcForm((S.data.service || []).find(s => s.row === +d.svc) || {});
  if (d.act === 'vehopen') return vehSheet();
  if (d.act === 'vclose') { S.vw = null; S.vAll = false; return closeSheet(); }
  if (d.act === 'vback') return vehSheet();
  if (d.act === 'vall') { S.vAll = true; return vehDetail(S.vw); }
  if (d.act === 'vadd') { S.vlist = true; return vehForm(null); }
  if (d.act === 'vedit') return vehForm(vehBy(S.vw));
  if (d.act === 'svcadd') return vehList().length ? svcForm({}) : vehSheet();
  if (d.rrow) return rcptForm((canEdit() ? S.data.receipts : S.data.myReceipts).find(r => r.row === +d.rrow));
  if (d.rpnew) { const [jb, dt] = d.rpnew.split('|'); return rpNew(jb, dt); }
  if (d.rpview) { const [jb, dt] = d.rpview.split('|'); S.rpBack = !!d.rpback; if (d.rpback) { S.rpOpen = jb; if (d.rpby) S.rpOpenBy = d.rpby; } return rpView(jb, dt); }
  if (d.rpnav) { const [k, n] = d.rpnav.split('|'); buzz();
    if (k === 'w') S.rpW = addDays(S.rpW || sundayOf(today()), 7 * n);
    else { const f = fromKey(S.rpM || today().slice(0, 8) + '01'); f.setMonth(f.getMonth() + +n); S.rpM = keyOf(f).slice(0, 8) + '01'; }
    return reportsAll(); }
  if (S.rp && d.rpcrew) { S.rp.err = ''; const c = S.rp.crew, n = d.rpcrew; S.rp.crew = c.includes(n) ? c.filter(x => x !== n) : [...c, n]; return drawRp(); }
  if (S.rp && d.rpst) { S.rp.err = ''; const [i, s] = d.rpst.split('|'); S.rp.scope[i] = s; if (!s) delete S.rp.scope[i]; return drawRp(); }
  if (S.rp && d.rpiss) { S.rp.err = ''; const c = S.rp.issues, n = d.rpiss; S.rp.issues = c.includes(n) ? c.filter(x => x !== n) : [...c, n]; return drawRp(); }
  if (d.act === 'rpclose') { S.rp = null; S.rpd = null; return closeSheet(); }
  if (S.rpd && d.rptab) { S.rpd.cur = d.rptab; S.rp = S.rpd.by[d.rptab]; S.rp.err = ''; drawRp(); $('#sheet .sheet')?.scrollTo(0, 0); return; }
  if (d.act === 'rpsend') return rpSend();
  if (d.act === 'pinedit') { S.pinDraft = null; return pinEditor(); }
  if (d.act === 'pinclose') { S.pinDraft = null; return closeSheet(); }
  if (d.act === 'pinsave') return pinSave($('#pinT')?.value);
  if (d.act === 'pindel') return pinSave('');
  if (d.act === 'edclose') { S.ed = null; closeSheet(); if (!d.job) return; }
  if (d.edrow) return editor(JSON.parse(d.edrow));
  if (d.edmode) { S.ed.off = d.edmode === 'off'; S.ed.err = ''; return drawEditor(); }
  if (d.crew && S.ed) { const c = S.ed.crew, i = c.indexOf(d.crew); i < 0 ? c.push(d.crew) : c.splice(i, 1); b.setAttribute('aria-pressed', i < 0); return; }
  if (d.tab) { buzz(); if (desk() && salesOn() && isSalesTab(d.tab) !== (side() === 'sales')) { store.set('tab_' + side(), S.tab); store.set('side', isSalesTab(d.tab) ? 'sales' : 'field'); S.q = ''; }
    const left = leavePages(); if (d.tab === S.tab && !S.job) return left ? undefined : scrollTo({ top: 0, behavior: motionOK.matches ? 'smooth' : 'auto' }); navTab(d.tab); if (d.tab === 'ts') S.tsPrev = S.tab; S.tab = d.tab; S.job = null; scrollTo(0, 0); return render('tab'); }
  if (d.job) return openJobFrom(d.job, b.closest('[data-vt], .jl, .as, .card'));
  if (d.day) { S.sel = d.day; if (d.day.slice(0, 7) !== S.month.slice(0, 7)) S.month = d.day.slice(0, 8) + '01'; return render(); }
  const act = d.act;
  if (act === 'back') { navDrop('job'); closeJobAnimated(); }
  else if (act === 'wprev' || act === 'wnext') { S.sel = addDays(S.sel, act === 'wprev' ? -7 : 7); S.week = mondayOf(S.sel); S.month = S.sel.slice(0, 8) + '01'; render(); }
  else if (act === 'mprev' || act === 'mnext' || act === 'mnow') {
    const f = fromKey(S.month); if (act === 'mnow') S.month = today().slice(0, 8) + '01'; else { f.setMonth(f.getMonth() + (act === 'mprev' ? -1 : 1)); S.month = keyOf(f); }
    S.sel = S.month.slice(0, 7) === today().slice(0, 7) ? today() : S.month; render(act === 'mprev' ? 'prev' : act === 'mnext' ? 'next' : 'tab'); }
  else if (act === 'addmenu') addMenu();
  else if (act === 'addpick') addPick(d.pick);
  else if (act === 'jfclear') { S.jf = 'all'; store.set('jf', 'all'); S.q = ''; const q = $('#q'); if (q) q.value = ''; $('.jlist') ? ($('.jlist').innerHTML = deskList()) : render(); }
  else if (act === 'sqclear') { S.q = ''; render(); $('#sq2, #q')?.focus(); }
  else if (act === 'edadd') editor({ date: S.tab === 'cal' ? S.sel : S.tab === 'week' && S.week > today() ? S.week : today() });
  else if (act === 'edsave') edSave(false);
  else if (act === 'jedit') jobForm(jobById(S.job));
  else if (act === 'jnew') jobForm(null);
  else if (act === 'sadd') scopeForm(jobById(S.job), -1);
  else if (act === 'radd') rcptForm({ job: S.job || '' });
  else if (act === 'pushon') pushSet(true);
  else if (act === 'pushoff') pushSet(false);
  else if (act === 'pushask') { if (pushOK() && (!isIOS || installed())) pushSet(true); else settings(); }
  else if (act === 'slim') { const on = !document.documentElement.classList.contains('slim'); store.set('slim', on); setSlim(on); }
  else if (act === 'toastfn') { const f = toast.fn; toast.fn = null; $('#toast')?.classList.remove('show'); f?.(); }
  else if (act === 'rall') { S.allRcpt = S.job; render(); }
  else if (act === 'fsave') formSave(false);
  else if (act === 'fdel') { if (S.form.del) formSave(true); else { S.form.del = true; drawForm(); } }
  else if (act === 'eddel') { if (S.ed.del) edSave(true); else { S.ed.del = true; drawEditor(); } }
  else if (act === 'settings') settings();
  else if (act === 'crumb') { S.rf = null; leavePages(); render(); }
  else if (act === 'search') desk() ? dsFocus() : searchOpen();
  else if (act === 'dlreset') { store.set(dKey('dlay', b.dataset.pg), null); store.set(dKey('dfr', b.dataset.pg), null); prefsChanged(); render(); }
  else if (act === 'dedit') { S.dEdit = !S.dEdit; render(); }
  else if (act === 'close') { if (S.rpBack && $('#sheet .sheet.rp')) return reportsAll(); S.rpBack = false; closeSheet(); }
  else if (act === 'rpall') { S.rpOpen = S.rpOpenBy = S.rpW = S.rpM = null; reportsAll(); }
  else if (act === 'refresh') { closeSheet(); load(true); }
  else if (act === 'widgets') location.href = APP_HOME + '#widgets';
  else if (act === 'appupd') location.href = APK_URL;
  else if (act === 'getapp') {
    const link = location.origin + location.pathname + '?u=' + encodeURIComponent(S.key);
    const go = () => { toast('Your link is copied. Open the download, install, then paste it in the app.'); setTimeout(() => { location.href = 'app/CrewHub.apk'; }, 600); };
    (navigator.clipboard?.writeText(link) || Promise.reject()).then(go, () => { toast('Copy your link from the text Paul sent, then install.'); setTimeout(() => { location.href = 'app/CrewHub.apk'; }, 1200); });
  }
});
let toastT = 0;
function toast(msg, action) { let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = msg; t.classList.toggle('act', !!action); toast.fn = action?.fn || null;
  if (action) t.insertAdjacentHTML('beforeend', `<button data-act="toastfn">${esc(action.label)}</button>`);
  t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), action ? 7000 : 3200); }
document.addEventListener('input', e => { if (e.target.id === 'q') { S.q = e.target.value; const pos = e.target.selectionStart; if (desk() && $('.jlist')) { $('.jlist').innerHTML = deskList(); return; } jobsScreen(); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); } });
addEventListener('online', () => { if (CQ().length) load(); });
setInterval(() => { if (CQ().length && !document.hidden && navigator.onLine) load(); }, 30e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { S.badge = 0; navigator.clearAppBadge?.().catch(() => {}); load(); } });
// Installed app: check for schedule changes every 5 minutes while it sits in the background, and count them on the taskbar icon.
if (matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)').matches) setInterval(() => { if (document.hidden && S.key) load(); }, 5 * 60e3);
// editor form fields
const edField = e => { const el = e.target.closest('[data-f]'); if (!el || !S.ed) return; const f = el.dataset.f;
  if (f === 'multi') { S.ed.multi = el.checked; if (S.ed.multi && !S.ed.thru) S.ed.thru = addDays(S.ed.from, 4); return drawEditor(); }
  S.ed[f] = el.value; S.ed.del = false; if (S.ed.err) { S.ed.err = ''; } };
document.addEventListener('input', edField); document.addEventListener('change', edField);
document.addEventListener('input', e => { const el = e.target.closest('[data-rpf]'); if (el && S.rp) { S.rp[el.dataset.rpf] = el.value; if (S.rp.err) { S.rp.err = ''; $('.sheet.rp .ferr')?.remove(); } } });
const fField = e => { const el = e.target.closest('[data-ff]'); if (!el || !S.form) return; S.form.v[el.dataset.ff] = el.value; S.form.del = false;
  if (el.dataset.ff === 'status') drawForm();
  if (el.dataset.ff === 'job' && S.form.kind === 'rcpt') { const ss = subsOf(el.value); S.form.v.sub = ss.length === 1 ? ss[0] : ''; drawForm(); }
  if ((el.dataset.ff === 'cat' || el.dataset.ff === 'vehicle') && S.form.kind === 'rcpt' || el.dataset.ff === 'vehicle' && S.form.kind === 'svc') drawForm();
  if (el.dataset.ff === 'card' && S.form.kind === 'rcpt') { S.form.v.cat = el.value === 'Gas card' ? 'Fuel' : S.form.v.cat === 'Fuel' ? 'Materials' : S.form.v.cat; drawForm(); } };
document.addEventListener('input', fField);
const hField = e => { const el = e.target.closest('[data-hf]'); if (!el || !S.hf) return; const k = el.dataset.hf, v = S.hf.v; v[k] = el.value; S.hf.del = false; S.hf.err = '';
  if (k === 'job' || k === 'who') { const r = rateFor(v.who, v.job); v.type = r.type; v.rate = r.rate ? String(r.rate) : v.rate; }
  if (k === 'job') { const ss = subsOf(v.job); v.sub = ss.length === 1 ? ss[0] : ''; v.wt = wtDef(v.job) || (needWT(v.job) ? v.wt : ''); v.st = stDef(v.job); }
  if (e.type === 'change' || k === 'job' || k === 'who') { const pos = el.selectionStart; drawHours(); const n = $(`[data-hf="${k}"]`); if (n && e.type === 'input' && n.setSelectionRange && pos != null) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) {} } } };
document.addEventListener('change', e => { const el = e.target.closest('[data-wrate]'); if (!el || !S.ts) return; const [who, w] = el.dataset.wrate.split('|'); weekRateSet(who, w, el.value); });
document.addEventListener('change', e => { const el = e.target.closest('[data-tl]'); if (!el || !S.ts || S.ts.drawing || !el.isConnected) return; const [k, f] = el.dataset.tl.split('|'); tlSave(k, f, el.value); });
document.addEventListener('input', e => { const el = e.target.closest('[data-pt],[data-ptset]'); if (!el || !S.pt) return; if (el.matches('[data-ptset]')) { const had = S.pt.setv !== ''; S.pt.setv = el.value; if (had !== (el.value !== '')) { const pos = el.selectionStart; ptoSheet(S.pt.who); const n = $('[data-ptset]'); n?.focus(); try { n.setSelectionRange(pos, pos); } catch (x) {} } return; } S.pt[el.dataset.pt] = el.value; if (el.tagName === 'SELECT' || el.type === 'date') { if (el.dataset.pt === 'from' && S.pt.to && S.pt.to < el.value) S.pt.to = ''; ptoSheet(S.pt.who); } });
document.addEventListener('input', e => {
  if (S.nl && e.target.matches('[data-nlq]')) { S.nl.q = e.target.value; const pos = e.target.selectionStart; nlSheet(S.nl.name); const q = $('[data-nlq]'); q.focus(); q.setSelectionRange(pos, pos); return; }
  if (!S.sf) return; if (e.target.matches('[data-snew]')) { S.sf.newName = e.target.value; const ok = e.target.value.trim().length >= 2, b = $('[data-act="csave"]'); if (b) b.disabled = !ok || S.sf.busy; $('.sbn')?.toggleAttribute('hidden', ok); return; }
  if (e.target.matches('[data-sn]')) S.sf.note = e.target.value; else if (e.target.matches('[data-sq2]')) { S.sf.q = e.target.value; const pos = e.target.selectionStart; signSheet(S.sf.mode); const q = $('[data-sq2]'); q.focus(); q.setSelectionRange(pos, pos); } });
document.addEventListener('change', e => { const el = e.target.closest?.('[data-tpick=sign]'); if (!el || !S.sf) return; const t = parseT(el.value); if (!t || t > nowHM() || t < (el.dataset.tmin || '04:00')) { toast(t > nowHM() ? "Can't sign in for a time that hasn't happened yet." : 'Type a time like 7:00 AM or 7a.'); } else S.sf.at = t; signSheet(S.sf.mode); });
document.addEventListener('input', hField); document.addEventListener('change', hField);
document.addEventListener('input', e => { const el = e.target.closest('[data-rf]'); if (!el || !S.rf) return; const [k, key] = el.dataset.rf.split('|'); if (key) S.rf[k][key] = el.value; else S.rf[k] = el.value; S.rf.err = ''; });
document.addEventListener('change', e => { const el = e.target.closest('select[data-rf]'); if (el && S.rf) { S.rf[el.dataset.rf.split('|')[0]] = el.value; } });
document.addEventListener('input', e => { if (e.target.id === 'sq') { S.sq = e.target.value; S.sAll = null; drawResults(); } });
document.addEventListener('keydown', e => { if (e.target.id === 'sq' && e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }); document.addEventListener('change', fField);
/* ---------- pull to refresh (touch phones) ---------- */
const MTN = I('<path d="M3 19L9.5 8l3.5 5.5L15.5 10 21 19z"/>', 22);
document.body.insertAdjacentHTML('beforeend', `<div id="ptr" aria-hidden="true"><div class="pi"><i class="arc"></i>${MTN}</div></div>`);
document.addEventListener('touchstart', () => {}, { passive: true }); // lets :active press feedback work on iPhone
let pull = null;
const ptr = $('#ptr'), ptrAt = (px, rot) => { ptr.style.transform = `translate3d(-50%,${px}px,0)`; ptr.querySelector('.arc').style.transform = `rotate(${rot}deg)`; };
// The scroll-blocking listener is only attached while a pull might be starting (finger down at the very top),
// so normal scrolling never waits on it.
document.addEventListener('touchstart', e => { if (scrollY <= 0 && S.me && !$('#sheet').firstChild && !ptr.classList.contains('spin')) { pull = { y: e.touches[0].clientY, d: 0 }; document.addEventListener('touchmove', onPull, { passive: false }); } }, { passive: true });
function onPull(e) {
  if (!pull) return; const dy = e.touches[0].clientY - pull.y;
  if (dy <= 0 || scrollY > 0) { if (pull.d) { ptrAt(-70, 0); pull.d = 0; return; } pull = null; document.removeEventListener('touchmove', onPull, { passive: false }); return; }
  e.preventDefault(); const was = pull.d >= 64; pull.d = Math.min(120, dy * .5); ptr.classList.add('drag'); ptr.classList.toggle('ready', pull.d >= 64); ptrAt(pull.d - 64, pull.d * 3);
  if (!was && pull.d >= 64) navigator.vibrate?.(8);  // a light tick on Android when it's far enough
}
document.addEventListener('touchend', async () => {
  document.removeEventListener('touchmove', onPull, { passive: false });
  if (!pull) return; const go = pull.d >= 64; pull = null; ptr.classList.remove('drag', 'ready');
  if (!go) return ptrAt(-70, 0);
  ptr.classList.add('spin'); ptrAt(14, 0);
  await Promise.all([load(true), new Promise(r => setTimeout(r, 700))]);
  ptr.classList.remove('spin'); ptrAt(-70, 0);
});
/* ---------- Sales side (office only): bids and GCs ----------
   Riley, 2026-12-10: a CRM side inside Crew Hub, its own side of the app with a Field / Sales switch.
   Follow-ups page was tried and dropped (Riley: unnecessary). Round 2 adds: one project bid to several GCs,
   new invites from email (Bid it / Pass), addenda checklist before Sent, alternates, proposal, GC terms, backlog.
   2026-12-11: real. Saved to the sheet (Bids, GCs, People tabs; proposal lines in a script property) for people with
   Can edit. New invites come from each office person's own Invite reader script (gas/InviteReader.gs), once a day.
   The demo company still uses made-up data from demoSales and saves nothing. */
const SALES_TABS = ['bids', 'ppl', 'cost'], isSalesTab = t => SALES_TABS.includes(t);
const salesOn = () => canEdit() && !!S.data?.bids;
const side = () => salesOn() && store.get('side') === 'sales' ? 'sales' : 'field';
const BID_I = I('<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z"/><path d="M14 3.5V8h4"/><path d="M12.5 11v6.5M14.3 12.3c-.4-.6-1-.9-1.8-.9-1 0-1.8.6-1.8 1.4 0 1.9 3.7 1 3.7 3 0 .8-.8 1.4-1.9 1.4-.8 0-1.5-.3-1.9-1"/>', 24);
const COST_I = I('<path d="M4 19.5h16"/><path d="M6.5 16V11M11 16V6.5M15.5 16v-6M20 16V8.5" />', 24);
const UP_I = I('<path d="M12 15.5V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4.5 14.5v4a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-4"/>', 18);
const PPL_I = I('<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5c.6-3.3 2.8-5 5.5-5s4.9 1.7 5.5 5"/><circle cx="17" cy="9.5" r="2.4"/><path d="M16.2 14.6c2.3-.2 4 1.2 4.4 4.4"/>', 24);
const CALL_I = I('<path d="M5 4.5h3l1.5 4-2 1.3a10 10 0 0 0 4.7 4.7l1.3-2 4 1.5v3a1.5 1.5 0 0 1-1.6 1.5A15 15 0 0 1 3.5 6.1 1.5 1.5 0 0 1 5 4.5z"/>', 18);
const TEXT_I = I('<path d="M4.5 5.5h15v10h-9l-4 3.5v-3.5h-2z"/>', 18);
const MAIL_I = I('<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m4 7 8 6 8-6"/>', 18);
const CHECK_I = I('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 18);
const DOC_I = I('<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z"/><path d="M14 3.5V8h4M9.5 12h5M9.5 15.5h5"/>', 18);
const X_I = I('<path d="M6 6l12 12M18 6 6 18"/>', 16);
const LOST_WHY = ['Price too high', 'GC went with another sub', 'Our GCs didn\'t win it', 'Project on hold'];
const PASS_WHY = ['GC not bidding', 'Not our scope', 'Too far', 'Too busy', 'Too small'];
const STAT_L = { new: 'New invite', bid: 'To price', sent: 'Sent', won: 'Won', lost: 'Lost', pass: 'Passed' };
const SAV = {};  // Sales page state: open bid / company / person, form
const coBy = id => (S.data.cos || []).find(c => c.id === id), pBy = id => (S.data.people || []).find(p => p.id === id), bidBy = id => (S.data.bids || []).find(b => b.id === id);
const bStat = b => b.stage === 'new' ? 'new' : b.stage === 'pass' ? 'pass' : b.to.some(t => t.st === 'won') ? 'won' : b.to.length && b.to.every(t => t.st === 'lost') ? 'lost' : b.to.some(t => t.st === 'sent') ? 'sent' : 'bid';
const sentOn = b => b.to.map(t => t.sent).filter(Boolean).sort()[0] || '';
const wonTo = b => b.to.find(t => t.st === 'won');
const gcNames = b => { const n = b.to.map(t => coBy(t.co)?.name).filter(Boolean); return n.length > 1 ? `${n[0]} + ${n.length - 1} more` : n[0] || 'No GC yet'; };
const bidValue = b => (+b.amount || 0) + (b.alts || []).filter(a => a.ok).reduce((t, a) => t + (+a.amount || 0), 0);
const dueTxt = (d, t) => { if (!d) return 'no date'; const n = dDiff(today(), d), tm = t ? ' ' + t : '';
  return n < 0 ? `${fmtDay(d, { month: 'short', day: 'numeric' })} · passed` : n === 0 ? 'today' + tm : n === 1 ? 'tomorrow' + tm : n < 7 ? fmtDay(d, { weekday: 'long' }) + tm : fmtDay(d, { month: 'short', day: 'numeric' }); };
const dueCls = d => { const n = dDiff(today(), d); return n <= 1 ? 'hot' : n <= 6 ? 'warm' : ''; };
const shortD = d => d ? fmtDay(d, { month: 'short', day: 'numeric' }) : '';
const longD = d => d ? fmtDay(d, { weekday: 'short', month: 'short', day: 'numeric' }) : '';
const agoTxt = d => { const n = dDiff(d, today()); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago'; };
const inits = n => String(n || '').split(/\s+/).filter(w => /^[A-Za-z]/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const sq = (s, ...xs) => !s || xs.some(x => String(x || '').toLowerCase().includes(s));
const yr = () => addDays(today(), -365);
// Win rate: whole projects for the Bids page, each GC's own outcome on a GC page.
const winAll = () => { const d = S.data.bids.filter(b => ['won', 'lost'].includes(bStat(b)) && (b.decided || '') >= yr()), w = d.filter(b => bStat(b) === 'won').length; return { w, n: d.length, pct: d.length ? Math.round(w / d.length * 100) : null }; };
const winCo = id => { const rows = S.data.bids.filter(b => (b.decided || '') >= yr()).flatMap(b => b.to.filter(t => t.co === id && (t.st === 'won' || t.st === 'lost'))), w = rows.filter(t => t.st === 'won').length;
  return { w, n: rows.length, pct: rows.length ? Math.round(w / rows.length * 100) : null }; };
// Checklist before a bid goes out. Bond and insurance only when the invite asks for them.
const chkItems = b => [['addenda', `All addenda read${b.addenda ? ` (${b.addenda})` : ''}`], ['form', 'Bid form filled out'], b.needBond && ['bond', 'Bid bond'], b.needCoi && ['coi', 'Insurance certificate'], ['scope', 'Scope and exclusions checked']].filter(Boolean);
const chkLeft = b => chkItems(b).filter(([k]) => !(b.chk || {})[k]);
const sameProject = b => { const n = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''); return S.data.bids.find(o => o !== b && o.stage !== 'new' && o.stage !== 'pass' && (n(o.name) === n(b.name) || (b.address && n(o.address) === n(b.address)))); };
const backlog = () => S.data.bids.filter(b => bStat(b) === 'won' && !b.done && (!b.job || !jobById(b.job) || jobById(b.job).status === 'Not Started'));

// The switch, top of the page on phones and in the sidebar on computers.
const sideSw = () => `<div class="sidesw" role="group" aria-label="Field or Admin">${[['field', 'Field'], ['sales', 'Admin']].map(([v, l]) => `<button data-side="${v}" aria-pressed="${side() === v}">${l}</button>`).join('')}</div>`;
function salesChrome() {
  if (!salesOn()) { document.querySelectorAll('.sidesw').forEach(x => x.remove()); return; }
  const nav = $('#tabs');
  if (!nav.querySelector('[data-tab=bids]')) nav.querySelector('[data-tab=labor]')?.insertAdjacentHTML('afterend', `<button data-tab="bids">${BID_I}Bids</button><button data-tab="ppl">${PPL_I}GCs</button><button data-tab="cost">${COST_I}Costs</button>`);
  const sales = side() === 'sales';
  nav.querySelectorAll('button[data-tab]').forEach(b => { b.hidden = !desk() && isSalesTab(b.dataset.tab) !== sales; });
  // Computer: Field and Sales sit in one sidebar under two headings, no switch.
  nav.querySelectorAll('.sgl').forEach(x => x.remove());
  if (desk()) { nav.querySelector('[data-tab=today]')?.insertAdjacentHTML('beforebegin', '<div class="sgl">Field</div>'); nav.querySelector('[data-tab=bids]')?.insertAdjacentHTML('beforebegin', '<div class="sgl">Admin</div>'); }
  const nb = nav.querySelector('[data-tab=bids] .nbd'), n = S.data.bids.filter(b => b.stage === 'new').length;
  if (n && !nb) nav.querySelector('[data-tab=bids]').insertAdjacentHTML('beforeend', `<i class="nbd">${n}</i>`); else if (nb) { if (n) nb.textContent = n; else nb.remove(); }
  nav.querySelector('.sidesw')?.remove();
  const top = $('#app .band .top'); if (top && top.querySelector('.logo') && !top.querySelector('.sidesw') && !desk()) top.querySelector('.logo').insertAdjacentHTML('afterend', sideSw());
}
// Tab bar: the + Add slot sits after the second visible tab (after the first when there are only two).
function placePlus(nav) { const pb = nav.querySelector('.tplus'); if (!pb) return; const vis = [...nav.querySelectorAll('button[data-tab]:not([hidden])')], at = vis[vis.length > 2 ? 1 : 0]; if (at && at.nextElementSibling !== pb) at.after(pb); }
function setSide(v) {
  if (v === side()) return; buzz(); leavePages();
  store.set('tab_' + side(), S.tab); store.set('side', v);
  const back = store.get('tab_' + v); S.tab = v === 'sales' ? (isSalesTab(back) ? back : 'bids') : (back && !isSalesTab(back) ? back : 'today');
  S.job = null; S.q = ''; scrollTo(0, 0); render('tab');
}
function salesScreen() { if (S.tab === 'ppl') return pplScreen(); if (S.tab === 'cost') return costsScreen(); return bidsScreen(); }
const sHead = ph => desk() ? dBar(S.tab === 'ppl' ? 'GCs and people' : S.tab === 'cost' ? 'Costs' : 'Bids', { search: ['sq2', ph], acts: `<button class="dbtn pri" data-act="addpick" data-pick="${S.tab === 'ppl' ? 'person' : 'bid'}">${PLUS}${S.tab === 'ppl' ? 'New contact' : 'New bid'}</button>` }) : `<header class="band">${TOPO('bar')}<div class="w"><div class="top">${LOGO}<span class="tbtns"><button class="icb" data-act="settings" aria-label="Settings">${GEAR}</button></span></div>
  <label class="search">${SEARCH}<input id="sq2" type="search" placeholder="${ph}" value="${esc(S.q)}" autocomplete="off"></label></div></header>`;

/* Bids */
// Sent bids: mark the result right from the list. Won with more than one GC asks which one.
const bidQA = b => `<span class="dtb bqa"><button class="fbt lost" data-sx="qlost" data-id="${b.id}">Lost</button><button class="fbt ok" data-sx="qwon" data-id="${b.id}">${CHECK_I}Won</button></span>`;
function bidRow(b) {
  const s = bStat(b), c = city(b.address), right = b.amount ? `<b class="bamt">${money0(bidValue(b) || b.amount)}</b>` : '';
  let line = '';
  if (s === 'bid') { const left = chkLeft(b).length, all = chkItems(b).length; line = `<span class="bdue ${dueCls(b.due)}">Due ${dueTxt(b.due, b.dueTime)}</span>${b.walk && b.walk >= today() ? `<span class="bsm">Walk ${shortD(b.walk)}</span>` : ''}<span class="bsm${left ? '' : ' bwon'}">${left ? `${all - left} of ${all} ready` : 'Ready to send'}</span>`; }
  else if (s === 'sent') { const n = dDiff(sentOn(b), today()); line = `<span class="bsm${n >= 7 ? ' bwarn' : ''}">Sent ${shortD(sentOn(b))} · ${n >= 7 ? `${n} days, no answer` : agoTxt(sentOn(b))}</span>`; }
  else if (s === 'won') line = `<span class="bsm bwon">Won ${shortD(b.decided)} with ${esc(coBy(wonTo(b).co)?.name || '')}${b.job ? ' · Job ' + esc(b.job) : ''}</span>`;
  else if (s === 'pass') line = `<span class="bsm">Passed ${shortD(b.decided)}${b.lostWhy ? ' · ' + esc(b.lostWhy) : ''}</span>`;
  else line = `<span class="bsm">Lost ${shortD(b.decided)}${b.lostWhy ? ' · ' + esc(b.lostWhy) : ''}</span>`;
  return `<button class="jl bl" data-sx="bid" data-id="${b.id}"><div class="n">${esc(b.name)}${b.pw ? '<span class="pill pwp">PW</span>' : ''}</div>
    <div class="m"><span>${esc([gcNames(b), c].filter(Boolean).join(' · '))}</span>${right}</div><div class="bln">${line}</div></button>`;
}
// A new invite from email: a card with Pass / Bid it, or Add to the bid it duplicates.
function inviteCard(b) {
  const dup = sameProject(b), co = coBy(b.to[0]?.co);
  return `<div class="card nib"><button class="nibt" data-sx="bid" data-id="${b.id}"><span class="nibs">${MAIL_I}${esc(co?.name || 'Invite')}${b.gotBy && b.gotBy !== S.me ? ` · ${esc(b.gotBy.split(' ')[0])}'s email` : ''} · ${agoTxt(b.got)}</span><b>${esc(b.name)}${b.pw ? '<span class="pill pwp">PW</span>' : ''}</b>
    <small>${esc([city(b.address), b.due ? 'due ' + dueTxt(b.due, b.dueTime) : ''].filter(Boolean).join(' · '))}</small></button>
    ${dup ? `<p class="nibd">Same project as your bid to ${esc(gcNames(dup))}.</p>` : ''}
    <div class="nibb"><button class="fbt" data-sx="pass" data-id="${b.id}">Pass</button>${dup ? `<button class="fbt ok" data-sx="merge" data-id="${b.id}">${CHECK_I}Add to that bid</button>` : `<button class="fbt ok" data-sx="bidit" data-id="${b.id}">${CHECK_I}Bid it</button>`}</div></div>`;
}
// Computer: each Bids tab is a sortable table; a row opens the bid, New rows keep Pass / Bid it on the row.
/* Click-to-type (computer, editors on the Admin side): click a value and type over it, like a spreadsheet.
   Enter or clicking away saves, Esc puts it back, Tab saves and opens the next one. Every change gets an Undo. */
const ieJobOpts = () => [['', 'Company overhead'], ...costJobs().map(j => [j.id, `${j.id} · ${j.name}`])];
const CHG_ST = ['Approved', 'Pending', 'Rejected'];
const CO_KINDS = ['GC', 'Property manager', 'Owner', 'Homeowner'];
const IE = {};  // kind -> (id, field, typed text) => { undo } or an error message
const ieOn = () => desk() && canEdit() && !viewOnly();
function ie(key, raw, shown, ty = 'text', opts) {
  const blank = '<span class="mu iep">–</span>';
  if (!ieOn()) return shown || '';
  return `<span class="ie ie-${ty}" tabindex="0" title="Click to change" data-ie="${esc(key)}" data-ty="${ty}"${opts ? ` data-o="${esc(opts.map(o => Array.isArray(o) ? o.join('~') : o).join('|'))}"` : ''} data-raw="${esc(raw ?? '')}">${shown || blank}</span>`;
}
let ieCur = null;
function ieOpen(el) {
  if (ieCur && ieCur.el === el) return; if (ieCur) ieCommit();
  const ty = el.dataset.ty, raw = el.dataset.raw, w = el.getBoundingClientRect().width;
  let inp;
  if (ty === 'select') { inp = document.createElement('select'); (el.dataset.o || '').split('|').forEach(o => { const [v, l] = o.split('~'); inp.add(new Option(l ?? v, v, false, v === raw)); }); }
  else if (ty === 'area') { inp = document.createElement('textarea'); inp.rows = 4; inp.value = raw; }
  else { inp = document.createElement('input'); inp.type = ty === 'date' ? 'date' : 'text'; inp.value = raw; inp.autocomplete = 'off'; if (ty === 'money') inp.inputMode = 'decimal'; }
  inp.className = 'iein'; if (ty !== 'area') inp.style.width = Math.max(ty === 'date' ? 150 : 80, Math.min(520, w + 24)) + 'px';
  ieCur = { el, inp, html: el.innerHTML, raw }; el.classList.add('on'); el.replaceChildren(inp); inp.focus(); if (inp.select && ty !== 'select') inp.select();
  inp.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); ieCommit(true); el.focus(); }
    else if (e.key === 'Enter' && !(ty === 'area' && !e.ctrlKey && !e.metaKey)) { e.preventDefault(); const k = el.dataset.ie; ieCommit(); $(`.ie[data-ie="${CSS.escape(k)}"]`)?.focus(); }
    else if (e.key === 'Tab') { e.preventDefault(); const all = [...document.querySelectorAll('.ie')], i = all.indexOf(el), nx = all[i + (e.shiftKey ? -1 : 1)]?.dataset.ie; ieCommit(); const n = nx && $(`.ie[data-ie="${CSS.escape(nx)}"]`); if (n) ieOpen(n); }
  });
  inp.addEventListener('blur', () => setTimeout(() => { if (ieCur && ieCur.inp === inp) ieCommit(); }, 0));
  if (ty === 'select') inp.addEventListener('change', () => { if (ieCur && ieCur.inp === inp) ieCommit(); });
}
function ieCommit(cancel) {
  const c = ieCur; if (!c) return; ieCur = null; c.el.classList.remove('on');
  const v = c.inp.value.trim();
  if (cancel || v === String(c.raw).trim()) { c.el.innerHTML = c.html; return; }
  const [kind, id, f] = c.el.dataset.ie.split('|'), r = IE[kind]?.(id, f, v);
  if (typeof r === 'string') { c.el.innerHTML = c.html; return toast(r); }
  buzz(); if (r?.undo) toast('Saved.', { label: 'Undo', fn: r.undo });
}
document.addEventListener('click', e => {
  const el = e.target.closest?.('.ie');
  if (ieCur && !ieCur.el.contains(e.target)) ieCommit();
  if (!el || el.classList.contains('on') || !ieOn()) return;
  e.preventDefault(); e.stopPropagation(); ieOpen(el);
}, true);
document.addEventListener('keydown', e => {
  const el = e.target.closest?.('.ie'); if (!el || el.classList.contains('on') || !ieOn()) return;
  if (e.key === 'Enter' || e.key === 'F2' || (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)) { e.preventDefault(); e.stopPropagation(); ieOpen(el);
    if (e.key.length === 1 && ieCur?.inp.tagName === 'INPUT') { ieCur.inp.value = e.key; } }
}, true);
// Redraw whatever Admin screen is showing after a quick edit.
const ieRedraw = () => { const bp = $('#sheet .bidp'), cp = $('#sheet .cop'), pp = $('#sheet .perp'); render(); if (bp && SAV.bid) bidPage(SAV.bid); else if (cp && SAV.co) coPage(SAV.co); else if (pp && SAV.p) personPage(SAV.p); else if (S.cjob && $('#sheet .cjp, #pgkeep .cjp')) costJobPage(S.cjob); };
const ieKeep = (o, f, v, save, redraw = ieRedraw) => { const was = o[f]; o[f] = v; save(); redraw(); return { undo: () => { o[f] = was; save(); redraw(); } }; };
const ieMoney = v => { const n = +String(v).replace(/[$,\s]/g, ''); return isFinite(n) ? Math.round(n * 100) / 100 : NaN; };
const ieDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) || v === '' ? v : parseDay(v) || null;
IE.ct = (id, f, v) => { if (!costsReady()) return 'Saving needs the new sheet script.'; const n = ieMoney(v); if (isNaN(n)) return 'Type a dollar amount, like 64500.';
  const cc = (S.data.costCt ||= {}), was = cc[id] || 0, base = n ? Math.max(0, n - chgSum(id)) : 0, put = a => { cc[id] = a; sSave('costct', { id, amount: a }); costRedraw(); };
  put(base); return { undo: () => put(was) }; };
IE.bid = (id, f, v) => { const b = bidBy(id); if (!b) return 'That bid is gone.';
  if (f === 'amount') { const n = ieMoney(v); if (isNaN(n) || n < 0) return 'Type a dollar amount, like 38400.'; v = n; }
  if (f === 'due' || f === 'walk') { const d = ieDate(v); if (d === null) return 'Type a date, like Jan 8.'; v = d; }
  if (f === 'name' && !v) return 'The bid needs a name.';
  return ieKeep(b, f, v, () => sSave('bid', b)); };
IE.alt = (id, f, v) => { const [bid, i] = id.split('~'), b = bidBy(bid), a = b?.alts?.[+i]; if (!a) return 'That alternate is gone.';
  if (f === 'amount') { const n = ieMoney(v); if (isNaN(n)) return 'Type a dollar amount.'; v = n; } else if (!v) return 'The alternate needs a name.';
  return ieKeep(a, f, v, () => sSave('bid', b)); };
IE.co = (id, f, v) => { const c = coBy(id); if (!c) return 'That GC is gone.'; if (f === 'name' && !v) return 'The GC needs a name.';
  if (f === 'pay') { c.terms ||= {}; return ieKeep(c.terms, 'pay', v, () => sSave('co', c)); }
  return ieKeep(c, f, v, () => sSave('co', c)); };
IE.person = (id, f, v) => { const p = pBy(id); if (!p) return 'That contact is gone.'; if (f === 'name' && !v) return 'The contact needs a name.';
  if (f === 'co') v = v ? coFind(v) : '';
  return ieKeep(p, f, v, () => sSave('person', p)); };
IE.cost = (id, f, v) => { if (!costsReady()) return 'Saving needs the new sheet script.'; const c = (S.data.costs || []).find(x => x.id === id); if (!c) return 'That bill is gone.';
  if (f === 'amount') { const n = ieMoney(v); if (isNaN(n) || !n) return 'Type a dollar amount, like 812.40.'; v = n; }
  if (f === 'date') { const d = ieDate(v); if (!d) return 'Type a date, like Dec 12.'; v = d; }
  if (f === 'vendor' && !v) return 'Type who it was from.';
  return ieKeep(c, f, v, () => sSave('cost', c)); };
IE.chg = (id, f, v) => { if (!costsReady()) return 'Saving needs the new sheet script.'; const c = (S.data.chgs || []).find(x => x.id === id); if (!c) return 'That change order is gone.';
  if (f === 'amount') { const n = ieMoney(String(v).replace(/^−/, '-')); if (isNaN(n)) return 'Type the amount. Put a minus in front for a deduct.'; v = n; }
  if (f === 'date') { const d = ieDate(v); if (d === null) return 'Type a date, like Dec 12.'; v = d; }
  return ieKeep(c, f, v, () => sSave('chg', c), costRedraw); };

function bidTable(kind, l) {
  const pw = b => b.pw ? '<span class="pill pwp">PW</span>' : '', nm = b => `${ie(`bid|${b.id}|name`, b.name, `<b>${esc(b.name)}</b>`)}${pw(b)}`, row = (b, c, v) => ({ a: `data-sx="bid" data-id="${b.id}"`, c, v: { name: b.name.toLowerCase(), city: city(b.address), ...v } });
  const price = b => ie(`bid|${b.id}|amount`, b.amount || '', b.amount ? money0(bidValue(b) || b.amount) : '<span class="mu">–</span>', 'money');
  if (kind === 'new') return dTable('bnew', [['got', 'Came in', 'nw'], ['name', 'Project'], ['gc', 'From'], ['city', 'City'], ['due', 'Bid due', 'nw'], ['act', '', 'n', false]], l.map(b => { const dup = sameProject(b), co = coBy(b.to[0]?.co);
    return row(b, { got: `${agoTxt(b.got)}${b.gotBy && b.gotBy !== S.me ? `<small>${esc(b.gotBy.split(' ')[0])}'s email</small>` : ''}`, name: `${nm(b)}${dup ? `<small>Same project as your bid to ${esc(gcNames(dup))}</small>` : ''}`, gc: esc(co?.name || ''), city: esc(city(b.address)),
      due: b.due ? `<span class="bdue ${dueCls(b.due)}">${dueTxt(b.due, b.dueTime)}</span>` : '', act: `<span class="dtb"><button class="fbt" data-sx="pass" data-id="${b.id}">Pass</button>${dup ? `<button class="fbt ok" data-sx="merge" data-id="${b.id}">${CHECK_I}Add to that bid</button>` : `<button class="fbt ok" data-sx="bidit" data-id="${b.id}">${CHECK_I}Bid it</button>`}</span>` },
      { got: b.got || '', gc: co?.name || '', due: b.due || '' }); }), ['got', 'desc'], 'No new invites.');
  if (kind === 'bid') return dTable('bbid', [['due', 'Bid due', 'nw'], ['name', 'Project'], ['gc', 'Bidding to'], ['city', 'City', 'nw'], ['walk', 'Walk-through', 'nw'], ['ready', 'Checklist', 'nw'], ['amt', 'Price', 'n']], l.map(b => { const left = chkLeft(b).length, all = chkItems(b).length;
    return row(b, { due: ie(`bid|${b.id}|due`, b.due || '', b.due ? `<span class="bdue ${dueCls(b.due)}">${dueTxt(b.due, b.dueTime)}</span>` : '<span class="mu">–</span>', 'date'), name: nm(b), gc: esc(gcNames(b)), city: esc(city(b.address)), walk: b.walk ? `${shortD(b.walk)}${b.walk < today() ? '<small>done</small>' : ''}` : '<span class="mu">–</span>',
      ready: left ? `${all - left} of ${all} ready` : '<span class="bwon">Ready to send</span>', amt: price(b) }, { due: b.due || '', gc: gcNames(b), walk: b.walk || '', ready: (all - left) / (all || 1), amt: +b.amount || 0 }); }), ['due', 'asc'], ['Nothing to price right now.', ['data-act="addpick" data-pick="bid"', 'New bid']]);
  if (kind === 'sent') return dTable('bsent', [['sent', 'Sent', 'nw'], ['name', 'Project'], ['gc', 'GCs'], ['city', 'City'], ['wait', 'Waiting', 'nw'], ['amt', 'Price', 'n'], ['res', 'Result', 'n', false]], l.map(b => { const n = dDiff(sentOn(b), today());
    return row(b, { sent: shortD(sentOn(b)), name: nm(b), gc: esc(gcNames(b)), city: esc(city(b.address)), wait: `<span class="bsm${n >= 7 ? ' bwarn' : ''}">${n >= 7 ? `${n} days, no answer` : agoTxt(sentOn(b))}</span>`, amt: price(b), res: bidQA(b) }, { sent: sentOn(b), gc: gcNames(b), wait: n, amt: +b.amount || 0 }); }), ['sent', 'asc'], 'No bids waiting on an answer.');
  if (kind === 'won') return dTable('bwon', [['dec', 'Won', 'nw'], ['name', 'Project'], ['gc', 'GC'], ['city', 'City'], ['job', 'Job', 'nw'], ['amt', 'Value', 'n']], l.map(b => { const g = coBy(wonTo(b)?.co)?.name || '';
    return row(b, { dec: shortD(b.decided), name: nm(b), gc: esc(g), city: esc(city(b.address)), job: b.job ? esc(b.job) : '<span class="mu">Not yet</span>', amt: money0(bidValue(b)) }, { dec: b.decided || '', gc: g, job: b.job || '', amt: bidValue(b) }); }), ['dec', 'desc'], 'No wins yet.');
  return dTable('blost', [['dec', 'Decided', 'nw'], ['name', 'Project'], ['gc', 'GCs'], ['st', 'Result'], ['why', 'Why'], ['amt', 'Our price', 'n']], l.map(b => { const st = bStat(b) === 'pass' ? 'Passed' : 'Lost';
    return row(b, { dec: shortD(b.decided), name: nm(b), gc: esc(gcNames(b)), st, why: b.lostWhy ? esc(b.lostWhy) : '<span class="mu">–</span>', amt: price(b) }, { dec: b.decided || '', gc: gcNames(b), st, why: b.lostWhy || '', amt: +b.amount || 0 }); }), ['dec', 'desc'], 'Nothing lost or passed.');
}
function bidsScreen() {
  const s = S.q.trim().toLowerCase(), all = S.data.bids.filter(b => sq(s, b.name, gcNames(b), b.address, ...b.to.map(t => coBy(t.co)?.name)));
  const by = k => all.filter(b => bStat(b) === k), nu = by('new').sort((a, b) => (b.got || '').localeCompare(a.got || '')), open = by('bid').sort((a, b) => (a.due || '9').localeCompare(b.due || '9')), sent = by('sent').sort((a, b) => sentOn(a).localeCompare(sentOn(b))),
    won = by('won').sort((a, b) => b.decided.localeCompare(a.decided)), lost = [...by('lost'), ...by('pass')].sort((a, b) => (b.decided || '').localeCompare(a.decided || ''));
  const out = sent.reduce((t, b) => t + (+b.amount || 0), 0), wk = open.filter(b => b.due && dDiff(today(), b.due) <= 6).length, ws = winAll(), bl = backlog(), blv = bl.reduce((t, b) => t + bidValue(b), 0);
  const list = (l, empty, k) => desk() ? bidTable(k, l) : l.length ? l.map(b => k === 'sent' ? `<div class="bqw">${bidRow(b)}${bidQA(b)}</div>` : bidRow(b)).join('') : `<p class="empty sempty">${empty}</p>`;
  const sum = `<div class="card ltot bsum"><div class="bsum2"><div><div class="kick">Waiting on an answer</div><b>${money0(out)}</b><small>${sent.length} bid${sent.length === 1 ? '' : 's'} out</small></div>
      <div><div class="kick">Backlog</div><b>${money0(blv)}</b><small>${bl.length} won, not started</small></div></div>
    <div class="bst"><div><b>${open.length}</b><small>to price</small></div><div><b class="${wk ? 'hotn' : ''}">${wk}</b><small>due this week</small></div><div><b>${ws.pct == null ? '–' : ws.pct + '%'}</b><small>won, 12 mo${ws.n ? ` (${ws.w} of ${ws.n})` : ''}</small></div></div></div>`;
  const dk = (l, v, sub, cls = '') => `<div class="dk"><span>${l}</span><b class="${cls}">${v}</b><small>${sub}</small></div>`;
  const dsum = `<section class="dkpi bkpi">${dk('Waiting on an answer', money0(out), `${sent.length} bid${sent.length === 1 ? '' : 's'} out`)}${dk('Backlog', money0(blv), `${bl.length} won, not started`)}${dk('To price', open.length, 'open bids')}${dk('Due this week', wk, 'next 7 days', wk ? 'hotn' : '')}${dk('Win rate', ws.pct == null ? '–' : ws.pct + '%', `last 12 months${ws.n ? ` (${ws.w} of ${ws.n})` : ''}`)}</section>`;
  $('#app').innerHTML = `${sHead('Search bids, GCs, cities')}<main class="w sales">${s ? '' : desk() ? dsum : sum}
    ${ptabs('bids', [nu.length && ['new', 'New', `<p class="hint nih">From your bid invite emails. Bid it or pass.</p>${desk() ? bidTable('new', nu) : nu.map(inviteCard).join('')}`, nu.length], ['bid', 'To price', list(open, 'Nothing to price.', 'bid'), open.length], ['sent', 'Sent', list(sent, 'No bids waiting on an answer.', 'sent'), sent.length], ['won', 'Won', list(won, 'No wins yet.', 'won'), desk() && won.length], ['lost', 'Lost', list(lost, 'Nothing lost or passed.', 'lost'), desk() && lost.length]])}</main>`;
}
function bidPage(id) {
  const b = bidBy(id); if (!b) return closeSheet(); SAV.bid = id; recentAdd('bid', id);
  const s = bStat(b), left = chkLeft(b), w = wonTo(b), back = SAV.from === 'co' || SAV.from === 'p';
  const K = f => `bid|${id}|${f}`, E = ieOn();
  const kv = E ? [['Bid due', `${ie(K('due'), b.due || '', b.due ? longD(b.due) : '', 'date')} ${ie(K('dueTime'), b.dueTime || '', b.dueTime ? esc(b.dueTime) : '<span class="mu iep">time</span>')}`],
    ['Walk-through', `${ie(K('walk'), b.walk || '', b.walk ? longD(b.walk) : '', 'date')} ${ie(K('walkNote'), b.walkNote || '', b.walkNote ? esc(b.walkNote) : '<span class="mu iep">time or note</span>')}`],
    ['Address', `${ie(K('address'), b.address || '', esc(b.address || ''))}${b.address ? ` <a class="kvmap" href="https://maps.google.com/?q=${encodeURIComponent(b.address)}" target="_blank" rel="noopener">Map</a>` : ''}`], ['Type', ie(K('type'), b.type || '', esc(b.type || ''))],
    ['Wage', b.pw ? 'Prevailing wage' : ''], ['Plans', `${b.plans ? `<a href="${esc(b.plans)}" target="_blank" rel="noopener">Open plans</a> ` : ''}${ie(K('plans'), b.plans || '', `<span class="mu iep">${b.plans ? 'change link' : 'paste a link'}</span>`)}`], ['Invite', b.gotBy && b.gotBy !== S.me ? `In ${esc(b.gotBy.split(' ')[0])}'s email · ${shortD(b.got)}` : b.mail ? `<a href="${esc(b.mail)}" target="_blank" rel="noopener">Open the email</a> · ${shortD(b.got)}` : '']].filter(x => x[1])
  : [['Bid due', b.due ? `${longD(b.due)}${b.dueTime ? ' · ' + esc(b.dueTime) : ''}` : ''], ['Walk-through', b.walk ? longD(b.walk) + (b.walkNote ? ' · ' + esc(b.walkNote) : '') : ''],
    ['Address', b.address ? `<a href="https://maps.google.com/?q=${encodeURIComponent(b.address)}" target="_blank" rel="noopener">${esc(b.address)}</a>` : ''], ['Type', esc(b.type || '')], ['Wage', b.pw ? 'Prevailing wage' : ''],
    ['Plans', b.plans ? `<a href="${esc(b.plans)}" target="_blank" rel="noopener">Open plans</a>` : ''], ['Invite', b.gotBy && b.gotBy !== S.me ? `In ${esc(b.gotBy.split(' ')[0])}'s email · ${shortD(b.got)}` : b.mail ? `<a href="${esc(b.mail)}" target="_blank" rel="noopener">Open the email</a> · ${shortD(b.got)}` : '']].filter(x => x[1]);
  // Status band: what this bid needs next.
  let band = '';
  if (s === 'new') band = `<div class="bsb"><span><b>New invite</b><small>Came in by email ${agoTxt(b.got)}</small></span><span class="bsbb"><button class="fbt" data-sx="nobid">Not bidding</button><button class="fbt ok" data-sx="${sameProject(b) ? 'merge' : 'bidit'}" data-id="${id}">${CHECK_I}${sameProject(b) ? 'Add to bid' : 'Bid it'}</button></span></div>`;
  else if (s === 'bid') band = `<div class="bsb"><span><b>To price</b><small>Due ${dueTxt(b.due, b.dueTime)}</small></span><span class="bsbb"><button class="fbt" data-sx="nobid">Not bidding</button><button class="fbt ok${left.length ? ' dim' : ''}" data-sx="sendall">Mark sent</button></span></div>`;
  else if (s === 'sent') band = `<div class="bsb"><span><b>Sent ${shortD(sentOn(b))}</b><small>${dDiff(sentOn(b), today()) >= 7 ? `${dDiff(sentOn(b), today())} days, no answer` : 'Waiting on the GC'}</small></span><span class="bsbb"><button class="fbt" data-sx="lostall">We lost it</button></span></div>`;
  else if (s === 'won') band = `<div class="bsb won"><span><b>Won with ${esc(coBy(w.co)?.name || '')}</b><small>${shortD(b.decided)}</small></span></div>${b.job && jobById(b.job) ? `<button class="btn bjob" data-sx="openjob" data-id="${esc(b.job)}">${BRIEF}Open job ${esc(b.job)}</button>`
    : `<div class="card bmk"><b>Make it a job?</b><p>Adds ${esc(b.name)} to Jobs with ${esc(coBy(w.co)?.name || 'the GC')}, the address, wage and site contact filled in. It shows under Coming up until you schedule it.</p><button class="btn go" data-sx="mkjob">${BRIEF}Make it a job</button></div>`}`;
  else { const why = s === 'pass' ? PASS_WHY : LOST_WHY;
    band = `<div class="bsb lost"><span><b>${s === 'pass' ? 'Passed' : 'Lost'}</b><small>${shortD(b.decided)}</small></span><span class="bsbb"><button class="fbt" data-sx="reopen">Reopen</button></span></div>
      <div class="card blost"><div class="kick">${s === 'pass' ? 'Why we passed' : 'Why we lost it'}</div><div class="chips">${why.map(x => `<button class="chip${b.lostWhy === x ? ' on' : ''}" data-sx="lwhy" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>${b.lowBid ? `<p class="sub">Low bid was ${money0(b.lowBid)}${b.amount ? ` (${Math.round((b.amount - b.lowBid) / b.lowBid * 100)}% under ours)` : ''}</p>` : ''}</div>`; }
  const gcRow = (t, i) => { const c = coBy(t.co), p = pBy(t.contact), st = t.st;
    return `<div class="gcr"><button class="plm" data-sx="co" data-id="${t.co}"><span class="coi" style="--cc:${avColor(c?.name || '')}">${esc(inits(c?.name))}</span><span><b>${esc(c?.name || 'GC')}</b><small>${esc([p?.name, st === 'sent' && t.sent ? 'sent ' + shortD(t.sent) : st === 'bid' ? 'not sent' : ''].filter(Boolean).join(' · '))}</small></span></button>
      ${st === 'won' ? '<span class="pill on">Won</span>' : st === 'lost' ? '<span class="pill">Lost</span>' : s === 'sent' ? `<button class="pbtn" data-sx="gcwon" data-i="${i}">Won</button>` : s === 'bid' || s === 'new' ? `${b.to.length > 1 ? `<button class="icb3" data-sx="gcdel" data-i="${i}" aria-label="Take ${esc(c?.name || 'GC')} off">${X_I}</button>` : ''}` : ''}</div>`; };
  const alts = (b.alts || []).map((a, i) => `<div class="altr">${E ? `<span class="altn ied">${ie(`alt|${id}~${i}|name`, a.name, `<span>${esc(a.name)}</span>`)}${ie(`alt|${id}~${i}|amount`, a.amount, `<b>+${money0(a.amount)}</b>`, 'money')}<button class="icb3 altx" data-sx="altedit" data-i="${i}" aria-label="More for this alternate">${PENCIL}</button></span>` : `<button class="altn" data-sx="altedit" data-i="${i}"><span>${esc(a.name)}</span><b>+${money0(a.amount)}</b></button>`}${s === 'won' ? `<span class="altc" role="group" aria-label="Did they take it?"><button class="chip${a.ok ? '' : ' on'}" data-sx="altok" data-i="${i}" data-v="0" aria-pressed="${!a.ok}">Not taken</button><button class="chip ok${a.ok ? ' on' : ''}" data-sx="altok" data-i="${i}" data-v="1" aria-pressed="${!!a.ok}">Accepted</button></span>` : ''}</div>`).join('');
  const chk = s === 'new' || s === 'bid' ? `<div class="sech"><div class="sec">Before it goes out</div>${left.length ? `<span class="secn">${left.length} left</span>` : ''}</div><div class="card chkc">
    ${chkItems(b).map(([k, l]) => `<button class="chkr" data-sx="chk" data-v="${k}" aria-pressed="${!!(b.chk || {})[k]}"><i>${CHECK_I}</i><span>${l}</span></button>${k === 'addenda' ? `<div class="addn"><span>Addenda received</span><button class="icb3" data-sx="addm" aria-label="One less">−</button><b>${b.addenda || 0}</b><button class="icb3" data-sx="addp" aria-label="One more">+</button></div>` : ''}`).join('')}</div>` : '';
  const bidDesk = `<div class="dcols"><div class="dc1">
    ${band}
    <div class="card bprice"><div class="bph"><span><b>${ie(K('amount'), b.amount || '', b.amount ? money(b.amount) : 'Not priced', 'money')}</b><small>${b.amount ? 'base bid' : E ? 'click to type the price' : 'type the price before it goes out'}</small></span>${s === 'won' && (b.alts || []).some(a => a.ok) ? `<span class="bpt"><b>${money0(bidValue(b))}</b><small>with alternates</small></span>` : ''}</div>
      ${alts}<button class="lnk" data-sx="altadd">${PLUS}Add an alternate</button></div>
    <div class="sech"><div class="sec">Bidding to</div><button class="addl" data-sx="gcadd">Add a GC</button></div><div class="card pcard">${b.to.map(gcRow).join('') || '<div class="empty">No GC yet.</div>'}</div>
    ${chk}</div><aside class="dc2">
    <div class="dsa"><button class="btn go" data-sx="prop">${DOC_I}Proposal</button><button class="btn" data-sx="bedit">${PENCIL}Edit bid</button></div>
    <div class="card dinfo"><p class="dsub">${esc([city(b.address), b.type].filter(Boolean).join(' · ')) || 'Bid'}${b.pw ? '<span class="pill pwp">PW</span>' : ''}</p><dl class="kv">${kv.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>
    ${E ? `<div class="sec">Scope</div><div class="card"><p class="snote">${ie(K('scope'), b.scope || '', b.scope ? esc(b.scope) : '<span class="mu iep">Click to add the scope</span>', 'area')}</p></div>
    <div class="sec">Notes</div><div class="card"><p class="snote">${ie(K('notes'), b.notes || '', b.notes ? esc(b.notes) : '<span class="mu iep">Click to add notes</span>', 'area')}</p></div>`
    : `${b.scope ? `<div class="sec">Scope</div><div class="card"><p class="snote">${esc(b.scope)}</p></div>` : ''}
    ${b.notes ? `<div class="sec">Notes</div><div class="card"><p class="snote">${esc(b.notes)}</p></div>` : ''}`}
  </aside></div>`;
  showSheet(`<div class="ov" data-act="sclose"><div class="sheet pg ed bidp" role="dialog" aria-modal="true" aria-labelledby="bpH">
    <div class="sh"><h2 id="bpH">${back ? `<button class="shb" data-sx="back" aria-label="Back">${L}</button>` : ''}${ie(K('name'), b.name, esc(b.name))}</h2><button class="done" data-sx="${back ? 'back' : 'close'}">Done</button></div>
    ${desk() ? bidDesk : `<p class="sub">${esc([city(b.address), b.type].filter(Boolean).join(' · '))}${b.pw ? '<span class="pill pwp">PW</span>' : ''}</p>
    ${band}
    <div class="card bprice"><div class="bph"><span><b>${b.amount ? money(b.amount) : 'Not priced'}</b><small>${b.amount ? 'base bid' : 'type the price before it goes out'}</small></span>${s === 'won' && (b.alts || []).some(a => a.ok) ? `<span class="bpt"><b>${money0(bidValue(b))}</b><small>with alternates</small></span>` : ''}</div>
      ${alts}<button class="lnk" data-sx="altadd">${PLUS}Add an alternate</button></div>
    <div class="sech"><div class="sec">Bidding to</div><button class="addl" data-sx="gcadd">Add a GC</button></div><div class="card pcard">${b.to.map(gcRow).join('') || '<div class="empty">No GC yet.</div>'}</div>
    ${chk}
    <div class="card"><dl class="kv">${kv.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>
    ${b.scope ? `<div class="sec">Scope</div><div class="card"><p class="snote">${esc(b.scope)}</p></div>` : ''}
    ${b.notes ? `<div class="sec">Notes</div><div class="card"><p class="snote">${esc(b.notes)}</p></div>` : ''}
    <div class="btns"><button class="btn go" data-sx="prop">${DOC_I}Proposal</button><button class="btn" data-sx="bedit">${PENCIL}Edit bid</button></div>`}
  </div></div>`);
}
function makeJob(b) {
  const jobs = S.data.jobs, pre = (String(jobs[0]?.id || 'P-').match(/^[A-Za-z]+-?/) || ['P-'])[0], n = Math.max(0, ...[...jobs, ...(S.data.doneJobs || [])].map(j => +(String(j.id).match(/(\d+)$/) || [0, 0])[1])) + 1;
  const id = pre + String(n).padStart(pre === 'P-' ? 2 : 3, '0'), w = wonTo(b), p = pBy(w?.contact), used = jobs.map(j => j.color);
  jobs.push({ id, name: b.name, gc: coBy(w?.co)?.name || '', address: b.address || '', type: b.type || '', status: 'Not Started', start: '', pw: b.pw ? { rate: b.pwRate || 55.64 } : null, scope: [], subs: [], crewNotes: '',
    site: p ? { contact: `${p.name} (${p.role || 'GC'})`, phone: p.phone || '' } : {}, color: PALETTE.find(c => !used.includes(c)) || PALETTE[0], fromBid: b.id });
  b.job = id; return id;
}

// The real one: adds the job to the Jobs tab (next job number, GC and its contact from the bid), then links the bid to it.
async function makeJobLive(b) {
  if (S.mkBusy) return; S.mkBusy = true; buzz(); toast('Adding the job…');
  const w = wonTo(b), p = pBy(w?.contact), id = nextJobId();
  const item = { id, name: b.name, gc: coBy(w?.co)?.name || '', address: b.address || '', type: b.type || '', status: 'Not Started', start: '', rate: '', crewNotes: '',
    contact: p ? p.name + (p.role ? ` (${p.role})` : '') : '', phone: p?.phone || '', email: p?.email || '', access: '' };
  try {
    const r = await postT({ u: S.key, action: 'job', op: 'add', item }, 20000);
    if (!r.ok) return toast(r.error || 'Could not add the job. Try again.');
    b.job = id; sSave('bid', b); await load();
    if ($('#sheet .bidp') && bidBy(b.id)) bidPage(b.id);
    toast(`${id} added to Jobs under Coming up.${b.pw ? ' Set its prevailing wage rate on the job.' : ''}`, { label: 'Open', fn: () => openFromSales(id) });
  } catch (e) { toast('No signal. The job wasn\'t added. Try again when you have service.'); }
  finally { S.mkBusy = false; }
}

/* Proposal: the quote for one GC, from the bid. Standard includes and excludes are kept once for every proposal. */
function propPage(id) {
  const b = bidBy(id), cfg = S.data.propCfg, to = b.to.find(t => t.co === SAV.propTo) || wonTo(b) || b.to[0], c = coBy(to?.co), p = pBy(to?.contact); SAV.propTo = to?.co;
  const lines = (b.alts || []).map((a, i) => `<tr><td>Alternate ${i + 1}: ${esc(a.name)}</td><td>add ${money(a.amount)}</td></tr>`).join('');
  showSheet(`<div class="ov" data-act="sclose"><div class="sheet pg ed propp" role="dialog" aria-modal="true" aria-labelledby="prH">
    <div class="sh"><h2 id="prH"><button class="shb" data-sx="propback" aria-label="Back">${L}</button>Proposal</h2><button class="done" data-sx="propback">Done</button></div>
    ${b.to.length > 1 ? `<div class="chips prto">${b.to.map(t => `<button class="chip${t.co === to.co ? ' on' : ''}" data-sx="propto" data-v="${t.co}">To ${esc(coBy(t.co)?.name || '')}</button>`).join('')}</div>` : ''}
    <article class="prop">
      <header class="prh"><div class="logo">MP<i>NW</i></div><span><b>MP Northwest Construction LLC</b><small>Painting and coatings · Battle Ground, WA</small></span></header>
      <h3>Proposal</h3>
      <dl class="prk"><dt>To</dt><dd>${esc(c?.name || '')}${p ? `<br>Attn: ${esc(p.name)}` : ''}</dd><dt>Date</dt><dd>${fmtDay(today(), { month: 'long', day: 'numeric', year: 'numeric' })}</dd>
        <dt>Project</dt><dd>${esc(b.name)}${b.address ? '<br>' + esc(b.address) : ''}</dd>${b.addenda ? `<dt>Addenda</dt><dd>Includes addenda 1 through ${b.addenda}</dd>` : ''}</dl>
      <h4>Scope of work</h4><p>${esc(b.scope || 'Painting per plans and specifications, section 09 91 00.')}</p>
      <table class="prt"><tr><td><b>Base bid</b></td><td><b>${b.amount ? money(b.amount) : '–'}</b></td></tr>${lines}</table>
      <h4>Includes</h4><ul>${(cfg.incl || []).concat(b.pw ? ['Prevailing wages and filing fees'] : []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <h4>Excludes</h4><ul>${(cfg.excl || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <p class="prterms">${esc(cfg.terms || '')}</p>
      <p class="prsig">${esc(S.me)}<br><small>MP Northwest Construction LLC</small></p>
    </article>
    <div class="btns"><button class="btn go" data-sx="propprint">${DOC_I}Save as PDF</button><button class="btn" data-sx="stdedit">${PENCIL}Standard lines</button></div>
  </div></div>`);
}

/* People */
function personLine(p, opts = {}) {
  const co = coBy(p.co), tel = String(p.phone || '').replace(/\D/g, '');
  return `<div class="pl"><button class="plm" data-sx="person" data-id="${p.id}"><span class="av" style="background:${avColor(p.name)}">${esc(inits(p.name))}</span><span><b>${esc(p.name)}</b><small>${esc([p.role, opts.noCo ? '' : co?.name].filter(Boolean).join(' · '))}</small></span></button>
    <span class="pla">${tel ? `<a class="icb2" href="tel:${tel}" aria-label="Call ${esc(p.name)}">${CALL_I}</a><a class="icb2" href="sms:${tel}" aria-label="Text ${esc(p.name)}">${TEXT_I}</a>` : ''}${p.email && !opts.noMail ? `<a class="icb2" href="mailto:${esc(p.email)}" aria-label="Email ${esc(p.name)}">${MAIL_I}</a>` : ''}</span></div>`;
}

/* GCs */
function coStats(c) {
  const bids = S.data.bids.filter(b => b.to.some(t => t.co === c.id) && b.stage !== 'new'), jobs = [...(S.data.jobs || []), ...(S.data.doneJobs || [])].filter(j => j.gc === c.name);
  return { bids, ws: winCo(c.id), jobs, open: bids.filter(b => ['bid', 'sent'].includes(bStat(b))) };
}
const coiWarn = c => { const t = c.terms || {}; if (!t.coi) return 'none'; const n = dDiff(today(), t.coi); return n < 0 ? 'expired' : n <= 30 ? 'soon' : ''; };
function pplScreen() {
  const s = S.q.trim().toLowerCase(), cos = (S.data.cos || []).filter(c => sq(s, c.name, c.kind)).sort((a, b) => a.name.localeCompare(b.name));
  const ppl = (S.data.people || []).filter(p => sq(s, p.name, p.role, coBy(p.co)?.name, p.phone)).sort((a, b) => a.name.localeCompare(b.name));
  const coRow = c => { const st = coStats(c), t = c.terms || {};
    return `<button class="jl cor" data-sx="co" data-id="${c.id}"><span class="coi" style="--cc:${avColor(c.name)}">${esc(inits(c.name))}</span><span class="cot"><b>${esc(c.name)}</b>
    <small>${esc([c.kind, st.jobs.length ? st.jobs.length + ' job' + (st.jobs.length === 1 ? '' : 's') : '', st.bids.length ? st.bids.length + ' bid' + (st.bids.length === 1 ? '' : 's') : '', t.days ? `pays in ~${t.days} days` : ''].filter(Boolean).join(' · '))}</small></span>${st.ws.pct != null ? `<span class="cow"><b>${st.ws.pct}%</b><small>won</small></span>` : ''}</button>`; };
  if (desk()) {
    const coT = dTable('cos', [['name', 'Company'], ['kind', 'Type'], ['jobs', 'Jobs', 'n'], ['open', 'Open bids', 'n'], ['bids', 'Bids', 'n'], ['win', 'Won', 'n'], ['days', 'Pays in', 'n'], ['coi', 'Insurance', 'nw']], cos.map(c => { const st = coStats(c), t = c.terms || {}, cw = coiWarn(c);
      return { a: `data-sx="co" data-id="${c.id}"`, c: { name: `<span class="dnm"><span class="coi" style="--cc:${avColor(c.name)}">${esc(inits(c.name))}</span>${ie(`co|${c.id}|name`, c.name, `<b>${esc(c.name)}</b>`)}</span>`, kind: ie(`co|${c.id}|kind`, c.kind || '', esc(c.kind || ''), 'select', CO_KINDS.includes(c.kind || '') || !c.kind ? CO_KINDS : [c.kind, ...CO_KINDS]), jobs: st.jobs.length || '<span class="mu">–</span>', open: st.open.length || '<span class="mu">–</span>', bids: st.bids.length || '<span class="mu">–</span>',
        win: st.ws.pct == null ? '<span class="mu">–</span>' : `${st.ws.pct}%<small>${st.ws.w} of ${st.ws.n}</small>`, days: t.days ? `~${t.days} days` : '<span class="mu">–</span>', coi: !t.coi ? '<span class="mu">Not on file</span>' : `<span class="${cw === 'expired' ? 'bad' : cw === 'soon' ? 'warn' : ''}">${cw === 'expired' ? 'Expired' : 'Expires'} ${shortD(t.coi)}</span>` },
        v: { name: c.name.toLowerCase(), kind: c.kind || '', jobs: st.jobs.length, open: st.open.length, bids: st.bids.length, win: st.ws.pct ?? -1, days: +t.days || null, coi: t.coi || '' } }; }), ['name', 'asc'], 'No GCs match.');
    const pT = dTable('ppl', [['name', 'Name'], ['role', 'Role'], ['co', 'Company'], ['phone', 'Phone', 'nw'], ['email', 'Email']], ppl.map(p => { const co = coBy(p.co), tel = String(p.phone || '').replace(/\D/g, '');
      return { a: `data-sx="person" data-id="${p.id}"`, c: { name: `<span class="dnm"><span class="av" style="background:${avColor(p.name)}">${esc(inits(p.name))}</span>${ie(`person|${p.id}|name`, p.name, `<b>${esc(p.name)}</b>`)}</span>`, role: ie(`person|${p.id}|role`, p.role || '', esc(p.role || '')), co: ie(`person|${p.id}|co`, co?.name || '', esc(co?.name || '')),
        phone: ieOn() ? ie(`person|${p.id}|phone`, p.phone || '', esc(p.phone || '')) : tel ? `<a href="tel:${tel}">${esc(p.phone)}</a>` : '<span class="mu">–</span>', email: ieOn() ? ie(`person|${p.id}|email`, p.email || '', esc(p.email || '')) : p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : '<span class="mu">–</span>' },
        v: { name: p.name.toLowerCase(), role: p.role || '', co: co?.name || '', phone: p.phone || '', email: p.email || '' } }; }), ['name', 'asc'], ['No contacts yet.', ['data-act="addpick" data-pick="person"', 'New contact']]);
    $('#app').innerHTML = `${sHead('Search GCs, people, phone')}<main class="w sales">${ptabs('ct', [['co', 'GCs', coT, cos.length], ['p', 'People', pT, ppl.length]])}</main>`;
    return;
  }
  $('#app').innerHTML = `${sHead('Search GCs, people, phone')}<main class="w sales">
    ${ptabs('ct', [['co', 'GCs', cos.length ? cos.map(coRow).join('') : '<p class="empty sempty">No GCs match.</p>', cos.length], ['p', 'People', ppl.length ? `<div class="card pcard">${ppl.map(p => personLine(p, { noMail: true })).join('')}</div>` : '<p class="empty sempty">No one matches.</p>', ppl.length]])}</main>`;
}
// Computer: bids on a GC or person page as a short table.
function bidMini(key, bids) {
  const ST = { new: 'New invite', bid: 'To price', sent: 'Sent', won: 'Won', lost: 'Lost', pass: 'Passed' };
  return dTable(key, [['when', 'Date', 'nw'], ['name', 'Project'], ['st', 'Status', 'nw'], ['amt', 'Price', 'n']], bids.map(b => { const st = bStat(b), when = b.decided || sentOn(b) || b.due || '';
    return { a: `data-sx="bid" data-id="${b.id}"`, c: { when: shortD(when), name: `<b>${esc(b.name)}</b>${b.pw ? '<span class="pill pwp">PW</span>' : ''}<small>${esc(city(b.address))}</small>`, st: `<span class="dst ${st}">${ST[st]}</span>`, amt: b.amount ? money0(bidValue(b) || b.amount) : '<span class="mu">–</span>' },
      v: { when, name: b.name.toLowerCase(), st, amt: +b.amount || 0 } }; }), ['when', 'desc'], 'No bids yet.');
}
function coPage(id) {
  const c = coBy(id); if (!c) return closeSheet(); SAV.co = id; SAV.from = 'co'; recentAdd('co', id); S.dRe = () => coPage(id);
  const st = coStats(c), ppl = (S.data.people || []).filter(p => p.co === id), t = c.terms || {}, cw = coiWarn(c);
  const tile = (b, s) => `<div class="vt"><b>${b}</b><small>${s}</small></div>`;
  const terms = [['Pay terms', esc(t.pay || '')], ['Retainage', t.ret != null && t.ret !== '' ? esc(t.ret) + '%' : ''], ['Pays in', t.days ? `about ${t.days} days <small class="qbs">avg of ${t.daysN || 'recent'} invoices in QuickBooks</small>` : ''],
    ['Insurance cert', t.coi ? `<span class="${cw === 'expired' ? 'bad' : cw === 'soon' ? 'warn' : ''}">${cw === 'expired' ? 'Expired ' : 'On file, expires '}${shortD(t.coi)}</span>` : '<span class="warn">Not on file</span>'],
    ['Master agreement', t.msa ? 'Signed ' + shortD(t.msa) : 'Not on file']].filter(x => x[1]);
  const coDesk = `<div class="dcols"><div class="dc1">
    <div class="vtiles">${tile(st.ws.pct == null ? '–' : st.ws.pct + '%', st.ws.n ? `won (${st.ws.w} of ${st.ws.n})` : 'no decided bids')}${tile(st.open.length, 'open bids')}${tile(st.jobs.length, 'jobs with us')}</div>
    <div class="sec">Bids</div>${bidMini('cobids', st.bids)}
    ${st.jobs.length ? `<div class="sec">Jobs</div><div class="card">${st.jobs.map(j => `<button class="lr" data-sx="openjob" data-id="${esc(j.id)}"><span class="ln"><i class="sw big" style="background:${jobColor(j.id)}"></i><span><b class="lnn">${esc(j.name)}</b><small>${esc([j.id, j.status, city(j.address)].filter(Boolean).join(' · '))}</small></span></span>${R}</button>`).join('')}</div>` : ''}
    </div><aside class="dc2">
    <div class="dsa"><button class="btn go" data-sx="badd" data-co="${id}">${PLUS}New bid</button><button class="btn" data-sx="cedit">${PENCIL}Edit</button></div>
    <div class="card dinfo">${ieOn() ? `<dl class="kv cterms"><dt>Type</dt><dd>${ie(`co|${id}|kind`, c.kind || '', esc(c.kind || ''), 'select', CO_KINDS.includes(c.kind || '') || !c.kind ? CO_KINDS : [c.kind, ...CO_KINDS])}</dd><dt>City</dt><dd>${ie(`co|${id}|city`, c.city || '', esc(c.city || ''))}</dd><dt>Pay terms</dt><dd>${ie(`co|${id}|pay`, t.pay || '', esc(t.pay || ''))}</dd>${terms.filter(x => x[0] !== 'Pay terms').map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`
      : `<p class="dsub">${esc([c.kind, c.city].filter(Boolean).join(' · ')) || 'Company'}</p><dl class="kv cterms">${terms.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`}</div>
    <div class="sech"><div class="sec">People</div><button class="addl" data-sx="padd" data-co="${id}">Add</button></div><div class="card pcard">${ppl.length ? ppl.map(p => personLine(p, { noCo: true })).join('') : '<div class="empty">No one yet.</div>'}</div>
    ${ieOn() ? `<div class="sec">Notes</div><div class="card"><p class="snote">${ie(`co|${id}|notes`, c.notes || '', c.notes ? esc(c.notes) : '<span class="mu iep">Click to add notes</span>', 'area')}</p></div>` : c.notes ? `<div class="sec">Notes</div><div class="card"><p class="snote">${esc(c.notes)}</p></div>` : ''}
  </aside></div>`;
  showSheet(`<div class="ov" data-act="sclose"><div class="sheet pg ed cop" role="dialog" aria-modal="true" aria-labelledby="cpH">
    <div class="sh"><h2 id="cpH">${ie(`co|${id}|name`, c.name, esc(c.name))}</h2><button class="done" data-sx="close">Done</button></div>
    ${desk() ? coDesk : `<p class="sub">${esc([c.kind, c.city].filter(Boolean).join(' · '))}</p>
    <div class="vtiles">${tile(st.ws.pct == null ? '–' : st.ws.pct + '%', st.ws.n ? `won (${st.ws.w} of ${st.ws.n})` : 'no decided bids')}${tile(st.open.length, 'open bids')}${tile(st.jobs.length, 'jobs with us')}</div>
    <div class="sech"><div class="sec">Terms</div><button class="addl" data-sx="cedit">Edit</button></div><div class="card"><dl class="kv cterms">${terms.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>
    <div class="sech"><div class="sec">People</div><button class="addl" data-sx="padd" data-co="${id}">Add</button></div><div class="card pcard">${ppl.length ? ppl.map(p => personLine(p, { noCo: true })).join('') : '<div class="empty">No one yet.</div>'}</div>
    ${st.bids.length ? `<div class="sec">Bids</div>${st.bids.sort((a, b) => (b.decided || sentOn(b) || b.due || '').localeCompare(a.decided || sentOn(a) || a.due || '')).map(bidRow).join('')}` : ''}
    ${st.jobs.length ? `<div class="sec">Jobs</div><div class="card">${st.jobs.map(j => `<button class="lr" data-sx="openjob" data-id="${esc(j.id)}"><span class="ln"><i class="sw big" style="background:${jobColor(j.id)}"></i><span><b class="lnn">${esc(j.name)}</b><small>${esc([j.id, j.status, city(j.address)].filter(Boolean).join(' · '))}</small></span></span>${R}</button>`).join('')}</div>` : ''}
    ${c.notes ? `<div class="sec">Notes</div><div class="card"><p class="snote">${esc(c.notes)}</p></div>` : ''}
    <div class="btns one"><button class="btn go" data-sx="badd" data-co="${id}">${PLUS}New bid</button></div>`}
  </div></div>`);
}
function personPage(id) {
  const p = pBy(id); if (!p) return closeSheet(); SAV.p = id; recentAdd('per', id); S.dRe = () => personPage(id);
  const co = coBy(p.co), tel = String(p.phone || '').replace(/\D/g, ''), bids = S.data.bids.filter(b => b.to.some(t => t.contact === id) && b.stage !== 'new');
  const jobs = (S.data.jobs || []).filter(j => String(j.site?.contact || '').startsWith(p.name)), back = SAV.from === 'co';
  const pDesk = `<div class="dcols"><div class="dc1">
    <div class="sec">Bids</div>${bidMini('pbids', bids)}
    ${jobs.length ? `<div class="sec">Site contact on</div><div class="card">${jobs.map(j => `<button class="lr" data-sx="openjob" data-id="${esc(j.id)}"><span class="ln"><i class="sw big" style="background:${jobColor(j.id)}"></i><span><b class="lnn">${esc(j.name)}</b><small>${esc([j.id, j.status].join(' · '))}</small></span></span>${R}</button>`).join('')}</div>` : ''}
    </div><aside class="dc2">
    <div class="dsa">${p.email ? `<a class="btn go" href="mailto:${esc(p.email)}">${MAIL_I}Email</a>` : ''}<button class="btn" data-sx="pedit">${PENCIL}Edit</button></div>
    <div class="card dinfo">${ieOn() ? `<dl class="kv">${[['Role', ie(`person|${id}|role`, p.role || '', esc(p.role || ''))], ['Company', ie(`person|${id}|co`, co?.name || '', esc(co?.name || ''))], ['Phone', ie(`person|${id}|phone`, p.phone || '', esc(p.phone || ''))], ['Email', ie(`person|${id}|email`, p.email || '', esc(p.email || ''))]].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : `<p class="dsub">${esc(p.role || 'Contact')}${co ? ` at <button class="lnk ilnk" data-sx="co" data-id="${co.id}">${esc(co.name)}</button>` : ''}</p><dl class="kv">${[['Phone', p.phone ? linkify(p.phone) : ''], ['Email', p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : '']].filter(x => x[1]).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`}</div>
    ${ieOn() ? `<div class="sec">Notes</div><div class="card"><p class="snote">${ie(`person|${id}|notes`, p.notes || '', p.notes ? esc(p.notes) : '<span class="mu iep">Click to add notes</span>', 'area')}</p></div>` : p.notes ? `<div class="sec">Notes</div><div class="card"><p class="snote">${esc(p.notes)}</p></div>` : ''}
  </aside></div>`;
  showSheet(`<div class="ov" data-act="sclose"><div class="sheet pg ed perp" role="dialog" aria-modal="true" aria-labelledby="ppH">
    <div class="sh"><h2 id="ppH">${back ? `<button class="shb" data-sx="back" aria-label="Back">${L}</button>` : ''}${ie(`person|${id}|name`, p.name, esc(p.name))}</h2><button class="done" data-sx="${back ? 'back' : 'close'}">Done</button></div>
    ${desk() ? pDesk : `<p class="sub">${esc(p.role || '')}${co ? ` at <button class="lnk ilnk" data-sx="co" data-id="${co.id}">${esc(co.name)}</button>` : ''}</p>
    <div class="pact">${tel ? `<a class="btn go" href="tel:${tel}">${CALL_I}Call</a><a class="btn" href="sms:${tel}">${TEXT_I}Text</a>` : ''}${p.email ? `<a class="btn" href="mailto:${esc(p.email)}">${MAIL_I}Email</a>` : ''}</div>
    <div class="card"><dl class="kv">${[['Phone', p.phone ? linkify(p.phone) : ''], ['Email', p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : '']].filter(x => x[1]).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>
    ${bids.length ? `<div class="sec">Bids</div>${bids.map(bidRow).join('')}` : ''}
    ${jobs.length ? `<div class="sec">Site contact on</div><div class="card">${jobs.map(j => `<button class="lr" data-sx="openjob" data-id="${esc(j.id)}"><span class="ln"><i class="sw big" style="background:${jobColor(j.id)}"></i><span><b class="lnn">${esc(j.name)}</b><small>${esc([j.id, j.status].join(' · '))}</small></span></span>${R}</button>`).join('')}</div>` : ''}
    ${p.notes ? `<div class="sec">Notes</div><div class="card"><p class="snote">${esc(p.notes)}</p></div>` : ''}
    <div class="btns one"><button class="btn" data-sx="pedit">${PENCIL}Edit</button></div>`}
  </div></div>`);
}

/* Saving: every Sales change goes to the sheet, one at a time and in order (a new GC before the bid that uses it).
   The latest copy of a thing is what gets sent, so tapping five checklist boxes fast sends one save, not five. */
const SQ = [];
// Every field a bid page reads, so a bid imported from QuickBooks or typed in the sheet with fields left out still opens.
// done: a won job that was finished before Crew Hub (kept out of Backlog).
function bidFill(b) {
  return { stage: null, address: '', type: '', pw: false, due: '', dueTime: '', walk: '', walkNote: '', amount: 0, addenda: 0, scope: '', notes: '', got: '', gotBy: '', decided: '', lostWhy: '', ...b,
    to: (Array.isArray(b.to) ? b.to : []).map(t => ({ contact: '', st: 'bid', sent: '', ...t })), alts: Array.isArray(b.alts) ? b.alts : [], chk: b.chk && typeof b.chk === 'object' ? b.chk : {} };
}
function sSave(kind, item, op = 'put') {
  store.set('data', S.data);
  if (DEMO || __PREVIEW__ || !item) return;
  if (!SQ.some(q => q.kind === kind && q.op === op && q.item.id === item.id)) SQ.push({ kind, op, item });
  sPump();
}
async function sPump() {
  if (S.sBusy) return; S.sBusy = true;
  try {
    while (SQ.length) { const q = SQ[0];
      try { const r = await postT({ u: S.key, action: 'sales', kind: q.kind, op: q.op, item: q.item }, 20000); if (!r.ok) toast(r.error || 'That change didn\'t save. Try again.'); }
      catch (e) { SQ.length = 0; toast('No signal, so your last Admin change didn\'t save. Pull down to refresh and try again when you have service.'); break; }
      SQ.shift(); }
  } finally { S.sBusy = false; }
}

/* Forms */
function sForm(kind, v) { SAV.form = { kind, v, err: '' }; drawSForm(); }
function drawSForm() {
  const f = SAV.form, v = f.v, opt = (val, l, sel) => `<option value="${esc(val)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
  const inp = (k, l, attrs = '') => `<label class="fl">${l}<input data-sf="${k}" value="${esc(v[k] ?? '')}" autocomplete="off" ${attrs}></label>`;
  const yn = (k, l) => `<label class="fl">${l}<select data-sf="${k}">${opt('', 'No', !v[k])}${opt('1', 'Yes', !!v[k])}</select></label>`;
  const cos = (S.data.cos || []).slice().sort((a, b) => a.name.localeCompare(b.name)), coDl = `<datalist id="dl-co">${cos.map(c => `<option value="${esc(c.name)}">`).join('')}</datalist>`;
  const pplOf = name => (S.data.people || []).filter(p => !name || coBy(p.co)?.name === name).sort((a, b) => a.name.localeCompare(b.name));
  const gcPick = () => `<label class="fl">GC<input data-sf="coName" list="dl-co" value="${esc(v.coName || '')}" autocomplete="off" placeholder="Pick or type a new one">${coDl}</label>
      <label class="fl">Contact<select data-sf="contact">${opt('', 'No one yet', !v.contact)}${pplOf(v.coName).map(p => opt(p.id, `${p.name}${p.role ? ' · ' + p.role : ''}`, p.id === v.contact)).join('')}</select></label>`;
  let body = '', title = '', del = false;
  if (f.kind === 'bid') { title = v.id ? 'Edit bid' : 'New bid';
    body = `${inp('name', 'Project')}${v.id ? '' : gcPick()}${inp('address', 'Address')}
      <div class="f2"><label class="fl">Bid due<input type="date" data-sf="due" value="${esc(v.due || '')}"></label>${inp('dueTime', 'Time', 'placeholder="2 PM"')}</div>
      <div class="f2"><label class="fl">Walk-through<input type="date" data-sf="walk" value="${esc(v.walk || '')}"></label><label class="fl">Base bid<span class="amt"><i>$</i><input data-sf="amount" inputmode="decimal" placeholder="0" value="${esc(v.amount || '')}" autocomplete="off"></span></label></div>
      <div class="f2"><label class="fl">Type<input data-sf="type" list="dl-ty" value="${esc(v.type || '')}" autocomplete="off"><datalist id="dl-ty">${['Commercial', 'Interior', 'Exterior', 'Interior + Exterior', 'Industrial', 'Repaint'].map(t => `<option value="${t}">`).join('')}</datalist></label>${yn('pw', 'Prevailing wage')}</div>
      <div class="f2">${yn('needBond', 'Bid bond needed')}${yn('needCoi', 'Insurance cert needed')}</div>
      ${inp('plans', 'Plans link', 'placeholder="Paste the link from the invite"')}
      <label class="fl">Scope (goes on the proposal)<textarea data-sf="scope" rows="3" placeholder="Interior painting per spec 09 91 00…">${esc(v.scope || '')}</textarea></label>
      <label class="fl">Notes<textarea data-sf="notes" rows="2" placeholder="Who else is bidding, questions for the GC…">${esc(v.notes || '')}</textarea></label>`; }
  else if (f.kind === 'gcadd') { title = 'Add a GC'; body = `<p class="sub fsub">Same project, same price. Each GC gets its own proposal and its own answer.</p>${gcPick()}`; }
  else if (f.kind === 'alt') { title = v.i != null ? 'Alternate' : 'Add an alternate'; del = v.i != null;
    body = `${inp('name', 'What it covers', 'placeholder="Exterior doors and frames"')}<label class="fl">Add to the base bid<span class="amt"><i>$</i><input data-sf="amount" inputmode="decimal" placeholder="0" value="${esc(v.amount || '')}" autocomplete="off"></span></label>`; }
  else if (f.kind === 'std') { title = 'Standard lines';
    body = `<p class="sub fsub">These go on every proposal. One per line.</p><label class="fl">Includes<textarea data-sf="incl" rows="4">${esc(v.incl || '')}</textarea></label>
      <label class="fl">Excludes<textarea data-sf="excl" rows="7">${esc(v.excl || '')}</textarea></label><label class="fl">Terms<textarea data-sf="terms" rows="2">${esc(v.terms || '')}</textarea></label>`; }
  else if (f.kind === 'person') { title = v.id ? 'Edit contact' : 'New contact';
    body = `${inp('name', 'Name')}<div class="f2">${inp('role', 'Role', 'list="dl-role"')}<datalist id="dl-role">${['Project manager', 'Superintendent', 'Estimator', 'Owner', 'Property manager', 'Homeowner'].map(t => `<option value="${t}">`).join('')}</datalist>
      <label class="fl">GC<input data-sf="coName" list="dl-co" value="${esc(v.coName || '')}" autocomplete="off">${coDl}</label></div>
      <div class="f2">${inp('phone', 'Phone', 'type="tel"')}${inp('email', 'Email', 'type="email"')}</div>
      <label class="fl">Notes<textarea data-sf="notes" rows="2" placeholder="Optional">${esc(v.notes || '')}</textarea></label>`; }
  else { title = 'Edit GC';
    body = `${inp('name', 'Name')}<div class="f2">${inp('kind', 'Kind', 'list="dl-kind"')}<datalist id="dl-kind">${['GC', 'Property manager', 'Owner', 'Homeowner'].map(t => `<option value="${t}">`).join('')}</datalist>${inp('city', 'City')}</div>
      <div class="f2">${inp('pay', 'Pay terms', 'placeholder="Net 30"')}<label class="fl">Retainage<span class="amt"><input data-sf="ret" inputmode="decimal" placeholder="5" value="${esc(v.ret ?? '')}" autocomplete="off"><i class="sfx">%</i></span></label></div>
      <div class="f2"><label class="fl">Insurance cert expires<input type="date" data-sf="coi" value="${esc(v.coi || '')}"></label><label class="fl">Master agreement signed<input type="date" data-sf="msa" value="${esc(v.msa || '')}"></label></div>
      <p class="hint">Days to pay fills in from QuickBooks.</p>
      <label class="fl">Notes<textarea data-sf="notes" rows="3">${esc(v.notes || '')}</textarea></label>`; }
  showSheet(`<div class="ov" data-sx="fclose2"><div class="sheet ed" role="dialog" aria-modal="true" aria-labelledby="sfH">
    <div class="sh"><h2 id="sfH">${title}</h2><button class="done" data-sx="fclose2">Cancel</button></div>${body}
    ${f.err ? `<p class="ferr" role="alert">${esc(f.err)}</p>` : ''}<div class="btns${del ? '' : ' one'}"><button class="btn go" data-sx="fsave2">Save</button>${del ? `<button class="btn del" data-sx="altdel">Delete</button>` : ''}</div></div></div>`);
}
const coFind = name => { const n = String(name || '').trim(); if (!n) return ''; let c = (S.data.cos || []).find(x => x.name.toLowerCase() === n.toLowerCase());
  if (!c) { c = { id: 'c' + Date.now().toString(36), name: n, kind: 'GC', terms: {} }; S.data.cos.push(c); sSave('co', c); } return c.id; };
const amt = x => +String(x || '').replace(/[$,\s]/g, '') || 0;
function sFormSave() {
  const f = SAV.form, v = f.v, need = { bid: ['name', 'Type the project name.'], person: ['name', 'Type their name.'], co: ['name', 'Type the GC name.'], gcadd: ['coName', 'Pick the GC.'], alt: ['name', 'Say what the alternate covers.'] }[f.kind];
  if (need && !String(v[need[0]] || '').trim()) { f.err = need[1]; return drawSForm(); }
  if (f.kind === 'alt' && !amt(v.amount)) { f.err = 'Type the price for the alternate.'; return drawSForm(); }
  const nid = () => Date.now().toString(36), b = bidBy(SAV.bid);
  if (f.kind === 'bid') { const o = v.id ? bidBy(v.id) : { id: 'b' + nid(), to: v.coName ? [{ co: coFind(v.coName), contact: v.contact || '', st: 'bid' }] : [], chk: {}, alts: [], addenda: 0 };
    Object.assign(o, { name: v.name.trim(), address: v.address || '', due: v.due || '', dueTime: v.dueTime || '', walk: v.walk || '', amount: amt(v.amount), type: v.type || '', pw: !!v.pw, needBond: !!v.needBond, needCoi: !!v.needCoi, plans: v.plans || '', scope: v.scope || '', notes: v.notes || '' });
    if (!v.id) S.data.bids.push(o); sSave('bid', o); SAV.form = null; toast(v.id ? 'Bid saved.' : 'Bid added to To price.'); render(); SAV.from = null; return bidPage(o.id); }
  if (f.kind === 'gcadd') { const co = coFind(v.coName); if (b.to.some(t => t.co === co)) { f.err = 'That GC is already on this bid.'; return drawSForm(); }
    b.to.push({ co, contact: v.contact || '', st: bStat(b) === 'sent' ? 'sent' : 'bid', sent: bStat(b) === 'sent' ? today() : '' }); sSave('bid', b); SAV.form = null; render(); return bidPage(b.id); }
  if (f.kind === 'alt') { b.alts = b.alts || []; const a = { name: v.name.trim(), amount: amt(v.amount), ok: v.ok || false }; if (v.i != null) b.alts[v.i] = a; else b.alts.push(a); sSave('bid', b); SAV.form = null; render(); return bidPage(b.id); }
  if (f.kind === 'std') { const ln = t => String(t || '').split('\n').map(x => x.trim()).filter(Boolean); Object.assign(S.data.propCfg, { incl: ln(v.incl), excl: ln(v.excl), terms: (v.terms || '').trim() }); sSave('cfg', { id: 'cfg', ...S.data.propCfg }); SAV.form = null; toast('Saved for every proposal.'); return propPage(SAV.bid); }
  if (f.kind === 'person') { const o = v.id ? pBy(v.id) : { id: 'p' + nid() }; Object.assign(o, { name: v.name.trim(), role: v.role || '', co: coFind(v.coName), phone: v.phone || '', email: v.email || '', notes: v.notes || '' }); if (!v.id) S.data.people.push(o); sSave('person', o); SAV.form = null; toast('Contact saved.'); render(); return personPage(o.id); }
  const c = coBy(v.id); Object.assign(c, { name: v.name.trim(), kind: v.kind || '', city: v.city || '', notes: v.notes || '', terms: { ...(c.terms || {}), pay: v.pay || '', ret: v.ret === '' ? '' : amt(v.ret), coi: v.coi || '', msa: v.msa || '' } }); sSave('co', c); SAV.form = null; render(); return coPage(v.id);
}
function salesAdd(k) { SAV.from = null; SAV.back = null; if (k === 'cost') return costForm({}); if (k === 'drop') { PTAB.cst = 'drop'; if (S.tab !== 'cost') S.tab = 'cost'; closeSheet(); return render(); } if (k === 'bid') return sForm('bid', { due: addDays(today(), 7) }); return sForm('person', {}); }
const SALES_ADD = [['bid', BID_I, 'Bid', 'A bid invite or ITB to price'], ['person', PPL_I, 'GC contact', 'A PM, super, estimator or customer'], ['cost', COST_I, 'Cost', 'An invoice, bill or receipt'], ['drop', UP_I, 'Drop in files', 'PDF bills, bank or card exports, photos']];

document.addEventListener('click', e => {
  const sd = e.target.closest('[data-side]'); if (sd) return setSide(sd.dataset.side);
  if (e.target.closest('.dt a')) return;  // phone/email links in a table row
  const el = e.target.closest('[data-sx]'); if (!el) return; const d = el.dataset, x = d.sx;
  if (el.classList.contains('ov') && e.target !== el) return;
  const b = bidBy(SAV.bid), redraw = () => { sSave('bid', b); render(); bidPage(b.id); };
  if (x === 'bid') { buzz(); if (!$('#sheet .cop, #sheet .perp')) SAV.from = null; else SAV.from = $('#sheet .cop') ? 'co' : 'p'; return bidPage(d.id); }
  if (x === 'co') { buzz(); return coPage(d.id); }
  if (x === 'person') { buzz(); if (!$('#sheet .cop')) SAV.from = null; return personPage(d.id); }
  if (x === 'close') { SAV.from = null; return closeSheet(); }
  if (x === 'back') { if (SAV.from === 'p' && SAV.p && $('#sheet .bidp')) { SAV.from = SAV.co ? 'co' : null; return personPage(SAV.p); } return SAV.co ? coPage(SAV.co) : closeSheet(); }
  if (x === 'jalt') { const jb = bidBy(d.id), a = jb?.alts?.[+d.i]; if (!a) return; e.stopPropagation(); const v = d.v === '1'; if (!!a.ok === v) return; a.ok = v; buzz(); sSave('bid', jb); costRedraw();
    return toast(v ? `${a.name} added to the contract (+${money0(+a.amount || 0)}).` : `${a.name} taken off the contract.`, { label: 'Undo', fn: () => { a.ok = !v; sSave('bid', jb); costRedraw(); } }); }
  if (x === 'qwon' || x === 'qlost' || x === 'qwon_to') { const qb = bidBy(d.id); if (!qb) return; e.stopPropagation();
    const live = qb.to.filter(t => t.st !== 'lost'), pick = live.length ? live : qb.to;
    if (x === 'qwon' && pick.length > 1) { const r = el.getBoundingClientRect();
      ctxShow({ preventDefault() {}, clientX: r.left, clientY: r.bottom + 6 }, `Won ${esc(qb.name)} with…`, pick.map(t => ['w' + qb.to.indexOf(t), CHECK_I, esc(coBy(t.co)?.name || 'GC')]), a => sxRun('qwon_to', qb.id, { i: a.slice(1) })); return; }
    buzz(); const was = JSON.parse(JSON.stringify({ to: qb.to, decided: qb.decided, lostWhy: qb.lostWhy })), t = x === 'qlost' ? null : qb.to[d.i !== undefined ? +d.i : qb.to.indexOf(pick[0])];
    qb.to.forEach(o => { o.st = o === t ? 'won' : 'lost'; }); qb.decided = today(); sSave('bid', qb); render();
    const undo = () => { Object.assign(qb, was); sSave('bid', qb); render(); };
    toast(t ? `Won with ${coBy(t.co)?.name || 'the GC'}. Moved to Won.` : 'Marked lost. Open the bid to add a reason.', { label: 'Undo', fn: undo }); return; }
  if (x === 'bidit' || x === 'pass' || x === 'merge') { const nb = bidBy(d.id); buzz();
    if (x === 'bidit') { nb.stage = null; sSave('bid', nb); toast('Moved to To price.', { label: 'Undo', fn: () => { nb.stage = 'new'; sSave('bid', nb); render(); } }); }
    else if (x === 'pass') { nb.stage = 'pass'; nb.decided = today(); sSave('bid', nb); toast('Passed.', { label: 'Undo', fn: () => { nb.stage = 'new'; sSave('bid', nb); render(); } }); }
    else { const into = sameProject(nb); nb.to.forEach(t => { if (!into.to.some(o => o.co === t.co)) into.to.push({ ...t, st: bStat(into) === 'sent' ? 'bid' : t.st }); }); S.data.bids.splice(S.data.bids.indexOf(nb), 1); sSave('bid', into); sSave('bid', { id: nb.id }, 'del'); toast(`Added to ${into.name}.`); render(); return $('#sheet .bidp') ? bidPage(into.id) : undefined; }
    render(); return $('#sheet .bidp') ? (x === 'pass' ? closeSheet() : bidPage(nb.id)) : undefined; }
  if (x === 'sendall') { const left = chkLeft(b); if (left.length) { toast(`Finish the checklist first: ${left.map(l => l[1].replace(/ \(\d+\)$/, '')).join(', ')}.`); const c = $('#sheet .chkc'); if (c) { c.scrollIntoView({ block: 'center', behavior: 'smooth' }); glow(c, 250); } return; }
    if (!b.amount) return toast('Type the base bid first (Edit bid).');
    buzz(); b.to.forEach(t => { if (t.st === 'bid') { t.st = 'sent'; t.sent = today(); } }); toast('Marked sent. It turns amber after a week with no answer.'); return redraw(); }
  if (x === 'chk') { b.chk = b.chk || {}; b.chk[d.v] = !b.chk[d.v]; buzz(); return redraw(); }
  if (x === 'addp' || x === 'addm') { b.addenda = Math.max(0, (b.addenda || 0) + (x === 'addp' ? 1 : -1)); if (x === 'addp' && b.chk) b.chk.addenda = false; return redraw(); }
  if (x === 'gcwon') { const t = b.to[+d.i]; buzz(); b.to.forEach(o => { o.st = o === t ? 'won' : 'lost'; }); b.decided = today(); toast(`Won with ${coBy(t.co)?.name}. Mark which alternates they took.`); return redraw(); }
  if (x === 'gcdel') { b.to.splice(+d.i, 1); return redraw(); }
  // Not bidding: the GC dropped it, we're passing, or it shouldn't be here at all.
  if (x === 'nobid') { const r = el.getBoundingClientRect();
    ctxShow({ preventDefault() {}, clientX: r.left, clientY: r.bottom + 6 }, esc(b.name), [['nb_gc', X_I, "GC isn't bidding it"], ['nb_we', X_I, "We're not bidding it"], ['-'], ['nb_del', TRASH, 'Delete it']], a => sxRun(a));
    return; }
  if (x === 'nb_gc' || x === 'nb_we') { buzz(); const was = { stage: b.stage, decided: b.decided, lostWhy: b.lostWhy };
    b.stage = 'pass'; b.decided = today(); b.lostWhy = x === 'nb_gc' ? 'GC not bidding' : '';
    sSave('bid', b); render(); if ($('#sheet .bidp')) bidPage(b.id);
    toast(x === 'nb_gc' ? "Marked: GC isn't bidding it." : 'Marked as not bidding. Pick a reason if you like.', { label: 'Undo', fn: () => { Object.assign(b, was); sSave('bid', b); render(); if ($('#sheet .bidp')) bidPage(b.id); } });
    return; }
  if (x === 'nb_del') { buzz(); const i = S.data.bids.indexOf(b); if (i < 0) return;
    S.data.bids.splice(i, 1); sSave('bid', { id: b.id }, 'del'); if ($('#sheet .bidp')) closeSheet(); render();
    toast('Bid deleted.', { label: 'Undo', fn: () => { S.data.bids.splice(i, 0, b); sSave('bid', b); render(); } });
    return; }
  if (x === 'lostall') { buzz(); b.to.forEach(o => { o.st = 'lost'; }); b.decided = today(); return redraw(); }
  if (x === 'reopen') { b.stage = null; b.lostWhy = ''; b.to.forEach(o => { o.st = o.sent ? 'sent' : 'bid'; }); b.decided = ''; return redraw(); }
  if (x === 'lwhy') { b.lostWhy = b.lostWhy === d.v ? '' : d.v; return redraw(); }
  if (x === 'altok') { const a = b.alts[+d.i], v = d.v === undefined ? !a.ok : d.v === '1'; if (a.ok === v) return; a.ok = v; buzz(); return redraw(); }
  if (x === 'altadd') return sForm('alt', {});
  if (x === 'altedit') { const a = b.alts[+d.i]; return sForm('alt', { i: +d.i, name: a.name, amount: String(a.amount), ok: a.ok }); }
  if (x === 'altdel') { b.alts.splice(SAV.form.v.i, 1); SAV.form = null; return redraw(); }
  if (x === 'gcadd') return sForm('gcadd', {});
  if (x === 'mkjob') { if (!DEMO && !__PREVIEW__) return makeJobLive(b); const id = makeJob(b); buzz(); redraw(); return toast(`${id} added to Jobs under Coming up.`, { label: 'Open', fn: () => openFromSales(id) }); }
  if (x === 'openjob') return openFromSales(d.id);
  if (x === 'prop') { SAV.propTo = null; return propPage(b.id); }
  if (x === 'propto') { SAV.propTo = d.v; return propPage(b.id); }
  if (x === 'propback') return bidPage(b.id);
  if (x === 'propprint') { const t = document.title; document.title = `MPNW Proposal ${b.name}`; addEventListener('afterprint', () => { document.title = t; }, { once: true }); try { window.print(); } catch (er) { toast('Printing is off in this preview.'); } return; }
  if (x === 'stdedit') { const c = S.data.propCfg; return sForm('std', { incl: (c.incl || []).join('\n'), excl: (c.excl || []).join('\n'), terms: c.terms || '' }); }
  if (x === 'bedit') { SAV.back = 'bid'; return sForm('bid', { ...b, pw: b.pw ? '1' : '', needBond: b.needBond ? '1' : '', needCoi: b.needCoi ? '1' : '', amount: b.amount ? String(b.amount) : '' }); }
  if (x === 'pedit') { const p = pBy(SAV.p); SAV.back = 'p'; return sForm('person', { ...p, coName: coBy(p.co)?.name || '' }); }
  if (x === 'cedit') { const c = coBy(SAV.co); SAV.back = 'co'; return sForm('co', { ...c, ...(c.terms || {}) }); }
  if (x === 'padd') { SAV.back = 'co'; return sForm('person', { coName: coBy(d.co)?.name || '' }); }
  if (x === 'badd') { SAV.from = null; SAV.back = null; return sForm('bid', { due: addDays(today(), 7), coName: coBy(d.co)?.name || '' }); }
  if (x === 'fclose2') { const k = SAV.form?.kind, back = SAV.back; SAV.form = null;
    if (k === 'std') return propPage(SAV.bid); if (k === 'alt' || k === 'gcadd' || back === 'bid') return b ? bidPage(b.id) : closeSheet();
    if (back === 'p' && SAV.p) return personPage(SAV.p); if (back === 'co' && SAV.co) return coPage(SAV.co); return closeSheet(); }
  if (x === 'fsave2') return sFormSave();
});
document.addEventListener('input', e => { const el = e.target.closest('[data-sf]'); if (el && SAV.form) { SAV.form.v[el.dataset.sf] = el.value; if (el.dataset.sf === 'coName' && el.tagName === 'INPUT' && (S.data.cos || []).some(c => c.name === el.value)) { SAV.form.v.contact = ''; drawSForm(); } }
  if (e.target.id === 'sq2') { S.q = e.target.value; const pos = e.target.selectionStart; salesScreen(); salesChrome(); const q = $('#sq2'); q.focus(); q.setSelectionRange(pos, pos); } });
document.addEventListener('change', e => { const el = e.target.closest('select[data-sf]'); if (el && SAV.form) SAV.form.v[el.dataset.sf] = el.value; });
function openFromSales(id) { SAV.from = null; closeSheet(true); store.set('tab_sales', S.tab); store.set('side', 'field'); S.tab = 'jobs'; S.job = null; render('tab'); openJob(id); }

// Demo company: made-up bids, GCs and people, dated around today.
/* ---------- Admin > Costs (2026-12-14): Crew Hub is the one place for job and company-wide cost (Riley).
   Crew receipts and hours already flow in. The office adds what it downloads: supplier invoices, sub bills,
   insurance, phone, rent, bank or card exports (PDF, CSV, Excel, photos). Nothing connects to QuickBooks.
   Contract on a job = the won bid(s) linked to it, or a number typed on the job's cost page. ---------- */
const COST_CATS = ['Labor', 'Drive time', 'Materials', 'Subs', 'Equipment', 'Fuel', 'Vehicles', 'Meals & travel', 'Insurance', 'Office & phone', 'Rent & utilities', 'Other'];
Object.assign(CAT_COLOR, { 'Drive time': '#a3b1c6', Subs: '#b4532a', Vehicles: '#6366f1', 'Meals & travel': '#eba312', Insurance: '#d63d82', 'Office & phone': '#5aa02c', 'Rent & utilities': '#8b5cf6' });
const COST_KINDS = ['Invoice', 'Bill', 'Receipt'];
// Saving bills needs the sheet script from 2026-12-14 (it sends costs). Until it's pasted, Costs still adds up labor, receipts and vehicle service.
const costsReady = () => DEMO || __PREVIEW__ || Array.isArray(S.data?.costs);
const costsWait = () => { toast('Saving bills needs the new sheet script. Paste it, then try again.'); return true; };
const rcCat = c => ({ Food: 'Meals & travel', Lodging: 'Meals & travel' })[c] || (COST_CATS.includes(c) ? c : 'Other');
// Company overhead: no job, the hidden Overhead job, shop and drive time.
const ohJob = j => !j || j === 'P-00' || j === 'SHOP' || j === 'DRIVE' || jobById(j)?.type === 'Overhead';
const jobNm = j => !j || j === 'P-00' ? 'Company overhead' : j === 'SHOP' ? 'Shop' : j === 'DRIVE' ? 'Drive time' : jobById(j)?.name || j;
const costJobs = () => [...(S.data.jobs || []), ...(S.data.doneJobs || [])].filter(j => j.type !== 'Overhead' && j.id !== 'P-00');
const rcLines = () => (S.data.receipts || []).map(r => ({ src: 'rcpt', key: 'r' + r.row, row: r.row, date: r.date, job: r.job, sub: r.sub || '', cat: rcCat(r.cat), amount: +r.amount || 0, vendor: r.vendor || r.cat, note: r.notes || '', by: r.by || '', kind: 'Receipt', ref: '' }));
const cLines = () => (S.data.costs || []).map(c => ({ src: 'cost', key: c.id, ...c, amount: +c.amount || 0 }));
// Vehicle service logged under Overview › Vehicles (oil, tires, brakes) counts too, as company overhead.
const svLines = () => (S.data.service || []).filter(v => +v.cost).map(v => ({ src: 'svc', key: 's' + v.row, row: v.row, date: v.date, job: '', cat: 'Vehicles', amount: +v.cost, vendor: v.shop || v.type, note: [v.vehicle, v.type].filter(Boolean).join(' · '), by: v.by || '', kind: 'Service', ref: '' }));
const allCost = () => [...rcLines(), ...cLines(), ...svLines()];
const wonFor = id => (S.data.bids || []).filter(b => b.job === id && bStat(b) === 'won');
// The base contract: what you typed in wins (it can be fixed on any job); otherwise the won bid plus its accepted alternates.
const typedCt = id => +(S.data.costCt || {})[id] || 0;
const baseOf = id => typedCt(id) || wonFor(id).reduce((t, b) => t + bidValue(b), 0);
// Change orders: approved ones add to the contract (a deduct is negative); pending and rejected ones don't count yet.
const chgsFor = id => (S.data.chgs || []).filter(c => c.job === id).sort((a, b) => (+a.num || 0) - (+b.num || 0) || String(a.date).localeCompare(String(b.date)));
const chgSum = id => chgsFor(id).filter(c => c.status === 'Approved').reduce((t, c) => t + (+c.amount || 0), 0);
const contractOf = id => baseOf(id) + chgSum(id);
const sMoney0 = v => (v < 0 ? '−' : '+') + money0(Math.abs(v));
function laborIn(a, b) {
  const all = S.data.hours || [], split = otSplit(all), dt = driveTo(all, split), by = {}; let t = 0;
  for (const e of all) { if (e.date < a || e.date > b) continue; const s = split.get(e); if (!s) continue; const c = costOf(e, s), to = dt.get(e); t += c;
    if (to) to.forEach(([j, f]) => { by[j] = (by[j] || 0) + c * f; }); else by[e.job] = (by[e.job] || 0) + c; }
  return { t, by };
}
function jobSpend(id) {
  const lab = jobLabor(id), lines = allCost().filter(l => l.job === id), by = {}; if (lab.c - lab.d.c > 0.005) by.Labor = lab.c - lab.d.c; if (lab.d.c) by['Drive time'] = lab.d.c;
  lines.forEach(l => { by[l.cat] = (by[l.cat] || 0) + l.amount; });
  return { t: lab.c + lines.reduce((s, l) => s + l.amount, 0), by, lines, lab };
}
// Period for the Costs pages: this month, last month, this year, last 12 months. Kept per computer or phone.
const CPER = [['mo', 'This month'], ['lm', 'Last month'], ['ytd', 'This year'], ['12m', '12 months']];
function cRange(p = store.get('cper') || 'mo') {
  const t = today(), m0 = t.slice(0, 8) + '01', f = fromKey(m0), mo = n => keyOf(new Date(f.getFullYear(), f.getMonth() + n, 1)), mName = k => fromKey(k).toLocaleDateString('en-US', { month: 'long' });
  if (p === 'lm') return { p, a: mo(-1), b: addDays(m0, -1), name: mName(mo(-1)), prev: { a: mo(-2), b: addDays(mo(-1), -1), name: mName(mo(-2)) } };
  if (p === 'ytd') { const a = t.slice(0, 4) + '-01-01', ly = +t.slice(0, 4) - 1; return { p, a, b: t, name: 'this year', prev: { a: ly + '-01-01', b: ly + t.slice(4), name: 'same time last year' } }; }
  if (p === '12m') return { p, a: addDays(t, -364), b: t, name: 'the last 12 months' };
  const day = +t.slice(8), lmEnd = addDays(m0, -1);
  return { p: 'mo', a: m0, b: t, name: mName(m0), prev: { a: mo(-1), b: day <= +lmEnd.slice(8) ? mo(-1).slice(0, 8) + pad(day) : lmEnd, name: `${mName(mo(-1))} 1–${Math.min(day, +lmEnd.slice(8))}` } };
}
function cTotals(R) {
  const lab = laborIn(R.a, R.b), lines = allCost().filter(l => l.date >= R.a && l.date <= R.b), by = {}, oh = {}, jobs = {};
  let job = 0, ovh = 0;
  const add = (j, cat, v) => { by[cat] = (by[cat] || 0) + v; if (ohJob(j)) { ovh += v; oh[cat] = (oh[cat] || 0) + v; } else { job += v; jobs[j] = (jobs[j] || 0) + v; } };
  for (const [j, v] of Object.entries(lab.by)) add(j, 'Labor', v);
  lines.forEach(l => add(l.job, l.cat, l.amount));
  return { t: job + ovh, job, ovh, by, oh, jobs, lines, lab: lab.t };
}
const pctTxt = (n, o) => !o ? '' : `${n >= o ? '▲' : '▼'} ${Math.abs(Math.round((n - o) / o * 100))}%`;
const cperSeg = () => `<div class="seg2 cper" role="group" aria-label="Which dates">${CPER.map(([v, l]) => `<button data-cper="${v}" aria-pressed="${(store.get('cper') || 'mo') === v}">${l}</button>`).join('')}</div>`;
const catBar = (by, cats = COST_CATS) => { const cs = cats.filter(c => by[c] > 0); return `<div class="cbar">${cs.map(c => `<i style="flex:${by[c]};background:${CAT_COLOR[c]}"></i>`).join('')}</div>`; };
const catRows = (by, tot) => COST_CATS.filter(c => by[c] > 0).sort((a, b) => by[b] - by[a]).map(c => `<div class="ccr"><i style="background:${CAT_COLOR[c]}"></i><span>${c}</span><small>${tot ? Math.round(by[c] / tot * 100) : 0}%</small><b>${money0(by[c])}</b></div>`).join('');

function costsScreen() {
  const R = cRange(), s = S.q.trim().toLowerCase(), T = cTotals(R), P = R.prev && cTotals(R.prev), ph = 'Search vendors, jobs, notes';
  const head = desk() ? dBar('Costs', { search: ['sq2', ph],
    acts: `${cperSeg()}<button class="dbtn" data-cx="drop">${UP_I}Drop files</button><button class="dbtn pri" data-cx="add">${PLUS}Add a cost</button>` }) : sHead(ph);
  $('#app').innerHTML = `${head}<main class="w sales costs">${desk() ? '' : cperSeg()}
    ${ptabs('cst', [['co', 'Company', costCo(R, T, P)], ['job', 'By job', costByJob()], ['all', 'All costs', costAll(R, T, s), T.lines.length], ...(viewOnly() ? [] : [['drop', 'Drop files', costDrop(), CDROP.lines.length]])])}</main>`;
  if (s && PTAB.cst !== 'all') { PTAB.cst = 'all'; return costsScreen(); }
}
/* Gas totals (2026-12-17): every Fuel receipt and bill, this week (Mon to today) and this month, each next to the one before. */
function gasTotals() {
  const t = today(), w0 = mondayOf(t), m0 = t.slice(0, 8) + '01', lw = addDays(w0, -7), lm = keyOf(new Date(+t.slice(0, 4), +t.slice(5, 7) - 2, 1));
  const rc = S.data.receipts || [], fuel = allCost().filter(l => l.cat === 'Fuel');
  const sum = (a, b) => fuel.filter(l => l.date >= a && l.date <= b).reduce((n, l) => n + l.amount, 0);
  const gal = (a, b) => rc.filter(r => r.cat === 'Fuel' && r.date >= a && r.date <= b).reduce((n, r) => n + (+r.gallons || 0), 0);
  const weeks = []; for (let i = 7; i >= 0; i--) { const a = addDays(w0, -7 * i); weeks.push({ a, t: sum(a, addDays(a, 6)) }); }
  return { wk: sum(w0, t), lwk: sum(lw, addDays(w0, -1)), mo: sum(m0, t), lmo: sum(lm, addDays(m0, -1)), wg: gal(w0, t), mg: gal(m0, t), weeks, lmName: fmtDay(lm, { month: 'long' }) };
}
function gasPanel() {
  const g = gasTotals(), top = Math.max(...g.weeks.map(w => w.t), 1);
  return `<div class="gas2"><div><small>This week</small><b>${money0(g.wk)}</b><em>${g.wg ? g.wg.toFixed(1) + ' gal · ' : ''}Last week ${money0(g.lwk)}</em></div>
    <div><small>This month</small><b>${money0(g.mo)}</b><em>${g.mg ? g.mg.toFixed(1) + ' gal · ' : ''}${esc(g.lmName)} ${money0(g.lmo)}</em></div></div>
    <div class="gasw">${g.weeks.map((w, i) => `<div title="Week of ${fmtDay(w.a, { month: 'short', day: 'numeric' })}: ${money0(w.t)}"><i style="height:${Math.max(3, Math.round(w.t / top * 100))}%"${i === g.weeks.length - 1 ? ' class="now"' : ''}></i><small>${fmtDay(w.a, { month: 'numeric', day: 'numeric' })}</small></div>`).join('')}</div>
    <p class="cnote">Gas card receipts and fuel bills, by week (Monday start).</p>`;
}
function costCo(R, T, P) {
  const chg = P ? pctTxt(T.t, P.t) : '', sub = P ? `${chg ? chg + ' vs ' : 'vs '}${esc(R.prev.name)} (${money0(P.t)})` : `${money0(T.t / 12)} a month on average`;
  const dk = (l, v, sb, cls = '') => `<div class="dk${cls}"><span>${l}</span><b>${v}</b><small>${sb}</small></div>`;
  const kpi = desk() ? `<section class="dkpi ckpi">${dk('Spent', money0(T.t), sub, ' big')}${dk('On jobs', money0(T.job), `${T.t ? Math.round(T.job / T.t * 100) : 0}% of spending`)}${dk('Overhead', money0(T.ovh), 'not tied to a job')}${dk('Crew labor', money0(T.lab), 'from hours, with burden')}${dk('Bills and receipts', money0(T.t - T.lab), `${T.lines.length} line${T.lines.length === 1 ? '' : 's'}`)}</section>`
    : `<div class="card ltot bsum"><div class="bsum2"><div><div class="kick">Spent ${R.p === 'mo' ? 'this month' : esc(R.name)}</div><b>${money0(T.t)}</b><small>${sub}</small></div>
      <div><div class="kick">Overhead</div><b>${money0(T.ovh)}</b><small>not tied to a job</small></div></div>
      <div class="bst"><div><b>${money0(T.job)}</b><small>on jobs</small></div><div><b>${money0(T.lab)}</b><small>crew labor</small></div><div><b>${T.lines.length}</b><small>bills and receipts</small></div></div></div>`;
  // Six months side by side: job cost under overhead, so a heavy month stands out.
  const m0 = fromKey(today().slice(0, 8) + '01'), months = [];
  for (let i = 5; i >= 0; i--) { const a = keyOf(new Date(m0.getFullYear(), m0.getMonth() - i, 1)), b = keyOf(new Date(m0.getFullYear(), m0.getMonth() - i + 1, 0)), x = cTotals({ a, b: b > today() ? today() : b }); months.push({ a, ...x }); }
  const top = Math.max(...months.map(m => m.t), 1);
  const trend = `<div class="cmo">${months.map(m => `<div class="cmb" title="${fmtDay(m.a, { month: 'long' })}: ${money0(m.t)} (${money0(m.job)} jobs, ${money0(m.ovh)} overhead)"><b>${m.t >= 1000 ? '$' + (m.t / 1000).toFixed(m.t >= 1e5 ? 0 : 1) + 'k' : money0(m.t)}</b><div class="cmc"><i class="oh" style="height:${m.ovh / top * 100}%"></i><i style="height:${m.job / top * 100}%"></i></div><small>${fmtDay(m.a, { month: 'short' })}</small></div>`).join('')}</div>
    <div class="clg"><span><i style="background:var(--green)"></i>Jobs</span><span><i style="background:#9aa39c"></i>Overhead</span></div>`;
  const where = T.t ? `${catBar(T.by)}<div class="ccl">${catRows(T.by, T.t)}</div>` : dNone('Nothing spent in these dates yet.', ['data-cx="drop"', 'Drop in files']) || '<div class="empty">Nothing spent in these dates yet.</div>';
  // Overhead: the monthly average over the last year, so the fixed costs of running the company are easy to see.
  const Y = cTotals(cRange('12m')), oh = Object.entries(Y.oh).sort((a, b) => b[1] - a[1]);
  const ohList = oh.length ? `${oh.map(([c, v]) => `<div class="ccr"><i style="background:${CAT_COLOR[c]}"></i><span>${c}</span><small>${money0(v)} a year</small><b>${money0(v / 12)}<em>/mo</em></b></div>`).join('')}<div class="ccr tot"><span>Overhead a month</span><b>${money0(Y.ovh / 12)}</b></div>` : '<div class="empty">No overhead yet.</div>';
  const vend = {}; T.lines.forEach(l => { const k = l.vendor || 'Unknown'; vend[k] = (vend[k] || 0) + l.amount; });
  const vtop = Object.entries(vend).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const vList = vtop.length ? vtop.map(([v, n]) => `<button class="ccr ccv" data-cx="vend" data-v="${esc(v)}"><span>${esc(v)}</span><b>${money0(n)}</b></button>`).join('') : '<div class="empty">No bills or receipts in these dates.</div>';
  const pan = (t, h, x = '') => desk() ? `<section class="dpan cpan${x}"><h2>${t}</h2><div class="cpi">${h}</div></section>` : `<div class="sec">${t}</div><div class="card cpan${x}">${h}</div>`;
  return `${kpi}<div class="${desk() ? 'cgrid' : ''}">${pan(`Where it went · ${esc(R.name)}`, where)}${pan('Last 6 months', trend)}${pan('Overhead <span>monthly average, last 12 months</span>', ohList)}${pan('Gas <span>week and month</span>', gasPanel())}${pan(`Top vendors · ${esc(R.name)}`, vList)}</div>`;
}
function jobCostRow(j) {
  const sp = jobSpend(j.id), ct = contractOf(j.id), pct = ct ? sp.t / ct * 100 : 0, done = j.status === 'Complete';
  const flag = !ct ? '' : pct > 100 ? 'over' : !done && pct > 85 ? 'watch' : '';
  return { j, sp, ct, pct, done, flag, left: ct - sp.t };
}
function costByJob() {
  const rows = costJobs().map(jobCostRow).filter(r => r.ct || r.sp.t || r.j.status !== 'Complete');
  if (!rows.length) return '<p class="empty sempty">No jobs yet.</p>';
  const bar = r => `<span class="cjb ${r.flag}"><i style="width:${Math.min(100, r.pct)}%"></i></span>`;
  const lft = r => !r.ct ? '<span class="mu">No contract</span>' : r.left < 0 ? `<span class="cov">${money0(-r.left)} over</span>` : `${money0(r.left)}${r.done ? '<small>profit</small>' : '<small>left</small>'}`;
  const st = r => r.done ? 'Done' : r.j.status === 'Not Started' ? 'Coming up' : 'Going';
  const sumC = rows.reduce((t, r) => t + r.ct, 0), sumS = rows.filter(r => r.ct).reduce((t, r) => t + r.sp.t, 0);
  const top = `<p class="cnote">Whole job, start to finish: crew labor (with burden) plus every receipt, invoice and bill on it. Contract is the won bid, or the number you type on the job.</p>`;
  if (desk()) return `${top}${dTable('cjobs', [['job', 'Job'], ['st', 'Status', 'nw'], ['ct', 'Contract', 'n'], ['sp', 'Spent', 'n'], ['bar', 'Used', 'nw'], ['left', 'Left', 'n']], rows.map(r => ({ a: `data-cx="job" data-id="${esc(r.j.id)}"`,
    c: { job: `<b>${esc(r.j.name)}</b><small>${esc(r.j.id)}${r.j.gc ? ' · ' + esc(r.j.gc) : ''}</small>`, st: st(r), ct: ie(`ct|${r.j.id}|t`, r.ct || '', r.ct ? money0(r.ct) : '<span class="mu">–</span>', 'money'), sp: money0(r.sp.t), bar: r.ct ? `${bar(r)}<small>${Math.round(r.pct)}%</small>` : '', left: lft(r) },
    v: { job: r.j.name, st: st(r), ct: r.ct, sp: r.sp.t, bar: r.ct ? r.pct : -1, left: r.ct ? r.left : null } })), ['bar', 'desc'])}
    <p class="cfoot">Jobs with a contract: ${money0(sumC)} contracted, ${money0(sumS)} spent so far.</p>`;
  const grp = (t, l) => l.length ? `<div class="sec">${t}</div><div class="card cjl">${l.map(r => `<button class="cjr" data-cx="job" data-id="${esc(r.j.id)}"><span class="cjn"><b>${esc(r.j.name)}</b><small>${money0(r.sp.t)} spent${r.ct ? ` of ${money0(r.ct)}` : ''}</small></span><span class="cjv ${r.flag}">${lft(r)}</span>${r.ct ? bar(r) : ''}</button>`).join('')}</div>` : '';
  return `${top}${grp('Going', rows.filter(r => !r.done && r.j.status !== 'Not Started'))}${grp('Coming up', rows.filter(r => r.j.status === 'Not Started'))}${grp('Done', rows.filter(r => r.done))}`;
}
const CFL = [['all', 'All'], ['job', 'Job costs'], ['oh', 'Overhead'], ['bill', 'Bills'], ['rcpt', 'Crew receipts'], ['svc', 'Vehicle service'], ['vend', 'By vendor'], ['cat', 'By category']];
function costRow(l, noJob) {
  return `<button class="rc" data-cx="line" data-k="${esc(l.key)}"><span class="rcd"><small>${fmtDay(l.date, { month: 'short' })}</small>${+String(l.date).slice(8, 10) || ''}</span>
    <span class="rcm"><b>${esc(l.vendor || l.cat)}</b><small>${esc([noJob ? '' : jobNm(l.job), l.sub, l.cat, l.src === 'rcpt' ? (l.by ? first(l.by) + "'s receipt" : 'Receipt') : l.src === 'svc' ? l.note + ' service' : l.kind + (l.ref ? ' ' + l.ref : '')].filter(Boolean).join(' · '))}</small></span><span class="rca">${money(l.amount)}</span></button>`;
}
function costAll(R, T, s) {
  const f = CFL.some(c => c[0] === store.get('cfl')) ? store.get('cfl') : 'all';
  const match = (x, k) => k === 'all' || k === 'vend' || k === 'cat' || (k === 'job' ? !ohJob(x.job) : k === 'oh' ? ohJob(x.job) : k === 'bill' ? x.src === 'cost' : x.src === k);
  const base = s ? T.lines.filter(x => sq(s, x.vendor, x.note, x.ref, x.cat, jobNm(x.job), x.job, x.by)) : T.lines;
  let l = base.filter(x => match(x, f));
  l.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);
  const sum = l.reduce((t, x) => t + x.amount, 0);
  // Tabs, each with its count, instead of filter chips. "By vendor" and "By category" group the same lines.
  const chips = `<div class="ptabs cflt" role="tablist">${CFL.map(([v, t]) => { const n = v === 'vend' ? new Set(base.map(x => (x.vendor || x.cat).toLowerCase())).size : v === 'cat' ? new Set(base.map(x => x.cat)).size : base.filter(x => match(x, v)).length;
    return `<button role="tab" data-cfl="${v}" aria-selected="${f === v}">${t}${n ? `<span class="ptn">${n}</span>` : ''}</button>`; }).join('')}</div>`;
  const tot = `<div class="cst"><span>${l.length} line${l.length === 1 ? '' : 's'}${s ? ` matching “${esc(S.q.trim())}”` : ''}</span><b>${money(sum)}</b></div>`;
  const note = '<p class="cnote">Crew labor isn\'t listed line by line here. It\'s in Company and on each job.</p>';
  if (f === 'vend' || f === 'cat') {
    const g = {}; for (const x of l) { const k = f === 'vend' ? (x.vendor || x.cat) : x.cat, o = g[k.toLowerCase()] ||= { k, t: 0, n: 0, last: '', cat: x.cat, jobs: new Set() }; o.t += x.amount; o.n++; if (x.date > o.last) o.last = x.date; o.jobs.add(ohJob(x.job) ? 'Overhead' : jobNm(x.job)); }
    const rows = Object.values(g).sort((a, b) => b.t - a.t);
    const lab = f === 'vend' ? 'Vendor' : 'Category', dot = o => `<span class="ccd"><i style="background:${CAT_COLOR[o.cat] || '#8a938c'}"></i>${esc(o.k)}</span>`;
    if (desk()) return `${chips}${tot}${dTable('c' + f, [['k', lab], ['n', 'Lines', 'n'], ['jobs', 'Jobs'], ['last', 'Last', 'nw'], ['pct', 'Share', 'n'], ['t', 'Total', 'n']], rows.map(o => ({ a: f === 'vend' ? `data-cx="vend" data-v="${esc(o.k)}"` : '',
      c: { k: f === 'cat' ? dot(o) : `<b>${esc(o.k)}</b>`, n: String(o.n), jobs: `<small>${esc([...o.jobs].slice(0, 3).join(', '))}${o.jobs.size > 3 ? ` +${o.jobs.size - 3}` : ''}</small>`, last: shortD(o.last), pct: sum ? Math.round(o.t / sum * 100) + '%' : '', t: money(o.t) },
      v: { k: o.k.toLowerCase(), n: o.n, jobs: o.jobs.size, last: o.last, pct: o.t, t: o.t } })), ['t', 'desc'], 'Nothing in these dates.')}${note}`;
    return `${chips}${tot}<div class="card rcl">${rows.length ? rows.map(o => `<button class="rc cg"${f === 'vend' ? ` data-cx="vend" data-v="${esc(o.k)}"` : ''}><span class="rcm"><b>${esc(o.k)}</b><small>${o.n} line${o.n === 1 ? '' : 's'} · last ${shortD(o.last)}</small></span><span class="rca">${money(o.t)}</span></button>`).join('') : '<div class="empty">Nothing in these dates.</div>'}</div>${note}`;
  }
  if (desk()) return `${chips}${tot}${dTable('call', [['date', 'Date', 'nw'], ['vendor', 'Vendor'], ['job', 'Job'], ['cat', 'Category', 'nw'], ['kind', 'Type', 'nw'], ['amt', 'Amount', 'n']], l.map(x => ({ a: `data-cx="line" data-k="${esc(x.key)}"`,
    c: (() => { const e = x.src === 'cost', k = `cost|${x.key}|`, jobH = ohJob(x.job) ? '<span class="mu">Overhead</span>' : esc(jobNm(x.job)), catH = `<span class="ccd"><i style="background:${CAT_COLOR[x.cat]}"></i>${esc(x.cat)}</span>`;
      return { date: e ? ie(k + 'date', x.date, shortD(x.date), 'date') : shortD(x.date), vendor: e ? `${ie(k + 'vendor', x.vendor || '', `<b>${esc(x.vendor || x.cat)}</b>`)}${ie(k + 'note', x.note || '', x.note ? `<small>${esc(x.note)}</small>` : ieOn() ? '<small class="mu iep">add a note</small>' : '')}` : `<b>${esc(x.vendor || x.cat)}</b>${x.note ? `<small>${esc(x.note)}</small>` : ''}`,
        job: e ? ie(k + 'job', x.job || '', jobH, 'select', ieJobOpts()) : jobH, cat: e ? ie(k + 'cat', x.cat, catH, 'select', COST_CATS.filter(c => c !== 'Labor' && c !== 'Drive time')) : catH, kind: x.src === 'rcpt' ? `Receipt${x.by ? `<small>${esc(first(x.by))}</small>` : ''}` : x.src === 'svc' ? `Vehicle service<small>${esc(x.note)}</small>` : `${esc(x.kind)}${x.ref ? `<small>${esc(x.ref)}</small>` : ''}`, amt: e ? ie(k + 'amount', x.amount, money(x.amount), 'money') : money(x.amount) }; })(),
    v: { date: x.date, vendor: (x.vendor || '').toLowerCase(), job: jobNm(x.job), cat: x.cat, kind: x.kind, amt: x.amount } })), ['date', 'desc'], ['Nothing in these dates.', ['data-cx="drop"', 'Drop in files']])}${note}`;
  return `${chips}${tot}<div class="card rcl">${l.length ? l.map(costRow).join('') : '<div class="empty">Nothing in these dates.</div>'}</div>${note}`;
}

/* One job's costs: contract, spent, left, where it went, crew labor and every bill and receipt.
   The same view shows on the job page (Field › Costs tab) and as a page from Admin › Costs › By job, so they always match. */
/* Sub-jobs (parts of one job, like the TIs inside Lacamas Tech): hours, labor and receipts tagged to each part.
   A won bid counts for a part when its name has the part's name in it. Drive time charged to the job isn't split by part. */
function subStats(j) {
  const id = j.id, all = S.data?.hours || [], split = otSplit(all), P = {};
  const get = k => P[k] ||= { name: k, h: 0, lab: 0, mat: 0, days: new Set(), ppl: new Set(), lines: 0 };
  subsOf(id).forEach(get);
  for (const e of all) { if (e.job !== id) continue; const s = split.get(e); if (!s) continue; const x = get(e.sub || ''); x.h += s.reg + s.ot; x.lab += costOf(e, s); x.days.add(e.date); x.ppl.add(e.who); }
  if (canEdit()) for (const l of allCost()) { if (l.job !== id) continue; const x = get(l.sub || ''); x.mat += l.amount; x.lines++; }
  const won = canEdit() ? wonFor(id) : [], parts = Object.values(P).filter(x => x.name || x.h || x.mat);
  parts.forEach(x => { x.t = x.lab + x.mat; x.bids = x.name ? won.filter(b => String(b.name || '').toLowerCase().includes(x.name.toLowerCase())) : []; x.ct = x.bids.reduce((t, b) => t + bidValue(b), 0); const d = [...x.days].sort(); x.first = d[0]; x.last = d[d.length - 1]; });
  return parts.sort((a, b) => (!a.name) - (!b.name) || subsOf(id).indexOf(a.name) - subsOf(id).indexOf(b.name));
}
// Compact "By sub-job" block on the job's Costs.
function subCostRows(j) {
  const parts = subStats(j).filter(x => x.t || x.name); if (!subsOf(j.id).length || !parts.length) return '';
  return `<div class="sec">By sub-job</div><div class="card sbjc">${parts.map(x => `<div class="sbjr"><span><b>${esc(x.name || 'Not tagged to a part')}</b><small>${[x.h ? hrsL(x.h) + ' · labor ' + money0(x.lab) : '', x.mat ? 'receipts ' + money0(x.mat) : ''].filter(Boolean).join(' · ') || 'Nothing yet'}${x.ct ? ` · bid ${money0(x.ct)}` : ''}</small></span><b>${money0(x.t)}</b></div>`).join('')}</div>`;
}
// Computer job page, Sub-jobs tab: one card per part.
function subTab(j) {
  const parts = subStats(j), ed = canEdit(), f = d => fmtDay(d, { month: 'short', day: 'numeric' });
  const card = x => `<section class="dcard sbj"><div class="dch"><h3>${esc(x.name || 'Not tagged to a part')}</h3>${x.first ? `<span class="mu">${x.first === x.last ? f(x.first) : f(x.first) + ' – ' + f(x.last)}</span>` : ''}</div>
    <div class="sbk"><div><small>Hours</small><b>${x.h ? hrs(x.h) : '–'}</b><em>${x.days.size ? x.days.size + ' day' + (x.days.size > 1 ? 's' : '') : 'none yet'}</em></div>
      ${ed ? `<div><small>Labor</small><b>${money0(x.lab)}</b></div><div><small>Receipts</small><b>${money0(x.mat)}</b><em>${x.lines ? x.lines + ' line' + (x.lines > 1 ? 's' : '') : ''}</em></div><div><small>Total</small><b>${money0(x.t)}</b>${x.ct ? `<em>of ${money0(x.ct)} bid</em>` : ''}</div>` : ''}</div>
    ${x.ppl.size ? `<div class="dsc">${crewChips([...x.ppl])}</div>` : ''}
    ${ed && x.bids.length ? `<div class="cjba">${x.bids.map(b => `<button class="lnk" data-sx="bid" data-id="${b.id}">${BID_I}${esc(b.name)} · ${money0(bidValue(b))}</button>`).join('')}</div>` : ''}</section>`;
  const D = ed ? jobLabor(j.id).d : { h: 0 };
  return `<div class="sbjg">${parts.map(card).join('')}</div>${D.h ? `<p class="cnote">Drive time charged to this job (${hrsL(D.h)}, ${money0(D.c)}) isn't split by part.</p>` : ''}
    <p class="cnote">Crew pick the part when they sign in. Receipts pick it on the receipt. Change the list of parts with Edit job.</p>`;
}
function jobCostView(j, inPage) {
  const id = j.id, r = jobCostRow(j), sp = r.sp, won = wonFor(id), ppl = Object.entries(sp.lab.ppl).sort((a, b) => b[1].c - a[1].c);
  const lines = sp.lines.slice().sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount), shown = S.allRcpt === id ? lines : lines.slice(0, 8);
  const adds = `<span class="cjad"><button class="addl" data-cx="radd" data-job="${esc(id)}">+ Receipt</button>${salesOn() ? `<button class="addl" data-cx="add" data-job="${esc(id)}">+ Bill</button>` : ''}</span>`;
  const head = inPage ? '' : `<div class="sech"><div class="sec">Costs <span class="only">only you and editors see this</span></div>${lines.length ? '' : adds}</div>`;
  if (!sp.t && !r.ct && !chgsFor(id).length) return `${head}<div class="card rcl">${dNone('No costs yet. Crew labor, receipts and bills for this job add up here.', ['data-cx="radd" data-job="' + esc(id) + '"', 'Add a receipt'], 'dnr') || '<div class="empty">No costs yet.</div>'}</div>`;
  const cos = chgsFor(id), coT = chgSum(id), coN = cos.filter(c => c.status === 'Approved').length, base = baseOf(id);
  const alts = won.flatMap(b => (b.alts || []).map((a, i) => [b, a, i]));
  const ctTxt = (typedCt(id) ? 'typed in' : won.length ? `from the won bid${won.length > 1 ? 's' : ''}${won.some(b => (b.alts || []).some(a => a.ok)) ? ' + alternates' : ''}` : 'no contract yet') + (coN ? `${base ? ' + ' : ''}${coN} change order${coN > 1 ? 's' : ''}` : '');
  const coSec = `<div class="sech"><div class="sec">Change orders${cos.length ? ` · ${cos.length}` : ''}</div><button class="addl" data-cx="chadd" data-job="${esc(id)}">+ Change order</button></div>
    <div class="card rcl cos">${cos.length ? cos.map(c => ieOn() ? (() => { const k = `chg|${c.id}|`;
      return `<div class="rc ied"><span class="rcd cono"><small>CO</small>${ie(k + 'num', c.num || '', esc(c.num || '–'))}</span>
      <span class="rcm">${ie(k + 'desc', c.desc || '', `<b>${esc(c.desc || 'Change order')}</b>`)}<small>${ie(k + 'date', c.date || '', c.date ? shortD(c.date) : 'date', 'date')} · ${ie(k + 'status', c.status, `<span class="cost2 ${c.status === 'Pending' ? 'pend' : c.status === 'Rejected' ? 'rej' : 'ok'}">${c.status}</span>`, 'select', CHG_ST)}${c.note ? ' · ' : ' '}${ie(k + 'note', c.note || '', c.note ? esc(c.note) : '<span class="mu iep">note</span>')}</small></span>
      <span class="rca${c.status !== 'Approved' ? ' mu' : ''}">${ie(k + 'amount', c.amount, sMoney0(+c.amount || 0), 'money')}</span><button class="icb3 cox" data-cx="ch" data-id="${esc(c.id)}" aria-label="More for this change order">${PENCIL}</button></div>`; })() : `<button class="rc" data-cx="ch" data-id="${esc(c.id)}"><span class="rcd cono"><small>CO</small>${esc(c.num || '–')}</span>
      <span class="rcm"><b>${esc(c.desc || 'Change order')}</b><small>${esc([c.date ? shortD(c.date) : '', c.note].filter(Boolean).join(' · '))}${c.status !== 'Approved' ? ` <span class="cost2 ${c.status === 'Pending' ? 'pend' : 'rej'}">${c.status}</span>` : ''}</small></span>
      <span class="rca${c.status !== 'Approved' ? ' mu' : ''}">${sMoney0(+c.amount || 0)}</span></button>`).join('')
      + (coN ? `<div class="cst cot"><span>Base ${base ? money0(base) : '–'} + change orders</span><b>${sMoney0(coT)}</b></div>` : '')
      : '<div class="empty">No change orders yet. Add one when the GC approves extra (or less) work, and the contract updates.</div>'}</div>`;
  const kpi = `<div class="card cjk"><div class="cjk3"><div><small>Contract</small><b>${ie(`ct|${id}|t`, r.ct || '', r.ct ? money0(r.ct) : '–', 'money')}</b><em>${ctTxt}</em></div><div><small>Spent</small><b>${money0(sp.t)}</b><em>${r.ct ? Math.round(r.pct) + '% of contract' : 'so far'}</em></div>
    <div><small>${r.done ? 'Profit' : 'Left'}</small><b class="${r.left < 0 ? 'cov' : ''}">${r.ct ? (r.left < 0 ? '−' : '') + money0(Math.abs(r.left)) : '–'}</b><em>${r.ct ? (r.left < 0 ? 'over the contract' : r.done ? Math.round(r.left / r.ct * 100) + '% margin' : 'before it eats into profit') : ''}</em></div></div>
    ${r.ct ? `<span class="cjb big ${r.flag}"><i style="width:${Math.min(100, r.pct)}%"></i></span>` : ''}
    ${alts.length ? `<div class="cjalt"><div class="cjah">Alternates on the won bid${alts.length > 1 ? 's' : ''}${typedCt(id) ? ' <em>(your typed contract is used instead)</em>' : ''}</div>${alts.map(([b, a, i]) => `<div class="cjar"><span><b>${esc(a.name || 'Alternate')}</b><small>+${money0(+a.amount || 0)}</small></span><span class="altc" role="group" aria-label="Did they take it?"><button class="chip${a.ok ? '' : ' on'}" data-sx="jalt" data-id="${esc(b.id)}" data-i="${i}" data-v="0" aria-pressed="${!a.ok}">Not taken</button><button class="chip ok${a.ok ? ' on' : ''}" data-sx="jalt" data-id="${esc(b.id)}" data-i="${i}" data-v="1" aria-pressed="${!!a.ok}">Accepted</button></span></div>`).join('')}</div>` : ''}
    <div class="cjba">${won.map(b => `<button class="lnk" data-sx="bid" data-id="${b.id}">${BID_I}Open the won bid${won.length > 1 ? ' to ' + esc(coBy(wonTo(b)?.co)?.name || '') : ''} · ${money0(bidValue(b))}</button>`).join('')}<button class="lnk" data-cx="ct" data-id="${esc(id)}">${PENCIL}${r.ct ? 'Edit contract' : 'Type the contract amount'}</button></div></div>`;
  const where = sp.t ? `<div class="card cpan">${catBar(sp.by)}<div class="ccl">${catRows(sp.by, sp.t)}</div></div>` : '';
  const D = sp.lab.d, split = D.h ? `<div class="jls"><div><small>Job labor</small><b>${money0(sp.lab.c - D.c)}</b><em>${hrsL(sp.lab.h - D.h)}</em></div><div class="drv"><small>Drive time</small><b>${money0(D.c)}</b><em>${hrsL(D.h)}</em></div>
    <span class="cbar"><i style="flex:${sp.lab.c - D.c};background:${CAT_COLOR.Labor}"></i><i style="flex:${D.c};background:${CAT_COLOR['Drive time']}"></i></span><p>Drive time on days the crew also worked this prevailing wage job.</p></div>` : '';
  const labor = sp.lab.h ? `<div class="sec">Crew labor · ${hrsL(sp.lab.h)}</div><div class="card jlab">${split}${ppl.map(([n, p]) => `<div class="jlp"><i class="av" style="background:${avColor(n)}">${esc(n[0])}</i><span>${esc(first(n))}${p.dh ? `<small class="jdh">${hrsL(p.dh)} drive</small>` : ''}</span><small>${hrsL(p.h)}</small><b>${money0(p.c)}</b></div>`).join('')}</div>` : '';
  const list = `<div class="sech"><div class="sec">Bills and receipts · ${lines.length}</div>${adds}</div><div class="card rcl">${lines.length ? shown.map(l => costRow(l, true)).join('') + (lines.length > shown.length ? `<button class="lnk more" data-cx="rall" data-job="${esc(id)}">Show all ${lines.length}</button>` : '') : '<div class="empty">No bills or receipts on this job yet.</div>'}</div>`;
  const bySub = subCostRows(j);
  if (desk() && inPage) return `<div class="dcols"><div class="dmain">${kpi}${coSec}${list}</div><aside class="dside">${bySub}<div class="sec">Where it went</div>${where || '<div class="card"><div class="empty">Nothing yet.</div></div>'}${labor}</aside></div>`;
  return `${head}${kpi}${coSec}${bySub}${where ? `<div class="sec">Where it went</div>${where}` : ''}${labor}${list}`;
}
function costJobPage(id) {
  const j = jobById(id); if (!j) return; S.cjob = id;
  showSheet(`<div class="ov" data-act="sclose"><div class="sheet pg ed cjp" role="dialog" aria-modal="true" aria-labelledby="cjH">
    <div class="sh"><h2 id="cjH">${esc(j.name)}</h2><button class="done" data-act="sclose">Done</button></div>
    <p class="sub">${esc([j.id, j.gc, j.status === 'Complete' ? 'Done' : j.status].filter(Boolean).join(' · '))}</p>${jobCostView(j, true)}
    <div class="btns one"><button class="btn" data-cx="openjob" data-id="${esc(id)}">${BRIEF}Open the job</button></div></div></div>`);
}
// After a change, redraw wherever the job's costs are showing: the Admin page, or the job page underneath.
const costRedraw = () => { if (S.cjob && $('#sheet .cjp, #pgkeep .cjp')) costJobPage(S.cjob); else render(); };
// The contract on a job that has no won bid in the hub (older jobs, T&M, work that came in without a bid).
function ctForm(j) {
  const cur = (S.data.costCt || {})[j] || '';
  showSheet(`<div class="ov" data-act="sclose"><div class="sheet ed" role="dialog" aria-modal="true" aria-labelledby="ctH">
    <div class="sh"><h2 id="ctH">Contract amount</h2><button class="done" data-act="sclose">Cancel</button></div>
    <p class="sub fsub">${(() => { const w = wonFor(j).reduce((t, b) => t + bidValue(b), 0); return w ? `The won bid for ${esc(jobNm(j))} comes to ${money0(w)} (base + accepted alternates). Type a different base contract to use instead, or clear it to go back to the bid.` : `${esc(jobNm(j))} has no won bid in the hub. Type the base contract.`; })()} Change orders go on top.</p>
    <label class="fl">Contract<span class="amt"><i>$</i><input id="ctv" inputmode="decimal" placeholder="0" value="${esc(cur)}" autocomplete="off"></span></label>
    <div class="btns one"><button class="btn go" data-cx="ctsave">Save</button></div></div></div>`);
  setTimeout(() => $('#ctv')?.focus(), 60);
}
/* Add or edit a change order on a job. Approved ones count toward the contract right away. */
let CH = null;
function chForm(c) {
  const n = chgsFor(c.job).reduce((m, x) => Math.max(m, +x.num || 0), 0);
  CH = { id: c.id || null, err: '', del: false, v: { job: c.job || '', num: c.num ?? (c.id ? '' : String(n + 1)), date: c.date || today(), desc: c.desc || '', amount: c.amount ? String(Math.abs(c.amount)) : '', sign: c.amount < 0 ? 'ded' : 'add', status: c.status || 'Approved', note: c.note || '' } };
  drawCH();
}
function drawCH() {
  const v = CH.v, opt = (val, l, sel) => `<option value="${esc(val)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
  showSheet(`<div class="ov" data-act="sclose"><div class="sheet ed" role="dialog" aria-modal="true" aria-labelledby="chH">
    <div class="sh"><h2 id="chH">${CH.id ? 'Edit change order' : 'Add a change order'}</h2><button class="done" data-act="sclose">Cancel</button></div>
    <label class="fl">Job<select data-ch="job">${costJobs().map(j => opt(j.id, `${j.id} · ${j.name}`, j.id === v.job)).join('')}</select></label>
    <div class="f2"><label class="fl">Amount<span class="amt"><i>$</i><input data-ch="amount" inputmode="decimal" placeholder="0.00" value="${esc(v.amount)}" autocomplete="off"></span></label>
      <label class="fl">Adds or takes off<select data-ch="sign">${opt('add', 'Adds to the contract', v.sign !== 'ded')}${opt('ded', 'Deduct (takes off)', v.sign === 'ded')}</select></label></div>
    <label class="fl">What it's for<input data-ch="desc" value="${esc(v.desc)}" placeholder="Extra coat on the warehouse walls, added doors…" autocomplete="off"></label>
    <div class="f2"><label class="fl">CO #<input data-ch="num" value="${esc(v.num)}" autocomplete="off" placeholder="1"></label>
      <label class="fl">Date<input type="date" data-ch="date" value="${esc(v.date)}"></label></div>
    <div class="f2"><label class="fl">Status<select data-ch="status">${['Approved', 'Pending', 'Rejected'].map(x => opt(x, x === 'Pending' ? 'Pending (not counted yet)' : x === 'Rejected' ? 'Rejected (not counted)' : 'Approved', x === v.status)).join('')}</select></label>
      <label class="fl">Note<input data-ch="note" value="${esc(v.note)}" placeholder="Optional: GC's CO #, who approved it" autocomplete="off"></label></div>
    ${CH.err ? `<p class="ferr" role="alert">${esc(CH.err)}</p>` : ''}
    <div class="btns ${CH.id ? '' : 'one'}"><button class="btn go" data-cx="chsave">Save</button>${CH.id ? `<button class="btn del" data-cx="chdel">${CH.del ? 'Tap again to delete' : 'Delete'}</button>` : ''}</div></div></div>`);
  if (!CH.id) setTimeout(() => $('[data-ch="amount"]')?.focus(), 60);
}
function chSave() {
  if (!costsReady()) return costsWait();
  const v = CH.v, a0 = Math.round(+String(v.amount || '').replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1') * 100) / 100, a = a0 < 0 || v.sign === 'ded' ? -Math.abs(a0) : a0;
  if (!a) { CH.err = 'Type the amount, like 2400.'; return drawCH(); }
  if (!v.job) { CH.err = 'Pick the job.'; return drawCH(); }
  const list = S.data.chgs ||= [], o = CH.id ? list.find(c => c.id === CH.id) : { id: 'g' + Date.now().toString(36), by: S.me };
  Object.assign(o, { job: v.job, num: v.num.trim(), date: v.date, desc: v.desc.trim(), amount: a, status: v.status, note: v.note.trim() });
  if (!CH.id) list.push(o); sSave('chg', o); CH = null; buzz();
  toast(o.status === 'Approved' ? `Change order saved. ${jobNm(o.job)} contract is now ${money0(contractOf(o.job))}.` : `Change order saved as ${o.status.toLowerCase()}. It won't count until it's approved.`);
  closeSheet(); costRedraw();
}
/* Add or edit one cost (an invoice, bill or receipt the office typed or dropped in). Crew receipts open their own form. */
let CF = null;
function costForm(c) {
  CF = { id: c.id || null, err: '', del: false, v: { date: c.date || today(), vendor: c.vendor || '', amount: c.amount ? String(c.amount) : '', job: c.job ?? '', cat: c.cat || 'Materials', kind: c.kind || 'Invoice', ref: c.ref || '', note: c.note || '', file: c.file || '' } };
  drawCF();
}
function drawCF() {
  const v = CF.v, opt = (val, l, sel) => `<option value="${esc(val)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
  showSheet(`<div class="ov" data-act="sclose"><div class="sheet ed" role="dialog" aria-modal="true" aria-labelledby="cfH">
    <div class="sh"><h2 id="cfH">${CF.id ? 'Edit cost' : 'Add a cost'}</h2><button class="done" data-act="sclose">Cancel</button></div>
    <div class="f2"><label class="fl">Amount<span class="amt"><i>$</i><input data-cf="amount" inputmode="decimal" placeholder="0.00" value="${esc(v.amount)}" autocomplete="off"></span></label>
      <label class="fl">Date<input type="date" data-cf="date" value="${esc(v.date)}"></label></div>
    <label class="fl">Vendor<input data-cf="vendor" value="${esc(v.vendor)}" placeholder="Sherwin-Williams, Verizon, a sub…" autocomplete="off" list="dl-vend"><datalist id="dl-vend">${[...new Set(allCost().map(l => l.vendor).filter(Boolean))].sort().map(x => `<option value="${esc(x)}">`).join('')}</datalist></label>
    <label class="fl">Job<select data-cf="job">${opt('', 'Company overhead (no job)', !v.job)}${costJobs().map(j => opt(j.id, `${j.id} · ${j.name}`, j.id === v.job)).join('')}</select></label>
    <div class="f2"><label class="fl">Category<select data-cf="cat">${COST_CATS.filter(c => c !== 'Labor' && c !== 'Drive time').map(c => opt(c, c, c === v.cat)).join('')}</select></label>
      <label class="fl">Type<select data-cf="kind">${COST_KINDS.map(c => opt(c, c, c === v.kind)).join('')}</select></label></div>
    <div class="f2"><label class="fl">Invoice or bill #<input data-cf="ref" value="${esc(v.ref)}" autocomplete="off" placeholder="Optional"></label><label class="fl">Note<input data-cf="note" value="${esc(v.note)}" autocomplete="off" placeholder="Optional"></label></div>
    ${v.file ? `<p class="cnote cff">${DOC_I}From ${esc(v.file)}</p>` : ''}
    ${CF.err ? `<p class="ferr" role="alert">${esc(CF.err)}</p>` : ''}
    <div class="btns ${CF.id ? '' : 'one'}"><button class="btn go" data-cx="fsave">Save</button>${CF.id ? `<button class="btn del" data-cx="fdel">${CF.del ? 'Tap again to delete' : 'Delete'}</button>` : ''}</div></div></div>`);
}
function cfSave() {
  if (!costsReady()) return costsWait();
  const v = CF.v, a = amt(v.amount);
  if (!a) { CF.err = 'Type the amount, like 412.80.'; return drawCF(); }
  if (!v.date) { CF.err = 'Pick the date on the bill.'; return drawCF(); }
  const list = S.data.costs ||= [], o = CF.id ? list.find(c => c.id === CF.id) : { id: 'c' + Date.now().toString(36), by: S.me, added: today() };
  Object.assign(o, { date: v.date, vendor: v.vendor.trim(), amount: a, job: v.job, cat: v.cat, kind: v.kind, ref: v.ref.trim(), note: v.note.trim(), file: v.file });
  if (!CF.id) list.push(o); sSave('cost', o); const back = S.cjob && $('#sheet .cjp, #pgkeep .cjp'); CF = null; buzz(); toast(`Saved ${money(a)} ${ohJob(o.job) ? 'to overhead' : 'to ' + jobNm(o.job)}.`);
  closeSheet(); render(); if (back) costJobPage(S.cjob);
}

/* Drop files: PDFs (supplier invoices, sub bills, statements), CSV or Excel exports (bank, card, QuickBooks reports
   downloaded by hand) and photos. Each file is read right here on this computer or phone, then every line it found
   waits in a review list (job, category, duplicate check) until Save. Nothing is sent anywhere to read it. */
const CDROP = { files: [], lines: [], busy: 0 };
const VENDORS = [[/sherwin[\s-]*williams/i, 'Sherwin-Williams', 'Materials'], [/rodda/i, 'Rodda Paint', 'Materials'], [/miller paint/i, 'Miller Paint', 'Materials'], [/benjamin moore/i, 'Benjamin Moore', 'Materials'],
  [/\bppg\b/i, 'PPG Paints', 'Materials'], [/kelly[\s-]*moore/i, 'Kelly-Moore', 'Materials'], [/home depot/i, 'Home Depot', 'Materials'], [/lowe'?s/i, "Lowe's", 'Materials'], [/parker paint/i, 'Parker Paint', 'Materials'],
  [/sunbelt/i, 'Sunbelt Rentals', 'Equipment'], [/united rentals/i, 'United Rentals', 'Equipment'], [/herc rentals/i, 'Herc Rentals', 'Equipment'], [/scaffold/i, null, 'Equipment'],
  [/chevron/i, 'Chevron', 'Fuel'], [/\bshell\b/i, 'Shell', 'Fuel'], [/\barco\b/i, 'Arco', 'Fuel'], [/76 station|\bunion 76\b/i, '76', 'Fuel'], [/fred meyer fuel|costco gas/i, null, 'Fuel'],
  [/verizon/i, 'Verizon', 'Office & phone'], [/t-?mobile/i, 'T-Mobile', 'Office & phone'], [/comcast|xfinity/i, 'Comcast', 'Office & phone'], [/google workspace|microsoft 365|adobe|liscio/i, null, 'Office & phone'],
  [/insurance|state farm|liberty mutual|travelers|the hartford|\bL&I\b|labor (and|&) industries/i, null, 'Insurance'],
  [/les schwab|jiffy lube|o'?reilly|napa auto|ford credit|toyota financial|\bdmv\b|department of licensing/i, null, 'Vehicles'], [/\brent\b|lease|clark public utilities|\bpud\b|nw natural|waste connections/i, null, 'Rent & utilities'],
  [/subcontract|pay app(lication)?\b|schedule of values/i, null, 'Subs']];
const MONS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const DATE_RX = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b|\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/i;
function parseD(s) {
  if (s instanceof Date) return isNaN(s) ? '' : keyOf(s);
  const m = String(s || '').match(DATE_RX); if (!m) return '';
  let y, mo, d;
  if (m[1]) [y, mo, d] = [+m[1], +m[2], +m[3]]; else if (m[4]) [mo, d, y] = [+m[4], +m[5], +m[6]]; else [mo, d, y] = [MONS[m[7].slice(0, 3).toLowerCase()], +m[8], +m[9]];
  if (y < 100) y += 2000; if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y > 2000 && y < 2100)) return '';
  return `${y}-${pad(mo)}-${pad(d)}`;
}
const parseAmt = s => { const t = String(s ?? '').trim(); if (!t) return null; const neg = /^\(.*\)$/.test(t) || /^-|-\s*\$|\$\s*-/.test(t) || /\bCR$/i.test(t), n = parseFloat(t.replace(/[^\d.]/g, '')); return isNaN(n) ? null : neg ? -n : n; };
function guessVendor(text) { const v = VENDORS.find(x => x[0].test(text)); return v || null; }
// A job is matched by its number, its name, or its street address anywhere in the text.
function findJob(text) {
  const T = ' ' + String(text || '').toLowerCase().replace(/\s+/g, ' ') + ' ';
  for (const j of costJobs()) {
    const nm = String(j.name || '').toLowerCase(), street = String(j.address || '').split(',')[0].toLowerCase().trim();
    if (new RegExp(`\\b${j.id.toLowerCase().replace(/[-]/g, '\\-')}\\b`).test(T)) return j.id;
    if (nm.length >= 4 && T.includes(nm)) return j.id;
    if (street.length >= 8 && /^\d/.test(street) && T.includes(street)) return j.id;
  }
  for (const j of costJobs()) { const w = String(j.name || '').toLowerCase().split(/\s+/).filter(x => x.length > 3).slice(0, 2).join(' '); if (w.length >= 8 && T.includes(w)) return j.id; }
  return '';
}
function catFrom(text) {
  const t = String(text || '').toLowerCase();
  return /subcontract|contract labor/.test(t) ? 'Subs' : /material|paint|supplies|coating/.test(t) ? 'Materials' : /fuel|gas(oline)?\b|diesel/.test(t) ? 'Fuel' : /insurance|bond|workers comp|l&i/.test(t) ? 'Insurance'
    : /equipment|rental|tool/.test(t) ? 'Equipment' : /auto|vehicle|truck|repair|maint/.test(t) ? 'Vehicles' : /meal|travel|lodging|hotel|food/.test(t) ? 'Meals & travel'
    : /phone|internet|software|office|subscription|accounting|legal|professional/.test(t) ? 'Office & phone' : /rent|utilit|lease|power|water|garbage/.test(t) ? 'Rent & utilities' : '';
}
// One PDF or photo = one bill. Totals: the labelled total wins (amount due, balance due, invoice total), else the largest dollar figure.
function readBill(text, file) {
  const T = String(text || '').replace(/ /g, ' '), v = guessVendor(T);
  const lab = /(total\s+amount\s+due|amount\s+due|balance\s+due|total\s+due|invoice\s+total|grand\s+total|total\s+amount|amount\s+paid|\btotal\b)\s*:?\s*(?:usd)?\s*\$?\s*(-?[\d,]+\.\d{2})/ig;
  let best = null, rank = 99; for (const m of T.matchAll(lab)) { const r = ['total amount due', 'amount due', 'balance due', 'total due', 'invoice total', 'grand total', 'total amount', 'amount paid', 'total'].indexOf(m[1].toLowerCase().replace(/\s+/g, ' ')); if (r >= 0 && r <= rank) { rank = r; best = parseAmt(m[2]); } }
  if (best == null) { const all = [...T.matchAll(/\$\s?([\d,]+\.\d{2})/g)].map(m => parseAmt(m[1])); if (all.length) best = Math.max(...all); }
  const dm = T.match(/(?:invoice|bill|statement|order|transaction)?\s*date\s*:?\s*([^\n]{6,24})/i), date = (dm && parseD(dm[1])) || parseD(T);
  const ref = (T.match(/(?:invoice|inv|bill|statement)\s*(?:#|no\.?|number|num)\s*:?\s*([A-Z0-9][A-Z0-9-]{2,})/i) || [])[1] || '';
  const firstLine = T.split('\n').map(s => s.trim()).find(s => /[a-z]{3}/i.test(s) && !/invoice|statement|receipt|page \d/i.test(s)) || '';
  const vendor = v?.[1] || firstLine.slice(0, 40) || file.replace(/\.[^.]+$/, '');
  const job = findJob(T), cat = /subcontract|pay app/i.test(T) ? 'Subs' : v?.[2] || catFrom(T) || 'Materials';
  return { date, vendor, amount: best != null ? Math.abs(best) : '', ref, job, cat, kind: /\binvoice\b/i.test(T) ? 'Invoice' : /\bbill\b|statement/i.test(T) ? 'Bill' : 'Receipt' };
}
// CSV or a spreadsheet: one line per row. Finds the header row, then date, amount (or debit), vendor, memo, job and account columns.
const HDR = { date: /^(transaction |posted |posting |invoice |bill )?date$|^date\b/i, amount: /^(amount|total|debit|net amount|paid|charge|cost|amount \(usd\)|open balance|original amount)$/i, debit: /^debit/i, credit: /^credit/i,
  vendor: /^(vendor|payee|name|merchant|supplier|from|vendor name|payee name)$/i, memo: /^(description|memo|memo\/description|details|note|notes|transaction description)$/i, job: /^(customer|job|project|customer:job|customer\/project|class)$/i, cat: /^(account|category|expense account|split|type of expense|expense category)$/i, ref: /^(num|no\.?|ref|ref no\.?|invoice( #| no\.?)?|bill no\.?|check( #| no\.?)?|doc( #)?)$/i };
function readRows(rows, file) {
  const norm = r => r.map(x => String(x ?? '').trim());
  let hi = -1, col = {};
  for (let i = 0; i < Math.min(rows.length, 20) && hi < 0; i++) { const r = norm(rows[i]), c = {};
    r.forEach((h, k) => { for (const [f, rx] of Object.entries(HDR)) if (c[f] == null && rx.test(h)) { c[f] = k; break; } });
    if (c.date != null && (c.amount != null || c.debit != null)) { hi = i; col = c; } }
  if (hi < 0) return { err: "Couldn't find Date and Amount columns." };
  const raw = rows.slice(hi + 1).map(norm).filter(r => r.some(Boolean) && !/^total/i.test(r[0] || '') && !/^total/i.test(r[1] || ''));
  const amtOf = r => col.debit != null ? (parseAmt(r[col.debit]) ? Math.abs(parseAmt(r[col.debit])) : col.credit != null && parseAmt(r[col.credit]) ? -Math.abs(parseAmt(r[col.credit])) : null) : parseAmt(r[col.amount]);
  const vals = raw.map(amtOf).filter(n => n), negs = vals.filter(n => n < 0).length, bank = col.debit == null && negs > vals.length * .6;  // bank and card exports show spending as minus
  const out = [];
  for (const r of raw) {
    const d = parseD(r[col.date]), a = amtOf(r); if (!d || !a) continue;
    if (bank ? a > 0 : a < 0) continue;  // deposits, payments to the card, refunds
    const memo = col.memo != null ? r[col.memo] : '', vtxt = col.vendor != null && r[col.vendor] ? r[col.vendor] : memo, v = guessVendor(vtxt + ' ' + memo), acct = col.cat != null ? r[col.cat] : '';
    out.push({ date: d, vendor: (v?.[1] || vtxt || '').replace(/\s{2,}/g, ' ').slice(0, 60), amount: Math.abs(a), ref: col.ref != null ? r[col.ref] : '', job: findJob(`${col.job != null ? r[col.job] : ''} ${memo}`),
      cat: catFrom(acct) || v?.[2] || catFrom(memo) || 'Other', kind: bank ? 'Receipt' : 'Bill', note: memo && memo !== vtxt ? memo.slice(0, 80) : '' });
  }
  return { lines: out };
}
function csvParse(txt) {
  const d = (txt.split('\n')[0].match(/\t/g) || []).length > (txt.split('\n')[0].match(/,/g) || []).length ? '\t' : ',', out = []; let row = [], f = '', q = false;
  for (let i = 0; i < txt.length; i++) { const c = txt[i];
    if (q) { if (c === '"') { if (txt[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === d) { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && txt[i + 1] === '\n') i++; row.push(f); out.push(row); row = []; f = ''; } else f += c; }
  if (f || row.length) { row.push(f); out.push(row); }
  return out;
}
// The PDF and Excel readers are big, so they only download the first time a file needs them.
const VEND = {}, vurl = f => new URL('vendor/' + f, location.href).href;
const vScript = f => VEND[f] ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = vurl(f); s.onload = ok; s.onerror = () => { delete VEND[f]; no(new Error('load')); }; document.head.append(s); });
async function pdfText(buf) {
  const pdfjs = await (VEND.pdf ||= import(vurl('pdf.min.mjs')).catch(e => { delete VEND.pdf; throw e; }));
  pdfjs.GlobalWorkerOptions.workerSrc = vurl('pdf.worker.min.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise; let out = '';
  for (let p = 1; p <= Math.min(doc.numPages, 12); p++) { const tc = await (await doc.getPage(p)).getTextContent(); out += tc.items.map(i => i.str + (i.hasEOL ? '\n' : ' ')).join('') + '\n'; }
  return out;
}
async function readFile(file) {
  const n = file.name, ext = (n.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '', fx = { name: n, n: 0, err: '' };
  CDROP.files.push(fx); CDROP.busy++; drawDrop();
  try {
    let got = [];
    if (ext === 'pdf' || file.type === 'application/pdf') { const t = await pdfText(await file.arrayBuffer());
      got = [t.replace(/\s/g, '').length < 20 ? { vendor: n.replace(/\.[^.]+$/, ''), amount: '', date: '', job: '', cat: 'Materials', kind: 'Invoice', ref: '', scan: true } : readBill(t, n)]; }
    else if (ext === 'csv' || ext === 'txt' || ext === 'tsv' || file.type === 'text/csv') { const r = readRows(csvParse(await file.text()), n); if (r.err) throw new Error(r.err); got = r.lines; }
    else if (['xlsx', 'xls', 'xlsm', 'ods'].includes(ext)) { await vScript('xlsx.core.min.js'); const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
      for (const sn of wb.SheetNames) { const r = readRows(XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: false, dateNF: 'yyyy-mm-dd', defval: '' }), n); if (r.lines) got.push(...r.lines); }
      if (!got.length) throw new Error("Couldn't find Date and Amount columns."); }
    else if (/^image\//.test(file.type) || ['jpg', 'jpeg', 'png', 'heic', 'webp'].includes(ext)) got = [{ vendor: '', amount: '', date: file.lastModified ? keyOf(new Date(file.lastModified)) : today(), job: '', cat: 'Materials', kind: 'Receipt', ref: '', photo: true }];
    else throw new Error('Drop a PDF, CSV, Excel file or a photo.');
    const tc = v => /[a-z]/.test(v) ? v : v.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
    got.forEach(l => { l.file = n; l.vendor = tc(l.vendor || ''); if (l.amount !== '' && l.amount != null) l.amount = (+l.amount).toFixed(2); l.on = true; l.id = 'd' + Math.random().toString(36).slice(2, 9); if (!l.job && ['Insurance', 'Office & phone', 'Rent & utilities'].includes(l.cat)) l.job = ''; CDROP.lines.push(l); });
    fx.n = got.length;
  } catch (e) { fx.err = /load|import|fetch/i.test(e.message) ? "Couldn't load the file reader. Check the signal and try again." : e.message || "Couldn't read this file."; }
  CDROP.busy--; dupMark(); drawDrop();
}
// Possible duplicates: same amount within 3 days of something already saved (or already in this batch), or the same invoice number.
function dupMark() {
  const have = allCost(), seen = [];
  for (const l of CDROP.lines) {
    const a = +l.amount || 0, vk = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5), sameV = o => !vk(l.vendor) || !vk(o.vendor) || vk(o.vendor) === vk(l.vendor);
    const near = o => a && Math.abs((+o.amount || 0) - a) < .01 && l.date && o.date && Math.abs(dDiff(o.date, l.date)) <= 3 && sameV(o);
    const d = have.find(o => near(o) || (l.ref && o.ref && o.ref === l.ref && (o.vendor || '') === (l.vendor || ''))) || seen.find(near);
    const was = !!l.dup; l.dup = d ? `${d.vendor || d.cat} ${money(d.amount)} on ${shortD(d.date)}${d.src === 'rcpt' ? ` (${first(d.by)}'s receipt)` : d.src === 'svc' ? ' (vehicle service log)' : d.file && !d.src ? ' (in this batch)' : ''}` : '';
    if (l.dup && !was && !l.touched) l.on = false; seen.push(l);
  }
}
function costDrop() {
  const L2 = CDROP.lines, on = L2.filter(l => l.on), need = on.filter(l => !+l.amount || !l.date), opt = (val, t, sel) => `<option value="${esc(val)}"${sel ? ' selected' : ''}>${esc(t)}</option>`;
  const zone = `<label class="cdz" data-cdz><input type="file" id="cdf" multiple accept=".pdf,.csv,.tsv,.txt,.xlsx,.xls,.xlsm,.ods,image/*" hidden>${UP_I}<b>${desk() ? 'Drop files here' : 'Pick files'}</b>
    <span>Supplier invoices, sub bills, insurance, phone and rent bills (PDF), bank or card exports (CSV or Excel), receipt photos.</span><em class="dbtn pri">${desk() ? 'or choose files' : 'Choose files'}</em></label>`;
  const files = CDROP.files.length ? `<div class="cdfs">${CDROP.files.map(f => `<span class="cdfi${f.err ? ' bad' : ''}">${DOC_I}<b>${esc(f.name)}</b><small>${f.err ? esc(f.err) : f.n == null || (CDROP.busy && !f.n) ? 'Reading…' : `${f.n} line${f.n === 1 ? '' : 's'}`}</small></span>`).join('')}</div>` : '';
  if (!L2.length) return `${zone}${files}<p class="cnote">Files are read right here. Nothing goes to QuickBooks. You check every line before it saves.</p>`;
  const jobs = costJobs().filter(j => j.status !== 'Complete' || L2.some(l => l.job === j.id));
  const row = (l, i) => `<div class="cdl${l.on ? '' : ' off'}${l.dup ? ' dup' : ''}"><label class="cdk"><input type="checkbox" data-cdl="${i}|on"${l.on ? ' checked' : ''} aria-label="Save this line"></label>
    <div class="cdg"><input class="cdv" data-cdl="${i}|vendor" value="${esc(l.vendor)}" placeholder="Vendor" aria-label="Vendor"><span class="amt"><i>$</i><input data-cdl="${i}|amount" inputmode="decimal" value="${esc(l.amount)}" placeholder="0.00" aria-label="Amount"></span>
      <input type="date" data-cdl="${i}|date" value="${esc(l.date)}" aria-label="Date"><select data-cdl="${i}|cat" aria-label="Category">${COST_CATS.filter(c => c !== 'Labor' && c !== 'Drive time').map(c => opt(c, c, c === l.cat)).join('')}</select>
      <select class="cdj" data-cdl="${i}|job" aria-label="Job">${opt('', 'Company overhead (no job)', !l.job)}${jobs.map(j => opt(j.id, j.name, j.id === l.job)).join('')}</select></div>
    <small class="cdm">${esc(l.file)}${l.ref ? ' · #' + esc(l.ref) : ''}${l.photo ? ' · type the amount from the photo' : l.scan ? ' · scanned PDF, type the amount' : ''}${l.dup ? `<b class="cdd">Already in? ${esc(l.dup)}</b>` : ''}</small></div>`;
  return `${zone}${files}<div class="cdh"><b>${L2.length} line${L2.length === 1 ? '' : 's'} found</b><span>${L2.filter(l => l.dup).length ? `${L2.filter(l => l.dup).length} look already in, so they start unticked. ` : ''}Check the job and category, then save.</span></div>
    <div class="card cdlist">${L2.map(row).join('')}</div>
    ${need.length ? `<p class="ferr">${need.length} ticked line${need.length === 1 ? ' needs' : 's need'} an amount and date.</p>` : ''}
    <div class="btns"><button class="btn go" data-cx="dsave"${!on.length || need.length ? ' disabled' : ''}>Save ${on.length} cost${on.length === 1 ? '' : 's'} · ${money(on.reduce((t, l) => t + (+l.amount || 0), 0))}</button><button class="btn" data-cx="dclear">Clear</button></div>`;
}
function drawDrop() { const p = document.querySelector('[data-ptp="cst|drop"]'); if (!p || S.tab !== 'cost') return; const y = scrollY; p.innerHTML = costDrop(); document.querySelectorAll('[data-ptab="cst|drop"] .ptn').forEach(x => { x.textContent = CDROP.lines.length || ''; }); scrollTo(0, y); }
function dropSave() {
  if (!costsReady()) return costsWait();
  const on = CDROP.lines.filter(l => l.on && +l.amount && l.date), list = S.data.costs ||= [];
  on.forEach((l, i) => { const o = { id: 'c' + Date.now().toString(36) + i, date: l.date, vendor: (l.vendor || '').trim(), amount: +(+l.amount).toFixed(2), job: l.job, cat: l.cat, kind: l.kind, ref: l.ref || '', note: l.note || '', file: l.file, by: S.me, added: today() }; list.push(o); sSave('cost', o); });
  const n = on.length, tot = on.reduce((t, l) => t + +l.amount, 0); CDROP.lines = []; CDROP.files = []; buzz();
  PTAB.cst = 'all'; render(); scrollTo(0, 0); toast(`Saved ${n} cost${n === 1 ? '' : 's'} · ${money(tot)}.`);
}
document.addEventListener('click', e => {
  const c = e.target.closest('[data-cper], [data-cfl], [data-cx]'); if (!c) return; const d = c.dataset;
  if (d.cper) { buzz(); store.set('cper', d.cper); return render(); }
  if (d.cfl) { buzz(); store.set('cfl', d.cfl); return render(); }
  const x = d.cx;
  if (x === 'close') { S.cjob = null; return closeSheet(); }
  if (x === 'costs') { buzz(); PTAB.cst = 'co'; store.set('tab_sales', 'cost'); if (side() !== 'sales') setSide('sales'); S.tab = 'cost'; S.q = ''; scrollTo(0, 0); return render('tab'); }
  if (x === 'radd') return rcptForm({ job: d.job || '' });
  if (x === 'rall') { S.allRcpt = d.job; return S.job === d.job && !$('#sheet .cjp') ? render() : costJobPage(d.job); }
  if (x === 'drop') { PTAB.cst = 'drop'; if (S.tab !== 'cost') { S.tab = 'cost'; } closeSheet(); return render(); }
  if (x === 'add') return costForm({ job: d.job || '' });
  if (x === 'job') { buzz(); return costJobPage(d.id); }
  if (x === 'vend') { S.q = d.v; PTAB.cst = 'all'; store.set('cfl', 'all'); return render(); }
  if (x === 'openjob') { S.cjob = null; return openFromSales(d.id); }
  if (x === 'ct') { S.ctJob = d.id || S.cjob; return ctForm(S.ctJob); }
  if (x === 'ctsave') { if (!costsReady()) return costsWait(); const j = S.ctJob, v = amt($('#ctv')?.value); (S.data.costCt ||= {})[j] = v; sSave('costct', { id: j, amount: v }); buzz(); closeSheet(); toast(v ? `Contract set to ${money0(v)}.` : wonFor(j).length ? 'Contract back to the won bid.' : 'Contract cleared.'); return costRedraw(); }
  if (x === 'line') { const l = allCost().find(o => o.key === d.k); if (!l) return; if (l.src === 'rcpt') return rcptForm((S.data.receipts || []).find(r => r.row === l.row)); if (l.src === 'svc') return svcForm((S.data.service || []).find(v => v.row === l.row) || {}); return costForm(l); }
  if (x === 'fsave') return cfSave();
  if (x === 'chadd') return chForm({ job: d.job || S.cjob || '' });
  if (x === 'ch') { const c = (S.data.chgs || []).find(o => o.id === d.id); return c && chForm(c); }
  if (x === 'chsave') return chSave();
  if (x === 'chdel') { if (!costsReady()) return costsWait(); if (!CH.del) { CH.del = true; return drawCH(); } const list = S.data.chgs, i = list.findIndex(o => o.id === CH.id), gone = list[i]; list.splice(i, 1); sSave('chg', { id: gone.id }, 'del'); CH = null; closeSheet(); costRedraw();
    return toast('Change order deleted.', { label: 'Undo', fn: () => { list.push(gone); sSave('chg', gone); costRedraw(); } }); }
  if (x === 'fdel') { if (!costsReady()) return costsWait(); if (!CF.del) { CF.del = true; return drawCF(); } const list = S.data.costs, i = list.findIndex(o => o.id === CF.id), gone = list[i]; list.splice(i, 1); sSave('cost', { id: gone.id }, 'del'); const back = S.cjob && $('#pgkeep .cjp'); CF = null; closeSheet(); render(); if (back) costJobPage(S.cjob);
    return toast('Cost deleted.', { label: 'Undo', fn: () => { list.push(gone); sSave('cost', gone); render(); } }); }
  if (x === 'dsave') return dropSave();
  if (x === 'dclear') { CDROP.lines = []; CDROP.files = []; return drawDrop(); }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.cf && CF) CF.v[t.dataset.cf] = t.value;
  if (t.dataset.ch && CH) CH.v[t.dataset.ch] = t.value;
  if (t.dataset.cdl) { const [i, k] = t.dataset.cdl.split('|'), l = CDROP.lines[+i]; if (!l) return; l.touched = true; l[k] = t.type === 'checkbox' ? t.checked : t.value;
    if (k === 'on' || k === 'amount' || k === 'date') { if (k !== 'on') dupMark(); const pos = t.selectionStart; drawDrop(); if (k !== 'on') { const n = document.querySelector(`[data-cdl="${i}|${k}"]`); n?.focus(); try { n?.setSelectionRange(pos, pos); } catch (x) {} } } }
});
document.addEventListener('change', e => { const t = e.target;
  if (t.dataset.cf && CF) CF.v[t.dataset.cf] = t.value;
  if (t.dataset.ch && CH) CH.v[t.dataset.ch] = t.value;
  if (t.id === 'cdf' && t.files?.length) { [...t.files].forEach(readFile); t.value = ''; } });
// Computer: drag files from the desktop or the Downloads bar onto the Costs page (any tab of it).
document.addEventListener('dragover', e => { if (S.tab !== 'cost' || !e.dataTransfer?.types?.includes('Files')) return; e.preventDefault(); document.documentElement.classList.add('cdrag'); });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.documentElement.classList.remove('cdrag'); });
document.addEventListener('drop', e => { if (S.tab !== 'cost' || !e.dataTransfer?.files?.length) return; e.preventDefault(); document.documentElement.classList.remove('cdrag');
  if (PTAB.cst !== 'drop') { PTAB.cst = 'drop'; render(); } [...e.dataTransfer.files].forEach(readFile); });

/* Demo company: a year of overhead and job bills so every Costs page has something on it. */
function demoCosts(d) {
  (d.receipts || []).filter(r => r.job === 'D-103').forEach((r, i) => { r.sub = i % 2 ? 'T&M' : 'Regular'; });  // receipts tagged to a part of the job
  const t = today(), m0 = fromKey(t.slice(0, 8) + '01'), out = [], D = n => addDays(t, n);
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, id = () => 'dc' + out.length;
  const add = (date, vendor, amount, job, cat, kind, ref = '', note = '') => { if (date <= t) out.push({ id: id(), date, vendor, amount: Math.round(amount * 100) / 100, job, cat, kind, ref, note, by: d.demoUser }); };
  for (let i = 11; i >= 0; i--) {
    const y = m0.getFullYear(), m = m0.getMonth() - i, k = n => keyOf(new Date(y, m, n));
    add(k(1), 'Pacific Shop Rentals', 1450, '', 'Rent & utilities', 'Bill', '', 'Shop and yard');
    add(k(3), 'Northwest Contractors Insurance', 1862.5, '', 'Insurance', 'Bill', '', 'General liability + auto');
    add(k(8), 'Verizon', 286 + Math.round(rnd() * 40), '', 'Office & phone', 'Bill');
    add(k(12), 'Clark Public Utilities', 140 + Math.round(rnd() * 90), '', 'Rent & utilities', 'Bill');
    add(k(15), 'Ford Credit', 812.4, '', 'Vehicles', 'Bill', '', 'F-250 payment');
    add(k(20), 'Bookkeeping & payroll service', 325, '', 'Office & phone', 'Bill');
  }
  const sw = (n, job, amt, note) => add(D(n), 'Sherwin-Williams', amt, job, 'Materials', 'Invoice', 'SW' + (4400 + out.length), note);
  sw(-58, 'D-098', 3480.22, 'Duration exterior, 40 gal'); sw(-44, 'D-098', 1215.6); sw(-38, 'D-101', 2860.4, 'ProMar 200, 55 gal'); sw(-24, 'D-101', 1974.15); sw(-9, 'D-101', 842.3);
  sw(-30, 'D-103', 1388.9); sw(-12, 'D-103', 655.75); sw(-40, 'D-102', 6420, 'Macropoxy 646 + Sher-Glass'); sw(-15, 'D-102', 3910.5);
  add(D(-35), 'Sunbelt Rentals', 1840, 'D-102', 'Equipment', 'Invoice', 'SB-77310', '60 ft boom lift, 2 weeks'); add(D(-14), 'Sunbelt Rentals', 920, 'D-102', 'Equipment', 'Invoice', 'SB-78102', 'Boom lift, 1 week');
  add(D(-26), 'Columbia Blast & Coat', 14800, 'D-102', 'Subs', 'Invoice', '1043', 'Abrasive blast, clarifier 1'); add(D(-6), 'Columbia Blast & Coat', 9650, 'D-102', 'Subs', 'Invoice', '1051', 'Abrasive blast, clarifier 2');
  add(D(-50), 'Rapid Scaffold Co.', 2650, 'D-098', 'Equipment', 'Invoice', 'RS-2290', 'Scaffold, north elevation'); add(D(-20), 'Rodda Paint', 486.3, 'D-104', 'Materials', 'Invoice', '88213');
  add(D(-18), 'Home Depot', 212.48, 'D-104', 'Materials', 'Receipt'); add(D(-3), 'Home Depot', 96.12, '', 'Equipment', 'Receipt', '', 'Shop tools');
  d.costs = out;
  d.costCt = { 'D-101': 61500, 'D-103': 23800, 'D-104': 47200, 'D-098': 38900 };
  d.chgs = [{ id: 'dg1', job: 'D-101', num: '1', date: D(-20), desc: 'Paint the added storage room', amount: 3850, status: 'Approved', note: 'GC CO #4', by: d.demoUser },
    { id: 'dg2', job: 'D-101', num: '2', date: D(-6), desc: 'Delete exterior stain at canopy', amount: -1200, status: 'Approved', note: '', by: d.demoUser },
    { id: 'dg3', job: 'D-101', num: '3', date: D(-1), desc: 'Extra coat on gym walls', amount: 2240, status: 'Pending', note: 'Waiting on the architect', by: d.demoUser }];
}

function demoSales(d) {
  const t = today(), D = n => addDays(t, n);
  d.cos = [['c1', 'Ridgeline Construction', 'GC', 'Vancouver', { pay: 'Net 30', ret: 5, days: 41, daysN: 14, coi: D(160), msa: D(-300) }], ['c2', 'Northfork Contractors', 'GC', 'Ridgefield', { pay: 'Net 45', ret: 5, days: 52, daysN: 8, coi: D(18), msa: D(-500) }],
    ['c3', 'Summit Builders', 'GC', 'Camas', { pay: 'Net 30', ret: 0, days: 28, daysN: 11, coi: D(220), msa: '' }], ['c4', 'Cascade General', 'GC', 'Longview', { pay: 'Pay when paid', ret: 5, days: 63, daysN: 6, coi: D(-4), msa: D(-200) }],
    ['c5', 'Evergreen Builders', 'GC', 'Portland', { pay: 'Net 30', ret: 5, days: 35, daysN: 3, coi: D(90), msa: D(-40) }], ['c6', 'Pacific Crest Construction', 'GC', 'Salem', { pay: 'Net 30', ret: 10 }],
    ['c7', 'Lakeview Property Group', 'Property manager', 'Vancouver', { pay: 'Due on completion', ret: 0, days: 12, daysN: 2 }], ['c8', 'The Hendersons', 'Homeowner', 'Battle Ground', { pay: 'Half down, half on completion' }]]
    .map(([id, name, kind, cty, terms]) => ({ id, name, kind, city: cty, terms }));
  d.cos[0].notes = 'Bids due 2 PM sharp through their portal. Dana likes a call after every walk-through.';
  d.people = [['p1', 'Dana Price', 'Superintendent', 'c1', '360-555-0142', 'dana@ridgeline.example'], ['p2', 'Tom Alvarez', 'Estimator', 'c1', '360-555-0177', 'bids@ridgeline.example'],
    ['p3', 'Marcus Webb', 'Plant contact', 'c2', '360-555-0187', ''], ['p4', 'Kara Lindqvist', 'Project manager', 'c2', '360-555-0191', 'kara@northfork.example'],
    ['p5', 'Mia Torres', 'Property manager', 'c3', '360-555-0129', 'mia@summit.example'], ['p6', 'Ben Okafor', 'Estimator', 'c3', '360-555-0135', 'estimating@summit.example'],
    ['p7', 'Ray Kim', 'Project manager', 'c4', '360-555-0163', 'ray@cascadegc.example'], ['p8', 'Sofia Grant', 'Estimator', 'c5', '503-555-0118', 'sofia@evergreen.example'],
    ['p9', 'Jake Moreno', 'Superintendent', 'c5', '503-555-0156', ''], ['p10', 'Hannah Lee', 'Precon manager', 'c6', '503-555-0104', 'hlee@pacificcrest.example'],
    ['p11', 'Greg Holt', 'Owner', 'c7', '360-555-0171', 'greg@lakeviewpg.example'], ['p12', 'Linda Henderson', 'Homeowner', 'c8', '360-555-0148', '']]
    .map(([id, name, role, co, phone, email]) => ({ id, name, role, co, phone, email }));
  d.people[1].notes = 'Send bids to the bids@ inbox, cc Dana.';
  const T = (co, contact, st = 'bid', sent = '') => ({ co, contact, st, sent });
  const B = (id, name, to, address, o) => ({ id, name, to, address, type: 'Commercial', chk: {}, alts: [], addenda: 0, ...o });
  d.bids = [
    B('n1', 'Kalama Fire Station 3 Seismic Upgrade', [T('c4', 'p7')], '120 N 1st St, Kalama, WA 98625', { stage: 'new', got: t, due: D(19), dueTime: '11 AM', walk: D(6), pw: true, mail: '#', type: 'Interior + Exterior' }),
    B('n2', 'Salmon Creek Fire Station 7', [T('c6', 'p10')], '11000 NE 117th Ave, Vancouver, WA 98682', { stage: 'new', got: D(-1), due: D(9), pw: true, mail: '#', gotBy: 'Jordan Lee' }),
    B('n3', 'Hockinson Middle School Gym Repaint', [T('c1', 'p2')], '15916 NE 182nd Ave, Brush Prairie, WA 98606', { stage: 'new', got: D(-2), due: D(23), dueTime: '2 PM', pw: true, mail: '#', type: 'Interior' }),
    B('b1', 'Fircrest Middle School Gym', [T('c1', 'p2'), T('c5', 'p8')], '5400 NE 72nd Ave, Vancouver, WA 98661', { due: D(1), dueTime: '2 PM', walk: D(-3), pw: true, type: 'Interior', needBond: true, addenda: 2, chk: { addenda: true, form: true }, amount: 64800,
      alts: [{ name: 'Exterior doors and frames', amount: 4200 }], plans: 'https://example.com/plans/fircrest', scope: 'Interior painting per spec 09 91 00: gym walls and ceiling deck, bleacher rails, locker rooms and corridors 100-140.', notes: 'Alt 1: exterior doors and frames.', mail: '#', got: D(-16) }),
    B('b2', 'Harbor Point Clubhouse', [T('c3', 'p6')], '1800 SW Harbor Point Dr, Battle Ground, WA 98604', { due: D(4), dueTime: '5 PM', type: 'Interior + Exterior', chk: { form: true } }),
    B('b3', 'Salmon Creek Fire Station 7', [T('c5', 'p8')], '11000 NE 117th Ave, Vancouver, WA 98682', { due: D(9), walk: D(2), walkNote: '9 AM at the main bay', pw: true, needCoi: true }),
    B('b4', 'Lakeview Apartments Bldg C Repaint', [T('c7', 'p11')], '2300 Lakeview Ct, Vancouver, WA 98684', { due: D(13), type: 'Exterior' }),
    B('b5', 'Kelso Library Refresh', [T('c4', 'p7', 'sent', D(-12))], '351 Three Rivers Dr, Kelso, WA 98626', { amount: 38400, pw: true, type: 'Interior', addenda: 1 }),
    B('b6', 'Columbia Tech Center Suite 210 TI', [T('c1', 'p2', 'sent', D(-5))], '17700 SE Mill Plain Blvd, Vancouver, WA 98683', { amount: 14250, type: 'Interior' }),
    B('b7', 'Woodland WTP Basin Coatings', [T('c2', 'p4', 'sent', D(-9)), T('c1', 'p2', 'sent', D(-9)), T('c6', 'p10', 'sent', D(-8))], '800 Lakeshore Dr, Woodland, WA 98674', { amount: 126800, pw: true, type: 'Industrial', addenda: 3, alts: [{ name: 'Pipe gallery coatings', amount: 18600 }] }),
    B('b8', 'Pacific Crest Medical Office', [T('c6', 'p10', 'sent', D(-2))], '4400 Commercial St SE, Salem, OR 97302', { amount: 61900 }),
    B('b9', 'Henderson Exterior Repaint', [T('c8', 'p12', 'sent', D(-3))], '18210 NE 152nd Ave, Battle Ground, WA 98604', { amount: 8900, type: 'Exterior' }),
    B('b10', 'Harbor Point Apartments', [T('c3', 'p5', 'won', D(-48))], '1800 SW Harbor Point Dr, Battle Ground, WA 98604', { decided: D(-30), amount: 92400, job: 'D-105', type: 'Interior + Exterior' }),
    B('b11', 'Northgate Medical Office TI', [T('c1', 'p1', 'won', D(-40)), T('c3', 'p6', 'lost', D(-40))], '7300 NE Northgate Blvd, Portland, OR 97211', { decided: D(-21), amount: 44800, job: 'D-106', type: 'Interior' }),
    B('b12', 'Ridgefield Rec Center', [T('c5', 'p8', 'won', D(-20)), T('c1', 'p2', 'lost', D(-20))], '5001 N Pioneer Canyon Dr, Ridgefield, WA 98642', { decided: D(-6), amount: 151200, pw: true, alts: [{ name: 'Gym ceiling deck', amount: 12400, ok: true }, { name: 'Exterior soffits', amount: 6800 }] }),
    B('b13', 'Cedar Creek WTP Clarifier Coatings', [T('c2', 'p4', 'won', D(-75))], '2200 S Hillhurst Rd, Ridgefield, WA 98642', { decided: D(-60), amount: 88300, job: 'D-102', pw: true, type: 'Industrial', alts: [{ name: 'Clarifier 2 handrails', amount: 6400, ok: false }] }),
    B('b14', 'Longview Transit Center', [T('c4', 'p7', 'lost', D(-60))], '1135 12th Ave, Longview, WA 98632', { decided: D(-44), amount: 52700, lostWhy: 'Price too high', lowBid: 47100, pw: true }),
    B('b15', 'Camas Dental Studio', [T('c3', 'p6', 'lost', D(-35))], '2800 NE 3rd Ave, Camas, WA 98607', { decided: D(-24), amount: 11600, lostWhy: 'GC went with another sub', type: 'Interior' }),
    B('b16', 'Evergreen Self Storage', [T('c5', 'p8', 'lost', D(-90))], '9100 NE Hwy 99, Vancouver, WA 98665', { decided: D(-70), amount: 23900, lostWhy: 'Project on hold', type: 'Exterior' }),
    B('b17', 'Salem Senior Center', [T('c6', 'p10', 'lost', D(-120)), T('c5', 'p8', 'lost', D(-120))], '1055 Erixon St NE, Salem, OR 97301', { decided: D(-100), amount: 34500, lostWhy: 'Our GCs didn\'t win it' }),
    B('b18', 'Vancouver Mall Parking Striping', [T('c1', 'p2')], '8700 NE Vancouver Mall Dr, Vancouver, WA 98662', { stage: 'pass', decided: D(-10), lostWhy: 'Not our scope' })];
  d.propCfg = { incl: ['Labor, materials and equipment to complete the painting scope above', 'Surface prep per manufacturer\'s instructions', 'Two finish coats unless the spec calls for more', 'Daily cleanup of our work areas'],
    excl: ['Bonds, unless listed in the bid', 'Wall covering, staining of new millwork, and FRP', 'Patching of drywall beyond minor touch-up', 'Lift rental over 40 ft', 'Work after hours or on weekends', 'Lead or hazardous material abatement', 'Painting of factory-finished items'],
    terms: 'Price good for 30 days. Payment per the subcontract. Change orders billed at time and materials.' };
  const j = (d.jobs || []).find(x => x.id === 'D-105'); if (j) j.fromBid = 'b10';
}

/* Opening animation. The app's first screen is built and the logo font loaded while the screen is still plain dark,
   then the logo fades up with nothing else running. Schedule and weather updates that arrive meanwhile are held and
   drawn once, behind the finished logo, before it fades away. */
const splash = $('#splash');
render('tab');
if (splash) {
  // Just the contour lines here: no mountain markers or labels competing with the logo. Computers wait briefly for the wide map.
  const deskReady = desk() ? Promise.race([DESK_MAP.p || Promise.resolve(), new Promise(r => setTimeout(r, 400))]).catch(() => {}) : Promise.resolve();
  const putMap = () => { const map = TOPO('splash'), lines = map.slice(0, map.indexOf('</g>') + 4).replace('<use href="#topo-map"/>', '<use href="#topo-map"/>' + TOPO_FILL);
    splash.insertAdjacentHTML('afterbegin', lines + '</svg></svg>'); };
  S.splashHold = true;
  const frames = n => new Promise(r => { const f = () => (--n ? requestAnimationFrame(f) : r()); requestAnimationFrame(f); });
  const fontReady = Promise.race([Promise.all([document.fonts?.load('900 1em Archivo'), document.fonts?.ready]), new Promise(r => setTimeout(r, 400))]);
  let finished = false;
  const finish = async () => {
    if (finished) return; finished = true;
    S.splashHold = false;
    if (S.splashDirty) { S.splashDirty = false; render(); await frames(2); }
    splash.classList.add('out'); setTimeout(() => splash.remove(), 380);
    if (waitLoad) setTimeout(() => { load(); loadWeather(); }, 200);  // fresh data once the logo has faded
  };
  // With a saved schedule on the phone, the app is already showing it, so checking for updates waits for the logo to clear.
  var waitLoad = !!(S.key && S.data);
  Promise.all([fontReady, deskReady]).then(() => { putMap(); return frames(2); }).then(() => { splash.classList.add('go'); setTimeout(finish, 800); });
  setTimeout(finish, 1800);  // never hold the app longer than this
}
if (!splash || !waitLoad) { load(); loadWeather(); }
// The Android app checks once per open whether a newer build is posted on the hub site.
if (APP && !PREVIEW) fetch('app/version.json', { cache: 'no-store' }).then(r => r.json()).then(v => {
  if (+v.build > +APP) { S.appUpd = v; setTimeout(() => toast('A new version of the Crew Hub app is ready.', { label: 'Update', fn: () => { location.href = APK_URL; } }), 5000); }
}).catch(() => {});
if (!PREVIEW && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  // A new version finished downloading: switch to it now. Right after opening, just reload; later, ask first so nothing typed is lost.
  const had = !!navigator.serviceWorker.controller, born = Date.now();
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) return;
    if (Date.now() - born < 20000 && !$('#sheet .sheet')) location.reload();
    else toast('The hub just updated.', { label: 'Reload', fn: () => location.reload() });
  });
}

