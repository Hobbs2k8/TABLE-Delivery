import { describe, it, expect } from 'vitest';
import QRCode from 'qrcode';
import { routePayload, encodePayload, decodePayload, driverLink, stopsFromPayload, routeKey, weekOf, makeEvent, stopStatuses, navigateUrl } from '../src/lib/checkin.js';

const stop = (n, over = {}) => ({ id: `s${n}`, number: n, street: `${100 + n} Main St`, unit: '', city: 'Carrboro', bags: 2, name: 'Secret Family', phone: '919-555-0100', notes: 'gate 1234', place: { kind: 'address', status: 'ok' }, ...over });
const route = {
  title: 'Route 01a',
  day: 'Tuesday',
  stops: [
    stop(1),
    stop(2, { unit: '4B', city: 'Chapel Hill', place: { kind: 'building', status: 'ok', label: 'C', lat: 35.91234567, lng: -79.0612345 } }),
    stop(3, { bags: '' }),
  ],
};
const opts = { url: 'https://script.google.com/macros/s/abc/exec', key: 'k123', week: '2026-10-26' };

describe('check-in link', () => {
  it('round-trips the route through the link', () => {
    const p = decodePayload(encodePayload(routePayload(route, opts)));
    expect(p).toMatchObject({ v: 2, r: 'Route 01a', d: 'Tuesday', w: '2026-10-26', u: opts.url, k: 'k123' });
    const stops = stopsFromPayload(p);
    expect(stops.map((s) => s.number)).toEqual([1, 2, 3]);
    expect(stops[0]).toMatchObject({ street: '101 Main St', city: 'Carrboro', bags: 2, destination: '101 Main St, Carrboro, NC' });
    expect(stops[1]).toMatchObject({ unit: '4B', building: 'C', city: 'Chapel Hill', lat: 35.91235, lng: -79.06123, pinned: true, destination: '35.91235,-79.06123' });
    expect(stops[2].bags).toBe('');
  });

  it('leaves out names, phones and notes', () => {
    const link = driverLink('https://example.org/app/', route, opts);
    const text = JSON.stringify(decodePayload(link.split('#')[1]));
    expect(text).not.toMatch(/Secret|555|gate/);
  });

  it('puts the route after # so the web host never sees it', () => {
    const link = driverLink('https://example.org/app/index.html?x=1#old', route, opts);
    expect(link.startsWith('https://example.org/app/driver.html#')).toBe(true);
  });

  it('a 17-stop route still fits a QR code', () => {
    const big = { ...route, stops: Array.from({ length: 17 }, (_, i) => stop(i + 1, { unit: `${i}A` })) };
    const link = driverLink('https://hobbs2k8.github.io/TABLE-Delivery/', big, { ...opts, url: `https://script.google.com/macros/s/${'x'.repeat(72)}/exec`, key: 'k'.repeat(24) });
    expect(QRCode.create(link, { errorCorrectionLevel: 'L' }).version).toBeLessThanOrEqual(20);
  });

  it('keeps a plain street address short and without a map point', () => {
    const p = routePayload(route, opts);
    expect(p.s[0]).toEqual([1, '101 Main St', '', '', 2, 0]);
    const [plain] = stopsFromPayload(p);
    expect(plain).toMatchObject({ lat: null, lng: null, pinned: false, note: '', destination: '101 Main St, Carrboro, NC' });
  });

  it('shows file coordinates and lookups on the map but keeps Maps on the street address', () => {
    const r = { ...route, stops: [stop(1, { lat: 35.9, lng: -79.05 }), stop(2, { key: 'K2' }), stop(3)] };
    const lookups = new Map([['K2', { lat: 35.95, lng: -79.1 }]]);
    const [a, b, c] = stopsFromPayload(decodePayload(encodePayload(routePayload(r, { ...opts, lookups }))));
    expect(a).toMatchObject({ lat: 35.9, lng: -79.05, pinned: false, destination: '101 Main St, Carrboro, NC' });
    expect(b).toMatchObject({ lat: 35.95, lng: -79.1, pinned: false });
    expect(c.lat).toBeNull();
  });

  it('carries the pin or building hint but never the household delivery notes', () => {
    const r = { ...route, stops: [stop(1, { notes: 'gate 1234', place: { kind: 'pin', status: 'ok', lat: 35.9, lng: -79.05, note: 'Long gravel drive, blue mailbox' } })] };
    const [s] = stopsFromPayload(decodePayload(encodePayload(routePayload(r, opts))));
    expect(s.note).toBe('Long gravel drive, blue mailbox');
    expect(JSON.stringify(routePayload(r, opts))).not.toMatch(/gate|1234/);
    const long = { ...r, stops: [stop(1, { place: { kind: 'pin', status: 'ok', lat: 35.9, lng: -79.05, note: 'x'.repeat(500) } })] };
    expect(stopsFromPayload(routePayload(long, opts))[0].note).toHaveLength(120);
  });

  it('works with no TABLE sheet set up (the map and list need no backend)', () => {
    const p = decodePayload(encodePayload(routePayload(route, { week: '2026-10-26' })));
    expect(p).toMatchObject({ u: '', k: '' });
    expect(stopsFromPayload(p)).toHaveLength(3);
  });

  it('still opens version 1 links from sheets that were already printed', () => {
    const v1 = { v: 1, r: 'Route 02', d: 'Wednesday', w: '2026-10-19', u: opts.url, k: 'k1', t: ['Carrboro'], s: [[1, '5 Oak St', '', '', 2, 0], [2, '9 Elm St', '3A', 'B', 4, 0, '35.912346,-79.061234']] };
    const p = decodePayload(encodePayload(v1));
    const [a, b] = stopsFromPayload(p);
    expect(a).toMatchObject({ lat: null, pinned: false, destination: '5 Oak St, Carrboro, NC' });
    expect(b).toMatchObject({ unit: '3A', building: 'B', lat: 35.912346, lng: -79.061234, pinned: true, destination: '35.91235,-79.06123' });
  });

  it('names a saved route by week, day and route', () => {
    expect(routeKey({ w: '2026-10-26', d: 'Tuesday', r: 'Route 01a' })).toBe('2026-10-26|Tuesday|Route 01a');
  });

  it('refuses a link from a version it does not know', () => {
    const future = encodePayload({ v: 99, s: [] });
    expect(decodePayload(future)).toBeNull();
  });

  it('a 17-stop route with map points still fits a printable QR code', () => {
    // Worst case measured with random points: version 20 (17 stops, apartments) to 22 (25 stops). Real routes
    // repeat building points, which compress, so this uses a few shared building points plus scattered house pins.
    const buildings = [0, 1, 2, 3].map((b) => ({ label: 'ABCD'[b], lat: 35.91 + b * 0.0031, lng: -79.06 - b * 0.0027 }));
    const stops = Array.from({ length: 17 }, (_, i) => {
      const b = buildings[i % 4];
      return i < 11
        ? stop(i + 1, { unit: `${i}0${i % 7}`, place: { kind: 'building', status: 'ok', label: b.label, lat: b.lat, lng: b.lng } })
        : stop(i + 1, { place: { kind: 'pin', status: 'ok', lat: 35.9 + Math.abs(Math.sin(i)) * 0.1, lng: -79.1 + Math.abs(Math.cos(i)) * 0.1 } });
    });
    const link = driverLink('https://hobbs2k8.github.io/TABLE-Delivery/', { ...route, stops }, { ...opts, url: `https://script.google.com/macros/s/${'x'.repeat(72)}/exec`, key: 'k'.repeat(24) });
    expect(QRCode.create(link, { errorCorrectionLevel: 'L' }).version).toBeLessThanOrEqual(20);
  });

  it('damaged links decode to null instead of crashing', () => {
    expect(decodePayload('not-a-route')).toBeNull();
    expect(decodePayload('')).toBeNull();
  });
});

