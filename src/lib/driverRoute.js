// What the driver app works out from a downloaded route and the taps so far:
// each stop's status, the next stop, progress, and the "places" on the map
// (several apartments in one building are one place with several stops).
// Pure functions, no DOM. Tested in test/driverRoute.test.js.

import { stopStatuses } from './checkin.js';
import { distanceMeters } from './geo.js';

export const hasPoint = (s) => s.lat !== null && s.lat !== undefined && s.lng !== null && s.lng !== undefined;
const byUnit = (a, b) => String(a.unit ?? '').localeCompare(String(b.unit ?? ''), undefined, { numeric: true, sensitivity: 'base' });

/**
 * Status of every stop from the taps recorded for this route.
 * A tap only counts for a stop when its street and unit still match, so if the
 * coordinator reprints a changed route, old taps can't mark a different household as done.
 * Returns Map(stop number -> { status: 'delivered' | 'problem', reason, at, photo, notified }).
 */
export function statusByStop(stops, events) {
  const byNumber = new Map(stops.map((s) => [String(s.number), s]));
  const matching = events.filter((e) => {
    const s = byNumber.get(String(e.stop));
    return s && (e.street || '') === (s.street || '') && (e.unit || '') === (s.unit || '');
  });
  const out = stopStatuses(matching);
  // stopStatuses keys by the event's own stop value; make the keys the stops' numbers.
  return new Map([...out].map(([k, v]) => [byNumber.get(String(k)).number, v]));
}

/** The first stop with no tap yet, in route order. Stops marked "problem" are not next: they are listed to come back to. */
export const nextStop = (stops, statuses) => stops.find((s) => !statuses.has(s.number)) || null;

export function progress(stops, statuses) {
  let delivered = 0;
  let problems = 0;
  let bagsLeft = 0;
  for (const s of stops) {
    const st = statuses.get(s.number);
    if (st?.status === 'delivered') delivered++;
    else if (st?.status === 'problem') problems++;
    if (!st) bagsLeft += Number(s.bags) || 0;
  }
  return { total: stops.length, delivered, problems, left: stops.length - delivered - problems, bagsLeft };
}

/**
 * Stops that share an exact map point become one place: "Building C, 4 stops".
 * Stops with no map point are not places (they can't be drawn); see noPoint().
 * Returns places in route order: { key, lat, lng, pinned, label, stops (by unit) , first }.
 */
export function placesOf(stops) {
  const byKey = new Map();
  for (const s of stops) {
    if (!hasPoint(s)) continue;
    const key = `${s.lat},${s.lng}`;
    if (!byKey.has(key)) byKey.set(key, { key, lat: s.lat, lng: s.lng, pinned: false, label: '', stops: [], first: s.number });
    const p = byKey.get(key);
    p.stops.push(s);
    p.pinned ||= s.pinned;
    if (!p.label && s.building) p.label = s.building;
  }
  return [...byKey.values()].map((p) => ({ ...p, stops: [...p.stops].sort(byUnit) })).sort((a, b) => a.first - b.first);
}

export const noPoint = (stops) => stops.filter((s) => !hasPoint(s));

/** 'done' (all delivered), 'problem' (all handled, some problems), 'partial', or 'todo'. */
export function placeStatus(place, statuses) {
  const sts = place.stops.map((s) => statuses.get(s.number)?.status);
  const handled = sts.filter(Boolean).length;
  if (handled === 0) return 'todo';
  if (handled < sts.length) return 'partial';
  return sts.includes('problem') ? 'problem' : 'done';
}

/** The closest place to where the driver is, if within `withinMeters`. */
export function nearestPlace(position, places, withinMeters = 120) {
  if (!position) return null;
  let best = null;
  for (const p of places) {
    const d = distanceMeters(position, p);
    if (d <= withinMeters && (!best || d < best.distance)) best = { place: p, distance: d };
  }
  return best;
}

/** "Bldg C" for a one-to-four character label, otherwise the label as typed. */
export const buildingText = (label) => (/^[A-Z0-9-]{1,4}$/i.test(String(label).trim()) ? `Bldg ${String(label).trim()}` : String(label));
