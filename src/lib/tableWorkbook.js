// TABLE's "Current Numbers" workbook: a MASTER sheet (one row per child) and
// one sheet per route ("Route 01a" ... "Route 24b") laid out the way TABLE
// prints it: Delivery | Stop # | Mailing Address | Regular | Special |
// Special Diet Notes | Language | Delivery Notes, with totals above.
//
// When the route sheets are there they are the stop list, because that's what
// drivers get today: their stop order, bag counts and diet notes are used as
// they are. MASTER adds the delivery day and family last names (for search),
// and anything that doesn't line up becomes a warning.
//
// Pure functions: pass in the sheets as 2D arrays. Tested in test/tableWorkbook.test.js.

import { cleanText, parseFullAddress, splitUnit, normalizeUnit, addressKey, secondFamilyMark } from './address.js';
import { matrixToRows, detectColumns, rowsToStops, dayInfo } from './columns.js';

const ROUTE_SHEET_RE = /^route\s*\d+[a-z]?$/i;

/** Columns of the rows this module hands to rowsToStops (one row per household). */
export const TABLE_HEADERS = ['Route', 'Day', 'Stop #', 'Mailing Address', 'Bags', 'Special', 'Special Diet Notes', 'Language', 'Delivery Notes', 'Last Name', 'Household #'];
export const TABLE_MAPPING = {
  route: 'Route', day: 'Day', stop: 'Stop #', street: 'Mailing Address', bags: 'Bags', special: 'Special',
  diet: 'Special Diet Notes', language: 'Language', notes: 'Delivery Notes', lastName: 'Last Name',
  household: 'Household #', // every route-sheet row is its own household, even at the same door
};

export const routeSheetNames = (names) => names.filter((n) => ROUTE_SHEET_RE.test(String(n).trim()));

/** "Route 13b-Glen Lennox" or "Route 13b" -> "13b". */
export const routeCode = (name) => String(name ?? '').match(/(\d+[a-z]?)/i)?.[1]?.toLowerCase() ?? '';

/** TABLE's day groups: routes 1-8 Tuesday, 9-16 Wednesday, 17-24 Thursday. */
export function dayForRouteNumber(code) {
  const n = parseInt(code, 10);
  if (!Number.isFinite(n)) return '';
  if (n <= 8) return 'Tuesday';
  if (n <= 16) return 'Wednesday';
  if (n <= 24) return 'Thursday';
  return '';
}

const num = (v) => {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : null;
};

/** The same door key rowsToStops uses, so MASTER and route sheets can be matched. */
function doorOf(address) {
  const p = parseFullAddress(cleanText(address));
  const split = splitUnit(p.street);
  const unit = split.unit || p.unit;
  const mark = secondFamilyMark(split.street);
  return `${addressKey({ street: split.street, city: p.city, zip: p.zip })}#${normalizeUnit(unit)}${mark ? `~${mark}` : ''}`;
}

/**
 * Read one route sheet. Returns { route, stops: [{ stop, address, regular, special, diet, language, notes, row }], missingStop }.
 * Stops are in the sheet's order. Blank stop numbers are counted, not guessed.
 */
