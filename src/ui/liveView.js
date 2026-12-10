// Live: every route of the day on one map, filling in as drivers mark stops
// in the driver app. The routes come from the week loaded in this browser;
// the taps come from TABLE's own sheet (services/progress.js), every 30 s while
// this view is open and the tab is visible.
//
// The driver marker sits at the last stop the driver MARKED, not where they are:
// the driver app keeps GPS on the phone, and this view never asks for it.
// Logic lives in lib/live.js; this file only draws it.

import L from 'leaflet';
import '../styles/live.css';
import { state, hasWeek, routeDays } from '../state.js';
import { liveProgress, liveWeek, defaultLiveDay, agoText, nextPollMs, QUIET_MINUTES } from '../lib/live.js';
import { routeParts } from '../lib/routes.js';
import { dayShort } from '../lib/drivers.js';
import { plural } from '../lib/text.js';
import { fetchProgress } from '../services/progress.js';
import { photoViewUrl, photoThumbUrl } from '../services/drivePhotos.js';
import { satelliteLayer, streetLayer } from '../services/tiles.js';
import * as local from '../store/local.js';
import { html, raw, mount, esc, icons } from './dom.js';

const POLL_MS = import.meta.env.MODE === 'demo' ? 5000 : 30000; // the demo's pretend sheet is in this browser, so it can ask often
const TICK_MS = 5000;
const ORANGE_COUNTY = [36.0, -79.1];
const SETUP_GUIDE = 'https://github.com/Hobbs2k8/TABLE-Delivery/blob/main/docs/CHECKIN-SETUP.md';

let v = null; // the view, kept between renders so the map keeps its place

const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
const dayName = (d) => (d === 'all' || !d ? 'today' : d);

// ---------- entry ----------

export function renderLive(main, app) {
  if (!v) v = create();
  v.app = app;
  main.replaceChildren(v.root);
  update();
}

function create() {
  const root = document.createElement('div');
  root.className = 'live';
  root.innerHTML = `
    <div class="live-top" data-top></div>
    <div class="live-body" data-body>
      <div class="live-map-wrap">
        <div class="live-map" data-map role="region" aria-label="Map of the day’s routes"></div>
        <div class="map-toolbar live-toolbar">
          <div class="seg" role="group" aria-label="Map style">
            <button type="button" aria-pressed="true" data-layer="street">Streets</button>
            <button type="button" aria-pressed="false" data-layer="sat">Aerial</button>
          </div>
          <button type="button" class="btn btn-small" data-fit>Show all routes</button>
        </div>
        <p class="map-hint live-nopoints" data-nopoints hidden>None of these stops has a map point yet, so the map is empty. Progress still shows in the list. Set up buildings or house pins to put stops on the map.</p>
        <div class="live-legend" aria-label="Map key">
          <span class="keys">
            <span><span class="live-dot pending"></span>Not yet</span>
            <span><span class="live-dot delivered"></span>Delivered</span>
            <span><span class="live-dot problem"></span>Problem</span>
          </span>
          <span class="gps">Driver marker: the last stop the driver marked. Not live GPS.</span>
        </div>
      </div>
      <aside class="live-side" data-side aria-label="Routes"></aside>
    </div>
    <div class="live-empty" data-empty hidden></div>`;
  const view = {
    root,
    app: null,
    map: null,
    layer: null,
    base: null,
    bases: null,
    day: null,
    selected: null,
    hitStop: null,
    data: { key: '', week: '', day: '', taps: null, fetchedAt: 0, triedAt: 0, truncated: false },
    summary: null,
    failures: 0,
    error: null,
    loading: false,
    timer: null,
    ticker: null,
    fitted: '',
    photos: Boolean(local.load('livePhotos', false)),
  };
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKey);
  root.addEventListener('change', onChange);
  // A photo preview that Google won't show (not signed in, no access): say so instead of a broken image.
  root.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (img?.matches?.('img[data-thumb]')) img.replaceWith(Object.assign(document.createElement('span'), { className: 'tl-nomap', textContent: 'Preview not available. Use the photo link.' }));
    },
    true,
  );
  return view;
}

const active = () => Boolean(v?.root.isConnected) && state.view === 'live';

// ---------- what to show ----------

function dayOptions() {
  return routeDays().map((d) => d.label);
}

function routesShown() {
  const days = dayOptions();
  if (!days.length || v.day === 'all') return state.routes;
  return state.routes.filter((r) => r.day === v.day);
}

