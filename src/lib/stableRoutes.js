// Keeping routes the same week to week. Drivers know their route; a new or
// departed household shouldn't reshuffle everyone else's.
//
// Route memory: after routes are made, kept, moved or given drivers, the app
// remembers each route of the week: its name, day, stop order as door keys
// (street, town, unit from lib/addressBook.js; never names) and the driver
// who had it. Stored in this browser (IndexedDB settings, id 'routeMemory')
// and in the JSON backup:
//   { version: 1, entries: [{ key: 'YYYY-MM-DD|file name', week, file, savedAt,
//       routes: [{ name, day, dayOrder, doors: [doorKey], driverId }] }] }
// The newest MEMORY_WEEKS weeks are kept.
//
// keepRoutes() puts this week's households back on the routes they were on,
// in the same order, adds new households where they add the least driving,
// and only makes new routes for the ones that fit nowhere.
//
// Pure functions, no DOM. ui/routesCard.js runs keepRoutes() in
// lib/routeWorker.js. Tested in test/stableRoutes.test.js.

import { build, bestInsertion, routeMinutes } from './routing.js';
import { pointOf, routingGroups, assignmentsFrom, assignDays, routeArea, routeAngle } from './makeRoutes.js';
import { doorKey } from './addressBook.js';
import { dayInfo, dayShort } from './columns.js';

export const MEMORY_SETTING = 'routeMemory';
export const MEMORY_WEEKS = 8;
const PER_WEEK = 3; // files remembered per week (a corrected file, a test file)

export const emptyMemory = () => ({ version: 1, entries: [] });

/** A stored value (or anything else) as a memory with only well-formed entries. */
export function normalizeMemory(m) {
  const entries = Array.isArray(m?.entries)
    ? m.entries.filter((e) => e && typeof e.key === 'string' && typeof e.week === 'string' && Array.isArray(e.routes))
    : [];
  return { version: 1, entries };
}

/**
 * The Monday of the delivery week a file was loaded for, as YYYY-MM-DD: the
 * week of the upload, or the next week when it was loaded on a weekend (the
 * same rule as the dates on the sheets, drivers.deliveryDate).
 */
