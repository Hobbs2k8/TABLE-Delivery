// The Live view: how far each route of the day has got, worked out from the
// taps drivers make in the driver app (read back from TABLE's own sheet).
//
// Progress is per tap, not GPS: a stop counts once its driver marks it
// Delivered or Problem, and the "driver" on the map sits at the last stop they
// marked. The driver's phone never sends its location, and nothing here asks for it.
//
// A tap counts for a stop only when the stop number AND the street + unit
// match, the same rule the driver app uses (lib/driverRoute.js statusByStop),
// so a reprinted route never marks the wrong household. Street and unit are
// compared the way the app spells them (normalizeStreet / normalizeUnit),
// because Google Sheets can turn a unit like "0101" into the number 101.
//
// Pure functions, no DOM. Tested in test/live.test.js.

import { normalizeStreet, normalizeUnit, secondFamilyMark } from './address.js';
import { pointOf } from './makeRoutes.js';
import { weekOf } from './checkin.js';
import { deliveryDate } from './drivers.js';
import { routeParts } from './routes.js';

export const QUIET_MINUTES = 30;
export const STATUS_TEXT = { 'not-started': 'Not started', 'on-road': 'On the road', finished: 'Finished' };

const TYPES = ['start', 'delivered', 'problem', 'photo', 'finish'];
// The "What" column's words, for a sheet that sends them instead of the type.
const WHAT = { 'started route': 'start', delivered: 'delivered', problem: 'problem', photo: 'photo', 'finished route': 'finish' };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const text = (v) => (v == null ? '' : String(v)).trim();
const lower = (v) => text(v).toLowerCase().replace(/\s+/g, ' ');

/** Same household: street (with TABLE's "500." second-family mark) and unit, spelled the app's way. */
export const doorOf = (street, unit) => `${normalizeStreet(street)}#${secondFamilyMark(street)}|${normalizeUnit(unit)}`;

/**
 * Taps as TABLE's sheet sent them, cleaned: known kinds only, the tap time as a
 * number (phones queue taps with no signal and send them later, so tap time,
 * not arrival, is what orders them), duplicates dropped. Sorted by tap time.
 */
export function cleanTaps(raw) {
  const seen = new Set();
  const out = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    if (!r || typeof r !== 'object') continue;
    const type = TYPES.includes(r.type) ? r.type : WHAT[lower(r.what)] || '';
    if (!type) continue;
    let t = Date.parse(r.at);
    if (!Number.isFinite(t)) t = Date.parse(r.received);
    if (!Number.isFinite(t)) continue;
    const tap = {
      id: text(r.id),
      type,
      t,
      at: new Date(t).toISOString(),
      week: text(r.week),
      day: text(r.day),
      route: text(r.route),
      stop: text(r.stop),
      street: text(r.street),
      unit: text(r.unit),
      building: text(r.building),
      reason: text(r.problem ?? r.reason),
      note: text(r.note),
      photo: text(r.photo),
      hasPhoto: Boolean(r.hasPhoto || text(r.photo)),
      notified: text(r.notified),
      notifiedText: text(r.notifiedText),
      device: text(r.device),
    };
    const key = tap.id || [type, t, lower(tap.day), lower(tap.route), tap.stop, doorOf(tap.street, tap.unit)].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tap);
  }
  return out.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const routeKey = (day, name) => `${lower(day)}|${lower(name)}`;

/** "Ana Lopez" -> "AL"; no driver -> the route code ("01a"). For the driver marker. */
export function markerLabel(route) {
  const words = text(route.driver).split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w));
  if (words.length) return (words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2)).toUpperCase();
  return routeParts(route.name || route.title).code.slice(0, 4);
}