/** The request this view needs now: TABLE's sheet, week and day. */
function wanted() {
  const routes = routesShown();
  const week = liveWeek(routes.length ? routes : state.routes, state.uploadedAt);
  const day = v.day && v.day !== 'all' ? v.day : '';
  return { week, day, key: `${state.checkin?.url}|${state.checkin?.key}|${week}|${day}` };
}

function update() {
  if (!hasWeek()) return showEmpty('no-week');
  if (!state.checkin?.url || !state.checkin?.key) return showEmpty('no-checkin');
  v.root.querySelector('[data-empty]').hidden = true;
  v.root.querySelector('[data-body]').hidden = false;

  const days = dayOptions();
  if (v.day === null || !(v.day === 'all' ? days.length > 1 : days.length ? days.includes(v.day) : v.day === '')) v.day = defaultLiveDay(days, state.day);

  const w = wanted();
  if (v.data.key !== w.key) {
    v.data = { key: w.key, week: w.week, day: w.day, taps: null, fetchedAt: 0, triedAt: 0, truncated: false };
    v.error = null;
    v.failures = 0;
    clearTimeout(v.timer);
    v.timer = null;
  }
  const routes = routesShown();
  if (v.selected && !routes.some((r) => r.id === v.selected)) v.selected = null;
  v.summary = liveProgress(routes, v.data.taps || [], { lookups: state.lookups, week: w.week, quietMinutes: QUIET_MINUTES });

  renderTop();
  renderSide();
  // After the top and side are drawn, so the map knows its real size before fitting the routes.
  if (!v.map) initMap();
  else v.map.invalidateSize();
  drawMap();
  startTimers();
}

function showEmpty(kind) {
  stopTimers();
  v.root.querySelector('[data-body]').hidden = true;
  const empty = v.root.querySelector('[data-empty]');
  empty.hidden = false;
  mount(v.root.querySelector('[data-top]'), html`<div class="view-head"><h1>Live</h1></div>`);
  mount(
    empty,
    kind === 'no-week'
      ? html`<h2>No week loaded in this browser</h2>
          <p>The Live view draws the day’s routes from the file loaded in this browser, then fills them in from drivers’ taps. Load this week’s file here (the same file the route sheets were printed from), then come back.</p>
          <div class="row"><button class="btn btn-primary" data-go="week">Go to This week</button></div>`
      : html`<h2>Driver check-in is not connected</h2>
          <p>Live progress comes from the taps drivers send to TABLE’s Google Sheet from the driver app. Connect this computer in Settings with the web app URL and key (the same ones the other computers use).</p>
          <div class="row"><button class="btn btn-primary" data-go="settings">Open Settings</button><a href="${SETUP_GUIDE}" target="_blank" rel="noopener noreferrer">Setup guide</a></div>`,
  );
}

// ---------- polling ----------

function startTimers() {
  if (!v.ticker) v.ticker = setInterval(tick, TICK_MS);
  if (v.timer || v.loading) return;
  const due = v.data.triedAt ? v.data.triedAt + nextPollMs(v.failures, POLL_MS) - Date.now() : 0;
  if (due <= 0) poll();
  else v.timer = setTimeout(poll, due);
}

function stopTimers() {
  clearTimeout(v?.timer);
  clearInterval(v?.ticker);
  if (v) v.timer = v.ticker = null;
}

async function poll() {
  v.timer = null;
  if (!active()) return stopTimers();
  if (document.visibilityState === 'hidden') return; // visibilitychange starts it again
  if (v.loading) return;
  const { key, week, day } = v.data;
  v.loading = true;
  renderStatus();
  let result = null;
  let error = null;
  try {
    result = await fetchProgress(state.checkin, { week, day });
  } catch (e) {
    error = e;
  }
  v.loading = false;
  if (v.data.key === key) {
    // An answer for the day still on screen (not one the user has since switched away from).
    if (error) {
      v.failures++;
      v.error = error;
      v.data = { ...v.data, triedAt: Date.now() };
    } else {
      v.failures = 0;
      v.error = null;
      v.data = { ...v.data, taps: result.taps, truncated: result.truncated, fetchedAt: Date.now(), triedAt: Date.now() };
    }
  }
  if (active()) update();
  else stopTimers();
}

function refreshNow() {
  clearTimeout(v.timer);
  v.timer = null;
  v.failures = 0;
  poll();
}

