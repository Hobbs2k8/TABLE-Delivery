// Writes public/table-sample-workbook.xlsx: a made-up week in the exact layout
// of TABLE's "Current Numbers" workbook (MASTER, Route tabs with totals lines
// and merged cells, and the summary tabs). No real families.
//   node scripts/make-sample-workbook.mjs
import * as XLSX from 'xlsx';
import { writeFileSync } from 'node:fs';
import { makeSample, sampleWorkbookBytes } from '../test/fixtures/tableSample.js';

const out = new URL('../public/table-sample-workbook.xlsx', import.meta.url);
const sample = makeSample();
writeFileSync(out, Buffer.from(sampleWorkbookBytes(XLSX, sample)));
console.log(`Wrote public/table-sample-workbook.xlsx: ${sample.expected.routes.length} routes, ${sample.expected.households} households, ${sample.expected.bags} bags`);
