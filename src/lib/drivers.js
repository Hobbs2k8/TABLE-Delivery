// Drivers and who drives which route this week. Pure functions, no DOM.
// Tested in test/drivers.test.js.
//
// A driver's saved preference: usual routes (codes like "01a") and usual days.
// This week's assignments start from those preferences and are changed for
// this week only; a preference changes only when the coordinator asks.

import { routeCode } from './tableWorkbook.js';
import { plural } from './text.js';

export const DAYS = ['Tuesday', 'Wednesday', 'Thursday'];
export const dayShort = (d) => String(d || '').slice(0, 3);

export function newDriver(name, id) {
  return { id, name: String(name).trim(), phone: '', notes: '', usualRoutes: [], usualDays: [] };
}

/** "1B", "01b", "Route 1b" -> "01b": one spelling for comparing and saving route codes. */
export function canonicalCode(text) {
  const c = routeCode(text);
  const m = c.match(/^(\d+)([a-z]?)$/);
  return m ? `${String(Number(m[1])).padStart(2, '0')}${m[2]}` : c;
}

/** "01a, 13B route 2" -> ['01a', '13b', '02']: route codes as typed in the Usual routes cell. */
export function parseRouteCodes(text) {
  return [...new Set(String(text ?? '').split(/[,;]+|\s+(?=\d|route)/i).map((t) => canonicalCode(t)).filter(Boolean))];
}

/** Does this driver usually drive this route? Usual days, when set, must include the route's day. */
export function isUsual(driver, route) {
  if (!driver) return false;
  const code = canonicalCode(route.name);
  if (!code || !driver.usualRoutes.map(canonicalCode).includes(code)) return false;
  return !driver.usualDays.length || !route.day || driver.usualDays.includes(route.day);
}

// A route is "most like" a driver's last route when at least this share of
// stops is the same (shared doors / the bigger of the two routes).
export const MATCH_SHARE = 0.5;

/**
 * How much of this route a driver drove most recently. route: { day, doors }
 * (door keys); profile: { week, routes: [{ name, day, doors }] } from
 * lib/stableRoutes.driverProfiles. Usual days, when set, must include the
 * route's day. Returns { shared, total, ratio, name, week } or null.
 */
export function likeness(route, driver, profile) {
  if (!driver || !profile?.routes?.length || !route.doors?.length) return null;
  if (driver.usualDays.length && route.day && !driver.usualDays.includes(route.day)) return null;
  const doors = new Set(route.doors);
  let best = null;
  for (const past of profile.routes) {
    const theirs = new Set(past.doors);
    let shared = 0;
    for (const d of theirs) if (doors.has(d)) shared++;
    if (!shared) continue;
    const ratio = shared / Math.max(doors.size, theirs.size);
    if (!best || shared > best.shared || (shared === best.shared && ratio > best.ratio)) best = { shared, total: doors.size, ratio, name: past.name, week: profile.week };
  }
  return best;
}

/** The driver whose last route is most like this one (for the driver picker). Returns { driver, ...likeness } or null. */
export function bestLikeness(route, drivers, profiles) {
  let best = null;
  for (const d of drivers) {
    const l = likeness(route, d, profiles?.get(d.id));
    if (l && (!best || l.shared > best.shared || (l.shared === best.shared && l.ratio > best.ratio))) best = { driver: d, ...l };
  }
  return best;
}

/**
 * This week's starting assignments: each route gets the driver who usually
 * drives it, or a saved driver whose name matches the file's driver column.
 *
 * With profiles (what each driver drove last, by door), a driver whose usual
 * routes match no route this week (TABLE renamed them, or routes were made
 * fresh) gets the route most like their last one, if at least MATCH_SHARE of
 * the stops are the same. Never a route that already has a driver, never a
 * second route the same day. Drivers with no usual route are only suggested
 * (week-only choices don't carry over).
 *   allRoutes: every route this week (routes may be only the undecided ones)
 *   assigned: this week's choices so far { routeId: driverId | null }
 * Returns { routeId: driverId | null }.
 */
