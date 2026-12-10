// What the driver's phone keeps (IndexedDB, on the phone only):
//   routes  the routes it has downloaded, so they open with no signal
//   outbox  taps and delivery photos waiting to reach TABLE's Google Sheet
//   done    a light copy of every tap, so the screens show what is already done
//
// Rural routes lose signal, so nothing is lost when a send fails: it stays in
// the outbox and is retried. Tested in test/driverOutbox.test.js.

import { routeKey } from '../lib/checkin.js';

const DB = import.meta.env.MODE === 'demo' ? 'table-driver-checkin-demo' : 'table-driver-checkin'; // the demo keeps its own
const VERSION = 2; // 1 had outbox + done; 2 adds routes
const KEEP_DAYS = 14;

let opening = null;
function open() {
  opening ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('done')) db.createObjectStore('done', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('routes')) db.createObjectStore('routes', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
  });
  return opening;
}

async function run(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// ---- downloaded routes ----

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const dayRank = (d) => {
  const i = WEEKDAYS.indexOf(d);
  return i < 0 ? 9 : i;
};

/** Save (or replace) a route from a link. Progress is kept: it is stored by week, day and route name. Returns the route's key. */
export async function saveRoute(payload) {
  const key = routeKey(payload);
  await run('routes', 'readwrite', (s) => s.put({ key, payload, savedAt: new Date().toISOString() }));
  return key;
}

export const getRoute = (key) => run('routes', 'readonly', (s) => s.get(key));

/** Newest week first, then Monday to Sunday, then by name. */
export async function listRoutes() {
  const all = (await run('routes', 'readonly', (s) => s.getAll())) || [];
  return all.sort((a, b) => (b.payload.w || '').localeCompare(a.payload.w || '') || dayRank(a.payload.d) - dayRank(b.payload.d) || String(a.payload.r).localeCompare(String(b.payload.r), undefined, { numeric: true }));
}

/** Take a route off this phone. Taps still waiting to send stay in the outbox: they are never thrown away. */
export async function removeRoute(key) {
  const saved = await getRoute(key);
  await run('routes', 'readwrite', (s) => s.delete(key));
  if (!saved) return;
  const { w, d, r } = saved.payload;
  const mine = (await history()).filter((e) => (e.week || '') === (w || '') && (e.day || '') === (d || '') && e.route === r);
  if (mine.length) await run('done', 'readwrite', (s) => mine.forEach((e) => s.delete(e.id)));
}

/** Drop routes and history from weeks more than two weeks old, so addresses don't sit on a phone for months. */
export async function forgetOld(now = new Date(), days = KEEP_DAYS) {
  const cutoff = new Date(now.getTime() - days * 86400000).toISOString().slice(0, 10);
  const routes = (await listRoutes()).filter((r) => r.payload.w && r.payload.w < cutoff);
  await Promise.all(routes.map((r) => removeRoute(r.key)));
  const old = (await history()).filter((e) => e.week && e.week < cutoff);
  if (old.length) await run('done', 'readwrite', (s) => old.forEach((e) => s.delete(e.id)));
}

// ---- taps and photos ----

export const pending = () => run('outbox', 'readonly', (s) => s.getAll());
export const history = () => run('done', 'readonly', (s) => s.getAll());

/**
 * Save a tap. It goes into the history (to show) and, when this route has a
 * TABLE sheet, into the outbox (to send) with the address it is going to.
 * The photo lives only in the outbox; the history keeps just "yes".
 * target: { u, k } from the route's link; no u means nothing is sent and no photo is kept.
 */
export async function add(event, target = {}) {
  const hasSheet = Boolean(target.u);
  const e = hasSheet ? event : { ...event, photo: '' };
  if (hasSheet) await run('outbox', 'readwrite', (s) => s.put({ ...e, _u: target.u, _k: target.k || '' }));
  await run('done', 'readwrite', (s) => s.put({ ...e, photo: e.photo ? 'yes' : '' }));
}

/** A tap reached TABLE: take it out of the outbox and remember what TABLE said about telling the household. */
export async function sent(id, answer = {}) {
  await run('outbox', 'readwrite', (s) => s.delete(id));
  if (!answer.notified) return;
  const rec = await run('done', 'readonly', (s) => s.get(id));
  if (rec) await run('done', 'readwrite', (s) => s.put({ ...rec, notified: answer.notified }));
}
