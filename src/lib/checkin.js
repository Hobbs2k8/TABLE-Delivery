// Driver check-in: what goes into a route's check-in QR code, and the
// events a driver's phone sends to TABLE's own Google Sheet.
//
// The route travels in the link's #fragment. Browsers never send the
// fragment to the web host (GitHub Pages), so the stop list only exists on
// the driver's phone and, once they tap "Delivered", in TABLE's Google Sheet.
// No names, phones, notes or diet details go in: only what a driver needs to
// find the door and hand over the right bags (stop number, street, unit,
// building, bags, map point, the coordinator's own hint for that building or
// pin, the household's language, and whether to bring a welcome packet).
//
// Version 2 adds each stop's map point (so the driver app can show it on a map)
// and the building/pin hint. Version 1 links (already printed) still open.
//
// Pure functions, no DOM. Tested in test/checkin.test.js.

import { deflateSync, inflateSync, strToU8, strFromU8 } from 'fflate';

export const PAYLOAD_VERSION = 2;
const READABLE_VERSIONS = [1, 2];

// ---- base64url (no padding) ----
function toB64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(text) {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Monday of the week `date` falls in, as YYYY-MM-DD (local time). Labels this week's deliveries in the Sheet. */
export function weekOf(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Where a stop is on the map, and whether that is an exact pin (a set-up
 * building or a house pin: Maps should go there) or just a nearby point (the
 * file's own coordinates or a lookup the coordinator asked for: show it on
 * the map, but keep sending Maps to the street address).
 * Same order as makeRoutes.pointOf, kept here so the driver page doesn't pull in the route search.
 */
function mapPoint(stop, lookups) {
  const p = stop.place;
  if (p && (p.kind === 'building' || p.kind === 'pin') && Number.isFinite(p.lat) && Number.isFinite(p.lng)) return { lat: p.lat, lng: p.lng, pinned: true };
  if (Number.isFinite(stop.lat) && Number.isFinite(stop.lng)) return { lat: stop.lat, lng: stop.lng, pinned: false };
  const l = lookups?.get?.(stop.key);
  if (l && Number.isFinite(l.lat) && Number.isFinite(l.lng)) return { lat: l.lat, lng: l.lng, pinned: false };
  return null;
}
const round5 = (n) => Math.round(n * 1e5) / 1e5; // about 1 metre
const NOTE_MAX = 120;

/**
 * The compact route object that goes in the QR code.
 * s: [number, street, unit, building, bags, townIndex, lat, lng, pinned (1 or 0), note]
 * Trailing empty values are dropped, so a plain street address stays 6 long.
 * opts.lookups: the coordinator's chosen household lookups (address key -> {lat, lng}).
 */
export function routePayload(route, { url = '', key = '', week, lookups }) {
  const towns = [];
  const townIndex = (t) => {
    const i = towns.indexOf(t || '');
    if (i >= 0) return i;
    towns.push(t || '');
    return towns.length - 1;
  };
  const langs = [];
  const langIndex = (l) => {
    const t = String(l || '').trim();
    if (!t || t === '-') return 0;
    if (!langs.includes(t)) langs.push(t);
    return langs.indexOf(t) + 1; // 0 = not listed
  };
  const stops = route.stops.map((s) => {
    const pt = mapPoint(s, lookups);
    const note = String(s.place?.note || '').trim().slice(0, NOTE_MAX);
    const row = [
      s.number,
      s.street || '',
      s.unit || '',
      s.place?.kind === 'building' ? s.place.label || '' : '',
      s.bags ?? '',
      townIndex(s.city),
      pt ? round5(pt.lat) : null,
      pt ? round5(pt.lng) : null,
      pt?.pinned ? 1 : 0,
      note,
      langIndex(s.language),
      s.newFamily ? 1 : 0, // welcome packet
    ];
    while (row.length > 6 && (row[row.length - 1] === '' || row[row.length - 1] == null || row[row.length - 1] === 0)) row.pop();
    return row;
  });
  const out = { v: PAYLOAD_VERSION, r: route.title, d: route.day || '', w: week, u: url, k: key, t: towns, s: stops };
  if (langs.length) out.l = langs; // older driver pages ignore it
  return out;
}

export function encodePayload(payload) {
  return toB64url(deflateSync(strToU8(JSON.stringify(payload)), { level: 9 }));
}

/** Returns the payload, or null if the text is damaged or from an unknown version. */
export function decodePayload(text) {
  try {
    const p = JSON.parse(strFromU8(inflateSync(fromB64url(String(text).replace(/^#/, '')))));
    if (!p || !READABLE_VERSIONS.includes(p.v) || !Array.isArray(p.s)) return null;
    return p;
  } catch {
    return null;
  }
}

/** Full driver link: the driver page next to the app, with the route in the fragment. */
export function driverLink(appUrl, route, opts) {
  const base = new URL('driver.html', appUrl);
  base.hash = '';
  return `${base.href}#${encodePayload(routePayload(route, opts))}`;
}

const finite = (n) => (n !== null && n !== '' && n !== undefined && Number.isFinite(Number(n)) ? Number(n) : null);

/**
 * Stops as the driver page uses them: { number, street, unit, building, bags, city,
 * lat, lng (or null), pinned, note, language, newFamily, destination }.
 * destination is what Google Maps is sent to: the exact pin when there is one, otherwise the street address.
 */
export function stopsFromPayload(p) {
  return p.s.map((row) => {
    const [number, street, unit = '', building = '', bags = '', town = 0] = row;
    const city = p.t?.[town] || '';
    let lat = null;
    let lng = null;
    let pinned = false;
    let note = '';
    const language = p.l?.[Number(row[10]) - 1] || '';
    const newFamily = Boolean(row[11]);
    if (p.v === 1) {
      // Version 1 stored a pinned stop's "lat,lng" text as the 7th value.
      const m = String(row[6] || '').match(/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);
      if (m) [lat, lng, pinned] = [Number(m[1]), Number(m[2]), true];
    } else {
      lat = finite(row[6]);
      lng = finite(row[7]);
      if (lat === null || lng === null) lat = lng = null;
      pinned = lat !== null && Boolean(row[8]);
      note = String(row[9] || '');
    }
    const address = [street, city, 'NC'].filter(Boolean).join(', ');
    return { number, street, unit, building, bags, city, lat, lng, pinned, note, language, newFamily, destination: pinned ? `${lat.toFixed(5)},${lng.toFixed(5)}` : address };
  });
}

/** Which saved route a link is for. The same route opened again replaces its stops and keeps its progress. */
export const routeKey = (p) => `${p.w || ''}|${p.d || ''}|${p.r || ''}`;

/** Google Maps directions to one stop (no key needed). */
export function navigateUrl(destination) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination).replace(/%20/g, '+')}&travelmode=driving`;
}

export const EVENT_TYPES = ['start', 'delivered', 'problem', 'photo', 'finish'];
export const PROBLEM_REASONS = ["Couldn't find the door", "Couldn't get in (gate or locked building)", 'Wrong address', 'Other'];

/**
 * One thing a driver did, ready to send. Times are recorded on the phone when tapped.
 * A 'delivered' event may carry the delivery photo (base64 JPEG): TABLE's sheet
 * then tells the household, if they asked to be told. A 'photo' event is an extra picture and tells no one.
 */
export function makeEvent(p, type, stop = null, extra = {}) {
  return {
    id: extra.id || (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`),
    type,
    at: extra.at || new Date().toISOString(),
    week: p.w || '',
    day: p.d || '',
    route: p.r || '',
    stop: stop ? stop.number : '',
    street: stop ? stop.street : '',
    unit: stop ? stop.unit : '',
    building: stop ? stop.building : '',
    city: stop ? stop.city || '' : '', // lets TABLE's sheet tell two same-named streets in different towns apart
    bags: stop ? stop.bags : '',
    reason: extra.reason || '',
    note: extra.note || '',
    device: extra.device || '',
    photo: extra.photo || '',
  };
}

/**
 * Latest status per stop number from a list of events (later events win; extra photos don't change status).
 * `photo` is whether the delivery had a photo; `notified` is what TABLE's sheet said about telling the household ('' until it answers).
 */
export function stopStatuses(events) {
  const out = new Map();
  for (const e of [...events].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))) {
    if (e.type === 'delivered' || e.type === 'problem') out.set(e.stop, { status: e.type, reason: e.reason, at: e.at, photo: Boolean(e.photo), notified: e.notified || '' });
  }
  return out;
}
