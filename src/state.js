// App state. This week's parsed file, drivers and assignments are kept in
// this browser's localStorage (store/local.js) so the app reopens where it
// was; nothing here is ever sent anywhere. Building pins, complexes and the
// opt-in address list live in IndexedDB (store/db.js).

import { resolveStops } from './lib/complexes.js';
import { buildRoutes, unroutedStops } from './lib/routes.js';
import { splitRouteLinks, destinationFor } from './lib/mapsLinks.js';
import { findIssues } from './lib/issues.js';
import { DEFAULT_RULES, estimateMinutes } from './lib/makeRoutes.js';
import { checkWeek, doorPins, doorKey } from './lib/addressBook.js';
import { weekOf } from './lib/checkin.js';
import { prefill, routeStatus, doubleBooked } from './lib/drivers.js';
import { matchStops, noteWeek, isFlagged } from './lib/newFamilies.js';
import { driverProfiles, deliveryWeek, entryKey, emptyMemory } from './lib/stableRoutes.js';
import * as local from './store/local.js';

export const state = {
  view: 'week', // 'week' | 'drivers' | 'settings' | 'columns'
  // ---- this week's file (saved to localStorage) ----
  fileName: '',
  uploadedAt: '',
  format: '', // 'table-workbook' or '' (single sheet / CSV)
  headers: [],
  rows: [], // raw rows, only while matching columns
  mapping: null,
  warnings: [], // parse warnings: [{ kind, route, text }]
  pending: null, // a new file waiting on Match columns: { fileName, uploadedAt, format, warnings }
  baseStops: [], // straight from the file, one per household
  skipped: [],
  pickups: 0, // pickup households left out
  fileHasRoutes: true,
  assignments: new Map(), // stopId -> { route, order, day } from "Make routes" or "Move"
  routesMadeAt: null,
  // ---- derived ----
  lookups: new Map(), // address key -> { lat, lng }, only for addresses the coordinator chose to look up
  stops: [],
  routes: [],
  waiting: [],
  issues: [],
  booked: new Map(), // `${driverId}|${day}` -> [routeId] for drivers on 2+ routes the same day
  // ---- people ----
  drivers: [],
  weekAssign: { weekId: '', byRoute: {} }, // this week only
  families: { flagWeeks: 1, list: [] }, // activated new families (lib/newFamilies.js), flagged on their first deliveries
  routeMemory: emptyMemory(), // past weeks' routes by door, no names (lib/stableRoutes.js; IndexedDB settings)
  profiles: new Map(), // driverId -> what they drove last (from routeMemory)
  // ---- UI ----
  day: 'all',
  selected: new Set(), // route ids
  panelRoute: null, // route id open in the detail panel
  // ---- saved in IndexedDB (loaded at startup) ----
  complexes: [],
  pins: [],
  addressBook: [],
  fresh: [],
  freshToSave: [],
  perLink: 10,
  checkin: { url: '', key: '' },
  rules: DEFAULT_RULES,
};

export const hasWeek = () => state.baseStops.length > 0;
// The week is the file: loading the same file again (a corrected export) keeps
// this week's driver changes; a different file starts from usual routes.
export const weekId = () => state.fileName || '';
/** This file's place in the route memory: its delivery week + file name. */
export const memoryKey = () => (hasWeek() ? entryKey(deliveryWeek(state.uploadedAt), state.fileName) : '');

/** Re-run everything after the file, complexes, pins, routes, drivers or settings change. */
export function recompute() {
  const base = state.baseStops.map((s) => (state.assignments.has(s.id) ? { ...s, ...state.assignments.get(s.id) } : s));
  const doors = doorPins(state.addressBook);
  state.stops = flagNewFamilies(resolveStops(base, { complexes: state.complexes, pins: state.pins, doors }));
  const week = checkWeek(state.stops, state.addressBook, weekOf());
  const freshIds = new Set(week.fresh.map((s) => s.id));
  state.fresh = state.stops.filter((s) => freshIds.has(s.id));
  state.freshToSave = week.toSave;

  const built = buildRoutes(state.stops).map((r) => ({ ...r, fileDriver: r.driver, doors: r.stops.map(doorKey) }));
  state.profiles = driverProfiles(state.routeMemory, memoryKey());
  // A route this week hasn't decided on yet (new file, or just made) starts
  // from its usual driver. Once set, even to "no driver", this week's choice stands.
  if (weekId() && state.weekAssign.weekId !== weekId()) state.weekAssign = { weekId: weekId(), byRoute: {} };
  const undecided = built.filter((r) => !(r.id in state.weekAssign.byRoute));
  if (undecided.length && weekId()) {
    const filled = prefill(undecided, state.drivers, { profiles: state.profiles, allRoutes: built, assigned: state.weekAssign.byRoute });
    state.weekAssign = { ...state.weekAssign, byRoute: { ...state.weekAssign.byRoute, ...filled } };
    local.saveAssignments(state.weekAssign);
  }
  const byId = new Map(state.drivers.map((d) => [d.id, d]));
  state.routes = built.map((r) => {
    const minutes = estimateMinutes(r.stops, state.rules, state.lookups);
    const driverId = state.weekAssign.byRoute[r.id] ?? null;
    const driver = driverId ? byId.get(driverId) : null;
    return {
      ...r,
      minutes,
      // The 30-bag / 2-hour rules are for routes the app makes; TABLE's own routes aren't second-guessed.
      overBags: !state.fileHasRoutes && r.bags > state.rules.maxBags,
      overTime: !state.fileHasRoutes && minutes !== null && minutes > state.rules.maxMinutes,
      links: splitRouteLinks(r.stops, state.perLink),
      places: new Set(r.stops.map(destinationFor)).size, // distinct doors to drive to
      driverId: driver ? driverId : null,
      driver: driver?.name || '', // printed on the sheet
      statusText: routeStatus(r, driver ? driverId : null),
    };
  });
  state.booked = doubleBooked(state.routes, Object.fromEntries(state.routes.map((r) => [r.id, r.driverId])));
  state.waiting = unroutedStops(state.stops);
  state.issues = findIssues({
    stops: state.stops,
    complexes: state.complexes,
    pins: state.pins,
    doors,
    fresh: state.fresh,
    skipped: state.skipped,
    routes: state.routes,
    waiting: state.waiting,
    rules: state.rules,
  });
  if (state.day !== 'all' && !routeDays().some((d) => d.label === state.day)) state.day = 'all';
  const ids = new Set(state.routes.map((r) => r.id));
  state.selected = new Set([...state.selected].filter((id) => ids.has(id)));
  if (state.panelRoute && !ids.has(state.panelRoute)) state.panelRoute = null;
}

