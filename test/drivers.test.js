import { describe, it, expect, beforeEach } from 'vitest';
import { prefill, swap, promote, isUsual, doubleBooked, routeStatus, parseRouteCodes, driverMessage, deliveryDate, usualDriverOf, likeness, bestLikeness, MATCH_SHARE } from '../src/lib/drivers.js';
import * as local from '../src/store/local.js';

const route = (name, day, extra = {}) => ({ id: `${day}|${name}`, name, day, title: name, households: 3, bags: 7, hasBags: true, links: [{ label: 'All stops: stops 1–3', url: 'https://maps/x' }], problems: 0, ...extra });
const drv = (id, name, usualRoutes = [], usualDays = []) => ({ id, name, phone: '', notes: '', usualRoutes, usualDays });

const r01a = route('01a-Sample', 'Tuesday');
const r03b = route('03b-Other', 'Tuesday');
const r13b = route('13b-Glen', 'Wednesday');
const pat = drv('p', 'Pat Jones', ['01a'], ['Tuesday']);
const sam = drv('s', 'Sam Lee', ['13b']);

describe('preferences', () => {
  it('route codes match however they are typed', () => {
    expect(isUsual(drv('x', 'X', ['1a']), r01a)).toBe(true);
  });
  it('a usual route counts only on a usual day when days are set', () => {
    expect(isUsual(pat, r01a)).toBe(true);
    expect(isUsual(pat, route('01a-Sample', 'Thursday'))).toBe(false);
    expect(isUsual(sam, r13b)).toBe(true); // no days set: any day
    expect(isUsual(null, r13b)).toBe(false);
  });

  it('prefills from usual routes, then from a matching name in the file', () => {
    const named = route('03b-Other', 'Tuesday', { fileDriver: 'sam lee ' });
    expect(prefill([r01a, named, r13b, route('24b-X', 'Thursday')], [pat, sam])).toEqual({
      'Tuesday|01a-Sample': 'p',
      'Tuesday|03b-Other': 's',
      'Wednesday|13b-Glen': 's',
      'Thursday|24b-X': null,
    });
  });

  it('promote adds the route and its day, and takes it off the previous owner', () => {
    const out = promote([pat, sam], 's', r01a);
    expect(out.find((d) => d.id === 's').usualRoutes).toEqual(['13b', '01a']);
    expect(out.find((d) => d.id === 'p').usualRoutes).toEqual([]);
    // Pat has usual days, so promoting a Thursday route adds Thursday
    const thu = promote([pat], 'p', route('17a-T', 'Thursday'))[0];
    expect(thu.usualDays).toEqual(['Tuesday', 'Thursday']);
    expect(usualDriverOf(out, r01a).id).toBe('s');
  });

  it('parses route codes as typed', () => {
    expect(parseRouteCodes('01a, 13B  Route 2;x')).toEqual(['01a', '13b', '02']);
    expect(parseRouteCodes('route 1B')).toEqual(['01b']);
    expect(parseRouteCodes('1b 4')).toEqual(['01b', '04']);
    expect(parseRouteCodes('')).toEqual([]);
  });
});

