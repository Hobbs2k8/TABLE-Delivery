// TABLE driver app (driver.html). A volunteer scans the "Driver app" QR code on
// their route sheet (or taps the link the coordinator texted them). The route is
// in the link's #fragment, which the browser never sends to the web host. It is
// saved on the phone, so it opens again with no signal.
//
// Screens (hash routes, so the phone's back button works):
//   #/                    saved routes
//   #/r/<route>           the route: map or list, and the next stop
//   #/r/<route>/s/<n>     one stop: directions, delivery photo, problem
//
// Every tap is saved on the phone first, then sent to TABLE's own Google Sheet
// (apps-script/Code.gs) as soon as there is signal. With a delivery photo, TABLE's
// sheet can also tell the household (email or text). This page never holds a household's contact details.

import 'leaflet/dist/leaflet.css';
import '@fontsource/arvo/latin-400.css';
import '@fontsource/arvo/latin-700.css';
import '../styles/tokens.css';
import './driver.css';
import { decodePayload, stopsFromPayload, navigateUrl, makeEvent, routeKey, PROBLEM_REASONS } from '../lib/checkin.js';
import { statusByStop, nextStop, progress, placesOf, noPoint, nearestPlace, hasPoint, buildingText } from '../lib/driverRoute.js';
import { describeFrom } from '../lib/geo.js';
import * as outbox from './outbox.js';
import { flush, describeSyncError } from './sync.js';
import { shrinkPhoto } from './photo.js';
import { createRouteMap } from './mapView.js';

const app = document.getElementById('app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const S = {
  view: 'home', // 'home' | 'route' | 'bad-link' | 'no-storage'
  routes: [], // saved routes, for the home screen
  key: '',
  payload: null,
  stops: [],
  places: [],
  events: [], // taps for the open route
  queue: [], // taps waiting to send (all routes)
  statuses: new Map(),
  tab: load('table-driver-tab', 'map'),
  sheet: null, // stop number open in the stop screen
  photo: null, // { stop, dataUrl, base64 } chosen, not yet sent
  preparing: false,
  problemOpen: false,
  panelPlace: null, // building panel open on the map: place key
  pos: null, // { lat, lng, accuracy } from the phone's GPS (stays on the phone)
  geo: 'idle', // 'idle' | 'on' | 'denied' | 'unavailable'
  syncError: '',
  installEvent: null,
  map: null,
  mapView: null,
  fitted: false,
  pendingFocus: null,
  sig: '',
  nearKey: '',
  noteDismissed: false,
  lastNext: null,
};

// The demo build keeps its own keys, so it never touches a real driver's phone data.
const KEY_PREFIX = import.meta.env.MODE === 'demo' ? 'demo.' : '';
function load(key, fallback) {
  try {
    return localStorage.getItem(KEY_PREFIX + key) || fallback;
  } catch {
    return fallback;
  }
}
function store(key, value) {
  try {
    localStorage.setItem(KEY_PREFIX + key, value);
  } catch {
    /* blocked: the choice just isn't remembered */
  }
}
function deviceId() {
  let id = load('table-driver-device', '');
  if (!id) {
    id = Math.random().toString(36).slice(2, 10);
    store('table-driver-device', id);
  }
  return id;
}