function tick() {
  if (!active()) return stopTimers();
  v.root.querySelectorAll('[data-ago]').forEach((el) => {
    el.textContent = agoText(Number(el.dataset.ago));
  });
  renderStatus();
}

// The map's colors come from the theme: redraw when the computer switches between light and dark.
globalThis.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  if (v?.map && active() && v.summary) drawMap();
});

document.addEventListener('visibilitychange', () => {
  if (!v || !active() || document.visibilityState !== 'visible') return;
  if (!v.timer && !v.loading) startTimers();
});

// ---------- top: title, day, status, totals ----------

function renderTop() {
  const days = dayOptions();
  const t = v.summary.totals;
  const e = v.error;
  remount(
    v.root.querySelector('[data-top]'),
    html`
      <div class="view-head">
        <h1>Live</h1>
        ${days.length > 1
          ? html`<div class="segmented" role="group" aria-label="Day">
              ${days.map((d) => html`<button type="button" data-day="${d}" aria-pressed="${String(v.day === d)}">${dayShort(d)}</button>`)}
              <button type="button" data-day="all" aria-pressed="${String(v.day === 'all')}">All</button>
            </div>`
          : days.length === 1
            ? html`<span class="status-line">${days[0]}</span>`
            : ''}
        <span class="status-line">Week of ${weekText(v.data.week)}</span>
        <span class="grow"></span>
        <span class="live-updated" data-status role="status"></span>
        <button type="button" class="btn" data-refresh>Refresh</button>
      </div>
      ${v.data.taps
        ? html`<div class="live-summary">
            <span><strong>${t.started}</strong> of ${plural(t.routes, 'route')} started</span>
            <span><strong>${t.finished}</strong> finished</span>
            <span><strong>${t.done}</strong> of ${plural(t.stops, 'stop')} marked</span>
            ${t.problems ? html`<span class="warn-text">${plural(t.problems, 'problem')}</span>` : ''}
            ${t.quiet ? html`<span class="warn-text">${t.quiet} quiet for over ${QUIET_MINUTES} min</span>` : ''}
          </div>`
        : ''}
      ${e
        ? html`<div class="live-banner ${e.code === 'old-script' || e.code === 'bad-key' ? 'error' : 'warn'}" role="alert">
            <span class="grow">${e.code === 'old-script' || e.code === 'bad-key' ? e.message : `Could not update: ${e.message}`}${v.data.taps ? ' Showing the last update.' : ''}</span>
            ${e.code === 'bad-key' || e.code === 'no-answer' ? html`<button type="button" class="btn btn-small" data-go="settings">Open Settings</button>` : ''}
            ${e.code === 'old-script' ? html`<a href="${SETUP_GUIDE}" target="_blank" rel="noopener noreferrer">How to update</a>` : ''}
          </div>`
        : ''}
      ${v.data.truncated ? html`<div class="live-banner warn">Only TABLE’s 3,000 most recent taps were read, so some of this week’s earliest taps may be missing.</div>` : ''}`,
  );
  renderStatus();
}

