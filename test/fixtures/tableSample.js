// A made-up "Current Numbers" workbook laid out exactly like TABLE's real one
// (checked against the 11.9 file: same tabs, same columns, same totals lines,
// merged cells, footers and data quirks). Every name and address is invented.
//
// makeSample() returns { sheets: { tab: rows[][] }, merges: { tab: [...] }, expected }.
// scripts/make-sample-workbook.mjs writes it to public/table-sample-workbook.xlsx,
// and test/tableSample.test.js reads it back and bends it in the ways TABLE's
// file might change. See docs/INPUT-FORMAT.md.

// One entry per household, in route-sheet order. kids = MASTER rows (one per child).
// stop: the route sheet's Stop # (null = TABLE left it blank).
const ROUTES = [
  {
    code: '01a', area: 'Northside', day: '01-Tues',
    households: [
      { stop: 1, address: '210 Willow Bend Dr, B4, Carrboro', reg: 2, spec: 0, lang: 'Spanish', notes: 'Knock loudly', kids: ['Rivera', 'Rivera'] },
      { stop: 2, address: '210 Willow Bend Dr, B6, Carrboro', reg: 0, spec: 2, diet: '1. Pork;\n2. Shellfish;', lang: 'Arabic', kids: ['Haddad'] },
      // Two families at one door: TABLE marks the second with a period ("500.").
      { stop: 3, address: '500 Laurel Hill Rd, Chapel Hill', reg: 1, spec: 0, lang: 'English', kids: ['Brooks'] },
      { stop: 3.1, address: '500. Laurel Hill Rd, Chapel Hill', reg: 2, spec: 0, lang: 'English', kids: ['Nguyen', 'Nguyen'] },
      // TABLE's own typo for Carrboro; fixed for maps only.
      { stop: 4, address: '18 Sycamore Ct, Carborro', reg: 1, spec: 1, diet: '1. Peanut Butter;', lang: 'Karen', kids: ['Paw'] },
      { stop: 5, address: '77 Quarry View Ln, Carrboro', reg: 2, spec: 0, lang: 'Spanish', notes: 'New Family - Needs Welcome Packet', kids: ['MuÃ±oz'] }, // mojibake as Excel saves it
    ],
  },
  {
    code: '01b', area: 'Northside', day: '01-Tues',
    households: [
      { stop: 1, address: '402 Birch Hollow Rd, Carrboro', reg: 2, spec: 0, lang: 'English', notes: 'Leave on porch\r\nDog in yard', kids: ['Turner'] },
      // A floating-point stop number, exactly as Excel stores 2.2.
      { stop: 2.2000000000000002, address: '9 Mill Pond Way, Carrboro', reg: 1, spec: 0, lang: 'Burmese', kids: ['Aung'] },
      // TABLE left this stop number blank.
      { stop: null, address: '615 Heron Ridge Rd, Chapel Hill', reg: 1, spec: 1, diet: '1. Gluten;', lang: 'English', kids: ['Wallace'] },
    ],
  },
  {
    code: '09a', area: 'Pine Knolls', day: '02-Wed',
    households: [
      { stop: 1, address: '33 Cedar Fork Ln, Chapel Hill', reg: 3, spec: 0, lang: 'Dari', kids: ['Ahmadi', 'Ahmadi', 'Ahmadi'] },
      { stop: 2, address: '1207 Old Field Rd, Chapel Hill', reg: 2, spec: 0, lang: 'English', kids: ['Price'] },
    ],
  },
  {
    code: '13b', area: 'Glen Lennox', day: '02-Wed',
    // A route of special-diet bags only, like the real 13b.
    households: [
      { stop: 1, address: '8 Brookstone Cir, Chapel Hill', reg: 0, spec: 3, diet: '1. Nuts;\n2. Canned Foods;', lang: 'Burmese', kids: ['Htoo', 'Htoo'] },
      { stop: 2, address: '8 Brookstone Cir, Apt 2, Chapel Hill', reg: 0, spec: 2, diet: '1. Meat;', lang: 'Chin', kids: ['Lian'] },
    ],
  },
  {
    code: '17a', area: 'Rogers Rd', day: '03-Thurs',
    // An apartment complex: one Delivery Notes cell merged across all four
    // households (the gate code), then an empty merged cell over two more.
    mergedNotes: [{ from: 0, to: 3, text: 'Gate code 4417 - Building C by the pool' }, { from: 4, to: 5, text: '' }],
    households: [
      { stop: 1, address: '300 Meadowlark Ln, C101, Chapel Hill', reg: 2, spec: 0, lang: 'Spanish', kids: ['Lopez', 'Lopez'] },
      { stop: 2, address: '300 Meadowlark Ln, C104, Chapel Hill', reg: 1, spec: 0, lang: 'Spanish', kids: ['Cruz'] },
      { stop: 3, address: '300 Meadowlark Ln, C202, Chapel Hill', reg: 0, spec: 1, diet: '1. Halal;', lang: 'Pashto', kids: ['Safi'] },
      { stop: 4, address: '300 Meadowlark Ln, C210, Chapel Hill', reg: 2, spec: 0, lang: 'English', kids: ['Green'] },
      { stop: 5, address: '41 Fox Run, Chapel Hill', reg: 1, spec: 0, lang: 'Swahili', kids: ['Mwangi'] },
      { stop: 6, address: '43 Fox Run, Chapel Hill', reg: 1, spec: 0, lang: 'English', kids: ['Hale'] },
    ],
  },
  {
    code: '23b', area: 'MLK Blvd', day: '03-Thurs',
    households: [
      { stop: 1, address: '1720 Summit Oak Dr, Chapel Hill', reg: 2, spec: 0, lang: 'Mandarin', kids: ['Chen'] },
      // On this sheet but filed under another route in MASTER (TABLE's data does this).
      { stop: 2, address: '58 Larkspur Ln, Chapel Hill', reg: 1, spec: 0, lang: 'English', kids: ['Ford'], masterRoute: '23a' },
    ],
  },
];

