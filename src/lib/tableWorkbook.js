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

// "Route 01a", "Route 1A", "Route 01a-Northside", "ROUTE 13B".
const ROUTE_SHEET_RE = /^route\s*\d+[a-z]?\b/i;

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

const isStopHead = (c) => /^stop\s*(#|no\.?|number)?$/i.test(c);
const isAddrHead = (c) => /address/i.test(c);

/** The heading row of a route sheet (Stop # and an address column), or -1. */
function headerRow(matrix) {
  return matrix.findIndex((r) => {
    const cells = (r || []).map((c) => cleanText(c));
    return cells.some(isStopHead) && cells.some(isAddrHead);
  });
}

/** Does this sheet look like one of TABLE's route sheets (whatever its tab is called)? */
export function looksLikeRouteSheet(matrix) {
  const hi = headerRow(matrix || []);
  return hi >= 0 && matrix[hi].some((c) => /^reg(ular)?\b/i.test(cleanText(c)));
}

/**
 * The totals TABLE types above the headings: "TOTAL:", "REGULAR DIET:",
 * "SPECIAL DIET:", "HOUSEHOLDS:", each followed by its number.
 */
function sheetTotals(matrix, hi) {
  const out = {};
  const labels = { total: /^total\b/i, regular: /^regular diet/i, special: /^special diet/i, households: /^households/i };
  for (const r of matrix.slice(0, hi)) {
    (r || []).forEach((c, i) => {
      const text = cleanText(c);
      for (const [k, re] of Object.entries(labels)) {
        if (!re.test(text) || k in out) continue;
        const n = (r.slice(i + 1).find((v) => cleanText(v) !== '') ?? '');
        if (num(n) !== null) out[k] = num(n);
      }
    });
  }
  return out;
}

/**
 * Excel merged cells only hold their value in the top-left cell. TABLE merges
 * the Delivery Notes cell across every household at a complex ("gate code
 * 1234"), so copy text columns down the merge so each household keeps it.
 * Bag columns are never copied (that would double-count).
 */
function fillMerges(matrix, merges, cols) {
  if (!merges?.length) return matrix;
  const out = matrix.map((r) => [...(r || [])]);
  for (const m of merges) {
    for (let c = m.s.c; c <= m.e.c; c++) {
      if (!cols.includes(c)) continue;
      const v = out[m.s.r]?.[c];
      for (let r = m.s.r + 1; r <= m.e.r; r++) if (out[r] && cleanText(out[r][c]) === '') out[r][c] = v;
    }
  }
  return out;
}

/**
 * Read one route sheet. Returns { route, stops: [{ stop, address, regular, special, diet, language, notes, row }],
 * missingStop, noBags: [stop rows with an address but no bag counts], totals, problem }.
 * Stops are in the sheet's order. Blank stop numbers are counted, not guessed.
 * `merges` is the sheet's merged-cell list (SheetJS `ws['!merges']`), if any.
 */
export function readRouteSheet(matrix, sheetName, merges = []) {
  const hi = headerRow(matrix);
  if (hi < 0) return { route: sheetName, stops: [], missingStop: 0, noBags: [], totals: {}, problem: 'no Stop # / Mailing Address headings found' };
  const head = matrix[hi].map((c) => cleanText(c).toLowerCase());
  const col = (re, not) => head.findIndex((h) => re.test(h) && !(not && not.test(h)));
  const c = {
    route: col(/^(delivery|route)$/), stop: head.findIndex(isStopHead), addr: head.findIndex(isAddrHead),
    reg: col(/^reg(ular)?\b/), spec: col(/^spec(ial)?\b/, /note/),
    diet: col(/diet\s*notes|special\s*diet\s*note/), lang: col(/language/), notes: col(/delivery\s*notes|^notes$/),
  };
  const lacking = [c.reg < 0 && 'Regular', c.spec < 0 && 'Special'].filter(Boolean);
  const problem = lacking.length ? `no ${lacking.join(' or ')} bag column found` : '';
  matrix = fillMerges(matrix, merges, [c.route, c.diet, c.lang, c.notes].filter((i) => i >= 0));
  let route = '';
  let missingStop = 0;
  const stops = [];
  const noBags = [];
  for (let i = hi + 1; i < matrix.length; i++) {
    const r = matrix[i] || [];
    if (c.route >= 0 && cleanText(r[c.route])) route ||= cleanText(r[c.route]);
    const address = cleanText(r[c.addr]);
    const regular = c.reg >= 0 ? num(r[c.reg]) : null;
    const special = c.spec >= 0 ? num(r[c.spec]) : null;
    const stop = num(r[c.stop]);
    if (!address) continue;
    if (regular === null && special === null) {
      // Footer lines ("Scan here for a route map!") have no bag counts and no stop
      // number. A row with a stop number or a street number is a household whose
      // bags weren't filled in: keep it (0 bags) and say so rather than drop it.
      if (stop === null && !/^\d/.test(address)) continue;
      noBags.push(i + 1);
    }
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
  return { route: route || sheetName, stops, missingStop, noBags, totals: sheetTotals(matrix, hi), problem };
}

/** Compare a sheet's own totals line with what was read from its rows. */
export function totalsMismatch(sheet) {
  const t = sheet.totals || {};
  const got = {
    households: sheet.stops.length,
    regular: sheet.stops.reduce((n, s) => n + s.regular, 0),
    special: sheet.stops.reduce((n, s) => n + s.special, 0),
  };
  got.total = got.regular + got.special;
  const label = { households: 'households', total: 'bags', regular: 'regular bags', special: 'special bags' };
  return Object.keys(label)
    .filter((k) => k in t && t[k] !== got[k])
    .map((k) => `${label[k]}: sheet says ${t[k]}, read ${got[k]}`);
}

/**
 * Turn TABLE's workbook into one row per household plus warnings.
 * sheets: { [sheetName]: matrix }. Returns null when there are no route sheets
 * (then the caller reads MASTER or the best sheet as before).
 */
export function readTableWorkbook(sheets, merges = {}) {
  const isMaster = (n) => /^master$/i.test(String(n).trim());
  const names = Object.keys(sheets).filter((n) => !isMaster(n) && (routeSheetNames([n]).length || looksLikeRouteSheet(sheets[n])));
  if (!names.length) return null;
  const warnings = [];

  // MASTER: days and last names per route + door.
  const masterName = Object.keys(sheets).find(isMaster);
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
    const sheet = readRouteSheet(sheets[name], name, merges[name]);
    const code = routeCode(sheet.route) || routeCode(name);
    const day = masterDay.get(code) || dayForRouteNumber(code);
    if (sheet.problem) {
      const text = sheet.stops.length ? `${name}: ${sheet.problem}; its bag counts can't be trusted` : `${name}: ${sheet.problem}, so its stops were not read`;
      warnings.push({ kind: 'unreadable', route: code, text });
    }
    if (!day && sheet.stops.length) warnings.push({ kind: 'no-day', route: code, text: `${name}: no delivery day (not in MASTER, and not route 1-24)` });
    if (sheet.noBags.length && !sheet.problem) warnings.push({ kind: 'no-bags', route: code, text: `${name}: ${sheet.noBags.length === 1 ? `row ${sheet.noBags[0]} has` : `rows ${sheet.noBags.join(', ')} have`} no bag counts (kept with 0 bags)` });
    const off = sheet.problem ? [] : totalsMismatch(sheet);
    if (off.length) warnings.push({ kind: 'totals', route: code, text: `${name}: totals line doesn't match its rows (${off.join('; ')})` });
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