function weekText(week) {
  const d = new Date(`${week}T12:00:00`);
  return Number.isNaN(d.getTime()) ? week : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** "Updated 10 s ago", "Checking…", or the error, kept fresh by the ticker. */
function renderStatus() {
  const el = v.root.querySelector('[data-status]');
  if (!el) return;
  const at = v.data.fetchedAt;
  let text = '';
  if (v.loading && !v.data.taps) text = 'Checking TABLE’s sheet…';
  else if (v.error) {
    const next = v.data.triedAt + nextPollMs(v.failures, POLL_MS) - Date.now();
    text = `Update failed. Trying again ${next > 60000 ? `in ${Math.ceil(next / 60000)} min` : 'soon'}.`;
  } else if (at) text = `Updated ${agoText(at)}${v.loading ? ', checking…' : ''}`;
  el.textContent = text;
  el.classList.toggle('is-error', Boolean(v.error));
}

// ---------- side: route list, or one route ----------

// The data-* attribute that identifies a control, so focus can come back to it after a refresh.
const FOCUS_KEYS = ['route', 'focusStop', 'back', 'photos', 'day', 'refresh', 'go'];
const attr = (k) => `data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

/** Replace a part of the view without throwing a keyboard user out of it (it refreshes every 30 s). */
function remount(el, content) {
  const had = el.contains(document.activeElement) ? document.activeElement : null;
  const key = had && FOCUS_KEYS.find((k) => k in had.dataset);
  const scroll = el.scrollTop;
  mount(el, content);
  el.scrollTop = scroll;
  if (key) el.querySelector(`[${attr(key)}="${CSS.escape(had.dataset[key])}"]`)?.focus({ preventScroll: true });
}

function renderSide() {
  const side = v.root.querySelector('[data-side]');
  const r = v.selected && v.summary.routes.find((x) => x.id === v.selected);
  side.setAttribute('aria-label', r ? `Route ${r.title}` : 'Routes');
  remount(side, r ? detail(r) : list());
}

function bar(r) {
  const pct = (n) => (r.total ? Math.round((n / r.total) * 1000) / 10 : 0);
  return html`<span class="live-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${r.total}" aria-valuenow="${r.done}" aria-label="${r.done} of ${r.total} stops marked"
    ><span class="d" style="width:${pct(r.delivered)}%"></span><span class="p" style="width:${pct(r.problems)}%"></span
  ></span>`;
}

function list() {
  const s = v.summary;
  const noPoint = s.routes.reduce((n, r) => n + r.noPoint, 0);
  const loading = !v.data.taps;
  return html`
    <div class="live-side-head">
      <h2>${plural(s.routes.length, 'route')}${v.day && v.day !== 'all' ? ` on ${v.day}` : ''}</h2>
      <span class="tip">Progress counts the stops drivers have marked in the driver app.</span>
      ${noPoint ? html`<span class="tip">${plural(noPoint, 'stop')} ${noPoint === 1 ? 'has' : 'have'} no map point, so ${noPoint === 1 ? 'it is' : 'they are'} only in the list.</span>` : ''}
    </div>
    ${loading ? html`<p class="live-note">${v.error ? 'No progress yet: TABLE’s sheet could not be read.' : 'Checking TABLE’s sheet…'}</p>` : ''}
    ${!loading && !s.totals.taps ? html`<p class="live-note">No taps yet for ${dayName(v.day)}. Routes fill in as drivers mark deliveries in the driver app.</p>` : ''}
    <ul class="live-list">
      ${s.routes.map((r) => {
        const { area } = routeParts(r.name);
        return html`<li><button type="button" class="live-route" data-route="${r.id}" aria-pressed="false">
          <span class="lr-top">
            <span class="lr-driver ${r.driver ? '' : 'none'}">${r.driver || 'No driver'}${!r.driver && r.fileDriver ? html` <span class="muted small">· file says ${r.fileDriver}</span>` : ''}</span>
            <span class="chip live-chip ${r.status}">${r.statusText}</span>
          </span>
          <span class="lr-name">${r.title}${area && !r.title.includes(area) ? ` · ${area}` : ''}${v.day === 'all' && r.day ? ` · ${dayShort(r.day)}` : ''}</span>
          ${bar(r)}
          <span class="lr-meta">
            <span>${r.done} of ${r.total}${r.problems ? html` · <span class="warn-text">${plural(r.problems, 'problem')}</span>` : ''}</span>
            ${r.lastActivity ? html`<span>Last tap <span data-ago="${Date.parse(r.lastActivity)}">${agoText(r.lastActivity)}</span></span>` : ''}
          </span>
          ${r.quiet ? html`<span class="lr-quiet">No tap for ${r.quietFor} min</span>` : ''}
        </button></li>`;
      })}
    </ul>
    ${s.others.length
      ? html`<section class="live-others">
          <h3>Taps for routes not in this week’s file</h3>
          <p class="tip">These routes aren’t in the file loaded here (a renamed route, or another week’s sheet), so they aren’t on the map.</p>
          <ul>${s.others.map((o) => html`<li>${o.route || 'No route name'}${o.day ? ` · ${o.day}` : ''}: ${plural(o.taps, 'tap')}${o.problems ? `, ${plural(o.problems, 'problem')}` : ''}, last ${clock(o.lastAt)}</li>`)}</ul>
        </section>`
      : ''}`;
}

function notifiedLine(s) {
  if (s.status !== 'delivered') return '';
  const told = { email: 'Family told by email', text: 'Family told by text', both: 'Family told by email and text' }[s.notified];
  if (told) return html`<span class="tl-line">${told}</span>`;
  if (s.notified === 'error') return html`<span class="tl-line warn-text">Telling the family failed: ${s.notifiedText}</span>`;
  if (s.notified === 'none' && s.notifiedText) return html`<span class="tl-line">Family not told: ${s.notifiedText}</span>`;
  return '';
}

function photoLinks(s) {
  if (!s.photos.length && !s.hasPhoto) return s.status === 'delivered' ? html`<span class="tl-line">No photo</span>` : '';
  const links = s.photos.map((id, i) => {
    const href = photoViewUrl(id);
    if (!href) return '';
    return html`<a href="${href}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${raw(icons.image)} ${s.photos.length > 1 ? `Photo ${i + 1}` : 'Photo'}</a>${v.photos ? html`<img class="tl-thumb" data-thumb src="${photoThumbUrl(id)}" alt="Delivery photo, stop ${s.number}" loading="lazy" referrerpolicy="no-referrer" />` : ''}`;
  });
  return html`<span class="tl-photos">${links}${!s.photos.length ? html`<span class="tl-line">Photo saved in TABLE’s Drive folder</span>` : ''}</span>`;
}

