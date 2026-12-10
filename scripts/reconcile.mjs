// Reconcile a real TABLE workbook with what the app expects (docs/INPUT-FORMAT.md).
// Runs on this computer only and prints counts, tab names and column headings:
// no family names or addresses.
//
//   node scripts/reconcile.mjs "2026_Current Numbers 11.9.xlsx"
//
// It checks, for every route tab: the tab's own totals line, the HOUSEHOLDS and
// ALLCOUNTS tabs, and what the app actually read, all agree. Exit code 1 if
// anything the app depends on is missing or doesn't add up.

import * as XLSX from 'xlsx';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { readRouteFile } from '../src/lib/parse.js';
import { rowsToStops, detectColumns, FIELDS } from '../src/lib/columns.js';
import { buildRoutes } from '../src/lib/routes.js';
import { routeSheetNames, looksLikeRouteSheet, routeCode } from '../src/lib/tableWorkbook.js';
import { MASTER_HEADERS, ROUTE_HEADERS } from '../test/fixtures/tableSample.js';

const path = process.argv[2];
if (!path) {
  console.error('Usage: node scripts/reconcile.mjs "<workbook.xlsx>"');
  process.exit(2);
}
const buf = readFileSync(path);
const wb = XLSX.read(buf);
const matrix = (n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' });
const problems = [];
const ok = (cond, good, bad) => {
  console.log(`  ${cond ? '✓' : '✗'} ${cond ? good : bad}`);
  if (!cond) problems.push(bad);
};
const list = (xs) => (xs.length ? xs.join(', ') : 'none');

console.log(`Reconciling ${basename(path)}\n`);

// ---- 1. Tabs ----
console.log('Tabs');
const SUMMARY = ['LANGUAGES', 'COUNTS', 'ALLCOUNTS', 'HOUSEHOLDS', 'SPECIAL DIET'];
const routeTabs = wb.SheetNames.filter((n) => !/^master$/i.test(n) && (routeSheetNames([n]).length || looksLikeRouteSheet(matrix(n))));
const master = wb.SheetNames.find((n) => /^master$/i.test(n.trim()));
ok(master, 'MASTER tab present', 'No MASTER tab (days fall back to route numbers; no last names for search)');
ok(routeTabs.length, `${routeTabs.length} route tabs (${routeTabs[0]} … ${routeTabs.at(-1)})`, 'No route tabs: the app would read MASTER only (bags estimated one per child)');
const other = wb.SheetNames.filter((n) => n !== master && !routeTabs.includes(n));
console.log(`  · Summary tabs used only for this check, not by the app: ${list(other.filter((n) => SUMMARY.includes(n)))}`);
const unknown = other.filter((n) => !SUMMARY.includes(n));
if (unknown.length) console.log(`  · Tabs the app doesn't know (ignored): ${list(unknown)}`);

// ---- 2. Columns ----
console.log('\nColumns');
if (master) {
  const headers = matrix(master)[0].map((h) => String(h).trim()).filter(Boolean);
  const mapping = detectColumns(headers);
  const used = Object.entries(mapping).filter(([, h]) => h);
  const missing = MASTER_HEADERS.filter((h) => !headers.includes(h));
  const added = headers.filter((h) => !MASTER_HEADERS.includes(h));
  ok(!missing.length, `MASTER has all ${MASTER_HEADERS.length} expected headings`, `MASTER is missing: ${list(missing)}`);
  if (added.length) console.log(`  · MASTER has new headings (ignored unless they match a field): ${list(added)}`);
  const label = Object.fromEntries(FIELDS.map((f) => [f.key, f.label]));
  console.log(`  · MASTER columns the app uses: ${used.map(([k, h]) => `${label[k] || k} ← "${h}"`).join('; ')}`);
  for (const need of ['route', 'street', 'day']) ok(mapping[need], `MASTER ${need} column found`, `MASTER has no ${need} column the app recognises`);
}
const headingSets = new Map();
for (const n of routeTabs) {
  const m = matrix(n);
  const hi = m.findIndex((r) => r.some((c) => /address/i.test(String(c))) && r.some((c) => /^stop/i.test(String(c).trim())));
  const key = hi < 0 ? '(no heading row found)' : `row ${hi + 1}: ${m[hi].map((c) => String(c).trim()).filter(Boolean).join(' | ')}`;
  headingSets.set(key, [...(headingSets.get(key) || []), n]);
}
const expectedHeading = `row 4: ${ROUTE_HEADERS.join(' | ')}`;
for (const [key, tabs] of headingSets) {
  ok(key === expectedHeading, `${tabs.length} route tabs have the expected headings (${key})`, `${tabs.length} route tab(s) have different headings (${key}): ${list(tabs)}`);
}

// ---- 3. Read it the way the app does ----
const read = await readRouteFile(new File([buf], basename(path)));
const { stops } = rowsToStops(read.rows, read.mapping || detectColumns(read.headers));
const routes = buildRoutes(stops);
const byCode = new Map(routes.map((r) => [routeCode(r.name), r]));

console.log('\nRoute by route: tab totals line · HOUSEHOLDS tab · ALLCOUNTS tab · what the app read');
const table = (name) => (wb.SheetNames.includes(name) ? matrix(name) : []);
const households = new Map(table('HOUSEHOLDS').slice(1).filter((r) => /route/i.test(r[0])).map((r) => [routeCode(r[0]), Number(r[1])]));
const allcounts = new Map(table('ALLCOUNTS').slice(1).filter((r) => /^route/i.test(r[0])).map((r) => [routeCode(r[0]), { bags: Number(r[1]), special: Number(r[2]), regular: Number(r[3]), day: r[4] }]));
const sheetLine = (n) => {
  const out = {};
  for (const r of matrix(n).slice(0, 4)) r.forEach((c, i) => {
    const t = String(c).trim();
    const next = r.slice(i + 1).find((v) => String(v).trim() !== '');
    if (/^total\b/i.test(t)) out.bags = Number(next);
    if (/^households/i.test(t)) out.households = Number(next);
    if (/^special diet/i.test(t)) out.special = Number(next);
  });
  return out;
};
let agree = 0;
const off = [];
for (const n of routeTabs) {
  const code = routeCode(n);
  const app = byCode.get(code) || { households: 0, bags: 0, special: 0, day: '' };
  const line = sheetLine(n);
  const ac = allcounts.get(code);
  const checks = [
    ['households', line.households, households.get(code), app.households],
    ['bags', line.bags, ac?.bags, app.bags],
    ['special bags', line.special, ac?.special, app.special],
  ];
  const bad = checks.filter(([, ...vals]) => new Set(vals.filter((v) => v !== undefined && !Number.isNaN(v))).size > 1);
  if (ac?.day && app.day && ac.day !== app.day) bad.push(['day', ac.day, '', app.day]);
  if (bad.length) off.push(`${n}: ${bad.map(([k, a, b, c]) => `${k} sheet ${a ?? '-'} / summary ${b ?? '-'} / app ${c}`).join('; ')}`);
  else agree++;
}
ok(!off.length, `all ${agree} route tabs agree on households, bags, special bags and day`, `${off.length} route tab(s) disagree`);
off.forEach((o) => console.log(`      ${o}`));
const appRoutesNotOnTabs = routes.filter((r) => !routeTabs.some((n) => routeCode(n) === routeCode(r.name)));
if (read.format === 'table-workbook') ok(!appRoutesNotOnTabs.length, 'no routes read that are not on a route tab', `routes read with no tab: ${list(appRoutesNotOnTabs.map((r) => r.name))}`);

// ---- 4. Totals ----
console.log('\nWeek totals');
const total = { households: routes.reduce((n, r) => n + r.households, 0), bags: routes.reduce((n, r) => n + r.bags, 0) };
const grand = table('HOUSEHOLDS').find((r) => /grand total/i.test(r[0]))?.[1];
console.log(`  · App: ${routes.length} routes, ${total.households} households, ${total.bags} bags`);
if (grand !== undefined) ok(Number(grand) === total.households, `HOUSEHOLDS tab grand total ${grand} matches`, `HOUSEHOLDS tab grand total ${grand}, app read ${total.households}`);
for (const r of table('ALLCOUNTS').filter((r) => /^(tues|wednes|thurs)day/i.test(r[0]))) {
  const day = String(r[0]).split(' ')[0];
  const got = routes.filter((x) => x.day === day).reduce((n, x) => n + x.bags, 0);
  ok(Number(r[1]) === got, `${r[0]}: ${r[1]} bags matches`, `${r[0]}: ALLCOUNTS says ${r[1]} bags, app read ${got}`);
}

// ---- 5. Warnings the coordinator will see ----
console.log('\nWarnings the app shows for this file (details are in the app, not printed here)');
const kinds = {};
for (const w of read.warnings) kinds[w.kind] = (kinds[w.kind] || 0) + 1;
const explain = {
  'missing-stop': 'route tabs with blank stop numbers (kept in sheet order)',
  'not-on-sheet': 'MASTER households not on any route tab (left out, as on paper)',
  'not-in-master': 'route-tab households not in MASTER under that route',
  totals: "route tabs whose totals line doesn't match their rows",
  unreadable: "route tabs that couldn't be read",
  'no-bags': 'route tabs with households missing bag counts',
  'no-day': 'routes with no delivery day',
  'master-only': 'read from MASTER only',
  skipped: 'rows left out',
};
if (!read.warnings.length) console.log('  · none');
for (const [k, n] of Object.entries(kinds)) console.log(`  · ${n} ${explain[k] || k}`);
for (const k of ['totals', 'unreadable', 'no-bags', 'no-day', 'master-only']) if (kinds[k]) problems.push(`${kinds[k]} ${explain[k]}`);
const noted = stops.filter((s) => s.notes).length;
console.log(`  · ${noted} of ${stops.length} households carry a delivery note (merged note cells included)`);

console.log(problems.length ? `\n${problems.length} thing(s) to look at before trusting this file.` : '\nEverything the app depends on is present and adds up.');
process.exit(problems.length ? 1 : 0);
