// Backup file: one JSON file with everything this app keeps between weeks:
// drivers (names, phones, notes, usual routes and days), this week's driver
// assignments, preferences, building complexes, house pins, the address
// list and the route memory (past weeks' routes by door, lib/stableRoutes.js). It never contains the weekly file or household names. Phones and
// addresses are in it, so keep it somewhere private (TABLE's shared drive).

import { list, listAll, putMany, setSetting, getSetting, SCHEMA_VERSION } from './db.js';
import * as local from './local.js';
import { MEMORY_SETTING, mergeMemory } from '../lib/stableRoutes.js';

export const BACKUP_KIND = 'table-route-sheets-backup';

export async function makeBackup() {
  const [complexes, pins, addresses, perLink, routeRules, routeMemory] = await Promise.all([
    list('complexes').catch(() => []),
    list('pins').catch(() => []),
    list('addresses').catch(() => []),
    getSetting('perLink', null).catch(() => null),
    getSetting('routeRules', null).catch(() => null),
    getSetting(MEMORY_SETTING, null).catch(() => null),
  ]);
  return {
    kind: BACKUP_KIND,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    drivers: local.loadDrivers(),
    newFamilies: local.loadFamilies(), // addresses only, no names
    assignments: local.loadAssignments(),
    preferences: { ...local.loadUi(), perLink, routeRules },
    complexes,
    pins,
    addresses,
    routeMemory: mergeMemory(null, routeMemory), // door keys and driver ids only, no names
  };
}

/** Drivers from a backup replace the ones with the same id; everyone else stays. */
export function mergeDrivers(existing, incoming) {
  const byId = new Map(existing.map((d) => [d.id, d]));
  for (const d of incoming) byId.set(d.id, local.normalizeDriver(d));
  return [...byId.values()];
}

/** Check a parsed backup file. Returns an error message or ''. */
export function validateBackup(data) {
  if (!data || data.kind !== BACKUP_KIND) return 'This file is not a TABLE Route Sheets backup.';
  if (data.schemaVersion > SCHEMA_VERSION) return 'This backup was made by a newer version of the app. Update the app first.';
  if (!Array.isArray(data.complexes) || !Array.isArray(data.pins)) return 'This backup file is damaged.';
  const bad = [...data.complexes, ...data.pins].find((r) => !r || typeof r.id !== 'string');
  if (bad) return 'This backup file is damaged.';
  return '';
}

/**
 * Merge two lists by id; for the same id keep whichever was saved most recently.
 * Pure, so it can be tested and reused for shared storage later.
 */
export function mergeRecords(existing, incoming) {
  const byId = new Map(existing.map((r) => [r.id, r]));
  const changed = [];
  for (const r of incoming) {
    const cur = byId.get(r.id);
    if (!cur || String(r.updatedAt || '') > String(cur.updatedAt || '')) changed.push(r);
  }
  return changed;
}

export async function restoreBackup(data) {
  const err = validateBackup(data);
  if (err) throw new Error(err);
  // Compare against deleted records too, so an old backup can't bring back something deleted since.
  const [complexes, pins] = await Promise.all([listAll('complexes'), listAll('pins')]);
  const newComplexes = mergeRecords(complexes, data.complexes);
  const newPins = mergeRecords(pins, data.pins);
  if (newComplexes.length) await putMany('complexes', newComplexes);
  if (newPins.length) await putMany('pins', newPins);
  let addresses = 0;
  if (Array.isArray(data.addresses)) {
    const fresh = mergeRecords(await listAll('addresses').catch(() => []), data.addresses.filter((r) => r && typeof r.id === 'string'));
    if (fresh.length) await putMany('addresses', fresh);
    addresses = fresh.length;
  }
  // Route memory: both computers' weeks, the most recently saved copy of each file wins.
  let routeWeeks = 0;
  if (data.routeMemory && Array.isArray(data.routeMemory.entries)) {
    const merged = mergeMemory(await getSetting(MEMORY_SETTING, null).catch(() => null), data.routeMemory);
    await setSetting(MEMORY_SETTING, merged).catch(() => {});
    routeWeeks = new Set(merged.entries.map((e) => e.week)).size;
  }
  let drivers = 0;
  if (Array.isArray(data.drivers)) {
    const incoming = data.drivers.filter((d) => d && typeof d.id === 'string');
    local.saveDrivers(mergeDrivers(local.loadDrivers(), incoming));
    drivers = incoming.length;
  }
  // This week's assignments come back only for the same week's file.
  if (data.assignments?.byRoute && data.assignments.weekId && data.assignments.weekId === local.loadAssignments().weekId) {
    local.saveAssignments(data.assignments);
  } else if (data.assignments?.byRoute && !local.loadAssignments().weekId) {
    local.saveAssignments(data.assignments);
  }
  // Activated new families: keep this browser's, add the backup's (by door).
  if (data.newFamilies && Array.isArray(data.newFamilies.list)) {
    const mine = local.loadFamilies();
    const doors = new Set(mine.list.map((f) => f.door));
    const added = data.newFamilies.list.filter((f) => f && f.id && f.door && !doors.has(f.door));
    local.saveFamilies({ flagWeeks: mine.list.length ? mine.flagWeeks : data.newFamilies.flagWeeks || mine.flagWeeks, list: [...mine.list, ...added] });
  }
  if (data.preferences) {
    if (data.preferences.day) local.saveUi({ day: data.preferences.day });
    if (data.preferences.perLink) await setSetting('perLink', data.preferences.perLink).catch(() => {});
    if (data.preferences.routeRules) await setSetting('routeRules', data.preferences.routeRules).catch(() => {});
  }
  return { complexes: newComplexes.length, pins: newPins.length, addresses, drivers, routeWeeks };
}

export async function downloadBackup() {
  const data = await makeBackup();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `table-route-sheets-backup-${new Date().toLocaleDateString('en-CA')}.json`; // local date, YYYY-MM-DD
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  await setSetting('lastBackupAt', data.exportedAt);
  await setSetting('unsavedChanges', 0);
}
