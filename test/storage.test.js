import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { put, list, get, remove, getSetting, setSetting } from '../src/store/db.js';
import { makeBackup, restoreBackup, validateBackup, mergeRecords, mergeDrivers } from '../src/store/backup.js';
import { parseOverpass, osmLabel, buildingsQuery } from '../src/services/buildings.js';

describe('db', () => {
  it('saves, lists, reads and removes with timestamps', async () => {
    const saved = await put('complexes', { id: 'c1', name: 'Oak Ridge', addresses: [], buildings: [], rules: [] });
    expect(saved.updatedAt).toBeTruthy();
    expect(saved.schemaVersion).toBe(1);
    expect((await list('complexes')).map((c) => c.id)).toEqual(['c1']);
    expect((await get('complexes', 'c1')).name).toBe('Oak Ridge');
    await remove('complexes', 'c1');
    expect(await list('complexes')).toEqual([]);
  });
  it('settings', async () => {
    expect(await getSetting('perLink', 10)).toBe(10);
    await setSetting('perLink', 8);
    expect(await getSetting('perLink', 10)).toBe(8);
  });
});

describe('backup', () => {
  it('round-trips and keeps the newest copy of each record', async () => {
    await put('complexes', { id: 'c2', name: 'Old name' });
    await put('pins', { id: 'p1', key: 'X|1', lat: 1, lng: 2 });
    const backup = await makeBackup();
    expect(validateBackup(backup)).toBe('');
    expect(backup.complexes.map((c) => c.id)).toContain('c2');

    const newer = { ...backup, complexes: [{ ...backup.complexes.find((c) => c.id === 'c2'), name: 'New name', updatedAt: '2999-01-01T00:00:00Z' }] };
    expect(await restoreBackup(newer)).toMatchObject({ complexes: 1, pins: 0, drivers: 0 });
    expect((await get('complexes', 'c2')).name).toBe('New name');
  });
  it('carries the route memory (door keys only) and merges it on import', async () => {
    const entry = (week, file, savedAt, name) => ({ key: `${week}|${file}`, week, file, savedAt, routes: [{ name, day: 'Tuesday', dayOrder: 2, doors: ['1 MAIN ST|27510#2B'], driverId: 'd1' }] });
    await setSetting('routeMemory', { version: 1, entries: [entry('2026-11-30', 'a.xlsx', '2026-11-30T10:00:00Z', '01')] });
    const backup = JSON.parse(JSON.stringify(await makeBackup()));
    expect(backup.routeMemory.entries).toHaveLength(1);
    expect(backup.routeMemory.entries[0].routes[0].doors).toEqual(['1 MAIN ST|27510#2B']);
    // On another computer: a newer copy of the same week, plus another week.
    await setSetting('routeMemory', { version: 1, entries: [entry('2026-12-07', 'b.xlsx', '2026-12-07T10:00:00Z', '05')] });
    const r = await restoreBackup(backup);
    expect(r.routeWeeks).toBe(2);
    const merged = await getSetting('routeMemory');
    expect(merged.entries.map((e) => e.key)).toEqual(['2026-12-07|b.xlsx', '2026-11-30|a.xlsx']);
    // Restoring the same backup again changes nothing.
    await restoreBackup(backup);
    expect((await getSetting('routeMemory')).entries).toHaveLength(2);
  });
  it('rejects files that are not backups', () => {
    expect(validateBackup({ hello: 1 })).toMatch(/not a TABLE/);
    expect(validateBackup({ kind: 'table-route-sheets-backup', schemaVersion: 1, complexes: [{}], pins: [] })).toMatch(/damaged/);
  });
  it('mergeRecords', () => {
    expect(mergeRecords([{ id: 'a', updatedAt: '2' }], [{ id: 'a', updatedAt: '1' }, { id: 'b' }]).map((r) => r.id)).toEqual(['b']);
  });
});

describe('OpenStreetMap buildings', () => {
  it('parses ways and multipolygon relations', () => {
    const b = parseOverpass({
      elements: [
        { type: 'way', id: 1, tags: { building: 'apartments', name: 'Building C' }, geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 2 }, { lat: 2, lon: 2 }, { lat: 2, lon: 0 }] },
        { type: 'relation', id: 2, tags: { building: 'yes', 'addr:housenumber': '402' }, members: [{ role: 'outer', geometry: [{ lat: 1, lon: 1 }, { lat: 1, lon: 2 }, { lat: 2, lon: 2 }] }] },
        { type: 'way', id: 3, geometry: [{ lat: 0, lon: 0 }] },
      ],
    });
    expect(b.map((x) => [x.osmId, x.label])).toEqual([['way/1', 'Building C'], ['relation/2', '402']]);
    expect(b[0].center).toEqual({ lat: 1, lng: 1 });
  });
  it('labels', () => {
    expect(osmLabel({ ref: 'B' })).toBe('B');
    expect(osmLabel({})).toBe('');
  });
  it('query sends only a point', () => {
    expect(buildingsQuery(35.9, -79.05)).toBe('[out:json][timeout:25];(way["building"](around:400,35.9,-79.05);relation["building"](around:400,35.9,-79.05););out tags geom;');
  });
});

describe('backup drivers', () => {
  it('drivers from a backup replace the same id and keep everyone else', () => {
    const out = mergeDrivers([{ id: 'a', name: 'Old' }, { id: 'b', name: 'Bea' }], [{ id: 'a', name: 'New', usualRoutes: ['01a'] }]);
    expect(out.map((d) => [d.id, d.name, d.usualRoutes])).toEqual([['a', 'New', ['01a']], ['b', 'Bea', undefined]]);
  });
});
