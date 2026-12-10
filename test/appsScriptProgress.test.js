// The Live view's read: apps-script/Code.gs "progress" action against fake Google services.
import { describe, it, expect, beforeEach } from 'vitest';
import { fakeGoogle } from './helpers/fakeGoogle.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString('base64');
let n = 0;
const tap = (over = {}) => ({
  id: `ev${++n}`,
  type: 'delivered',
  at: '2026-12-08T15:00:00.000Z',
  week: '2026-12-07',
  day: 'Tuesday',
  route: 'Route 01a',
  stop: 3,
  street: '100 Main St',
  unit: '4B',
  building: 'C',
  city: 'Carrboro',
  bags: 2,
  reason: '',
  note: '',
  device: 'phone1',
  photo: '',
  ...over,
});

/** A row as the real script writes it, for tests that need cells Sheets changed or an older layout. */
const row = (over = {}) => {
  const r = {
    received: new Date('2026-12-08T15:00:05Z'),
    at: '2026-12-08T15:00:00.000Z',
    week: '2026-12-07',
    day: 'Tuesday',
    route: 'Route 01a',
    stop: '1',
    street: '1 Elm St',
    unit: '',
    building: '',
    bags: '1',
    what: 'Delivered',
    problem: '',
    note: '',
    photo: '',
    device: 'p',
    id: `row${++n}`,
    notified: '',
    ...over,
  };
  return [r.received, r.at, r.week, r.day, r.route, r.stop, r.street, r.unit, r.building, r.bags, r.what, r.problem, r.note, r.photo, r.device, r.id, r.notified];
};

