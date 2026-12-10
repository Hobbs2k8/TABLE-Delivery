// Reconciliation: the made-up workbook in TABLE's real layout (test/fixtures/
// tableSample.js) goes through the same path as an uploaded file, and must come
// back exactly as TABLE wrote it. Then the layout is bent the ways TABLE's file
// could change from week to week: each change must either still read correctly
// or raise a warning, never quietly lose a household or a bag.
import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { makeSample, sampleWorkbookBytes } from './fixtures/tableSample.js';
import { readRouteFile } from '../src/lib/parse.js';
import { rowsToStops, detectColumns } from '../src/lib/columns.js';
import { buildRoutes } from '../src/lib/routes.js';

const clone = (x) => JSON.parse(JSON.stringify(x));

async function readSample(sample, name = 'Current Numbers sample.xlsx') {
  const file = new File([sampleWorkbookBytes(XLSX, sample)], name);
  const read = await readRouteFile(file);
  // Like the app: a file without a known layout gets its columns guessed (Match columns).
  const { stops } = rowsToStops(read.rows, read.mapping || detectColumns(read.headers));
  const routes = buildRoutes(stops);
  const kinds = {};
  for (const w of read.warnings) kinds[w.kind] = (kinds[w.kind] || 0) + 1;
  return { read, stops, routes, kinds };
}
const totals = (routes) => ({
  households: routes.reduce((n, r) => n + r.households, 0),
  bags: routes.reduce((n, r) => n + r.bags, 0),
});
// The app shows "Route 01a-Northside" as "01a-Northside".
const routeBy = (routes, code) => routes.find((r) => r.name.toLowerCase().replace(/^route\s*/, '').startsWith(code));
/** Rename/reorder/drop a route sheet's columns; f gets the heading row and returns the new order of old column indexes. */
function reshape(rows, order, rename = {}) {
  const hi = rows.findIndex((r) => r.includes('Mailing Address'));
  return rows.map((r, i) => (i < hi ? r : order.map((c) => (i === hi && rename[r[c]] ? rename[r[c]] : r[c] ?? ''))));
}

describe('the sample workbook reads back exactly as TABLE wrote it', () => {
  it('every route, household, bag count, stop order, note and day', async () => {
    const { expected } = makeSample();
    const { read, routes, kinds } = await readSample(makeSample());
    expect(read.format).toBe('table-workbook');
    expect(totals(routes)).toEqual({ households: expected.households, bags: expected.bags });
    expect(kinds).toEqual(expected.warnings);
    for (const want of expected.routes) {
      const r = routeBy(routes, want.code);
      expect(r, want.code).toBeTruthy();
      expect(r.name).toBe(want.name.replace(/^Route /, ''));
      expect(r.day).toBe(want.day);
      expect(r.households).toBe(want.households);
      expect(r.special).toBe(want.special);
      expect(r.bags).toBe(want.regular + want.special);
      expect(r.stops.map((s) => s.bags)).toEqual(want.stops.map((s) => s.bags));
      expect(r.stops.map((s) => s.notes)).toEqual(want.stops.map((s) => s.notes));
      expect(r.stops.map((s) => s.lastName)).toEqual(want.stops.map((s) => s.lastName));
    }
  });

  it('keeps TABLE quirks: second family at "500.", float stops, Carborro, new families, mojibake', async () => {
    const { stops, routes } = await readSample(makeSample());
    const r01a = routeBy(routes, '01a');
    expect(r01a.stops.filter((s) => /Laurel Hill/.test(s.street))).toHaveLength(2); // not merged into one
    expect(r01a.stops.find((s) => /Quarry View/.test(s.street)).newFamily).toBe(true);
    expect(stops.filter((s) => s.newFamily)).toHaveLength(1);
    expect(stops.some((s) => s.lastName === 'MuÃ±oz')).toBe(true); // read without crashing
    expect(routeBy(routes, '01b').stops.map((s) => s.number)).toEqual([1, 2, 3]); // 2.2 and a blank become sheet order
    expect(routeBy(routes, '13b').bags).toBe(5);
    expect(routeBy(routes, '13b').bags - routeBy(routes, '13b').special).toBe(0);
  });

  it('a merged Delivery Notes cell reaches every household it covers, and an empty one adds nothing', async () => {
    const { routes } = await readSample(makeSample());
    const notes = routeBy(routes, '17a').stops.map((s) => s.notes);
    expect(notes.slice(0, 4)).toEqual(Array(4).fill('Gate code 4417 - Building C by the pool'));
    expect(notes.slice(4)).toEqual(['', '']);
  });

  it('ignores the summary tabs (LANGUAGES, COUNTS, ALLCOUNTS, HOUSEHOLDS, SPECIAL DIET), but they agree with what was read', async () => {
    const s = makeSample();
    const { routes } = await readSample(s);
    const hh = Object.fromEntries(s.sheets.HOUSEHOLDS.slice(1, -1));
    for (const r of routes) expect(r.households).toBe(hh[`Route ${r.name}`]);
    const counts = Object.fromEntries(s.sheets.ALLCOUNTS.slice(1, -3).map((row) => [row[0], row[1]]));
    for (const r of routes) expect(r.bags).toBe(counts[`Route ${r.name}`]);
  });
});