const routeHash = (key) => `#/r/${encodeURIComponent(key)}`;
const stopHash = (key, n) => `${routeHash(key)}/s/${n}`;
const timeText = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
// Language on every stop; the welcome-packet line on a new family's first deliveries.
const langText = (s) => (s.language ? ` · ${esc(s.language)}` : '');
const packetHtml = (s) => (s.newFamily ? `<span class="d-packet">New family · Welcome packet: ${s.language ? esc(s.language) : 'language not listed, ask TABLE'}</span>` : '');
const whereText = (s) => [s.unit && `Apt ${s.unit}`, s.building && buildingText(s.building)].filter(Boolean).join(' · ');

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** "Tuesday, Dec 8": the route's week starts on the Monday in the link. */
function dayText(p) {
  const i = WEEKDAYS.indexOf(p.d);
  const m = String(p.w || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (i < 0 || !m) return p.d || '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + i);
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

// ---------------------------------------------------------------- data

const eventsFor = (all, p) => all.filter((e) => (e.week || '') === (p.w || '') && (e.day || '') === (p.d || '') && e.route === p.r);

async function refreshData() {
  const [events, queue] = await Promise.all([outbox.history(), outbox.pending()]);
  S.queue = queue;
  S.events = S.payload ? eventsFor(events, S.payload) : [];
  S.statuses = statusByStop(S.stops, S.events);
  S.allEvents = events;
}

/** Everything a screen shows that can change underneath it; used to repaint only when it did. */
const signature = () => JSON.stringify([S.queue.length, S.syncError, S.events.length, [...S.statuses].map(([n, s]) => `${n}${s.status}${s.notified}`)]);

async function loadHome() {
  S.routes = await outbox.listRoutes();
  S.allEvents = await outbox.history();
  S.queue = await outbox.pending();
}

async function openRoute(key) {
  const saved = await outbox.getRoute(key);
  if (!saved) return false;
  closeRoute();
  S.key = key;
  S.payload = saved.payload;
  S.stops = stopsFromPayload(saved.payload);
  S.places = placesOf(S.stops);
  S.fitted = false;
  S.panelPlace = null;
  if (!S.places.length) S.tab = 'list';
  await refreshData();
  return true;
}

function closeRoute() {
  stopGeo();
  S.map?.remove();
  S.map = null;
  S.mapView = null;
  S.key = '';
  S.payload = null;
  S.stops = [];
  S.places = [];
  S.photo = null;
  S.sheet = null;
  S.pos = null; // a position from an earlier route could be minutes old
  S.lastNext = null;
  S.noteDismissed = false;
  S.nearKey = '';
}

// ---------------------------------------------------------------- location (stays on the phone)

let watchId = null;

/** The next-stop card lists the units of a building you're standing at; repaint it when that changes (not on every GPS tick). */
function trackNearby() {
  const key = nearestPlace(S.pos, S.places)?.place.key || '';
  if (key === S.nearKey) return;
  S.nearKey = key;
  if (S.view === 'route' && !S.panelPlace && S.sheet === null) {
    document.getElementById('d-next').innerHTML = nextHtml();
    updateDistances();
  }
}

function startGeo() {
  if (watchId !== null) return;
  if (!('geolocation' in navigator)) {
    S.geo = 'unavailable';
    return;
  }
  watchId = navigator.geolocation.watchPosition(
    (p) => {
      const first = !S.pos;
      S.geo = 'on';
      S.pos = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy };
      S.map?.setPosition(S.pos);
      if (first && S.map && !S.fitted) {
        S.fitted = true;
        S.map.fitMeAndNext();
      }
      updateDistances();
      if (first) paintMapNote();
      trackNearby();
    },
    (err) => {
      S.geo = err.code === 1 ? 'denied' : 'unavailable';
      if (err.code === 1) stopGeo();
      paintMapNote();
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 },
  );
}
function stopGeo() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

// ---------------------------------------------------------------- recording taps

async function record(type, stop = null, extra = {}) {
  const p = S.payload;
  const e = makeEvent(p, type, stop, { device: deviceId(), ...extra });
  await outbox.add(e, { u: p.u, k: p.k });
  await refreshData();
  S.sig = signature();
  paint();
  kick();
}

/** Taps queued by the older check-in page didn't note which sheet to use: find it from the saved routes. */
function targetFor(e) {
  const r = S.routes.find((x) => (x.payload.w || '') === (e.week || '') && (x.payload.d || '') === (e.day || '') && x.payload.r === e.route);
  return r?.payload.u ? { u: r.payload.u, k: r.payload.k } : null;
}

let kicking = false;
async function kick() {
  if (kicking) return;
  kicking = true;
  try {
    if (!S.routes.length) S.routes = await outbox.listRoutes();
    const err = await flush(targetFor);
    if (err !== null) S.syncError = err;
    await refreshData();
    const sig = signature();
    if (sig !== S.sig) {
      S.sig = sig;
      paint();
    }
  } catch {
    /* storage hiccup: the next try will pick it up */
  } finally {
    kicking = false;
  }
}

// ---------------------------------------------------------------- screens

function syncPill() {
  const n = S.queue.length;
  if (!n) return '<span class="d-pill ok">All sent</span>';
  return `<span class="d-pill warn">${n} waiting</span>`;
}

function syncNote() {
  const n = S.queue.length;
  const sheetless = S.payload && !S.payload.u;
  if (sheetless) return '<p class="d-note warn">This route isn’t connected to TABLE’s check-in sheet, so taps stay on this phone only.</p>';
  const text = describeSyncError(S.syncError, n);
  return text ? `<p class="d-note warn" role="status">${esc(text)}</p>` : '';
}

function homeHtml() {
  const routes = S.routes
    .map((r) => {
      const stops = stopsFromPayload(r.payload);
      const st = statusByStop(stops, eventsFor(S.allEvents || [], r.payload));
      const pr = progress(stops, st);
      const pct = pr.total ? Math.round((100 * (pr.delivered + pr.problems)) / pr.total) : 0;
      return `<li><a class="d-route-link" href="${routeHash(r.key)}">
        <span class="d-rl-top"><strong>${esc(r.payload.r)}</strong><span class="d-muted">${esc(dayText(r.payload))}</span></span>
        <span class="d-rl-mid">${pr.left ? `${pr.delivered} of ${pr.total} delivered · ${plural(pr.bagsLeft, 'bag')} left` : `All ${pr.total} stops done`}${pr.problems ? ` · ${plural(pr.problems, 'problem')}` : ''}</span>
        <span class="d-progress" aria-hidden="true"><span style="width:${pct}%"></span></span>
      </a></li>`;
    })
    .join('');
  return `<div class="d-page">
    <header class="d-home-head"><img class="d-logo logo-light" src="${import.meta.env.BASE_URL}table-logo.png" alt="" width="77" height="44" /><img class="d-logo logo-dark" src="${import.meta.env.BASE_URL}table-logo-dark.png" alt="" width="77" height="44" /><div><h1>TABLE driver</h1><p class="d-muted">Your routes are saved on this phone, so they open with no signal.</p></div></header>
    ${
      routes
        ? `<h2 class="d-h2">My routes</h2><ul class="d-list">${routes}</ul>`
        : `<div class="d-card"><h2 class="d-h2">No route yet</h2><p>Scan the <strong>Driver app</strong> code on your route sheet with your phone’s camera, or tap the link the coordinator texted you. The route will be saved here.</p></div>`
    }
    ${S.queue.length ? `<p class="d-note warn" role="status">${esc(describeSyncError(S.syncError, S.queue.length))}</p>` : ''}
    ${S.routes.length ? '<p class="d-muted small">Routes older than two weeks are removed from this phone automatically.</p>' : ''}
    ${S.installEvent ? '<button class="d-btn" data-act="install">Add this app to your home screen</button>' : ''}
    ${S.routes.length ? `<details class="d-more"><summary>Remove a route from this phone</summary>${S.routes.map((r) => `<button class="d-btn small" data-act="remove-route" data-key="${esc(r.key)}">Remove ${esc(r.payload.r)} · ${esc(r.payload.d)}</button>`).join('')}</details>` : ''}
  </div>`;
}

function headerHtml() {
  const p = S.payload;
  const pr = progress(S.stops, S.statuses);
  const pct = pr.total ? (100 * (pr.delivered + pr.problems)) / pr.total : 0;
  const started = S.events.some((e) => e.type === 'start');
  const mapped = S.places.reduce((n, x) => n + x.stops.length, 0);
  return `<div class="d-top">
      <a class="d-back" href="#/" aria-label="All routes">‹</a>
      <div class="d-top-title"><strong>${esc(p.r)}</strong><span>${esc(p.d || '')} · ${pr.delivered + pr.problems} of ${pr.total} done${pr.bagsLeft ? ` · ${plural(pr.bagsLeft, 'bag')} left` : ''}</span></div>
      ${syncPill()}
    </div>
    <div class="d-progress" aria-hidden="true"><span style="width:${pct}%"></span></div>
    ${syncNote()}
    ${started ? '' : '<button class="d-banner-btn" data-act="start">Start route <span>Tap when you leave TABLE. It helps TABLE plan route times.</span></button>'}
    <div class="d-tabs" role="tablist">
      <button role="tab" aria-selected="${S.tab === 'map'}" data-act="tab" data-tab="map">Map${mapped < S.stops.length ? ` <small>(${mapped} of ${S.stops.length} stops)</small>` : ''}</button>
      <button role="tab" aria-selected="${S.tab === 'list'}" data-act="tab" data-tab="list">List</button>
    </div>`;
}

function statusBadge(s) {
  const st = S.statuses.get(s.number);
  if (st?.status === 'delivered') return '<span class="d-badge ok">Delivered</span>';
  if (st?.status === 'problem') return `<span class="d-badge warn">${esc(st.reason || 'Problem')}</span>`;
  return '';
}

function listHtml() {
  const next = nextStop(S.stops, S.statuses);
  return `<ol class="d-stops">${S.stops
    .map((s) => {
      const st = S.statuses.get(s.number)?.status || '';
      const where = whereText(s);
      return `<li><a class="d-stop ${st}${next === s ? ' next' : ''}" href="${stopHash(S.key, s.number)}">
        <span class="d-num">${esc(s.number)}</span>
        <span class="d-addr"><strong>${esc(s.street)}</strong>${where ? `<span class="d-where">${esc(where)}</span>` : ''}<span class="d-muted">${esc(s.city)}${s.bags !== '' ? ` · ${plural(Number(s.bags), 'bag')}` : ''}${langText(s)}</span>${packetHtml(s)}</span>
        ${statusBadge(s) || (hasPoint(s) ? `<span class="d-muted" data-dist="${s.lat},${s.lng}"></span>` : '')}
      </a></li>`;
    })
    .join('')}</ol>
    ${finishHtml()}`;
}

function finishHtml() {
  if (S.events.some((e) => e.type === 'finish')) return '<p class="d-note ok">Route finished. Thank you!</p>';
  const pr = progress(S.stops, S.statuses);
  return `<div class="d-foot"><button class="d-btn big" data-act="finish" ${pr.delivered + pr.problems ? '' : 'disabled'}>Finish route</button></div>`;
}

function mapShellHtml() {
  return `<div class="d-mapwrap">
    <div id="d-map" class="d-map" role="application" aria-label="Route map"></div>
    <div class="d-maptools">
      <button data-act="locate" aria-label="Show me and the next stop">◎</button>
      <button data-act="fit" aria-label="Show the whole route">⤢</button>
      <button data-act="style" aria-label="Switch between aerial photo and street map" data-style="sat">Aerial</button>
    </div>
    <div id="d-mapnote" class="d-mapnote"></div>
  </div>`;
}

function mapNoteHtml() {
  if (S.noteDismissed) return '';
  const text =
    S.geo === 'denied'
      ? 'Location is off, so the map can’t show where you are. Turn it on for this site in your phone’s settings, then tap ◎.'
      : S.geo === 'unavailable'
        ? 'This phone can’t find your location right now.'
        : '';
  return text ? `<p>${esc(text)}<button data-act="dismiss-note" aria-label="Hide this message">×</button></p>` : '';
}

function paintMapNote() {
  const el = document.getElementById('d-mapnote');
  if (el) el.innerHTML = mapNoteHtml();
}

function chipsHtml(place, exceptNumber = null) {
  return `<div class="d-chips" aria-label="Stops at ${esc(place.label ? buildingText(place.label) : 'this spot')}">${place.stops
    .filter((s) => s.number !== exceptNumber)
    .map((s) => {
      const st = S.statuses.get(s.number)?.status || '';
      return `<a class="d-chip ${st}" href="${stopHash(S.key, s.number)}">${esc(s.unit ? `Apt ${s.unit}` : `Stop ${s.number}`)}${st === 'delivered' ? ' ✓' : st === 'problem' ? ' !' : ''}</a>`;
    })
    .join('')}</div>`;
}

function placeOf(stop) {
  return S.places.find((p) => p.stops.includes(stop));
}

function nextHtml() {
  // A building tapped on the map shows its units until closed.
  const panel = S.panelPlace && S.places.find((p) => p.key === S.panelPlace);
  if (panel) {
    const left = panel.stops.filter((s) => !S.statuses.has(s.number)).length;
    return `<div class="d-next panel">
      <div class="d-next-head"><strong>${esc(panel.label ? buildingText(panel.label) : `Stop ${panel.first}`)}</strong><span class="d-muted">${left ? `${plural(left, 'stop')} left` : 'all done'}</span><button class="d-x" data-act="close-panel" aria-label="Close">×</button></div>
      <p class="d-muted small">${esc(panel.stops[0].street)}${panel.stops[0].city ? `, ${esc(panel.stops[0].city)}` : ''}</p>
      ${chipsHtml(panel)}
      <a class="d-btn" href="${esc(navigateUrl(`${panel.lat.toFixed(5)},${panel.lng.toFixed(5)}`))}" target="_blank" rel="noopener noreferrer">Directions to here</a>
    </div>`;
  }
  const next = nextStop(S.stops, S.statuses);
  if (!next) {
    const finished = S.events.some((e) => e.type === 'finish');
    const problems = progress(S.stops, S.statuses).problems;
    return `<div class="d-next done"><strong>${finished ? 'Route finished. Thank you!' : 'Every stop is done'}</strong>${finished ? '' : `${problems ? `<p class="d-muted small">${plural(problems, 'stop')} had a problem. Check the list if you can go back.</p>` : ''}<button class="d-btn primary big" data-act="finish">Finish route</button>`}</div>`;
  }
  const place = placeOf(next);
  const where = whereText(next);
  const nearby = S.pos ? nearestPlace(S.pos, S.places) : null;
  const near = nearby && nearby.place !== place && nearby.place.stops.some((s) => !S.statuses.has(s.number)) ? nearby.place : null;
  return `<div class="d-next">
    <div class="d-next-head"><span class="d-num">${esc(next.number)}</span>
      <div class="d-addr"><strong>${esc(next.street)}</strong>${where ? `<span class="d-where">${esc(where)}</span>` : ''}<span class="d-muted">${esc(next.city)}${next.bags !== '' ? ` · ${plural(Number(next.bags), 'bag')}` : ''}${langText(next)}</span>${packetHtml(next)}</div>
      ${hasPoint(next) ? `<span class="d-dist" data-dist="${next.lat},${next.lng}"></span>` : ''}
    </div>
    ${next.note ? `<p class="d-hint">${esc(next.note)}</p>` : ''}
    ${!hasPoint(next) ? '<p class="d-muted small">No exact spot on the map for this stop. Use Directions.</p>' : ''}
    ${place && place.stops.length > 1 ? `<p class="d-muted small">Also at ${esc(place.label ? buildingText(place.label) : 'this spot')}:</p>${chipsHtml(place, next.number)}` : ''}
    ${near ? `<p class="d-muted small">You’re near ${esc(near.label ? buildingText(near.label) : `stop ${near.first}`)}:</p>${chipsHtml(near)}` : ''}
    <div class="d-row">
      <a class="d-btn" href="${esc(navigateUrl(next.destination))}" target="_blank" rel="noopener noreferrer">Directions</a>
      <a class="d-btn primary" href="${stopHash(S.key, next.number)}">Deliver</a>
    </div>
  </div>`;
}

function sheetHtml() {
  const s = S.stops.find((x) => x.number === S.sheet);
  if (!s) return '';
  const st = S.statuses.get(s.number);
  const where = whereText(s);
  const hasSheet = Boolean(S.payload.u);
  const place = placeOf(s);
  const dist = hasPoint(s) ? `<span class="d-dist" data-dist="${s.lat},${s.lng}"></span>` : '';
  let action;
  if (st?.status === 'delivered') {
    action = `<div class="d-done"><strong>Delivered ✓</strong><span class="d-muted">${timeText(st.at)}${st.photo ? ' · photo taken' : ''}</span>
      ${st.notified === 'email' || st.notified === 'text' || st.notified === 'both' ? '<span class="d-ok-line">Family was told</span>' : st.notified === 'error' ? '<span class="d-muted">TABLE couldn’t message the family; TABLE can see this.</span>' : ''}</div>
      ${hasSheet ? `<label class="d-btn">Add another photo<input type="file" accept="image/*" capture="environment" data-extra-photo hidden></label>` : ''}`;
  } else if (S.preparing) {
    action = '<p class="d-note" role="status">Getting the photo ready…</p>';
  } else if (S.photo && S.photo.stop === s.number) {
    action = `<img class="d-preview" src="${S.photo.dataUrl}" alt="Your delivery photo" />
      <p class="d-muted small">Show only the bags at the door: no faces or license plates. If this family asked for delivery updates, TABLE sends them this photo.</p>
      <button class="d-btn primary big" data-act="send-photo">Send delivery</button>
      <label class="d-btn big">Retake photo<input type="file" accept="image/*" capture="environment" data-photo hidden></label>`;
  } else if (hasSheet) {
    action = `<label class="d-btn primary big d-camera">Take delivery photo<input type="file" accept="image/*" capture="environment" data-photo hidden></label>
      ${import.meta.env.MODE === 'demo' ? '<button class="d-btn big" data-act="demo-photo">Use a sample photo (demo)</button>' : ''}
      <button class="d-link" data-act="deliver-nophoto">Delivered without a photo</button>`;
  } else {
    action = `<button class="d-btn primary big" data-act="deliver-nophoto">Mark delivered</button>
      <p class="d-muted small">Photos and messages to families need TABLE’s check-in sheet. Ask the coordinator.</p>`;
  }
  const problem =
    st?.status === 'problem'
      ? `<p class="d-note warn">Problem: ${esc(st.reason || '')}</p>`
      : '';
  const problemForm = S.problemOpen
    ? `<form class="d-problem" data-problem-form>
        <fieldset><legend>What happened?</legend>
          ${PROBLEM_REASONS.map((r, i) => `<label><input type="radio" name="reason" value="${esc(r)}" ${i === 0 ? 'checked' : ''}> ${esc(r)}</label>`).join('')}
        </fieldset>
        <label class="d-field">Note (optional)<input name="note" maxlength="300" autocomplete="off"></label>
        <div class="d-row"><button class="d-btn primary" type="submit">Save problem</button><button class="d-btn" type="button" data-act="problem-toggle">Cancel</button></div>
      </form>`
    : '';
  return `<div class="d-sheet-in">
    <div class="d-top"><a class="d-back" href="${routeHash(S.key)}" aria-label="Back to the route">‹</a><div class="d-top-title"><strong>Stop ${esc(s.number)} of ${S.stops.length}</strong><span>${esc(S.payload.r)}</span></div></div>
    <div class="d-card">
      <h1>${esc(s.street)}</h1>
      <p>${esc(s.city)}</p>
      ${where ? `<p class="d-where big">${esc(where)}</p>` : ''}
      <p>${s.bags !== '' ? `<strong>${plural(Number(s.bags), 'bag')}</strong>` : ''} ${dist}</p>
      ${s.language ? `<p class="d-muted">Language: ${esc(s.language)}</p>` : ''}
      ${packetHtml(s)}
      ${s.note ? `<p class="d-hint">${esc(s.note)}</p>` : ''}
      ${place && place.stops.length > 1 ? `<p class="d-muted small">Also at ${esc(place.label ? buildingText(place.label) : 'this spot')}:</p>${chipsHtml(place, s.number)}` : ''}
      <div class="d-row">
        <a class="d-btn" href="${esc(navigateUrl(s.destination))}" target="_blank" rel="noopener noreferrer">Directions</a>
        ${hasPoint(s) ? `<button class="d-btn" data-act="show-on-map" data-n="${s.number}">Show on map</button>` : ''}
      </div>
    </div>
    <div class="d-card d-deliver">${action}</div>
    ${problem}
    ${st?.status === 'delivered' ? '' : `<button class="d-link" data-act="problem-toggle">${S.problemOpen ? 'Hide' : 'Report a problem'}</button>`}
    ${problemForm}
  </div>`;
}

// ---------------------------------------------------------------- painting

function shell() {
  if (document.getElementById('d-route')) return;
  app.innerHTML = `<div id="d-route" class="d-route"><header id="d-header"></header><main id="d-main" class="d-main-area"></main><aside id="d-next" aria-live="polite"></aside></div>
    <div id="d-sheet" class="d-sheet" hidden tabindex="-1"></div><div id="d-toast" class="d-toast" role="status" aria-live="polite"></div>`;
}

function paint() {
  if (S.view === 'bad-link') {
    app.innerHTML = '<div class="d-page"><div class="d-card"><h1>This link doesn’t work</h1><p>Scan the <strong>Driver app</strong> code on your printed route sheet again. If it still doesn’t open, ask the coordinator for a new sheet.</p><a class="d-btn" href="#/">My routes</a></div></div>';
    return;
  }
  if (S.view === 'no-storage') {
    app.innerHTML = '<div class="d-page"><div class="d-card"><h1>This browser can’t save routes</h1><p>Private browsing blocks saving. Open the link in a normal browser window (Safari or Chrome), not a private one.</p></div></div>';
    return;
  }
  if (S.view === 'home') {
    app.innerHTML = `${homeHtml()}<div id="d-toast" class="d-toast" role="status" aria-live="polite"></div>`;
    return;
  }
  shell();
  document.getElementById('d-header').innerHTML = headerHtml();
  paintMain();
  document.getElementById('d-next').innerHTML = nextHtml();
  paintSheet();
  updateDistances();
}

function paintMain() {
  const main = document.getElementById('d-main');
  if (S.tab === 'map' && S.places.length) {
    const created = !S.map;
    if (created) {
      main.innerHTML = mapShellHtml();
      S.map = createRouteMap(document.getElementById('d-map'), { view: S.mapView, onPlace });
      startGeo();
      if (S.pos) S.map.setPosition(S.pos);
    }
    const nextNumber = nextStop(S.stops, S.statuses)?.number ?? null;
    S.map.setPlaces(S.places, S.statuses, nextNumber); // before any fitting: the fit needs the places
    if (created) {
      if (S.mapView) S.fitted = true;
      else if (!S.pos) S.map.fitRoute();
      else {
        S.fitted = true;
        S.map.fitMeAndNext();
      }
      setTimeout(() => S.map?.invalidate(), 0);
      paintMapNote();
    } else if (S.lastNext !== null && nextNumber !== null && nextNumber !== S.lastNext && S.pendingFocus === null) {
      // After a delivery, move the map to the next stop so the driver can just follow along.
      S.map.fitMeAndNext();
    }
    S.lastNext = nextNumber;
    if (S.pendingFocus !== null) {
      const place = placeOf(S.stops.find((s) => s.number === S.pendingFocus));
      S.pendingFocus = null;
      if (place) S.map.focusPlace(place);
    }
  } else {
    if (S.map) {
      S.mapView = S.map.view();
      S.map.remove();
      S.map = null;
    }
    main.innerHTML = S.tab === 'map' ? '<div class="d-card"><p>None of the stops on this route have an exact spot on the map yet. Use the list and Directions.</p></div>' : listHtml();
    if (S.tab === 'list') startGeo();
  }
}

function paintSheet() {
  const sheet = document.getElementById('d-sheet');
  if (!sheet) return;
  const open = S.sheet !== null;
  const was = !sheet.hidden;
  sheet.hidden = !open;
  document.getElementById('d-route').inert = open;
  sheet.innerHTML = open ? sheetHtml() : '';
  if (open && !was) {
    sheet.scrollTop = 0;
    sheet.focus({ preventScroll: true });
  }
  if (open) startGeo();
}

function updateDistances() {
  if (!S.pos) return;
  document.querySelectorAll('[data-dist]').forEach((el) => {
    const [lat, lng] = el.dataset.dist.split(',').map(Number);
    el.textContent = describeFrom(S.pos, { lat, lng });
  });
}

let toastTimer = null;
function toast(text) {
  const el = document.getElementById('d-toast');
  if (!el) return;
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

function onPlace(place) {
  if (place.stops.length === 1) {
    location.hash = stopHash(S.key, place.stops[0].number);
    return;
  }
  S.panelPlace = place.key;
  document.getElementById('d-next').innerHTML = nextHtml();
  updateDistances();
}

// ---------------------------------------------------------------- routing

/**
 * A route link has the route itself after the #. Save it on the phone and swap the address for the saved copy's.
 * Runs on every navigation, because tapping a new link while the app is open only changes the #.
 * Returns 'none' (not a route link), 'ok', 'bad' (damaged link) or 'no-storage'.
 */
async function importIncoming() {
  const incoming = location.hash.slice(1);
  if (!incoming || incoming.startsWith('/')) return 'none';
  const payload = decodePayload(incoming);
  if (!payload) return 'bad';
  const key = await outbox.saveRoute(payload).catch(() => null);
  if (!key) return 'no-storage';
  // Out of the address bar: a refresh then opens the saved copy.
  history.replaceState(null, '', `${location.pathname}${location.search}${routeHash(key)}`);
  if (S.key === key) S.key = ''; // opened again: reload its stops, they may have changed
  S.routes = await outbox.listRoutes();
  return 'ok';
}

async function show() {
  const imported = await importIncoming();
  if (imported === 'bad' || imported === 'no-storage') {
    closeRoute();
    S.view = imported === 'bad' ? 'bad-link' : 'no-storage';
    paint();
    return;
  }
  const parts = location.hash.slice(1).split('/'); // ['', 'r', key, 's', n]
  if (parts[1] === 'r' && parts[2]) {
    const key = decodeURIComponent(parts[2]);
    if (key !== S.key && !(await openRoute(key))) {
      location.replace('#/');
      return;
    }
    S.view = 'route';
    const n = parts[3] === 's' ? Number(parts[4]) : null;
    S.sheet = n !== null && S.stops.some((s) => s.number === n) ? n : null;
    if (S.photo && S.photo.stop !== S.sheet) S.photo = null;
    S.problemOpen = false;
    S.panelPlace = null;
  } else {
    closeRoute();
    S.view = 'home';
    await loadHome();
  }
  S.sig = signature();
  paint();
}

// ---------------------------------------------------------------- events

app.addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-act]');
  if (!t) return;
  const act = t.dataset.act;
  if (act === 'tab') {
    S.tab = t.dataset.tab;
    store('table-driver-tab', S.tab);
    paint();
  } else if (act === 'start') {
    record('start');
  } else if (act === 'finish') {
    if (progress(S.stops, S.statuses).left && !confirm('Some stops have no tap yet. Finish the route anyway?')) return;
    record('finish');
  } else if (act === 'locate') {
    if (S.geo === 'denied' || S.geo === 'unavailable') {
      S.geo = 'idle';
      stopGeo();
    }
    startGeo();
    S.map?.fitMeAndNext();
    paintMapNote();
  } else if (act === 'dismiss-note') {
    S.noteDismissed = true;
    paintMapNote();
  } else if (act === 'fit') {
    S.map?.fitRoute();
  } else if (act === 'style') {
    const next = t.dataset.style === 'sat' ? 'street' : 'sat';
    S.map?.setStyle(next);
    t.dataset.style = next;
    t.textContent = next === 'sat' ? 'Aerial' : 'Streets';
  } else if (act === 'close-panel') {
    S.panelPlace = null;
    document.getElementById('d-next').innerHTML = nextHtml();
    updateDistances();
  } else if (act === 'show-on-map') {
    S.tab = 'map';
    S.pendingFocus = Number(t.dataset.n);
    location.hash = routeHash(S.key);
  } else if (act === 'problem-toggle') {
    S.problemOpen = !S.problemOpen;
    paintSheet();
  } else if (act === 'deliver-nophoto') {
    const s = S.stops.find((x) => x.number === S.sheet);
    await record('delivered', s);
    toast('Delivered');
    location.hash = routeHash(S.key);
  } else if (act === 'send-photo') {
    const s = S.stops.find((x) => x.number === S.sheet);
    if (!S.photo || !s) return;
    const { base64 } = S.photo;
    S.photo = null;
    await record('delivered', s, { photo: base64 });
    toast(S.payload.u ? 'Delivered. Photo will be sent.' : 'Delivered');
    location.hash = routeHash(S.key);
  } else if (act === 'install') {
    S.installEvent?.prompt();
    S.installEvent = null;
    paint();
  } else if (act === 'demo-photo' && import.meta.env.MODE === 'demo') {
    const file = await globalThis.tableDemo?.samplePhotoFile?.();
    if (file) usePhoto(file, false);
  } else if (act === 'remove-route') {
    const r = S.routes.find((x) => x.key === t.dataset.key);
    if (r && confirm(`Remove ${r.payload.r} from this phone? Taps not yet sent to TABLE are kept and still send.`)) {
      await outbox.removeRoute(r.key);
      await loadHome();
      paint();
    }
  }
});

