// Keeping routes the same week to week (lib/stableRoutes.js).
import { describe, it, expect } from 'vitest';
import {
  keepRoutes,
  freshRoutes,
  snapshot,
  remember,
  mergeMemory,
  pickSource,
  driverProfiles,
  rememberedNames,
  deliveryWeek,
  entryKey,
  normalizeMemory,
  highestNumber,
  flagRoutes,
  absorb,
  absorbAssignments,
  householdsOf,
  rebuildAssignments,
  sameRoutes,
} from '../src/lib/stableRoutes.js';
import { DEFAULT_RULES, TABLE_DEPOT } from '../src/lib/makeRoutes.js';
import { bestInsertion, build } from '../src/lib/routing.js';
import { buildRoutes } from '../src/lib/routes.js';
import { doorKey } from '../src/lib/addressBook.js';
import { dayInfo } from '../src/lib/columns.js';

const rules = { ...DEFAULT_RULES };
let n = 0;
/** A household at a street address near TABLE (dLat/dLng in degrees from TABLE). */
function hh(street, dLat, dLng, { day = '', bags = 2, unit = '', point = true } = {}) {
  const i = n++;
  return {
    id: `s${i}`,
    key: `${street.toUpperCase()}|27510`,
    street,
    unit,
    city: 'Carrboro',
    day,
    dayOrder: day ? dayInfo(day).order : 99,
    bags,
    lat: point ? TABLE_DEPOT.lat + dLat : null,
    lng: point ? TABLE_DEPOT.lng + dLng : null,
    fileIndex: i,
    place: null,
  };
}
/** Fresh ids for the same doors, as next week's file would give. */
const nextWeek = (stops) => stops.map((s, i) => ({ ...s, id: `n${i}`, fileIndex: i }));
const apply = (stops, assignments) => stops.map((s) => (assignments.has(s.id) ? { ...s, ...assignments.get(s.id) } : s));
const routeDoors = (stops, assignments, name) =>
  [...assignments].filter(([, a]) => a.route === name).sort((a, b) => a[1].order - b[1].order).map(([id]) => doorKey(stops.find((s) => s.id === id)));

// Two remembered Tuesday routes: one north of TABLE, one south.
const north = [hh('1 North Rd', 0.02, 0), hh('2 North Rd', 0.03, 0.002), hh('3 North Rd', 0.04, 0.004), hh('4 North Rd', 0.05, 0.006)];
const south = [hh('1 South Rd', -0.02, 0), hh('2 South Rd', -0.03, -0.002), hh('3 South Rd', -0.04, -0.004)];
const remembered = {
  key: entryKey('2026-11-30', 'week1.xlsx'),
  week: '2026-11-30',
  file: 'week1.xlsx',
  savedAt: '2026-11-30T15:00:00.000Z',
  routes: [
    { name: 'Tue 01 · North', day: 'Tuesday', dayOrder: 2, doors: north.map(doorKey), driverId: 'd1' },
    { name: 'Tue 02 · South', day: 'Tuesday', dayOrder: 2, doors: south.map(doorKey), driverId: 'd2' },
  ],
};