// In MASTER with a blank stop number but on no route sheet (also real).
const MASTER_ONLY = { code: '09a', address: '14 Thistle Ct, Chapel Hill', lang: 'English', kids: ['Moss'] };
const PICKUPS = [{ address: '5 Pickup Pl, Carrboro', lang: 'Spanish', kids: ['Diaz', 'Diaz'] }];

const AREA = Object.fromEntries(ROUTES.map((r) => [r.code, r.area]));
const DAY = { '01-Tues': 'Tuesday', '02-Wed': 'Wednesday', '03-Thurs': 'Thursday' };
const FIRST = ['Ana', 'Sam', 'Lee', 'Maya', 'Omar', 'Rosa', 'Ken', 'Ivy', 'Noor', 'Eli'];
const routeLabel = (code) => `Route ${code}-${AREA[code] || 'Elsewhere'}`;
const total = (hs, k) => hs.reduce((n, h) => n + h[k], 0);

export const MASTER_HEADERS = [
  'Food Location: Drop-off Day', 'Food Location: Delivery Locations Name', 'Stop #', 'Mailing Address', 'Dup Address',
  'Allergies', 'Allergy Count', 'AllergyRollUp', 'First Name', 'Last Name', 'Delivery Notes', 'Program',
  'Household: Primary Language Spoken at Home', 'Food Preferences  NP', 'Food Preferences  FF', 'NeedsLabel', 'PrefLabel',
];
export const ROUTE_HEADERS = ['Delivery', 'Stop #', 'Mailing Address', 'Regular', 'Special', 'Special Diet Notes', 'Language', 'Delivery Notes'];

function masterSheet() {
  const rows = [MASTER_HEADERS];
  let k = 0;
  const add = (day, location, stop, h, program) => {
    const diet = (h.diet || '').replace(/^\d+\.\s*/gm, '').replace(/\n/g, ' ');
    h.kids.forEach((last, i) => {
      rows.push([
        day, location,
        stop === null ? '' : i === 0 ? stop : Math.round((stop + i / 10) * 10) / 10, // children after the first: 1.1, 1.2
        h.address.replace(/^(\d+)\./, '$1.'), i, diet ? 'Yes' : 'No', diet ? 1 : 0, diet,
        FIRST[k++ % FIRST.length], last, h.notes || '', program, h.lang, '', '', h.spec ? 'X' : '', diet,
      ]);
    });
  };
  for (const r of ROUTES) for (const h of r.households) add(r.day, routeLabel(h.masterRoute || r.code), h.stop, h, 'TABLE @ Home');
  add('02-Wed', routeLabel(MASTER_ONLY.code), null, { ...MASTER_ONLY, spec: 0 }, 'TABLE @ Home');
  for (const p of PICKUPS) add('-', 'TABLE Pickup', null, { ...p, spec: 0 }, 'Marketplace Pick Up');
  return rows;
}