app.addEventListener('submit', (ev) => {
  const form = ev.target.closest('[data-problem-form]');
  if (!form) return;
  ev.preventDefault();
  const s = S.stops.find((x) => x.number === S.sheet);
  const data = new FormData(form);
  S.problemOpen = false;
  record('problem', s, { reason: String(data.get('reason') || 'Other'), note: String(data.get('note') || '').trim() }).then(() => {
    toast('Problem saved');
    location.hash = routeHash(S.key);
  });
});

app.addEventListener('change', async (ev) => {
  const input = ev.target.closest('[data-photo], [data-extra-photo]');
  const file = input?.files?.[0];
  if (!file) return;
  input.value = '';
  usePhoto(file, 'extraPhoto' in input.dataset);
});

/** A photo the driver just took: the delivery photo to preview, or an extra photo sent straight away. */
async function usePhoto(file, extra) {
  const stop = S.stops.find((x) => x.number === S.sheet);
  if (!stop) return;
  S.preparing = true;
  paintSheet();
  try {
    const photo = await shrinkPhoto(file);
    if (extra) {
      await record('photo', stop, { photo: photo.base64 });
      toast('Photo added');
    } else {
      S.photo = { stop: stop.number, ...photo };
    }
  } catch {
    toast('That photo could not be read. Try again.');
  } finally {
    S.preparing = false;
    paintSheet();
  }
}

