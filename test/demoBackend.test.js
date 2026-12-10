// The demo's pretend TABLE account: the real Code.gs running against in-browser stand-ins.
import { describe, it, expect } from 'vitest';
import { freshAccount, answer, saveAccount, loadAccount, trimPhotos, DEMO_KEY, photoDataUrl } from '../src/demo/backend.js';

const JPEG = '/9j/' + 'A'.repeat(400);

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

const contact = ['1200 Quail Hollow Rd', '', 'Hillsborough', 'family@example.org', '919-555-0102', 'email'];
const event = (over = {}) => ({ id: `e${Math.random()}`, type: 'delivered', at: new Date().toISOString(), week: '2026-12-07', day: '', route: 'Route 1', stop: 1, street: '1200 Quail Hollow Rd', unit: '', building: '', city: 'Hillsborough', bags: 1, reason: '', note: '', device: 'demo', photo: '', ...over });

function setup() {
  const store = memoryStorage();
  saveAccount(freshAccount([contact]), store);
  const post = (body) => JSON.parse(answer({ key: DEMO_KEY, ...body }, store));
  return { store, post };
}

describe('demo backend', () => {
  it('makes the tabs setup() makes, with the demo key', () => {
    const { store } = setup();
    const acc = loadAccount(store);
    expect(acc.props.KEY).toBe(DEMO_KEY);
    expect(acc.sheets.Deliveries[0]).toContain('Family notified');
    expect(acc.sheets.Contacts).toHaveLength(2);
  });

  it('answers ping and refuses a wrong key, like the real web app', () => {
    const { store, post } = setup();
    expect(post({ action: 'ping' })).toEqual({ ok: true });
    expect(JSON.parse(answer({ action: 'ping', key: 'nope' }, store))).toEqual({ ok: false, error: 'bad key' });
  });

  it('records a delivery with a photo, emails the opted-in family, and keeps the photo', () => {
    const { store, post } = setup();
    const res = post({ action: 'checkin', event: event({ photo: JPEG }) });
    expect(res).toEqual({ ok: true, notified: 'email' });
    const acc = loadAccount(store);
    expect(acc.sheets.Deliveries).toHaveLength(2);
    expect(acc.mail).toHaveLength(1);
    expect(acc.mail[0].to).toBe('family@example.org');
    expect(acc.mail[0].body).not.toMatch(/Quail/); // never the address
    expect(photoDataUrl(acc.mail[0].photo, store)).toBe(`data:image/jpeg;base64,${JPEG}`);
  });

  it('feeds the Live view: progress returns this week’s taps with the photo id', () => {
    const { post } = setup();
    post({ action: 'checkin', event: event({ type: 'start', stop: '', street: '' }) });
    post({ action: 'checkin', event: event({ photo: JPEG }) });
    const res = post({ action: 'progress', week: '2026-12-07' });
    expect(res.ok).toBe(true);
    expect(res.taps.map((t) => t.type)).toEqual(['start', 'delivered']);
    expect(res.taps[1].photo).toMatch(/^[\w-]{10,}$/);
    expect(res.taps[1].notified).toBe('email');
    expect(post({ action: 'progress', week: '2026-11-30' }).taps).toEqual([]);
  });

  it('records a text instead of sending one, and never calls out', () => {
    const { store, post } = setup();
    const acc = loadAccount(store);
    acc.sheets.Contacts[1][5] = 'text';
    Object.assign(acc.props, { TWILIO_SID: 'x', TWILIO_TOKEN: 'y', TWILIO_FROM: '+19195550100' });
    saveAccount(acc, store);
    expect(post({ action: 'checkin', event: event({ photo: JPEG }) }).notified).toBe('text');
    expect(loadAccount(store).texts[0]).toMatchObject({ to: '+19195550102' });
  });

  it('keeps photos within a budget, newest first, but never drops one a family email shows', () => {
    const acc = { mail: [{ photo: 'p1' }], photos: { p1: 'x'.repeat(40), p2: 'x'.repeat(40), p3: 'x'.repeat(40), p4: 'x'.repeat(40) } };
    trimPhotos(acc, 100);
    expect(Object.keys(acc.photos).sort()).toEqual(['p1', 'p4']);
  });
});
