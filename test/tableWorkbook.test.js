// TABLE's Current Numbers workbook with per-route sheets. Made-up data in the
// real layout (no real families).
import { describe, it, expect } from 'vitest';
import { readTableWorkbook, readRouteSheet, routeCode, dayForRouteNumber } from '../src/lib/tableWorkbook.js';
import { rowsToStops } from '../src/lib/columns.js';
import { buildRoutes } from '../src/lib/routes.js';
import { cleanText, secondFamilyMark, geocodeStreet, formatAddress, addressKey } from '../src/lib/address.js';

const sum = (stops, i) => stops.reduce((n, s) => n + (Number(s[i]) || 0), 0);
const routeSheet = (routeName, stops) => [
  ['TOTAL: ', sum(stops, 2) + sum(stops, 3), 'REGULAR DIET: ', sum(stops, 2), '', 'HOUSEHOLDS: ', stops.length, 'TABLE, Inc.'],
  ['', '', 'SPECIAL DIET: ', sum(stops, 3)],
  [],
  ['Delivery', 'Stop #', 'Mailing Address', 'Regular', 'Special', 'Special Diet Notes', 'Language', 'Delivery Notes'],
  ...stops.map((s, i) => [i === 0 ? routeName : '', ...s]),
  [],
  ['', '', 'Scan here for a route map! Paper copies available'],
];

const MASTER = [
  ['Food Location: Drop-off Day', 'Food Location: Delivery Locations Name', 'Stop #', 'Mailing Address', 'Dup Address', 'First Name', 'Last Name', 'Delivery Notes', 'Program', 'Household: Primary Language Spoken at Home', 'NeedsLabel', 'PrefLabel'],
  ['01-Tues', 'Route 01a-Sample Town', 1, '500 Sample Street, Carrboro', 0, 'A', 'Alpha', '', 'TABLE @ Home', 'English', '', ''],
  ['01-Tues', 'Route 01a-Sample Town', 1.1, '500 Sample Street, Carrboro', 1, 'B', 'Alpha', '', 'TABLE @ Home', 'English', 'X', 'Nut allergy;'],
  ['01-Tues', 'Route 01a-Sample Town', 2.2000000000000002, '500. Sample Street, Carrboro', 0, 'C', 'Ord��ez', '', 'TABLE @ Home', 'Spanish', '', ''],
  ['01-Tues', 'Route 01a-Sample Town', 3, '12 Elm Court, 4B, Carborro', 0, 'D', 'Delta', 'New Family - Needs Welcome Packet', 'TABLE @ Home', 'English', '', ''],
  ['01-Tues', 'Route 01a-Sample Town', '', '99 Gone Road, Carrboro', 0, 'E', 'Echo', '', 'TABLE @ Home', 'English', '', ''],
  ['02-Wed', 'Route 09b-Other Place', 1, '7 Oak Lane, Chapel Hill', 0, 'F', 'Foxtrot', '', 'TABLE @ Home', 'Arabic', '', ''],
];

const sheets = {
  MASTER,
  'Route 01a': routeSheet('Route 01a-Sample Town', [
    [1, '500 Sample Street, Carrboro', 1, 1, '1. Nut allergy;', 'English', 'Gate code_x000D_\n1234'],
    [2, '500. Sample Street, Carrboro', 1, 0, '', 'Spanish', ''],
    ['', '12 Elm Court, 4B, Carborro', 2, 0, '', 'English', 'New Family - Needs Welcome Packet'],
    [4, '500 Sample Street, Carrboro', 0, 2, '1. Halal;\n2. Halal;', 'English', 'Second family at this exact address, no period'],
  ]),
  'Route 09b': routeSheet('Route 09b-Other Place', [[1, '7 Oak Lane, Chapel Hill', 3, 0, '', 'Arabic', '']]),
};