/**
 * Families staff activated after a route preview: note that their door is in
 * this week's file, and flag their stop for the welcome packet on their first
 * deliveries (TABLE's own "New Family" note in the file flags it too).
 */
function flagNewFamilies(stops) {
  const week = weekId();
  if (!week || !state.families.list.length) return stops;
  const matched = matchStops(stops, state.families.list);
  if (!matched.size) return stops;
  const list = noteWeek(state.families.list, week, new Set([...matched.values()].map((f) => f.id)));
  if (list !== state.families.list) {
    state.families = { ...state.families, list };
    local.saveFamilies(state.families);
  }
  const byId = new Map(list.map((f) => [f.id, f]));
  return stops.map((s) => {
    const f = matched.get(s.id) && byId.get(matched.get(s.id).id);
    if (!f) return s;
    return isFlagged(f, week, state.families.flagWeeks) ? { ...s, familyId: f.id, newFamily: true, newFamilyActivated: true } : { ...s, familyId: f.id };
  });
}

export function saveFamilies() {
  local.saveFamilies(state.families);
}

/** Delivery days that have routes, in week order, with totals for the table footer. */
export function routeDays() {
  const days = new Map();
  for (const r of state.routes) {
    if (!r.day) continue;
    const d = days.get(r.day) || { label: r.day, order: r.dayOrder, routes: 0, bags: 0 };
    d.routes++;
    d.bags += r.bags;
    days.set(r.day, d);
  }
  return [...days.values()].sort((a, b) => a.order - b.order);
}

/** Routes shown for the chosen delivery day. */
export const visibleRoutes = () => state.routes.filter((r) => state.day === 'all' || r.day === state.day);

/** Totals for a list of routes (the table footer and the top bar). */
export function totalsOf(routes) {
  return {
    routes: routes.length,
    stops: routes.reduce((n, r) => n + r.places, 0),
    households: routes.reduce((n, r) => n + r.households, 0),
    bags: routes.reduce((n, r) => n + r.bags, 0),
    special: routes.reduce((n, r) => n + r.special, 0),
    regular: routes.reduce((n, r) => n + r.bags - r.special, 0),
    noDriver: routes.filter((r) => !r.driverId).length,
  };
}
export const totals = () => totalsOf(visibleRoutes());

// ---- Saving (autosave; the "Saved" indicator listens to store/local.js) ----

export function persistWeek() {
  if (!hasWeek()) return;
  local.saveWeek({
    fileName: state.fileName,
    uploadedAt: state.uploadedAt,
    format: state.format,
    mapping: state.mapping,
    warnings: state.warnings,
    baseStops: state.baseStops,
    skipped: state.skipped,
    pickups: state.pickups,
    fileHasRoutes: state.fileHasRoutes,
    assignments: state.assignments,
    routesMadeAt: state.routesMadeAt,
  });
}

/** Restore the last file from this browser. Returns true when there was one. */
export function restoreWeek() {
  const w = local.loadWeek();
  if (!w) return false;
  Object.assign(state, {
    fileName: w.fileName || '',
    uploadedAt: w.uploadedAt || '',
    format: w.format || '',
    mapping: w.mapping || null,
    warnings: Array.isArray(w.warnings) ? w.warnings : [],
    baseStops: w.baseStops,
    skipped: w.skipped || [],
    pickups: w.pickups || 0,
    fileHasRoutes: w.fileHasRoutes !== false,
    assignments: w.assignments,
    routesMadeAt: w.routesMadeAt ? new Date(w.routesMadeAt) : null,
  });
  return true;
}

export function saveDrivers() {
  local.saveDrivers(state.drivers);
}

/** This week only: set (or clear) a route's driver. */
export function setRouteDriver(routeId, driverId) {
  state.weekAssign = { ...state.weekAssign, byRoute: { ...state.weekAssign.byRoute, [routeId]: driverId || null } };
  local.saveAssignments(state.weekAssign);
}

export function setWeekAssign(byRoute) {
  state.weekAssign = { ...state.weekAssign, byRoute };
  local.saveAssignments(state.weekAssign);
}