describe('when TABLE changes the layout', () => {
  const base = makeSample();
  const want = { households: base.expected.households, bags: base.expected.bags };

  it('route-sheet columns in a different order', async () => {
    const s = clone(base);
    for (const n of Object.keys(s.sheets).filter((n) => n.startsWith('Route'))) s.sheets[n] = reshape(s.sheets[n], [0, 2, 1, 4, 3, 7, 6, 5]);
    for (const n of Object.keys(s.merges)) s.merges[n] = []; // merges follow columns; dropped here
    const { routes, kinds } = await readSample(s);
    expect(totals(routes)).toEqual(want);
    expect(kinds.totals).toBeUndefined();
  });

  it('headings renamed: Stop, Address, Regular Bags, Special Bags, Diet Notes, Notes', async () => {
    const s = clone(base);
    const rename = { 'Stop #': 'Stop', 'Mailing Address': 'Address', Regular: 'Regular Bags', Special: 'Special Bags', 'Special Diet Notes': 'Diet Notes', 'Delivery Notes': 'Notes' };
    for (const n of Object.keys(s.sheets).filter((n) => n.startsWith('Route'))) s.sheets[n] = reshape(s.sheets[n], [0, 1, 2, 3, 4, 5, 6, 7], rename);
    const { routes, stops } = await readSample(s);
    expect(totals(routes)).toEqual(want);
    expect(stops.filter((st) => st.special > 0)).toHaveLength(6);
    expect(routeBy(routes, '17a').stops[0].notes).toMatch(/Gate code/);
  });

  it('extra title rows above the headings', async () => {
    const s = clone(base);
    for (const n of Object.keys(s.sheets).filter((n) => n.startsWith('Route'))) {
      s.sheets[n] = [['TABLE weekly delivery'], ['Printed Monday'], ...s.sheets[n]];
      s.merges[n] = s.merges[n].map((m) => ({ s: { ...m.s, r: m.s.r + 2 }, e: { ...m.e, r: m.e.r + 2 } }));
    }
    const { routes, kinds } = await readSample(s);
    expect(totals(routes)).toEqual(want);
    expect(kinds.totals).toBeUndefined();
  });

  it('tab names "Route 1a", "ROUTE 01B", "Route 09a-Pine Knolls", or no "Route" at all', async () => {
    const s = clone(base);
    const renames = { 'Route 01a': 'Route 1a', 'Route 01b': 'ROUTE 01B', 'Route 09a': 'Route 09a-Pine Knolls', 'Route 13b': '13b' };
    for (const [from, to] of Object.entries(renames)) {
      s.sheets[to] = s.sheets[from];
      s.merges[to] = s.merges[from];
      delete s.sheets[from];
      delete s.merges[from];
    }
    const { routes } = await readSample(s);
    expect(totals(routes)).toEqual(want);
    expect(routes).toHaveLength(base.expected.routes.length);
  });

  it('a new Route 25: day from MASTER if it is there, otherwise a warning', async () => {
    const s = clone(base);
    s.sheets['Route 25a'] = s.sheets['Route 09a'].map((r) => r.map((c) => (c === 'Route 09a-Pine Knolls' ? 'Route 25a-New Area' : c)));
    s.merges['Route 25a'] = [];
    const noMaster = await readSample(s);
    expect(noMaster.kinds['no-day']).toBe(1);
    expect(routeBy(noMaster.routes, '25a').households).toBe(2); // still read, just no day

    s.sheets.MASTER.push(['04-Fri', 'Route 25a-New Area', 1, '33 Cedar Fork Ln, Chapel Hill', 0, 'No', 0, '', 'A', 'Ahmadi', '', 'TABLE @ Home', 'Dari', '', '', '', '']);
    const withMaster = await readSample(s);
    expect(withMaster.kinds['no-day']).toBeUndefined();
    expect(routeBy(withMaster.routes, '25a').day).toBe('Friday');
  });

  it('a household with its bag counts left blank is kept (0 bags) and flagged', async () => {
    const s = clone(base);
    const row = s.sheets['Route 09a'].find((r) => r[2] === '1207 Old Field Rd, Chapel Hill');
    row[3] = '';
    row[4] = '';
    const { routes, kinds } = await readSample(s);
    expect(routeBy(routes, '09a').households).toBe(2);
    expect(kinds['no-bags']).toBe(1);
    expect(kinds.totals).toBe(1); // and its totals line no longer adds up
  });

  it('a household deleted from a sheet without fixing its totals line is flagged', async () => {
    const s = clone(base);
    const rows = s.sheets['Route 01b'];
    rows.splice(rows.findIndex((r) => r[2] === '9 Mill Pond Way, Carrboro'), 1);
    const { kinds, read } = await readSample(s);
    expect(kinds.totals).toBe(1);
    expect(read.warnings.find((w) => w.kind === 'totals').text).toMatch(/households: sheet says 3, read 2/);
  });

  it('bag columns missing from a sheet: a warning, not a silent empty route', async () => {
    const s = clone(base);
    s.sheets['Route 23b'] = reshape(s.sheets['Route 23b'], [0, 1, 2, 5, 6, 7]);
    s.merges['Route 23b'] = [];
    const { kinds, read } = await readSample(s);
    expect(kinds.unreadable).toBe(1);
    expect(read.warnings.find((w) => w.kind === 'unreadable').text).toMatch(/Route 23b/);
  });

  it('"Reg" / "Spec" short headings read the same; a missing Regular column alone is flagged', async () => {
    const s = clone(base);
    for (const n of Object.keys(s.sheets).filter((n) => n.startsWith('Route'))) s.sheets[n] = reshape(s.sheets[n], [0, 1, 2, 3, 4, 5, 6, 7], { Regular: 'Reg', Special: 'Spec' });
    const short = await readSample(s);
    expect(totals(short.routes)).toEqual(want);
    expect(short.kinds.unreadable).toBeUndefined();

    const t = clone(base);
    t.sheets['Route 09a'] = reshape(t.sheets['Route 09a'], [0, 1, 2, 4, 5, 6, 7]);
    const noReg = await readSample(t);
    expect(noReg.kinds.unreadable).toBe(1);
    expect(noReg.read.warnings.find((w) => w.kind === 'unreadable').text).toMatch(/Route 09a: no Regular bag column/);
  });

  it('bag counts typed as text ("2") and stop numbers as text ("3.1")', async () => {
    const s = clone(base);
    for (const n of Object.keys(s.sheets).filter((n) => n.startsWith('Route'))) {
      s.sheets[n] = s.sheets[n].map((r, i) => (i > 3 ? r.map((c, j) => (j >= 1 && j <= 4 && typeof c === 'number' ? String(c) : c)) : r));
    }
    const { routes, kinds } = await readSample(s);
    expect(totals(routes)).toEqual(want);
    expect(kinds.totals).toBeUndefined();
  });

  it('extra columns and extra tabs are ignored', async () => {
    const s = clone(base);
    for (const n of Object.keys(s.sheets).filter((n) => n.startsWith('Route'))) s.sheets[n] = s.sheets[n].map((r, i) => [...r, i === 3 ? 'Phone' : '']);
    s.sheets['Notes for Monday'] = [['Remember the van']];
    const { routes } = await readSample(s);
    expect(totals(routes)).toEqual(want);
  });

  it('no MASTER tab: route sheets still read, days from TABLE route numbers, no last names', async () => {
    const s = clone(base);
    delete s.sheets.MASTER;
    delete s.merges.MASTER;
    const { routes, kinds, stops } = await readSample(s);
    expect(totals(routes)).toEqual(want);
    expect(routeBy(routes, '17a').day).toBe('Thursday');
    expect(kinds['not-in-master']).toBeUndefined();
    expect(stops.every((st) => !st.lastName)).toBe(true);
  });

  it('only a MASTER tab (no route sheets): households grouped from the child rows', async () => {
    const s = clone(base);
    for (const n of Object.keys(s.sheets)) if (n !== 'MASTER') delete s.sheets[n];
    const { read, stops, kinds } = await readSample(s);
    expect(read.format).not.toBe('table-workbook');
    expect(kinds['master-only']).toBe(1); // the coordinator is told bags are estimated
    // Every household MASTER files under a route (21 on sheets + Thistle Ct + the 23a filing), pickups left out.
    expect(stops).toHaveLength(base.expected.households + 1);
    expect(stops.some((st) => /Pickup/.test(st.street))).toBe(false);
    // One bag per child row, which is not the same as the sheets' counts.
    expect(stops.reduce((n, st) => n + st.bags, 0)).toBe(28);
  });

  it('a route sheet with no households', async () => {
    const s = clone(base);
    s.sheets['Route 24b'] = [['TOTAL: ', 0, 'REGULAR DIET: ', 0, '', 'HOUSEHOLDS: ', 0], ['', '', 'SPECIAL DIET: ', 0], [], ['Delivery', 'Stop #', 'Mailing Address', 'Regular', 'Special', 'Special Diet Notes', 'Language', 'Delivery Notes']];
    const { routes, kinds } = await readSample(s);
    expect(totals(routes)).toEqual(want);
    expect(kinds.totals).toBeUndefined();
  });

  it('one route sheet saved as CSV (Windows-1252, with Excel _x000D_ line breaks)', async () => {
    const rows = clone(base.sheets['Route 01b']);
    rows.find((r) => r[2] === '402 Birch Hollow Rd, Carrboro')[7] = 'Leave on porch_x000D_\nDog in yard';
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const bytes = Uint8Array.from([...csv].map((ch) => ch.charCodeAt(0) & 0xff));
    const read = await readRouteFile(new File([bytes], 'Route 01b.csv', { type: 'text/csv' }));
    const routes = buildRoutes(rowsToStops(read.rows, read.mapping).stops);
    expect(routes).toHaveLength(1);
    expect(routes[0].households).toBe(3);
    expect(routes[0].bags).toBe(5);
    expect(routes[0].day).toBe('Tuesday');
    expect(routes[0].stops[0].notes).toBe('Leave on porch\nDog in yard');
  });
});
