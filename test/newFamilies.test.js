// Preview a new family's route without adding them, activate them, and flag
// their first deliveries. Uses the made-up sample workbook (no real families).
import { describe, it, expect, beforeEach } from 'vitest';
import * as XLSX from 'xlsx';
import { makeSample, sampleWorkbookBytes } from './fixtures/tableSample.js';
import { readRouteFile } from '../src/lib/parse.js';
import { rowsToStops } from '../src/lib/columns.js';
import { buildRoutes } from '../src/lib/routes.js';
import { addressKey } from '../src/lib/address.js';
import { parseProspect, fitRoutes, activate, matchStops, noteWeek, isFlagged, familyStatus, packetText } from '../src/lib/newFamilies.js';
import { routePayload, encodePayload, decodePayload, stopsFromPayload } from '../src/lib/checkin.js';
import { state, recompute } from '../src/state.js';

async function sampleStops() {
  const read = await readRouteFile(new File([sampleWorkbookBytes(XLSX)], 'sample.xlsx'));
  return rowsToStops(read.rows, read.mapping).stops.map((s) => ({ ...s, key: addressKey(s) }));
}
const code = (r) => r.name.slice(0, 3);

describe('parseProspect', () => {
  it('reads street, apartment, town and ZIP however they are typed', () => {
    for (const text of ['300 Meadowlark Ln, Apt C104, Chapel Hill 27516', '300 Meadowlark Ln #C104, Chapel Hill, NC 27516', '300 Meadowlark Lane, C104, Chapel Hill']) {
      const p = parseProspect(text);
      expect(p.street).toMatch(/^300 Meadowlark/);
      expect(p.unit).toBe('C104');
      expect(p.city).toBe('Chapel Hill');
      expect(p.door).toBe('300 MEADOWLARK LN|CHAPEL HILL#C104');
    }
    expect(parseProspect('300 Meadowlark Ln, Apt C104, Chapel Hill 27516').zip).toBe('27516');
  });
});

describe('fitRoutes: which route and day would a new family get?', () => {
  let routes;
  beforeEach(async () => {
    routes = buildRoutes(await sampleStops());
  });

  it('an address already on a route (a new unit at a known complex) fits that route', () => {
    const fit = fitRoutes(parseProspect('300 Meadowlark Ln, C305, Chapel Hill'), null, routes);
    const thu = fit.days.find((d) => d.day === 'Thursday');
    expect(code(thu.options[0].route)).toBe('17a');
    expect(thu.options[0].kind).toBe('same-address');
    expect(thu.options[0].count).toBe(4);
  });

  it('with map points, the nearest stop on each day wins; days come in week order', () => {
    const at = { lat: 35.9, lng: -79.05 };
    const lookups = new Map();
    // Put each route's stops at a different distance east of the new family.
    routes.forEach((r, i) => r.stops.forEach((s) => lookups.set(s.key, { lat: at.lat, lng: at.lng + 0.01 * (i + 1) })));
    const fit = fitRoutes(parseProspect('1 New Family Way, Carrboro'), at, routes, lookups);
    expect(fit.days.map((d) => d.day)).toEqual(['Tuesday', 'Wednesday', 'Thursday']);
    expect(code(fit.days[0].options[0].route)).toBe('01a');
    expect(fit.days[0].options[0].kind).toBe('nearest');
    expect(fit.days[0].options[0].meters).toBeGreaterThan(800);
    expect(fit.days[0].options[1].meters).toBeGreaterThan(fit.days[0].options[0].meters);
    expect(fit.mapped).toBe(fit.total);
  });

  it('without map points, falls back to routes on the same street', () => {
    const fit = fitRoutes(parseProspect('45 Fox Run, Chapel Hill'), null, routes);
    expect(fit.days).toHaveLength(1);
    expect(fit.days[0].options[0].kind).toBe('same-street');
    expect(code(fit.days[0].options[0].route)).toBe('17a');
    expect(fit.mapped).toBe(0);
  });

  it('never changes the routes it looks at', () => {
    const before = JSON.stringify(routes.map((r) => r.stops.map((s) => s.id)));
    fitRoutes(parseProspect('300 Meadowlark Ln, C305, Chapel Hill'), { lat: 35.9, lng: -79 }, routes);
    expect(JSON.stringify(routes.map((r) => r.stops.map((s) => s.id)))).toBe(before);
  });
});

