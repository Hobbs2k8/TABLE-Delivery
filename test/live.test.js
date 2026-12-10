import { describe, it, expect } from 'vitest';
import { cleanTaps, liveProgress, liveWeek, defaultLiveDay, agoText, nextPollMs, markerLabel, doorOf, QUIET_MINUTES } from '../src/lib/live.js';
import { weekOf } from '../src/lib/checkin.js';
import { deliveryDate } from '../src/lib/drivers.js';

const T0 = Date.parse('2026-12-08T15:00:00Z');
const at = (min) => new Date(T0 + min * 60000).toISOString();

const stop = (number, street, over = {}) => ({ id: `s${number}`, number, street, unit: '', city: 'Carrboro', bags: 2, lat: 35.9 + number / 1000, lng: -79.07, place: { kind: 'address', status: 'ok' }, ...over });
const route = (over = {}) => ({
  id: 'Tuesday|01a',
  name: '01a',
  title: 'Route 01a',
  day: 'Tuesday',
  driver: 'Ana Lopez',
  stops: [stop(1, '1 Elm St'), stop(2, '2 Oak Ave', { unit: '4B' }), stop(3, '3 Pine Rd'), stop(4, '4 Ash Ln')],
  ...over,
});
let n = 0;
const tap = (type, s, min, over = {}) => ({
  id: `e${++n}`,
  type,
  at: at(min),
  received: at(min + 1),
  week: '2026-12-07',
  day: 'Tuesday',
  route: 'Route 01a',
  stop: s ? String(s.number) : '',
  street: s ? s.street : '',
  unit: s ? s.unit : '',
  building: '',
  problem: '',
  note: '',
  photo: '',
  notified: '',
  notifiedText: '',
  ...over,
});
const live = (routes, taps, opts = {}) => liveProgress(routes, taps, { now: T0 + 60 * 60000, ...opts });

describe('cleanTaps', () => {
  it('sorts by tap time, not arrival, and drops duplicates', () => {
    const r = route();
    const late = tap('delivered', r.stops[1], 20, { received: at(21) });
    const queued = tap('delivered', r.stops[0], 10, { received: at(40) }); // sent later, from a phone with no signal
    const out = cleanTaps([late, queued, { ...late }]);
    expect(out.map((t) => t.id)).toEqual([queued.id, late.id]);
    expect(out[0].t).toBe(T0 + 10 * 60000);
  });

  it('drops id-less copies of the same tap and unknown kinds', () => {
    const a = { ...tap('delivered', route().stops[0], 1), id: '' };
    expect(cleanTaps([a, { ...a }, { ...a, type: 'hack' }, null, 'x'])).toHaveLength(1);
  });

  it('reads the "What" words when there is no type, and falls back to arrival time', () => {
    const [x] = cleanTaps([{ id: 'w', what: 'Finished route', at: 'not a time', received: at(5) }]);
    expect(x.type).toBe('finish');
    expect(x.at).toBe(at(5));
    expect(cleanTaps([{ id: 'none', type: 'start', at: '', received: '' }])).toEqual([]);
  });

  it('takes the problem column as the reason', () => {
    expect(cleanTaps([tap('problem', route().stops[0], 1, { problem: 'Wrong address' })])[0].reason).toBe('Wrong address');
  });
});