describe('check-in events', () => {
  const p = routePayload(route, opts);
  it('weekOf gives the Monday', () => {
    expect(weekOf(new Date(2026, 9, 28))).toBe('2026-10-26'); // Wednesday
    expect(weekOf(new Date(2026, 9, 26))).toBe('2026-10-26'); // Monday
    expect(weekOf(new Date(2026, 10, 1))).toBe('2026-10-26'); // Sunday
  });
  it('events carry the route and stop, not names', () => {
    const e = makeEvent(p, 'delivered', stopsFromPayload(p)[1], { device: 'd1' });
    expect(e).toMatchObject({ type: 'delivered', week: '2026-10-26', day: 'Tuesday', route: 'Route 01a', stop: 2, unit: '4B', building: 'C', city: 'Chapel Hill', device: 'd1' });
    expect(e.id).toBeTruthy();
  });
  it('the latest tap wins; photos do not change status', () => {
    const s = stopsFromPayload(p)[0];
    const st = stopStatuses([
      makeEvent(p, 'problem', s, { at: '2026-10-27T10:00:00Z', reason: 'Other' }),
      makeEvent(p, 'delivered', s, { at: '2026-10-27T10:05:00Z' }),
      makeEvent(p, 'photo', s, { at: '2026-10-27T10:06:00Z' }),
    ]);
    expect(st.get(1).status).toBe('delivered');
  });
  it('directions link', () => {
    expect(navigateUrl('101 Main St, Carrboro, NC')).toBe('https://www.google.com/maps/dir/?api=1&destination=101+Main+St%2C+Carrboro%2C+NC&travelmode=driving');
  });
});