describe('activated families', () => {
  it('match a stop with the same address and unit, however TABLE spells it', async () => {
    const stops = await sampleStops();
    const fam = activate(parseProspect('300 Meadowlark Lane, Apt C202, Chapel Hill'), { id: 'f1' });
    const m = matchStops(stops, [fam]);
    expect(m.size).toBe(1);
    expect(stops.find((s) => s.id === [...m.keys()][0]).unit).toBe('C202');
    // Another unit in the same building is a different family.
    expect(matchStops(stops, [activate(parseProspect('300 Meadowlark Ln, C999, Chapel Hill'), { id: 'f2' })]).size).toBe(0);
    // TABLE's "Carborro" typo still matches.
    expect(matchStops(stops, [activate(parseProspect('18 Sycamore Ct, Carrboro'), { id: 'f3' })]).size).toBe(1);
  });

  it('are flagged on their first deliveries only', () => {
    let list = [activate(parseProspect('1 A St, Carrboro'), { id: 'a' })];
    expect(familyStatus(list[0], 'week1.xlsx').kind).toBe('waiting');
    list = noteWeek(list, 'week1.xlsx', new Set(['a']));
    expect(isFlagged(list[0], 'week1.xlsx', 1)).toBe(true);
    expect(noteWeek(list, 'week1.xlsx', new Set(['a']))).toBe(list); // same week again: no change
    list = noteWeek(list, 'week2.xlsx', new Set(['a']));
    expect(isFlagged(list[0], 'week2.xlsx', 1)).toBe(false);
    expect(isFlagged(list[0], 'week2.xlsx', 2)).toBe(true);
    expect(familyStatus(list[0], 'week2.xlsx', 1).kind).toBe('done');
  });

  it('the packet line always names the language, or says it is missing', () => {
    expect(packetText('Spanish')).toBe('Welcome packet: Spanish');
    expect(packetText('English')).toBe('Welcome packet: English');
    expect(packetText('')).toMatch(/language not listed/);
    expect(packetText('-')).toMatch(/language not listed/);
  });
});

describe('the app: preview, activate, flag (through state)', () => {
  it('a family is off the routes until it is in the weekly file, then flagged on its first delivery', async () => {
    const all = await sampleStops();
    const newcomer = all.find((s) => s.unit === 'C202');
    const withoutThem = all.filter((s) => s !== newcomer);
    Object.assign(state, { fileName: 'week of Nov 2.xlsx', baseStops: withoutThem, assignments: new Map(), fileHasRoutes: true, drivers: [], families: { flagWeeks: 1, list: [] } });
    recompute();
    const before = state.routes.reduce((n, r) => n + r.households, 0);

    // Activate after the call: nothing on this week's routes changes.
    state.families.list = [activate(parseProspect('300 Meadowlark Ln, Apt C202, Chapel Hill'), { id: 'fam', route: '17a', day: 'Thursday' })];
    recompute();
    expect(state.routes.reduce((n, r) => n + r.households, 0)).toBe(before);
    expect(state.stops.some((s) => s.newFamily && s.newFamilyActivated)).toBe(false);

    // Next week TABLE's file includes them: flagged, on the printed sheet and the phone.
    Object.assign(state, { fileName: 'week of Nov 9.xlsx', baseStops: all });
    recompute();
    const flagged = state.stops.filter((s) => s.newFamilyActivated);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].unit).toBe('C202');
    expect(state.families.list[0].weeks).toEqual(['week of Nov 9.xlsx']);
    const r17a = state.routes.find((r) => r.name.startsWith('17a'));
    const phone = stopsFromPayload(decodePayload(encodePayload(routePayload(r17a, { week: '2026-11-09' }))));
    expect(phone.find((s) => s.unit === 'C202')).toMatchObject({ newFamily: true, language: 'Pashto' });
    expect(phone.filter((s) => s.newFamily)).toHaveLength(1);

    // The week after: flag off (1 delivery), unless the coordinator keeps it on longer.
    state.fileName = 'week of Nov 16.xlsx';
    recompute();
    expect(state.stops.some((s) => s.newFamilyActivated)).toBe(false);
    state.families = { ...state.families, flagWeeks: 2 };
    recompute();
    expect(state.stops.filter((s) => s.newFamilyActivated)).toHaveLength(1);
  });
});

describe('driver link carries language and the welcome-packet flag', () => {
  it('round-trips, and older links without them still open', async () => {
    const routes = buildRoutes(await sampleStops());
    const r = routes.find((x) => x.name.startsWith('01a'));
    const stops = stopsFromPayload(decodePayload(encodePayload(routePayload(r, { week: '2026-11-09' }))));
    expect(stops.map((s) => s.language)).toEqual(r.stops.map((s) => s.language));
    expect(stops.filter((s) => s.newFamily)).toHaveLength(1); // TABLE's own "New Family" note
    const old = { v: 2, r: 'Route 01a', d: 'Tuesday', w: '2026-11-09', t: ['Carrboro'], s: [[1, '1 A St', '', '', 2, 0]] };
    expect(stopsFromPayload(old)[0]).toMatchObject({ language: '', newFamily: false });
  });
});