function stopItem(r, s) {
  const statusText = s.status === 'delivered' ? `Delivered ${clock(s.at)}` : s.status === 'problem' ? `Problem ${clock(s.at)}${s.reason ? `: ${s.reason}` : ''}` : 'Not marked yet';
  return html`<li class="tl-item ${v.hitStop === s.number ? 'hit' : ''}" data-stop-n="${s.number}">
    <span class="live-dot ${s.status}" aria-hidden="true"></span>
    <span class="n">${s.number}</span>
    <span>
      <button type="button" class="link-btn tl-addr" data-focus-stop="${s.number}" ${s.point ? '' : raw('aria-disabled="true"')}>${s.street}${s.unit ? `, Apt ${s.unit}` : ''}${s.building ? ` (Bldg ${s.building})` : ''}</button>
      ${s.point ? '' : html` <span class="tl-nomap">not on the map</span>`}
      ${r.nextStop === s ? html` <span class="tl-next">Next</span>` : ''}
      <span class="tl-line status-${s.status}">${statusText}</span>
      ${s.note ? html`<span class="tl-line note">Note: ${s.note}</span>` : ''}
      ${photoLinks(s)}
      ${notifiedLine(s)}
    </span>
  </li>`;
}

function detail(r) {
  const { area } = routeParts(r.name);
  const last = r.lastStop;
  const onMap = r.lastStopOnMap;
  return html`
    <div class="live-detail-head">
      <div class="row"><button type="button" class="link-btn" data-back>${raw(icons.back)} All routes</button></div>
      <h2>${r.title}${area && !r.title.includes(area) ? html` <span class="muted" style="font-weight:400">${area}</span>` : ''}</h2>
      <div class="row">
        <strong>${r.driver || 'No driver'}</strong>
        <span class="chip live-chip ${r.status}">${r.statusText}</span>
        ${r.startedAt ? html`<span>Started ${clock(r.startedAt)}</span>` : ''}
        ${r.finishedAt ? html`<span>Finished ${clock(r.finishedAt)}</span>` : ''}
      </div>
      ${bar(r)}
      <div class="row"><span>${r.done} of ${r.total} stops marked: ${r.delivered} delivered${r.problems ? html`, <span class="warn-text">${plural(r.problems, 'problem')}</span>` : ''}.</span>
        ${r.lastActivity ? html`<span>Last tap <span data-ago="${Date.parse(r.lastActivity)}">${agoText(r.lastActivity)}</span>.</span>` : ''}</div>
      ${r.quiet ? html`<div class="row"><span class="warn-text">No tap for ${r.quietFor} min. The driver may be between stops or out of signal (taps wait on the phone and arrive later).</span></div>` : ''}
      <p class="live-gps">${last
        ? onMap
          ? `The marker on the map is at stop ${onMap.number}, the last stop marked${onMap !== last ? ' that has a map point' : ''} (${clock(onMap.at)}). It is not live GPS.`
          : `Last stop marked: ${last.number} (${clock(last.at)}). It has no map point, so there is no driver marker. This is not live GPS.`
        : 'No stop marked yet, so there is no driver marker. The map never shows live GPS.'}</p>
      ${r.noPoint ? html`<p class="live-gps">${plural(r.noPoint, 'stop')} ${r.noPoint === 1 ? 'has' : 'have'} no map point: listed here, not on the map.</p>` : ''}
      <label class="live-photos-toggle"><input type="checkbox" data-photos ${v.photos ? raw('checked') : ''} /> Show photo previews</label>
      <span class="tip">Photos are private to TABLE’s Google Drive: they open only when this browser is signed in to a Google account that can see TABLE’s photo folder.</span>
    </div>
    <ol class="live-timeline" aria-label="Stops">
      ${r.startedAt ? html`<li class="tl-item event"><span class="live-dot pending" aria-hidden="true"></span><span>Started route ${clock(r.startedAt)}</span></li>` : ''}
      ${r.stops.map((s) => stopItem(r, s))}
      ${r.finishedAt ? html`<li class="tl-item event"><span class="live-dot delivered" aria-hidden="true"></span><span>Finished route ${clock(r.finishedAt)}</span></li>` : ''}
    </ol>
    ${r.unmatched.length
      ? html`<section class="live-others">
          <h3>Taps that didn’t match a stop on this route</h3>
          <p class="tip">The stop number and address didn’t match this file, maybe because the route changed after it was printed. They are not counted.</p>
          <ul>${r.unmatched.map((t) => html`<li>Stop ${t.stop || '?'}, ${t.street}${t.unit ? `, Apt ${t.unit}` : ''}: ${t.type === 'problem' ? 'Problem' : t.type === 'photo' ? 'Photo' : 'Delivered'} ${clock(t.at)}</li>`)}</ul>
        </section>`
      : ''}`;
}

