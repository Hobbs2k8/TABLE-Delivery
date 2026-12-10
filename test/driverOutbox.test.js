import { describe, it, expect, beforeEach, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { makeEvent } from '../src/lib/checkin.js';

let box;
beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory(); // a fresh phone for every test
  vi.resetModules();
  box = await import('../src/driver/outbox.js');
});

const payload = (over = {}) => ({ v: 2, r: 'Route 01a', d: 'Tuesday', w: '2026-12-07', u: 'https://script.google.com/macros/s/abc/exec', k: 'key1', t: ['Carrboro'], s: [[1, '12 Oak St', '', '', 2, 0]], ...over });
const stop = { number: 1, street: '12 Oak St', unit: '', building: '', bags: 2 };
const tap = (p, type = 'delivered', extra = {}) => makeEvent(p, type, stop, extra);

describe('downloaded routes', () => {
  it('saves a route and opens it again with no network', async () => {
    const key = await box.saveRoute(payload());
    expect(key).toBe('2026-12-07|Tuesday|Route 01a');
    expect((await box.getRoute(key)).payload.s).toHaveLength(1);
  });

  it('replacing a route keeps what was already delivered', async () => {
    const p = payload();
    const key = await box.saveRoute(p);
    await box.add(tap(p), { u: p.u, k: p.k });
    await box.saveRoute(payload({ s: [[1, '12 Oak St', '', '', 2, 0], [2, '9 Elm St', '', '', 1, 0]] }));
    expect((await box.getRoute(key)).payload.s).toHaveLength(2);
    expect(await box.history()).toHaveLength(1);
  });

  it('lists the newest week first, then Monday to Sunday, then by route number', async () => {
    await box.saveRoute(payload({ w: '2026-11-30', d: 'Tuesday', r: 'Route 01a' }));
    await box.saveRoute(payload({ d: 'Thursday', r: 'Route 12' }));
    await box.saveRoute(payload({ d: 'Tuesday', r: 'Route 10' }));
    await box.saveRoute(payload({ d: 'Tuesday', r: 'Route 9' }));
    const names = (await box.listRoutes()).map((r) => `${r.payload.w} ${r.payload.d} ${r.payload.r}`);
    expect(names).toEqual(['2026-12-07 Tuesday Route 9', '2026-12-07 Tuesday Route 10', '2026-12-07 Thursday Route 12', '2026-11-30 Tuesday Route 01a']);
  });

  it('removing a route clears its history but never unsent taps', async () => {
    const p = payload();
    const key = await box.saveRoute(p);
    await box.add(tap(p, 'delivered', { photo: 'abc' }), { u: p.u, k: p.k });
    await box.removeRoute(key);
    expect(await box.getRoute(key)).toBeUndefined();
    expect(await box.history()).toHaveLength(0);
    expect(await box.pending()).toHaveLength(1); // still waiting to reach TABLE
  });

  it('forgets routes and history from weeks more than two weeks old', async () => {
    const old = payload({ w: '2026-11-16' });
    const fresh = payload({ w: '2026-11-30', r: 'Route 02' });
    await box.saveRoute(old);
    await box.saveRoute(fresh);
    await box.add({ ...tap(old), id: 'o1' }, { u: old.u });
    await box.add({ ...tap(fresh), id: 'n1' }, { u: fresh.u });
    await box.forgetOld(new Date('2026-12-07T12:00:00Z'));
    expect((await box.listRoutes()).map((r) => r.payload.w)).toEqual(['2026-11-30']);
    expect((await box.history()).map((e) => e.id)).toEqual(['n1']);
  });
});

describe('taps waiting to send', () => {
  it('queues a tap with where it is going, keeps the photo only in the outbox', async () => {
    const p = payload();
    await box.add(tap(p, 'delivered', { photo: 'BASE64PHOTO' }), { u: p.u, k: p.k });
    const [queued] = await box.pending();
    expect(queued).toMatchObject({ type: 'delivered', photo: 'BASE64PHOTO', _u: p.u, _k: 'key1' });
    const [shown] = await box.history();
    expect(shown.photo).toBe('yes');
    expect(shown._u).toBeUndefined();
  });

  it('with no TABLE sheet on the route, nothing is queued and no photo is kept', async () => {
    const p = payload({ u: '', k: '' });
    await box.add(tap(p, 'delivered', { photo: 'BASE64PHOTO' }), { u: p.u, k: p.k });
    expect(await box.pending()).toHaveLength(0);
    expect((await box.history())[0].photo).toBe('');
  });

  it('a tap that reached TABLE leaves the outbox and remembers whether the household was told', async () => {
    const p = payload();
    const e = tap(p, 'delivered', { photo: 'x' });
    await box.add(e, { u: p.u, k: p.k });
    await box.sent(e.id, { notified: 'email' });
    expect(await box.pending()).toHaveLength(0);
    expect((await box.history())[0]).toMatchObject({ id: e.id, notified: 'email' });
  });

  it('a tap with nothing to report back still leaves the outbox', async () => {
    const p = payload();
    const e = tap(p, 'start');
    await box.add(e, { u: p.u, k: p.k });
    await box.sent(e.id);
    expect(await box.pending()).toHaveLength(0);
    expect((await box.history())[0].notified).toBeUndefined();
  });

  it('opens a phone that still has the first version of the database', async () => {
    // Version 1 only had outbox and done; it must upgrade in place without losing a waiting tap.
    await new Promise((resolve) => {
      const req = indexedDB.open('table-driver-checkin', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('outbox', { keyPath: 'id' });
        req.result.createObjectStore('done', { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const tx = req.result.transaction('outbox', 'readwrite');
        tx.objectStore('outbox').put({ id: 'old1', type: 'delivered', week: '2026-12-07', route: 'Route 01a' });
        tx.oncomplete = () => {
          req.result.close();
          resolve();
        };
      };
    });
    expect((await box.pending()).map((e) => e.id)).toEqual(['old1']);
    await box.saveRoute(payload()); // the new routes store exists
    expect(await box.listRoutes()).toHaveLength(1);
  });
});