function stopOf(s, lookups) {
  const p = s.place || {};
  return {
    id: s.id,
    number: s.number,
    street: s.street || '',
    unit: s.unit || '',
    city: s.city || '',
    building: p.kind === 'building' ? p.label || '' : '',
    bags: s.bags ?? null,
    point: pointOf(s, lookups) || null,
    status: 'pending', // 'pending' | 'delivered' | 'problem'
    t: null,
    at: '',
    reason: '',
    note: '',
    photos: [], // Drive file ids, oldest first
    hasPhoto: false, // a photo the sheet saved, even if its id could not be read
    notified: '', // 'email' | 'text' | 'both' | 'none' | 'error' | ''
    notifiedText: '',
  };
}

function progressOf(route, taps, { now, quietMinutes, lookups }) {
  const stops = route.stops.map((s) => stopOf(s, lookups));
  const byNumber = new Map(stops.map((s) => [String(s.number), s]));
  const unmatched = [];
  let startT = null;
  let finishT = null;
  let lastStopTapT = null;
  for (const tap of taps) {
    if (tap.type === 'start') {
      if (startT === null) startT = tap.t;
      continue;
    }
    if (tap.type === 'finish') {
      finishT = tap.t;
      continue;
    }
    const s = byNumber.get(tap.stop);
    if (!s || doorOf(s.street, s.unit) !== doorOf(tap.street, tap.unit)) {
      unmatched.push(tap);
      continue;
    }
    lastStopTapT = tap.t;
    if (tap.photo && !s.photos.includes(tap.photo)) s.photos.push(tap.photo);
    if (tap.type === 'photo') {
      s.hasPhoto ||= tap.hasPhoto;
      continue;
    }
    // Delivered or problem: the latest tap wins (a driver who taps twice meant the second).
    Object.assign(s, {
      status: tap.type,
      t: tap.t,
      at: tap.at,
      reason: tap.type === 'problem' ? tap.reason : '',
      note: tap.note,
      notified: tap.type === 'delivered' ? tap.notified : '',
      notifiedText: tap.type === 'delivered' ? tap.notifiedText : '',
    });
    s.hasPhoto ||= tap.hasPhoto;
  }

  const handled = stops.filter((s) => s.status !== 'pending');
  const delivered = handled.filter((s) => s.status === 'delivered').length;
  const problems = handled.length - delivered;
  const latest = (list) => list.reduce((best, s) => (!best || s.t > best.t ? s : best), null);
  const lastStop = latest(handled);
  const lastStopOnMap = latest(handled.filter((s) => s.point));
  const lastT = taps.length ? taps[taps.length - 1].t : null;
  const allDone = stops.length > 0 && handled.length === stops.length;
  const finishedByTap = finishT !== null && (lastStopTapT === null || finishT >= lastStopTapT);
  const status = !taps.length ? 'not-started' : allDone || finishedByTap ? 'finished' : 'on-road';
  const finishedT = status === 'finished' ? Math.max(finishT ?? -Infinity, lastStop?.t ?? -Infinity) : null;
  const quietFor = status === 'on-road' && lastT !== null ? Math.floor((now - lastT) / 60000) : 0;
  const iso = (t) => (t === null || !Number.isFinite(t) ? '' : new Date(t).toISOString());

  return {
    id: route.id,
    name: route.name,
    title: route.title || route.name,
    day: route.day || '',
    // The driver assigned in the app, as on This week and the printed sheet. The file's own driver column is only a hint.
    driver: route.driver || '',
    fileDriver: route.driver ? '' : route.fileDriver || '',
    label: markerLabel(route),
    status,
    statusText: STATUS_TEXT[status],
    startedAt: iso(taps.length ? Math.min(startT ?? Infinity, taps[0].t) : null),
    finishedAt: iso(finishedT),
    lastActivity: iso(lastT),
    quiet: status === 'on-road' && quietFor > quietMinutes,
    quietFor,
    total: stops.length,
    delivered,
    problems,
    done: handled.length,
    lastStop,
    lastStopOnMap,
    nextStop: stops.find((s) => s.status === 'pending') || null,
    stops,
    noPoint: stops.filter((s) => !s.point).length,
    unmatched,
    taps,
  };
}