function routeSheet(r) {
  const hs = r.households;
  const width = 8;
  const pad = (row) => [...row, ...Array(Math.max(0, width - row.length)).fill('')];
  const rows = [
    pad(['TOTAL: ', total(hs, 'reg') + total(hs, 'spec'), 'REGULAR DIET: ', total(hs, 'reg'), '', 'HOUSEHOLDS: ', hs.length, 'TABLE, Inc.  (919) 555-0100']),
    pad(['', '', 'SPECIAL DIET: ', total(hs, 'spec')]),
    pad([]),
    [...ROUTE_HEADERS],
  ];
  const first = rows.length;
  hs.forEach((h, i) => {
    const merged = (r.mergedNotes || []).find((m) => i >= m.from && i <= m.to);
    const notes = merged ? (i === merged.from ? merged.text : '') : h.notes || '';
    rows.push([i === 0 ? routeLabel(r.code) : '', h.stop ?? '', h.address, h.reg, h.spec, h.diet || '', h.lang, notes]);
  });
  // Footer, as on the real sheets: a QR label in the Special column, then the "Scan here" line.
  rows.push(pad([]), pad(['', '', '', '', `Stops 1-${hs.length}`, 'Map']), pad(['', '', 'Scan here for a route map! Paper copies are in the folder.']));
  const merges = [{ s: { r: first, c: 0 }, e: { r: first + hs.length - 1, c: 0 } }]; // the Delivery label spans the route
  for (const m of r.mergedNotes || []) merges.push({ s: { r: first + m.from, c: 7 }, e: { r: first + m.to, c: 7 } });
  return { rows, merges };
}

function summaryTabs() {
  const all = ROUTES.flatMap((r) => r.households.map((h) => ({ ...h, code: r.code, day: DAY[r.day] })));
  const byRoute = ROUTES.map((r) => [routeLabel(r.code), total(r.households, 'reg') + total(r.households, 'spec'), total(r.households, 'spec'), total(r.households, 'reg'), DAY[r.day]]);
  const langs = {};
  for (const h of all) langs[h.lang] = (langs[h.lang] || 0) + 1;
  return {
    LANGUAGES: [['Dup Address', 0], [], ['Language', 'Households'], ...Object.entries(langs)],
    COUNTS: [['Delivery Location Name', 'TOTAL BAGS', 'SPECIAL DIET BAGS', 'REGULAR BAGS', 'DELIVERY DAY'], ...byRoute],
    ALLCOUNTS: [
      ['Delivery Location Name', 'TOTAL BAGS', 'SPECIAL DIET BAGS', 'REGULAR BAGS', 'DELIVERY DAY', 'GROUP NAME'],
      ...byRoute.map((r) => [...r, r[0].replace(/(\d+)[ab]/, '$1')]),
      ...[['Tuesday', '1-8'], ['Wednesday', '9-16'], ['Thursday', '17-24']].map(([d, span]) => {
        const rs = byRoute.filter((r) => r[4] === d);
        return [`${d} (${span})`, rs.reduce((n, r) => n + r[1], 0), rs.reduce((n, r) => n + r[2], 0), rs.reduce((n, r) => n + r[3], 0), '', ''];
      }),
    ],
    HOUSEHOLDS: [['Delivery Location Name', 'Household Count'], ...ROUTES.map((r) => [routeLabel(r.code), r.households.length]), ['Grand Total', all.length]],
    'SPECIAL DIET': [
      ['Food Location: Drop-off Day', 'Delivery Route', 'Mailing Address', 'AllergyRollUp', 'Food Preferences  NP', 'Food Preferences  FF', 'NP Label', 'FF Label', 'Labels'],
      ...all.filter((h) => h.spec).map((h) => ['', `Route ${h.code}`, h.address, h.diet || '', '', '', '', '', '1 of 1']),
    ],
  };
}

export function makeSample() {
  const sheets = { MASTER: masterSheet() };
  const merges = { MASTER: [] };
  for (const r of ROUTES) {
    const s = routeSheet(r);
    sheets[`Route ${r.code}`] = s.rows;
    merges[`Route ${r.code}`] = s.merges;
  }
  Object.assign(sheets, summaryTabs());

  // What the app should read back, route by route, in sheet order.
  const expected = {
    routes: ROUTES.map((r) => ({
      code: r.code,
      name: routeLabel(r.code),
      day: DAY[r.day],
      households: r.households.length,
      regular: total(r.households, 'reg'),
      special: total(r.households, 'spec'),
      stops: r.households.map((h, i) => {
        const merged = (r.mergedNotes || []).find((m) => i >= m.from && i <= m.to);
        return { address: h.address, bags: h.reg + h.spec, special: h.spec, notes: (merged ? merged.text : h.notes || '').replace(/\r\n?/g, '\n'), lastName: h.masterRoute ? '' : h.kids[0] };
      }),
    })),
    // 1 blank stop number; Thistle Ct and the 23a filing of Larkspur Ln aren't on a sheet; Larkspur on 23b isn't in MASTER under 23b.
    warnings: { 'missing-stop': 1, 'not-on-sheet': 2, 'not-in-master': 1 },
  };
  expected.households = expected.routes.reduce((n, r) => n + r.households, 0);
  expected.bags = expected.routes.reduce((n, r) => n + r.regular + r.special, 0);
  return { sheets, merges, expected };
}

/** The sample as an .xlsx file (bytes), with merged cells, via SheetJS. */
export function sampleWorkbookBytes(XLSX, sample = makeSample()) {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sample.sheets)) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    if (sample.merges[name]?.length) ws['!merges'] = sample.merges[name];
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}