describe('liveProgress', () => {
  it('a route with no taps has not started', () => {
    const [p] = live([route()], []).routes;
    expect(p).toMatchObject({ status: 'not-started', statusText: 'Not started', done: 0, total: 4, delivered: 0, problems: 0, lastStop: null, startedAt: '', finishedAt: '', lastActivity: '', quiet: false });
    expect(p.nextStop.number).toBe(1);
    expect(p.stops.every((s) => s.status === 'pending')).toBe(true);
  });

  it('counts delivered and problem stops, and knows the last and next stop', () => {
    const r = route();
    const res = live([r], [
      tap('start', null, 0),
      tap('delivered', r.stops[0], 5, { photo: 'PHOTO1abcdef', hasPhoto: true, notified: 'email', notifiedText: 'Email sent' }),
      tap('problem', r.stops[1], 12, { problem: "Couldn't get in (gate or locked building)", note: 'Gate code wrong' }),
    ]);
    const p = res.routes[0];
    expect(p).toMatchObject({ status: 'on-road', delivered: 1, problems: 1, done: 2, total: 4, startedAt: at(0), finishedAt: '', lastActivity: at(12) });
    expect(p.lastStop.number).toBe(2);
    expect(p.nextStop.number).toBe(3);
    expect(p.stops[0]).toMatchObject({ status: 'delivered', at: at(5), photos: ['PHOTO1abcdef'], hasPhoto: true, notified: 'email', notifiedText: 'Email sent' });
    expect(p.stops[1]).toMatchObject({ status: 'problem', reason: "Couldn't get in (gate or locked building)", note: 'Gate code wrong', notified: '' });
    expect(res.totals).toMatchObject({ routes: 1, started: 1, onRoad: 1, finished: 0, done: 2, stops: 4, delivered: 1, problems: 1 });
  });

  it('the last stop reached is the latest by tap time, even if it arrived first', () => {
    const r = route();
    const p = live([r], [tap('delivered', r.stops[2], 30, { received: at(31) }), tap('delivered', r.stops[0], 10, { received: at(50) })]).routes[0];
    expect(p.lastStop.number).toBe(3);
    expect(p.nextStop.number).toBe(2); // stop 2 was skipped: it is next in route order
  });

  it('a later tap on the same stop wins', () => {
    const r = route();
    const p = live([r], [tap('problem', r.stops[0], 5, { problem: 'Wrong address' }), tap('delivered', r.stops[0], 9)]).routes[0];
    expect(p.stops[0]).toMatchObject({ status: 'delivered', reason: '', at: at(9) });
    expect(p.problems).toBe(0);
  });

  it('a tap only counts when the stop number and the street and unit match', () => {
    const r = route();
    const reprinted = tap('delivered', { number: 2, street: '99 Other St', unit: '' }, 5); // stop 2 used to be another household
    const wrongUnit = tap('delivered', { number: 2, street: '2 Oak Ave', unit: '5C' }, 6);
    const noSuchStop = tap('delivered', { number: 9, street: '2 Oak Ave', unit: '4B' }, 7);
    const p = live([r], [reprinted, wrongUnit, noSuchStop]).routes[0];
    expect(p.done).toBe(0);
    expect(p.unmatched.map((t) => t.id)).toEqual([reprinted.id, wrongUnit.id, noSuchStop.id]);
    expect(p.status).toBe('on-road'); // the driver is out, even if no tap matched
  });

  it('matches street and unit the way the app spells them (Sheets may turn units into numbers)', () => {
    const r = route({ stops: [stop(1, '400 Sycamore Lane', { unit: '0101' }), stop(2, '500. South St'), stop(3, '500 South St')] });
    const p = live([r], [
      tap('delivered', { number: 1, street: '400 SYCAMORE LN', unit: 101 }, 1),
      tap('delivered', { number: 2, street: '500 South St', unit: '' }, 2), // the second-family mark is missing: a different household
      tap('delivered', { number: 3, street: '500 South Street', unit: '' }, 3),
    ]).routes[0];
    expect(p.stops.map((s) => s.status)).toEqual(['delivered', 'pending', 'delivered']);
    expect(doorOf('500. South St', '')).not.toBe(doorOf('500 South St', ''));
  });

  it('finishes when every stop is handled, or when the driver taps Finish', () => {
    const r = route();
    const all = live([r], r.stops.map((s, i) => tap('delivered', s, i * 5))).routes[0];
    expect(all).toMatchObject({ status: 'finished', finishedAt: at(15), nextStop: null, done: 4 });

    const early = live([r], [tap('delivered', r.stops[0], 1), tap('finish', null, 50)]).routes[0];
    expect(early).toMatchObject({ status: 'finished', statusText: 'Finished', finishedAt: at(50), done: 1 });

    // Finish tapped by mistake, then the driver carried on.
    const carriedOn = live([r], [tap('delivered', r.stops[0], 1), tap('finish', null, 2), tap('delivered', r.stops[1], 3)]).routes[0];
    expect(carriedOn.status).toBe('on-road');
  });

  it('extra photos are listed with the stop but do not change its status', () => {
    const r = route();
    const p = live([r], [tap('delivered', r.stops[0], 1, { photo: 'AAAAAAAAAAAA' }), tap('photo', r.stops[0], 2, { photo: 'BBBBBBBBBBBB' }), tap('photo', r.stops[1], 3, { photo: 'CCCCCCCCCCCC' })]).routes[0];
    expect(p.stops[0].photos).toEqual(['AAAAAAAAAAAA', 'BBBBBBBBBBBB']);
    expect(p.stops[1]).toMatchObject({ status: 'pending', photos: ['CCCCCCCCCCCC'] });
    expect(p.lastStop.number).toBe(1);
  });

  it('a photo the sheet saved without a readable id still counts as a photo', () => {
    const r = route();
    expect(live([r], [tap('delivered', r.stops[0], 1, { hasPhoto: true })]).routes[0].stops[0]).toMatchObject({ hasPhoto: true, photos: [] });
  });

  it('flags a route on the road with no tap for over 30 minutes (or the number given)', () => {
    const r = route();
    const taps = [tap('delivered', r.stops[0], 0)];
    expect(QUIET_MINUTES).toBe(30);
    expect(live([r], taps, { now: T0 + 25 * 60000 }).routes[0]).toMatchObject({ quiet: false, quietFor: 25 });
    expect(live([r], taps, { now: T0 + 31 * 60000 }).routes[0]).toMatchObject({ quiet: true, quietFor: 31 });
    expect(live([r], taps, { now: T0 + 31 * 60000, quietMinutes: 45 }).routes[0].quiet).toBe(false);
    expect(live([r], r.stops.map((s) => tap('delivered', s, 0)), { now: T0 + 300 * 60000 }).routes[0].quiet).toBe(false); // finished is never quiet
    expect(live([r], [], { now: T0 + 300 * 60000 }).routes[0].quiet).toBe(false);
  });

  it('places the driver at the last marked stop that has a map point', () => {
    const r = route({ stops: [stop(1, '1 Elm St'), stop(2, '2 Oak Ave', { lat: undefined, lng: undefined })] });
    const p = live([r], [tap('delivered', r.stops[0], 1), tap('delivered', r.stops[1], 2)]).routes[0];
    expect(p.lastStop.number).toBe(2);
    expect(p.lastStopOnMap.number).toBe(1);
    expect(p.noPoint).toBe(1);
    expect(p.stops[1].point).toBeNull();
  });

  it('uses building and pin points first, then the coordinator’s lookups', () => {
    const r = route({
      stops: [
        stop(1, '1 Elm St', { place: { kind: 'building', label: 'C', lat: 1, lng: 2, status: 'ok' } }),
        stop(2, '2 Oak Ave', { lat: undefined, lng: undefined, key: 'K2' }),
      ],
    });
    const p = live([r], [], { lookups: new Map([['K2', { lat: 5, lng: 6 }]]) }).routes[0];
    expect(p.stops[0]).toMatchObject({ point: { lat: 1, lng: 2 }, building: 'C' });
    expect(p.stops[1].point).toEqual({ lat: 5, lng: 6 });
  });

  it('keeps routes apart by day, and lists taps for routes not in the file', () => {
    const tue = route();
    const wed = route({ id: 'Wednesday|01a', day: 'Wednesday', driver: 'Bo' });
    const res = live([tue, wed], [
      tap('delivered', tue.stops[0], 1),
      tap('delivered', wed.stops[0], 2, { day: 'Wednesday' }),
      tap('delivered', wed.stops[1], 3, { day: 'Wednesday' }),
      tap('delivered', tue.stops[0], 4, { route: 'Route 77' }),
      tap('problem', tue.stops[0], 6, { route: 'Route 77' }),
      tap('start', null, 5, { day: 'Thursday' }),
    ]);
    expect(res.routes.map((r) => r.done)).toEqual([1, 2]);
    expect(res.others).toEqual([
      { route: 'Route 77', day: 'Tuesday', taps: 2, delivered: 1, problems: 1, lastAt: at(6) },
      { route: 'Route 01a', day: 'Thursday', taps: 1, delivered: 0, problems: 0, lastAt: at(5) },
    ]);
  });

  it('matches route names and days without caring about case or spacing, and accepts the short name', () => {
    const r = route();
    const p = live([r], [tap('delivered', r.stops[0], 1, { route: 'route  01A', day: 'tuesday' }), tap('delivered', r.stops[1], 2, { route: '01a' })]).routes[0];
    expect(p.done).toBe(2);
  });

  it('routes with no day match taps with no day', () => {
    const r = route({ id: '1', name: '1', title: 'Route 1', day: '' });
    const res = live([r], [tap('delivered', r.stops[0], 1, { route: 'Route 1', day: '' })]);
    expect(res.routes[0].done).toBe(1);
    expect(res.others).toEqual([]);
  });

  it('drops taps labelled with another week when a week is given', () => {
    const r = route();
    expect(live([r], [tap('delivered', r.stops[0], 1, { week: '2026-11-30' })], { week: '2026-12-07' }).routes[0].done).toBe(0);
    expect(live([r], [tap('delivered', r.stops[0], 1, { week: '' })], { week: '2026-12-07' }).routes[0].done).toBe(1);
  });

  it('shows the assigned driver, with the file’s driver only as a hint', () => {
    // Same driver as This week shows: the file's driver column is only a hint, never the assigned driver.
    expect(live([route({ driver: '', fileDriver: 'Driver Ana' })], []).routes[0]).toMatchObject({ driver: '', fileDriver: 'Driver Ana' });
    expect(live([route({ driver: 'Ana Lopez', fileDriver: 'Driver Ana' })], []).routes[0]).toMatchObject({ driver: 'Ana Lopez', fileDriver: '', label: 'AL' });
  });
});