export function deliveryWeek(uploadedAt) {
  const d = uploadedAt ? new Date(uploadedAt) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  d.setHours(12, 0, 0, 0);
  const dow = d.getDay();
  d.setDate(d.getDate() + (dow === 0 ? 1 : dow === 6 ? 2 : 1 - dow));
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const entryKey = (week, file) => `${week}|${file || ''}`;

/** The id buildRoutes gives a route: day + name. */
const routeId = (r) => (r.day ? `${r.day}|${r.name}` : r.name);

/** What to remember about this week's routes. routes: built routes with stops and driverId. */
export function snapshot(routes, { week, file, savedAt = new Date().toISOString() }) {
  return {
    key: entryKey(week, file),
    week,
    file: file || '',
    savedAt,
    routes: routes
      .filter((r) => r.stops?.length)
      .map((r) => ({
        name: r.name,
        day: r.day || '',
        dayOrder: Number.isFinite(r.dayOrder) ? r.dayOrder : dayInfo(r.day).order,
        doors: r.stops.map(doorKey).filter(Boolean),
        driverId: r.driverId || null,
      })),
  };
}

/** Same routes, order and drivers (ignores when it was saved). */
export const sameRoutes = (a, b) => JSON.stringify(a?.routes ?? null) === JSON.stringify(b?.routes ?? null);

const newestFirst = (a, b) => (a.week < b.week ? 1 : a.week > b.week ? -1 : String(b.savedAt).localeCompare(String(a.savedAt)));

function trim(entries, maxWeeks) {
  const sorted = [...entries].sort(newestFirst);
  const weeks = [...new Set(sorted.map((e) => e.week))].slice(0, maxWeeks);
  const out = [];
  for (const w of weeks) out.push(...sorted.filter((e) => e.week === w).slice(0, PER_WEEK));
  return { version: 1, entries: out };
}

/** Add (or replace) one file's routes, keeping the newest weeks. */
export function remember(memory, entry, maxWeeks = MEMORY_WEEKS) {
  const entries = normalizeMemory(memory).entries.filter((e) => e.key !== entry.key);
  if (entry.routes.length) entries.push(entry);
  return trim(entries, maxWeeks);
}

/** Backup import: both lists, the most recently saved copy of each file's week wins. */
export function mergeMemory(mine, theirs, maxWeeks = MEMORY_WEEKS) {
  const byKey = new Map(normalizeMemory(mine).entries.map((e) => [e.key, e]));
  for (const e of normalizeMemory(theirs).entries) {
    const cur = byKey.get(e.key);
    if (!cur || String(e.savedAt) > String(cur.savedAt)) byKey.set(e.key, e);
  }
  return trim([...byKey.values()], maxWeeks);
}

/**
 * Which remembered week to keep routes from: the newest one that shares about
 * as many doors with this week's file as the best match does (so a test file
 * loaded in between doesn't count). This file's own routes are used only when
 * nothing else matches (the same file loaded again). Returns { entry, shared } or null.
 */
export function pickSource(memory, stops, ownKey = '') {
  const doors = new Set(stops.map(doorKey).filter(Boolean));
  const scored = normalizeMemory(memory)
    .entries.filter((e) => e.routes.length)
    .map((e) => ({ e, shared: new Set(e.routes.flatMap((r) => r.doors).filter((d) => doors.has(d))).size }));
  const pick = (list) => {
    const best = Math.max(0, ...list.map((x) => x.shared));
    if (!best) return null;
    return list.filter((x) => x.shared >= 0.8 * best).sort((a, b) => newestFirst(a.e, b.e))[0];
  };
  const found = pick(scored.filter((x) => x.e.key !== ownKey)) || pick(scored.filter((x) => x.e.key === ownKey));
  return found ? { entry: found.e, shared: found.shared } : null;
}

/** Every route name in memory (new routes must not reuse one). */
export const rememberedNames = (memory) => normalizeMemory(memory).entries.flatMap((e) => e.routes.map((r) => r.name));

/**
 * What each driver drove most recently (leaving out this file's own routes):
 * Map(driverId -> { week, routes: [{ name, day, doors }] }).
 */
export function driverProfiles(memory, excludeKey = '') {
  const out = new Map();
  const entries = normalizeMemory(memory).entries.filter((e) => e.key !== excludeKey).sort(newestFirst);
  for (const e of entries) {
    for (const r of e.routes) {
      if (!r.driverId) continue;
      const p = out.get(r.driverId);
      if (!p) out.set(r.driverId, { week: e.week, routes: [r] });
      else if (p.week === e.week) p.routes.push(r);
    }
  }
  return out;
}

// ---------- Keeping routes ----------

const bagsOf = (s) => s.bags ?? 1;
const byAddress = (a, b) => {
  const ka = `${a.key}${a.unit}`;
  const kb = `${b.key}${b.unit}`;
  return ka < kb ? -1 : ka > kb ? 1 : a.fileIndex - b.fileIndex;
};

/** The highest route number used in these names ("Tue 03 · Carrboro" -> 3, "13b-Glen" -> 13). */
export function highestNumber(names) {
  let max = 0;
  for (const n of names) {
    const m = String(n ?? '').match(/(\d+)/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

const madeName = (day, n, stops) => {
  const area = routeArea(stops);
  return `${day ? `${dayShort(day)} ` : ''}${String(n).padStart(2, '0')}${area ? ` · ${area}` : ''}`;
};

/** Map points, bags and minutes of a route (points null when a stop has none). */
function measure(r, rules, lookups) {
  const pts = r.stops.map((s) => pointOf(s, lookups));
  r.pts = pts.every(Boolean) ? pts : null;
  r.bags = r.stops.reduce((n, s) => n + bagsOf(s), 0);
  r.mins = r.pts ? routeMinutes(r.pts, rules.depot, rules.stopMinutes) : null;
  return r;
}

const withinLimits = (bags, mins, count, rules) =>
  bags <= rules.maxBags && (mins === null || mins <= rules.maxMinutes) && !(rules.maxStops > 0 && count > rules.maxStops);

/** The current behavior: every household routed from scratch. */
export function freshRoutes(stops, rules, lookups = new Map()) {
  const { groups, missing } = routingGroups(stops, lookups);
  const results = groups.map((g) => build(g.households, { ...rules, seed: 1 }));
  return { fresh: true, assignments: assignmentsFrom(groups, results, rules, lookups), missing: missing.map((s) => s.id), summary: null, flags: [] };
}

/**
 * Keep last week's routes for this week's households.
 *   stops: this week's households (key, unit, day from the file, bags, map point)
 *   remembered: a memory entry ({ week, routes: [{ name, day, dayOrder, doors }] })
 *   avoid: route names new routes must not reuse (rememberedNames)
 * Returns { fresh: false, assignments: Map(stopId -> { route, order, day, dayOrder }),
 *           missing: [stopId], summary, flags }. With nothing remembered it makes fresh routes.
 */
export function keepRoutes({ stops, remembered, rules, lookups = new Map(), avoid = [] }) {
  if (!remembered?.routes?.length) return freshRoutes(stops, rules, lookups);
  const fileDays = stops.some((s) => s.day);
  const sorted = [...stops].sort(byAddress);
  const queues = new Map();
  for (const s of sorted) {
    const k = doorKey(s);
    if (!k) continue;
    if (!queues.has(k)) queues.set(k, []);
    queues.get(k).push(s);
  }

  // 1. Remembered households stay on their route, in the same order.
  const used = new Set();
  const movedIds = new Set(); // the file moved them to another delivery day
  const routes = [];
  for (const rr of remembered.routes) {
    const route = {
      name: rr.name,
      day: rr.day || '',
      dayOrder: Number.isFinite(rr.dayOrder) ? rr.dayOrder : dayInfo(rr.day).order,
      stops: [],
      kept: 0,
      added: 0,
      gone: 0,
      movedOut: 0,
    };
    for (const door of rr.doors) {
      const q = (queues.get(door) || []).filter((s) => !used.has(s.id));
      if (!q.length) {
        route.gone++;
        continue;
      }
      const s = q.find((x) => !fileDays || !x.day || !route.day || x.day === route.day);
      if (!s) {
        used.add(q[0].id);
        movedIds.add(q[0].id);
        route.movedOut++;
        continue;
      }
      if (fileDays && !route.day && s.day) Object.assign(route, { day: s.day, dayOrder: s.dayOrder });
      used.add(s.id);
      route.stops.push(s);
      route.kept++;
    }
    routes.push(measure(route, rules, lookups));
  }
  const live = routes.filter((r) => r.stops.length);

  // 2. New households (and ones on a new day) go where they add the least
  //    driving on their day, if the route stays within the limits. Cheapest first.
  const newcomers = sorted.filter((s) => !used.has(s.id) || movedIds.has(s.id));
  const missing = newcomers.filter((s) => !pointOf(s, lookups));
  const sameDay = (r, h) => !fileDays || !h.day || r.day === h.day;
  const cost = (h, p, r) => {
    if (!r.pts || !sameDay(r, h)) return null;
    const ins = bestInsertion(r.pts, p, rules.depot, rules.stopMinutes);
    return withinLimits(r.bags + bagsOf(h), r.mins + ins.added, r.stops.length + 1, rules) ? ins : null;
  };
  const pending = newcomers
    .filter((s) => pointOf(s, lookups))
    .map((h) => {
      const p = pointOf(h, lookups);
      return { h, p, c: live.map((r) => cost(h, p, r)) };
    });
  let placedNew = 0;
  while (pending.length) {
    let best = null;
    pending.forEach((x, i) =>
      x.c.forEach((ins, j) => {
        if (ins && (!best || ins.added < best.ins.added)) best = { i, j, ins };
      }),
    );
    if (!best) break;
    const r = live[best.j];
    const h = pending[best.i].h;
    r.stops.splice(best.ins.index, 0, h);
    r.added++;
    if (!movedIds.has(h.id)) placedNew++;
    measure(r, rules, lookups);
    pending.splice(best.i, 1);
    for (const x of pending) x.c[best.j] = cost(x.h, x.p, r);
  }

  // 3. The ones that fit nowhere get new routes, numbered after every remembered name.
  const leftover = pending.map((x) => x.h);
  const made = [];
  if (leftover.length) {
    const { groups } = routingGroups(leftover, lookups);
    for (const g of groups) {
      for (const ids of build(g.households, { ...rules, seed: 1 }).routes) {
        made.push({ day: g.day, dayOrder: g.dayOrder, stops: ids.map((id) => g.stops[id]), isNew: true, kept: 0, gone: 0, movedOut: 0 });
      }
    }
    const dayless = made.filter((r) => !r.day);
    if (dayless.length && rules.days?.length) assignDays(dayless, rules.days, live);
    let next = highestNumber([...avoid, ...remembered.routes.map((r) => r.name)]) + 1;
    made
      .map((r) => ({ r, a: routeAngle(r.stops, rules.depot, lookups) }))
      .sort((x, y) => (x.r.dayOrder ?? 99) - (y.r.dayOrder ?? 99) || x.a - y.a)
      .forEach(({ r }) => {
        r.name = madeName(r.day, next++, r.stops);
        r.added = r.stops.length;
        measure(r, rules, lookups);
      });
  }

  const all = [...live, ...made];
  const assignments = new Map();
  for (const r of all) r.stops.forEach((s, k) => assignments.set(s.id, { route: r.name, order: k + 1, day: r.day, dayOrder: r.dayOrder ?? 99 }));

  const lost = new Set(live.filter((r) => r.gone || r.movedOut).map(routeId));
  const sum = (key) => routes.reduce((n, r) => n + r[key], 0);
  const summary = {
    week: remembered.week || '',
    file: remembered.file || '',
    routes: all.map((r) => ({ name: r.name, day: r.day, households: r.stops.length, kept: r.kept, added: r.added, gone: r.gone, movedOut: r.movedOut, isNew: Boolean(r.isNew) })),
    emptied: routes.filter((r) => !r.stops.length).map((r) => ({ name: r.name, day: r.day, gone: r.gone, movedOut: r.movedOut })),
    lost: [...lost],
    totals: {
      households: stops.length,
      kept: sum('kept'),
      newHouseholds: newcomers.length - movedIds.size,
      added: placedNew, // new households put on a kept route
      moved: movedIds.size, // on a new delivery day this week
      gone: sum('gone'),
      newRoutes: made.length,
      inNewRoutes: leftover.length,
      missing: missing.length,
    },
  };
  return { fresh: false, assignments, missing: missing.map((s) => s.id), summary, flags: flagRoutes(all, rules, lookups, lost) };
}

// ---------- Flags and fixes ----------

/**
 * Routes to look at after keeping: over a limit ('over'), or left with only a
 * few households after some left ('small', with the route that could take them).
 * routes: [{ name, day, stops }]; lost: Set of route ids that lost households this week.
 * Nothing is changed: the coordinator decides.
 */
export function flagRoutes(routes, rules, lookups = new Map(), lost = new Set()) {
  const flags = [];
  for (const route of routes) {
    if (!route.stops.length) continue;
    const r = measure({ ...route, stops: route.stops }, rules, lookups);
    const over = {
      bags: r.bags > rules.maxBags,
      minutes: r.mins !== null && r.mins > rules.maxMinutes,
      stops: rules.maxStops > 0 && r.stops.length > rules.maxStops,
    };
    const base = { id: routeId(route), name: route.name, day: route.day || '', households: r.stops.length, bags: r.bags, minutes: r.mins };
    if (over.bags || over.minutes || over.stops) flags.push({ kind: 'over', ...base, over });
    else if (lost.has(routeId(route)) && (r.stops.length <= 2 || r.bags <= rules.maxBags / 4)) {
      const into = bestAbsorber(route, routes, rules, lookups);
      flags.push({ kind: 'small', ...base, into: into ? { id: routeId(into.route), name: into.route.name, added: into.added } : null });
    }
  }
  return flags;
}

/**
 * Put all of one route's households onto another route, each where it adds the
 * least driving. Returns { stops (new order), added minutes } or null when a
 * stop has no map point or the result breaks a limit.
 */
export function absorb(stops, target, rules, lookups = new Map()) {
  const order = [...target.stops];
  const pts = order.map((s) => pointOf(s, lookups));
  let added = 0;
  for (const s of stops) {
    const p = pointOf(s, lookups);
    if (!p || pts.some((x) => !x)) return null;
    const ins = bestInsertion(pts, p, rules.depot, rules.stopMinutes);
    order.splice(ins.index, 0, s);
    pts.splice(ins.index, 0, p);
    added += ins.added;
  }
  const bags = order.reduce((n, s) => n + bagsOf(s), 0);
  return withinLimits(bags, routeMinutes(pts, rules.depot, rules.stopMinutes), order.length, rules) ? { stops: order, added } : null;
}

/** The route on the same day that can take all of `from`'s households for the least driving. */
export function bestAbsorber(from, routes, rules, lookups = new Map()) {
  let best = null;
  for (const t of routes) {
    if (routeId(t) === routeId(from) || !t.stops.length) continue;
    if (from.day && t.day && t.day !== from.day) continue;
    const plan = absorb(from.stops, t, rules, lookups);
    if (plan && (!best || plan.added < best.added)) best = { route: t, ...plan };
  }
  return best;
}

/** Assignments for a route after absorb(): every stop on the target, numbered 1..n. */
export function absorbAssignments(plan, target) {
  return new Map(plan.stops.map((s, k) => [s.id, { route: target.name, order: k + 1, day: target.day || '', dayOrder: target.dayOrder ?? 99 }]));
}

/** Households for routing.build() from one route's stops, or null if a stop has no map point. */
export function householdsOf(stops, lookups = new Map()) {
  const out = [];
  for (const [i, s] of stops.entries()) {
    const p = pointOf(s, lookups);
    if (!p) return null;
    out.push({ id: i, lat: p.lat, lng: p.lng, bags: bagsOf(s) });
  }
  return out;
}

/**
 * Rebuild just one route: solved is routing.build() on householdsOf(route.stops).
 * The biggest part keeps the route's name; any others get new numbers after
 * every name in `avoid`. Returns assignments for every stop of the route.
 */
export function rebuildAssignments(route, solved, avoid = []) {
  const parts = solved.routes.map((ids) => ids.map((i) => route.stops[i])).sort((a, b) => b.length - a.length);
  let next = highestNumber([...avoid, route.name]) + 1;
  const out = new Map();
  parts.forEach((stops, i) => {
    const name = i === 0 ? route.name : madeName(route.day, next++, stops);
    stops.forEach((s, k) => out.set(s.id, { route: name, order: k + 1, day: route.day || '', dayOrder: route.dayOrder ?? 99 }));
  });
  return out;
}