describe('matching drivers to routes by last week’s stops', () => {
  const doors = (p, n) => Array.from({ length: n }, (_, i) => `${p}${i}#`);
  // This week TABLE renamed everything: no usual code matches.
  const tueA = route('31a-New', 'Tuesday', { doors: doors('A', 10) });
  const tueB = route('32a-New', 'Tuesday', { doors: [...doors('B', 4), ...doors('Z', 6)] });
  const wedC = route('41a-New', 'Wednesday', { doors: doors('C', 8) });
  const ana = drv('a', 'Ana Ruiz', ['01a']);
  const ben = drv('b', 'Ben Ode', ['02a'], ['Tuesday']);
  const cy = drv('c', 'Cy Park', ['05a']);
  const profiles = new Map([
    ['a', { week: '2026-11-30', routes: [{ name: '01a', day: 'Tuesday', doors: [...doors('A', 8), 'X1#', 'X2#'] }] }],
    ['b', { week: '2026-11-30', routes: [{ name: '02a', day: 'Tuesday', doors: doors('B', 10) }] }],
    ['c', { week: '2026-11-23', routes: [{ name: '05a', day: 'Wednesday', doors: doors('C', 8) }] }],
  ]);

  it('likeness counts shared doors on a day the driver drives', () => {
    expect(likeness(tueA, ana, profiles.get('a'))).toEqual({ shared: 8, total: 10, ratio: 0.8, name: '01a', week: '2026-11-30' });
    expect(likeness(wedC, ben, profiles.get('c'))).toBeNull(); // Ben only drives Tuesdays
    expect(likeness(tueA, ana, null)).toBeNull();
    expect(bestLikeness(tueB, [ana, ben, cy], profiles)).toMatchObject({ driver: ben, shared: 4, total: 10 });
  });

  it('fills a route most like a driver’s last one when no usual code matches', () => {
    expect(prefill([tueA, tueB, wedC], [ana, ben, cy], { profiles })).toEqual({
      'Tuesday|31a-New': 'a', // 8 of 10 the same
      'Tuesday|32a-New': null, // Ben shares only 4 of 10: below MATCH_SHARE, left for the picker
      'Wednesday|41a-New': 'c',
    });
    expect(MATCH_SHARE).toBe(0.5);
  });

  it('a usual route code still wins, and a driver with a matching usual route is not moved', () => {
    const r01a = route('01a-Renamed area', 'Tuesday', { doors: doors('Q', 5) });
    const out = prefill([tueA, r01a], [ana, ben], { profiles });
    expect(out).toEqual({ 'Tuesday|31a-New': null, 'Tuesday|01a-Renamed area': 'a' });
  });

  it('never fills a route that already has a driver, or a driver twice the same day', () => {
    const tueA2 = route('33a-New', 'Tuesday', { doors: doors('A', 9) });
    // Ana is the best match for both Tuesday routes: she gets one.
    const both = prefill([tueA, tueA2], [ana], { profiles });
    expect(Object.values(both).filter((d) => d === 'a')).toHaveLength(1);
    // Ana already has a Tuesday route this week (set by hand): no second one.
    const busy = route('34a-Other', 'Tuesday', { doors: ['Q#'] });
    expect(prefill([tueA], [ana], { profiles, allRoutes: [tueA, busy], assigned: { [busy.id]: 'a' } })).toEqual({ 'Tuesday|31a-New': null });
  });

  it('drivers with no usual route are only suggested, not filled (week-only choices don’t carry over)', () => {
    const sub = drv('s', 'Sub Driver');
    const p = new Map([['s', profiles.get('a')]]);
    expect(prefill([tueA], [sub], { profiles: p })).toEqual({ 'Tuesday|31a-New': null });
    expect(bestLikeness(tueA, [sub], p)).toMatchObject({ driver: sub, shared: 8 });
  });

  it('without profiles prefill is exactly as before', () => {
    expect(prefill([tueA, wedC], [ana, cy])).toEqual({ 'Tuesday|31a-New': null, 'Wednesday|41a-New': null });
  });
});