describe('progress (the Live view reads taps back)', () => {
  let g, key;
  const progress = (body = {}) => g.post({ action: 'progress', key, week: '2026-12-07', ...body });
  const checkin = (ev) => g.post({ action: 'checkin', key, event: ev });

  beforeEach(() => {
    g = fakeGoogle();
    key = g.ctx.setup();
  });

  it('needs the key', () => {
    checkin(tap({ id: 'x' }));
    expect(g.post({ action: 'progress', week: '2026-12-07' })).toEqual({ ok: false, error: 'bad key' });
    expect(g.post({ action: 'progress', key: 'nope', week: '2026-12-07' })).toEqual({ ok: false, error: 'bad key' });
  });

  it('needs a week', () => {
    expect(g.post({ action: 'progress', key })).toEqual({ ok: false, error: 'bad week' });
    expect(g.post({ action: 'progress', key, week: 'last week' })).toEqual({ ok: false, error: 'bad week' });
  });

  it('returns this week’s taps with what the dashboard needs', () => {
    checkin(tap({ id: 'a', type: 'start', stop: '', street: '', unit: '', building: '', bags: '' }));
    checkin(tap({ id: 'b', note: 'Left at the door' }));
    checkin(tap({ id: 'c', type: 'problem', stop: 4, street: '9 Oak Ave', unit: '', reason: 'Wrong address' }));
    const res = progress();
    expect(res.ok).toBe(true);
    expect(res.week).toBe('2026-12-07');
    expect(res.taps.map((t) => [t.id, t.type, t.what])).toEqual([
      ['a', 'start', 'Started route'],
      ['b', 'delivered', 'Delivered'],
      ['c', 'problem', 'Problem'],
    ]);
    const b = res.taps[1];
    expect(b).toMatchObject({ at: '2026-12-08T15:00:00.000Z', day: 'Tuesday', route: 'Route 01a', stop: '3', street: '100 Main St', unit: '4B', building: 'C', bags: '2', note: 'Left at the door', device: 'phone1', photo: '', hasPhoto: false });
    expect(b.received).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(res.taps[2].problem).toBe('Wrong address');
    expect(res.scanned).toBe(3);
    expect(res.truncated).toBe(false);
  });

  it('leaves out other weeks, and other days when a day is asked for', () => {
    checkin(tap({ id: 'old', week: '2026-11-30' }));
    checkin(tap({ id: 'tue' }));
    checkin(tap({ id: 'wed', day: 'Wednesday' }));
    expect(progress().taps.map((t) => t.id)).toEqual(['tue', 'wed']);
    expect(progress({ day: 'Wednesday' }).taps.map((t) => t.id)).toEqual(['wed']);
    expect(progress({ day: 'wednesday' }).taps.map((t) => t.id)).toEqual(['wed']);
    expect(progress({ week: '2026-11-30' }).taps.map((t) => t.id)).toEqual(['old']);
    expect(progress({ week: '2026-12-14' }).taps).toEqual([]);
  });

  it('reads a week Sheets turned into a date, and stop numbers and units it turned into numbers', () => {
    // Sheets stores a typed "2026-12-07" as midnight in the spreadsheet's time zone (New York in the fake).
    g.rows.push(row({ id: 'd', week: new Date('2026-12-07T05:00:00Z'), stop: 5, unit: 101, at: new Date('2026-12-08T16:00:00Z') }));
    const [t] = progress().taps;
    expect(t).toMatchObject({ id: 'd', stop: '5', unit: '101', at: '2026-12-08T16:00:00.000Z' });
  });

  it('gives the photo’s Drive file id, not the whole cell', () => {
    g.rows.push(row({ id: 'p', photo: 'https://drive.google.com/file/d/1AbC_dEf-123456789xyz/view?usp=drivesdk' }));
    g.rows.push(row({ id: 'q', photo: 'something else' }));
    const [p, q] = progress().taps;
    expect(p.photo).toBe('1AbC_dEf-123456789xyz');
    expect(p.hasPhoto).toBe(true);
    expect(q.photo).toBe('');
    expect(q.hasPhoto).toBe(true);
  });

  it('says whether the family was told, without any contact details', () => {
    g.contacts.push(['100 Main St', '4B', 'Carrboro', 'family@example.com', '(919) 555-0100', 'both']);
    checkin(tap({ id: 'told', photo: JPEG, at: new Date().toISOString() }));
    g.rows.push(row({ id: 'fail', notified: 'Email failed: Invalid email: someone@example.com; Text failed: Twilio said 400 for +19195550100' }));
    const res = progress();
    const text = JSON.stringify(res);
    expect(text).not.toMatch(/family@example\.com|someone@example\.com|555-0100|9195550100/);
    const told = res.taps.find((t) => t.id === 'told');
    expect(told.notified).toBe('email');
    expect(told.notifiedText).toMatch(/^Email sent/); // texting is not set up in the fake, so the text part failed
    const fail = res.taps.find((t) => t.id === 'fail');
    expect(fail.notified).toBe('error');
    expect(fail.notifiedText).toBe('Email failed: Invalid email: [email]; Text failed: Twilio said 400 for [number]');
  });

  it('never reads the Contacts tab', () => {
    checkin(tap({ id: 'x' }));
    g.contacts.push(['100 Main St', '4B', 'Carrboro', 'family@example.com', '9195550100', 'email']);
    const contacts = g.sheets.get('Contacts');
    contacts.getDataRange = () => {
      throw new Error('progress must not read Contacts');
    };
    contacts.getRange = contacts.getDataRange;
    expect(progress().taps.map((t) => t.id)).toEqual(['x']);
  });

  it('does not take the lock check-ins use', () => {
    checkin(tap({ id: 'x' }));
    let locks = 0;
    g.ctx.LockService = {
      getScriptLock: () => {
        locks++;
        return { waitLock() {}, releaseLock() {} };
      },
    };
    expect(progress().ok).toBe(true);
    expect(g.post({ action: 'ping', key })).toEqual({ ok: true });
    expect(locks).toBe(0);
    checkin(tap({ id: 'y' }));
    expect(locks).toBe(1); // check-ins still do
  });

  it('still answers while a check-in holds the lock', () => {
    checkin(tap({ id: 'x' }));
    g.ctx.LockService = {
      getScriptLock: () => ({
        waitLock() {
          throw new Error('Lock timeout: another process was holding the lock for too long.');
        },
        releaseLock() {},
      }),
    };
    expect(progress().taps.map((t) => t.id)).toEqual(['x']);
  });

  it('only reads the most recent rows, and says when this week may go further back', () => {
    for (let i = 0; i < 3005; i++) g.rows.push(row({ id: `r${i}` }));
    const res = progress();
    expect(res.scanned).toBe(3000);
    expect(res.taps).toHaveLength(3000);
    expect(res.taps[0].id).toBe('r5');
    expect(res.truncated).toBe(true);

    const h = fakeGoogle();
    const k = h.ctx.setup();
    for (let i = 0; i < 10; i++) h.rows.push(row({ id: `old${i}`, week: '2026-11-30' }));
    for (let i = 0; i < 2995; i++) h.rows.push(row({ id: `new${i}` }));
    const res2 = h.post({ action: 'progress', key: k, week: '2026-12-07' });
    expect(res2.scanned).toBe(3000);
    expect(res2.taps).toHaveLength(2995);
    expect(res2.truncated).toBe(false); // the oldest row read was last week's
  });

  it('asks the sheet for the bounded range only, never the whole tab', () => {
    for (let i = 0; i < 3100; i++) g.rows.push(row({ id: `r${i}` }));
    const sheet = g.sheets.get('Deliveries');
    const asked = [];
    const getRange = sheet.getRange;
    sheet.getRange = (r, c, nr = 1, nc = 1) => {
      asked.push([r, c, nr, nc]);
      return getRange(r, c, nr, nc);
    };
    sheet.getDataRange = () => {
      throw new Error('must not read everything');
    };
    progress();
    expect(asked).toEqual([[102, 1, 3000, 17]]);
  });

  it('works with a Deliveries tab from before "Family notified", and writes nothing to it', () => {
    const old = fakeGoogle();
    old.props.set('KEY', 'k1');
    const sheet = old.ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Deliveries');
    sheet.appendRow(['Received', 'Tapped at', 'Week of', 'Day', 'Route', 'Stop #', 'Street', 'Apt', 'Building', 'Bags', 'What', 'Problem', 'Note', 'Photo', 'Phone ID', 'Event ID']);
    sheet.appendRow(row({ id: 'o1' }).slice(0, 16));
    const res = old.post({ action: 'progress', key: 'k1', week: '2026-12-07' });
    expect(res.ok).toBe(true);
    expect(res.taps).toHaveLength(1);
    expect(res.taps[0]).toMatchObject({ id: 'o1', notified: '', notifiedText: '' });
    expect(old.rows[0]).toHaveLength(16); // a read adds no heading
    expect(old.sheets.has('Contacts')).toBe(false);
  });

  it('answers with no taps when there is no Deliveries tab yet', () => {
    const fresh = fakeGoogle();
    fresh.props.set('KEY', 'k2');
    const res = fresh.post({ action: 'progress', key: 'k2', week: '2026-12-07' });
    expect(res).toMatchObject({ ok: true, taps: [], scanned: 0 });
    expect(fresh.sheets.size).toBe(0);
  });

  it('strips the mark that keeps a cell from starting like a formula', () => {
    checkin(tap({ id: 'f', type: 'problem', reason: 'Other', note: '=HYPERLINK("bad")' }));
    expect(progress().taps[0].note).toBe('=HYPERLINK("bad")');
  });
});