describe('keeping last week’s routes', () => {
  it('keeps every household on its route, same name, day and order', () => {
    const stops = nextWeek([...south, ...north].reverse());
    const out = keepRoutes({ stops, remembered, rules });
    expect(out.fresh).toBe(false);
    expect(routeDoors(stops, out.assignments, 'Tue 01 · North')).toEqual(north.map(doorKey));
    expect(routeDoors(stops, out.assignments, 'Tue 02 · South')).toEqual(south.map(doorKey));
    expect([...out.assignments.values()].every((a) => a.day === 'Tuesday')).toBe(true);
    expect(out.summary.totals).toMatchObject({ households: 7, kept: 7, added: 0, gone: 0, newRoutes: 0, missing: 0 });
    expect(out.flags).toEqual([]);
  });

  it('drops households no longer in the file and keeps the rest in order', () => {
    const stops = nextWeek([north[0], north[2], north[3], ...south]);
    const out = keepRoutes({ stops, remembered, rules });
    expect(routeDoors(stops, out.assignments, 'Tue 01 · North')).toEqual([north[0], north[2], north[3]].map(doorKey));
    const r = out.summary.routes.find((x) => x.name === 'Tue 01 · North');
    expect(r).toMatchObject({ kept: 3, gone: 1, added: 0 });
    expect(out.summary.totals.gone).toBe(1);
  });

  it('inserts a new household at its cheapest spot on the route where it adds the least driving', () => {
    const newcomer = hh('Between Rd', 0.035, 0.003);
    const stops = nextWeek([...north, ...south, newcomer]);
    const out = keepRoutes({ stops, remembered, rules });
    const doors = routeDoors(stops, out.assignments, 'Tue 01 · North');
    const expected = bestInsertion(north.map((s) => ({ lat: s.lat, lng: s.lng })), newcomer, TABLE_DEPOT, rules.stopMinutes).index;
    expect(doors.indexOf(doorKey(newcomer))).toBe(expected);
    expect(doors.filter((d) => d !== doorKey(newcomer))).toEqual(north.map(doorKey)); // the others keep their order
    expect(out.summary.routes.find((x) => x.name === 'Tue 01 · North')).toMatchObject({ added: 1, kept: 4 });
    expect(out.summary.totals.added).toBe(1);
  });

  it('respects the bag limit: a full route is skipped for the next cheapest one', () => {
    const heavyNorth = north.map((s) => ({ ...s, bags: 7 })); // 28 bags
    const newcomer = hh('Near North Rd', 0.045, 0.005, { bags: 3 });
    const stops = nextWeek([...heavyNorth, ...south, newcomer]);
    const out = keepRoutes({ stops, remembered, rules });
    const placed = out.assignments.get(stops.at(-1).id);
    expect(placed.route).toBe('Tue 02 · South');
    expect(routeDoors(stops, out.assignments, 'Tue 01 · North')).toEqual(north.map(doorKey));
  });

  it('respects most stops per route and the time limit', () => {
    const newcomer = hh('Near North Rd', 0.045, 0.005);
    const stops = nextWeek([...north, ...south, newcomer]);
    const capped = keepRoutes({ stops, remembered, rules: { ...rules, maxStops: 4 } });
    expect(capped.assignments.get(stops.at(-1).id).route).toBe('Tue 02 · South');
    const short = keepRoutes({ stops, remembered, rules: { ...rules, maxMinutes: 30 } });
    // Neither remembered route can take it within 30 minutes, so it gets a new route.
    expect(short.summary.totals.newRoutes).toBe(1);
  });

  it('new households that fit nowhere get new routes with names no earlier week used', () => {
    const far = [hh('1 East Rd', 0, 0.08, { bags: 12 }), hh('2 East Rd', 0.001, 0.081, { bags: 12 })];
    const full = [...north, ...south].map((s) => ({ ...s, bags: 7 }));
    const stops = nextWeek([...full, ...far]);
    const out = keepRoutes({ stops, remembered, rules, avoid: ['Tue 07 · Old', 'Wed 03 · Gone'] });
    const made = out.summary.routes.filter((r) => r.isNew);
    expect(made.length).toBeGreaterThanOrEqual(1);
    // The file has no days, so the new route goes to the day with the fewest bags.
    expect(made[0].name).toBe('Wed 08 · Carrboro');
    expect(made[0].day).toBe('Wednesday');
    expect(out.summary.totals.inNewRoutes).toBe(2);
    expect(rememberedNames({ entries: [remembered] })).not.toContain(made[0].name);
  });

  it('a household on a new delivery day moves to a route on that day', () => {
    const wed = [hh('1 Wed Rd', 0.02, 0.01, { day: 'Wednesday' }), hh('2 Wed Rd', 0.03, 0.012, { day: 'Wednesday' })];
    const mem = { ...remembered, routes: [...remembered.routes.map((r) => ({ ...r })), { name: 'Wed 01 · North', day: 'Wednesday', dayOrder: 3, doors: wed.map(doorKey) }] };
    const tuesday = [...north, ...south].map((s) => ({ ...s, day: 'Tuesday', dayOrder: 2 }));
    const switched = { ...tuesday[1], day: 'Wednesday', dayOrder: 3 }; // 2 North Rd now gets Wednesday deliveries
    const stops = nextWeek([tuesday[0], switched, ...tuesday.slice(2), ...wed]);
    const out = keepRoutes({ stops, remembered: mem, rules });
    expect(out.assignments.get(stops[1].id)).toMatchObject({ route: 'Wed 01 · North', day: 'Wednesday' });
    expect(out.summary.routes.find((x) => x.name === 'Tue 01 · North')).toMatchObject({ kept: 3, movedOut: 1 });
    expect(out.summary.totals.moved).toBe(1);
    expect(out.summary.totals.added).toBe(0);
  });

  it('a route that now breaks a limit is flagged, not reshuffled', () => {
    const heavy = north.map((s) => ({ ...s, bags: 9 })); // 36 bags
    const stops = nextWeek([...heavy, ...south]);
    const out = keepRoutes({ stops, remembered, rules });
    expect(routeDoors(stops, out.assignments, 'Tue 01 · North')).toEqual(north.map(doorKey));
    expect(out.flags).toEqual([expect.objectContaining({ kind: 'over', name: 'Tue 01 · North', bags: 36, over: { bags: true, minutes: false, stops: false } })]);
  });

  it('a route left nearly empty is flagged with where its households would fit', () => {
    const stops = nextWeek([...north, south[0]]);
    const out = keepRoutes({ stops, remembered, rules });
    expect(out.assignments.get(stops.at(-1).id).route).toBe('Tue 02 · South'); // not merged
    const flag = out.flags.find((f) => f.kind === 'small');
    expect(flag).toMatchObject({ name: 'Tue 02 · South', households: 1, into: { name: 'Tue 01 · North' } });
  });

  it('a route with no households left disappears and is listed', () => {
    const stops = nextWeek(north);
    const out = keepRoutes({ stops, remembered, rules });
    expect(out.summary.emptied).toEqual([{ name: 'Tue 02 · South', day: 'Tuesday', gone: 3, movedOut: 0 }]);
    expect(new Set([...out.assignments.values()].map((a) => a.route))).toEqual(new Set(['Tue 01 · North']));
  });

  it('remembered households stay even without a map point; new ones without one are listed as missing', () => {
    const noPoint = { ...north[1], lat: null, lng: null };
    const lost = hh('Unknown Rd', 0, 0, { point: false });
    const stops = nextWeek([north[0], noPoint, north[2], north[3], ...south, lost]);
    const out = keepRoutes({ stops, remembered, rules });
    expect(routeDoors(stops, out.assignments, 'Tue 01 · North')).toEqual(north.map(doorKey));
    expect(out.missing).toEqual([stops.at(-1).id]);
    expect(out.assignments.has(stops.at(-1).id)).toBe(false);
    expect(out.summary.totals.missing).toBe(1);
  });

  it('two households at the same door both stay, and an extra one is new', () => {
    const twin = { ...south[0] };
    const mem = { ...remembered, routes: [remembered.routes[0], { ...remembered.routes[1], doors: [doorKey(south[0]), doorKey(south[0]), ...south.slice(1).map(doorKey)] }] };
    const stops = nextWeek([...north, ...south, twin, { ...twin }]);
    const out = keepRoutes({ stops, remembered: mem, rules });
    expect(out.summary.routes.find((x) => x.name === 'Tue 02 · South')).toMatchObject({ kept: 4, added: 1 });
  });

  it('is deterministic', () => {
    const stops = nextWeek([...north, ...south, hh('X Rd', 0.01, 0.03), hh('Y Rd', -0.01, -0.03), hh('Z Rd', 0.06, 0.05, { bags: 25 })]);
    const a = keepRoutes({ stops, remembered, rules });
    const b = keepRoutes({ stops: [...stops].reverse(), remembered, rules });
    expect([...b.assignments].sort()).toEqual([...a.assignments].sort());
    expect(b.summary).toEqual(a.summary);
  });

  it('with nothing remembered it makes fresh routes, exactly as Make routes does', () => {
    const stops = nextWeek([...north, ...south]);
    const kept = keepRoutes({ stops, remembered: null, rules });
    const fresh = freshRoutes(stops, rules);
    expect(kept.fresh).toBe(true);
    expect([...kept.assignments]).toEqual([...fresh.assignments]);
    expect(keepRoutes({ stops, remembered: { ...remembered, routes: [] }, rules }).fresh).toBe(true);
  });

  it('a made week, remembered, then kept next week: most households keep their route', () => {
    // Week 1: 30 households in three areas, routes made fresh.
    const area = (name, lat, lng) => Array.from({ length: 10 }, (_, i) => hh(`${i + 1} ${name}`, lat + i * 0.002, lng + (i % 3) * 0.002, { bags: 3 }));
    const week1 = [...area('Oak St', 0.03, 0), ...area('Elm St', -0.03, 0.01), ...area('Pine St', 0, -0.04)];
    const made = freshRoutes(week1, rules);
    const routes1 = buildRoutes(apply(week1, made.assignments).map((s) => ({ ...s, place: { status: 'ok' } })));
    const entry = snapshot(routes1, { week: '2026-11-30', file: 'w1.csv', savedAt: 'x' });
    // Week 2: three gone, two new.
    const week2 = nextWeek([...week1.slice(0, 4), ...week1.slice(7), hh('11 Oak St', 0.05, 0.001), hh('11 Pine St', 0.001, -0.06)]);
    const out = keepRoutes({ stops: week2, remembered: entry, rules, avoid: rememberedNames({ entries: [entry] }) });
    expect(out.summary.totals).toMatchObject({ households: 29, kept: 27, gone: 3 });
    for (const r of entry.routes) {
      const keptDoors = r.doors.filter((d) => week2.some((s) => doorKey(s) === d));
      const now = routeDoors(week2, out.assignments, r.name).filter((d) => r.doors.includes(d));
      expect(now).toEqual(keptDoors);
    }
    expect(out.assignments.size).toBe(29);
  });
});