describe('this week', () => {
  it('swaps two routes’ drivers', () => {
    expect(swap({ a: 'p', b: 's', c: null }, 'a', 'b')).toEqual({ a: 's', b: 'p', c: null });
    expect(swap({ a: 'p' }, 'a', 'z')).toEqual({ a: null, z: 'p' });
  });

  it('finds drivers booked twice on the same day (two routes on different days is fine)', () => {
    const byRoute = { [r01a.id]: 'p', [r03b.id]: 'p', [r13b.id]: 'p' };
    expect([...doubleBooked([r01a, r03b, r13b], byRoute)]).toEqual([['p|Tuesday', [r01a.id, r03b.id]]]);
  });

  it('status text', () => {
    expect(routeStatus(r01a, null)).toBe('No driver');
    expect(routeStatus({ ...r01a, problems: 2 }, 'p')).toBe('Needs map check');
    expect(routeStatus(r01a, 'p')).toBe('Ready');
  });

  it('delivery dates come from the week the file was loaded in', () => {
    expect(deliveryDate('Tuesday', '2026-11-09T15:00:00').toDateString()).toBe('Tue Nov 10 2026'); // Monday upload
    expect(deliveryDate('Tuesday', '2026-12-02T15:00:00').toDateString()).toBe('Tue Dec 01 2026'); // Wednesday upload: same week
    expect(deliveryDate('Thursday', '2026-12-02T15:00:00').toDateString()).toBe('Thu Dec 03 2026');
    expect(deliveryDate('Tuesday', '2026-11-14T10:00:00').toDateString()).toBe('Tue Nov 17 2026'); // Saturday upload: next week
    expect(deliveryDate('Tuesday', '2026-11-15T10:00:00').toDateString()).toBe('Tue Nov 17 2026'); // Sunday upload: next week
    expect(deliveryDate('Funday', '2026-11-09')).toBeNull();
  });

  it('driver message', () => {
    expect(driverMessage(r01a, pat, 'Tuesday, Nov 10')).toBe("Hi Pat, here's 01a-Sample for Tuesday, Nov 10: 3 stops, 7 bags.\nMap: https://maps/x");
    expect(driverMessage({ ...r01a, links: [{ label: 'Part 1', url: 'u1' }, { label: 'Part 2', url: 'u2' }] }, null)).toBe("Here's 01a-Sample for Tuesday: 3 stops, 7 bags.\nPart 1: u1\nPart 2: u2");
  });

  it('driver message adds the driver app link when there is one', () => {
    expect(driverMessage(r01a, pat, 'Tuesday, Nov 10', 'https://app/driver.html#abc')).toBe(
      "Hi Pat, here's 01a-Sample for Tuesday, Nov 10: 3 stops, 7 bags.\nMap: https://maps/x\nDriver app (map, next stop, delivery photos): https://app/driver.html#abc",
    );
    expect(driverMessage(r01a, pat, 'Tuesday, Nov 10', '')).not.toMatch(/Driver app/);
  });
});

describe('local storage module', () => {
  beforeEach(() => {
    const data = new Map();
    globalThis.localStorage = {
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: (k) => data.delete(k),
      get length() { return data.size; },
      key: (i) => [...data.keys()][i] ?? null,
      keys: () => [...data.keys()],
    };
  });

  it('round-trips drivers, assignments and the week (Maps survive)', () => {
    let saved = 0;
    local.onSaved(() => saved++);
    expect(local.saveDrivers([pat])).toBe(true);
    expect(local.loadDrivers()).toEqual([pat]);
    local.saveAssignments({ weekId: 'w1', byRoute: { a: 'p' } });
    expect(local.loadAssignments()).toEqual({ weekId: 'w1', byRoute: { a: 'p' } });
    local.saveWeek({ fileName: 'f.xlsx', baseStops: [{ id: 's0' }], assignments: new Map([['s0', { route: '01' }]]) });
    const w = local.loadWeek();
    expect(w.fileName).toBe('f.xlsx');
    expect(w.assignments.get('s0')).toEqual({ route: '01' });
    expect(saved).toBe(3);
  });

  it('damaged or missing values give the fallback', () => {
    localStorage.setItem('table.v1.drivers', '{not json');
    expect(local.loadDrivers()).toEqual([]);
    expect(local.loadWeek()).toBeNull();
    expect(local.loadAssignments()).toEqual({ weekId: '', byRoute: {} });
    expect(local.loadUi()).toEqual({ day: 'all' });
  });

  it('clearAll removes every version of every key and nothing else', () => {
    localStorage.setItem('table.v1.drivers', '{}');
    localStorage.setItem('table.v0.old', '{}');
    localStorage.setItem('other-app', 'keep');
    local.clearAll();
    expect(localStorage.keys()).toEqual(['other-app']);
  });
});
