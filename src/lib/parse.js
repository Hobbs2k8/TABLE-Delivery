// Read an uploaded CSV or Excel file into { headers, rows }. Runs entirely in
// the browser; the file never leaves this computer.

import Papa from 'papaparse';
import { matrixToRows, detectColumns } from './columns.js';
import { readTableWorkbook, routeSheetNames, looksLikeRouteSheet } from './tableWorkbook.js';

/** Excel often saves CSVs as Windows-1252, not UTF-8: try UTF-8 strictly, then fall back. */
async function readText(file) {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

const goodness = ({ headers, rows }) => {
  const m = detectColumns(headers);
  return (m.route && m.street ? 1000 : 0) + Object.values(m).filter(Boolean).length * 10 + Math.min(rows.length, 9);
};

export async function readRouteFile(file) {
  const name = file.name.toLowerCase();

  if (name.endsWith('.csv') || name.endsWith('.txt') || file.type === 'text/csv') {
    const { data } = Papa.parse(await readText(file), { skipEmptyLines: false });
    // One of TABLE's route sheets saved as CSV: read it the same way as in the workbook.
    if (looksLikeRouteSheet(data)) {
      const table = readTableWorkbook({ [file.name.replace(/\.[^.]+$/, '')]: data });
      if (table?.rows.length) return table;
    }
    return { ...matrixToRows(data), warnings: [] };
  }

  if (/\.(xlsx|xlsm|xlsb|xls|ods)$/.test(name)) {
    const XLSX = await import('xlsx'); // loaded only when needed
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const matrixOf = (n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' });

    // TABLE's Current Numbers workbook: the per-route sheets are the stop list.
    // (Tabs are found by name, "Route 01a", or by their Stop # / Mailing Address / Regular headings.)
    const sheets = {};
    const merges = {};
    for (const n of wb.SheetNames) {
      const m = matrixOf(n);
      if (/^master$/i.test(n.trim()) || routeSheetNames([n]).length || looksLikeRouteSheet(m)) {
        sheets[n] = m;
        merges[n] = wb.Sheets[n]['!merges'] || [];
      }
    }
    if (Object.keys(sheets).some((n) => !/^master$/i.test(n.trim()))) {
      const table = readTableWorkbook(sheets, merges);
      if (table?.rows.length) return table;
    }

    // Use the sheet that looks most like a route list.
    let best = null;
    for (const sheetName of wb.SheetNames) {
      const matrix = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: false, defval: '' });
      const parsed = matrixToRows(matrix);
      if (!best || goodness(parsed) > goodness(best)) best = { ...parsed, sheetName, warnings: [] };
    }
    if (best) {
      // TABLE's workbook without its route tabs: MASTER has no bag columns, so bags are one per child row.
      if (/^master$/i.test(String(best.sheetName).trim())) {
        best.warnings.push({ kind: 'master-only', route: '', text: 'Only the MASTER tab was found (no "Route 01a"... tabs): bag counts are one per child row, not the route sheets\' counts, and stop order comes from MASTER' });
      }
      return best;
    }
  }

  throw new Error("We can't read this kind of file. In Excel, choose File → Save As → Excel Workbook (.xlsx) or CSV, then upload that.");
}
