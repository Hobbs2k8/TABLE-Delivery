// Spot-check a real weekly workbook against TABLE's own route sheets.
//   node scripts/spot-check.mjs "2026_Current Numbers 11.9.xlsx" "Route 01a,Route 13b,Route 23b"
// Reads the file the way the app does, then compares each named route sheet
// row by row: stop count, order (street), regular/special bags, diet notes.
// Prints counts and mismatches only. The workbook is never copied or sent anywhere.

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import * as XLSX from 'xlsx';
import { readRouteFile } from '../src/lib/parse.js';
import { rowsToStops, detectColumns } from '../src/lib/columns.js';
import { resolveStops } from '../src/lib/complexes.js';
import { buildRoutes } from '../src/lib/routes.js';
import { cleanText } from '../src/lib/address.js';
import { readRouteSheet, routeCode } from '../src/lib/tableWorkbook.js';

const path = process.argv[2] || '2026_Current Numbers 11.9.xlsx';
const want = (process.argv[3] || 'Route 01a,Route 13b,Route 23b').split(',').map((s) => s.trim());
const buf = readFileSync(path);

const file = new File([buf], basename(path));
const read = await readRouteFile(file);
const parsed = rowsToStops(read.rows, read.mapping || detectColumns(read.headers));
const routes = buildRoutes(resolveStops(parsed.stops, {}));
const bags = routes.reduce((n, r) => n + r.bags, 0);
console.log(`Read as: ${read.format || 'single sheet'} · ${routes.length} routes · ${parsed.stops.length} households · ${bags} bags · ${read.warnings.length} warnings`);
for (const d of ['Tuesday', 'Wednesday', 'Thursday']) {
  const rs = routes.filter((r) => r.day === d);
  console.log(`  ${d}: ${rs.length} routes, ${rs.reduce((n, r) => n + r.households, 0)} households, ${rs.reduce((n, r) => n + r.bags, 0)} bags`);
}

const wb = XLSX.read(buf);
let failed = 0;
for (const name of want) {
  const sheet = readRouteSheet(XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' }), name);
  const r = routes.find((x) => routeCode(x.name) === routeCode(name));
  if (!r) {
    console.log(`${name}: not found in the app's routes`);
    failed++;
    continue;
  }
  const problems = [];
  if (r.stops.length !== sheet.stops.length) problems.push(`stop count ${r.stops.length} ≠ sheet ${sheet.stops.length}`);
  sheet.stops.forEach((row, i) => {
    const s = r.stops[i];
    if (!s) return;
    // Same door: the sheet's address contains the app's street and unit.
    const flat = (t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
    const p = [];
    if (!flat(row.address).startsWith(flat(s.street)) || (s.unit && !flat(row.address).includes(flat(s.unit)))) p.push('street/order');
    if (s.bags - s.special !== row.regular) p.push(`regular ${s.bags - s.special}≠${row.regular}`);
    if (s.special !== row.special) p.push(`special ${s.special}≠${row.special}`);
    if ((s.dietNotes || []).join('\n') !== row.diet) p.push('diet notes');
    if (p.length) problems.push(`stop ${i + 1}: ${p.join(', ')}`);
  });
  const sb = sheet.stops.reduce((n, x) => n + x.regular + x.special, 0);
  console.log(`${name}: ${sheet.stops.length} stops, ${sb} bags on the sheet → ${problems.length ? 'MISMATCH\n   ' + problems.join('\n   ') : 'all match (count, order, regular, special, diet notes)'}`);
  if (problems.length) failed++;
}
if (read.warnings.length) {
  const byKind = read.warnings.reduce((m, w) => ((m[w.kind] = (m[w.kind] || 0) + 1), m), {});
  console.log('Warnings by kind:', byKind);
}
process.exit(failed ? 1 : 0);
