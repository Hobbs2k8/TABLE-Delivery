// Loading this week's file: read it in the browser, match its columns (TABLE's
// workbook and remembered layouts skip that), group households, then save the
// parsed week to this browser so the app reopens on it.

import { state, recompute, persistWeek } from '../state.js';
import { readRouteFile } from '../lib/parse.js';
import { detectColumns, headerSignature, mappingFits, rowsToStops } from '../lib/columns.js';
import { addressKey } from '../lib/address.js';
import { cachedPoints } from '../services/geocode.js';
import { getSetting, setSetting } from '../store/db.js';
import { saveWeek as saveAddressList } from './addressList.js';
import { toast } from './dom.js';

export const ACCEPT = '.xlsx,.xls,.xlsm,.ods,.csv,text/csv';

/** Read a dropped or chosen file. Shows Match columns when the layout is new. */
export async function loadFile(file, app) {
  app.setStatus(`Reading ${file.name}…`);
  try {
    const read = await readRouteFile(file);
    if (!read.rows.length) throw new Error('No rows under the headings. Check the export.');
    // Nothing about the current week changes until the new file's columns are settled.
    state.pending = { fileName: file.name, uploadedAt: new Date().toISOString(), format: read.format || '', warnings: read.warnings || [] };
    state.headers = read.headers;
    state.rows = read.rows;
    if (read.mapping) {
      state.mapping = read.mapping;
      await loadStops(app);
      return;
    }
    const saved = (await getSetting('mappings', {}).catch(() => ({}))) || {};
    const remembered = saved[headerSignature(read.headers)];
    if (remembered && mappingFits(remembered, read.headers)) {
      state.mapping = remembered;
      await loadStops(app);
    } else {
      state.mapping = detectColumns(read.headers);
      app.setStatus('');
      app.show('columns');
    }
  } catch (e) {
    app.setStatus('');
    toast(`Couldn't read ${file.name}: ${e.message || e}`);
  }
}

/** Rows -> households with the current mapping; then save and open This week. */
export async function loadStops(app) {
  if (state.pending) {
    Object.assign(state, state.pending);
    state.pending = null;
  }
  const { stops, skipped, pickups, hasRoutes } = rowsToStops(state.rows, state.mapping);
  state.baseStops = stops.map((s) => ({ ...s, key: addressKey(s) }));
  state.skipped = skipped;
  state.pickups = pickups;
  state.fileHasRoutes = hasRoutes;
  state.assignments = new Map();
  state.routesMadeAt = null;
  state.selected = new Set();
  state.panelRoute = null;
  state.warnings = [
    ...state.warnings,
    ...skipped.map((r) => ({ kind: 'skipped', route: '', text: `Row ${r.rowNumber}: ${r.reason}, left out` })),
  ];
  state.rows = []; // the raw rows aren't needed any more
  state.lookups = await cachedPoints(state.baseStops).catch(() => new Map()); // points this browser already found (no network)
  recompute();
  persistWeek();
  await saveAddressList(); // new doors go on the address list (only once it's started)
  setSetting('lastUpload', { fileName: state.fileName, routes: state.routes.length, stops: stops.length, at: state.uploadedAt }).catch(() => {});
  app.setStatus('');
  app.show('week');
}

/** Remember a column mapping for files with the same headers. */
export async function rememberMapping() {
  const saved = (await getSetting('mappings', {}).catch(() => ({}))) || {};
  saved[headerSignature(state.headers)] = state.mapping;
  await setSetting('mappings', saved).catch(() => {});
}