/**
 * Every route's progress from this week's taps.
 * routes: the routes to show (state.routes for the chosen day). raw: taps from TABLE's sheet.
 * opts: { now (ms), quietMinutes, lookups (the coordinator's address lookups), week (drop taps labelled another week) }.
 * Returns { routes, others, totals }. `others` are taps for routes that are not in the routes given
 * (another file, a renamed route): one entry per route name and day.
 */
export function liveProgress(routes, raw, { now = Date.now(), quietMinutes = QUIET_MINUTES, lookups = new Map(), week = '' } = {}) {
  const taps = cleanTaps(raw).filter((t) => !week || !t.week || t.week === week);
  const keys = new Map();
  for (const r of routes) {
    keys.set(routeKey(r.day, r.title || r.name), r.id);
    if (!keys.has(routeKey(r.day, r.name))) keys.set(routeKey(r.day, r.name), r.id);
  }
  const byRoute = new Map(routes.map((r) => [r.id, []]));
  const others = new Map();
  for (const tap of taps) {
    const id = keys.get(routeKey(tap.day, tap.route));
    if (id !== undefined) {
      byRoute.get(id).push(tap);
      continue;
    }
    const k = routeKey(tap.day, tap.route);
    if (!others.has(k)) others.set(k, { route: tap.route, day: tap.day, taps: 0, delivered: 0, problems: 0, lastAt: '' });
    const o = others.get(k);
    o.taps++;
    if (tap.type === 'delivered') o.delivered++;
    if (tap.type === 'problem') o.problems++;
    o.lastAt = tap.at;
  }
  const out = routes.map((r) => progressOf(r, byRoute.get(r.id), { now, quietMinutes, lookups }));
  return {
    routes: out,
    others: [...others.values()].sort((a, b) => (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0)),
    totals: {
      routes: out.length,
      started: out.filter((r) => r.status !== 'not-started').length,
      onRoad: out.filter((r) => r.status === 'on-road').length,
      finished: out.filter((r) => r.status === 'finished').length,
      quiet: out.filter((r) => r.quiet).length,
      stops: out.reduce((n, r) => n + r.total, 0),
      done: out.reduce((n, r) => n + r.done, 0),
      delivered: out.reduce((n, r) => n + r.delivered, 0),
      problems: out.reduce((n, r) => n + r.problems, 0),
      taps: taps.length,
    },
  };
}

/**
 * The week label the driver app puts on these routes' taps: the Monday of the week they deliver in,
 * worked out exactly as the printed sheet's driver link does (ui/sheet.js checkinLink).
 */
export function liveWeek(routes, uploadedAt, now = new Date()) {
  const day = routes.find((r) => r.day)?.day;
  return weekOf((day && deliveryDate(day, uploadedAt)) || new Date(now));
}

/**
 * Which day the Live view opens on: today if today has routes, else the day chosen
 * on This week, else 'all'. '' when the file has no days at all.
 */
export function defaultLiveDay(days, selected, now = new Date()) {
  if (!days.length) return '';
  const today = DAYS[new Date(now).getDay()];
  if (days.includes(today)) return today;
  if (days.includes(selected)) return selected;
  return days.length === 1 ? days[0] : 'all';
}

/** "just now", "40 s ago", "12 min ago", "2 h 5 min ago", "3 days ago". */
export function agoText(t, now = Date.now()) {
  const ms = now - (typeof t === 'number' ? t : Date.parse(t));
  if (!Number.isFinite(ms)) return '';
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s} s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h${m % 60 ? ` ${m % 60} min` : ''} ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? '1 day ago' : `${d} days ago`;
}

/** How long to wait before asking the sheet again: every 30 s, backing off to 5 min while it keeps failing. */
export function nextPollMs(failures, base = 30000, max = 300000) {
  return Math.min(max, base * 2 ** Math.max(0, Math.min(failures, 10)));
}