describe('route memory', () => {
  const entry = (week, file, routes = [{ name: '01', day: 'Tuesday', dayOrder: 2, doors: ['A#', 'B#'], driverId: 'd1' }], savedAt = `${week}T10:00:00Z`) => ({
    key: entryKey(week, file),
    week,
    file,
    savedAt,
    routes,
  });

  it('snapshots routes by door key, never names', () => {
    const routes = buildRoutes(
      apply(north.map((s) => ({ ...s, name: 'Secret Family', phone: '555', place: { status: 'ok' } })), new Map(north.map((s, k) => [s.id, { route: '01', order: k + 1, day: 'Tuesday', dayOrder: 2 }]))),
    ).map((r) => ({ ...r, driverId: 'd9' }));
    const e = snapshot(routes, { week: '2026-12-07', file: 'f.csv', savedAt: 't' });
    expect(e).toEqual({ key: '2026-12-07|f.csv', week: '2026-12-07', file: 'f.csv', savedAt: 't', routes: [{ name: '01', day: 'Tuesday', dayOrder: 2, doors: north.map(doorKey), driverId: 'd9' }] });
    expect(JSON.stringify(e)).not.toMatch(/Secret|555/);
  });

  it('keeps the newest 8 weeks, a file’s week replaced when it is saved again', () => {
    let m = normalizeMemory(null);
    for (let w = 1; w <= 10; w++) m = remember(m, entry(`2026-0${Math.ceil(w / 4)}-${String(w).padStart(2, '0')}`, 'f'));
    expect(m.entries).toHaveLength(8);
    expect(m.entries[0].week).toBe('2026-03-10');
    m = remember(m, entry('2026-03-10', 'f', [], 'later'));
    expect(m.entries.some((e) => e.week === '2026-03-10')).toBe(false); // no routes: forgotten
    expect(sameRoutes(entry('w', 'f'), { ...entry('w', 'f'), savedAt: 'other' })).toBe(true);
  });

  it('keeps routes from the newest week that matches this file, not from a test file in between', () => {
    const real = entry('2026-11-30', 'real.xlsx', [{ name: '01', day: 'Tuesday', doors: north.map(doorKey) }]);
    const sample = entry('2026-12-07', 'sample.csv', [{ name: '01', day: 'Tuesday', doors: ['ELSEWHERE|1#'] }]);
    const older = entry('2026-11-23', 'older.xlsx', [{ name: '01', day: 'Tuesday', doors: north.map(doorKey) }]);
    const m = { version: 1, entries: [sample, real, older] };
    expect(pickSource(m, north).entry.file).toBe('real.xlsx');
    expect(pickSource(m, north).shared).toBe(4);
    expect(pickSource(m, south)).toBeNull();
    // This file's own routes only when nothing else matches.
    const own = entry('2026-12-07', 'this.xlsx', [{ name: '09', day: 'Tuesday', doors: north.map(doorKey) }], '2026-12-07T23:00:00Z');
    expect(pickSource({ entries: [own, real] }, north, own.key).entry.file).toBe('real.xlsx');
    expect(pickSource({ entries: [own] }, north, own.key).entry.file).toBe('this.xlsx');
  });

  it('driver profiles: what each driver drove most recently, leaving out this file', () => {
    const m = {
      entries: [
        entry('2026-12-07', 'now.xlsx', [{ name: '05', day: 'Tuesday', doors: ['X#'], driverId: 'd1' }]),
        entry('2026-11-30', 'a.xlsx', [
          { name: '01', day: 'Tuesday', doors: ['A#'], driverId: 'd1' },
          { name: '07', day: 'Thursday', doors: ['C#'], driverId: 'd1' },
          { name: '02', day: 'Tuesday', doors: ['B#'], driverId: null },
        ]),
        entry('2026-11-23', 'b.xlsx', [{ name: '03', day: 'Wednesday', doors: ['D#'], driverId: 'd2' }]),
      ],
    };
    const p = driverProfiles(m, entryKey('2026-12-07', 'now.xlsx'));
    expect(p.get('d1')).toEqual({ week: '2026-11-30', routes: [expect.objectContaining({ name: '01' }), expect.objectContaining({ name: '07' })] });
    expect(p.get('d2').week).toBe('2026-11-23');
    expect(driverProfiles(m).get('d1').routes.map((r) => r.name)).toEqual(['05']);
  });

  it('merging two computers’ memories keeps the most recently saved copy of each', () => {
    const mine = { entries: [entry('2026-11-30', 'a', undefined, '2026-11-30T10:00:00Z')] };
    const theirs = { entries: [entry('2026-11-30', 'a', [{ name: '09', day: '', doors: ['Z#'] }], '2026-12-01T10:00:00Z'), entry('2026-11-23', 'b')] };
    const m = mergeMemory(mine, theirs);
    expect(m.entries.map((e) => e.key)).toEqual(['2026-11-30|a', '2026-11-23|b']);
    expect(m.entries[0].routes[0].name).toBe('09');
    expect(mergeMemory(null, { entries: [{ bad: 1 }] }).entries).toEqual([]);
  });

  it('delivery week: Monday of the upload week, next week on a weekend', () => {
    expect(deliveryWeek('2026-12-09T15:00:00')).toBe('2026-12-07'); // Wednesday
    expect(deliveryWeek('2026-12-07T08:00:00')).toBe('2026-12-07'); // Monday
    expect(deliveryWeek('2026-12-12T10:00:00')).toBe('2026-12-14'); // Saturday
    expect(deliveryWeek('2026-12-13T10:00:00')).toBe('2026-12-14'); // Sunday
  });

  it('highest route number in a list of names', () => {
    expect(highestNumber(['Tue 03 · Carrboro', '13b-Glen Lennox', 'Route 7'])).toBe(13);
    expect(highestNumber([])).toBe(0);
  });
});