export function readRouteSheet(matrix, sheetName) {
  const hi = matrix.findIndex((r) => (r || []).some((c) => /^stop\s*#?$/i.test(cleanText(c))) && (r || []).some((c) => /mailing address/i.test(cleanText(c))));
  if (hi < 0) return { route: sheetName, stops: [], missingStop: 0 };
  const head = matrix[hi].map((c) => cleanText(c).toLowerCase());
  const col = (re) => head.findIndex((h) => re.test(h));
  const c = {
    route: col(/^delivery$/), stop: col(/^stop/), addr: col(/mailing address/), reg: col(/^regular/), spec: col(/^special$/),
    diet: col(/diet notes/), lang: col(/language/), notes: col(/delivery notes/),
  };
  let route = '';
  let missingStop = 0;
  const stops = [];
  for (let i = hi + 1; i < matrix.length; i++) {
    const r = matrix[i] || [];
    if (c.route >= 0 && cleanText(r[c.route])) route ||= cleanText(r[c.route]);
    const address = cleanText(r[c.addr]);
    const regular = num(r[c.reg]);
    const special = num(r[c.spec]);
    // Footer lines ("Scan here for a route map!") have no bag counts.
    if (!address || (regular === null && special === null)) continue;
    const stop = num(r[c.stop]);
    if (stop === null) missingStop++;
    stops.push({
      stop: stop === null ? null : Math.round(stop * 100) / 100, // 2.2000000000000002 -> 2.2
      address,
      regular: regular ?? 0,
      special: special ?? 0,
      diet: c.diet >= 0 ? cleanText(r[c.diet]) : '',
      language: c.lang >= 0 ? cleanText(r[c.lang]) : '',
      notes: c.notes >= 0 ? cleanText(r[c.notes]) : '',
      row: i + 1,
    });
  }
  return { route: route || sheetName, stops, missingStop };
}

/**
 * Turn TABLE's workbook into one row per household plus warnings.
 * sheets: { [sheetName]: matrix }. Returns null when there are no route sheets
 * (then the caller reads MASTER or the best sheet as before).
 */
export function readTableWorkbook(sheets) {
  const names = routeSheetNames(Object.keys(sheets));
  if (!names.length) return null;
  const warnings = [];

  // MASTER: days and last names per route + door.
  const masterName = Object.keys(sheets).find((n) => /^master$/i.test(n.trim()));
  const fromMaster = new Map(); // `${code}|${door}` -> { day, lastName, address, route }
  const masterDay = new Map(); // code -> day label
  if (masterName) {
    const { headers, rows } = matrixToRows(sheets[masterName]);
    const parsed = rowsToStops(rows, detectColumns(headers));
    for (const s of parsed.stops) {
      const code = routeCode(s.route);
      if (!code) continue;
      fromMaster.set(`${code}|${s.door}`, s);
      if (s.day && !masterDay.has(code)) masterDay.set(code, s.day);
    }
  }

  const rows = [];
  const onSheets = new Set();
  for (const name of names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    const sheet = readRouteSheet(sheets[name], name);
    const code = routeCode(sheet.route) || routeCode(name);
    const day = masterDay.get(code) || dayForRouteNumber(code);
    if (sheet.missingStop) {
      warnings.push({ kind: 'missing-stop', route: code, text: `${name}: ${sheet.missingStop} ${sheet.missingStop === 1 ? 'stop has' : 'stops have'} no stop number (kept in sheet order)` });
    }
    sheet.stops.forEach((s, i) => {
      const door = doorOf(s.address);
      onSheets.add(`${code}|${door}`);
      const m = fromMaster.get(`${code}|${door}`);
      if (masterName && !m) warnings.push({ kind: 'not-in-master', route: code, text: `${name} stop ${s.stop ?? i + 1}: ${s.address} is not in MASTER` });
      rows.push({
        Route: sheet.route,
        Day: day,
        'Stop #': String(i + 1), // the sheet's order, even where its number is blank
        'Mailing Address': s.address,
        Bags: String(s.regular + s.special),
        Special: String(s.special),
        'Special Diet Notes': s.diet,
        Language: s.language,
        'Delivery Notes': s.notes,
        'Last Name': m?.lastName || '',
        'Household #': `${code}-${i + 1}`,
      });
    });
  }

  for (const [k, s] of fromMaster) {
    if (onSheets.has(k)) continue;
    const where = s.order == null ? 'no stop number, ' : '';
    warnings.push({ kind: 'not-on-sheet', route: routeCode(s.route), text: `MASTER route ${routeCode(s.route)}: ${s.street}${s.unit ? `, ${s.unit}` : ''} (${where}not on the route sheet, left out)` });
  }

  return { headers: TABLE_HEADERS, rows, mapping: TABLE_MAPPING, warnings, format: 'table-workbook', dayOf: (code) => masterDay.get(code) || dayForRouteNumber(code) };
}

export { dayInfo };