export function prefill(routes, drivers, { profiles = null, allRoutes = routes, assigned = {} } = {}) {
  const byName = new Map(drivers.map((d) => [d.name.trim().toLowerCase(), d]));
  const out = {};
  for (const r of routes) {
    const usual = drivers.find((d) => isUsual(d, r));
    const named = r.fileDriver ? byName.get(r.fileDriver.trim().toLowerCase()) : null;
    out[r.id] = (usual || named)?.id ?? null;
  }
  if (!profiles?.size) return out;

  const taken = { ...assigned, ...out };
  const busy = new Set(allRoutes.filter((r) => taken[r.id]).map((r) => `${taken[r.id]}|${r.day}`));
  const eligible = drivers.filter((d) => profiles.has(d.id) && d.usualRoutes.length && !allRoutes.some((r) => isUsual(d, r)));
  const pairs = [];
  for (const r of routes) {
    if (out[r.id]) continue;
    for (const d of eligible) {
      const l = likeness(r, d, profiles.get(d.id));
      if (l && l.ratio >= MATCH_SHARE) pairs.push({ r, d, l });
    }
  }
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  pairs.sort((a, b) => b.l.shared - a.l.shared || b.l.ratio - a.l.ratio || cmp(a.r.id, b.r.id) || cmp(a.d.id, b.d.id));
  for (const { r, d } of pairs) {
    const k = `${d.id}|${r.day}`;
    if (out[r.id] || busy.has(k)) continue;
    out[r.id] = d.id;
    busy.add(k);
  }
  return out;
}

/** Swap the drivers of two routes (this week only). */
export function swap(byRoute, a, b) {
  return { ...byRoute, [a]: byRoute[b] ?? null, [b]: byRoute[a] ?? null };
}

/**
 * Make this route the driver's usual route (and its day a usual day). The
 * route is taken off any other driver's usual routes, so it has one owner.
 * Returns a new drivers list.
 */
export function promote(drivers, driverId, route) {
  const code = canonicalCode(route.name);
  return drivers.map((d) => {
    const has = d.usualRoutes.map(canonicalCode).includes(code);
    if (d.id === driverId) {
      return {
        ...d,
        usualRoutes: has ? d.usualRoutes : [...d.usualRoutes, code],
        usualDays: !route.day || !d.usualDays.length || d.usualDays.includes(route.day) ? d.usualDays : [...d.usualDays, route.day],
      };
    }
    return has ? { ...d, usualRoutes: d.usualRoutes.filter((c) => canonicalCode(c) !== code) } : d;
  });
}

/** The driver who usually has this route (if any). */
export const usualDriverOf = (drivers, route) => drivers.find((d) => isUsual(d, route)) ?? null;

/**
 * Drivers booked on more than one route the same day.
 * Returns Map(`${driverId}|${day}` -> [routeId, ...]) for those only.
 */
export function doubleBooked(routes, byRoute) {
  const seen = new Map();
  for (const r of routes) {
    const d = byRoute[r.id];
    if (!d) continue;
    const k = `${d}|${r.day}`;
    if (!seen.has(k)) seen.set(k, []);
    seen.get(k).push(r.id);
  }
  return new Map([...seen].filter(([, ids]) => ids.length > 1));
}

/** Short status text for the routes table. */
export function routeStatus(route, driverId) {
  if (!driverId) return 'No driver';
  if (route.problems) return 'Needs map check';
  return 'Ready';
}

/**
 * The date of a route day in the delivery week the file was loaded in: the
 * Monday-to-Sunday week of the upload, or the next week when it was loaded on
 * a weekend. Uploaded Wed Dec 2 -> Tuesday is Dec 1, Thursday is Dec 3.
 */
export function deliveryDate(day, uploadedAt) {
  const idx = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].indexOf(day);
  if (idx < 0 || !uploadedAt) return null;
  const d = new Date(uploadedAt);
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(12, 0, 0, 0);
  const dow = d.getDay();
  const toMonday = dow === 0 ? 1 : dow === 6 ? 2 : 1 - dow; // weekend: next Monday
  d.setDate(d.getDate() + toMonday + ((idx + 6) % 7));
  return d;
}

/**
 * The prefilled text message to a driver. appLink (optional) is the driver app link for this route:
 * opening it on their phone saves the route there, with the map and delivery photos.
 */
export function driverMessage(route, driver, dateText = '', appLink = '') {
  const first = driver?.name ? driver.name.trim().split(/\s+/)[0] : '';
  const when = dateText || route.day; // dateText already names the day ("Tuesday, Nov 10")
  const lines = [
    `${first ? `Hi ${first}, h` : 'H'}ere's ${route.title}${when ? ` for ${when}` : ''}: ${plural(route.households, 'stop')}${route.hasBags ? `, ${plural(route.bags, 'bag')}` : ''}.`,
  ];
  if (route.links.length === 1) lines.push(`Map: ${route.links[0].url}`);
  else route.links.forEach((l) => lines.push(`${l.label}: ${l.url}`));
  if (appLink) lines.push(`Driver app (map, next stop, delivery photos): ${appLink}`);
  return lines.join('\n');
}
