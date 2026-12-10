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

/**
 * This week's starting assignments: each route gets the driver who usually
 * drives it, or a saved driver whose name matches the file's driver column.
 * Returns { routeId: driverId | null }.
 */
export function prefill(routes, drivers) {
  const byName = new Map(drivers.map((d) => [d.name.trim().toLowerCase(), d]));
  const out = {};
  for (const r of routes) {
    const usual = drivers.find((d) => isUsual(d, r));
    const named = r.fileDriver ? byName.get(r.fileDriver.trim().toLowerCase()) : null;
    out[r.id] = (usual || named)?.id ?? null;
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
