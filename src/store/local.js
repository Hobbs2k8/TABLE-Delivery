// Everything the app keeps between visits that isn't a building pin:
// this week's parsed file, drivers, their usual routes, this week's
// assignments, and small UI preferences. One module, so a shared backend can
// replace it later: keep the function names and swap the bodies.
//
// localStorage, in this browser only. Keys are versioned ("table.v1.*") and
// every read is safe: a missing, damaged or older value gives the fallback.
// Building pins, complexes and the address list stay in IndexedDB (store/db.js).

// The demo build (vite --mode demo) keeps its own keys, so it never touches a real coordinator's data.
const PREFIX = import.meta.env.MODE === 'demo' ? 'table-demo.v1.' : 'table.v1.';
export const KEYS = {
  week: 'week', // { fileName, uploadedAt, format, mapping, baseStops, skipped, pickups, fileHasRoutes, warnings, assignments, routesMadeAt }
  drivers: 'drivers', // [{ id, name, phone, notes, usualRoutes: ['01a'], usualDays: ['Tuesday'] }]
  assign: 'assign', // { weekId, byRoute: { routeId: driverId | null } }
  ui: 'ui', // { day }
  families: 'families', // { flagWeeks, list: [activated family, see lib/newFamilies.js] }
};

const listeners = new Set();
/** Called after every successful save (for the "Saved" indicator). */
export const onSaved = (fn) => listeners.add(fn);

function storage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // blocked (some private windows)
  }
}

export function load(key, fallback) {
  const s = storage();
  if (!s) return fallback;
  try {
    const raw = s.getItem(PREFIX + key);
    if (raw == null) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && 'value' in parsed ? parsed.value : fallback;
  } catch {
    return fallback;
  }
}

/** Returns true when saved. A full or blocked storage returns false (the app keeps working in memory). */
export function save(key, value) {
  const s = storage();
  if (!s) return false;
  try {
    s.setItem(PREFIX + key, JSON.stringify({ value, savedAt: new Date().toISOString() }));
    listeners.forEach((fn) => fn(key));
    return true;
  } catch {
    return false;
  }
}

export function remove(key) {
  storage()?.removeItem(PREFIX + key);
}

/** Every key this app owns (all versions), so "Clear all data" leaves nothing behind. */
export function clearAll() {
  const s = storage();
  if (!s) return;
  const keys = [];
  for (let i = 0; i < s.length; i++) keys.push(s.key(i));
  const mine = import.meta.env.MODE === 'demo' ? /^table-demo\.v\d+\./ : /^table\.v\d+\./;
  for (const k of keys) if (mine.test(k)) s.removeItem(k);
}

// ---- Typed helpers ----

export const loadDrivers = () => {
  const list = load(KEYS.drivers, []);
  return Array.isArray(list) ? list.filter((d) => d && typeof d.id === 'string').map(normalizeDriver) : [];
};
export const saveDrivers = (drivers) => save(KEYS.drivers, drivers);

export function normalizeDriver(d) {
  return {
    id: String(d.id),
    name: String(d.name ?? ''),
    phone: String(d.phone ?? ''),
    notes: String(d.notes ?? ''),
    usualRoutes: Array.isArray(d.usualRoutes) ? d.usualRoutes.map(String) : [],
    usualDays: Array.isArray(d.usualDays) ? d.usualDays.map(String) : [],
  };
}

export const loadAssignments = () => {
  const a = load(KEYS.assign, null);
  return a && typeof a.byRoute === 'object' ? { weekId: String(a.weekId ?? ''), byRoute: { ...a.byRoute } } : { weekId: '', byRoute: {} };
};
export const saveAssignments = (a) => save(KEYS.assign, a);

/** The week's parsed file. Maps are stored as entry arrays. */
export function loadWeek() {
  const w = load(KEYS.week, null);
  if (!w || !Array.isArray(w.baseStops)) return null;
  return { ...w, assignments: new Map(Array.isArray(w.assignments) ? w.assignments : []) };
}
export function saveWeek(w) {
  return save(KEYS.week, { ...w, assignments: [...(w.assignments ?? new Map())] });
}

export const loadUi = () => ({ day: 'all', ...load(KEYS.ui, {}) });
export const saveUi = (ui) => save(KEYS.ui, ui);

// ---- New families (activated after a route preview) ----

export function loadFamilies() {
  const v = load(KEYS.families, null);
  const flagWeeks = Number.isInteger(v?.flagWeeks) && v.flagWeeks > 0 ? v.flagWeeks : 1;
  const list = Array.isArray(v?.list) ? v.list.filter((f) => f && f.id && f.door).map((f) => ({ ...f, weeks: Array.isArray(f.weeks) ? f.weeks : [] })) : [];
  return { flagWeeks, list };
}

export function saveFamilies(families) {
  return save(KEYS.families, { flagWeeks: families.flagWeeks, list: families.list });
}