// ---------- map ----------

function initMap() {
  const el = v.root.querySelector('[data-map]');
  v.map = L.map(el, { maxZoom: 21, zoomControl: true }).setView(ORANGE_COUNTY, 10);
  v.bases = { street: streetLayer(), sat: satelliteLayer() };
  v.base = v.bases.street.addTo(v.map);
  v.layer = L.layerGroup().addTo(v.map);
  setTimeout(() => v.map?.invalidateSize(), 50);
}

function cssVar(name, fallback) {
  return getComputedStyle(v.root).getPropertyValue(name).trim() || fallback;
}

function drawMap() {
  const map = v.map;
  v.layer.clearLayers();
  const colors = {
    pending: cssVar('--live-pending', '#a1a1aa'),
    delivered: cssVar('--live-delivered', '#2b8034'),
    problem: cssVar('--live-problem', '#c27803'),
    line: cssVar('--live-line', '#6b6b73'),
    strong: cssVar('--text', '#18181b'),
    edge: cssVar('--bg', '#ffffff'),
  };
  const sel = v.selected;
  const all = [];
  const dots = [];
  for (const r of v.summary.routes) {
    const isSel = r.id === sel;
    const dim = sel && !isSel;
    const pts = r.stops.filter((s) => s.point);
    pts.forEach((s) => all.push([s.point.lat, s.point.lng]));
    if (pts.length > 1) {
      L.polyline(
        pts.map((s) => [s.point.lat, s.point.lng]),
        { color: isSel ? colors.strong : colors.line, weight: isSel ? 3.5 : 2, opacity: dim ? 0.25 : isSel ? 0.9 : 0.55, interactive: false },
      ).addTo(v.layer);
    }
    pts.forEach((s) => dots.push({ r, s, isSel, dim }));
  }
  // Marked stops above stops not yet reached, and the chosen route above the rest, so progress is never hidden.
  const rank = (d) => (d.isSel ? 2 : 0) + (d.s.status === 'pending' ? 0 : 1);
  for (const { r, s, isSel, dim } of dots.sort((a, b) => rank(a) - rank(b))) {
    const m = L.circleMarker([s.point.lat, s.point.lng], {
      radius: isSel ? 7 : 5,
      color: colors.edge,
      weight: 1.5,
      fillColor: colors[s.status],
      fillOpacity: dim ? 0.35 : 1,
      opacity: dim ? 0.4 : 1,
    }).addTo(v.layer);
    const what = s.status === 'delivered' ? `Delivered ${clock(s.at)}` : s.status === 'problem' ? `Problem ${clock(s.at)}` : 'Not marked yet';
    m.bindTooltip(`${esc(r.title)} · stop ${esc(s.number)}<br>${esc(s.street)}${s.unit ? `, Apt ${esc(s.unit)}` : ''}<br>${esc(what)}`);
    m.on('click', () => select(r.id, { stop: s.number }));
  }
  // Driver markers last, so they sit on top.
  for (const r of v.summary.routes) {
    const at = r.lastStopOnMap;
    if (!at || r.status === 'not-started') continue;
    const isSel = r.id === sel;
    const who = r.driver || r.title;
    const title = `${who}: last stop marked is ${at.number} at ${clock(at.at)} (not live GPS)`;
    L.marker([at.point.lat, at.point.lng], {
      icon: L.divIcon({ className: '', iconSize: null, html: `<span class="live-driver ${r.status} ${r.quiet ? 'quiet' : ''} ${isSel ? 'selected' : ''}">${esc(r.label)}</span>` }),
      title,
      alt: title,
      keyboard: true,
      riseOnHover: true,
      zIndexOffset: isSel ? 2000 : 1000,
      opacity: sel && !isSel ? 0.5 : 1,
    })
      .on('click', () => select(r.id))
      .addTo(v.layer);
  }
  v.root.querySelector('[data-nopoints]').hidden = all.length > 0;
  const fitKey = `${v.data.key}|${state.fileName}`;
  if (v.fitted !== fitKey && all.length) {
    v.fitted = fitKey;
    map.fitBounds(L.latLngBounds(all), { padding: [30, 30], maxZoom: 16, animate: false });
  }
  // The list's pressed state follows the selection.
  v.root.querySelectorAll('[data-route]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.route === sel)));
}

function fitRoute(r) {
  const pts = (r ? r.stops : v.summary.routes.flatMap((x) => x.stops)).filter((s) => s.point).map((s) => [s.point.lat, s.point.lng]);
  if (pts.length) v.map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 17 });
}

