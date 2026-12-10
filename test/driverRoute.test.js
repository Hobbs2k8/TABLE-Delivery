import { describe, it, expect } from 'vitest';
import { routePayload, encodePayload, decodePayload, stopsFromPayload, makeEvent } from '../src/lib/checkin.js';
import { statusByStop, nextStop, progress, placesOf, noPoint, placeStatus, nearestPlace, buildingText } from '../src/lib/driverRoute.js';

// A route shaped like a real one: a house, three apartments in Building C, one in Building D, a house with no map point.
const pinned = (label, lat, lng, extra = {}) => ({ kind: 'building', status: 'ok', label, lat, lng, ...extra });
const raw = [
  { number: 1, street: '12 Oak St', unit: '', city: 'Carrboro', bags: 3, place: { kind: 'pin', status: 'ok', lat: 35.9201, lng: -79.0701 } },
  { number: 2, street: '400 Sycamore Ridge Ln', unit: '204', city: 'Chapel Hill', bags: 2, place: pinned('C', 35.9301, -79.0601) },
  { number: 3, street: '400 Sycamore Ridge Ln', unit: '101', city: 'Chapel Hill', bags: 1, place: pinned('C', 35.9301, -79.0601) },
  { number: 4, street: '400 Sycamore Ridge Ln', unit: '1010', city: 'Chapel Hill', bags: 4, place: pinned('C', 35.9301, -79.0601) },
  { number: 5, street: '400 Sycamore Ridge Ln', unit: '305', city: 'Chapel Hill', bags: 2, place: pinned('D', 35.9311, -79.0611) },
  { number: 6, street: '9 Elm St', unit: '', city: 'Carrboro', bags: 2, place: { kind: 'address', status: 'ok' } },
];
const route = { title: 'Route 01a', day: 'Tuesday', stops: raw };
const opts = { url: 'https://script.google.com/macros/s/abc/exec', key: 'k', week: '2026-10-26' };
const p = decodePayload(encodePayload(routePayload(route, opts)));
const stops = stopsFromPayload(p);
const tap = (type, n, at, extra = {}) => ({ ...makeEvent(p, type, stops.find((s) => s.number === n), { at, ...extra }) });

describe('stop status', () => {
  it('uses the latest tap per stop, and ignores start/finish and extra photos', () => {
    const st = statusByStop(stops, [
      tap('start', undefined, '2026-10-27T14:00:00Z'),
      tap('problem', 1, '2026-10-27T14:05:00Z', { reason: "Couldn't find the door" }),
      tap('delivered', 1, '2026-10-27T14:09:00Z', { photo: 'x' }),
      tap('photo', 1, '2026-10-27T14:10:00Z'),
      tap('delivered', 2, '2026-10-27T14:20:00Z'),
    ]);
    expect(st.get(1)).toMatchObject({ status: 'delivered', photo: true });
    expect(st.get(2).status).toBe('delivered');
    expect(st.has(3)).toBe(false);
    expect(st.size).toBe(2);
  });

  it('carries what TABLE answered about telling the household', () => {
    const e = { ...tap('delivered', 1, '2026-10-27T14:09:00Z', { photo: 'x' }), notified: 'email' };
    expect(statusByStop(stops, [e]).get(1).notified).toBe('email');
  });

  it('does not let an old tap mark a different household done after the route changed', () => {
    const old = tap('delivered', 3, '2026-10-27T14:00:00Z');
    const reprinted = stops.map((s) => (s.number === 3 ? { ...s, unit: '999' } : s));
    expect(statusByStop(stops, [old]).has(3)).toBe(true);
    expect(statusByStop(reprinted, [old]).has(3)).toBe(false);
  });
});

describe('next stop and progress', () => {
  it('goes in route order and skips stops already handled, including problems', () => {
    const st = statusByStop(stops, [tap('delivered', 1, '2026-10-27T14:00:00Z'), tap('problem', 2, '2026-10-27T14:05:00Z', { reason: 'Other' })]);
    expect(nextStop(stops, st).number).toBe(3);
  });

  it('is null when every stop has been handled', () => {
    const st = statusByStop(stops, stops.map((s, i) => tap('delivered', s.number, `2026-10-27T14:0${i}:00Z`)));
    expect(nextStop(stops, st)).toBeNull();
    expect(progress(stops, st)).toEqual({ total: 6, delivered: 6, problems: 0, left: 0, bagsLeft: 0 });
  });

  it('counts delivered, problems, stops left and bags left', () => {
    const st = statusByStop(stops, [tap('delivered', 1, '2026-10-27T14:00:00Z'), tap('problem', 2, '2026-10-27T14:05:00Z', { reason: 'Other' })]);
    // left: stops 3,4,5,6 = 1+4+2+2 bags
    expect(progress(stops, st)).toEqual({ total: 6, delivered: 1, problems: 1, left: 4, bagsLeft: 9 });
  });
});

describe('places on the map', () => {
  it('puts apartments in one building into one place, sorted by unit, in route order', () => {
    const places = placesOf(stops);
    expect(places.map((x) => [x.label, x.stops.map((s) => s.unit)])).toEqual([
      ['', ['']],
      ['C', ['101', '204', '1010']], // natural sort: 101, 204, 1010
      ['D', ['305']],
    ]);
    expect(places.map((x) => x.first)).toEqual([1, 2, 5]);
  });

  it('leaves stops with no map point out of the places and lists them separately', () => {
    expect(placesOf(stops).flatMap((x) => x.stops).map((s) => s.number)).not.toContain(6);
    expect(noPoint(stops).map((s) => s.number)).toEqual([6]);
  });

  it('knows when a building is todo, partial, done or has a problem', () => {
    const c = placesOf(stops)[1];
    const status = (events) => placeStatus(c, statusByStop(stops, events));
    expect(status([])).toBe('todo');
    expect(status([tap('delivered', 2, '2026-10-27T14:00:00Z')])).toBe('partial');
    const all = [2, 3, 4].map((n, i) => tap('delivered', n, `2026-10-27T14:0${i}:00Z`));
    expect(status(all)).toBe('done');
    expect(status([...all.slice(0, 2), tap('problem', 4, '2026-10-27T14:09:00Z', { reason: 'Other' })])).toBe('problem');
  });

  it('finds the building the driver is standing at, but not one far away', () => {
    const places = placesOf(stops);
    const nearC = { lat: 35.93015, lng: -79.06005 }; // about 7 m from Building C
    expect(nearestPlace(nearC, places).place.label).toBe('C');
    expect(nearestPlace({ lat: 35.94, lng: -79.05 }, places)).toBeNull();
    expect(nearestPlace(null, places)).toBeNull();
    // between C and D (about 135 m apart), the closer one wins
    expect(nearestPlace({ lat: 35.9309, lng: -79.0609 }, places, 200).place.label).toBe('D');
  });

  it('writes short building labels as "Bldg C" and long ones as typed', () => {
    expect(buildingText('C')).toBe('Bldg C');
    expect(buildingText('12')).toBe('Bldg 12');
    expect(buildingText('Clubhouse')).toBe('Clubhouse');
  });
});