describe('helpers', () => {
  it('markerLabel: initials, else the route code', () => {
    expect(markerLabel({ driver: 'Ana Lopez' })).toBe('AL');
    expect(markerLabel({ driver: 'Ana Maria de la Cruz' })).toBe('AC');
    expect(markerLabel({ driver: 'cher' })).toBe('CH');
    expect(markerLabel({ driver: '', name: '01a-S.Greensboro' })).toBe('01a');
    expect(markerLabel({ driver: '', name: '7' })).toBe('7');
  });

  it('liveWeek matches the week the printed driver link uses', () => {
    const uploadedAt = '2026-12-05T18:00:00'; // a Saturday: the routes are for next week
    const routes = [{ day: '' }, { day: 'Wednesday' }];
    expect(liveWeek(routes, uploadedAt)).toBe(weekOf(deliveryDate('Wednesday', uploadedAt)));
    expect(liveWeek(routes, uploadedAt)).toBe('2026-12-07');
    expect(liveWeek([{ day: '' }], uploadedAt, new Date('2026-12-10T12:00:00'))).toBe('2026-12-07'); // no days: this week
  });

  it('defaultLiveDay: today if it has routes, else the chosen day', () => {
    const thu = new Date('2026-12-10T12:00:00'); // a Thursday
    expect(defaultLiveDay(['Tuesday', 'Thursday'], 'Tuesday', thu)).toBe('Thursday');
    expect(defaultLiveDay(['Tuesday', 'Wednesday'], 'Wednesday', thu)).toBe('Wednesday');
    expect(defaultLiveDay(['Tuesday', 'Wednesday'], 'all', thu)).toBe('all');
    expect(defaultLiveDay(['Tuesday'], 'all', thu)).toBe('Tuesday');
    expect(defaultLiveDay([], 'all', thu)).toBe('');
  });

  it('agoText', () => {
    const now = T0;
    expect(agoText(now - 2000, now)).toBe('just now');
    expect(agoText(now - 10000, now)).toBe('10 s ago');
    expect(agoText(new Date(now - 12 * 60000).toISOString(), now)).toBe('12 min ago');
    expect(agoText(now - 125 * 60000, now)).toBe('2 h 5 min ago');
    expect(agoText(now - 120 * 60000, now)).toBe('2 h ago');
    expect(agoText(now - 30 * 3600000, now)).toBe('1 day ago');
    expect(agoText(now + 5000, now)).toBe('just now'); // a phone clock a little ahead
    expect(agoText('', now)).toBe('');
  });

  it('nextPollMs backs off while the sheet keeps failing', () => {
    expect(nextPollMs(0)).toBe(30000);
    expect(nextPollMs(1)).toBe(60000);
    expect(nextPollMs(2)).toBe(120000);
    expect(nextPollMs(5)).toBe(300000);
    expect(nextPollMs(50)).toBe(300000);
  });
});