describe('cleanText and address quirks', () => {
  it('turns _x000D_ into line breaks', () => {
    expect(cleanText('Gate code_x000D_\n1234')).toBe('Gate code\n1234');
    expect(cleanText('A_x000D_B\r\nC')).toBe('A\nB\nC');
    expect(cleanText(null)).toBe('');
  });
  it('a period after the house number marks a second family, removed only for maps', () => {
    expect(secondFamilyMark('500. South Greensboro St')).toBe(1);
    expect(secondFamilyMark('500 South Greensboro St')).toBe(0);
    expect(secondFamilyMark('500 St. Marys Rd')).toBe(0);
    expect(geocodeStreet('500. South Greensboro St')).toBe('500 South Greensboro St');
    expect(formatAddress({ street: '500. Sample Street', city: 'Carborro' })).toBe('500 Sample Street, Carrboro, NC');
  });
  it('town typos give the same address key', () => {
    expect(addressKey({ street: '12 Elm Ct', city: 'Carborro' })).toBe(addressKey({ street: '12 Elm Ct', city: 'Carrboro' }));
  });
});

describe('route sheets', () => {
  it('reads stops in sheet order and skips totals and the footer', () => {
    const s = readRouteSheet(sheets['Route 01a'], 'Route 01a');
    expect(s.route).toBe('Route 01a-Sample Town');
    expect(s.stops.map((x) => x.address)).toEqual(['500 Sample Street, Carrboro', '500. Sample Street, Carrboro', '12 Elm Court, 4B, Carborro', '500 Sample Street, Carrboro']);
    expect(s.missingStop).toBe(1);
    expect(s.stops[0].notes).toBe('Gate code\n1234');
  });
  it('helpers', () => {
    expect(routeCode('Route 13b-Glen Lennox')).toBe('13b');
    expect([dayForRouteNumber('01a'), dayForRouteNumber('9b'), dayForRouteNumber('24b'), dayForRouteNumber('x')]).toEqual(['Tuesday', 'Wednesday', 'Thursday', '']);
  });
});

describe('readTableWorkbook', () => {
  const t = readTableWorkbook(sheets);
  const parsed = rowsToStops(t.rows, t.mapping);
  const routes = buildRoutes(parsed.stops.map((s) => ({ ...s, place: { kind: 'address', status: 'ok' } })));
  const r01 = routes.find((r) => r.name.startsWith('01a'));

  it('every sheet row is one household, in sheet order, with the sheet bag counts and diet notes', () => {
    expect(routes.map((r) => [r.name, r.day, r.households])).toEqual([
      ['01a-Sample Town', 'Tuesday', 4],
      ['09b-Other Place', 'Wednesday', 1],
    ]);
    expect(r01.stops.map((s) => [s.street, s.unit, s.bags - s.special, s.special, s.dietNotes.join('\n')])).toEqual([
      ['500 Sample Street', '', 1, 1, '1. Nut allergy;'],
      ['500. Sample Street', '', 1, 0, ''],
      ['12 Elm Court', '4B', 2, 0, ''],
      ['500 Sample Street', '', 0, 2, '1. Halal;\n2. Halal;'],
    ]);
  });

  it('keeps the town as typed for the sheet, flags new families, joins last names from MASTER', () => {
    expect(r01.stops[2].city).toBe('Carborro');
    expect(r01.stops[2].newFamily).toBe(true);
    expect(r01.stops[0].lastName).toBe('Alpha');
    expect(r01.stops[1].lastName).toBe('Ord��ez'); // mojibake kept, no crash
  });

  it('warns about stops missing numbers and MASTER households not on a sheet', () => {
    const kinds = t.warnings.map((w) => w.kind).sort();
    expect(kinds).toEqual(['missing-stop', 'not-on-sheet']);
    expect(t.warnings.find((w) => w.kind === 'not-on-sheet').text).toMatch(/99 Gone Road/);
  });

  it('works without MASTER, using TABLE day groups', () => {
    const only = readTableWorkbook({ 'Route 17a': routeSheet('Route 17a-X', [[1, '1 A St, Durham', 1, 0, '', '', '']]) });
    expect(only.rows[0].Day).toBe('Thursday');
    expect(only.warnings).toEqual([]);
  });

  it('returns null when there are no route sheets', () => {
    expect(readTableWorkbook({ MASTER })).toBeNull();
  });
});