describe('fixing a flagged route', () => {
  const route = (name, stops, day = 'Tuesday') => ({ id: `${day}|${name}`, name, day, dayOrder: 2, stops });

  it('rebuilding a route keeps its name for the biggest part; extra parts get new numbers', () => {
    const big = Array.from({ length: 8 }, (_, i) => hh(`${i} Big Rd`, 0.01 * (i + 1), 0.003 * i, { bags: 6 })); // 48 bags
    const r = route('Tue 02 · North', big);
    const solved = build(householdsOf(big), { ...rules, seed: 1 });
    expect(solved.routes.length).toBeGreaterThan(1);
    const out = rebuildAssignments(r, solved, ['Tue 05 · X', 'Tue 02 · North']);
    const names = new Set([...out.values()].map((a) => a.route));
    expect(names.has('Tue 02 · North')).toBe(true);
    expect([...names].filter((x) => x !== 'Tue 02 · North')[0]).toMatch(/^Tue 06 /);
    expect(out.size).toBe(8);
    expect(householdsOf([hh('No Point', 0, 0, { point: false })])).toBeNull();
  });

  it('moving a nearly empty route’s households onto another', () => {
    const into = route('Tue 01', north);
    const from = route('Tue 02', [south[0]]);
    const plan = absorb(from.stops, into, rules);
    expect(plan.stops).toHaveLength(5);
    const a = absorbAssignments(plan, into);
    expect([...a.values()].map((x) => x.order)).toEqual([1, 2, 3, 4, 5]);
    expect(a.get(south[0].id).route).toBe('Tue 01');
    expect(absorb(from.stops, route('Tue 01', north.map((s) => ({ ...s, bags: 8 }))), rules)).toBeNull(); // over 30 bags
  });

  it('flags work on the routes on screen too', () => {
    const flags = flagRoutes([route('A', north), route('B', [south[0]])], rules, new Map(), new Set(['Tuesday|B']));
    expect(flags).toEqual([expect.objectContaining({ kind: 'small', name: 'B', into: expect.objectContaining({ name: 'A' }) })]);
    expect(flagRoutes([route('B', [south[0]])], rules)).toEqual([]); // didn't lose anyone this week
  });
});