window.addEventListener('hashchange', show);
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  S.installEvent = e;
  if (S.view === 'home') paint();
});
window.addEventListener('online', kick);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && kick());
setInterval(kick, 20000);

// ---------------------------------------------------------------- start

async function boot() {
  try {
    await outbox.listRoutes();
  } catch {
    S.view = 'no-storage';
    paint();
    return;
  }
  await outbox.forgetOld().catch(() => {});
  S.routes = await outbox.listRoutes();
  await show();
  kick();
  registerOffline();
}

/** Keep the app itself on the phone so it opens with no signal (see public/driver-sw.js). */
async function registerOffline() {
  // The demo skips offline mode: its pages change often and it shares nothing with a real driver's phone.
  if (!import.meta.env.PROD || import.meta.env.MODE === 'demo' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('./driver-sw.js');
    await navigator.serviceWorker.ready;
    const urls = [location.pathname, ...performance.getEntriesByType('resource').map((r) => r.name).filter((u) => new URL(u).origin === location.origin)];
    (reg.active || navigator.serviceWorker.controller)?.postMessage({ type: 'cache-app', urls });
  } catch {
    /* the app still works online */
  }
}

if (import.meta.env.MODE === 'demo') {
  // Demo build only: a pretend TABLE sheet, a pretend GPS that follows the route, sample photos, the tour.
  globalThis.tableDemoDriver = { state: () => S, usePhoto: (file, extra) => usePhoto(file, extra) };
  import('../demo/driver.js').then((demo) => {
    demo.beforeBoot();
    boot().then(() => demo.afterBoot());
  });
} else {
  boot();
}
