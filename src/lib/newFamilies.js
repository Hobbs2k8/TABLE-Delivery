// New families: preview which route and day a prospective family would get,
// without adding them to any route, then flag them once TABLE activates them.
//
// TABLE's own system decides who is on the weekly file. Previewing here never
// touches this week's routes. "Activate" records the family's door in this
// browser, so the first time that door appears in a weekly file its stop is
// flagged "New family: welcome packet" on the printed sheet, the route panel and
// the driver's phone, for as many deliveries as the coordinator chooses.
//
// A family record holds only what's needed to find the door: street, unit,
// town, ZIP, plus the route/day staff told the family. No names or phones.
//
// Pure functions, no DOM. Tested in test/newFamilies.test.js.

import { parseFullAddress, splitUnit, addressKey, normalizeUnit } from './address.js';
import { doorKey } from './addressBook.js';
import { pointOf } from './makeRoutes.js';
import { distanceMeters } from './geo.js';

export const DEFAULT_FLAG_WEEKS = 1;

/** "300 Meadowlark Ln, Apt C104, Chapel Hill 27516" -> { street, unit, city, zip, key, door }. */
export function parseProspect(text) {
  const p = parseFullAddress(String(text || '').trim());
  const split = splitUnit(p.street || '');
  // "Chapel Hill 27516" or "Chapel Hill, NC 27516": the ZIP helps the map search only.
  const town = String(p.city || '').match(/^(.*?)[\s,]*(?:\bNC\b)?[\s,]*(\d{5})(?:-\d{4})?$/i);
  const out = {
    street: split.street,
    unit: normalizeUnit(split.unit || p.unit || ''),
    city: (town ? town[1] : p.city || '').trim(),
    zip: p.zip || (town ? town[2] : ''),
    state: p.state || '',
  };
  // TABLE's file has no ZIPs, so doors are matched on street and town.
  out.key = addressKey({ street: out.street, city: out.city });
  out.door = out.key ? doorKey(out) : '';
  return out;
}

/** "300 MEADOWLARK LN|CHAPEL HILL" -> "MEADOWLARK LN|CHAPEL HILL": the street without the house number. */
const streetOf = (key) => String(key || '').replace(/^\d+[A-Z]?\s+/, '');

/**
 * Where would this address fit this week? For each delivery day, the routes
 * ranked by how close they already go:
 *   1. same building or address as a stop on the route,
 *   2. nearest stop on the map (when the address and the route's stops have points),
 *   3. same street as a stop (when there are no map points yet).
 * Returns { days: [{ day, options: [{ route, reason, kind, near, meters }] }], mapped, total }.
 * `mapped` / `total` say how many of this week's households have a map point.
 */
export function fitRoutes(prospect, point, routes, lookups = new Map(), { perDay = 3 } = {}) {
  let mapped = 0;
  let total = 0;
  const byDay = new Map();
  for (const r of routes) {
    const pts = r.stops.map((s) => ({ s, p: pointOf(s, lookups) }));
    total += pts.length;
    mapped += pts.filter((x) => x.p).length;
    const keyOf = (s) => addressKey({ street: s.street, city: s.city });
    const sameDoor = r.stops.filter((s) => keyOf(s) && keyOf(s) === prospect.key);
    const sameStreet = r.stops.filter((s) => keyOf(s) && streetOf(keyOf(s)) === streetOf(prospect.key));
    let nearest = null;
    if (point) {
      for (const { s, p } of pts) {
        if (!p) continue;
        const m = distanceMeters(point, p);
        if (!nearest || m < nearest.meters) nearest = { stop: s, meters: m };
      }
    }
    let option = null;
    if (sameDoor.length) option = { kind: 'same-address', near: sameDoor[0], meters: 0, count: sameDoor.length };
    else if (nearest) option = { kind: 'nearest', near: nearest.stop, meters: nearest.meters };
    else if (sameStreet.length) option = { kind: 'same-street', near: sameStreet[0], meters: null, count: sameStreet.length };
    if (!option) continue;
    const day = r.day || '';
    if (!byDay.has(day)) byDay.set(day, { day, order: r.dayOrder ?? 99, options: [] });
    byDay.get(day).options.push({ route: r, ...option });
  }
  const rank = { 'same-address': 0, nearest: 1, 'same-street': 2 };
  const days = [...byDay.values()]
    .sort((a, b) => a.order - b.order)
    .map(({ day, options }) => ({
      day,
      options: options
        .sort((a, b) => rank[a.kind] - rank[b.kind] || (a.meters ?? Infinity) - (b.meters ?? Infinity) || a.route.name.localeCompare(b.route.name, undefined, { numeric: true }))
        .slice(0, perDay),
    }));
  return { days, mapped, total };
}

/** A new activated family from a preview. */
export function activate(prospect, { id, route = null, day = '', at = new Date().toISOString() } = {}) {
  return {
    id,
    street: prospect.street,
    unit: prospect.unit || '',
    city: prospect.city || '',
    zip: prospect.zip || '',
    key: prospect.key,
    door: prospect.door,
    day,
    route, // the route code staff told the family, e.g. "03b"
    activatedAt: at,
    weeks: [], // weekly files their door has appeared in, oldest first
  };
}

/**
 * Activated families whose door is in this week's stops: Map(stopId -> family).
 * A family's door matches a stop with the same address and unit (TABLE's
 * spelling of "Apt" or "#" doesn't matter).
 */
export function matchStops(stops, families) {
  const byDoor = new Map(families.filter((f) => f.door).map((f) => [f.door, f]));
  const out = new Map();
  if (!byDoor.size) return out;
  for (const s of stops) {
    const f = byDoor.get(doorKey({ key: addressKey({ street: s.street, city: s.city }), unit: s.unit }));
    if (f) out.set(s.id, f);
  }
  return out;
}

/** Record that these families' doors are in this week's file. Returns the new list, or the same list when nothing changed. */
export function noteWeek(families, weekId, seenIds) {
  if (!weekId || !seenIds.size) return families;
  let changed = false;
  const next = families.map((f) => {
    if (!seenIds.has(f.id) || f.weeks.includes(weekId)) return f;
    changed = true;
    return { ...f, weeks: [...f.weeks, weekId] };
  });
  return changed ? next : families;
}

/** Is the welcome-packet flag on for this family this week? On for their first `flagWeeks` weekly files. */
export function isFlagged(family, weekId, flagWeeks = DEFAULT_FLAG_WEEKS) {
  const i = family.weeks.indexOf(weekId);
  return i >= 0 && i < flagWeeks;
}

/** Short status for the list: waiting, flagged this week, or done. */
export function familyStatus(family, weekId, flagWeeks = DEFAULT_FLAG_WEEKS) {
  if (!family.weeks.length) return { kind: 'waiting', text: 'Not in a weekly file yet' };
  if (isFlagged(family, weekId, flagWeeks)) return { kind: 'flagged', text: 'Flagged this week' };
  if (family.weeks.includes(weekId)) return { kind: 'done', text: `Delivery ${family.weeks.indexOf(weekId) + 1}: flag off` };
  return { kind: 'seen', text: `In ${family.weeks.length} weekly ${family.weeks.length === 1 ? 'file' : 'files'}; not this week's` };
}

/** "Welcome packet: Spanish", or a prompt when the file has no language. */
export const packetText = (language) => {
  const lang = String(language || '').trim();
  return lang && lang !== '-' ? `Welcome packet: ${lang}` : 'Welcome packet: language not listed, ask TABLE';
};