// ---------- interaction ----------

function select(id, { stop = null } = {}) {
  v.selected = id;
  v.hitStop = stop;
  const r = v.summary.routes.find((x) => x.id === id);
  const side = v.root.querySelector('[data-side]');
  side.scrollTop = 0;
  renderSide();
  drawMap();
  if (r && stop === null) fitRoute(r);
  side.querySelector('[data-back]')?.focus({ preventScroll: true });
  if (stop !== null) side.querySelector(`[data-stop-n="${CSS.escape(String(stop))}"]`)?.scrollIntoView({ block: 'nearest' });
}

function back() {
  const id = v.selected;
  v.selected = null;
  v.hitStop = null;
  renderSide();
  drawMap();
  const b = v.root.querySelector(`[data-route="${CSS.escape(id || '')}"]`);
  b?.focus({ preventScroll: true });
  b?.scrollIntoView({ block: 'nearest' });
}

function onClick(e) {
  const t = e.target.closest('button, a');
  if (!t || !v.root.contains(t)) return;
  if (t.dataset.go) v.app.show(t.dataset.go);
  else if (t.dataset.refresh !== undefined) refreshNow();
  else if (t.dataset.day) {
    v.day = t.dataset.day;
    v.selected = null;
    update();
  } else if (t.dataset.route) select(t.dataset.route);
  else if (t.dataset.back !== undefined) back();
  else if (t.dataset.fit !== undefined) fitRoute(null);
  else if (t.dataset.focusStop) {
    const r = v.summary.routes.find((x) => x.id === v.selected);
    const s = r?.stops.find((x) => String(x.number) === t.dataset.focusStop);
    if (s?.point) v.map.setView([s.point.lat, s.point.lng], Math.max(v.map.getZoom(), 17));
    v.hitStop = s?.number ?? null;
    v.root.querySelectorAll('.tl-item.hit').forEach((x) => x.classList.remove('hit'));
    t.closest('.tl-item')?.classList.add('hit');
  } else if (t.dataset.layer) {
    const next = v.bases[t.dataset.layer];
    if (next && next !== v.base) {
      v.map.removeLayer(v.base);
      v.base = next.addTo(v.map);
      v.base.bringToBack?.();
    }
    v.root.querySelectorAll('[data-layer]').forEach((b) => b.setAttribute('aria-pressed', String(b === t)));
  }
}

function onChange(e) {
  if (e.target.matches('[data-photos]')) {
    v.photos = e.target.checked;
    local.save('livePhotos', v.photos);
    renderSide();
    v.root.querySelector('[data-photos]')?.focus();
  }
}

function onKey(e) {
  if (e.key === 'Escape' && v.selected && !document.querySelector('.overlay, .modal-backdrop, .palette, .popover')) {
    e.preventDefault();
    e.stopPropagation();
    back();
  }
}
