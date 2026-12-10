// Demo only. A pretend "TABLE Google account" kept in this browser.
//
// The demo's check-in URL is DEMO_URL. A small wrapper around fetch answers
// requests to it by running TABLE's real Code.gs (fakeGoogle.js) against an
// account saved in localStorage, so every tab of the demo (the coordinator
// app, the Live view, the driver app in its phone frame) shares one sheet.
// Requests to any other address go out as usual (map tiles, etc).

import codeGs from '../../apps-script/Code.gs?raw';
import { emptyAccount, loadScript } from './fakeGoogle.js';

export const DEMO_URL = 'https://script.google.com/macros/s/DEMO-TABLE-route-sheets-not-real/exec';
export const DEMO_KEY = 'demo-key-not-secret';
const STORE = 'table-demo.v1.google';
const PHOTO_BUDGET = 2500000; // characters of photos kept (localStorage holds about 5 MB); older ones are dropped
const DELAY_MS = 250; // feels like a network round trip

let run = null;
const script = () => (run ||= loadScript(codeGs));

export function loadAccount(storage = globalThis.localStorage) {
  try {
    const raw = storage.getItem(STORE);
    if (raw) return { ...emptyAccount(), ...JSON.parse(raw) };
  } catch {
    // damaged: start again
  }
  return emptyAccount();
}

/**
 * Keep photos within the budget: photos shown in a family email first, then the newest.
 * (Ids are numbered in the order photos arrived, so their order is oldest first.)
 */
export function trimPhotos(acc, budget = PHOTO_BUDGET) {
  const inMail = new Set(acc.mail.map((m) => m.photo).filter(Boolean));
  const ids = Object.keys(acc.photos);
  const order = [...ids.filter((id) => inMail.has(id)).reverse(), ...ids.filter((id) => !inMail.has(id)).reverse()];
  let used = 0;
  for (const id of order) {
    used += acc.photos[id].length;
    if (used > budget) delete acc.photos[id];
  }
}

export function saveAccount(acc, storage = globalThis.localStorage) {
  trimPhotos(acc);
  for (let tries = 0; tries < 8; tries++) {
    try {
      storage.setItem(STORE, JSON.stringify(acc));
      return true;
    } catch {
      // full anyway (other sites' data, or a small browser quota): keep half the photos and try again
      trimPhotos(acc, Object.values(acc.photos).reduce((n, p) => n + p.length, 0) / 2);
      if (acc.mail.length > 40) acc.mail = acc.mail.slice(-40);
    }
  }
  return false;
}

/** A fresh account: the key, the tabs setup() makes, and the given Contacts rows. */
export function freshAccount(contacts = []) {
  const acc = emptyAccount();
  acc.props.KEY = DEMO_KEY;
  acc.props.ORG_NAME = 'TABLE (demo)';
  acc.props.CONTACT_LINE = 'This is a demo. No real family gets this message.';
  script()(acc, 'setup');
  acc.sheets.Contacts.push(...contacts);
  return acc;
}

/** Answer one request the way TABLE's web app would. */
export function answer(body, storage = globalThis.localStorage) {
  const acc = loadAccount(storage);
  if (!acc.sheets.Deliveries) Object.assign(acc, freshAccount());
  const out = script()(acc, 'doPost', { postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } });
  saveAccount(acc, storage);
  return out.text;
}

/** Route requests for DEMO_URL to the pretend account. Call once per page, before anything fetches. */
export function installFetch() {
  if (globalThis.fetch?.tableDemo) return;
  const real = globalThis.fetch.bind(globalThis);
  const wrapped = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    if (url !== DEMO_URL) return real(input, init);
    if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    await new Promise((r) => setTimeout(r, DELAY_MS));
    if (!navigator.onLine) throw new TypeError('Failed to fetch');
    const text = (init.method || 'GET').toUpperCase() === 'POST' ? answer(String(init.body || '{}')) : JSON.stringify({ ok: true, app: 'table-route-sheets', ready: true });
    return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  wrapped.tableDemo = true;
  globalThis.fetch = wrapped;
}

/** A demo photo as a data URL, for the Live view and the inbox. '' when it was dropped to save space. */
export function photoDataUrl(id, storage = globalThis.localStorage) {
  const b64 = loadAccount(storage).photos[id];
  return b64 ? `data:image/jpeg;base64,${b64}` : '';
}
